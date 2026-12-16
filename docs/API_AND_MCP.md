# OpenIX v4.0 — API, Euro-IX IX-F, Distributed Speed Test & MCP Integration Guide

---

## 1. Euro-IX IX-F JSON v1.0 Public Feeds

OpenIX publishes standards-compliant Euro-IX IX-F v1.0 member lists out of the box (zero authentication required):

- `GET /ixf-members.json`
- `GET /ixf.json`
- `GET /api/v1/ixf/member-export.json`

Submit `https://your-exchange.example/ixf-members.json` directly to the **Euro-IX IXPDB** and **PeeringDB** for automatic member synchronization.

---

## 2. MCP (Model Context Protocol) JSON-RPC 2.0 Server

OpenIX exposes a native MCP server at `POST /api/v1/mcp` authenticated via `X-MCP-Token: <token>` (manage and rotate tokens in **Admin → AI & MCP Studio → MCP Server & AI Prompts**).

### Supported MCP Methods & Tools
- `initialize` — Returns server info (`openix-mcp` v4.0.0) and tool capabilities.
- `tools/list` — Lists available exchange administration tools.
- `tools/call`:
  - `get_exchange_overview` — Live exchange KPIs, switch count, member count, open ticket count.
  - `list_members` — Connected ASNs, peering IPv4/IPv6, port speeds, RPKI status.
  - `list_tickets` — Open NOC support tickets for triage.
  - `list_contracts` — Pending/approved signed Interconnection Agreements.

### Claude / MCP Client Config Example
```json
{
  "mcpServers": {
    "openix": {
      "url": "https://your-exchange.example/api/v1/mcp",
      "headers": {
        "X-MCP-Token": "oix_mcp_YOUR_ROTATED_TOKEN"
      }
    }
  }
}
```

### Example `curl` Verification
```bash
curl -s -X POST https://your-exchange.example/api/v1/mcp \
  -H "Content-Type: application/json" \
  -H "X-MCP-Token: oix_mcp_YOUR_ROTATED_TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## 3. 104-Model AI Provider Catalog (December 2026)

OpenIX ships with `backend/ai_catalog.json` preloaded with 104 curated coding & NOC support models across 7 provider endpoints:

| Provider | Billing Tag | Base URL | Recommended Default |
| :--- | :--- | :--- | :--- |
| **Groq (Default)** | `Free / Paid` | `https://api.groq.com/openai/v1` | `qwen/qwen3.8-27b` |
| **Google Gemini** | `Free / Paid` | `https://generativelanguage.googleapis.com/v1beta/openai/` | `gemini-4-hydrogen` / `gemini-3.5-flash-lite` |
| **NVIDIA Build (NIM)** | `Free Dev / Trial` | `https://integrate.api.nvidia.com/v1` | `qwen/qwen4-35b-a3b` |
| **Ollama (Local)** | `Local` | `http://localhost:11434/v1` | `qwen3-coder-next` / `gemma4:26b` |
| **Ollama Cloud** | `Paid` | `https://ollama.com/v1` | `deepseek-v4.1-flash` |
| **DeepSeek** | `Paid` | `https://api.deepseek.com` | `deepseek-flash` / `deepseek-v4-pro` |
| **OpenAI (ChatGPT)** | `Paid` | `https://api.openai.com/v1` | `gpt-6-luna` / `gpt-6.2-sol` / `gpt-6.3-astra` |

Every configured agent supports:
- **Redundant Failover Provider:** Automatic fallback on quota exhaustion or upstream timeout.
- **Atomic Ticket Locking (`ai_locks`):** Guarantees no two agents or external APIs ever reply to the same ticket simultaneously.
- **Per-Customer Memory (`ai_memories`):** Retains isolated conversation context per customer/ASN.

---

## 4. Speed Test & 1-Line Distributed Member VPS Agent

### Built-In Exchange Endpoints
- `GET /api/v1/speedtest/config` — Returns enabled state, admin limits, active nodes, and connected ASNs.
- `GET /api/v1/speedtest/ping` — Zero-cache microsecond latency ping.
- `GET /api/v1/speedtest/download?mb=25` — Wire-speed incompressible random binary stream.
- `POST /api/v1/speedtest/upload` — Streaming memory-safe upload sink.
- `POST /api/v1/speedtest/probe` — Server-side & MikroTik RouterOS `/ping` + TCP handshake + optional RouterOS `/tool bandwidth-test` probe.

### Deploying a Member ASN Speed Test Node (1-Line Bash)
Verified ASN operators register a node under **Profile → Host Your Own ASN Speed Test Node** and execute:

```bash
curl -fsSL 'https://your-exchange.example/api/v1/speedtest/agent-install.sh?token=<NODE_TOKEN>' | sudo bash
```

The installer deploys `/opt/openix-speedtest-agent/agent.py` as a `systemd` service (`openix-speedtest-agent.service`) with CORS enabled and 45-second automatic heartbeats to `POST /api/v1/speedtest/heartbeat`.
