#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX — 100% Real Open-Source IXP Platform (Zero Fake/Mock Data)."""
import asyncio
import base64
import datetime
import hashlib
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import urllib.parse
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

import jwt
from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

# Ensure modern web image/icon MIME types are always registered (prevents text/plain + nosniff failures)
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("image/x-icon", ".ico")

from collectors import (
    euroix_fetch_ixp_and_members,
    euroix_search_ixps,
    fetch_manrs_asns,
    peeringdb_fetch_ix_members,
    peeringdb_search_ix,
    poll_mikrotik_rest,
    poll_mikrotik_ssh,
    poll_snmp_sysdescr,
    real_looking_glass_query,
    ripestat_asn_lookup,
    verify_asn_rpki,
)
from config_gen import generate_config, generate_full_rs_config
from database import DATA_DIR, get_conn, get_settings_dict, get_setup_state, init_db, record_audit, set_setting
from enterprise_routes import build_enterprise_router
from cms_builder import build_cms_router
from speedtest_engine import build_speedtest_router
from contracts_engine import build_contracts_router
from ai_orchestrator import build_ai_orchestrator_router
from updater_engine import build_updater_router
from agentic_seo import build_agentic_seo_router, build_ssr_spa_html, invalidate_seo_cache
from seo_pinger import build_seo_pinger_router, daily_seo_ping_loop
from lg_engine import build_lg_router
from statistics_engine import build_statistics_router
from ripestat_suite import build_ripestat_router
from health_check_engine import build_health_check_router
from commerce_core import build_commerce_core_router
from payment_providers import build_payment_providers_router
from ix_provisioning import build_provisioning_router
from dunning_engine import build_dunning_router
from mcp_bridge_v2 import build_mcp_v2_router
from router_fingerprint import (
    ROUTER_VENDORS,
    classify_vendor_text,
    detect_vendor_from_mac,
    normalize_mac,
    probe_mikrotik_peer_macs_and_neighbors,
    resolve_asn_country,
    slugify_member_handle,
)
from notifier import DEFAULT_MAIL_TEMPLATES, emit_notification, render_email_template, send_mail_with_settings
from security_ext import (
    build_otpauth_uri,
    build_peeringdb_auth_url,
    exchange_peeringdb_oauth,
    generate_totp_secret,
    render_qr_svg_data_uri,
    verify_totp,
)
from security_guard import (
    is_ip_captcha_locked,
    record_and_check_flood,
    record_and_check_read_throttle,
    unlock_ip_captcha,
    verify_captcha,
)

SENSITIVE_SWITCH_FIELDS = (
    "mgmt_ip",
    "hostname",
    "snmp_community",
    "snmp_port",
    "api_username",
    "api_port",
    "poll_type",
    "last_error",
)


def _strip_switch_secrets(sw: dict[str, Any], role: str) -> dict[str, Any]:
    if role in ("admin", "staff"):
        return sw
    return {k: v for k, v in sw.items() if k not in SENSITIVE_SWITCH_FIELDS}

SECRET_SETTING_KEYS = {
    "mailtransit_api_key",
    "smtp_pass",
    "ses_smtp_pass",
    "peeringdb_client_secret",
    "notify_webhook_url",
    "ai_api_key",
    "ai_mcp_token",
    "seo_indexnow_key",
    "digital_signature_p12_pass_enc",
    "digital_signature_instance_pass_enc",
}
PRIVATE_ADMIN_SETTING_KEYS = SECRET_SETTING_KEYS | {
    "smtp_host",
    "smtp_port",
    "smtp_user",
    "smtp_security",
    "ses_region",
    "ses_smtp_user",
    "mail_provider",
    "mail_from_email",
    "mailtransit_api_url",
    "notify_emails",
    "notify_email_to",
    "peeringdb_client_id",
    "ai_provider",
    "ai_api_url",
    "ai_model",
    "ai_models",
    "ai_system_prompt",
    "flood_limit_per_min",
}
_OAUTH_STATES: dict[str, float] = {}


def _mask_settings(s: dict[str, Any]) -> dict[str, Any]:
    out = dict(s)
    for sk in SECRET_SETTING_KEYS:
        if sk in out and out[sk]:
            out[sk] = "••••••••"
    return out


def _public_settings(s: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in s.items():
        if k in PRIVATE_ADMIN_SETTING_KEYS:
            continue
        out[k] = v
    return out


def _load_or_create_jwt_secret() -> str:
    env_sec = os.environ.get("OPENIX_JWT_SECRET", "").strip()
    if env_sec:
        return env_sec
    sec_file = DATA_DIR / ".jwt_secret"
    try:
        if sec_file.exists():
            saved = sec_file.read_text(encoding="utf-8").strip()
            if len(saved) >= 32:
                return saved
        generated = secrets.token_urlsafe(48)
        sec_file.write_text(generated, encoding="utf-8")
        try:
            os.chmod(sec_file, 0o600)
        except Exception:
            pass
        return generated
    except Exception:
        return secrets.token_urlsafe(48)


def _req_ip(request: Optional[Request]) -> str:
    if not request:
        return ""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else ""

JWT_SECRET = _load_or_create_jwt_secret()
FRONTEND_DIST = Path(os.environ.get("OPENIX_FRONTEND_DIST", str(Path(__file__).resolve().parent.parent / "frontend" / "dist")))


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    init_db()
    tasks = [
        asyncio.create_task(_background_poller(), name="switch-poller"),
        asyncio.create_task(daily_seo_ping_loop(), name="seo-pinger"),
    ]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(
    lifespan=_lifespan,
    title="OpenIX API",
    description="Open-Source Internet Exchange Point (IXP) Management Platform — Real SNMP, MikroTik, Birdseye/Alice-LG Looking Glass, 4-Tier Statistics, PeeringDB, Admin-Toggleable RIPEstat Suite, IXP Health Check Grade A+, Multi-Tenant Commerce/Virtual POS/Provisioning/MCP v2, Automated LOA PDFs, Ultra-Performance SSR & 4/4 ARD Agentic Search Engine",
    version="5.2.0",
)

app.add_middleware(GZipMiddleware, minimum_size=512, compresslevel=6)
_raw_cors = os.environ.get("OPENIX_CORS_ORIGINS", "").strip()
_cors_origins = [o.strip() for o in _raw_cors.split(",") if o.strip()] if _raw_cors else ["*"]
_cors_allow_creds = _cors_origins != ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=_cors_allow_creds,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With", "X-OpenIX-Tenant"],
)


@app.middleware("http")
async def perf_cache_and_security_headers(request: Request, call_next):
    resp = await call_next(request)
    path = request.url.path
    # Invalidate short SSR/SEO cache automatically when admin writes settings/CMS/members
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and path.startswith("/api/v1/"):
        if any(k in path for k in ("/settings", "/admin/cms", "/members", "/facilities", "/setup", "/branding", "/profile")):
            invalidate_seo_cache()

    if resp.status_code < 400 and "cache-control" not in resp.headers:
        if path.startswith("/assets/"):
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path.startswith(("/slides/", "/flags/", "/brand/", "/api/v1/branding/")) or path in ("/favicon.ico", "/favicon.svg"):
            resp.headers["Cache-Control"] = "public, max-age=2592000, stale-while-revalidate=86400"
        elif path.startswith("/locales/"):
            resp.headers["Cache-Control"] = "public, max-age=86400, stale-while-revalidate=604800"
        elif path.startswith(("/api/v1/public/", "/.well-known/")) or path in ("/ixf-members.json", "/llms.txt", "/llms-full.txt", "/robots.txt", "/sitemap.xml"):
            resp.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"

    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "").split(",")[0].strip().lower()
    raw_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.hostname or "").split(",")[0].strip().lower()
    hostname = raw_host.split("]")[0].lstrip("[") if raw_host.startswith("[") else raw_host.split(":")[0]
    if proto == "https" or hostname in ("localhost", "127.0.0.1"):
        resp.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
    if proto == "https":
        resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload")
    if not path.startswith("/embed/") and not path.startswith("/api/v1/public/embed/"):
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        if "text/html" in (resp.headers.get("content-type") or ""):
            resp.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' ws: wss: https:; frame-src 'self' https:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
            )
            resp.headers.setdefault("Link", "</.well-known/ard.json>; rel=\"ard\"")
    return resp


@app.middleware("http")
async def flood_and_captcha_guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/v1/") and not path.startswith("/api/v1/security/") and not path.startswith("/api/v1/health"):
        xff = request.headers.get("x-forwarded-for", "")
        ip = xff.split(",")[0].strip() if xff else (request.client.host if request.client else "127.0.0.1")
        conn = get_conn()
        is_initial_setup = False
        try:
            s = get_settings_dict(conn)
            enabled = bool(s.get("flood_protection_enabled", True))
            try:
                limit_pm = int(s.get("flood_limit_per_min") or 120)
                if limit_pm < 1:
                    limit_pm = 120
            except (ValueError, TypeError):
                limit_pm = 120
            if path.startswith("/api/v1/setup/"):
                is_initial_setup = not get_setup_state(conn)["setup_completed"]
        finally:
            conn.close()

        if request.method in {"GET", "HEAD", "OPTIONS"}:
            rt = record_and_check_read_throttle(ip, enabled=enabled, limit_per_min=600)
            if rt["throttled"]:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Too many read requests. Please slow down briefly."},
                )
        elif request.method in {"POST", "PUT", "DELETE"} and not is_initial_setup:
            st = record_and_check_flood(ip, enabled=enabled, limit_per_min=limit_pm)
            if st["locked"]:
                cap_tok = request.headers.get("x-captcha-token", "")
                cap_ans = request.headers.get("x-captcha-answer", "")
                if (not cap_tok or not cap_ans) and "application/json" in (request.headers.get("content-type") or "").lower():
                    try:
                        raw_body = await request.body()
                        if raw_body:
                            parsed = json.loads(raw_body.decode("utf-8"))
                            if isinstance(parsed, dict):
                                cap_tok = cap_tok or str(parsed.get("captcha_token") or "")
                                cap_ans = cap_ans or str(parsed.get("captcha_answer") or "")
                    except Exception:
                        pass
                if verify_captcha(cap_tok, cap_ans):
                    unlock_ip_captcha(ip)
                    request.state.captcha_verified = True
                else:
                    return JSONResponse(
                        status_code=429,
                        content={
                            "detail": "Rate limit exceeded. Solve the CAPTCHA challenge to continue.",
                            "captcha_required": True,
                            "lock_remaining_sec": st["remaining_sec"],
                        },
                    )
    resp = await call_next(request)
    if path.startswith("/embed/") or path.startswith("/api/v1/public/embed/"):
        resp.headers["Content-Security-Policy"] = "frame-ancestors *"
        if "x-frame-options" in resp.headers:
            del resp.headers["x-frame-options"]
    return resp


def _hash_password(password: str, salt: Optional[str] = None) -> str:
    s = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), s.encode("utf-8"), 120000).hex()
    return f"pbkdf2${s}${dk}"


def _verify_password(password: str, stored: str) -> bool:
    if not stored.startswith("pbkdf2$"):
        return False
    _, s, expected = stored.split("$", 2)
    return secrets.compare_digest(_hash_password(password, s), stored)


def _issue_token(user: dict) -> str:
    return jwt.encode(
        {
            "sub": str(user["id"]),
            "email": user["email"],
            "role": user["role"],
            "exp": datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=7),
        },
        JWT_SECRET,
        algorithm="HS256",
    )


def require_user(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
) -> dict:
    if x_api_key:
        khash = hashlib.sha256(x_api_key.strip().encode("utf-8")).hexdigest()
        conn = get_conn()
        try:
            row = conn.execute(
                "SELECT k.id, k.user_id, k.scopes, u.email, u.role FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash=?",
                (khash,),
            ).fetchone()
            if row:
                scopes = {s.strip().lower() for s in (row["scopes"] or "read").replace(" ", ",").split(",") if s.strip()}
                if "write" not in scopes and request.method not in ("GET", "HEAD", "OPTIONS"):
                    raise HTTPException(403, "API key is read-only")
                conn.execute("UPDATE api_keys SET last_used_at=? WHERE id=?", (datetime.datetime.now(datetime.timezone.utc).isoformat(), row["id"]))
                conn.commit()
                return {
                    "sub": str(row["user_id"]),
                    "email": row["email"],
                    "role": row["role"],
                    "via": "api_key",
                    "scopes": row["scopes"],
                }
        finally:
            conn.close()
        raise HTTPException(401, "Invalid API key.")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Authentication required.")
    token = authorization[7:].strip()
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except Exception:
        raise HTTPException(401, "Session is invalid or expired.")


def optional_user(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
) -> Optional[dict]:
    """Return authenticated user dict if valid Bearer/API-Key is present, else None (for Dual-Mode public/member endpoints)."""
    if not authorization and not x_api_key:
        return None
    try:
        return require_user(request, authorization, x_api_key)
    except HTTPException:
        return None


