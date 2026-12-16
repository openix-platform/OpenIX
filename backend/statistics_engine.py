#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX 4-Tier IXP Manager-Grade Statistics Engine.

Provides dual-mode (public when `public_stats_enabled` is true, or authenticated)
metadata discovery and real-time multi-period SQLite telemetry aggregations across:
  - IXP Aggregate (`ixp`)
  - Infrastructure / Switch Fabric (`infrastructure` / `switch`)
  - Facility / Location (`location`)
  - Peering LAN / VLAN (`vlan`)
  - Individual Member / ASN (`member`)

Supports bits (`bps`), packets (`pps` with automatic IMIX estimation when native
packet counters are absent or zero), and interface errors (`err/s`), with protocol
scoping (`all` | `ipv4` | `ipv6`) and smart SQL time-bucketing for `day`, `week`,
`month`, and `year` windows (or `all` in a single request for 2x2 IXP Manager grids).
"""
from __future__ import annotations

import datetime
import ipaddress
import sqlite3
from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from database import get_conn, get_settings_dict

VALID_LEVELS = {"ixp", "infrastructure", "switch", "vlan", "location", "member"}
VALID_CATEGORIES = {"bits", "packets", "errors"}
VALID_PROTOCOLS = {"all", "ipv4", "ipv6"}
VALID_PERIODS = {"day", "week", "month", "year", "all"}
ORDERED_PERIODS = ("day", "week", "month", "year")

UNIT_BY_CATEGORY = {
    "bits": "bps",
    "packets": "pps",
    "errors": "err/s",
}

# Standard IXP Internet Mix (IMIX) average Ethernet frame size in bytes (~800B)
AVG_FRAME_BYTES = 800.0

# Period definitions: (days_back, sqlite_bucket_expr)
PERIOD_SPECS: dict[str, tuple[int, str]] = {
    "day": (1, "substr(ts, 1, 16)"),
    "week": (7, "substr(ts, 1, 13)"),
    "month": (
        30,
        "substr(ts, 1, 11) || printf('%02d', (CAST(substr(ts, 12, 2) AS INTEGER) / 4) * 4)",
    ),
    "year": (365, "substr(ts, 1, 10)"),
}


def _is_truthy(val: Any, default: bool = True) -> bool:
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        low = val.strip().lower()
        if low in ("false", "0", "no", "off", ""):
            return False
        if low in ("true", "1", "yes", "on"):
            return True
    return default


def _check_stats_access(conn: sqlite3.Connection, user: Optional[dict[str, Any]]) -> dict[str, Any]:
    s = get_settings_dict(conn)
    public_enabled = _is_truthy(s.get("public_stats_enabled"), default=True)
    if not public_enabled and not user:
        raise HTTPException(
            status_code=401,
            detail="Public statistics are disabled on this exchange. Please sign in to view statistics.",
        )
    return s


def _ip_in_prefix(ip_str: str, prefix_str: str) -> bool:
    raw_ip = (ip_str or "").strip()
    raw_pfx = (prefix_str or "").strip()
    if not raw_ip or not raw_pfx:
        return False
    if "/" in raw_ip:
        raw_ip = raw_ip.split("/", 1)[0].strip()
    try:
        ip_obj = ipaddress.ip_address(raw_ip)
        net_obj = ipaddress.ip_network(raw_pfx, strict=False)
        return ip_obj.version == net_obj.version and ip_obj in net_obj
    except ValueError:
        return False


def _member_matches_vlan(member: dict[str, Any], vlan: dict[str, Any], protocol: str = "all") -> bool:
    v4_pfx = (vlan.get("ipv4_prefix") or "").strip()
    v6_pfx = (vlan.get("ipv6_prefix") or "").strip()
    m_v4 = (member.get("ipv4") or "").strip()
    m_v6 = (member.get("ipv6") or "").strip()
    in_v4 = bool(v4_pfx and m_v4 and _ip_in_prefix(m_v4, v4_pfx))
    in_v6 = bool(v6_pfx and m_v6 and _ip_in_prefix(m_v6, v6_pfx))
    if protocol == "ipv4":
        return in_v4
    if protocol == "ipv6":
        return in_v6
    return in_v4 or in_v6


def _member_matches_protocol(member: dict[str, Any], protocol: str) -> bool:
    if protocol == "ipv4":
        return bool((member.get("ipv4") or "").strip())
    if protocol == "ipv6":
        return bool((member.get("ipv6") or "").strip())
    return True


def _facility_matches_switch(fac: dict[str, Any], sw_facility: str) -> bool:
    sw_f = (sw_facility or "").strip().lower()
    if not sw_f:
        return False
    # Exact or substring match against facility name, shortname, or city (Turkish I-safe ASCII fold)
    def _fold(val: str) -> str:
        s = (val or "").strip().replace("İ", "i").replace("I", "i").replace("ı", "i").lower()
        return s.replace("ğ", "g").replace("ş", "s").replace("ç", "c").replace("ö", "o").replace("ü", "u")
    sw_norm = _fold(sw_f)
    for field in ("name", "shortname", "city"):
        cand = _fold(str(fac.get(field) or ""))
        if len(cand) >= 3 and (sw_norm == cand or cand in sw_norm or sw_norm in cand):
            return True
    return False


def _format_bucket_label(bucket: str, period: str) -> str:
    if not bucket:
        return ""
    if period == "day":
        return bucket[11:16] if len(bucket) >= 16 else bucket
    if period in ("week", "month"):
        if len(bucket) >= 13:
            return f"{bucket[5:10]} {bucket[11:13]}:00"
        return bucket
    return bucket[:10]


def _get_traffic_columns(conn: sqlite3.Connection) -> set[str]:
    return {r["name"] for r in conn.execute("PRAGMA table_info(traffic_samples)").fetchall()}


def _empty_period_stats(period: str, category: str, capacity_bps: float) -> dict[str, Any]:
    return {
        "period": period,
        "has_real_data": False,
        "sample_count": 0,
        "current_in": 0.0,
        "current_out": 0.0,
        "avg_in": 0.0,
        "avg_out": 0.0,
        "peak_in": 0.0,
        "peak_out": 0.0,
        "p95_in": 0.0,
        "p95_out": 0.0,
        "min_in": 0.0,
        "min_out": 0.0,
        "unit": UNIT_BY_CATEGORY[category],
        "estimated_pps": False,
        "capacity_bps": float(capacity_bps),
        "utilization_pct": 0.0,
        "peak_utilization_pct": 0.0,
        "series": [],
    }


def _smart_scope_where(
    conn: sqlite3.Connection,
    base_clauses: list[str],
    base_params: list[Any],
    require_member_ids: Optional[list[int]] = None,
) -> tuple[str, list[Any]]:
    """Apply the same smart switch/member deduplication as `_query_real_traffic`.

    When `require_member_ids` is provided (e.g., for member/vlan or protocol-scoped
    queries), restricts directly to those `member_id` values. Otherwise prefers
    member-assigned port samples when available, falling back to non-bridge physical
    ports, and finally all non-loopback ports.
    """
    clauses = list(base_clauses) + ["LOWER(port_name) != 'lo'"]
    params = list(base_params)

    if require_member_ids is not None:
        placeholders = ",".join("?" for _ in require_member_ids)
        clauses.append(f"member_id IN ({placeholders})")
        params.extend(require_member_ids)
        return " AND ".join(clauses), params

    base_sql = " AND ".join(clauses)
    has_assigned = conn.execute(
        f"SELECT 1 FROM traffic_samples WHERE {base_sql} AND member_id IS NOT NULL LIMIT 1",
        params,
    ).fetchone()
    if has_assigned:
        return f"{base_sql} AND member_id IS NOT NULL", params

    has_phys = conn.execute(
        f"SELECT 1 FROM traffic_samples WHERE {base_sql} AND LOWER(port_name) NOT LIKE 'bridge%' AND (in_bps > 0 OR out_bps > 0) LIMIT 1",
        params,
    ).fetchone()
    if has_phys:
        return f"{base_sql} AND LOWER(port_name) NOT LIKE 'bridge%'", params

    return base_sql, params


def _query_period_stats(
    conn: sqlite3.Connection,
    now: datetime.datetime,
    period: str,
    category: str,
    capacity_bps: float,
    traffic_cols: set[str],
    switch_ids: Optional[list[int]] = None,
    member_ids: Optional[list[int]] = None,
    force_empty: bool = False,
) -> dict[str, Any]:
    if force_empty:
        return _empty_period_stats(period, category, capacity_bps)

    days_back, bucket_expr = PERIOD_SPECS[period]
    since = (now - datetime.timedelta(days=days_back)).isoformat()

    base_clauses: list[str] = ["ts >= ?"]
    base_params: list[Any] = [since]

    if switch_ids is not None:
        if not switch_ids:
            return _empty_period_stats(period, category, capacity_bps)
        if len(switch_ids) == 1:
            base_clauses.append("switch_id = ?")
            base_params.append(switch_ids[0])
        else:
            placeholders = ",".join("?" for _ in switch_ids)
            base_clauses.append(f"switch_id IN ({placeholders})")
            base_params.extend(switch_ids)

    if member_ids is not None and not member_ids:
        return _empty_period_stats(period, category, capacity_bps)

    where_sql, params = _smart_scope_where(
        conn,
        base_clauses=base_clauses,
        base_params=base_params,
        require_member_ids=member_ids,
    )

    has_pps_cols = {"in_pps", "out_pps"}.issubset(traffic_cols)
    has_err_cols = {"in_errors", "out_errors"}.issubset(traffic_cols)

    inner_extra = ""
    outer_extra = ""
    if category == "packets" and has_pps_cols:
        inner_extra = ", AVG(COALESCE(in_pps, 0)) AS avg_in_pps, AVG(COALESCE(out_pps, 0)) AS avg_out_pps"
        outer_extra = ", SUM(avg_in_pps) AS in_pps, SUM(avg_out_pps) AS out_pps"
    elif category == "errors" and has_err_cols:
        inner_extra = ", AVG(COALESCE(in_errors, 0)) AS avg_in_err, AVG(COALESCE(out_errors, 0)) AS avg_out_err"
        outer_extra = ", SUM(avg_in_err) AS in_errors, SUM(avg_out_err) AS out_errors"

    sql = f"""
        SELECT bucket,
               SUM(avg_in) AS in_bps,
               SUM(avg_out) AS out_bps
               {outer_extra}
        FROM (
            SELECT {bucket_expr} AS bucket,
                   switch_id,
                   port_name,
                   AVG(COALESCE(in_bps, 0)) AS avg_in,
                   AVG(COALESCE(out_bps, 0)) AS avg_out
                   {inner_extra}
            FROM traffic_samples
            WHERE {where_sql}
            GROUP BY bucket, switch_id, port_name
        )
        GROUP BY bucket
        ORDER BY bucket ASC
    """
    rows = conn.execute(sql, params).fetchall()
    if not rows:
        return _empty_period_stats(period, category, capacity_bps)

    # Determine whether packets need IMIX estimation (when native PPS columns are absent or all zero)
    estimated_pps = False
    if category == "packets":
        if not has_pps_cols:
            estimated_pps = True
        else:
            has_nonzero_pps = any(
                float(r["in_pps"] or 0.0) > 0.0 or float(r["out_pps"] or 0.0) > 0.0
                for r in rows
            )
            if not has_nonzero_pps:
                estimated_pps = True

    series: list[dict[str, Any]] = []
    in_vals: list[float] = []
    out_vals: list[float] = []
    in_bps_vals: list[float] = []
    out_bps_vals: list[float] = []

    bits_per_frame = AVG_FRAME_BYTES * 8.0

    for r in rows:
        bucket = str(r["bucket"] or "")
        ib = round(float(r["in_bps"] or 0.0), 2)
        ob = round(float(r["out_bps"] or 0.0), 2)
        in_bps_vals.append(ib)
        out_bps_vals.append(ob)

        if category == "bits":
            iv, ov = ib, ob
        elif category == "packets":
            if estimated_pps:
                iv = round(ib / bits_per_frame, 2)
                ov = round(ob / bits_per_frame, 2)
            else:
                iv = round(float(r["in_pps"] or 0.0), 2)
                ov = round(float(r["out_pps"] or 0.0), 2)
        else:
            if has_err_cols:
                iv = round(float(r["in_errors"] or 0.0), 4)
                ov = round(float(r["out_errors"] or 0.0), 4)
            else:
                iv, ov = 0.0, 0.0

        in_vals.append(iv)
        out_vals.append(ov)
        series.append(
            {
                "ts": bucket,
                "time": _format_bucket_label(bucket, period),
                "in_val": iv,
                "out_val": ov,
                "total_val": round(iv + ov, 2),
                "in_bps": ib,
                "out_bps": ob,
            }
        )

    s_in = sorted(in_vals)
    s_out = sorted(out_vals)
    p95_idx = min(len(s_in) - 1, int(len(s_in) * 0.95))

    current_bps_max = max(in_bps_vals[-1], out_bps_vals[-1])
    peak_bps_max = max(max(in_bps_vals), max(out_bps_vals))
    if capacity_bps > 0:
        utilization_pct = round(min(100.0, (current_bps_max / capacity_bps) * 100.0), 2)
        peak_utilization_pct = round(min(100.0, (peak_bps_max / capacity_bps) * 100.0), 2)
    else:
        utilization_pct = 0.0
        peak_utilization_pct = 0.0

    return {
        "period": period,
        "has_real_data": True,
        "sample_count": len(series),
        "current_in": in_vals[-1],
        "current_out": out_vals[-1],
        "avg_in": round(sum(in_vals) / len(in_vals), 2),
        "avg_out": round(sum(out_vals) / len(out_vals), 2),
        "peak_in": max(in_vals),
        "peak_out": max(out_vals),
        "p95_in": s_in[p95_idx],
        "p95_out": s_out[p95_idx],
        "min_in": min(in_vals),
        "min_out": min(out_vals),
        "unit": UNIT_BY_CATEGORY[category],
        "estimated_pps": estimated_pps,
        "capacity_bps": float(capacity_bps),
        "utilization_pct": utilization_pct,
        "peak_utilization_pct": peak_utilization_pct,
        "series": series,
    }


def build_statistics_router(optional_user: Optional[Callable[..., Any]] = None) -> APIRouter:
    r = APIRouter(prefix="/api/v1", tags=["statistics-v5"])

    if optional_user is None:
        def _default_optional_user() -> Optional[dict[str, Any]]:
            return None
        user_dep = _default_optional_user
    else:
        user_dep = optional_user

    @r.get("/statistics/meta")
    def statistics_meta(user=Depends(user_dep)):
        conn = get_conn()
        try:
            s = _check_stats_access(conn, user)

            # Strictly select ONLY non-sensitive switch columns (NEVER mgmt_ip, snmp_community, or credentials!)
            switches = [
                dict(row)
                for row in conn.execute(
                    "SELECT id, name, facility, vendor, model, status FROM switches ORDER BY id ASC"
                ).fetchall()
            ]
            active_members = [
                dict(row)
                for row in conn.execute(
                    """SELECT id, asn, name, shortname, ipv4, ipv6, switch_id, port_speed_mbps,
                              router_vendor, router_model, is_manrs_member
                       FROM members
                       WHERE status='active'
                       ORDER BY port_speed_mbps DESC, asn ASC"""
                ).fetchall()
            ]
            vlans_raw = [
                dict(row)
                for row in conn.execute(
                    """SELECT id, name, vlan_tag, ipv4_prefix, ipv6_prefix, is_private
                       FROM vlans
                       ORDER BY vlan_tag ASC, id ASC"""
                ).fetchall()
            ]
            facilities_raw = [
                dict(row)
                for row in conn.execute(
                    """SELECT id, name, shortname, city, country
                       FROM facilities
                       ORDER BY id ASC"""
                ).fetchall()
            ]

            members_by_switch: dict[int, list[dict[str, Any]]] = {}
            for m in active_members:
                sw_id = m.get("switch_id")
                if sw_id is not None:
                    members_by_switch.setdefault(int(sw_id), []).append(m)

            infrastructures = []
            for sw in switches:
                sw_members = members_by_switch.get(int(sw["id"]), [])
                cap_gbps = round(sum(int(m.get("port_speed_mbps") or 0) for m in sw_members) / 1000.0, 2)
                infrastructures.append(
                    {
                        "id": int(sw["id"]),
                        "name": sw.get("name") or "",
                        "facility": sw.get("facility") or "",
                        "vendor": sw.get("vendor") or "",
                        "model": sw.get("model") or "",
                        "status": sw.get("status") or "pending",
                        "member_count": len(sw_members),
                        "capacity_gbps": cap_gbps,
                    }
                )

            vlans = []
            for v in vlans_raw:
                v_count = sum(1 for m in active_members if _member_matches_vlan(m, v, "all"))
                vlans.append(
                    {
                        "id": int(v["id"]),
                        "name": v.get("name") or "",
                        "vlan_tag": int(v.get("vlan_tag") or 0),
                        "ipv4_prefix": v.get("ipv4_prefix") or "",
                        "ipv6_prefix": v.get("ipv6_prefix") or "",
                        "is_private": bool(v.get("is_private")),
                        "member_count": v_count,
                    }
                )

            locations = []
            for fac in facilities_raw:
                matched_sws = [sw for sw in switches if _facility_matches_switch(fac, sw.get("facility") or "")]
                matched_sw_ids = {int(sw["id"]) for sw in matched_sws}
                fac_members = [m for m in active_members if m.get("switch_id") in matched_sw_ids]
                cap_gbps = round(sum(int(m.get("port_speed_mbps") or 0) for m in fac_members) / 1000.0, 2)
                locations.append(
                    {
                        "id": int(fac["id"]),
                        "name": fac.get("name") or "",
                        "shortname": fac.get("shortname") or "",
                        "city": fac.get("city") or "",
                        "country": fac.get("country") or "",
                        "switch_count": len(matched_sws),
                        "member_count": len(fac_members),
                        "capacity_gbps": cap_gbps,
                    }
                )

            members_out = [
                {
                    "id": int(m["id"]),
                    "asn": int(m["asn"]),
                    "name": m.get("name") or "",
                    "shortname": m.get("shortname") or "",
                    "port_speed_mbps": int(m.get("port_speed_mbps") or 0),
                    "router_vendor": m.get("router_vendor") or "",
                    "router_model": m.get("router_model") or "",
                    "is_manrs_member": bool(m.get("is_manrs_member")),
                }
                for m in active_members
            ]

            return {
                "exchange": {
                    "ixp_name": s.get("ixp_name") or "OpenIX",
                    "ixp_shortname": s.get("ixp_shortname") or "OpenIX",
                    "city": s.get("city") or "",
                    "country": s.get("country") or "",
                },
                "infrastructures": infrastructures,
                "vlans": vlans,
                "locations": locations,
                "members": members_out,
            }
        finally:
            conn.close()

    @r.get("/statistics/series")
    def statistics_series(
        level: str = Query("ixp"),
        target_id: Optional[int] = Query(None),
        category: str = Query("bits"),
        protocol: str = Query("all"),
        period: str = Query("all"),
        user=Depends(user_dep),
    ):
        norm_level = (level or "ixp").strip().lower()
        norm_cat = (category or "bits").strip().lower()
        norm_proto = (protocol or "all").strip().lower()
        norm_period = (period or "all").strip().lower()

        if norm_level not in VALID_LEVELS:
            raise HTTPException(400, f"Invalid level '{level}'. Must be one of: {', '.join(sorted(VALID_LEVELS))}.")
        if norm_cat not in VALID_CATEGORIES:
            raise HTTPException(400, f"Invalid category '{category}'. Must be one of: bits, packets, errors.")
        if norm_proto not in VALID_PROTOCOLS:
            raise HTTPException(400, f"Invalid protocol '{protocol}'. Must be one of: all, ipv4, ipv6.")
        if norm_period not in VALID_PERIODS:
            raise HTTPException(400, f"Invalid period '{period}'. Must be one of: day, week, month, year, all.")

        conn = get_conn()
        try:
            s = _check_stats_access(conn, user)
            now = datetime.datetime.now(datetime.timezone.utc)
            traffic_cols = _get_traffic_columns(conn)

            all_members = [
                dict(row)
                for row in conn.execute(
                    "SELECT id, asn, name, shortname, ipv4, ipv6, switch_id, port_speed_mbps, status FROM members"
                ).fetchall()
            ]
            active_members = [m for m in all_members if (m.get("status") or "").lower() == "active"]

            resolved_target_id: Optional[int] = target_id
            target_label = s.get("ixp_name") or s.get("ixp_shortname") or "Exchange Aggregate"
            switch_ids: Optional[list[int]] = None
            member_ids: Optional[list[int]] = None
            capacity_bps: float = 0.0
            force_empty = False

            if norm_level == "ixp":
                resolved_target_id = None
                scoped_members = [m for m in active_members if _member_matches_protocol(m, norm_proto)]
                capacity_bps = float(sum(int(m.get("port_speed_mbps") or 0) for m in scoped_members) * 1_000_000)
                if norm_proto != "all":
                    member_ids = [int(m["id"]) for m in scoped_members]
                    if not member_ids:
                        force_empty = True

            elif norm_level in ("infrastructure", "switch"):
                if target_id is None:
                    raise HTTPException(400, f"target_id is required when level='{norm_level}'.")
                sw_row = conn.execute(
                    "SELECT id, name, facility, vendor, model FROM switches WHERE id=?",
                    (int(target_id),),
                ).fetchone()
                if not sw_row:
                    raise HTTPException(404, f"Switch/Infrastructure id={target_id} not found.")
                sw = dict(sw_row)
                resolved_target_id = int(sw["id"])
                target_label = sw.get("name") or f"Switch #{sw['id']}"
                switch_ids = [int(sw["id"])]
                sw_members = [
                    m for m in active_members
                    if m.get("switch_id") == int(sw["id"]) and _member_matches_protocol(m, norm_proto)
                ]
                capacity_bps = float(sum(int(m.get("port_speed_mbps") or 0) for m in sw_members) * 1_000_000)
                if norm_proto != "all":
                    member_ids = [int(m["id"]) for m in sw_members]
                    if not member_ids:
                        force_empty = True

            elif norm_level == "location":
                if target_id is None:
                    raise HTTPException(400, "target_id is required when level='location'.")
                fac_row = conn.execute(
                    "SELECT id, name, shortname, city, country FROM facilities WHERE id=?",
                    (int(target_id),),
                ).fetchone()
                if not fac_row:
                    raise HTTPException(404, f"Location/Facility id={target_id} not found.")
                fac = dict(fac_row)
                resolved_target_id = int(fac["id"])
                target_label = fac.get("name") or fac.get("shortname") or f"Facility #{fac['id']}"
                sw_rows = [
                    dict(r)
                    for r in conn.execute("SELECT id, facility FROM switches").fetchall()
                ]
                matched_sw_ids = [int(sw["id"]) for sw in sw_rows if _facility_matches_switch(fac, sw.get("facility") or "")]
                switch_ids = matched_sw_ids
                fac_members = [
                    m for m in active_members
                    if m.get("switch_id") in set(matched_sw_ids) and _member_matches_protocol(m, norm_proto)
                ]
                capacity_bps = float(sum(int(m.get("port_speed_mbps") or 0) for m in fac_members) * 1_000_000)
                if not matched_sw_ids:
                    force_empty = True
                elif norm_proto != "all":
                    member_ids = [int(m["id"]) for m in fac_members]
                    if not member_ids:
                        force_empty = True

            elif norm_level == "vlan":
                if target_id is None:
                    raise HTTPException(400, "target_id is required when level='vlan'.")
                vlan_row = conn.execute(
                    "SELECT id, name, vlan_tag, ipv4_prefix, ipv6_prefix, is_private FROM vlans WHERE id=?",
                    (int(target_id),),
                ).fetchone()
                if not vlan_row:
                    raise HTTPException(404, f"VLAN id={target_id} not found.")
                vlan = dict(vlan_row)
                resolved_target_id = int(vlan["id"])
                target_label = f"{vlan.get('name') or 'VLAN'} (VLAN {vlan.get('vlan_tag')})"
                vlan_members = [m for m in all_members if _member_matches_vlan(m, vlan, norm_proto)]
                active_vlan_members = [m for m in vlan_members if (m.get("status") or "").lower() == "active"]
                capacity_bps = float(
                    sum(int(m.get("port_speed_mbps") or 0) for m in (active_vlan_members or vlan_members)) * 1_000_000
                )
                member_ids = [int(m["id"]) for m in vlan_members]
                if not member_ids:
                    force_empty = True

            elif norm_level == "member":
                if target_id is None:
                    raise HTTPException(400, "target_id is required when level='member'.")
                # Resolve by member.id first, then fall back to member.asn
                m_row = conn.execute(
                    "SELECT id, asn, name, shortname, ipv4, ipv6, port_speed_mbps FROM members WHERE id=? LIMIT 1",
                    (int(target_id),),
                ).fetchone()
                if not m_row:
                    m_row = conn.execute(
                        "SELECT id, asn, name, shortname, ipv4, ipv6, port_speed_mbps FROM members WHERE asn=? LIMIT 1",
                        (int(target_id),),
                    ).fetchone()
                if not m_row:
                    raise HTTPException(404, f"Member (id or ASN={target_id}) not found.")
                member = dict(m_row)
                resolved_target_id = int(member["id"])
                target_label = f"{member.get('shortname') or member.get('name')} (AS{member['asn']})"
                capacity_bps = float(int(member.get("port_speed_mbps") or 0) * 1_000_000)
                if not _member_matches_protocol(member, norm_proto):
                    force_empty = True
                else:
                    member_ids = [int(member["id"])]

            if norm_period == "all":
                periods_map = {
                    p: _query_period_stats(
                        conn=conn,
                        now=now,
                        period=p,
                        category=norm_cat,
                        capacity_bps=capacity_bps,
                        traffic_cols=traffic_cols,
                        switch_ids=switch_ids,
                        member_ids=member_ids,
                        force_empty=force_empty,
                    )
                    for p in ORDERED_PERIODS
                }
                return {
                    "level": norm_level,
                    "target_id": resolved_target_id,
                    "target_label": target_label,
                    "category": norm_cat,
                    "protocol": norm_proto,
                    "period": "all",
                    "unit": UNIT_BY_CATEGORY[norm_cat],
                    "capacity_bps": capacity_bps,
                    "generated_at": now.isoformat(),
                    "periods": periods_map,
                }

            single = _query_period_stats(
                conn=conn,
                now=now,
                period=norm_period,
                category=norm_cat,
                capacity_bps=capacity_bps,
                traffic_cols=traffic_cols,
                switch_ids=switch_ids,
                member_ids=member_ids,
                force_empty=force_empty,
            )
            return {
                "level": norm_level,
                "target_id": resolved_target_id,
                "target_label": target_label,
                "category": norm_cat,
                "protocol": norm_proto,
                "generated_at": now.isoformat(),
                **single,
            }
        finally:
            conn.close()

    return r
