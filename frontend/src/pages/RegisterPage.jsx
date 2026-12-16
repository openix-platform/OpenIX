import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet, apiSend, setAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import AuthShell from "../components/AuthShell";
import PasswordInput from "../components/PasswordInput";
import PeeringDBLogo from "../components/PeeringDBLogo";

export default function RegisterPage() {
  const nav = useNavigate();
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const { swal, toast } = useAlerts();
  const [pdbEnabled, setPdbEnabled] = useState(false);
  const [pdbOnly, setPdbOnly] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet("/auth/peeringdb/config").then((r) => setPdbEnabled(Boolean(r.enabled))).catch(() => {});
    apiGet("/security/status").then((s) => setPdbOnly(Boolean(s.peeringdb_only_register))).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!agreed) {
      swal({
        icon: "warning",
        title: isTr ? "Politika Onayı Gerekli" : "Policies Required",
        text: isTr
          ? "Lütfen Kullanıcı, Üyelik ve KVKK/GDPR politikalarını onaylayın."
          : "Please accept the User, Membership & GDPR policies.",
      });
      return;
    }
    if (password.length < 6 || password !== confirm) {
      swal({
        icon: "warning",
        title: isTr ? "Geçersiz Parola" : "Invalid Password",
        text: isTr
          ? "Parolalar eşleşmeli ve en az 6 karakter olmalıdır."
          : "Passwords must match and be at least 6 characters.",
      });
      return;
    }
    setBusy(true);
    try {
      const res = await apiSend("/auth/register", "POST", { full_name: fullName, email, password });
      setAuthToken(res.token);
      toast({ icon: "success", title: isTr ? "Hesap Oluşturuldu" : "Account Created" });
      nav(res.user?.needs_2fa_setup ? "/profile#security" : "/portal", { replace: true });
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Kayıt Başarısız" : "Registration Failed", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={isTr ? "Ağ Operatörü Kaydı" : "Network Registration"}
      subtitle={isTr ? "PeeringDB doğrulaması ile hızlı üye kaydı." : "Verified operator onboarding via PeeringDB."}
    >
      {({ accent }) => (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <PeeringDBLogo className="h-6 w-6" withWordmark />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
                OAuth 2.0
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              {isTr
                ? "Adınız, kurumsal NOC e-posta adresiniz ve yetkili olduğunuz ASN bilgileri PeeringDB hesabınızdan otomatik olarak doğrulanır."
                : "Your name, NOC email, organization details, and authorized ASNs are automatically verified from your PeeringDB account."}
            </p>
            {pdbEnabled ? (
              <a
                href="/api/v1/auth/peeringdb/login"
                className="w-full h-11 inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900 hover:bg-slate-100 shadow-sm transition-colors"
              >
                <PeeringDBLogo className="h-5 w-5" />
                <span>{isTr ? "PeeringDB ile Kayıt Ol / Giriş Yap" : "Register / Sign In with PeeringDB"}</span>
              </a>
            ) : (
              <div className="rounded-md bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                {isTr
                  ? "PeeringDB OAuth2 henüz yönetici tarafından yapılandırılmadı."
                  : "PeeringDB OAuth2 is not configured yet by the exchange administrator."}
              </div>
            )}
          </div>

          {!pdbOnly && (
            <form onSubmit={submit} className="space-y-3 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                {isTr ? "veya Yerel Hesap Oluşturun" : "Or Local Account"}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Ad Soyad" : "Full Name"}</label>
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full h-10 rounded-lg border border-slate-200 px-3" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "E-posta" : "Email"}</label>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-10 rounded-lg border border-slate-200 px-3" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Parola" : "Password"}</label>
                  <PasswordInput required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-10 rounded-lg border border-slate-200 px-3" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Parola Tekrar" : "Confirm"}</label>
                  <PasswordInput required minLength={6} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full h-10 rounded-lg border border-slate-200 px-3" />
                </div>
              </div>
              <label className="flex items-start gap-2 cursor-pointer text-[11px] text-slate-600">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" />
                <span>
                  {isTr ? (
                    <>
                      <Link to="/legal/user" className={`underline ${accent.link}`}>Kullanıcı, Üyelik, Anti-Spam ve KVKK/GDPR Politikalarını</Link> kabul ediyorum.
                    </>
                  ) : (
                    <>
                      I accept the <Link to="/legal/user" className={`underline ${accent.link}`}>User, Membership, Anti-Spam &amp; GDPR Policies</Link>.
                    </>
                  )}
                </span>
              </label>
              <button type="submit" disabled={busy} className={`w-full h-10 inline-flex items-center justify-center rounded-lg text-white font-semibold ${accent.btn}`}>
                {busy ? (isTr ? "Oluşturuluyor..." : "Creating...") : (isTr ? "Hesap Oluştur" : "Create Account")}
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-slate-100 text-center text-slate-600">
            {isTr ? "Zaten hesabınız var mı?" : "Already registered?"}{" "}
            <Link to="/login" className={`font-semibold hover:underline ${accent.link}`}>
              {isTr ? "Giriş Yap" : "Sign In"}
            </Link>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
