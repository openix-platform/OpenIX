import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  BookOpen,
  Cable,
  Check,
  ChevronDown,
  Code2,
  FileCheck2,
  GitBranch,
  Globe,
  Key,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Network,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { EU_LANGS, useI18n } from "../lib/i18n";
import { apiGet, apiSend, connectLiveTraffic, getAuthToken, setAuthToken } from "../lib/api";
import { formatBitsPerSec } from "../lib/format";
import { useAlerts } from "../lib/alerts";
import { readCachedBrand, writeCachedBrand } from "../lib/brandCache";
import OpenIXMark from "./OpenIXMark";
import ExchangeBadges from "./ExchangeBadges";
import GdprCookieBanner from "./GdprCookieBanner";

const THEME_ACCENTS = {
  "sidebar-classic": {
    activeBg: "bg-sky-600 text-white",
    activeText: "text-sky-600",
    pill: "border-sky-200 bg-sky-50 text-sky-800",
    badge: "bg-sky-600",
    railBg: "bg-[#0f172a]",
  },
  "header-topbar": {
    activeBg: "bg-emerald-600 text-white",
    activeText: "text-emerald-600",
    pill: "border-emerald-200 bg-emerald-50 text-emerald-800",
    badge: "bg-emerald-600",
    railBg: "bg-[#091311]",
  },
  "mega-menu": {
    activeBg: "bg-emerald-700 text-white",
    activeText: "text-emerald-700",
    pill: "border-emerald-200 bg-emerald-50 text-emerald-800",
    badge: "bg-emerald-700",
    railBg: "bg-[#0b1322]",
  },
  "compact-rail": {
    activeBg: "bg-amber-600 text-white",
    activeText: "text-amber-600",
    pill: "border-amber-200 bg-amber-50 text-amber-800",
    badge: "bg-amber-600",
    railBg: "bg-[#141414]",
  },
};

