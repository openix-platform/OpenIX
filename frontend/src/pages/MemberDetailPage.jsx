import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Cable,
  Calendar,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileDown,
  Globe,
  Info,
  LayoutGrid,
  Loader2,
  Lock,
  Mail,
  Maximize2,
  Network,
  Radar,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { apiGet, getAuthToken } from "../lib/api";
import { formatPortSpeed } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import TrafficChart from "../components/TrafficChart";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";
import MemberEmbedBuilder from "../components/MemberEmbedBuilder";

const VENDORS = [
  { id: "bird2", label: "BIRD 2 (Route Server)" },
  { id: "mikrotik", label: "MikroTik RouterOS v7" },
  { id: "frr", label: "FRRouting (FRR)" },
  { id: "arista", label: "Arista EOS (Switch Port)" },
];

const ASN_RIPESTAT_TOOL_IDS = [
  "as_overview",
  "announced_prefixes",
  "asn_neighbours",
  "routing_status",
  "bgp_updates",
  "rpki_history",
  "abuse_geoloc",
  "atlas_country",
];

const GRAPH_PERIODS = [
  { key: "day", range: "24h", label: "Daily (24h)", sub: "5-minute resolution" },
  { key: "week", range: "7d", label: "Weekly (7d)", sub: "Hourly buckets" },
  { key: "month", range: "30d", label: "Monthly (30d)", sub: "4-hour buckets" },
  { key: "year", range: "1y", label: "Yearly (1y)", sub: "Daily averages" },
];

function copyTextSafe(text) {
  if (!text) return Promise.resolve();
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    // ignore
  }
  document.body.removeChild(ta);
  return Promise.resolve();
}

function sanitizeFilename(s) {
  return String(s || "panel")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "panel";
}

function memberStatusBadge(status) {
  const s = (status || "active").toLowerCase();
  if (s === "active") {
    return {
      label: "ACTIVE",
      cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
      dot: "bg-emerald-500",
    };
  }
  if (s === "provisioning" || s === "pending") {
    return {
      label: "PROVISIONING",
      cls: "bg-sky-50 text-sky-700 border-sky-200",
      dot: "bg-sky-500",
    };
  }
  if (s === "quarantine") {
    return {
      label: "QUARANTINE",
      cls: "bg-amber-50 text-amber-800 border-amber-300",
      dot: "bg-amber-500",
    };
  }
  if (s === "suspended") {
    return {
      label: "SUSPENDED",
      cls: "bg-red-50 text-red-700 border-red-300",
      dot: "bg-red-500",
    };
  }
  return {
    label: s.toUpperCase(),
    cls: "bg-slate-100 text-slate-600 border-slate-200",
    dot: "bg-slate-400",
  };
}

function bgpBadgeClass(state) {
  const s = (state || "").toLowerCase();
  if (s === "established") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "configured" || s === "active" || s === "connect" || s === "opensent") {
    return "bg-amber-50 text-amber-800 border border-amber-200";
  }
  return "bg-slate-100 text-slate-600 border border-slate-200";
}

function rpkiBadgeClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "valid") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "invalid") return "bg-red-50 text-red-700 border border-red-200";
  if (s === "not-found") return "bg-amber-50 text-amber-800 border border-amber-200";
  return "bg-slate-100 text-slate-600 border border-slate-200";
}

function policyBadgeClass(policy) {
  const p = (policy || "").toLowerCase();
  if (p === "open") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (p === "selective") return "bg-amber-50 text-amber-800 border-amber-200";
  if (p === "restrictive") return "bg-red-50 text-red-700 border-red-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function patchStatusClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "connected") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s === "reserved") return "bg-amber-50 text-amber-800 border-amber-200";
  if (s === "faulty") return "bg-red-50 text-red-700 border-red-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function normalizePeriodForChart(periodObj) {
  if (!periodObj || !Array.isArray(periodObj.series)) return null;
  return {
    has_real_data: Boolean(periodObj.has_real_data && periodObj.series.length > 0),
    current_in_bps: periodObj.current_in_bps ?? periodObj.current_in ?? 0,
    current_out_bps: periodObj.current_out_bps ?? periodObj.current_out ?? 0,
    avg_in_bps: periodObj.avg_in_bps ?? periodObj.avg_in ?? 0,
    avg_out_bps: periodObj.avg_out_bps ?? periodObj.avg_out ?? 0,
    p95_in_bps: periodObj.p95_in_bps ?? periodObj.p95_in ?? 0,
    peak_in_bps: periodObj.peak_in_bps ?? periodObj.peak_in ?? 0,
    peak_out_bps: periodObj.peak_out_bps ?? periodObj.peak_out ?? 0,
    series: periodObj.series,
  };
}

