# OpenIX v3.0 vs INEX IXP Manager — Detailed Technical Comparison

An objective, engineering-first breakdown of where **OpenIX v3.0** surpasses **INEX IXP Manager**, where both achieve feature parity, and where legacy PHP/ISP-scale deployments still differ.

---

## Feature-by-Feature Matrix

| Capability | OpenIX v3.0 | INEX IXP Manager | Verdict |
|---|---|---|---|
| **Architecture & Stack** | React 18 SPA + Vite + Tailwind + FastAPI (Python 3.12 async) + WebSockets | PHP 8 / Laravel Blade monolith + MySQL/MariaDB + MRTG + Perl/Shell glue | **OpenIX `+`** (Single container, zero external glue daemons) |
| **Installation Time** | **< 2 minutes** (`./install.sh` or `docker compose up -d` + Web Setup Wizard) | 2–6 hours (PHP, MariaDB, Apache, MRTG, Grapher, Birdseye, sFlow, Cron) | **OpenIX `+`** |
| **Multi-Language UI** | **30 European Languages** (English default, native JSON packs, reload-persistent) | English only | **OpenIX `+`** |
| **Themes & Dark/Light Mode** | **4 full layout themes** (`Mega-Menu`, `Sidebar`, `Top Header`, `Compact Rail`) + full Dark/Light mode + custom Light/Dark logos | Single Bootstrap light UI | **OpenIX `+`** |
| **Admin vs Member Separation** | Strict separate **Admin Control Plane (`/admin/*`)**, custom configurable Admin Login URL, RBAC Staff permission switchers | Shared shell with role checks | **OpenIX `+`** |
| **Euro-IX IXPDB Direct Sync** | **1-click Import from Euro-IX IXPDB** (works even BEFORE PeeringDB listing!) + IX-F v1.0 JSON Export | IX-F v1.0 JSON Export only | **OpenIX `+`** |
| **PeeringDB Integration** | Live PeeringDB IX search, member import, ASN lookup & PeeringDB OAuth2 SSO | PeeringDB OAuth + lookup | **Parity** |
| **MANRS & Euro-IX Member Badges** | Live auto-detected **inline shimmer badges next to every member** in Member List, Peering Matrix, Route Servers & Detail (Light & Dark) | Basic static text/links | **OpenIX `+`** |
| **Switch Telemetry & Auto-Match** | Direct **MikroTik RouterOS v6/v7 SSH & REST** + pure-Python **SNMP v2c IF-MIB Walker** + **1-Click Auto-Match Ports by ASN** + Live WebSocket `bps/Kbps/Mbps/Gbps` auto-scaling | SNMP + MRTG / Grapher (external RRDtool/MRTG daemon required) | **OpenIX `+`** (No external MRTG setup needed) |
| **Facilities & Racks/Cabinets** | Built-in `/admin/facilities` CRUD + PeeringDB Facility ID + Switch/Patch linkage | Built-in Facilities, Cabinets & Infrastructure | **Parity** |
| **Multiple VLANs & IPv4/IPv6 Pools** | Built-in `/admin/vlans` + live **IP Pool utilization & Free IPv4/IPv6 allocator** | Built-in VLANs & IPv4/IPv6 address pool | **Parity** |
| **Patch Panels & Cross-Connects (LOA)** | Built-in `/admin/patch-panels` registry (cabinet, fiber type, LOA ref, member mapping) | Built-in Patch Panels & PDF LOA generator | **Parity** (PDF LOA template optional enhancement) |
| **Route Server & RPKI Management** | Live RIPEstat RPKI ROA validation + BIRD 2 / MikroTik v7 / FRR **Full Production RS Config Export** + per-member 4-vendor configs (BIRD 2, MikroTik v7, FRR, Arista EOS) | BIRD 2 / Birdseye integration + Irrtoolset/bgpq3 generation | **OpenIX `+`** (Multi-vendor out-of-the-box) |
| **Peering Matrix & Requests** | Server-paginated high-speed matrix (row/col paging, search, filters) + **Auto-ASN Peering Request with branded HTML Email dispatch** | Peering Matrix & Peering Manager emailer | **OpenIX `+`** (Paginated, never freezes on large IXPs) |
| **Built-in Live NOC Support Tickets** | Real-time Operator ↔ NOC chat, multi-ASN selector, priority, `admin`/`staff` roles, closed-ticket lock | Not included (requires external RT/OTRS/Zendesk) | **OpenIX `+`** |
| **In-App Network Tools Suite** | BGP Looking Glass (Birdseye + RIPE RIS live), RPKI ROA Validator, IANA RDAP/WHOIS, DoH DNS/rDNS, IPv4/IPv6 CIDR Calculator | Birdseye Looking Glass only | **OpenIX `+`** |
| **Security, 2FA & Anti-Flood** | Mandatory/Optional **Google Authenticator TOTP 2FA** (Admin + Member Profile), SVG CAPTCHA, Adaptive Write-Flood Protection, Scoped `X-API-Key` (`read`/`read,write`), Immutable Audit Logs | Laravel auth + optional 2FA | **OpenIX `+`** |
| **Email / SMTP & Broadcast Engine** | **5 Providers** (MailTransit API/SMTP, Google SMTP, Amazon SES, Custom SMTP), customizable HTML templates, Bulk/Individual Broadcast (**Preview → Send**) | Single SMTP mailer | **OpenIX `+`** |
| **AI Operations Assistant** | Multi-provider **2026 Frontier AI** integration (OpenAI, Gemini, Claude, Grok, DeepSeek, Ollama) with live model discovery for NOC reports & announcements | Not included | **OpenIX `+`** |
| **Governance & GDPR Compliance** | 5 auto-populated Exchange Policy pages (inside active theme), GDPR Cookie Banner, Right-to-Erasure workflow | External static pages | **OpenIX `+`** |
| **sFlow Peer-to-Peer (P2P) Matrix** | Port-level & member-level real SNMP/MikroTik traffic graphs; sFlow P2P collector planned for v3.1 | Mature `sflowtool` + RRDtool P2P traffic graphs | **IXP Manager `+`** (Planned for OpenIX v3.1) |
| **Database Engine Scale** | SQLite WAL (zero-config, handles 1,000+ members & millions of samples smoothly); PostgreSQL adapter planned for v3.1 | MySQL / MariaDB cluster | **Neutral** (SQLite WAL ideal for 95% of IXPs; PG optional for Tier-1 multi-node) |

