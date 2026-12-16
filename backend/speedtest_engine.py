#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Speed Test Engine & Distributed ASN Node Registry.

Features:
- Local Exchange high-throughput streaming endpoints (/ping, /download, /upload) up to 1000/1000 Mbps & 30s sustained tests
- Live geographic route tracing (/route-trace) with real traceroute + hop GeoIP coordinates
- Strict per-user Speed Test history isolation with live server-side pagination
- Server-side & MikroTik RouterOS live probe (ICMP RTT, TCP Handshake, RFC 3550 Jitter, P95/P99, Packet Loss, MikroTik /ping & /tool/bandwidth-test)
- Distributed Member ASN Speed Test Nodes with 1-line Bash auto-installer & live heartbeat
- Admin panel master switch (default ON), granular payload/stream/rate limits, and Node CRUD
"""
from __future__ import annotations

import asyncio
import datetime
import hashlib
import ipaddress
import json
import math
import os
import re
import secrets
import socket
import statistics
import subprocess
import time
import urllib.request
from typing import Any, Optional

import httpx
import jwt
import paramiko
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field

from database import get_conn, get_settings_dict, record_audit

# Pre-allocated 1 MiB incompressible buffer for wire-speed download streaming (zero per-request CPU)
_RANDOM_CHUNK_1MB = os.urandom(1024 * 1024)

_JWT_SECRET = os.environ.get("OPENIX_JWT_SECRET", "openix-dev-secret-change-in-production")

DEFAULT_SPEEDTEST_SETTINGS: dict[str, Any] = {
    "speedtest_enabled": True,
    "speedtest_public_enabled": True,
    "speedtest_allow_member_nodes": True,
    "speedtest_max_download_mb": 500,
    "speedtest_max_upload_mb": 500,
    "speedtest_default_streams": 6,
    "speedtest_ping_count": 20,
    "speedtest_test_duration_sec": 30,
    "speedtest_rate_limit_per_hour": 120,
}

# In-memory sliding-window rate limiter per client IP & GeoIP cache
_RATE_BUCKETS: dict[str, list[float]] = {}
_GEOIP_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}

# City & Country coordinates for accurate IXP map plotting
_CITY_COORDS: dict[str, tuple[float, float]] = {
    "istanbul": (41.0082, 28.9784),
    "i̇stanbul": (41.0082, 28.9784),
    "netlen": (41.0082, 28.9784),
    "zagreb": (45.8150, 15.9819),
    "frankfurt": (50.1109, 8.6821),
    "amsterdam": (52.3676, 4.9041),
    "london": (51.5074, -0.1278),
    "vienna": (48.2082, 16.3738),
    "sofia": (42.6977, 23.3219),
    "bucharest": (44.4268, 26.1025),
    "paris": (48.8566, 2.3522),
    "zurich": (47.3769, 8.5417),
    "milan": (45.4642, 9.1900),
    "madrid": (40.4168, -3.7038),
    "stockholm": (59.3293, 18.0686),
    "warsaw": (52.2297, 21.0122),
    "prague": (50.0755, 14.4378),
    "budapest": (47.4979, 19.0402),
    "belgrade": (44.7866, 20.4489),
    "athens": (37.9838, 23.7275),
    "ankara": (39.9334, 32.8597),
    "izmir": (38.4237, 27.1428),
    "dublin": (53.3498, -6.2603),
    "brussels": (50.8503, 4.3517),
    "oslo": (59.9139, 10.7522),
    "helsinki": (60.1699, 24.9384),
    "copenhagen": (55.6761, 12.5683),
    "lisbon": (38.7223, -9.1393),
    "munich": (48.1351, 11.5820),
    "marseille": (43.2965, 5.3698),
    "rome": (41.9028, 12.4964),
    "ljubljana": (46.0569, 14.5058),
    "bratislava": (48.1486, 17.1077),
    "tallinn": (59.4370, 24.7536),
    "riga": (56.9496, 24.1052),
    "vilnius": (54.6872, 25.2797),
    "luxembourg": (49.6116, 6.1319),
    "new york": (40.7128, -74.0060),
    "ashburn": (39.0438, -77.4874),
    "singapore": (1.3521, 103.8198),
    "tokyo": (35.6762, 139.6503),
}

_COUNTRY_COORDS: dict[str, tuple[float, float]] = {
    "TR": (41.0082, 28.9784),
    "HR": (45.8150, 15.9819),
    "DE": (50.1109, 8.6821),
    "NL": (52.3676, 4.9041),
    "GB": (51.5074, -0.1278),
    "UK": (51.5074, -0.1278),
    "AT": (48.2082, 16.3738),
    "BG": (42.6977, 23.3219),
    "RO": (44.4268, 26.1025),
    "FR": (48.8566, 2.3522),
    "CH": (47.3769, 8.5417),
    "IT": (45.4642, 9.1900),
    "ES": (40.4168, -3.7038),
    "SE": (59.3293, 18.0686),
    "PL": (52.2297, 21.0122),
    "CZ": (50.0755, 14.4378),
    "HU": (47.4979, 19.0402),
    "RS": (44.7866, 20.4489),
    "GR": (37.9838, 23.7275),
    "IE": (53.3498, -6.2603),
    "BE": (50.8503, 4.3517),
    "NO": (59.9139, 10.7522),
    "FI": (60.1699, 24.9384),
    "DK": (55.6761, 12.5683),
    "PT": (38.7223, -9.1393),
    "SI": (46.0569, 14.5058),
    "SK": (48.1486, 17.1077),
    "EE": (59.4370, 24.7536),
    "LV": (56.9496, 24.1052),
    "LT": (54.6872, 25.2797),
    "LU": (49.6116, 6.1319),
    "US": (39.0438, -77.4874),
    "SG": (1.3521, 103.8198),
    "JP": (35.6762, 139.6503),
}


def _detect_local_uplink() -> dict[str, Any]:
    """Auto-detect active default-route NIC name & link speed (Mbps) from Linux sysfs / ethtool."""
    iface = ""
    # 1) Read default-route interface from /proc/net/route
    try:
        with open("/proc/net/route", "r", encoding="utf-8") as f:
            for line in f.readlines()[1:]:
                parts = line.strip().split()
                if len(parts) >= 2 and parts[1] == "00000000":
                    iface = parts[0]
                    break
    except Exception:
        pass

    # 2) Fallback: pick first non-loopback UP interface in /sys/class/net
    candidates = [iface] if iface else []
    try:
        for name in sorted(os.listdir("/sys/class/net")):
            if name in ("lo",) or name.startswith(("docker", "podman", "veth", "br-", "cni")):
                continue
            if name not in candidates:
                candidates.append(name)
    except Exception:
        pass

    for nic in candidates:
        if not nic:
            continue
        # Try sysfs /sys/class/net/<nic>/speed
        try:
            with open(f"/sys/class/net/{nic}/speed", "r", encoding="utf-8") as sf:
                val = int(sf.read().strip())
                if val > 0 and val < 1000000:
                    return {"iface": nic, "uplink_mbps": val, "auto_detected": True}
        except Exception:
            pass
        # Try ethtool if installed
        try:
            proc = subprocess.run(["ethtool", nic], capture_output=True, text=True, timeout=2)
            m = re.search(r"Speed:\s*(\d+)\s*(Mb/s|Gb/s)", proc.stdout or "", flags=re.IGNORECASE)
            if m:
                v = int(m.group(1))
                if m.group(2).lower().startswith("g"):
                    v *= 1000
                if v > 0:
                    return {"iface": nic, "uplink_mbps": v, "auto_detected": True}
        except Exception:
            pass

    return {"iface": iface or "eth0", "uplink_mbps": 0, "auto_detected": False}


def _resolve_coords(location: str = "", country_code: str = "", name: str = "") -> tuple[float, float]:
    hay = f"{location} {name}".lower()
    for city, coords in _CITY_COORDS.items():
        if city in hay:
            return coords
    cc = (country_code or "").strip().upper()
    if cc in _COUNTRY_COORDS:
        return _COUNTRY_COORDS[cc]
    return (50.1109, 8.6821)


def _optional_jwt_user(request: Request) -> Optional[dict[str, Any]]:
    auth = (request.headers.get("authorization") or "").strip()
    if not auth.lower().startswith("bearer "):
        return None
    token = auth[7:].strip()
    if not token:
        return None
    try:
        return jwt.decode(token, _JWT_SECRET, algorithms=["HS256"])
    except Exception:
        return None


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
        return not (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified)
    except Exception:
        return False


def _geoip_batch_lookup(ips: list[str]) -> dict[str, dict[str, Any]]:
    """Best-effort cached GeoIP enrichment for public traceroute hops & client IP."""
    now = time.time()
    out: dict[str, dict[str, Any]] = {}
    missing: list[str] = []
    for ip in dict.fromkeys(ips):
        if not ip or not _is_public_ip(ip):
            continue
        cached = _GEOIP_CACHE.get(ip)
        if cached and (now - cached[0]) < 21600:
            out[ip] = cached[1]
        else:
            missing.append(ip)

    if missing:
        try:
            body = json.dumps(missing[:30]).encode("utf-8")
            req = urllib.request.Request(
                "http://ip-api.com/batch?fields=status,query,country,countryCode,city,lat,lon,isp,as",
                data=body,
                headers={"Content-Type": "application/json", "User-Agent": "OpenIX-SpeedTest/4.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=2.8) as resp:
                rows = json.loads(resp.read().decode("utf-8", errors="replace"))
                if isinstance(rows, list):
                    for item in rows:
                        if item.get("status") == "success" and item.get("query"):
                            info = {
                                "city": item.get("city") or "",
                                "country": item.get("country") or "",
                                "country_code": item.get("countryCode") or "",
                                "lat": float(item.get("lat") or 0.0),
                                "lon": float(item.get("lon") or 0.0),
                                "isp": item.get("isp") or "",
                                "asn": item.get("as") or "",
                            }
                            _GEOIP_CACHE[item["query"]] = (now, info)
                            out[item["query"]] = info
        except Exception:
            pass
    return out


def _run_traceroute_hops(target_ip: str, max_hops: int = 14) -> list[dict[str, Any]]:
    """Execute real traceroute safely (no shell) and parse hop IP & RTT."""
    is_v6 = ":" in target_ip
    cmds = [
        ["traceroute", "-6" if is_v6 else "-4", "-n", "-w", "1", "-q", "1", "-m", str(max_hops), target_ip],
        ["traceroute", "-n", "-w", "1", "-q", "1", "-m", str(max_hops), target_ip],
    ]
    raw = ""
    for cmd in cmds:
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
            raw = (proc.stdout or "") + "\n" + (proc.stderr or "")
            if raw.strip():
                break
        except Exception:
            continue

    hops: list[dict[str, Any]] = []
    for line in raw.splitlines():
        m = re.match(r"^\s*(\d+)\s+(.*)$", line)
        if not m:
            continue
        hop_num = int(m.group(1))
        rest = m.group(2).strip()
        if rest.startswith("*"):
            continue
        ip_m = re.search(r"([0-9]{1,3}(?:\.[0-9]{1,3}){3}|[0-9a-fA-F:]{3,})", rest)
        if not ip_m:
            continue
        hop_ip = ip_m.group(1)
        rtt_m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*ms", rest)
        rtt_ms = round(float(rtt_m.group(1)), 2) if rtt_m else 0.0
        hops.append({
            "hop": hop_num,
            "ip": hop_ip,
            "rtt_ms": rtt_ms,
            "is_private": not _is_public_ip(hop_ip),
        })
    return hops


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def ensure_speedtest_schema() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS speedtest_nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                node_type TEXT NOT NULL DEFAULT 'member_agent',
                asn INTEGER,
                org_name TEXT DEFAULT '',
                location TEXT DEFAULT '',
                country_code TEXT DEFAULT '',
                host TEXT NOT NULL,
                port INTEGER DEFAULT 8099,
                scheme TEXT DEFAULT 'http',
                public_url TEXT DEFAULT '',
                port_speed_mbps INTEGER DEFAULT 10000,
                owner_user_id INTEGER,
                api_token_hash TEXT DEFAULT '',
                token_preview TEXT DEFAULT '',
                enabled INTEGER DEFAULT 1,
                is_verified INTEGER DEFAULT 0,
                status TEXT DEFAULT 'unknown',
                last_heartbeat_at TEXT DEFAULT '',
                last_rtt_ms REAL,
                router_username TEXT DEFAULT '',
                router_password TEXT DEFAULT '',
                btest_enabled INTEGER DEFAULT 0,
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS speedtest_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                client_ip TEXT DEFAULT '',
                node_id INTEGER,
                node_name TEXT DEFAULT '',
                target_asn INTEGER,
                target_ip TEXT DEFAULT '',
                test_mode TEXT DEFAULT 'browser_stream',
                download_mbps REAL DEFAULT 0,
                upload_mbps REAL DEFAULT 0,
                peak_download_mbps REAL DEFAULT 0,
                peak_upload_mbps REAL DEFAULT 0,
                ping_min_ms REAL DEFAULT 0,
                ping_avg_ms REAL DEFAULT 0,
                ping_max_ms REAL DEFAULT 0,
                ping_p95_ms REAL DEFAULT 0,
                jitter_ms REAL DEFAULT 0,
                loaded_dl_ping_ms REAL DEFAULT 0,
                loaded_ul_ping_ms REAL DEFAULT 0,
                bufferbloat_grade TEXT DEFAULT 'A',
                packet_loss_pct REAL DEFAULT 0,
                ttfb_ms REAL DEFAULT 0,
                streams INTEGER DEFAULT 4,
                payload_mb INTEGER DEFAULT 25,
                details_json TEXT DEFAULT '{}',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );
            """
        )
        # Ensure auto-uplink columns exist on existing databases
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(speedtest_nodes)").fetchall()}
        if "uplink_iface" not in cols:
            conn.execute("ALTER TABLE speedtest_nodes ADD COLUMN uplink_iface TEXT DEFAULT ''")
        if "uplink_auto" not in cols:
            conn.execute("ALTER TABLE speedtest_nodes ADD COLUMN uplink_auto INTEGER DEFAULT 0")
        # Seed default settings keys only if absent
        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        for k, v in DEFAULT_SPEEDTEST_SETTINGS.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()


