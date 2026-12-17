import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  HelpCircle,
  Image,
  KeyRound,
  Moon,
  Network,
  Palette,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken, setAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import OpenIXMark from "../components/OpenIXMark";
import LanguagePicker from "../components/LanguagePicker";
import PasswordInput from "../components/PasswordInput";
import { COUNTRIES, getCitiesForCountry } from "../lib/geoData";

const SETUP_THEMES = [
  { id: "mega-menu", name: "Mega-Menu", accent: "#047857", desc: "Grouped dropdowns · Navy & Emerald" },
  { id: "sidebar-classic", name: "Corporate Sidebar", accent: "#0284c7", desc: "Fixed left rail · Slate & Sky" },
  { id: "header-topbar", name: "Top Header", accent: "#059669", desc: "Full-width top menu · Carbon & Emerald" },
  { id: "compact-rail", name: "Compact Rail", accent: "#d97706", desc: "Icon rail · Graphite & Amber" },
];

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ADMIN_PATH_RE = /^\/[a-zA-Z0-9][a-zA-Z0-9/_-]{1,62}$/;
const RESERVED_ADMIN_PATHS = new Set([
  "/",
  "/login",
  "/setup",
  "/admin",
  "/register",
  "/2fa",
  "/forgot-password",
  "/portal",
  "/api",
  "/docs",
  "/legal",
  "/embed",
  "/p",
  "/u",
  "/lg",
  "/statistics",
  "/health-check",
  "/peering-matrix",
  "/looking-glass",
  "/members",
  "/graphs",
  "/route-servers",
  "/ixf-export",
  "/tickets",
  "/contracts",
  "/store",
  "/api-docs",
  "/profile",
  "/policies",
  "/switches",
  "/patch-panels",
  "/settings",
  "/admin-guide",
]);

function isValidIpv4(ip) {
  const parts = String(ip || "").trim().split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidIpv4Cidr(val) {
  const parts = String(val || "").trim().split("/");
  if (parts.length !== 2) return false;
  const prefix = Number(parts[1]);
  return isValidIpv4(parts[0]) && /^\d+$/.test(parts[1]) && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32;
}

function isValidIpv6(ip) {
  const s = String(ip || "").trim();
  if (!s || !s.includes(":") || s.includes(":::") || /[^0-9a-fA-F:.]/.test(s)) return false;
  const doubleColons = s.split("::");
  if (doubleColons.length > 2) return false;
  const groups = s.split(":").filter((g) => g.length > 0);
  if (doubleColons.length === 1 && groups.length !== 8) return false;
  if (doubleColons.length === 2 && groups.length > 7) return false;
  return groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g));
}

function isValidIpv6Cidr(val) {
  const parts = String(val || "").trim().split("/");
  if (parts.length !== 2) return false;
  const prefix = Number(parts[1]);
  return isValidIpv6(parts[0]) && /^\d+$/.test(parts[1]) && Number.isInteger(prefix) && prefix >= 0 && prefix <= 128;
}

function isValidHttpUrl(val) {
  const s = String(val || "").trim();
  if (!/^https?:\/\//i.test(s)) return false;
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function normalizeAdminPath(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "/admin-login";
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
}

function validateAdminLoginPath(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { ok: true, normalized: "/admin-login" };
  if (trimmed.includes("//") || /\s/.test(trimmed)) {
    return {
      ok: false,
      message: "Admin login URL path cannot contain spaces or consecutive slashes (//).",
    };
  }
  const normalized = normalizeAdminPath(trimmed);
  const lower = normalized.toLowerCase();
  if (!ADMIN_PATH_RE.test(normalized)) {
    return {
      ok: false,
      message: "Use a valid URL path starting with / (letters, numbers, -, _, / only, e.g. /admin-login).",
    };
  }
  if (RESERVED_ADMIN_PATHS.has(lower) || lower.startsWith("/admin/") || lower.startsWith("/api/")) {
    return {
      ok: false,
      message: `"${normalized}" is a reserved application route. Choose a distinct path like /admin-login or /noc-login.`,
    };
  }
  return { ok: true, normalized };
}

function applyFaviconToHead(url) {
  if (!url || typeof document === "undefined") return;
  let link = document.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "icon");
    document.head.appendChild(link);
  }
  const cleanUrl = String(url).split("?")[0].toLowerCase();
  if (cleanUrl.endsWith(".svg")) {
    link.setAttribute("type", "image/svg+xml");
  } else {
    link.removeAttribute("type");
  }
  link.setAttribute("href", url);
}

