import React from "react";

/**
 * Official PeeringDB 3-layer isometric stack logo mark (Slate / Charcoal / Emerald)
 * with optional wordmark — crisp vector, zero generic placeholder icons.
 */
export default function PeeringDBLogo({ className = "h-5 w-5", withWordmark = false }) {
  return (
    <span className="inline-flex items-center gap-2 shrink-0" data-no-translate="1">
      <svg
        viewBox="0 0 36 36"
        className={className}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Bottom emerald layer */}
        <path
          d="M18 33.5L5.5 27.2V22.4L18 28.7L30.5 22.4V27.2L18 33.5Z"
          fill="#2E8B57"
        />
        <path
          d="M18 28.7L5.5 22.4L18 16.5L30.5 22.4L18 28.7Z"
          fill="#41A86E"
        />
        {/* Middle dark charcoal layer */}
        <path
          d="M18 24.4L5.5 18.1V13.4L18 19.7L30.5 13.4V18.1L18 24.4Z"
          fill="#1F2937"
        />
        <path
          d="M18 19.7L5.5 13.4L18 7.5L30.5 13.4L18 19.7Z"
          fill="#374151"
        />
        {/* Top metallic slate layer */}
        <path
          d="M18 15.2L5.5 8.9V6.8L18 13.1L30.5 6.8V8.9L18 15.2Z"
          fill="#64748B"
        />
        <path
          d="M18 13.1L5.5 6.8L18 2.5L30.5 6.8L18 13.1Z"
          fill="#94A3B8"
        />
      </svg>
      {withWordmark && (
        <span className="font-bold tracking-tight text-sm leading-none">PeeringDB</span>
      )}
    </span>
  );
}
