import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, ExternalLink, MapPin, Pencil, Plus, Search, Server, Trash2, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { COUNTRIES, getCitiesForCountry } from "../lib/geoData";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";

const EMPTY_FAC = {
  name: "",
  shortname: "",
  country: "",
  city: "",
  address: "",
  peeringdb_fac_id: "",
  racks_count: 1,
  noc_contact: "",
  notes: "",
};

export default function FacilitiesPage() {
  const { t } = useI18n();
  const { swal, toast } = useAlerts();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState(EMPTY_FAC);

  const load = useCallback(() => {
    setLoading(true);
    apiGet("/facilities")
      .then((d) => setItems(d.items || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const citiesForSelectedCountry = useMemo(() => {
    return getCitiesForCountry(form.country);
  }, [form.country]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return items;
    return items.filter((f) =>
      [f.name, f.shortname, f.city, f.country, f.address, f.noc_contact, String(f.peeringdb_fac_id || "")]
        .join(" ")
        .toLowerCase()
        .includes(ql)
    );
  }, [items, q]);

  const totalRacks = useMemo(() => items.reduce((acc, f) => acc + Number(f.racks_count || 0), 0), [items]);
  const totalSwitches = useMemo(() => items.reduce((acc, f) => acc + Number(f.switch_count || 0), 0), [items]);
  const uniqueCountries = useMemo(() => new Set(items.map((f) => (f.country || "").trim()).filter(Boolean)).size, [items]);

  const openCreate = () => {
    setEditId(null);
    setErr("");
    setForm(EMPTY_FAC);
    setShowModal(true);
  };

  const openEdit = (fac) => {
    setEditId(fac.id);
    setErr("");
    setForm({
      name: fac.name || "",
      shortname: fac.shortname || "",
      country: fac.country || "",
      city: fac.city || "",
      address: fac.address || "",
      peeringdb_fac_id: fac.peeringdb_fac_id ? String(fac.peeringdb_fac_id) : "",
      racks_count: Number(fac.racks_count ?? 1),
      noc_contact: fac.noc_contact || "",
      notes: fac.notes || "",
    });
    setShowModal(true);
  };

  const handleCountryChange = (nextCountry) => {
    const nextCities = getCitiesForCountry(nextCountry);
    setForm((prev) => ({
      ...prev,
      country: nextCountry,
      city: nextCities.includes(prev.city) ? prev.city : "",
    }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      shortname: form.shortname.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      country: form.country.trim(),
      peeringdb_fac_id: form.peeringdb_fac_id ? Number(form.peeringdb_fac_id) : 0,
      racks_count: Math.max(0, Number(form.racks_count || 0)),
      noc_contact: form.noc_contact.trim(),
      notes: form.notes.trim(),
    };
    try {
      if (editId) {
        await apiSend(`/facilities/${editId}`, "PUT", payload);
        toast({ icon: "success", title: "Facility Updated", text: payload.name });
      } else {
        await apiSend("/facilities", "POST", payload);
        toast({ icon: "success", title: "Facility Created", text: payload.name });
      }
      setShowModal(false);
      setEditId(null);
      load();
    } catch (ex) {
      setErr(ex.message || "Failed to save facility.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (fac) => {
    const ok = await swal({
      icon: "warning",
      title: `Delete ${fac.name}?`,
      text: "This colocation facility record will be permanently removed.",
      confirmText: "Delete",
      cancelText: t("btn.cancel"),
    });
    if (!ok) return;
    try {
      await apiSend(`/facilities/${fac.id}`, "DELETE");
      toast({ icon: "success", title: "Facility Deleted", text: fac.name });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Facilities &amp; Racks</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Colocation data center PoPs, cabinet/rack inventory, PeeringDB facility mappings, and NOC contacts.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" /> Add Facility
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-slate-500 flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-sky-600" /> Facilities</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900">{items.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-slate-500 flex items-center gap-1.5"><Server className="h-3.5 w-3.5 text-emerald-600" /> Racks / Cabinets</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900">{totalRacks}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-slate-500 flex items-center gap-1.5"><Server className="h-3.5 w-3.5 text-indigo-600" /> Mapped Switches</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900">{totalSwitches}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-slate-500 flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-amber-600" /> Countries</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900">{uniqueCountries}</div>
        </div>
      </div>

      {/* Search */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 flex items-center gap-2.5 text-xs">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search facility name, city, country, PeeringDB Fac ID, NOC..."
            className="w-full h-9 rounded-md border border-slate-200 bg-white pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <th className="px-4 py-3 font-semibold">Facility</th>
              <th className="px-4 py-3 font-semibold">Location</th>
              <th className="px-4 py-3 font-semibold">PeeringDB Fac ID</th>
              <th className="px-4 py-3 font-semibold text-center">Racks</th>
              <th className="px-4 py-3 font-semibold text-center">Switches</th>
              <th className="px-4 py-3 font-semibold">NOC Contact</th>
              <th className="px-4 py-3 font-semibold text-right">{t("tbl.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">{t("common.loading")}</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  {q.trim() ? "No facilities match your search." : "No colocation facilities added yet."}
                </td>
              </tr>
            ) : (
              filtered.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 flex items-center gap-2" data-no-translate="1">
                      <span>{f.name}</span>
                      {f.shortname && (
                        <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                          {f.shortname}
                        </span>
                      )}
                    </div>
                    {f.notes && <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[260px]">{f.notes}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800" data-no-translate="1">
                      {[f.city, f.country].filter(Boolean).join(", ") || "—"}
                    </div>
                    {f.address && <div className="text-[11px] text-slate-500" data-no-translate="1">{f.address}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono" data-no-translate="1">
                    {f.peeringdb_fac_id > 0 ? (
                      <a
                        href={`https://www.peeringdb.com/fac/${f.peeringdb_fac_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        #{f.peeringdb_fac_id} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center font-mono font-bold text-slate-800" data-no-translate="1">
                    {f.racks_count ?? 0}
                  </td>
                  <td className="px-4 py-3 text-center font-mono" data-no-translate="1">
                    <span className="rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                      {f.switch_count ?? 0}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600" data-no-translate="1">
                    {f.noc_contact || "—"}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEdit(f)}
                      className="text-slate-600 hover:text-sky-700 mr-2.5"
                      title="Edit Facility"
                    >
                      <Pencil className="h-3.5 w-3.5 inline" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(f)}
                      className="text-red-600 hover:text-red-700"
                      title="Delete Facility"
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

      {/* Add / Edit Facility Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={submit} className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">{editId ? "Edit Facility" : "Add Facility"}</h2>
              <button type="button" onClick={() => setShowModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            {err && <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-red-700">{err}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Facility Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Equinix FR5"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Short Code</label>
                <input
                  value={form.shortname}
                  onChange={(e) => setForm({ ...form, shortname: e.target.value })}
                  placeholder="e.g. EQX-FR5"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Country</label>
                <select
                  value={form.country}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="w-full h-9 rounded border border-slate-200 px-2"
                >
                  <option value="">Select country...</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">City</label>
                {citiesForSelectedCountry.length > 0 ? (
                  <select
                    value={citiesForSelectedCountry.includes(form.city) ? form.city : "__custom__"}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm({ ...form, city: val === "__custom__" ? "" : val });
                    }}
                    className="w-full h-9 rounded border border-slate-200 px-2"
                  >
                    <option value="">Select city...</option>
                    {citiesForSelectedCountry.map((city) => (
                      <option key={city} value={city}>{city}</option>
                    ))}
                    <option value="__custom__">Other / Custom City</option>
                  </select>
                ) : (
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="City name"
                    className="w-full h-9 rounded border border-slate-200 px-2.5"
                  />
                )}
              </div>
              {citiesForSelectedCountry.length > 0 && !citiesForSelectedCountry.includes(form.city) && (
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Custom City Name</label>
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Enter city name..."
                    className="w-full h-9 rounded border border-slate-200 px-2.5"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Street Address</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Kleyerstrasse 90, 60326 Frankfurt"
                  className="w-full h-9 rounded border border-slate-200 px-2.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">PeeringDB Fac ID</label>
                <input
                  type="number"
                  min={0}
                  value={form.peeringdb_fac_id}
                  onChange={(e) => setForm({ ...form, peeringdb_fac_id: e.target.value })}
                  placeholder="e.g. 61"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Racks / Cabinets Count</label>
                <input
                  type="number"
                  min={0}
                  value={form.racks_count}
                  onChange={(e) => setForm({ ...form, racks_count: Number(e.target.value) })}
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">NOC Contact (Email / Phone)</label>
                <input
                  value={form.noc_contact}
                  onChange={(e) => setForm({ ...form, noc_contact: e.target.value })}
                  placeholder="noc-dc@facility.net · +49 69 000000"
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Notes / Rack Locations</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Cage 2B · Racks A01-A04 · MMR Fiber Demarcation"
                  className="w-full rounded border border-slate-200 p-2.5"
                />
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
    </div>
  );
}