def _get_st_settings(conn) -> dict[str, Any]:
    s = get_settings_dict(conn)
    out = dict(DEFAULT_SPEEDTEST_SETTINGS)
    for k in DEFAULT_SPEEDTEST_SETTINGS:
        if k in s and s[k] is not None:
            out[k] = s[k]
    return out


def _check_rate_limit(ip: str, limit_per_hour: int) -> None:
    if limit_per_hour <= 0:
        return
    now = time.time()
    cutoff = now - 3600.0
    bucket = [t for t in _RATE_BUCKETS.get(ip, []) if t > cutoff]
    if len(bucket) >= limit_per_hour:
        raise HTTPException(429, f"Speed test rate limit exceeded ({limit_per_hour} tests/hour). Please try again later.")
    bucket.append(now)
    _RATE_BUCKETS[ip] = bucket


def _validate_target_host(raw: str) -> str:
    """Validate IPv4/IPv6 or safe hostname, blocking loopback/link-local SSRF."""
    val = (raw or "").strip()
    if not val or len(val) > 128:
        raise HTTPException(400, "Invalid target IP or hostname.")
    try:
        ip = ipaddress.ip_address(val)
        if ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified:
            raise HTTPException(400, "Loopback, link-local, or multicast addresses cannot be probed.")
        return str(ip)
    except ValueError:
        if not re.match(r"^[A-Za-z0-9][A-Za-z0-9.-]{1,120}[A-Za-z0-9]$", val):
            raise HTTPException(400, "Target must be a valid IPv4/IPv6 address or hostname.")
        try:
            resolved = socket.getaddrinfo(val, None)[0][4][0]
            ip = ipaddress.ip_address(resolved)
            if ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified:
                raise HTTPException(400, "Hostname resolved to a restricted address.")
            return str(ip)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(400, f"Could not resolve target hostname '{val}'.")


def _compute_latency_stats(samples: list[float], sent: int) -> dict[str, Any]:
    received = len(samples)
    loss_pct = round(max(0.0, min(100.0, ((sent - received) / sent) * 100.0)), 2) if sent > 0 else 0.0
    if not samples:
        return {
            "sent": sent,
            "received": 0,
            "packet_loss_pct": 100.0,
            "min_ms": 0.0,
            "avg_ms": 0.0,
            "median_ms": 0.0,
            "p95_ms": 0.0,
            "p99_ms": 0.0,
            "max_ms": 0.0,
            "jitter_ms": 0.0,
            "samples": [],
        }
    s_sorted = sorted(samples)
    # RFC 3550 inter-arrival jitter estimate: mean absolute difference between consecutive RTTs
    diffs = [abs(samples[i] - samples[i - 1]) for i in range(1, len(samples))]
    jitter = round(sum(diffs) / len(diffs), 3) if diffs else 0.0

    def pct(p: float) -> float:
        idx = min(len(s_sorted) - 1, max(0, int(math.ceil((p / 100.0) * len(s_sorted))) - 1))
        return round(s_sorted[idx], 3)

    return {
        "sent": sent,
        "received": received,
        "packet_loss_pct": loss_pct,
        "min_ms": round(min(samples), 3),
        "avg_ms": round(statistics.mean(samples), 3),
        "median_ms": round(statistics.median(samples), 3),
        "p95_ms": pct(95),
        "p99_ms": pct(99),
        "max_ms": round(max(samples), 3),
        "jitter_ms": jitter,
        "samples": [round(x, 3) for x in samples],
    }


def _tcp_handshake_probe(ip_str: str, ports: tuple[int, ...] = (443, 80, 179, 22, 8291, 8099), timeout: float = 1.5) -> dict[str, Any]:
    """Measure TCP SYN-ACK handshake latency across common network ports."""
    family = socket.AF_INET6 if ":" in ip_str else socket.AF_INET
    for port in ports:
        sock = socket.socket(family, socket.SOCK_STREAM)
        sock.settimeout(timeout)
        t0 = time.perf_counter()
        try:
            sock.connect((ip_str, port))
            rtt = round((time.perf_counter() - t0) * 1000.0, 3)
            return {"reachable": True, "port": port, "handshake_ms": rtt}
        except Exception:
            continue
        finally:
            try:
                sock.close()
            except Exception:
                pass
    return {"reachable": False, "port": None, "handshake_ms": 0.0}


def _icmp_ping_local(ip_str: str, count: int = 10) -> dict[str, Any]:
    """Run local Linux/POSIX ICMP ping safely (no shell) and parse micro-latency samples."""
    count = max(3, min(30, int(count)))
    is_v6 = ":" in ip_str
    cmd = ["ping", "-6" if is_v6 else "-4", "-c", str(count), "-i", "0.2", "-W", "2", ip_str]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=min(18, count + 6))
        out = (proc.stdout or "") + "\n" + (proc.stderr or "")
    except Exception:
        # Fallback without -4/-6 flag if busybox ping
        try:
            proc = subprocess.run(["ping", "-c", str(count), "-W", "2", ip_str], capture_output=True, text=True, timeout=15)
            out = (proc.stdout or "") + "\n" + (proc.stderr or "")
        except Exception as ex:
            return {**_compute_latency_stats([], count), "method": "icmp_local", "error": str(ex)}

    samples = [float(m) for m in re.findall(r"time[=<]([0-9]+(?:\.[0-9]+)?)\s*ms", out, flags=re.IGNORECASE)]
    stats = _compute_latency_stats(samples, count)
    stats["method"] = "icmp_local"
    return stats


def _mikrotik_ssh_exec(host: str, username: str, password: str, command: str, port: int = 22, timeout: float = 12.0) -> str:
    """Execute a strictly sanitized read-only diagnostic command on a MikroTik RouterOS node."""
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(
            hostname=host,
            port=int(port or 22),
            username=username,
            password=password,
            timeout=6.0,
            banner_timeout=6.0,
            auth_timeout=6.0,
            look_for_keys=False,
            allow_agent=False,
        )
        _, stdout, stderr = client.exec_command(command, timeout=timeout)
        out = stdout.read().decode("utf-8", errors="replace")
        err = stderr.read().decode("utf-8", errors="replace")
        return (out + "\n" + err).strip()
    finally:
        try:
            client.close()
        except Exception:
            pass


def _mikrotik_ping_probe(router_host: str, username: str, password: str, target_ip: str, count: int = 10, ssh_port: int = 22) -> dict[str, Any]:
    """Run /ping on MikroTik RouterOS toward target_ip and parse microsecond/millisecond samples."""
    count = max(3, min(20, int(count)))
    # target_ip is already strictly validated via ipaddress.ip_address()
    cmd = f"/ping address={target_ip} count={count} interval=200ms"
    raw = _mikrotik_ssh_exec(router_host, username, password, cmd, port=ssh_port, timeout=16.0)
    samples: list[float] = []
    # RouterOS formats: "time=12ms450us", "time=450us", "time=12.4ms", "time=1ms"
    for line in raw.splitlines():
        low = line.lower()
        if any(k in low for k in ("sent=", "received=", "packet-loss", "min-rtt", "avg-rtt", "max-rtt", "columns:", "seq")):
            continue
        m_ms_us = re.search(r"(\d+)ms(\d+)us", line)
        if m_ms_us:
            samples.append(int(m_ms_us.group(1)) + int(m_ms_us.group(2)) / 1000.0)
            continue
        m_us = re.search(r"\b(\d+)us\b", line)
        if m_us:
            samples.append(int(m_us.group(1)) / 1000.0)
            continue
        m_ms = re.search(r"\b(\d+(?:\.\d+)?)ms\b", line)
        if m_ms:
            samples.append(float(m_ms.group(1)))
    samples = samples[:count]
    stats = _compute_latency_stats(samples, count)
    stats["method"] = "mikrotik_routeros_ping"
    stats["router_host"] = router_host
    stats["raw_excerpt"] = "\n".join(raw.splitlines()[:14])
    return stats


