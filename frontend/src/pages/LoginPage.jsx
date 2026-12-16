import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiGet, apiSend, setAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import AuthShell from "../components/AuthShell";
import CaptchaBox from "../components/CaptchaBox";
import PasswordInput from "../components/PasswordInput";
import PeeringDBLogo from "../components/PeeringDBLogo";

export default function LoginPage({ onLogin, isAdminPortal = false }) {
  const nav = useNavigate();
  const { t, lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const [params] = useSearchParams();
  const { swal, toast } = useAlerts();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaRequired, setCaptchaRequired] = useState(true);
  const [pdbEnabled, setPdbEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const oauthToken = params.get("oauth_token");
    const oauthErr = params.get("oauth_error");
    if (oauthToken) {
      setAuthToken(oauthToken);
      toast({
        icon: "success",
        title: isTr ? "PeeringDB ile Giriş Yapıldı" : "Signed In via PeeringDB",
        text: isTr ? "Oturumunuz başarıyla doğrulandı." : "Authenticated via PeeringDB OAuth2.",
      });
      nav("/portal", { replace: true });
      return;
    }
    if (oauthErr) {
      swal({
        icon: "error",
        title: isTr ? "PeeringDB Oturum Hatası" : "PeeringDB OAuth Error",
        text: oauthErr,
      });
    }
    apiGet("/auth/peeringdb/config").then((r) => setPdbEnabled(Boolean(r.enabled))).catch(() => {});
    apiGet("/security/status").then((s) => setCaptchaRequired(Boolean(s.login_captcha_enabled || s.flood_locked))).catch(() => {});
  }, [params, nav, swal, toast, isTr]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { email, password };
      if (captchaRequired && captchaToken) {
        payload.captcha_token = captchaToken;
        payload.captcha_answer = (captchaAnswer || "").trim();
      }
      if (isAdminPortal) payload.admin_portal = true;
      const res = await apiSend("/auth/login", "POST", payload);
      if (res.requires_2fa) {
        sessionStorage.setItem("openix_2fa_pending", JSON.stringify({ email, password, admin_portal: isAdminPortal }));
        toast({
          icon: "info",
          title: isTr ? "2FA Doğrulaması" : "2FA Verification",
          text: isTr ? "6 haneli doğrulama kodunuzu girin." : "Enter your 6-digit authenticator code.",
        });
        nav("/2fa");
        return;
      }
      setAuthToken(res.token);
      if (onLogin) onLogin(res.user);
      toast({ icon: "success", title: isTr ? "Giriş Başarılı" : "Signed In", text: res.user?.email || "" });
      const isAdminUser = res.user?.role === "admin" || res.user?.role === "staff";
      if (res.user?.needs_2fa_setup) {
        nav(isAdminUser ? "/admin/settings?tab=security" : "/profile#security", { replace: true });
      } else {
        nav(isAdminPortal && isAdminUser ? "/admin" : "/portal", { replace: true });
      }
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Giriş Başarısız" : "Sign In Failed", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={isAdminPortal ? (isTr ? "Yönetici Girişi" : "Administrator Sign In") : (isTr ? "Üye Portalı Girişi" : t("auth.signin_title"))}
      subtitle={
        isAdminPortal
          ? (isTr ? "Yetkili NOC ve IXP yöneticileri için giriş ekranı." : "NOC & Exchange Administration Portal.")
          : (isTr ? "PeeringDB hesabınız veya e-posta bilgilerinizle giriş yapın." : t("auth.signin_sub"))
      }
    >
      {({ accent }) => (
        <div className="space-y-4 text-xs">
          {pdbEnabled && (
            <>
              <a
                href="/api/v1/auth/peeringdb/login"
                className="w-full h-11 inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900 hover:bg-slate-50 shadow-sm transition-colors"
              >
                <PeeringDBLogo className="h-5 w-5" />
                <span>{isTr ? "PeeringDB ile Oturum Aç" : "Sign in with PeeringDB"}</span>
              </a>
              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200" /></div>
                <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                  <span className="bg-white px-2.5 text-slate-400">
                    {isTr ? "veya E-posta & Parola" : "or Email & Password"}
                  </span>
                </div>
              </div>
            </>
          )}

          <form onSubmit={submit} className="space-y-3.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t("auth.email")}</label>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-200 px-3"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-slate-700">{t("auth.password")}</label>
                <Link to="/forgot-password" className={`font-semibold hover:underline ${accent.link}`}>
                  {t("auth.forgot")}
                </Link>
              </div>
              <PasswordInput
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-200 px-3"
              />
            </div>

            {captchaRequired && (
              <CaptchaBox value={captchaAnswer} onChange={setCaptchaAnswer} onToken={setCaptchaToken} />
            )}

            <button
              type="submit"
              disabled={busy}
              className={`w-full h-10 inline-flex items-center justify-center rounded-lg text-white font-semibold transition-colors ${accent.btn}`}
            >
              {busy ? t("common.loading") : t("btn.signin")}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100 text-center text-slate-600">
            {isTr ? "Henüz hesabınız yok mu?" : t("auth.new_op")}{" "}
            <Link to="/register" className={`font-semibold hover:underline ${accent.link}`}>
              {isTr ? "PeeringDB ile Kayıt Ol" : t("auth.register_link")}
            </Link>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
