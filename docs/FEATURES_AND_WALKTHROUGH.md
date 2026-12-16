# OpenIX v4.0 — Visual Feature Walkthrough (Light & Dark Mode)

Every screen in OpenIX v4.0 supports **Light Mode**, **Dark Mode**, **30 European Languages**, and **mobile-first responsiveness** (`375px` verified with `0px` horizontal overflow).

---

## 1. Public Homepage & 4 Built-In Theme Models

Switch between 4 completely distinct homepage architectures directly from **Admin → Page Builder → Themes**:
1. **Editorial Slider** — Full-bleed 2K datacenter slider with live stats strip, services, 4-step roadmap, live ASN table, and PoP cards.
2. **Swiss Corporate Grid** — Architectural 2-column split hero with high-contrast typography and framed visual deck.
3. **Bento Modern Showcase** — Modular rounded Bento hero with integrated live exchange metrics cards.
4. **Minimal Carrier** — Crisp carrier-engineering layout optimized for ultra-fast peering overview.

| Editorial Slider (Light) | Editorial Slider (Dark) |
| :---: | :---: |
| ![Editorial Light](screenshots/03-homepage-editorial-light.png) | ![Editorial Dark](screenshots/03-homepage-editorial-dark.png) |

| Swiss Corporate Grid | Bento Modern Showcase | Minimal Carrier Dark |
| :---: | :---: | :---: |
| ![Swiss](screenshots/04-homepage-swiss-light.png) | ![Bento](screenshots/04-homepage-bento-light.png) | ![Minimal](screenshots/04-homepage-minimal-dark.png) |

---

## 2. Elementor-Style Visual Page Builder Studio

Navigate to **Admin → Page Builder**:
- **3-Pane Live Studio:** Left palette (1–4 Column Kanban Sections, 14 Drag-and-Drop Blocks, Custom `/p/:slug` Pages, Mega-Menu & Auth Buttons, 4 Themes & Brand Colors, Footer Designer), Center live WYSIWYG canvas (Desktop/Tablet/Mobile preview + Light/Dark toggle), and Right property inspector.
- **30-Language Content Editing:** Switch the active editing language in the top toolbar to localize any heading, button, or slide across all 30 European languages.

| Page Builder Studio (Light) | Page Builder Studio (Dark) |
| :---: | :---: |
| ![Page Builder Light](screenshots/14-admin-page-builder-light.png) | ![Page Builder Dark](screenshots/14-admin-page-builder-dark.png) |

---

## 3. Member Sign-In, PeeringDB OAuth2 & Dual 2FA

- **PeeringDB OAuth2 Verified Onboarding:** Automatically synchronizes organization name, authorized ASNs, website, and IRR AS-SET upon login.
- **Dual 2FA Support:** Members and admins can enable **Google Authenticator (RFC 6238 TOTP)**, **Email 6-Digit 2FA**, or both.

| Member Sign-In (Light) | Member Sign-In (Dark) |
| :---: | :---: |
| ![Login Light](screenshots/05-login-peeringdb-light.png) | ![Login Dark](screenshots/05-login-peeringdb-dark.png) |

---

## 4. Operator Dashboard & Interactive Peering Matrix

- Real-time aggregate traffic, 95th percentile & peak telemetry, RPKI ROA validation percentage, MANRS badges, and searchable/paginated Peering Matrix with bilateral Peering Request workflow.

| Operator Dashboard (Light) | Operator Dashboard (Dark) |
| :---: | :---: |
| ![Dashboard Light](screenshots/06-member-dashboard-light.png) | ![Dashboard Dark](screenshots/06-member-dashboard-dark.png) |

| Peering Matrix (Light) | Peering Matrix (Dark) |
| :---: | :---: |
| ![Peering Matrix Light](screenshots/07-member-peering-matrix-light.png) | ![Peering Matrix Dark](screenshots/07-member-peering-matrix-dark.png) |

---

## 5. Speed Test Engine & Distributed ASN Nodes

Available under **Looking Glass & Network Tools → Speed Test** (toggleable ON/OFF from Admin Settings):
- **Wire-Speed Throughput Mode:** Multi-stream Download/Upload, animated SVG gauge, live throughput waveform, Min/Avg/Median/P95/P99 RTT, RFC 3550 Jitter, Packet Loss %, Loaded DL/UL latency, and **Bufferbloat Grade (A+–D)**.
- **ASN / Target IP & RouterOS Probe Mode:** Measure micro-latency directly from the Exchange Core OR from registered **MikroTik RouterOS** routers toward any ASN, registered node, or custom IPv4/IPv6 target (including optional RouterOS-to-RouterOS `/tool bandwidth-test`).

