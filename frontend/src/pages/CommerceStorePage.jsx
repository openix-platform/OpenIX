import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Globe,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Network,
  Package,
  Receipt,
  RefreshCw,
  Router,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Terminal,
  Ticket,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaymentProviderLogo, {
  CONTINENT_TABS,
  PAYMENT_PROVIDER_META,
  matchesContinent,
  normalizeProviderId,
} from "../components/PaymentProviderLogos";

/* --------------------------------------------------------------------------
 * Constants & Formatting Helpers
 * -------------------------------------------------------------------------- */

const PRODUCT_TYPES = [
  { id: "all", label: "All" },
  { id: "ix_port", label: "IX Port" },
  { id: "ix_vlan", label: "IX VLAN" },
  { id: "capacity_upgrade", label: "Capacity Upgrade" },
  { id: "ip_transit", label: "IP Transit" },
];

const PRICING_MODELS = [
  { id: "all", label: "All" },
  { id: "fixed", label: "Fixed" },
  { id: "quote", label: "Quote" },
  { id: "free", label: "Free" },
  { id: "trial", label: "Trial" },
];

const ACCESS_TYPE_LABELS = {
  physical_port: "Physical Port",
  existing_access_vlan: "Existing Access VLAN",
  lag_upgrade: "LAG / Capacity Upgrade",
  transit_hand_off: "IP Transit Hand-off",
};

const BILLING_CYCLE_LABELS = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
  one_time: "One-Time",
};

const CURRENCY_SYMBOLS = {
  // Europe
  EUR: "€",
  GBP: "£",
  TRY: "₺",
  CHF: "CHF ",
  PLN: "zł ",
  SEK: "kr ",
  NOK: "kr ",
  DKK: "kr ",
  CZK: "Kč ",
  HUF: "Ft ",
  RON: "lei ",
  BGN: "лв ",
  ISK: "kr ",
  // Americas
  USD: "$",
  CAD: "CA$",
  BRL: "R$",
  MXN: "MX$",
  ARS: "AR$",
  CLP: "CL$",
  COP: "CO$",
  PEN: "S/",
  UYU: "$U ",
  // Asia & MENA + Oceania
  INR: "₹",
  JPY: "¥",
  CNY: "¥",
  HKD: "HK$",
  SGD: "S$",
  IDR: "Rp ",
  MYR: "RM ",
  THB: "฿",
  PHP: "₱",
  KRW: "₩",
  VND: "₫",
  TWD: "NT$",
  AED: "AED ",
  SAR: "SAR ",
  QAR: "QAR ",
  KWD: "KWD ",
  OMR: "OMR ",
  BHD: "BHD ",
  JOD: "JOD ",
  AUD: "A$",
  NZD: "NZ$",
  // Africa
  ZAR: "R ",
  NGN: "₦",
  KES: "KSh ",
  GHS: "GH₵",
  EGP: "E£",
  UGX: "USh ",
  TZS: "TSh ",
  RWF: "RF ",
  ZMW: "ZK ",
  MAD: "MAD ",
  XOF: "CFA ",
  XAF: "FCFA ",
};

const EU_PLUS_UK_CH = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU",
  "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES",
  "SE", "GB", "UK", "CH", "NO", "IS", "LI", "EU",
]);

