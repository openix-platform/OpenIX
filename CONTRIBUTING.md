# Contributing to OpenIX (Open Source IXP Manager)

Thank you for your interest in contributing to **OpenIX**! We welcome contributions from Internet Exchange operators, network engineers, peering coordinators, translators, and full-stack developers.

## Ways to Contribute
- **Switch & Route Server Drivers:** Add native polling or config templates for Arista EOS, Juniper Junos, Cisco NX-OS, ExtremeXOS, MikroTik RouterOS, BIRD 2/3, FRRouting, or OpenBGPD.
- **Translations (30 European Languages & Beyond):** Improve or add locale JSON files under `frontend/public/locales/`.
- **Bug Reports & Feature Requests:** Open an issue using our GitHub Issue Templates with reproducible steps and environment details.
- **Documentation:** Improve deployment guides, reverse-proxy examples, or Euro-IX IX-F / MANRS workflows in `docs/`.

## Development Setup
```bash
git clone https://github.com/openix-platform/OpenIX.git
cd OpenIX

# Backend (Python 3.12+)
python -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn main:app --app-dir backend --reload --port 8440

# Frontend (Node.js 20+)
cd frontend && npm ci && npm run dev
```

## Pull Request Checklist
1. Ensure all Python files compile cleanly (`python -m py_compile backend/*.py`).
2. Ensure clean UTF-8 encoding with zero mojibake across all edited files and locales.
3. Never commit hardcoded IPs, credentials, API keys, or third-party exchange data — use RFC 5398 ASNs (`64512`–`65534`) and RFC 5737 prefixes (`192.0.2.0/24`, `2001:db8::/32`).
4. Keep all contributions compatible with the **GNU General Public License v3.0 (GPL-3.0)**.
