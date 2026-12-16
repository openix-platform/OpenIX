import React, { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  Mail,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import { memberSlug } from "../lib/format";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";

const PROTO_OPTIONS = [
  { id: "all", label: "All" },
  { id: "4", label: "IPv4" },
  { id: "6", label: "IPv6" },
];

const PEERING_TYPE_OPTIONS = [
  { id: "all", label: "All" },
  { id: "rs", label: "Route Server" },
  { id: "bilateral", label: "Bilateral" },
  { id: "both", label: "Both" },
];

const ZOOM_CONFIG = {
  compact: {
    label: "Compact",
    tdPad: "p-1",
    thPad: "px-1.5 py-1.5",
    rowPad: "px-2 py-1.5",
    cellBtn: "h-5 min-w-[26px] px-1 text-[10px] leading-5",
    tableText: "text-[10px]",
    stickyMin: "min-w-[210px]",
  },
  standard: {
    label: "Standard",
    tdPad: "p-1.5",
    thPad: "px-2 py-2",
    rowPad: "px-2.5 py-2",
    cellBtn: "h-6 min-w-[30px] px-1.5 text-[11px] leading-6",
    tableText: "text-[11px]",
    stickyMin: "min-w-[240px]",
  },
  comfortable: {
    label: "Comfortable",
    tdPad: "p-2",
    thPad: "px-2.5 py-2.5",
    rowPad: "px-3 py-2.5",
    cellBtn: "h-7 min-w-[36px] px-2 text-xs leading-7",
    tableText: "text-xs",
    stickyMin: "min-w-[265px]",
  },
};

export default function PeeringMatrixPage() {
  const { t } = useI18n();
  const alerts = useAlerts() || {};
  const { swal, toast } = alerts;
  const { me } = useOutletContext() || {};

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [policy, setPolicy] = useState("");
  const [rsOnly, setRsOnly] = useState(false);
  const [proto, setProto] = useState("all"); // all | 4 | 6
  const [peeringType, setPeeringType] = useState("all"); // all | rs | bilateral | both
  const [zoom, setZoom] = useState("standard"); // compact | standard | comfortable
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [colPage, setColPage] = useState(1);
  const [colPerPage, setColPerPage] = useState(12);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Interactive Row & Column Crosshair Highlight
  const [hoveredRow, setHoveredRow] = useState(null);
  const [hoveredCol, setHoveredCol] = useState(null);

  const [modal, setModal] = useState(false);
  const [sending, setSending] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [form, setForm] = useState({
    requester_asn: "",
    requester_name: "",
    target_asn: "",
    target_name: "",
    contact_email: "",
    note: "",
  });

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
      setColPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const load = useCallback(() => {
    setLoading(true);
    setErr("");
    const params = new URLSearchParams({
      proto,
      peering_type: peeringType,
      page: String(page),
      per_page: String(perPage),
      col_page: String(colPage),
      col_per_page: String(colPerPage),
    });
    if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
    if (policy) params.set("policy", policy);
    if (rsOnly) params.set("rs_only", "true");
    apiGet(`/peering-matrix?${params.toString()}`)
      .then((res) => {
        setData(res);
        setErr("");
      })
      .catch((e) => setErr(e.message || "Failed to load peering matrix."))
      .finally(() => setLoading(false));
  }, [debouncedQ, policy, rsOnly, proto, peeringType, page, perPage, colPage, colPerPage]);

  useEffect(() => {
    load();
  }, [load]);

  const isPublicView = Boolean(data?.public_view);
  const memberDetailHref = (rowOrId) => {
    const handle = typeof rowOrId === "object" ? memberSlug(rowOrId) : rowOrId;
    return isPublicView ? `/customer/detail/${encodeURIComponent(handle)}` : `/members/${encodeURIComponent(handle)}`;
  };

  const openRequestModal = (prefillTarget = null) => {
    if (isPublicView) {
      toast?.({
        icon: "info",
        title: "Sign In Required",
        text: "Sign in via PeeringDB to send bilateral peering requests.",
      });
      return;
    }
    const myAsn = me?.active_asn || (Array.isArray(me?.asns) && me.asns[0]) || "";
    const myOrg = me?.company_name || me?.full_name || "";
    const myEmail = me?.email || "";
    const opts = data?.member_options || [];
    const matchedSelf = myAsn ? opts.find((o) => Number(o.asn) === Number(myAsn)) : null;

    setForm({
      requester_asn: myAsn ? String(myAsn) : "",
      requester_name: matchedSelf?.shortname || myOrg,
      target_asn: prefillTarget ? String(prefillTarget.asn) : "",
      target_name: prefillTarget?.shortname || prefillTarget?.target_name || "",
      contact_email: myEmail,
      note: prefillTarget
        ? `Hello ${prefillTarget.shortname || `AS${prefillTarget.asn}`}, we would like to establish a bilateral IPv4/IPv6 BGP peering session.`
        : "",
    });
    setModal(true);
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const token = getAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/v1/peering-matrix/export.csv?proto=${encodeURIComponent(proto)}`, {
        headers,
      });
      if (!res.ok) {
        throw new Error(`CSV export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `openix-peering-matrix-${proto}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast?.({
        icon: "success",
        title: "CSV Exported",
        text: `Downloaded openix-peering-matrix-${proto}.csv`,
      });
    } catch (ex) {
      swal?.({
        icon: "error",
        title: "Export Failed",
        text: ex.message || "Could not export peering matrix CSV.",
      });
    } finally {
      setExportingCsv(false);
    }
  };

  const lookupRequesterAsn = async () => {
    if (!form.requester_asn) return;
    setLookupBusy(true);
    try {
      const info = await apiGet(`/lookup/asn/${Number(form.requester_asn)}`);
      setForm((f) => ({ ...f, requester_name: info.shortname || info.name || f.requester_name }));
      toast?.({ icon: "success", title: `AS${form.requester_asn}`, text: info.name || "" });
    } catch (ex) {
      toast?.({ icon: "warning", title: "Lookup Failed", text: ex.message });
    } finally {
      setLookupBusy(false);
    }
  };

  const onSelectTargetMember = (asnStr) => {
    const found = (data?.member_options || []).find((o) => String(o.asn) === String(asnStr));
    setForm((f) => ({
      ...f,
      target_asn: asnStr,
      target_name: found?.shortname || "",
      note:
        f.note ||
        (found
          ? `Hello ${found.shortname}, we would like to establish a bilateral IPv4/IPv6 BGP peering session.`
          : ""),
    }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (isPublicView) return;
    if (!form.requester_asn || !form.target_asn) {
      swal?.({ icon: "warning", title: "ASN Required", text: "Enter both Requester ASN and Target ASN." });
      return;
    }
    setSending(true);
    try {
      const res = await apiSend("/peering-requests", "POST", {
        requester_asn: Number(form.requester_asn),
        target_asn: Number(form.target_asn),
        requester_name: form.requester_name,
        target_name: form.target_name,
        contact_email: form.contact_email,
        note: form.note,
      });
      setModal(false);
      await swal?.({
        icon: "success",
        title: "Peering Request Submitted",
        text: res.email_sent
          ? `AS${form.requester_asn} (${res.requester_name}) -> AS${form.target_asn} (${res.target_name}). Notification email sent via exchange peering template to ${res.recipient}.`
          : `AS${form.requester_asn} (${res.requester_name}) -> AS${form.target_asn} (${res.target_name}) recorded in NOC queue.${res.email_error ? ` (${res.email_error})` : ""}`,
      });
      load();
    } catch (ex) {
      swal?.({ icon: "error", title: "Peering Request Failed", text: ex.message });
    } finally {
      setSending(false);
    }
  };

  const userAsns = Array.isArray(me?.asns) ? me.asns : [];
  const z = ZOOM_CONFIG[zoom] || ZOOM_CONFIG.standard;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("matrix.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {t("matrix.sub")}
            {data ? ` · ${data.total_members} total members` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingCsv}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            {exportingCsv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 text-emerald-600" />}
            Export CSV
          </button>
          {!isPublicView && (
            <button
              type="button"
              onClick={() => openRequestModal(null)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              <Plus className="h-4 w-4" /> {t("btn.request_peering")}
            </button>
          )}
        </div>
      </div>

      {/* Public Guest Banner */}
      {isPublicView && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-sky-900">
            <Lock className="h-4 w-4 text-sky-600 shrink-0" />
            <span>
              <strong className="font-semibold">Public Explorer Mode:</strong> Sign in via PeeringDB to send bilateral peering requests directly to exchange members.
            </span>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 shrink-0"
          >
            Sign in via PeeringDB
          </Link>
        </div>
      )}

      {/* Responsive Toolbar: Search, Filters, Protocol, Peering Type & Zoom */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
        {/* Row 1: Search, Policy, RS Only, Page Sizes */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Quick search ASN or member name..."
              className="w-full h-9 rounded-md border border-slate-200 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            value={policy}
            onChange={(e) => {
              setPolicy(e.target.value);
              setPage(1);
              setColPage(1);
            }}
            className="h-9 rounded-md border border-slate-200 px-2.5 text-xs"
          >
            <option value="">All Policies</option>
            <option value="Open">Open</option>
            <option value="Selective">Selective</option>
            <option value="Restrictive">Restrictive</option>
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 h-9 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rsOnly}
              onChange={(e) => {
                setRsOnly(e.target.checked);
                setPage(1);
                setColPage(1);
              }}
            />
            <span>Route Server Only</span>
          </label>
          <select
            value={perPage}
            onChange={(e) => {
              setPerPage(Number(e.target.value));
              setPage(1);
            }}
            className="h-9 rounded-md border border-slate-200 px-2.5 text-xs"
            title="Rows per page"
          >
            <option value={10}>10 rows / page</option>
            <option value={15}>15 rows / page</option>
            <option value={25}>25 rows / page</option>
            <option value={40}>40 rows / page</option>
          </select>
          <select
            value={colPerPage}
            onChange={(e) => {
              setColPerPage(Number(e.target.value));
              setColPage(1);
            }}
            className="h-9 rounded-md border border-slate-200 px-2.5 text-xs"
            title="Columns per page"
          >
            <option value={10}>10 cols</option>
            <option value={12}>12 cols</option>
            <option value={20}>20 cols</option>
            <option value={30}>30 cols</option>
          </select>
        </div>

        {/* Row 2: Segmented Controls (Protocol, Peering Type, Zoom) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            {/* Protocol Segmented Toggle */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Protocol:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {PROTO_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setProto(opt.id);
                      setPage(1);
                      setColPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      proto === opt.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Peering Type Segmented Toggle */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Peering:</span>
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {PEERING_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeeringType(opt.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      peeringType === opt.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Zoom Segmented Toggle */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">Zoom:</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {Object.entries(ZOOM_CONFIG).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setZoom(key)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    zoom === key
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {cfg.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Legend + Column Pager */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center rounded bg-gradient-to-r from-emerald-600 to-indigo-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white leading-none">
              R+B
            </span>
            <span>Route Server + Bilateral{data?.summary ? ` (${data.summary.both})` : ""}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white leading-none">
              RS
            </span>
            <span>Route Server{data?.summary ? ` (${data.summary.rs})` : ""}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center rounded bg-sky-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white leading-none">
              B
            </span>
            <span>Bilateral{data?.summary ? ` (${data.summary.bilateral})` : ""}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500 leading-none">
              ·
            </span>
            <span>{isPublicView ? "Not Peering" : "Click cell to Request"}</span>
          </span>
        </div>

        {data && data.col_total_pages > 1 && (
          <div className="inline-flex items-center gap-1.5">
            <span className="text-[11px] text-slate-500">
              Columns {data.col_page} / {data.col_total_pages}
            </span>
            <button
              type="button"
              disabled={colPage <= 1}
              onClick={() => setColPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-200 bg-white p-1 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={colPage >= data.col_total_pages}
              onClick={() => setColPage((p) => Math.min(data.col_total_pages, p + 1))}
              className="rounded border border-slate-200 bg-white p-1 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Paginated Matrix Table with Interactive Row & Column Crosshair */}
      <div
        className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm"
        onMouseLeave={() => {
          setHoveredRow(null);
          setHoveredCol(null);
        }}
      >
        {err ? (
          <div className="p-6 text-center text-xs text-red-700 bg-red-50">{err}</div>
        ) : loading && !data ? (
          <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>
        ) : !data?.matrix?.length ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No matching members found in the peering matrix.
          </div>
        ) : (
          <table className={`w-full ${z.tableText} font-mono border-collapse`}>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th
                  className={`${z.rowPad} text-left font-sans text-slate-600 sticky left-0 bg-slate-50 z-20 border-r border-slate-200 ${z.stickyMin}`}
                >
                  Member / ASN ({data.filtered_total})
                </th>
                {data.members.map((m) => {
                  const isColHighlighted = hoveredCol === m.asn;
                  return (
                    <th
                      key={m.id}
                      onMouseEnter={() => {
                        setHoveredRow(null);
                        setHoveredCol(m.asn);
                      }}
                      className={`${z.thPad} text-center whitespace-nowrap transition-colors ${
                        isColHighlighted
                          ? "bg-sky-100 text-sky-900 font-bold"
                          : "text-slate-600"
                      }`}
                      title={`${m.shortname} (${m.peering_policy || "Open"})${m.router_vendor ? ` · ${m.router_vendor}` : ""}`}
                    >
                      <Link
                        to={memberDetailHref(m.id)}
                        data-no-translate="1"
                        className="hover:text-sky-700 hover:underline"
                      >
                        AS{m.asn}
                      </Link>
                    </th>
                  );
                })}
                {!isPublicView && (
                  <th className={`${z.thPad} text-right font-sans text-slate-600`}>
                    {t("tbl.actions")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.matrix.map((row) => {
                const isRowHighlighted = hoveredRow === row.id;
                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      isRowHighlighted ? "bg-sky-50/70" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <td
                      onMouseEnter={() => {
                        setHoveredRow(row.id);
                        setHoveredCol(null);
                      }}
                      className={`${z.rowPad} font-sans font-semibold text-slate-800 sticky left-0 z-10 border-r border-slate-200 whitespace-nowrap transition-colors ${
                        isRowHighlighted ? "bg-sky-50" : "bg-white"
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to={memberDetailHref(row)}
                          data-no-translate="1"
                          className="inline-flex items-center gap-1.5 group"
                        >
                          <span className="font-mono text-sky-700 group-hover:underline">
                            AS{row.asn}
                          </span>
                          <span className="truncate max-w-[140px] inline-block text-slate-800 group-hover:text-sky-700 group-hover:underline">
                            {row.shortname || row.name}
                          </span>
                        </Link>
                        <RouterVendorBadge vendor={row.router_vendor} model={row.router_model} country={row.country} rsClient={row.rs_client} showRs compact />
                        <MemberBadges isManrs={row.is_manrs_member} isEuroix={row.is_euroix_member} />
                        {Boolean(row.is_euroix_member) && (
                          <span
                            data-no-translate="1"
                            title="Euro-IX Affiliated Network"
                            className="ix-member-euroix inline-flex items-center justify-center h-5 px-1.5 text-[9px] rounded border font-bold tracking-[0.06em] leading-none whitespace-nowrap shrink-0"
                          >
                            EURO-IX
                          </span>
                        )}
                      </div>
                    </td>

                    {row.cells.map((c) => {
                      const isColMatch = hoveredCol === c.target_asn;
                      const isIntersection = isRowHighlighted && isColMatch;
                      const cellBg = isIntersection
                        ? "bg-sky-100"
                        : isColMatch
                        ? "bg-sky-50/70"
                        : "";
                      return (
                        <td
                          key={c.target_asn}
                          onMouseEnter={() => {
                            setHoveredRow(row.id);
                            setHoveredCol(c.target_asn);
                          }}
                          className={`${z.tdPad} text-center transition-colors ${cellBg}`}
                        >
                          {c.state === "self" ? (
                            <span
                              className={`inline-flex items-center justify-center rounded bg-slate-100 text-slate-400 ${z.cellBtn}`}
                              title={`AS${row.asn} (self)`}
                            >
                              —
                            </span>
                          ) : c.state === "both" ? (
                            <button
                              type="button"
                              onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                              className={`inline-flex items-center justify-center rounded bg-gradient-to-r from-emerald-600 to-indigo-600 text-white font-bold hover:opacity-90 transition-opacity ${z.cellBtn} ${
                                isIntersection ? "ring-2 ring-sky-400 ring-offset-1" : ""
                              }`}
                              title={`Route Server + Bilateral Session: AS${row.asn} <-> AS${c.target_asn} (${c.target_name})`}
                            >
                              R+B
                            </button>
                          ) : c.state === "rs" ? (
                            <button
                              type="button"
                              onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                              className={`inline-flex items-center justify-center rounded bg-emerald-600 text-white font-bold hover:opacity-90 transition-opacity ${z.cellBtn} ${
                                isIntersection ? "ring-2 ring-sky-400 ring-offset-1" : ""
                              }`}
                              title={`Route Server: AS${row.asn} <-> AS${c.target_asn} (${c.target_name})${isPublicView ? "" : " — Click to request bilateral"}`}
                            >
                              RS
                            </button>
                          ) : c.state === "bilateral" ? (
                            <button
                              type="button"
                              onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                              className={`inline-flex items-center justify-center rounded bg-sky-600 text-white font-bold hover:opacity-90 transition-opacity ${z.cellBtn} ${
                                isIntersection ? "ring-2 ring-sky-400 ring-offset-1" : ""
                              }`}
                              title={`Bilateral Session: AS${row.asn} <-> AS${c.target_asn} (${c.target_name})${isPublicView ? "" : " — Click to request"}`}
                            >
                              B
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                              className={`inline-flex items-center justify-center rounded bg-slate-100 text-slate-400 hover:bg-sky-100 hover:text-sky-700 transition-colors ${z.cellBtn} ${
                                isIntersection ? "ring-2 ring-sky-400 ring-offset-1" : ""
                              }`}
                              title={
                                isPublicView
                                  ? `No direct session between AS${row.asn} and AS${c.target_asn}`
                                  : `Request Bilateral Peering with AS${c.target_asn} (${c.target_name})`
                              }
                            >
                              ·
                            </button>
                          )}
                        </td>
                      );
                    })}

                    {!isPublicView && (
                      <td className={`${z.thPad} text-right font-sans whitespace-nowrap`}>
                        <button
                          type="button"
                          onClick={() => openRequestModal({ asn: row.asn, shortname: row.shortname })}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                        >
                          <Mail className="h-3 w-3" /> Peer
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Row Pagination Footer */}
      {data && data.total_pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing page <b>{data.page}</b> of <b>{data.total_pages}</b> ({data.filtered_total} members)
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </button>
            <button
              type="button"
              disabled={page >= data.total_pages}
              onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold disabled:opacity-40 hover:bg-slate-50"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Recent Peering Requests (Authenticated Only) */}
      {!isPublicView && data?.requests?.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Recent Peering Requests</h2>
          <div className="space-y-2 text-xs">
            {data.requests.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div>
                  <span className="font-mono font-bold text-sky-700" data-no-translate="1">AS{r.requester_asn}</span> ({r.requester_name}) &rarr;{" "}
                  <span className="font-mono font-bold text-slate-900" data-no-translate="1">AS{r.target_asn}</span> ({r.target_name})
                  <div className="text-[11px] text-slate-500">
                    {r.contact_email} · {r.note}
                  </div>
                </div>
                <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800 uppercase">
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Auto-ASN Peering Request Modal (Authenticated Only) */}
      {!isPublicView && modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={submit}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{t("btn.request_peering")}</h2>
                <p className="text-[11px] text-slate-500">
                  Automatically resolves ASNs and dispatches the branded Peering Request email template.
                </p>
              </div>
              <button type="button" onClick={() => setModal(false)}>
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Your ASN (Requester) *</label>
                <div className="flex gap-1.5">
                  {userAsns.length > 1 ? (
                    <select
                      required
                      value={form.requester_asn}
                      onChange={(e) => setForm({ ...form, requester_asn: e.target.value })}
                      className="flex-1 h-9 rounded border border-slate-200 px-2.5 font-mono"
                    >
                      <option value="">Select your ASN...</option>
                      {userAsns.map((a) => (
                        <option key={a} value={a}>
                          AS{a}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      type="number"
                      value={form.requester_asn}
                      onChange={(e) => setForm({ ...form, requester_asn: e.target.value })}
                      placeholder="e.g. 64512"
                      className="flex-1 h-9 rounded border border-slate-200 px-2.5 font-mono"
                    />
                  )}
                  <button
                    type="button"
                    disabled={lookupBusy || !form.requester_asn}
                    onClick={lookupRequesterAsn}
                    title="Auto-lookup ASN details"
                    className="rounded border border-slate-200 px-2.5 h-9 font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Requester Network Name</label>
                <input
                  value={form.requester_name}
                  onChange={(e) => setForm({ ...form, requester_name: e.target.value })}
                  placeholder="Auto-filled from profile / ASN"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Target Member ASN *</label>
                <select
                  required
                  value={form.target_asn}
                  onChange={(e) => onSelectTargetMember(e.target.value)}
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                >
                  <option value="">Select Exchange Member...</option>
                  {(data?.member_options || [])
                    .filter((m) => !form.requester_asn || String(m.asn) !== String(form.requester_asn))
                    .map((m) => (
                      <option key={m.id} value={m.asn}>
                        AS{m.asn} · {m.shortname} ({m.policy})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Target Network</label>
                <input
                  value={form.target_name}
                  onChange={(e) => setForm({ ...form, target_name: e.target.value })}
                  placeholder="Auto-selected"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Your NOC Contact Email *</label>
              <input
                required
                type="email"
                value={form.contact_email}
                onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                placeholder="noc@yournetwork.net"
                className="w-full h-9 rounded border border-slate-200 px-2.5"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Peering Session Details / Note</label>
              <textarea
                rows={3}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                className="w-full rounded border border-slate-200 p-2.5"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModal(false)}
                className="rounded border border-slate-200 px-3 py-1.5"
              >
                {t("btn.cancel")}
              </button>
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                <Mail className="h-3.5 w-3.5" /> {sending ? "Sending..." : "Send Peering Request"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
