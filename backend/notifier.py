#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Real Multi-Provider Mail Dispatcher (MailTransit API, MailTransit SMTP, Normal SMTP, Google SMTP, Amazon SES)
and Uptime / Peering Notification Engine for OpenIX."""
import datetime
import html as html_lib
import json
import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formatdate, make_msgid
from typing import Any

import httpx

from database import get_settings_dict

MAIL_THEME_PALETTES = {
    "sidebar-classic": {"bg": "#0f172a", "accent": "#0284c7", "name": "Corporate Slate & Sky"},
    "header-topbar": {"bg": "#091311", "accent": "#059669", "name": "Modern Carbon & Emerald"},
    "mega-menu": {"bg": "#0d1028", "accent": "#4f46e5", "name": "Enterprise Navy & Indigo"},
    "compact-rail": {"bg": "#141414", "accent": "#d97706", "name": "Engineering Graphite & Amber"},
}

DEFAULT_MAIL_TEMPLATES = {
    "welcome": {
        "subject": "[{ixp}] Welcome to {ixp} Peering Portal",
        "body": "Hello {name},\n\nYour account ({email}) has been created on the {ixp} Exchange Portal.\nYou can now sign in to manage peering details and monitor exchange status.",
    },
    "reset": {
        "subject": "[{ixp}] Password Reset Verification Code",
        "body": "Hello {name},\n\nUse the 6-digit verification code below to reset your password (valid for 15 minutes):\n\nVerification Code: {code}\n\nIf you did not request this, please ignore this email.",
    },
    "uptime": {
        "subject": "[{ixp}] [{severity}] {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
    "peering": {
        "subject": "[{ixp}] Peering Notification: {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
    "security": {
        "subject": "[{ixp}] Security Notice: {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
}


def _render_peering_card_html(pal: dict[str, str], safe_vars: dict[str, str], body_text: str) -> str:
    """Build a crisp structured HTML card with peering session details."""
    title_safe = html_lib.escape(safe_vars.get("title") or "Peering Notification")
    req_asn = safe_vars.get("requester_asn") or ""
    req_name = safe_vars.get("requester_name") or ""
    tgt_asn = safe_vars.get("target_asn") or ""
    tgt_name = safe_vars.get("target_name") or ""
    contact = safe_vars.get("contact_email") or ""
    note = safe_vars.get("note") or ""
    ts = safe_vars.get("timestamp") or ""

    rows_html = []
    if req_asn:
        req_disp = f"AS{html_lib.escape(req_asn)}" + (f" &mdash; {html_lib.escape(req_name)}" if req_name else "")
        rows_html.append(
            f"<tr><td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:600;width:36%'>Requester Network</td>"
            f"<td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600'>{req_disp}</td></tr>"
        )
    if tgt_asn:
        tgt_disp = f"AS{html_lib.escape(tgt_asn)}" + (f" &mdash; {html_lib.escape(tgt_name)}" if tgt_name else "")
        rows_html.append(
            f"<tr><td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:600'>Target Network</td>"
            f"<td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600'>{tgt_disp}</td></tr>"
        )
    if contact:
        rows_html.append(
            f"<tr><td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:600'>Requester Contact</td>"
            f"<td style='padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px'>{html_lib.escape(contact)}</td></tr>"
        )
    if ts:
        rows_html.append(
            f"<tr><td style='padding:8px 12px;color:#64748b;font-size:12px;font-weight:600'>Timestamp (UTC)</td>"
            f"<td style='padding:8px 12px;color:#334155;font-size:12px;font-family:monospace'>{html_lib.escape(ts)}</td></tr>"
        )

    details_table = ""
    if rows_html:
        details_table = (
            "<table role='presentation' cellpadding='0' cellspacing='0' width='100%' "
            "style='border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;margin:14px 0;background:#f8fafc'>"
            + "".join(rows_html)
            + "</table>"
        )

    msg_content = note if (req_asn and note) else (safe_vars.get("message") or body_text)
    msg_html = "<br/>".join(html_lib.escape(msg_content).splitlines())

    return (
        f"<div style='margin-bottom:12px'>"
        f"<span style='display:inline-block;padding:3px 10px;border-radius:999px;background:{pal['accent']};color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase'>PEERING</span>"
        f"<h2 style='margin:10px 0 6px 0;font-size:17px;line-height:1.35;color:#0f172a'>{title_safe}</h2>"
        f"</div>"
        f"{details_table}"
        f"<div style='padding:14px 16px;background:#f8fafc;border-left:3px solid {pal['accent']};border-radius:6px;color:#1e293b;font-size:13.5px;line-height:1.65'>"
        f"{msg_html}"
        f"</div>"
    )


def render_email_template(settings: dict[str, Any], tpl_key: str, variables: dict[str, Any]) -> tuple[str, str, str]:
    """Render (subject, text_body, html_body) matching either the active site theme or custom mail theme."""
    tpl_theme = settings.get("mail_template_theme") or "follow_site"
    if tpl_theme == "follow_site":
        tpl_theme = settings.get("theme_layout") or "sidebar-classic"
    pal = MAIL_THEME_PALETTES.get(tpl_theme, MAIL_THEME_PALETTES["sidebar-classic"])

    ixp = settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX"
    defaults = DEFAULT_MAIL_TEMPLATES.get(tpl_key, DEFAULT_MAIL_TEMPLATES["uptime"])
    subj_raw = settings.get(f"tpl_{tpl_key}_subject") or defaults["subject"]
    body_raw = settings.get(f"tpl_{tpl_key}_body") or defaults["body"]

    safe_vars = {
        "ixp": ixp,
        "name": "",
        "email": "",
        "code": "",
        "title": "",
        "message": "",
        "severity": "INFO",
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    safe_vars.update({k: str(v) for k, v in variables.items()})

    class _SafeDict(dict):
        def __missing__(self, key):
            return "{" + key + "}"

    subject = subj_raw.format_map(_SafeDict(safe_vars))
    body_text = body_raw.format_map(_SafeDict(safe_vars))
    if tpl_key == "peering":
        inner_html = _render_peering_card_html(pal, safe_vars, body_text)
    else:
        inner_html = "<br/>".join(html_lib.escape(body_text).splitlines())
    ixp_safe = html_lib.escape(ixp)
    noc_safe = html_lib.escape(settings.get("noc_email") or "")
    web_safe = html_lib.escape(settings.get("website") or "")
    subj_safe = html_lib.escape(subject)

    html = (
        "<!DOCTYPE html>"
        "<html lang=\"en\">"
        "<head>"
        "<meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        f"<title>{subj_safe}</title>"
        "</head>"
        "<body style=\"margin:0;padding:0;background:#f8fafc;font-family:IBM Plex Sans,Inter,Arial,sans-serif\">"
        "<div style='background:#f8fafc;padding:28px 16px;font-family:IBM Plex Sans,Inter,Arial,sans-serif'>"
        "<div style='max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden'>"
        f"<div style='background:{pal['bg']};border-bottom:3px solid {pal['accent']};padding:18px 24px;color:#ffffff;font-size:15px;font-weight:700;letter-spacing:-0.01em'>{ixp_safe}</div>"
        f"<div style='padding:24px;color:#0f172a;font-size:14px;line-height:1.65'>{inner_html}</div>"
        "<div style='background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;font-size:11px;color:#64748b'>"
        f"{ixp_safe}{' &middot; ' + noc_safe if noc_safe else ''}{' &middot; ' + web_safe if web_safe else ''}"
        "</div></div></div>"
        "</body></html>"
    )
    return subject, body_text, html


def _build_mime(
    from_name: str,
    from_email: str,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str = "",
    reply_to: str = "",
    include_unsubscribe: bool = True,
) -> MIMEMultipart:
    msg = MIMEMultipart("alternative")
    msg["MIME-Version"] = "1.0"
    msg["Date"] = formatdate(localtime=False)
    domain = from_email.split("@", 1)[1].strip() if "@" in from_email else "openix.local"
    msg["Message-ID"] = make_msgid(domain=domain)
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{from_email}>" if from_name else from_email
    msg["To"] = to_email
    if reply_to and "@" in reply_to:
        msg["Reply-To"] = reply_to.strip()
    if include_unsubscribe and from_email:
        msg["List-Unsubscribe"] = f"<mailto:{from_email}?subject=unsubscribe>"
        msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    msg["X-Auto-Response-Suppress"] = "OOF, AutoReply"
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    if body_html:
        msg.attach(MIMEText(body_html, "html", "utf-8"))
    return msg


def _send_via_smtp(
    host: str,
    port: int,
    username: str,
    password: str,
    security: str,
    from_name: str,
    from_email: str,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str = "",
    reply_to: str = "",
    include_unsubscribe: bool = True,
) -> dict[str, Any]:
    if not host:
        raise RuntimeError("SMTP host is empty.")
    if not from_email:
        raise RuntimeError("Sender email address (From Email) is empty.")

    msg = _build_mime(
        from_name,
        from_email,
        to_email,
        subject,
        body_text,
        body_html,
        reply_to=reply_to,
        include_unsubscribe=include_unsubscribe,
    )
    sec = (security or "starttls").lower()
    ctx = ssl.create_default_context()

    if sec == "ssl" or port == 465:
        with smtplib.SMTP_SSL(host, int(port), timeout=15, context=ctx) as server:
            if username:
                server.login(username, password)
            server.sendmail(from_email, [to_email], msg.as_string())
    else:
        with smtplib.SMTP(host, int(port), timeout=15) as server:
            server.ehlo()
            if sec == "starttls":
                server.starttls(context=ctx)
                server.ehlo()
            if username:
                server.login(username, password)
            server.sendmail(from_email, [to_email], msg.as_string())

    return {"ok": True, "transport": f"smtp://{host}:{port}", "to": to_email}


def _send_via_mailtransit_api(
    api_url: str,
    api_key: str,
    from_name: str,
    from_email: str,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str = "",
    reply_to: str = "",
) -> dict[str, Any]:
    if not api_key:
        raise RuntimeError("MailTransit API key is not configured.")
    if not from_email:
        raise RuntimeError("Sender email address (From Email) is empty.")
    url = (api_url or "https://mailtransit.cloud/api/v1/relay/send").strip()
    payload: dict[str, Any] = {
        "from": from_email,
        "from_name": from_name or "OpenIX NOC",
        "to": [to_email],
        "subject": subject,
        "text": body_text,
        "html": body_html or f"<pre>{html_lib.escape(body_text)}</pre>",
    }
    if reply_to and "@" in reply_to:
        payload["reply_to"] = reply_to.strip()
    headers = {
        "Authorization": f"Bearer {api_key.strip()}",
        "X-API-Key": api_key.strip(),
        "Content-Type": "application/json",
    }
    with httpx.Client(timeout=15.0) as client:
        resp = client.post(url, json=payload, headers=headers)
        if resp.status_code >= 400:
            raise RuntimeError(f"MailTransit API HTTP {resp.status_code}: {resp.text[:240]}")
        return {"ok": True, "transport": "mailtransit_api", "status_code": resp.status_code, "to": to_email}


def send_mail_with_settings(
    settings: dict[str, Any],
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str = "",
    reply_to: str = "",
    include_unsubscribe: bool = True,
) -> dict[str, Any]:
    """Dispatch real email using the provider configured in OpenIX Settings."""
    provider = (settings.get("mail_provider") or "none").lower()
    from_name = settings.get("mail_from_name") or settings.get("ixp_shortname") or "OpenIX NOC"
    from_email = settings.get("mail_from_email") or settings.get("noc_email") or ""

    if provider == "none" or not provider:
        raise RuntimeError("No active outbound mail provider is selected in Settings > Mail & SMTP.")

    if provider == "mailtransit_api":
        return _send_via_mailtransit_api(
            api_url=settings.get("mailtransit_api_url") or "https://mailtransit.cloud/api/v1/relay/send",
            api_key=settings.get("mailtransit_api_key") or "",
            from_name=from_name,
            from_email=from_email,
            to_email=to_email,
            subject=subject,
            body_text=body_text,
            body_html=body_html,
            reply_to=reply_to,
        )

    if provider == "mailtransit_smtp":
        return _send_via_smtp(
            host=settings.get("smtp_host") or "smtp.mailtransit.cloud",
            port=int(settings.get("smtp_port") or 587),
            username=settings.get("smtp_user") or "",
            password=settings.get("smtp_pass") or "",
            security=settings.get("smtp_security") or "starttls",
            from_name=from_name,
            from_email=from_email,
            to_email=to_email,
            subject=subject,
            body_text=body_text,
            body_html=body_html,
            reply_to=reply_to,
            include_unsubscribe=include_unsubscribe,
        )

    if provider == "google_smtp":
        return _send_via_smtp(
            host="smtp.gmail.com",
            port=int(settings.get("smtp_port") or 587),
            username=settings.get("smtp_user") or from_email,
            password=settings.get("smtp_pass") or "",
            security=settings.get("smtp_security") or "starttls",
            from_name=from_name,
            from_email=from_email or settings.get("smtp_user") or "",
            to_email=to_email,
            subject=subject,
            body_text=body_text,
            body_html=body_html,
            reply_to=reply_to,
            include_unsubscribe=include_unsubscribe,
        )

    if provider == "amazon_ses":
        region = (settings.get("ses_region") or "eu-central-1").strip()
        ses_host = settings.get("smtp_host") or f"email-smtp.{region}.amazonaws.com"
        return _send_via_smtp(
            host=ses_host,
            port=int(settings.get("smtp_port") or 587),
            username=settings.get("smtp_user") or settings.get("ses_smtp_user") or "",
            password=settings.get("smtp_pass") or settings.get("ses_smtp_pass") or "",
            security=settings.get("smtp_security") or "starttls",
            from_name=from_name,
            from_email=from_email,
            to_email=to_email,
            subject=subject,
            body_text=body_text,
            body_html=body_html,
            reply_to=reply_to,
            include_unsubscribe=include_unsubscribe,
        )

    # Default: normal smtp
    return _send_via_smtp(
        host=settings.get("smtp_host") or "",
        port=int(settings.get("smtp_port") or 587),
        username=settings.get("smtp_user") or "",
        password=settings.get("smtp_pass") or "",
        security=settings.get("smtp_security") or "starttls",
        from_name=from_name,
        from_email=from_email,
        to_email=to_email,
        subject=subject,
        body_text=body_text,
        body_html=body_html,
        reply_to=reply_to,
        include_unsubscribe=include_unsubscribe,
    )


def emit_notification(
    conn,
    category: str,
    severity: str,
    title: str,
    message: str,
    meta: dict[str, Any] | None = None,
    skip_email: bool = False,
) -> dict[str, Any]:
    """Store an operational notification and dispatch Email / Webhook according to notification rules."""
    settings = get_settings_dict(conn)
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    meta_str = json.dumps(meta or {}, ensure_ascii=False)

    # Check category toggles
    cat_allowed = True
    if category == "uptime" and settings.get("notify_uptime") is False:
        cat_allowed = False
    if category == "peering" and settings.get("notify_peering") is False:
        cat_allowed = False
    if category == "security" and settings.get("notify_security") is False:
        cat_allowed = False

    email_sent = 0
    webhook_sent = 0

    if not skip_email and cat_allowed and settings.get("notify_email_enabled") and settings.get("mail_provider", "none") != "none":
        recipients_raw = settings.get("notify_emails") or settings.get("noc_email") or ""
        recipients = [e.strip() for e in recipients_raw.split(",") if "@" in e]
        tpl_key = category if category in DEFAULT_MAIL_TEMPLATES else "uptime"
        subj, txt, html = render_email_template(
            settings,
            tpl_key,
            {"title": title, "message": message, "severity": severity.upper(), "timestamp": now_iso},
        )
        inc_unsub = category not in ("security", "reset")
        for rcpt in recipients[:10]:
            try:
                send_mail_with_settings(settings, rcpt, subj, txt, html, include_unsubscribe=inc_unsub)
                email_sent = 1
            except Exception:
                pass

    if cat_allowed and settings.get("notify_webhook_enabled") and settings.get("notify_webhook_url"):
        try:
            with httpx.Client(timeout=8.0) as client:
                resp = client.post(
                    settings["notify_webhook_url"],
                    json={
                        "source": settings.get("ixp_shortname") or "OpenIX",
                        "category": category,
                        "severity": severity,
                        "title": title,
                        "message": message,
                        "text": f"[{severity.upper()}] {title} — {message}",
                        "timestamp": now_iso,
                        "meta": meta or {},
                    },
                )
                if resp.status_code < 400:
                    webhook_sent = 1
        except Exception:
            pass

    cur = conn.execute(
        """INSERT INTO notifications (category, severity, title, message, meta_json, is_read, email_sent, webhook_sent, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)""",
        (category, severity, title, message, meta_str, email_sent, webhook_sent, now_iso),
    )
    conn.commit()
    return {
        "id": cur.lastrowid,
        "category": category,
        "severity": severity,
        "title": title,
        "message": message,
        "email_sent": bool(email_sent),
        "webhook_sent": bool(webhook_sent),
        "created_at": now_iso,
    }
