import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Cpu,
  Gauge,
  Globe,
  Lock,
  MapPin,
  Maximize2,
  Play,
  Radio,
  RefreshCw,
  Route,
  Router,
  Server,
  Square,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "./PaginationBar";

function fmtSpeed(mbps) {
  const n = Number(mbps || 0);
  if (n >= 1000) return { val: (n / 1000).toFixed(2), unit: "Gbps" };
  if (n >= 100) return { val: n.toFixed(1), unit: "Mbps" };
  return { val: n.toFixed(2), unit: "Mbps" };
}

function fmtPortSpeed(mbps) {
  const n = Number(mbps || 0);
  if (n <= 0) return "Auto";
  if (n >= 1000) {
    const g = n / 1000;
    return `${Number.isInteger(g) ? g : g.toFixed(1)}G`;
  }
  return `${n}M`;
}

function fmtTimer(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function calcBufferbloatGrade(idleMs, loadedMs) {
  if (!idleMs || !loadedMs) return "A";
  const delta = Math.max(0, loadedMs - idleMs);
  if (delta <= 5) return "A+";
  if (delta <= 20) return "A";
  if (delta <= 60) return "B";
  if (delta <= 150) return "C";
  return "D";
}

function gradeTone(grade) {
  if (grade === "A+" || grade === "A") return "bg-emerald-500/15 text-emerald-600 border-emerald-500/30";
  if (grade === "B") return "bg-sky-500/15 text-sky-600 border-sky-500/30";
  if (grade === "C") return "bg-amber-500/15 text-amber-600 border-amber-500/30";
  return "bg-rose-500/15 text-rose-600 border-rose-500/30";
}

function computeStats(samples) {
  if (!samples || samples.length === 0) {
    return { min: 0, avg: 0, median: 0, p95: 0, p99: 0, max: 0, jitter: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((a, b) => a + b, 0);
  const avg = sum / samples.length;
  const median = sorted[Math.floor(sorted.length / 2)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
  const p99 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.99) - 1)];
  let diffs = 0;
  for (let i = 1; i < samples.length; i++) diffs += Math.abs(samples[i] - samples[i - 1]);
  const jitter = samples.length > 1 ? diffs / (samples.length - 1) : 0;
  return {
    min: Number(sorted[0].toFixed(2)),
    avg: Number(avg.toFixed(2)),
    median: Number(median.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    p99: Number(p99.toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
    jitter: Number(jitter.toFixed(2)),
  };
}

function buildAuthHeaders(extra = {}) {
  const tok = getAuthToken();
  return tok ? { ...extra, Authorization: `Bearer ${tok}` } : extra;
}

function resolveStreamEndpoints(node) {
  if (!node || Number(node.id) === 0) {
    return {
      ping: "/api/v1/speedtest/ping",
      download: "/api/v1/speedtest/download",
      upload: "/api/v1/speedtest/upload",
    };
  }
  return {
    ping: `/api/v1/speedtest/nodes/${node.id}/ping`,
    download: `/api/v1/speedtest/nodes/${node.id}/download`,
    upload: `/api/v1/speedtest/nodes/${node.id}/upload`,
  };
}

function isProbeOnlyNode(node) {
  return Boolean(node && (node.node_type === "mikrotik" || node.node_type === "target_probe"));
}

function UplinkBadge({ node, compact = false }) {
  if (!node) return null;
  const spd = fmtPortSpeed(node.port_speed_mbps);
  const isAuto = Boolean(node.uplink_auto);
  const iface = node.uplink_iface || "";
  if (isAuto && iface) {
    return (
      <span
        data-no-translate="1"
        className={`inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 font-mono font-semibold text-emerald-700 ${
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10px]"
        }`}
      >
        <Cpu className="h-2.5 w-2.5 shrink-0" />
        {spd} ({iface} auto)
      </span>
    );
  }
  if (isAuto) {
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

function xhrUploadChunk(url, payload, signal, onDeltaBytes) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      resolve({ aborted: true, bytes: 0 });
      return;
    }
    const xhr = new XMLHttpRequest();
    let lastLoaded = 0;
    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // ignore
      }
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    const tok = getAuthToken();
    if (tok) xhr.setRequestHeader("Authorization", `Bearer ${tok}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.loaded > lastLoaded) {
        const delta = ev.loaded - lastLoaded;
        lastLoaded = ev.loaded;
        if (onDeltaBytes) onDeltaBytes(delta);
      }
    };

    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        if (payload.byteLength > lastLoaded && onDeltaBytes) {
          onDeltaBytes(payload.byteLength - lastLoaded);
        }
        resolve({ aborted: false, bytes: payload.byteLength });
      } else {
        let msg = `Upload HTTP ${xhr.status}`;
        try {
          const parsed = JSON.parse(xhr.responseText || "{}");
          if (parsed?.detail) msg = String(parsed.detail);
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onabort = () => {
      cleanup();
      resolve({ aborted: true, bytes: lastLoaded });
    };

    xhr.onerror = () => {
      cleanup();
      if (signal?.aborted) {
        resolve({ aborted: true, bytes: lastLoaded });
      } else {
        reject(new Error("Upload stream connection error"));
      }
    };

    xhr.send(payload);
  });
}

function RadialGauge({
  mbps,
  peakMbps = 0,
  title = "",
  statusText = "",
  accent = "sky",
  active = false,
  maxScale = 1000,
  size = "md",
}) {
  const { val, unit } = fmtSpeed(mbps);
  const safeMax = Math.max(1000, Number(maxScale) || 1000);
  // Smooth log-blended arc so both 50 Mbps and 1000+ Mbps look crisp without clipping
  const linNorm = Math.min(1, Math.max(0, Number(mbps || 0) / safeMax));
  const logNorm =
    mbps <= 0 ? 0 : Math.min(1, Math.log10(1 + mbps * 1.4) / Math.log10(1 + safeMax * 1.4));
  const norm = mbps <= 0 ? 0 : Math.min(1, linNorm * 0.45 + logNorm * 0.55);

  const r = 78;
  const cx = 110;
  const cy = 104;
  const startAngle = 140;
  const totalSweep = 260;
  const sweep = totalSweep * norm;

  const polar = (deg, radOverride = r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + radOverride * Math.cos(rad), cy + radOverride * Math.sin(rad)];
  };
  const arcPath = (a0, a1) => {
    const [x0, y0] = polar(a0);
    const [x1, y1] = polar(a1);
    const large = a1 - a0 > 180 ? 1 : 0;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };

  const strokeColor =
    accent === "emerald"
      ? "#10b981"
      : accent === "amber"
      ? "#f59e0b"
      : "var(--brand-primary, #0284c7)";

  const maxLabel = safeMax >= 1000 ? `${(safeMax / 1000).toFixed(safeMax % 1000 === 0 ? 0 : 1)}G` : `${safeMax}M`;
  const midLabel = safeMax >= 1000 ? `${Math.round(safeMax / 2)}M` : `${Math.round(safeMax / 2)}`;

  const [xMin, yMin] = polar(startAngle, r + 15);
  const [xMid, yMid] = polar(startAngle + totalSweep / 2, r + 15);
  const [xMax, yMax] = polar(startAngle + totalSweep, r + 15);

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <svg
        viewBox="0 0 220 192"
        className={`${size === "lg" ? "w-52 h-44 sm:w-56 sm:h-48" : "w-44 h-36 sm:w-48 sm:h-40"} overflow-visible`}
      >
        <path
          d={arcPath(startAngle, startAngle + totalSweep)}
          fill="none"
          stroke="currentColor"
          className="text-slate-200"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {norm > 0.005 && (
          <path
            d={arcPath(startAngle, startAngle + sweep)}
            fill="none"
            stroke={strokeColor}
            strokeWidth="12"
            strokeLinecap="round"
            style={{
              transition: "all 140ms ease-out",
              filter: active ? `drop-shadow(0 0 6px ${strokeColor}66)` : undefined,
            }}
          />
        )}
        {/* Scale tick labels */}
        <text
          x={xMin}
          y={yMin + 3}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-400 font-mono"
          style={{ fontSize: "8.5px" }}
        >
          0
        </text>
        <text
          x={xMid}
          y={yMid}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-400 font-mono"
          style={{ fontSize: "8.5px" }}
        >
          {midLabel}
        </text>
        <text
          x={xMax}
          y={yMax + 3}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-400 font-mono"
          style={{ fontSize: "8.5px" }}
        >
          {maxLabel}
        </text>

        {/* Primary numeric readout — uses currentColor + text-slate-900 for Light & Dark mode */}
        <text
          x={cx}
          y={cy - 6}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-900 font-mono font-bold"
          style={{ fontSize: "30px" }}
        >
          {val}
        </text>
        <text
          x={cx}
          y={cy + 14}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-500 font-semibold uppercase tracking-wider"
          style={{ fontSize: "10.5px" }}
        >
          {unit}
        </text>
        <text
          x={cx}
          y={cy + 36}
          textAnchor="middle"
          fill="currentColor"
          className="text-slate-500 font-bold uppercase tracking-widest"
          style={{ fontSize: "9.5px" }}
        >
          {title}
        </text>
        {statusText ? (
          <text
            x={cx}
            y={cy + 52}
            textAnchor="middle"
            fill="currentColor"
            className="text-slate-400 font-mono"
            style={{ fontSize: "9px" }}
          >
            {statusText}
          </text>
        ) : peakMbps > 0 ? (
          <text
            x={cx}
            y={cy + 52}
            textAnchor="middle"
            fill="currentColor"
            className="text-slate-400 font-mono"
            style={{ fontSize: "9px" }}
          >
            Peak {peakMbps.toFixed(1)} Mbps
          </text>
        ) : null}
      </svg>
    </div>
  );
}

function ThroughputWaveform({ dlPoints, ulPoints, t }) {
  const w = 480;
  const h = 124;
  const all = [...dlPoints, ...ulPoints];
  const maxVal = Math.max(100, ...all) * 1.15;

  const toLine = (pts) => {
    if (!pts || pts.length === 0) return "";
    if (pts.length === 1) {
      const y = h - 10 - (pts[0] / maxVal) * (h - 24);
      return `M 4 ${y.toFixed(1)} L ${w - 4} ${y.toFixed(1)}`;
    }
    return pts
      .map((v, i) => {
        const x = 4 + (i / (pts.length - 1)) * (w - 8);
        const y = h - 10 - (v / maxVal) * (h - 24);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const toArea = (pts) => {
    if (!pts || pts.length < 2) return "";
    const line = toLine(pts);
    return `${line} L ${w - 4} ${h - 6} L 4 ${h - 6} Z`;
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-700">{t("Live Throughput Waveform")}</span>
        <div className="flex items-center gap-3 font-mono text-[10px]">
          <span className="inline-flex items-center gap-1 text-sky-600">
            <span className="h-2 w-2 rounded-full bg-sky-500" /> {t("Download")}
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t("Upload")}
          </span>
          <span className="text-slate-400" data-no-translate="1">
            {Math.round(maxVal)} Mbps
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28">
        <defs>
          <linearGradient id="stDlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#0284c7" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="stUlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1="0"
            y1={(h * f).toFixed(1)}
            x2={w}
            y2={(h * f).toFixed(1)}
            stroke="currentColor"
            className="text-slate-200"
            strokeDasharray="3 3"
          />
        ))}
        {dlPoints.length >= 2 && <path d={toArea(dlPoints)} fill="url(#stDlGrad)" />}
        {ulPoints.length >= 2 && <path d={toArea(ulPoints)} fill="url(#stUlGrad)" />}
        {dlPoints.length > 0 && (
          <path
            d={toLine(dlPoints)}
            fill="none"
            stroke="var(--brand-primary, #0284c7)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {ulPoints.length > 0 && (
          <path
            d={toLine(ulPoints)}
            fill="none"
            stroke="#10b981"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {dlPoints.length === 0 && ulPoints.length === 0 && (
          <text
            x={w / 2}
            y={h / 2}
            textAnchor="middle"
            fill="currentColor"
            className="text-slate-400"
            style={{ fontSize: "11px" }}
          >
            {t("Start a test to stream live throughput samples")}
          </text>
        )}
      </svg>
    </div>
  );
}

function PingHistogram({ samples, title, t }) {
  const maxVal = Math.max(1, ...(samples || [1]));
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-700">{title || t("Per-Packet Latency Distribution (ms)")}</span>
        <span className="font-mono text-[10px] text-slate-500" data-no-translate="1">
          {samples?.length || 0} {t("samples")}
        </span>
      </div>
      <div className="flex items-end gap-1 h-24 pt-2">
        {samples && samples.length > 0 ? (
          samples.map((v, i) => {
            const pct = Math.max(8, Math.min(100, (v / maxVal) * 100));
            const color =
              v < 15 ? "bg-emerald-500" : v < 45 ? "bg-sky-500" : v < 100 ? "bg-amber-500" : "bg-rose-500";
            return (
              <div
                key={i}
                title={`#${i + 1}: ${v} ms`}
                style={{ height: `${pct}%` }}
                className={`flex-1 min-w-[4px] rounded-t ${color} transition-all`}
              />
            );
          })
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
            {t("No RTT samples yet")}
          </div>
        )}
      </div>
    </div>
  );
}