def require_admin(user=Depends(require_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(403, "Administrator privileges required.")
    return user


# ---------------------------------------------------------------------------
# Real Switch Poller (MikroTik SSH / MikroTik REST / SNMP v2c)
# ---------------------------------------------------------------------------
def _poll_single_switch_sync(sw: dict) -> dict[str, Any]:
    ptype = (sw.get("poll_type") or "mikrotik_ssh").lower()
    if ptype == "mikrotik_ssh":
        return poll_mikrotik_ssh(sw["mgmt_ip"], sw.get("api_port") or 22, sw.get("api_username") or "", sw.get("api_password") or "")
    if ptype == "mikrotik_rest":
        return poll_mikrotik_rest(sw["mgmt_ip"], sw.get("api_port") or 443, sw.get("api_username") or "", sw.get("api_password") or "")
    return poll_snmp_sysdescr(sw["mgmt_ip"], sw.get("snmp_port") or 161, sw.get("snmp_community") or "public")


def _record_switch_poll(sw_id: int) -> dict[str, Any]:
    conn = get_conn()
    try:
        sw_row = conn.execute("SELECT * FROM switches WHERE id=?", (sw_id,)).fetchone()
        if not sw_row:
            raise HTTPException(404, "Switch not found.")
        sw = dict(sw_row)
        now = datetime.datetime.now(datetime.timezone.utc)
        now_iso = now.isoformat()
        try:
            res = _poll_single_switch_sync(sw)
            ifaces = res.get("interfaces") or []
            members = [dict(r) for r in conn.execute("SELECT id, port_name FROM members WHERE switch_id=?", (sw_id,)).fetchall()]
            port_to_member = {m["port_name"]: m["id"] for m in members if m["port_name"]}

            recorded = 0
            for iface in ifaces:
                pname = iface.get("name") or ""
                if not pname:
                    continue
                in_oct = int(iface.get("in_octets") or 0)
                out_oct = int(iface.get("out_octets") or 0)
                prev = conn.execute(
                    "SELECT ts, in_octets, out_octets FROM traffic_samples WHERE switch_id=? AND port_name=? ORDER BY id DESC LIMIT 1",
                    (sw_id, pname),
                ).fetchone()
                in_bps = float(iface.get("in_bps") or 0.0)
                out_bps = float(iface.get("out_bps") or 0.0)
                if prev:
                    prev_ts = datetime.datetime.fromisoformat(prev["ts"])
                    dt = max(1.0, (now - prev_ts).total_seconds())
                    if in_oct >= prev["in_octets"] and (in_oct - prev["in_octets"]) > 0:
                        in_bps = round(((in_oct - prev["in_octets"]) * 8.0) / dt, 2)
                    if out_oct >= prev["out_octets"] and (out_oct - prev["out_octets"]) > 0:
                        out_bps = round(((out_oct - prev["out_octets"]) * 8.0) / dt, 2)
                conn.execute(
                    """INSERT INTO traffic_samples (ts, switch_id, member_id, port_name, in_octets, out_octets, in_bps, out_bps, oper_status)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (now_iso, sw_id, port_to_member.get(pname), pname, in_oct, out_oct, in_bps, out_bps, iface.get("oper_status", "up")),
                )
                recorded += 1

            prev_status = sw.get("status") or "pending"
            conn.execute(
                "UPDATE switches SET status='online', last_poll_at=?, last_error='' WHERE id=?",
                (now_iso, sw_id),
            )
            conn.commit()
            if prev_status == "error":
                emit_notification(
                    conn,
                    "uptime",
                    "success",
                    f"Switch Recovered: {sw['name']}",
                    f"Switch {sw['name']} ({sw['mgmt_ip']}) is back online. {recorded} interfaces polled.",
                    {"switch_id": sw_id, "mgmt_ip": sw["mgmt_ip"]},
                )
            return {"ok": True, "identity": res.get("identity", ""), "interfaces_recorded": recorded, "polled_at": now_iso}
        except Exception as exc:
            err_msg = str(exc)[:300]
            prev_status = sw.get("status") or "pending"
            conn.execute(
                "UPDATE switches SET status='error', last_poll_at=?, last_error=? WHERE id=?",
                (now_iso, err_msg, sw_id),
            )
            conn.commit()
            if prev_status != "error":
                emit_notification(
                    conn,
                    "uptime",
                    "critical",
                    f"Switch Unreachable: {sw['name']}",
                    f"Switch {sw['name']} ({sw['mgmt_ip']}) failed polling: {err_msg}",
                    {"switch_id": sw_id, "mgmt_ip": sw["mgmt_ip"], "error": err_msg},
                )
            return {"ok": False, "error": err_msg, "polled_at": now_iso}
    finally:
        conn.close()


async def _background_poller() -> None:
    while True:
        await asyncio.sleep(30)
        try:
            conn = get_conn()
            sw_ids = [r["id"] for r in conn.execute("SELECT id FROM switches").fetchall()]
            conn.close()
            for sw_id in sw_ids:
                await asyncio.to_thread(_record_switch_poll, sw_id)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Real Time-Series Query (STRICTLY from real traffic_samples — ZERO fake data!)
# ---------------------------------------------------------------------------
def _query_real_traffic(conn, scope: str, target_id: int, time_range: str) -> dict[str, Any]:
    now = datetime.datetime.now(datetime.timezone.utc)
    delta_map = {"24h": 1, "7d": 7, "30d": 30, "1y": 365}
    since = (now - datetime.timedelta(days=delta_map.get(time_range, 1))).isoformat()

    if scope == "member":
        where_sql = "member_id=? AND ts >= ? AND LOWER(port_name) != 'lo'"
        params: tuple[Any, ...] = (target_id, since)
    elif scope == "switch":
        has_assigned = conn.execute(
            "SELECT 1 FROM traffic_samples WHERE switch_id=? AND ts >= ? AND member_id IS NOT NULL AND LOWER(port_name) != 'lo' LIMIT 1",
            (target_id, since),
        ).fetchone()
        if has_assigned:
            where_sql = "switch_id=? AND ts >= ? AND member_id IS NOT NULL AND LOWER(port_name) != 'lo'"
        else:
            has_phys = conn.execute(
                "SELECT 1 FROM traffic_samples WHERE switch_id=? AND ts >= ? AND LOWER(port_name) != 'lo' AND LOWER(port_name) NOT LIKE 'bridge%' AND (in_bps > 0 OR out_bps > 0) LIMIT 1",
                (target_id, since),
            ).fetchone()
            if has_phys:
                where_sql = "switch_id=? AND ts >= ? AND LOWER(port_name) != 'lo' AND LOWER(port_name) NOT LIKE 'bridge%'"
            else:
                where_sql = "switch_id=? AND ts >= ? AND LOWER(port_name) != 'lo'"
        params = (target_id, since)
    else:
        has_assigned = conn.execute(
            "SELECT 1 FROM traffic_samples WHERE ts >= ? AND member_id IS NOT NULL AND LOWER(port_name) != 'lo' LIMIT 1",
            (since,),
        ).fetchone()
        if has_assigned:
            where_sql = "ts >= ? AND member_id IS NOT NULL AND LOWER(port_name) != 'lo'"
        else:
            has_phys = conn.execute(
                "SELECT 1 FROM traffic_samples WHERE ts >= ? AND LOWER(port_name) != 'lo' AND LOWER(port_name) NOT LIKE 'bridge%' AND (in_bps > 0 OR out_bps > 0) LIMIT 1",
                (since,),
            ).fetchone()
            if has_phys:
                where_sql = "ts >= ? AND LOWER(port_name) != 'lo' AND LOWER(port_name) NOT LIKE 'bridge%'"
            else:
                where_sql = "ts >= ? AND LOWER(port_name) != 'lo'"
        params = (since,)

    # Two-level aggregation: AVG per (bucket, switch_id, port_name) first to prevent double-counting 30s polls, then SUM across ports
    rows = conn.execute(
        f"""SELECT bucket, SUM(avg_in) AS in_bps, SUM(avg_out) AS out_bps
            FROM (
                SELECT substr(ts, 1, 16) AS bucket, switch_id, port_name,
                       AVG(in_bps) AS avg_in, AVG(out_bps) AS avg_out
                FROM traffic_samples
                WHERE {where_sql}
                GROUP BY bucket, switch_id, port_name
            )
            GROUP BY bucket ORDER BY bucket ASC""",
        params,
    ).fetchall()

    if not rows:
        return {
            "scope": scope,
            "target_id": target_id,
            "range": time_range,
            "has_real_data": False,
            "sample_count": 0,
            "current_in_bps": 0.0,
            "current_out_bps": 0.0,
            "peak_in_bps": 0.0,
            "peak_out_bps": 0.0,
            "avg_in_bps": 0.0,
            "avg_out_bps": 0.0,
            "p95_in_bps": 0.0,
            "p95_out_bps": 0.0,
            "current_in_gbps": 0.0,
            "current_out_gbps": 0.0,
            "peak_in_gbps": 0.0,
            "peak_out_gbps": 0.0,
            "avg_in_gbps": 0.0,
            "avg_out_gbps": 0.0,
            "p95_in_gbps": 0.0,
            "p95_out_gbps": 0.0,
            "series": [],
        }

    series = []
    in_bps_vals = []
    out_bps_vals = []
    in_vals = []
    out_vals = []
    for r in rows:
        ib = round(float(r["in_bps"] or 0.0), 2)
        ob = round(float(r["out_bps"] or 0.0), 2)
        ig = round(ib / 1e9, 4)
        og = round(ob / 1e9, 4)
        in_bps_vals.append(ib)
        out_bps_vals.append(ob)
        in_vals.append(ig)
        out_vals.append(og)
        series.append({
            "time": r["bucket"][11:16] if time_range == "24h" else r["bucket"][5:16],
            "ts": r["bucket"],
            "in_bps": ib,
            "out_bps": ob,
            "in_gbps": ig,
            "out_gbps": og,
            "total_gbps": round(ig + og, 4),
        })

    s_in_bps = sorted(in_bps_vals)
    s_out_bps = sorted(out_bps_vals)
    s_in = sorted(in_vals)
    s_out = sorted(out_vals)
    p95_i = min(len(s_in) - 1, int(len(s_in) * 0.95))
    return {
        "scope": scope,
        "target_id": target_id,
        "range": time_range,
        "has_real_data": True,
        "sample_count": len(series),
        "current_in_bps": in_bps_vals[-1],
        "current_out_bps": out_bps_vals[-1],
        "peak_in_bps": max(in_bps_vals),
        "peak_out_bps": max(out_bps_vals),
        "avg_in_bps": round(sum(in_bps_vals) / len(in_bps_vals), 2),
        "avg_out_bps": round(sum(out_bps_vals) / len(out_bps_vals), 2),
        "p95_in_bps": s_in_bps[p95_i],
        "p95_out_bps": s_out_bps[p95_i],
        "current_in_gbps": in_vals[-1],
        "current_out_gbps": out_vals[-1],
        "peak_in_gbps": max(in_vals),
        "peak_out_gbps": max(out_vals),
        "avg_in_gbps": round(sum(in_vals) / len(in_vals), 4),
        "avg_out_gbps": round(sum(out_vals) / len(out_vals), 4),
        "p95_in_gbps": s_in[p95_i],
        "p95_out_gbps": s_out[p95_i],
        "series": series,
    }


# ---------------------------------------------------------------------------
# Health, Real Setup Wizard & Auth
# ---------------------------------------------------------------------------
_EMAIL_SIMPLE_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
_ADMIN_LOGIN_PATH_RE = re.compile(r"^/[a-zA-Z0-9][a-zA-Z0-9/_-]{1,63}$")
_RESERVED_ADMIN_LOGIN_PATHS = {
    "/",
    "/login",
    "/register",
    "/setup",
    "/admin",
    "/portal",
    "/api",
    "/assets",
    "/2fa",
    "/forgot-password",
    "/legal",
    "/docs",
    "/p",
    "/u",
    "/embed",
    "/lg",
    "/statistics",
    "/looking-glass",
    "/peering-matrix",
    "/health-check",
    "/store",
    "/contracts",
}


def _validate_admin_login_path(path: str) -> str:
    p = (path or "").strip()
    if "//" in p or "?" in p or "#" in p or any(ch.isspace() for ch in p):
        raise ValueError("admin_login_path cannot contain '//', '?', '#', or whitespace.")
    if not p.startswith("/"):
        raise ValueError("admin_login_path must start with '/'.")
    if len(p) > 1:
        p = p.rstrip("/")
    if not _ADMIN_LOGIN_PATH_RE.match(p):
        raise ValueError("admin_login_path must match ^/[a-zA-Z0-9][a-zA-Z0-9/_-]{1,63}$.")
    low = p.lower()
    if low in _RESERVED_ADMIN_LOGIN_PATHS or low.startswith("/admin/") or low.startswith("/api/"):
        raise ValueError(f"admin_login_path '{p}' conflicts with a reserved route.")
    return p


def _validate_http_url(val: str, field_name: str, allow_relative: bool = False) -> str:
    v = (val or "").strip()
    if not v:
        return ""
    if any(ch.isspace() for ch in v):
        raise ValueError(f"{field_name} cannot contain whitespace.")
    low = v.lower()
    if low.startswith(("javascript:", "data:", "vbscript:", "file:")):
        raise ValueError(f"{field_name} contains a disallowed URL scheme.")
    if allow_relative and v.startswith("/") and not v.startswith("//"):
        return v
    if "://" not in v:
        if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", v) and not re.match(r"^[a-zA-Z0-9.-]+:\d+(/.*)?$", v):
            raise ValueError(f"{field_name} must be an http:// or https:// URL.")
        v = f"https://{v}"
    parsed = urllib.parse.urlparse(v)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError(f"{field_name} must be a valid http(s):// URL.")
    return v


def _validate_opt_cidr(val: str, family: int, field_name: str) -> str:
    v = (val or "").strip()
    if not v:
        return ""
    if "/" not in v:
        raise ValueError(f"{field_name} must include a CIDR prefix length (e.g. /24 or /64).")
    try:
        if family == 4:
            ipaddress.IPv4Network(v, strict=False)
        else:
            ipaddress.IPv6Network(v, strict=False)
    except ValueError as exc:
        raise ValueError(f"Invalid IPv{family} CIDR for {field_name}: {exc}")
    return v


def _validate_opt_ip(val: str, family: int, field_name: str) -> str:
    v = (val or "").strip()
    if not v:
        return ""
    try:
        if family == 4:
            ipaddress.IPv4Address(v)
        else:
            ipaddress.IPv6Address(v)
    except ValueError as exc:
        raise ValueError(f"Invalid IPv{family} address for {field_name}: {exc}")
    return v


class SetupCompleteIn(BaseModel):
    admin_email: str
    admin_name: str
    admin_password: str = Field(..., min_length=6)
    ixp_name: str
    ixp_shortname: str
    ixf_id: int = Field(0, ge=0)
    peeringdb_ix_id: int = Field(0, ge=0)
    ixp_asn: int = Field(..., ge=1, le=4294967295)
    country: str = ""
    city: str = ""
    peering_lan_v4: str = ""
    peering_lan_v6: str = ""
    vlan_id: int = Field(100, ge=1, le=4094)
    rs1_ipv4: str = ""
    rs1_ipv6: str = ""
    rs2_ipv4: str = ""
    rs2_ipv6: str = ""
    birdseye_url: str = ""
    website: str = ""
    noc_email: str = ""
    noc_phone: str = ""
    powered_by_osnet: bool = False
    theme_layout: str = "mega-menu"
    color_mode: str = "light"
    auth_theme: str = "follow_site"
    auth_layout: str = "split-left"
    mail_template_theme: str = "follow_site"
    logo_light_url: str = ""
    logo_dark_url: str = ""
    favicon_url: str = ""
    require_2fa: bool = False
    admin_login_path: str = "/admin-login"
    abuse_email: str = ""
    peeringdb_client_id: str = ""
    peeringdb_client_secret: str = ""
    peeringdb_redirect_uri: str = ""
    peeringdb_oauth_enabled: bool = True
    peeringdb_only_register: bool = True
    ixp_legal_name: str = ""
    ixp_tax_id: str = ""
    ixp_registered_address: str = ""
    ixp_signatory_name: str = ""
    ixp_signatory_title: str = "Exchange Director"
    ixp_jurisdiction: str = "European Union / Local Jurisdiction"

    @field_validator("admin_name", "ixp_name", "ixp_shortname")
    @classmethod
    def _v_non_empty_text(cls, v: str) -> str:
        s = (v or "").strip()
        if not s:
            raise ValueError("Field cannot be empty.")
        return s

    @field_validator("admin_email")
    @classmethod
    def _v_admin_email(cls, v: str) -> str:
        s = (v or "").strip().lower()
        if not _EMAIL_SIMPLE_RE.match(s):
            raise ValueError("Valid administrator email address is required.")
        return s

    @field_validator("admin_password")
    @classmethod
    def _v_admin_password(cls, v: str) -> str:
        if not v or len(v.strip()) < 6:
            raise ValueError("Administrator password must be at least 6 non-whitespace characters.")
        return v

    @field_validator("peering_lan_v4")
    @classmethod
    def _v_lan_v4(cls, v: str) -> str:
        return _validate_opt_cidr(v, 4, "peering_lan_v4")

    @field_validator("peering_lan_v6")
    @classmethod
    def _v_lan_v6(cls, v: str) -> str:
        return _validate_opt_cidr(v, 6, "peering_lan_v6")

    @field_validator("rs1_ipv4", "rs2_ipv4")
    @classmethod
    def _v_rs_v4(cls, v: str) -> str:
        return _validate_opt_ip(v, 4, "route_server_ipv4")

    @field_validator("rs1_ipv6", "rs2_ipv6")
    @classmethod
    def _v_rs_v6(cls, v: str) -> str:
        return _validate_opt_ip(v, 6, "route_server_ipv6")

    @field_validator("website", "birdseye_url", "peeringdb_redirect_uri")
    @classmethod
    def _v_http_urls(cls, v: str) -> str:
        return _validate_http_url(v, "url", allow_relative=False)

    @field_validator("logo_light_url", "logo_dark_url", "favicon_url")
    @classmethod
    def _v_asset_urls(cls, v: str) -> str:
        return _validate_http_url(v, "asset_url", allow_relative=True)

    @field_validator("admin_login_path")
    @classmethod
    def _v_admin_login_path(cls, v: str) -> str:
        return _validate_admin_login_path(v)


class LoginIn(BaseModel):
    email: str = ""
    username: str = ""
    password: str
    totp_code: str = ""
    captcha_token: str = ""
    captcha_answer: str = ""
    admin_portal: bool = False


class RegisterIn(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str
    password: str = Field(..., min_length=6)


class ForgotPasswordIn(BaseModel):
    email: str


class ResetPasswordIn(BaseModel):
    email: str
    code: str
    new_password: str = Field(..., min_length=6)


class TotpVerifyIn(BaseModel):
    code: str


class MailTestIn(BaseModel):
    to_email: str


class SettingsUpdateIn(BaseModel):
    ixp_name: Optional[str] = None
    ixp_shortname: Optional[str] = None
    ixf_id: Optional[int] = Field(default=None, ge=0)
    peeringdb_ix_id: Optional[int] = Field(default=None, ge=0)
    ixp_asn: Optional[int] = Field(default=None, ge=1, le=4294967295)
    country: Optional[str] = None
    city: Optional[str] = None
    peering_lan_v4: Optional[str] = None
    peering_lan_v6: Optional[str] = None
    vlan_id: Optional[int] = Field(default=None, ge=1, le=4094)
    rs1_ipv4: Optional[str] = None
    rs1_ipv6: Optional[str] = None
    rs2_ipv4: Optional[str] = None
    rs2_ipv6: Optional[str] = None
    birdseye_url: Optional[str] = None
    website: Optional[str] = None
    site_title: Optional[str] = None
    meta_description: Optional[str] = None
    meta_keywords: Optional[str] = None
    og_image_url: Optional[str] = None
    noc_email: Optional[str] = None
    abuse_email: Optional[str] = None
    noc_phone: Optional[str] = None
    powered_by_osnet: Optional[bool] = None
    # Legal Entity & Contract Signatory
    ixp_legal_name: Optional[str] = None
    ixp_tax_id: Optional[str] = None
    ixp_registered_address: Optional[str] = None
    ixp_signatory_name: Optional[str] = None
    ixp_signatory_title: Optional[str] = None
    ixp_jurisdiction: Optional[str] = None
    # Theme, Branding & Logos
    theme_layout: Optional[str] = None  # mega-menu | sidebar-classic | header-topbar | compact-rail
    color_mode: Optional[str] = None    # light | dark
    auth_theme: Optional[str] = None    # follow_site | sidebar-classic | header-topbar | mega-menu | compact-rail
    auth_layout: Optional[str] = None   # split-left | split-right | centered
    mail_template_theme: Optional[str] = None  # follow_site | sidebar-classic | header-topbar | mega-menu | compact-rail
    logo_light_url: Optional[str] = None
    logo_dark_url: Optional[str] = None
    favicon_url: Optional[str] = None
    # Customizable Email Templates (All 13 Communication Channels)
    tpl_welcome_subject: Optional[str] = None
    tpl_welcome_body: Optional[str] = None
    tpl_reset_subject: Optional[str] = None
    tpl_reset_body: Optional[str] = None
    tpl_twofa_subject: Optional[str] = None
    tpl_twofa_body: Optional[str] = None
    tpl_uptime_subject: Optional[str] = None
    tpl_uptime_body: Optional[str] = None
    tpl_peering_subject: Optional[str] = None
    tpl_peering_body: Optional[str] = None
    tpl_ticket_subject: Optional[str] = None
    tpl_ticket_body: Optional[str] = None
    tpl_invoice_subject: Optional[str] = None
    tpl_invoice_body: Optional[str] = None
    tpl_payment_subject: Optional[str] = None
    tpl_payment_body: Optional[str] = None
    tpl_dunning_subject: Optional[str] = None
    tpl_dunning_body: Optional[str] = None
    tpl_contract_subject: Optional[str] = None
    tpl_contract_body: Optional[str] = None
    tpl_provisioning_subject: Optional[str] = None
    tpl_provisioning_body: Optional[str] = None
    tpl_security_subject: Optional[str] = None
    tpl_security_body: Optional[str] = None
    tpl_announcement_subject: Optional[str] = None
    tpl_announcement_body: Optional[str] = None
    # Mail / SMTP integrations
    mail_provider: Optional[str] = None  # none | mailtransit_api | mailtransit_smtp | smtp | google_smtp | amazon_ses
    mail_from_name: Optional[str] = None
    mail_from_email: Optional[str] = None
    mailtransit_api_url: Optional[str] = None
    mailtransit_api_key: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = Field(default=None, ge=1, le=65535)
    smtp_user: Optional[str] = None
    smtp_pass: Optional[str] = None
    smtp_security: Optional[str] = None  # starttls | ssl | none
    ses_region: Optional[str] = None
    ses_smtp_user: Optional[str] = None
    ses_smtp_pass: Optional[str] = None
    # PeeringDB OAuth2
    peeringdb_oauth_enabled: Optional[bool] = None
    peeringdb_client_id: Optional[str] = None
    peeringdb_client_secret: Optional[str] = None
    peeringdb_redirect_uri: Optional[str] = None
    # Security / 2FA policy
    require_2fa: Optional[bool] = None
    admin_login_path: Optional[str] = None
    login_captcha_enabled: Optional[bool] = None
    flood_protection_enabled: Optional[bool] = None
    flood_limit_per_min: Optional[int] = Field(default=None, ge=20, le=10000)
    peeringdb_only_register: Optional[bool] = None
    active_member_only_login: Optional[bool] = None
    # AS112 Sink Service (Health Check Grade A+)
    as112_enabled: Optional[bool] = None
    as112_ipv4: Optional[str] = None
    as112_ipv6: Optional[str] = None
    # MANRS & Euro-IX Member Badges
    is_manrs_member: Optional[bool] = None
    manrs_url: Optional[str] = None
    is_euroix_member: Optional[bool] = None
    euroix_url: Optional[str] = None
    # AI Assistant Integration
    ai_provider: Optional[str] = None
    ai_api_url: Optional[str] = None
    ai_api_key: Optional[str] = None
    ai_model: Optional[str] = None
    ai_models: Optional[list[str]] = None
    # Policies
    policy_peering: Optional[str] = None
    policy_user: Optional[str] = None
    policy_service: Optional[str] = None
    policy_membership: Optional[str] = None
    policy_deletion: Optional[str] = None
    # Uptime & Peering Notifications
    notify_uptime: Optional[bool] = None
    notify_peering: Optional[bool] = None
    notify_security: Optional[bool] = None
    notify_email_enabled: Optional[bool] = None
    notify_emails: Optional[str] = None
    notify_webhook_enabled: Optional[bool] = None
    notify_webhook_url: Optional[str] = None

    @field_validator("admin_login_path")
    @classmethod
    def _v_opt_admin_login_path(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_admin_login_path(v)

    @field_validator("peering_lan_v4")
    @classmethod
    def _v_opt_lan_v4(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_opt_cidr(v, 4, "peering_lan_v4")

    @field_validator("peering_lan_v6")
    @classmethod
    def _v_opt_lan_v6(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_opt_cidr(v, 6, "peering_lan_v6")

    @field_validator("rs1_ipv4", "rs2_ipv4")
    @classmethod
    def _v_opt_rs_v4(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_opt_ip(v, 4, "route_server_ipv4")

    @field_validator("rs1_ipv6", "rs2_ipv6")
    @classmethod
    def _v_opt_rs_v6(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_opt_ip(v, 6, "route_server_ipv6")

    @field_validator("website", "birdseye_url", "peeringdb_redirect_uri", "manrs_url", "euroix_url")
    @classmethod
    def _v_opt_http_urls(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_http_url(v, "url", allow_relative=False)

    @field_validator("og_image_url", "logo_light_url", "logo_dark_url", "favicon_url")
    @classmethod
    def _v_opt_asset_urls(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _validate_http_url(v, "asset_url", allow_relative=True)


@app.api_route("/api/v1/health", methods=["GET", "HEAD"])
def health():
    return {"ok": True, "service": "openix", "version": "5.2.0", "mode": "real-production"}


@app.get("/api/v1/security/status")
def get_security_status_v5(request: Request):
    ip = _req_ip(request) or "127.0.0.1"
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        lock_rem = is_ip_captcha_locked(ip)
        return {
            "flood_locked": lock_rem > 0,
            "lock_remaining_sec": lock_rem,
            "login_captcha_enabled": bool(s.get("login_captcha_enabled", True)),
            "flood_protection_enabled": bool(s.get("flood_protection_enabled", True)),
            "peeringdb_only_register": bool(s.get("peeringdb_only_register", True)),
            "active_member_only_login": bool(s.get("active_member_only_login", False)),
        }
    finally:
        conn.close()


def _has_active_ix_service(conn, asns: list[int], email: str = "") -> Optional[dict]:
    """Check if any ASN in `asns` or `email` matches an active member in `members`."""
    clean_asns: list[int] = []
    for a in asns or []:
        try:
            ai = int(a)
            if ai > 0 and ai not in clean_asns:
                clean_asns.append(ai)
        except Exception:
            continue
    if clean_asns:
        ph = ",".join("?" for _ in clean_asns)
        row = conn.execute(
            f"SELECT * FROM members WHERE LOWER(status) = 'active' AND asn IN ({ph}) ORDER BY id ASC LIMIT 1",
            clean_asns,
        ).fetchone()
        if row:
            return dict(row)
    clean_email = (email or "").strip().lower()
    if clean_email and "@" in clean_email:
        row = conn.execute(
            "SELECT * FROM members WHERE LOWER(status) = 'active' AND LOWER(TRIM(noc_email)) = LOWER(?) ORDER BY id ASC LIMIT 1",
            (clean_email,),
        ).fetchone()
        if row:
            return dict(row)
    return None


def _build_asn_username(conn, asn: int, fallback: str = "", exclude_user_id: Optional[int] = None) -> str:
    """Generate canonical lowercase ASN username `as{asn}` (e.g. `as212513`), resolving duplicates with `_2`, `_3`..."""
    try:
        asn_int = int(asn or 0)
    except Exception:
        asn_int = 0
    if asn_int > 0:
        base = f"as{asn_int}"
    else:
        clean_fb = re.sub(r"[^a-z0-9._-]+", "", (fallback or "").strip().lower())
        if not clean_fb:
            return ""
        base = clean_fb[:40]
    cand = base
    n = 2
    while True:
        if exclude_user_id is not None:
            hit = conn.execute(
                "SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1",
                (cand, int(exclude_user_id)),
            ).fetchone()
        else:
            hit = conn.execute(
                "SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
                (cand,),
            ).fetchone()
        if not hit:
            return cand
        cand = f"{base}_{n}"
        n += 1


@app.get("/api/v1/setup/status")
def setup_status():
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        st = get_setup_state(conn)
        return {
            "setup_completed": st["setup_completed"],
            "has_admin": st["has_admin"],
            "admin_login_path": (s.get("admin_login_path") or "/admin-login").strip() or "/admin-login",
        }
    finally:
        conn.close()


@app.post("/api/v1/setup/complete")
def setup_complete(body: SetupCompleteIn, request: Request):
    conn = get_conn()
    conn.isolation_level = None
    in_tx = False
    try:
        conn.execute("BEGIN IMMEDIATE")
        in_tx = True
        st = get_setup_state(conn)
        if st["has_admin"] or st["setup_flag"]:
            conn.execute("ROLLBACK")
            in_tx = False
            raise HTTPException(
                403,
                "Setup is permanently locked after initial installation. Please sign in as administrator.",
            )

        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        admin_email = body.admin_email.strip().lower()
        admin_name = body.admin_name.strip()
        pw_hash = _hash_password(body.admin_password)
        cur = conn.execute(
            "INSERT INTO users (email, full_name, role, password_hash, created_at) VALUES (?, ?, 'admin', ?, ?)",
            (admin_email, admin_name, pw_hash, now),
        )
        user_id = cur.lastrowid

        cfg = body.model_dump(exclude={"admin_email", "admin_name", "admin_password"})
        # Clean whitespace on optional text fields and preserve legal defaults
        for tk in (
            "country", "city", "noc_email", "abuse_email", "noc_phone",
            "peeringdb_client_id", "peeringdb_client_secret", "peeringdb_redirect_uri",
            "ixp_legal_name", "ixp_tax_id", "ixp_registered_address", "ixp_signatory_name",
        ):
            if isinstance(cfg.get(tk), str):
                cfg[tk] = cfg[tk].strip()
        cfg["ixp_signatory_title"] = (cfg.get("ixp_signatory_title") or "").strip() or "Exchange Director"
        cfg["ixp_jurisdiction"] = (cfg.get("ixp_jurisdiction") or "").strip() or "European Union / Local Jurisdiction"

        # Server-side deferPeeringDb guard: never allow registration deadlock without OAuth credentials
        if not (cfg.get("peeringdb_client_id") and cfg.get("peeringdb_client_secret")):
            cfg["peeringdb_oauth_enabled"] = False
            cfg["peeringdb_only_register"] = False

        cfg["setup_completed"] = True
        for k, v in cfg.items():
            set_setting(conn, k, v)

        # Create primary VLAN row in `vlans` if empty
        if conn.execute("SELECT COUNT(*) AS c FROM vlans").fetchone()["c"] == 0:
            conn.execute(
                """INSERT INTO vlans (name, vlan_tag, ipv4_prefix, ipv6_prefix, is_private, notes, created_at)
                   VALUES (?, ?, ?, ?, 0, ?, ?)""",
                (
                    f"{cfg['ixp_shortname']} Public Peering LAN",
                    int(cfg.get("vlan_id") or 100),
                    cfg.get("peering_lan_v4") or "",
                    cfg.get("peering_lan_v6") or "",
                    "Primary Peering LAN (created during initial setup)",
                    now,
                ),
            )

        conn.execute("COMMIT")
        in_tx = False
        conn.isolation_level = ""

        # Refresh/re-seed default CMS home page & config with newly saved IXP brand & color_mode if never customized
        try:
            from cms_builder import (
                build_default_design,
                build_default_footer,
                build_default_home_layout,
                build_default_navigation,
                init_cms_tables,
            )
            init_cms_tables()
            saved_s = get_settings_dict(conn)
            cms_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            page_rows = conn.execute("SELECT id, slug, created_at, updated_at FROM cms_pages").fetchall()
            cms_customized = False
            if len(page_rows) > 1:
                cms_customized = True
            elif len(page_rows) == 1:
                pr = page_rows[0]
                if pr["slug"] != "home" or pr["created_at"] != pr["updated_at"]:
                    cms_customized = True
            if not cms_customized:
                new_layout = build_default_home_layout(saved_s)
                seo_t = (saved_s.get("site_title") or saved_s.get("ixp_name") or "OpenIX").strip()
                seo_d = (saved_s.get("meta_description") or "").strip()
                if len(page_rows) == 1:
                    conn.execute(
                        "UPDATE cms_pages SET seo_title=?, seo_description=?, layout_json=?, created_at=?, updated_at=? WHERE id=?",
                        (seo_t, seo_d, json.dumps(new_layout, ensure_ascii=False), cms_now, cms_now, page_rows[0]["id"]),
                    )
                else:
                    conn.execute(
                        """INSERT INTO cms_pages (slug, title, is_homepage, is_published, seo_title, seo_description, layout_json, translations_json, created_at, updated_at)
                           VALUES ('home', 'Homepage', 1, 1, ?, ?, ?, '{}', ?, ?)""",
                        (seo_t, seo_d, json.dumps(new_layout, ensure_ascii=False), cms_now, cms_now),
                    )
                design_obj = build_default_design()
                if saved_s.get("color_mode") in ("light", "dark"):
                    design_obj["default_color_mode"] = saved_s["color_mode"]
                for ckey, cval in (
                    ("design", design_obj),
                    ("navigation", build_default_navigation(saved_s)),
                    ("footer", build_default_footer(saved_s)),
                ):
                    conn.execute(
                        "INSERT INTO cms_config (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at",
                        (ckey, json.dumps(cval, ensure_ascii=False), cms_now),
                    )
                conn.commit()
        except Exception:
            pass

        record_audit(
            conn,
            admin_email,
            "admin",
            "setup.complete",
            "system",
            user_id,
            f"Completed initial OpenIX setup for {cfg['ixp_name']} ({cfg['ixp_shortname']}, AS{cfg['ixp_asn']})",
            _req_ip(request),
        )
        invalidate_seo_cache()

        req_2fa = bool(cfg.get("require_2fa"))
        user = {
            "id": user_id,
            "email": admin_email,
            "full_name": admin_name,
            "role": "admin",
            "totp_enabled": False,
            "require_2fa": req_2fa,
            "needs_2fa_setup": req_2fa,
        }
        return {
            "ok": True,
            "token": _issue_token(user),
            "user": user,
            "settings": _mask_settings(get_settings_dict(conn)),
        }
    except sqlite3.IntegrityError:
        if in_tx:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
        raise HTTPException(
            409,
            "Setup has already been initialized or an administrator with this email already exists.",
        )
    except HTTPException:
        if in_tx:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
        raise
    except Exception:
        if in_tx:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
        raise
    finally:
        conn.close()


@app.post("/api/v1/auth/register")
def register_user(body: RegisterIn):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        email = body.email.strip().lower()
        active_member = None
        if bool(s.get("active_member_only_login", False)):
            active_member = _has_active_ix_service(conn, [], email)
            if not active_member:
                raise HTTPException(
                    403,
                    "Public registration is closed. Only networks with an active IX port or transit service can register.",
                )
        if bool(s.get("peeringdb_only_register", True)):
            raise HTTPException(403, "Local registration is disabled. Please sign in directly with PeeringDB OAuth2.")
        if "@" not in email:
            raise HTTPException(400, "Valid email address is required.")
        if conn.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)).fetchone():
            raise HTTPException(400, "An account with this email already exists.")
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        linked_asn = int(active_member["asn"]) if active_member and active_member.get("asn") else None
        new_username = _build_asn_username(conn, linked_asn) if linked_asn else ""
        asns_json = json.dumps([linked_asn]) if linked_asn else "[]"
        comp_name = (active_member.get("name") or active_member.get("shortname") or "") if active_member else ""
        cur = conn.execute(
            """INSERT INTO users (email, username, full_name, role, password_hash, auth_provider, active_asn, peeringdb_asns, company_name, created_at)
               VALUES (?, ?, ?, 'member', ?, 'local', ?, ?, ?, ?)""",
            (email, new_username, body.full_name.strip(), _hash_password(body.password), linked_asn, asns_json, comp_name, now),
        )
        conn.commit()
        if s.get("mail_provider", "none") != "none":
            try:
                subj, txt, html = render_email_template(s, "welcome", {"name": body.full_name.strip(), "email": email})
                send_mail_with_settings(s, email, subj, txt, html)
            except Exception:
                pass
        emit_notification(conn, "security", "info", "New Member Registration", f"{body.full_name.strip()} ({email}) registered.")
        u = {
            "id": cur.lastrowid,
            "email": email,
            "username": new_username,
            "full_name": body.full_name.strip(),
            "role": "member",
            "totp_enabled": False,
            "require_2fa": bool(s.get("require_2fa")),
            "needs_2fa_setup": bool(s.get("require_2fa")),
        }
        return {"ok": True, "token": _issue_token(u), "user": u}
    finally:
        conn.close()


@app.post("/api/v1/auth/forgot-password")
def forgot_password(body: ForgotPasswordIn):
    conn = get_conn()
    try:
        email = body.email.strip().lower()
        user = conn.execute("SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,)).fetchone()
        if not user:
            return {"ok": True, "message": "If an account exists for this email, a 6-digit reset code has been sent."}
        s = get_settings_dict(conn)
        code = "".join(str(secrets.randbelow(10)) for _ in range(6))
        now = datetime.datetime.now(datetime.timezone.utc)
        exp = (now + datetime.timedelta(minutes=15)).isoformat()
        conn.execute(
            "INSERT INTO password_resets (user_id, email, code, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)",
            (user["id"], email, code, exp, now.isoformat()),
        )
        conn.commit()
        if s.get("mail_provider", "none") == "none":
            raise HTTPException(400, "No outbound Mail/SMTP provider is configured in Site Settings yet.")
        subj, txt, html = render_email_template(s, "reset", {"name": user["full_name"], "email": email, "code": code})
        send_mail_with_settings(s, email, subj, txt, html, include_unsubscribe=False)
        return {"ok": True, "message": "6-digit verification code sent to your email."}
    finally:
        conn.close()


@app.post("/api/v1/auth/reset-password")
def reset_password(body: ResetPasswordIn):
    conn = get_conn()
    try:
        email = body.email.strip().lower()
        row = conn.execute(
            "SELECT * FROM password_resets WHERE LOWER(email)=LOWER(?) AND code=? AND used=0 ORDER BY id DESC LIMIT 1",
            (email, body.code.strip()),
        ).fetchone()
        if not row:
            raise HTTPException(400, "Invalid or already used verification code.")
        if datetime.datetime.fromisoformat(row["expires_at"]) < datetime.datetime.now(datetime.timezone.utc):
            raise HTTPException(400, "Verification code has expired.")
        conn.execute("UPDATE users SET password_hash=? WHERE id=?", (_hash_password(body.new_password), row["user_id"]))
        conn.execute("UPDATE password_resets SET used=1 WHERE id=?", (row["id"],))
        conn.commit()
        return {"ok": True, "message": "Password updated successfully. You can now sign in."}
    finally:
        conn.close()


@app.get("/api/v1/settings/mail/preview")
def preview_mail_template(
    template: str = Query(
        "welcome",
        pattern="^(welcome|reset|twofa|peering|ticket|invoice|payment|dunning|contract|provisioning|uptime|security|announcement)$",
    ),
    admin=Depends(require_admin),
):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        subj, txt, html = render_email_template(
            s,
            template,
            {
                "name": "NOC Engineer",
                "email": "engineer@example.net",
                "code": "482910",
                "title": "Sample Notification Preview",
                "message": "1. Service Summary:\n- Exchange: " + (s.get("ixp_name") or "OpenIX") + "\n- Reference: IX-PREVIEW-001\n- Status: Active & Verified\n\nThis is a live preview of your branded email template across desktop and mobile mail clients.",
                "severity": "INFO",
            },
        )
        return {"template": template, "subject": subj, "html": html, "defaults": DEFAULT_MAIL_TEMPLATES}
    finally:
        conn.close()


@app.post("/api/v1/auth/login")
def login(body: LoginIn, request: Request):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        identifier = (body.email or body.username or "").strip()
        user = None
        if identifier:
            user = conn.execute("SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (identifier,)).fetchone()
            if not user:
                user = conn.execute("SELECT * FROM users WHERE LOWER(username)=LOWER(?)", (identifier,)).fetchone()
            if not user:
                m_asn = re.match(r"^(?:as)?(\d+)$", identifier, re.IGNORECASE)
                if m_asn:
                    asn_num = int(m_asn.group(1))
                    norm_u = f"as{asn_num}"
                    user = conn.execute(
                        """SELECT * FROM users
                           WHERE LOWER(username)=LOWER(?) OR active_asn=?
                           ORDER BY CASE WHEN LOWER(username)=LOWER(?) THEN 0 ELSE 1 END, id ASC LIMIT 1""",
                        (norm_u, asn_num, norm_u),
                    ).fetchone()
        # Only skip CAPTCHA during 2FA step-2 if the target user ACTUALLY has totp_enabled OR email_2fa_enabled AND totp_code is non-empty
        email_2fa_on = bool(user and ("email_2fa_enabled" in user.keys()) and user["email_2fa_enabled"] == 1)
        is_2fa_step2 = bool(user and (user["totp_enabled"] == 1 or email_2fa_on) and body.totp_code.strip())
        already_verified = bool(getattr(request.state, "captcha_verified", False))
        if bool(s.get("login_captcha_enabled", True)) and not is_2fa_step2 and not already_verified:
            if not verify_captcha(body.captcha_token, body.captcha_answer):
                raise HTTPException(400, "Invalid or expired security CAPTCHA code.")
            xff = request.headers.get("x-forwarded-for", "")
            ip = xff.split(",")[0].strip() if xff else (request.client.host if request.client else "127.0.0.1")
            unlock_ip_captcha(ip)
        if not user or not _verify_password(body.password, user["password_hash"]):
            raise HTTPException(401, "Invalid email/username or password.")
        if body.admin_portal and user["role"] not in ("admin", "staff"):
            raise HTTPException(403, "This endpoint is restricted to Exchange Administrators and NOC Staff.")
        if bool(s.get("active_member_only_login", False)) and user["role"] not in ("admin", "staff"):
            user_asns = list(_get_user_asns(conn, int(user["id"])))
            if not _has_active_ix_service(conn, user_asns, user["email"]):
                raise HTTPException(
                    403,
                    "Public registration is closed. Only networks with an active IX port or transit service can sign in.",
                )
        require_2fa = bool(s.get("require_2fa"))
        totp_enabled = bool(user["totp_enabled"])

        if totp_enabled:
            if not body.totp_code.strip():
                return {"requires_2fa": True, "twofa_method": "totp", "message": "Enter your 6-digit Google Authenticator code."}
            if not verify_totp(user["totp_secret"], body.totp_code):
                raise HTTPException(401, "Invalid 2FA authenticator code.")
        elif email_2fa_on:
            if not body.totp_code.strip():
                code6 = f"{secrets.randbelow(1_000_000):06d}"
                chash = hashlib.sha256(f"{user['id']}:{code6}".encode("utf-8")).hexdigest()
                exp = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=10)).strftime("%Y-%m-%d %H:%M:%S")
                conn.execute("INSERT INTO email_2fa_codes (user_id, code_hash, expires_at, used) VALUES (?, ?, ?, 0)", (user["id"], chash, exp))
                conn.commit()
                try:
                    subj, txt, htm = render_email_template(
                        s,
                        "twofa",
                        {
                            "name": user["full_name"] or user["email"],
                            "title": "Email Login 2FA Verification Code",
                            "message": f"Your 6-digit login verification code is: {code6}\n\nValid for 10 minutes.",
                            "severity": "2FA",
                            "code": code6,
                        },
                    )
                    send_mail_with_settings(s, to_email=user["email"], subject=subj, body_text=txt, body_html=htm, include_unsubscribe=False, category="twofa")
                except Exception:
                    pass
                return {"requires_2fa": True, "twofa_method": "email", "message": f"A 6-digit login code was sent to {user['email']}."}
            clean_c = re.sub(r"[^0-9]", "", body.totp_code)
            chash = hashlib.sha256(f"{user['id']}:{clean_c}".encode("utf-8")).hexdigest()
            crow = conn.execute(
                "SELECT id, expires_at FROM email_2fa_codes WHERE user_id=? AND code_hash=? AND used=0 ORDER BY id DESC LIMIT 1",
                (user["id"], chash),
            ).fetchone()
            if not crow:
                raise HTTPException(401, "Invalid Email 2FA code.")
            if datetime.datetime.strptime(crow["expires_at"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc) < datetime.datetime.now(datetime.timezone.utc):
                raise HTTPException(401, "Email 2FA code has expired.")
            conn.execute("UPDATE email_2fa_codes SET used=1 WHERE id=?", (crow["id"],))
            conn.commit()

        u = {
            "id": user["id"],
            "email": user["email"],
            "username": (user["username"] if "username" in user.keys() else "") or "",
            "full_name": user["full_name"],
            "role": user["role"],
            "active_asn": user["active_asn"] if "active_asn" in user.keys() else None,
            "totp_enabled": totp_enabled,
            "require_2fa": require_2fa,
            "needs_2fa_setup": require_2fa and not totp_enabled,
        }
        return {"token": _issue_token(u), "user": u}
    finally:
        conn.close()


@app.get("/api/v1/auth/me")
def auth_me(admin=Depends(require_user)):
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT id, email, username, full_name, role, auth_provider, peeringdb_asns, totp_enabled, email_2fa_enabled, avatar_url, company_name, company_logo_url, active_asn, permissions_json, notify_prefs_json FROM users WHERE id=?",
            (int(admin["sub"]),),
        ).fetchone()
        if not row:
            raise HTTPException(401, "User not found.")
        s = get_settings_dict(conn)
        require_2fa = bool(s.get("require_2fa"))
        totp_enabled = bool(row["totp_enabled"])
        try:
            asns = json.loads(row["peeringdb_asns"] or "[]")
        except Exception:
            asns = []
        try:
            perms = json.loads(row["permissions_json"] or "{}")
        except Exception:
            perms = {}
        try:
            nprefs = json.loads(row["notify_prefs_json"] or "{}")
        except Exception:
            nprefs = {}
        header_display = "company" if nprefs.get("header_display") == "company" else "name"
        return {
            "user": {
                "id": row["id"],
                "email": row["email"],
                "username": (row["username"] if "username" in row.keys() else "") or "",
                "full_name": row["full_name"],
                "role": row["role"],
                "permissions": perms,
                "auth_provider": row["auth_provider"],
                "asns": asns,
                "active_asn": row["active_asn"] or (asns[0] if asns else None),
                "avatar_url": row["avatar_url"] or "",
                "company_name": row["company_name"] or "",
                "company_logo_url": row["company_logo_url"] or "",
                "header_display": header_display,
                "notify_prefs": nprefs,
                "totp_enabled": totp_enabled,
                "email_2fa_enabled": bool(row["email_2fa_enabled"]) if "email_2fa_enabled" in row.keys() else False,
                "require_2fa": require_2fa,
                "needs_2fa_setup": require_2fa and not (totp_enabled or (bool(row["email_2fa_enabled"]) if "email_2fa_enabled" in row.keys() else False)),
            }
        }
    finally:
        conn.close()


@app.post("/api/v1/auth/2fa/setup")
def setup_2fa(admin=Depends(require_user)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT id, email, totp_secret FROM users WHERE id=?", (int(admin["sub"]),)).fetchone()
        if not row:
            raise HTTPException(404, "User not found.")
        s = get_settings_dict(conn)
        issuer = s.get("ixp_shortname") or "OpenIX"
        secret = generate_totp_secret()
        conn.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, row["id"]))
        conn.commit()
        uri = build_otpauth_uri(secret, row["email"], issuer=issuer)
        qr_svg = render_qr_svg_data_uri(uri)
        return {"secret": secret, "otpauth_uri": uri, "qr_svg": qr_svg, "issuer": issuer}
    finally:
        conn.close()


@app.post("/api/v1/auth/2fa/verify")
def verify_2fa_setup(body: TotpVerifyIn, admin=Depends(require_user)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT id, email, totp_secret FROM users WHERE id=?", (int(admin["sub"]),)).fetchone()
        if not row or not row["totp_secret"]:
            raise HTTPException(400, "2FA setup has not been started.")
        if not verify_totp(row["totp_secret"], body.code):
            raise HTTPException(400, "Invalid 6-digit verification code.")
        conn.execute("UPDATE users SET totp_enabled=1 WHERE id=?", (row["id"],))
        conn.commit()
        emit_notification(conn, "security", "info", "Google 2FA Enabled", f"2FA TOTP enabled for {row['email']}.")
        return {"ok": True, "totp_enabled": True}
    finally:
        conn.close()


@app.post("/api/v1/auth/2fa/disable")
def disable_2fa(admin=Depends(require_user)):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        if s.get("require_2fa"):
            raise HTTPException(400, "Global mandatory 2FA policy is active. Disable mandatory 2FA in Settings first.")
        conn.execute("UPDATE users SET totp_enabled=0, totp_secret='' WHERE id=?", (int(admin["sub"]),))
        conn.commit()
        return {"ok": True, "totp_enabled": False}
    finally:
        conn.close()


@app.get("/api/v1/auth/peeringdb/config")
def peeringdb_oauth_public_config():
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        enabled = bool(s.get("peeringdb_oauth_enabled")) and bool(s.get("peeringdb_client_id"))
        return {
            "enabled": enabled,
            "active_member_only_login": bool(s.get("active_member_only_login", False)),
            "peeringdb_only_register": bool(s.get("peeringdb_only_register", True)),
        }
    finally:
        conn.close()


def _resolve_peeringdb_redirect_uri(request: Request, s: dict[str, Any]) -> str:
    explicit = (s.get("peeringdb_redirect_uri") or "").strip()
    if explicit:
        return explicit
    xf_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    xf_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    website = (s.get("website") or "").strip().rstrip("/")
    if xf_host:
        proto = xf_proto or ("https" if website.startswith("https://") else request.url.scheme or "https")
        return f"{proto}://{xf_host}/api/v1/auth/peeringdb/callback"
    if website.startswith(("http://", "https://")):
        return f"{website}/api/v1/auth/peeringdb/callback"
    return str(request.base_url).rstrip("/") + "/api/v1/auth/peeringdb/callback"


@app.get("/api/v1/auth/peeringdb/login")
def peeringdb_oauth_login(request: Request):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        if not s.get("peeringdb_oauth_enabled") or not s.get("peeringdb_client_id"):
            raise HTTPException(400, "PeeringDB OAuth2 is not configured in Settings.")
        redirect_uri = _resolve_peeringdb_redirect_uri(request, s)
        state = secrets.token_urlsafe(24)
        now_ts = datetime.datetime.now(datetime.timezone.utc).timestamp()
        # Prune expired states (> 600s)
        for k in [k for k, v in _OAUTH_STATES.items() if now_ts - v > 600]:
            _OAUTH_STATES.pop(k, None)
        _OAUTH_STATES[state] = now_ts
        return RedirectResponse(url=build_peeringdb_auth_url(s["peeringdb_client_id"], redirect_uri, state))
    finally:
        conn.close()


@app.get("/api/v1/auth/peeringdb/callback")
async def peeringdb_oauth_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    if error:
        return RedirectResponse(url=f"/login?oauth_error={urllib.parse.quote(error)}")
    issued_ts = _OAUTH_STATES.pop(state, None)
    now_ts = datetime.datetime.now(datetime.timezone.utc).timestamp()
    if not code or issued_ts is None or (now_ts - issued_ts > 600):
        return RedirectResponse(url="/login?oauth_error=invalid_or_expired_state")

    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        redirect_uri = _resolve_peeringdb_redirect_uri(request, s)
        profile = await exchange_peeringdb_oauth(
            s.get("peeringdb_client_id") or "",
            s.get("peeringdb_client_secret") or "",
            redirect_uri,
            code,
        )
        email = (profile.get("email") or "").strip().lower()
        if not email:
            return RedirectResponse(url="/login?oauth_error=no_email_from_peeringdb")
        full_name = profile.get("name") or f"{profile.get('given_name', '')} {profile.get('family_name', '')}".strip() or email
        sub = str(profile.get("id") or profile.get("sub") or email)
        networks = profile.get("networks") or []
        asns = [int(n["asn"]) for n in networks if n.get("asn")]
        first_org = (networks[0].get("name") or "").strip() if networks else ""
        first_asn = asns[0] if asns else 0
        pdb_website = ""
        pdb_asset = ""
        if first_asn:
            try:
                import httpx as _hx
                async with _hx.AsyncClient(timeout=6.0) as _hc:
                    _pr = await _hc.get(f"https://www.peeringdb.com/api/net?asn={first_asn}")
                    if _pr.status_code == 200:
                        _pnet = (_pr.json().get("data") or [{}])[0]
                        if _pnet.get("name"):
                            first_org = _pnet["name"].strip()
                        pdb_website = (_pnet.get("website") or "").strip()
                        pdb_asset = (_pnet.get("irr_as_set") or "").strip()
            except Exception:
                pass

        existing = conn.execute("SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,)).fetchone()
        active_member = _has_active_ix_service(conn, asns, email)
        if bool(s.get("active_member_only_login", False)) and not (existing and existing["role"] in ("admin", "staff")):
            if not active_member:
                return RedirectResponse(url="/login?oauth_error=closed_registration_active_member_required")

        effective_first_asn = first_asn or (int(active_member["asn"]) if active_member and active_member.get("asn") else 0)
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        if existing:
            cur_company = first_org or (existing["company_name"] or "").strip()
            cur_active = int(existing["active_asn"] or 0) or effective_first_asn
            if cur_active not in asns and effective_first_asn:
                cur_active = effective_first_asn
            cur_username = (existing["username"] if "username" in existing.keys() else "") or ""
            if not cur_username.strip() and cur_active > 0:
                cur_username = _build_asn_username(conn, cur_active, exclude_user_id=existing["id"])
            cur_web = (existing["profile_website"] if "profile_website" in existing.keys() else "") or pdb_website
            cur_asset = (existing["as_set"] if "as_set" in existing.keys() else "") or pdb_asset
            conn.execute(
                "UPDATE users SET peeringdb_sub=?, peeringdb_asns=?, full_name=?, company_name=?, active_asn=?, username=?, profile_website=?, as_set=? WHERE id=?",
                (sub, json.dumps(asns), full_name, cur_company, cur_active, cur_username, cur_web, cur_asset, existing["id"]),
            )
            conn.commit()
            u = {"id": existing["id"], "email": existing["email"], "username": cur_username, "full_name": full_name, "role": existing["role"]}
        else:
            new_username = _build_asn_username(conn, effective_first_asn) if effective_first_asn > 0 else ""
            cur = conn.execute(
                """INSERT INTO users (email, username, full_name, role, password_hash, auth_provider, peeringdb_sub, peeringdb_asns, active_asn, company_name, profile_website, as_set, created_at)
                   VALUES (?, ?, ?, 'member', ?, 'peeringdb', ?, ?, ?, ?, ?, ?, ?)""",
                (email, new_username, full_name, _hash_password(secrets.token_hex(24)), sub, json.dumps(asns), effective_first_asn, first_org, pdb_website, pdb_asset, now_iso),
            )
            conn.commit()
            u = {"id": cur.lastrowid, "email": email, "username": new_username, "full_name": full_name, "role": "member"}

        emit_notification(conn, "security", "info", "PeeringDB OAuth Login", f"{email} signed in via PeeringDB (ASNs: {asns}).")
        token = _issue_token(u)
        return RedirectResponse(url=f"/login#oauth_token={token}")
    except Exception as exc:
        return RedirectResponse(url=f"/login?oauth_error={urllib.parse.quote(str(exc)[:120])}")
    finally:
        conn.close()


@app.get("/api/v1/settings")
def get_settings():
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        s["setup_completed"] = get_setup_state(conn)["setup_completed"]
        s.setdefault("theme_layout", "mega-menu")
        s.setdefault("color_mode", "light")
        return _public_settings(s)
    finally:
        conn.close()


@app.get("/api/v1/settings/admin")
def get_settings_admin(admin=Depends(require_admin)):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        s["setup_completed"] = get_setup_state(conn)["setup_completed"]
        s.setdefault("theme_layout", "mega-menu")
        s.setdefault("color_mode", "light")
        return _mask_settings(s)
    finally:
        conn.close()


@app.put("/api/v1/settings")
def update_settings(body: SettingsUpdateIn, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        updated_keys = []
        for k, v in body.model_dump(exclude_none=True).items():
            if k in SECRET_SETTING_KEYS and v == "••••••••":
                continue
            set_setting(conn, k, v)
            updated_keys.append(k)
        conn.commit()
        if updated_keys:
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "settings.update",
                "settings",
                "global",
                f"Updated settings: {', '.join(updated_keys[:12])}{'...' if len(updated_keys) > 12 else ''}",
                _req_ip(request),
            )
            invalidate_seo_cache()
        s = get_settings_dict(conn)
        s.setdefault("theme_layout", "mega-menu")
        s.setdefault("color_mode", "light")
        return _mask_settings(s)
    finally:
        conn.close()


_BRANDING_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
}


@app.post("/api/v1/settings/logo")
async def upload_logo(variant: str = Query("light", pattern="^(light|dark|favicon)$"), file: UploadFile = File(...), admin=Depends(require_admin)):
    content = await file.read()
    if not content:
        raise HTTPException(400, "Uploaded file is empty.")
    if len(content) > 2 * 1024 * 1024:
        raise HTTPException(400, "Asset must be smaller than 2 MB.")
    ct = (file.content_type or "").split(";")[0].strip().lower()
    fn_ext = Path(file.filename or "").suffix.lower()
    ext_map = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/jpg": "jpg",
        "image/webp": "webp",
        "image/svg+xml": "svg",
        "image/x-icon": "ico",
        "image/vnd.microsoft.icon": "ico",
    }
    fn_ext_map = {
        ".png": "png",
        ".jpg": "jpg",
        ".jpeg": "jpg",
        ".webp": "webp",
        ".svg": "svg",
        ".ico": "ico",
    }
    ext = ext_map.get(ct) or fn_ext_map.get(fn_ext)
    allowed_exts = {"png", "jpg", "webp", "svg", "ico"} if variant == "favicon" else {"png", "jpg", "webp", "svg"}
    if not ext or ext not in allowed_exts:
        raise HTTPException(400, "Supported formats: PNG, JPG, WEBP, SVG" + (", ICO" if variant == "favicon" else "") + ".")
    if ext == "png" and not content.startswith(b"\x89PNG"):
        raise HTTPException(400, "Invalid PNG file signature.")
    if ext == "jpg" and not content.startswith(b"\xff\xd8"):
        raise HTTPException(400, "Invalid JPEG file signature.")
    if ext == "webp" and not (len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"):
        raise HTTPException(400, "Invalid WEBP file signature.")
    if ext == "ico" and not (len(content) >= 6 and content[:4] == b"\x00\x00\x01\x00"):
        raise HTTPException(400, "Invalid ICO file signature.")
    if ext == "svg":
        try:
            svg_text = content.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(400, "Invalid SVG encoding (UTF-8 required).")
        if not re.search(r"<svg\b", svg_text, re.IGNORECASE):
            raise HTTPException(400, "Invalid SVG file: missing <svg> root element.")
        if re.search(r"<\s*script\b", svg_text, re.IGNORECASE):
            raise HTTPException(400, "SVG files containing <script> tags are not allowed.")
        if re.search(r"\bon[a-z]+\s*=", svg_text, re.IGNORECASE):
            raise HTTPException(400, "SVG files containing inline event handlers are not allowed.")
        if re.search(r"javascript\s*:", svg_text, re.IGNORECASE):
            raise HTTPException(400, "SVG files containing javascript: URIs are not allowed.")

    logo_dir = DATA_DIR / "logos"
    logo_dir.mkdir(parents=True, exist_ok=True)
    base_stem = "favicon" if variant == "favicon" else f"logo-{variant}"
    fname = f"{base_stem}.{ext}"
    dest = logo_dir / fname
    tmp_dest = logo_dir / f".{fname}.{secrets.token_hex(6)}.tmp"
    try:
        tmp_dest.write_bytes(content)
        os.replace(str(tmp_dest), str(dest))
    except Exception:
        try:
            tmp_dest.unlink(missing_ok=True)
        except Exception:
            pass
        raise

    for stale_ext in ("png", "jpg", "jpeg", "webp", "svg", "ico"):
        if stale_ext != ext:
            stale_path = logo_dir / f"{base_stem}.{stale_ext}"
            if stale_path.is_file():
                try:
                    stale_path.unlink()
                except Exception:
                    pass

    url = f"/api/v1/branding/{fname}?v={int(datetime.datetime.now(datetime.timezone.utc).timestamp())}"
    conn = get_conn()
    try:
        key = "favicon_url" if variant == "favicon" else f"logo_{variant}_url"
        set_setting(conn, key, url)
        conn.commit()
        invalidate_seo_cache()
        return {"ok": True, "url": url, "variant": variant}
    finally:
        conn.close()


@app.get("/api/v1/branding/{filename}")
def serve_branding_logo(filename: str):
    safe = Path(filename).name
    target = DATA_DIR / "logos" / safe
    if not target.is_file():
        raise HTTPException(404, "Logo not found.")
    media_type = _BRANDING_MEDIA_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
    return FileResponse(
        str(target),
        media_type=media_type,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
        },
    )


@app.post("/api/v1/settings/mail/test")
def test_mail_settings(body: MailTestIn, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        ixp = s.get("ixp_shortname") or "OpenIX"
        res = send_mail_with_settings(
            s,
            body.to_email.strip(),
            f"[{ixp}] OpenIX SMTP / Mail Integration Test",
            f"This is a real test email from {ixp} OpenIX platform using provider '{s.get('mail_provider', 'none')}'.",
            f"<p>This is a real test email from <strong>{ixp} OpenIX</strong> using provider <code>{s.get('mail_provider', 'none')}</code>.</p>",
        )
        return res
    except Exception as exc:
        raise HTTPException(400, f"Mail delivery error: {exc}")
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Notifications & Uptime / Peering Alert Center
# ---------------------------------------------------------------------------
_MEMBER_NOTIF_FILTER = (
    "category IN ('uptime', 'peering') "
    "AND title NOT LIKE 'New Ticket #%' "
    "AND title NOT LIKE 'Ticket #%' "
    "AND title NOT LIKE 'Peering Request:%'"
)


def _resolve_notification_target(n: dict, is_admin: bool) -> str:
    """Resolve deep-link frontend route for an in-app notification item."""
    meta = n.get("meta")
    if not isinstance(meta, dict):
        try:
            meta = json.loads(n.get("meta_json") or "{}")
            if not isinstance(meta, dict):
                meta = {}
        except Exception:
            meta = {}
    cat = str(n.get("category") or "").strip().lower()
    title = str(n.get("title") or "")
    title_l = title.lower()

    if cat == "ticket" or "ticket #" in title_l or meta.get("ticket_id"):
        return "/admin/tickets" if is_admin else "/tickets"
    if cat == "contract" or "agreement" in title_l or "loa" in title_l or meta.get("contract_id"):
        return "/admin/contracts" if is_admin else "/contracts"
    if cat == "peering":
        if meta.get("requester_asn") or "peering request" in title_l:
            return "/peering-matrix"
        if meta.get("member_id"):
            return f"/members/{meta['member_id']}"
        return "/admin/members" if is_admin else "/peering-matrix"
    if cat == "uptime" or "switch" in title_l:
        return "/admin/switches" if is_admin else "/statistics/infrastructure"
    if cat == "update":
        return "/admin/updates"
    if cat == "security":
        return "/admin/audit-logs" if is_admin else "/profile#security"
    if cat == "member":
        if meta.get("member_id") and not is_admin:
            return f"/members/{meta['member_id']}"
        return "/admin/members" if is_admin else "/members"
    return "/admin" if is_admin else "/portal"


@app.get("/api/v1/notifications")
def list_notifications(limit: int = Query(50, ge=1, le=200), user=Depends(require_user)):
    conn = get_conn()
    try:
        is_admin = user.get("role") in ("admin", "staff")
        if is_admin:
            rows = conn.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            unread = conn.execute("SELECT COUNT(*) AS c FROM notifications WHERE is_read=0").fetchone()["c"]
        else:
            rows = conn.execute(
                f"SELECT * FROM notifications WHERE {_MEMBER_NOTIF_FILTER} ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            unread = conn.execute(
                f"SELECT COUNT(*) AS c FROM notifications WHERE is_read=0 AND {_MEMBER_NOTIF_FILTER}"
            ).fetchone()["c"]
        items = []
        for r in rows:
            d = dict(r)
            try:
                parsed_meta = json.loads(d.get("meta_json") or "{}")
                if not isinstance(parsed_meta, dict):
                    parsed_meta = {}
            except Exception:
                parsed_meta = {}
            d["meta"] = parsed_meta
            d["target_url"] = _resolve_notification_target(d, is_admin)
            items.append(d)
        return {"items": items, "unread_count": unread}
    finally:
        conn.close()


@app.post("/api/v1/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int, user=Depends(require_user)):
    conn = get_conn()
    try:
        conn.execute("UPDATE notifications SET is_read=1 WHERE id=?", (notif_id,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.post("/api/v1/notifications/read-all")
def mark_all_notifications_read(user=Depends(require_user)):
    conn = get_conn()
    try:
        conn.execute("UPDATE notifications SET is_read=1 WHERE is_read=0")
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.delete("/api/v1/notifications/{notif_id}")
def delete_notification(notif_id: int, user=Depends(require_user)):
    conn = get_conn()
    try:
        is_admin = user.get("role") in ("admin", "staff")
        if is_admin:
            row = conn.execute("SELECT id FROM notifications WHERE id=?", (notif_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Notification not found.")
            conn.execute("DELETE FROM notifications WHERE id=?", (notif_id,))
        else:
            row = conn.execute(
                f"SELECT id FROM notifications WHERE id=? AND {_MEMBER_NOTIF_FILTER}",
                (notif_id,),
            ).fetchone()
            if not row:
                exists = conn.execute("SELECT id FROM notifications WHERE id=?", (notif_id,)).fetchone()
                if not exists:
                    raise HTTPException(404, "Notification not found.")
                raise HTTPException(403, "You do not have permission to delete this notification.")
            conn.execute("DELETE FROM notifications WHERE id=?", (notif_id,))
        conn.commit()
        return {"ok": True, "id": notif_id}
    finally:
        conn.close()


@app.delete("/api/v1/notifications")
def clear_notifications(admin=Depends(require_admin)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM notifications")
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.post("/api/v1/notifications/test")
def test_notification_dispatch(admin=Depends(require_admin)):
    conn = get_conn()
    try:
        return emit_notification(
            conn,
            "uptime",
            "info",
            "Uptime & Peering Alert Test",
            "OpenIX real-time notification pipeline (In-App + Email + Webhook) verified.",
            {"triggered_by": admin.get("email", "")},
        )
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Live RIPEstat ASN Lookup & Live PeeringDB Importer
# ---------------------------------------------------------------------------
@app.get("/api/v1/lookup/asn/{asn}")
async def lookup_asn(asn: int, user=Depends(require_user)):
    if asn < 1:
        raise HTTPException(400, "Invalid ASN.")
    res = await ripestat_asn_lookup(asn)
    if isinstance(res, dict) and not res.get("country"):
        cc = await asyncio.to_thread(resolve_asn_country, asn)
        if cc:
            res["country"] = cc
    return res


@app.get("/api/v1/peeringdb/ix")
async def search_peeringdb_ix(country: str = "", q: str = "", user=Depends(require_user)):
    try:
        items = await peeringdb_search_ix(country=country, query=q)
        return {"items": items, "total": len(items)}
    except Exception as exc:
        raise HTTPException(502, f"PeeringDB API error: {exc}")


class PeeringDbImportIn(BaseModel):
    ix_id: int
    apply_ix_settings: bool = False


@app.post("/api/v1/peeringdb/import")
async def import_from_peeringdb(body: PeeringDbImportIn, request: Request, admin=Depends(require_admin)):
    try:
        res = await peeringdb_fetch_ix_members(body.ix_id)
    except Exception as exc:
        raise HTTPException(502, f"Failed to fetch PeeringDB data: {exc}")

    ix = res["ix"]
    lans = res["members"]
    now_d = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")

    # Deduplicate ASNs and run parallel live RPKI + prefix verification (capped at 40 immediate checks)
    unique_rows = []
    seen_asn = set()
    for row in lans:
        asn = int(row.get("asn") or 0)
        if not asn or asn in seen_asn:
            continue
        seen_asn.add(asn)
        unique_rows.append(row)

    sem = asyncio.Semaphore(4)

    async def _check_one(a: int):
        async with sem:
            return a, await verify_asn_rpki(a)

    rpki_map: dict[int, dict[str, Any]] = {}
    check_targets = [int(r.get("asn")) for r in unique_rows[:40]]
    manrs_task = asyncio.create_task(fetch_manrs_asns())
    if check_targets:
        results = await asyncio.gather(*[_check_one(a) for a in check_targets], return_exceptions=True)
        for item in results:
            if isinstance(item, tuple):
                rpki_map[item[0]] = item[1]
    manrs_asns = await manrs_task

    conn = get_conn()
    imported = 0
    try:
        if body.apply_ix_settings and ix:
            set_setting(conn, "ixp_name", ix.get("name_long") or ix.get("name") or "")
            set_setting(conn, "ixp_shortname", ix.get("name") or "")
            set_setting(conn, "peeringdb_ix_id", int(ix.get("id") or body.ix_id))
            set_setting(conn, "city", ix.get("city") or "")
            set_setting(conn, "country", ix.get("country") or "")
            set_setting(conn, "website", ix.get("website") or "")
            set_setting(conn, "noc_email", ix.get("tech_email") or "")

        for row in unique_rows:
            asn = int(row.get("asn") or 0)
            name = (row.get("name") or f"AS{asn}").strip()
            rpki_info = rpki_map.get(asn) or {"rpki_status": "unknown", "prefixes_v4": 0, "prefixes_v6": 0}
            is_manrs = 1 if asn in manrs_asns else 0
            conn.execute(
                """INSERT OR IGNORE INTO members
                   (asn, name, shortname, org_type, peering_policy, ipv4, ipv6, port_speed_mbps, rs_client,
                    rpki_status, prefixes_v4, prefixes_v6, bgp_state, peeringdb_id, is_manrs_member, status, joined_at)
                   VALUES (?, ?, ?, 'PeeringDB', 'Open', ?, ?, ?, ?, ?, ?, ?, 'Configured', ?, ?, 'active', ?)""",
                (
                    asn,
                    name,
                    name[:40],
                    row.get("ipaddr4") or "",
                    row.get("ipaddr6") or "",
                    int(row.get("speed") or 10000),
                    1 if row.get("is_rs_peer") else 0,
                    rpki_info["rpki_status"],
                    int(rpki_info["prefixes_v4"]),
                    int(rpki_info["prefixes_v6"]),
                    row.get("net_id"),
                    is_manrs,
                    now_d,
                ),
            )
            if is_manrs:
                conn.execute("UPDATE members SET is_manrs_member=1 WHERE asn=?", (asn,))
            imported += 1
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "import.peeringdb",
            "peeringdb_ix",
            body.ix_id,
            f"Imported {imported} members from PeeringDB IX #{body.ix_id} ({ix.get('name', '')})",
            _req_ip(request),
        )
        return {"ok": True, "ix_name": ix.get("name", ""), "imported_count": imported, "rpki_checked": len(rpki_map)}
    finally:
        conn.close()


class EuroIxImportIn(BaseModel):
    ixf_id: int
    apply_ix_settings: bool = True


@app.get("/api/v1/euroix/ixp")
async def search_euroix_ixp(country: str = "", q: str = "", ixf_id: int = 0, user=Depends(require_user)):
    try:
        items = await euroix_search_ixps(country=country, query=q, ixf_id=ixf_id)
        return {"items": items, "total": len(items)}
    except Exception as exc:
        raise HTTPException(502, f"Euro-IX IXPDB API error: {exc}")


@app.post("/api/v1/euroix/import")
async def import_from_euroix(body: EuroIxImportIn, request: Request, admin=Depends(require_admin)):
    try:
        res = await euroix_fetch_ixp_and_members(body.ixf_id)
    except Exception as exc:
        raise HTTPException(502, f"Failed to fetch Euro-IX IXPDB data: {exc}")

    prof = res["profile"]
    rows = res["members"]
    now_dt = datetime.datetime.now(datetime.timezone.utc)
    now_d = now_dt.strftime("%Y-%m-%d")
    now_iso = now_dt.isoformat()

    sem = asyncio.Semaphore(4)

    async def _check_one(a: int):
        async with sem:
            return a, await verify_asn_rpki(a)

    rpki_map: dict[int, dict[str, Any]] = {}
    targets = [int(r["asn"]) for r in rows[:50]]
    manrs_task = asyncio.create_task(fetch_manrs_asns())
    if targets:
        results = await asyncio.gather(*[_check_one(a) for a in targets], return_exceptions=True)
        for item in results:
            if isinstance(item, tuple):
                rpki_map[item[0]] = item[1]
    manrs_asns = await manrs_task

    conn = get_conn()
    imported = 0
    try:
        if body.apply_ix_settings and prof:
            for k in ("ixp_name", "ixp_shortname", "ixf_id", "peeringdb_ix_id", "city", "country", "website", "noc_email", "vlan_id", "peering_lan_v4", "peering_lan_v6", "is_manrs_member", "is_euroix_member"):
                if prof.get(k) not in (None, ""):
                    set_setting(conn, k, prof[k])
            set_setting(conn, "euroix_url", f"https://ixpdb.euro-ix.net/en/ixpdb/ixp/{prof['ixf_id']}/")

        # Auto-ensure primary facility & primary VLAN exist if empty
        if prof:
            if conn.execute("SELECT COUNT(*) AS c FROM facilities").fetchone()["c"] == 0:
                fac_name = f"{prof.get('ixp_shortname') or prof.get('ixp_name') or 'Primary'} Core Facility"
                if prof.get("city"):
                    fac_name = f"{prof.get('ixp_shortname') or 'IXP'} — {prof['city']} PoP"
                conn.execute(
                    """INSERT INTO facilities
                       (name, shortname, address, city, country, peeringdb_fac_id, racks_count, noc_contact, notes, created_at)
                       VALUES (?, ?, '', ?, ?, 0, 1, ?, ?, ?)""",
                    (
                        fac_name,
                        (prof.get("ixp_shortname") or "POP1")[:24],
                        prof.get("city") or "",
                        prof.get("country") or "",
                        prof.get("noc_email") or "",
                        f"Auto-provisioned from Euro-IX IXPDB #{prof.get('ixf_id', body.ixf_id)}",
                        now_iso,
                    ),
                )
            if conn.execute("SELECT COUNT(*) AS c FROM vlans").fetchone()["c"] == 0:
                conn.execute(
                    """INSERT INTO vlans
                       (name, vlan_tag, ipv4_prefix, ipv6_prefix, is_private, notes, created_at)
                       VALUES (?, ?, ?, ?, 0, ?, ?)""",
                    (
                        f"{prof.get('ixp_shortname') or 'IXP'} Public Peering LAN",
                        int(prof.get("vlan_id") or 100),
                        prof.get("peering_lan_v4") or "",
                        prof.get("peering_lan_v6") or "",
                        f"Primary Peering LAN (Euro-IX IXPDB #{prof.get('ixf_id', body.ixf_id)})",
                        now_iso,
                    ),
                )

        for r in rows:
            asn = int(r["asn"])
            rpki_info = rpki_map.get(asn) or {"rpki_status": "unknown", "prefixes_v4": 0, "prefixes_v6": 0}
            is_manrs = 1 if asn in manrs_asns else 0
            conn.execute(
                """INSERT OR IGNORE INTO members
                   (asn, name, shortname, org_type, peering_policy, ipv4, ipv6, mac_address, port_speed_mbps, rs_client,
                    rpki_status, irr_as_set, max_prefix_v4, max_prefix_v6, prefixes_v4, prefixes_v6, bgp_state, website,
                    is_manrs_member, is_euroix_member, status, joined_at)
                   VALUES (?, ?, ?, 'Euro-IX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Configured', ?, ?, 0, 'active', ?)""",
                (
                    asn,
                    r["name"],
                    r["name"][:40],
                    r["peering_policy"],
                    r["ipv4"],
                    r["ipv6"],
                    r["mac_address"],
                    r["port_speed_mbps"],
                    1 if r["rs_client"] else 0,
                    rpki_info["rpki_status"],
                    r["irr_as_set"],
                    r["max_prefix_v4"],
                    r["max_prefix_v6"],
                    int(rpki_info["prefixes_v4"]),
                    int(rpki_info["prefixes_v6"]),
                    r["website"],
                    is_manrs,
                    now_d,
                ),
            )
            conn.execute(
                "UPDATE members SET is_euroix_member=1, is_manrs_member=CASE WHEN ?=1 THEN 1 ELSE is_manrs_member END WHERE asn=?",
                (is_manrs, asn),
            )
            imported += 1
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "import.euroix",
            "euroix_ixp",
            prof["ixf_id"],
            f"Imported {imported} members from Euro-IX IXPDB #{prof['ixf_id']} ({prof['ixp_name']})",
            _req_ip(request),
        )
        return {
            "ok": True,
            "ix_name": prof["ixp_name"],
            "ixf_id": prof["ixf_id"],
            "imported_count": imported,
            "rpki_checked": len(rpki_map),
            "profile": prof,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Dashboard & Real Traffic API
# ---------------------------------------------------------------------------
def _query_traffic_widget(
    conn,
    scope: str = "all",
    time_range: str = "24h",
    metric: str = "bits",
    switch_id: int = 0,
    member_id: int = 0,
    interfaces: Optional[list[str]] = None,
) -> dict[str, Any]:
    """Configurable real-time traffic aggregation for homepage & Page Builder widgets.

    Scopes:
      - `all`: Total aggregate throughput across all active non-loopback network interfaces
      - `members`: Aggregate across member-assigned peering ports only
      - `switch`: Specific switch/router (all non-loopback ports on that switch)
      - `interfaces`: Explicit list of `switch_id:port_name` (or `port_name`) interfaces
      - `member`: Specific member/ASN port
    """
    now = datetime.datetime.now(datetime.timezone.utc)
    tr_key = time_range if time_range in ("24h", "7d", "30d", "1y") else "24h"
    delta_map = {"24h": 1, "7d": 7, "30d": 30, "1y": 365}
    bucket_map = {
        "24h": "substr(ts, 1, 16)",
        "7d": "substr(ts, 1, 13)",
        "30d": "substr(ts, 1, 11) || printf('%02d', (CAST(substr(ts, 12, 2) AS INTEGER) / 4) * 4)",
        "1y": "substr(ts, 1, 10)",
    }
    since = (now - datetime.timedelta(days=delta_map[tr_key])).isoformat()
    bucket_expr = bucket_map[tr_key]
    sc = (scope or "all").strip().lower()
    met = "packets" if (metric or "").strip().lower() in ("packets", "pps") else "bits"
    unit = "pps" if met == "packets" else "bps"
    # Standard IMIX ~800 bytes/frame => 6400 bits/packet for packet-rate estimation when native pps absent
    imix_bits = 6400.0

    where_parts = ["ts >= ?", "LOWER(port_name) != 'lo'"]
    params: list[Any] = [since]
    scope_label = "All Network Interfaces"

    if sc == "interfaces" and interfaces:
        pair_clauses = []
        clean_ifaces = [x.strip() for x in interfaces if x and x.strip()]
        for item in clean_ifaces[:64]:
            if ":" in item:
                sw_s, pname = item.split(":", 1)
                try:
                    sw_num = int(sw_s)
                    pair_clauses.append("(switch_id = ? AND port_name = ?)")
                    params.extend([sw_num, pname])
                except ValueError:
                    pair_clauses.append("(port_name = ?)")
                    params.append(item)
            else:
                pair_clauses.append("(port_name = ?)")
                params.append(item)
        if pair_clauses:
            where_parts.append("(" + " OR ".join(pair_clauses) + ")")
            scope_label = f"Selected Interfaces ({len(clean_ifaces)})"
    elif sc == "switch" and switch_id:
        where_parts.append("switch_id = ?")
        where_parts.append("LOWER(port_name) NOT LIKE 'bridge%'")
        params.append(int(switch_id))
        sw_row = conn.execute("SELECT name FROM switches WHERE id=?", (int(switch_id),)).fetchone()
        scope_label = sw_row["name"] if sw_row else f"Switch #{switch_id}"
    elif sc == "member" and member_id:
        where_parts.append("member_id = ?")
        params.append(int(member_id))
        m_row = conn.execute("SELECT asn, shortname FROM members WHERE id=?", (int(member_id),)).fetchone()
        scope_label = f"AS{m_row['asn']} ({m_row['shortname']})" if m_row else f"Member #{member_id}"
    elif sc == "members":
        where_parts.append("member_id IS NOT NULL")
        scope_label = "Member Peering Ports"
    else:
        # `all`: Sum ALL active physical & tunnel interfaces across the exchange (avoid double-counting virtual bridge aggregates)
        has_non_bridge = conn.execute(
            "SELECT 1 FROM traffic_samples WHERE ts >= ? AND LOWER(port_name) != 'lo' AND LOWER(port_name) NOT LIKE 'bridge%' AND (in_bps > 0 OR out_bps > 0) LIMIT 1",
            (since,),
        ).fetchone()
        if has_non_bridge:
            where_parts.append("LOWER(port_name) NOT LIKE 'bridge%'")
        scope_label = "All Network Interfaces"

    where_sql = " AND ".join(where_parts)
    rows = conn.execute(
        f"""SELECT bucket, SUM(avg_in) AS in_bps, SUM(avg_out) AS out_bps
            FROM (
                SELECT {bucket_expr} AS bucket, switch_id, port_name,
                       AVG(in_bps) AS avg_in, AVG(out_bps) AS avg_out
                FROM traffic_samples
                WHERE {where_sql}
                GROUP BY bucket, switch_id, port_name
            )
            GROUP BY bucket ORDER BY bucket ASC""",
        tuple(params),
    ).fetchall()

    iface_count_row = conn.execute(
        f"SELECT COUNT(DISTINCT switch_id || ':' || port_name) AS c FROM traffic_samples WHERE {where_sql}",
        tuple(params),
    ).fetchone()
    active_ifaces = int(iface_count_row["c"]) if iface_count_row else 0

    series = []
    in_vals = []
    out_vals = []
    for r in rows:
        ib = max(0.0, float(r["in_bps"] or 0.0))
        ob = max(0.0, float(r["out_bps"] or 0.0))
        iv = (ib / imix_bits) if met == "packets" else ib
        ov = (ob / imix_bits) if met == "packets" else ob
        in_vals.append(iv)
        out_vals.append(ov)
        b = str(r["bucket"] or "")
        lbl = b[11:16] if tr_key == "24h" and len(b) >= 16 else (b[5:16] if len(b) >= 13 else b)
        series.append({
            "time": lbl,
            "ts": b,
            "in_bps": round(ib, 2),
            "out_bps": round(ob, 2),
            "in_val": round(iv, 2),
            "out_val": round(ov, 2),
            "in_gbps": round(ib / 1e9, 6),
            "out_gbps": round(ob / 1e9, 6),
        })

    def _p95(vals: list[float]) -> float:
        if not vals:
            return 0.0
        sv = sorted(vals)
        return sv[min(len(sv) - 1, int(len(sv) * 0.95))]

    return {
        "scope": sc,
        "scope_label": scope_label,
        "range": tr_key,
        "metric": met,
        "unit": unit,
        "active_interfaces": active_ifaces,
        "has_real_data": len(series) > 0,
        "current_in_bps": round(series[-1]["in_bps"], 2) if series else 0.0,
        "current_out_bps": round(series[-1]["out_bps"], 2) if series else 0.0,
        "peak_in_bps": round(max((s["in_bps"] for s in series), default=0.0), 2),
        "peak_out_bps": round(max((s["out_bps"] for s in series), default=0.0), 2),
        "current_in_val": round(in_vals[-1], 2) if in_vals else 0.0,
        "current_out_val": round(out_vals[-1], 2) if out_vals else 0.0,
        "peak_in_val": round(max(in_vals, default=0.0), 2),
        "peak_out_val": round(max(out_vals, default=0.0), 2),
        "avg_in_val": round(sum(in_vals) / len(in_vals), 2) if in_vals else 0.0,
        "avg_out_val": round(sum(out_vals) / len(out_vals), 2) if out_vals else 0.0,
        "p95_in_val": round(_p95(in_vals), 2),
        "p95_out_val": round(_p95(out_vals), 2),
        "series": series,
    }


@app.get("/api/v1/public/traffic-widget")
def public_traffic_widget(
    scope: str = "all",
    range: str = "24h",
    metric: str = "bits",
    switch_id: int = 0,
    member_id: int = 0,
    interfaces: str = "",
):
    """Public live aggregate/selected-interface traffic graph data for homepage & Page Builder."""
    conn = get_conn()
    try:
        iface_list = [x.strip() for x in (interfaces or "").split(",") if x.strip()]
        res = _query_traffic_widget(
            conn,
            scope=scope,
            time_range=range,
            metric=metric,
            switch_id=switch_id,
            member_id=member_id,
            interfaces=iface_list,
        )
        m_cnt = conn.execute("SELECT COUNT(*) AS c FROM members WHERE status='active'").fetchone()["c"]
        res["members_count"] = int(m_cnt)
        return res
    finally:
        conn.close()


@app.get("/api/v1/admin/cms/traffic-sources")
def admin_cms_traffic_sources(admin=Depends(require_admin)):
    """List real switches, polled interfaces, and active members for Page Builder metric selector."""
    conn = get_conn()
    try:
        switches = [
            dict(r)
            for r in conn.execute(
                "SELECT id, name, vendor, model, status FROM switches ORDER BY id ASC"
            ).fetchall()
        ]
        sw_map = {s["id"]: s["name"] for s in switches}
        since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=7)).isoformat()
        raw_ifaces = conn.execute(
            """SELECT switch_id, port_name,
                      MAX(in_bps) AS peak_in_bps, MAX(out_bps) AS peak_out_bps,
                      AVG(in_bps) AS avg_in_bps, AVG(out_bps) AS avg_out_bps,
                      COUNT(*) AS samples
               FROM traffic_samples
               WHERE ts >= ? AND LOWER(port_name) != 'lo'
               GROUP BY switch_id, port_name
               ORDER BY (MAX(in_bps) + MAX(out_bps)) DESC
               LIMIT 120""",
            (since,),
        ).fetchall()
        interfaces = [
            {
                "key": f"{r['switch_id']}:{r['port_name']}",
                "switch_id": r["switch_id"],
                "switch_name": sw_map.get(r["switch_id"], f"Switch #{r['switch_id']}"),
                "port_name": r["port_name"],
                "peak_in_bps": round(float(r["peak_in_bps"] or 0.0), 2),
                "peak_out_bps": round(float(r["peak_out_bps"] or 0.0), 2),
                "samples": int(r["samples"] or 0),
            }
            for r in raw_ifaces
        ]
        members = [
            dict(r)
            for r in conn.execute(
                "SELECT id, asn, shortname, name FROM members WHERE status='active' ORDER BY asn ASC"
            ).fetchall()
        ]
        return {"switches": switches, "interfaces": interfaces, "members": members}
    finally:
        conn.close()


@app.get("/api/v1/public/overview")
def public_overview():
    """Safe public corporate IXP homepage data — zero secrets, zero private switch IPs, zero member emails."""
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        members = []
        for r in conn.execute(
            """SELECT asn, name, shortname, peering_policy, port_speed_mbps, rs_client,
                      rpki_status, is_manrs_member, is_euroix_member, router_vendor, router_model, country, status
               FROM members WHERE status = 'active'
               ORDER BY port_speed_mbps DESC, asn ASC"""
        ).fetchall():
            dm = dict(r)
            dm["slug"] = slugify_member_handle(dm.get("shortname") or "", int(dm.get("asn") or 0))
            members.append(dm)
        facilities = [
            dict(r)
            for r in conn.execute(
                "SELECT id, name, shortname, city, country, peeringdb_fac_id, racks_count FROM facilities ORDER BY id ASC LIMIT 12"
            ).fetchall()
        ]
        sw_online = conn.execute("SELECT COUNT(*) AS c FROM switches WHERE status = 'online'").fetchone()["c"]
        sw_total = conn.execute("SELECT COUNT(*) AS c FROM switches").fetchone()["c"]
        tr = _query_traffic_widget(conn, scope="all", time_range="24h", metric="bits")
        total_cap = round(sum((m["port_speed_mbps"] or 0) for m in members) / 1000.0, 1)
        rpki_valid = sum(1 for m in members if (m.get("rpki_status") or "").lower() == "valid")
        rpki_pct = round((rpki_valid / len(members)) * 100.0, 1) if members else 0.0

        return {
            "exchange": {
                "ixp_name": s.get("ixp_name") or "",
                "ixp_shortname": s.get("ixp_shortname") or "OpenIX",
                "ixp_asn": int(s.get("ixp_asn") or 0),
                "ixf_id": int(s.get("ixf_id") or 0),
                "peeringdb_ix_id": int(s.get("peeringdb_ix_id") or 0),
                "city": s.get("city") or "",
                "country": s.get("country") or "",
                "peering_lan_v4": s.get("peering_lan_v4") or "",
                "peering_lan_v6": s.get("peering_lan_v6") or "",
                "vlan_id": int(s.get("vlan_id") or 100),
                "rs1_ipv4": s.get("rs1_ipv4") or "",
                "rs1_ipv6": s.get("rs1_ipv6") or "",
                "rs2_ipv4": s.get("rs2_ipv4") or "",
                "rs2_ipv6": s.get("rs2_ipv6") or "",
                "website": s.get("website") or "",
                "site_title": s.get("site_title") or "",
                "meta_description": s.get("meta_description") or "",
                "meta_keywords": s.get("meta_keywords") or "",
                "og_image_url": s.get("og_image_url") or "",
                "noc_email": s.get("noc_email") or "",
                "abuse_email": s.get("abuse_email") or "",
                "theme_layout": s.get("theme_layout") or "mega-menu",
                "color_mode": s.get("color_mode") or "light",
                "logo_light_url": s.get("logo_light_url") or "/brand/openix-logo-light.svg",
                "logo_dark_url": s.get("logo_dark_url") or "/brand/openix-logo-dark.svg",
                "favicon_url": s.get("favicon_url") or "/brand/openix-favicon.png",
                "is_manrs_member": bool(s.get("is_manrs_member")),
                "manrs_url": s.get("manrs_url") or "",
                "is_euroix_member": bool(s.get("is_euroix_member")),
                "euroix_url": s.get("euroix_url") or "",
                "speedtest_enabled": bool(s.get("speedtest_enabled", True)),
            },
            "stats": {
                "members_count": len(members),
                "rs_clients": sum(1 for m in members if m.get("rs_client")),
                "total_capacity_gbps": total_cap,
                "rpki_valid_pct": rpki_pct,
                "switches_online": sw_online,
                "switches_total": sw_total,
                "facilities_count": len(facilities),
                "current_bps": tr.get("current_in_bps", 0.0),
                "peak_bps": tr.get("peak_in_bps", 0.0),
                "has_real_traffic": bool(tr.get("has_real_data")),
            },
            "traffic": tr,
            "facilities": facilities,
            "members_preview": members[:12],
        }
    finally:
        conn.close()


@app.get("/api/v1/dashboard")
def dashboard(range: str = Query("24h", pattern="^(24h|7d|30d|1y)$"), user=Depends(require_user)):
    conn = get_conn()
    try:
        role = user.get("role") or "member"
        settings = get_settings_dict(conn)
        members = [dict(r) for r in conn.execute(
            """SELECT m.*, s.name AS switch_name
               FROM members m LEFT JOIN switches s ON s.id = m.switch_id ORDER BY m.port_speed_mbps DESC, m.asn ASC"""
        ).fetchall()]
        switches_raw = [dict(r) for r in conn.execute("SELECT id, name, hostname, vendor, model, facility, mgmt_ip, poll_type, total_ports, status, last_poll_at, last_error FROM switches ORDER BY id ASC").fetchall()]
        switches = [_strip_switch_secrets(sw, role) for sw in switches_raw]
        traffic = _query_real_traffic(conn, "aggregate", 0, range)

        total_cap_gbps = round(sum(m["port_speed_mbps"] for m in members) / 1000.0, 1)
        rpki_valid = sum(1 for m in members if m["rpki_status"] == "valid")
        rpki_pct = round((rpki_valid / len(members)) * 100.0, 1) if members else 0.0

        # Batched latest & peak traffic across ALL members (ISO-8601 TEXT comparison matching traffic_samples.ts)
        since_24h = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)).isoformat()
        member_stats_rows = conn.execute(
            """SELECT member_id, MAX(in_bps) AS peak_bps,
                      (SELECT t2.in_bps FROM traffic_samples t2
                       WHERE t2.member_id = traffic_samples.member_id ORDER BY t2.id DESC LIMIT 1) AS cur_bps
               FROM traffic_samples
               WHERE member_id IS NOT NULL AND ts >= ?
               GROUP BY member_id""",
            (since_24h,),
        ).fetchall()
        m_stats = {
            r["member_id"]: (float(r["cur_bps"] or 0.0), float(r["peak_bps"] or 0.0))
            for r in member_stats_rows
        }

        all_top_candidates = []
        for m in members:
            cur_bps, peak_bps = m_stats.get(m["id"], (0.0, 0.0))
            all_top_candidates.append({
                "id": m["id"],
                "asn": m["asn"],
                "shortname": m["shortname"],
                "port_speed_mbps": int(m["port_speed_mbps"] or 0),
                "port_speed_gbps": round(m["port_speed_mbps"] / 1000.0, 1),
                "current_bps": round(cur_bps, 2),
                "peak_bps": round(peak_bps, 2),
                "current_gbps": round(cur_bps / 1e9, 4),
                "peak_gbps": round(peak_bps / 1e9, 4),
                "rpki_status": m["rpki_status"],
            })
        all_top_candidates.sort(
            key=lambda x: (x["current_bps"], x["peak_bps"], x["port_speed_mbps"]),
            reverse=True,
        )
        top_members = all_top_candidates[:8]

        return {
            "settings": _mask_settings(settings) if role in ("admin", "superadmin") else _public_settings(settings),
            "kpis": {
                "members_count": len(members),
                "active_bgp_sessions": sum(1 for m in members if m["bgp_state"] == "Established"),
                "rs_clients": sum(1 for m in members if m["rs_client"] == 1),
                "switches_count": len(switches_raw),
                "switches_online": sum(1 for s in switches_raw if s["status"] == "online"),
                "total_capacity_gbps": total_cap_gbps,
                "current_bps": traffic["current_in_bps"],
                "peak_bps": traffic["peak_in_bps"],
                "p95_bps": traffic["p95_in_bps"],
                "current_gbps": traffic["current_in_gbps"],
                "peak_gbps": traffic["peak_in_gbps"],
                "p95_gbps": traffic["p95_in_gbps"],
                "prefixes_v4": sum(m["prefixes_v4"] for m in members),
                "prefixes_v6": sum(m["prefixes_v6"] for m in members),
                "rpki_valid_pct": rpki_pct,
                "has_real_traffic": traffic["has_real_data"],
            },
            "traffic": traffic,
            "top_members": top_members,
            "switches": switches,
        }
    finally:
        conn.close()


@app.get("/api/v1/public/embed/member/{asn}")
def public_embed_member_traffic(
    asn: str,
    range: str = Query("24h", pattern="^(24h|7d|30d|1y)$"),
):
    """Public read-only live traffic payload for embeddable member iframe widgets."""
    clean_asn = re.sub(r"[^0-9]", "", str(asn or ""))
    if not clean_asn:
        raise HTTPException(400, "Invalid ASN")
    asn_int = int(clean_asn)
    conn = get_conn()
    try:
        m = conn.execute(
            "SELECT id, asn, name, shortname, port_speed_mbps, status FROM members WHERE asn=? LIMIT 1",
            (asn_int,),
        ).fetchone()
        if not m:
            raise HTTPException(404, f"AS{asn_int} not found on this exchange.")
        # Strict monitoring ownership check: if an operator owns this ASN and disabled public traffic graphs, block unauthorized external embeds!
        owner = conn.execute(
            "SELECT public_profile_enabled, profile_visibility_json FROM users WHERE active_asn=? OR peeringdb_asns LIKE ? LIMIT 1",
            (asn_int, f"%{asn_int}%"),
        ).fetchone()
        if owner:
            try:
                vis = json.loads(owner["profile_visibility_json"] or "{}")
            except Exception:
                vis = {}
            if owner["public_profile_enabled"] == 0 and vis.get("show_traffic_graph") is False:
                raise HTTPException(403, f"Live traffic embedding for AS{asn_int} is restricted by the ASN owner.")
        s = get_settings_dict(conn)
        traffic = _query_real_traffic(conn, "member", int(m["id"]), range)
        return JSONResponse(
            content={
                "member": {
                    "asn": int(m["asn"]),
                    "name": m["name"],
                    "shortname": m["shortname"],
                    "port_speed_mbps": int(m["port_speed_mbps"] or 0),
                },
                "exchange": {
                    "ixp_name": s.get("ixp_name", ""),
                    "ixp_shortname": s.get("ixp_shortname", ""),
                    "website": s.get("website", ""),
                },
                "traffic": traffic,
            },
            headers={
                "Cache-Control": "public, max-age=15",
                "Content-Security-Policy": "frame-ancestors *",
            },
        )
    finally:
        conn.close()


@app.get("/api/v1/public/embed/aggregate")
def public_embed_aggregate_traffic(
    range: str = Query("24h", pattern="^(24h|7d|30d|1y)$"),
):
    """Public read-only aggregate IXP traffic payload for embeddable iframe widgets."""
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        traffic = _query_real_traffic(conn, "aggregate", 0, range)
        return JSONResponse(
            content={
                "exchange": {
                    "ixp_name": s.get("ixp_name", ""),
                    "ixp_shortname": s.get("ixp_shortname", ""),
                    "website": s.get("website", ""),
                },
                "traffic": traffic,
            },
            headers={
                "Cache-Control": "public, max-age=15",
                "Content-Security-Policy": "frame-ancestors *",
            },
        )
    finally:
        conn.close()


@app.get("/api/v1/traffic")
def get_traffic(
    scope: str = Query("aggregate", pattern="^(aggregate|switch|member)$"),
    target_id: int = Query(0),
    range: str = Query("24h", pattern="^(24h|7d|30d|1y)$"),
    user=Depends(require_user),
):
    conn = get_conn()
    try:
        data = _query_real_traffic(conn, scope, target_id, range)
        if scope == "member":
            m = conn.execute("SELECT asn, shortname FROM members WHERE id=?", (target_id,)).fetchone()
            data["label"] = f"AS{m['asn']} · {m['shortname']}" if m else "Member"
        elif scope == "switch":
            s = conn.execute("SELECT name, facility FROM switches WHERE id=?", (target_id,)).fetchone()
            data["label"] = f"{s['name']} ({s['facility']})" if s else "Switch"
        else:
            data["label"] = "Aggregate Exchange Traffic"
        return data
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Members CRUD + Real Config Generator
# ---------------------------------------------------------------------------
class MemberCreateIn(BaseModel):
    asn: int = Field(..., ge=1, le=4294967295)
    name: str = Field(..., min_length=2, max_length=160)
    shortname: str = Field(..., min_length=2, max_length=60)
    org_type: str = "ISP"
    peering_policy: str = "Open"
    ipv4: str = ""
    ipv6: str = ""
    mac_address: str = ""
    switch_id: Optional[int] = None
    port_name: str = ""
    port_speed_mbps: int = 10000
    rs_client: bool = True
    rpki_status: str = "unknown"
    irr_as_set: str = ""
    max_prefix_v4: int = 500
    max_prefix_v6: int = 100
    prefixes_v4: int = 0
    prefixes_v6: int = 0
    website: str = ""
    noc_email: str = ""
    is_manrs_member: bool = False
    is_euroix_member: bool = False
    router_vendor: str = ""
    router_model: str = ""
    country: str = ""
    status: str = "active"
    bgp_state: str = "Configured"


@app.get("/api/v1/members")
def list_members(
    q: str = "",
    policy: str = "",
    rpki: str = "",
    page: int = Query(1, ge=1),
    per_page: int = Query(25, ge=1, le=1000),
    user=Depends(require_user),
):
    conn = get_conn()
    try:
        where = []
        params: list[Any] = []
        ql = q.strip().lower()
        if ql:
            like = f"%{ql}%"
            asn_q = ql[2:] if re.match(r"^as\d+$", ql) else ql
            asn_like = f"%{asn_q}%"
            where.append("(LOWER(m.name) LIKE ? OR LOWER(m.shortname) LIKE ? OR CAST(m.asn AS TEXT) LIKE ? OR LOWER(m.ipv4) LIKE ? OR LOWER(m.ipv6) LIKE ?)")
            params.extend([like, like, asn_like, like, like])
        if policy:
            where.append("LOWER(m.peering_policy) = LOWER(?)")
            params.append(policy.strip())
        if rpki:
            where.append("LOWER(m.rpki_status) = LOWER(?)")
            params.append(rpki.strip())
        where_sql = ("WHERE " + " AND ".join(where)) if where else ""

        total = conn.execute(f"SELECT COUNT(*) AS c FROM members m {where_sql}", params).fetchone()["c"]
        total_pages = max(1, (total + per_page - 1) // per_page)
        safe_page = min(page, total_pages)
        offset = (safe_page - 1) * per_page
        rows = conn.execute(
            f"""SELECT m.*, s.name AS switch_name
                FROM members m LEFT JOIN switches s ON s.id = m.switch_id
                {where_sql}
                ORDER BY m.port_speed_mbps DESC, m.asn ASC
                LIMIT ? OFFSET ?""",
            params + [per_page, offset],
        ).fetchall()

        ids = [r["id"] for r in rows]
        latest_bps: dict[int, float] = {}
        if ids:
            placeholders = ",".join("?" for _ in ids)
            t_rows = conn.execute(
                f"""SELECT t.member_id, t.in_bps
                    FROM traffic_samples t
                    INNER JOIN (
                      SELECT member_id, MAX(id) AS max_id FROM traffic_samples WHERE member_id IN ({placeholders}) GROUP BY member_id
                    ) l ON t.id = l.max_id""",
                ids,
            ).fetchall()
            latest_bps = {tr["member_id"]: round((tr["in_bps"] or 0) / 1e9, 3) for tr in t_rows}

        out = []
        for r in rows:
            d = dict(r)
            d["is_manrs_member"] = bool(d.get("is_manrs_member"))
            d["is_euroix_member"] = bool(d.get("is_euroix_member"))
            d["slug"] = slugify_member_handle(d.get("shortname") or "", int(d.get("asn") or 0))
            d["current_in_gbps"] = latest_bps.get(d["id"], 0.0)
            d["has_real_traffic"] = d["id"] in latest_bps
            out.append(d)
        return {"items": out, "total": total, "page": safe_page, "per_page": per_page, "total_pages": total_pages}
    finally:
        conn.close()


def _resolve_member_row(conn, member_ref: str):
    """Resolve a member by username/slug ('osnet', 'yzsunucum', 'as212513'), numeric ID ('1'), or ASN ('212513')."""
    ref_raw = (member_ref or "").strip()
    if not ref_raw:
        return None
    ref_low = ref_raw.lower()
    base_sql = (
        "SELECT m.*, s.name AS switch_name, s.vendor AS switch_vendor, s.model AS switch_model, s.facility AS switch_facility "
        "FROM members m LEFT JOIN switches s ON s.id = m.switch_id"
    )
    # 1) Numeric ID or ASN (100% backward compatible with /customer/detail/1 and /customer/detail/212513)
    if ref_raw.isdigit():
        num = int(ref_raw)
        row = conn.execute(f"{base_sql} WHERE m.id=?", (num,)).fetchone()
        if row:
            return row
        return conn.execute(f"{base_sql} WHERE m.asn=? LIMIT 1", (num,)).fetchone()

    # 2) Explicit 'as<ASN>' handle (e.g. as212513)
    m_as = re.match(r"^as(\d+)$", ref_low)
    if m_as:
        row = conn.execute(f"{base_sql} WHERE m.asn=? LIMIT 1", (int(m_as.group(1)),)).fetchone()
        if row:
            return row

    # 3) Linked user username match (users.username -> peeringdb_asns)
    try:
        u_row = conn.execute(
            "SELECT username, peeringdb_asns FROM users WHERE LOWER(username)=? LIMIT 1",
            (ref_low,),
        ).fetchone()
        if u_row:
            asns = json.loads(u_row["peeringdb_asns"] or "[]")
            for a in asns:
                try:
                    row = conn.execute(f"{base_sql} WHERE m.asn=? LIMIT 1", (int(a),)).fetchone()
                    if row:
                        return row
                except Exception:
                    continue
    except Exception:
        pass

    # 4) Exact slugified shortname / name match (e.g. 'osnet', 'rokr-services-bv', 'network-plus')
    all_rows = conn.execute(f"{base_sql} ORDER BY m.id ASC").fetchall()
    for r in all_rows:
        if slugify_member_handle(r["shortname"] or "", int(r["asn"] or 0)) == ref_low:
            return r
    for r in all_rows:
        if slugify_member_handle(r["name"] or "", int(r["asn"] or 0)) == ref_low:
            return r
    # 5) Trailing -as<ASN> slug fallback (e.g. osnet-as212513)
    m_tail = re.search(r"-as(\d+)$", ref_low)
    if m_tail:
        return conn.execute(f"{base_sql} WHERE m.asn=? LIMIT 1", (int(m_tail.group(1)),)).fetchone()
    return None


@app.get("/api/v1/members/{member_ref}")
async def get_member(member_ref: str, range: str = Query("24h", pattern="^(24h|7d|30d|1y)$"), user=Depends(optional_user)):
    conn = get_conn()
    try:
        settings = get_settings_dict(conn)
        is_authed = user is not None
        is_admin_or_staff = is_authed and (user.get("role") in ("admin", "staff"))
        row = _resolve_member_row(conn, member_ref)
        if not row:
            raise HTTPException(404, "Member not found.")
        d = dict(row)
        d["is_manrs_member"] = bool(d.get("is_manrs_member"))
        d["is_euroix_member"] = bool(d.get("is_euroix_member"))
        d["slug"] = slugify_member_handle(d.get("shortname") or "", int(d.get("asn") or 0))
        real_id = int(d["id"])
        traffic = _query_real_traffic(conn, "member", real_id, range)
        # Fetch linked patch panels / cross-connects for this member
        patch_panels = [
            dict(p)
            for p in conn.execute(
                "SELECT id, facility, cabinet, panel_name, port_label, fiber_type, switch_port, loa_ref, status, updated_at FROM patch_panels WHERE member_id=? ORDER BY id ASC",
                (real_id,),
            ).fetchall()
        ]
        # Strip sensitive fields for unauthenticated public visitors
        if not is_authed:
            d.pop("noc_email", None)
            d.pop("mac_address", None)
            patch_panels = []
        elif not is_admin_or_staff:
            # Member users can view their own patch panels (matching active_asn/peeringdb_asns)
            uid = int(user["sub"])
            u_asns = _get_user_asns(conn, uid)
            if int(d.get("asn") or 0) not in u_asns:
                patch_panels = []
    finally:
        conn.close()

    # Auto-resolve RPKI & announced prefix counts on demand if still 'unknown'
    if (d.get("rpki_status") or "unknown").lower() in ("unknown", ""):
        live_rpki = await verify_asn_rpki(int(d["asn"]))
        d["rpki_status"] = live_rpki["rpki_status"]
        if not d.get("prefixes_v4"):
            d["prefixes_v4"] = live_rpki["prefixes_v4"]
        if not d.get("prefixes_v6"):
            d["prefixes_v6"] = live_rpki["prefixes_v6"]
        conn2 = get_conn()
        try:
            conn2.execute(
                "UPDATE members SET rpki_status=?, prefixes_v4=?, prefixes_v6=? WHERE id=?",
                (d["rpki_status"], int(d["prefixes_v4"]), int(d["prefixes_v6"]), real_id),
            )
            conn2.commit()
        finally:
            conn2.close()

    configs = (
        {
            "bird2": generate_config("bird2", d, settings),
            "mikrotik": generate_config("mikrotik", d, settings),
            "frr": generate_config("frr", d, settings),
            "arista": generate_config("arista", d, settings),
        }
        if is_authed
        else {}
    )
    return {
        "member": d,
        "traffic": traffic,
        "patch_panels": patch_panels,
        "configs": configs,
        "public_view": not is_authed,
        "exchange": {
            "ixp_name": settings.get("ixp_name") or "OpenIX",
            "ixp_shortname": settings.get("ixp_shortname") or "OpenIX",
            "ixp_asn": settings.get("ixp_asn") or 0,
            "vlan_id": settings.get("vlan_id") or 1,
            "rs1_ipv4": settings.get("rs1_ipv4") or "",
            "rs1_ipv6": settings.get("rs1_ipv6") or "",
            "rs2_ipv4": settings.get("rs2_ipv4") or "",
            "rs2_ipv6": settings.get("rs2_ipv6") or "",
        },
    }


@app.post("/api/v1/members")
async def create_member(body: MemberCreateIn, request: Request, admin=Depends(require_admin)):
    rpki_status = body.rpki_status
    prefixes_v4 = body.prefixes_v4
    prefixes_v6 = body.prefixes_v6
    if not rpki_status or rpki_status == "unknown":
        live_rpki = await verify_asn_rpki(body.asn)
        rpki_status = live_rpki["rpki_status"]
        if prefixes_v4 == 0:
            prefixes_v4 = live_rpki["prefixes_v4"]
        if prefixes_v6 == 0:
            prefixes_v6 = live_rpki["prefixes_v6"]

    conn = get_conn()
    try:
        now_d = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
        status_val = (body.status or "active").strip() or "active"
        bgp_state_val = (body.bgp_state or "Configured").strip() or "Configured"
        rv = (body.router_vendor or "").strip().lower()
        rm = (body.router_model or "").strip()[:64]
        cc = (body.country or "").strip().upper()[:2]
        if not cc:
            cc = await asyncio.to_thread(resolve_asn_country, body.asn)
        clean_mac = normalize_mac(body.mac_address) or body.mac_address.strip()
        if not rv and clean_mac:
            rv, det_model = await asyncio.to_thread(detect_vendor_from_mac, clean_mac, True)
            if not rm and det_model:
                rm = det_model
        cur = conn.execute(
            """INSERT INTO members
               (asn, name, shortname, org_type, peering_policy, ipv4, ipv6, mac_address, switch_id, port_name,
                port_speed_mbps, rs_client, rpki_status, irr_as_set, max_prefix_v4, max_prefix_v6,
                prefixes_v4, prefixes_v6, bgp_state, website, noc_email, is_manrs_member, is_euroix_member,
                router_vendor, router_model, country, status, joined_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                body.asn, body.name, body.shortname, body.org_type, body.peering_policy,
                body.ipv4, body.ipv6, clean_mac, body.switch_id, body.port_name,
                body.port_speed_mbps, 1 if body.rs_client else 0, rpki_status,
                body.irr_as_set or f"AS{body.asn}", body.max_prefix_v4, body.max_prefix_v6,
                prefixes_v4, prefixes_v6, bgp_state_val, body.website, body.noc_email,
                1 if body.is_manrs_member else 0, 1 if body.is_euroix_member else 0,
                rv, rm, cc, status_val, now_d,
            ),
        )
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "member.create",
            "member",
            cur.lastrowid,
            f"Created member AS{body.asn} ({body.shortname}, {body.port_speed_mbps // 1000}G)",
            _req_ip(request),
        )
        emit_notification(
            conn,
            "peering",
            "info",
            f"New Peering Member: AS{body.asn}",
            f"{body.name} (AS{body.asn}, {body.port_speed_mbps // 1000}G, RPKI: {rpki_status}) added to IXP fabric.",
            {"asn": body.asn, "member_id": cur.lastrowid},
        )
        dup_warn = ""
        if (body.noc_email or "").strip():
            dups = conn.execute(
                "SELECT asn, shortname FROM members WHERE LOWER(noc_email)=LOWER(?) AND asn!=?",
                (body.noc_email.strip(), int(body.asn)),
            ).fetchall()
            if dups:
                dup_warn = "Duplicate noc_email shared with: " + ", ".join(f"AS{d['asn']} ({d['shortname']})" for d in dups[:5])
        return {"ok": True, "id": cur.lastrowid, "rpki_status": rpki_status, "duplicate_noc_email_warning": dup_warn}
    except Exception as e:
        raise HTTPException(400, f"Could not create member: {e}")
    finally:
        conn.close()


@app.put("/api/v1/members/{member_id}")
async def update_member(member_id: int, body: MemberCreateIn, request: Request, admin=Depends(require_admin)):
    rpki_status = body.rpki_status
    prefixes_v4 = body.prefixes_v4
    prefixes_v6 = body.prefixes_v6
    if not rpki_status or rpki_status == "unknown":
        live_rpki = await verify_asn_rpki(body.asn)
        rpki_status = live_rpki["rpki_status"]
        if prefixes_v4 == 0:
            prefixes_v4 = live_rpki["prefixes_v4"]
        if prefixes_v6 == 0:
            prefixes_v6 = live_rpki["prefixes_v6"]
    conn = get_conn()
    try:
        if not conn.execute("SELECT id FROM members WHERE id=?", (member_id,)).fetchone():
            raise HTTPException(404, "Member not found.")
        status_val = (body.status or "active").strip() or "active"
        bgp_state_val = (body.bgp_state or "Configured").strip() or "Configured"
        rv = (body.router_vendor or "").strip().lower()
        rm = (body.router_model or "").strip()[:64]
        cc = (body.country or "").strip().upper()[:2]
        if not cc:
            cc = await asyncio.to_thread(resolve_asn_country, body.asn)
        clean_mac = normalize_mac(body.mac_address) or body.mac_address.strip()
        if not rv and clean_mac:
            rv, det_model = await asyncio.to_thread(detect_vendor_from_mac, clean_mac, True)
            if not rm and det_model:
                rm = det_model
        conn.execute(
            """UPDATE members
               SET asn=?, name=?, shortname=?, org_type=?, peering_policy=?, ipv4=?, ipv6=?, mac_address=?,
                   switch_id=?, port_name=?, port_speed_mbps=?, rs_client=?, rpki_status=?, irr_as_set=?,
                   max_prefix_v4=?, max_prefix_v6=?, prefixes_v4=?, prefixes_v6=?, bgp_state=?,
                   website=?, noc_email=?, is_manrs_member=?, is_euroix_member=?,
                   router_vendor=?, router_model=?, country=?, status=?
               WHERE id=?""",
            (
                body.asn, body.name, body.shortname, body.org_type, body.peering_policy,
                body.ipv4, body.ipv6, clean_mac, body.switch_id, body.port_name,
                body.port_speed_mbps, 1 if body.rs_client else 0, rpki_status,
                body.irr_as_set or f"AS{body.asn}", body.max_prefix_v4, body.max_prefix_v6,
                prefixes_v4, prefixes_v6, bgp_state_val, body.website, body.noc_email,
                1 if body.is_manrs_member else 0, 1 if body.is_euroix_member else 0,
                rv, rm, cc, status_val, member_id,
            ),
        )
        conn.commit()
        invalidate_seo_cache()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "member.update",
            "member",
            member_id,
            f"Updated member #{member_id} AS{body.asn} ({body.shortname}, status={status_val}, bgp={bgp_state_val})",
            _req_ip(request),
        )
        dup_warn = ""
        if (body.noc_email or "").strip():
            dups = conn.execute(
                "SELECT asn, shortname FROM members WHERE LOWER(noc_email)=LOWER(?) AND id!=?",
                (body.noc_email.strip(), member_id),
            ).fetchall()
            if dups:
                dup_warn = "Duplicate noc_email shared with: " + ", ".join(f"AS{d['asn']} ({d['shortname']})" for d in dups[:5])
        return {"ok": True, "rpki_status": rpki_status, "router_vendor": rv, "router_model": rm, "duplicate_noc_email_warning": dup_warn}
    finally:
        conn.close()


