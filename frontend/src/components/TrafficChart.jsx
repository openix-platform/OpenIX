import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Download, Image as ImageIcon } from "lucide-react";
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

export function normalizeUnit(unit) {
  const u = String(unit || "bps").trim().toLowerCase();
  if (u === "pps" || u === "packets") return "pps";
  if (u === "err/s" || u === "errors" || u === "err") return "err/s";
  return "bps";
}

export function splitRate(val, unit = "bps", decimals = 2) {
  const u = normalizeUnit(unit);
  const v = Number(val);
  if (!Number.isFinite(v) || v <= 0) {
    return { value: "0", unit: u };
  }

  if (u === "bps") {
    if (v >= 1e12) return { value: (v / 1e12).toFixed(decimals), unit: "Tbps" };
    if (v >= 1e9) return { value: (v / 1e9).toFixed(decimals), unit: "Gbps" };
    if (v >= 1e6) return { value: (v / 1e6).toFixed(decimals), unit: "Mbps" };
    if (v >= 1e3) return { value: (v / 1e3).toFixed(1), unit: "Kbps" };
    return { value: String(Math.round(v)), unit: "bps" };
  }

  if (u === "pps") {
    if (v >= 1e9) return { value: (v / 1e9).toFixed(decimals), unit: "Gpps" };
    if (v >= 1e6) return { value: (v / 1e6).toFixed(decimals), unit: "Mpps" };
    if (v >= 1e3) return { value: (v / 1e3).toFixed(1), unit: "Kpps" };
    return { value: v < 10 ? v.toFixed(1) : String(Math.round(v)), unit: "pps" };
  }

  // err/s
  if (v >= 1e6) return { value: (v / 1e6).toFixed(decimals), unit: "Merr/s" };
  if (v >= 1e3) return { value: (v / 1e3).toFixed(1), unit: "Kerr/s" };
  if (v < 10) return { value: Number(v.toFixed(2)).toString(), unit: "err/s" };
  return { value: v.toFixed(1), unit: "err/s" };
}

export function formatRate(val, unit = "bps", decimals = 2) {
  const parts = splitRate(val, unit, decimals);
  return `${parts.value} ${parts.unit}`;
}

export function chooseRateScale(maxVal, unit = "bps") {
  const u = normalizeUnit(unit);
  const v = Number(maxVal);
  const safe = Number.isFinite(v) && v > 0 ? v : 0;

  if (u === "bps") {
    if (safe >= 1e12) return { unit: "Tbps", shortUnit: "T", divisor: 1e12 };
    if (safe >= 1e9) return { unit: "Gbps", shortUnit: "G", divisor: 1e9 };
    if (safe >= 1e6) return { unit: "Mbps", shortUnit: "M", divisor: 1e6 };
    if (safe >= 1e3) return { unit: "Kbps", shortUnit: "K", divisor: 1e3 };
    return { unit: "bps", shortUnit: "b", divisor: 1 };
  }

  if (u === "pps") {
    if (safe >= 1e9) return { unit: "Gpps", shortUnit: "G", divisor: 1e9 };
    if (safe >= 1e6) return { unit: "Mpps", shortUnit: "M", divisor: 1e6 };
    if (safe >= 1e3) return { unit: "Kpps", shortUnit: "K", divisor: 1e3 };
    return { unit: "pps", shortUnit: "p", divisor: 1 };
  }

  if (safe >= 1e6) return { unit: "Merr/s", shortUnit: "M", divisor: 1e6 };
  if (safe >= 1e3) return { unit: "Kerr/s", shortUnit: "K", divisor: 1e3 };
  return { unit: "err/s", shortUnit: "e/s", divisor: 1 };
}

function calcP95(values) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return sorted[idx] || 0;
}

function numOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export default function TrafficChart({
  data,
  height = 300,
  showStats = true,
  compact = false,
  canManageSwitches = false,
  unit,
  title,
  subtitle,
  allowExport = false,
  exportFileName = "openix-traffic",
  headerActions = null,
}) {
  const { t } = useI18n();
  const isDark = useIsDarkMode();
  const chartBoxRef = useRef(null);
  const [exportingPng, setExportingPng] = useState(false);

  const effectiveUnit = normalizeUnit(unit || data?.unit || "bps");

  const { scaledSeries, scale, stats, p95InScaled, p95OutScaled, hasNonZeroData } = useMemo(() => {
    if (!data || !Array.isArray(data.series) || data.series.length === 0) {
      return {
        scaledSeries: [],
        scale: chooseRateScale(0, effectiveUnit),
        stats: null,
        p95InScaled: 0,
        p95OutScaled: 0,
        hasNonZeroData: false,
      };
    }

    let maxRaw = 0;
    const rawPoints = data.series.map((pt) => {
      let inRaw = 0;
      let outRaw = 0;
      if (effectiveUnit === "bps") {
        const iv = numOrNull(pt.in_val);
        const ib = numOrNull(pt.in_bps);
        const ig = numOrNull(pt.in_gbps);
        inRaw = iv !== null ? iv : ib !== null ? ib : ig !== null ? ig * 1e9 : 0;

        const ov = numOrNull(pt.out_val);
        const ob = numOrNull(pt.out_bps);
        const og = numOrNull(pt.out_gbps);
        outRaw = ov !== null ? ov : ob !== null ? ob : og !== null ? og * 1e9 : 0;
      } else {
        inRaw = numOrNull(pt.in_val) ?? 0;
        outRaw = numOrNull(pt.out_val) ?? 0;
      }
      if (inRaw < 0) inRaw = 0;
      if (outRaw < 0) outRaw = 0;
      if (inRaw > maxRaw) maxRaw = inRaw;
      if (outRaw > maxRaw) maxRaw = outRaw;
      return {
        ts: pt.ts || pt.time || "",
        time: pt.time || pt.ts || "",
        inRaw,
        outRaw,
      };
    });

    const inArr = rawPoints.map((p) => p.inRaw);
    const outArr = rawPoints.map((p) => p.outRaw);
    const lastPt = rawPoints[rawPoints.length - 1] || { inRaw: 0, outRaw: 0 };

    const pickStat = (v5Key, legacyBpsKey, legacyGbpsKey, fallback) => {
      const a = numOrNull(data[v5Key]);
      if (a !== null) return a;
      if (effectiveUnit === "bps") {
        const b = numOrNull(data[legacyBpsKey]);
        if (b !== null) return b;
        const c = numOrNull(data[legacyGbpsKey]);
        if (c !== null) return c * 1e9;
      }
      return fallback;
    };

    const curIn = pickStat("current_in", "current_in_bps", "current_in_gbps", lastPt.inRaw);
    const curOut = pickStat("current_out", "current_out_bps", "current_out_gbps", lastPt.outRaw);
    const avgIn = pickStat(
      "avg_in",
      "avg_in_bps",
      "avg_in_gbps",
      inArr.reduce((acc, v) => acc + v, 0) / Math.max(1, inArr.length)
    );
    const avgOut = pickStat(
      "avg_out",
      "avg_out_bps",
      "avg_out_gbps",
      outArr.reduce((acc, v) => acc + v, 0) / Math.max(1, outArr.length)
    );
    const p95In = pickStat("p95_in", "p95_in_bps", "p95_in_gbps", calcP95(inArr));
    const p95Out = pickStat("p95_out", "p95_out_bps", "p95_out_gbps", calcP95(outArr));
    const peakIn = pickStat("peak_in", "peak_in_bps", "peak_in_gbps", Math.max(...inArr, 0));
    const peakOut = pickStat("peak_out", "peak_out_bps", "peak_out_gbps", Math.max(...outArr, 0));

    const effectiveMax = Math.max(maxRaw, p95In, p95Out, peakIn, peakOut);
    const sc = chooseRateScale(effectiveMax, effectiveUnit);
    const roundDigits = effectiveUnit === "err/s" && sc.divisor === 1 ? 3 : 2;

    const points = rawPoints.map((pt) => ({
      ts: pt.ts,
      time: pt.time,
      in_val: Number((pt.inRaw / sc.divisor).toFixed(roundDigits)),
      out_val: Number((pt.outRaw / sc.divisor).toFixed(roundDigits)),
      in_raw: pt.inRaw,
      out_raw: pt.outRaw,
    }));

    const capBps = numOrNull(data.capacity_bps) ?? 0;
    const utilPct = numOrNull(data.utilization_pct);
    const peakUtilPct = numOrNull(data.peak_utilization_pct);

    return {
      scaledSeries: points,
      scale: sc,
      hasNonZeroData: effectiveMax > 0,
      p95InScaled: Number((p95In / sc.divisor).toFixed(roundDigits)),
      p95OutScaled: Number((p95Out / sc.divisor).toFixed(roundDigits)),
      stats: {
        curIn: splitRate(curIn, effectiveUnit),
        curOutText: formatRate(curOut, effectiveUnit),
        avgIn: splitRate(avgIn, effectiveUnit),
        avgOutText: formatRate(avgOut, effectiveUnit),
        p95In: splitRate(p95In, effectiveUnit),
        p95InText: formatRate(p95In, effectiveUnit),
        p95Out: splitRate(p95Out, effectiveUnit),
        p95OutText: formatRate(p95Out, effectiveUnit),
        peakIn: splitRate(peakIn, effectiveUnit),
        peakOutText: formatRate(peakOut, effectiveUnit),
        capacityBps: capBps,
        utilizationPct: utilPct,
        peakUtilizationPct: peakUtilPct,
        estimatedPps: Boolean(data.estimated_pps),
      },
    };
  }, [data, effectiveUnit]);

  const handleExportCsv = () => {
    if (!scaledSeries.length) return;
    const colUnit = effectiveUnit.replace(/[^a-z0-9]/gi, "_");
    const rows = [
      `timestamp,time,in_${colUnit},out_${colUnit},total_${colUnit}`,
      ...scaledSeries.map((pt) => {
        const tot = Number((pt.in_raw + pt.out_raw).toFixed(4));
        return `"${String(pt.ts).replace(/"/g, '""')}","${String(pt.time).replace(/"/g, '""')}",${pt.in_raw},${pt.out_raw},${tot}`;
      }),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportFileName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    if (!chartBoxRef.current || exportingPng) return;
    const svgEl = chartBoxRef.current.querySelector("svg.recharts-surface") || chartBoxRef.current.querySelector("svg");
    if (!svgEl) return;

    setExportingPng(true);
    try {
      const rect = svgEl.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width || 800));
      const svgHeight = Math.max(180, Math.round(rect.height || height));
      const headerH = title ? 44 : 18;
      const dpr = 2;

      const clone = svgEl.cloneNode(true);
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(svgHeight));

      const serializer = new XMLSerializer();
      const svgStr = serializer.serializeToString(clone);
      const svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = width * dpr;
          canvas.height = (svgHeight + headerH) * dpr;
          const ctx = canvas.getContext("2d");
          ctx.scale(dpr, dpr);
          ctx.fillStyle = isDark ? "#0f172a" : "#ffffff";
          ctx.fillRect(0, 0, width, svgHeight + headerH);

          if (title) {
            ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
            ctx.font = "600 13px 'IBM Plex Sans', system-ui, sans-serif";
            ctx.fillText(title, 14, 22);
            if (stats) {
              ctx.fillStyle = isDark ? "#94a3b8" : "#64748b";
              ctx.font = "500 10px 'IBM Plex Mono', monospace";
              ctx.fillText(
                `95th In: ${stats.p95InText}  |  95th Out: ${stats.p95OutText}  |  Peak In: ${stats.peakIn.value} ${stats.peakIn.unit}`,
                14,
                37
              );
            }
          }

          ctx.drawImage(img, 0, headerH, width, svgHeight);
          const pngUrl = canvas.toDataURL("image/png");
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `${exportFileName}.png`;
          a.click();
        } finally {
          URL.revokeObjectURL(url);
          setExportingPng(false);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setExportingPng(false);
      };
      img.src = url;
    } catch {
      setExportingPng(false);
    }
  };

  const hasHeader = Boolean(title || subtitle || allowExport || headerActions);
  const hasSeries = Boolean(data && data.has_real_data && scaledSeries.length > 0);

  const renderHeader = () => {
    if (!hasHeader) return null;
    return (
      <div className={`flex flex-wrap items-center justify-between gap-2 ${compact ? "mb-2.5" : "mb-3.5"}`}>
        <div className="min-w-0">
          {title && (
            <h3 className={`${compact ? "text-xs sm:text-sm" : "text-sm"} font-bold text-slate-900 truncate`}>
              {title}
            </h3>
          )}
          {subtitle && (
            <p className="text-[11px] text-slate-500 truncate mt-0.5">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {allowExport && hasSeries && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                title="Download CSV"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                disabled={exportingPng}
                title="Download PNG"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <ImageIcon className="h-3 w-3" />
                <span>PNG</span>
              </button>
            </>
          )}
          {headerActions}
        </div>
      </div>
    );
  };

  if (!hasSeries) {
    return (
      <div>
        {renderHeader()}
        <div
          className={`rounded-lg border border-dashed border-slate-300 bg-slate-50 text-center ${
            compact ? "p-5" : "p-8"
          }`}
        >
          <Activity className="h-6 w-6 text-slate-400 mx-auto mb-2" />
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
      </div>
    );
  }

  const gridStroke = isDark ? "#1e293b" : "#e2e8f0";
  const axisTickColor = isDark ? "#94a3b8" : "#64748b";
  const axisLineColor = isDark ? "#334155" : "#cbd5e1";
  const p95InStroke = "#d97706";
  const p95InLabelFill = isDark ? "#fbbf24" : "#b45309";
  const p95OutStroke = isDark ? "#a78bfa" : "#7c3aed";
  const p95OutLabelFill = isDark ? "#c4b5fd" : "#6d28d9";

  return (
    <div className="min-w-0">
      {renderHeader()}

      {showStats && stats && (
        <div className={`grid grid-cols-2 sm:grid-cols-4 ${compact ? "gap-2 mb-3" : "gap-3 mb-4"}`}>
          <div className={`rounded-lg border border-slate-200 bg-slate-50 ${compact ? "px-2.5 py-1.5" : "px-3 py-2"}`}>
            <div className="text-[11px] text-slate-500">{t("chart.current")}</div>
            <div
              className={`${compact ? "text-sm" : "text-base"} font-bold font-mono tabular-nums text-slate-900`}
              data-no-translate="1"
            >
              {stats.curIn.value} <span className="text-xs font-normal text-slate-500">{stats.curIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-emerald-700 mt-0.5 truncate" data-no-translate="1">
              Out: {stats.curOutText}
            </div>
          </div>

          <div className={`rounded-lg border border-slate-200 bg-slate-50 ${compact ? "px-2.5 py-1.5" : "px-3 py-2"}`}>
            <div className="text-[11px] text-slate-500">{t("chart.avg")}</div>
            <div
              className={`${compact ? "text-sm" : "text-base"} font-bold font-mono tabular-nums text-slate-900`}
              data-no-translate="1"
            >
              {stats.avgIn.value} <span className="text-xs font-normal text-slate-500">{stats.avgIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-slate-500 mt-0.5 truncate" data-no-translate="1">
              Out: {stats.avgOutText}
            </div>
          </div>

          <div className={`rounded-lg border border-slate-200 bg-slate-50 ${compact ? "px-2.5 py-1.5" : "px-3 py-2"}`}>
            <div className="text-[11px] text-slate-500">{t("chart.p95")}</div>
            <div
              className={`${compact ? "text-sm" : "text-base"} font-bold font-mono tabular-nums text-amber-700`}
              data-no-translate="1"
            >
              {stats.p95In.value} <span className="text-xs font-normal text-slate-500">{stats.p95In.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-indigo-700 mt-0.5 truncate" data-no-translate="1">
              Out: {stats.p95OutText}
            </div>
          </div>

          <div className={`rounded-lg border border-slate-200 bg-slate-50 ${compact ? "px-2.5 py-1.5" : "px-3 py-2"}`}>
            <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
              <span>{t("chart.peak")}</span>
              {stats.capacityBps > 0 && stats.peakUtilizationPct !== null && (
                <span className="font-mono text-[10px] text-sky-700 font-semibold" data-no-translate="1">
                  {stats.peakUtilizationPct}%
                </span>
              )}
            </div>
            <div
              className={`${compact ? "text-sm" : "text-base"} font-bold font-mono tabular-nums text-sky-700`}
              data-no-translate="1"
            >
              {stats.peakIn.value} <span className="text-xs font-normal text-slate-500">{stats.peakIn.unit}</span>
            </div>
            <div className="text-[10px] font-mono text-emerald-700 mt-0.5 truncate" data-no-translate="1">
              Out: {stats.peakOutText}
            </div>
          </div>
        </div>
      )}

      {/* Legend & Dual 95th Percentile Pills */}
      {stats && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className="h-2 w-2 rounded-full bg-sky-600" />
            {t("chart.in")}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            {t("chart.out")}
          </span>
          {p95InScaled > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800"
              data-no-translate="1"
            >
              <span className="inline-block w-2.5 border-t-2 border-dashed border-amber-600" />
              95th In: {stats.p95InText}
            </span>
          )}
          {p95OutScaled > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700"
              data-no-translate="1"
            >
              <span className="inline-block w-2.5 border-t-2 border-dashed border-indigo-500" />
              95th Out: {stats.p95OutText}
            </span>
          )}
          {stats.capacityBps > 0 && stats.utilizationPct !== null && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
              data-no-translate="1"
            >
              Util: {stats.utilizationPct}%
            </span>
          )}
          {stats.estimatedPps && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              Estimated IMIX
            </span>
          )}
        </div>
      )}

      <div ref={chartBoxRef} style={{ width: "100%", height }} data-no-translate="1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={scaledSeries} margin={{ top: 10, right: 12, left: 2, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 11, fill: axisTickColor }}
              tickLine={false}
              axisLine={{ stroke: axisLineColor }}
              minTickGap={compact ? 24 : 32}
            />
            <YAxis
              tick={{ fontSize: 11, fill: axisTickColor }}
              tickLine={false}
              axisLine={false}
              unit={` ${scale.shortUnit}`}
              width={56}
              domain={hasNonZeroData ? [0, "auto"] : [0, 1]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #334155",
                borderRadius: "8px",
                color: "#f8fafc",
                fontSize: "12px",
              }}
              labelStyle={{ color: "#94a3b8", marginBottom: "4px", fontFamily: "IBM Plex Mono, monospace" }}
              formatter={(value, name, props) => {
                const rawVal = props?.dataKey === "out_val" ? props?.payload?.out_raw : props?.payload?.in_raw;
                return [rawVal != null ? formatRate(rawVal, effectiveUnit) : `${value} ${scale.unit}`, name];
              }}
            />
            {p95InScaled > 0 && (
              <ReferenceLine
                y={p95InScaled}
                stroke={p95InStroke}
                strokeDasharray="4 4"
                label={{
                  value: compact ? `95th In` : `95th In: ${stats?.p95InText || `${p95InScaled} ${scale.unit}`}`,
                  position: "insideTopLeft",
                  fill: p95InLabelFill,
                  fontSize: 10,
                }}
              />
            )}
            {p95OutScaled > 0 && (
              <ReferenceLine
                y={p95OutScaled}
                stroke={p95OutStroke}
                strokeDasharray="3 3"
                label={{
                  value: compact ? `95th Out` : `95th Out: ${stats?.p95OutText || `${p95OutScaled} ${scale.unit}`}`,
                  position: "insideTopRight",
                  fill: p95OutLabelFill,
                  fontSize: 10,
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
