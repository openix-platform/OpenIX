import React, { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Check, Copy, Download, FileCode2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { apiGet, getAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import MemberBadges from "../components/MemberBadges";

const RS_VENDORS = [
  { id: "bird2", label: "BIRD 2 (bird.conf)", filename: "bird.conf" },
  { id: "mikrotik", label: "MikroTik RouterOS v7 (.rsc)", filename: "openix-rs.rsc" },
  { id: "frr", label: "FRRouting (frr.conf)", filename: "frr.conf" },
];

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

export default function RouteServersPage() {
  const { t } = useI18n();
  const { toast } = useAlerts();
  const { me } = useOutletContext() || {};
  const isAdmin = me?.role === "admin" || me?.role === "staff";
  const [data, setData] = useState(null);

  const [showExport, setShowExport] = useState(false);
  const [vendor, setVendor] = useState("bird2");
  const [cfgLoading, setCfgLoading] = useState(false);
  const [cfgError, setCfgError] = useState("");
  const [cfgText, setCfgText] = useState("");
  const [cfgFilename, setCfgFilename] = useState("bird.conf");
  const [cfgMeta, setCfgMeta] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    apiGet("/route-servers").then(setData).catch(() => {});
  }, []);

  const fetchExportConfig = useCallback(async (selectedVendor) => {
    setCfgLoading(true);
    setCfgError("");
    const vInfo = RS_VENDORS.find((v) => v.id === selectedVendor) || RS_VENDORS[0];
    setCfgFilename(vInfo.filename);
    try {
      const token = getAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/v1/route-servers/export-config?vendor=${encodeURIComponent(selectedVendor)}`, {
        headers,
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.detail) msg = typeof errJson.detail === "string" ? errJson.detail : msg;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("application/json")) {
        const json = await res.json();
        setCfgText(json.config ?? json.content ?? json.text ?? "");
        setCfgFilename(json.filename || vInfo.filename);
        setCfgMeta({
          client_count: json.client_count ?? json.clients ?? json.sessions_count ?? null,
          generated_at: json.generated_at || null,
        });
      } else {
        const text = await res.text();
        setCfgText(text);
        setCfgMeta(null);
      }
    } catch (ex) {
      setCfgText("");
      setCfgError(ex.message || "Failed to generate Route Server configuration.");
    } finally {
      setCfgLoading(false);
    }
  }, []);

  const openExportModal = () => {
    setShowExport(true);
    fetchExportConfig(vendor);
  };

  const handleSelectVendor = (nextVendor) => {
    setVendor(nextVendor);
    fetchExportConfig(nextVendor);
  };

  const handleCopy = () => {
    if (!cfgText) return;
    copyTextSafe(cfgText);
    setCopied(true);
    toast({ icon: "success", title: t("btn.copied"), text: cfgFilename });
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!cfgText) return;
    const blob = new Blob([cfgText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = cfgFilename || "bird.conf";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast({ icon: "success", title: t("btn.download"), text: cfgFilename });
  };

  if (!data) return <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("rs.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("rs.sub")}</p>
        </div>
        <button
          type="button"
          onClick={openExportModal}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <FileCode2 className="h-4 w-4" /> Export Full RS Config
        </button>
      </div>

      {data.route_servers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-600 space-y-2">
          <div className="font-semibold text-slate-900">No Route Servers Configured Yet</div>
          <p>{isAdmin ? "Define Route Server IPv4/IPv6 addresses and optional Birdseye API URL under Settings." : "Route server information will appear here once published by NOC."}</p>
          {isAdmin && <Link to="/admin/settings" className="inline-block rounded-md bg-sky-600 px-4 py-1.5 font-semibold text-white hover:bg-sky-700">Configure Route Servers →</Link>}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.route_servers.map((rs) => (
            <div key={rs.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  <div>
                    <div className="font-mono text-sm font-bold text-slate-900" data-no-translate="1">{rs.name}</div>
                    <div className="text-[11px] text-slate-500" data-no-translate="1">AS{rs.asn} · {rs.birdseye_url || "RIPE NCC RIS Mode"}</div>
                  </div>
                </div>
                <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-700">
                  {rs.sessions_total} CLIENTS
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-slate-50 rounded-lg border border-slate-200 p-3" data-no-translate="1">
                <div><span className="text-slate-500">IPv4:</span> {rs.ipv4}</div>
                <div><span className="text-slate-500">IPv6:</span> {rs.ipv6}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs flex items-center justify-between">
          <span className="font-bold text-slate-800">Route Server Client Members ({data.sessions.length})</span>
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="px-4 py-2.5 font-semibold">ASN / Member</th>
              <th className="px-4 py-2.5 font-semibold">Peer IPv4 / IPv6</th>
              <th className="px-4 py-2.5 font-semibold">IRR AS-SET</th>
              <th className="px-4 py-2.5 font-semibold">Max Prefix (v4 / v6)</th>
              <th className="px-4 py-2.5 font-semibold">RPKI</th>
              <th className="px-4 py-2.5 font-semibold text-right">BGP State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {data.sessions.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">No Route Server client members added yet.</td></tr>
            ) : (
              data.sessions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link to={`/members/${s.id}`} className="font-bold text-sky-700 hover:underline" data-no-translate="1">AS{s.asn}</Link>
                      <span className="font-sans text-slate-700" data-no-translate="1">{s.shortname}</span>
                      <MemberBadges isManrs={s.is_manrs_member} isEuroix={s.is_euroix_member} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[11px]" data-no-translate="1">
                    <div>{s.ipv4 || "—"}</div>
                    <div className="text-slate-400">{s.ipv6 || "—"}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600" data-no-translate="1">{s.irr_as_set || "—"}</td>
                  <td className="px-4 py-2.5" data-no-translate="1">{s.max_prefix_v4} / {s.max_prefix_v6}</td>
                  <td className="px-4 py-2.5">
                    <span className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                      s.rpki_status === "valid"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : s.rpki_status === "invalid"
                        ? "bg-red-50 text-red-700 border border-red-200"
                        : s.rpki_status === "not-found"
                        ? "bg-amber-50 text-amber-800 border border-amber-200"
                        : "bg-slate-100 text-slate-600 border border-slate-200"
                    }`}>
                      {(s.rpki_status || "not-found").toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-700 font-semibold">{s.bgp_state || "Configured"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Export Full Route Server Config Modal */}
      {showExport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3.5 text-xs max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Export Full Route Server Config</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Production-ready Route Server configuration including RPKI ROA filtering, bogon checks, and all active RS clients.
                </p>
              </div>
              <button type="button" onClick={() => setShowExport(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap gap-1.5">
                {RS_VENDORS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    disabled={cfgLoading}
                    onClick={() => handleSelectVendor(v.id)}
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

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cfgLoading}
                  onClick={() => fetchExportConfig(vendor)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  title="Regenerate"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${cfgLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  disabled={!cfgText || cfgLoading}
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? t("btn.copied") : t("btn.copy")}
                </button>
                <button
                  type="button"
                  disabled={!cfgText || cfgLoading}
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" /> {t("btn.download")}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 px-1" data-no-translate="1">
              <span>File: <b className="text-slate-800">{cfgFilename}</b></span>
              {cfgMeta?.client_count !== null && cfgMeta?.client_count !== undefined && (
                <span>Clients: <b className="text-slate-800">{cfgMeta.client_count}</b></span>
              )}
            </div>

            {cfgError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
                {cfgError}
              </div>
            ) : cfgLoading ? (
              <div className="flex-1 min-h-[260px] flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                {t("common.loading")}
              </div>
            ) : (
              <pre
                data-no-translate="1"
                className="flex-1 min-h-[280px] overflow-auto rounded-lg border border-slate-700 bg-[#0f172a] text-slate-100 p-4 text-xs font-mono leading-relaxed whitespace-pre"
              >
                {cfgText || "# No configuration generated."}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
