import React from "react";

export const CONTINENT_TABS = [
  { id: "all", label: "All Continents" },
  { id: "europe", label: "Europe" },
  { id: "americas", label: "Americas" },
  { id: "asia", label: "Asia & MENA" },
  { id: "africa", label: "Africa" },
];

export const PAYMENT_PROVIDER_META = {
  // ── Europe (6) ──────────────────────────────────────────────────────────────
  stripe: {
    id: "stripe",
    name: "Stripe",
    tagline: "Cards, SEPA & Global",
    accent: "#635BFF",
    continent: "europe",
    continents: ["europe", "americas", "asia"],
    regionLabel: "EU / UK / Global",
  },
  adyen: {
    id: "adyen",
    name: "Adyen",
    tagline: "Enterprise Global Acquiring",
    accent: "#0ABF53",
    continent: "europe",
    continents: ["europe", "americas", "asia"],
    regionLabel: "EU / UK / Global",
  },
  mollie: {
    id: "mollie",
    name: "Mollie",
    tagline: "EU SEPA, iDEAL & Cards",
    accent: "#0A0A0A",
    continent: "europe",
    continents: ["europe"],
    regionLabel: "EEA / UK / CH",
  },
  iyzico: {
    id: "iyzico",
    name: "iyzico",
    tagline: "Türkiye & Cross-Border POS",
    accent: "#1E64FF",
    continent: "europe",
    continents: ["europe"],
    regionLabel: "Türkiye (#1 TR)",
  },
  paytr: {
    id: "paytr",
    name: "PayTR",
    tagline: "Türkiye 3D-Secure Virtual POS",
    accent: "#0052CC",
    continent: "europe",
    continents: ["europe"],
    regionLabel: "Türkiye (#2 TR)",
  },
  worldpay: {
    id: "worldpay",
    name: "Worldpay",
    tagline: "UK, EU & Global Enterprise Acquiring",
    accent: "#D92027",
    continent: "europe",
    continents: ["europe", "americas", "asia"],
    regionLabel: "UK / EU / Global",
  },

  // ── Americas (6) ────────────────────────────────────────────────────────────
  paypal: {
    id: "paypal",
    name: "PayPal",
    tagline: "Global Wallet & Cards",
    accent: "#003087",
    continent: "americas",
    continents: ["americas", "europe", "asia", "africa"],
    regionLabel: "US / CA / Global",
  },
  square: {
    id: "square",
    name: "Square",
    tagline: "Unified Cards & Digital POS",
    accent: "#0A0A0A",
    continent: "americas",
    continents: ["americas", "europe", "asia"],
    regionLabel: "US / CA / UK / AU",
  },
  braintree: {
    id: "braintree",
    name: "Braintree",
    tagline: "Full-Stack Cards, PayPal & Wallets",
    accent: "#0F172A",
    continent: "americas",
    continents: ["americas", "europe", "asia"],
    regionLabel: "US / CA / EU / AU",
  },
  mercadopago: {
    id: "mercadopago",
    name: "Mercado Pago",
    tagline: "LatAm Cards, Pix & SPEI",
    accent: "#009EE3",
    continent: "americas",
    continents: ["americas"],
    regionLabel: "BR / MX / AR / LatAm",
  },
  authorize_net: {
    id: "authorize_net",
    name: "Authorize.Net",
    tagline: "Visa Solutions Gateway & ACH",
    accent: "#003B71",
    continent: "americas",
    continents: ["americas", "europe"],
    regionLabel: "US / CA / UK / EU",
  },
  dlocal: {
    id: "dlocal",
    name: "dLocal",
    tagline: "Cross-Border Emerging Markets",
    accent: "#FF4D4F",
    continent: "americas",
    continents: ["americas", "africa", "asia"],
    regionLabel: "LatAm / Emerging Global",
  },

  // ── Asia & MENA (6) ─────────────────────────────────────────────────────────
  razorpay: {
    id: "razorpay",
    name: "Razorpay",
    tagline: "India, MY & SG UPI & Cards",
    accent: "#072654",
    continent: "asia",
    continents: ["asia"],
    regionLabel: "India / MY / SG",
  },
  alipay_plus: {
    id: "alipay_plus",
    name: "Alipay+",
    tagline: "Cross-Border APAC Digital Wallets",
    accent: "#1677FF",
    continent: "asia",
    continents: ["asia"],
    regionLabel: "APAC / CN / SG / JP",
  },
  paytabs: {
    id: "paytabs",
    name: "PayTabs",
    tagline: "MENA Cards, Mada & Apple Pay",
    accent: "#0052CC",
    continent: "asia",
    continents: ["asia", "africa"],
    regionLabel: "UAE / KSA / MENA",
  },
  xendit: {
    id: "xendit",
    name: "Xendit",
    tagline: "Southeast Asia Cards, VA & eWallets",
    accent: "#1D4ED8",
    continent: "asia",
    continents: ["asia"],
    regionLabel: "ID / PH / MY / TH / VN / SG",
  },
  paytm: {
    id: "paytm",
    name: "Paytm",
    tagline: "India UPI, Wallet & Cards",
    accent: "#002970",
    continent: "asia",
    continents: ["asia"],
    regionLabel: "India",
  },
  midtrans: {
    id: "midtrans",
    name: "Midtrans",
    tagline: "Indonesia QRIS, VA & Cards",
    accent: "#0D2C54",
    continent: "asia",
    continents: ["asia"],
    regionLabel: "Indonesia / SEA",
  },

  // ── Africa (6) ──────────────────────────────────────────────────────────────
  paystack: {
    id: "paystack",
    name: "Paystack",
    tagline: "Africa Cards, Bank & Mobile Money",
    accent: "#011B33",
    continent: "africa",
    continents: ["africa"],
    regionLabel: "NG / GH / ZA / KE / CI",
  },
  flutterwave: {
    id: "flutterwave",
    name: "Flutterwave",
    tagline: "Pan-African Cards & Mobile Money",
    accent: "#FB9129",
    continent: "africa",
    continents: ["africa"],
    regionLabel: "Pan-Africa",
  },
  payfast: {
    id: "payfast",
    name: "Payfast",
    tagline: "South Africa Cards & Instant EFT",
    accent: "#18181B",
    continent: "africa",
    continents: ["africa"],
    regionLabel: "South Africa",
  },
  paymob: {
    id: "paymob",
    name: "Paymob",
    tagline: "Egypt & MENA Cards & Wallets",
    accent: "#0057FF",
    continent: "africa",
    continents: ["africa", "asia"],
    regionLabel: "EG / UAE / KSA / PK",
  },
  dpo_pay: {
    id: "dpo_pay",
    name: "DPO Pay",
    tagline: "20+ African Markets & Mobile Money",
    accent: "#1E1B4B",
    continent: "africa",
    continents: ["africa"],
    regionLabel: "20+ African Markets",
  },
  pesapal: {
    id: "pesapal",
    name: "Pesapal",
    tagline: "East Africa M-Pesa & Cards",
    accent: "#0284C7",
    continent: "africa",
    continents: ["africa"],
    regionLabel: "KE / UG / TZ / East Africa",
  },

  // ── Manual Settlement & Interface-Only Adapters ─────────────────────────────
  bank_transfer: {
    id: "bank_transfer",
    name: "Bank Wire / IBAN / SEPA",
    tagline: "Direct Wire Settlement",
    accent: "#0F766E",
    continent: "global",
    continents: ["europe", "americas", "asia", "africa"],
    regionLabel: "Global Wire / IBAN / SEPA",
  },
  checkout_com: {
    id: "checkout_com",
    name: "Checkout.com",
    tagline: "Enterprise Payment Interface",
    accent: "#64748B",
    continent: "global",
    continents: ["europe", "americas", "asia"],
    regionLabel: "Global Enterprise Interface",
  },
  direct_bank_pos: {
    id: "direct_bank_pos",
    name: "Direct Bank POS",
    tagline: "3D-Secure Acquirer Interface",
    accent: "#64748B",
    continent: "global",
    continents: ["europe", "americas", "asia", "africa"],
    regionLabel: "Acquirer Interface",
  },
};

