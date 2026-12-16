<p align="center">
  <img src="frontend/public/brand/openix-logo-light.svg" alt="OpenIX — Open-Source Internet Exchange Platform" width="320" />
</p>

<h1 align="center">OpenIX v4.0 — Modern Open-Source Internet Exchange (IXP) Platform</h1>

<p align="center">
  <strong>A production-grade, carrier-neutral IXP management platform built with React, FastAPI, real switch telemetry, Visual Page Builder, Speed Test, automated PDF Interconnection Agreements, 104-model Multi-Agent AI/MCP Orchestration, and 30 European languages.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-4.0.0-059669?style=for-the-badge" alt="Version 4.0.0" />
  <img src="https://img.shields.io/badge/License-GNU%20GPL%20v3.0-0284c7?style=for-the-badge" alt="GNU GPL v3.0 License" />
  <img src="https://img.shields.io/badge/Euro--IX-IX--F%20v1.0-0f172a?style=for-the-badge" alt="Euro-IX IX-F v1.0" />
  <img src="https://img.shields.io/badge/Languages-30%20European-10b981?style=for-the-badge" alt="30 European Languages" />
  <img src="https://img.shields.io/badge/MCP-JSON--RPC%202.0-4f46e5?style=for-the-badge" alt="MCP JSON-RPC 2.0" />
</p>

---


## What's New in v4.1.0 — Grade-A Performance & 4/4 Agentic Search

- **Grade-A Core Web Vitals (Desktop & Mobile):** 38 secondary routes split via `React.lazy` (~75% smaller initial homepage JS), zero-waterfall `window.__OPENIX_BOOT__` SSR hydration (`0` JSON API waterfalls on `/`, `CLS ~0.000`, `TTFB <70ms`, `FCP ~200ms`), non-blocking async fonts, responsive `srcSet` WebP LCP preloading (`slide-1-sm.webp` ~35 KB on mobile), `GZipMiddleware`, immutable asset caching (`max-age=31536000`), and `HEAD` support.
- **4/4 Agentic Search & AI Discovery:** Dynamic `/llms.txt` & `/llms-full.txt` (llmstxt.org), `/.well-known/agent-card.json` (A2A), `/.well-known/ai-plugin.json`, AI-crawler-welcoming `/robots.txt` (`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`), 30-language `hreflang` `/sitemap.xml`, and full Schema.org JSON-LD `@graph` (`Organization`, `WebSite`, `Service`, `Dataset`, `FAQPage`).
- **Speed Test (1000/1000 Mbps · 30s · Live Route Map & Auto NIC Uplink):** Same-origin HTTPS streaming proxy for member VPS agents, 3-tier automatic Linux NIC uplink speed detection, interactive SVG geographic route trace map, and strict per-user paginated history.

## Why OpenIX v4.0?

Internet Exchanges deserve modern, fast, secure, and zero-legacy infrastructure software. **OpenIX** replaces brittle PHP monoliths with a unified, container-native **React + FastAPI** architecture that deploys in under 2 minutes with a guided Setup Wizard, strict **PeeringDB OAuth2** verified onboarding, real-time switch polling (MikroTik RouterOS SSH/REST & SNMP v2c), **Euro-IX IX-F v1.0** export feeds, and **MANRS** routing security verification.

### Core Capabilities at a Glance

