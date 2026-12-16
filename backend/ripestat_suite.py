#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX RIPEstat Intelligence Suite — Admin-Toggleable (DEFAULT OFF) 10-Tool Engine.

Provides an ultra-fast, polite, 2-tier cached (L1 in-memory LRU + L2 SQLite `api_cache`)
RIPE NCC RIPEstat Data API suite with strict administrator governance:
- Master switch (`ripestat_enabled`) defaults to False (OFF)
- Public unauthenticated access (`ripestat_public_enabled`) defaults to False (members-only)
- All 10 individual tool switches (`ripestat_tool_*`) default to False (OFF)
- Configurable fresh TTL (`ripestat_cache_ttl_sec`, default 300s) with 1h stale-on-error fallback
- Normalized UI-ready responses (`summary`, `columns`, `rows`, `alerts`, `raw`) for Looking Glass
  and Member Detail views.
"""
from __future__ import annotations

import asyncio
import datetime
import ipaddress
import json
import re
import time
from collections import Counter, OrderedDict
from typing import Any, Callable, Optional
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict

from database import get_conn, get_settings_dict, record_audit, set_setting

RIPESTAT_BASE_URL = "https://stat.ripe.net/data"
RIPESTAT_WEB_BASE = "https://stat.ripe.net"
RIPESTAT_SOURCEAPP = "openix-v5"
RIPESTAT_USER_AGENT = "OpenIX-RIPEstat/5.0"
RIPESTAT_NAMESPACE = "ripestat"

L1_MAX_ENTRIES = 1000
STALE_FALLBACK_MIN_SEC = 3600  # 1 hour stale-on-error fallback
MAX_TABLE_ROWS = 500

_ASN_RE = re.compile(r"^(?:AS)?(\d{1,10})$", re.IGNORECASE)
_COUNTRY_RE = re.compile(r"^[A-Za-z]{2}$")

# ---------------------------------------------------------------------------
# Tool Registry (10 tools — ALL default OFF)
# ---------------------------------------------------------------------------
RIPESTAT_TOOLS: list[dict[str, Any]] = [
    {
        "id": "as_overview",
        "setting_key": "ripestat_tool_as_overview",
        "name": "AS Overview & Registry",
        "category": "Registry & Identity",
        "description": "AS holder name, allocation block, RIR authority, and global announcement status.",
        "endpoint_slug": "as-overview",
        "input_type": "asn",
        "placeholder": "AS13335",
    },
    {
        "id": "announced_prefixes",
        "setting_key": "ripestat_tool_announced_prefixes",
        "name": "Announced Prefixes",
        "category": "Routing & BGP",
        "description": "All currently announced IPv4 and IPv6 prefixes originated by an Autonomous System.",
        "endpoint_slug": "announced-prefixes",
        "input_type": "asn",
        "placeholder": "AS13335",
    },
    {
        "id": "asn_neighbours",
        "setting_key": "ripestat_tool_asn_neighbours",
        "name": "AS Neighbours & Topology",
        "category": "Topology",
        "description": "Upstream, downstream, and lateral peer AS adjacency with global RIS observation power.",
        "endpoint_slug": "asn-neighbours",
        "input_type": "asn",
        "placeholder": "AS13335",
    },
    {
        "id": "routing_consistency",
        "setting_key": "ripestat_tool_routing_consistency",
        "name": "BGP / IRR / RPKI Auditor",
        "category": "Security & RPKI",
        "description": "Cross-checks live BGP origins against IRR route objects and RPKI ROAs to detect hijacks & MOAS.",
        "endpoint_slug": "prefix-routing-consistency",
        "input_type": "prefix",
        "placeholder": "1.1.1.0/24",
    },
    {
        "id": "ris_lg",
        "setting_key": "ripestat_tool_ris_lg",
        "name": "Global RIPE RIS Looking Glass",
        "category": "Routing & BGP",
        "description": "Live BGP table view from RIPE RIS Remote Route Collectors worldwide (AS-Path, communities, origins).",
        "endpoint_slug": "looking-glass",
        "input_type": "prefix_or_ip",
        "placeholder": "1.1.1.0/24",
    },
    {
        "id": "routing_status",
        "setting_key": "ripestat_tool_routing_status",
        "name": "Routing Status & Visibility",
        "category": "Routing & BGP",
        "description": "Global IPv4/IPv6 RIS visibility percentage, announced address space, and per-RRC reachability.",
        "endpoint_slug": "routing-status",
        "input_type": "asn_or_prefix",
        "placeholder": "AS13335 or 1.1.1.0/24",
    },
    {
        "id": "bgp_updates",
        "setting_key": "ripestat_tool_bgp_updates",
        "name": "24h BGP Updates & Flaps",
        "category": "Routing & BGP",
        "description": "Live 24-hour BGP announcements, withdrawals, and route flap history observed by RIPE RIS.",
        "endpoint_slug": "bgp-updates",
        "input_type": "asn_or_prefix",
        "placeholder": "1.1.1.0/24 or AS13335",
    },
    {
        "id": "rpki_history",
        "setting_key": "ripestat_tool_rpki_history",
        "name": "RPKI ROA History & Prefix Meta",
        "category": "Security & RPKI",
        "description": "Historical RPKI ROA / VRP coverage timeline paired with prefix allocation and origin metadata.",
        "endpoint_slug": "rpki-history",
        "input_type": "asn_or_prefix",
        "placeholder": "AS13335 or 1.1.1.0/24",
    },
    {
        "id": "abuse_geoloc",
        "setting_key": "ripestat_tool_abuse_geoloc",
        "name": "Abuse Contact & Geolocation",
        "category": "Registry & Identity",
        "description": "Authoritative RIR abuse contacts, MaxMind/RIPEstat geolocation breakdown, and network prefix info.",
        "endpoint_slug": "abuse-contact-finder",
        "input_type": "any_net",
        "placeholder": "1.1.1.1 or AS13335",
    },
    {
        "id": "atlas_country",
        "setting_key": "ripestat_tool_atlas_country",
        "name": "RIPE Atlas & Country Stats",
        "category": "Measurement",
        "description": "Connected RIPE Atlas hardware probes/anchors in an ASN or country plus country-level routing statistics.",
        "endpoint_slug": "atlas-probes",
        "input_type": "asn_or_country",
        "placeholder": "AS13335 or TR / DE / NL",
    },
]

RIPESTAT_TOOL_BY_ID: dict[str, dict[str, Any]] = {t["id"]: t for t in RIPESTAT_TOOLS}
RIPESTAT_TOOL_KEYS: list[str] = [t["setting_key"] for t in RIPESTAT_TOOLS]

DEFAULT_RIPESTAT_SETTINGS: dict[str, Any] = {
    "ripestat_enabled": False,
    "ripestat_public_enabled": False,
    "ripestat_cache_ttl_sec": 300,
    "ripestat_tool_as_overview": False,
    "ripestat_tool_announced_prefixes": False,
    "ripestat_tool_asn_neighbours": False,
    "ripestat_tool_routing_consistency": False,
    "ripestat_tool_ris_lg": False,
    "ripestat_tool_routing_status": False,
    "ripestat_tool_bgp_updates": False,
    "ripestat_tool_rpki_history": False,
    "ripestat_tool_abuse_geoloc": False,
    "ripestat_tool_atlas_country": False,
}

# ---------------------------------------------------------------------------
# L1 In-Memory LRU Cache + Runtime Hit Statistics
# ---------------------------------------------------------------------------
# cache_key -> (fetched_at, expires_at, stale_until, payload_dict)
_L1_CACHE: OrderedDict[str, tuple[float, float, float, dict[str, Any]]] = OrderedDict()
_CACHE_STATS: dict[str, int] = {
    "l1_hits": 0,
    "l2_hits": 0,
    "stale_hits": 0,
    "misses": 0,
}
_INFLIGHT_LOCKS: dict[str, asyncio.Lock] = {}


def _get_key_lock(cache_key: str) -> asyncio.Lock:
    lock = _INFLIGHT_LOCKS.get(cache_key)
    if lock is None:
        if len(_INFLIGHT_LOCKS) > 2048:
            # Trim unlocked entries to keep memory bounded
            for k in list(_INFLIGHT_LOCKS.keys())[:512]:
                if not _INFLIGHT_LOCKS[k].locked():
                    _INFLIGHT_LOCKS.pop(k, None)
        lock = asyncio.Lock()
        _INFLIGHT_LOCKS[cache_key] = lock
    return lock


# ---------------------------------------------------------------------------
# Schema & Settings Seeding
# ---------------------------------------------------------------------------
def ensure_ripestat_schema() -> None:
    """Create the `api_cache` table and seed RIPEstat settings (ALL OFF) only if absent."""
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS api_cache (
                cache_key TEXT PRIMARY KEY,
                namespace TEXT,
                payload_json TEXT,
                fetched_at REAL,
                expires_at REAL,
                stale_until REAL
            );
            CREATE INDEX IF NOT EXISTS idx_api_cache_namespace ON api_cache(namespace);
            CREATE INDEX IF NOT EXISTS idx_api_cache_expires ON api_cache(expires_at);
            """
        )
        existing = get_settings_dict(conn)
        seeded = False
        for key, default_val in DEFAULT_RIPESTAT_SETTINGS.items():
            if key not in existing:
                set_setting(conn, key, default_val)
                seeded = True
        if seeded:
            conn.commit()
        else:
            conn.commit()
    finally:
        conn.close()


