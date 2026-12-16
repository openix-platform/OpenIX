#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Visual Page Builder, 4-Theme Engine & Multi-Language CMS Router.

Provides an Elementor-style section/column (Kanban) page builder, multi-page CMS,
dynamic mega-menu & auth-button configurator, footer designer, and 4 public homepage
theme models with full per-language translation support and clean OpenIX defaults.
"""
import datetime
import json
import re
import secrets
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from database import DATA_DIR, get_conn, get_settings_dict, record_audit

LOGOS_DIR = DATA_DIR / "logos"
LOGOS_DIR.mkdir(parents=True, exist_ok=True)


def init_cms_tables() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS cms_pages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                slug TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                is_homepage INTEGER DEFAULT 0,
                is_published INTEGER DEFAULT 1,
                seo_title TEXT DEFAULT '',
                seo_description TEXT DEFAULT '',
                layout_json TEXT NOT NULL,
                translations_json TEXT DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cms_config (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        conn.commit()
    finally:
        conn.close()


def _now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _slugify(raw: str) -> str:
    s = re.sub(r"[^a-z0-9-]+", "-", (raw or "").strip().lower()).strip("-")
    return s or f"page-{secrets.token_hex(3)}"


def _clean_brand(s: dict[str, Any]) -> dict[str, str]:
    """Return configured brand or clean generic OpenIX defaults (zero hardcoded tenant data)."""
    ixp_name = (s.get("ixp_name") or "").strip() or "OpenIX Internet Exchange"
    ixp_short = (s.get("ixp_shortname") or "").strip() or "OpenIX"
    noc_email = (s.get("noc_email") or "").strip() or "noc@yourmail.com"
    abuse_email = (s.get("abuse_email") or "").strip() or "abuse@yourmail.com"
    city = (s.get("city") or "").strip()
    country = (s.get("country") or "").strip()
    location = ", ".join(x for x in (city, country) if x) or "Regional Interconnection Hub"
    return {
        "ixp_name": ixp_name,
        "ixp_short": ixp_short,
        "noc_email": noc_email,
        "abuse_email": abuse_email,
        "location": location,
    }


def build_default_design() -> dict[str, Any]:
    return {
        "homepage_theme": "editorial-slider",  # editorial-slider | swiss-enterprise | bento-modern | minimal-carrier
        "primary_color": "#047857",
        "secondary_color": "#0b1322",
        "accent_color": "#059669",
        "button_radius": "rounded",  # sharp | rounded | pill
        "default_color_mode": "light",  # light | dark
        "header_style": "sticky",  # sticky | solid | transparent
    }


def build_default_navigation(s: dict[str, Any]) -> dict[str, Any]:
    b = _clean_brand(s)
    return {
        "show_login_btn": True,
        "login_btn_label": "Sign In",
        "login_btn_label_tr": "Giriş Yap",
        "login_btn_href": "/login",
        "show_register_btn": True,
        "register_btn_label": "Connect Network",
        "register_btn_label_tr": "Ağınızı Bağlayın",
        "register_btn_href": "/register",
        "menus": [
            {
                "id": "menu-exchange",
                "label": "Exchange",
                "label_tr": "Kurumsal",
                "items": [
                    {
                        "id": "mi-services",
                        "label": "Interconnection Services",
                        "label_tr": "Arabağlantı Hizmetleri",
                        "desc": "Public Peering, Private Interconnect & regional reach",
                        "desc_tr": "Public Peering, PNI ve bölgesel erişim",
                        "href": "/#services",
                        "icon": "layers",
                        "external": False,
                    },
                    {
                        "id": "mi-why",
                        "label": f"Why {b['ixp_short']}?",
                        "label_tr": f"Neden {b['ixp_short']}?",
                        "desc": "Carrier neutrality, low latency & MANRS routing trust",
                        "desc_tr": "Tarafsız yönetişim, düşük gecikme ve MANRS güvenliği",
                        "href": "/#why-peer",
                        "icon": "compass",
                        "external": False,
                    },
                    {
                        "id": "mi-pops",
                        "label": "Points of Presence",
                        "label_tr": "Bağlantı Noktaları (PoP)",
                        "desc": "Regional datacenter hubs & fiber cross-connects",
                        "desc_tr": "Bölgesel veri merkezi düğümleri ve optik portlar",
                        "href": "/#facilities",
                        "icon": "map-pin",
                        "external": False,
                    },
                    {
                        "id": "mi-onboarding",
                        "label": "How to Connect",
                        "label_tr": "Nasıl Bağlanılır?",
                        "desc": "4-step onboarding from PeeringDB to live traffic",
                        "desc_tr": "4 adımda hızlı üye kaydı ve port aktivasyonu",
                        "href": "/#onboarding",
                        "icon": "activity",
                        "external": False,
                    },
                ],
            },
            {
                "id": "menu-peering",
                "label": "Peering",
                "label_tr": "Peering",
                "items": [
                    {
                        "id": "mi-networks",
                        "label": "Connected Networks",
                        "label_tr": "Bağlı Ağlar",
                        "desc": "Active autonomous systems & routing hygiene",
                        "desc_tr": "Aktif otonom sistemler ve MANRS rozetleri",
                        "href": "/#networks",
                        "icon": "users",
                        "external": False,
                    },
                    {
                        "id": "mi-matrix",
                        "label": "Peering Matrix",
                        "label_tr": "Peering Matrisi",
                        "desc": "Interactive multilateral & bilateral peer directory",
                        "desc_tr": "İkili ve çoklu peering oturumlarını yönetin",
                        "href": "/peering-matrix",
                        "icon": "network",
                        "external": False,
                    },
                    {
                        "id": "mi-stats",
                        "label": "Traffic Statistics",
                        "label_tr": "Trafik İstatistikleri",
                        "desc": "Overall IXP, switch, VLAN & facility graphs",
                        "desc_tr": "Genel IXP, switch, VLAN ve veri merkezi grafikleri",
                        "href": "/statistics/ixp",
                        "icon": "activity",
                        "external": False,
                    },
                    {
                        "id": "mi-rs-lg",
                        "label": "Route Server Looking Glass",
                        "label_tr": "Route Server Looking Glass",
                        "desc": "Live BGP peers, filtered prefixes & RFC 8092 communities",
                        "desc_tr": "Canlı BGP komşuları, filtreli prefix'ler ve topluluk kodları",
                        "href": "/lg",
                        "icon": "search",
                        "external": False,
                    },
                    {
                        "id": "mi-lg",
                        "label": "Network Tools & Speed Test",
                        "label_tr": "Ağ Araçları & Hız Testi",
                        "desc": "Live BGP diagnostics, RPKI, RDAP & 1000 Mbps speed test",
                        "desc_tr": "Canlı RPKI, RDAP, DNS ve 1000 Mbps hız testi",
                        "href": "/looking-glass",
                        "icon": "compass",
                        "external": False,
                    },
                    {
                        "id": "mi-ixf",
                        "label": "Euro-IX IX-F v1.0 Feed",
                        "label_tr": "Euro-IX IX-F v1.0 JSON",
                        "desc": "Machine-readable public member JSON export",
                        "desc_tr": "Euro-IX ve PeeringDB uyumlu açık üye JSON akışı",
                        "href": "/ixf-members.json",
                        "icon": "file-json",
                        "external": True,
                    },
                ],
            },
            {
                "id": "menu-governance",
                "label": "Governance",
                "label_tr": "Politikalar",
                "items": [
                    {
                        "id": "mi-pol-peering",
                        "label": "Peering & Anti-Spam Policy",
                        "label_tr": "Peering & Anti-Spam Politikası",
                        "desc": "Bilateral etiquette & anti-spam rules",
                        "desc_tr": "İkili peering kuralları ve hız sınırlamaları",
                        "href": "/legal/peering",
                        "icon": "file-check",
                        "external": False,
                    },
                    {
                        "id": "mi-pol-service",
                        "label": "Service & MANRS Policy",
                        "label_tr": "Hizmet & MANRS Politikası",
                        "desc": "Layer-2 fabric standards & routing security",
                        "desc_tr": "Layer-2 altyapı kuralları ve yönlendirme güvenliği",
                        "href": "/legal/service",
                        "icon": "shield",
                        "external": False,
                    },
                    {
                        "id": "mi-pol-member",
                        "label": "Membership Policy",
                        "label_tr": "Üyelik Politikası",
                        "desc": "Eligibility, NOC contact & LOA standards",
                        "desc_tr": "Üyelik uygunluğu, NOC iletişimi ve LOA standartları",
                        "href": "/legal/membership",
                        "icon": "users",
                        "external": False,
                    },
                    {
                        "id": "mi-pol-gdpr",
                        "label": "GDPR Erasure Policy",
                        "label_tr": "KVKK & GDPR Veri Silme",
                        "desc": "Right to erasure & data anonymization",
                        "desc_tr": "Unutulma hakkı ve hesap silme süreci",
                        "href": "/legal/deletion",
                        "icon": "file-check",
                        "external": False,
                    },
                ],
            },
        ],
    }


def build_default_footer(s: dict[str, Any]) -> dict[str, Any]:
    b = _clean_brand(s)
    return {
        "description": f"{b['ixp_name']} operates a carrier-neutral interconnection ecosystem aligned with MANRS routing security and Euro-IX open transparency standards.",
        "description_tr": f"{b['ixp_name']}, MANRS yönlendirme güvenliği ve Euro-IX açık şeffaflık standartları doğrultusunda işletilen taşıyıcıdan bağımsız arabağlantı ekosistemidir.",
        "noc_email": b["noc_email"],
        "abuse_email": b["abuse_email"],
        "show_badges": True,
        "show_ticket_link": True,
        "copyright_text": f"© {datetime.datetime.now().year} {b['ixp_name']}",
        "columns": [
            {
                "id": "fc-gov",
                "title": "Governance & Policies",
                "title_tr": "Kurumsal & Politikalar",
                "links": [
                    {"label": "Peering & Anti-Spam Policy", "label_tr": "Peering & Anti-Spam Politikası", "href": "/legal/peering", "external": False},
                    {"label": "Service & MANRS Policy", "label_tr": "Hizmet & MANRS Politikası", "href": "/legal/service", "external": False},
                    {"label": "Membership Policy", "label_tr": "Üyelik Politikası", "href": "/legal/membership", "external": False},
                    {"label": "User Account Security", "label_tr": "Kullanıcı Hesap Güvenliği", "href": "/legal/user", "external": False},
                    {"label": "GDPR Erasure Policy", "label_tr": "KVKK & GDPR Veri Silme", "href": "/legal/deletion", "external": False},
                ],
            },
            {
                "id": "fc-quick",
                "title": "Quick Links",
                "title_tr": "Hızlı Bağlantılar",
                "links": [
                    {"label": "Member Sign In", "label_tr": "Üye Girişi", "href": "/login", "external": False},
                    {"label": "Connect Network", "label_tr": "Ağınızı Bağlayın", "href": "/register", "external": False},
                    {"label": "Route Server LG", "label_tr": "Route Server LG", "href": "/lg", "external": False},
                    {"label": "Traffic Statistics", "label_tr": "Trafik İstatistikleri", "href": "/statistics/ixp", "external": False},
                    {"label": "Peering Matrix", "label_tr": "Peering Matrisi", "href": "/peering-matrix", "external": False},
                    {"label": "Network Tools", "label_tr": "Ağ Araçları", "href": "/looking-glass", "external": False},
                    {"label": "IX-F v1.0 Member JSON", "label_tr": "IX-F v1.0 Üye JSON", "href": "/ixf-members.json", "external": True},
                ],
            },
        ],
    }


def build_default_home_layout(s: dict[str, Any]) -> list[dict[str, Any]]:
    """Return a clean, full-featured Elementor/Kanban section tree for the homepage."""
    b = _clean_brand(s)
    ixp = b["ixp_name"]
    short = b["ixp_short"]
    return [
        {
            "id": "sec-hero",
            "anchor": "hero",
            "bg": "dark",
            "padding": "none",
            "columns": [
                [
                    {
                        "id": "blk-hero-slider",
                        "type": "hero_slider",
                        "props": {
                            "slides": [
                                {
                                    "image": "/slides/slide-1.webp?v=2",
                                    "tab": "Interconnection",
                                    "tab_tr": "Arabağlantı",
                                    "eyebrow": f"Carrier-Neutral Internet Exchange · {b['location']}",
                                    "eyebrow_tr": f"Taşıyıcıdan Bağımsız İnternet Değişim Noktası · {b['location']}",
                                    "title": f"Direct, Neutral Peering & Regional Interconnection on {ixp}",
                                    "title_tr": f"{ixp} ile Doğrudan ve Tarafsız Bölgesel Arabağlantı",
                                    "desc": "Connecting internet service providers, cloud platforms, content networks, and enterprises through a resilient, low-latency peering fabric.",
                                    "desc_tr": "İnternet servis sağlayıcıları, bulut platformları, içerik ağları ve kurumsal operatörler için taşıyıcıdan bağımsız, yüksek performanslı yerel arabağlantı ekosistemi.",
                                    "ctaPrimary": "Connect Your Network",
                                    "ctaPrimary_tr": "Ağınızı Bağlayın",
                                    "primaryHref": "/register",
                                    "ctaSecondary": "Connected Networks",
                                    "ctaSecondary_tr": "Bağlı Ağları İncele",
                                    "secondaryHref": "#networks",
                                },
                                {
                                    "image": "/slides/slide-2.webp?v=2",
                                    "tab": "Neutral Fabric",
                                    "tab_tr": "Tarafsız Altyapı",
                                    "eyebrow": "Carrier-Neutral Tier-III Ecosystem",
                                    "eyebrow_tr": "Taşıyıcıdan Bağımsız Tier-III Ekosistem",
                                    "title": "Keep Regional Traffic Local with Sub-Millisecond Efficiency",
                                    "title_tr": "Tek Bağlantı ile Düşük Gecikmeli Bölgesel Trafik Değişimi",
                                    "desc": "Exchange traffic directly at the edge instead of routing through expensive international transit—lowering latency and transit spend.",
                                    "desc_tr": "Yerel trafiği yurt dışı transit hatlara çıkarmadan doğrudan değişim noktasında sonlandırın; gecikmeyi ve transit maliyetlerini kalıcı olarak azaltın.",
                                    "ctaPrimary": "Explore Services",
                                    "ctaPrimary_tr": "Hizmetleri Keşfet",
                                    "primaryHref": "#services",
                                    "ctaSecondary": "Points of Presence",
                                    "ctaSecondary_tr": "Bağlantı Noktaları",
                                    "secondaryHref": "#facilities",
                                },
                                {
                                    "image": "/slides/slide-3.webp?v=2",
                                    "tab": "Optical Scale",
                                    "tab_tr": "Optik Kapasite",
                                    "eyebrow": "1G to 400G Optical Connectivity",
                                    "eyebrow_tr": "1G'den 400G'ye Esnek Optik Portlar",
                                    "title": "High-Density Fiber Ports Built for Modern Traffic Growth",
                                    "title_tr": "Büyüyen Trafiğinize Uyum Sağlayan Yüksek Yoğunluklu Fiber Erişim",
                                    "desc": "Flexible 1G, 10G, 25G, 40G, 100G, and 400G optical interfaces with resilient link aggregation and streamlined SMF-LC cross-connect delivery.",
                                    "desc_tr": "1G, 10G, 25G, 40G, 100G ve 400G optik port seçenekleri, yedekli LACP port grupları ve hızlı tek modlu fiber çapraz bağlantı teslimatı.",
                                    "ctaPrimary": "Request a Port",
                                    "ctaPrimary_tr": "Port Talebi Oluştur",
                                    "primaryHref": "/register",
                                    "ctaSecondary": "How to Connect",
                                    "ctaSecondary_tr": "Nasıl Bağlanılır?",
                                    "secondaryHref": "#onboarding",
                                },
                                {
                                    "image": "/slides/slide-4.webp?v=2",
                                    "tab": "24/7 NOC",
                                    "tab_tr": "7/24 NOC Ekibi",
                                    "eyebrow": "Always-On Operations & Engineering",
                                    "eyebrow_tr": "Kesintisiz Operasyon & Uzman Mühendislik",
                                    "title": "Proactive 24/7 Network Operations & Direct Specialist Support",
                                    "title_tr": "7/24 Proaktif İzleme ve Doğrudan Mühendislik Desteği",
                                    "desc": "Backed by dedicated network engineers, automated health assurance, and a unified member support portal engineered for uninterrupted carrier operations.",
                                    "desc_tr": "Deneyimli ağ operasyon ekibimiz, kesintisiz izleme altyapımız ve şeffaf üye destek portalımızla her bağlantı noktasında kurumsal süreklilik sunuyoruz.",
                                    "ctaPrimary": "Member Sign In",
                                    "ctaPrimary_tr": "Üye Portalına Gir",
                                    "primaryHref": "/login",
                                    "ctaSecondary": "Service Standards",
                                    "ctaSecondary_tr": "Politikalarımız",
                                    "secondaryHref": "/legal/service",
                                },
                                {
                                    "image": "/slides/slide-5.webp?v=2",
                                    "tab": "Multi-PoP",
                                    "tab_tr": "Çoklu PoP",
                                    "eyebrow": "Multi-City Regional Interconnection",
                                    "eyebrow_tr": "Çoklu Lokasyon Bölgesel Erişim",
                                    "title": "Seamless Regional Reach Across Strategic Datacenter Hubs",
                                    "title_tr": "Stratejik Veri Merkezi Düğümleri Arasında Kesintisiz Peering",
                                    "desc": "Expand your peering footprint across regional markets through one harmonized multi-PoP exchange community.",
                                    "desc_tr": "Bölgesel ağları tek bir uyumlu değişim çatısı altında buluşturarak peering erişiminizi zahmetsizce genişletin.",
                                    "ctaPrimary": "View PoP Locations",
                                    "ctaPrimary_tr": "PoP Lokasyonları",
                                    "primaryHref": "#facilities",
                                    "ctaSecondary": "Connect Network",
                                    "ctaSecondary_tr": "Ağınızı Bağlayın",
                                    "secondaryHref": "/register",
                                },
                                {
                                    "image": "/slides/slide-6.webp?v=2",
                                    "tab": "MANRS & Euro-IX",
                                    "tab_tr": "MANRS & Euro-IX",
                                    "eyebrow": "International Standards & Open Governance",
                                    "eyebrow_tr": "Uluslararası Standartlar & Şeffaf Yönetişim",
                                    "title": "Committed to Global Routing Security & European IXP Standards",
                                    "title_tr": "Küresel Yönlendirme Güvenliği ve Avrupa IXP Standartları",
                                    "desc": f"{short} operates under MANRS routing security principles and Euro-IX transparency standards to protect every connected network.",
                                    "desc_tr": f"{short}, MANRS yönlendirme güvenliği ilkeleri ve Euro-IX açık yönetişim standartlarıyla güvenli ve şeffaf internet arabağlantısı sağlar.",
                                    "ctaPrimary": "Governance & Policies",
                                    "ctaPrimary_tr": "Yönetişim & Politikalar",
                                    "primaryHref": "/legal/peering",
                                    "ctaSecondary": "Connected Networks",
                                    "ctaSecondary_tr": "Bağlı Ağlar",
                                    "secondaryHref": "#networks",
                                },
                            ]
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-stats",
            "anchor": "stats",
            "bg": "muted",
            "padding": "compact",
            "columns": [
                [
                    {
                        "id": "blk-stats-bar",
                        "type": "stats_bar",
                        "props": {
                            "showLiveCounts": True,
                            "showBadges": True,
                            "portSpeedLabel": "1G – 400G",
                            "nocLabel": "24/7",
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-why",
            "anchor": "why-peer",
            "bg": "white",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-why-grid",
                        "type": "feature_grid",
                        "props": {
                            "eyebrow": "Why Interconnect Here",
                            "eyebrow_tr": "Neden Bizimle Peering Yapmalısınız?",
                            "title": "Neutral Interconnection Engineered for Regional Performance",
                            "title_tr": "Bölgesel İnternet Ekosistemi İçin Tarafsız ve Güçlü Omurga",
                            "subtitle": f"{ixp} brings together network operators, cloud platforms, and content providers on a transparent, scalable interconnection fabric.",
                            "subtitle_tr": f"{ixp}, operatörlerin ve içerik sağlayıcıların doğrudan buluştuğu, şeffaf ve ölçeklenebilir modern bir arabağlantı platformudur.",
                            "cols": 3,
                            "items": [
                                {"icon": "zap", "title": "Sub-Millisecond Local Exchange", "title_tr": "Milisaniye Altı Yerel Trafik", "desc": "Keep regional traffic on the shortest direct path—dramatically reducing latency and jitter.", "desc_tr": "Bölgesel kullanıcı ve içerik trafiğini yurt dışına dolaştırmadan en kısa yoldan değiştirin."},
                                {"icon": "building", "title": "100% Carrier & Facility Neutral", "title_tr": "%100 Taşıyıcıdan Bağımsız", "desc": "Independent governance with equal interconnection terms for ISPs, cloud, and enterprise networks.", "desc_tr": "Hiçbir telekom operatörüne bağımlı olmayan tarafsız yönetişim modeliyle eşit arabağlantı şartları."},
                                {"icon": "globe", "title": "Multi-PoP Regional Reach", "title_tr": "Çoklu PoP Bölgesel Erişim", "desc": "Connect once to reach networks across regional datacenter facilities.", "desc_tr": "Bölgesel veri merkezi düğümleri arasında tek peering çatısı altında kesintisiz erişim."},
                                {"icon": "shield", "title": "MANRS Routing Security", "title_tr": "MANRS Yönlendirme Güvenliği", "desc": "Aligned with global MANRS norms and strict Layer-2 isolation to protect participants.", "desc_tr": "Uluslararası MANRS ilkeleri ve katı Layer-2 izolasyonu ile temiz ve güvenli peering ortamı."},
                                {"icon": "headphones", "title": "24/7 Dedicated NOC Operations", "title_tr": "7/24 Özel NOC Operasyonu", "desc": "Proactive monitoring, streamlined LOA cross-connect delivery, and specialist support.", "desc_tr": "Kesintisiz ağ izleme, hızlı LOA çapraz bağlantı süreçleri ve uzman mühendislik desteği."},
                                {"icon": "lock", "title": "Lower Transit Spend", "title_tr": "Öngörülebilir Maliyet Avantajı", "desc": "Offload high-volume regional traffic from metered IP transit onto predictable port capacity.", "desc_tr": "Yüksek hacimli bölgesel trafiği IP transit faturalarından çıkararak sabit port modeliyle tasarruf edin."},
                            ],
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-services",
            "anchor": "services",
            "bg": "muted",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-services",
                        "type": "service_cards",
                        "props": {
                            "eyebrow": "Interconnection Portfolio",
                            "eyebrow_tr": "Arabağlantı Hizmetlerimiz",
                            "title": "Flexible Peering & Interconnection Services",
                            "title_tr": "Her Ölçekteki Ağ İçin Kurumsal Peering Çözümleri",
                            "ctaLabel": "Request Service",
                            "ctaLabel_tr": "Başvuru Yap",
                            "ctaHref": "/register",
                            "items": [
                                {"tag": "MULTILATERAL", "tag_tr": "ÇOKLU PEERING", "icon": "network", "title": "Public Peering", "title_tr": "Public Peering", "desc": "Exchange traffic with ISPs, CDNs, cloud platforms, and enterprises over a single shared port.", "desc_tr": "Tek bir fiziksel bağlantı ile tüm bağlı ISS'ler, CDN'ler, bulut sağlayıcıları ve kurumsal ağlarla doğrudan trafik değişimi yapın.", "points": ["1G to 400G scalable optical ports", "Broad reach with one peering agreement", "Self-service member portal & matrix"], "points_tr": ["1G – 400G esnek port hızları", "Tek oturumla geniş bölgesel erişim", "Üye portalından anlık peering yönetimi"]},
                                {"tag": "DEDICATED", "tag_tr": "ÖZEL ARABAĞLANTI", "icon": "waypoints", "title": "Private Interconnect (PNI)", "title_tr": "Private Interconnect (PNI)", "desc": "Dedicated, isolated point-to-point Layer-2 capacity directly between bilateral partner networks.", "desc_tr": "İş ortaklarınızla paylaşımlı ağdan izole, yüksek kapasiteli noktadan noktaya özel Layer-2 bağlantılar kurun.", "points": ["Fully isolated private VLAN channels", "Deterministic ultra-low latency", "Rapid provisioning across existing ports"], "points_tr": ["Tamamen izole özel VLAN kanalları", "Garantili düşük gecikme performansı", "İkili anlaşmalar için hızlı devreye alma"]},
                                {"tag": "MULTI-CITY", "tag_tr": "BÖLGESEL ERİŞİM", "icon": "globe", "title": "Multi-PoP & Remote Reach", "title_tr": "Çoklu PoP & Uzak Peering", "desc": "Extend your peering presence across connected datacenter hubs seamlessly.", "desc_tr": "Farklı şehir ve veri merkezlerindeki ağlara ek fiziksel yatırım yapmadan tek portla ulaşın.", "points": ["Regional multi-PoP hub connectivity", "Direct gateway into European ecosystems", "Unified onboarding and operations"], "points_tr": ["Bölgesel çoklu PoP erişimi", "Avrupa peering ekosistemine doğrudan kapı", "Merkezi üye yönetimi ve tek sözleşme"]},
                                {"tag": "ECOSYSTEM", "tag_tr": "EKOSİSTEM", "icon": "server", "title": "Cloud, Content & Gaming", "title_tr": "Bulut, İçerik & Oyun Ağları", "desc": "Deliver congestion-free paths for streaming media, cloud SaaS, hosting, and gaming platforms.", "desc_tr": "Video akışı, bulut uygulamaları, SaaS ve oyun platformları için tıkanıklıksız son kullanıcı erişimi.", "points": ["Superior end-user responsiveness", "Peak-hour resilience without congestion", "Automated PeeringDB visibility"], "points_tr": ["Yüksek kaliteli kullanıcı deneyimi", "Yoğun saatlerde darboğazsız kapasite", "Otomatik PeeringDB görünürlüğü"]},
                            ],
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-onboarding",
            "anchor": "onboarding",
            "bg": "white",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-steps",
                        "type": "steps_roadmap",
                        "props": {
                            "eyebrow": "Onboarding Process",
                            "eyebrow_tr": "Katılım Süreci",
                            "title": "Connect Your Network in 4 Steps",
                            "title_tr": "4 Adımda Ağınızı Bağlayın",
                            "steps": [
                                {"num": "01", "title": "Eligibility & PeeringDB", "title_tr": "Uygunluk & PeeringDB", "desc": "Submit your application through our member portal using your public ASN and PeeringDB record.", "desc_tr": "Kendi ASN numaranız ve güncel PeeringDB kaydınızla üye portalından dakikalar içinde başvurun."},
                                {"num": "02", "title": "PoP & Port Selection", "title_tr": "Lokasyon & Port Seçimi", "desc": "Choose your preferred regional hub and optical port speed from 1G up to 400G.", "desc_tr": "İhtiyacınıza uygun veri merkezi düğümünü ve 1G – 400G arası optik port kapasitenizi belirleyin."},
                                {"num": "03", "title": "LOA & Cross-Connect", "title_tr": "LOA & Fiber Çapraz Bağlantı", "desc": "Receive your digital Letter of Authorization (LOA) to complete single-mode fiber patching.", "desc_tr": "Yetki Belgeniz (LOA) dijital olarak düzenlenir ve veri merkezi fiber bağlantınız sonlandırılır."},
                                {"num": "04", "title": "Activation & Go Live", "title_tr": "Aktivasyon & Canlı Peering", "desc": "Once link validation completes, join the peering ecosystem and exchange traffic immediately.", "desc_tr": "Port doğrulamasının ardından ağınız aktif hale gelir ve tüm üyelerle trafik değişimine başlarsınız."},
                            ],
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-networks",
            "anchor": "networks",
            "bg": "muted",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-live-traffic",
                        "type": "live_traffic_widget",
                        "props": {
                            "eyebrow": "Live Fabric Telemetry",
                            "eyebrow_tr": "Canlı Ağ Telemetrisi",
                            "title": "Aggregate Network Traffic",
                            "title_tr": "Genel Ağ Trafiği",
                            "subtitle": f"Real-time combined throughput across all active interfaces on {short}.",
                            "subtitle_tr": f"{short} üzerindeki tüm aktif arayüzlerden geçen anlık toplam ağ trafiği.",
                            "metric_scope": "all",
                            "metric_type": "bits",
                            "default_range": "24h",
                            "selected_interfaces": [],
                            "switch_id": "",
                            "member_id": "",
                            "showStats": True,
                            "showRangePicker": True,
                            "showDirectoryCta": True,
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-facilities",
            "anchor": "facilities",
            "bg": "white",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-live-pops",
                        "type": "live_pops",
                        "props": {
                            "eyebrow": "Regional Footprint",
                            "eyebrow_tr": "Bölgesel Lokasyonlar",
                            "title": "Points of Presence",
                            "title_tr": "Bağlantı Noktalarımız (Points of Presence)",
                            "subtitle": "Strategic regional interconnection hubs with direct SMF-LC cross-connect provisioning and LOA issuance.",
                            "subtitle_tr": "Doğrudan tek modlu fiber çapraz bağlantı (SMF-LC) ve dijital LOA desteği sunan stratejik düğümlerimiz.",
                        },
                    }
                ]
            ],
        },
        {
            "id": "sec-cta",
            "anchor": "contact",
            "bg": "dark",
            "padding": "normal",
            "columns": [
                [
                    {
                        "id": "blk-cta",
                        "type": "cta_banner",
                        "props": {
                            "title": f"Ready to Join the {short} Interconnection Ecosystem?",
                            "title_tr": f"{short} Ekosistemine Katılmaya Hazır mısınız?",
                            "subtitle": "Apply online through our member portal or reach our 24/7 NOC & peering desk by email.",
                            "subtitle_tr": "Üye portalından hızlıca başvurun veya peering ve teknik sorularınız için 7/24 NOC ekibimize e-posta ile ulaşın.",
                            "primaryLabel": "Connect Your Network",
                            "primaryLabel_tr": "Ağınızı Bağlayın",
                            "primaryHref": "/register",
                            "showEmail": True,
                        },
                    }
                ]
            ],
        },
    ]


def _ensure_cms_seeded(conn) -> None:
    s = get_settings_dict(conn)
    now = _now_iso()
    has_home = conn.execute("SELECT id FROM cms_pages WHERE is_homepage=1 OR slug='home' LIMIT 1").fetchone()
    if not has_home:
        layout = build_default_home_layout(s)
        b = _clean_brand(s)
        conn.execute(
            """INSERT INTO cms_pages (slug, title, is_homepage, is_published, seo_title, seo_description, layout_json, translations_json, created_at, updated_at)
               VALUES ('home', ?, 1, 1, ?, ?, ?, '{}', ?, ?)""",
            (
                "Homepage",
                s.get("site_title") or b["ixp_name"],
                s.get("meta_description") or "",
                json.dumps(layout, ensure_ascii=False),
                now,
                now,
            ),
        )
    for key, builder in (
        ("design", lambda: build_default_design()),
        ("navigation", lambda: build_default_navigation(s)),
        ("footer", lambda: build_default_footer(s)),
    ):
        row = conn.execute("SELECT key FROM cms_config WHERE key=?", (key,)).fetchone()
        if not row:
            conn.execute(
                "INSERT INTO cms_config (key, value_json, updated_at) VALUES (?, ?, ?)",
                (key, json.dumps(builder(), ensure_ascii=False), now),
            )
    conn.commit()


def _load_config(conn) -> dict[str, Any]:
    _ensure_cms_seeded(conn)
    out = {}
    for row in conn.execute("SELECT key, value_json FROM cms_config").fetchall():
        try:
            out[row["key"]] = json.loads(row["value_json"])
        except Exception:
            out[row["key"]] = {}
    return out


def _serialize_page(row) -> dict[str, Any]:
    d = dict(row)
    try:
        d["layout"] = json.loads(d.pop("layout_json") or "[]")
    except Exception:
        d["layout"] = []
    try:
        d["translations"] = json.loads(d.pop("translations_json") or "{}")
    except Exception:
        d["translations"] = {}
    d["is_homepage"] = bool(d.get("is_homepage"))
    d["is_published"] = bool(d.get("is_published"))
    return d


class CmsPageCreateIn(BaseModel):
    slug: str = Field(..., min_length=1, max_length=80)
    title: str = Field(..., min_length=1, max_length=160)
    seo_title: str = ""
    seo_description: str = ""
    is_published: bool = True
    layout: Optional[list[dict[str, Any]]] = None
    translations: Optional[dict[str, Any]] = None


class CmsPageUpdateIn(BaseModel):
    slug: Optional[str] = None
    title: Optional[str] = None
    seo_title: Optional[str] = None
    seo_description: Optional[str] = None
    is_published: Optional[bool] = None
    is_homepage: Optional[bool] = None
    layout: Optional[list[dict[str, Any]]] = None
    translations: Optional[dict[str, Any]] = None


class CmsConfigUpdateIn(BaseModel):
    design: Optional[dict[str, Any]] = None
    navigation: Optional[dict[str, Any]] = None
    footer: Optional[dict[str, Any]] = None


def build_cms_router(require_admin) -> APIRouter:
    init_cms_tables()
    r = APIRouter(prefix="/api/v1")

    @r.get("/public/cms/bootstrap")
    def public_cms_bootstrap():
        conn = get_conn()
        try:
            cfg = _load_config(conn)
            home_row = conn.execute(
                "SELECT * FROM cms_pages WHERE is_homepage=1 AND is_published=1 ORDER BY id ASC LIMIT 1"
            ).fetchone()
            if not home_row:
                home_row = conn.execute("SELECT * FROM cms_pages WHERE slug='home' LIMIT 1").fetchone()
            pages = [
                {"id": p["id"], "slug": p["slug"], "title": p["title"], "is_homepage": bool(p["is_homepage"])}
                for p in conn.execute(
                    "SELECT id, slug, title, is_homepage FROM cms_pages WHERE is_published=1 ORDER BY is_homepage DESC, id ASC"
                ).fetchall()
            ]
            return {
                "homepage": _serialize_page(home_row) if home_row else None,
                "pages": pages,
                "design": cfg.get("design") or build_default_design(),
                "navigation": cfg.get("navigation") or {},
                "footer": cfg.get("footer") or {},
            }
        finally:
            conn.close()

    @r.get("/public/cms/page/{slug}")
    def public_cms_page(slug: str):
        conn = get_conn()
        try:
            cfg = _load_config(conn)
            clean_slug = slug.strip().lower()
            if clean_slug in ("", "home"):
                row = conn.execute(
                    "SELECT * FROM cms_pages WHERE is_homepage=1 AND is_published=1 LIMIT 1"
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT * FROM cms_pages WHERE LOWER(slug)=? AND is_published=1 LIMIT 1",
                    (clean_slug,),
                ).fetchone()
            if not row:
                raise HTTPException(404, "Page not found")
            return {
                "page": _serialize_page(row),
                "design": cfg.get("design") or build_default_design(),
                "navigation": cfg.get("navigation") or {},
                "footer": cfg.get("footer") or {},
            }
        finally:
            conn.close()

    @r.get("/admin/cms/state")
    def admin_cms_state(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            cfg = _load_config(conn)
            pages = [
                _serialize_page(row)
                for row in conn.execute("SELECT * FROM cms_pages ORDER BY is_homepage DESC, id ASC").fetchall()
            ]
            return {
                "pages": pages,
                "design": cfg.get("design") or build_default_design(),
                "navigation": cfg.get("navigation") or {},
                "footer": cfg.get("footer") or {},
            }
        finally:
            conn.close()

    @r.post("/admin/cms/pages")
    def admin_cms_create_page(body: CmsPageCreateIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            _ensure_cms_seeded(conn)
            slug = _slugify(body.slug)
            if conn.execute("SELECT id FROM cms_pages WHERE LOWER(slug)=?", (slug,)).fetchone():
                raise HTTPException(409, f"Slug '/p/{slug}' already exists.")
            now = _now_iso()
            default_layout = body.layout if body.layout is not None else [
                {
                    "id": f"sec-{secrets.token_hex(3)}",
                    "anchor": "intro",
                    "bg": "white",
                    "padding": "normal",
                    "columns": [
                        [
                            {
                                "id": f"blk-{secrets.token_hex(3)}",
                                "type": "rich_text",
                                "props": {
                                    "eyebrow": "Page",
                                    "eyebrow_tr": "Sayfa",
                                    "title": body.title,
                                    "title_tr": body.title,
                                    "body": "Edit this block in the Page Builder inspector or drag new blocks from the left palette.",
                                    "body_tr": "Bu bloğu sağdaki denetleyiciden düzenleyebilir veya soldaki paletten yeni elemanlar sürükleyip bırakabilirsiniz.",
                                    "align": "left",
                                },
                            }
                        ]
                    ],
                }
            ]
            cur = conn.execute(
                """INSERT INTO cms_pages (slug, title, is_homepage, is_published, seo_title, seo_description, layout_json, translations_json, created_at, updated_at)
                   VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    slug,
                    body.title.strip(),
                    1 if body.is_published else 0,
                    body.seo_title.strip(),
                    body.seo_description.strip(),
                    json.dumps(default_layout, ensure_ascii=False),
                    json.dumps(body.translations or {}, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cms_pages WHERE id=?", (cur.lastrowid,)).fetchone()
            record_audit(conn, admin["email"], admin.get("role", "admin"), "cms.page.create", "cms_page", str(cur.lastrowid), f"Created CMS page /p/{slug}")
            return {"ok": True, "page": _serialize_page(row)}
        finally:
            conn.close()

    @r.put("/admin/cms/pages/{page_id}")
    def admin_cms_update_page(page_id: int, body: CmsPageUpdateIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM cms_pages WHERE id=?", (page_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Page not found")
            now = _now_iso()
            slug = _slugify(body.slug) if body.slug is not None else row["slug"]
            if slug != row["slug"]:
                dup = conn.execute("SELECT id FROM cms_pages WHERE LOWER(slug)=? AND id!=?", (slug, page_id)).fetchone()
                if dup:
                    raise HTTPException(409, f"Slug '/p/{slug}' already exists.")
            title = body.title.strip() if body.title is not None else row["title"]
            seo_title = body.seo_title.strip() if body.seo_title is not None else row["seo_title"]
            seo_desc = body.seo_description.strip() if body.seo_description is not None else row["seo_description"]
            is_pub = (1 if body.is_published else 0) if body.is_published is not None else row["is_published"]
            layout_json = json.dumps(body.layout, ensure_ascii=False) if body.layout is not None else row["layout_json"]
            trans_json = json.dumps(body.translations, ensure_ascii=False) if body.translations is not None else row["translations_json"]
            is_home = row["is_homepage"]
            if body.is_homepage is True:
                conn.execute("UPDATE cms_pages SET is_homepage=0")
                is_home = 1
            conn.execute(
                """UPDATE cms_pages
                   SET slug=?, title=?, is_homepage=?, is_published=?, seo_title=?, seo_description=?, layout_json=?, translations_json=?, updated_at=?
                   WHERE id=?""",
                (slug, title, is_home, is_pub, seo_title, seo_desc, layout_json, trans_json, now, page_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM cms_pages WHERE id=?", (page_id,)).fetchone()
            record_audit(conn, admin["email"], admin.get("role", "admin"), "cms.page.update", "cms_page", str(page_id), f"Updated CMS page '{slug}'")
            return {"ok": True, "page": _serialize_page(updated)}
        finally:
            conn.close()

    @r.delete("/admin/cms/pages/{page_id}")
    def admin_cms_delete_page(page_id: int, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM cms_pages WHERE id=?", (page_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Page not found")
            if row["is_homepage"]:
                raise HTTPException(400, "Cannot delete the active homepage. Assign another page as homepage first.")
            conn.execute("DELETE FROM cms_pages WHERE id=?", (page_id,))
            conn.commit()
            record_audit(conn, admin["email"], admin.get("role", "admin"), "cms.page.delete", "cms_page", str(page_id), f"Deleted CMS page '{row['slug']}'")
            return {"ok": True}
        finally:
            conn.close()

    @r.put("/admin/cms/config")
    def admin_cms_update_config(body: CmsConfigUpdateIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            _ensure_cms_seeded(conn)
            now = _now_iso()
            for key, val in (("design", body.design), ("navigation", body.navigation), ("footer", body.footer)):
                if val is not None:
                    conn.execute(
                        "INSERT OR REPLACE INTO cms_config (key, value_json, updated_at) VALUES (?, ?, ?)",
                        (key, json.dumps(val, ensure_ascii=False), now),
                    )
            conn.commit()
            record_audit(conn, admin["email"], admin.get("role", "admin"), "cms.config.update", "cms_config", "site", "Updated Page Builder theme/navigation/footer")
            return {"ok": True, "config": _load_config(conn)}
        finally:
            conn.close()

    @r.post("/admin/cms/reset")
    def admin_cms_reset(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            now = _now_iso()
            conn.execute("DELETE FROM cms_config")
            home = conn.execute("SELECT id FROM cms_pages WHERE is_homepage=1 OR slug='home' LIMIT 1").fetchone()
            layout_json = json.dumps(build_default_home_layout(s), ensure_ascii=False)
            if home:
                conn.execute(
                    "UPDATE cms_pages SET layout_json=?, updated_at=? WHERE id=?",
                    (layout_json, now, home["id"]),
                )
            conn.commit()
            _ensure_cms_seeded(conn)
            record_audit(conn, admin["email"], admin.get("role", "admin"), "cms.reset", "cms", "all", "Reset Page Builder to defaults")
            return {"ok": True}
        finally:
            conn.close()

    @r.post("/admin/cms/upload")
    async def admin_cms_upload(file: UploadFile = File(...), admin=Depends(require_admin)):
        data = await file.read()
        if not data or len(data) > 5 * 1024 * 1024:
            raise HTTPException(400, "Image must be between 1 byte and 5 MB.")
        ext = Path(file.filename or "img.png").suffix.lower()
        if ext not in {".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"}:
            raise HTTPException(400, "Supported image formats: PNG, JPG, WEBP, SVG, GIF.")
        fname = f"cms-{secrets.token_hex(6)}{ext}"
        (LOGOS_DIR / fname).write_bytes(data)
        return {"ok": True, "url": f"/api/v1/branding/{fname}"}

    return r
