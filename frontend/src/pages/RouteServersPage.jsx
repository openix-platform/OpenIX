import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Info,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Terminal,
  X,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { memberSlug } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";

const RS_VENDORS = [
  { id: "bird2", label: "BIRD 2 (bird.conf)", filename: "bird.conf" },
  { id: "mikrotik", label: "MikroTik RouterOS v7 (.rsc)", filename: "openix-rs.rsc" },
  { id: "frr", label: "FRRouting (frr.conf)", filename: "frr.conf" },
];

const BUILDER_VENDORS = [
  { id: "bird2", label: "BIRD 2" },
  { id: "frr", label: "FRRouting" },
  { id: "mikrotik", label: "MikroTik RouterOS v7" },
  { id: "cisco", label: "Cisco IOS-XR" },
  { id: "juniper", label: "Juniper Junos" },
];

const BUILDER_ACTIONS = [
  { id: "announce", label: "Announce to Peer", needsPeer: true },
  { id: "block", label: "Do Not Announce (Block)", needsPeer: true },
  { id: "prepend1", label: "Prepend 1x", needsPeer: true },
  { id: "prepend2", label: "Prepend 2x", needsPeer: true },
  { id: "prepend3", label: "Prepend 3x", needsPeer: true },
  { id: "rtbh", label: "RTBH Blackhole (RFC 7999)", needsPeer: false },
  { id: "gshut", label: "Graceful Shutdown (RFC 8326)", needsPeer: false },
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

function severityPillClass(severity, category) {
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

function warningBoxClass(severity) {
  const s = String(severity || "info").toLowerCase();
  if (s === "danger" || s === "error") {
    return { cls: "border-red-200 bg-red-50 text-red-800", icon: AlertCircle };
  }
  if (s === "warning") {
    return { cls: "border-amber-200 bg-amber-50 text-amber-900", icon: AlertTriangle };
  }
  return { cls: "border-sky-200 bg-sky-50 text-sky-900", icon: Info };
}

function CommunitiesBuilderTab({ sessions }) {
  const { t } = useI18n();
  const { toast } = useAlerts();

  // Catalog state
  const [catalog, setCatalog] = useState(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogSectionId, setCatalogSectionId] = useState("operational");

  // 5-Vendor Snippet Generator state
  const [builderVendor, setBuilderVendor] = useState("bird2");
  const [builderAction, setBuilderAction] = useState("announce");
  const [builderPeerAsn, setBuilderPeerAsn] = useState("");
  const [builderPrefix, setBuilderPrefix] = useState("");
  const [snippetData, setSnippetData] = useState(null);
  const [snippetLoading, setSnippetLoading] = useState(false);
  const [snippetError, setSnippetError] = useState("");
  const [snippetCopied, setSnippetCopied] = useState(false);

  // Live Community Decoder state
  const [decodeInput, setDecodeInput] = useState("");
  const [decodeLoading, setDecodeLoading] = useState(false);
  const [decodeResult, setDecodeResult] = useState(null);
  const [decodeError, setDecodeError] = useState("");

  useEffect(() => {
    let mounted = true;
    setCatalogLoading(true);
    apiGet("/lg/communities/catalog")
      .then((res) => {
        if (!mounted) return;
        setCatalog(res || null);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setCatalogLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const fetchSnippet = useCallback(async (v, a, peerStr, pfxStr) => {
    setSnippetLoading(true);
    setSnippetError("");
    const cleanAsn = String(peerStr || "").replace(/^as/i, "").replace(/[^0-9]/g, "");
    const peerNum = a === "rtbh" || a === "gshut" ? 0 : Number(cleanAsn || 0);
    const params = new URLSearchParams();
    params.set("vendor", v);
    params.set("action", a);
    params.set("peer_asn", String(Number.isFinite(peerNum) ? peerNum : 0));
    if ((pfxStr || "").trim()) {
      params.set("prefix", pfxStr.trim());
    }
    try {
      const res = await apiGet(`/lg/communities/snippet?${params.toString()}`);
      setSnippetData(res);
    } catch (ex) {
      setSnippetError(ex.message || "Failed to generate router snippet.");
    } finally {
      setSnippetLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSnippet(builderVendor, builderAction, builderPeerAsn, builderPrefix);
    }, 180);
    return () => clearTimeout(timer);
  }, [builderVendor, builderAction, builderPeerAsn, builderPrefix, fetchSnippet]);

  const handleCopySnippet = () => {
    if (!snippetData?.snippet) return;
    copyTextSafe(snippetData.snippet);
    setSnippetCopied(true);
    toast({ icon: "success", title: t("btn.copied"), text: snippetData.vendor_label || builderVendor });
    setTimeout(() => setSnippetCopied(false), 1800);
  };

  const handleDecode = async (e, overrideText = null) => {
    if (e) e.preventDefault();
    const raw = (overrideText !== null ? overrideText : decodeInput).trim();
    if (!raw) return;
    setDecodeLoading(true);
    setDecodeError("");
    try {
      const res = await apiSend("/lg/communities/decode", "POST", { communities: raw });
      setDecodeResult(res);
    } catch (ex) {
      setDecodeResult(null);
      setDecodeError(ex.message || "Failed to decode BGP communities.");
    } finally {
      setDecodeLoading(false);
    }
  };

  const ixpAsn = catalog?.ixp_asn || snippetData?.ixp_asn || 64512;

  const catalogSections = useMemo(() => {
    if (!catalog) return [];
    if (Array.isArray(catalog.sections) && catalog.sections.length > 0) {
      return catalog.sections;
    }
    const out = [];
    if (Array.isArray(catalog.operational)) {
      out.push({ id: "operational", title: "Operational Route Control (0–999)", items: catalog.operational });
    }
    if (Array.isArray(catalog.informational)) {
      out.push({ id: "informational", title: "Informational Tags (1000–1003)", items: catalog.informational });
    }
    if (Array.isArray(catalog.reject_reasons)) {
      out.push({ id: "reject", title: "Euro-IX Reject Codes (1101:1–15)", items: catalog.reject_reasons });
    }
    return out;
  }, [catalog]);

  const activeCatalogSection = useMemo(
    () => catalogSections.find((s) => s.id === catalogSectionId) || catalogSections[0] || null,
    [catalogSections, catalogSectionId]
  );

  const actionMeta = BUILDER_ACTIONS.find((a) => a.id === builderAction) || BUILDER_ACTIONS[0];
  const decodedTags = snippetData?.decoded || snippetData?.communities_decoded || [];

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Interactive 5-Vendor Snippet Generator */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-sky-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {t("5-Vendor BGP Communities & RTBH Config Builder")}
              </h2>
              <p className="text-[11px] text-slate-500">
                {t("Generate copy-ready BIRD 2, FRR, MikroTik RouterOS v7, Cisco IOS-XR, and Juniper Junos export policies.")}
              </p>
            </div>
          </div>
          <span
            className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 font-mono text-[11px] font-bold text-sky-700"
            data-no-translate="1"
          >
            IXP RS ASN: AS{ixpAsn}
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Vendor Selector Pills */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-600">{t("Router Platform / Daemon")}</div>
            <div className="flex flex-wrap gap-1.5">
              {BUILDER_VENDORS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setBuilderVendor(v.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    builderVendor === v.id
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          {/* Action + Peer ASN + Prefix Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                {t("Routing Action / Community")}
              </label>
              <select
                value={builderAction}
                onChange={(e) => setBuilderAction(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
              >
                {BUILDER_ACTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {t(a.label)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                {t("Target Peer ASN")} {!actionMeta.needsPeer && <span className="text-slate-400">({t("Global")})</span>}
              </label>
              <input
                type="text"
                list="rs-client-asns"
                disabled={!actionMeta.needsPeer}
                value={actionMeta.needsPeer ? builderPeerAsn : "0 (All RS Peers)"}
                onChange={(e) => setBuilderPeerAsn(e.target.value)}
                placeholder={t("0 for all peers, or e.g. 13335")}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:opacity-55"
              />
              {Array.isArray(sessions) && sessions.length > 0 && (
                <datalist id="rs-client-asns">
                  {sessions.map((s) => (
                    <option key={s.id || s.asn} value={String(s.asn)}>
                      AS{s.asn} — {s.shortname || s.name}
                    </option>
                  ))}
                </datalist>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                {t("Optional Prefix (IPv4 / IPv6 CIDR)")}
              </label>
              <input
                type="text"
                value={builderPrefix}
                onChange={(e) => setBuilderPrefix(e.target.value)}
                placeholder={builderAction === "rtbh" ? "192.0.2.10/32 or 2001:db8::1/128" : "198.51.100.0/24"}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900"
              />
            </div>
          </div>

          {/* Exact Community Tags Strip */}
          {snippetData && !snippetError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">{t("Generated Communities")}:</span>
                {(snippetData.communities || []).map((comm) => (
                  <span
                    key={comm}
                    className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-xs font-bold text-sky-700"
                    data-no-translate="1"
                  >
                    {comm}
                  </span>
                ))}
                {decodedTags.map((d, i) => (
                  <span
                    key={`${d.raw}-${i}`}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${severityPillClass(d.severity, d.category)}`}
                  >
                    {d.label}
                  </span>
                ))}
              </div>
              <button
                type="button"
                disabled={!snippetData?.snippet}
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {snippetCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {snippetCopied ? t("btn.copied") : t("Copy Config")}
              </button>
            </div>
          )}

          {/* Safety Warnings */}
          {Array.isArray(snippetData?.warnings) && snippetData.warnings.length > 0 && (
            <div className="space-y-2">
              {snippetData.warnings.map((w, idx) => {
                const st = warningBoxClass(w.severity);
                const Icon = st.icon;
                return (
                  <div key={idx} className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${st.cls}`}>
                    <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      {w.title && <div className="font-bold">{w.title}</div>}
                      <div>{w.message}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Generated Router Configuration Block */}
          {snippetError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
              {snippetError}
            </div>
          ) : (
            <div className="relative">
              {snippetLoading && (
                <div className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded bg-slate-800/90 px-2.5 py-1 text-[11px] text-slate-200">
                  <Loader2 className="h-3 w-3 animate-spin" /> {t("Updating...")}
                </div>
              )}
              <pre
                data-no-translate="1"
                className="overflow-x-auto rounded-lg border border-slate-700 bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100 whitespace-pre min-h-[160px]"
              >
                {snippetData?.snippet || "# Generating production configuration snippet..."}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* 2. Live BGP Community Decoder */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">{t("Live BGP Community Decoder")}</h2>
              <p className="text-[11px] text-slate-500">
                {t("Paste space, comma, BIRD tuple, or Junos large: communities to decode RFC 8092 & Euro-IX tags instantly.")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const sample = `${ixpAsn}:1101:13 65535:666 ${ixpAsn}:1000:1 ${ixpAsn}:102:0`;
              setDecodeInput(sample);
              handleDecode(null, sample);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Code2 className="h-3.5 w-3.5 text-sky-600" />
            {t("Load Sample Tags")}
          </button>
        </div>

        <div className="p-5 space-y-4">
          <form onSubmit={handleDecode} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              value={decodeInput}
              onChange={(e) => setDecodeInput(e.target.value)}
              placeholder={`e.g. ${ixpAsn}:1101:13 65535:666 ${ixpAsn}:1000:1 (${ixpAsn}, 101, 13335)`}
              className="flex-1 h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900"
            />
            <button
              type="submit"
              disabled={decodeLoading || !decodeInput.trim()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-5 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {decodeLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t("Decode Communities")}
            </button>
          </form>

          {decodeError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{decodeError}</div>
          )}

          {decodeResult && (
            <div className="space-y-3">
              {(decodeResult.has_reject || decodeResult.has_rtbh) && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2.5 text-red-800">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold">
                      {decodeResult.has_rtbh && decodeResult.has_reject
                        ? t("RTBH Blackhole & Filter Reject Tags Detected")
                        : decodeResult.has_rtbh
                          ? t("RFC 7999 RTBH Blackhole Tag Detected")
                          : t("Euro-IX Filter Reject Code Detected")}
                    </div>
                    {decodeResult.filter_reason && <div className="text-[11px]">{decodeResult.filter_reason}</div>}
                  </div>
                </div>
              )}

              {(decodeResult.decoded || []).length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-slate-500">
                  {t("No valid BGP community tokens found in input.")}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white overflow-hidden">
                  {decodeResult.decoded.map((item, idx) => (
                    <div key={`${item.raw}-${idx}`} className="flex flex-col sm:flex-row sm:items-start gap-2.5 p-3">
                      <div className="flex items-center gap-1.5 shrink-0" data-no-translate="1">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${severityPillClass(
                            item.severity,
                            item.category
                          )}`}
                        >
                          {item.raw}
                        </span>
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {item.category}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900">{item.label}</div>
                        {(item.description || item.detail) && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {item.description || item.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. Reference Euro-IX RFC 8092 Catalog Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {t("Euro-IX RFC 8092 BGP Communities Reference")} —{" "}
              <span className="font-mono text-sky-700" data-no-translate="1">
                AS{ixpAsn}
              </span>
            </h2>
            {Array.isArray(catalog?.rfc_standards) && (
              <div className="flex flex-wrap gap-1.5 mt-1" data-no-translate="1">
                {catalog.rfc_standards.map((std) => (
                  <span
                    key={std}
                    className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                  >
                    {std}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {catalogSections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setCatalogSectionId(sec.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  (activeCatalogSection?.id || "") === sec.id
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                {sec.id === "operational"
                  ? t("Operational (0–999)")
                  : sec.id === "informational"
                    ? t("Informational (1000–1003)")
                    : t("Reject Codes (1101:1–15)")}
              </button>
            ))}
          </div>
        </div>

        {catalogLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
            <span>{t("Loading community catalog...")}</span>
          </div>
        ) : !activeCatalogSection ? (
          <div className="p-8 text-center text-slate-500">{t("Catalog unavailable.")}</div>
        ) : (
          <div>
            {activeCatalogSection.description && (
              <div className="border-b border-slate-100 bg-slate-50/50 px-5 py-2.5 text-[11px] text-slate-600">
                {activeCatalogSection.description}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                    <th className="px-4 py-2.5 font-semibold">{t("Community Tag")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Action / Meaning")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Description")}</th>
                    {activeCatalogSection.id === "operational" && (
                      <th className="px-4 py-2.5 font-semibold text-right">{t("Builder")}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(activeCatalogSection.items || []).map((item, idx) => (
                    <tr key={`${item.community}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 whitespace-nowrap" data-no-translate="1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${severityPillClass(
                              item.severity,
                              item.category
                            )}`}
                          >
                            {item.community}
                          </span>
                          {item.secondary && (
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                              {item.secondary}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {item.label}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 leading-relaxed">
                        {item.description || item.detail}
                      </td>
                      {activeCatalogSection.id === "operational" && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {item.action && (
                            <button
                              type="button"
                              onClick={() => {
                                setBuilderAction(item.action);
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                            >
                              {t("Use in Builder")}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RouteServersPage() {
  const { t } = useI18n();
  const { toast } = useAlerts();
  const { me } = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = me?.role === "admin" || me?.role === "staff";
  const [data, setData] = useState(null);

  const initialTab = searchParams.get("tab") === "communities" ? "communities" : "servers";
  const [activeTab, setActiveTab] = useState(initialTab);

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

  const switchTab = (tabId) => {
    setActiveTab(tabId);
    setSearchParams(tabId === "communities" ? { tab: "communities" } : {}, { replace: true });
  };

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("rs.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("rs.sub")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/lg"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {t("Open Looking Glass")} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            onClick={openExportModal}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <FileCode2 className="h-4 w-4" /> {t("Export Full RS Config")}
          </button>
        </div>
      </div>

      {/* 2-Tab Switcher */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-px text-xs">
        <button
          type="button"
          onClick={() => switchTab("servers")}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 font-semibold border-b-2 transition-colors ${
            activeTab === "servers"
              ? "border-sky-600 text-sky-700"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Server className="h-3.5 w-3.5" /> {t("Route Servers & Clients")}
        </button>
        <button
          type="button"
          onClick={() => switchTab("communities")}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 font-semibold border-b-2 transition-colors ${
            activeTab === "communities"
              ? "border-sky-600 text-sky-700"
              : "border-transparent text-slate-500 hover:text-slate-900"
          }`}
        >
          <Tag className="h-3.5 w-3.5" /> {t("BGP Communities & RTBH Builder")}
        </button>
      </div>

      {activeTab === "communities" ? (
        <CommunitiesBuilderTab sessions={data.sessions} />
      ) : (
        <div className="space-y-6">
          {data.route_servers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-600 space-y-2">
              <div className="font-semibold text-slate-900">{t("No Route Servers Configured Yet")}</div>
              <p>
                {isAdmin
                  ? t("Define Route Server IPv4/IPv6 addresses and optional Birdseye API URL under Settings.")
                  : t("Route server information will appear here once published by NOC.")}
              </p>
              {isAdmin && (
                <Link
                  to="/admin/settings"
                  className="inline-block rounded-md bg-sky-600 px-4 py-1.5 font-semibold text-white hover:bg-sky-700"
                >
                  {t("Configure Route Servers →")}
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {data.route_servers.map((rs) => {
                const hasV4 = Boolean(rs.ipv4 && rs.ipv4 !== "—");
                const hasV6 = Boolean(rs.ipv6 && rs.ipv6 !== "—");
                const primaryLgPath = hasV4 ? `/lg/${rs.id}-ipv4` : `/lg/${rs.id}-ipv6`;
                return (
                  <div key={rs.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-mono text-sm font-bold text-slate-900 truncate" data-no-translate="1">
                            {rs.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate" data-no-translate="1">
                            AS{rs.asn} · {rs.birdseye_url || "RIPE NCC RIS Mode"}
                          </div>
                        </div>
                      </div>
                      <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-700 shrink-0">
                        {rs.sessions_total} CLIENTS
                      </span>
                    </div>

                    <div
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono bg-slate-50 rounded-lg border border-slate-200 p-3"
                      data-no-translate="1"
                    >
                      <div className="min-w-0 break-all">
                        <span className="text-slate-500">IPv4:</span> {rs.ipv4}
                      </div>
                      <div className="min-w-0 break-all">
                        <span className="text-slate-500">IPv6:</span> {rs.ipv6}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <Link
                        to={primaryLgPath}
                        className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 transition-colors"
                      >
                        <span>{t("Open in Looking Glass")}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                      {hasV4 && hasV6 && (
                        <Link
                          to={`/lg/${rs.id}-ipv6`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                          IPv6 LG <ArrowRight className="h-3 w-3" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs flex items-center justify-between">
              <span className="font-bold text-slate-800">
                {t("Route Server Client Members")} ({data.sessions.length})
              </span>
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
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center font-sans text-slate-500">
                      {t("No Route Server client members added yet.")}
                    </td>
                  </tr>
                ) : (
                  data.sessions.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={`/members/${encodeURIComponent(memberSlug(s))}`}
                            className="font-bold text-sky-700 hover:underline"
                            data-no-translate="1"
                          >
                            AS{s.asn}
                          </Link>
                          <span className="font-sans text-slate-700" data-no-translate="1">
                            {s.shortname}
                          </span>
                          <RouterVendorBadge vendor={s.router_vendor} model={s.router_model} compact />
                          <MemberBadges isManrs={s.is_manrs_member} isEuroix={s.is_euroix_member} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px]" data-no-translate="1">
                        <div>{s.ipv4 || "—"}</div>
                        <div className="text-slate-400 break-all">{s.ipv6 || "—"}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600" data-no-translate="1">
                        {s.irr_as_set || "—"}
                      </td>
                      <td className="px-4 py-2.5" data-no-translate="1">
                        {s.max_prefix_v4} / {s.max_prefix_v6}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            s.rpki_status === "valid"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : s.rpki_status === "invalid"
                                ? "bg-red-50 text-red-700 border border-red-200"
                                : s.rpki_status === "not-found"
                                  ? "bg-amber-50 text-amber-800 border border-amber-200"
                                  : "bg-slate-100 text-slate-600 border border-slate-200"
                          }`}
                        >
                          {(s.rpki_status || "not-found").toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-700 font-semibold">
                        {s.bgp_state || "Configured"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Export Full Route Server Config Modal */}
      {showExport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3.5 text-xs max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{t("Export Full Route Server Config")}</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t(
                    "Production-ready Route Server configuration including RPKI ROA filtering, bogon checks, and all active RS clients."
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExport(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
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
              <span>
                File: <b className="text-slate-800">{cfgFilename}</b>
              </span>
              {cfgMeta?.client_count !== null && cfgMeta?.client_count !== undefined && (
                <span>
                  Clients: <b className="text-slate-800">{cfgMeta.client_count}</b>
                </span>
              )}
            </div>

            {cfgError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{cfgError}</div>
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
