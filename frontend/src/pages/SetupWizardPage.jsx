import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Check, Copy, ExternalLink, HelpCircle, KeyRound, Moon, Network, Palette, Server, ShieldCheck, Sun, X } from "lucide-react";
import { apiGet, apiSend, setAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import OpenIXMark from "../components/OpenIXMark";
import LanguagePicker from "../components/LanguagePicker";
import PasswordInput from "../components/PasswordInput";
import { COUNTRIES, getCitiesForCountry } from "../lib/geoData";

const SETUP_THEMES = [
  { id: "mega-menu", name: "Mega-Menu", accent: "#4f46e5", desc: "Grouped dropdowns · Navy & Indigo" },
  { id: "sidebar-classic", name: "Corporate Sidebar", accent: "#0284c7", desc: "Fixed left rail · Slate & Sky" },
  { id: "header-topbar", name: "Top Header", accent: "#059669", desc: "Full-width top menu · Carbon & Emerald" },
  { id: "compact-rail", name: "Compact Rail", accent: "#d97706", desc: "Icon rail · Graphite & Amber" },
];

const FIELD_HELP = {
  admin_name: "Full name of the primary exchange administrator displayed in audit logs and NOC ticket replies.",
  admin_email: "Login email address for the primary Super Administrator account. Used for system security alerts.",
  admin_password: "Minimum 6 characters. Use a strong unique password; you can enable Google Authenticator 2FA after setup.",
  admin_login_path: "Custom private URL path for administrator sign-in (default: /admin-login). Keeps admin login separate from the member login page.",
  ixp_name: "Official full legal or commercial name of your Internet Exchange Point displayed on the public homepage, policies, and emails.",
  ixp_shortname: "Short brand code of your exchange shown in the top bar, BGP config templates, and Euro-IX IX-F export.",
  ixp_asn: "Autonomous System Number allocated to your IXP Route Servers and management network (numeric only, without AS prefix).",
  ixf_id: "Optional Euro-IX IXPDB numeric identifier. Allows 1-click Euro-IX profile and member synchronization.",
  peeringdb_ix_id: "Optional PeeringDB Exchange ID used to link PeeringDB records and IX-F export metadata.",
  country: "Primary country where your exchange operates. Selecting a country loads its complete list of cities and provinces.",
  city: "Primary city or metropolitan area of your Point of Presence (PoP).",
  vlan_id: "IEEE 802.1Q VLAN tag used by the public peering switching fabric (e.g. 100).",
  peering_lan_v4: "Public IPv4 subnet in CIDR notation allocated to the shared peering LAN (e.g. 192.0.2.0/24).",
  peering_lan_v6: "Public IPv6 subnet in CIDR notation allocated to the shared peering LAN (e.g. 2001:db8:1::/64).",
  theme_layout: "Select the structural layout and accent palette for the member portal and public homepage. Can be changed anytime in Settings.",
  color_mode: "Choose whether new visitors see Light Mode or Dark Mode by default. Every user can still toggle locally.",
  auth_theme: "Controls whether Sign In, Registration, 2FA, and Password Reset screens follow the active site theme or use an independent theme.",
  mail_template_theme: "Controls the color theme of outgoing branded HTML emails (welcome, peering requests, password resets, and NOC alerts).",
  require_2fa: "When enabled, all administrators, NOC staff, and members are required to enroll Google Authenticator TOTP 2FA.",
  rs1_ipv4: "Primary Route Server IPv4 address on the peering LAN used in BIRD 2, MikroTik, and FRR BGP templates.",
  rs1_ipv6: "Primary Route Server IPv6 address on the peering LAN for IPv6 multilateral peering sessions.",
  rs2_ipv4: "Optional redundant secondary Route Server IPv4 address for high-availability peering.",
  rs2_ipv6: "Optional redundant secondary Route Server IPv6 address.",
  birdseye_url: "Optional Birdseye (BIRD 2) HTTP JSON API URL. If left empty, Looking Glass queries live RIPE NCC RIS collectors automatically.",
  website: "Official website URL of your exchange shown on policies, emails, and IX-F JSON export.",
  noc_email: "24/7 Network Operations Center email address displayed in policies, Peering Request fallbacks, and IX-F metadata.",
  noc_phone: "Emergency 24/7 NOC telephone number displayed on the corporate homepage and governance policies.",
  peeringdb_client_id: "OAuth2 Client ID generated in your PeeringDB account OAuth Applications panel. Required for verified ASN member onboarding.",
  peeringdb_client_secret: "OAuth2 Client Secret paired with your PeeringDB Client ID. Stored securely in exchange settings.",
  ixp_legal_name: "Official registered legal entity name of the exchange operator used in Interconnection Agreement PDFs.",
  ixp_tax_id: "Corporate Tax ID, VAT, EIN, or Chamber of Commerce registration number shown on legal agreements.",
  ixp_registered_address: "Registered corporate headquarters address printed on Interconnection Agreement contracts.",
  ixp_signatory_name: "Full name of the authorized exchange officer signing member Interconnection Agreements.",
  ixp_signatory_title: "Official title of the exchange signatory (e.g. Exchange Director, Managing Director).",
  ixp_jurisdiction: "Governing law and legal jurisdiction clause printed in the Interconnection Agreement PDF.",
};

function FieldLabel({ label, helpKey, activeHelp, setActiveHelp, required = false }) {
  const isOpen = activeHelp === helpKey;
  return (
    <div className="relative flex items-center justify-between gap-2 mb-1.5">
      <label className="text-xs font-semibold text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {helpKey && FIELD_HELP[helpKey] && (
        <button
          type="button"
          onClick={() => setActiveHelp(isOpen ? null : helpKey)}
          aria-label="Field explanation"
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] transition-colors ${
            isOpen
              ? "border-sky-500 bg-sky-50 text-sky-700"
              : "border-slate-200 bg-slate-50 text-slate-500 hover:border-sky-400 hover:text-sky-600"
          }`}
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      )}
      {isOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-72 sm:w-80 rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-700 shadow-xl leading-relaxed">
          <div className="flex items-start justify-between gap-2">
            <p className="flex-1">{FIELD_HELP[helpKey]}</p>
            <button
              type="button"
              onClick={() => setActiveHelp(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SetupWizardPage({ onComplete }) {
  const nav = useNavigate();
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [activeHelp, setActiveHelp] = useState(null);
  const [deferPeeringDb, setDeferPeeringDb] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("openix_color_mode") === "dark"; } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // Defense-in-depth: permanently disable /setup once installation is completed
  useEffect(() => {
    apiGet("/setup/status")
      .then((s) => {
        if (s?.setup_completed || s?.has_admin) {
          setLocked(true);
          nav("/login", { replace: true });
        }
      })
      .catch(() => {});
  }, [nav]);

  // STRICTLY EMPTY text fields — zero pre-filled third-party or org values
  const [form, setForm] = useState({
    admin_email: "",
    admin_name: "",
    admin_password: "",
    ixp_name: "",
    ixp_shortname: "",
    ixf_id: "",
    peeringdb_ix_id: "",
    ixp_asn: "",
    country: "",
    city: "",
    peering_lan_v4: "",
    peering_lan_v6: "",
    vlan_id: "",
    rs1_ipv4: "",
    rs1_ipv6: "",
    rs2_ipv4: "",
    rs2_ipv6: "",
    birdseye_url: "",
    website: "",
    noc_email: "",
    noc_phone: "",
    theme_layout: "mega-menu",
    color_mode: "light",
    auth_theme: "follow_site",
    mail_template_theme: "follow_site",
    require_2fa: false,
    admin_login_path: "",
    powered_by_osnet: false,
    peeringdb_client_id: "",
    peeringdb_client_secret: "",
    ixp_legal_name: "",
    ixp_tax_id: "",
    ixp_registered_address: "",
    ixp_signatory_name: "",
    ixp_signatory_title: "",
    ixp_jurisdiction: "",
  });

  const validateStep1 = () => {
    if (!form.admin_name.trim()) {
      swal({ icon: "warning", title: "Admin Name Required", text: "Enter the administrator full name." });
      return false;
    }
    if (!form.admin_email.trim() || !form.admin_email.includes("@")) {
      swal({ icon: "warning", title: "Valid Email Required", text: "Enter a valid administrator email address." });
      return false;
    }
    if (!form.admin_password || form.admin_password.length < 6) {
      swal({ icon: "warning", title: "Password Too Short", text: "Password must be at least 6 characters." });
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    if (!form.ixp_name.trim() || !form.ixp_shortname.trim()) {
      swal({ icon: "warning", title: "Exchange Name Required", text: "Enter both Exchange Full Name and Shortname." });
      return false;
    }
    const asnNum = Number(form.ixp_asn);
    if (!Number.isInteger(asnNum) || asnNum < 1) {
      swal({ icon: "warning", title: "Valid ASN Required", text: "Enter a valid numeric ASN." });
      return false;
    }
    return true;
  };

  const validateStep5 = () => {
    if (deferPeeringDb) return true;
    if (!form.peeringdb_client_id.trim() || !form.peeringdb_client_secret.trim()) {
      swal({
        icon: "warning",
        title: "PeeringDB OAuth2 Credentials Required",
        text: "Enter both PeeringDB Client ID and Client Secret for mandatory member onboarding, or check 'Configure PeeringDB later (lab/offline mode)' to proceed.",
      });
      return false;
    }
    return true;
  };

  const goNext = () => {
    setActiveHelp(null);
    if (step === 1 && !validateStep1()) return;
    if (step === 2 && !validateStep2()) return;
    setStep((s) => Math.min(5, s + 1));
  };

  const finish = async () => {
    setActiveHelp(null);
    if (!validateStep1()) { setStep(1); return; }
    if (!validateStep2()) { setStep(2); return; }
    if (!validateStep5()) { setStep(5); return; }
    setBusy(true);
    try {
      const res = await apiSend("/setup/complete", "POST", {
        ...form,
        ixf_id: form.ixf_id ? Number(form.ixf_id) : 0,
        peeringdb_ix_id: form.peeringdb_ix_id ? Number(form.peeringdb_ix_id) : 0,
        ixp_asn: Number(form.ixp_asn),
        vlan_id: form.vlan_id ? Number(form.vlan_id) : 100,
        admin_login_path: form.admin_login_path.trim()
          ? (form.admin_login_path.trim().startsWith("/") ? form.admin_login_path.trim() : `/${form.admin_login_path.trim()}`)
          : "/admin-login",
        peeringdb_client_id: form.peeringdb_client_id.trim(),
        peeringdb_client_secret: form.peeringdb_client_secret.trim(),
        peeringdb_oauth_enabled: true,
        peeringdb_only_register: true,
        ixp_legal_name: form.ixp_legal_name.trim(),
        ixp_tax_id: form.ixp_tax_id.trim(),
        ixp_registered_address: form.ixp_registered_address.trim(),
        ixp_signatory_name: form.ixp_signatory_name.trim(),
        ixp_signatory_title: form.ixp_signatory_title.trim(),
        ixp_jurisdiction: form.ixp_jurisdiction.trim(),
      });
      if (res.token) setAuthToken(res.token);
      localStorage.setItem("openix_color_mode", form.color_mode);
      if (onComplete) await onComplete();
      toast({ icon: "success", title: "Installation Complete", text: "Opening Site Settings for SMTP, Logo & PeeringDB configuration." });
      nav("/admin/settings?welcome=1", { replace: true });
    } catch (ex) {
      await swal({ icon: "error", title: "Setup Error", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  if (locked) return null;

  const liveShort = form.ixp_shortname.trim();
  const liveFull = form.ixp_name.trim();
  const cities = getCitiesForCountry(form.country);
  const peeringDbRedirectUri = `${window.location.origin}/api/v1/auth/peeringdb/callback`;
  const inpCls = "w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none";

  const copyRedirectUri = () => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(peeringDbRedirectUri).catch(() => {});
    } else {
      const ta = document.createElement("textarea");
      ta.value = peeringDbRedirectUri;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopiedRedirect(true);
    toast({ icon: "success", title: "Redirect URI Copied", text: peeringDbRedirectUri });
    setTimeout(() => setCopiedRedirect(false), 1800);
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center">
      {/* Top Floating Bar — Outside card so LanguagePicker dropdown NEVER clips or shifts! */}
      <div className="w-full max-w-4xl mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-slate-500">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          <span className="font-semibold text-slate-700">Initial Installation Wizard</span>
          <span>·</span>
          <span>Click any</span>
          <HelpCircle className="h-3.5 w-3.5 text-sky-600 inline" />
          <span>icon for field help</span>
        </div>
        <div className="flex items-center gap-2">
          <LanguagePicker />
          <button
            type="button"
            onClick={() => {
              const next = !dark;
              setDark(next);
              try { localStorage.setItem("openix_color_mode", next ? "dark" : "light"); } catch { /* ignore */ }
            }}
            aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Main Spacious Wizard Container (NO overflow-hidden so help popovers stay crisp!) */}
      <div className="w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Live Brand Preview Header */}
        <div className="rounded-t-2xl bg-[#0f172a] text-white px-6 sm:px-8 py-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <OpenIXMark className="h-10 w-10 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight truncate">
                  {liveShort || "OpenIX Setup"}
                </h1>
                {liveShort && (
                  <span className="rounded bg-sky-500/20 border border-sky-400/30 px-2 py-0.5 text-[10px] font-mono text-sky-300">
                    Live Preview
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {liveFull || "Administrator, exchange network, layout theme & security configuration"}
              </p>
            </div>
          </div>
          <span className="rounded-lg bg-slate-800 border border-slate-700 px-3 py-1.5 font-mono text-xs text-slate-200 shrink-0">
            Step {step} / 5
          </span>
        </div>

        {/* 5-Step Tab Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 border-b border-slate-200 bg-slate-50 text-xs">
          {[
            { n: 1, icon: ShieldCheck, label: "1. Admin" },
            { n: 2, icon: Network, label: "2. Network" },
            { n: 3, icon: Palette, label: "3. Theme & UI" },
            { n: 4, icon: Server, label: "4. Route Server" },
            { n: 5, icon: KeyRound, label: "5. PeeringDB & Legal" },
          ].map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.n}
                type="button"
                onClick={() => {
                  setActiveHelp(null);
                  if (s.n > step) {
                    if (step === 1 && !validateStep1()) return;
                    if (s.n >= 3 && !validateStep2()) return;
                  }
                  setStep(s.n);
                }}
                className={`flex items-center justify-center gap-2 py-3.5 font-semibold border-b-2 transition-colors ${
                  step === s.n
                    ? "border-sky-600 bg-white text-sky-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Form Body */}
        <div className="p-6 sm:p-8 space-y-5">
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <FieldLabel label="Administrator Full Name" helpKey="admin_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  value={form.admin_name}
                  onChange={(e) => setForm({ ...form, admin_name: e.target.value })}
                  autoComplete="name"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Administrator Email" helpKey="admin_email" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  type="email"
                  value={form.admin_email}
                  onChange={(e) => setForm({ ...form, admin_email: e.target.value })}
                  autoComplete="email"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Password" helpKey="admin_password" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <PasswordInput
                  value={form.admin_password}
                  onChange={(e) => setForm({ ...form, admin_password: e.target.value })}
                  autoComplete="new-password"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Custom Admin Login URL Path" helpKey="admin_login_path" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  value={form.admin_login_path}
                  onChange={(e) => setForm({ ...form, admin_login_path: e.target.value })}
                  placeholder="/admin-login"
                  className={`${inpCls} font-mono`}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <FieldLabel label="Exchange Full Name" helpKey="ixp_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  value={form.ixp_name}
                  onChange={(e) => setForm({ ...form, ixp_name: e.target.value })}
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Shortname" helpKey="ixp_shortname" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  value={form.ixp_shortname}
                  onChange={(e) => setForm({ ...form, ixp_shortname: e.target.value })}
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Exchange ASN" helpKey="ixp_asn" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  type="number"
                  value={form.ixp_asn}
                  onChange={(e) => setForm({ ...form, ixp_asn: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="VLAN Tag (802.1Q)" helpKey="vlan_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  type="number"
                  value={form.vlan_id}
                  onChange={(e) => setForm({ ...form, vlan_id: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Euro-IX IX-F ID (optional)" helpKey="ixf_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  type="number"
                  value={form.ixf_id}
                  onChange={(e) => setForm({ ...form, ixf_id: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="PeeringDB IX ID (optional)" helpKey="peeringdb_ix_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  type="number"
                  value={form.peeringdb_ix_id}
                  onChange={(e) => setForm({ ...form, peeringdb_ix_id: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Country" helpKey="country" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value, city: "" })}
                  className={inpCls}
                >
                  <option value="">Select Country...</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel label="City" helpKey="city" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <select
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  disabled={!form.country}
                  className={`${inpCls} disabled:opacity-50`}
                >
                  <option value="">{form.country ? "Select City..." : "Select Country first..."}</option>
                  {cities.map((ct) => (
                    <option key={ct} value={ct}>{ct}</option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel label="Peering LAN IPv4 (CIDR)" helpKey="peering_lan_v4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  value={form.peering_lan_v4}
                  onChange={(e) => setForm({ ...form, peering_lan_v4: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Peering LAN IPv6 (CIDR)" helpKey="peering_lan_v6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  value={form.peering_lan_v6}
                  onChange={(e) => setForm({ ...form, peering_lan_v6: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <FieldLabel label="Portal Layout Theme" helpKey="theme_layout" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SETUP_THEMES.map((th) => {
                    const sel = form.theme_layout === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setForm({ ...form, theme_layout: th.id })}
                        className={`rounded-xl border-2 p-4 text-left transition-colors ${
                          sel ? "border-sky-600 bg-sky-50/40" : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-slate-900">{th.name}</span>
                          <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: th.accent }} />
                        </div>
                        <div className="text-xs text-slate-500 mt-1">{th.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div>
                  <FieldLabel label="Default Color Mode" helpKey="color_mode" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select
                    value={form.color_mode}
                    onChange={(e) => {
                      setForm({ ...form, color_mode: e.target.value });
                      setDark(e.target.value === "dark");
                    }}
                    className={inpCls}
                  >
                    <option value="light">Light Mode</option>
                    <option value="dark">Dark Mode</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Auth Screens Theme" helpKey="auth_theme" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select value={form.auth_theme} onChange={(e) => setForm({ ...form, auth_theme: e.target.value })} className={inpCls}>
                    <option value="follow_site">Follow Site Theme</option>
                    <option value="mega-menu">Mega-Menu (Indigo)</option>
                    <option value="sidebar-classic">Corporate (Sky)</option>
                    <option value="header-topbar">Top Header (Emerald)</option>
                    <option value="compact-rail">Compact Rail (Amber)</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Email Templates Theme" helpKey="mail_template_theme" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select value={form.mail_template_theme} onChange={(e) => setForm({ ...form, mail_template_theme: e.target.value })} className={inpCls}>
                    <option value="follow_site">Follow Site Theme</option>
                    <option value="mega-menu">Mega-Menu (Indigo)</option>
                    <option value="sidebar-classic">Corporate (Sky)</option>
                    <option value="header-topbar">Top Header (Emerald)</option>
                    <option value="compact-rail">Compact Rail (Amber)</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-4">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={form.require_2fa}
                    onChange={(e) => setForm({ ...form, require_2fa: e.target.checked })}
                    className="h-4 w-4 accent-sky-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-800">Require Google Authenticator 2FA for All Users</div>
                    <div className="text-[11px] text-slate-500">Enforces TOTP 6-digit verification across admin and member portals.</div>
                  </div>
                </label>
                <FieldLabel label="" helpKey="require_2fa" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <FieldLabel label="Route Server 1 IPv4" helpKey="rs1_ipv4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.rs1_ipv4} onChange={(e) => setForm({ ...form, rs1_ipv4: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 1 IPv6" helpKey="rs1_ipv6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.rs1_ipv6} onChange={(e) => setForm({ ...form, rs1_ipv6: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 2 IPv4 (optional)" helpKey="rs2_ipv4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.rs2_ipv4} onChange={(e) => setForm({ ...form, rs2_ipv4: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 2 IPv6 (optional)" helpKey="rs2_ipv6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.rs2_ipv6} onChange={(e) => setForm({ ...form, rs2_ipv6: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
              <div className="md:col-span-2">
                <FieldLabel label="Birdseye BIRD 2 API URL (optional)" helpKey="birdseye_url" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.birdseye_url} onChange={(e) => setForm({ ...form, birdseye_url: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Exchange Website URL" helpKey="website" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className={inpCls} />
              </div>
              <div>
                <FieldLabel label="NOC Email" helpKey="noc_email" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input type="email" value={form.noc_email} onChange={(e) => setForm({ ...form, noc_email: e.target.value })} className={inpCls} />
              </div>
              <div className="md:col-span-2">
                <FieldLabel label="NOC Emergency Phone" helpKey="noc_phone" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input value={form.noc_phone} onChange={(e) => setForm({ ...form, noc_phone: e.target.value })} className={`${inpCls} font-mono`} />
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-6">
              {/* PeeringDB OAuth2 (Mandatory Onboarding) Card */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-sky-600" />
                      <h2 className="text-sm font-bold text-slate-900">PeeringDB OAuth2 (Mandatory Onboarding)</h2>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Members sign in and verify ASN ownership directly through PeeringDB OAuth2. Register an OAuth application on PeeringDB using the exact Redirect URI below.
                    </p>
                  </div>
                  <a
                    href="/docs/peeringdb-setup"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 shrink-0 shadow-sm"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>PeeringDB Setup Guide</span>
                  </a>
                </div>

                {/* Copyable Redirect URI */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">OAuth2 Redirect URI (Add this in PeeringDB)</label>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <input
                      readOnly
                      value={peeringDbRedirectUri}
                      data-no-translate="1"
                      className="flex-1 h-10 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 select-all"
                    />
                    <button
                      type="button"
                      onClick={copyRedirectUri}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      {copiedRedirect ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedRedirect ? "Copied" : "Copy Redirect URI"}</span>
                    </button>
                  </div>
                </div>

                {/* Client ID & Client Secret */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel
                      label="PeeringDB Client ID"
                      helpKey="peeringdb_client_id"
                      activeHelp={activeHelp}
                      setActiveHelp={setActiveHelp}
                      required={!deferPeeringDb}
                    />
                    <input
                      required={!deferPeeringDb}
                      value={form.peeringdb_client_id}
                      onChange={(e) => setForm({ ...form, peeringdb_client_id: e.target.value })}
                      placeholder="PeeringDB OAuth2 Client ID"
                      className={`${inpCls} font-mono`}
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="PeeringDB Client Secret"
                      helpKey="peeringdb_client_secret"
                      activeHelp={activeHelp}
                      setActiveHelp={setActiveHelp}
                      required={!deferPeeringDb}
                    />
                    <PasswordInput
                      required={!deferPeeringDb}
                      value={form.peeringdb_client_secret}
                      onChange={(e) => setForm({ ...form, peeringdb_client_secret: e.target.value })}
                      placeholder="PeeringDB OAuth2 Client Secret"
                      autoComplete="new-password"
                      className={`${inpCls} font-mono`}
                    />
                  </div>
                </div>

                {/* Optional Lab / Offline Defer Checkbox */}
                <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deferPeeringDb}
                    onChange={(e) => setDeferPeeringDb(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-sky-600 shrink-0"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-800">Configure PeeringDB later (lab/offline mode)</div>
                    <div className="text-[11px] text-slate-500">
                      Skip entering PeeringDB Client ID &amp; Secret now for sandbox or offline testing. You can configure them anytime in Site Settings.
                    </div>
                  </div>
                </label>
              </div>

              {/* Optional Exchange Legal Entity Card (Interconnection Agreement PDF) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-5 space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-slate-700" />
                    <h2 className="text-sm font-bold text-slate-900">Exchange Legal Entity (Optional — Interconnection Agreement PDF)</h2>
                  </div>
                  <p className="text-xs text-slate-600">
                    Pre-fill your legal operator entity details so member Interconnection Agreement PDFs are ready from day 1.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <FieldLabel label="Exchange Legal Entity Name" helpKey="ixp_legal_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_legal_name}
                      onChange={(e) => setForm({ ...form, ixp_legal_name: e.target.value })}
                      placeholder="Example IXP Operator Ltd."
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Corporate Tax / Registration ID" helpKey="ixp_tax_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_tax_id}
                      onChange={(e) => setForm({ ...form, ixp_tax_id: e.target.value })}
                      placeholder="VAT / Tax Registration No."
                      className={`${inpCls} font-mono`}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel label="Registered Corporate Address" helpKey="ixp_registered_address" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_registered_address}
                      onChange={(e) => setForm({ ...form, ixp_registered_address: e.target.value })}
                      placeholder="Full registered office street, postal code, city, country"
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Authorized Signatory Name" helpKey="ixp_signatory_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_signatory_name}
                      onChange={(e) => setForm({ ...form, ixp_signatory_name: e.target.value })}
                      placeholder="Full Name"
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Signatory Title" helpKey="ixp_signatory_title" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_signatory_title}
                      onChange={(e) => setForm({ ...form, ixp_signatory_title: e.target.value })}
                      placeholder="Exchange Director"
                      className={inpCls}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel label="Governing Jurisdiction" helpKey="ixp_jurisdiction" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      value={form.ixp_jurisdiction}
                      onChange={(e) => setForm({ ...form, ixp_jurisdiction: e.target.value })}
                      placeholder="European Union / Local Jurisdiction"
                      className={inpCls}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between pt-5 border-t border-slate-200">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => { setActiveHelp(null); setStep((s) => s - 1); }}
                className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {t("btn.back")}
              </button>
            ) : (
              <div />
            )}

            {step < 5 ? (
              <button
                type="button"
                onClick={goNext}
                className="rounded-lg bg-slate-900 px-6 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Continue →
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={finish}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-6 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" /> {busy ? "Completing Setup..." : "Complete Installation"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