const FIELD_HELP = {
  admin_name: "Full name of the primary exchange administrator displayed in audit logs and NOC ticket replies.",
  admin_email: "Login email address for the primary Super Administrator account. Used for system security alerts.",
  admin_password: "Minimum 6 non-whitespace characters. Use a strong unique password; you can enable Google Authenticator 2FA after setup.",
  admin_password_confirm: "Re-enter the administrator password to confirm there are no typos.",
  admin_login_path: "Custom private URL path for administrator sign-in (default: /admin-login). Keeps admin login separate from the member login page.",
  ixp_name: "Official full legal or commercial name of your Internet Exchange Point displayed on the public homepage, policies, and emails.",
  ixp_shortname: "Short brand code of your exchange shown in the top bar, BGP config templates, and Euro-IX IX-F export.",
  ixp_asn: "Autonomous System Number allocated to your IXP Route Servers and management network (numeric 1..4294967295, without AS prefix).",
  ixf_id: "Optional Euro-IX IXPDB numeric identifier. Allows 1-click Euro-IX profile and member synchronization.",
  peeringdb_ix_id: "Optional PeeringDB Exchange ID used to link PeeringDB records and IX-F export metadata.",
  country: "Primary country where your exchange operates. Selecting a country loads its list of major cities and datacenter hubs.",
  city: "Primary city or metropolitan area of your Point of Presence (PoP). Choose 'Other / Custom City...' if not listed.",
  vlan_id: "IEEE 802.1Q VLAN tag (1–4094) used by the public peering switching fabric (default: 100).",
  peering_lan_v4: "Public IPv4 subnet in CIDR notation allocated to the shared peering LAN (e.g. 192.0.2.0/24).",
  peering_lan_v6: "Public IPv6 subnet in CIDR notation allocated to the shared peering LAN (e.g. 2001:db8:1::/64).",
  theme_layout: "Select the structural layout and accent palette for the member portal and public homepage. Can be changed anytime in Settings.",
  color_mode: "Choose whether new visitors see Light Mode or Dark Mode by default. Every user can still toggle locally.",
  auth_theme: "Controls whether Sign In, Registration, 2FA, and Password Reset screens follow the active site theme or use an independent theme.",
  mail_template_theme: "Controls the color theme of outgoing branded HTML emails (welcome, peering requests, password resets, and NOC alerts).",
  brand_logos: "Optional Light Logo, Dark Logo, and Browser Favicon (up to 2 MB each). Previewed immediately and uploaded right after setup completes.",
  require_2fa: "When enabled, all administrators, NOC staff, and members are required to enroll Google Authenticator TOTP 2FA.",
  rs1_ipv4: "Primary Route Server IPv4 address on the peering LAN used in BIRD 2, MikroTik, and FRR BGP templates.",
  rs1_ipv6: "Primary Route Server IPv6 address on the peering LAN for IPv6 multilateral peering sessions.",
  rs2_ipv4: "Optional redundant secondary Route Server IPv4 address for high-availability peering.",
  rs2_ipv6: "Optional redundant secondary Route Server IPv6 address.",
  birdseye_url: "Optional Birdseye (BIRD 2) HTTP JSON API URL. If left empty, Looking Glass queries live RIPE NCC RIS collectors automatically.",
  website: "Official website URL of your exchange shown on policies, emails, and IX-F JSON export.",
  noc_email: "24/7 Network Operations Center email address displayed in policies, Peering Request fallbacks, and IX-F metadata.",
  abuse_email: "Optional Abuse & Security desk email address published in exchange governance policies and IX-F contacts.",
  noc_phone: "Emergency 24/7 NOC telephone number displayed on the corporate homepage and governance policies.",
  peeringdb_client_id: "OAuth2 Client ID generated in your PeeringDB account OAuth Applications panel. Required for verified ASN member onboarding.",
  peeringdb_client_secret: "OAuth2 Client Secret paired with your PeeringDB Client ID. Stored securely in exchange settings.",
  ixp_legal_name: "Official registered legal entity name of the exchange operator used in Interconnection Agreement PDFs.",
  ixp_tax_id: "Corporate Tax ID, VAT, EIN, or Chamber of Commerce registration number shown on legal agreements.",
  ixp_registered_address: "Registered corporate headquarters address printed on Interconnection Agreement contracts.",
  ixp_signatory_name: "Full name of the authorized exchange officer signing member Interconnection Agreements.",
  ixp_signatory_title: "Official title of the exchange signatory (e.g. Exchange Director, Managing Director). Leave blank to keep default.",
  ixp_jurisdiction: "Governing law and legal jurisdiction clause printed in the Interconnection Agreement PDF. Leave blank to keep default.",
};

