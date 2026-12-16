#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX MCP Bridge v2 — Multi-MCP Shared Data Pool, Agent Naming & Inter-Agent Coordination Bus.

Enables multiple concurrent MCP agents (Antigravity, Codex, Claude Code, DeepSeek, NVIDIA, Ollama)
to:
  1. Claim a manual callsign (`agent_alias`) or auto-generate a unique handle automatically.
  2. Discover active peer MCP agents and their capabilities/locks.
  3. Read & write a single tenant-scoped Shared Operational Data Pool (`mcp_shared_memory`).
  4. Exchange directed or broadcast structured messages (`mcp_agent_messages`) with read ACKs.
  5. Acquire & release lease-based atomic resource locks (`mcp_shared_locks`) to prevent collisions.
"""
from __future__ import annotations

import datetime
import json
import re
import secrets
import sqlite3
from typing import Any, Optional

from fastapi import HTTPException

from database import record_audit


def _utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso(dt: Optional[datetime.datetime] = None) -> str:
    return (dt or _utc_now()).isoformat()


def _jloads(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    try:
        val = json.loads(str(raw))
        return val if val is not None else default
    except Exception:
        return default


def _jdumps(val: Any) -> str:
    return json.dumps(val, ensure_ascii=False, sort_keys=True)


def sanitize_agent_alias(raw: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9._-]+", "-", str(raw or "").strip()).strip("-.")[:48]
    return clean


def generate_auto_alias(identity_name: str = "", identity_id: int = 0) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", str(identity_name or "mcp-agent").lower()).strip("-")[:20] or "mcp-agent"
    suffix = secrets.token_hex(2)
    return f"{base}-{identity_id or 'x'}-{suffix}"


def ensure_mcp_collab_schema(conn: sqlite3.Connection) -> None:
    """Create shared memory pool, inter-agent message bus, locks, and identity alias columns."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS mcp_shared_memory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tenant_id INTEGER NOT NULL DEFAULT 1,
            namespace TEXT NOT NULL DEFAULT 'ops',
            key TEXT NOT NULL,
            value_json TEXT NOT NULL DEFAULT '{}',
            summary TEXT NOT NULL DEFAULT '',
            updated_by_identity_id INTEGER DEFAULT NULL,
            updated_by_alias TEXT NOT NULL DEFAULT '',
            version INTEGER NOT NULL DEFAULT 1,
            ttl_expires_at TEXT DEFAULT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(tenant_id, namespace, key)
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_smem_lookup ON mcp_shared_memory(tenant_id, namespace, updated_at DESC);

        CREATE TABLE IF NOT EXISTS mcp_agent_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tenant_id INTEGER NOT NULL DEFAULT 1,
            channel TEXT NOT NULL DEFAULT 'general',
            from_identity_id INTEGER DEFAULT NULL,
            from_alias TEXT NOT NULL,
            to_alias TEXT NOT NULL DEFAULT 'all',
            subject TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL,
            payload_json TEXT NOT NULL DEFAULT '{}',
            ack_by_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_amsg_tenant ON mcp_agent_messages(tenant_id, id DESC);

        CREATE TABLE IF NOT EXISTS mcp_shared_locks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tenant_id INTEGER NOT NULL DEFAULT 1,
            resource_key TEXT NOT NULL,
            owner_identity_id INTEGER DEFAULT NULL,
            owner_alias TEXT NOT NULL,
            reason TEXT NOT NULL DEFAULT '',
            acquired_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            UNIQUE(tenant_id, resource_key)
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_slock_tenant ON mcp_shared_locks(tenant_id, expires_at);
        """
    )

    # Add agent_alias + agent_alias_mode columns to mcp_service_identities if absent
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(mcp_service_identities)").fetchall()}
    if "agent_alias" not in cols:
        conn.execute("ALTER TABLE mcp_service_identities ADD COLUMN agent_alias TEXT NOT NULL DEFAULT ''")
    if "agent_alias_mode" not in cols:
        conn.execute("ALTER TABLE mcp_service_identities ADD COLUMN agent_alias_mode TEXT NOT NULL DEFAULT 'auto'")

    # Backfill empty aliases cleanly so every active identity has a usable callsign
    rows = conn.execute("SELECT id, name, agent_alias FROM mcp_service_identities WHERE agent_alias = '' OR agent_alias IS NULL").fetchall()
    for r in rows:
        alias = sanitize_agent_alias(r["name"]) or generate_auto_alias(r["name"], int(r["id"]))
        # Ensure uniqueness inside table
        dup = conn.execute("SELECT id FROM mcp_service_identities WHERE LOWER(agent_alias)=LOWER(?) AND id!=?", (alias, int(r["id"]))).fetchone()
        if dup:
            alias = generate_auto_alias(r["name"], int(r["id"]))
        conn.execute("UPDATE mcp_service_identities SET agent_alias=?, agent_alias_mode='auto' WHERE id=?", (alias, int(r["id"])))


def resolve_identity_alias(conn: sqlite3.Connection, ident: dict[str, Any]) -> str:
    ensure_mcp_collab_schema(conn)
    existing = sanitize_agent_alias(ident.get("agent_alias") or "")
    if existing:
        return existing
    row = conn.execute("SELECT agent_alias, name FROM mcp_service_identities WHERE id=?", (int(ident["id"]),)).fetchone()
    if row and sanitize_agent_alias(row["agent_alias"] or ""):
        alias = sanitize_agent_alias(row["agent_alias"])
        ident["agent_alias"] = alias
        return alias
    alias = generate_auto_alias(ident.get("name") or "mcp-agent", int(ident["id"]))
    conn.execute("UPDATE mcp_service_identities SET agent_alias=?, agent_alias_mode='auto' WHERE id=?", (alias, int(ident["id"])))
    conn.commit()
    ident["agent_alias"] = alias
    return alias


def _prune_expired(conn: sqlite3.Connection, tenant_id: int) -> None:
    now_iso = _utc_iso()
    conn.execute("DELETE FROM mcp_shared_locks WHERE tenant_id=? AND expires_at <= ?", (tenant_id, now_iso))
    conn.execute("DELETE FROM mcp_shared_memory WHERE tenant_id=? AND ttl_expires_at IS NOT NULL AND ttl_expires_at != '' AND ttl_expires_at <= ?", (tenant_id, now_iso))


def _has_collab_scope(ident: dict[str, Any], require_write: bool = False) -> bool:
    mode = str(ident.get("mode") or "read_only").lower()
    scopes = set(ident.get("scopes") or [])
    if mode == "full_admin" or "full_admin" in scopes:
        return True
    if require_write:
        if mode == "read_only":
            return False
        return bool(scopes.intersection({"collab_write", "approved_action", "ticket_write"}))
    return bool(scopes.intersection({"collab_read", "collab_write", "port_read", "ticket_read", "approved_action"}))


def _assert_collab(ident: dict[str, Any], require_write: bool = False) -> None:
    if not _has_collab_scope(ident, require_write=require_write):
        needed = "collab_write / full_admin (non-read_only)" if require_write else "collab_read / port_read"
        raise HTTPException(403, f"Missing required collaboration scope: {needed}.")


# ---------------------------------------------------------------------------
# MCP JSON-RPC Tool Implementations (7 Multi-MCP Coordination Tools)
# ---------------------------------------------------------------------------
def tool_register_agent_alias(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    """Claim a manual callsign (`mode='manual', alias='Codex-Ops'`) or auto-generate a unique alias (`mode='auto'`)."""
    ensure_mcp_collab_schema(conn)
    req_mode = str(args.get("mode") or ("manual" if str(args.get("alias") or "").strip() else "auto")).strip().lower()
    if req_mode not in ("manual", "auto"):
        raise HTTPException(400, "mode must be 'manual' or 'auto'.")

    tid = int(ident["tenant_id"])
    iid = int(ident["id"])
    if req_mode == "manual":
        alias = sanitize_agent_alias(args.get("alias") or "")
        if len(alias) < 2:
            raise HTTPException(400, "Manual alias must be at least 2 valid characters (letters, digits, '.', '_', '-').")
        if alias.lower() in ("all", "broadcast", "system", "admin"):
            raise HTTPException(400, f"Alias '{alias}' is reserved.")
        dup = conn.execute(
            "SELECT id FROM mcp_service_identities WHERE tenant_id=? AND LOWER(agent_alias)=LOWER(?) AND id!=? AND is_active=1",
            (tid, alias, iid),
        ).fetchone()
        if dup:
            raise HTTPException(409, f"Alias '{alias}' is already in use by another active MCP agent in this tenant.")
    else:
        alias = generate_auto_alias(ident.get("name") or "mcp-agent", iid)

    conn.execute(
        "UPDATE mcp_service_identities SET agent_alias=?, agent_alias_mode=? WHERE id=?",
        (alias, req_mode, iid),
    )
    conn.commit()
    ident["agent_alias"] = alias
    record_audit(conn, f"mcp:{ident['name']}", "admin", "mcp.collab.alias", "mcp_service_identities", iid, f"Set alias='{alias}' ({req_mode})")
    peers = tool_list_active_mcp_agents(conn, ident, {})
    return {
        "ok": True,
        "identity_id": iid,
        "agent_alias": alias,
        "agent_alias_mode": req_mode,
        "active_peers": peers["agents"],
    }


def tool_list_active_mcp_agents(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    _assert_collab(ident, require_write=False)
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    _prune_expired(conn, tid)
    conn.commit()
    my_alias = resolve_identity_alias(conn, ident)

    locks_by_id: dict[int, list[str]] = {}
    for lr in conn.execute("SELECT owner_identity_id, resource_key FROM mcp_shared_locks WHERE tenant_id=?", (tid,)).fetchall():
        if lr["owner_identity_id"] is not None:
            locks_by_id.setdefault(int(lr["owner_identity_id"]), []).append(lr["resource_key"])

    agents = []
    for r in conn.execute(
        """SELECT id, name, agent_alias, agent_alias_mode, mode, scopes_json, last_heartbeat_at, last_healthy_at, created_at
           FROM mcp_service_identities WHERE tenant_id=? AND is_active=1 ORDER BY id ASC""",
        (tid,),
    ).fetchall():
        d = dict(r)
        aid = int(d["id"])
        agents.append(
            {
                "identity_id": aid,
                "name": d["name"],
                "agent_alias": d["agent_alias"] or d["name"],
                "agent_alias_mode": d["agent_alias_mode"] or "auto",
                "mode": d["mode"],
                "scopes": _jloads(d["scopes_json"], []),
                "is_self": aid == int(ident["id"]),
                "last_heartbeat_at": d["last_heartbeat_at"],
                "last_healthy_at": d["last_healthy_at"],
                "active_locks": locks_by_id.get(aid, []),
            }
        )
    return {"self_alias": my_alias, "agents": agents, "count": len(agents)}


def tool_shared_context_read(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any], redact_fn) -> dict[str, Any]:
    """Read tenant-wide shared operational data pool shared by all authorized MCP agents."""
    _assert_collab(ident, require_write=False)
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    _prune_expired(conn, tid)
    conn.commit()

    ns = str(args.get("namespace") or "").strip().lower()[:64]
    key = str(args.get("key") or "").strip()[:120]
    limit = min(100, max(1, int(args.get("limit") or 50)))

    sql = "SELECT * FROM mcp_shared_memory WHERE tenant_id=?"
    params: list[Any] = [tid]
    if ns:
        sql += " AND namespace=?"
        params.append(ns)
    if key:
        sql += " AND key=?"
        params.append(key)
    sql += " ORDER BY updated_at DESC LIMIT ?"
    params.append(limit)

    items = []
    for r in conn.execute(sql, params).fetchall():
        d = dict(r)
        items.append(
            {
                "id": d["id"],
                "namespace": d["namespace"],
                "key": d["key"],
                "value": redact_fn(_jloads(d["value_json"], {})),
                "summary": redact_fn(d["summary"]),
                "updated_by_alias": d["updated_by_alias"],
                "version": int(d["version"] or 1),
                "ttl_expires_at": d["ttl_expires_at"],
                "updated_at": d["updated_at"],
            }
        )
    return {
        "tenant_id": tid,
        "self_alias": resolve_identity_alias(conn, ident),
        "entries": items,
        "count": len(items),
    }


def tool_shared_context_write(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any], redact_fn) -> dict[str, Any]:
    """Write, update, or delete an entry in the shared MCP operational data pool."""
    _assert_collab(ident, require_write=True)
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    my_alias = resolve_identity_alias(conn, ident)

    action = str(args.get("action") or "upsert").strip().lower()
    ns = re.sub(r"[^a-z0-9._-]+", "-", str(args.get("namespace") or "ops").strip().lower()).strip("-")[:64] or "ops"
    key = str(args.get("key") or "").strip()[:120]
    if not key:
        raise HTTPException(400, "key is required for shared_context_write.")

    if action == "delete":
        cur = conn.execute("DELETE FROM mcp_shared_memory WHERE tenant_id=? AND namespace=? AND key=?", (tid, ns, key))
        conn.commit()
        return {"ok": True, "action": "delete", "namespace": ns, "key": key, "deleted": cur.rowcount > 0, "by_alias": my_alias}

    raw_val = args.get("value")
    if raw_val is None:
        raw_val = {}
    safe_val = redact_fn(raw_val)
    summary = str(redact_fn(str(args.get("summary") or "").strip()[:300]))
    ttl_sec = int(args.get("ttl_seconds") or 0)
    now_dt = _utc_now()
    now_iso = _utc_iso(now_dt)
    ttl_iso = _utc_iso(now_dt + datetime.timedelta(seconds=max(60, min(ttl_sec, 30 * 86400)))) if ttl_sec > 0 else None

    existing = conn.execute(
        "SELECT id, version FROM mcp_shared_memory WHERE tenant_id=? AND namespace=? AND key=?",
        (tid, ns, key),
    ).fetchone()
    if existing:
        new_ver = int(existing["version"] or 1) + 1
        conn.execute(
            """UPDATE mcp_shared_memory
               SET value_json=?, summary=?, updated_by_identity_id=?, updated_by_alias=?,
                   version=?, ttl_expires_at=?, updated_at=?
               WHERE id=?""",
            (_jdumps(safe_val), summary, int(ident["id"]), my_alias, new_ver, ttl_iso, now_iso, int(existing["id"])),
        )
        entry_id = int(existing["id"])
    else:
        new_ver = 1
        cur = conn.execute(
            """INSERT INTO mcp_shared_memory (
                   tenant_id, namespace, key, value_json, summary,
                   updated_by_identity_id, updated_by_alias, version, ttl_expires_at, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)""",
            (tid, ns, key, _jdumps(safe_val), summary, int(ident["id"]), my_alias, ttl_iso, now_iso, now_iso),
        )
        entry_id = int(cur.lastrowid)

    conn.commit()
    record_audit(conn, f"mcp:{my_alias}", "admin", "mcp.collab.memory_write", "mcp_shared_memory", entry_id, f"{ns}/{key} v{new_ver}")
    return {
        "ok": True,
        "entry_id": entry_id,
        "namespace": ns,
        "key": key,
        "version": new_ver,
        "updated_by_alias": my_alias,
        "ttl_expires_at": ttl_iso,
        "updated_at": now_iso,
    }


def tool_agent_bus_post(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any], redact_fn) -> dict[str, Any]:
    """Send a directed or broadcast message to peer MCP agents via the shared coordination bus."""
    _assert_collab(ident, require_write=True)
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    from_alias = resolve_identity_alias(conn, ident)

    to_alias = sanitize_agent_alias(args.get("to_alias") or "all") or "all"
    channel = re.sub(r"[^a-z0-9._-]+", "-", str(args.get("channel") or "general").strip().lower()).strip("-")[:48] or "general"
    subject = str(redact_fn(str(args.get("subject") or "").strip()[:180]))
    body = str(redact_fn(str(args.get("body") or args.get("message") or "").strip()[:4000]))
    if not body:
        raise HTTPException(400, "body (or message) is required for agent_bus_post.")
    payload = redact_fn(args.get("payload") if isinstance(args.get("payload"), dict) else {})

    now_iso = _utc_iso()
    cur = conn.execute(
        """INSERT INTO mcp_agent_messages (
               tenant_id, channel, from_identity_id, from_alias, to_alias, subject, body, payload_json, ack_by_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)""",
        (tid, channel, int(ident["id"]), from_alias, to_alias, subject, body, _jdumps(payload), now_iso),
    )
    msg_id = int(cur.lastrowid)
    conn.commit()
    record_audit(conn, f"mcp:{from_alias}", "admin", "mcp.collab.bus_post", "mcp_agent_messages", msg_id, f"#{channel} {from_alias} -> {to_alias}: {subject[:80]}")
    return {
        "ok": True,
        "message_id": msg_id,
        "channel": channel,
        "from_alias": from_alias,
        "to_alias": to_alias,
        "subject": subject,
        "created_at": now_iso,
    }


def tool_agent_bus_read(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any], wrap_untrusted_fn) -> dict[str, Any]:
    """Read messages addressed to this agent's alias or broadcast ('all'); optionally acknowledge them."""
    _assert_collab(ident, require_write=False)
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    my_alias = resolve_identity_alias(conn, ident)

    channel = str(args.get("channel") or "").strip().lower()[:48]
    since_id = int(args.get("since_id") or 0)
    only_unread = bool(args.get("only_unread", False))
    ack = bool(args.get("ack", False))
    limit = min(100, max(1, int(args.get("limit") or 30)))

    sql = """SELECT * FROM mcp_agent_messages
             WHERE tenant_id=? AND id > ?
               AND (LOWER(to_alias) = 'all' OR LOWER(to_alias) = LOWER(?) OR LOWER(from_alias) = LOWER(?))"""
    params: list[Any] = [tid, since_id, my_alias, my_alias]
    if channel:
        sql += " AND channel=?"
        params.append(channel)
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)

    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    rows.reverse()

    out = []
    for d in rows:
        acks = _jloads(d.get("ack_by_json"), [])
        is_unread = my_alias.lower() not in {str(x).lower() for x in acks} and str(d["from_alias"]).lower() != my_alias.lower()
        if only_unread and not is_unread:
            continue
        if ack and is_unread:
            acks.append(my_alias)
            conn.execute("UPDATE mcp_agent_messages SET ack_by_json=? WHERE id=?", (_jdumps(acks), int(d["id"])))
        out.append(
            {
                "id": d["id"],
                "channel": d["channel"],
                "from_alias": d["from_alias"],
                "to_alias": d["to_alias"],
                "subject": d["subject"],
                "body_envelope": wrap_untrusted_fn(d["body"], source=f"mcp_agent:{d['from_alias']}", max_len=4000),
                "payload": _jloads(d.get("payload_json"), {}),
                "ack_by": acks,
                "unread": is_unread and not ack,
                "created_at": d["created_at"],
            }
        )
    if ack:
        conn.commit()
    return {
        "self_alias": my_alias,
        "messages": out,
        "count": len(out),
        "acknowledged": ack,
    }


