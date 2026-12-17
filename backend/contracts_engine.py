#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Global Interconnection Agreement & PDF Engine.

Generates multi-page legal Interconnection Agreements (modeled on global Euro-IX / STIX
standards with 13 clauses + Annex A: Parties, Designated Contacts, Connection Parameters,
Dual Signatures) with automatic variable substitution, optional Exchange & Member logos,
and a complete Member Sign/Upload -> Admin Review/Approve/Activate workflow.
"""
from __future__ import annotations

import datetime
import io
import json
import re
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from database import DATA_DIR, get_conn, get_settings_dict, record_audit, set_setting
from digital_signature_engine import (
    _client_ip,
    _insert_signature_record,
    _make_signature_uid,
    _utc_now_iso,
    attach_digital_signature_routes,
    build_annex_b_flowables,
    ensure_digital_signature_schema,
    has_operator_p12,
    seal_pdf_with_operator_if_configured,
    verify_pdf_signatures,
)
from notifier import emit_notification

CONTRACT_VARIABLES = [
    {"key": "{ixp_name}", "label": "Exchange Name"},
    {"key": "{ixp_shortname}", "label": "Exchange Short Name"},
    {"key": "{ixp_legal_name}", "label": "Exchange Legal Entity"},
    {"key": "{ixp_tax_id}", "label": "Exchange Tax / Reg ID"},
    {"key": "{ixp_address}", "label": "Exchange Registered Address"},
    {"key": "{ixp_noc_email}", "label": "Exchange NOC Email"},
    {"key": "{ixp_abuse_email}", "label": "Exchange Abuse Email"},
    {"key": "{ixp_website}", "label": "Exchange Portal URL"},
    {"key": "{ixp_signatory_name}", "label": "Exchange Signatory Name"},
    {"key": "{ixp_signatory_title}", "label": "Exchange Signatory Title"},
    {"key": "{ixp_jurisdiction}", "label": "Governing Law / Jurisdiction"},
    {"key": "{member_legal_name}", "label": "Participant Legal Name"},
    {"key": "{member_tax_id}", "label": "Participant Tax / Reg ID"},
    {"key": "{member_address}", "label": "Participant Registered Address"},
    {"key": "{member_asn}", "label": "Participant ASN (ASxxxxx)"},
    {"key": "{member_as_set}", "label": "Participant IRR AS-SET"},
    {"key": "{member_noc_email}", "label": "Participant NOC Email"},
    {"key": "{member_noc_phone}", "label": "Participant 24/7 NOC Phone"},
    {"key": "{member_signatory_name}", "label": "Participant Authorized Signatory"},
    {"key": "{member_signatory_title}", "label": "Participant Signatory Title"},
    {"key": "{member_port_speed}", "label": "Allocated Port Speed"},
    {"key": "{member_vlan}", "label": "Peering LAN VLAN"},
    {"key": "{member_ipv4}", "label": "Assigned Peering IPv4"},
    {"key": "{member_ipv6}", "label": "Assigned Peering IPv6"},
    {"key": "{member_mac}", "label": "Authorized MAC Address"},
    {"key": "{date}", "label": "Agreement Date (UTC)"},
]

DEFAULT_AGREEMENT_BODY = """1. Purpose and Parties
{ixp_legal_name} (Tax/Reg ID: {ixp_tax_id}), operator of the {ixp_name} Internet Exchange Point ("{ixp_shortname}"), registered at {ixp_address}, and {member_legal_name} (Tax/Reg ID: {member_tax_id}, "{member_asn}"), registered at {member_address} (the "Participant"), agree to the operating and participation terms governing Layer-2 interconnection and IP traffic exchange. Annex A forms an integral part of this Agreement.
{ixp_shortname} facilitates neutral, non-discriminatory Layer-2 Ethernet traffic exchange and IPv4/IPv6 BGP route exchange between Autonomous Systems. The exchange service does not constitute IP transit and does not guarantee reachability to the global Internet.

2. Admission and Responsibilities
The Participant holds a legitimately delegated public Autonomous System Number ({member_asn}) and is authorized to announce its own and its customers' prefixes. The Participant shall keep its contact details, ASN, IRR AS-SET ({member_as_set}), peering policy, and technical records accurate in the {ixp_shortname} Portal and PeeringDB, and maintain a 24/7 incident response contact ({member_noc_email} / {member_noc_phone}).
Port activation is subject to {ixp_shortname} acceptance, available switch capacity, and technical compliance testing. The Participant remains responsible for its own router, optics, and transport circuits up to the agreed demarcation point.

3. Interconnection Models
{ixp_shortname} provides direct cross-connect access, authorized transport carrier access, or pre-approved remote peering. Every connection shall comply with {ixp_shortname} Layer-2 isolation rules. The shared Peering LAN shall not be extended to unauthorized third-party networks without prior written authorization.

4. Peering and Route Server Policy
Unless otherwise agreed, the Participant may establish BGP sessions with redundant {ixp_shortname} Route Servers (RFC 7947 / RFC 7948) and bilateral sessions with willing peers. Route Servers distribute BGP reachability information only and do not forward data-plane traffic. No Participant shall be forced to carry third-party transit traffic without express bilateral agreement.

5. BGP Routing and Security Requirements (RPKI & IRR)
Routes shall be exchanged over BGP-4 (RFC 4271) using {member_asn} and the peering addresses assigned in Annex A ({member_ipv4} / {member_ipv6}). Maximum prefix specificity on Route Servers is /24 for IPv4 and /48 for IPv6 unless expressly approved.
The Participant shall enforce strict inbound and outbound BGP filters: drop bogons, default routes, unauthorized prefixes, route leaks, and RPKI Invalid origins. The Participant shall maintain up-to-date IRR route/route6 objects and valid RPKI ROAs. {ixp_shortname} enforces strict RPKI ROA invalid-drop on all Route Servers.

6. Ethernet Layer-2 Infrastructure Requirements
6.1. Connections shall use Ethernet II framing with a standard 1500-byte IP MTU (or agreed jumbo MTU) and only the MAC address(es) authorized in Annex A ({member_mac}).
6.2. Only IPv4/IPv6 unicast traffic, ARP, and ICMPv6 Neighbor Discovery are permitted on the shared Peering LAN. Proxy ARP, IPv6 Router Advertisements (RA), DHCP/DHCPv6 servers, STP, CDP, LLDP, MNDP, VTP, and broadcast/multicast floods are strictly prohibited.
6.3. Frame forwarding for unauthorized third parties, Layer-2 loops, IP/MAC spoofing, or pointing a default route toward {ixp_shortname} or another participant without bilateral consent are prohibited.

7. Capacity and Operational Quality
The Participant shall maintain sufficient port capacity ({member_port_speed}) to prevent congestion. When sustained utilization reaches 80% of nominal capacity, the Participant shall coordinate an upgrade with {ixp_shortname} NOC ({ixp_noc_email}). If saturation exceeds 95% or causes packet loss/flapping affecting the shared fabric, NOC may proportionally rate-limit or isolate the port until remediated.

8. Security, Acceptable Use and BCP 38/84
The Participant shall use the infrastructure solely for lawful purposes and implement source address validation per BCP 38 and BCP 84 (RFC 2827 / RFC 3704). Unauthorized scanning, traffic interception, packet forgery, flooding, or denial-of-service attacks are strictly forbidden. Incidents must be reported immediately to {ixp_noc_email} and {ixp_abuse_email}.

9. Operations, Maintenance and Cooperation
{ixp_shortname} operates and monitors the shared switching fabric and will provide reasonable advance notice for planned maintenance during low-traffic windows. In urgent security or stability emergencies, {ixp_shortname} may act immediately and notify Participants promptly. Both parties shall cooperate in good faith to diagnose and resolve operational incidents.

10. Confidentiality and Data Protection (GDPR)
Both parties shall protect non-public technical configurations, credentials, incident logs, and personal contact records. Disclosure is permitted only with consent, to authorized personnel under confidentiality obligations, or where required by applicable law. {ixp_shortname} processes registration, routing, and telemetry data solely for exchange administration, MANRS/Euro-IX operational transparency, and legal compliance.

11. Financial Terms and Liability
Applicable port fees, cross-connect charges, and billing terms shall be governed by the accepted service order or published fee schedule. Each party bears the cost of its own equipment and circuits. Unless a separate written SLA is executed, exchange services are provided on a commercially reasonable best-effort basis; neither party shall be liable for indirect or consequential damages, or force majeure events.

12. Suspension, Term and Termination
{ixp_shortname} may withdraw routes or suspend a port immediately in case of severe security risk, unlawful activity, or fabric-impacting anomalies, providing prompt notice. For non-urgent breaches, written notice and a reasonable cure period shall be granted. This Agreement takes effect upon signature on {date} and continues indefinitely until terminated by either party with thirty (30) days' written notice.

