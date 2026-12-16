import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, KeyRound, Moon, Sun } from "lucide-react";
import { apiGet, apiSend, setAuthToken } from "../lib/api";
import { readCachedBrand, writeCachedBrand } from "../lib/brandCache";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import OpenIXMark from "../components/OpenIXMark";
import CaptchaBox from "../components/CaptchaBox";
import LanguagePicker from "../components/LanguagePicker";
import PasswordInput from "../components/PasswordInput";

const ADMIN_PHOTOS = [
  "/auth/auth-3.webp",
  "/auth/auth-4.webp",
  "/auth/auth-1.webp",
  "/auth/auth-2.webp",
];

export default function AdminLoginPage() {
  const nav = useNavigate();
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [settings, setSettings] = useState(() => readCachedBrand());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaRequired, setCaptchaRequired] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("openix_color_mode") === "dark"; } catch { return false; }
  });

  const photo = useMemo(() => ADMIN_PHOTOS[Math.floor(Math.random() * ADMIN_PHOTOS.length)], []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    apiGet("/settings").then((s) => { setSettings(s); writeCachedBrand(s); }).catch(() => {});
    apiGet("/security/status").then((s) => setCaptchaRequired(Boolean(s.login_captcha_enabled || s.flood_locked))).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiSend("/auth/login", "POST", {
        email,
        password,
        captcha_token: captchaToken,
        captcha_answer: captchaAnswer,
        admin_portal: true,
      });
      if (res.requires_2fa) {
        sessionStorage.setItem("openix_2fa_pending", JSON.stringify({ email, password, admin_portal: true }));
        toast({ icon: "info", title: "2FA Verification", text: "Enter your 6-digit authenticator code." });
        nav("/2fa");
        return;
      }
      setAuthToken(res.token);
      toast({ icon: "success", title: "Signed In", text: res.user?.email || "" });
      if (res.user?.needs_2fa_setup) {
        nav("/admin/settings?tab=security", { replace: true });
      } else {
        nav("/admin", { replace: true });
      }
    } catch (ex) {
      swal({ icon: "error", title: "Sign In Failed", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  const darkLogo = settings?.logo_dark_url || settings?.logo_light_url;
  const lightLogo = settings?.logo_light_url || settings?.logo_dark_url;
  const activeLogo = dark ? darkLogo : lightLogo;

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-slate-50 text-slate-900">
      {/* Left: Crisp Form Panel (Responsive full-width on mobile, 46% on desktop — inverted clean editorial layout) */}
      <div className="w-full min-w-0 lg:w-[46%] flex flex-col justify-between bg-white border-r border-slate-200 px-4 py-5 sm:px-10 lg:px-16">
        <div className="flex items-center justify-between gap-3">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Member Portal
          </Link>
          <div className="flex items-center gap-2">
            <LanguagePicker />
            <button
              type="button"
              onClick={() => {
                const next = !dark;
                setDark(next);
                try { localStorage.setItem("openix_color_mode", next ? "dark" : "light"); } catch { /* ignore */ }
              }}
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50"
              title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="w-full max-w-sm mx-auto py-10 space-y-6 text-xs">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {activeLogo ? (
                <img src={activeLogo} alt={settings?.ixp_shortname || "Exchange"} className="h-10 max-w-[200px] object-contain" />
              ) : settings ? (
                <div className="flex items-center gap-2.5">
                  <OpenIXMark className={`h-9 w-9 ${dark ? "text-emerald-400" : "text-slate-900"}`} />
                  <span className="text-lg font-bold tracking-tight text-slate-900">
                    {settings?.ixp_shortname || "OpenIX"}
                  </span>
                </div>
              ) : (
                <div className="h-9 w-36 rounded bg-slate-100 animate-pulse" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Administrator Sign In</h1>
              <p className="text-slate-500 mt-1">Sign in with your administrator or NOC staff credentials.</p>
            </div>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">{t("auth.email")}</label>
              <input
                required
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 rounded-lg border border-slate-200 px-3.5 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-semibold text-slate-700">{t("auth.password")}</label>
                <Link to="/forgot-password" className="font-semibold text-sky-600 hover:underline">
                  {t("auth.forgot")}
                </Link>
              </div>
              <PasswordInput
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 rounded-lg border border-slate-200 px-3.5 text-sm"
              />
            </div>

            {captchaRequired && (
              <CaptchaBox value={captchaAnswer} onChange={setCaptchaAnswer} onToken={setCaptchaToken} />
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {busy ? t("common.loading") : t("btn.signin")}
            </button>
          </form>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center justify-between">
          <span>{settings?.ixp_name || "OpenIX"}</span>
          <Link to="/legal/user" className="hover:text-slate-700 hover:underline">{t("nav.policies")}</Link>
        </div>
      </div>

      {/* Right: Clean Full-Bleed Architectural NOC Photography */}
      <div className="hidden lg:flex lg:w-[54%] relative bg-[#0b1120] overflow-hidden">
        <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover" loading="eager" />
        <div className="absolute inset-0 bg-slate-950/35" />
      </div>
    </div>
  );
}
