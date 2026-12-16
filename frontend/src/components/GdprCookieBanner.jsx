import React, { useState } from "react";
import { Cookie, Settings2, X } from "lucide-react";
import { useI18n } from "../lib/i18n";

const STORAGE_KEY = "openix_gdpr_consent_v1";

export default function GdprCookieBanner() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(() => {
    try { return !localStorage.getItem(STORAGE_KEY); } catch { return false; }
  });
  const [showPrefs, setShowPrefs] = useState(false);
  const [functional, setFunctional] = useState(true);
  const [analytics, setAnalytics] = useState(false);

  if (!visible) return null;

  const save = (prefs) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ necessary: true, ...prefs, ts: Date.now() }));
    } catch { /* ignore */ }
    setVisible(false);
    setShowPrefs(false);
  };

  return (
    <div className="fixed bottom-16 lg:bottom-4 inset-x-3 sm:left-auto sm:right-5 sm:w-full sm:max-w-md z-50">
      <div className="w-full rounded-xl border border-slate-200 bg-white shadow-2xl p-3.5 sm:p-4 text-xs space-y-2.5 box-border">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900 min-w-0">
            <Cookie className="h-4 w-4 text-emerald-700 shrink-0" />
            <span className="truncate">{t("gdpr.title")}</span>
          </div>
          <button
            type="button"
            onClick={() => save({ functional: false, analytics: false })}
            className="text-slate-400 hover:text-slate-700 shrink-0 p-0.5"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed">{t("gdpr.text")}</p>

        {showPrefs && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Strictly Necessary (Auth &amp; Security)</span>
              <input type="checkbox" checked disabled className="h-4 w-4 accent-emerald-700 shrink-0" />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-slate-800">Functional (Language &amp; Theme)</span>
              <input type="checkbox" checked={functional} onChange={(e) => setFunctional(e.target.checked)} className="h-4 w-4 accent-emerald-700 shrink-0" />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-semibold text-slate-800">Operational Analytics</span>
              <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} className="h-4 w-4 accent-emerald-700 shrink-0" />
            </label>
          </div>
        )}

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowPrefs((v) => !v)}
            className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2.5 py-2 sm:py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{t("gdpr.settings")}</span>
          </button>
          <button
            type="button"
            onClick={() => save({ functional: false, analytics: false })}
            className="rounded-md border border-slate-200 px-2.5 py-2 sm:py-1.5 font-semibold text-slate-700 hover:bg-slate-50 truncate"
          >
            {t("gdpr.essential")}
          </button>
          <button
            type="button"
            onClick={() => save(showPrefs ? { functional, analytics } : { functional: true, analytics: true })}
            className="col-span-2 sm:col-span-1 rounded-md bg-emerald-700 px-3.5 py-2 sm:py-1.5 font-semibold text-white hover:bg-emerald-800"
          >
            {showPrefs ? t("btn.save") : t("gdpr.accept")}
          </button>
        </div>
      </div>
    </div>
  );
}
