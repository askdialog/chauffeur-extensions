# Security

## Reporting a vulnerability

Report it privately through GitHub's private vulnerability reporting: the repository's
**Security** tab → **Report a vulnerability**. Do not open a public issue, pull request or
discussion for it. Say what is affected, how to reproduce it, and what an attacker gains. The
maintainers answer there and agree with you on a fix and a disclosure date.

## Scope

- **An extension's engine**: reaching data or Core services beyond what the extension host grants
  it, or another extension's state.
- **An extension's interface**: running content from a ticket, a chat or a pull request as code,
  or acting for the user without their click.
- **The package and its signature checks** (`scripts/package.py`, `scripts/sdk.py`): a package or
  frozen SDK accepted with content it does not declare.

Chauffeur Core itself, which installs, verifies and supervises extensions, has its own
[security policy](https://github.com/askdialog/chauffeur-core/security/policy). Issues in Linear,
GitHub or other services an extension reads are out of scope: report them to those projects.
