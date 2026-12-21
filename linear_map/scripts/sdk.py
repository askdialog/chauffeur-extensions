#!/usr/bin/env python3
"""Freeze or verify/extract the reviewed private SDK without cross-repository CI credentials."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def freeze(source, allow_dirty=False):
    # Explicit source allowlist: no git metadata, credentials, node_modules, target or build output.
    dirty = bool(subprocess.check_output(["git", "-C", str(source), "status", "--porcelain"]))
    if dirty and not allow_dirty:
        raise ValueError("Commit the reviewed Core source before freezing; --allow-dirty is only for local development (CI refuses it)")
    tracked = subprocess.check_output(["git", "-C", str(source), "ls-files", "--cached", "--others", "--exclude-standard", "-z"]).decode().split("\0")
    files = {}
    for name in tracked:
        if not name or not (name in {"Cargo.toml", "Cargo.lock", "rust-toolchain.toml", "app/package.json", "app/bun.lock", "app/tsconfig.json", "app/tsconfig.app.json", "app/tsconfig.node.json", "app/vite.config.ts", "app/components.json", "app/postcss.config.js", "sidecar/src/version.ts", "SOURCE.json"} or name.startswith(("crates/", "app/src/", "app/sdk/", "protocol-ts/", "packages/core/"))):
            continue
        path = source / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"SDK input must be a regular source file: {name}")
        if any(part in {"node_modules", "target", ".git", ".env", "dist", ".chauffeur"} for part in Path(name).parts) or path.suffix in {".pem", ".key", ".p12", ".pfx"}:
            raise ValueError(f"Refusing build output or secret in SDK: {name}")
        files[name] = path.read_bytes() if allow_dirty else subprocess.check_output(["git", "-C", str(source), "show", f"HEAD:{name}"])
    manifest = files["Cargo.toml"].decode().replace('members = ["crates/*", "app/src-tauri"]', 'members = ["crates/*"]')
    files["Cargo.toml"] = manifest.encode()
    # The SDK contract is frozen as source, including its UI exports, not a prebuilt executable.
    provenance = {"repository": "https://github.com/askdialog/chauffeur-core", "commit": subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"]).decode().strip(), "dirty": dirty or allow_dirty, "files": {name: hashlib.sha256(data).hexdigest() for name, data in sorted(files.items())}}
    VENDOR.mkdir(exist_ok=True)
    archive = VENDOR / "core-sdk.tar.gz"
    with archive.open("wb") as output, gzip.GzipFile(fileobj=output, mode="wb", filename="", mtime=0) as zipped, tarfile.open(fileobj=zipped, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in sorted(files.items()):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o644
            tar.addfile(info, io.BytesIO(data))
    (VENDOR / "core-sdk.sha256").write_text(sha(archive) + "  core-sdk.tar.gz\n")
    (VENDOR / "core-sdk.json").write_text(json.dumps(provenance, indent=2) + "\n")
    print(archive)


def extract(output):
    archive = VENDOR / "core-sdk.tar.gz"
    expected = (VENDOR / "core-sdk.sha256").read_text().split()[0]
    if sha(archive) != expected:
        raise ValueError("Frozen SDK checksum mismatch; restore vendor/core-sdk.tar.gz")
    provenance = json.loads((VENDOR / "core-sdk.json").read_text())
    if not provenance["commit"] or len(provenance["commit"]) != 40:
        raise ValueError("Frozen SDK needs a source commit")
    output.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        if len(members) > 20000 or sum(m.size for m in members) > 64 * 1024 * 1024:
            raise ValueError("Frozen SDK exceeds allowed limits")
        seen = set()
        for member in members:
            path = Path(member.name)
            if not member.isfile() or path.is_absolute() or ".." in path.parts or member.name in seen or member.name not in provenance["files"]:
                raise ValueError(f"Unexpected SDK archive entry: {member.name}")
            data = tar.extractfile(member).read()
            if hashlib.sha256(data).hexdigest() != provenance["files"][member.name]:
                raise ValueError(f"SDK source checksum mismatch: {member.name}")
            destination = output / path
            if destination.is_symlink() or any(p.is_symlink() for p in destination.parents):
                raise ValueError("Refusing SDK extraction through a symbolic link")
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
            seen.add(member.name)
        if seen != provenance["files"].keys():
            raise ValueError("SDK archive is missing reviewed sources")
    print(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--freeze", type=Path)
    action.add_argument("--extract", type=Path)
    parser.add_argument("--allow-dirty", action="store_true", help="local smoke snapshot only; CI refuses its provenance")
    args = parser.parse_args()
    freeze(args.freeze.resolve(), args.allow_dirty) if args.freeze else extract(args.extract.resolve())


if __name__ == "__main__":
    main()
