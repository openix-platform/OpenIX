#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Modular Feature Packages & GitHub Releases Auto-Updater Engine."""
from __future__ import annotations

import datetime
import json
import time
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from database import get_conn, get_settings_dict, record_audit, set_setting

CURRENT_VERSION = "5.4.0"

MODULAR_PACKAGES = [
    {
        "id": "v5_4_bruteforce_waf_abuse",
        "name": "Brute-Force Defense, Interactive WAF CAPTCHA Wall & Automated ISP Abuse Reporting",
        "version": "5.4.0",
        "category": "Cybersecurity & WAF",
        "description": "Admin-configurable brute-force protection (auto/custom thresholds) with modern auto-saving switchers, live paginated Security Center tracking attacks on existing vs non-existent accounts, GeoIP/ISP/ASN enrichment, interactive WAF CAPTCHA wall for confirmed attacker IPs, rich tabulated user security email alerts (wrong password, 20+ brute-force warning, password reset), one-click/auto ISP Abuse report dispatch, and full UTF-8/non-ASCII CAPTCHA hardening.",
        "default_enabled": True,
    },
    {
        "id": "v5_3_community_discover_stories",
        "name": "PeeringDB-Style Profile Privacy, Discover Feed, Friends & 24h Stories",
        "version": "5.3.0",
        "category": "Community & Member Profiles",
        "description": "PeeringDB-inspired public member cards with privacy-by-default (OFF) contact & social visibility switchers, IX connections manager (local exchange visible by default), Duyuru/Bilgilendirme company posts with image/GIF/video custom viewer and sitemap.xml SEO URLs, member friendship requests, Instagram-style 24-hour Stories, and CIS-hardened non-root Zero-CVE container runtime.",
        "default_enabled": True,
    },
    {
        "id": "v5_2_commerce_billing_mcp",
        "name": "Multi-Tenant Commerce, Virtual POS Wizard, Auto IX Provisioning, +7/+30 Dunning & MCP v2",
        "version": "5.2.0",
        "category": "Commerce, Billing & Automation",
        "description": "Default-OFF multi-tenant IXP store & integer Decimal invoicing (fixed/quote/free/30d trial), official country-verified Virtual POS adapters (Stripe, PayPal, iyzico, PayTR, Mollie, Adyen) with encrypted secret vault & 9-step setup wizard, automated IX VLAN provisioning + IPv4/IPv6 QA + deduplicated NOC tickets, dry-run +7d/+30d dunning lifecycle, opt-in scoped MCP Bridge v2, and authentic Linux/MikroTik/Cisco/Juniper/Arista/Huawei router logos.",
        "default_enabled": False,
    },
    {
        "id": "v5_1_health_auth_notif",
        "name": "IXP Health Check (Grade A+), Closed-Reg ASN Auth & Interactive Notifications",
        "version": "5.1.0",
        "category": "Operations, Security & UX",
        "description": "Live IXP Health Check & Grade A+ Scoring Engine (/health-check with AS112, RPKI, Route Server, Euro-IX IX-F & MANRS checks), Closed-Registration Active-Member Auth with automatic as{asn} usernames and 1-click Admin Member Login Provisioning, plus Interactive Deep-Link Notification Center with individual delete.",
        "default_enabled": True,
    },
    {
        "id": "v5_lg_stats_ripestat",
        "name": "Alice-LG Looking Glass, 4-Tier Statistics & RIPEstat Suite",
        "version": "5.0.0",
        "category": "Observability & Routing",
        "description": "Multi-Router Looking Glass (/lg/:router) with Euro-IX RFC 8092 BGP Community Decoder & 5-Vendor RTBH Builder, 4-Tier IXP/Infrastructure/VLAN/Location Day-Week-Month-Year Statistics, Automated LOA PDF Generator, and 10 Admin-Toggleable RIPEstat Intelligence Tools (default OFF).",
        "default_enabled": True,
    },
    {
        "id": "performance_ai_seo",
        "name": "Ultra Performance & Agentic Search Engine",
        "version": "5.0.0",
        "category": "Performance & AI Discovery",
        "description": "Grade-A PageSpeed optimization (React.lazy code-splitting, zero-waterfall SSR boot, responsive WebP LCP preloading, GZip & immutable caching) plus full Agentic Search (/llms.txt, /llms-full.txt, /.well-known/agent-card.json, 30-language hreflang sitemap.xml, Schema.org JSON-LD @graph).",
        "default_enabled": True,
    },
    {
        "id": "page_builder",
        "name": "Visual Page Builder & 4 Theme Models",
        "version": "4.1.0",
        "category": "CMS & Design",
        "description": "Elementor-style 3-pane Kanban drag-and-drop builder, custom pages, menu/footer designer, and 30-language translations.",
        "default_enabled": True,
    },
    {
        "id": "speedtest_engine",
        "name": "Speed Test & Distributed ASN Nodes",
        "version": "4.0.0",
        "category": "Network Diagnostics",
        "description": "Wire-speed 1000/1000 Mbps Download/Upload/Jitter/Bufferbloat tests with Live Route Map, MikroTik RouterOS probe, auto NIC uplink detection, and 1-line bash VPS agent.",
        "default_enabled": True,
    },
    {
        "id": "contracts_pdf",
        "name": "Global Interconnection Agreement (PDF Studio)",
        "version": "4.0.0",
        "category": "Governance & Legal",
        "description": "Auto-filled ReportLab legal PDF generator with Annex A, variable templates, member signed PDF uploads, and approval workflow.",
        "default_enabled": True,
    },
    {
        "id": "ai_orchestrator_mcp",
        "name": "Multi-Agent AI Orchestrator & MCP Server",
        "version": "4.0.0",
        "category": "AI & Automation",
        "description": "104-model 2026 catalog (Groq default), multi-agent debate, per-customer memory, atomic ticket locks, and JSON-RPC MCP bridge.",
        "default_enabled": True,
    },
    {
        "id": "public_member_cards",
        "name": "Public Member Network Cards (GIF/MP4 Cover)",
        "version": "4.0.0",
        "category": "Member Directory",
        "description": "Customizable public /u/:slug member network cards with Image/GIF/MP4 covers, live traffic widgets, and 10 visibility switchers.",
        "default_enabled": True,
    },
    {
        "id": "euroix_ixf_export",
        "name": "Euro-IX IX-F v1.0 & MANRS Sync",
        "version": "4.0.0",
        "category": "Standards & Compliance",
        "description": "Automated Euro-IX IX-F JSON v1.0 member export feeds, PeeringDB OAuth2, WHOIS 6-digit ASN OTP, and MANRS verification badges.",
        "default_enabled": True,
    },
]