function FieldLabel({ label, htmlFor, helpKey, activeHelp, setActiveHelp, required = false }) {
  const isOpen = Boolean(helpKey) && activeHelp === helpKey;
  const hasLabel = Boolean(label);
  return (
    <div
      data-help-popover="1"
      className={`relative flex items-center ${hasLabel ? "justify-between gap-2 mb-1.5" : "justify-end"}`}
    >
      {hasLabel && (
        <label htmlFor={htmlFor} className="text-xs font-semibold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {helpKey && FIELD_HELP[helpKey] && (
        <button
          type="button"
          onClick={() => setActiveHelp(isOpen ? null : helpKey)}
          aria-label="Field explanation"
          aria-expanded={isOpen}
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] transition-colors shrink-0 ${
            isOpen
              ? "border-sky-500 bg-sky-50 text-sky-700"
              : "border-slate-200 bg-slate-50 text-slate-500 hover:border-sky-400 hover:text-sky-600"
          }`}
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      )}
      {isOpen && (
        <div
          role="dialog"
          className="absolute right-0 top-full mt-1.5 z-40 w-[min(18rem,calc(100vw-3rem))] sm:w-80 rounded-xl border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800 p-3.5 text-xs text-slate-700 dark:text-slate-100 shadow-2xl leading-relaxed"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="flex-1">{FIELD_HELP[helpKey]}</p>
            <button
              type="button"
              onClick={() => setActiveHelp(null)}
              aria-label="Close help"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-100 shrink-0"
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
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [locked, setLocked] = useState(false);
  const [activeHelp, setActiveHelp] = useState(null);
  const [deferPeeringDb, setDeferPeeringDb] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [useCustomCity, setUseCustomCity] = useState(false);
  const copyTimerRef = useRef(null);

  const initialDark = (() => {
    try {
      return localStorage.getItem("openix_color_mode") === "dark";
    } catch {
      return false;
    }
  })();
  const [dark, setDark] = useState(initialDark);

  // Queued brand assets uploaded immediately after /setup/complete
  const [brandFiles, setBrandFiles] = useState({ light: null, dark: null, favicon: null });
  const [brandPreviews, setBrandPreviews] = useState({ light: "", dark: "", favicon: "" });
  const brandPreviewsRef = useRef(brandPreviews);
  brandPreviewsRef.current = brandPreviews;

  // STRICTLY EMPTY text fields — zero pre-filled third-party or org values
  const [form, setForm] = useState({
    admin_email: "",
    admin_name: "",
    admin_password: "",
    admin_password_confirm: "",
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
    abuse_email: "",
    noc_phone: "",
    theme_layout: "mega-menu",
    color_mode: initialDark ? "dark" : "light",
    auth_theme: "follow_site",
    mail_template_theme: "follow_site",
    require_2fa: false,
    admin_login_path: "",
    peeringdb_client_id: "",
    peeringdb_client_secret: "",
    ixp_legal_name: "",
    ixp_tax_id: "",
    ixp_registered_address: "",
    ixp_signatory_name: "",
    ixp_signatory_title: "",
    ixp_jurisdiction: "",
  });

  const applyColorMode = (mode) => {
    const isDark = mode === "dark";
    setDark(isDark);
    setForm((prev) => ({ ...prev, color_mode: isDark ? "dark" : "light" }));
    try {
      localStorage.setItem("openix_color_mode", isDark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // Dismiss open FieldLabel help popovers on outside click or Escape
  useEffect(() => {
    if (!activeHelp) return undefined;
    const onDocDown = (e) => {
      if (!e.target?.closest?.('[data-help-popover="1"]')) {
        setActiveHelp(null);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setActiveHelp(null);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [activeHelp]);

  // Clean up object URLs & copy timeout on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      Object.values(brandPreviewsRef.current).forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, []);

  // Defense-in-depth: permanently disable /setup once installation is completed (no wizard flash)
  useEffect(() => {
    let cancelled = false;
    apiGet("/setup/status")
      .then((s) => {
        if (cancelled) return;
        if (s?.setup_completed || s?.has_admin) {
          setLocked(true);
          nav(getAuthToken() ? "/admin/settings?welcome=1" : "/login", { replace: true });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nav]);

  const handleBrandFileSelect = (variant, file) => {
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      swal({
        icon: "warning",
        title: "File Too Large",
        text: "Logo and favicon files must be 2 MB or smaller.",
      });
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setBrandPreviews((prev) => {
      if (prev[variant]) URL.revokeObjectURL(prev[variant]);
      return { ...prev, [variant]: nextUrl };
    });
    setBrandFiles((prev) => ({ ...prev, [variant]: file }));
  };

  const clearBrandFile = (variant) => {
    setBrandPreviews((prev) => {
      if (prev[variant]) URL.revokeObjectURL(prev[variant]);
      return { ...prev, [variant]: "" };
    });
    setBrandFiles((prev) => ({ ...prev, [variant]: null }));
  };

  const validateStep1 = () => {
    if (!form.admin_name.trim()) {
      swal({ icon: "warning", title: "Admin Name Required", text: "Enter the administrator full name." });
      return false;
    }
    const email = form.admin_email.trim();
    if (!email || !EMAIL_RE.test(email)) {
      swal({ icon: "warning", title: "Valid Email Required", text: "Enter a valid administrator email address (e.g. admin@example-ixp.net)." });
      return false;
    }
    if (!form.admin_password || form.admin_password.trim().length < 6) {
      swal({ icon: "warning", title: "Password Too Short", text: "Password must be at least 6 non-whitespace characters." });
      return false;
    }
    if (form.admin_password !== form.admin_password_confirm) {
      swal({ icon: "warning", title: "Passwords Do Not Match", text: "Confirm Password must match the Password field exactly." });
      return false;
    }
    const pathCheck = validateAdminLoginPath(form.admin_login_path);
    if (!pathCheck.ok) {
      swal({ icon: "warning", title: "Invalid Admin Login Path", text: pathCheck.message });
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    if (!form.ixp_name.trim() || !form.ixp_shortname.trim()) {
      swal({ icon: "warning", title: "Exchange Name Required", text: "Enter both Exchange Full Name and Shortname." });
      return false;
    }
    const rawAsn = String(form.ixp_asn || "").trim();
    const asnNum = Number(rawAsn);
    if (!/^\d+$/.test(rawAsn) || !Number.isInteger(asnNum) || asnNum < 1 || asnNum > 4294967295) {
      swal({ icon: "warning", title: "Valid ASN Required", text: "Enter a valid numeric ASN between 1 and 4294967295." });
      return false;
    }
    const rawVlan = String(form.vlan_id || "").trim();
    if (rawVlan !== "") {
      const vlanNum = Number(rawVlan);
      if (!/^\d+$/.test(rawVlan) || !Number.isInteger(vlanNum) || vlanNum < 1 || vlanNum > 4094) {
        swal({ icon: "warning", title: "Invalid VLAN ID", text: "VLAN Tag (802.1Q) must be an integer between 1 and 4094." });
        return false;
      }
    }
    const rawIxf = String(form.ixf_id || "").trim();
    if (rawIxf !== "") {
      const ixfNum = Number(rawIxf);
      if (!/^\d+$/.test(rawIxf) || !Number.isInteger(ixfNum) || ixfNum < 0) {
        swal({ icon: "warning", title: "Invalid Euro-IX IX-F ID", text: "Euro-IX IX-F ID must be a non-negative integer." });
        return false;
      }
    }
    const rawPdbIx = String(form.peeringdb_ix_id || "").trim();
    if (rawPdbIx !== "") {
      const pdbNum = Number(rawPdbIx);
      if (!/^\d+$/.test(rawPdbIx) || !Number.isInteger(pdbNum) || pdbNum < 0) {
        swal({ icon: "warning", title: "Invalid PeeringDB IX ID", text: "PeeringDB IX ID must be a non-negative integer." });
        return false;
      }
    }
    if (form.peering_lan_v4.trim() && !isValidIpv4Cidr(form.peering_lan_v4)) {
      swal({ icon: "warning", title: "Invalid Peering LAN IPv4 CIDR", text: "Enter a valid IPv4 CIDR block (e.g. 192.0.2.0/24)." });
      return false;
    }
    if (form.peering_lan_v6.trim() && !isValidIpv6Cidr(form.peering_lan_v6)) {
      swal({ icon: "warning", title: "Invalid Peering LAN IPv6 CIDR", text: "Enter a valid IPv6 CIDR block (e.g. 2001:db8:1::/64)." });
      return false;
    }
    return true;
  };

  const validateStep4 = () => {
    if (form.rs1_ipv4.trim() && !isValidIpv4(form.rs1_ipv4)) {
      swal({ icon: "warning", title: "Invalid Route Server 1 IPv4", text: "Enter a valid IPv4 address (e.g. 192.0.2.1)." });
      return false;
    }
    if (form.rs2_ipv4.trim() && !isValidIpv4(form.rs2_ipv4)) {
      swal({ icon: "warning", title: "Invalid Route Server 2 IPv4", text: "Enter a valid IPv4 address (e.g. 192.0.2.2)." });
      return false;
    }
    if (form.rs1_ipv6.trim() && !isValidIpv6(form.rs1_ipv6)) {
      swal({ icon: "warning", title: "Invalid Route Server 1 IPv6", text: "Enter a valid IPv6 address (e.g. 2001:db8:1::1)." });
      return false;
    }
    if (form.rs2_ipv6.trim() && !isValidIpv6(form.rs2_ipv6)) {
      swal({ icon: "warning", title: "Invalid Route Server 2 IPv6", text: "Enter a valid IPv6 address (e.g. 2001:db8:1::2)." });
      return false;
    }
    if (form.birdseye_url.trim() && !isValidHttpUrl(form.birdseye_url)) {
      swal({ icon: "warning", title: "Invalid Birdseye URL", text: "Birdseye API URL must start with http:// or https://." });
      return false;
    }
    if (form.website.trim() && !isValidHttpUrl(form.website)) {
      swal({ icon: "warning", title: "Invalid Website URL", text: "Exchange Website URL must start with http:// or https://." });
      return false;
    }
    if (form.noc_email.trim() && !EMAIL_RE.test(form.noc_email.trim())) {
      swal({ icon: "warning", title: "Invalid NOC Email", text: "Enter a valid NOC email address or leave it blank." });
      return false;
    }
    if (form.abuse_email.trim() && !EMAIL_RE.test(form.abuse_email.trim())) {
      swal({ icon: "warning", title: "Invalid Abuse Email", text: "Enter a valid Abuse email address or leave it blank." });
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

  const stepValidators = {
    1: validateStep1,
    2: validateStep2,
    4: validateStep4,
    5: validateStep5,
  };

  const handleTabClick = (targetStep) => {
    setActiveHelp(null);
    if (targetStep > step) {
      for (let k = 1; k < targetStep; k++) {
        if (stepValidators[k] && !stepValidators[k]()) {
          setStep(k);
          return;
        }
      }
    }
    setStep(targetStep);
  };

  const goNext = () => {
    setActiveHelp(null);
    if (stepValidators[step] && !stepValidators[step]()) return;
    setStep((s) => Math.min(5, s + 1));
  };

  const peeringDbRedirectUri = `${window.location.origin}/api/v1/auth/peeringdb/callback`;

  const uploadQueuedBrandAssets = async (token) => {
    if (!token) return [];
    const failed = [];
    for (const variant of ["light", "dark", "favicon"]) {
      const file = brandFiles[variant];
      if (!file) continue;
      const fd = new FormData();
      fd.append("file", file);
      try {
        const res = await fetch(`/api/v1/settings/logo?variant=${variant}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: fd,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
        if (variant === "favicon" && data.url) {
          applyFaviconToHead(data.url);
        }
      } catch (err) {
        failed.push(`${variant}: ${err.message || "upload failed"}`);
      }
    }
    return failed;
  };

  const finish = async () => {
    if (busy) return;
    setActiveHelp(null);
    for (const k of [1, 2, 4, 5]) {
      if (stepValidators[k] && !stepValidators[k]()) {
        setStep(k);
        return;
      }
    }
    setBusy(true);
    try {
      const pathCheck = validateAdminLoginPath(form.admin_login_path);
      const signatoryTitle = form.ixp_signatory_title.trim();
      const jurisdiction = form.ixp_jurisdiction.trim();

      const payload = {
        admin_email: form.admin_email.trim(),
        admin_name: form.admin_name.trim(),
        admin_password: form.admin_password,
        ixp_name: form.ixp_name.trim(),
        ixp_shortname: form.ixp_shortname.trim(),
        ixf_id: String(form.ixf_id || "").trim() ? Number(form.ixf_id) : 0,
        peeringdb_ix_id: String(form.peeringdb_ix_id || "").trim() ? Number(form.peeringdb_ix_id) : 0,
        ixp_asn: Number(form.ixp_asn),
        country: form.country.trim(),
        city: form.city.trim(),
        peering_lan_v4: form.peering_lan_v4.trim(),
        peering_lan_v6: form.peering_lan_v6.trim(),
        vlan_id: String(form.vlan_id || "").trim() ? Number(form.vlan_id) : 100,
        rs1_ipv4: form.rs1_ipv4.trim(),
        rs1_ipv6: form.rs1_ipv6.trim(),
        rs2_ipv4: form.rs2_ipv4.trim(),
        rs2_ipv6: form.rs2_ipv6.trim(),
        birdseye_url: form.birdseye_url.trim(),
        website: form.website.trim(),
        noc_email: form.noc_email.trim(),
        abuse_email: form.abuse_email.trim(),
        noc_phone: form.noc_phone.trim(),
        theme_layout: form.theme_layout,
        color_mode: form.color_mode,
        auth_theme: form.auth_theme,
        mail_template_theme: form.mail_template_theme,
        require_2fa: Boolean(form.require_2fa),
        admin_login_path: pathCheck.normalized,
        peeringdb_client_id: deferPeeringDb ? "" : form.peeringdb_client_id.trim(),
        peeringdb_client_secret: deferPeeringDb ? "" : form.peeringdb_client_secret.trim(),
        peeringdb_oauth_enabled: !deferPeeringDb,
        peeringdb_only_register: !deferPeeringDb,
        peeringdb_redirect_uri: !deferPeeringDb ? peeringDbRedirectUri : "",
        ixp_legal_name: form.ixp_legal_name.trim(),
        ixp_tax_id: form.ixp_tax_id.trim(),
        ixp_registered_address: form.ixp_registered_address.trim(),
        ixp_signatory_name: form.ixp_signatory_name.trim(),
        ...(signatoryTitle ? { ixp_signatory_title: signatoryTitle } : {}),
        ...(jurisdiction ? { ixp_jurisdiction: jurisdiction } : {}),
      };

      const res = await apiSend("/setup/complete", "POST", payload);
      if (res.token) setAuthToken(res.token);
      try {
        localStorage.setItem("openix_color_mode", form.color_mode);
      } catch {
        /* ignore */
      }

      const uploadFailures = await uploadQueuedBrandAssets(res.token || getAuthToken());
      if (uploadFailures.length > 0) {
        toast({
          icon: "warning",
          title: "Brand Upload Notice",
          text: `Setup completed, but some logo uploads failed (${uploadFailures.join("; ")}). You can re-upload them in Site Settings.`,
        });
      } else {
        toast({
          icon: "success",
          title: "Installation Complete",
          text: "Opening Site Settings for SMTP, Logo & PeeringDB configuration.",
        });
      }

      if (onComplete) await onComplete();
      nav("/admin/settings?welcome=1", { replace: true });
    } catch (ex) {
      await swal({ icon: "error", title: "Setup Error", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  if (checkingStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
        Checking installation status...
      </div>
    );
  }
  if (locked) return null;

  const liveShort = form.ixp_shortname.trim();
  const liveFull = form.ixp_name.trim();
  const cities = getCitiesForCountry(form.country);
  const headerLogoPreview = brandPreviews.dark || brandPreviews.light;
  const inpCls = "w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none";

  const copyRedirectUri = async () => {
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(peeringDbRedirectUri);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const ta = document.createElement("textarea");
      ta.value = peeringDbRedirectUri;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      document.body.removeChild(ta);
    }
    if (copied) {
      setCopiedRedirect(true);
      toast({ icon: "success", title: "Redirect URI Copied", text: peeringDbRedirectUri });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedRedirect(false), 1800);
    } else {
      toast({ icon: "warning", title: "Copy Manually", text: peeringDbRedirectUri });
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (step < 5) goNext();
    else finish();
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center">
      {/* Top Floating Bar — Outside card so LanguagePicker dropdown NEVER clips or shifts! */}
      <div className="w-full max-w-4xl mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 min-w-0">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
          <span className="font-semibold text-slate-700">Initial Installation Wizard</span>
          <span>·</span>
          <span>Click any</span>
          <HelpCircle className="h-3.5 w-3.5 text-sky-600 inline shrink-0" />
          <span>icon for field help</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <LanguagePicker />
          <button
            type="button"
            onClick={() => applyColorMode(dark ? "light" : "dark")}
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
            {headerLogoPreview ? (
              <img
                src={headerLogoPreview}
                alt="Exchange Logo Preview"
                className="h-10 max-w-[140px] object-contain shrink-0"
              />
            ) : (
              <OpenIXMark className="h-10 w-10 text-sky-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className="text-lg font-bold tracking-tight truncate"
                  data-no-translate={liveShort ? "1" : undefined}
                >
                  {liveShort || "OpenIX Setup"}
                </h1>
                {liveShort && (
                  <span className="rounded bg-sky-500/20 border border-sky-400/30 px-2 py-0.5 text-[10px] font-mono text-sky-300">
                    Live Preview
                  </span>
                )}
              </div>
              <p
                className="text-xs text-slate-400 truncate mt-0.5"
                data-no-translate={liveFull ? "1" : undefined}
              >
                {liveFull || "Administrator, exchange network, layout theme & security configuration"}
              </p>
            </div>
          </div>
          <span className="rounded-lg bg-slate-800 border border-slate-700 px-3 py-1.5 font-mono text-xs text-slate-200 shrink-0">
            {`Step ${step} / 5`}
          </span>
        </div>

        {/* 5-Step Tab Strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 border-b border-slate-200 bg-slate-50 text-xs">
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
                aria-current={step === s.n ? "step" : undefined}
                onClick={() => handleTabClick(s.n)}
                className={`flex items-center justify-center gap-2 px-2.5 py-3.5 font-semibold border-b-2 transition-colors ${
                  s.n === 5 ? "col-span-2 md:col-span-1" : ""
                } ${
                  step === s.n
                    ? "border-sky-600 bg-white text-sky-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Form Body & Footer */}
        <form onSubmit={handleFormSubmit} noValidate className="p-6 sm:p-8 space-y-5">
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <FieldLabel label="Administrator Full Name" htmlFor="setup-admin-name" helpKey="admin_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  id="setup-admin-name"
                  value={form.admin_name}
                  onChange={(e) => setForm({ ...form, admin_name: e.target.value })}
                  autoComplete="name"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Administrator Email" htmlFor="setup-admin-email" helpKey="admin_email" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  id="setup-admin-email"
                  type="email"
                  value={form.admin_email}
                  onChange={(e) => setForm({ ...form, admin_email: e.target.value })}
                  autoComplete="email"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Password" htmlFor="setup-admin-password" helpKey="admin_password" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <PasswordInput
                  id="setup-admin-password"
                  value={form.admin_password}
                  onChange={(e) => setForm({ ...form, admin_password: e.target.value })}
                  autoComplete="new-password"
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Confirm Password" htmlFor="setup-admin-password-confirm" helpKey="admin_password_confirm" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <PasswordInput
                  id="setup-admin-password-confirm"
                  value={form.admin_password_confirm}
                  onChange={(e) => setForm({ ...form, admin_password_confirm: e.target.value })}
                  autoComplete="new-password"
                  className={inpCls}
                />
              </div>
              <div className="md:col-span-2">
                <FieldLabel label="Custom Admin Login URL Path" htmlFor="setup-admin-login-path" helpKey="admin_login_path" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-admin-login-path"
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
                <FieldLabel label="Exchange Full Name" htmlFor="setup-ixp-name" helpKey="ixp_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  id="setup-ixp-name"
                  value={form.ixp_name}
                  onChange={(e) => setForm({ ...form, ixp_name: e.target.value })}
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Shortname" htmlFor="setup-ixp-shortname" helpKey="ixp_shortname" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  id="setup-ixp-shortname"
                  value={form.ixp_shortname}
                  onChange={(e) => setForm({ ...form, ixp_shortname: e.target.value })}
                  className={inpCls}
                />
              </div>
              <div>
                <FieldLabel label="Exchange ASN" htmlFor="setup-ixp-asn" helpKey="ixp_asn" activeHelp={activeHelp} setActiveHelp={setActiveHelp} required />
                <input
                  id="setup-ixp-asn"
                  type="number"
                  min={1}
                  max={4294967295}
                  value={form.ixp_asn}
                  onChange={(e) => setForm({ ...form, ixp_asn: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="VLAN Tag (802.1Q)" htmlFor="setup-vlan-id" helpKey="vlan_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-vlan-id"
                  type="number"
                  min={1}
                  max={4094}
                  value={form.vlan_id}
                  onChange={(e) => setForm({ ...form, vlan_id: e.target.value })}
                  placeholder="100"
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Euro-IX IX-F ID (optional)" htmlFor="setup-ixf-id" helpKey="ixf_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-ixf-id"
                  type="number"
                  min={0}
                  value={form.ixf_id}
                  onChange={(e) => setForm({ ...form, ixf_id: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="PeeringDB IX ID (optional)" htmlFor="setup-pdb-ix-id" helpKey="peeringdb_ix_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-pdb-ix-id"
                  type="number"
                  min={0}
                  value={form.peeringdb_ix_id}
                  onChange={(e) => setForm({ ...form, peeringdb_ix_id: e.target.value })}
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Country" htmlFor="setup-country" helpKey="country" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <select
                  id="setup-country"
                  value={form.country}
                  onChange={(e) => {
                    setUseCustomCity(false);
                    setForm({ ...form, country: e.target.value, city: "" });
                  }}
                  className={inpCls}
                >
                  <option value="">Select Country...</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code} data-no-translate="1">
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel label="City" htmlFor="setup-city" helpKey="city" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <select
                  id="setup-city"
                  value={useCustomCity ? "__other__" : form.city}
                  onChange={(e) => {
                    if (e.target.value === "__other__") {
                      setUseCustomCity(true);
                      setForm({ ...form, city: "" });
                    } else {
                      setUseCustomCity(false);
                      setForm({ ...form, city: e.target.value });
                    }
                  }}
                  disabled={!form.country}
                  className={`${inpCls} disabled:opacity-50`}
                >
                  <option value="">{form.country ? "Select City..." : "Select Country first..."}</option>
                  {cities.map((ct) => (
                    <option key={ct} value={ct} data-no-translate="1">
                      {ct}
                    </option>
                  ))}
                  {form.country && <option value="__other__">Other / Custom City...</option>}
                </select>
                {useCustomCity && form.country && (
                  <input
                    id="setup-custom-city"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Enter custom city or PoP name"
                    className={`${inpCls} mt-2`}
                  />
                )}
              </div>
              <div>
                <FieldLabel label="Peering LAN IPv4 (CIDR)" htmlFor="setup-lan-v4" helpKey="peering_lan_v4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-lan-v4"
                  value={form.peering_lan_v4}
                  onChange={(e) => setForm({ ...form, peering_lan_v4: e.target.value })}
                  placeholder="192.0.2.0/24"
                  className={`${inpCls} font-mono`}
                />
              </div>
              <div>
                <FieldLabel label="Peering LAN IPv6 (CIDR)" htmlFor="setup-lan-v6" helpKey="peering_lan_v6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input
                  id="setup-lan-v6"
                  value={form.peering_lan_v6}
                  onChange={(e) => setForm({ ...form, peering_lan_v6: e.target.value })}
                  placeholder="2001:db8:1::/64"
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
                  <FieldLabel label="Default Color Mode" htmlFor="setup-color-mode" helpKey="color_mode" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select
                    id="setup-color-mode"
                    value={form.color_mode}
                    onChange={(e) => applyColorMode(e.target.value)}
                    className={inpCls}
                  >
                    <option value="light">Light Mode</option>
                    <option value="dark">Dark Mode</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Auth Screens Theme" htmlFor="setup-auth-theme" helpKey="auth_theme" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select id="setup-auth-theme" value={form.auth_theme} onChange={(e) => setForm({ ...form, auth_theme: e.target.value })} className={inpCls}>
                    <option value="follow_site">Follow Site Theme</option>
                    <option value="mega-menu">Mega-Menu (Emerald)</option>
                    <option value="sidebar-classic">Corporate (Sky)</option>
                    <option value="header-topbar">Top Header (Emerald)</option>
                    <option value="compact-rail">Compact Rail (Amber)</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Email Templates Theme" htmlFor="setup-mail-theme" helpKey="mail_template_theme" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                  <select id="setup-mail-theme" value={form.mail_template_theme} onChange={(e) => setForm({ ...form, mail_template_theme: e.target.value })} className={inpCls}>
                    <option value="follow_site">Follow Site Theme</option>
                    <option value="mega-menu">Mega-Menu (Emerald)</option>
                    <option value="sidebar-classic">Corporate (Sky)</option>
                    <option value="header-topbar">Top Header (Emerald)</option>
                    <option value="compact-rail">Compact Rail (Amber)</option>
                  </select>
                </div>
              </div>

              {/* Brand Logos & Favicon Upload Section */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Image className="h-4 w-4 text-emerald-700 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-slate-900">Brand Logos &amp; Favicon (Optional · Max 2 MB)</div>
                      <div className="text-[11px] text-slate-500">Preview instantly in the wizard header; uploaded automatically upon setup completion.</div>
                    </div>
                  </div>
                  <FieldLabel label="" helpKey="brand_logos" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    { id: "light", title: "Light Surface Logo", accept: "image/png,image/jpeg,image/webp,image/svg+xml" },
                    { id: "dark", title: "Dark Surface Logo", accept: "image/png,image/jpeg,image/webp,image/svg+xml" },
                    { id: "favicon", title: "Browser Favicon", accept: ".ico,.png,.svg,.webp,image/x-icon,image/png,image/svg+xml,image/webp" },
                  ].map((item) => {
                    const isFav = item.id === "favicon";
                    const previewUrl = brandPreviews[item.id];
                    return (
                      <div key={item.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                        <div className="text-xs font-semibold text-slate-800">{item.title}</div>
                        <div
                          style={
                            item.id === "light"
                              ? { backgroundColor: "#ffffff", borderColor: "#cbd5e1" }
                              : item.id === "dark"
                              ? { backgroundColor: "#020617", borderColor: "#334155" }
                              : undefined
                          }
                          className={`h-14 rounded-md border flex items-center justify-center p-2 ${
                            item.id === "dark"
                              ? "bg-slate-950 border-slate-700 logo-preview-dark"
                              : item.id === "light"
                              ? "bg-white border-slate-200 logo-preview-light"
                              : "border-dashed border-slate-300 bg-slate-50"
                          }`}
                        >
                          {previewUrl ? (
                            <img
                              src={previewUrl}
                              alt={`${item.title} preview`}
                              className={isFav ? "h-8 w-8 object-contain" : "max-h-10 object-contain"}
                            />
                          ) : (
                            <span
                              style={
                                item.id === "light"
                                  ? { color: "#64748b" }
                                  : item.id === "dark"
                                  ? { color: "#94a3b8" }
                                  : undefined
                              }
                              className="text-[11px] text-slate-400"
                            >
                              No file selected
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="cursor-pointer inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800">
                            <Upload className="h-3.5 w-3.5 shrink-0" />
                            <span>{previewUrl ? "Replace" : "Choose File"}</span>
                            <input
                              type="file"
                              accept={item.accept}
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                handleBrandFileSelect(item.id, file);
                              }}
                            />
                          </label>
                          {previewUrl && (
                            <button
                              type="button"
                              onClick={() => clearBrandFile(item.id)}
                              aria-label={`Remove ${item.title}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-600 shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-4">
                <label className="flex items-center gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={form.require_2fa}
                    onChange={(e) => setForm({ ...form, require_2fa: e.target.checked })}
                    className="h-4 w-4 accent-sky-600 shrink-0"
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
                <FieldLabel label="Route Server 1 IPv4" htmlFor="setup-rs1-v4" helpKey="rs1_ipv4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-rs1-v4" value={form.rs1_ipv4} onChange={(e) => setForm({ ...form, rs1_ipv4: e.target.value })} placeholder="192.0.2.1" className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 1 IPv6" htmlFor="setup-rs1-v6" helpKey="rs1_ipv6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-rs1-v6" value={form.rs1_ipv6} onChange={(e) => setForm({ ...form, rs1_ipv6: e.target.value })} placeholder="2001:db8:1::1" className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 2 IPv4 (optional)" htmlFor="setup-rs2-v4" helpKey="rs2_ipv4" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-rs2-v4" value={form.rs2_ipv4} onChange={(e) => setForm({ ...form, rs2_ipv4: e.target.value })} placeholder="192.0.2.2" className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Route Server 2 IPv6 (optional)" htmlFor="setup-rs2-v6" helpKey="rs2_ipv6" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-rs2-v6" value={form.rs2_ipv6} onChange={(e) => setForm({ ...form, rs2_ipv6: e.target.value })} placeholder="2001:db8:1::2" className={`${inpCls} font-mono`} />
              </div>
              <div className="md:col-span-2">
                <FieldLabel label="Birdseye BIRD 2 API URL (optional)" htmlFor="setup-birdseye" helpKey="birdseye_url" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-birdseye" value={form.birdseye_url} onChange={(e) => setForm({ ...form, birdseye_url: e.target.value })} placeholder="https://lg.example-ixp.net/api" className={`${inpCls} font-mono`} />
              </div>
              <div>
                <FieldLabel label="Exchange Website URL" htmlFor="setup-website" helpKey="website" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://example-ixp.net" className={inpCls} />
              </div>
              <div>
                <FieldLabel label="NOC Email" htmlFor="setup-noc-email" helpKey="noc_email" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-noc-email" type="email" value={form.noc_email} onChange={(e) => setForm({ ...form, noc_email: e.target.value })} placeholder="noc@example-ixp.net" className={inpCls} />
              </div>
              <div>
                <FieldLabel label="Abuse Email (optional)" htmlFor="setup-abuse-email" helpKey="abuse_email" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-abuse-email" type="email" value={form.abuse_email} onChange={(e) => setForm({ ...form, abuse_email: e.target.value })} placeholder="abuse@example-ixp.net" className={inpCls} />
              </div>
              <div>
                <FieldLabel label="NOC Emergency Phone" htmlFor="setup-noc-phone" helpKey="noc_phone" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                <input id="setup-noc-phone" value={form.noc_phone} onChange={(e) => setForm({ ...form, noc_phone: e.target.value })} placeholder="+1 555 0100" className={`${inpCls} font-mono`} />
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
                    href="/docs/peeringdb-setup?from=setup"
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
                  <label htmlFor="setup-pdb-redirect" className="block text-xs font-semibold text-slate-700">
                    OAuth2 Redirect URI (Add this in PeeringDB)
                  </label>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <input
                      id="setup-pdb-redirect"
                      readOnly
                      value={peeringDbRedirectUri}
                      data-no-translate="1"
                      className="min-w-0 w-full sm:w-auto flex-1 h-10 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 select-all"
                    />
                    <button
                      type="button"
                      onClick={copyRedirectUri}
                      className="inline-flex w-full sm:w-auto h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      {copiedRedirect ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedRedirect ? "Copied" : "Copy Redirect URI"}</span>
                    </button>
                  </div>
                </div>

                {/* Client ID & Client Secret */}
                <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 transition-opacity ${deferPeeringDb ? "opacity-55" : ""}`}>
                  <div>
                    <FieldLabel
                      label="PeeringDB Client ID"
                      htmlFor="setup-pdb-client-id"
                      helpKey="peeringdb_client_id"
                      activeHelp={activeHelp}
                      setActiveHelp={setActiveHelp}
                      required={!deferPeeringDb}
                    />
                    <input
                      id="setup-pdb-client-id"
                      required={!deferPeeringDb}
                      disabled={deferPeeringDb}
                      value={form.peeringdb_client_id}
                      onChange={(e) => setForm({ ...form, peeringdb_client_id: e.target.value })}
                      placeholder="PeeringDB OAuth2 Client ID"
                      className={`${inpCls} font-mono disabled:opacity-60 disabled:cursor-not-allowed`}
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="PeeringDB Client Secret"
                      htmlFor="setup-pdb-client-secret"
                      helpKey="peeringdb_client_secret"
                      activeHelp={activeHelp}
                      setActiveHelp={setActiveHelp}
                      required={!deferPeeringDb}
                    />
                    <PasswordInput
                      id="setup-pdb-client-secret"
                      required={!deferPeeringDb}
                      disabled={deferPeeringDb}
                      value={form.peeringdb_client_secret}
                      onChange={(e) => setForm({ ...form, peeringdb_client_secret: e.target.value })}
                      placeholder="PeeringDB OAuth2 Client Secret"
                      autoComplete="new-password"
                      className={`${inpCls} font-mono disabled:opacity-60 disabled:cursor-not-allowed`}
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
                      Skip entering PeeringDB Client ID &amp; Secret now for sandbox or offline testing. PeeringDB OAuth2 will start disabled until you configure it in Site Settings.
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
                    <FieldLabel label="Exchange Legal Entity Name" htmlFor="setup-legal-name" helpKey="ixp_legal_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-legal-name"
                      value={form.ixp_legal_name}
                      onChange={(e) => setForm({ ...form, ixp_legal_name: e.target.value })}
                      placeholder="Example IXP Operator Ltd."
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Corporate Tax / Registration ID" htmlFor="setup-tax-id" helpKey="ixp_tax_id" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-tax-id"
                      value={form.ixp_tax_id}
                      onChange={(e) => setForm({ ...form, ixp_tax_id: e.target.value })}
                      placeholder="VAT / Tax Registration No."
                      className={`${inpCls} font-mono`}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel label="Registered Corporate Address" htmlFor="setup-legal-addr" helpKey="ixp_registered_address" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-legal-addr"
                      value={form.ixp_registered_address}
                      onChange={(e) => setForm({ ...form, ixp_registered_address: e.target.value })}
                      placeholder="Full registered office street, postal code, city, country"
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Authorized Signatory Name" htmlFor="setup-sig-name" helpKey="ixp_signatory_name" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-sig-name"
                      value={form.ixp_signatory_name}
                      onChange={(e) => setForm({ ...form, ixp_signatory_name: e.target.value })}
                      placeholder="Full Name"
                      className={inpCls}
                    />
                  </div>
                  <div>
                    <FieldLabel label="Signatory Title" htmlFor="setup-sig-title" helpKey="ixp_signatory_title" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-sig-title"
                      value={form.ixp_signatory_title}
                      onChange={(e) => setForm({ ...form, ixp_signatory_title: e.target.value })}
                      placeholder="Exchange Director"
                      className={inpCls}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <FieldLabel label="Governing Jurisdiction" htmlFor="setup-jurisdiction" helpKey="ixp_jurisdiction" activeHelp={activeHelp} setActiveHelp={setActiveHelp} />
                    <input
                      id="setup-jurisdiction"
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
                type="submit"
                className="rounded-lg bg-slate-900 px-6 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Continue →
              </button>
            ) : (
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-6 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" /> {busy ? "Completing Setup..." : "Complete Installation"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
