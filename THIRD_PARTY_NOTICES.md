# Third-party notices

The MIT license of this repository applies to its own code and documentation. Third-party material
retains its original license and attribution.

## Vendored source

- **Chauffeur Core SDK** — each extension's `vendor/core-sdk.tar.gz`, a frozen copy of
  [askdialog/chauffeur-core](https://github.com/askdialog/chauffeur-core) at the commit recorded in
  `vendor/core-sdk.json`, under Core's MIT license.

## Dependencies

Rust and JavaScript dependencies retain their own licenses. Each extension's `Cargo.lock` and
`ui/bun.lock` record the versions used; an extension's interface bundles its JavaScript
dependencies (such as `lucide-react`, ISC) into its release.
