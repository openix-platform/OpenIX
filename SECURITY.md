# Security Policy

## Supported Versions

OpenIX follows Semantic Versioning (`MAJOR.MINOR.PATCH`). Security patches are provided for the latest minor release and the immediately preceding minor release:

| Version | Status | Support Scope |
| :--- | :---: | :--- |
| `5.2.x` | Supported | Full bug fixes, security patches, and feature updates |
| `5.1.x` | Security fixes | Critical and high-severity security patches only |
| `< 5.1` | Unsupported | End of life — please upgrade to `5.2.x` |

## Reporting a Vulnerability

Because **OpenIX** manages mission-critical Internet Exchange Point (IXP) infrastructure, BGP Route Server policies (BIRD 2, FRRouting, MikroTik RouterOS v7), switch telemetry, billing ledgers, and operator authentication, **please do not disclose security vulnerabilities in public GitHub issues, pull requests, or discussions**.

### Private Reporting Channels

Please report vulnerabilities privately using either of the following channels:

1. **GitHub Security Advisories (GHSA — Preferred):**
   Open a private report via **Security -> Advisories -> Report a vulnerability** at [openix-platform/OpenIX/security/advisories](https://github.com/openix-platform/OpenIX/security/advisories).
2. **Direct Security Contact:**
   Email **security@ver-ix.com** with the subject prefix `[OpenIX Security]`.

### What to Include

To help us reproduce and triage your report rapidly, please include:

- Affected OpenIX version, deployment method (Docker / bare-metal), and component or API endpoint.
- Step-by-step reproduction instructions or a minimal proof-of-concept.
- Potential operational or security impact (e.g., BGP policy bypass, privilege escalation, tenant/member data exposure, RCE).
- Any suggested mitigation or patch, if known.

## Triage SLA & Coordinated Disclosure Process

We are committed to transparent, timely, and responsible handling of every valid report:

1. **48-Hour Triage SLA:** We acknowledge receipt of every vulnerability report within **48 hours** and assign a maintainer to validate severity (CVSS v3.1/v4.0) and affected versions.
2. **14-Day Coordinated Disclosure Target:** For confirmed vulnerabilities, we target releasing a patched version, requesting/publishing a **CVE identifier** via GitHub Security Advisories, and issuing a coordinated advisory within **14 days** (or an agreed embargo window for complex infrastructure fixes so IXP operators have time to patch safely).
3. **Credit & Transparency:** With your permission, reporters are credited in the GitHub Security Advisory and `CHANGELOG.md`.

## Security Hardening Notes for Operators

- Always run OpenIX behind TLS (HTTPS) with HSTS enabled and rotate `JWT_SECRET` / `SECRET_KEY` per deployment.
- Keep `backend/uploads/` (operator seals, ISP signatures, member attachments) and database files outside public static roots and never commit them to version control.
- Restrict BIRD 2 / FRR / switch management interfaces and RPKI RTR caches (`127.0.0.1:8282`) to isolated management networks.
