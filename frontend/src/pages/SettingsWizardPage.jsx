import React, { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import {
  Bell,
  Bot,
  Check,
  Copy,
  Database,
  ExternalLink,
  Eye,
  Gauge,
  Globe,
  Image,
  Info,
  Mail,
  Megaphone,
  Palette,
  Radar,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { COUNTRIES, getCitiesForCountry } from "../lib/geoData";
import { AiAssistantTab, AnnouncementsAndBroadcastTab } from "../components/AdminExtrasTabs";
import AdminSpeedTestSettings from "../components/AdminSpeedTestSettings";
import PasswordInput from "../components/PasswordInput";

const TABS = [
  { id: "general", label: "General & IXP", icon: Settings },
  { id: "appearance", label: "Theme, Logo & Badges", icon: Palette },
  { id: "ripestat", label: "RIPEstat Intelligence", icon: Radar },
  { id: "speedtest", label: "Speed Test & Nodes", icon: Gauge },
  { id: "mail", label: "Mail & SMTP", icon: Mail },
  { id: "security", label: "Security, 2FA & OAuth", icon: ShieldCheck },
  { id: "announcements", label: "Announcements & Broadcast", icon: Megaphone },
  { id: "notifications", label: "Uptime Alerts", icon: Bell },
  { id: "ai", label: "AI Assistant", icon: Bot },
];

const DEFAULT_RIPESTAT_TOOLS = [
  {
    id: "as_overview",
    setting_key: "ripestat_tool_as_overview",
    name: "AS Overview & Registry",
    category: "Registry & Identity",
    endpoint_slug: "as-overview",
    description: "AS holder name, allocation block, RIR authority, and global announcement status.",
    enabled: false,
  },
  {
    id: "announced_prefixes",
    setting_key: "ripestat_tool_announced_prefixes",
    name: "Announced Prefixes",
    category: "Routing & BGP",
    endpoint_slug: "announced-prefixes",
    description: "All currently announced IPv4 and IPv6 prefixes originated by an Autonomous System.",
    enabled: false,
  },
  {
    id: "asn_neighbours",
    setting_key: "ripestat_tool_asn_neighbours",
    name: "AS Neighbours & Topology",
    category: "Topology",
    endpoint_slug: "asn-neighbours",
    description: "Upstream, downstream, and lateral peer AS adjacency with global RIS observation power.",
    enabled: false,
  },
  {
    id: "routing_consistency",
    setting_key: "ripestat_tool_routing_consistency",
    name: "BGP / IRR / RPKI Auditor",
    category: "Security & RPKI",
    endpoint_slug: "prefix-routing-consistency",
    description: "Cross-checks live BGP origins against IRR route objects and RPKI ROAs to detect hijacks & MOAS.",
    enabled: false,
  },
  {
    id: "ris_lg",
    setting_key: "ripestat_tool_ris_lg",
    name: "Global RIPE RIS Looking Glass",
    category: "Routing & BGP",
    endpoint_slug: "looking-glass",
    description: "Live BGP table view from RIPE RIS Remote Route Collectors worldwide (AS-Path, communities, origins).",
    enabled: false,
  },
  {
    id: "routing_status",
    setting_key: "ripestat_tool_routing_status",
    name: "Routing Status & Visibility",
    category: "Routing & BGP",
    endpoint_slug: "routing-status",
    description: "Global IPv4/IPv6 RIS visibility percentage, announced address space, and per-RRC reachability.",
    enabled: false,
  },
  {
    id: "bgp_updates",
    setting_key: "ripestat_tool_bgp_updates",
    name: "24h BGP Updates & Flaps",
    category: "Routing & BGP",
    endpoint_slug: "bgp-updates",
    description: "Live 24-hour BGP announcements, withdrawals, and route flap history observed by RIPE RIS.",
    enabled: false,
  },
  {
    id: "rpki_history",
    setting_key: "ripestat_tool_rpki_history",
    name: "RPKI ROA History & Prefix Meta",
    category: "Security & RPKI",
    endpoint_slug: "rpki-history",
    description: "Historical RPKI ROA / VRP coverage timeline paired with prefix allocation and origin metadata.",
    enabled: false,
  },
  {
    id: "abuse_geoloc",
    setting_key: "ripestat_tool_abuse_geoloc",
    name: "Abuse Contact & Geolocation",
    category: "Registry & Identity",
    endpoint_slug: "abuse-contact-finder",
    description: "Authoritative RIR abuse contacts, MaxMind/RIPEstat geolocation breakdown, and network prefix info.",
    enabled: false,
  },
  {
    id: "atlas_country",
    setting_key: "ripestat_tool_atlas_country",
    name: "RIPE Atlas & Country Stats",
    category: "Measurement",
    endpoint_slug: "atlas-probes",
    description: "Connected RIPE Atlas hardware probes/anchors in an ASN or country plus country-level routing statistics.",
    enabled: false,
  },
];

const RIPESTAT_CATEGORY_STYLES = {
  "Registry & Identity": "border-sky-200 bg-sky-50 text-sky-700",
  "Routing & BGP": "border-emerald-200 bg-emerald-50 text-emerald-700",
  "Topology": "border-indigo-200 bg-indigo-50 text-indigo-700",
  "Security & RPKI": "border-amber-200 bg-amber-50 text-amber-700",
  "Measurement": "border-slate-200 bg-slate-100 text-slate-700",
};

function ToggleSwitch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
      } ${
        checked
          ? "bg-emerald-600 border-emerald-600"
          : "bg-slate-300 border-slate-300"
      }`}
    >
      <span
        style={{ backgroundColor: "#ffffff" }}
        className={`inline-block h-3.5 w-3.5 transform rounded-full shadow transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

const THEMES = [
  {
    id: "sidebar-classic",
    name: "Corporate NOC Sidebar",
    desc: "Fixed left navigation rail, Slate & Sky Blue telecom palette.",
    swatch: "#0284c7",
    preview: "sidebar",
  },
  {
    id: "header-topbar",
    name: "Modern Top Header",
    desc: "Full-width horizontal top menu, Carbon & Emerald high-contrast canvas.",
    swatch: "#059669",
    preview: "topbar",
  },
  {
    id: "mega-menu",
    name: "Enterprise Mega-Menu",
    desc: "Grouped domain dropdown menus (Operations, Peering, Infra), Deep Navy & Indigo.",
    swatch: "#4f46e5",
    preview: "mega",
  },
  {
    id: "compact-rail",
    name: "Engineering Command Rail",
    desc: "Ultra-compact left icon rail for maximum graph width, Graphite & Amber.",
    swatch: "#d97706",
    preview: "rail",
  },
];

const MAIL_PROVIDERS = [
  { id: "none", label: "Disabled (No Outbound Email)" },
  { id: "mailtransit_api", label: "MailTransit API (HTTP Relay)" },
  { id: "mailtransit_smtp", label: "MailTransit SMTP (smtp.mailtransit.cloud)" },
  { id: "smtp", label: "Normal SMTP (Custom Server)" },
  { id: "google_smtp", label: "Google SMTP (Gmail / Workspace App Password)" },
  { id: "amazon_ses", label: "Amazon SES (AWS Simple Email Service)" },
];

function normalizeCityName(str) {
  return String(str || "")
    .replace(/İ/g, "I")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export default function SettingsWizardPage({ onReloadSetup }) {
  const { reloadSettings, reloadMe, me } = useOutletContext() || {};
  const { swal, toast } = useAlerts();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") || "general");
  const welcome = params.get("welcome") === "1";

  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });

  // Mail Test
  const [testEmail, setTestEmail] = useState("");
  const [mailTesting, setMailTesting] = useState(false);

  // 2FA Setup
  const [totpData, setTotpData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpBusy, setTotpBusy] = useState(false);

  // Notifications preview
  const [notifs, setNotifs] = useState([]);

  // RIPEstat Intelligence Suite (strictly DEFAULT OFF in UI state until fetched from backend)
  const [ripeState, setRipeState] = useState({
    ripestat_enabled: false,
    ripestat_public_enabled: false,
    ripestat_cache_ttl_sec: 300,
    tools: DEFAULT_RIPESTAT_TOOLS.map((item) => ({ ...item, enabled: false })),
    cache_stats: null,
  });
  const [ripeLoading, setRipeLoading] = useState(false);
  const [ripeSaving, setRipeSaving] = useState(false);
  const [ripeClearing, setRipeClearing] = useState(false);

  // SEO Sitemap & Daily Auto-Ping state
  const [seoPing, setSeoPing] = useState(null);
  const [seoPinging, setSeoPinging] = useState(false);

  const loadSeoPing = async () => {
    if (!getAuthToken()) return;
    try {
      const res = await apiGet("/admin/seo/ping-status");
      setSeoPing(res || null);
    } catch {
      // ignore if non-admin
    }
  };

  const toggleSeoAutoPing = async (nextEnabled) => {
    try {
      await apiSend("/admin/seo/config", "PUT", {
        seo_autoping_enabled: Boolean(nextEnabled),
        seo_site_origin: seoPing?.origin || "",
      });
      setSeoPing((prev) => (prev ? { ...prev, enabled: Boolean(nextEnabled) } : prev));
      notify("ok", nextEnabled ? "Daily SEO Sitemap Auto-Ping enabled (every 24h)." : "Daily SEO Auto-Ping paused.");
    } catch (ex) {
      notify("err", ex.message || "Failed to update SEO Auto-Ping setting.");
    }
  };

  const triggerSeoPingNow = async () => {
    setSeoPinging(true);
    try {
      const rep = await apiSend("/admin/seo/ping-now", "POST", {});
      await loadSeoPing();
      notify(
        rep.ok ? "ok" : "err",
        rep.ok
          ? `Ping completed: ${rep.succeeded}/${rep.total} search & ping services accepted (${rep.url_count} URLs).`
          : rep.error || "Ping failed."
      );
    } catch (ex) {
      notify("err", ex.message || "SEO Ping failed.");
    } finally {
      setSeoPinging(false);
    }
  };

  const applyRipestatPayload = (res) => {
    if (!res) return;
    const settingsObj = res.settings || {};
    const incomingTools = Array.isArray(res.tools) && res.tools.length > 0 ? res.tools : null;
    const mergedTools = DEFAULT_RIPESTAT_TOOLS.map((def) => {
      const match = incomingTools?.find((t) => t.id === def.id);
      const isEnabled =
        match && typeof match.enabled === "boolean"
          ? match.enabled
          : Boolean(settingsObj[def.setting_key]);
      return {
        ...def,
        ...(match || {}),
        enabled: isEnabled,
      };
    });
    setRipeState({
      ripestat_enabled: Boolean(settingsObj.ripestat_enabled ?? res.enabled ?? false),
      ripestat_public_enabled: Boolean(settingsObj.ripestat_public_enabled ?? res.public_enabled ?? false),
      ripestat_cache_ttl_sec: Number(settingsObj.ripestat_cache_ttl_sec ?? res.cache_ttl_sec ?? 300),
      tools: mergedTools,
      cache_stats: res.cache_stats || null,
    });
  };

  const loadRipestat = async () => {
    if (!getAuthToken()) return;
    setRipeLoading(true);
    try {
      const res = await apiGet("/admin/ripestat/settings");
      applyRipestatPayload(res);
    } catch {
      // Keep safe OFF defaults if unavailable
    } finally {
      setRipeLoading(false);
    }
  };

  const saveRipestat = async () => {
    setRipeSaving(true);
    try {
      const clampedTtl = Math.max(60, Math.min(86400, Number(ripeState.ripestat_cache_ttl_sec) || 300));
      const payload = {
        ripestat_enabled: Boolean(ripeState.ripestat_enabled),
        ripestat_public_enabled: Boolean(ripeState.ripestat_public_enabled),
        ripestat_cache_ttl_sec: clampedTtl,
        tools: Object.fromEntries(ripeState.tools.map((t) => [t.id, Boolean(t.enabled)])),
      };
      const res = await apiSend("/admin/ripestat/settings", "PUT", payload);
      applyRipestatPayload(res);
      notify("ok", "RIPEstat Intelligence settings saved and applied live.");
    } catch (ex) {
      notify("err", ex.message || "Failed to save RIPEstat settings.");
    } finally {
      setRipeSaving(false);
    }
  };

  const clearRipestatCache = async () => {
    setRipeClearing(true);
    try {
      const res = await apiSend("/admin/ripestat/cache/clear", "POST", {});
      setRipeState((prev) => ({
        ...prev,
        cache_stats: res.cache_stats || prev.cache_stats,
      }));
      notify(
        "ok",
        `RIPEstat cache cleared (L1: ${res.cleared_l1 ?? 0}, L2 SQLite: ${res.cleared_l2 ?? 0} entries).`
      );
    } catch (ex) {
      notify("err", ex.message || "Failed to clear RIPEstat cache.");
    } finally {
      setRipeClearing(false);
    }
  };

  const toggleRipestatTool = (toolId, nextVal) => {
    setRipeState((prev) => ({
      ...prev,
      tools: prev.tools.map((t) => (t.id === toolId ? { ...t, enabled: Boolean(nextVal) } : t)),
    }));
  };

  const setAllRipestatTools = (enabled) => {
    setRipeState((prev) => ({
      ...prev,
      tools: prev.tools.map((t) => ({ ...t, enabled: Boolean(enabled) })),
    }));
  };

  const loadAll = async () => {
    const endpoint = getAuthToken() ? "/settings/admin" : "/settings";
    try {
      const s = await apiGet(endpoint);
      setForm({
        theme_layout: "sidebar-classic",
        color_mode: "light",
        mail_provider: "none",
        mailtransit_api_url: "https://mailtransit.cloud/api/v1/relay/send",
        smtp_port: 587,
        smtp_security: "starttls",
        ses_region: "eu-central-1",
        notify_uptime: true,
        notify_peering: true,
        notify_security: true,
        notify_email_enabled: false,
        notify_webhook_enabled: false,
        active_member_only_login: false,
        ...s,
      });
      setTestEmail(s.noc_email || "");
    } catch {
      const s = await apiGet("/settings");
      setForm(s);
    }
    apiGet("/notifications?limit=15").then((r) => setNotifs(r.items || [])).catch(() => {});
  };

  useEffect(() => {
    loadAll();
    loadRipestat();
  }, []);

  useEffect(() => {
    if (tab === "ripestat") {
      loadRipestat();
    }
    if (tab === "general") {
      loadSeoPing();
    }
  }, [tab]);

  useEffect(() => {
    const t = params.get("tab");
    if (t && TABS.some((x) => x.id === t)) setTab(t);
  }, [params]);

  const setTabAndUrl = (id) => {
    setTab(id);
    setParams({ tab: id });
  };

  const notify = (type, text) => {
    setMsg({ type, text });
    if (type === "err") {
      swal({ icon: "error", title: "Error", text });
    } else {
      toast({ icon: "success", title: "Saved", text });
    }
    setTimeout(() => setMsg({ type: "", text: "" }), 5000);
  };

  const save = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        ixf_id: Number(form.ixf_id || 0),
        peeringdb_ix_id: Number(form.peeringdb_ix_id || 0),
        ixp_asn: Number(form.ixp_asn || 0),
        vlan_id: Number(form.vlan_id || 100),
        smtp_port: Number(form.smtp_port || 587),
      };
      await apiSend("/settings", "PUT", payload);
      if (reloadSettings) await reloadSettings();
      if (reloadMe) await reloadMe();
      if (onReloadSetup) await onReloadSetup();
      notify("ok", "Settings saved and applied live.");
      return true;
    } catch (ex) {
      notify("err", ex.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const applyFaviconToHead = (url) => {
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
  };

  const uploadLogo = async (variant, file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch(`/api/v1/settings/logo?variant=${variant}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      setForm((prev) => ({ ...prev, [variant === "favicon" ? "favicon_url" : `logo_${variant}_url`]: data.url }));
      if (variant === "favicon" && data.url) {
        applyFaviconToHead(data.url);
      }
      if (reloadSettings) await reloadSettings();
      notify("ok", `${variant === "favicon" ? "Favicon" : variant === "light" ? "Light logo" : "Dark logo"} uploaded and active.`);
    } catch (ex) {
      notify("err", ex.message);
    }
  };

  const sendTestMail = async () => {
    if (!testEmail) return;
    setMailTesting(true);
    try {
      const savedOk = await save();
      if (!savedOk) return;
      const res = await apiSend("/settings/mail/test", "POST", { to_email: testEmail });
      notify("ok", `Test email delivered via ${res.transport} to ${res.to}`);
    } catch (ex) {
      notify("err", ex.message);
    } finally {
      setMailTesting(false);
    }
  };

  const start2FA = async () => {
    setTotpBusy(true);
    try {
      const res = await apiSend("/auth/2fa/setup", "POST", {});
      setTotpData(res);
    } catch (ex) {
      notify("err", ex.message);
    } finally {
      setTotpBusy(false);
    }
  };

  const confirm2FA = async (e) => {
    e.preventDefault();
    setTotpBusy(true);
    try {
      await apiSend("/auth/2fa/verify", "POST", { code: totpCode });
      setTotpData(null);
      setTotpCode("");
      if (reloadMe) await reloadMe();
      notify("ok", "Google Authenticator 2FA is now active on your account.");
    } catch (ex) {
      notify("err", ex.message);
    } finally {
      setTotpBusy(false);
    }
  };

  const disable2FA = async () => {
    setTotpBusy(true);
    try {
      await apiSend("/auth/2fa/disable", "POST", {});
      if (reloadMe) await reloadMe();
      notify("ok", "Google Authenticator 2FA disabled.");
    } catch (ex) {
      notify("err", ex.message);
    } finally {
      setTotpBusy(false);
    }
  };

  const triggerTestAlert = async () => {
    try {
      const savedOk = await save();
      if (!savedOk) return;
      const res = await apiSend("/notifications/test", "POST", {});
      notify("ok", `Test alert dispatched (Email: ${res.email_sent ? "Sent" : "Off"}, Webhook: ${res.webhook_sent ? "Sent" : "Off"}).`);
      apiGet("/notifications?limit=15").then((r) => setNotifs(r.items || [])).catch(() => {});
    } catch (ex) {
      notify("err", ex.message);
    }
  };

  if (!form) return <div className="py-12 text-center text-xs text-slate-500">Loading settings...</div>;

  const callbackUrl = `${window.location.origin}/api/v1/auth/peeringdb/callback`;

  return (
    <div className="space-y-5">
      {welcome && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Initial Setup Completed!</strong> Configure your Site Theme & Logo, Mail/SMTP provider, PeeringDB OAuth, Google 2FA policy, and Uptime/Peering alerts below.
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Site Settings & Integrations</h1>
          <p className="text-xs text-slate-500 mt-0.5">Complete IXP branding, 4-theme layout engine, 5-provider mail, PeeringDB OAuth2, Google 2FA & Uptime/Peering alerts.</p>
        </div>
        <button
          type="button"
          onClick={tab === "ripestat" ? saveRipestat : save}
          disabled={tab === "ripestat" ? ripeSaving : saving}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Check className="h-4 w-4" />{" "}
          {tab === "ripestat"
            ? ripeSaving
              ? "Saving..."
              : "Save RIPEstat Settings"
            : saving
            ? "Saving..."
            : "Save All Settings"}
        </button>
      </div>

      {msg.text && (
        <div className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
          msg.type === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"
        }`}>
          {msg.text}
        </div>
      )}

      {/* Wrapped Tab Strip (fits cleanly at 1280px with zero horizontal scrollbar) */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-px">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTabAndUrl(item.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                active ? "border-sky-600 text-sky-700" : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: GENERAL & IXP */}
      {tab === "general" && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">IXP Full Name</label>
            <input value={form.ixp_name || ""} onChange={(e) => setForm({ ...form, ixp_name: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Shortname</label>
            <input value={form.ixp_shortname || ""} onChange={(e) => setForm({ ...form, ixp_shortname: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">IXP ASN</label>
            <input type="number" value={form.ixp_asn || 0} onChange={(e) => setForm({ ...form, ixp_asn: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Euro-IX IX-F ID</label>
            <input type="number" value={form.ixf_id || 0} onChange={(e) => setForm({ ...form, ixf_id: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">PeeringDB IX ID</label>
            <input type="number" value={form.peeringdb_ix_id ?? 0} onChange={(e) => setForm({ ...form, peeringdb_ix_id: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">VLAN Tag (802.1Q)</label>
            <input type="number" min={1} max={4094} value={form.vlan_id ?? 100} onChange={(e) => setForm({ ...form, vlan_id: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Peering LAN IPv4 (CIDR)</label>
            <input value={form.peering_lan_v4 || ""} onChange={(e) => setForm({ ...form, peering_lan_v4: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Peering LAN IPv6 (CIDR)</label>
            <input value={form.peering_lan_v6 || ""} onChange={(e) => setForm({ ...form, peering_lan_v6: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Route Server 1 IPv4</label>
            <input value={form.rs1_ipv4 || ""} onChange={(e) => setForm({ ...form, rs1_ipv4: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Route Server 1 IPv6</label>
            <input value={form.rs1_ipv6 || ""} onChange={(e) => setForm({ ...form, rs1_ipv6: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Route Server 2 IPv4</label>
            <input value={form.rs2_ipv4 || ""} onChange={(e) => setForm({ ...form, rs2_ipv4: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Route Server 2 IPv6</label>
            <input value={form.rs2_ipv6 || ""} onChange={(e) => setForm({ ...form, rs2_ipv6: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Birdseye (BIRD 2) Looking Glass API URL</label>
            <input value={form.birdseye_url || ""} onChange={(e) => setForm({ ...form, birdseye_url: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" placeholder="Leave blank for live RIPE NCC RIS Looking Glass" />
          </div>

          {/* SEO & White-Label Meta Tags */}
          <div className="md:col-span-2 pt-3 mt-1 border-t border-slate-100 space-y-3">
            <div>
              <div className="text-xs font-bold text-slate-900">SEO &amp; Site Meta Information (Title, Description, Keywords)</div>
              <p className="text-[11px] text-slate-500">
                Custom title, description, and metadata displayed in browser tabs, search engine results, and social previews.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Site Title (&lt;title&gt;)</label>
                <input
                  value={form.site_title || ""}
                  onChange={(e) => setForm({ ...form, site_title: e.target.value })}
                  placeholder="VER-IX | Vera Internet Exchange"
                  className="w-full h-9 rounded-md border border-slate-200 px-3"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Meta Description</label>
                <textarea
                  rows={2}
                  value={form.meta_description || ""}
                  onChange={(e) => setForm({ ...form, meta_description: e.target.value })}
                  placeholder="Carrier-neutral Internet Exchange Point..."
                  className="w-full rounded-md border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Meta Keywords</label>
                <input
                  value={form.meta_keywords || ""}
                  onChange={(e) => setForm({ ...form, meta_keywords: e.target.value })}
                  placeholder="IXP, Peering, BGP, RPKI, MANRS, Euro-IX"
                  className="w-full h-9 rounded-md border border-slate-200 px-3"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">OG / Social Image URL (Optional)</label>
                <input
                  value={form.og_image_url || ""}
                  onChange={(e) => setForm({ ...form, og_image_url: e.target.value })}
                  placeholder="https://exchange.example.net/slides/slide-1.webp"
                  className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                />
              </div>
            </div>

            {/* Sitemap.xml, RSS & Daily Auto-Ping Service */}
            {seoPing && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3 mt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Dynamic Sitemap &amp; Daily Auto-Ping (IndexNow · WebSub · Ping-O-Matic · Yandex)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Automatically pings all major search &amp; discovery networks once every 24 hours ({seoPing.url_count || 0} indexed URLs).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(seoPing.enabled)}
                        onChange={(e) => toggleSeoAutoPing(e.target.checked)}
                        className="accent-emerald-700"
                      />
                      <span>Auto-Ping Daily (24h)</span>
                    </label>
                    <button
                      type="button"
                      disabled={seoPinging}
                      onClick={triggerSeoPingNow}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      {seoPinging ? "Pinging..." : "Ping All Now"}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                  <a href={seoPing.sitemap_url} target="_blank" rel="noreferrer" className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sky-700 hover:underline truncate">
                    Sitemap: /sitemap.xml
                  </a>
                  <a href={seoPing.rss_url} target="_blank" rel="noreferrer" className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sky-700 hover:underline truncate">
                    RSS Feed: /rss.xml
                  </a>
                  <a href={seoPing.indexnow_key_url} target="_blank" rel="noreferrer" className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-emerald-700 hover:underline truncate">
                    IndexNow Key: /{seoPing.indexnow_key?.slice(0, 10)}…txt
                  </a>
                </div>

                {seoPing.last_ping_at && (
                  <div className="text-[11px] text-slate-500 flex flex-wrap gap-4">
                    <span>Last ping: <strong className="font-mono text-slate-700">{seoPing.last_ping_at.slice(0, 19).replace("T", " ")} UTC</strong></span>
                    {seoPing.next_ping_at && (
                      <span>Next auto-ping: <strong className="font-mono text-slate-700">{seoPing.next_ping_at.slice(0, 19).replace("T", " ")} UTC</strong></span>
                    )}
                    {seoPing.last_report?.total > 0 && (
                      <span>Result: <strong className="font-mono text-emerald-700">{seoPing.last_report.succeeded}/{seoPing.last_report.total} OK</strong></span>
                    )}
                  </div>
                )}

                {Array.isArray(seoPing.last_report?.results) && seoPing.last_report.results.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {seoPing.last_report.results.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
                        <span className="truncate text-slate-700" title={r.detail}>{r.service}</span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${r.ok ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
                          {r.ok ? `OK ${r.status_code}` : `HTTP ${r.status_code || "ERR"}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Country</label>
            <select value={form.country || ""} onChange={(e) => setForm({ ...form, country: e.target.value, city: "" })} className="w-full h-9 rounded-md border border-slate-200 px-3">
              <option value="">Select Country...</option>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">City</label>
            {(() => {
              const cities = getCitiesForCountry(form.country);
              if (cities.length === 0) {
                return <input value={form.city || ""} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />;
              }
              const rawCity = (form.city || "").trim();
              const normTarget = normalizeCityName(rawCity);
              const matchedCity = rawCity ? cities.find((ct) => normalizeCityName(ct) === normTarget) : "";
              const selectValue = matchedCity || rawCity;
              const needsCustomOption = Boolean(rawCity && !matchedCity);
              return (
                <select value={selectValue} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3">
                  <option value="">Select City...</option>
                  {needsCustomOption && <option value={rawCity}>{rawCity}</option>}
                  {cities.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
                </select>
              );
            })()}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">NOC Email</label>
            <input value={form.noc_email || ""} onChange={(e) => setForm({ ...form, noc_email: e.target.value })} placeholder="noc@example-ixp.net" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Abuse Email</label>
            <input value={form.abuse_email || ""} onChange={(e) => setForm({ ...form, abuse_email: e.target.value })} placeholder="abuse@example-ixp.net" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">NOC Emergency Phone</label>
            <input value={form.noc_phone || ""} onChange={(e) => setForm({ ...form, noc_phone: e.target.value })} placeholder="+1 555 0100" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Website URL</label>
            <input value={form.website || ""} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://exchange.example.com" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
          </div>
        </div>
      )}

      {/* TAB 2: THEME, LAYOUT & LOGO */}
      {tab === "appearance" && (
        <div className="space-y-5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Structural Layout Theme (4 Distinct Themes)</h2>
              <p className="text-slate-500 mt-0.5">Choose navigation architecture and brand color system. Changes apply immediately on save.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {THEMES.map((th) => {
                const selected = (form.theme_layout || "sidebar-classic") === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setForm({ ...form, theme_layout: th.id })}
                    className={`rounded-xl border-2 p-4 text-left transition-all ${
                      selected ? "border-sky-600 bg-sky-50/40" : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: th.swatch }} />
                        <span className="font-bold text-slate-900">{th.name}</span>
                      </div>
                      {selected && <span className="rounded bg-sky-600 px-2 py-0.5 text-[10px] font-bold text-white">ACTIVE</span>}
                    </div>
                    <p className="text-slate-600 mb-3">{th.desc}</p>
                    {/* Miniature structural wireframe */}
                    <div className="h-16 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex">
                      {th.preview === "sidebar" && (
                        <>
                          <div className="w-12 bg-slate-900 p-1.5 space-y-1"><div className="h-1.5 rounded bg-sky-500" /><div className="h-1 rounded bg-slate-700" /><div className="h-1 rounded bg-slate-700" /></div>
                          <div className="flex-1 p-2 space-y-1.5"><div className="h-2 w-1/3 rounded bg-slate-300" /><div className="h-8 rounded bg-white border border-slate-200" /></div>
                        </>
                      )}
                      {th.preview === "topbar" && (
                        <div className="flex-1 flex flex-col">
                          <div className="h-5 bg-emerald-950 px-2 flex items-center gap-1.5"><div className="h-2 w-6 rounded bg-emerald-500" /><div className="h-1.5 w-8 rounded bg-slate-600" /><div className="h-1.5 w-8 rounded bg-slate-600" /></div>
                          <div className="flex-1 p-2"><div className="h-8 rounded bg-white border border-slate-200" /></div>
                        </div>
                      )}
                      {th.preview === "mega" && (
                        <div className="flex-1 flex flex-col">
                          <div className="h-5 bg-indigo-950 px-2 flex items-center gap-2"><div className="h-2 w-8 rounded bg-indigo-500" /><div className="h-2 w-10 rounded bg-indigo-400/50" /></div>
                          <div className="flex-1 p-2 flex gap-2"><div className="w-16 h-8 rounded bg-white border border-indigo-200 shadow-sm" /><div className="flex-1 h-8 rounded bg-white border border-slate-200" /></div>
                        </div>
                      )}
                      {th.preview === "rail" && (
                        <>
                          <div className="w-5 bg-neutral-900 py-1.5 flex flex-col items-center gap-1"><div className="h-2 w-2 rounded-sm bg-amber-500" /><div className="h-2 w-2 rounded-sm bg-neutral-700" /><div className="h-2 w-2 rounded-sm bg-neutral-700" /></div>
                          <div className="flex-1 p-2 space-y-1.5"><div className="h-2 w-1/2 rounded bg-slate-300" /><div className="h-8 rounded bg-white border border-slate-200" /></div>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700 mr-1">Default Color Mode:</span>
                {[
                  { id: "light", label: "Light Mode" },
                  { id: "dark", label: "Dark Mode" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setForm({ ...form, color_mode: m.id })}
                    className={`rounded-md border px-3 py-1.5 font-semibold ${
                      form.color_mode === m.id ? "border-sky-600 bg-sky-50 text-sky-800" : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Auth Pages Theme:</span>
                <select
                  value={form.auth_theme || "follow_site"}
                  onChange={(e) => setForm({ ...form, auth_theme: e.target.value })}
                  className="h-8 rounded-md border border-slate-200 px-2.5"
                >
                  <option value="follow_site">Follow Portal Theme</option>
                  <option value="sidebar-classic">Corporate Slate & Sky</option>
                  <option value="header-topbar">Modern Carbon & Emerald</option>
                  <option value="mega-menu">Enterprise Navy & Indigo</option>
                  <option value="compact-rail">Engineering Graphite & Amber</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Email Template Theme:</span>
                <select
                  value={form.mail_template_theme || "follow_site"}
                  onChange={(e) => setForm({ ...form, mail_template_theme: e.target.value })}
                  className="h-8 rounded-md border border-slate-200 px-2.5"
                >
                  <option value="follow_site">Follow Portal Theme</option>
                  <option value="sidebar-classic">Corporate Slate & Sky</option>
                  <option value="header-topbar">Modern Carbon & Emerald</option>
                  <option value="mega-menu">Enterprise Navy & Indigo</option>
                  <option value="compact-rail">Engineering Graphite & Amber</option>
                </select>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Image className="h-4 w-4 text-emerald-700" />
                <h2 className="text-sm font-bold text-slate-900">Custom Organization Logos &amp; Browser Favicon</h2>
              </div>
              <a href="/admin/page-builder" className="rounded-md bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white">
                Open Visual Page Builder →
              </a>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {["light", "dark", "favicon"].map((variant) => {
                const isFav = variant === "favicon";
                const urlVal = isFav ? form.favicon_url : form[`logo_${variant}_url`];
                return (
                  <div key={variant} className="rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="font-semibold text-slate-800">
                      {isFav ? "Site Favicon (ICO / PNG / SVG)" : variant === "light" ? "Light Surface Logo" : "Dark Surface Logo"}
                    </div>
                    <div
                      style={
                        variant === "light"
                          ? { backgroundColor: "#ffffff", borderColor: "#cbd5e1" }
                          : variant === "dark"
                          ? { backgroundColor: "#020617", borderColor: "#334155" }
                          : undefined
                      }
                      className={`h-16 rounded-md border flex items-center justify-center p-2 ${
                        variant === "dark"
                          ? "bg-slate-950 border-slate-700 logo-preview-dark"
                          : variant === "light"
                          ? "bg-white border-slate-200 logo-preview-light"
                          : "border-dashed border-slate-300 bg-slate-50"
                      }`}
                    >
                      {urlVal ? (
                        <img src={urlVal} alt={`${variant}`} className={isFav ? "h-8 w-8 object-contain" : "max-h-12 object-contain"} />
                      ) : (
                        <span
                          style={
                            variant === "light"
                              ? { color: "#64748b" }
                              : variant === "dark"
                              ? { color: "#94a3b8" }
                              : undefined
                          }
                          className="text-[11px] text-slate-400"
                        >
                          No custom {variant} uploaded
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800">
                        <Upload className="h-3.5 w-3.5" /> Upload
                        <input
                          type="file"
                          accept={isFav ? ".ico,.png,.svg,.webp,image/x-icon,image/png,image/svg+xml,image/webp" : "image/png,image/jpeg,image/webp,image/svg+xml"}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            uploadLogo(variant, file);
                          }}
                        />
                      </label>
                      <input
                        value={urlVal || ""}
                        onChange={(e) => setForm({ ...form, [isFav ? "favicon_url" : `logo_${variant}_url`]: e.target.value })}
                        placeholder={isFav ? "or Favicon URL" : "or Logo URL"}
                        className="flex-1 min-w-[110px] h-8 rounded-md border border-slate-200 px-2.5 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {/* MANRS & Euro-IX Member Badges */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">MANRS &amp; Euro-IX Member Footer Badges</h2>
            <p className="text-slate-500">When enabled, responsive Dark/Light badges with subtle shimmer animation appear side-by-side in the portal footer and auth screen.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
                <label className="flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                  <input type="checkbox" checked={Boolean(form.is_manrs_member)} onChange={(e) => setForm({ ...form, is_manrs_member: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                  MANRS Participant Badge
                </label>
                <input value={form.manrs_url || ""} onChange={(e) => setForm({ ...form, manrs_url: e.target.value })} placeholder="https://www.manrs.org/ixps/participants/..." className="w-full h-8 rounded-md border border-slate-200 px-2.5 font-mono text-[11px]" />
              </div>
              <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
                <label className="flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                  <input type="checkbox" checked={Boolean(form.is_euroix_member)} onChange={(e) => setForm({ ...form, is_euroix_member: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                  Euro-IX Member Badge
                </label>
                <input value={form.euroix_url || ""} onChange={(e) => setForm({ ...form, euroix_url: e.target.value })} placeholder="https://www.euro-ix.net/en/ixps/..." className="w-full h-8 rounded-md border border-slate-200 px-2.5 font-mono text-[11px]" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MAIL & SMTP (5 REAL PROVIDERS) */}
      {tab === "mail" && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Outbound Mail & SMTP Provider</h2>
            <p className="text-slate-500 mt-0.5">Used for Uptime Alerts, Peering Requests, and Security notifications.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-3">
              <label className="block font-semibold text-slate-700 mb-1">Active Mail Transport</label>
              <select
                value={form.mail_provider || "none"}
                onChange={(e) => {
                  const p = e.target.value;
                  const next = { ...form, mail_provider: p };
                  if (p === "mailtransit_smtp") { next.smtp_host = "smtp.mailtransit.cloud"; next.smtp_port = 587; next.smtp_security = "starttls"; }
                  if (p === "google_smtp") { next.smtp_host = "smtp.gmail.com"; next.smtp_port = 587; next.smtp_security = "starttls"; }
                  if (p === "amazon_ses") { next.smtp_host = `email-smtp.${next.ses_region || "eu-central-1"}.amazonaws.com`; next.smtp_port = 587; next.smtp_security = "starttls"; }
                  setForm(next);
                }}
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-semibold"
              >
                {MAIL_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">From Name</label>
              <input value={form.mail_from_name || ""} onChange={(e) => setForm({ ...form, mail_from_name: e.target.value })} placeholder="IXP NOC" className="w-full h-9 rounded-md border border-slate-200 px-3" />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">From Email Address</label>
              <input value={form.mail_from_email || ""} onChange={(e) => setForm({ ...form, mail_from_email: e.target.value })} placeholder="noc@example-ixp.net" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
            </div>
          </div>

          {form.mail_provider === "mailtransit_api" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">MailTransit API Endpoint</label>
                <input value={form.mailtransit_api_url || ""} onChange={(e) => setForm({ ...form, mailtransit_api_url: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">MailTransit API Key</label>
                <PasswordInput value={form.mailtransit_api_key || ""} onChange={(e) => setForm({ ...form, mailtransit_api_key: e.target.value })} placeholder="mt_live_..." className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
            </div>
          )}

          {["mailtransit_smtp", "smtp", "google_smtp", "amazon_ses"].includes(form.mail_provider) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
              {form.mail_provider === "amazon_ses" && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">AWS SES Region</label>
                  <select
                    value={form.ses_region || "eu-central-1"}
                    onChange={(e) => setForm({ ...form, ses_region: e.target.value, smtp_host: `email-smtp.${e.target.value}.amazonaws.com` })}
                    className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                  >
                    {["eu-central-1", "eu-west-1", "eu-west-2", "us-east-1", "us-west-2"].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">SMTP Host</label>
                <input value={form.smtp_host || ""} onChange={(e) => setForm({ ...form, smtp_host: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Port & Encryption</label>
                <div className="flex gap-2">
                  <input type="number" value={form.smtp_port || 587} onChange={(e) => setForm({ ...form, smtp_port: e.target.value })} className="w-24 h-9 rounded-md border border-slate-200 px-2 font-mono" />
                  <select
                    value={form.smtp_security || "starttls"}
                    onChange={(e) => {
                      const sec = e.target.value;
                      const curPort = Number(form.smtp_port);
                      const defaultPorts = { starttls: 587, ssl: 465, none: 25 };
                      const isDefaultPort = !form.smtp_port || [25, 465, 587].includes(curPort);
                      setForm({
                        ...form,
                        smtp_security: sec,
                        ...(isDefaultPort ? { smtp_port: defaultPorts[sec] || 587 } : {}),
                      });
                    }}
                    className="flex-1 h-9 rounded-md border border-slate-200 px-2"
                  >
                    <option value="starttls">STARTTLS (587)</option>
                    <option value="ssl">SSL/TLS (465)</option>
                    <option value="none">Plain (25)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {form.mail_provider === "amazon_ses" ? "SES SMTP Username (IAM)" : "SMTP Username"}
                </label>
                <input value={form.smtp_user || ""} onChange={(e) => setForm({ ...form, smtp_user: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  {form.mail_provider === "google_smtp" ? "Google App Password (16-char)" : form.mail_provider === "amazon_ses" ? "SES SMTP Password" : "SMTP Password"}
                </label>
                <PasswordInput value={form.smtp_pass || ""} onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
            </div>
          )}

          {/* Customizable Email Templates (All 13 Branded Communication Channels) */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900">Branded HTML Email Templates (All 13 Communication Channels)</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Every outgoing system email automatically renders inside your exchange&apos;s executive branded HTML shell with logo, category badge, and structured cards.</p>
              </div>
              <span className="text-[11px] text-slate-500 font-mono">Variables: {"{ixp}"}, {"{name}"}, {"{email}"}, {"{code}"}, {"{title}"}, {"{message}"}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { key: "welcome", label: "Welcome & Onboarding" },
                { key: "reset", label: "Password Reset Code" },
                { key: "twofa", label: "Email 2FA Verification (OTP)" },
                { key: "peering", label: "Peering Request & Updates" },
                { key: "ticket", label: "Support Ticket (Open / Reply / Status)" },
                { key: "invoice", label: "Invoice Issued / Billing Notice" },
                { key: "payment", label: "Payment Confirmed / Receipt" },
                { key: "dunning", label: "Overdue & Dunning (+7d / +30d)" },
                { key: "contract", label: "Interconnection Agreement Review" },
                { key: "provisioning", label: "IX Port & VLAN Activation" },
                { key: "uptime", label: "Switch & Fabric Uptime Alerts" },
                { key: "security", label: "Security & Access Alerts" },
                { key: "announcement", label: "Bulk Member Announcements" },
              ].map((tpl) => (
                <div key={tpl.key} className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{tpl.label}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiGet(`/settings/mail/preview?template=${encodeURIComponent(tpl.key)}`);
                          const win = window.open("", "_blank", "width=760,height=820");
                          if (win) {
                            win.document.open();
                            win.document.write(res.html || "");
                            win.document.close();
                          }
                        } catch (err) {
                          toast({ icon: "error", title: "Preview Failed", text: err?.message || "Could not render template preview." });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 hover:bg-sky-50"
                    >
                      <Eye className="h-3 w-3" /> Preview HTML
                    </button>
                  </div>
                  <input
                    value={form[`tpl_${tpl.key}_subject`] || ""}
                    onChange={(e) => setForm({ ...form, [`tpl_${tpl.key}_subject`]: e.target.value })}
                    placeholder="Custom subject (leave blank for branded default)"
                    className="w-full h-8 rounded border border-slate-200 px-2.5 text-[11px]"
                  />
                  <textarea
                    rows={3}
                    value={form[`tpl_${tpl.key}_body`] || ""}
                    onChange={(e) => setForm({ ...form, [`tpl_${tpl.key}_body`]: e.target.value })}
                    placeholder="Custom body text (leave blank for branded default)"
                    className="w-full rounded border border-slate-200 p-2 text-[11px] font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* MailTransit Official Partner & API Documentation Card */}
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold text-slate-900">MailTransit Enterprise SMTP Relay &amp; API</div>
              <div className="text-slate-600 mt-0.5">High-deliverability transactional &amp; NOC alert relay with dedicated IP reputation and DKIM/DMARC alignment.</div>
            </div>
            <div className="flex items-center gap-2">
              <a href="https://mailtransit.cloud" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-50">
                mailtransit.cloud <ExternalLink className="h-3 w-3" />
              </a>
              <a href="https://mailtransit.cloud/api-docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700">
                API Documentation <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Live Test Email Box */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="Recipient email for live delivery test..."
              className="flex-1 min-w-[220px] h-9 rounded-md border border-slate-200 px-3"
            />
            <button
              type="button"
              onClick={sendTestMail}
              disabled={mailTesting || form.mail_provider === "none"}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> {mailTesting ? "Sending..." : "Save & Send Test Email"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: GOOGLE 2FA & PEERINGDB OAUTH2 */}
      {tab === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          {/* Google 2FA Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900">Google Authenticator (TOTP 2FA)</h2>
              </div>
              <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${me?.totp_enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                {me?.totp_enabled ? "2FA ACTIVE" : "NOT ENROLLED"}
              </span>
            </div>

            <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(form.require_2fa)}
                onChange={(e) => setForm({ ...form, require_2fa: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-sky-600"
              />
              <div>
                <div className="font-bold text-slate-900">Require Google 2FA for All Users</div>
                <div className="text-slate-600 mt-0.5">When enabled, every administrator and member must enroll Google Authenticator before operating the panel.</div>
              </div>
            </label>

            {me?.totp_enabled ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                  Your account (<strong>{me.email}</strong>) is protected with RFC 6238 Google Authenticator 2FA.
                </div>
                <button type="button" onClick={disable2FA} disabled={totpBusy} className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100">
                  Disable My 2FA
                </button>
              </div>
            ) : !totpData ? (
              <button type="button" onClick={start2FA} disabled={totpBusy} className="rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800">
                {totpBusy ? "Generating QR..." : "Generate Google Authenticator QR Code"}
              </button>
            ) : (
              <form onSubmit={confirm2FA} className="space-y-3 rounded-lg border border-sky-200 bg-sky-50/40 p-4">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <img src={totpData.qr_svg} alt="Google Authenticator QR" className="logo-preview-light h-36 w-36 rounded-lg border border-slate-200 bg-white p-2" />
                  <div className="space-y-2 min-w-0">
                    <div className="font-bold text-slate-900">1. Scan with Google Authenticator</div>
                    <p className="text-slate-600">Or enter manual Base32 key:</p>
                    <code className="block rounded bg-white border border-slate-200 px-2.5 py-1.5 font-mono text-[11px] select-all break-all">{totpData.secret}</code>
                  </div>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <input
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit code"
                    className="flex-1 h-9 rounded-md border border-slate-200 px-3 font-mono text-center tracking-widest"
                  />
                  <button type="submit" disabled={totpBusy} className="rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700">
                    Verify & Activate
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* PeeringDB OAuth2 Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-600" />
              <h2 className="text-sm font-bold text-slate-900">PeeringDB OAuth2 Single Sign-On</h2>
            </div>

            <label className="flex items-center gap-2.5 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(form.peeringdb_oauth_enabled)}
                onChange={(e) => setForm({ ...form, peeringdb_oauth_enabled: e.target.checked })}
                className="h-4 w-4 accent-sky-600"
              />
              Enable "Sign in with PeeringDB" on Login Page
            </label>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Authorized Callback URL (Register in PeeringDB)</label>
              <div className="flex gap-2">
                <input
                  value={form.peeringdb_redirect_uri ?? ""}
                  onChange={(e) => setForm({ ...form, peeringdb_redirect_uri: e.target.value })}
                  placeholder={callbackUrl}
                  className="flex-1 h-9 rounded-md border border-slate-200 bg-white px-3 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => { navigator.clipboard.writeText((form.peeringdb_redirect_uri || "").trim() || callbackUrl); notify("ok", "Callback URL copied."); }}
                  className="rounded-md border border-slate-200 px-3 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">PeeringDB OAuth Client ID</label>
              <input value={form.peeringdb_client_id || ""} onChange={(e) => setForm({ ...form, peeringdb_client_id: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">PeeringDB OAuth Client Secret</label>
              <PasswordInput value={form.peeringdb_client_secret || ""} onChange={(e) => setForm({ ...form, peeringdb_client_secret: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="font-bold text-slate-900">Custom Admin Login URL, Anti-Flood &amp; CAPTCHA</div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admin Login URL Path</label>
                <input
                  value={form.admin_login_path ?? ""}
                  onChange={(e) => setForm({ ...form, admin_login_path: e.target.value })}
                  placeholder="/admin-login"
                  className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                />
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={form.flood_protection_enabled !== false} onChange={(e) => setForm({ ...form, flood_protection_enabled: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                <span><strong>Adaptive Flood Guard (Default ON)</strong> — Lock flooding IPs into 1-hour CAPTCHA mode</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={form.login_captcha_enabled !== false} onChange={(e) => setForm({ ...form, login_captcha_enabled: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                <span><strong>Login Security CAPTCHA</strong> — Require SVG verification code on Sign In</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={Boolean(form.peeringdb_only_register)} onChange={(e) => setForm({ ...form, peeringdb_only_register: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                <span><strong>PeeringDB-Only Registration</strong> — Disable local signup; auto-sync operator &amp; ASNs from PeeringDB</span>
              </label>

              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="font-bold text-slate-900">
                    Closed Registration (Active IX Port / Transit Members Only)
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    When enabled, public sign-up is closed and only networks with an active IX port or transit service can sign in via PeeringDB OAuth2 or their auto-generated{" "}
                    <code className="rounded bg-white border border-slate-200 px-1 py-0.5 font-mono text-[10px] text-slate-800">
                      as&#123;asn&#125;
                    </code>{" "}
                    username/email + password.
                  </p>
                </div>
                <div className="pt-0.5 shrink-0">
                  <ToggleSwitch
                    checked={Boolean(form.active_member_only_login)}
                    onChange={(val) => setForm({ ...form, active_member_only_login: val })}
                    label="Closed Registration (Active IX Port / Transit Members Only)"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ANNOUNCEMENTS & BROADCAST */}
      {tab === "announcements" && <AnnouncementsAndBroadcastTab />}

      {/* TAB: AI ASSISTANT */}
      {tab === "ai" && <AiAssistantTab form={form} setForm={setForm} onSave={save} />}

      {/* TAB 5: UPTIME & PEERING NOTIFICATIONS */}
      {tab === "notifications" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Alert Rules & Delivery Channels</h2>

            <div className="space-y-2.5">
              {[
                { key: "notify_uptime", title: "Switch Uptime Down & Recovery Alerts", desc: "Triggered automatically when a MikroTik/SNMP switch stops responding or recovers." },
                { key: "notify_peering", title: "Peering Requests & New Member Events", desc: "Triggered on bilateral peering requests, new ASNs, or PeeringDB imports." },
                { key: "notify_security", title: "Security, 2FA & PeeringDB OAuth Logins", desc: "Audit alerts when 2FA is activated or external PeeringDB users sign in." },
              ].map((item) => (
                <label key={item.key} className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form[item.key] !== false}
                    onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                    className="mt-0.5 h-4 w-4 accent-sky-600"
                  />
                  <div>
                    <div className="font-bold text-slate-900">{item.title}</div>
                    <div className="text-slate-500">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-3">
              <label className="flex items-center gap-2 font-semibold text-slate-800">
                <input type="checkbox" checked={Boolean(form.notify_email_enabled)} onChange={(e) => setForm({ ...form, notify_email_enabled: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                Dispatch Alerts via Configured Mail/SMTP Provider
              </label>
              <input
                value={form.notify_emails || ""}
                onChange={(e) => setForm({ ...form, notify_emails: e.target.value })}
                placeholder="noc@example-ixp.net, oncall@example-ixp.net (comma-separated)"
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
              />

              <label className="flex items-center gap-2 font-semibold text-slate-800 pt-1">
                <input type="checkbox" checked={Boolean(form.notify_webhook_enabled)} onChange={(e) => setForm({ ...form, notify_webhook_enabled: e.target.checked })} className="h-4 w-4 accent-sky-600" />
                Dispatch Alerts via Webhook (Slack / Discord / Telegram / PagerDuty)
              </label>
              <input
                value={form.notify_webhook_url || ""}
                onChange={(e) => setForm({ ...form, notify_webhook_url: e.target.value })}
                placeholder="https://hooks.slack.com/services/..."
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
              />
            </div>

            <button type="button" onClick={triggerTestAlert} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700">
              <Bell className="h-3.5 w-3.5" /> Save & Trigger Test Uptime Alert
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Recent Live Alert Log</h2>
            {notifs.length === 0 ? (
              <div className="py-12 text-center text-slate-500 border border-dashed border-slate-200 rounded-lg">No alerts recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                {notifs.map((n) => (
                  <div key={n.id} className="py-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{n.title}</span>
                      <span className="font-mono text-[10px] text-slate-400">{(n.created_at || "").slice(0, 19).replace("T", " ")}</span>
                    </div>
                    <div className="text-slate-600 mt-0.5">{n.message}</div>
                    <div className="mt-1 flex gap-2 text-[10px] font-mono text-slate-500">
                      <span>[{n.category.toUpperCase()}]</span>
                      <span>Email: {n.email_sent ? "SENT" : "—"}</span>
                      <span>Webhook: {n.webhook_sent ? "SENT" : "—"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {tab === "speedtest" && <AdminSpeedTestSettings />}

      {/* TAB: RIPESTAT INTELLIGENCE SUITE (ADMIN-GOVERNED, DEFAULT OFF) */}
      {tab === "ripestat" && (
        <div className="space-y-5 text-xs">
          {/* Status Banner */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 h-8 w-8 rounded-lg border border-sky-200 bg-white flex items-center justify-center text-sky-600 shrink-0">
                <Radar className="h-4 w-4" />
              </div>
              <div className="space-y-0.5">
                <div className="font-bold text-slate-900 flex flex-wrap items-center gap-2">
                  <span>RIPEstat Intelligence Suite (10 Official RIPE NCC Modules)</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      ripeState.ripestat_enabled
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {ripeState.ripestat_enabled ? "SUITE ACTIVE" : "DISABLED (DEFAULT)"}
                  </span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  RIPEstat Intelligence uses the official free RIPE NCC Data API (
                  <code className="font-mono text-[11px]">stat.ripe.net</code>) with 2-tier L1 + SQLite persistent caching
                  &mdash; disabled by default so the interface stays clutter-free until you opt in.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadRipestat}
              disabled={ripeLoading}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${ripeLoading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>

          {/* Master Governance, Access & 2-Tier Cache Controls */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Master Switch */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">Enable RIPEstat Intelligence Suite</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Master switch controlling all 10 RIPEstat modules across Looking Glass and Member Detail views.
                  </p>
                </div>
                <ToggleSwitch
                  checked={ripeState.ripestat_enabled}
                  onChange={(val) => setRipeState((prev) => ({ ...prev, ripestat_enabled: val }))}
                  label="Enable RIPEstat Intelligence Suite"
                />
              </div>

              {/* Public Access Switch */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">Allow Public Visitors on Looking Glass &amp; Member Detail</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    When OFF, only authenticated members and administrators can run enabled RIPEstat tools.
                  </p>
                </div>
                <ToggleSwitch
                  checked={ripeState.ripestat_public_enabled}
                  onChange={(val) => setRipeState((prev) => ({ ...prev, ripestat_public_enabled: val }))}
                  label="Allow Public Visitors on Looking Glass and Member Detail"
                />
              </div>
            </div>

            {/* Cache TTL + Live 2-Tier Cache Stats Pill + Clear Cache */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="ripestat-cache-ttl" className="font-semibold text-slate-700 whitespace-nowrap">
                    Cache TTL (seconds):
                  </label>
                  <input
                    id="ripestat-cache-ttl"
                    type="number"
                    min={60}
                    max={86400}
                    value={ripeState.ripestat_cache_ttl_sec}
                    onChange={(e) =>
                      setRipeState((prev) => ({
                        ...prev,
                        ripestat_cache_ttl_sec: e.target.value === "" ? "" : Number(e.target.value),
                      }))
                    }
                    className="w-28 h-8 rounded-md border border-slate-200 px-2.5 font-mono text-xs"
                  />
                  <span className="text-[11px] text-slate-500">(60&ndash;86400s, default 300s)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  data-no-translate="1"
                  className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-mono text-slate-700"
                >
                  <Database className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Entries: <strong>{ripeState.cache_stats?.entries ?? 0}</strong>
                  </span>
                  <span className="text-slate-400">|</span>
                  <span>
                    Hit Ratio: <strong>{ripeState.cache_stats?.hit_ratio ?? 0}%</strong>
                  </span>
                  <span className="text-slate-400">|</span>
                  <span>
                    L1/L2 Hits:{" "}
                    <strong>
                      {ripeState.cache_stats?.l1_hits ?? 0}/{ripeState.cache_stats?.l2_hits ?? 0}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearRipestatCache}
                  disabled={ripeClearing}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {ripeClearing ? "Clearing..." : "Clear Cache"}
                </button>
              </div>
            </div>
          </div>

          {/* 10 Individual RIPEstat Tool Cards */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Individual RIPEstat Modules (
                  {ripeState.tools.filter((t) => t.enabled).length}/{ripeState.tools.length} Selected)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Enable only the diagnostic modules your operators need. Disabled modules remain completely hidden from UI tabs.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAllRipestatTools(true)}
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Enable All (10)
                </button>
                <button
                  type="button"
                  onClick={() => setAllRipestatTools(false)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Disable All
                </button>
              </div>
            </div>

            {!ripeState.ripestat_enabled && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-800 flex items-center gap-2">
                <Info className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Master switch is currently <strong>OFF</strong>. You can pre-select modules below and enable the master switch whenever you are ready to expose them.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ripeState.tools.map((tool) => {
                const catCls =
                  RIPESTAT_CATEGORY_STYLES[tool.category] || "border-slate-200 bg-slate-100 text-slate-700";
                return (
                  <div
                    key={tool.id}
                    className={`rounded-xl border p-4 flex items-start justify-between gap-3 transition-colors ${
                      tool.enabled
                        ? "border-emerald-300 bg-emerald-50/40"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 text-xs">{tool.name}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${catCls}`}>
                          {tool.category}
                        </span>
                      </div>
                      <div>
                        <code className="inline-block rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                          /data/{tool.endpoint_slug}
                        </code>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{tool.description}</p>
                    </div>
                    <div className="pt-0.5 shrink-0">
                      <ToggleSwitch
                        checked={tool.enabled}
                        onChange={(val) => toggleRipestatTool(tool.id, val)}
                        label={`Toggle ${tool.name}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500">
                Changes are persisted to OpenIX settings and audited automatically.
              </div>
              <button
                type="button"
                onClick={saveRipestat}
                disabled={ripeSaving}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Check className="h-4 w-4" /> {ripeSaving ? "Saving..." : "Save RIPEstat Settings"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