def _as_bool(val: Any, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        return val.strip().lower() in ("1", "true", "yes", "on")
    return default


def _as_ttl(val: Any, default: int = 300) -> int:
    try:
        ttl = int(val)
    except Exception:
        ttl = default
    return max(30, min(86400, ttl))


def _load_ripestat_settings() -> dict[str, Any]:
    conn = get_conn()
    try:
        raw = get_settings_dict(conn)
    finally:
        conn.close()

    out: dict[str, Any] = {
        "ripestat_enabled": _as_bool(raw.get("ripestat_enabled"), False),
        "ripestat_public_enabled": _as_bool(raw.get("ripestat_public_enabled"), False),
        "ripestat_cache_ttl_sec": _as_ttl(raw.get("ripestat_cache_ttl_sec"), 300),
    }
    for key in RIPESTAT_TOOL_KEYS:
        out[key] = _as_bool(raw.get(key), False)
    return out


def _build_config_payload(settings: dict[str, Any]) -> dict[str, Any]:
    master_enabled = bool(settings["ripestat_enabled"])
    tools_out: list[dict[str, Any]] = []
    enabled_tools: list[str] = []
    for meta in RIPESTAT_TOOLS:
        is_on = bool(settings.get(meta["setting_key"], False))
        tools_out.append(
            {
                "id": meta["id"],
                "setting_key": meta["setting_key"],
                "name": meta["name"],
                "category": meta["category"],
                "description": meta["description"],
                "endpoint_slug": meta["endpoint_slug"],
                "input_type": meta["input_type"],
                "placeholder": meta["placeholder"],
                "enabled": is_on,
            }
        )
        if master_enabled and is_on:
            enabled_tools.append(meta["id"])

    return {
        "enabled": master_enabled,
        "public_enabled": bool(settings["ripestat_public_enabled"]),
        "cache_ttl_sec": int(settings["ripestat_cache_ttl_sec"]),
        "tools": tools_out,
        "enabled_tools": enabled_tools,
    }


def _get_cache_stats() -> dict[str, Any]:
    now = time.time()
    conn = get_conn()
    try:
        row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN expires_at > ? THEN 1 ELSE 0 END) AS active,
                SUM(CASE WHEN expires_at <= ? AND stale_until > ? THEN 1 ELSE 0 END) AS stale
            FROM api_cache
            WHERE namespace = ?
            """,
            (now, now, now, RIPESTAT_NAMESPACE),
        ).fetchone()
    finally:
        conn.close()

    total_entries = int(row["total"] or 0) if row else 0
    active_entries = int(row["active"] or 0) if row else 0
    stale_entries = int(row["stale"] or 0) if row else 0

    hits = _CACHE_STATS["l1_hits"] + _CACHE_STATS["l2_hits"] + _CACHE_STATS["stale_hits"]
    misses = _CACHE_STATS["misses"]
    total_req = hits + misses
    hit_ratio = round((hits / total_req) * 100.0, 1) if total_req > 0 else 0.0

    return {
        "entries": total_entries,
        "active_entries": active_entries,
        "stale_entries": stale_entries,
        "l1_entries": len(_L1_CACHE),
        "l1_max_entries": L1_MAX_ENTRIES,
        "hits": hits,
        "l1_hits": _CACHE_STATS["l1_hits"],
        "l2_hits": _CACHE_STATS["l2_hits"],
        "stale_hits": _CACHE_STATS["stale_hits"],
        "misses": misses,
        "hit_ratio": hit_ratio,
    }


# ---------------------------------------------------------------------------
# 2-Tier Cache Operations (L1 LRU + L2 SQLite)
# ---------------------------------------------------------------------------
def _l1_get(cache_key: str) -> Optional[tuple[float, float, float, dict[str, Any]]]:
    entry = _L1_CACHE.get(cache_key)
    if entry is not None:
        _L1_CACHE.move_to_end(cache_key)
    return entry


def _l1_set(cache_key: str, fetched_at: float, expires_at: float, stale_until: float, payload: dict[str, Any]) -> None:
    _L1_CACHE[cache_key] = (fetched_at, expires_at, stale_until, payload)
    _L1_CACHE.move_to_end(cache_key)
    while len(_L1_CACHE) > L1_MAX_ENTRIES:
        _L1_CACHE.popitem(last=False)


def _l2_get(cache_key: str) -> Optional[tuple[float, float, float, dict[str, Any]]]:
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT payload_json, fetched_at, expires_at, stale_until FROM api_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return None
    try:
        payload = json.loads(row["payload_json"])
    except Exception:
        return None
    return (
        float(row["fetched_at"] or 0.0),
        float(row["expires_at"] or 0.0),
        float(row["stale_until"] or 0.0),
        payload,
    )


def _l2_set(cache_key: str, fetched_at: float, expires_at: float, stale_until: float, payload: dict[str, Any]) -> None:
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO api_cache (cache_key, namespace, payload_json, fetched_at, expires_at, stale_until)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                namespace = excluded.namespace,
                payload_json = excluded.payload_json,
                fetched_at = excluded.fetched_at,
                expires_at = excluded.expires_at,
                stale_until = excluded.stale_until
            """,
            (
                cache_key,
                RIPESTAT_NAMESPACE,
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                fetched_at,
                expires_at,
                stale_until,
            ),
        )
        conn.commit()
    finally:
        conn.close()