13. Rule Changes and Governing Law
{ixp_shortname} may amend technical operating rules with at least thirty (30) days' advance publication on {ixp_website} (or immediately for urgent security mitigations). This Agreement shall be governed by the laws of {ixp_jurisdiction}. Disputes shall first be addressed through good-faith executive negotiation before submission to competent courts in {ixp_jurisdiction}."""


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def ensure_contracts_schema() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS contract_submissions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                asn INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                signed_pdf_filename TEXT NOT NULL DEFAULT '',
                member_snapshot_json TEXT NOT NULL DEFAULT '{}',
                ixp_snapshot_json TEXT NOT NULL DEFAULT '{}',
                reviewer_email TEXT DEFAULT '',
                reviewer_note TEXT DEFAULT '',
                approved_at TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );
            """
        )
        # Ensure member legal columns exist on users
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
        for col, spec in (
            ("company_logo_dark_url", "TEXT DEFAULT ''"),
            ("legal_tax_id", "TEXT DEFAULT ''"),
            ("legal_address", "TEXT DEFAULT ''"),
            ("legal_signatory_name", "TEXT DEFAULT ''"),
            ("legal_signatory_title", "TEXT DEFAULT ''"),
            ("as_set", "TEXT DEFAULT ''"),
            ("email_2fa_enabled", "INTEGER DEFAULT 0"),
        ):
            if col not in cols:
                conn.execute(f"ALTER TABLE users ADD COLUMN {col} {spec}")

        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        defaults = {
            "contract_required": False,
            "contract_pdf_style": "theme",  # theme | classic
            "contract_title": "INTERCONNECTION AGREEMENT",
            "contract_subtitle": "Operating and Participation Rules",
            "contract_body": DEFAULT_AGREEMENT_BODY,
            "ixp_legal_name": "",
            "ixp_tax_id": "",
            "ixp_registered_address": "",
            "ixp_signatory_name": "",
            "ixp_signatory_title": "Exchange Director",
            "ixp_jurisdiction": "European Union / Local Jurisdiction",
        }
        for k, v in defaults.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()
    ensure_digital_signature_schema()


def _build_contract_vars(s: dict[str, Any], user_row: dict[str, Any], member_row: Optional[dict[str, Any]], asn: int) -> dict[str, str]:
    ixp_name = (s.get("ixp_name") or "OpenIX Internet Exchange").strip()
    ixp_short = (s.get("ixp_shortname") or "OpenIX").strip()
    speed_mbps = int((member_row or {}).get("port_speed_mbps") or 10000)
    speed_label = f"{speed_mbps // 1000} Gbps" if speed_mbps >= 1000 else f"{speed_mbps} Mbps"
    return {
        "ixp_name": ixp_name,
        "ixp_shortname": ixp_short,
        "ixp_legal_name": (s.get("ixp_legal_name") or ixp_name).strip(),
        "ixp_tax_id": (s.get("ixp_tax_id") or "PENDING-REG-ID").strip(),
        "ixp_address": (s.get("ixp_registered_address") or ", ".join(x for x in [s.get("city"), s.get("country")] if x) or "Registered Office Address").strip(),
        "ixp_noc_email": (s.get("noc_email") or "noc@yourmail.com").strip(),
        "ixp_abuse_email": (s.get("abuse_email") or "abuse@yourmail.com").strip(),
        "ixp_website": (s.get("website") or "https://openix.example").strip(),
        "ixp_signatory_name": (s.get("ixp_signatory_name") or "Authorized Representative").strip(),
        "ixp_signatory_title": (s.get("ixp_signatory_title") or "Exchange Director").strip(),
        "ixp_jurisdiction": (s.get("ixp_jurisdiction") or "Applicable Local & EU Law").strip(),
        "member_legal_name": (user_row.get("company_name") or (member_row or {}).get("name") or user_row.get("full_name") or f"AS{asn} Operator").strip(),
        "member_tax_id": (user_row.get("legal_tax_id") or "N/A").strip(),
        "member_address": (user_row.get("legal_address") or user_row.get("profile_location") or "Participant Address").strip(),
        "member_asn": f"AS{asn}",
        "member_as_set": (user_row.get("as_set") or (member_row or {}).get("irr_as_set") or f"AS{asn}").strip(),
        "member_noc_email": (user_row.get("email") or "").strip(),
        "member_noc_phone": (user_row.get("noc_phone") or "On File").strip(),
        "member_signatory_name": (user_row.get("legal_signatory_name") or user_row.get("full_name") or "").strip(),
        "member_signatory_title": (user_row.get("legal_signatory_title") or "Authorized Signatory").strip(),
        "member_port_speed": speed_label,
        "member_vlan": f"VLAN {s.get('vlan_id') or 100}",
        "member_ipv4": ((member_row or {}).get("ipv4") or "Assigned upon activation").strip(),
        "member_ipv6": ((member_row or {}).get("ipv6") or "Assigned upon activation").strip(),
        "member_mac": ((member_row or {}).get("mac_address") or "Confirmed prior to turn-up").strip(),
        "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
    }


def _safe_substitute(template: str, variables: dict[str, str]) -> str:
    out = template
    for k, v in variables.items():
        out = out.replace("{" + k + "}", str(v))
    return out


def _resolve_logo_file(url: str) -> Optional[Path]:
    if not url:
        return None
    clean = url.split("?", 1)[0]
    if "/api/v1/branding/" in clean:
        fname = clean.rsplit("/", 1)[-1]
        p = DATA_DIR / "logos" / fname
        if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg"):
            return p
    return None


def _operator_signature_path() -> Path:
    return DATA_DIR / "operator_signature.png"


def _member_signature_path(user_id: int) -> Path:
    return DATA_DIR / "contracts" / "member_signatures" / f"u{int(user_id)}.png"


def _validate_and_save_png_signature(content: bytes, target_path: Path) -> None:
    if not content or len(content) > 2 * 1024 * 1024:
        raise HTTPException(400, "Signature PNG must be between 1 byte and 2 MB.")
    if not content.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(400, "Uploaded file must be a valid PNG image (transparent PNG recommended).")
    try:
        from PIL import Image as PILImage

        with PILImage.open(io.BytesIO(content)) as pil_im:
            pil_im.verify()
    except ImportError:
        pass
    except Exception:
        raise HTTPException(400, "Invalid or corrupted PNG image file.")
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_suffix(".png.tmp")
    tmp_path.write_bytes(content)
    tmp_path.replace(target_path)


def _file_mtime_utc(path: Path) -> str:
    if not path.is_file():
        return ""
    try:
        return datetime.datetime.fromtimestamp(path.stat().st_mtime, tz=datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    except Exception:
        return ""


def _load_signature_flowable(sig_path: Optional[Path], max_w_mm: float = 42.0, max_h_mm: float = 17.0) -> tuple[Optional[Any], float]:
    """Load an optional self-uploaded transparent PNG signature preserving natural aspect ratio."""
    if not sig_path or not sig_path.is_file():
        return None, 0.0
    try:
        from reportlab.lib.units import mm
        from reportlab.platypus import Image as RLImage

        img = RLImage(str(sig_path), width=max_w_mm * mm, height=max_h_mm * mm, kind="proportional")
        img.hAlign = "LEFT"
        drawn_h = float(getattr(img, "drawHeight", 0.0) or 0.0)
        if drawn_h <= 0.0:
            iw = float(getattr(img, "imageWidth", 0.0) or 0.0)
            ih = float(getattr(img, "imageHeight", 0.0) or 0.0)
            if iw > 0 and ih > 0:
                scale = min((max_w_mm * mm) / iw, (max_h_mm * mm) / ih)
                drawn_h = ih * scale
            else:
                drawn_h = max_h_mm * mm
        return img, drawn_h
    except Exception:
        return None, 0.0


def _register_oix_fonts() -> tuple[bool, set[str]]:
    """Register full Unicode DejaVu TrueType fonts (fixes Turkish İ, ı, ğ, ş, ö, ü, ç and all European glyphs)."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    candidate_dirs = (
        Path("/usr/share/fonts/truetype/dejavu"),
        Path("/usr/share/fonts/dejavu"),
    )
    dejavu_dir = next((d for d in candidate_dirs if (d / "DejaVuSans.ttf").is_file()), None)
    if not dejavu_dir:
        return False, set(pdfmetrics.getRegisteredFontNames())

    try:
        reg = set(pdfmetrics.getRegisteredFontNames())
        font_map = (
            ("OixSans", ["DejaVuSans.ttf"]),
            ("OixSans-Bold", ["DejaVuSans-Bold.ttf", "DejaVuSans.ttf"]),
            ("OixSans-Oblique", ["DejaVuSans-Oblique.ttf", "DejaVuSans.ttf"]),
            ("OixSerif", ["DejaVuSerif.ttf", "DejaVuSans.ttf"]),
            ("OixSerif-Bold", ["DejaVuSerif-Bold.ttf", "DejaVuSerif.ttf", "DejaVuSans-Bold.ttf"]),
            ("OixSerif-Oblique", ["DejaVuSerif-Italic.ttf", "DejaVuSerif.ttf", "DejaVuSans.ttf"]),
        )
        for fname, candidates in font_map:
            if fname in reg:
                continue
            for ttf in candidates:
                p = dejavu_dir / ttf
                if p.is_file():
                    pdfmetrics.registerFont(TTFont(fname, str(p)))
                    break
        reg = set(pdfmetrics.getRegisteredFontNames())
        if {"OixSans", "OixSans-Bold", "OixSans-Oblique"}.issubset(reg):
            pdfmetrics.registerFontFamily(
                "OixSans",
                normal="OixSans",
                bold="OixSans-Bold",
                italic="OixSans-Oblique",
                boldItalic="OixSans-Bold",
            )
        if {"OixSerif", "OixSerif-Bold", "OixSerif-Oblique"}.issubset(reg):
            pdfmetrics.registerFontFamily(
                "OixSerif",
                normal="OixSerif",
                bold="OixSerif-Bold",
                italic="OixSerif-Oblique",
                boldItalic="OixSerif-Bold",
            )
        has_dejavu = {"OixSans", "OixSans-Bold", "OixSans-Oblique"}.issubset(reg)
        return has_dejavu, reg
    except Exception:
        return False, set(pdfmetrics.getRegisteredFontNames())


def _load_signature_flowable_bytes(sig_bytes: Optional[bytes], max_w_mm: float = 42.0, max_h_mm: float = 17.0) -> tuple[Optional[Any], float]:
    """Load an in-memory PNG signature preserving natural aspect ratio."""
    if not sig_bytes:
        return None, 0.0
    try:
        from reportlab.lib.units import mm
        from reportlab.platypus import Image as RLImage

        img = RLImage(io.BytesIO(sig_bytes), width=max_w_mm * mm, height=max_h_mm * mm, kind="proportional")
        img.hAlign = "LEFT"
        drawn_h = float(getattr(img, "drawHeight", 0.0) or 0.0)
        if drawn_h <= 0.0:
            iw = float(getattr(img, "imageWidth", 0.0) or 0.0)
            ih = float(getattr(img, "imageHeight", 0.0) or 0.0)
            if iw > 0 and ih > 0:
                scale = min((max_w_mm * mm) / iw, (max_h_mm * mm) / ih)
                drawn_h = ih * scale
            else:
                drawn_h = max_h_mm * mm
        return img, drawn_h
    except Exception:
        return None, 0.0