const CLIENT_PROVIDER_MATRIX = [
  // Europe (6)
  {
    provider_id: "stripe",
    display_name: "Stripe",
    continent: "europe",
    ui_mode: "stripe_embedded_checkout",
    countries: new Set([
      ...EU_PLUS_UK_CH, "US", "CA", "BR", "MX", "AU", "NZ", "SG", "JP", "HK", "MY", "TH", "IN", "AE", "GI", "ZA",
    ]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["EUR", "USD", "GBP", "CHF", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "BGN", "CAD", "AUD", "NZD", "JPY", "SGD", "HKD", "MYR", "THB", "INR", "AED", "BRL", "MXN", "ZAR", "TRY"],
    description: "Official Stripe Embedded Checkout / Payment Element",
  },
  {
    provider_id: "adyen",
    display_name: "Adyen",
    continent: "europe",
    ui_mode: "adyen_web_dropin",
    countries: new Set([
      ...EU_PLUS_UK_CH, "US", "CA", "AU", "NZ", "SG", "JP", "HK", "AE", "BR", "MX", "MY", "IN",
    ]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["EUR", "USD", "GBP", "CHF", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "BGN", "CAD", "AUD", "NZD", "JPY", "SGD", "HKD", "MYR", "AED", "BRL", "MXN", "INR", "TRY"],
    description: "Official Adyen Web Drop-in (Native 3DS2)",
  },
  {
    provider_id: "mollie",
    display_name: "Mollie",
    continent: "europe",
    ui_mode: "mollie_components",
    countries: EU_PLUS_UK_CH,
    supported_currencies: ["EUR", "GBP", "USD", "CHF", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "BGN", "ISK"],
    description: "Official Mollie Components (EU SEPA, iDEAL & Cards)",
  },
  {
    provider_id: "iyzico",
    display_name: "iyzico",
    continent: "europe",
    ui_mode: "iyzico_checkout_form_iframe",
    countries: new Set(["TR"]),
    supported_currencies: ["TRY", "EUR", "USD", "GBP", "CHF", "NOK"],
    description: "Official iyzico Embedded Checkout Form (3D-Secure)",
  },
  {
    provider_id: "paytr",
    display_name: "PayTR",
    continent: "europe",
    ui_mode: "paytr_iframe_api",
    countries: new Set(["TR"]),
    supported_currencies: ["TRY", "EUR", "USD", "GBP"],
    description: "Official PayTR Direct iFrame API (3D-Secure)",
  },
  {
    provider_id: "worldpay",
    display_name: "Worldpay",
    continent: "europe",
    ui_mode: "worldpay_access_checkout_sdk",
    countries: new Set([
      ...EU_PLUS_UK_CH, "US", "CA", "AU", "NZ", "SG", "HK", "JP",
    ]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["GBP", "EUR", "USD", "CHF", "CAD", "AUD", "NZD", "SGD", "HKD", "JPY", "SEK", "NOK", "DKK", "PLN"],
    description: "Official Worldpay Access Checkout Embedded SDK (3DS2)",
  },
  // Americas (6)
  {
    provider_id: "paypal",
    display_name: "PayPal",
    continent: "americas",
    ui_mode: "paypal_card_fields",
    countries: new Set([
      ...EU_PLUS_UK_CH, "US", "CA", "MX", "BR", "AU", "NZ", "JP", "SG", "HK",
    ]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "NZD", "JPY", "MXN", "BRL", "SGD", "HKD", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF"],
    description: "Official PayPal JS SDK Card Fields & Wallet",
  },
  {
    provider_id: "square",
    display_name: "Square",
    continent: "americas",
    ui_mode: "square_web_payments_sdk",
    countries: new Set(["US", "CA", "GB", "UK", "AU", "JP", "FR", "IE", "ES"]),
    supported_currencies: ["USD", "CAD", "GBP", "EUR", "AUD", "JPY"],
    description: "Official Square Web Payments Embedded SDK",
  },
  {
    provider_id: "braintree",
    display_name: "Braintree",
    continent: "americas",
    ui_mode: "braintree_dropin_ui",
    countries: new Set([...EU_PLUS_UK_CH, "US", "CA", "AU", "NZ", "SG", "HK", "MY"]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "SGD", "HKD", "MYR", "SEK", "NOK", "DKK", "PLN"],
    description: "Official Braintree Drop-in UI (Cards, PayPal & 3DS2)",
  },
  {
    provider_id: "mercadopago",
    display_name: "Mercado Pago",
    continent: "americas",
    ui_mode: "mercadopago_bricks_sdk",
    countries: new Set(["BR", "MX", "AR", "CL", "CO", "PE", "UY"]),
    supported_currencies: ["BRL", "MXN", "ARS", "CLP", "COP", "PEN", "UYU", "USD"],
    description: "Official Mercado Pago Checkout Bricks (PIX, OXXO & Cards)",
  },
  {
    provider_id: "authorize_net",
    display_name: "Authorize.Net",
    continent: "americas",
    ui_mode: "authorize_net_accept_js",
    countries: new Set(["US", "CA", "GB", "UK", "AU", ...EU_PLUS_UK_CH]),
    blocked_countries: new Set(["TR"]),
    supported_currencies: ["USD", "CAD", "GBP", "EUR", "AUD"],
    description: "Official Authorize.Net Accept.js Embedded Tokenization",
  },
  {
    provider_id: "dlocal",
    display_name: "dLocal",
    continent: "americas",
    ui_mode: "dlocal_smartfields_sdk",
    countries: new Set(["BR", "MX", "AR", "CL", "CO", "PE", "UY", "EC", "IN", "ID", "MY", "TH", "PH", "NG", "ZA", "KE", "EG"]),
    supported_currencies: ["USD", "BRL", "MXN", "ARS", "CLP", "COP", "PEN", "UYU", "INR", "IDR", "MYR", "THB", "PHP", "NGN", "ZAR", "KES", "EGP"],
    description: "Official dLocal SmartFields (LATAM, APAC & Africa Local Methods)",
  },
  // Asia & MENA (6)
  {
    provider_id: "razorpay",
    display_name: "Razorpay",
    continent: "asia",
    ui_mode: "razorpay_checkout_js",
    countries: new Set(["IN", "MY", "SG"]),
    supported_currencies: ["INR", "USD", "EUR", "GBP", "SGD", "MYR", "AED"],
    description: "Official Razorpay Standard Checkout JS (UPI, RuPay & Cards)",
  },
  {
    provider_id: "alipay_plus",
    display_name: "Alipay+",
    continent: "asia",
    ui_mode: "alipay_plus_embedded_sdk",
    countries: new Set(["CN", "HK", "SG", "MY", "JP", "KR", "TH", "PH", "ID", "AU", "GB", "DE", "FR", "NL", "IT", "ES", "US"]),
    supported_currencies: ["CNY", "HKD", "SGD", "MYR", "JPY", "KRW", "THB", "PHP", "IDR", "AUD", "EUR", "GBP", "USD"],
    description: "Official Alipay+ Unified Cross-Border Wallet & QR SDK",
  },
  {
    provider_id: "paytabs",
    display_name: "PayTabs",
    continent: "asia",
    ui_mode: "paytabs_managed_form_iframe",
    countries: new Set(["AE", "SA", "EG", "JO", "OM", "KW", "BH", "QA"]),
    supported_currencies: ["AED", "SAR", "EGP", "JOD", "OMR", "KWD", "BHD", "QAR", "USD", "EUR", "GBP"],
    description: "Official PayTabs Managed Form & iFrame (mada, Apple Pay & Cards)",
  },
  {
    provider_id: "xendit",
    display_name: "Xendit",
    continent: "asia",
    ui_mode: "xendit_components_sdk",
    countries: new Set(["ID", "PH", "MY", "TH", "VN", "SG"]),
    supported_currencies: ["IDR", "PHP", "MYR", "THB", "VND", "SGD", "USD"],
    description: "Official Xendit Embedded Components (QRIS, VA, E-Wallets & Cards)",
  },
  {
    provider_id: "paytm",
    display_name: "Paytm",
    continent: "asia",
    ui_mode: "paytm_js_checkout",
    countries: new Set(["IN"]),
    supported_currencies: ["INR"],
    description: "Official Paytm JS Checkout (UPI, Paytm Wallet & NetBanking)",
  },
  {
    provider_id: "midtrans",
    display_name: "Midtrans",
    continent: "asia",
    ui_mode: "midtrans_snap_embed",
    countries: new Set(["ID"]),
    supported_currencies: ["IDR", "USD"],
    description: "Official Midtrans Snap Embedded UI (GoPay, QRIS & Cards)",
  },
  // Africa (6)
  {
    provider_id: "paystack",
    display_name: "Paystack",
    continent: "africa",
    ui_mode: "paystack_inline_js",
    countries: new Set(["NG", "GH", "ZA", "KE", "CI"]),
    supported_currencies: ["NGN", "GHS", "ZAR", "KES", "XOF", "USD"],
    description: "Official Paystack Inline JS (Cards, Bank Transfer & Mobile Money)",
  },
  {
    provider_id: "flutterwave",
    display_name: "Flutterwave",
    continent: "africa",
    ui_mode: "flutterwave_inline_v3",
    countries: new Set(["NG", "GH", "KE", "ZA", "UG", "TZ", "RW", "ZM", "CI", "SN", "EG", "GB", "US"]),
    supported_currencies: ["NGN", "GHS", "KES", "ZAR", "UGX", "TZS", "RWF", "ZMW", "XOF", "EGP", "USD", "EUR", "GBP"],
    description: "Official Flutterwave Inline v3 (Pan-African Cards & Mobile Money)",
  },
  {
    provider_id: "payfast",
    display_name: "PayFast",
    continent: "africa",
    ui_mode: "payfast_onsite_iframe",
    countries: new Set(["ZA"]),
    supported_currencies: ["ZAR"],
    description: "Official PayFast Onsite Embedded iFrame (Instant EFT & Cards)",
  },
  {
    provider_id: "paymob",
    display_name: "Paymob",
    continent: "africa",
    ui_mode: "paymob_unified_iframe",
    countries: new Set(["EG", "AE", "SA", "OM"]),
    supported_currencies: ["EGP", "AED", "SAR", "OMR", "USD", "EUR"],
    description: "Official Paymob Unified iFrame (Meeza, ValU, Wallets & Cards)",
  },
  {
    provider_id: "dpo_pay",
    display_name: "DPO Pay",
    continent: "africa",
    ui_mode: "dpo_direct_pay_iframe",
    countries: new Set(["KE", "UG", "TZ", "RW", "ZA", "GH", "NG", "ZM", "BW", "NA", "MW", "MU", "CI"]),
    supported_currencies: ["KES", "UGX", "TZS", "RWF", "ZAR", "GHS", "NGN", "ZMW", "USD", "EUR", "GBP"],
    description: "Official DPO Pay Direct Embedded iFrame (M-Pesa, MoMo & Cards)",
  },
  {
    provider_id: "pesapal",
    display_name: "Pesapal",
    continent: "africa",
    ui_mode: "pesapal_v3_iframe",
    countries: new Set(["KE", "UG", "TZ", "RW", "MW", "ZM"]),
    supported_currencies: ["KES", "UGX", "TZS", "RWF", "ZMW", "USD"],
    description: "Official Pesapal v3 Embedded iFrame (M-Pesa, Airtel Money & Cards)",
  },
  // Global Manual Wire (Opt-in)
  {
    provider_id: "bank_transfer",
    display_name: "Bank Wire / IBAN / SEPA",
    continent: "global",
    ui_mode: "manual_bank_wire_instructions",
    countries: null,
    supported_currencies: Object.keys(CURRENCY_SYMBOLS),
    description: "Direct IBAN / SEPA / SWIFT wire with reference code reconciliation",
  },
];

const HIDDEN_INTERFACE_ONLY_PROVIDERS = new Set(["checkout_com", "direct_bank_pos"]);

const ORDER_STATUS_META = {
  pending_contract: {
    label: "Pending Contract",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: FileText,
  },
  awaiting_payment: {
    label: "Awaiting Payment",
    cls: "bg-sky-50 text-sky-800 border-sky-200",
    Icon: CreditCard,
  },
  payment_verified: {
    label: "Payment Verified",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  provisioning_queued: {
    label: "Provisioning Queued",
    cls: "bg-indigo-50 text-indigo-700 border-indigo-200",
    Icon: Clock,
  },
  testing: {
    label: "Testing & Verification",
    cls: "bg-sky-50 text-sky-700 border-sky-200",
    Icon: Activity,
  },
  active: {
    label: "Active",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  suspended: {
    label: "Suspended",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: AlertTriangle,
  },
  cancelled: {
    label: "Cancelled",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
    Icon: XCircle,
  },
  failed: {
    label: "Failed",
    cls: "bg-red-50 text-red-700 border-red-200",
    Icon: XCircle,
  },
};

const SERVICE_STATUS_META = {
  pending_delivery: {
    label: "Pending Delivery",
    cls: "bg-slate-100 text-slate-700 border-slate-200",
    Icon: Clock,
  },
  provisioning: {
    label: "Provisioning",
    cls: "bg-indigo-50 text-indigo-700 border-indigo-200",
    Icon: Loader2,
  },
  testing: {
    label: "Quality Testing",
    cls: "bg-sky-50 text-sky-700 border-sky-200",
    Icon: Activity,
  },
  active: {
    label: "Port Active",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  suspended: {
    label: "Suspended",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: AlertTriangle,
  },
  cancelled: {
    label: "Deprovisioned",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
    Icon: XCircle,
  },
};

const INVOICE_STATUS_META = {
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  open: { label: "Open / Unpaid", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  paid: { label: "Paid", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  overdue: { label: "Overdue", cls: "bg-red-50 text-red-700 border-red-200" },
  void: { label: "Void", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  cancelled: { label: "Cancelled", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

const QUOTE_STATUS_META = {
  draft: { label: "Pending Review", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  sent: { label: "Quote Ready", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  accepted: { label: "Accepted", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  converted: { label: "Converted to Order", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "Rejected", cls: "bg-red-50 text-red-700 border-red-200" },
  expired: { label: "Expired", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};

const EDOC_STATUS_META = {
  not_required: {
    label: "Not Required",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
  },
  pending_authorized_integration: {
    label: "Pending Authorized Integration",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  issued: {
    label: "Issued",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  failed: {
    label: "Issue Failed",
    cls: "bg-red-50 text-red-700 border-red-200",
  },
};

const QUALITY_CONTROL_LABELS = {
  port_vlan_up: "Port / VLAN Link State",
  arp_nd_neighbor: "ARP / IPv6 ND Neighbor",
  mtu_check: "MTU Verification",
  latency_ms: "Latency (RTT)",
  packet_loss_pct: "Packet Loss",
  bgp_session_state: "BGP Session State",
  route_count: "Prefix / Route Count",
};

function formatMinorCurrency(minor, currency = "EUR") {
  const cur = String(currency || "EUR").toUpperCase();
  const val = (Number(minor || 0) / 100).toFixed(2);
  const sym = CURRENCY_SYMBOLS[cur];
  if (sym) return `${sym}${val}`;
  return `${val} ${cur}`;
}

function formatSpeedMbps(mbps) {
  const n = Number(mbps || 0);
  if (!n || n <= 0) return "—";
  if (n >= 1000) {
    const g = n / 1000;
    return `${Number.isInteger(g) ? g : g.toFixed(1)} Gbit/s`;
  }
  return `${n} Mbit/s`;
}

function formatTaxBps(bps) {
  const n = Number(bps || 0);
  if (n <= 0) return "0%";
  const pct = n / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2)}%`;
}

function formatDateShort(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function computeClientEligibleProviders(merchantCountry, invoiceCurrency) {
  const cc = String(merchantCountry || "DE").trim().toUpperCase();
  const cur = String(invoiceCurrency || "EUR").trim().toUpperCase();

  // Strictly determined by Merchant Country & Invoice Currency — NEVER by UI language.
  // Interface-only placeholders (checkout_com, direct_bank_pos) are NEVER selectable.
  return CLIENT_PROVIDER_MATRIX.filter((p) => {
    if (p.blocked_countries && p.blocked_countries.has(cc)) return false;
    if (p.countries && !p.countries.has(cc)) return false;
    if (cur && Array.isArray(p.supported_currencies) && !p.supported_currencies.includes(cur)) {
      return false;
    }
    return true;
  }).map(({ countries, blocked_countries, ...rest }) => rest);
}

async function fetchAuthenticatedPdfBlob(url, fallbackFilename, mode = "download") {
  const token = getAuthToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.detail || `Failed to download PDF (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  if (mode === "open") {
    const win = window.open(blobUrl, "_blank", "noopener,noreferrer");
    if (!win) {
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fallbackFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  } else {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

/* --------------------------------------------------------------------------
 * Small Reusable UI Primitives
 * -------------------------------------------------------------------------- */

function StatusPill({ label, cls = "bg-slate-100 text-slate-700 border-slate-200", Icon }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}>
      {Icon && <Icon className="h-3 w-3 shrink-0" />}
      <span>{label}</span>
    </span>
  );
}

function CopyButton({ value, label = "Copy", compact = false }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    if (!value) return;
    navigator.clipboard?.writeText(String(value)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied" : label}
      className={`inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition ${
        compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
      } font-semibold`}
    >
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      <span>{copied ? "Copied" : label}</span>
    </button>
  );
}

/* --------------------------------------------------------------------------
 * Quality Checks Section (Independent IPv4 & IPv6 + Not Configured Handling)
 * -------------------------------------------------------------------------- */

function renderControlDetail(key, ctrl) {
  if (!ctrl) return "—";
  if (ctrl.status === "not_configured" || ctrl.configured === false) {
    const measured = ctrl.measured !== undefined && ctrl.measured !== null ? ` (observed: ${ctrl.measured})` : "";
    return `Not Configured (No SLA Claimed)${measured}`;
  }
  if (ctrl.status === "not_expected") {
    return `Not Expected (${ctrl.state || "skipped"})`;
  }
  if (key === "port_vlan_up") {
    return `Link: ${ctrl.link_state || ctrl.admin_state || ctrl.status}${ctrl.vlan_present === false ? " · VLAN missing" : ""}`;
  }
  if (key === "arp_nd_neighbor") {
    return `${ctrl.protocol || "ARP/ND"} ${ctrl.neighbor_ip || ""} (${ctrl.state || ctrl.status})`;
  }
  if (key === "mtu_check") {
    return `Measured ${ctrl.measured_mtu ?? "—"} / Min ${ctrl.threshold_mtu ?? "—"} bytes`;
  }
  if (key === "latency_ms") {
    return `${ctrl.measured_ms ?? "—"} ms (max ${ctrl.threshold_ms ?? "—"} ms)`;
  }
  if (key === "packet_loss_pct") {
    return `${ctrl.measured_pct ?? "—"}% (max ${ctrl.threshold_pct ?? "—"}%)`;
  }
  if (key === "bgp_session_state") {
    return `State: ${ctrl.state || "—"} · Peer AS${ctrl.peer_asn || 0}`;
  }
  if (key === "route_count") {
    const note = ctrl.policy_note ? ` — ${ctrl.policy_note}` : "";
    return `${ctrl.received_prefixes ?? 0} prefixes${note}`;
  }
  return ctrl.status || "—";
}

function QualityFamilyCard({ title, famData }) {
  if (!famData) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-500">
        {title}: No quality check telemetry recorded yet.
      </div>
    );
  }
  if (famData.enabled === false) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900">{title}</span>
          <StatusPill label="Not Assigned" cls="bg-slate-100 text-slate-600 border-slate-200" />
        </div>
        <p className="text-[11px] text-slate-500 mt-1.5">This address family is not configured on this subscription.</p>
      </div>
    );
  }

  const controls = famData.controls || {};
  const entries = Object.entries(controls);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70">
        <span className="text-xs font-bold text-slate-900">{title}</span>
        <StatusPill
          label={famData.passed ? "Passed" : "Attention Needed"}
          cls={famData.passed ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"}
          Icon={famData.passed ? CheckCircle2 : AlertTriangle}
        />
      </div>
      <div className="divide-y divide-slate-100">
        {entries.map(([key, ctrl]) => {
          const isUnset = ctrl?.status === "not_configured" || ctrl?.configured === false;
          const isPass = ctrl?.status === "pass";
          const isFail = ctrl?.status === "fail";
          return (
            <div key={key} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-slate-800">{QUALITY_CONTROL_LABELS[key] || key}</div>
                <div className="text-[11px] text-slate-500 break-words">{renderControlDetail(key, ctrl)}</div>
              </div>
              <div className="shrink-0">
                {isUnset ? (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    Not Configured (No SLA Claimed)
                  </span>
                ) : isPass ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Pass
                  </span>
                ) : isFail ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                    <XCircle className="h-3 w-3" /> Fail
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    {ctrl?.status || "Info"}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Peering Instructions & IPv4/IPv6 Quality Status Modal
 * -------------------------------------------------------------------------- */

function PeeringQualityModal({ open, onClose, subscription, tenantId }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [peering, setPeering] = useState(null);
  const [qualityRuns, setQualityRuns] = useState([]);
  const [vendorTab, setVendorTab] = useState("mikrotik");

  const loadData = useCallback(async () => {
    if (!subscription?.id) return;
    setLoading(true);
    setError("");
    try {
      const q = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : "";
      const [pRes, qRes] = await Promise.all([
        apiGet(`/commerce/subscriptions/${subscription.id}/peering-instructions${q}`),
        apiGet(`/commerce/subscriptions/${subscription.id}/quality-checks${q}`),
      ]);
      const pi = pRes?.peering_instructions || pRes || null;
      setPeering(pi);
      const runs = Array.isArray(qRes?.checks) ? qRes.checks : [];
      setQualityRuns(runs);
      const vendors = Object.keys(pi?.vendor_instructions || {});
      if (vendors.length > 0 && !vendors.includes(vendorTab)) {
        setVendorTab(vendors[0]);
      }
    } catch (err) {
      setError(err.message || "Failed to load peering instructions & quality checks.");
    } finally {
      setLoading(false);
    }
  }, [subscription?.id, tenantId, vendorTab]);

  useEffect(() => {
    if (open && subscription?.id) {
      loadData();
    }
  }, [open, subscription?.id, loadData]);

  if (!open || !subscription) return null;

  const latestRun = qualityRuns[0] || null;
  const latestChecks = latestRun?.checks || {};
  const vendors = Object.keys(peering?.vendor_instructions || {});
  const isSimulatedAdapter = latestChecks?.adapter_mode === "simulated";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Peering Instructions and Quality Status"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
              <Network className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Peering Instructions &amp; IPv4/IPv6 Quality Status
              </h3>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                SVC-{subscription.id} · AS{subscription.asn || peering?.asn || "—"} · {subscription.pop_name || peering?.pop_name || "Exchange PoP"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              aria-label="Refresh peering and quality checks"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close peering instructions modal"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
              <span>Loading peering connection card and quality telemetry...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>{error}</div>
            </div>
          ) : (
            <>
              {isSimulatedAdapter && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Simulated Network Adapter Telemetry — Values shown below are lab-simulated and do not reflect live switch hardware.</span>
                </div>
              )}

              {/* Connection Parameters Grid */}
              {peering && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">VLAN ID</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">{peering.vlan_id ?? "Pending"}</div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Switch Port</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5 truncate">{peering.port_name || "Pending"}</div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Speed / MTU</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                        {formatSpeedMbps(peering.speed_mbps)} · {peering.mtu || 1500}B
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Exchange ASN</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">AS{peering.ixp_asn || "—"}</div>
                    </div>
                  </div>

                  {/* Assigned IPs & Route Servers */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">IPv4 Peering Assignment</span>
                        <span className="text-[11px] font-mono text-slate-500">{peering.peering_lan_v4 || ""}</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                        <div>
                          <div className="text-[10px] text-slate-500">Assigned IPv4</div>
                          <div className="text-xs font-bold font-mono text-slate-900">{peering.assigned_ipv4 || "Not Assigned"}</div>
                        </div>
                        {peering.assigned_ipv4 && <CopyButton value={peering.assigned_ipv4} compact />}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">IPv4 Route Servers</div>
                        {(peering.route_servers?.ipv4 || []).map((rs) => (
                          <div key={rs.name + rs.ip} className="flex items-center justify-between text-xs font-mono text-slate-700 bg-slate-50/60 rounded-md px-2.5 py-1.5 border border-slate-100">
                            <span>{rs.name}: {rs.ip}</span>
                            <span className="text-[10px] text-slate-500">AS{rs.asn}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">IPv6 Peering Assignment</span>
                        <span className="text-[11px] font-mono text-slate-500">{peering.peering_lan_v6 || ""}</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-[10px] text-slate-500">Assigned IPv6</div>
                          <div className="text-xs font-bold font-mono text-slate-900 break-all">{peering.assigned_ipv6 || "Not Assigned"}</div>
                        </div>
                        {peering.assigned_ipv6 && <CopyButton value={peering.assigned_ipv6} compact />}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">IPv6 Route Servers</div>
                        {(peering.route_servers?.ipv6 || []).map((rs) => (
                          <div key={rs.name + rs.ip} className="flex items-center justify-between text-xs font-mono text-slate-700 bg-slate-50/60 rounded-md px-2.5 py-1.5 border border-slate-100">
                            <span className="truncate">{rs.name}: {rs.ip}</span>
                            <span className="text-[10px] text-slate-500 shrink-0 ml-2">AS{rs.asn}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quality Checks (Independent IPv4 & IPv6 + Single Linked NOC Ticket) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                      Independent IPv4 &amp; IPv6 Quality Checks
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {latestRun
                        ? `Last checked ${formatDateShort(latestRun.tested_at)} · Trigger: ${latestRun.trigger_source || "provisioning"}`
                        : "Quality verification runs automatically after port provisioning."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {latestRun && (
                      <StatusPill
                        label={latestRun.overall_passed ? "All Configured Checks Passed" : `Blame: ${latestRun.blame_assessment || "indeterminate"}`}
                        cls={latestRun.overall_passed ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"}
                        Icon={latestRun.overall_passed ? ShieldCheck : ShieldAlert}
                      />
                    )}
                    {latestRun?.ticket_id && (
                      <Link
                        to="/tickets"
                        className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        <span>Linked NOC Ticket #{latestRun.ticket_id}</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                </div>

                {latestRun ? (
                  <>
                    {Array.isArray(latestChecks.blame_evidence) && latestChecks.blame_evidence.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                        <div className="font-bold flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Diagnostic Evidence</span>
                        </div>
                        <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                          {latestChecks.blame_evidence.map((ev, i) => (
                            <li key={i}>{ev}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <QualityFamilyCard title="IPv4 Quality Status" famData={latestChecks.ipv4} />
                      <QualityFamilyCard title="IPv6 Quality Status" famData={latestChecks.ipv6} />
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                    No quality check runs have been recorded for this subscription yet. Once provisioning completes, IPv4 and IPv6 checks will appear independently here.
                  </div>
                )}
              </div>

              {/* Vendor Config Snippets */}
              {vendors.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Terminal className="h-3.5 w-3.5 text-slate-500 mr-1" />
                      {vendors.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setVendorTab(v)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase transition ${
                            vendorTab === v
                              ? "bg-slate-900 text-white"
                              : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <CopyButton value={peering.vendor_instructions[vendorTab]} label="Copy Config" compact />
                  </div>
                  <pre className="p-4 text-[11px] leading-relaxed font-mono bg-slate-950 text-slate-100 overflow-x-auto max-h-60">
                    {peering.vendor_instructions[vendorTab]}
                  </pre>
                </div>
              )}

              {/* Security Reminders */}
              {Array.isArray(peering?.security_reminders) && peering.security_reminders.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>Peering Security Requirements</span>
                  </div>
                  <ul className="list-disc pl-5 text-[11px] text-slate-600 space-y-1">
                    {peering.security_reminders.map((rem, idx) => (
                      <li key={idx}>{rem}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Official Embedded Checkout Modal
 * -------------------------------------------------------------------------- */

function EmbeddedCheckoutModal({
  open,
  onClose,
  order,
  invoice,
  tenant,
  lang,
  eligibleProviders,
  onPaymentRefreshed,
}) {
  const { toast } = useAlerts();
  const [selectedProvider, setSelectedProvider] = useState("");
  const [continentFilter, setContinentFilter] = useState("all");
  const [creatingSession, setCreatingSession] = useState(false);
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState("");
  const [checkingReturn, setCheckingReturn] = useState(false);
  const [returnStatus, setReturnStatus] = useState(null);

  const providers = useMemo(() => {
    const raw =
      Array.isArray(eligibleProviders) && eligibleProviders.length > 0
        ? eligibleProviders
        : computeClientEligibleProviders(tenant?.country_code, invoice?.currency || order?.currency || tenant?.default_currency);
    // Strict client-side safety guard: NEVER show hidden interface-only providers, NEVER show Stripe/PayPal for TR
    const cc = String(tenant?.country_code || "").trim().toUpperCase();
    return raw.filter((p) => {
      const pid = normalizeProviderId(p.provider_id);
      if (!pid || HIDDEN_INTERFACE_ONLY_PROVIDERS.has(pid)) return false;
      if (p.status === "interface_only" || p.selectable_in_checkout === false) return false;
      if (cc === "TR" && (pid === "stripe" || pid === "paypal")) return false;
      return true;
    });
  }, [eligibleProviders, tenant?.country_code, tenant?.default_currency, invoice?.currency, order?.currency]);

  const visibleContinentTabs = useMemo(() => {
    if (providers.length <= 4) return [];
    return CONTINENT_TABS.map((tab) => {
      const id = tab.id || tab.key;
      const label = tab.label || tab.name || id;
      const count = id === "all" ? providers.length : providers.filter((p) => matchesContinent(p, id)).length;
      return { id, label, count };
    }).filter((t) => t.id === "all" || t.count > 0);
  }, [providers]);

  const filteredProviders = useMemo(() => {
    if (continentFilter === "all" || visibleContinentTabs.length <= 1) return providers;
    return providers.filter((p) => matchesContinent(p, continentFilter));
  }, [providers, continentFilter, visibleContinentTabs.length]);

  useEffect(() => {
    if (!open) return;
    setSession(null);
    setSessionError("");
    setReturnStatus(null);
    setContinentFilter("all");
    if (providers.length > 0) {
      setSelectedProvider(providers[0].provider_id);
    } else {
      setSelectedProvider("");
    }
  }, [open, invoice?.id, order?.id, providers]);

  if (!open || !invoice) return null;

  const currency = invoice.currency || order?.currency || tenant?.default_currency || "EUR";
  const orderId = invoice.order_id || order?.id;
  const subtotalStr = invoice.subtotal_formatted || formatMinorCurrency(invoice.subtotal_minor, currency);
  const taxStr = invoice.tax_formatted || formatMinorCurrency(invoice.tax_minor, currency);
  const totalStr = invoice.total_formatted || formatMinorCurrency(invoice.total_minor ?? invoice.amount_minor, currency);
  const balanceStr = invoice.balance_formatted || formatMinorCurrency(invoice.balance_minor ?? invoice.total_minor ?? invoice.amount_minor, currency);

  const startSession = async (providerId) => {
    if (!providerId || !orderId) return;
    setCreatingSession(true);
    setSessionError("");
    setReturnStatus(null);
    try {
      const idempKey = `openix-inv-${invoice.id}-${providerId}-${Date.now()}`;
      const res = await apiSend("/commerce/checkout/session", "POST", {
        order_id: Number(orderId),
        invoice_id: Number(invoice.id),
        provider_id: providerId,
        customer_locale: lang || "en",
        idempotency_key: idempKey,
      });
      setSession(res);
    } catch (err) {
      setSession(null);
      setSessionError(err.message || "Unable to initialize official embedded checkout session.");
    } finally {
      setCreatingSession(false);
    }
  };

  const checkServerPaymentStatus = async () => {
    if (!session?.payment_uid) return;
    setCheckingReturn(true);
    try {
      const res = await apiGet(`/commerce/payments/return?payment_uid=${encodeURIComponent(session.payment_uid)}`);
      setReturnStatus(res);
      if (res?.verified) {
        toast({
          icon: "success",
          title: "Payment Verified by Server",
          text: "Authoritative payment confirmation received. Refreshing workspace...",
        });
        onPaymentRefreshed?.();
      } else {
        toast({
          icon: "info",
          title: "Awaiting Verified Server Notification",
          text: res?.message || "Payment is not yet confirmed by the provider webhook.",
        });
      }
    } catch (err) {
      toast({ icon: "error", title: "Status Check Failed", text: err.message });
    } finally {
      setCheckingReturn(false);
    }
  };

  const localeWarning = session?.locale_warning || session?.locale_fallback_warning || "";
  const cfg = session?.embedded_config || {};
  const mountMode = session?.ui_mode || cfg.mount_mode || "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Official Embedded Checkout"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Lock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Official Embedded Checkout
              </h3>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                {invoice.invoice_number || `INV-${invoice.id}`} · {order?.order_number || `ORD-${orderId}`} · Merchant Country: {tenant?.country_code || "EU"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close embedded checkout modal"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Order Summary & Amount Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-900">
                  {order?.snapshot?.name || `Order #${orderId}`}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {order?.snapshot?.sku ? `${order.snapshot.sku} · ` : ""}
                  {order?.pop_name ? `${order.pop_name} · ` : ""}
                  AS{order?.asn || invoice.asn || "—"}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Balance Due</div>
                <div className="text-lg font-extrabold font-mono text-slate-900">{balanceStr}</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-200 text-xs">
              <div>
                <span className="text-slate-500 block text-[10px]">Subtotal</span>
                <span className="font-mono font-semibold text-slate-800">{subtotalStr}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Tax</span>
                <span className="font-mono font-semibold text-slate-800">{taxStr}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-500 block text-[10px]">Invoice Total</span>
                <span className="font-mono font-bold text-slate-900">{totalStr}</span>
              </div>
            </div>
          </div>

          {/* Merchant-Country-Eligible Embedded Providers */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-900">
                Select Eligible Payment Provider ({tenant?.country_code || "EU"} / {currency})
              </label>
              <span className="text-[10px] text-slate-500">
                Filtered strictly by merchant entity &amp; currency
              </span>
            </div>
            {providers.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                No eligible payment providers are configured for this merchant country and currency. Please contact exchange billing.
              </div>
            ) : (
              <>
                {/* Compact Continent Filter Strip (shown only when >4 eligible providers; auto-hides empty continents) */}
                {providers.length > 4 && visibleContinentTabs.length > 1 && (
                  <div className="overflow-x-auto pb-1 -mx-1 px-1">
                    <div className="inline-flex items-center gap-1 min-w-max rounded-xl border border-slate-200 bg-slate-50/70 p-1">
                      {visibleContinentTabs.map((tab) => {
                        const active = continentFilter === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setContinentFilter(tab.id);
                              const nextList =
                                tab.id === "all"
                                  ? providers
                                  : providers.filter((p) => matchesContinent(p, tab.id));
                              if (
                                !session &&
                                nextList.length > 0 &&
                                !nextList.some(
                                  (p) => normalizeProviderId(p.provider_id) === normalizeProviderId(selectedProvider)
                                )
                              ) {
                                setSelectedProvider(nextList[0].provider_id);
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              active
                                ? "bg-sky-600 text-white shadow-sm"
                                : "text-slate-600 hover:bg-white hover:text-slate-900"
                            }`}
                          >
                            {tab.id === "all" && <Globe className="h-3 w-3 shrink-0" />}
                            <span>{tab.label}</span>
                            <span
                              className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                                active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-700"
                              }`}
                            >
                              {tab.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {filteredProviders.map((p) => {
                    const normId = normalizeProviderId(p.provider_id);
                    const active = normalizeProviderId(selectedProvider) === normId;
                    const meta = PAYMENT_PROVIDER_META?.[normId];
                    return (
                      <button
                        key={p.provider_id}
                        type="button"
                        onClick={() => {
                          setSelectedProvider(p.provider_id);
                          setSession(null);
                          setSessionError("");
                          setReturnStatus(null);
                        }}
                        aria-label={`Select ${p.display_name || meta?.name || p.provider_id}`}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-sky-500 bg-sky-50/70 ring-1 ring-sky-500/40"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <PaymentProviderLogo providerId={normId} size="sm" />
                          <div className="text-[11px] text-slate-500 truncate">
                            {p.description || meta?.tagline || p.ui_mode}
                          </div>
                        </div>
                        <span
                          className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                            active ? "border-sky-600 bg-sky-600 text-white" : "border-slate-300 bg-white"
                          }`}
                        >
                          {active && <Check className="h-2.5 w-2.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {selectedProvider && !session && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  disabled={creatingSession}
                  onClick={() => startSession(selectedProvider)}
                  aria-label="Initialize official embedded checkout session"
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {creatingSession ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                  <span>Initialize Official Embedded Checkout</span>
                </button>
              </div>
            )}
          </div>

          {/* Session Error */}
          {sessionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">Provider Session Unavailable</div>
                <div>{sessionError}</div>
              </div>
            </div>
          )}

          {/* Explicit Locale Fallback Notice */}
          {session && (localeWarning || session.locale_fallback_used) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <Globe className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
              <div className="space-y-0.5">
                <div className="font-bold">Payment Widget Language Fallback Notice</div>
                <div>
                  {localeWarning ||
                    `Requested UI locale '${session.customer_locale || lang}' is not natively supported by this provider widget. Official embedded component is rendered in '${session.provider_locale || "en"}'.`}
                </div>
              </div>
            </div>
          )}

          {/* Official Embedded Provider Mount Container (NEVER collects PAN/CVV, NEVER nests external URLs) */}
          {session && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-2.5">
                  <PaymentProviderLogo providerId={session.provider_id} size="sm" />
                  <span className="text-[11px] font-mono text-slate-600">{mountMode}</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill
                    label={(session.mode || "sandbox").toUpperCase()}
                    cls={session.mode === "live" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"}
                  />
                  <StatusPill
                    label={`Locale: ${session.provider_locale || "en"}`}
                    cls="bg-slate-100 text-slate-700 border-slate-200"
                  />
                </div>
              </div>

              <div className="p-4 space-y-4">
                {mountMode === "manual_bank_wire_instructions" ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-teal-200 bg-emerald-50/50 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">Direct Bank Wire / IBAN / SWIFT Instructions</span>
                        <span className="text-xs font-extrabold font-mono text-slate-900">
                          {cfg.amount_decimal} {cfg.currency || currency}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                          <div className="text-[10px] text-slate-500">Bank Name</div>
                          <div className="font-semibold text-slate-900 mt-0.5">{cfg.bank_name || "Configured Merchant Bank"}</div>
                        </div>
                        <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                          <div className="text-[10px] text-slate-500">Account Holder / Beneficiary</div>
                          <div className="font-semibold text-slate-900 mt-0.5">{cfg.account_holder || tenant?.legal_name || "—"}</div>
                        </div>
                        <div className="rounded-lg bg-white border border-slate-200 p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-500">IBAN</div>
                            <div className="font-mono font-bold text-slate-900 break-all mt-0.5">{cfg.iban || "—"}</div>
                          </div>
                          {cfg.iban && <CopyButton value={cfg.iban} compact />}
                        </div>
                        <div className="rounded-lg bg-white border border-slate-200 p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] text-slate-500">SWIFT / BIC</div>
                            <div className="font-mono font-bold text-slate-900 mt-0.5">{cfg.swift_bic || "—"}</div>
                          </div>
                          {cfg.swift_bic && <CopyButton value={cfg.swift_bic} compact />}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Mandatory Wire Reference Code</div>
                          <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">{cfg.reference_code || session.provider_session_id}</div>
                        </div>
                        <CopyButton value={cfg.reference_code || session.provider_session_id} label="Copy Reference" />
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {cfg.instructions || "Include the exact reference code in your wire transfer memo. Service activates strictly after Finance Admin reconciliation."}
                      </p>
                    </div>
                  </div>
                ) : (() => {
                  const normSessionProvider = normalizeProviderId(session.provider_id);
                  const sessionMeta = PAYMENT_PROVIDER_META?.[normSessionProvider];
                  const providerLabel = sessionMeta?.name || session.provider_id;
                  const embeddedTokenFields = [
                    { key: "session_token", label: "Session Token", value: cfg.session_token },
                    { key: "client_token", label: "Client Token", value: cfg.client_token },
                    { key: "snap_token", label: "Snap Token", value: cfg.snap_token },
                    { key: "preference_id", label: "Preference ID", value: cfg.preference_id },
                    { key: "checkout_form_token", label: "Checkout Form Token", value: cfg.checkout_form_token },
                    { key: "merchant_oid", label: "Merchant OID", value: cfg.merchant_oid },
                    { key: "conversation_id", label: "Conversation ID", value: cfg.conversation_id },
                    { key: "access_code", label: "Access Code", value: cfg.access_code },
                    { key: "txn_token", label: "Transaction Token", value: cfg.txn_token },
                    { key: "payment_key", label: "Payment Key", value: cfg.payment_key },
                  ].filter((item) => item.value !== undefined && item.value !== null && String(item.value).trim() !== "");

                  const isIframeAdapter =
                    String(mountMode || "").toLowerCase().includes("iframe") ||
                    Boolean(cfg.iframe_src);
                  const canMountLiveIframe =
                    isIframeAdapter &&
                    session.mode === "live" &&
                    Boolean(cfg.iframe_src) &&
                    !cfg.is_simulated &&
                    !String(cfg.token || "").startsWith("paytr_tok_");

                  return (
                    <div className="space-y-3">
                      {/* Official Provider Embedded Mount Surface (No raw PAN/CVV fields, No nested outer iframe) */}
                      <div
                        id={cfg.container_id || `openix-embedded-mount-${normSessionProvider || session.provider_id}`}
                        data-mount-mode={mountMode}
                        data-provider-id={normSessionProvider || session.provider_id}
                        className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                            <span className="text-xs font-bold text-slate-900">
                              Official Provider-Hosted Embedded Mount ({mountMode})
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500">
                            outer_iframe: false · Zero PAN/CVV on OpenIX
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                          <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                            <span className="text-slate-400 block text-[10px]">Payment UID</span>
                            <span className="text-slate-800 break-all">{session.payment_uid}</span>
                          </div>
                          <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                            <span className="text-slate-400 block text-[10px]">Provider Session ID</span>
                            <span className="text-slate-800 break-all">{session.provider_session_id}</span>
                          </div>
                          {cfg.sdk_url && (
                            <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 sm:col-span-2">
                              <span className="text-slate-400 block text-[10px]">Official Provider SDK</span>
                              <span className="text-slate-700 break-all">{cfg.sdk_url}</span>
                            </div>
                          )}
                          {cfg.package && (
                            <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 sm:col-span-2">
                              <span className="text-slate-400 block text-[10px]">Official Embedded Package</span>
                              <span className="text-slate-700">
                                {cfg.package}
                                {cfg.environment ? ` (${cfg.environment})` : ""} · 3DS2 Native
                              </span>
                            </div>
                          )}
                          {cfg.iframe_src && (
                            <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 sm:col-span-2">
                              <span className="text-slate-400 block text-[10px]">
                                Official Direct iFrame Target ({providerLabel})
                              </span>
                              <span className="text-slate-700 break-all">{cfg.iframe_src}</span>
                            </div>
                          )}
                          {embeddedTokenFields.map((tf) => (
                            <div key={tf.key} className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                              <span className="text-slate-400 block text-[10px]">{tf.label}</span>
                              <span className="text-slate-700 break-all">{String(tf.value)}</span>
                            </div>
                          ))}
                        </div>

                        {canMountLiveIframe && (
                          <iframe
                            title={`${providerLabel} Official Embedded Payment iFrame`}
                            src={cfg.iframe_src}
                            className="logo-preview-light w-full min-h-[420px] rounded-lg border border-slate-200 bg-white"
                            frameBorder="0"
                            scrolling="yes"
                          />
                        )}

                        {session.mode !== "live" && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            Sandbox / Test Mode session initialized. Card input is strictly isolated to the official {providerLabel} SDK/component; OpenIX never renders or transmits raw PAN/CVV fields.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={checkServerPaymentStatus}
                          disabled={checkingReturn}
                          aria-label="Verify payment status with OpenIX server"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {checkingReturn ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                          <span>Verify Authoritative Server Status</span>
                        </button>

                        {returnStatus && (
                          <StatusPill
                            label={returnStatus.verified ? "Verified Paid" : `State: ${returnStatus.display_state || "pending_verification"}`}
                            cls={returnStatus.verified ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"}
                            Icon={returnStatus.verified ? CheckCircle2 : Clock}
                          />
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Mandatory Authoritative Server Notification Disclaimer */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-900 flex items-start gap-2.5">
            <Shield className="h-4 w-4 shrink-0 mt-0.5 text-sky-700" />
            <div>
              <strong>Authoritative Settlement Policy:</strong> Payment confirmation is finalized strictly via verified server notification — returning from 3DS alone does not activate ports.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Order / Request Quote Modal
 * -------------------------------------------------------------------------- */

function OrderOrQuoteModal({ open, onClose, product, asns, contractApproved, tenantId, onSuccess }) {
  const { toast, swal } = useAlerts();
  const isQuote = product?.pricing_model === "quote";
  const isTrial = product?.pricing_model === "trial";
  const isFree = product?.pricing_model === "free";

  const [asn, setAsn] = useState("");
  const [popName, setPopName] = useState("");
  const [vlanId, setVlanId] = useState("");
  const [ipv4, setIpv4] = useState("");
  const [ipv6, setIpv6] = useState("");
  const [switchPort, setSwitchPort] = useState("");
  const [commitmentMonths, setCommitmentMonths] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !product) return;
    setAsn(asns.length > 0 ? String(asns[0]) : "");
    setPopName(product.pop_name || "");
    setVlanId("");
    setIpv4("");
    setIpv6("");
    setSwitchPort("");
    setCommitmentMonths(String(product.commitment_months ?? 0));
    setNotes("");
  }, [open, product, asns]);

  if (!open || !product) return null;

  const setupMinor = isFree || isTrial ? 0 : Number(product.setup_fee_minor || 0);
  const recMinor = isFree || isTrial ? 0 : Number(product.recurring_fee_minor || 0);
  const taxBps = isFree || isTrial ? 0 : Number(product.tax_rate_bps || 0);
  const subMinor = setupMinor + recMinor;
  const taxMinor = Math.round((setupMinor * taxBps) / 10000) + Math.round((recMinor * taxBps) / 10000);
  const totalMinor = subMinor + taxMinor;
  const cur = product.currency || "EUR";

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanAsn = Number(String(asn).replace(/[^0-9]/g, ""));
    if (isTrial && (!cleanAsn || cleanAsn < 1)) {
      toast({ icon: "warning", title: "ASN Required", text: "A valid ASN is required to claim a trial (limit: 1 per ASN)." });
      return;
    }

    setSubmitting(true);
    try {
      if (isQuote) {
        const res = await apiSend("/commerce/quotes", "POST", {
          tenant_id: tenantId || undefined,
          product_id: Number(product.id),
          asn: cleanAsn > 0 ? cleanAsn : undefined,
          commitment_months: commitmentMonths !== "" ? Number(commitmentMonths) : undefined,
          notes: notes.trim(),
        });
        toast({
          icon: "success",
          title: "Quote Request Submitted",
          text: `Quote ${res?.quote?.quote_number || ""} has been sent to exchange administration.`,
        });
        onSuccess("quotes", res);
      } else {
        const res = await apiSend("/commerce/orders", "POST", {
          tenant_id: tenantId || undefined,
          product_id: Number(product.id),
          asn: cleanAsn > 0 ? cleanAsn : undefined,
          pop_name: popName.trim(),
          vlan_id: vlanId.trim() ? Number(vlanId) : undefined,
          ipv4_address: ipv4.trim(),
          ipv6_address: ipv6.trim(),
          switch_port: switchPort.trim(),
          trial_auto_upgrade_consent: false,
        });
        toast({
          icon: "success",
          title: isTrial ? "Trial Order Created" : "Order Created",
          text: `Order ${res?.order?.order_number || ""} created (Status: ${res?.order?.order_status || "queued"}).`,
        });
        onSuccess("orders", res);
      }
      onClose();
    } catch (err) {
      swal({
        icon: "error",
        title: isQuote ? "Quote Request Failed" : "Order Submission Failed",
        text: err.message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isQuote ? "Request Custom Quote" : "Place Service Order"}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/80">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {isQuote ? "Request Custom Quote" : isTrial ? "Start Trial Service Order" : isFree ? "Request Free Exchange Service" : "Place Service Order"}
            </h3>
            <p className="text-[11px] text-slate-500 font-mono truncate">
              {product.sku} · {product.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order modal"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Technical Summary Strip */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900">{product.name}</span>
              <span className="font-mono text-[11px] text-slate-600">
                {product.pop_name || "Exchange PoP"} · {ACCESS_TYPE_LABELS[product.access_type] || product.access_type}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                <span className="text-slate-500 block">Physical Port Speed</span>
                <span className="font-mono font-bold text-slate-900">{formatSpeedMbps(product.physical_port_speed_mbps)}</span>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                <span className="text-slate-500 block">Service Rate Limit / Capacity</span>
                <span className="font-mono font-bold text-slate-900">{formatSpeedMbps(product.service_rate_limit_mbps)}</span>
              </div>
            </div>
            {product.speed_display_note && (
              <div className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1.5">
                {product.speed_display_note}
              </div>
            )}
          </div>

          {/* ASN Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Verified ASN {isTrial ? "*" : ""}
            </label>
            {asns.length > 0 ? (
              <select
                value={asn}
                onChange={(e) => setAsn(e.target.value)}
                required={isTrial}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
              >
                {asns.map((a) => (
                  <option key={a} value={String(a)}>
                    AS{a}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                min="1"
                value={asn}
                onChange={(e) => setAsn(e.target.value)}
                placeholder="e.g. 64512"
                required={isTrial}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
              />
            )}
          </div>

          {isQuote ? (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Preferred Commitment Term (Months)
                </label>
                <input
                  type="number"
                  min="0"
                  max="120"
                  value={commitmentMonths}
                  onChange={(e) => setCommitmentMonths(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Technical Requirements &amp; Commercial Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferred PoP rack/cabinet, optical transceiver type (LR4/LR10), LAG requirements, or desired turn-up date..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </>
          ) : (
            <>
              {/* Optional Technical Preferences */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">Requested VLAN ID (optional)</label>
                  <input
                    type="number"
                    min="1"
                    max="4094"
                    value={vlanId}
                    onChange={(e) => setVlanId(e.target.value)}
                    placeholder="Auto-assign if blank"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">Preferred Switch Port (optional)</label>
                  <input
                    type="text"
                    value={switchPort}
                    onChange={(e) => setSwitchPort(e.target.value)}
                    placeholder="Auto-assign if blank"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">Requested IPv4 (optional)</label>
                  <input
                    type="text"
                    value={ipv4}
                    onChange={(e) => setIpv4(e.target.value)}
                    placeholder="Auto-assign from pool"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-700">Requested IPv6 (optional)</label>
                  <input
                    type="text"
                    value={ipv6}
                    onChange={(e) => setIpv6(e.target.value)}
                    placeholder="Auto-assign from pool"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
              </div>

              {/* Transparent Commercial Summary */}
              {isTrial ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-1.5 text-xs text-indigo-900">
                  <div className="font-bold flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    <span>{product.trial_days || 30}-Day Trial Terms</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    <strong>No credit card required · Will NOT auto-upgrade to paid without explicit consent.</strong> Strictly limited to 1 trial per ASN. The trial clock starts only upon verified service delivery.
                  </p>
                </div>
              ) : isFree ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                  <strong>€0 / Free — Contract &amp; Inventory Still Required.</strong> No payment invoice will be issued, but approved Interconnection Agreement and stock/port reservation still apply.
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">One-Time Setup Fee</span>
                    <span className="font-mono font-semibold text-slate-900">{formatMinorCurrency(setupMinor, cur)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Recurring ({BILLING_CYCLE_LABELS[product.billing_cycle] || product.billing_cycle})
                    </span>
                    <span className="font-mono font-semibold text-slate-900">{formatMinorCurrency(recMinor, cur)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Tax ({formatTaxBps(taxBps)})</span>
                    <span className="font-mono font-semibold text-slate-900">{formatMinorCurrency(taxMinor, cur)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-slate-900">
                    <span>Estimated Initial Total (Due in {product.due_days || 14}d)</span>
                    <span className="font-mono">{formatMinorCurrency(totalMinor, cur)}</span>
                  </div>
                </div>
              )}

              {/* Contract Pre-Check Notice */}
              {product.requires_contract && !contractApproved && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900 flex items-start gap-2">
                  <FileText className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    Your Interconnection Agreement is not yet approved. You can still submit this order now; it will be placed in <strong>Pending Contract</strong> state until verified via{" "}
                    <Link to="/contracts" className="underline font-bold">
                      Contracts
                    </Link>
                    .
                  </div>
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isQuote ? "Submit Quote Request" : isTrial ? "Confirm Trial Order" : "Confirm Order"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Main Unified Member Commerce, Billing & Provisioning Screen
 * -------------------------------------------------------------------------- */

export default function CommerceStorePage() {
  const { me } = useOutletContext() || {};
  const { t, lang } = useI18n();
  const { swal, toast } = useAlerts();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusData, setStatusData] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [orders, setOrders] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [contractStatus, setContractStatus] = useState({ asn: 0, approved: false });
  const [verifiedAsns, setVerifiedAsns] = useState([]);
  const [eligibleProviders, setEligibleProviders] = useState([]);

  // Router MCP Access state
  const [mcpGrants, setMcpGrants] = useState([]);
  const [mcpTemplates, setMcpTemplates] = useState([]);
  const [mcpForm, setMcpForm] = useState({
    asn: "",
    device_fingerprint: "",
    scope: "read_only",
    allowed_templates: [],
    ttl_hours: 24,
  });
  const [mcpSubmitting, setMcpSubmitting] = useState(false);

  // Navigation & Filters
  const [activeTab, setActiveTab] = useState("catalog");
  const [typeFilter, setTypeFilter] = useState("all");
  const [popFilter, setPopFilter] = useState("all");
  const [pricingFilter, setPricingFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Action busy trackers
  const [busyActionId, setBusyActionId] = useState("");
  const [pdfBusyId, setPdfBusyId] = useState("");

  // Modals
  const [orderModalProduct, setOrderModalProduct] = useState(null);
  const [checkoutTarget, setCheckoutTarget] = useState(null); // { order, invoice }
  const [peeringModalSub, setPeeringModalSub] = useState(null);

  const activeTenant = statusData?.active_tenant || null;
  const tenantId = activeTenant?.id || 1;

  // Close topmost modal on ESC
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (checkoutTarget) {
        setCheckoutTarget(null);
      } else if (peeringModalSub) {
        setPeeringModalSub(null);
      } else if (orderModalProduct) {
        setOrderModalProduct(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [checkoutTarget, peeringModalSub, orderModalProduct]);

  const loadAll = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const st = await apiGet("/commerce/status");
        setStatusData(st);

        if (st && st.commerce_enabled === false) {
          setLoading(false);
          setRefreshing(false);
          return;
        }

        const tid = st?.active_tenant?.id;
        const tidQuery = tid ? `tenant_id=${encodeURIComponent(tid)}` : "";

        const [catRes, ordRes, qRes, invRes, grantRes, contractRes] = await Promise.all([
          apiGet(`/commerce/catalog?include_unavailable=true${tidQuery ? `&${tidQuery}` : ""}`).catch(() => ({ products: [] })),
          apiGet(`/commerce/orders${tidQuery ? `?${tidQuery}` : ""}`).catch(() => ({})),
          apiGet(`/commerce/quotes${tidQuery ? `?${tidQuery}` : ""}`).catch(() => ({ quotes: [] })),
          apiGet(`/commerce/invoices${tidQuery ? `?${tidQuery}` : ""}`).catch(() => ({ invoices: [] })),
          apiGet(`/commerce/mcp-v2/router-grants${tidQuery ? `?${tidQuery}` : ""}`).catch(() => ({ grants: [], allowed_template_catalog: [] })),
          apiGet("/contracts/status").catch(() => null),
        ]);

        const items = Array.isArray(catRes?.products)
          ? catRes.products
          : Array.isArray(catRes?.items)
          ? catRes.items
          : [];
        setCatalog(items);

        const wsOrders = Array.isArray(ordRes?.orders) ? ordRes.orders : [];
        const wsQuotes = Array.isArray(qRes?.quotes) && qRes.quotes.length > 0
          ? qRes.quotes
          : Array.isArray(ordRes?.quotes)
          ? ordRes.quotes
          : [];
        const wsInvoices = Array.isArray(invRes?.invoices) && invRes.invoices.length > 0
          ? invRes.invoices
          : Array.isArray(ordRes?.invoices)
          ? ordRes.invoices
          : [];
        const wsPayments = Array.isArray(ordRes?.payments) ? ordRes.payments : [];
        const wsSubs = Array.isArray(ordRes?.subscriptions) ? ordRes.subscriptions : [];

        setOrders(wsOrders);
        setQuotes(wsQuotes);
        setInvoices(wsInvoices);
        setPayments(wsPayments);
        setSubscriptions(wsSubs);
        setContractStatus(ordRes?.contract_status || { asn: 0, approved: false });

        setMcpGrants(Array.isArray(grantRes?.grants) ? grantRes.grants : []);
        setMcpTemplates(Array.isArray(grantRes?.allowed_template_catalog) ? grantRes.allowed_template_catalog : []);

        // Resolve verified ASNs from outlet context + contract status + workspace
        const asnSet = new Set();
        if (me?.active_asn) asnSet.add(Number(me.active_asn));
        if (Array.isArray(me?.asns)) me.asns.forEach((a) => Number(a) > 0 && asnSet.add(Number(a)));
        if (contractRes?.active_asn) asnSet.add(Number(contractRes.active_asn));
        if (Array.isArray(contractRes?.asns)) contractRes.asns.forEach((a) => Number(a) > 0 && asnSet.add(Number(a)));
        if (ordRes?.contract_status?.asn) asnSet.add(Number(ordRes.contract_status.asn));
        const asnList = Array.from(asnSet).filter((n) => Number.isFinite(n) && n > 0);
        setVerifiedAsns(asnList);
        setMcpForm((prev) => (prev.asn ? prev : { ...prev, asn: asnList[0] ? String(asnList[0]) : "" }));

        // Resolve eligible providers (status/orders payload -> admin endpoint if finance admin -> client country matrix)
        if (Array.isArray(st?.eligible_providers) && st.eligible_providers.length > 0) {
          setEligibleProviders(st.eligible_providers);
        } else if (Array.isArray(ordRes?.eligible_providers) && ordRes.eligible_providers.length > 0) {
          setEligibleProviders(ordRes.eligible_providers);
        } else if (me?.role === "admin" || me?.role === "superadmin" || me?.role === "finance") {
          const eligRes = await apiGet(`/admin/commerce/payments/eligible?tenant_id=${encodeURIComponent(tid || 1)}`).catch(() => null);
          if (Array.isArray(eligRes?.eligible_providers)) {
            setEligibleProviders(eligRes.eligible_providers);
          }
        }
      } catch (err) {
        toast({ icon: "error", title: "Failed to Load Commerce Store", text: err.message });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [me?.active_asn, me?.asns, me?.role, toast]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  // Derived indexes for instant cross-linking
  const invoicesByOrderId = useMemo(() => {
    const map = new Map();
    invoices.forEach((inv) => {
      if (inv.order_id && !map.has(inv.order_id)) map.set(inv.order_id, inv);
    });
    return map;
  }, [invoices]);

  const paymentsByInvoiceId = useMemo(() => {
    const map = new Map();
    payments.forEach((p) => {
      const key = p.invoice_id;
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    });
    return map;
  }, [payments]);

  const subsByOrderId = useMemo(() => {
    const map = new Map();
    subscriptions.forEach((s) => {
      if (s.order_id && !map.has(s.order_id)) map.set(s.order_id, s);
    });
    return map;
  }, [subscriptions]);

  const ordersById = useMemo(() => {
    const map = new Map();
    orders.forEach((o) => map.set(o.id, o));
    return map;
  }, [orders]);

  const availablePops = useMemo(() => {
    const pops = new Set();
    catalog.forEach((p) => {
      if (p.pop_name && p.pop_name.trim()) pops.add(p.pop_name.trim());
    });
    return Array.from(pops).sort();
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((p) => {
      if (typeFilter !== "all" && p.product_type !== typeFilter) return false;
      if (popFilter !== "all" && (p.pop_name || "").trim() !== popFilter) return false;
      if (pricingFilter !== "all" && p.pricing_model !== pricingFilter) return false;
      if (q) {
        const hay = `${p.name || ""} ${p.sku || ""} ${p.description || ""} ${p.pop_name || ""} ${p.speed_display_note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalog, typeFilter, popFilter, pricingFilter, searchQuery]);

  const isSimulatedMode = useMemo(() => {
    if (statusData?.demo_mode) return true;
    if (activeTenant?.slug === "demo-ix-eu") return true;
    return catalog.some((p) => p?.meta?.simulated === true);
  }, [statusData?.demo_mode, activeTenant?.slug, catalog]);

  // Action Handlers
  const handleVerifyContract = async (order) => {
    setBusyActionId(`verify-${order.id}`);
    try {
      const res = await apiSend(`/commerce/orders/${order.id}/verify-contract`, "POST");
      toast({
        icon: "success",
        title: "Signed Contract Verified",
        text: `Order ${order.order_number} moved to ${res?.order?.order_status || "next stage"}.`,
      });
      await loadAll(true);
    } catch (err) {
      swal({
        icon: "warning",
        title: "Contract Verification Pending",
        text: err.message,
      });
    } finally {
      setBusyActionId("");
    }
  };

  const handleCancelOrder = async (order) => {
    const ok = await swal({
      icon: "warning",
      title: `Cancel Order ${order.order_number}?`,
      text: "Any reserved stock, VLAN, IP address, or port holds will be released immediately, and unpaid invoices will be voided.",
      confirmText: "Cancel Order",
      cancelText: "Keep Order",
    });
    if (!ok) return;
    setBusyActionId(`cancel-${order.id}`);
    try {
      await apiSend(`/commerce/orders/${order.id}/cancel`, "POST");
      toast({ icon: "success", title: "Order Cancelled", text: `Order ${order.order_number} has been cancelled.` });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Cancellation Failed", text: err.message });
    } finally {
      setBusyActionId("");
    }
  };

  const handleAcceptQuote = async (quote) => {
    const ok = await swal({
      icon: "info",
      title: `Accept Quote ${quote.quote_number}?`,
      text: `This converts Quote ${quote.quote_number} (Price v${quote.price_version}) into an immutable order with locked pricing.`,
      confirmText: "Accept & Convert to Order",
      cancelText: "Not Now",
    });
    if (!ok) return;
    setBusyActionId(`accept-q-${quote.id}`);
    try {
      const res = await apiSend(`/commerce/quotes/${quote.id}/accept`, "POST", {});
      toast({
        icon: "success",
        title: "Quote Converted to Order",
        text: `Order ${res?.order?.order_number || ""} has been created.`,
      });
      await loadAll(true);
      setActiveTab("orders");
    } catch (err) {
      swal({ icon: "error", title: "Could Not Accept Quote", text: err.message });
    } finally {
      setBusyActionId("");
    }
  };

  const handleDownloadInvoicePdf = async (inv) => {
    setPdfBusyId(`inv-${inv.id}`);
    try {
      await fetchAuthenticatedPdfBlob(
        `/api/v1/commerce/invoices/${inv.id}/pdf`,
        `${inv.invoice_number || `INV-${inv.id}`}-internal-billing-document.pdf`,
        "download"
      );
      toast({ icon: "success", title: "Internal Invoice PDF Downloaded", text: `${inv.invoice_number} (Internal Billing Document)` });
    } catch (err) {
      swal({ icon: "error", title: "Invoice PDF Failed", text: err.message });
    } finally {
      setPdfBusyId("");
    }
  };

  const handleDownloadReceiptPdf = async (payment) => {
    setPdfBusyId(`pay-${payment.id}`);
    try {
      await fetchAuthenticatedPdfBlob(
        `/api/v1/commerce/payments/${payment.id}/receipt-pdf`,
        `Payment-Receipt-${payment.id}.pdf`,
        "download"
      );
      toast({ icon: "success", title: "Payment Receipt PDF Downloaded", text: `Receipt #${payment.id} downloaded.` });
    } catch (err) {
      swal({ icon: "error", title: "Receipt PDF Failed", text: err.message });
    } finally {
      setPdfBusyId("");
    }
  };

  const handleCreateRouterGrant = async (e) => {
    e.preventDefault();
    const cleanAsn = Number(String(mcpForm.asn).replace(/[^0-9]/g, ""));
    if (!cleanAsn || cleanAsn < 1) {
      toast({ icon: "warning", title: "ASN Required", text: "Please select or enter your verified ASN." });
      return;
    }
    if (!mcpForm.device_fingerprint.trim() || mcpForm.device_fingerprint.trim().length < 3) {
      toast({ icon: "warning", title: "Device Fingerprint Required", text: "Enter your verified router device fingerprint (min 3 characters)." });
      return;
    }
    if (mcpForm.scope === "narrow_template_write" && mcpForm.allowed_templates.length === 0) {
      toast({ icon: "warning", title: "Select Allowed Templates", text: "Choose at least one template for narrow_template_write scope." });
      return;
    }

    // Resolve member_id from known member/order/subscription context (fallback 0)
    const matchedSub = subscriptions.find((s) => Number(s.asn) === cleanAsn && s.member_id);
    const matchedOrd = orders.find((o) => Number(o.asn) === cleanAsn && o.member_id);
    const resolvedMemberId = Number(me?.member_id || matchedSub?.member_id || matchedOrd?.member_id || 0);

    setMcpSubmitting(true);
    try {
      await apiSend("/commerce/mcp-v2/router-grants", "POST", {
        tenant_id: tenantId,
        member_id: resolvedMemberId,
        asn: cleanAsn,
        device_fingerprint: mcpForm.device_fingerprint.trim(),
        verified: true,
        scope: mcpForm.scope,
        allowed_templates: mcpForm.scope === "narrow_template_write" ? mcpForm.allowed_templates : [],
        ttl_hours: Number(mcpForm.ttl_hours || 24),
      });
      toast({
        icon: "success",
        title: "Router MCP Consent Granted",
        text: `Time-bounded ${mcpForm.scope} access granted for AS${cleanAsn}.`,
      });
      setMcpForm((prev) => ({ ...prev, device_fingerprint: "", allowed_templates: [] }));
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Could Not Grant Access", text: err.message });
    } finally {
      setMcpSubmitting(false);
    }
  };

  const handleRevokeRouterGrant = async (grant) => {
    const ok = await swal({
      icon: "warning",
      title: "Revoke Router MCP Access?",
      text: `Immediately revoke ${grant.scope} access for device fingerprint "${grant.device_fingerprint}" (AS${grant.asn})?`,
      confirmText: "Revoke Now",
      cancelText: "Keep Grant",
    });
    if (!ok) return;
    setBusyActionId(`revoke-grant-${grant.id}`);
    try {
      await apiSend(`/commerce/mcp-v2/router-grants/${grant.id}/revoke`, "POST");
      toast({ icon: "success", title: "Router Grant Revoked", text: `Grant #${grant.id} has been revoked.` });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Revocation Failed", text: err.message });
    } finally {
      setBusyActionId("");
    }
  };

  const toggleMcpTemplate = (tpl) => {
    setMcpForm((prev) => {
      const exists = prev.allowed_templates.includes(tpl);
      return {
        ...prev,
        allowed_templates: exists
          ? prev.allowed_templates.filter((x) => x !== tpl)
          : [...prev.allowed_templates, tpl],
      };
    });
  };

  /* ------------------------------------------------------------------------
   * Loading & Disabled Module States
   * ------------------------------------------------------------------------ */

  if (loading) {
    return (
      <div className="p-6 max-w-7xl mx-auto">
        <div className="rounded-2xl border border-slate-200 bg-white p-12 flex flex-col items-center justify-center gap-3 text-xs text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
          <span>{t("common.loading")}</span>
        </div>
      </div>
    );
  }

  if (statusData && statusData.commerce_enabled === false) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-4 shadow-sm">
          <div className="mx-auto h-14 w-14 rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 flex items-center justify-center">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h1 className="text-lg font-extrabold text-slate-900">Store &amp; Billing Module Disabled</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              The self-service port ordering, quoting, and billing storefront is currently disabled by exchange administration. Existing interconnection services, looking glass, and NOC support tickets continue operating normally.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <span>Return to Overview</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/tickets"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Ticket className="h-3.5 w-3.5" />
              <span>Contact Exchange NOC</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Summary Counts
  const activeOrdersCount = orders.filter((o) => o.order_status !== "cancelled").length;
  const openQuotesCount = quotes.filter((q) => q.status === "sent" || q.status === "draft").length;
  const unpaidInvoicesCount = invoices.filter((i) => i.status === "open" || i.status === "overdue").length;
  const activeGrantsCount = mcpGrants.filter((g) => !g.revoked_at).length;

  const tabs = [
    { id: "catalog", label: "Catalog", count: catalog.length, Icon: ShoppingBag },
    { id: "orders", label: "My Orders & Port Status", count: orders.length, Icon: Server },
    { id: "quotes", label: "Quotes", count: quotes.length, Icon: FileText },
    { id: "invoices", label: "Invoices & Payments", count: invoices.length, Icon: Receipt },
    { id: "mcp", label: "Router MCP Access", count: activeGrantsCount, Icon: Router },
  ];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              {t("Store, Billing & Port Provisioning")}
            </h1>
            {activeTenant && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                <Building2 className="h-3 w-3 text-slate-500" />
                <span>{activeTenant.legal_name || activeTenant.slug}</span>
                <span className="text-slate-400">·</span>
                <span className="font-mono">{activeTenant.country_code} / {activeTenant.default_currency}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Order IX ports, VLANs, capacity upgrades, or IP transit; complete official embedded checkout; inspect live port provisioning and IPv4/IPv6 quality verification.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/contracts"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileCheck2 className={`h-3.5 w-3.5 ${contractStatus.approved ? "text-emerald-600" : "text-amber-600"}`} />
            <span>{contractStatus.approved ? "Contract Approved" : "Contracts"}</span>
          </Link>
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            aria-label="Refresh commerce workspace"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Simulated Network / Demo Mode Subtle Amber Banner */}
      {isSimulatedMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start sm:items-center gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5 sm:mt-0" />
          <span className="font-medium">
            Simulated Network &amp; Demo Mode Active — No live switches, live BGP sessions, or real payments are charged.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Active / Open Orders</div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{activeOrdersCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{subscriptions.length} provisioned subscription(s)</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Open Quotes</div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{openQuotesCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Immutable price-versioned offers</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Unpaid Invoices</div>
          <div className={`text-2xl font-extrabold font-mono mt-1 ${unpaidInvoicesCount > 0 ? "text-amber-700" : "text-emerald-700"}`}>
            {unpaidInvoicesCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">{payments.length} recorded payment(s)</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Interconnection Agreement</div>
          <div className="mt-1.5">
            <StatusPill
              label={contractStatus.approved ? "Approved & Ready" : "Verification Needed"}
              cls={contractStatus.approved ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"}
              Icon={contractStatus.approved ? CheckCircle2 : Clock}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono">
            {contractStatus.asn ? `Primary AS${contractStatus.asn}` : verifiedAsns[0] ? `AS${verifiedAsns[0]}` : "No ASN bound"}
          </div>
        </div>
      </div>

      {/* Unified Workspace Sub-Tabs */}
      <div
        role="tablist"
        aria-label="Commerce Workspace Sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-t-xl px-3.5 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition ${
                active
                  ? "border-sky-600 text-sky-700 bg-sky-50/50"
                  : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono ${
                  active ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-600"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ====================================================================
       * TAB 1: CATALOG
       * ==================================================================== */}
      {activeTab === "catalog" && (
        <div className="space-y-4">
          {/* Filters Toolbar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              {/* Product Type Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                {PRODUCT_TYPES.map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => setTypeFilter(pt.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      typeFilter === pt.id
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                {/* PoP Filter */}
                <select
                  aria-label="Filter by PoP"
                  value={popFilter}
                  onChange={(e) => setPopFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All PoPs</option>
                  {availablePops.map((pop) => (
                    <option key={pop} value={pop}>
                      {pop}
                    </option>
                  ))}
                </select>

                {/* Pricing Model Filter */}
                <select
                  aria-label="Filter by Pricing Model"
                  value={pricingFilter}
                  onChange={(e) => setPricingFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {PRICING_MODELS.map((pm) => (
                    <option key={pm.id} value={pm.id}>
                      Pricing: {pm.label}
                    </option>
                  ))}
                </select>

                {/* Search */}
                <div className="relative flex-1 sm:flex-initial sm:w-52">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search SKU, speed, PoP..."
                    className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Product Grid */}
          {filteredCatalog.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <Package className="h-8 w-8 mx-auto text-slate-400" />
              <div className="text-sm font-bold text-slate-800">No Matching Catalog Services</div>
              <p className="text-xs text-slate-500">
                Try clearing your product type, PoP, or pricing model filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredCatalog.map((prod) => {
                const pmodel = prod.pricing_model || "fixed";
                const isOutOfStock = prod.stock_total === 0 || (prod.available_stock !== null && prod.available_stock !== undefined && prod.available_stock <= 0);
                const isUnsupported = prod.supported_technically === false;
                const isDisabled = isOutOfStock || isUnsupported || prod.purchasable === false;
                const disableLabel = isUnsupported
                  ? "Not Supported at this PoP"
                  : isOutOfStock
                  ? "Out of Stock"
                  : prod.availability_reason || "Unavailable";

                const typeLabel = PRODUCT_TYPES.find((x) => x.id === prod.product_type)?.label || prod.product_type;
                const accessLabel = ACCESS_TYPE_LABELS[prod.access_type] || prod.access_type;
                const cur = prod.currency || "EUR";
                const setupFmt = prod.setup_fee_formatted || formatMinorCurrency(prod.setup_fee_minor, cur);
                const recFmt = prod.recurring_fee_formatted || formatMinorCurrency(prod.recurring_fee_minor, cur);
                const taxFmt = prod.tax_rate_display || formatTaxBps(prod.tax_rate_bps);
                const cycleLabel = BILLING_CYCLE_LABELS[prod.billing_cycle] || prod.billing_cycle;

                return (
                  <div
                    key={prod.id}
                    className={`rounded-2xl border bg-white p-5 flex flex-col justify-between gap-4 shadow-sm transition ${
                      isDisabled ? "border-slate-200 opacity-85" : "border-slate-200 hover:border-sky-300"
                    }`}
                  >
                    <div className="space-y-3.5">
                      {/* Top badges */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">
                          {typeLabel}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">{prod.sku}</span>
                      </div>

                      {/* Title & Description */}
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900 leading-snug">{prod.name}</h3>
                        {prod.description && (
                          <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">{prod.description}</p>
                        )}
                      </div>

                      {/* PoP & Access Type */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700">
                          <Globe className="h-3 w-3 text-sky-600" />
                          <span>{prod.pop_name || "Exchange PoP"}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700">
                          <Layers className="h-3 w-3 text-indigo-600" />
                          <span>{accessLabel}</span>
                        </span>
                      </div>

                      {/* Physical Port Speed vs Service Rate Limit / Aggregate Capacity */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                          <div className="text-[10px] font-semibold text-slate-500">Physical Port Speed</div>
                          <div className="text-xs font-extrabold font-mono text-slate-900 mt-0.5">
                            {formatSpeedMbps(prod.physical_port_speed_mbps)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                          <div className="text-[10px] font-semibold text-slate-500">Service Rate Limit</div>
                          <div className="text-xs font-extrabold font-mono text-slate-900 mt-0.5">
                            {formatSpeedMbps(prod.service_rate_limit_mbps)}
                          </div>
                        </div>
                      </div>

                      {prod.speed_display_note && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900 flex items-start gap-2">
                          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-700" />
                          <span>{prod.speed_display_note}</span>
                        </div>
                      )}

                      {/* Pricing Model Display */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-1.5">
                        {pmodel === "fixed" && (
                          <>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-base font-extrabold font-mono text-slate-900">{recFmt}</span>
                              <span className="text-[11px] font-semibold text-slate-500">/ {cycleLabel}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                              <span>Setup: <strong className="font-mono text-slate-800">{setupFmt}</strong></span>
                              <span>Tax: <strong className="font-mono text-slate-800">{taxFmt}</strong></span>
                              <span>Due: <strong className="font-mono text-slate-800">{prod.due_days || 14}d</strong></span>
                            </div>
                          </>
                        )}

                        {pmodel === "quote" && (
                          <div className="space-y-1">
                            <div className="text-sm font-extrabold text-sky-800">Request Quote</div>
                            <div className="text-[11px] text-slate-600">
                              Custom commercial &amp; optical pricing issued via immutable versioned quote.
                            </div>
                          </div>
                        )}

                        {pmodel === "free" && (
                          <div className="space-y-1">
                            <div className="text-xs font-extrabold text-emerald-700">
                              €0 / Free — Contract &amp; Inventory Still Required
                            </div>
                            <div className="text-[11px] text-slate-600">
                              No invoice issued; approved Interconnection Agreement and port stock reservation still enforced.
                            </div>
                          </div>
                        )}

                        {pmodel === "trial" && (
                          <div className="space-y-1">
                            <div className="text-xs font-extrabold text-indigo-700">
                              {prod.trial_days || 30}-Day Trial · No Card Required · 1 per ASN · Clock starts on delivery
                            </div>
                            <div className="text-[11px] text-slate-600">
                              Will NOT auto-upgrade to paid without explicit consent.
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Commitment, Requirements & Stock Status */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span>
                          {Number(prod.commitment_months || 0) > 0
                            ? `${prod.commitment_months}-Month Commitment`
                            : "No Minimum Commitment"}
                        </span>
                        {isUnsupported ? (
                          <span className="font-semibold text-red-700">Not Supported at this PoP</span>
                        ) : isOutOfStock ? (
                          <span className="font-semibold text-red-700">Out of Stock</span>
                        ) : prod.available_stock !== null && prod.available_stock !== undefined ? (
                          <span className="font-semibold text-emerald-700 font-mono">
                            {prod.available_stock} available
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700">In Stock</span>
                        )}
                      </div>
                    </div>

                    {/* Action Button */}
                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={isDisabled}
                        onClick={() => setOrderModalProduct(prod)}
                        aria-label={isDisabled ? disableLabel : pmodel === "quote" ? `Request quote for ${prod.name}` : `Order ${prod.name}`}
                        className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                          isDisabled
                            ? "border border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                            : pmodel === "quote"
                            ? "border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100"
                            : "bg-slate-900 text-white hover:bg-slate-800"
                        }`}
                      >
                        {isDisabled ? (
                          <>
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{disableLabel}</span>
                          </>
                        ) : pmodel === "quote" ? (
                          <>
                            <FileText className="h-3.5 w-3.5" />
                            <span>Request Quote</span>
                          </>
                        ) : pmodel === "trial" ? (
                          <>
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Start {prod.trial_days || 30}-Day Trial</span>
                          </>
                        ) : (
                          <>
                            <ShoppingCart className="h-3.5 w-3.5" />
                            <span>Order Service</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 2: MY ORDERS & PORT STATUS
       * ==================================================================== */}
      {activeTab === "orders" && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
              <Server className="h-8 w-8 mx-auto text-slate-400" />
              <div className="text-sm font-bold text-slate-800">No Orders Yet</div>
              <p className="text-xs text-slate-500">
                Browse the service catalog to order an IX port, VLAN, trial, or capacity upgrade.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("catalog")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>Browse Catalog</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {orders.map((ord) => {
                const snap = ord.snapshot || {};
                const inv = invoicesByOrderId.get(ord.id) || null;
                const sub = subsByOrderId.get(ord.id) || null;

                const oMeta = ORDER_STATUS_META[ord.order_status] || {
                  label: ord.order_status || "Unknown",
                  cls: "bg-slate-100 text-slate-700 border-slate-200",
                  Icon: Info,
                };

                // Determine independent Invoice / Payment status
                const isInvoicePaid = inv?.status === "paid" || ord.order_status === "payment_verified";
                const isFreeOrTrial = ord.pricing_model === "free" || ord.pricing_model === "trial" || Number(ord.total_minor || 0) === 0;
                const paymentBadge = isFreeOrTrial
                  ? { label: ord.pricing_model === "trial" ? "Trial (No Charge)" : "Free (€0)", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle2 }
                  : isInvoicePaid
                  ? { label: "Payment Verified", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle2 }
                  : inv?.status === "void" || inv?.status === "cancelled"
                  ? { label: "Invoice Void", cls: "bg-slate-100 text-slate-600 border-slate-200", Icon: XCircle }
                  : inv
                  ? { label: `Invoice ${inv.status === "overdue" ? "Overdue" : "Unpaid"}`, cls: inv.status === "overdue" ? "bg-red-50 text-red-700 border-red-200" : "bg-amber-50 text-amber-800 border-amber-200", Icon: CreditCard }
                  : { label: "No Invoice", cls: "bg-slate-100 text-slate-600 border-slate-200", Icon: Receipt };

                // Determine independent Service / Port status
                const rawSvcStatus = sub?.service_status || (ord.order_status === "cancelled" ? "cancelled" : ord.order_status === "active" ? "active" : "pending_delivery");
                const sMeta = SERVICE_STATUS_META[rawSvcStatus] || {
                  label: rawSvcStatus,
                  cls: "bg-slate-100 text-slate-700 border-slate-200",
                  Icon: Clock,
                };

                const paidButProvisioningPending =
                  isInvoicePaid && !["active", "cancelled"].includes(rawSvcStatus);

                const canPayNow =
                  ord.order_status === "awaiting_payment" &&
                  inv &&
                  (inv.status === "open" || inv.status === "overdue");

                const canCancel =
                  ord.order_status === "pending_contract" || ord.order_status === "awaiting_payment";

                return (
                  <div key={ord.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
                    {/* Top row */}
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold font-mono text-slate-900">{ord.order_number}</span>
                          <span className="text-xs font-bold text-slate-800">{snap.name || `Product #${ord.product_id}`}</span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-600">
                            AS{ord.asn || "—"}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>PoP: <strong className="text-slate-700">{ord.pop_name || snap.pop_name || "—"}</strong></span>
                          {ord.vlan_id && <span className="font-mono">VLAN {ord.vlan_id}</span>}
                          {ord.switch_port && <span className="font-mono">Port {ord.switch_port}</span>}
                          <span>Created {formatDateShort(ord.created_at)}</span>
                        </div>
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-sm font-extrabold font-mono text-slate-900">
                          {formatMinorCurrency(ord.total_minor, ord.currency)}
                        </div>
                        <div className="text-[10px] text-slate-500 uppercase">
                          {ord.pricing_model} · {BILLING_CYCLE_LABELS[ord.billing_cycle] || ord.billing_cycle}
                        </div>
                      </div>
                    </div>

                    {/* Explicit Paid + Provisioning Pending Dual Notice */}
                    {paidButProvisioningPending && (
                      <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900 flex flex-wrap items-center gap-2">
                        <StatusPill label="Payment Verified" cls="bg-emerald-50 text-emerald-700 border-emerald-200" Icon={CheckCircle2} />
                        <span className="text-slate-400">+</span>
                        <StatusPill label="Provisioning Pending" cls="bg-indigo-50 text-indigo-700 border-indigo-200" Icon={Clock} />
                        <span className="text-[11px] text-sky-800">
                          Your payment is confirmed; NOC / switch provisioning is in progress independently of billing.
                        </span>
                      </div>
                    )}

                    {/* Independent 3-Column Status Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">1. Order Status</div>
                        <StatusPill label={oMeta.label} cls={oMeta.cls} Icon={oMeta.Icon} />
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">2. Invoice / Payment Status</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusPill label={paymentBadge.label} cls={paymentBadge.cls} Icon={paymentBadge.Icon} />
                          {inv && <span className="text-[10px] font-mono text-slate-500">{inv.invoice_number}</span>}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">3. Service / Port Status</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusPill label={sMeta.label} cls={sMeta.cls} Icon={sMeta.Icon} />
                          {sub && <span className="text-[10px] font-mono text-slate-500">SVC-{sub.id}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                      {ord.order_status === "pending_contract" && (
                        <>
                          <button
                            type="button"
                            disabled={busyActionId === `verify-${ord.id}`}
                            onClick={() => handleVerifyContract(ord)}
                            aria-label={`Verify signed contract for ${ord.order_number}`}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            {busyActionId === `verify-${ord.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
                            <span>Verify Signed Contract</span>
                          </button>
                          <Link
                            to="/contracts"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Sign / Upload Contract</span>
                          </Link>
                        </>
                      )}

                      {canPayNow && (
                        <button
                          type="button"
                          onClick={() => setCheckoutTarget({ order: ord, invoice: inv })}
                          aria-label={`Pay now via embedded checkout for ${ord.order_number}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>Pay Now (Embedded Checkout)</span>
                        </button>
                      )}

                      {sub && (
                        <button
                          type="button"
                          onClick={() => setPeeringModalSub(sub)}
                          aria-label={`View peering instructions and quality status for subscription ${sub.id}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
                        >
                          <Network className="h-3.5 w-3.5" />
                          <span>Peering Instructions &amp; IPv4/IPv6 Quality Status</span>
                        </button>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={busyActionId === `cancel-${ord.id}`}
                          onClick={() => handleCancelOrder(ord)}
                          aria-label={`Cancel order ${ord.order_number}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 ml-auto"
                        >
                          {busyActionId === `cancel-${ord.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                          <span>Cancel Order</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 3: QUOTES
       * ==================================================================== */}
      {activeTab === "quotes" && (
        <div className="space-y-4">
          {quotes.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <FileText className="h-8 w-8 mx-auto text-slate-400" />
              <div className="text-sm font-bold text-slate-800">No Quotes Requested</div>
              <p className="text-xs text-slate-500">
                Quote-based products (such as 100G ports or IP Transit commitments) appear here once requested from the Catalog.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-bold">Quote # &amp; Version</th>
                      <th className="px-4 py-3 font-bold">Service / ASN</th>
                      <th className="px-4 py-3 font-bold">Setup &amp; Recurring</th>
                      <th className="px-4 py-3 font-bold">Valid Until</th>
                      <th className="px-4 py-3 font-bold">Status</th>
                      <th className="px-4 py-3 font-bold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quotes.map((q) => {
                      const snap = q.snapshot || {};
                      const qMeta = QUOTE_STATUS_META[q.status] || {
                        label: q.status,
                        cls: "bg-slate-100 text-slate-700 border-slate-200",
                      };
                      const cur = q.currency || "EUR";
                      const canAccept = q.status === "sent";

                      return (
                        <tr key={q.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-3.5 align-top">
                            <div className="font-mono font-bold text-slate-900">{q.quote_number}</div>
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              Price Version v{q.price_version || 1}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="font-semibold text-slate-900">{snap.name || `Product #${q.product_id}`}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              AS{q.asn || "—"} · {snap.pop_name || "Exchange PoP"}
                              {Number(q.commitment_months || 0) > 0 ? ` · ${q.commitment_months}m` : ""}
                            </div>
                            {q.notes && <div className="text-[11px] text-slate-500 mt-1 max-w-xs truncate">{q.notes}</div>}
                          </td>
                          <td className="px-4 py-3.5 align-top font-mono">
                            <div className="font-bold text-slate-900">
                              {formatMinorCurrency(q.recurring_fee_minor, cur)} / {BILLING_CYCLE_LABELS[q.billing_cycle] || q.billing_cycle}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Setup: {formatMinorCurrency(q.setup_fee_minor, cur)} · Tax {formatTaxBps(q.tax_rate_bps)}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-slate-600 whitespace-nowrap">
                            {formatDateShort(q.valid_until)}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <StatusPill label={qMeta.label} cls={qMeta.cls} />
                          </td>
                          <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                            {canAccept ? (
                              <button
                                type="button"
                                disabled={busyActionId === `accept-q-${q.id}`}
                                onClick={() => handleAcceptQuote(q)}
                                aria-label={`Accept quote ${q.quote_number} and convert to order`}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {busyActionId === `accept-q-${q.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                <span>Accept Quote → Convert to Order</span>
                              </button>
                            ) : q.converted_order_id ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab("orders")}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                              >
                                <span>View Order #{q.converted_order_id}</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {q.status === "draft" ? "Awaiting Admin Pricing" : "—"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 4: INVOICES & PAYMENTS
       * ==================================================================== */}
      {activeTab === "invoices" && (
        <div className="space-y-4">
          {/* Document Classification Compliance Notice */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-700 flex items-start gap-2.5">
            <Info className="h-4 w-4 shrink-0 text-sky-600 mt-0.5" />
            <div>
              <strong>Document Separation Notice:</strong>{" "}
              <span className="font-semibold">Internal Invoice PDFs</span> are internal billing documents and are strictly distinct from{" "}
              <span className="font-semibold">Payment Receipt PDFs</span> and{" "}
              <span className="font-semibold">Official Statutory e-Documents</span> (e.g., e-Fatura / e-Arşiv issued only via authorized tax integration).
            </div>
          </div>

          {invoices.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <Receipt className="h-8 w-8 mx-auto text-slate-400" />
              <div className="text-sm font-bold text-slate-800">No Invoices Yet</div>
              <p className="text-xs text-slate-500">
                Invoices generated for fixed-price orders and accepted quotes will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {invoices.map((inv) => {
                const iMeta = INVOICE_STATUS_META[inv.status] || {
                  label: inv.status,
                  cls: "bg-slate-100 text-slate-700 border-slate-200",
                };
                const edocKey = inv.e_document_status || "not_required";
                const eMeta = EDOC_STATUS_META[edocKey] || EDOC_STATUS_META.not_required;
                const linkedPayments = paymentsByInvoiceId.get(inv.id) || [];
                const linkedOrder = ordersById.get(inv.order_id) || null;
                const canPay = inv.status === "open" || inv.status === "overdue";

                return (
                  <div key={inv.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold font-mono text-slate-900">{inv.invoice_number}</span>
                          <StatusPill label={iMeta.label} cls={iMeta.cls} />
                          <span className="text-[11px] font-mono text-slate-500">AS{inv.asn || "—"}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>Issued: {formatDateShort(inv.issued_at || inv.created_at)}</span>
                          <span>Due: {formatDateShort(inv.due_at)}</span>
                          {linkedOrder && <span className="font-mono">Order: {linkedOrder.order_number}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
                        <div>
                          <span className="block text-[10px] text-slate-500 font-sans">Total</span>
                          <span className="font-bold text-slate-900">
                            {inv.total_formatted || formatMinorCurrency(inv.total_minor, inv.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 font-sans">Paid</span>
                          <span className="font-semibold text-emerald-700">
                            {inv.paid_formatted || formatMinorCurrency(inv.paid_minor, inv.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-500 font-sans">Balance</span>
                          <span className="font-extrabold text-slate-900">
                            {inv.balance_formatted || formatMinorCurrency(inv.balance_minor, inv.currency)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 3 Distinct Document Channels: Internal Invoice PDF | Payment Receipt PDF | Official e-Document */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
                      {/* 1. Internal Invoice PDF */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Internal Billing Document
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            Non-statutory internal invoice / proforma summary
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={pdfBusyId === `inv-${inv.id}`}
                          onClick={() => handleDownloadInvoicePdf(inv)}
                          aria-label={`Download Internal Invoice PDF for ${inv.invoice_number}`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          {pdfBusyId === `inv-${inv.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                          <span>Internal Invoice PDF</span>
                        </button>
                      </div>

                      {/* 2. Payment Receipt PDF */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Payment Receipt PDF
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            {linkedPayments.length > 0
                              ? `${linkedPayments.length} payment record(s) linked`
                              : "Available once a payment is recorded"}
                          </div>
                        </div>
                        {linkedPayments.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {linkedPayments.map((pay) => (
                              <button
                                key={pay.id}
                                type="button"
                                disabled={pdfBusyId === `pay-${pay.id}`}
                                onClick={() => handleDownloadReceiptPdf(pay)}
                                aria-label={`Download Payment Receipt PDF for payment ${pay.id}`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                {pdfBusyId === `pay-${pay.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Receipt className="h-3 w-3" />}
                                <span>Receipt #{pay.id} ({pay.payment_status})</span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">No receipt issued yet</span>
                        )}
                      </div>

                      {/* 3. Official e-Document */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Official e-Document
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <StatusPill label={eMeta.label} cls={eMeta.cls} />
                          </div>
                        </div>
                        {inv.e_document_ref ? (
                          <div className="text-[11px] font-mono text-slate-700 break-all">
                            Ref: {inv.e_document_ref}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500">
                            Separate from Internal Invoice PDF
                          </div>
                        )}
                      </div>
                    </div>

                    {canPay && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setCheckoutTarget({ order: linkedOrder, invoice: inv })}
                          aria-label={`Pay invoice ${inv.invoice_number} using embedded checkout`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>Pay Now (Embedded Checkout)</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 5: ROUTER MCP ACCESS
       * ==================================================================== */}
      {activeTab === "mcp" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Grant New Consent Form */}
          <div className="lg:col-span-5">
            <form
              onSubmit={handleCreateRouterGrant}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Grant Router MCP Consent</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Issue explicit, time-bounded MCP access strictly for your own verified router device fingerprint.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">Verified ASN *</label>
                {verifiedAsns.length > 0 ? (
                  <select
                    value={mcpForm.asn}
                    onChange={(e) => setMcpForm((p) => ({ ...p, asn: e.target.value }))}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  >
                    {verifiedAsns.map((a) => (
                      <option key={a} value={String(a)}>
                        AS{a}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min="1"
                    required
                    value={mcpForm.asn}
                    onChange={(e) => setMcpForm((p) => ({ ...p, asn: e.target.value }))}
                    placeholder="e.g. 64512"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">Verified Router Device Fingerprint *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={mcpForm.device_fingerprint}
                  onChange={(e) => setMcpForm((p) => ({ ...p, device_fingerprint: e.target.value }))}
                  placeholder="SHA256:ssh-ed25519-... or router serial fingerprint"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Consent Scope</label>
                  <select
                    value={mcpForm.scope}
                    onChange={(e) => setMcpForm((p) => ({ ...p, scope: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                  >
                    <option value="read_only">read_only (Diagnostics Only)</option>
                    <option value="narrow_template_write">narrow_template_write (Explicit Templates)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Expiration TTL (Hours)</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={mcpForm.ttl_hours}
                    onChange={(e) => setMcpForm((p) => ({ ...p, ttl_hours: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                </div>
              </div>

              {mcpForm.scope === "narrow_template_write" && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                  <div className="text-[11px] font-bold text-amber-900">
                    Allowed Write Templates (Strict Allowlist)
                  </div>
                  {mcpTemplates.length === 0 ? (
                    <div className="text-[11px] text-amber-800">No write templates registered by exchange.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {mcpTemplates.map((tpl) => (
                        <label key={tpl} className="flex items-center gap-2 text-xs font-mono text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={mcpForm.allowed_templates.includes(tpl)}
                            onChange={() => toggleMcpTemplate(tpl)}
                            className="rounded border-slate-300"
                          />
                          <span>{tpl}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={mcpSubmitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {mcpSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                <span>Grant Time-Bounded Router Access</span>
              </button>
            </form>
          </div>

          {/* Active & Historical Grants List */}
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Your Router MCP Consent Grants
                </h3>
                <span className="text-[11px] font-mono text-slate-500">{mcpGrants.length} total</span>
              </div>

              {mcpGrants.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-1">
                  <Router className="h-7 w-7 mx-auto text-slate-400" />
                  <div className="font-semibold text-slate-700">No Router Consent Grants Issued</div>
                  <p>MCP services cannot access any member router without an explicit, unexpired consent grant.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {mcpGrants.map((g) => {
                    const isRevoked = Boolean(g.revoked_at);
                    const isExpired = !isRevoked && g.expires_at && new Date(g.expires_at).getTime() < Date.now();
                    const isActive = !isRevoked && !isExpired;

                    return (
                      <div key={g.id} className="p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">AS{g.asn}</span>
                            <StatusPill
                              label={g.scope}
                              cls={
                                g.scope === "narrow_template_write"
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-sky-50 text-sky-800 border-sky-200"
                              }
                            />
                            <StatusPill
                              label={isRevoked ? "Revoked" : isExpired ? "Expired" : "Active Consent"}
                              cls={
                                isActive
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }
                            />
                          </div>
                          <div className="text-xs font-mono text-slate-700 break-all">
                            Fingerprint: {g.device_fingerprint}
                          </div>
                          {Array.isArray(g.allowed_templates) && g.allowed_templates.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {g.allowed_templates.map((tpl) => (
                                <span
                                  key={tpl}
                                  className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-mono text-slate-700"
                                >
                                  {tpl}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            Expires: {formatDateShort(g.expires_at)}
                            {g.revoked_at ? ` · Revoked: ${formatDateShort(g.revoked_at)}` : ""}
                          </div>
                        </div>

                        {isActive && (
                          <button
                            type="button"
                            disabled={busyActionId === `revoke-grant-${g.id}`}
                            onClick={() => handleRevokeRouterGrant(g)}
                            aria-label={`Revoke router MCP grant ${g.id}`}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 shrink-0"
                          >
                            {busyActionId === `revoke-grant-${g.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                            <span>Revoke</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <OrderOrQuoteModal
        open={Boolean(orderModalProduct)}
        onClose={() => setOrderModalProduct(null)}
        product={orderModalProduct}
        asns={verifiedAsns}
        contractApproved={Boolean(contractStatus.approved)}
        tenantId={tenantId}
        onSuccess={async (targetTab) => {
          await loadAll(true);
          if (targetTab) setActiveTab(targetTab);
        }}
      />

      <EmbeddedCheckoutModal
        open={Boolean(checkoutTarget)}
        onClose={() => setCheckoutTarget(null)}
        order={checkoutTarget?.order}
        invoice={checkoutTarget?.invoice}
        tenant={activeTenant}
        lang={lang}
        eligibleProviders={eligibleProviders}
        onPaymentRefreshed={() => loadAll(true)}
      />

      <PeeringQualityModal
        open={Boolean(peeringModalSub)}
        onClose={() => setPeeringModalSub(null)}
        subscription={peeringModalSub}
        tenantId={tenantId}
      />
    </div>
  );
}
