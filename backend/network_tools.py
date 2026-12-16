#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fast, Parallel, Cached Network & Peering Tools Suite (BGP LG, RPKI ROA, RDAP/WHOIS, DNS/rDNS, CIDR Calc)."""
import asyncio
import ipaddress
import re
import socket
import time
from typing import Any

import httpx

_CACHE: dict[str, tuple[float, Any]] = {}
CACHE_TTL = 60.0

_HOSTNAME_RE = re.compile(
    r"^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.?$"
)


def _cache_get(key: str):
    item = _CACHE.get(key)
    if item and item[0] > time.time():
        return item[1]
    return None


def _cache_set(key: str, val: Any, ttl: float = CACHE_TTL):
    if len(_CACHE) > 400:
        _CACHE.clear()
    _CACHE[key] = (time.time() + ttl, val)


async def rpki_validate(prefix: str, asn: int) -> dict[str, Any]:
    raw_pfx = (prefix or "").strip()
    if not raw_pfx:
        raise ValueError("Prefix is required (e.g. 192.0.2.0/24 or 2001:db8::/32).")
    try:
        net = ipaddress.ip_network(raw_pfx, strict=False)
    except ValueError as exc:
        raise ValueError(f"Invalid CIDR prefix '{raw_pfx}': {exc}") from exc

    norm_pfx = str(net)
    ck = f"rpki:{norm_pfx}:{asn}"
    hit = _cache_get(ck)
    if hit:
        return hit

    try:
        async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": "OpenIX/2.0"}) as client:
            r = await client.get(
                "https://stat.ripe.net/data/rpki-validation/data.json",
                params={"resource": str(asn), "prefix": norm_pfx},
            )
            if r.status_code != 200:
                return {
                    "prefix": norm_pfx,
                    "asn": asn,
                    "status": "unknown",
                    "validating_roas": [],
                    "error": f"RIPEstat returned HTTP {r.status_code}",
                }
            data = r.json().get("data", {}) or {}
            status = data.get("status")
            if not status:
                return {
                    "prefix": norm_pfx,
                    "asn": asn,
                    "status": "unknown",
                    "validating_roas": [],
                    "error": "RIPEstat returned empty RPKI status.",
                }
            out = {
                "prefix": norm_pfx,
                "asn": asn,
                "status": status,
                "validating_roas": data.get("validating_roas", []),
            }
            _cache_set(ck, out, 120.0)
            return out
    except Exception as exc:
        return {
            "prefix": norm_pfx,
            "asn": asn,
            "status": "unknown",
            "validating_roas": [],
            "error": f"RPKI upstream error: {str(exc)[:180]}",
        }


async def rdap_lookup(query: str) -> dict[str, Any]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Query must be a valid IP address, CIDR, or ASN (e.g. AS13335 or 1.1.1.1).")

    is_asn = False
    asn_num = ""
    ip_str = ""

    m_asn = re.match(r"^(?:AS)?(\d+)$", q, re.I)
    if m_asn:
        num = int(m_asn.group(1))
        if num < 1 or num > 4294967295:
            raise ValueError("ASN must be between 1 and 4294967295.")
        is_asn = True
        asn_num = str(num)
    else:
        try:
            net = ipaddress.ip_network(q, strict=False)
            ip_str = str(net.network_address)
        except ValueError as exc:
            raise ValueError(f"Invalid IP, CIDR, or ASN query '{q}'.") from exc

    ck = f"rdap:{'as' + asn_num if is_asn else ip_str}"
    hit = _cache_get(ck)
    if hit:
        return hit

    if is_asn:
        urls = [
            f"https://rdap.org/autnum/{asn_num}",
            f"https://rdap.db.ripe.net/autnum/{asn_num}",
            f"https://rdap.arin.net/registry/autnum/{asn_num}",
        ]
    else:
        urls = [
            f"https://rdap.org/ip/{ip_str}",
            f"https://rdap.db.ripe.net/ip/{ip_str}",
            f"https://rdap.arin.net/registry/ip/{ip_str}",
        ]

    last_err = "RDAP lookup failed"
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers={"User-Agent": "OpenIX/2.0", "Accept": "application/rdap+json, application/json"}) as client:
            for url in urls:
                try:
                    r = await client.get(url)
                    if r.status_code == 200:
                        d = r.json()
                        out = {
                            "query": q,
                            "found": True,
                            "handle": d.get("handle", ""),
                            "name": d.get("name", ""),
                            "country": d.get("country", ""),
                            "start_address": d.get("startAddress", ""),
                            "end_address": d.get("endAddress", ""),
                            "type": d.get("type", ""),
                            "status": d.get("status", []),
                            "events": (d.get("events") or [])[:6],
                        }
                        _cache_set(ck, out, 180.0)
                        return out
                    last_err = f"RDAP returned HTTP {r.status_code}"
                except Exception as exc:
                    last_err = f"RDAP upstream error: {str(exc)[:160]}"
    except Exception as exc:
        last_err = f"RDAP client error: {str(exc)[:160]}"

    return {"query": q, "found": False, "error": last_err}