def tool_shared_lock(conn: sqlite3.Connection, ident: dict[str, Any], args: dict[str, Any]) -> dict[str, Any]:
    """Acquire, release, or list lease-based atomic resource locks so multiple MCP agents do not collide."""
    ensure_mcp_collab_schema(conn)
    tid = int(ident["tenant_id"])
    _prune_expired(conn, tid)
    my_alias = resolve_identity_alias(conn, ident)

    action = str(args.get("action") or "list").strip().lower()
    if action not in ("acquire", "release", "list"):
        raise HTTPException(400, "action must be 'acquire', 'release', or 'list'.")

    if action == "list":
        _assert_collab(ident, require_write=False)
        conn.commit()
        locks = [dict(r) for r in conn.execute("SELECT * FROM mcp_shared_locks WHERE tenant_id=? ORDER BY expires_at ASC", (tid,)).fetchall()]
        return {"self_alias": my_alias, "locks": locks, "count": len(locks)}

    _assert_collab(ident, require_write=True)
    rkey = re.sub(r"[^A-Za-z0-9:._/-]+", "-", str(args.get("resource_key") or "").strip())[:120]
    if not rkey:
        raise HTTPException(400, "resource_key is required (e.g. 'ticket:42', 'switch:1', 'member:AS212513').")

    if action == "release":
        row = conn.execute("SELECT * FROM mcp_shared_locks WHERE tenant_id=? AND resource_key=?", (tid, rkey)).fetchone()
        if not row:
            return {"ok": True, "action": "release", "resource_key": rkey, "released": False}
        is_full_admin = str(ident.get("mode") or "").lower() == "full_admin"
        if int(row["owner_identity_id"] or 0) != int(ident["id"]) and not is_full_admin:
            raise HTTPException(403, f"Lock '{rkey}' is held by '{row['owner_alias']}'; only owner or full_admin can release it.")
        conn.execute("DELETE FROM mcp_shared_locks WHERE id=?", (int(row["id"]),))
        conn.commit()
        return {"ok": True, "action": "release", "resource_key": rkey, "released": True, "by_alias": my_alias}

    # Acquire or renew lock atomically
    ttl_sec = max(30, min(int(args.get("ttl_seconds") or 300), 3600))
    reason = str(args.get("reason") or "").strip()[:240]
    now_dt = _utc_now()
    now_iso = _utc_iso(now_dt)
    exp_iso = _utc_iso(now_dt + datetime.timedelta(seconds=ttl_sec))

    existing = conn.execute("SELECT * FROM mcp_shared_locks WHERE tenant_id=? AND resource_key=?", (tid, rkey)).fetchone()
    if existing:
        if int(existing["owner_identity_id"] or 0) == int(ident["id"]):
            conn.execute(
                "UPDATE mcp_shared_locks SET owner_alias=?, reason=?, expires_at=? WHERE id=?",
                (my_alias, reason or existing["reason"], exp_iso, int(existing["id"])),
            )
            conn.commit()
            return {"ok": True, "acquired": True, "renewed": True, "resource_key": rkey, "owner_alias": my_alias, "expires_at": exp_iso}
        return {
            "ok": False,
            "acquired": False,
            "resource_key": rkey,
            "held_by_alias": existing["owner_alias"],
            "reason": existing["reason"],
            "expires_at": existing["expires_at"],
        }

    try:
        conn.execute(
            """INSERT INTO mcp_shared_locks (tenant_id, resource_key, owner_identity_id, owner_alias, reason, acquired_at, expires_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (tid, rkey, int(ident["id"]), my_alias, reason, now_iso, exp_iso),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        cur_row = conn.execute("SELECT * FROM mcp_shared_locks WHERE tenant_id=? AND resource_key=?", (tid, rkey)).fetchone()
        return {
            "ok": False,
            "acquired": False,
            "resource_key": rkey,
            "held_by_alias": cur_row["owner_alias"] if cur_row else "unknown",
            "expires_at": cur_row["expires_at"] if cur_row else "",
        }
    return {"ok": True, "acquired": True, "renewed": False, "resource_key": rkey, "owner_alias": my_alias, "expires_at": exp_iso}
