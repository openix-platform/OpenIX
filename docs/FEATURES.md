# OpenIX v3.0 — Complete Feature & Operations Reference

OpenIX is divided into two strictly isolated portals backed by a single high-performance FastAPI + SQLite WAL engine:

1. **Member / Network Operator Portal (`/*`)** — Clean, distraction-free peering workspace for connected autonomous systems.
2. **Administrator Control Plane (`/admin/*`)** — Dedicated NOC infrastructure shell accessed via your custom Admin Login URL (e.g. `/admin-login`).

---

## 1. Administrator Control Plane (`/admin/*`)

- **NOC Overview (`/admin`):** Live physical switch health, total provisioned capacity, RPKI validity ratio, connected ASNs, portal users/staff counts, and quick operational links.
- **Switches & Ports (`/admin/switches`):**
  - Supports **MikroTik RouterOS v6/v7 SSH**, **MikroTik REST API**, and **SNMP v2c IF-MIB (64-bit `ifHCInOctets`/`ifHCOutOctets` with 32-bit fallback)**.
  - Live **Test Connection** before saving, Edit Switch modal, 30-second background telemetry poller with instant 1.5s delta sampling.
  - Paginated interface table (15/page) with instant search, **`Up Only`** filter, auto-scaled `bps/Kbps/Mbps/Gbps` counters, 1-click **Port → Member ASN** assignment, and **1-click `Auto-Match ASNs`** (maps interfaces containing `as<ASN>` automatically).
- **Members & ASN Directory (`/admin/members`):**
  - **Import from Euro-IX (IXPDB)** (by IX-F ID or country/name — auto-fills exchange profile, Peering LANs, Facility, VLAN, all members, live RPKI & MANRS/Euro-IX flags).
  - **Import from PeeringDB** + live ASN lookup.
  - **Add / Edit Member** modal with **MANRS Participant** & **Euro-IX Member** toggles, Port Quarantine (`active` / `quarantine` / `suspended`), BGP state (`Established` / `Configured` / `Idle` / `AdminDown`), MAC address, IRR AS-SET, and Max-Prefix limits.
  - **Live RPKI Verification (`Verify RPKI`)** via RIPEstat API + **Bulk Delete** (`Delete Selected`, `Remove Imported`, `Clear All`).
- **Facilities & Racks (`/admin/facilities`):** Colocation datacenter registry with cascading Country/City, PeeringDB Facility ID, rack counts, and datacenter NOC contacts.
- **VLANs & IP Pools (`/admin/vlans`):** Multi-VLAN Peering LAN manager with real-time IPv4/IPv6 pool utilization bars and a **Free IP Allocator** showing the next 24 available IPv4 and IPv6 addresses.
- **Patch Panels & Cross-Connects (`/admin/patch-panels`):** Fiber cross-connect inventory (`SMF-LC`, cabinet, panel, port label, LOA reference, member linkage).
- **NOC Support Desk (`/admin/tickets`):** Real-time chat desk for `admin` and `staff` operators with priority badges (`normal`, `high`, `urgent`), status workflow (`open` → `in_progress` → `closed`), and closed-ticket reply protection.
- **Users & Staff RBAC (`/admin/users`):** Manage Administrators, Restricted NOC Staff (granular categorized permission switchers), and Members, including 2FA reset.
- **Immutable Audit Logs (`/admin/audit-logs`):** Searchable, paginated ledger recording every administrative change with actor, role, action, target, summary, and timestamp.
- **Site Settings (`/admin/settings`):** 7 cleanly wrapped configuration tabs:
  1. *General & IXP* (Identity, Cascading Country → All Cities including all 81 Turkish provinces, Peering LANs, Route Servers)
  2. *Theme, Logo & Badges* (4 full layouts, Dark/Light mode, custom Light & Dark Logo upload, Exchange MANRS & Euro-IX footer badges)
  3. *Mail & SMTP* (MailTransit API, MailTransit SMTP, Custom SMTP, Google SMTP, Amazon SES + customizable spam-safe HTML templates + Test Email)
  4. *Security, 2FA & OAuth* (Custom Admin Login URL, Mandatory 2FA policy, Login CAPTCHA toggle, Adaptive Flood Guard, PeeringDB OAuth2 SSO)
  5. *Announcements & Broadcast* (Page-targeted banners + Bulk/Individual Email Broadcast with **Preview → Send**)
  6. *Uptime Alerts* (Email & Webhook alert rules)
  7. *AI Assistant* (2026 Frontier models — OpenAI, Gemini, Claude, Grok, DeepSeek, Ollama — with live model discovery, operational reports & announcement drafting)
