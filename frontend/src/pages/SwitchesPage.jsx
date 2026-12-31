import React, { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Edit3, Plus, RefreshCw, Search, Sparkles, Trash2, Wifi, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { formatBitsPerSec } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import PasswordInput from "../components/PasswordInput";

const IFACE_PER_PAGE = 15;

const EMPTY_FORM = {
  name: "",
  hostname: "",
  vendor: "",
  model: "",
  facility: "",
  mgmt_ip: "",
  poll_type: "mikrotik_ssh",
  snmp_community: "",
  snmp_port: 161,
  api_username: "",
  api_password: "",
  api_port: 22,
  total_ports: 32,
};

export default function SwitchesPage() {
  const { t } = useI18n();
  const { swal, toast } = useAlerts();
  const [items, setItems] = useState([]);
  const [members, setMembers] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState(null);
  const [pollingId, setPollingId] = useState(null);
  const [matchingId, setMatchingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  // Per-switch interface table state (search, Up Only filter, pagination)
  const [searchBySw, setSearchBySw] = useState({});
  const [upOnlyBySw, setUpOnlyBySw] = useState({});
  const [pageBySw, setPageBySw] = useState({});

  const load = useCallback(() => {
    apiGet("/switches").then((d) => setItems(d.items || [])).catch(() => {});
    apiGet("/members?per_page=500").then((d) => setMembers(d.items || [])).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setTestRes(null);
    setShowModal(true);
  };

  const openEdit = (sw) => {
    setEditingId(sw.id);
    setForm({
      name: sw.name || "",
      hostname: sw.hostname || "",
      vendor: sw.vendor || "",
      model: sw.model || "",
      facility: sw.facility || "",
      mgmt_ip: sw.mgmt_ip || "",
      poll_type: sw.poll_type || "mikrotik_ssh",
      snmp_community: sw.snmp_community || "",
      snmp_port: sw.snmp_port || 161,
      api_username: sw.api_username || "",
      api_password: "",
      api_port: sw.api_port || (sw.poll_type === "mikrotik_rest" ? 443 : 22),
      total_ports: sw.total_ports || 32,
    });
    setTestRes(null);
    setShowModal(true);
  };

  const testConn = async () => {
    setTesting(true);
    setTestRes(null);
    try {
      const res = await apiSend("/switches/test", "POST", {
        ...form,
        snmp_port: Number(form.snmp_port || 161),
        api_port: Number(form.api_port || 22),
        total_ports: Number(form.total_ports || 32),
      });
      setTestRes(res);
      if (res.ok) {
        toast({ icon: "success", title: "Connection Verified", text: `${res.identity} · ${res.interface_count} interfaces found` });
      } else {
        swal({ icon: "error", title: "Connection Failed", text: res.error || "Could not reach device." });
      }
    } catch (ex) {
      setTestRes({ ok: false, error: ex.message });
      swal({ icon: "error", title: "Test Failed", text: ex.message });
    } finally {
      setTesting(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        snmp_port: Number(form.snmp_port || 161),
        api_port: Number(form.api_port || 22),
        total_ports: Number(form.total_ports || 32),
      };
      const res = editingId
        ? await apiSend(`/switches/${editingId}`, "PUT", payload)
        : await apiSend("/switches", "POST", payload);
      setShowModal(false);
      setTestRes(null);
      load();
      if (res.poll?.ok) {
        toast({
          icon: "success",
          title: editingId ? "Switch Updated & Polled" : "Switch Connected & Polled",
          text: `${res.poll.interfaces_recorded || 0} interfaces discovered (${res.poll.identity || form.mgmt_ip}).`,
        });
      } else {
        swal({
          icon: "warning",
          title: editingId ? "Switch Saved (Poll Error)" : "Switch Added (Poll Error)",
          text: res.poll?.error || "Device saved, but initial telemetry poll failed. Check firewall/credentials.",
        });
      }
    } catch (ex) {
      swal({ icon: "error", title: "Save Failed", text: ex.message });
    } finally {
      setSaving(false);
    }
  };

  const pollNow = async (id) => {
    setPollingId(id);
    try {
      const res = await apiSend(`/switches/${id}/poll`, "POST");
      load();
      if (res.ok) {
        toast({ icon: "success", title: "Poll Complete", text: `${res.interfaces_recorded} interfaces updated.` });
      } else {
        swal({ icon: "error", title: "Poll Error", text: res.error || "Device unreachable." });
      }
    } catch (ex) {
      swal({ icon: "error", title: "Poll Failed", text: ex.message });
    } finally {
      setPollingId(null);
    }
  };

  const autoMatchPorts = async (sw) => {
    setMatchingId(sw.id);
    try {
      const res = await apiSend(`/switches/${sw.id}/auto-match-ports`, "POST", {});
      const matched = res.matched ?? res.matched_count ?? (Array.isArray(res.matches) ? res.matches.length : 0);
      toast({
        icon: "success",
        title: "Auto-Match Complete",
        text: res.message || `Matched ${matched} port(s) to registered IXP ASNs.`,
      });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Auto-Match Failed", text: ex.message });
    } finally {
      setMatchingId(null);
    }
  };

  const assignPort = async (swId, portName, memberId) => {
    try {
      await apiSend(`/switches/${swId}/assign-port`, "POST", {
        port_name: portName,
        member_id: memberId ? Number(memberId) : null,
      });
      toast({ icon: "success", title: "Port Mapping Saved", text: `${portName} updated.` });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Assign Failed", text: ex.message });
    }
  };

  const remove = async (sw) => {
    const ok = await swal({
      icon: "warning",
      title: "Remove Switch?",
      text: `Remove ${sw.name} (${sw.mgmt_ip}) and its telemetry samples?`,
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/switches/${sw.id}`, "DELETE");
      toast({ icon: "success", title: "Switch Removed" });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("sw.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">Multi-vendor SSH, REST API &amp; SNMP v2c IF-MIB telemetry (MikroTik, Linux OS, Juniper, Cisco, Arista, Fortinet, Nokia, Dell, HPE, Huawei &amp; NVIDIA Mellanox), auto-polled every 30s.</p>
        </div>
        <button type="button" onClick={openAdd} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700">
          <Plus className="h-4 w-4" /> {t("btn.add_switch")}
        </button>
      </div>

      {items.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <div className="text-sm font-semibold text-slate-800">No switches or routers connected</div>
          <p className="text-xs text-slate-500 mt-1">Add a MikroTik RouterOS (SSH/REST) or SNMP v2c switch above to auto-discover ports and collect live traffic.</p>
        </div>
      )}

      {items.map((sw) => {
        const ifaces = sw.polled_interfaces || [];
        const totalIn = ifaces.reduce((acc, i) => acc + Number(i.in_bps || 0), 0);
        const totalOut = ifaces.reduce((acc, i) => acc + Number(i.out_bps || 0), 0);
        const upCount = ifaces.filter((i) => i.oper_status === "up").length;
        const portMemberMap = {};
        (sw.ports || []).forEach((p) => { if (p.port_name) portMemberMap[p.port_name] = p.member_id; });

        const q = (searchBySw[sw.id] || "").trim().toLowerCase();
        const upOnly = Boolean(upOnlyBySw[sw.id]);
        const filtered = ifaces.filter((iface) => {
          if (upOnly && iface.oper_status !== "up") return false;
          if (q) {
            const nameMatch = (iface.port_name || "").toLowerCase().includes(q);
            const descMatch = (iface.description || iface.comment || "").toLowerCase().includes(q);
            if (!nameMatch && !descMatch) return false;
          }
          return true;
        });

        const totalPages = Math.max(1, Math.ceil(filtered.length / IFACE_PER_PAGE));
        const curPage = Math.min(pageBySw[sw.id] || 1, totalPages);
        const startIdx = (curPage - 1) * IFACE_PER_PAGE;
        const pageIfaces = filtered.slice(startIdx, startIdx + IFACE_PER_PAGE);

        return (
          <div key={sw.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${sw.status === "online" ? "bg-emerald-500" : sw.status === "error" ? "bg-red-500" : "bg-amber-500"}`} />
                  <span className="font-mono text-sm font-bold text-slate-900" data-no-translate="1">{sw.name}</span>
                  {(sw.vendor || sw.model) && (
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700" data-no-translate="1">{sw.vendor} {sw.model}</span>
                  )}
                  <span className="rounded bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-mono text-sky-800" data-no-translate="1">{sw.poll_type}</span>
                  {ifaces.length > 0 && (
                    <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono text-emerald-800" data-no-translate="1">
                      {upCount}/{ifaces.length} UP · In {formatBitsPerSec(totalIn)} · Out {formatBitsPerSec(totalOut)}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono" data-no-translate="1">
                  {sw.facility ? `${sw.facility} · ` : ""}Mgmt: {sw.mgmt_ip} · Last Poll: {sw.last_poll_at ? sw.last_poll_at.slice(0, 19).replace("T", " ") + " UTC" : "Not polled yet"}
                </div>
                {sw.last_error && <div className="text-xs text-red-600 mt-1 font-mono" data-no-translate="1">Error: {sw.last_error}</div>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ifaces.length > 0 && (
                  <button
                    type="button"
                    onClick={() => autoMatchPorts(sw)}
                    disabled={matchingId === sw.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${matchingId === sw.id ? "animate-pulse" : ""}`} />
                    {matchingId === sw.id ? "Matching..." : "Auto-Match ASNs"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(sw)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => pollNow(sw.id)}
                  disabled={pollingId === sw.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${pollingId === sw.id ? "animate-spin" : ""}`} /> Poll Now
                </button>
                <button type="button" onClick={() => remove(sw)} className="rounded-md border border-slate-200 p-1.5 text-slate-400 hover:text-red-600" title="Remove Switch">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3">
              {ifaces.length === 0 ? (
                <div className="text-xs text-slate-500">No interfaces discovered yet. Click &quot;Poll Now&quot; or verify SNMP / SSH credentials in Edit.</div>
              ) : (
                <>
                  {/* Interface Search & Filter Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
                      <div className="relative flex-1 max-w-xs">
                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          value={searchBySw[sw.id] || ""}
                          onChange={(e) => {
                            setSearchBySw((prev) => ({ ...prev, [sw.id]: e.target.value }));
                            setPageBySw((prev) => ({ ...prev, [sw.id]: 1 }));
                          }}
                          placeholder="Search interfaces..."
                          className="w-full h-8 rounded-md border border-slate-200 bg-white pl-8 pr-2.5 text-xs font-mono"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 h-8 cursor-pointer select-none text-slate-700">
                        <input
                          type="checkbox"
                          checked={upOnly}
                          onChange={(e) => {
                            setUpOnlyBySw((prev) => ({ ...prev, [sw.id]: e.target.checked }));
                            setPageBySw((prev) => ({ ...prev, [sw.id]: 1 }));
                          }}
                          className="h-3.5 w-3.5 accent-sky-600"
                        />
                        <span>Up Only</span>
                      </label>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">
                      {filtered.length} / {ifaces.length} ports
                    </span>
                  </div>

                  {/* Paginated Interface Table — data-no-translate prevents i18n TreeWalker lag on 87+ ports */}
                  <div className="overflow-x-auto" data-no-translate="1">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Interface</th>
                          <th className="py-2 pr-3 font-semibold">Link</th>
                          <th className="py-2 pr-3 font-semibold">Inbound</th>
                          <th className="py-2 pr-3 font-semibold">Outbound</th>
                          <th className="py-2 font-semibold">Assigned IXP Member (ASN)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {pageIfaces.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center font-sans text-slate-500">
                              No interfaces match your current filter.
                            </td>
                          </tr>
                        ) : (
                          pageIfaces.map((iface) => (
                            <tr key={iface.port_name} className="hover:bg-slate-50">
                              <td className="py-2 pr-3 font-bold text-slate-900">{iface.port_name}</td>
                              <td className="py-2 pr-3">
                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${iface.oper_status === "up" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                  {iface.oper_status}
                                </span>
                              </td>
                              <td className="py-2 pr-3 text-sky-700 tabular-nums">{formatBitsPerSec(iface.in_bps)}</td>
                              <td className="py-2 pr-3 text-emerald-700 tabular-nums">{formatBitsPerSec(iface.out_bps)}</td>
                              <td className="py-2 font-sans">
                                <select
                                  data-no-translate="1"
                                  value={portMemberMap[iface.port_name] || ""}
                                  onChange={(e) => assignPort(sw.id, iface.port_name, e.target.value)}
                                  className="h-7 rounded border border-slate-200 bg-white px-2 text-[11px] max-w-[240px]"
                                >
                                  <option value="">Unassigned / Trunk</option>
                                  {members.map((m) => (
                                    <option key={m.id} value={m.id}>AS{m.asn} · {m.shortname}</option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Footer */}
                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                      <span data-no-translate="1">
                        Page <b>{curPage}</b> / <b>{totalPages}</b> ({startIdx + 1}–{Math.min(startIdx + IFACE_PER_PAGE, filtered.length)} of {filtered.length})
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={curPage <= 1}
                          onClick={() => setPageBySw((prev) => ({ ...prev, [sw.id]: Math.max(1, curPage - 1) }))}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold disabled:opacity-40 hover:bg-slate-50"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" /> Previous
                        </button>
                        <button
                          type="button"
                          disabled={curPage >= totalPages}
                          onClick={() => setPageBySw((prev) => ({ ...prev, [sw.id]: Math.min(totalPages, curPage + 1) }))}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold disabled:opacity-40 hover:bg-slate-50"
                        >
                          Next <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-sm font-bold text-slate-900">{editingId ? "Edit Switch / Router" : "Connect Switch / Router"}</h2>
              <button type="button" onClick={() => setShowModal(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div><label className="block font-medium mb-1">Device Name *</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
              <div><label className="block font-medium mb-1">Management IP *</label><input required value={form.mgmt_ip} onChange={(e) => setForm({ ...form, mgmt_ip: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" placeholder="192.0.2.1" /></div>
              <div><label className="block font-medium mb-1">Vendor / OS</label><input value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} placeholder="MikroTik, Debian, Ubuntu, Juniper, Fortinet, Nokia, Dell, HPE, NVIDIA" className="w-full h-9 rounded border border-slate-200 px-2.5" /></div>
              <div><label className="block font-medium mb-1">Model / NIC / GPU</label><input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="CCR2216, MX480, ConnectX-7, BlueField-3" className="w-full h-9 rounded border border-slate-200 px-2.5" /></div>
              <div>
                <label className="block font-medium mb-1">Polling Driver</label>
                <select value={form.poll_type} onChange={(e) => setForm({ ...form, poll_type: e.target.value, api_port: e.target.value === "mikrotik_rest" ? 443 : 22 })} className="w-full h-9 rounded border border-slate-200 px-2">
                  <optgroup label="Hardware Routers &amp; Carrier Switches">
                    <option value="mikrotik_ssh">MikroTik RouterOS v6/v7 (SSH)</option>
                    <option value="mikrotik_rest">MikroTik RouterOS v7 (REST API)</option>
                    <option value="juniper_ssh">Juniper Junos Modern (SSH)</option>
                    <option value="juniper_legacy_ssh">Juniper Junos Legacy (SSH)</option>
                    <option value="cisco_ssh">Cisco IOS / IOS-XE / IOS-XR / NX-OS (SSH)</option>
                    <option value="arista_ssh">Arista EOS (SSH)</option>
                    <option value="fortinet_ssh">Fortinet FortiGate / FortiOS (SSH)</option>
                    <option value="nokia_ssh">Nokia SR OS / SR Linux (SSH)</option>
                    <option value="dell_ssh">Dell OS10 / PowerSwitch / Force10 (SSH)</option>
                    <option value="hpe_ssh">HPE Aruba AOS-CX / Comware (SSH)</option>
                    <option value="huawei_ssh">Huawei VRP (SSH)</option>
                  </optgroup>
                  <optgroup label="Linux &amp; BSD Router Operating Systems">
                    <option value="debian_ssh">Debian Linux (SSH / BIRD / FRR)</option>
                    <option value="ubuntu_ssh">Ubuntu Server (SSH / BIRD / FRR)</option>
                    <option value="almalinux_ssh">AlmaLinux (SSH / BIRD / FRR)</option>
                    <option value="centos_ssh">CentOS / CentOS Stream (SSH)</option>
                    <option value="rhel_ssh">Red Hat Enterprise Linux / RHEL (SSH)</option>
                    <option value="opensuse_ssh">openSUSE / SLES (SSH)</option>
                    <option value="rocky_ssh">Rocky Linux (SSH)</option>
                    <option value="vyos_ssh">VyOS Router (SSH)</option>
                    <option value="cumulus_ssh">NVIDIA Cumulus Linux (SSH)</option>
                    <option value="sonic_ssh">SONiC / Enterprise SONiC (SSH)</option>
                    <option value="freebsd_ssh">FreeBSD / OPNsense / pfSense (SSH)</option>
                    <option value="linux_ssh">Generic Linux Router (SSH)</option>
                  </optgroup>
                  <optgroup label="SmartNIC, DPU &amp; GPU AI-Fabric">
                    <option value="mellanox_ssh">NVIDIA Mellanox ConnectX / BlueField DPU / GPU Fabric (SSH)</option>
                  </optgroup>
                  <optgroup label="Universal SNMP">
                    <option value="snmp_v2c">SNMP v2c IF-MIB (UDP 161)</option>
                  </optgroup>
                </select>
              </div>
              <div><label className="block font-medium mb-1">Facility / Datacenter</label><input value={form.facility} onChange={(e) => setForm({ ...form, facility: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5" /></div>

              {form.poll_type === "snmp_v2c" ? (
                <>
                  <div><label className="block font-medium mb-1">SNMP Community</label><input value={form.snmp_community} onChange={(e) => setForm({ ...form, snmp_community: e.target.value })} placeholder={editingId ? "(leave blank to keep)" : "public"} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
                  <div><label className="block font-medium mb-1">SNMP Port</label><input type="number" value={form.snmp_port} onChange={(e) => setForm({ ...form, snmp_port: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
                </>
              ) : (
                <>
                  <div><label className="block font-medium mb-1">Username</label><input value={form.api_username} onChange={(e) => setForm({ ...form, api_username: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
                  <div><label className="block font-medium mb-1">Password</label><PasswordInput value={form.api_password} onChange={(e) => setForm({ ...form, api_password: e.target.value })} placeholder={editingId ? "(leave blank to keep)" : ""} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
                  <div><label className="block font-medium mb-1">Port (SSH 22 / REST 443)</label><input type="number" value={form.api_port} onChange={(e) => setForm({ ...form, api_port: e.target.value })} className="w-full h-9 rounded border border-slate-200 px-2.5 font-mono" /></div>
                </>
              )}
            </div>

            {testRes && (
              <div className={`rounded-md border px-3 py-2 font-mono ${testRes.ok ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-700"}`}>
                {testRes.ok
                  ? `CONNECTION OK · ${testRes.identity} · ${testRes.interface_count} interfaces found`
                  : `CONNECTION ERROR: ${testRes.error}`}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <button type="button" onClick={testConn} disabled={testing} className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-100">
                <Wifi className="h-3.5 w-3.5" /> {testing ? "Testing..." : "Test Connection"}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowModal(false)} className="rounded border border-slate-200 px-3 py-1.5">{t("btn.cancel")}</button>
                <button type="submit" disabled={saving} className="rounded bg-sky-600 px-4 py-1.5 font-semibold text-white hover:bg-sky-700">
                  {saving ? "Saving..." : t("btn.save")}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
