# Open extensions live, and are released, in one public repository, installed on click

- **Date:** 2026-12-21
- **Status:** the repository and its MIT license accepted (Justin, 2026-12-21); releases from this
  repository and install on click proposed (asked by Benjamin 2026-12-21; awaiting Justin)

The Linear Map was built in Dialog's private distribution of Chauffeur, like Database and Office:
its signed binaries were public, its code was not. Justin asked whether it should be open source,
and Benjamin proposed it. Only Core was MIT "for now"
([core-mit-license](https://github.com/askdialog/chauffeur-core/blob/main/docs/adr/core-mit-license.md)),
which left the other repositories to a separate decision, and there were three source
repositories (public Core, the distribution, mobile). A repository per opened extension would have
added one each time.

The Linear Map already stands on public ground. It builds against the frozen SDK of a published
Core commit (`vendor/`), and talks to Core only through the extension host. Core declares it,
publicly: its id `linear_map`, its trusted key `linear_map.pub` and the Linear reads it uses
([linear-map-extension](https://github.com/askdialog/chauffeur-core/blob/main/docs/adr/linear-map-extension.md)).
Its code holds no Dialog default, service or secret. Its engine never holds the user's Linear key.

## Decision

Decided with Justin 2026-12-21, as Benjamin proposed it:

- **One public repository for every open extension**, `askdialog/chauffeur-extensions`, one folder
  per extension (`linear_map/` first), its code arriving by pull request. The distribution's
  history is never exposed. It is the fourth and last source repository: opening another
  extension later moves its folder here, a decision of its own, but no new repository.
- **MIT**, like Core: a root `LICENSE` and `THIRD_PARTY_NOTICES.md`, `license = "MIT"` in each
  extension's `Cargo.toml`, `package.json` and `SOURCE.json`. Contributions use MIT too. No
  package goes to crates.io or npm.
- **Each extension stays independent inside it**: its own Cargo workspace, lock, frozen SDK,
  version, `release.pub` and compatible Core range. No code is shared between extensions outside
  Core's SDK. Each names its author and its maintainer (`CODEOWNERS`).
- **Self-contained**: a README, contribution guide and security policy, and a public CI that, for
  each extension, typechecks and tests the UI, tests, lints and audits the engine and builds the UI
  against its frozen SDK. It needs no secret.
- Office and Database are unchanged: their source stays private.

Proposed by Benjamin 2026-12-21, replacing the release through the distribution that Justin
accepted the same day:

- **Released here.** `release.yml`, run by a maintainer, builds the three platforms of one
  extension, signs them with its key and publishes them on this repository as
  `<slug>-v<version>`, the tag on the commit built, the release notes naming the Core SDK's
  commit. The keys (`LINEAR_MAP_SIGNING_KEY`) live in the `release` environment: main only, a
  maintainer's approval before each run. Pull requests, and those from forks above all, never
  reach them. The workflow's own token publishes: no token writes to Core.
- **Core reads the releases here.** The extension's catalogue entry in Core names this
  repository.
- **Installed on click.** No distribution bundles an open extension: Settings › Extensions shows
  it with Install, and nothing installs it before that click, neither a bundled package nor an
  automatic update (`installed_by_default: false` in Core's catalogue). Once installed, it updates
  as any official extension.

Set aside: a repository per extension (a repository, CI and import for each), the extensions in
Core's repository (their pull requests and CI mixed with Core's, against keeping them optional
and released apart), and the release through the distribution, accepted first, which kept the
code here but its build, signature and publication there, through an import of this repository
in the distribution, and bundled the extension in Dialog's DMG.

## Consequences

- The distribution has no part in an open extension: no copy, no import, no signing key, no
  bundled package. Its draft that carried the Linear Map is closed.
- An open extension's key is held by this repository's maintainers. Moving it to another key is
  a Core change, since Core trusts one key per extension.
- Before the first commit, the files were reviewed for what GitHub would expose. The Linear Map's
  test fixtures use fictitious people, projects, repositories and team keys.
- Issues and pull requests of every open extension share one repository: labels or code owners
  per folder tell them apart.
- A user installs nothing until they choose to. Dialog's users find the Linear Map in Settings ›
  Extensions, not in their sidebar on first launch.
