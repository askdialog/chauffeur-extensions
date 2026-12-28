# Contributing

Thanks for helping. Each extension has a maintainer ([CODEOWNERS](.github/CODEOWNERS)) who reviews
its pull requests and decides what goes in. For anything larger than a fix, open an issue first and
say what you want to change and why.

## Set up

Install [Rust](https://rustup.rs) (each extension's `rust-toolchain.toml` picks the version),
[Bun](https://bun.sh) 1.4 and Python 3.12. Then, in the extension's folder:

```sh
python3 scripts/sdk.py --extract .sdk/core   # the frozen Core SDK, once
scripts/check-ui.sh                          # typecheck and test the interface
```

The engine takes Core's crates from that SDK: pass the same `--config patch.crates-io…` options as
`scripts/build-package.sh`, or add them to your Cargo config as CI does
([.github/workflows/ci.yml](.github/workflows/ci.yml)).

To work against a Core checkout with unreleased changes, set `CHAUFFEUR_CORE_DIR` to it.

## Versions

`daemon/Cargo.toml` carries the extension's version, with its `Cargo.lock`. An installed extension
only takes a newer one, so every release needs its own.

`requires_core`, in `extension.toml`, says which Chauffeur runs it: from the oldest Core that has
what the engine uses to the next major version, excluded (`>=0.51.1, <2.0.0`). Chauffeur does not
start an extension outside that range. Before a major version of Chauffeur, try the extension on it,
raise that bound and Core's in `daemon/Cargo.toml`, and release it first: it then updates on the
Chauffeur already installed.

## Before opening a pull request

In the extension's folder:

```sh
scripts/check-ui.sh
cargo fmt --all
cargo clippy --all-targets   # no warnings
cargo test
```

Tests never use your real `~/.chauffeur` or a real Linear workspace: fixtures are fictitious.

## Pull requests

Commit messages read `type(scope): subject`, the scope being the extension (`fix(linear-map): …`).
Pull requests land by squash. Contributions are under the MIT license.

## Decisions

A change of behaviour that the maintainers settle gets a record in [docs/adr](docs/adr/README.md),
in the same pull request.

## Conduct and security

Follow the [code of conduct](CODE_OF_CONDUCT.md). Report a vulnerability privately, as
[SECURITY.md](SECURITY.md) says.
