#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Multi-Agent AI Orchestrator, 104-Model 2026 Catalog, MCP Server & Automated Port Delivery.

Features:
- Loads exact December 2026 104-model catalog from backend/ai_catalog.json (Groq default: qwen/qwen3.8-27b)
- Multi-Agent / Multi-API independent bridges with automatic redundant failover
- Atomic collision locking (ai_locks) ensuring no two agents/APIs act on the same ticket/user simultaneously
- Persistent per-customer / per-agent conversation memory (ai_memories)
- Multi-Agent Debate engine for complex BGP/peering diagnostics
- Real MCP (Model Context Protocol) JSON-RPC 2.0 endpoint (/api/v1/mcp) + ready-to-copy prompts for Antigravity, Claude, Codex, DeepSeek
- Automated IX port delivery + initial Ping/Jitter/RTT quality probe + formatted HTML welcome email
"""
from __future__ import annotations

import asyncio
import datetime
import hashlib
import html as _html
import json
import secrets
from pathlib import Path
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from database import get_conn, get_settings_dict, record_audit, set_setting
from notifier import render_email_template, send_mail_with_settings
from speedtest_engine import _icmp_ping_local, _tcp_handshake_probe, _validate_target_host

CATALOG_PATH = Path(__file__).resolve().parent / "ai_catalog.json"

PROVIDER_BILLING_BADGES = {
    "groq": {"name": "Groq (Default)", "badge": "Free / Paid", "base_url": "https://api.groq.com/openai/v1"},
    "gemini": {"name": "Google Gemini", "badge": "Free / Paid", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/"},
    "nvidia": {"name": "NVIDIA Build (NIM)", "badge": "Free Dev / Trial", "base_url": "https://integrate.api.nvidia.com/v1"},
    "ollama_local": {"name": "Ollama (Local Self-Hosted)", "badge": "Local", "base_url": "http://localhost:11434/v1"},
    "ollama_cloud": {"name": "Ollama Cloud", "badge": "Paid", "base_url": "https://ollama.com/v1"},
    "deepseek": {"name": "DeepSeek", "badge": "Paid", "base_url": "https://api.deepseek.com"},
    "openai": {"name": "OpenAI (ChatGPT)", "badge": "Paid", "base_url": "https://api.openai.com/v1"},
}


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def load_ai_catalog() -> dict[str, Any]:
    if CATALOG_PATH.is_file():
        try:
            raw = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
            # Enrich providers with friendly display name & badge
            for prov in raw.get("providers") or []:
                pid = prov.get("id", "")
                meta = PROVIDER_BILLING_BADGES.get(pid)
                if meta:
                    prov.setdefault("display_name", meta["name"])
                    prov["billing_label"] = meta["badge"]
                    if not prov.get("base_url"):
                        prov["base_url"] = meta["base_url"]
                else:
                    prov.setdefault("display_name", pid.replace("_", " ").title())
                    prov["billing_label"] = "Paid"
            return raw
        except Exception:
            pass
    return {
        "checked_at": "2026-12-16",
        "defaults": {"provider": "groq", "model": "qwen/qwen3.8-27b"},
        "providers": [
            {
                "id": "groq",
                "display_name": "Groq (Default)",
                "billing_label": "Free / Paid",
                "base_url": "https://api.groq.com/openai/v1",
                "models": [{"id": "qwen/qwen3.8-27b", "billing": "free_tier_and_paid", "status": "preview"}],
            }
        ],
    }


def ensure_ai_schema() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS ai_agents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                provider TEXT NOT NULL DEFAULT 'groq',
                model TEXT NOT NULL DEFAULT 'qwen/qwen3.8-27b',
                base_url TEXT NOT NULL DEFAULT 'https://api.groq.com/openai/v1',
                api_key TEXT DEFAULT '',
                fallback_provider TEXT DEFAULT '',
                fallback_model TEXT DEFAULT '',
                fallback_base_url TEXT DEFAULT '',
                fallback_api_key TEXT DEFAULT '',
                capabilities_json TEXT NOT NULL DEFAULT '{}',
                training_prompt TEXT DEFAULT '',
                allow_router_actions INTEGER DEFAULT 0,
                enabled INTEGER DEFAULT 1,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS ai_memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL,
                customer_key TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'assistant',
                content TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS ai_locks (
                resource_key TEXT PRIMARY KEY,
                agent_id INTEGER NOT NULL,
                locked_until TEXT NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS ai_debates (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                topic TEXT NOT NULL,
                participants_json TEXT NOT NULL DEFAULT '[]',
                transcript_json TEXT NOT NULL DEFAULT '[]',
                consensus TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );
            """
        )
        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        defaults = {
            "ai_management_enabled": False,
            "ai_mcp_enabled": True,
            "ai_mcp_token": "oix_mcp_" + secrets.token_urlsafe(24),
            "ai_auto_provision_enabled": False,
            "ai_default_provider": "groq",
            "ai_default_model": "qwen/qwen3.8-27b",
        }
        for k, v in defaults.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()


