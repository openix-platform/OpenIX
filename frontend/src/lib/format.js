export function formatBitsPerSec(bps, decimals = 2) {
  const v = Number(bps || 0);
  if (!Number.isFinite(v) || v <= 0) return "0 bps";
  if (v >= 1e12) return `${(v / 1e12).toFixed(decimals)} Tbps`;
  if (v >= 1e9) return `${(v / 1e9).toFixed(decimals)} Gbps`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(decimals)} Mbps`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)} Kbps`;
  return `${Math.round(v)} bps`;
}

export function splitBitsPerSec(bps, decimals = 2) {
  const v = Number(bps || 0);
  if (!Number.isFinite(v) || v <= 0) return { value: "0", unit: "bps" };
  if (v >= 1e12) return { value: (v / 1e12).toFixed(decimals), unit: "Tbps" };
  if (v >= 1e9) return { value: (v / 1e9).toFixed(decimals), unit: "Gbps" };
  if (v >= 1e6) return { value: (v / 1e6).toFixed(decimals), unit: "Mbps" };
  if (v >= 1e3) return { value: (v / 1e3).toFixed(1), unit: "Kbps" };
  return { value: String(Math.round(v)), unit: "bps" };
}

export function chooseTrafficScale(maxBps) {
  const v = Number(maxBps || 0);
  if (v >= 1e12) return { unit: "Tbps", shortUnit: "T", divisor: 1e12 };
  if (v >= 1e9) return { unit: "Gbps", shortUnit: "G", divisor: 1e9 };
  if (v >= 1e6) return { unit: "Mbps", shortUnit: "M", divisor: 1e6 };
  if (v >= 1e3) return { unit: "Kbps", shortUnit: "K", divisor: 1e3 };
  return { unit: "bps", shortUnit: "b", divisor: 1 };
}

export function formatPortSpeed(mbps) {
  const v = Number(mbps || 0);
  if (!Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000000) return `${Number((v / 1000000).toFixed(1))}T`;
  if (v >= 1000) return `${Number((v / 1000).toFixed(1))}G`;
  return `${Math.round(v)}M`;
}
