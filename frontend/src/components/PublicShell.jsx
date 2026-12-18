import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Building2,
  ChevronDown,
  Compass,
  FileCheck2,
  FileJson,
  Globe,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Moon,
  Network,
  Search,
  ShieldCheck,
  Sun,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken, setAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { readCachedBrand, writeCachedBrand } from "../lib/brandCache";
import { pickLang, radiusClass } from "./CmsBlockRenderer";
import OpenIXMark from "./OpenIXMark";
import LanguagePicker from "./LanguagePicker";
import ExchangeBadges from "./ExchangeBadges";
import GdprCookieBanner from "./GdprCookieBanner";

const MENU_ICONS = {
  layers: Layers,
  compass: Compass,
  "map-pin": MapPin,
  activity: Activity,
  users: Users,
  network: Network,
  search: Search,
  "file-json": FileJson,
  "file-check": FileCheck2,
  shield: ShieldCheck,
  globe: Globe,
};

function getPeeringQuickTools(isTr) {
  return [
    {
      id: "quick-rs-lg",
      href: "/lg",
      label: "Route Server Looking Glass",
      desc: isTr ? "Canlı BGP route server tabloları ve prefix sorgulama" : "Live BGP route server tables & prefix lookup",
      icon: "search",
    },
    {
      id: "quick-stats",
      href: "/statistics/ixp",
      label: isTr ? "Trafik İstatistikleri" : "Traffic Statistics",
      desc: isTr ? "IXP toplam, VLAN, switch ve port trafik grafikleri" : "IXP aggregate, VLAN, switch & port traffic graphs",
      icon: "activity",
    },
    {
      id: "quick-matrix",
      href: "/peering-matrix",
      label: "Peering Matrix",
      desc: isTr ? "Üyeler arası BGP peering eşleşme matrisi" : "Bilateral & route server peering adjacency matrix",
      icon: "network",
    },
  ];
}

function getHealthCheckQuickTool(isTr) {
  return {
    id: "quick-health-check",
    href: "/health-check",
    label: isTr ? "IXP Sağlık Kontrolü" : "IXP Health Check",
    desc: isTr
      ? "Canlı Euro-IX / MANRS sağlık puanı ve uyumluluk raporu"
      : "Live Euro-IX / MANRS health score & compliance audit",
    icon: "shield",
  };
}

function getSecurityTrustQuickTool(isTr) {
  return {
    id: "quick-security-trust",
    href: "/security",
    label: isTr ? "Siber Güvenlik & Güven Merkezi" : "Cybersecurity & Trust Center",
    desc: isTr
      ? "Sıfır CVE, 9 güvenlik tarayıcısı, 24 Sanal POS ve uyumluluk"
      : "Zero-CVE assurance, 9 scanners, 24 POS gateways & compliance",
    icon: "shield",
  };
}

function getFallbackMenus(isTr) {
  return [
    {
      id: "exchange",
      label: isTr ? "Kurumsal" : "Exchange",
      items: [
        { href: "/#services", label: isTr ? "Arabağlantı Hizmetleri" : "Interconnection Services", desc: isTr ? "Public Peering, PNI ve bölgesel erişim" : "Public Peering, Private Interconnect & regional reach", icon: "layers" },
        { href: "/#facilities", label: isTr ? "Bağlantı Noktaları (PoP)" : "Points of Presence", desc: isTr ? "Bölgesel veri merkezi düğümleri" : "Regional datacenter hubs & fiber cross-connects", icon: "map-pin" },
        getHealthCheckQuickTool(isTr),
        getSecurityTrustQuickTool(isTr),
      ],
    },
    {
      id: "peering",
      label: "Peering",
      items: [
        { href: "/#networks", label: isTr ? "Bağlı Ağlar" : "Connected Networks", desc: isTr ? "Aktif otonom sistemler" : "Active autonomous systems & routing hygiene", icon: "users" },
        ...getPeeringQuickTools(isTr),
        { href: "/ixf-members.json", label: "Euro-IX IX-F v1.0 JSON", desc: isTr ? "Açık üye JSON akışı" : "Machine-readable public member JSON export", icon: "file-json", external: true },
      ],
    },
    {
      id: "governance",
      label: isTr ? "Politikalar" : "Governance",
      items: [
        { href: "/legal/peering", label: isTr ? "Peering & Anti-Spam Politikası" : "Peering & Anti-Spam Policy", desc: isTr ? "İkili peering kuralları" : "Bilateral etiquette & anti-spam rules", icon: "file-check" },
        { href: "/legal/service", label: isTr ? "Hizmet & MANRS Politikası" : "Service & MANRS Policy", desc: isTr ? "Layer-2 altyapı kuralları" : "Layer-2 fabric standards & routing security", icon: "shield" },
      ],
    },
  ];
}

