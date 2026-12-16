import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Activity,
  AlertCircle,
  BarChart3,
  ChevronDown,
  Download,
  Gauge,
  Globe,
  Layers,
  LayoutGrid,
  Lock,
  MapPin,
  Maximize2,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { apiGet } from "../lib/api";
import { memberSlug } from "../lib/format";
import { formatPortSpeed } from "../lib/format";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";
import TrafficChart, { formatRate, splitRate } from "../components/TrafficChart";

const LEVELS = [
  { id: "ixp", label: "Overall IXP", shortLabel: "IXP", icon: Globe, metaKey: null },
  { id: "infrastructure", label: "Infrastructure / Switch", shortLabel: "Infrastructure", icon: Server, metaKey: "infrastructures" },
  { id: "vlan", label: "VLAN / Protocol", shortLabel: "VLAN", icon: Layers, metaKey: "vlans" },
  { id: "location", label: "Location / Facility", shortLabel: "Location", icon: MapPin, metaKey: "locations" },
  { id: "member", label: "Member / ASN", shortLabel: "Member", icon: Users, metaKey: "members" },
];

const CATEGORIES = [
  { id: "bits", label: "Bits (bps)", shortLabel: "Bits", unit: "bps" },
  { id: "packets", label: "Packets (pps)", shortLabel: "Packets", unit: "pps" },
  { id: "errors", label: "Errors (err/s)", shortLabel: "Errors", unit: "err/s" },
];

const PROTOCOLS = [
  { id: "all", label: "All" },
  { id: "ipv4", label: "IPv4" },
  { id: "ipv6", label: "IPv6" },
];

const PERIODS = [
  { id: "day", title: "Daily Graph (Last 24 Hours)", short: "Day (24h)", badge: "24h" },
  { id: "week", title: "Weekly Graph (Last 7 Days)", short: "Week (7d)", badge: "7d" },
  { id: "month", title: "Monthly Graph (Last 30 Days)", short: "Month (30d)", badge: "30d" },
  { id: "year", title: "Yearly Graph (Last 12 Months)", short: "Year (12m)", badge: "12m" },
];

function normalizeLevel(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "switch") return "infrastructure";
  if (LEVELS.some((l) => l.id === s)) return s;
  return "ixp";
}

function safePct(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100, Number(n.toFixed(2)));
}

function formatCapacity(capacityBps) {
  const n = Number(capacityBps);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return formatRate(n, "bps", n >= 1e12 ? 2 : 1);
}

