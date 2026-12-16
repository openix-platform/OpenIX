# Introducing OpenIX v4.0 — Modern Open-Source Platform for Global Internet Exchanges

Dear Peering & IXP Community,

We are excited to share **OpenIX v4.0**, a modern, **GNU GPL v3.0** licensed open-source Internet Exchange Point (IXP) platform engineered from the ground up for neutral regional and global IXPs.

### Why We Built OpenIX
Many exchanges still rely on legacy multi-service portals that require heavy manual maintenance, lack modern multilingual member UX, and offer no native tooling for automated agreements, live latency/bufferbloat diagnostics, or AI-assisted NOC workflows.

**OpenIX v4.0** ships as a single-container **React + FastAPI** platform with zero mock data and everything an exchange needs out of the box:

- **Guided Setup Wizard & Mandatory PeeringDB OAuth2:** Automatic ASN, organization, website, and IRR AS-SET synchronization, plus **WHOIS/RDAP 6-digit email OTP** verification for manual ASN ownership proof.
- **Visual Page Builder & 4 Homepage Theme Models:** Drag-and-drop Kanban sections, custom pages, mega-menu & footer designer, Light/Dark modes, and **30 European languages**.
- **Built-In Speed Test & Distributed ASN Nodes:** Multi-stream wire-speed throughput, RFC 3550 jitter, P95/P99 latency, Bufferbloat grading, MikroTik RouterOS probes, and a **1-line Bash VPS agent** so member ASNs can host their own speed test nodes.
- **Automated Global Interconnection Agreement PDF Studio:** ReportLab multi-page legal PDFs with Annex A, dynamic `{variable}` fields, dual logos, signed PDF upload, and one-click Admin approval & IX port activation.
- **Multi-Agent AI Orchestrator (104 Models) & Native MCP Server:** Groq (`qwen/qwen3.8-27b`), Gemini, DeepSeek, OpenAI, NVIDIA Build, and Ollama (Local & Cloud) with automatic failover, atomic ticket locking, per-customer memory, Multi-Agent Debate, and a JSON-RPC 2.0 `/api/v1/mcp` bridge for Antigravity, Claude, Codex, and DeepSeek.
- **Euro-IX IX-F v1.0 & MANRS Compliance:** Live `/ixf-members.json` feeds, real switch telemetry (MikroTik RouterOS SSH/REST & SNMP v2c), and automated MANRS badges.
- **Public Member Network Cards:** Customizable `/u/:slug` cards with Image/GIF/MP4 covers, live traffic widgets, and 10 granular visibility toggles.

We welcome feedback, pull requests, and pilot deployments from IXP operators worldwide!
