import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("publish_extension", Path(__file__).with_name("publish_extension.py"))
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class IndependentPublication(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        extension = self.root / "linear_map"
        (extension / "scripts").mkdir(parents=True)
        (extension / "daemon").mkdir()
        shutil.copyfile(publisher.ROOT / "linear_map/scripts/package.py", extension / "scripts/package.py")
        (extension / "daemon/Cargo.toml").write_text('[package]\nversion = "1.2.3"\n')
        (extension / "extension.toml").write_text('id = "linear_map"\nrequires_core = ">=0.30.0"\nhost_api = 1\nui_api = 1\nstate_format = 1\n')
        spec = importlib.util.spec_from_file_location("fixture_package", extension / "scripts/package.py")
        self.package = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.package)
        key = self.root / "key.pem"
        subprocess.run([self.package.openssl(), "genpkey", "-algorithm", "ED25519", "-out", str(key)], check=True, capture_output=True)
        public = subprocess.check_output([self.package.openssl(), "pkey", "-in", str(key), "-pubout", "-outform", "DER"])
        (extension / "release.pub").write_bytes(public[-32:])
        engine = self.root / "engine"
        engine.write_bytes(b"fixture engine")
        ui = self.root / "ui"
        ui.mkdir()
        (ui / "extension.js").write_text("fixture UI")
        self.out = self.root / "dist"
        for platform in self.package.PLATFORMS:
            self.package.pack(SimpleNamespace(platform=platform, engine=engine, ui=ui, out=self.out))
        self.package.release(SimpleNamespace(out=self.out, key=key, require_all=True, public_key=extension / "release.pub"))
        (extension / "vendor").mkdir()
        (extension / "vendor/core-sdk.json").write_text(json.dumps({"commit": "c" * 40, "dirty": False}))
        self.commit = "a" * 40

    def test_signed_complete_release_uses_a_namespaced_tag_and_a_committed_core_sdk(self):
        tag, sdk, files = publisher.validate("linear_map", self.out, self.commit, self.root)
        self.assertEqual(tag, "linear_map-v1.2.3")
        self.assertEqual(sdk, "c" * 40)
        self.assertEqual(len(files), 5)
        self.assertEqual({f.suffix for f in files}, {".json", ".sig", ".gz"})

    def test_tampered_archive_and_signature_are_rejected_before_publishing(self):
        archive = next(self.out.glob("*.tar.gz"))
        original = archive.read_bytes()
        archive.write_bytes(b"x" * len(original))
        with self.assertRaisesRegex(ValueError, "checksum"):
            publisher.validate("linear_map", self.out, self.commit, self.root)
        archive.write_bytes(original)
        (self.out / "extension.json.sig").write_bytes(b"x" * 64)
        with self.assertRaises(subprocess.CalledProcessError):
            publisher.validate("linear_map", self.out, self.commit, self.root)

    def test_creation_and_publication_never_replace_the_latest_desktop_release(self):
        validated = publisher.validate("linear_map", self.out, self.commit, self.root)
        with patch.object(publisher, "validate", return_value=validated), patch.object(publisher, "verify_uploaded") as verify, patch.object(publisher, "verify_tag") as tagged, patch.object(publisher.subprocess, "run") as run:
            publisher.publish("linear_map", self.out, self.commit)
        verify.assert_called_once_with(validated[0], self.commit, validated[2])
        tagged.assert_called_once_with(validated[0], self.commit)
        self.assertIn(self.commit, run.call_args_list[1].args[0])
        create = run.call_args_list[1].args[0]
        publish = run.call_args_list[2].args[0]
        self.assertIn("--draft", create)
        self.assertIn("--latest=false", create)
        self.assertIn("--latest=false", publish)
        self.assertIn("--draft=false", publish)
        self.assertNotIn("--clobber", create)

    def test_uploaded_bytes_and_target_are_verified_on_the_untagged_draft(self):
        tag, _, files = publisher.validate("linear_map", self.out, self.commit, self.root)
        commit = self.commit
        draft = {"tag_name": tag, "draft": True, "target_commitish": commit, "assets": [{"name": p.name, "size": p.stat().st_size,
            "digest": "sha256:" + publisher.hashlib.sha256(p.read_bytes()).hexdigest()} for p in files]}
        published = {"tag_name": "linear_map-v1.2.2", "draft": False, "target_commitish": commit, "assets": []}
        listing = lambda *releases: json.dumps([list(releases)])
        with patch.object(publisher.subprocess, "check_output", return_value=listing(published, draft)) as check:
            publisher.verify_uploaded(tag, commit, files)
        # Never the tag route, which answers 404 for a draft.
        self.assertNotIn("releases/tags", " ".join(check.call_args.args[0]))
        with patch.object(publisher.subprocess, "check_output", return_value=listing(dict(draft, target_commitish="b" * 40))):
            with self.assertRaisesRegex(ValueError, "commit it was built from"):
                publisher.verify_uploaded(tag, commit, files)
        with patch.object(publisher.subprocess, "check_output", return_value=listing(published)):
            with self.assertRaisesRegex(ValueError, "found 0"):
                publisher.verify_uploaded(tag, commit, files)
        with patch.object(publisher.subprocess, "check_output", return_value=listing(dict(draft, assets=draft["assets"][:-1]))):
            with self.assertRaisesRegex(ValueError, "Uploaded draft"):
                publisher.verify_uploaded(tag, commit, files)

    def test_the_published_tag_must_resolve_to_the_built_commit(self):
        with patch.object(publisher.subprocess, "check_output", return_value="a" * 40):
            publisher.verify_tag("linear_map-v1.2.3", "a" * 40)
        with patch.object(publisher.subprocess, "check_output", return_value="b" * 40):
            with self.assertRaisesRegex(ValueError, "commit it was built from"):
                publisher.verify_tag("linear_map-v1.2.3", "a" * 40)

    def test_an_unpinned_commit_or_a_dirty_sdk_is_refused(self):
        with self.assertRaisesRegex(ValueError, "immutable commit"):
            publisher.validate("linear_map", self.out, "main", self.root)
        (self.root / "linear_map/vendor/core-sdk.json").write_text(json.dumps({"commit": "c" * 40, "dirty": True}))
        with self.assertRaisesRegex(ValueError, "committed Core"):
            publisher.validate("linear_map", self.out, self.commit, self.root)

    def test_a_failed_upload_never_publishes_the_partial_draft(self):
        validated = publisher.validate("linear_map", self.out, self.commit, self.root)
        with patch.object(publisher, "validate", return_value=validated), patch.object(publisher.subprocess, "run", side_effect=[None, subprocess.CalledProcessError(1, "gh")]) as run:
            with self.assertRaises(subprocess.CalledProcessError):
                publisher.publish("linear_map", self.out, self.commit)
        self.assertEqual(run.call_count, 2)


if __name__ == "__main__":
    unittest.main()
