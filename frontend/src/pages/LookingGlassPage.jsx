import React, { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  Gauge,
  Globe,
  Info,
  Loader2,
  Radar,
  Search,
  Server,
  ShieldCheck,
} from "lucide-react";
import { apiGet, getAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import SpeedTestPanel from "../components/SpeedTestPanel";
import PaginationBar from "../components/PaginationBar";

const BASE_TOOL_TABS = [
  { id: "bgp", label: "BGP Looking Glass", icon: Search },
  { id: "speedtest", label: "Speed Test", icon: Gauge },
  { id: "rpki", label: "RPKI ROA Validator", icon: ShieldCheck },
  { id: "rdap", label: "RDAP / WHOIS", icon: Globe },
  { id: "dns", label: "DNS & rDNS (PTR)", icon: Server },
  { id: "cidr", label: "CIDR Calculator", icon: Calculator },
];

const TOOL_PROGRESS_META = {
  bgp: {
    title: "Querying BGP Route Server...",
    stage2: "Querying Route Server / RIPEstat RIS / Global BGP Collectors",
  },
  rpki: {
    title: "Running RPKI ROA Validation...",
    stage2: "Querying RIPEstat Announced Prefixes & RPKI ROA Validators",
  },
  rdap: {
    title: "Querying RDAP / WHOIS Registry...",
    stage2: "Querying Regional Internet Registry (RIR) RDAP Bootstrap",
  },
  dns: {
    title: "Resolving DNS & Reverse PTR...",
    stage2: "Querying Authoritative DNS & Reverse IPv4/IPv6 PTR Resolvers",
  },
  cidr: {
    title: "Computing CIDR Subnet Plan...",
    stage2: "Calculating Network Boundaries, Wildcard Masks & Host Ranges",
  },
};

function rpkiBadge(status) {
  const s = String(status || "unknown").toLowerCase();
  if (s === "valid") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "invalid" || s.startsWith("invalid")) return "bg-red-50 text-red-700 border border-red-200";
  if (s === "not-found" || s === "not_found" || s === "not found" || s === "unknown") {
    return "bg-amber-50 text-amber-800 border border-amber-200";
  }
  return "bg-slate-100 text-slate-600 border border-slate-200";
}

function rpkiStatusLabel(status) {
  const s = String(status || "unknown").toLowerCase();
  if (s === "valid") return "VALID";
  if (s === "invalid" || s.startsWith("invalid")) return s.replace(/[_-]/g, " ").toUpperCase();
  if (s === "not-found" || s === "not_found" || s === "not found" || s === "unknown") return "NOT FOUND";
  return s.toUpperCase();
}

function MetricCard({ label, value, mono = true, accentClass = "" }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div
        className={`mt-1 text-xs font-semibold break-all ${mono ? "font-mono" : ""} ${accentClass || "text-slate-900"}`}
        data-no-translate="1"
      >
        {value !== undefined && value !== null && value !== "" ? String(value) : "—"}
      </div>
    </div>
  );
}

