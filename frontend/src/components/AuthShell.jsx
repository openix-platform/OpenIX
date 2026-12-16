import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import { apiGet } from "../lib/api";
import { readCachedBrand, writeCachedBrand } from "../lib/brandCache";
import OpenIXMark from "./OpenIXMark";
import ExchangeBadges from "./ExchangeBadges";
import LanguagePicker from "./LanguagePicker";

const AUTH_PHOTOS = [
  "/auth/auth-1.webp",
  "/auth/auth-2.webp",
  "/auth/auth-3.webp",
  "/auth/auth-4.webp",
];

export const AUTH_ACCENTS = {
  "sidebar-classic": { btn: "bg-sky-700 hover:bg-sky-800", link: "text-sky-700", ring: "focus:border-sky-700" },
  "header-topbar": { btn: "bg-emerald-700 hover:bg-emerald-800", link: "text-emerald-700", ring: "focus:border-emerald-700" },
  "mega-menu": { btn: "bg-emerald-700 hover:bg-emerald-800", link: "text-emerald-700", ring: "focus:border-emerald-700" },
  "compact-rail": { btn: "bg-slate-900 hover:bg-slate-800", link: "text-slate-800", ring: "focus:border-slate-800" },
};

export default function AuthShell({ title, subtitle, children }) {
  const [settings, setSettings] = useState(() => readCachedBrand());
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("openix_color_mode") === "dark"; } catch { return false; }
  });
  const [imgFailed, setImgFailed] = useState(false);
  const photo = useMemo(() => AUTH_PHOTOS[Math.floor(Math.random() * AUTH_PHOTOS.length)], []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    apiGet("/settings")
      .then((s) => {
        setSettings(s);
        writeCachedBrand(s);
        try {
          if (!localStorage.getItem("openix_color_mode") && s.color_mode === "dark") {
            setDark(true);
          }
        } catch { /* ignore */ }
      })
      .catch(() => {});
  }, []);

  const effectiveTheme =
    settings?.auth_theme && settings.auth_theme !== "follow_site"
      ? settings.auth_theme
      : settings?.theme_layout || "sidebar-classic";
  const accent = AUTH_ACCENTS[effectiveTheme] || AUTH_ACCENTS["sidebar-classic"];
  const darkLogo = settings?.logo_dark_url || settings?.logo_light_url;
  const lightLogo = settings?.logo_light_url || settings?.logo_dark_url;
  const activeLogo = dark ? darkLogo : lightLogo;

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-slate-50 text-slate-900">
      {/* Left: Full-bleed rotating editorial telecom photography */}
      <div className="hidden lg:flex lg:w-[48%] relative bg-[#0b1120] overflow-hidden">
        {!imgFailed && (
          <img
            src={photo}
            alt=""
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
            loading="eager"
          />
        )}
        <div className="absolute inset-0 bg-slate-950/40" />
        <div className="relative z-10 mt-auto p-10 space-y-4">
          <div className="inline-flex items-center gap-3.5 rounded-xl bg-slate-950/75 backdrop-blur-md px-5 py-3.5 border border-white/15 text-white">
            {darkLogo ? (
              <img src={darkLogo} alt={settings?.ixp_shortname || "OpenIX"} className="h-9 max-w-[180px] object-contain" />
            ) : (
              <OpenIXMark className="h-9 w-9 text-sky-400" />
            )}
            <div>
              <div className="text-sm font-bold tracking-tight">{settings?.ixp_name || "OpenIX"}</div>
              {(settings?.city || settings?.country) && (
                <div className="text-[11px] text-slate-300 font-mono">
                  {[settings.city, settings.country].filter(Boolean).join(", ")}
                </div>
              )}
            </div>
          </div>
          <div className="ix-badge-surface-dark">
            <ExchangeBadges settings={settings} compact />
          </div>
        </div>
      </div>

      {/* Right: Centered prominent brand logo + crisp form card + Language & Dark/Light toggles */}
      <div className="flex-1 w-full min-w-0 flex flex-col justify-between lg:justify-center items-center px-4 py-4 sm:px-8 sm:py-10 relative">
        <div className="w-full flex items-center justify-end gap-2 mb-4 lg:mb-0 lg:w-auto lg:absolute lg:top-5 lg:right-5">
          <LanguagePicker />
          <button
            type="button"
            onClick={() => {
              const next = !dark;
              setDark(next);
              try { localStorage.setItem("openix_color_mode", next ? "dark" : "light"); } catch { /* ignore */ }
            }}
            title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 shadow-sm shrink-0"
          >
            {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
        <div className="w-full max-w-[440px] my-auto min-w-0">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            {/* Prominent Centered Brand Header */}
            <div className="px-5 pt-6 pb-4 sm:px-7 sm:pt-8 sm:pb-5 border-b border-slate-100 text-center space-y-3">
              <Link to="/" className="inline-flex items-center justify-center gap-2.5 max-w-full">
                {activeLogo ? (
                  <img
                    src={activeLogo}
                    alt={settings?.ixp_shortname || "Exchange"}
                    className="h-10 sm:h-12 max-w-[200px] sm:max-w-[240px] object-contain mx-auto"
                  />
                ) : settings ? (
                  <div className="inline-flex items-center gap-2.5">
                    <OpenIXMark className={`h-9 w-9 sm:h-10 sm:w-10 ${dark ? "text-emerald-400" : "text-slate-900"}`} />
                    <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                      {settings?.ixp_shortname || "OpenIX"}
                    </span>
                  </div>
                ) : (
                  <div className="h-10 w-36 rounded bg-slate-100 animate-pulse mx-auto" />
                )}
              </Link>
              <div>
                <h1 className="text-lg font-bold text-slate-900">{title}</h1>
                {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
              </div>
            </div>

            <div className="p-5 sm:p-7">
              {typeof children === "function" ? children({ accent, settings }) : children}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <Link to="/legal/peering" className="hover:text-slate-900 hover:underline">Policies &amp; GDPR</Link>
            <span>·</span>
            <Link to="/legal/service" className="hover:text-slate-900 hover:underline">MANRS &amp; Technical Policy</Link>
          </div>
        </div>
        <div className="h-2 lg:hidden" />
      </div>
    </div>
  );
}