const PROVIDER_ALIASES = {
  stripe: "stripe",
  adyen: "adyen",
  mollie: "mollie",
  iyzico: "iyzico",
  iyzipay: "iyzico",
  paytr: "paytr",
  "pay-tr": "paytr",
  worldpay: "worldpay",
  "world-pay": "worldpay",
  paypal: "paypal",
  square: "square",
  squareup: "square",
  braintree: "braintree",
  mercadopago: "mercadopago",
  mercado_pago: "mercadopago",
  "mercado-pago": "mercadopago",
  authorize_net: "authorize_net",
  "authorize-net": "authorize_net",
  "authorize.net": "authorize_net",
  authorizenet: "authorize_net",
  dlocal: "dlocal",
  "d-local": "dlocal",
  razorpay: "razorpay",
  alipay_plus: "alipay_plus",
  "alipay-plus": "alipay_plus",
  "alipay+": "alipay_plus",
  alipayplus: "alipay_plus",
  alipay: "alipay_plus",
  paytabs: "paytabs",
  "pay-tabs": "paytabs",
  xendit: "xendit",
  paytm: "paytm",
  midtrans: "midtrans",
  paystack: "paystack",
  flutterwave: "flutterwave",
  payfast: "payfast",
  "pay-fast": "payfast",
  paymob: "paymob",
  "pay-mob": "paymob",
  dpo_pay: "dpo_pay",
  "dpo-pay": "dpo_pay",
  dpopay: "dpo_pay",
  dpo: "dpo_pay",
  pesapal: "pesapal",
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

const CONTINENT_ALIASES = {
  all: "all",
  europe: "europe",
  eu: "europe",
  emea: "europe",
  americas: "americas",
  america: "americas",
  latam: "americas",
  na: "americas",
  asia: "asia",
  asia_mena: "asia",
  "asia-mena": "asia",
  mena: "asia",
  apac: "asia",
  africa: "africa",
  global: "global",
};

export function normalizeProviderId(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "_");
  return PROVIDER_ALIASES[cleaned] || cleaned;
}