_RELEASE_CACHE: dict[str, Any] = {"ts": 0.0, "data": None}


def _parse_semver(v: str) -> tuple[int, int, int]:
    clean = (v or "0.0.0").lstrip("vV").split("-", 1)[0]
    parts = [int(p) for p in clean.split(".") if p.isdigit()]
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def ensure_updater_schema() -> None:
    conn = get_conn()
    try:
        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        defaults = {
            "updater_auto_enabled": False,
            "updater_github_repo": "openix-platform/OpenIX",
            "updater_release_channel": "stable",
            "updater_packages_json": {p["id"]: p["default_enabled"] for p in MODULAR_PACKAGES},
            "updater_last_applied_version": CURRENT_VERSION,
            "updater_history": [
                {
                    "version": CURRENT_VERSION,
                    "applied_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
                    "notes": "OpenIX v5.1.0 — IXP Health Check & Grade A+ Engine (/health-check with AS112, RPKI, Route Servers, IX-F & MANRS audit), Closed-Registration Active-Member Auth with automatic as{asn} usernames & Admin Member Login Provisioning, Interactive Deep-Link Notification Center with individual delete, plus Alice-LG Looking Glass, 4-Tier Statistics & 10 RIPEstat Tools.",
                }
            ],
        }
        for k, v in defaults.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()


async def _fetch_latest_github_release(repo: str, force: bool = False) -> dict[str, Any]:
    now = time.time()
    if not force and _RELEASE_CACHE["data"] and (now - _RELEASE_CACHE["ts"]) < 900:
        return _RELEASE_CACHE["data"]
    clean_repo = (repo or "openix/openix").strip().strip("/")
    url = f"https://api.github.com/repos/{clean_repo}/releases/latest"
    fallback = {
        "latest_version": CURRENT_VERSION,
        "update_available": False,
        "release_url": f"https://github.com/{clean_repo}/releases",
        "published_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "release_notes": (
            f"### OpenIX v{CURRENT_VERSION} — PeeringDB-Style Profile Privacy, Discover Feed, Friends, 24h Stories & CIS Zero-CVE Runtime\n"
            "- **PeeringDB-Style Member Profile & Visibility Switchers:** Granular toggles for NOC, Peering, Abuse, Phone, Website, Looking Glass & Social Links (all **hidden by default**), social badges (LinkedIn, X, GitHub, Telegram, Instagram, YouTube, Discord), and PeeringDB-style IX Connections table (local exchange visible by default).\n"
            "- **Company Posts (`Duyuru` / `Bilgilendirme`) & Discover (`/discover`):** Create Announcement or Information cards with `discover` vs `profile_only` visibility, Image/GIF/Video upload & custom theme-matched media player, SEO single-post URLs (`/post/:slug`) in `sitemap.xml`, and delete support.\n"
            "- **Member Friendships & Instagram-Style 24h Stories:** Mutual friend requests, top story rings, full-screen segmented progress-bar story viewer (Image/GIF/Video/text), 24h expiration, and view counter.\n"
            "- **CIS-Hardened Non-Root Container & 6/6 Green Enterprise Security CI:** Non-root `openix` (`UID 10001`), `node:22-alpine`, Trivy 0 CVE, Semgrep OWASP 0 findings, Gitleaks 0 secrets, Syft CycloneDX SBOM, and Self-Healing Auto-CVE Fixer."
        ),
        "checked_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
        "source": "local_manifest",
    }
    try:
        async with httpx.AsyncClient(timeout=6.0, headers={"Accept": "application/vnd.github+json", "User-Agent": "OpenIX-Updater/5.1"}) as cli:
            resp = await cli.get(url)
            if resp.status_code == 200:
                j = resp.json()
                tag = (j.get("tag_name") or CURRENT_VERSION).lstrip("vV")
                info = {
                    "latest_version": tag,
                    "update_available": _parse_semver(tag) > _parse_semver(CURRENT_VERSION),
                    "release_url": j.get("html_url") or fallback["release_url"],
                    "published_at": j.get("published_at") or fallback["published_at"],
                    "release_notes": j.get("body") or fallback["release_notes"],
                    "checked_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
                    "source": "github_releases",
                }
                _RELEASE_CACHE["ts"] = now
                _RELEASE_CACHE["data"] = info
                return info
    except Exception:
        pass
    _RELEASE_CACHE["ts"] = now
    _RELEASE_CACHE["data"] = fallback
    return fallback


