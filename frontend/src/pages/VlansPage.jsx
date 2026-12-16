import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Layers, Lock, Network, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { memberSlug } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";

const EMPTY_VLAN = {
  name: "",
  vlan_tag: 100,
  ipv4_prefix: "",
  ipv6_prefix: "",
  is_private: false,
  notes: "",
};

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

function utilBarColor(pct) {
  if (pct >= 90) return "bg-red-500";
  if (pct >= 70) return "bg-amber-500";
  return "bg-emerald-500";
}

function formatBigCount(n) {
  if (n === null || n === undefined) return "0";
  if (n > 1e12) return "2⁶⁴+";
  return Number(n).toLocaleString();
}

export default function VlansPage() {
  const { t } = useI18n();
  const { swal, toast } = useAlerts();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState(EMPTY_VLAN);

  // IP Pool Drawer state
  const [drawerVlan, setDrawerVlan] = useState(null);
  const [poolData, setPoolData] = useState(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolErr, setPoolErr] = useState("");
  const [poolTab, setPoolTab] = useState("ipv4");
  const [copiedIp, setCopiedIp] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    apiGet("/vlans")
      .then((d) => setItems(d.items || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditId(null);
    setErr("");
    setForm(EMPTY_VLAN);
    setShowModal(true);
  };

  const openEdit = (v) => {
    setEditId(v.id);
    setErr("");
    setForm({
      name: v.name || "",
      vlan_tag: Number(v.vlan_tag ?? 100),
      ipv4_prefix: v.ipv4_prefix || "",
      ipv6_prefix: v.ipv6_prefix || "",
      is_private: Boolean(v.is_private),
      notes: v.notes || "",
    });
    setShowModal(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      vlan_tag: Number(form.vlan_tag || 100),
      ipv4_prefix: form.ipv4_prefix.trim(),
      ipv6_prefix: form.ipv6_prefix.trim(),
      is_private: Boolean(form.is_private),
      notes: form.notes.trim(),
    };
    try {
      if (editId) {
        await apiSend(`/vlans/${editId}`, "PUT", payload);
        toast({ icon: "success", title: "VLAN Updated", text: `VLAN ${payload.vlan_tag} · ${payload.name}` });
      } else {
        await apiSend("/vlans", "POST", payload);
        toast({ icon: "success", title: "VLAN Created", text: `VLAN ${payload.vlan_tag} · ${payload.name}` });
      }
      setShowModal(false);
      setEditId(null);
      load();
    } catch (ex) {
      setErr(ex.message || "Failed to save VLAN.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (v) => {
    const ok = await swal({
      icon: "warning",
      title: `Delete VLAN ${v.vlan_tag} (${v.name})?`,
      text: "This Peering LAN / VLAN definition will be removed.",
      confirmText: "Delete",
      cancelText: t("btn.cancel"),
    });
    if (!ok) return;
    try {
      await apiSend(`/vlans/${v.id}`, "DELETE");
      toast({ icon: "success", title: "VLAN Deleted" });
      if (drawerVlan?.id === v.id) setDrawerVlan(null);
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  const openIpPool = async (v) => {
    setDrawerVlan(v);
    setPoolData(null);
    setPoolErr("");
    setPoolLoading(true);
    setPoolTab(v.ipv4_prefix ? "ipv4" : "ipv6");
    try {
      const res = await apiGet(`/vlans/${v.id}/ip-pool`);
      setPoolData(res);
    } catch (ex) {
      setPoolErr(ex.message || "Failed to load IP pool.");
    } finally {
      setPoolLoading(false);
    }
  };

  const copyIp = (ip) => {
    copyTextSafe(ip);
    setCopiedIp(ip);
    toast({ icon: "success", title: t("btn.copied"), text: ip, duration: 2000 });
    setTimeout(() => setCopiedIp((cur) => (cur === ip ? "" : cur)), 1600);
  };

  const activePool = poolTab === "ipv4" ? poolData?.ipv4 : poolData?.ipv6;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">VLANs &amp; IP Pools</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Peering LANs, 802.1Q VLAN tags, IPv4/IPv6 CIDR pools, live IP utilization, and next-free address allocation.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" /> Add VLAN
        </button>
      </div>

      {/* VLANs Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <th className="px-4 py-3 font-semibold">VLAN Tag</th>
              <th className="px-4 py-3 font-semibold">Peering LAN / Name</th>
              <th className="px-4 py-3 font-semibold">Scope</th>
              <th className="px-4 py-3 font-semibold">IPv4 Prefix</th>
              <th className="px-4 py-3 font-semibold">IPv6 Prefix</th>
              <th className="px-4 py-3 font-semibold text-right">{t("tbl.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">{t("common.loading")}</td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  No Peering LANs or VLANs configured yet. Click &quot;Add VLAN&quot; to create one.
                </td>
              </tr>
            ) : (
              items.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-bold text-sky-700" data-no-translate="1">
                    <span className="inline-flex items-center gap-1 rounded bg-sky-50 border border-sky-200 px-2 py-0.5">
                      <Layers className="h-3 w-3" /> {v.vlan_tag}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900" data-no-translate="1">{v.name}</div>
                    {v.notes && <div className="text-[11px] text-slate-500 mt-0.5">{v.notes}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {v.is_private ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">
                        <Lock className="h-3 w-3" /> Private
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                        Public LAN
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-800" data-no-translate="1">{v.ipv4_prefix || "—"}</td>
                  <td className="px-4 py-3 font-mono text-slate-700" data-no-translate="1">{v.ipv6_prefix || "—"}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openIpPool(v)}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 mr-2.5"
                    >
                      <Network className="h-3.5 w-3.5" /> IP Pool &amp; Free IPs
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(v)}
                      className="text-slate-600 hover:text-sky-700 mr-2.5"
                      title="Edit VLAN"
                    >
                      <Pencil className="h-3.5 w-3.5 inline" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(v)}
                      className="text-red-600 hover:text-red-700"
                      title="Delete VLAN"
                    >
                      <Trash2 className="h-3.5 w-3.5 inline" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit VLAN Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">{editId ? "Edit VLAN" : "Add VLAN"}</h2>
              <button type="button" onClick={() => setShowModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            {err && <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-red-700">{err}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">VLAN / Peering LAN Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Main Peering LAN"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">802.1Q Tag *</label>
                <input
                  required
                  type="number"
                  min={1}
                  max={4094}
                  value={form.vlan_tag}
                  onChange={(e) => setForm({ ...form, vlan_tag: Number(e.target.value) })}
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-medium mb-1">IPv4 Subnet (CIDR)</label>
                <input
                  value={form.ipv4_prefix}
                  onChange={(e) => setForm({ ...form, ipv4_prefix: e.target.value })}
                  placeholder="e.g. 185.1.100.0/24"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-medium mb-1">IPv6 Subnet (CIDR)</label>
                <input
                  value={form.ipv6_prefix}
                  onChange={(e) => setForm({ ...form, ipv6_prefix: e.target.value })}
                  placeholder="e.g. 2001:7f8:100::/64"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-medium mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Primary peering fabric, MTU 1500, Route Server MLPA enabled"
                  className="w-full rounded border border-slate-200 p-2.5"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_private)}
                    onChange={(e) => setForm({ ...form, is_private: e.target.checked })}
                  />
                  <span>Private VLAN (P2P / Closed User Group / Quarantine LAN)</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => setShowModal(false)} className="rounded border border-slate-200 px-3 py-1.5">
                {t("btn.cancel")}
              </button>
              <button type="submit" disabled={saving} className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white disabled:opacity-50">
                {saving ? "Saving..." : t("btn.save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* IP Pool & Free IPs Slide-over Drawer */}
      {drawerVlan && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" onClick={() => setDrawerVlan(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col text-xs"
          >
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-sky-100 border border-sky-200 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-800" data-no-translate="1">
                    VLAN {drawerVlan.vlan_tag}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900 truncate">IP Pool &amp; Free IPs — {drawerVlan.name}</h2>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono" data-no-translate="1">
                  {drawerVlan.ipv4_prefix || "No IPv4"} · {drawerVlan.ipv6_prefix || "No IPv6"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openIpPool(drawerVlan)}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                  title="Refresh Pool"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${poolLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerVlan(null)}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* IPv4 / IPv6 Tabs */}
            <div className="px-5 pt-3 pb-2 border-b border-slate-200 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPoolTab("ipv4")}
                className={`rounded-md px-3 py-1.5 font-semibold border transition-colors ${
                  poolTab === "ipv4"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                IPv4 Pool {poolData?.ipv4?.valid ? `(${poolData.ipv4.used_count}/${poolData.ipv4.capacity})` : ""}
              </button>
              <button
                type="button"
                onClick={() => setPoolTab("ipv6")}
                className={`rounded-md px-3 py-1.5 font-semibold border transition-colors ${
                  poolTab === "ipv6"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                IPv6 Pool {poolData?.ipv6?.valid ? `(${poolData.ipv6.used_count} assigned)` : ""}
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {poolLoading ? (
                <div className="py-16 text-center text-slate-500">{t("common.loading")}</div>
              ) : poolErr ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{poolErr}</div>
              ) : !activePool || !activePool.valid ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                  No valid {poolTab.toUpperCase()} CIDR prefix is configured for this VLAN. Edit the VLAN to set a prefix.
                </div>
              ) : (
                <>
                  {/* Utilization Progress Bar Card */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider">Subnet Utilization</div>
                        <div className="font-mono text-sm font-bold text-slate-900" data-no-translate="1">
                          {activePool.prefix}
                        </div>
                      </div>
                      <div className="text-right font-mono" data-no-translate="1">
                        <div className="text-sm font-bold text-slate-900">{activePool.utilization_pct}%</div>
                        <div className="text-[11px] text-slate-500">
                          {activePool.used_count} used · {formatBigCount(activePool.free_count)} free
                        </div>
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${utilBarColor(activePool.utilization_pct)}`}
                        style={{ width: `${Math.min(100, Math.max(activePool.used_count > 0 ? 2 : 0, activePool.utilization_pct))}%` }}
                      />
                    </div>
                  </div>

                  {/* Next 24 Free IPs with 1-click Copy */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Next {activePool.next_free?.length || 0} Free {poolTab.toUpperCase()} Addresses (Click to Copy)
                      </h3>
                    </div>
                    {activePool.next_free?.length ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" data-no-translate="1">
                        {activePool.next_free.map((ip) => {
                          const isCopied = copiedIp === ip;
                          return (
                            <button
                              key={ip}
                              type="button"
                              onClick={() => copyIp(ip)}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 font-mono text-[11px] text-left transition-colors ${
                                isCopied
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : "border-slate-200 bg-white text-slate-800 hover:border-sky-300 hover:bg-sky-50"
                              }`}
                            >
                              <span className="truncate font-semibold">{ip}</span>
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <Copy className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">
                        Subnet exhausted — no free {poolTab.toUpperCase()} addresses remaining.
                      </div>
                    )}
                  </div>

                  {/* Assigned IPs Table */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Assigned {poolTab.toUpperCase()} Addresses ({activePool.used?.length || 0})
                    </h3>
                    <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                            <th className="px-3.5 py-2.5 font-semibold">IP Address</th>
                            <th className="px-3.5 py-2.5 font-semibold">Assigned To</th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">Copy</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {!activePool.used?.length ? (
                            <tr>
                              <td colSpan={3} className="px-3.5 py-6 text-center text-slate-500">
                                No {poolTab.toUpperCase()} addresses assigned inside this prefix yet.
                              </td>
                            </tr>
                          ) : (
                            activePool.used.map((u) => (
                              <tr key={`${u.ip}-${u.asn}`} className="hover:bg-slate-50">
                                <td className="px-3.5 py-2 font-mono font-semibold text-slate-900" data-no-translate="1">{u.ip}</td>
                                <td className="px-3.5 py-2">
                                  {u.type === "route_server" ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-indigo-700">RS</span>
                                      <span className="font-semibold text-slate-800" data-no-translate="1">{u.shortname}</span>
                                    </span>
                                  ) : (
                                    <div className="inline-flex items-center gap-1.5">
                                      {u.member_id ? (
                                        <Link to={`/members/${encodeURIComponent(memberSlug(u))}`} className="font-mono font-bold text-sky-700 hover:underline" data-no-translate="1">
                                          AS{u.asn}
                                        </Link>
                                      ) : (
                                        <span className="font-mono font-bold text-sky-700" data-no-translate="1">AS{u.asn}</span>
                                      )}
                                      <span className="text-slate-700" data-no-translate="1">{u.shortname}</span>
                                      {u.status && u.status !== "active" && (
                                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase ${
                                          u.status === "quarantine"
                                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                                            : "bg-red-50 text-red-700 border border-red-200"
                                        }`}>
                                          {u.status}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3.5 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => copyIp(u.ip)}
                                    className="rounded border border-slate-200 p-1 text-slate-500 hover:text-sky-700 hover:bg-sky-50"
                                    title={t("btn.copy")}
                                  >
                                    {copiedIp === u.ip ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
