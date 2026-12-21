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
[Core's releases](https://github.com/askdialog/chauffeur-core/releases) (tags `<extension>-v<version>`),
checks the signature against the key Core trusts for it, and keeps it up to date.

## How releases work

An extension is built and signed by Dialog's distribution of Chauffeur from a pinned commit of
this repository, then published on Core. The signing keys are never in this repository: a pull
request here reaches users only through that import and a signed release.

## Develop

Each extension builds against the frozen SDK in its `vendor/` folder, so a Core checkout is not
needed. See the extension's own README, and [CONTRIBUTING.md](CONTRIBUTING.md).