def _mikrotik_btest_probe(
    src_host: str,
    src_user: str,
    src_pass: str,
    dst_ip: str,
    dst_user: str,
    dst_pass: str,
    duration_sec: int = 4,
) -> dict[str, Any]:
    """Optional RouterOS-to-RouterOS /tool bandwidth-test probe (safe short TCP test)."""
    dur = max(2, min(6, int(duration_sec)))
    safe_user = re.sub(r'["\\\r\n;`$]', "", dst_user or "")
    safe_pass = re.sub(r'["\\\r\n;`$]', "", dst_pass or "")
    cmd = (
        f'/tool bandwidth-test address={dst_ip} protocol=tcp direction=both duration={dur}s '
        f'user="{safe_user}" password="{safe_pass}"'
    )
    raw = _mikrotik_ssh_exec(src_host, src_user, src_pass, cmd, timeout=dur + 12.0)

    def _parse_rate_mbps(pattern: str) -> float:
        matches = re.findall(pattern, raw, flags=re.IGNORECASE)
        if not matches:
            return 0.0
        val_s, unit = matches[-1]
        val = float(val_s)
        u = unit.lower()
        if u.startswith("g"):
            return round(val * 1000.0, 2)
        if u.startswith("k"):
            return round(val / 1000.0, 3)
        return round(val, 2)

    tx_mbps = _parse_rate_mbps(r"tx-total-average:\s*([0-9.]+)\s*([kmg]?bps)")
    rx_mbps = _parse_rate_mbps(r"rx-total-average:\s*([0-9.]+)\s*([kmg]?bps)")
    if tx_mbps == 0.0:
        tx_mbps = _parse_rate_mbps(r"tx-current:\s*([0-9.]+)\s*([kmg]?bps)")
    if rx_mbps == 0.0:
        rx_mbps = _parse_rate_mbps(r"rx-current:\s*([0-9.]+)\s*([kmg]?bps)")
    return {
        "supported": tx_mbps > 0 or rx_mbps > 0,
        "download_mbps": rx_mbps,
        "upload_mbps": tx_mbps,
        "raw_excerpt": "\n".join(raw.splitlines()[-8:]),
    }


def _render_agent_bash_script(exchange_origin: str, node: dict[str, Any], raw_token: str) -> str:
    """Generate a single-command production bash installer for a Member ASN Speed Test VPS node."""
    port = int(node.get("port") or 8099)
    node_name = re.sub(r"[^A-Za-z0-9 _.-]+", "", node.get("name") or "OpenIX SpeedTest Node")
    asn = int(node.get("asn") or 0)
    location = re.sub(r"[^A-Za-z0-9 ,._-]+", "", node.get("location") or "")
    return f"""#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# OpenIX Distributed Speed Test Node Agent — 1-Line Auto Installer
# Node: {node_name} (AS{asn}) | Port: {port} | Exchange: {exchange_origin}
# ==============================================================================

if [ "$(id -u)" -ne 0 ]; then
  echo "[OpenIX SpeedTest] Please run as root (use sudo)."
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[OpenIX SpeedTest] Installing python3..."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y && apt-get install -y python3
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y python3
  elif command -v yum >/dev/null 2>&1; then
    yum install -y python3
  else
    echo "[OpenIX SpeedTest] python3 is required. Please install python3 and retry."
    exit 1
  fi
fi

INSTALL_DIR="/opt/openix-speedtest-agent"
mkdir -p "$INSTALL_DIR"

cat > "$INSTALL_DIR/config.json" <<'EOF_CFG'
{{
  "exchange_url": "{exchange_origin}",
  "node_token": "{raw_token}",
  "node_name": "{node_name}",
  "asn": {asn},
  "location": "{location}",
  "port": {port},
  "max_download_mb": 1000,
  "max_upload_mb": 1000
}}
EOF_CFG
chmod 600 "$INSTALL_DIR/config.json"

cat > "$INSTALL_DIR/agent.py" <<'EOF_PY'
#!/usr/bin/env python3
import http.server
import json
import os
import re
import socket
import socketserver
import subprocess
import threading
import time
import urllib.parse
import urllib.request

CFG_PATH = "/opt/openix-speedtest-agent/config.json"
with open(CFG_PATH, "r", encoding="utf-8") as f:
    CFG = json.load(f)

CHUNK_1MB = os.urandom(1024 * 1024)
START_TS = time.time()


def detect_nic_uplink():
    iface = ""
    try:
        with open("/proc/net/route", "r", encoding="utf-8") as rf:
            for line in rf.readlines()[1:]:
                parts = line.strip().split()
                if len(parts) >= 2 and parts[1] == "00000000":
                    iface = parts[0]
                    break
    except Exception:
        pass
    candidates = [iface] if iface else []
    try:
        for name in sorted(os.listdir("/sys/class/net")):
            if name == "lo" or name.startswith(("docker", "podman", "veth", "br-", "cni")):
                continue
            if name not in candidates:
                candidates.append(name)
    except Exception:
        pass
    for nic in candidates:
        if not nic:
            continue
        try:
            with open(f"/sys/class/net/{{nic}}/speed", "r", encoding="utf-8") as sf:
                val = int(sf.read().strip())
                if 0 < val < 1000000:
                    return {{"iface": nic, "uplink_mbps": val, "auto_detected": True}}
        except Exception:
            pass
        try:
            out = subprocess.check_output(["ethtool", nic], stderr=subprocess.DEVNULL, text=True, timeout=2)
            m = re.search(r"Speed:\\s*(\\d+)\\s*(Mb/s|Gb/s)", out, flags=re.IGNORECASE)
            if m:
                v = int(m.group(1))
                if m.group(2).lower().startswith("g"):
                    v *= 1000
                if v > 0:
                    return {{"iface": nic, "uplink_mbps": v, "auto_detected": True}}
        except Exception:
            pass
    # Virtual NIC fallback (KVM virtio-net / vmxnet3 report speed=-1): detect driver & measure link class
    primary_nic = iface or (candidates[0] if candidates else "eth0")
    driver = ""
    try:
        driver = os.path.basename(os.path.realpath(f"/sys/class/net/{{primary_nic}}/device/driver"))
    except Exception:
        pass
    measured_mbps = 0
    try:
        probe_url = CFG["exchange_url"].rstrip("/") + "/api/v1/speedtest/download?mb=4"
        t0 = time.perf_counter()
        req = urllib.request.Request(probe_url, headers={{"User-Agent": "OpenIX-Agent-NIC-Probe/4.0"}})
        with urllib.request.urlopen(req, timeout=5) as pr:
            data = pr.read()
        dt = max(0.001, time.perf_counter() - t0)
        raw_mbps = (len(data) * 8.0) / (dt * 1_000_000.0)
        if raw_mbps >= 2000:
            measured_mbps = 10000
        elif raw_mbps >= 1200:
            measured_mbps = 2500
        elif raw_mbps >= 200:
            measured_mbps = 1000
        elif raw_mbps >= 20:
            measured_mbps = 100
        else:
            measured_mbps = max(100, int(round(raw_mbps)))
    except Exception:
        measured_mbps = 1000
    label = f"{{primary_nic}} ({{driver}})" if driver else primary_nic
    return {{"iface": label, "uplink_mbps": measured_mbps, "auto_detected": True}}


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class SpeedTestHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self):
        super().setup()
        try:
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass

    def log_message(self, fmt, *args):
        return

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/health", "/"):
            nic = detect_nic_uplink()
            body = json.dumps({{
                "ok": True,
                "service": "openix-speedtest-agent",
                "agent_version": "4.0.2",
                "node_name": CFG.get("node_name"),
                "asn": CFG.get("asn"),
                "location": CFG.get("location"),
                "uplink_mbps": nic["uplink_mbps"],
                "uplink_iface": nic["iface"],
                "uplink_auto": nic["auto_detected"],
                "uptime_sec": int(time.time() - START_TS),
            }}).encode("utf-8")
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if parsed.path in ("/ping", "/api/v1/speedtest/ping"):
            body = json.dumps({{"ok": True, "ts_us": int(time.monotonic() * 1_000_000)}}).encode("utf-8")
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if parsed.path in ("/download", "/api/v1/speedtest/download"):
            qs = urllib.parse.parse_qs(parsed.query)
            max_mb = int(CFG.get("max_download_mb", 1000))
            mb = max(1, min(max_mb, int(qs.get("mb", ["25"])[0])))
            total = mb * 1024 * 1024
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(total))
            self.end_headers()
            try:
                for _ in range(mb):
                    self.wfile.write(CHUNK_1MB)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        self.send_response(404)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/upload", "/api/v1/speedtest/upload"):
            length = int(self.headers.get("Content-Length", "0"))
            max_bytes = int(CFG.get("max_upload_mb", 1000)) * 1024 * 1024
            if length > max_bytes:
                self.send_response(413)
                self._cors()
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            t0 = time.perf_counter()
            remaining = length
            received = 0
            while remaining > 0:
                chunk = self.rfile.read(min(262144, remaining))
                if not chunk:
                    break
                received += len(chunk)
                remaining -= len(chunk)
            elapsed = max(0.0001, time.perf_counter() - t0)
            mbps = round((received * 8.0) / (elapsed * 1_000_000.0), 2)
            body = json.dumps({{"ok": True, "bytes": received, "elapsed_ms": round(elapsed * 1000.0, 2), "mbps": mbps}}).encode("utf-8")
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(404)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()


def heartbeat_loop():
    url = CFG["exchange_url"].rstrip("/") + "/api/v1/speedtest/heartbeat"
    while True:
        try:
            nic = detect_nic_uplink()
            payload = json.dumps({{
                "uptime_sec": int(time.time() - START_TS),
                "load_1m": round(os.getloadavg()[0], 2) if hasattr(os, "getloadavg") else 0.0,
                "uplink_mbps": nic["uplink_mbps"],
                "uplink_iface": nic["iface"],
                "uplink_auto": nic["auto_detected"],
            }}).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=payload,
                headers={{"Content-Type": "application/json", "X-Node-Token": CFG["node_token"]}},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=8):
                pass
        except Exception:
            pass
        time.sleep(45)


if __name__ == "__main__":
    threading.Thread(target=heartbeat_loop, daemon=True).start()
    port = int(CFG.get("port", 8099))
    srv = ThreadedHTTPServer(("0.0.0.0", port), SpeedTestHandler)
    print(f"[OpenIX SpeedTest Agent] Listening on 0.0.0.0:{{port}} (AS{{CFG.get('asn')}})", flush=True)
    srv.serve_forever()
EOF_PY
chmod 755 "$INSTALL_DIR/agent.py"

cat > /etc/systemd/system/openix-speedtest-agent.service <<EOF_SVC
[Unit]
Description=OpenIX Distributed Speed Test Node Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/bin/python3 /opt/openix-speedtest-agent/agent.py
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF_SVC

systemctl daemon-reload
systemctl enable openix-speedtest-agent.service
systemctl restart openix-speedtest-agent.service

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow {port}/tcp >/dev/null 2>&1 || true
elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-port={port}/tcp >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
elif command -v iptables >/dev/null 2>&1; then
  iptables -C INPUT -p tcp --dport {port} -j ACCEPT >/dev/null 2>&1 || iptables -I INPUT 1 -p tcp --dport {port} -m comment --comment "openix-speedtest-agent" -j ACCEPT >/dev/null 2>&1 || true
fi

echo "========================================================================"
echo " OpenIX Speed Test Node Agent installed & running on port {port}!"
echo " Verify locally: curl -s http://127.0.0.1:{port}/health"
echo " Status:         systemctl status openix-speedtest-agent --no-pager"
echo "========================================================================"
"""


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class SpeedtestSettingsIn(BaseModel):
    speedtest_enabled: Optional[bool] = None
    speedtest_public_enabled: Optional[bool] = None
    speedtest_allow_member_nodes: Optional[bool] = None
    speedtest_max_download_mb: Optional[int] = Field(default=None, ge=5, le=2000)
    speedtest_max_upload_mb: Optional[int] = Field(default=None, ge=5, le=1000)
    speedtest_default_streams: Optional[int] = Field(default=None, ge=1, le=16)
    speedtest_ping_count: Optional[int] = Field(default=None, ge=5, le=50)
    speedtest_test_duration_sec: Optional[int] = Field(default=None, ge=5, le=30)
    speedtest_rate_limit_per_hour: Optional[int] = Field(default=None, ge=0, le=5000)