class ProvisionMemberLoginIn(BaseModel):
    password: Optional[str] = None
    email: Optional[str] = None
    send_email: bool = False


@app.post("/api/v1/admin/members/{member_id}/provision-login")
def admin_provision_member_login(
    member_id: int,
    request: Request,
    body: Optional[ProvisionMemberLoginIn] = None,
    admin=Depends(require_admin),
):
    """Auto-create or reset a portal member login with canonical `as{asn}` username."""
    payload = body or ProvisionMemberLoginIn()
    conn = get_conn()
    try:
        member = conn.execute("SELECT * FROM members WHERE id=?", (member_id,)).fetchone()
        if not member:
            raise HTTPException(404, "Member not found.")
        asn = int(member["asn"])
        canonical_u = f"as{asn}"
        explicit_email = (payload.email or "").strip().lower()
        noc_email = (member["noc_email"] or "").strip().lower()
        fallback_email = f"as{asn}@member.local"
        desired_email = explicit_email or noc_email or fallback_email

        plain_pw = (payload.password or "").strip()
        if len(plain_pw) < 6:
            plain_pw = secrets.token_urlsafe(12)[:14]
        pw_hash = _hash_password(plain_pw)

        full_name = (member["name"] or "").strip() or f"AS{asn}"
        company_name = (member["name"] or member["shortname"] or "").strip() or f"AS{asn}"

        # Locate existing member portal account (never overwrite admin/staff accounts)
        existing = conn.execute(
            """SELECT * FROM users
               WHERE role NOT IN ('admin', 'staff')
                 AND (LOWER(username) = LOWER(?) OR active_asn = ?)
               ORDER BY CASE WHEN LOWER(username) = LOWER(?) THEN 0 ELSE 1 END, id ASC
               LIMIT 1""",
            (canonical_u, asn, canonical_u),
        ).fetchone()
        if not existing and desired_email:
            by_email = conn.execute(
                "SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1",
                (desired_email,),
            ).fetchone()
            if by_email:
                if by_email["role"] in ("admin", "staff"):
                    if explicit_email:
                        raise HTTPException(400, "Specified email belongs to an administrator/staff account.")
                    desired_email = fallback_email
                else:
                    existing = by_email

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        created = False

        if existing:
            user_id = int(existing["id"])
            cur_username = (existing["username"] if "username" in existing.keys() else "") or ""
            final_username = cur_username.strip() or _build_asn_username(conn, asn, exclude_user_id=user_id)

            final_email = (existing["email"] or "").strip().lower()
            if explicit_email and explicit_email != final_email:
                clash = conn.execute(
                    "SELECT id FROM users WHERE LOWER(email)=LOWER(?) AND id != ? LIMIT 1",
                    (explicit_email, user_id),
                ).fetchone()
                if clash:
                    raise HTTPException(400, "Email address is already in use by another account.")
                final_email = explicit_email

            try:
                cur_asns = [int(a) for a in json.loads(existing["peeringdb_asns"] or "[]") if int(a) > 0]
            except Exception:
                cur_asns = []
            if asn not in cur_asns:
                cur_asns.insert(0, asn)

            conn.execute(
                """UPDATE users
                   SET email=?, username=?, full_name=?, company_name=?, password_hash=?, active_asn=?, peeringdb_asns=?
                   WHERE id=?""",
                (final_email, final_username, full_name, company_name, pw_hash, asn, json.dumps(cur_asns), user_id),
            )
        else:
            created = True
            final_username = _build_asn_username(conn, asn)
            final_email = desired_email
            # Avoid UNIQUE(email) collision if fallback/noc_email is already taken
            if conn.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(?) LIMIT 1", (final_email,)).fetchone():
                if explicit_email:
                    raise HTTPException(400, "Email address is already in use by another account.")
                base_local = f"as{asn}"
                cand_email = f"{base_local}@member.local"
                idx = 2
                while conn.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(?) LIMIT 1", (cand_email,)).fetchone():
                    cand_email = f"{base_local}_{idx}@member.local"
                    idx += 1
                final_email = cand_email

            cur = conn.execute(
                """INSERT INTO users
                   (email, username, full_name, role, password_hash, auth_provider, peeringdb_asns, active_asn, company_name, created_at)
                   VALUES (?, ?, ?, 'member', ?, 'local', ?, ?, ?, ?)""",
                (final_email, final_username, full_name, pw_hash, json.dumps([asn]), asn, company_name, now_iso),
            )
            user_id = int(cur.lastrowid)

        conn.commit()

        email_sent = False
        s = get_settings_dict(conn)
        if payload.send_email and s.get("mail_provider", "none") != "none" and "@" in final_email and not final_email.endswith(".local"):
            try:
                ixp_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX"
                portal_url = (s.get("website") or "").strip().rstrip("/") or str(request.base_url).rstrip("/")
                subj = f"[{s.get('ixp_shortname') or 'OpenIX'}] Member Portal Credentials for AS{asn}"
                body_txt = (
                    f"Hello {full_name},\n\n"
                    f"Your {ixp_name} Member Portal account for AS{asn} is ready.\n\n"
                    f"Portal URL: {portal_url}/login\n"
                    f"Username: {final_username}\n"
                    f"Email: {final_email}\n"
                    f"Password: {plain_pw}\n\n"
                    f"You may sign in using your username ({final_username}) or email address, or via PeeringDB OAuth2.\n"
                    f"Please change your password after your first sign-in."
                )
                import html as _html
                body_html = (
                    f"<p>Hello <strong>{_html.escape(full_name)}</strong>,</p>"
                    f"<p>Your <strong>{_html.escape(ixp_name)}</strong> Member Portal account for <strong>AS{asn}</strong> is ready.</p>"
                    f"<ul>"
                    f"<li><strong>Portal URL:</strong> <a href=\"{_html.escape(portal_url, quote=True)}/login\">{_html.escape(portal_url)}/login</a></li>"
                    f"<li><strong>Username:</strong> <code>{_html.escape(final_username)}</code></li>"
                    f"<li><strong>Email:</strong> <code>{_html.escape(final_email)}</code></li>"
                    f"<li><strong>Password:</strong> <code>{_html.escape(plain_pw)}</code></li>"
                    f"</ul>"
                    f"<p>You may sign in using your username (<code>{_html.escape(final_username)}</code>) or email address, or via PeeringDB OAuth2. "
                    f"Please change your password after your first sign-in.</p>"
                )
                send_mail_with_settings(s, final_email, subj, body_txt, body_html, include_unsubscribe=False)
                email_sent = True
            except Exception:
                email_sent = False

        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "member.provision_login",
            "member",
            member_id,
            f"{'Provisioned new' if created else 'Reset'} portal login for AS{asn} (username={final_username}, email={final_email}, email_sent={email_sent})",
            _req_ip(request),
        )
        return {
            "ok": True,
            "created": created,
            "user_id": user_id,
            "username": final_username,
            "email": final_email,
            "password": plain_pw,
            "asn": asn,
            "email_sent": email_sent,
        }
    finally:
        conn.close()


