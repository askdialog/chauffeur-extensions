import importlib.util
import json
from pathlib import Path
import tarfile
import tempfile
import subprocess
import unittest
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("package", Path(__file__).with_name("package.py"))
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


class Packages(unittest.TestCase):
    def test_regular_archive_is_deterministic_and_matches_signed_target_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            engine = root / "engine"
            engine.write_bytes(b"native engine")
            ui = root / "ui"
            ui.mkdir()
            (ui / "extension.js").write_text("register()")
            (ui / "extension.css").write_text(".example {}")
            (ui / "assets").mkdir()
            (ui / "assets/model.glb").write_bytes(b"model")
            args = SimpleNamespace(engine=engine, ui=ui, out=root / "out", platform="aarch64-apple-darwin")
            package.pack(args)
            metadata = json.loads((args.out / f"{args.platform}.target.json").read_text())
            target = metadata["targets"][0]
            archive = args.out / target["archive"]
            first = archive.read_bytes()
            package.pack(args)
            self.assertEqual(first, archive.read_bytes())
            self.assertEqual(package.digest(archive), target["sha256"])
            with tarfile.open(archive) as tar:
                self.assertTrue(all(entry.isfile() for entry in tar))
                self.assertEqual(tar.getmember("bin/engine").mode, 0o755)
                self.assertIn("ui/assets/model.glb", tar.getnames())

    def test_exact_descriptor_bytes_have_a_raw_ed25519_signature(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            key = root / "key.pem"
            subprocess.run([package.openssl(), "genpkey", "-algorithm", "ED25519", "-out", str(key)], check=True)
            public = subprocess.check_output([package.openssl(), "pkey", "-in", str(key), "-pubout", "-outform", "DER"])
            public_key = root / "public.key"
            public_key.write_bytes(public[-32:])
            engine = root / "engine"
            engine.write_bytes(b"engine")
            ui = root / "ui"
            ui.mkdir()
            (ui / "extension.js").write_text("register()")
            args = SimpleNamespace(engine=engine, ui=ui, out=root / "out", platform="aarch64-apple-darwin")
            package.pack(args)
            release = SimpleNamespace(out=args.out, key=key, public_key=public_key, require_all=False)
            package.release(release)
            manifest = args.out / "extension.json"
            signature = args.out / "extension.json.sig"
            self.assertEqual(signature.stat().st_size, 64)
            package.verify_signature(manifest, signature, public_key)
            manifest.write_bytes(manifest.read_bytes() + b" ")
            with self.assertRaises(subprocess.CalledProcessError):
                package.verify_signature(manifest, signature, public_key)
            release.require_all = True
            with self.assertRaisesRegex(ValueError, "three platform"):
                package.release(release)

    def test_a_link_cannot_smuggle_files_into_a_release(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "file").write_text("secret")
            (root / "link").symlink_to(root / "file")
            with self.assertRaisesRegex(ValueError, "regular files"):
                list(package.regular_files(root))


if __name__ == "__main__":
    unittest.main()