def _generate_agreement_pdf(
    s: dict[str, Any],
    variables: dict[str, str],
    title: str,
    subtitle: str,
    body_text: str,
    style_mode: str = "theme",
    member_logo_url: str = "",
    member_signature_path: Optional[Path] = None,
    annex_b_info: Optional[dict[str, Any]] = None,
) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    has_dejavu, reg = _register_oix_fonts()

    buf = io.BytesIO()
    accent = colors.HexColor("#059669" if style_mode == "theme" else "#1e293b")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    border_col = colors.HexColor("#cbd5e1")
    bg_tint = colors.HexColor("#f8fafc")

    if has_dejavu:
        use_serif = style_mode != "theme" and {"OixSerif", "OixSerif-Bold", "OixSerif-Oblique"}.issubset(reg)
        font_reg = "OixSerif" if use_serif else "OixSans"
        font_bold = "OixSerif-Bold" if use_serif else "OixSans-Bold"
        font_ital = "OixSerif-Oblique" if use_serif else "OixSans-Oblique"
    else:
        font_reg = "Helvetica" if style_mode == "theme" else "Times-Roman"
        font_bold = "Helvetica-Bold" if style_mode == "theme" else "Times-Bold"
        font_ital = "Helvetica-Oblique" if style_mode == "theme" else "Times-Italic"

    def _on_page(canvas, doc):
        canvas.saveState()
        w, h = A4
        canvas.setFont(font_reg, 8)
        canvas.setFillColor(muted)
        canvas.drawRightString(w - 20 * mm, h - 13 * mm, f"{variables['ixp_shortname']} / {title}")
        canvas.drawCentredString(w / 2.0, 12 * mm, f"{variables['ixp_shortname']} — Page {doc.page}")
        if style_mode == "theme":
            canvas.setStrokeColor(accent)
            canvas.setLineWidth(1.5)
            canvas.line(20 * mm, h - 16 * mm, w - 20 * mm, h - 16 * mm)
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=22 * mm,
        bottomMargin=20 * mm,
        title=f"{variables['ixp_shortname']} {title}",
        author=variables["ixp_legal_name"],
    )

    styles = getSampleStyleSheet()
    st_title = ParagraphStyle("OixTitle", parent=styles["Title"], fontName=font_bold, fontSize=17, leading=21, textColor=dark, alignment=0, spaceAfter=3)
    st_sub = ParagraphStyle("OixSub", parent=styles["Normal"], fontName=font_ital, fontSize=10.5, leading=14, textColor=muted, spaceAfter=12)
    st_h = ParagraphStyle("OixH", parent=styles["Heading2"], fontName=font_bold, fontSize=11, leading=14, textColor=accent if style_mode == "theme" else dark, spaceBefore=10, spaceAfter=4)
    st_body = ParagraphStyle("OixBody", parent=styles["Normal"], fontName=font_reg, fontSize=9.5, leading=13.5, textColor=dark, spaceAfter=5)
    st_cell_k = ParagraphStyle("OixCK", parent=styles["Normal"], fontName=font_bold, fontSize=8.5, leading=11.5, textColor=dark)
    st_cell_v = ParagraphStyle("OixCV", parent=styles["Normal"], fontName=font_reg, fontSize=8.5, leading=11.5, textColor=dark)

    story = []

    # Optional Logos Header Row (Exchange Light Logo + Member Logo if raster PNG/JPG)
    ixp_logo = _resolve_logo_file(s.get("logo_light_url") or "")
    mem_logo = _resolve_logo_file(member_logo_url)
    if ixp_logo or mem_logo:
        row_cells = []
        if ixp_logo:
            try:
                img = Image(str(ixp_logo), width=42 * mm, height=13 * mm, kind="proportional")
                row_cells.append(img)
            except Exception:
                row_cells.append(Paragraph(f"<b>{variables['ixp_shortname']}</b>", st_cell_k))
        else:
            row_cells.append(Paragraph(f"<b>{variables['ixp_shortname']}</b>", st_cell_k))
        if mem_logo:
            try:
                mimg = Image(str(mem_logo), width=38 * mm, height=13 * mm, kind="proportional")
                row_cells.append(mimg)
            except Exception:
                row_cells.append("")
        else:
            row_cells.append("")
        ltbl = Table([row_cells], colWidths=[85 * mm, 85 * mm])
        ltbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("ALIGN", (1, 0), (1, 0), "RIGHT"), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
        story.append(ltbl)

    story.append(Paragraph(f"{variables['ixp_shortname']} {title}", st_title))
    story.append(Paragraph(subtitle, st_sub))

    # Render Clauses cleanly
    import html as _h
    rendered_text = _safe_substitute(body_text, variables)
    for para in rendered_text.split("\n"):
        line = para.strip()
        if not line:
            continue
        esc = _h.escape(line)
        if re.match(r"^\d+\.\s+[A-Z]", line):
            story.append(Paragraph(esc, st_h))
        else:
            story.append(Paragraph(esc, st_body))

    # Annex A on clean new page (modeled on STIX Annex A)
    story.append(PageBreak())
    story.append(Paragraph("ANNEX A. DETAILS AND ACCEPTANCE", st_title))
    story.append(Paragraph("Complete and verify all fields prior to execution. Technical parameters may be confirmed in the service order.", st_sub))

    story.append(Paragraph("A.1. Identification of the Parties", st_h))
    a1_rows = [
        [Paragraph("Exchange Operator (Legal Name / Tax ID)", st_cell_k), Paragraph(_h.escape(f"{variables['ixp_legal_name']} — {variables['ixp_tax_id']}"), st_cell_v)],
        [Paragraph("Operator Registered Address", st_cell_k), Paragraph(_h.escape(variables["ixp_address"]), st_cell_v)],
        [Paragraph("Exchange NOC / Abuse Contact", st_cell_k), Paragraph(_h.escape(f"{variables['ixp_noc_email']} / {variables['ixp_abuse_email']}"), st_cell_v)],
        [Paragraph("Participant (Legal Name / Tax ID)", st_cell_k), Paragraph(_h.escape(f"{variables['member_legal_name']} — {variables['member_tax_id']}"), st_cell_v)],
        [Paragraph("Participant Registered Address", st_cell_k), Paragraph(_h.escape(variables["member_address"]), st_cell_v)],
        [Paragraph("Participant ASN / IRR AS-SET", st_cell_k), Paragraph(_h.escape(f"{variables['member_asn']} / {variables['member_as_set']}"), st_cell_v)],
        [Paragraph("Participant 24/7 NOC Contact", st_cell_k), Paragraph(_h.escape(f"{variables['member_noc_email']} · {variables['member_noc_phone']}"), st_cell_v)],
    ]
    t1 = Table(a1_rows, colWidths=[62 * mm, 108 * mm])
    t1.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, border_col),
        ("BACKGROUND", (0, 0), (0, -1), bg_tint),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t1)
    story.append(Spacer(1, 5 * mm))

    story.append(Paragraph("A.2. Technical Connection Parameters", st_h))
    a2_rows = [
        [Paragraph("Port Speed / VLAN", st_cell_k), Paragraph(_h.escape(f"{variables['member_port_speed']} · {variables['member_vlan']}"), st_cell_v)],
        [Paragraph("Assigned Peering IPv4 / IPv6", st_cell_k), Paragraph(_h.escape(f"{variables['member_ipv4']}  |  {variables['member_ipv6']}"), st_cell_v)],
        [Paragraph("Authorized MAC Address", st_cell_k), Paragraph(_h.escape(variables["member_mac"]), st_cell_v)],
        [Paragraph("Governing Law / Portal", st_cell_k), Paragraph(_h.escape(f"{variables['ixp_jurisdiction']} · {variables['ixp_website']}"), st_cell_v)],
    ]
    t2 = Table(a2_rows, colWidths=[62 * mm, 108 * mm])
    t2.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, border_col),
        ("BACKGROUND", (0, 0), (0, -1), bg_tint),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t2)
    story.append(Spacer(1, 8 * mm))

    story.append(Paragraph("A.3. Acceptance and Signatures", st_h))
    story.append(Paragraph("By signing below, the authorized representatives of both parties acknowledge and accept this Interconnection Agreement and its operating rules.", st_body))
    story.append(Spacer(1, 6 * mm))

    op_sig_img, op_sig_h = _load_signature_flowable(_operator_signature_path(), max_w_mm=42.0, max_h_mm=17.0)
    mem_sig_img, mem_sig_h = _load_signature_flowable(member_signature_path, max_w_mm=42.0, max_h_mm=17.0)
    if mem_sig_img is None and annex_b_info:
        if annex_b_info.get("signature_png_bytes"):
            mem_sig_img, mem_sig_h = _load_signature_flowable_bytes(annex_b_info.get("signature_png_bytes"), max_w_mm=42.0, max_h_mm=17.0)
        elif str(annex_b_info.get("typed_signature") or "").strip():
            st_typed_a3 = ParagraphStyle("OixTypedA3", parent=styles["Normal"], fontName=font_ital, fontSize=14, leading=18, textColor=dark)
            mem_sig_img = Paragraph(f"<i>{_h.escape(str(annex_b_info['typed_signature']).strip())}</i>", st_typed_a3)
            mem_sig_h = 20.0
    sig_row_h = max(op_sig_h, mem_sig_h)

    if sig_row_h > 0.0:
        left_sig_parts: list[Any] = []
        if op_sig_img is not None:
            if sig_row_h - op_sig_h > 0.5:
                left_sig_parts.append(Spacer(1, sig_row_h - op_sig_h))
            left_sig_parts.append(op_sig_img)
        else:
            left_sig_parts.append(Spacer(1, sig_row_h))
        left_sig_parts.append(
            Paragraph(
                f"___________________________________<br/>"
                f"Name: {_h.escape(variables['ixp_signatory_name'])}<br/>"
                f"Title: {_h.escape(variables['ixp_signatory_title'])}<br/>"
                f"Date: {_h.escape(variables['date'])}<br/>"
                f"Email: {_h.escape(variables['ixp_noc_email'])}",
                st_cell_v,
            )
        )

        right_sig_parts: list[Any] = []
        if mem_sig_img is not None:
            if sig_row_h - mem_sig_h > 0.5:
                right_sig_parts.append(Spacer(1, sig_row_h - mem_sig_h))
            right_sig_parts.append(mem_sig_img)
        else:
            right_sig_parts.append(Spacer(1, sig_row_h))
        right_sig_parts.append(
            Paragraph(
                f"___________________________________<br/>"
                f"Name: {_h.escape(variables['member_signatory_name'] or '_____________________')}<br/>"
                f"Title: {_h.escape(variables['member_signatory_title'] or '_____________________')}<br/>"
                f"Date: {_h.escape(variables['date'])}<br/>"
                f"ASN: {_h.escape(variables['member_asn'])}",
                st_cell_v,
            )
        )
        left_sig_cell: Any = left_sig_parts
        right_sig_cell: Any = right_sig_parts
    else:
        left_sig_cell = Paragraph(
            f"<br/><br/>___________________________________<br/>"
            f"Name: {_h.escape(variables['ixp_signatory_name'])}<br/>"
            f"Title: {_h.escape(variables['ixp_signatory_title'])}<br/>"
            f"Date: {_h.escape(variables['date'])}<br/>"
            f"Email: {_h.escape(variables['ixp_noc_email'])}",
            st_cell_v,
        )
        right_sig_cell = Paragraph(
            f"<br/><br/>___________________________________<br/>"
            f"Name: {_h.escape(variables['member_signatory_name'] or '_____________________')}<br/>"
            f"Title: {_h.escape(variables['member_signatory_title'] or '_____________________')}<br/>"
            f"Date: {_h.escape(variables['date'])}<br/>"
            f"ASN: {_h.escape(variables['member_asn'])}",
            st_cell_v,
        )

    sig_rows = [
        [Paragraph(f"<b>For {_h.escape(variables['ixp_shortname'])}</b>", st_cell_k), Paragraph("<b>For the Participant</b>", st_cell_k)],
        [left_sig_cell, right_sig_cell],
    ]
    t3 = Table(sig_rows, colWidths=[85 * mm, 85 * mm])
    t3.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 4)]))
    story.append(t3)

    if annex_b_info:
        story.extend(
            build_annex_b_flowables(
                annex_b_info,
                font_reg=font_reg,
                font_bold=font_bold,
                font_ital=font_ital,
                style_mode=style_mode,
            )
        )

    doc.build(story, onFirstPage=_on_page, onLaterPages=_on_page)
    return buf.getvalue()