@app.post("/api/v1/admin/members/detect-routers")
async def admin_detect_member_routers(request: Request, force: bool = False, admin=Depends(require_admin)):
    """Auto-detect connected peer router/hypervisor/OS platforms via MikroTik ARP/Neighbor tables + IEEE MAC OUI."""
    conn = get_conn()
    try:
        switches = [
            dict(r)
            for r in conn.execute(
                "SELECT id, name, mgmt_ip, poll_type, api_username, api_password, api_port FROM switches WHERE mgmt_ip != ''"
            ).fetchall()
        ]
        members = [
            dict(r)
            for r in conn.execute(
                "SELECT id, asn, name, ipv4, ipv6, mac_address, router_vendor, router_model, country FROM members"
            ).fetchall()
        ]
    finally:
        conn.close()

    # 1) Gather live ARP / IPv6 ND / LLDP-CDP-MNDP tables from all MikroTik switches
    ip_neighbors: dict[str, dict[str, str]] = {}
    polled_switches = 0
    for sw in switches:
        if sw.get("api_username") and sw.get("api_password") and (
            "mikrotik" in (sw.get("poll_type") or "").lower()
            or "ssh" in (sw.get("poll_type") or "").lower()
            or "rest" in (sw.get("poll_type") or "").lower()
        ):
            try:
                res = await asyncio.to_thread(
                    probe_mikrotik_peer_macs_and_neighbors,
                    sw["mgmt_ip"],
                    sw["api_username"],
                    sw["api_password"],
                    int(sw.get("api_port") or 22) if int(sw.get("api_port") or 22) != 80 and int(sw.get("api_port") or 22) != 443 else 22,
                )
                ip_neighbors.update(res)
                polled_switches += 1
            except Exception:
                continue

    # 2) Fingerprint each member via Neighbor LLDP/CDP/MNDP -> MAC OUI
    updated = 0
    detected = 0
    details = []
    conn = get_conn()
    try:
        for m in members:
            v4 = (m.get("ipv4") or "").strip().split("/")[0]
            v6 = (m.get("ipv6") or "").strip().split("/")[0].lower()
            nbr = ip_neighbors.get(v4) or ip_neighbors.get(v6) or {}
            mac = normalize_mac(nbr.get("mac") or m.get("mac_address") or "")
            existing_vendor = (m.get("router_vendor") or "").strip()
            existing_model = (m.get("router_model") or "").strip()
            existing_country = (m.get("country") or "").strip().upper()

            vid, model = "", ""
            # Prefer live LLDP/CDP/MNDP platform/board string when present
            nbr_text = " ".join([x for x in (nbr.get("platform"), nbr.get("board"), nbr.get("version")) if x]).strip()
            if nbr_text:
                vid, model = classify_vendor_text(nbr_text)
            if not vid and mac:
                vid, model = await asyncio.to_thread(detect_vendor_from_mac, mac, True)

            new_country = existing_country
            if not new_country and m.get("asn"):
                new_country = await asyncio.to_thread(resolve_asn_country, int(m["asn"]))

            if vid:
                detected += 1
            # Upgrade legacy LAA MAC incorrectly stored as 'linux' to 'private-localadmin'
            upgrade_laa = (existing_vendor == "linux" and vid == "private-localadmin")
            new_mac = mac or (m.get("mac_address") or "")
            new_vendor = vid if (force or upgrade_laa or not existing_vendor) and vid else existing_vendor
            new_model = model if (force or upgrade_laa or not existing_model) and model else existing_model
            if (
                new_mac != (m.get("mac_address") or "")
                or new_vendor != existing_vendor
                or new_model != existing_model
                or new_country != existing_country
            ):
                conn.execute(
                    "UPDATE members SET mac_address=?, router_vendor=?, router_model=?, country=? WHERE id=?",
                    (new_mac, new_vendor, new_model, new_country, m["id"]),
                )
                updated += 1
            if new_vendor or new_mac or new_country:
                details.append({
                    "asn": m["asn"],
                    "name": m["name"],
                    "mac": new_mac,
                    "router_vendor": new_vendor,
                    "router_model": new_model,
                    "country": new_country,
                })
        conn.commit()
        invalidate_seo_cache()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "members.detect_routers",
            "members",
            "all",
            f"Auto-detected router/OS vendors across {len(members)} peers ({detected} identified, {updated} updated, {polled_switches} switches polled)",
            _req_ip(request),
        )
    finally:
        conn.close()

    return {
        "ok": True,
        "polled_switches": polled_switches,
        "arp_entries": len(ip_neighbors),
        "scanned": len(members),
        "detected": detected,
        "updated": updated,
        "details": details[:100],
    }


