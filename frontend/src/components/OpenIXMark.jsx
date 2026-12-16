import React from "react";

/**
 * Distinctive OpenIX geometric hexagonal optical-switch emblem.
 * Sharp carrier-grade emerald & cyan vector mark, crisp in both Light & Dark modes.
 */
export default function OpenIXMark({ className = "h-8 w-8" }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill="#0b1220" />
      <polygon points="32,7 53,19.5 53,44.5 32,57 11,44.5 11,19.5" fill="#0f172a" stroke="#10b981" strokeWidth="2.8" />
      <path d="M21 23 L43 41 M43 23 L21 41" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
      <circle cx="21" cy="23" r="4.2" fill="#34d399" />
      <circle cx="43" cy="23" r="4.2" fill="#38bdf8" />
      <circle cx="21" cy="41" r="4.2" fill="#38bdf8" />
      <circle cx="43" cy="41" r="4.2" fill="#34d399" />
      <circle cx="32" cy="32" r="5" fill="#ffffff" stroke="#059669" strokeWidth="2.4" />
    </svg>
  );
}