// Reference European & Regional Hub cities for Geographic Route Map context
const REF_CITIES = [
  { name: "London", lat: 51.51, lon: -0.13 },
  { name: "Paris", lat: 48.86, lon: 2.35 },
  { name: "Amsterdam", lat: 52.37, lon: 4.9 },
  { name: "Frankfurt", lat: 50.11, lon: 8.68 },
  { name: "Zurich", lat: 47.37, lon: 8.54 },
  { name: "Milan", lat: 45.46, lon: 9.19 },
  { name: "Prague", lat: 50.08, lon: 14.44 },
  { name: "Vienna", lat: 48.21, lon: 16.37 },
  { name: "Zagreb", lat: 45.81, lon: 15.98 },
  { name: "Warsaw", lat: 52.23, lon: 21.01 },
  { name: "Stockholm", lat: 59.33, lon: 18.07 },
  { name: "Sofia", lat: 42.7, lon: 23.32 },
  { name: "Bucharest", lat: 44.43, lon: 26.1 },
  { name: "Athens", lat: 37.98, lon: 23.73 },
  { name: "Istanbul", lat: 41.01, lon: 28.98 },
  { name: "Madrid", lat: 40.42, lon: -3.7 },
];

// Lightweight stylized European/Regional landmass outlines (lat, lon pairs)
const LANDMASS_POLYGONS = [
  // Western, Central & Southern Europe mainland
  [
    [36.0, -9.0], [43.5, -9.2], [43.4, -1.8], [48.4, -4.7], [51.0, 2.0], [53.5, 6.0],
    [54.8, 8.6], [57.5, 10.5], [54.4, 13.5], [54.8, 19.0], [59.5, 24.8], [60.0, 30.0],
    [55.0, 38.0], [47.0, 38.5], [45.0, 33.5], [46.3, 30.5], [44.0, 28.6], [41.2, 29.0],
    [40.6, 26.0], [37.5, 24.0], [38.0, 21.0], [41.8, 19.2], [45.5, 13.6], [44.0, 12.6],
    [40.3, 18.2], [38.0, 15.6], [41.8, 12.2], [44.4, 8.9], [43.3, 5.2], [42.5, 3.1],
    [39.5, -0.3], [36.0, -5.5],
  ],
  // Great Britain
  [
    [50.1, -5.6], [53.4, -3.2], [55.8, -5.0], [58.6, -3.1], [57.1, -2.0],
    [55.0, -1.4], [52.8, 1.7], [51.1, 1.4], [50.2, -3.6],
  ],
  // Ireland
  [
    [51.5, -9.8], [54.3, -8.5], [55.2, -6.1], [53.3, -6.1], [52.1, -6.5],
  ],
  // Scandinavia
  [
    [55.4, 12.8], [58.0, 7.0], [62.5, 5.5], [68.5, 15.0], [70.8, 25.0],
    [68.0, 31.0], [60.5, 28.0], [60.2, 20.0], [65.5, 22.0], [59.3, 18.5], [56.0, 15.5],
  ],
  // Anatolia / Turkey
  [
    [41.2, 29.0], [42.0, 35.0], [41.2, 41.5], [37.0, 42.0], [36.5, 36.0],
    [36.2, 30.0], [38.4, 26.8], [40.2, 26.4],
  ],
];

