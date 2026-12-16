#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Daily SEO Sitemap & Search Engine Auto-Ping Engine (IndexNow + WebSub + Ping-O-Matic + Sitemap Pings).

Runs automatically once every 24 hours in the background (when enabled and on a public domain)
and can also be triggered on demand from Admin -> Settings -> SEO & Sitemap Auto-Ping.
"""
from __future__ import annotations

import asyncio
import concurrent.futures
import datetime
import html as _html
import ipaddress
import json
import secrets
import urllib.parse
import urllib.request
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from database import get_conn, get_settings_dict, record_audit
from router_fingerprint import slugify_member_handle

PING_INTERVAL_SECONDS = 86400  # Exactly once per 24 hours
CHECK_LOOP_SECONDS = 1800      # Check every 30 minutes


def _now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _set_setting(conn, key: str, value: Any) -> None:
    val_str = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, val_str))


def get_or_create_indexnow_key(conn) -> str:
    row = conn.execute("SELECT value FROM settings WHERE key='seo_indexnow_key'").fetchone()
    if row and row["value"]:
        raw = str(row["value"]).strip().strip('"')
        if len(raw) >= 16 and all(c in "0123456789abcdefABCDEF-" for c in raw):
            return raw
    key = secrets.token_hex(16)
    _set_setting(conn, "seo_indexnow_key", key)
    conn.commit()
    return key


def is_public_origin(origin: str) -> bool:
    try:
        u = urllib.parse.urlparse((origin or "").strip())
        if u.scheme not in ("http", "https") or not u.hostname:
            return False
        host = u.hostname.lower()
        if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or host.endswith(".local") or host.endswith(".internal"):
            return False
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                return False
        except ValueError:
            if "." not in host:
                return False
        return True
    except Exception:
        return False


def resolve_public_origin(s: dict[str, Any], request: Request | None = None) -> str:
    for cand in (s.get("seo_site_origin"), s.get("website")):
        raw = str(cand or "").strip().rstrip("/")
        if raw.startswith(("http://", "https://")) and is_public_origin(raw):
            return raw
    if request is not None:
        proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip()
        host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
        if host:
            return f"{proto}://{host}".rstrip("/")
    return ""


def collect_sitemap_urls(conn, origin: str) -> list[str]:
    base = origin.rstrip("/")
    paths = [
        "/",
        "/lg",
        "/statistics/ixp",
        "/statistics/infrastructure",
        "/statistics/vlan",
        "/statistics/location",
        "/peering-matrix",
        "/health-check",
        "/looking-glass",
        "/docs/peeringdb-setup",
        "/legal/peering",
        "/legal/service",
        "/legal/membership",
        "/legal/user",
        "/legal/deletion",
        "/ixf-members.json",
        "/llms.txt",
        "/rss.xml",
        "/sitemap.xml",
    ]
    try:
        for r in conn.execute("SELECT slug FROM cms_pages WHERE is_published=1 ORDER BY id ASC").fetchall():
            slug = str(r["slug"] or "").strip("/")
            if slug and slug != "home":
                paths.append(f"/p/{urllib.parse.quote(slug)}")
    except Exception:
        pass
    try:
        for r in conn.execute(
            "SELECT asn, shortname FROM members WHERE status='active' ORDER BY port_speed_mbps DESC, asn ASC LIMIT 250"
        ).fetchall():
            handle = slugify_member_handle(r["shortname"] or "", int(r["asn"] or 0))
            paths.append(f"/customer/detail/{urllib.parse.quote(handle)}")
    except Exception:
        pass
    try:
        for r in conn.execute(
            "SELECT public_slug FROM member_profiles WHERE is_public=1 AND public_slug != '' ORDER BY updated_at DESC LIMIT 200"
        ).fetchall():
            slug = str(r["public_slug"] or "").strip("/")
            if slug:
                paths.append(f"/u/{urllib.parse.quote(slug)}")
    except Exception:
        pass

    seen: set[str] = set()
    out: list[str] = []
    for p in paths:
        full = f"{base}{p}"
        if full not in seen:
            seen.add(full)
            out.append(full)
    return out


def _http_call(
    url: str,
    method: str = "GET",
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 8.0,
) -> tuple[bool, int, str]:
    hdrs = {"User-Agent": "OpenIX-SEO-Pinger/5.2 (+https://github.com/openix-platform/OpenIX)"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            code = int(getattr(resp, "status", 200) or 200)
            snippet = resp.read(200).decode("utf-8", errors="replace").strip().replace("\n", " ")
            return (200 <= code < 300), code, (snippet[:120] or "OK")
    except urllib.error.HTTPError as he:
        snippet = ""
        try:
            snippet = he.read(160).decode("utf-8", errors="replace").strip().replace("\n", " ")
        except Exception:
            pass
        return False, int(he.code or 0), (snippet[:120] or str(he.reason))
    except Exception as exc:
        return False, 0, str(exc)[:120]


def _ping_single_service(task: dict[str, Any]) -> dict[str, Any]:
    ok, code, detail = _http_call(
        url=task["url"],
        method=task.get("method", "GET"),
        body=task.get("body"),
        headers=task.get("headers"),
        timeout=8.0,
    )
    return {
        "id": task["id"],
        "service": task["service"],
        "protocol": task["protocol"],
        "ok": ok,
        "status_code": code,
        "detail": detail,
        "checked_at": _now_utc().isoformat(),
    }


def run_seo_ping_all(origin_override: str = "", trigger: str = "manual") -> dict[str, Any]:
    """Ping IndexNow hubs, WebSub/PubSubHubbub, Ping-O-Matic XML-RPC, and Sitemap ping services."""
    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        origin = (origin_override or "").strip().rstrip("/") or resolve_public_origin(s)
        if not origin or not is_public_origin(origin):
            return {
                "ok": False,
                "error": "No public HTTPS domain configured (set Website URL or SEO Site Origin first).",
                "origin": origin,
                "results": [],
            }

        ixp_name = (s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX").strip()
        indexnow_key = get_or_create_indexnow_key(conn)
        urls = collect_sitemap_urls(conn, origin)
        sitemap_url = f"{origin}/sitemap.xml"
        rss_url = f"{origin}/rss.xml"
        key_location = f"{origin}/{indexnow_key}.txt"
        host = urllib.parse.urlparse(origin).hostname or ""

        indexnow_payload = json.dumps({
            "host": host,
            "key": indexnow_key,
            "keyLocation": key_location,
            "urlList": urls[:500],
        }).encode("utf-8")

        pingomatic_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            "<methodCall>"
            "<methodName>weblogUpdates.extendedPing</methodName>"
            "<params>"
            f"<param><value><string>{_html.escape(ixp_name)}</string></value></param>"
            f"<param><value><string>{_html.escape(origin + '/')}</string></value></param>"
            f"<param><value><string>{_html.escape(origin + '/')}</string></value></param>"
            f"<param><value><string>{_html.escape(rss_url)}</string></value></param>"
            "</params>"
            "</methodCall>"
        ).encode("utf-8")

        websub_rss_body = urllib.parse.urlencode({"hub.mode": "publish", "hub.url": rss_url}).encode("utf-8")
        websub_map_body = urllib.parse.urlencode({"hub.mode": "publish", "hub.url": sitemap_url}).encode("utf-8")

        tasks = [
            {
                "id": "indexnow-hub",
                "service": "IndexNow Global Hub (Bing, Yandex, Seznam, Naver, Yep)",
                "protocol": "IndexNow",
                "url": "https://api.indexnow.org/indexnow",
                "method": "POST",
                "body": indexnow_payload,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
            },
            {
                "id": "indexnow-bing",
                "service": "Microsoft Bing IndexNow",
                "protocol": "IndexNow",
                "url": "https://www.bing.com/indexnow",
                "method": "POST",
                "body": indexnow_payload,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
            },
            {
                "id": "indexnow-yandex",
                "service": "Yandex IndexNow",
                "protocol": "IndexNow",
                "url": "https://yandex.com/indexnow",
                "method": "POST",
                "body": indexnow_payload,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
            },
            {
                "id": "indexnow-seznam",
                "service": "Seznam.cz IndexNow",
                "protocol": "IndexNow",
                "url": "https://search.seznam.cz/indexnow",
                "method": "POST",
                "body": indexnow_payload,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
            },
            {
                "id": "indexnow-naver",
                "service": "Naver IndexNow",
                "protocol": "IndexNow",
                "url": "https://searchadvisor.naver.com/indexnow",
                "method": "POST",
                "body": indexnow_payload,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
            },
            {
                "id": "websub-google",
                "service": "Google PubSubHubbub / WebSub (RSS)",
                "protocol": "WebSub",
                "url": "https://pubsubhubbub.appspot.com/",
                "method": "POST",
                "body": websub_rss_body,
                "headers": {"Content-Type": "application/x-www-form-urlencoded"},
            },
            {
                "id": "websub-google-sitemap",
                "service": "Google PubSubHubbub / WebSub (Sitemap)",
                "protocol": "WebSub",
                "url": "https://pubsubhubbub.appspot.com/",
                "method": "POST",
                "body": websub_map_body,
                "headers": {"Content-Type": "application/x-www-form-urlencoded"},
            },
            {
                "id": "websub-superfeedr",
                "service": "Superfeedr WebSub Hub",
                "protocol": "WebSub",
                "url": "https://pubsubhubbub.superfeedr.com/",
                "method": "POST",
                "body": websub_rss_body,
                "headers": {"Content-Type": "application/x-www-form-urlencoded"},
            },
            {
                "id": "pingomatic",
                "service": "Ping-O-Matic Aggregator Network",
                "protocol": "XML-RPC",
                "url": "http://rpc.pingomatic.com/",
                "method": "POST",
                "body": pingomatic_xml,
                "headers": {"Content-Type": "text/xml; charset=utf-8"},
            },
            {
                "id": "yandex-sitemap",
                "service": "Yandex Webmaster Sitemap Ping",
                "protocol": "Sitemap",
                "url": f"https://webmaster.yandex.com/ping?sitemap={urllib.parse.quote(sitemap_url, safe='')}",
                "method": "GET",
            },
        ]

        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            results = list(ex.map(_ping_single_service, tasks))

        now_iso = _now_utc().isoformat()
        succeeded = sum(1 for r in results if r["ok"])
        report = {
            "ok": succeeded > 0,
            "trigger": trigger,
            "origin": origin,
            "sitemap_url": sitemap_url,
            "rss_url": rss_url,
            "indexnow_key_url": key_location,
            "url_count": len(urls),
            "succeeded": succeeded,
            "total": len(results),
            "pinged_at": now_iso,
            "results": results,
        }
        _set_setting(conn, "seo_last_ping_at", now_iso)
        _set_setting(conn, "seo_last_ping_report", report)
        conn.commit()
        return report
    finally:
        conn.close()


async def daily_seo_ping_loop() -> None:
    """Background task: auto-pings all SEO & Sitemap services once every 24 hours."""
    await asyncio.sleep(90)  # Let server & HTTPS warm up after startup
    while True:
        try:
            conn = get_conn()
            try:
                s = get_settings_dict(conn)
                enabled_raw = s.get("seo_autoping_enabled", True)
                enabled = str(enabled_raw).strip().lower() not in ("false", "0", "no", "off")
                last_at_str = str(s.get("seo_last_ping_at") or "").strip().strip('"')
                origin = resolve_public_origin(s)
            finally:
                conn.close()

            if enabled and origin and is_public_origin(origin):
                due = True
                if last_at_str:
                    try:
                        last_dt = datetime.datetime.fromisoformat(last_at_str.replace("Z", "+00:00"))
                        if (_now_utc() - last_dt).total_seconds() < PING_INTERVAL_SECONDS:
                            due = False
                    except Exception:
                        due = True
                if due:
                    await asyncio.to_thread(run_seo_ping_all, origin, "daily-auto")
        except Exception:
            pass
        await asyncio.sleep(CHECK_LOOP_SECONDS)


class SeoConfigIn(BaseModel):
    seo_autoping_enabled: bool = True
    seo_site_origin: str = ""


def build_seo_pinger_router(require_admin) -> APIRouter:
    r = APIRouter()

    @r.get("/api/v1/admin/seo/ping-status")
    def admin_seo_ping_status(request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            key = get_or_create_indexnow_key(conn)
            origin = resolve_public_origin(s, request)
            urls = collect_sitemap_urls(conn, origin or "https://example.org")
            enabled_raw = s.get("seo_autoping_enabled", True)
            enabled = str(enabled_raw).strip().lower() not in ("false", "0", "no", "off")
            last_at = str(s.get("seo_last_ping_at") or "").strip().strip('"')
            next_at = ""
            if last_at:
                try:
                    dt = datetime.datetime.fromisoformat(last_at.replace("Z", "+00:00"))
                    next_at = (dt + datetime.timedelta(seconds=PING_INTERVAL_SECONDS)).isoformat()
                except Exception:
                    pass
            rep_raw = s.get("seo_last_ping_report")
            report = rep_raw if isinstance(rep_raw, dict) else {}
            if isinstance(rep_raw, str) and rep_raw.startswith("{"):
                try:
                    report = json.loads(rep_raw)
                except Exception:
                    report = {}
            return {
                "enabled": enabled,
                "interval_hours": 24,
                "origin": origin,
                "sitemap_url": f"{origin}/sitemap.xml" if origin else "/sitemap.xml",
                "rss_url": f"{origin}/rss.xml" if origin else "/rss.xml",
                "indexnow_key": key,
                "indexnow_key_url": f"{origin}/{key}.txt" if origin else f"/{key}.txt",
                "url_count": len(urls),
                "last_ping_at": last_at,
                "next_ping_at": next_at,
                "last_report": report,
            }
        finally:
            conn.close()

    @r.post("/api/v1/admin/seo/ping-now")
    async def admin_seo_ping_now(request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            origin = resolve_public_origin(s, request)
        finally:
            conn.close()
        report = await asyncio.to_thread(run_seo_ping_all, origin, "manual")
        conn = get_conn()
        try:
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "seo.ping_now",
                "seo",
                "sitemap",
                f"SEO Sitemap & IndexNow ping executed ({report.get('succeeded', 0)}/{report.get('total', 0)} succeeded)",
            )
            conn.commit()
        finally:
            conn.close()
        return report

    @r.put("/api/v1/admin/seo/config")
    def admin_seo_config(body: SeoConfigIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            _set_setting(conn, "seo_autoping_enabled", bool(body.seo_autoping_enabled))
            _set_setting(conn, "seo_site_origin", (body.seo_site_origin or "").strip().rstrip("/"))
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "seo.config.update",
                "seo",
                "autoping",
                f"SEO Auto-Ping enabled={body.seo_autoping_enabled}",
            )
            return {"ok": True, "enabled": bool(body.seo_autoping_enabled), "seo_site_origin": body.seo_site_origin.strip().rstrip("/")}
        finally:
            conn.close()

    @r.api_route("/{key_name}.txt", methods=["GET", "HEAD"])
    def indexnow_key_txt(key_name: str):
        """Serve the live IndexNow verification key file at /{seo_indexnow_key}.txt."""
        conn = get_conn()
        try:
            expected = get_or_create_indexnow_key(conn)
        finally:
            conn.close()
        if key_name == expected:
            return PlainTextResponse(expected, media_type="text/plain; charset=utf-8")
        from fastapi import HTTPException
        raise HTTPException(404, "Not found")

    return r