export function matchesContinent(providerOrId, continentId) {
  const rawTab = String(continentId || "all").trim().toLowerCase();
  const target = CONTINENT_ALIASES[rawTab] || rawTab;
  if (!target || target === "all") return true;

  const isObj = providerOrId && typeof providerOrId === "object";
  const rawId = isObj
    ? providerOrId.provider_id || providerOrId.id || providerOrId.code || ""
    : providerOrId;
  const key = normalizeProviderId(String(rawId || ""));
  const meta = PAYMENT_PROVIDER_META[key];

  const primary = String(
    (isObj && providerOrId.continent) || meta?.continent || ""
  )
    .trim()
    .toLowerCase();
  const list = Array.isArray(isObj ? providerOrId.continents : null)
    ? providerOrId.continents
    : Array.isArray(meta?.continents)
      ? meta.continents
      : [];

  if (primary === "global") return true;
  if (primary && (CONTINENT_ALIASES[primary] || primary) === target) return true;
  return list.some((c) => {
    const norm = CONTINENT_ALIASES[String(c || "").trim().toLowerCase()] || String(c || "").trim().toLowerCase();
    return norm === target || norm === "global";
  });
}

const SIZE_PRESETS = {
  sm: {
    pill: "h-6 px-2.5 rounded-md text-[11px] gap-1.5",
    icon: "h-3.5 w-3.5",
    wordmark: "text-[12.5px]",
    wordmarkCompact: "text-[11px]",
  },
  md: {
    pill: "h-8 px-3 rounded-lg text-xs gap-2",
    icon: "h-4 w-4",
    wordmark: "text-[15px]",
    wordmarkCompact: "text-[13px]",
  },
  lg: {
    pill: "h-10 px-4 rounded-xl text-sm gap-2.5",
    icon: "h-5 w-5",
    wordmark: "text-[18px]",
    wordmarkCompact: "text-[15.5px]",
  },
};

