#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Enterprise OpenIX API Router:
- CAPTCHA & Adaptive Flood Protection
- User & Corporate Profile, Avatar/Company Logo Upload, Multi-ASN Switcher
- Admin Announcements (with per-page targeting)
- Live Support Ticket System (ASN + Category + Real-Time Chat)
- Fast Network Tools (RPKI ROA, RDAP/WHOIS, DNS/rDNS, CIDR Calculator)
- API Keys Management
- Professional Email Broadcast (Preview -> Send)
- AI Assistant (Operational Reports & Announcement Drafting)
- Legal & Peering Anti-Spam Policies
"""
import datetime
import hashlib
import ipaddress
import json
import re
import secrets
from pathlib import Path
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from database import DATA_DIR, get_conn, get_settings_dict, record_audit
from network_tools import cidr_calculate, dns_rdns_lookup, rdap_lookup, rpki_validate
from notifier import emit_notification, render_email_template, send_mail_with_settings
from ticket_workflow import (
    TICKET_STATUS_PATTERN,
    assign_ticket_core,
    create_ticket_commercial_action_core,
    delete_ticket_core,
    enrich_ticket_row,
    ensure_ticket_workflow_schema,
)
from security_guard import generate_captcha, verify_captcha

router = APIRouter(prefix="/api/v1", tags=["enterprise"])


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def build_enterprise_router(require_user, require_admin) -> APIRouter:
    r = APIRouter(prefix="/api/v1")

    # -----------------------------------------------------------------------
    # 1. Security & Built-in SVG CAPTCHA
    # -----------------------------------------------------------------------
    @r.get("/security/captcha")
    def get_captcha():
        return generate_captcha()

    # -----------------------------------------------------------------------
    # 2. User & Corporate Profile + Multi-ASN + Avatar/Company Logo Upload
    # -----------------------------------------------------------------------
    # 2. Personal & Corporate Profile + Public Network Card + Rich Media (GIF/MP4/Image)
    # -----------------------------------------------------------------------
    def _ensure_profile_card_columns():
        conn = get_conn()
        try:
            existing = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
            migrations = [
                ("public_profile_enabled", "INTEGER DEFAULT 0"),
                ("public_slug", "TEXT DEFAULT ''"),
                ("cover_media_url", "TEXT DEFAULT ''"),
                ("cover_media_type", "TEXT DEFAULT 'image'"),
                ("profile_bio", "TEXT DEFAULT ''"),
                ("profile_tagline", "TEXT DEFAULT ''"),
                ("profile_website", "TEXT DEFAULT ''"),
                ("profile_location", "TEXT DEFAULT ''"),
                ("profile_visibility_json", "TEXT DEFAULT '{}'"),
                ("company_logo_dark_url", "TEXT DEFAULT ''"),
                ("legal_tax_id", "TEXT DEFAULT ''"),
                ("legal_address", "TEXT DEFAULT ''"),
                ("legal_signatory_name", "TEXT DEFAULT ''"),
                ("legal_signatory_title", "TEXT DEFAULT ''"),
                ("as_set", "TEXT DEFAULT ''"),
                ("email_2fa_enabled", "INTEGER DEFAULT 0"),
                ("contact_details_json", "TEXT DEFAULT '{}'"),
                ("social_links_json", "TEXT DEFAULT '{}'"),
                ("ix_connections_json", "TEXT DEFAULT '[]'"),
            ]
            for col, spec in migrations:
                if col not in existing:
                    conn.execute(f"ALTER TABLE users ADD COLUMN {col} {spec}")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS ticket_attachments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ticket_id INTEGER NOT NULL,
                    uploader_id INTEGER NOT NULL,
                    uploader_name TEXT DEFAULT '',
                    original_filename TEXT NOT NULL,
                    stored_filename TEXT NOT NULL,
                    mime_type TEXT NOT NULL,
                    size_bytes INTEGER DEFAULT 0,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS email_2fa_codes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    code_hash TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    used INTEGER DEFAULT 0,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS asn_verifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    asn INTEGER NOT NULL,
                    target_email TEXT NOT NULL,
                    code_hash TEXT NOT NULL,
                    attempts INTEGER DEFAULT 0,
                    expires_at TEXT NOT NULL,
                    verified_at TEXT DEFAULT '',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )"""
            )
            conn.commit()
        finally:
            conn.close()

    _ensure_profile_card_columns()

    DEFAULT_PROFILE_VISIBILITY = {
        "show_cover": True,
        "show_avatar": True,
        "show_company_logo": True,
        "show_bio": True,
        "show_asns": True,
        "show_traffic_graph": True,
        "show_peering_info": True,
        # Contact & social visibility default to HIDDEN per privacy-by-default requirement
        "show_contact_email": False,
        "show_noc_email": False,
        "show_peering_email": False,
        "show_abuse_email": False,
        "show_phone": False,
        "show_website": False,
        "show_looking_glass": False,
        "show_social_links": False,
        "show_location": True,
        # IX connections section visible by default (local VER-IX entry active/visible)
        "show_ix_connections": True,
        "show_posts": True,
    }

    DEFAULT_CONTACT_DETAILS = {
        "noc_email": "",
        "peering_email": "",
        "abuse_email": "",
        "phone": "",
        "looking_glass_url": "",
    }

    DEFAULT_SOCIAL_LINKS = {
        "linkedin": "",
        "x": "",
        "github": "",
        "telegram": "",
        "instagram": "",
        "youtube": "",
        "discord": "",
    }

    def _safe_http_url(val: str) -> str:
        v = (val or "").strip()[:300]
        if not v:
            return ""
        if re.match(r"^https?://", v, re.IGNORECASE):
            return v
        return f"https://{v}"

    def _build_local_ix_connection(conn, s: dict[str, Any], active_asn: Optional[int]) -> Optional[dict[str, Any]]:
        if not active_asn:
            return None
        mrow = conn.execute(
            """SELECT asn, name, shortname, ipv4, ipv6, port_speed_mbps, rs_client, country, status
               FROM members WHERE asn=? LIMIT 1""",
            (int(active_asn),),
        ).fetchone()
        if not mrow:
            return None
        ix_name = (s.get("ixp_shortname") or s.get("ixp_name") or "VER-IX").strip()
        return {
            "id": f"local-ix-{active_asn}",
            "name": ix_name,
            "full_name": (s.get("ixp_name") or ix_name).strip(),
            "asn": int(mrow["asn"]),
            "ipv4": mrow["ipv4"] or "",
            "ipv6": mrow["ipv6"] or "",
            "speed_mbps": int(mrow["port_speed_mbps"] or 0),
            "rs_client": bool(mrow["rs_client"]),
            "country": (s.get("country") or mrow["country"] or "").strip(),
            "is_local_ix": True,
            "visible": True,
        }

    def _merge_ix_connections(conn, s: dict[str, Any], active_asn: Optional[int], raw_json: str) -> list[dict[str, Any]]:
        try:
            saved = json.loads(raw_json or "[]")
            if not isinstance(saved, list):
                saved = []
        except Exception:
            saved = []
        out: list[dict[str, Any]] = []
        local_entry = _build_local_ix_connection(conn, s, active_asn)
        local_saved_vis = None
        for item in saved:
            if not isinstance(item, dict):
                continue
            if item.get("is_local_ix") or str(item.get("id") or "").startswith("local-ix-"):
                if "visible" in item:
                    local_saved_vis = bool(item["visible"])
                continue
            name = str(item.get("name") or "").strip()[:120]
            if not name:
                continue
            out.append({
                "id": str(item.get("id") or f"ix-{secrets.token_hex(4)}")[:40],
                "name": name,
                "full_name": str(item.get("full_name") or name).strip()[:160],
                "asn": int(item["asn"]) if str(item.get("asn") or "").isdigit() else active_asn,
                "ipv4": str(item.get("ipv4") or "").strip()[:60],
                "ipv6": str(item.get("ipv6") or "").strip()[:80],
                "speed_mbps": int(item.get("speed_mbps") or 0) if str(item.get("speed_mbps") or "0").isdigit() else 0,
                "rs_client": bool(item.get("rs_client", False)),
                "country": str(item.get("country") or "").strip()[:4].upper(),
                "is_local_ix": False,
                "visible": bool(item.get("visible", True)),
            })
        if local_entry is not None:
            if local_saved_vis is not None:
                local_entry["visible"] = local_saved_vis
            out.insert(0, local_entry)
        return out

    class ProfileUpdateIn(BaseModel):
        full_name: Optional[str] = None
        company_name: Optional[str] = None
        noc_phone: Optional[str] = None
        active_asn: Optional[int] = None
        asns: Optional[list[int]] = None
        notify_prefs: Optional[dict[str, Any]] = None
        public_profile_enabled: Optional[bool] = None
        public_slug: Optional[str] = None
        profile_bio: Optional[str] = None
        profile_tagline: Optional[str] = None
        profile_website: Optional[str] = None
        profile_location: Optional[str] = None
        profile_visibility: Optional[dict[str, bool]] = None
        contact_details: Optional[dict[str, Any]] = None
        social_links: Optional[dict[str, Any]] = None
        ix_connections: Optional[list[dict[str, Any]]] = None
        legal_tax_id: Optional[str] = None
        legal_address: Optional[str] = None
        legal_signatory_name: Optional[str] = None
        legal_signatory_title: Optional[str] = None
        as_set: Optional[str] = None
        email_2fa_enabled: Optional[bool] = None

    @r.get("/profile")
    def get_profile(user=Depends(require_user)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            row = conn.execute(
                """SELECT id, email, full_name, role, auth_provider, peeringdb_asns, totp_enabled, email_2fa_enabled,
                          avatar_url, company_name, company_logo_url, company_logo_dark_url, noc_phone, active_asn,
                          notify_prefs_json, public_profile_enabled, public_slug, cover_media_url, cover_media_type,
                          profile_bio, profile_tagline, profile_website, profile_location, profile_visibility_json,
                          contact_details_json, social_links_json, ix_connections_json,
                          legal_tax_id, legal_address, legal_signatory_name, legal_signatory_title, as_set, created_at
                   FROM users WHERE id=?""",
                (int(user["sub"]),),
            ).fetchone()
            if not row:
                raise HTTPException(404, "User not found.")
            d = dict(row)
            try:
                d["asns"] = json.loads(d.get("peeringdb_asns") or "[]")
            except Exception:
                d["asns"] = []
            try:
                d["notify_prefs"] = json.loads(d.get("notify_prefs_json") or "{}")
            except Exception:
                d["notify_prefs"] = {"email": True, "tickets": True, "announcements": True, "sound": True}
            try:
                vis = json.loads(d.get("profile_visibility_json") or "{}")
                d["profile_visibility"] = {**DEFAULT_PROFILE_VISIBILITY, **(vis if isinstance(vis, dict) else {})}
            except Exception:
                d["profile_visibility"] = dict(DEFAULT_PROFILE_VISIBILITY)
            try:
                cd = json.loads(d.get("contact_details_json") or "{}")
                d["contact_details"] = {**DEFAULT_CONTACT_DETAILS, **(cd if isinstance(cd, dict) else {})}
            except Exception:
                d["contact_details"] = dict(DEFAULT_CONTACT_DETAILS)
            if not d["contact_details"].get("phone") and d.get("noc_phone"):
                d["contact_details"]["phone"] = d["noc_phone"]
            try:
                sl = json.loads(d.get("social_links_json") or "{}")
                d["social_links"] = {**DEFAULT_SOCIAL_LINKS, **(sl if isinstance(sl, dict) else {})}
            except Exception:
                d["social_links"] = dict(DEFAULT_SOCIAL_LINKS)
            active_asn = d.get("active_asn") or (d["asns"][0] if d["asns"] else None)
            d["ix_connections"] = _merge_ix_connections(conn, s, active_asn, d.get("ix_connections_json") or "[]")
            d["public_profile_enabled"] = bool(d.get("public_profile_enabled"))
            if not (d.get("public_slug") or "").strip():
                d["public_slug"] = f"as{d['active_asn']}" if d.get("active_asn") else f"member-{d['id']}"
            d["totp_enabled"] = bool(d["totp_enabled"])
            d["email_2fa_enabled"] = bool(d.get("email_2fa_enabled"))
            return d
        finally:
            conn.close()

    @r.put("/profile")
    def update_profile(body: ProfileUpdateIn, user=Depends(require_user)):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not row:
                raise HTTPException(404, "User not found.")
            full_name = body.full_name.strip() if body.full_name is not None else row["full_name"]
            company_name = body.company_name.strip() if body.company_name is not None else row["company_name"]
            noc_phone = body.noc_phone.strip() if body.noc_phone is not None else row["noc_phone"]

            try:
                existing_asns = sorted(set(int(a) for a in json.loads(row["peeringdb_asns"] or "[]") if int(a) > 0))
            except Exception:
                existing_asns = []

            # Security: Non-admin users can only REMOVE existing ASNs or switch active_asn;
            # ADDING a new ASN requires PeeringDB OAuth sync or WHOIS 6-digit email OTP verification!
            if body.asns is not None:
                requested = sorted(set(int(a) for a in body.asns if int(a) > 0))
                if user.get("role") in ("admin", "superadmin"):
                    asns_list = requested
                else:
                    unverified_adds = [a for a in requested if a not in existing_asns]
                    if unverified_adds:
                        raise HTTPException(
                            403,
                            f"ASN(s) {', '.join('AS' + str(a) for a in unverified_adds)} must be verified via PeeringDB or WHOIS 6-digit email verification code.",
                        )
                    asns_list = requested
            else:
                asns_list = existing_asns
            asns_json = json.dumps(asns_list)

            fields_set = getattr(body, "model_fields_set", set())
            if body.asns is not None and len(asns_list) == 0:
                active_asn = None
            elif "active_asn" in fields_set:
                active_asn = body.active_asn
                if active_asn is not None:
                    if not asns_list:
                        raise HTTPException(400, "Cannot set active_asn when ASNs list is empty.")
                    if int(active_asn) not in asns_list:
                        raise HTTPException(400, "active_asn must be included in your configured ASNs.")
                    active_asn = int(active_asn)
            else:
                active_asn = row["active_asn"]
                if active_asn is not None and asns_list and int(active_asn) not in asns_list:
                    active_asn = asns_list[0]
                elif not asns_list:
                    active_asn = None

            prefs_json = json.dumps(body.notify_prefs) if body.notify_prefs is not None else row["notify_prefs_json"]
            pub_enabled = (1 if body.public_profile_enabled else 0) if body.public_profile_enabled is not None else int(row["public_profile_enabled"] or 0)
            raw_slug = body.public_slug if body.public_slug is not None else (row["public_slug"] or "")
            pub_slug = re.sub(r"[^a-z0-9-]+", "-", raw_slug.strip().lower()).strip("-")[:60]
            if not pub_slug:
                pub_slug = f"as{active_asn}" if active_asn else f"member-{uid}"
            dup = conn.execute("SELECT id FROM users WHERE LOWER(public_slug)=? AND id!=?", (pub_slug, uid)).fetchone()
            if dup:
                raise HTTPException(409, f"Public profile URL '/u/{pub_slug}' is already taken.")

            bio = body.profile_bio.strip()[:2000] if body.profile_bio is not None else (row["profile_bio"] or "")
            tagline = body.profile_tagline.strip()[:200] if body.profile_tagline is not None else (row["profile_tagline"] or "")
            website = body.profile_website.strip()[:240] if body.profile_website is not None else (row["profile_website"] or "")
            if website and not re.match(r"^https?://", website, re.IGNORECASE):
                raise HTTPException(400, "Website URL must start with http:// or https://.")
            location = body.profile_location.strip()[:120] if body.profile_location is not None else (row["profile_location"] or "")
            vis_json = (
                json.dumps({**DEFAULT_PROFILE_VISIBILITY, **body.profile_visibility})
                if body.profile_visibility is not None
                else (row["profile_visibility_json"] or json.dumps(DEFAULT_PROFILE_VISIBILITY))
            )

            legal_tax_id = body.legal_tax_id.strip()[:80] if body.legal_tax_id is not None else (row["legal_tax_id"] or "")
            legal_address = body.legal_address.strip()[:300] if body.legal_address is not None else (row["legal_address"] or "")
            legal_sig_name = body.legal_signatory_name.strip()[:120] if body.legal_signatory_name is not None else (row["legal_signatory_name"] or "")
            legal_sig_title = body.legal_signatory_title.strip()[:120] if body.legal_signatory_title is not None else (row["legal_signatory_title"] or "")
            as_set = body.as_set.strip()[:80] if body.as_set is not None else (row["as_set"] or "")
            email_2fa = (1 if body.email_2fa_enabled else 0) if body.email_2fa_enabled is not None else int(row["email_2fa_enabled"] or 0)

            if body.contact_details is not None:
                clean_cd = {
                    "noc_email": str(body.contact_details.get("noc_email") or "").strip()[:180],
                    "peering_email": str(body.contact_details.get("peering_email") or "").strip()[:180],
                    "abuse_email": str(body.contact_details.get("abuse_email") or "").strip()[:180],
                    "phone": str(body.contact_details.get("phone") or "").strip()[:60],
                    "looking_glass_url": _safe_http_url(str(body.contact_details.get("looking_glass_url") or "")),
                }
                cd_json = json.dumps(clean_cd)
            else:
                cd_json = row["contact_details_json"] if "contact_details_json" in row.keys() and row["contact_details_json"] else "{}"

            if body.social_links is not None:
                clean_sl = {}
                for k in DEFAULT_SOCIAL_LINKS.keys():
                    raw_val = str(body.social_links.get(k) or "").strip()[:300]
                    clean_sl[k] = raw_val if (not raw_val or k == "telegram" and raw_val.startswith("@")) else _safe_http_url(raw_val)
                sl_json = json.dumps(clean_sl)
            else:
                sl_json = row["social_links_json"] if "social_links_json" in row.keys() and row["social_links_json"] else "{}"

            if body.ix_connections is not None:
                clean_ix = []
                for item in body.ix_connections[:50]:
                    if not isinstance(item, dict):
                        continue
                    is_loc = bool(item.get("is_local_ix") or str(item.get("id") or "").startswith("local-ix-"))
                    name = str(item.get("name") or "").strip()[:120]
                    if not name and not is_loc:
                        continue
                    clean_ix.append({
                        "id": str(item.get("id") or f"ix-{secrets.token_hex(4)}")[:40],
                        "name": name or "VER-IX",
                        "full_name": str(item.get("full_name") or name).strip()[:160],
                        "asn": int(item["asn"]) if str(item.get("asn") or "").isdigit() else active_asn,
                        "ipv4": str(item.get("ipv4") or "").strip()[:60],
                        "ipv6": str(item.get("ipv6") or "").strip()[:80],
                        "speed_mbps": int(item.get("speed_mbps") or 0) if str(item.get("speed_mbps") or "0").isdigit() else 0,
                        "rs_client": bool(item.get("rs_client", False)),
                        "country": str(item.get("country") or "").strip()[:4].upper(),
                        "is_local_ix": is_loc,
                        "visible": bool(item.get("visible", True)),
                    })
                ix_json = json.dumps(clean_ix)
            else:
                ix_json = row["ix_connections_json"] if "ix_connections_json" in row.keys() and row["ix_connections_json"] else "[]"

            conn.execute(
                """UPDATE users
                   SET full_name=?, company_name=?, noc_phone=?, peeringdb_asns=?, active_asn=?, notify_prefs_json=?,
                       public_profile_enabled=?, public_slug=?, profile_bio=?, profile_tagline=?, profile_website=?,
                       profile_location=?, profile_visibility_json=?, contact_details_json=?, social_links_json=?,
                       ix_connections_json=?, legal_tax_id=?, legal_address=?,
                       legal_signatory_name=?, legal_signatory_title=?, as_set=?, email_2fa_enabled=?
                   WHERE id=?""",
                (full_name, company_name, noc_phone, asns_json, active_asn, prefs_json, pub_enabled, pub_slug, bio, tagline, website, location, vis_json, cd_json, sl_json, ix_json, legal_tax_id, legal_address, legal_sig_name, legal_sig_title, as_set, email_2fa, uid),
            )
            conn.commit()
            return {"ok": True, "asns": asns_list, "active_asn": active_asn, "public_slug": pub_slug}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 2b. Verified ASN Ownership (PeeringDB Check + WHOIS/RDAP 6-Digit Email OTP)
    # -----------------------------------------------------------------------
    _REGISTRY_SKIP_EMAILS = {
        "ripe-dbm@ripe.net",
        "hostmaster@arin.net",
        "db-admin@apnic.net",
        "hostmaster@apnic.net",
        "hostmaster@lacnic.net",
        "hostmaster@afrinic.net",
        "auto-dbm@ripe.net",
    }
    _EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")

    def _extract_vcard_emails(entities: list[Any], out: set[str]) -> None:
        for ent in entities or []:
            if not isinstance(ent, dict):
                continue
            vcard = ent.get("vcardArray")
            if isinstance(vcard, list) and len(vcard) >= 2 and isinstance(vcard[1], list):
                for item in vcard[1]:
                    if isinstance(item, list) and len(item) >= 4 and str(item[0]).lower() == "email":
                        val = str(item[3] or "").strip().lower()
                        if _EMAIL_RE.fullmatch(val) and val not in _REGISTRY_SKIP_EMAILS:
                            out.add(val)
            if isinstance(ent.get("entities"), list):
                _extract_vcard_emails(ent["entities"], out)

    async def _fetch_asn_whois_and_peeringdb(asn: int) -> dict[str, Any]:
        if asn < 1 or asn > 4294967295:
            raise HTTPException(400, "Invalid ASN number.")
        emails: set[str] = set()
        email_sources: dict[str, str] = {}
        org_name = ""
        country = ""
        in_peeringdb = False
        peeringdb_net_name = ""
        peeringdb_id = None

        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers={"User-Agent": "OpenIX/4.0"}) as cli:
            # 1) PeeringDB check
            try:
                pr = await cli.get(f"https://www.peeringdb.com/api/net?asn={asn}&depth=2")
                if pr.status_code == 200:
                    pdata = pr.json().get("data") or []
                    if pdata:
                        net = pdata[0]
                        in_peeringdb = True
                        peeringdb_net_name = (net.get("name") or "").strip()
                        peeringdb_id = net.get("id")
                        if not org_name:
                            org_name = peeringdb_net_name
                        for poc in net.get("poc_set") or []:
                            em = (poc.get("email") or "").strip().lower()
                            if _EMAIL_RE.fullmatch(em) and em not in _REGISTRY_SKIP_EMAILS:
                                emails.add(em)
                                email_sources.setdefault(em, f"PeeringDB ({poc.get('role') or 'POC'})")
            except Exception:
                pass

            # 2) RIPEstat WHOIS (covers RIPE, ARIN, APNIC, LACNIC, AFRINIC + linked role/person/org objects)
            try:
                wr = await cli.get(f"https://stat.ripe.net/data/whois/data.json?resource=AS{asn}")
                if wr.status_code == 200:
                    wdata = (wr.json().get("data") or {})
                    for block in (wdata.get("records") or []) + (wdata.get("irr_records") or []):
                        for kv in block or []:
                            k = str(kv.get("key") or "").lower()
                            v = str(kv.get("value") or "").strip()
                            if k in ("as-name", "org-name", "descr") and v and not org_name:
                                org_name = v
                            if k == "country" and v and not country:
                                country = v.upper()[:2]
                            if k in ("e-mail", "email", "abuse-mailbox", "notify", "upd-to", "mnt-nfy", "tech-c", "admin-c", "remarks", "org"):
                                for em in _EMAIL_RE.findall(v):
                                    eml = em.lower()
                                    if eml not in _REGISTRY_SKIP_EMAILS:
                                        emails.add(eml)
                                        email_sources.setdefault(eml, f"WHOIS ({k})")
            except Exception:
                pass

            # 3) RDAP fallback (RIPE + ARIN bootstrap)
            for rdap_url in (f"https://rdap.db.ripe.net/autnum/{asn}", f"https://rdap.arin.net/registry/autnum/{asn}"):
                if emails:
                    break
                try:
                    rr = await cli.get(rdap_url)
                    if rr.status_code == 200:
                        rj = rr.json()
                        if not org_name and rj.get("name"):
                            org_name = str(rj.get("name"))
                        if not country and rj.get("country"):
                            country = str(rj.get("country")).upper()[:2]
                        found: set[str] = set()
                        _extract_vcard_emails(rj.get("entities") or [], found)
                        for eml in found:
                            emails.add(eml)
                            email_sources.setdefault(eml, "RDAP Registry")
                except Exception:
                    pass

        sorted_emails = sorted(emails)
        return {
            "asn": asn,
            "org_name": org_name or f"AS{asn}",
            "country": country,
            "in_peeringdb": in_peeringdb,
            "peeringdb_net_name": peeringdb_net_name,
            "peeringdb_id": peeringdb_id,
            "whois_emails": [{"email": em, "source": email_sources.get(em, "WHOIS")} for em in sorted_emails],
        }

    class AsnOtpRequestIn(BaseModel):
        asn: int = Field(..., ge=1, le=4294967295)
        email: str = Field(..., min_length=5, max_length=200)

    class AsnOtpVerifyIn(BaseModel):
        asn: int = Field(..., ge=1, le=4294967295)
        code: str = Field(..., min_length=6, max_length=6)

    @r.get("/profile/asn/lookup")
    async def lookup_asn_for_verification(asn: int = Query(..., ge=1, le=4294967295), user=Depends(require_user)):
        """Inspect ASN in PeeringDB & RIR WHOIS/RDAP and list verified WHOIS emails eligible for 6-digit OTP."""
        return await _fetch_asn_whois_and_peeringdb(asn)

    @r.post("/profile/asn/request-code")
    async def request_asn_verification_code(body: AsnOtpRequestIn, request: Request, user=Depends(require_user)):
        """Send a 6-digit ownership verification code strictly to an official WHOIS/RDAP email for the ASN."""
        info = await _fetch_asn_whois_and_peeringdb(body.asn)
        allowed_emails = {x["email"].lower() for x in info["whois_emails"]}
        chosen = body.email.strip().lower()
        if chosen not in allowed_emails:
            raise HTTPException(
                400,
                "Selected email is not listed in the official WHOIS/RDAP or PeeringDB contacts for this ASN.",
            )

        uid = int(user["sub"])
        code = f"{secrets.randbelow(1_000_000):06d}"
        code_hash = hashlib.sha256(f"{uid}:{body.asn}:{code}".encode("utf-8")).hexdigest()
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        expires_at = (now_dt + datetime.timedelta(minutes=15)).strftime("%Y-%m-%d %H:%M:%S")

        conn = get_conn()
        try:
            # 45-second cooldown per user+ASN
            recent = conn.execute(
                "SELECT created_at FROM asn_verifications WHERE user_id=? AND asn=? ORDER BY id DESC LIMIT 1",
                (uid, body.asn),
            ).fetchone()
            if recent and recent["created_at"]:
                try:
                    prev_dt = datetime.datetime.strptime(recent["created_at"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
                    if (now_dt - prev_dt).total_seconds() < 45:
                        raise HTTPException(429, "Please wait 45 seconds before requesting another verification code.")
                except HTTPException:
                    raise
                except Exception:
                    pass

            conn.execute(
                """INSERT INTO asn_verifications (user_id, asn, target_email, code_hash, attempts, expires_at)
                   VALUES (?, ?, ?, ?, 0, ?)""",
                (uid, body.asn, chosen, code_hash, expires_at),
            )
            s = get_settings_dict(conn)
            conn.commit()
        finally:
            conn.close()

        ix_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX"
        subject, text_body, html_body = render_email_template(
            s,
            "security",
            {
                "title": f"AS{body.asn} Ownership Verification Code",
                "message": (
                    f"Operator {user.get('email', '')} requested to verify ownership of AS{body.asn} ({info['org_name']}) on {ix_name}.\n\n"
                    f"6-Digit Verification Code: {code}\n\n"
                    f"This code expires in 15 minutes. If you did not request this, you can safely ignore this email."
                ),
                "severity": "VERIFICATION",
                "code": code,
            },
        )
        try:
            send_mail_with_settings(
                s,
                to_email=chosen,
                subject=subject,
                body_text=text_body,
                body_html=html_body,
                include_unsubscribe=False,
            )
        except Exception as mail_exc:
            raise HTTPException(
                502,
                f"Could not deliver verification email to {chosen}: {mail_exc}",
            )
        return {
            "ok": True,
            "asn": body.asn,
            "sent_to": chosen,
            "expires_in_minutes": 15,
            "message": f"6-digit verification code sent to {chosen}.",
        }

    @r.post("/profile/asn/verify-code")
    def verify_asn_code(body: AsnOtpVerifyIn, request: Request, user=Depends(require_user)):
        """Verify the 6-digit WHOIS email OTP and bind the ASN to the operator's profile."""
        uid = int(user["sub"])
        clean_code = re.sub(r"[^0-9]", "", body.code or "")
        if len(clean_code) != 6:
            raise HTTPException(400, "Enter a valid 6-digit verification code.")

        conn = get_conn()
        try:
            vrow = conn.execute(
                """SELECT * FROM asn_verifications
                   WHERE user_id=? AND asn=? AND verified_at=''
                   ORDER BY id DESC LIMIT 1""",
                (uid, body.asn),
            ).fetchone()
            if not vrow:
                raise HTTPException(404, "No pending verification code found for this ASN. Request a new code.")
            if int(vrow["attempts"] or 0) >= 5:
                raise HTTPException(429, "Too many invalid attempts. Please request a new verification code.")

            now_dt = datetime.datetime.now(datetime.timezone.utc)
            exp_dt = datetime.datetime.strptime(vrow["expires_at"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
            if now_dt > exp_dt:
                raise HTTPException(400, "Verification code has expired. Please request a new code.")

            expected_hash = hashlib.sha256(f"{uid}:{body.asn}:{clean_code}".encode("utf-8")).hexdigest()
            if not secrets.compare_digest(expected_hash, vrow["code_hash"]):
                conn.execute("UPDATE asn_verifications SET attempts=attempts+1 WHERE id=?", (vrow["id"],))
                conn.commit()
                raise HTTPException(400, "Invalid 6-digit verification code.")

            conn.execute(
                "UPDATE asn_verifications SET verified_at=? WHERE id=?",
                (now_dt.strftime("%Y-%m-%d %H:%M:%S"), vrow["id"]),
            )
            urow = conn.execute("SELECT peeringdb_asns, active_asn FROM users WHERE id=?", (uid,)).fetchone()
            try:
                asns_list = [int(a) for a in json.loads(urow["peeringdb_asns"] or "[]") if int(a) > 0]
            except Exception:
                asns_list = []
            if body.asn not in asns_list:
                asns_list.append(body.asn)
                asns_list = sorted(set(asns_list))
            active_asn = urow["active_asn"] or body.asn
            conn.execute(
                "UPDATE users SET peeringdb_asns=?, active_asn=? WHERE id=?",
                (json.dumps(asns_list), active_asn, uid),
            )
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "profile.asn.verified",
                "asn",
                str(body.asn),
                f"Verified AS{body.asn} via WHOIS email OTP ({vrow['target_email']})",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True, "asn": body.asn, "asns": asns_list, "active_asn": active_asn}
        finally:
            conn.close()

    @r.delete("/profile/asn/{asn}")
    def remove_verified_asn(asn: int, request: Request, user=Depends(require_user)):
        """Remove an ASN from the user's operator profile."""
        uid = int(user["sub"])
        conn = get_conn()
        try:
            urow = conn.execute("SELECT peeringdb_asns, active_asn FROM users WHERE id=?", (uid,)).fetchone()
            if not urow:
                raise HTTPException(404, "User not found.")
            try:
                asns_list = [int(a) for a in json.loads(urow["peeringdb_asns"] or "[]") if int(a) > 0]
            except Exception:
                asns_list = []
            new_list = [a for a in asns_list if a != int(asn)]
            active_asn = urow["active_asn"]
            if active_asn == int(asn):
                active_asn = new_list[0] if new_list else None
            conn.execute(
                "UPDATE users SET peeringdb_asns=?, active_asn=? WHERE id=?",
                (json.dumps(new_list), active_asn, uid),
            )
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "profile.asn.remove",
                "asn",
                str(asn),
                f"Removed AS{asn} from operator profile",
                _client_ip(request),
            )
            conn.commit()
            return {"ok": True, "asns": new_list, "active_asn": active_asn}
        finally:
            conn.close()

    @r.post("/profile/upload")
    async def upload_profile_image(
        kind: str = Query("avatar", pattern="^(avatar|company_logo|company_logo_dark|cover)$"),
        file: UploadFile = File(...),
        user=Depends(require_user),
    ):
        content = await file.read()
        max_bytes = 15 * 1024 * 1024 if kind == "cover" else 5 * 1024 * 1024
        if not content or len(content) > max_bytes:
            raise HTTPException(400, f"File must be smaller than {max_bytes // (1024 * 1024)} MB.")
        ct = (file.content_type or "").lower()
        ext_map = {
            "image/png": ("png", "image"),
            "image/jpeg": ("jpg", "image"),
            "image/webp": ("webp", "image"),
            "image/gif": ("gif", "image"),
            "video/mp4": ("mp4", "video"),
        }
        if ct not in ext_map:
            raise HTTPException(400, "Supported formats: PNG, JPG, WEBP, GIF" + (", MP4" if kind == "cover" else "") + ".")
        ext, media_type = ext_map[ct]
        if ext == "mp4" and kind != "cover":
            raise HTTPException(400, "MP4 video is supported for Profile Cover banners.")
        # Magic-byte validation
        if ext == "png" and not content.startswith(b"\x89PNG"):
            raise HTTPException(400, "Invalid PNG file signature.")
        if ext == "jpg" and not content.startswith(b"\xff\xd8"):
            raise HTTPException(400, "Invalid JPEG file signature.")
        if ext == "webp" and not (len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"):
            raise HTTPException(400, "Invalid WEBP file signature.")
        if ext == "gif" and not (content.startswith(b"GIF87a") or content.startswith(b"GIF89a")):
            raise HTTPException(400, "Invalid GIF file signature.")
        if ext == "mp4" and b"ftyp" not in content[:32]:
            raise HTTPException(400, "Invalid MP4 file signature.")

        uid = int(user["sub"])
        logo_dir = DATA_DIR / "logos"
        logo_dir.mkdir(parents=True, exist_ok=True)
        fname = f"u{uid}-{kind}.{ext}"
        (logo_dir / fname).write_bytes(content)
        url = f"/api/v1/branding/{fname}?v={int(datetime.datetime.now(datetime.timezone.utc).timestamp())}"

        conn = get_conn()
        try:
            if kind == "cover":
                conn.execute("UPDATE users SET cover_media_url=?, cover_media_type=? WHERE id=?", (url, media_type, uid))
            elif kind == "company_logo_dark":
                conn.execute("UPDATE users SET company_logo_dark_url=? WHERE id=?", (url, uid))
            else:
                col = "avatar_url" if kind == "avatar" else "company_logo_url"
                conn.execute(f"UPDATE users SET {col}=? WHERE id=?", (url, uid))
            conn.commit()
            return {"ok": True, "url": url, "kind": kind, "media_type": media_type}
        finally:
            conn.close()

    @r.get("/public/profile/{slug}")
    def get_public_member_profile(slug: str):
        """Publicly accessible member network profile card (strictly respects user visibility switchers)."""
        conn = get_conn()
        try:
            clean = (slug or "").strip().lower()
            row = conn.execute(
                "SELECT * FROM users WHERE LOWER(public_slug)=? AND public_profile_enabled=1 LIMIT 1",
                (clean,),
            ).fetchone()
            if not row and re.match(r"^(?:as)?\d+$", clean):
                asn_num = int(re.sub(r"[^0-9]", "", clean))
                row = conn.execute(
                    "SELECT * FROM users WHERE active_asn=? AND public_profile_enabled=1 LIMIT 1",
                    (asn_num,),
                ).fetchone()
            if not row:
                raise HTTPException(404, "This profile is private or does not exist.")

            try:
                vis = {**DEFAULT_PROFILE_VISIBILITY, **json.loads(row["profile_visibility_json"] or "{}")}
            except Exception:
                vis = dict(DEFAULT_PROFILE_VISIBILITY)

            try:
                cd_raw = json.loads(row["contact_details_json"] or "{}") if "contact_details_json" in row.keys() else {}
                cd = {**DEFAULT_CONTACT_DETAILS, **(cd_raw if isinstance(cd_raw, dict) else {})}
            except Exception:
                cd = dict(DEFAULT_CONTACT_DETAILS)
            if not cd.get("phone") and row["noc_phone"]:
                cd["phone"] = row["noc_phone"]

            try:
                sl_raw = json.loads(row["social_links_json"] or "{}") if "social_links_json" in row.keys() else {}
                sl = {**DEFAULT_SOCIAL_LINKS, **(sl_raw if isinstance(sl_raw, dict) else {})}
            except Exception:
                sl = dict(DEFAULT_SOCIAL_LINKS)

            try:
                asns = json.loads(row["peeringdb_asns"] or "[]")
            except Exception:
                asns = []
            active_asn = row["active_asn"] or (asns[0] if asns else None)

            s = get_settings_dict(conn)
            member_info = None
            if active_asn and (vis.get("show_peering_info") or vis.get("show_traffic_graph")):
                mrow = conn.execute(
                    """SELECT asn, name, shortname, peering_policy, port_speed_mbps, rs_client,
                              rpki_status, is_manrs_member, router_vendor, router_model, status
                       FROM members WHERE asn=? LIMIT 1""",
                    (int(active_asn),),
                ).fetchone()
                if mrow:
                    member_info = dict(mrow)

            # Strictly filter contact details & social links by per-field visibility toggles (default OFF!)
            public_contact = {
                "noc_email": cd["noc_email"] if vis.get("show_noc_email") else "",
                "peering_email": cd["peering_email"] if vis.get("show_peering_email") else "",
                "abuse_email": cd["abuse_email"] if vis.get("show_abuse_email") else "",
                "phone": cd["phone"] if vis.get("show_phone") else "",
                "looking_glass_url": cd["looking_glass_url"] if vis.get("show_looking_glass") else "",
            }
            public_social = {k: v for k, v in sl.items() if v} if vis.get("show_social_links") else {}

            ix_list = []
            if vis.get("show_ix_connections", True):
                raw_ix = row["ix_connections_json"] if "ix_connections_json" in row.keys() else "[]"
                merged = _merge_ix_connections(conn, s, active_asn, raw_ix)
                ix_list = [x for x in merged if x.get("visible", True)]

            return {
                "user_id": int(row["id"]),
                "slug": row["public_slug"] or clean,
                "full_name": row["full_name"],
                "company_name": row["company_name"] or "",
                "tagline": (row["profile_tagline"] or "") if vis.get("show_bio") else "",
                "bio": (row["profile_bio"] or "") if vis.get("show_bio") else "",
                "avatar_url": (row["avatar_url"] or "") if vis.get("show_avatar") else "",
                "company_logo_url": (row["company_logo_url"] or "") if vis.get("show_company_logo") else "",
                "company_logo_dark_url": (row["company_logo_dark_url"] or "") if vis.get("show_company_logo") else "",
                "cover_media_url": (row["cover_media_url"] or "") if vis.get("show_cover") else "",
                "cover_media_type": (row["cover_media_type"] or "image") if vis.get("show_cover") else "image",
                "asns": asns if vis.get("show_asns") else [],
                "active_asn": active_asn if (vis.get("show_asns") or vis.get("show_traffic_graph")) else None,
                "contact_email": row["email"] if vis.get("show_contact_email") else "",
                "contact_details": public_contact,
                "social_links": public_social,
                "ix_connections": ix_list,
                "website": (row["profile_website"] or "") if vis.get("show_website") else "",
                "location": (row["profile_location"] or "") if vis.get("show_location") else "",
                "visibility": vis,
                "member": member_info if vis.get("show_peering_info") else None,
                "traffic_asn": active_asn if vis.get("show_traffic_graph") and member_info else None,
            }
        finally:
            conn.close()

    @r.post("/profile/delete-request")
    def request_account_deletion(user=Depends(require_user)):
        conn = get_conn()
        try:
            emit_notification(
                conn,
                "security",
                "warning",
                "Account Deletion Request (GDPR)",
                f"User {user.get('email')} requested account erasure under GDPR/Membership Policy.",
                {"user_id": user.get("sub")},
            )
            return {"ok": True, "message": "Account deletion request submitted to administrators."}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 3. Admin Announcements (with Per-Page Target Switchers)
    # -----------------------------------------------------------------------
    class AnnouncementIn(BaseModel):
        title: str = Field(..., min_length=2, max_length=160)
        body: str = Field(..., min_length=2, max_length=2000)
        severity: str = "info"  # info | warning | maintenance | critical
        target_pages: list[str] = ["all"]
        is_active: bool = True

    @r.get("/announcements")
    def list_announcements(request: Request, page: str = "", include_inactive: bool = False):
        is_admin_req = False
        if include_inactive:
            auth_h = request.headers.get("authorization", "")
            if auth_h.lower().startswith("bearer "):
                try:
                    payload = require_admin(authorization=auth_h)
                    if payload and payload.get("role") in ("admin", "superadmin", "staff"):
                        is_admin_req = True
                except Exception:
                    is_admin_req = False
        conn = get_conn()
        try:
            sql = "SELECT * FROM announcements ORDER BY id DESC" if (include_inactive and is_admin_req) else "SELECT * FROM announcements WHERE is_active=1 ORDER BY id DESC"
            rows = [dict(x) for x in conn.execute(sql).fetchall()]
            out = []
            for row in rows:
                try:
                    pages = json.loads(row.get("target_pages") or '["all"]')
                except Exception:
                    pages = ["all"]
                row["target_pages"] = pages
                row["is_active"] = bool(row["is_active"])
                if not is_admin_req:
                    row.pop("created_by", None)
                if page and "all" not in pages and page not in pages:
                    continue
                out.append(row)
            return {"items": out}
        finally:
            conn.close()

    @r.post("/announcements")
    def create_announcement(body: AnnouncementIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                "INSERT INTO announcements (title, body, severity, target_pages, is_active, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (body.title.strip(), body.body.strip(), body.severity, json.dumps(body.target_pages or ["all"]), 1 if body.is_active else 0, admin.get("email", ""), now),
            )
            conn.commit()
            return {"ok": True, "id": cur.lastrowid}
        finally:
            conn.close()

    @r.put("/announcements/{ann_id}")
    def update_announcement(ann_id: int, body: AnnouncementIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            conn.execute(
                "UPDATE announcements SET title=?, body=?, severity=?, target_pages=?, is_active=? WHERE id=?",
                (body.title.strip(), body.body.strip(), body.severity, json.dumps(body.target_pages or ["all"]), 1 if body.is_active else 0, ann_id),
            )
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.delete("/announcements/{ann_id}")
    def delete_announcement(ann_id: int, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            conn.execute("DELETE FROM announcements WHERE id=?", (ann_id,))
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 4. Live Support Ticket System (ASN Selector + Real-Time Chat)
    # -----------------------------------------------------------------------
    class TicketCreateIn(BaseModel):
        asn: Optional[int] = None
        category: str = "BGP / Peering"
        subject: str = Field(..., min_length=3, max_length=200)
        priority: str = Field("normal", pattern="^(low|normal|high|urgent|critical)$")
        message: str = Field(..., min_length=2, max_length=4000)

    class TicketReplyIn(BaseModel):
        body: str = Field(..., min_length=1, max_length=4000)

    class TicketStatusIn(BaseModel):
        status: str = Field(..., pattern=TICKET_STATUS_PATTERN)

    class TicketAssignIn(BaseModel):
        action: str = Field("claim", pattern="^(claim|reassign|add_collaborator|remove_collaborator|set_collaborators|unassign)$")
        user_id: Optional[int] = None
        staff_name: str = ""
        collaborator_ids: Optional[list[int]] = None

    class TicketCommercialActionIn(BaseModel):
        kind: str = Field("invoice", pattern="^(invoice|quote)$")
        title: str = Field(..., min_length=2, max_length=180)
        amount_major: str = ""
        amount_minor: Optional[int] = None
        currency: str = "EUR"
        tax_rate_bps: int = Field(0, ge=0, le=10000)
        due_days: int = Field(14, ge=1, le=180)
        billing_cycle: str = "monthly"
        payment_methods: Optional[list[str]] = None
        note: str = ""
        set_awaiting_payment: bool = True

    @r.get("/tickets/staff-list")
    def list_ticket_staff(user=Depends(require_user)):
        if user.get("role") not in ("admin", "staff", "superadmin"):
            raise HTTPException(403, "Staff access required.")
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT id, email, full_name, username, role FROM users WHERE role IN ('admin','staff','superadmin') ORDER BY id ASC"
            ).fetchall()
            return {"items": [dict(x) for x in rows]}
        finally:
            conn.close()

    @r.get("/tickets")
    def list_tickets(user=Depends(require_user)):
        conn = get_conn()
        try:
            ensure_ticket_workflow_schema(conn)
            if user.get("role") in ("admin", "staff", "superadmin"):
                rows = conn.execute("SELECT * FROM tickets ORDER BY updated_at DESC").fetchall()
            else:
                rows = conn.execute("SELECT * FROM tickets WHERE user_id=? ORDER BY updated_at DESC", (int(user["sub"]),)).fetchall()
            return {"items": [enrich_ticket_row(x) for x in rows]}
        finally:
            conn.close()

    @r.post("/tickets")
    def create_ticket(body: TicketCreateIn, user=Depends(require_user)):
        conn = get_conn()
        try:
            uid = int(user["sub"])
            u = conn.execute("SELECT email, full_name, role FROM users WHERE id=?", (uid,)).fetchone()
            if not u:
                raise HTTPException(404, "User not found.")
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                """INSERT INTO tickets (user_id, user_email, user_name, asn, category, subject, priority, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)""",
                (uid, u["email"], u["full_name"], body.asn, body.category, body.subject.strip(), body.priority, now, now),
            )
            tid = cur.lastrowid
            conn.execute(
                "INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (tid, uid, u["full_name"], u["role"], body.message.strip(), now),
            )
            conn.commit()
            emit_notification(
                conn,
                "ticket",
                "info",
                f"New Support Ticket #{tid}: {body.subject.strip()}",
                (
                    f"1. Ticket Details:\n"
                    f"- Ticket ID: #{tid}\n"
                    f"- Submitted By: {u['full_name']} ({u['email']})\n"
                    f"- ASN: {'AS' + str(body.asn) if body.asn else 'General'}\n"
                    f"- Category: {body.category}\n"
                    f"- Priority: {body.priority.upper()}\n\n"
                    f"2. Message:\n{body.message.strip()[:800]}"
                ),
                {"ticket_id": tid, "asn": body.asn, "target_url": "/tickets"},
                extra_recipients=[u["email"]] if "@" in (u["email"] or "") else None,
            )
            return {"ok": True, "id": tid}
        finally:
            conn.close()

    @r.get("/tickets/{ticket_id}/messages")
    def get_ticket_messages(ticket_id: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            ensure_ticket_workflow_schema(conn)
            t = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if not t:
                raise HTTPException(404, "Ticket not found.")
            if user.get("role") not in ("admin", "staff", "superadmin") and t["user_id"] != int(user["sub"]):
                raise HTTPException(403, "Access denied.")
            msgs = [dict(x) for x in conn.execute("SELECT * FROM ticket_messages WHERE ticket_id=? ORDER BY id ASC", (ticket_id,)).fetchall()]
            atts = [dict(x) for x in conn.execute("SELECT id, ticket_id, uploader_name, original_filename, mime_type, size_bytes, created_at FROM ticket_attachments WHERE ticket_id=? ORDER BY id ASC", (ticket_id,)).fetchall()]
            return {"ticket": enrich_ticket_row(t), "messages": msgs, "attachments": atts}
        finally:
            conn.close()

    @r.post("/tickets/{ticket_id}/attachments")
    async def upload_ticket_attachment(ticket_id: int, file: UploadFile = File(...), user=Depends(require_user)):
        content = await file.read()
        if not content or len(content) > 10 * 1024 * 1024:
            raise HTTPException(400, "Attachment must be between 1 byte and 10 MB.")
        ct = (file.content_type or "").lower()
        allowed = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf"}
        if ct not in allowed:
            raise HTTPException(400, "Supported ticket attachments: PNG, JPG, WEBP, and PDF.")
        ext = allowed[ct]
        if ext == "png" and not content.startswith(b"\x89PNG"):
            raise HTTPException(400, "Invalid PNG signature.")
        if ext == "jpg" and not content.startswith(b"\xff\xd8"):
            raise HTTPException(400, "Invalid JPEG signature.")
        if ext == "webp" and not (len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"):
            raise HTTPException(400, "Invalid WEBP signature.")
        if ext == "pdf" and not content.startswith(b"%PDF-"):
            raise HTTPException(400, "Invalid PDF signature.")

        conn = get_conn()
        try:
            t = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if not t:
                raise HTTPException(404, "Ticket not found.")
            uid = int(user["sub"])
            if user.get("role") not in ("admin", "staff") and t["user_id"] != uid:
                raise HTTPException(403, "Access denied.")
            u = conn.execute("SELECT full_name FROM users WHERE id=?", (uid,)).fetchone()
            att_dir = DATA_DIR / "ticket_attachments"
            att_dir.mkdir(parents=True, exist_ok=True)
            ts = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
            stored = f"t{ticket_id}-u{uid}-{ts}-{secrets.token_hex(4)}.{ext}"
            (att_dir / stored).write_bytes(content)
            orig = re.sub(r"[^A-Za-z0-9._ -]+", "_", file.filename or f"attachment.{ext}")[:120]
            cur = conn.execute(
                """INSERT INTO ticket_attachments (ticket_id, uploader_id, uploader_name, original_filename, stored_filename, mime_type, size_bytes)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (ticket_id, uid, u["full_name"] if u else user.get("email", ""), orig, stored, ct, len(content)),
            )
            conn.commit()
            return {"ok": True, "attachment": {"id": cur.lastrowid, "original_filename": orig, "mime_type": ct, "size_bytes": len(content), "url": f"/api/v1/tickets/attachments/{cur.lastrowid}"}}
        finally:
            conn.close()

    @r.get("/tickets/attachments/{att_id}")
    def download_ticket_attachment(att_id: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM ticket_attachments WHERE id=?", (att_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Attachment not found.")
            t = conn.execute("SELECT user_id FROM tickets WHERE id=?", (row["ticket_id"],)).fetchone()
            if user.get("role") not in ("admin", "staff") and (not t or t["user_id"] != int(user["sub"])):
                raise HTTPException(403, "Access denied.")
            fpath = DATA_DIR / "ticket_attachments" / row["stored_filename"]
            if not fpath.is_file():
                raise HTTPException(404, "Attachment file missing.")
            return FileResponse(str(fpath), media_type=row["mime_type"], filename=row["original_filename"])
        finally:
            conn.close()

    @r.post("/tickets/{ticket_id}/messages")
    def reply_ticket(ticket_id: int, body: TicketReplyIn, user=Depends(require_user)):
        conn = get_conn()
        try:
            t = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if not t:
                raise HTTPException(404, "Ticket not found.")
            uid = int(user["sub"])
            if user.get("role") not in ("admin", "staff") and t["user_id"] != uid:
                raise HTTPException(403, "Access denied.")
            if t["status"] == "closed":
                raise HTTPException(400, "Cannot reply to a closed ticket.")
            u = conn.execute("SELECT full_name, role FROM users WHERE id=?", (uid,)).fetchone()
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                "INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (ticket_id, uid, u["full_name"], u["role"], body.body.strip(), now),
            )
            is_operator = u["role"] in ("admin", "staff")
            new_status = "in_progress" if is_operator and t["status"] == "open" else t["status"]
            conn.execute("UPDATE tickets SET updated_at=?, status=? WHERE id=?", (now, new_status, ticket_id))
            conn.commit()
            if is_operator:
                emit_notification(
                    conn,
                    "ticket",
                    "info",
                    f"Ticket #{ticket_id} Reply: {t['subject']}",
                    (
                        f"1. Operator Reply:\n"
                        f"- Ticket ID: #{ticket_id}\n"
                        f"- Operator: {u['full_name']}\n"
                        f"- Status: {new_status.upper()}\n\n"
                        f"2. Message:\n{body.body.strip()[:1200]}"
                    ),
                    {"ticket_id": ticket_id, "user_id": t["user_id"], "target_url": "/tickets"},
                    extra_recipients=[t["user_email"]] if "@" in (t["user_email"] or "") else None,
                )
            else:
                emit_notification(
                    conn,
                    "ticket",
                    "info",
                    f"Customer Reply on Ticket #{ticket_id}: {t['subject']}",
                    (
                        f"1. Participant Reply:\n"
                        f"- Ticket ID: #{ticket_id}\n"
                        f"- Sender: {u['full_name']} ({t['user_email']})\n"
                        f"- ASN: {'AS' + str(t['asn']) if t['asn'] else 'General'}\n\n"
                        f"2. Message:\n{body.body.strip()[:1200]}"
                    ),
                    {"ticket_id": ticket_id, "user_id": t["user_id"], "target_url": "/tickets"},
                )
            return {"ok": True, "id": cur.lastrowid, "created_at": now, "status": new_status}
        finally:
            conn.close()

    @r.put("/tickets/{ticket_id}/status")
    def update_ticket_status(ticket_id: int, body: TicketStatusIn, request: Request, user=Depends(require_user)):
        conn = get_conn()
        try:
            t = conn.execute("SELECT * FROM tickets WHERE id=?", (ticket_id,)).fetchone()
            if not t:
                raise HTTPException(404, "Ticket not found.")
            if user.get("role") not in ("admin", "staff") and t["user_id"] != int(user["sub"]):
                raise HTTPException(403, "Access denied.")
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            old_status = t["status"]
            conn.execute("UPDATE tickets SET status=?, updated_at=? WHERE id=?", (body.status, now, ticket_id))
            conn.commit()
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "ticket.status",
                "ticket",
                ticket_id,
                f"Ticket #{ticket_id} ({t['subject']}) status changed: {old_status} -> {body.status}",
                _client_ip(request),
            )
            emit_notification(
                conn,
                "ticket",
                "info",
                f"Ticket #{ticket_id} Status Updated: {body.status.upper()}",
                (
                    f"1. Ticket Status Change:\n"
                    f"- Ticket ID: #{ticket_id}\n"
                    f"- Subject: {t['subject']}\n"
                    f"- Previous Status: {old_status.upper()}\n"
                    f"- New Status: {body.status.upper()}\n"
                    f"- Updated By: {user.get('email', 'NOC')}"
                ),
                {"ticket_id": ticket_id, "status": body.status, "target_url": "/tickets"},
                extra_recipients=[t["user_email"]] if "@" in (t["user_email"] or "") else None,
            )
            return {"ok": True, "status": body.status}
        finally:
            conn.close()

    @r.post("/tickets/{ticket_id}/assign")
    def assign_ticket_endpoint(ticket_id: int, body: TicketAssignIn, request: Request, user=Depends(require_user)):
        if user.get("role") not in ("admin", "staff", "superadmin"):
            raise HTTPException(403, "Only NOC staff or administrators can assign tickets.")
        conn = get_conn()
        try:
            uid = int(user["sub"])
            u = conn.execute("SELECT full_name, email, role FROM users WHERE id=?", (uid,)).fetchone()
            return assign_ticket_core(
                conn,
                ticket_id=ticket_id,
                action=body.action,
                actor_id=uid,
                actor_name=(u["full_name"] if u else user.get("email", "NOC")),
                actor_email=(u["email"] if u else user.get("email", "")),
                actor_role=(u["role"] if u else user.get("role", "admin")),
                target_user_id=body.user_id,
                target_staff_name=body.staff_name,
                collaborator_ids=body.collaborator_ids,
                ip_address=_client_ip(request),
            )
        finally:
            conn.close()

    @r.delete("/tickets/{ticket_id}")
    def delete_ticket_endpoint(ticket_id: int, request: Request, user=Depends(require_user)):
        if user.get("role") not in ("admin", "staff", "superadmin"):
            raise HTTPException(403, "Only NOC staff or administrators can delete tickets.")
        conn = get_conn()
        try:
            return delete_ticket_core(
                conn,
                ticket_id=ticket_id,
                actor_email=user.get("email", "admin"),
                actor_role=user.get("role", "admin"),
                ip_address=_client_ip(request),
            )
        finally:
            conn.close()

    @r.post("/tickets/{ticket_id}/commercial-action")
    def ticket_commercial_action_endpoint(ticket_id: int, body: TicketCommercialActionIn, request: Request, user=Depends(require_user)):
        if user.get("role") not in ("admin", "staff", "superadmin"):
            raise HTTPException(403, "Only NOC staff or administrators can issue invoices or quotes from tickets.")
        conn = get_conn()
        try:
            uid = int(user["sub"])
            u = conn.execute("SELECT full_name, email, role FROM users WHERE id=?", (uid,)).fetchone()
            return create_ticket_commercial_action_core(
                conn,
                ticket_id=ticket_id,
                kind=body.kind,
                title=body.title,
                currency=body.currency,
                actor_id=uid,
                actor_name=(u["full_name"] if u else user.get("email", "NOC")),
                actor_email=(u["email"] if u else user.get("email", "")),
                actor_role=(u["role"] if u else user.get("role", "admin")),
                amount_minor=body.amount_minor,
                amount_major=body.amount_major,
                tax_rate_bps=body.tax_rate_bps,
                due_days=body.due_days,
                billing_cycle=body.billing_cycle,
                payment_methods=body.payment_methods,
                note=body.note,
                set_awaiting_payment=body.set_awaiting_payment,
                ip_address=_client_ip(request),
            )
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 5. Fast Cached Network Tools Suite
    # -----------------------------------------------------------------------
    @r.get("/tools/rpki")
    async def tool_rpki(prefix: str = Query(""), asn: int = Query(..., ge=1), user=Depends(require_user)):
        clean_prefix = (prefix or "").strip()
        if clean_prefix:
            try:
                return await rpki_validate(clean_prefix, asn)
            except ValueError as exc:
                raise HTTPException(400, str(exc))
        # ASN-only RPKI ROA audit: fetch announced prefixes from RIPEstat and validate each prefix!
        import asyncio as _aio
        async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": "OpenIX/4.0"}) as cli:
            resp = await cli.get(f"https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS{asn}")
            if resp.status_code != 200:
                raise HTTPException(502, f"RIPEstat lookup failed (HTTP {resp.status_code}).")
            pref_list = [p.get("prefix") for p in (resp.json().get("data") or {}).get("prefixes", []) if p.get("prefix")]
        if not pref_list:
            return {
                "asn": asn,
                "prefix": f"AS{asn} (0 announced prefixes)",
                "state": "not-found",
                "source": "RIPEstat + Cloudflare RPKI",
                "prefixes": [],
            }
        sample = pref_list[:20]
        sem = _aio.Semaphore(5)

        async def _chk(px: str):
            async with sem:
                try:
                    res = await rpki_validate(px, asn)
                    vrp_list = res.get("validating_roas") or res.get("matched_vrps") or res.get("vrps") or []
                    return {"prefix": px, "state": res.get("state") or res.get("status") or "unknown", "vrps": len(vrp_list) if isinstance(vrp_list, list) else int(vrp_list or 0)}
                except Exception:
                    return {"prefix": px, "state": "unknown", "vrps": 0}

        checked = await _aio.gather(*[_chk(px) for px in sample])
        val_c = sum(1 for x in checked if str(x["state"]).lower() == "valid")
        inv_c = sum(1 for x in checked if str(x["state"]).lower().startswith("invalid"))
        overall = "invalid" if inv_c > 0 else ("valid" if val_c > 0 else "not-found")
        return {
            "asn": asn,
            "prefix": f"AS{asn} ({len(pref_list)} announced · {len(checked)} audited)",
            "state": overall,
            "source": "RIPEstat Announced Prefixes + RPKI ROA Validator",
            "valid_count": val_c,
            "invalid_count": inv_c,
            "total_announced": len(pref_list),
            "prefixes": checked,
        }

    @r.get("/tools/rdap")
    async def tool_rdap(q: str = Query(...), user=Depends(require_user)):
        try:
            return await rdap_lookup(q)
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @r.get("/tools/dns")
    async def tool_dns(target: str = Query(...), user=Depends(require_user)):
        try:
            return await dns_rdns_lookup(target)
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @r.get("/tools/cidr")
    def tool_cidr(cidr: str = Query(...), user=Depends(require_user)):
        try:
            return cidr_calculate(cidr)
        except Exception as exc:
            raise HTTPException(400, f"Invalid CIDR: {exc}")

    # -----------------------------------------------------------------------
    # 6. Scoped API Keys Management
    # -----------------------------------------------------------------------
    class ApiKeyCreateIn(BaseModel):
        name: str = Field(..., min_length=2, max_length=80)
        scopes: str = "read"

    @r.get("/api-keys")
    def list_api_keys(user=Depends(require_user)):
        conn = get_conn()
        try:
            rows = conn.execute(
                "SELECT id, name, key_prefix, scopes, last_used_at, created_at FROM api_keys WHERE user_id=? ORDER BY id DESC",
                (int(user["sub"]),),
            ).fetchall()
            return {"items": [dict(x) for x in rows]}
        finally:
            conn.close()

    @r.post("/api-keys")
    def create_api_key(body: ApiKeyCreateIn, user=Depends(require_user)):
        conn = get_conn()
        try:
            raw_key = "oix_" + secrets.token_urlsafe(32)
            khash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                "INSERT INTO api_keys (user_id, name, key_prefix, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (int(user["sub"]), body.name.strip(), raw_key[:12], khash, body.scopes, now),
            )
            conn.commit()
            return {"ok": True, "id": cur.lastrowid, "api_key": raw_key, "key_prefix": raw_key[:12]}
        finally:
            conn.close()

    @r.delete("/api-keys/{key_id}")
    def revoke_api_key(key_id: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            cur = conn.execute("DELETE FROM api_keys WHERE id=? AND user_id=?", (key_id, int(user["sub"])))
            conn.commit()
            if cur.rowcount == 0:
                raise HTTPException(404, "API key not found.")
            return {"ok": True}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 7. Professional Bulk & Individual Email Broadcast (Preview -> Send)
    # -----------------------------------------------------------------------
    class BroadcastIn(BaseModel):
        target: str = "all_users"  # all_users | custom_emails
        custom_emails: str = ""
        subject: str = Field(..., min_length=2, max_length=200)
        body: str = Field(..., min_length=2, max_length=10000)

    @r.post("/broadcast/preview")
    def broadcast_preview(body: BroadcastIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            subj, txt, html = render_email_template(
                s,
                "announcement",
                {"title": body.subject, "message": body.body, "name": "Member", "severity": "ANNOUNCEMENT"},
            )
            # Override subject directly with admin's composed subject
            return {"subject": body.subject, "html": html, "text": body.body}
        finally:
            conn.close()

    @r.post("/broadcast/send")
    def broadcast_send(body: BroadcastIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if s.get("mail_provider", "none") == "none":
                raise HTTPException(400, "Configure an active Mail/SMTP provider first.")
            recipients: list[str] = []
            if body.target == "custom_emails":
                recipients = [e.strip() for e in body.custom_emails.split(",") if "@" in e]
            else:
                rows = conn.execute("SELECT email, notify_prefs_json FROM users").fetchall()
                for row in rows:
                    try:
                        prefs = json.loads(row["notify_prefs_json"] or "{}")
                    except Exception:
                        prefs = {}
                    if prefs.get("email", True) is not False and "@" in row["email"]:
                        recipients.append(row["email"])

            if not recipients:
                raise HTTPException(400, "No eligible recipients found.")

            _, _, html = render_email_template(s, "announcement", {"title": body.subject, "message": body.body, "severity": "ANNOUNCEMENT"})
            sent = 0
            failed = 0
            for rcpt in sorted(set(recipients)):
                try:
                    send_mail_with_settings(s, rcpt, body.subject, body.body, html, category="announcement")
                    sent += 1
                except Exception:
                    failed += 1
            return {"ok": True, "sent": sent, "failed": failed, "total": len(set(recipients))}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 8. AI Assistant Integration (Operational Reports & Announcements)
    # -----------------------------------------------------------------------
    class AiModelsIn(BaseModel):
        provider: str = "groq"
        api_url: str = ""
        api_key: str = ""

    class AiGenerateIn(BaseModel):
        mode: str = Field("operational_report", pattern="^(operational_report|draft_announcement|test)$")
        prompt: str = ""
        model: str = ""

    AI_PROVIDER_DEFAULTS = {
        "groq": {
            "url": "https://api.groq.com/openai/v1/chat/completions",
            "models_url": "https://api.groq.com/openai/v1/models",
            "models": ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "meta-models/muse-spark-open", "minimaxai/minimax-m2.7"],
        },
        "gemini": {
            "url": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            "models_url": "https://generativelanguage.googleapis.com/v1beta/openai/models",
            "models": ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-4-carbon", "gemini-4-neon"],
        },
        "deepseek": {
            "url": "https://api.deepseek.com/chat/completions",
            "models_url": "https://api.deepseek.com/models",
            "models": ["deepseek-flash", "deepseek-v4-pro"],
        },
        "openai": {
            "url": "https://api.openai.com/v1/chat/completions",
            "models_url": "https://api.openai.com/v1/models",
            "models": ["gpt-6-luna", "gpt-6.2-sol", "gpt-6.3-astra", "gpt-6.1-terra", "gpt-5.6-sol", "gpt-5.4-mini"],
        },
        "nvidia": {
            "url": "https://integrate.api.nvidia.com/v1/chat/completions",
            "models_url": "https://integrate.api.nvidia.com/v1/models",
            "models": ["qwen/qwen4-35b-a3b", "moonshotai/kimi-k3.1-pro", "z-ai/glm-5.3-flash", "nvidia/nemotron-3.5-super-vl-120b-a12b"],
        },
        "ollama_local": {
            "url": "http://localhost:11434/v1/chat/completions",
            "models_url": "http://localhost:11434/v1/models",
            "models": ["qwen3-coder-next", "qwen4:35b-a3b", "qwen3.8:27b", "gemma4:26b", "gemma4:12b"],
        },
        "ollama_cloud": {
            "url": "https://ollama.com/v1/chat/completions",
            "models_url": "https://ollama.com/v1/models",
            "models": ["deepseek-v4.1-flash", "glm-5.4", "kimi-k3.1-pro", "mistral-large-4", "gemma4:31b"],
        },
    }

    @r.post("/ai/models")
    async def fetch_ai_models(body: AiModelsIn, admin=Depends(require_admin)):
        provider = body.provider or "groq"
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            api_key = (body.api_key or "").strip()
            if not api_key or api_key == "••••••••":
                api_key = (s.get("ai_api_key") or "").strip()
        finally:
            conn.close()

        # Smart key safety: Groq keys always start with gsk_
        if api_key.startswith("gsk_") and provider not in ("groq",):
            provider = "groq"

        preset = AI_PROVIDER_DEFAULTS.get(provider, AI_PROVIDER_DEFAULTS["groq"])
        fallback = list(preset["models"])
        models_url = preset["models_url"]
        used_stored_key = not (body.api_key or "").strip() or (body.api_key or "").strip() == "••••••••"
        if body.api_url and provider == body.provider and "/chat/completions" in body.api_url:
            cand_url = body.api_url.strip().replace("/chat/completions", "/models")
            stored_url = (s.get("ai_api_url") or "").strip().replace("/chat/completions", "/models")
            allowed_hosts = {
                "api.groq.com", "generativelanguage.googleapis.com", "api.deepseek.com",
                "api.openai.com", "integrate.api.nvidia.com", "ollama.com", "localhost", "127.0.0.1",
            }
            try:
                import urllib.parse as _up
                cand_host = (_up.urlparse(cand_url).hostname or "").lower()
            except Exception:
                cand_host = ""
            if not used_stored_key or cand_url == stored_url or cand_host in allowed_hosts:
                models_url = cand_url

        if not api_key and provider != "ollama_local":
            return {"source": "preset", "provider": provider, "models": fallback}

        try:
            headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(models_url, headers=headers)
                if resp.status_code == 200:
                    raw = resp.json().get("data", [])
                    ids = sorted({m.get("id", "") for m in raw if isinstance(m, dict) and m.get("id")})
                    if ids:
                        return {"source": "live", "provider": provider, "models": ids[:100]}
        except Exception:
            pass
        return {"source": "preset", "provider": provider, "models": fallback}

    @r.post("/ai/generate")
    async def ai_generate(body: AiGenerateIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            api_key = (s.get("ai_api_key") or "").strip()
            provider = (s.get("ai_provider") or "groq").strip()
            api_url = (s.get("ai_api_url") or AI_PROVIDER_DEFAULTS["groq"]["url"]).strip()
            model = (body.model or s.get("ai_model") or "qwen/qwen3.8-27b").strip()
            if not api_key and provider != "ollama_local":
                raise HTTPException(400, "Configure your AI Provider API Key in Settings > AI Assistant first.")

            # Auto-heal mismatched Groq key (gsk_ sent to xai/openai URL) or missing /chat/completions suffix
            if api_key.startswith("gsk_") and "api.groq.com" not in api_url:
                api_url = "https://api.groq.com/openai/v1/chat/completions"
                if model.startswith("grok") or model.startswith("gpt-5"):
                    model = "qwen/qwen3.8-27b"
            if not api_url.endswith("/chat/completions"):
                api_url = api_url.rstrip("/") + "/chat/completions"

            m_cnt = conn.execute("SELECT COUNT(*) AS c FROM members").fetchone()["c"]
            sw_cnt = conn.execute("SELECT COUNT(*) AS c FROM switches").fetchone()["c"]
            sw_on = conn.execute("SELECT COUNT(*) AS c FROM switches WHERE status='online'").fetchone()["c"]
            t_open = conn.execute("SELECT COUNT(*) AS c FROM tickets WHERE status!='closed'").fetchone()["c"]
            a_cnt = conn.execute("SELECT COUNT(*) AS c FROM notifications WHERE severity='critical'").fetchone()["c"]
            context = f"IXP={s.get('ixp_shortname','OpenIX')}, Members={m_cnt}, Switches={sw_on}/{sw_cnt} online, OpenTickets={t_open}, CriticalAlerts={a_cnt}."
        finally:
            conn.close()

        sys_msg = (
            "You are a concise NOC engineering assistant for an Internet Exchange Point. "
            "Write factual, crisp, professional telecom text without marketing hype."
        )
        if body.mode == "test":
            user_msg = "Reply with a short 1-line confirmation that this IXP AI connection is healthy."
        elif body.mode == "operational_report":
            user_msg = f"Generate a concise operational status report from these live metrics: {context} {body.prompt}"
        else:
            user_msg = f"Draft a concise, professional IXP member announcement. Context: {context}. Topic: {body.prompt}"

        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                api_url,
                headers=headers,
                json={"model": model, "messages": [{"role": "system", "content": sys_msg}, {"role": "user", "content": user_msg}], "temperature": 0.3},
            )
            if resp.status_code >= 400:
                raise HTTPException(502, f"AI API HTTP {resp.status_code}: {resp.text[:200]}")
            data = resp.json()
            text = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            return {"ok": True, "text": text, "model": model}

    # -----------------------------------------------------------------------
    # 9. Policies Endpoint (Auto-Populated Full Exchange Governance Policies)
    # -----------------------------------------------------------------------
    @r.get("/policies")
    def get_policies(lang: str = Query("en")):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            is_tr = (lang or "en").strip().lower().startswith("tr")
            ixp_name = s.get("ixp_name") or s.get("ixp_shortname") or "OpenIX Internet Exchange"
            ixp_short = s.get("ixp_shortname") or ixp_name
            ixp_asn = s.get("ixp_asn") or 0
            city = s.get("city") or "—"
            country = s.get("country") or "—"
            lan_v4 = s.get("peering_lan_v4") or ("Yapılandırılmış Peering LAN IPv4" if is_tr else "Configured Peering LAN IPv4")
            lan_v6 = s.get("peering_lan_v6") or ("Yapılandırılmış Peering LAN IPv6" if is_tr else "Configured Peering LAN IPv6")
            vlan_id = s.get("vlan_id") or 100
            rs1_v4 = s.get("rs1_ipv4") or ("Birincil Route Server IPv4" if is_tr else "Primary Route Server IPv4")
            rs1_v6 = s.get("rs1_ipv6") or ("Birincil Route Server IPv6" if is_tr else "Primary Route Server IPv6")
            rs2_v4 = s.get("rs2_ipv4") or ""
            rs2_v6 = s.get("rs2_ipv6") or ""
            noc_email = s.get("noc_email") or "noc@exchange.local"
            website = s.get("website") or "—"
            if is_tr:
                rs_summary = f"RS1 ({rs1_v4} / {rs1_v6})" + (f" ve RS2 ({rs2_v4} / {rs2_v6})" if rs2_v4 or rs2_v6 else "")
            else:
                rs_summary = f"RS1 ({rs1_v4} / {rs1_v6})" + (f" and RS2 ({rs2_v4} / {rs2_v6})" if rs2_v4 or rs2_v6 else "")

            if is_tr:
                defaults = {
                    "peering_policy": {
                        "title": "Peering ve Anti-Spam Politikası",
                        "custom": (s.get("policy_peering") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Peering Uygunluğu ve PeeringDB Doğrulaması",
                                "heading": "1. Peering Uygunluğu ve PeeringDB Doğrulaması",
                                "body": f"{ixp_name} ({ixp_short}, AS{ixp_asn}) üzerindeki tüm ikili (bilateral) ve çoklu (multilateral) peering oturumları için yetkili bir Bölgesel İnternet Kayıt Kuruluşu (RIPE NCC, ARIN, APNIC, LACNIC veya AFRINIC) tarafından tahsis edilmiş genel bir Otonom Sistem Numarası (ASN) ve güncel bir PeeringDB kaydı zorunludur.",
                            },
                            {
                                "title": "2. İkili Peering İstek Kuralları ve Anti-Spam Politikası",
                                "heading": "2. İkili Peering İstek Kuralları ve Anti-Spam Politikası",
                                "body": f"{ixp_short} Portalı veya NOC kanalları üzerinden gönderilen peering talepleri yalnızca meşru ve hedefli ağ arabağlantı talepleri olmalıdır. İstenmeyen toplu peering talepleri, otomatik veri kazıma veya Kısıtlayıcı (Restrictive) politikaya sahip ağlara tekrarlayan talepler kesinlikle yasaktır ve otomatik hız sınırlamasına tabidir.",
                            },
                            {
                                "title": "3. Route Server Çoklu Peering (MLPA)",
                                "heading": "3. Route Server Çoklu Peering (MLPA)",
                                "body": f"{rs_summary} (AS{ixp_asn}) yönlendirme sunucularına bağlanan katılımcılar standart BGP topluluklarına (communities) uymayı, doğru IRR AS-SET kayıtlarını tutmayı ve anons edilen tüm önekler için geçerli RPKI ROA kayıtları yayınlamayı kabul eder.",
                            },
                            {
                                "title": "4. Yaptırımlar ve Kötüye Kullanım Bildirimi",
                                "heading": "4. Yaptırımlar ve Kötüye Kullanım Bildirimi",
                                "body": f"Bu Peering ve Anti-Spam Politikasının ihlali portal erişim kısıtlamasına, geçici oturum karantinasına veya port kapatılmasına yol açabilir. Kötüye kullanım bildirimlerini derhal {noc_email} adresine veya NOC Destek Portalı üzerinden iletiniz.",
                            },
                        ],
                    },
                    "user_policy": {
                        "title": "Kullanıcı ve Operatör Hesap Politikası",
                        "custom": (s.get("policy_user") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Yetkili Operatör Hesapları",
                                "heading": "1. Yetkili Operatör Hesapları",
                                "body": f"{ixp_name} Portalı hesapları yalnızca {city}, {country} lokasyonundaki bağlı veya aday üye ağları temsil eden yetkili teknik, mühendislik ve idari personel için tahsis edilir.",
                            },
                            {
                                "title": "2. Kimlik Bilgisi Gizliliği ve Çok Faktörlü Doğrulama (2FA)",
                                "heading": "2. Kimlik Bilgisi Gizliliği ve Çok Faktörlü Doğrulama (2FA)",
                                "body": f"Hesap paylaşımı kesinlikle yasaktır. Her operatör bireysel erişim bilgilerini korumak ve {ixp_short} güvenlik politikaları doğrultusunda TOTP İki Faktörlü Doğrulama (2FA) veya PeeringDB OAuth2 tek oturum açma özelliğini kullanmakla yükümlüdür.",
                            },
                            {
                                "title": "3. API Anahtarı Kullanımı ve Otomatik İstek Sınırlama",
                                "heading": "3. API Anahtarı Kullanımı ve Otomatik İstek Sınırlama",
                                "body": f"Kişisel API anahtarları (X-API-Key) oluşturan kullanıcının yetki kapsamını devralır ve düzenli olarak yenilenmelidir. Olağan dışı istek yoğunluğu, portal erişilebilirliğini korumak amacıyla otomatik güvenlik doğrulamasını (CAPTCHA kilidi) tetikler.",
                            },
                            {
                                "title": "4. Denetim Kayıtları ve Hesap Askıya Alma",
                                "heading": "4. Denetim Kayıtları ve Hesap Askıya Alma",
                                "body": f"Tüm yönetimsel değişiklikler, BGP yapılandırma dışa aktarımları, destek talebi yanıtları ve port düzenlemeleri değiştirilemez denetim kayıtlarında saklanır. Ele geçirilen hesaplar derhal {noc_email} adresine bildirilmelidir.",
                            },
                        ],
                    },
                    "service_policy": {
                        "title": "Hizmet ve Layer-2 Peering Altyapı Politikası",
                        "custom": (s.get("policy_service") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Peering LAN Adresleme ve Layer-2 Altyapı Kuralları",
                                "heading": "1. Peering LAN Adresleme ve Layer-2 Altyapı Kuralları",
                                "body": f"{ixp_name}, genel peering ağını VLAN {vlan_id} üzerinde IPv4 {lan_v4} ve IPv6 {lan_v6} önekleriyle işletmektedir. Paylaşımlı peering altyapısında yalnızca IPv4 (0x0800), ARP (0x0806) ve IPv6 (0x86DD) EtherType çerçevelerine izin verilir.",
                            },
                            {
                                "title": "2. Tekil MAC Adresi ve Broadcast / Storm Control Sınırları",
                                "heading": "2. Tekil MAC Adresi ve Broadcast / Storm Control Sınırları",
                                "body": f"{ixp_short} üzerindeki her bağlı üye portu, NOC tarafından açıkça bir LACP/LAG port grubu tanımlanmadıkça arayüz başına tek bir kayıtlı unicast MAC adresi ile sınırlandırılmıştır. STP, CDP, LLDP, DHCP, VRRP, HSRP ve proxy-ARP protokolleri kesinlikle yasaktır.",
                            },
                            {
                                "title": "3. MANRS ve RPKI Yönlendirme Güvenliği Uyumluluğu",
                                "heading": "3. MANRS ve RPKI Yönlendirme Güvenliği Uyumluluğu",
                                "body": f"Yönlendirme Güvenliği için Karşılıklı Mutabık Kalınmış Normlar (MANRS) IXP ilkeleri uyarınca, {ixp_short} Route Server sunucuları ({rs_summary}) sıkı RPKI ROA doğrulaması (RPKI-Invalid rotaların reddi), IRR önek listesi filtrelemesi, bogon filtrelemesi ve maksimum önek sınırı uygular.",
                            },
                            {
                                "title": "4. Varsayılan Rota ve Yetkisiz Transit Yasağı",
                                "heading": "4. Varsayılan Rota ve Yetkisiz Transit Yasağı",
                                "body": f"Katılımcılar, yazılı ve açık bir ikili anlaşma olmaksızın başka bir üyenin Peering LAN IP adresine varsayılan rota (0.0.0.0/0 veya ::/0) veya statik rota yönlendiremez. İhlaller derhal karantina işlemiyle sonuçlanır.",
                            },
                        ],
                    },
                    "membership_policy": {
                        "title": "Üyelik ve Fiziksel Bağlantı Politikası",
                        "custom": (s.get("policy_membership") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Üyelik Uygunluğu ve Teknik Ön Koşullar",
                                "heading": "1. Üyelik Uygunluğu ve Teknik Ön Koşullar",
                                "body": f"Geçerli bir genel ASN ve genel IPv4/IPv6 adres alanına sahip tüm kuruluşlar {ixp_name} ({website}) üyeliğine başvurabilir. Üyeler güncel bir PeeringDB kaydı ve 7/24 ulaşılabilir bir NOC iletişim kanalı sağlamak zorundadır.",
                            },
                            {
                                "title": "2. Optik Çapraz Bağlantılar (Cross-Connect) ve Yetki Belgesi (LOA)",
                                "heading": "2. Optik Çapraz Bağlantılar (Cross-Connect) ve Yetki Belgesi (LOA)",
                                "body": f"{city}, {country} lokasyonundaki {ixp_short} anahtarlarına fiziksel bağlantılar, Patch Panel ve Cross-Connect kaydı üzerinden düzenlenen resmi Yetki Belgesi (LOA) gerektirir. Aksi onaylanmadıkça tek modlu fiber (SMF-LC) standartları geçerlidir.",
                            },
                            {
                                "title": "3. Planlı Bakım ve Olay İletişimi",
                                "heading": "3. Planlı Bakım ve Olay İletişimi",
                                "body": f"Planlı anahtar veya yönlendirme sunucusu bakım çalışmaları portal bildirimleri ve resmi NOC e-postası ({noc_email}) aracılığıyla önceden duyurulur. Üyelerin kritik port veya optik seviye uyarılarına gecikmeksizin yanıt vermesi beklenir.",
                            },
                            {
                                "title": "4. Askıya Alma ve Sonlandırma",
                                "heading": "4. Askıya Alma ve Sonlandırma",
                                "body": f"Süregelen Layer-2 döngülerinin, RPKI/IRR ihlallerinin giderilmemesi veya aktif ağ olayları sırasında yanıtsız kalınması halinde, sorun {ixp_short} NOC ({noc_email}) tarafından doğrulanana kadar port idari olarak kapatılabilir.",
                            },
                        ],
                    },
                    "deletion_policy": {
                        "title": "Veri Silme ve KVKK / GDPR Politikası",
                        "custom": (s.get("policy_deletion") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Unutulma ve Veri Silme Hakkı (KVKK & GDPR Madde 17)",
                                "heading": "1. Unutulma ve Veri Silme Hakkı (KVKK & GDPR Madde 17)",
                                "body": f"6698 sayılı KVKK, AB Genel Veri Koruma Tüzüğü (GDPR) ve ilgili mevzuat uyarınca {ixp_name} Portalına kayıtlı her kullanıcı kişisel hesap verilerinin kalıcı olarak silinmesini talep edebilir.",
                            },
                            {
                                "title": "2. Silme Talebinin İletilmesi",
                                "heading": "2. Silme Talebinin İletilmesi",
                                "body": f"Oturum açmış kullanıcılar hesap silme taleplerini doğrudan Kişisel ve Kurumsal Profil sayfasından başlatabilir veya kayıtlı e-posta adreslerinden {noc_email} adresine başvurabilir.",
                            },
                            {
                                "title": "3. İşlem Süresi (SLA) ve Verilerin Anonimleştirilmesi",
                                "heading": "3. İşlem Süresi (SLA) ve Verilerin Anonimleştirilmesi",
                                "body": f"Doğrulanmış silme talepleri en geç 14 takvim günü içinde tamamlanır. Kişisel tanımlayıcılar (ad, e-posta, profil görseli, telefon, kişisel API anahtarları ve 2FA gizli anahtarları) kalıcı olarak silinir; yasal ağ güvenliği ve BGP denetim kayıtları anonimleştirilir.",
                            },
                            {
                                "title": "4. Aktif ASN ve Kuruluş Portlarına Etkisi",
                                "heading": "4. Aktif ASN ve Kuruluş Portlarına Etkisi",
                                "body": f"Kuruluş için başka bir yetkili NOC sorumlusu tanımlı olduğu sürece, bireysel bir operatör hesabının silinmesi aktif üye ASN'nin {ixp_short} üzerindeki fiziksel anahtar portunu devre dışı bırakmaz.",
                            },
                        ],
                    },
                }
            else:
                defaults = {
                    "peering_policy": {
                        "title": "Peering & Anti-Spam Policy",
                        "custom": (s.get("policy_peering") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Peering Eligibility & PeeringDB Verification",
                                "heading": "1. Peering Eligibility & PeeringDB Verification",
                                "body": f"All bilateral and multilateral peering sessions on {ixp_name} ({ixp_short}, AS{ixp_asn}) require a publicly routed Autonomous System Number (ASN) allocated by a recognized Regional Internet Registry (RIPE NCC, ARIN, APNIC, LACNIC, or AFRINIC) and an active, accurate PeeringDB record.",
                            },
                            {
                                "title": "2. Bilateral Peering Request Etiquette & Anti-Spam Rules",
                                "heading": "2. Bilateral Peering Request Etiquette & Anti-Spam Rules",
                                "body": f"Peering requests submitted via the {ixp_short} Portal or NOC channels must be targeted, legitimate network interconnection requests. Unsolicited mass peering requests, automated scraping, or repeated requests to networks with a Restrictive policy are strictly prohibited and subject to automated rate limiting.",
                            },
                            {
                                "title": "3. Route Server Multilateral Peering (MLPA)",
                                "heading": "3. Route Server Multilateral Peering (MLPA)",
                                "body": f"Participants connecting to {rs_summary} (AS{ixp_asn}) agree to honor standard BGP communities, maintain accurate IRR AS-SET objects, and publish valid RPKI Route Origin Authorizations (ROAs) for all announced prefixes.",
                            },
                            {
                                "title": "4. Enforcement & Abuse Reporting",
                                "heading": "4. Enforcement & Abuse Reporting",
                                "body": f"Violations of this Peering & Anti-Spam Policy may result in portal throttling, temporary session quarantine, or port shutdown. Report peering abuse immediately to {noc_email} or via the NOC Support Portal.",
                            },
                        ],
                    },
                    "user_policy": {
                        "title": "User & Operator Account Policy",
                        "custom": (s.get("policy_user") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Authorized Operator Accounts",
                                "heading": "1. Authorized Operator Accounts",
                                "body": f"Accounts on the {ixp_name} Portal are issued exclusively to authorized technical, engineering, and administrative personnel representing connected or prospective member networks in {city}, {country}.",
                            },
                            {
                                "title": "2. Credential Confidentiality & Multi-Factor Authentication",
                                "heading": "2. Credential Confidentiality & Multi-Factor Authentication",
                                "body": f"Account sharing is strictly prohibited. Each operator must maintain individual credentials and enable TOTP Two-Factor Authentication (2FA) or PeeringDB OAuth2 Single Sign-On in accordance with {ixp_short} security requirements.",
                            },
                            {
                                "title": "3. API Key Usage & Automated Rate Protection",
                                "heading": "3. API Key Usage & Automated Rate Protection",
                                "body": f"Personal API keys (X-API-Key) inherit the permissions of the issuing user and must be rotated regularly. Excessive request floods trigger automatic security verification (CAPTCHA lock) to safeguard portal availability.",
                            },
                            {
                                "title": "4. Audit Logging & Account Suspension",
                                "heading": "4. Audit Logging & Account Suspension",
                                "body": f"All administrative changes, BGP config exports, ticket replies, and port modifications are recorded in immutable operational audit logs. Compromised accounts must be reported immediately to {noc_email}.",
                            },
                        ],
                    },
                    "service_policy": {
                        "title": "Service & Layer-2 Peering Fabric Policy",
                        "custom": (s.get("policy_service") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Peering LAN Addressing & Layer-2 Fabric Rules",
                                "heading": "1. Peering LAN Addressing & Layer-2 Fabric Rules",
                                "body": f"{ixp_name} operates its public peering fabric on VLAN {vlan_id} using IPv4 prefix {lan_v4} and IPv6 prefix {lan_v6}. Only Ethernet frames with EtherType IPv4 (0x0800), ARP (0x0806), and IPv6 (0x86DD) are permitted on the shared peering fabric.",
                            },
                            {
                                "title": "2. Single MAC Address & Storm Control Limits",
                                "heading": "2. Single MAC Address & Storm Control Limits",
                                "body": f"Each connected member port on {ixp_short} is restricted to a single registered unicast MAC address per interface unless an explicit LACP/LAG bundle is provisioned by NOC. Spanning Tree (STP), CDP, LLDP, DHCP, VRRP, HSRP, and proxy-ARP are strictly prohibited.",
                            },
                            {
                                "title": "3. MANRS & RPKI Routing Security Compliance",
                                "heading": "3. MANRS & RPKI Routing Security Compliance",
                                "body": f"In accordance with Mutually Agreed Norms for Routing Security (MANRS) IXP guidelines, {ixp_short} Route Servers ({rs_summary}) perform strict RPKI ROA validation (dropping RPKI-Invalid routes), IRR prefix-list filtering, bogon filtering, and max-prefix enforcement.",
                            },
                            {
                                "title": "4. No Default Routes or Unauthorized Transit",
                                "heading": "4. No Default Routes or Unauthorized Transit",
                                "body": f"Participants shall not point default routes (0.0.0.0/0 or ::/0) or static routes toward another member's Peering LAN IP address without explicit written bilateral agreement. Violations result in immediate quarantine.",
                            },
                        ],
                    },
                    "membership_policy": {
                        "title": "Membership & Physical Interconnection Policy",
                        "custom": (s.get("policy_membership") or "").strip(),
                        "sections": [
                            {
                                "title": "1. Membership Eligibility & Technical Prerequisites",
                                "heading": "1. Membership Eligibility & Technical Prerequisites",
                                "body": f"Any organization holding a valid public ASN and public IPv4/IPv6 address space may apply for membership at {ixp_name} ({website}). Members must maintain a valid PeeringDB entry and 24/7 reachable NOC contact.",
                            },
                            {
                                "title": "2. Optical Cross-Connects & Letter of Authorization (LOA)",
                                "heading": "2. Optical Cross-Connects & Letter of Authorization (LOA)",
                                "body": f"Physical connections to {ixp_short} switches in {city}, {country} require an official Letter of Authorization (LOA) issued through the Patch Panel & Cross-Connect registry. Single-mode fiber (SMF-LC) standards apply unless otherwise approved.",
                            },
                            {
                                "title": "3. Operational Maintenance & Incident Communication",
                                "heading": "3. Operational Maintenance & Incident Communication",
                                "body": f"Planned switch or route server maintenance is announced via portal notifications and official NOC email ({noc_email}) with advance notice. Members are expected to respond to critical port or optical alerts promptly.",
                            },
                            {
                                "title": "4. Suspension & Termination",
                                "heading": "4. Suspension & Termination",
                                "body": f"Failure to resolve persistent Layer-2 loops, RPKI/IRR violations, or unresponsiveness during active network incidents may result in administrative port shutdown until remediation is confirmed by {ixp_short} NOC ({noc_email}).",
                            },
                        ],
                    },
                    "deletion_policy": {
                        "title": "Data Deletion & GDPR Erasure Policy",
                        "custom": (s.get("policy_deletion") or "").strip(),
                        "sections": [
                            {
                                "title": "1. GDPR Right to Erasure (Article 17)",
                                "heading": "1. GDPR Right to Erasure (Article 17)",
                                "body": f"In compliance with the EU General Data Protection Regulation (GDPR) and applicable data protection laws, any registered user of the {ixp_name} Portal may request permanent deletion of their personal account data.",
                            },
                            {
                                "title": "2. How to Submit an Erasure Request",
                                "heading": "2. How to Submit an Erasure Request",
                                "body": f"Authenticated users may initiate an account deletion request directly from their Personal & Corporate Profile page or by contacting {noc_email} from their registered email address.",
                            },
                            {
                                "title": "3. Processing SLA & Data Anonymization",
                                "heading": "3. Processing SLA & Data Anonymization",
                                "body": f"Verified erasure requests are processed within 14 calendar days. Personal identifiers (name, email, avatar, phone, personal API keys, and 2FA secrets) are permanently erased, while statutory network security and BGP operational audit logs are anonymized.",
                            },
                            {
                                "title": "4. Impact on Active ASN / Organization Ports",
                                "heading": "4. Impact on Active ASN / Organization Ports",
                                "body": f"Deleting an individual operator account does not disconnect an active member ASN's physical switch port on {ixp_short}, provided another authorized NOC contact remains designated for the organization.",
                            },
                        ],
                    },
                }

            return {
                "lang": "tr" if is_tr else "en",
                "meta": {
                    "ixp_name": ixp_name,
                    "ixp_shortname": ixp_short,
                    "ixp_asn": ixp_asn,
                    "city": city,
                    "country": country,
                    "peering_lan_v4": lan_v4,
                    "peering_lan_v6": lan_v6,
                    "vlan_id": vlan_id,
                    "noc_email": noc_email,
                    "website": website,
                },
                "structured": defaults,
                "peering_policy": defaults["peering_policy"]["custom"] or "\n\n".join(f"{x['heading']}\n{x['body']}" for x in defaults["peering_policy"]["sections"]),
                "user_policy": defaults["user_policy"]["custom"] or "\n\n".join(f"{x['heading']}\n{x['body']}" for x in defaults["user_policy"]["sections"]),
                "service_policy": defaults["service_policy"]["custom"] or "\n\n".join(f"{x['heading']}\n{x['body']}" for x in defaults["service_policy"]["sections"]),
                "membership_policy": defaults["membership_policy"]["custom"] or "\n\n".join(f"{x['heading']}\n{x['body']}" for x in defaults["membership_policy"]["sections"]),
                "deletion_policy": defaults["deletion_policy"]["custom"] or "\n\n".join(f"{x['heading']}\n{x['body']}" for x in defaults["deletion_policy"]["sections"]),
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 10. Admin User & Role Management (Full Admin vs Restricted Staff + Categorized Switchers)
    # -----------------------------------------------------------------------
    class AdminUserCreateIn(BaseModel):
        full_name: str = Field(..., min_length=2, max_length=120)
        email: str
        password: str = Field(..., min_length=6)
        role: str = Field("staff", pattern="^(admin|staff|member)$")
        permissions: dict[str, bool] = {}

    class AdminUserUpdateIn(BaseModel):
        full_name: Optional[str] = None
        role: Optional[str] = Field(None, pattern="^(admin|staff|member)$")
        permissions: Optional[dict[str, bool]] = None
        reset_2fa: bool = False

    @r.get("/admin/users")
    def admin_list_users(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            rows = conn.execute(
                """SELECT id, email, full_name, role, auth_provider, totp_enabled, company_name,
                          peeringdb_asns, permissions_json, created_at
                   FROM users ORDER BY id ASC"""
            ).fetchall()
            out = []
            for row in rows:
                d = dict(row)
                try:
                    d["permissions"] = json.loads(d.get("permissions_json") or "{}")
                except Exception:
                    d["permissions"] = {}
                try:
                    d["asns"] = json.loads(d.get("peeringdb_asns") or "[]")
                except Exception:
                    d["asns"] = []
                d["totp_enabled"] = bool(d["totp_enabled"])
                out.append(d)
            return {"items": out}
        finally:
            conn.close()

    @r.post("/admin/users")
    def admin_create_user(body: AdminUserCreateIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            email = body.email.strip().lower()
            if "@" not in email:
                raise HTTPException(400, "Valid email required.")
            if conn.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)).fetchone():
                raise HTTPException(400, "User with this email already exists.")
            import hashlib as _hl
            salt = secrets.token_hex(16)
            dk = _hl.pbkdf2_hmac("sha256", body.password.encode("utf-8"), salt.encode("utf-8"), 120000).hex()
            pw_hash = f"pbkdf2${salt}${dk}"
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                """INSERT INTO users (email, full_name, role, password_hash, auth_provider, permissions_json, created_at)
                   VALUES (?, ?, ?, ?, 'local', ?, ?)""",
                (email, body.full_name.strip(), body.role, pw_hash, json.dumps(body.permissions or {}), now),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "user.create",
                "user",
                cur.lastrowid,
                f"Created user {email} with role '{body.role}'",
                _client_ip(request),
            )
            return {"ok": True, "id": cur.lastrowid}
        finally:
            conn.close()

    @r.put("/admin/users/{uid}")
    def admin_update_user(uid: int, body: AdminUserUpdateIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not row:
                raise HTTPException(404, "User not found.")
            full_name = body.full_name.strip() if body.full_name is not None else row["full_name"]
            role = body.role if body.role is not None else row["role"]
            if row["role"] in ("admin", "superadmin") and role not in ("admin", "superadmin"):
                admin_cnt = conn.execute(
                    "SELECT COUNT(*) AS c FROM users WHERE role IN ('admin', 'superadmin')"
                ).fetchone()["c"]
                if int(admin_cnt) <= 1:
                    raise HTTPException(400, "At least one administrator account must remain.")
            perms = json.dumps(body.permissions) if body.permissions is not None else row["permissions_json"]
            if body.reset_2fa:
                conn.execute(
                    "UPDATE users SET full_name=?, role=?, permissions_json=?, totp_enabled=0, totp_secret='', email_2fa_enabled=0 WHERE id=?",
                    (full_name, role, perms, uid),
                )
            else:
                conn.execute(
                    "UPDATE users SET full_name=?, role=?, permissions_json=? WHERE id=?",
                    (full_name, role, perms, uid),
                )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "user.update",
                "user",
                uid,
                f"Updated user {row['email']} (role={role}{', 2FA reset' if body.reset_2fa else ''})",
                _client_ip(request),
            )
            return {"ok": True}
        finally:
            conn.close()

    @r.delete("/admin/users/{uid}")
    def admin_delete_user(uid: int, request: Request, admin=Depends(require_admin)):
        if str(uid) == str(admin.get("sub")):
            raise HTTPException(400, "You cannot delete your own active administrator account.")
        conn = get_conn()
        try:
            row = conn.execute("SELECT email, role FROM users WHERE id=?", (uid,)).fetchone()
            if not row:
                raise HTTPException(404, "User not found.")
            if row["role"] in ("admin", "superadmin"):
                admin_cnt = conn.execute(
                    "SELECT COUNT(*) AS c FROM users WHERE role IN ('admin', 'superadmin')"
                ).fetchone()["c"]
                if int(admin_cnt) <= 1:
                    raise HTTPException(400, "At least one administrator account must remain.")
            conn.execute("DELETE FROM users WHERE id=?", (uid,))
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "user.delete",
                "user",
                uid,
                f"Deleted user {row['email'] if row else uid}",
                _client_ip(request),
            )
            return {"ok": True}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 11. Facilities / Colocation PoP CRUD
    # -----------------------------------------------------------------------
    class FacilityIn(BaseModel):
        name: str = Field(..., min_length=1, max_length=160)
        shortname: str = ""
        address: str = ""
        city: str = ""
        country: str = ""
        peeringdb_fac_id: int = 0
        racks_count: int = Field(1, ge=0)
        noc_contact: str = ""
        notes: str = ""

    @r.get("/facilities")
    def list_facilities(user=Depends(require_user)):
        conn = get_conn()
        try:
            fac_rows = [dict(x) for x in conn.execute("SELECT * FROM facilities ORDER BY id ASC").fetchall()]
            sw_rows = conn.execute("SELECT facility FROM switches").fetchall()
            for fac in fac_rows:
                fn = (fac.get("name") or "").strip().lower()
                fs = (fac.get("shortname") or "").strip().lower()
                fac["switch_count"] = sum(
                    1
                    for sw in sw_rows
                    if (sw["facility"] or "").strip().lower() in {x for x in (fn, fs) if x}
                )
            return {"items": fac_rows}
        finally:
            conn.close()

    @r.post("/facilities")
    def create_facility(body: FacilityIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                """INSERT INTO facilities
                   (name, shortname, address, city, country, peeringdb_fac_id, racks_count, noc_contact, notes, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    body.name.strip(),
                    body.shortname.strip(),
                    body.address.strip(),
                    body.city.strip(),
                    body.country.strip(),
                    int(body.peeringdb_fac_id or 0),
                    int(body.racks_count or 1),
                    body.noc_contact.strip(),
                    body.notes.strip(),
                    now,
                ),
            )
            conn.commit()
            fid = cur.lastrowid
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "facility.create",
                "facility",
                fid,
                f"Created facility '{body.name.strip()}' ({body.city.strip()}, {body.country.strip()})",
                _client_ip(request),
            )
            return {"ok": True, "id": fid}
        finally:
            conn.close()

    @r.put("/facilities/{fid}")
    def update_facility(fid: int, body: FacilityIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            if not conn.execute("SELECT id FROM facilities WHERE id=?", (fid,)).fetchone():
                raise HTTPException(404, "Facility not found.")
            conn.execute(
                """UPDATE facilities
                   SET name=?, shortname=?, address=?, city=?, country=?, peeringdb_fac_id=?, racks_count=?, noc_contact=?, notes=?
                   WHERE id=?""",
                (
                    body.name.strip(),
                    body.shortname.strip(),
                    body.address.strip(),
                    body.city.strip(),
                    body.country.strip(),
                    int(body.peeringdb_fac_id or 0),
                    int(body.racks_count or 1),
                    body.noc_contact.strip(),
                    body.notes.strip(),
                    fid,
                ),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "facility.update",
                "facility",
                fid,
                f"Updated facility #{fid} '{body.name.strip()}'",
                _client_ip(request),
            )
            return {"ok": True, "id": fid}
        finally:
            conn.close()

    @r.delete("/facilities/{fid}")
    def delete_facility(fid: int, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT name FROM facilities WHERE id=?", (fid,)).fetchone()
            if not row:
                raise HTTPException(404, "Facility not found.")
            conn.execute("DELETE FROM facilities WHERE id=?", (fid,))
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "facility.delete",
                "facility",
                fid,
                f"Deleted facility #{fid} '{row['name']}'",
                _client_ip(request),
            )
            return {"ok": True}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 12. VLANs & Peering LAN IP Pool Management
    # -----------------------------------------------------------------------
    class VlanIn(BaseModel):
        name: str = Field(..., min_length=1, max_length=160)
        vlan_tag: int = Field(100, ge=1, le=4094)
        ipv4_prefix: str = ""
        ipv6_prefix: str = ""
        is_private: bool = False
        notes: str = ""

    @r.get("/vlans")
    def list_vlans(user=Depends(require_user)):
        conn = get_conn()
        try:
            is_priv = user.get("role") in ("admin", "superadmin", "staff")
            sql = "SELECT * FROM vlans ORDER BY vlan_tag ASC, id ASC" if is_priv else "SELECT * FROM vlans WHERE COALESCE(is_private,0)=0 ORDER BY vlan_tag ASC, id ASC"
            rows = [dict(x) for x in conn.execute(sql).fetchall()]
            for v in rows:
                v["is_private"] = bool(v.get("is_private"))
            return {"items": rows}
        finally:
            conn.close()

    @r.post("/vlans")
    def create_vlan(body: VlanIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur = conn.execute(
                """INSERT INTO vlans (name, vlan_tag, ipv4_prefix, ipv6_prefix, is_private, notes, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    body.name.strip(),
                    int(body.vlan_tag),
                    body.ipv4_prefix.strip(),
                    body.ipv6_prefix.strip(),
                    1 if body.is_private else 0,
                    body.notes.strip(),
                    now,
                ),
            )
            conn.commit()
            vid = cur.lastrowid
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "vlan.create",
                "vlan",
                vid,
                f"Created VLAN {body.vlan_tag} '{body.name.strip()}' ({body.ipv4_prefix.strip() or 'no v4'} / {body.ipv6_prefix.strip() or 'no v6'})",
                _client_ip(request),
            )
            return {"ok": True, "id": vid}
        finally:
            conn.close()

    @r.put("/vlans/{vid}")
    def update_vlan(vid: int, body: VlanIn, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            if not conn.execute("SELECT id FROM vlans WHERE id=?", (vid,)).fetchone():
                raise HTTPException(404, "VLAN not found.")
            conn.execute(
                """UPDATE vlans SET name=?, vlan_tag=?, ipv4_prefix=?, ipv6_prefix=?, is_private=?, notes=? WHERE id=?""",
                (
                    body.name.strip(),
                    int(body.vlan_tag),
                    body.ipv4_prefix.strip(),
                    body.ipv6_prefix.strip(),
                    1 if body.is_private else 0,
                    body.notes.strip(),
                    vid,
                ),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "vlan.update",
                "vlan",
                vid,
                f"Updated VLAN #{vid} (tag {body.vlan_tag}, '{body.name.strip()}')",
                _client_ip(request),
            )
            return {"ok": True, "id": vid}
        finally:
            conn.close()

    @r.delete("/vlans/{vid}")
    def delete_vlan(vid: int, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT name, vlan_tag FROM vlans WHERE id=?", (vid,)).fetchone()
            if not row:
                raise HTTPException(404, "VLAN not found.")
            conn.execute("DELETE FROM vlans WHERE id=?", (vid,))
            conn.commit()
            record_audit(
                conn,
                admin.get("email", ""),
                admin.get("role", "admin"),
                "vlan.delete",
                "vlan",
                vid,
                f"Deleted VLAN #{vid} (tag {row['vlan_tag']}, '{row['name']}')",
                _client_ip(request),
            )
            return {"ok": True}
        finally:
            conn.close()

    @r.get("/vlans/{vid}/ip-pool")
    def get_vlan_ip_pool(vid: int, user=Depends(require_user)):
        conn = get_conn()
        try:
            vrow = conn.execute("SELECT * FROM vlans WHERE id=?", (vid,)).fetchone()
            if not vrow:
                raise HTTPException(404, "VLAN not found.")
            vlan = dict(vrow)
            vlan["is_private"] = bool(vlan.get("is_private"))
            members = [
                dict(m)
                for m in conn.execute("SELECT id, asn, name, shortname, ipv4, ipv6, status FROM members ORDER BY asn ASC").fetchall()
            ]
            settings = get_settings_dict(conn)
        finally:
            conn.close()

        # --- IPv4 pool calculation ---
        v4_raw = (vlan.get("ipv4_prefix") or "").strip()
        ipv4_info: dict[str, Any] = {
            "prefix": v4_raw,
            "valid": False,
            "network": "",
            "broadcast": "",
            "prefixlen": 0,
            "capacity": 0,
            "used_count": 0,
            "free_count": 0,
            "utilization_pct": 0.0,
            "used": [],
            "next_free": [],
        }
        if v4_raw:
            try:
                net4 = ipaddress.IPv4Network(v4_raw, strict=False)
                cap4 = (net4.num_addresses - 2) if net4.prefixlen <= 30 else net4.num_addresses
                used4_set: set[ipaddress.IPv4Address] = set()
                used4_items: list[dict[str, Any]] = []

                for rs_key, rs_label in (("rs1_ipv4", "Route Server 1"), ("rs2_ipv4", "Route Server 2")):
                    rs_ip_raw = (settings.get(rs_key) or "").strip()
                    if rs_ip_raw:
                        try:
                            rs_ip = ipaddress.IPv4Address(rs_ip_raw)
                            if rs_ip in net4 and rs_ip not in used4_set:
                                used4_set.add(rs_ip)
                                used4_items.append({
                                    "ip": str(rs_ip),
                                    "asn": int(settings.get("ixp_asn") or 0),
                                    "shortname": rs_label,
                                    "member_id": None,
                                    "type": "route_server",
                                })
                        except ValueError:
                            pass

                for m in members:
                    ip_raw = (m.get("ipv4") or "").strip()
                    if not ip_raw:
                        continue
                    try:
                        addr = ipaddress.IPv4Address(ip_raw)
                    except ValueError:
                        continue
                    if addr in net4:
                        used4_set.add(addr)
                        used4_items.append({
                            "ip": str(addr),
                            "asn": m["asn"],
                            "shortname": m["shortname"],
                            "member_id": m["id"],
                            "status": m["status"],
                            "type": "member",
                        })

                used4_items.sort(key=lambda x: ipaddress.IPv4Address(x["ip"]))
                next_free4: list[str] = []
                host_iter = [net4.network_address] if net4.prefixlen == 32 else net4.hosts()
                for cand in host_iter:
                    if cand not in used4_set:
                        next_free4.append(str(cand))
                        if len(next_free4) >= 24:
                            break

                used_cnt4 = len(used4_set)
                free_cnt4 = max(0, cap4 - used_cnt4)
                util4 = round((used_cnt4 / cap4) * 100.0, 2) if cap4 > 0 else 0.0
                ipv4_info = {
                    "prefix": str(net4),
                    "valid": True,
                    "network": str(net4.network_address),
                    "broadcast": str(net4.broadcast_address),
                    "prefixlen": net4.prefixlen,
                    "capacity": cap4,
                    "used_count": used_cnt4,
                    "free_count": free_cnt4,
                    "utilization_pct": util4,
                    "used": used4_items,
                    "next_free": next_free4,
                }
            except ValueError:
                pass

        # --- IPv6 pool calculation ---
        v6_raw = (vlan.get("ipv6_prefix") or "").strip()
        ipv6_info: dict[str, Any] = {
            "prefix": v6_raw,
            "valid": False,
            "network": "",
            "prefixlen": 0,
            "capacity": 0,
            "used_count": 0,
            "free_count": 0,
            "utilization_pct": 0.0,
            "used": [],
            "next_free": [],
        }
        if v6_raw:
            try:
                net6 = ipaddress.IPv6Network(v6_raw, strict=False)
                cap6 = (net6.num_addresses - 1) if net6.prefixlen < 128 else 1
                used6_set: set[ipaddress.IPv6Address] = set()
                used6_items: list[dict[str, Any]] = []

                for rs_key, rs_label in (("rs1_ipv6", "Route Server 1"), ("rs2_ipv6", "Route Server 2")):
                    rs_ip_raw = (settings.get(rs_key) or "").strip()
                    if rs_ip_raw:
                        try:
                            rs_ip = ipaddress.IPv6Address(rs_ip_raw)
                            if rs_ip in net6 and rs_ip not in used6_set:
                                used6_set.add(rs_ip)
                                used6_items.append({
                                    "ip": str(rs_ip),
                                    "asn": int(settings.get("ixp_asn") or 0),
                                    "shortname": rs_label,
                                    "member_id": None,
                                    "type": "route_server",
                                })
                        except ValueError:
                            pass

                for m in members:
                    ip_raw = (m.get("ipv6") or "").strip()
                    if not ip_raw:
                        continue
                    try:
                        addr = ipaddress.IPv6Address(ip_raw)
                    except ValueError:
                        continue
                    if addr in net6:
                        used6_set.add(addr)
                        used6_items.append({
                            "ip": str(addr),
                            "asn": m["asn"],
                            "shortname": m["shortname"],
                            "member_id": m["id"],
                            "status": m["status"],
                            "type": "member",
                        })

                used6_items.sort(key=lambda x: ipaddress.IPv6Address(x["ip"]))
                next_free6: list[str] = []
                base_int = int(net6.network_address)
                start_offset = 0 if net6.prefixlen == 128 else 1
                max_scan = min(net6.num_addresses, start_offset + len(used6_set) + 256)
                for offset in range(start_offset, max_scan):
                    cand = ipaddress.IPv6Address(base_int + offset)
                    if cand not in used6_set:
                        next_free6.append(str(cand))
                        if len(next_free6) >= 24:
                            break

                used_cnt6 = len(used6_set)
                free_cnt6 = max(0, cap6 - used_cnt6)
                util6 = round((used_cnt6 / cap6) * 100.0, 4) if cap6 > 0 else 0.0
                ipv6_info = {
                    "prefix": str(net6),
                    "valid": True,
                    "network": str(net6.network_address),
                    "prefixlen": net6.prefixlen,
                    "capacity": cap6,
                    "used_count": used_cnt6,
                    "free_count": free_cnt6,
                    "utilization_pct": util6,
                    "used": used6_items,
                    "next_free": next_free6,
                }
            except ValueError:
                pass

        return {"vlan": vlan, "ipv4": ipv4_info, "ipv6": ipv6_info}

    # -----------------------------------------------------------------------
    # 13. Immutable Operational Audit Logs (Admin Only)
    # -----------------------------------------------------------------------
    @r.get("/admin/audit-logs")
    def list_audit_logs(
        q: str = "",
        page: int = Query(1, ge=1),
        per_page: int = Query(30, ge=1, le=200),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            where_sql = ""
            params: list[Any] = []
            ql = q.strip().lower()
            if ql:
                like = f"%{ql}%"
                where_sql = (
                    "WHERE LOWER(actor_email) LIKE ? OR LOWER(actor_role) LIKE ? "
                    "OR LOWER(action) LIKE ? OR LOWER(target_type) LIKE ? "
                    "OR LOWER(target_id) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(ip_address) LIKE ?"
                )
                params = [like, like, like, like, like, like, like]

            total = conn.execute(f"SELECT COUNT(*) AS c FROM audit_logs {where_sql}", params).fetchone()["c"]
            total_pages = max(1, (total + per_page - 1) // per_page)
            safe_page = min(page, total_pages)
            offset = (safe_page - 1) * per_page
            rows = conn.execute(
                f"SELECT * FROM audit_logs {where_sql} ORDER BY id DESC LIMIT ? OFFSET ?",
                params + [per_page, offset],
            ).fetchall()
            return {
                "items": [dict(x) for x in rows],
                "total": total,
                "page": safe_page,
                "per_page": per_page,
                "total_pages": total_pages,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 14. Public Security & Trust Center (Read-Only, Zero Secrets / Zero IPs)
    # -----------------------------------------------------------------------
    @r.get("/public/security-trust")
    def get_public_security_trust():
        conn = get_conn()
        try:
            settings = get_settings_dict(conn)
            member_rows = conn.execute(
                "SELECT rpki_status, is_manrs_member FROM members WHERE LOWER(status) = 'active'"
            ).fetchall()
        finally:
            conn.close()

        active_members = len(member_rows)
        rpki_valid_cnt = sum(
            1 for row in member_rows if str(row["rpki_status"] or "").strip().lower() == "valid"
        )
        rpki_valid_pct = round((rpki_valid_cnt / active_members) * 100.0, 1) if active_members > 0 else 100.0

        flood_protection_enabled = bool(settings.get("flood_protection_enabled", True))
        require_2fa = bool(settings.get("require_2fa", False))
        digital_signature_enabled = bool(settings.get("digital_signature_enabled", True))
        pades_sealing_enabled = bool(settings.get("digital_signature_seal_pdfs", True)) and digital_signature_enabled
        is_manrs_instance = bool(settings.get("is_manrs_member", False)) or any(
            bool(row["is_manrs_member"]) for row in member_rows
        )

        # Read persistent CVE auto-fixer status safely (strict allowlist; never leak host paths/IPs)
        autofixer_default: dict[str, Any] = {
            "status": "ready",
            "schedule": "Weekly (Sunday 03:00 UTC) + Post-Install",
            "rollback_enabled": True,
            "cli_command": "python3 scripts/openix_cve_autofixer.py --apply",
        }
        autofixer_public: dict[str, Any] = dict(autofixer_default)
        backend_cves = 0
        frontend_cves = 0

        status_path = DATA_DIR / "cve_autofixer_status.json"
        if status_path.is_file():
            try:
                raw_af = json.loads(status_path.read_text(encoding="utf-8"))
                if isinstance(raw_af, dict):
                    af_status = str(raw_af.get("status") or "ready")
                    py_block = raw_af.get("python_cves") if isinstance(raw_af.get("python_cves"), dict) else {}
                    npm_block = raw_af.get("npm_cves") if isinstance(raw_af.get("npm_cves"), dict) else {}
                    os_block = raw_af.get("os_updates") if isinstance(raw_af.get("os_updates"), dict) else {}
                    applied_block = raw_af.get("applied_fixes") if isinstance(raw_af.get("applied_fixes"), dict) else {}
                    verif_block = raw_af.get("verification") if isinstance(raw_af.get("verification"), dict) else None

                    py_cnt = int(py_block.get("count") or 0)
                    npm_cnt = int(npm_block.get("count") or 0)
                    os_cnt = int(os_block.get("count") or 0)

                    if af_status not in ("clean", "patched"):
                        if py_block.get("scanner_available"):
                            backend_cves = max(0, py_cnt)
                        if npm_block.get("scanner_available"):
                            frontend_cves = max(0, npm_cnt)

                    py_applied = applied_block.get("python") if isinstance(applied_block.get("python"), list) else []
                    npm_applied_flag = bool(
                        isinstance(applied_block.get("npm"), dict) and applied_block["npm"].get("changed")
                    )

                    autofixer_public = {
                        "status": af_status,
                        "last_run_at": str(raw_af.get("last_run_at") or ""),
                        "mode": str(raw_af.get("mode") or "dry_run"),
                        "rolled_back": bool(raw_af.get("rolled_back", False)),
                        "python_cves_count": py_cnt,
                        "npm_cves_count": npm_cnt,
                        "os_security_updates_count": os_cnt,
                        "applied_fixes_count": len(py_applied) + (1 if npm_applied_flag else 0),
                        "verification_passed": bool(verif_block.get("passed")) if verif_block is not None else None,
                        "schedule": str(raw_af.get("schedule") or autofixer_default["schedule"]),
                        "rollback_enabled": bool(raw_af.get("rollback_enabled", True)),
                        "cli_command": str(raw_af.get("cli_command") or autofixer_default["cli_command"]),
                    }
            except Exception:
                autofixer_public = dict(autofixer_default)

        scanners = [
            {
                "id": "codeql",
                "name": "GitHub CodeQL",
                "category": "SAST",
                "status": "active",
                "cadence": "Every push, PR & weekly",
                "description": "Semantic static code analysis across Python backend and JavaScript/React frontend.",
            },
            {
                "id": "openssf_scorecard",
                "name": "OpenSSF Scorecard",
                "category": "Supply Chain",
                "status": "active",
                "cadence": "Weekly & main branch push",
                "description": "Automated supply-chain security posture evaluation for repository and workflows.",
            },
            {
                "id": "trivy",
                "name": "Aqua Trivy",
                "category": "Container & Dependency Scan",
                "status": "active",
                "cadence": "Every push, PR & weekly",
                "description": "Full filesystem, Docker image, OS package, and IaC vulnerability scanning.",
            },
            {
                "id": "semgrep",
                "name": "Semgrep",
                "category": "SAST",
                "status": "active",
                "cadence": "Every push & PR",
                "description": "Pattern-based security rules targeting OWASP Top 10, injection, auth, and crypto hygiene.",
            },
            {
                "id": "gitleaks",
                "name": "Gitleaks",
                "category": "Secret Scanning",
                "status": "active",
                "cadence": "Every push & PR",
                "description": "Detects accidentally committed credentials, API keys, private keys, and tokens.",
            },
            {
                "id": "pip_audit",
                "name": "pip-audit",
                "category": "Python CVE / OSV",
                "status": "active",
                "cadence": "CI, post-install & weekly auto-fixer",
                "description": "Audits pinned Python dependencies against PyPI Advisory / OSV vulnerability databases.",
            },
            {
                "id": "npm_audit",
                "name": "npm audit",
                "category": "Frontend Dependency CVE",
                "status": "active",
                "cadence": "CI, post-install & weekly auto-fixer",
                "description": "Audits frontend React/Vite dependency graph against GitHub Security Advisories.",
            },
            {
                "id": "bandit",
                "name": "Bandit",
                "category": "Python Security AST",
                "status": "active",
                "cadence": "Every push & PR",
                "description": "Python AST security linter checking cryptographic primitives, subprocesses, and deserialization.",
            },
            {
                "id": "cyclonedx_sbom",
                "name": "CycloneDX SBOM",
                "category": "SBOM / EU CRA",
                "status": "active",
                "cadence": "Every release & weekly",
                "description": "Generates machine-readable CycloneDX Software Bill of Materials for backend and frontend.",
            },
        ]

        compliance = [
            {
                "id": "rpki_rfc6811",
                "standard": "RPKI ROA Invalid-Drop (RFC 6811)",
                "status": "enforced",
                "enabled": True,
                "live_metric": f"{rpki_valid_pct}% valid ROAs ({active_members} active members)",
            },
            {
                "id": "bird2_rtbh_rfc7999",
                "standard": "BIRD 2 RTBH (RFC 7999)",
                "status": "supported",
                "enabled": True,
                "live_metric": "Blackhole community 65535:666 ready",
            },
            {
                "id": "manrs_ixp",
                "standard": "MANRS IXP Programme",
                "status": "active" if is_manrs_instance else "ready",
                "enabled": is_manrs_instance,
                "live_metric": "RPKI filtering, IRR/AS-SET validation & anti-spoofing",
            },
            {
                "id": "eu_nis2",
                "standard": "EU NIS2 Directive",
                "status": "aligned",
                "enabled": flood_protection_enabled,
                "live_metric": "Audit trails, adaptive flood guard & 2FA enforcement controls",
            },
            {
                "id": "eu_cra_sbom",
                "standard": "EU Cyber Resilience Act (CycloneDX SBOM)",
                "status": "active",
                "enabled": True,
                "live_metric": "Automated SBOM generation & self-healing CVE patching",
            },
            {
                "id": "eidas_5070_pades",
                "standard": "EU eIDAS (910/2014) & Türkiye Law No. 5070 PAdES",
                "status": "active" if pades_sealing_enabled else ("enabled" if digital_signature_enabled else "disabled"),
                "enabled": pades_sealing_enabled,
                "live_metric": "ISO 32000-2 / ETSI EN 319 142-1 cryptographic PDF sealing",
            },
            {
                "id": "gdpr_kvkk",
                "standard": "GDPR / KVKK",
                "status": "aligned",
                "enabled": True,
                "live_metric": "Zero-secret public telemetry, encrypted secret vault & data minimization",
            },
        ]

        return {
            "status": "verified",
            "version": "5.4.0",
            "zero_cve": {
                "backend_cves": backend_cves,
                "frontend_cves": frontend_cves,
                "verified_by": ["pip-audit", "npm audit", "Aqua Trivy"],
                "audit_report_url": "https://github.com/openix-platform/OpenIX/blob/main/docs/SECURITY_AUDIT_REPORT.md",
            },
            "scanners": scanners,
            "virtual_pos_security": {
                "verified_gateways": 24,
                "continents": 4,
                "hmac_constant_time": True,
                "vault_encryption": "AES/HMAC-CTR Encrypt-then-MAC (DATA_DIR/.vault_key, 0600)",
                "pci_pan_rejection": True,
                "webhook_max_bytes": 262144,
                "idempotent_settlement": True,
            },
            "compliance": compliance,
            "live_posture": {
                "flood_protection_enabled": flood_protection_enabled,
                "require_2fa": require_2fa,
                "digital_signature_enabled": digital_signature_enabled,
                "pades_sealing_enabled": pades_sealing_enabled,
                "zero_bundled_secrets": True,
                "rpki_valid_pct": rpki_valid_pct,
                "active_members": active_members,
            },
            "autofixer": autofixer_public,
        }

    return r
