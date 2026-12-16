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


def _generate_agreement_pdf(
    s: dict[str, Any],
    variables: dict[str, str],
    title: str,
    subtitle: str,
    body_text: str,
    style_mode: str = "theme",
    member_logo_url: str = "",
) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    # Register full Unicode DejaVu TrueType fonts (fixes Turkish İ, ı, ğ, ş, ö, ü, ç and all European glyphs!)
    dejavu_dir = Path("/usr/share/fonts/truetype/dejavu")
    has_dejavu = False
    if (dejavu_dir / "DejaVuSans.ttf").is_file():
        try:
            reg = pdfmetrics.getRegisteredFontNames()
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
            reg = pdfmetrics.getRegisteredFontNames()
            if "OixSans" in reg and "OixSans-Bold" in reg and "OixSans-Oblique" in reg:
                pdfmetrics.registerFontFamily(
                    "OixSans",
                    normal="OixSans",
                    bold="OixSans-Bold",
                    italic="OixSans-Oblique",
                    boldItalic="OixSans-Bold",
                )
            if "OixSerif" in reg and "OixSerif-Bold" in reg and "OixSerif-Oblique" in reg:
                pdfmetrics.registerFontFamily(
                    "OixSerif",
                    normal="OixSerif",
                    bold="OixSerif-Bold",
                    italic="OixSerif-Oblique",
                    boldItalic="OixSerif-Bold",
                )
            has_dejavu = "OixSans" in reg and "OixSans-Oblique" in reg
        except Exception:
            has_dejavu = False

    buf = io.BytesIO()
    accent = colors.HexColor("#059669" if style_mode == "theme" else "#1e293b")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    border_col = colors.HexColor("#cbd5e1")
    bg_tint = colors.HexColor("#f8fafc")

    if has_dejavu:
        reg = pdfmetrics.getRegisteredFontNames()
        use_serif = style_mode != "theme" and "OixSerif" in reg and "OixSerif-Bold" in reg and "OixSerif-Oblique" in reg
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

    sig_rows = [
        [Paragraph(f"<b>For {_h.escape(variables['ixp_shortname'])}</b>", st_cell_k), Paragraph("<b>For the Participant</b>", st_cell_k)],
        [
            Paragraph(
                f"<br/><br/>___________________________________<br/>"
                f"Name: {_h.escape(variables['ixp_signatory_name'])}<br/>"
                f"Title: {_h.escape(variables['ixp_signatory_title'])}<br/>"
                f"Date: {_h.escape(variables['date'])}<br/>"
                f"Email: {_h.escape(variables['ixp_noc_email'])}",
                st_cell_v,
            ),
            Paragraph(
                f"<br/><br/>___________________________________<br/>"
                f"Name: {_h.escape(variables['member_signatory_name'] or '_____________________')}<br/>"
                f"Title: {_h.escape(variables['member_signatory_title'] or '_____________________')}<br/>"
                f"Date: {_h.escape(variables['date'])}<br/>"
                f"ASN: {_h.escape(variables['member_asn'])}",
                st_cell_v,
            ),
        ],
    ]
    t3 = Table(sig_rows, colWidths=[85 * mm, 85 * mm])
    t3.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 4)]))
    story.append(t3)

    doc.build(story, onFirstPage=_on_page, onLaterPages=_on_page)
    return buf.getvalue()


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
                    "SELECT id, asn, status, signed_pdf_filename, reviewer_note, approved_at, created_at FROM contract_submissions WHERE user_id=? ORDER BY id DESC",
                    (uid,),
                ).fetchall()
            ]
            return {
                "contract_required": bool(s.get("contract_required", False)),
                "contract_title": s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                "contract_subtitle": s.get("contract_subtitle") or "Operating and Participation Rules",
                "pdf_style": s.get("contract_pdf_style") or "theme",
                "asns": asns,
                "active_asn": urow.get("active_asn"),
                "missing_member_fields": missing_member_fields,
                "submissions": subs,
            }
        finally:
            conn.close()

    @r.get("/contracts/preview-pdf")
    def member_preview_contract_pdf(asn: int = Query(..., ge=1), user=Depends(require_user)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            uid = int(user["sub"])
            urow = dict(conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            mrow = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (int(asn),)).fetchone()
            variables = _build_contract_vars(s, urow, dict(mrow) if mrow else None, int(asn))
            pdf_bytes = _generate_agreement_pdf(
                s,
                variables,
                s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                s.get("contract_subtitle") or "Operating and Participation Rules",
                s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                s.get("contract_pdf_style") or "theme",
                member_logo_url=urow.get("company_logo_url") or "",
            )
            fname = f"{re.sub(r'[^A-Za-z0-9_-]+', '', s.get('ixp_shortname') or 'OpenIX')}-Agreement-AS{asn}.pdf"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={"Content-Disposition": f'inline; filename="{fname}"'},
            )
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
            cur = conn.execute(
                """INSERT INTO contract_submissions (user_id, asn, status, signed_pdf_filename, member_snapshot_json, ixp_snapshot_json)
                   VALUES (?, ?, 'pending', ?, ?, ?)""",
                (
                    uid,
                    int(asn),
                    fname,
                    json.dumps({"email": urow["email"], "company_name": urow.get("company_name"), "legal_tax_id": urow.get("legal_tax_id")}),
                    json.dumps({"ixp_legal_name": s.get("ixp_legal_name"), "ixp_shortname": s.get("ixp_shortname")}),
                ),
            )
            record_audit(conn, user.get("email", ""), user.get("role", "member"), "contract.submit", "contract", str(cur.lastrowid), f"Uploaded signed Interconnection Agreement for AS{asn}")
            conn.commit()
            return {"ok": True, "submission_id": cur.lastrowid, "status": "pending", "filename": fname}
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
            }
        finally:
            conn.close()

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
            return {"ok": True, "status": new_status, "port_activated": port_activated}
        finally:
            conn.close()

    return r