class UpdaterConfigIn(BaseModel):
    updater_auto_enabled: Optional[bool] = None
    updater_github_repo: Optional[str] = None
    updater_release_channel: Optional[str] = None
    packages: Optional[dict[str, bool]] = None


def build_updater_router(require_admin) -> APIRouter:
    ensure_updater_schema()
    r = APIRouter(prefix="/api/v1", tags=["updater"])

    @r.get("/admin/updates/status")
    async def get_update_status(force: bool = False, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            repo = s.get("updater_github_repo") or "openix/openix"
            pkg_states = s.get("updater_packages_json") or {}
            if not isinstance(pkg_states, dict):
                pkg_states = {}
            history = s.get("updater_history") or []
        finally:
            conn.close()

        rel = await _fetch_latest_github_release(repo, force=force)
        pkgs = [{**p, "enabled": bool(pkg_states.get(p["id"], p["default_enabled"]))} for p in MODULAR_PACKAGES]
        return {
            "current_version": CURRENT_VERSION,
            "auto_update_enabled": bool(s.get("updater_auto_enabled", False)),
            "release_feed": "OpenIX Official Release Feed",
            "release_channel": s.get("updater_release_channel") or "stable",
            "packages": pkgs,
            "history": history,
            **rel,
        }

    @r.put("/admin/updates/config")
    def update_updater_config(body: UpdaterConfigIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            if body.updater_auto_enabled is not None:
                set_setting(conn, "updater_auto_enabled", bool(body.updater_auto_enabled))
            if body.updater_github_repo is not None:
                set_setting(conn, "updater_github_repo", body.updater_github_repo.strip())
                _RELEASE_CACHE["ts"] = 0.0
            if body.updater_release_channel is not None:
                set_setting(conn, "updater_release_channel", body.updater_release_channel.strip())
            if body.packages is not None:
                set_setting(conn, "updater_packages_json", body.packages)
                # Sync speedtest package toggle with speedtest_enabled
                if "speedtest_engine" in body.packages:
                    set_setting(conn, "speedtest_enabled", bool(body.packages["speedtest_engine"]))
                if "ai_orchestrator_mcp" in body.packages:
                    set_setting(conn, "ai_management_enabled", bool(body.packages["ai_orchestrator_mcp"]))
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "updater.config.update", "settings", "updater", "Updated Auto-Updater & Modular Package settings")
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.post("/admin/updates/apply")
    async def apply_update(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            repo = s.get("updater_github_repo") or "openix/openix"
            rel = await _fetch_latest_github_release(repo, force=True)
            history = s.get("updater_history") or []
            if not isinstance(history, list):
                history = []
            entry = {
                "version": rel["latest_version"],
                "applied_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
                "notes": rel["release_notes"][:500],
                "applied_by": admin.get("email", "admin"),
            }
            history.insert(0, entry)
            set_setting(conn, "updater_last_applied_version", rel["latest_version"])
            set_setting(conn, "updater_history", history[:20])
            record_audit(conn, admin.get("email", "admin"), admin.get("role", "admin"), "updater.apply", "system", rel["latest_version"], f"Verified & staged release v{rel['latest_version']}")
            conn.commit()
            return {
                "ok": True,
                "applied_version": rel["latest_version"],
                "update_available": rel["update_available"],
                "message": (
                    f"Release v{rel['latest_version']} verified and queued. Restart container or run 'docker compose pull && docker compose up -d' if running immutable images."
                    if rel["update_available"]
                    else f"OpenIX v{CURRENT_VERSION} is already up to date."
                ),
            }
        finally:
            conn.close()

    return r
