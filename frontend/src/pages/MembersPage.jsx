import React, { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, Copy, Cpu, DownloadCloud, KeyRound, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { formatBitsPerSec, formatPortSpeed, memberSlug } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge, { AsnIconStrip, CountryFlag, ROUTER_VENDOR_OPTIONS } from "../components/RouterVendorBadge";

const EMPTY_FORM = {
  asn: "",
  name: "",
  shortname: "",
  org_type: "ISP",
  peering_policy: "Open",
  ipv4: "",
  ipv6: "",
  mac_address: "",
  switch_id: "",
  port_name: "",
  port_speed_mbps: 10000,
  rs_client: true,
  rpki_status: "unknown",
  irr_as_set: "",
  max_prefix_v4: 500,
  max_prefix_v6: 100,
  prefixes_v4: 0,
  prefixes_v6: 0,
  website: "",
  noc_email: "",
  status: "active",
  bgp_state: "Configured",
  router_vendor: "",
  router_model: "",
  country: "",
  is_manrs_member: false,
  is_euroix_member: false,
};

function memberStatusBadge(status) {
  const s = (status || "active").toLowerCase();
  if (s === "quarantine") {
    return (
      <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider text-amber-800">
        QUARANTINE
      </span>
    );
  }
  if (s === "suspended") {
    return (
      <span className="inline-flex items-center rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider text-red-700">
        SUSPENDED
      </span>
    );
  }
  return null;
}

function rpkiBadgeClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "valid") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "invalid") return "bg-red-50 text-red-700 border border-red-200";
  if (s === "not-found") return "bg-amber-50 text-amber-800 border border-amber-200";
  return "bg-slate-100 text-slate-600 border border-slate-200";
}

