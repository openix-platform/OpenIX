#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX v5.1.0 — Ultra Performance SSR Boot + Agentic Search (AI-Discovery) & Technical SEO Engine.

Provides:
- /llms.txt & /llms-full.txt (official llmstxt.org specification, dynamically populated from live IXP DB)
- /.well-known/agent-card.json (A2A Agent Card) & /.well-known/ai-plugin.json & /api/v1/agent-discovery
- /robots.txt (welcoming Googlebot, Bingbot, GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended)
- /sitemap.xml (30-language hreflang XML sitemap including CMS pages, legal policies & public member cards)
- High-speed cached SSR <head> SEO tags, Schema.org JSON-LD @graph, window.__OPENIX_BOOT__ zero-waterfall payload,
  and semantic pre-hydration HTML for instant FCP/LCP & AI crawler readability.
"""
from __future__ import annotations

import datetime
import html as _html
import json
import time
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response

from database import get_conn, get_settings_dict, get_setup_state
from router_fingerprint import slugify_member_handle

EU_LANG_CODES = [
    "en", "de", "fr", "nl", "es", "it", "pl", "sv", "da", "fi",
    "no", "pt", "cs", "sk", "hu", "ro", "bg", "el", "hr", "sl",
    "sr", "bs", "sq", "et", "lv", "lt", "is", "mt", "uk", "tr",
]

# Short-lived in-memory cache (15s) to achieve sub-5ms TTFB under high load while keeping data fresh
_BOOT_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_INLINE_CSS_CACHE: dict[str, str] = {}
_CACHE_TTL_SEC = 15.0


def invalidate_seo_cache() -> None:
    _BOOT_CACHE.clear()


def _origin(request: Request, s: dict[str, Any]) -> str:
    website = (s.get("website") or "").strip().rstrip("/")
    if website.startswith(("http://", "https://")) and "example" not in website:
        return website
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip() or "https"
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc).split(",")[0].strip()
    return f"{proto}://{host}".rstrip("/")


def _load_public_snapshot() -> dict[str, Any]:
    now = time.time()
    cached = _BOOT_CACHE.get("snap")
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return cached[1]

    conn = get_conn()
    try:
        s = get_settings_dict(conn)
        setup_state = get_setup_state(conn)
        has_admin = bool(setup_state["has_admin"])
        setup_done = bool(setup_state["setup_completed"])
        admin_login_path = (s.get("admin_login_path") or "/admin-login").strip() or "/admin-login"

        # Active members summary (exact schema columns)
        members = []
        for r in conn.execute(
            """SELECT id, asn, name, shortname, ipv4, ipv6, port_speed_mbps, peering_policy,
                      rs_client, rpki_status, is_manrs_member, is_euroix_member,
                      router_vendor, router_model, country, website, status
               FROM members WHERE status='active' ORDER BY port_speed_mbps DESC, asn ASC LIMIT 250"""
        ).fetchall():
            dm = dict(r)
            dm["slug"] = slugify_member_handle(dm.get("shortname") or "", int(dm.get("asn") or 0))
            members.append(dm)
        # Facilities / PoPs
        facilities = []
        try:
            facilities = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, name, shortname, city, country, peeringdb_fac_id, racks_count FROM facilities ORDER BY id ASC LIMIT 50"
                ).fetchall()
            ]
        except Exception:
            facilities = []

        # Switches count
        sw_count = 0
        sw_online = 0
        try:
            sw_count = int(conn.execute("SELECT COUNT(*) AS c FROM switches").fetchone()["c"])
            sw_online = int(conn.execute("SELECT COUNT(*) AS c FROM switches WHERE status='online'").fetchone()["c"])
        except Exception:
            sw_count = 0
            sw_online = 0

        # Published CMS pages
        cms_pages = []
        try:
            cms_pages = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, slug, title, is_homepage, updated_at FROM cms_pages WHERE is_published=1 ORDER BY is_homepage DESC, id ASC LIMIT 100"
                ).fetchall()
            ]
        except Exception:
            cms_pages = []

        # Public member profile slugs
        public_profiles = []
        try:
            public_profiles = [
                dict(r)
                for r in conn.execute(
                    """SELECT public_slug, company_name, active_asn, created_at AS updated_at
                       FROM users WHERE public_profile_enabled=1 AND public_slug != '' ORDER BY id ASC LIMIT 200"""
                ).fetchall()
            ]
        except Exception:
            public_profiles = []

        # Public Discover community posts (SEO single-post URLs)
        community_posts = []
        try:
            community_posts = [
                dict(r)
                for r in conn.execute(
                    """SELECT slug, title, card_type, updated_at, created_at
                       FROM community_posts WHERE visibility='discover' ORDER BY id DESC LIMIT 500"""
                ).fetchall()
            ]
        except Exception:
            community_posts = []

        # Speed Test enabled nodes
        st_nodes = []
        try:
            st_nodes = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, name, node_type, asn, location, country_code, port_speed_mbps, status FROM speedtest_nodes WHERE enabled=1 ORDER BY id ASC LIMIT 50"
                ).fetchall()
            ]
        except Exception:
            st_nodes = []

        # CMS bootstrap payload (exact match to /api/v1/public/cms/bootstrap for 0-waterfall Frame-1 paint!)
        # Never seed CMS defaults before initial setup completes (prevents placeholder brand from baking in).
        cms_boot = None
        if setup_done:
            try:
                from cms_builder import _load_config, _serialize_page, build_default_design
                cfg = _load_config(conn)
                if not cms_pages:
                    cms_pages = [
                        dict(r)
                        for r in conn.execute(
                            "SELECT id, slug, title, is_homepage, updated_at FROM cms_pages WHERE is_published=1 ORDER BY is_homepage DESC, id ASC LIMIT 100"
                        ).fetchall()
                    ]
                home_row = conn.execute(
                    "SELECT * FROM cms_pages WHERE is_homepage=1 AND is_published=1 ORDER BY id ASC LIMIT 1"
                ).fetchone()
                if not home_row:
                    home_row = conn.execute("SELECT * FROM cms_pages WHERE slug='home' LIMIT 1").fetchone()
                cms_boot = {
                    "homepage": _serialize_page(home_row) if home_row else None,
                    "pages": [
                        {"id": p["id"], "slug": p["slug"], "title": p["title"], "is_homepage": bool(p["is_homepage"])}
                        for p in cms_pages
                    ],
                    "design": cfg.get("design") or build_default_design(),
                    "navigation": cfg.get("navigation") or {},
                    "footer": cfg.get("footer") or {},
                }
            except Exception:
                cms_boot = None

        # Aggregate port capacity & RPKI stats
        total_cap_gbps = round(sum(int(m.get("port_speed_mbps") or 0) for m in members) / 1000.0, 1)
        rs_peers = sum(1 for m in members if m.get("rs_client"))
        rpki_valid = sum(1 for m in members if str(m.get("rpki_status") or "").lower() == "valid")
        rpki_pct = round((rpki_valid / len(members)) * 100.0, 1) if members else 100.0

        # Public safe settings subset (never include secrets/SMTP/API keys!)
        safe_keys = (
            "ixp_name", "ixp_shortname", "ixp_asn", "ixf_id", "peeringdb_ix_id",
            "country", "city", "peering_lan_v4", "peering_lan_v6", "vlan_id",
            "rs1_ipv4", "rs1_ipv6", "rs2_ipv4", "rs2_ipv6", "website",
            "site_title", "meta_description", "meta_keywords", "og_image_url",
            "noc_email", "noc_phone", "abuse_email", "logo_url", "logo_light_url", "logo_dark_url",
            "favicon_url", "theme_layout", "color_mode", "auth_theme", "auth_layout",
            "is_manrs_member", "manrs_url", "is_euroix_member", "euroix_url",
            "peeringdb_oauth_enabled", "peeringdb_only_register", "active_member_only_login",
            "login_captcha_enabled", "speedtest_enabled", "speedtest_public_enabled", "as112_enabled",
        )
        safe_settings = {k: s.get(k) for k in safe_keys if k in s}

        # Lightweight public overview matching /api/v1/public/overview
        overview = {
            "exchange": {
                "ixp_name": s.get("ixp_name") or "OpenIX",
                "ixp_shortname": s.get("ixp_shortname") or "OpenIX",
                "ixp_asn": s.get("ixp_asn"),
                "ixf_id": s.get("ixf_id"),
                "city": s.get("city") or "",
                "country": s.get("country") or "",
                "website": s.get("website") or "",
                "noc_email": s.get("noc_email") or "",
                "noc_phone": s.get("noc_phone") or "",
                "abuse_email": s.get("abuse_email") or "",
                "peering_lan_v4": s.get("peering_lan_v4") or "",
                "peering_lan_v6": s.get("peering_lan_v6") or "",
                "vlan_id": s.get("vlan_id") or 100,
                "rs1_ipv4": s.get("rs1_ipv4") or "",
                "rs1_ipv6": s.get("rs1_ipv6") or "",
                "rs2_ipv4": s.get("rs2_ipv4") or "",
                "rs2_ipv6": s.get("rs2_ipv6") or "",
                "logo_url": s.get("logo_url") or "",
                "logo_light_url": s.get("logo_light_url") or s.get("logo_url") or "",
                "logo_dark_url": s.get("logo_dark_url") or s.get("logo_url") or "",
                "favicon_url": s.get("favicon_url") or "/brand/openix-favicon.png",
                "is_manrs_member": bool(s.get("is_manrs_member")),
                "manrs_url": s.get("manrs_url") or "",
                "is_euroix_member": bool(s.get("is_euroix_member")),
                "euroix_url": s.get("euroix_url") or "",
            },
            "stats": {
                "members_count": len(members),
                "rs_clients": rs_peers,
                "rs_peers_count": rs_peers,
                "total_capacity_gbps": total_cap_gbps,
                "switches_count": sw_count,
                "switches_online": sw_online,
                "switches_total": sw_count,
                "facilities_count": len(facilities),
                "rpki_valid_pct": rpki_pct,
            },
            "members": members[:120],
            "members_preview": members[:120],
            "facilities": facilities,
        }

        snap = {
            "settings_full": s,
            "settings_public": safe_settings,
            "setup_status": {
                "setup_completed": setup_done,
                "has_admin": has_admin,
                "admin_login_path": admin_login_path,
            },
            "overview": overview,
            "cms": cms_boot,
            "members": members,
            "facilities": facilities,
            "cms_pages": cms_pages,
            "public_profiles": public_profiles,
            "community_posts": community_posts,
            "st_nodes": st_nodes,
        }
        _BOOT_CACHE["snap"] = (now, snap)
        return snap
    finally:
        conn.close()


def _safe_json_for_script(obj: Any) -> str:
    """Serialize JSON safely for inline <script> injection (prevents </script> breakouts)."""
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def build_ssr_spa_html(raw_html: str, request: Request, full_path: str = "") -> str:
    """Build ultra-fast SEO + Agentic-Search + Zero-Waterfall SSR HTML for any client route."""
    snap = _load_public_snapshot()
    s = snap["settings_full"]
    ex = snap["overview"]["exchange"]
    stats = snap["overview"]["stats"]
    origin = _origin(request, s)

    clean_path = "/" + full_path.lstrip("/") if full_path else "/"
    if clean_path != "/" and clean_path.endswith("/"):
        clean_path = clean_path.rstrip("/")
    canonical_url = f"{origin}{clean_path}"

    ixp_name = (ex.get("ixp_name") or "").strip() or "OpenIX"
    ixp_short = (ex.get("ixp_shortname") or "").strip() or "OpenIX"
    city = (ex.get("city") or "").strip()
    country = (ex.get("country") or "").strip()
    asn = ex.get("ixp_asn")
    loc_str = ", ".join([x for x in (city, country) if x])

    default_title = (
        f"{ixp_short} — {ixp_name}"
        if (ixp_short and ixp_name and ixp_short.lower() not in ixp_name.lower())
        else ixp_name
    )
    base_title = (s.get("site_title") or "").strip() or default_title
    desc = (s.get("meta_description") or "").strip() or (
        f"{ixp_name} ({ixp_short}) — Carrier-neutral Layer-2 Internet Exchange"
        + (f" in {loc_str}" if loc_str else "")
        + f" with {stats['members_count']} connected networks, {stats['total_capacity_gbps']} Gbps capacity, strict RPKI ROA validation, and Euro-IX IX-F v1.0 peering."
    )
    keywords = (s.get("meta_keywords") or "").strip() or (
        f"{ixp_short}, {ixp_name}, Internet Exchange, IXP, BGP Peering, Route Server, RPKI, MANRS, Euro-IX, IX-F, Looking Glass, Speed Test"
        + (f", {city} IXP, AS{asn}" if city and asn else "")
    )

    # Route-specific page titles for crisp SEO
    route_titles = {
        "/looking-glass": f"BGP Looking Glass, RPKI & Speed Test — {ixp_short}",
        "/lg": f"Route Server Looking Glass — {ixp_short}",
        "/statistics": f"Exchange Traffic Statistics — {ixp_short}",
        "/statistics/ixp": f"Overall IXP Traffic Statistics — {ixp_short}",
        "/statistics/infrastructure": f"Infrastructure & Switch Statistics — {ixp_short}",
        "/statistics/vlan": f"VLAN & Protocol Traffic Statistics — {ixp_short}",
        "/statistics/location": f"Facility & PoP Traffic Statistics — {ixp_short}",
        "/peering-matrix": f"Peering Matrix — {ixp_short}",
        "/health-check": f"IXP Health Check & Grade A+ Audit — {ixp_short}",
        "/legal/peering": f"Peering & Anti-Spam Policy — {ixp_short}",
        "/legal/service": f"Service & MANRS Policy — {ixp_short}",
        "/legal/membership": f"Membership Policy — {ixp_short}",
        "/legal/user": f"User Privacy & Acceptable Use Policy — {ixp_short}",
        "/legal/deletion": f"Membership Termination & Data Deletion — {ixp_short}",
        "/docs/peeringdb-setup": f"PeeringDB OAuth2 Setup Guide — {ixp_short}",
    }
    page_title = route_titles.get(clean_path)
    if not page_title:
        if clean_path.startswith("/lg/"):
            page_title = f"Looking Glass {clean_path[4:].upper()} — {ixp_short}"
        elif clean_path.startswith("/customer/detail/"):
            ref = clean_path[len("/customer/detail/"):].strip("/").lower()
            matched = next(
                (
                    m for m in snap["members"]
                    if str(m.get("slug") or "").lower() == ref
                    or f"as{m.get('asn')}" == ref
                    or str(m.get("asn")) == ref
                    or str(m.get("id")) == ref
                ),
                None,
            )
            if matched:
                page_title = f"{matched.get('shortname') or matched.get('name')} (AS{matched['asn']}) — {ixp_short}"
            else:
                page_title = f"Member Network Detail — {ixp_short}"
        elif clean_path.startswith("/post/"):
            pslug = clean_path[len("/post/"):].strip("/")
            matched_post = next((p for p in snap.get("community_posts", []) if p.get("slug") == pslug), None)
            if matched_post:
                ptype = "Duyuru" if matched_post.get("card_type") == "announcement" else "Bilgilendirme"
                page_title = f"{matched_post.get('title')} ({ptype}) — {ixp_short}"
            else:
                page_title = f"Community Post — {ixp_short}"
        else:
            page_title = base_title
    custom_admin_path = "/" + str(s.get("admin_login_path") or "").strip().lstrip("/")
    priv_prefixes = ("/admin", "/setup", "/portal", "/dashboard", "/profile", "/tickets", "/contracts", "/switches")
    if custom_admin_path != "/" and custom_admin_path not in priv_prefixes:
        priv_prefixes = priv_prefixes + (custom_admin_path,)
    is_private_route = clean_path.startswith(priv_prefixes)

    og_img = (s.get("og_image_url") or "").strip() or f"{origin}/slides/slide-1.webp"
    favicon_url = (s.get("favicon_url") or "").strip() or "/brand/openix-favicon.png"
    logo_url = (ex.get("logo_light_url") or ex.get("logo_url") or "/brand/openix-logo-light.svg")
    if logo_url.startswith("/"):
        logo_url = f"{origin}{logo_url}"

    # Determine first hero slide for immediate LCP preload on homepage (preserve exact query string e.g. ?v=2)
    first_slide = "/slides/slide-1.webp"
    first_slide_sm = "/slides/slide-1-sm.webp"
    try:
        hp = (snap["cms"] or {}).get("homepage") or {}
        for blk in hp.get("layout", []):
            if blk.get("type") == "hero" and blk.get("props", {}).get("slides"):
                img0 = str(blk["props"]["slides"][0].get("image") or "").strip()
                if img0:
                    first_slide = img0
                    base_part, q_part = (img0.split("?", 1) + [""])[:2]
                    if base_part.startswith("/slides/slide-") and base_part.endswith(".webp") and "-sm.webp" not in base_part:
                        first_slide_sm = base_part.replace(".webp", "-sm.webp") + (f"?{q_part}" if q_part else "")
                    else:
                        first_slide_sm = ""
                break
    except Exception:
        pass

    # Build Rich Schema.org JSON-LD @graph (Organization + WebSite + Service + Dataset + FAQPage + BreadcrumbList)
    same_as = [u for u in (ex.get("manrs_url"), ex.get("euroix_url")) if u]
    org_node: dict[str, Any] = {
        "@type": "Organization",
        "@id": f"{origin}/#organization",
        "name": ixp_name,
        "alternateName": ixp_short,
        "url": origin,
        "logo": {"@type": "ImageObject", "url": logo_url},
    }
    if ex.get("noc_email"):
        org_node["email"] = ex["noc_email"]
    if city or country:
        org_node["address"] = {"@type": "PostalAddress", "addressLocality": city, "addressCountry": country}
    if same_as:
        org_node["sameAs"] = same_as
    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            org_node,
            {
                "@type": "WebSite",
                "@id": f"{origin}/#website",
                "url": origin,
                "name": base_title,
                "description": desc,
                "publisher": {"@id": f"{origin}/#organization"},
                "inLanguage": EU_LANG_CODES,
                "potentialAction": {
                    "@type": "SearchAction",
                    "target": f"{origin}/looking-glass?q={{search_term_string}}",
                    "query-input": "required name=search_term_string",
                },
            },
            {
                "@type": "Service",
                "@id": f"{origin}/#peering-service",
                "name": f"{ixp_short} Layer-2 Internet Exchange Peering",
                "serviceType": "Internet Exchange Point (IXP) Layer-2 Interconnection & BGP Route Server",
                "provider": {"@id": f"{origin}/#organization"},
                "areaServed": loc_str or "Europe",
                "description": desc,
            },
            {
                "@type": "Dataset",
                "@id": f"{origin}/#ixf-dataset",
                "name": f"{ixp_short} Euro-IX IX-F Member Export (v1.0)",
                "description": f"Machine-readable JSON directory of {stats['members_count']} active autonomous systems peering at {ixp_name}.",
                "url": f"{origin}/ixf-members.json",
                "creator": {"@id": f"{origin}/#organization"},
                "license": "https://creativecommons.org/publicdomain/zero/1.0/",
                "distribution": {
                    "@type": "DataDownload",
                    "encodingFormat": "application/json",
                    "contentUrl": f"{origin}/ixf-members.json",
                },
            },
            {
                "@type": "FAQPage",
                "@id": f"{origin}/#faq",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": f"How do networks connect and peer at {ixp_short}?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": f"Autonomous System operators authenticate with PeeringDB OAuth2 on {origin}, verify their ASN, and establish 1G to 400G Layer-2 peering ports with redundant Route Servers (RFC 7947/7948) and strict RPKI ROA invalid-drop.",
                        },
                    },
                    {
                        "@type": "Question",
                        "name": f"Where is the {ixp_short} Euro-IX IX-F JSON member list and AI/agent discovery feed?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": f"The Euro-IX IX-F v1.0 JSON member directory is published at {origin}/ixf-members.json, the LLMs context file at {origin}/llms.txt, and the A2A agent discovery card at {origin}/.well-known/agent-card.json.",
                        },
                    },
                ],
            },
        ],
    }

    esc_title = _html.escape(page_title, quote=True)
    esc_desc = _html.escape(desc, quote=True)
    esc_kw = _html.escape(keywords, quote=True)
    esc_og = _html.escape(og_img, quote=True)
    esc_canon = _html.escape(canonical_url, quote=True)

    hreflang_links = ""
    if not is_private_route:
        hreflang_links = "\n".join(
            f'    <link rel="alternate" hreflang="{lc}" href="{esc_canon}?lang={lc}" />'
            for lc in EU_LANG_CODES
        ) + f'\n    <link rel="alternate" hreflang="x-default" href="{esc_canon}" />'

    lcp_preload = ""
    if clean_path == "/" and first_slide:
        if first_slide_sm:
            lcp_preload = (
                f'\n    <link rel="preload" as="image" href="{_html.escape(first_slide, quote=True)}" '
                f'imagesrcset="{_html.escape(first_slide_sm, quote=True)} 800w, {_html.escape(first_slide, quote=True)} 1600w" '
                f'imagesizes="100vw" fetchpriority="high" />'
            )
        else:
            lcp_preload = f'\n    <link rel="preload" as="image" href="{_html.escape(first_slide, quote=True)}" fetchpriority="high" />'

    robots_val = "noindex, nofollow" if is_private_route else "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"

    # Zero-waterfall boot payload (only public safe data; ~12-18 KB total, brotli ~3 KB!)
    boot_payload = {
        "setup_status": snap["setup_status"],
        "settings": snap["settings_public"],
        "overview": snap["overview"] if clean_path in ("/", "/looking-glass") or clean_path.startswith(("/p/", "/legal/")) else None,
        "cms": snap["cms"] if clean_path == "/" or clean_path.startswith(("/p/", "/legal/", "/u/")) else None,
    }

    meta_block = (
        f"<title>{esc_title}</title>\n"
        f'    <meta name="description" content="{esc_desc}" />\n'
        f'    <meta name="keywords" content="{esc_kw}" />\n'
        f'    <meta name="robots" content="{robots_val}" />\n'
        f'    <link rel="canonical" href="{esc_canon}" />\n'
        f'    <link rel="alternate" type="text/plain" title="LLMs Context (llms.txt)" href="{_html.escape(origin, quote=True)}/llms.txt" />\n'
        f'    <link rel="ard" type="application/json" title="Agentic Resource Discovery (ARD)" href="{_html.escape(origin, quote=True)}/.well-known/ard.json" />\n'
        f'    <link rel="alternate" type="application/json" title="Euro-IX IX-F v1.0 Members" href="{_html.escape(origin, quote=True)}/ixf-members.json" />\n'
        f'    <link rel="alternate" type="application/json" title="A2A Agent Discovery Card" href="{_html.escape(origin, quote=True)}/.well-known/agent-card.json" />\n'
        f'    <meta property="og:type" content="website" />\n'
        f'    <meta property="og:site_name" content="{_html.escape(ixp_short, quote=True)}" />\n'
        f'    <meta property="og:url" content="{esc_canon}" />\n'
        f'    <meta property="og:title" content="{esc_title}" />\n'
        f'    <meta property="og:description" content="{esc_desc}" />\n'
        f'    <meta property="og:image" content="{esc_og}" />\n'
        f'    <meta name="twitter:card" content="summary_large_image" />\n'
        f'    <meta name="twitter:title" content="{esc_title}" />\n'
        f'    <meta name="twitter:description" content="{esc_desc}" />\n'
        f'    <meta name="twitter:image" content="{esc_og}" />'
        + (f"\n{hreflang_links}" if hreflang_links else "")
        + lcp_preload
        + f'\n    <script type="application/ld+json">{_safe_json_for_script(json_ld)}</script>'
        + f'\n    <script>window.__OPENIX_BOOT__={_safe_json_for_script(boot_payload)};</script>'
    )

    import re as _re
    from pathlib import Path as _Path
    rendered = _re.sub(r"<title>.*?</title>", lambda _: meta_block, raw_html, count=1, flags=_re.DOTALL)
    # Inline small main stylesheet (<= 140 KB) on HTML entry so ZERO render-blocking CSS requests delay FCP/LCP!
    try:
        m_css = _re.search(r'<link\s+rel="stylesheet"[^>]*href="(/assets/[^"]+\.css)"[^>]*/?>', rendered)
        if m_css:
            css_rel = m_css.group(1)
            css_text = _INLINE_CSS_CACHE.get(css_rel)
            if css_text is None:
                import os as _os
                dist_root = _Path(_os.environ.get("OPENIX_FRONTEND_DIST", str(_Path(__file__).resolve().parent.parent / "frontend" / "dist")))
                css_file = dist_root / css_rel.lstrip("/")
                if css_file.is_file() and css_file.stat().st_size <= 160_000:
                    css_text = css_file.read_text(encoding="utf-8")
                    _INLINE_CSS_CACHE[css_rel] = css_text
            if css_text:
                rendered = rendered[:m_css.start()] + f"<style>{css_text}</style>" + rendered[m_css.end():]
    except Exception:
        pass
    if favicon_url:
        esc_fav = _html.escape(favicon_url, quote=True)
        rendered = _re.sub(
            r'<link\s+rel="icon"[^>]*/?>',
            lambda _: f'<link rel="icon" href="{esc_fav}" />',
            rendered,
            count=1,
        )

    # Place semantic crawler HTML strictly inside <noscript> so JS browsers NEVER see an unstyled plain-text flash,
    # while non-JS search bots and AI agents still receive complete semantic H1, exchange parameters, and ASN links.
    if clean_path == "/":
        top_members_li = "".join(
            f"<li>AS{m['asn']} — {_html.escape(str(m.get('name') or ''))} ({_html.escape(str(m.get('peering_policy') or 'Open'))})</li>"
            for m in snap["members"][:20]
        )
        noscript_seo = (
            '<div id="root"></div>'
            '<noscript>'
            f'<main style="font-family:system-ui,-apple-system,sans-serif;max-width:1280px;margin:0 auto;padding:32px 20px;color:#0f172a">'
            f'<h1 style="font-size:2rem;font-weight:700;margin:0 0 12px">{_html.escape(ixp_name)}</h1>'
            f'<p style="color:#475569;max-width:720px;line-height:1.6">{_html.escape(desc)}</p>'
            f'<section aria-label="Exchange Technical Summary" style="margin-top:20px;font-size:14px;color:#334155">'
            f'<p>Connected ASNs: {stats["members_count"]} | Capacity: {stats["total_capacity_gbps"]} Gbps | RPKI Valid: {stats["rpki_valid_pct"]}%'
            + (f' | Peering LAN IPv4: {_html.escape(ex["peering_lan_v4"])}' if ex.get("peering_lan_v4") else "")
            + (f' | Peering LAN IPv6: {_html.escape(ex["peering_lan_v6"])}' if ex.get("peering_lan_v6") else "")
            + f'</p>'
            + (f'<ul>{top_members_li}</ul>' if top_members_li else "")
            + f'<nav aria-label="Primary Discovery Links"><a href="/looking-glass">BGP Looking Glass &amp; Speed Test</a> · '
            f'<a href="/ixf-members.json">Euro-IX IX-F v1.0 JSON</a> · '
            f'<a href="/llms.txt">LLMs Context</a> · '
            f'<a href="/sitemap.xml">Sitemap</a></nav>'
            f'</section></main>'
            '</noscript>'
        )
        rendered = rendered.replace('<div id="root"></div>', noscript_seo, 1)

    return rendered


def build_agentic_seo_router() -> APIRouter:
    r = APIRouter(tags=["seo-and-agentic-discovery"])

    @r.api_route("/robots.txt", methods=["GET", "HEAD"])
    def robots_txt(request: Request):
        snap = _load_public_snapshot()
        origin = _origin(request, snap["settings_full"])
        body = "\n".join([
            "# OpenIX v5.1 — Search Engine & AI Agentic Discovery Policy",
            "User-agent: *",
            "Allow: /",
            "Allow: /looking-glass",
            "Allow: /lg",
            "Allow: /lg/",
            "Allow: /statistics",
            "Allow: /statistics/",
            "Allow: /peering-matrix",
            "Allow: /health-check",
            "Allow: /customer/detail/",
            "Allow: /legal/",
            "Allow: /p/",
            "Allow: /u/",
            "Allow: /post/",
            "Allow: /docs/peeringdb-setup",
            "Allow: /ixf-members.json",
            "Allow: /llms.txt",
            "Allow: /llms-full.txt",
            "Allow: /.well-known/agent-card.json",
            "Allow: /.well-known/ard.json",
            "Disallow: /admin",
            "Disallow: /api/v1/admin/",
            "Disallow: /setup",
            "",
            "# Explicitly welcome AI Search & Research Agents",
            "User-agent: GPTBot",
            "Allow: /",
            "User-agent: OAI-SearchBot",
            "Allow: /",
            "User-agent: ChatGPT-User",
            "Allow: /",
            "User-agent: ClaudeBot",
            "Allow: /",
            "User-agent: Claude-SearchBot",
            "Allow: /",
            "User-agent: PerplexityBot",
            "Allow: /",
            "User-agent: Google-Extended",
            "Allow: /",
            "User-agent: Applebot-Extended",
            "Allow: /",
            "",
            f"Sitemap: {origin}/sitemap.xml",
            f"Agentmap: {origin}/.well-known/ard.json",
            f"# LLMs Context: {origin}/llms.txt",
            f"# Full AI Corpus: {origin}/llms-full.txt",
            f"# A2A Agent Card: {origin}/.well-known/agent-card.json",
            "",
        ])
        return PlainTextResponse(body, media_type="text/plain; charset=utf-8")

    @r.api_route("/llms.txt", methods=["GET", "HEAD"])
    def llms_txt(request: Request):
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        stats = snap["overview"]["stats"]
        origin = _origin(request, s)
        ixp_name = ex.get("ixp_name") or "OpenIX"
        ixp_short = ex.get("ixp_shortname") or "OpenIX"
        loc = ", ".join([x for x in (ex.get("city"), ex.get("country")) if x]) or "Global"

        lines = [
            f"# {ixp_name} ({ixp_short})",
            "",
            f"> Carrier-neutral Layer-2 Internet Exchange Point (IXP) in {loc} powered by OpenIX v5.1. "
            f"Currently connecting {stats['members_count']} autonomous systems ({stats['rs_peers_count']} Route Server peers, "
            f"{stats['total_capacity_gbps']} Gbps aggregate port capacity, {stats['rpki_valid_pct']}% RPKI ROA valid).",
            "",
            "## Exchange Technical Parameters",
            f"- **Organization**: {ixp_name} ({ixp_short})",
            f"- **Exchange ASN**: AS{ex['ixp_asn']}" if ex.get("ixp_asn") else "- **Exchange ASN**: N/A",
            f"- **Location**: {loc}",
            f"- **Peering LAN IPv4**: `{ex.get('peering_lan_v4') or 'N/A'}`",
            f"- **Peering LAN IPv6**: `{ex.get('peering_lan_v6') or 'N/A'}`",
            f"- **Route Server 1**: `{ex.get('rs1_ipv4') or 'N/A'}` / `{ex.get('rs1_ipv6') or 'N/A'}`",
            f"- **Route Server 2**: `{ex.get('rs2_ipv4') or 'N/A'}` / `{ex.get('rs2_ipv6') or 'N/A'}`",
            f"- **NOC Contact**: {ex.get('noc_email') or 'N/A'}",
            f"- **Abuse Contact**: {ex.get('abuse_email') or 'N/A'}",
            "",
            "## Machine-Readable Feeds & Agentic Discovery",
            f"- [Euro-IX IX-F v1.0 JSON Member Directory]({origin}/ixf-members.json): Live standardized JSON feed of all connected networks, IPv4/IPv6 peering addresses, and port speeds.",
            f"- [Full AI Context Corpus]({origin}/llms-full.txt): Complete directory of connected ASNs, Points of Presence (PoPs), Speed Test nodes, and peering policies.",
            f"- [A2A Agent Discovery Card]({origin}/.well-known/agent-card.json): Structured Agent-to-Agent capabilities and MCP JSON-RPC 2.0 discovery.",
            f"- [XML Sitemap (30 European Languages)]({origin}/sitemap.xml): Multilingual canonical index across all 30 European locales.",
            f"- [Public Exchange Overview API]({origin}/api/v1/public/overview): Live JSON exchange statistics, connected networks, and PoP list.",
            f"- [Speed Test Node Directory API]({origin}/api/v1/speedtest/config): Active wire-speed 1000/1000 Mbps test nodes and auto-detected NIC uplinks.",
            "",
            "## Public Network Tools & Governance",
            f"- [Route Server Looking Glass (Alice-LG / Birdseye Grade)]({origin}/lg): Live Route Server BGP neighbor table, filtered/accepted prefix inspection, and RFC 8092 Euro-IX Large BGP Community decoding.",
            f"- [4-Tier Exchange Traffic Statistics]({origin}/statistics/ixp): Overall IXP, Infrastructure/Switch, VLAN/Protocol, and Location/Facility graphs (Day/Week/Month/Year, Bits/Packets/Errors, CSV/PNG export).",
            f"- [Interactive Peering Matrix]({origin}/peering-matrix): Full bilateral, Route Server, and dual-session peering visibility with IPv4/IPv6 filters and CSV export.",
            f"- [IXP Health Check & Grade A+ Compliance]({origin}/health-check): Live automated exchange best-practice audit covering RPKI ROA, Route Servers, Euro-IX IX-F v1.0, MANRS, IPv6 dual-stack, and AS112 readiness.",
            f"- [BGP Looking Glass, RPKI ROA Validator & Speed Test]({origin}/looking-glass): Live BGP lookup, ASN-wide RPKI audit, RDAP/WHOIS, DNS/rDNS, CIDR, and interactive Route Map Speed Test.",
            f"- [Peering & Anti-Spam Policy]({origin}/legal/peering)",
            f"- [Service & MANRS Routing Security Policy]({origin}/legal/service)",
            f"- [Membership Policy]({origin}/legal/membership)",
            f"- [PeeringDB OAuth2 Onboarding Guide]({origin}/docs/peeringdb-setup)",
            "",
        ]
        if snap["public_profiles"]:
            lines.append("## Featured Public Member Network Cards")
            for p in snap["public_profiles"][:30]:
                slug = quote(str(p["public_slug"]))
                asn_lbl = f" (AS{p['active_asn']})" if p.get("active_asn") else ""
                lines.append(f"- [{p.get('company_name') or slug}{asn_lbl}]({origin}/u/{slug})")
            lines.append("")
        return PlainTextResponse("\n".join(lines), media_type="text/plain; charset=utf-8")

    @r.api_route("/llms-full.txt", methods=["GET", "HEAD"])
    def llms_full_txt(request: Request):
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        stats = snap["overview"]["stats"]
        origin = _origin(request, s)
        ixp_name = ex.get("ixp_name") or "OpenIX"
        ixp_short = ex.get("ixp_shortname") or "OpenIX"

        parts = [
            f"# {ixp_name} ({ixp_short}) — Full Machine-Readable Exchange Corpus",
            f"Generated: {datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}",
            f"Canonical URL: {origin}",
            f"Euro-IX IX-F v1.0 JSON: {origin}/ixf-members.json",
            f"MCP JSON-RPC 2.0 Server: {origin}/api/v1/mcp",
            "",
            f"## Summary Metrics",
            f"- Active Connected ASNs: {stats['members_count']}",
            f"- Route Server Peers: {stats['rs_peers_count']}",
            f"- Aggregate Provisioned Port Capacity: {stats['total_capacity_gbps']} Gbps",
            f"- RPKI ROA Valid Ratio: {stats['rpki_valid_pct']}%",
            f"- Peering LAN IPv4 / IPv6: {ex.get('peering_lan_v4') or 'N/A'} | {ex.get('peering_lan_v6') or 'N/A'}",
            f"- Route Servers: RS1 {ex.get('rs1_ipv4') or 'N/A'} / {ex.get('rs1_ipv6') or 'N/A'} | RS2 {ex.get('rs2_ipv4') or 'N/A'} / {ex.get('rs2_ipv6') or 'N/A'}",
            "",
        ]
        if snap["facilities"]:
            parts.append("## Colocation Facilities & Points of Presence (PoPs)")
            for f in snap["facilities"]:
                parts.append(f"- {f.get('name')} — {f.get('city') or ''}, {f.get('country') or ''} (PeeringDB Fac ID: {f.get('peeringdb_fac_id') or 'N/A'})")
            parts.append("")
        if snap["st_nodes"]:
            parts.append("## Speed Test Nodes")
            for n in snap["st_nodes"]:
                parts.append(f"- {n.get('name')} (AS{n.get('asn') or 'N/A'}) — {n.get('location') or 'Core'} | {n.get('port_speed_mbps') or 1000} Mbps | Status: {n.get('status')}")
            parts.append("")
        if snap["members"]:
            parts.append("## Active Connected Networks (ASNs)")
            parts.append("| ASN | Organization | Policy | Port Speed | Route Server | RPKI | MANRS |")
            parts.append("|---|---|---|---|---|---|---|")
            for m in snap["members"]:
                spd = f"{int(m.get('port_speed_mbps') or 0) // 1000}G" if int(m.get("port_speed_mbps") or 0) >= 1000 else f"{m.get('port_speed_mbps') or 0}M"
                parts.append(
                    f"| AS{m['asn']} | {m.get('name') or ''} | {m.get('peering_policy') or 'Open'} | {spd} | "
                    f"{'Yes' if m.get('rs_client') else 'No'} | {m.get('rpki_status') or 'valid'} | {'Yes' if m.get('is_manrs_member') else 'No'} |"
                )
            parts.append("")
        return PlainTextResponse("\n".join(parts), media_type="text/plain; charset=utf-8")

    @r.api_route("/.well-known/ard.json", methods=["GET", "HEAD"])
    @r.api_route("/.well-known/ai-catalog.json", methods=["GET", "HEAD"])
    def ard_manifest_json(request: Request):
        """Official Agentic Resource Discovery (ARD v0.91/1.0) manifest for Google Lighthouse Agentic Browsing 4/4."""
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        origin = _origin(request, s)
        ixp_name = ex.get("ixp_name") or "OpenIX"
        ixp_short = ex.get("ixp_shortname") or "OpenIX"
        host = origin.replace("https://", "").replace("http://", "").split("/")[0].split(":")[0].lower() or "openix.net"
        return JSONResponse(
            content={
                "entries": [
                    {
                        "identifier": f"urn:air:{host}:agent:a2a-card",
                        "displayName": f"{ixp_name} ({ixp_short}) A2A Agent Card",
                        "type": "application/a2a-agent-card+json",
                        "url": f"{origin}/.well-known/agent-card.json",
                        "representativeQueries": [
                            f"List connected networks and ASNs at {ixp_short}",
                            f"Inspect {ixp_short} BGP route servers, peering LAN, and Euro-IX IX-F feed",
                            f"Check {ixp_short} traffic statistics, looking glass, and peering matrix",
                        ],
                    },
                    {
                        "identifier": f"urn:air:{host}:api:openapi",
                        "displayName": f"{ixp_short} OpenIX REST & MCP API Specification",
                        "type": "application/openapi+json",
                        "url": f"{origin}/openapi.json",
                        "representativeQueries": [
                            f"Query {ixp_short} Route Server Looking Glass and RPKI ROA status",
                            f"Fetch {ixp_short} Euro-IX IX-F v1.0 JSON member directory and PoP facilities",
                            f"Inspect {ixp_short} 4-tier IXP traffic statistics and health check grade",
                        ],
                    },
                ],
            },
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=300",
                "Access-Control-Allow-Origin": "*",
            },
        )

    @r.api_route("/.well-known/agent-card.json", methods=["GET", "HEAD"])
    @r.api_route("/api/v1/agent-discovery", methods=["GET", "HEAD"])
    def agent_card_json(request: Request):
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        stats = snap["overview"]["stats"]
        origin = _origin(request, s)
        ixp_name = ex.get("ixp_name") or "OpenIX"
        ixp_short = ex.get("ixp_shortname") or "OpenIX"
        return JSONResponse({
            "schema_version": "1.0",
            "protocol": "a2a+mcp",
            "name": f"{ixp_name} Agentic IXP Gateway",
            "short_name": ixp_short,
            "version": "5.3.0",
            "url": origin,
            "description": f"Carrier-neutral Internet Exchange Point ({stats['members_count']} active ASNs, {stats['total_capacity_gbps']} Gbps capacity). Provides live BGP Looking Glass, RPKI ROA validation, Speed Test & Route Tracing, Euro-IX IX-F v1.0 JSON member directory, and authenticated MCP JSON-RPC 2.0 administration.",
            "provider": {
                "organization": ixp_name,
                "url": origin,
                "contact_email": ex.get("noc_email") or "",
            },
            "capabilities": {
                "streaming": False,
                "pushNotifications": False,
                "mcp_jsonrpc": True,
                "euro_ix_ixf_v1": True,
                "multilingual_locales": len(EU_LANG_CODES),
            },
            "endpoints": {
                "llms_txt": f"{origin}/llms.txt",
                "llms_full_txt": f"{origin}/llms-full.txt",
                "sitemap_xml": f"{origin}/sitemap.xml",
                "ixf_members_json": f"{origin}/ixf-members.json",
                "public_overview": f"{origin}/api/v1/public/overview",
                "speedtest_config": f"{origin}/api/v1/speedtest/config",
                "mcp_server": f"{origin}/api/v1/mcp",
                "openapi_spec": f"{origin}/openapi.json",
            },
            "skills": [
                {
                    "id": "ixf-member-directory",
                    "name": "Euro-IX IX-F v1.0 Member Directory",
                    "description": "Retrieve all connected ASNs, peering IPs, policies, and port capacities.",
                    "endpoint": f"{origin}/ixf-members.json",
                    "method": "GET",
                    "auth_required": False,
                },
                {
                    "id": "bgp-looking-glass-rpki",
                    "name": "BGP Looking Glass & RPKI ROA Validator",
                    "description": "Query live Route Server RIBs and perform ASN-wide RPKI ROA prefix audits.",
                    "endpoint": f"{origin}/api/v1/tools/rpki",
                    "method": "GET",
                    "auth_required": True,
                },
                {
                    "id": "speedtest-route-trace",
                    "name": "Speed Test & Live Geographic Route Trace",
                    "description": "Measure 1000/1000 Mbps throughput, RFC 3550 jitter, and live traceroute hops across exchange nodes.",
                    "endpoint": f"{origin}/api/v1/speedtest/route-trace",
                    "method": "POST",
                    "auth_required": False,
                },
                {
                    "id": "mcp-noc-automation",
                    "name": "MCP JSON-RPC 2.0 NOC Control Plane",
                    "description": "Authorized AI agents can inspect tickets, switches, members, and diagnostics via MCP.",
                    "endpoint": f"{origin}/api/v1/mcp",
                    "method": "POST",
                    "auth_required": True,
                },
            ],
        })

    @r.api_route("/.well-known/ai-plugin.json", methods=["GET", "HEAD"])
    def ai_plugin_json(request: Request):
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        origin = _origin(request, s)
        ixp_name = ex.get("ixp_name") or "OpenIX"
        ixp_short = ex.get("ixp_shortname") or "OpenIX"
        logo = ex.get("logo_light_url") or ex.get("logo_url") or "/brand/openix-favicon.png"
        if logo.startswith("/"):
            logo = f"{origin}{logo}"
        return JSONResponse({
            "schema_version": "v1",
            "name_for_human": ixp_name,
            "name_for_model": ixp_short.lower().replace("-", "_").replace(" ", "_"),
            "description_for_human": f"Carrier-neutral Internet Exchange Point portal for {ixp_name}.",
            "description_for_model": f"Query live IXP peering data, connected ASNs (Euro-IX IX-F v1.0), Speed Test nodes, and exchange policies for {ixp_name}. Read {origin}/llms.txt first.",
            "auth": {"type": "none"},
            "api": {"type": "openapi", "url": f"{origin}/openapi.json"},
            "logo_url": logo,
            "contact_email": ex.get("noc_email") or "",
            "legal_info_url": f"{origin}/legal/service",
        })

    @r.api_route("/sitemap.xml", methods=["GET", "HEAD"])
    def sitemap_xml(request: Request):
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        origin = _origin(request, s)
        today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")

        urls = [
            ("/", "1.0", "daily", today, True),
            ("/lg", "0.9", "daily", today, True),
            ("/statistics/ixp", "0.9", "daily", today, True),
            ("/statistics/infrastructure", "0.8", "daily", today, True),
            ("/statistics/vlan", "0.8", "daily", today, True),
            ("/statistics/location", "0.8", "daily", today, True),
            ("/peering-matrix", "0.85", "daily", today, True),
            ("/health-check", "0.9", "daily", today, True),
            ("/looking-glass", "0.9", "daily", today, True),
            ("/docs/peeringdb-setup", "0.8", "weekly", today, True),
            ("/legal/peering", "0.7", "monthly", today, True),
            ("/legal/service", "0.7", "monthly", today, True),
            ("/legal/membership", "0.7", "monthly", today, True),
            ("/legal/user", "0.6", "monthly", today, True),
            ("/legal/deletion", "0.6", "monthly", today, True),
            ("/ixf-members.json", "0.8", "hourly", today, False),
            ("/llms.txt", "0.8", "daily", today, False),
            ("/rss.xml", "0.7", "daily", today, False),
        ]
        for m in snap["members"]:
            mslug = str(m.get("slug") or "").strip("/")
            if mslug:
                urls.append((f"/customer/detail/{quote(mslug)}", "0.8", "daily", today, False))
        for p in snap["cms_pages"]:
            slug = str(p.get("slug") or "").strip("/")
            if slug and slug != "home":
                lm = str(p.get("updated_at") or today)[:10]
                urls.append((f"/p/{quote(slug)}", "0.8", "weekly", lm, True))
        for prof in snap["public_profiles"]:
            slug = str(prof.get("public_slug") or "").strip("/")
            if slug:
                lm = str(prof.get("updated_at") or today)[:10]
                urls.append((f"/u/{quote(slug)}", "0.7", "weekly", lm, True))
        for cp in snap.get("community_posts", []):
            cslug = str(cp.get("slug") or "").strip("/")
            if cslug:
                lm = str(cp.get("updated_at") or cp.get("created_at") or today)[:10]
                urls.append((f"/post/{quote(cslug)}", "0.75", "weekly", lm, False))

        xml_items = []
        for path, prio, freq, lastmod, multilingual in urls:
            loc = _html.escape(f"{origin}{path}")
            alt_tags = ""
            if multilingual:
                alt_tags = "\n".join(
                    f'    <xhtml:link rel="alternate" hreflang="{lc}" href="{loc}?lang={lc}"/>'
                    for lc in EU_LANG_CODES
                ) + f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{loc}"/>\n'
            xml_items.append(
                f"  <url>\n"
                f"    <loc>{loc}</loc>\n"
                f"    <lastmod>{_html.escape(lastmod)}</lastmod>\n"
                f"    <changefreq>{freq}</changefreq>\n"
                f"    <priority>{prio}</priority>\n"
                f"{alt_tags}"
                f"  </url>"
            )

        xml = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
            '        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
            + "\n".join(xml_items)
            + "\n</urlset>\n"
        )
        return Response(content=xml, media_type="application/xml; charset=utf-8")

    @r.api_route("/rss.xml", methods=["GET", "HEAD"])
    def rss_xml(request: Request):
        """RSS 2.0 + WebSub discovery feed for search engines, Ping-O-Matic, and PubSubHubbub."""
        snap = _load_public_snapshot()
        s = snap["settings_full"]
        ex = snap["overview"]["exchange"]
        stats = snap["overview"]["stats"]
        origin = _origin(request, s)
        ixp_name = (ex.get("ixp_name") or "OpenIX").strip()
        ixp_short = (ex.get("ixp_shortname") or "OpenIX").strip()
        pub_date = datetime.datetime.now(datetime.timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")

        items = [
            (
                f"{ixp_name} ({ixp_short}) — {stats['members_count']} Connected Networks",
                f"{origin}/",
                f"{ixp_name} carrier-neutral Internet Exchange operating {stats['members_count']} active ASNs with {stats['total_capacity_gbps']} Gbps capacity.",
                f"{origin}/#overview-{pub_date[:16]}",
            ),
            (
                f"{ixp_short} Route Server Looking Glass & BGP Diagnostics",
                f"{origin}/lg",
                f"Inspect live BGP Route Server sessions, RPKI ROA filtering, and peering policies on {ixp_short}.",
                f"{origin}/lg",
            ),
            (
                f"{ixp_short} Live Traffic Statistics",
                f"{origin}/statistics/ixp",
                f"Aggregate IXP, switch, VLAN, and PoP telemetry graphs for {ixp_short}.",
                f"{origin}/statistics/ixp",
            ),
        ]
        for m in snap["members"][:50]:
            mslug = str(m.get("slug") or "").strip("/")
            if mslug:
                items.append((
                    f"AS{m['asn']} — {m.get('shortname') or m.get('name')} at {ixp_short}",
                    f"{origin}/customer/detail/{quote(mslug)}",
                    f"Connected network AS{m['asn']} ({m.get('name') or ''}), policy: {m.get('peering_policy') or 'Open'}, RPKI: {m.get('rpki_status') or 'valid'}.",
                    f"{origin}/customer/detail/{quote(mslug)}",
                ))

        xml_items = "\n".join(
            f"    <item>\n"
            f"      <title>{_html.escape(t)}</title>\n"
            f"      <link>{_html.escape(link)}</link>\n"
            f"      <guid isPermaLink=\"false\">{_html.escape(guid)}</guid>\n"
            f"      <pubDate>{pub_date}</pubDate>\n"
            f"      <description>{_html.escape(desc)}</description>\n"
            f"    </item>"
            for t, link, desc, guid in items
        )
        rss = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n'
            "  <channel>\n"
            f"    <title>{_html.escape(ixp_name)}</title>\n"
            f"    <link>{_html.escape(origin)}/</link>\n"
            f"    <description>{_html.escape(ixp_name)} — Internet Exchange Point Directory &amp; Telemetry Feed</description>\n"
            f'    <atom:link href="{_html.escape(origin)}/rss.xml" rel="self" type="application/rss+xml"/>\n'
            '    <atom:link href="https://pubsubhubbub.appspot.com/" rel="hub"/>\n'
            f"    <lastBuildDate>{pub_date}</lastBuildDate>\n"
            f"{xml_items}\n"
            "  </channel>\n"
            "</rss>\n"
        )
        return Response(content=rss, media_type="application/rss+xml; charset=utf-8")

    return r