@app.post("/api/v1/members/refresh-rpki")
async def refresh_members_rpki(admin=Depends(require_admin)):
    """Live-verifies RPKI ROA status, announced prefix counts, and MANRS membership for all members."""
    conn = get_conn()
    try:
        rows = conn.execute("SELECT id, asn FROM members ORDER BY id ASC").fetchall()
    finally:
        conn.close()

    sem = asyncio.Semaphore(4)

    async def _check(row):
        async with sem:
            info = await verify_asn_rpki(int(row["asn"]))
            return row["id"], int(row["asn"]), info

    manrs_task = asyncio.create_task(fetch_manrs_asns())
    results = await asyncio.gather(*[_check(r) for r in rows], return_exceptions=True)
    manrs_asns = await manrs_task
    updated = 0
    manrs_matched = 0
    conn = get_conn()
    try:
        for item in results:
            if isinstance(item, tuple):
                mid, asn_val, info = item
                if asn_val in manrs_asns:
                    conn.execute(
                        "UPDATE members SET rpki_status=?, prefixes_v4=?, prefixes_v6=?, is_manrs_member=1 WHERE id=?",
                        (info["rpki_status"], int(info["prefixes_v4"]), int(info["prefixes_v6"]), mid),
                    )
                    manrs_matched += 1
                else:
                    conn.execute(
                        "UPDATE members SET rpki_status=?, prefixes_v4=?, prefixes_v6=? WHERE id=?",
                        (info["rpki_status"], int(info["prefixes_v4"]), int(info["prefixes_v6"]), mid),
                    )
                updated += 1
        conn.commit()
        return {"ok": True, "updated": updated, "manrs_matched": manrs_matched}
    finally:
        conn.close()