export default function MembersPage() {
  const { t } = useI18n();
  const { swal, toast } = useAlerts();
  const { me } = useOutletContext() || {};
  const canManage = me?.role === "admin" || (me?.role === "staff" && me?.permissions?.["members.manage"]);

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [switches, setSwitches] = useState([]);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [policyFilter, setPolicyFilter] = useState("");
  const [rpkiFilter, setRpkiFilter] = useState("");
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState(null);
  const [showPdb, setShowPdb] = useState(false);
  const [showEuroix, setShowEuroix] = useState(false);
  const [eixId, setEixId] = useState("");
  const [eixCountry, setEixCountry] = useState("");
  const [eixQuery, setEixQuery] = useState("");
  const [eixApplyProfile, setEixApplyProfile] = useState(true);
  const [eixResults, setEixResults] = useState([]);
  const [eixBusy, setEixBusy] = useState(false);
  const [pdbCountry, setPdbCountry] = useState("");
  const [pdbQuery, setPdbQuery] = useState("");
  const [pdbResults, setPdbResults] = useState([]);
  const [pdbBusy, setPdbBusy] = useState(false);
  const [rpkiBusy, setRpkiBusy] = useState(false);
  const [detectBusy, setDetectBusy] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [provisionBusyId, setProvisionBusyId] = useState(null);
  const [provisionModal, setProvisionModal] = useState(null);
  const [copiedKey, setCopiedKey] = useState("");
  const [err, setErr] = useState("");

  const [form, setForm] = useState(EMPTY_FORM);

  const openAdd = () => {
    setEditId(null);
    setErr("");
    setForm(EMPTY_FORM);
    setShowAdd(true);
  };

  const openEdit = (m) => {
    setEditId(m.id);
    setErr("");
    setForm({
      asn: m.asn ?? "",
      name: m.name || "",
      shortname: m.shortname || "",
      org_type: m.org_type || "ISP",
      peering_policy: m.peering_policy || "Open",
      ipv4: m.ipv4 || "",
      ipv6: m.ipv6 || "",
      mac_address: m.mac_address || "",
      switch_id: m.switch_id ? String(m.switch_id) : "",
      port_name: m.port_name || "",
      port_speed_mbps: Number(m.port_speed_mbps || 10000),
      rs_client: Boolean(m.rs_client),
      rpki_status: m.rpki_status || "unknown",
      irr_as_set: m.irr_as_set || "",
      max_prefix_v4: Number(m.max_prefix_v4 ?? 500),
      max_prefix_v6: Number(m.max_prefix_v6 ?? 100),
      prefixes_v4: Number(m.prefixes_v4 ?? 0),
      prefixes_v6: Number(m.prefixes_v6 ?? 0),
      website: m.website || "",
      noc_email: m.noc_email || "",
      status: m.status || "active",
      bgp_state: m.bgp_state || "Configured",
      router_vendor: m.router_vendor || "",
      router_model: m.router_model || "",
      country: m.country || "",
      is_manrs_member: Boolean(m.is_manrs_member),
      is_euroix_member: Boolean(m.is_euroix_member),
    });
    setShowAdd(true);
  };

  useEffect(() => {
    const id = setTimeout(() => { setDebouncedQ(q); setPage(1); }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
    if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
    if (policyFilter) params.set("policy", policyFilter);
    if (rpkiFilter) params.set("rpki", rpkiFilter);
    apiGet(`/members?${params.toString()}`)
      .then((d) => {
        setItems(d.items || []);
        setTotal(d.total ?? (d.items || []).length);
        setTotalPages(d.total_pages || 1);
        setSelectedIds(new Set());
      })
      .catch(() => {});
  }, [debouncedQ, policyFilter, rpkiFilter, page, perPage]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!canManage) return;
    apiGet("/switches").then((d) => setSwitches(d.items || [])).catch(() => {});
  }, [canManage]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length && items.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((m) => m.id)));
    }
  };

  const lookupAsn = async () => {
    if (!form.asn) return;
    setLookupBusy(true);
    setErr("");
    try {
      const d = await apiGet(`/lookup/asn/${Number(form.asn)}`);
      setForm((f) => ({
        ...f,
        name: d.name || f.name,
        shortname: d.shortname || f.shortname,
        org_type: d.org_type || f.org_type,
        peering_policy: d.peering_policy || f.peering_policy,
        irr_as_set: d.irr_as_set || f.irr_as_set,
        website: d.website || f.website,
        max_prefix_v4: d.max_prefix_v4 || f.max_prefix_v4,
        max_prefix_v6: d.max_prefix_v6 || f.max_prefix_v6,
        prefixes_v4: d.prefixes_v4 || 0,
        prefixes_v6: d.prefixes_v6 || 0,
        rpki_status: d.rpki_status || "unknown",
        country: d.country || f.country,
      }));
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLookupBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    const payload = {
      ...form,
      asn: Number(form.asn),
      switch_id: form.switch_id ? Number(form.switch_id) : null,
      port_speed_mbps: Number(form.port_speed_mbps),
      max_prefix_v4: Number(form.max_prefix_v4 || 0),
      max_prefix_v6: Number(form.max_prefix_v6 || 0),
      prefixes_v4: Number(form.prefixes_v4 || 0),
      prefixes_v6: Number(form.prefixes_v6 || 0),
      rs_client: Boolean(form.rs_client),
      is_manrs_member: Boolean(form.is_manrs_member),
      is_euroix_member: Boolean(form.is_euroix_member),
      status: form.status || "active",
      bgp_state: form.bgp_state || "Configured",
      router_vendor: form.router_vendor || "",
      router_model: (form.router_model || "").trim(),
      country: (form.country || "").trim().toUpperCase().slice(0, 2),
    };
    try {
      if (editId) {
        const res = await apiSend(`/members/${editId}`, "PUT", payload);
        setShowAdd(false);
        setEditId(null);
        toast({ icon: "success", title: "Member Updated", text: `AS${form.asn} (${(res.rpki_status || form.rpki_status || "").toUpperCase()})` });
      } else {
        const res = await apiSend("/members", "POST", payload);
        setShowAdd(false);
        toast({ icon: "success", title: "Member Added", text: `AS${form.asn} (RPKI: ${(res.rpki_status || "").toUpperCase()})` });
      }
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const searchPdb = async () => {
    setPdbBusy(true);
    try {
      const params = new URLSearchParams();
      if (pdbCountry.trim()) params.set("country", pdbCountry.trim());
      if (pdbQuery.trim()) params.set("q", pdbQuery.trim());
      const d = await apiGet(`/peeringdb/ix?${params.toString()}`);
      setPdbResults(d.items || []);
    } finally {
      setPdbBusy(false);
    }
  };

  const importPdb = async (ixId) => {
    setPdbBusy(true);
    try {
      const res = await apiSend("/peeringdb/import", "POST", { ix_id: ixId, apply_ix_settings: false });
      setShowPdb(false);
      toast({ icon: "success", title: "PeeringDB Import Complete", text: `${res.imported_count} members imported (${res.rpki_checked || 0} RPKI-verified).` });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Import Failed", text: ex.message });
    } finally {
      setPdbBusy(false);
    }
  };

  const searchEuroix = async () => {
    setEixBusy(true);
    try {
      const params = new URLSearchParams();
      if (eixId.trim()) params.set("ixf_id", eixId.trim());
      if (eixCountry.trim()) params.set("country", eixCountry.trim());
      if (eixQuery.trim()) params.set("q", eixQuery.trim());
      const d = await apiGet(`/euroix/ixp?${params.toString()}`);
      setEixResults(d.items || []);
    } catch (ex) {
      swal({ icon: "error", title: "Euro-IX Search Failed", text: ex.message });
    } finally {
      setEixBusy(false);
    }
  };

  const importEuroix = async (ixfId) => {
    setEixBusy(true);
    try {
      const res = await apiSend("/euroix/import", "POST", { ixf_id: Number(ixfId), apply_ix_settings: eixApplyProfile });
      setShowEuroix(false);
      toast({
        icon: "success",
        title: "Euro-IX IXPDB Sync Complete",
        text: `${res.ix_name} (#${res.ixf_id}): ${res.imported_count} members imported (${res.rpki_checked || 0} RPKI-verified).`,
      });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Euro-IX Import Failed", text: ex.message });
    } finally {
      setEixBusy(false);
    }
  };

  const refreshAllRpki = async () => {
    setRpkiBusy(true);
    try {
      const res = await apiSend("/members/refresh-rpki", "POST", {});
      toast({ icon: "success", title: "RPKI Verification Complete", text: `Updated ${res.updated} members via live RIPE Stat RPKI API.` });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "RPKI Refresh Failed", text: ex.message });
    } finally {
      setRpkiBusy(false);
    }
  };

  const detectRouters = async () => {
    setDetectBusy(true);
    try {
      const res = await apiSend("/admin/members/detect-routers", "POST", {});
      const detected = res.detected ?? res.updated ?? res.fingerprinted ?? res.count ?? 0;
      const scanned = res.scanned ?? res.total ?? res.checked ?? null;
      const summary =
        res.message ||
        `Fingerprinted ${detected} peer${detected === 1 ? "" : "s"} via MAC/ARP OUI${scanned != null ? ` (${scanned} scanned)` : ""}.`;
      toast({ icon: "success", title: "Router Auto-Detection Complete", text: summary });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Router Detection Failed", text: ex.message });
    } finally {
      setDetectBusy(false);
    }
  };

  const copyCred = async (val, key) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast({ icon: "success", title: "Copied to Clipboard" });
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2000);
    } catch {
      toast({ icon: "error", title: "Copy Failed", text: "Please select and copy manually." });
    }
  };

  const provisionLogin = async (m) => {
    const ok = await swal({
      icon: "warning",
      title: `Create / Reset Portal Login (AS${m.asn})?`,
      text: `This will create or reset the ASN portal login account (username: as${m.asn}) for ${m.shortname || m.name} and issue a new temporary password.`,
      cancelText: t("btn.cancel"),
      confirmText: "Provision Login",
    });
    if (!ok) return;
    setProvisionBusyId(m.id);
    try {
      const res = await apiSend(`/admin/members/${m.id}/provision-login`, "POST", {});
      setProvisionModal({
        asn: m.asn,
        shortname: m.shortname || m.name,
        username: res.username || `as${m.asn}`,
        email: res.email || m.noc_email || "",
        password: res.temporary_password || res.temp_password || res.password || "",
        created: Boolean(res.created),
      });
      toast({
        icon: "success",
        title: `Portal Login Ready (AS${m.asn})`,
        text: `Username: ${res.username || `as${m.asn}`}`,
      });
    } catch (ex) {
      swal({ icon: "error", title: "Portal Login Provisioning Failed", text: ex.message });
    } finally {
      setProvisionBusyId(null);
    }
  };

  const remove = async (id, asn) => {
    const ok = await swal({ icon: "warning", title: `Delete AS${asn}?`, text: "This member record will be removed from the exchange directory.", cancelText: t("btn.cancel"), confirmText: "Delete" });
    if (!ok) return;
    await apiSend(`/members/${id}`, "DELETE");
    toast({ icon: "success", title: "Member Deleted" });
    load();
  };

  const bulkDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    const ok = await swal({
      icon: "warning",
      title: `Delete ${selectedIds.size} Selected Members?`,
      text: "Selected member records will be permanently removed.",
      cancelText: t("btn.cancel"),
      confirmText: "Delete Selected",
    });
    if (!ok) return;
    const res = await apiSend("/members/bulk-delete", "POST", { ids: Array.from(selectedIds) });
    toast({ icon: "success", title: "Bulk Delete Complete", text: `Removed ${res.deleted} members.` });
    load();
  };

  const clearPeeringDbImported = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Remove All Imported Members?",
      text: "All members imported from PeeringDB or Euro-IX IXPDB will be removed in one click. Manually added members stay intact.",
      cancelText: t("btn.cancel"),
      confirmText: "Remove Imported",
    });
    if (!ok) return;
    const res = await apiSend("/members/bulk-delete", "POST", { delete_all: true, org_type: "imported" });
    toast({ icon: "success", title: "Imported Members Cleared", text: `Removed ${res.deleted} imported members.` });
    load();
  };

  const clearAllMembers = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Delete ALL Exchange Members?",
      text: `All ${total} member records will be permanently removed from the database.`,
      cancelText: t("btn.cancel"),
      confirmText: "Delete All",
    });
    if (!ok) return;
    const res = await apiSend("/members/bulk-delete", "POST", { delete_all: true });
    toast({ icon: "success", title: "All Members Cleared", text: `Removed ${res.deleted} members.` });
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("nav.members")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{total} registered ASNs</p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={rpkiBusy || total === 0}
              onClick={refreshAllRpki}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-emerald-600 ${rpkiBusy ? "animate-spin" : ""}`} />
              {rpkiBusy ? "Verifying RPKI..." : "Verify RPKI"}
            </button>
            <button
              type="button"
              disabled={detectBusy || total === 0}
              onClick={detectRouters}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              {detectBusy ? (
                <RefreshCw className="h-3.5 w-3.5 text-amber-600 animate-spin" />
              ) : (
                <Cpu className="h-3.5 w-3.5 text-amber-600" />
              )}
              {detectBusy ? "Detecting Routers..." : "Auto-Detect Routers (ARP/OUI)"}
            </button>
            <button
              type="button"
              onClick={() => { setShowEuroix(true); }}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <DownloadCloud className="h-4 w-4" /> Import from Euro-IX (IXPDB)
            </button>
            <button
              type="button"
              onClick={() => { setShowPdb(true); searchPdb(); }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <DownloadCloud className="h-4 w-4 text-sky-600" /> Import from PeeringDB
            </button>
            {total > 0 && (
              <button
                type="button"
                onClick={clearPeeringDbImported}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove Imported
              </button>
            )}
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> {t("btn.add_member")}
            </button>
          </div>
        )}
      </div>

      {/* Search, Filter & Bulk Actions Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ASN, organization, IPv4, IPv6..." className="w-full h-9 rounded-md border border-slate-200 bg-white pl-9 pr-3 text-xs" />
        </div>
        <select value={policyFilter} onChange={(e) => { setPolicyFilter(e.target.value); setPage(1); }} className="h-9 rounded-md border border-slate-200 px-2.5 text-xs">
          <option value="">All Policies</option>
          <option value="Open">Open</option>
          <option value="Selective">Selective</option>
          <option value="Restrictive">Restrictive</option>
        </select>
        <select value={rpkiFilter} onChange={(e) => { setRpkiFilter(e.target.value); setPage(1); }} className="h-9 rounded-md border border-slate-200 px-2.5 text-xs">
          <option value="">All RPKI States</option>
          <option value="valid">Valid</option>
          <option value="not-found">Not Found</option>
          <option value="invalid">Invalid</option>
          <option value="unannounced">Unannounced</option>
        </select>
        <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} className="h-9 rounded-md border border-slate-200 px-2.5 text-xs">
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>
        {canManage && selectedIds.size > 0 && (
          <button
            type="button"
            onClick={bulkDeleteSelected}
            className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3 h-9 text-xs font-semibold text-white hover:bg-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete Selected ({selectedIds.size})
          </button>
        )}
        {canManage && total > 0 && (
          <button
            type="button"
            onClick={clearAllMembers}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 h-9 text-[11px] font-semibold text-red-600 hover:bg-red-50"
          >
            Clear All
          </button>
        )}
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-500">
            {debouncedQ.trim() || policyFilter || rpkiFilter
              ? "No members match your current filters."
              : "No members registered yet."}
          </div>
        ) : (
          items.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {canManage && (
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selectedIds.has(m.id)}
                      onChange={() => toggleSelect(m.id)}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AsnIconStrip country={m.country} vendor={m.router_vendor} model={m.router_model} rsClient={m.rs_client} size="sm" />
                      <Link to={`/members/${memberSlug(m)}`} className="font-mono font-bold text-sky-700 hover:underline" data-no-translate="1">
                        AS{m.asn}
                      </Link>
                      <span className="text-slate-300">·</span>
                      <Link to={`/members/${memberSlug(m)}`} className="font-semibold text-slate-900 hover:text-sky-700 truncate" data-no-translate="1">
                        {m.shortname}
                      </Link>
                      {memberStatusBadge(m.status)}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5" data-no-translate="1">{m.name}</div>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 shrink-0" data-no-translate="1">
                  {formatPortSpeed(m.port_speed_mbps)}
                </span>
              </div>

              {(m.is_manrs_member || m.is_euroix_member || m.router_model) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {m.router_model && (
                    <span className="text-[10.5px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5" data-no-translate="1">
                      {m.router_model}
                    </span>
                  )}
                  <MemberBadges isManrs={m.is_manrs_member} isEuroix={m.is_euroix_member} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-[11px]">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Peering IPs</div>
                  <div className="font-mono text-slate-800 truncate" data-no-translate="1">{m.ipv4 || "—"}</div>
                  {m.ipv6 && <div className="font-mono text-[10px] text-slate-400 truncate" data-no-translate="1">{m.ipv6}</div>}
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Policy / Traffic</div>
                  <div className="text-slate-700">{m.peering_policy}</div>
                  <div className="font-mono text-slate-800" data-no-translate="1">
                    {m.has_real_traffic ? formatBitsPerSec(m.current_in_bps ?? Number(m.current_in_gbps || 0) * 1e9) : "—"}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-mono font-semibold uppercase ${rpkiBadgeClass(m.rpki_status)}`}>
                  <ShieldCheck className="h-3 w-3" /> {m.rpki_status || "not-found"}
                </span>
                <div className="flex items-center gap-2.5">
                  <Link to={`/members/${memberSlug(m)}`} className="text-sky-700 font-semibold hover:underline">Details</Link>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        disabled={provisionBusyId === m.id}
                        onClick={() => provisionLogin(m)}
                        className="text-amber-600 hover:text-amber-700 disabled:opacity-40"
                        title="Create / Reset ASN Portal Login"
                        aria-label={`Create or reset portal login for AS${m.asn}`}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        className="text-slate-600 hover:text-sky-700"
                        title="Edit Member"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(m.id, m.asn)}
                        className="text-red-600 hover:text-red-700"
                        title="Delete member"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              {canManage && (
                <th className="px-3 py-3 w-8">
                  <input type="checkbox" checked={items.length > 0 && selectedIds.size === items.length} onChange={toggleSelectAll} />
                </th>
              )}
              <th className="px-4 py-3 font-semibold">{t("tbl.asn")}</th>
              <th className="px-4 py-3 font-semibold">{t("tbl.member")}</th>
              <th className="px-4 py-3 font-semibold">{t("tbl.policy")}</th>
              <th className="px-4 py-3 font-semibold">{t("tbl.speed")}</th>
              <th className="px-4 py-3 font-semibold">{t("tbl.ipv4")}</th>
              <th className="px-4 py-3 font-semibold">{t("tbl.rpki")}</th>
              <th className="px-4 py-3 font-semibold text-right">{t("tbl.traffic")}</th>
              <th className="px-4 py-3 font-semibold text-right">{t("tbl.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                  {debouncedQ.trim() || policyFilter || rpkiFilter
                    ? "No members match your current filters."
                    : "No members registered yet."}
                </td>
              </tr>
            ) : (
              items.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50">
                  {canManage && (
                    <td className="px-3 py-3">
                      <input type="checkbox" checked={selectedIds.has(m.id)} onChange={() => toggleSelect(m.id)} />
                    </td>
                  )}
                  <td className="px-4 py-3 whitespace-nowrap" data-no-translate="1">
                    <div className="inline-flex items-center gap-2">
                      <AsnIconStrip country={m.country} vendor={m.router_vendor} model={m.router_model} rsClient={m.rs_client} size="sm" />
                      <Link to={`/members/${memberSlug(m)}`} className="font-mono font-bold text-sky-700 hover:underline">AS{m.asn}</Link>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link to={`/members/${memberSlug(m)}`} className="font-semibold text-slate-900 hover:text-sky-700" data-no-translate="1">{m.shortname}</Link>
                      <MemberBadges isManrs={m.is_manrs_member} isEuroix={m.is_euroix_member} />
                      {memberStatusBadge(m.status)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5" data-no-translate="1">{m.name}</div>
                  </td>
                  <td className="px-4 py-3">{m.peering_policy}</td>
                  <td className="px-4 py-3 font-mono" data-no-translate="1">{formatPortSpeed(m.port_speed_mbps)}</td>
                  <td className="px-4 py-3 font-mono text-[11px]" data-no-translate="1">
                    <div>{m.ipv4 || "—"}</div>
                    <div className="text-slate-400">{m.ipv6 || "—"}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-mono font-semibold uppercase ${rpkiBadgeClass(m.rpki_status)}`}>
                      <ShieldCheck className="h-3 w-3" /> {m.rpki_status || "not-found"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono" data-no-translate="1">
                    {m.has_real_traffic ? formatBitsPerSec(m.current_in_bps ?? Number(m.current_in_gbps || 0) * 1e9) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Link to={`/members/${memberSlug(m)}`} className="text-sky-700 font-semibold hover:underline mr-2.5">Details</Link>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={provisionBusyId === m.id}
                          onClick={() => provisionLogin(m)}
                          className="text-amber-600 hover:text-amber-700 mr-2 disabled:opacity-40"
                          title="Create / Reset ASN Portal Login"
                          aria-label={`Create or reset portal login for AS${m.asn}`}
                        >
                          <KeyRound className="h-3.5 w-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(m)}
                          className="text-slate-600 hover:text-sky-700 mr-2"
                          title="Edit Member"
                        >
                          <Pencil className="h-3.5 w-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(m.id, m.asn)}
                          className="text-red-600 hover:text-red-700"
                          title="Delete member"
                        >
                          <Trash2 className="h-3.5 w-3.5 inline" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>Page <b>{page}</b> of <b>{totalPages}</b> ({total} members)</span>
          <div className="inline-flex items-center gap-1.5">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold disabled:opacity-40 hover:bg-slate-50">
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold disabled:opacity-40 hover:bg-slate-50">
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Add / Edit Member Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={submit} className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3.5 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">{editId ? "Edit Member" : t("btn.add_member")}</h2>
              <button type="button" onClick={() => { setShowAdd(false); setEditId(null); }}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            {err && <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-red-700">{err}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-medium mb-1">ASN *</label>
                <div className="flex gap-1.5">
                  <input required type="number" value={form.asn} onChange={(e) => setForm({ ...form, asn: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
                  <button type="button" onClick={lookupAsn} disabled={lookupBusy} className="rounded border border-slate-200 px-2.5 font-semibold text-sky-700 hover:bg-sky-50 whitespace-nowrap">
                    {lookupBusy ? "..." : "Lookup"}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Shortname *</label>
                <input required value={form.shortname} onChange={(e) => setForm({ ...form, shortname: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5" />
              </div>
              <div>
                <label className="block font-medium mb-1">Organization Name *</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5" />
              </div>
              <div>
                <label className="block font-medium mb-1">Peering IPv4</label>
                <input value={form.ipv4} onChange={(e) => setForm({ ...form, ipv4: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">Peering IPv6</label>
                <input value={form.ipv6} onChange={(e) => setForm({ ...form, ipv6: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">MAC Address</label>
                <input value={form.mac_address} onChange={(e) => setForm({ ...form, mac_address: e.target.value })} placeholder="00:11:22:33:44:55" className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">IRR AS-SET</label>
                <input value={form.irr_as_set} onChange={(e) => setForm({ ...form, irr_as_set: e.target.value })} placeholder="AS-EXAMPLE" className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">Peering Policy</label>
                <select value={form.peering_policy} onChange={(e) => setForm({ ...form, peering_policy: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <option value="Open">Open</option>
                  <option value="Selective">Selective</option>
                  <option value="Restrictive">Restrictive</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Port Speed</label>
                <select value={form.port_speed_mbps} onChange={(e) => setForm({ ...form, port_speed_mbps: Number(e.target.value) })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <option value={1000}>1G</option>
                  <option value={10000}>10G</option>
                  <option value={25000}>25G</option>
                  <option value={40000}>40G</option>
                  <option value={100000}>100G</option>
                  <option value={400000}>400G</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Switch</label>
                <select value={form.switch_id} onChange={(e) => setForm({ ...form, switch_id: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <option value="">Unassigned</option>
                  {switches.map((sw) => <option key={sw.id} value={sw.id}>{sw.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Switch Port</label>
                <input value={form.port_name} onChange={(e) => setForm({ ...form, port_name: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">Port Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <option value="active">Active</option>
                  <option value="quarantine">Quarantine</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">BGP State</label>
                <select value={form.bgp_state} onChange={(e) => setForm({ ...form, bgp_state: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <option value="Established">Established</option>
                  <option value="Configured">Configured</option>
                  <option value="Idle">Idle</option>
                  <option value="AdminDown">AdminDown</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">NOC Email</label>
                <input type="email" value={form.noc_email} onChange={(e) => setForm({ ...form, noc_email: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5" />
              </div>
              <div>
                <label className="block font-medium mb-1">Website</label>
                <input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://example.net" className="w-full h-9 rounded border border-slate-200 px-2.5" />
              </div>
              <div>
                <label className="block font-medium mb-1">Max Prefix (IPv4)</label>
                <input type="number" min={0} value={form.max_prefix_v4} onChange={(e) => setForm({ ...form, max_prefix_v4: Number(e.target.value) })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="block font-medium mb-1">Max Prefix (IPv6)</label>
                <input type="number" min={0} value={form.max_prefix_v6} onChange={(e) => setForm({ ...form, max_prefix_v6: Number(e.target.value) })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" />
              </div>
              <div>
                <label className="flex items-center justify-between gap-2 font-medium mb-1">
                  <span>Router / OS Platform</span>
                  {form.router_vendor && <RouterVendorBadge vendor={form.router_vendor} model={form.router_model} />}
                </label>
                <select value={form.router_vendor} onChange={(e) => setForm({ ...form, router_vendor: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2">
                  {ROUTER_VENDOR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Router Model / Version <span className="text-slate-400 font-normal">(optional)</span></label>
                <input value={form.router_model} onChange={(e) => setForm({ ...form, router_model: e.target.value })} placeholder="e.g. CCR2216, MX204, Proxmox VE" className="w-full h-9 rounded border border-slate-200 px-2.5" />
              </div>
              <div>
                <label className="flex items-center justify-between gap-2 font-medium mb-1">
                  <span>Country (ISO-2)</span>
                  {form.country && <CountryFlag country={form.country} size="sm" />}
                </label>
                <input
                  value={form.country}
                  maxLength={2}
                  onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })}
                  placeholder="TR, DE, NL, US..."
                  className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono uppercase"
                />
              </div>
            </div>

            {/* Governance, Route Server & Compliance Badges */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={Boolean(form.rs_client)}
                  onChange={(e) => setForm({ ...form, rs_client: e.target.checked })}
                />
                <span>Route Server Client</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-emerald-800">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_manrs_member)}
                  onChange={(e) => setForm({ ...form, is_manrs_member: e.target.checked })}
                />
                <span>MANRS Participant</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-sky-800">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_euroix_member)}
                  onChange={(e) => setForm({ ...form, is_euroix_member: e.target.checked })}
                />
                <span>Euro-IX Member</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => { setShowAdd(false); setEditId(null); }} className="rounded border border-slate-200 px-3 py-1.5">{t("btn.cancel")}</button>
              <button type="submit" className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white">{t("btn.save")}</button>
            </div>
          </form>
        </div>
      )}

      {/* Euro-IX IXPDB Import Modal */}
      {showEuroix && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3 text-xs max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Import Exchange &amp; Members from Euro-IX IXPDB</h2>
                <p className="text-[11px] text-slate-500">Pulls live IXP profile, Peering LAN &amp; IX-F member list directly from Euro-IX IXPDB (works even without PeeringDB).</p>
              </div>
              <button type="button" onClick={() => setShowEuroix(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input value={eixId} onChange={(e) => setEixId(e.target.value.replace(/[^0-9]/g, ""))} placeholder="IX-F ID (e.g. 1523)" className="w-36 h-9 rounded border border-slate-200 px-2.5 font-mono" />
              <input value={eixCountry} onChange={(e) => setEixCountry(e.target.value.toUpperCase())} placeholder="Country (e.g. TR)" className="w-28 h-9 rounded border border-slate-200 px-2.5 font-mono" />
              <input value={eixQuery} onChange={(e) => setEixQuery(e.target.value)} placeholder="Exchange name..." className="flex-1 min-w-[140px] h-9 rounded border border-slate-200 px-2.5" />
              <button type="button" onClick={searchEuroix} disabled={eixBusy} className="rounded bg-slate-900 px-4 h-9 font-semibold text-white">
                {eixBusy ? "Searching..." : "Search"}
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
              <input type="checkbox" checked={eixApplyProfile} onChange={(e) => setEixApplyProfile(e.target.checked)} />
              <span>Also auto-fill Exchange Profile (Name, City, Country, Peering LAN, Euro-IX / MANRS badges)</span>
            </label>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {eixResults.length === 0 ? (
                <div className="p-6 text-center text-slate-500">Enter an Euro-IX IX-F ID or search by country/name to load exchanges.</div>
              ) : (
                eixResults.map((ix) => (
                  <div key={ix.ixf_id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50">
                    <div>
                      <div className="font-semibold text-slate-900">{ix.name} <span className="text-sky-700 font-mono">IX-F #{ix.ixf_id}</span></div>
                      <div className="text-[11px] text-slate-500">
                        {ix.city}, {ix.country} · {ix.participant_count} participants · {ix.ixfexport ? "IX-F Feed Ready" : "Profile Only"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={eixBusy}
                      onClick={() => importEuroix(ix.ixf_id)}
                      className="rounded bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      {eixBusy ? "Importing..." : "Sync & Import"}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* PeeringDB Import Modal */}
      {showPdb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3 text-xs max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">Import Real Members from PeeringDB</h2>
              <button type="button" onClick={() => setShowPdb(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input value={pdbCountry} onChange={(e) => setPdbCountry(e.target.value.toUpperCase())} placeholder="Country ISO (e.g. DE, TR, NL)" className="w-44 h-9 rounded border border-slate-200 px-2.5 font-mono" />
              <input value={pdbQuery} onChange={(e) => setPdbQuery(e.target.value)} placeholder="Exchange name..." className="flex-1 min-w-[160px] h-9 rounded border border-slate-200 px-2.5" />
              <button type="button" onClick={searchPdb} disabled={pdbBusy} className="rounded bg-slate-900 px-4 h-9 font-semibold text-white">
                {pdbBusy ? "Searching..." : "Search"}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {pdbResults.length === 0 ? (
                <div className="p-6 text-center text-slate-500">Enter a country code or exchange name and click Search.</div>
              ) : (
                pdbResults.map((ix) => (
                  <div key={ix.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50">
                    <div>
                      <div className="font-semibold text-slate-900">{ix.name} <span className="text-slate-400 font-mono">#{ix.id}</span></div>
                      <div className="text-[11px] text-slate-500">{ix.city}, {ix.country} · {ix.net_count} networks</div>
                    </div>
                    <button
                      type="button"
                      disabled={pdbBusy}
                      onClick={() => importPdb(ix.id)}
                      className="rounded bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                    >
                      {pdbBusy ? "Importing..." : "Import"}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Provisioned ASN Portal Login Credentials Modal */}
      {provisionModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setProvisionModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                <div className="h-7 w-7 rounded-lg border border-amber-200 bg-amber-50 flex items-center justify-center text-amber-600 shrink-0">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    Portal Login (AS{provisionModal.asn})
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate">{provisionModal.shortname}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProvisionModal(null)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900">
                {provisionModal.created
                  ? "New ASN member portal account created. Share these credentials securely with the member NOC."
                  : "ASN member portal password reset. Copy this temporary password now — it will not be shown again."}
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Username
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      data-no-translate="1"
                      className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-bold text-slate-900 select-all"
                    >
                      {provisionModal.username}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyCred(provisionModal.username, "username")}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-slate-600 hover:bg-slate-50"
                      title="Copy username"
                    >
                      {copiedKey === "username" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {provisionModal.email && (
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Email
                    </div>
                    <div className="flex items-center gap-2">
                      <code
                        data-no-translate="1"
                        className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 select-all truncate"
                      >
                        {provisionModal.email}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyCred(provisionModal.email, "email")}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-slate-600 hover:bg-slate-50"
                        title="Copy email"
                      >
                        {copiedKey === "email" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Temporary Password
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      data-no-translate="1"
                      className="flex-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 font-mono text-xs font-bold text-amber-900 select-all break-all"
                    >
                      {provisionModal.password || "—"}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyCred(provisionModal.password, "password")}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-slate-600 hover:bg-slate-50"
                      title="Copy temporary password"
                    >
                      {copiedKey === "password" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  const bundle = [
                    `Portal Login: ${window.location.origin}/login`,
                    `Username: ${provisionModal.username}`,
                    provisionModal.email ? `Email: ${provisionModal.email}` : null,
                    `Temporary Password: ${provisionModal.password}`,
                  ]
                    .filter(Boolean)
                    .join("\n");
                  copyCred(bundle, "all");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copiedKey === "all" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === "all" ? "Copied Credentials!" : "Copy All Credentials"}</span>
              </button>
              <button
                type="button"
                onClick={() => setProvisionModal(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