function FlagSprite({ spriteIdx, width = 20, height = 15 }) {
  const safe = spriteIdx >= 0 && spriteIdx < 30 ? spriteIdx : 1;
  const col = safe % 6;
  const row = Math.floor(safe / 6);
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-[2px] ring-1 ring-black/15"
      style={{
        width: `${width}px`,
        height: `${height}px`,
        backgroundImage: "url(/flags/eu30-sprite.webp)",
        backgroundSize: "600% 500%",
        backgroundPosition: `${(col / 5) * 100}% ${(row / 4) * 100}%`,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

function LanguagePicker() {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  const active = EU_LANGS.find((l) => l.code === lang) || EU_LANGS[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const ql = q.trim().toLowerCase();
  const list = EU_LANGS.filter((l) => !ql || l.name.toLowerCase().includes(ql) || l.code.includes(ql));

  return (
    <div className="relative" ref={ref} data-no-translate="1">
      <button
        type="button"
        onClick={() => { setQ(""); setOpen((v) => !v); }}
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
      >
        <FlagSprite spriteIdx={active.spriteIdx} width={16} height={12} />
        <span>{active.label}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-slate-900/40 md:hidden" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-3 bottom-16 max-h-[75vh] md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-[min(92vw,760px)] z-50 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Globe className="h-4 w-4 text-sky-600" />
                <span>{t("top.languages")}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t("top.search_lang")}
                    className="h-7 w-40 rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-200">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5">
                {list.map((opt) => {
                  const sel = opt.code === lang;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => { setLang(opt.code); setOpen(false); }}
                      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                        sel ? "border-sky-600 bg-sky-50 text-slate-900" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <FlagSprite spriteIdx={opt.spriteIdx} width={18} height={13} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold">{opt.name}</div>
                        <div className="text-[10px] text-slate-500 flex items-center justify-between">
                          <span>{opt.label}</span>
                          {sel && <Check className="h-3 w-3 text-sky-600" />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function NotificationBell({ isAdminOrStaff = false }) {
  const { t } = useI18n();
  const { muted, setMuted, toast } = useAlerts();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread_count: 0 });
  const prevTopId = useRef(null);
  const ref = useRef(null);

  const load = () =>
    apiGet("/notifications?limit=20")
      .then((res) => {
        const newest = res.items?.[0];
        if (newest && prevTopId.current !== null && newest.id > prevTopId.current) {
          toast({ icon: newest.severity === "critical" ? "error" : newest.severity === "success" ? "success" : "info", title: newest.title, text: newest.message });
        }
        if (newest) prevTopId.current = newest.id;
        else if (prevTopId.current === null) prevTopId.current = 0;
        setData(res);
      })
      .catch(() => {});
  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markAll = async () => {
    await apiSend("/notifications/read-all", "POST", {}).catch(() => {});
    load();
  };

  const alertsLink = isAdminOrStaff ? "/admin/settings?tab=notifications" : "/profile#notifications";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); load(); }}
        className="relative inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
        title="Notifications & Uptime Alerts"
        aria-label="Notifications & Uptime Alerts"
      >
        <Bell className="h-4 w-4" />
        {data.unread_count > 0 && (
          <span data-no-translate="1" className="absolute -top-1 -right-1 h-4 min-w-[16px] rounded-full bg-red-600 px-1 text-[10px] font-bold text-white flex items-center justify-center">
            {data.unread_count > 9 ? "9+" : data.unread_count}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-96 z-50 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <span className="font-bold text-slate-900">{t("notif.title")}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMuted(!muted)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200"
                title={muted ? "Unmute alert sounds" : "Mute alert sounds"}
                aria-label={muted ? "Unmute alert sounds" : "Mute alert sounds"}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5 text-red-500" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-600" />}
              </button>
              <button type="button" onClick={markAll} className="text-sky-600 font-semibold hover:underline">{t("notif.mark_all")}</button>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {data.items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">{t("notif.empty")}</div>
            ) : (
              data.items.map((n) => (
                <div key={n.id} className={`px-4 py-3 text-xs ${n.is_read ? "opacity-75" : "bg-sky-50/40"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      n.severity === "critical" ? "bg-red-100 text-red-700" :
                      n.severity === "success" ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700"
                    }`}>{n.category}</span>
                    <span data-no-translate="1" className="font-mono text-[10px] text-slate-400">{(n.created_at || "").slice(0, 19).replace("T", " ")}</span>
                  </div>
                  <div className="font-semibold text-slate-900 mt-1">{n.title}</div>
                  <div className="text-slate-600 mt-0.5">{n.message}</div>
                </div>
              ))
            )}
          </div>
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-right">
            <Link to={alertsLink} onClick={() => setOpen(false)} className="text-xs font-semibold text-sky-600 hover:underline">
              {t("notif.configure")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function BrandLogo({ settings, darkSurface }) {
  const [imgErr, setImgErr] = useState(false);
  const url = darkSurface ? (settings?.logo_dark_url || settings?.logo_light_url) : (settings?.logo_light_url || settings?.logo_dark_url);

  useEffect(() => {
    setImgErr(false);
  }, [url]);
  return (
    <Link to="/" className="flex items-center gap-2.5 min-w-0 min-h-[32px]">
      {url && !imgErr ? (
        <img src={url} alt={settings?.ixp_shortname || "Exchange"} onError={() => setImgErr(true)} className="h-7 sm:h-8 max-w-[116px] sm:max-w-[165px] object-contain" />
      ) : settings ? (
        <>
          <OpenIXMark className={`h-8 w-8 shrink-0 ${darkSurface ? "text-emerald-400" : "text-slate-900"}`} />
          <div className="min-w-0">
            <div className={`truncate text-sm font-bold tracking-tight ${darkSurface ? "text-white" : "text-slate-900"}`}>
              {settings?.ixp_shortname || "OpenIX"}
            </div>
            {settings?.ixp_asn ? (
              <div className={`truncate text-[11px] font-mono ${darkSurface ? "text-slate-400" : "text-slate-500"}`}>
                AS{settings.ixp_asn}{settings?.ixf_id ? ` · IX-F #${settings.ixf_id}` : ""}
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <div className="h-7 w-28 rounded bg-slate-200/70 animate-pulse" />
      )}
    </Link>
  );
}

export default function Layout() {
  const { t } = useI18n();
  const nav = useNavigate();
  const location = useLocation();
  const [settings, setSettings] = useState(() => readCachedBrand());
  const [live, setLive] = useState(null);
  const [me, setMe] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [dismissedAnn, setDismissedAnn] = useState({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const megaTimer = useRef(null);
  const megaRef = useRef(null);
  const profileRef = useRef(null);
  const [dark, setDark] = useState(() => localStorage.getItem("openix_color_mode") === "dark");
  const userToggledDark = useRef(false);

  const openMega = (id) => {
    if (megaTimer.current) clearTimeout(megaTimer.current);
    setMegaOpen(id);
  };
  const scheduleCloseMega = () => {
    if (megaTimer.current) clearTimeout(megaTimer.current);
    megaTimer.current = setTimeout(() => setMegaOpen(null), 220);
  };

  useEffect(() => () => {
    if (megaTimer.current) clearTimeout(megaTimer.current);
  }, []);

  useEffect(() => {
    if (!megaOpen) return undefined;
    const onDoc = (e) => { if (megaRef.current && !megaRef.current.contains(e.target)) setMegaOpen(null); };
    const onKey = (e) => { if (e.key === "Escape") setMegaOpen(null); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [megaOpen]);

  useEffect(() => {
    const pageKey = location.pathname === "/" || location.pathname === "/portal" ? "dashboard" : location.pathname.replace(/^\//, "").split("/")[0];
    apiGet(`/announcements?page=${encodeURIComponent(pageKey)}`).then((r) => setAnnouncements(r.items || [])).catch(() => {});
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const onDoc = (e) => { if (profileRef.current && !profileRef.current.contains(e.target)) setProfileMenuOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [profileMenuOpen]);

  const reloadSettings = () =>
    apiGet("/settings")
      .then((s) => {
        setSettings(s);
        writeCachedBrand(s);
        if (!userToggledDark.current && !localStorage.getItem("openix_color_mode") && s.color_mode) {
          setDark(s.color_mode === "dark");
        }
      })
      .catch(() => {});

  const reloadMe = () => {
    if (!getAuthToken()) { setMe(null); return; }
    apiGet("/auth/me").then((r) => setMe(r.user)).catch(() => setMe(null));
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    if (userToggledDark.current) {
      localStorage.setItem("openix_color_mode", dark ? "dark" : "light");
    }
  }, [dark]);

  useEffect(() => {
    reloadSettings();
    reloadMe();
    const ws = connectLiveTraffic((tick) => setLive(tick));
    return () => { try { ws.close(); } catch { /* ignore */ } };
  }, []);

  const themeLayout = settings?.theme_layout || "mega-menu";
  const accent = THEME_ACCENTS[themeLayout] || THEME_ACCENTS["mega-menu"];
  const isAdminOrStaff = me?.role === "admin" || me?.role === "staff";

  // Member Portal Navigation ONLY (Admin Console lives in completely separate /admin/* shell!)
  const navItems = [
    { to: "/portal", icon: LayoutDashboard, label: t("nav.dashboard"), end: true, group: "ops" },
    { to: "/members", icon: Users, label: t("nav.members"), group: "peering" },
    { to: "/graphs", icon: BarChart3, label: t("nav.graphs"), group: "ops" },
    { to: "/looking-glass", icon: Search, label: t("nav.lg"), group: "peering" },
    { to: "/peering-matrix", icon: GitBranch, label: t("nav.matrix"), group: "peering" },
    { to: "/route-servers", icon: ShieldCheck, label: t("nav.rs"), group: "peering" },
    { to: "/tickets", icon: MessageSquare, label: t("nav.tickets"), group: "ops" },
    { to: "/contracts", icon: FileCheck2, label: "Contracts & PDF", group: "ops" },
    { to: "/api-docs", icon: Key, label: t("nav.apidocs"), group: "peering" },
    { to: "/ixf-export", icon: Code2, label: t("nav.ixf"), group: "peering" },
    { to: "/policies/peering", icon: FileCheck2, label: t("nav.policies"), group: "ops" },
  ];
  const userNavItems = navItems;

  const logout = () => {
    setAuthToken("");
    setMe(null);
    nav("/login");
  };

  const securityLink = isAdminOrStaff ? "/admin/settings?tab=security" : "/profile#security";
  const liveBps = live?.has_real_data ? (live.in_bps ?? Number(live.in_gbps || 0) * 1e9) : null;

  const HeaderActions = (
    <div className="flex items-center gap-2">
      {live?.has_real_data && (
        <div data-no-translate="1" className="hidden md:flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-mono text-emerald-800 tabular-nums">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <strong>{formatBitsPerSec(liveBps)}</strong>
        </div>
      )}
      <NotificationBell isAdminOrStaff={isAdminOrStaff} />
      <button
        type="button"
        onClick={() => { userToggledDark.current = true; setDark((d) => !d); }}
        className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
        title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
        aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      >
        {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
      </button>
      {isAdminOrStaff && (
        <Link
          to="/admin"
          className="hidden md:inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Settings className="h-3.5 w-3.5" /> {t("menu.admin")}
        </Link>
      )}
      <LanguagePicker />
      {me ? (
        <div className="relative hidden sm:block" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileMenuOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {me.avatar_url ? (
              <img src={me.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" />
            ) : (
              <User className="h-3.5 w-3.5 text-sky-600" />
            )}
            <span className="max-w-[120px] truncate">{me.full_name || me.email}</span>
            {me.active_asn && <span className="font-mono text-[10px] rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">AS{me.active_asn}</span>}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {profileMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-60 z-50 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden text-xs">
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                <div className="font-bold text-slate-900 truncate">{me.full_name}</div>
                <div className="text-[11px] text-slate-500 truncate">{me.email}</div>
                {me.company_name && <div className="text-[11px] text-sky-700 font-medium truncate mt-0.5">{me.company_name}</div>}
              </div>
              <div className="p-1.5 space-y-0.5">
                <Link to="/profile" onClick={() => setProfileMenuOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50 font-medium">
                  <User className="h-3.5 w-3.5 text-sky-600" /> {t("profile.personal")}
                </Link>
                <Link to="/tickets" onClick={() => setProfileMenuOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50 font-medium">
                  <MessageSquare className="h-3.5 w-3.5 text-sky-600" /> {t("nav.tickets")}
                </Link>
                <Link to={securityLink} onClick={() => setProfileMenuOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50 font-medium">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> {t("profile.security")}
                </Link>
                {me.role === "admin" && (
                  <Link to="/admin/guide" onClick={() => setProfileMenuOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50 font-medium">
                    <BookOpen className="h-3.5 w-3.5 text-amber-600" /> {t("profile.manual")}
                  </Link>
                )}
              </div>
              <div className="border-t border-slate-100 p-1.5">
                <button type="button" onClick={() => { setProfileMenuOpen(false); logout(); }} className="w-full flex items-center gap-2 rounded-md px-3 py-2 text-red-600 hover:bg-red-50 font-semibold">
                  <LogOut className="h-3.5 w-3.5" /> {t("btn.signout")}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <Link
          to="/login"
          className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
        >
          <LogIn className="h-3.5 w-3.5" /> {t("btn.signin")}
        </Link>
      )}
    </div>
  );

  const SidebarFull = (
    <div className={`flex h-full flex-col ${accent.railBg} text-slate-200 border-r border-slate-800`}>
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800">
        <BrandLogo settings={settings} darkSurface accentBadge={accent.badge} />
        <button type="button" onClick={() => setMobileOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                  isActive ? accent.activeBg : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="border-t border-slate-800 px-4 py-3 text-[11px] text-slate-400 space-y-2">
        <div className="sm:hidden">
          {me ? (
            <button type="button" onClick={logout} className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">
              <LogOut className="h-3.5 w-3.5" /> {t("btn.signout")}{me.full_name || me.email ? ` (${me.full_name || me.email})` : ""}
            </button>
          ) : (
            <Link to="/login" onClick={() => setMobileOpen(false)} className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white">
              <LogIn className="h-3.5 w-3.5" /> {t("btn.signin")}
            </Link>
          )}
        </div>
        {settings?.peering_lan_v4 && (
          <div className="flex items-center justify-between font-mono">
            <span>LAN v4</span>
            <span className="text-slate-200">{settings.peering_lan_v4}</span>
          </div>
        )}
        <div className="pt-1 text-[10px] text-slate-500 flex items-center justify-between">
          <span>OpenIX v2.0</span>
          <span>Apache-2.0</span>
        </div>
      </div>
    </div>
  );

  const isSidebarMode = themeLayout === "sidebar-classic";
  const isRailMode = themeLayout === "compact-rail";
  const isTopbarMode = themeLayout === "header-topbar";
  const isMegaMode = themeLayout === "mega-menu";

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-slate-50 text-slate-900">
      {/* Theme 1: Classic Full Sidebar */}
      {isSidebarMode && <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{SidebarFull}</aside>}

      {/* Theme 4: Compact Engineering Icon Rail */}
      {isRailMode && (
        <aside className={`hidden lg:flex flex-col items-center w-16 shrink-0 sticky top-0 h-screen overflow-y-auto ${accent.railBg} text-slate-300 border-r border-slate-800 py-3 gap-2`}>
          <Link to="/" aria-label="Home" className="mb-2">
            <OpenIXMark className="h-8 w-8 text-amber-400" />
          </Link>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `h-10 w-10 rounded-lg flex items-center justify-center transition-colors ${
                    isActive ? accent.activeBg : "text-slate-400 hover:bg-white/10 hover:text-white"
                  }`
                }
              >
                <Icon className="h-4 w-4" />
              </NavLink>
            );
          })}
        </aside>
      )}

      {/* Mobile Drawer (all themes) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] h-full">{SidebarFull}</div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-6">
          <div className="h-14 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
              <button type="button" onClick={() => setMobileOpen(true)} className="lg:hidden rounded-md border border-slate-200 p-1.5 text-slate-600">
                <Menu className="h-4 w-4" />
              </button>
              {(!isSidebarMode || true) && (
                <div className={isSidebarMode ? "lg:hidden" : "block"}>
                  <BrandLogo settings={settings} darkSurface={dark} accentBadge={accent.badge} />
                </div>
              )}
              {isSidebarMode && (
                <div className="hidden lg:block min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900">{settings?.ixp_name || "OpenIX Platform"}</div>
                  <div className="text-[11px] text-slate-500">{settings?.city || ""}{settings?.country ? `, ${settings.country}` : ""} · {settings?.noc_email || ""}</div>
                </div>
              )}

              {/* Theme 3: Enterprise Mega-Menu Triggers (with 220ms hover delay so menu never closes abruptly) */}
              {isMegaMode && (
                <div ref={megaRef} className="hidden lg:flex items-center gap-1 ml-4" onMouseLeave={scheduleCloseMega}>
                  {[
                    { id: "ops", title: t("menu.exchange"), items: userNavItems.filter((n) => n.group === "ops") },
                    { id: "peering", title: t("menu.peering"), items: userNavItems.filter((n) => n.group === "peering") },
                  ].map((grp) => {
                    const groupActive = grp.items.some((item) =>
                      item.end
                        ? location.pathname === item.to
                        : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`) || (item.to === "/policies/peering" && location.pathname.startsWith("/policies"))
                    );
                    return (
                    <div key={grp.id} className="relative" onMouseEnter={() => openMega(grp.id)}>
                      <button
                        type="button"
                        onClick={() => (megaOpen === grp.id ? setMegaOpen(null) : openMega(grp.id))}
                        className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                          groupActive || megaOpen === grp.id
                            ? accent.pill + " border"
                            : "text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {grp.title} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${megaOpen === grp.id ? "rotate-180" : ""} ${groupActive ? "" : "text-slate-400"}`} />
                      </button>
                      {megaOpen === grp.id && (
                        <div className="absolute left-0 top-full pt-2 w-64 z-50" onMouseEnter={() => openMega(grp.id)}>
                          <div className="rounded-xl border border-slate-200 bg-white shadow-xl p-2 space-y-1">
                            {grp.items.map((item) => {
                              const Icon = item.icon;
                              return (
                                <NavLink
                                  key={item.to}
                                  to={item.to}
                                  end={item.end}
                                  onClick={() => setMegaOpen(null)}
                                  className={({ isActive }) =>
                                    `flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium ${
                                      isActive ? accent.activeBg : "text-slate-700 hover:bg-slate-50"
                                    }`
                                  }
                                >
                                  <Icon className="h-4 w-4" />
                                  <span>{item.label}</span>
                                </NavLink>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {HeaderActions}
          </div>

          {/* Theme 2: Modern Horizontal Topbar Navigation */}
          {isTopbarMode && (
            <nav className="hidden lg:flex items-center flex-wrap gap-1 py-1.5 border-t border-slate-100">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                        isActive ? accent.activeBg : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`
                    }
                  >
                    <Icon className="h-3.5 w-3.5" /> {item.label}
                  </NavLink>
                );
              })}
            </nav>
          )}
        </header>

        {/* Mandatory 2FA Enforcement Banner */}
        {me?.needs_2fa_setup && (
          <div className="bg-amber-600 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="h-4 w-4" />
              <span>Mandatory Google 2FA policy is active. You must enroll Google Authenticator now.</span>
            </div>
            <Link to={securityLink} className="rounded bg-white px-3 py-1 font-bold text-amber-800 hover:bg-amber-50">
              Setup 2FA Now →
            </Link>
          </div>
        )}

        {/* Live Targeted Admin Announcements */}
        {announcements.filter((a) => !dismissedAnn[a.id]).map((ann) => (
          <div
            key={ann.id}
            className={`px-4 lg:px-6 py-2.5 text-xs flex items-center justify-between gap-3 border-b ${
              ann.severity === "critical" ? "bg-red-600 text-white border-red-700" :
              ann.severity === "warning" || ann.severity === "maintenance" ? "bg-amber-500 text-slate-950 border-amber-600" :
              "bg-sky-600 text-white border-sky-700"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="h-4 w-4 shrink-0" />
              <strong className="shrink-0">{ann.title}:</strong>
              <span className="truncate">{ann.body}</span>
            </div>
            <button type="button" onClick={() => setDismissedAnn((p) => ({ ...p, [ann.id]: true }))} className="opacity-80 hover:opacity-100 shrink-0">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}

        <main className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full min-w-0 mx-auto overflow-x-clip">
          <Outlet context={{ settings, reloadSettings, reloadMe, me, live }} />
        </main>

        {/* Footer with MANRS & Euro-IX Shimmer Badges + Centered OpenIX Credit + Policies */}
        <footer className="border-t border-slate-200 bg-white px-4 lg:px-6 py-4 text-xs text-slate-500">
          <div className="max-w-[1440px] mx-auto grid grid-cols-1 md:grid-cols-3 items-center gap-3">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-3">
              <span className="font-semibold text-slate-700">{settings?.ixp_name || "Internet Exchange"}</span>
              <span>·</span>
              <Link to="/policies" className="hover:text-slate-900 hover:underline">{t("nav.policies")}</Link>
              <span>·</span>
              <Link to="/api-docs" className="hover:text-slate-900 hover:underline">{t("nav.apidocs")}</Link>
            </div>
            <div className="text-center text-[11px] text-slate-500" data-no-translate="1">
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
            <div className="flex justify-center md:justify-end">
              <ExchangeBadges settings={settings} compact />
            </div>
          </div>
        </footer>
      </div>

      <GdprCookieBanner />

      {/* Mobile App-Like Bottom Navigation Bar (< lg) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 safe-bottom">
        <div className="grid grid-cols-5 h-14">
          {[
            { to: "/", icon: LayoutDashboard, label: t("mob.home"), end: true },
            { to: "/members", icon: Users, label: t("mob.members") },
            { to: "/graphs", icon: BarChart3, label: t("mob.graphs") },
            { to: "/looking-glass", icon: Search, label: t("mob.tools") },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                    isActive ? accent.activeText : "text-slate-500"
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500"
          >
            <Menu className="h-4 w-4" />
            <span>{t("mob.menu")}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
