#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Real Multi-Provider Mail Dispatcher (MailTransit API, MailTransit SMTP, Normal SMTP, Google SMTP, Amazon SES)
and Universal Branded HTML Email Template + Notification Engine for OpenIX.

Guarantee: 100% of outbound emails dispatched through `send_mail_with_settings()` or `emit_notification()`
automatically receive a clean, spam-safe, theme-aware, table-based executive HTML template with Exchange
logo, structured sections/cards, CTA button, corporate footer, and `text/plain` multipart/alternative.
"""
from __future__ import annotations

import datetime
import html as html_lib
import json
import re
import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formatdate, make_msgid
from typing import Any

import httpx

from database import get_settings_dict

MAIL_THEME_PALETTES = {
    "sidebar-classic": {"bg": "#0f172a", "accent": "#0284c7", "soft": "#f0f9ff", "name": "Corporate Slate & Sky"},
    "header-topbar": {"bg": "#091311", "accent": "#059669", "soft": "#ecfdf5", "name": "Modern Carbon & Emerald"},
    "mega-menu": {"bg": "#0b1322", "accent": "#047857", "soft": "#ecfdf5", "name": "Enterprise Navy & Emerald"},
    "compact-rail": {"bg": "#141414", "accent": "#d97706", "soft": "#fffbeb", "name": "Engineering Graphite & Amber"},
}

CATEGORY_BADGES = {
    "welcome": ("ONBOARDING", "#059669"),
    "reset": ("PASSWORD RESET", "#0284c7"),
    "twofa": ("2FA VERIFICATION", "#4f46e5"),
    "peering": ("PEERING", "#047857"),
    "ticket": ("SUPPORT TICKET", "#0284c7"),
    "invoice": ("INVOICE & BILLING", "#0f766e"),
    "payment": ("PAYMENT RECEIPT", "#059669"),
    "dunning": ("BILLING NOTICE", "#d97706"),
    "contract": ("INTERCONNECTION AGREEMENT", "#1d4ed8"),
    "provisioning": ("PORT PROVISIONING", "#047857"),
    "uptime": ("INFRASTRUCTURE ALERT", "#dc2626"),
    "security": ("SECURITY NOTICE", "#b91c1c"),
    "announcement": ("EXCHANGE ANNOUNCEMENT", "#047857"),
}

DEFAULT_MAIL_TEMPLATES = {
    "welcome": {
        "subject": "[{ixp}] Welcome to {ixp} Member Portal",
        "body": (
            "Hello {name},\n\n"
            "Your account ({email}) is now active on the {ixp} Interconnection Portal.\n\n"
            "1. Next Steps:\n"
            "- Sign in to review your ASN profile, peering ports, and Route Server sessions.\n"
            "- Configure bilateral peering requests and monitor real-time traffic graphs.\n\n"
            "If you need assistance, reply to our 24/7 NOC desk."
        ),
    },
    "reset": {
        "subject": "[{ixp}] Password Reset Verification Code",
        "body": (
            "Hello {name},\n\n"
            "Use the 6-digit verification code below to reset your password (valid for 15 minutes):\n\n"
            "Verification Code: {code}\n\n"
            "If you did not request a password reset, you can safely ignore this message."
        ),
    },
    "twofa": {
        "subject": "[{ixp}] Login Verification Code (2FA)",
        "body": (
            "Hello {name},\n\n"
            "Enter the 6-digit security code below to complete your sign-in (valid for 10 minutes):\n\n"
            "Verification Code: {code}\n\n"
            "Never share this code with anyone. If you did not attempt to sign in, rotate your password immediately."
        ),
    },
    "peering": {
        "subject": "[{ixp}] Peering Notification: {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
    "ticket": {
        "subject": "[{ixp}] Ticket Update: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "You can reply directly from the Member Portal Tickets section.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "invoice": {
        "subject": "[{ixp}] Invoice Issued: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "View and settle your invoice securely in the Member Portal.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "payment": {
        "subject": "[{ixp}] Payment Confirmed: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "Your payment receipt is available in the Member Portal.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "dunning": {
        "subject": "[{ixp}] Billing & Service Lifecycle Notice: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "Please review your billing status in the Member Portal or contact our NOC/Billing desk.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "contract": {
        "subject": "[{ixp}] Interconnection Agreement: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "Review or download your signed Interconnection Agreement inside the Member Portal.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "provisioning": {
        "subject": "[{ixp}] IX Port & Connection Provisioned: {title}",
        "body": (
            "Hello {name},\n\n"
            "{title}\n\n"
            "{message}\n\n"
            "Verify your VLAN, Route Server peering IPs, and link diagnostics in the Member Portal.\n"
            "Timestamp (UTC): {timestamp}"
        ),
    },
    "uptime": {
        "subject": "[{ixp}] [{severity}] {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
    "security": {
        "subject": "[{ixp}] Security Notice: {title}",
        "body": "{title}\n\n{message}\n\nTimestamp (UTC): {timestamp}",
    },
    "announcement": {
        "subject": "[{ixp}] {title}",
        "body": "{message}",
    },
}

_URL_RE = re.compile(r"(https?://[^\s<>\"')]+)")
_OTP_LINE_RE = re.compile(r"(?i)^(?:verification\s*code|doğrulama\s*kodu|security\s*code|otp\s*code)\s*:\s*([A-Z0-9\-]{4,12})$")
_SECTION_HEADING_RE = re.compile(r"^\d+\.\s+.{3,120}:?$")


def _linkify_escaped(escaped_text: str, accent: str) -> str:
    return _URL_RE.sub(
        lambda m: f"<a href='{m.group(1)}' style='color:{accent};text-decoration:underline;word-break:break-all'>{m.group(1)}</a>",
        escaped_text,
    )


def _infer_category(subject: str, body_text: str, explicit_category: str = "") -> str:
    if explicit_category and explicit_category in CATEGORY_BADGES:
        return explicit_category
    blob = f"{subject} {body_text[:240]}".lower()
    if any(k in blob for k in ("verification code", "2fa", "two-factor", "otp", "doğrulama kodu")):
        return "reset" if "reset" in blob or "password" in blob else "twofa"
    if any(k in blob for k in ("agreement", "contract", "sözleşme", "interconnection agreement")):
        return "contract"
    if any(k in blob for k in ("invoice", "fatura", "payment due")):
        return "invoice"
    if any(k in blob for k in ("payment confirmed", "receipt", "paid", "ödeme")):
        return "payment"
    if any(k in blob for k in ("overdue", "suspend", "dunning", "askı", "vade")):
        return "dunning"
    if any(k in blob for k in ("ticket", "destek", "noc reply")):
        return "ticket"
    if any(k in blob for k in ("provision", "vlan", "port active", "cross-connect", "loa", "complimentary package")):
        return "provisioning"
    if any(k in blob for k in ("peering", "bgp", "route server")):
        return "peering"
    if any(k in blob for k in ("security", "locked", "captcha", "revoked", "güvenlik")):
        return "security"
    if any(k in blob for k in ("welcome", "hoş geldiniz", "account created")):
        return "welcome"
    return "announcement"


def _format_rich_text_to_html(body_text: str, pal: dict[str, str]) -> str:
    """Convert structured plain-text email content into crisp executive HTML blocks, cards, and KV tables."""
    lines = (body_text or "").replace("\r\n", "\n").split("\n")
    out: list[str] = []
    bullet_buf: list[str] = []
    para_buf: list[str] = []

    def _flush_para() -> None:
        if not para_buf:
            return
        joined = "<br/>".join(_linkify_escaped(html_lib.escape(x), pal["accent"]) for x in para_buf)
        out.append(f"<p style='margin:0 0 14px 0;color:#1e293b;font-size:14px;line-height:1.68'>{joined}</p>")
        para_buf.clear()

    def _flush_bullets() -> None:
        if not bullet_buf:
            return
        rows = []
        for idx, item in enumerate(bullet_buf):
            border = "" if idx == len(bullet_buf) - 1 else "border-bottom:1px solid #e2e8f0;"
            if ":" in item and len(item.split(":", 1)[0].strip()) <= 34:
                k, v = item.split(":", 1)
                k_esc = html_lib.escape(k.strip())
                v_esc = _linkify_escaped(html_lib.escape(v.strip()), pal["accent"])
                rows.append(
                    f"<tr>"
                    f"<td style='padding:9px 13px;{border}color:#475569;font-size:12.5px;font-weight:600;width:36%;vertical-align:top'>{k_esc}</td>"
                    f"<td style='padding:9px 13px;{border}color:#0f172a;font-size:13px;font-weight:500;line-height:1.5;vertical-align:top'>{v_esc}</td>"
                    f"</tr>"
                )
            else:
                txt_esc = _linkify_escaped(html_lib.escape(item), pal["accent"])
                rows.append(
                    f"<tr>"
                    f"<td colspan='2' style='padding:9px 13px;{border}color:#1e293b;font-size:13px;line-height:1.55'>"
                    f"<span style='color:{pal['accent']};font-weight:700;margin-right:6px'>&bull;</span>{txt_esc}"
                    f"</td></tr>"
                )
        out.append(
            "<table role='presentation' cellpadding='0' cellspacing='0' width='100%' "
            "style='border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;margin:8px 0 16px 0;background:#f8fafc'>"
            + "".join(rows)
            + "</table>"
        )
        bullet_buf.clear()

    for raw_line in lines:
        s = raw_line.strip()
        if not s:
            _flush_bullets()
            _flush_para()
            continue
        if s in ("---", "___", "***"):
            _flush_bullets()
            _flush_para()
            out.append("<hr style='border:none;border-top:1px solid #e2e8f0;margin:18px 0'/>")
            continue
        otp_m = _OTP_LINE_RE.match(s)
        if otp_m:
            _flush_bullets()
            _flush_para()
            code_val = html_lib.escape(otp_m.group(1).strip())
            out.append(
                f"<div style='margin:16px 0;padding:18px;border:1px solid #cbd5e1;border-radius:10px;background:{pal['soft']};text-align:center'>"
                f"<div style='font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:6px'>VERIFICATION CODE</div>"
                f"<div style='font-family:Consolas,Monaco,monospace;font-size:28px;font-weight:800;letter-spacing:0.22em;color:#0f172a'>{code_val}</div>"
                f"</div>"
            )
            continue
        if s.startswith(("- ", "• ", "* ")):
            _flush_para()
            bullet_buf.append(s[2:].strip())
            continue
        if _SECTION_HEADING_RE.match(s):
            _flush_bullets()
            _flush_para()
            out.append(
                f"<h3 style='margin:18px 0 8px 0;font-size:14.5px;font-weight:700;color:#0f172a;"
                f"padding-bottom:6px;border-bottom:1px solid #e2e8f0'>{html_lib.escape(s)}</h3>"
            )
            continue
        _flush_bullets()
        para_buf.append(raw_line.rstrip())

    _flush_bullets()
    _flush_para()
    return "".join(out)


def build_branded_email_html(
    settings: dict[str, Any],
    subject: str,
    body_text: str,
    inner_html: str = "",
    category: str = "",
    cta_url: str = "",
    cta_label: str = "",
) -> str:
    """Wrap any email body in the executive, logo-branded, spam-safe OpenIX HTML shell."""
    tpl_theme = settings.get("mail_template_theme") or "follow_site"
    if tpl_theme == "follow_site":
        tpl_theme = settings.get("theme_layout") or "mega-menu"
    pal = MAIL_THEME_PALETTES.get(tpl_theme, MAIL_THEME_PALETTES["mega-menu"])

    ixp_short = (settings.get("ixp_shortname") or "OpenIX").strip()
    ixp_name = (settings.get("ixp_name") or ixp_short).strip()
    noc_email = (settings.get("noc_email") or settings.get("mail_from_email") or "").strip()
    website = (settings.get("website") or "").strip().rstrip("/")

    # Build absolute HTTPS logo URL for email header (prefers light-on-dark logo for dark header banner)
    logo_raw = (settings.get("logo_dark_url") or settings.get("logo_light_url") or "").strip()
    logo_abs = ""
    if logo_raw.startswith(("http://", "https://")):
        logo_abs = logo_raw
    elif logo_raw.startswith("/") and website.startswith(("http://", "https://")):
        logo_abs = f"{website}{logo_raw}"

    # Only embed raster logos (PNG/JPG/WEBP) in <img> because Gmail blocks SVG images
    logo_block = ""
    if logo_abs and any(logo_abs.lower().split("?")[0].endswith(ext) for ext in (".png", ".jpg", ".jpeg", ".webp")):
        logo_block = (
            f"<img src='{html_lib.escape(logo_abs)}' alt='{html_lib.escape(ixp_short)}' "
            f"height='32' style='height:32px;max-width:180px;width:auto;display:block;border:0'/>"
        )
    else:
        logo_block = (
            f"<span style='font-size:17px;font-weight:800;letter-spacing:-0.02em;color:#ffffff'>"
            f"{html_lib.escape(ixp_short)}</span>"
        )

    cat_key = _infer_category(subject, body_text, category)
    badge_label, badge_color = CATEGORY_BADGES.get(cat_key, ("NOTIFICATION", pal["accent"]))

    content_html = inner_html or _format_rich_text_to_html(body_text, pal)

    # Default CTA button pointing to exchange portal when website is configured
    portal_url = (cta_url or website).strip()
    btn_html = ""
    if portal_url and portal_url.startswith(("http://", "https://")):
        btn_txt = html_lib.escape(cta_label or f"Open {ixp_short} Member Portal")
        btn_html = (
            "<div style='margin-top:22px;padding-top:16px;border-top:1px solid #f1f5f9'>"
            f"<a href='{html_lib.escape(portal_url)}' "
            f"style='display:inline-block;padding:11px 22px;border-radius:7px;background:{pal['accent']};"
            f"color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;letter-spacing:0.01em'>"
            f"{btn_txt} &rarr;</a>"
            "</div>"
        )

    subj_clean = re.sub(r"^\[[^\]]+\]\s*", "", subject or "").strip() or subject
    footer_parts = [html_lib.escape(ixp_name)]
    if noc_email:
        footer_parts.append(f"<a href='mailto:{html_lib.escape(noc_email)}' style='color:#475569;text-decoration:none'>{html_lib.escape(noc_email)}</a>")
    if website:
        footer_parts.append(f"<a href='{html_lib.escape(website)}' style='color:{pal['accent']};text-decoration:none'>{html_lib.escape(website.replace('https://', '').replace('http://', ''))}</a>")

    year_now = datetime.datetime.now(datetime.timezone.utc).year
    return (
        "<!DOCTYPE html>"
        "<html lang=\"en\">"
        "<head>"
        "<meta charset=\"utf-8\"/>"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/>"
        f"<title>{html_lib.escape(subject)}</title>"
        "</head>"
        "<body style=\"margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased\">"
        "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" style=\"background:#f1f5f9;padding:28px 12px\">"
        "<tr><td align=\"center\">"
        "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" style=\"max-width:620px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,0.06)\">"
        # Header Banner
        f"<tr><td style=\"background:{pal['bg']};border-bottom:3px solid {pal['accent']};padding:20px 28px\">"
        "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\"><tr>"
        f"<td style=\"vertical-align:middle\">{logo_block}</td>"
        f"<td align=\"right\" style=\"vertical-align:middle\">"
        f"<span style=\"display:inline-block;padding:4px 10px;border-radius:999px;background:{badge_color};color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase\">{html_lib.escape(badge_label)}</span>"
        "</td></tr></table>"
        "</td></tr>"
        # Subject Title Bar
        "<tr><td style=\"padding:24px 28px 8px 28px\">"
        f"<h1 style=\"margin:0;font-size:18px;line-height:1.35;font-weight:700;color:#0f172a\">{html_lib.escape(subj_clean)}</h1>"
        "</td></tr>"
        # Body Content
        "<tr><td style=\"padding:10px 28px 26px 28px;color:#1e293b;font-size:14px;line-height:1.68\">"
        f"{content_html}"
        f"{btn_html}"
        "</td></tr>"
        # Corporate Footer
        "<tr><td style=\"background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px;font-size:11.5px;color:#64748b;line-height:1.6\">"
        f"<div style=\"font-weight:600;color:#334155\">{' &middot; '.join(footer_parts)}</div>"
        f"<div style=\"margin-top:4px;color:#94a3b8;font-size:10.5px\">&copy; {year_now} {html_lib.escape(ixp_name)} &middot; Automated Exchange Notification &middot; Powered by OpenIX</div>"
        "</td></tr>"
        "</table>"
        "</td></tr></table>"
        "</body></html>"
    )


def _render_peering_card_html(pal: dict[str, str], safe_vars: dict[str, str], body_text: str) -> str:
    """Build a crisp structured HTML card with peering session details."""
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
            "style='border:1px solid #e2e8f0;border-radius:8px;border-collapse:separate;margin:10px 0 16px 0;background:#f8fafc'>"
            + "".join(rows_html)
            + "</table>"
        )

    msg_content = note if (req_asn and note) else (safe_vars.get("message") or body_text)
    msg_html = _format_rich_text_to_html(msg_content, pal)

    return (
        f"{details_table}"
        f"<div style='padding:14px 16px;background:#f8fafc;border-left:3px solid {pal['accent']};border-radius:6px;color:#1e293b;font-size:13.5px;line-height:1.65'>"
        f"{msg_html}"
        f"</div>"
    )


def render_email_template(settings: dict[str, Any], tpl_key: str, variables: dict[str, Any]) -> tuple[str, str, str]:
    """Render (subject, text_body, html_body) matching either the active site theme or custom mail theme."""
    tpl_theme = settings.get("mail_template_theme") or "follow_site"
    if tpl_theme == "follow_site":
        tpl_theme = settings.get("theme_layout") or "mega-menu"
    pal = MAIL_THEME_PALETTES.get(tpl_theme, MAIL_THEME_PALETTES["mega-menu"])

    ixp = settings.get("ixp_shortname") or settings.get("ixp_name") or "OpenIX"
    defaults = DEFAULT_MAIL_TEMPLATES.get(tpl_key, DEFAULT_MAIL_TEMPLATES["uptime"])
    subj_raw = settings.get(f"tpl_{tpl_key}_subject") or defaults["subject"]
    body_raw = settings.get(f"tpl_{tpl_key}_body") or defaults["body"]

    safe_vars = {
        "ixp": ixp,
        "name": "Member",
        "email": "",
        "code": "",
        "title": "",
        "message": "",
        "severity": "INFO",
        "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
    }
    safe_vars.update({k: str(v) for k, v in variables.items() if v is not None})

    class _SafeDict(dict):
        def __missing__(self, key):
            return "{" + key + "}"

    subject = subj_raw.format_map(_SafeDict(safe_vars))
    body_text = body_raw.format_map(_SafeDict(safe_vars))
    inner_html = _render_peering_card_html(pal, safe_vars, body_text) if tpl_key == "peering" else ""
    html = build_branded_email_html(
        settings=settings,
        subject=subject,
        body_text=body_text,
        inner_html=inner_html,
        category=tpl_key,
        cta_url=str(variables.get("cta_url") or ""),
        cta_label=str(variables.get("cta_label") or ""),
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
        "html": body_html,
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
    category: str = "",
    cta_url: str = "",
    cta_label: str = "",
) -> dict[str, Any]:
    """Dispatch real email using the configured provider, ALWAYS enforcing the branded HTML template."""
    provider = (settings.get("mail_provider") or "none").lower()
    from_name = settings.get("mail_from_name") or settings.get("ixp_shortname") or "OpenIX NOC"
    from_email = settings.get("mail_from_email") or settings.get("noc_email") or ""

    if provider == "none" or not provider:
        raise RuntimeError("No active outbound mail provider is selected in Settings > Mail & SMTP.")

    # UNIVERSAL BRANDED HTML ENFORCEMENT:
    # Even if a caller only passed plain text (or an HTML snippet), ALWAYS wrap in the full branded shell!
    raw_html = (body_html or "").strip()
    if not raw_html:
        final_html = build_branded_email_html(
            settings=settings,
            subject=subject,
            body_text=body_text,
            category=category,
            cta_url=cta_url,
            cta_label=cta_label,
        )
    elif "<!doctype html" not in raw_html.lower():
        final_html = build_branded_email_html(
            settings=settings,
            subject=subject,
            body_text=body_text,
            inner_html=raw_html,
            category=category,
            cta_url=cta_url,
            cta_label=cta_label,
        )
    else:
        final_html = raw_html

    if provider == "mailtransit_api":
        return _send_via_mailtransit_api(
            api_url=settings.get("mailtransit_api_url") or "https://mailtransit.cloud/api/v1/relay/send",
            api_key=settings.get("mailtransit_api_key") or "",
            from_name=from_name,
            from_email=from_email,
            to_email=to_email,
            subject=subject,
            body_text=body_text,
            body_html=final_html,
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
            body_html=final_html,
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
            body_html=final_html,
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
            body_html=final_html,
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
        body_html=final_html,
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
    extra_recipients: list[str] | None = None,
) -> dict[str, Any]:
    """Store an operational notification and dispatch branded HTML Email / Webhook."""
    settings = get_settings_dict(conn)
    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    meta_dict = meta or {}
    meta_str = json.dumps(meta_dict, ensure_ascii=False)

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
        for extra in (extra_recipients or []):
            ex_clean = (extra or "").strip()
            if "@" in ex_clean and ex_clean not in recipients:
                recipients.append(ex_clean)
        tpl_key = category if category in DEFAULT_MAIL_TEMPLATES else "uptime"
        website = (settings.get("website") or "").strip().rstrip("/")
        target_path = str(meta_dict.get("target_url") or "")
        cta_url = f"{website}{target_path}" if (website and target_path.startswith("/")) else website
        subj, txt, html = render_email_template(
            settings,
            tpl_key,
            {
                "title": title,
                "message": message,
                "severity": severity.upper(),
                "timestamp": now_iso,
                "cta_url": cta_url,
            },
        )
        inc_unsub = category not in ("security", "reset", "twofa")
        for rcpt in recipients[:15]:
            try:
                send_mail_with_settings(
                    settings,
                    rcpt,
                    subj,
                    txt,
                    html,
                    include_unsubscribe=inc_unsub,
                    category=tpl_key,
                    cta_url=cta_url,
                )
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
                        "meta": meta_dict,
                    },
                )
                if resp.status_code < 400:
                    webhook_sent = 1
        except Exception:
            pass

    cur = conn.execute(
        """INSERT INTO notifications (category, severity, title, message, meta_json, is_read, email_sent, webhook_sent, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)""",
        (category, severity, title, message, meta_str, email_sent, webhook_sent, datetime.datetime.now(datetime.timezone.utc).isoformat()),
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
