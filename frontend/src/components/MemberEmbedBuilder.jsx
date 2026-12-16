import React, { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowRight, Check, Code2, Copy, ExternalLink, Lock, Moon, Palette, ShieldAlert, Sun } from "lucide-react";
import { apiGet, getAuthToken } from "../lib/api";
import { useI18n } from "../lib/i18n";

const PRESETS = [
  { id: "emerald", label: "VER-IX Emerald", inHex: "#059669", outHex: "#0284c7" },
  { id: "ocean", label: "Ocean Blue", inHex: "#2563eb", outHex: "#06b6d4" },
  { id: "amber", label: "Amber Signal", inHex: "#d97706", outHex: "#10b981" },
  { id: "rose", label: "Crimson / Teal", inHex: "#e11d48", outHex: "#0d9488" },
  { id: "violet", label: "Royal Violet", inHex: "#7c3aed", outHex: "#22c55e" },
];

function copyTextSafe(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch { /* ignore */ }
  document.body.removeChild(ta);
  return Promise.resolve();
}

export default function MemberEmbedBuilder({ asn, memberName = "", me: meProp = null }) {
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const outletCtx = useOutletContext() || {};
  const providedMe = meProp || outletCtx?.me || null;

  const [fetchedMe, setFetchedMe] = useState(null);
  const [meChecked, setMeChecked] = useState(() => Boolean(providedMe || !getAuthToken()));
  const [exchangeMembers, setExchangeMembers] = useState([]);

  const [selectedAsn, setSelectedAsn] = useState("");
  const [theme, setTheme] = useState("light");
  const [inColor, setInColor] = useState("#059669");
  const [outColor, setOutColor] = useState("#0284c7");
  const [useCustomBg, setUseCustomBg] = useState(false);
  const [customBg, setCustomBg] = useState("#0b1220");
  const [range, setRange] = useState("24h");
  const [height, setHeight] = useState(300);
  const [showControls, setShowControls] = useState(true);
  const [showTitle, setShowTitle] = useState(true);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let active = true;
    if (providedMe) {
      setMeChecked(true);
      return undefined;
    }
    if (!getAuthToken()) {
      setFetchedMe(null);
      setMeChecked(true);
      return undefined;
    }
    apiGet("/auth/me")
      .then((d) => {
        if (!active) return;
        setFetchedMe(d?.user || d || null);
      })
      .catch(() => {
        if (!active) return;
        setFetchedMe(null);
      })
      .finally(() => {
        if (active) setMeChecked(true);
      });
    return () => { active = false; };
  }, [providedMe]);

  const effectiveMe = providedMe || fetchedMe;
  const isAdmin = effectiveMe?.role === "admin" || effectiveMe?.role === "staff";

  const ownedAsns = useMemo(() => {
    const raw = Array.isArray(effectiveMe?.asns) ? effectiveMe.asns : [];
    const seen = new Set();
    const list = [];
    for (const a of raw) {
      const cleaned = String(a || "").replace(/^as/i, "").trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        list.push(cleaned);
      }
    }
    return list;
  }, [effectiveMe]);

  // Load member names for dropdown labels (admin sees all members; non-admin only matches their own verified ASNs)
  useEffect(() => {
    let active = true;
    if (!effectiveMe) return undefined;
    apiGet("/members?per_page=500")
      .then((d) => {
        if (active) setExchangeMembers(d?.items || []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [effectiveMe]);

  const propCleanAsn = String(asn || "").replace(/^as/i, "").trim();

  const selectableOptions = useMemo(() => {
    const memberByAsn = new Map();
    for (const m of exchangeMembers) {
      const k = String(m.asn || "").replace(/^as/i, "").trim();
      if (k) memberByAsn.set(k, m.shortname || m.name || "");
    }

    if (isAdmin) {
      const opts = [];
      const seen = new Set();
      if (propCleanAsn) {
        seen.add(propCleanAsn);
        opts.push({
          asn: propCleanAsn,
          label: memberName || memberByAsn.get(propCleanAsn) || "",
        });
      }
      for (const m of exchangeMembers) {
        const k = String(m.asn || "").replace(/^as/i, "").trim();
        if (k && !seen.has(k)) {
          seen.add(k);
          opts.push({ asn: k, label: m.shortname || m.name || "" });
        }
      }
      return opts;
    }

    // Strict ownership isolation: non-admin/staff users may ONLY select ASNs in me.asns
    return ownedAsns.map((k) => ({
      asn: k,
      label: (k === propCleanAsn && memberName) ? memberName : (memberByAsn.get(k) || ""),
    }));
  }, [isAdmin, ownedAsns, exchangeMembers, propCleanAsn, memberName]);

  // Keep selectedAsn strictly synchronized with allowed options
  useEffect(() => {
    const allowed = selectableOptions.map((o) => o.asn);
    if (allowed.length === 0) {
      if (selectedAsn !== "") setSelectedAsn("");
      return;
    }
    if (propCleanAsn && allowed.includes(propCleanAsn)) {
      setSelectedAsn(propCleanAsn);
      return;
    }
    const activeClean = String(effectiveMe?.active_asn || "").replace(/^as/i, "").trim();
    if (selectedAsn && allowed.includes(selectedAsn)) return;
    if (activeClean && allowed.includes(activeClean)) {
      setSelectedAsn(activeClean);
    } else {
      setSelectedAsn(allowed[0]);
    }
  }, [propCleanAsn, selectableOptions, effectiveMe?.active_asn]);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://exchange.example.net";
  const cleanAsn = selectableOptions.some((o) => o.asn === selectedAsn)
    ? selectedAsn
    : (selectableOptions[0]?.asn || "");
  const activeOption = selectableOptions.find((o) => o.asn === cleanAsn);
  const displayMemberName = activeOption?.label || (cleanAsn === propCleanAsn ? memberName : "");

  const embedPath = useMemo(() => {
    if (!cleanAsn) return "";
    const p = new URLSearchParams();
    p.set("theme", theme);
    p.set("in", inColor.replace("#", ""));
    p.set("out", outColor.replace("#", ""));
    p.set("range", range);
    if (useCustomBg && customBg) p.set("bg", customBg.replace("#", ""));
    if (!showControls) p.set("controls", "0");
    if (!showTitle) p.set("title", "0");
    return `/embed/member/${cleanAsn}?${p.toString()}`;
  }, [cleanAsn, theme, inColor, outColor, range, useCustomBg, customBg, showControls, showTitle]);

  const fullUrl = `${origin}${embedPath}`;
  const iframeCode = `<iframe src="${fullUrl}" width="100%" height="${height}" frameborder="0" style="border:0;border-radius:10px;overflow:hidden;" loading="lazy" title="AS${cleanAsn} Live Traffic Graph"></iframe>`;

  if (!meChecked) return null;

  // Non-admin/staff with zero verified ASNs: show ownership isolation notice linking to /profile
  if (!isAdmin && ownedAsns.length === 0) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg border border-amber-200 bg-white text-amber-600 flex items-center justify-center shrink-0">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                {isTr ? "Canlı Grafik Embed İzolasyonu (ASN Doğrulaması Gerekli)" : "Live Traffic Embed Builder — Verified ASN Required"}
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                {isTr
                  ? "Kendi yönlendiriciniz için canlı trafik embed bağlantıları oluşturmak üzere ASN'nizi PeeringDB veya WHOIS OTP ile doğrulayın."
                  : "Verify your ASN via PeeringDB or WHOIS OTP to generate live traffic embed links for your own router."}
              </p>
            </div>
          </div>
          <Link
            to="/profile"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 shrink-0"
          >
            <span>{isTr ? "Profilde ASN Doğrula" : "Verify ASN in Profile"}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  if (!cleanAsn) return null;

  const doCopy = (key, text) => {
    copyTextSafe(text);
    setCopied(key);
    setTimeout(() => setCopied(""), 1800);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <Code2 className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isTr
                ? `Canlı Grafik Widget — Web Sitenize Ekleyin (AS${cleanAsn})`
                : `Live Traffic Graph Widget — Embed on Your Website (AS${cleanAsn})`}
            </h3>
            <p className="text-[11px] text-slate-500">
              {isTr
                ? `${displayMemberName ? `${displayMemberName} için ` : ""}tema, çizgi renkleri ve arka planı özelleştirin; grafiğiniz canlı olarak sitenizde görünsün.`
                : `Customize Light/Dark mode and chart colors${displayMemberName ? ` for ${displayMemberName}` : ""} to embed your live traffic graph on any website.`}
            </p>
          </div>
        </div>

        <a
          href={embedPath}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {isTr ? "Yeni Sekmede Aç" : "Open in New Tab"}
        </a>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Customization Controls */}
        <div className="lg:col-span-5 space-y-4">
          {/* Owned / Authorized ASN Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block font-semibold text-slate-700">
                {isTr ? "Hedef ASN" : "Target ASN"}
              </label>
              {!isAdmin && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <Lock className="h-2.5 w-2.5" />
                  {isTr ? "Yalnızca Doğrulanmış ASN" : "Verified Owned ASNs Only"}
                </span>
              )}
            </div>
            <select
              value={cleanAsn}
              onChange={(e) => setSelectedAsn(e.target.value)}
              data-no-translate="1"
              className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
            >
              {selectableOptions.map((opt) => (
                <option key={opt.asn} value={opt.asn}>
                  AS{opt.asn}{opt.label ? ` · ${opt.label}` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Theme Mode */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700">
              {isTr ? "Tema Modu" : "Theme Mode"}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setTheme("light"); if (useCustomBg) setCustomBg("#ffffff"); }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-semibold transition-colors ${
                  theme === "light"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Sun className="h-3.5 w-3.5" /> Light Mode
              </button>
              <button
                type="button"
                onClick={() => { setTheme("dark"); if (useCustomBg) setCustomBg("#0b1220"); }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-semibold transition-colors ${
                  theme === "dark"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Moon className="h-3.5 w-3.5" /> Dark Mode
              </button>
            </div>
          </div>

          {/* Quick Color Presets */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Palette className="h-3.5 w-3.5 text-emerald-700" />
              {isTr ? "Hazır Renk Paletleri" : "Quick Color Presets"}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => { setInColor(pr.inHex); setOutColor(pr.outHex); }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700"
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: pr.inHex }} />
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: pr.outHex }} />
                  <span>{pr.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Individual Color Pickers */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-700">
                {isTr ? "Gelen (Inbound) Rengi" : "Inbound Color"}
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 bg-slate-50">
                <input
                  type="color"
                  value={inColor}
                  onChange={(e) => setInColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[11px] text-slate-700 uppercase" data-no-translate="1">{inColor}</span>
              </div>
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-700">
                {isTr ? "Giden (Outbound) Rengi" : "Outbound Color"}
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 bg-slate-50">
                <input
                  type="color"
                  value={outColor}
                  onChange={(e) => setOutColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[11px] text-slate-700 uppercase" data-no-translate="1">{outColor}</span>
              </div>
            </div>
          </div>

          {/* Optional Custom Background + Range + Height */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-700">
                {isTr ? "Varsayılan Aralık" : "Default Range"}
              </label>
              <select
                value={range}
                onChange={(e) => setRange(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
              >
                <option value="24h">24h</option>
                <option value="7d">7d</option>
                <option value="30d">30d</option>
                <option value="1y">1y</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-700">
                {isTr ? "Yükseklik (px)" : "Height (px)"}
              </label>
              <select
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs"
              >
                <option value={240}>240px</option>
                <option value={300}>300px</option>
                <option value={360}>360px</option>
                <option value={420}>420px</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-slate-700">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showTitle} onChange={(e) => setShowTitle(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
              <span>{isTr ? "ASN Başlığı" : "Show ASN Title"}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showControls} onChange={(e) => setShowControls(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
              <span>{isTr ? "Zaman Seçici" : "Range Buttons"}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={useCustomBg} onChange={(e) => setUseCustomBg(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
              <span>{isTr ? "Özel Arka Plan" : "Custom BG"}</span>
            </label>
            {useCustomBg && (
              <input
                type="color"
                value={customBg}
                onChange={(e) => setCustomBg(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border border-slate-300"
              />
            )}
          </div>
        </div>

        {/* Right: Live Iframe Preview */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {isTr ? "Canlı Önizleme (Sitenizde Görünecek Hali)" : "Live Preview"}
          </div>
          <div className="rounded-xl overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
            <iframe
              key={embedPath}
              src={embedPath}
              title={`AS${cleanAsn} Embed Preview`}
              className="w-full block border-0"
              style={{ height: `${Math.min(height, 340)}px` }}
            />
          </div>
        </div>
      </div>

      {/* Embed Code Output */}
      <div className="space-y-2 pt-2 border-t border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-700">
            {isTr ? "HTML Embed Kodu (Sitenize Yapıştırın)" : "HTML Embed Code (Paste into Your Website)"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => doCopy("url", fullUrl)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied === "url" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              {copied === "url" ? (isTr ? "URL Kopyalandı" : "URL Copied") : (isTr ? "Direkt URL Kopyala" : "Copy Direct URL")}
            </button>
            <button
              type="button"
              onClick={() => doCopy("code", iframeCode)}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-700 hover:bg-emerald-800 px-3 py-1 text-[11px] font-semibold text-white transition-colors"
            >
              {copied === "code" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied === "code" ? (isTr ? "Kod Kopyalandı" : "Code Copied") : (isTr ? "Embed Kodunu Kopyala" : "Copy Embed Code")}
            </button>
          </div>
        </div>
        <pre
          data-no-translate="1"
          className="rounded-lg border border-slate-700 bg-[#0b1322] text-emerald-200 p-3 text-[11px] font-mono overflow-x-auto select-all"
        >
          {iframeCode}
        </pre>
      </div>
    </div>
  );
}