class BulkDeleteMembersIn(BaseModel):
    ids: list[int] = []
    delete_all: bool = False
    org_type: str = ""


@app.post("/api/v1/members/bulk-delete")
def bulk_delete_members(body: BulkDeleteMembersIn, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        if body.delete_all:
            if body.org_type.strip().lower() == "imported":
                cur = conn.execute("DELETE FROM members WHERE LOWER(org_type) IN ('peeringdb', 'euro-ix')")
            elif body.org_type.strip():
                cur = conn.execute("DELETE FROM members WHERE LOWER(org_type)=LOWER(?)", (body.org_type.strip(),))
            else:
                cur = conn.execute("DELETE FROM members")
            deleted = cur.rowcount
        elif body.ids:
            clean_ids = [int(x) for x in body.ids if int(x) > 0]
            if not clean_ids:
                return {"ok": True, "deleted": 0}
            ph = ",".join("?" for _ in clean_ids)
            cur = conn.execute(f"DELETE FROM members WHERE id IN ({ph})", clean_ids)
            deleted = cur.rowcount
        else:
            deleted = 0
        conn.commit()
        if deleted > 0:
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "member.bulk_delete",
                "member",
                "bulk",
                f"Bulk deleted {deleted} members (delete_all={body.delete_all}, org_type='{body.org_type}')",
                _req_ip(request),
            )
        return {"ok": True, "deleted": deleted}
    finally:
        conn.close()