def _make_default_loa_ref(panel: dict[str, Any], s: dict[str, Any], now: Optional[datetime.datetime] = None) -> str:
    dt = now or datetime.datetime.now(datetime.timezone.utc)
    short_raw = re.sub(r"[^A-Za-z0-9]+", "", str(s.get("ixp_shortname") or "OIX")).upper()[:8] or "OIX"
    pid = int(panel.get("id") or 0)
    return f"LOA-{short_raw}-{dt.strftime('%Y%m')}-{pid:04d}"


def _build_qr_drawing(payload: str, size_pt: float):
    """Build a crisp vector QR Code ReportLab Drawing using qrcode without requiring Pillow."""
    try:
        import qrcode
        from reportlab.graphics.shapes import Drawing, Rect
        from reportlab.lib import colors

        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=1,
            border=2,
        )
        qr.add_data(payload)
        qr.make(fit=True)
        matrix = qr.get_matrix()
        n = len(matrix)
        if n <= 0:
            return None
        cell = size_pt / float(n)
        d = Drawing(size_pt, size_pt)
        d.add(Rect(0, 0, size_pt, size_pt, fillColor=colors.white, strokeColor=colors.HexColor("#cbd5e1"), strokeWidth=0.5))
        dark = colors.HexColor("#0f172a")
        for r_idx, row in enumerate(matrix):
            y = size_pt - (r_idx + 1) * cell
            for c_idx, val in enumerate(row):
                if val:
                    d.add(Rect(c_idx * cell, y, cell, cell, fillColor=dark, strokeColor=None, strokeWidth=0))
        return d
    except Exception:
        return None


def _format_speed_mbps(speed_mbps: int) -> str:
    if speed_mbps <= 0:
        return "Per Service Order"
    if speed_mbps >= 1000:
        if speed_mbps % 1000 == 0:
            return f"{speed_mbps // 1000} Gbps"
        return f"{speed_mbps / 1000.0:.1f} Gbps"
    return f"{speed_mbps} Mbps"