- **Admin Operations Manual (`/admin/guide`):** Built-in administrator handbook hidden from regular members.

---

## 2. Member / Network Operator Portal (`/*`)

- **IXP Operations Dashboard (`/`):** Live auto-scaled aggregate traffic chart (`bps`/`Kbps`/`Mbps`/`Gbps`), 95th percentile & Peak KPIs, Top Members traffic ranking, live WebSocket traffic indicator, and Dark/Light Recharts theming.
- **Members Directory & Member Detail (`/members`, `/members/:id`):**
  - Search by ASN (`AS212513` or `212513`), organization, or IP; filter by Peering Policy and RPKI state.
  - Inline **MANRS** (emerald shimmer) and **euro-IX** (sky/indigo shimmer) member badges displayed right next to participating networks in both Light & Dark mode.
  - Per-member 4-vendor config generator (**BIRD 2**, **MikroTik RouterOS v7**, **FRRouting**, **Arista EOS**) with 1-click Copy.
- **High-Performance Peering Matrix (`/peering-matrix`):**
  - Server-paginated rows & columns (never freezes on large IXPs), instant debounced search, Policy & Route Server filters, inline MANRS/Euro-IX badges.
  - **Auto-ASN Peering Request Modal:** Auto-fills requester ASN from profile (or live ASN lookup), lets you click any peer cell, and dispatches the branded HTML **Peering Request email template** with `Reply-To` set to the requester's NOC email.
- **Traffic Graphs (`/graphs`):** Aggregate IXP, Switch Fabric, and per-Member traffic graphs across `24h`, `7d`, `30d`, and `1y` with full `bps` + `Gbps` CSV export.
- **Route Servers & RPKI (`/route-servers`):** Active RS1/RS2 cards, RPKI-verified client list with inline MANRS/Euro-IX badges, and **1-Click Export Full Production Route Server Config** (`bird.conf`, `mikrotik.rsc`, `frr.conf`).
- **Looking Glass & Network Tools (`/looking-glass`):** Live BGP Looking Glass (Birdseye or RIPE NCC RIS), RPKI ROA validator, IANA RDAP/WHOIS, Cloudflare DoH DNS/rDNS, and IPv4/IPv6 CIDR calculator with structured visual result cards.
- **Euro-IX IX-F v1.0 Export (`/ixf-export`):** Standards-compliant `/api/v1/ixf/member-export.json` feed (`prefix` + integer `mask_length`, valid `switch_id`, clean URI/IP omission).
- **Live NOC Tickets (`/tickets`):** Open tickets with ASN selector & priority, chat live with NOC, and track resolution status.
- **Personal & Corporate Profile (`/profile`):** Avatar & company logo upload (strict PNG/JPEG/WebP — SVG blocked against XSS), Multi-ASN manager & switcher, **Google Authenticator TOTP 2FA enrollment/disable (`/profile#security`)**, notification preferences, and GDPR Right-to-Erasure request.
- **REST API & Scoped API Keys (`/api-docs`):** Interactive in-app API explorer with authenticated **Try Live**, Swagger `/docs` & `/openapi.json` links, and personal `X-API-Key` generation with enforced `read` vs `read,write` scopes.
- **Themed 5-Page Governance & GDPR Policy Suite (`/policies/*` & `/legal/*`):** Renders inside your active site theme, auto-populated with live Exchange ASN, Peering LANs, VLAN, Route Servers, and NOC contacts across all 5 policies (Peering & Anti-Spam, User Account Security, Exchange Service & MANRS, Membership, GDPR Erasure).