async def fetch_ripestat_endpoint(
    endpoint: str,
    params: dict[str, Any],
    ttl_sec: int,
    *,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """Fetch a RIPEstat Data API endpoint through L1 LRU -> L2 SQLite -> HTTPS with stale fallback.

    Returns dict: {"data": ..., "raw": ..., "cached": bool, "stale": bool, "fetched_at": float, "url": str, "error": Optional[str]}
    """
    clean_params = {k: str(v) for k, v in sorted(params.items()) if v is not None and str(v) != ""}
    query_str = urlencode(clean_params)
    cache_key = f"{RIPESTAT_NAMESPACE}:{endpoint}:{query_str}"
    url_params = {**clean_params, "sourceapp": RIPESTAT_SOURCEAPP}
    full_url = f"{RIPESTAT_BASE_URL}/{endpoint}/data.json?{urlencode(url_params)}"

    now = time.time()
    stale_candidate: Optional[tuple[float, dict[str, Any]]] = None

    if not force_refresh:
        l1 = _l1_get(cache_key)
        if l1 is not None:
            f_at, exp_at, st_until, payload = l1
            if exp_at > now:
                _CACHE_STATS["l1_hits"] += 1
                return {
                    "data": payload.get("data", {}) or {},
                    "raw": payload,
                    "cached": True,
                    "stale": False,
                    "fetched_at": f_at,
                    "url": full_url,
                    "error": None,
                }
            if st_until > now:
                stale_candidate = (f_at, payload)

        l2 = await asyncio.to_thread(_l2_get, cache_key)
        if l2 is not None:
            f_at, exp_at, st_until, payload = l2
            if exp_at > now:
                _l1_set(cache_key, f_at, exp_at, st_until, payload)
                _CACHE_STATS["l2_hits"] += 1
                return {
                    "data": payload.get("data", {}) or {},
                    "raw": payload,
                    "cached": True,
                    "stale": False,
                    "fetched_at": f_at,
                    "url": full_url,
                    "error": None,
                }
            if st_until > now and stale_candidate is None:
                stale_candidate = (f_at, payload)

    lock = _get_key_lock(cache_key)
    async with lock:
        # Re-check L1 after acquiring per-key lock (coalesces concurrent misses)
        now = time.time()
        if not force_refresh:
            l1 = _l1_get(cache_key)
            if l1 is not None and l1[1] > now:
                _CACHE_STATS["l1_hits"] += 1
                return {
                    "data": l1[3].get("data", {}) or {},
                    "raw": l1[3],
                    "cached": True,
                    "stale": False,
                    "fetched_at": l1[0],
                    "url": full_url,
                    "error": None,
                }

        _CACHE_STATS["misses"] += 1
        try:
            async with httpx.AsyncClient(
                timeout=12.0,
                headers={"User-Agent": RIPESTAT_USER_AGENT, "Accept": "application/json"},
                follow_redirects=True,
            ) as client:
                resp = await client.get(f"{RIPESTAT_BASE_URL}/{endpoint}/data.json", params=url_params)
                if resp.status_code != 200:
                    raise RuntimeError(f"RIPEstat '{endpoint}' returned HTTP {resp.status_code}")
                payload = resp.json()
                if not isinstance(payload, dict):
                    raise RuntimeError(f"RIPEstat '{endpoint}' returned non-JSON object")
                if payload.get("status") == "error":
                    msgs = payload.get("messages") or []
                    detail = "; ".join(str(m[1] if isinstance(m, list) and len(m) > 1 else m) for m in msgs[:3])
                    raise RuntimeError(detail or f"RIPEstat '{endpoint}' reported error status")

            fetched_at = time.time()
            expires_at = fetched_at + ttl_sec
            stale_until = fetched_at + max(ttl_sec, STALE_FALLBACK_MIN_SEC)
            _l1_set(cache_key, fetched_at, expires_at, stale_until, payload)
            await asyncio.to_thread(_l2_set, cache_key, fetched_at, expires_at, stale_until, payload)
            return {
                "data": payload.get("data", {}) or {},
                "raw": payload,
                "cached": False,
                "stale": False,
                "fetched_at": fetched_at,
                "url": full_url,
                "error": None,
            }
        except Exception as exc:
            if stale_candidate is not None:
                f_at, payload = stale_candidate
                _CACHE_STATS["stale_hits"] += 1
                return {
                    "data": payload.get("data", {}) or {},
                    "raw": payload,
                    "cached": True,
                    "stale": True,
                    "fetched_at": f_at,
                    "url": full_url,
                    "error": str(exc)[:220],
                }
            raise HTTPException(
                status_code=502,
                detail=f"RIPEstat upstream request failed for '{endpoint}': {str(exc)[:200]}",
            )


# ---------------------------------------------------------------------------
# Input Validation & Classification
# ---------------------------------------------------------------------------
def _parse_resource(raw: str) -> dict[str, Any]:
    val = (raw or "").strip()
    if not val or len(val) > 128:
        raise HTTPException(400, "Resource parameter is required (e.g. AS13335, 1.1.1.0/24, 1.1.1.1, or TR).")

    # 1. ASN (AS12345 or 12345)
    m_asn = _ASN_RE.match(val)
    if m_asn:
        num = int(m_asn.group(1))
        if num < 1 or num > 4294967295:
            raise HTTPException(400, "ASN must be between 1 and 4294967295.")
        return {"kind": "asn", "canonical": f"AS{num}", "asn_num": num, "ip_version": None}

    # 2. ISO-2 Country code (TR, DE, NL, ...)
    if _COUNTRY_RE.match(val):
        cc = val.upper()
        return {"kind": "country", "canonical": cc, "country": cc, "ip_version": None}

    # 3. IPv4 / IPv6 address or CIDR prefix
    if "/" in val:
        try:
            net = ipaddress.ip_network(val, strict=False)
        except ValueError as exc:
            raise HTTPException(400, f"Invalid CIDR prefix '{val}': {exc}")
        return {
            "kind": "prefix",
            "canonical": str(net),
            "network": net,
            "ip_version": net.version,
        }

    try:
        ip = ipaddress.ip_address(val)
        return {
            "kind": "ip",
            "canonical": str(ip),
            "ip": ip,
            "ip_version": ip.version,
        }
    except ValueError:
        pass

    raise HTTPException(
        400,
        f"Unsupported resource '{val}'. Use an ASN (AS13335), IPv4/IPv6 CIDR (1.1.1.0/24), IP address (1.1.1.1), or ISO-2 country code (TR).",
    )


def _iso_utc(ts: float) -> str:
    return datetime.datetime.fromtimestamp(ts, tz=datetime.timezone.utc).isoformat()


def _fmt_int(val: Any) -> str:
    try:
        return f"{int(val):,}"
    except Exception:
        return str(val)


def _fmt_pct(num: float, den: float) -> str:
    if not den or den <= 0:
        return "0.0%"
    return f"{round((num / den) * 100.0, 1)}%"


def _extract_rir(text: str) -> str:
    upper = (text or "").upper()
    for rir in ("RIPE NCC", "ARIN", "APNIC", "LACNIC", "AFRINIC", "IANA"):
        if rir in upper:
            return rir
    if "RIPE" in upper:
        return "RIPE NCC"
    return text.strip() or "Unknown"


def _pack_result(
    tool_id: str,
    resource: str,
    responses: list[dict[str, Any]],
    source_url: str,
    summary: list[dict[str, Any]],
    columns: list[dict[str, str]],
    rows: list[dict[str, Any]],
    alerts: list[dict[str, str]],
    raw: Any,
) -> dict[str, Any]:
    meta = RIPESTAT_TOOL_BY_ID[tool_id]
    all_cached = bool(responses) and all(r.get("cached") for r in responses)
    any_stale = any(r.get("stale") for r in responses)
    latest_ts = max((float(r.get("fetched_at") or time.time()) for r in responses), default=time.time())

    final_alerts = list(alerts)
    if any_stale:
        err_note = next((r.get("error") for r in responses if r.get("stale") and r.get("error")), "upstream timeout")
        final_alerts.insert(
            0,
            {
                "level": "warning",
                "message": f"Serving stale cached RIPEstat snapshot because upstream was temporarily unreachable ({err_note}).",
            },
        )

    return {
        "ok": True,
        "tool_id": tool_id,
        "tool_name": meta["name"],
        "category": meta["category"],
        "resource": resource,
        "cached": all_cached,
        "stale": any_stale,
        "fetched_at": _iso_utc(latest_ts),
        "source_url": source_url,
        "summary": summary[:6],
        "columns": columns,
        "rows": rows[:MAX_TABLE_ROWS],
        "total_rows": len(rows),
        "alerts": final_alerts,
        "raw": raw,
    }


# ---------------------------------------------------------------------------
# Tool Execution Handlers (10 Normalized Tools)
# ---------------------------------------------------------------------------
async def _run_as_overview(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] != "asn":
        raise HTTPException(400, "AS Overview requires an ASN resource (e.g. AS13335 or 13335).")

    res = parsed["canonical"]
    r = await fetch_ripestat_endpoint("as-overview", {"resource": res}, ttl, force_refresh=force_refresh)
    data = r["data"]

    holder = str(data.get("holder") or "Unknown")
    announced = bool(data.get("announced"))
    block = data.get("block") or {}
    block_res = str(block.get("resource") or "—")
    block_desc = str(block.get("desc") or "")
    block_name = str(block.get("name") or "—")
    rir = _extract_rir(block_desc or block_name)
    as_type = str(data.get("type") or "as").upper()

    summary = [
        {"label": "ASN", "value": res, "tone": "info"},
        {"label": "Holder", "value": holder[:64], "tone": "neutral"},
        {"label": "Announced in BGP", "value": "Yes (Active)" if announced else "No (Unannounced)", "tone": "good" if announced else "warn"},
        {"label": "RIR Authority", "value": rir, "tone": "neutral"},
        {"label": "Allocation Block", "value": block_res, "tone": "neutral"},
    ]

    columns = [
        {"key": "field", "label": "Attribute"},
        {"key": "value", "label": "Value"},
    ]
    rows = [
        {"field": "Autonomous System", "value": res},
        {"field": "Holder / Organization", "value": holder},
        {"field": "Resource Type", "value": as_type},
        {"field": "Global BGP Announced", "value": "Yes" if announced else "No"},
        {"field": "RIR / Authority", "value": rir},
        {"field": "Allocation Block", "value": block_res},
        {"field": "Block Description", "value": block_desc or "—"},
        {"field": "Registry Name", "value": block_name},
        {"field": "Query Window Start", "value": str(data.get("query_starttime") or "—")},
        {"field": "Query Window End", "value": str(data.get("query_endtime") or "—")},
    ]

    alerts: list[dict[str, str]] = []
    if not announced:
        alerts.append({"level": "warning", "message": f"{res} is not currently announced in the global RIPE RIS routing table."})
    else:
        alerts.append({"level": "ok", "message": f"{res} ({holder}) is actively announced in global BGP under {rir}."})

    return _pack_result(
        "as_overview",
        res,
        [r],
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        data,
    )


async def _run_announced_prefixes(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] != "asn":
        raise HTTPException(400, "Announced Prefixes requires an ASN resource (e.g. AS13335).")

    res = parsed["canonical"]
    r = await fetch_ripestat_endpoint("announced-prefixes", {"resource": res}, ttl, force_refresh=force_refresh)
    data = r["data"]
    prefixes_raw = data.get("prefixes") or []

    v4_count = 0
    v6_count = 0
    v4_ips = 0
    rows: list[dict[str, Any]] = []

    for item in prefixes_raw:
        pfx = str(item.get("prefix") or "")
        if not pfx:
            continue
        family = "IPv6" if ":" in pfx else "IPv4"
        prefix_len = ""
        size_label = "—"
        try:
            net = ipaddress.ip_network(pfx, strict=False)
            prefix_len = f"/{net.prefixlen}"
            if net.version == 4:
                v4_count += 1
                v4_ips += net.num_addresses
                size_label = f"{net.num_addresses:,} IPs"
            else:
                v6_count += 1
                if net.prefixlen <= 48:
                    size_label = f"{2 ** (48 - net.prefixlen):,} /48s"
                else:
                    size_label = f"/{net.prefixlen}"
        except ValueError:
            if family == "IPv4":
                v4_count += 1
            else:
                v6_count += 1

        timelines = item.get("timelines") or []
        first_start = str(timelines[0].get("starttime") or "—") if timelines else "—"
        last_end = str(timelines[-1].get("endtime") or "—") if timelines else "—"
        rows.append(
            {
                "prefix": pfx,
                "family": family,
                "mask": prefix_len,
                "space": size_label,
                "first_seen": first_start,
                "last_seen": last_end,
            }
        )

    rows.sort(key=lambda x: (0 if x["family"] == "IPv4" else 1, x["prefix"]))
    total = v4_count + v6_count

    summary = [
        {"label": "Total Prefixes", "value": _fmt_int(total), "tone": "info"},
        {"label": "IPv4 Prefixes", "value": _fmt_int(v4_count), "tone": "good" if v4_count > 0 else "neutral"},
        {"label": "IPv6 Prefixes", "value": _fmt_int(v6_count), "tone": "good" if v6_count > 0 else "warn"},
        {"label": "Announced IPv4 IPs", "value": _fmt_int(v4_ips), "tone": "neutral"},
        {"label": "IPv6 Readiness", "value": "Dual-Stack" if (v4_count > 0 and v6_count > 0) else ("IPv6 Only" if v6_count > 0 else "IPv4 Only"), "tone": "good" if v6_count > 0 else "warn"},
    ]

    columns = [
        {"key": "prefix", "label": "Prefix"},
        {"key": "family", "label": "Family"},
        {"key": "mask", "label": "Mask"},
        {"key": "space", "label": "Address Space"},
        {"key": "first_seen", "label": "Timeline Start"},
        {"key": "last_seen", "label": "Timeline End"},
    ]

    alerts: list[dict[str, str]] = []
    if total == 0:
        alerts.append({"level": "warning", "message": f"No prefixes are currently announced by {res} in RIPE RIS."})
    elif v6_count == 0:
        alerts.append({"level": "info", "message": f"{res} announces {v4_count} IPv4 prefix(es) and 0 IPv6 prefixes."})
    if total > MAX_TABLE_ROWS:
        alerts.append({"level": "info", "message": f"Showing first {MAX_TABLE_ROWS:,} of {total:,} announced prefixes."})

    return _pack_result(
        "announced_prefixes",
        res,
        [r],
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"resource": res, "total_prefixes": total, "v4_count": v4_count, "v6_count": v6_count, "prefixes_sample": prefixes_raw[:50]},
    )


