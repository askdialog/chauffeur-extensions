import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("sdk", Path(__file__).with_name("sdk.py"))
sdk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sdk)


class FrozenSdk(unittest.TestCase):
    def fixture(self, root, name="crates/api/lib.rs", data=b"reviewed source"):
        sdk.VENDOR = root / "vendor"
        sdk.VENDOR.mkdir()
        archive = sdk.VENDOR / "core-sdk.tar.gz"
        with tarfile.open(archive, "w:gz") as tar:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        (sdk.VENDOR / "core-sdk.sha256").write_text(sdk.sha(archive))
        (sdk.VENDOR / "core-sdk.json").write_text(json.dumps({"commit": "a" * 40, "files": {name: hashlib.sha256(data).hexdigest()}}))
        return archive

    def test_the_frozen_source_is_verified_before_extraction(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            archive = self.fixture(root)
            sdk.extract(root / "output")
            self.assertEqual((root / "output/crates/api/lib.rs").read_bytes(), b"reviewed source")
            archive.write_bytes(archive.read_bytes() + b"tampered")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                sdk.extract(root / "output")

    def test_reviewed_metadata_cannot_allow_an_archive_path_escape(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            self.fixture(root, "../escaped.rs")
            with self.assertRaisesRegex(ValueError, "Unexpected SDK"):
                sdk.extract(root / "output")
            self.assertFalse((root / "escaped.rs").exists())

    def test_extraction_refuses_an_existing_symbolic_link(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            self.fixture(root)
            (root / "outside").mkdir()
            (root / "output").mkdir()
            (root / "output/crates").symlink_to(root / "outside", target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "symbolic link"):
                sdk.extract(root / "output")
            self.assertEqual(list((root / "outside").iterdir()), [])
