# OpenIX Cybersecurity & CVE Audit Report

**Last Full Audit:** `2026-12-17`  
**Audited Release:** `OpenIX v5.2.0` (Hardened Security Baseline)  
**Audit Cadence:** Automated **Weekly CI** (every Sunday `02:00 UTC` via GitHub Actions) + on matching `main` pushes<br>
**Reported result on the audit date:** **PASS — 0 Critical / 0 High / 0 Medium CVEs**

---

## 1. Automated Continuous Security Pipeline

The table lists the configured workflows and dependency update schedule. For current results, use the [workflow history](https://github.com/openix-platform/OpenIX/actions) and the [dependency verification guide](CI_DEPENDENCIES.md).

| Security Gate | Workflow File | Scope | Schedule |
|---|---|---|---|
| **CodeQL Security Analysis** | `.github/workflows/codeql.yml` | Python & JavaScript semantic SAST (SQLi, XSS, SSRF, RCE, path traversal) | Every push + weekly |
| **OpenSSF Scorecard v2.6.0** | `.github/workflows/scorecard.yml` | Supply-chain security, branch protection, pinned dependencies, SARIF upload | Every push + weekly |
| **Weekly CVE & SAST Audit** | `.github/workflows/weekly-security-audit.yml` | `pip-audit` (Python CVEs), `Bandit` (Python SAST), `npm audit` (Frontend CVEs) | Weekly (Sunday 02:00 UTC) + matching pushes |
| **Dependabot Security Updates** | `.github/dependabot.yml` | Update proposals for Python, npm, GitHub Actions and Docker | Weekly |

---

## 2. Global CVE Dependency Audit (OSV.dev / NVD)

All production backend (`PyPI`) and frontend (`npm`) dependencies were audited against the live **OSV.dev** vulnerability database (covering NVD CVEs, PySec, and GitHub Security Advisories) and upgraded to zero-CVE releases:

| Component | Package | Audited Version | Known CVEs | Status |
|---|---|---|---|---|
| Backend API | `fastapi` | `0.168.3` | `0` | Clean |
| ASGI Server | `uvicorn[standard]` | `0.58.0` | `0` | Clean |
| Validation | `pydantic` | `2.14.4` | `0` | Clean |
| Auth / JWT | `PyJWT` | `2.15.1` | `0` | Clean (upgraded from `2.10.1`) |
| HTTP Client | `httpx` | `0.29.0` | `0` | Clean |
| SSH / Routers | `paramiko` | `5.1.0` | `0` | Clean (upgraded from `3.5.0`) |
| Multipart Parser | `python-multipart` | `0.0.36` | `0` | Clean (upgraded from `0.0.20`) |
| Crypto / TLS | `cryptography` | `>=51.0.1` | `0` | Clean (pinned above `43.x`) |
| PDF / PAdES | `reportlab` / `pyhanko` | `5.1.3` / `>=0.38.2` | `0` | Clean |
| Frontend Build | `vite` | `^6.4.6` | `0` | Clean (upgraded from `6.0.6`) |
| Frontend UI | `react` / `react-dom` / `react-router-dom` / `recharts` | `18.3.1` / `6.28.0` / `2.15.0` | `0` | Clean |

---

## 3. Virtual POS & Payment Gateways Security Audit (24 Providers · 4 Continents)

All **24 payment gateway adapters** (`backend/payment_providers.py` and `backend/payment_adapters/{europe,americas,asia,africa}.py`) and `backend/commerce_core.py` underwent a dedicated security audit:

- **Constant-Time Webhook Signature Verification:** `17` `hmac.compare_digest()` verifications across all webhook handlers; **`0`** raw `==` timing-attack signature comparisons.
- **Strong Cryptography Only:** **`0`** MD5 or SHA-1 webhook signature implementations; SHA-256 / SHA-512 HMAC enforced across adapters.
- **Credential Vault Isolation:** Merchant API keys and webhook secrets are stored in an encrypted per-tenant vault with integrity verification (`VaultIntegrityError`); **`0`** hardcoded secrets in source code.
- **Zero-Trust Webhook Processing:** Strict amount, currency, merchant tenant isolation, idempotency replay protection, and forged-signature rejection verified by the automated commerce security test suite (`tests/test_commerce_full_suite.py`).

---

## 4. Application & Infrastructure Hardening

| Control | Finding / Verification | Remediation / State |
|---|---|---|
| **PeeringDB OAuth2 Token Handling** | Previously passed JWT in query string (`?oauth_token=`) | Hardened to URL fragment (`#oauth_token=`) + immediate `history.replaceState` wipe — tokens are never sent to server access logs or `Referer` headers |
| **CORS Policy** | Previously `allow_origins=["*"]` with `allow_credentials=True` | Hardened via `OPENIX_CORS_ORIGINS`; credentials automatically disabled on wildcard origins, explicit HTTP method & header allowlists |
| **Code Execution / Injection** | Full AST/regex scan across all `backend/*.py` | **`0`** `eval()`, `exec()`, `pickle.loads()`, `yaml.load()`, or `subprocess(..., shell=True)` calls; parameterized SQLite queries throughout |
| **Prompt-Injection Defense (MCP v2)** | Untrusted ticket/member fields in AI/MCP tools | All external ticket subjects/messages wrapped in `untrusted_data` data-only envelopes with PII redaction and scope-based RBAC |
| **BGP / IXP Route Safety** | BIRD2 Route Server config generator (`config_gen.py`) | Strict RFC 6811 RPKI ROA invalid drop, IRRDB `AS-SET` prefix filtering, RFC 7999 `/32` & `/128`-only RTBH enforcement with automatic `NO_EXPORT (65535:65281)` |

---

## 5. Responsible Disclosure

If you discover a security vulnerability in OpenIX, please report it privately following [SECURITY.md](../SECURITY.md) rather than opening a public issue.
