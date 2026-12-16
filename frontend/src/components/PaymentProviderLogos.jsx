import React from "react";

export const PAYMENT_PROVIDER_META = {
  stripe: {
    id: "stripe",
    name: "Stripe",
    tagline: "Cards, SEPA & Global",
    accent: "#635BFF",
  },
  paypal: {
    id: "paypal",
    name: "PayPal",
    tagline: "Global Wallet & Cards",
    accent: "#003087",
  },
  iyzico: {
    id: "iyzico",
    name: "iyzico",
    tagline: "Turkey & Cross-Border POS",
    accent: "#1E64FF",
  },
  paytr: {
    id: "paytr",
    name: "PayTR",
    tagline: "Turkey 3D-Secure Virtual POS",
    accent: "#0052CC",
  },
  mollie: {
    id: "mollie",
    name: "Mollie",
    tagline: "EU SEPA, iDEAL & Cards",
    accent: "#0A0A0A",
  },
  adyen: {
    id: "adyen",
    name: "Adyen",
    tagline: "Enterprise Global Acquiring",
    accent: "#0ABF53",
  },
  bank_transfer: {
    id: "bank_transfer",
    name: "Bank Wire / IBAN / SEPA",
    tagline: "Direct Wire Settlement",
    accent: "#0F766E",
  },
  checkout_com: {
    id: "checkout_com",
    name: "Checkout.com",
    tagline: "Enterprise Payment Interface",
    accent: "#64748B",
  },
  direct_bank_pos: {
    id: "direct_bank_pos",
    name: "Direct Bank POS",
    tagline: "3D-Secure Acquirer Interface",
    accent: "#64748B",
  },
};

const PROVIDER_ALIASES = {
  stripe: "stripe",
  paypal: "paypal",
  iyzico: "iyzico",
  iyzipay: "iyzico",
  paytr: "paytr",
  "pay-tr": "paytr",
  mollie: "mollie",
  adyen: "adyen",
  bank_transfer: "bank_transfer",
  "bank-transfer": "bank_transfer",
  bankwire: "bank_transfer",
  "bank-wire": "bank_transfer",
  wire: "bank_transfer",
  iban: "bank_transfer",
  sepa: "bank_transfer",
  checkout_com: "checkout_com",
  "checkout-com": "checkout_com",
  "checkout.com": "checkout_com",
  checkout: "checkout_com",
  direct_bank_pos: "direct_bank_pos",
  "direct-bank-pos": "direct_bank_pos",
  bank_pos: "direct_bank_pos",
  sanal_pos: "direct_bank_pos",
};

export function normalizeProviderId(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "_");
  return PROVIDER_ALIASES[cleaned] || cleaned;
}

const SIZE_PRESETS = {
  sm: {
    pill: "h-6 px-2.5 rounded-md text-[11px] gap-1.5",
    icon: "h-3.5 w-3.5",
    wordmark: "text-[12.5px]",
  },
  md: {
    pill: "h-8 px-3 rounded-lg text-xs gap-2",
    icon: "h-4 w-4",
    wordmark: "text-[15px]",
  },
  lg: {
    pill: "h-10 px-4 rounded-xl text-sm gap-2.5",
    icon: "h-5 w-5",
    wordmark: "text-[18px]",
  },
};