async def _run_asn_neighbours(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] != "asn":
        raise HTTPException(400, "AS Neighbours requires an ASN resource (e.g. AS13335).")

    res = parsed["canonical"]
    r = await fetch_ripestat_endpoint("asn-neighbours", {"resource": res}, ttl, force_refresh=force_refresh)
    data = r["data"]

    counts = data.get("neighbour_counts") or {}
    left_c = int(counts.get("left") or 0)
    right_c = int(counts.get("right") or 0)
    uncertain_c = int(counts.get("uncertain") or 0)
    unique_c = int(counts.get("unique") or (left_c + right_c + uncertain_c))

    type_labels = {
        "left": "Upstream (Left)",
        "right": "Downstream (Right)",
        "uncertain": "Peer / Lateral",
    }

    neighbours = data.get("neighbours") or []
    rows: list[dict[str, Any]] = []
    for nb in neighbours:
        nb_asn = nb.get("asn")
        if nb_asn is None:
            continue
        nb_type = str(nb.get("type") or "uncertain").lower()
        rows.append(
            {
                "asn": f"AS{nb_asn}",
                "relationship": type_labels.get(nb_type, nb_type.title()),
                "power": int(nb.get("power") or 0),
                "v4_peers": int(nb.get("v4_peers") or 0),
                "v6_peers": int(nb.get("v6_peers") or 0),
            }
        )
    rows.sort(key=lambda x: (-x["power"], x["asn"]))

    summary = [
        {"label": "Unique Neighbours", "value": _fmt_int(unique_c), "tone": "info"},
        {"label": "Upstreams (Left)", "value": _fmt_int(left_c), "tone": "good" if left_c >= 2 else "warn"},
        {"label": "Downstreams (Right)", "value": _fmt_int(right_c), "tone": "neutral"},
        {"label": "Peers / Lateral", "value": _fmt_int(uncertain_c), "tone": "neutral"},
        {"label": "Transit Redundancy", "value": "Multi-homed" if left_c >= 2 else ("Single-homed" if left_c == 1 else "Transit-free / None"), "tone": "good" if left_c >= 2 else "warn"},
    ]

    columns = [
        {"key": "asn", "label": "Neighbour ASN"},
        {"key": "relationship", "label": "Relationship"},
        {"key": "power", "label": "RIS Observation Power"},
        {"key": "v4_peers", "label": "IPv4 RIS Peers"},
        {"key": "v6_peers", "label": "IPv6 RIS Peers"},
    ]

    alerts: list[dict[str, str]] = []
    if left_c == 1 and right_c == 0 and uncertain_c == 0:
        alerts.append({"level": "warning", "message": f"{res} appears single-homed (only 1 upstream observed by RIPE RIS)."})
    elif unique_c == 0:
        alerts.append({"level": "warning", "message": f"No BGP adjacencies observed for {res} in RIPE RIS."})

    return _pack_result(
        "asn_neighbours",
        res,
        [r],
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        data,
    )


