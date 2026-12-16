import React, { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Activity, ArrowRight, Network, ShieldCheck, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiGet } from "../lib/api";
import { chooseTrafficScale, formatBitsPerSec, splitBitsPerSec } from "../lib/format";
import { useI18n } from "../lib/i18n";
import TrafficChart from "../components/TrafficChart";

const RANGES = ["24h", "7d", "30d", "1y"];

export default function DashboardPage() {
  const { t } = useI18n();
  const { live, me } = useOutletContext() || {};
  const isAdmin = me?.role === "admin" || me?.role === "staff";
  const [range, setRange] = useState("24h");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const el = document.documentElement;
    const sync = () => setIsDark(el.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    apiGet(`/dashboard?range=${range}`)
      .then((d) => { setData(d); setErr(""); })
      .catch((e) => setErr(e.message));
  }, [range]);

  if (err) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>;
  if (!data) return <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>;

  const k = data.kpis;
  const currentBps = live?.has_real_data
    ? (live.in_bps ?? Number(live.in_gbps || 0) * 1e9)
    : (k.current_bps ?? Number(k.current_gbps || 0) * 1e9);
  const p95Bps = k.p95_bps ?? Number(k.p95_gbps || 0) * 1e9;
  const peakBps = k.peak_bps ?? Number(k.peak_gbps || 0) * 1e9;

  const curSplit = splitBitsPerSec(currentBps);
  const p95Split = splitBitsPerSec(p95Bps);
  const peakFormatted = formatBitsPerSec(peakBps);

  // Auto-scale Top Members BarChart
  const rawMembers = data.top_members || [];
  const maxMemberBps = rawMembers.reduce((mx, m) => {
    const bps = m.current_bps ?? Number(m.current_gbps || 0) * 1e9;
    return bps > mx ? bps : mx;
  }, 0);
  const barScale = chooseTrafficScale(maxMemberBps);
  const scaledMembers = rawMembers.map((m) => {
    const bps = m.current_bps ?? Number(m.current_gbps || 0) * 1e9;
    return {
      ...m,
      scaled_val: Number((bps / barScale.divisor).toFixed(2)),
      raw_bps: bps,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("dash.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("dash.sub")}</p>
        </div>
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                range === r ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t("kpi.traffic")}</span>
            <Activity className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900" data-no-translate="1">
            {curSplit.value} <span className="text-sm font-normal text-slate-500">{curSplit.unit}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            {t("kpi.capacity")}: {k.total_capacity_gbps} Gbps
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t("kpi.p95")}</span>
            <Network className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900" data-no-translate="1">
            {p95Split.value} <span className="text-sm font-normal text-slate-500">{p95Split.unit}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono">
            {t("chart.peak")}: <span data-no-translate="1">{peakFormatted} ({range})</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t("kpi.members")}</span>
            <Users className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900" data-no-translate="1">
            {k.members_count} <span className="text-sm font-normal text-slate-500">/ {k.active_bgp_sessions} BGP</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono" data-no-translate="1">
            IPv4: {k.prefixes_v4.toLocaleString()} · IPv6: {k.prefixes_v6.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t("kpi.rpki")}</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700" data-no-translate="1">
            {k.rpki_valid_pct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono" data-no-translate="1">
            Route Server: {k.rs_clients}/{k.members_count} · Switch: {k.switches_online}/{k.switches_count}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold text-slate-900">{t("chart.aggregate")}</h2>
          <Link to="/graphs" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
            {t("nav.graphs")} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <TrafficChart data={data.traffic} height={310} showStats canManageSwitches={isAdmin} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900">{t("chart.top_members")}</h2>
            <Link to="/members" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
              {t("nav.members")} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {scaledMembers.length === 0 ? (
            <div className="h-[240px] flex flex-col items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-4 text-center">
              <p>{t("dash.no_members")}</p>
              <Link to="/members" className="mt-2 rounded bg-slate-900 px-3 py-1.5 font-semibold text-white">{t("dash.go_members")}</Link>
            </div>
          ) : (
            <div style={{ width: "100%", height: 240 }} data-no-translate="1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scaledMembers} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#1e293b" : "#e2e8f0"} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: isDark ? "#94a3b8" : "#64748b" }}
                    unit={` ${barScale.shortUnit}`}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortname"
                    tick={{ fontSize: 11, fill: isDark ? "#cbd5e1" : "#334155" }}
                    width={110}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      border: "1px solid #334155",
                      borderRadius: "8px",
                      color: "#f8fafc",
                      fontSize: "12px",
                    }}
                    formatter={(value, _name, props) => [
                      props?.payload?.raw_bps != null ? formatBitsPerSec(props.payload.raw_bps) : `${value} ${barScale.unit}`,
                      "Traffic",
                    ]}
                  />
                  <Bar dataKey="scaled_val" name={barScale.unit} fill="#0284c7" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {isAdmin ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-slate-900">{t("nav.switches")}</h2>
              <Link to="/admin/switches" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
                {t("nav.switches")} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {data.switches.length === 0 ? (
              <div className="h-[240px] flex flex-col items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-4 text-center">
                <p>{t("dash.no_switches")}</p>
                <Link to="/admin/switches" className="mt-2 rounded bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700">{t("dash.connect_sw")}</Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-left">
                      <th className="py-2 font-semibold">Switch</th>
                      <th className="py-2 font-semibold">IP / Driver</th>
                      <th className="py-2 font-semibold">Facility</th>
                      <th className="py-2 font-semibold text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.switches.map((sw) => (
                      <tr key={sw.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-mono font-semibold text-slate-900" data-no-translate="1">{sw.name}</td>
                        <td className="py-2.5 font-mono text-slate-600" data-no-translate="1">{sw.mgmt_ip}</td>
                        <td className="py-2.5 text-slate-600" data-no-translate="1">{sw.facility || "—"}</td>
                        <td className="py-2.5 text-right">
                          <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            sw.status === "online" ? "bg-emerald-50 text-emerald-700" :
                            sw.status === "error" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"
                          }`}>{sw.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Member Peering &amp; Tools</h2>
              <Link to="/profile" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
                {t("nav.profile")} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Active ASN</div>
                <div className="mt-1 font-mono font-bold text-sm text-slate-900" data-no-translate="1">{me?.active_asn ? `AS${me.active_asn}` : "Unassigned"}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Organization</div>
                <div className="mt-1 font-semibold text-sm text-slate-900 truncate" data-no-translate="1">{me?.company_name || me?.full_name || "Operator"}</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
              <Link to="/looking-glass" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 flex items-center justify-between">
                <span>{t("nav.lg")}</span> <ArrowRight className="h-3.5 w-3.5 text-sky-600" />
              </Link>
              <Link to="/peering-matrix" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 flex items-center justify-between">
                <span>{t("nav.matrix")}</span> <ArrowRight className="h-3.5 w-3.5 text-sky-600" />
              </Link>
              <Link to="/tickets" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 flex items-center justify-between">
                <span>{t("nav.tickets")}</span> <ArrowRight className="h-3.5 w-3.5 text-sky-600" />
              </Link>
              <Link to="/api-docs" className="rounded-lg border border-slate-200 px-3.5 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 flex items-center justify-between">
                <span>{t("nav.apidocs")}</span> <ArrowRight className="h-3.5 w-3.5 text-sky-600" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