| Category | Built-In OpenIX v4.0 Capabilities |
| :--- | :--- |
| **Visual Page Builder & 4 Themes** | Elementor-style 3-pane Kanban drag-and-drop builder, 4 distinct Homepage Theme Models (*Editorial Slider, Swiss Enterprise, Bento Modern, Minimal Carrier*), custom `/p/:slug` pages, dynamic Mega-Menu & Footer designer, Light/Dark mode, and full 30-language i18n. |
| **Speed Test & ASN Nodes** | Wire-speed multi-stream Download/Upload, RFC 3550 Jitter, Min/Avg/Median/P95/P99 RTT, Packet Loss, Loaded Latency & **Bufferbloat Grading (A+–D)**, MikroTik RouterOS `/ping` & `/tool bandwidth-test` probes, plus a **1-Line Bash Agent** allowing verified ASN members to host their own Speed Test VPS nodes. |
| **Global PDF Contracts Studio** | Auto-populated multi-page ReportLab **Interconnection Agreement PDFs** (13 global clauses + Annex A: Parties, Technical Parameters & Dual Signatures), 26 dynamic `{variable}` pills, Theme-Matched or Classic Legal PDF styles, member signed PDF upload, and Admin **Approve & Activate IX Port** workflow. |
| **104-Model AI & MCP Orchestrator** | Preloaded December 2026 104-model catalog (**Groq default `qwen/qwen3.8-27b`**, Google Gemini, DeepSeek, OpenAI ChatGPT, NVIDIA Build, Ollama Local & Cloud) with Free/Paid/Local/Trial badges, redundant failover providers, **atomic ticket collision locks**, per-customer persistent memory, **Multi-Agent Debate**, **MCP JSON-RPC 2.0 (`/api/v1/mcp`)** with ready-to-copy prompts for **Antigravity, Claude, Codex & DeepSeek**, and automated port delivery emails with initial Ping/Jitter tables. |
| **Public Member Network Cards** | Customizable `/u/:slug` operator showcase cards with **PNG/JPG/WEBP/GIF/MP4** cover banners, separate Light & Dark company logos, MANRS shimmer badges, live traffic metrics, and **10 granular visibility switchers**. |
| **Zero-Spoofing Security & Auth** | Mandatory **PeeringDB OAuth2** onboarding with automatic org/ASN/AS-SET sync, **WHOIS/RDAP 6-Digit Email OTP** ASN ownership verification, **Google Authenticator (TOTP) + Email 6-Digit 2FA**, adaptive flood CAPTCHA, and strict **Monitoring Ownership Isolation** (members can only embed graphs for their own verified ASNs). |
| **Modular Packages & Auto-Updater** | GitHub Releases version checker with Admin top notification banner, English release changelog viewer, Auto-Update toggle, and 6 toggleable **Modular Feature Packages**. |

---

## Visual Walkthrough (Light & Dark Mode)

> All screenshots below are captured from a clean OpenIX v4.0 instance using RFC 5398 documentation ASNs (`AS64512`–`AS64518`) and RFC 5737 documentation prefixes (`192.0.2.0/24`, `2001:db8::/64`).

### 1. Public Homepage — 4 Built-In Theme Models & Dark Mode
| Editorial Slider (Light) | Editorial Slider (Dark) |
| :---: | :---: |
| ![Editorial Light](docs/screenshots/03-homepage-editorial-light.png) | ![Editorial Dark](docs/screenshots/03-homepage-editorial-dark.png) |

| Swiss Corporate Grid | Bento Modern Showcase | Minimal Carrier Dark |
| :---: | :---: | :---: |
| ![Swiss Enterprise](docs/screenshots/04-homepage-swiss-light.png) | ![Bento Modern](docs/screenshots/04-homepage-bento-light.png) | ![Minimal Carrier](docs/screenshots/04-homepage-minimal-dark.png) |

---

### 2. Guided Setup Wizard & Illustrated PeeringDB OAuth2 Setup Guide
| Setup Wizard (Light) | PeeringDB OAuth2 Illustrated Guide |
| :---: | :---: |
| ![Setup Wizard](docs/screenshots/01-setup-wizard-light.png) | ![PeeringDB Guide](docs/screenshots/02-setup-peeringdb-guide-light.png) |

| Member Sign-In (PeeringDB OAuth2 · Light) | Member Sign-In (PeeringDB OAuth2 · Dark) |
| :---: | :---: |
| ![Login Light](docs/screenshots/05-login-peeringdb-light.png) | ![Login Dark](docs/screenshots/05-login-peeringdb-dark.png) |

---

### 3. Member Portal — Dashboard, Peering Matrix & Speed Test
| Operator Dashboard (Light) | Operator Dashboard (Dark) |
| :---: | :---: |
| ![Member Dashboard Light](docs/screenshots/06-member-dashboard-light.png) | ![Member Dashboard Dark](docs/screenshots/06-member-dashboard-dark.png) |