class RouteTraceIn(BaseModel):
    node_id: Optional[int] = None
    target_ip: Optional[str] = None


class MemberNodeCreateIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    asn: Optional[int] = None
    org_name: str = ""
    location: str = ""
    country_code: str = ""
    host: str = Field(..., min_length=3, max_length=128)
    port: int = Field(default=8099, ge=1, le=65535)
    scheme: str = Field(default="http", pattern="^(http|https)$")
    port_speed_mbps: int = Field(default=0, ge=0, le=400000)
    enabled: bool = True
    notes: str = ""


class AdminNodeCreateIn(MemberNodeCreateIn):
    node_type: str = Field(default="member_agent", pattern="^(exchange|member_agent|mikrotik|target_probe)$")
    is_verified: bool = True
    router_username: str = ""
    router_password: str = ""
    btest_enabled: bool = False


class NodeUpdateIn(BaseModel):
    name: Optional[str] = None
    asn: Optional[int] = None
    org_name: Optional[str] = None
    location: Optional[str] = None
    country_code: Optional[str] = None
    host: Optional[str] = None
    port: Optional[int] = Field(default=None, ge=1, le=65535)
    scheme: Optional[str] = Field(default=None, pattern="^(http|https)$")
    port_speed_mbps: Optional[int] = Field(default=None, ge=0, le=400000)
    enabled: Optional[bool] = None
    is_verified: Optional[bool] = None
    node_type: Optional[str] = None
    router_username: Optional[str] = None
    router_password: Optional[str] = None
    btest_enabled: Optional[bool] = None
    notes: Optional[str] = None


class ProbeRequestIn(BaseModel):
    target_ip: Optional[str] = None
    target_asn: Optional[int] = None
    node_id: Optional[int] = None
    source_node_id: Optional[int] = None
    ping_count: int = Field(default=12, ge=3, le=30)
    run_btest: bool = False


class SpeedtestResultIn(BaseModel):
    node_id: Optional[int] = None
    node_name: str = ""
    target_asn: Optional[int] = None
    target_ip: str = ""
    test_mode: str = "browser_stream"
    download_mbps: float = 0.0
    upload_mbps: float = 0.0
    peak_download_mbps: float = 0.0
    peak_upload_mbps: float = 0.0
    ping_min_ms: float = 0.0
    ping_avg_ms: float = 0.0
    ping_max_ms: float = 0.0
    ping_p95_ms: float = 0.0
    jitter_ms: float = 0.0
    loaded_dl_ping_ms: float = 0.0
    loaded_ul_ping_ms: float = 0.0
    bufferbloat_grade: str = "A"
    packet_loss_pct: float = 0.0
    ttfb_ms: float = 0.0
    streams: int = 4
    payload_mb: int = 25
    details: dict[str, Any] = Field(default_factory=dict)


