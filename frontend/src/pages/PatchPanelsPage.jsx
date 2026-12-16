import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Cable,
  FileDown,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";

const FIBER_TYPES = [
  "SMF-LC",
  "SMF-SC",
  "MMF-OM4-LC",
  "MPO-12",
  "Copper-RJ45",
];

const STATUS_OPTIONS = [
  { value: "connected", label: "Connected" },
  { value: "reserved", label: "Reserved" },
  { value: "available", label: "Available" },
  { value: "faulty", label: "Faulty" },
];

const EMPTY_FORM = {
  member_id: "",
  facility: "",
  cabinet: "",
  panel_name: "",
  port_label: "",
  fiber_type: "SMF-LC",
  switch_port: "",
  loa_ref: "",
  status: "connected",
};

function sanitizeFilename(s) {
  return (
    String(s || "port")
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "port"
  );
}

function statusBadgeClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "connected") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s === "reserved") return "bg-amber-50 text-amber-800 border-amber-200";
  if (s === "faulty") return "bg-red-50 text-red-700 border-red-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

export default function PatchPanelsPage() {
  const { t } = useI18n();
  const alerts = useAlerts() || {};
  const { swal, toast } = alerts;

  const [items, setItems] = useState([]);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Modal state (Add / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);

  // Per-row action busy states
  const [loaBusyId, setLoaBusyId] = useState(null);
  const [deleteBusyId, setDeleteBusyId] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setErr("");
    apiGet("/patch-panels")
      .then((d) => setItems(d.items || []))
      .catch((e) => setErr(e.message || "Failed to load patch panels."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    apiGet("/members?per_page=100")
      .then((d) => setMembers(d.items || []))
      .catch(() => setMembers([]));
  }, [load]);

  const openAddModal = () => {
    setEditingId(null);
    setMemberSearch("");
    setForm({ ...EMPTY_FORM });
    setShowModal(true);
  };

  const openEditModal = (row) => {
    setEditingId(row.id);
    setMemberSearch("");
    setForm({
      member_id: row.member_id ? String(row.member_id) : "",
      facility: row.facility || "",
      cabinet: row.cabinet || "",
      panel_name: row.panel_name || "",
      port_label: row.port_label || "",
      fiber_type: row.fiber_type || "SMF-LC",
      switch_port: row.switch_port || "",
      loa_ref: row.loa_ref || "",
      status: row.status || "connected",
    });
    setShowModal(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        facility: form.facility.trim(),
        cabinet: form.cabinet.trim(),
        panel_name: form.panel_name.trim(),
        port_label: form.port_label.trim(),
        fiber_type: form.fiber_type || "SMF-LC",
        member_id: form.member_id ? Number(form.member_id) : null,
        switch_port: form.switch_port.trim(),
        loa_ref: form.loa_ref.trim(),
        status: form.status || "connected",
      };
      if (editingId) {
        await apiSend(`/patch-panels/${editingId}`, "PUT", payload);
        toast?.({
          icon: "success",
          title: "Patch Panel Updated",
          text: `${payload.panel_name} / ${payload.port_label} saved.`,
        });
      } else {
        await apiSend("/patch-panels", "POST", payload);
        toast?.({
          icon: "success",
          title: "Cross-Connect Created",
          text: `${payload.panel_name} / ${payload.port_label} added.`,
        });
      }
      setShowModal(false);
      load();
    } catch (ex) {
      swal?.({
        icon: "error",
        title: editingId ? "Update Failed" : "Create Failed",
        text: ex.message || "Could not save patch panel record.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    const ok = swal
      ? await swal({
          icon: "warning",
          title: "Delete Cross-Connect?",
          text: `Remove ${row.facility} · ${row.panel_name} / ${row.port_label}${row.member_asn ? ` (AS${row.member_asn})` : ""}? This action cannot be undone.`,
          confirmText: "Delete",
          cancelText: t("btn.cancel"),
        })
      : window.confirm(`Delete ${row.panel_name} / ${row.port_label}?`);

    if (!ok) return;
    setDeleteBusyId(row.id);
    try {
      await apiSend(`/patch-panels/${row.id}`, "DELETE");
      toast?.({
        icon: "success",
        title: "Cross-Connect Deleted",
        text: `${row.panel_name} / ${row.port_label} removed.`,
      });
      load();
    } catch (ex) {
      swal?.({
        icon: "error",
        title: "Delete Failed",
        text: ex.message || "Could not delete patch panel record.",
      });
    } finally {
      setDeleteBusyId(null);
    }
  };

  const handleDownloadLoaPdf = async (row) => {
    setLoaBusyId(row.id);
    try {
      const token = getAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/v1/patch-panels/${row.id}/loa-pdf`, {
        method: "POST",
        headers: { ...headers, Accept: "application/pdf" },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        throw new Error(errJson.detail || `Failed to generate LOA PDF (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const filename = `LOA-${sanitizeFilename(row.panel_name)}-${sanitizeFilename(row.port_label)}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast?.({
        icon: "success",
        title: "LOA PDF Ready",
        text: `Downloaded ${filename}`,
      });
      // Refresh list in case an auto-generated LOA Ref was persisted by the backend
      load();
    } catch (ex) {
      swal?.({
        icon: "error",
        title: "LOA PDF Error",
        text: ex.message || "Could not generate LOA PDF.",
      });
    } finally {
      setLoaBusyId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return items.filter((p) => {
      if (statusFilter && (p.status || "").toLowerCase() !== statusFilter) return false;
      if (!ql) return true;
      const hay = [
        p.facility,
        p.cabinet,
        p.panel_name,
        p.port_label,
        p.fiber_type,
        p.switch_port,
        p.loa_ref,
        p.member_name,
        p.member_asn ? `as${p.member_asn}` : "",
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(ql);
    });
  }, [items, q, statusFilter]);

  const filteredMembers = useMemo(() => {
    const ql = memberSearch.trim().toLowerCase();
    const asnQ = ql.startsWith("as") ? ql.slice(2) : ql;
    return members.filter((m) => {
      if (!ql) return true;
      if (form.member_id && String(m.id) === String(form.member_id)) return true;
      return (
        String(m.asn || "").includes(asnQ) ||
        (m.shortname || "").toLowerCase().includes(ql) ||
        (m.name || "").toLowerCase().includes(ql)
      );
    });
  }, [members, memberSearch, form.member_id]);

  const stats = useMemo(() => {
    const out = { total: items.length, connected: 0, reserved: 0, available: 0, faulty: 0 };
    for (const p of items) {
      const s = (p.status || "").toLowerCase();
      if (s in out) out[s] += 1;
    }
    return out;
  }, [items]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("pp.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("pp.sub")}</p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
        >
          <Plus className="h-4 w-4" /> {t("btn.add_patch")}
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-500">Total Ports</div>
          <div className="mt-1 text-lg font-bold font-mono text-slate-900">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3">
          <div className="text-[11px] text-emerald-700 font-medium">Connected</div>
          <div className="mt-1 text-lg font-bold font-mono text-emerald-800">{stats.connected}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-3">
          <div className="text-[11px] text-amber-800 font-medium">Reserved</div>
          <div className="mt-1 text-lg font-bold font-mono text-amber-800">{stats.reserved}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-500">Available / Faulty</div>
          <div className="mt-1 text-lg font-bold font-mono text-slate-900">
            {stats.available}
            {stats.faulty > 0 && <span className="text-red-600"> / {stats.faulty}</span>}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search facility, cabinet, panel, port, ASN, or LOA ref..."
            className="w-full h-9 rounded-md border border-slate-200 pl-8 pr-3 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-slate-200 px-2.5 text-xs"
        >
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table / Empty / Error */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm">
        {err ? (
          <div className="p-6 text-center text-xs text-red-700 bg-red-50">{err}</div>
        ) : loading && items.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Cable className="h-7 w-7 text-slate-400 mx-auto" />
            <div className="text-xs font-semibold text-slate-700">No patch panel ports found.</div>
            <p className="text-[11px] text-slate-500">
              Add a cross-connect record to track optical demarcations and generate official LOA PDFs.
            </p>
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                <th className="px-4 py-3 font-semibold">Facility / Cabinet</th>
                <th className="px-4 py-3 font-semibold">Patch Panel</th>
                <th className="px-4 py-3 font-semibold">Port / Fiber</th>
                <th className="px-4 py-3 font-semibold">Switch Port</th>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">LOA Ref</th>
                <th className="px-4 py-3 font-semibold">{t("tbl.status")}</th>
                <th className="px-4 py-3 font-semibold text-right">{t("tbl.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900" data-no-translate="1">
                      {p.facility}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono" data-no-translate="1">
                      {p.cabinet}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap" data-no-translate="1">
                    {p.panel_name}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap" data-no-translate="1">
                    {p.port_label} · <span className="text-slate-500">{p.fiber_type || "SMF-LC"}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap" data-no-translate="1">
                    {p.switch_port || "—"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {p.member_asn ? (
                      <span className="font-mono font-semibold text-sky-700" data-no-translate="1">
                        AS{p.member_asn} · {p.member_name}
                      </span>
                    ) : (
                      <span className="text-slate-400">Available</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap" data-no-translate="1">
                    {p.loa_ref || "—"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${statusBadgeClass(
                        p.status
                      )}`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={loaBusyId === p.id}
                        onClick={() => handleDownloadLoaPdf(p)}
                        title="Generate & Download Official LOA PDF"
                        className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 transition-colors"
                      >
                        {loaBusyId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileDown className="h-3.5 w-3.5" />
                        )}
                        LOA PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        title="Edit Cross-Connect"
                        className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deleteBusyId === p.id}
                        onClick={() => handleDelete(p)}
                        title="Delete Cross-Connect"
                        className="inline-flex items-center justify-center rounded-md border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                      >
                        {deleteBusyId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add / Edit Cross-Connect Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
          onClick={() => setShowModal(false)}
        >
          <form
            onSubmit={submit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs my-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {editingId ? "Edit Cross-Connect" : t("btn.add_patch")}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Configure facility demarcation, assigned member ASN, fiber media, and LOA reference.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Searchable Member Selector */}
            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-slate-700">Assigned Member (ASN)</label>
                <span className="text-[10px] text-slate-500">
                  {filteredMembers.length} of {members.length} members
                </span>
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Filter member list by ASN or name..."
                  className="w-full h-8 rounded border border-slate-200 bg-white pl-8 pr-2.5 text-xs"
                />
              </div>
              <select
                value={form.member_id}
                onChange={(e) => setForm({ ...form, member_id: e.target.value })}
                data-no-translate="1"
                className="w-full h-9 rounded border border-slate-200 bg-white px-2.5 font-mono text-xs"
              >
                <option value="">Unassigned (Available Port)</option>
                {filteredMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    AS{m.asn} · {m.shortname || m.name}
                    {m.name && m.shortname && m.name !== m.shortname ? ` — ${m.name}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Facility *</label>
                <input
                  required
                  value={form.facility}
                  onChange={(e) => setForm({ ...form, facility: e.target.value })}
                  placeholder="e.g. Equinix IL2 / Premier DC Istanbul"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Cabinet *</label>
                <input
                  required
                  value={form.cabinet}
                  onChange={(e) => setForm({ ...form, cabinet: e.target.value })}
                  placeholder="e.g. RACK-A12"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Panel Name *</label>
                <input
                  required
                  value={form.panel_name}
                  onChange={(e) => setForm({ ...form, panel_name: e.target.value })}
                  placeholder="e.g. ODF-01"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Port Label *</label>
                <input
                  required
                  value={form.port_label}
                  onChange={(e) => setForm({ ...form, port_label: e.target.value })}
                  placeholder="e.g. P01-02 (Tx/Rx)"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Fiber / Media Type</label>
                <select
                  value={form.fiber_type}
                  onChange={(e) => setForm({ ...form, fiber_type: e.target.value })}
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                >
                  {FIBER_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">Switch Port</label>
                <input
                  value={form.switch_port}
                  onChange={(e) => setForm({ ...form, switch_port: e.target.value })}
                  placeholder="e.g. Ethernet1/1 or sfp-sfpplus1"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">LOA Reference</label>
                <input
                  value={form.loa_ref}
                  onChange={(e) => setForm({ ...form, loa_ref: e.target.value })}
                  placeholder="Leave blank to auto-generate on PDF"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{t("tbl.status")}</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setForm({ ...form, status: opt.value })}
                      className={`rounded-md border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        form.status === opt.value
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
              >
                {t("btn.cancel")}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? "Saving..." : t("btn.save")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
