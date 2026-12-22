# Changelog

All notable changes to **OpenIX** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [5.4.0] - 2026-12-22

### Added
- **Enterprise Brute-Force Defense & Interactive WAF CAPTCHA Wall (`backend/bruteforce_engine.py`):** Admin-toggleable protection with Auto/Custom threshold rules (`X` failed attempts in `Y` minutes → WAF CAPTCHA trap, temporary IP block, or alert), trapping confirmed brute-force IPs behind a dedicated `WafChallengeOverlay` CAPTCHA checkpoint.
- **Admin Security Center (`/admin/security-center`):** Executive metrics and live paginated views for attack logs, **Existing vs Non-Existent Account** probing analysis, attacker IP management (WAF/Block/Unblock), editable professional ISP Abuse Report template, and modern auto-saving toggle switchers.
- **Automated ISP Abuse Reporting & GeoIP/ASN Enrichment:** Automatic RIPEstat ASN, ISP, country flag, and official `abuse-mailbox` discovery with single-page report preview and 1-click or automatic dispatch when confirmed brute-force limits are exceeded.
- **Rich Tabulated User Security Email Alerts:** Corporate HTML security alerts with country flag, IP, ISP/ASN, browser, and UTC timestamp on failed sign-ins, **20+ failed login brute-force warnings**, and password reset requests ("Was this you?").

### Fixed
- **Non-ASCII / Turkish Character CAPTCHA & `compare_digest` Hardening:** Converted `secrets.compare_digest` calls in `security_guard.py`, `security_ext.py`, and `ai_orchestrator.py` to UTF-8 byte comparisons (eliminating `HTTP 500 TypeError` when non-ASCII letters such as `Ğ`, `Ş`, `İ` are typed) and hardened `CaptchaBox.jsx` with ASCII sanitization and `refreshKey` auto-refresh.

## [5.3.0] - 2026-12-22

### Added
- **PeeringDB-Style Member Profile Privacy & Connections:** Granular per-field contact visibility switchers (NOC, Peering, Abuse, Phone, Website, Looking Glass, Social Links) defaulting strictly to **hidden (`false`)**, social media account badges (LinkedIn, X/Twitter, GitHub, Telegram, Instagram, YouTube, Discord), and a PeeringDB-style **IX Connections** table where the member's local exchange connection (e.g., VER-IX) defaults to visible (`true`).
- **Company Posts (`Duyuru` / `Bilgilendirme`) & Discover (`/discover`):** Authenticated Discover feed with Announcement and Information card types, `discover` vs `profile_only` visibility controls, Image/GIF/MP4/WEBM media uploads with magic-byte validation and HTTP Range streaming, SEO-indexed single-post URLs (`/post/:slug`) automatically included in `sitemap.xml` and `robots.txt`, and post deletion for owners/admins.
- **Custom Theme-Matched Media Viewer (`MediaViewerModal`):** Full lightbox and custom video/GIF player with play/pause, timeline scrubber, mute, loop, keyboard shortcuts, and fullscreen support.
- **Member Friendships & Instagram-Style 24h Stories:** Mutual friend request workflow (send/accept/reject/remove), top Story rings bar with unseen gradient halo, full-screen segmented progress-bar Story viewer (`StoryViewerModal`) supporting Image/GIF/Video/text cards, 24-hour expiration, view counters, and delete support.

### Security
- **CIS-Hardened Non-Root Container & 0-CVE Runtime:** Upgraded to `node:22-alpine`, non-root `openix` (`UID/GID 10001`), removed `pip`/`setuptools`/`ensurepip` from final runtime image, and verified 6/6 green Enterprise Security CI checks (Trivy, Semgrep, Gitleaks, Syft CycloneDX SBOM, pip-audit/Bandit, npm audit).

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
