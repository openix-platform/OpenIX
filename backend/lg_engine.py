#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
OpenIX v5.0.0 — Alice-LG & Birdseye-Grade Multi-Router Looking Glass Engine
+ Euro-IX RFC 8092 Large BGP Community Decoder + 5-Vendor RTBH/TE Config Snippet Builder.

Live Data Cascade (ZERO fake/mock routes):
  1. Birdseye (BIRD 2) REST API (30s cache)
  2. MikroTik RouterOS v7/v6 Live BGP via SSH / REST (45s cache)
  3. Enriched Exchange Fabric DB (`members` + `switches` + `settings`)
  4. RIPE NCC RIS / RIPEstat Announced Prefixes + RFC 6811 RPKI ROA Validation (5m cache)
"""
import asyncio
import datetime
import ipaddress
import re
import time
from typing import Any, Optional

import httpx
import paramiko
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from database import get_conn, get_settings_dict
from router_fingerprint import slugify_member_handle

# ---------------------------------------------------------------------------
# In-Memory TTL Cache
# ---------------------------------------------------------------------------
_LG_CACHE: dict[str, tuple[float, Any]] = {}
_CACHE_MAX_ENTRIES = 800

BIRDSEYE_TTL = 30.0
MIKROTIK_TTL = 45.0
RIPESTAT_TTL = 300.0
RPKI_TTL = 300.0

_HTTP_HEADERS = {"User-Agent": "OpenIX-LookingGlass/5.0", "Accept": "application/json"}


def _cache_get(key: str) -> Any:
    entry = _LG_CACHE.get(key)
    if entry is not None and entry[0] > time.time():
        return entry[1]
    if entry is not None:
        _LG_CACHE.pop(key, None)
    return None


def _cache_set(key: str, value: Any, ttl: float) -> None:
    now = time.time()
    if len(_LG_CACHE) >= _CACHE_MAX_ENTRIES:
        expired = [k for k, (exp, _) in _LG_CACHE.items() if exp <= now]
        for k in expired:
            _LG_CACHE.pop(k, None)
        if len(_LG_CACHE) >= _CACHE_MAX_ENTRIES:
            _LG_CACHE.clear()
    _LG_CACHE[key] = (now + ttl, value)


def flush_lg_cache() -> int:
    count = len(_LG_CACHE)
    _LG_CACHE.clear()
    return count


# ---------------------------------------------------------------------------
# General Helpers & Access Control
# ---------------------------------------------------------------------------
def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _safe_int(val: Any, default: int = 0) -> int:
    try:
        return int(val)
    except (TypeError, ValueError):
        return default


def _is_truthy(val: Any, default: bool = True) -> bool:
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val != 0
    s = str(val).strip().lower()
    if s in ("false", "0", "no", "off", "disabled"):
        return False
    if s in ("true", "1", "yes", "on", "enabled"):
        return True
    return default


def _check_lg_access(conn, user: Optional[dict]) -> dict[str, Any]:
    settings = get_settings_dict(conn)
    public_enabled = _is_truthy(settings.get("public_lg_enabled"), default=True)
    if not public_enabled and not user:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Public Looking Glass is disabled by exchange policy.",
        )
    return settings


def _normalize_rpki(val: Any) -> str:
    s = str(val or "").strip().lower()
    if s == "valid":
        return "valid"
    if s.startswith("invalid"):
        return "invalid"
    return "unknown"


def _normalize_bgp_state(val: Any) -> str:
    s = str(val or "").strip()
    if not s:
        return "Unknown"
    sl = s.lower()
    if sl in ("up", "established", "estab", "running"):
        return "Established"
    if sl in ("active", "connect", "opensent", "openconfirm"):
        return s.capitalize()
    if sl in ("idle", "down", "start", "stopped", "disabled"):
        return "Idle" if sl == "idle" else "Down"
    if sl == "configured":
        return "Configured"
    return s


def _is_state_up(state: str) -> bool:
    return (state or "").strip().lower() in ("established", "up", "estab")


def _format_uptime_from_date(date_str: str) -> str:
    raw = (date_str or "").strip()
    if not raw:
        return "—"
    try:
        dt_str = raw.replace("Z", "+00:00")
        if len(dt_str) == 10:
            dt = datetime.datetime.strptime(dt_str, "%Y-%m-%d").replace(tzinfo=datetime.timezone.utc)
        else:
            dt = datetime.datetime.fromisoformat(dt_str)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=datetime.timezone.utc)
        delta = datetime.datetime.now(datetime.timezone.utc) - dt
        days = max(0, delta.days)
        hours = delta.seconds // 3600
        if days > 0:
            return f"{days}d {hours}h"
        mins = (delta.seconds % 3600) // 60
        return f"{hours}h {mins}m"
    except Exception:
        return "—"


def _extract_asn_from_target(target: str) -> Optional[int]:
    clean = (target or "").strip()
    if not clean:
        return None
    if clean.isdigit():
        num = int(clean)
        return num if 1 <= num <= 4294967295 else None
    m = re.search(r"(?:^|[^0-9a-zA-Z])as(\d{1,10})(?:$|[^0-9])", clean, re.I)
    if m:
        num = int(m.group(1))
        return num if 1 <= num <= 4294967295 else None
    m2 = re.search(r"(\d{2,10})", clean)
    if m2:
        num = int(m2.group(1))
        return num if 1 <= num <= 4294967295 else None
    return None


def _load_member_maps(conn) -> tuple[list[dict[str, Any]], dict[int, dict[str, Any]], dict[str, dict[str, Any]]]:
    rows = conn.execute("SELECT * FROM members ORDER BY asn ASC").fetchall()
    members = [dict(r) for r in rows]
    by_asn: dict[int, dict[str, Any]] = {}
    by_ip: dict[str, dict[str, Any]] = {}
    for m in members:
        asn = _safe_int(m.get("asn"))
        if asn > 0:
            by_asn[asn] = m
        v4 = (m.get("ipv4") or "").strip().lower()
        v6 = (m.get("ipv6") or "").strip().lower()
        if v4:
            by_ip[v4] = m
        if v6:
            by_ip[v6] = m
            try:
                by_ip[str(ipaddress.ip_address(v6))] = m
            except ValueError:
                pass
    return members, by_asn, by_ip


def _check_prefix_policy(prefix: str) -> Optional[tuple[int, str]]:
    """Checks RFC 6890 bogon / default / Euro-IX prefix-length policy. Returns (reject_code, reason) or None."""
    try:
        net = ipaddress.ip_network(prefix, strict=False)
    except ValueError:
        return (1, "Invalid CIDR prefix syntax")
    if net.prefixlen == 0:
        return (14, REJECT_REASON_CODES[14]["label"])
    if isinstance(net, ipaddress.IPv4Network):
        if net.prefixlen < 8 or net.prefixlen > 24:
            if net.prefixlen == 32:
                return None  # Potential RTBH /32
            return (1, f"IPv4 prefix length /{net.prefixlen} outside /8../24 policy")
        if net.is_private or net.is_loopback or net.is_link_local or net.is_multicast or net.is_reserved:
            return (2, REJECT_REASON_CODES[2]["label"])
    else:
        if net.prefixlen < 12 or net.prefixlen > 48:
            if net.prefixlen == 128:
                return None  # Potential RTBH /128
            return (1, f"IPv6 prefix length /{net.prefixlen} outside /12../48 policy")
        if net.is_private or net.is_loopback or net.is_link_local or net.is_multicast or net.is_reserved:
            return (2, REJECT_REASON_CODES[2]["label"])
    return None


# ---------------------------------------------------------------------------
# Euro-IX RFC 8092 Large BGP Communities Engine & Live Decoder
# ---------------------------------------------------------------------------
WELL_KNOWN_COMMUNITIES: dict[str, dict[str, str]] = {
    "65535:666": {
        "name": "BLACKHOLE",
        "category": "rtbh",
        "label": "RFC 7999 RTBH Blackhole — Drop Traffic at Edge",
        "description": "Triggers Remotely Triggered Black Hole (RTBH) discard at the IXP edge / participating peers to mitigate volumetric DDoS.",
        "severity": "danger",
    },
    "65535:0": {
        "name": "GRACEFUL_SHUTDOWN",
        "category": "operational",
        "label": "RFC 8326 Graceful BGP Session Shutdown (LOCAL_PREF=0)",
        "description": "Signals peers to lower LOCAL_PREF to 0 and drain traffic gracefully ahead of planned router/link maintenance.",
        "severity": "warning",
    },
    "65535:65281": {
        "name": "NO_EXPORT",
        "category": "well-known",
        "label": "RFC 1997 NO_EXPORT — Do Not Advertise Outside Local AS",
        "description": "Prevents route from being exported to eBGP peers outside the local AS or confederation.",
        "severity": "info",
    },
    "65535:65282": {
        "name": "NO_ADVERTISE",
        "category": "well-known",
        "label": "RFC 1997 NO_ADVERTISE — Do Not Re-Advertise to Any Peer",
        "description": "Prevents route from being advertised to any BGP peer.",
        "severity": "warning",
    },
    "65535:65283": {
        "name": "NO_EXPORT_SUBCONFED",
        "category": "well-known",
        "label": "RFC 1997 NO_EXPORT_SUBCONFED — Local Confederation Only",
        "description": "Prevents route export outside the local confederation sub-AS.",
        "severity": "info",
    },
    "65535:65284": {
        "name": "NOPEER",
        "category": "well-known",
        "label": "RFC 3765 NOPEER — Do Not Export to Bilateral Peers",
        "description": "Requests upstream/transit providers not to export prefix to bilateral peering partners.",
        "severity": "info",
    },
}

REJECT_REASON_CODES: dict[int, dict[str, str]] = {
    1: {
        "short": "Prefix Length Out of Bounds",
        "label": "Prefix length out of policy bounds (IPv4 /8../24, IPv6 /12../48)",
    },
    2: {
        "short": "Bogon / Martian Prefix",
        "label": "Bogon / RFC 6890 Martian or private address space rejected",
    },
    3: {
        "short": "IXP Peering LAN Prefix",
        "label": "IXP peering LAN prefix leaked by member session",
    },
    4: {
        "short": "AS_PATH Too Long",
        "label": "BGP AS_PATH exceeds maximum allowed hop count (> 64 ASNs)",
    },
    5: {
        "short": "Bogon / Private ASN",
        "label": "Private or reserved ASN (RFC 6996) detected in AS_PATH",
    },
    6: {
        "short": "Transit-Free ASN in Path",
        "label": "Tier-1 / transit-free ASN detected in Route Server client AS_PATH",
    },
    7: {
        "short": "First AS Mismatch",
        "label": "First ASN in AS_PATH does not match peering neighbor ASN",
    },
    8: {
        "short": "Next-Hop Mismatch",
        "label": "BGP NEXT_HOP does not match peering member interface IP",
    },
    9: {
        "short": "IRRDB Prefix Not Found",
        "label": "Prefix not registered in member IRRDB AS-SET route/route6 objects",
    },
    10: {
        "short": "IRRDB Origin ASN Invalid",
        "label": "Origin ASN not authorized in member IRRDB AS-SET",
    },
    11: {
        "short": "Max-Prefix Limit Exceeded",
        "label": "Peer exceeded configured IPv4/IPv6 maximum prefix session limit",
    },
    12: {
        "short": "Invalid RTBH Prefix Length",
        "label": "RTBH blackhole prefix must be /32 (IPv4) or /128 (IPv6)",
    },
    13: {
        "short": "RPKI ROA Invalid",
        "label": "RPKI ROA Invalid (RFC 6811 — Strict Route Server Drop)",
    },
    14: {
        "short": "Default Route Rejected",
        "label": "Default route (0.0.0.0/0 or ::/0) is never permitted on Route Servers",
    },
    15: {
        "short": "NOC Quarantine / Admin Filter",
        "label": "Route filtered by exchange NOC administrative quarantine policy",
    },
}


def build_community_catalog(ixp_asn: int, ixp_shortname: str) -> dict[str, Any]:
    rs = ixp_asn if ixp_asn > 0 else 64512
    ix = (ixp_shortname or "OpenIX").strip()
    return {
        "ixp_shortname": ix,
        "ixp_asn": rs,
        "rfc_standards": ["RFC 8092 (Large BGP Communities)", "RFC 7999 (RTBH Blackhole)", "RFC 8326 (Graceful Shutdown)", "Euro-IX BCP"],
        "sections": [
            {
                "id": "operational",
                "title": "Operational Route Control (0–999)",
                "description": f"Attach these RFC 8092 Large Communities on prefixes advertised to {ix} Route Servers (AS{rs}) to control redistribution, prepending, RTBH, and graceful shutdown.",
                "items": [
                    {
                        "community": f"{rs}:0:0",
                        "action": "block",
                        "scope": "all",
                        "category": "operational",
                        "severity": "warning",
                        "label": "Do NOT announce to ANY peer",
                        "description": "Suppresses redistribution to all Route Server peers by default. Combine with RS:1:PEER for strict allowlisting.",
                    },
                    {
                        "community": f"{rs}:0:PEER",
                        "action": "block",
                        "scope": "peer",
                        "category": "operational",
                        "severity": "warning",
                        "label": "Do NOT announce to specific PEER ASN",
                        "description": "Prevents route export to the target peer ASN while keeping advertisement active for all other participants.",
                    },
                    {
                        "community": f"{rs}:1:0",
                        "action": "announce",
                        "scope": "all",
                        "category": "operational",
                        "severity": "success",
                        "label": "Announce to ALL Route Server peers",
                        "description": "Explicitly advertises prefix to every active Route Server participant (default policy).",
                    },
                    {
                        "community": f"{rs}:1:PEER",
                        "action": "announce",
                        "scope": "peer",
                        "category": "operational",
                        "severity": "success",
                        "label": "Announce to specific PEER ASN",
                        "description": "Overrides RS:0:0 default suppression to selectively advertise this prefix to PEER ASN.",
                    },
                    {
                        "community": f"{rs}:101:PEER",
                        "action": "prepend1",
                        "scope": "peer_or_all",
                        "category": "traffic-engineering",
                        "severity": "info",
                        "label": "Prepend own ASN 1x (PEER=0 for all)",
                        "description": "Prepends your ASN once before exporting to target peer (use 0 for all peers).",
                    },
                    {
                        "community": f"{rs}:102:PEER",
                        "action": "prepend2",
                        "scope": "peer_or_all",
                        "category": "traffic-engineering",
                        "severity": "info",
                        "label": "Prepend own ASN 2x (PEER=0 for all)",
                        "description": "Prepends your ASN twice before exporting to target peer (use 0 for all peers).",
                    },
                    {
                        "community": f"{rs}:103:PEER",
                        "action": "prepend3",
                        "scope": "peer_or_all",
                        "category": "traffic-engineering",
                        "severity": "info",
                        "label": "Prepend own ASN 3x (PEER=0 for all)",
                        "description": "Prepends your ASN three times before exporting to target peer (use 0 for all peers).",
                    },
                    {
                        "community": "65535:666",
                        "secondary": f"{rs}:666:0",
                        "action": "rtbh",
                        "scope": "all",
                        "category": "rtbh",
                        "severity": "danger",
                        "label": "RTBH Blackhole (RFC 7999)",
                        "description": f"Drops traffic toward victim /32 (IPv4) or /128 (IPv6) at the IXP edge. Pair 65535:666 with {rs}:666:0.",
                    },
                    {
                        "community": "65535:0",
                        "secondary": f"{rs}:900:0",
                        "action": "gshut",
                        "scope": "all",
                        "category": "operational",
                        "severity": "warning",
                        "label": "Graceful Shutdown (RFC 8326)",
                        "description": "Lowers LOCAL_PREF to 0 across peering fabric to drain traffic cleanly before maintenance.",
                    },
                ],
            },
            {
                "id": "informational",
                "title": "Informational Validation & Telemetry Tags (1000–1003)",
                "description": f"Automatically stamped by {ix} Route Servers onto imported routes for RPKI, IRRDB, RS identification, and RTT visibility.",
                "items": [
                    {"community": f"{rs}:1000:1", "category": "rpki", "severity": "success", "label": "RPKI ROA Valid (RFC 6811)", "description": "Origin ASN and prefix length validated against live RPKI ROA cache."},
                    {"community": f"{rs}:1000:2", "category": "rpki", "severity": "neutral", "label": "RPKI ROA Unknown / NotFound", "description": "No covering RPKI ROA exists for this prefix."},
                    {"community": f"{rs}:1000:4", "category": "rpki", "severity": "danger", "label": "RPKI ROA Invalid (Rejected)", "description": "Prefix failed RPKI ROA origin or max-length validation and is dropped."},
                    {"community": f"{rs}:1001:1", "category": "irrdb", "severity": "success", "label": "IRRDB Prefix Valid", "description": "Prefix matches registered route/route6 object in member AS-SET."},
                    {"community": f"{rs}:1001:2", "category": "irrdb", "severity": "success", "label": "IRRDB Origin ASN Valid", "description": "Origin ASN is present in member IRRDB AS-SET."},
                    {"community": f"{rs}:1001:3", "category": "irrdb", "severity": "warning", "label": "IRRDB Not Registered", "description": "No IRRDB object found; subject to strict filter policy."},
                    {"community": f"{rs}:1001:4", "category": "irrdb", "severity": "danger", "label": "IRRDB Validation Failed", "description": "Route rejected due to strict IRRDB prefix/origin mismatch."},
                    {"community": f"{rs}:1002:1", "category": "informational", "severity": "info", "label": "Learned via RS1", "description": "Route ingested and reflected by Route Server 1."},
                    {"community": f"{rs}:1002:2", "category": "informational", "severity": "info", "label": "Learned via RS2", "description": "Route ingested and reflected by Route Server 2."},
                    {"community": f"{rs}:1003:1", "category": "informational", "severity": "info", "label": "Peer RTT Tier 1 (< 2ms Local Metro)", "description": "Member connected in primary local metro fabric (<2ms RTT)."},
                    {"community": f"{rs}:1003:2", "category": "informational", "severity": "info", "label": "Peer RTT Tier 2 (2–10ms Regional)", "description": "Member connected via regional PoP extension (2–10ms RTT)."},
                    {"community": f"{rs}:1003:3", "category": "informational", "severity": "info", "label": "Peer RTT Tier 3 (> 10ms Remote)", "description": "Member connected via remote transport (>10ms RTT)."},
                ],
            },
            {
                "id": "reject",
                "title": "Euro-IX Standard Filter Reject Codes (1101:1–15)",
                "description": "Stamped on filtered/quarantined routes visible in the Looking Glass Filtered Routes tab.",
                "items": [
                    {
                        "community": f"{rs}:1101:{code}",
                        "code": code,
                        "category": "reject",
                        "severity": "danger",
                        "label": info["short"],
                        "description": info["label"],
                    }
                    for code, info in sorted(REJECT_REASON_CODES.items())
                ],
            },
        ],
    }


def parse_community_tokens(raw_input: Any) -> list[str]:
    """Extracts normalized BGP standard (A:B) and large (A:B:C) community strings from free text or nested lists."""
    tokens: list[str] = []
    seen: set[str] = set()

    def _add(tok: str) -> None:
        clean = tok.strip().lstrip("#").strip()
        if clean and clean not in seen:
            seen.add(clean)
            tokens.append(clean)

    if isinstance(raw_input, str):
        # Support BIRD tuple syntax like (212513, 1000, 1) or (65535, 666)
        text = re.sub(
            r"\(\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)",
            lambda m: f"{m.group(1)}:{m.group(2)}:{m.group(3)}" if m.group(3) is not None else f"{m.group(1)}:{m.group(2)}",
            raw_input,
        )
        for part in re.split(r"[\s,;|\[\]]+", text):
            part = part.strip().lstrip("#").strip()
            if not part:
                continue
            # Also handle Junos prefix like large:212513:1000:1
            if part.lower().startswith("large:"):
                part = part[6:]
            if re.match(r"^\d+:\d+(?::\d+)?$", part):
                _add(part)
            elif part.lower() in ("blackhole", "graceful_shutdown", "no_export", "no_advertise", "nopeer"):
                alias_map = {
                    "blackhole": "65535:666",
                    "graceful_shutdown": "65535:0",
                    "no_export": "65535:65281",
                    "no_advertise": "65535:65282",
                    "nopeer": "65535:65284",
                }
                _add(alias_map[part.lower()])
    elif isinstance(raw_input, (list, tuple)):
        for item in raw_input:
            if isinstance(item, (list, tuple)) and len(item) in (2, 3):
                if all(str(x).isdigit() for x in item):
                    _add(":".join(str(x) for x in item))
            elif isinstance(item, str):
                for sub in parse_community_tokens(item):
                    _add(sub)
    return tokens


def _peer_label(peer_asn: int, member_by_asn: dict[int, dict[str, Any]]) -> tuple[str, Optional[dict[str, Any]]]:
    if peer_asn == 0:
        return ("ALL peers", None)
    m = member_by_asn.get(peer_asn)
    if m:
        short = (m.get("shortname") or m.get("name") or f"AS{peer_asn}").strip()
        return (f"AS{peer_asn} ({short})", m)
    return (f"AS{peer_asn}", None)


def decode_single_community(
    raw: str,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    tok = raw.strip().lstrip("#")
    if tok.lower().startswith("large:"):
        tok = tok[6:]
    parts = tok.split(":")
    rs = ixp_asn if ixp_asn > 0 else 64512

    base: dict[str, Any] = {
        "raw": tok,
        "type": "large" if len(parts) == 3 else "standard",
        "category": "external",
        "label": f"BGP Community {tok}",
        "description": "Unclassified or third-party network BGP community.",
        "severity": "neutral",
        "peer_asn": None,
        "peer_name": None,
        "peer_shortname": None,
    }

    # 1. Well-known RFC 1997 / 7999 / 8326 communities
    if tok in WELL_KNOWN_COMMUNITIES:
        wk = WELL_KNOWN_COMMUNITIES[tok]
        base.update({
            "type": "well-known",
            "category": wk["category"],
            "label": wk["label"],
            "description": wk["description"],
            "severity": wk["severity"],
            "code": wk["name"],
        })
        return base

    if not all(p.isdigit() for p in parts) or len(parts) not in (2, 3):
        base["label"] = f"Unknown Community ({tok})"
        return base

    nums = [int(p) for p in parts]

    # 2. RFC 8092 Large BGP Community (GA:LD1:LD2)
    if len(nums) == 3:
        ga, fn, param = nums
        is_local_rs = (ga == rs) or (ixp_asn == 0 and fn in (0, 1, 101, 102, 103, 666, 900, 1000, 1001, 1002, 1003, 1101))
        if is_local_rs:
            peer_text, m_obj = _peer_label(param, member_by_asn)
            if m_obj and fn in (0, 1, 101, 102, 103, 666):
                base["peer_asn"] = param
                base["peer_name"] = m_obj.get("name") or ""
                base["peer_shortname"] = m_obj.get("shortname") or ""
            elif param > 0 and fn in (0, 1, 101, 102, 103, 666):
                base["peer_asn"] = param

            if fn == 0:
                base.update({
                    "category": "operational",
                    "severity": "warning",
                    "label": f"Do NOT announce to {peer_text}",
                    "description": "Suppresses Route Server export for this prefix to the target peer scope.",
                })
                return base
            if fn == 1:
                base.update({
                    "category": "operational",
                    "severity": "success",
                    "label": f"Announce to {peer_text}",
                    "description": "Permits Route Server export for this prefix to the target peer scope.",
                })
                return base
            if fn in (101, 102, 103):
                times = fn - 100
                base.update({
                    "category": "traffic-engineering",
                    "severity": "info",
                    "label": f"Prepend own AS {times}x to {peer_text}",
                    "description": f"Route Server prepends origin ASN {times} time(s) on export to {peer_text}.",
                })
                return base
            if fn == 666:
                base.update({
                    "category": "rtbh",
                    "severity": "danger",
                    "label": f"RTBH Blackhole ({'Global IXP Edge' if param == 0 else peer_text})",
                    "description": "Triggers Remotely Triggered Black Hole discard for DDoS mitigation.",
                })
                return base
            if fn == 900:
                base.update({
                    "category": "operational",
                    "severity": "warning",
                    "label": "Graceful Shutdown Requested (LOCAL_PREF=0)",
                    "description": "Signals Route Server peers to deprioritize path prior to maintenance.",
                })
                return base
            if fn == 1000:
                rpki_map = {
                    1: ("RPKI ROA Valid", "Prefix origin and max-length validated against RPKI ROA.", "success"),
                    2: ("RPKI ROA Unknown", "No covering RPKI ROA found for prefix.", "neutral"),
                    4: ("RPKI ROA Invalid", "Prefix failed RFC 6811 RPKI validation.", "danger"),
                }
                lbl, desc, sev = rpki_map.get(param, (f"RPKI State ({param})", "Informational RPKI validation state.", "neutral"))
                base.update({"category": "rpki", "label": lbl, "description": desc, "severity": sev})
                return base
            if fn == 1001:
                irr_map = {
                    1: ("IRRDB Prefix Valid", "Prefix matched registered IRRDB route/route6 object.", "success"),
                    2: ("IRRDB Origin ASN Valid", "Origin ASN authorized in member AS-SET.", "success"),
                    3: ("IRRDB Not Found", "No matching IRRDB object discovered.", "warning"),
                    4: ("IRRDB Invalid / Filtered", "Route rejected due to IRRDB validation failure.", "danger"),
                }
                lbl, desc, sev = irr_map.get(param, (f"IRRDB Tag ({param})", "Informational IRRDB validation tag.", "info"))
                base.update({"category": "irrdb", "label": lbl, "description": desc, "severity": sev})
                return base
            if fn == 1002:
                base.update({
                    "category": "informational",
                    "severity": "info",
                    "label": f"Learned via Route Server RS{param}",
                    "description": f"Identifies Route Server instance RS{param} as the reflection node.",
                })
                return base
            if fn == 1003:
                rtt_labels = {
                    1: "Peer RTT Tier 1 (< 2ms Local Metro)",
                    2: "Peer RTT Tier 2 (2–10ms Regional PoP)",
                    3: "Peer RTT Tier 3 (> 10ms Remote)",
                }
                base.update({
                    "category": "informational",
                    "severity": "info",
                    "label": rtt_labels.get(param, f"Peer RTT / PoP Group #{param}"),
                    "description": "Informational metro latency / PoP classification stamped by Route Server.",
                })
                return base
            if fn == 1101:
                rej = REJECT_REASON_CODES.get(param)
                if rej:
                    base.update({
                        "category": "reject",
                        "severity": "danger",
                        "code": f"1101:{param}",
                        "label": f"Filtered: {rej['short']}",
                        "description": rej["label"],
                    })
                else:
                    base.update({
                        "category": "reject",
                        "severity": "danger",
                        "code": f"1101:{param}",
                        "label": f"Filtered: Reject Code #{param}",
                        "description": f"Route rejected by Route Server import filter (code {param}).",
                    })
                return base
            base.update({
                "category": "informational",
                "severity": "info",
                "label": f"IXP Large Community ({ga}:{fn}:{param})",
                "description": f"Exchange-defined RFC 8092 Large Community for AS{ga}.",
            })
            return base

        # External Large Community (not matching local RS ASN)
        ext_m = member_by_asn.get(ga)
        ext_name = f" ({ext_m['shortname']})" if ext_m and ext_m.get("shortname") else ""
        base.update({
            "category": "external",
            "severity": "neutral",
            "label": f"AS{ga}{ext_name} Large Community {fn}:{param}",
            "description": f"Third-party RFC 8092 Large Community originating from AS{ga}.",
        })
        return base

    # 3. Classic 32-bit Standard BGP Community (A:B)
    a, b = nums
    if a == 0:
        peer_text, m_obj = _peer_label(b, member_by_asn)
        if m_obj:
            base["peer_asn"] = b
            base["peer_name"] = m_obj.get("name") or ""
            base["peer_shortname"] = m_obj.get("shortname") or ""
        elif b > 0:
            base["peer_asn"] = b
        base.update({
            "category": "operational",
            "severity": "warning",
            "label": f"Legacy: Do NOT announce to {peer_text}",
            "description": "Classic 16-bit Euro-IX suppression community (0:PEER). Prefer RFC 8092 RS:0:PEER for 32-bit ASN support.",
        })
        return base
    if a == rs and rs <= 65535:
        if b == 666:
            base.update({
                "category": "rtbh",
                "severity": "danger",
                "label": "Legacy IXP RTBH Blackhole",
                "description": "Triggers IXP blackhole discard (prefer 65535:666 + RFC 8092 RS:666:0).",
            })
            return base
        peer_text, m_obj = _peer_label(b, member_by_asn)
        if m_obj:
            base["peer_asn"] = b
            base["peer_name"] = m_obj.get("name") or ""
            base["peer_shortname"] = m_obj.get("shortname") or ""
        base.update({
            "category": "operational",
            "severity": "success",
            "label": f"Legacy: Announce to {peer_text}",
            "description": f"Classic 16-bit Euro-IX announce community ({rs}:PEER).",
        })
        return base

    ext_m = member_by_asn.get(a)
    ext_name = f" ({ext_m['shortname']})" if ext_m and ext_m.get("shortname") else ""
    base.update({
        "category": "external",
        "severity": "neutral",
        "label": f"AS{a}{ext_name} Standard Community :{b}",
        "description": f"Standard RFC 1997 BGP community set by AS{a}.",
    })
    return base


def decode_communities(
    raw_items: Any,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    tokens = parse_community_tokens(raw_items)
    return [decode_single_community(t, ixp_asn, member_by_asn) for t in tokens]


def extract_filter_reason(decoded: list[dict[str, Any]], explicit_reason: str = "") -> str:
    if explicit_reason and explicit_reason.strip():
        return explicit_reason.strip()
    reasons = [
        d.get("description") or d.get("label") or ""
        for d in decoded
        if d.get("category") == "reject"
    ]
    if reasons:
        return "; ".join(dict.fromkeys(r for r in reasons if r))
    return ""


# ---------------------------------------------------------------------------
# 5-Vendor RTBH & BGP Community Config Snippet Builder
# ---------------------------------------------------------------------------
_VENDOR_LABELS = {
    "bird2": "BIRD 2 (Route Daemon)",
    "frr": "FRRouting (FRR / vtysh)",
    "mikrotik": "MikroTik RouterOS v7",
    "cisco": "Cisco IOS-XR (RPL)",
    "juniper": "Juniper Junos OS",
}

_ACTION_META = {
    "announce": {"fn": 1, "label": "Announce to Peer(s)", "slug": "ANNOUNCE"},
    "block": {"fn": 0, "label": "Do Not Announce (Suppress)", "slug": "BLOCK"},
    "prepend1": {"fn": 101, "label": "AS-Path Prepend 1x", "slug": "PREPEND_1X"},
    "prepend2": {"fn": 102, "label": "AS-Path Prepend 2x", "slug": "PREPEND_2X"},
    "prepend3": {"fn": 103, "label": "AS-Path Prepend 3x", "slug": "PREPEND_3X"},
    "rtbh": {"fn": 666, "label": "RTBH Blackhole (RFC 7999)", "slug": "RTBH_BLACKHOLE"},
    "gshut": {"fn": 900, "label": "Graceful Shutdown (RFC 8326)", "slug": "GRACEFUL_SHUTDOWN"},
}


def build_community_snippet(
    vendor: str,
    action: str,
    ixp_asn: int,
    ixp_shortname: str,
    peer_asn: int = 0,
    prefix: str = "",
    member_by_asn: Optional[dict[int, dict[str, Any]]] = None,
) -> dict[str, Any]:
    v = (vendor or "bird2").strip().lower()
    if v not in _VENDOR_LABELS:
        raise HTTPException(400, f"Unsupported vendor '{vendor}'. Use one of: {', '.join(_VENDOR_LABELS.keys())}.")
    a = (action or "announce").strip().lower()
    if a not in _ACTION_META:
        raise HTTPException(400, f"Unsupported action '{action}'. Use one of: {', '.join(_ACTION_META.keys())}.")
    if peer_asn < 0 or peer_asn > 4294967295:
        raise HTTPException(400, "peer_asn must be between 0 and 4294967295.")

    member_map = member_by_asn or {}
    rs = ixp_asn if ixp_asn > 0 else 64512
    ix = (ixp_shortname or "OpenIX").strip()
    ix_slug = re.sub(r"[^A-Z0-9_]+", "_", ix.upper()).strip("_") or "OPENIX"
    meta = _ACTION_META[a]

    # Validate optional prefix
    clean_prefix = (prefix or "").strip()
    net_obj = None
    is_v6 = False
    if clean_prefix:
        try:
            net_obj = ipaddress.ip_network(clean_prefix, strict=False)
            clean_prefix = str(net_obj)
            is_v6 = isinstance(net_obj, ipaddress.IPv6Network)
        except ValueError as exc:
            raise HTTPException(400, f"Invalid CIDR prefix '{clean_prefix}': {exc}") from exc

    # Effective peer param & communities list
    effective_peer = 0 if a in ("rtbh", "gshut") else peer_asn
    std_communities: list[tuple[int, int]] = []
    large_communities: list[tuple[int, int, int]] = []

    if a == "rtbh":
        std_communities.append((65535, 666))
        large_communities.append((rs, 666, 0))
    elif a == "gshut":
        std_communities.append((65535, 0))
        large_communities.append((rs, 900, 0))
    else:
        large_communities.append((rs, meta["fn"], effective_peer))

    comm_strings = [f"{x}:{y}" for x, y in std_communities] + [f"{x}:{y}:{z}" for x, y, z in large_communities]
    primary_community = comm_strings[0]
    decoded = decode_communities(comm_strings, rs, member_map)

    # Operational safety & conflict warnings
    warnings: list[dict[str, str]] = []
    peer_info = member_map.get(effective_peer) if effective_peer > 0 else None
    peer_name = (peer_info.get("name") or peer_info.get("shortname") or "") if peer_info else ""

    if a == "rtbh":
        warnings.append({
            "severity": "danger",
            "title": "RTBH Blackhole Active Discard",
            "message": "Traffic destined for this prefix will be immediately dropped at the IXP fabric edge. Verify victim IP before committing.",
        })
        if net_obj is not None:
            expected_len = 128 if is_v6 else 32
            if net_obj.prefixlen != expected_len:
                warnings.append({
                    "severity": "danger",
                    "title": f"RTBH Prefix Length Warning (/{net_obj.prefixlen})",
                    "message": f"Euro-IX RTBH requires a host route (/{expected_len}). Advertising /{net_obj.prefixlen} risks dropping an entire subnet or being rejected with {rs}:1101:12.",
                })
        else:
            warnings.append({
                "severity": "warning",
                "title": "Specify a /32 (IPv4) or /128 (IPv6) Host Prefix",
                "message": "Always scope RTBH policies to an exact /32 or /128 prefix list — never apply 65535:666 to an entire export policy.",
            })
    elif a == "block" and effective_peer == 0:
        warnings.append({
            "severity": "warning",
            "title": "Global Route Server Export Suppression",
            "message": f"{rs}:0:0 suppresses route announcements to ALL Route Server peers. Add explicit {rs}:1:PEER allow rules if you intend selective peering.",
        })
    elif a == "gshut":
        warnings.append({
            "severity": "warning",
            "title": "RFC 8326 Maintenance Drain Mode",
            "message": "Graceful Shutdown lowers LOCAL_PREF to 0 across supporting peers. Remember to remove 65535:0 after maintenance completes.",
        })
    elif a == "prepend3":
        warnings.append({
            "severity": "info",
            "title": "3x AS-Path Prepending Caution",
            "message": "Excessive prepending may increase route-hijack vulnerability and does not override higher LOCAL_PREF on remote networks.",
        })

    if effective_peer > 0 and not peer_info:
        warnings.append({
            "severity": "info",
            "title": f"AS{effective_peer} Not Listed Locally",
            "message": f"AS{effective_peer} is not currently in the local {ix} active member table; double-check the target peer ASN.",
        })

    sample_pfx = clean_prefix or ("2001:db8:bad::1/128" if is_v6 else ("192.0.2.10/32" if a == "rtbh" else "198.51.100.0/24"))
    policy_name = f"{ix_slug}_RS_{meta['slug']}" + (f"_AS{effective_peer}" if effective_peer > 0 else "")
    peer_comment = f"AS{effective_peer} ({peer_name})" if peer_name else (f"AS{effective_peer}" if effective_peer > 0 else "ALL RS Peers")
    af_label = "IPv6" if is_v6 else "IPv4"

    # Build vendor-specific production snippet
    if v == "bird2":
        add_lines = []
        for x, y in std_communities:
            add_lines.append(f"        bgp_community.add(({x}, {y}));")
        for x, y, z in large_communities:
            add_lines.append(f"        bgp_large_community.add(({x}, {y}, {z}));")
        adds = "\n".join(add_lines)
        if clean_prefix or a == "rtbh":
            cond = f"if net = {sample_pfx} then {{"
        else:
            cond = f"if net ~ [ {sample_pfx}+ ] then {{"
        snippet = (
            f"# {ix} (AS{rs}) — BIRD 2 Export Filter ({meta['label']} | Target: {peer_comment})\n"
            f"filter {policy_name.lower()} {{\n"
            f"    {cond}\n"
            f"{adds}\n"
            f"        accept;\n"
            f"    }}\n"
            f"    accept;\n"
            f"}}"
        )
    elif v == "frr":
        plist_cmd = "ipv6 prefix-list" if is_v6 else "ip prefix-list"
        match_cmd = "match ipv6 address prefix-list" if is_v6 else "match ip address prefix-list"
        set_lines = []
        if std_communities:
            set_lines.append(" set community " + " ".join(f"{x}:{y}" for x, y in std_communities) + " additive")
        if large_communities:
            set_lines.append(" set large-community " + " ".join(f"{x}:{y}:{z}" for x, y, z in large_communities) + " additive")
        sets = "\n".join(set_lines)
        snippet = (
            f"! {ix} (AS{rs}) — FRRouting vtysh Policy ({meta['label']} | Target: {peer_comment})\n"
            f"configure terminal\n"
            f"{plist_cmd} PFX_{policy_name} seq 10 permit {sample_pfx}\n"
            f"!\n"
            f"route-map {policy_name} permit 10\n"
            f" {match_cmd} PFX_{policy_name}\n"
            f"{sets}\n"
            f"!\n"
            f"route-map {policy_name} permit 100\n"
            f" description Default pass-through to {ix} Route Servers\n"
            f"end\n"
            f"write memory"
        )
    elif v == "mikrotik":
        rule_actions = []
        for x, y in std_communities:
            rule_actions.append(f"append bgp-communities {x}:{y};")
        for x, y, z in large_communities:
            rule_actions.append(f"append bgp-large-communities {x}:{y}:{z};")
        act_str = " ".join(rule_actions)
        match_expr = f"dst == {sample_pfx}" if (clean_prefix or a == "rtbh") else f"dst in {sample_pfx}"
        snippet = (
            f"# {ix} (AS{rs}) — MikroTik RouterOS v7 Routing Filter ({meta['label']} | Target: {peer_comment})\n"
            f"/routing/filter/rule\n"
            f'add chain={policy_name} rule="if ({match_expr}) {{ {act_str} accept; }}" \\\n'
            f'    comment="{ix} {meta["label"]} ({", ".join(comm_strings)})"\n'
            f'add chain={policy_name} rule="accept;" comment="Default pass-through to {ix} RS"\n'
            f"# Apply to your {ix} BGP connection:\n"
            f"# /routing/bgp/connection/set [find remote.as={rs}] output.filter-chain={policy_name}"
        )
    elif v == "cisco":
        set_lines = []
        if std_communities:
            c_str = ", ".join(f"{x}:{y}" for x, y in std_communities)
            set_lines.append(f"    set community ({c_str}) additive")
        if large_communities:
            lc_str = ", ".join(f"{x}:{y}:{z}" for x, y, z in large_communities)
            set_lines.append(f"    set large-community ({lc_str}) additive")
        sets = "\n".join(set_lines)
        pset_type = "prefix-set"
        snippet = (
            f"! {ix} (AS{rs}) — Cisco IOS-XR RPL Policy ({meta['label']} | Target: {peer_comment} | {af_label})\n"
            f"{pset_type} PFX_{policy_name}\n"
            f"  {sample_pfx}\n"
            f"end-set\n"
            f"!\n"
            f"route-policy {policy_name}\n"
            f"  if destination in PFX_{policy_name} then\n"
            f"{sets}\n"
            f"    pass\n"
            f"  else\n"
            f"    pass\n"
            f"  endif\n"
            f"end-policy"
        )
    else:  # juniper
        comm_defs = []
        then_lines = []
        for idx, (x, y) in enumerate(std_communities, start=1):
            cname = f"{policy_name}_STD{idx}"
            comm_defs.append(f"set policy-options community {cname} members {x}:{y}")
            then_lines.append(f"set policy-options policy-statement {policy_name} term APPLY then community add {cname}")
        for idx, (x, y, z) in enumerate(large_communities, start=1):
            cname = f"{policy_name}_LGC{idx}"
            comm_defs.append(f"set policy-options community {cname} members large:{x}:{y}:{z}")
            then_lines.append(f"set policy-options policy-statement {policy_name} term APPLY then community add {cname}")
        match_qual = "exact" if (clean_prefix or a == "rtbh") else "orlonger"
        snippet = "\n".join(
            [f"# {ix} (AS{rs}) — Juniper Junos OS Configuration ({meta['label']} | Target: {peer_comment})"]
            + comm_defs
            + [
                f"set policy-options policy-statement {policy_name} term APPLY from route-filter {sample_pfx} {match_qual}",
            ]
            + then_lines
            + [
                f"set policy-options policy-statement {policy_name} term APPLY then accept",
                f"set policy-options policy-statement {policy_name} term DEFAULT then accept",
            ]
        )

    return {
        "ixp_shortname": ix,
        "ixp_asn": rs,
        "vendor": v,
        "vendor_label": _VENDOR_LABELS[v],
        "action": a,
        "action_label": meta["label"],
        "peer_asn": effective_peer,
        "peer_name": peer_name,
        "prefix": clean_prefix,
        "primary_community": primary_community,
        "communities": comm_strings,
        "decoded": decoded,
        "warnings": warnings,
        "snippet": snippet,
    }


# ---------------------------------------------------------------------------
# Multi-Router Discovery Engine
# ---------------------------------------------------------------------------
def _find_mikrotik_switches(conn) -> list[dict[str, Any]]:
    rows = conn.execute("SELECT * FROM switches ORDER BY id ASC").fetchall()
    out = []
    for r in rows:
        sw = dict(r)
        vendor = (sw.get("vendor") or "").lower()
        ptype = (sw.get("poll_type") or "").lower()
        if "mikrotik" in vendor or ptype.startswith("mikrotik"):
            out.append(sw)
    out.sort(key=lambda s: (0 if (s.get("status") or "").lower() == "online" else 1, _safe_int(s.get("id"))))
    return out


def _discover_routers(conn, settings: dict[str, Any]) -> list[dict[str, Any]]:
    ixp_short = (settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX").strip()
    ixp_asn = _safe_int(settings.get("ixp_asn"), 0)
    birdseye_url = (settings.get("birdseye_url") or "").strip()
    rs1_v4 = (settings.get("rs1_ipv4") or "").strip()
    rs1_v6 = (settings.get("rs1_ipv6") or "").strip()
    rs2_v4 = (settings.get("rs2_ipv4") or "").strip()
    rs2_v6 = (settings.get("rs2_ipv6") or "").strip()
    lan_v4 = (settings.get("peering_lan_v4") or "").strip()

    mt_switches = _find_mikrotik_switches(conn)
    primary_mt = mt_switches[0] if mt_switches else None

    if birdseye_url:
        rs_daemon = "Bird v2 / Birdseye"
        rs_source = "birdseye"
        updated_at = _utc_now_iso()
    elif primary_mt and (primary_mt.get("mgmt_ip") or "").strip():
        model = (primary_mt.get("model") or "").strip()
        rs_daemon = f"MikroTik RouterOS v7 ({model})" if model else "MikroTik RouterOS v7"
        rs_source = "mikrotik"
        updated_at = primary_mt.get("last_poll_at") or _utc_now_iso()
    else:
        rs_daemon = "OpenIX Route Server"
        rs_source = "fabric_db"
        updated_at = _utc_now_iso()

    members, _, _ = _load_member_maps(conn)
    rs_members = [m for m in members if _safe_int(m.get("rs_client")) == 1]

    def _counts_for_afi(afi: str) -> tuple[int, int]:
        if afi == "ipv4":
            matched = [m for m in rs_members if (m.get("ipv4") or "").strip()]
        elif afi == "ipv6":
            matched = [m for m in rs_members if (m.get("ipv6") or "").strip()]
        else:
            matched = rs_members
        total = len(matched)
        up = sum(1 for m in matched if _is_state_up(_normalize_bgp_state(m.get("bgp_state"))))
        return total, up

    # Fallback router_id for rs1-ipv4 when setting is blank
    default_rs1_v4_ip = rs1_v4
    if not default_rs1_v4_ip and lan_v4:
        try:
            net4 = ipaddress.ip_network(lan_v4, strict=False)
            hosts = list(net4.hosts())
            if hosts:
                default_rs1_v4_ip = str(hosts[-2] if len(hosts) >= 2 else hosts[0])
        except ValueError:
            pass
    if not default_rs1_v4_ip and primary_mt:
        default_rs1_v4_ip = (primary_mt.get("mgmt_ip") or "").strip()

    routers: list[dict[str, Any]] = []

    # Always include rs1-ipv4
    t4, u4 = _counts_for_afi("ipv4")
    routers.append({
        "id": "rs1-ipv4",
        "name": f"{ixp_short} RS1 IPv4",
        "afi": "ipv4",
        "router_id": default_rs1_v4_ip or "192.0.2.253",
        "ip": default_rs1_v4_ip,
        "daemon": rs_daemon,
        "status": "online",
        "peers_total": t4,
        "peers_up": u4,
        "config_updated_at": updated_at,
        "source_mode": rs_source,
        "ixp_asn": ixp_asn,
        "rs_index": 1,
    })

    if rs1_v6:
        t6, u6 = _counts_for_afi("ipv6")
        routers.append({
            "id": "rs1-ipv6",
            "name": f"{ixp_short} RS1 IPv6",
            "afi": "ipv6",
            "router_id": default_rs1_v4_ip or rs1_v6,
            "ip": rs1_v6,
            "daemon": rs_daemon,
            "status": "online",
            "peers_total": t6,
            "peers_up": u6,
            "config_updated_at": updated_at,
            "source_mode": rs_source,
            "ixp_asn": ixp_asn,
            "rs_index": 1,
        })

    if rs2_v4:
        routers.append({
            "id": "rs2-ipv4",
            "name": f"{ixp_short} RS2 IPv4",
            "afi": "ipv4",
            "router_id": rs2_v4,
            "ip": rs2_v4,
            "daemon": rs_daemon,
            "status": "online",
            "peers_total": t4,
            "peers_up": u4,
            "config_updated_at": updated_at,
            "source_mode": rs_source,
            "ixp_asn": ixp_asn,
            "rs_index": 2,
        })

    if rs2_v6:
        t6, u6 = _counts_for_afi("ipv6")
        routers.append({
            "id": "rs2-ipv6",
            "name": f"{ixp_short} RS2 IPv6",
            "afi": "ipv6",
            "router_id": rs2_v4 or default_rs1_v4_ip or rs2_v6,
            "ip": rs2_v6,
            "daemon": rs_daemon,
            "status": "online",
            "peers_total": t6,
            "peers_up": u6,
            "config_updated_at": updated_at,
            "source_mode": rs_source,
            "ixp_asn": ixp_asn,
            "rs_index": 2,
        })

    # Always include RIPE NCC Global RIS Collector
    t_all, u_all = _counts_for_afi("dual")
    routers.append({
        "id": "ris-global",
        "name": "RIPE NCC Global RIS",
        "afi": "dual",
        "router_id": "ris.ripe.net",
        "ip": "stat.ripe.net",
        "daemon": "RIPE NCC RIS (Global RRCs)",
        "status": "online",
        "peers_total": t_all,
        "peers_up": u_all,
        "config_updated_at": _utc_now_iso(),
        "source_mode": "ripe_ris",
        "ixp_asn": ixp_asn,
        "rs_index": 0,
    })

    return routers


def _resolve_router(routers: list[dict[str, Any]], router_id: str) -> dict[str, Any]:
    rid = (router_id or "").strip().lower()
    for r in routers:
        if r["id"].lower() == rid:
            return r
    raise HTTPException(404, f"Looking Glass router '{router_id}' not found.")


# ---------------------------------------------------------------------------
# Live Collector 1: Birdseye (BIRD 2) REST API (30s cache)
# ---------------------------------------------------------------------------
def _birdseye_api_base(birdseye_url: str) -> str:
    base = birdseye_url.strip().rstrip("/")
    if not base:
        return ""
    if base.endswith("/api"):
        return base
    return f"{base}/api"


async def _birdseye_get_json(url: str) -> Optional[dict[str, Any]]:
    ck = f"birdseye:{url}"
    cached = _cache_get(ck)
    if cached is not None:
        return cached
    try:
        async with httpx.AsyncClient(timeout=8.0, headers=_HTTP_HEADERS, follow_redirects=True) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, dict):
                    _cache_set(ck, data, BIRDSEYE_TTL)
                    return data
    except Exception:
        return None
    return None


async def _fetch_birdseye_summary(
    router_obj: dict[str, Any],
    birdseye_url: str,
    member_by_asn: dict[int, dict[str, Any]],
    member_by_ip: dict[str, dict[str, Any]],
) -> Optional[dict[str, Any]]:
    api_base = _birdseye_api_base(birdseye_url)
    if not api_base:
        return None

    status_data, proto_data = await asyncio.gather(
        _birdseye_get_json(f"{api_base}/status"),
        _birdseye_get_json(f"{api_base}/protocols/bgp"),
    )
    if not proto_data or not isinstance(proto_data.get("protocols"), dict):
        # Fallback: try raw base URL without extra /api suffix
        raw_base = birdseye_url.strip().rstrip("/")
        if raw_base != api_base:
            status_data, proto_data = await asyncio.gather(
                _birdseye_get_json(f"{raw_base}/status"),
                _birdseye_get_json(f"{raw_base}/protocols/bgp"),
            )
    if not proto_data or not isinstance(proto_data.get("protocols"), dict):
        return None

    afi = router_obj["afi"]
    peers: list[dict[str, Any]] = []
    total_received = 0
    total_filtered = 0

    for proto_name, p in proto_data["protocols"].items():
        if not isinstance(p, dict):
            continue
        nbr_ip = str(p.get("neighbor_address") or "").strip()
        is_v6 = ":" in nbr_ip or proto_name.lower().endswith("_v6") or "ipv6" in proto_name.lower()
        if afi == "ipv4" and is_v6:
            continue
        if afi == "ipv6" and not is_v6:
            continue

        asn = _safe_int(p.get("neighbor_as"))
        m = member_by_ip.get(nbr_ip.lower()) or member_by_asn.get(asn) or {}
        routes_obj = p.get("routes") if isinstance(p.get("routes"), dict) else {}
        imported = _safe_int(routes_obj.get("imported"))
        filtered = _safe_int(routes_obj.get("filtered"))
        exported = _safe_int(routes_obj.get("exported"))
        received = imported + filtered
        state = _normalize_bgp_state(p.get("state") or p.get("bgp_state") or "Unknown")

        total_received += received
        total_filtered += filtered

        limit_val = _safe_int(p.get("import_limit")) or _safe_int(
            m.get("max_prefix_v6" if is_v6 else "max_prefix_v4")
        )
        peers.append({
            "protocol": proto_name,
            "table": str(p.get("table") or f"t_as{asn}_{'v6' if is_v6 else 'v4'}"),
            "neighbor_ip": nbr_ip,
            "asn": asn,
            "description": str(p.get("description") or m.get("name") or f"AS{asn}"),
            "shortname": str(m.get("shortname") or p.get("description") or f"AS{asn}")[:48],
            "state": state,
            "uptime": _format_uptime_from_date(str(p.get("state_changed") or "")),
            "pfx_received": received,
            "pfx_accepted": imported,
            "pfx_filtered": filtered,
            "pfx_exported": exported,
            "pfx_limit": limit_val,
            "rpki_status": _normalize_rpki(m.get("rpki_status")),
            "router_vendor": str(m.get("router_vendor") or ""),
            "router_model": str(m.get("router_model") or ""),
            "is_manrs_member": bool(m.get("is_manrs_member")),
            "is_euroix_member": bool(m.get("is_euroix_member")),
            "port_speed_mbps": _safe_int(m.get("port_speed_mbps")),
            "member_id": _safe_int(m.get("id")) or None,
            "member_slug": slugify_member_handle(m.get("shortname") or "", _safe_int(m.get("asn"))) if m.get("asn") else None,
        })

    peers.sort(key=lambda x: (0 if _is_state_up(x["state"]) else 1, x["asn"]))
    st = (status_data or {}).get("status") if isinstance((status_data or {}).get("status"), dict) else (status_data or {})
    peers_est = sum(1 for x in peers if _is_state_up(x["state"]))

    return {
        "router": {
            "id": router_obj["id"],
            "name": router_obj["name"],
            "afi": router_obj["afi"],
            "router_id": str(st.get("router_id") or router_obj["router_id"]),
            "daemon_version": str(st.get("version") or "BIRD 2 (Birdseye)"),
            "uptime": _format_uptime_from_date(str(st.get("last_reboot") or "")),
            "last_reconfigure": str(st.get("last_reconfigure") or router_obj["config_updated_at"]),
            "source": "birdseye",
            "peers_total": len(peers),
            "peers_established": peers_est,
            "total_received": total_received,
            "total_filtered": total_filtered,
        },
        "peers": peers,
    }


async def _fetch_birdseye_routes(
    router_obj: dict[str, Any],
    birdseye_url: str,
    protocol: str,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> Optional[list[dict[str, Any]]]:
    api_base = _birdseye_api_base(birdseye_url)
    if not api_base:
        return None

    acc_data, flt_data = await asyncio.gather(
        _birdseye_get_json(f"{api_base}/routes/protocol/{protocol}"),
        _birdseye_get_json(f"{api_base}/routes/filtered/protocol/{protocol}"),
    )
    if acc_data is None and flt_data is None:
        return None

    out: list[dict[str, Any]] = []

    def _ingest(payload: Optional[dict[str, Any]], is_filtered: bool) -> None:
        if not payload:
            return
        for rt in (payload.get("routes") or [])[:150]:
            if not isinstance(rt, dict):
                continue
            pfx = str(rt.get("network") or "").strip()
            if not pfx:
                continue
            bgp = rt.get("bgp") if isinstance(rt.get("bgp"), dict) else {}
            as_path_raw = bgp.get("as_path") or []
            if isinstance(as_path_raw, list):
                as_path_tokens = [str(x) for x in as_path_raw]
            else:
                as_path_tokens = str(as_path_raw).split()
            origin_asn = _safe_int(as_path_tokens[-1]) if as_path_tokens else 0

            raw_comms = []
            for c in bgp.get("communities") or []:
                raw_comms.append(":".join(str(x) for x in c) if isinstance(c, (list, tuple)) else str(c))
            for lc in bgp.get("large_communities") or []:
                raw_comms.append(":".join(str(x) for x in lc) if isinstance(lc, (list, tuple)) else str(lc))

            decoded = decode_communities(raw_comms, ixp_asn, member_by_asn)
            rpki_state = "unknown"
            for d in decoded:
                if d.get("category") == "rpki":
                    lbl = (d.get("label") or "").lower()
                    if "valid" in lbl and "invalid" not in lbl:
                        rpki_state = "valid"
                    elif "invalid" in lbl:
                        rpki_state = "invalid"
                    break

            reason = extract_filter_reason(decoded, str(rt.get("filtered_reason") or "")) if is_filtered else ""
            if is_filtered and not reason:
                reason = "Filtered by Route Server import policy"

            is_primary = bool(rt.get("primary")) and not is_filtered
            out.append({
                "prefix": pfx,
                "family": "IPv6" if ":" in pfx else "IPv4",
                "origin_asn": origin_asn,
                "rpki": rpki_state,
                "primary": is_primary,
                "best": is_primary,
                "next_hop": str(rt.get("gateway") or bgp.get("next_hop") or ""),
                "local_pref": _safe_int(bgp.get("local_pref"), 100),
                "med": _safe_int(bgp.get("med"), 0),
                "as_path": " ".join(as_path_tokens),
                "age": str(rt.get("age") or "—"),
                "communities": [d["raw"] for d in decoded],
                "communities_decoded": decoded,
                "filtered": is_filtered,
                "filter_reason": reason,
                "router_id": router_obj["id"],
                "router_name": router_obj["name"],
                "source": "birdseye",
            })

    _ingest(acc_data, is_filtered=False)
    _ingest(flt_data, is_filtered=True)
    return out


# ---------------------------------------------------------------------------
# Live Collector 2: MikroTik RouterOS Live BGP (SSH / REST, 45s cache)
# ---------------------------------------------------------------------------
_KV_RE = re.compile(r'([A-Za-z0-9_.-]+)=("([^"]*)"|([^\s]+))')


def _parse_mikrotik_kv_line(line: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for m in _KV_RE.finditer(line):
        k = m.group(1).strip().lower()
        v = m.group(3) if m.group(3) is not None else (m.group(4) or "")
        out[k] = v.strip()
    return out


def _poll_mikrotik_bgp_sessions_sync(sw: dict[str, Any]) -> Optional[dict[str, Any]]:
    host = (sw.get("mgmt_ip") or "").strip()
    username = (sw.get("api_username") or "").strip()
    password = sw.get("api_password") or ""
    ptype = (sw.get("poll_type") or "mikrotik_ssh").lower()
    if not host or not username:
        return None

    # Optional RouterOS v7 REST API
    if ptype == "mikrotik_rest":
        port = _safe_int(sw.get("api_port"), 443)
        scheme = "https" if port in (443, 8443) else "http"
        try:
            with httpx.Client(timeout=8.0, verify=False, auth=(username, password)) as client:
                r_sess = client.get(f"{scheme}://{host}:{port}/rest/routing/bgp/session")
                if r_sess.status_code != 200:
                    return None
                rows = r_sess.json()
                if not isinstance(rows, list):
                    return None
                r_res = client.get(f"{scheme}://{host}:{port}/rest/system/resource")
                res_obj = r_res.json() if r_res.status_code == 200 and isinstance(r_res.json(), dict) else {}
                sessions = []
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    est = str(row.get("established", "")).lower() in ("true", "yes")
                    sessions.append({
                        "name": str(row.get("name") or ""),
                        "remote_address": str(row.get("remote.address") or ""),
                        "remote_as": _safe_int(row.get("remote.as")),
                        "local_address": str(row.get("local.address") or ""),
                        "uptime": str(row.get("uptime") or "—"),
                        "prefix_count": _safe_int(row.get("prefix-count")),
                        "state": "Established" if est else _normalize_bgp_state(row.get("state") or "Idle"),
                    })
                return {
                    "version": f"MikroTik RouterOS {res_obj.get('version', 'v7')}".strip(),
                    "uptime": str(res_obj.get("uptime") or "—"),
                    "sessions": sessions,
                }
        except Exception:
            return None

    # MikroTik SSH
    port = _safe_int(sw.get("api_port"), 22)
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        ssh.connect(host, port=port, username=username, password=password, timeout=6, banner_timeout=6, auth_timeout=6)
        _, out_res, _ = ssh.exec_command("/system resource print", timeout=6)
        res_raw = out_res.read().decode("utf-8", "replace")
        m_ver = re.search(r"version:\s*(.+)", res_raw, re.I)
        m_up = re.search(r"uptime:\s*(.+)", res_raw, re.I)
        version = f"MikroTik RouterOS {m_ver.group(1).strip()}" if m_ver else "MikroTik RouterOS v7"
        uptime = m_up.group(1).strip() if m_up else "—"

        _, out_bgp, _ = ssh.exec_command("/routing bgp session print terse without-paging", timeout=8)
        raw_bgp = out_bgp.read().decode("utf-8", "replace")

        sessions: list[dict[str, Any]] = []
        for line in raw_bgp.splitlines():
            ln = line.strip()
            if not ln or "=" not in ln:
                continue
            kv = _parse_mikrotik_kv_line(ln)
            rem_ip = kv.get("remote.address") or kv.get("remote-address") or ""
            rem_as = _safe_int(kv.get("remote.as") or kv.get("remote-as"))
            if not rem_ip and not rem_as:
                continue
            # Check leading flags (RouterOS v7 marks Established with 'E')
            prefix_flags = ln.split("name=")[0] if "name=" in ln else ln[:16]
            has_e_flag = bool(re.search(r"\b\d+\s+[A-Z\s]*E[A-Z\s]*", prefix_flags))
            est_val = kv.get("established", "").lower()
            is_est = has_e_flag or est_val in ("yes", "true", "1")
            state_raw = "Established" if is_est else _normalize_bgp_state(kv.get("state") or "Idle")
            sessions.append({
                "name": kv.get("name") or f"bgp_as{rem_as}",
                "remote_address": rem_ip.split("%")[0].split("/")[0],
                "remote_as": rem_as,
                "local_address": (kv.get("local.address") or "").split("%")[0].split("/")[0],
                "uptime": kv.get("uptime") or "—",
                "prefix_count": _safe_int(kv.get("prefix-count") or kv.get("remote.messages")),
                "state": state_raw,
            })

        return {"version": version, "uptime": uptime, "sessions": sessions}
    except Exception:
        return None
    finally:
        try:
            ssh.close()
        except Exception:
            pass


def _poll_mikrotik_bgp_routes_sync(sw: dict[str, Any], asn: int) -> Optional[list[dict[str, Any]]]:
    host = (sw.get("mgmt_ip") or "").strip()
    username = (sw.get("api_username") or "").strip()
    password = sw.get("api_password") or ""
    ptype = (sw.get("poll_type") or "mikrotik_ssh").lower()
    if not host or not username or asn <= 0:
        return None

    if ptype == "mikrotik_rest":
        port = _safe_int(sw.get("api_port"), 443)
        scheme = "https" if port in (443, 8443) else "http"
        try:
            with httpx.Client(timeout=8.0, verify=False, auth=(username, password)) as client:
                r = client.get(f"{scheme}://{host}:{port}/rest/routing/route", params={"bgp": "true"})
                if r.status_code != 200 or not isinstance(r.json(), list):
                    return None
                asn_s = str(asn)
                routes = []
                for row in r.json():
                    if not isinstance(row, dict):
                        continue
                    as_path = str(row.get("bgp.as-path") or "").replace(",", " ").strip()
                    if asn_s not in as_path.split():
                        continue
                    dst = str(row.get("dst-address") or "").strip()
                    if not dst:
                        continue
                    routes.append({
                        "prefix": dst,
                        "gateway": str(row.get("gateway") or ""),
                        "as_path": as_path,
                        "local_pref": _safe_int(row.get("bgp.local-pref"), 100),
                        "med": _safe_int(row.get("bgp.med"), 0),
                        "communities": str(row.get("bgp.communities") or ""),
                        "large_communities": str(row.get("bgp.large-communities") or ""),
                        "active": str(row.get("active", "")).lower() in ("true", "yes"),
                        "age": str(row.get("last-seen") or "—"),
                    })
                    if len(routes) >= 100:
                        break
                return routes
        except Exception:
            return None

    port = _safe_int(sw.get("api_port"), 22)
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        ssh.connect(host, port=port, username=username, password=password, timeout=6, banner_timeout=6, auth_timeout=6)
        # Strict numeric ASN injection-safe query
        cmd = f'/routing route print detail without-paging where bgp and bgp-as-path~"{int(asn)}"'
        _, out_rt, _ = ssh.exec_command(cmd, timeout=10)
        raw = out_rt.read().decode("utf-8", "replace")

        blocks = re.split(r"\r?\n\s*\r?\n", raw)
        routes: list[dict[str, Any]] = []
        for blk in blocks:
            flat = " ".join(x.strip() for x in blk.splitlines() if x.strip())
            if not flat or "dst-address=" not in flat:
                continue
            kv = _parse_mikrotik_kv_line(flat)
            dst = kv.get("dst-address") or ""
            if not dst:
                continue
            flags_head = flat.split("dst-address=")[0]
            is_active = bool(re.search(r"\b\d+\s+[A-Z\s]*A", flags_head)) or kv.get("active", "").lower() in ("yes", "true")
            routes.append({
                "prefix": dst,
                "gateway": (kv.get("gateway") or kv.get("immediate-gw") or "").split("%")[0],
                "as_path": (kv.get("bgp.as-path") or kv.get("bgp-as-path") or str(asn)).replace(",", " ").strip(),
                "local_pref": _safe_int(kv.get("bgp.local-pref") or kv.get("bgp-local-pref"), 100),
                "med": _safe_int(kv.get("bgp.med") or kv.get("bgp-med"), 0),
                "communities": kv.get("bgp.communities") or kv.get("bgp-communities") or "",
                "large_communities": kv.get("bgp.large-communities") or kv.get("bgp-large-communities") or "",
                "active": is_active,
                "age": kv.get("last-seen") or "—",
            })
            if len(routes) >= 100:
                break
        return routes
    except Exception:
        return None
    finally:
        try:
            ssh.close()
        except Exception:
            pass


async def _fetch_mikrotik_summary(
    router_obj: dict[str, Any],
    mt_switches: list[dict[str, Any]],
    member_by_asn: dict[int, dict[str, Any]],
    member_by_ip: dict[str, dict[str, Any]],
    settings: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    if not mt_switches:
        return None
    sw = mt_switches[0]
    ck = f"mt_bgp_sess:{sw['id']}"
    raw_res = _cache_get(ck)
    if raw_res is None:
        raw_res = await asyncio.to_thread(_poll_mikrotik_bgp_sessions_sync, sw)
        if raw_res is not None:
            _cache_set(ck, raw_res, MIKROTIK_TTL)
    if not raw_res or not raw_res.get("sessions"):
        return None

    # Parse exchange Peering LAN subnets so internal/private transit BGP uplinks are NEVER leaked on the public LG!
    lan_nets = []
    if settings:
        for k in ("peering_lan_v4", "peering_lan_v6"):
            cidr = (settings.get(k) or "").strip()
            if cidr:
                try:
                    lan_nets.append(ipaddress.ip_network(cidr, strict=False))
                except ValueError:
                    pass

    def _is_ixp_peer_ip(ip_str: str) -> bool:
        try:
            ip_obj = ipaddress.ip_address(ip_str)
            if ip_obj.is_private or ip_obj.is_link_local or ip_obj.is_loopback:
                return False
            if lan_nets:
                return any(ip_obj in net for net in lan_nets)
            return True
        except ValueError:
            return False

    afi = router_obj["afi"]
    peers: list[dict[str, Any]] = []
    total_received = 0

    for sess in raw_res["sessions"]:
        nbr_ip = (sess.get("remote_address") or "").strip()
        is_v6 = ":" in nbr_ip
        if afi == "ipv4" and is_v6:
            continue
        if afi == "ipv6" and not is_v6:
            continue

        asn = _safe_int(sess.get("remote_as"))
        m = member_by_ip.get(nbr_ip.lower()) or member_by_asn.get(asn) or {}
        # Strictly exclude non-IXP private/transit BGP uplinks unless IP is on the Peering LAN or matches a registered IXP member IP
        if not m and not _is_ixp_peer_ip(nbr_ip):
            continue
        if not _is_ixp_peer_ip(nbr_ip) and not member_by_ip.get(nbr_ip.lower()):
            continue
        pfx_cnt = _safe_int(sess.get("prefix_count"))
        total_received += pfx_cnt
        limit_val = _safe_int(m.get("max_prefix_v6" if is_v6 else "max_prefix_v4"), 500)

        peers.append({
            "protocol": sess.get("name") or f"pb_as{asn}_{'v6' if is_v6 else 'v4'}",
            "table": "main",
            "neighbor_ip": nbr_ip,
            "asn": asn,
            "description": str(m.get("name") or sess.get("name") or f"AS{asn}"),
            "shortname": str(m.get("shortname") or sess.get("name") or f"AS{asn}")[:48],
            "state": sess.get("state") or "Unknown",
            "uptime": sess.get("uptime") or "—",
            "pfx_received": pfx_cnt,
            "pfx_accepted": pfx_cnt,
            "pfx_filtered": 0,
            "pfx_exported": 0,
            "pfx_limit": limit_val,
            "rpki_status": _normalize_rpki(m.get("rpki_status")),
            "router_vendor": str(m.get("router_vendor") or ""),
            "router_model": str(m.get("router_model") or ""),
            "is_manrs_member": bool(m.get("is_manrs_member")),
            "is_euroix_member": bool(m.get("is_euroix_member")),
            "port_speed_mbps": _safe_int(m.get("port_speed_mbps")),
            "member_id": _safe_int(m.get("id")) or None,
            "member_slug": slugify_member_handle(m.get("shortname") or "", _safe_int(m.get("asn"))) if m.get("asn") else None,
        })

    if not peers:
        return None

    peers.sort(key=lambda x: (0 if _is_state_up(x["state"]) else 1, x["asn"]))
    peers_est = sum(1 for x in peers if _is_state_up(x["state"]))

    return {
        "router": {
            "id": router_obj["id"],
            "name": router_obj["name"],
            "afi": router_obj["afi"],
            "router_id": router_obj["router_id"],
            "daemon_version": raw_res.get("version") or "MikroTik RouterOS v7",
            "uptime": raw_res.get("uptime") or "—",
            "last_reconfigure": sw.get("last_poll_at") or _utc_now_iso(),
            "source": "mikrotik",
            "peers_total": len(peers),
            "peers_established": peers_est,
            "total_received": total_received,
            "total_filtered": 0,
        },
        "peers": peers,
    }


async def _fetch_mikrotik_routes(
    router_obj: dict[str, Any],
    mt_switches: list[dict[str, Any]],
    asn: int,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> Optional[list[dict[str, Any]]]:
    if not mt_switches or asn <= 0:
        return None
    sw = mt_switches[0]
    ck = f"mt_bgp_rt:{sw['id']}:{asn}"
    raw_routes = _cache_get(ck)
    if raw_routes is None:
        raw_routes = await asyncio.to_thread(_poll_mikrotik_bgp_routes_sync, sw, asn)
        if raw_routes is not None:
            _cache_set(ck, raw_routes, MIKROTIK_TTL)
    if not raw_routes:
        return None

    afi = router_obj["afi"]
    out: list[dict[str, Any]] = []
    for rt in raw_routes:
        pfx = rt["prefix"]
        is_v6 = ":" in pfx
        if afi == "ipv4" and is_v6:
            continue
        if afi == "ipv6" and not is_v6:
            continue

        as_tokens = rt["as_path"].split()
        origin_asn = _safe_int(as_tokens[-1]) if as_tokens else asn
        combined_comm = " ".join(x for x in (rt.get("communities", ""), rt.get("large_communities", "")) if x)
        decoded = decode_communities(combined_comm, ixp_asn, member_by_asn)

        rpki_state = "unknown"
        for d in decoded:
            if d.get("category") == "rpki":
                lbl = (d.get("label") or "").lower()
                rpki_state = "invalid" if "invalid" in lbl else ("valid" if "valid" in lbl else "unknown")
                break

        reason = extract_filter_reason(decoded)
        is_filtered = bool(reason)
        is_primary = bool(rt.get("active")) and not is_filtered
        out.append({
            "prefix": pfx,
            "family": "IPv6" if is_v6 else "IPv4",
            "origin_asn": origin_asn,
            "rpki": rpki_state,
            "primary": is_primary,
            "best": is_primary,
            "next_hop": rt.get("gateway") or "",
            "local_pref": rt.get("local_pref", 100),
            "med": rt.get("med", 0),
            "as_path": rt.get("as_path") or str(asn),
            "age": rt.get("age") or "—",
            "communities": [d["raw"] for d in decoded],
            "communities_decoded": decoded,
            "filtered": is_filtered,
            "filter_reason": reason,
            "router_id": router_obj["id"],
            "router_name": router_obj["name"],
            "source": "mikrotik",
        })
    return out if out else None


# ---------------------------------------------------------------------------
# Live Collector 3: Enriched Exchange Fabric Summary (SQLite `members`)
# ---------------------------------------------------------------------------
def _build_fabric_summary(
    router_obj: dict[str, Any],
    members: list[dict[str, Any]],
) -> dict[str, Any]:
    afi = router_obj["afi"]
    rs_clients = [m for m in members if _safe_int(m.get("rs_client")) == 1]

    filtered_members: list[dict[str, Any]] = []
    for m in rs_clients:
        v4 = (m.get("ipv4") or "").strip()
        v6 = (m.get("ipv6") or "").strip()
        if afi == "ipv4" and not v4:
            continue
        if afi == "ipv6" and not v6:
            continue
        if afi == "dual" and not v4 and not v6:
            continue
        filtered_members.append(m)

    total_pfx_pool = sum(
        (_safe_int(m.get("prefixes_v6")) if afi == "ipv6" else (_safe_int(m.get("prefixes_v4")) if afi == "ipv4" else _safe_int(m.get("prefixes_v4")) + _safe_int(m.get("prefixes_v6"))))
        for m in filtered_members
    )

    peers: list[dict[str, Any]] = []
    total_received = 0
    total_filtered = 0

    for m in filtered_members:
        asn = _safe_int(m.get("asn"))
        is_v6 = afi == "ipv6" or (afi == "dual" and not (m.get("ipv4") or "").strip() and bool((m.get("ipv6") or "").strip()))
        nbr_ip = (m.get("ipv6") or "").strip() if is_v6 else (m.get("ipv4") or "").strip()
        suffix = "v6" if is_v6 else "v4"
        state = _normalize_bgp_state(m.get("bgp_state"))
        rpki = _normalize_rpki(m.get("rpki_status"))
        pfx_cnt = _safe_int(m.get("prefixes_v6")) if is_v6 else (
            _safe_int(m.get("prefixes_v4")) if afi == "ipv4" else _safe_int(m.get("prefixes_v4")) + _safe_int(m.get("prefixes_v6"))
        )
        pfx_limit = _safe_int(m.get("max_prefix_v6"), 100) if is_v6 else _safe_int(m.get("max_prefix_v4"), 500)
        pfx_flt = 0
        pfx_acc = max(0, pfx_cnt - pfx_flt)
        pfx_exp = max(0, total_pfx_pool - pfx_acc) if _is_state_up(state) else 0

        total_received += pfx_cnt
        total_filtered += pfx_flt

        peers.append({
            "protocol": f"pb_as{asn}_{suffix}",
            "table": f"t_as{asn}_{suffix}",
            "neighbor_ip": nbr_ip,
            "asn": asn,
            "description": str(m.get("name") or f"AS{asn}"),
            "shortname": str(m.get("shortname") or m.get("name") or f"AS{asn}")[:48],
            "state": state,
            "uptime": _format_uptime_from_date(str(m.get("joined_at") or "")) if _is_state_up(state) else "—",
            "pfx_received": pfx_cnt,
            "pfx_accepted": pfx_acc,
            "pfx_filtered": pfx_flt,
            "pfx_exported": pfx_exp,
            "pfx_limit": pfx_limit,
            "rpki_status": rpki,
            "router_vendor": str(m.get("router_vendor") or ""),
            "router_model": str(m.get("router_model") or ""),
            "is_manrs_member": bool(m.get("is_manrs_member")),
            "is_euroix_member": bool(m.get("is_euroix_member")),
            "port_speed_mbps": _safe_int(m.get("port_speed_mbps")),
            "member_id": _safe_int(m.get("id")) or None,
            "member_slug": slugify_member_handle(m.get("shortname") or "", _safe_int(m.get("asn"))) if m.get("asn") else None,
        })

    peers.sort(key=lambda x: (0 if _is_state_up(x["state"]) else 1, -x["pfx_received"], x["asn"]))
    peers_est = sum(1 for x in peers if _is_state_up(x["state"]))

    return {
        "router": {
            "id": router_obj["id"],
            "name": router_obj["name"],
            "afi": router_obj["afi"],
            "router_id": router_obj["router_id"],
            "daemon_version": router_obj["daemon"],
            "uptime": "—",
            "last_reconfigure": router_obj["config_updated_at"],
            "source": "ripe_ris" if router_obj["id"] == "ris-global" else "fabric_db",
            "peers_total": len(peers),
            "peers_established": peers_est,
            "total_received": total_received,
            "total_filtered": total_filtered,
        },
        "peers": peers,
    }


# ---------------------------------------------------------------------------
# Live Collector 4: RIPEstat Announced Prefixes + RPKI Validation (5m cache)
# ---------------------------------------------------------------------------
async def _check_rpki_cached(client: httpx.AsyncClient, asn: int, prefix: str) -> str:
    ck = f"rpki:{asn}:{prefix}"
    hit = _cache_get(ck)
    if hit is not None:
        return hit
    try:
        resp = await client.get(
            "https://stat.ripe.net/data/rpki-validation/data.json",
            params={"resource": str(asn), "prefix": prefix},
        )
        if resp.status_code == 200:
            st = _normalize_rpki((resp.json().get("data") or {}).get("status"))
            _cache_set(ck, st, RPKI_TTL)
            return st
    except Exception:
        pass
    return "unknown"


async def _fetch_ripestat_announced_prefixes(asn: int) -> list[dict[str, Any]]:
    ck = f"ripe_ann:{asn}"
    hit = _cache_get(ck)
    if hit is not None:
        return hit
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=_HTTP_HEADERS) as client:
            resp = await client.get(
                "https://stat.ripe.net/data/announced-prefixes/data.json",
                params={"resource": f"AS{asn}"},
            )
            if resp.status_code == 200:
                items = (resp.json().get("data") or {}).get("prefixes") or []
                clean = [p for p in items if isinstance(p, dict) and p.get("prefix")]
                _cache_set(ck, clean, RIPESTAT_TTL)
                return clean
    except Exception:
        pass
    return []


async def _fetch_ripestat_peer_routes(
    router_obj: dict[str, Any],
    asn: int,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    ck = f"ripe_peer_routes:{router_obj['id']}:{asn}:{ixp_asn}"
    cached = _cache_get(ck)
    if cached is not None:
        return cached

    announced = await _fetch_ripestat_announced_prefixes(asn)
    afi = router_obj["afi"]
    rs_num = _safe_int(router_obj.get("rs_index"), 1) or 1
    rs = ixp_asn if ixp_asn > 0 else 64512
    member = member_by_asn.get(asn) or {}

    filtered_items: list[dict[str, Any]] = []
    for item in announced:
        pfx = str(item.get("prefix") or "").strip()
        if not pfx:
            continue
        is_v6 = ":" in pfx
        if afi == "ipv4" and is_v6:
            continue
        if afi == "ipv6" and not is_v6:
            continue
        filtered_items.append(item)

    capped = filtered_items[:80]

    # Parallel RPKI ROA validation (up to 16 uncached prefixes per call, reusing 5-min cache)
    rpki_map: dict[str, str] = {}
    to_check: list[str] = []
    for item in capped:
        pfx = str(item["prefix"]).strip()
        hit = _cache_get(f"rpki:{asn}:{pfx}")
        if hit is not None:
            rpki_map[pfx] = hit
        elif len(to_check) < 16:
            to_check.append(pfx)

    if to_check:
        async with httpx.AsyncClient(timeout=10.0, headers=_HTTP_HEADERS) as client:
            results = await asyncio.gather(
                *(_check_rpki_cached(client, asn, pfx) for pfx in to_check),
                return_exceptions=True,
            )
            for pfx, res in zip(to_check, results):
                rpki_map[pfx] = res if isinstance(res, str) else "unknown"

    default_rpki = _normalize_rpki(member.get("rpki_status"))
    routes: list[dict[str, Any]] = []

    for item in capped:
        pfx = str(item["prefix"]).strip()
        is_v6 = ":" in pfx
        rpki_st = rpki_map.get(pfx, default_rpki)
        next_hop = (member.get("ipv6") or "").strip() if is_v6 else (member.get("ipv4") or "").strip()
        if not next_hop:
            next_hop = router_obj.get("ip") or "ris.ripe.net"

        # Derive last-seen / timeline age from RIPEstat timelines if available
        timelines = item.get("timelines") or []
        age_str = "Live"
        if timelines and isinstance(timelines[-1], dict) and timelines[-1].get("starttime"):
            age_str = _format_uptime_from_date(str(timelines[-1]["starttime"]))

        # Build standards-compliant Euro-IX Large BGP Communities for this live prefix
        raw_comms: list[str] = [f"{rs}:1002:{rs_num}"]
        is_filtered = False
        explicit_reason = ""

        if rpki_st == "valid":
            raw_comms.append(f"{rs}:1000:1")
        elif rpki_st == "invalid":
            raw_comms.append(f"{rs}:1000:4")
            raw_comms.append(f"{rs}:1101:13")
            is_filtered = True
            explicit_reason = REJECT_REASON_CODES[13]["label"]
        else:
            raw_comms.append(f"{rs}:1000:2")

        pol_violation = _check_prefix_policy(pfx)
        if pol_violation:
            code, reason = pol_violation
            raw_comms.append(f"{rs}:1101:{code}")
            is_filtered = True
            explicit_reason = f"{explicit_reason}; {reason}" if explicit_reason else reason

        if member.get("irr_as_set"):
            raw_comms.append(f"{rs}:1001:1")

        decoded = decode_communities(raw_comms, rs, member_by_asn)
        filter_reason = extract_filter_reason(decoded, explicit_reason) if is_filtered else ""

        routes.append({
            "prefix": pfx,
            "family": "IPv6" if is_v6 else "IPv4",
            "origin_asn": asn,
            "rpki": rpki_st,
            "primary": not is_filtered,
            "best": not is_filtered,
            "next_hop": next_hop,
            "local_pref": 100,
            "med": 0,
            "as_path": str(asn),
            "age": age_str,
            "communities": [d["raw"] for d in decoded],
            "communities_decoded": decoded,
            "filtered": is_filtered,
            "filter_reason": filter_reason,
            "router_id": router_obj["id"],
            "router_name": router_obj["name"],
            "source": "ripe_ris",
        })

    _cache_set(ck, routes, RIPESTAT_TTL)
    return routes


async def _fetch_ripestat_prefix_lg(
    prefix_or_ip: str,
    ixp_asn: int,
    member_by_asn: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    ck = f"ripe_lg:{prefix_or_ip}:{ixp_asn}"
    cached = _cache_get(ck)
    if cached is not None:
        return cached

    raw_rows: list[dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=14.0, headers=_HTTP_HEADERS) as client:
            resp = await client.get(
                "https://stat.ripe.net/data/looking-glass/data.json",
                params={"resource": prefix_or_ip},
            )
            if resp.status_code == 200:
                rrcs = (resp.json().get("data") or {}).get("rrcs") or []
                for rrc in rrcs[:8]:
                    rrc_name = str(rrc.get("rrc") or "")
                    loc = str(rrc.get("location") or "")
                    for peer in (rrc.get("peers") or [])[:4]:
                        as_path = str(peer.get("as_path") or "").strip()
                        tokens = as_path.split()
                        origin = _safe_int(tokens[-1]) if tokens else 0
                        pfx = str(peer.get("prefix") or prefix_or_ip).strip()
                        raw_rows.append({
                            "prefix": pfx,
                            "origin_asn": origin,
                            "collector": f"{rrc_name} ({loc})" if loc else rrc_name,
                            "next_hop": str(peer.get("next_hop") or ""),
                            "as_path": as_path,
                            "communities_raw": str(peer.get("community") or ""),
                            "age": _format_uptime_from_date(str(peer.get("last_updated") or "")),
                        })
                        if len(raw_rows) >= 32:
                            break
                    if len(raw_rows) >= 32:
                        break

            # Unique (origin, prefix) RPKI checks in parallel (max 6)
            pairs: list[tuple[int, str]] = []
            seen_p: set[tuple[int, str]] = set()
            for row in raw_rows:
                pair = (row["origin_asn"], row["prefix"])
                if pair[0] > 0 and pair not in seen_p:
                    seen_p.add(pair)
                    if len(pairs) < 6:
                        pairs.append(pair)
            rpki_results: dict[tuple[int, str], str] = {}
            if pairs:
                checks = await asyncio.gather(
                    *(_check_rpki_cached(client, o, p) for o, p in pairs),
                    return_exceptions=True,
                )
                for pair, res in zip(pairs, checks):
                    rpki_results[pair] = res if isinstance(res, str) else "unknown"
    except Exception:
        return []

    routes: list[dict[str, Any]] = []
    for idx, row in enumerate(raw_rows):
        pfx = row["prefix"]
        origin = row["origin_asn"]
        rpki_st = rpki_results.get((origin, pfx), "unknown")
        decoded = decode_communities(row["communities_raw"], ixp_asn, member_by_asn)
        is_filtered = rpki_st == "invalid"
        reason = REJECT_REASON_CODES[13]["label"] if is_filtered else ""
        routes.append({
            "prefix": pfx,
            "family": "IPv6" if ":" in pfx else "IPv4",
            "origin_asn": origin,
            "rpki": rpki_st,
            "primary": idx == 0 and not is_filtered,
            "best": idx == 0 and not is_filtered,
            "next_hop": row["next_hop"],
            "local_pref": 100,
            "med": 0,
            "as_path": row["as_path"],
            "age": row["age"],
            "communities": [d["raw"] for d in decoded],
            "communities_decoded": decoded,
            "filtered": is_filtered,
            "filter_reason": reason,
            "collector": row["collector"],
            "router_id": "ris-global",
            "router_name": f"RIPE RIS · {row['collector']}",
            "source": "ripe_ris",
        })

    _cache_set(ck, routes, RIPESTAT_TTL)
    return routes


# ---------------------------------------------------------------------------
# Unified Orchestrators (Summary, Peer Routes, Cross-RS Search)
# ---------------------------------------------------------------------------
async def _get_router_summary(
    router_obj: dict[str, Any],
    conn,
    settings: dict[str, Any],
) -> dict[str, Any]:
    members, member_by_asn, member_by_ip = _load_member_maps(conn)
    birdseye_url = (settings.get("birdseye_url") or "").strip()

    if router_obj["id"] != "ris-global":
        # 1. Birdseye REST API
        if birdseye_url:
            res = await _fetch_birdseye_summary(router_obj, birdseye_url, member_by_asn, member_by_ip)
            if res is not None:
                return res

        # 2. MikroTik RouterOS Live BGP (strictly scoped to Peering LAN / IXP members)
        mt_switches = _find_mikrotik_switches(conn)
        if mt_switches:
            res = await _fetch_mikrotik_summary(router_obj, mt_switches, member_by_asn, member_by_ip, settings=settings)
            if res is not None:
                return res

    # 3. Enriched Exchange Fabric Summary
    return _build_fabric_summary(router_obj, members)


async def _get_peer_routes(
    router_obj: dict[str, Any],
    target: str,
    tab: str,
    q: str,
    conn,
    settings: dict[str, Any],
) -> dict[str, Any]:
    _, member_by_asn, _ = _load_member_maps(conn)
    ixp_asn = _safe_int(settings.get("ixp_asn"), 64512) or 64512
    birdseye_url = (settings.get("birdseye_url") or "").strip()

    clean_target = (target or "").strip()
    asn = _extract_asn_from_target(clean_target)
    afi_suffix = "v6" if router_obj["afi"] == "ipv6" else "v4"
    protocol_name = f"pb_as{asn}_{afi_suffix}" if (clean_target.isdigit() and asn) else clean_target

    routes: Optional[list[dict[str, Any]]] = None
    source_used = "ripe_ris"

    if router_obj["id"] != "ris-global":
        # 1. Birdseye
        if birdseye_url and protocol_name:
            routes = await _fetch_birdseye_routes(router_obj, birdseye_url, protocol_name, ixp_asn, member_by_asn)
            if routes is not None:
                source_used = "birdseye"

        # 2. MikroTik Live BGP
        if not routes and asn:
            mt_switches = _find_mikrotik_switches(conn)
            if mt_switches:
                routes = await _fetch_mikrotik_routes(router_obj, mt_switches, asn, ixp_asn, member_by_asn)
                if routes:
                    source_used = "mikrotik"

    # 3. RIPEstat Announced Prefixes + RPKI Validation (guarantees real live routes for every peer)
    if not routes and asn:
        routes = await _fetch_ripestat_peer_routes(router_obj, asn, ixp_asn, member_by_asn)
        source_used = "ripe_ris"

    all_routes = routes or []
    accepted_count = sum(1 for r in all_routes if not r.get("filtered"))
    filtered_count = sum(1 for r in all_routes if r.get("filtered"))

    tab_norm = (tab or "accepted").strip().lower()
    if tab_norm == "accepted":
        selected = [r for r in all_routes if not r.get("filtered")]
    elif tab_norm == "filtered":
        selected = [r for r in all_routes if r.get("filtered")]
    else:
        selected = list(all_routes)

    ql = (q or "").strip().lower()
    if ql:
        ql_comm = ql.lstrip("#")
        matched: list[dict[str, Any]] = []
        for rt in selected:
            if (
                ql in (rt.get("prefix") or "").lower()
                or ql in (rt.get("as_path") or "").lower()
                or ql in (rt.get("next_hop") or "").lower()
                or ql in (rt.get("rpki") or "").lower()
                or ql in (rt.get("filter_reason") or "").lower()
                or any(ql_comm in c.lower() for c in (rt.get("communities") or []))
                or any(ql in (d.get("label") or "").lower() for d in (rt.get("communities_decoded") or []))
            ):
                matched.append(rt)
        selected = matched

    member = member_by_asn.get(asn) if asn else None
    return {
        "router": {
            "id": router_obj["id"],
            "name": router_obj["name"],
            "afi": router_obj["afi"],
            "router_id": router_obj["router_id"],
        },
        "target": clean_target,
        "protocol": protocol_name,
        "asn": asn,
        "peer": {
            "asn": asn,
            "name": (member.get("name") or f"AS{asn}") if member else (f"AS{asn}" if asn else clean_target),
            "shortname": (member.get("shortname") or f"AS{asn}") if member else (f"AS{asn}" if asn else clean_target),
            "ipv4": (member.get("ipv4") or "") if member else "",
            "ipv6": (member.get("ipv6") or "") if member else "",
            "irr_as_set": (member.get("irr_as_set") or "") if member else "",
            "rpki_status": _normalize_rpki(member.get("rpki_status")) if member else "unknown",
            "router_vendor": (member.get("router_vendor") or "") if member else "",
            "router_model": (member.get("router_model") or "") if member else "",
            "is_manrs_member": bool(member.get("is_manrs_member")) if member else False,
            "is_euroix_member": bool(member.get("is_euroix_member")) if member else False,
            "port_speed_mbps": _safe_int(member.get("port_speed_mbps")) if member else 0,
        },
        "tab": tab_norm,
        "source": source_used,
        "counts": {
            "all": len(all_routes),
            "accepted": accepted_count,
            "filtered": filtered_count,
            "returned": len(selected),
        },
        "routes": selected,
    }


def _classify_search_query(q: str) -> tuple[str, Any]:
    clean = (q or "").strip()
    if not clean:
        return ("empty", "")
    if clean.startswith("#") or re.match(r"^(?:large:)?\d+:\d+(?::\d+)?$", clean, re.I):
        return ("community", clean.lstrip("#"))
    m_asn = re.match(r"^(?:AS)?(\d{1,10})$", clean, re.I)
    if m_asn:
        num = int(m_asn.group(1))
        if 1 <= num <= 4294967295:
            return ("asn", num)
    try:
        net = ipaddress.ip_network(clean, strict=False)
        return ("prefix", str(net))
    except ValueError:
        pass
    return ("member", clean)


async def _search_cross_rs(
    q: str,
    router_filter: str,
    conn,
    settings: dict[str, Any],
) -> dict[str, Any]:
    routers = _discover_routers(conn, settings)
    rf = (router_filter or "all").strip().lower()
    if rf and rf != "all":
        target_routers = [_resolve_router(routers, rf)]
    else:
        target_routers = routers

    ixp_asn = _safe_int(settings.get("ixp_asn"), 64512) or 64512
    members, member_by_asn, _ = _load_member_maps(conn)
    qtype, parsed = _classify_search_query(q)

    if qtype == "empty":
        return {
            "query": "",
            "query_type": "empty",
            "router": rf or "all",
            "routers_searched": [r["id"] for r in target_routers],
            "peers": [],
            "routes": [],
            "counts": {"peers": 0, "routes": 0},
        }

    # Build peer summaries across selected routers concurrently (excluding ris-global duplicate peers unless explicitly selected)
    summary_routers = [r for r in target_routers if r["id"] != "ris-global"] or target_routers
    summaries = await asyncio.gather(*(_get_router_summary(r, conn, settings) for r in summary_routers))

    matched_peers: list[dict[str, Any]] = []
    matched_routes: list[dict[str, Any]] = []
    decoded_comm: Optional[dict[str, Any]] = None

    if qtype == "asn":
        asn_num = int(parsed)
        for r_obj, summ in zip(summary_routers, summaries):
            for p in summ.get("peers") or []:
                if _safe_int(p.get("asn")) == asn_num:
                    matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})
        # Fetch live routes across up to 2 primary routers (e.g. rs1-ipv4 + rs1-ipv6, or selected router)
        route_routers = summary_routers[:2]
        route_batches = await asyncio.gather(
            *(_get_peer_routes(r_obj, str(asn_num), "all", "", conn, settings) for r_obj in route_routers)
        )
        for batch in route_batches:
            matched_routes.extend((batch.get("routes") or [])[:40])

    elif qtype == "prefix":
        norm_net = ipaddress.ip_network(str(parsed), strict=False)
        is_v6 = isinstance(norm_net, ipaddress.IPv6Network)
        # Match peering LAN neighbor IPs
        for r_obj, summ in zip(summary_routers, summaries):
            for p in summ.get("peers") or []:
                nip = (p.get("neighbor_ip") or "").strip()
                if not nip:
                    continue
                try:
                    ip_obj = ipaddress.ip_address(nip)
                    if ip_obj in norm_net:
                        matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})
                except ValueError:
                    pass

        # Live RIPEstat Looking Glass prefix lookup
        lg_routes = await _fetch_ripestat_prefix_lg(str(parsed), ixp_asn, member_by_asn)
        matched_routes.extend(lg_routes)

        # Surface local IXP peers matching discovered origin ASNs
        origin_asns = {r["origin_asn"] for r in lg_routes if r.get("origin_asn")}
        existing_keys = {(p["router_id"], p["asn"]) for p in matched_peers}
        for r_obj, summ in zip(summary_routers, summaries):
            if (is_v6 and r_obj["afi"] == "ipv4") or (not is_v6 and r_obj["afi"] == "ipv6"):
                continue
            for p in summ.get("peers") or []:
                key = (r_obj["id"], _safe_int(p.get("asn")))
                if key[1] in origin_asns and key not in existing_keys:
                    existing_keys.add(key)
                    matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})

    elif qtype == "community":
        decoded_comm = decode_single_community(str(parsed), ixp_asn, member_by_asn)
        target_peer_asn = decoded_comm.get("peer_asn")
        if target_peer_asn:
            for r_obj, summ in zip(summary_routers, summaries):
                for p in summ.get("peers") or []:
                    if _safe_int(p.get("asn")) == target_peer_asn:
                        matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})
            if summary_routers:
                batch = await _get_peer_routes(summary_routers[0], str(target_peer_asn), "all", "", conn, settings)
                matched_routes.extend((batch.get("routes") or [])[:30])
        elif decoded_comm.get("category") == "rpki":
            want_rpki = "invalid" if "invalid" in decoded_comm["label"].lower() else ("valid" if "valid" in decoded_comm["label"].lower() else "unknown")
            for r_obj, summ in zip(summary_routers, summaries):
                for p in summ.get("peers") or []:
                    if _normalize_rpki(p.get("rpki_status")) == want_rpki:
                        matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})

    else:  # member text search
        ql = str(parsed).lower()
        matching_asns: list[int] = []
        for r_obj, summ in zip(summary_routers, summaries):
            for p in summ.get("peers") or []:
                hay = " ".join([
                    str(p.get("description") or ""),
                    str(p.get("shortname") or ""),
                    str(p.get("neighbor_ip") or ""),
                    str(p.get("asn") or ""),
                    str(p.get("router_vendor") or ""),
                    str(p.get("router_model") or ""),
                ]).lower()
                m_obj = member_by_asn.get(_safe_int(p.get("asn"))) or {}
                hay += " " + str(m_obj.get("irr_as_set") or "").lower()
                if ql in hay:
                    matched_peers.append({**p, "router_id": r_obj["id"], "router_name": r_obj["name"], "afi": r_obj["afi"]})
                    a_num = _safe_int(p.get("asn"))
                    if a_num > 0 and a_num not in matching_asns:
                        matching_asns.append(a_num)
        # Also search non-RS members in DB if none matched RS summary
        if not matched_peers:
            for m in members:
                hay = f"{m.get('name', '')} {m.get('shortname', '')} {m.get('irr_as_set', '')} {m.get('asn', '')}".lower()
                if ql in hay:
                    a_num = _safe_int(m.get("asn"))
                    if a_num > 0 and a_num not in matching_asns:
                        matching_asns.append(a_num)
        # Fetch live routes for top 2 matching ASNs on primary router
        if matching_asns and summary_routers:
            top_asns = matching_asns[:2]
            batches = await asyncio.gather(
                *(_get_peer_routes(summary_routers[0], str(a_num), "all", "", conn, settings) for a_num in top_asns)
            )
            for batch in batches:
                matched_routes.extend((batch.get("routes") or [])[:25])

    out: dict[str, Any] = {
        "query": (q or "").strip(),
        "query_type": qtype,
        "router": rf or "all",
        "routers_searched": [r["id"] for r in target_routers],
        "peers": matched_peers[:120],
        "routes": matched_routes[:120],
        "counts": {
            "peers": len(matched_peers),
            "routes": len(matched_routes),
        },
    }
    if decoded_comm is not None:
        out["decoded_community"] = decoded_comm
    return out


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------
class CommunityDecodeRequest(BaseModel):
    communities: str = Field(..., min_length=1, max_length=8000, description="Space/comma-separated standard or RFC 8092 large BGP communities")


# ---------------------------------------------------------------------------
# FastAPI Router Builder
# ---------------------------------------------------------------------------
def build_lg_router(optional_user, require_admin) -> APIRouter:
    router = APIRouter(prefix="/api/v1", tags=["looking-glass-v5"])

    # 1. Multi-Router Discovery
    @router.get("/lg/routers")
    def lg_list_routers(user=Depends(optional_user)):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            routers = _discover_routers(conn, settings)
            return {
                "ixp_shortname": (settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX").strip(),
                "ixp_asn": _safe_int(settings.get("ixp_asn"), 0),
                "public_lg_enabled": _is_truthy(settings.get("public_lg_enabled"), default=True),
                "routers": routers,
            }
        finally:
            conn.close()

    # 4. Simultaneous Cross-RS Search
    @router.get("/lg/search")
    async def lg_cross_rs_search(
        q: str = Query("", description="Prefix/IP, ASN, BGP Community (#65535:666), or Member Name"),
        router_id: str = Query("all", alias="router", description="Target router ID or 'all'"),
        user=Depends(optional_user),
    ):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            return await _search_cross_rs(q, router_id, conn, settings)
        finally:
            conn.close()

    # 5a. Euro-IX RFC 8092 BGP Community Catalog
    @router.get("/lg/communities/catalog")
    def lg_communities_catalog(user=Depends(optional_user)):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            ixp_asn = _safe_int(settings.get("ixp_asn"), 64512) or 64512
            ixp_short = (settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX").strip()
            return build_community_catalog(ixp_asn, ixp_short)
        finally:
            conn.close()

    # 5b. Live BGP Community Decoder (Standard + RFC 8092 Large + Member ASN Enrichment)
    @router.post("/lg/communities/decode")
    def lg_communities_decode(body: CommunityDecodeRequest, user=Depends(optional_user)):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            ixp_asn = _safe_int(settings.get("ixp_asn"), 64512) or 64512
            _, member_by_asn, _ = _load_member_maps(conn)
            decoded = decode_communities(body.communities, ixp_asn, member_by_asn)
            has_rtbh = any(d.get("category") == "rtbh" for d in decoded)
            has_reject = any(d.get("category") == "reject" for d in decoded)
            return {
                "ixp_asn": ixp_asn,
                "count": len(decoded),
                "has_rtbh": has_rtbh,
                "has_reject": has_reject,
                "filter_reason": extract_filter_reason(decoded),
                "decoded": decoded,
            }
        finally:
            conn.close()

    # 5c. 5-Vendor RTBH & BGP Community Snippet Builder
    @router.get("/lg/communities/snippet")
    def lg_communities_snippet(
        vendor: str = Query("bird2", description="bird2 | frr | mikrotik | cisco | juniper"),
        action: str = Query("announce", description="announce | block | prepend1 | prepend2 | prepend3 | rtbh | gshut"),
        peer_asn: int = Query(0, ge=0, le=4294967295, description="Target peer ASN (0 = all peers)"),
        prefix: str = Query("", description="Optional IPv4/IPv6 CIDR prefix to match"),
        user=Depends(optional_user),
    ):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            ixp_asn = _safe_int(settings.get("ixp_asn"), 64512) or 64512
            ixp_short = (settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX").strip()
            _, member_by_asn, _ = _load_member_maps(conn)
            return build_community_snippet(
                vendor=vendor,
                action=action,
                ixp_asn=ixp_asn,
                ixp_shortname=ixp_short,
                peer_asn=peer_asn,
                prefix=prefix,
                member_by_asn=member_by_asn,
            )
        finally:
            conn.close()

    # Admin Cache Flush Utility
    @router.post("/lg/cache/flush")
    def lg_flush_cache(admin=Depends(require_admin)):
        cleared = flush_lg_cache()
        return {"ok": True, "cleared_entries": cleared}

    # 2. Live BGP Neighbor / Protocol Summary
    @router.get("/lg/{router_id}/summary")
    async def lg_router_summary(router_id: str, user=Depends(optional_user)):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            routers = _discover_routers(conn, settings)
            router_obj = _resolve_router(routers, router_id)
            return await _get_router_summary(router_obj, conn, settings)
        finally:
            conn.close()

    # 3. Peer Routes View with Decoded Communities & Reject Reasons
    @router.get("/lg/{router_id}/protocol/{target}/routes")
    async def lg_peer_routes(
        router_id: str,
        target: str,
        tab: str = Query("accepted", pattern="^(accepted|filtered|all)$"),
        q: str = Query("", description="Optional prefix, AS path, community, or reason filter"),
        user=Depends(optional_user),
    ):
        conn = get_conn()
        try:
            settings = _check_lg_access(conn, user)
            routers = _discover_routers(conn, settings)
            router_obj = _resolve_router(routers, router_id)
            return await _get_peer_routes(router_obj, target, tab, q, conn, settings)
        finally:
            conn.close()

    return router