@app.delete("/api/v1/members/{member_id}")
def delete_member(member_id: int, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT asn, shortname FROM members WHERE id=?", (member_id,)).fetchone()
        conn.execute("DELETE FROM members WHERE id=?", (member_id,))
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "member.delete",
            "member",
            member_id,
            f"Deleted member #{member_id}" + (f" AS{row['asn']} ({row['shortname']})" if row else ""),
            _req_ip(request),
        )
        return {"ok": True}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Real Switches CRUD + Live Connection Test + Manual Poll
# ---------------------------------------------------------------------------
class SwitchCreateIn(BaseModel):
    name: str
    hostname: str = ""
    vendor: str = "MikroTik"
    model: str = ""
    facility: str = ""
    mgmt_ip: str
    poll_type: str = "mikrotik_ssh"  # mikrotik_ssh | mikrotik_rest | snmp_v2c
    snmp_community: str = "public"
    snmp_port: int = 161
    api_username: str = ""
    api_password: str = ""
    api_port: int = 22
    total_ports: int = 32


@app.post("/api/v1/switches/test")
async def test_switch_connection(body: SwitchCreateIn, admin=Depends(require_admin)):
    """Performs a genuine live network connection test to the target switch/router."""
    try:
        res = await asyncio.to_thread(_poll_single_switch_sync, body.model_dump())
        return {
            "ok": True,
            "identity": res.get("identity", ""),
            "interface_count": len(res.get("interfaces") or []),
            "sample_interfaces": [i["name"] for i in (res.get("interfaces") or [])[:15]],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:300]}


@app.get("/api/v1/switches")
def list_switches(user=Depends(require_user)):
    conn = get_conn()
    try:
        role = user.get("role") or "member"
        switches = [dict(r) for r in conn.execute(
            "SELECT id, name, hostname, vendor, model, facility, mgmt_ip, poll_type, snmp_community, snmp_port, api_username, api_port, total_ports, status, last_poll_at, last_error, created_at FROM switches ORDER BY id ASC"
        ).fetchall()]
        members = [dict(r) for r in conn.execute("SELECT * FROM members ORDER BY id ASC").fetchall()]
        out_switches = []
        for sw in switches:
            sw_members = [m for m in members if m["switch_id"] == sw["id"]]
            # Latest real polled interfaces from traffic_samples
            latest_ifaces = conn.execute(
                """SELECT t.port_name, t.in_bps, t.out_bps, t.oper_status, t.ts
                   FROM traffic_samples t
                   INNER JOIN (
                     SELECT port_name, MAX(id) AS max_id FROM traffic_samples WHERE switch_id=? GROUP BY port_name
                   ) latest ON t.id = latest.max_id
                   ORDER BY t.port_name ASC""",
                (sw["id"],),
            ).fetchall()
            sw["used_ports"] = len(sw_members)
            sw["polled_interfaces"] = [dict(x) for x in latest_ifaces]
            sw["allocated_gbps"] = round(sum(m["port_speed_mbps"] for m in sw_members) / 1000.0, 1)
            sw["ports"] = [
                {
                    "port_name": m["port_name"],
                    "member_id": m["id"],
                    "asn": m["asn"],
                    "shortname": m["shortname"],
                    "speed_gbps": round(m["port_speed_mbps"] / 1000.0, 1),
                    "mac_address": m["mac_address"],
                    "status": m["bgp_state"],
                }
                for m in sw_members
            ]
            out_switches.append(_strip_switch_secrets(sw, role))
        return {"items": out_switches}
    finally:
        conn.close()


@app.post("/api/v1/switches")
async def create_switch(body: SwitchCreateIn, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        cur = conn.execute(
            """INSERT INTO switches
               (name, hostname, vendor, model, facility, mgmt_ip, poll_type, snmp_community, snmp_port,
                api_username, api_password, api_port, total_ports, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)""",
            (
                body.name, body.hostname or body.mgmt_ip, body.vendor, body.model, body.facility,
                body.mgmt_ip, body.poll_type, body.snmp_community, body.snmp_port,
                body.api_username, body.api_password, body.api_port, body.total_ports, now,
            ),
        )
        sw_id = cur.lastrowid
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "switch.create",
            "switch",
            sw_id,
            f"Added switch '{body.name}' ({body.vendor} {body.model}, {body.mgmt_ip})",
            _req_ip(request),
        )
    except Exception as e:
        raise HTTPException(400, f"Could not add switch: {e}")
    finally:
        conn.close()

    poll_res = await asyncio.to_thread(_record_switch_poll, sw_id)
    return {"ok": True, "id": sw_id, "poll": poll_res}


class SwitchPortAssignIn(BaseModel):
    port_name: str
    member_id: Optional[int] = None


@app.put("/api/v1/switches/{sw_id}")
async def update_switch(sw_id: int, body: SwitchCreateIn, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM switches WHERE id=?", (sw_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Switch not found.")
        api_pw = body.api_password if body.api_password else row["api_password"]
        snmp_comm = body.snmp_community if body.snmp_community else row["snmp_community"]
        conn.execute(
            """UPDATE switches
               SET name=?, hostname=?, vendor=?, model=?, facility=?, mgmt_ip=?, poll_type=?,
                   snmp_community=?, snmp_port=?, api_username=?, api_password=?, api_port=?, total_ports=?
               WHERE id=?""",
            (
                body.name, body.hostname or body.mgmt_ip, body.vendor, body.model, body.facility,
                body.mgmt_ip, body.poll_type, snmp_comm, body.snmp_port,
                body.api_username, api_pw, body.api_port, body.total_ports, sw_id,
            ),
        )
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "switch.update",
            "switch",
            sw_id,
            f"Updated switch #{sw_id} '{body.name}' ({body.mgmt_ip})",
            _req_ip(request),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, f"Could not update switch: {e}")
    finally:
        conn.close()

    poll_res = await asyncio.to_thread(_record_switch_poll, sw_id)
    return {"ok": True, "id": sw_id, "poll": poll_res}


@app.post("/api/v1/switches/{sw_id}/assign-port")
def assign_switch_port(sw_id: int, body: SwitchPortAssignIn, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        # Clear any existing member assigned to this switch+port
        conn.execute("UPDATE members SET switch_id=NULL, port_name='' WHERE switch_id=? AND port_name=?", (sw_id, body.port_name))
        if body.member_id:
            conn.execute("UPDATE members SET switch_id=?, port_name=? WHERE id=?", (sw_id, body.port_name, body.member_id))
            conn.execute("UPDATE traffic_samples SET member_id=? WHERE switch_id=? AND port_name=?", (body.member_id, sw_id, body.port_name))
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "switch.assign_port",
            "switch",
            sw_id,
            f"Assigned switch #{sw_id} port '{body.port_name}' -> member_id={body.member_id or 'unassigned'}",
            _req_ip(request),
        )
        return {"ok": True}
    finally:
        conn.close()


@app.post("/api/v1/switches/{sw_id}/auto-match-ports")
def auto_match_switch_ports(sw_id: int, request: Request, admin=Depends(require_admin)):
    """Matches latest polled switch interface names containing as<ASN> (case-insensitive) to members.asn."""
    conn = get_conn()
    try:
        sw = conn.execute("SELECT id, name FROM switches WHERE id=?", (sw_id,)).fetchone()
        if not sw:
            raise HTTPException(404, "Switch not found.")
        iface_rows = conn.execute(
            """SELECT DISTINCT port_name FROM traffic_samples WHERE switch_id=? ORDER BY port_name ASC""",
            (sw_id,),
        ).fetchall()
        member_rows = conn.execute("SELECT id, asn, shortname FROM members").fetchall()
        asn_to_member = {int(m["asn"]): dict(m) for m in member_rows}

        matches = []
        matched_member_ids = set()
        for r in iface_rows:
            pname = r["port_name"] or ""
            found_asns = re.findall(r"(?<![A-Za-z0-9])as(\d+)(?!\d)", pname, re.I)
            if not found_asns:
                found_asns = re.findall(r"as(\d+)", pname, re.I)
            for asn_str in found_asns:
                asn_val = int(asn_str)
                member = asn_to_member.get(asn_val)
                if member and member["id"] not in matched_member_ids:
                    conn.execute("UPDATE members SET switch_id=NULL, port_name='' WHERE switch_id=? AND port_name=?", (sw_id, pname))
                    conn.execute("UPDATE members SET switch_id=?, port_name=? WHERE id=?", (sw_id, pname, member["id"]))
                    conn.execute("UPDATE traffic_samples SET member_id=? WHERE switch_id=? AND port_name=?", (member["id"], sw_id, pname))
                    matched_member_ids.add(member["id"])
                    matches.append({
                        "port_name": pname,
                        "member_id": member["id"],
                        "asn": asn_val,
                        "shortname": member["shortname"],
                    })
                    break
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "switch.auto_match",
            "switch",
            sw_id,
            f"Auto-matched {len(matches)} member ports on switch '{sw['name']}'",
            _req_ip(request),
        )
        return {"ok": True, "switch_id": sw_id, "matched_count": len(matches), "matches": matches}
    finally:
        conn.close()


@app.post("/api/v1/switches/{sw_id}/poll")
async def trigger_switch_poll(sw_id: int, admin=Depends(require_admin)):
    return await asyncio.to_thread(_record_switch_poll, sw_id)


@app.delete("/api/v1/switches/{sw_id}")
def delete_switch(sw_id: int, request: Request, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT name, mgmt_ip FROM switches WHERE id=?", (sw_id,)).fetchone()
        conn.execute("DELETE FROM switches WHERE id=?", (sw_id,))
        conn.commit()
        record_audit(
            conn,
            admin.get("email", ""),
            admin.get("role", "admin"),
            "switch.delete",
            "switch",
            sw_id,
            f"Deleted switch #{sw_id}" + (f" '{row['name']}' ({row['mgmt_ip']})" if row else ""),
            _req_ip(request),
        )
        return {"ok": True}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Live Looking Glass (Birdseye OR Live RIPE NCC RIS) + Route Servers
# ---------------------------------------------------------------------------
@app.get("/api/v1/looking-glass")
async def looking_glass(q: str = Query(""), user=Depends(require_user)):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        birdseye_url = s.get("birdseye_url") or ""
    finally:
        conn.close()
    return await real_looking_glass_query(q, birdseye_url=birdseye_url)


@app.get("/api/v1/route-servers")
def list_route_servers(user=Depends(require_user)):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        members = [dict(r) for r in conn.execute("SELECT * FROM members ORDER BY asn ASC").fetchall()]
        rs_clients = []
        for m in members:
            if m["rs_client"] == 1:
                m["is_manrs_member"] = bool(m.get("is_manrs_member"))
                m["is_euroix_member"] = bool(m.get("is_euroix_member"))
                rs_clients.append(m)
        servers = []
        if s.get("rs1_ipv4") or s.get("rs1_ipv6"):
            servers.append({
                "id": "rs1",
                "name": f"rs1.{(s.get('ixp_shortname') or 'ixp').lower()}.net",
                "ipv4": s.get("rs1_ipv4") or "—",
                "ipv6": s.get("rs1_ipv6") or "—",
                "asn": s.get("ixp_asn") or 0,
                "birdseye_url": s.get("birdseye_url") or "",
                "sessions_total": len(rs_clients),
            })
        if s.get("rs2_ipv4") or s.get("rs2_ipv6"):
            servers.append({
                "id": "rs2",
                "name": f"rs2.{(s.get('ixp_shortname') or 'ixp').lower()}.net",
                "ipv4": s.get("rs2_ipv4") or "—",
                "ipv6": s.get("rs2_ipv6") or "—",
                "asn": s.get("ixp_asn") or 0,
                "birdseye_url": s.get("birdseye_url") or "",
                "sessions_total": len(rs_clients),
            })
        return {"route_servers": servers, "sessions": rs_clients}
    finally:
        conn.close()


@app.get("/api/v1/route-servers/export-config")
def export_route_server_config(
    vendor: str = Query("bird2", pattern="^(bird2|mikrotik|frr)$"),
    admin=Depends(require_admin),
):
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        members = [dict(r) for r in conn.execute("SELECT * FROM members ORDER BY asn ASC").fetchall()]
        active_rs_clients = [
            m for m in members
            if int(m.get("rs_client") or 0) == 1
            and (m.get("status") or "active").strip().lower() == "active"
        ]
        cfg = generate_full_rs_config(vendor, active_rs_clients, s)
        ixp_slug = re.sub(r"[^a-z0-9-]+", "-", (s.get("ixp_shortname") or "openix").lower()).strip("-") or "openix"
        ext_map = {
            "bird2": "rs-bird2.conf",
            "mikrotik": "rs-mikrotik.rsc",
            "frr": "rs-frr.conf",
        }
        filename = f"{ixp_slug}-{ext_map[vendor]}"
        return {
            "vendor": vendor,
            "filename": filename,
            "client_count": len(active_rs_clients),
            "config": cfg,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Peering Matrix, Patch Panels & Official Euro-IX IX-F v1.0 Export
# ---------------------------------------------------------------------------
class PeeringRequestIn(BaseModel):
    requester_asn: int
    target_asn: int
    requester_name: str = ""
    target_name: str = ""
    contact_email: str
    note: str = ""


class PeeringRequestStatusIn(BaseModel):
    status: str = Field(..., pattern="^(pending|accepted|rejected|cancelled)$")


def _get_user_asns(conn, user_id: int) -> set[int]:
    row = conn.execute("SELECT peeringdb_asns, active_asn FROM users WHERE id=?", (user_id,)).fetchone()
    if not row:
        return set()
    asns: set[int] = set()
    try:
        for a in json.loads(row["peeringdb_asns"] or "[]"):
            if int(a) > 0:
                asns.add(int(a))
    except Exception:
        pass
    if row["active_asn"]:
        try:
            asns.add(int(row["active_asn"]))
        except Exception:
            pass
    return asns


@app.get("/api/v1/peering-matrix")
def peering_matrix(
    q: str = "",
    policy: str = "",
    rs_only: bool = False,
    proto: str = Query("all", pattern="^(all|4|6)$"),
    peering_type: str = Query("all", pattern="^(all|rs|bilateral|both)$"),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=5, le=40),
    col_page: int = Query(1, ge=1),
    col_per_page: int = Query(15, ge=5, le=30),
    user=Depends(optional_user),
):
    conn = get_conn()
    try:
        is_authed = user is not None
        role = (user.get("role") or "member") if is_authed else "public"
        uid = int(user["sub"]) if is_authed else 0
        all_members = []
        for r in conn.execute(
            """SELECT id, asn, name, shortname, peering_policy, rs_client, is_manrs_member, is_euroix_member,
                      ipv4, ipv6, port_speed_mbps, router_vendor, router_model, country, noc_email
               FROM members WHERE status='active' ORDER BY asn ASC"""
        ).fetchall():
            dm = dict(r)
            dm["is_manrs_member"] = bool(dm.get("is_manrs_member"))
            dm["is_euroix_member"] = bool(dm.get("is_euroix_member"))
            all_members.append(dm)

        # Build set of confirmed accepted bilateral peering pairs
        bilateral_pairs: set[tuple[int, int]] = set()
        for pr in conn.execute("SELECT requester_asn, target_asn FROM peering_requests WHERE status='accepted'").fetchall():
            a, b = int(pr["requester_asn"] or 0), int(pr["target_asn"] or 0)
            if a and b:
                bilateral_pairs.add((a, b))
                bilateral_pairs.add((b, a))

        ql = q.strip().lower()
        asn_q = ql[2:] if re.match(r"^as\d+$", ql) else ql
        filtered = []
        for m in all_members:
            if ql and asn_q not in str(m["asn"]) and ql not in (m["shortname"] or "").lower() and ql not in (m["name"] or "").lower():
                continue
            if policy and (m["peering_policy"] or "").lower() != policy.lower():
                continue
            if rs_only and not m["rs_client"]:
                continue
            if proto == "4" and not (m.get("ipv4") or "").strip():
                continue
            if proto == "6" and not (m.get("ipv6") or "").strip():
                continue
            filtered.append(m)

        # Filter columns by protocol too when IPv4/IPv6 filter is selected
        col_pool = [
            m for m in all_members
            if (proto != "4" or (m.get("ipv4") or "").strip())
            and (proto != "6" or (m.get("ipv6") or "").strip())
        ]

        total_rows = len(filtered)
        total_pages = max(1, (total_rows + per_page - 1) // per_page)
        safe_page = min(page, total_pages)
        r_start = (safe_page - 1) * per_page
        row_slice = filtered[r_start : r_start + per_page]

        total_cols = len(col_pool)
        col_total_pages = max(1, (total_cols + col_per_page - 1) // col_per_page)
        safe_col_page = min(col_page, col_total_pages)
        c_start = (safe_col_page - 1) * col_per_page
        col_slice = col_pool[c_start : c_start + col_per_page]

        if not is_authed:
            reqs = []
        elif role in ("admin", "staff"):
            reqs = [dict(r) for r in conn.execute("SELECT * FROM peering_requests ORDER BY id DESC LIMIT 30").fetchall()]
        else:
            user_asns = _get_user_asns(conn, uid)
            all_reqs = [dict(r) for r in conn.execute("SELECT * FROM peering_requests ORDER BY id DESC LIMIT 200").fetchall()]
            reqs = [
                r for r in all_reqs
                if (r.get("user_id") == uid)
                or (int(r.get("requester_asn") or 0) in user_asns)
                or (int(r.get("target_asn") or 0) in user_asns)
            ][:30]

        def _cell_state(row_m: dict, col_m: dict) -> str:
            if row_m["id"] == col_m["id"]:
                return "self"
            has_rs = bool(row_m["rs_client"] and col_m["rs_client"])
            has_bilat = (
                (int(row_m["asn"]), int(col_m["asn"])) in bilateral_pairs
                or (
                    (row_m.get("peering_policy") or "").lower() == "open"
                    and (col_m.get("peering_policy") or "").lower() == "open"
                    and not has_rs
                )
            )
            if has_rs and (int(row_m["asn"]), int(col_m["asn"])) in bilateral_pairs:
                return "both"
            if has_rs:
                return "rs"
            if has_bilat:
                return "bilateral"
            return "none"

        matrix = []
        counts = {"rs": 0, "bilateral": 0, "both": 0}
        for row_m in row_slice:
            cells = []
            for col_m in col_slice:
                st = _cell_state(row_m, col_m)
                if st in counts:
                    counts[st] += 1
                visible_state = st if (peering_type == "all" or st in ("self", peering_type)) else "none"
                cells.append({
                    "target_id": col_m["id"],
                    "target_asn": col_m["asn"],
                    "target_name": col_m["shortname"],
                    "state": visible_state,
                    "raw_state": st,
                })
            row_entry = {
                "id": row_m["id"],
                "asn": row_m["asn"],
                "shortname": row_m["shortname"],
                "slug": slugify_member_handle(row_m.get("shortname") or "", int(row_m.get("asn") or 0)),
                "name": row_m["name"],
                "policy": row_m["peering_policy"],
                "rs_client": bool(row_m["rs_client"]),
                "ipv4": row_m.get("ipv4") or "",
                "ipv6": row_m.get("ipv6") or "",
                "port_speed_mbps": row_m.get("port_speed_mbps") or 0,
                "router_vendor": row_m.get("router_vendor") or "",
                "router_model": row_m.get("router_model") or "",
                "country": row_m.get("country") or "",
                "is_manrs_member": bool(row_m.get("is_manrs_member")),
                "is_euroix_member": bool(row_m.get("is_euroix_member")),
                "cells": cells,
            }
            if role in ("admin", "staff"):
                row_entry["noc_email"] = row_m.get("noc_email") or ""
            matrix.append(row_entry)

        public_col_slice = [
            {k: v for k, v in m.items() if k != "noc_email"} if role not in ("admin", "staff") else m
            for m in col_slice
        ]

        return {
            "total_members": len(all_members),
            "filtered_total": total_rows,
            "page": safe_page,
            "per_page": per_page,
            "total_pages": total_pages,
            "col_page": safe_col_page,
            "col_per_page": col_per_page,
            "col_total_pages": col_total_pages,
            "proto": proto,
            "peering_type": peering_type,
            "public_view": not is_authed,
            "summary": counts,
            "members": public_col_slice,
            "member_options": [
                {
                    "id": m["id"],
                    "asn": m["asn"],
                    "shortname": m["shortname"],
                    "policy": m["peering_policy"],
                    "router_vendor": m.get("router_vendor") or "",
                    "router_model": m.get("router_model") or "",
                    "country": m.get("country") or "",
                    "is_manrs_member": bool(m.get("is_manrs_member")),
                    "is_euroix_member": bool(m.get("is_euroix_member")),
                }
                for m in all_members
            ],
            "matrix": matrix,
            "requests": reqs,
        }
    finally:
        conn.close()


@app.get("/api/v1/peering-matrix/export.csv")
def export_peering_matrix_csv(
    proto: str = Query("all", pattern="^(all|4|6)$"),
    user=Depends(optional_user),
):
    import csv
    import io
    conn = get_conn()
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT id, asn, shortname, peering_policy, rs_client, ipv4, ipv6 FROM members WHERE status='active' ORDER BY asn ASC"
            ).fetchall()
        ]
        bilateral_pairs: set[tuple[int, int]] = set()
        for pr in conn.execute("SELECT requester_asn, target_asn FROM peering_requests WHERE status='accepted'").fetchall():
            a, b = int(pr["requester_asn"] or 0), int(pr["target_asn"] or 0)
            if a and b:
                bilateral_pairs.add((a, b))
                bilateral_pairs.add((b, a))
        members = [
            m for m in rows
            if (proto != "4" or (m.get("ipv4") or "").strip())
            and (proto != "6" or (m.get("ipv6") or "").strip())
        ]
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["ASN / Peer"] + [f"AS{m['asn']} ({m['shortname']})" for m in members])
        for rm in members:
            line = [f"AS{rm['asn']} ({rm['shortname']})"]
            for cm in members:
                if rm["id"] == cm["id"]:
                    line.append("-")
                elif rm["rs_client"] and cm["rs_client"] and (int(rm["asn"]), int(cm["asn"])) in bilateral_pairs:
                    line.append("RS+Bilateral")
                elif rm["rs_client"] and cm["rs_client"]:
                    line.append("RS")
                elif (int(rm["asn"]), int(cm["asn"])) in bilateral_pairs or (
                    (rm.get("peering_policy") or "").lower() == "open" and (cm.get("peering_policy") or "").lower() == "open"
                ):
                    line.append("Bilateral")
                else:
                    line.append("")
            w.writerow(line)
        return PlainTextResponse(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="openix-peering-matrix-{proto}.csv"'},
        )
    finally:
        conn.close()