| Speed Test (Light) | Speed Test (Dark) |
| :---: | :---: |
| ![Speed Test Light](screenshots/08-member-speedtest-light.png) | ![Speed Test Dark](screenshots/08-member-speedtest-dark.png) |

| Admin Speed Test & Node Fleet (Light) | Admin Speed Test & Node Fleet (Dark) |
| :---: | :---: |
| ![Admin Speed Test Light](screenshots/19-admin-settings-speedtest-light.png) | ![Admin Speed Test Dark](screenshots/19-admin-settings-speedtest-dark.png) |

---

## 6. Member Profile Studio & Public Member Network Cards (`/u/:slug`)

- **Separate Light & Dark Company Logos** + Avatar (PNG/JPG/WEBP/GIF) + **Rich Cover Banner (Image / Animated GIF / Looping MP4 up to 15 MB)**.
- **10 Granular Visibility Switchers:** Control exactly which fields (Cover, Avatar, Logo, Bio, ASNs, Live Traffic Graph, Peering Info, Contact Email, Website, Location) appear publicly at `/u/:slug`.
- **WHOIS/RDAP 6-Digit Email OTP:** Securely verify manual ASN ownership against official RIR WHOIS/RDAP contact emails.
- **Self-Hosted ASN Speed Test Node:** Register a VPS node for any verified ASN and copy the **1-line Bash Auto-Installer**.

| Member Profile Studio (Light) | Member Profile Studio (Dark) |
| :---: | :---: |
| ![Profile Light](screenshots/09-member-profile-studio-light.png) | ![Profile Dark](screenshots/09-member-profile-studio-dark.png) |

| Public Member Network Card (Light) | Public Member Network Card (Dark) |
| :---: | :---: |
| ![Public Card Light](screenshots/10-member-public-card-light.png) | ![Public Card Dark](screenshots/10-member-public-card-dark.png) |

---

## 7. Global PDF Interconnection Agreements & Support Tickets with Attachments

- **Admin Contracts Studio (`/admin/contracts`):** Toggle mandatory contract signing, choose Theme-Matched or Classic Minimal Legal PDF, insert 26 dynamic `{variables}`, review signed member PDFs, and click **Approve & Activate IX Port**.
- **Member Contract Portal (`/contracts`):** Auto-generates pre-filled multi-page ReportLab PDFs with Annex A, lets members download/print/sign/upload, and tracks approval status.
- **Live NOC Support Tickets (`/tickets`):** Supports PNG/JPG/WEBP/PDF attachments with secure authenticated preview/download and Admin **AI NOC Assist**.

| Admin Contracts PDF Studio (Light) | Admin Contracts PDF Studio (Dark) |
| :---: | :---: |
| ![Admin Contracts Light](screenshots/16-admin-contracts-studio-light.png) | ![Admin Contracts Dark](screenshots/16-admin-contracts-studio-dark.png) |

| Member Contract Portal (Light) | Member Support Tickets with Attachments (Dark) |
| :---: | :---: |
| ![Member Contracts Light](screenshots/11-member-contracts-pdf-light.png) | ![Tickets Dark](screenshots/12-member-tickets-attachments-dark.png) |

---

## 8. 104-Model AI Orchestrator, MCP Server & Modular Auto-Updater

- **AI & MCP Studio (`/admin/ai-studio`):** 104 curated December 2026 models (Groq default `qwen/qwen3.8-27b`, Gemini, DeepSeek, OpenAI ChatGPT, NVIDIA Build, Ollama Local & Cloud), redundant failover providers, atomic collision locks, per-customer persistent memory, Multi-Agent Debate, MCP JSON-RPC 2.0 (`/api/v1/mcp`), ready-to-copy prompts for Antigravity/Claude/Codex/DeepSeek, and automated port delivery emails with initial Ping/Jitter telemetry.
- **Updates & Modular Packages (`/admin/updates`):** GitHub Releases checker with Admin top notification banner, English changelog viewer, Auto-Update switch, and 6 toggleable modular feature packages.

| AI & MCP Orchestrator Studio (Light) | AI & MCP Orchestrator Studio (Dark) |
| :---: | :---: |
| ![AI Studio Light](screenshots/17-admin-ai-mcp-studio-light.png) | ![AI Studio Dark](screenshots/17-admin-ai-mcp-studio-dark.png) |

| System Updates & 6 Modular Packages (Light) | Admin Control Plane Overview (Dark) |
| :---: | :---: |
| ![Updates Light](screenshots/18-admin-updates-packages-light.png) | ![Admin Overview Dark](screenshots/13-admin-overview-dark.png) |