def generate_loa_pdf(
    panel: dict[str, Any],
    member: Optional[dict[str, Any]],
    facility: Optional[dict[str, Any]],
    s: dict[str, Any],
    overrides: Optional[dict[str, Any]] = None,
) -> bytes:
    """Generate a single-page carrier-grade Letter of Authorization (LOA) PDF on A4."""
    import html as _h

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    ov = overrides or {}
    has_dejavu, _ = _register_oix_fonts()
    font_reg = "OixSans" if has_dejavu else "Helvetica"
    font_bold = "OixSans-Bold" if has_dejavu else "Helvetica-Bold"
    font_ital = "OixSans-Oblique" if has_dejavu else "Helvetica-Oblique"

    now = datetime.datetime.now(datetime.timezone.utc)
    issue_date_str = str(ov.get("issue_date") or now.strftime("%Y-%m-%d")).strip()
    try:
        issue_dt = datetime.datetime.strptime(issue_date_str, "%Y-%m-%d").replace(tzinfo=datetime.timezone.utc)
    except ValueError:
        issue_dt = now
        issue_date_str = now.strftime("%Y-%m-%d")

    try:
        expiry_days = max(1, min(730, int(ov.get("expiry_days") or 90)))
    except (TypeError, ValueError):
        expiry_days = 90

    expiry_date_str = str(ov.get("expiry_date") or (issue_dt + datetime.timedelta(days=expiry_days)).strftime("%Y-%m-%d")).strip()
    loa_ref = str(ov.get("loa_ref") or panel.get("loa_ref") or _make_default_loa_ref(panel, s, now)).strip()

    ixp_name = str(s.get("ixp_name") or "OpenIX Internet Exchange").strip()
    ixp_short = str(s.get("ixp_shortname") or "OpenIX").strip()
    ixp_legal = str(s.get("ixp_legal_name") or ixp_name).strip()
    ixp_addr = str(
        s.get("ixp_registered_address")
        or ", ".join(x for x in [str(s.get("city") or "").strip(), str(s.get("country") or "").strip()] if x)
        or "Registered Exchange Office"
    ).strip()
    noc_email = str(s.get("noc_email") or "noc@exchange.local").strip()
    website = str(s.get("website") or "").strip()
    sig_name = str(ov.get("signatory_name") or s.get("ixp_signatory_name") or "Authorized Representative").strip()
    sig_title = str(ov.get("signatory_title") or s.get("ixp_signatory_title") or "Exchange Director").strip()

    asn = int(ov.get("asn") or (member or {}).get("asn") or 0)
    member_name = str(
        ov.get("participant_name")
        or (member or {}).get("name")
        or (member or {}).get("shortname")
        or (f"AS{asn} Operator" if asn else "Authorized Participant")
    ).strip()
    participant_display = f"{member_name} (AS{asn})" if asn > 0 else member_name

    speed_mbps = int(ov.get("port_speed_mbps") or (member or {}).get("port_speed_mbps") or 0)
    speed_label = _format_speed_mbps(speed_mbps)

    fac_name = str(ov.get("facility") or (facility or {}).get("name") or panel.get("facility") or "Colocation Facility").strip()
    fac_short = str((facility or {}).get("shortname") or "").strip()
    fac_addr_parts = [
        str((facility or {}).get(k) or "").strip()
        for k in ("address", "city", "country")
        if str((facility or {}).get(k) or "").strip()
    ]
    fac_addr = ", ".join(fac_addr_parts)
    pdb_fac_id = int((facility or {}).get("peeringdb_fac_id") or 0)
    fac_noc = str((facility or {}).get("noc_contact") or "").strip()

    fac_lines = [fac_name + (f" ({fac_short})" if fac_short and fac_short.lower() != fac_name.lower() else "")]
    if fac_addr:
        fac_lines.append(fac_addr)
    if pdb_fac_id > 0:
        fac_lines.append(f"PeeringDB Facility ID: {pdb_fac_id}")
    facility_display = " — ".join(fac_lines)

    cabinet = str(ov.get("cabinet") or panel.get("cabinet") or "TBD").strip()
    panel_name = str(ov.get("panel_name") or panel.get("panel_name") or "TBD").strip()
    port_label = str(ov.get("port_label") or panel.get("port_label") or "TBD").strip()
    fiber_type = str(ov.get("fiber_type") or panel.get("fiber_type") or "SMF-LC").strip()
    switch_port = str(ov.get("switch_port") or panel.get("switch_port") or "Assigned upon provisioning").strip()
    carrier_ref = str(ov.get("carrier_ref") or ov.get("circuit_id") or loa_ref).strip()
    extra_notes = str(ov.get("notes") or "").strip()

    buf = io.BytesIO()
    accent = colors.HexColor("#059669")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    border_col = colors.HexColor("#cbd5e1")
    bg_tint = colors.HexColor("#f8fafc")
    badge_bg = colors.HexColor("#ecfdf5")

    def _on_page(canvas, doc):
        canvas.saveState()
        w, _ = A4
        canvas.setStrokeColor(border_col)
        canvas.setLineWidth(0.6)
        canvas.line(16 * mm, 14 * mm, w - 16 * mm, 14 * mm)
        canvas.setFont(font_reg, 7.5)
        canvas.setFillColor(muted)
        canvas.drawString(16 * mm, 9.5 * mm, f"{ixp_legal} — Official Letter of Authorization")
        canvas.drawRightString(w - 16 * mm, 9.5 * mm, f"Ref: {loa_ref}  |  Valid until {expiry_date_str}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"{ixp_short} Letter of Authorization — {loa_ref}",
        author=ixp_legal,
    )

    styles = getSampleStyleSheet()
    st_org = ParagraphStyle("LoaOrg", parent=styles["Normal"], fontName=font_bold, fontSize=11, leading=14, textColor=dark)
    st_org_sub = ParagraphStyle("LoaOrgSub", parent=styles["Normal"], fontName=font_reg, fontSize=8, leading=11, textColor=muted)
    st_meta_k = ParagraphStyle("LoaMetaK", parent=styles["Normal"], fontName=font_bold, fontSize=7.5, leading=10, textColor=muted)
    st_meta_v = ParagraphStyle("LoaMetaV", parent=styles["Normal"], fontName=font_bold, fontSize=8.5, leading=11, textColor=dark)
    st_title = ParagraphStyle("LoaTitle", parent=styles["Title"], fontName=font_bold, fontSize=15.5, leading=19, textColor=dark, alignment=0, spaceAfter=2)
    st_sub = ParagraphStyle("LoaSub", parent=styles["Normal"], fontName=font_ital, fontSize=9.2, leading=12.5, textColor=accent, spaceAfter=8)
    st_sec = ParagraphStyle("LoaSec", parent=styles["Heading2"], fontName=font_bold, fontSize=9.5, leading=12.5, textColor=accent, spaceBefore=6, spaceAfter=4)
    st_body = ParagraphStyle("LoaBody", parent=styles["Normal"], fontName=font_reg, fontSize=9, leading=13, textColor=dark, spaceAfter=5)
    st_small = ParagraphStyle("LoaSmall", parent=styles["Normal"], fontName=font_reg, fontSize=8, leading=11, textColor=muted, spaceAfter=4)
    st_ck = ParagraphStyle("LoaCK", parent=styles["Normal"], fontName=font_bold, fontSize=8.5, leading=11.5, textColor=dark)
    st_cv = ParagraphStyle("LoaCV", parent=styles["Normal"], fontName=font_reg, fontSize=8.5, leading=11.5, textColor=dark)
    st_qr_cap = ParagraphStyle("LoaQRCap", parent=styles["Normal"], fontName=font_reg, fontSize=7.2, leading=9.5, textColor=muted, alignment=1)

    story = []

    # 1. Exchange Logo + Legal Header & LOA Reference Card
    left_header_parts = []
    ixp_logo = _resolve_logo_file(str(s.get("logo_light_url") or s.get("logo_url") or ""))
    if ixp_logo:
        try:
            left_header_parts.append(Image(str(ixp_logo), width=40 * mm, height=12 * mm, kind="proportional"))
            left_header_parts.append(Spacer(1, 2 * mm))
        except Exception:
            pass
    left_header_parts.append(Paragraph(_h.escape(ixp_legal), st_org))
    sub_lines = [_h.escape(ixp_addr), f"NOC: {_h.escape(noc_email)}" + (f" · {_h.escape(website)}" if website else "")]
    left_header_parts.append(Paragraph("<br/>".join(sub_lines), st_org_sub))

    meta_tbl = Table(
        [
            [Paragraph("LOA REFERENCE", st_meta_k), Paragraph(_h.escape(loa_ref), st_meta_v)],
            [Paragraph("ISSUE DATE", st_meta_k), Paragraph(_h.escape(issue_date_str), st_meta_v)],
            [Paragraph("EXPIRY DATE", st_meta_k), Paragraph(_h.escape(expiry_date_str), st_meta_v)],
            [Paragraph("STATUS", st_meta_k), Paragraph("AUTHORIZED", ParagraphStyle("LoaBadge", parent=st_meta_v, textColor=accent))],
        ],
        colWidths=[24 * mm, 42 * mm],
    )
    meta_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg_tint),
        ("BACKGROUND", (0, 3), (-1, 3), badge_bg),
        ("BOX", (0, 0), (-1, -1), 0.75, border_col),
        ("INNERGRID", (0, 0), (-1, -1), 0.35, border_col),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))

    hdr_tbl = Table([[left_header_parts, meta_tbl]], colWidths=[112 * mm, 66 * mm])
    hdr_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LINEBELOW", (0, 0), (-1, 0), 1.5, accent),
    ]))
    story.append(hdr_tbl)
    story.append(Spacer(1, 5 * mm))

    # 2. Title & Formal Authorization Paragraph
    story.append(Paragraph("LETTER OF AUTHORIZATION (LOA)", st_title))
    story.append(Paragraph(f"{_h.escape(ixp_short)} Colocation Cross-Connect & Meet-Me-Room Demarcation Authorization", st_sub))

    story.append(
        Paragraph(
            f"<b>To: Colocation Facility / Meet-Me-Room Operator ({_h.escape(fac_name)})</b>",
            st_body,
        )
    )
    story.append(
        Paragraph(
            f"<b>{_h.escape(ixp_legal)}</b>, operator of the <b>{_h.escape(ixp_name)}</b> Internet Exchange Point, hereby authorizes "
            f"<b>{_h.escape(participant_display)}</b> and/or its designated telecommunications carrier to order, install, test, "
            f"and terminate a physical fiber-optic cross-connect to the exchange demarcation point specified below. "
            f"Please grant the Participant and its authorized carrier access to complete the cross-connection in accordance "
            f"with your standard facility procedures.",
            st_body,
        )
    )

    # 3. Structured Demarcation Table
    story.append(Paragraph("DEMARCATION & CROSS-CONNECT SPECIFICATIONS", st_sec))
    demarc_rows = [
        [Paragraph("Authorized Participant", st_ck), Paragraph(_h.escape(participant_display), st_cv)],
        [Paragraph("Facility / Datacenter", st_ck), Paragraph(_h.escape(facility_display), st_cv)],
        [Paragraph("Cage / Cabinet / Rack", st_ck), Paragraph(_h.escape(cabinet), st_cv)],
        [Paragraph("Patch Panel & Port", st_ck), Paragraph(_h.escape(f"{panel_name}  ·  Port {port_label}"), st_cv)],
        [Paragraph("Media / Connector", st_ck), Paragraph(_h.escape(fiber_type), st_cv)],
        [Paragraph("Exchange Switch Port", st_ck), Paragraph(_h.escape(f"{switch_port}  ({speed_label})"), st_cv)],
        [Paragraph("Circuit / Carrier Ref", st_ck), Paragraph(_h.escape(carrier_ref), st_cv)],
        [Paragraph("LOA Reference & Validity", st_ck), Paragraph(_h.escape(f"{loa_ref}  (Valid {issue_date_str} through {expiry_date_str})"), st_cv)],
        [
            Paragraph("Exchange 24/7 NOC Contact", st_ck),
            Paragraph(_h.escape(noc_email + (f"  ·  Facility NOC: {fac_noc}" if fac_noc else "")), st_cv),
        ],
    ]
    if extra_notes:
        demarc_rows.append([Paragraph("Additional Instructions", st_ck), Paragraph(_h.escape(extra_notes), st_cv)])

    demarc_tbl = Table(demarc_rows, colWidths=[54 * mm, 124 * mm])
    demarc_tbl.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, border_col),
        ("BOX", (0, 0), (-1, -1), 0.8, dark),
        ("BACKGROUND", (0, 0), (0, -1), bg_tint),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(demarc_tbl)
    story.append(Spacer(1, 4.5 * mm))

    # 4. Terms & Responsibility Notice
    story.append(
        Paragraph(
            f"<b>Terms of Authorization:</b> All installation, testing, and recurring cross-connect charges are the sole financial "
            f"responsibility of the Participant ({_h.escape(participant_display)}). {_h.escape(ixp_legal)} assumes no liability "
            f"for facility cross-connect fees. This LOA is valid strictly for the port assignment listed above from "
            f"<b>{_h.escape(issue_date_str)}</b> through <b>{_h.escape(expiry_date_str)}</b>, unless revoked earlier in writing. "
            f"For demarcation verification or optical turn-up coordination, contact Exchange NOC at <b>{_h.escape(noc_email)}</b>.",
            st_small,
        )
    )
    story.append(Spacer(1, 5 * mm))

    # 5. Authorized Signatory Block + Verification QR Code
    verify_base = website.rstrip("/") if website else ""
    if verify_base:
        qr_payload = f"{verify_base}/loa/verify?ref={loa_ref}&asn={asn}&port={panel_name}:{port_label}"
    else:
        qr_payload = f"OPENIX-LOA|{loa_ref}|AS{asn}|{fac_name}|{panel_name}:{port_label}|EXP:{expiry_date_str}"
    qr_drawing = _build_qr_drawing(qr_payload, size_pt=27 * mm)

    loa_sig_img, _ = _load_signature_flowable(_operator_signature_path(), max_w_mm=40.0, max_h_mm=15.0)
    if loa_sig_img is not None:
        sig_block: Any = [
            Paragraph(f"<b>Authorized on behalf of {_h.escape(ixp_legal)}</b>", st_cv),
            Spacer(1, 1.5 * mm),
            loa_sig_img,
            Paragraph(
                f"__________________________________________<br/>"
                f"<b>Name:</b> {_h.escape(sig_name)}<br/>"
                f"<b>Title:</b> {_h.escape(sig_title)}<br/>"
                f"<b>Date:</b> {_h.escape(issue_date_str)}<br/>"
                f"<b>NOC Contact:</b> {_h.escape(noc_email)}",
                st_cv,
            ),
        ]
    else:
        sig_block = Paragraph(
            f"<b>Authorized on behalf of {_h.escape(ixp_legal)}</b><br/><br/><br/>"
            f"__________________________________________<br/>"
            f"<b>Name:</b> {_h.escape(sig_name)}<br/>"
            f"<b>Title:</b> {_h.escape(sig_title)}<br/>"
            f"<b>Date:</b> {_h.escape(issue_date_str)}<br/>"
            f"<b>NOC Contact:</b> {_h.escape(noc_email)}",
            st_cv,
        )

    if qr_drawing is not None:
        qr_inner = Table(
            [
                [qr_drawing],
                [Paragraph(f"<b>Verification QR</b><br/>{_h.escape(loa_ref)}", st_qr_cap)],
            ],
            colWidths=[42 * mm],
        )
        qr_inner.setStyle(TableStyle([
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ]))
        right_cell: Any = qr_inner
    else:
        right_cell = Paragraph(f"<b>LOA Ref</b><br/>{_h.escape(loa_ref)}", st_qr_cap)

    foot_tbl = Table([[sig_block, right_cell]], colWidths=[132 * mm, 46 * mm])
    foot_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (1, 0), (1, 0), "CENTER"),
        ("BOX", (0, 0), (-1, -1), 0.5, border_col),
        ("BACKGROUND", (0, 0), (-1, -1), bg_tint),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(foot_tbl)

    doc.build(story, onFirstPage=_on_page, onLaterPages=_on_page)
    return buf.getvalue()


class LoaGenerateIn(BaseModel):
    loa_ref: Optional[str] = None
    carrier_ref: Optional[str] = None
    circuit_id: Optional[str] = None
    participant_name: Optional[str] = None
    expiry_days: int = Field(default=90, ge=1, le=730)
    expiry_date: Optional[str] = None
    issue_date: Optional[str] = None
    signatory_name: Optional[str] = None
    signatory_title: Optional[str] = None
    notes: Optional[str] = None


class ContractConfigIn(BaseModel):
    contract_required: Optional[bool] = None
    contract_pdf_style: Optional[str] = Field(default=None, pattern="^(theme|classic)$")
    contract_title: Optional[str] = None
    contract_subtitle: Optional[str] = None
    contract_body: Optional[str] = None
    ixp_legal_name: Optional[str] = None
    ixp_tax_id: Optional[str] = None
    ixp_registered_address: Optional[str] = None
    ixp_signatory_name: Optional[str] = None
    ixp_signatory_title: Optional[str] = None
    ixp_jurisdiction: Optional[str] = None


class ContractReviewIn(BaseModel):
    decision: str = Field(..., pattern="^(approve|reject)$")
    note: str = ""
    activate_member_port: bool = True


class MemberESignSubmitIn(BaseModel):
    asn: int = Field(..., ge=1)


