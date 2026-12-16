import React from "react";

/**
 * Compact inline Member MANRS shimmer badge rendered next to verified MANRS participant ASNs.
 * (Note: Euro-IX membership applies to Exchanges themselves, displayed via ExchangeBadges.)
 */
export default function MemberBadges({ isManrs, size = "xs" }) {
  const showManrs = Boolean(isManrs);
  if (!showManrs) return null;

  const isSm = size === "sm";
  const manrsCls = isSm
    ? "h-6 px-2.5 gap-1.5 text-[11px] rounded-md"
    : "h-5 px-2 gap-1 text-[10px] rounded";

  return (
    <span className="inline-flex items-center gap-1 align-middle shrink-0" data-no-translate="1">
      <span
        className={`ix-member-badge ix-member-manrs inline-flex items-center justify-center border font-bold tracking-[0.12em] leading-none whitespace-nowrap ${manrsCls}`}
        title="MANRS Participant — Mutually Agreed Norms for Routing Security"
      >
        <svg
          viewBox="0 0 36 36"
          className={isSm ? "h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" : "h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400"}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
        >
          <polygon points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5" />
          <path d="M18 3L25 22L5 25.5M31 10.5L11 14L18 33M31 25.5L18 11L5 10.5" strokeOpacity="0.8" />
        </svg>
        <span>MANRS</span>
      </span>
    </span>
  );
}
