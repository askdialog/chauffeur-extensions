"""Publish one signed extension on this repository, its tag on the commit it was built from."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
REPO = "askdialog/chauffeur-extensions"
NAMES = {"linear_map": "Linear Map"}


def validate(slug, folder, commit, root=ROOT):
    if slug not in NAMES:
        raise ValueError(f"Select one of {', '.join(NAMES.values())}")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("The release must identify the immutable commit it was built from")
    extension = root / slug
    spec = importlib.util.spec_from_file_location("extension_package", extension / "scripts/package.py")
    package = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(package)
    metadata = package.config()
    manifest = folder / "extension.json"
    signature = folder / "extension.json.sig"
    package.verify_signature(manifest, signature, extension / "release.pub")
    release = json.loads(manifest.read_text())
    if {k: v for k, v in release.items() if k != "targets"} != metadata:
        raise ValueError("Signed package does not match the selected source version")
    targets = release["targets"]
    if len(targets) != 3 or {t["platform"] for t in targets} != package.PLATFORMS:
        raise ValueError("Publish all three platforms together")
    files = [manifest, signature]
    for target in targets:
        name = target["archive"]
        if Path(name).name != name or not name.endswith(".tar.gz"):
            raise ValueError("Invalid extension archive path")
        path = folder / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size != target["bytes"]:
            raise ValueError("Archive size or type does not match its signed descriptor")
        if hashlib.sha256(path.read_bytes()).hexdigest() != target["sha256"]:
            raise ValueError("Archive checksum does not match its signed descriptor")
        files.append(path)
    sdk = json.loads((extension / "vendor/core-sdk.json").read_text())
    if sdk.get("dirty") or not re.fullmatch(r"[0-9a-f]{40}", sdk.get("commit", "")):
        raise ValueError("The frozen Core SDK must come from a committed Core source")
    return f"{slug}-v{metadata['version']}", sdk["commit"], files


def draft(tag):
    # A draft has no tag yet: `releases/tags/<tag>` answers 404 until it is published, so it is
    # found among the releases, which list drafts to a token that can push.
    pages = json.loads(subprocess.check_output([
        "gh", "api", f"repos/{REPO}/releases?per_page=100", "--paginate", "--slurp",
    ], text=True))
    drafts = [release for page in pages for release in page if release["tag_name"] == tag and release["draft"]]
    if len(drafts) != 1:
        raise ValueError(f"Expected one draft for {tag}, found {len(drafts)}")
    return drafts[0]


def verify_uploaded(tag, commit, files):
    release = draft(tag)
    expected = {path.name: (path.stat().st_size, "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()) for path in files}
    uploaded = {asset["name"]: (asset["size"], asset.get("digest")) for asset in release["assets"]}
    if uploaded != expected:
        raise ValueError("Uploaded draft does not match the verified extension files")
    if release["target_commitish"] != commit:
        raise ValueError("The extension tag must identify the commit it was built from")


def verify_tag(tag, commit):
    target = subprocess.check_output([
        "gh", "api", f"repos/{REPO}/commits/{tag}", "--jq", ".sha",
    ], text=True).strip()
    if target != commit:
        raise ValueError("The extension tag must identify the commit it was built from")


def publish(slug, folder, commit):
    tag, sdk, files = validate(slug, folder, commit)
    subprocess.run(["gh", "api", f"repos/{REPO}/git/commits/{commit}", "--silent"], check=True)
    version = tag.split("-v")[1]
    # Never overwrite an existing publication, including a partial draft. A retry requires review
    # and removal of that draft first.
    subprocess.run([
        "gh", "release", "create", tag, "--repo", REPO, "--target", commit,
        "--draft", "--latest=false", "--title", f"{NAMES[slug]} {version}",
        "--notes", f"Signed release of the Chauffeur {NAMES[slug]} extension, built from {commit} "
                   f"against the Core SDK of askdialog/chauffeur-core@{sdk}. Install or update it in "
                   "Chauffeur, Settings › Extensions.",
        *map(str, files),
    ], check=True)
    verify_uploaded(tag, commit, files)
    subprocess.run(["gh", "release", "edit", tag, "--repo", REPO,
                    "--draft=false", "--latest=false"], check=True)
    # Publication creates the tag on the draft's target, already checked above.
    verify_tag(tag, commit)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slug", choices=tuple(NAMES))
    parser.add_argument("folder", type=Path)
    parser.add_argument("commit", help="The commit the packages were built from")
    args = parser.parse_args()
    publish(args.slug, args.folder.resolve(), args.commit)