def build_contracts_router(require_user, require_admin) -> APIRouter:
    ensure_contracts_schema()
    r = APIRouter(prefix="/api/v1", tags=["contracts"])
    contracts_dir = DATA_DIR / "contracts"
    contracts_dir.mkdir(parents=True, exist_ok=True)

    @r.get("/contracts/status")
    def member_contract_status(user=Depends(require_user)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            uid = int(user["sub"])
            urow = dict(conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            try:
                asns = [int(a) for a in json.loads(urow.get("peeringdb_asns") or "[]") if int(a) > 0]
            except Exception:
                asns = []
            missing_member_fields = []
            if not (urow.get("company_name") or "").strip():
                missing_member_fields.append("company_name")
            if not (urow.get("legal_address") or urow.get("profile_location") or "").strip():
                missing_member_fields.append("legal_address")
            if not (urow.get("legal_signatory_name") or urow.get("full_name") or "").strip():
                missing_member_fields.append("legal_signatory_name")

            subs = [
                dict(x)
                for x in conn.execute(
                    """SELECT id, asn, status, signed_pdf_filename, reviewer_note, approved_at, created_at,
                              signing_method, legal_framework, signature_uid, document_sha256, digital_sig_meta_json
                       FROM contract_submissions WHERE user_id=? ORDER BY id DESC""",
                    (uid,),
                ).fetchall()
            ]
            mem_sig_path = _member_signature_path(uid)
            has_mem_sig = mem_sig_path.is_file()
            return {
                "contract_required": bool(s.get("contract_required", False)),
                "contract_title": s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                "contract_subtitle": s.get("contract_subtitle") or "Operating and Participation Rules",
                "pdf_style": s.get("contract_pdf_style") or "theme",
                "asns": asns,
                "active_asn": urow.get("active_asn"),
                "missing_member_fields": missing_member_fields,
                "submissions": subs,
                "has_operator_signature": _operator_signature_path().is_file(),
                "has_member_signature": has_mem_sig,
                "member_signature_updated_at": _file_mtime_utc(mem_sig_path) if has_mem_sig else "",
                "digital_signature_enabled": bool(s.get("digital_signature_enabled", True)),
                "digital_signature_default_framework": str(s.get("digital_signature_default_framework") or "EU-eIDAS"),
                "digital_signature_require_otp": bool(s.get("digital_signature_require_otp", False)),
                "has_operator_p12": has_operator_p12(),
            }
        finally:
            conn.close()

    @r.get("/contracts/my-signature")
    def member_get_own_signature(user=Depends(require_user)):
        uid = int(user["sub"])
        sig_path = _member_signature_path(uid)
        if not sig_path.is_file():
            raise HTTPException(404, "No participant signature uploaded for your account.")
        return FileResponse(str(sig_path), media_type="image/png", headers={"Cache-Control": "no-store"})

    @r.post("/contracts/my-signature")
    async def member_upload_own_signature(
        file: UploadFile = File(...),
        user=Depends(require_user),
    ):
        uid = int(user["sub"])
        content = await file.read()
        sig_path = _member_signature_path(uid)
        _validate_and_save_png_signature(content, sig_path)
        conn = get_conn()
        try:
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "contract.member_signature.upload",
                "user",
                str(uid),
                f"Uploaded participant authorized PNG signature ({len(content)} bytes)",
            )
            conn.commit()
        finally:
            conn.close()
        return {
            "ok": True,
            "has_member_signature": True,
            "size_bytes": len(content),
            "member_signature_updated_at": _file_mtime_utc(sig_path),
        }

    @r.delete("/contracts/my-signature")
    def member_delete_own_signature(user=Depends(require_user)):
        uid = int(user["sub"])
        sig_path = _member_signature_path(uid)
        removed = False
        if sig_path.is_file():
            sig_path.unlink()
            removed = True
        conn = get_conn()
        try:
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "contract.member_signature.delete",
                "user",
                str(uid),
                "Removed participant authorized PNG signature",
            )
            conn.commit()
        finally:
            conn.close()
        return {"ok": True, "removed": removed, "has_member_signature": False}

    @r.get("/contracts/preview-pdf")
    def member_preview_contract_pdf(
        asn: int = Query(..., ge=1),
        include_member_signature: bool = Query(default=True),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            uid = int(user["sub"])
            urow = dict(conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            mrow = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (int(asn),)).fetchone()
            variables = _build_contract_vars(s, urow, dict(mrow) if mrow else None, int(asn))
            mem_sig = _member_signature_path(uid) if include_member_signature else None
            pdf_bytes = _generate_agreement_pdf(
                s,
                variables,
                s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                s.get("contract_subtitle") or "Operating and Participation Rules",
                s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                s.get("contract_pdf_style") or "theme",
                member_logo_url=urow.get("company_logo_url") or "",
                member_signature_path=mem_sig,
            )
            pdf_bytes = seal_pdf_with_operator_if_configured(
                pdf_bytes,
                s,
                reason=f"{s.get('ixp_shortname') or 'OpenIX'} Interconnection Agreement (AS{asn})",
            )
            fname = f"{re.sub(r'[^A-Za-z0-9_-]+', '', s.get('ixp_shortname') or 'OpenIX')}-Agreement-AS{asn}.pdf"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={"Content-Disposition": f'inline; filename="{fname}"'},
            )
        finally:
            conn.close()

    @r.post("/contracts/submit-with-signature")
    def member_esign_and_submit_contract(body: MemberESignSubmitIn, user=Depends(require_user)):
        """Generate & submit a countersigned Agreement PDF using the member's own uploaded PNG signature."""
        uid = int(user["sub"])
        mem_sig = _member_signature_path(uid)
        if not mem_sig.is_file():
            raise HTTPException(400, "Please upload your authorized ISP PNG signature first.")
        asn = int(body.asn)
        conn = get_conn()
        try:
            urow = dict(conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            if user.get("role") not in ("admin", "superadmin"):
                try:
                    verified_asns = [int(a) for a in json.loads(urow.get("peeringdb_asns") or "[]")]
                except Exception:
                    verified_asns = []
                if verified_asns and asn not in verified_asns:
                    raise HTTPException(403, f"AS{asn} is not verified on your account.")

            s = get_settings_dict(conn)
            mrow = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (asn,)).fetchone()
            variables = _build_contract_vars(s, urow, dict(mrow) if mrow else None, asn)
            pdf_bytes = _generate_agreement_pdf(
                s,
                variables,
                s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                s.get("contract_subtitle") or "Operating and Participation Rules",
                s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                s.get("contract_pdf_style") or "theme",
                member_logo_url=urow.get("company_logo_url") or "",
                member_signature_path=mem_sig,
            )
            ts = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
            fname = f"esigned-u{uid}-as{asn}-{ts}.pdf"
            (contracts_dir / fname).write_bytes(pdf_bytes)

            cur = conn.execute(
                """INSERT INTO contract_submissions (user_id, asn, status, signed_pdf_filename, member_snapshot_json, ixp_snapshot_json)
                   VALUES (?, ?, 'pending', ?, ?, ?)""",
                (
                    uid,
                    asn,
                    fname,
                    json.dumps({"email": urow["email"], "company_name": urow.get("company_name"), "legal_tax_id": urow.get("legal_tax_id"), "method": "member_png_esign"}),
                    json.dumps({"ixp_legal_name": s.get("ixp_legal_name"), "ixp_shortname": s.get("ixp_shortname")}),
                ),
            )
            record_audit(conn, user.get("email", ""), user.get("role", "member"), "contract.submit.esign", "contract", str(cur.lastrowid), f"E-signed and submitted Interconnection Agreement for AS{asn} using participant PNG signature")
            conn.commit()
            try:
                emit_notification(
                    conn,
                    "contract",
                    "info",
                    f"Signed Interconnection Agreement Received (AS{asn})",
                    (
                        f"1. Agreement Submission:\n"
                        f"- Submission ID: #{cur.lastrowid}\n"
                        f"- ASN: AS{asn}\n"
                        f"- Organization: {urow.get('company_name') or urow.get('full_name') or urow['email']}\n"
                        f"- Signing Method: Participant Uploaded Signature PNG\n"
                        f"- Status: PENDING REVIEW\n\n"
                        f"Our NOC / Legal team has received your signed agreement and will review it promptly."
                    ),
                    {"submission_id": cur.lastrowid, "asn": asn, "target_url": "/contracts"},
                    extra_recipients=[urow["email"]] if "@" in (urow.get("email") or "") else None,
                )
            except Exception:
                pass
            return {"ok": True, "submission_id": cur.lastrowid, "status": "pending", "filename": fname}
        finally:
            conn.close()

    @r.post("/contracts/submit")
    async def member_submit_signed_contract(
        asn: int = Form(...),
        file: UploadFile = File(...),
        request: Request = None,
        user=Depends(require_user),
    ):
        content = await file.read()
        if not content or len(content) > 15 * 1024 * 1024:
            raise HTTPException(400, "Signed PDF must be between 1 byte and 15 MB.")
        if not content.startswith(b"%PDF-"):
            raise HTTPException(400, "Uploaded file must be a valid PDF document.")

        uid = int(user["sub"])
        conn = get_conn()
        try:
            urow = dict(conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            if user.get("role") not in ("admin", "superadmin"):
                try:
                    verified_asns = [int(a) for a in json.loads(urow.get("peeringdb_asns") or "[]")]
                except Exception:
                    verified_asns = []
                if verified_asns and int(asn) not in verified_asns:
                    raise HTTPException(403, f"AS{asn} is not verified on your account.")

            ts = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
            fname = f"signed-u{uid}-as{asn}-{ts}.pdf"
            (contracts_dir / fname).write_bytes(content)

            s = get_settings_dict(conn)
            verification = verify_pdf_signatures(content)
            doc_sha256 = str(verification.get("document_sha256") or "")
            is_external_pades = bool(verification.get("has_digital_signatures") and verification.get("all_intact"))
            signing_method = "external_pades" if is_external_pades else "wet_pdf"
            detected_fw = ""
            sig_uid = ""
            if is_external_pades:
                sig_uid = _make_signature_uid()
                for sig_item in verification.get("signatures") or []:
                    tsp = sig_item.get("recognized_tsp") or {}
                    if tsp.get("framework"):
                        detected_fw = str(tsp["framework"])
                        break
                if not detected_fw:
                    detected_fw = str(s.get("digital_signature_default_framework") or "EU-eIDAS")

            sig_meta_payload = {
                "signing_method": signing_method,
                "legal_framework": detected_fw,
                "signature_uid": sig_uid,
                "pades_signed": is_external_pades,
                "verification": verification,
            }

            cur = conn.execute(
                """INSERT INTO contract_submissions (
                       user_id, asn, status, signed_pdf_filename,
                       member_snapshot_json, ixp_snapshot_json,
                       signing_method, legal_framework, signature_uid, document_sha256, digital_sig_meta_json
                   ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    uid,
                    int(asn),
                    fname,
                    json.dumps({"email": urow["email"], "company_name": urow.get("company_name"), "legal_tax_id": urow.get("legal_tax_id")}),
                    json.dumps({"ixp_legal_name": s.get("ixp_legal_name"), "ixp_shortname": s.get("ixp_shortname")}),
                    signing_method,
                    detected_fw,
                    sig_uid,
                    doc_sha256,
                    json.dumps(sig_meta_payload, ensure_ascii=False),
                ),
            )
            sub_id = int(cur.lastrowid)

            if is_external_pades and sig_uid:
                sigs = verification.get("signatures") or []
                primary_sig = sigs[-1] if sigs else {}
                _insert_signature_record(
                    conn,
                    signature_uid=sig_uid,
                    submission_id=sub_id,
                    user_id=uid,
                    asn=int(asn),
                    legal_framework=detected_fw,
                    country_code=str(primary_sig.get("signer_country") or ""),
                    signing_method="external_pades",
                    signer_name=str(primary_sig.get("signer_cn") or urow.get("legal_signatory_name") or urow.get("full_name") or ""),
                    signer_title=str(urow.get("legal_signatory_title") or "Authorized Signatory"),
                    signer_email=str(urow.get("email") or primary_sig.get("signer_email") or ""),
                    signer_org=str(primary_sig.get("signer_org") or urow.get("company_name") or f"AS{asn}"),
                    signer_ip=_client_ip(request),
                    signer_user_agent=(request.headers.get("user-agent") or "")[:240] if request else "",
                    consent_accepted=True,
                    otp_verified=False,
                    document_sha256=doc_sha256,
                    pades_signed=True,
                    verification=verification,
                    executed_at=_utc_now_iso(),
                )

            audit_suffix = f" [External PAdES Verified: {len(verification.get('signatures') or [])} sig(s), UID={sig_uid}]" if is_external_pades else ""
            record_audit(conn, user.get("email", ""), user.get("role", "member"), "contract.submit", "contract", str(sub_id), f"Uploaded signed Interconnection Agreement for AS{asn}{audit_suffix}")
            conn.commit()
            try:
                emit_notification(
                    conn,
                    "contract",
                    "info",
                    f"Signed Interconnection Agreement Received (AS{asn})",
                    (
                        f"1. Agreement Submission:\n"
                        f"- Submission ID: #{sub_id}\n"
                        f"- ASN: AS{asn}\n"
                        f"- Organization: {urow.get('company_name') or urow.get('full_name') or urow['email']}\n"
                        f"- Signing Method: {'External Cryptographic PAdES / e-Signature (Verified Intact)' if is_external_pades else 'Signed PDF Upload'}\n"
                        + (f"- Execution UID: {sig_uid}\n" if sig_uid else "")
                        + f"- SHA-256: {doc_sha256}\n"
                        f"- Status: PENDING REVIEW\n\n"
                        f"Our NOC / Legal team has received your signed agreement and will review it promptly."
                    ),
                    {"submission_id": sub_id, "asn": int(asn), "signing_method": signing_method, "target_url": "/contracts"},
                    extra_recipients=[urow["email"]] if "@" in (urow.get("email") or "") else None,
                )
            except Exception:
                pass
            return {
                "ok": True,
                "submission_id": sub_id,
                "status": "pending",
                "filename": fname,
                "signing_method": signing_method,
                "legal_framework": detected_fw,
                "signature_uid": sig_uid,
                "document_sha256": doc_sha256,
                "digital_signature_verification": verification,
            }
        finally:
            conn.close()

    @r.get("/contracts/submission/{sub_id}/pdf")
    def download_signed_contract(sub_id: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM contract_submissions WHERE id=?", (sub_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Contract submission not found.")
            if int(row["user_id"]) != int(user["sub"]) and user.get("role") not in ("admin", "superadmin", "staff"):
                raise HTTPException(403, "Forbidden.")
            fpath = contracts_dir / row["signed_pdf_filename"]
            if not fpath.is_file():
                raise HTTPException(404, "Signed PDF file missing on disk.")
            return FileResponse(str(fpath), media_type="application/pdf", filename=row["signed_pdf_filename"])
        finally:
            conn.close()

    # Admin Contract Studio & Approval Queue
    @r.get("/admin/contracts/config")
    def admin_get_contract_config(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            missing_ixp = [
                k for k in ("ixp_legal_name", "ixp_tax_id", "ixp_registered_address", "ixp_signatory_name")
                if not str(s.get(k) or "").strip()
            ]
            sig_path = _operator_signature_path()
            has_op_sig = sig_path.is_file()
            return {
                "config": {
                    "contract_required": bool(s.get("contract_required", False)),
                    "contract_pdf_style": s.get("contract_pdf_style") or "theme",
                    "contract_title": s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                    "contract_subtitle": s.get("contract_subtitle") or "Operating and Participation Rules",
                    "contract_body": s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                    "ixp_legal_name": s.get("ixp_legal_name") or "",
                    "ixp_tax_id": s.get("ixp_tax_id") or "",
                    "ixp_registered_address": s.get("ixp_registered_address") or "",
                    "ixp_signatory_name": s.get("ixp_signatory_name") or "",
                    "ixp_signatory_title": s.get("ixp_signatory_title") or "Exchange Director",
                    "ixp_jurisdiction": s.get("ixp_jurisdiction") or "European Union / Local Jurisdiction",
                },
                "missing_ixp_fields": missing_ixp,
                "variables": CONTRACT_VARIABLES,
                "has_operator_signature": has_op_sig,
                "operator_signature_url": "/api/v1/admin/contracts/operator-signature" if has_op_sig else "",
                "operator_signature_updated_at": _file_mtime_utc(sig_path) if has_op_sig else "",
            }
        finally:
            conn.close()

    @r.get("/admin/contracts/operator-signature")
    def admin_get_operator_signature(admin=Depends(require_admin)):
        sig_path = _operator_signature_path()
        if not sig_path.is_file():
            raise HTTPException(404, "No operator signature image configured on this instance.")
        return FileResponse(str(sig_path), media_type="image/png", headers={"Cache-Control": "no-store"})

    @r.post("/admin/contracts/operator-signature")
    async def admin_upload_operator_signature(
        file: UploadFile = File(...),
        admin=Depends(require_admin),
    ):
        content = await file.read()
        sig_path = _operator_signature_path()
        _validate_and_save_png_signature(content, sig_path)
        conn = get_conn()
        try:
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "contract.operator_signature.upload",
                "settings",
                "operator_signature",
                f"Uploaded exchange operator PNG signature ({len(content)} bytes)",
            )
            conn.commit()
        finally:
            conn.close()
        return {
            "ok": True,
            "has_operator_signature": True,
            "size_bytes": len(content),
            "operator_signature_url": "/api/v1/admin/contracts/operator-signature",
            "operator_signature_updated_at": _file_mtime_utc(sig_path),
        }

    @r.delete("/admin/contracts/operator-signature")
    def admin_delete_operator_signature(admin=Depends(require_admin)):
        sig_path = _operator_signature_path()
        removed = False
        if sig_path.is_file():
            sig_path.unlink()
            removed = True
        conn = get_conn()
        try:
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "contract.operator_signature.delete",
                "settings",
                "operator_signature",
                "Removed exchange operator PNG signature",
            )
            conn.commit()
        finally:
            conn.close()
        return {"ok": True, "removed": removed, "has_operator_signature": False}

    @r.put("/admin/contracts/config")
    def admin_update_contract_config(body: ContractConfigIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            updates = body.model_dump(exclude_none=True)
            for k, v in updates.items():
                set_setting(conn, k, v)
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "contract.config.update", "settings", "contracts", f"Updated contract settings ({', '.join(updates.keys())})")
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.get("/admin/contracts/submissions")
    def admin_list_contract_submissions(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            rows = conn.execute(
                """SELECT cs.*, u.full_name, u.email, u.company_name
                   FROM contract_submissions cs
                   LEFT JOIN users u ON u.id = cs.user_id
                   ORDER BY cs.id DESC LIMIT 200"""
            ).fetchall()
            return {"submissions": [dict(x) for x in rows]}
        finally:
            conn.close()

    @r.post("/admin/contracts/submissions/{sub_id}/review")
    def admin_review_contract(sub_id: int, body: ContractReviewIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM contract_submissions WHERE id=?", (sub_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Submission not found.")
            new_status = "approved" if body.decision == "approve" else "rejected"
            approved_at = _utc_now() if new_status == "approved" else ""
            conn.execute(
                "UPDATE contract_submissions SET status=?, reviewer_email=?, reviewer_note=?, approved_at=? WHERE id=?",
                (new_status, admin.get("email", "admin"), body.note.strip(), approved_at, sub_id),
            )
            port_activated = False
            if new_status == "approved" and body.activate_member_port:
                cur = conn.execute("UPDATE members SET status='active' WHERE asn=?", (int(row["asn"]),))
                port_activated = cur.rowcount > 0
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                f"contract.{new_status}",
                "contract",
                str(sub_id),
                f"{new_status.upper()} signed Interconnection Agreement for AS{row['asn']}" + (" & activated IX port" if port_activated else ""),
            )
            conn.commit()
            try:
                urow = conn.execute("SELECT email, full_name FROM users WHERE id=?", (row["user_id"],)).fetchone()
                u_email = urow["email"] if urow else ""
                emit_notification(
                    conn,
                    "contract",
                    "success" if new_status == "approved" else "warning",
                    f"Interconnection Agreement {new_status.upper()} (AS{row['asn']})",
                    (
                        f"1. Agreement Review Decision:\n"
                        f"- Submission ID: #{sub_id}\n"
                        f"- ASN: AS{row['asn']}\n"
                        f"- Decision: {new_status.upper()}\n"
                        f"- IX Port Activated: {'Yes' if port_activated else 'Pending / Unchanged'}\n"
                        + (f"- Reviewer Note: {body.note.strip()}\n" if body.note.strip() else "")
                    ),
                    {"submission_id": sub_id, "asn": int(row["asn"]), "status": new_status, "target_url": "/contracts"},
                    extra_recipients=[u_email] if "@" in (u_email or "") else None,
                )
            except Exception:
                pass
            return {"ok": True, "status": new_status, "port_activated": port_activated}
        finally:
            conn.close()

    class AdminSendContractIn(BaseModel):
        asn: int = Field(..., ge=1)
        to_email: str = ""
        custom_clause: str = ""
        custom_note: str = ""

    def _build_admin_asn_pdf(conn, asn: int, custom_clause: str = "") -> tuple[bytes, str, dict[str, Any], Optional[dict[str, Any]]]:
        s = get_settings_dict(conn)
        mrow = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (int(asn),)).fetchone()
        md = dict(mrow) if mrow else None
        urow_raw = conn.execute(
            "SELECT * FROM users WHERE active_asn=? OR peeringdb_asns LIKE ? ORDER BY id ASC LIMIT 1",
            (int(asn), f"%{int(asn)}%"),
        ).fetchone()
        ud = dict(urow_raw) if urow_raw else {
            "email": (md or {}).get("noc_email") or "",
            "full_name": (md or {}).get("name") or f"AS{asn}",
            "company_name": (md or {}).get("name") or f"AS{asn}",
            "company_logo_url": "",
        }
        variables = _build_contract_vars(s, ud, md, int(asn))
        body_text = s.get("contract_body") or DEFAULT_AGREEMENT_BODY
        clause = (custom_clause or "").strip()
        if clause:
            body_text = body_text.rstrip() + f"\n\n14. SPECIAL MEMBER ADDENDUM (AS{int(asn)})\n{clause}\n"
        pdf_bytes = _generate_agreement_pdf(
            s,
            variables,
            s.get("contract_title") or "INTERCONNECTION AGREEMENT",
            s.get("contract_subtitle") or "Operating and Participation Rules",
            body_text,
            s.get("contract_pdf_style") or "theme",
            member_logo_url=ud.get("company_logo_url") or "",
        )
        pdf_bytes = seal_pdf_with_operator_if_configured(
            pdf_bytes,
            s,
            reason=f"{s.get('ixp_shortname') or 'OpenIX'} Interconnection Agreement (AS{int(asn)})",
        )
        fname = f"{re.sub(r'[^A-Za-z0-9_-]+', '', s.get('ixp_shortname') or 'OpenIX')}-Agreement-AS{asn}.pdf"
        return pdf_bytes, fname, s, md

    @r.get("/admin/contracts/pdf-for-asn")
    def admin_download_contract_for_asn(
        asn: int = Query(..., ge=1),
        custom_clause: str = Query(default=""),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            pdf_bytes, fname, _, _ = _build_admin_asn_pdf(conn, int(asn), custom_clause)
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={"Content-Disposition": f'attachment; filename="{fname}"'},
            )
        finally:
            conn.close()

    @r.post("/admin/contracts/send-for-asn")
    def admin_send_contract_for_asn(body: AdminSendContractIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            pdf_bytes, fname, s, md = _build_admin_asn_pdf(conn, int(body.asn), body.custom_clause)
            target_email = (body.to_email or (md or {}).get("noc_email") or "").strip()
            if "@" not in target_email:
                raise HTTPException(400, f"No valid recipient email provided or found on AS{body.asn}.")
            portal_base = (s.get("website") or "").strip().rstrip("/") or "https://ver-ix.com"
            emit_notification(
                conn,
                "contract",
                "info",
                f"Interconnection Agreement Ready for Signature (AS{int(body.asn)})",
                (
                    f"1. Agreement Package:\n"
                    f"- ASN: AS{int(body.asn)}\n"
                    f"- Participant: {(md or {}).get('name') or f'AS{int(body.asn)}'}\n"
                    f"- Document: {fname}\n"
                    f"- Custom Addendum Included: {'Yes' if body.custom_clause.strip() else 'Standard Agreement'}\n\n"
                    f"2. Next Steps:\n"
                    f"- Sign into {portal_base}/contracts to download, sign, and upload your executed agreement.\n"
                    + (f"- Note from NOC: {body.custom_note.strip()}\n" if body.custom_note.strip() else "")
                ),
                {"asn": int(body.asn), "filename": fname, "target_url": "/contracts"},
                extra_recipients=[target_email],
            )
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "contract.send_asn", "contract", str(body.asn), f"Sent pre-filled agreement ({fname}) to {target_email}")
            conn.commit()
            return {"ok": True, "asn": int(body.asn), "filename": fname, "pdf_bytes": len(pdf_bytes), "recipient": target_email}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # Automated Letter of Authorization (LOA) PDF Generator
    # -----------------------------------------------------------------------
    def _lookup_facility_for_panel(conn, fac_name: str) -> Optional[dict[str, Any]]:
        fn = (fac_name or "").strip().lower()
        if not fn:
            return None
        row = conn.execute(
            "SELECT * FROM facilities WHERE LOWER(TRIM(name))=? OR LOWER(TRIM(shortname))=? LIMIT 1",
            (fn, fn),
        ).fetchone()
        return dict(row) if row else None

    @r.post("/patch-panels/{panel_id}/loa-pdf")
    def admin_generate_loa_pdf(
        panel_id: int,
        body: Optional[LoaGenerateIn] = None,
        user=Depends(require_user),
    ):
        if user.get("role") not in ("admin", "superadmin", "staff"):
            raise HTTPException(403, "Administrator or staff privileges required.")
        overrides = body.model_dump(exclude_none=True) if body else {}
        conn = get_conn()
        try:
            prow = conn.execute("SELECT * FROM patch_panels WHERE id=?", (panel_id,)).fetchone()
            if not prow:
                raise HTTPException(404, f"Patch panel record id={panel_id} not found.")
            panel = dict(prow)
            s = get_settings_dict(conn)

            member: Optional[dict[str, Any]] = None
            if panel.get("member_id"):
                mrow = conn.execute("SELECT * FROM members WHERE id=?", (int(panel["member_id"]),)).fetchone()
                if mrow:
                    member = dict(mrow)

            facility = _lookup_facility_for_panel(conn, panel.get("facility") or "")

            existing_ref = (panel.get("loa_ref") or "").strip()
            loa_ref = str(overrides.get("loa_ref") or existing_ref or _make_default_loa_ref(panel, s)).strip()
            overrides["loa_ref"] = loa_ref

            if not existing_ref:
                now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
                conn.execute(
                    "UPDATE patch_panels SET loa_ref=?, updated_at=? WHERE id=?",
                    (loa_ref, now_iso, panel_id),
                )
                panel["loa_ref"] = loa_ref

            record_audit(
                conn,
                user.get("email", "admin"),
                user.get("role", "admin"),
                "loa.generate",
                "patch_panel",
                str(panel_id),
                f"Generated LOA PDF ({loa_ref}) for {panel.get('facility', '')} {panel.get('panel_name', '')}:{panel.get('port_label', '')}",
            )
            conn.commit()

            pdf_bytes = generate_loa_pdf(panel, member, facility, s, overrides)
            safe_ref = re.sub(r"[^A-Za-z0-9._-]+", "-", loa_ref) or f"LOA-{panel_id}"
            fname = f"{safe_ref}.pdf"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f'inline; filename="{fname}"',
                    "X-LOA-Ref": loa_ref,
                },
            )
        finally:
            conn.close()

    @r.get("/contracts/loa/my-pdf")
    def member_download_my_loa_pdf(
        asn: Optional[int] = Query(default=None, ge=1),
        panel_id: Optional[int] = Query(default=None, ge=1),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            urow_raw = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not urow_raw:
                raise HTTPException(404, "User account not found.")
            urow = dict(urow_raw)
            role = (user.get("role") or "").lower()

            verified_asns: list[int] = []
            if urow.get("active_asn"):
                try:
                    if int(urow["active_asn"]) > 0:
                        verified_asns.append(int(urow["active_asn"]))
                except (TypeError, ValueError):
                    pass
            try:
                for a in json.loads(urow.get("peeringdb_asns") or "[]"):
                    ai = int(a)
                    if ai > 0 and ai not in verified_asns:
                        verified_asns.append(ai)
            except Exception:
                pass

            candidate_members: list[dict[str, Any]] = []
            if asn is not None:
                if role not in ("admin", "superadmin", "staff") and verified_asns and int(asn) not in verified_asns:
                    raise HTTPException(403, f"AS{asn} is not verified on your account.")
                mrow = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (int(asn),)).fetchone()
                if mrow:
                    candidate_members.append(dict(mrow))
            else:
                if verified_asns:
                    placeholders = ",".join("?" for _ in verified_asns)
                    mrows = conn.execute(
                        f"SELECT * FROM members WHERE asn IN ({placeholders}) ORDER BY id ASC",
                        verified_asns,
                    ).fetchall()
                    # Preserve active_asn preference order
                    by_asn = {int(r["asn"]): dict(r) for r in mrows}
                    for a in verified_asns:
                        if a in by_asn:
                            candidate_members.append(by_asn[a])
                if not candidate_members and (urow.get("email") or "").strip():
                    mrows = conn.execute(
                        "SELECT * FROM members WHERE LOWER(TRIM(noc_email))=LOWER(TRIM(?)) ORDER BY id ASC",
                        (urow["email"],),
                    ).fetchall()
                    candidate_members.extend(dict(r) for r in mrows)

            if not candidate_members:
                raise HTTPException(
                    404,
                    "No cross-connect patch panel is currently assigned to your ASN. Please contact Exchange NOC.",
                )

            member_by_id = {int(m["id"]): m for m in candidate_members}
            m_ids = list(member_by_id.keys())
            placeholders = ",".join("?" for _ in m_ids)
            query_params: list[Any] = list(m_ids)
            extra_filter = ""
            if panel_id is not None:
                extra_filter = " AND id = ?"
                query_params.append(int(panel_id))

            prow = conn.execute(
                f"""SELECT * FROM patch_panels
                    WHERE member_id IN ({placeholders}){extra_filter}
                    ORDER BY CASE WHEN LOWER(status)='connected' THEN 0 ELSE 1 END, id DESC
                    LIMIT 1""",
                query_params,
            ).fetchone()
            if not prow:
                raise HTTPException(
                    404,
                    "No cross-connect patch panel has been assigned to your ASN yet. Please contact Exchange NOC to provision your demarcation port.",
                )

            panel = dict(prow)
            member = member_by_id.get(int(panel["member_id"])) if panel.get("member_id") else candidate_members[0]
            s = get_settings_dict(conn)
            facility = _lookup_facility_for_panel(conn, panel.get("facility") or "")

            existing_ref = (panel.get("loa_ref") or "").strip()
            loa_ref = existing_ref or _make_default_loa_ref(panel, s)
            if not existing_ref:
                now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
                conn.execute(
                    "UPDATE patch_panels SET loa_ref=?, updated_at=? WHERE id=?",
                    (loa_ref, now_iso, int(panel["id"])),
                )
                panel["loa_ref"] = loa_ref
                conn.commit()

            pdf_bytes = generate_loa_pdf(panel, member, facility, s, {"loa_ref": loa_ref})
            safe_ref = re.sub(r"[^A-Za-z0-9._-]+", "-", loa_ref) or f"LOA-{panel['id']}"
            fname = f"{safe_ref}.pdf"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f'inline; filename="{fname}"',
                    "X-LOA-Ref": loa_ref,
                },
            )
        finally:
            conn.close()

    attach_digital_signature_routes(
        r,
        contracts_dir,
        require_user,
        require_admin,
        _build_contract_vars,
        _generate_agreement_pdf,
    )

    return r
