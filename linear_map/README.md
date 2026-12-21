# Chauffeur Linear Map extension

Official independently installed Linear Map engine and UI for Chauffeur: the user's Linear
projects as trees (project ▸ milestones ▸ tasks) with the agents working on them, their chats,
and the tasks ready to start (docs/adr/linear-map-extension.md in chauffeur-core).

- `daemon/`: supervised native executable. It keeps the map's own state (pins, project agents,
  display, the last reading of Linear) in the extension's private SQLite through Core's storage
  broker. It never reaches Linear: Core reads it (`linear.projects`, `linear.project`,
  `linear.issues`) with the user's key, and moves a started task to In Progress when its
  workspace is created, as for any workspace.
- `ui/`: independently built IIFE and styles, using Core's shared UI SDK: the global view
  (Live: Overview and Multitasks, Tasks) and the workspace's Agent context tab.
- `scripts/`: reproducible packages, signing and frozen SDK verification.

Build a target with `scripts/build-package.sh aarch64-apple-darwin`. Typecheck and test the UI
with `scripts/check-ui.sh`. Set `CHAUFFEUR_CORE_DIR` to a Core source folder to build against
unreleased Core changes; the frozen SDK in `vendor/` must come from a Core commit that declares
the `linear_map` extension. Releases use `linear_map-v<version>` tags on this repository, built and
signed by `.github/workflows/release.yml` with the key whose public half is `release.pub`
(`LINEAR_MAP_SIGNING_KEY` in the `release` environment).

## Install

In Chauffeur, **Settings › Extensions**, **Install** on the Linear Map. Chauffeur downloads the
signed release from this repository's releases and checks its signature before running it.
Nothing installs it before that click.

## Author

Created by Benjamin Changala ([@bchangal](https://github.com/bchangal)), who maintains it.
