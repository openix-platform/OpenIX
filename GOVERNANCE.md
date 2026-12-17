# OpenIX Project Governance

## 1. Mission & Stewardship

**OpenIX** is a community-driven, free and open-source Internet Exchange Point (IXP) management platform designed to lower the operational barrier for neutral peering infrastructure worldwide.

The project operates under a **benevolent meritocratic open-source governance model** stewarded by the **OpenIX Platform Team** and founding maintainers from **VER-IX / OSNET TELEKOM**, with transparent public decision-making on GitHub.

## 2. Roles & Responsibilities

- **Contributors:** Anyone who submits issues, bug fixes, pull requests, translations (30+ locales), switch/route-server templates, or documentation improvements.
- **Triage & Area Reviewers:** Trusted community members recognized for consistent contributions in specific domains (e.g., BGP/BIRD2/FRR/MikroTik routing filters, frontend i18n, health-check/registry compliance, billing/commerce).
- **Core Maintainers:** Listed in [MAINTAINERS.md](MAINTAINERS.md). Core Maintainers hold merge rights on `main`, manage releases, review security advisories, and uphold architectural integrity, MANRS/Euro-IX standards compliance, and the Code of Conduct.

New Core Maintainers are nominated by existing maintainers based on sustained, high-quality contributions and approved by lazy consensus (no sustained objections within 7 calendar days).

## 3. RFC & Pull Request Review Process

### Routine Changes (Bug Fixes, Translations, Tests, Docs)
1. Open a Pull Request against `main` using [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).
2. Automated CI workflows (`ci-commerce-i18n.yml`, `codeql.yml`, `scorecard.yml`) must pass cleanly.
3. At least **one Core Maintainer** reviews and approves the PR before merging.

### Architectural & Standards Changes (RFC Process)
Changes affecting core database schemas, BGP Route Server policy semantics (e.g., RFC 6811 RPKI, RFC 7999 RTBH, Euro-IX IX-F JSON v1.0), MCP tool interfaces, authentication/authorization, or breaking API contracts follow a lightweight RFC process:
1. Open a GitHub Issue or Discussion prefixed with `[RFC]` describing motivation, security implications, backward compatibility, and migration path.
2. Allow a minimum **7-day public comment window** for IXP operators and contributors.
3. Decisions are made by consensus among participating maintainers; when consensus cannot be reached, Core Maintainers resolve by simple majority vote recorded publicly in the issue.

## 4. Release Policy

- **Versioning:** OpenIX strictly follows [Semantic Versioning 2.0.0](https://semver.org/):
  - `MAJOR`: Breaking API, database schema, or protocol changes requiring migration steps.
  - `MINOR`: Backward-compatible features, drivers, locales, and standards updates (e.g., `5.1.0`, `5.2.0`).
  - `PATCH`: Bug fixes, security patches, and dependency updates (e.g., `5.2.1`).
- **Release Cadence & Notes:** All releases are tagged in Git, published via GitHub Releases, and documented in [CHANGELOG.md](CHANGELOG.md).
- **Security Releases:** Vulnerability fixes follow the SLA and coordinated disclosure timeline documented in [SECURITY.md](SECURITY.md).

## 5. Licensing & Contribution Terms

- OpenIX is licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)** — see [LICENSE](LICENSE).
- All contributions submitted to OpenIX are accepted under the inbound = outbound principle (`GPL-3.0-or-later`) with no Contributor License Agreement (CLA) barrier.
- OpenIX never accepts proprietary closed-source blobs, hardcoded third-party credentials, or non-free assets into the repository.

## 6. Conflict of Interest & Neutrality

OpenIX is committed to vendor-neutral, exchange-neutral public-interest internet infrastructure. Core Maintainers and corporate sponsors must not use governance authority to favor a single commercial switch vendor, carrier, or private exchange over open IETF/Euro-IX/MANRS standards.
