import React, { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowUpRight, BarChart3, Download, Globe, Layers, MapPin, Server } from "lucide-react";
import { apiGet } from "../lib/api";
import { formatPortSpeed } from "../lib/format";
import { useI18n } from "../lib/i18n";
import TrafficChart from "../components/TrafficChart";
import MemberEmbedBuilder from "../components/MemberEmbedBuilder";

export default function GraphsPage() {
  const { t } = useI18n();
  const { me } = useOutletContext() || {};
  const isAdmin = me?.role === "admin" || me?.role === "staff";
  const [scope, setScope] = useState("aggregate");
  const [targetId, setTargetId] = useState(0);
  const [range, setRange] = useState("24h");
  const [members, setMembers] = useState([]);
  const [switches, setSwitches] = useState([]);
  const [traffic, setTraffic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    apiGet("/members?per_page=500").then((d) => setMembers(d.items || [])).catch(() => {});
    apiGet("/switches").then((d) => setSwitches(d.items || [])).catch(() => {});
  }, []);

  // Auto-select first switch or member when switching scope or when lists finish loading
  useEffect(() => {
    if (scope === "aggregate") {
      if (targetId !== 0) setTargetId(0);
    } else if (scope === "switch") {
      if (switches.length > 0 && !switches.some((sw) => sw.id === targetId)) {
        setTargetId(switches[0].id);
      }
    } else if (scope === "member") {
      if (members.length > 0 && !members.some((m) => m.id === targetId)) {
        setTargetId(members[0].id);
      }
    }
  }, [scope, switches, members, targetId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr("");
    apiGet(`/traffic?scope=${scope}&target_id=${targetId}&range=${range}`)
      .then((d) => {
        if (!active) return;
        setTraffic(d);
        setErr("");
      })
      .catch((e) => {
        if (!active) return;
        setTraffic(null);
        setErr(e.message || "Failed to load traffic telemetry.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [scope, targetId, range]);

  const exportCsv = () => {
    if (!traffic?.series) return;
    const rows = [
      "time,in_bps,out_bps,in_gbps,out_gbps,total_gbps",
      ...traffic.series.map((s) => {
        const inBps = s.in_bps ?? Math.round(Number(s.in_gbps || 0) * 1e9);
        const outBps = s.out_bps ?? Math.round(Number(s.out_gbps || 0) * 1e9);
        return `${s.time},${inBps},${outBps},${s.in_gbps ?? 0},${s.out_gbps ?? 0},${s.total_gbps ?? 0}`;
      }),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openix-traffic-${scope}-${targetId}-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedMember =
    scope === "member"
      ? members.find((m) => m.id === targetId) || members[0]
      : members.find((m) => Number(m.asn) === Number(me?.active_asn)) || members[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("nav.graphs")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{traffic?.label || t("chart.aggregate")}</p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!traffic?.series?.length}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" /> CSV {t("btn.download")}
        </button>
      </div>

      {/* Quick-Jump Strip to 4-Tier Carrier Statistics Hub */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
          <BarChart3 className="h-4 w-4 text-sky-600 shrink-0" />
          <span>Explore 4-Tier Statistics</span>
          <span className="hidden md:inline text-[11px] font-normal text-slate-500">
            — 2x2 Day/Week/Month/Year grids, Packets/Errors &amp; IPv4/IPv6 filters
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { to: "/statistics/ixp", label: "Overall IXP", icon: Globe },
            { to: "/statistics/infrastructure", label: "Infrastructure", icon: Server },
            { to: "/statistics/vlan", label: "VLAN / Protocol", icon: Layers },
            { to: "/statistics/location", label: "Location / Facility", icon: MapPin },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 transition-colors"
              >
                <Icon className="h-3 w-3 text-sky-600" />
                <span>{item.label}</span>
                <ArrowUpRight className="h-3 w-3 text-slate-400" />
              </Link>
            );
          })}
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
          {[
            { id: "aggregate", label: "Aggregate IXP" },
            { id: "switch", label: "Switch Fabric" },
            { id: "member", label: "Member / ASN" },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded ${scope === s.id ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {scope === "switch" && (
          <select value={targetId} onChange={(e) => setTargetId(Number(e.target.value))} data-no-translate="1" className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-mono">
            {switches.length === 0 ? (
              <option value={0}>No switches available</option>
            ) : (
              switches.map((sw) => <option key={sw.id} value={sw.id}>{sw.name}{sw.facility ? ` (${sw.facility})` : ""}</option>)
            )}
          </select>
        )}

        {scope === "member" && (
          <select value={targetId} onChange={(e) => setTargetId(Number(e.target.value))} data-no-translate="1" className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-mono">
            {members.length === 0 ? (
              <option value={0}>No members available</option>
            ) : (
              members.map((m) => <option key={m.id} value={m.id}>AS{m.asn} · {m.shortname} ({formatPortSpeed(m.port_speed_mbps)})</option>)
            )}
          </select>
        )}

        <div className="ml-auto inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
          {["24h", "7d", "30d", "1y"].map((r) => (
            <button key={r} type="button" onClick={() => setRange(r)} className={`px-3 py-1 text-xs font-semibold rounded ${range === r ? "bg-slate-900 text-white" : "text-slate-600"}`}>
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        {err ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">{err}</div>
        ) : loading && !traffic ? (
          <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>
        ) : (
          <TrafficChart
            data={traffic}
            height={380}
            showStats
            canManageSwitches={isAdmin}
            allowExport
            exportFileName={`openix-traffic-${scope}-${targetId}-${range}`}
          />
        )}
      </div>

      {/* Member Embeddable Live Graph Widget Builder */}
      {selectedMember && (
        <MemberEmbedBuilder asn={selectedMember.asn} memberName={selectedMember.shortname || selectedMember.name} />
      )}
    </div>
  );
}
