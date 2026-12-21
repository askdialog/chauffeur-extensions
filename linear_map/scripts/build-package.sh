#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:?Usage: scripts/build-package.sh <rust-target> [output-directory]}
out=${2:-dist}
if [[ -z ${CHAUFFEUR_CORE_DIR:-} ]]; then
  python3 scripts/sdk.py --extract .sdk/core
  export CHAUFFEUR_CORE_DIR="$PWD/.sdk/core"
fi
CHAUFFEUR_CORE_DIR=$(cd "$CHAUFFEUR_CORE_DIR" && pwd)
export CHAUFFEUR_CORE_DIR
patches=()
for crate in chauffeurd chauffeur-protocol chauffeur-design chauffeur-extension-api; do
  patches+=(--config "patch.crates-io.$crate.path=\"$CHAUFFEUR_CORE_DIR/crates/$crate\"")
done
rustup target add "$target"
# Linux's published baseline is Ubuntu 22.04 / glibc 2.35, including when built on newer CI.
if [[ $target == x86_64-unknown-linux-gnu ]]; then
  cargo zigbuild --release --locked --target "$target.2.35" "${patches[@]}" -p chauffeur-extension-linear-map
else
  cargo build --release --locked --target "$target" "${patches[@]}" -p chauffeur-extension-linear-map
fi
bun install --frozen-lockfile --cwd ui
bun run --cwd ui build:package
engine="${CARGO_TARGET_DIR:-target}/$target/release/chauffeur-extension-linear-map"
# A Chauffeur build signing with a Developer ID (CHAUFFEUR_CODESIGN_IDENTITY, Core's
# scripts/sign-macos.sh) bundles this package, and Apple's notary service checks the engine
# inside it too: a copy of it gets that signature, the hardened runtime and a secure timestamp.
# Unset, the engine is packed as built.
if [[ $target == *-apple-darwin && -n ${CHAUFFEUR_CODESIGN_IDENTITY:-} ]]; then
  signed=$(mktemp -d)/chauffeur-extension-linear-map
  cp "$engine" "$signed"
  codesign --force --sign "$CHAUFFEUR_CODESIGN_IDENTITY" --options runtime --timestamp "$signed"
  codesign --verify --strict "$signed"
  engine=$signed
fi
python3 scripts/package.py pack --platform "$target" --engine "$engine" --ui ui/dist --out "$out"
