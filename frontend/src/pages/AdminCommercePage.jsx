import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  CreditCard,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  FlaskConical,
  Globe,
  Key,
  Layers,
  Loader2,
  Lock,
  Network,
  Package,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import PasswordInput from "../components/PasswordInput";
import PaymentProviderLogo, {
  CONTINENT_TABS,
  PAYMENT_PROVIDER_META,
  matchesContinent,
  normalizeProviderId,
} from "../components/PaymentProviderLogos";

const MASK_SENTINEL = "********";

const SPEED_PRESETS = [
  { label: "100M", phy: 100, svc: 100 },
  { label: "1G", phy: 1000, svc: 1000 },
  { label: "10G", phy: 10000, svc: 10000 },
  { label: "40G", phy: 40000, svc: 40000 },
  { label: "60G [Rate Limit]", phy: 100000, svc: 60000 },
  { label: "100G", phy: 100000, svc: 100000 },
];

const PRODUCT_TYPES = [
  { value: "ix_port", label: "IX Physical Port" },
  { value: "ix_vlan", label: "IX VLAN (Existing Access)" },
  { value: "capacity_upgrade", label: "Capacity / LAG Upgrade" },
  { value: "ip_transit", label: "IP Transit Hand-off" },
];

const ACCESS_TYPES = [
  { value: "physical_port", label: "Physical Port" },
  { value: "existing_access_vlan", label: "Existing Access VLAN" },
  { value: "lag_upgrade", label: "LAG Upgrade" },
  { value: "transit_hand_off", label: "Transit Hand-off" },
];

const PRICING_MODELS = [
  { value: "fixed", label: "Fixed Price" },
  { value: "quote", label: "Custom Quote" },
  { value: "free", label: "Free ($0)" },
  { value: "trial", label: "30-Day Trial (No Card)" },
];

const BILLING_CYCLES = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "annual", label: "Annual" },
  { value: "one_time", label: "One-Time" },
];

const TRIAL_POST_POLICIES = [
  { value: "suspend", label: "Suspend on Expiry" },
  { value: "notify_only", label: "Notify Only" },
  { value: "cancel", label: "Cancel on Expiry" },
];

const MCP_SCOPES = [
  { id: "full_admin", label: "full_admin", desc: "Full Read & Write Management across OpenIX (all 22 MCP tools)" },
  { id: "port_read", label: "port_read", desc: "Read switch ports, VLANs, optics & dashboard KPIs" },
  { id: "test_read", label: "test_read", desc: "Read IPv4/IPv6 QA, network health & diagnostic runs" },
  { id: "ticket_read", label: "ticket_read", desc: "Read support tickets & conversation threads" },
  { id: "ticket_write", label: "ticket_write", desc: "Reply to tickets, update status & priority" },
  { id: "members_read", label: "members_read", desc: "List & search connected IXP members / ASNs" },
  { id: "members_write", label: "members_write", desc: "Create, edit & change status of IXP members" },
  { id: "billing_read", label: "billing_read", desc: "Read invoices, orders & subscription states" },
  { id: "commerce_read", label: "commerce_read", desc: "Read catalog products & pricing" },
  { id: "commerce_write", label: "commerce_write", desc: "Create & update catalog products & pricing" },
  { id: "ai_read", label: "ai_read", desc: "List configured AI Studio agents & failover" },
  { id: "ai_write", label: "ai_write", desc: "Enable/disable or tune AI Studio agents" },
  { id: "logs_read", label: "logs_read", desc: "Read system audit & MCP access logs" },
  { id: "server_read", label: "server_read", desc: "List managed IX servers & run read-only diagnostics" },
  { id: "server_write", label: "server_write", desc: "Execute authorized management commands over SSH" },
  { id: "collab_read", label: "collab_read", desc: "Read shared MCP data pool, peer aliases & agent bus" },
  { id: "collab_write", label: "collab_write", desc: "Write shared MCP pool, post on agent bus & acquire locks" },
  { id: "approved_action", label: "approved_action", desc: "Propose router templates & isolated branch diffs" },
];
const READ_ONLY_SCOPE_IDS = new Set([
  "port_read", "test_read", "ticket_read", "billing_read",
  "members_read", "commerce_read", "ai_read", "logs_read", "server_read", "collab_read",
]);
const DEFAULT_READ_ONLY_SCOPE_LIST = Array.from(READ_ONLY_SCOPE_IDS);
const ALL_SCOPE_LIST = MCP_SCOPES.map((s) => s.id);

const AGENT_PROFILE_TABS = [
  { key: "antigravity", label: "Antigravity" },
  { key: "codex", label: "Codex" },
  { key: "claude_code", label: "Claude Code" },
  { key: "nvidia", label: "NVIDIA" },
  { key: "deepseek", label: "DeepSeek" },
  { key: "ollama_local", label: "Ollama (via MCP Bridge)" },
];

const WIZARD_STEP_LABELS = [
  { step: 1, short: "Country & Entity" },
  { step: 2, short: "Regions & Currency" },
  { step: 3, short: "Eligible Providers" },
  { step: 4, short: "Sandbox / Live" },
  { step: 5, short: "Credentials" },
  { step: 6, short: "Webhook URL" },
  { step: 7, short: "Sandbox Test" },
  { step: 8, short: "Test Report" },
  { step: 9, short: "Live Activation" },
];

const COUNTRY_PRESETS = [
  // Europe
  "DE", "NL", "GB", "FR", "TR", "CH", "AT", "BE", "ES", "IT", "IE", "PL", "SE", "NO", "DK", "FI", "PT", "CZ", "EU",
  // Americas
  "US", "CA", "BR", "MX", "AR", "CL", "CO", "PE", "UY",
  // Asia & MENA + Oceania
  "IN", "SG", "JP", "HK", "ID", "MY", "TH", "PH", "KR", "CN", "AE", "SA", "QA", "KW", "OM", "BH", "JO", "AU", "NZ",
  // Africa
  "NG", "ZA", "KE", "EG", "GH", "UG", "TZ", "RW", "ZM", "MA", "CI", "SN", "MU",
];
const CURRENCY_PRESETS = [
  "EUR", "USD", "TRY", "GBP", "CHF", "PLN", "SEK", "NOK", "DKK",
  "CAD", "BRL", "MXN", "ARS", "CLP", "COP",
  "INR", "SGD", "JPY", "HKD", "CNY", "IDR", "MYR", "THB", "PHP", "KRW", "AED", "SAR", "AUD", "NZD",
  "NGN", "ZAR", "KES", "GHS", "EGP", "UGX", "TZS",
];

const WIZARD_CURRENCY_CHIPS = [
  "",
  "EUR", "GBP", "TRY", "CHF",
  "USD", "CAD", "BRL", "MXN", "ARS",
  "INR", "SGD", "JPY", "IDR", "MYR", "AED", "SAR", "AUD",
  "NGN", "ZAR", "KES", "GHS", "EGP",
];

const CONTINENT_PILL_STYLES = {
  europe: { label: "Europe", cls: "border-sky-200 bg-sky-50 text-sky-700" },
  americas: { label: "Americas", cls: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  asia: { label: "Asia & MENA", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  asia_mena: { label: "Asia & MENA", cls: "border-amber-200 bg-amber-50 text-amber-800" },
  africa: { label: "Africa", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  global: { label: "Global", cls: "border-slate-200 bg-slate-100 text-slate-700" },
};

const PROVIDER_FALLBACK_CONTINENT = {
  stripe: "europe",
  adyen: "europe",
  mollie: "europe",
  iyzico: "europe",
  paytr: "europe",
  worldpay: "europe",
  paypal: "americas",
  square: "americas",
  braintree: "americas",
  mercadopago: "americas",
  authorize_net: "americas",
  dlocal: "americas",
  razorpay: "asia",
  alipay_plus: "asia",
  paytabs: "asia",
  xendit: "asia",
  paytm: "asia",
  midtrans: "asia",
  paystack: "africa",
  flutterwave: "africa",
  payfast: "africa",
  paymob: "africa",
  dpo_pay: "africa",
  pesapal: "africa",
  bank_transfer: "global",
  checkout_com: "global",
  direct_bank_pos: "global",
};

const PROVIDER_FALLBACK_METHODS = {
  stripe: ["Cards", "SEPA", "Apple/Google Pay"],
  adyen: ["Cards", "SEPA", "iDEAL", "3DS2"],
  mollie: ["iDEAL", "SEPA", "Bancontact", "Klarna"],
  iyzico: ["Troy", "Cards", "Installments", "3DS"],
  paytr: ["3D-Secure POS", "Troy", "Installments"],
  worldpay: ["Cards", "UK/EU Acquiring", "3DS2"],
  paypal: ["PayPal Wallet", "Card Fields", "Venmo"],
  square: ["Cards", "Apple Pay", "ACH", "Cash App"],
  braintree: ["Cards", "PayPal", "Venmo", "3DS2"],
  mercadopago: ["PIX", "OXXO", "Mercado Pago", "Cards"],
  authorize_net: ["Cards", "eCheck/ACH", "Accept.js"],
  dlocal: ["PIX", "PSE", "OXXO", "Boleto"],
  razorpay: ["UPI", "RuPay", "NetBanking", "Cards"],
  alipay_plus: ["Alipay", "AlipayHK", "GCash", "TNG"],
  paytabs: ["mada", "Apple Pay", "STC Pay", "Cards"],
  xendit: ["QRIS", "VA", "GCash", "OVO"],
  paytm: ["UPI", "Paytm Wallet", "NetBanking", "Cards"],
  midtrans: ["GoPay", "QRIS", "VA", "Cards"],
  paystack: ["Cards", "Bank Transfer", "USSD", "MoMo"],
  flutterwave: ["Cards", "M-Pesa", "Mobile Money", "Bank"],
  payfast: ["Instant EFT", "Cards", "SnapScan", "Zapper"],
  paymob: ["Meeza", "ValU", "Mobile Wallets", "Cards"],
  dpo_pay: ["M-Pesa", "Airtel Money", "MTN MoMo", "Cards"],
  pesapal: ["M-Pesa", "Airtel Money", "Cards", "Bank"],
  bank_transfer: ["IBAN", "SEPA", "SWIFT Wire"],
  checkout_com: ["Interface Only"],
  direct_bank_pos: ["Interface Only"],
};

function getProviderContinentInfo(providerOrId) {
  const obj = providerOrId && typeof providerOrId === "object" ? providerOrId : null;
  const pid = normalizeProviderId(
    typeof providerOrId === "string" ? providerOrId : obj?.provider_id || obj?.id || ""
  );
  const rawContinent =
    obj?.continent ||
    obj?.primary_continent ||
    PAYMENT_PROVIDER_META?.[pid]?.continent ||
    PROVIDER_FALLBACK_CONTINENT[pid] ||
    "global";
  const key = String(rawContinent).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return CONTINENT_PILL_STYLES[key] || CONTINENT_PILL_STYLES.global;
}

function getProviderMethodTags(providerObj) {
  const pid = normalizeProviderId(providerObj?.provider_id || providerObj?.id || "");
  const meta = PAYMENT_PROVIDER_META?.[pid];
  const raw =
    providerObj?.local_payment_methods ||
    providerObj?.local_methods ||
    providerObj?.payment_methods ||
    providerObj?.supported_methods ||
    meta?.methods ||
    meta?.localMethods ||
    PROVIDER_FALLBACK_METHODS[pid] ||
    [];
  return Array.isArray(raw) ? raw.slice(0, 4) : [];
}

function decimalToMinor(str) {
  const cleaned = String(str ?? "").trim().replace(",", ".");
  if (!cleaned) return 0;
  const neg = cleaned.startsWith("-");
  const unsigned = neg ? cleaned.slice(1) : cleaned;
  if (!/^\d+(\.\d*)?$/.test(unsigned)) return 0;
  const [wholePart, fracPart = ""] = unsigned.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const minor = parseInt(wholePart || "0", 10) * 100 + parseInt(paddedFrac, 10);
  return neg ? -minor : minor;
}

function minorToDecimal(minor) {
  const n = Number(minor || 0);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(n));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

function formatMoney(minor, currency = "EUR") {
  return `${minorToDecimal(minor)} ${String(currency || "EUR").toUpperCase()}`;
}

function percentToBps(pctStr) {
  const cleaned = String(pctStr ?? "").trim().replace(",", ".");
  if (!cleaned || !/^\d+(\.\d*)?$/.test(cleaned)) return 0;
  const [wholePart, fracPart = ""] = cleaned.split(".");
  const padded = (fracPart + "00").slice(0, 2);
  return Math.min(10000, parseInt(wholePart || "0", 10) * 100 + parseInt(padded, 10));
}

function bpsToPercent(bps) {
  const n = Math.max(0, Math.trunc(Number(bps || 0)));
  const whole = Math.floor(n / 100);
  const frac = n % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0")}`;
}

function formatMbps(mbps) {
  const n = Number(mbps || 0);
  if (!n) return "-";
  if (n >= 1000) return `${n / 1000}G`;
  return `${n}M`;
}

function statusPillClass(status) {
  const s = String(status || "").toLowerCase();
  if (["active", "paid", "settled", "captured", "completed", "healthy", "issued", "passed", "accepted", "converted"].includes(s)) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (["pending", "open", "draft", "sent", "initiated", "awaiting_payment", "provisioning_queued", "pending_contract", "awaiting_cross_connect", "manual_review", "degraded", "planned", "deferred", "pre_notice", "overdue_notice"].includes(s)) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (["failed", "disputed", "reconciliation_required", "cancelled", "rejected", "expired", "revoked", "disconnected", "suspended", "suspend_7d", "cancel_30d", "overdue"].includes(s)) {
    return "border-red-200 bg-red-50 text-red-700";
  }
  return "border-slate-200 bg-slate-100 text-slate-700";
}

function ToggleSwitch({ checked, disabled, onChange, label, sublabel, accent = "emerald" }) {
  const onBg =
    accent === "amber"
      ? "bg-amber-600"
      : accent === "sky"
        ? "bg-sky-600"
        : "bg-emerald-600";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
        checked
          ? "border-emerald-300 bg-emerald-50/70"
          : "border-slate-200 bg-white hover:bg-slate-50"
      } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? onBg : "bg-slate-300"
        }`}
      >
        <span
          style={{ backgroundColor: "#ffffff" }}
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4" : "translate-x-1"
          }`}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-slate-900 leading-tight">{label}</span>
        <span className="block text-[10px] font-medium text-slate-500 leading-tight mt-0.5">
          {sublabel || (checked ? "ENABLED" : "OFF (Default)")}
        </span>
      </span>
    </button>
  );
}