async def _run_routing_consistency(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("prefix", "ip"):
        raise HTTPException(400, "BGP / IRR / RPKI Auditor requires a CIDR prefix or IP address (e.g. 1.1.1.0/24 or 1.1.1.1).")

    responses: list[dict[str, Any]] = []
    target_prefix = parsed["canonical"]

    # If user supplied a bare IP address, resolve its announced prefix via network-info first
    if parsed["kind"] == "ip":
        ni = await fetch_ripestat_endpoint("network-info", {"resource": target_prefix}, ttl, force_refresh=force_refresh)
        responses.append(ni)
        resolved_pfx = str((ni["data"] or {}).get("prefix") or "").strip()
        if resolved_pfx:
            target_prefix = resolved_pfx
        else:
            mask = "/32" if parsed["ip_version"] == 4 else "/128"
            target_prefix = f"{target_prefix}{mask}"

    rc = await fetch_ripestat_endpoint(
        "prefix-routing-consistency",
        {"resource": target_prefix},
        ttl,
        force_refresh=force_refresh,
    )
    responses.append(rc)
    data = rc["data"]

    routes = data.get("routes") or []
    authority = str(data.get("authority") or "Unknown").upper()
    in_bgp_any = bool(data.get("in_bgp"))
    in_whois_any = bool(data.get("in_whois"))

    # Collect unique (origin, prefix) pairs to validate via RPKI in parallel (capped to 8)
    unique_origins: list[tuple[str, str]] = []
    seen_pairs: set[tuple[str, str]] = set()
    for rt in routes:
        origin = str(rt.get("origin") or "").strip()
        pfx = str(rt.get("prefix") or target_prefix).strip()
        if origin and (origin, pfx) not in seen_pairs:
            seen_pairs.add((origin, pfx))
            unique_origins.append((origin, pfx))

    rpki_map: dict[tuple[str, str], dict[str, Any]] = {}
    if unique_origins:
        tasks = [
            fetch_ripestat_endpoint(
                "rpki-validation",
                {"resource": origin, "prefix": pfx},
                ttl,
                force_refresh=force_refresh,
            )
            for origin, pfx in unique_origins[:8]
        ]
        rpki_results = await asyncio.gather(*tasks, return_exceptions=True)
        for pair, res_obj in zip(unique_origins[:8], rpki_results):
            if isinstance(res_obj, dict):
                responses.append(res_obj)
                rpki_map[pair] = res_obj.get("data") or {}
            else:
                rpki_map[pair] = {"status": "unknown", "validating_roas": []}

    rows: list[dict[str, Any]] = []
    bgp_origins: set[str] = set()
    rpki_invalid_origins: list[str] = []
    rpki_valid_count = 0
    rpki_unknown_count = 0
    bgp_missing_irr: list[str] = []
    irr_missing_bgp: list[str] = []

    for rt in routes:
        origin = str(rt.get("origin") or "")
        pfx = str(rt.get("prefix") or target_prefix)
        in_bgp = bool(rt.get("in_bgp"))
        in_whois = bool(rt.get("in_whois"))
        irr_sources = ", ".join(rt.get("irr_sources") or []) or "—"

        rpki_info = rpki_map.get((origin, pfx)) or {}
        rpki_status = str(rpki_info.get("status") or "unknown").lower()
        roas = rpki_info.get("validating_roas") or []
        roa_summary = ", ".join(
            f"AS{x.get('origin')} {x.get('prefix')} (max /{x.get('max_length')})"
            for x in roas[:3]
        ) or "None"

        if in_bgp:
            bgp_origins.add(origin)
            if not in_whois:
                bgp_missing_irr.append(f"AS{origin}")
        elif in_whois:
            irr_missing_bgp.append(f"AS{origin}")

        if rpki_status.startswith("invalid"):
            rpki_invalid_origins.append(f"AS{origin} ({rpki_status})")
        elif rpki_status == "valid":
            rpki_valid_count += 1
        else:
            rpki_unknown_count += 1

        if in_bgp and in_whois and rpki_status == "valid":
            verdict = "CLEAN"
        elif rpki_status.startswith("invalid"):
            verdict = "RPKI INVALID"
        elif in_bgp and not in_whois:
            verdict = "IRR MISMATCH"
        elif not in_bgp and in_whois:
            verdict = "STALE IRR"
        else:
            verdict = "RPKI UNKNOWN"

        rows.append(
            {
                "prefix": pfx,
                "origin": f"AS{origin}" if origin else "—",
                "in_bgp": "Yes" if in_bgp else "No",
                "in_whois": "Yes" if in_whois else "No",
                "irr_sources": irr_sources,
                "rpki_status": rpki_status.upper(),
                "roas": roa_summary,
                "verdict": verdict,
            }
        )

    alerts: list[dict[str, str]] = []
    if rpki_invalid_origins:
        alerts.append(
            {
                "level": "critical",
                "message": f"RPKI INVALID detected for {', '.join(rpki_invalid_origins)} — potential BGP hijack or ROA max-length misconfiguration!",
            }
        )
    if len(bgp_origins) > 1:
        alerts.append(
            {
                "level": "warning",
                "message": f"Multiple Origin AS (MOAS) observed in global BGP: {', '.join(f'AS{a}' for a in sorted(bgp_origins))}.",
            }
        )
    if bgp_missing_irr:
        alerts.append(
            {
                "level": "warning",
                "message": f"IRR mismatch: {', '.join(bgp_missing_irr)} announced in BGP with no matching IRR route/route6 object.",
            }
        )
    if irr_missing_bgp:
        alerts.append(
            {
                "level": "info",
                "message": f"Unused/stale IRR route object(s) not currently announced in BGP: {', '.join(irr_missing_bgp)}.",
            }
        )
    if not alerts and in_bgp_any and rpki_valid_count > 0:
        alerts.append({"level": "ok", "message": f"Prefix {target_prefix} is fully consistent across BGP, IRR, and RPKI ROA."})
    elif not routes:
        alerts.append({"level": "warning", "message": f"No BGP routes or IRR route objects found for {target_prefix}."})

    overall_tone = "bad" if rpki_invalid_origins else ("warn" if (len(bgp_origins) > 1 or bgp_missing_irr or not in_bgp_any) else "good")
    overall_label = "HIJACK / INVALID" if rpki_invalid_origins else ("WARN" if overall_tone == "warn" else "CONSISTENT")

    summary = [
        {"label": "Audit Verdict", "value": overall_label, "tone": overall_tone},
        {"label": "Prefix", "value": target_prefix, "tone": "info"},
        {"label": "In Global BGP", "value": "Yes" if in_bgp_any else "No", "tone": "good" if in_bgp_any else "warn"},
        {"label": "In IRR / Whois", "value": "Yes" if in_whois_any else "No", "tone": "good" if in_whois_any else "warn"},
        {"label": "BGP Origin ASNs", "value": str(len(bgp_origins)), "tone": "warn" if len(bgp_origins) > 1 else "neutral"},
        {"label": "Authority RIR", "value": authority, "tone": "neutral"},
    ]

    columns = [
        {"key": "prefix", "label": "Prefix"},
        {"key": "origin", "label": "Origin ASN"},
        {"key": "in_bgp", "label": "In BGP"},
        {"key": "in_whois", "label": "In IRR"},
        {"key": "irr_sources", "label": "IRR Sources"},
        {"key": "rpki_status", "label": "RPKI Status"},
        {"key": "roas", "label": "Validating ROAs"},
        {"key": "verdict", "label": "Verdict"},
    ]

    return _pack_result(
        "routing_consistency",
        target_prefix,
        responses,
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{target_prefix}",
        summary,
        columns,
        rows,
        alerts,
        {"routing_consistency": data, "rpki_validations": {f"AS{k[0]}@{k[1]}": v for k, v in rpki_map.items()}},
    )


async def _run_ris_lg(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("prefix", "ip"):
        raise HTTPException(400, "Global RIPE RIS Looking Glass requires a CIDR prefix or IP address (e.g. 1.1.1.0/24 or 1.1.1.1).")

    res = parsed["canonical"]
    r = await fetch_ripestat_endpoint("looking-glass", {"resource": res}, ttl, force_refresh=force_refresh)
    data = r["data"]
    rrcs = data.get("rrcs") or []

    rows: list[dict[str, Any]] = []
    origins: set[str] = set()
    observed_prefixes: Counter[str] = Counter()
    path_lengths: list[int] = []
    total_peers = 0

    for rrc_obj in rrcs:
        rrc_name = str(rrc_obj.get("rrc") or "")
        location = str(rrc_obj.get("location") or "")
        peers = rrc_obj.get("peers") or []
        for peer in peers:
            total_peers += 1
            as_path = str(peer.get("as_path") or "").strip()
            origin_asn = str(peer.get("asn_origin") or "").strip()
            pfx = str(peer.get("prefix") or res)
            if origin_asn:
                origins.add(origin_asn)
            if pfx:
                observed_prefixes[pfx] += 1
            hops = [h for h in as_path.split() if h]
            if hops:
                path_lengths.append(len(hops))
            comm = peer.get("community")
            comm_str = " ".join(comm[:4]) if isinstance(comm, list) else str(comm or "")
            rows.append(
                {
                    "rrc": rrc_name,
                    "location": location,
                    "peer": str(peer.get("peer") or ""),
                    "prefix": pfx,
                    "origin": f"AS{origin_asn}" if origin_asn else "—",
                    "as_path": as_path,
                    "path_len": len(hops),
                    "community": comm_str[:80] or "—",
                    "last_updated": str(peer.get("last_updated") or ""),
                }
            )

    avg_path = f"{round(sum(path_lengths) / len(path_lengths), 2)}" if path_lengths else "—"
    min_path = str(min(path_lengths)) if path_lengths else "—"
    top_pfx = observed_prefixes.most_common(1)[0][0] if observed_prefixes else res

    summary = [
        {"label": "RRCs Seeing Prefix", "value": _fmt_int(len(rrcs)), "tone": "good" if len(rrcs) >= 10 else "warn"},
        {"label": "Total RIS Peers", "value": _fmt_int(total_peers), "tone": "info"},
        {"label": "Observed Prefix", "value": top_pfx, "tone": "neutral"},
        {"label": "Unique Origin ASNs", "value": _fmt_int(len(origins)), "tone": "warn" if len(origins) > 1 else "good"},
        {"label": "Avg / Min AS-Path", "value": f"{avg_path} / {min_path}", "tone": "neutral"},
    ]

    columns = [
        {"key": "rrc", "label": "RRC"},
        {"key": "location", "label": "Collector Location"},
        {"key": "peer", "label": "RIS Peer IP"},
        {"key": "prefix", "label": "Matched Prefix"},
        {"key": "origin", "label": "Origin"},
        {"key": "as_path", "label": "AS Path"},
        {"key": "community", "label": "Communities"},
        {"key": "last_updated", "label": "Last Updated"},
    ]

    alerts: list[dict[str, str]] = []
    if total_peers == 0:
        alerts.append({"level": "warning", "message": f"Prefix/IP {res} is not visible in any RIPE RIS collector table."})
    if len(origins) > 1:
        alerts.append({"level": "warning", "message": f"MOAS observed across RIPE RIS collectors: {', '.join(f'AS{o}' for o in sorted(origins))}."})
    if total_peers > MAX_TABLE_ROWS:
        alerts.append({"level": "info", "message": f"Showing {MAX_TABLE_ROWS:,} of {total_peers:,} RIS peer entries."})

    return _pack_result(
        "ris_lg",
        res,
        [r],
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"rrc_count": len(rrcs), "total_peers": total_peers, "origins": sorted(origins), "query_time": data.get("query_time")},
    )


async def _run_routing_status(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("asn", "prefix", "ip"):
        raise HTTPException(400, "Routing Status & Visibility requires an ASN, CIDR prefix, or IP address.")

    res = parsed["canonical"]
    rs_task = fetch_ripestat_endpoint("routing-status", {"resource": res}, ttl, force_refresh=force_refresh)
    vis_task = fetch_ripestat_endpoint("visibility", {"resource": res}, ttl, force_refresh=force_refresh)
    rs_res, vis_res = await asyncio.gather(rs_task, vis_task, return_exceptions=True)

    if isinstance(rs_res, Exception) and isinstance(vis_res, Exception):
        raise rs_res

    responses: list[dict[str, Any]] = []
    rs_data: dict[str, Any] = {}
    vis_data: dict[str, Any] = {}
    if isinstance(rs_res, dict):
        responses.append(rs_res)
        rs_data = rs_res["data"]
    if isinstance(vis_res, dict):
        responses.append(vis_res)
        vis_data = vis_res["data"]

    vis_summary = rs_data.get("visibility") or {}
    v4_vis = vis_summary.get("v4") or {}
    v6_vis = vis_summary.get("v6") or {}
    v4_seeing = int(v4_vis.get("ris_peers_seeing") or 0)
    v4_total = int(v4_vis.get("total_ris_peers") or 0)
    v6_seeing = int(v6_vis.get("ris_peers_seeing") or 0)
    v6_total = int(v6_vis.get("total_ris_peers") or 0)
    v4_pct_num = (v4_seeing / v4_total * 100.0) if v4_total else 0.0
    v6_pct_num = (v6_seeing / v6_total * 100.0) if v6_total else 0.0

    space = rs_data.get("announced_space") or {}
    v4_space = space.get("v4") or {}
    v6_space = space.get("v6") or {}
    first_seen = (rs_data.get("first_seen") or {}).get("time") or "—"
    obs_nb = rs_data.get("observed_neighbours")

    rows: list[dict[str, Any]] = []
    for entry in (vis_data.get("visibilities") or []):
        probe = entry.get("probe") or {}
        rrc_name = str(probe.get("name") or "")
        city = str(probe.get("city") or "")
        country = str(probe.get("country") or "")
        loc = f"{city}, {country}".strip(", ") or "—"

        v4_peers_list = entry.get("ipv4_full_table_peers_seeing")
        v6_peers_list = entry.get("ipv6_full_table_peers_seeing")
        p_v4_seeing = len(v4_peers_list) if isinstance(v4_peers_list, list) else int(v4_peers_list or 0)
        p_v6_seeing = len(v6_peers_list) if isinstance(v6_peers_list, list) else int(v6_peers_list or 0)
        p_v4_total = int(entry.get("ipv4_full_table_peer_count") or probe.get("ipv4_peer_count") or 0)
        p_v6_total = int(entry.get("ipv6_full_table_peer_count") or probe.get("ipv6_peer_count") or 0)

        rows.append(
            {
                "rrc": rrc_name,
                "location": loc,
                "v4_peers": f"{p_v4_seeing} / {p_v4_total}",
                "v4_pct": _fmt_pct(p_v4_seeing, p_v4_total) if p_v4_total else "—",
                "v6_peers": f"{p_v6_seeing} / {p_v6_total}",
                "v6_pct": _fmt_pct(p_v6_seeing, p_v6_total) if p_v6_total else "—",
            }
        )
    rows.sort(key=lambda x: x["rrc"])

    summary = [
        {
            "label": "IPv4 Global Visibility",
            "value": f"{_fmt_pct(v4_seeing, v4_total)} ({v4_seeing}/{v4_total})" if v4_total else "N/A",
            "tone": "good" if v4_pct_num >= 90 else ("warn" if v4_pct_num > 0 else "neutral"),
        },
        {
            "label": "IPv6 Global Visibility",
            "value": f"{_fmt_pct(v6_seeing, v6_total)} ({v6_seeing}/{v6_total})" if v6_total else "N/A",
            "tone": "good" if v6_pct_num >= 90 else ("warn" if v6_pct_num > 0 else "neutral"),
        },
        {"label": "Announced v4 Prefixes", "value": _fmt_int(v4_space.get("prefixes") or 0), "tone": "info"},
        {"label": "Announced v6 Prefixes", "value": _fmt_int(v6_space.get("prefixes") or 0), "tone": "info"},
        {"label": "Observed Neighbours", "value": _fmt_int(obs_nb) if obs_nb is not None else "—", "tone": "neutral"},
        {"label": "First Seen in RIS", "value": str(first_seen)[:19], "tone": "neutral"},
    ]

    columns = [
        {"key": "rrc", "label": "RIS Collector"},
        {"key": "location", "label": "Location"},
        {"key": "v4_peers", "label": "IPv4 Full-Table Peers"},
        {"key": "v4_pct", "label": "IPv4 Visibility"},
        {"key": "v6_peers", "label": "IPv6 Full-Table Peers"},
        {"key": "v6_pct", "label": "IPv6 Visibility"},
    ]

    alerts: list[dict[str, str]] = []
    if v4_total and 0 < v4_pct_num < 80:
        alerts.append({"level": "warning", "message": f"Partial IPv4 global visibility ({round(v4_pct_num, 1)}%) — possible filtering, de-peering, or route leak."})
    if v6_total and 0 < v6_pct_num < 80:
        alerts.append({"level": "warning", "message": f"Partial IPv6 global visibility ({round(v6_pct_num, 1)}%) — verify IPv6 upstream transit."})
    if (v4_seeing == 0 and v6_seeing == 0):
        alerts.append({"level": "warning", "message": f"Resource {res} is not currently visible by any RIPE RIS peer."})

    return _pack_result(
        "routing_status",
        res,
        responses,
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"routing_status": rs_data, "visibility_rrc_count": len(rows)},
    )


async def _run_bgp_updates(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("asn", "prefix", "ip"):
        raise HTTPException(400, "24h BGP Updates requires an ASN, CIDR prefix, or IP address.")

    res = parsed["canonical"]
    # Round starttime to 5-minute boundary so 2-tier cache hits cleanly across requests!
    now_ts = int(time.time())
    start_ts = ((now_ts - 86400) // 300) * 300
    start_iso = datetime.datetime.fromtimestamp(start_ts, tz=datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")

    r = await fetch_ripestat_endpoint(
        "bgp-updates",
        {"resource": res, "starttime": start_iso},
        ttl,
        force_refresh=force_refresh,
    )
    data = r["data"]
    updates = data.get("updates") or []

    announcements = 0
    withdrawals = 0
    prefixes_seen: set[str] = set()
    sources_seen: set[str] = set()
    rows: list[dict[str, Any]] = []

    for upd in reversed(updates):
        utype = str(upd.get("type") or "").upper()
        attrs = upd.get("attrs") or {}
        pfx = str(attrs.get("target_prefix") or res)
        src = str(attrs.get("source_id") or "")
        path_raw = attrs.get("path") or []
        path_str = " ".join(str(x) for x in path_raw) if isinstance(path_raw, list) else str(path_raw)

        if utype == "A":
            announcements += 1
            type_label = "Announce"
        elif utype == "W":
            withdrawals += 1
            type_label = "Withdraw"
        else:
            type_label = utype or "Update"

        if pfx:
            prefixes_seen.add(pfx)
        if src:
            sources_seen.add(src)

        if len(rows) < MAX_TABLE_ROWS:
            rows.append(
                {
                    "timestamp": str(upd.get("timestamp") or ""),
                    "type": type_label,
                    "prefix": pfx,
                    "source_id": src,
                    "as_path": path_str or "—",
                }
            )

    total_updates = int(data.get("nr_updates") or len(updates))
    flap_tone = "bad" if withdrawals >= 200 else ("warn" if withdrawals >= 40 else "good")

    summary = [
        {"label": "Total 24h Updates", "value": _fmt_int(total_updates), "tone": "info"},
        {"label": "Announcements (A)", "value": _fmt_int(announcements), "tone": "neutral"},
        {"label": "Withdrawals (W)", "value": _fmt_int(withdrawals), "tone": flap_tone},
        {"label": "Affected Prefixes", "value": _fmt_int(len(prefixes_seen)), "tone": "neutral"},
        {"label": "RIS Collectors", "value": _fmt_int(len(sources_seen)), "tone": "neutral"},
    ]

    columns = [
        {"key": "timestamp", "label": "UTC Timestamp"},
        {"key": "type", "label": "Event"},
        {"key": "prefix", "label": "Target Prefix"},
        {"key": "source_id", "label": "RIS Collector Peer"},
        {"key": "as_path", "label": "AS Path"},
    ]

    alerts: list[dict[str, str]] = []
    if withdrawals >= 200:
        alerts.append({"level": "critical", "message": f"High BGP churn detected: {withdrawals:,} withdrawals in the last 24h (possible route flapping or upstream session instability)."})
    elif withdrawals >= 40:
        alerts.append({"level": "warning", "message": f"Elevated BGP withdrawal activity ({withdrawals:,} withdrawals in 24h)."})
    elif total_updates == 0:
        alerts.append({"level": "ok", "message": f"Zero BGP updates observed for {res} in the last 24 hours (very stable)."})

    return _pack_result(
        "bgp_updates",
        res,
        [r],
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {
            "nr_updates": total_updates,
            "announcements": announcements,
            "withdrawals": withdrawals,
            "query_starttime": data.get("query_starttime"),
            "query_endtime": data.get("query_endtime"),
            "updates_sample": updates[-25:],
        },
    )


async def _run_rpki_history(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("asn", "prefix", "ip"):
        raise HTTPException(400, "RPKI ROA History requires an ASN, CIDR prefix, or IP address.")

    res = parsed["canonical"]
    tasks: list[Any] = [
        fetch_ripestat_endpoint("rpki-history", {"resource": res}, ttl, force_refresh=force_refresh)
    ]
    meta_endpoint = "prefix-overview" if parsed["kind"] in ("prefix", "ip") else "as-overview"
    tasks.append(fetch_ripestat_endpoint(meta_endpoint, {"resource": res}, ttl, force_refresh=force_refresh))

    results = await asyncio.gather(*tasks, return_exceptions=True)
    if isinstance(results[0], Exception) and isinstance(results[1], Exception):
        raise results[0]

    responses: list[dict[str, Any]] = []
    hist_data: dict[str, Any] = {}
    meta_data: dict[str, Any] = {}
    if isinstance(results[0], dict):
        responses.append(results[0])
        hist_data = results[0]["data"]
    if isinstance(results[1], dict):
        responses.append(results[1])
        meta_data = results[1]["data"]

    timeseries = hist_data.get("timeseries") or []
    rows: list[dict[str, Any]] = []
    for pt in reversed(timeseries):
        ts_val = str(pt.get("time") or pt.get("date") or "")
        vrp = pt.get("vrp") if isinstance(pt.get("vrp"), dict) else {}
        delegated = pt.get("delegated") if isinstance(pt.get("delegated"), dict) else {}

        vrp_count = vrp.get("count", pt.get("count", 0))
        vrp_prefixes = (vrp.get("prefixes") or {}).get("count") if isinstance(vrp.get("prefixes"), dict) else pt.get("prefixes_count")
        vrp_max_len = pt.get("max_length")
        del_prefixes = (delegated.get("prefixes") or {}).get("count") if isinstance(delegated.get("prefixes"), dict) else None

        rows.append(
            {
                "time": ts_val[:19],
                "vrp_count": int(vrp_count or 0),
                "covered_prefixes": int(vrp_prefixes) if vrp_prefixes is not None else "—",
                "delegated_prefixes": int(del_prefixes) if del_prefixes is not None else "—",
                "max_length": f"/{vrp_max_len}" if vrp_max_len is not None else "—",
            }
        )

    latest_vrp = rows[0]["vrp_count"] if rows else 0
    peak_vrp = max((int(x["vrp_count"]) for x in rows), default=0)

    # Extract metadata from prefix-overview or as-overview
    if meta_endpoint == "prefix-overview":
        origin_list = meta_data.get("asns") or []
        origin_str = ", ".join(f"AS{a.get('asn')} ({a.get('holder', '')[:24]})" for a in origin_list[:2]) or "Unannounced"
        block_desc = _extract_rir(str((meta_data.get("block") or {}).get("desc") or ""))
        announced_meta = bool(meta_data.get("announced"))
    else:
        origin_str = str(meta_data.get("holder") or "Unknown")[:48]
        block_desc = _extract_rir(str((meta_data.get("block") or {}).get("desc") or ""))
        announced_meta = bool(meta_data.get("announced"))

    summary = [
        {"label": "Latest VRP / ROA Count", "value": _fmt_int(latest_vrp), "tone": "good" if latest_vrp > 0 else "warn"},
        {"label": "Peak Historical VRPs", "value": _fmt_int(peak_vrp), "tone": "info"},
        {"label": "History Data Points", "value": _fmt_int(len(rows)), "tone": "neutral"},
        {"label": "Origin / Holder", "value": origin_str[:48], "tone": "neutral"},
        {"label": "RIR / Announced", "value": f"{block_desc} · {'Yes' if announced_meta else 'No'}", "tone": "good" if announced_meta else "warn"},
    ]

    columns = [
        {"key": "time", "label": "Snapshot Date (UTC)"},
        {"key": "vrp_count", "label": "Active VRPs / ROAs"},
        {"key": "covered_prefixes", "label": "ROA Covered Prefixes"},
        {"key": "delegated_prefixes", "label": "Delegated Prefixes"},
        {"key": "max_length", "label": "Max Length"},
    ]

    alerts: list[dict[str, str]] = []
    if latest_vrp == 0:
        alerts.append({"level": "warning", "message": f"No active RPKI ROAs (VRPs) found in the latest RIPEstat snapshot for {res}."})
    else:
        alerts.append({"level": "ok", "message": f"{res} has {latest_vrp:,} active RPKI VRP entry(ies) protecting its announcements."})

    return _pack_result(
        "rpki_history",
        res,
        responses,
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"rpki_history_count": len(timeseries), "latest_points": timeseries[-20:], meta_endpoint: meta_data},
    )


async def _run_abuse_geoloc(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("asn", "prefix", "ip"):
        raise HTTPException(400, "Abuse Contact & Geolocation requires an ASN, CIDR prefix, or IP address.")

    res = parsed["canonical"]
    coros: list[Any] = [
        fetch_ripestat_endpoint("abuse-contact-finder", {"resource": res}, ttl, force_refresh=force_refresh),
        fetch_ripestat_endpoint("geoloc", {"resource": res}, ttl, force_refresh=force_refresh),
    ]
    call_netinfo = parsed["kind"] in ("prefix", "ip")
    if call_netinfo:
        coros.append(fetch_ripestat_endpoint("network-info", {"resource": res}, ttl, force_refresh=force_refresh))

    results = await asyncio.gather(*coros, return_exceptions=True)
    if all(isinstance(x, Exception) for x in results):
        raise results[0]

    responses: list[dict[str, Any]] = []
    abuse_data: dict[str, Any] = {}
    geo_data: dict[str, Any] = {}
    net_data: dict[str, Any] = {}

    if isinstance(results[0], dict):
        responses.append(results[0])
        abuse_data = results[0]["data"]
    if isinstance(results[1], dict):
        responses.append(results[1])
        geo_data = results[1]["data"]
    if call_netinfo and len(results) > 2 and isinstance(results[2], dict):
        responses.append(results[2])
        net_data = results[2]["data"]

    abuse_emails = abuse_data.get("abuse_contacts") or []
    primary_abuse = ", ".join(abuse_emails[:3]) if abuse_emails else "Not Published"
    rir = str(abuse_data.get("authoritative_rir") or "Unknown").upper()

    net_asns = [f"AS{a}" for a in (net_data.get("asns") or [])]
    net_pfx = str(net_data.get("prefix") or "")

    rows: list[dict[str, Any]] = []
    countries: set[str] = set()
    for loc_res in (geo_data.get("located_resources") or []):
        sub_res = str(loc_res.get("resource") or res)
        for loc in (loc_res.get("locations") or []):
            cc = str(loc.get("country") or "—")
            city = str(loc.get("city") or "—")
            if cc and cc != "—":
                countries.add(cc)
            cov = loc.get("covered_percentage")
            lat = loc.get("latitude")
            lon = loc.get("longitude")
            coords = f"{lat:.2f}, {lon:.2f}" if isinstance(lat, (int, float)) and isinstance(lon, (int, float)) else "—"
            rows.append(
                {
                    "resource": sub_res,
                    "country": cc,
                    "city": city,
                    "coverage": f"{round(float(cov), 1)}%" if cov is not None else "—",
                    "coordinates": coords,
                    "abuse_contact": primary_abuse,
                }
            )

    if not rows:
        rows.append(
            {
                "resource": net_pfx or res,
                "country": "—",
                "city": "—",
                "coverage": "—",
                "coordinates": "—",
                "abuse_contact": primary_abuse,
            }
        )

    summary = [
        {"label": "Abuse Contact", "value": primary_abuse[:48], "tone": "good" if abuse_emails else "warn"},
        {"label": "Authoritative RIR", "value": rir, "tone": "info"},
        {"label": "Countries Located", "value": _fmt_int(len(countries)), "tone": "neutral"},
        {"label": "Geo Entries", "value": _fmt_int(len(rows)), "tone": "neutral"},
    ]
    if call_netinfo:
        summary.append({"label": "Announced Prefix", "value": net_pfx or "Unannounced", "tone": "good" if net_pfx else "warn"})
        summary.append({"label": "Origin ASN(s)", "value": ", ".join(net_asns) or "—", "tone": "neutral"})

    columns = [
        {"key": "resource", "label": "Prefix / Resource"},
        {"key": "country", "label": "Country"},
        {"key": "city", "label": "City"},
        {"key": "coverage", "label": "Coverage"},
        {"key": "coordinates", "label": "Lat / Lon"},
        {"key": "abuse_contact", "label": "Abuse Contact"},
    ]

    alerts: list[dict[str, str]] = []
    if not abuse_emails:
        alerts.append({"level": "warning", "message": f"No authoritative abuse-c email found in {rir} for {res}."})
    unknown_pct = float(geo_data.get("unknown_percentage") or 0.0)
    if unknown_pct >= 25.0:
        alerts.append({"level": "info", "message": f"{round(unknown_pct, 1)}% of {res} address space has no deterministic geolocation."})

    return _pack_result(
        "abuse_geoloc",
        res,
        responses,
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"abuse_contact_finder": abuse_data, "geoloc": geo_data, "network_info": net_data},
    )


async def _run_atlas_country(parsed: dict[str, Any], ttl: int, force_refresh: bool) -> dict[str, Any]:
    if parsed["kind"] not in ("asn", "country"):
        raise HTTPException(400, "RIPE Atlas & Country Stats requires an ASN (e.g. AS13335) or ISO-2 country code (e.g. TR, DE, NL).")

    res = parsed["canonical"]
    responses: list[dict[str, Any]] = []
    atlas_data: dict[str, Any] = {}
    country_stats_data: dict[str, Any] = {}
    country_code: Optional[str] = parsed.get("country") if parsed["kind"] == "country" else None

    if parsed["kind"] == "country":
        r_atlas, r_cstats = await asyncio.gather(
            fetch_ripestat_endpoint("atlas-probes", {"resource": res}, ttl, force_refresh=force_refresh),
            fetch_ripestat_endpoint("country-routing-stats", {"resource": res}, ttl, force_refresh=force_refresh),
            return_exceptions=True,
        )
        if isinstance(r_atlas, Exception) and isinstance(r_cstats, Exception):
            raise r_atlas
        if isinstance(r_atlas, dict):
            responses.append(r_atlas)
            atlas_data = r_atlas["data"]
        if isinstance(r_cstats, dict):
            responses.append(r_cstats)
            country_stats_data = r_cstats["data"]
    else:
        r_atlas = await fetch_ripestat_endpoint("atlas-probes", {"resource": res}, ttl, force_refresh=force_refresh)
        responses.append(r_atlas)
        atlas_data = r_atlas["data"]
        # Determine dominant country among probes for optional enrichment
        cc_counts = Counter(
            str(p.get("country_code") or "").upper()
            for p in (atlas_data.get("probes") or [])
            if p.get("country_code")
        )
        if cc_counts:
            country_code = cc_counts.most_common(1)[0][0]
            try:
                r_cstats = await fetch_ripestat_endpoint("country-routing-stats", {"resource": country_code}, ttl, force_refresh=force_refresh)
                responses.append(r_cstats)
                country_stats_data = r_cstats["data"]
            except Exception:
                pass

    probes = atlas_data.get("probes") or []
    connected = 0
    anchors = 0
    v6_probes = 0
    rows: list[dict[str, Any]] = []

    for p in probes:
        status_name = str(p.get("status_name") or ("Connected" if p.get("status") == 1 else "Disconnected"))
        is_conn = status_name.lower() == "connected" or p.get("status") == 1
        is_anchor = bool(p.get("is_anchor"))
        if is_conn:
            connected += 1
        if is_anchor:
            anchors += 1
        if p.get("asn_v6") or p.get("prefix_v6"):
            v6_probes += 1

        rows.append(
            {
                "probe_id": str(p.get("id") or ""),
                "status": status_name,
                "role": "Anchor" if is_anchor else "Probe",
                "country": str(p.get("country_code") or "—"),
                "asn_v4": f"AS{p['asn_v4']}" if p.get("asn_v4") else "—",
                "asn_v6": f"AS{p['asn_v6']}" if p.get("asn_v6") else "—",
                "prefix_v4": str(p.get("prefix_v4") or "—"),
                "prefix_v6": str(p.get("prefix_v6") or "—"),
            }
        )

    # Sort connected anchors first, then connected probes, then others
    rows.sort(key=lambda x: (0 if x["status"].lower() == "connected" else 1, 0 if x["role"] == "Anchor" else 1, x["probe_id"]))

    stats_list = country_stats_data.get("stats") or []
    latest_cstats = stats_list[-1] if stats_list else {}
    c_asns = latest_cstats.get("asns_ris")
    c_v4 = latest_cstats.get("v4_prefixes_ris")
    c_v6 = latest_cstats.get("v6_prefixes_ris")

    summary = [
        {"label": "Total Atlas Probes", "value": _fmt_int(len(probes)), "tone": "info"},
        {"label": "Connected Probes", "value": _fmt_int(connected), "tone": "good" if connected > 0 else "warn"},
        {"label": "Atlas Anchors", "value": _fmt_int(anchors), "tone": "good" if anchors > 0 else "neutral"},
        {"label": "IPv6-Capable Probes", "value": _fmt_int(v6_probes), "tone": "neutral"},
    ]
    if country_code and c_asns is not None:
        summary.append({"label": f"{country_code} Routed ASNs", "value": _fmt_int(c_asns), "tone": "neutral"})
        summary.append({"label": f"{country_code} v4 / v6 Prefixes", "value": f"{_fmt_int(c_v4 or 0)} / {_fmt_int(c_v6 or 0)}", "tone": "neutral"})

    columns = [
        {"key": "probe_id", "label": "Probe ID"},
        {"key": "status", "label": "Status"},
        {"key": "role", "label": "Type"},
        {"key": "country", "label": "Country"},
        {"key": "asn_v4", "label": "IPv4 ASN"},
        {"key": "asn_v6", "label": "IPv6 ASN"},
        {"key": "prefix_v4", "label": "IPv4 Prefix"},
        {"key": "prefix_v6", "label": "IPv6 Prefix"},
    ]

    alerts: list[dict[str, str]] = []
    if len(probes) == 0:
        alerts.append({"level": "info", "message": f"No RIPE Atlas probes are currently hosted inside {res}."})
    elif connected == 0:
        alerts.append({"level": "warning", "message": f"All {len(probes)} RIPE Atlas probe(s) in {res} are currently disconnected."})
    if len(probes) > MAX_TABLE_ROWS:
        alerts.append({"level": "info", "message": f"Showing top {MAX_TABLE_ROWS:,} of {len(probes):,} RIPE Atlas probes."})

    return _pack_result(
        "atlas_country",
        res,
        responses,
        f"{RIPESTAT_WEB_BASE}/app/launchpad/{res}",
        summary,
        columns,
        rows,
        alerts,
        {"atlas_probe_count": len(probes), "country_code": country_code, "country_routing_latest": latest_cstats},
    )


_TOOL_HANDLERS: dict[str, Callable[..., Any]] = {
    "as_overview": _run_as_overview,
    "announced_prefixes": _run_announced_prefixes,
    "asn_neighbours": _run_asn_neighbours,
    "routing_consistency": _run_routing_consistency,
    "ris_lg": _run_ris_lg,
    "routing_status": _run_routing_status,
    "bgp_updates": _run_bgp_updates,
    "rpki_history": _run_rpki_history,
    "abuse_geoloc": _run_abuse_geoloc,
    "atlas_country": _run_atlas_country,
}


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------
class RipestatSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="allow")

    ripestat_enabled: Optional[bool] = None
    ripestat_public_enabled: Optional[bool] = None
    ripestat_cache_ttl_sec: Optional[int] = None
    ripestat_tool_as_overview: Optional[bool] = None
    ripestat_tool_announced_prefixes: Optional[bool] = None
    ripestat_tool_asn_neighbours: Optional[bool] = None
    ripestat_tool_routing_consistency: Optional[bool] = None
    ripestat_tool_ris_lg: Optional[bool] = None
    ripestat_tool_routing_status: Optional[bool] = None
    ripestat_tool_bgp_updates: Optional[bool] = None
    ripestat_tool_rpki_history: Optional[bool] = None
    ripestat_tool_abuse_geoloc: Optional[bool] = None
    ripestat_tool_atlas_country: Optional[bool] = None
    enable_all: Optional[bool] = None
    disable_all: Optional[bool] = None
    tools: Optional[dict[str, bool]] = None


# ---------------------------------------------------------------------------
# FastAPI Router Builder
# ---------------------------------------------------------------------------
def build_ripestat_router(optional_user: Callable, require_admin: Callable) -> APIRouter:
    """Build the OpenIX RIPEstat Intelligence Suite APIRouter."""
    ensure_ripestat_schema()
    router = APIRouter(prefix="/api/v1", tags=["ripestat-intelligence"])

    @router.get("/ripestat/config")
    def get_ripestat_config():
        """Public/member discovery endpoint so UI knows if RIPEstat & individual tools are ON."""
        settings = _load_ripestat_settings()
        return _build_config_payload(settings)

    @router.get("/admin/ripestat/settings")
    def admin_get_ripestat_settings(user=Depends(require_admin)):
        """Return full RIPEstat suite governance toggles + 2-tier cache statistics."""
        settings = _load_ripestat_settings()
        cfg = _build_config_payload(settings)
        return {
            **cfg,
            "settings": settings,
            "cache_stats": _get_cache_stats(),
        }

    @router.put("/admin/ripestat/settings")
    def admin_update_ripestat_settings(
        body: RipestatSettingsUpdate,
        request: Request,
        user=Depends(require_admin),
    ):
        """Update RIPEstat master switch, visibility, cache TTL, and/or any of the 10 tool switches."""
        payload = body.model_dump(exclude_none=True)
        changes: dict[str, Any] = {}

        # Bulk toggles first (can be overridden by explicit per-tool flags in the same payload)
        if payload.get("enable_all") is True:
            for key in RIPESTAT_TOOL_KEYS:
                changes[key] = True
        elif payload.get("disable_all") is True:
            for key in RIPESTAT_TOOL_KEYS:
                changes[key] = False

        # Convenience aliases for master/public/ttl if UI posts short keys
        if "enabled" in payload and "ripestat_enabled" not in payload:
            changes["ripestat_enabled"] = _as_bool(payload["enabled"])
        if "public_enabled" in payload and "ripestat_public_enabled" not in payload:
            changes["ripestat_public_enabled"] = _as_bool(payload["public_enabled"])
        if "cache_ttl_sec" in payload and "ripestat_cache_ttl_sec" not in payload:
            changes["ripestat_cache_ttl_sec"] = _as_ttl(payload["cache_ttl_sec"])

        if "ripestat_enabled" in payload:
            changes["ripestat_enabled"] = _as_bool(payload["ripestat_enabled"])
        if "ripestat_public_enabled" in payload:
            changes["ripestat_public_enabled"] = _as_bool(payload["ripestat_public_enabled"])
        if "ripestat_cache_ttl_sec" in payload:
            changes["ripestat_cache_ttl_sec"] = _as_ttl(payload["ripestat_cache_ttl_sec"])

        # Optional `tools: {tool_id_or_setting_key: bool}` map
        tools_map = payload.get("tools")
        if isinstance(tools_map, dict):
            for k, v in tools_map.items():
                if k in RIPESTAT_TOOL_BY_ID:
                    changes[RIPESTAT_TOOL_BY_ID[k]["setting_key"]] = _as_bool(v)
                elif k in RIPESTAT_TOOL_KEYS:
                    changes[k] = _as_bool(v)

        # Direct `ripestat_tool_*` keys
        for key in RIPESTAT_TOOL_KEYS:
            if key in payload:
                changes[key] = _as_bool(payload[key])

        conn = get_conn()
        try:
            for key, val in changes.items():
                set_setting(conn, key, val)
            conn.commit()

            client_ip = request.client.host if request.client else ""
            summary_str = ", ".join(f"{k}={v}" for k, v in sorted(changes.items())) if changes else "no-op"
            record_audit(
                conn,
                actor_email=str(user.get("email") or "admin"),
                actor_role=str(user.get("role") or "admin"),
                action="ripestat_settings_update",
                target_type="ripestat",
                target_id="settings",
                summary=f"Updated RIPEstat Intelligence settings: {summary_str}",
                ip_address=client_ip,
            )
        finally:
            conn.close()

        settings = _load_ripestat_settings()
        cfg = _build_config_payload(settings)
        return {
            "ok": True,
            **cfg,
            "settings": settings,
            "cache_stats": _get_cache_stats(),
        }

    @router.post("/admin/ripestat/cache/clear")
    def admin_clear_ripestat_cache(request: Request, user=Depends(require_admin)):
        """Purge all L1 in-memory and L2 SQLite cached entries in the `ripestat` namespace."""
        cleared_l1 = len(_L1_CACHE)
        _L1_CACHE.clear()

        conn = get_conn()
        try:
            cur = conn.execute("DELETE FROM api_cache WHERE namespace = ?", (RIPESTAT_NAMESPACE,))
            cleared_l2 = int(cur.rowcount or 0)
            conn.commit()
            client_ip = request.client.host if request.client else ""
            record_audit(
                conn,
                actor_email=str(user.get("email") or "admin"),
                actor_role=str(user.get("role") or "admin"),
                action="ripestat_cache_clear",
                target_type="ripestat",
                target_id="api_cache",
                summary=f"Cleared RIPEstat cache (L1={cleared_l1}, L2={cleared_l2})",
                ip_address=client_ip,
            )
        finally:
            conn.close()

        return {
            "ok": True,
            "cleared_l1": cleared_l1,
            "cleared_l2": cleared_l2,
            "cache_stats": _get_cache_stats(),
        }

    @router.get("/ripestat/query/{tool_id}")
    async def query_ripestat_tool(
        tool_id: str,
        resource: str = Query(..., min_length=1, max_length=128, description="ASN, IPv4/IPv6 CIDR, IP, or ISO-2 country code"),
        refresh: bool = Query(default=False, description="Force cache bypass (administrators only)"),
        user: Optional[dict] = Depends(optional_user),
    ):
        """Execute an enabled RIPEstat Intelligence tool with strict admin toggle & auth enforcement."""
        settings = _load_ripestat_settings()

        # 1. Master switch check (DEFAULT OFF)
        if not settings["ripestat_enabled"]:
            raise HTTPException(403, "RIPEstat Intelligence Suite is disabled by the exchange administrator.")

        # 2. Tool existence check
        meta = RIPESTAT_TOOL_BY_ID.get(tool_id)
        if not meta:
            raise HTTPException(404, f"Unknown RIPEstat tool '{tool_id}'.")

        # 3. Per-tool switch check (DEFAULT OFF)
        if not settings.get(meta["setting_key"], False):
            raise HTTPException(403, f"RIPEstat tool '{tool_id}' is currently disabled by the administrator.")

        # 4. Public vs members-only access check (DEFAULT members-only)
        if not settings["ripestat_public_enabled"] and user is None:
            raise HTTPException(401, "Sign in is required to use RIPEstat Intelligence tools.")

        parsed = _parse_resource(resource)
        ttl = int(settings["ripestat_cache_ttl_sec"])
        allow_refresh = bool(refresh and user and user.get("role") == "admin")

        handler = _TOOL_HANDLERS[tool_id]
        return await handler(parsed, ttl, allow_refresh)

    return router