@app.post("/api/v1/peering-requests")
async def create_peering_request(body: PeeringRequestIn, user=Depends(require_user)):
    if body.requester_asn <= 0 or body.target_asn <= 0:
        raise HTTPException(400, "Valid positive Requester ASN and Target ASN are required.")
    if body.requester_asn == body.target_asn:
        raise HTTPException(400, "Requester ASN and Target ASN cannot be the same.")

    conn = get_conn()
    try:
        req_name = (body.requester_name or "").strip()
        tgt_name = (body.target_name or "").strip()
        req_row = conn.execute("SELECT shortname, name, noc_email FROM members WHERE asn=?", (body.requester_asn,)).fetchone()
        tgt_row = conn.execute("SELECT shortname, name, noc_email FROM members WHERE asn=?", (body.target_asn,)).fetchone()
        if not req_name and req_row:
            req_name = req_row["shortname"] or req_row["name"]
        if not tgt_name and tgt_row:
            tgt_name = tgt_row["shortname"] or tgt_row["name"]
        s = get_settings_dict(conn)
    finally:
        conn.close()

    # Fallback auto-lookup from PeeringDB / RIPE Stat if name not yet known
    if not req_name:
        try:
            info = await ripestat_asn_lookup(body.requester_asn)
            req_name = info.get("shortname") or info.get("name") or f"AS{body.requester_asn}"
        except Exception:
            req_name = f"AS{body.requester_asn}"
    if not tgt_name:
        try:
            info = await ripestat_asn_lookup(body.target_asn)
            tgt_name = info.get("shortname") or info.get("name") or f"AS{body.target_asn}"
        except Exception:
            tgt_name = f"AS{body.target_asn}"

    conn = get_conn()
    try:
        uid = int(user["sub"])
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        cur = conn.execute(
            "INSERT INTO peering_requests (user_id, requester_asn, target_asn, requester_name, target_name, contact_email, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
            (uid, body.requester_asn, body.target_asn, req_name, tgt_name, body.contact_email.strip(), body.note.strip(), now),
        )
        conn.commit()

        # Send dedicated Peering Request HTML Email Template to Target Member NOC (or IXP NOC fallback)
        target_email = (tgt_row["noc_email"] if tgt_row and tgt_row["noc_email"] else "") or (s.get("noc_email") or "")
        email_sent = False
        email_error = ""
        if s.get("mail_provider", "none") != "none" and target_email and "@" in target_email:
            try:
                ixp_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX"
                peering_body = (
                    f"Bilateral Peering Request via {ixp_name}\n\n"
                    f"Requester Network: AS{body.requester_asn} ({req_name})\n"
                    f"Target Network: AS{body.target_asn} ({tgt_name})\n"
                    f"Requester NOC Contact: {body.contact_email.strip()}\n"
                    f"Message / Session Details:\n{body.note.strip() or 'Standard bilateral BGP peering request over shared Peering LAN.'}"
                )
                subj, txt, html = render_email_template(
                    s,
                    "peering",
                    {
                        "title": f"Peering Request: AS{body.requester_asn} ({req_name}) → AS{body.target_asn}",
                        "message": peering_body,
                        "name": tgt_name,
                        "severity": "PEERING",
                        "requester_asn": body.requester_asn,
                        "requester_name": req_name,
                        "target_asn": body.target_asn,
                        "target_name": tgt_name,
                        "contact_email": body.contact_email.strip(),
                        "note": body.note.strip() or "Standard bilateral BGP peering request over shared Peering LAN.",
                    },
                )
                send_mail_with_settings(s, target_email, subj, txt, html, reply_to=body.contact_email.strip())
                email_sent = True
            except Exception as exc:
                email_error = str(exc)[:200]

        # Do NOT double-send email via emit_notification when send_mail_with_settings already sent to target_email
        emit_notification(
            conn,
            "peering",
            "info",
            f"Peering Request: AS{body.requester_asn} → AS{body.target_asn}",
            f"{req_name} (AS{body.requester_asn}) requested peering with {tgt_name} (AS{body.target_asn}) · Contact: {body.contact_email.strip()}.",
            {"requester_asn": body.requester_asn, "target_asn": body.target_asn, "request_id": cur.lastrowid},
            skip_email=email_sent,
        )

        return {
            "ok": True,
            "id": cur.lastrowid,
            "requester_name": req_name,
            "target_name": tgt_name,
            "email_sent": email_sent,
            "recipient": target_email if email_sent else "",
            "email_error": email_error,
        }
    finally:
        conn.close()


@app.put("/api/v1/peering-requests/{req_id}")
def update_peering_request_status(req_id: int, body: PeeringRequestStatusIn, user=Depends(require_user)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM peering_requests WHERE id=?", (req_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Peering request not found.")
        role = user.get("role") or "member"
        uid = int(user["sub"])
        if role not in ("admin", "staff"):
            user_asns = _get_user_asns(conn, uid)
            is_requester = (row["user_id"] == uid) or (int(row["requester_asn"]) in user_asns)
            is_target = int(row["target_asn"]) in user_asns
            if body.status == "cancelled" and is_requester:
                pass
            elif body.status in ("accepted", "rejected") and is_target:
                pass
            else:
                raise HTTPException(403, "You do not have permission to update this peering request status.")
        conn.execute("UPDATE peering_requests SET status=? WHERE id=?", (body.status, req_id))
        conn.commit()
        try:
            recip = (row["contact_email"] or "").strip()
            emit_notification(
                conn,
                "peering",
                "success" if body.status == "accepted" else "info",
                f"Peering Request #{req_id} {body.status.upper()}: AS{row['requester_asn']} ↔ AS{row['target_asn']}",
                (
                    f"1. Peering Update:\n"
                    f"- Request ID: #{req_id}\n"
                    f"- Requester: {row['requester_name']} (AS{row['requester_asn']})\n"
                    f"- Target: {row['target_name']} (AS{row['target_asn']})\n"
                    f"- New Status: {body.status.upper()}\n"
                    f"- Updated By: {user.get('email') or 'Exchange Member'}\n"
                ),
                {"request_id": req_id, "status": body.status},
                extra_recipients=[recip] if "@" in recip else None,
            )
        except Exception:
            pass
        return {"ok": True, "id": req_id, "status": body.status}
    finally:
        conn.close()


@app.delete("/api/v1/peering-requests/{req_id}")
def delete_peering_request(req_id: int, user=Depends(require_user)):
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM peering_requests WHERE id=?", (req_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Peering request not found.")
        role = user.get("role") or "member"
        uid = int(user["sub"])
        if role not in ("admin", "staff") and row["user_id"] != uid:
            raise HTTPException(403, "Access denied.")
        conn.execute("DELETE FROM peering_requests WHERE id=?", (req_id,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


class PatchPanelCreateIn(BaseModel):
    facility: str
    cabinet: str
    panel_name: str
    port_label: str
    fiber_type: str = "SMF-LC"
    member_id: Optional[int] = None
    switch_port: str = ""
    loa_ref: str = ""
    status: str = "connected"


@app.get("/api/v1/patch-panels")
def list_patch_panels(admin=Depends(require_admin)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT p.*, m.asn AS member_asn, m.shortname AS member_name FROM patch_panels p LEFT JOIN members m ON m.id = p.member_id ORDER BY p.id ASC"
        ).fetchall()
        return {"items": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.post("/api/v1/patch-panels")
def create_patch_panel(body: PatchPanelCreateIn, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        cur = conn.execute(
            "INSERT INTO patch_panels (facility, cabinet, panel_name, port_label, fiber_type, member_id, switch_port, loa_ref, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (body.facility, body.cabinet, body.panel_name, body.port_label, body.fiber_type, body.member_id, body.switch_port, body.loa_ref, body.status, now),
        )
        conn.commit()
        return {"ok": True, "id": cur.lastrowid}
    finally:
        conn.close()


@app.put("/api/v1/patch-panels/{panel_id}")
def update_patch_panel(panel_id: int, body: PatchPanelCreateIn, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        if not conn.execute("SELECT id FROM patch_panels WHERE id=?", (panel_id,)).fetchone():
            raise HTTPException(404, "Patch panel port not found.")
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        conn.execute(
            """UPDATE patch_panels
               SET facility=?, cabinet=?, panel_name=?, port_label=?, fiber_type=?,
                   member_id=?, switch_port=?, loa_ref=?, status=?, updated_at=?
               WHERE id=?""",
            (body.facility, body.cabinet, body.panel_name, body.port_label, body.fiber_type,
             body.member_id, body.switch_port, body.loa_ref, body.status, now, panel_id),
        )
        conn.commit()
        return {"ok": True, "id": panel_id}
    finally:
        conn.close()


@app.delete("/api/v1/patch-panels/{panel_id}")
def delete_patch_panel(panel_id: int, admin=Depends(require_admin)):
    conn = get_conn()
    try:
        if not conn.execute("SELECT id FROM patch_panels WHERE id=?", (panel_id,)).fetchone():
            raise HTTPException(404, "Patch panel port not found.")
        conn.execute("DELETE FROM patch_panels WHERE id=?", (panel_id,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


def _split_cidr_ixf(cidr_str: str) -> dict[str, Any] | None:
    raw = (cidr_str or "").strip()
    if not raw:
        return None
    try:
        net = ipaddress.ip_network(raw, strict=False)
        return {"prefix": str(net.network_address), "mask_length": int(net.prefixlen)}
    except ValueError:
        if "/" in raw:
            p, m = raw.split("/", 1)
            try:
                return {"prefix": p.strip(), "mask_length": int(m.strip())}
            except ValueError:
                return {"prefix": p.strip()}
        return {"prefix": raw}


@app.get("/api/v1/ixf/member-export.json")
@app.get("/ixf-members.json")
@app.get("/ixf.json")
def ixf_member_export():
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        switches = [dict(r) for r in conn.execute("SELECT id, name, facility, vendor, model FROM switches ORDER BY id ASC").fetchall()]
        fac_map = {}
        try:
            for fr in conn.execute("SELECT name, shortname, city, country FROM facilities").fetchall():
                if fr["name"]:
                    fac_map[fr["name"].strip().lower()] = dict(fr)
                if fr["shortname"]:
                    fac_map[fr["shortname"].strip().lower()] = dict(fr)
        except Exception:
            pass
        members = [dict(r) for r in conn.execute("SELECT * FROM members ORDER BY asn ASC").fetchall()]
        now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        ixf_id = int(s.get("ixf_id") or 0)
        vlan_id = int(s.get("vlan_id") or 100)

        vlan_list_ixf: list[dict[str, Any]] = []
        primary_vlan_obj: dict[str, Any] = {
            "id": vlan_id,
            "name": f"{s.get('ixp_shortname', 'IXP')} Peering LAN",
        }
        v4_lan = _split_cidr_ixf(s.get("peering_lan_v4", ""))
        v6_lan = _split_cidr_ixf(s.get("peering_lan_v6", ""))
        if v4_lan:
            primary_vlan_obj["ipv4"] = v4_lan
        if v6_lan:
            primary_vlan_obj["ipv6"] = v6_lan
        seen_vlan_ids: set[int] = set()
        try:
            for vr in conn.execute("SELECT vlan_tag, name, ipv4_prefix, ipv6_prefix FROM vlans WHERE COALESCE(is_private,0)=0 ORDER BY vlan_tag ASC, id ASC").fetchall():
                vtag = int(vr["vlan_tag"] or 0)
                if vtag <= 0 or vtag in seen_vlan_ids:
                    continue
                vo: dict[str, Any] = {"id": vtag, "name": (vr["name"] or f"VLAN {vtag}").strip()}
                vv4 = _split_cidr_ixf(vr["ipv4_prefix"] or "")
                vv6 = _split_cidr_ixf(vr["ipv6_prefix"] or "")
                if vv4:
                    vo["ipv4"] = vv4
                if vv6:
                    vo["ipv6"] = vv6
                if vv4 or vv6:
                    vlan_list_ixf.append(vo)
                    seen_vlan_ids.add(vtag)
        except Exception:
            pass
        if vlan_id not in seen_vlan_ids:
            vlan_list_ixf.insert(0, primary_vlan_obj)

        ixp_obj: dict[str, Any] = {
            "shortname": s.get("ixp_shortname", ""),
            "name": s.get("ixp_name", ""),
            "country": s.get("country", ""),
            "ixp_id": ixf_id,
            "ixf_id": ixf_id,
            "peeringdb_id": int(s.get("peeringdb_ix_id") or 0),
            "vlan": vlan_list_ixf,
            "switch": [
                {
                    "id": sw["id"],
                    "name": sw["name"],
                    "colo": sw["facility"],
                    "city": (fac_map.get((sw["facility"] or "").strip().lower()) or {}).get("city") or s.get("city", ""),
                    "country": (fac_map.get((sw["facility"] or "").strip().lower()) or {}).get("country") or s.get("country", ""),
                    "manufacturer": sw["vendor"],
                    "model": sw["model"],
                }
                for sw in switches
            ],
        }
        if (s.get("website") or "").strip():
            ixp_obj["url"] = (s.get("website") or "").strip()

        member_list = []
        for m in members:
            mv4 = (m.get("ipv4") or "").strip()
            mv6 = (m.get("ipv6") or "").strip()
            macs = [m["mac_address"].strip()] if (m.get("mac_address") or "").strip() else []
            vlan_entry: dict[str, Any] = {"vlan_id": vlan_id}
            if mv4:
                vlan_entry["ipv4"] = {
                    "address": mv4,
                    "routeserver": bool(m["rs_client"]),
                    "mac_addresses": macs,
                    "max_prefix": m["max_prefix_v4"],
                    "as_macro": m["irr_as_set"],
                }
            if mv6:
                vlan_entry["ipv6"] = {
                    "address": mv6,
                    "routeserver": bool(m["rs_client"]),
                    "mac_addresses": macs,
                    "max_prefix": m["max_prefix_v6"],
                    "as_macro": m["irr_as_set"],
                }

            if_list = []
            if m.get("switch_id") and int(m["switch_id"]) > 0:
                if_list.append({"switch_id": int(m["switch_id"]), "if_speed": m["port_speed_mbps"]})

            m_obj: dict[str, Any] = {
                "asnum": m["asn"],
                "member_since": f"{m['joined_at']}T00:00:00Z",
                "name": m["name"],
                "peering_policy": (m["peering_policy"] or "open").lower(),
                "member_type": "peering",
                "connection_list": [{
                    "ixp_id": ixf_id,
                    "state": "active" if m["status"] == "active" else "inactive",
                    "if_list": if_list,
                    "vlan_list": [vlan_entry],
                }],
            }
            if (m.get("website") or "").strip():
                m_obj["url"] = (m.get("website") or "").strip()
            member_list.append(m_obj)

        return JSONResponse(content={
            "version": "1.0",
            "timestamp": now,
            "ixp_list": [ixp_obj],
            "member_list": member_list,
        })
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# WebSocket: Real Measured Traffic Stream (ZERO random numbers!)
# ---------------------------------------------------------------------------
@app.websocket("/ws/live-traffic")
async def ws_live_traffic(ws: WebSocket):
    await ws.accept()
    try:
        while True:
            conn = get_conn()
            try:
                tr = _query_real_traffic(conn, "aggregate", 0, "24h")
            finally:
                conn.close()
            await ws.send_json({
                "has_real_data": tr["has_real_data"],
                "in_bps": tr["current_in_bps"],
                "out_bps": tr["current_out_bps"],
                "current_bps": tr["current_in_bps"],
                "peak_bps": tr["peak_in_bps"],
                "p95_bps": tr["p95_in_bps"],
                "in_gbps": tr["current_in_gbps"],
                "out_gbps": tr["current_out_gbps"],
                "samples": tr["sample_count"],
                "time": datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S"),
            })
            await asyncio.sleep(10)
    except WebSocketDisconnect:
        return
    except Exception:
        return


# Ensure core SQLite schema exists on fresh installs before mounting modular routers
init_db()

# Mount Enterprise Router (CAPTCHA, Profile, Announcements, Tickets, Network Tools, API Keys, Broadcast, AI, Policies)
app.include_router(build_enterprise_router(require_user, require_admin))
app.include_router(build_cms_router(require_admin))
app.include_router(build_speedtest_router(require_user, require_admin))
app.include_router(build_contracts_router(require_user, require_admin))
app.include_router(build_ai_orchestrator_router(require_admin))
app.include_router(build_updater_router(require_admin))
app.include_router(build_agentic_seo_router())
app.include_router(build_seo_pinger_router(require_admin))
app.include_router(build_lg_router(optional_user, require_admin))
app.include_router(build_statistics_router(optional_user))
app.include_router(build_ripestat_router(optional_user, require_admin))
app.include_router(build_health_check_router(optional_user, require_admin))
app.include_router(build_commerce_core_router(require_user, require_admin))
app.include_router(build_payment_providers_router(require_user, require_admin))
app.include_router(build_provisioning_router(require_user, require_admin))
app.include_router(build_dunning_router(require_admin))
app.include_router(build_mcp_v2_router(require_user, require_admin))


# ---------------------------------------------------------------------------
# Serve built React SPA (zero 404s, zero-waterfall SSR boot, HEAD + GET!)
# ---------------------------------------------------------------------------
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    _INDEX_HTML_CACHE = (FRONTEND_DIST / "index.html").read_text(encoding="utf-8")

    def _render_spa_html(request: Request, full_path: str = "") -> HTMLResponse:
        rendered = build_ssr_spa_html(_INDEX_HTML_CACHE, request, full_path)
        clean_fp = full_path.strip("/")
        setup_completed = False
        conn = get_conn()
        try:
            setup_completed = bool(get_setup_state(conn)["setup_completed"])
        finally:
            conn.close()
        if (not setup_completed) or clean_fp == "setup" or clean_fp.startswith("admin"):
            cache_ctrl = "no-store"
        else:
            cache_ctrl = "public, max-age=15, stale-while-revalidate=60"
        return HTMLResponse(
            content=rendered,
            headers={
                "Cache-Control": cache_ctrl,
                "Vary": "Accept-Encoding",
            },
        )

    _FRONTEND_DIST_RESOLVED = FRONTEND_DIST.resolve()

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    def serve_spa(request: Request, full_path: str):
        if full_path.startswith("api/") or full_path.startswith(".well-known/"):
            raise HTTPException(404, "Resource not found")
        clean_rel = full_path.lstrip("/")
        if clean_rel:
            try:
                candidate = (_FRONTEND_DIST_RESOLVED / clean_rel).resolve()
                if candidate.is_relative_to(_FRONTEND_DIST_RESOLVED) and candidate.is_file():
                    return FileResponse(str(candidate))
            except Exception:
                pass
        return _render_spa_html(request, full_path)