| Interactive Peering Matrix (Light) | Speed Test & Router Probe (Dark) |
| :---: | :---: |
| ![Peering Matrix](docs/screenshots/07-member-peering-matrix-light.png) | ![Speed Test Dark](docs/screenshots/08-member-speedtest-dark.png) |

---

### 4. Public Member Network Cards, Profile Studio, PDF Contracts & Support Tickets
| Public Member Network Card (Light) | Public Member Network Card (Dark) |
| :---: | :---: |
| ![Public Card Light](docs/screenshots/10-member-public-card-light.png) | ![Public Card Dark](docs/screenshots/10-member-public-card-dark.png) |

| Member Profile Studio (Light/Dark Logos, Cover, WHOIS ASN, 1-Line SpeedTest Node) | Member Interconnection Agreement PDF Portal |
| :---: | :---: |
| ![Profile Studio](docs/screenshots/09-member-profile-studio-light.png) | ![Member Contracts](docs/screenshots/11-member-contracts-pdf-light.png) |

| Live NOC Tickets with PNG/PDF Attachments (Light) | Live NOC Tickets with PNG/PDF Attachments (Dark) |
| :---: | :---: |
| ![Tickets Light](docs/screenshots/12-member-tickets-attachments-light.png) | ![Tickets Dark](docs/screenshots/12-member-tickets-attachments-dark.png) |

---

### 5. Dedicated Admin Control Plane — Page Builder, Contracts Studio, AI/MCP & Updater
| Admin Overview (Dark) | Visual Page Builder Studio (Light) |
| :---: | :---: |
| ![Admin Overview Dark](docs/screenshots/13-admin-overview-dark.png) | ![Page Builder Light](docs/screenshots/14-admin-page-builder-light.png) |

| Interconnection Agreements & PDF Contract Studio | Switches, Ports & Hardware Telemetry |
| :---: | :---: |
| ![Admin Contracts](docs/screenshots/16-admin-contracts-studio-light.png) | ![Admin Switches](docs/screenshots/15-admin-switches-ports-dark.png) |

| 104-Model AI Orchestrator Studio (Dark) | Native MCP JSON-RPC 2.0 & AI Prompts (Dark) |
| :---: | :---: |
| ![AI MCP Studio Dark](docs/screenshots/17-admin-ai-mcp-studio-dark.png) | ![MCP Prompts Dark](docs/screenshots/17b-admin-ai-mcp-prompts-dark.png) |

| System Updates & 6 Modular Feature Packages (Light) | Admin Speed Test & Node Fleet (Light) |
| :---: | :---: |
| ![Updates & Packages](docs/screenshots/18-admin-updates-packages-light.png) | ![Admin Speed Test](docs/screenshots/19-admin-settings-speedtest-light.png) |

---

## OpenIX v4.0 vs. Legacy IXP Manager

| Capability | OpenIX v4.0 | Legacy IXP Manager |
| :--- | :---: | :---: |
| **Stack & Architecture** | React 18 SPA + FastAPI (Single Container) | PHP / Laravel + MySQL + MRTG/RRD |
| **1-Command Docker / Podman Setup Wizard** | Yes (Interactive Wizard + Custom Port) | Manual Ansible / Multi-Service Config |
| **Visual Drag-and-Drop Page Builder + 4 Themes** | Yes (3-Pane Kanban + Custom Pages) | None |
| **30 European Languages + Full Dark & Light Mode** | Yes (Instant Flag Picker + Persistent) | English Only / Light Only |
| **Built-In Speed Test + 1-Line Member VPS Agent** | Yes (Bufferbloat, Jitter, RouterOS Probe) | None |
| **Auto-Populated PDF Interconnection Agreements** | Yes (ReportLab + Annex A + Approval Queue) | Manual External Process |
| **Multi-Agent AI (104 Models) & MCP JSON-RPC 2.0** | Yes (Failover, Atomic Locks, Debate, MCP) | None |
| **PeeringDB OAuth2 + WHOIS 6-Digit Email ASN OTP** | Yes (Mandatory Verified Onboarding) | Partial |
| **Public Member Network Cards (GIF/MP4 + Switchers)** | Yes (`/u/:slug` + 10 Visibility Toggles) | Static Member Table |
| **Euro-IX IX-F v1.0 Export & MANRS Badges** | Yes (`/ixf-members.json` + Live MANRS Sync) | Yes |