def _acquire_ai_lock(conn, resource_key: str, agent_id: int, ttl_sec: int = 90) -> bool:
    """Atomic distributed lock ensuring only ONE AI agent/API acts on a ticket or user operation at a time."""
    now = datetime.datetime.now(datetime.timezone.utc)
    now_s = now.strftime("%Y-%m-%d %H:%M:%S")
    until_s = (now + datetime.timedelta(seconds=ttl_sec)).strftime("%Y-%m-%d %H:%M:%S")
    conn.execute("DELETE FROM ai_locks WHERE locked_until < ?", (now_s,))
    try:
        conn.execute(
            "INSERT INTO ai_locks (resource_key, agent_id, locked_until) VALUES (?, ?, ?)",
            (resource_key, agent_id, until_s),
        )
        conn.commit()
        return True
    except Exception:
        return False


def _release_ai_lock(conn, resource_key: str, agent_id: int) -> None:
    conn.execute("DELETE FROM ai_locks WHERE resource_key=? AND agent_id=?", (resource_key, agent_id))
    conn.commit()


async def _call_openai_compat(base_url: str, api_key: str, model: str, messages: list[dict[str, str]], timeout: float = 35.0) -> str:
    url = base_url.rstrip("/")
    if not url.endswith("/chat/completions"):
        url = url + "/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    async with httpx.AsyncClient(timeout=timeout) as cli:
        resp = await cli.post(url, headers=headers, json={"model": model, "messages": messages, "temperature": 0.3})
        if resp.status_code >= 400:
            raise RuntimeError(f"LLM HTTP {resp.status_code}: {resp.text[:240]}")
        data = resp.json()
        return (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()


async def _invoke_agent_with_failover(agent: dict[str, Any], messages: list[dict[str, str]]) -> dict[str, Any]:
    """Call primary provider/model; automatically fail over to backup provider if primary errors."""
    try:
        text = await _call_openai_compat(agent["base_url"], agent.get("api_key") or "", agent["model"], messages)
        return {"ok": True, "provider": agent["provider"], "model": agent["model"], "failover": False, "content": text}
    except Exception as primary_err:
        if agent.get("fallback_provider") and agent.get("fallback_model") and agent.get("fallback_base_url"):
            try:
                text = await _call_openai_compat(
                    agent["fallback_base_url"],
                    agent.get("fallback_api_key") or "",
                    agent["fallback_model"],
                    messages,
                )
                return {
                    "ok": True,
                    "provider": agent["fallback_provider"],
                    "model": agent["fallback_model"],
                    "failover": True,
                    "primary_error": str(primary_err),
                    "content": text,
                }
            except Exception as fb_err:
                raise HTTPException(502, f"Primary ({agent['provider']}) failed: {primary_err} | Failover ({agent['fallback_provider']}) failed: {fb_err}")
        raise HTTPException(502, f"Agent '{agent['name']}' ({agent['provider']} / {agent['model']}) failed: {primary_err}")


def _mask_secret(raw: str) -> str:
    if not raw:
        return ""
    if len(raw) <= 10:
        return "*" * len(raw)
    return raw[:6] + "••••••••" + raw[-4:]


def _serialize_agent(row: dict[str, Any]) -> dict[str, Any]:
    try:
        caps = json.loads(row.get("capabilities_json") or "{}")
    except Exception:
        caps = {}
    return {
        "id": row["id"],
        "name": row["name"],
        "provider": row["provider"],
        "model": row["model"],
        "base_url": row["base_url"],
        "api_key_masked": _mask_secret(row.get("api_key") or ""),
        "has_api_key": bool(row.get("api_key")),
        "fallback_provider": row.get("fallback_provider") or "",
        "fallback_model": row.get("fallback_model") or "",
        "fallback_base_url": row.get("fallback_base_url") or "",
        "has_fallback_key": bool(row.get("fallback_api_key")),
        "capabilities": {
            "tickets": bool(caps.get("tickets", True)),
            "noc_diagnostics": bool(caps.get("noc_diagnostics", True)),
            "router_provisioning": bool(caps.get("router_provisioning", False)),
            "announcements": bool(caps.get("announcements", False)),
            "debate": bool(caps.get("debate", True)),
        },
        "training_prompt": row.get("training_prompt") or "",
        "allow_router_actions": bool(row.get("allow_router_actions")),
        "enabled": bool(row.get("enabled")),
        "created_at": row.get("created_at") or "",
    }


class AiConfigIn(BaseModel):
    ai_management_enabled: Optional[bool] = None
    ai_mcp_enabled: Optional[bool] = None
    ai_auto_provision_enabled: Optional[bool] = None
    ai_default_provider: Optional[str] = None
    ai_default_model: Optional[str] = None


class AiAgentIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    provider: str = "groq"
    model: str = "qwen/qwen3.8-27b"
    base_url: str = ""
    api_key: str = ""
    fallback_provider: str = ""
    fallback_model: str = ""
    fallback_base_url: str = ""
    fallback_api_key: str = ""
    capabilities: dict[str, bool] = Field(default_factory=lambda: {"tickets": True, "noc_diagnostics": True, "router_provisioning": False, "announcements": False, "debate": True})
    training_prompt: str = ""
    allow_router_actions: bool = False
    enabled: bool = True


class AiDebateIn(BaseModel):
    topic: str = Field(..., min_length=5, max_length=2000)
    agent_ids: list[int] = Field(default_factory=list)


class AiTicketAssistIn(BaseModel):
    ticket_id: int
    agent_id: Optional[int] = None
    auto_reply: bool = False


class AutoProvisionPortIn(BaseModel):
    asn: int
    member_email: str
    switch_name: str = "core-sw01"
    port_name: str = "et-0/0/12"
    port_speed_mbps: int = 10000
    vlan_id: int = 100
    ipv4: str = ""
    ipv6: str = ""
    probe_target_ip: str = ""
    send_email: bool = True


def build_ai_orchestrator_router(require_admin) -> APIRouter:
    ensure_ai_schema()
    r = APIRouter(prefix="/api/v1", tags=["ai-orchestrator"])

    @r.get("/admin/ai/catalog")
    def get_catalog(admin=Depends(require_admin)):
        return load_ai_catalog()

    @r.get("/admin/ai/state")
    def get_ai_state(request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            agents = [_serialize_agent(dict(x)) for x in conn.execute("SELECT * FROM ai_agents ORDER BY id ASC").fetchall()]
            debates = [dict(x) for x in conn.execute("SELECT id, topic, consensus, created_at FROM ai_debates ORDER BY id DESC LIMIT 12").fetchall()]
            locks = [dict(x) for x in conn.execute("SELECT * FROM ai_locks ORDER BY created_at DESC LIMIT 20").fetchall()]
            mem_count = conn.execute("SELECT COUNT(*) AS c FROM ai_memories").fetchone()["c"]
            origin = f"{request.headers.get('x-forwarded-proto') or request.url.scheme}://{request.headers.get('x-forwarded-host') or request.headers.get('host')}"
            mcp_url = f"{origin}/api/v1/mcp"
            mcp_tok = s.get("ai_mcp_token") or ""
            return {
                "config": {
                    "ai_management_enabled": bool(s.get("ai_management_enabled", False)),
                    "ai_mcp_enabled": bool(s.get("ai_mcp_enabled", True)),
                    "ai_auto_provision_enabled": bool(s.get("ai_auto_provision_enabled", False)),
                    "ai_default_provider": s.get("ai_default_provider") or "groq",
                    "ai_default_model": s.get("ai_default_model") or "qwen/qwen3.8-27b",
                },
                "mcp": {
                    "endpoint": mcp_url,
                    "token_masked": _mask_secret(mcp_tok),
                    "token_preview": mcp_tok[:12] + "..." if mcp_tok else "",
                    "prompts": {
                        "antigravity": (
                            f"Connect to the OpenIX Exchange MCP Server at {mcp_url} with header 'X-MCP-Token: <YOUR_MCP_TOKEN>'. "
                            "Before modifying any ticket or router port, inspect open tickets via tools/call list_tickets, verify ASN ownership and RPKI status, "
                            "and respect atomic ticket locks so no two agents reply to the same ticket."
                        ),
                        "claude": (
                            f'{{"mcpServers": {{"openix": {{"url": "{mcp_url}", "headers": {{"X-MCP-Token": "<YOUR_MCP_TOKEN>"}}}}}}}}'
                        ),
                        "codex": (
                            f"Use OpenIX Admin MCP ({mcp_url}, header X-MCP-Token) to query exchange health, members, speedtest probes, and contract queue. "
                            "Always validate IPv4/IPv6 peering parameters and run an initial latency/jitter probe before activating a member port."
                        ),
                        "deepseek": (
                            f"Act as Senior IXP NOC Engineer connected to OpenIX MCP ({mcp_url}). Diagnose BGP/RPKI tickets using tools/call, "
                            "retain per-ASN customer memory, and output concise structured remediation steps."
                        ),
                    },
                },
                "agents": agents,
                "debates": debates,
                "active_locks": locks,
                "memory_records": mem_count,
            }
        finally:
            conn.close()

    @r.put("/admin/ai/config")
    def update_ai_config(body: AiConfigIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            for k, v in body.model_dump(exclude_none=True).items():
                set_setting(conn, k, v)
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "ai.config.update", "settings", "ai", "Updated AI Orchestrator & MCP configuration")
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.post("/admin/ai/mcp/rotate-token")
    def rotate_mcp_token(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            tok = "oix_mcp_" + secrets.token_urlsafe(24)
            set_setting(conn, "ai_mcp_token", tok)
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "ai.mcp.rotate", "settings", "mcp", "Rotated MCP JSON-RPC token")
            conn.commit()
            return {"ok": True, "mcp_token": tok}
        finally:
            conn.close()

    @r.post("/admin/ai/agents")
    def create_agent(body: AiAgentIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            base_url = body.base_url.strip() or PROVIDER_BILLING_BADGES.get(body.provider, {}).get("base_url", "https://api.groq.com/openai/v1")
            fb_url = body.fallback_base_url.strip() or (PROVIDER_BILLING_BADGES.get(body.fallback_provider, {}).get("base_url", "") if body.fallback_provider else "")
            cur = conn.execute(
                """INSERT INTO ai_agents
                   (name, provider, model, base_url, api_key, fallback_provider, fallback_model, fallback_base_url, fallback_api_key,
                    capabilities_json, training_prompt, allow_router_actions, enabled)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    body.name.strip(),
                    body.provider,
                    body.model.strip(),
                    base_url,
                    body.api_key.strip(),
                    body.fallback_provider.strip(),
                    body.fallback_model.strip(),
                    fb_url,
                    body.fallback_api_key.strip(),
                    json.dumps(body.capabilities),
                    body.training_prompt.strip(),
                    1 if body.allow_router_actions else 0,
                    1 if body.enabled else 0,
                ),
            )
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "ai.agent.create", "ai_agent", str(cur.lastrowid), f"Created AI Agent '{body.name}' ({body.provider}/{body.model})")
            conn.commit()
            row = conn.execute("SELECT * FROM ai_agents WHERE id=?", (cur.lastrowid,)).fetchone()
            return {"ok": True, "agent": _serialize_agent(dict(row))}
        finally:
            conn.close()

    @r.put("/admin/ai/agents/{agent_id}")
    def update_agent(agent_id: int, body: AiAgentIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM ai_agents WHERE id=?", (agent_id,)).fetchone()
            if not row:
                raise HTTPException(404, "AI agent not found.")
            api_key = body.api_key.strip() if body.api_key.strip() else row["api_key"]
            fb_key = body.fallback_api_key.strip() if body.fallback_api_key.strip() else row["fallback_api_key"]
            base_url = body.base_url.strip() or PROVIDER_BILLING_BADGES.get(body.provider, {}).get("base_url", row["base_url"])
            fb_url = body.fallback_base_url.strip() or (PROVIDER_BILLING_BADGES.get(body.fallback_provider, {}).get("base_url", "") if body.fallback_provider else "")
            conn.execute(
                """UPDATE ai_agents
                   SET name=?, provider=?, model=?, base_url=?, api_key=?, fallback_provider=?, fallback_model=?,
                       fallback_base_url=?, fallback_api_key=?, capabilities_json=?, training_prompt=?,
                       allow_router_actions=?, enabled=?
                   WHERE id=?""",
                (
                    body.name.strip(), body.provider, body.model.strip(), base_url, api_key,
                    body.fallback_provider.strip(), body.fallback_model.strip(), fb_url, fb_key,
                    json.dumps(body.capabilities), body.training_prompt.strip(),
                    1 if body.allow_router_actions else 0, 1 if body.enabled else 0, agent_id,
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM ai_agents WHERE id=?", (agent_id,)).fetchone()
            return {"ok": True, "agent": _serialize_agent(dict(updated))}
        finally:
            conn.close()

    @r.delete("/admin/ai/agents/{agent_id}")
    def delete_agent(agent_id: int, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            conn.execute("DELETE FROM ai_memories WHERE agent_id=?", (agent_id,))
            cur = conn.execute("DELETE FROM ai_agents WHERE id=?", (agent_id,))
            conn.commit()
            if cur.rowcount == 0:
                raise HTTPException(404, "AI agent not found.")
            return {"ok": True}
        finally:
            conn.close()

    @r.post("/admin/ai/agents/{agent_id}/test")
    async def test_agent_connection(agent_id: int, admin=Depends(require_admin)):
        """Run a live 1-turn health check against the configured AI agent (with automatic failover)."""
        import time as _t
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM ai_agents WHERE id=?", (agent_id,)).fetchone()
            if not row:
                raise HTTPException(404, "AI agent not found.")
            agent = dict(row)
        finally:
            conn.close()
        t0 = _t.perf_counter()
        res = await _invoke_agent_with_failover(agent, [{"role": "user", "content": "Reply with OK and your model readiness in under 12 words."}])
        ms = round((_t.perf_counter() - t0) * 1000.0, 1)
        return {"ok": True, "latency_ms": ms, **res}

    @r.post("/admin/ai/ticket-assist")
    async def ai_ticket_assist(body: AiTicketAssistIn, admin=Depends(require_admin)):
        """Analyze or reply to a support ticket with atomic collision locking + persistent per-customer memory."""
        conn = get_conn()
        try:
            trow = conn.execute("SELECT * FROM tickets WHERE id=?", (body.ticket_id,)).fetchone()
            if not trow:
                raise HTTPException(404, "Ticket not found.")
            if body.agent_id:
                arow = conn.execute("SELECT * FROM ai_agents WHERE id=? AND enabled=1", (body.agent_id,)).fetchone()
            else:
                arow = conn.execute("SELECT * FROM ai_agents WHERE enabled=1 ORDER BY id ASC LIMIT 1").fetchone()
            if not arow:
                raise HTTPException(400, "No enabled AI agent configured. Add an agent in AI Management first.")
            agent = dict(arow)
            lock_key = f"ticket:{body.ticket_id}"
            if not _acquire_ai_lock(conn, lock_key, agent["id"], ttl_sec=90):
                raise HTTPException(409, f"Ticket #{body.ticket_id} is currently locked by another AI agent to prevent duplicate responses.")

            customer_key = f"user:{trow['user_id']}:asn:{trow['asn'] or 0}"
            mem_rows = conn.execute(
                "SELECT role, content FROM ai_memories WHERE agent_id=? AND customer_key=? ORDER BY id DESC LIMIT 8",
                (agent["id"], customer_key),
            ).fetchall()
            msgs_rows = conn.execute(
                "SELECT sender_role, sender_name, body FROM ticket_messages WHERE ticket_id=? ORDER BY id ASC LIMIT 20",
                (body.ticket_id,),
            ).fetchall()
        finally:
            conn.close()

        try:
            sys_prompt = (
                agent.get("training_prompt")
                or "You are a senior IXP Network Operations Center (NOC) engineer. Provide clear, accurate, polite BGP/peering technical responses."
            )
            messages = [{"role": "system", "content": sys_prompt}]
            for m in reversed(mem_rows):
                messages.append({"role": m["role"], "content": m["content"]})
            convo = "\n".join(f"[{x['sender_role']}] {x['sender_name']}: {x['body']}" for x in msgs_rows)
            messages.append({
                "role": "user",
                "content": f"Ticket #{body.ticket_id} (ASN: AS{trow['asn'] or 'N/A'}, Subject: {trow['subject']}):\n{convo}\n\nDraft a precise NOC engineering response.",
            })
            res = await _invoke_agent_with_failover(agent, messages)

            conn = get_conn()
            try:
                conn.execute(
                    "INSERT INTO ai_memories (agent_id, customer_key, role, content) VALUES (?, ?, 'assistant', ?)",
                    (agent["id"], customer_key, f"[Ticket #{body.ticket_id}] {res['content'][:1200]}"),
                )
                if body.auto_reply:
                    conn.execute(
                        "INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, sender_name, body, created_at) VALUES (?, 0, 'admin', ?, ?, ?)",
                        (body.ticket_id, f"{agent['name']} (AI NOC)", res["content"], _utc_now()),
                    )
                    try:
                        from notifier import emit_notification
                        t_email = (trow["user_email"] or "").strip() if "user_email" in trow.keys() else ""
                        emit_notification(
                            conn,
                            "ticket",
                            "info",
                            f"Ticket #{body.ticket_id} Reply: {trow['subject']}",
                            f"1. NOC Engineering Reply:\n- Ticket ID: #{body.ticket_id}\n- Agent: {agent['name']} (AI NOC)\n\n2. Response:\n{res['content'][:1200]}",
                            {"ticket_id": body.ticket_id, "target_url": "/tickets"},
                            extra_recipients=[t_email] if "@" in t_email else None,
                        )
                    except Exception:
                        pass
                conn.commit()
            finally:
                conn.close()
            return {"ok": True, "agent": agent["name"], "auto_replied": body.auto_reply, **res}
        finally:
            conn = get_conn()
            try:
                _release_ai_lock(conn, f"ticket:{body.ticket_id}", agent["id"])
            finally:
                conn.close()

    @r.post("/admin/ai/debate")
    async def ai_multi_agent_debate(body: AiDebateIn, admin=Depends(require_admin)):
        """Multi-Agent Debate: 2+ configured AI agents analyze, critique, and synthesize complex engineering questions."""
        conn = get_conn()
        try:
            if body.agent_ids:
                placeholders = ",".join("?" for _ in body.agent_ids)
                rows = conn.execute(f"SELECT * FROM ai_agents WHERE id IN ({placeholders}) AND enabled=1", body.agent_ids).fetchall()
            else:
                rows = conn.execute("SELECT * FROM ai_agents WHERE enabled=1 ORDER BY id ASC LIMIT 3").fetchall()
            agents = [dict(x) for x in rows]
        finally:
            conn.close()

        if len(agents) < 2:
            raise HTTPException(400, "Configure at least 2 enabled AI agents to run a Multi-Agent Debate.")

        transcript = []
        a1, a2 = agents[0], agents[1]
        r1 = await _invoke_agent_with_failover(a1, [
            {"role": "system", "content": a1.get("training_prompt") or "You are Principal IXP Architect #1. Propose a rigorous engineering answer."},
            {"role": "user", "content": body.topic},
        ])
        transcript.append({"agent": a1["name"], "model": r1["model"], "role": "Proposal", "content": r1["content"]})

        r2 = await _invoke_agent_with_failover(a2, [
            {"role": "system", "content": a2.get("training_prompt") or "You are Principal IXP Architect #2. Critically review Proposal #1, catch edge cases, security risks, or BGP/RPKI flaws, and offer improvements."},
            {"role": "user", "content": f"Question: {body.topic}\n\nProposal from {a1['name']}:\n{r1['content']}"},
        ])
        transcript.append({"agent": a2["name"], "model": r2["model"], "role": "Critique & Verification", "content": r2["content"]})

        synthesizer = agents[2] if len(agents) >= 3 else a1
        r3 = await _invoke_agent_with_failover(synthesizer, [
            {"role": "system", "content": "Synthesize a final, concise, production-ready consensus recommendation from both engineering perspectives."},
            {"role": "user", "content": f"Question: {body.topic}\n\n1) {a1['name']}:\n{r1['content']}\n\n2) {a2['name']}:\n{r2['content']}"},
        ])
        transcript.append({"agent": synthesizer["name"], "model": r3["model"], "role": "Final Consensus", "content": r3["content"]})

        conn = get_conn()
        try:
            cur = conn.execute(
                "INSERT INTO ai_debates (topic, participants_json, transcript_json, consensus) VALUES (?, ?, ?, ?)",
                (body.topic, json.dumps([a["name"] for a in agents]), json.dumps(transcript), r3["content"]),
            )
            conn.commit()
            return {"ok": True, "debate_id": cur.lastrowid, "transcript": transcript, "consensus": r3["content"]}
        finally:
            conn.close()

    @r.post("/admin/ai/provision-port")
    async def automated_port_delivery(body: AutoProvisionPortIn, admin=Depends(require_admin)):
        """Provision a member IX port, run initial Ping/Jitter/RTT quality probe, and dispatch tabular welcome email."""
        probe_summary = None
        if body.probe_target_ip.strip():
            valid_ip = _validate_target_host(body.probe_target_ip.strip())
            icmp = await asyncio.to_thread(_icmp_ping_local, valid_ip, 8)
            tcp = await asyncio.to_thread(_tcp_handshake_probe, valid_ip)
            probe_summary = {"target_ip": valid_ip, "icmp": icmp, "tcp": tcp}

        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            conn.execute(
                """UPDATE members SET port_speed_mbps=?, ipv4=COALESCE(NULLIF(?, ''), ipv4),
                          ipv6=COALESCE(NULLIF(?, ''), ipv6), status='active' WHERE asn=?""",
                (int(body.port_speed_mbps), body.ipv4.strip(), body.ipv6.strip(), int(body.asn)),
            )
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "port.auto_deliver", "member", str(body.asn), f"Delivered {body.port_speed_mbps}M IX port on {body.switch_name}:{body.port_name}")
            conn.commit()
        finally:
            conn.close()

        mail_sent = False
        mail_error = ""
        if body.send_email and "@" in body.member_email:
            ixp = _html.escape(str(s.get("ixp_shortname") or "OpenIX"))
            sw_esc = _html.escape(str(body.switch_name or ""))
            port_esc = _html.escape(str(body.port_name or ""))
            v4_esc = _html.escape(str(body.ipv4 or "—"))
            v6_esc = _html.escape(str(body.ipv6 or "—"))
            p = (probe_summary or {}).get("icmp") or {}
            tcp = (probe_summary or {}).get("tcp") or {}
            telemetry_rows = ""
            if probe_summary:
                tgt_esc = _html.escape(str(probe_summary["target_ip"]))
                telemetry_rows = (
                    f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>Initial Probe Target</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{tgt_esc}</td></tr>"
                    f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>Latency (Min / Avg / P95 / Max)</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{p.get('min_ms', 0)} / {p.get('avg_ms', 0)} / {p.get('p95_ms', 0)} / {p.get('max_ms', 0)} ms</td></tr>"
                    f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>RFC 3550 Jitter / Packet Loss</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{p.get('jitter_ms', 0)} ms · {p.get('packet_loss_pct', 0)}%</td></tr>"
                    f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>TCP Handshake</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{tcp.get('handshake_ms', 0)} ms (port {tcp.get('port') or 'N/A'})</td></tr>"
                )
            html_table = (
                f"<h3 style='margin:0 0 12px 0;color:#0f172a'>{ixp} Port Provisioning &amp; Initial Quality Report — AS{int(body.asn)}</h3>"
                "<table style='width:100%;border-collapse:collapse;font-size:13px'>"
                f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>Switch / Port</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{sw_esc} · {port_esc}</td></tr>"
                f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>Port Speed / VLAN</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{int(body.port_speed_mbps)} Mbps · VLAN {int(body.vlan_id)}</td></tr>"
                f"<tr><td style='padding:8px;border:1px solid #e2e8f0;font-weight:600'>Peering IPv4 / IPv6</td><td style='padding:8px;border:1px solid #e2e8f0;font-family:monospace'>{v4_esc} | {v6_esc}</td></tr>"
                f"{telemetry_rows}</table>"
            )
            try:
                send_mail_with_settings(
                    s,
                    to_email=body.member_email.strip(),
                    subject=f"[{s.get('ixp_shortname') or 'OpenIX'}] IX Port Activated & Initial Connection Telemetry (AS{body.asn})",
                    body_text=f"Your IX port on {body.switch_name}:{body.port_name} (VLAN {body.vlan_id}, {body.port_speed_mbps} Mbps) is active.",
                    body_html=html_table,
                    category="provisioning",
                )
                mail_sent = True
            except Exception as ex:
                mail_error = str(ex)

        return {"ok": True, "asn": body.asn, "probe": probe_summary, "mail_sent": mail_sent, "mail_error": mail_error}

    # -----------------------------------------------------------------------
    # Real MCP (Model Context Protocol) JSON-RPC 2.0 Server (/api/v1/mcp)
    # -----------------------------------------------------------------------
    @r.post("/mcp")
    async def mcp_jsonrpc_endpoint(request: Request, x_mcp_token: str = Header(default="")):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if not s.get("ai_mcp_enabled", True):
                raise HTTPException(403, "MCP server is disabled.")
            expected = s.get("ai_mcp_token") or ""
            auth_hdr = request.headers.get("authorization", "")
            provided = x_mcp_token.strip() or (auth_hdr[7:].strip() if auth_hdr.lower().startswith("bearer ") else "")
            if not expected or not provided or not secrets.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
                raise HTTPException(401, "Invalid MCP token.")
        finally:
            conn.close()

        payload = await request.json()
        rpc_id = payload.get("id", 1)
        method = payload.get("method", "")
        params = payload.get("params") or {}

        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": rpc_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "serverInfo": {"name": "openix-mcp", "version": "4.0.0"},
                    "capabilities": {"tools": {}},
                },
            }

        if method == "tools/list":
            return {
                "jsonrpc": "2.0",
                "id": rpc_id,
                "result": {
                    "tools": [
                        {"name": "get_exchange_overview", "description": "Get OpenIX exchange KPIs, member counts, switches, and status", "inputSchema": {"type": "object", "properties": {}}},
                        {"name": "list_members", "description": "List connected Autonomous Systems (ASNs), peering policies, and RPKI state", "inputSchema": {"type": "object", "properties": {"limit": {"type": "integer"}}}},
                        {"name": "list_tickets", "description": "List support tickets and statuses for NOC review", "inputSchema": {"type": "object", "properties": {"status": {"type": "string"}}}},
                        {"name": "list_contracts", "description": "List Interconnection Agreement signed PDF submissions", "inputSchema": {"type": "object", "properties": {}}},
                    ]
                },
            }

        if method == "tools/call":
            tname = params.get("name", "")
            args = params.get("arguments") or {}
            conn = get_conn()
            try:
                if tname == "get_exchange_overview":
                    s = get_settings_dict(conn)
                    mc = conn.execute("SELECT COUNT(*) AS c FROM members").fetchone()["c"]
                    sc = conn.execute("SELECT COUNT(*) AS c FROM switches").fetchone()["c"]
                    tc = conn.execute("SELECT COUNT(*) AS c FROM tickets WHERE status!='closed'").fetchone()["c"]
                    out = {"ixp_name": s.get("ixp_name"), "members": mc, "switches": sc, "open_tickets": tc}
                elif tname == "list_members":
                    lim = min(100, int(args.get("limit") or 25))
                    out = [dict(x) for x in conn.execute("SELECT asn, name, ipv4, ipv6, port_speed_mbps, rpki_status, status FROM members ORDER BY asn ASC LIMIT ?", (lim,)).fetchall()]
                elif tname == "list_tickets":
                    out = [dict(x) for x in conn.execute("SELECT id, asn, category, subject, status, created_at FROM tickets ORDER BY id DESC LIMIT 30").fetchall()]
                elif tname == "list_contracts":
                    out = [dict(x) for x in conn.execute("SELECT id, asn, status, created_at, approved_at FROM contract_submissions ORDER BY id DESC LIMIT 30").fetchall()]
                else:
                    return {"jsonrpc": "2.0", "id": rpc_id, "error": {"code": -32601, "message": f"Unknown tool '{tname}'"}}
                return {"jsonrpc": "2.0", "id": rpc_id, "result": {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False)}]}}
            finally:
                conn.close()

        return {"jsonrpc": "2.0", "id": rpc_id, "error": {"code": -32601, "message": f"Unsupported MCP method '{method}'"}}

    return r