const FONT_STACK = {
  fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif',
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
    // ── Europe (6) ────────────────────────────────────────────────────────────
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
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.04em]`} style={FONT_STACK}>
            stripe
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
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.04em]`} style={FONT_STACK}>
            adyen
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
          <span className={`${preset.wordmark} font-black leading-none tracking-[-0.045em]`} style={FONT_STACK}>
            mollie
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
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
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
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="2.2" y="4.8" width="19.6" height="14.4" rx="3.2" fill="#0052CC" />
            <rect x="2.2" y="8.2" width="19.6" height="2.6" fill="#0F2A5F" />
            <path d="M13.4 12.6L16.5 14.9L13.4 17.2H16.2L19.3 14.9L16.2 12.6H13.4Z" fill="#E11D48" />
            <rect x="5.0" y="13.4" width="5.2" height="3.0" rx="0.9" fill="#93C5FD" />
          </svg>
          <span className={`${preset.wordmark} font-black leading-none tracking-[-0.02em]`} style={FONT_STACK}>
            <span style={{ color: "#0052CC" }}>PAY</span>
            <span style={{ color: "#E11D48" }}>TR</span>
          </span>
        </span>
      );

    case "worldpay":
      return (
        <span
          data-no-translate="1"
          title="Worldpay"
          aria-label="Worldpay"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path d="M3.0 6.0H8.2L13.4 12.0L8.2 18.0H3.0L8.2 12.0L3.0 6.0Z" fill="#D92027" />
            <path d="M10.8 6.0H16.0L21.2 12.0L16.0 18.0H10.8L16.0 12.0L10.8 6.0Z" fill="#991B1B" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span style={{ color: "#0F172A" }}>world</span>
            <span style={{ color: "#D92027" }}>pay</span>
          </span>
        </span>
      );

    // ── Americas (6) ──────────────────────────────────────────────────────────
    case "paypal":
      return (
        <span
          data-no-translate="1"
          title="PayPal"
          aria-label="PayPal"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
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
          <span className={`${preset.wordmark} font-extrabold italic leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span style={{ color: "#003087" }}>Pay</span>
            <span style={{ color: "#0079C1" }}>Pal</span>
          </span>
        </span>
      );

    case "square":
      return (
        <span
          data-no-translate="1"
          title="Square"
          aria-label="Square"
          className={`pos-badge-mollie inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect
              x="3.5"
              y="3.5"
              width="17.0"
              height="17.0"
              rx="4.0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
            />
            <rect x="9.0" y="9.0" width="6.0" height="6.0" rx="1.4" fill="currentColor" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            Square
          </span>
        </span>
      );

    case "braintree":
      return (
        <span
          data-no-translate="1"
          title="Braintree"
          aria-label="Braintree"
          className={`inline-flex items-center justify-center border border-slate-600/60 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0F172A", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M6.0 5.0H13.0C15.5 5.0 17.2 6.4 17.2 8.5C17.2 10.0 16.2 11.1 14.8 11.6C16.6 12.1 17.8 13.4 17.8 15.2C17.8 17.5 16.0 19.0 13.2 19.0H6.0V5.0Z"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <line x1="6.0" y1="11.8" x2="14.8" y2="11.8" stroke="#38BDF8" strokeWidth="2.0" />
            <circle cx="6.0" cy="5.0" r="2.0" fill="#FFFFFF" />
            <circle cx="6.0" cy="19.0" r="2.0" fill="#FFFFFF" />
            <circle cx="17.8" cy="15.2" r="2.0" fill="#7DD3FC" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            Braintree
          </span>
        </span>
      );

    case "mercadopago":
      return (
        <span
          data-no-translate="1"
          title="Mercado Pago"
          aria-label="Mercado Pago"
          className={`inline-flex items-center justify-center border border-sky-300/30 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#009EE3", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <ellipse cx="12" cy="12" rx="10.0" ry="7.2" fill="none" stroke="#FFFFFF" strokeWidth="2.1" />
            <path
              d="M5.4 12.2L8.9 9.2L12.0 11.4L15.1 9.2L18.6 12.2"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.0"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M8.6 13.8L12.0 15.8L15.4 13.8"
              fill="none"
              stroke="#BAE6FD"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            className={`${preset.wordmarkCompact} font-extrabold leading-none tracking-[-0.02em] whitespace-nowrap`}
            style={FONT_STACK}
          >
            Mercado Pago
          </span>
        </span>
      );

    case "authorize_net":
      return (
        <span
          data-no-translate="1"
          title="Authorize.Net"
          aria-label="Authorize.Net"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M12.0 2.6L20.0 5.8V11.8C20.0 16.5 16.6 20.1 12.0 21.4C7.4 20.1 4.0 16.5 4.0 11.8V5.8L12.0 2.6Z"
              fill="#003B71"
            />
            <path
              d="M8.4 12.2L10.9 14.7L15.9 9.5"
              fill="none"
              stroke="#F59E0B"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            className={`${preset.wordmarkCompact} font-extrabold leading-none tracking-[-0.02em] whitespace-nowrap`}
            style={FONT_STACK}
          >
            <span style={{ color: "#003B71" }}>Authorize</span>
            <span style={{ color: "#F59E0B" }}>.</span>
            <span style={{ color: "#003B71" }}>Net</span>
          </span>
        </span>
      );

    case "dlocal":
      return (
        <span
          data-no-translate="1"
          title="dLocal"
          aria-label="dLocal"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <circle cx="11.2" cy="13.5" r="6.2" fill="none" stroke="#FF4D4F" strokeWidth="2.8" />
            <path d="M17.4 4.2V19.6" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="17.4" cy="4.2" r="2.1" fill="#FF4D4F" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span style={{ color: "#FF4D4F" }}>d</span>
            <span style={{ color: "#0F172A" }}>Local</span>
          </span>
        </span>
      );

    // ── Asia & MENA (6) ───────────────────────────────────────────────────────
    case "razorpay":
      return (
        <span
          data-no-translate="1"
          title="Razorpay"
          aria-label="Razorpay"
          className={`inline-flex items-center justify-center border border-blue-400/30 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#072654", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path d="M13.6 3.5L18.8 3.5L12.0 20.5H7.2L13.6 3.5Z" fill="#3395FF" />
            <path d="M6.4 12.2L11.8 9.2L8.4 20.5H4.2L6.4 12.2Z" fill="#FFFFFF" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold italic leading-none tracking-[-0.02em]`} style={FONT_STACK}>
            Razorpay
          </span>
        </span>
      );

    case "alipay_plus":
      return (
        <span
          data-no-translate="1"
          title="Alipay+"
          aria-label="Alipay+"
          className={`inline-flex items-center justify-center border border-white/15 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#1677FF", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect
              x="3.0"
              y="3.0"
              width="18.0"
              height="18.0"
              rx="4.5"
              fill="rgba(255,255,255,0.16)"
              stroke="#FFFFFF"
              strokeWidth="1.8"
            />
            <path d="M12.0 7.4V16.6M7.4 12.0H16.6" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span>Alipay</span>
            <span style={{ color: "#BAE6FD" }}>+</span>
          </span>
        </span>
      );

    case "paytabs":
      return (
        <span
          data-no-translate="1"
          title="PayTabs"
          aria-label="PayTabs"
          className={`inline-flex items-center justify-center border border-white/15 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0052CC", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="3.0" y="5.0" width="14.5" height="5.2" rx="2.0" fill="#FFFFFF" />
            <rect x="6.5" y="11.6" width="14.5" height="5.2" rx="2.0" fill="#93C5FD" />
            <rect x="3.0" y="17.8" width="9.5" height="2.6" rx="1.3" fill="#FFFFFF" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.02em]`} style={FONT_STACK}>
            PayTabs
          </span>
        </span>
      );

    case "xendit":
      return (
        <span
          data-no-translate="1"
          title="Xendit"
          aria-label="Xendit"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path d="M4.5 4.8H9.2L19.5 19.2H14.8L4.5 4.8Z" fill="#1D4ED8" />
            <path d="M14.8 4.8H19.5L9.2 19.2H4.5L14.8 4.8Z" fill="#3B82F6" fillOpacity="0.82" />
          </svg>
          <span
            className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`}
            style={{ ...FONT_STACK, color: "#0F172A" }}
          >
            xendit
          </span>
        </span>
      );

    case "paytm":
      return (
        <span
          data-no-translate="1"
          title="Paytm"
          aria-label="Paytm"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="2.8" y="5.0" width="18.4" height="14.0" rx="3.4" fill="#002970" />
            <rect x="12.6" y="9.2" width="8.6" height="5.6" rx="2.0" fill="#00BAF2" />
            <circle cx="15.4" cy="12.0" r="1.2" fill="#FFFFFF" />
          </svg>
          <span className={`${preset.wordmark} font-black leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span style={{ color: "#002970" }}>Pay</span>
            <span style={{ color: "#00BAF2" }}>tm</span>
          </span>
        </span>
      );

    case "midtrans":
      return (
        <span
          data-no-translate="1"
          title="Midtrans"
          aria-label="Midtrans"
          className={`inline-flex items-center justify-center border border-teal-400/30 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0D2C54", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="3.5" y="7.5" width="3.4" height="11.0" rx="1.7" fill="#00BFA5" />
            <rect x="8.6" y="4.5" width="3.4" height="14.0" rx="1.7" fill="#2DD4BF" />
            <rect x="13.7" y="8.5" width="3.4" height="10.0" rx="1.7" fill="#00BFA5" />
            <rect x="18.8" y="6.0" width="3.0" height="12.5" rx="1.5" fill="#99F6E4" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            midtrans
          </span>
        </span>
      );

    // ── Africa (6) ────────────────────────────────────────────────────────────
    case "paystack":
      return (
        <span
          data-no-translate="1"
          title="Paystack"
          aria-label="Paystack"
          className={`inline-flex items-center justify-center border border-cyan-400/30 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#011B33", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <rect x="3.5" y="4.2" width="17.0" height="2.8" rx="1.4" fill="#00C3F7" />
            <rect x="3.5" y="8.8" width="17.0" height="2.8" rx="1.4" fill="#00C3F7" />
            <rect x="3.5" y="13.4" width="17.0" height="2.8" rx="1.4" fill="#00C3F7" />
            <rect x="3.5" y="18.0" width="9.8" height="2.8" rx="1.4" fill="#7DD3FC" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            paystack
          </span>
        </span>
      );

    case "flutterwave":
      return (
        <span
          data-no-translate="1"
          title="Flutterwave"
          aria-label="Flutterwave"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M4.2 15.8C5.4 9.5 11.4 5.0 19.6 5.2C17.2 9.4 13.8 11.8 9.2 12.6C13.0 11.6 16.5 11.8 19.4 13.4C15.2 17.8 9.2 19.6 4.2 15.8Z"
              fill="#FB9129"
            />
            <path
              d="M5.4 17.2C8.8 14.0 13.8 13.2 18.6 14.6C15.4 18.6 10.2 20.0 5.4 17.2Z"
              fill="#F5A623"
            />
            <path
              d="M4.6 14.2C6.4 9.4 10.8 6.4 16.0 5.8C13.2 9.2 9.8 12.0 4.6 14.2Z"
              fill="#00AB84"
            />
          </svg>
          <span
            className={`${preset.wordmarkCompact} font-extrabold leading-none tracking-[-0.03em] whitespace-nowrap`}
            style={{ ...FONT_STACK, color: "#0F172A" }}
          >
            flutterwave
          </span>
        </span>
      );

    case "payfast":
      return (
        <span
          data-no-translate="1"
          title="Payfast"
          aria-label="Payfast"
          className={`inline-flex items-center justify-center border border-zinc-600/70 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#18181B", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path d="M13.8 2.8L5.4 13.2H11.6L10.2 21.2L18.6 10.8H12.4L13.8 2.8Z" fill="#E11D48" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            payfast
          </span>
        </span>
      );

    case "paymob":
      return (
        <span
          data-no-translate="1"
          title="Paymob"
          aria-label="Paymob"
          className={`inline-flex items-center justify-center border border-white/15 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#0057FF", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M3.5 17.5V7.5L8.6 13.2L13.6 7.5L18.5 13.2V17.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="18.5" cy="7.5" r="2.1" fill="#7DD3FC" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            paymob
          </span>
        </span>
      );

    case "dpo_pay":
      return (
        <span
          data-no-translate="1"
          title="DPO Pay"
          aria-label="DPO Pay"
          className={`inline-flex items-center justify-center border border-indigo-400/35 shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
          style={{ backgroundColor: "#1E1B4B", color: "#FFFFFF" }}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <circle cx="12.0" cy="12.0" r="8.4" fill="none" stroke="#10B981" strokeWidth="2.2" />
            <ellipse cx="12.0" cy="12.0" rx="3.8" ry="8.4" fill="none" stroke="#34D399" strokeWidth="1.6" />
            <line x1="4.0" y1="12.0" x2="20.0" y2="12.0" stroke="#10B981" strokeWidth="1.8" />
            <circle cx="12.0" cy="12.0" r="2.0" fill="#FFFFFF" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.02em] whitespace-nowrap`} style={FONT_STACK}>
            <span>DPO </span>
            <span style={{ color: "#34D399" }}>Pay</span>
          </span>
        </span>
      );

    case "pesapal":
      return (
        <span
          data-no-translate="1"
          title="Pesapal"
          aria-label="Pesapal"
          className={`pos-badge-light-surface inline-flex items-center justify-center border shadow-sm select-none shrink-0 ${preset.pill} ${className}`}
        >
          <svg viewBox="0 0 24 24" className={`${preset.icon} shrink-0`} aria-hidden="true">
            <path
              d="M5.5 4.2H13.4C16.8 4.2 19.0 6.2 19.0 9.2C19.0 12.2 16.8 14.2 13.4 14.2H9.2V19.8H5.5V4.2ZM9.2 7.4V11.0H13.0C14.4 11.0 15.2 10.3 15.2 9.2C15.2 8.1 14.4 7.4 13.0 7.4H9.2Z"
              fill="#0284C7"
            />
            <path d="M12.2 13.8H18.4L14.8 19.8H10.6L12.2 13.8Z" fill="#DC2626" />
          </svg>
          <span className={`${preset.wordmark} font-extrabold leading-none tracking-[-0.03em]`} style={FONT_STACK}>
            <span style={{ color: "#0284C7" }}>pesa</span>
            <span style={{ color: "#DC2626" }}>pal</span>
          </span>
        </span>
      );

    // ── Manual Settlement & Interface-Only Adapters ───────────────────────────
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