---

## Quick Start (1-Command Docker / Podman Deployment)

```bash
git clone https://github.com/openix-platform/OpenIX.git
cd OpenIX

# Build & run on your preferred host port (default 8080)
docker build -t openix:v4.0 .
docker run -d \
  --name openix \
  --restart unless-stopped \
  -p 8080:8080 \
  -v openix_data:/data \
  -e OPENIX_JWT_SECRET="$(openssl rand -hex 32)" \
  openix:v4.0
```

Then open `http://<your-server-ip>:8080/setup` to complete the guided installation wizard (including PeeringDB OAuth2 credentials, Exchange Legal Info for PDF Agreements, and Theme selection).

> **Note:** On first boot, OpenIX ships with clean generic defaults (`OpenIX`, `noc@yourmail.com`, `abuse@yourmail.com`), zero hardcoded third-party exchange data, and a clean global datacenter slider.

---

## Connecting External AI Agents via MCP (Model Context Protocol)

OpenIX exposes a native **MCP JSON-RPC 2.0** endpoint at `POST /api/v1/mcp` secured by an Admin-rotatable `X-MCP-Token` header:

```json
{
  "mcpServers": {
    "openix": {
      "url": "https://your-ixp.example/api/v1/mcp",
      "headers": {
        "X-MCP-Token": "oix_mcp_YOUR_ROTATED_TOKEN"
      }
    }
  }
}
```

Ready-to-copy prompts for **Antigravity, Claude, Codex, and DeepSeek** are built directly into **Admin → AI & MCP Studio → MCP Server & AI Prompts**.

---

## Hosting a Distributed ASN Speed Test Node (1-Line Bash)

Verified ASN operators can navigate to **Profile → Host Your Own ASN Speed Test Node**, register their Linux VPS host/port, and execute the generated 1-line command:

```bash
curl -fsSL 'https://your-ixp.example/api/v1/speedtest/agent-install.sh?token=<NODE_TOKEN>' | sudo bash
```

The installer configures a zero-dependency multi-threaded Python 3 systemd service (`openix-speedtest-agent.service`) with automatic CORS headers and 45-second live heartbeats back to the exchange.

---

## Documentation Suite

| Guide | Description |
| :--- | :--- |
| [**Installation & Production Deployment**](docs/INSTALLATION.md) | 1-command Docker/Podman deploy, Nginx/LiteSpeed HTTPS & WebSocket reverse proxy, PeeringDB OAuth2, Switches (MikroTik/SNMP), SMTP/SES, and zero-downtime upgrades. |
| [**Visual Feature Walkthrough (39 Light & Dark Screenshots)**](docs/FEATURES_AND_WALKTHROUGH.md) | Step-by-step illustrated tour of all 4 Homepage Themes, Page Builder, Member Portal, Speed Test, Public Member Cards, PDF Contracts, AI/MCP Studio, and Auto-Updater. |
| [**API, Euro-IX IX-F, Speed Test & MCP Guide**](docs/API_AND_MCP.md) | Euro-IX IX-F v1.0 feeds, native MCP JSON-RPC 2.0 server for Antigravity/Claude/Codex/DeepSeek, 104-model 2026 catalog, and 1-line bash member Speed Test VPS agent. |
| [**Global Interconnection Agreements & Governance**](docs/CONTRACTS_AND_GOVERNANCE.md) | Automated ReportLab legal PDF generation (13 clauses + Annex A), 26 dynamic variables, WHOIS 6-digit ASN OTP, and strict monitoring ownership isolation. |
| [**Global IXP Community Announcement**](docs/GLOBAL_IXP_ANNOUNCEMENT.md) | Ready-to-share introduction copy for Euro-IX, PeeringDB, and global peering communities. |

---

## License

Released under the **[GNU General Public License v3.0 (GPL-3.0)](LICENSE)** — free and open-source software for the global peering and Internet Exchange community, protecting open contributions and requiring derivative exchanges to remain open-source.
