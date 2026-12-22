#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX v5.4.0 — Enterprise Brute-Force Defense, Interactive WAF CAPTCHA Wall,
Live GeoIP/ISP Enrichment, User Security Email Alerts & Automated ISP Abuse Reporting.
"""
from __future__ import annotations

import datetime
import html as _html
import ipaddress
import json
import re
import threading
import time
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from database import get_conn, get_settings_dict, record_audit, set_setting
from notifier import emit_notification, render_email_template, send_mail_with_settings
from security_guard import generate_captcha, verify_captcha

DEFAULT_ABUSE_TEMPLATE = """Subject: [ABUSE REPORT] Confirmed Brute-Force Authentication Attack from {ip} (AS{asn})

Dear {isp} Abuse / Security Team,

Our Internet Exchange Point platform ({ixp_name}) has detected and mitigated a confirmed brute-force authentication attack originating from an IP address routed under your network.

=== Attack Summary ===
- Source IP: {ip}
- Origin ASN: AS{asn}
- Network / ISP: {isp} ({country})
- Total Malicious Attempts: {attempts}
- Targeted Accounts ({targets_count}): {targets}
- Detection Time (UTC): {timestamp}
- Enforcement Applied: {action_taken}

=== Sample Event Logs (UTC) ===
{log_table}

Please investigate this host and take appropriate remedial action in accordance with RFC 2142 and MANRS best practices.

