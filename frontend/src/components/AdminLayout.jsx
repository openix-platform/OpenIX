import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  Bot,
  Building2,
  Cable,
  Check,
  ChevronDown,
  DownloadCloud,
  FileSignature,
  Globe,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Network,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  User,
  Users,
  X,
} from "lucide-react";
import { EU_LANGS, useI18n } from "../lib/i18n";
import { apiGet, getAuthToken, setAuthToken } from "../lib/api";
import { readCachedBrand, writeCachedBrand } from "../lib/brandCache";
import OpenIXMark from "./OpenIXMark";
import NotificationCenter from "./NotificationCenter";

function healthGradeBadgeClass(grade, isActive) {
  const g = String(grade || "").trim().toUpperCase();
  if (isActive) {
    return "bg-white/20 text-white border-white/30";
  }
  if (g.startsWith("A")) return "bg-emerald-500/20 text-emerald-300 border-emerald-400/40";
  if (g.startsWith("B")) return "bg-sky-500/20 text-sky-300 border-sky-400/40";
  if (g.startsWith("C")) return "bg-amber-500/20 text-amber-300 border-amber-400/40";
  return "bg-red-500/20 text-red-300 border-red-400/40";
}

function FlagSprite({ spriteIdx, width = 18, height = 13 }) {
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

function AdminLangPicker() {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  const active = EU_LANGS.find((l) => l.code === lang) || EU_LANGS[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const ql = q.trim().toLowerCase();
  const list = EU_LANGS.filter((l) => !ql || l.name.toLowerCase().includes(ql) || l.code.includes(ql));

  return (
    <div className="relative" ref={ref} data-no-translate="1">
      <button
        type="button"
        onClick={() => { setQ(""); setOpen((v) => !v); }}
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <FlagSprite spriteIdx={active.spriteIdx} width={16} height={12} />
        <span>{active.label}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>
      {open && (
        <div className="fixed inset-x-3 bottom-3 max-h-[75vh] md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-[min(92vw,720px)] z-50 flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Globe className="h-4 w-4 text-emerald-600" />
              <span>{t("top.languages")}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("top.search_lang")} className="h-7 w-40 rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs" />
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-200"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="overflow-y-auto p-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5">
            {list.map((opt) => {
              const sel = opt.code === lang;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => { setLang(opt.code); setOpen(false); }}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${sel ? "border-emerald-600 bg-emerald-50 text-slate-900" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
                >
                  <FlagSprite spriteIdx={opt.spriteIdx} width={18} height={13} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold">{opt.name}</div>
                    <div className="text-[10px] text-slate-500 flex items-center justify-between">
                      <span>{opt.label}</span>
                      {sel && <Check className="h-3 w-3 text-emerald-600" />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Admin Shell (/admin/*) — Clean executive layout with zero redundant badges or truncated sidebar text.
 */
export default function AdminLayout() {
  const { t } = useI18n();
  const nav = useNavigate();
  const location = useLocation();
  const [settings, setSettings] = useState(() => readCachedBrand());
  const [me, setMe] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [logoErr, setLogoErr] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [healthGrade, setHealthGrade] = useState(null);
  const userRef = useRef(null);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("openix_color_mode") === "dark"; } catch { return false; }
  });

  const reloadSettings = () =>
    apiGet("/settings")
      .then((s) => {
        setSettings(s);
        writeCachedBrand(s);
      })
      .catch(() => {});

  const reloadMe = () => {
    if (!getAuthToken()) { setMe(null); return; }
    apiGet("/auth/me").then((r) => setMe(r.user)).catch(() => setMe(null));
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    reloadSettings();
    reloadMe();
    apiGet("/admin/updates/status").then(setUpdateInfo).catch(() => {});
    apiGet("/health-check")
      .then((res) => {
        const g = res?.grade || res?.overall_grade || res?.summary?.grade || null;
        if (g) setHealthGrade(String(g));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLogoErr(false);
  }, [settings?.logo_dark_url, settings?.logo_light_url]);

  useEffect(() => {
    if (!userOpen) return undefined;
    const onDoc = (e) => { if (userRef.current && !userRef.current.contains(e.target)) setUserOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [userOpen]);

  const logout = () => {
    setAuthToken("");
    const path = (settings?.admin_login_path || "/admin-login").trim();
    nav(path.startsWith("/") ? path : `/${path}`, { replace: true });
  };

  const adminNav = [
    { to: "/admin", icon: LayoutDashboard, label: "Overview", end: true },
    { to: "/admin/health-check", icon: ShieldCheck, label: "IXP Health Check", badge: healthGrade },
    { to: "/admin/page-builder", icon: LayoutTemplate, label: "Page Builder" },
    { to: "/admin/switches", icon: Network, label: t("nav.switches") },
    { to: "/admin/patch-panels", icon: Cable, label: t("nav.patch") },
    { to: "/admin/facilities", icon: Building2, label: t("nav.facilities") },
    { to: "/admin/vlans", icon: Layers, label: t("nav.vlans") },
    { to: "/admin/members", icon: Users, label: t("nav.members") },
    { to: "/admin/contracts", icon: FileSignature, label: "Contracts & PDF" },
    { to: "/admin/commerce", icon: ShoppingBag, label: "Commerce & Billing" },
    { to: "/admin/tickets", icon: MessageSquare, label: t("nav.tickets") },
    { to: "/admin/ai-studio", icon: Bot, label: "AI & MCP Studio" },
    { to: "/admin/users", icon: ShieldCheck, label: t("nav.users") },
    { to: "/admin/updates", icon: DownloadCloud, label: "Updates & Packages" },
    { to: "/admin/audit-logs", icon: ScrollText, label: t("nav.audit_logs") },
    { to: "/admin/settings", icon: Settings, label: t("nav.settings") },
    { to: "/admin/guide", icon: BookOpen, label: t("nav.guide") },
  ];

  const activeNavItem =
    adminNav.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    ) || adminNav[0];

  const sidebarLogo = settings?.logo_dark_url || settings?.logo_light_url || "";

  const Sidebar = (
    <div className="flex h-full flex-col bg-[#0b1322] text-slate-200 border-r border-slate-800/90">
      {/* Clean full-width brand header — zero truncated text next to the logo */}
      <div className="h-14 px-4 border-b border-slate-800/90 flex items-center justify-between gap-2">
        <Link to="/admin" className="flex items-center min-w-0">
          {sidebarLogo && !logoErr ? (
            <img
              src={sidebarLogo}
              alt={settings?.ixp_shortname || "Admin"}
              onError={() => setLogoErr(true)}
              className="h-8 max-w-[170px] object-contain object-left"
            />
          ) : settings ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <OpenIXMark className="h-7 w-7 text-emerald-400 shrink-0" />
              <span className="truncate text-sm font-bold text-white tracking-tight">
                {settings.ixp_shortname || "OpenIX"}
              </span>
            </div>
          ) : (
            <div className="h-7 w-28 rounded bg-slate-800 animate-pulse" />
          )}
        </Link>
        <button type="button" onClick={() => setMobileOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
        {adminNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-emerald-700 text-white font-semibold"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1">{item.label}</span>
                  {item.badge && (
                    <span
                      data-no-translate="1"
                      className={`ml-auto shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none ${healthGradeBadgeClass(item.badge, isActive)}`}
                    >
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-800/90 p-3 space-y-1.5 text-xs">
        <Link
          to="/portal"
          className="w-full inline-flex items-center gap-2 rounded-md px-3 py-2 font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-slate-400" /> Member Portal
        </Link>
        <Link
          to="/"
          className="w-full inline-flex items-center gap-2 rounded-md px-3 py-2 font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <Globe className="h-3.5 w-3.5 text-slate-400" /> Public Homepage
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-slate-50 text-slate-900">
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{Sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] h-full">{Sidebar}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Minimal Topbar — Current section title on left, utilities + user menu on right */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md border border-slate-200 p-1.5 text-slate-600 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-slate-900 truncate">
              {activeNavItem.label}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NotificationCenter isAdminOrStaff={true} />
            <button
              type="button"
              onClick={() => {
                const next = !dark;
                setDark(next);
                try { localStorage.setItem("openix_color_mode", next ? "dark" : "light"); } catch { /* ignore */ }
              }}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
              title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
            </button>
            <AdminLangPicker />

            {me && (
              <div className="relative" ref={userRef}>
                <button
                  type="button"
                  onClick={() => setUserOpen((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <User className="h-3.5 w-3.5 text-emerald-700" />
                  <span className="hidden sm:inline max-w-[140px] truncate">{me.full_name || me.email}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>
                {userOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-slate-200 bg-white shadow-xl p-1.5 text-xs z-50">
                    <div className="px-3 py-2 border-b border-slate-100">
                      <div className="font-bold text-slate-900 truncate">{me.full_name}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">{me.email}</div>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setUserOpen(false)}
                      className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <User className="h-3.5 w-3.5 text-slate-400" /> Profile &amp; Security
                    </Link>
                    <button
                      type="button"
                      onClick={() => { setUserOpen(false); logout(); }}
                      className="w-full flex items-center gap-2 rounded-md px-3 py-2 font-semibold text-red-600 hover:bg-red-50"
                    >
                      <LogOut className="h-3.5 w-3.5" /> {t("btn.signout")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {updateInfo?.update_available && (
          <div className="bg-emerald-700 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <ArrowUpCircle className="h-4 w-4 shrink-0" />
              <span>
                OpenIX <strong>v{updateInfo.latest_version}</strong> is available (installed: v{updateInfo.current_version}).
              </span>
            </div>
            <Link
              to="/admin/updates"
              className="rounded-md bg-white/15 hover:bg-white/25 px-3 py-1 font-semibold text-white transition-colors"
            >
              View Changelog &amp; Update →
            </Link>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full min-w-0 mx-auto overflow-x-clip">
          <Outlet context={{ settings, reloadSettings, reloadMe, me }} />
        </main>
      </div>
    </div>
  );
}
