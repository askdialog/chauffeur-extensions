#!/usr/bin/env bash
# Typechecks and tests the extension's UI (ui/) against Chauffeur's Core SDK: the frozen SDK of
# vendor/ extracted to .sdk/core, or the Core source folder in $CHAUFFEUR_CORE_DIR. Needs no
# checkout of chauffeur-core beside this repository.
#
#   scripts/check-ui.sh            typecheck, then tests
#   scripts/check-ui.sh typecheck
#   scripts/check-ui.sh test
#
# Core's app dependencies are installed (frozen) in the SDK folder: the UI's types and its tests
# use Core's React and CodeMirror, as the running app does, never copies of their own. Neither
# changes what `bun run build:package` bundles.
set -euo pipefail
cd "$(dirname "$0")/.."
what=${1:-all}
case $what in all | typecheck | test) ;; *) echo "Usage: scripts/check-ui.sh [typecheck|test]" >&2; exit 2 ;; esac

if [[ -z ${CHAUFFEUR_CORE_DIR:-} ]]; then
  python3 scripts/sdk.py --extract .sdk/core
  CHAUFFEUR_CORE_DIR=.sdk/core
fi
core=$(cd "$CHAUFFEUR_CORE_DIR" && pwd)
[[ -f $core/app/sdk/modules.ts && -d $core/app/src && -f $core/protocol-ts/src/index.ts ]] || {
  echo "$core is not a Core source folder (app/sdk, app/src, protocol-ts); unset CHAUFFEUR_CORE_DIR to use the frozen SDK" >&2
  exit 1
}
bun install --frozen-lockfile --cwd "$core/app"
bun install --frozen-lockfile --cwd ui

# Generated, not committed (ui/.check/ is ignored): the Core folder's absolute paths. The
# typecheck maps the shared packages to their types, the tests to the packages themselves.
mkdir -p ui/.check
python3 - "$core" <<'EOF'
import json, sys
core = sys.argv[1]
modules = f"{core}/app/node_modules"
source = {
    "@chauffeur/core/*": [f"{core}/app/src/*"],
    "@/*": [f"{core}/app/src/*"],
    "@chauffeur/protocol": [f"{core}/protocol-ts/src/index.ts"],
    "codemirror": [f"{modules}/codemirror"],
    "@codemirror/*": [f"{modules}/@codemirror/*"],
    "@lezer/*": [f"{modules}/@lezer/*"],
}
types = {**source, "react": [f"{modules}/@types/react"], "react/*": [f"{modules}/@types/react/*"],
         "react-dom": [f"{modules}/@types/react-dom"], "react-dom/*": [f"{modules}/@types/react-dom/*"]}
runtime = {**source, "react": [f"{modules}/react"], "react/*": [f"{modules}/react/*"],
           "react-dom": [f"{modules}/react-dom"], "react-dom/*": [f"{modules}/react-dom/*"]}
for name, paths in [("tsconfig.json", types), ("tsconfig.test.json", runtime)]:
    with open(f"ui/.check/{name}", "w") as out:
        json.dump({"extends": "../tsconfig.json", "compilerOptions": {"paths": paths}}, out, indent=2)
        out.write("\n")
EOF

cd ui
if [[ $what != test ]]; then node_modules/.bin/tsc --noEmit -p .check/tsconfig.json; fi
if [[ $what != typecheck ]]; then bun --tsconfig-override=.check/tsconfig.test.json test; fi