export function PaymentProviderLogo({
  providerId,
  size = "md",
  className = "",
}) {
  const key = normalizeProviderId(providerId);
  const preset = SIZE_PRESETS[size] || SIZE_PRESETS.md;
  const meta = PAYMENT_PROVIDER_META[key] || {
    id: key || "unknown",
    name: String(providerId || "Payment").trim(),
    accent: "#64748B",
  };

  switch (key) {
    case "stripe":
      return (
        <span
          data-no-translate="1"
          title="Stripe"
          aria-label="Stripe"
          className={`inline-flex items-center justify-center font-extrabold tracking-tight select-none shrink-0 border border-white/15 shadow-sm ${preset.pill} ${className}`}
          style={{ backgroundColor: "#635BFF", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M13.6 9.6C11.9 9.0 11.2 8.6 11.2 7.8C11.2 7.0 11.9 6.6 13.0 6.6C14.4 6.6 15.8 7.1 16.9 7.7L17.6 4.6C16.5 4.0 14.9 3.5 13.0 3.5C9.5 3.5 7.2 5.3 7.2 8.2C7.2 10.9 9.1 12.1 11.5 12.9C13.3 13.5 13.9 14.0 13.9 14.9C13.9 15.8 13.1 16.3 11.8 16.3C10.2 16.3 8.5 15.6 7.2 14.8L6.5 18.0C7.8 18.8 9.8 19.4 11.9 19.4C15.6 19.4 17.9 17.6 17.9 14.5C17.9 11.7 16.0 10.4 13.6 9.6Z"
              fill="#FFFFFF"
            />
          </svg>
          <span
            className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.04em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            stripe
          </span>
        </span>
      );

    case "paypal":
      return (
        <span
          data-no-translate="1"
          title="PayPal"
          aria-label="PayPal"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          {/* Authentic PayPal overlapping double-P monogram */}
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M7.8 3.6H14.2C17.4 3.6 19.0 5.2 18.5 8.1C18.0 11.4 15.6 13.1 12.4 13.1H10.5L9.4 19.1H6.0L7.8 3.6Z"
              fill="#003087"
            />
            <path
              d="M10.4 7.0H16.2C19.0 7.0 20.4 8.5 20.0 11.1C19.5 14.0 17.3 15.6 14.4 15.6H12.7L11.8 20.6H8.8L10.4 7.0Z"
              fill="#0079C1"
            />
            <path
              d="M10.4 7.0H15.1C16.2 7.0 17.0 7.2 17.6 7.6C17.1 10.7 15.0 12.6 12.2 12.9L10.5 13.1L9.6 17.6H9.1L10.4 7.0Z"
              fill="#001C64"
            />
          </svg>
          <span
            className={`${preset.wordmark} font-extrabold italic leading-none tracking-[-0.03em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            <span style={{ color: "#003087" }}>Pay</span>
            <span style={{ color: "#0079C1" }}>Pal</span>
          </span>
        </span>
      );

    case "iyzico":
      return (
        <span
          data-no-translate="1"
          title="iyzico"
          aria-label="iyzico"
          className={`inline-flex items-center justify-center border border-white/15 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#1E64FF", color: "#FFFFFF" }}
        >
          {/* Iconic iyzico geometric dot-and-bar emblem */}
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <circle cx="8.2" cy="6.2" r="2.4" fill="#7DD3FC" />
            <rect x="6.0" y="10.4" width="4.4" height="9.4" rx="2.2" fill="#FFFFFF" />
            <path
              d="M13.2 10.4H18.4L13.2 19.8H18.8"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            iyzico
          </span>
        </span>
      );

    case "paytr":
      return (
        <span
          data-no-translate="1"
          title="PayTR"
          aria-label="PayTR"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          {/* Crisp PayTR dual-tone card/chevron mark */}
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="2.2" y="4.8" width="19.6" height="14.4" rx="3.2" fill="#0052CC" />
            <rect x="2.2" y="8.2" width="19.6" height="2.6" fill="#0F2A5F" />
            <path d="M13.4 12.6L16.5 14.9L13.4 17.2H16.2L19.3 14.9L16.2 12.6H13.4Z" fill="#E11D48" />
            <rect x="5.0" y="13.4" width="5.2" height="3.0" rx="0.9" fill="#93C5FD" />
          </svg>
          <span
            className={`${preset.wordmark} font-black leading-none tracking-[-0.02em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            <span style={{ color: "#0052CC" }}>PAY</span>
            <span style={{ color: "#E11D48" }}>TR</span>
          </span>
        </span>
      );

    case "mollie":
      return (
        <span
          data-no-translate="1"
          title="Mollie"
          aria-label="Mollie"
          className={`pos-badge-mollie inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <span
            className={`${preset.wordmark} font-black leading-none tracking-[-0.045em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            mollie
          </span>
        </span>
      );

    case "adyen":
      return (
        <span
          data-no-translate="1"
          title="Adyen"
          aria-label="Adyen"
          className={`inline-flex items-center justify-center border border-white/15 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0ABF53", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M4.5 15.8C4.5 12.6 6.8 10.6 10.2 10.6H14.0V9.7C14.0 8.2 12.9 7.4 11.1 7.4C9.5 7.4 8.2 7.9 7.2 8.7L5.8 6.0C7.3 4.8 9.3 4.2 11.7 4.2C15.5 4.2 17.8 6.1 17.8 9.8V19.2H14.2V17.4C13.1 18.7 11.4 19.5 9.4 19.5C6.5 19.5 4.5 17.9 4.5 15.8ZM14.0 14.3V13.1H10.7C9.0 13.1 8.2 13.8 8.2 14.9C8.2 16.0 9.1 16.7 10.5 16.7C12.5 16.7 14.0 15.7 14.0 14.3Z"
              fill="#FFFFFF"
            />
          </svg>
          <span
            className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.04em]`}
            style={{ fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
          >
            adyen
          </span>
        </span>
      );

    case "bank_transfer":
      return (
        <span
          data-no-translate="1"
          title="Bank Wire / IBAN / SEPA"
          aria-label="Bank Wire / IBAN / SEPA"
          className={`inline-flex items-center justify-center border border-teal-500/35 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0F766E", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path d="M12 3.2L21 7.6V9.6H3V7.6L12 3.2Z" fill="#FFFFFF" />
            <rect x="4.8" y="11.0" width="2.4" height="6.8" rx="0.6" fill="#99F6E4" />
            <rect x="8.8" y="11.0" width="2.4" height="6.8" rx="0.6" fill="#99F6E4" />
            <rect x="12.8" y="11.0" width="2.4" height="6.8" rx="0.6" fill="#99F6E4" />
            <rect x="16.8" y="11.0" width="2.4" height="6.8" rx="0.6" fill="#99F6E4" />
            <rect x="3.0" y="19.0" width="18.0" height="2.1" rx="0.8" fill="#FFFFFF" />
          </svg>
          <span className="font-bold leading-none tracking-tight whitespace-nowrap">
            IBAN / SEPA
          </span>
        </span>
      );

    case "checkout_com":
      return (
        <span
          data-no-translate="1"
          title="Checkout.com (Interface)"
          aria-label="Checkout.com"
          className={`pos-badge-muted inline-flex items-center justify-center border select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M17.8 8.4L12 5.0L6.2 8.4V15.6L12 19.0L17.8 15.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="17.8" cy="12" r="1.6" fill="#0EA5E9" />
          </svg>
          <span className="font-semibold leading-none tracking-tight whitespace-nowrap opacity-90">
            Checkout.com
          </span>
        </span>
      );

    case "direct_bank_pos":
      return (
        <span
          data-no-translate="1"
          title="Direct Bank Virtual POS (Interface)"
          aria-label="Direct Bank POS"
          className={`pos-badge-muted inline-flex items-center justify-center border select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect
              x="2.6"
              y="5.0"
              width="18.8"
              height="14.0"
              rx="2.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.0"
            />
            <rect x="5.4" y="8.4" width="4.8" height="3.6" rx="0.8" fill="currentColor" fillOpacity="0.65" />
            <path d="M13.2 14.8H18.4" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" />
            <path d="M5.4 14.8H9.2" stroke="currentColor" strokeWidth="2.0" strokeLinecap="round" />
          </svg>
          <span className="font-semibold leading-none tracking-tight whitespace-nowrap opacity-90">
            Direct Bank POS
          </span>
        </span>
      );

    default:
      return (
        <span
          data-no-translate="1"
          title={meta.name}
          aria-label={meta.name}
          className={`pos-badge-muted inline-flex items-center justify-center border select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect
              x="2.6"
              y="5.2"
              width="18.8"
              height="13.6"
              rx="2.4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.0"
            />
            <line x1="2.6" y1="9.8" x2="21.4" y2="9.8" stroke="currentColor" strokeWidth="2.0" />
          </svg>
          <span className="font-semibold leading-none tracking-tight whitespace-nowrap">
            {meta.name}
          </span>
        </span>
      );
  }
}

export default PaymentProviderLogo;
