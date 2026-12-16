import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Eye,
  Filter,
  Info,
  Loader2,
  Network,
  RefreshCw,
  Router,
  Search,
  Server,
  ShieldAlert,
  Tag,
  Wrench,
  X,
} from "lucide-react";
import { apiGet } from "../lib/api";
import { memberSlug } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import RouterVendorBadge from "../components/RouterVendorBadge";
import MemberBadges from "../components/MemberBadges";
import PaginationBar from "../components/PaginationBar";

function copyTextSafe(text) {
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

function isStateUp(state) {
  const s = String(state || "").trim().toLowerCase();
  return s === "established" || s === "up" || s === "estab";
}

function stateBadgeClass(state) {
  const s = String(state || "").trim().toLowerCase();
  if (s === "established" || s === "up" || s === "estab") {
    return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  }
  if (s === "active" || s === "connect" || s === "opensent" || s === "openconfirm" || s === "configured") {
    return "bg-amber-50 text-amber-800 border border-amber-200";
  }
  return "bg-red-50 text-red-700 border border-red-200";
}

function rpkiBadgeClass(status) {
  const s = String(status || "unknown").toLowerCase();
  if (s === "valid") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "invalid" || s.startsWith("invalid")) return "bg-red-50 text-red-700 border border-red-200";
  return "bg-amber-50 text-amber-800 border border-amber-200";
}

function rpkiLabel(status) {
  const s = String(status || "unknown").toLowerCase();
  if (s === "valid") return "VALID";
  if (s === "invalid" || s.startsWith("invalid")) return "INVALID";
  return "UNKNOWN";
}

function sourceModeMeta(mode) {
  const m = String(mode || "").toLowerCase();
  if (m === "birdseye") {
    return {
      label: "Live Birdseye",
      cls: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    };
  }
  if (m === "mikrotik") {
    return {
      label: "Live MikroTik",
      cls: "bg-sky-50 text-sky-700 border border-sky-200",
    };
  }
  if (m === "ripe_ris") {
    return {
      label: "RIPE NCC RIS",
      cls: "bg-indigo-50 text-indigo-700 border border-indigo-200",
    };
  }
  return {
    label: "Exchange Fabric",
    cls: "bg-slate-100 text-slate-700 border border-slate-200",
  };
}

function communitySeverityClass(severity, category) {
  if (category === "reject" || category === "rtbh" || severity === "danger") {
    return "bg-red-50 text-red-700 border border-red-200";
  }
  if (severity === "warning") {
    return "bg-amber-50 text-amber-800 border border-amber-200";
  }
  if (severity === "success") {
    return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  }
  if (severity === "info") {
    return "bg-sky-50 text-sky-700 border border-sky-200";
  }
  return "bg-slate-100 text-slate-700 border border-slate-200";
}

function formatPortSpeed(mbps) {
  const n = Number(mbps) || 0;
  if (!n) return "—";
  if (n >= 1000) return `${n / 1000}G`;
  return `${n}M`;
}

function normalizePeer(p) {
  const pfxReceived = Number(p.pfx_received ?? p.prefixes_received ?? 0);
  const pfxFiltered = Number(p.pfx_filtered ?? p.prefixes_filtered ?? 0);
  const pfxAccepted = Number(p.pfx_accepted ?? p.prefixes_accepted ?? Math.max(0, pfxReceived - pfxFiltered));
  const pfxExported = Number(p.pfx_exported ?? p.prefixes_exported ?? 0);
  const pfxLimit = Number(p.pfx_limit ?? p.prefix_limit ?? 0);
  return {
    ...p,
    protocol: p.protocol || `pb_as${p.asn || 0}`,
    name: p.description || p.name || p.shortname || `AS${p.asn || 0}`,
    shortname: p.shortname || p.description || p.name || `AS${p.asn || 0}`,
    neighbor_ip: p.neighbor_ip || p.ip || "",
    uptime: p.uptime || p.since || "—",
    pfx_received: pfxReceived,
    pfx_accepted: pfxAccepted,
    pfx_filtered: pfxFiltered,
    pfx_exported: pfxExported,
    pfx_limit: pfxLimit,
    rpki_status: p.rpki_status || "unknown",
  };
}