function ModalShell({ title, subtitle, onClose, maxWidth = "max-w-2xl", children }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

const INPUT_CLS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none";
const LABEL_CLS = "block text-[11px] font-semibold text-slate-700 mb-1";

export default function AdminCommercePage() {
  const { toast, swal } = useAlerts();

  const [activeTab, setActiveTab] = useState("tenants");
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState("");

  // Global module state
  const [commerceEnabled, setCommerceEnabled] = useState(false);
  const [dunningAutoEnabled, setDunningAutoEnabled] = useState(false);
  const [mcpV2Enabled, setMcpV2Enabled] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoTenantId, setDemoTenantId] = useState(null);

  // Tenants
  const [tenants, setTenants] = useState([]);
  const [selectedTenantId, setSelectedTenantId] = useState(1);
  const [tenantForm, setTenantForm] = useState(null);
  const [showCreateTenant, setShowCreateTenant] = useState(false);
  const [newTenantForm, setNewTenantForm] = useState({
    slug: "",
    legal_name: "",
    country_code: "DE",
    default_currency: "EUR",
    tax_id: "",
    timezone: "Europe/Berlin",
    billing_email: "",
    address: "",
    e_invoice_enabled: false,
    e_invoice_provider: "",
    trial_post_policy: "suspend",
    is_default: false,
  });

  // Tab 1: Catalog
  const [catalog, setCatalog] = useState([]);
  const [productModal, setProductModal] = useState(null); // null | { mode: 'create'|'edit', form }

  // Tab 2: Payment Wizard (9 Steps)
  const [paymentMatrix, setPaymentMatrix] = useState(null);
  const [eligibleData, setEligibleData] = useState(null);
  const [providerConfigs, setProviderConfigs] = useState([]);
  const [wizardStep, setWizardStep] = useState(1);
  const [wizardCurrencyFilter, setWizardCurrencyFilter] = useState("");
  const [selectedProvider, setSelectedProvider] = useState("");
  const [wizardEnv, setWizardEnv] = useState("sandbox");
  const [credPublic, setCredPublic] = useState({});
  const [credSecrets, setCredSecrets] = useState({});
  const [credCaps, setCredCaps] = useState({});
  const [sandboxEnabled, setSandboxEnabled] = useState(true);
  const [testAmountStr, setTestAmountStr] = useState("100.00");
  const [testCurrency, setTestCurrency] = useState("EUR");
  const [latestTestReport, setLatestTestReport] = useState(null);
  const [confirmLiveCheck, setConfirmLiveCheck] = useState(false);
  const [showMatrixTable, setShowMatrixTable] = useState(false);
  const [providerContinentTab, setProviderContinentTab] = useState("all");
  const [matrixContinentTab, setMatrixContinentTab] = useState("all");
  const [showAllIneligible, setShowAllIneligible] = useState(false);

  // Tab 3: Orders, Quotes, Invoices & Payments
  const [workspaceData, setWorkspaceData] = useState({
    orders: [],
    quotes: [],
    invoices: [],
    subscriptions: [],
    disabled: false,
  });
  const [paymentsList, setPaymentsList] = useState([]);
  const [webhookEvents, setWebhookEvents] = useState([]);
  const [ordersSubTab, setOrdersSubTab] = useState("quotes");
  const [quoteModal, setQuoteModal] = useState(null);
  const [edocModal, setEdocModal] = useState(null);
  const [deferModal, setDeferModal] = useState(null);
  const [refundModal, setRefundModal] = useState(null);
  const [wireModal, setWireModal] = useState(null);
  const [disputeModal, setDisputeModal] = useState(null);

  // Tab 4: Provisioning & IPv4/IPv6 QA
  const [provJobs, setProvJobs] = useState([]);
  const [qualityThresholds, setQualityThresholds] = useState([]);
  const [jobDetailModal, setJobDetailModal] = useState(null);
  const [crossConnectModal, setCrossConnectModal] = useState(null);
  const [manualCompleteModal, setManualCompleteModal] = useState(null);
  const [qaResultModal, setQaResultModal] = useState(null);
  const [thresholdForm, setThresholdForm] = useState({
    pop_id: "*",
    package_id: "*",
    mtu_min: "1500",
    max_latency_ms: "15",
    max_loss_pct: "0.1",
    expect_ipv4: true,
    expect_ipv6: true,
    expect_bgp_v4: true,
    expect_bgp_v6: true,
    member_announces_routes: false,
  });

  // Tab 5: Dunning (+7d / +30d)
  const [dunningPolicy, setDunningPolicy] = useState({
    dunning_auto_enabled: false,
    timezone: "UTC",
    pre_notice_days: [7, 3, 1],
    suspend_days_after_due: 7,
    cancel_days_after_due: 30,
  });
  const [preNoticeInput, setPreNoticeInput] = useState("7, 3, 1");
  const [dryRunAsOf, setDryRunAsOf] = useState("");
  const [dryRunResult, setDryRunResult] = useState(null);
  const [dunningEvents, setDunningEvents] = useState([]);
  const [includeDryRunEvents, setIncludeDryRunEvents] = useState(false);

  // Tab 6: MCP Bridge v2 (Opt-In)
  const [mcpHealth, setMcpHealth] = useState(null);
  const [mcpIdentities, setMcpIdentities] = useState([]);
  const [mcpProfiles, setMcpProfiles] = useState(null);
  const [mcpDebug, setMcpDebug] = useState({ mcp_debug_enabled: false, debug_expires_at: null, max_ttl_minutes: 60 });
  const [mcpDebugTtl, setMcpDebugTtl] = useState(15);
  const [mcpAudit, setMcpAudit] = useState([]);
  const [activeAgentTab, setActiveAgentTab] = useState("antigravity");
  const [revealedToken, setRevealedToken] = useState(null);
  const [showCreateIdentity, setShowCreateIdentity] = useState(false);
  const [editingIdentityId, setEditingIdentityId] = useState(null);
  const [identityForm, setIdentityForm] = useState({
    name: "",
    agent_alias: "",
    mode: "read_only",
    scopes: [...DEFAULT_READ_ONLY_SCOPE_LIST],
    allowed_pops: "",
    allowed_asns: "",
    ip_allowlist: "",
    rate_limit_per_min: 60,
    require_tls: true,
  });
  const [mcpServers, setMcpServers] = useState([]);
  const [mcpSwitches, setMcpSwitches] = useState([]);
  const [serverModal, setServerModal] = useState(null);
  const [mcpCollab, setMcpCollab] = useState({ agents: [], memory: [], messages: [], locks: [] });
  const [collabMsgForm, setCollabMsgForm] = useState({ to_alias: "all", channel: "general", subject: "", body: "" });
  const [collabMemForm, setCollabMemForm] = useState({ namespace: "ops", key: "", summary: "", value_text: "" });
  const [heartbeatModal, setHeartbeatModal] = useState(false);
  const [heartbeatToken, setHeartbeatToken] = useState("");

  const activeTenant = useMemo(
    () => tenants.find((t) => Number(t.id) === Number(selectedTenantId)) || tenants[0] || null,
    [tenants, selectedTenantId]
  );

  const copyText = async (text, label = "Copied") => {
    try {
      await navigator.clipboard.writeText(String(text || ""));
      toast({ icon: "success", title: label, text: "Copied to clipboard." });
    } catch {
      toast({ icon: "warning", title: "Copy failed", text: "Select and copy manually." });
    }
  };

  // Load top-level status & tenants
  const loadCore = useCallback(async (preferredTenantId = null) => {
    try {
      const [stRes, tenRes, mcpSetRes] = await Promise.all([
        apiGet("/commerce/status"),
        apiGet("/admin/commerce/tenants"),
        apiGet("/admin/mcp-v2/settings").catch(() => ({ mcp_bridge_v2_enabled: false })),
      ]);
      setCommerceEnabled(Boolean(stRes?.commerce_enabled));
      setDunningAutoEnabled(Boolean(stRes?.dunning_auto_enabled));
      setDemoMode(Boolean(stRes?.demo_mode));
      setDemoTenantId(stRes?.demo_tenant_id ?? null);
      setMcpV2Enabled(Boolean(mcpSetRes?.mcp_bridge_v2_enabled));

      const tList = Array.isArray(tenRes?.tenants) ? tenRes.tenants : [];
      setTenants(tList);
      if (tList.length > 0) {
        setSelectedTenantId((prev) => {
          if (preferredTenantId && tList.some((x) => Number(x.id) === Number(preferredTenantId))) {
            return Number(preferredTenantId);
          }
          if (tList.some((x) => Number(x.id) === Number(prev))) return prev;
          const def = tList.find((x) => x.is_default) || tList[0];
          return Number(def.id);
        });
      }
    } catch (err) {
      toast({ icon: "error", title: "Failed to load commerce status", text: err.message });
    }
  }, [toast]);

  // Sync tenant form when activeTenant changes
  useEffect(() => {
    if (!activeTenant) return;
    setTenantForm({
      legal_name: activeTenant.legal_name || "",
      country_code: activeTenant.country_code || "EU",
      default_currency: activeTenant.default_currency || "EUR",
      tax_id: activeTenant.tax_id || "",
      timezone: activeTenant.timezone || "UTC",
      billing_email: activeTenant.billing_email || "",
      address: activeTenant.address || "",
      e_invoice_enabled: Boolean(activeTenant.e_invoice_enabled),
      e_invoice_provider: activeTenant.e_invoice_provider || "",
      trial_post_policy: activeTenant.trial_post_policy || "suspend",
      is_default: Boolean(activeTenant.is_default),
    });
    setTestCurrency(activeTenant.default_currency || "EUR");
    setWizardCurrencyFilter(activeTenant.default_currency || "");
  }, [activeTenant]);

  // Tab loaders (strictly scoped by selectedTenantId!)
  const loadTabData = useCallback(
    async (tab, tid) => {
      if (!tid) return;
      try {
        if (tab === "tenants") {
          const catRes = await apiGet(`/admin/commerce/catalog?tenant_id=${tid}`);
          setCatalog(Array.isArray(catRes?.products) ? catRes.products : []);
        } else if (tab === "payments") {
          const curQ = wizardCurrencyFilter ? `&currency=${encodeURIComponent(wizardCurrencyFilter)}` : "";
          const [matRes, eligRes, cfgRes] = await Promise.all([
            apiGet("/admin/commerce/payments/matrix"),
            apiGet(`/admin/commerce/payments/eligible?tenant_id=${tid}${curQ}`),
            apiGet(`/admin/commerce/payments/configs?tenant_id=${tid}`),
          ]);
          setPaymentMatrix(matRes);
          setEligibleData(eligRes);
          const cfgs = Array.isArray(cfgRes?.configs) ? cfgRes.configs : [];
          setProviderConfigs(cfgs);
          setSelectedProvider((prev) => {
            const eligIds = (eligRes?.eligible_providers || []).map((p) => p.provider_id);
            if (prev && eligIds.includes(prev)) return prev;
            return eligIds[0] || cfgs[0]?.provider_id || "";
          });
        } else if (tab === "orders") {
          const [wsRes, payRes, whRes] = await Promise.all([
            apiGet(`/commerce/orders?scope=all&tenant_id=${tid}`).catch(() => ({
              orders: [],
              quotes: [],
              invoices: [],
              subscriptions: [],
              disabled: true,
            })),
            apiGet(`/admin/commerce/payments?tenant_id=${tid}`),
            apiGet("/admin/commerce/payments/webhooks?limit=60"),
          ]);
          setWorkspaceData({
            orders: Array.isArray(wsRes?.orders) ? wsRes.orders : [],
            quotes: Array.isArray(wsRes?.quotes) ? wsRes.quotes : [],
            invoices: Array.isArray(wsRes?.invoices) ? wsRes.invoices : [],
            subscriptions: Array.isArray(wsRes?.subscriptions) ? wsRes.subscriptions : [],
            disabled: Boolean(wsRes?.disabled),
          });
          setPaymentsList(Array.isArray(payRes?.payments) ? payRes.payments : []);
          setWebhookEvents(Array.isArray(whRes?.events) ? whRes.events : []);
        } else if (tab === "provisioning") {
          const [jobsRes, thrRes] = await Promise.all([
            apiGet(`/admin/commerce/provisioning/jobs?tenant_id=${tid}`),
            apiGet(`/admin/commerce/quality-thresholds?tenant_id=${tid}`),
          ]);
          setProvJobs(Array.isArray(jobsRes?.jobs) ? jobsRes.jobs : []);
          setQualityThresholds(Array.isArray(thrRes?.thresholds) ? thrRes.thresholds : []);
        } else if (tab === "dunning") {
          const [polRes, evRes, wsRes] = await Promise.all([
            apiGet(`/admin/commerce/dunning/policy?tenant_id=${tid}`),
            apiGet(`/admin/commerce/dunning/events?tenant_id=${tid}&include_dry_run=${includeDryRunEvents ? "true" : "false"}`),
            apiGet(`/commerce/orders?scope=all&tenant_id=${tid}`).catch(() => ({ subscriptions: [] })),
          ]);
          if (polRes?.policy) {
            setDunningPolicy(polRes.policy);
            setPreNoticeInput((polRes.policy.pre_notice_days || [7, 3, 1]).join(", "));
          }
          setDunningEvents(Array.isArray(evRes?.events) ? evRes.events : []);
          if (Array.isArray(wsRes?.subscriptions)) {
            setWorkspaceData((prev) => ({ ...prev, subscriptions: wsRes.subscriptions }));
          }
        } else if (tab === "mcp") {
          const [hRes, idRes, profRes, dbgRes, audRes, srvRes, colRes] = await Promise.all([
            apiGet(`/admin/mcp-v2/health?tenant_id=${tid}`),
            apiGet(`/admin/mcp-v2/identities?tenant_id=${tid}`),
            apiGet("/admin/mcp-v2/profiles"),
            apiGet("/admin/mcp-v2/debug"),
            apiGet(`/admin/mcp-v2/audit?tenant_id=${tid}&limit=80`),
            apiGet(`/admin/mcp-v2/servers?tenant_id=${tid}`).catch(() => ({ servers: [], switches: [] })),
            apiGet(`/admin/mcp-v2/collab?tenant_id=${tid}`).catch(() => ({ agents: [], memory: [], messages: [], locks: [] })),
          ]);
          setMcpHealth(hRes);
          setMcpIdentities(Array.isArray(idRes?.identities) ? idRes.identities : []);
          setMcpProfiles(profRes);
          setMcpDebug(dbgRes || { mcp_debug_enabled: false, debug_expires_at: null, max_ttl_minutes: 60 });
          setMcpAudit(Array.isArray(audRes?.audit) ? audRes.audit : []);
          setMcpServers(Array.isArray(srvRes?.servers) ? srvRes.servers : []);
          setMcpSwitches(Array.isArray(srvRes?.switches) ? srvRes.switches : []);
          setMcpCollab({
            agents: Array.isArray(colRes?.agents) ? colRes.agents : [],
            memory: Array.isArray(colRes?.memory) ? colRes.memory : [],
            messages: Array.isArray(colRes?.messages) ? colRes.messages : [],
            locks: Array.isArray(colRes?.locks) ? colRes.locks : [],
          });
        }
      } catch (err) {
        toast({ icon: "error", title: "Failed to load tab data", text: err.message });
      }
    },
    [toast, wizardCurrencyFilter, includeDryRunEvents]
  );

  useEffect(() => {
    setLoading(true);
    loadCore().finally(() => setLoading(false));
  }, [loadCore]);

  useEffect(() => {
    setShowAllIneligible(false);
  }, [providerContinentTab, selectedTenantId, wizardCurrencyFilter]);

  useEffect(() => {
    if (!selectedTenantId) return;
    loadTabData(activeTab, selectedTenantId);
  }, [activeTab, selectedTenantId, loadTabData]);

  // Populate Payment Wizard credentials form when provider or env changes
  const selectedProviderSpec = useMemo(() => {
    const all = [
      ...(paymentMatrix?.providers || []),
      ...(paymentMatrix?.interface_only_providers || []),
    ];
    return all.find((p) => p.provider_id === selectedProvider) || null;
  }, [paymentMatrix, selectedProvider]);

  const selectedProviderEntry = useMemo(
    () => providerConfigs.find((c) => c.provider_id === selectedProvider) || null,
    [providerConfigs, selectedProvider]
  );

  const activeEnvConfig = useMemo(() => {
    if (!selectedProviderEntry) return null;
    return selectedProviderEntry[wizardEnv] || null;
  }, [selectedProviderEntry, wizardEnv]);

  useEffect(() => {
    if (!selectedProviderSpec) return;
    const pubInit = {};
    for (const f of selectedProviderSpec.public_fields || []) {
      pubInit[f] = activeEnvConfig?.public_config?.[f] ?? "";
    }
    const secInit = {};
    for (const f of selectedProviderSpec.secret_fields || []) {
      secInit[f] = activeEnvConfig?.secrets_masked?.[f] ? MASK_SENTINEL : "";
    }
    setCredPublic(pubInit);
    setCredSecrets(secInit);
    setCredCaps(activeEnvConfig?.account_capabilities || {});
    setSandboxEnabled(activeEnvConfig ? Boolean(activeEnvConfig.enabled) : true);
    setLatestTestReport(
      activeEnvConfig?.last_test_report && Object.keys(activeEnvConfig.last_test_report).length > 0
        ? activeEnvConfig.last_test_report
        : null
    );
    setConfirmLiveCheck(false);
  }, [selectedProviderSpec, activeEnvConfig, wizardEnv, selectedProvider]);

  // --- Top Control Bar Actions ---
  const handleToggleCommerce = async (nextVal) => {
    setBusyAction("toggle_commerce");
    try {
      const res = await apiSend("/admin/commerce/toggle", "PUT", { commerce_enabled: nextVal });
      setCommerceEnabled(Boolean(res?.commerce_enabled));
      toast({
        icon: "success",
        title: nextVal ? "Sales & Billing Module Enabled" : "Sales & Billing Module Disabled",
        text: nextVal
          ? "Member Store & Billing routes are now active."
          : "Store & Billing routes are hidden and disabled.",
      });
      if (activeTab === "orders") loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Toggle Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleToggleDunning = async (nextVal) => {
    setBusyAction("toggle_dunning");
    try {
      const res = await apiSend("/admin/commerce/toggle", "PUT", { dunning_auto_enabled: nextVal });
      setDunningAutoEnabled(Boolean(res?.dunning_auto_enabled));
      toast({
        icon: nextVal ? "warning" : "info",
        title: nextVal ? "Auto Dunning (+7d / +30d) Enabled" : "Auto Dunning Disabled",
        text: nextVal
          ? "Automated +7d suspend and +30d cancel cycles can now execute."
          : "Automated dunning execution is paused (Dry-Run remains available).",
      });
      if (activeTab === "dunning") loadTabData("dunning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Toggle Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleToggleMcpV2 = async (nextVal) => {
    setBusyAction("toggle_mcp");
    try {
      const res = await apiSend("/admin/mcp-v2/settings", "PUT", { mcp_bridge_v2_enabled: nextVal });
      setMcpV2Enabled(Boolean(res?.mcp_bridge_v2_enabled));
      toast({
        icon: "success",
        title: nextVal ? "MCP Bridge v2 Enabled" : "MCP Bridge v2 Disabled",
        text: nextVal ? "Scoped NOC MCP v2 endpoints are active." : "MCP Bridge v2 endpoints are closed.",
      });
      if (activeTab === "mcp") loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Toggle Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleSeedDemo = async () => {
    setBusyAction("seed_demo");
    try {
      const res = await apiSend("/admin/commerce/demo/seed", "POST", {});
      toast({
        icon: "success",
        title: "Isolated Demo Seeded (Simulated)",
        text: `Demo tenant '${res?.demo_tenant?.slug || "demo-ix-eu"}' created with ${res?.products_seeded || 0} products (AS${res?.sample_asn || 64550}). Zero production impact.`,
      });
      await loadCore(res?.demo_tenant?.id || null);
      if (res?.demo_tenant?.id) {
        await loadTabData(activeTab, res.demo_tenant.id);
      }
    } catch (err) {
      toast({ icon: "error", title: "Seed Demo Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleResetDemo = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Reset Isolated Demo Tenant?",
      text: "This removes ONLY the simulated 'demo-ix-eu' tenant and its demo rows. Live tenants and production data are never touched.",
      confirmText: "Reset Demo",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setBusyAction("reset_demo");
    try {
      const res = await apiSend("/admin/commerce/demo/reset", "POST", {});
      toast({
        icon: "success",
        title: "Isolated Demo Reset",
        text: res?.removed ? "Demo tenant purged cleanly." : (res?.detail || "Demo tenant was not present."),
      });
      await loadCore(1);
      await loadTabData(activeTab, 1);
    } catch (err) {
      toast({ icon: "error", title: "Reset Demo Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  // --- Tab 1: Tenant & Catalog Handlers ---
  const handleSaveTenant = async (e) => {
    e.preventDefault();
    if (!activeTenant || !tenantForm) return;
    setBusyAction("save_tenant");
    try {
      await apiSend(`/admin/commerce/tenants/${activeTenant.id}`, "PUT", tenantForm);
      toast({ icon: "success", title: "Merchant Tenant Updated", text: `${tenantForm.legal_name} (${tenantForm.country_code})` });
      await loadCore(activeTenant.id);
    } catch (err) {
      toast({ icon: "error", title: "Update Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleCreateTenant = async (e) => {
    e.preventDefault();
    setBusyAction("create_tenant");
    try {
      const res = await apiSend("/admin/commerce/tenants", "POST", newTenantForm);
      toast({ icon: "success", title: "Merchant Tenant Created", text: res?.tenant?.legal_name || newTenantForm.legal_name });
      setShowCreateTenant(false);
      setNewTenantForm({
        slug: "",
        legal_name: "",
        country_code: "DE",
        default_currency: "EUR",
        tax_id: "",
        timezone: "Europe/Berlin",
        billing_email: "",
        address: "",
        e_invoice_enabled: false,
        e_invoice_provider: "",
        trial_post_policy: "suspend",
        is_default: false,
      });
      await loadCore(res?.tenant?.id || null);
    } catch (err) {
      toast({ icon: "error", title: "Create Tenant Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const openCreateProduct = () => {
    setProductModal({
      mode: "create",
      form: {
        sku: "",
        name: "",
        description: "",
        product_type: "ix_port",
        pop_name: "",
        access_type: "physical_port",
        physical_port_speed_mbps: 10000,
        service_rate_limit_mbps: 10000,
        speed_display_note: "",
        commitment_months: 12,
        pricing_model: "fixed",
        setup_fee_major: "250.00",
        recurring_fee_major: "400.00",
        currency: activeTenant?.default_currency || "EUR",
        tax_rate_pct: "20",
        billing_cycle: "monthly",
        due_days: 14,
        trial_days: 30,
        trial_requires_card: false,
        trial_post_policy: "suspend",
        requires_contract: true,
        requires_existing_access: false,
        stock_total: -1,
        supported_technically: true,
        is_active: true,
      },
    });
  };

  const openEditProduct = (p) => {
    setProductModal({
      mode: "edit",
      productId: p.id,
      form: {
        sku: p.sku || "",
        name: p.name || "",
        description: p.description || "",
        product_type: p.product_type || "ix_port",
        pop_name: p.pop_name || "",
        access_type: p.access_type || "physical_port",
        physical_port_speed_mbps: Number(p.physical_port_speed_mbps || 0),
        service_rate_limit_mbps: Number(p.service_rate_limit_mbps || 0),
        speed_display_note: p.speed_display_note || "",
        commitment_months: Number(p.commitment_months || 0),
        pricing_model: p.pricing_model || "fixed",
        setup_fee_major: minorToDecimal(p.setup_fee_minor || 0),
        recurring_fee_major: minorToDecimal(p.recurring_fee_minor || 0),
        currency: p.currency || activeTenant?.default_currency || "EUR",
        tax_rate_pct: bpsToPercent(p.tax_rate_bps || 0),
        billing_cycle: p.billing_cycle || "monthly",
        due_days: Number(p.due_days || 14),
        trial_days: Number(p.trial_days || 30),
        trial_requires_card: Boolean(p.trial_requires_card),
        trial_post_policy: p.trial_post_policy || "suspend",
        requires_contract: Boolean(p.requires_contract),
        requires_existing_access: Boolean(p.requires_existing_access),
        stock_total: Number(p.stock_total ?? -1),
        supported_technically: Boolean(p.supported_technically),
        is_active: Boolean(p.is_active),
      },
    });
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (!productModal) return;
    const f = productModal.form;
    const payload = {
      tenant_id: selectedTenantId,
      name: f.name,
      description: f.description,
      product_type: f.product_type,
      pop_name: f.pop_name,
      access_type: f.access_type,
      physical_port_speed_mbps: Number(f.physical_port_speed_mbps || 0),
      service_rate_limit_mbps: Number(f.service_rate_limit_mbps || 0),
      speed_display_note: f.speed_display_note,
      commitment_months: Number(f.commitment_months || 0),
      pricing_model: f.pricing_model,
      setup_fee_minor: f.pricing_model === "free" ? 0 : decimalToMinor(f.setup_fee_major),
      recurring_fee_minor: f.pricing_model === "free" ? 0 : decimalToMinor(f.recurring_fee_major),
      currency: String(f.currency || "EUR").toUpperCase(),
      tax_rate_bps: percentToBps(f.tax_rate_pct),
      billing_cycle: f.billing_cycle,
      due_days: Number(f.due_days || 14),
      trial_days: Number(f.trial_days || 30),
      trial_requires_card: Boolean(f.trial_requires_card),
      trial_post_policy: f.trial_post_policy,
      requires_contract: Boolean(f.requires_contract),
      requires_existing_access: Boolean(f.requires_existing_access),
      stock_total: Number(f.stock_total ?? -1),
      supported_technically: Boolean(f.supported_technically),
      is_active: Boolean(f.is_active),
    };
    setBusyAction("save_product");
    try {
      if (productModal.mode === "create") {
        await apiSend("/admin/commerce/catalog", "POST", { ...payload, sku: f.sku });
        toast({ icon: "success", title: "Product Created", text: `${f.sku.toUpperCase()} added to catalog.` });
      } else {
        await apiSend(`/admin/commerce/catalog/${productModal.productId}?tenant_id=${selectedTenantId}`, "PUT", payload);
        toast({ icon: "success", title: "Product Updated", text: `${f.name} updated.` });
      }
      setProductModal(null);
      await loadTabData("tenants", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Save Product Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleDeleteProduct = async (p) => {
    const ok = await swal({
      icon: "warning",
      title: `Delete ${p.sku}?`,
      text: "If referenced by existing orders/quotes, the product will be safely soft-disabled instead of deleted.",
      confirmText: "Delete / Disable",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      const res = await apiSend(`/admin/commerce/catalog/${p.id}?tenant_id=${selectedTenantId}`, "DELETE");
      toast({
        icon: "success",
        title: res?.soft_deleted ? "Product Soft-Disabled" : "Product Deleted",
        text: `${p.sku} removed from active catalog.`,
      });
      await loadTabData("tenants", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Delete Failed", text: err.message });
    }
  };

  // --- Tab 2: Payment Wizard Handlers ---
  const handleSaveProviderConfig = async (e) => {
    e.preventDefault();
    if (!selectedProvider) return;
    setBusyAction("save_provider");
    try {
      const body = {
        tenant_id: selectedTenantId,
        mode: wizardEnv,
        enabled: wizardEnv === "sandbox" ? sandboxEnabled : undefined,
        public_config: credPublic,
        secrets: credSecrets,
        account_capabilities: credCaps,
      };
      await apiSend(`/admin/commerce/payments/configs/${selectedProvider}`, "PUT", body);
      toast({
        icon: "success",
        title: "Credentials Saved in Vault",
        text: `${selectedProvider} (${wizardEnv}) configuration saved and secrets encrypted.`,
      });
      await loadTabData("payments", selectedTenantId);
      setWizardStep(6);
    } catch (err) {
      toast({ icon: "error", title: "Save Credentials Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRunProviderTest = async () => {
    if (!selectedProvider) return;
    setBusyAction("test_provider");
    try {
      const res = await apiSend(`/admin/commerce/payments/configs/${selectedProvider}/test`, "POST", {
        tenant_id: selectedTenantId,
        mode: wizardEnv,
        currency: String(testCurrency || activeTenant?.default_currency || "EUR").toUpperCase(),
        amount_minor: Math.max(100, decimalToMinor(testAmountStr)),
        simulate: true,
      });
      setLatestTestReport(res?.report || null);
      toast({
        icon: res?.ok ? "success" : "warning",
        title: res?.ok ? "Verification Test Passed" : "Verification Test Reported Issues",
        text: res?.ok
          ? `Provider '${selectedProvider}' (${wizardEnv}) marked Tested. Live activation remains a separate explicit step.`
          : "Review the structured test report in Step 8.",
      });
      await loadTabData("payments", selectedTenantId);
      setWizardStep(8);
    } catch (err) {
      toast({ icon: "error", title: "Test Execution Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleActivateLive = async () => {
    if (!selectedProvider || !confirmLiveCheck) return;
    setBusyAction("activate_live");
    try {
      await apiSend(`/admin/commerce/payments/configs/${selectedProvider}/activate-live`, "POST", {
        tenant_id: selectedTenantId,
        confirm_live_activation: true,
      });
      toast({
        icon: "success",
        title: "Provider Live Ready!",
        text: `${selectedProvider} is now Live Ready & Enabled for checkout on ${activeTenant?.legal_name || `Tenant #${selectedTenantId}`}.`,
      });
      setConfirmLiveCheck(false);
      await loadTabData("payments", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Live Activation Blocked", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  // --- Tab 3: Orders, Quotes, Invoices, Payments Handlers ---
  const openAuthPdf = async (apiPath, filename = "document.pdf") => {
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/v1${apiPath}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      toast({ icon: "error", title: `Could not open ${filename}`, text: err.message });
    }
  };

  const handleSaveQuote = async (e) => {
    e.preventDefault();
    if (!quoteModal) return;
    setBusyAction("save_quote");
    try {
      await apiSend(`/admin/commerce/quotes/${quoteModal.id}?tenant_id=${selectedTenantId}`, "PUT", {
        setup_fee_minor: decimalToMinor(quoteModal.setup_major),
        recurring_fee_minor: decimalToMinor(quoteModal.recurring_major),
        tax_rate_bps: percentToBps(quoteModal.tax_pct),
        currency: String(quoteModal.currency || "EUR").toUpperCase(),
        billing_cycle: quoteModal.billing_cycle,
        commitment_months: Number(quoteModal.commitment_months || 0),
        valid_until: quoteModal.valid_until ? new Date(quoteModal.valid_until).toISOString().replace(/\.\d{3}Z$/, "Z") : undefined,
        status: quoteModal.status,
        notes: quoteModal.notes,
      });
      toast({ icon: "success", title: "Quote Updated & Priced", text: `${quoteModal.quote_number} saved (new price version).` });
      setQuoteModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Quote Update Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleSaveEDoc = async (e) => {
    e.preventDefault();
    if (!edocModal) return;
    setBusyAction("save_edoc");
    try {
      await apiSend(`/admin/commerce/invoices/${edocModal.id}/e-document?tenant_id=${selectedTenantId}`, "PUT", {
        e_document_status: edocModal.e_document_status,
        e_document_ref: edocModal.e_document_ref,
      });
      toast({ icon: "success", title: "Official e-Document Ref Saved", text: edocModal.invoice_number });
      setEdocModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "e-Document Save Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleDeferInvoice = async (e) => {
    e.preventDefault();
    if (!deferModal) return;
    setBusyAction("defer_inv");
    try {
      const iso = deferModal.deferred_until.includes("T")
        ? new Date(deferModal.deferred_until).toISOString()
        : `${deferModal.deferred_until}T23:59:59Z`;
      await apiSend(`/admin/commerce/invoices/${deferModal.id}/defer`, "POST", {
        deferred_until: iso,
        reason: deferModal.reason,
      });
      toast({ icon: "success", title: "Invoice Due Date Deferred", text: `${deferModal.invoice_number} deferred until ${deferModal.deferred_until}.` });
      setDeferModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Defer Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRefundPayment = async (e) => {
    e.preventDefault();
    if (!refundModal) return;
    setBusyAction("refund_pay");
    try {
      const amtMinor = refundModal.amount_major.trim() ? decimalToMinor(refundModal.amount_major) : undefined;
      const res = await apiSend(`/admin/commerce/payments/${refundModal.id}/refund`, "POST", {
        amount_minor: amtMinor,
        reason: refundModal.reason,
        simulate: true,
      });
      toast({ icon: "success", title: "Refund Processed", text: `Refund ${res?.refund_id || ""} (${res?.payment_status || "refunded"})` });
      setRefundModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Refund Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleReconcileWire = async (e) => {
    e.preventDefault();
    if (!wireModal) return;
    setBusyAction("reconcile_wire");
    try {
      const res = await apiSend(`/admin/commerce/payments/${wireModal.id}/reconcile-wire`, "POST", {
        reference_code: wireModal.reference_code,
        received_amount_minor: wireModal.received_major.trim() ? decimalToMinor(wireModal.received_major) : undefined,
        currency: wireModal.currency,
        bank_tx_id: wireModal.bank_tx_id,
        note: wireModal.note,
      });
      toast({ icon: "success", title: "Bank Wire Reconciled", text: `Outcome: ${res?.outcome || "settled"}` });
      setWireModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Wire Reconciliation Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleDisputePayment = async (e) => {
    e.preventDefault();
    if (!disputeModal) return;
    setBusyAction("dispute_pay");
    try {
      await apiSend(`/admin/commerce/payments/${disputeModal.id}/dispute`, "POST", {
        reason: disputeModal.reason,
        provider_dispute_id: disputeModal.provider_dispute_id,
        note: disputeModal.note,
      });
      toast({
        icon: "warning",
        title: "Payment Marked Disputed",
        text: "Invoice status set to 'disputed' and +7d/+30d automated dunning is now frozen.",
      });
      setDisputeModal(null);
      await loadTabData("orders", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Dispute Action Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  // --- Tab 4: Provisioning & IPv4/IPv6 QA Handlers ---
  const handleConfirmCrossConnect = async (e) => {
    e.preventDefault();
    if (!crossConnectModal) return;
    setBusyAction("confirm_xc");
    try {
      const res = await apiSend(`/admin/commerce/provisioning/${crossConnectModal.id}/confirm-cross-connect`, "POST", {
        cross_connect_confirmed: crossConnectModal.cross_connect_confirmed,
        link_up_confirmed: crossConnectModal.link_up_confirmed,
        patch_panel_ref: crossConnectModal.patch_panel_ref,
        switch_port: crossConnectModal.switch_port,
        optical_rx_dbm: crossConnectModal.optical_rx_dbm !== "" ? Number(crossConnectModal.optical_rx_dbm) : null,
        note: crossConnectModal.note,
      });
      toast({ icon: "success", title: "Physical Cross-Connect Confirmed", text: `Job #${crossConnectModal.id} completed & service delivered.` });
      setCrossConnectModal(null);
      if (res?.quality_check) setQaResultModal(res.quality_check);
      await loadTabData("provisioning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Cross-Connect Confirmation Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleCompleteManualJob = async (e) => {
    e.preventDefault();
    if (!manualCompleteModal) return;
    setBusyAction("complete_manual");
    try {
      await apiSend(`/admin/commerce/provisioning/${manualCompleteModal.id}/complete-manual`, "POST", {
        delivered: manualCompleteModal.delivered,
        note: manualCompleteModal.note,
      });
      toast({ icon: "success", title: "Manual Job Completed", text: `Provisioning job #${manualCompleteModal.id} marked completed.` });
      setManualCompleteModal(null);
      await loadTabData("provisioning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Complete Manual Job Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRunQualityCheck = async (subId) => {
    if (!subId) return;
    setBusyAction(`qa_${subId}`);
    try {
      const res = await apiSend(`/admin/commerce/quality-checks/subscriptions/${subId}/run`, "POST", {
        tenant_id: selectedTenantId,
        trigger: "manual_admin",
      });
      setQaResultModal(res);
      toast({
        icon: res?.overall_passed ? "success" : "warning",
        title: `IPv4/IPv6 QA ${res?.overall_passed ? "Passed" : "Warning"}`,
        text: `Subscription #${subId}: IPv4=${res?.ipv4_passed ? "PASS" : "FAIL"} · IPv6=${res?.ipv6_passed ? "PASS" : "FAIL"}`,
      });
    } catch (err) {
      toast({ icon: "error", title: "Quality Check Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleSaveThreshold = async (e) => {
    e.preventDefault();
    setBusyAction("save_thr");
    try {
      await apiSend("/admin/commerce/quality-thresholds", "PUT", {
        tenant_id: selectedTenantId,
        pop_id: thresholdForm.pop_id.trim() || "*",
        package_id: thresholdForm.package_id.trim() || "*",
        mtu_min: thresholdForm.mtu_min !== "" ? Number(thresholdForm.mtu_min) : null,
        max_latency_ms: thresholdForm.max_latency_ms !== "" ? Number(thresholdForm.max_latency_ms) : null,
        max_loss_pct: thresholdForm.max_loss_pct !== "" ? Number(thresholdForm.max_loss_pct) : null,
        expect_ipv4: thresholdForm.expect_ipv4,
        expect_ipv6: thresholdForm.expect_ipv6,
        expect_bgp_v4: thresholdForm.expect_bgp_v4,
        expect_bgp_v6: thresholdForm.expect_bgp_v6,
        member_announces_routes: thresholdForm.member_announces_routes,
      });
      toast({ icon: "success", title: "Quality Threshold Saved", text: `PoP=${thresholdForm.pop_id || "*"} / Package=${thresholdForm.package_id || "*"}` });
      await loadTabData("provisioning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Save Threshold Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  // --- Tab 5: Dunning Handlers ---
  const handleSaveDunningPolicy = async (e) => {
    e.preventDefault();
    setBusyAction("save_dunning");
    try {
      const preDays = preNoticeInput
        .split(",")
        .map((x) => parseInt(x.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      const res = await apiSend("/admin/commerce/dunning/policy", "PUT", {
        tenant_id: selectedTenantId,
        dunning_auto_enabled: Boolean(dunningPolicy.dunning_auto_enabled),
        timezone: dunningPolicy.timezone || "UTC",
        pre_notice_days: preDays.length > 0 ? preDays : [7, 3, 1],
        suspend_days_after_due: Number(dunningPolicy.suspend_days_after_due || 7),
        cancel_days_after_due: Number(dunningPolicy.cancel_days_after_due || 30),
      });
      if (res?.policy) {
        setDunningPolicy(res.policy);
        setDunningAutoEnabled(Boolean(res.policy.dunning_auto_enabled));
      }
      toast({ icon: "success", title: "Dunning Policy Saved", text: `Suspend +${dunningPolicy.suspend_days_after_due}d · Cancel +${dunningPolicy.cancel_days_after_due}d` });
    } catch (err) {
      toast({ icon: "error", title: "Save Policy Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRunDunningDryRun = async (overrideIso = null) => {
    setBusyAction("dunning_dry");
    try {
      const rawAsOf = overrideIso !== null ? overrideIso : dryRunAsOf;
      const asOfIso = rawAsOf
        ? rawAsOf.includes("T")
          ? new Date(rawAsOf).toISOString().replace(/\.\d{3}Z$/, "Z")
          : `${rawAsOf}T12:00:00Z`
        : null;
      const res = await apiSend("/admin/commerce/dunning/dry-run", "POST", {
        tenant_id: selectedTenantId,
        as_of_iso: asOfIso,
      });
      setDryRunResult(res);
      toast({
        icon: "info",
        title: "Dry-Run Simulation Complete",
        text: `${res?.summary?.actionable ?? 0} actionable · ${res?.summary?.skipped ?? 0} skipped · ${res?.summary?.blocked ?? 0} blocked.`,
      });
      await loadTabData("dunning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Dry-Run Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleReactivateSubscription = async (subId, invoiceId = null) => {
    if (!subId) return;
    setBusyAction(`react_${subId}`);
    try {
      await apiSend(`/admin/commerce/subscriptions/${subId}/reactivate`, "POST", {
        tenant_id: selectedTenantId,
        reason: "admin_verified_reactivation",
        invoice_id: invoiceId || undefined,
      });
      toast({
        icon: "success",
        title: "Suspended Service Reactivated",
        text: `Subscription #${subId} restored with preserved VLAN/IP/port.`,
      });
      await loadTabData("dunning", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Reactivation Blocked", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  // --- Tab 6: MCP Bridge v2 Handlers ---
  const handleCreateIdentity = async (e) => {
    e.preventDefault();
    setBusyAction("create_ident");
    try {
      const pops = identityForm.allowed_pops.split(",").map((x) => x.trim()).filter(Boolean);
      const asns = identityForm.allowed_asns
        .split(",")
        .map((x) => parseInt(x.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0);
      const cidrs = identityForm.ip_allowlist.split(",").map((x) => x.trim()).filter(Boolean);
      if (cidrs.length === 0) {
        toast({ icon: "warning", title: "IP Allowlist Required", text: "Enter at least one dedicated IP or CIDR (e.g. 203.0.113.10/32). Wildcard 0.0.0.0/0 is blocked." });
        setBusyAction("");
        return;
      }
      const scopes =
        identityForm.mode === "full_admin"
          ? [...ALL_SCOPE_LIST]
          : identityForm.mode === "read_only"
            ? identityForm.scopes.filter((s) => READ_ONLY_SCOPE_IDS.has(s))
            : identityForm.scopes;
      if (editingIdentityId) {
        await apiSend(`/admin/mcp-v2/identities/${editingIdentityId}`, "PUT", {
          name: identityForm.name,
          agent_alias: identityForm.agent_alias,
          mode: identityForm.mode,
          scopes,
          allowed_pops: pops,
          allowed_asns: asns,
          ip_allowlist: cidrs,
          rate_limit_per_min: Number(identityForm.rate_limit_per_min || 60),
          require_tls: Boolean(identityForm.require_tls),
        });
        toast({ icon: "success", title: "MCP Identity Updated", text: `${identityForm.name} (${identityForm.mode})` });
      } else {
        const res = await apiSend("/admin/mcp-v2/identities", "POST", {
          tenant_id: selectedTenantId,
          name: identityForm.name,
          agent_alias: identityForm.agent_alias,
          mode: identityForm.mode,
          scopes,
          allowed_pops: pops,
          allowed_asns: asns,
          ip_allowlist: cidrs,
          rate_limit_per_min: Number(identityForm.rate_limit_per_min || 60),
          require_tls: Boolean(identityForm.require_tls),
        });
        setRevealedToken({
          name: res?.name || identityForm.name,
          token: res?.service_token || "",
          prefix: res?.token_prefix || "",
        });
        toast({ icon: "success", title: "NOC Service Identity Created", text: "Copy the one-time service token now." });
      }
      setShowCreateIdentity(false);
      setEditingIdentityId(null);
      setIdentityForm({
        name: "",
        agent_alias: "",
        mode: "read_only",
        scopes: [...DEFAULT_READ_ONLY_SCOPE_LIST],
        allowed_pops: "",
        allowed_asns: "",
        ip_allowlist: "",
        rate_limit_per_min: 60,
        require_tls: true,
      });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: editingIdentityId ? "Update Identity Failed" : "Create Identity Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleCollabPostMessage = async (e) => {
    e.preventDefault();
    if (!collabMsgForm.body.trim()) return;
    setBusyAction("collab_msg");
    try {
      await apiSend("/admin/mcp-v2/collab/message", "POST", {
        tenant_id: selectedTenantId,
        to_alias: collabMsgForm.to_alias || "all",
        channel: collabMsgForm.channel || "general",
        subject: collabMsgForm.subject || "",
        body: collabMsgForm.body,
      });
      setCollabMsgForm((p) => ({ ...p, subject: "", body: "" }));
      toast({ icon: "success", title: "Message Dispatched to MCP Agents", text: `Target: ${collabMsgForm.to_alias || "all"}` });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Broadcast Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleCollabSaveMemory = async (e) => {
    e.preventDefault();
    if (!collabMemForm.key.trim()) return;
    setBusyAction("collab_mem");
    try {
      let parsedVal = { note: collabMemForm.value_text };
      try {
        if (collabMemForm.value_text.trim().startsWith("{") || collabMemForm.value_text.trim().startsWith("[")) {
          parsedVal = JSON.parse(collabMemForm.value_text);
        }
      } catch {}
      await apiSend("/admin/mcp-v2/collab/memory", "POST", {
        tenant_id: selectedTenantId,
        namespace: collabMemForm.namespace || "ops",
        key: collabMemForm.key.trim(),
        summary: collabMemForm.summary.trim(),
        value: parsedVal,
        action: "upsert",
      });
      setCollabMemForm({ namespace: "ops", key: "", summary: "", value_text: "" });
      toast({ icon: "success", title: "Shared Context Saved", text: "All connected MCP agents can now read this entry." });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Save Shared Context Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleCollabDeleteMemory = async (entry) => {
    setBusyAction(`del_mem_${entry.id}`);
    try {
      await apiSend("/admin/mcp-v2/collab/memory", "POST", {
        tenant_id: selectedTenantId,
        namespace: entry.namespace,
        key: entry.key,
        action: "delete",
      });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Delete Entry Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleSaveServer = async (e) => {
    e.preventDefault();
    if (!serverModal) return;
    setBusyAction("save_srv");
    try {
      const payload = {
        tenant_id: selectedTenantId,
        name: serverModal.name,
        role: serverModal.role || "ix_switch",
        vendor_os: serverModal.vendor_os || "mikrotik",
        host: serverModal.host,
        port: Number(serverModal.port || 22),
        protocol: "ssh",
        username: serverModal.username,
        auth_type: serverModal.auth_type || "password",
        password: serverModal.password || "",
        ssh_private_key: serverModal.ssh_private_key || "",
        router_ip_restriction_note: serverModal.router_ip_restriction_note || "",
        read_only_only: Boolean(serverModal.read_only_only),
        notes: serverModal.notes || "",
        is_active: true,
      };
      if (serverModal.id) {
        await apiSend(`/admin/mcp-v2/servers/${serverModal.id}`, "PUT", payload);
        toast({ icon: "success", title: "Managed IX Server Updated", text: `${serverModal.name} (${serverModal.host})` });
      } else {
        await apiSend("/admin/mcp-v2/servers", "POST", payload);
        toast({ icon: "success", title: "Managed IX Server Saved (Encrypted)", text: `${serverModal.name} (${serverModal.host})` });
      }
      setServerModal(null);
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Save Server Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleTestServer = async (srv) => {
    setBusyAction(`test_srv_${srv.id}`);
    try {
      const res = await apiSend(`/admin/mcp-v2/servers/${srv.id}/test`, "POST", {});
      toast({
        icon: res?.ok ? "success" : "error",
        title: res?.ok ? `SSH Connected: ${srv.name}` : `SSH Test Failed: ${srv.name}`,
        text: (res?.stdout || res?.stderr || "Check host, port, credentials, and router IP firewall.").slice(0, 220),
      });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "SSH Test Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleDeleteServer = async (srv) => {
    const ok = await swal({
      icon: "warning",
      title: `Remove Managed Server '${srv.name}'?`,
      text: "Stored encrypted SSH credentials will be deleted permanently.",
      confirmText: "Delete Server",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setBusyAction(`del_srv_${srv.id}`);
    try {
      await apiSend(`/admin/mcp-v2/servers/${srv.id}`, "DELETE");
      toast({ icon: "success", title: "Server Removed", text: srv.name });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Delete Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRotateIdentity = async (ident) => {
    const ok = await swal({
      icon: "warning",
      title: `Rotate Token for '${ident.name}'?`,
      text: "The previous token will stop working immediately.",
      confirmText: "Rotate Token",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setBusyAction(`rot_${ident.id}`);
    try {
      const res = await apiSend(`/admin/mcp-v2/identities/${ident.id}/rotate`, "POST", {});
      setRevealedToken({
        name: ident.name,
        token: res?.service_token || "",
        prefix: res?.token_prefix || "",
      });
      toast({ icon: "success", title: "Token Rotated", text: "Copy the new token immediately." });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Rotate Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleRevokeIdentity = async (ident) => {
    const ok = await swal({
      icon: "warning",
      title: `Revoke '${ident.name}'?`,
      text: "Revoked identities are permanently disabled and cannot be rotated.",
      confirmText: "Revoke Permanently",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setBusyAction(`rev_${ident.id}`);
    try {
      await apiSend(`/admin/mcp-v2/identities/${ident.id}/revoke`, "POST", {});
      toast({ icon: "success", title: "Identity Revoked", text: ident.name });
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Revoke Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleToggleMcpDebug = async (enabled) => {
    setBusyAction("mcp_debug");
    try {
      const res = await apiSend("/admin/mcp-v2/debug", "PUT", {
        enabled,
        ttl_minutes: Math.min(60, Math.max(1, Number(mcpDebugTtl || 15))),
      });
      setMcpDebug(res);
      toast({
        icon: enabled ? "warning" : "info",
        title: enabled ? "Redacted Debug Mode Activated" : "Debug Mode Disabled",
        text: enabled ? `Auto-expires at ${res?.debug_expires_at} (redaction enforced).` : "Debug tracing turned off.",
      });
    } catch (err) {
      toast({ icon: "error", title: "Debug Mode Update Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const handleTestHeartbeat = async (e) => {
    e.preventDefault();
    if (!heartbeatToken.trim()) {
      await loadTabData("mcp", selectedTenantId);
      setHeartbeatModal(false);
      toast({ icon: "info", title: "Health Status Refreshed", text: "Provide a service token to send a live heartbeat sample." });
      return;
    }
    setBusyAction("test_hb");
    try {
      const t0 = performance.now();
      const res = await fetch("/api/v1/mcp/v2/heartbeat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-MCP-Token": heartbeatToken.trim(),
        },
        body: JSON.stringify({ healthy: true, latency_ms: Math.round(performance.now() - t0) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      toast({ icon: "success", title: "Heartbeat Verified", text: `Identity #${data.identity_id} reported healthy at ${data.recorded_at}.` });
      setHeartbeatModal(false);
      setHeartbeatToken("");
      await loadTabData("mcp", selectedTenantId);
    } catch (err) {
      toast({ icon: "error", title: "Heartbeat Test Failed", text: err.message });
    } finally {
      setBusyAction("");
    }
  };

  const tabs = [
    { id: "tenants", label: "Tenants & Catalog", icon: Package },
    { id: "payments", label: "Payment Wizard (9 Steps)", icon: CreditCard },
    { id: "orders", label: "Orders, Quotes, Invoices & Payments", icon: Banknote },
    { id: "provisioning", label: "Provisioning & IPv4/IPv6 QA", icon: Network },
    { id: "dunning", label: "Dunning (+7d / +30d)", icon: Clock },
    { id: "mcp", label: "MCP Bridge v2 (Opt-In)", icon: Cpu },
  ];

  const webhookUrl =
    typeof window !== "undefined" && selectedProvider
      ? `${window.location.origin}/api/v1/commerce/webhooks/${selectedProvider}`
      : `/api/v1/commerce/webhooks/${selectedProvider || "{provider_id}"}`;

  const activeAgentProfile = mcpProfiles?.profiles?.[activeAgentTab] || null;

  const activeProfileCopyText = useMemo(() => {
    if (!activeAgentProfile) return "";
    if (activeAgentProfile.toml) {
      const cliPart = activeAgentProfile.cli_command ? `# 1-Click Persistent CLI Registration:\n${activeAgentProfile.cli_command}\n\n` : "";
      const pathHint = activeAgentProfile.config_toml_path ? `# Or save in ${activeAgentProfile.config_toml_path}:\n` : "";
      return `${cliPart}${pathHint}${activeAgentProfile.toml}\n# JSON alternative:\n${JSON.stringify(activeAgentProfile.json, null, 2)}`;
    }
    if (activeAgentProfile.cli_command) {
      return `# CLI:\n${activeAgentProfile.cli_command}\n\n# .mcp.json:\n${JSON.stringify(activeAgentProfile.dot_mcp_json, null, 2)}`;
    }
    if (activeAgentProfile.bridges) {
      return JSON.stringify(activeAgentProfile.bridges, null, 2);
    }
    return JSON.stringify(activeAgentProfile.config || activeAgentProfile, null, 2);
  }, [activeAgentProfile]);

  // Aggregate MCP health KPIs
  const mcpSummary = useMemo(() => {
    const idents = mcpHealth?.identities || [];
    const lastHb = idents
      .map((i) => i.last_heartbeat_at)
      .filter(Boolean)
      .sort()
      .reverse()[0];
    const lastErr = idents.find((i) => i.last_error)?.last_error || "";
    const healthyCount = idents.filter((i) => i.state === "healthy").length;
    return {
      total: idents.length,
      healthyCount,
      lastHb: lastHb || "Never",
      uptime: mcpHealth?.aggregate_uptime_pct_24h,
      lastErr,
    };
  }, [mcpHealth]);

  const suspendedSubs = useMemo(
    () => (workspaceData.subscriptions || []).filter((s) => s.service_status === "suspended"),
    [workspaceData.subscriptions]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-xs text-slate-500 gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
        <span>Loading Commerce, Billing & MCP v2 Console...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Title & Top Control Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ShoppingBag className="h-5 w-5 text-emerald-600 shrink-0" />
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                Commerce, Billing, Provisioning &amp; MCP Bridge v2
              </h1>
              {demoMode && (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                  <FlaskConical className="h-3 w-3" /> Isolated Demo Seeded (Simulated · Zero Prod Impact)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Multi-merchant IXP commerce control plane. All switches default OFF until explicitly configured and enabled.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Tenant Selector */}
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500">Tenant:</span>
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(Number(e.target.value))}
                className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none pr-1"
                aria-label="Select Merchant Tenant"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.id} {t.legal_name} ({t.country_code} · {t.default_currency})
                    {Number(t.id) === Number(demoTenantId) ? " [DEMO]" : ""}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={busyAction === "seed_demo"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              title="Creates an isolated demo tenant using simulated adapters with zero production impact"
            >
              {busyAction === "seed_demo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
              Seed Isolated Demo
            </button>
            <button
              type="button"
              onClick={handleResetDemo}
              disabled={busyAction === "reset_demo"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyAction === "reset_demo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              Reset Demo
            </button>
            <button
              type="button"
              onClick={() => {
                loadCore(selectedTenantId);
                loadTabData(activeTab, selectedTenantId);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Refresh data"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Module Feature Switches (Default OFF) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1 border-t border-slate-100">
          <ToggleSwitch
            checked={commerceEnabled}
            disabled={busyAction === "toggle_commerce"}
            onChange={handleToggleCommerce}
            label="Sales & Billing Module"
            sublabel={commerceEnabled ? "ON — Member Store & Billing Live" : "OFF (Default) — Hidden from Members"}
            accent="emerald"
          />
          <ToggleSwitch
            checked={dunningAutoEnabled}
            disabled={busyAction === "toggle_dunning"}
            onChange={handleToggleDunning}
            label="Auto Dunning (+7d / +30d)"
            sublabel={dunningAutoEnabled ? "ON — Auto Suspend/Cancel Active" : "OFF (Default) — Dry-Run Only"}
            accent="amber"
          />
          <ToggleSwitch
            checked={mcpV2Enabled}
            disabled={busyAction === "toggle_mcp"}
            onChange={handleToggleMcpV2}
            label="MCP Bridge v2 (Opt-In)"
            sublabel={mcpV2Enabled ? "ON — Scoped NOC Identities Active" : "OFF (Default) — Endpoints Closed"}
            accent="sky"
          />
        </div>
      </div>

      {/* 6 Clean Segmented Tabs */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex min-w-full sm:min-w-0 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: TENANTS & CATALOG                                          */}
      {/* ================================================================= */}
      {activeTab === "tenants" && (
        <div className="space-y-5">
          {/* Merchant Tenant Editor */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-emerald-600" />
                  Merchant Tenant Legal Entity
                  {activeTenant && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-600">
                      slug: {activeTenant.slug}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Payment provider eligibility, tax profile, and dunning timezone are strictly isolated per merchant tenant.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateTenant(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" /> Create Tenant
              </button>
            </div>

            {tenantForm && (
              <form onSubmit={handleSaveTenant} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="sm:col-span-2">
                  <label className={LABEL_CLS}>Legal Entity Name</label>
                  <input
                    required
                    value={tenantForm.legal_name}
                    onChange={(e) => setTenantForm((p) => ({ ...p, legal_name: e.target.value }))}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Country (ISO-2)</label>
                  <input
                    required
                    list="country-iso-presets"
                    maxLength={8}
                    value={tenantForm.country_code}
                    onChange={(e) => setTenantForm((p) => ({ ...p, country_code: e.target.value.toUpperCase() }))}
                    placeholder="DE, NL, GB, TR, US, BR, IN, SG, AE, NG, ZA, KE"
                    className={`${INPUT_CLS} font-mono uppercase`}
                  />
                  <datalist id="country-iso-presets">
                    {COUNTRY_PRESETS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className={LABEL_CLS}>Default Currency</label>
                  <input
                    required
                    list="currency-presets"
                    maxLength={8}
                    value={tenantForm.default_currency}
                    onChange={(e) => setTenantForm((p) => ({ ...p, default_currency: e.target.value.toUpperCase() }))}
                    className={`${INPUT_CLS} font-mono uppercase`}
                  />
                  <datalist id="currency-presets">
                    {CURRENCY_PRESETS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className={LABEL_CLS}>Tax / VAT ID</label>
                  <input
                    value={tenantForm.tax_id}
                    onChange={(e) => setTenantForm((p) => ({ ...p, tax_id: e.target.value }))}
                    placeholder="e.g. DE123456789"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Timezone</label>
                  <input
                    value={tenantForm.timezone}
                    onChange={(e) => setTenantForm((p) => ({ ...p, timezone: e.target.value }))}
                    placeholder="Europe/Istanbul, UTC"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Billing Email</label>
                  <input
                    type="email"
                    value={tenantForm.billing_email}
                    onChange={(e) => setTenantForm((p) => ({ ...p, billing_email: e.target.value }))}
                    placeholder="billing@exchange.net"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Trial Post-Policy</label>
                  <select
                    value={tenantForm.trial_post_policy}
                    onChange={(e) => setTenantForm((p) => ({ ...p, trial_post_policy: e.target.value }))}
                    className={INPUT_CLS}
                  >
                    {TRIAL_POST_POLICIES.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLS}>Registered Address</label>
                  <input
                    value={tenantForm.address}
                    onChange={(e) => setTenantForm((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Street, City, Country"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>e-Invoice Provider</label>
                  <input
                    value={tenantForm.e_invoice_provider}
                    onChange={(e) => setTenantForm((p) => ({ ...p, e_invoice_provider: e.target.value }))}
                    placeholder="e.g. GIB / Peppol / Parasut"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2">
                    <input
                      type="checkbox"
                      checked={tenantForm.e_invoice_enabled}
                      onChange={(e) => setTenantForm((p) => ({ ...p, e_invoice_enabled: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    e-Invoice Enabled
                  </label>
                  <button
                    type="submit"
                    disabled={busyAction === "save_tenant"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {busyAction === "save_tenant" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save Tenant
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Product Catalog Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Package className="h-4 w-4 text-emerald-600" />
                  Product Catalog ({catalog.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Physical port speed is tracked separately from logical service rate limits (e.g., 60G rate limit on 100G port).
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateProduct}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" /> Add Product
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">SKU / Product</th>
                    <th className="px-4 py-3">Type &amp; PoP</th>
                    <th className="px-4 py-3">Port vs Rate Limit</th>
                    <th className="px-4 py-3">Pricing</th>
                    <th className="px-4 py-3">Stock &amp; Support</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {catalog.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No catalog products in this tenant yet. Click &ldquo;Add Product&rdquo; or &ldquo;Seed Isolated Demo&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    catalog.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {p.sku} · v{p.price_version || 1}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {p.product_type}
                          </span>
                          <div className="text-[11px] text-slate-500 mt-1">
                            {p.pop_name || "Any PoP"} · {p.access_type}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          <div className="text-slate-900 font-semibold">
                            Phy: {formatMbps(p.physical_port_speed_mbps)} / Rate: {formatMbps(p.service_rate_limit_mbps)}
                          </div>
                          {p.speed_display_note && (
                            <div className="text-[10px] font-sans text-slate-500">{p.speed_display_note}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(p.pricing_model === "fixed" ? "active" : "pending")}`}>
                            {p.pricing_model}
                          </span>
                          {p.pricing_model === "fixed" && (
                            <div className="mt-1 font-mono text-[11px] text-slate-800">
                              Setup: {formatMoney(p.setup_fee_minor, p.currency)}
                              <br />
                              Rec: {formatMoney(p.recurring_fee_minor, p.currency)}/{p.billing_cycle} ({bpsToPercent(p.tax_rate_bps)}% tax)
                            </div>
                          )}
                          {p.pricing_model === "trial" && (
                            <div className="mt-1 text-[11px] text-slate-600">
                              {p.trial_days}d trial · {p.trial_requires_card ? "Card req" : "No card"}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[11px] font-medium text-slate-800">
                            Stock: {Number(p.stock_total) < 0 ? "Unlimited" : `${p.stock_available ?? p.stock_total} / ${p.stock_total}`}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${p.supported_technically ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                              {p.supported_technically ? "Tech Supported" : "Unsupported"}
                            </span>
                            {!p.is_active && (
                              <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                Inactive
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PAYMENT WIZARD (9 STEPS)                                   */}
      {/* ================================================================= */}
      {activeTab === "payments" && (
        <div className="space-y-5">
          {/* 9-Step Guided Setup Progress Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                  9-Step Guided Payment Provider Setup
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Eligibility is locked strictly to merchant incorporation country ({activeTenant?.country_code || "-"}), account capabilities &amp; invoice currency — never customer UI language.
                </p>
              </div>
              {selectedProvider && (
                <div className="flex items-center gap-2">
                  <PaymentProviderLogo providerId={selectedProvider} size="sm" />
                  <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${activeEnvConfig?.tested ? "border-sky-200 bg-sky-50 text-sky-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                    Tested: {activeEnvConfig?.tested ? "YES" : "NO"}
                  </span>
                  <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${selectedProviderEntry?.live?.live_ready ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                    Live Ready: {selectedProviderEntry?.live?.live_ready ? "ACTIVE" : "NO"}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5">
              {WIZARD_STEP_LABELS.map((ws) => {
                const completed = (selectedProviderEntry?.wizard_completed_steps || []).includes(ws.step);
                const isCurrent = wizardStep === ws.step;
                return (
                  <button
                    key={ws.step}
                    type="button"
                    onClick={() => setWizardStep(ws.step)}
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all ${
                      isCurrent
                        ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500"
                        : completed
                          ? "border-emerald-200 bg-white hover:bg-emerald-50/40"
                          : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                          isCurrent
                            ? "bg-emerald-700 text-white"
                            : completed
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {completed && !isCurrent ? <Check className="h-3 w-3" /> : ws.step}
                      </span>
                    </div>
                    <span className="mt-1.5 text-[11px] font-semibold text-slate-800 leading-tight">
                      {ws.short}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Step Content Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-4">
              {wizardStep === 1 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Step 1: Merchant Country &amp; Legal Entity</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Legal Entity</div>
                      <div className="text-xs font-bold text-slate-900 mt-1">{activeTenant?.legal_name || "-"}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Merchant Country (ISO-2)</div>
                      <div className="text-sm font-mono font-bold text-emerald-700 mt-1">{activeTenant?.country_code || "-"}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Tax ID</div>
                      <div className="text-xs font-mono text-slate-800 mt-1">{activeTenant?.tax_id || "Not set"}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Default Currency</div>
                      <div className="text-sm font-mono font-bold text-slate-900 mt-1">{activeTenant?.default_currency || "EUR"}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab("tenants")}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit Tenant Legal Entity in Tab 1
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardStep(2)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Continue to Step 2
                    </button>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Step 2: Sales Regions &amp; Invoice Currencies</h3>
                  <p className="text-xs text-slate-600">
                    Choose an invoice currency across Europe, Americas, Asia &amp; MENA, or Africa to verify which providers can settle for merchant country <strong>{activeTenant?.country_code}</strong>.
                  </p>
                  <div className="overflow-x-auto pb-1 -mx-1 px-1">
                    <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 min-w-max sm:min-w-0">
                      {(wizardCurrencyFilter && !WIZARD_CURRENCY_CHIPS.includes(wizardCurrencyFilter)
                        ? [...WIZARD_CURRENCY_CHIPS, wizardCurrencyFilter]
                        : WIZARD_CURRENCY_CHIPS
                      ).map((cur) => (
                        <button
                          key={cur || "ALL"}
                          type="button"
                          onClick={() => setWizardCurrencyFilter(cur)}
                          className={`whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-mono font-semibold transition-colors ${
                            wizardCurrencyFilter === cur
                              ? "border-emerald-600 bg-emerald-700 text-white shadow-sm"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {cur || "All Currencies"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setWizardStep(3)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Continue to Eligible Providers (Step 3)
                    </button>
                  </div>
                </div>
              )}

              {wizardStep === 3 && (() => {
                const allEligible = eligibleData?.eligible_providers || [];
                const allIneligible = eligibleData?.ineligible_providers || [];
                const filteredEligible = allEligible.filter((p) => matchesContinent(p, providerContinentTab));
                const filteredIneligible = allIneligible.filter((p) => matchesContinent(p, providerContinentTab));
                const visibleIneligible =
                  showAllIneligible || filteredIneligible.length <= 6
                    ? filteredIneligible
                    : filteredIneligible.slice(0, 6);

                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Step 3: Eligible Providers for {eligibleData?.merchant_country || activeTenant?.country_code}
                          {eligibleData?.invoice_currency ? ` (${eligibleData.invoice_currency})` : ""}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Verified matrix date: <strong className="font-mono">{eligibleData?.verified_at || paymentMatrix?.verified_at || "2026-12-16"}</strong> · {allEligible.length} eligible / {allIneligible.length} ineligible
                        </p>
                      </div>
                    </div>

                    {/* 4-Continent Filter Tab Strip */}
                    <div className="overflow-x-auto pb-1 -mx-1 px-1">
                      <div className="inline-flex items-center gap-1 min-w-max rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                        {CONTINENT_TABS.map((tab) => {
                          const tabId = tab.id || tab.key;
                          const tabLabel = tab.label || tab.name || tabId;
                          const count = allEligible.filter((p) => matchesContinent(p, tabId)).length;
                          const active = providerContinentTab === tabId;
                          return (
                            <button
                              key={tabId}
                              type="button"
                              onClick={() => setProviderContinentTab(tabId)}
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                active
                                  ? "bg-emerald-700 text-white shadow-sm"
                                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              }`}
                            >
                              {tabId === "all" && <Globe className="h-3.5 w-3.5 shrink-0" />}
                              <span>{tabLabel}</span>
                              <span
                                className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                                  active
                                    ? "bg-white/20 text-white"
                                    : count > 0
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Eligible Cards */}
                    {filteredEligible.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 bg-white p-5 text-center space-y-2">
                        <p className="text-xs font-medium text-slate-600">
                          No eligible providers matched this continent filter for{" "}
                          <strong className="font-mono">{eligibleData?.merchant_country || activeTenant?.country_code}</strong>
                          {eligibleData?.invoice_currency ? ` / ${eligibleData.invoice_currency}` : ""}.
                        </p>
                        {providerContinentTab !== "all" && allEligible.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setProviderContinentTab("all")}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            View all {allEligible.length} eligible providers
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {filteredEligible.map((p) => {
                          const normId = normalizeProviderId(p.provider_id);
                          const isSel = normalizeProviderId(selectedProvider) === normId;
                          const cfg = providerConfigs.find((c) => normalizeProviderId(c.provider_id) === normId);
                          const contInfo = getProviderContinentInfo(p);
                          const methodTags = getProviderMethodTags(p);
                          return (
                            <button
                              key={p.provider_id}
                              type="button"
                              onClick={() => setSelectedProvider(p.provider_id)}
                              className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                                isSel
                                  ? "border-emerald-600 bg-white ring-2 ring-emerald-500/30 shadow-sm"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-2">
                                <PaymentProviderLogo providerId={p.provider_id} size="md" />
                                <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 shrink-0">
                                  Priority #{p.priority_rank}
                                </span>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${contInfo.cls}`}>
                                  {contInfo.label}
                                </span>
                                <span className="text-[11px] text-slate-600 truncate">
                                  UI: <span className="font-mono font-semibold text-slate-800">{p.ui_mode || "embedded"}</span>
                                </span>
                              </div>
                              {methodTags.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                  {methodTags.map((m) => (
                                    <span
                                      key={m}
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                                    >
                                      {m}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <div className="mt-2.5 flex flex-wrap gap-1">
                                {cfg?.sandbox?.tested && (
                                  <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                                    Sandbox Tested
                                  </span>
                                )}
                                {cfg?.live?.live_ready && (
                                  <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    Live Ready
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Ineligible Providers Explanation (compact & collapsible when >6) */}
                    {filteredIneligible.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
                            <span>
                              Blocked / Ineligible Providers for {eligibleData?.merchant_country}
                            </span>
                            <span className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-mono font-bold text-amber-800">
                              {filteredIneligible.length}
                            </span>
                          </div>
                          {filteredIneligible.length > 6 && (
                            <button
                              type="button"
                              onClick={() => setShowAllIneligible((v) => !v)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                            >
                              {showAllIneligible ? (
                                <>
                                  <ChevronUp className="h-3.5 w-3.5" /> Show fewer
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="h-3.5 w-3.5" /> Show all {filteredIneligible.length}
                                </>
                              )}
                            </button>
                          )}
                        </div>
                        <div
                          className={`grid grid-cols-1 md:grid-cols-2 gap-2 ${
                            showAllIneligible && filteredIneligible.length > 6
                              ? "max-h-[340px] overflow-y-auto pr-1"
                              : ""
                          }`}
                        >
                          {visibleIneligible.map((p) => {
                            const contInfo = getProviderContinentInfo(p);
                            return (
                              <div key={p.provider_id} className="flex items-start gap-2.5 rounded-lg border border-amber-200/80 bg-white p-2.5 text-xs">
                                <div className="flex flex-col items-start gap-1 shrink-0">
                                  <PaymentProviderLogo providerId={p.provider_id} size="sm" />
                                  <span className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${contInfo.cls}`}>
                                    {contInfo.label}
                                  </span>
                                </div>
                                <div className="min-w-0 text-[11px] text-slate-600 leading-snug">
                                  {(p.reasons || []).join(" · ") || "Not eligible for this merchant country/currency."}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Interface-only Hidden Providers */}
                    {(eligibleData?.hidden_interface_only_providers || []).length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                        <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-slate-500" />
                          Interface-Only Adapters (Hidden from Checkout)
                        </div>
                        <p className="text-[11px] text-slate-500">
                          <strong>Checkout.com</strong> and <strong>Direct Bank POS</strong> are registered strictly as interface-only placeholders (<span className="font-mono">embedded_verified=False</span>, <span className="font-mono">sandbox_verified=False</span>) and cannot be selected in checkout.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {eligibleData.hidden_interface_only_providers.map((pid) => (
                            <PaymentProviderLogo key={pid} providerId={pid} size="sm" />
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!selectedProvider}
                        onClick={() => setWizardStep(4)}
                        className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        Configure {selectedProvider || "Provider"} (Step 4)
                      </button>
                    </div>
                  </div>
                );
              })()}

              {wizardStep === 4 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">Step 4: Environment Selector (Strictly Isolated)</h3>
                  <p className="text-xs text-slate-600">
                    Sandbox and Live credentials are stored in separate vaulted slots. Test keys are rejected in Live mode and Live keys are rejected in Sandbox mode.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {["sandbox", "live"].map((env) => (
                      <button
                        key={env}
                        type="button"
                        onClick={() => setWizardEnv(env)}
                        className={`rounded-xl border p-4 text-left transition-all ${
                          wizardEnv === env
                            ? env === "live"
                              ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500"
                              : "border-sky-600 bg-sky-50/70 ring-1 ring-sky-500"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-900 uppercase">{env} Environment</span>
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${selectedProviderEntry?.[env]?.tested ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                            {selectedProviderEntry?.[env]?.tested ? "Tested" : "Untested"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          {env === "sandbox"
                            ? "Safe testing keys, simulated session & signed webhook round-trip checks."
                            : "Production keys. Requires verified test pass + Finance Admin activation in Step 9."}
                        </p>
                      </button>
                    ))}
                  </div>

                  {(selectedProviderSpec?.required_capabilities || []).length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-800">Required Merchant Account Capabilities</div>
                      <div className="flex flex-wrap gap-3">
                        {selectedProviderSpec.required_capabilities.map((cap) => (
                          <label key={cap} className="inline-flex items-center gap-2 text-xs text-slate-700 font-medium">
                            <input
                              type="checkbox"
                              checked={Boolean(credCaps[cap])}
                              onChange={(e) => setCredCaps((p) => ({ ...p, [cap]: e.target.checked }))}
                              className="rounded border-slate-300 text-emerald-600"
                            />
                            <span className="font-mono">{cap}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setWizardStep(5)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Enter {wizardEnv.toUpperCase()} Credentials (Step 5)
                    </button>
                  </div>
                </div>
              )}

              {wizardStep === 5 && (
                <form onSubmit={handleSaveProviderConfig} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Step 5: Credentials ({selectedProvider} · {wizardEnv.toUpperCase()})
                    </h3>
                    <span className="text-[11px] font-medium text-slate-500">
                      Secrets are encrypted at rest (PBKDF2 + CTR + HMAC-SHA256) and always masked on read.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Public Keys */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Key className="h-3.5 w-3.5 text-sky-600" /> Public Keys &amp; Configuration
                      </div>
                      {(selectedProviderSpec?.public_fields || []).length === 0 ? (
                        <p className="text-xs text-slate-500">No public fields required for this provider.</p>
                      ) : (
                        (selectedProviderSpec?.public_fields || []).map((field) => (
                          <div key={field}>
                            <label className={LABEL_CLS}>{field}</label>
                            <input
                              value={credPublic[field] ?? ""}
                              onChange={(e) => setCredPublic((p) => ({ ...p, [field]: e.target.value }))}
                              placeholder={`Enter ${field}`}
                              className={`${INPUT_CLS} font-mono`}
                            />
                          </div>
                        ))
                      )}
                      {wizardEnv === "sandbox" && (
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pt-1">
                          <input
                            type="checkbox"
                            checked={sandboxEnabled}
                            onChange={(e) => setSandboxEnabled(e.target.checked)}
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          Enable Sandbox Checkout Mode
                        </label>
                      )}
                    </div>

                    {/* Encrypted Secrets */}
                    <div className="rounded-xl border border-amber-200 bg-white p-4 space-y-3">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-amber-600" /> Encrypted Secrets (Vaulted)
                      </div>
                      {(selectedProviderSpec?.secret_fields || []).length === 0 ? (
                        <p className="text-xs text-slate-500">No encrypted secrets required (e.g., manual IBAN wire).</p>
                      ) : (
                        (selectedProviderSpec?.secret_fields || []).map((field) => (
                          <div key={field}>
                            <div className="flex items-center justify-between">
                              <label className={LABEL_CLS}>{field}</label>
                              {activeEnvConfig?.secrets_masked?.[field] && (
                                <span className="text-[10px] font-mono text-emerald-700">
                                  Vaulted: {activeEnvConfig.secrets_masked[field]}
                                </span>
                              )}
                            </div>
                            <PasswordInput
                              value={credSecrets[field] ?? ""}
                              onChange={(e) => setCredSecrets((p) => ({ ...p, [field]: e.target.value }))}
                              placeholder={activeEnvConfig?.secrets_masked?.[field] ? "Leave ******** to preserve vaulted secret" : `Enter ${field}`}
                              className={`${INPUT_CLS} font-mono`}
                            />
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      disabled={busyAction === "save_provider"}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {busyAction === "save_provider" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Save Encrypted Config &amp; Continue
                    </button>
                  </div>
                </form>
              )}

              {wizardStep === 6 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">Step 6: Webhook Endpoint URL</h3>
                  <p className="text-xs text-slate-600">
                    Register this authoritative OpenIX webhook endpoint in your <strong>{selectedProvider}</strong> merchant dashboard so signed payment callbacks update invoices idempotently.
                  </p>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <code className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono text-slate-900 break-all">
                      {webhookUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(webhookUrl, "Webhook URL Copied")}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" /> 1-Click Copy
                    </button>
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${activeEnvConfig?.webhook_configured ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                      {activeEnvConfig?.webhook_configured ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      Webhook Signing Secret: {activeEnvConfig?.webhook_configured ? "Configured" : "Not Yet Configured (or N/A)"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWizardStep(7)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Proceed to Sandbox Test (Step 7)
                    </button>
                  </div>
                </div>
              )}

              {wizardStep === 7 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Step 7: Run Verified Provider Test ({selectedProvider} · {wizardEnv.toUpperCase()})
                  </h3>
                  <p className="text-xs text-slate-600">
                    Executes Eligibility, Vault Round-Trip, Embedded Session Creation, Signed Webhook + Tamper Rejection, and Status Query checks.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={LABEL_CLS}>Test Currency</label>
                      <input
                        value={testCurrency}
                        onChange={(e) => setTestCurrency(e.target.value.toUpperCase())}
                        className={`${INPUT_CLS} font-mono uppercase`}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Test Amount (Major Units)</label>
                      <input
                        value={testAmountStr}
                        onChange={(e) => setTestAmountStr(e.target.value)}
                        className={`${INPUT_CLS} font-mono`}
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={busyAction === "test_provider" || !selectedProvider}
                        onClick={handleRunProviderTest}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        {busyAction === "test_provider" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Run Verified Test Suite
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 8 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">Step 8: Structured Test Report Viewer</h3>
                    {latestTestReport && (
                      <span className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-bold ${latestTestReport.passed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                        {latestTestReport.passed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {latestTestReport.passed ? "ALL CHECKS PASSED" : "CHECKS FAILED"}
                      </span>
                    )}
                  </div>
                  {!latestTestReport ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                      No verification report yet for {selectedProvider} ({wizardEnv}). Run Step 7 first.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(latestTestReport.checks || []).map((chk, idx) => (
                        <div key={idx} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-slate-900">{chk.check}</div>
                            <div className="text-[11px] text-slate-600 mt-0.5 space-x-2">
                              {chk.ui_mode && <span>UI: <strong>{chk.ui_mode}</strong></span>}
                              {chk.session_id && <span className="font-mono">Session: {chk.session_id}</span>}
                              {typeof chk.valid_signature_accepted === "boolean" && (
                                <span>Valid Sig: <strong>{chk.valid_signature_accepted ? "OK" : "FAIL"}</strong></span>
                              )}
                              {typeof chk.tampered_payload_rejected === "boolean" && (
                                <span>Tamper Reject: <strong>{chk.tampered_payload_rejected ? "OK" : "FAIL"}</strong></span>
                              )}
                              {typeof chk.supported === "boolean" && (
                                <span>Status Query Supported: <strong>{chk.supported ? "Yes" : "No (Explicit)"}</strong></span>
                              )}
                              {chk.detail && <span>{chk.detail}</span>}
                              {Array.isArray(chk.details) && <span>{chk.details.join(" · ")}</span>}
                              {chk.error && <span className="text-red-600">{chk.error}</span>}
                            </div>
                          </div>
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${chk.passed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                            {chk.passed ? "PASS" : "FAIL"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setWizardStep(9)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Proceed to Live Activation (Step 9)
                    </button>
                  </div>
                </div>
              )}

              {wizardStep === 9 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">Step 9: Finance Admin Explicit Live Activation</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="text-[11px] font-semibold uppercase text-slate-500">Live Config Verification Status</div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${selectedProviderEntry?.live?.tested ? "border-sky-200 bg-sky-50 text-sky-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                          {selectedProviderEntry?.live?.tested ? "Tested (Verified)" : "Not Yet Tested in Live Slot"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-2">
                        Passing a test sets <code>tested=true</code> ONLY. It never auto-activates live checkout.
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="text-[11px] font-semibold uppercase text-slate-500">Live Checkout Readiness</div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${selectedProviderEntry?.live?.live_ready ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-700"}`}>
                          {selectedProviderEntry?.live?.live_ready ? "LIVE READY & ENABLED" : "NOT LIVE READY"}
                        </span>
                      </div>
                      {selectedProviderEntry?.live?.activated_live_at && (
                        <p className="text-[11px] font-mono text-slate-500 mt-2">
                          Activated: {selectedProviderEntry.live.activated_live_at}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3">
                    <label className="flex items-start gap-2.5 text-xs text-slate-800 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmLiveCheck}
                        onChange={(e) => setConfirmLiveCheck(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600"
                      />
                      <span>
                        As Finance Admin, I confirm that live credentials for <strong>{selectedProvider}</strong> have been verified and webhook signing secrets are registered. Activate live checkout now.
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={!confirmLiveCheck || busyAction === "activate_live"}
                      onClick={handleActivateLive}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {busyAction === "activate_live" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                      Activate Live Checkout
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Expandable Verified Provider Matrix Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMatrixTable((v) => !v)}
              className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-slate-50"
            >
              <div>
                <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Shield className="h-4 w-4 text-emerald-600" />
                  Verified Provider × Country × Currency × Embedded × 3DS Matrix
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-mono font-bold text-emerald-700">
                    Verified: {paymentMatrix?.verified_at || "2026-12-16"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click to {showMatrixTable ? "collapse" : "expand"} full provider capability &amp; eligibility verification table.
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-700">{showMatrixTable ? "Hide" : "Expand"}</span>
            </button>
            {showMatrixTable && paymentMatrix && (() => {
              const allMatrixRows = [
                ...(paymentMatrix.providers || []),
                ...(paymentMatrix.interface_only_providers || []),
              ];
              const filteredMatrixRows = allMatrixRows.filter((row) =>
                matchesContinent(row, matrixContinentTab)
              );

              return (
                <div className="border-t border-slate-200">
                  {/* 4-Continent Filter Tab Strip for Matrix Table */}
                  <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 overflow-x-auto">
                    <div className="inline-flex items-center gap-1 min-w-max rounded-xl border border-slate-200 bg-white p-1">
                      {CONTINENT_TABS.map((tab) => {
                        const tabId = tab.id || tab.key;
                        const tabLabel = tab.label || tab.name || tabId;
                        const count = allMatrixRows.filter((row) => matchesContinent(row, tabId)).length;
                        const active = matrixContinentTab === tabId;
                        return (
                          <button
                            key={tabId}
                            type="button"
                            onClick={() => setMatrixContinentTab(tabId)}
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                              active
                                ? "bg-emerald-700 text-white shadow-sm"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            }`}
                          >
                            {tabId === "all" && <Globe className="h-3.5 w-3.5 shrink-0" />}
                            <span>{tabLabel}</span>
                            <span
                              className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                                active
                                  ? "bg-white/20 text-white"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">Provider</th>
                          <th className="px-4 py-2.5">Continent</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5">Countries</th>
                          <th className="px-4 py-2.5">Currencies</th>
                          <th className="px-4 py-2.5">Embedded</th>
                          <th className="px-4 py-2.5">3DS / Refund / Query</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredMatrixRows.map((row) => {
                          const contInfo = getProviderContinentInfo(row);
                          return (
                            <tr key={row.provider_id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <PaymentProviderLogo providerId={row.provider_id} size="sm" />
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${contInfo.cls}`}>
                                  {contInfo.label}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${row.status === "interface_only" ? "border-slate-300 bg-slate-100 text-slate-600" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                                  {row.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 max-w-[200px] truncate" title={(row.supported_countries || []).join(", ")}>
                                {row.supported_countries_count === "global"
                                  ? "Global (*)"
                                  : `${row.supported_countries_count} (${(row.supported_countries || []).slice(0, 6).join(", ")}${(row.supported_countries || []).length > 6 ? "..." : ""})`}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 max-w-[180px] truncate" title={(row.supported_currencies || []).join(", ")}>
                                {(row.supported_currencies || []).join(", ")}
                              </td>
                              <td className="px-4 py-2.5 text-[11px] whitespace-nowrap">
                                {row.embedded_verified ? (
                                  <span className="font-semibold text-emerald-700">Verified ({row.ui_mode})</span>
                                ) : (
                                  <span className="text-slate-500">Unverified</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-[11px] font-mono text-slate-700 whitespace-nowrap">
                                3DS:{row.capabilities?.three_ds ? "Y" : "N"} · Ref:{row.capabilities?.refund ? "Y" : "N"} · Qry:{row.capabilities?.status_query ? "Y" : "N"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: ORDERS, QUOTES, INVOICES & PAYMENTS                        */}
      {/* ================================================================= */}
      {activeTab === "orders" && (
        <div className="space-y-4">
          {workspaceData.disabled && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>
                  <strong>Sales &amp; Billing Module is OFF.</strong> Member Quotes, Orders &amp; Invoices views are paused until enabled. Finance Payment &amp; Webhook logs below remain accessible.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleCommerce(true)}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
              >
                Enable Sales &amp; Billing
              </button>
            </div>
          )}

          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "quotes", label: `Quotes (${workspaceData.quotes.length})` },
              { id: "invoices", label: `Invoices (${workspaceData.invoices.length})` },
              { id: "payments", label: `Payments & Reconciliation (${paymentsList.length})` },
              { id: "orders", label: `Orders (${workspaceData.orders.length})` },
              { id: "webhooks", label: `Webhook Events (${webhookEvents.length})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setOrdersSubTab(st.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  ordersSubTab === st.id
                    ? "border-emerald-600 bg-emerald-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Quotes Queue */}
          {ordersSubTab === "quotes" && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Quote #</th>
                      <th className="px-4 py-3">ASN / Product</th>
                      <th className="px-4 py-3">Quoted Terms</th>
                      <th className="px-4 py-3">Expiry &amp; Version</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspaceData.quotes.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No quotes in this tenant.</td></tr>
                    ) : (
                      workspaceData.quotes.map((q) => (
                        <tr key={q.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono font-bold text-slate-900">{q.quote_number}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{q.snapshot?.name || `Product #${q.product_id}`}</div>
                            <div className="font-mono text-[11px] text-slate-500">AS{q.asn || "-"}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px]">
                            Setup: {formatMoney(q.setup_fee_minor, q.currency)}<br />
                            Rec: {formatMoney(q.recurring_fee_minor, q.currency)}/{q.billing_cycle}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-slate-600">
                            <div>Valid until: <span className="font-mono">{(q.valid_until || "").slice(0, 10) || "-"}</span></div>
                            <div className="font-mono text-slate-500">Price v{q.price_version || 1}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(q.status)}`}>
                              {q.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {!["accepted", "converted"].includes(q.status) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setQuoteModal({
                                    id: q.id,
                                    quote_number: q.quote_number,
                                    price_version: q.price_version || 1,
                                    setup_major: minorToDecimal(q.setup_fee_minor),
                                    recurring_major: minorToDecimal(q.recurring_fee_minor),
                                    tax_pct: bpsToPercent(q.tax_rate_bps),
                                    currency: q.currency || "EUR",
                                    billing_cycle: q.billing_cycle || "monthly",
                                    commitment_months: q.commitment_months || 12,
                                    valid_until: (q.valid_until || "").slice(0, 10),
                                    status: "sent",
                                    notes: q.notes || "",
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                              >
                                <Edit3 className="h-3 w-3" /> Price &amp; Send Quote
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Invoices Table */}
          {ordersSubTab === "invoices" && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Invoice #</th>
                      <th className="px-4 py-3">Total / Paid</th>
                      <th className="px-4 py-3">Due / Deferral</th>
                      <th className="px-4 py-3">Official e-Document</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspaceData.invoices.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No invoices in this tenant.</td></tr>
                    ) : (
                      workspaceData.invoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-mono font-bold text-slate-900">{inv.invoice_number}</div>
                            <div className="text-[11px] text-slate-500">AS{inv.asn || "-"} · Order #{inv.order_id || "-"}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px]">
                            <div className="font-bold text-slate-900">{formatMoney(inv.total_minor, inv.currency)}</div>
                            <div className="text-slate-500">Paid: {formatMoney(inv.paid_minor, inv.currency)}</div>
                            {Number(inv.overpaid_minor || 0) > 0 && (
                              <span className="inline-flex mt-0.5 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                Overpaid: {formatMoney(inv.overpaid_minor, inv.currency)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            <div className="font-mono text-slate-800">Due: {(inv.due_at || "").slice(0, 10) || "-"}</div>
                            {inv.deferred_until && (
                              <div className="text-amber-700 font-medium">Deferred to {(inv.deferred_until || "").slice(0, 10)}</div>
                            )}
                            {Boolean(inv.dunning_frozen) && (
                              <span className="inline-flex mt-0.5 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                Dunning Frozen
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusPillClass(inv.e_document_status)}`}>
                              {inv.e_document_status || "not_required"}
                            </span>
                            {inv.e_document_ref && (
                              <div className="font-mono text-slate-700 mt-0.5">{inv.e_document_ref}</div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(inv.status)}`}>
                              {inv.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              onClick={() => openAuthPdf(`/commerce/invoices/${inv.id}/pdf?tenant_id=${selectedTenantId}`, `${inv.invoice_number}.pdf`)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3 w-3" /> PDF
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEdocModal({
                                  id: inv.id,
                                  invoice_number: inv.invoice_number,
                                  e_document_status: inv.e_document_status || "not_required",
                                  e_document_ref: inv.e_document_ref || "",
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                            >
                              <FileText className="h-3 w-3" /> e-Doc
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeferModal({
                                  id: inv.id,
                                  invoice_number: inv.invoice_number,
                                  deferred_until: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
                                  reason: "",
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <Clock className="h-3 w-3" /> Defer
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Payments & Reconciliation Table */}
          {ordersSubTab === "payments" && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Payment / Ref</th>
                      <th className="px-4 py-3">Provider &amp; Mode</th>
                      <th className="px-4 py-3">Amount / Refunded</th>
                      <th className="px-4 py-3">Status &amp; Reconciliation</th>
                      <th className="px-4 py-3 text-right">Finance Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paymentsList.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No payments recorded for this tenant.</td></tr>
                    ) : (
                      paymentsList.map((p) => {
                        const needsRecon = p.payment_status === "reconciliation_required" || Number(p.overpaid_minor || 0) > 0;
                        return (
                          <tr key={p.id} className={needsRecon ? "bg-red-50/40" : "hover:bg-slate-50/70"}>
                            <td className="px-4 py-3">
                              <div className="font-mono font-bold text-slate-900">#{p.id} · Inv #{p.invoice_id || "-"}</div>
                              <div className="font-mono text-[10px] text-slate-500 truncate max-w-[200px]">
                                {p.bank_wire_ref || p.provider_payment_id || p.provider_session_id || "-"}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                <PaymentProviderLogo providerId={p.provider_id} size="sm" />
                                <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono uppercase text-slate-600">
                                  {p.mode || p.environment || "sandbox"}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px]">
                              <div className="font-bold text-slate-900">{formatMoney(p.amount_minor, p.currency)}</div>
                              {Number(p.refunded_minor || p.refund_minor || 0) > 0 && (
                                <div className="text-amber-700">Refunded: {formatMoney(p.refunded_minor || p.refund_minor, p.currency)}</div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(p.payment_status)}`}>
                                {p.payment_status}
                              </span>
                              {(p.reconciliation_reason || p.reconciliation_note) && (
                                <div className="text-[11px] text-red-700 font-medium mt-0.5">
                                  {p.reconciliation_reason || p.reconciliation_note}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                              {p.provider_id === "bank_transfer" && !["settled", "refunded"].includes(p.payment_status) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWireModal({
                                      id: p.id,
                                      reference_code: p.bank_wire_ref || "",
                                      received_major: minorToDecimal(p.amount_minor),
                                      currency: p.currency || "EUR",
                                      bank_tx_id: "",
                                      note: "",
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                                >
                                  Reconcile Wire
                                </button>
                              )}
                              {["captured", "settled", "partially_refunded"].includes(p.payment_status) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefundModal({
                                      id: p.id,
                                      currency: p.currency || "EUR",
                                      remaining_minor: Number(p.amount_minor || 0) - Number(p.refunded_minor || p.refund_minor || 0),
                                      amount_major: minorToDecimal(Number(p.amount_minor || 0) - Number(p.refunded_minor || p.refund_minor || 0)),
                                      reason: "",
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  Refund
                                </button>
                              )}
                              {["captured", "settled", "partially_refunded", "refunded"].includes(p.payment_status) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDisputeModal({
                                      id: p.id,
                                      reason: "chargeback_received",
                                      provider_dispute_id: "",
                                      note: "",
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  Dispute (Freeze Dunning)
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openAuthPdf(`/commerce/payments/${p.id}/receipt-pdf?tenant_id=${selectedTenantId}`, `receipt-${p.id}.pdf`)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" /> Receipt
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Orders Table */}
          {ordersSubTab === "orders" && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Order #</th>
                      <th className="px-4 py-3">ASN &amp; Product</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3">Contract</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspaceData.orders.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No orders in this tenant.</td></tr>
                    ) : (
                      workspaceData.orders.map((o) => (
                        <tr key={o.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono font-bold text-slate-900">{o.order_number}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{o.snapshot?.name || `Product #${o.product_id}`}</div>
                            <div className="font-mono text-[11px] text-slate-500">AS{o.asn || "-"} · {o.pop_name || "-"}</div>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {formatMoney(o.total_minor, o.currency)} ({o.pricing_model})
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${o.contract_verified ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                              {o.contract_verified ? "Verified" : "Pending"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(o.order_status)}`}>
                              {o.order_status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Recent Webhook Events */}
          {ordersSubTab === "webhooks" && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Event ID</th>
                      <th className="px-4 py-3">Provider</th>
                      <th className="px-4 py-3">Event Type</th>
                      <th className="px-4 py-3">Processing Status</th>
                      <th className="px-4 py-3">Processed At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {webhookEvents.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No webhook events logged yet.</td></tr>
                    ) : (
                      webhookEvents.map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-900">{ev.event_id}</td>
                          <td className="px-4 py-2.5"><PaymentProviderLogo providerId={ev.provider_id} size="sm" /></td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">{ev.event_type || "-"}</td>
                          <td className="px-4 py-2.5">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${statusPillClass(ev.processing_status)}`}>
                              {ev.processing_status}
                            </span>
                            {ev.error_message && <div className="text-[10px] text-red-600 mt-0.5">{ev.error_message}</div>}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{ev.processed_at || ev.received_at || "-"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: PROVISIONING & IPv4/IPv6 QA                                */}
      {/* ================================================================= */}
      {activeTab === "provisioning" && (
        <div className="space-y-5">
          {/* Jobs Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Network className="h-4 w-4 text-emerald-600" />
                  Provisioning Jobs ({provJobs.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Physical ports require cross-connect &amp; link-up confirmation before service delivery &amp; trial clocks start.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Job / Type</th>
                    <th className="px-4 py-3">Adapter Mode</th>
                    <th className="px-4 py-3">Preflight Gates</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {provJobs.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No provisioning jobs for this tenant.</td></tr>
                  ) : (
                    provJobs.map((j) => {
                      const pfOk = j.preflight?.passed !== false;
                      return (
                        <tr key={j.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-mono font-bold text-slate-900">
                              Job #{j.id} · {j.job_type}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Order #{j.order_id || "-"} · Sub #{j.subscription_id || "-"}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                String(j.adapter_mode || "simulated") === "simulated"
                                  ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {String(j.adapter_mode || "simulated") === "simulated" && <FlaskConical className="h-3 w-3" />}
                              {j.adapter_mode || "simulated"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${pfOk ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                              {pfOk ? "Preflight OK" : "Preflight Blocked"}
                            </span>
                            {j.preflight?.vendor && (
                              <div className="text-[10px] font-mono text-slate-500 mt-0.5">Vendor: {j.preflight.vendor}</div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(j.status)}`}>
                              {j.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              onClick={() => setJobDetailModal(j)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Terminal className="h-3 w-3" /> Diff &amp; Rollback
                            </button>
                            {j.job_type === "physical_port_loa" && j.status !== "completed" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCrossConnectModal({
                                    id: j.id,
                                    cross_connect_confirmed: true,
                                    link_up_confirmed: true,
                                    patch_panel_ref: "",
                                    switch_port: "",
                                    optical_rx_dbm: "-4.2",
                                    note: "",
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Confirm Cross-Connect
                              </button>
                            )}
                            {["manual_transit", "manual_decommission", "manual_suspend_review"].includes(j.job_type) && j.status !== "completed" && (
                              <button
                                type="button"
                                onClick={() => setManualCompleteModal({ id: j.id, job_type: j.job_type, delivered: true, note: "" })}
                                className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
                              >
                                <Wrench className="h-3 w-3" /> Complete Manual
                              </button>
                            )}
                            {j.subscription_id && (
                              <button
                                type="button"
                                disabled={busyAction === `qa_${j.subscription_id}`}
                                onClick={() => handleRunQualityCheck(j.subscription_id)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                {busyAction === `qa_${j.subscription_id}` ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Activity className="h-3 w-3" />
                                )}
                                Run IPv4/IPv6 QA
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Per-PoP Quality Thresholds Editor */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="h-4 w-4 text-emerald-600" />
                Per-PoP IPv4/IPv6 Quality Thresholds
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure expected MTU, latency, packet loss, and IPv4/IPv6 BGP readiness gates per PoP &amp; package (<code className="font-mono">*</code> = wildcard default).
              </p>
            </div>

            <form onSubmit={handleSaveThreshold} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <label className={LABEL_CLS}>PoP ID / Name</label>
                <input
                  value={thresholdForm.pop_id}
                  onChange={(e) => setThresholdForm((p) => ({ ...p, pop_id: e.target.value }))}
                  placeholder="* or FRA1"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Package ID / SKU</label>
                <input
                  value={thresholdForm.package_id}
                  onChange={(e) => setThresholdForm((p) => ({ ...p, package_id: e.target.value }))}
                  placeholder="* or IX-10G"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Min MTU</label>
                <input
                  type="number"
                  value={thresholdForm.mtu_min}
                  onChange={(e) => setThresholdForm((p) => ({ ...p, mtu_min: e.target.value }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Max Latency (ms)</label>
                <input
                  type="number"
                  step="0.1"
                  value={thresholdForm.max_latency_ms}
                  onChange={(e) => setThresholdForm((p) => ({ ...p, max_latency_ms: e.target.value }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Max Loss (%)</label>
                <input
                  type="number"
                  step="0.01"
                  value={thresholdForm.max_loss_pct}
                  onChange={(e) => setThresholdForm((p) => ({ ...p, max_loss_pct: e.target.value }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busyAction === "save_thr"}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {busyAction === "save_thr" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Upsert Threshold
                </button>
              </div>
              <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap gap-4 pt-1">
                {[
                  ["expect_ipv4", "Expect IPv4"],
                  ["expect_ipv6", "Expect IPv6"],
                  ["expect_bgp_v4", "Expect BGP IPv4"],
                  ["expect_bgp_v6", "Expect BGP IPv6"],
                  ["member_announces_routes", "Member Announces Routes"],
                ].map(([k, lbl]) => (
                  <label key={k} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(thresholdForm[k])}
                      onChange={(e) => setThresholdForm((p) => ({ ...p, [k]: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    {lbl}
                  </label>
                ))}
              </div>
            </form>

            {qualityThresholds.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">PoP / Package</th>
                      <th className="px-4 py-2.5">MTU / Latency / Loss</th>
                      <th className="px-4 py-2.5">IPv4 / IPv6 Expectations</th>
                      <th className="px-4 py-2.5">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qualityThresholds.map((th) => (
                      <tr key={th.id || `${th.pop_id}:${th.package_id}`}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                          {th.pop_id} / {th.package_id}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                          MTU &ge; {th.mtu_min ?? "N/A"} · Lat &le; {th.max_latency_ms ?? "N/A"}ms · Loss &le; {th.max_loss_pct ?? "N/A"}%
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                          v4:{th.expect_ipv4 ? "Y" : "N"} · v6:{th.expect_ipv6 ? "Y" : "N"} · BGPv4:{th.expect_bgp_v4 ? "Y" : "N"} · BGPv6:{th.expect_bgp_v6 ? "Y" : "N"}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{(th.updated_at || "").slice(0, 19)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: DUNNING (+7d / +30d)                                       */}
      {/* ================================================================= */}
      {activeTab === "dunning" && (
        <div className="space-y-5">
          {/* Policy Configuration */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-600" />
                  Dunning Lifecycle Policy (+7d Suspend / +30d Cancel)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Disputed invoices, deferred invoices, in-flight payments, and shared physical resources are automatically protected.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveDunningPolicy} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div>
                <label className={LABEL_CLS}>Operator Timezone</label>
                <input
                  value={dunningPolicy.timezone || "UTC"}
                  onChange={(e) => setDunningPolicy((p) => ({ ...p, timezone: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Pre-Notice Days (CSV)</label>
                <input
                  value={preNoticeInput}
                  onChange={(e) => setPreNoticeInput(e.target.value)}
                  placeholder="7, 3, 1"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Suspend After Due (+Days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={dunningPolicy.suspend_days_after_due ?? 7}
                  onChange={(e) => setDunningPolicy((p) => ({ ...p, suspend_days_after_due: Number(e.target.value) }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Cancel After Due (+Days)</label>
                <input
                  type="number"
                  min={2}
                  max={365}
                  value={dunningPolicy.cancel_days_after_due ?? 30}
                  onChange={(e) => setDunningPolicy((p) => ({ ...p, cancel_days_after_due: Number(e.target.value) }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busyAction === "save_dunning"}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {busyAction === "save_dunning" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Policy
                </button>
              </div>
            </form>
          </div>

          {/* Interactive Dry-Run Simulator */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-indigo-600" />
                  Interactive Dry-Run Simulator (Zero Mutation)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Simulate any target date to preview exact <code className="font-mono">pre_notice</code>, <code className="font-mono">overdue_notice</code>, <code className="font-mono">suspend_7d</code>, <code className="font-mono">cancel_30d</code>, and safety skips before enabling Auto Dunning.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={dryRunAsOf}
                  onChange={(e) => setDryRunAsOf(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                  aria-label="Dry-Run Target Date"
                />
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
                    setDryRunAsOf(d);
                    handleRunDunningDryRun(d);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  +8d
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(Date.now() + 31 * 86400000).toISOString().slice(0, 10);
                    setDryRunAsOf(d);
                    handleRunDunningDryRun(d);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  +31d
                </button>
                <button
                  type="button"
                  disabled={busyAction === "dunning_dry"}
                  onClick={() => handleRunDunningDryRun()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busyAction === "dunning_dry" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  Run Dry-Run Preview
                </button>
              </div>
            </div>

            {dryRunResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Evaluated As Of</div>
                    <div className="text-xs font-mono font-bold text-slate-900 mt-1">{dryRunResult.operator_local_date} ({dryRunResult.operator_timezone})</div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-amber-800">Actionable</div>
                    <div className="text-base font-mono font-bold text-amber-900 mt-0.5">{dryRunResult.summary?.actionable ?? 0}</div>
                  </div>
                  <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-sky-800">Skipped (Safe Guard)</div>
                    <div className="text-base font-mono font-bold text-sky-900 mt-0.5">{dryRunResult.summary?.skipped ?? 0}</div>
                  </div>
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-red-800">Blocked / Held</div>
                    <div className="text-base font-mono font-bold text-red-900 mt-0.5">{dryRunResult.summary?.blocked ?? 0}</div>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5">Invoice / Sub</th>
                        <th className="px-4 py-2.5">Stage</th>
                        <th className="px-4 py-2.5">Planned Action</th>
                        <th className="px-4 py-2.5">Days Past Due</th>
                        <th className="px-4 py-2.5">Reason / Blast-Radius Guard</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(dryRunResult.actions || []).length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No invoices matched dunning rules on this date.</td></tr>
                      ) : (
                        dryRunResult.actions.map((act, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                              Inv #{act.invoice_id} {act.subscription_id ? `· Sub #${act.subscription_id}` : ""}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(act.stage)}`}>
                                {act.stage}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-slate-800">{act.action}</td>
                            <td className="px-4 py-2.5 font-mono text-[11px]">{act.days_past_due ?? "-"}</td>
                            <td className="px-4 py-2.5 text-[11px] text-slate-600">{act.reason || "-"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Suspended Subscriptions Quick Reactivate */}
          {suspendedSubs.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-2.5">
              <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                Suspended Services Ready for 1-Click Reactivation ({suspendedSubs.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {suspendedSubs.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-slate-900">Sub #{s.id} (AS{s.asn || "-"})</span>
                    <button
                      type="button"
                      disabled={busyAction === `react_${s.id}`}
                      onClick={() => handleReactivateSubscription(s.id)}
                      className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                    >
                      Reactivate Suspended Service
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Idempotent Dunning Events Audit Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">Idempotent Dunning Events Audit ({dunningEvents.length})</h2>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeDryRunEvents}
                  onChange={(e) => setIncludeDryRunEvents(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600"
                />
                Include Dry-Run Entries
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5">Invoice / Sub</th>
                    <th className="px-4 py-2.5">Stage</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dunningEvents.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No dunning events recorded yet.</td></tr>
                  ) : (
                    dunningEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{(ev.created_at || "").slice(0, 19)}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                          Inv #{ev.invoice_id} {ev.subscription_id ? `· Sub #${ev.subscription_id}` : ""}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(ev.stage)}`}>
                            {ev.stage}
                          </span>
                          {ev.dry_run && (
                            <span className="ml-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              DRY-RUN
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-slate-700">{ev.status}</td>
                        <td className="px-4 py-2.5 text-right">
                          {ev.subscription_id && !ev.dry_run && String(ev.stage || "").includes("suspend") && (
                            <button
                              type="button"
                              disabled={busyAction === `react_${ev.subscription_id}`}
                              onClick={() => handleReactivateSubscription(ev.subscription_id, ev.invoice_id)}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              Reactivate Suspended Service
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: MCP BRIDGE v2 (OPT-IN)                                     */}
      {/* ================================================================= */}
      {activeTab === "mcp" && (
        <div className="space-y-5">
          {/* Health & Heartbeat KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Bridge Status</div>
              <div className="mt-1.5 flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${mcpV2Enabled ? "bg-emerald-500" : "bg-slate-400"}`} />
                <span className="text-sm font-bold text-slate-900">{mcpV2Enabled ? "Enabled (Opt-In)" : "Disabled (Default)"}</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Last Heartbeat</div>
              <div className="mt-1.5 text-xs font-mono font-bold text-slate-900 truncate" title={mcpSummary.lastHb}>
                {mcpSummary.lastHb}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-semibold uppercase text-slate-500">24h Uptime %</div>
              <div className="mt-1.5 text-lg font-mono font-bold text-emerald-700">
                {mcpSummary.uptime != null ? `${mcpSummary.uptime}%` : "N/A"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Last Error</div>
              <div className="mt-1.5 text-xs text-slate-700 truncate" title={mcpSummary.lastErr || "None"}>
                {mcpSummary.lastErr || "None"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-center justify-center">
              <button
                type="button"
                onClick={() => setHeartbeatModal(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Activity className="h-4 w-4" /> Test Heartbeat
              </button>
            </div>
          </div>

          {/* One-Time Revealed Token Banner */}
          {revealedToken && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <Key className="h-4 w-4 text-emerald-700" />
                  One-Time Service Token for &ldquo;{revealedToken.name}&rdquo; — Copy Now (Never Shown Again!)
                </div>
                <button type="button" onClick={() => setRevealedToken(null)} className="text-emerald-700 hover:text-emerald-900">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <code className="flex-1 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 break-all">
                  {revealedToken.token}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(revealedToken.token, "Service Token Copied")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Token
                </button>
              </div>
            </div>
          )}

          {/* NOC Service Identities */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  NOC Service Identities ({mcpIdentities.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Supports <code className="font-mono">read_only</code>, <code className="font-mono">scoped_write</code>, and <code className="font-mono">full_admin</code> (all 22 MCP tools). <strong>Dedicated IP/CIDR allowlist is mandatory</strong> on every identity (wildcard <code className="font-mono">0.0.0.0/0</code> rejected).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingIdentityId(null);
                  setIdentityForm({
                    name: "",
                    mode: "read_only",
                    scopes: [...DEFAULT_READ_ONLY_SCOPE_LIST],
                    allowed_pops: "",
                    allowed_asns: "",
                    ip_allowlist: "",
                    rate_limit_per_min: 60,
                    require_tls: true,
                  });
                  setShowCreateIdentity(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" /> Create NOC Identity
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Identity / Prefix</th>
                    <th className="px-4 py-3">Mode &amp; Scopes</th>
                    <th className="px-4 py-3">Allowlists (PoP / ASN / CIDR)</th>
                    <th className="px-4 py-3">State</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mcpIdentities.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No MCP v2 service identities configured for this tenant.</td></tr>
                  ) : (
                    mcpIdentities.map((id) => {
                      const hInfo = (mcpHealth?.identities || []).find((x) => Number(x.identity_id) === Number(id.id));
                      return (
                        <tr key={id.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                              <span>{id.name}</span>
                              {id.agent_alias && (
                                <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-indigo-700">
                                  @{id.agent_alias}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">{id.token_prefix}... · {id.rate_limit_per_min}/min</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${id.mode === "full_admin" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : id.mode === "scoped_write" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-200 bg-sky-50 text-sky-700"}`}>
                              {id.mode}
                            </span>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {(id.scopes || []).slice(0, 6).map((sc) => (
                                <span key={sc} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-700">{sc}</span>
                              ))}
                              {(id.scopes || []).length > 6 && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500">+{(id.scopes || []).length - 6} more</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                            <div>PoPs: {(id.allowed_pops || []).join(", ") || "All"}</div>
                            <div>ASNs: {(id.allowed_asns || []).join(", ") || "All"}</div>
                            <div>CIDRs: {(id.ip_allowlist || []).join(", ") || "REQUIRED — Edit to add"}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(!id.is_active ? "revoked" : (hInfo?.state || "active"))}`}>
                              {!id.is_active ? "revoked" : (hInfo?.state || "active")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                            {id.is_active && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingIdentityId(id.id);
                                    setIdentityForm({
                                      name: id.name || "",
                                      agent_alias: id.agent_alias || "",
                                      mode: id.mode || "read_only",
                                      scopes: Array.isArray(id.scopes) && id.scopes.length ? id.scopes : [...DEFAULT_READ_ONLY_SCOPE_LIST],
                                      allowed_pops: (id.allowed_pops || []).join(", "),
                                      allowed_asns: (id.allowed_asns || []).join(", "),
                                      ip_allowlist: (id.ip_allowlist || []).join(", "),
                                      rate_limit_per_min: Number(id.rate_limit_per_min || 60),
                                      require_tls: Boolean(id.require_tls),
                                    });
                                    setShowCreateIdentity(true);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3 w-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction === `rot_${id.id}`}
                                  onClick={() => handleRotateIdentity(id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <RotateCcw className="h-3 w-3" /> Rotate
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction === `rev_${id.id}`}
                                  onClick={() => handleRevokeIdentity(id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <XCircle className="h-3 w-3" /> Revoke
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Managed IX Servers & Routers Vault (Encrypted SSH Credentials for MCP Agents) */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Server className="h-4 w-4 text-sky-600" />
                  Managed IX Servers &amp; Routers Vault ({mcpServers.length} Vault · {mcpSwitches.length} Switches)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Save encrypted SSH credentials for Route Servers, IX switches, and edge hosts so authorized Codex / Antigravity MCP agents can diagnose and manage them safely via <code className="font-mono">run_managed_server_cmd</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setServerModal({
                    id: null,
                    name: "",
                    role: "ix_switch",
                    vendor_os: "mikrotik",
                    host: "",
                    port: 22,
                    username: "admin",
                    auth_type: "password",
                    password: "",
                    ssh_private_key: "",
                    read_only_only: false,
                    router_ip_restriction_note: "SSH/API firewall restricted to OpenIX server IP",
                    notes: "",
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Managed IX Server
              </button>
            </div>
            <div className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900 flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                <strong>Router Security Recommendation:</strong> Restrict SSH/API management access on your MikroTik, BIRD, FRR, or switch firewalls exclusively to this OpenIX server&apos;s IP address. Stored passwords and SSH private keys are encrypted at rest (Encrypt-then-MAC) and are <strong>never</strong> returned in MCP responses.
              </span>
            </div>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-y border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Server / Role</th>
                    <th className="px-4 py-2.5">Host &amp; SSH User</th>
                    <th className="px-4 py-2.5">Access Guard</th>
                    <th className="px-4 py-2.5">Last SSH Test</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mcpServers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        No dedicated servers stored in vault yet. {mcpSwitches.length > 0 ? `(${mcpSwitches.length} configured IX switch(es) are also accessible via target_type="switch".)` : ""}
                      </td>
                    </tr>
                  ) : (
                    mcpServers.map((srv) => (
                      <tr key={srv.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{srv.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">{srv.role} · {srv.vendor_os}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                          <div>{srv.host}:{srv.port}</div>
                          <div className="text-slate-500">{srv.username} ({srv.auth_type}{srv.has_secret ? " · Encrypted" : " · No secret"})</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${srv.read_only_only ? "border-sky-200 bg-sky-50 text-sky-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                            {srv.read_only_only ? "Read-Only Lock" : "Read + Write"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[11px]">
                          {srv.last_test_at ? (
                            <span className={`font-mono font-semibold ${srv.last_test_ok ? "text-emerald-700" : "text-red-700"}`}>
                              {srv.last_test_ok ? "PASS" : "FAIL"} · {String(srv.last_test_at).slice(0, 16)}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not tested</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            disabled={busyAction === `test_srv_${srv.id}`}
                            onClick={() => handleTestServer(srv)}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                          >
                            {busyAction === `test_srv_${srv.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Test SSH
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setServerModal({
                                id: srv.id,
                                name: srv.name,
                                role: srv.role,
                                vendor_os: srv.vendor_os,
                                host: srv.host,
                                port: srv.port,
                                username: srv.username,
                                auth_type: srv.auth_type || "password",
                                password: "",
                                ssh_private_key: "",
                                read_only_only: Boolean(srv.read_only_only),
                                router_ip_restriction_note: srv.router_ip_restriction_note || "",
                                notes: srv.notes || "",
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyAction === `del_srv_${srv.id}`}
                            onClick={() => handleDeleteServer(srv)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Multi-MCP Shared Operational Data Pool & Inter-Agent Coordination Hub */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-600" />
                  Multi-MCP Shared Data Pool &amp; Inter-Agent Bus ({mcpCollab.agents.length} Agents · {mcpCollab.memory.length} Shared Keys · {mcpCollab.locks.length} Active Locks)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Multiple MCP agents (Antigravity, Codex, Claude Code, DeepSeek, NVIDIA, Ollama) receive automatic or manual callsigns (<code className="font-mono">@alias</code>), read/write the same operational pool, coordinate over the message bus, and use atomic locks to prevent collisions.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Shared Operational Data Pool */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-900">Shared Operational Data Pool ({mcpCollab.memory.length})</div>
                <form onSubmit={handleCollabSaveMemory} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input value={collabMemForm.namespace} onChange={(e) => setCollabMemForm((p) => ({ ...p, namespace: e.target.value }))} placeholder="Namespace (ops)" className={`${INPUT_CLS} font-mono`} />
                  <input required value={collabMemForm.key} onChange={(e) => setCollabMemForm((p) => ({ ...p, key: e.target.value }))} placeholder="Key (e.g. bgp_plan)" className={`${INPUT_CLS} font-mono sm:col-span-2`} />
                  <input value={collabMemForm.summary} onChange={(e) => setCollabMemForm((p) => ({ ...p, summary: e.target.value }))} placeholder="Summary / context note" className={`${INPUT_CLS} sm:col-span-3`} />
                  <input value={collabMemForm.value_text} onChange={(e) => setCollabMemForm((p) => ({ ...p, value_text: e.target.value }))} placeholder='JSON or text value (e.g. {"owner":"Codex-Ops"})' className={`${INPUT_CLS} font-mono sm:col-span-2`} />
                  <button type="submit" disabled={busyAction === "collab_mem"} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">
                    Save to Pool
                  </button>
                </form>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {mcpCollab.memory.length === 0 ? (
                    <div className="text-[11px] text-slate-500 py-3 text-center">No shared context entries yet. Agents can write via <code className="font-mono">shared_context_write</code>.</div>
                  ) : (
                    mcpCollab.memory.map((mem) => (
                      <div key={mem.id} className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-slate-900 break-all">
                            {mem.namespace}/{mem.key} <span className="text-indigo-600 font-normal">v{mem.version} · @{mem.updated_by_alias}</span>
                          </div>
                          {mem.summary && <div className="text-slate-600 mt-0.5">{mem.summary}</div>}
                          <pre className="text-[10px] font-mono text-slate-500 mt-1 whitespace-pre-wrap break-all">{JSON.stringify(mem.value)}</pre>
                        </div>
                        <button type="button" onClick={() => handleCollabDeleteMemory(mem)} className="text-red-600 hover:text-red-800 shrink-0">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Inter-MCP Agent Message Bus */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-xs font-bold text-slate-900">Inter-Agent Coordination Bus ({mcpCollab.messages.length})</div>
                <form onSubmit={handleCollabPostMessage} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={collabMsgForm.to_alias} onChange={(e) => setCollabMsgForm((p) => ({ ...p, to_alias: e.target.value }))} className={INPUT_CLS}>
                    <option value="all">Broadcast (@all)</option>
                    {mcpCollab.agents.map((ag) => (
                      <option key={ag.id} value={ag.agent_alias}>@{ag.agent_alias}</option>
                    ))}
                  </select>
                  <input value={collabMsgForm.subject} onChange={(e) => setCollabMsgForm((p) => ({ ...p, subject: e.target.value }))} placeholder="Subject (optional)" className={`${INPUT_CLS} sm:col-span-2`} />
                  <input required value={collabMsgForm.body} onChange={(e) => setCollabMsgForm((p) => ({ ...p, body: e.target.value }))} placeholder="Send directive or handoff note to peer MCP agents..." className={`${INPUT_CLS} sm:col-span-2`} />
                  <button type="submit" disabled={busyAction === "collab_msg"} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800">
                    Post to Bus
                  </button>
                </form>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {mcpCollab.messages.length === 0 ? (
                    <div className="text-[11px] text-slate-500 py-3 text-center">No inter-agent messages yet. Agents communicate via <code className="font-mono">agent_bus_post</code> / <code className="font-mono">agent_bus_read</code>.</div>
                  ) : (
                    mcpCollab.messages.map((m) => (
                      <div key={m.id} className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-mono font-bold text-slate-900">@{m.from_alias} → @{m.to_alias}</span>
                          <span className="font-mono text-[10px] text-slate-400">{String(m.created_at || "").slice(0, 19)}</span>
                        </div>
                        {m.subject && <div className="font-semibold text-slate-800 mt-0.5">{m.subject}</div>}
                        <div className="text-slate-600 mt-0.5 whitespace-pre-wrap break-words">{m.body}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Ready-to-Copy Agent Profiles (6 Ecosystems) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-emerald-600" />
                  Ready-to-Copy Agent Profiles
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Endpoint: <code className="font-mono text-slate-700">{mcpProfiles?.endpoint || "/api/v1/mcp/v2"}</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(activeProfileCopyText, `${activeAgentTab} Profile Copied`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" /> 1-Click Copy Profile
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {AGENT_PROFILE_TABS.map((at) => (
                <button
                  key={at.key}
                  type="button"
                  onClick={() => setActiveAgentTab(at.key)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeAgentTab === at.key
                      ? "border-emerald-600 bg-emerald-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {at.label}
                </button>
              ))}
            </div>

            {activeAgentProfile?.important_note && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Important:</strong> {activeAgentProfile.important_note}
              </div>
            )}

            <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 text-[11px] font-mono text-emerald-300 leading-relaxed">
              {activeProfileCopyText || "Loading client profile..."}
            </pre>
          </div>

          {/* Time-Bounded Redacted Debug Mode + MCP Audit Log */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Shield className="h-4 w-4 text-amber-600" />
                Time-Bounded Redacted Debug Mode
              </h3>
              <p className="text-xs text-slate-500">
                Default OFF. Max TTL 60 minutes. Tokens, secrets, and card fields are strictly redacted even during debug capture.
              </p>
              <div className="flex items-center gap-2">
                <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${mcpDebug?.mcp_debug_enabled ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                  {mcpDebug?.mcp_debug_enabled ? "ACTIVE" : "OFF (Default)"}
                </span>
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Redaction Enforced
                </span>
              </div>
              {mcpDebug?.debug_expires_at && (
                <div className="text-[11px] font-mono text-amber-700">Expires: {mcpDebug.debug_expires_at}</div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={mcpDebugTtl}
                  onChange={(e) => setMcpDebugTtl(Number(e.target.value))}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                />
                <span className="text-xs text-slate-500">min (max 60)</span>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction === "mcp_debug"}
                  onClick={() => handleToggleMcpDebug(true)}
                  className="flex-1 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  Enable Debug
                </button>
                <button
                  type="button"
                  disabled={busyAction === "mcp_debug"}
                  onClick={() => handleToggleMcpDebug(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Turn OFF
                </button>
              </div>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-sm font-bold text-slate-900">MCP v2 Audit Log ({mcpAudit.length})</h3>
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="px-4 py-2">Time</th>
                      <th className="px-4 py-2">Tool / Action</th>
                      <th className="px-4 py-2">Identity</th>
                      <th className="px-4 py-2">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mcpAudit.length === 0 ? (
                      <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-500">No MCP audit entries yet.</td></tr>
                    ) : (
                      mcpAudit.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{(a.created_at || "").slice(0, 19)}</td>
                          <td className="px-4 py-2 font-mono text-[11px] font-semibold text-slate-900">{a.tool_name || a.action || "-"}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-600">#{a.identity_id || "-"}</td>
                          <td className="px-4 py-2">
                            <span className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClass(a.status || a.decision)}`}>
                              {a.status || a.decision || "ok"}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALS                                                            */}
      {/* ================================================================= */}

      {/* Create Tenant Modal */}
      {showCreateTenant && (
        <ModalShell
          title="Create Merchant Tenant"
          subtitle="Each tenant has isolated catalog, invoices, payment vault, and dunning schedules."
          onClose={() => setShowCreateTenant(false)}
        >
          <form onSubmit={handleCreateTenant} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className={LABEL_CLS}>Slug (lowercase)</label>
              <input
                required
                pattern="^[a-z0-9][a-z0-9_-]*$"
                value={newTenantForm.slug}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, slug: e.target.value.toLowerCase() }))}
                placeholder="e.g. ix-tr-entity"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Legal Entity Name</label>
              <input
                required
                value={newTenantForm.legal_name}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, legal_name: e.target.value }))}
                placeholder="Example IX GmbH"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Country (ISO-2)</label>
              <input
                required
                list="country-iso-presets"
                value={newTenantForm.country_code}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, country_code: e.target.value.toUpperCase() }))}
                className={`${INPUT_CLS} font-mono uppercase`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Default Currency</label>
              <input
                required
                list="currency-presets"
                value={newTenantForm.default_currency}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, default_currency: e.target.value.toUpperCase() }))}
                className={`${INPUT_CLS} font-mono uppercase`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Tax ID</label>
              <input
                value={newTenantForm.tax_id}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, tax_id: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Timezone</label>
              <input
                value={newTenantForm.timezone}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, timezone: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Billing Email</label>
              <input
                type="email"
                value={newTenantForm.billing_email}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, billing_email: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>e-Invoice Provider</label>
              <input
                value={newTenantForm.e_invoice_provider}
                onChange={(e) => setNewTenantForm((p) => ({ ...p, e_invoice_provider: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateTenant(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={busyAction === "create_tenant"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                Create Tenant
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Add / Edit Product Modal */}
      {productModal && (
        <ModalShell
          title={productModal.mode === "create" ? "Add Catalog Product" : `Edit Product: ${productModal.form.sku}`}
          subtitle="Monetary fields are converted cleanly to integer minor units (zero floating-point drift)."
          maxWidth="max-w-3xl"
          onClose={() => setProductModal(null)}
        >
          <form onSubmit={handleSaveProduct} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLS}>SKU</label>
                <input
                  required
                  disabled={productModal.mode === "edit"}
                  value={productModal.form.sku}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, sku: e.target.value.toUpperCase() } }))}
                  placeholder="IX-10G-FRA1"
                  className={`${INPUT_CLS} font-mono uppercase disabled:bg-slate-100`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>Product Name</label>
                <input
                  required
                  value={productModal.form.name}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, name: e.target.value } }))}
                  placeholder="10G Peering Port (FRA1)"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Product Type</label>
                <select
                  value={productModal.form.product_type}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, product_type: e.target.value } }))}
                  className={INPUT_CLS}
                >
                  {PRODUCT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>Access Type</label>
                <select
                  value={productModal.form.access_type}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, access_type: e.target.value } }))}
                  className={INPUT_CLS}
                >
                  {ACCESS_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>PoP Name</label>
                <input
                  value={productModal.form.pop_name}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, pop_name: e.target.value } }))}
                  placeholder="Equinix FR5 / IST1"
                  className={INPUT_CLS}
                />
              </div>
            </div>

            {/* Physical Port Speed vs Service Rate Limit + Presets */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800">Speed Helper Presets (Physical Port vs Service Rate Limit)</span>
                <div className="flex flex-wrap gap-1">
                  {SPEED_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      onClick={() =>
                        setProductModal((p) => ({
                          ...p,
                          form: {
                            ...p.form,
                            physical_port_speed_mbps: pr.phy,
                            service_rate_limit_mbps: pr.svc,
                          },
                        }))
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-700 hover:border-emerald-600 hover:text-emerald-700"
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Physical Port Speed (Mbps)</label>
                  <input
                    type="number"
                    min={0}
                    value={productModal.form.physical_port_speed_mbps}
                    onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, physical_port_speed_mbps: Number(e.target.value) } }))}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Service Rate Limit (Mbps)</label>
                  <input
                    type="number"
                    min={0}
                    value={productModal.form.service_rate_limit_mbps}
                    onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, service_rate_limit_mbps: Number(e.target.value) } }))}
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
              </div>
            </div>

            {/* Pricing & Billing */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className={LABEL_CLS}>Pricing Model</label>
                <select
                  value={productModal.form.pricing_model}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, pricing_model: e.target.value } }))}
                  className={INPUT_CLS}
                >
                  {PRICING_MODELS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>Setup Fee (Major)</label>
                <input
                  value={productModal.form.setup_fee_major}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, setup_fee_major: e.target.value } }))}
                  placeholder="250.00"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Recurring Fee (Major)</label>
                <input
                  value={productModal.form.recurring_fee_major}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, recurring_fee_major: e.target.value } }))}
                  placeholder="400.00"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Currency</label>
                <input
                  list="currency-presets"
                  value={productModal.form.currency}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, currency: e.target.value.toUpperCase() } }))}
                  className={`${INPUT_CLS} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Tax Rate (%)</label>
                <input
                  value={productModal.form.tax_rate_pct}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, tax_rate_pct: e.target.value } }))}
                  placeholder="20"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Billing Cycle</label>
                <select
                  value={productModal.form.billing_cycle}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, billing_cycle: e.target.value } }))}
                  className={INPUT_CLS}
                >
                  {BILLING_CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>Due Days</label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={productModal.form.due_days}
                  onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, due_days: Number(e.target.value) } }))}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Trial Days / Stock (-1=Unlim)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={productModal.form.trial_days}
                    onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, trial_days: Number(e.target.value) } }))}
                    title="Trial Days"
                    className={`${INPUT_CLS} font-mono`}
                  />
                  <input
                    type="number"
                    min={-1}
                    value={productModal.form.stock_total}
                    onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, stock_total: Number(e.target.value) } }))}
                    title="Stock Total (-1 for unlimited)"
                    className={`${INPUT_CLS} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              {[
                ["supported_technically", "Technically Supported"],
                ["is_active", "Active in Store"],
                ["requires_contract", "Requires Signed Contract"],
                ["requires_existing_access", "Requires Existing Access Port"],
                ["trial_requires_card", "Trial Requires Card (Default OFF)"],
              ].map(([k, lbl]) => (
                <label key={k} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(productModal.form[k])}
                    onChange={(e) => setProductModal((p) => ({ ...p, form: { ...p.form, [k]: e.target.checked } }))}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  {lbl}
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setProductModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={busyAction === "save_product"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                {productModal.mode === "create" ? "Create Product" : "Save Changes"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Price & Send Quote Modal */}
      {quoteModal && (
        <ModalShell
          title={`Price & Send Quote: ${quoteModal.quote_number}`}
          subtitle={`Current Price Version: v${quoteModal.price_version} (will bump automatically on save)`}
          maxWidth="max-w-xl"
          onClose={() => setQuoteModal(null)}
        >
          <form onSubmit={handleSaveQuote} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLS}>Setup Fee (Major)</label>
              <input value={quoteModal.setup_major} onChange={(e) => setQuoteModal((p) => ({ ...p, setup_major: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Recurring Fee (Major)</label>
              <input value={quoteModal.recurring_major} onChange={(e) => setQuoteModal((p) => ({ ...p, recurring_major: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Currency</label>
              <input value={quoteModal.currency} onChange={(e) => setQuoteModal((p) => ({ ...p, currency: e.target.value.toUpperCase() }))} className={`${INPUT_CLS} font-mono uppercase`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Tax Rate (%)</label>
              <input value={quoteModal.tax_pct} onChange={(e) => setQuoteModal((p) => ({ ...p, tax_pct: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Expiry Date</label>
              <input type="date" value={quoteModal.valid_until} onChange={(e) => setQuoteModal((p) => ({ ...p, valid_until: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Quote Status</label>
              <select value={quoteModal.status} onChange={(e) => setQuoteModal((p) => ({ ...p, status: e.target.value }))} className={INPUT_CLS}>
                <option value="sent">Sent to Member</option>
                <option value="draft">Draft</option>
                <option value="rejected">Rejected</option>
                <option value="expired">Expired</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLS}>Commercial Notes</label>
              <textarea rows={2} value={quoteModal.notes} onChange={(e) => setQuoteModal((p) => ({ ...p, notes: e.target.value }))} className={INPUT_CLS} />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setQuoteModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "save_quote"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                Save &amp; Send Quote
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Official e-Document Modal */}
      {edocModal && (
        <ModalShell
          title={`Official e-Document Reference: ${edocModal.invoice_number}`}
          subtitle="Tracked strictly separately from OpenIX internal proforma PDF."
          maxWidth="max-w-md"
          onClose={() => setEdocModal(null)}
        >
          <form onSubmit={handleSaveEDoc} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>e-Document Status</label>
              <select
                value={edocModal.e_document_status}
                onChange={(e) => setEdocModal((p) => ({ ...p, e_document_status: e.target.value }))}
                className={INPUT_CLS}
              >
                <option value="not_required">not_required</option>
                <option value="pending_authorized_integration">pending_authorized_integration</option>
                <option value="issued">issued</option>
                <option value="failed">failed</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>Official e-Fatura / e-Arsiv / Peppol Ref</label>
              <input
                value={edocModal.e_document_ref}
                onChange={(e) => setEdocModal((p) => ({ ...p, e_document_ref: e.target.value }))}
                placeholder="e.g. GIB2026000000123"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEdocModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "save_edoc"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">Save e-Doc Ref</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Defer Due Date Modal */}
      {deferModal && (
        <ModalShell
          title={`Defer Invoice Due Date: ${deferModal.invoice_number}`}
          subtitle="Deferring automatically pauses +7d/+30d dunning until the deferred date."
          maxWidth="max-w-md"
          onClose={() => setDeferModal(null)}
        >
          <form onSubmit={handleDeferInvoice} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>Defer Until (Future Date)</label>
              <input
                required
                type="date"
                value={deferModal.deferred_until}
                onChange={(e) => setDeferModal((p) => ({ ...p, deferred_until: e.target.value }))}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Audit Reason (min 3 chars)</label>
              <input
                required
                minLength={3}
                value={deferModal.reason}
                onChange={(e) => setDeferModal((p) => ({ ...p, reason: e.target.value }))}
                placeholder="e.g. Approved 14-day wire transfer extension"
                className={INPUT_CLS}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDeferModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "defer_inv"} className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white">Defer Due Date</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Refund Modal */}
      {refundModal && (
        <ModalShell
          title={`Refund Payment #${refundModal.id}`}
          subtitle={`Remaining refundable: ${formatMoney(refundModal.remaining_minor, refundModal.currency)}`}
          maxWidth="max-w-md"
          onClose={() => setRefundModal(null)}
        >
          <form onSubmit={handleRefundPayment} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>Refund Amount ({refundModal.currency})</label>
              <input
                value={refundModal.amount_major}
                onChange={(e) => setRefundModal((p) => ({ ...p, amount_major: e.target.value }))}
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Reason</label>
              <input
                value={refundModal.reason}
                onChange={(e) => setRefundModal((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Duplicate payment or service cancellation"
                className={INPUT_CLS}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRefundModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "refund_pay"} className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white">Process Refund</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Reconcile Bank Wire Modal */}
      {wireModal && (
        <ModalShell
          title={`Reconcile Bank Wire (Payment #${wireModal.id})`}
          subtitle="Manual Finance Admin verification for IBAN/SEPA/SWIFT bank transfer."
          maxWidth="max-w-md"
          onClose={() => setWireModal(null)}
        >
          <form onSubmit={handleReconcileWire} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>Wire Reference Code</label>
              <input value={wireModal.reference_code} onChange={(e) => setWireModal((p) => ({ ...p, reference_code: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Received Amount ({wireModal.currency})</label>
              <input value={wireModal.received_major} onChange={(e) => setWireModal((p) => ({ ...p, received_major: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div>
              <label className={LABEL_CLS}>Bank Statement TX ID</label>
              <input value={wireModal.bank_tx_id} onChange={(e) => setWireModal((p) => ({ ...p, bank_tx_id: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setWireModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "reconcile_wire"} className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white">Confirm Settlement</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Mark Disputed Modal */}
      {disputeModal && (
        <ModalShell
          title={`Mark Payment #${disputeModal.id} Disputed`}
          subtitle="Automatically freezes +7d/+30d dunning on the linked invoice."
          maxWidth="max-w-md"
          onClose={() => setDisputeModal(null)}
        >
          <form onSubmit={handleDisputePayment} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>Dispute Reason</label>
              <input required value={disputeModal.reason} onChange={(e) => setDisputeModal((p) => ({ ...p, reason: e.target.value }))} className={INPUT_CLS} />
            </div>
            <div>
              <label className={LABEL_CLS}>Provider Dispute ID (optional)</label>
              <input value={disputeModal.provider_dispute_id} onChange={(e) => setDisputeModal((p) => ({ ...p, provider_dispute_id: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDisputeModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "dispute_pay"} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">Mark Disputed &amp; Freeze Dunning</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Provisioning Config Diff & Rollback Plan Modal */}
      {jobDetailModal && (
        <ModalShell
          title={`Provisioning Job #${jobDetailModal.id} (${jobDetailModal.job_type})`}
          subtitle={`Adapter: ${jobDetailModal.adapter_mode || "simulated"} · Status: ${jobDetailModal.status}`}
          maxWidth="max-w-3xl"
          onClose={() => setJobDetailModal(null)}
        >
          <div className="space-y-4 text-xs">
            <div>
              <div className="font-bold text-slate-800 mb-1">Config Diff</div>
              <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3.5 text-[11px] font-mono text-emerald-300">
                {jobDetailModal.config_diff || "No switch config diff generated."}
              </pre>
            </div>
            <div>
              <div className="font-bold text-slate-800 mb-1">Preflight Gates</div>
              <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">
                {JSON.stringify(jobDetailModal.preflight || {}, null, 2)}
              </pre>
            </div>
            <div>
              <div className="font-bold text-slate-800 mb-1">Rollback Plan</div>
              <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">
                {JSON.stringify(jobDetailModal.rollback_plan || {}, null, 2)}
              </pre>
            </div>
            <div>
              <div className="font-bold text-slate-800 mb-1">Execution Log</div>
              <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">
                {JSON.stringify(jobDetailModal.execution_log || [], null, 2)}
              </pre>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Confirm Physical Cross-Connect Modal */}
      {crossConnectModal && (
        <ModalShell
          title={`Confirm Physical Cross-Connect (Job #${crossConnectModal.id})`}
          subtitle="Activates physical port service and starts delivered_at / trial_ends_at clocks."
          maxWidth="max-w-md"
          onClose={() => setCrossConnectModal(null)}
        >
          <form onSubmit={handleConfirmCrossConnect} className="space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={crossConnectModal.cross_connect_confirmed}
                onChange={(e) => setCrossConnectModal((p) => ({ ...p, cross_connect_confirmed: e.target.checked }))}
                className="rounded border-slate-300 text-emerald-600"
              />
              Physical Cross-Connect Patched &amp; Verified
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={crossConnectModal.link_up_confirmed}
                onChange={(e) => setCrossConnectModal((p) => ({ ...p, link_up_confirmed: e.target.checked }))}
                className="rounded border-slate-300 text-emerald-600"
              />
              Optical Link UP Confirmed
            </label>
            <div>
              <label className={LABEL_CLS}>Patch Panel Ref</label>
              <input value={crossConnectModal.patch_panel_ref} onChange={(e) => setCrossConnectModal((p) => ({ ...p, patch_panel_ref: e.target.value }))} placeholder="PP-FRA1-04 / Port 12" className={`${INPUT_CLS} font-mono`} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL_CLS}>Switch Port</label>
                <input value={crossConnectModal.switch_port} onChange={(e) => setCrossConnectModal((p) => ({ ...p, switch_port: e.target.value }))} placeholder="Ethernet1/12" className={`${INPUT_CLS} font-mono`} />
              </div>
              <div>
                <label className={LABEL_CLS}>Optical Rx (dBm)</label>
                <input type="number" step="0.1" value={crossConnectModal.optical_rx_dbm} onChange={(e) => setCrossConnectModal((p) => ({ ...p, optical_rx_dbm: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>NOC Note</label>
              <input value={crossConnectModal.note} onChange={(e) => setCrossConnectModal((p) => ({ ...p, note: e.target.value }))} className={INPUT_CLS} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCrossConnectModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "confirm_xc"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">Confirm &amp; Activate</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Complete Manual Job Modal */}
      {manualCompleteModal && (
        <ModalShell
          title={`Complete Manual Job #${manualCompleteModal.id} (${manualCompleteModal.job_type})`}
          maxWidth="max-w-md"
          onClose={() => setManualCompleteModal(null)}
        >
          <form onSubmit={handleCompleteManualJob} className="space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={manualCompleteModal.delivered}
                onChange={(e) => setManualCompleteModal((p) => ({ ...p, delivered: e.target.checked }))}
                className="rounded border-slate-300 text-emerald-600"
              />
              Mark Service Delivered &amp; Active
            </label>
            <div>
              <label className={LABEL_CLS}>Completion Note</label>
              <textarea rows={2} value={manualCompleteModal.note} onChange={(e) => setManualCompleteModal((p) => ({ ...p, note: e.target.value }))} className={INPUT_CLS} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setManualCompleteModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "complete_manual"} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white">Complete Job</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* IPv4/IPv6 Quality Check Result Modal */}
      {qaResultModal && (
        <ModalShell
          title="IPv4 / IPv6 Quality Check Report"
          subtitle={`Overall: ${qaResultModal.overall_passed ? "PASSED" : "ATTENTION REQUIRED"}`}
          maxWidth="max-w-2xl"
          onClose={() => setQaResultModal(null)}
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className={`rounded-lg border p-3 text-center font-bold ${qaResultModal.overall_passed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                Overall: {qaResultModal.overall_passed ? "PASS" : "FAIL"}
              </div>
              <div className={`rounded-lg border p-3 text-center font-bold ${qaResultModal.ipv4_passed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                IPv4: {qaResultModal.ipv4_passed ? "PASS" : "FAIL"}
              </div>
              <div className={`rounded-lg border p-3 text-center font-bold ${qaResultModal.ipv6_passed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                IPv6: {qaResultModal.ipv6_passed ? "PASS" : "FAIL"}
              </div>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">
              {JSON.stringify(qaResultModal.checks || qaResultModal, null, 2)}
            </pre>
          </div>
        </ModalShell>
      )}

      {/* Create / Edit MCP v2 NOC Service Identity Modal */}
      {showCreateIdentity && (
        <ModalShell
          title={editingIdentityId ? "Edit MCP Bridge v2 Service Identity" : "Create MCP Bridge v2 NOC Service Identity"}
          subtitle="Dedicated IP/CIDR allowlist is mandatory on all MCP identities. Wildcard 0.0.0.0/0 is rejected."
          maxWidth="max-w-2xl"
          onClose={() => { setShowCreateIdentity(false); setEditingIdentityId(null); }}
        >
          <form onSubmit={handleCreateIdentity} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLS}>Identity Name</label>
                <input
                  required
                  minLength={2}
                  value={identityForm.name}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. codex-full-ops"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Agent Alias (Manual or Blank = Auto)</label>
                <input
                  value={identityForm.agent_alias}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, agent_alias: e.target.value }))}
                  placeholder="e.g. Codex-Ops (auto if empty)"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Access Mode</label>
                <select
                  value={identityForm.mode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setIdentityForm((p) => ({
                      ...p,
                      mode: nextMode,
                      scopes:
                        nextMode === "full_admin"
                          ? [...ALL_SCOPE_LIST]
                          : nextMode === "read_only"
                            ? p.scopes.filter((s) => READ_ONLY_SCOPE_IDS.has(s))
                            : p.scopes,
                    }));
                  }}
                  className={INPUT_CLS}
                >
                  <option value="read_only">read_only (Default Safe Diagnostics)</option>
                  <option value="scoped_write">scoped_write (Granular Write Scopes)</option>
                  <option value="full_admin">full_admin (Full 29-Tool Management)</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 max-h-60 overflow-y-auto">
              <div className="text-[11px] font-bold text-slate-800">Scopes ({identityForm.scopes.length} selected)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {MCP_SCOPES.map((sc) => {
                  const isWriteScope = !READ_ONLY_SCOPE_IDS.has(sc.id);
                  const disabled = (isWriteScope && identityForm.mode === "read_only") || identityForm.mode === "full_admin";
                  const checked = identityForm.mode === "full_admin" || (!disabled && identityForm.scopes.includes(sc.id));
                  return (
                    <label key={sc.id} className={`flex items-start gap-2 text-xs ${disabled ? "opacity-60" : "cursor-pointer"}`}>
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={checked}
                        onChange={(e) => {
                          setIdentityForm((p) => ({
                            ...p,
                            scopes: e.target.checked
                              ? [...new Set([...p.scopes, sc.id])]
                              : p.scopes.filter((x) => x !== sc.id),
                          }));
                        }}
                        className="mt-0.5 rounded border-slate-300 text-emerald-600"
                      />
                      <span className="min-w-0">
                        <strong className="font-mono text-slate-900">{sc.label}</strong>
                        <span className="block text-[10px] text-slate-500">{sc.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLS}>PoP Allowlist (CSV, optional)</label>
                <input
                  value={identityForm.allowed_pops}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, allowed_pops: e.target.value }))}
                  placeholder="FRA1, IST1"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>ASN Allowlist (CSV, optional)</label>
                <input
                  value={identityForm.allowed_asns}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, allowed_asns: e.target.value }))}
                  placeholder="212513, 64550"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>Dedicated IP / CIDR Allowlist (REQUIRED)</label>
                <input
                  required
                  value={identityForm.ip_allowlist}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, ip_allowlist: e.target.value }))}
                  placeholder="203.0.113.10/32, 10.0.0.0/24"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={identityForm.require_tls}
                    onChange={(e) => setIdentityForm((p) => ({ ...p, require_tls: e.target.checked }))}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Require TLS
                </label>
                <div className="flex items-center gap-1.5 text-xs text-slate-700">
                  <span>Rate/min:</span>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={identityForm.rate_limit_per_min}
                    onChange={(e) => setIdentityForm((p) => ({ ...p, rate_limit_per_min: Number(e.target.value) }))}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setShowCreateIdentity(false); setEditingIdentityId(null); }} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
                <button type="submit" disabled={busyAction === "create_ident"} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
                  {editingIdentityId ? "Save Changes" : "Create Identity"}
                </button>
              </div>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Add / Edit Managed IX Server Modal */}
      {serverModal && (
        <ModalShell
          title={serverModal.id ? `Edit Managed IX Server: ${serverModal.name}` : "Add Managed IX Server / Router"}
          subtitle="Credentials are encrypted with Encrypt-then-MAC and never returned via MCP. Restrict router SSH firewall to OpenIX IP."
          maxWidth="max-w-xl"
          onClose={() => setServerModal(null)}
        >
          <form onSubmit={handleSaveServer} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLS}>Server Name</label>
                <input required value={serverModal.name} onChange={(e) => setServerModal((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. IST-Core-MikroTik-01" className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_CLS}>Role</label>
                <select value={serverModal.role} onChange={(e) => setServerModal((p) => ({ ...p, role: e.target.value }))} className={INPUT_CLS}>
                  <option value="ix_switch">IX Switch / Core Fabric</option>
                  <option value="route_server">Route Server (BIRD / OpenBGPD)</option>
                  <option value="edge_router">Edge / Border Router</option>
                  <option value="speedtest_node">Speed Test Node</option>
                  <option value="app_host">Application / Utility Host</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>Vendor / OS</label>
                <select value={serverModal.vendor_os} onChange={(e) => setServerModal((p) => ({ ...p, vendor_os: e.target.value }))} className={INPUT_CLS}>
                  <option value="mikrotik">MikroTik RouterOS</option>
                  <option value="linux_bird">Linux / BIRD2</option>
                  <option value="ubuntu">Ubuntu / Debian</option>
                  <option value="arista">Arista EOS</option>
                  <option value="cisco">Cisco IOS / NX-OS</option>
                  <option value="juniper">Juniper Junos</option>
                  <option value="huawei">Huawei VRP</option>
                  <option value="nokia">Nokia SR OS</option>
                  <option value="proxmox">Proxmox VE</option>
                  <option value="vyos">VyOS / FRR</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className={LABEL_CLS}>Host / IP</label>
                  <input required value={serverModal.host} onChange={(e) => setServerModal((p) => ({ ...p, host: e.target.value }))} placeholder="203.0.113.5" className={`${INPUT_CLS} font-mono`} />
                </div>
                <div>
                  <label className={LABEL_CLS}>SSH Port</label>
                  <input type="number" min={1} max={65535} value={serverModal.port} onChange={(e) => setServerModal((p) => ({ ...p, port: Number(e.target.value) }))} className={`${INPUT_CLS} font-mono`} />
                </div>
              </div>
              <div>
                <label className={LABEL_CLS}>SSH Username</label>
                <input required value={serverModal.username} onChange={(e) => setServerModal((p) => ({ ...p, username: e.target.value }))} className={`${INPUT_CLS} font-mono`} />
              </div>
              <div>
                <label className={LABEL_CLS}>Authentication Type</label>
                <select value={serverModal.auth_type} onChange={(e) => setServerModal((p) => ({ ...p, auth_type: e.target.value }))} className={INPUT_CLS}>
                  <option value="password">Password (Encrypted)</option>
                  <option value="ssh_key">SSH Private Key (Encrypted)</option>
                </select>
              </div>
            </div>

            {serverModal.auth_type === "ssh_key" ? (
              <div>
                <label className={LABEL_CLS}>SSH Private Key {serverModal.id ? "(leave blank to keep saved key)" : ""}</label>
                <textarea rows={4} value={serverModal.ssh_private_key} onChange={(e) => setServerModal((p) => ({ ...p, ssh_private_key: e.target.value }))} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" className={`${INPUT_CLS} font-mono`} />
              </div>
            ) : (
              <div>
                <label className={LABEL_CLS}>SSH Password {serverModal.id ? "(leave blank to keep saved password)" : ""}</label>
                <PasswordInput value={serverModal.password} onChange={(e) => setServerModal((p) => ({ ...p, password: e.target.value }))} placeholder={serverModal.id ? "•••••••• (unchanged)" : "Router SSH password"} className={`${INPUT_CLS} font-mono`} />
              </div>
            )}

            <div>
              <label className={LABEL_CLS}>Router IP Firewall Restriction Note</label>
              <input value={serverModal.router_ip_restriction_note} onChange={(e) => setServerModal((p) => ({ ...p, router_ip_restriction_note: e.target.value }))} placeholder="e.g. /ip service set ssh address=45.196.232.178/32" className={`${INPUT_CLS} font-mono`} />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input type="checkbox" checked={Boolean(serverModal.read_only_only)} onChange={(e) => setServerModal((p) => ({ ...p, read_only_only: e.target.checked }))} className="rounded border-slate-300 text-emerald-600" />
              Lock this server to read-only diagnostics only (blocks config/write SSH commands even for full_admin)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setServerModal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "save_srv"} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700">
                {serverModal.id ? "Save Server" : "Store Encrypted Server"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Test Heartbeat Modal */}
      {heartbeatModal && (
        <ModalShell
          title="Test MCP Bridge v2 Heartbeat"
          subtitle="Send a live heartbeat sample via POST /api/v1/mcp/v2/heartbeat or refresh health metrics."
          maxWidth="max-w-md"
          onClose={() => setHeartbeatModal(false)}
        >
          <form onSubmit={handleTestHeartbeat} className="space-y-3">
            <div>
              <label className={LABEL_CLS}>MCP Service Token (X-MCP-Token, optional to just refresh)</label>
              <PasswordInput
                value={heartbeatToken}
                onChange={(e) => setHeartbeatToken(e.target.value)}
                placeholder="oix_mcp2_..."
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setHeartbeatModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busyAction === "test_hb"} className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white">
                {heartbeatToken.trim() ? "Send Live Heartbeat" : "Refresh Health"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