function QueryProgressOverlay({ tool, queryLabel, elapsedMs }) {
  const { t } = useI18n();
  const meta = TOOL_PROGRESS_META[tool] || TOOL_PROGRESS_META.bgp;

  // Smooth stage progression: 0 -> 35% -> 72% -> 95%
  let activeStage = 0;
  let progressPct = 18;
  if (elapsedMs >= 2600) {
    activeStage = 2;
    progressPct = Math.min(95, 72 + Math.floor(((elapsedMs - 2600) / 3500) * 23));
  } else if (elapsedMs >= 650) {
    activeStage = 1;
    progressPct = Math.min(72, 35 + Math.floor(((elapsedMs - 650) / 1950) * 37));
  } else {
    activeStage = 0;
    progressPct = Math.min(35, 10 + Math.floor((elapsedMs / 650) * 25));
  }

  const steps = [
    t("Validating query parameters"),
    t(meta.stage2),
    t("Parsing & verifying response"),
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-xl border border-sky-200 bg-sky-50 flex items-center justify-center shrink-0 text-sky-600">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-slate-900">{t(meta.title)}</h3>
            {queryLabel && (
              <div className="mt-0.5 text-[11px] font-mono text-slate-500 truncate" data-no-translate="1">
                {queryLabel}
              </div>
            )}
          </div>
          <span
            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-bold text-slate-700 shrink-0"
            data-no-translate="1"
          >
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* Animated Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-600">{t("Live Query Progress")}</span>
            <span className="font-mono font-bold text-sky-700" data-no-translate="1">
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 via-sky-600 to-emerald-500 transition-all duration-300 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* 3-Stage Live Checklist */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          {steps.map((label, idx) => {
            const done = idx < activeStage;
            const active = idx === activeStage;
            return (
              <div key={idx} className="flex items-center gap-2.5 text-xs">
                {done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : active ? (
                  <Loader2 className="h-4 w-4 text-sky-600 animate-spin shrink-0" />
                ) : (
                  <Circle className="h-4 w-4 text-slate-300 shrink-0" />
                )}
                <span
                  className={
                    done
                      ? "font-semibold text-emerald-700"
                      : active
                        ? "font-semibold text-slate-900"
                        : "text-slate-400"
                  }
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StructuredToolResult({ tool, res }) {
  const { t } = useI18n();
  const [showRaw, setShowRaw] = useState(false);
  const [rpkiSearch, setRpkiSearch] = useState("");
  const [rpkiPage, setRpkiPage] = useState(1);
  const [rpkiPageSize, setRpkiPageSize] = useState(10);

  useEffect(() => {
    setRpkiSearch("");
    setRpkiPage(1);
  }, [res]);

  const rpkiPrefixes = useMemo(() => (Array.isArray(res?.prefixes) ? res.prefixes : []), [res]);

  const filteredRpkiPrefixes = useMemo(() => {
    const ql = rpkiSearch.trim().toLowerCase();
    if (!ql) return rpkiPrefixes;
    return rpkiPrefixes.filter((item) => {
      const pfx = String(item.prefix || "").toLowerCase();
      const st = String(item.state || item.status || "").toLowerCase();
      const orig = String(item.origin_asn || item.asn || res?.asn || "").toLowerCase();
      const src = String(item.source || res?.source || "").toLowerCase();
      return pfx.includes(ql) || st.includes(ql) || orig.includes(ql) || src.includes(ql);
    });
  }, [rpkiPrefixes, rpkiSearch, res]);

  const pagedRpkiPrefixes = useMemo(() => {
    const start = (rpkiPage - 1) * rpkiPageSize;
    return filteredRpkiPrefixes.slice(start, start + rpkiPageSize);
  }, [filteredRpkiPrefixes, rpkiPage, rpkiPageSize]);

  const renderSummary = () => {
    if (tool === "rpki") {
      const isAsnAudit = res.mode === "asn_audit" || Array.isArray(res.prefixes);
      if (isAsnAudit) {
        const auditedCount = rpkiPrefixes.length;
        const totalPrefixes = res.total_prefixes ?? res.total_announced ?? auditedCount;
        const validCount =
          typeof res.valid_count === "number"
            ? res.valid_count
            : rpkiPrefixes.filter((x) => String(x.state || x.status || "").toLowerCase() === "valid").length;
        const invalidCount =
          typeof res.invalid_count === "number"
            ? res.invalid_count
            : rpkiPrefixes.filter((x) => String(x.state || x.status || "").toLowerCase().startsWith("invalid")).length;
        const notFoundCount =
          typeof res.not_found_count === "number"
            ? res.not_found_count
            : Math.max(0, auditedCount - validCount - invalidCount);
        const coveragePct =
          typeof res.coverage_pct === "number"
            ? res.coverage_pct
            : auditedCount > 0
              ? Math.round((validCount / auditedCount) * 1000) / 10
              : 0;
        const overallState = res.state || res.status || (invalidCount > 0 ? "invalid" : validCount > 0 ? "valid" : "not-found");
        const cleanAsn = res.asn ? `AS${String(res.asn).replace(/^AS/i, "")}` : "—";

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-slate-900">
                  {t("RPKI ASN Prefix Audit")} — <span className="font-mono" data-no-translate="1">{cleanAsn}</span>
                </span>
                <span className={`rounded px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${rpkiBadge(overallState)}`}>
                  {rpkiStatusLabel(overallState)}
                </span>
              </div>
              {res.source && (
                <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">
                  {res.source}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <MetricCard label={t("Origin ASN")} value={cleanAsn} />
              <MetricCard label={t("Total Prefixes")} value={totalPrefixes} />
              <MetricCard label={t("Valid")} value={validCount} accentClass="text-emerald-700" />
              <MetricCard label={t("Invalid")} value={invalidCount} accentClass="text-red-700" />
              <MetricCard label={t("Not Found")} value={notFoundCount} accentClass="text-amber-800" />
              <MetricCard
                label={t("RPKI Coverage")}
                value={`${coveragePct}%`}
                accentClass={coveragePct >= 80 ? "text-emerald-700" : coveragePct >= 40 ? "text-amber-800" : "text-red-700"}
              />
            </div>

            <div className="space-y-2">
              <PaginationBar
                total={filteredRpkiPrefixes.length}
                page={rpkiPage}
                pageSize={rpkiPageSize}
                onPageChange={setRpkiPage}
                onPageSizeChange={setRpkiPageSize}
                search={rpkiSearch}
                onSearchChange={setRpkiSearch}
                searchPlaceholder="Filter prefixes or status..."
              />

              {pagedRpkiPrefixes.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-500">
                  {rpkiPrefixes.length === 0
                    ? t("No announced prefixes found for this ASN.")
                    : t("No prefixes match your search filter.")}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200" data-no-translate="1">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                        <th className="px-3.5 py-2 font-semibold">{t("Prefix")}</th>
                        <th className="px-3.5 py-2 font-semibold">{t("Origin ASN")}</th>
                        <th className="px-3.5 py-2 font-semibold">{t("RPKI Status")}</th>
                        <th className="px-3.5 py-2 font-semibold">{t("Source")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {pagedRpkiPrefixes.map((item, idx) => {
                        const itemState = item.state || item.status || "not-found";
                        const itemAsn = item.origin_asn || item.asn || res.asn;
                        const itemSource = item.source || res.source || "RIPEstat + RPKI";
                        return (
                          <tr key={`${item.prefix}-${idx}`} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                              {item.prefix || "—"}
                            </td>
                            <td className="px-3.5 py-2 text-sky-700 whitespace-nowrap">
                              {itemAsn ? `AS${String(itemAsn).replace(/^AS/i, "")}` : "—"}
                            </td>
                            <td className="px-3.5 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase ${rpkiBadge(itemState)}`}>
                                {rpkiStatusLabel(itemState)}
                              </span>
                            </td>
                            <td className="px-3.5 py-2 text-[11px] text-slate-600">
                              <span>{itemSource}</span>
                              {typeof item.vrps === "number" && (
                                <span className="ml-2 text-slate-400">({item.vrps} VRP{item.vrps === 1 ? "" : "s"})</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      }

      const state = res.state || res.status || res.validity || "unknown";
      const vrps = res.matched_vrps || res.vrps || res.covering_roas || [];
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-slate-900">{t("RPKI ROA Validation Result")}</span>
              <span className={`rounded px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${rpkiBadge(state)}`}>
                {rpkiStatusLabel(state)}
              </span>
            </div>
            {res.source && <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">{res.source}</span>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MetricCard label={t("Prefix")} value={res.prefix || res.resource} />
            <MetricCard label={t("Origin ASN")} value={res.asn ? `AS${String(res.asn).replace(/^AS/i, "")}` : "—"} />
            <MetricCard label={t("Validation State")} value={rpkiStatusLabel(state)} />
          </div>
          {Array.isArray(vrps) && vrps.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700">{t("Covering ROAs / VRPs")} ({vrps.length})</div>
              <div className="overflow-x-auto rounded-lg border border-slate-200" data-no-translate="1">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                      <th className="px-3 py-2">{t("Prefix")}</th>
                      <th className="px-3 py-2">{t("Max Length")}</th>
                      <th className="px-3 py-2">ASN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vrps.map((v, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-slate-900">{v.prefix || "—"}</td>
                        <td className="px-3 py-1.5 text-slate-600">/{v.max_length ?? v.maxLength ?? "—"}</td>
                        <td className="px-3 py-1.5 text-sky-700">{v.asn ? `AS${String(v.asn).replace(/^AS/i, "")}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (tool === "cidr") {
      return (
        <div className="space-y-4">
          <div className="font-bold text-sm text-slate-900">{t("CIDR Subnet Summary")}</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            <MetricCard label="CIDR" value={res.cidr || res.network} />
            <MetricCard label={t("IP Version")} value={res.version ? `IPv${res.version}` : "—"} />
            <MetricCard label={t("Network Address")} value={res.network_address || res.network} />
            <MetricCard label={t("Broadcast / End")} value={res.broadcast_address || res.last_address} />
            <MetricCard label={t("Netmask")} value={res.netmask} />
            <MetricCard label={t("Prefix Length")} value={res.prefixlen !== undefined ? `/${res.prefixlen}` : "—"} />
            <MetricCard label={t("First Usable")} value={res.first_host || res.first_usable} />
            <MetricCard label={t("Last Usable")} value={res.last_host || res.last_usable} />
            <MetricCard label={t("Total Addresses")} value={res.num_addresses !== undefined ? Number(res.num_addresses).toLocaleString() : res.total_hosts} />
            {res.usable_hosts !== undefined && <MetricCard label={t("Usable Hosts")} value={Number(res.usable_hosts).toLocaleString()} />}
            {res.is_private !== undefined && <MetricCard label={t("Scope")} value={res.is_private ? "Private (RFC1918/ULA)" : "Public Global"} mono={false} />}
            {res.wildcard_mask && <MetricCard label={t("Wildcard Mask")} value={res.wildcard_mask} />}
          </div>
        </div>
      );
    }

    if (tool === "dns") {
      const records = res.records || {};
      const recordEntries = Object.entries(records).filter(([, vals]) => Array.isArray(vals) ? vals.length > 0 : Boolean(vals));
      return (
        <div className="space-y-4">
          <div className="font-bold text-sm text-slate-900">{t("DNS & Reverse PTR Summary")}</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MetricCard label={t("Target")} value={res.target || res.query} />
            <MetricCard label="PTR / Reverse" value={res.ptr || (Array.isArray(res.ptrs) ? res.ptrs.join(", ") : "—")} />
            <MetricCard label={t("Canonical / Hostname")} value={res.hostname || res.cname || "—"} />
          </div>
          {recordEntries.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-no-translate="1">
              {recordEntries.map(([rtype, vals]) => (
                <div key={rtype} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold uppercase text-sky-700 mb-1">{rtype}</div>
                  <div className="font-mono text-xs text-slate-900 space-y-0.5 break-all">
                    {(Array.isArray(vals) ? vals : [vals]).map((v, i) => (
                      <div key={i}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {Array.isArray(res.a) && res.a.length > 0 && <MetricCard label="A Records (IPv4)" value={res.a.join(", ")} />}
          {Array.isArray(res.aaaa) && res.aaaa.length > 0 && <MetricCard label="AAAA Records (IPv6)" value={res.aaaa.join(", ")} />}
        </div>
      );
    }

    // RDAP / WHOIS
    const statuses = Array.isArray(res.status) ? res.status : [];
    const remarks = Array.isArray(res.remarks) ? res.remarks : [];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-sm text-slate-900">{t("RDAP / WHOIS Registration Summary")}</div>
          {res.source && <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">{res.source}</span>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <MetricCard label={t("Query / Handle")} value={res.handle || res.query || res.name} />
          <MetricCard label={t("Name / Organization")} value={res.name || res.org || res.organization} mono={false} />
          <MetricCard label={t("Country")} value={res.country} />
          {(res.startAddress || res.start_address || res.cidr) && (
            <MetricCard label={t("Range / Prefix")} value={res.cidr || `${res.startAddress || res.start_address} – ${res.endAddress || res.end_address || ""}`} />
          )}
          {res.type && <MetricCard label={t("Allocation Type")} value={res.type} />}
          {res.registry && <MetricCard label={t("RIR / Registry")} value={res.registry} />}
          {res.abuse_email && <MetricCard label={t("Abuse Contact")} value={res.abuse_email} />}
          {statuses.length > 0 && <MetricCard label={t("Status")} value={statuses.join(", ")} />}
        </div>
        {remarks.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
            <div className="font-semibold text-slate-900">{t("Remarks")}</div>
            {remarks.slice(0, 4).map((rm, i) => (
              <div key={i} className="text-[11px]">{typeof rm === "string" ? rm : (rm.description || []).join(" ")}</div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      {renderSummary()}

      <div className="border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={() => setShowRaw((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {showRaw ? t("Hide Raw JSON") : t("Show Raw JSON")}
        </button>
        {showRaw && (
          <pre className="mt-3 rounded-lg border border-slate-700 bg-[#0f172a] p-4 font-mono text-xs text-slate-100 whitespace-pre-wrap overflow-x-auto max-h-96">
            {JSON.stringify(res, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}

function ripestatToneClass(tone) {
  const k = String(tone || "").toLowerCase();
  if (k === "good" || k === "ok" || k === "success") return "text-emerald-700";
  if (k === "warn" || k === "warning") return "text-amber-800";
  if (k === "bad" || k === "danger" || k === "error" || k === "critical") return "text-red-700";
  if (k === "info") return "text-sky-700";
  return "text-slate-900";
}

function ripestatAlertStyle(level) {
  const k = String(level || "info").toLowerCase();
  if (k === "danger" || k === "error" || k === "critical" || k === "bad") {
    return {
      box: "border-red-200 bg-red-50 text-red-800",
      icon: AlertCircle,
    };
  }
  if (k === "warning" || k === "warn") {
    return {
      box: "border-amber-200 bg-amber-50 text-amber-900",
      icon: AlertTriangle,
    };
  }
  if (k === "ok" || k === "good" || k === "success") {
    return {
      box: "border-emerald-200 bg-emerald-50 text-emerald-800",
      icon: CheckCircle2,
    };
  }
  return {
    box: "border-sky-200 bg-sky-50 text-sky-900",
    icon: Info,
  };
}

function RipestatIntelligencePanel({ enabledTools }) {
  const { t } = useI18n();
  const { swal } = useAlerts();
  const [selectedToolId, setSelectedToolId] = useState(() => enabledTools[0]?.id || "");
  const [resource, setResource] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [tableSearch, setTableSearch] = useState("");
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(10);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (!enabledTools.some((item) => item.id === selectedToolId)) {
      setSelectedToolId(enabledTools[0]?.id || "");
      setResult(null);
    }
  }, [enabledTools, selectedToolId]);

  const activeTool = useMemo(
    () => enabledTools.find((item) => item.id === selectedToolId) || enabledTools[0] || null,
    [enabledTools, selectedToolId]
  );

  const groupedByCategory = useMemo(() => {
    const map = new Map();
    for (const item of enabledTools) {
      const cat = item.category || "Tools";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(item);
    }
    return Array.from(map.entries());
  }, [enabledTools]);

  const rows = useMemo(() => (Array.isArray(result?.rows) ? result.rows : []), [result]);
  const columns = useMemo(() => (Array.isArray(result?.columns) ? result.columns : []), [result]);

  const filteredRows = useMemo(() => {
    const ql = tableSearch.trim().toLowerCase();
    if (!ql) return rows;
    return rows.filter((row) =>
      Object.values(row || {}).some((val) => String(val ?? "").toLowerCase().includes(ql))
    );
  }, [rows, tableSearch]);

  const pagedRows = useMemo(() => {
    const start = (tablePage - 1) * tablePageSize;
    return filteredRows.slice(start, start + tablePageSize);
  }, [filteredRows, tablePage, tablePageSize]);

  const runRipestatQuery = async (e) => {
    e.preventDefault();
    const cleaned = resource.trim();
    if (!cleaned || !activeTool) return;
    setLoading(true);
    setResult(null);
    setShowRaw(false);
    setTableSearch("");
    setTablePage(1);
    try {
      const data = await apiGet(
        `/ripestat/query/${encodeURIComponent(activeTool.id)}?resource=${encodeURIComponent(cleaned)}`
      );
      setResult(data);
    } catch (ex) {
      swal({ icon: "error", title: t("RIPEstat Query Failed"), text: ex.message });
    } finally {
      setLoading(false);
    }
  };

  if (!activeTool) return null;

  return (
    <div className="space-y-4">
      {/* Enabled Tool Pill Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="space-y-2.5">
          {groupedByCategory.map(([cat, list]) => (
            <div key={cat} className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 min-w-[104px]">
                {t(cat)}
              </span>
              {list.map((item) => {
                const isActive = item.id === activeTool.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedToolId(item.id);
                      setResult(null);
                      setTableSearch("");
                      setTablePage(1);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {t(item.name)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-3 flex flex-col gap-2.5">
          <div className="text-[11px] text-slate-500">{activeTool.description}</div>
          <form onSubmit={runRipestatQuery} className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Radar className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={resource}
                onChange={(e) => setResource(e.target.value)}
                placeholder={
                  activeTool.placeholder
                    ? `${t("e.g.")} ${activeTool.placeholder}`
                    : t("ASN, IPv4/IPv6, CIDR Prefix, or Country ISO-2")
                }
                className="w-full h-9 rounded-md border border-slate-200 bg-white pl-9 pr-3 font-mono text-xs text-slate-900"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !resource.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-sky-600 px-5 font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {loading ? t("Querying...") : t("Run Query")}
            </button>
          </form>
        </div>
      </div>

      {/* Results Panel */}
      {result && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          {/* Header with Cache Badge & RIPEstat Link */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-sm text-slate-900">{result.tool_name || activeTool.name}</span>
              <span
                className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-700"
                data-no-translate="1"
              >
                {result.resource}
              </span>
              {result.stale ? (
                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                  {t("Stale Cache")}
                </span>
              ) : result.cached ? (
                <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                  {t("Cached")}
                </span>
              ) : (
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                  {t("Live")}
                </span>
              )}
            </div>

            {result.source_url && (
              <a
                href={result.source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {t("Open on RIPEstat")} <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {/* Hijack / MOAS / RPKI / IRR Alert Banners */}
          {Array.isArray(result.alerts) && result.alerts.length > 0 && (
            <div className="space-y-2">
              {result.alerts.map((al, idx) => {
                const st = ripestatAlertStyle(al.level);
                const Icon = st.icon;
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${st.box}`}
                  >
                    <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      {al.title && <div className="font-bold">{al.title}</div>}
                      <div>{al.message || al.detail}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* KPI Summary Cards */}
          {Array.isArray(result.summary) && result.summary.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {result.summary.map((s, idx) => (
                <MetricCard
                  key={`${s.label}-${idx}`}
                  label={t(s.label)}
                  value={s.value}
                  accentClass={ripestatToneClass(s.tone)}
                />
              ))}
            </div>
          )}

          {/* Paginated Data Table */}
          {columns.length > 0 && (
            <div className="space-y-2">
              <PaginationBar
                compact
                total={filteredRows.length}
                page={tablePage}
                pageSize={tablePageSize}
                onPageChange={setTablePage}
                onPageSizeChange={setTablePageSize}
                search={tableSearch}
                onSearchChange={setTableSearch}
                searchPlaceholder="Filter results..."
                rightSlot={
                  result.total_rows > rows.length ? (
                    <span className="text-[11px] text-slate-500">
                      ({rows.length} / {result.total_rows} {t("loaded")})
                    </span>
                  ) : null
                }
              />

              {pagedRows.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-500">
                  {rows.length === 0
                    ? t("No records returned by RIPEstat for this query.")
                    : t("No rows match your search filter.")}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200" data-no-translate="1">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                        {columns.map((col) => (
                          <th key={col.key} className="px-3.5 py-2 font-semibold whitespace-nowrap">
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {pagedRows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          {columns.map((col, cIdx) => {
                            const val = row?.[col.key];
                            const display =
                              val === undefined || val === null || val === ""
                                ? "—"
                                : typeof val === "object"
                                  ? JSON.stringify(val)
                                  : String(val);
                            return (
                              <td
                                key={col.key}
                                className={`px-3.5 py-2 ${
                                  cIdx === 0 ? "font-semibold text-slate-900" : "text-slate-700"
                                } max-w-[320px] break-words`}
                              >
                                {display}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Collapsible Raw JSON */}
          <div className="border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {showRaw ? t("Hide Raw JSON") : t("Show Raw JSON")}
            </button>
            {showRaw && (
              <pre className="mt-3 rounded-lg border border-slate-700 bg-[#0f172a] p-4 font-mono text-xs text-slate-100 whitespace-pre-wrap overflow-x-auto max-h-96">
                {JSON.stringify(result.raw ?? result, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LookingGlassPage() {
  const { t } = useI18n();
  const { swal } = useAlerts();
  const { me } = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();
  const [speedtestEnabled, setSpeedtestEnabled] = useState(true);
  const [ripestatCfg, setRipestatCfg] = useState(null);
  const initialTab = searchParams.get("tab") || "bgp";
  const [tool, setTool] = useState(initialTab);
  const [q, setQ] = useState("");
  const [rpkiAsn, setRpkiAsn] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [activeQueryLabel, setActiveQueryLabel] = useState("");

  const isAuthenticated = Boolean(me?.id || me?.email || getAuthToken());

  useEffect(() => {
    apiGet("/speedtest/config")
      .then((c) => {
        const en = c?.enabled !== false;
        setSpeedtestEnabled(en);
        if (!en && tool === "speedtest") setTool("bgp");
      })
      .catch(() => {});

    apiGet("/ripestat/config")
      .then((c) => setRipestatCfg(c || null))
      .catch(() => setRipestatCfg(null));
  }, []);

  const enabledRipestatTools = useMemo(() => {
    if (!ripestatCfg?.enabled) return [];
    const allTools = Array.isArray(ripestatCfg.tools) ? ripestatCfg.tools : [];
    const enabledList = Array.isArray(ripestatCfg.enabled_tools) ? ripestatCfg.enabled_tools : [];
    if (allTools.length > 0 && enabledList.length > 0) {
      const idSet = new Set(
        enabledList.map((item) => (typeof item === "string" ? item : item?.id)).filter(Boolean)
      );
      return allTools.filter((item) => idSet.has(item.id));
    }
    if (enabledList.length > 0 && typeof enabledList[0] === "object") {
      return enabledList;
    }
    return allTools.filter((item) => Boolean(item.enabled));
  }, [ripestatCfg]);

  const ripestatAvailable = Boolean(
    ripestatCfg?.enabled &&
      enabledRipestatTools.length > 0 &&
      (isAuthenticated || ripestatCfg?.public_enabled)
  );

  useEffect(() => {
    if (ripestatCfg !== null && !ripestatAvailable && tool === "ripestat") {
      setTool("bgp");
    }
  }, [ripestatCfg, ripestatAvailable, tool]);

  useEffect(() => {
    if (!busy) {
      setElapsedMs(0);
      return undefined;
    }
    const started = Date.now();
    setElapsedMs(0);
    const id = setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 100);
    return () => clearInterval(id);
  }, [busy]);

  const visibleTabs = useMemo(() => {
    const base = BASE_TOOL_TABS.filter((tab) => tab.id !== "speedtest" || speedtestEnabled);
    if (ripestatAvailable) {
      return [...base, { id: "ripestat", label: "RIPEstat Intelligence", icon: Radar }];
    }
    return base;
  }, [speedtestEnabled, ripestatAvailable]);

  const run = async (e) => {
    e.preventDefault();
    const trimmedQ = q.trim();
    const cleanAsn = rpkiAsn.trim().replace(/^as/i, "").replace(/[^0-9]/g, "");

    if (tool === "rpki") {
      if (!trimmedQ && !cleanAsn) {
        swal({
          icon: "warning",
          title: t("Prefix or Origin ASN Required"),
          text: t("Enter an IP prefix, an Origin ASN (e.g. 212513), or both to run RPKI ROA validation."),
        });
        return;
      }
    } else if (!trimmedQ) {
      return;
    }

    let rpkiPrefixParam = trimmedQ;
    let rpkiAsnParam = cleanAsn;
    if (tool === "rpki" && !rpkiAsnParam && /^as\d+$/i.test(trimmedQ)) {
      rpkiAsnParam = trimmedQ.replace(/^as/i, "");
      rpkiPrefixParam = "";
    }

    const label =
      tool === "rpki"
        ? [rpkiPrefixParam, rpkiAsnParam ? `AS${rpkiAsnParam}` : ""].filter(Boolean).join(" · ")
        : trimmedQ;
    setActiveQueryLabel(label);
    setBusy(true);
    setRes(null);
    try {
      let data;
      if (tool === "bgp") {
        data = await apiGet(`/looking-glass?q=${encodeURIComponent(trimmedQ)}`);
      } else if (tool === "rpki") {
        const params = new URLSearchParams();
        params.set("prefix", rpkiPrefixParam);
        if (rpkiAsnParam) params.set("asn", rpkiAsnParam);
        data = await apiGet(`/tools/rpki?${params.toString()}`);
      } else if (tool === "rdap") {
        data = await apiGet(`/tools/rdap?q=${encodeURIComponent(trimmedQ)}`);
      } else if (tool === "dns") {
        data = await apiGet(`/tools/dns?target=${encodeURIComponent(trimmedQ)}`);
      } else {
        data = await apiGet(`/tools/cidr?cidr=${encodeURIComponent(trimmedQ)}`);
      }
      setRes(data);
    } catch (ex) {
      swal({ icon: "error", title: t("Query Failed"), text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {busy && <QueryProgressOverlay tool={tool} queryLabel={activeQueryLabel} elapsedMs={elapsedMs} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("lg.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("lg.sub")}</p>
        </div>
        <Link
          to="/lg"
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
        >
          <span>{t("Route Server Looking Glass (/lg)")}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Tool Selector Strip */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-px">
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTool(item.id);
                setRes(null);
                setSearchParams(item.id === "bgp" ? {} : { tab: item.id }, { replace: true });
              }}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 font-semibold border-b-2 transition-colors ${
                active ? "border-sky-600 text-sky-700" : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t(item.label)}
            </button>
          );
        })}
      </div>

      {tool === "speedtest" && speedtestEnabled ? (
        <SpeedTestPanel />
      ) : tool === "ripestat" && ripestatAvailable ? (
        <RipestatIntelligencePanel enabledTools={enabledRipestatTools} />
      ) : (
        <>
          {/* Query Bar */}
          <form onSubmit={run} className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={
                  tool === "bgp" ? t("lg.placeholder") :
                  tool === "rpki" ? t("Prefix (optional for ASN audit, e.g. 192.0.2.0/24)") :
                  tool === "rdap" ? t("IP address or ASN (e.g. AS64512)") :
                  tool === "dns" ? t("Hostname or IP for PTR lookup") : t("CIDR block (e.g. 192.0.2.0/24 or 2001:db8::/48)")
                }
                className="w-full h-9 rounded-md border border-slate-200 bg-white pl-9 pr-3 font-mono"
              />
            </div>
            {tool === "rpki" && (
              <input
                type="text"
                inputMode="numeric"
                value={rpkiAsn}
                onChange={(e) => setRpkiAsn(e.target.value)}
                placeholder={t("Origin ASN (e.g. 212513)")}
                className="w-44 h-9 rounded-md border border-slate-200 bg-white px-3 font-mono"
              />
            )}
            <button type="submit" disabled={busy} className="h-9 rounded-md bg-sky-600 px-5 font-semibold text-white hover:bg-sky-700 disabled:opacity-60">
              {busy ? t("Querying...") : t("btn.query")}
            </button>
          </form>

          {/* BGP Looking Glass Result */}
          {res && tool === "bgp" && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t("Source")}: <strong className="text-slate-900" data-no-translate="1">{res.source}</strong></span>
                  {res.resolved_prefix && (
                    <span data-no-translate="1" className="rounded bg-sky-50 border border-sky-200 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                      Prefix: {res.resolved_prefix}
                    </span>
                  )}
                </div>
                <span className="font-mono" data-no-translate="1">{res.count ?? res.routes?.length ?? 0} live BGP entries</span>
              </div>

              {res.hint && (
                <div className="border-b border-slate-100 bg-amber-50 px-4 py-2.5 text-amber-800">
                  {res.hint}
                </div>
              )}

              {res.routes?.length > 0 ? (
                <table className="w-full text-xs" data-no-translate="1">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="px-4 py-2 font-semibold">{t("Prefix")}</th>
                      <th className="px-4 py-2 font-semibold">{t("Origin / Collector")}</th>
                      <th className="px-4 py-2 font-semibold">{t("Next Hop")}</th>
                      <th className="px-4 py-2 font-semibold">AS-Path</th>
                      <th className="px-4 py-2 font-semibold">{t("Communities")}</th>
                      <th className="px-4 py-2 font-semibold">RPKI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {res.routes.map((r, i) => {
                      const commText = Array.isArray(r.communities)
                        ? r.communities.join(" ")
                        : (r.communities || "—");
                      return (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-semibold text-slate-900 whitespace-nowrap">{r.prefix || res.resolved_prefix || "—"}</td>
                          <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{r.peer || r.collector || "—"}</td>
                          <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{r.next_hop || "—"}</td>
                          <td className="px-4 py-2 text-slate-700">{r.as_path || "—"}</td>
                          <td className="px-4 py-2 text-slate-500 text-[11px] max-w-[220px] truncate" title={commText}>{commText || "—"}</td>
                          <td className="px-4 py-2">
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${rpkiBadge(r.rpki)}`}>
                              {r.rpki || "unknown"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="p-8 text-center text-slate-500">
                  <div className="font-semibold text-slate-700">{t("No BGP routes found for this query.")}</div>
                  <p className="mt-1 text-[11px]">
                    {t("Try an announced IPv4/IPv6 prefix (e.g.")} <code className="font-mono">1.1.1.0/24</code>), {t("an IP address, or an ASN (e.g.")} <code className="font-mono">AS13335</code>).
                  </p>
                </div>
              )}
            </div>
          )}

          {/* RPKI / RDAP / DNS / CIDR Clean Structured Summary Cards + Expandable Raw JSON */}
          {res && tool !== "bgp" && <StructuredToolResult tool={tool} res={res} />}
        </>
      )}
    </div>
  );
}