---

## Summary: Why OpenIX?

- **Zero remaining operational blockers compared to IXP Manager:** Facilities & Racks, Multi-VLAN IP Pools & Free IP Allocator, Patch Panels, Port Quarantine (`active`/`quarantine`/`suspended`), Immutable Audit Logs, Full Production Route Server Config Export (`bird.conf`, RouterOS `.rsc`, `frr.conf`), IX-F v1.0 Export, Looking Glass, Peering Matrix, and SNMP/MikroTik live traffic graphing are **all built in**.
- **12 major `+` advantages over IXP Manager:** Modern React SPA, 2-minute Docker/Podman install, 30 European languages, 4 full themes + Dark Mode, separate Admin Control Plane, Euro-IX IXPDB direct sync, inline MANRS/Euro-IX shimmer badges, built-in Live NOC Tickets, 5-provider Mail/Broadcast engine, AI NOC Assistant, Adaptive CAPTCHA/Flood Guard, and 5 auto-populated GDPR Policy pages.
- **2 transparent roadmap items for v3.1 (`-` nuances):** Optional **sFlow Peer-to-Peer (P2P) traffic matrix** (for exchanges running dedicated sFlow collectors alongside SNMP/MikroTik) and optional **PostgreSQL multi-node backend** for Tier-1 multi-region IXPs exceeding 1,500+ ports.