async def dns_rdns_lookup(target: str) -> dict[str, Any]:
    t = (target or "").strip()
    if not t:
        raise ValueError("Target hostname or IP address is required.")

    is_ip = False
    try:
        ipaddress.ip_address(t)
        is_ip = True
    except ValueError:
        if not _HOSTNAME_RE.match(t):
            raise ValueError("Invalid hostname or IP address format.")

    ck = f"dns:{t.lower()}"
    hit = _cache_get(ck)
    if hit:
        return hit

    res: dict[str, Any] = {"target": t, "a": [], "aaaa": [], "ptr": [], "mx": [], "txt": []}

    def _sync_dns():
        if is_ip:
            try:
                host, aliases, _ = socket.gethostbyaddr(t)
                res["ptr"] = [host] + list(aliases)
            except Exception:
                res["ptr"] = []
        else:
            try:
                infos = socket.getaddrinfo(t, None)
                for fam, _, _, _, sockaddr in infos:
                    if fam == socket.AF_INET and sockaddr[0] not in res["a"]:
                        res["a"].append(sockaddr[0])
                    elif fam == socket.AF_INET6 and sockaddr[0] not in res["aaaa"]:
                        res["aaaa"].append(sockaddr[0])
            except Exception:
                pass

    await asyncio.to_thread(_sync_dns)

    # Also query Cloudflare DoH for MX & TXT fast (safe params encoding — zero query injection)
    if not is_ip:
        try:
            async with httpx.AsyncClient(timeout=6.0, headers={"Accept": "application/dns-json"}) as client:
                mx_r, txt_r = await asyncio.gather(
                    client.get("https://cloudflare-dns.com/dns-query", params={"name": t, "type": "MX"}),
                    client.get("https://cloudflare-dns.com/dns-query", params={"name": t, "type": "TXT"}),
                    return_exceptions=True,
                )
                if not isinstance(mx_r, Exception) and mx_r.status_code == 200:
                    res["mx"] = [a.get("data", "") for a in (mx_r.json().get("Answer") or [])]
                if not isinstance(txt_r, Exception) and txt_r.status_code == 200:
                    res["txt"] = [a.get("data", "") for a in (txt_r.json().get("Answer") or [])]
        except Exception as exc:
            res["doh_error"] = str(exc)[:160]

    _cache_set(ck, res, 60.0)
    return res


def cidr_calculate(cidr: str) -> dict[str, Any]:
    net = ipaddress.ip_network(cidr.strip(), strict=False)
    is_v4 = net.version == 4
    hosts = net.num_addresses
    usable = max(0, hosts - 2) if is_v4 and net.prefixlen < 31 else hosts
    return {
        "input": cidr.strip(),
        "version": f"IPv{net.version}",
        "network": str(net.network_address),
        "cidr": str(net),
        "netmask": str(net.netmask),
        "broadcast": str(net.broadcast_address) if is_v4 else "N/A (IPv6)",
        "first_ip": str(net[1] if is_v4 and hosts > 2 else net[0]),
        "last_ip": str(net[-2] if is_v4 and hosts > 2 else net[-1]),
        "total_addresses": str(hosts),
        "usable_hosts": str(usable),
    }
