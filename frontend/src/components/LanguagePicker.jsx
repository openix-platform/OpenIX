import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Search, X } from "lucide-react";
import { EU_LANGS, useI18n } from "../lib/i18n";

export function FlagSprite({ spriteIdx, width = 18, height = 13 }) {
  const safe = spriteIdx >= 0 && spriteIdx < 30 ? spriteIdx : 1;
  const col = safe % 6;
  const row = Math.floor(safe / 6);
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-[2px] ring-1 ring-black/15"
      style={{
        width: `${width}px`,
        height: `${height}px`,
        backgroundImage: "url(/flags/eu30-sprite.webp)",
        backgroundSize: "600% 500%",
        backgroundPosition: `${(col / 5) * 100}% ${(row / 4) * 100}%`,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

export default function LanguagePicker({ darkTrigger = false }) {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  const active = EU_LANGS.find((l) => l.code === lang) || EU_LANGS[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const ql = q.trim().toLowerCase();
  const list = EU_LANGS.filter(
    (l) => !ql || l.name.toLowerCase().includes(ql) || l.code.includes(ql)
  );

  return (
    <div className="relative" ref={ref} data-no-translate="1">
      <button
        type="button"
        onClick={() => {
          setQ("");
          setOpen((v) => !v);
        }}
        className={
          darkTrigger
            ? "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
            : "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
        }
      >
        <FlagSprite spriteIdx={active.spriteIdx} width={16} height={12} />
        <span>{active.label}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 md:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-x-3 bottom-3 max-h-[75vh] md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-[min(calc(100vw-5rem),680px)] z-50 flex flex-col rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Globe className="h-4 w-4 text-sky-600 shrink-0" />
                <span>{t("top.languages")}</span>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative min-w-0">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t("top.search_lang")}
                    className="h-7 w-36 sm:w-40 max-w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs text-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close language picker"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5">
              {list.map((opt) => {
                const sel = opt.code === lang;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      setLang(opt.code);
                      setOpen(false);
                    }}
                    className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition ${
                      sel
                        ? "border-sky-600 bg-sky-50 text-slate-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <FlagSprite spriteIdx={opt.spriteIdx} width={18} height={13} />
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">
                      {opt.name}
                    </span>
                    {sel && <Check className="h-3 w-3 shrink-0 text-sky-600" />}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
