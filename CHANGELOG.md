# Changelog

All notable changes to **OpenIX** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [5.2.0] - 2026-12-17

### Added
- **4-Continent, 24 Virtual POS Payment Gateway Hub:** Native payment abstraction supporting 24 virtual POS and regional acquiring rails across Europe, North America, Asia-Pacific, and EMEA/LATAM with currency-aware checkout and webhook verification.
- **Self-Uploaded Operator & ISP Signatures:** End-to-end digital signature and official stamp upload workflow for IXP operators and member ISPs embedded into generated agreements, LOAs, and commercial PDF documents without committing private assets to source control.
- **Multi-MCP Bridge v2:** Upgraded Model Context Protocol (MCP) server and multi-provider bridge exposing read-only diagnostics, subscription/order queries, ticket inspection, and safe isolated template/branch proposals.
- **8-Status Service Ticket Workflow:** Full lifecycle NOC & commercial ticketing pipeline (`open`, `triaged`, `in_progress`, `waiting_member`, `waiting_vendor`, `escalated`, `resolved`, `closed`) with audit history and SLA tracking.
- **BIRD 2 RFC 7999 RTBH Filtering:** Explicit RFC 7999 `BLACKHOLE` `(65535, 666)` and Large Community `(IXP_ASN, 666, 0)` exception in BIRD 2 Route Server IPv4 (`/32`) and IPv6 (`/128`) import filters with bogon protection, `NO_EXPORT` tagging, and RPKI `ROA_INVALID` rejection.
- **30 European & Global UI Locales:** Complete 30-language i18n coverage verified for key parity and zero UTF-8 mojibake in CI.
- **OpenSSF & Repository Governance Hygiene:** Added `GOVERNANCE.md`, `MAINTAINERS.md`, `CHANGELOG.md`, `.github/FUNDING.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/dependabot.yml`, GitHub CodeQL (`codeql.yml`), and OpenSSF Scorecard (`scorecard.yml`) workflows.

### Changed
- **Setup Wizard Hardening:** Hardened initial bootstrapping flow with strict operator input validation, safe default secret/network boundaries, and zero-placeholder production readiness checks.
- **Euro-IX IXPDB Live Probe:** Updated live Euro-IX verification in `backend/health_check_engine.py` to query `https://ixpdb.euro-ix.net/en/explore/ixp/{ixf_id}/` with HTTP 200 and soft-404 page validation.
- **Security Policy & Code of Conduct:** Updated `SECURITY.md` with `5.2.x`/`5.1.x` support matrix, 48-hour triage SLA, 14-day coordinated CVE disclosure process, and active security/NOC enforcement contacts in `CODE_OF_CONDUCT.md`.

## [5.1.0] - 2026-09-15

### Added
- **18-Point IXP Readiness & Health Check Engine:** Weighted A+ to F carrier-grade IXP audit covering PeeringDB API verification, Euro-IX IXPDB & IX-F v1.0 JSON schema compliance, MANRS verification, Cloudflare/Google DoH SPF & DMARC checks, HTTPS/TLS validation, and AS112 sinkhole configuration.
- **Public vs. Staff Health-Check Scoping:** Automatic stripping of internal IPs, paths, and operator runbooks from unauthenticated responses.
- **Production Full Route Server Config Generator:** One-click full RS config bundles for BIRD 2, MikroTik RouterOS v7, and FRRouting (FRR) with RFC 6811 RPKI ROA validation.

### Fixed
- Improved prefix length extraction and safe description escaping across multi-vendor BGP templates.

## [5.0.0] - 2026-06-01

### Added
- **OpenIX v5 Architecture:** Modern FastAPI (Python 3.12+) backend and React/TypeScript frontend for neutral Internet Exchange Points.
- **Multi-Vendor Network Automation:** Member peering config generation and port security templates for BIRD 2, FRRouting, MikroTik RouterOS v7, and Arista EOS.
- **Member Portal, Billing & Telemetry:** Member onboarding, Peering LAN IPv4/IPv6 IPAM, Looking Glass integration, sFlow/SNMP traffic telemetry, automated invoicing, and Euro-IX IX-F v1.0 JSON member list export (`/ixf-members.json`).

[5.2.0]: https://github.com/openix-platform/OpenIX/releases/tag/v5.2.0
[5.1.0]: https://github.com/openix-platform/OpenIX/releases/tag/v5.1.0
[5.0.0]: https://github.com/openix-platform/OpenIX/releases/tag/v5.0.0
