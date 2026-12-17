#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX v5.1.0 IXP Readiness & Health Check Engine.

Implements an 18-point weighted carrier-grade IXP readiness audit with:
- Grade calculation (A+ to F) and per-category sub-scores across 4 pillars
- Fast DB-backed evaluation (`GET /api/v1/health-check`) with 10-minute live-probe caching
- On-demand full external verification (`POST /api/v1/admin/health-check/run`) probing:
  PeeringDB API, Euro-IX IXPDB API, MANRS URL, Cloudflare/Google DoH SPF & DMARC TXT,
  and live HTTPS/TLS reachability
- Internal Euro-IX IX-F v1.0 JSON schema compliance validator
- Dedicated AS112 configuration endpoint (`PUT /api/v1/admin/health-check/as112`)
- Strict public vs. admin/staff data scoping (strips internal IPs, paths, and operator guides
  from unauthenticated or non-staff responses)
"""
from __future__ import annotations

import asyncio
import datetime
import html
import ipaddress
import re
import ssl
import time
import urllib.parse
from typing import Any, Callable, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from database import get_conn, get_settings_dict, record_audit, set_setting

ENGINE_VERSION = "5.1.0"
LIVE_CACHE_TTL_SECONDS = 600  # 10 minutes
HTTP_USER_AGENT = "OpenIX-HealthCheck/5.1.0 (+https://openix.net)"
PLACEHOLDER_DOMAINS = {
    "example.com",
    "example.net",
    "example.org",
    "yourmail.com",
    "yourdomain.com",
    "localhost",
    "localdomain",
    "test.local",
}

# In-memory cache for external live verification probes (10-minute TTL)
_LIVE_CACHE: dict[str, Any] = {}

CATEGORY_META = [
    {
        "id": "registries",
        "title": "Global Registries & Open Standards",
        "short_title": "Registries & Standards",
        "description": "MANRS, PeeringDB, Euro-IX IXPDB, IX-F v1.0 compliance, and federated operator OAuth2.",
    },
    {
        "id": "routing",
        "title": "Routing, BGP & Peering Services",
        "short_title": "Routing & BGP Hygiene",
        "description": "AS112 sinkhole, redundant dual-stack Route Servers, RPKI/IRR hygiene, and Looking Glass.",
    },
    {
        "id": "infrastructure",
        "title": "Ecosystem Growth & Physical Infrastructure",
        "short_title": "Infrastructure & Growth",
        "description": "Connected member scale, live switch fabric telemetry, multi-PoP colocation, and patch panels.",
    },
    {
        "id": "operations",
        "title": "Security, Mail DNS & Governance",
        "short_title": "Security & Operations",
        "description": "NOC/Abuse mail & SPF/DMARC DNS, HTTPS/TLS, portal hardening, legal governance, and transparency.",
    },
]


class As112UpdateIn(BaseModel):
    as112_enabled: bool
    as112_ipv4: str = ""
    as112_ipv6: str = ""


def invalidate_health_check_cache() -> None:
    """Clears the in-memory live external audit cache."""
    _LIVE_CACHE.clear()


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _is_truthy(val: Any, default: bool = False) -> bool:
    if val is None:
        return default
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        low = val.strip().lower()
        if low in ("true", "1", "yes", "on"):
            return True
        if low in ("false", "0", "no", "off", ""):
            return False
    return default


def _is_valid_cidr(value: str, expected_version: int) -> bool:
    raw = (value or "").strip()
    if not raw or "/" not in raw:
        return False
    try:
        net = ipaddress.ip_network(raw, strict=False)
        return net.version == expected_version
    except ValueError:
        return False


def _is_valid_ip(value: str, expected_version: Optional[int] = None) -> bool:
    raw = (value or "").strip()
    if not raw:
        return False
    if "/" in raw:
        raw = raw.split("/", 1)[0].strip()
    try:
        ip_obj = ipaddress.ip_address(raw)
        if expected_version is not None:
            return ip_obj.version == expected_version
        return True
    except ValueError:
        return False


def _ip_in_cidr(ip_str: str, cidr_str: str) -> bool:
    if not ip_str or not cidr_str:
        return False
    raw_ip = ip_str.split("/", 1)[0].strip()
    try:
        return ipaddress.ip_address(raw_ip) in ipaddress.ip_network(cidr_str.strip(), strict=False)
    except ValueError:
        return False


def _extract_email_domain(email: str) -> str:
    raw = (email or "").strip().lower()
    if "@" not in raw:
        return ""
    dom = raw.split("@", 1)[1].strip().rstrip(".")
    return dom


def _extract_url_host(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    if "://" not in raw:
        raw = f"https://{raw}"
    try:
        parsed = urllib.parse.urlparse(raw)
        return (parsed.hostname or "").strip().lower().rstrip(".")
    except Exception:
        return ""


def _is_real_email(email: str) -> bool:
    raw = (email or "").strip().lower()
    if "@" not in raw or " " in raw:
        return False
    local, dom = raw.split("@", 1)
    if not local or "." not in dom:
        return False
    if dom in PLACEHOLDER_DOMAINS:
        return False
    return True


def _grade_for_score(score: int) -> tuple[str, str]:
    if score >= 95:
        return "A+", "World-Class Carrier IXP"
    if score >= 88:
        return "A", "Tier-1 Production Ready"
    if score >= 80:
        return "B+", "Strong Operational Readiness"
    if score >= 70:
        return "B", "Production Baseline Met"
    if score >= 55:
        return "C", "Developing Exchange"
    if score >= 40:
        return "D", "Early Setup Stage"
    return "F", "Critical Gaps Present"


def _req_ip(request: Optional[Request]) -> str:
    if not request:
        return ""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else ""


def _external_fingerprint(settings: dict[str, Any]) -> str:
    keys = (
        "peeringdb_ix_id",
        "ixf_id",
        "manrs_url",
        "euroix_url",
        "website",
        "noc_email",
        "abuse_email",
        "mail_from_email",
    )
    return "|".join(f"{k}={str(settings.get(k) or '').strip()}" for k in keys)


def _select_mail_domain(settings: dict[str, Any]) -> str:
    for key in ("mail_from_email", "noc_email", "abuse_email"):
        dom = _extract_email_domain(str(settings.get(key) or ""))
        if dom and dom not in PLACEHOLDER_DOMAINS:
            return dom
    host = _extract_url_host(str(settings.get("website") or ""))
    if host and host not in PLACEHOLDER_DOMAINS:
        if host.startswith("www.") and host.count(".") >= 2:
            host = host[4:]
        return host
    return ""


async def _probe_peeringdb_ix(client: httpx.AsyncClient, ix_id: int) -> dict[str, Any]:
    if ix_id <= 0:
        return {"attempted": False, "ok": False, "error": "PeeringDB IX ID not configured"}
    url = f"https://www.peeringdb.com/api/ix/{ix_id}"
    try:
        resp = await client.get(url, headers={"Accept": "application/json", "User-Agent": HTTP_USER_AGENT})
        if resp.status_code != 200:
            return {"attempted": True, "ok": False, "http_status": resp.status_code, "error": f"PeeringDB returned HTTP {resp.status_code}"}
        payload = resp.json()
        rows = payload.get("data") or []
        if not rows:
            return {"attempted": True, "ok": False, "http_status": 200, "error": f"No PeeringDB IX record found for ID {ix_id}"}
        ix = rows[0]
        ixlans = ix.get("ixlan_set") or []
        prefixes_v4: list[str] = []
        prefixes_v6: list[str] = []
        ixf_urls: list[str] = []
        for lan in ixlans:
            u = (lan.get("ixf_ixp_member_list_url") or "").strip()
            if u:
                ixf_urls.append(u)
            for pfx in lan.get("ixpfx_set") or []:
                p = (pfx.get("prefix") or "").strip()
                proto = (pfx.get("protocol") or "").lower()
                if p:
                    if proto == "ipv6" or ":" in p:
                        prefixes_v6.append(p)
                    else:
                        prefixes_v4.append(p)
        return {
            "attempted": True,
            "ok": True,
            "http_status": 200,
            "status": str(ix.get("status") or "").lower(),
            "name": str(ix.get("name") or ""),
            "website": str(ix.get("website") or ""),
            "net_count": int(ix.get("net_count") or 0),
            "ixf_net_count": int(ix.get("ixf_net_count") or 0),
            "fac_count": len(ix.get("fac_set") or []),
            "ixlan_count": len(ixlans),
            "prefixes_v4": prefixes_v4,
            "prefixes_v6": prefixes_v6,
            "ixf_urls": ixf_urls,
        }
    except Exception as exc:
        return {"attempted": True, "ok": False, "error": f"PeeringDB lookup failed: {exc.__class__.__name__}"}


async def _probe_euroix(client: httpx.AsyncClient, ixf_id: int, euroix_url: str) -> dict[str, Any]:
    out: dict[str, Any] = {"attempted": False, "ok": False}
    if ixf_id > 0:
        out["attempted"] = True
        explore_url = f"https://ixpdb.euro-ix.net/en/explore/ixp/{ixf_id}/"
        try:
            resp = await client.get(
                explore_url,
                headers={
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "User-Agent": HTTP_USER_AGENT,
                },
                follow_redirects=True,
            )
            out["http_status"] = resp.status_code
            if resp.status_code == 200:
                body = resp.text or ""
                title_match = re.search(r"<title[^>]*>(.*?)</title>", body, flags=re.IGNORECASE | re.DOTALL)
                raw_title = html.unescape(re.sub(r"\s+", " ", title_match.group(1)).strip()) if title_match else ""
                title_lower = raw_title.lower()
                head_sample = body[:4096].lower()
                is_soft_404 = (
                    not body.strip()
                    or "404" in title_lower
                    or "not found" in title_lower
                    or "page not found" in head_sample
                )
                if not is_soft_404:
                    out["ok"] = True
                    out["url_reachable"] = True
                    out["url_http_status"] = resp.status_code
                    out["ixf_url"] = str(resp.url)
                    cleaned_name = re.sub(r"\s*[-|]\s*(ixpdb|euro-ix).*$", "", raw_title, flags=re.IGNORECASE).strip()
                    if cleaned_name and cleaned_name.lower() not in {"ixpdb", "euro-ix", "euro-ix ixpdb"}:
                        out["name"] = cleaned_name
                    return out
                out["error"] = f"Euro-IX IXPDB page not found for IX-F #{ixf_id}"
            else:
                out["error"] = f"Euro-IX IXPDB returned HTTP {resp.status_code}"
        except Exception as exc:
            out["error"] = f"Euro-IX IXPDB unreachable: {exc.__class__.__name__}"

    clean_url = (euroix_url or "").strip()
    if clean_url.startswith(("http://", "https://")):
        out["attempted"] = True
        try:
            resp = await client.get(clean_url, headers={"User-Agent": HTTP_USER_AGENT})
            out["url_http_status"] = resp.status_code
            if 200 <= resp.status_code < 400:
                out["url_reachable"] = True
                if not out.get("ok"):
                    out["ok"] = True
            else:
                out["url_reachable"] = False
        except Exception as exc:
            out["url_reachable"] = False
            out.setdefault("error", f"Euro-IX URL unreachable: {exc.__class__.__name__}")
    return out


async def _probe_url_reachable(client: httpx.AsyncClient, url: str) -> dict[str, Any]:
    clean = (url or "").strip()
    if not clean.startswith(("http://", "https://")):
        return {"attempted": False, "ok": False, "error": "URL not configured"}
    try:
        resp = await client.get(clean, headers={"User-Agent": HTTP_USER_AGENT})
        return {
            "attempted": True,
            "ok": 200 <= resp.status_code < 400,
            "http_status": resp.status_code,
            "final_url": str(resp.url),
        }
    except ssl.SSLError:
        return {"attempted": True, "ok": False, "tls_error": True, "error": "TLS certificate verification failed"}
    except httpx.ConnectError as exc:
        msg = str(exc).lower()
        is_tls = "ssl" in msg or "certificate" in msg or "tls" in msg
        return {
            "attempted": True,
            "ok": False,
            "tls_error": is_tls,
            "error": "TLS handshake failed" if is_tls else "Connection failed",
        }
    except Exception as exc:
        return {"attempted": True, "ok": False, "error": f"Request failed: {exc.__class__.__name__}"}


async def _doh_txt_lookup(client: httpx.AsyncClient, qname: str) -> list[str]:
    endpoints = (
        ("https://cloudflare-dns.com/dns-query", {"Accept": "application/dns-json", "User-Agent": HTTP_USER_AGENT}),
        ("https://dns.google/resolve", {"Accept": "application/json", "User-Agent": HTTP_USER_AGENT}),
    )
    for base, headers in endpoints:
        try:
            resp = await client.get(base, params={"name": qname, "type": "TXT"}, headers=headers)
            if resp.status_code != 200:
                continue
            data = resp.json()
            answers = data.get("Answer") or []
            records: list[str] = []
            for ans in answers:
                if int(ans.get("type") or 0) == 16:
                    raw = str(ans.get("data") or "").strip()
                    # Reassemble multi-chunk quoted TXT strings
                    cleaned = raw.replace('" "', "").strip('"')
                    if cleaned:
                        records.append(cleaned)
            return records
        except Exception:
            continue
    return []


async def _probe_dns_mail_auth(client: httpx.AsyncClient, domain: str) -> dict[str, Any]:
    if not domain or domain in PLACEHOLDER_DOMAINS:
        return {"attempted": False, "domain": domain, "spf_found": False, "dmarc_found": False}
    spf_txts, dmarc_txts = await asyncio.gather(
        _doh_txt_lookup(client, domain),
        _doh_txt_lookup(client, f"_dmarc.{domain}"),
    )
    spf_rec = next((r for r in spf_txts if "v=spf1" in r.lower()), "")
    dmarc_rec = next((r for r in dmarc_txts if "v=dmarc1" in r.lower()), "")
    dmarc_policy = ""
    if dmarc_rec:
        for part in dmarc_rec.split(";"):
            kv = part.strip()
            if kv.lower().startswith("p="):
                dmarc_policy = kv.split("=", 1)[1].strip().lower()
                break
    return {
        "attempted": True,
        "domain": domain,
        "spf_found": bool(spf_rec),
        "spf_record": spf_rec[:220],
        "dmarc_found": bool(dmarc_rec),
        "dmarc_record": dmarc_rec[:220],
        "dmarc_policy": dmarc_policy,
    }


async def _run_external_probes(settings: dict[str, Any]) -> dict[str, Any]:
    peeringdb_ix_id = int(settings.get("peeringdb_ix_id") or 0)
    ixf_id = int(settings.get("ixf_id") or 0)
    manrs_url = str(settings.get("manrs_url") or "").strip()
    euroix_url = str(settings.get("euroix_url") or "").strip()
    website = str(settings.get("website") or "").strip()
    mail_domain = _select_mail_domain(settings)

    timeout = httpx.Timeout(7.0, connect=4.5)
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True, verify=True) as client:
        pdb_res, eix_res, manrs_res, dns_res, https_res = await asyncio.gather(
            _probe_peeringdb_ix(client, peeringdb_ix_id),
            _probe_euroix(client, ixf_id, euroix_url),
            _probe_url_reachable(client, manrs_url) if manrs_url else asyncio.sleep(0, result={"attempted": False, "ok": False}),
            _probe_dns_mail_auth(client, mail_domain),
            _probe_url_reachable(client, website) if website.lower().startswith("https://") else asyncio.sleep(0, result={"attempted": False, "ok": False}),
        )

    return {
        "peeringdb": pdb_res,
        "euroix": eix_res,
        "manrs": manrs_res,
        "dns_mail": dns_res,
        "https": https_res,
    }


def _collect_db_snapshot() -> dict[str, Any]:
    conn = get_conn()
    try:
        settings = get_settings_dict(conn)

        def _safe_rows(sql: str) -> list[dict[str, Any]]:
            try:
                return [dict(r) for r in conn.execute(sql).fetchall()]
            except Exception:
                return []

        members = _safe_rows("SELECT * FROM members ORDER BY asn ASC")
        switches = _safe_rows("SELECT * FROM switches ORDER BY id ASC")
        facilities = _safe_rows("SELECT * FROM facilities ORDER BY id ASC")
        patch_panels = _safe_rows("SELECT * FROM patch_panels ORDER BY id ASC")
        vlans = _safe_rows("SELECT * FROM vlans ORDER BY id ASC")

        latest_sample_ts = ""
        sample_count_24h = 0
        try:
            row_ts = conn.execute("SELECT MAX(ts) AS max_ts FROM traffic_samples").fetchone()
            if row_ts and row_ts["max_ts"]:
                latest_sample_ts = str(row_ts["max_ts"])
            cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=24)).isoformat()
            row_cnt = conn.execute("SELECT COUNT(*) AS c FROM traffic_samples WHERE ts >= ?", (cutoff,)).fetchone()
            sample_count_24h = int(row_cnt["c"] or 0) if row_cnt else 0
        except Exception:
            pass

        approved_contracts = 0
        try:
            row_c = conn.execute("SELECT COUNT(*) AS c FROM contract_submissions WHERE status='approved'").fetchone()
            approved_contracts = int(row_c["c"] or 0) if row_c else 0
        except Exception:
            pass

        return {
            "settings": settings,
            "members": members,
            "switches": switches,
            "facilities": facilities,
            "patch_panels": patch_panels,
            "vlans": vlans,
            "latest_sample_ts": latest_sample_ts,
            "sample_count_24h": sample_count_24h,
            "approved_contracts": approved_contracts,
        }
    finally:
        conn.close()


def _mk_check(
    *,
    check_id: str,
    category: str,
    title: str,
    status: str,
    weight: int,
    ratio: float,
    summary: str,
    evidence: list[str],
    live_verified: bool,
    fix_path: str,
    fix_label: str,
    summary_md: str,
    admin_guide_md: str,
    is_admin: bool,
) -> dict[str, Any]:
    badge_map = {"pass": "OK", "partial": "PARTIAL", "missing": "MISSING"}
    clamped = max(0.0, min(1.0, float(ratio)))
    pts = round(weight * clamped, 1)
    cat_label = next((c["title"] for c in CATEGORY_META if c["id"] == category), category)
    item: dict[str, Any] = {
        "id": check_id,
        "category": category,
        "category_label": cat_label,
        "title": title,
        "status": status,
        "badge": badge_map.get(status, "MISSING"),
        "weight": weight,
        "score": pts,
        "summary": summary,
        "evidence": evidence,
        "live_verified": bool(live_verified),
        "summary_md": summary_md.strip(),
    }
    if is_admin:
        item["fix_path"] = fix_path
        item["fix_label"] = fix_label
        item["admin_guide_md"] = admin_guide_md.strip()
    return item


def _evaluate_checks(
    snap: dict[str, Any],
    ext: Optional[dict[str, Any]],
    is_admin: bool,
    live_checked_at: Optional[str],
) -> dict[str, Any]:
    s = snap["settings"]
    members = snap["members"]
    switches = snap["switches"]
    facilities = snap["facilities"]
    patch_panels = snap["patch_panels"]
    vlans = snap["vlans"]
    ext = ext or {}

    ixp_name = str(s.get("ixp_name") or "OpenIX Exchange").strip()
    ixp_short = str(s.get("ixp_shortname") or "IXP").strip()
    ixp_asn = int(s.get("ixp_asn") or 0)
    website = str(s.get("website") or "").strip()
    website_base = website.rstrip("/") if website.startswith(("http://", "https://")) else "https://your-ixp.example"
    lan_v4 = str(s.get("peering_lan_v4") or "").strip()
    lan_v6 = str(s.get("peering_lan_v6") or "").strip()
    vlan_id = int(s.get("vlan_id") or 100)

    active_members = [m for m in members if str(m.get("status") or "active").lower() == "active"]
    active_count = len(active_members)
    rs_clients = [m for m in active_members if bool(m.get("rs_client"))]
    rs_client_pct = round((len(rs_clients) / active_count) * 100, 1) if active_count else 0.0
    total_cap_gbps = round(sum(int(m.get("port_speed_mbps") or 0) for m in active_members) / 1000.0, 1)
    rpki_valid_count = sum(1 for m in active_members if str(m.get("rpki_status") or "").lower() == "valid")
    irr_set_count = sum(1 for m in active_members if bool((m.get("irr_as_set") or "").strip()))
    rpki_pct = round((rpki_valid_count / active_count) * 100, 1) if active_count else 0.0
    irr_pct = round((irr_set_count / active_count) * 100, 1) if active_count else 0.0

    checks: list[dict[str, Any]] = []

    # =========================================================================
    # CATEGORY 1: GLOBAL REGISTRIES & OPEN STANDARDS (40 pts)
    # =========================================================================

    # 1. MANRS IXP Programme (weight 10)
    is_manrs = _is_truthy(s.get("is_manrs_member"), False)
    manrs_url = str(s.get("manrs_url") or "").strip()
    manrs_ext = ext.get("manrs") or {}
    manrs_live = bool(manrs_ext.get("attempted"))
    manrs_ev: list[str] = []
    if is_manrs:
        manrs_ev.append("MANRS IXP Programme membership flag enabled in exchange profile.")
    else:
        manrs_ev.append("MANRS IXP Programme membership not yet enabled.")
    if manrs_url:
        manrs_ev.append(f"MANRS verification URL set: {manrs_url}")
    if manrs_live:
        if manrs_ext.get("ok"):
            manrs_ev.append(f"Live HTTP verification succeeded (HTTP {manrs_ext.get('http_status')}).")
        else:
            manrs_ev.append(f"Live HTTP verification warning: {manrs_ext.get('error') or 'unreachable'}.")
    manrs_ev.append(f"Current member RPKI ROA valid rate: {rpki_pct}% ({rpki_valid_count}/{active_count} active ASNs).")

    if is_manrs and manrs_url and (not manrs_live or manrs_ext.get("ok")) and (active_count == 0 or rpki_pct >= 70):
        m_status, m_ratio = "pass", 1.0
        m_sum = f"MANRS IXP active & verified ({rpki_pct}% RPKI valid)"
    elif is_manrs or rpki_pct >= 70:
        m_status = "partial"
        m_ratio = 0.6 if is_manrs else 0.35
        m_sum = "MANRS partially configured (URL or RPKI threshold pending)" if is_manrs else f"RPKI ready ({rpki_pct}%), MANRS registration pending"
    else:
        m_status, m_ratio = "missing", 0.0
        m_sum = "MANRS IXP Programme membership not configured"

    checks.append(_mk_check(
        check_id="manrs",
        category="registries",
        title="MANRS IXP Programme",
        status=m_status,
        weight=10,
        ratio=m_ratio,
        summary=m_sum,
        evidence=manrs_ev,
        live_verified=manrs_live,
        fix_path="/admin/settings",
        fix_label="Configure MANRS Membership",
        summary_md=(
            "**Mutually Agreed Norms for Routing Security (MANRS)** for IXPs is the global benchmark "
            "for preventing route hijacks, route leaks, and IP spoofing across shared peering fabrics. "
            "Tier-1 CDNs, cloud providers, and European transit networks routinely check MANRS status before peering."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Joining the MANRS IXP Programme

1. **Meet the 5 Mandatory MANRS IXP Actions**
   - **Action 1 (Prevent incorrect routing announcements):** Enforce strict IRR (`bgpq4`) + RPKI ROA Invalid-Drop filtering on all Route Servers (`rs1`/`rs2`).
   - **Action 2 (Promote MANRS to membership):** Publish your routing security policy at `{website_base}/legal/service` and display member MANRS badges.
   - **Action 3 (Protect the peering platform):** Block Layer-2 leakage (no Proxy-ARP, DHCP, IPv6 RA, STP/CDP/LLDP) and isolate ports with MAC security.
   - **Action 4 (Facilitate global operational communication):** Publish accurate 24/7 NOC and Abuse contacts in PeeringDB, Euro-IX, and your RIR WHOIS.
   - **Action 5 (Provide monitoring & debugging tools):** Operate a public Looking Glass (`{website_base}/lg`) and traffic statistics (`{website_base}/statistics`).

2. **Submit Your Official Application**
   - Apply online at https://www.manrs.org/ixps/join/
   - Provide your Exchange ASN (`AS{ixp_asn or 'XXXXX'}`), PeeringDB IX URL, Looking Glass URL (`{website_base}/lg`), and confirm Route Server IRR/RPKI filtering.

3. **Verify & Activate in OpenIX**
   - Once approved by the MANRS Secretariat, open **Admin -> Settings -> Registries & Badges**.
   - Enable **MANRS IXP Member** and paste your official MANRS participant profile URL (`https://www.manrs.org/ixps/participants/...`).
   - Run **Live External Audit** to confirm HTTP 200 verification.""",
        is_admin=is_admin,
    ))

    # 2. PeeringDB Exchange Record & Verification (weight 10)
    pdb_id = int(s.get("peeringdb_ix_id") or 0)
    pdb_ext = ext.get("peeringdb") or {}
    pdb_live = bool(pdb_ext.get("attempted"))
    pdb_ev: list[str] = []
    if pdb_id > 0:
        pdb_ev.append(f"PeeringDB IX ID configured: #{pdb_id} (https://www.peeringdb.com/ix/{pdb_id}).")
    else:
        pdb_ev.append("PeeringDB IX ID is not set (peeringdb_ix_id = 0).")

    pdb_score_ratio = 0.0
    if pdb_id > 0:
        if pdb_live:
            if pdb_ext.get("ok"):
                pdb_status_ok = pdb_ext.get("status") == "ok"
                pdb_ev.append(
                    f"Live PeeringDB API: '{pdb_ext.get('name')}' (status={pdb_ext.get('status')}, "
                    f"nets={pdb_ext.get('net_count')}, ixf_nets={pdb_ext.get('ixf_net_count')}, facs={pdb_ext.get('fac_count')})."
                )
                pdb_v4 = pdb_ext.get("prefixes_v4") or []
                pdb_v6 = pdb_ext.get("prefixes_v6") or []
                if pdb_v4 or pdb_v6:
                    pdb_ev.append(f"PeeringDB IXLAN prefixes: IPv4={', '.join(pdb_v4) or 'none'} | IPv6={', '.join(pdb_v6) or 'none'}.")
                ixf_linked = bool(pdb_ext.get("ixf_urls"))
                if ixf_linked:
                    pdb_ev.append(f"PeeringDB IX-F auto-sync URL configured: {pdb_ext['ixf_urls'][0]}")
                else:
                    pdb_ev.append("PeeringDB IXLAN does not have an IX-F Member Export URL linked yet.")

                lan_v4_match = bool(lan_v4 and lan_v4 in pdb_v4)
                lan_v6_match = bool(lan_v6 and lan_v6 in pdb_v6)
                web_pdb = _extract_url_host(pdb_ext.get("website") or "")
                web_loc = _extract_url_host(website)
                web_match = bool(web_pdb and web_loc and web_pdb == web_loc)
                if web_pdb:
                    pdb_ev.append(f"Website check: PeeringDB={web_pdb} ({'matches' if web_match else 'differs from'} local {web_loc or 'unset'}).")

                sub = 0.45 if pdb_status_ok else 0.2
                if pdb_ext.get("fac_count", 0) > 0:
                    sub += 0.15
                if lan_v4_match or (pdb_v4 and not lan_v4):
                    sub += 0.15
                if lan_v6_match or pdb_v6:
                    sub += 0.1
                if ixf_linked:
                    sub += 0.1
                if web_match:
                    sub += 0.05
                pdb_score_ratio = min(1.0, sub)
                if pdb_status_ok and pdb_score_ratio >= 0.85:
                    p_status = "pass"
                    p_sum = f"Verified on PeeringDB (#{pdb_id}, {pdb_ext.get('net_count')} networks)"
                else:
                    p_status = "partial"
                    p_sum = f"PeeringDB #{pdb_id} live, align IXLAN prefixes / IX-F URL"
            else:
                pdb_ev.append(f"Live PeeringDB API check failed: {pdb_ext.get('error')}.")
                p_status, pdb_score_ratio = "partial", 0.35
                p_sum = f"PeeringDB #{pdb_id} set, live API check failed"
        else:
            p_status, pdb_score_ratio = "pass", 0.9
            p_sum = f"PeeringDB IX #{pdb_id} configured (run Live Audit to verify API)"
    else:
        p_status, pdb_score_ratio = "missing", 0.0
        p_sum = "PeeringDB IX record not linked"

    checks.append(_mk_check(
        check_id="peeringdb_ix",
        category="registries",
        title="PeeringDB Exchange Record & Verification",
        status=p_status,
        weight=10,
        ratio=pdb_score_ratio,
        summary=p_sum,
        evidence=pdb_ev,
        live_verified=pdb_live,
        fix_path="/admin/settings",
        fix_label="Link PeeringDB IX ID",
        summary_md=(
            "**PeeringDB** is the primary global interconnection directory used by network engineers "
            "and automated peering tooling (`peering-manager`, `arouteserver`, `ixp-manager`). "
            "Linking your IX-F export URL enables zero-touch automatic member synchronization."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: PeeringDB Exchange Registration & IX-F Auto-Sync

1. **Create Your PeeringDB Organization (`org`)**
   - Sign in at https://www.peeringdb.com/ and request Organization creation for your legal entity.
   - Wait for PeeringDB AdminCom approval (typically 24-48h with matching WHOIS/domain email).

2. **Create the Internet Exchange (`ix`) Object**
   - Under your Organization, click **Add Exchange**.
   - Fill in Exchange Name (`{ixp_name}`), Website (`{website_base}`), Country/City, Media Type (`Ethernet`), and Tech/Policy NOC emails.

3. **Configure IXLAN & Peering Prefixes (`ixlan` + `ixpfx`)**
   - Open your new IX page -> **IXLAN** tab -> add your exact IPv4 (`{lan_v4 or '192.0.2.0/24'}`) and IPv6 (`{lan_v6 or '2001:db8::/64'}`) prefixes.
   - Link every colocation facility (`fac`) where your switching fabric is deployed.

4. **Enable Automatic IX-F Member Sync**
   - On your PeeringDB IXLAN edit form, set:
     - **IX-F Member Export URL:** `{website_base}/ixf-members.json`
     - **IX-F Schema Version:** `1.0`
   - PeeringDB will automatically poll OpenIX and validate connected ASNs, IPs, and port speeds.

5. **Save PeeringDB IX ID in OpenIX**
   - Copy the numeric ID from `https://www.peeringdb.com/ix/<ID>` into **Admin -> Settings -> Exchange Identity -> PeeringDB IX ID**.""",
        is_admin=is_admin,
    ))

    # 3. Euro-IX IXPDB Registration (weight 8)
    is_euroix = _is_truthy(s.get("is_euroix_member"), False)
    ixf_id = int(s.get("ixf_id") or 0)
    euroix_url = str(s.get("euroix_url") or "").strip()
    eix_ext = ext.get("euroix") or {}
    eix_live = bool(eix_ext.get("attempted"))
    eix_ev: list[str] = []
    eix_ev.append(f"IX-F Database ID (`ixf_id`): {ixf_id if ixf_id > 0 else 'not set'}.")
    eix_ev.append(f"Euro-IX member badge flag: {'enabled' if is_euroix else 'disabled'}.")
    if euroix_url:
        eix_ev.append(f"Euro-IX profile URL: {euroix_url}")
    if eix_live:
        if eix_ext.get("ok"):
            if eix_ext.get("name") and (eix_ext.get("country") or eix_ext.get("city")):
                eix_ev.append(
                    f"Live Euro-IX IXPDB verified: '{eix_ext.get('name')}' "
                    f"({eix_ext.get('country') or '-'}/{eix_ext.get('city') or '-'})."
                )
            elif eix_ext.get("name"):
                eix_ev.append(
                    f"Live Euro-IX IXPDB verified: '{eix_ext.get('name')}' "
                    f"(HTTP {eix_ext.get('http_status') or 200})."
                )
            elif eix_ext.get("url_reachable"):
                eix_ev.append(
                    f"Live Euro-IX URL verified reachable (HTTP {eix_ext.get('url_http_status') or eix_ext.get('http_status')})."
                )
        else:
            eix_ev.append(f"Live Euro-IX verification notice: {eix_ext.get('error') or 'record not found'}.")

    if ixf_id > 0 and is_euroix and (not eix_live or eix_ext.get("ok")):
        e_status, e_ratio = "pass", 1.0
        e_sum = f"Euro-IX IXPDB registered (IX-F #{ixf_id})"
    elif ixf_id > 0 or is_euroix:
        e_status = "partial"
        e_ratio = 0.65 if (ixf_id > 0 and (not eix_live or eix_ext.get("ok"))) else 0.45
        e_sum = f"IX-F #{ixf_id} set, Euro-IX verification/badge incomplete" if ixf_id > 0 else "Euro-IX badge enabled, IX-F ID missing"
    else:
        e_status, e_ratio = "missing", 0.0
        e_sum = "Euro-IX IXPDB & IX-F ID not registered"

    checks.append(_mk_check(
        check_id="euroix",
        category="registries",
        title="Euro-IX IXPDB Registration",
        status=e_status,
        weight=8,
        ratio=e_ratio,
        summary=e_sum,
        evidence=eix_ev,
        live_verified=eix_live,
        fix_path="/admin/settings",
        fix_label="Configure Euro-IX & IX-F ID",
        summary_md=(
            "The **Euro-IX IXP Database (IXPDB)** assigns the globally unique `ixf_id` required by the "
            "IX-F JSON Member Export standard and aggregates exchange metrics for global researchers and carriers."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Euro-IX IXPDB & Membership Registration

1. **Register Your IXP in the Euro-IX IXP Database (Free for all IXPs)**
   - Visit https://ixpdb.euro-ix.net/ and sign in (PeeringDB OAuth supported).
   - Submit your exchange under **IXPs -> Add IXP** with your PeeringDB IX ID, colocation facilities, and switch inventory.
   - Set **IX-F Member Export URL** to `{website_base}/ixf-members.json`.

2. **Obtain Your Official `ixf_id`**
   - Once approved, your URL will be `https://ixpdb.euro-ix.net/en/explore/ixp/<IXF_ID>/`.
   - Enter `<IXF_ID>` into **Admin -> Settings -> Exchange Identity -> IX-F ID**.

3. **Apply for Euro-IX Association Membership (Optional for Associate/Full Status)**
   - Review membership tiers at https://www.euro-ix.net/en/aboutixps/join-euro-ix/
   - Once affiliated, enable **Euro-IX Member** and save your official Euro-IX profile URL in **Admin -> Settings**.""",
        is_admin=is_admin,
    ))

    # 4. Euro-IX IX-F v1.0 JSON Export Compliance (weight 7)
    ixf_checks_passed = 0
    ixf_checks_total = 6
    ixf_ev: list[str] = []

    has_ixf_id = ixf_id > 0
    if has_ixf_id:
        ixf_checks_passed += 1
        ixf_ev.append(f"Schema check 1/6 PASS: ixf_id={ixf_id} (> 0).")
    else:
        ixf_ev.append("Schema check 1/6 FAIL: ixf_id is 0 (Euro-IX & PeeringDB require a non-zero ixf_id).")

    has_lan = _is_valid_cidr(lan_v4, 4) or _is_valid_cidr(lan_v6, 6)
    if has_lan:
        ixf_checks_passed += 1
        ixf_ev.append(f"Schema check 2/6 PASS: Valid Peering LAN CIDR(s) ({lan_v4 or 'no-v4'} / {lan_v6 or 'no-v6'}).")
    else:
        ixf_ev.append("Schema check 2/6 FAIL: Missing valid IPv4/IPv6 Peering LAN CIDR in settings.")

    has_country_name = bool((s.get("ixp_shortname") or "").strip() and (s.get("country") or "").strip())
    if has_country_name:
        ixf_checks_passed += 1
        ixf_ev.append(f"Schema check 3/6 PASS: Exchange identity ({ixp_short}, country={s.get('country')}).")
    else:
        ixf_ev.append("Schema check 3/6 FAIL: Missing exchange shortname or ISO country code.")

    sw_valid = [sw for sw in switches if (sw.get("facility") or "").strip()]
    if switches and len(sw_valid) == len(switches):
        ixf_checks_passed += 1
        ixf_ev.append(f"Schema check 4/6 PASS: All {len(switches)} switch(es) include colocation facility metadata.")
    elif switches:
        ixf_checks_passed += 0.5
        ixf_ev.append(f"Schema check 4/6 WARN: {len(sw_valid)}/{len(switches)} switches have facility/colo populated.")
    else:
        ixf_ev.append("Schema check 4/6 FAIL: No switches defined in fabric (switch[] array is empty).")

    if active_count > 0:
        m_with_ip = sum(1 for m in active_members if _is_valid_ip(m.get("ipv4") or "", 4) or _is_valid_ip(m.get("ipv6") or "", 6))
        m_with_if = sum(1 for m in active_members if int(m.get("switch_id") or 0) > 0 and int(m.get("port_speed_mbps") or 0) > 0)
        m_with_mac = sum(1 for m in active_members if bool((m.get("mac_address") or "").strip()))

        if m_with_ip == active_count and m_with_if == active_count:
            ixf_checks_passed += 1
            ixf_ev.append(f"Schema check 5/6 PASS: 100% of {active_count} active members have valid vlan_list IPs & if_list switch ports.")
        elif m_with_ip > 0:
            ixf_checks_passed += 0.5
            ixf_ev.append(f"Schema check 5/6 WARN: {m_with_ip}/{active_count} have peering IPs; {m_with_if}/{active_count} have switch_id/speed.")
        else:
            ixf_ev.append("Schema check 5/6 FAIL: Active members lack valid peering IPs or switch port assignments.")

        mac_ratio = m_with_mac / active_count
        if mac_ratio >= 0.8:
            ixf_checks_passed += 1
            ixf_ev.append(f"Schema check 6/6 PASS: {m_with_mac}/{active_count} active members have MAC addresses populated.")
        elif mac_ratio > 0:
            ixf_checks_passed += 0.5
            ixf_ev.append(f"Schema check 6/6 WARN: Only {m_with_mac}/{active_count} active members have MAC addresses.")
        else:
            ixf_ev.append("Schema check 6/6 FAIL: No active members have MAC addresses recorded.")
    else:
        ixf_ev.append("Schema check 5/6 FAIL: No active members to populate member_list[].")
        ixf_ev.append("Schema check 6/6 FAIL: No member MAC addresses available.")

    ixf_ratio = ixf_checks_passed / ixf_checks_total
    if ixf_ratio >= 0.9:
        ixf_status = "pass"
        ixf_sum = f"IX-F v1.0 export compliant ({round(ixf_ratio * 100)}% spec score)"
    elif ixf_ratio >= 0.5:
        ixf_status = "partial"
        ixf_sum = f"IX-F v1.0 partially compliant ({round(ixf_ratio * 100)}% spec score)"
    else:
        ixf_status = "missing"
        ixf_sum = "IX-F v1.0 export missing required fields"

    checks.append(_mk_check(
        check_id="ixf_schema",
        category="registries",
        title="Euro-IX IX-F v1.0 JSON Export Compliance",
        status=ixf_status,
        weight=7,
        ratio=ixf_ratio,
        summary=ixf_sum,
        evidence=ixf_ev,
        live_verified=True,
        fix_path="/ixf-export",
        fix_label="Inspect IX-F JSON Feed",
        summary_md=(
            "OpenIX publishes a live **Euro-IX IX-F v1.0 JSON** feed at `/ixf-members.json`. "
            "PeeringDB and IXPDB reject feeds that lack valid `ixf_id`, Peering LAN CIDRs, switch colocation metadata, "
            "or member `vlan_list`/`if_list`/`mac_addresses` fields."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Passing Euro-IX IX-F v1.0 Validation

1. **Public Feed Endpoints**
   - Primary feed: `{website_base}/ixf-members.json`
   - API mirror: `{website_base}/api/v1/ixf/member-export.json`

2. **Required Metadata Checklist**
   - Set non-zero **IX-F ID**, **PeeringDB IX ID**, **Country**, and **Peering LAN IPv4/IPv6 CIDRs** in **Admin -> Settings**.
   - Assign every switch in **Admin -> Switches** to a valid **Colocation Facility** (`colo`), city, and country.
   - Assign every active member in **Admin -> Members** a valid `ipv4`/`ipv6` inside the peering LAN, a `switch_id`, `port_speed_mbps`, and authorized `mac_address`.

3. **Validate Against Official Euro-IX Schema**
   ```bash
   curl -sS {website_base}/ixf-members.json | jq '.version, .ixp_list[0].ixf_id, (.member_list | length)'
   ```
   - Schema reference: https://github.com/euro-ix/json-schemas/blob/master/versions/ixp-member-list-1.0.schema.json""",
        is_admin=is_admin,
    ))

    # 5. PeeringDB OAuth2 SSO (weight 5)
    pdb_oauth_on = _is_truthy(s.get("peeringdb_oauth_enabled"), False)
    has_pdb_cid = bool((s.get("peeringdb_client_id") or "").strip())
    has_pdb_sec = bool((s.get("peeringdb_client_secret") or "").strip())
    oauth_ev = [
        f"PeeringDB OAuth2 toggle: {'enabled' if pdb_oauth_on else 'disabled'}.",
        f"OAuth2 Client ID: {'configured' if has_pdb_cid else 'missing'}.",
        f"OAuth2 Client Secret: {'configured' if has_pdb_sec else 'missing'}.",
    ]
    if pdb_oauth_on and has_pdb_cid and has_pdb_sec:
        oa_status, oa_ratio = "pass", 1.0
        oa_sum = "PeeringDB OAuth2 SSO active & configured"
    elif has_pdb_cid or has_pdb_sec:
        oa_status, oa_ratio = "partial", 0.5
        oa_sum = "PeeringDB OAuth2 partially configured"
    else:
        oa_status, oa_ratio = "missing", 0.0
        oa_sum = "PeeringDB OAuth2 SSO not configured"

    checks.append(_mk_check(
        check_id="peeringdb_oauth",
        category="registries",
        title="PeeringDB OAuth2 SSO",
        status=oa_status,
        weight=5,
        ratio=oa_ratio,
        summary=oa_sum,
        evidence=oauth_ev,
        live_verified=False,
        fix_path="/docs/peeringdb-setup",
        fix_label="Open PeeringDB OAuth2 Guide",
        summary_md=(
            "**PeeringDB OAuth2 SSO** lets network operators sign in with their verified PeeringDB account "
            "and automatically proves ownership of their ASNs—eliminating fake registrations and manual ASN vetting."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: PeeringDB OAuth2 Single Sign-On

1. **Register an OAuth2 Application in PeeringDB**
   - Visit https://www.peeringdb.com/oauth2/applications/ -> **New Application**.
   - **Client Type:** `Confidential`
   - **Authorization Grant Type:** `Authorization code`
   - **Redirect URI (exact):**
     ```text
     {website_base}/api/v1/auth/peeringdb/callback
     ```

2. **Save Credentials in OpenIX**
   - Go to **Admin -> Settings -> PeeringDB OAuth2**.
   - Paste `Client ID` and `Client Secret`, enable **PeeringDB OAuth2 SSO**, and click Save.
   - Full visual walkthrough available at `/docs/peeringdb-setup`.""",
        is_admin=is_admin,
    ))

    # =========================================================================
    # CATEGORY 2: ROUTING, BGP & PEERING SERVICES (32 pts)
    # =========================================================================

    # 6. AS112 Reverse-DNS Sinkhole Service (weight 6)
    as112_enabled = _is_truthy(s.get("as112_enabled"), False)
    as112_ipv4 = str(s.get("as112_ipv4") or "").strip()
    as112_ipv6 = str(s.get("as112_ipv6") or "").strip()
    as112_member = next((m for m in active_members if int(m.get("asn") or 0) == 112), None)
    as112_ev: list[str] = []
    if as112_member:
        as112_ev.append(
            f"Active AS112 peer detected in member table (IPv4={as112_member.get('ipv4') or 'none'}, "
            f"IPv6={as112_member.get('ipv6') or 'none'})."
        )
    if as112_enabled:
        as112_ev.append(f"AS112 service enabled in settings (IPv4={as112_ipv4 or 'unset'}, IPv6={as112_ipv6 or 'unset'}).")
    else:
        as112_ev.append("AS112 service flag is disabled in exchange settings.")
    if not as112_member and not as112_enabled:
        as112_ev.append("No AS112 reverse-DNS sinkhole peer or dedicated node detected on the peering LAN.")

    if as112_member or (as112_enabled and (_is_valid_ip(as112_ipv4, 4) or _is_valid_ip(as112_ipv6, 6))):
        a112_status, a112_ratio = "pass", 1.0
        a112_ip_info = as112_ipv4 or (as112_member.get("ipv4") if as112_member else "") or as112_ipv6 or "active"
        a112_sum = f"AS112 reverse-DNS sinkhole active ({a112_ip_info})"
    elif as112_enabled:
        a112_status, a112_ratio = "partial", 0.6
        a112_sum = "AS112 enabled, add Peering LAN IPv4/IPv6 address"
    else:
        a112_status, a112_ratio = "missing", 0.0
        a112_sum = "AS112 service not detected"

    checks.append(_mk_check(
        check_id="as112",
        category="routing",
        title="AS112 Reverse-DNS Sinkhole Service (RFC 7534/7535)",
        status=a112_status,
        weight=6,
        ratio=a112_ratio,
        summary=a112_sum,
        evidence=as112_ev,
        live_verified=False,
        fix_path="/admin/health-check",
        fix_label="Configure AS112 Inline",
        summary_md=(
            "**AS112** (RFC 7534 / RFC 7535) is a global community anycast reverse-DNS sinkhole that absorbs "
            "leaked RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) and link-local DNS queries locally "
            "at the IXP—reducing latency and protecting the global root DNS infrastructure."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Deploying an AS112 Anycast Node (BIRD 2 + BIND9 / Unbound)

1. **Assign Peering LAN Loopback & Service IPs**
   - Allocate a Peering LAN IPv4/IPv6 on VLAN `{vlan_id}` (e.g. `{as112_ipv4 or '192.0.2.112'}` / `{as112_ipv6 or '2001:db8::112'}`).
   - Add the official AS112 anycast addresses to loopback `lo`:
     ```bash
     ip addr add 192.175.48.1/32 dev lo     # prisoner.iana.org
     ip addr add 192.175.48.6/32 dev lo     # blackhole-1.iana.org
     ip addr add 192.175.48.42/32 dev lo    # blackhole-2.iana.org
     ip addr add 192.31.196.1/32 dev lo     # anycast.as112.arpa (DNAME)
     ip -6 addr add 2620:4f:8000::1/128 dev lo
     ip -6 addr add 2620:4f:8000::6/128 dev lo
     ip -6 addr add 2620:4f:8000::42/128 dev lo
     ip -6 addr add 2001:4:112::1/128 dev lo
     ```

2. **Install & Configure BIND9 (or Unbound) Authoritative Empty Zones**
   - Install BIND9 (`apt install bind9`) and configure authoritative empty zones for `10.in-addr.arpa`, `16-31.172.in-addr.arpa`, `168.192.in-addr.arpa`, `254.169.in-addr.arpa`, `hostname.as112.net`, and `empty.as112.arpa` per RFC 7534.
   - Disable recursion (`recursion no;`) and listen only on the loopback anycast IPs above.

3. **Announce AS112 Prefixes to Your Route Servers via BIRD 2**
   ```conf
   router id {as112_ipv4 or '192.0.2.112'};
   protocol static as112_v4 {{
       ipv4;
       route 192.175.48.0/24 blackhole;
       route 192.31.196.0/24 blackhole;
   }}
   protocol static as112_v6 {{
       ipv6;
       route 2620:4f:8000::/48 blackhole;
       route 2001:4:112::/48 blackhole;
   }}
   protocol bgp rs1_v4 {{
       local as 112;
       neighbor {s.get('rs1_ipv4') or '192.0.2.1'} as {ixp_asn or 65000};
       ipv4 {{ import none; export where proto = "as112_v4"; }};
   }}
   ```

4. **Register & Activate**
   - Optionally register your node at https://www.as112.net/ and save your AS112 status & peering IPs using the inline form below (or add `AS112` under **Admin -> Members**).""",
        is_admin=is_admin,
    ))

    # 7. Redundant Dual-Stack Route Servers RS1 + RS2 (weight 8)
    rs1_v4 = str(s.get("rs1_ipv4") or "").strip()
    rs1_v6 = str(s.get("rs1_ipv6") or "").strip()
    rs2_v4 = str(s.get("rs2_ipv4") or "").strip()
    rs2_v6 = str(s.get("rs2_ipv6") or "").strip()
    has_rs1 = _is_valid_ip(rs1_v4, 4) or _is_valid_ip(rs1_v6, 6)
    has_rs2 = _is_valid_ip(rs2_v4, 4) or _is_valid_ip(rs2_v6, 6)
    rs1_dual = _is_valid_ip(rs1_v4, 4) and _is_valid_ip(rs1_v6, 6)
    rs2_dual = _is_valid_ip(rs2_v4, 4) and _is_valid_ip(rs2_v6, 6)

    rs_ev = [
        f"Exchange Route Server ASN: {'AS' + str(ixp_asn) if ixp_asn > 0 else 'missing'}.",
        f"RS1: IPv4={rs1_v4 or 'unset'} | IPv6={rs1_v6 or 'unset'}.",
        f"RS2: IPv4={rs2_v4 or 'unset'} | IPv6={rs2_v6 or 'unset'}.",
        f"Route Server participants: {len(rs_clients)}/{active_count} active members ({rs_client_pct}%).",
    ]
    if ixp_asn > 0 and rs1_dual and rs2_dual:
        rs_status, rs_ratio = "pass", 1.0
        rs_sum = f"Redundant dual-stack RS1 + RS2 configured ({len(rs_clients)} RS peers)"
    elif ixp_asn > 0 and has_rs1 and has_rs2:
        rs_status, rs_ratio = "partial", 0.75
        rs_sum = "RS1 + RS2 configured (IPv6 dual-stack pending on one or both)"
    elif ixp_asn > 0 and has_rs1:
        rs_status, rs_ratio = "partial", 0.45
        rs_sum = "Single Route Server (RS1) only — add RS2 for high availability"
    else:
        rs_status, rs_ratio = "missing", 0.0
        rs_sum = "Route Servers not configured"

    checks.append(_mk_check(
        check_id="route_servers",
        category="routing",
        title="Redundant Dual-Stack Route Servers (RS1 + RS2)",
        status=rs_status,
        weight=8,
        ratio=rs_ratio,
        summary=rs_sum,
        evidence=rs_ev,
        live_verified=False,
        fix_path="/admin/settings",
        fix_label="Configure Route Servers",
        summary_md=(
            "**Redundant Dual-Stack Route Servers (RS1 + RS2)** enable multilateral peering (MLPA) so every "
            "new member instantly exchanges traffic with dozens of peers via two BGP sessions instead of N^2 bilateral sessions."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Redundant BIRD 2 / OpenBGPD Route Servers (RFC 7947/7948)

1. **Architecture Best Practice (Software & Hardware Diversity)**
   - Run **RS1** on **BIRD 2** (`bird2`) and **RS2** on a separate VM/host (ideally **OpenBGPD** or a second BIRD 2 node in a separate PoP/hypervisor).
   - Never forward data-plane traffic (`net.ipv4.ip_forward = 0`, `net.ipv6.conf.all.forwarding = 0`).

2. **Core BIRD 2 Route Server Template (Transparent AS-Path)**
   ```conf
   define IXP_ASN = {ixp_asn or 65000};
   template bgp rs_client {{
       local as IXP_ASN;
       rs client;                 # RFC 7947 transparent AS-path (does not prepend IXP ASN)
       passive on;
       interpret communities on;
       allow local as 1;
       hold time 90;
       keepalive time 30;
   }}
   ```

3. **Standard Euro-IX Large BGP Communities (RFC 8092)**
   - `{ixp_asn or 65000}:0:PEER_ASN` -> Do not announce to `PEER_ASN`
   - `{ixp_asn or 65000}:1:PEER_ASN` -> Announce to `PEER_ASN`
   - `{ixp_asn or 65000}:1101:1` -> Tagged RPKI Valid / `{ixp_asn or 65000}:1101:2` -> RPKI Unknown
   - Use **ARouteServer** (`arouteserver bird --cfg /etc/arouteserver/general.yml`) or OpenIX's built-in Route Server config generator at `/route-servers`.

4. **Record RS1 & RS2 Dual-Stack IPs**
   - Enter both IPv4 and IPv6 addresses for **RS1** and **RS2** in **Admin -> Settings -> Network & Route Servers**.""",
        is_admin=is_admin,
    ))

    # 8. RPKI ROA Invalid-Drop & IRR Prefix Filtering (weight 8)
    hygiene_score_pct = round((rpki_pct * 0.65) + (irr_pct * 0.35), 1) if active_count else 0.0
    rpki_ev = [
        f"RPKI ROA valid active members: {rpki_valid_count}/{active_count} ({rpki_pct}%).",
        f"Active members with IRR AS-SET populated: {irr_set_count}/{active_count} ({irr_pct}%).",
        f"Combined routing hygiene index: {hygiene_score_pct}% (Target >= 85% for PASS, >= 50% for PARTIAL).",
    ]
    if active_count == 0:
        rh_status, rh_ratio = "missing", 0.0
        rh_sum = "No active members yet to verify RPKI/IRR hygiene"
    elif rpki_pct >= 85 and irr_pct >= 85:
        rh_status, rh_ratio = "pass", 1.0
        rh_sum = f"Strong hygiene: {rpki_pct}% RPKI valid, {irr_pct}% IRR AS-SET"
    elif hygiene_score_pct >= 85:
        rh_status, rh_ratio = "pass", 0.95
        rh_sum = f"RPKI {rpki_pct}% / IRR {irr_pct}% (hygiene index {hygiene_score_pct}%)"
    elif hygiene_score_pct >= 50:
        rh_status, rh_ratio = "partial", round(hygiene_score_pct / 100.0, 2)
        rh_sum = f"Partial hygiene: {rpki_pct}% RPKI valid, {irr_pct}% IRR AS-SET"
    else:
        rh_status, rh_ratio = "missing", round(hygiene_score_pct / 100.0, 2)
        rh_sum = f"Low hygiene: {rpki_pct}% RPKI valid, {irr_pct}% IRR AS-SET"

    checks.append(_mk_check(
        check_id="rpki_hygiene",
        category="routing",
        title="RPKI ROA Invalid-Drop & IRR Prefix Filtering",
        status=rh_status,
        weight=8,
        ratio=rh_ratio,
        summary=rh_sum,
        evidence=rpki_ev,
        live_verified=False,
        fix_path="/admin/members",
        fix_label="Audit Member RPKI & IRR",
        summary_md=(
            "**RPKI Route Origin Validation (ROV)** combined with **IRR (`bgpq4`) prefix-list filtering** "
            "prevents BGP hijacks and accidental fat-finger route leaks from propagating across your entire IXP."
        ),
        admin_guide_md="""### A-Z Setup Guide: Routinator / StayRTR + `bgpq4` Automated Filtering

1. **Deploy Redundant RPKI-to-Router (RTR) Validators**
   - Install **Routinator** (NLnet Labs) on RS1 and **StayRTR** (Cloudflare) on RS2 for validator diversity:
     ```bash
     apt install routinator
     routinator-init --accept-arin-rpa
     systemctl enable --now routinator
     # Default RTR listen socket: 127.0.0.1:3323
     ```

2. **Connect BIRD 2 to RTR and Drop RPKI Invalids**
   ```conf
   roa4 table r4;
   roa6 table r6;
   protocol rpki routinator_local {
       roa4 { table r4; };
       roa6 { table r6; };
       remote "127.0.0.1" port 3323;
       retry keep 90;
       refresh keep 900;
       expire keep 172800;
   }
   # Inside inbound Route Server import filter:
   if (roa_check(r4, net, bgp_path.last) = ROA_INVALID) then reject;
   ```

3. **Automate IRR Prefix Lists with `bgpq4`**
   ```bash
   bgpq4 -b -4 -m 24 -l AS64512_v4 AS-MEMBER-SET
   bgpq4 -b -6 -m 48 -l AS64512_v6 AS-MEMBER-SET
   ```
   - Populate `irr_as_set` on every member in **Admin -> Members** and click **Verify RPKI** to sync live RIPEstat ROV status.""",
        is_admin=is_admin,
    ))

    # 9. Dual-Stack Peering LAN (IPv4 + IPv6) (weight 6)
    v4_ok = _is_valid_cidr(lan_v4, 4)
    v6_ok = _is_valid_cidr(lan_v6, 6)
    m_v4_cnt = sum(1 for m in active_members if _is_valid_ip(m.get("ipv4") or "", 4))
    m_v6_cnt = sum(1 for m in active_members if _is_valid_ip(m.get("ipv6") or "", 6))
    v6_cov = round((m_v6_cnt / active_count) * 100, 1) if active_count else 0.0
    lan_ev = [
        f"Peering LAN IPv4 CIDR: {lan_v4 or 'missing'} ({'valid' if v4_ok else 'invalid/unset'}).",
        f"Peering LAN IPv6 CIDR: {lan_v6 or 'missing'} ({'valid' if v6_ok else 'invalid/unset'}).",
        f"Active member addressing: {m_v4_cnt}/{active_count} IPv4 | {m_v6_cnt}/{active_count} IPv6 ({v6_cov}% IPv6 coverage).",
    ]
    if vlans:
        lan_ev.append(f"Configured VLAN pools in database: {len(vlans)} (primary VLAN {vlan_id}).")

    if v4_ok and v6_ok and (active_count == 0 or v6_cov >= 70):
        ds_status, ds_ratio = "pass", 1.0
        ds_sum = f"Dual-stack Peering LAN active ({v6_cov}% member IPv6)" if active_count else "Dual-stack IPv4 + IPv6 CIDRs valid"
    elif v4_ok and v6_ok:
        ds_status, ds_ratio = "partial", 0.75
        ds_sum = f"Dual-stack LAN ready, IPv6 adoption at {v6_cov}% (<70%)"
    elif v4_ok or v6_ok:
        ds_status, ds_ratio = "partial", 0.45
        ds_sum = "Single-stack Peering LAN — add IPv6 /64 prefix" if v4_ok else "IPv6-only Peering LAN — add IPv4 prefix"
    else:
        ds_status, ds_ratio = "missing", 0.0
        ds_sum = "Peering LAN IPv4/IPv6 CIDRs not configured"

    checks.append(_mk_check(
        check_id="dual_stack_lan",
        category="routing",
        title="Dual-Stack Peering LAN (IPv4 + IPv6)",
        status=ds_status,
        weight=6,
        ratio=ds_ratio,
        summary=ds_sum,
        evidence=lan_ev,
        live_verified=False,
        fix_path="/admin/vlans",
        fix_label="Manage VLANs & IP Pools",
        summary_md=(
            "Modern IXPs allocate both an **RIR IXP IPv4 prefix (`/24`–`/22`)** and a dedicated **IPv6 `/64` peering LAN** "
            "using deterministic addressing (such as embedding the member ASN or last IPv4 octet into the IPv6 host identifier)."
        ),
        admin_guide_md="""### A-Z Setup Guide: RIR IXP Prefix Allocation & Dual-Stack Addressing

1. **Request Dedicated IXP Space from Your RIR (RIPE NCC / ARIN / APNIC / LACNIC / AFRINIC)**
   - Under RIPE NCC policy (`ripe-733`), new IXPs qualify for a dedicated IPv4 IXP pool (e.g. `/24`) and an IPv6 `/48` (assigning a `/64` per Peering LAN VLAN).
   - Keep the peering LAN unannounced in the global DFZ (or originate only with strict RPKI ROA if needed for traceroute visibility).

2. **Standard Euro-IX IPv6 Addressing Convention**
   - Encode the member's ASN or IPv4 last octet into IPv6 for instant NOC readability:
     - Example: IPv4 `185.1.100.42` -> IPv6 `2001:7f8:99::42` (or `2001:7f8:99::a506:4512:1` for AS64512).

3. **Configure in OpenIX**
   - Enter both CIDRs in **Admin -> Settings -> Network** and register matching pools in **Admin -> VLANs & IP Pools**.""",
        is_admin=is_admin,
    ))

    # 10. Live Route Server Looking Glass (weight 4)
    birdseye_url = str(s.get("birdseye_url") or "").strip()
    has_birdseye = birdseye_url.startswith(("http://", "https://"))
    mikrotik_online = [
        sw for sw in switches
        if str(sw.get("poll_type") or "").startswith("mikrotik") and str(sw.get("status") or "").lower() == "online"
    ]
    pub_lg = _is_truthy(s.get("public_lg_enabled"), True)
    lg_ev = [
        f"Birdseye / Alice-LG API URL: {'configured' if has_birdseye else 'not configured'}.",
        f"Online MikroTik BGP switches available for LG polling: {len(mikrotik_online)}.",
        f"Public Route Server Looking Glass (`/lg`): {'enabled' if pub_lg else 'members-only'}.",
    ]
    if has_birdseye and has_rs1:
        lg_status, lg_ratio = "pass", 1.0
        lg_sum = "Live Birdseye / Route Server Looking Glass active"
    elif mikrotik_online and has_rs1:
        lg_status, lg_ratio = "pass", 0.9
        lg_sum = f"Live MikroTik BGP Looking Glass active ({len(mikrotik_online)} online)"
    elif has_birdseye or mikrotik_online or has_rs1:
        lg_status, lg_ratio = "partial", 0.5
        lg_sum = "Looking Glass partially configured (connect Birdseye or RS)"
    else:
        lg_status, lg_ratio = "missing", 0.0
        lg_sum = "No live Looking Glass data source configured"

    checks.append(_mk_check(
        check_id="looking_glass",
        category="routing",
        title="Live Route Server Looking Glass",
        status=lg_status,
        weight=4,
        ratio=lg_ratio,
        summary=lg_sum,
        evidence=lg_ev,
        live_verified=False,
        fix_path="/admin/settings",
        fix_label="Configure Birdseye / LG",
        summary_md=(
            "A **public BGP Looking Glass** (MANDATORY for MANRS IXP Action 5) allows members and external NOCs "
            "to inspect accepted/filtered prefixes, RPKI rejection reasons, and BGP communities in real time."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Connecting Birdseye / Alice-LG to OpenIX

1. **Deploy Birdseye on Your BIRD 2 Route Server**
   - Install **Birdseye** (INEX PHP micro-API) on RS1/RS2 pointing at `/run/bird/bird.ctl`.
   - Restrict access to your OpenIX backend IP via firewall / internal management VLAN.
   - Test locally:
     ```bash
     curl -s http://rs1-mgmt.internal/api/status | jq .
     ```

2. **Connect to OpenIX**
   - Go to **Admin -> Settings -> Network & Route Servers**.
   - Paste your Birdseye base URL into **Birdseye Looking Glass API URL** (e.g. `https://rs1-lg.internal/api`).
   - Verify live BGP sessions & route tables at `{website_base}/lg`.

3. **Alternative: MikroTik RouterOS BGP Polling**
   - If operating MikroTik CCR route servers/switches, add them under **Admin -> Switches** with `mikrotik_ssh` or `mikrotik_rest` polling.""",
        is_admin=is_admin,
    ))

    # =========================================================================
    # CATEGORY 3: ECOSYSTEM GROWTH & PHYSICAL INFRASTRUCTURE (17 pts)
    # =========================================================================

    # 11. Connected Member Ecosystem Size (weight 8)
    if active_count >= 25:
        mem_status, mem_ratio = "pass", 1.0
        mem_tier = "Mature multi-network ecosystem (>=25 ASNs)"
    elif active_count >= 10:
        mem_status, mem_ratio = "partial", 0.75
        mem_tier = "Growing exchange (10-24 ASNs; target 25+ for full score)"
    elif active_count >= 3:
        mem_status, mem_ratio = "partial", 0.45
        mem_tier = "Early production fabric (3-9 ASNs; target 25+)"
    elif active_count >= 1:
        mem_status, mem_ratio = "partial", 0.20
        mem_tier = "Bootstrap stage (1-2 ASNs)"
    else:
        mem_status, mem_ratio = "missing", 0.0
        mem_tier = "No active connected ASNs yet"

    mem_ev = [
        f"Active connected members: {active_count} ASN(s) ({len(members)} total records).",
        f"Route Server participation: {len(rs_clients)}/{active_count} ({rs_client_pct}%).",
        f"Aggregate allocated member port capacity: {total_cap_gbps} Gbps.",
        f"Maturity tier: {mem_tier}.",
    ]
    mem_sum = (
        f"{active_count} active ASNs · {rs_client_pct}% RS · {total_cap_gbps} Gbps"
        if active_count > 0
        else "0 active members connected"
    )

    checks.append(_mk_check(
        check_id="members_ecosystem",
        category="infrastructure",
        title="Connected Member Ecosystem Size",
        status=mem_status,
        weight=8,
        ratio=mem_ratio,
        summary=mem_sum,
        evidence=mem_ev,
        live_verified=False,
        fix_path="/admin/members",
        fix_label="Manage Connected Members",
        summary_md=(
            "An IXP's value grows quadratically with connected Autonomous Systems (Metcalfe's Law). "
            "This metric transparently benchmarks your active ASN count, Route Server adoption, and total port capacity "
            "(`>=25 ASNs`: 100%, `10-24`: 75%, `3-9`: 45%, `1-2`: 20%, `0`: 0%)."
        ),
        admin_guide_md="""### A-Z Setup Guide: Growing & Onboarding Your IXP Member Ecosystem

1. **Seed High-Value Anchor Networks First**
   - Target local residential ISPs, enterprise hosting/cloud providers, DNS root/TLD anycast mirrors (`k-root`, `l-root`, `PCH`), and major CDNs (Cloudflare, Akamai, Fastly, Google GGC, Meta).
   - Offer 6-12 months promotional 10G/100G trial ports for founding anchor peers.

2. **Streamline Onboarding with OpenIX**
   - Enable **PeeringDB OAuth2** + **Automated Interconnection Agreements** (`/admin/contracts`) so new networks self-register and sign PDF agreements in minutes.
   - Use **Admin -> Members -> Import from PeeringDB** to populate ASN, IRR AS-SET, peering policy, and NOC email with zero typos.

3. **Keep Your Directory Public & Discoverable**
   - Publish `/ixf-members.json` to PeeringDB and Euro-IX so global peering coordinators immediately see your connected ASNs.""",
        is_admin=is_admin,
    ))

    # 12. Physical Fabric Switches & Live Telemetry (weight 5)
    total_sw = len(switches)
    online_sw = [sw for sw in switches if str(sw.get("status") or "").lower() == "online"]
    assigned_ports = sum(1 for m in active_members if int(m.get("switch_id") or 0) > 0 and bool((m.get("port_name") or "").strip()))
    latest_ts = snap["latest_sample_ts"]
    samples_24h = snap["sample_count_24h"]

    fresh_telemetry = False
    sample_age_min: Optional[int] = None
    if latest_ts:
        try:
            dt = datetime.datetime.fromisoformat(latest_ts.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=datetime.timezone.utc)
            age_sec = (datetime.datetime.now(datetime.timezone.utc) - dt).total_seconds()
            sample_age_min = max(0, int(age_sec // 60))
            fresh_telemetry = age_sec <= 3600  # fresh within last 60 minutes
        except Exception:
            pass

    sw_ev = [
        f"Fabric switches: {len(online_sw)}/{total_sw} online.",
        f"Telemetry samples in last 24h: {samples_24h}" + (f" (latest {sample_age_min}m ago)." if sample_age_min is not None else " (no samples yet)."),
        f"Active members mapped to switch ports: {assigned_ports}/{active_count}.",
    ]
    if total_sw == 0:
        sw_status, sw_ratio = "missing", 0.0
        sw_sum = "No physical fabric switches connected"
    elif len(online_sw) > 0 and fresh_telemetry and (active_count == 0 or assigned_ports > 0):
        sw_status, sw_ratio = "pass", 1.0
        sw_sum = f"{len(online_sw)}/{total_sw} switches online · live telemetry ({sample_age_min}m ago)"
    elif len(online_sw) > 0 or samples_24h > 0:
        sw_status, sw_ratio = "partial", 0.6
        sw_sum = f"{len(online_sw)}/{total_sw} switches online · telemetry/port mapping incomplete"
    else:
        sw_status, sw_ratio = "partial", 0.25
        sw_sum = f"{total_sw} switch(es) registered but offline / no telemetry"

    checks.append(_mk_check(
        check_id="switch_telemetry",
        category="infrastructure",
        title="Physical Fabric Switches & Live Telemetry",
        status=sw_status,
        weight=5,
        ratio=sw_ratio,
        summary=sw_sum,
        evidence=sw_ev,
        live_verified=False,
        fix_path="/admin/switches",
        fix_label="Configure Fabric Switches",
        summary_md=(
            "Real-time **SNMP v2c / MikroTik SSH-REST switch polling** powers live Gbps/pps/error graphs, "
            "optical DOM diagnostics, MAC-vendor fingerprinting, and automated port-saturation alerts."
        ),
        admin_guide_md="""### A-Z Setup Guide: Connecting Switching Fabric & Layer-2 Hardening

1. **Harden Every Peering Port on the Physical Switch**
   - Disable STP/RSTP/MSTP (`bpdu-filter` / `bpdu-guard`), CDP, LLDP, MNDP, VTP, and Proxy-ARP on customer-facing ports.
   - Enforce strict **MAC Address Limit** (1 MAC per member port, or 2 during router swap) + Storm Control (broadcast/multicast <= 1%).
   - Allow only EtherTypes: `0x0800` (IPv4), `0x0806` (ARP), and `0x86DD` (IPv6).

2. **Enable Read-Only Telemetry (MikroTik or SNMP v2c)**
   - **MikroTik RouterOS:** Create a read-only API/SSH user (`openix-ro`) restricted to the management IP.
   - **Arista / Cisco / Juniper / Extreme / Huawei:** Enable SNMPv2c read-only community on the out-of-band management VRF.

3. **Register & Map Member Ports in OpenIX**
   - Add switches under **Admin -> Switches** and verify `online` status.
   - Map each member's `switch_id` and exact `port_name` (e.g. `sfp-sfpplus1` or `Ethernet1/1`) under **Admin -> Members**.""",
        is_admin=is_admin,
    ))

    # 13. Colocation PoPs & Patch Panel / LOA Inventory (weight 4)
    fac_count = len(facilities)
    pp_count = len(patch_panels)
    fac_ev = [
        f"Registered colocation PoPs/facilities: {fac_count} ({'multi-PoP redundancy' if fac_count >= 2 else 'single PoP' if fac_count == 1 else 'none'}).",
        f"Patch panel cross-connect records (LOA-ready): {pp_count}.",
    ]
    if fac_count >= 2 and pp_count >= 1:
        fp_status, fp_ratio = "pass", 1.0
        fp_sum = f"Multi-PoP ({fac_count} facilities) & {pp_count} patch panels ready"
    elif fac_count >= 1 and pp_count >= 1:
        fp_status, fp_ratio = "pass", 0.85
        fp_sum = f"{fac_count} facility & {pp_count} patch panels ready (add 2nd PoP for multi-PoP)"
    elif fac_count >= 1 or pp_count >= 1:
        fp_status, fp_ratio = "partial", 0.5
        fp_sum = f"{fac_count} facility, {pp_count} patch panels (complete both for instant LOAs)"
    else:
        fp_status, fp_ratio = "missing", 0.0
        fp_sum = "No colocation facilities or patch panels registered"

    checks.append(_mk_check(
        check_id="facilities_pops",
        category="infrastructure",
        title="Colocation PoPs & Patch Panel / LOA Inventory",
        status=fp_status,
        weight=4,
        ratio=fp_ratio,
        summary=fp_sum,
        evidence=fac_ev,
        live_verified=False,
        fix_path="/admin/facilities",
        fix_label="Manage Facilities & Patch Panels",
        summary_md=(
            "Accurate **Colocation Facility (PoP)** records and **Patch Panel demarcations** allow your NOC "
            "to generate official **Letter of Authorization (LOA) PDFs** in one click and demonstrate multi-site resilience."
        ),
        admin_guide_md="""### A-Z Setup Guide: Multi-PoP Facilities & Instant LOA Patch Panels

1. **Register All Colocation Facilities (`Admin -> Facilities`)**
   - Add each data center with its official **PeeringDB Facility ID** (`peeringdb_fac_id`), physical street address, city, ISO country code, rack count, and DC remote-hands NOC contact.
   - Deploying switches across **2+ geographically diverse Tier-3 data centers** linked via redundant dark fiber/EVPN waves unlocks full multi-PoP score.

2. **Document Demarcation Patch Panels (`Admin -> Patch Panels`)**
   - Record Facility, Cabinet/Rack, Panel Name (e.g. `MMR-PP-01`), Port Label (`Port 1-2`), Fiber Type (`SMF-LC/UPC` Single-Mode OS2), and mapped switch port.
   - Once linked to a member, OpenIX generates signed **LOA PDFs** directly from the Patch Panel view.""",
        is_admin=is_admin,
    ))

    # =========================================================================
    # CATEGORY 4: SECURITY, MAIL DNS & GOVERNANCE (11 pts)
    # =========================================================================

    # 14. NOC/Abuse Contacts, SMTP & DNS SPF/DMARC (weight 4)
    noc_email = str(s.get("noc_email") or "").strip()
    abuse_email = str(s.get("abuse_email") or "").strip()
    mail_provider = str(s.get("mail_provider") or "none").strip().lower()
    noc_ok = _is_real_email(noc_email)
    abuse_ok = _is_real_email(abuse_email)
    smtp_ok = mail_provider not in ("", "none")

    dns_ext = ext.get("dns_mail") or {}
    dns_live = bool(dns_ext.get("attempted"))
    spf_ok = bool(dns_ext.get("spf_found"))
    dmarc_ok = bool(dns_ext.get("dmarc_found"))
    mail_dom = dns_ext.get("domain") or _select_mail_domain(s)

    mail_ev = [
        f"NOC email: {noc_email or 'unset'} ({'valid' if noc_ok else 'missing/placeholder'}).",
        f"Abuse email: {abuse_email or 'unset'} ({'valid' if abuse_ok else 'missing/placeholder'}).",
        f"Outbound mail provider: {mail_provider} ({'configured' if smtp_ok else 'disabled'}).",
    ]
    if dns_live:
        mail_ev.append(f"Live DNS SPF ({mail_dom}): {'FOUND — ' + dns_ext.get('spf_record', '') if spf_ok else 'MISSING (no v=spf1 TXT record)'}.")
        mail_ev.append(
            f"Live DNS DMARC (_dmarc.{mail_dom}): "
            + (f"FOUND (p={dns_ext.get('dmarc_policy') or 'set'})" if dmarc_ok else "MISSING (no v=DMARC1 TXT record)")
            + "."
        )
    elif mail_dom:
        mail_ev.append(f"Mail domain detected ({mail_dom}) — run Live External Audit to verify DNS SPF & DMARC TXT records.")

    mail_pts = (0.25 if noc_ok else 0.0) + (0.2 if abuse_ok else 0.0) + (0.25 if smtp_ok else 0.0)
    if dns_live:
        mail_pts += (0.15 if spf_ok else 0.0) + (0.15 if dmarc_ok else 0.0)
    else:
        # Without live probe, give partial credit if all 3 local settings are complete (max 0.85 until DNS verified)
        if noc_ok and abuse_ok and smtp_ok:
            mail_pts = 0.85

    if mail_pts >= 0.85:
        ml_status = "pass"
        ml_sum = (
            f"NOC/Abuse + SMTP + DNS SPF/DMARC verified ({mail_dom})"
            if dns_live
            else f"NOC/Abuse & {mail_provider} configured (run Live Audit for DNS)"
        )
    elif mail_pts >= 0.4:
        ml_status = "partial"
        missing_bits = []
        if not noc_ok:
            missing_bits.append("NOC email")
        if not abuse_ok:
            missing_bits.append("Abuse email")
        if not smtp_ok:
            missing_bits.append("SMTP")
        if dns_live and not spf_ok:
            missing_bits.append("SPF")
        if dns_live and not dmarc_ok:
            missing_bits.append("DMARC")
        ml_sum = f"Missing: {', '.join(missing_bits) or 'DNS verification'}"
    else:
        ml_status = "missing"
        ml_sum = "NOC/Abuse contacts & outbound SMTP not configured"

    checks.append(_mk_check(
        check_id="noc_mail_dns",
        category="operations",
        title="NOC/Abuse Contacts, SMTP & DNS SPF/DMARC",
        status=ml_status,
        weight=4,
        ratio=mail_pts,
        summary=ml_sum,
        evidence=mail_ev,
        live_verified=dns_live,
        fix_path="/admin/settings",
        fix_label="Configure NOC & Mail/SMTP",
        summary_md=(
            "Reliable **24/7 NOC & Abuse addresses** backed by authenticated SMTP with **SPF, DKIM, and DMARC** "
            "guarantee that incident notifications, password resets, peering requests, and maintenance notices never land in spam."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Carrier-Grade NOC Mail, SPF, DKIM & DMARC

1. **Create Dedicated Role Mailboxes**
   - `noc@{mail_dom or 'your-ixp.example'}` (routed to 24/7 on-call / ticketing)
   - `abuse@{mail_dom or 'your-ixp.example'}` (required by RFC 2142, RIR WHOIS, and MANRS)
   - `peering@{mail_dom or 'your-ixp.example'}` (optional for new member inquiries)

2. **Publish DNS SPF & DMARC TXT Records**
   ```dns
   {mail_dom or 'your-ixp.example'}.       300 IN TXT "v=spf1 ip4:<YOUR_MAIL_IP> include:_spf.your-provider.net -all"
   _dmarc.{mail_dom or 'your-ixp.example'}. 300 IN TXT "v=DMARC1; p=quarantine; rua=mailto:dmarc@{mail_dom or 'your-ixp.example'}; pct=100; adkim=s; aspf=s"
   ```
   - Also publish your provider's **DKIM** `TXT`/`CNAME` selector (`selector1._domainkey.{mail_dom or 'your-ixp.example'}`).

3. **Configure & Test SMTP in OpenIX**
   - Open **Admin -> Settings -> Mail / SMTP**, select your provider (SMTP / Amazon SES / Google SMTP / MailTransit), save, and click **Send Test Email**.""",
        is_admin=is_admin,
    ))

    # 15. Public Website & Valid HTTPS/TLS (weight 2)
    is_https = website.lower().startswith("https://")
    https_ext = ext.get("https") or {}
    https_live = bool(https_ext.get("attempted"))
    https_ev = [
        f"Configured website URL: {website or 'not set'}.",
    ]
    if https_live:
        if https_ext.get("ok"):
            https_ev.append(f"Live HTTPS/TLS verification passed (HTTP {https_ext.get('http_status')}, valid certificate chain).")
        else:
            https_ev.append(f"Live HTTPS/TLS verification failed: {https_ext.get('error') or 'unreachable'}.")

    if is_https and (not https_live or https_ext.get("ok")):
        ht_status, ht_ratio = "pass", 1.0
        ht_sum = f"HTTPS active & verified ({_extract_url_host(website)})" if https_live else f"HTTPS URL configured ({_extract_url_host(website)})"
    elif is_https and https_live:
        ht_status, ht_ratio = "partial", 0.4
        ht_sum = f"HTTPS URL set, live TLS check failed ({https_ext.get('error') or 'error'})"
    elif website.lower().startswith("http://"):
        ht_status, ht_ratio = "partial", 0.3
        ht_sum = "Website uses plaintext HTTP — upgrade to HTTPS/TLS"
    else:
        ht_status, ht_ratio = "missing", 0.0
        ht_sum = "Public HTTPS website URL not configured"

    checks.append(_mk_check(
        check_id="https_tls",
        category="operations",
        title="Public Website & Valid HTTPS/TLS",
        status=ht_status,
        weight=2,
        ratio=ht_ratio,
        summary=ht_sum,
        evidence=https_ev,
        live_verified=https_live,
        fix_path="/admin/settings",
        fix_label="Update Website URL",
        summary_md=(
            "A valid **TLS 1.2/1.3 HTTPS certificate** protects operator logins, PeeringDB OAuth2 callbacks, "
            "API keys, and guarantees PeeringDB/Euro-IX can trust your `/ixf-members.json` feed."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Production HTTPS/TLS Reverse Proxy (Nginx + Certbot)

1. **Issue Automated Let's Encrypt TLS Certificate**
   ```bash
   apt install nginx certbot python3-certbot-nginx
   certbot --nginx -d {_extract_url_host(website) or 'portal.your-ixp.example'} --redirect --hsts --staple-ocsp
   ```

2. **Enforce Modern TLS + WebSocket Proxy Headers**
   ```nginx
   ssl_protocols TLSv1.2 TLSv1.3;
   add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
   location / {{
       proxy_pass http://127.0.0.1:8000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
   }}
   ```

3. **Save Canonical HTTPS URL**
   - Set **Website URL** to `https://...` in **Admin -> Settings -> Exchange Identity**.""",
        is_admin=is_admin,
    ))

    # 16. Portal Security Hardening (weight 2)
    flood_on = _is_truthy(s.get("flood_protection_enabled"), True)
    captcha_on = _is_truthy(s.get("login_captcha_enabled"), False)
    raw_admin_path = str(s.get("admin_login_path") or "/admin-login").strip()
    custom_admin_path = bool(raw_admin_path and raw_admin_path != "/admin-login")
    req_2fa = _is_truthy(s.get("require_2fa"), False)

    sec_hits = sum([flood_on, captcha_on, custom_admin_path, req_2fa])
    sec_ev = [
        f"API flood & rate-limit protection: {'enabled' if flood_on else 'disabled'}.",
        f"Login CAPTCHA challenge: {'enabled' if captcha_on else 'disabled'}.",
        f"Admin login path obfuscation: {'custom path configured' if custom_admin_path else 'using default path'}.",
        f"Mandatory TOTP 2FA policy: {'enforced' if req_2fa else 'optional'}.",
    ]
    sec_ratio = sec_hits / 4.0
    if sec_hits == 4:
        sc_status = "pass"
        sc_sum = "All 4 portal security hardening controls active"
    elif sec_hits >= 2:
        sc_status = "partial"
        sc_sum = f"{sec_hits}/4 portal security controls enabled"
    else:
        sc_status = "missing"
        sc_sum = f"Only {sec_hits}/4 portal security controls enabled"

    checks.append(_mk_check(
        check_id="security_hardening",
        category="operations",
        title="Portal Security Hardening",
        status=sc_status,
        weight=2,
        ratio=sec_ratio,
        summary=sc_sum,
        evidence=sec_ev,
        live_verified=False,
        fix_path="/admin/settings",
        fix_label="Harden Security Settings",
        summary_md=(
            "IXP portals are high-value critical infrastructure targets. Enabling **rate-limit flood protection**, "
            "**login CAPTCHA**, a **custom admin login URL**, and **mandatory TOTP 2FA** eliminates automated credential stuffing."
        ),
        admin_guide_md="""### A-Z Setup Guide: Hardening Your OpenIX Control Plane

1. **Enable All 4 Portal Defenses (`Admin -> Settings -> Security & 2FA`)**
   - Turn ON **Flood / Rate-Limit Protection** (recommended: `120 req/min`).
   - Turn ON **Login CAPTCHA Protection**.
   - Change **Admin Login Path** from `/admin-login` to a private path (e.g. `/noc-gate-9421`).
   - Turn ON **Require 2FA (TOTP)** so every admin and member operator uses an authenticator app.

2. **Host-Level Hardening**
   - Set a strong random `OPENIX_JWT_SECRET` (64+ hex chars) in your systemd environment file.
   - Restrict SSH and switch management VLANs via firewall/VPN bastion.""",
        is_admin=is_admin,
    ))

    # 17. Legal Governance & Interconnection Agreements (weight 2)
    legal_fields = ("ixp_legal_name", "ixp_tax_id", "ixp_registered_address", "ixp_signatory_name")
    filled_legal = [k for k in legal_fields if bool((s.get(k) or "").strip())]
    has_contract_body = bool((s.get("contract_body") or "").strip())
    policy_keys = ("policy_peering", "policy_service", "policy_membership", "policy_deletion")
    custom_policies = [k for k in policy_keys if bool((s.get(k) or "").strip())]

    gov_ev = [
        f"Exchange legal entity fields configured: {len(filled_legal)}/4 (legal name, tax ID, address, signatory).",
        f"Interconnection Agreement template: {'customized' if has_contract_body else 'built-in Euro-IX/STIX default active'}.",
        f"Published policy suite (`/legal/*`): 5 standard policies active ({len(custom_policies)}/4 customized).",
        f"Approved signed member agreements on file: {snap['approved_contracts']}.",
    ]
    if len(filled_legal) == 4:
        gv_status, gv_ratio = "pass", 1.0
        gv_sum = f"Legal entity & interconnection agreements ready ({snap['approved_contracts']} approved)"
    elif len(filled_legal) >= 2 or custom_policies or has_contract_body:
        gv_status, gv_ratio = "partial", 0.6
        gv_sum = f"Legal entity {len(filled_legal)}/4 complete (fill all 4 for PDF agreements)"
    else:
        gv_status, gv_ratio = "missing", 0.2
        gv_sum = "Exchange legal entity details not yet configured"

    checks.append(_mk_check(
        check_id="governance_legal",
        category="operations",
        title="Legal Governance & Interconnection Agreements",
        status=gv_status,
        weight=2,
        ratio=gv_ratio,
        summary=gv_sum,
        evidence=gov_ev,
        live_verified=False,
        fix_path="/admin/contracts",
        fix_label="Configure Legal & Contracts",
        summary_md=(
            "Clear **Peering, Service/MANRS, Membership, and GDPR policies** paired with an enforceable "
            "**Interconnection Agreement PDF** protect your exchange from liability and establish neutral L2/BGP rules."
        ),
        admin_guide_md="""### A-Z Setup Guide: Legal Governance & Member Agreements

1. **Complete Exchange Legal Identity (`Admin -> Contracts`)**
   - Fill in **Legal Entity Name**, **Tax / Registration ID**, **Registered Address**, **Authorized Signatory Name & Title**, and **Governing Jurisdiction**.
   - Review the built-in 13-clause Euro-IX / STIX Interconnection Agreement template (includes RPKI/IRR mandatory filtering, BCP 38/84, L2 isolation, and GDPR clauses) and customize if required by local counsel.

2. **Review Published Policy Suite (`Admin -> Settings -> Policies`)**
   - Customize your Peering, Service/MANRS, Membership, User, and GDPR Deletion policies served publicly at `/legal/peering`, `/legal/service`, `/legal/membership`, and `/legal/deletion`.""",
        is_admin=is_admin,
    ))

    # 18. Public Transparency, Statistics & Agentic SEO (weight 1)
    pub_stats = _is_truthy(s.get("public_stats_enabled"), True)
    pub_matrix = _is_truthy(s.get("public_matrix_enabled"), True)
    has_seo_meta = bool((s.get("site_title") or "").strip() or (s.get("meta_description") or "").strip())
    tr_hits = sum([pub_stats, pub_lg, pub_matrix, has_seo_meta])
    tr_ev = [
        f"Public aggregate traffic statistics (`/statistics`): {'public' if pub_stats else 'restricted'}.",
        f"Public Route Server Looking Glass (`/lg`): {'public' if pub_lg else 'restricted'}.",
        f"Public Peering Matrix (`/peering-matrix`): {'public' if pub_matrix else 'restricted'}.",
        f"Machine-readable feeds active: `/ixf-members.json`, `/llms.txt`, `/sitemap.xml`.",
        f"Custom SEO title/description metadata: {'configured' if has_seo_meta else 'using exchange defaults'}.",
    ]
    if tr_hits >= 3 and pub_stats and pub_lg:
        tr_status, tr_ratio = "pass", 1.0
        tr_sum = "Public stats, LG, IX-F & llms.txt transparency active"
    elif tr_hits >= 2:
        tr_status, tr_ratio = "partial", 0.6
        tr_sum = "Partial public transparency (check stats/LG/SEO settings)"
    else:
        tr_status, tr_ratio = "missing", 0.2
        tr_sum = "Public telemetry & discovery features restricted"

    checks.append(_mk_check(
        check_id="public_transparency",
        category="operations",
        title="Public Transparency, Statistics & Agentic SEO",
        status=tr_status,
        weight=1,
        ratio=tr_ratio,
        summary=tr_sum,
        evidence=tr_ev,
        live_verified=False,
        fix_path="/admin/settings",
        fix_label="Configure Public SEO & Feeds",
        summary_md=(
            "Open, transparent IXPs publish **aggregate traffic graphs**, **Looking Glass**, **Peering Matrix**, "
            "`/ixf-members.json`, and `/llms.txt` so peering coordinators and automated discovery tools can evaluate the exchange effortlessly."
        ),
        admin_guide_md=f"""### A-Z Setup Guide: Public Transparency & Search/AI Discovery

1. **Verify Public Operator Endpoints**
   - Aggregate Graphs: `{website_base}/statistics`
   - Looking Glass: `{website_base}/lg`
   - Peering Matrix: `{website_base}/peering-matrix`
   - IX-F Feed: `{website_base}/ixf-members.json`
   - Agentic Discovery: `{website_base}/llms.txt` and `{website_base}/sitemap.xml`

2. **Set SEO Metadata (`Admin -> Settings -> Branding & SEO`)**
   - Add a clear **Site Title**, **Meta Description** (mentioning your city, country, PoP facilities, and ASN), and **OpenGraph Image**.""",
        is_admin=is_admin,
    ))

    # =========================================================================
    # AGGREGATE SCORE, GRADE & CATEGORY SUB-SCORES
    # =========================================================================
    total_weight = sum(c["weight"] for c in checks)
    earned_points = round(sum(c["score"] for c in checks), 1)
    overall_score = int(round((earned_points / total_weight) * 100)) if total_weight > 0 else 0
    overall_score = max(0, min(100, overall_score))
    grade, grade_label = _grade_for_score(overall_score)

    passed_cnt = sum(1 for c in checks if c["status"] == "pass")
    partial_cnt = sum(1 for c in checks if c["status"] == "partial")
    missing_cnt = sum(1 for c in checks if c["status"] == "missing")

    categories_out: list[dict[str, Any]] = []
    for meta in CATEGORY_META:
        cid = meta["id"]
        c_items = [c for c in checks if c["category"] == cid]
        c_weight = sum(c["weight"] for c in c_items)
        c_score = round(sum(c["score"] for c in c_items), 1)
        c_pct = int(round((c_score / c_weight) * 100)) if c_weight > 0 else 0
        categories_out.append({
            "id": cid,
            "title": meta["title"],
            "short_title": meta["short_title"],
            "description": meta["description"],
            "weight": c_weight,
            "score": c_score,
            "percent": max(0, min(100, c_pct)),
            "passed": sum(1 for c in c_items if c["status"] == "pass"),
            "partial": sum(1 for c in c_items if c["status"] == "partial"),
            "missing": sum(1 for c in c_items if c["status"] == "missing"),
            "total": len(c_items),
        })

    return {
        "version": ENGINE_VERSION,
        "ixp_name": ixp_name,
        "ixp_shortname": ixp_short,
        "ixp_asn": ixp_asn,
        "score": overall_score,
        "grade": grade,
        "grade_label": grade_label,
        "total_weight": total_weight,
        "earned_points": earned_points,
        "passed": passed_cnt,
        "partial": partial_cnt,
        "missing": missing_cnt,
        "total_checks": len(checks),
        "members_count": active_count,
        "rs_clients_count": len(rs_clients),
        "total_capacity_gbps": total_cap_gbps,
        "live_mode": bool(live_checked_at),
        "live_checked_at": live_checked_at,
        "generated_at": _utc_now_iso(),
        "is_admin": is_admin,
        "as112_config": {
            "as112_enabled": as112_enabled,
            "as112_ipv4": as112_ipv4,
            "as112_ipv6": as112_ipv6,
            "detected_as112_member": bool(as112_member),
        },
        "categories": categories_out,
        "checks": checks,
    }


def _get_cached_external(fingerprint: str) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    entry = _LIVE_CACHE.get("latest")
    if not entry:
        return None, None
    age = time.monotonic() - float(entry.get("ts") or 0)
    if age > LIVE_CACHE_TTL_SECONDS:
        return None, None
    if entry.get("fingerprint") != fingerprint:
        return None, None
    return entry.get("external"), entry.get("checked_at")


def _store_cached_external(fingerprint: str, external: dict[str, Any]) -> str:
    checked_at = _utc_now_iso()
    _LIVE_CACHE["latest"] = {
        "ts": time.monotonic(),
        "checked_at": checked_at,
        "fingerprint": fingerprint,
        "external": external,
    }
    return checked_at


def build_health_check_router(
    optional_user: Callable[..., Any],
    require_admin: Callable[..., Any],
) -> APIRouter:
    router = APIRouter(prefix="/api/v1", tags=["ixp-health-check"])

    @router.get("/health-check")
    async def get_health_check(
        live: bool = Query(default=False, description="Run or reuse 10-minute cached live external HTTP/DNS checks"),
        user: Optional[dict[str, Any]] = Depends(optional_user),
    ):
        is_admin = bool(user and str(user.get("role") or "").lower() in ("admin", "superadmin", "staff"))
        snap = _collect_db_snapshot()
        fp = _external_fingerprint(snap["settings"])

        ext, checked_at = _get_cached_external(fp)
        if live and ext is None:
            ext = await _run_external_probes(snap["settings"])
            checked_at = _store_cached_external(fp, ext)

        return _evaluate_checks(snap, ext, is_admin=is_admin, live_checked_at=checked_at)

    @router.post("/admin/health-check/run")
    async def run_live_health_check(
        request: Request,
        admin: dict[str, Any] = Depends(require_admin),
    ):
        snap = _collect_db_snapshot()
        fp = _external_fingerprint(snap["settings"])
        ext = await _run_external_probes(snap["settings"])
        checked_at = _store_cached_external(fp, ext)
        result = _evaluate_checks(snap, ext, is_admin=True, live_checked_at=checked_at)

        conn = get_conn()
        try:
            record_audit(
                conn,
                actor_email=str(admin.get("email") or "admin"),
                actor_role=str(admin.get("role") or "admin"),
                action="health_check.live_audit",
                target_type="ixp_health_check",
                target_id=result["grade"],
                summary=f"Live IXP Readiness Audit completed: Grade {result['grade']} ({result['score']}/100, {result['passed']} pass, {result['partial']} partial, {result['missing']} missing)",
                ip_address=_req_ip(request),
            )
        finally:
            conn.close()

        return result

    @router.put("/admin/health-check/as112")
    async def update_as112_config(
        payload: As112UpdateIn,
        request: Request,
        admin: dict[str, Any] = Depends(require_admin),
    ):
        v4 = (payload.as112_ipv4 or "").strip()
        v6 = (payload.as112_ipv6 or "").strip()
        if v4 and not _is_valid_ip(v4, 4):
            raise HTTPException(status_code=422, detail="Invalid IPv4 address for AS112 service.")
        if v6 and not _is_valid_ip(v6, 6):
            raise HTTPException(status_code=422, detail="Invalid IPv6 address for AS112 service.")

        conn = get_conn()
        try:
            set_setting(conn, "as112_enabled", bool(payload.as112_enabled))
            set_setting(conn, "as112_ipv4", v4)
            set_setting(conn, "as112_ipv6", v6)
            conn.commit()
            record_audit(
                conn,
                actor_email=str(admin.get("email") or "admin"),
                actor_role=str(admin.get("role") or "admin"),
                action="health_check.as112_update",
                target_type="settings",
                target_id="as112",
                summary=f"AS112 updated: enabled={payload.as112_enabled}, ipv4={v4 or 'none'}, ipv6={v6 or 'none'}",
                ip_address=_req_ip(request),
            )
        finally:
            conn.close()

        invalidate_health_check_cache()
        snap = _collect_db_snapshot()
        audit = _evaluate_checks(snap, ext=None, is_admin=True, live_checked_at=None)
        return {
            "ok": True,
            "as112": audit["as112_config"],
            "audit": audit,
        }

    return router
