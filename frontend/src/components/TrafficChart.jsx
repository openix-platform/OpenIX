import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { chooseTrafficScale, formatBitsPerSec, splitBitsPerSec } from "../lib/format";
import { useI18n } from "../lib/i18n";

function useIsDarkMode() {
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

  return isDark;
}

export default function TrafficChart({ data, height = 300, showStats = true, canManageSwitches = false }) {
  const { t } = useI18n();
  const isDark = useIsDarkMode();

  const { scaledSeries, scale, stats, p95Scaled } = useMemo(() => {
    if (!data || !Array.isArray(data.series) || data.series.length === 0) {
      return { scaledSeries: [], scale: chooseTrafficScale(0), stats: null, p95Scaled: 0 };
    }

    let maxBps = 0;
    const rawPoints = data.series.map((pt) => {
      const inBps = pt.in_bps !== undefined && pt.in_bps !== null ? Number(pt.in_bps) : Number(pt.in_gbps || 0) * 1e9;
      const outBps = pt.out_bps !== undefined && pt.out_bps !== null ? Number(pt.out_bps) : Number(pt.out_gbps || 0) * 1e9;
      if (inBps > maxBps) maxBps = inBps;
      if (outBps > maxBps) maxBps = outBps;
      return { time: pt.time, inBps, outBps };
    });

    const curInBps = data.current_in_bps ?? (data.current_in_gbps != null ? Number(data.current_in_gbps) * 1e9 : rawPoints[rawPoints.length - 1]?.inBps || 0);
    const curOutBps = data.current_out_bps ?? (data.current_out_gbps != null ? Number(data.current_out_gbps) * 1e9 : rawPoints[rawPoints.length - 1]?.outBps || 0);
    const avgInBps = data.avg_in_bps ?? (data.avg_in_gbps != null ? Number(data.avg_in_gbps) * 1e9 : 0);
    const avgOutBps = data.avg_out_bps ?? (data.avg_out_gbps != null ? Number(data.avg_out_gbps) * 1e9 : rawPoints.reduce((a, p) => a + p.outBps, 0) / Math.max(1, rawPoints.length));
    const p95InBps = data.p95_in_bps ?? (data.p95_in_gbps != null ? Number(data.p95_in_gbps) * 1e9 : 0);
    const peakInBps = data.peak_in_bps ?? (data.peak_in_gbps != null ? Number(data.peak_in_gbps) * 1e9 : maxBps);
    const peakOutBps = data.peak_out_bps ?? (data.peak_out_gbps != null ? Number(data.peak_out_gbps) * 1e9 : Math.max(...rawPoints.map((p) => p.outBps), 0));

    const effectiveMax = Math.max(maxBps, p95InBps, peakInBps);
    const sc = chooseTrafficScale(effectiveMax);

    const points = rawPoints.map((pt) => ({
      time: pt.time,
      in_val: Number((pt.inBps / sc.divisor).toFixed(2)),
      out_val: Number((pt.outBps / sc.divisor).toFixed(2)),
      in_bps: pt.inBps,
      out_bps: pt.outBps,
    }));

    return {
      scaledSeries: points,
      scale: sc,
      p95Scaled: Number((p95InBps / sc.divisor).toFixed(2)),
      stats: {
        curIn: splitBitsPerSec(curInBps),
        curOutText: formatBitsPerSec(curOutBps),
        avgIn: splitBitsPerSec(avgInBps),
        avgOutText: formatBitsPerSec(avgOutBps),
        p95In: splitBitsPerSec(p95InBps),
        p95Text: formatBitsPerSec(p95InBps),
        peakIn: splitBitsPerSec(peakInBps),
        peakOutText: formatBitsPerSec(peakOutBps),
      },
    };
  }, [data]);

  if (!data || !data.has_real_data || scaledSeries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
        <Activity className="h-7 w-7 text-slate-400 mx-auto mb-2" />
        <div className="text-sm font-semibold text-slate-800">{t("dash.no_traffic_title")}</div>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          {canManageSwitches
            ? t("dash.no_traffic_desc")
            : "Exchange traffic graphs will appear automatically once switch telemetry samples are collected by NOC."}
        </p>
        {canManageSwitches && (
          <Link
            to="/admin/switches"
            className="inline-block mt-3 rounded-md bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
          >
            {t("dash.connect_sw")}
          </Link>
        )}
      </div>
    );
  }

  const gridStroke = isDark ? "#1e293b" : "#e2e8f0";
  const axisTickColor = isDark ? "#94a3b8" : "#64748b";
  const axisLineColor = isDark ? "#334155" : "#cbd5e1";
  const p95LabelFill = isDark ? "#fbbf24" : "#b45309";

  return (
    <div>
      {showStats && stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] text-slate-500">{t("chart.current")}</div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900" data-no-translate="1">
              {stats.curIn.value} <span className="text-xs font-normal text-slate-500">{stats.curIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-emerald-700 mt-0.5" data-no-translate="1">
              Out: {stats.curOutText}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] text-slate-500">{t("chart.avg")}</div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900" data-no-translate="1">
              {stats.avgIn.value} <span className="text-xs font-normal text-slate-500">{stats.avgIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-slate-500 mt-0.5" data-no-translate="1">
              Out: {stats.avgOutText}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] text-slate-500">{t("chart.p95")}</div>
            <div className="text-base font-bold font-mono tabular-nums text-amber-700" data-no-translate="1">
              {stats.p95In.value} <span className="text-xs font-normal text-slate-500">{stats.p95In.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-slate-500 mt-0.5" data-no-translate="1">
              95th Pct (In)
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] text-slate-500">{t("chart.peak")}</div>
            <div className="text-base font-bold font-mono tabular-nums text-sky-700" data-no-translate="1">
              {stats.peakIn.value} <span className="text-xs font-normal text-slate-500">{stats.peakIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-emerald-700 mt-0.5" data-no-translate="1">
              Out: {stats.peakOutText}
            </div>
          </div>
        </div>
      )}

      <div style={{ width: "100%", height }} data-no-translate="1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={scaledSeries} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 11, fill: axisTickColor }}
              tickLine={false}
              axisLine={{ stroke: axisLineColor }}
              minTickGap={32}
            />
            <YAxis
              tick={{ fontSize: 11, fill: axisTickColor }}
              tickLine={false}
              axisLine={false}
              unit={` ${scale.shortUnit}`}
              width={58}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #334155",
                borderRadius: "8px",
                color: "#f8fafc",
                fontSize: "12px",
              }}
              formatter={(value, name, props) => {
                const rawBps = props?.dataKey === "out_val" ? props?.payload?.out_bps : props?.payload?.in_bps;
                return [rawBps != null ? formatBitsPerSec(rawBps) : `${value} ${scale.unit}`, name];
              }}
            />
            {p95Scaled > 0 && (
              <ReferenceLine
                y={p95Scaled}
                stroke="#d97706"
                strokeDasharray="4 4"
                label={{
                  value: `95th: ${stats?.p95Text || `${p95Scaled} ${scale.unit}`}`,
                  position: "insideTopLeft",
                  fill: p95LabelFill,
                  fontSize: 11,
                }}
              />
            )}
            <Area
              type="monotone"
              dataKey="in_val"
              name={`${t("chart.in")} (${scale.unit})`}
              stroke="#0284c7"
              strokeWidth={2}
              fill="#0284c7"
              fillOpacity={0.14}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="out_val"
              name={`${t("chart.out")} (${scale.unit})`}
              stroke="#059669"
              strokeWidth={1.75}
              fill="#059669"
              fillOpacity={0.08}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
