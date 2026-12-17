import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );
  const ref = useRef(null);
  const panelRef = useRef(null);
  const active = EU_LANGS.find((l) => l.code === lang) || EU_LANGS[0];

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      const inTrigger = ref.current && ref.current.contains(e.target);
      const inPanel = panelRef.current && panelRef.current.contains(e.target);
      if (!inTrigger && !inPanel) setOpen(false);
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

  useEffect(() => {
    if (!open || !isMobile || typeof document === "undefined") return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isMobile]);

  const ql = q.trim().toLowerCase();
  const list = EU_LANGS.filter(
    (l) => !ql || l.name.toLowerCase().includes(ql) || l.code.includes(ql)
  );

  const panelContent = (
    <div
      ref={panelRef}
      data-no-translate="1"
      role="dialog"
      aria-label={t("top.languages")}
      className={
        isMobile
          ? "fixed inset-x-3 bottom-3 max-h-[80dvh] z-[9999] flex flex-col rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden"
          : "absolute right-0 top-full mt-2 w-[min(calc(100vw-4rem),680px)] max-h-[75vh] z-50 flex flex-col rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl overflow-hidden"
      }
      style={isMobile ? { paddingBottom: "env(safe-area-inset-bottom, 0px)" } : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 shrink-0">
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
              className="h-8 sm:h-7 w-36 sm:w-44 max-w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close language picker"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="overflow-y-auto overscroll-contain p-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 sm:gap-1.5">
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
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 sm:px-2 sm:py-1.5 text-left transition ${
                sel
                  ? "border-sky-600 bg-sky-50 text-slate-900"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <FlagSprite spriteIdx={opt.spriteIdx} width={18} height={13} />
              <span className="min-w-0 flex-1 truncate text-xs sm:text-[11px] font-semibold">
                {opt.name}
              </span>
              {sel && <Check className="h-3.5 w-3.5 shrink-0 text-sky-600" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="relative" ref={ref} data-no-translate="1">
      <button
        type="button"
        onClick={() => {
          setQ("");
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={
          darkTrigger
            ? "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
            : "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
        }
      >
        <FlagSprite spriteIdx={active.spriteIdx} width={16} height={12} />
        <span>{active.label}</span>
        <ChevronDown className={`h-3.5 w-3.5 opacity-60 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open &&
        (isMobile && typeof document !== "undefined"
          ? createPortal(
              <>
                <div
                  className="fixed inset-0 z-[9998] bg-slate-950/50 backdrop-blur-[2px]"
                  onClick={() => setOpen(false)}
                  aria-hidden="true"
                />
                {panelContent}
              </>,
              document.body
            )
          : panelContent)}
    </div>
  );
}