export default function PublicShell({ exchangeOverride = null, cmsOverride = null, children }) {
  const nav = useNavigate();
  const location = useLocation();
  const { t, lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");

  const [brand, setBrand] = useState(
    () =>
      exchangeOverride ||
      (typeof window !== "undefined" ? window.__OPENIX_BOOT__?.overview?.exchange : null) ||
      readCachedBrand()
  );
  const [cmsData, setCmsData] = useState(
    () =>
      cmsOverride ||
      (typeof window !== "undefined" ? window.__OPENIX_BOOT__?.cms : null) ||
      null
  );
  const [me, setMe] = useState(null);
  const [openMenu, setOpenMenu] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [displayMode, setDisplayMode] = useState(() => {
    try { return localStorage.getItem("openix_header_display") || "name"; } catch { return "name"; }
  });
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("openix_color_mode") === "dark"; } catch { return false; }
  });

  const navRef = useRef(null);
  const menuTimer = useRef(null);
  const userRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    if (exchangeOverride) {
      setBrand(exchangeOverride);
      writeCachedBrand(exchangeOverride);
      return;
    }
    const bootEx = typeof window !== "undefined" ? window.__OPENIX_BOOT__?.overview?.exchange : null;
    if (bootEx) {
      setBrand(bootEx);
      writeCachedBrand(bootEx);
      return;
    }
    apiGet("/public/overview")
      .then((res) => {
        if (res?.exchange) {
          setBrand(res.exchange);
          writeCachedBrand(res.exchange);
        }
      })
      .catch(() => {});
  }, [exchangeOverride]);

  useEffect(() => {
    if (cmsOverride) {
      setCmsData(cmsOverride);
      return;
    }
    const bootCms = typeof window !== "undefined" ? window.__OPENIX_BOOT__?.cms : null;
    if (bootCms) {
      setCmsData(bootCms);
      return;
    }
    apiGet("/public/cms/bootstrap").then(setCmsData).catch(() => {});
  }, [cmsOverride]);

  useEffect(() => {
    if (!getAuthToken()) return;
    apiGet("/auth/me")
      .then((res) => {
        if (res?.user) {
          setMe(res.user);
          if (res.user.header_display) {
            setDisplayMode(res.user.header_display);
            try { localStorage.setItem("openix_header_display", res.user.header_display); } catch { /* ignore */ }
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    const onDoc = (e) => {
      if (navRef.current && !navRef.current.contains(e.target)) setOpenMenu(null);
      if (userRef.current && !userRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { setOpenMenu(null); setUserMenuOpen(false); setMobileOpen(false); }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      if (menuTimer.current) clearTimeout(menuTimer.current);
    };
  }, []);

  const ex = exchangeOverride || brand || {};
  const cmsNav = cmsData?.navigation || {};
  const cmsFooter = cmsData?.footer || {};
  const cmsDesign = cmsData?.design || {};
  const primaryColor = cmsDesign.primary_color || "#047857";
  const btnRad = radiusClass(cmsDesign.button_radius);

  const rawMegaMenus =
    Array.isArray(cmsNav.menus) && cmsNav.menus.length > 0
      ? cmsNav.menus
      : getFallbackMenus(isTr);

  const allExistingHrefs = new Set(
    rawMegaMenus.flatMap((g) => [
      ...(g.href ? [String(g.href).trim()] : []),
      ...(Array.isArray(g.items) ? g.items.map((it) => String(it.href || it.to || "").trim()) : []),
    ])
  );
  const missingPeeringTools =
    Array.isArray(cmsNav.menus) && cmsNav.menus.length > 0
      ? getPeeringQuickTools(isTr).filter((tool) => {
          if (tool.href === "/statistics/ixp") {
            return !allExistingHrefs.has("/statistics/ixp") && !allExistingHrefs.has("/statistics");
          }
          return !allExistingHrefs.has(tool.href);
        })
      : [];

  const needsHealthCheckTool =
    Array.isArray(cmsNav.menus) && cmsNav.menus.length > 0 && !allExistingHrefs.has("/health-check");
  const needsSecurityTrustTool =
    Array.isArray(cmsNav.menus) && cmsNav.menus.length > 0 && !allExistingHrefs.has("/security");

  const exchangeGroupIndex =
    needsHealthCheckTool || needsSecurityTrustTool
      ? (() => {
          const idx = rawMegaMenus.findIndex((group) => {
            const labelStr = String(pickLang(group, "label", lang) || group.label || "").toLowerCase();
            return (
              String(group.id || "").toLowerCase() === "exchange" ||
              labelStr.includes("exchange") ||
              labelStr.includes("kurumsal")
            );
          });
          if (idx >= 0) return idx;
          const firstDropdown = rawMegaMenus.findIndex((g) => Array.isArray(g.items) && g.items.length > 0);
          return firstDropdown >= 0 ? firstDropdown : 0;
        })()
      : -1;

  let attachedQuickTools = false;
  const megaMenus = rawMegaMenus.map((group, idx) => {
    const labelStr = String(pickLang(group, "label", lang) || group.label || "").toLowerCase();
    const isPeeringGroup =
      !attachedQuickTools &&
      missingPeeringTools.length > 0 &&
      (String(group.id || "").toLowerCase() === "peering" || labelStr.includes("peering"));
    const extraTools = [];
    if (idx === exchangeGroupIndex) {
      if (needsHealthCheckTool) extraTools.push(getHealthCheckQuickTool(isTr));
      if (needsSecurityTrustTool) extraTools.push(getSecurityTrustQuickTool(isTr));
    }
    if (isPeeringGroup) {
      attachedQuickTools = true;
      extraTools.push(...missingPeeringTools);
    }
    if (extraTools.length > 0) {
      return { ...group, _quickTools: extraTools };
    }
    return group;
  });

  const activeLogo = dark
    ? (ex.logo_dark_url || ex.logo_light_url || "")
    : (ex.logo_light_url || ex.logo_dark_url || "");

  useEffect(() => {
    setLogoFailed(false);
  }, [activeLogo]);

  const openMega = (id) => {
    if (menuTimer.current) clearTimeout(menuTimer.current);
    setOpenMenu(id);
  };
  const closeMegaDelayed = () => {
    if (menuTimer.current) clearTimeout(menuTimer.current);
    menuTimer.current = setTimeout(() => setOpenMenu(null), 180);
  };

  const toggleDisplayMode = async (mode) => {
    setDisplayMode(mode);
    try { localStorage.setItem("openix_header_display", mode); } catch { /* ignore */ }
    if (me) {
      const nextPrefs = { ...(me.notify_prefs || {}), header_display: mode };
      setMe((prev) => (prev ? { ...prev, header_display: mode, notify_prefs: nextPrefs } : prev));
      apiSend("/profile", "PUT", { notify_prefs: nextPrefs }).catch(() => {});
    }
  };

  const signOut = () => {
    setAuthToken("");
    setMe(null);
    setUserMenuOpen(false);
    nav("/", { replace: true });
  };

  const isAdminOrStaff = me?.role === "admin" || me?.role === "staff";
  const headerLabel =
    displayMode === "company" && me?.company_name?.trim()
      ? me.company_name.trim()
      : me?.full_name || me?.email || "";
  const ixpTitle = ex.ixp_name || ex.ixp_shortname || "OpenIX Internet Exchange";
  const ixpShort = ex.ixp_shortname || "OpenIX";
  const nocEmail = cmsFooter.noc_email || ex.noc_email || "noc@yourmail.com";
  const abuseEmail = cmsFooter.abuse_email || ex.abuse_email || "abuse@yourmail.com";

  const showLoginBtn = cmsNav.show_login_btn !== false;
  const showRegisterBtn = cmsNav.show_register_btn !== false;
  const loginLabel = pickLang(cmsNav, "login_btn_label", lang) || t("btn.signin");
  const loginHref = cmsNav.login_btn_href || "/login";
  const registerLabel = pickLang(cmsNav, "register_btn_label", lang) || (isTr ? "Ağınızı Bağlayın" : "Connect Network");
  const registerHref = cmsNav.register_btn_href || "/register";

  const footerColumns =
    Array.isArray(cmsFooter.columns) && cmsFooter.columns.length > 0
      ? cmsFooter.columns
      : [
          {
            id: "fc-gov",
            title: isTr ? "Kurumsal & Politikalar" : "Governance & Policies",
            links: [
              { label: isTr ? "Siber Güvenlik & Güven Merkezi" : "Cybersecurity & Trust Center", href: "/security" },
              { label: isTr ? "Peering & Anti-Spam Politikası" : "Peering & Anti-Spam Policy", href: "/legal/peering" },
              { label: isTr ? "Hizmet & MANRS Politikası" : "Exchange Service & MANRS Policy", href: "/legal/service" },
              { label: isTr ? "Üyelik Politikası" : "Membership Policy", href: "/legal/membership" },
              { label: isTr ? "KVKK & GDPR Veri Silme" : "GDPR Account Deletion Policy", href: "/legal/deletion" },
            ],
          },
        ];

  const renderMenuItemLink = (item, cls, inner, onDone) => {
    const href = item.href || item.to || "/";
    if (item.external || href.startsWith("http://") || href.startsWith("https://") || href.endsWith(".json")) {
      return (
        <a key={item.id || item.label} href={href} target="_blank" rel="noopener noreferrer" className={cls}>
          {inner}
        </a>
      );
    }
    if (href.startsWith("/#") || href.startsWith("#")) {
      return (
        <a
          key={item.id || item.label}
          href={href}
          onClick={(e) => {
            onDone && onDone();
            if (location.pathname !== "/" && href.startsWith("/#")) {
              e.preventDefault();
              nav(href);
            }
          }}
          className={cls}
        >
          {inner}
        </a>
      );
    }
    return (
      <Link key={item.id || item.label} to={href} onClick={onDone} className={cls}>
        {inner}
      </Link>
    );
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-white text-slate-900">
      {/* Institutional Sticky Mega-Menu Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {/* Brand Logo */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileOpen}
              className="lg:hidden rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50 shrink-0"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <Link to="/" className="flex items-center gap-2 min-h-[30px] min-w-0">
              {activeLogo && !logoFailed ? (
                <img
                  src={activeLogo}
                  alt={ixpShort}
                  width={160}
                  height={36}
                  decoding="async"
                  onError={() => setLogoFailed(true)}
                  className="h-7 sm:h-8 w-auto max-w-[160px] object-contain"
                />
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <OpenIXMark className={`h-6 w-6 sm:h-7 sm:w-7 shrink-0 ${dark ? "text-emerald-400" : "text-slate-900"}`} />
                  <span className="text-sm font-bold tracking-tight text-slate-900 truncate">{ixpShort}</span>
                </div>
              )}
            </Link>
          </div>

          {/* Desktop Dynamic Mega-Menu */}
          <nav ref={navRef} aria-label="Main navigation" className="hidden lg:flex items-center gap-1 text-xs font-semibold">
            {megaMenus.map((group) => {
              const items = Array.isArray(group.items) ? group.items : [];
              const gLabel = pickLang(group, "label", lang) || group.label;
              if (items.length === 0 && group.href) {
                return renderMenuItemLink(
                  group,
                  "inline-flex items-center rounded-md px-3 py-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors",
                  <span>{gLabel}</span>
                );
              }
              const isOpen = openMenu === group.id;
              return (
                <div
                  key={group.id}
                  className="relative"
                  onMouseEnter={() => openMega(group.id)}
                  onMouseLeave={closeMegaDelayed}
                >
                  <button
                    type="button"
                    onClick={() => setOpenMenu(isOpen ? null : group.id)}
                    aria-expanded={openMenu === group.id}
                    aria-haspopup="true"
                    className={`inline-flex items-center gap-1 rounded-md px-3 py-2 transition-colors ${
                      isOpen ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    <span>{gLabel}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>

                  {isOpen && (
                    <div
                      onMouseEnter={() => openMega(group.id)}
                      onMouseLeave={closeMegaDelayed}
                      className="absolute left-0 top-full pt-2 w-[420px] z-50"
                    >
                      <div className="rounded-xl border border-slate-200 bg-white shadow-xl p-2 grid grid-cols-1 gap-0.5">
                        {items.map((item) => {
                          const Icon = MENU_ICONS[item.icon] || Layers;
                          const cls = "flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-slate-50 transition-colors";
                          const inner = (
                            <>
                              <div className="mt-0.5 h-7 w-7 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0" style={{ color: primaryColor }}>
                                <Icon className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900">{pickLang(item, "label", lang)}</div>
                                {pickLang(item, "desc", lang) && (
                                  <div className="text-[11px] font-normal text-slate-500">{pickLang(item, "desc", lang)}</div>
                                )}
                              </div>
                            </>
                          );
                          return renderMenuItemLink(item, cls, inner, () => setOpenMenu(null));
                        })}
                        {Array.isArray(group._quickTools) && group._quickTools.length > 0 && (
                          <div className="mt-1 pt-1.5 border-t border-slate-100 grid grid-cols-1 gap-0.5">
                            {group._quickTools.map((item) => {
                              const Icon = MENU_ICONS[item.icon] || Layers;
                              const cls = "flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-slate-50 transition-colors";
                              const inner = (
                                <>
                                  <div className="mt-0.5 h-7 w-7 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0" style={{ color: primaryColor }}>
                                    <Icon className="h-3.5 w-3.5" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-900">{item.label}</div>
                                    {item.desc && (
                                      <div className="text-[11px] font-normal text-slate-500">{item.desc}</div>
                                    )}
                                  </div>
                                </>
                              );
                              return renderMenuItemLink(item, cls, inner, () => setOpenMenu(null));
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right Utilities */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <LanguagePicker />
            <button
              type="button"
              onClick={() => {
                const next = !dark;
                setDark(next);
                try { localStorage.setItem("openix_color_mode", next ? "dark" : "light"); } catch { /* ignore */ }
              }}
              aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-pressed={dark}
              title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="rounded-md border border-slate-200 bg-white p-1.5 sm:p-2 text-slate-700 hover:bg-slate-50 shrink-0"
            >
              {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
            </button>

            {me ? (
              <div className="relative flex items-center gap-1.5 sm:gap-2" ref={userRef}>
                <Link
                  to={isAdminOrStaff ? "/admin" : "/portal"}
                  style={{ backgroundColor: primaryColor }}
                  className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white hover:opacity-95 ${btnRad}`}
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  {isAdminOrStaff ? (isTr ? "Yönetici Paneli" : "Admin Console") : (isTr ? "Üye Portalı" : "Member Portal")}
                </Link>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-label={headerLabel ? `${headerLabel} account menu` : "Open account menu"}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 sm:px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {displayMode === "company" && me.company_logo_url ? (
                    <img src={me.company_logo_url} alt="" width={20} height={20} decoding="async" className="h-5 w-5 rounded object-contain shrink-0" />
                  ) : me.avatar_url ? (
                    <img src={me.avatar_url} alt="" width={20} height={20} decoding="async" className="h-5 w-5 rounded-full object-cover shrink-0" />
                  ) : displayMode === "company" ? (
                    <Building2 className="h-4 w-4 text-slate-500 shrink-0" />
                  ) : (
                    <User className="h-4 w-4 text-slate-500 shrink-0" />
                  )}
                  <span className="hidden sm:inline max-w-[130px] truncate">{headerLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-xl p-2 text-xs z-50 space-y-1">
                    <div className="px-2.5 py-2 border-b border-slate-100">
                      <div className="font-bold text-slate-900 truncate">{me.full_name}</div>
                      {me.company_name && <div className="text-[11px] text-slate-500 truncate">{me.company_name}</div>}
                      <div className="text-[11px] font-mono text-slate-400 truncate">{me.email}</div>
                    </div>
                    <div className="px-2.5 py-2 border-b border-slate-100 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {isTr ? "Üst Menü Görünümü" : "Header Display Preference"}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <button type="button" onClick={() => toggleDisplayMode("name")} className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${displayMode === "name" ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{isTr ? "Ad Soyad" : "Full Name"}</button>
                        <button type="button" onClick={() => toggleDisplayMode("company")} className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${displayMode === "company" ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{isTr ? "Şirket" : "Company"}</button>
                      </div>
                    </div>
                    <Link to="/portal" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-50"><LayoutDashboard className="h-3.5 w-3.5 text-slate-400" /> {isTr ? "Üye Portalı" : "Member Portal"}</Link>
                    {isAdminOrStaff && (
                      <Link to="/admin" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-50"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> {isTr ? "Yönetici Paneli" : "Admin Console"}</Link>
                    )}
                    <Link to="/profile" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-50"><User className="h-3.5 w-3.5 text-slate-400" /> {isTr ? "Kişisel & Kurumsal Profil" : "Personal & Corporate Profile"}</Link>
                    <button type="button" onClick={signOut} className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 font-semibold text-red-600 hover:bg-red-50"><LogOut className="h-3.5 w-3.5" /> {t("btn.signout")}</button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2">
                {showLoginBtn && (
                  <Link
                    to={loginHref}
                    aria-label={loginLabel}
                    className={`inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap ${btnRad}`}
                  >
                    <LogIn className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">{loginLabel}</span>
                  </Link>
                )}
                {showRegisterBtn && (
                  <Link
                    to={registerHref}
                    style={{ backgroundColor: primaryColor }}
                    className={`hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap ${btnRad}`}
                  >
                    <UserPlus className="h-3.5 w-3.5 shrink-0" /> {registerLabel}
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-4 text-xs max-h-[82vh] overflow-y-auto shadow-lg">
            <div className="grid grid-cols-2 gap-2 pb-3 border-b border-slate-100">
              {me ? (
                <>
                  <Link to="/portal" onClick={() => setMobileOpen(false)} style={{ backgroundColor: primaryColor }} className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 font-semibold text-white">
                    <LayoutDashboard className="h-3.5 w-3.5" /> {isTr ? "Üye Portalı" : "Member Portal"}
                  </Link>
                  <Link to={isAdminOrStaff ? "/admin" : "/profile"} onClick={() => setMobileOpen(false)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-800">
                    {isAdminOrStaff ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" /> : <User className="h-3.5 w-3.5" />}
                    {isAdminOrStaff ? (isTr ? "Yönetici" : "Admin") : (isTr ? "Profilim" : "Profile")}
                  </Link>
                </>
              ) : (
                <>
                  {showLoginBtn && (
                    <Link to={loginHref} onClick={() => setMobileOpen(false)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-semibold text-slate-800">
                      <LogIn className="h-3.5 w-3.5" /> {loginLabel}
                    </Link>
                  )}
                  {showRegisterBtn && (
                    <Link to={registerHref} onClick={() => setMobileOpen(false)} style={{ backgroundColor: primaryColor }} className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 font-semibold text-white">
                      <UserPlus className="h-3.5 w-3.5" /> {registerLabel}
                    </Link>
                  )}
                </>
              )}
            </div>
            {megaMenus.map((g) => (
              <div key={g.id} className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2">{pickLang(g, "label", lang)}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {[...(g.items || []), ...(g._quickTools || [])].map((item) =>
                    renderMenuItemLink(
                      item,
                      "rounded-md px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-50 block",
                      pickLang(item, "label", lang) || item.label,
                      () => setMobileOpen(false)
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </header>

      {/* Page Content */}
      <main className="flex-1">{typeof children === "function" ? children({ me, dark, brand: ex, isTr, cms: cmsData }) : children}</main>

      {/* Dynamic Institutional Footer + Fixed Centered Powered by OpenIX */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            <div className="md:col-span-2 space-y-3">
              {activeLogo && !logoFailed ? (
                <img
                  src={activeLogo}
                  alt={ixpShort}
                  width={160}
                  height={36}
                  loading="lazy"
                  decoding="async"
                  className="h-7 sm:h-8 w-auto max-w-[160px] object-contain"
                />
              ) : (
                <div className="flex items-center gap-2">
                  <OpenIXMark className={`h-6 w-6 ${dark ? "text-emerald-400" : "text-slate-900"}`} />
                  <span className="font-bold text-sm text-slate-900">{ixpTitle}</span>
                </div>
              )}
              <p className="text-slate-600 leading-relaxed max-w-md">
                {pickLang(cmsFooter, "description", lang) ||
                  (isTr
                    ? `${ixpTitle}, MANRS yönlendirme güvenliği ve Euro-IX açık şeffaflık standartlarıyla işletilen arabağlantı ekosistemidir.`
                    : `${ixpTitle} operates a carrier-neutral interconnection ecosystem aligned with MANRS routing security and Euro-IX standards.`)}
              </p>
              {cmsFooter.show_badges !== false && (
                <div className="pt-1">
                  <ExchangeBadges settings={ex} compact />
                </div>
              )}
            </div>

            {footerColumns.slice(0, 1).map((col) => (
              <div key={col.id || col.title} className="space-y-2.5">
                <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  {pickLang(col, "title", lang)}
                </div>
                <ul className="space-y-1 text-slate-600">
                  {(col.links || []).map((lk, idx) => (
                    <li key={idx}>
                      {renderMenuItemLink(lk, "inline-flex items-center min-h-[28px] py-1 hover:text-slate-900 hover:underline", pickLang(lk, "label", lang))}
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <div className="space-y-2.5">
              <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                {isTr ? "NOC & Peering İletişim" : "NOC & Peering Contact"}
              </div>
              <div className="space-y-2 text-slate-600 font-mono">
                {nocEmail && (
                  <a href={`mailto:${nocEmail}`} className="flex items-center gap-2 hover:text-slate-900">
                    <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" /> <span className="truncate">{nocEmail}</span>
                  </a>
                )}
                {abuseEmail && abuseEmail !== nocEmail && (
                  <a href={`mailto:${abuseEmail}`} className="flex items-center gap-2 hover:text-slate-900">
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" /> <span className="truncate">{abuseEmail}</span>
                  </a>
                )}
                {ex.website && (
                  <a href={ex.website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:text-slate-900">
                    <Globe className="h-3.5 w-3.5 text-slate-400 shrink-0" /> <span className="truncate">{ex.website}</span>
                  </a>
                )}
                {cmsFooter.show_ticket_link !== false && (
                  <Link to="/tickets" style={{ color: primaryColor }} className="inline-flex items-center gap-1.5 font-sans font-semibold hover:underline pt-1">
                    {isTr ? "NOC Destek Talebi Aç →" : "Open NOC Support Ticket →"}
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Bar: Always Fixed Centered "Powered by OpenIX" */}
          <div className="pt-6 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 items-center gap-3 text-[11px] text-slate-500">
            <span className="text-center md:text-left">
              {cmsFooter.copyright_text || `© ${new Date().getFullYear()} ${ixpTitle}`}
            </span>
            <div className="text-center font-medium text-slate-500" data-no-translate="1">
              Powered by{" "}
              <a
                href="https://github.com/openix-platform/OpenIX"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-slate-700 hover:text-sky-600 underline-offset-2 hover:underline transition"
              >
                OpenIX
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-center md:justify-end gap-4">
              <Link to="/security" className="inline-flex items-center min-h-[28px] py-1 hover:text-slate-900">{isTr ? "Güvenlik" : "Security"}</Link>
              <Link to="/login" className="inline-flex items-center min-h-[28px] py-1 hover:text-slate-900">{isTr ? "Üye Girişi" : "Member Sign In"}</Link>
              <Link to="/register" className="inline-flex items-center min-h-[28px] py-1 hover:text-slate-900">{isTr ? "Ağınızı Bağlayın" : "Connect Network"}</Link>
              <a href="/ixf-members.json" target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[28px] py-1 hover:text-slate-900 font-mono">IX-F v1.0 JSON</a>
            </div>
          </div>
        </div>
      </footer>

      <GdprCookieBanner />
    </div>
  );
}