def _node_public_dict(row: dict[str, Any]) -> dict[str, Any]:
    scheme = row.get("scheme") or "http"
    host = row.get("host") or ""
    port = int(row.get("port") or 8099)
    public_url = row.get("public_url") or (
        f"{scheme}://{host}" if (scheme == "http" and port == 80) or (scheme == "https" and port == 443) else f"{scheme}://{host}:{port}"
    )
    # Consider agent online if heartbeat within last 5 min OR mikrotik/exchange marked online
    status = row.get("status") or "unknown"
    if row.get("node_type") == "member_agent" and row.get("last_heartbeat_at"):
        try:
            hb = datetime.datetime.strptime(row["last_heartbeat_at"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
            if (datetime.datetime.now(datetime.timezone.utc) - hb).total_seconds() <= 300:
                status = "online"
            else:
                status = "offline"
        except Exception:
            pass
    lat, lon = _resolve_coords(row.get("location") or "", row.get("country_code") or "", row.get("name") or "")
    return {
        "id": row["id"],
        "name": row["name"],
        "node_type": row["node_type"],
        "asn": row.get("asn"),
        "org_name": row.get("org_name") or "",
        "location": row.get("location") or "",
        "country_code": row.get("country_code") or "",
        "lat": lat,
        "lon": lon,
        "host": host,
        "port": port,
        "scheme": scheme,
        "public_url": public_url,
        "port_speed_mbps": row.get("port_speed_mbps") or 1000,
        "uplink_iface": row.get("uplink_iface") or "",
        "uplink_auto": bool(row.get("uplink_auto")),
        "enabled": bool(row.get("enabled")),
        "is_verified": bool(row.get("is_verified")),
        "status": status,
        "last_heartbeat_at": row.get("last_heartbeat_at") or "",
        "last_rtt_ms": row.get("last_rtt_ms"),
        "btest_enabled": bool(row.get("btest_enabled")),
        "has_router_creds": bool(row.get("router_username") and row.get("router_password")),
        "notes": row.get("notes") or "",
        "owner_user_id": row.get("owner_user_id"),
        "token_preview": row.get("token_preview") or "",
        "created_at": row.get("created_at") or "",
    }


def _origin_from_request(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def build_speedtest_router(require_user, require_admin, get_optional_user=None) -> APIRouter:
    ensure_speedtest_schema()
    r = APIRouter(prefix="/api/v1", tags=["speedtest"])

    def _require_enabled(conn, request: Request, check_public: bool = False):
        cfg = _get_st_settings(conn)
        if not cfg.get("speedtest_enabled", True):
            raise HTTPException(403, "Speed Test module is currently disabled by the exchange administrator.")
        if check_public and not cfg.get("speedtest_public_enabled", True):
            if not request.headers.get("authorization"):
                raise HTTPException(401, "Sign in is required to run Speed Test on this exchange.")
        return cfg

    # -----------------------------------------------------------------------
    # 1. Public Config & Active Node Directory
    # -----------------------------------------------------------------------
    @r.get("/speedtest/config")
    def speedtest_config(request: Request):
        conn = get_conn()
        try:
            cfg = _get_st_settings(conn)
            s = get_settings_dict(conn)
            ix_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX"
            ix_city = s.get("city") or ""
            ix_country = s.get("country") or ""
            ix_asn = int(s.get("ixp_asn") or 0) or None

            ix_lat, ix_lon = _resolve_coords(ix_city, ix_country, ix_name)
            local_nic = _detect_local_uplink()
            nodes = [
                {
                    "id": 0,
                    "name": f"{ix_name} Core Fabric (Primary)",
                    "node_type": "exchange",
                    "asn": ix_asn,
                    "org_name": ix_name,
                    "location": ", ".join([x for x in [ix_city, ix_country] if x]) or "Exchange Core",
                    "country_code": ix_country,
                    "lat": ix_lat,
                    "lon": ix_lon,
                    "host": request.url.hostname or "localhost",
                    "port": request.url.port or (443 if request.url.scheme == "https" else 80),
                    "scheme": request.headers.get("x-forwarded-proto") or request.url.scheme or "http",
                    "public_url": "",  # relative same-origin /api/v1/speedtest/*
                    "port_speed_mbps": local_nic["uplink_mbps"] if local_nic["uplink_mbps"] > 0 else 10000,
                    "uplink_iface": local_nic["iface"],
                    "uplink_auto": local_nic["auto_detected"],
                    "enabled": True,
                    "is_verified": True,
                    "status": "online",
                    "last_rtt_ms": 0.5,
                    "btest_enabled": False,
                    "has_router_creds": False,
                    "notes": "Built-in Exchange wire-speed HTTP/TLS streaming engine",
                }
            ]
            rows = conn.execute(
                "SELECT * FROM speedtest_nodes WHERE enabled=1 ORDER BY CASE node_type WHEN 'exchange' THEN 0 WHEN 'mikrotik' THEN 1 ELSE 2 END, asn ASC, id ASC"
            ).fetchall()
            for row in rows:
                nodes.append(_node_public_dict(dict(row)))

            # Connected ASNs for target-IP auto-fill in ASN Probe mode
            members = conn.execute(
                """SELECT asn, name, shortname, ipv4, ipv6, port_speed_mbps, status
                   FROM members ORDER BY asn ASC LIMIT 500"""
            ).fetchall()

            return {
                "enabled": bool(cfg.get("speedtest_enabled", True)),
                "public_enabled": bool(cfg.get("speedtest_public_enabled", True)),
                "allow_member_nodes": bool(cfg.get("speedtest_allow_member_nodes", True)),
                "limits": {
                    "max_download_mb": int(cfg["speedtest_max_download_mb"]),
                    "max_upload_mb": int(cfg["speedtest_max_upload_mb"]),
                    "default_streams": int(cfg["speedtest_default_streams"]),
                    "ping_count": int(cfg["speedtest_ping_count"]),
                    "test_duration_sec": int(cfg["speedtest_test_duration_sec"]),
                    "rate_limit_per_hour": int(cfg["speedtest_rate_limit_per_hour"]),
                },
                "client_ip": _client_ip(request),
                "exchange_name": ix_name,
                "nodes": nodes,
                "asns": [dict(m) for m in members],
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 2. Built-in Exchange Wire-Speed Streaming Endpoints
    # -----------------------------------------------------------------------
    @r.get("/speedtest/ping")
    def speedtest_ping(request: Request):
        conn = get_conn()
        try:
            _require_enabled(conn, request, check_public=False)
        finally:
            conn.close()
        return PlainTextResponse(
            json.dumps({"ok": True, "ts_us": int(time.monotonic() * 1_000_000), "ip": _client_ip(request)}),
            media_type="application/json",
            headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
        )

    @r.get("/speedtest/download")
    def speedtest_download(request: Request, mb: int = Query(10, ge=1, le=2000)):
        conn = get_conn()
        try:
            cfg = _require_enabled(conn, request, check_public=True)
            max_mb = max(500, int(cfg.get("speedtest_max_download_mb", 500)))
        finally:
            conn.close()

        chunks = max(1, min(max_mb, int(mb)))
        total_bytes = chunks * 1024 * 1024

        async def _gen():
            for _ in range(chunks):
                yield _RANDOM_CHUNK_1MB
                await asyncio.sleep(0)

        return StreamingResponse(
            _gen(),
            media_type="application/octet-stream",
            headers={
                "Content-Length": str(total_bytes),
                "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @r.post("/speedtest/upload")
    async def speedtest_upload(request: Request):
        conn = get_conn()
        try:
            cfg = _require_enabled(conn, request, check_public=True)
            max_bytes = max(500, int(cfg.get("speedtest_max_upload_mb", 500))) * 1024 * 1024
        finally:
            conn.close()

        t0 = time.perf_counter()
        received = 0
        async for chunk in request.stream():
            received += len(chunk)
            if received > max_bytes + 1024 * 1024:
                raise HTTPException(413, "Upload payload exceeds administrator limit.")
        elapsed = max(0.0001, time.perf_counter() - t0)
        mbps = round((received * 8.0) / (elapsed * 1_000_000.0), 2)
        return {
            "ok": True,
            "bytes": received,
            "elapsed_ms": round(elapsed * 1000.0, 2),
            "mbps": mbps,
        }

    # -----------------------------------------------------------------------
    # 2b. Same-Origin HTTPS Reverse Proxy for Distributed Member Speed Test Nodes
    #     Eliminates browser Mixed-Content blocks (https:// -> http://<node>:8099)
    # -----------------------------------------------------------------------
    def _load_proxy_node(node_id: int) -> dict[str, Any]:
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND enabled=1", (node_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Speed Test node not found or disabled.")
            return dict(row)
        finally:
            conn.close()

    def _node_upstream_bases(node: dict[str, Any]) -> list[str]:
        scheme = (node.get("scheme") or "http").strip().lower()
        if scheme not in ("http", "https"):
            scheme = "http"
        host = _validate_target_host(node.get("host") or "")
        port = int(node.get("port") or 8099)
        hfmt = f"[{host}]" if (":" in host and not host.startswith("[")) else host
        bases = [f"{scheme}://{hfmt}:{port}"]
        # If running inside Podman/Docker and the agent is co-located on the host,
        # hairpinning to the host's public IP may be blocked by firewalld/cni;
        # fall back cleanly to host.containers.internal / default gateway IP.
        for gw_host in ("host.containers.internal", "host.docker.internal"):
            try:
                socket.getaddrinfo(gw_host, port)
                bases.append(f"{scheme}://{gw_host}:{port}")
                break
            except Exception:
                continue
        return bases

    def _node_upstream_base(node: dict[str, Any]) -> str:
        return _node_upstream_bases(node)[0]

    @r.get("/speedtest/nodes/{node_id}/ping")
    async def proxy_node_ping(node_id: int, request: Request):
        conn = get_conn()
        try:
            _require_enabled(conn, request, check_public=False)
        finally:
            conn.close()
        node = _load_proxy_node(node_id)
        if node.get("node_type") in ("mikrotik", "target_probe"):
            ip_str = _validate_target_host(node["host"])
            t0 = time.perf_counter()
            tcp = await asyncio.to_thread(_tcp_handshake_probe, ip_str, (int(node.get("port") or 22), 22, 8291, 443, 80), 1.5)
            rtt = tcp["handshake_ms"] if tcp.get("reachable") else round((time.perf_counter() - t0) * 1000.0, 2)
            return PlainTextResponse(
                json.dumps({"ok": True, "node_id": node_id, "node_type": node.get("node_type"), "rtt_ms": rtt, "ts_us": int(time.monotonic() * 1_000_000)}),
                media_type="application/json",
                headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
            )
        bases = _node_upstream_bases(node)
        last_err = None
        for base in bases:
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=2.5), verify=False) as client:
                    t0 = time.perf_counter()
                    resp = await client.get(f"{base}/ping")
                    rtt = round((time.perf_counter() - t0) * 1000.0, 2)
                    if resp.status_code >= 400:
                        last_err = f"HTTP {resp.status_code}"
                        continue
                    return PlainTextResponse(
                        json.dumps({"ok": True, "node_id": node_id, "upstream_rtt_ms": rtt, "ts_us": int(time.monotonic() * 1_000_000)}),
                        media_type="application/json",
                        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
                    )
            except Exception as ex:
                last_err = str(ex)
                continue
        raise HTTPException(502, f"Cannot reach Speed Test node '{node['name']}' at {node['host']}:{node['port']} ({last_err}). Ensure port {node['port']}/tcp is open on the node firewall.")

    @r.get("/speedtest/nodes/{node_id}/download")
    async def proxy_node_download(node_id: int, request: Request, mb: int = Query(10, ge=1, le=2000)):
        conn = get_conn()
        try:
            cfg = _require_enabled(conn, request, check_public=True)
            max_mb = max(500, int(cfg.get("speedtest_max_download_mb", 500)))
        finally:
            conn.close()
        node = _load_proxy_node(node_id)
        chunks = max(1, min(max_mb, int(mb)))

        if node.get("node_type") in ("mikrotik", "target_probe"):
            raise HTTPException(
                422,
                f"'{node['name']}' is a RouterOS/ICMP probe node without an HTTP Speed Test agent. Use ASN / Target IP & Router Probe mode or install the OpenIX Speed Test VPS agent.",
            )

        bases = _node_upstream_bases(node)
        client = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=3.5), verify=False)
        resp = None
        last_err = None
        for base in bases:
            req = client.build_request("GET", f"{base}/download?mb={chunks}")
            try:
                cand = await client.send(req, stream=True)
                if cand.status_code < 400:
                    resp = cand
                    break
                await cand.aclose()
                last_err = f"HTTP {cand.status_code}"
            except Exception as ex:
                last_err = str(ex)
                continue
        if resp is None:
            await client.aclose()
            raise HTTPException(502, f"Failed to stream download from '{node['name']}' ({last_err}).")

        async def _stream():
            try:
                async for part in resp.aiter_bytes(chunk_size=262144):
                    yield part
            finally:
                await resp.aclose()
                await client.aclose()

        headers = {
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "X-Content-Type-Options": "nosniff",
            "X-SpeedTest-Node": str(node_id),
        }
        if resp.headers.get("content-length"):
            headers["Content-Length"] = resp.headers["content-length"]
        return StreamingResponse(_stream(), media_type="application/octet-stream", headers=headers)

    @r.post("/speedtest/nodes/{node_id}/upload")
    async def proxy_node_upload(node_id: int, request: Request):
        conn = get_conn()
        try:
            cfg = _require_enabled(conn, request, check_public=True)
            max_bytes = max(500, int(cfg.get("speedtest_max_upload_mb", 500))) * 1024 * 1024
        finally:
            conn.close()
        node = _load_proxy_node(node_id)

        if node.get("node_type") in ("mikrotik", "target_probe"):
            raise HTTPException(
                422,
                f"'{node['name']}' is a RouterOS/ICMP probe node without an HTTP Speed Test agent.",
            )

        bases = _node_upstream_bases(node)
        cl = request.headers.get("content-length")
        if cl and int(cl) > max_bytes + 1024 * 1024:
            raise HTTPException(413, "Upload payload exceeds administrator limit.")

        t0 = time.perf_counter()
        body = await request.body()
        if len(body) > max_bytes + 1024 * 1024:
            raise HTTPException(413, "Upload payload exceeds administrator limit.")
        last_err = None
        for base in bases:
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=3.5), verify=False) as client:
                    resp = await client.post(
                        f"{base}/upload",
                        content=body,
                        headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(body))},
                    )
                    if resp.status_code >= 400:
                        last_err = f"HTTP {resp.status_code}"
                        continue
                    data = resp.json() if "json" in (resp.headers.get("content-type") or "") else {}
                    elapsed = max(0.0001, time.perf_counter() - t0)
                    return {
                        "ok": True,
                        "bytes": int(data.get("bytes") or len(body)),
                        "elapsed_ms": round(float(data.get("elapsed_ms") or elapsed * 1000.0), 2),
                        "mbps": round(float(data.get("mbps") or (len(body) * 8.0) / (elapsed * 1_000_000.0)), 2),
                        "node_id": node_id,
                    }
            except Exception as ex:
                last_err = str(ex)
                continue
        raise HTTPException(502, f"Failed to stream upload to '{node['name']}' ({last_err}).")

    # -----------------------------------------------------------------------
    # 3. ASN / Target IP / MikroTik Router Live Micro-Probe
    # -----------------------------------------------------------------------
    @r.post("/speedtest/probe")
    async def speedtest_probe(body: ProbeRequestIn, request: Request):
        ip = _client_ip(request)
        conn = get_conn()
        try:
            cfg = _require_enabled(conn, request, check_public=True)
            _check_rate_limit(ip, int(cfg.get("speedtest_rate_limit_per_hour", 60)))

            target_ip = (body.target_ip or "").strip()
            target_asn = body.target_asn
            target_label = target_ip
            target_node = None
            source_node = None

            if body.node_id and body.node_id > 0:
                nrow = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND enabled=1", (body.node_id,)).fetchone()
                if not nrow:
                    raise HTTPException(404, "Selected speed test node not found or disabled.")
                target_node = dict(nrow)
                if not target_ip:
                    target_ip = target_node["host"]
                if not target_asn:
                    target_asn = target_node.get("asn")
                target_label = f"{target_node['name']} ({target_ip})"

            if body.source_node_id and body.source_node_id > 0:
                srow = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND enabled=1", (body.source_node_id,)).fetchone()
                if not srow:
                    raise HTTPException(404, "Source router node not found or disabled.")
                source_node = dict(srow)

            if not target_ip and target_asn:
                mrow = conn.execute(
                    "SELECT asn, name, ipv4, ipv6 FROM members WHERE asn=? LIMIT 1",
                    (int(target_asn),),
                ).fetchone()
                if mrow:
                    target_ip = (mrow["ipv4"] or mrow["ipv6"] or "").strip()
                    target_label = f"AS{mrow['asn']} · {mrow['name']} ({target_ip})"
                else:
                    # Also check if any registered speedtest_node belongs to this ASN
                    nrow = conn.execute(
                        "SELECT * FROM speedtest_nodes WHERE asn=? AND enabled=1 LIMIT 1",
                        (int(target_asn),),
                    ).fetchone()
                    if nrow:
                        target_node = dict(nrow)
                        target_ip = target_node["host"]
                        target_label = f"{target_node['name']} ({target_ip})"

            if not target_ip:
                raise HTTPException(400, "Specify a Target IP, an ASN with a peering IP, or a Speed Test Node.")
            validated_ip = _validate_target_host(target_ip)
            ping_count = min(int(cfg.get("speedtest_ping_count", 20)), max(3, int(body.ping_count)))
        finally:
            conn.close()

        # Execute probe in thread pool so FastAPI event loop stays responsive
        def _run_probe() -> dict[str, Any]:
            # 1) Exchange -> Target ICMP + TCP Handshake
            icmp = _icmp_ping_local(validated_ip, count=ping_count)
            tcp = _tcp_handshake_probe(validated_ip)

            # 2) If source_node is a MikroTik with SSH credentials, run RouterOS /ping from source_node -> validated_ip!
            router_probe = None
            btest = None
            if source_node and source_node.get("node_type") == "mikrotik" and source_node.get("router_username") and source_node.get("router_password"):
                try:
                    router_probe = _mikrotik_ping_probe(
                        source_node["host"],
                        source_node["router_username"],
                        source_node["router_password"],
                        validated_ip,
                        count=min(12, ping_count),
                        ssh_port=int(source_node.get("port") or 22),
                    )
                except Exception as ex:
                    router_probe = {"error": str(ex), "method": "mikrotik_routeros_ping", "router_host": source_node["host"]}

                # Optional RouterOS -> RouterOS bandwidth test when target_node is also MikroTik with creds
                if (
                    body.run_btest
                    and target_node
                    and target_node.get("node_type") == "mikrotik"
                    and target_node.get("router_username")
                    and target_node.get("router_password")
                    and source_node["id"] != target_node["id"]
                ):
                    try:
                        btest = _mikrotik_btest_probe(
                            source_node["host"],
                            source_node["router_username"],
                            source_node["router_password"],
                            validated_ip,
                            target_node["router_username"],
                            target_node["router_password"],
                            duration_sec=4,
                        )
                    except Exception as ex:
                        btest = {"supported": False, "error": str(ex)}

            # 3) If target_node itself is a MikroTik with creds and no source_node, also measure Router -> Exchange RTT!
            reverse_probe = None
            if (
                not source_node
                and target_node
                and target_node.get("node_type") == "mikrotik"
                and target_node.get("router_username")
                and target_node.get("router_password")
            ):
                # RouterOS self-check / ping to public anycast (1.1.1.1) or exchange host
                ex_host = request.url.hostname or ""
                try:
                    ex_ip = _validate_target_host(ex_host)
                except Exception:
                    ex_ip = "1.1.1.1"
                try:
                    reverse_probe = _mikrotik_ping_probe(
                        target_node["host"],
                        target_node["router_username"],
                        target_node["router_password"],
                        ex_ip,
                        count=min(8, ping_count),
                        ssh_port=int(target_node.get("port") or 22),
                    )
                    reverse_probe["target"] = ex_ip
                except Exception as ex:
                    reverse_probe = {"error": str(ex), "method": "mikrotik_routeros_ping"}

            primary = router_probe if (router_probe and router_probe.get("received", 0) > 0) else icmp
            return {
                "ok": True,
                "target_ip": validated_ip,
                "target_asn": target_asn,
                "target_label": target_label,
                "source_label": source_node["name"] if source_node else "Exchange Core",
                "primary": primary,
                "exchange_icmp": icmp,
                "tcp_handshake": tcp,
                "router_probe": router_probe,
                "reverse_probe": reverse_probe,
                "btest": btest,
                "measured_at": _utc_now(),
            }

        res = await asyncio.to_thread(_run_probe)

        # Update cached last_rtt_ms & status if probing a registered node
        if target_node and res["exchange_icmp"].get("received", 0) > 0:
            conn = get_conn()
            try:
                conn.execute(
                    "UPDATE speedtest_nodes SET last_rtt_ms=?, status='online', last_heartbeat_at=? WHERE id=?",
                    (res["exchange_icmp"]["avg_ms"], _utc_now(), target_node["id"]),
                )
                conn.commit()
            finally:
                conn.close()

        # Persist probe result in history (scoped to current user when signed in)
        caller = _optional_jwt_user(request)
        caller_uid = int(caller["sub"]) if caller and caller.get("sub") else None
        conn = get_conn()
        try:
            p = res["primary"]
            bt = res.get("btest") or {}
            conn.execute(
                """INSERT INTO speedtest_results
                   (user_id, client_ip, node_id, node_name, target_asn, target_ip, test_mode,
                    download_mbps, upload_mbps, ping_min_ms, ping_avg_ms, ping_max_ms, ping_p95_ms,
                    jitter_ms, packet_loss_pct, ttfb_ms, details_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    caller_uid,
                    ip,
                    target_node["id"] if target_node else None,
                    res["target_label"],
                    target_asn,
                    validated_ip,
                    "router_probe" if source_node else "asn_ip_probe",
                    float(bt.get("download_mbps") or 0.0),
                    float(bt.get("upload_mbps") or 0.0),
                    float(p.get("min_ms") or 0.0),
                    float(p.get("avg_ms") or 0.0),
                    float(p.get("max_ms") or 0.0),
                    float(p.get("p95_ms") or 0.0),
                    float(p.get("jitter_ms") or 0.0),
                    float(p.get("packet_loss_pct") or 0.0),
                    float(res["tcp_handshake"].get("handshake_ms") or 0.0),
                    json.dumps(res),
                ),
            )
            conn.commit()
        finally:
            conn.close()

        return res

    # -----------------------------------------------------------------------
    # 3b. Live Geographic Route Trace (Client -> Hops -> Selected Node)
    # -----------------------------------------------------------------------
    @r.post("/speedtest/route-trace")
    async def speedtest_route_trace(body: RouteTraceIn, request: Request):
        client_ip = _client_ip(request)
        conn = get_conn()
        try:
            _require_enabled(conn, request, check_public=False)
            s = get_settings_dict(conn)
            ix_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX"
            ix_city = s.get("city") or ""
            ix_country = s.get("country") or ""
            ix_asn = int(s.get("ixp_asn") or 0) or None

            target_name = f"{ix_name} Core Fabric"
            target_loc = ", ".join([x for x in [ix_city, ix_country] if x]) or "Exchange Core"
            target_cc = ix_country
            target_asn = ix_asn
            target_host = (body.target_ip or "").strip()

            if body.node_id and body.node_id > 0:
                nrow = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND enabled=1", (body.node_id,)).fetchone()
                if nrow:
                    nd = dict(nrow)
                    target_name = nd["name"]
                    target_loc = nd.get("location") or nd.get("country_code") or target_loc
                    target_cc = nd.get("country_code") or target_cc
                    target_asn = nd.get("asn") or target_asn
                    if not target_host:
                        target_host = nd["host"]
            if not target_host:
                target_host = request.url.hostname or "1.1.1.1"
        finally:
            conn.close()

        t_lat, t_lon = _resolve_coords(target_loc, target_cc, target_name)

        def _do_trace() -> dict[str, Any]:
            validated = ""
            try:
                validated = _validate_target_host(target_host)
            except Exception:
                validated = ""

            raw_hops = _run_traceroute_hops(validated, max_hops=14) if validated else []
            lookup_ips = [client_ip] + ([validated] if validated else []) + [h["ip"] for h in raw_hops]
            geo_map = _geoip_batch_lookup(lookup_ips)

            c_geo = geo_map.get(client_ip) or {}
            c_lat = c_geo.get("lat") or _resolve_coords(ix_city, ix_country, ix_name)[0]
            c_lon = c_geo.get("lon") or _resolve_coords(ix_city, ix_country, ix_name)[1]
            client_info = {
                "ip": client_ip,
                "city": c_geo.get("city") or ix_city or "Your Network",
                "country": c_geo.get("country") or ix_country or "",
                "country_code": c_geo.get("country_code") or ix_country or "",
                "lat": c_lat,
                "lon": c_lon,
                "isp": c_geo.get("isp") or "Client Access Network",
                "asn": c_geo.get("asn") or "",
            }

            t_geo = geo_map.get(validated) or {}
            final_t_lat = t_lat if (target_loc and any(k in f"{target_loc} {target_name}".lower() for k in _CITY_COORDS)) else (t_geo.get("lat") or t_lat)
            final_t_lon = t_lon if (target_loc and any(k in f"{target_loc} {target_name}".lower() for k in _CITY_COORDS)) else (t_geo.get("lon") or t_lon)
            target_info = {
                "ip": validated or target_host,
                "name": target_name,
                "city": target_loc,
                "country": t_geo.get("country") or target_cc,
                "country_code": target_cc or t_geo.get("country_code") or "",
                "lat": final_t_lat,
                "lon": final_t_lon,
                "asn": f"AS{target_asn}" if target_asn else (t_geo.get("asn") or ""),
            }

            enriched_hops = []
            prev_lat, prev_lon = client_info["lat"], client_info["lon"]
            n_raw = max(1, len(raw_hops))
            for idx, h in enumerate(raw_hops):
                g = geo_map.get(h["ip"]) or {}
                frac = (idx + 1) / (n_raw + 1)
                hlat = g.get("lat") if g.get("lat") else round(prev_lat + (final_t_lat - prev_lat) * frac, 4)
                hlon = g.get("lon") if g.get("lon") else round(prev_lon + (final_t_lon - prev_lon) * frac, 4)
                enriched_hops.append({
                    "hop": h["hop"],
                    "ip": h["ip"],
                    "rtt_ms": h["rtt_ms"],
                    "is_private": h["is_private"],
                    "city": g.get("city") or ("Exchange Fabric" if h["is_private"] else ""),
                    "country": g.get("country") or "",
                    "country_code": g.get("country_code") or "",
                    "lat": hlat,
                    "lon": hlon,
                    "isp": g.get("isp") or "",
                    "asn": g.get("asn") or "",
                })
                if g.get("lat"):
                    prev_lat, prev_lon = hlat, hlon

            # If target is same host or traceroute had 0 hops, provide direct fabric hop via ICMP
            if not enriched_hops and validated:
                icmp = _icmp_ping_local(validated, count=3)
                enriched_hops.append({
                    "hop": 1,
                    "ip": validated,
                    "rtt_ms": icmp.get("avg_ms") or 0.8,
                    "is_private": False,
                    "city": target_loc,
                    "country": target_info["country"],
                    "country_code": target_info["country_code"],
                    "lat": final_t_lat,
                    "lon": final_t_lon,
                    "isp": target_name,
                    "asn": target_info["asn"],
                })

            total_rtt = enriched_hops[-1]["rtt_ms"] if enriched_hops else 0.0
            return {
                "ok": True,
                "client": client_info,
                "target": target_info,
                "hops": enriched_hops,
                "total_hops": len(enriched_hops),
                "total_rtt_ms": round(float(total_rtt or 0.0), 2),
                "traced_at": _utc_now(),
            }

        return await asyncio.to_thread(_do_trace)

    # -----------------------------------------------------------------------
    # 4. Result Logging & Strict Per-User Paginated History
    # -----------------------------------------------------------------------
    @r.post("/speedtest/results")
    def save_speedtest_result(body: SpeedtestResultIn, request: Request):
        ip = _client_ip(request)
        caller = _optional_jwt_user(request)
        caller_uid = int(caller["sub"]) if caller and caller.get("sub") else None
        conn = get_conn()
        try:
            _require_enabled(conn, request, check_public=False)
            cur = conn.execute(
                """INSERT INTO speedtest_results
                   (user_id, client_ip, node_id, node_name, target_asn, target_ip, test_mode,
                    download_mbps, upload_mbps, peak_download_mbps, peak_upload_mbps,
                    ping_min_ms, ping_avg_ms, ping_max_ms, ping_p95_ms, jitter_ms,
                    loaded_dl_ping_ms, loaded_ul_ping_ms, bufferbloat_grade, packet_loss_pct,
                    ttfb_ms, streams, payload_mb, details_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    caller_uid,
                    ip,
                    body.node_id,
                    body.node_name[:120],
                    body.target_asn,
                    body.target_ip[:64],
                    body.test_mode[:32],
                    round(body.download_mbps, 2),
                    round(body.upload_mbps, 2),
                    round(body.peak_download_mbps, 2),
                    round(body.peak_upload_mbps, 2),
                    round(body.ping_min_ms, 3),
                    round(body.ping_avg_ms, 3),
                    round(body.ping_max_ms, 3),
                    round(body.ping_p95_ms, 3),
                    round(body.jitter_ms, 3),
                    round(body.loaded_dl_ping_ms, 3),
                    round(body.loaded_ul_ping_ms, 3),
                    body.bufferbloat_grade[:4],
                    round(body.packet_loss_pct, 2),
                    round(body.ttfb_ms, 3),
                    int(body.streams),
                    int(body.payload_mb),
                    json.dumps(body.details or {}),
                ),
            )
            conn.commit()
            return {"ok": True, "id": cur.lastrowid}
        finally:
            conn.close()

    @r.get("/speedtest/history")
    def get_speedtest_history(
        request: Request,
        page: int = Query(1, ge=1),
        page_size: int = Query(10, ge=1, le=100),
        limit: Optional[int] = Query(None, ge=1, le=100),
        scope: str = Query("mine"),
        q: str = Query(""),
    ):
        ip = _client_ip(request)
        caller = _optional_jwt_user(request)
        caller_uid = int(caller["sub"]) if caller and caller.get("sub") else None
        is_admin = bool(caller and str(caller.get("role", "")).lower() in ("admin", "superadmin", "staff"))
        eff_size = int(limit) if limit is not None else int(page_size)
        offset = (page - 1) * eff_size

        conn = get_conn()
        try:
            _require_enabled(conn, request, check_public=False)
            where_parts: list[str] = []
            params: list[Any] = []

            if is_admin and scope == "all":
                eff_scope = "all"
            elif caller_uid is not None:
                where_parts.append("user_id = ?")
                params.append(caller_uid)
                eff_scope = "user"
            else:
                where_parts.append("user_id IS NULL AND client_ip = ?")
                params.append(ip)
                eff_scope = "guest_ip"

            if q.strip():
                like = f"%{q.strip()}%"
                where_parts.append("(node_name LIKE ? OR target_ip LIKE ? OR CAST(COALESCE(target_asn,'') AS TEXT) LIKE ? OR test_mode LIKE ?)")
                params.extend([like, like, like, like])

            where_sql = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""
            total = int(conn.execute(f"SELECT COUNT(*) AS c FROM speedtest_results {where_sql}", params).fetchone()["c"])
            total_pages = max(1, math.ceil(total / eff_size)) if eff_size else 1
            rows = conn.execute(
                f"""SELECT id, user_id, node_name, target_asn, target_ip, test_mode, download_mbps, upload_mbps,
                           peak_download_mbps, peak_upload_mbps, ping_avg_ms, ping_p95_ms, jitter_ms,
                           bufferbloat_grade, packet_loss_pct, ttfb_ms, streams, payload_mb, created_at
                    FROM speedtest_results {where_sql} ORDER BY id DESC LIMIT ? OFFSET ?""",
                params + [eff_size, offset],
            ).fetchall()
            return {
                "results": [dict(x) for x in rows],
                "total": total,
                "page": page,
                "page_size": eff_size,
                "total_pages": total_pages,
                "scope": eff_scope,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 5. Distributed Agent Heartbeat & 1-Line Bash Auto-Installer
    # -----------------------------------------------------------------------
    @r.post("/speedtest/heartbeat")
    async def node_heartbeat(request: Request):
        token = (request.headers.get("x-node-token") or "").strip()
        if not token:
            raise HTTPException(401, "Missing X-Node-Token header.")
        th = _hash_token(token)
        payload: dict[str, Any] = {}
        try:
            payload = await request.json()
        except Exception:
            payload = {}
        uplink_mbps = int(payload.get("uplink_mbps") or 0)
        uplink_iface = str(payload.get("uplink_iface") or "").strip()[:32]
        uplink_auto = 1 if (payload.get("uplink_auto") and uplink_mbps > 0) else 0

        conn = get_conn()
        try:
            row = conn.execute("SELECT id, name, port_speed_mbps FROM speedtest_nodes WHERE api_token_hash=?", (th,)).fetchone()
            if not row:
                raise HTTPException(401, "Invalid speed test node token.")
            if uplink_mbps >= 10:
                conn.execute(
                    "UPDATE speedtest_nodes SET status='online', last_heartbeat_at=?, port_speed_mbps=?, uplink_iface=?, uplink_auto=? WHERE id=?",
                    (_utc_now(), uplink_mbps, uplink_iface, uplink_auto, row["id"]),
                )
            elif uplink_iface:
                conn.execute(
                    "UPDATE speedtest_nodes SET status='online', last_heartbeat_at=?, uplink_iface=? WHERE id=?",
                    (_utc_now(), uplink_iface, row["id"]),
                )
            else:
                conn.execute(
                    "UPDATE speedtest_nodes SET status='online', last_heartbeat_at=? WHERE id=?",
                    (_utc_now(), row["id"]),
                )
            conn.commit()
            return {"ok": True, "node_id": row["id"], "status": "online", "uplink_mbps": uplink_mbps or row["port_speed_mbps"], "uplink_iface": uplink_iface}
        finally:
            conn.close()

    @r.get("/speedtest/agent-install.sh")
    def download_agent_script(request: Request, token: str = Query(..., min_length=16)):
        th = _hash_token(token.strip())
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE api_token_hash=?", (th,)).fetchone()
            if not row:
                raise HTTPException(404, "Invalid or expired Speed Test node token.")
            node = dict(row)
        finally:
            conn.close()
        origin = _origin_from_request(request)
        script = _render_agent_bash_script(origin, node, token.strip())
        return PlainTextResponse(script, media_type="text/x-shellscript; charset=utf-8")

    # -----------------------------------------------------------------------
    # 6. Member Self-Service ASN Speed Test Nodes (/profile)
    # -----------------------------------------------------------------------
    @r.get("/speedtest/my-nodes")
    def list_my_nodes(user=Depends(require_user)):
        conn = get_conn()
        try:
            cfg = _get_st_settings(conn)
            uid = int(user["sub"])
            rows = conn.execute("SELECT * FROM speedtest_nodes WHERE owner_user_id=? ORDER BY id DESC", (uid,)).fetchall()
            return {
                "speedtest_enabled": bool(cfg.get("speedtest_enabled", True)),
                "allow_member_nodes": bool(cfg.get("speedtest_allow_member_nodes", True)),
                "nodes": [_node_public_dict(dict(x)) for x in rows],
            }
        finally:
            conn.close()

    @r.post("/speedtest/my-nodes")
    def create_my_node(body: MemberNodeCreateIn, request: Request, user=Depends(require_user)):
        conn = get_conn()
        try:
            cfg = _get_st_settings(conn)
            if not cfg.get("speedtest_enabled", True) or not cfg.get("speedtest_allow_member_nodes", True):
                raise HTTPException(403, "Member self-hosted Speed Test nodes are disabled by the administrator.")
            uid = int(user["sub"])
            urow = conn.execute("SELECT company_name, active_asn, peeringdb_asns FROM users WHERE id=?", (uid,)).fetchone()
            if not urow:
                raise HTTPException(404, "User not found.")
            count = conn.execute("SELECT COUNT(*) AS c FROM speedtest_nodes WHERE owner_user_id=?", (uid,)).fetchone()["c"]
            if count >= 5:
                raise HTTPException(400, "You can register up to 5 Speed Test nodes per account.")

            raw_token = "oixst_" + secrets.token_urlsafe(28)
            token_hash = _hash_token(raw_token)
            token_preview = raw_token[:12] + "..." + raw_token[-4:]
            asn = body.asn or urow["active_asn"]
            org = body.org_name.strip() or (urow["company_name"] or "")
            host = body.host.strip()
            pub_url = f"{body.scheme}://{host}:{body.port}"

            cur = conn.execute(
                """INSERT INTO speedtest_nodes
                   (name, node_type, asn, org_name, location, country_code, host, port, scheme, public_url,
                    port_speed_mbps, owner_user_id, api_token_hash, token_preview, enabled, is_verified, status, notes)
                   VALUES (?, 'member_agent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'offline', ?)""",
                (
                    body.name.strip(),
                    asn,
                    org,
                    body.location.strip(),
                    body.country_code.strip().upper()[:4],
                    host,
                    int(body.port),
                    body.scheme,
                    pub_url,
                    int(body.port_speed_mbps),
                    uid,
                    token_hash,
                    token_preview,
                    1 if body.enabled else 0,
                    body.notes.strip()[:300],
                ),
            )
            conn.commit()
            origin = _origin_from_request(request)
            install_cmd = f"curl -fsSL '{origin}/api/v1/speedtest/agent-install.sh?token={raw_token}' | sudo bash"
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (cur.lastrowid,)).fetchone()
            return {
                "ok": True,
                "node": _node_public_dict(dict(row)),
                "node_token": raw_token,
                "install_command": install_cmd,
            }
        finally:
            conn.close()

    @r.put("/speedtest/my-nodes/{node_id}")
    def update_my_node(node_id: int, body: NodeUpdateIn, user=Depends(require_user)):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND owner_user_id=?", (node_id, uid)).fetchone()
            if not row:
                raise HTTPException(404, "Speed Test node not found.")
            d = dict(row)
            name = body.name.strip() if body.name is not None else d["name"]
            host = body.host.strip() if body.host is not None else d["host"]
            port = int(body.port) if body.port is not None else int(d["port"])
            scheme = body.scheme if body.scheme is not None else d["scheme"]
            location = body.location.strip() if body.location is not None else d["location"]
            asn = body.asn if body.asn is not None else d["asn"]
            speed = int(body.port_speed_mbps) if body.port_speed_mbps is not None else int(d["port_speed_mbps"])
            enabled = (1 if body.enabled else 0) if body.enabled is not None else int(d["enabled"])
            pub_url = f"{scheme}://{host}:{port}"
            conn.execute(
                """UPDATE speedtest_nodes
                   SET name=?, asn=?, location=?, host=?, port=?, scheme=?, public_url=?, port_speed_mbps=?, enabled=?
                   WHERE id=? AND owner_user_id=?""",
                (name, asn, location, host, port, scheme, pub_url, speed, enabled, node_id, uid),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (node_id,)).fetchone()
            return {"ok": True, "node": _node_public_dict(dict(updated))}
        finally:
            conn.close()

    @r.post("/speedtest/my-nodes/{node_id}/rotate-token")
    def rotate_my_node_token(node_id: int, request: Request, user=Depends(require_user)):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=? AND owner_user_id=?", (node_id, uid)).fetchone()
            if not row:
                raise HTTPException(404, "Speed Test node not found.")
            raw_token = "oixst_" + secrets.token_urlsafe(28)
            conn.execute(
                "UPDATE speedtest_nodes SET api_token_hash=?, token_preview=? WHERE id=?",
                (_hash_token(raw_token), raw_token[:12] + "..." + raw_token[-4:], node_id),
            )
            conn.commit()
            origin = _origin_from_request(request)
            return {
                "ok": True,
                "node_token": raw_token,
                "install_command": f"curl -fsSL '{origin}/api/v1/speedtest/agent-install.sh?token={raw_token}' | sudo bash",
            }
        finally:
            conn.close()

    @r.delete("/speedtest/my-nodes/{node_id}")
    def delete_my_node(node_id: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            cur = conn.execute("DELETE FROM speedtest_nodes WHERE id=? AND owner_user_id=?", (node_id, uid))
            conn.commit()
            if cur.rowcount == 0:
                raise HTTPException(404, "Speed Test node not found.")
            return {"ok": True}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 7. Admin Settings & Full Node Fleet Management
    # -----------------------------------------------------------------------
    @r.get("/admin/speedtest/settings")
    def admin_get_speedtest_settings(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            return {"settings": _get_st_settings(conn)}
        finally:
            conn.close()

    @r.put("/admin/speedtest/settings")
    def admin_update_speedtest_settings(body: SpeedtestSettingsIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            updates = body.model_dump(exclude_none=True)
            for k, v in updates.items():
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (k, json.dumps(v)),
                )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "speedtest.settings.update",
                "settings",
                "speedtest",
                f"Updated Speed Test settings: {', '.join(updates.keys())}",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True, "settings": _get_st_settings(conn)}
        finally:
            conn.close()

    @r.get("/admin/speedtest/nodes")
    def admin_list_nodes(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            rows = conn.execute("SELECT * FROM speedtest_nodes ORDER BY id DESC").fetchall()
            return {"nodes": [_node_public_dict(dict(x)) for x in rows]}
        finally:
            conn.close()

    @r.post("/admin/speedtest/nodes")
    def admin_create_node(body: AdminNodeCreateIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            raw_token = "oixst_" + secrets.token_urlsafe(28)
            token_hash = _hash_token(raw_token)
            token_preview = raw_token[:12] + "..." + raw_token[-4:]
            host = body.host.strip()
            pub_url = f"{body.scheme}://{host}:{body.port}"
            cur = conn.execute(
                """INSERT INTO speedtest_nodes
                   (name, node_type, asn, org_name, location, country_code, host, port, scheme, public_url,
                    port_speed_mbps, owner_user_id, api_token_hash, token_preview, enabled, is_verified, status,
                    router_username, router_password, btest_enabled, notes)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'unknown', ?, ?, ?, ?)""",
                (
                    body.name.strip(),
                    body.node_type,
                    body.asn,
                    body.org_name.strip(),
                    body.location.strip(),
                    body.country_code.strip().upper()[:4],
                    host,
                    int(body.port),
                    body.scheme,
                    pub_url,
                    int(body.port_speed_mbps),
                    token_hash,
                    token_preview,
                    1 if body.enabled else 0,
                    1 if body.is_verified else 0,
                    body.router_username.strip(),
                    body.router_password,
                    1 if body.btest_enabled else 0,
                    body.notes.strip()[:400],
                ),
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "speedtest.node.create",
                "speedtest_node",
                str(cur.lastrowid),
                f"Registered {body.node_type} speedtest node '{body.name}' ({host})",
                _client_ip(request),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (cur.lastrowid,)).fetchone()
            origin = _origin_from_request(request)
            return {
                "ok": True,
                "node": _node_public_dict(dict(row)),
                "node_token": raw_token,
                "install_command": f"curl -fsSL '{origin}/api/v1/speedtest/agent-install.sh?token={raw_token}' | sudo bash",
            }
        finally:
            conn.close()

    @r.put("/admin/speedtest/nodes/{node_id}")
    def admin_update_node(node_id: int, body: NodeUpdateIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (node_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Speed Test node not found.")
            d = dict(row)
            fields = body.model_dump(exclude_none=True)
            for col in ("name", "node_type", "asn", "org_name", "location", "country_code", "host", "port", "scheme", "port_speed_mbps", "router_username", "notes"):
                if col in fields:
                    d[col] = fields[col]
            if "router_password" in fields and fields["router_password"] != "":
                d["router_password"] = fields["router_password"]
            if "enabled" in fields:
                d["enabled"] = 1 if fields["enabled"] else 0
            if "is_verified" in fields:
                d["is_verified"] = 1 if fields["is_verified"] else 0
            if "btest_enabled" in fields:
                d["btest_enabled"] = 1 if fields["btest_enabled"] else 0
            d["public_url"] = f"{d['scheme']}://{d['host']}:{d['port']}"
            conn.execute(
                """UPDATE speedtest_nodes
                   SET name=?, node_type=?, asn=?, org_name=?, location=?, country_code=?, host=?, port=?,
                       scheme=?, public_url=?, port_speed_mbps=?, enabled=?, is_verified=?,
                       router_username=?, router_password=?, btest_enabled=?, notes=?
                   WHERE id=?""",
                (
                    d["name"], d["node_type"], d["asn"], d["org_name"], d["location"], d["country_code"],
                    d["host"], int(d["port"]), d["scheme"], d["public_url"], int(d["port_speed_mbps"]),
                    int(d["enabled"]), int(d["is_verified"]), d["router_username"], d["router_password"],
                    int(d["btest_enabled"]), d["notes"], node_id,
                ),
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "speedtest.node.update",
                "speedtest_node",
                str(node_id),
                f"Updated speedtest node '{d['name']}'",
                _client_ip(request),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (node_id,)).fetchone()
            return {"ok": True, "node": _node_public_dict(dict(updated))}
        finally:
            conn.close()

    @r.delete("/admin/speedtest/nodes/{node_id}")
    def admin_delete_node(node_id: int, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            cur = conn.execute("DELETE FROM speedtest_nodes WHERE id=?", (node_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Speed Test node not found.")
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "speedtest.node.delete",
                "speedtest_node",
                str(node_id),
                f"Deleted speedtest node #{node_id}",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.post("/admin/speedtest/nodes/{node_id}/check")
    async def admin_check_node(node_id: int, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM speedtest_nodes WHERE id=?", (node_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Speed Test node not found.")
            node = dict(row)
        finally:
            conn.close()

        def _check():
            ip_str = _validate_target_host(node["host"])
            icmp = _icmp_ping_local(ip_str, count=5)
            tcp = _tcp_handshake_probe(ip_str, ports=(int(node.get("port") or 22), 22, 8099, 443, 80, 8291))
            ssh_ok = False
            router_identity = ""
            if node.get("node_type") == "mikrotik" and node.get("router_username") and node.get("router_password"):
                try:
                    raw = _mikrotik_ssh_exec(
                        node["host"],
                        node["router_username"],
                        node["router_password"],
                        "/system identity print",
                        port=int(node.get("port") or 22),
                        timeout=8.0,
                    )
                    m = re.search(r"name:\s*(.+)", raw)
                    router_identity = m.group(1).strip() if m else raw.strip()[:80]
                    ssh_ok = True
                except Exception as ex:
                    router_identity = f"SSH error: {ex}"
            agent_health = {}
            if node.get("node_type") == "member_agent":
                for base in _node_upstream_bases(node):
                    try:
                        with urllib.request.urlopen(f"{base}/health", timeout=3.5) as hresp:
                            agent_health = json.loads(hresp.read().decode("utf-8", errors="replace"))
                            if agent_health.get("ok"):
                                break
                    except Exception:
                        continue
            online = (icmp.get("received", 0) > 0) or tcp.get("reachable") or ssh_ok or bool(agent_health.get("ok"))
            return {
                "online": online,
                "icmp": icmp,
                "tcp": tcp,
                "ssh_ok": ssh_ok,
                "router_identity": router_identity,
                "agent_health": agent_health,
            }

        res = await asyncio.to_thread(_check)
        conn = get_conn()
        try:
            ah = res.get("agent_health") or {}
            detected_speed = int(ah.get("uplink_mbps") or 0)
            detected_iface = str(ah.get("uplink_iface") or "").strip()[:32]
            if res["online"]:
                if detected_speed >= 10:
                    conn.execute(
                        "UPDATE speedtest_nodes SET status='online', last_rtt_ms=?, last_heartbeat_at=?, port_speed_mbps=?, uplink_iface=?, uplink_auto=1 WHERE id=?",
                        (res["icmp"].get("avg_ms") or res["tcp"].get("handshake_ms"), _utc_now(), detected_speed, detected_iface, node_id),
                    )
                else:
                    conn.execute(
                        "UPDATE speedtest_nodes SET status='online', last_rtt_ms=?, last_heartbeat_at=? WHERE id=?",
                        (res["icmp"].get("avg_ms") or res["tcp"].get("handshake_ms"), _utc_now(), node_id),
                    )
            else:
                conn.execute(
                    "UPDATE speedtest_nodes SET status='offline' WHERE id=?",
                    (node_id,),
                )
            conn.commit()
        finally:
            conn.close()
        return {"ok": True, **res}

    return r
