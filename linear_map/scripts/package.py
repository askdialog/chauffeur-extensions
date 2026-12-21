#!/usr/bin/env python3
"""Build bounded official packages and sign their exact release descriptor bytes."""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MAX_ARCHIVE = 256 * 1024 * 1024
MAX_EXPANDED = 512 * 1024 * 1024
PLATFORMS = {"aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-unknown-linux-gnu"}


def digest(path):
    with path.open("rb") as stream:
        checksum = hashlib.sha256()
        for chunk in iter(lambda: stream.read(64 * 1024), b""):
            checksum.update(chunk)
        return checksum.hexdigest()


def config():
    metadata = {}
    # The release contract uses only JSON-compatible TOML string/integer scalars.
    for line in (ROOT / "extension.toml").read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, value = line.split("=", 1)
        metadata[key.strip()] = json.loads(value.strip())
    version = re.search(r'^version = "([^"]+)"$', (ROOT / "daemon/Cargo.toml").read_text(), re.M)[1]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Use a stable extension version in daemon/Cargo.toml")
    return {"manifest_version": 1, "version": version, **metadata}


def regular_files(folder):
    for path in sorted(folder.rglob("*")):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f"Only regular files and directories are allowed: {path}")
        if path.is_file():
            yield path, path.relative_to(folder).as_posix()


def pack(args):
    metadata = config()
    if args.platform not in PLATFORMS:
        raise ValueError("Unsupported extension platform")
    if not args.engine.is_file() or args.engine.is_symlink():
        raise ValueError("Build the native extension executable first")
    if not args.ui.is_dir() or args.ui.is_symlink():
        raise ValueError("Build the UI in a regular directory first")
    files = [(args.engine, "bin/engine"), *[(p, f"ui/{name}") for p, name in regular_files(args.ui)]]
    names = {name for _, name in files}
    if "ui/extension.js" not in names:
        raise ValueError("Build the extension IIFE first: ui/extension.js is missing")
    if len(files) > 20000 or sum(p.stat().st_size for p, _ in files) > MAX_EXPANDED:
        raise ValueError("The extension exceeds Core's expanded package limits")
    args.out.mkdir(parents=True, exist_ok=True)
    name = f"{metadata['id']}-{metadata['version']}-{args.platform}.tar.gz"
    archive = args.out / name
    with archive.open("wb") as output, gzip.GzipFile(fileobj=output, mode="wb", filename="", mtime=0) as zipped:
        with tarfile.open(fileobj=zipped, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for path, relative in files:
                data = path.read_bytes()
                info = tarfile.TarInfo(relative)
                info.size = len(data)
                info.mode = 0o755 if relative == "bin/engine" else 0o644
                info.mtime = 0
                tar.addfile(info, io.BytesIO(data))
    if archive.stat().st_size > MAX_ARCHIVE:
        archive.unlink()
        raise ValueError("The extension exceeds Core's archive limit")
    target = {"platform": args.platform, "archive": name, "sha256": digest(archive),
              "bytes": archive.stat().st_size, "executable": "bin/engine", "script": "ui/extension.js",
              "stylesheet": "ui/extension.css" if "ui/extension.css" in names else None, "assets": "ui/assets"}
    (args.out / f"{args.platform}.target.json").write_text(json.dumps({**metadata, "targets": [target]}, indent=2) + "\n")
    print(archive)


def openssl():
    return os.environ.get("OPENSSL", "/opt/homebrew/opt/openssl@3/bin/openssl" if Path("/opt/homebrew/opt/openssl@3/bin/openssl").exists() else "openssl")


def verify_signature(manifest, signature, public_key):
    raw = public_key.read_bytes()
    if len(raw) != 32 or signature.stat().st_size != 64:
        raise ValueError("Expected raw Ed25519 public key32 and signature64")
    with tempfile.TemporaryDirectory() as temporary:
        der = Path(temporary) / "public.der"
        der.write_bytes(bytes.fromhex("302a300506032b6570032100") + raw)
        subprocess.run([openssl(), "pkeyutl", "-verify", "-pubin", "-keyform", "DER", "-inkey", str(der),
                        "-rawin", "-in", str(manifest), "-sigfile", str(signature)], check=True)


def release(args):
    metadata = config()
    targets = []
    for path in sorted(args.out.glob("*.target.json")):
        item = json.loads(path.read_text())
        if {key: value for key, value in item.items() if key != "targets"} != metadata:
            raise ValueError(f"Target metadata disagrees with extension version/contract: {path}")
        targets.extend(item["targets"])
    if not targets or len({t["platform"] for t in targets}) != len(targets):
        raise ValueError("Need unique target metadata")
    if args.require_all and {t["platform"] for t in targets} != PLATFORMS:
        raise ValueError("A published release requires all three platform archives")
    for target in targets:
        archive = args.out / target["archive"]
        if digest(archive) != target["sha256"] or archive.stat().st_size != target["bytes"]:
            raise ValueError(f"Archive changed after packaging: {archive}")
    manifest = args.out / "extension.json"
    manifest.write_bytes((json.dumps({**metadata, "targets": targets}, indent=2) + "\n").encode())
    signature = args.out / "extension.json.sig"
    subprocess.run([openssl(), "pkeyutl", "-sign", "-inkey", str(args.key), "-rawin", "-in", str(manifest), "-out", str(signature)], check=True)
    verify_signature(manifest, signature, args.public_key)
    print(manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    package = commands.add_parser("pack")
    package.add_argument("--engine", type=Path, required=True)
    package.add_argument("--ui", type=Path, required=True)
    package.add_argument("--platform", required=True)
    package.add_argument("--out", type=Path, required=True)
    package.set_defaults(run=pack)
    assemble = commands.add_parser("release")
    assemble.add_argument("--out", type=Path, required=True)
    assemble.add_argument("--key", type=Path, required=True)
    assemble.add_argument("--public-key", type=Path, default=ROOT / "release.pub")
    assemble.add_argument("--require-all", action="store_true")
    assemble.set_defaults(run=release)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
