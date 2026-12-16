import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Cpu, Gauge, Plus, RefreshCw, Router, Server, Trash2 } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "./PaginationBar";
import PasswordInput from "./PasswordInput";

function fmtPortSpeed(mbps) {
  const n = Number(mbps || 0);
  if (n <= 0) return "Auto";
  if (n >= 1000) {
    const g = n / 1000;
    return `${Number.isInteger(g) ? g : g.toFixed(1)}G`;
  }
  return `${n}M`;
}

function UplinkBadge({ node }) {
  if (!node) return null;
  const spd = fmtPortSpeed(node.port_speed_mbps);
  if (node.uplink_auto && node.uplink_iface) {
    return (
      <span
        data-no-translate="1"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700"
      >
        <Cpu className="h-2.5 w-2.5 shrink-0" />
        {spd} ({node.uplink_iface} auto)
      </span>
    );
  }
  if (node.uplink_auto) {
    return (
      <span
        data-no-translate="1"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700"
      >
        <Cpu className="h-2.5 w-2.5 shrink-0" />
        {spd} (auto)
      </span>
    );
  }
  return (
    <span
      data-no-translate="1"
      className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
    >
      {spd}
    </span>
  );
}

export default function AdminSpeedTestSettings() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [stCfg, setStCfg] = useState(null);
  const [nodes, setNodes] = useState([]);
  const [saving, setSaving] = useState(false);
  const [checkingId, setCheckingId] = useState(null);
  const [lastInstallCmd, setLastInstallCmd] = useState("");
  const [nodeSearch, setNodeSearch] = useState("");
  const [nodePage, setNodePage] = useState(1);
  const [nodePageSize, setNodePageSize] = useState(10);
  const [form, setForm] = useState({
    name: "",
    node_type: "mikrotik",
    asn: "",
    org_name: "",
    location: "",
    country_code: "",
    host: "",
    port: 22,
    scheme: "http",
    port_speed_mbps: "",
    router_username: "",
    router_password: "",
    btest_enabled: true,
    enabled: true,
    notes: "",
  });

  const load = async () => {
    try {
      const [s, n] = await Promise.all([
        apiGet("/admin/speedtest/settings"),
        apiGet("/admin/speedtest/nodes"),
      ]);
      setStCfg(s.settings);
      setNodes(n.nodes || []);
    } catch (ex) {
      swal({ icon: "error", title: t("Failed to Load Speed Test Settings"), text: ex.message });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredNodes = useMemo(() => {
    const q = nodeSearch.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((n) =>
      [n.name, n.node_type, n.host, n.location, n.asn ? `AS${n.asn}` : "", n.status, n.uplink_iface]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [nodes, nodeSearch]);

  const pagedNodes = useMemo(() => {
    const start = (nodePage - 1) * nodePageSize;
    return filteredNodes.slice(start, start + nodePageSize);
  }, [filteredNodes, nodePage, nodePageSize]);

  const saveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiSend("/admin/speedtest/settings", "PUT", stCfg);
      setStCfg(res.settings);
      toast({ icon: "success", title: t("Speed Test Settings Saved") });
    } catch (ex) {
      swal({ icon: "error", title: t("Save Failed"), text: ex.message });
    } finally {
      setSaving(false);
    }
  };

  const addNode = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        asn: form.asn ? Number(form.asn) : null,
        port: Number(form.port) || (form.node_type === "mikrotik" ? 22 : 8099),
        port_speed_mbps: form.port_speed_mbps ? Number(form.port_speed_mbps) : 0,
      };
      const res = await apiSend("/admin/speedtest/nodes", "POST", payload);
      if (res.node_type !== "mikrotik" && res.install_command) {
        setLastInstallCmd(res.install_command);
      }
      setForm({
        name: "",
        node_type: "mikrotik",
        asn: "",
        org_name: "",
        location: "",
        country_code: "",
        host: "",
        port: 22,
        scheme: "http",
        port_speed_mbps: "",
        router_username: "",
        router_password: "",
        btest_enabled: true,
        enabled: true,
        notes: "",
      });
      await load();
      toast({ icon: "success", title: t("Speed Test Node Registered") });
    } catch (ex) {
      swal({ icon: "error", title: t("Could Not Add Node"), text: ex.message });
    }
  };

  const toggleNode = async (node) => {
    try {
      await apiSend(`/admin/speedtest/nodes/${node.id}`, "PUT", { enabled: !node.enabled });
      await load();
      toast({ icon: "success", title: !node.enabled ? t("Node Enabled") : t("Node Disabled") });
    } catch (ex) {
      swal({ icon: "error", title: t("Update Failed"), text: ex.message });
    }
  };

  const checkNode = async (node) => {
    setCheckingId(node.id);
    try {
      const res = await apiSend(`/admin/speedtest/nodes/${node.id}/check`, "POST", {});
      await load();
      swal({
        icon: res.online ? "success" : "warning",
        title: `${node.name}: ${res.online ? "ONLINE" : "UNREACHABLE"}`,
        text: `ICMP Avg: ${res.icmp?.avg_ms ?? 0} ms (Loss ${res.icmp?.packet_loss_pct ?? 100}%) | TCP: ${
          res.tcp?.reachable ? `${res.tcp.handshake_ms} ms (:${res.tcp.port})` : "closed"
        }${res.router_identity ? ` | RouterOS: ${res.router_identity}` : ""}`,
      });
    } catch (ex) {
      swal({ icon: "error", title: t("Health Check Failed"), text: ex.message });
    } finally {
      setCheckingId(null);
    }
  };

  const deleteNode = async (node) => {
    const ok = await swal({
      icon: "warning",
      title: `${t("Remove")} ${node.name}?`,
      text: t("This node will be removed from the Speed Test directory."),
      confirmText: t("Remove"),
      cancelText: t("Cancel"),
    });
    if (!ok) return;
    try {
      await apiSend(`/admin/speedtest/nodes/${node.id}`, "DELETE");
      await load();
      toast({ icon: "success", title: t("Node Removed") });
    } catch (ex) {
      swal({ icon: "error", title: t("Delete Failed"), text: ex.message });
    }
  };

  if (!stCfg) {
    return <div className="py-8 text-center text-xs text-slate-500">{t("Loading Speed Test configuration...")}</div>;
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Master Switch & Limits */}
      <form onSubmit={saveSettings} className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
            <Gauge className="h-4 w-4 text-sky-600" /> {t("Speed Test Engine Configuration")}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
          >
            <Check className="h-4 w-4" /> {saving ? t("Saving...") : t("Save Speed Test Settings")}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              k: "speedtest_enabled",
              title: t("Enable Speed Test System"),
              desc: t("Master switch (ON by default). Disabling hides Speed Test across Network Tools."),
            },
            {
              k: "speedtest_public_enabled",
              title: t("Allow Public (Guest) Tests"),
              desc: t("Allow unauthenticated visitors to run speed tests; disable for members-only."),
            },
            {
              k: "speedtest_allow_member_nodes",
              title: t("Allow Member ASN Nodes"),
              desc: t("Allow verified ASN operators to deploy 1-line bash Speed Test nodes from Profile."),
            },
          ].map((item) => (
            <label
              key={item.k}
              className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(stCfg[item.k])}
                onChange={(e) => setStCfg({ ...stCfg, [item.k]: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-sky-600"
              />
              <div>
                <div className="font-bold text-slate-900">{item.title}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
              </div>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { k: "speedtest_max_download_mb", label: t("Max Download (MB)"), min: 5, max: 2000 },
            { k: "speedtest_max_upload_mb", label: t("Max Upload (MB)"), min: 5, max: 1000 },
            { k: "speedtest_default_streams", label: t("Default Streams"), min: 1, max: 16 },
            { k: "speedtest_ping_count", label: t("Ping Samples"), min: 5, max: 50 },
            { k: "speedtest_test_duration_sec", label: t("Test Window (sec)"), min: 5, max: 30 },
            { k: "speedtest_rate_limit_per_hour", label: t("Max Tests / IP / Hr"), min: 0, max: 5000 },
          ].map((f) => (
            <div key={f.k}>
              <label className="block font-semibold text-slate-700 mb-1">{f.label}</label>
              <input
                type="number"
                min={f.min}
                max={f.max}
                value={stCfg[f.k] ?? ""}
                onChange={(e) => setStCfg({ ...stCfg, [f.k]: Number(e.target.value) })}
                className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono"
              />
            </div>
          ))}
        </div>
      </form>

      {/* Register Speed Test / MikroTik Router Node */}
      <form onSubmit={addNode} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
          <Router className="h-4 w-4 text-sky-600" />{" "}
          {t("Register Speed Test Node (MikroTik Router / Member VPS Agent / Exchange Node)")}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("Node Name")}</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Frankfurt Core Router"
              className="w-full h-9 rounded-md border border-slate-200 px-3"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("Node Type")}</label>
            <select
              value={form.node_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  node_type: e.target.value,
                  port: e.target.value === "mikrotik" ? 22 : 8099,
                })
              }
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
            >
              <option value="mikrotik">{t("MikroTik RouterOS Probe")}</option>
              <option value="member_agent">{t("Linux VPS Speedtest Agent (1-Line Bash)")}</option>
              <option value="exchange">{t("Exchange Secondary Node")}</option>
              <option value="target_probe">{t("ICMP / TCP Target Probe")}</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("Host / IP Address")}</label>
            <input
              required
              value={form.host}
              onChange={(e) => setForm({ ...form, host: e.target.value })}
              placeholder="e.g. 192.0.2.10"
              className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t("Port")}</label>
              <input
                type="number"
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t("ASN")}</label>
              <input
                type="number"
                value={form.asn}
                onChange={(e) => setForm({ ...form, asn: e.target.value })}
                placeholder={t("Optional")}
                className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("Location / PoP")}</label>
            <input
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              placeholder="e.g. Frankfurt, DE"
              className="w-full h-9 rounded-md border border-slate-200 px-3"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t("Uplink Speed (Auto-detected from NIC)")}
            </label>
            <input
              type="number"
              min={0}
              max={400000}
              value={form.port_speed_mbps}
              onChange={(e) => setForm({ ...form, port_speed_mbps: e.target.value })}
              placeholder={t("Auto (optional Mbps)")}
              className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              {t("Optional: the OpenIX agent automatically reads the server's NIC link speed on heartbeat.")}
            </p>
          </div>
          {form.node_type === "mikrotik" && (
            <>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t("RouterOS SSH User")}</label>
                <input
                  value={form.router_username}
                  onChange={(e) => setForm({ ...form, router_username: e.target.value })}
                  className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t("RouterOS SSH Password")}</label>
                <PasswordInput
                  value={form.router_password}
                  onChange={(e) => setForm({ ...form, router_password: e.target.value })}
                  className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                />
              </div>
            </>
          )}
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> {t("Register Speed Test Node")}
          </button>
        </div>

        {lastInstallCmd && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sky-900">{t("1-Line VPS Agent Installer Command")}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(lastInstallCmd);
                  toast({ icon: "success", title: t("Installer Command Copied") });
                }}
                className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-white font-semibold"
              >
                <Copy className="h-3 w-3" /> {t("Copy")}
              </button>
            </div>
            <code
              className="block rounded bg-slate-900 text-emerald-300 p-2.5 font-mono text-[11px] break-all"
              data-no-translate="1"
            >
              {lastInstallCmd}
            </code>
          </div>
        )}
      </form>

      {/* Nodes Fleet Table with Live Search & PaginationBar */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-slate-900 flex items-center gap-2">
          <Server className="h-4 w-4 text-sky-600" /> {t("Registered Speed Test Fleet")} ({nodes.length})
        </div>

        <div className="px-4 border-b border-slate-100">
          <PaginationBar
            compact
            total={filteredNodes.length}
            page={nodePage}
            pageSize={nodePageSize}
            onPageChange={setNodePage}
            onPageSizeChange={setNodePageSize}
            search={nodeSearch}
            onSearchChange={setNodeSearch}
            searchPlaceholder="Search fleet nodes, host, ASN..."
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-no-translate="1">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="px-4 py-2 font-semibold">{t("Node")}</th>
                <th className="px-4 py-2 font-semibold">{t("Type")}</th>
                <th className="px-4 py-2 font-semibold">{t("Host:Port")}</th>
                <th className="px-4 py-2 font-semibold">{t("ASN / Location")}</th>
                <th className="px-4 py-2 font-semibold">{t("Uplink")}</th>
                <th className="px-4 py-2 font-semibold">{t("RTT / Status")}</th>
                <th className="px-4 py-2 font-semibold text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedNodes.map((n) => (
                <tr key={n.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{n.name}</td>
                  <td className="px-4 py-2.5 font-mono uppercase text-[11px]">{n.node_type}</td>
                  <td className="px-4 py-2.5 font-mono">
                    {n.host}:{n.port}
                  </td>
                  <td className="px-4 py-2.5">
                    {n.asn ? <span className="font-mono text-sky-700 mr-1.5">AS{n.asn}</span> : null}
                    <span className="text-slate-600">{n.location || "—"}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <UplinkBadge node={n} />
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase mr-1.5 ${
                        n.status === "online" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {n.status}
                    </span>
                    {n.last_rtt_ms != null ? `${n.last_rtt_ms}ms` : ""}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      onClick={() => checkNode(n)}
                      disabled={checkingId === n.id}
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <RefreshCw className={`h-3 w-3 inline mr-1 ${checkingId === n.id ? "animate-spin" : ""}`} />
                      {t("Probe")}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleNode(n)}
                      className={`rounded px-2 py-1 font-semibold ${
                        n.enabled
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}
                    >
                      {n.enabled ? t("Active") : t("Paused")}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteNode(n)}
                      className="rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {pagedNodes.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    {nodes.length === 0
                      ? t(
                          "No external Speed Test nodes registered yet (the built-in Exchange Core node is always active when Speed Test is enabled)."
                        )
                      : t("No matching Speed Test nodes found.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