Best regards,
{ixp_name} Security & NOC Team
Contact: {noc_email}
"""

DEFAULT_BF_SETTINGS: dict[str, Any] = {
    "bf_enabled": True,
    "bf_mode": "auto",  # auto | custom
    "bf_max_attempts": 5,
    "bf_window_minutes": 15,
    "bf_lock_minutes": 30,
    "bf_action": "captcha_waf",  # captcha_waf | temp_block | alert_only
    "bf_waf_enabled": True,
    "bf_waf_threshold": 10,
    "bf_waf_duration_minutes": 60,
    "bf_account_alert_threshold": 20,
    "bf_user_failed_login_mail": True,
    "bf_user_reset_mail": True,
    "bf_abuse_enabled": True,
    "bf_abuse_auto_send": False,
    "bf_abuse_threshold": 25,
    "bf_abuse_template": DEFAULT_ABUSE_TEMPLATE,
}

# Short-lived in-memory GeoIP/ISP/Abuse cache (1 hour per IP)
_GEO_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_GEO_TTL = 3600.0
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_USER_ALERT_COOLDOWN: dict[str, float] = {}


def _now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _now_str() -> str:
    return _now_utc().strftime("%Y-%m-%d %H:%M:%S")


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _country_flag_emoji(cc: str) -> str:
    c = (cc or "").strip().upper()
    if len(c) != 2 or not c.isalpha():
        return "🌐"
    return chr(0x1F1E6 + ord(c[0]) - ord("A")) + chr(0x1F1E6 + ord(c[1]) - ord("A"))


def _is_public_ip(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
        return not (addr.is_private or addr.is_loopback or addr.is_reserved or addr.is_multicast or addr.is_link_local)
    except Exception:
        return False


def lookup_ip_intel(ip: str) -> dict[str, Any]:
    """Cached, fast GeoIP + ASN + ISP + official abuse-mailbox lookup (never raises)."""
    clean_ip = (ip or "127.0.0.1").strip()
    now = time.time()
    cached = _GEO_CACHE.get(clean_ip)
    if cached and (now - cached[0]) < _GEO_TTL:
        return cached[1]

    info: dict[str, Any] = {
        "ip": clean_ip,
        "country_code": "",
        "country_name": "Local / Private" if not _is_public_ip(clean_ip) else "Unknown",
        "asn": "",
        "isp": "Local Network" if not _is_public_ip(clean_ip) else "Unknown ISP",
        "abuse_email": "",
    }
    if not _is_public_ip(clean_ip):
        _GEO_CACHE[clean_ip] = (now, info)
        return info

    try:
        with httpx.Client(timeout=2.5, follow_redirects=True, headers={"User-Agent": "OpenIX-Security/5.4"}) as cli:
            # 1) RIPEstat network-info for ASN
            try:
                r1 = cli.get(f"https://stat.ripe.net/data/network-info/data.json?resource={clean_ip}")
                if r1.status_code == 200:
                    d1 = r1.json().get("data") or {}
                    asns = d1.get("asns") or []
                    if asns:
                        info["asn"] = str(asns[0])
            except Exception:
                pass

            # 2) RIPEstat abuse-contact-finder for official ISP abuse email
            try:
                r2 = cli.get(f"https://stat.ripe.net/data/abuse-contact-finder/data.json?resource={clean_ip}")
                if r2.status_code == 200:
                    d2 = r2.json().get("data") or {}
                    ab_list = (d2.get("abuse_contacts") or [])
                    for em in ab_list:
                        if _EMAIL_RE.fullmatch(str(em or "").strip()):
                            info["abuse_email"] = str(em).strip().lower()
                            break
                    hinfo = d2.get("holder_info") or {}
                    if hinfo.get("name"):
                        info["isp"] = str(hinfo["name"]).strip()[:120]
            except Exception:
                pass

            # 3) RIPEstat geoloc / WHOIS fallback for country & ISP
            try:
                r3 = cli.get(f"https://stat.ripe.net/data/maxmind-geo-lite/data.json?resource={clean_ip}")
                if r3.status_code == 200:
                    locs = (r3.json().get("data") or {}).get("located_resources") or []
                    for loc in locs:
                        for lg in loc.get("locations") or []:
                            cc = str(lg.get("country") or "").strip().upper()
                            if len(cc) == 2 and cc.isalpha():
                                info["country_code"] = cc
                                info["country_name"] = lg.get("city") + f", {cc}" if lg.get("city") else cc
                                break
                        if info["country_code"]:
                            break
            except Exception:
                pass
    except Exception:
        pass

    _GEO_CACHE[clean_ip] = (now, info)
    return info


def ensure_bruteforce_schema() -> None:
    conn = get_conn()
    try:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS bf_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip TEXT NOT NULL,
                country_code TEXT DEFAULT '',
                country_name TEXT DEFAULT '',
                asn TEXT DEFAULT '',
                isp TEXT DEFAULT '',
                target_identifier TEXT DEFAULT '',
                account_exists INTEGER DEFAULT 0,
                event_type TEXT NOT NULL DEFAULT 'failed_login',
                user_agent TEXT DEFAULT '',
                path TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_bf_events_created ON bf_events(created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_bf_events_ip ON bf_events(ip, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_bf_events_target ON bf_events(target_identifier, account_exists)")

        conn.execute(
            """CREATE TABLE IF NOT EXISTS bf_ip_state (
                ip TEXT PRIMARY KEY,
                country_code TEXT DEFAULT '',
                country_name TEXT DEFAULT '',
                asn TEXT DEFAULT '',
                isp TEXT DEFAULT '',
                abuse_email TEXT DEFAULT '',
                failed_count INTEGER DEFAULT 0,
                nonexistent_count INTEGER DEFAULT 0,
                existing_count INTEGER DEFAULT 0,
                total_attempts INTEGER DEFAULT 0,
                waf_until TEXT DEFAULT '',
                blocked_until TEXT DEFAULT '',
                waf_solved_count INTEGER DEFAULT 0,
                last_target TEXT DEFAULT '',
                last_seen_at TEXT DEFAULT '',
                abuse_reported_at TEXT DEFAULT '',
                status TEXT DEFAULT 'monitoring'
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_bf_ip_status ON bf_ip_state(status, total_attempts DESC)")

        conn.execute(
            """CREATE TABLE IF NOT EXISTS bf_abuse_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip TEXT NOT NULL,
                asn TEXT DEFAULT '',
                isp TEXT DEFAULT '',
                country_code TEXT DEFAULT '',
                abuse_email TEXT DEFAULT '',
                total_attempts INTEGER DEFAULT 0,
                targets_json TEXT DEFAULT '[]',
                subject TEXT NOT NULL,
                body_text TEXT NOT NULL,
                status TEXT DEFAULT 'draft',
                sent_by TEXT DEFAULT '',
                sent_at TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )"""
        )

        # Ensure default settings keys exist
        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        for k, v in DEFAULT_BF_SETTINGS.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()


def get_bf_config(conn) -> dict[str, Any]:
    s = get_settings_dict(conn)
    cfg = {k: s.get(k, v) for k, v in DEFAULT_BF_SETTINGS.items()}
    return cfg


def check_ip_waf_or_block(ip: str) -> dict[str, Any]:
    """Fast synchronous check called by middleware/login before processing sensitive requests."""
    if not ip:
        return {"blocked": False, "waf_challenge": False}
    conn = get_conn()
    try:
        cfg = get_bf_config(conn)
        if not bool(cfg.get("bf_enabled", True)):
            return {"blocked": False, "waf_challenge": False}
        row = conn.execute(
            "SELECT ip, status, waf_until, blocked_until, total_attempts, country_code, isp, asn FROM bf_ip_state WHERE ip=? LIMIT 1",
            (ip,),
        ).fetchone()
        if not row:
            return {"blocked": False, "waf_challenge": False}
        now_s = _now_str()
        if row["blocked_until"] and row["blocked_until"] > now_s:
            return {
                "blocked": True,
                "waf_challenge": False,
                "ip": ip,
                "until": row["blocked_until"],
                "attempts": int(row["total_attempts"] or 0),
            }
        if bool(cfg.get("bf_waf_enabled", True)) and row["waf_until"] and row["waf_until"] > now_s:
            return {
                "blocked": False,
                "waf_challenge": True,
                "ip": ip,
                "until": row["waf_until"],
                "attempts": int(row["total_attempts"] or 0),
                "country_code": row["country_code"] or "",
                "isp": row["isp"] or "",
            }
        return {"blocked": False, "waf_challenge": False}
    except Exception:
        return {"blocked": False, "waf_challenge": False}
    finally:
        conn.close()


def _build_security_alert_html_table(
    ip: str,
    intel: dict[str, Any],
    event_label: str,
    target: str,
    user_agent: str,
    attempts_count: int = 1,
) -> tuple[str, str]:
    cc = intel.get("country_code") or ""
    flag = _country_flag_emoji(cc)
    country_disp = f"{flag} {intel.get('country_name') or cc or 'Unknown'}"
    isp_disp = f"{intel.get('isp') or 'Unknown'}" + (f" (AS{intel['asn']})" if intel.get("asn") else "")
    ts = _now_str() + " UTC"
    ua_short = (user_agent or "Unknown")[:180]

    txt = (
        f"Event: {event_label}\n"
        f"Account: {target}\n"
        f"Source IP: {ip}\n"
        f"Country: {country_disp}\n"
        f"ISP / ASN: {isp_disp}\n"
        f"Attempts (24h): {attempts_count}\n"
        f"User-Agent: {ua_short}\n"
        f"Timestamp: {ts}\n"
    )
    html_table = (
        '<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;font-family:Inter,Arial,sans-serif;">'
        '<thead><tr style="background:#0f172a;color:#ffffff;">'
        '<th style="padding:8px 12px;text-align:left;border:1px solid #334155;">Security Telemetry Field</th>'
        '<th style="padding:8px 12px;text-align:left;border:1px solid #334155;">Observed Value</th>'
        '</tr></thead><tbody>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Event</td><td style="padding:8px 12px;border:1px solid #e2e8f0;">{_html.escape(event_label)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Target Account</td><td style="padding:8px 12px;border:1px solid #e2e8f0;font-family:monospace;">{_html.escape(target)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Source IP</td><td style="padding:8px 12px;border:1px solid #e2e8f0;font-family:monospace;">{_html.escape(ip)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Country / Location</td><td style="padding:8px 12px;border:1px solid #e2e8f0;">{_html.escape(country_disp)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">ISP / ASN</td><td style="padding:8px 12px;border:1px solid #e2e8f0;">{_html.escape(isp_disp)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Recent Attempts</td><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:700;color:#b91c1c;">{attempts_count}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Browser / User-Agent</td><td style="padding:8px 12px;border:1px solid #e2e8f0;font-size:12px;">{_html.escape(ua_short)}</td></tr>'
        f'<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:600;background:#f8fafc;">Time (UTC)</td><td style="padding:8px 12px;border:1px solid #e2e8f0;font-family:monospace;">{_html.escape(ts)}</td></tr>'
        '</tbody></table>'
    )
    return txt, html_table


def _send_security_email_async(
    settings: dict[str, Any],
    to_email: str,
    title: str,
    intro_text: str,
    table_txt: str,
    table_html: str,
    severity: str = "SECURITY ALERT",
) -> None:
    if not to_email or "@" not in to_email or settings.get("mail_provider", "none") == "none":
        return

    def _worker():
        try:
            subj, txt, htm = render_email_template(
                settings,
                "security",
                {
                    "title": title,
                    "message": f"{intro_text}\n\n{table_txt}",
                    "severity": severity,
                },
            )
            # Inject rich structured HTML table right before closing body container
            if "</body>" in htm:
                htm = htm.replace("</body>", f"<div style='max-width:620px;margin:0 auto 24px;padding:0 16px;'>{table_html}</div></body>", 1)
            send_mail_with_settings(
                settings,
                to_email=to_email,
                subject=subj,
                body_text=txt,
                body_html=htm,
                include_unsubscribe=False,
                category="security",
            )
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


def render_abuse_report_for_ip(conn, ip: str) -> dict[str, Any]:
    s = get_settings_dict(conn)
    cfg = get_bf_config(conn)
    row = conn.execute("SELECT * FROM bf_ip_state WHERE ip=? LIMIT 1", (ip,)).fetchone()
    intel = lookup_ip_intel(ip)

    asn = (row["asn"] if row and row["asn"] else "") or intel.get("asn") or "Unknown"
    isp = (row["isp"] if row and row["isp"] else "") or intel.get("isp") or "Unknown ISP"
    cc = (row["country_code"] if row and row["country_code"] else "") or intel.get("country_code") or "XX"
    abuse_email = (row["abuse_email"] if row and row["abuse_email"] else "") or intel.get("abuse_email") or ""

    events = conn.execute(
        "SELECT created_at, event_type, target_identifier, account_exists, path FROM bf_events WHERE ip=? ORDER BY id DESC LIMIT 30",
        (ip,),
    ).fetchall()
    targets = sorted({str(e["target_identifier"]) for e in events if e["target_identifier"]})
    log_lines = [
        f"[{e['created_at']} UTC] type={e['event_type']} target={e['target_identifier'] or '-'} exists={bool(e['account_exists'])} path={e['path'] or '/api/v1/auth/login'}"
        for e in events
    ]
    total_attempts = int(row["total_attempts"]) if row else len(events)
    ixp_name = (s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX").strip()
    noc_email = (s.get("abuse_email") or s.get("noc_email") or "noc@example.net").strip()
    action_taken = (row["status"] if row else "waf_trapped").upper()

    tpl = str(cfg.get("bf_abuse_template") or DEFAULT_ABUSE_TEMPLATE)
    filled = (
        tpl.replace("{ip}", ip)
        .replace("{asn}", str(asn))
        .replace("{isp}", str(isp))
        .replace("{country}", str(cc))
        .replace("{attempts}", str(total_attempts))
        .replace("{targets_count}", str(len(targets)))
        .replace("{targets}", ", ".join(targets[:15]) or "N/A")
        .replace("{log_table}", "\n".join(log_lines) or "No events logged.")
        .replace("{ixp_name}", ixp_name)
        .replace("{noc_email}", noc_email)
        .replace("{abuse_email}", abuse_email or "N/A")
        .replace("{timestamp}", _now_str() + " UTC")
        .replace("{action_taken}", action_taken)
    )
    subject = f"[ABUSE REPORT] Confirmed Brute-Force Attack from {ip} (AS{asn}) — {ixp_name}"
    body = filled
    if filled.lower().startswith("subject:"):
        first, _, rest = filled.partition("\n")
        subject = first.split(":", 1)[1].strip() or subject
        body = rest.lstrip("\r\n")

    return {
        "ip": ip,
        "asn": str(asn),
        "isp": str(isp),
        "country_code": str(cc),
        "country_flag": _country_flag_emoji(cc),
        "abuse_email": abuse_email,
        "total_attempts": total_attempts,
        "targets": targets,
        "subject": subject,
        "body_text": body,
    }


def record_auth_security_event(
    ip: str,
    target_identifier: str,
    account_exists: bool,
    event_type: str = "failed_login",
    user_agent: str = "",
    path: str = "/api/v1/auth/login",
    target_user_email: str = "",
    target_user_name: str = "",
) -> dict[str, Any]:
    """Record a failed login / invalid CAPTCHA / password reset event, update WAF/block state,
    send rich user security alerts (including 20+ brute-force warning), and auto-generate ISP abuse report if threshold exceeded."""
    clean_ip = (ip or "127.0.0.1").strip()
    clean_target = (target_identifier or "").strip()[:160]
    now_dt = _now_utc()
    now_s = now_dt.strftime("%Y-%m-%d %H:%M:%S")
    intel = lookup_ip_intel(clean_ip)

    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        cfg = get_bf_config(conn)

        conn.execute(
            """INSERT INTO bf_events
               (ip, country_code, country_name, asn, isp, target_identifier, account_exists, event_type, user_agent, path, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                clean_ip,
                intel["country_code"],
                intel["country_name"],
                intel["asn"],
                intel["isp"],
                clean_target,
                1 if account_exists else 0,
                event_type,
                (user_agent or "")[:240],
                path[:120],
                now_s,
            ),
        )

        # Update per-IP state for failed auth events
        waf_triggered = False
        blocked_triggered = False
        abuse_triggered = False

        if event_type in ("failed_login", "invalid_captcha"):
            existing_ip = conn.execute("SELECT * FROM bf_ip_state WHERE ip=? LIMIT 1", (clean_ip,)).fetchone()
            failed_inc = 1
            exist_inc = 1 if account_exists else 0
            nonexist_inc = 0 if account_exists else 1

            if existing_ip:
                total_att = int(existing_ip["total_attempts"] or 0) + 1
                failed_cnt = int(existing_ip["failed_count"] or 0) + failed_inc
                exist_cnt = int(existing_ip["existing_count"] or 0) + exist_inc
                nonexist_cnt = int(existing_ip["nonexistent_count"] or 0) + nonexist_inc
                status = existing_ip["status"] or "monitoring"
                waf_until = existing_ip["waf_until"] or ""
                blocked_until = existing_ip["blocked_until"] or ""
                abuse_reported_at = existing_ip["abuse_reported_at"] or ""
            else:
                total_att = 1
                failed_cnt = 1
                exist_cnt = exist_inc
                nonexist_cnt = nonexist_inc
                status = "monitoring"
                waf_until = ""
                blocked_until = ""
                abuse_reported_at = ""

            # Windowed attempts for enforcement
            win_min = max(1, int(cfg.get("bf_window_minutes") or 15))
            win_since = (now_dt - datetime.timedelta(minutes=win_min)).strftime("%Y-%m-%d %H:%M:%S")
            win_count = int(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM bf_events WHERE ip=? AND event_type IN ('failed_login','invalid_captcha') AND created_at >= ?",
                    (clean_ip, win_since),
                ).fetchone()["c"]
            )

            if bool(cfg.get("bf_enabled", True)):
                max_att = max(2, int(cfg.get("bf_max_attempts") or 5))
                waf_thr = max(max_att, int(cfg.get("bf_waf_threshold") or 10))
                waf_dur = max(5, int(cfg.get("bf_waf_duration_minutes") or 60))
                lock_dur = max(5, int(cfg.get("bf_lock_minutes") or 30))
                action = str(cfg.get("bf_action") or "captcha_waf")

                if win_count >= waf_thr and bool(cfg.get("bf_waf_enabled", True)):
                    waf_until = (now_dt + datetime.timedelta(minutes=waf_dur)).strftime("%Y-%m-%d %H:%M:%S")
                    status = "waf_trapped"
                    waf_triggered = True
                elif win_count >= max_att:
                    if action == "temp_block":
                        blocked_until = (now_dt + datetime.timedelta(minutes=lock_dur)).strftime("%Y-%m-%d %H:%M:%S")
                        status = "blocked"
                        blocked_triggered = True
                    elif action == "captcha_waf" and bool(cfg.get("bf_waf_enabled", True)):
                        waf_until = (now_dt + datetime.timedelta(minutes=lock_dur)).strftime("%Y-%m-%d %H:%M:%S")
                        status = "waf_trapped"
                        waf_triggered = True

            conn.execute(
                """INSERT INTO bf_ip_state
                   (ip, country_code, country_name, asn, isp, abuse_email, failed_count, nonexistent_count, existing_count,
                    total_attempts, waf_until, blocked_until, last_target, last_seen_at, abuse_reported_at, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(ip) DO UPDATE SET
                     country_code=excluded.country_code, country_name=excluded.country_name,
                     asn=excluded.asn, isp=excluded.isp,
                     abuse_email=CASE WHEN excluded.abuse_email!='' THEN excluded.abuse_email ELSE bf_ip_state.abuse_email END,
                     failed_count=excluded.failed_count, nonexistent_count=excluded.nonexistent_count,
                     existing_count=excluded.existing_count, total_attempts=excluded.total_attempts,
                     waf_until=excluded.waf_until, blocked_until=excluded.blocked_until,
                     last_target=excluded.last_target, last_seen_at=excluded.last_seen_at,
                     status=excluded.status""",
                (
                    clean_ip,
                    intel["country_code"],
                    intel["country_name"],
                    intel["asn"],
                    intel["isp"],
                    intel["abuse_email"],
                    failed_cnt,
                    nonexist_cnt,
                    exist_cnt,
                    total_att,
                    waf_until,
                    blocked_until,
                    clean_target,
                    now_s,
                    abuse_reported_at,
                    status,
                ),
            )

            # Confirmed Brute-Force -> Automated ISP Abuse Report Draft / Auto-Send
            abuse_thr = max(5, int(cfg.get("bf_abuse_threshold") or 25))
            if bool(cfg.get("bf_abuse_enabled", True)) and total_att >= abuse_thr and not abuse_reported_at:
                abuse_triggered = True
                rep = render_abuse_report_for_ip(conn, clean_ip)
                rep_status = "draft"
                sent_at = ""
                if bool(cfg.get("bf_abuse_auto_send", False)) and rep["abuse_email"] and s.get("mail_provider", "none") != "none":
                    try:
                        send_mail_with_settings(
                            s,
                            to_email=rep["abuse_email"],
                            subject=rep["subject"],
                            body_text=rep["body_text"],
                            body_html=f"<pre style='font-family:monospace;font-size:13px;white-space:pre-wrap;'>{_html.escape(rep['body_text'])}</pre>",
                            include_unsubscribe=False,
                            category="security",
                        )
                        rep_status = "sent"
                        sent_at = now_s
                    except Exception:
                        rep_status = "failed"
                conn.execute(
                    """INSERT INTO bf_abuse_reports
                       (ip, asn, isp, country_code, abuse_email, total_attempts, targets_json, subject, body_text, status, sent_by, sent_at, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?)""",
                    (
                        clean_ip, rep["asn"], rep["isp"], rep["country_code"], rep["abuse_email"],
                        rep["total_attempts"], json.dumps(rep["targets"]), rep["subject"], rep["body_text"],
                        rep_status, sent_at, now_s,
                    ),
                )
                conn.execute("UPDATE bf_ip_state SET abuse_reported_at=?, status='abuse_reported' WHERE ip=?", (now_s, clean_ip))
                emit_notification(
                    conn,
                    "security",
                    "critical",
                    f"Confirmed Brute-Force Attack from {clean_ip} ({total_att} attempts)",
                    f"ISP: {rep['isp']} (AS{rep['asn']}) | Abuse: {rep['abuse_email'] or 'Manual Lookup'} | Status: {rep_status.upper()}",
                    {"ip": clean_ip, "target_url": "/admin/security-center"},
                )

            # User Email Security Alerts (Existing Account Failed Login & 20+ Brute-Force Alert)
            if account_exists and target_user_email and bool(cfg.get("bf_user_failed_login_mail", True)):
                day_since = (now_dt - datetime.timedelta(hours=24)).strftime("%Y-%m-%d %H:%M:%S")
                acct_fails_24h = int(
                    conn.execute(
                        "SELECT COUNT(*) AS c FROM bf_events WHERE LOWER(target_identifier)=LOWER(?) AND account_exists=1 AND event_type='failed_login' AND created_at >= ?",
                        (clean_target, day_since),
                    ).fetchone()["c"]
                )
                bf_acct_thr = max(5, int(cfg.get("bf_account_alert_threshold") or 20))
                cd_key = f"fail:{target_user_email.lower()}"
                last_alert = _USER_ALERT_COOLDOWN.get(cd_key, 0.0)
                if acct_fails_24h >= bf_acct_thr and (time.time() - last_alert) > 1800:
                    _USER_ALERT_COOLDOWN[cd_key] = time.time()
                    txt_t, htm_t = _build_security_alert_html_table(
                        clean_ip, intel, "High-Volume Brute-Force Attack Detected (20+ Failed Logins)", clean_target, user_agent, acct_fails_24h
                    )
                    _send_security_email_async(
                        s,
                        target_user_email,
                        f"URGENT: Brute-Force Attack Detected on Your Account ({acct_fails_24h} Attempts)",
                        f"Hello {target_user_name or target_user_email},\n\nWe detected {acct_fails_24h} failed sign-in attempts targeting your account in the last 24 hours. Our WAF & Brute-Force Defense is actively mitigating malicious IPs. Please ensure 2FA is enabled.",
                        txt_t,
                        htm_t,
                        severity="BRUTE-FORCE WARNING",
                    )
                elif acct_fails_24h in (1, 5, 10) and (time.time() - last_alert) > 300:
                    _USER_ALERT_COOLDOWN[cd_key] = time.time()
                    txt_t, htm_t = _build_security_alert_html_table(
                        clean_ip, intel, "Failed Sign-In Attempt (Wrong Password)", clean_target, user_agent, acct_fails_24h
                    )
                    _send_security_email_async(
                        s,
                        target_user_email,
                        "Security Alert: Failed Sign-In Attempt on Your Account",
                        f"Hello {target_user_name or target_user_email},\n\nSomeone attempted to sign in to your account with an incorrect password. If this was not you, we recommend enabling 2FA or updating your password.",
                        txt_t,
                        htm_t,
                        severity="SECURITY ALERT",
                    )

        elif event_type == "password_reset" and account_exists and target_user_email and bool(cfg.get("bf_user_reset_mail", True)):
            txt_t, htm_t = _build_security_alert_html_table(
                clean_ip, intel, "Password Reset Requested — Was This You?", clean_target, user_agent, 1
            )
            _send_security_email_async(
                s,
                target_user_email,
                "Security Notice: Password Reset Requested — Was This You?",
                f"Hello {target_user_name or target_user_email},\n\nA password reset request was just initiated for your account. If this was you, you can proceed with the 6-digit verification code. If you did NOT request this, please ignore the code and contact NOC immediately.",
                txt_t,
                htm_t,
                severity="PASSWORD RESET NOTICE",
            )

        conn.commit()
        return {
            "waf_triggered": waf_triggered,
            "blocked_triggered": blocked_triggered,
            "abuse_triggered": abuse_triggered,
            "intel": intel,
        }
    except Exception:
        return {"waf_triggered": False, "blocked_triggered": False, "abuse_triggered": False}
    finally:
        conn.close()


class BfSettingsIn(BaseModel):
    bf_enabled: Optional[bool] = None
    bf_mode: Optional[str] = Field(None, pattern="^(auto|custom)$")
    bf_max_attempts: Optional[int] = Field(None, ge=2, le=100)
    bf_window_minutes: Optional[int] = Field(None, ge=1, le=1440)
    bf_lock_minutes: Optional[int] = Field(None, ge=1, le=10080)
    bf_action: Optional[str] = Field(None, pattern="^(captcha_waf|temp_block|alert_only)$")
    bf_waf_enabled: Optional[bool] = None
    bf_waf_threshold: Optional[int] = Field(None, ge=3, le=500)
    bf_waf_duration_minutes: Optional[int] = Field(None, ge=5, le=10080)
    bf_account_alert_threshold: Optional[int] = Field(None, ge=3, le=500)
    bf_user_failed_login_mail: Optional[bool] = None
    bf_user_reset_mail: Optional[bool] = None
    bf_abuse_enabled: Optional[bool] = None
    bf_abuse_auto_send: Optional[bool] = None
    bf_abuse_threshold: Optional[int] = Field(None, ge=5, le=1000)
    bf_abuse_template: Optional[str] = Field(None, max_length=8000)


class WafVerifyIn(BaseModel):
    captcha_token: str = Field(..., min_length=4)
    captcha_answer: str = Field(..., min_length=1, max_length=16)


class IpActionIn(BaseModel):
    ip: str = Field(..., min_length=3, max_length=64)
    action: str = Field(..., pattern="^(waf_trap|block|unblock)$")
    duration_minutes: int = Field(60, ge=5, le=10080)


class AbuseSendIn(BaseModel):
    ip: str = Field(..., min_length=3, max_length=64)
    abuse_email: str = Field(..., min_length=5, max_length=200)
    subject: str = Field(..., min_length=3, max_length=240)
    body_text: str = Field(..., min_length=10, max_length=15000)


def build_bruteforce_router(require_admin) -> APIRouter:
    ensure_bruteforce_schema()
    r = APIRouter(prefix="/api/v1", tags=["bruteforce-waf"])

    # ------------------------------------------------------------------
    # Public WAF CAPTCHA Wall Status & Verification Endpoints
    # ------------------------------------------------------------------
    @r.get("/security/waf/status")
    def waf_status(request: Request):
        ip = _client_ip(request)
        st = check_ip_waf_or_block(ip)
        cap = generate_captcha() if st.get("waf_challenge") else None
        return {**st, "ip": ip, "captcha": cap}

    @r.post("/security/waf/verify")
    def waf_verify(body: WafVerifyIn, request: Request):
        ip = _client_ip(request)
        if not verify_captcha(body.captcha_token, body.captcha_answer):
            raise HTTPException(400, "Invalid or expired WAF CAPTCHA code. Please try again.")
        conn = get_conn()
        try:
            now_s = _now_str()
            conn.execute(
                "UPDATE bf_ip_state SET waf_until='', waf_solved_count=waf_solved_count+1, status='monitoring' WHERE ip=?",
                (ip,),
            )
            conn.execute(
                "INSERT INTO bf_events (ip, event_type, user_agent, path, created_at) VALUES (?, 'waf_solved', ?, '/api/v1/security/waf/verify', ?)",
                (ip, (request.headers.get("user-agent") or "")[:200], now_s),
            )
            conn.commit()
            return {"ok": True, "message": "WAF security verification passed."}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # Admin Brute-Force & WAF Settings (Auto-Saving Switchers)
    # ------------------------------------------------------------------
    @r.get("/admin/security-center/settings")
    def get_bf_settings(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            return get_bf_config(conn)
        finally:
            conn.close()

    @r.put("/admin/security-center/settings")
    def update_bf_settings(body: BfSettingsIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            data = body.model_dump(exclude_none=True)
            for k, v in data.items():
                set_setting(conn, k, v)
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "security.bruteforce.settings",
                "settings",
                "bruteforce",
                f"Updated brute-force/WAF settings: {', '.join(sorted(data.keys()))}",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True, "settings": get_bf_config(conn)}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # Admin Security Center: Metrics, Paginated Events, Targets, IPs, Abuse
    # ------------------------------------------------------------------
    @r.get("/admin/security-center/overview")
    def get_security_center_overview(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now_s = _now_str()
            day_ago = (_now_utc() - datetime.timedelta(hours=24)).strftime("%Y-%m-%d %H:%M:%S")
            total_events = int(conn.execute("SELECT COUNT(*) AS c FROM bf_events").fetchone()["c"])
            events_24h = int(conn.execute("SELECT COUNT(*) AS c FROM bf_events WHERE created_at >= ?", (day_ago,)).fetchone()["c"])
            existing_hits = int(conn.execute("SELECT COUNT(*) AS c FROM bf_events WHERE account_exists=1 AND event_type IN ('failed_login','invalid_captcha')").fetchone()["c"])
            nonexist_hits = int(conn.execute("SELECT COUNT(*) AS c FROM bf_events WHERE account_exists=0 AND event_type IN ('failed_login','invalid_captcha')").fetchone()["c"])
            waf_active = int(conn.execute("SELECT COUNT(*) AS c FROM bf_ip_state WHERE waf_until > ?", (now_s,)).fetchone()["c"])
            blocked_active = int(conn.execute("SELECT COUNT(*) AS c FROM bf_ip_state WHERE blocked_until > ?", (now_s,)).fetchone()["c"])
            abuse_sent = int(conn.execute("SELECT COUNT(*) AS c FROM bf_abuse_reports WHERE status='sent'").fetchone()["c"])
            abuse_total = int(conn.execute("SELECT COUNT(*) AS c FROM bf_abuse_reports").fetchone()["c"])
            unique_ips = int(conn.execute("SELECT COUNT(*) AS c FROM bf_ip_state").fetchone()["c"])
            return {
                "metrics": {
                    "total_events": total_events,
                    "events_24h": events_24h,
                    "existing_account_hits": existing_hits,
                    "nonexistent_account_hits": nonexist_hits,
                    "waf_active_ips": waf_active,
                    "blocked_active_ips": blocked_active,
                    "abuse_reports_sent": abuse_sent,
                    "abuse_reports_total": abuse_total,
                    "unique_attacker_ips": unique_ips,
                },
                "settings": get_bf_config(conn),
            }
        finally:
            conn.close()

    @r.get("/admin/security-center/events")
    def list_security_events(
        page: int = Query(1, ge=1),
        page_size: int = Query(20, ge=5, le=100),
        q: str = Query(""),
        account_filter: str = Query("all", pattern="^(all|existing|nonexistent)$"),
        event_type: str = Query(""),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            where = ["1=1"]
            params: list[Any] = []
            if account_filter == "existing":
                where.append("account_exists=1")
            elif account_filter == "nonexistent":
                where.append("account_exists=0")
            if event_type:
                where.append("event_type=?")
                params.append(event_type)
            if q.strip():
                like = f"%{q.strip()}%"
                where.append("(ip LIKE ? OR target_identifier LIKE ? OR isp LIKE ? OR country_code LIKE ?)")
                params.extend([like, like, like, like])
            wsql = " AND ".join(where)
            total = int(conn.execute(f"SELECT COUNT(*) AS c FROM bf_events WHERE {wsql}", tuple(params)).fetchone()["c"])
            offset = (page - 1) * page_size
            rows = conn.execute(
                f"SELECT * FROM bf_events WHERE {wsql} ORDER BY id DESC LIMIT ? OFFSET ?",
                (*params, page_size, offset),
            ).fetchall()
            items = [{**dict(x), "account_exists": bool(x["account_exists"]), "country_flag": _country_flag_emoji(x["country_code"])} for x in rows]
            return {"items": items, "total": total, "page": page, "page_size": page_size}
        finally:
            conn.close()

    @r.get("/admin/security-center/targets")
    def list_targeted_accounts(
        page: int = Query(1, ge=1),
        page_size: int = Query(20, ge=5, le=100),
        account_filter: str = Query("all", pattern="^(all|existing|nonexistent)$"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            where = ["target_identifier != ''", "event_type IN ('failed_login','invalid_captcha')"]
            if account_filter == "existing":
                where.append("account_exists=1")
            elif account_filter == "nonexistent":
                where.append("account_exists=0")
            wsql = " AND ".join(where)
            total = int(
                conn.execute(f"SELECT COUNT(DISTINCT LOWER(target_identifier)) AS c FROM bf_events WHERE {wsql}").fetchone()["c"]
            )
            offset = (page - 1) * page_size
            rows = conn.execute(
                f"""SELECT LOWER(target_identifier) AS target,
                           MAX(account_exists) AS account_exists,
                           COUNT(*) AS attempts,
                           COUNT(DISTINCT ip) AS distinct_ips,
                           MAX(created_at) AS last_attempt
                    FROM bf_events
                    WHERE {wsql}
                    GROUP BY LOWER(target_identifier)
                    ORDER BY attempts DESC, last_attempt DESC
                    LIMIT ? OFFSET ?""",
                (page_size, offset),
            ).fetchall()
            items = [{**dict(x), "account_exists": bool(x["account_exists"])} for x in rows]
            return {"items": items, "total": total, "page": page, "page_size": page_size}
        finally:
            conn.close()

    @r.get("/admin/security-center/ips")
    def list_attacker_ips(
        page: int = Query(1, ge=1),
        page_size: int = Query(20, ge=5, le=100),
        q: str = Query(""),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            where = ["1=1"]
            params: list[Any] = []
            if q.strip():
                like = f"%{q.strip()}%"
                where.append("(ip LIKE ? OR isp LIKE ? OR asn LIKE ? OR last_target LIKE ?)")
                params.extend([like, like, like, like])
            wsql = " AND ".join(where)
            total = int(conn.execute(f"SELECT COUNT(*) AS c FROM bf_ip_state WHERE {wsql}", tuple(params)).fetchone()["c"])
            offset = (page - 1) * page_size
            rows = conn.execute(
                f"SELECT * FROM bf_ip_state WHERE {wsql} ORDER BY total_attempts DESC, last_seen_at DESC LIMIT ? OFFSET ?",
                (*params, page_size, offset),
            ).fetchall()
            now_s = _now_str()
            items = []
            for x in rows:
                d = dict(x)
                d["country_flag"] = _country_flag_emoji(d.get("country_code") or "")
                d["is_waf_active"] = bool(d.get("waf_until") and d["waf_until"] > now_s)
                d["is_blocked_active"] = bool(d.get("blocked_until") and d["blocked_until"] > now_s)
                items.append(d)
            return {"items": items, "total": total, "page": page, "page_size": page_size}
        finally:
            conn.close()

    @r.post("/admin/security-center/ip-action")
    def apply_ip_action(body: IpActionIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now_dt = _now_utc()
            until_s = (now_dt + datetime.timedelta(minutes=body.duration_minutes)).strftime("%Y-%m-%d %H:%M:%S")
            intel = lookup_ip_intel(body.ip.strip())
            conn.execute(
                """INSERT OR IGNORE INTO bf_ip_state (ip, country_code, country_name, asn, isp, abuse_email, last_seen_at, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'monitoring')""",
                (body.ip.strip(), intel["country_code"], intel["country_name"], intel["asn"], intel["isp"], intel["abuse_email"], _now_str()),
            )
            if body.action == "waf_trap":
                conn.execute("UPDATE bf_ip_state SET waf_until=?, blocked_until='', status='waf_trapped' WHERE ip=?", (until_s, body.ip.strip()))
            elif body.action == "block":
                conn.execute("UPDATE bf_ip_state SET blocked_until=?, status='blocked' WHERE ip=?", (until_s, body.ip.strip()))
            else:
                conn.execute("UPDATE bf_ip_state SET waf_until='', blocked_until='', status='monitoring' WHERE ip=?", (body.ip.strip(),))
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                f"security.ip.{body.action}",
                "ip",
                body.ip.strip(),
                f"Applied {body.action} on {body.ip.strip()} ({body.duration_minutes}m)",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.get("/admin/security-center/abuse/preview")
    def preview_abuse_report(ip: str = Query(..., min_length=3), admin=Depends(require_admin)):
        conn = get_conn()
        try:
            return render_abuse_report_for_ip(conn, ip.strip())
        finally:
            conn.close()

    @r.post("/admin/security-center/abuse/send")
    def send_abuse_report(body: AbuseSendIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if s.get("mail_provider", "none") == "none":
                raise HTTPException(400, "Configure an outbound Mail/SMTP provider in Site Settings before sending abuse reports.")
            rep = render_abuse_report_for_ip(conn, body.ip.strip())
            send_mail_with_settings(
                s,
                to_email=body.abuse_email.strip(),
                subject=body.subject.strip(),
                body_text=body.body_text,
                body_html=f"<pre style='font-family:monospace;font-size:13px;white-space:pre-wrap;'>{_html.escape(body.body_text)}</pre>",
                include_unsubscribe=False,
                category="security",
            )
            now_s = _now_str()
            cur = conn.execute(
                """INSERT INTO bf_abuse_reports
                   (ip, asn, isp, country_code, abuse_email, total_attempts, targets_json, subject, body_text, status, sent_by, sent_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)""",
                (
                    body.ip.strip(), rep["asn"], rep["isp"], rep["country_code"], body.abuse_email.strip(),
                    rep["total_attempts"], json.dumps(rep["targets"]), body.subject.strip(), body.body_text,
                    admin.get("email", "admin"), now_s, now_s,
                ),
            )
            conn.execute(
                "UPDATE bf_ip_state SET abuse_email=?, abuse_reported_at=?, status='abuse_reported' WHERE ip=?",
                (body.abuse_email.strip(), now_s, body.ip.strip()),
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "security.abuse.sent",
                "ip",
                body.ip.strip(),
                f"Sent ISP abuse report for {body.ip.strip()} to {body.abuse_email.strip()}",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True, "id": cur.lastrowid}
        finally:
            conn.close()

    @r.get("/admin/security-center/abuse/reports")
    def list_abuse_reports(page: int = Query(1, ge=1), page_size: int = Query(20, ge=5, le=100), admin=Depends(require_admin)):
        conn = get_conn()
        try:
            total = int(conn.execute("SELECT COUNT(*) AS c FROM bf_abuse_reports").fetchone()["c"])
            offset = (page - 1) * page_size
            rows = conn.execute(
                "SELECT * FROM bf_abuse_reports ORDER BY id DESC LIMIT ? OFFSET ?",
                (page_size, offset),
            ).fetchall()
            items = [{**dict(x), "country_flag": _country_flag_emoji(x["country_code"])} for x in rows]
            return {"items": items, "total": total, "page": page, "page_size": page_size}
        finally:
            conn.close()

    return r
