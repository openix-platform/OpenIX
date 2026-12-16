import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { ExternalLink } from "lucide-react";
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
import { apiGet } from "../lib/api";
import { chooseTrafficScale, formatBitsPerSec } from "../lib/format";

function sanitizeHex(raw, fallback) {
  const clean = (raw || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean) || /^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return fallback;
}

function hostnameFromUrl(urlStr, fallback = "openix.example") {
  try {
    const u = new URL(/^https?:\/\//i.test(urlStr || "") ? urlStr : `https://${urlStr || fallback}`);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return fallback;
  }
}

export default function EmbedMemberGraphPage() {
  const { asn = "" } = useParams();
  const [params] = useSearchParams();

  const theme = (params.get("theme") || "light").toLowerCase() === "dark" ? "dark" : "light";
  const isDark = theme === "dark";
  const inColor = sanitizeHex(params.get("in"), isDark ? "#10b981" : "#059669");
  const outColor = sanitizeHex(params.get("out"), isDark ? "#38bdf8" : "#0284c7");
  const customBg = params.get("bg") ? sanitizeHex(params.get("bg"), isDark ? "#0b1220" : "#ffffff") : (isDark ? "#0b1220" : "#ffffff");
  const showControls = params.get("controls") !== "0";
  const showTitle = params.get("title") !== "0";
  const showStats = params.get("stats") !== "0";
  const initialRange = ["24h", "7d", "30d", "1y"].includes(params.get("range")) ? params.get("range") : "24h";

  const [range, setRange] = useState(initialRange);
  const [payload, setPayload] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    setRange(initialRange);
  }, [initialRange]);

  const load = useCallback(() => {
    const cleanAsn = String(asn || "").replace(/^as/i, "").trim();
    if (!cleanAsn) return;
    apiGet(`/public/embed/member/${encodeURIComponent(cleanAsn)}?range=${encodeURIComponent(range)}`)
      .then((d) => {
        setPayload(d);
        setErr("");
      })
      .catch((e) => setErr(e.message || "ASN not found"));
  }, [asn, range]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => clearInterval(id);
  }, [load]);

  const { scaledSeries, scale, p95Scaled, curInText, curOutText, peakText } = useMemo(() => {
    const tr = payload?.traffic;
    if (!tr || !Array.isArray(tr.series) || tr.series.length === 0) {
      return {
        scaledSeries: [],
        scale: chooseTrafficScale(0),
        p95Scaled: 0,
        curInText: "0 bps",
        curOutText: "0 bps",
        peakText: "0 bps",
      };
    }
    let maxBps = 0;
    const raw = tr.series.map((pt) => {
      const inBps = pt.in_bps != null ? Number(pt.in_bps) : Number(pt.in_gbps || 0) * 1e9;
      const outBps = pt.out_bps != null ? Number(pt.out_bps) : Number(pt.out_gbps || 0) * 1e9;
      if (inBps > maxBps) maxBps = inBps;
      if (outBps > maxBps) maxBps = outBps;
      return { time: pt.time, inBps, outBps };
    });
    const curIn = tr.current_in_bps ?? raw[raw.length - 1]?.inBps ?? 0;
    const curOut = tr.current_out_bps ?? raw[raw.length - 1]?.outBps ?? 0;
    const p95In = tr.p95_in_bps ?? 0;
    const peakIn = tr.peak_in_bps ?? maxBps;
    const sc = chooseTrafficScale(Math.max(maxBps, p95In, peakIn));
    return {
      scaledSeries: raw.map((pt) => ({
        time: pt.time,
        in_val: Number((pt.inBps / sc.divisor).toFixed(2)),
        out_val: Number((pt.outBps / sc.divisor).toFixed(2)),
        in_bps: pt.inBps,
        out_bps: pt.outBps,
      })),
      scale: sc,
      p95Scaled: Number((p95In / sc.divisor).toFixed(2)),
      curInText: formatBitsPerSec(curIn),
      curOutText: formatBitsPerSec(curOut),
      peakText: formatBitsPerSec(peakIn),
    };
  }, [payload]);

  const textPrimary = isDark ? "#f1f5f9" : "#0f172a";
  const textMuted = isDark ? "#94a3b8" : "#64748b";
  const borderCol = isDark ? "rgba(148,163,184,0.18)" : "rgba(15,23,42,0.10)";
  const gridStroke = isDark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.08)";
  const pillBg = isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.04)";

  const m = payload?.member;
  const ex = payload?.exchange || {};
  const fallbackOrigin = typeof window !== "undefined" ? window.location.origin : "https://exchange.example.net";
  const siteUrl = ex.website && /^https?:\/\//i.test(ex.website) ? ex.website : fallbackOrigin;
  const siteHost = hostnameFromUrl(siteUrl, hostnameFromUrl(fallbackOrigin, "openix.example"));
  const gradInId = `embedIn_${String(asn).replace(/\W/g, "")}`;
  const gradOutId = `embedOut_${String(asn).replace(/\W/g, "")}`;

  return (
    <div
      data-no-translate="1"
      style={{
        backgroundColor: customBg,
        color: textPrimary,
        borderColor: borderCol,
      }}
      className="h-screen w-screen overflow-hidden flex flex-col justify-between p-3 sm:p-4 border box-border font-sans"
    >
      {/* Compact Header Strip (Optional Title + Range Switcher) */}
      {(showTitle || showControls) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          {showTitle ? (
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: inColor }}
              />
              <span className="text-xs font-bold font-mono truncate">
                {m ? `AS${m.asn} · ${m.shortname || m.name}` : `AS${String(asn).replace(/^as/i, "")}`}
              </span>
              {showStats && payload?.traffic?.has_real_data && (
                <span className="hidden sm:inline text-[11px] font-mono" style={{ color: textMuted }}>
                  In {curInText} · Out {curOutText} · Peak {peakText}
                </span>
              )}
            </div>
          ) : (
            <div />
          )}

          {showControls && (
            <div
              className="inline-flex items-center rounded-md p-0.5 text-[10px] font-mono font-semibold"
              style={{ backgroundColor: pillBg, border: `1px solid ${borderCol}` }}
            >
              {["24h", "7d", "30d", "1y"].map((r) => {
                const active = range === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    style={{
                      backgroundColor: active ? inColor : "transparent",
                      color: active ? "#ffffff" : textMuted,
                    }}
                    className="px-2 py-0.5 rounded transition-colors cursor-pointer"
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Live Chart Canvas */}
      <div className="flex-1 min-h-0 w-full">
        {err ? (
          <div className="h-full flex items-center justify-center text-xs font-mono" style={{ color: textMuted }}>
            {err}
          </div>
        ) : !payload ? (
          <div className="h-full flex items-center justify-center text-xs font-mono" style={{ color: textMuted }}>
            Loading live telemetry...
          </div>
        ) : scaledSeries.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs" style={{ color: textMuted }}>
            Waiting for live traffic samples...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={scaledSeries} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradInId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={inColor} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={inColor} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id={gradOutId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={outColor} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={outColor} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 10, fill: textMuted }}
                tickLine={false}
                axisLine={{ stroke: borderCol }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fontSize: 10, fill: textMuted }}
                tickLine={false}
                axisLine={false}
                unit={` ${scale.shortUnit}`}
                width={52}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? "#0f172a" : "#ffffff",
                  border: `1px solid ${borderCol}`,
                  borderRadius: "8px",
                  color: textPrimary,
                  fontSize: "11px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.16)",
                }}
                formatter={(value, name, props) => {
                  const rawBps = props?.dataKey === "out_val" ? props?.payload?.out_bps : props?.payload?.in_bps;
                  return [rawBps != null ? formatBitsPerSec(rawBps) : `${value} ${scale.unit}`, name];
                }}
              />
              {p95Scaled > 0 && (
                <ReferenceLine
                  y={p95Scaled}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  strokeOpacity={0.75}
                />
              )}
              <Area
                type="monotone"
                dataKey="in_val"
                name="Inbound"
                stroke={inColor}
                strokeWidth={2}
                fill={`url(#${gradInId})`}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="out_val"
                name="Outbound"
                stroke={outColor}
                strokeWidth={1.75}
                fill={`url(#${gradOutId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Tiny Footer Bar: Legend + Subtle New-Tab Link to Exchange */}
      <div
        className="pt-2 mt-1 flex items-center justify-between gap-2 text-[10px] font-mono"
        style={{ borderTop: `1px solid ${borderCol}`, color: textMuted }}
      >
        <div className="flex items-center gap-3 min-w-0 truncate">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full inline-block" style={{ backgroundColor: inColor }} />
            In: {curInText}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full inline-block" style={{ backgroundColor: outColor }} />
            Out: {curOutText}
          </span>
        </div>

        <a
          href={siteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
          style={{ color: textMuted }}
          title={ex.ixp_name || siteHost}
        >
          <span>{siteHost}</span>
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>
    </div>
  );
}
