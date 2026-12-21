# Chauffeur extensions

Open source extensions for [Chauffeur](https://github.com/askdialog/chauffeur-core), under the
[MIT license](LICENSE). Each folder is one extension, with its own engine, interface, version,
frozen Core SDK and release key.

| Extension | What it does | Author |
|---|---|---|
| [Linear Map](linear_map/) | Your Linear projects as trees with the agents working on them, their chats, and the tasks ready to start. | Benjamin Changala ([@bchangal](https://github.com/bchangal)) |

## Install

Nothing to clone or build. In Chauffeur, open **Settings › Extensions** and click **Install** on
the extension. Chauffeur downloads its signed release from
[this repository's releases](https://github.com/askdialog/chauffeur-extensions/releases) (tags
`<extension>-v<version>`), checks the signature against the key Core trusts for it, and keeps it up
to date. Nothing is installed before that click.

## How releases work

A maintainer runs **Release an extension** ([release.yml](.github/workflows/release.yml)) on
`main`: it builds the extension for macOS (arm64, x64) and Linux, signs it with its key, and
publishes it here as `<extension>-v<version>`. The keys live in a protected environment that pull
requests never reach. Decisions behind this repository are in [docs/adr](docs/adr/).

## Develop

Each extension builds against the frozen SDK in its `vendor/` folder, so a Core checkout is not
needed. See the extension's own README, and [CONTRIBUTING.md](CONTRIBUTING.md).