function MemberSearchDropdown({ members, selectedId, onSelect }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selected = useMemo(
    () => members.find((m) => Number(m.id) === Number(selectedId)) || null,
    [members, selectedId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const asnStr = `as${m.asn}`;
      return (
        asnStr.includes(q) ||
        String(m.asn).includes(q) ||
        (m.name || "").toLowerCase().includes(q) ||
        (m.shortname || "").toLowerCase().includes(q) ||
        (m.router_vendor || "").toLowerCase().includes(q)
      );
    });
  }, [members, query]);

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full sm:w-80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={members.length === 0}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-800 hover:border-slate-300 disabled:opacity-50"
        data-no-translate="1"
      >
        <span className="truncate font-mono">
          {selected
            ? `AS${selected.asn} · ${selected.shortname || selected.name} (${formatPortSpeed(selected.port_speed_mbps)})`
            : members.length === 0
              ? "No active members"
              : "Select member / ASN..."}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-2">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ASN or member name..."
              className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none border-0 p-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100" data-no-translate="1">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">No matching members</div>
            ) : (
              filtered.map((m) => {
                const isSelected = Number(m.id) === Number(selectedId);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelect(Number(m.id));
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-sky-50 text-sky-900 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900">AS{m.asn}</span>
                        <span className="truncate">{m.shortname || m.name}</span>
                        {m.is_manrs_member && (
                          <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-600" title="MANRS Member" />
                        )}
                      </div>
                      {m.name && m.shortname && m.name !== m.shortname && (
                        <div className="text-[10px] text-slate-500 truncate">{m.name}</div>
                      )}
                    </div>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      {formatPortSpeed(m.port_speed_mbps)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CompactPeriodStats({ periodData, unit }) {
  if (!periodData || !periodData.has_real_data) return null;
  const u = periodData.unit || unit || "bps";
  return (
    <div
      className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-mono tabular-nums space-y-1.5"
      data-no-translate="1"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-sky-700 w-10">
          <span className="h-2 w-2 rounded-full bg-sky-600" />
          In
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 flex-1 justify-between sm:justify-end">
          <span>
            <span className="text-slate-500 font-sans">Cur:</span>{" "}
            <strong className="text-slate-900">{formatRate(periodData.current_in, u)}</strong>
          </span>
          <span>
            <span className="text-slate-500 font-sans">Avg:</span>{" "}
            <span>{formatRate(periodData.avg_in, u)}</span>
          </span>
          <span>
            <span className="text-slate-500 font-sans">95th:</span>{" "}
            <strong className="text-amber-700">{formatRate(periodData.p95_in, u)}</strong>
          </span>
          <span>
            <span className="text-slate-500 font-sans">Peak:</span>{" "}
            <strong className="text-sky-700">{formatRate(periodData.peak_in, u)}</strong>
          </span>
        </div>
      </div>

      <div className="border-t border-slate-200/80 pt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-emerald-700 w-10">
          <span className="h-2 w-2 rounded-full bg-emerald-600" />
          Out
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-700 flex-1 justify-between sm:justify-end">
          <span>
            <span className="text-slate-500 font-sans">Cur:</span>{" "}
            <strong className="text-slate-900">{formatRate(periodData.current_out, u)}</strong>
          </span>
          <span>
            <span className="text-slate-500 font-sans">Avg:</span>{" "}
            <span>{formatRate(periodData.avg_out, u)}</span>
          </span>
          <span>
            <span className="text-slate-500 font-sans">95th:</span>{" "}
            <strong className="text-indigo-700">{formatRate(periodData.p95_out, u)}</strong>
          </span>
          <span>
            <span className="text-slate-500 font-sans">Peak:</span>{" "}
            <strong className="text-emerald-700">{formatRate(periodData.peak_out, u)}</strong>
          </span>
        </div>
      </div>
    </div>
  );
}

export default function StatisticsPage({ publicStandalone }) {
  const { t } = useI18n();
  const { level: rawLevel } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const outletCtx = useOutletContext();

  const isStandalone = publicStandalone !== undefined ? Boolean(publicStandalone) : !outletCtx;
  const me = outletCtx?.me || null;
  const isPublicGuest = isStandalone || Boolean(outletCtx?.isPublicShell) || !me;
  const isAdmin = me?.role === "admin" || me?.role === "staff";

  const level = normalizeLevel(rawLevel);
  const baseStatsPath = "/statistics";

  const [meta, setMeta] = useState(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaErr, setMetaErr] = useState("");
  const [authRequired, setAuthRequired] = useState(false);

  const [targetId, setTargetId] = useState(() => {
    const qp = searchParams.get("target");
    return qp && Number.isFinite(Number(qp)) ? Number(qp) : null;
  });
  const [category, setCategory] = useState(() => {
    const qp = (searchParams.get("category") || "").toLowerCase();
    return CATEGORIES.some((c) => c.id === qp) ? qp : "bits";
  });
  const [protocol, setProtocol] = useState(() => {
    const qp = (searchParams.get("protocol") || "").toLowerCase();
    return PROTOCOLS.some((p) => p.id === qp) ? qp : "all";
  });
  const [layoutMode, setLayoutMode] = useState(() =>
    searchParams.get("view") === "single" ? "single" : "grid"
  );
  const [activePeriod, setActivePeriod] = useState(() => {
    const qp = (searchParams.get("period") || "").toLowerCase();
    return PERIODS.some((p) => p.id === qp) ? qp : "day";
  });

  const [seriesData, setSeriesData] = useState(null);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [seriesErr, setSeriesErr] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  // Fetch 4-tier metadata once (and on manual refresh if meta failed)
  useEffect(() => {
    let active = true;
    setMetaLoading(true);
    setMetaErr("");
    setAuthRequired(false);
    apiGet("/statistics/meta")
      .then((res) => {
        if (!active) return;
        setMeta(res);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err?.message || "Failed to load exchange statistics metadata.";
        if (msg.toLowerCase().includes("sign in") || msg.includes("401") || msg.toLowerCase().includes("disabled")) {
          setAuthRequired(true);
        }
        setMetaErr(msg);
      })
      .finally(() => {
        if (active) setMetaLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Available target list for current level
  const targetList = useMemo(() => {
    if (!meta) return [];
    if (level === "infrastructure") return meta.infrastructures || [];
    if (level === "vlan") return meta.vlans || [];
    if (level === "location") return meta.locations || [];
    if (level === "member") return meta.members || [];
    return [];
  }, [meta, level]);

  // Auto-select first available target when switching levels or when metadata arrives
  useEffect(() => {
    if (level === "ixp") {
      if (targetId !== null) setTargetId(null);
      return;
    }
    if (!meta) return;
    if (targetList.length === 0) {
      if (targetId !== null) setTargetId(null);
      return;
    }
    const stillValid = targetList.some((item) => Number(item.id) === Number(targetId));
    if (!stillValid) {
      // Also allow matching by ASN when level === "member" and query param passed an ASN
      const byAsn =
        level === "member" && targetId != null
          ? targetList.find((m) => Number(m.asn) === Number(targetId))
          : null;
      setTargetId(byAsn ? Number(byAsn.id) : Number(targetList[0].id));
    }
  }, [level, meta, targetList, targetId]);

  // Fetch series whenever level, targetId, category, protocol, or refresh changes
  useEffect(() => {
    if (metaLoading || authRequired) return undefined;
    if (level !== "ixp") {
      if (targetList.length === 0 || targetId == null) {
        setSeriesData(null);
        setSeriesErr("");
        setSeriesLoading(false);
        return undefined;
      }
      // Wait until targetId is reconciled to an item in targetList before querying
      if (!targetList.some((item) => Number(item.id) === Number(targetId))) {
        return undefined;
      }
    }

    let active = true;
    setSeriesLoading(true);
    setSeriesErr("");

    const qs = new URLSearchParams({
      level,
      category,
      protocol,
      period: "all",
    });
    if (level !== "ixp" && targetId != null) {
      qs.set("target_id", String(targetId));
    }

    apiGet(`/statistics/series?${qs.toString()}`)
      .then((res) => {
        if (!active) return;
        setSeriesData(res);
        setSeriesErr("");
      })
      .catch((err) => {
        if (!active) return;
        setSeriesData(null);
        const msg = err?.message || "Failed to load traffic statistics.";
        if (msg.toLowerCase().includes("sign in") || msg.includes("401")) {
          setAuthRequired(true);
        }
        setSeriesErr(msg);
      })
      .finally(() => {
        if (active) setSeriesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [level, targetId, category, protocol, refreshTick, metaLoading, authRequired, targetList]);

  const handleSelectLevel = useCallback(
    (nextLevel) => {
      if (nextLevel === level && rawLevel === nextLevel) return;
      navigate(`${baseStatsPath}/${nextLevel}`);
    },
    [level, rawLevel, navigate, baseStatsPath]
  );

  const selectedTarget = useMemo(() => {
    if (level === "ixp" || targetId == null) return null;
    return targetList.find((item) => Number(item.id) === Number(targetId)) || null;
  }, [level, targetId, targetList]);

  const activeUnit = seriesData?.unit || CATEGORIES.find((c) => c.id === category)?.unit || "bps";
  const periodsMap = seriesData?.periods || {};
  const summaryPeriodKey = layoutMode === "single" ? activePeriod : "day";
  const summaryPeriodObj = periodsMap[summaryPeriodKey] || periodsMap.day || null;
  const summaryPeriodMeta = PERIODS.find((p) => p.id === summaryPeriodKey) || PERIODS[0];

  const handleExportAllCsv = () => {
    if (!seriesData?.periods) return;
    const colUnit = activeUnit.replace(/[^a-z0-9]/gi, "_");
    const keysToExport = layoutMode === "single" ? [activePeriod] : PERIODS.map((p) => p.id);
    const rows = [`period,timestamp,time,in_${colUnit},out_${colUnit},total_${colUnit},in_bps,out_bps`];

    keysToExport.forEach((pKey) => {
      const pData = seriesData.periods[pKey];
      if (!pData || !Array.isArray(pData.series)) return;
      pData.series.forEach((pt) => {
        const iv = Number(pt.in_val ?? 0);
        const ov = Number(pt.out_val ?? 0);
        const tv = Number(pt.total_val ?? iv + ov);
        const ib = Number(pt.in_bps ?? 0);
        const ob = Number(pt.out_bps ?? 0);
        rows.push(
          `${pKey},"${String(pt.ts || pt.time || "").replace(/"/g, '""')}","${String(pt.time || "").replace(/"/g, '""')}",${iv},${ov},${tv},${ib},${ob}`
        );
      });
    });

    if (rows.length <= 1) return;
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openix-stats-${level}-${category}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasAnyCsvRows = useMemo(() => {
    if (!seriesData?.periods) return false;
    return Object.values(seriesData.periods).some((p) => p?.series?.length > 0);
  }, [seriesData]);

  const kpiCurrentIn = splitRate(summaryPeriodObj?.current_in ?? 0, activeUnit);
  const kpiPeakIn = splitRate(summaryPeriodObj?.peak_in ?? 0, activeUnit);
  const kpiP95In = splitRate(summaryPeriodObj?.p95_in ?? 0, activeUnit);
  const utilPct = safePct(summaryPeriodObj?.utilization_pct ?? 0);
  const peakUtilPct = safePct(summaryPeriodObj?.peak_utilization_pct ?? 0);
  const capacityBps = Number(summaryPeriodObj?.capacity_bps ?? seriesData?.capacity_bps ?? 0);
  const isEstimatedPps = Boolean(summaryPeriodObj?.estimated_pps);

  const emphasizeProtocol = level === "vlan" || level === "ixp" || level === "member";

  const bodyContent = (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {meta?.exchange?.ixp_shortname || meta?.exchange?.ixp_name || "Exchange"} Statistics Hub
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              <Activity className="h-3 w-3" />
              4-Tier Telemetry
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {seriesData?.target_label
              ? `${seriesData.target_label} · ${CATEGORIES.find((c) => c.id === category)?.label || category}${protocol !== "all" ? ` · ${protocol.toUpperCase()}` : ""}`
              : "Real-time aggregate, switch infrastructure, VLAN, facility, and member port telemetry."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {seriesData?.generated_at && (
            <span
              className="hidden md:inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-500"
              data-no-translate="1"
            >
              Updated {new Date(seriesData.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          )}
          <button
            type="button"
            onClick={handleExportAllCsv}
            disabled={!hasAnyCsvRows}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((n) => n + 1)}
            disabled={seriesLoading || metaLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            title="Refresh telemetry"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${seriesLoading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Auth Required Guard */}
      {authRequired ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center max-w-lg mx-auto">
          <Lock className="h-8 w-8 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">Member Authentication Required</h2>
          <p className="text-xs text-slate-500 mt-1.5">
            {metaErr || seriesErr || "Public statistics are disabled on this exchange. Please sign in to view exchange telemetry."}
          </p>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 mt-4 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {t("btn.signin")}
          </Link>
        </div>
      ) : (
        <>
          {/* 5-Level Segmented Switcher Tabs (Horizontally scrollable on mobile) */}
          <div className="overflow-x-auto pb-1 -mx-1 px-1">
            <div className="inline-flex min-w-full sm:min-w-0 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {LEVELS.map((lvl) => {
                const Icon = lvl.icon;
                const active = level === lvl.id;
                const count = lvl.metaKey && meta?.[lvl.metaKey] ? meta[lvl.metaKey].length : null;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => handleSelectLevel(lvl.id)}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-slate-900 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{lvl.label}</span>
                    {count !== null && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                          active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                        }`}
                        data-no-translate="1"
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Control Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Target Selector (contextual per level) */}
              {level === "infrastructure" && (
                <div className="w-full sm:w-auto">
                  <select
                    value={targetId ?? ""}
                    onChange={(e) => setTargetId(Number(e.target.value))}
                    disabled={targetList.length === 0}
                    data-no-translate="1"
                    className="h-9 w-full sm:w-72 rounded-md border border-slate-200 bg-white px-3 text-xs font-mono text-slate-800"
                  >
                    {targetList.length === 0 ? (
                      <option value="">No switches configured</option>
                    ) : (
                      targetList.map((sw) => (
                        <option key={sw.id} value={sw.id}>
                          {sw.name}
                          {sw.facility ? ` · ${sw.facility}` : ""} ({sw.member_count || 0} members · {sw.capacity_gbps || 0}G)
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {level === "vlan" && (
                <div className="w-full sm:w-auto">
                  <select
                    value={targetId ?? ""}
                    onChange={(e) => setTargetId(Number(e.target.value))}
                    disabled={targetList.length === 0}
                    data-no-translate="1"
                    className="h-9 w-full sm:w-80 rounded-md border border-slate-200 bg-white px-3 text-xs font-mono text-slate-800"
                  >
                    {targetList.length === 0 ? (
                      <option value="">No VLANs configured</option>
                    ) : (
                      targetList.map((v) => {
                        const tag = v.vlan_tag ?? v.vlan_id ?? v.id;
                        const v4 = v.ipv4_prefix || v.ipv4_subnet || "";
                        return (
                          <option key={v.id} value={v.id}>
                            {v.name} (VLAN {tag}){v4 ? ` · ${v4}` : ""} ({v.member_count || 0})
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>
              )}

              {level === "location" && (
                <div className="w-full sm:w-auto">
                  <select
                    value={targetId ?? ""}
                    onChange={(e) => setTargetId(Number(e.target.value))}
                    disabled={targetList.length === 0}
                    data-no-translate="1"
                    className="h-9 w-full sm:w-72 rounded-md border border-slate-200 bg-white px-3 text-xs font-mono text-slate-800"
                  >
                    {targetList.length === 0 ? (
                      <option value="">No facilities configured</option>
                    ) : (
                      targetList.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                          {loc.city ? ` (${loc.city})` : ""} · {loc.switch_count || 0} sw · {loc.capacity_gbps || 0}G
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {level === "member" && (
                <MemberSearchDropdown
                  members={targetList}
                  selectedId={targetId}
                  onSelect={(id) => setTargetId(id)}
                />
              )}

              {/* Category Toggle: Bits | Packets | Errors */}
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                      category === cat.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <span className="hidden sm:inline">{cat.label}</span>
                    <span className="sm:hidden">{cat.shortLabel}</span>
                  </button>
                ))}
              </div>

              {/* Protocol Filter: All | IPv4 | IPv6 */}
              <div
                className={`inline-flex items-center rounded-md border p-0.5 ${
                  emphasizeProtocol
                    ? "border-sky-200 bg-sky-50/50"
                    : "border-slate-200 bg-slate-50"
                }`}
                title="Filter by IP address family"
              >
                <span className="px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500 hidden md:inline">
                  Proto
                </span>
                {PROTOCOLS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProtocol(p.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                      protocol === p.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Layout Mode Toggle: 2x2 Grid vs Expanded Single View */}
              <div className="ml-auto inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setLayoutMode("grid")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                    layoutMode === "grid"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>2x2 Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("single")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                    layoutMode === "single"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>Single View</span>
                </button>
              </div>
            </div>

            {/* Contextual Target Metadata Strip */}
            {selectedTarget && (
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600"
                data-no-translate="1"
              >
                {level === "infrastructure" && (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          selectedTarget.status === "online" ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                      />
                      {selectedTarget.name}
                    </span>
                    {selectedTarget.facility && <span>Facility: {selectedTarget.facility}</span>}
                    {(selectedTarget.vendor || selectedTarget.model) && (
                      <span className="font-mono">
                        {[selectedTarget.vendor, selectedTarget.model].filter(Boolean).join(" ")}
                      </span>
                    )}
                    <span className="font-mono">{selectedTarget.member_count || 0} active members</span>
                    <span className="font-mono">{selectedTarget.capacity_gbps || 0} Gbps provisioned</span>
                  </>
                )}

                {level === "vlan" && (
                  <>
                    <span className="font-semibold text-slate-800">
                      {selectedTarget.name} (VLAN {selectedTarget.vlan_tag ?? selectedTarget.vlan_id ?? selectedTarget.id})
                    </span>
                    {(selectedTarget.ipv4_prefix || selectedTarget.ipv4_subnet) && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                        IPv4: {selectedTarget.ipv4_prefix || selectedTarget.ipv4_subnet}
                      </span>
                    )}
                    {(selectedTarget.ipv6_prefix || selectedTarget.ipv6_subnet) && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                        IPv6: {selectedTarget.ipv6_prefix || selectedTarget.ipv6_subnet}
                      </span>
                    )}
                    <span className="font-mono">{selectedTarget.member_count || 0} members</span>
                  </>
                )}

                {level === "location" && (
                  <>
                    <span className="font-semibold text-slate-800">{selectedTarget.name}</span>
                    {(selectedTarget.city || selectedTarget.country) && (
                      <span>{[selectedTarget.city, selectedTarget.country].filter(Boolean).join(", ")}</span>
                    )}
                    <span className="font-mono">{selectedTarget.switch_count || 0} switches</span>
                    <span className="font-mono">{selectedTarget.member_count || 0} members</span>
                    <span className="font-mono">{selectedTarget.capacity_gbps || 0} Gbps provisioned</span>
                  </>
                )}

                {level === "member" && (
                  <>
                    <span className="font-mono font-bold text-slate-900">AS{selectedTarget.asn}</span>
                    <span className="font-semibold text-slate-800">{selectedTarget.name || selectedTarget.shortname}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                      Port: {formatPortSpeed(selectedTarget.port_speed_mbps)}
                    </span>
                    {(selectedTarget.router_vendor || selectedTarget.router_model) && (
                      <span className="font-mono">
                        {[selectedTarget.router_vendor, selectedTarget.router_model].filter(Boolean).join(" ")}
                      </span>
                    )}
                    {selectedTarget.is_manrs_member && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        <ShieldCheck className="h-3 w-3" /> MANRS
                      </span>
                    )}
                    <Link
                      to={
                        isPublicGuest
                          ? `/customer/detail/${encodeURIComponent(memberSlug(selectedTarget))}`
                          : `/members/${encodeURIComponent(memberSlug(selectedTarget))}`
                      }
                      className="ml-auto font-sans font-semibold text-sky-700 hover:underline"
                    >
                      View Member Profile →
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Errors */}
          {(metaErr || seriesErr) && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>{seriesErr || metaErr}</div>
            </div>
          )}

          {/* Empty Target List State (e.g., no VLANs/Locations/Switches configured yet) */}
          {!metaLoading && level !== "ixp" && targetList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <BarChart3 className="h-8 w-8 text-slate-400 mx-auto mb-2.5" />
              <h2 className="text-sm font-bold text-slate-900">
                No {LEVELS.find((l) => l.id === level)?.shortLabel || level} records available yet
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Telemetry graphs for this tier will populate automatically once resources are configured and active on the exchange.
              </p>
              <button
                type="button"
                onClick={() => handleSelectLevel("ixp")}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Globe className="h-3.5 w-3.5" />
                Return to Overall IXP
              </button>
            </div>
          ) : (
            <>
              {/* Top Summary KPI Row (4 Cards) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {/* KPI 1: Current (In / Out) */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>{t("chart.current")} ({summaryPeriodMeta.badge})</span>
                    <Activity className="h-4 w-4 text-sky-600" />
                  </div>
                  <div
                    className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900"
                    data-no-translate="1"
                  >
                    {kpiCurrentIn.value}{" "}
                    <span className="text-xs font-normal text-slate-500">{kpiCurrentIn.unit}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-mono" data-no-translate="1">
                    <span className="text-emerald-700">
                      Out: {formatRate(summaryPeriodObj?.current_out ?? 0, activeUnit)}
                    </span>
                    <span className="text-slate-400">
                      Avg: {formatRate(summaryPeriodObj?.avg_in ?? 0, activeUnit)}
                    </span>
                  </div>
                </div>

                {/* KPI 2: Peak (In / Out) */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>{t("chart.peak")} ({summaryPeriodMeta.badge})</span>
                    <TrendingUp className="h-4 w-4 text-sky-600" />
                  </div>
                  <div
                    className="mt-2 text-2xl font-bold font-mono tabular-nums text-sky-700"
                    data-no-translate="1"
                  >
                    {kpiPeakIn.value}{" "}
                    <span className="text-xs font-normal text-slate-500">{kpiPeakIn.unit}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-mono" data-no-translate="1">
                    <span className="text-emerald-700">
                      Out: {formatRate(summaryPeriodObj?.peak_out ?? 0, activeUnit)}
                    </span>
                    {capacityBps > 0 && (
                      <span className="text-slate-500">Peak Util: {peakUtilPct}%</span>
                    )}
                  </div>
                </div>

                {/* KPI 3: 95th Percentile (In / Out) */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>{t("chart.p95")}</span>
                    <BarChart3 className="h-4 w-4 text-amber-600" />
                  </div>
                  <div
                    className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-700"
                    data-no-translate="1"
                  >
                    {kpiP95In.value}{" "}
                    <span className="text-xs font-normal text-slate-500">{kpiP95In.unit}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-mono" data-no-translate="1">
                    <span className="text-indigo-700">
                      Out: {formatRate(summaryPeriodObj?.p95_out ?? 0, activeUnit)}
                    </span>
                    <span className="text-slate-400">In / Out 95th</span>
                  </div>
                </div>

                {/* KPI 4: Port Capacity & Utilization % */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>Capacity &amp; Utilization</span>
                    <Gauge className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div
                    className="mt-2 flex items-baseline justify-between gap-2"
                    data-no-translate="1"
                  >
                    <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                      {formatCapacity(capacityBps)}
                    </span>
                    <span className="text-sm font-bold font-mono text-emerald-700">
                      {utilPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        utilPct >= 80 ? "bg-red-500" : utilPct >= 60 ? "bg-amber-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.max(utilPct > 0 ? 2 : 0, utilPct)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-mono text-slate-500" data-no-translate="1">
                      Samples: {summaryPeriodObj?.sample_count ?? 0}
                    </span>
                    {isEstimatedPps && (
                      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.2 font-semibold text-amber-800">
                        Estimated IMIX
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Main Graph Workspace */}
              {seriesLoading && !seriesData ? (
                <div className={`grid gap-5 ${layoutMode === "grid" ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"}`}>
                  {(layoutMode === "grid" ? PERIODS : [PERIODS[0]]).map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-200 bg-white p-5 animate-pulse space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <div className="h-4 w-48 rounded bg-slate-200" />
                        <div className="h-6 w-24 rounded bg-slate-200" />
                      </div>
                      <div className="h-[240px] w-full rounded-lg bg-slate-100" />
                      <div className="h-12 w-full rounded-lg bg-slate-100" />
                    </div>
                  ))}
                </div>
              ) : layoutMode === "grid" ? (
                /* 2x2 Grid Mode: Day / Week / Month / Year */
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                  {PERIODS.map((p) => {
                    const pData = periodsMap[p.id] || null;
                    const sampleCount = pData?.sample_count ?? 0;
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col justify-between min-w-0"
                      >
                        <TrafficChart
                          data={pData}
                          unit={activeUnit}
                          height={240}
                          showStats={false}
                          compact
                          canManageSwitches={isAdmin}
                          title={p.title}
                          subtitle={
                            sampleCount > 0
                              ? `${sampleCount} telemetry buckets · ${seriesData?.target_label || ""}`
                              : seriesData?.target_label || "No telemetry samples in this window"
                          }
                          allowExport
                          exportFileName={`openix-stats-${level}-${p.id}-${category}`}
                          headerActions={
                            <button
                              type="button"
                              onClick={() => {
                                setActivePeriod(p.id);
                                setLayoutMode("single");
                              }}
                              title={`Expand ${p.title}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                            >
                              <Maximize2 className="h-3 w-3" />
                              <span className="hidden sm:inline">Expand</span>
                            </button>
                          }
                        />
                        <CompactPeriodStats periodData={pData} unit={activeUnit} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Expanded Single View Mode */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <div className="inline-flex flex-wrap rounded-md border border-slate-200 bg-slate-50 p-0.5">
                      {PERIODS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActivePeriod(p.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                            activePeriod === p.id
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {p.short}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setLayoutMode("grid")}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      Back to 2x2 Grid
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <TrafficChart
                      data={periodsMap[activePeriod] || null}
                      unit={activeUnit}
                      height={380}
                      showStats
                      canManageSwitches={isAdmin}
                      title={`${PERIODS.find((p) => p.id === activePeriod)?.title || "Traffic Graph"} — ${seriesData?.target_label || ""}`}
                      subtitle={`${CATEGORIES.find((c) => c.id === category)?.label || category}${protocol !== "all" ? ` · Protocol: ${protocol.toUpperCase()}` : ""}`}
                      allowExport
                      exportFileName={`openix-stats-${level}-${activePeriod}-${category}`}
                    />
                  </div>

                  {/* Detailed Full In & Out Breakdown Table */}
                  {periodsMap[activePeriod]?.has_real_data && (
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center justify-between">
                        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                          Detailed Statistical Breakdown ({PERIODS.find((p) => p.id === activePeriod)?.short})
                        </h3>
                        <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">
                          Unit: {activeUnit}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase">
                            <tr>
                              <th className="px-4 py-2.5">Direction</th>
                              <th className="px-4 py-2.5 text-right">Minimum</th>
                              <th className="px-4 py-2.5 text-right">{t("chart.avg")}</th>
                              <th className="px-4 py-2.5 text-right">{t("chart.p95")}</th>
                              <th className="px-4 py-2.5 text-right">{t("chart.peak")}</th>
                              <th className="px-4 py-2.5 text-right">{t("chart.current")}</th>
                              <th className="px-4 py-2.5 text-right">Samples</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono tabular-nums" data-no-translate="1">
                            <tr className="hover:bg-slate-50/60">
                              <td className="px-4 py-3 font-sans font-semibold text-sky-700">
                                <span className="inline-flex items-center gap-2">
                                  <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
                                  {t("chart.in")}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right text-slate-600">
                                {formatRate(periodsMap[activePeriod].min_in, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right text-slate-800">
                                {formatRate(periodsMap[activePeriod].avg_in, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-amber-700">
                                {formatRate(periodsMap[activePeriod].p95_in, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-sky-700">
                                {formatRate(periodsMap[activePeriod].peak_in, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold text-slate-900">
                                {formatRate(periodsMap[activePeriod].current_in, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right text-slate-500">
                                {periodsMap[activePeriod].sample_count}
                              </td>
                            </tr>
                            <tr className="hover:bg-slate-50/60">
                              <td className="px-4 py-3 font-sans font-semibold text-emerald-700">
                                <span className="inline-flex items-center gap-2">
                                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                                  {t("chart.out")}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right text-slate-600">
                                {formatRate(periodsMap[activePeriod].min_out, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right text-slate-800">
                                {formatRate(periodsMap[activePeriod].avg_out, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-indigo-700">
                                {formatRate(periodsMap[activePeriod].p95_out, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-emerald-700">
                                {formatRate(periodsMap[activePeriod].peak_out, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold text-slate-900">
                                {formatRate(periodsMap[activePeriod].current_out, activeUnit)}
                              </td>
                              <td className="px-4 py-3 text-right text-slate-500">
                                {periodsMap[activePeriod].sample_count}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );

  if (!isStandalone) {
    return bodyContent;
  }

  return (
    <PublicShell>
      <div className="bg-slate-50 min-h-full">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          {bodyContent}
        </div>
      </div>
    </PublicShell>
  );
}
