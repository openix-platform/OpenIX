import React, { useCallback, useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { ChevronLeft, ChevronRight, Mail, Plus, Search, Sparkles, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";

export default function PeeringMatrixPage() {
  const { t } = useI18n();
  const { swal, toast } = useAlerts();
  const { me } = useOutletContext() || {};

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [policy, setPolicy] = useState("");
  const [rsOnly, setRsOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [colPage, setColPage] = useState(1);
  const [colPerPage, setColPerPage] = useState(12);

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
  }, [debouncedQ, policy, rsOnly, page, perPage, colPage, colPerPage]);

  useEffect(() => {
    load();
  }, [load]);

  const openRequestModal = (prefillTarget = null) => {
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

  const lookupRequesterAsn = async () => {
    if (!form.requester_asn) return;
    setLookupBusy(true);
    try {
      const info = await apiGet(`/lookup/asn/${Number(form.requester_asn)}`);
      setForm((f) => ({ ...f, requester_name: info.shortname || info.name || f.requester_name }));
      toast({ icon: "success", title: `AS${form.requester_asn}`, text: info.name || "" });
    } catch (ex) {
      toast({ icon: "warning", title: "Lookup Failed", text: ex.message });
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
    if (!form.requester_asn || !form.target_asn) {
      swal({ icon: "warning", title: "ASN Required", text: "Enter both Requester ASN and Target ASN." });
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
      await swal({
        icon: "success",
        title: "Peering Request Submitted",
        text: res.email_sent
          ? `AS${form.requester_asn} (${res.requester_name}) → AS${form.target_asn} (${res.target_name}). Notification email sent via exchange peering template to ${res.recipient}.`
          : `AS${form.requester_asn} (${res.requester_name}) → AS${form.target_asn} (${res.target_name}) recorded in NOC queue.${res.email_error ? ` (${res.email_error})` : ""}`,
      });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Peering Request Failed", text: ex.message });
    } finally {
      setSending(false);
    }
  };

  const userAsns = Array.isArray(me?.asns) ? me.asns : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("matrix.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {t("matrix.sub")}
            {data ? ` · ${data.total_members} total members` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => openRequestModal(null)}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" /> {t("btn.request_peering")}
        </button>
      </div>

      {/* Fast Filter, Search & Pagination Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center gap-2.5 text-xs">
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
          onChange={(e) => { setPolicy(e.target.value); setPage(1); setColPage(1); }}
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
            onChange={(e) => { setRsOnly(e.target.checked); setPage(1); setColPage(1); }}
          />
          <span>Route Server Only</span>
        </label>
        <select
          value={perPage}
          onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}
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
          onChange={(e) => { setColPerPage(Number(e.target.value)); setColPage(1); }}
          className="h-9 rounded-md border border-slate-200 px-2.5 text-xs"
          title="Columns per page"
        >
          <option value={10}>10 cols</option>
          <option value={12}>12 cols</option>
          <option value={20}>20 cols</option>
          <option value={30}>30 cols</option>
        </select>
      </div>

      {/* Legend + Column Pager */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-500 inline-block" /> Route Server (Multi-lateral)</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-sky-500 inline-block" /> Bilateral Peering</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-200 inline-block" /> Selective / Click cell to Request</span>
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

      {/* Paginated Matrix Table (Zero Freeze!) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        {err ? (
          <div className="p-6 text-center text-xs text-red-700 bg-red-50">{err}</div>
        ) : loading && !data ? (
          <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>
        ) : !data?.matrix?.length ? (
          <div className="py-12 text-center text-xs text-slate-500">No matching members found in the peering matrix.</div>
        ) : (
          <table className="w-full text-[11px] font-mono border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="p-2.5 text-left font-sans text-slate-600 sticky left-0 bg-slate-50 z-10 min-w-[200px]">
                  Member / ASN ({data.filtered_total})
                </th>
                {data.members.map((m) => (
                  <th key={m.id} className="p-2 text-center text-slate-600 whitespace-nowrap" title={`${m.shortname} (${m.peering_policy})`}>
                    AS{m.asn}
                  </th>
                ))}
                <th className="p-2 text-right font-sans text-slate-600">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.matrix.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="p-2.5 font-sans font-semibold text-slate-800 sticky left-0 bg-white border-r border-slate-100 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="font-mono text-sky-700" data-no-translate="1">AS{row.asn}</span>
                      <span className="truncate max-w-[140px] inline-block" data-no-translate="1">{row.shortname}</span>
                      <RouterVendorBadge vendor={row.router_vendor} model={row.router_model} compact />
                      <MemberBadges isManrs={row.is_manrs_member} isEuroix={row.is_euroix_member} />
                    </div>
                  </td>
                  {row.cells.map((c) => (
                    <td key={c.target_asn} className="p-1.5 text-center">
                      {c.state === "self" ? (
                        <span className="inline-block h-5 w-5 rounded bg-slate-100 text-slate-400 leading-5">—</span>
                      ) : c.state === "rs" ? (
                        <button
                          type="button"
                          onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                          className="inline-block h-5 w-5 rounded bg-emerald-500 text-white font-bold leading-5 hover:opacity-80"
                          title={`Route Server with AS${c.target_asn} — Click to request bilateral`}
                        >
                          R
                        </button>
                      ) : c.state === "bilateral" ? (
                        <button
                          type="button"
                          onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                          className="inline-block h-5 w-5 rounded bg-sky-500 text-white font-bold leading-5 hover:opacity-80"
                          title={`Open Bilateral with AS${c.target_asn} — Click to request`}
                        >
                          B
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openRequestModal({ asn: c.target_asn, shortname: c.target_name })}
                          className="inline-block h-5 w-5 rounded bg-slate-200 text-slate-500 leading-5 hover:bg-sky-100 hover:text-sky-700"
                          title={`Request Peering with AS${c.target_asn}`}
                        >
                          ·
                        </button>
                      )}
                    </td>
                  ))}
                  <td className="p-2 text-right font-sans whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openRequestModal({ asn: row.asn, shortname: row.shortname })}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                    >
                      <Mail className="h-3 w-3" /> Peer
                    </button>
                  </td>
                </tr>
              ))}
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

      {/* Recent Peering Requests */}
      {data?.requests?.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Recent Peering Requests</h2>
          <div className="space-y-2 text-xs">
            {data.requests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div>
                  <span className="font-mono font-bold text-sky-700">AS{r.requester_asn}</span> ({r.requester_name}) →{" "}
                  <span className="font-mono font-bold text-slate-900">AS{r.target_asn}</span> ({r.target_name})
                  <div className="text-[11px] text-slate-500">{r.contact_email} · {r.note}</div>
                </div>
                <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800 uppercase">{r.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Auto-ASN Peering Request Modal (Sends Dedicated HTML Peering Email Template) */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{t("btn.request_peering")}</h2>
                <p className="text-[11px] text-slate-500">Automatically resolves ASNs and dispatches the branded Peering Request email template.</p>
              </div>
              <button type="button" onClick={() => setModal(false)}><X className="h-4 w-4 text-slate-400" /></button>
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
                      {userAsns.map((a) => <option key={a} value={a}>AS{a}</option>)}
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
              <button type="button" onClick={() => setModal(false)} className="rounded border border-slate-200 px-3 py-1.5">{t("btn.cancel")}</button>
              <button type="submit" disabled={sending} className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-1.5 font-semibold text-white">
                <Mail className="h-3.5 w-3.5" /> {sending ? "Sending..." : "Send Peering Request"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
