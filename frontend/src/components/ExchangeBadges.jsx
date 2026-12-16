import React from "react";

/**
 * Perfectly equal-height, symmetrically aligned MANRS & Euro-IX Member Badges
 * with distinct, separate Dark & Light mode laser-sweep shimmer effects.
 */
export default function ExchangeBadges({ settings, compact = false }) {
  const showManrs = Boolean(settings?.is_manrs_member);
  const showEuroix = Boolean(settings?.is_euroix_member);
  if (!showManrs && !showEuroix) return null;

  const sizeCls = compact
    ? "h-10 min-w-[126px] rounded-lg px-3.5 gap-2"
    : "h-11 min-w-[144px] rounded-xl px-4 gap-2.5";

  return (
    <div className="inline-flex flex-wrap items-center gap-3" data-no-translate="1">
      {showManrs && (
        <a
          href={settings?.manrs_url || "https://www.manrs.org/"}
          target="_blank"
          rel="noreferrer"
          className={`ix-shimmer-badge ix-badge-manrs inline-flex items-center justify-center border shadow-sm transition-all duration-200 hover:-translate-y-0.5 ${sizeCls}`}
          title="MANRS — Mutually Agreed Norms for Routing Security"
        >
          <svg viewBox="0 0 36 36" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" strokeWidth="1.8">
            <polygon points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5" />
            <path d="M18 3L25 22L5 25.5M31 10.5L11 14L18 33M31 25.5L18 11L5 10.5" strokeOpacity="0.8" />
          </svg>
          <span className="font-bold tracking-[0.15em] text-xs leading-none">MANRS</span>
        </a>
      )}

      {showEuroix && (
        <a
          href={settings?.euroix_url || "https://www.euro-ix.net/"}
          target="_blank"
          rel="noreferrer"
          className={`ix-shimmer-badge ix-badge-euroix inline-flex items-center justify-center border shadow-sm transition-all duration-200 hover:-translate-y-0.5 ${sizeCls}`}
          title="Euro-IX — European Internet Exchange Association"
        >
          <span className="h-2 w-2 rounded-full bg-sky-500 ring-2 ring-sky-400/40 shrink-0" />
          <span className="font-extrabold tracking-tight text-sm leading-none">
            euro<span className="text-sky-600 dark:text-sky-400">-IX</span>
          </span>
        </a>
      )}
    </div>
  );
}