function ripestatToneClass(tone) {
  switch ((tone || "").toLowerCase()) {
    case "good":
    case "ok":
      return "border-emerald-200 bg-emerald-50/70 text-emerald-800";
    case "warn":
    case "warning":
      return "border-amber-200 bg-amber-50/70 text-amber-800";
    case "bad":
    case "error":
    case "danger":
      return "border-red-200 bg-red-50/70 text-red-800";
    case "info":
      return "border-sky-200 bg-sky-50/70 text-sky-800";
    default:
      return "border-slate-200 bg-slate-50 text-slate-900";
  }
}

function ripestatAlertMeta(level) {
  const l = (level || "info").toLowerCase();
  if (l === "ok" || l === "good" || l === "success") {
    return { Icon: CheckCircle2, cls: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  }
  if (l === "warning" || l === "warn") {
    return { Icon: AlertTriangle, cls: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  if (l === "error" || l === "danger" || l === "critical") {
    return { Icon: XCircle, cls: "border-red-200 bg-red-50 text-red-800" };
  }
  return { Icon: Info, cls: "border-sky-200 bg-sky-50 text-sky-800" };
}

function CopyButton({ value, copyKey, copiedKey, onCopy, label = "" }) {
  if (!value) return null;
  const isCopied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopy(copyKey, value)}
      title={isCopied ? "Copied" : "Copy to clipboard"}
      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 shrink-0 transition-colors"
    >
      {isCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      {label ? <span>{isCopied ? "Copied" : label}</span> : null}
    </button>
  );
}

export default function MemberDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const alerts = useAlerts() || {};
  const { me } = useOutletContext() || {};

  const [activeTab, setActiveTab] = useState("overview");
  const [range, setRange] = useState("24h");
  const [graphView, setGraphView] = useState("grid"); // "grid" (2x2) | "single"
  const [showEmbed, setShowEmbed] = useState(false);
  const [vendor, setVendor] = useState("bird2");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [loaBusyId, setLoaBusyId] = useState(null);

  // Multi-period traffic state (2x2 Day/Week/Month/Year)
  const [multiTraffic, setMultiTraffic] = useState(null);
  const [multiTrafficLoading, setMultiTrafficLoading] = useState(false);

  // Conditional RIPEstat state
  const [ripestatCfg, setRipestatCfg] = useState(null);
  const [selectedTool, setSelectedTool] = useState("");
  const [ripeResult, setRipeResult] = useState(null);
  const [ripeLoading, setRipeLoading] = useState(false);
  const [ripeErr, setRipeErr] = useState("");
  const [ripeSearch, setRipeSearch] = useState("");

  const handleCopy = useCallback((key, text) => {
    copyTextSafe(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? "" : prev));
    }, 1800);
  }, []);

  // Load member profile
  useEffect(() => {
    let active = true;
    setErr("");
    apiGet(`/members/${encodeURIComponent(id)}?range=${range}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setErr("");
        const canonical = res?.member?.slug;
        if (canonical && /^\d+$/.test(String(id || "")) && canonical !== String(id)) {
          const base = location.pathname.startsWith("/customer/detail") ? "/customer/detail" : "/members";
          navigate(`${base}/${encodeURIComponent(canonical)}`, { replace: true });
        }
      })
      .catch((e) => {
        if (!active) return;
        setData(null);
        setErr(e.message || "Member not found.");
      });
    return () => {
      active = false;
    };
  }, [id, range]);

  // Discover RIPEstat configuration once on mount
  useEffect(() => {
    let active = true;
    apiGet("/ripestat/config")
      .then((cfg) => {
        if (active) setRipestatCfg(cfg || null);
      })
      .catch(() => {
        if (active) setRipestatCfg(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load simultaneous 2x2 traffic series when Traffic tab is opened
  useEffect(() => {
    const memberId = data?.member?.id;
    if (!memberId || activeTab !== "traffic") return undefined;
    let active = true;
    setMultiTrafficLoading(true);
    apiGet(`/statistics/series?level=member&target_id=${memberId}&category=bits&period=all`)
      .then((res) => {
        if (!active) return;
        if (res?.periods) {
          setMultiTraffic({
            day: normalizePeriodForChart(res.periods.day),
            week: normalizePeriodForChart(res.periods.week),
            month: normalizePeriodForChart(res.periods.month),
            year: normalizePeriodForChart(res.periods.year),
          });
        } else {
          setMultiTraffic(null);
        }
      })
      .catch(() => {
        if (active) setMultiTraffic(null);
      })
      .finally(() => {
        if (active) setMultiTrafficLoading(false);
      });
    return () => {
      active = false;
    };
  }, [data?.member?.id, activeTab]);

  // Compute conditionally allowed ASN-compatible RIPEstat tools
  const isPublicView = Boolean(data?.public_view);
  const asnRipestatTools = useMemo(() => {
    if (!ripestatCfg?.enabled) return [];
    const enabledSet = new Set(ripestatCfg.enabled_tools || []);
    if (enabledSet.size === 0) return [];
    const toolsList = Array.isArray(ripestatCfg.tools) ? ripestatCfg.tools : [];
    return toolsList.filter(
      (tool) =>
        ASN_RIPESTAT_TOOL_IDS.includes(tool.id) &&
        (tool.enabled || enabledSet.has(tool.id))
    );
  }, [ripestatCfg]);

  const showRipestatTab = Boolean(
    ripestatCfg?.enabled &&
      (ripestatCfg.public_enabled || !isPublicView) &&
      (ripestatCfg.enabled_tools || []).length > 0 &&
      asnRipestatTools.length > 0
  );

  // Ensure activeTab stays valid if permissions change
  useEffect(() => {
    if (activeTab === "ripestat" && !showRipestatTab) {
      setActiveTab("overview");
    }
  }, [activeTab, showRipestatTab]);

  const runRipestatTool = useCallback(
    async (toolId, asnVal, forceRefresh = false) => {
      if (!toolId || !asnVal) return;
      setSelectedTool(toolId);
      setRipeLoading(true);
      setRipeErr("");
      setRipeSearch("");
      try {
        const q = new URLSearchParams({ resource: `AS${asnVal}` });
        if (forceRefresh) q.set("refresh", "true");
        const res = await apiGet(`/ripestat/query/${toolId}?${q.toString()}`);
        setRipeResult(res);
      } catch (ex) {
        setRipeResult(null);
        setRipeErr(ex.message || "RIPEstat query failed.");
      } finally {
        setRipeLoading(false);
      }
    },
    []
  );

  // Auto-run first enabled RIPEstat tool when user switches to RIPEstat tab
  useEffect(() => {
    if (activeTab !== "ripestat" || !showRipestatTab || !data?.member?.asn) return;
    const firstId = selectedTool && asnRipestatTools.some((x) => x.id === selectedTool)
      ? selectedTool
      : asnRipestatTools[0]?.id;
    if (firstId && (!ripeResult || ripeResult.tool_id !== firstId || ripeResult.resource !== `AS${data.member.asn}`)) {
      runRipestatTool(firstId, data.member.asn);
    }
  }, [activeTab, showRipestatTab, data?.member?.asn, asnRipestatTools, selectedTool, ripeResult, runRipestatTool]);

  const downloadLoaPdf = async (panel) => {
    const memberAsn = data?.member?.asn || "member";
    setLoaBusyId(panel.id);
    try {
      const token = getAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      let res = await fetch(`/api/v1/patch-panels/${panel.id}/loa-pdf`, {
        method: "POST",
        headers: { ...headers, Accept: "application/pdf" },
      });
      // Fallback for non-admin verified member viewing their own patch panel
      if (res.status === 403) {
        res = await fetch(
          `/api/v1/contracts/loa/my-pdf?panel_id=${panel.id}&asn=${memberAsn}`,
          {
            method: "GET",
            headers: { ...headers, Accept: "application/pdf" },
          }
        );
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        throw new Error(errJson.detail || `Failed to generate LOA PDF (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `LOA-AS${memberAsn}-${sanitizeFilename(panel.panel_name)}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      alerts.toast?.({
        icon: "success",
        title: "LOA PDF Downloaded",
        text: `LOA-AS${memberAsn}-${sanitizeFilename(panel.panel_name)}.pdf`,
      });
    } catch (ex) {
      alerts.swal?.({
        icon: "error",
        title: "LOA PDF Failed",
        text: ex.message || "Could not generate LOA PDF.",
      });
    } finally {
      setLoaBusyId(null);
    }
  };

  const isPublicPath = location.pathname.startsWith("/customer");
  const backPath = isPublicPath || isPublicView ? "/peering-matrix" : "/members";

  if (err) {
    return (
      <div className="space-y-4">
        <Link to={backPath} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" /> {t("btn.back")}
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-2">
          <div className="text-sm font-bold text-red-800">Member Not Available</div>
          <p className="text-xs text-red-700">{err}</p>
          <Link
            to={backPath}
            className="inline-flex items-center gap-1.5 mt-2 rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Return to Members Directory
          </Link>
        </div>
      </div>
    );
  }

  if (!data?.member) {
    return <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const m = data.member;
  const ex = data.exchange || {};
  const configs = data.configs || {};
  const hasConfigs = Object.keys(configs).length > 0 && Boolean(configs[vendor] || Object.values(configs).some(Boolean));
  const cfgText = configs[vendor] || "";
  const patchPanels = Array.isArray(data.patch_panels) ? data.patch_panels : [];
  const statusMeta = memberStatusBadge(m.status);
  const memberSince = m.member_since || m.joined_at || "";
  const hasOptical =
    m.optical_rx_dbm !== null &&
    m.optical_rx_dbm !== undefined &&
    Number(m.optical_rx_dbm) !== 0;
  const websiteHref = m.website
    ? /^https?:\/\//i.test(m.website)
      ? m.website
      : `https://${m.website}`
    : "";
  const lgHref = isPublicView || isPublicPath ? `/lg?q=AS${m.asn}` : `/looking-glass?q=AS${m.asn}`;
  const isAdmin = me?.role === "admin" || me?.role === "staff";

  const filteredRipeRows = (() => {
    const rows = Array.isArray(ripeResult?.rows) ? ripeResult.rows : [];
    const q = ripeSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      Object.values(row || {}).some((v) => String(v ?? "").toLowerCase().includes(q))
    );
  })();

  const tabs = [
    { id: "overview", label: "Overview & Ports", icon: Server },
    { id: "traffic", label: "Traffic Graphs (24h / 7d / 30d / 1y)", icon: BarChart3 },
    { id: "bgp", label: "BGP Sessions & Configs", icon: Terminal },
    ...(showRipestatTab
      ? [{ id: "ripestat", label: "RIPEstat Intelligence", icon: Radar }]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={backPath}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {t("btn.back")}
        </Link>
        {isPublicView && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
            <Globe className="h-3 w-3 text-sky-600" /> Public Member Profile
          </span>
        )}
      </div>

      {/* Member Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2.5 min-w-0">
            {/* Primary Title + Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight break-words" data-no-translate="1">
                {m.name}
              </h1>
              <span
                className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-800"
                data-no-translate="1"
              >
                AS{m.asn}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide ${statusMeta.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
              <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                {m.org_type || "FULL MEMBER"}
              </span>
              {Boolean(m.rs_client) && (
                <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  ROUTE SERVER
                </span>
              )}
            </div>

            {/* Badges Row: MANRS, Euro-IX, Router Vendor, Peering Policy */}
            <div className="flex flex-wrap items-center gap-2">
              <MemberBadges isManrs={m.is_manrs_member} isEuroix={m.is_euroix_member} size="sm" />
              {Boolean(m.is_euroix_member) && (
                <span
                  data-no-translate="1"
                  title="Euro-IX Affiliated Network"
                  className="ix-member-euroix inline-flex items-center justify-center h-6 px-2.5 gap-1 text-[11px] rounded-md border font-bold tracking-[0.08em] leading-none whitespace-nowrap shrink-0"
                >
                  EURO-IX
                </span>
              )}
              <RouterVendorBadge vendor={m.router_vendor} model={m.router_model} country={m.country} rsClient={m.rs_client} showRs size="sm" />
              {m.peering_policy && (
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${policyBadgeClass(
                    m.peering_policy
                  )}`}
                >
                  Policy: {m.peering_policy}
                </span>
              )}
            </div>

            {/* Secondary Metadata Row: Website, Joined, NOC Email */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-0.5">
              {websiteHref && (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noreferrer"
                  data-no-translate="1"
                  className="inline-flex items-center gap-1.5 font-mono text-sky-700 hover:underline"
                >
                  <Globe className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[240px]">{m.website}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                </a>
              )}
              {memberSince && (
                <span className="inline-flex items-center gap-1.5 text-slate-600" data-no-translate="1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  Joined {String(memberSince).slice(0, 10)}
                </span>
              )}
              {m.noc_email && (
                <a
                  href={`mailto:${m.noc_email}`}
                  data-no-translate="1"
                  className="inline-flex items-center gap-1.5 font-mono text-slate-700 hover:text-sky-700 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>{m.noc_email}</span>
                </a>
              )}
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to={lgHref}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Search className="h-3.5 w-3.5 text-sky-600" />
              View in Looking Glass
            </Link>
            <Link
              to="/statistics/ixp"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
              View Traffic Statistics
            </Link>
            {!isPublicView && (
              <Link
                to="/peering-matrix"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                <Network className="h-3.5 w-3.5" />
                Request Bilateral Peering
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Crisp Pill Tabs (Mobile Horizontally Scrollable) */}
      <div className="overflow-x-auto pb-1 -mx-1 px-1">
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 min-w-max">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: OVERVIEW & PORTS                                             */}
      {/* =================================================================== */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          {/* Primary Connection & Port Details */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Physical Switch & Port Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-lg border border-sky-200 bg-sky-50 text-sky-700 flex items-center justify-center">
                    <Server className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Physical Port &amp; PoP Connection</h2>
                    <p className="text-[11px] text-slate-500">Switch fabric attachment and optical telemetry</p>
                  </div>
                </div>
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold text-sky-800" data-no-translate="1">
                  {formatPortSpeed(m.port_speed_mbps)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Facility / PoP</div>
                  <div className="mt-1 font-semibold text-slate-900 break-words" data-no-translate="1">
                    {m.switch_facility || "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Switch</div>
                  <div className="mt-1 font-semibold text-slate-900 break-words" data-no-translate="1">
                    {m.switch_name || "Unassigned"}
                  </div>
                  {(m.switch_vendor || m.switch_model) && (
                    <div className="text-[11px] text-slate-500 font-mono truncate" data-no-translate="1">
                      {[m.switch_vendor, m.switch_model].filter(Boolean).join(" ")}
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Physical Port</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                    {m.port_name || "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Port Speed / Optical</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                    {formatPortSpeed(m.port_speed_mbps)}
                  </div>
                  {hasOptical && (
                    <div className="text-[11px] font-mono text-emerald-700 mt-0.5" data-no-translate="1">
                      Rx {m.optical_rx_dbm} dBm / Tx {m.optical_tx_dbm ?? "—"} dBm
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Peering LAN Addressing & Routing Security Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 flex items-center justify-center">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Peering LAN, IRR &amp; RPKI</h2>
                    <p className="text-[11px] text-slate-500">Layer-3 peering addresses, route security, and prefix limits</p>
                  </div>
                </div>
                <span className={`inline-flex items-center rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${rpkiBadgeClass(m.rpki_status)}`}>
                  RPKI: {m.rpki_status || "unknown"}
                </span>
              </div>

              <div className="space-y-2.5 text-xs">
                {/* IPv4 */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">IPv4 Peering LAN</div>
                    <div className="font-mono font-semibold text-slate-900 break-all" data-no-translate="1">
                      {m.ipv4 || "—"}
                    </div>
                  </div>
                  <CopyButton value={m.ipv4} copyKey="ipv4" copiedKey={copiedKey} onCopy={handleCopy} />
                </div>

                {/* IPv6 */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">IPv6 Peering LAN</div>
                    <div className="font-mono font-semibold text-slate-900 break-all" data-no-translate="1">
                      {m.ipv6 || "—"}
                    </div>
                  </div>
                  <CopyButton value={m.ipv6} copyKey="ipv6" copiedKey={copiedKey} onCopy={handleCopy} />
                </div>

                {/* MAC Address (only if visible) */}
                {m.mac_address && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">MAC Address</div>
                      <div className="font-mono font-semibold text-slate-900" data-no-translate="1">
                        {m.mac_address}
                      </div>
                    </div>
                    <CopyButton value={m.mac_address} copyKey="mac" copiedKey={copiedKey} onCopy={handleCopy} />
                  </div>
                )}

                {/* Grid of RS, IRR AS-SET, Prefixes & Max-Prefix */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="text-[10px] text-slate-500">Route Server</div>
                    <div className="mt-1 font-semibold text-slate-900">{m.rs_client ? "Yes" : "No"}</div>
                    <span className={`mt-1 inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${bgpBadgeClass(m.bgp_state)}`}>
                      {m.bgp_state || "Unknown"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="text-[10px] text-slate-500">IRR AS-SET</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900 break-all" data-no-translate="1">
                      {m.irr_as_set || `AS${m.asn}`}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="text-[10px] text-slate-500">Announced (v4 / v6)</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                      {m.prefixes_v4 ?? 0} / {m.prefixes_v6 ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                    <div className="text-[10px] text-slate-500">Max-Prefix (v4 / v6)</div>
                    <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                      {m.max_prefix_v4 ?? 0} / {m.max_prefix_v6 ?? 0}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Patch Panel & Cross-Connects Card (when data.patch_panels has items) */}
          {patchPanels.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 flex items-center justify-center">
                    <Cable className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Patch Panels &amp; Cross-Connects</h2>
                    <p className="text-[11px] text-slate-500">
                      Assigned optical demarcation ports and downloadable Letter of Authorization (LOA) PDFs
                    </p>
                  </div>
                </div>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-mono font-semibold text-slate-700">
                  {patchPanels.length} {patchPanels.length === 1 ? "Cross-Connect" : "Cross-Connects"}
                </span>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                      <th className="px-4 py-3 font-semibold">Facility</th>
                      <th className="px-4 py-3 font-semibold">Cabinet</th>
                      <th className="px-4 py-3 font-semibold">Panel</th>
                      <th className="px-4 py-3 font-semibold">Port Label</th>
                      <th className="px-4 py-3 font-semibold">Fiber Type</th>
                      <th className="px-4 py-3 font-semibold">Switch Port</th>
                      <th className="px-4 py-3 font-semibold">LOA Ref</th>
                      <th className="px-4 py-3 font-semibold">{t("tbl.status")}</th>
                      <th className="px-4 py-3 font-semibold text-right">LOA PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {patchPanels.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-900" data-no-translate="1">{p.facility}</td>
                        <td className="px-4 py-3 font-mono text-slate-700" data-no-translate="1">{p.cabinet}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800" data-no-translate="1">{p.panel_name}</td>
                        <td className="px-4 py-3 font-mono text-slate-700" data-no-translate="1">{p.port_label}</td>
                        <td className="px-4 py-3 font-mono text-slate-600" data-no-translate="1">{p.fiber_type || "SMF-LC"}</td>
                        <td className="px-4 py-3 font-mono text-slate-700" data-no-translate="1">{p.switch_port || "—"}</td>
                        <td className="px-4 py-3 font-mono text-slate-600" data-no-translate="1">{p.loa_ref || "Auto"}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${patchStatusClass(p.status)}`}>
                            {p.status || "connected"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={loaBusyId === p.id}
                            onClick={() => downloadLoaPdf(p)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 transition-colors"
                          >
                            {loaBusyId === p.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FileDown className="h-3.5 w-3.5" />
                            )}
                            Download LOA PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {patchPanels.map((p) => (
                  <div key={p.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900" data-no-translate="1">{p.facility}</div>
                        <div className="font-mono text-[11px] text-slate-500" data-no-translate="1">
                          Cabinet {p.cabinet} · {p.panel_name} / {p.port_label}
                        </div>
                      </div>
                      <span className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${patchStatusClass(p.status)}`}>
                        {p.status || "connected"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-600">
                      <div>Fiber: {p.fiber_type || "SMF-LC"}</div>
                      <div>Switch: {p.switch_port || "—"}</div>
                      <div className="col-span-2">LOA Ref: {p.loa_ref || "Auto"}</div>
                    </div>
                    <button
                      type="button"
                      disabled={loaBusyId === p.id}
                      onClick={() => downloadLoaPdf(p)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    >
                      {loaBusyId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                      Download LOA PDF
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: TRAFFIC GRAPHS (24h / 7d / 30d / 1y)                         */}
      {/* =================================================================== */}
      {activeTab === "traffic" && (
        <div className="space-y-4">
          {/* Toolbar: 2x2 Grid vs Single View + Embed Widget Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setGraphView("grid")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    graphView === "grid" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> 2x2 Grid
                </button>
                <button
                  type="button"
                  onClick={() => setGraphView("single")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    graphView === "single" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" /> Single
                </button>
              </div>

              {graphView === "single" && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  {["24h", "7d", "30d", "1y"].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`px-3 py-1.5 font-semibold rounded-md transition-colors ${
                        range === r ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!isPublicView && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEmbed((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    showEmbed
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" /> Embed Widget
                </button>
                <a
                  href={`/embed/member/${m.asn}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Preview
                </a>
                <Link
                  to="/graphs"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                >
                  All Graphs
                </Link>
              </div>
            )}
          </div>

          {/* 2x2 Simultaneous Day / Week / Month / Year Grid */}
          {graphView === "grid" ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {GRAPH_PERIODS.map((p) => {
                const chartData =
                  multiTraffic?.[p.key] ||
                  (p.range === range ? data.traffic : null);
                return (
                  <div key={p.key} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900" data-no-translate="1">
                          AS{m.asn} · {p.label}
                        </h3>
                        <p className="text-[11px] text-slate-500">{p.sub}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRange(p.range);
                          setGraphView("single");
                        }}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Expand
                      </button>
                    </div>
                    {multiTrafficLoading && !chartData ? (
                      <div className="h-[220px] flex items-center justify-center text-xs text-slate-500 gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" /> {t("common.loading")}
                      </div>
                    ) : (
                      <TrafficChart data={chartData} height={220} showStats canManageSwitches={isAdmin} />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-slate-900" data-no-translate="1">
                  AS{m.asn} · {m.shortname || m.name} ({range})
                </h2>
                <span className="text-[11px] text-slate-500 font-mono">Bits per second (In / Out)</span>
              </div>
              <TrafficChart
                data={
                  (range === "24h" && multiTraffic?.day) ||
                  (range === "7d" && multiTraffic?.week) ||
                  (range === "30d" && multiTraffic?.month) ||
                  (range === "1y" && multiTraffic?.year) ||
                  data.traffic
                }
                height={320}
                showStats
                canManageSwitches={isAdmin}
              />
            </div>
          )}

          {/* Embeddable Live Traffic Widget Customizer (Authenticated Only) */}
          {!isPublicView && showEmbed && (
            <MemberEmbedBuilder asn={m.asn} memberName={m.shortname || m.name} />
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: BGP SESSIONS & CONFIGS                                       */}
      {/* =================================================================== */}
      {activeTab === "bgp" && (
        <div className="space-y-4">
          {/* Route Server 1 & 2 Session Summary */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Route Server BGP Sessions</h2>
                <p className="text-[11px] text-slate-500">
                  {ex.ixp_name || "Exchange"} Route Server peers · AS{ex.ixp_asn || "—"} · VLAN {ex.vlan_id ?? "—"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${bgpBadgeClass(m.bgp_state)}`}>
                  {m.bgp_state || "Unknown"}
                </span>
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  RS Client: {m.rs_client ? "Enabled" : "Disabled"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[
                { name: "Route Server 1 (RS1)", v4: ex.rs1_ipv4, v6: ex.rs1_ipv6, key: "rs1" },
                { name: "Route Server 2 (RS2)", v4: ex.rs2_ipv4, v6: ex.rs2_ipv6, key: "rs2" },
              ].map((rs) => (
                <div key={rs.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{rs.name}</span>
                    <span className="font-mono text-[11px] text-slate-500" data-no-translate="1">
                      AS{ex.ixp_asn || "—"}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">IPv4 Neighbor:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-900" data-no-translate="1">{rs.v4 || "—"}</span>
                        <CopyButton value={rs.v4} copyKey={`${rs.key}_v4`} copiedKey={copiedKey} onCopy={handleCopy} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">IPv6 Neighbor:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-900" data-no-translate="1">{rs.v6 || "—"}</span>
                        <CopyButton value={rs.v6} copyKey={`${rs.key}_v6`} copiedKey={copiedKey} onCopy={handleCopy} />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Multi-Vendor Config Generator OR Public Sign-In CTA */}
          {!isPublicView && hasConfigs ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {VENDORS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVendor(v.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold border transition-colors ${
                        vendor === v.id
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy("cfg", cfgText)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copiedKey === "cfg" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === "cfg" ? t("btn.copied") : t("btn.copy")}
                </button>
              </div>
              <pre
                data-no-translate="1"
                className="rounded-lg border border-slate-700 bg-[#0f172a] text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed"
              >
                {cfgText}
              </pre>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
              <div className="mx-auto h-10 w-10 rounded-full border border-slate-200 bg-slate-50 text-slate-600 flex items-center justify-center">
                <Lock className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">Router Configuration Templates</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Auto-generated BIRD 2, MikroTik RouterOS v7, FRRouting, and Arista EOS peering configurations are available to signed-in exchange members.
                </p>
              </div>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                <Lock className="h-3.5 w-3.5" /> Sign in to view router configs
              </Link>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: CONDITIONAL RIPESTAT INTELLIGENCE                            */}
      {/* =================================================================== */}
      {activeTab === "ripestat" && showRipestatTab && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg border border-sky-200 bg-sky-50 text-sky-700 flex items-center justify-center">
                  <Radar className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">RIPEstat Global Intelligence</h2>
                  <p className="text-[11px] text-slate-500">
                    Live RIPE NCC telemetry pre-filled for <span className="font-mono font-semibold text-slate-700" data-no-translate="1">AS{m.asn}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {ripeResult?.source_url && (
                  <a
                    href={ripeResult.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                  >
                    <ExternalLink className="h-3 w-3" /> stat.ripe.net
                  </a>
                )}
                <button
                  type="button"
                  disabled={ripeLoading || !selectedTool}
                  onClick={() => runRipestatTool(selectedTool, m.asn, isAdmin)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${ripeLoading ? "animate-spin" : ""}`} />
                  {ripeLoading ? "Querying..." : "Run Query"}
                </button>
              </div>
            </div>

            {/* Enabled ASN-Compatible Tool Pills */}
            <div className="flex flex-wrap gap-1.5">
              {asnRipestatTools.map((tool) => {
                const active = selectedTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => runRipestatTool(tool.id, m.asn)}
                    title={tool.description}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {tool.name}
                  </button>
                );
              })}
            </div>

            {ripeErr && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 flex items-center gap-2">
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{ripeErr}</span>
              </div>
            )}

            {ripeLoading && !ripeResult && (
              <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Querying RIPEstat for AS{m.asn}...
              </div>
            )}

            {ripeResult && (
              <div className="space-y-4">
                {/* Meta Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-800">{ripeResult.tool_name}</span>
                    <span className="font-mono text-sky-700" data-no-translate="1">{ripeResult.resource}</span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        ripeResult.stale
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : ripeResult.cached
                          ? "border-slate-200 bg-slate-50 text-slate-600"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {ripeResult.stale ? "Stale Cache" : ripeResult.cached ? "Cached" : "Live"}
                    </span>
                  </div>
                  {ripeResult.fetched_at && (
                    <span className="font-mono" data-no-translate="1">
                      Updated: {String(ripeResult.fetched_at).replace("T", " ").slice(0, 19)} UTC
                    </span>
                  )}
                </div>

                {/* Normalized Summary KPIs */}
                {Array.isArray(ripeResult.summary) && ripeResult.summary.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {ripeResult.summary.map((kpi, idx) => (
                      <div
                        key={`${kpi.label}-${idx}`}
                        className={`rounded-lg border p-3 ${ripestatToneClass(kpi.tone)}`}
                      >
                        <div className="text-[10px] font-semibold uppercase tracking-wide opacity-75">
                          {kpi.label}
                        </div>
                        <div className="mt-1 text-sm font-bold font-mono break-words" data-no-translate="1">
                          {kpi.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Normalized Alerts */}
                {Array.isArray(ripeResult.alerts) && ripeResult.alerts.length > 0 && (
                  <div className="space-y-2">
                    {ripeResult.alerts.map((al, idx) => {
                      const { Icon, cls } = ripestatAlertMeta(al.level);
                      return (
                        <div
                          key={idx}
                          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2 ${cls}`}
                        >
                          <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{al.message}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Normalized Results Table */}
                {Array.isArray(ripeResult.columns) && ripeResult.columns.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Results ({filteredRipeRows.length}
                        {ripeResult.total_rows > filteredRipeRows.length ? ` of ${ripeResult.total_rows}` : ""})
                      </span>
                      {(ripeResult.rows || []).length > 8 && (
                        <div className="relative w-full sm:w-64">
                          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            value={ripeSearch}
                            onChange={(e) => setRipeSearch(e.target.value)}
                            placeholder="Filter rows..."
                            className="w-full h-8 rounded-md border border-slate-200 pl-8 pr-2.5 text-xs"
                          />
                        </div>
                      )}
                    </div>
                    <div className="rounded-lg border border-slate-200 overflow-x-auto max-h-[420px]">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 z-10">
                          <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                            {ripeResult.columns.map((col) => (
                              <th key={col.key} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                                {col.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredRipeRows.length === 0 ? (
                            <tr>
                              <td colSpan={ripeResult.columns.length} className="px-4 py-6 text-center text-slate-500">
                                {t("common.no_data")}
                              </td>
                            </tr>
                          ) : (
                            filteredRipeRows.slice(0, 200).map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-50">
                                {ripeResult.columns.map((col) => (
                                  <td
                                    key={col.key}
                                    data-no-translate="1"
                                    className="px-3 py-2 font-mono text-[11px] text-slate-800 whitespace-nowrap"
                                  >
                                    {row[col.key] !== undefined && row[col.key] !== null && row[col.key] !== ""
                                      ? String(row[col.key])
                                      : "—"}
                                  </td>
                                ))}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