function GeographicRouteMap({ routeTrace, loading, activeNode, onRetrace, t }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const w = 780;
  const h = 320;

  const { waypoints, routePathD, segmentPaths, project, latTicks, lonTicks, visibleRefCities } = useMemo(() => {
    const pts = [];
    if (routeTrace?.client && Number.isFinite(Number(routeTrace.client.lat)) && Number.isFinite(Number(routeTrace.client.lon))) {
      pts.push({
        kind: "client",
        hop: 0,
        label: routeTrace.client.city || t("Your Network"),
        ip: routeTrace.client.ip || "—",
        city: [routeTrace.client.city, routeTrace.client.country_code || routeTrace.client.country].filter(Boolean).join(", "),
        asn: routeTrace.client.asn || routeTrace.client.isp || "",
        rtt_ms: 0,
        lat: Number(routeTrace.client.lat),
        lon: Number(routeTrace.client.lon),
      });
    }
    const hops = routeTrace?.hops || [];
    hops.forEach((hp) => {
      if (Number.isFinite(Number(hp.lat)) && Number.isFinite(Number(hp.lon))) {
        pts.push({
          kind: "hop",
          hop: hp.hop,
          label: hp.city || `Hop ${hp.hop}`,
          ip: hp.ip || "—",
          city: [hp.city, hp.country_code || hp.country].filter(Boolean).join(", ") || (hp.is_private ? "Exchange Fabric" : "—"),
          asn: [hp.asn, hp.isp].filter(Boolean).join(" · "),
          rtt_ms: hp.rtt_ms,
          lat: Number(hp.lat),
          lon: Number(hp.lon),
        });
      }
    });
    if (routeTrace?.target && Number.isFinite(Number(routeTrace.target.lat)) && Number.isFinite(Number(routeTrace.target.lon))) {
      pts.push({
        kind: "target",
        hop: hops.length + 1,
        label: routeTrace.target.name || routeTrace.target.city || activeNode?.name || "Target",
        ip: routeTrace.target.ip || activeNode?.host || "—",
        city: [routeTrace.target.city, routeTrace.target.country_code || routeTrace.target.country].filter(Boolean).join(", "),
        asn: routeTrace.target.asn || "",
        rtt_ms: routeTrace.total_rtt_ms ?? (hops.length ? hops[hops.length - 1]?.rtt_ms : 0),
        lat: Number(routeTrace.target.lat),
        lon: Number(routeTrace.target.lon),
      });
    } else if (activeNode && Number.isFinite(Number(activeNode.lat)) && Number.isFinite(Number(activeNode.lon))) {
      pts.push({
        kind: "target",
        hop: 1,
        label: activeNode.name,
        ip: activeNode.host || "—",
        city: activeNode.location || activeNode.country_code || "Exchange",
        asn: activeNode.asn ? `AS${activeNode.asn}` : "",
        rtt_ms: activeNode.last_rtt_ms ?? 0,
        lat: Number(activeNode.lat),
        lon: Number(activeNode.lon),
      });
    }

    // Determine bounding box with generous European/regional framing
    let minLat = 39;
    let maxLat = 56;
    let minLon = -3;
    let maxLon = 31;
    if (pts.length > 0) {
      const lats = pts.map((p) => p.lat);
      const lons = pts.map((p) => p.lon);
      const pMinLat = Math.min(...lats);
      const pMaxLat = Math.max(...lats);
      const pMinLon = Math.min(...lons);
      const pMaxLon = Math.max(...lons);
      const latSpan = Math.max(11, (pMaxLat - pMinLat) * 1.65);
      const lonSpan = Math.max(22, (pMaxLon - pMinLon) * 1.55);
      const cLat = (pMinLat + pMaxLat) / 2;
      const cLon = (pMinLon + pMaxLon) / 2;
      minLat = Math.max(-60, cLat - latSpan / 2);
      maxLat = Math.min(74, cLat + latSpan / 2);
      minLon = Math.max(-140, cLon - lonSpan / 2);
      maxLon = Math.min(160, cLon + lonSpan / 2);
    }

    // Aspect-ratio correction so shapes don't stretch
    const padX = 48;
    const padY = 34;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;
    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.max(0.35, Math.cos(midLatRad));
    const geoW = (maxLon - minLon) * cosLat;
    const geoH = maxLat - minLat;
    const scale = Math.min(innerW / Math.max(0.01, geoW), innerH / Math.max(0.01, geoH));
    const usedW = geoW * scale;
    const usedH = geoH * scale;
    const offX = padX + (innerW - usedW) / 2;
    const offY = padY + (innerH - usedH) / 2;

    const proj = (lat, lon) => [
      offX + (lon - minLon) * cosLat * scale,
      offY + (maxLat - lat) * scale,
    ];

    const projectedPts = pts.map((p, idx) => {
      const [x, y] = proj(p.lat, p.lon);
      return { ...p, x, y, idx };
    });

    // Build curved Bezier segments between spatially distinct consecutive waypoints
    const segs = [];
    let fullD = "";
    for (let i = 0; i < projectedPts.length - 1; i++) {
      const a = projectedPts[i];
      const b = projectedPts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) continue;
      // Gentle perpendicular arc offset
      const bend = Math.min(44, Math.max(10, dist * 0.18)) * (i % 2 === 0 ? -1 : 1);
      const mx = (a.x + b.x) / 2 - (dy / dist) * bend;
      const my = (a.y + b.y) / 2 + (dx / dist) * bend;
      const d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
      segs.push({ d, from: a, to: b });
      if (!fullD) {
        fullD = d;
      } else {
        fullD += ` Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
      }
    }

    const latStep = maxLat - minLat > 24 ? 10 : 5;
    const lonStep = maxLon - minLon > 40 ? 15 : 10;
    const lTicks = [];
    for (let la = Math.ceil(minLat / latStep) * latStep; la <= maxLat; la += latStep) lTicks.push(la);
    const loTicks = [];
    for (let lo = Math.ceil(minLon / lonStep) * lonStep; lo <= maxLon; lo += lonStep) loTicks.push(lo);

    const visRefs = REF_CITIES.map((c) => {
      const [x, y] = proj(c.lat, c.lon);
      return { ...c, x, y };
    }).filter((c) => c.x >= 20 && c.x <= w - 20 && c.y >= 18 && c.y <= h - 18);

    return {
      waypoints: projectedPts,
      routePathD: fullD,
      segmentPaths: segs,
      project: proj,
      latTicks: lTicks,
      lonTicks: loTicks,
      visibleRefCities: visRefs,
    };
  }, [routeTrace, activeNode, t]);

  const hoveredPoint = hoveredIdx != null ? waypoints[hoveredIdx] : null;
  const hops = routeTrace?.hops || [];

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Map Header */}
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-slate-900 text-xs">
          <Route className="h-4 w-4 text-sky-600" />
          <span>{t("Live Geographic Route Map")}</span>
          {routeTrace && (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-700" data-no-translate="1">
              {routeTrace.total_hops || hops.length} {t("hops")} · {routeTrace.total_rtt_ms ?? 0} ms
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {routeTrace?.client?.city && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-slate-500" data-no-translate="1">
              <MapPin className="h-3 w-3 text-emerald-500" />
              {routeTrace.client.city} → {routeTrace.target?.name || activeNode?.name}
            </span>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onRetrace}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            {loading ? t("Tracing...") : t("Trace Route")}
          </button>
        </div>
      </div>

      {/* Interactive Stylized Geographic SVG Canvas */}
      <div
        className="relative w-full overflow-hidden"
        style={{ background: "radial-gradient(circle at 50% 25%, #111c33 0%, #070d19 100%)" }}
      >
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-56 sm:h-64 block select-none">
          <defs>
            <linearGradient id="routeStrokeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="50%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
            <filter id="routeGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle Lat/Lon Graticule Grid */}
          {latTicks.map((la) => {
            const [, y] = project(la, 0);
            if (y < 6 || y > h - 6) return null;
            return (
              <g key={`lat-${la}`}>
                <line x1="0" y1={y.toFixed(1)} x2={w} y2={y.toFixed(1)} stroke="#1e293b" strokeWidth="0.7" strokeDasharray="3 5" />
                <text x="8" y={y - 3} fill="#475569" fontSize="8.5" fontFamily="monospace">
                  {la >= 0 ? `${la}°N` : `${Math.abs(la)}°S`}
                </text>
              </g>
            );
          })}
          {lonTicks.map((lo) => {
            const [x] = project(45, lo);
            if (x < 24 || x > w - 16) return null;
            return (
              <g key={`lon-${lo}`}>
                <line x1={x.toFixed(1)} y1="0" x2={x.toFixed(1)} y2={h} stroke="#1e293b" strokeWidth="0.7" strokeDasharray="3 5" />
                <text x={x + 3} y={h - 6} fill="#475569" fontSize="8.5" fontFamily="monospace">
                  {lo >= 0 ? `${lo}°E` : `${Math.abs(lo)}°W`}
                </text>
              </g>
            );
          })}

          {/* Stylized European/Regional Landmass Silhouettes */}
          {LANDMASS_POLYGONS.map((poly, idx) => {
            const d =
              poly
                .map(([la, lo], i) => {
                  const [x, y] = project(la, lo);
                  return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(" ") + " Z";
            return (
              <path
                key={`land-${idx}`}
                d={d}
                fill="#162238"
                fillOpacity="0.58"
                stroke="#273a59"
                strokeWidth="0.9"
              />
            );
          })}

          {/* Regional City Reference Markers */}
          {visibleRefCities.map((c) => (
            <g key={c.name}>
              <circle cx={c.x.toFixed(1)} cy={c.y.toFixed(1)} r="2" fill="#475569" />
              <text
                x={(c.x + 5).toFixed(1)}
                y={(c.y + 3).toFixed(1)}
                fill="#64748b"
                fontSize="8.5"
                fontFamily="sans-serif"
              >
                {c.name}
              </text>
            </g>
          ))}

          {/* Glowing Curved Bezier Route Paths */}
          {segmentPaths.map((seg, i) => (
            <g key={`seg-${i}`}>
              <path
                d={seg.d}
                fill="none"
                stroke="#38bdf8"
                strokeOpacity="0.24"
                strokeWidth="5.5"
                strokeLinecap="round"
              />
              <path
                d={seg.d}
                fill="none"
                stroke="url(#routeStrokeGrad)"
                strokeWidth="2.1"
                strokeDasharray="6 4"
                strokeLinecap="round"
                filter="url(#routeGlow)"
              />
            </g>
          ))}

          {/* Animated Traveling Packet Dots along the full combined route path */}
          {routePathD && (
            <>
              <circle r="3.6" fill="#38bdf8" filter="url(#routeGlow)">
                <animateMotion dur="3.4s" repeatCount="indefinite" path={routePathD} />
              </circle>
              <circle r="2.8" fill="#34d399" filter="url(#routeGlow)">
                <animateMotion dur="3.4s" begin="1.15s" repeatCount="indefinite" path={routePathD} />
              </circle>
              <circle r="2.4" fill="#fbbf24" filter="url(#routeGlow)">
                <animateMotion dur="3.4s" begin="2.3s" repeatCount="indefinite" path={routePathD} />
              </circle>
            </>
          )}

          {/* Waypoint Markers (Client -> Hops -> Target) */}
          {waypoints.map((pt, idx) => {
            const isClient = pt.kind === "client";
            const isTarget = pt.kind === "target";
            const color = isClient ? "#10b981" : isTarget ? "#f59e0b" : "#38bdf8";
            const activeHover = hoveredIdx === idx;
            return (
              <g
                key={`${pt.kind}-${pt.hop}-${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {(isClient || isTarget) && (
                  <circle
                    cx={pt.x.toFixed(1)}
                    cy={pt.y.toFixed(1)}
                    r={activeHover ? 13 : 10}
                    fill={color}
                    fillOpacity="0.22"
                    stroke={color}
                    strokeOpacity="0.55"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={pt.x.toFixed(1)}
                  cy={pt.y.toFixed(1)}
                  r={isClient || isTarget ? 5.5 : activeHover ? 5.5 : 4}
                  fill={color}
                  stroke="#070d19"
                  strokeWidth="1.5"
                />
                {(isClient || isTarget) && (
                  <g>
                    <rect
                      x={Math.min(w - 135, Math.max(8, pt.x - 56)).toFixed(1)}
                      y={(pt.y - 26).toFixed(1)}
                      width="112"
                      height="16"
                      rx="4"
                      fill="#0b1324"
                      fillOpacity="0.9"
                      stroke={color}
                      strokeOpacity="0.65"
                      strokeWidth="0.8"
                    />
                    <text
                      x={Math.min(w - 79, Math.max(64, pt.x)).toFixed(1)}
                      y={(pt.y - 15).toFixed(1)}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="9"
                      fontWeight="700"
                      fontFamily="sans-serif"
                    >
                      {(isClient ? `● ${pt.label}` : `★ ${pt.label}`).slice(0, 20)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>

        {/* Legend Overlay */}
        <div
          className="absolute bottom-2 left-3 flex flex-wrap items-center gap-3 rounded-md px-2.5 py-1 text-[10px] font-mono"
          style={{ backgroundColor: "rgba(7, 13, 25, 0.78)", color: "#cbd5e1", border: "1px solid rgba(51,65,85,0.5)" }}
        >
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#10b981" }} /> {t("Client")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#38bdf8" }} /> {t("Transit Hop")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#f59e0b" }} /> {t("Target Node")}
          </span>
        </div>

        {/* Interactive Hover Card */}
        {hoveredPoint && (
          <div
            className="absolute top-2.5 right-3 rounded-lg px-3 py-2 text-[11px] shadow-xl max-w-xs"
            style={{
              backgroundColor: "rgba(9, 15, 29, 0.94)",
              color: "#f8fafc",
              border: "1px solid rgba(56, 189, 248, 0.45)",
            }}
            data-no-translate="1"
          >
            <div className="font-bold flex items-center justify-between gap-3">
              <span>
                {hoveredPoint.kind === "client"
                  ? "Client Origin"
                  : hoveredPoint.kind === "target"
                  ? "Target Node"
                  : `Hop #${hoveredPoint.hop}`}
              </span>
              {hoveredPoint.rtt_ms != null && hoveredPoint.kind !== "client" && (
                <span className="font-mono text-sky-400">{hoveredPoint.rtt_ms} ms</span>
              )}
            </div>
            <div className="font-mono text-[10px] text-slate-300 mt-0.5">{hoveredPoint.ip}</div>
            {hoveredPoint.city && <div className="text-[10px] text-slate-400">{hoveredPoint.city}</div>}
            {hoveredPoint.asn && <div className="text-[10px] text-emerald-400 truncate">{hoveredPoint.asn}</div>}
          </div>
        )}

        {/* Loading Overlay */}
        {loading && (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{ backgroundColor: "rgba(7, 13, 25, 0.45)" }}
          >
            <div
              className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: "#0f172a", color: "#38bdf8", border: "1px solid rgba(56,189,248,0.4)" }}
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {t("Tracing live network route...")}
            </div>
          </div>
        )}
      </div>

      {/* Live Hop-by-Hop Route Table */}
      <div className="border-t border-slate-200 overflow-x-auto">
        <table className="w-full text-xs" data-no-translate="1">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-slate-500">
              <th className="px-3 py-1.5 font-semibold w-16">{t("Hop #")}</th>
              <th className="px-3 py-1.5 font-semibold">{t("IP Address")}</th>
              <th className="px-3 py-1.5 font-semibold">{t("City / Country")}</th>
              <th className="px-3 py-1.5 font-semibold">{t("ASN / ISP")}</th>
              <th className="px-3 py-1.5 font-semibold text-right">{t("RTT ms")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {routeTrace?.client && (
              <tr className="bg-emerald-50/40">
                <td className="px-3 py-1.5 font-mono font-bold text-emerald-700">SRC</td>
                <td className="px-3 py-1.5 font-mono text-slate-900">{routeTrace.client.ip}</td>
                <td className="px-3 py-1.5 text-slate-700">
                  {[routeTrace.client.city, routeTrace.client.country_code || routeTrace.client.country]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </td>
                <td className="px-3 py-1.5 text-slate-600 truncate max-w-[220px]">
                  {[routeTrace.client.asn, routeTrace.client.isp].filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="px-3 py-1.5 font-mono text-right text-emerald-700">0.0 ms</td>
              </tr>
            )}
            {hops.map((hp) => {
              const rtt = Number(hp.rtt_ms || 0);
              const rttTone =
                rtt < 15 ? "text-emerald-600" : rtt < 50 ? "text-sky-600" : rtt < 110 ? "text-amber-600" : "text-rose-600";
              return (
                <tr key={`${hp.hop}-${hp.ip}`} className="hover:bg-slate-50">
                  <td className="px-3 py-1.5 font-mono font-semibold text-slate-500">#{hp.hop}</td>
                  <td className="px-3 py-1.5 font-mono text-slate-900">{hp.ip}</td>
                  <td className="px-3 py-1.5 text-slate-700">
                    {[hp.city, hp.country_code || hp.country].filter(Boolean).join(", ") ||
                      (hp.is_private ? "Exchange Fabric" : "—")}
                  </td>
                  <td className="px-3 py-1.5 text-slate-600 truncate max-w-[240px]">
                    {[hp.asn, hp.isp].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className={`px-3 py-1.5 font-mono font-semibold text-right ${rttTone}`}>
                    {hp.rtt_ms != null ? `${hp.rtt_ms} ms` : "—"}
                  </td>
                </tr>
              );
            })}
            {!loading && hops.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                  {t("Start a test or click Trace Route to map live network hops.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function SpeedTestPanel() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [cfg, setCfg] = useState(null);
  const [loading, setLoading] = useState(true);

  // Mode: 'stream' (Speed Test) | 'probe' (ASN / Target IP & Router Probe)
  const [mode, setMode] = useState("stream");

  // Stream / Live Speed Test state
  const [selectedNodeId, setSelectedNodeId] = useState(0);
  const [streams, setStreams] = useState(6);
  const [durationSec, setDurationSec] = useState(15);
  const [phase, setPhase] = useState("idle"); // idle | tracing | ping | download | upload | probe | done
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveDlMbps, setLiveDlMbps] = useState(0);
  const [liveUlMbps, setLiveUlMbps] = useState(0);
  const [peakDlMbps, setPeakDlMbps] = useState(0);
  const [peakUlMbps, setPeakUlMbps] = useState(0);
  const [dlSeries, setDlSeries] = useState([]);
  const [ulSeries, setUlSeries] = useState([]);
  const [pingSamples, setPingSamples] = useState([]);
  const [summary, setSummary] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalProbeData, setModalProbeData] = useState(null);
  const abortRef = useRef(null);
  const elapsedTimerRef = useRef(null);

  // Interactive Geographic Route Trace state
  const [routeTrace, setRouteTrace] = useState(null);
  const [traceLoading, setTraceLoading] = useState(false);

  // Active Nodes directory client-side search & pagination
  const [nodeSearch, setNodeSearch] = useState("");
  const [nodePage, setNodePage] = useState(1);
  const [nodePageSize, setNodePageSize] = useState(10);

  // Strict Per-User Server-Side Paginated History
  const [histRows, setHistRows] = useState([]);
  const [histTotal, setHistTotal] = useState(0);
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(10);
  const [histSearch, setHistSearch] = useState("");
  const [histScope, setHistScope] = useState("user");
  const [histLoading, setHistLoading] = useState(false);

  // ASN / Target IP / MikroTik Probe tab state
  const [sourceNodeId, setSourceNodeId] = useState(0);
  const [targetType, setTargetType] = useState("node"); // node | asn | ip
  const [probeNodeId, setProbeNodeId] = useState("");
  const [probeAsn, setProbeAsn] = useState("");
  const [probeIp, setProbeIp] = useState("");
  const [probeCount, setProbeCount] = useState(12);
  const [runBtest, setRunBtest] = useState(false);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeRes, setProbeRes] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadHistory = useCallback(async (page = histPage, pageSize = histPageSize, q = histSearch) => {
    setHistLoading(true);
    try {
      const h = await apiGet(
        `/speedtest/history?page=${page}&page_size=${pageSize}&q=${encodeURIComponent(q || "")}`
      );
      setHistRows(h.results || []);
      setHistTotal(Number(h.total || 0));
      setHistScope(h.scope || "user");
    } catch {
      // ignore
    } finally {
      setHistLoading(false);
    }
  }, [histPage, histPageSize, histSearch]);

  const loadConfig = async () => {
    try {
      const c = await apiGet("/speedtest/config");
      setCfg(c);
      if (c?.limits) {
        const defS = Number(c.limits.default_streams || 6);
        const validStreams = [4, 6, 8, 12];
        setStreams(validStreams.includes(defS) ? defS : 6);
        const maxDur = Math.max(10, Math.min(30, Number(c.limits.test_duration_sec || 30)));
        setDurationSec(maxDur >= 15 ? 15 : 10);
        setProbeCount(Math.min(c.limits.ping_count || 20, 12));
      }
      const mkNodes = (c?.nodes || []).filter((n) => n.node_type === "mikrotik");
      if (mkNodes.length > 0 && !probeNodeId) {
        setProbeNodeId(String(mkNodes[0].id));
      }
    } catch (ex) {
      swal({ icon: "error", title: t("Speed Test Unavailable"), text: ex.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    };
  }, []);

  // Debounced server-side paginated history loader
  useEffect(() => {
    const timer = setTimeout(() => {
      loadHistory(histPage, histPageSize, histSearch);
    }, histSearch ? 220 : 0);
    return () => clearTimeout(timer);
  }, [histPage, histPageSize, histSearch, loadHistory]);

  // Escape key closes expanded live modal
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (ev) => {
      if (ev.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  const allNodes = useMemo(() => cfg?.nodes || [], [cfg]);
  const mikrotikNodes = useMemo(
    () => allNodes.filter((n) => n.node_type === "mikrotik"),
    [allNodes]
  );
  const allProbeNodes = useMemo(() => allNodes.filter((n) => n.id > 0), [allNodes]);

  const activeNode = useMemo(
    () => allNodes.find((n) => Number(n.id) === Number(selectedNodeId)) || allNodes[0],
    [allNodes, selectedNodeId]
  );

  const durationOptions = useMemo(() => {
    const maxDur = Math.max(10, Math.min(30, Number(cfg?.limits?.test_duration_sec || 30)));
    const opts = [10, 15, 30].filter((d) => d <= maxDur);
    if (!opts.includes(maxDur) && maxDur > 10 && maxDur < 30) opts.push(maxDur);
    return opts.length ? opts : [10];
  }, [cfg]);

  // Filtered & paginated Active Nodes directory
  const filteredNodes = useMemo(() => {
    const q = nodeSearch.trim().toLowerCase();
    if (!q) return allNodes;
    return allNodes.filter((n) =>
      [n.name, n.host, n.location, n.node_type, n.asn ? `AS${n.asn}` : "", n.uplink_iface, n.status]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [allNodes, nodeSearch]);

  const pagedNodes = useMemo(() => {
    const start = (nodePage - 1) * nodePageSize;
    return filteredNodes.slice(start, start + nodePageSize);
  }, [filteredNodes, nodePage, nodePageSize]);

  const triggerRouteTrace = useCallback(async (nodeObj) => {
    if (!nodeObj) return null;
    setTraceLoading(true);
    try {
      const data = await apiSend("/speedtest/route-trace", "POST", {
        node_id: Number(nodeObj.id) || 0,
        target_ip: nodeObj.id > 0 && nodeObj.host ? nodeObj.host : undefined,
      });
      setRouteTrace(data);
      return data;
    } catch {
      return null;
    } finally {
      setTraceLoading(false);
    }
  }, []);

  const clearElapsedTimer = () => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  };

  const stopStreamTest = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    clearElapsedTimer();
    setPhase("idle");
  };

  const runSpeedTest = async (overrideNode = null) => {
    const targetNode = overrideNode || activeNode;
    if (!targetNode) return;
    if (overrideNode) setSelectedNodeId(Number(overrideNode.id));

    // Abort any previous test cleanly
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    clearElapsedTimer();

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const sig = ctrl.signal;

    setModalOpen(true);
    setSummary(null);
    setModalProbeData(null);
    setDlSeries([]);
    setUlSeries([]);
    setPingSamples([]);
    setLiveDlMbps(0);
    setLiveUlMbps(0);
    setPeakDlMbps(0);
    setPeakUlMbps(0);
    setElapsedSec(0);
    setRouteTrace(null);

    const testStartMs = performance.now();
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.min(durationSec, (performance.now() - testStartMs) / 1000));
    }, 200);

    // Fire live geographic route trace concurrently!
    setPhase("tracing");
    const tracePromise = triggerRouteTrace(targetNode);

    // If selected node is MikroTik or Target Probe, run live RouterOS ICMP/TCP micro-probe inside modal so it ALWAYS succeeds!
    if (isProbeOnlyNode(targetNode)) {
      setPhase("probe");
      try {
        const probeData = await apiSend("/speedtest/probe", "POST", {
          node_id: Number(targetNode.id),
          ping_count: Math.min(20, Math.max(8, Number(cfg?.limits?.ping_count || 16))),
          run_btest: false,
        });
        if (sig.aborted) return;
        await tracePromise.catch(() => {});
        const p = probeData?.primary || {};
        const samples = p.samples || [];
        setPingSamples(samples);
        setModalProbeData(probeData);
        const bDl = Number(probeData?.btest?.download_mbps || 0);
        const bUl = Number(probeData?.btest?.upload_mbps || 0);
        setLiveDlMbps(bDl);
        setLiveUlMbps(bUl);
        setSummary({
          node_id: targetNode.id,
          node_name: targetNode.name,
          target_asn: targetNode.asn || null,
          target_ip: probeData.target_ip || targetNode.host || "",
          test_mode: "router_probe",
          download_mbps: bDl,
          upload_mbps: bUl,
          peak_download_mbps: bDl,
          peak_upload_mbps: bUl,
          ping_min_ms: Number(p.min_ms || 0),
          ping_avg_ms: Number(p.avg_ms || 0),
          ping_median_ms: Number(p.median_ms || 0),
          ping_max_ms: Number(p.max_ms || 0),
          ping_p95_ms: Number(p.p95_ms || 0),
          ping_p99_ms: Number(p.p99_ms || 0),
          jitter_ms: Number(p.jitter_ms || 0),
          loaded_dl_ping_ms: Number(p.avg_ms || 0),
          loaded_ul_ping_ms: Number(p.avg_ms || 0),
          bufferbloat_grade: "A",
          packet_loss_pct: Number(p.packet_loss_pct || 0),
          ttfb_ms: Number(probeData?.tcp_handshake?.handshake_ms || 0),
          streams: 1,
          payload_mb: 0,
          duration_sec: Math.round((performance.now() - testStartMs) / 1000),
        });
        setPhase("done");
        setHistPage(1);
        loadHistory(1, histPageSize, histSearch);
      } catch (ex) {
        if (!sig.aborted) {
          setPhase("idle");
          swal({ icon: "error", title: t("Router Probe Error"), text: ex.message });
        }
      } finally {
        clearElapsedTimer();
        abortRef.current = null;
      }
      return;
    }

    // Same-origin streaming endpoints (ALWAYS via /api/v1/speedtest/* or /api/v1/speedtest/nodes/{id}/* — never mixed-content http://!)
    const ep = resolveStreamEndpoints(targetNode);
    const authHdrs = buildAuthHeaders();

    try {
      // 1. Idle Ping, Jitter (RFC 3550), Packet Loss & TTFB
      setPhase("ping");
      const pingCount = Math.min(16, Math.max(8, Number(cfg?.limits?.ping_count || 12)));
      const pSamples = [];
      let failedPings = 0;
      let ttfb = 0;
      let lastPingError = "";

      for (let i = 0; i < pingCount; i++) {
        if (sig.aborted) return;
        const t0 = performance.now();
        try {
          const resp = await fetch(`${ep.ping}?n=${i}&t=${Date.now()}`, {
            cache: "no-store",
            headers: authHdrs,
            signal: sig,
          });
          const rtt = performance.now() - t0;
          if (i === 0) ttfb = Number(rtt.toFixed(2));
          if (resp.ok) {
            await resp.text();
            pSamples.push(Number(rtt.toFixed(2)));
            setPingSamples([...pSamples]);
          } else {
            failedPings++;
            const errJson = await resp.json().catch(() => null);
            lastPingError = errJson?.detail || `HTTP ${resp.status}`;
          }
        } catch (ex) {
          if (sig.aborted) return;
          failedPings++;
          lastPingError = ex.message || "Network error";
        }
      }

      if (pSamples.length === 0) {
        throw new Error(
          lastPingError || `Unable to reach Speed Test node '${targetNode.name}'. Check agent health.`
        );
      }

      const idleStats = computeStats(pSamples);
      const lossPct = Number(((failedPings / pingCount) * 100).toFixed(2));

      // Budget remaining duration evenly across continuous Download & Upload loops (up to 30s total!)
      const pingElapsedSec = (performance.now() - testStartMs) / 1000;
      const remainingSec = Math.max(8, durationSec - pingElapsedSec);
      const dlTargetMs = Math.max(4000, Math.floor((remainingSec / 2) * 1000));
      const ulTargetMs = Math.max(4000, Math.floor((remainingSec / 2) * 1000));

      // 2. Time-Based Continuous Multi-Stream Download Loop (saturates up to 1000+ Mbps)
      setPhase("download");
      const dlCtrl = new AbortController();
      const onMasterAbortDl = () => dlCtrl.abort();
      sig.addEventListener("abort", onMasterAbortDl, { once: true });

      const maxDlLimit = Math.max(50, Number(cfg?.limits?.max_download_mb || 500));
      const dlChunkMb = Math.min(50, Math.max(10, Math.floor(maxDlLimit / 2)));
      const loadedDlPings = [];
      let dlBytesTotal = 0;
      let dlWindowBytes = 0;
      let dlWindowStart = performance.now();
      const dlStart = performance.now();
      const dlSamples = [];
      let dlPeakVal = 0;
      let dlDone = false;

      const dlTimeout = setTimeout(() => {
        dlDone = true;
        dlCtrl.abort();
      }, dlTargetMs);

      const dlTicker = setInterval(() => {
        const now = performance.now();
        const winDt = Math.max(0.05, (now - dlWindowStart) / 1000);
        const totDt = Math.max(0.15, (now - dlStart) / 1000);
        if (dlBytesTotal > 0) {
          const instMbps = (dlWindowBytes * 8) / (winDt * 1_000_000);
          const cumMbps = (dlBytesTotal * 8) / (totDt * 1_000_000);
          // Blend instantaneous & cumulative for crisp yet stable gigabit gauge reading
          const blended = Number((totDt < 0.6 ? cumMbps : instMbps * 0.65 + cumMbps * 0.35).toFixed(2));
          dlWindowBytes = 0;
          dlWindowStart = now;
          if (blended > dlPeakVal) {
            dlPeakVal = blended;
            setPeakDlMbps(dlPeakVal);
          }
          setLiveDlMbps(blended);
          dlSamples.push(blended);
          setDlSeries([...dlSamples]);
        }
      }, 250);

      const dlLoadedProbe = (async () => {
        while (!dlDone && !sig.aborted) {
          const pt0 = performance.now();
          try {
            const pr = await fetch(`${ep.ping}?loaded=dl&t=${Date.now()}`, {
              cache: "no-store",
              headers: authHdrs,
              signal: dlCtrl.signal,
            });
            if (pr.ok) {
              await pr.text();
              loadedDlPings.push(performance.now() - pt0);
            }
          } catch {
            break;
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      })();

      let dlFirstErr = null;
      await Promise.all(
        Array.from({ length: streams }).map(async (_, idx) => {
          let round = 0;
          while (!dlDone && !dlCtrl.signal.aborted && !sig.aborted) {
            try {
              const resp = await fetch(`${ep.download}?mb=${dlChunkMb}&s=${idx}&r=${round}&t=${Date.now()}`, {
                cache: "no-store",
                headers: authHdrs,
                signal: dlCtrl.signal,
              });
              if (!resp.ok || !resp.body) {
                const errJson = await resp.json().catch(() => null);
                throw new Error(errJson?.detail || `Download stream HTTP ${resp.status}`);
              }
              const reader = resp.body.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) {
                  dlBytesTotal += value.byteLength;
                  dlWindowBytes += value.byteLength;
                }
                if (dlDone || dlCtrl.signal.aborted) {
                  reader.cancel().catch(() => {});
                  break;
                }
              }
              round++;
            } catch (ex) {
              if (dlDone || dlCtrl.signal.aborted || sig.aborted) break;
              if (!dlFirstErr) dlFirstErr = ex;
              break;
            }
          }
        })
      );

      dlDone = true;
      clearTimeout(dlTimeout);
      clearInterval(dlTicker);
      sig.removeEventListener("abort", onMasterAbortDl);
      await dlLoadedProbe.catch(() => {});

      if (sig.aborted) return;
      if (dlBytesTotal === 0 && dlFirstErr) throw dlFirstErr;

      const dlSec = Math.max(0.1, (performance.now() - dlStart) / 1000);
      const dlAvg = Number(((dlBytesTotal * 8) / (dlSec * 1_000_000)).toFixed(2));
      const dlPeak = Number(Math.max(dlAvg, dlPeakVal, ...(dlSamples.length ? dlSamples : [0])).toFixed(2));
      dlSamples.push(dlAvg);
      setDlSeries([...dlSamples]);
      setLiveDlMbps(dlAvg);
      setPeakDlMbps(dlPeak);

      // 3. Time-Based Continuous Multi-Stream Upload Loop via real-time XHR progress
      setPhase("upload");
      const ulCtrl = new AbortController();
      const onMasterAbortUl = () => ulCtrl.abort();
      sig.addEventListener("abort", onMasterAbortUl, { once: true });

      const maxUlLimit = Math.max(16, Number(cfg?.limits?.max_upload_mb || 500));
      // Use 8MB chunks for remote proxy nodes and 12MB chunks for direct Exchange Core to saturate 1000 Mbps cleanly
      const ulChunkMb = Math.min(maxUlLimit, targetNode.id === 0 ? 12 : 8);
      const ulChunkBytes = Math.max(2 * 1024 * 1024, ulChunkMb * 1024 * 1024);
      const ulPayload = new Uint8Array(ulChunkBytes);
      const seed = new Uint8Array(65536);
      crypto.getRandomValues(seed);
      for (let off = 0; off < ulChunkBytes; off += 65536) {
        ulPayload.set(seed.subarray(0, Math.min(65536, ulChunkBytes - off)), off);
      }

      const loadedUlPings = [];
      let ulBytesSent = 0;
      let ulWindowBytes = 0;
      let ulWindowStart = performance.now();
      const ulStart = performance.now();
      const ulSamples = [];
      let ulPeakVal = 0;
      let ulDone = false;

      const ulTimeout = setTimeout(() => {
        ulDone = true;
        ulCtrl.abort();
      }, ulTargetMs);

      const ulTicker = setInterval(() => {
        const now = performance.now();
        const winDt = Math.max(0.05, (now - ulWindowStart) / 1000);
        const totDt = Math.max(0.15, (now - ulStart) / 1000);
        if (ulBytesSent > 0) {
          const instMbps = (ulWindowBytes * 8) / (winDt * 1_000_000);
          const cumMbps = (ulBytesSent * 8) / (totDt * 1_000_000);
          const blended = Number((totDt < 0.6 ? cumMbps : instMbps * 0.65 + cumMbps * 0.35).toFixed(2));
          ulWindowBytes = 0;
          ulWindowStart = now;
          if (blended > ulPeakVal) {
            ulPeakVal = blended;
            setPeakUlMbps(ulPeakVal);
          }
          setLiveUlMbps(blended);
          ulSamples.push(blended);
          setUlSeries([...ulSamples]);
        }
      }, 250);

      const ulLoadedProbe = (async () => {
        while (!ulDone && !sig.aborted) {
          const pt0 = performance.now();
          try {
            const pr = await fetch(`${ep.ping}?loaded=ul&t=${Date.now()}`, {
              cache: "no-store",
              headers: authHdrs,
              signal: ulCtrl.signal,
            });
            if (pr.ok) {
              await pr.text();
              loadedUlPings.push(performance.now() - pt0);
            }
          } catch {
            break;
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      })();

      const ulWorkers = Math.min(streams, targetNode.id === 0 ? 8 : 6);
      let ulFirstErr = null;
      await Promise.all(
        Array.from({ length: ulWorkers }).map(async (_, idx) => {
          let round = 0;
          while (!ulDone && !ulCtrl.signal.aborted && !sig.aborted) {
            try {
              await xhrUploadChunk(
                `${ep.upload}?s=${idx}&r=${round}&t=${Date.now()}`,
                ulPayload,
                ulCtrl.signal,
                (delta) => {
                  ulBytesSent += delta;
                  ulWindowBytes += delta;
                }
              );
              round++;
            } catch (ex) {
              if (ulDone || ulCtrl.signal.aborted || sig.aborted) break;
              if (!ulFirstErr) ulFirstErr = ex;
              break;
            }
          }
        })
      );

      ulDone = true;
      clearTimeout(ulTimeout);
      clearInterval(ulTicker);
      sig.removeEventListener("abort", onMasterAbortUl);
      await ulLoadedProbe.catch(() => {});

      if (sig.aborted) return;
      if (ulBytesSent === 0 && ulFirstErr) throw ulFirstErr;

      const ulSec = Math.max(0.1, (performance.now() - ulStart) / 1000);
      const ulAvg = Number(((ulBytesSent * 8) / (ulSec * 1_000_000)).toFixed(2));
      const ulPeak = Number(Math.max(ulAvg, ulPeakVal, ...(ulSamples.length ? ulSamples : [0])).toFixed(2));
      ulSamples.push(ulAvg);
      setUlSeries([...ulSamples]);
      setLiveUlMbps(ulAvg);
      setPeakUlMbps(ulPeak);

      const loadedDlAvg = loadedDlPings.length
        ? Number((loadedDlPings.reduce((a, b) => a + b, 0) / loadedDlPings.length).toFixed(2))
        : idleStats.avg;
      const loadedUlAvg = loadedUlPings.length
        ? Number((loadedUlPings.reduce((a, b) => a + b, 0) / loadedUlPings.length).toFixed(2))
        : idleStats.avg;
      const grade = calcBufferbloatGrade(idleStats.avg, Math.max(loadedDlAvg, loadedUlAvg));
      const transferredMb = Math.max(1, Math.round((dlBytesTotal + ulBytesSent) / (1024 * 1024)));

      const finalResult = {
        node_id: targetNode.id,
        node_name: targetNode.name,
        target_asn: targetNode.asn || null,
        target_ip: targetNode.host || "",
        test_mode: "browser_stream",
        download_mbps: dlAvg,
        upload_mbps: ulAvg,
        peak_download_mbps: dlPeak,
        peak_upload_mbps: ulPeak,
        ping_min_ms: idleStats.min,
        ping_avg_ms: idleStats.avg,
        ping_median_ms: idleStats.median,
        ping_max_ms: idleStats.max,
        ping_p95_ms: idleStats.p95,
        ping_p99_ms: idleStats.p99,
        jitter_ms: idleStats.jitter,
        loaded_dl_ping_ms: loadedDlAvg,
        loaded_ul_ping_ms: loadedUlAvg,
        bufferbloat_grade: grade,
        packet_loss_pct: lossPct,
        ttfb_ms: ttfb,
        streams,
        payload_mb: transferredMb,
        duration_sec: Math.round((performance.now() - testStartMs) / 1000),
        details: {
          dl_samples: dlSamples,
          ul_samples: ulSamples,
          ping_samples: pSamples,
          duration_sec: durationSec,
          transferred_mb: transferredMb,
        },
      };

      setSummary(finalResult);
      setElapsedSec(Math.min(durationSec, (performance.now() - testStartMs) / 1000));
      setPhase("done");
      await apiSend("/speedtest/results", "POST", finalResult).catch(() => {});
      setHistPage(1);
      loadHistory(1, histPageSize, histSearch);
      await tracePromise.catch(() => {});
    } catch (ex) {
      if (!sig.aborted) {
        setPhase("idle");
        swal({ icon: "error", title: t("Speed Test Error"), text: ex.message });
      }
    } finally {
      clearElapsedTimer();
      abortRef.current = null;
    }
  };

  const runProbe = async (e) => {
    e.preventDefault();
    setProbeBusy(true);
    setProbeRes(null);
    try {
      const payload = {
        ping_count: Number(probeCount) || 12,
        source_node_id: Number(sourceNodeId) > 0 ? Number(sourceNodeId) : null,
        run_btest: Boolean(runBtest),
      };
      if (targetType === "node") {
        if (!probeNodeId) throw new Error(t("Select a target node."));
        payload.node_id = Number(probeNodeId);
      } else if (targetType === "asn") {
        if (!probeAsn) throw new Error(t("Select an ASN."));
        payload.target_asn = Number(probeAsn);
      } else {
        if (!probeIp.trim()) throw new Error(t("Enter a target IPv4/IPv6 address."));
        payload.target_ip = probeIp.trim();
      }
      const data = await apiSend("/speedtest/probe", "POST", payload);
      setProbeRes(data);
      setHistPage(1);
      loadHistory(1, histPageSize, histSearch);
    } catch (ex) {
      swal({ icon: "error", title: t("Probe Failed"), text: ex.message });
    } finally {
      setProbeBusy(false);
    }
  };

  const copyJson = (obj) => {
    navigator.clipboard?.writeText(JSON.stringify(obj, null, 2));
    setCopied(true);
    toast({ icon: "success", title: t("Telemetry JSON Copied") });
    setTimeout(() => setCopied(false), 1800);
  };

  if (loading) {
    return <div className="py-12 text-center text-xs text-slate-500">{t("Initializing Speed Test engine...")}</div>;
  }

  if (cfg && !cfg.enabled) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-xs text-amber-800">
        {t("Speed Test module is currently disabled by the exchange administrator.")}
      </div>
    );
  }

  const running =
    phase === "tracing" || phase === "ping" || phase === "download" || phase === "upload" || phase === "probe";
  const gaugeMaxScale = Math.max(
    1000,
    Math.ceil(Math.max(liveDlMbps, liveUlMbps, peakDlMbps, peakUlMbps, 1) / 250) * 250
  );
  const selectedProbeNodeObj = allProbeNodes.find((n) => String(n.id) === String(probeNodeId));
  const canBtest =
    Number(sourceNodeId) > 0 &&
    targetType === "node" &&
    selectedProbeNodeObj?.node_type === "mikrotik" &&
    Number(sourceNodeId) !== Number(probeNodeId);

  const phaseLabel =
    phase === "tracing"
      ? t("Tracing Route")
      : phase === "ping"
      ? t("Latency & Jitter")
      : phase === "download"
      ? t("Download")
      : phase === "upload"
      ? t("Upload")
      : phase === "probe"
      ? t("Router Probe")
      : phase === "done"
      ? t("Completed")
      : t("Idle");

  const phasePillClass =
    phase === "download"
      ? "border-sky-200 bg-sky-50 text-sky-700"
      : phase === "upload"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : phase === "ping" || phase === "tracing" || phase === "probe"
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : phase === "done"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : "border-slate-200 bg-slate-50 text-slate-600";

  const progressPct =
    phase === "done"
      ? 100
      : running
      ? Math.min(98, Math.max(4, (elapsedSec / Math.max(1, durationSec)) * 100))
      : 0;

  return (
    <div className="space-y-5 text-xs">
      {/* Mode Switcher Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("stream")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition-colors ${
              mode === "stream"
                ? "bg-sky-600 text-white shadow-sm"
                : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Gauge className="h-4 w-4" /> {t("Speed Test")}
          </button>
          <button
            type="button"
            onClick={() => setMode("probe")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition-colors ${
              mode === "probe"
                ? "bg-sky-600 text-white shadow-sm"
                : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Router className="h-4 w-4" /> {t("ASN / Target IP & Router Probe")}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-mono" data-no-translate="1">
            <Globe className="h-3.5 w-3.5 text-sky-600" /> {t("Client IP")}:{" "}
            <strong className="text-slate-900">{cfg?.client_ip || "—"}</strong>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
            <Radio className="h-3 w-3" /> {allNodes.length} {t("Nodes Available")}
          </span>
        </div>
      </div>

      {/* MODE 1: SPEED TEST (1000/1000 Mbps Continuous Multi-Stream + Expanded Live Route View) */}
      {mode === "stream" && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block font-semibold text-slate-700 mb-1">
                {t("Speed Test Server / ASN Node")}
              </label>
              <select
                value={selectedNodeId}
                disabled={running}
                onChange={(e) => setSelectedNodeId(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 font-medium"
                data-no-translate="1"
              >
                {allNodes.map((n) => {
                  const spdText = n.uplink_auto && n.uplink_iface
                    ? `${fmtPortSpeed(n.port_speed_mbps)} · ${n.uplink_iface} auto`
                    : fmtPortSpeed(n.port_speed_mbps);
                  const probeTag = isProbeOnlyNode(n) ? " (Router Probe)" : "";
                  return (
                    <option key={n.id} value={n.id}>
                      {n.asn ? `[AS${n.asn}] ` : ""}
                      {n.name} — {n.location || n.host} ({spdText} · {n.status}){probeTag}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">{t("Duration")}</label>
              <select
                value={durationSec}
                disabled={running}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
              >
                {durationOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}s
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">{t("Streams")}</label>
              <select
                value={streams}
                disabled={running}
                onChange={(e) => setStreams(Number(e.target.value))}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
              >
                {[4, 6, 8, 12].map((s) => (
                  <option key={s} value={s}>
                    {s}x TCP
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 flex gap-2">
              {!running ? (
                <button
                  type="button"
                  onClick={() => runSpeedTest()}
                  className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-md bg-sky-600 px-3.5 font-bold text-white hover:bg-sky-700 shadow-sm"
                >
                  <Play className="h-4 w-4" /> {t("Start Speed Test")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopStreamTest}
                  className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-md bg-rose-600 px-3.5 font-bold text-white hover:bg-rose-700"
                >
                  <Square className="h-3.5 w-3.5" /> {t("Stop")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                title={t("Expanded Live View")}
                className="h-9 inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Maximize2 className="h-3.5 w-3.5 text-sky-600" />
                <span className="hidden xl:inline">{t("Live View")}</span>
              </button>
            </div>
          </div>

          {/* Inline Live Telemetry Stage */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-3">
              <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-bold text-slate-900 truncate" data-no-translate="1">
                    {activeNode?.name || "Exchange Core"}
                  </span>
                  <UplinkBadge node={activeNode} compact />
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${phasePillClass}`}
                >
                  {running && <span className="h-1.5 w-1.5 rounded-full bg-current animate-ping" />}
                  {phaseLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 items-center">
                <RadialGauge
                  mbps={liveDlMbps}
                  peakMbps={peakDlMbps}
                  title={t("Download")}
                  accent="sky"
                  active={phase === "download"}
                  maxScale={gaugeMaxScale}
                />
                <RadialGauge
                  mbps={liveUlMbps}
                  peakMbps={peakUlMbps}
                  title={t("Upload")}
                  accent="emerald"
                  active={phase === "upload"}
                  maxScale={gaugeMaxScale}
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                <span className="font-mono text-slate-500" data-no-translate="1">
                  {fmtTimer(elapsedSec)} / {fmtTimer(durationSec)} · {streams}x TCP
                </span>
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline"
                >
                  <Maximize2 className="h-3 w-3" /> {t("Expanded Live View")}
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ThroughputWaveform dlPoints={dlSeries} ulPoints={ulSeries} t={t} />
                <PingHistogram samples={pingSamples} t={t} />
              </div>

              {/* Micro-Detail Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  { label: t("Ping Avg"), val: summary ? `${summary.ping_avg_ms} ms` : "—" },
                  {
                    label: t("Ping Min / Max"),
                    val: summary ? `${summary.ping_min_ms} / ${summary.ping_max_ms}` : "—",
                  },
                  {
                    label: t("P95 / P99"),
                    val: summary ? `${summary.ping_p95_ms} / ${summary.ping_p99_ms} ms` : "—",
                  },
                  { label: t("Jitter (RFC 3550)"), val: summary ? `${summary.jitter_ms} ms` : "—" },
                  {
                    label: t("Loaded DL / UL"),
                    val: summary ? `${summary.loaded_dl_ping_ms} / ${summary.loaded_ul_ping_ms}` : "—",
                    badge: summary?.bufferbloat_grade,
                  },
                  {
                    label: t("Packet Loss / TTFB"),
                    val: summary ? `${summary.packet_loss_pct}% · ${summary.ttfb_ms}ms` : "—",
                  },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-slate-500 truncate">{m.label}</span>
                      {m.badge && (
                        <span
                          className={`rounded border px-1 py-0 font-mono font-bold text-[9px] ${gradeTone(m.badge)}`}
                        >
                          {m.badge}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-xs font-bold text-slate-900 mt-1 truncate" data-no-translate="1">
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              {summary && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500">
                    {summary.test_mode === "router_probe"
                      ? t("RouterOS ICMP/TCP micro-probe completed cleanly.")
                      : `${t("Measured across")} ${summary.streams} ${t("parallel streams")} (${summary.payload_mb} MB · ${
                          summary.duration_sec || durationSec
                        }s)`}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyJson(summary)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {t("Copy Telemetry JSON")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: ASN / TARGET IP & MIKROTIK ROUTER PROBE */}
      {mode === "probe" && (
        <div className="space-y-4">
          <form onSubmit={runProbe} className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">{t("Source Vantage Point")}</label>
                <select
                  value={sourceNodeId}
                  onChange={(e) => setSourceNodeId(Number(e.target.value))}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                  data-no-translate="1"
                >
                  <option value={0}>Exchange Core (Local)</option>
                  {mikrotikNodes.map((m) => (
                    <option key={m.id} value={m.id}>
                      Router: {m.name} ({m.host})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{t("Target Mode")}</label>
                <select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                >
                  <option value="node">{t("Registered Node")}</option>
                  <option value="asn">{t("Connected ASN")}</option>
                  <option value="ip">{t("Custom IPv4 / IPv6")}</option>
                </select>
              </div>

              <div className="md:col-span-4">
                {targetType === "node" && (
                  <>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {t("Target Node / MikroTik / ASN Server")}
                    </label>
                    <select
                      value={probeNodeId}
                      onChange={(e) => setProbeNodeId(e.target.value)}
                      className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                      data-no-translate="1"
                    >
                      <option value="">-- {t("Select Registered Node")} --</option>
                      {allProbeNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          [{n.node_type.toUpperCase()}] {n.asn ? `AS${n.asn} · ` : ""}
                          {n.name} ({n.host})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {targetType === "asn" && (
                  <>
                    <label className="block font-semibold text-slate-700 mb-1">{t("Select Connected ASN")}</label>
                    <select
                      value={probeAsn}
                      onChange={(e) => setProbeAsn(e.target.value)}
                      className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                      data-no-translate="1"
                    >
                      <option value="">-- {t("Select ASN")} --</option>
                      {(cfg?.asns || []).map((m) => (
                        <option key={m.asn} value={m.asn}>
                          AS{m.asn} — {m.name} ({m.ipv4 || m.ipv6 || "no IP"})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {targetType === "ip" && (
                  <>
                    <label className="block font-semibold text-slate-700 mb-1">{t("Target IPv4 / IPv6 or Host")}</label>
                    <input
                      value={probeIp}
                      onChange={(e) => setProbeIp(e.target.value)}
                      placeholder="e.g. 192.0.2.10 or 2001:db8::1"
                      className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                    />
                  </>
                )}
              </div>

              <div className="md:col-span-1">
                <label className="block font-semibold text-slate-700 mb-1">{t("Pings")}</label>
                <input
                  type="number"
                  min={3}
                  max={cfg?.limits?.ping_count || 20}
                  value={probeCount}
                  onChange={(e) => setProbeCount(Number(e.target.value))}
                  className="w-full h-9 rounded-md border border-slate-200 px-2 font-mono text-center"
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={probeBusy}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-md bg-sky-600 px-4 font-bold text-white hover:bg-sky-700 disabled:opacity-60"
                >
                  {probeBusy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                  {probeBusy ? t("Probing...") : t("Run Probe")}
                </button>
              </div>
            </div>

            {canBtest && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={runBtest}
                  onChange={(e) => setRunBtest(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
                {t("Include RouterOS-to-RouterOS TCP Bandwidth Test (4s bidirectional throughput)")}
              </label>
            )}
          </form>

          {probeRes && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-slate-900" data-no-translate="1">
                    {probeRes.source_label} → {probeRes.target_label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5" data-no-translate="1">
                    Target IP: {probeRes.target_ip} · Method: {probeRes.primary?.method} · {probeRes.measured_at} UTC
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyJson(probeRes)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="h-3.5 w-3.5" /> {t("Copy Probe JSON")}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {[
                  { label: t("Min RTT"), val: `${probeRes.primary?.min_ms ?? 0} ms` },
                  { label: t("Avg RTT"), val: `${probeRes.primary?.avg_ms ?? 0} ms` },
                  { label: t("Median RTT"), val: `${probeRes.primary?.median_ms ?? 0} ms` },
                  { label: t("P95 / P99"), val: `${probeRes.primary?.p95_ms ?? 0} / ${probeRes.primary?.p99_ms ?? 0} ms` },
                  { label: t("Jitter (RFC 3550)"), val: `${probeRes.primary?.jitter_ms ?? 0} ms` },
                  { label: t("Packet Loss"), val: `${probeRes.primary?.packet_loss_pct ?? 0}%` },
                  {
                    label: t("TCP Handshake"),
                    val: probeRes.tcp_handshake?.reachable
                      ? `${probeRes.tcp_handshake.handshake_ms} ms (:${probeRes.tcp_handshake.port})`
                      : t("Closed/Filtered"),
                  },
                ].map((c) => (
                  <div key={c.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[10px] font-semibold text-slate-500">{c.label}</div>
                    <div className="font-mono text-xs font-bold text-slate-900 mt-1" data-no-translate="1">
                      {c.val}
                    </div>
                  </div>
                ))}
              </div>

              {probeRes.btest && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-emerald-900">{t("RouterOS Bidirectional TCP Bandwidth Test")}</div>
                    <div className="text-[11px] text-emerald-700">
                      {probeRes.btest.supported
                        ? t("Live router-to-router throughput measured via MikroTik /tool bandwidth-test")
                        : probeRes.btest.error || t("Bandwidth test server disabled or unreachable on target router")}
                    </div>
                  </div>
                  {probeRes.btest.supported && (
                    <div className="flex items-center gap-4 font-mono">
                      <div>
                        <span className="text-[10px] uppercase text-emerald-700 block">{t("RX / Download")}</span>
                        <strong className="text-sm text-emerald-950">{probeRes.btest.download_mbps} Mbps</strong>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase text-emerald-700 block">{t("TX / Upload")}</span>
                        <strong className="text-sm text-emerald-950">{probeRes.btest.upload_mbps} Mbps</strong>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <PingHistogram
                samples={probeRes.primary?.samples || []}
                title={`${t("Per-Packet RTT")} (${probeRes.primary?.received || 0}/${probeRes.primary?.sent || 0} ${t(
                  "received"
                )})`}
                t={t}
              />

              {probeRes.router_probe?.raw_excerpt && (
                <pre
                  className="rounded-lg bg-slate-900 text-slate-100 p-3 font-mono text-[11px] overflow-x-auto"
                  data-no-translate="1"
                >
                  {probeRes.router_probe.raw_excerpt}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Active Speed Test Nodes Directory (with Live Search & PaginationBar) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <Server className="h-4 w-4 text-sky-600" /> {t("Active Speed Test Nodes")} ({allNodes.length})
          </div>
          <span className="text-[11px] text-slate-500">
            {t("ASN operators can deploy their own Speed Test node from Profile → Host ASN Speed Test Node.")}
          </span>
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
            searchPlaceholder="Search nodes, ASN, city..."
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-no-translate="1">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="px-4 py-2 font-semibold">{t("Node")}</th>
                <th className="px-4 py-2 font-semibold">{t("Type")}</th>
                <th className="px-4 py-2 font-semibold">{t("ASN")}</th>
                <th className="px-4 py-2 font-semibold">{t("Location")}</th>
                <th className="px-4 py-2 font-semibold">{t("Uplink")}</th>
                <th className="px-4 py-2 font-semibold">{t("Last RTT")}</th>
                <th className="px-4 py-2 font-semibold">{t("Status")}</th>
                <th className="px-4 py-2 font-semibold text-right">{t("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedNodes.map((n) => (
                <tr key={n.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-semibold text-slate-900">{n.name}</td>
                  <td className="px-4 py-2 font-mono text-[11px] uppercase text-slate-600">
                    {n.node_type}
                  </td>
                  <td className="px-4 py-2 font-mono text-sky-700">{n.asn ? `AS${n.asn}` : "Exchange"}</td>
                  <td className="px-4 py-2 text-slate-600">{n.location || "—"}</td>
                  <td className="px-4 py-2">
                    <UplinkBadge node={n} />
                  </td>
                  <td className="px-4 py-2 font-mono">{n.last_rtt_ms != null ? `${n.last_rtt_ms} ms` : "—"}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        n.status === "online"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          n.status === "online" ? "bg-emerald-500" : "bg-slate-400"
                        }`}
                      />
                      {n.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => {
                        setMode("stream");
                        runSpeedTest(n);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" /> {t("Test")}
                    </button>
                  </td>
                </tr>
              ))}
              {pagedNodes.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                    {t("No matching Speed Test nodes found.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Strict Per-User Paginated Personal History */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <Timer className="h-4 w-4 text-sky-600" /> {t("Recent Speed Test & Probe Measurements")}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-700">
            <Lock className="h-3 w-3" />
            {histScope === "guest_ip" ? t("Personal Session History") : t("Personal History")}
          </span>
        </div>

        <div className="px-4 border-b border-slate-100">
          <PaginationBar
            compact
            total={histTotal}
            page={histPage}
            pageSize={histPageSize}
            onPageChange={setHistPage}
            onPageSizeChange={setHistPageSize}
            search={histSearch}
            onSearchChange={setHistSearch}
            searchPlaceholder="Search personal history..."
            rightSlot={
              histLoading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-600" />
              ) : null
            }
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono" data-no-translate="1">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="px-4 py-2 font-semibold">{t("Node / Target")}</th>
                <th className="px-4 py-2 font-semibold">{t("Mode")}</th>
                <th className="px-4 py-2 font-semibold">{t("Down / Up")}</th>
                <th className="px-4 py-2 font-semibold">{t("Avg / P95")}</th>
                <th className="px-4 py-2 font-semibold">{t("Jitter")}</th>
                <th className="px-4 py-2 font-semibold">{t("Loss")}</th>
                <th className="px-4 py-2 font-semibold">{t("Grade")}</th>
                <th className="px-4 py-2 font-semibold">{t("UTC")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {histRows.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 text-slate-900 font-sans font-semibold">{h.node_name || h.target_ip}</td>
                  <td className="px-4 py-2 text-[11px] text-slate-500">{h.test_mode}</td>
                  <td className="px-4 py-2">
                    {h.download_mbps > 0 || h.upload_mbps > 0
                      ? `${h.download_mbps} / ${h.upload_mbps} Mbps`
                      : "—"}
                  </td>
                  <td className="px-4 py-2">
                    {h.ping_avg_ms} / {h.ping_p95_ms} ms
                  </td>
                  <td className="px-4 py-2">{h.jitter_ms} ms</td>
                  <td className="px-4 py-2">{h.packet_loss_pct}%</td>
                  <td className="px-4 py-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${gradeTone(
                        h.bufferbloat_grade || "A"
                      )}`}
                    >
                      {h.bufferbloat_grade || "A"}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-[11px] text-slate-500">{h.created_at}</td>
                </tr>
              ))}
              {histRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center font-sans text-slate-400">
                    {histLoading
                      ? t("Loading personal history...")
                      : t("No personal Speed Test measurements recorded yet.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* EXPANDED LIVE SPEED TEST MODAL + INTERACTIVE SVG GEOGRAPHIC ROUTE MAP */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget && !running) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col">
            {/* Modal Top Header */}
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-sky-600/10 border border-sky-500/25 flex items-center justify-center shrink-0">
                    <Gauge className="h-5 w-5 text-sky-600" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate" data-no-translate="1">
                        {activeNode?.name || t("Speed Test")}
                      </h2>
                      {activeNode?.asn && (
                        <span
                          className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700"
                          data-no-translate="1"
                        >
                          AS{activeNode.asn}
                        </span>
                      )}
                      <UplinkBadge node={activeNode} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 mt-0.5" data-no-translate="1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-sky-600" /> {activeNode?.location || activeNode?.host || "—"}
                      </span>
                      <span>·</span>
                      <span className="font-mono">
                        {t("Client IP")}: <strong className="text-slate-700">{cfg?.client_ip || "—"}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Live Phase Pill */}
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase ${phasePillClass}`}
                  >
                    {running && <span className="h-2 w-2 rounded-full bg-current animate-pulse" />}
                    {phaseLabel}
                  </span>

                  {/* Elapsed Timer */}
                  <span
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-bold text-slate-900 tabular-nums"
                    data-no-translate="1"
                  >
                    {fmtTimer(elapsedSec)} / {fmtTimer(durationSec)}
                  </span>

                  {/* Start / Stop Controls */}
                  {!running ? (
                    <button
                      type="button"
                      onClick={() => runSpeedTest()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-700 shadow-sm"
                    >
                      <Play className="h-3.5 w-3.5" /> {phase === "done" ? t("Re-Run") : t("Start")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopStreamTest}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                    >
                      <Square className="h-3 w-3" /> {t("Stop")}
                    </button>
                  )}

                  {summary && (
                    <button
                      type="button"
                      onClick={() => copyJson(summary)}
                      title={t("Copy Telemetry JSON")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    aria-label={t("Close")}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Sleek Progress Bar */}
              <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 rounded-full ${
                    phase === "upload"
                      ? "bg-emerald-500"
                      : phase === "done"
                      ? "bg-emerald-500"
                      : "bg-sky-600"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 space-y-5">
              {/* Dual Radial Gauges + Live Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* Dual Radial Gauges Card */}
                <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between">
                  <div className="grid grid-cols-2 gap-2 items-center my-auto">
                    <RadialGauge
                      mbps={liveDlMbps}
                      peakMbps={peakDlMbps}
                      title={t("Download")}
                      accent="sky"
                      active={phase === "download"}
                      maxScale={gaugeMaxScale}
                      size="lg"
                    />
                    <RadialGauge
                      mbps={liveUlMbps}
                      peakMbps={peakUlMbps}
                      title={t("Upload")}
                      accent="emerald"
                      active={phase === "upload"}
                      maxScale={gaugeMaxScale}
                      size="lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200/70">
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center">
                      <div className="text-[10px] font-semibold uppercase text-slate-500 inline-flex items-center gap-1">
                        <ArrowDown className="h-3 w-3 text-sky-600" /> {t("Download Avg")}
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 mt-0.5" data-no-translate="1">
                        {summary ? `${summary.download_mbps} Mbps` : liveDlMbps > 0 ? `${liveDlMbps} Mbps` : "—"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center">
                      <div className="text-[10px] font-semibold uppercase text-slate-500 inline-flex items-center gap-1">
                        <ArrowUp className="h-3 w-3 text-emerald-600" /> {t("Upload Avg")}
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 mt-0.5" data-no-translate="1">
                        {summary ? `${summary.upload_mbps} Mbps` : liveUlMbps > 0 ? `${liveUlMbps} Mbps` : "—"}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Waveform + Ping Histogram + Micro Metrics */}
                <div className="lg:col-span-7 flex flex-col justify-between gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <ThroughputWaveform dlPoints={dlSeries} ulPoints={ulSeries} t={t} />
                    <PingHistogram samples={pingSamples} t={t} />
                  </div>

                  {/* 6 Micro-Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      {
                        label: t("Ping Avg"),
                        val: summary
                          ? `${summary.ping_avg_ms} ms`
                          : pingSamples.length
                          ? `${computeStats(pingSamples).avg} ms`
                          : "—",
                      },
                      {
                        label: t("Ping Min / Max"),
                        val: summary
                          ? `${summary.ping_min_ms} / ${summary.ping_max_ms} ms`
                          : pingSamples.length
                          ? `${computeStats(pingSamples).min} / ${computeStats(pingSamples).max} ms`
                          : "—",
                      },
                      {
                        label: t("P95 / P99"),
                        val: summary
                          ? `${summary.ping_p95_ms} / ${summary.ping_p99_ms} ms`
                          : pingSamples.length
                          ? `${computeStats(pingSamples).p95} / ${computeStats(pingSamples).p99} ms`
                          : "—",
                      },
                      {
                        label: t("Jitter (RFC 3550)"),
                        val: summary
                          ? `${summary.jitter_ms} ms`
                          : pingSamples.length
                          ? `${computeStats(pingSamples).jitter} ms`
                          : "—",
                      },
                      {
                        label: t("Loaded DL / UL"),
                        val: summary
                          ? `${summary.loaded_dl_ping_ms} / ${summary.loaded_ul_ping_ms} ms`
                          : "—",
                        grade: summary?.bufferbloat_grade,
                      },
                      {
                        label: t("Packet Loss & TTFB"),
                        val: summary ? `${summary.packet_loss_pct}% · ${summary.ttfb_ms} ms` : "—",
                      },
                    ].map((m) => (
                      <div key={m.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold text-slate-500">{m.label}</span>
                          {m.grade && (
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${gradeTone(
                                m.grade
                              )}`}
                            >
                              {t("Grade")} {m.grade}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-slate-900 mt-1" data-no-translate="1">
                          {m.val}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Router Probe details banner when a MikroTik/Probe node was tested in Speed Test */}
              {modalProbeData && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-sky-900 flex items-center gap-1.5">
                      <Router className="h-4 w-4 text-sky-600" />
                      {t("RouterOS / ICMP Micro-Probe Telemetry")}
                    </div>
                    <span className="font-mono text-[11px] text-sky-700" data-no-translate="1">
                      {modalProbeData.source_label} → {modalProbeData.target_label} · TCP:{" "}
                      {modalProbeData.tcp_handshake?.reachable
                        ? `${modalProbeData.tcp_handshake.handshake_ms} ms (:${modalProbeData.tcp_handshake.port})`
                        : t("Filtered")}
                    </span>
                  </div>
                  {modalProbeData.router_probe?.raw_excerpt && (
                    <pre
                      className="rounded-lg bg-slate-900 text-slate-100 p-2.5 font-mono text-[11px] overflow-x-auto"
                      data-no-translate="1"
                    >
                      {modalProbeData.router_probe.raw_excerpt}
                    </pre>
                  )}
                </div>
              )}

              {/* Interactive SVG Geographic Route Map + Live Hop-by-Hop Route Table */}
              <GeographicRouteMap
                routeTrace={routeTrace}
                loading={traceLoading}
                activeNode={activeNode}
                onRetrace={() => triggerRouteTrace(activeNode)}
                t={t}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
