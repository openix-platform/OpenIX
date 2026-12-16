import React, { useEffect, useState } from "react";
import { Check, Copy, Download, ExternalLink, Globe } from "lucide-react";
import { apiGet } from "../lib/api";
import { useI18n } from "../lib/i18n";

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

export default function IxfExportPage() {
  const { t, lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");

  const origin = typeof window !== "undefined" ? window.location.origin : "https://exchange.example.net";
  const publicShortUrl = `${origin}/ixf-members.json`;
  const publicApiUrl = `${origin}/api/v1/ixf/member-export.json`;

  useEffect(() => {
    apiGet("/ixf/member-export.json")
      .then((d) => {
        setJsonText(JSON.stringify(d, null, 2));
        setErr("");
      })
      .catch((e) => setErr(e.message || "Failed to load IX-F export."));
  }, []);

  const copyVal = (key, text) => {
    if (!text) return;
    copyTextSafe(text);
    setCopied(key);
    setTimeout(() => setCopied(""), 1800);
  };

  const download = () => {
    if (!jsonText) return;
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ixf-members.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("ixf.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("ixf.sub")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/ixf-members.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5" /> /ixf-members.json
          </a>
          <a href="/api/v1/ixf/member-export.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5" /> API JSON
          </a>
          <button type="button" onClick={() => copyVal("json", jsonText)} disabled={!jsonText} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
            {copied === "json" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === "json" ? t("btn.copied") : t("btn.copy")}
          </button>
          <button type="button" onClick={download} disabled={!jsonText} className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40">
            <Download className="h-3.5 w-3.5" /> {t("btn.download")}
          </button>
        </div>
      </div>

      {/* Euro-IX IXPDB & PeeringDB Public Feed URLs + Integration Guide */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
          <Globe className="h-4 w-4 text-emerald-700" />
          <span>{isTr ? "Euro-IX IXPDB & PeeringDB Otomatik Üye Listesi URL'leri" : "Euro-IX IXPDB & PeeringDB Public Feed URLs"}</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {[
            { key: "short", label: isTr ? "Önerilen Kısa URL (Euro-IX & PeeringDB)" : "Recommended Short URL (Euro-IX & PeeringDB)", url: publicShortUrl },
            { key: "api", label: isTr ? "Alternatif API Uç Noktası" : "Alternative API Endpoint", url: publicApiUrl },
          ].map((row) => (
            <div key={row.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{row.label}</div>
                <div className="font-mono font-semibold text-slate-900 truncate mt-0.5" data-no-translate="1">{row.url}</div>
              </div>
              <button
                type="button"
                onClick={() => copyVal(row.key, row.url)}
                className="shrink-0 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copied === row.key ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === row.key ? t("btn.copied") : t("btn.copy")}
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-slate-600">
          <div className="space-y-1">
            <div className="font-bold text-slate-800">1. Euro-IX IXPDB (ixpdb.euro-ix.net)</div>
            <p className="leading-relaxed">
              {isTr
                ? "Euro-IX IXPDB hesabınızla giriş yapıp IXP kaydınızı düzenleyin ve 'IX-F Member Export URL' alanına yukarıdaki /ixf-members.json adresini kaydedin. Euro-IX her gün otomatik senkronize eder."
                : "Sign in to Euro-IX IXPDB, edit your IXP profile, and paste the /ixf-members.json URL above into the 'IX-F Member Export URL' field. Euro-IX polls it automatically."}
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-bold text-slate-800">2. PeeringDB (peeringdb.com)</div>
            <p className="leading-relaxed">
              {isTr
                ? "PeeringDB üzerinde IX sayfanızda Edit → 'IX-F Member Export URL' alanına /ixf-members.json adresini ve 'IX-F Schema Version' alanına 1.0 girerek kaydedin; bağlı ASN listeniz otomatik güncellenir."
                : "Open your IX record on PeeringDB, click Edit, paste the /ixf-members.json URL into 'IX-F Member Export URL' (Schema Version 1.0), and save to enable automated member sync."}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-xs font-mono text-slate-500 mb-2" data-no-translate="1">GET /ixf-members.json · GET /api/v1/ixf/member-export.json (Euro-IX IX-F Schema v1.0)</div>
        {err ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">{err}</div>
        ) : (
          <pre className="rounded-lg border border-slate-700 bg-[#0f172a] text-slate-100 p-4 text-xs font-mono overflow-x-auto max-h-[620px] leading-relaxed">
            {jsonText || t("common.loading")}
          </pre>
        )}
      </div>
    </div>
  );
}
