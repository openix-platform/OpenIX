import React, { useCallback, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useI18n } from "../lib/i18n";

export default function PatchPanelsPage() {
  const { t } = useI18n();
  const [items, setItems] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ facility: "", cabinet: "", panel_name: "", port_label: "", fiber_type: "SMF-LC", switch_port: "", loa_ref: "", status: "connected" });

  const load = useCallback(() => {
    apiGet("/patch-panels").then((d) => setItems(d.items || [])).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    await apiSend("/patch-panels", "POST", form);
    setShowAdd(false);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("pp.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("pp.sub")}</p>
        </div>
        <button type="button" onClick={() => setShowAdd(true)} className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800">
          <Plus className="h-4 w-4" /> {t("btn.add_patch")}
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <th className="px-4 py-3 font-semibold">Facility / Cabinet</th>
              <th className="px-4 py-3 font-semibold">Patch Panel</th>
              <th className="px-4 py-3 font-semibold">Port / Fiber</th>
              <th className="px-4 py-3 font-semibold">Switch Port</th>
              <th className="px-4 py-3 font-semibold">Member</th>
              <th className="px-4 py-3 font-semibold">LOA Ref</th>
              <th className="px-4 py-3 font-semibold text-right">{t("tbl.status")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{p.facility}</div>
                  <div className="text-[11px] text-slate-500 font-mono">{p.cabinet}</div>
                </td>
                <td className="px-4 py-3 font-mono font-semibold text-slate-800">{p.panel_name}</td>
                <td className="px-4 py-3 font-mono text-slate-700">{p.port_label} · <span className="text-slate-500">{p.fiber_type}</span></td>
                <td className="px-4 py-3 font-mono text-slate-700">{p.switch_port || "—"}</td>
                <td className="px-4 py-3">{p.member_asn ? <span className="font-mono font-semibold text-sky-700">AS{p.member_asn} · {p.member_name}</span> : <span className="text-slate-400">Available</span>}</td>
                <td className="px-4 py-3 font-mono text-slate-600">{p.loa_ref || "—"}</td>
                <td className="px-4 py-3 text-right">
                  <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${p.status === "connected" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                    {p.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={submit} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">{t("btn.add_patch")}</h2>
              <button type="button" onClick={() => setShowAdd(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2"><label className="block font-medium mb-1">Facility</label><input required value={form.facility} onChange={(e) => setForm({ ...form, facility: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5" /></div>
              <div><label className="block font-medium mb-1">Cabinet</label><input required value={form.cabinet} onChange={(e) => setForm({ ...form, cabinet: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
              <div><label className="block font-medium mb-1">Panel</label><input required value={form.panel_name} onChange={(e) => setForm({ ...form, panel_name: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
              <div><label className="block font-medium mb-1">Port</label><input required value={form.port_label} onChange={(e) => setForm({ ...form, port_label: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
              <div><label className="block font-medium mb-1">LOA Ref</label><input value={form.loa_ref} onChange={(e) => setForm({ ...form, loa_ref: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setShowAdd(false)} className="rounded border border-slate-200 px-3 py-1.5">{t("btn.cancel")}</button>
              <button type="submit" className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white">{t("btn.save")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