function RouteDetailsModal({ route, onClose }) {
  const { t } = useI18n();
  const { toast } = useAlerts();
  const [copied, setCopied] = useState(false);

  if (!route) return null;

  const decodedList = Array.isArray(route.communities_decoded) ? route.communities_decoded : [];
  const rawComms = Array.isArray(route.communities)
    ? route.communities
    : decodedList.map((d) => d.raw).filter(Boolean);
  const rejectComms = decodedList.filter((d) => d.category === "reject");
  const rtbhComms = decodedList.filter((d) => d.category === "rtbh");
  const rpkiVal = route.rpki || route.rpki_status || "unknown";
  const isPrimary = Boolean(route.primary || route.best) && !route.filtered;

  const handleCopyComms = () => {
    if (!rawComms.length) return;
    copyTextSafe(rawComms.join(" "));
    setCopied(true);
    toast({ icon: "success", title: t("Copied"), text: `${rawComms.length} BGP communities` });
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-slate-900 break-all" data-no-translate="1">
                {route.prefix}
              </span>
              {route.family && (
                <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                  {route.family}
                </span>
              )}
              {isPrimary ? (
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                  {t("Primary / Best")}
                </span>
              ) : route.filtered ? (
                <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold uppercase text-red-700">
                  {t("Filtered / Rejected")}
                </span>
              ) : (
                <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                  {t("Secondary Path")}
                </span>
              )}
              <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${rpkiBadgeClass(rpkiVal)}`}>
                RPKI: {rpkiLabel(rpkiVal)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500" data-no-translate="1">
              {route.router_name || route.router_id || "Route Server"}
              {route.collector ? ` · ${route.collector}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
            aria-label={t("Close")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Reject Reason Banner */}
          {(route.filtered || rejectComms.length > 0) && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-red-700">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{t("Route Filtered / Rejected by Import Policy")}</span>
              </div>
              {route.filter_reason && (
                <p className="text-xs text-red-700/95 leading-relaxed">{route.filter_reason}</p>
              )}
              {rejectComms.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1" data-no-translate="1">
                  {rejectComms.map((rc, i) => (
                    <span
                      key={`${rc.raw}-${i}`}
                      className="inline-flex items-center gap-1.5 rounded border border-red-200 bg-white px-2 py-0.5 font-mono text-[11px] text-red-700"
                    >
                      <strong>{rc.raw}</strong>
                      <span className="font-sans text-[10px] text-red-600">· {rc.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* RTBH Warning Banner */}
          {rtbhComms.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold text-amber-900">{t("RFC 7999 RTBH Blackhole Active")}</div>
                <div className="text-[11px] text-amber-800">
                  {t("This route carries a blackhole discard community for DDoS mitigation.")}
                </div>
              </div>
            </div>
          )}

          {/* Route Attributes Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Next Hop")}</div>
              <div className="mt-1 font-mono font-semibold text-slate-900 break-all" data-no-translate="1">
                {route.next_hop || "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Origin ASN")}</div>
              <div className="mt-1 font-mono font-semibold text-sky-700" data-no-translate="1">
                {route.origin_asn ? `AS${route.origin_asn}` : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Route Age")}</div>
              <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                {route.age || "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">LOCAL_PREF</div>
              <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                {route.local_pref ?? 100}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">MED</div>
              <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                {route.med ?? 0}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Data Source")}</div>
              <div className="mt-1 font-semibold text-slate-900">{sourceModeMeta(route.source).label}</div>
            </div>
          </div>

          {/* AS Path */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">AS-Path</div>
            <div className="font-mono text-xs font-semibold text-slate-900 break-all" data-no-translate="1">
              {route.as_path || "—"}
            </div>
          </div>

          {/* Decoded BGP Communities */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <Tag className="h-3.5 w-3.5 text-sky-600" />
                <span>
                  {t("Decoded BGP & RFC 8092 Large Communities")} ({decodedList.length})
                </span>
              </div>
              {rawComms.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyComms}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copied ? t("Copied") : t("Copy Tags")}
                </button>
              )}
            </div>

            {decodedList.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-center text-slate-500">
                {t("No BGP communities attached to this route.")}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white overflow-hidden">
                {decodedList.map((c, idx) => (
                  <div key={`${c.raw}-${idx}`} className="flex flex-col sm:flex-row sm:items-start gap-2.5 p-3">
                    <div className="flex items-center gap-1.5 shrink-0" data-no-translate="1">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${communitySeverityClass(
                          c.severity,
                          c.category
                        )}`}
                      >
                        {c.raw}
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                        {c.category || "tag"}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">{c.label}</div>
                      {(c.description || c.detail) && (
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {c.description || c.detail}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PeerDetailsModal({ peer, routerName, onClose, onInspect }) {
  const { t } = useI18n();
  if (!peer) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900" data-no-translate="1">
                {peer.name}
              </span>
              <span className="font-mono font-bold text-sky-700" data-no-translate="1">
                AS{peer.asn}
              </span>
              <MemberBadges isManrs={peer.is_manrs_member} />
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5" data-no-translate="1">
              {routerName} · {peer.protocol}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("BGP State")}</div>
              <div className="mt-1">
                <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 font-semibold ${stateBadgeClass(peer.state)}`}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isStateUp(peer.state) ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {peer.state}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("Session Uptime")}</div>
              <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                {peer.uptime}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("Neighbor IP")}</div>
              <div className="mt-1 font-mono font-semibold text-slate-900 break-all" data-no-translate="1">
                {peer.neighbor_ip || "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("Routing Table")}</div>
              <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">
                {peer.table || "—"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("RPKI Posture")}</div>
              <div className="mt-1">
                <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${rpkiBadgeClass(peer.rpki_status)}`}>
                  {rpkiLabel(peer.rpki_status)}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] uppercase text-slate-500">{t("Port / Router")}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-semibold text-slate-900" data-no-translate="1">
                  {formatPortSpeed(peer.port_speed_mbps)}
                </span>
                <RouterVendorBadge vendor={peer.router_vendor} model={peer.router_model} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center font-mono">
            <div>
              <div className="text-[10px] font-sans text-slate-500">{t("Received")}</div>
              <div className="text-sm font-bold text-slate-900">{peer.pfx_received.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">{t("Accepted")}</div>
              <div className="text-sm font-bold text-emerald-700">{peer.pfx_accepted.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">{t("Filtered")}</div>
              <div className={`text-sm font-bold ${peer.pfx_filtered > 0 ? "text-red-700" : "text-slate-600"}`}>
                {peer.pfx_filtered.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">{t("Limit")}</div>
              <div className="text-sm font-bold text-slate-700">
                {peer.pfx_limit > 0 ? peer.pfx_limit.toLocaleString() : "—"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Link
              to={`/customer/detail/${encodeURIComponent(memberSlug(peer))}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t("View Member Profile")} <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => {
                onClose();
                onInspect(peer);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3.5 py-1.5 font-semibold text-white hover:bg-sky-700"
            >
              <Eye className="h-3.5 w-3.5" /> {t("Inspect Routes")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RouteServerLgPage() {
  const { t } = useI18n();
  const { swal } = useAlerts();
  const navigate = useNavigate();
  const { router: routerParam, routerId: routerIdParam } = useParams();
  const urlRouterId = routerParam || routerIdParam || "";

  // Routers discovery
  const [routers, setRouters] = useState([]);
  const [exchangeMeta, setExchangeMeta] = useState({ shortname: "", asn: 0 });
  const [routersLoading, setRoutersLoading] = useState(true);
  const [routersError, setRoutersError] = useState("");

  // Selected router summary
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");

  // Neighbor table filters & pagination
  const [stateFilter, setStateFilter] = useState("all"); // all | up | down | filtered
  const [peerSearch, setPeerSearch] = useState("");
  const [peerPage, setPeerPage] = useState(1);
  const [peerPageSize, setPeerPageSize] = useState(25);

  // Cross-RS Global Search
  const [globalQuery, setGlobalQuery] = useState("");
  const [globalScope, setGlobalScope] = useState("all");
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalResult, setGlobalResult] = useState(null);

  // Active Peer Route Inspector
  const [inspectedPeer, setInspectedPeer] = useState(null);
  const [routeTab, setRouteTab] = useState("accepted"); // accepted | filtered | all
  const [routeFilter, setRouteFilter] = useState("");
  const [routePage, setRoutePage] = useState(1);
  const [routePageSize, setRoutePageSize] = useState(25);
  const [routesData, setRoutesData] = useState(null);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routesError, setRoutesError] = useState("");
  const routesPanelRef = useRef(null);

  // Modals
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [detailsPeer, setDetailsPeer] = useState(null);

  // 1. Load routers list on mount
  useEffect(() => {
    let mounted = true;
    setRoutersLoading(true);
    setRoutersError("");
    apiGet("/lg/routers")
      .then((res) => {
        if (!mounted) return;
        const list = Array.isArray(res?.routers) ? res.routers : [];
        setRouters(list);
        setExchangeMeta({
          shortname: res?.ixp_shortname || res?.exchange?.shortname || "",
          asn: res?.ixp_asn || res?.exchange?.asn || 0,
        });
      })
      .catch((ex) => {
        if (!mounted) return;
        setRoutersError(ex.message || "Failed to discover Route Servers.");
      })
      .finally(() => {
        if (mounted) setRoutersLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeRouterId = useMemo(() => {
    if (urlRouterId && routers.some((r) => r.id.toLowerCase() === urlRouterId.toLowerCase())) {
      return routers.find((r) => r.id.toLowerCase() === urlRouterId.toLowerCase()).id;
    }
    if (urlRouterId && routers.length === 0) return urlRouterId;
    return routers[0]?.id || "";
  }, [urlRouterId, routers]);

  const activeRouterObj = useMemo(
    () => routers.find((r) => r.id === activeRouterId) || null,
    [routers, activeRouterId]
  );

  // 2. Load summary when activeRouterId changes
  const fetchSummary = useCallback(async (rid) => {
    if (!rid) return;
    setSummaryLoading(true);
    setSummaryError("");
    try {
      const data = await apiGet(`/lg/${encodeURIComponent(rid)}/summary`);
      setSummary(data);
    } catch (ex) {
      setSummary(null);
      setSummaryError(ex.message || "Failed to load router BGP summary.");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeRouterId) return;
    setPeerPage(1);
    setInspectedPeer(null);
    setRoutesData(null);
    fetchSummary(activeRouterId);
  }, [activeRouterId, fetchSummary]);

  // 3. Load peer routes when inspectedPeer or routeTab changes
  const fetchPeerRoutes = useCallback(async (rid, peerObj, tabName) => {
    if (!rid || !peerObj) return;
    setRoutesLoading(true);
    setRoutesError("");
    const target = peerObj.protocol || String(peerObj.asn || "");
    try {
      const data = await apiGet(
        `/lg/${encodeURIComponent(rid)}/protocol/${encodeURIComponent(target)}/routes?tab=${encodeURIComponent(tabName)}`
      );
      setRoutesData(data);
    } catch (ex) {
      setRoutesData(null);
      setRoutesError(ex.message || "Failed to load peer routes.");
    } finally {
      setRoutesLoading(false);
    }
  }, []);

  const handleInspectPeer = (peer, overrideRouterId = null) => {
    const targetRid = overrideRouterId || activeRouterId;
    if (overrideRouterId && overrideRouterId !== activeRouterId) {
      navigate(`/lg/${encodeURIComponent(overrideRouterId)}`);
    }
    const defaultTab = peer.pfx_accepted === 0 && peer.pfx_filtered > 0 ? "filtered" : "accepted";
    setInspectedPeer({ ...peer, _routerId: targetRid });
    setRouteTab(defaultTab);
    setRouteFilter("");
    setRoutePage(1);
    fetchPeerRoutes(targetRid, peer, defaultTab);
    setTimeout(() => {
      routesPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const handleRouteTabChange = (nextTab) => {
    setRouteTab(nextTab);
    setRoutePage(1);
    if (inspectedPeer) {
      fetchPeerRoutes(inspectedPeer._routerId || activeRouterId, inspectedPeer, nextTab);
    }
  };

  // 4. Cross-RS Global Search
  const runGlobalSearch = async (e) => {
    e.preventDefault();
    const cleaned = globalQuery.trim();
    if (!cleaned) return;
    setGlobalLoading(true);
    try {
      const scopeParam = globalScope === "current" && activeRouterId ? activeRouterId : "all";
      const data = await apiGet(
        `/lg/search?q=${encodeURIComponent(cleaned)}&router=${encodeURIComponent(scopeParam)}`
      );
      setGlobalResult(data);
    } catch (ex) {
      swal({ icon: "error", title: t("Search Failed"), text: ex.message });
    } finally {
      setGlobalLoading(false);
    }
  };

  // Normalized peers & totals from summary
  const allPeers = useMemo(() => {
    const raw = summary?.peers || summary?.protocols || [];
    return Array.isArray(raw) ? raw.map(normalizePeer) : [];
  }, [summary]);

  const totals = useMemo(() => {
    const r = summary?.router || {};
    const tObj = summary?.totals || {};
    const total = Number(tObj.total ?? r.peers_total ?? allPeers.length);
    const up = Number(
      tObj.up ?? r.peers_established ?? allPeers.filter((p) => isStateUp(p.state)).length
    );
    const down = Number(tObj.down ?? Math.max(0, total - up));
    const received = Number(
      tObj.received ?? r.total_received ?? allPeers.reduce((acc, p) => acc + p.pfx_received, 0)
    );
    const filtered = Number(
      tObj.filtered ?? r.total_filtered ?? allPeers.reduce((acc, p) => acc + p.pfx_filtered, 0)
    );
    const exported = Number(
      tObj.exported ?? allPeers.reduce((acc, p) => acc + p.pfx_exported, 0)
    );
    return { total, up, down, received, exported, filtered };
  }, [summary, allPeers]);

  const filteredPeers = useMemo(() => {
    const ql = peerSearch.trim().toLowerCase();
    return allPeers.filter((p) => {
      if (stateFilter === "up" && !isStateUp(p.state)) return false;
      if (stateFilter === "down" && isStateUp(p.state)) return false;
      if (stateFilter === "filtered" && p.pfx_filtered <= 0) return false;
      if (!ql) return true;
      const hay = `${p.name} ${p.shortname} as${p.asn} ${p.asn} ${p.neighbor_ip} ${p.protocol} ${p.router_vendor || ""} ${p.router_model || ""}`.toLowerCase();
      return hay.includes(ql);
    });
  }, [allPeers, stateFilter, peerSearch]);

  const pagedPeers = useMemo(() => {
    const start = (peerPage - 1) * peerPageSize;
    return filteredPeers.slice(start, start + peerPageSize);
  }, [filteredPeers, peerPage, peerPageSize]);

  // Inspected routes filtering & pagination
  const rawRoutes = useMemo(
    () => (Array.isArray(routesData?.routes) ? routesData.routes : []),
    [routesData]
  );

  const filteredRoutes = useMemo(() => {
    const ql = routeFilter.trim().toLowerCase();
    if (!ql) return rawRoutes;
    const qlTag = ql.replace(/^#/, "");
    return rawRoutes.filter((rt) => {
      if (String(rt.prefix || "").toLowerCase().includes(ql)) return true;
      if (String(rt.next_hop || "").toLowerCase().includes(ql)) return true;
      if (String(rt.as_path || "").toLowerCase().includes(ql)) return true;
      if (String(rt.rpki || rt.rpki_status || "").toLowerCase().includes(ql)) return true;
      if (String(rt.filter_reason || "").toLowerCase().includes(ql)) return true;
      if ((rt.communities || []).some((c) => String(c).toLowerCase().includes(qlTag))) return true;
      if (
        (rt.communities_decoded || []).some((d) =>
          String(d.label || "").toLowerCase().includes(ql)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [rawRoutes, routeFilter]);

  const pagedRoutes = useMemo(() => {
    const start = (routePage - 1) * routePageSize;
    return filteredRoutes.slice(start, start + routePageSize);
  }, [filteredRoutes, routePage, routePageSize]);

  const routeCounts = useMemo(() => {
    const c = routesData?.counts || {};
    return {
      accepted: Number(c.accepted ?? routesData?.accepted_count ?? 0),
      filtered: Number(c.filtered ?? routesData?.filtered_count ?? 0),
      all: Number(c.all ?? routesData?.total ?? rawRoutes.length),
    };
  }, [routesData, rawRoutes.length]);

  const routerMeta = summary?.router || activeRouterObj || {};
  const statusMeta = summary?.status || {};
  const srcBadge = sourceModeMeta(
    routerMeta.source || statusMeta.source_mode || activeRouterObj?.source_mode
  );
  const daemonText =
    routerMeta.daemon_version || statusMeta.version || activeRouterObj?.daemon || "Route Server";
  const routerIdText = routerMeta.router_id || statusMeta.router_id || activeRouterObj?.router_id || "—";
  const peeringIpText = activeRouterObj?.ip || routerMeta.ip || routerIdText;
  const routerUptime = routerMeta.uptime || statusMeta.uptime || "—";

  return (
    <div className="space-y-5 text-xs">
      {/* Top Page Header & Quick Links */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">
              {t("Route Server Looking Glass")}
            </h1>
            {exchangeMeta.asn > 0 && (
              <span
                className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-700"
                data-no-translate="1"
              >
                AS{exchangeMeta.asn}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {t("Multi-router BGP neighbor state, accepted & filtered route tables, and RFC 8092 community inspection.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/looking-glass"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Wrench className="h-3.5 w-3.5 text-sky-600" />
            {t("Network Tools & Speed Test")}
          </Link>
          <Link
            to="/statistics/ixp"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
            {t("4-Tier Statistics")}
          </Link>
        </div>
      </div>

      {/* Router Selector Pills + Cross-RS Global Search */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {routersLoading ? (
            <div className="inline-flex items-center gap-2 text-slate-500 py-1">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t("Discovering Route Servers...")}</span>
            </div>
          ) : routersError ? (
            <div className="text-red-700 font-medium">{routersError}</div>
          ) : (
            routers.map((r) => {
              const active = r.id === activeRouterId;
              const online = String(r.status || "online").toLowerCase() === "online";
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate(`/lg/${encodeURIComponent(r.id)}`)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                    active
                      ? "border-sky-600 bg-sky-600 text-white shadow-sm"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:border-slate-300"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      online ? (active ? "bg-emerald-300" : "bg-emerald-500") : "bg-amber-400"
                    }`}
                  />
                  <span data-no-translate="1">{r.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-white border border-slate-200 text-slate-600"
                    }`}
                    data-no-translate="1"
                  >
                    {r.peers_up ?? 0}/{r.peers_total ?? 0}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Cross-RS Quick Search Input */}
        <form onSubmit={runGlobalSearch} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder={t(
                "Search prefix (1.1.1.0/24), ASN (AS212513), community (#65535:666), or peer name..."
              )}
              className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-9 pr-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <select
            value={globalScope}
            onChange={(e) => setGlobalScope(e.target.value)}
            aria-label={t("Search Scope")}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
          >
            <option value="all">{t("All Route Servers")}</option>
            {activeRouterObj && (
              <option value="current">
                {t("Only")} {activeRouterObj.name}
              </option>
            )}
          </select>

          <button
            type="submit"
            disabled={globalLoading || !globalQuery.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-4 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {globalLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            {t("Search")}
          </button>

          {globalResult && (
            <button
              type="button"
              onClick={() => {
                setGlobalResult(null);
                setGlobalQuery("");
              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" /> {t("Clear")}
            </button>
          )}
        </form>
      </div>

      {/* Expandable Cross-RS Search Results Panel */}
      {globalResult && (
        <div className="rounded-xl border border-sky-200 bg-white overflow-hidden shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-sky-50/70 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-900">{t("Cross-RS Search Results")}</span>
              <span className="rounded border border-sky-200 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-sky-700" data-no-translate="1">
                {globalResult.query}
              </span>
              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                {globalResult.query_type}
              </span>
              <span className="text-[11px] text-slate-600">
                {globalResult.counts?.peers ?? (globalResult.peers || []).length} {t("peers")} ·{" "}
                {globalResult.counts?.routes ?? (globalResult.routes || []).length} {t("routes")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGlobalResult(null)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3 w-3" /> {t("Clear")}
            </button>
          </div>

          <div className="p-4 space-y-4">
            {/* Decoded Community Card if searched by community */}
            {globalResult.decoded_community && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-xs font-bold ${communitySeverityClass(
                        globalResult.decoded_community.severity,
                        globalResult.decoded_community.category
                      )}`}
                      data-no-translate="1"
                    >
                      {globalResult.decoded_community.raw}
                    </span>
                    <span className="font-bold text-slate-900">{globalResult.decoded_community.label}</span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {globalResult.decoded_community.description || globalResult.decoded_community.detail}
                  </p>
                </div>
                <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600 self-start sm:self-center">
                  {globalResult.decoded_community.category}
                </span>
              </div>
            )}

            {/* Matched Peers */}
            {(globalResult.peers || []).length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-800">
                  {t("Matching BGP Peers")} ({globalResult.peers.length})
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                        <th className="px-3 py-2 font-semibold">{t("Router")}</th>
                        <th className="px-3 py-2 font-semibold">{t("Peer")}</th>
                        <th className="px-3 py-2 font-semibold">ASN</th>
                        <th className="px-3 py-2 font-semibold">{t("Peer IP")}</th>
                        <th className="px-3 py-2 font-semibold">{t("State")}</th>
                        <th className="px-3 py-2 font-semibold text-right">{t("Action")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {globalResult.peers.slice(0, 20).map((rawP, idx) => {
                        const p = normalizePeer(rawP);
                        return (
                          <tr key={`${rawP.router_id}-${p.asn}-${idx}`} className="hover:bg-slate-50">
                            <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600" data-no-translate="1">
                              {rawP.router_name || rawP.router_id}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Link
                                  to={`/customer/detail/${encodeURIComponent(memberSlug(p))}`}
                                  className="font-semibold text-slate-900 hover:text-sky-700 hover:underline"
                                  data-no-translate="1"
                                >
                                  {p.shortname}
                                </Link>
                                <RouterVendorBadge vendor={p.router_vendor} model={p.router_model} compact />
                                <MemberBadges isManrs={p.is_manrs_member} />
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-sky-700 whitespace-nowrap" data-no-translate="1">
                              AS{p.asn}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap" data-no-translate="1">
                              {p.neighbor_ip || "—"}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${stateBadgeClass(p.state)}`}>
                                {p.state}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleInspectPeer(p, rawP.router_id)}
                                className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                              >
                                <Eye className="h-3 w-3" /> {t("Inspect Routes")}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Matched Routes */}
            {(globalResult.routes || []).length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-800">
                  {t("Matching BGP Routes")} ({globalResult.routes.length})
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                        <th className="px-3 py-2 font-semibold">{t("Router / Collector")}</th>
                        <th className="px-3 py-2 font-semibold">{t("Prefix")}</th>
                        <th className="px-3 py-2 font-semibold">{t("Next Hop")}</th>
                        <th className="px-3 py-2 font-semibold">AS-Path</th>
                        <th className="px-3 py-2 font-semibold">RPKI</th>
                        <th className="px-3 py-2 font-semibold text-right">{t("Details")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {globalResult.routes.slice(0, 25).map((rt, idx) => (
                        <tr
                          key={`${rt.prefix}-${idx}`}
                          onClick={() => setSelectedRoute(rt)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="px-3 py-2 font-sans text-[11px] text-slate-600 whitespace-nowrap" data-no-translate="1">
                            {rt.router_name || rt.router_id}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap" data-no-translate="1">
                            <div className="flex items-center gap-1.5">
                              <span>{rt.prefix}</span>
                              {rt.filtered && (
                                <span className="rounded bg-red-50 border border-red-200 px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase text-red-700">
                                  {t("Filtered")}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap" data-no-translate="1">
                            {rt.next_hop || "—"}
                          </td>
                          <td className="px-3 py-2 text-slate-700 max-w-[220px] truncate" title={rt.as_path} data-no-translate="1">
                            {rt.as_path || "—"}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${rpkiBadgeClass(rt.rpki || rt.rpki_status)}`}>
                              {rpkiLabel(rt.rpki || rt.rpki_status)}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedRoute(rt);
                              }}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 font-sans text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {t("Inspect")}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(globalResult.peers || []).length === 0 &&
              (globalResult.routes || []).length === 0 &&
              !globalResult.decoded_community && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-500">
                  {t("No matching peers or routes found across the selected Route Servers.")}
                </div>
              )}
          </div>
        </div>
      )}

      {/* Router Daemon Status Banner */}
      {activeRouterId && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg border border-sky-200 bg-sky-50 flex items-center justify-center text-sky-700 shrink-0">
                <Router className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900" data-no-translate="1">
                    {routerMeta.name || activeRouterId}
                  </span>
                  {routerMeta.afi && (
                    <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700">
                      {routerMeta.afi}
                    </span>
                  )}
                  <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${srcBadge.cls}`}>
                    {srcBadge.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 mt-0.5" data-no-translate="1">
                  <span>{daemonText}</span>
                  <span>
                    Router ID: <strong className="font-mono text-slate-700">{routerIdText}</strong>
                  </span>
                  {peeringIpText && peeringIpText !== routerIdText && (
                    <span>
                      Peering IP: <strong className="font-mono text-slate-700">{peeringIpText}</strong>
                    </span>
                  )}
                  {routerUptime && routerUptime !== "—" && (
                    <span>
                      Uptime: <strong className="font-mono text-slate-700">{routerUptime}</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={summaryLoading}
              onClick={() => {
                fetchSummary(activeRouterId);
                if (inspectedPeer) {
                  fetchPeerRoutes(inspectedPeer._routerId || activeRouterId, inspectedPeer, routeTab);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${summaryLoading ? "animate-spin" : ""}`} />
              {t("Refresh")}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Peers Up / Total")}</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-slate-900" data-no-translate="1">
                <span className="text-emerald-700">{totals.up}</span>
                <span className="text-slate-400"> / </span>
                <span>{totals.total}</span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Received Prefixes")}</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-slate-900" data-no-translate="1">
                {totals.received.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Exported Prefixes")}</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-sky-700" data-no-translate="1">
                {totals.exported.toLocaleString()}
              </div>
            </div>
            <div
              className={`rounded-lg border px-3 py-2.5 ${
                totals.filtered > 0
                  ? "border-amber-200 bg-amber-50"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("Filtered Prefixes")}</div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold ${
                  totals.filtered > 0 ? "text-amber-800" : "text-slate-700"
                }`}
                data-no-translate="1"
              >
                {totals.filtered.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Peer Routes Inspector Panel */}
      {inspectedPeer && (
        <div
          ref={routesPanelRef}
          className="rounded-xl border border-sky-300 bg-white shadow-sm overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-sky-50/70 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Network className="h-4 w-4 text-sky-700 shrink-0" />
              <span className="font-bold text-sm text-slate-900" data-no-translate="1">
                {inspectedPeer.shortname}
              </span>
              <span className="font-mono font-bold text-sky-700" data-no-translate="1">
                AS{inspectedPeer.asn}
              </span>
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600" data-no-translate="1">
                {inspectedPeer.protocol}
              </span>
              {inspectedPeer.neighbor_ip && (
                <span className="font-mono text-[11px] text-slate-500" data-no-translate="1">
                  ({inspectedPeer.neighbor_ip})
                </span>
              )}
              <RouterVendorBadge vendor={inspectedPeer.router_vendor} model={inspectedPeer.router_model} />
              <MemberBadges isManrs={inspectedPeer.is_manrs_member} />
              {routesData?.source && (
                <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${sourceModeMeta(routesData.source).cls}`}>
                  {sourceModeMeta(routesData.source).label}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={routesLoading}
                onClick={() =>
                  fetchPeerRoutes(inspectedPeer._routerId || activeRouterId, inspectedPeer, routeTab)
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3 w-3 ${routesLoading ? "animate-spin" : ""}`} />
                {t("Refresh")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectedPeer(null);
                  setRoutesData(null);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-3 w-3" /> {t("Close")}
              </button>
            </div>
          </div>

          {/* Accepted / Filtered / All Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "accepted", label: t("Accepted"), count: routeCounts.accepted, tone: "emerald" },
                { id: "filtered", label: t("Filtered / Rejected"), count: routeCounts.filtered, tone: "red" },
                { id: "all", label: t("All Routes"), count: routeCounts.all, tone: "slate" },
              ].map((tabItem) => {
                const isActive = routeTab === tabItem.id;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => handleRouteTabChange(tabItem.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span>{tabItem.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        isActive
                          ? "bg-white/20 text-white"
                          : tabItem.tone === "red" && tabItem.count > 0
                            ? "bg-red-50 text-red-700 border border-red-200"
                            : "bg-slate-100 text-slate-600"
                      }`}
                      data-no-translate="1"
                    >
                      {tabItem.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {routesData?.peer?.irr_as_set && (
              <div className="text-[11px] text-slate-500 font-mono" data-no-translate="1">
                IRR: <strong className="text-slate-700">{routesData.peer.irr_as_set}</strong>
              </div>
            )}
          </div>

          <div className="p-4 space-y-3">
            <PaginationBar
              compact
              total={filteredRoutes.length}
              page={routePage}
              pageSize={routePageSize}
              onPageChange={setRoutePage}
              onPageSizeChange={setRoutePageSize}
              search={routeFilter}
              onSearchChange={setRouteFilter}
              searchPlaceholder="Filter prefix, AS-Path, RPKI, or community..."
            />

            {routesLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                <span>{t("Loading live BGP routes...")}</span>
              </div>
            ) : routesError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
                {routesError}
              </div>
            ) : pagedRoutes.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center text-slate-500">
                {routeTab === "filtered"
                  ? t("No filtered or rejected routes for this peer — clean routing hygiene!")
                  : t("No routes match the current tab and filter.")}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                      <th className="px-3.5 py-2 font-semibold">{t("Prefix")}</th>
                      <th className="px-3.5 py-2 font-semibold">{t("Next Hop")}</th>
                      <th className="px-3.5 py-2 font-semibold">AS-Path</th>
                      <th className="px-3.5 py-2 font-semibold">RPKI</th>
                      <th className="px-3.5 py-2 font-semibold">{t("Communities & Policy")}</th>
                      <th className="px-3.5 py-2 font-semibold text-right">{t("Details")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedRoutes.map((rt, idx) => {
                      const decoded = Array.isArray(rt.communities_decoded) ? rt.communities_decoded : [];
                      const lcCount = decoded.filter((d) => d.type === "large" || String(d.raw).split(":").length === 3).length;
                      const rejectItem = decoded.find((d) => d.category === "reject");
                      const rtbhItem = decoded.find((d) => d.category === "rtbh");
                      const rpkiVal = rt.rpki || rt.rpki_status || "unknown";
                      const isBest = Boolean(rt.primary || rt.best) && !rt.filtered;
                      return (
                        <tr
                          key={`${rt.prefix}-${rt.next_hop}-${idx}`}
                          onClick={() => setSelectedRoute(rt)}
                          className={`hover:bg-slate-50 cursor-pointer ${rt.filtered ? "bg-red-50/30" : ""}`}
                        >
                          <td className="px-3.5 py-2 font-mono whitespace-nowrap" data-no-translate="1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-900">{rt.prefix}</span>
                              {isBest && (
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase text-emerald-700">
                                  BEST
                                </span>
                              )}
                              {rt.filtered && (
                                <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase text-red-700">
                                  FILTERED
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-2 font-mono text-slate-600 whitespace-nowrap" data-no-translate="1">
                            {rt.next_hop || "—"}
                          </td>
                          <td
                            className="px-3.5 py-2 font-mono text-slate-700 max-w-[200px] truncate"
                            title={rt.as_path}
                            data-no-translate="1"
                          >
                            {rt.as_path || "—"}
                          </td>
                          <td className="px-3.5 py-2 whitespace-nowrap">
                            <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${rpkiBadgeClass(rpkiVal)}`}>
                              {rpkiLabel(rpkiVal)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2">
                            <div className="flex flex-wrap items-center gap-1" data-no-translate="1">
                              {rejectItem && (
                                <span
                                  className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700"
                                  title={rejectItem.description || rejectItem.label}
                                >
                                  {rejectItem.label}
                                </span>
                              )}
                              {!rejectItem && rt.filtered && rt.filter_reason && (
                                <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700 max-w-[220px] truncate">
                                  {rt.filter_reason}
                                </span>
                              )}
                              {rtbhItem && (
                                <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-700">
                                  RTBH
                                </span>
                              )}
                              {lcCount > 0 && (
                                <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700">
                                  LC:{lcCount}
                                </span>
                              )}
                              {decoded.length > 0 && lcCount === 0 && !rejectItem && !rtbhItem && (
                                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                  {decoded.length} tags
                                </span>
                              )}
                              {decoded.length === 0 && !rt.filtered && (
                                <span className="text-slate-400">—</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedRoute(rt);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Info className="h-3 w-3 text-sky-600" /> {t("Route Details")}
                            </button>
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
      )}

      {/* BGP Neighbor / Protocol Summary Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-slate-600" />
            <span className="font-bold text-slate-900">
              {t("BGP Neighbors / Protocols")} ({filteredPeers.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: "all", label: t("All") },
              { id: "up", label: t("Up") },
              { id: "down", label: t("Down") },
              { id: "filtered", label: t("Filtered > 0") },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStateFilter(f.id);
                  setPeerPage(1);
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  stateFilter === f.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {f.id === "filtered" && <Filter className="h-3 w-3" />}
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-4 pt-2">
          <PaginationBar
            compact
            total={filteredPeers.length}
            page={peerPage}
            pageSize={peerPageSize}
            onPageChange={setPeerPage}
            onPageSizeChange={setPeerPageSize}
            search={peerSearch}
            onSearchChange={setPeerSearch}
            searchPlaceholder="Filter neighbor, ASN, IP, vendor..."
          />
        </div>

        {summaryLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
            <span>{t("Loading live BGP sessions...")}</span>
          </div>
        ) : summaryError ? (
          <div className="p-6 text-center text-red-700">{summaryError}</div>
        ) : pagedPeers.length === 0 ? (
          <div className="p-10 text-center text-slate-500">
            {allPeers.length === 0
              ? t("No BGP neighbors configured on this Route Server yet.")
              : t("No BGP neighbors match the current filter.")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50/70 text-left text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">{t("Neighbor / Peer")}</th>
                  <th className="px-3 py-2.5 font-semibold">ASN</th>
                  <th className="px-3 py-2.5 font-semibold">{t("Peer IP")}</th>
                  <th className="px-3 py-2.5 font-semibold">RPKI</th>
                  <th className="px-3 py-2.5 font-semibold">{t("State")}</th>
                  <th className="px-3 py-2.5 font-semibold text-right">{t("Pfx Limit")}</th>
                  <th className="px-3 py-2.5 font-semibold text-right">{t("Rx / Tx / Flt")}</th>
                  <th className="px-4 py-2.5 font-semibold text-right">{t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedPeers.map((p, idx) => {
                  const isSelected =
                    inspectedPeer &&
                    inspectedPeer.protocol === p.protocol &&
                    inspectedPeer.asn === p.asn;
                  const up = isStateUp(p.state);
                  return (
                    <tr
                      key={`${p.protocol}-${p.asn}-${idx}`}
                      className={`hover:bg-slate-50 transition-colors ${isSelected ? "bg-sky-50/60" : ""}`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/customer/detail/${encodeURIComponent(memberSlug(p))}`}
                            className="font-semibold text-slate-900 hover:text-sky-700 hover:underline"
                            data-no-translate="1"
                          >
                            {p.shortname}
                          </Link>
                          <RouterVendorBadge vendor={p.router_vendor} model={p.router_model} compact />
                          <MemberBadges isManrs={p.is_manrs_member} />
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5" data-no-translate="1">
                          {p.protocol}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 font-mono font-bold text-sky-700 whitespace-nowrap" data-no-translate="1">
                        AS{p.asn}
                      </td>

                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap" data-no-translate="1">
                        {p.neighbor_ip || "—"}
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${rpkiBadgeClass(p.rpki_status)}`}>
                          {rpkiLabel(p.rpki_status)}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold ${stateBadgeClass(p.state)}`}>
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              up ? "bg-emerald-500" : "bg-amber-500"
                            }`}
                          />
                          {p.state}
                        </span>
                        {p.uptime && p.uptime !== "—" && (
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5" data-no-translate="1">
                            {p.uptime}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap" data-no-translate="1">
                        {p.pfx_limit > 0 ? p.pfx_limit.toLocaleString() : "—"}
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap" data-no-translate="1">
                        <span className="font-semibold text-slate-900" title={t("Received")}>
                          {p.pfx_received.toLocaleString()}
                        </span>
                        <span className="text-slate-400"> / </span>
                        <span className="text-sky-700" title={t("Exported")}>
                          {p.pfx_exported.toLocaleString()}
                        </span>
                        <span className="text-slate-400"> / </span>
                        {p.pfx_filtered > 0 ? (
                          <span
                            className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-bold text-red-700"
                            title={t("Filtered / Rejected")}
                          >
                            {p.pfx_filtered.toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>

                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleInspectPeer(p)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              isSelected
                                ? "border-sky-600 bg-sky-600 text-white"
                                : "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                            }`}
                          >
                            <Eye className="h-3 w-3" /> {t("Inspect Routes")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailsPeer(p)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            title={t("Peer Session Details")}
                          >
                            <Activity className="h-3 w-3" /> {t("Details")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      <RouteDetailsModal route={selectedRoute} onClose={() => setSelectedRoute(null)} />
      <PeerDetailsModal
        peer={detailsPeer}
        routerName={routerMeta.name || activeRouterId}
        onClose={() => setDetailsPeer(null)}
        onInspect={(peer) => handleInspectPeer(peer)}
      />
    </div>
  );
}
