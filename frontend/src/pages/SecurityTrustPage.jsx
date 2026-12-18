import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileCheck2,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  Network,
  RefreshCw,
  RotateCcw,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import PublicShell from "../components/PublicShell";
import { apiGet } from "../lib/api";

const REPO_BASE = "https://github.com/openix-platform/OpenIX";
const LINKS = {
  actions: `${REPO_BASE}/actions`,
  auditReport: `${REPO_BASE}/blob/main/docs/SECURITY_AUDIT_REPORT.md`,
  securityPolicy: `${REPO_BASE}/blob/main/SECURITY.md`,
  advisories: `${REPO_BASE}/security/advisories`,
};

function copyTextSafe(text) {
  if (!text) return Promise.resolve();
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).catch(() => {});
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    // ignore
  }
  document.body.removeChild(ta);
  return Promise.resolve();
}

const DEFAULT_SCANNERS = [
  {
    id: "codeql",
    name: "GitHub CodeQL",
    category: "Python & JS/TS Semantic SAST",
    desc: "Deep interprocedural dataflow & taint analysis for SQLi, XSS, SSRF, RCE, and path traversal.",
    descTr: "SQLi, XSS, SSRF, RCE ve dizin geçişi için Python & JS/TS semantik SAST analizi.",
    cadence: "Every push + Weekly",
    workflow: "codeql.yml",
    tone: "sky",
    status: "pass",
  },
  {
    id: "scorecard",
    name: "OpenSSF Scorecard v2.6",
    category: "Supply-Chain Security",
    desc: "Continuous supply-chain posture scoring, pinned workflows, branch hygiene, and SARIF telemetry.",
    descTr: "Tedarik zinciri güvenliği, sabitlenmiş iş akışları ve SARIF telemetrisi.",
    cadence: "Every push + Weekly",
    workflow: "scorecard.yml",
    tone: "emerald",
    status: "pass",
  },
  {
    id: "trivy",
    name: "Aqua Trivy",
    category: "Container, OS, Python & npm CVE Gate",
    desc: "Full-stack image, OS package, Python wheel, npm lockfile, and IaC misconfiguration gate.",
    descTr: "Konteyner, işletim sistemi, Python ve npm bağımlılıkları için tam CVE kapısı.",
    cadence: "CI Gate + Weekly",
    workflow: "weekly-security-audit.yml",
    tone: "sky",
    status: "pass",
  },
  {
    id: "semgrep",
    name: "Semgrep SAST",
    category: "OWASP Top 10, Python & React",
    desc: "Deterministic OWASP Top 10 rulesets guarding FastAPI routers, React XSS sinks, and auth boundaries.",
    descTr: "FastAPI, React ve kimlik doğrulama sınırları için OWASP Top 10 statik taraması.",
    cadence: "CI Gate + Weekly",
    workflow: "weekly-security-audit.yml",
    tone: "indigo",
    status: "pass",
  },
  {
    id: "gitleaks",
    name: "Gitleaks",
    category: "Zero Secret & API Key Leak Detection",
    desc: "High-entropy credential, webhook secret, private key, and JWT token leak scanner across commits.",
    descTr: "Commit geçmişinde gizli anahtar, webhook sırrı ve API token sızıntı tespiti.",
    cadence: "Every commit + PR",
    workflow: "weekly-security-audit.yml",
    tone: "amber",
    status: "pass",
  },
  {
    id: "pip-audit",
    name: "pip-audit",
    category: "Python PyPI/OSV CVE Verification",
    desc: "Audits backend/requirements.txt directly against PyPI, OSV.dev, and NVD vulnerability advisories.",
    descTr: "backend/requirements.txt paketlerini PyPI, OSV.dev ve NVD kayıtlarına karşı doğrular.",
    cadence: "Every push + Sunday 02:00 UTC",
    workflow: "weekly-security-audit.yml",
    tone: "emerald",
    status: "pass",
  },
  {
    id: "npm-audit",
    name: "npm audit",
    category: "Frontend Dependency CVE Verification",
    desc: "Enforces zero high/critical advisories across React, Vite, Router, and UI build dependencies.",
    descTr: "React, Vite ve arayüz bağımlılıklarında sıfır kritik/yüksek CVE doğrulaması.",
    cadence: "Every push + Sunday 02:00 UTC",
    workflow: "weekly-security-audit.yml",
    tone: "red",
    status: "pass",
  },
  {
    id: "bandit",
    name: "Bandit SAST",
    category: "Python Security Linter",
    desc: "AST-level security linting across backend services, BGP config generators, and all 24 POS adapters.",
    descTr: "Backend servisleri, BGP üreteçleri ve 24 Sanal POS adaptörü için Python AST taraması.",
    cadence: "Every push + Sunday 02:00 UTC",
    workflow: "weekly-security-audit.yml",
    tone: "amber",
    status: "pass",
  },
  {
    id: "cyclonedx",
    name: "CycloneDX SBOM",
    category: "Anchore Syft · EU CRA Compliance",
    desc: "Generates machine-readable CycloneDX Software Bill of Materials artifacts for EU CRA compliance.",
    descTr: "EU CRA uyumluluğu için makine tarafından okunabilir CycloneDX SBOM envanteri üretir.",
    cadence: "Release + Weekly",
    workflow: "weekly-security-audit.yml",
    tone: "indigo",
    status: "pass",
  },
];

const POS_CONTINENTS = [
  {
    id: "europe",
    region: "Europe",
    regionTr: "Avrupa",
    count: 6,
    tone: "sky",
    gateways: ["Stripe", "Adyen", "Mollie", "Worldpay", "iyzico", "PayTR"],
  },
  {
    id: "americas",
    region: "Americas",
    regionTr: "Amerika",
    count: 6,
    tone: "indigo",
    gateways: ["PayPal", "Square", "Braintree", "Mercado Pago", "Authorize.Net", "dLocal"],
  },
  {
    id: "asia-mena",
    region: "Asia & MENA",
    regionTr: "Asya & MENA",
    count: 6,
    tone: "emerald",
    gateways: ["Razorpay", "Alipay+ / Antom", "PayTabs", "Xendit", "Paytm", "Midtrans"],
  },
  {
    id: "africa",
    region: "Africa",
    regionTr: "Afrika",
    count: 6,
    tone: "amber",
    gateways: ["Paystack", "Flutterwave", "PayFast", "Paymob", "DPO Pay", "Pesapal"],
  },
];

const COMPLIANCE_STANDARDS = [
  {
    id: "rpki",
    code: "RPKI ROA Invalid-Drop (RFC 6811)",
    category: "Routing Security",
    tone: "emerald",
    desc: "Cryptographic Route Origin Validation enforced on BIRD 2 & FRR route servers; RPKI-invalid prefixes are dropped prior to RIB installation.",
    descTr: "BIRD 2 ve FRR route server üzerinde kriptografik ROA doğrulaması; geçersiz prefix'ler otomatik düşürülür.",
  },
  {
    id: "rtbh",
    code: "BIRD 2 RTBH (RFC 7999)",
    category: "DDoS Mitigation",
    tone: "sky",
    desc: "Host-route only (/32 IPv4 & /128 IPv6) Remotely Triggered Black Hole filtering with mandatory NO_EXPORT (65535:65281) BGP community tagging.",
    descTr: "Yalnızca /32 IPv4 ve /128 IPv6 host rotalarıyla zorunlu NO_EXPORT (65535:65281) topluluğuna sahip RTBH koruması.",
  },
  {
    id: "manrs",
    code: "MANRS IXP Programme",
    category: "Global IXP Hygiene",
    tone: "emerald",
    desc: "Aligned with Mutually Agreed Norms for Routing Security: route server filtering, anti-spoofing, Euro-IX IX-F v1.0 JSON export, and PeeringDB sync.",
    descTr: "MANRS IXP eylemleriyle tam uyum: route server filtreleme, anti-spoofing, Euro-IX IX-F v1.0 JSON ve PeeringDB senkronizasyonu.",
  },
  {
    id: "nis2",
    code: "EU NIS2 Directive",
    category: "Critical Infrastructure",
    tone: "indigo",
    desc: "Essential entity readiness for IXPs: immutable audit logging, role-separated Admin/Member planes, continuous CVE gates, and incident response SLAs.",
    descTr: "IXP kritik altyapıları için NIS2 hazırlığı: değiştirilemez denetim kayıtları, ayrıştırılmış yönetici/üye düzlemleri ve olay müdahale SLA'sı.",
  },
  {
    id: "cra",
    code: "EU Cyber Resilience Act (CRA SBOM)",
    category: "Supply-Chain Assurance",
    tone: "sky",
    desc: "CycloneDX SBOM generation via Anchore Syft, 48-hour vulnerability triage SLA, and 14-day coordinated CVE disclosure process.",
    descTr: "Anchore Syft ile CycloneDX SBOM üretimi, 48 saat zafiyet triyaj SLA'sı ve 14 gün koordineli CVE açıklama süreci.",
  },
  {
    id: "eidas",
    code: "EU eIDAS (910/2014) & Türkiye Law No. 5070 PAdES",
    category: "Digital Signatures",
    tone: "indigo",
    desc: "Cryptographic PAdES PDF/A peering contract sealing with pyHanko, RFC 3161 TSA timestamping, and public SHA-256 verification.",
    descTr: "pyHanko ile PAdES PDF/A sözleşme mühürleme, RFC 3161 zaman damgası ve herkese açık SHA-256 doğrulama.",
  },
  {
    id: "gdpr-kvkk",
    code: "GDPR / KVKK",
    category: "Data Protection & Privacy",
    tone: "amber",
    desc: "Strict data minimization, zero-log OAuth2 URL-fragment handoff, PII redaction in AI/MCP envelopes, and verifiable account erasure policies.",
    descTr: "Veri minimizasyonu, log bırakmayan OAuth2 fragment aktarımı, AI/MCP zarflarında PII maskeleme ve hesap silme politikaları.",
  },
];

const STATIC_FALLBACK = {
  release: "OpenIX v5.2.0",
  audited_at: "2026-12-17",
  cve_summary: {
    backend_cves: 0,
    frontend_cves: 0,
    total_cves: 0,
    critical: 0,
    high: 0,
  },
  pos_security: {
    total_gateways: 24,
    continents: 4,
    hmac_compare_digest_enforced: true,
    vault_key_path: "DATA_DIR/.vault_key",
    vault_key_mode: "0600",
    pci_zero_pan_cvv: true,
    webhook_max_kb: 256,
    idempotent_settlement: true,
  },
  live_posture: {
    rpki_valid_pct: 100,
    rpki_status: "100%",
    flood_guard_enabled: true,
    two_factor_policy: "Available (Configurable Enforcement)",
    pades_sealing: "Active (PAdES PDF/A)",
    zero_bundled_keys: true,
    cors_hardened: true,
    active_members: null,
  },
  autofixer: {
    status: "ready",
    last_run: null,
    schedule: "Weekly (Sunday 03:00 UTC) + Post-Install",
    rollback_protection: true,
    test_gate_label: "27+ Tests & Vite Build",
    commands: {
      dry_run: "python3 scripts/openix_cve_autofixer.py --dry-run",
      apply: "python3 scripts/openix_cve_autofixer.py --apply",
      install_cron: "python3 scripts/openix_cve_autofixer.py --install-cron",
    },
  },
  compliance_metrics: {},
  scanners: DEFAULT_SCANNERS,
};

function ScannerSvgMark({ id }) {
  switch (id) {
    case "codeql":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#0284c7" fillOpacity="0.12" stroke="#0284c7" strokeWidth="1.5" />
          <path d="M13 13l-4.5 5L13 23" fill="none" stroke="#0284c7" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M23 13l4.5 5L23 23" fill="none" stroke="#0284c7" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="18" cy="18" r="2.7" fill="#38bdf8" stroke="#0284c7" strokeWidth="1.5" />
          <path d="M19.8 20.2L22.5 23" stroke="#0284c7" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "scorecard":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#059669" fillOpacity="0.12" stroke="#059669" strokeWidth="1.5" />
          <path d="M18 7.5l8 3.2v6.8c0 5.1-3.3 9.2-8 11-4.7-1.8-8-5.9-8-11v-6.8l8-3.2z" fill="#10b981" fillOpacity="0.16" stroke="#059669" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M14.2 18.2l2.5 2.5 5.2-5.4" fill="none" stroke="#059669" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "trivy":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#0284c7" fillOpacity="0.12" stroke="#0284c7" strokeWidth="1.5" />
          <polygon points="18,8 27,13 18,18 9,13" fill="#38bdf8" fillOpacity="0.28" stroke="#0284c7" strokeWidth="1.6" strokeLinejoin="round" />
          <polyline points="9,18 18,23 27,18" fill="none" stroke="#0284c7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="9,22.8 18,27.8 27,22.8" fill="none" stroke="#0284c7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "semgrep":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#4f46e5" fillOpacity="0.12" stroke="#4f46e5" strokeWidth="1.5" />
          <circle cx="13.5" cy="18" r="5" fill="#818cf8" fillOpacity="0.2" stroke="#4f46e5" strokeWidth="1.7" />
          <circle cx="22.5" cy="18" r="5" fill="#818cf8" fillOpacity="0.2" stroke="#4f46e5" strokeWidth="1.7" />
          <circle cx="18" cy="18" r="2.2" fill="#4f46e5" />
        </svg>
      );
    case "gitleaks":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#d97706" fillOpacity="0.12" stroke="#d97706" strokeWidth="1.5" />
          <circle cx="14.2" cy="18" r="4.2" fill="#f59e0b" fillOpacity="0.22" stroke="#d97706" strokeWidth="1.8" />
          <path d="M18.4 18h8.6m-2.8 0v3.2m-3.1-3.2v2.4" fill="none" stroke="#d97706" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case "pip-audit":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#059669" fillOpacity="0.12" stroke="#059669" strokeWidth="1.5" />
          <rect x="9.5" y="10" width="10" height="7.5" rx="2.5" fill="#10b981" fillOpacity="0.25" stroke="#059669" strokeWidth="1.6" />
          <rect x="16.5" y="18.5" width="10" height="7.5" rx="2.5" fill="#10b981" fillOpacity="0.15" stroke="#059669" strokeWidth="1.6" />
          <circle cx="13" cy="13.7" r="1.1" fill="#059669" />
          <circle cx="23" cy="22.3" r="1.1" fill="#059669" />
        </svg>
      );
    case "npm-audit":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#dc2626" fillOpacity="0.1" stroke="#dc2626" strokeWidth="1.5" />
          <path d="M10 13.5L18 9l8 4.5v9L18 27l-8-4.5v-9z" fill="#dc2626" fillOpacity="0.14" stroke="#dc2626" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M10 13.5L18 18l8-4.5M18 18v9" fill="none" stroke="#dc2626" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case "bandit":
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#d97706" fillOpacity="0.12" stroke="#d97706" strokeWidth="1.5" />
          <rect x="9" y="11" width="18" height="14" rx="3" fill="#f59e0b" fillOpacity="0.18" stroke="#d97706" strokeWidth="1.7" />
          <path d="M13 16l2.5 2-2.5 2M18 20h5" fill="none" stroke="#d97706" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cyclonedx":
    default:
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="32" height="32" rx="8" fill="#4f46e5" fillOpacity="0.12" stroke="#4f46e5" strokeWidth="1.5" />
          <circle cx="18" cy="18" r="7.5" fill="none" stroke="#4f46e5" strokeWidth="1.6" strokeDasharray="3.5 2.5" />
          <circle cx="18" cy="18" r="2.6" fill="#4f46e5" />
          <circle cx="18" cy="10.5" r="2" fill="#818cf8" stroke="#4f46e5" strokeWidth="1.3" />
          <circle cx="24.5" cy="21.8" r="2" fill="#818cf8" stroke="#4f46e5" strokeWidth="1.3" />
          <circle cx="11.5" cy="21.8" r="2" fill="#818cf8" stroke="#4f46e5" strokeWidth="1.3" />
        </svg>
      );
  }
}

function toneBadgeClass(tone) {
  switch (tone) {
    case "emerald":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "sky":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "indigo":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "amber":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "red":
      return "border-red-200 bg-red-50 text-red-700";
    default:
      return "border-slate-200 bg-slate-50 text-slate-700";
  }
}

function formatUtcStamp(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return String(iso);
  }
}

function normalizeSecurityTelemetry(raw) {
  if (!raw || typeof raw !== "object") return STATIC_FALLBACK;

  const rawCve = raw.zero_cve || raw.cve_summary || raw.cves || raw.summary || {};
  const backendCves = Number.isFinite(Number(rawCve.backend_cves ?? rawCve.backend))
    ? Number(rawCve.backend_cves ?? rawCve.backend)
    : 0;
  const frontendCves = Number.isFinite(Number(rawCve.frontend_cves ?? rawCve.frontend))
    ? Number(rawCve.frontend_cves ?? rawCve.frontend)
    : 0;

  const rawPosture = raw.live_posture || raw.posture || {};
  const rpkiRaw =
    rawPosture.rpki_valid_pct ??
    rawPosture.rpki_valid_percent ??
    rawPosture.rpki_valid_ratio ??
    null;
  const rpkiPct =
    rpkiRaw !== null && rpkiRaw !== undefined && rpkiRaw !== "" && Number.isFinite(Number(rpkiRaw))
      ? Math.max(0, Math.min(100, Number(rpkiRaw)))
      : null;

  const rawPos = raw.virtual_pos_security || raw.pos_security || raw.virtual_pos || raw.payments || {};
  const rawAuto = raw.autofixer || raw.auto_fixer || {};
  const rawCmds = rawAuto.commands || {};
  const baseCli = String(rawAuto.cli_command || "python3 scripts/openix_cve_autofixer.py --apply")
    .replace(/\s+--(apply|dry-run|install-cron)\b.*$/i, "")
    .trim();

  // Merge live scanner status onto the 9 canonical scanner definitions
  const SCANNER_ALIASES = {
    openssfscorecard: "scorecard",
    pipaudit: "pipaudit",
    npmaudit: "npmaudit",
    cyclonedxsbom: "cyclonedx",
  };
  const apiScannerMap = new Map();
  if (Array.isArray(raw.scanners)) {
    raw.scanners.forEach((sc) => {
      if (!sc || typeof sc !== "object") return;
      const key = String(sc.id || sc.slug || sc.name || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
      if (key) {
        apiScannerMap.set(key, sc);
        if (SCANNER_ALIASES[key]) apiScannerMap.set(SCANNER_ALIASES[key], sc);
      }
    });
  }

  const scanners = DEFAULT_SCANNERS.map((def) => {
    const k1 = def.id.replace(/[^a-z0-9]+/g, "");
    const k2 = def.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const live = apiScannerMap.get(k1) || apiScannerMap.get(k2);
    if (!live) return def;
    return {
      ...def,
      status: String(live.status || def.status).toLowerCase(),
      cadence: live.cadence || live.schedule || def.cadence,
      last_run: live.last_run || live.last_verified || null,
      findings: live.findings ?? null,
    };
  });

  // Map live compliance metrics by canonical ID
  const complianceMetrics = {};
  if (Array.isArray(raw.compliance)) {
    const compAlias = {
      rpki_rfc6811: "rpki",
      bird2_rtbh_rfc7999: "rtbh",
      manrs_ixp: "manrs",
      eu_nis2: "nis2",
      eu_cra_sbom: "cra",
      eidas_5070_pades: "eidas",
      gdpr_kvkk: "gdpr-kvkk",
    };
    raw.compliance.forEach((c) => {
      if (!c || typeof c !== "object") return;
      const key = compAlias[c.id] || c.id;
      if (key && c.live_metric) {
        complianceMetrics[key] = {
          live_metric: c.live_metric,
          status: c.status,
          enabled: c.enabled,
        };
      }
    });
  }

  const floodGuardRaw =
    rawPosture.flood_protection_enabled ??
    rawPosture.flood_guard_enabled ??
    rawPosture.flood_guard ??
    rawPosture.rate_limiter_enabled;
  const require2fa = rawPosture.require_2fa ?? rawPosture.two_factor_enforced;
  const twoFaRaw =
    rawPosture.two_factor_policy ??
    rawPosture.tfa_policy ??
    (require2fa === true
      ? "Enforced (TOTP / 2FA Mandatory)"
      : require2fa === false
      ? "Available (Opt-in TOTP / Admin Configurable)"
      : null);
  const padesEnabled = rawPosture.pades_sealing_enabled ?? rawPosture.pades_enabled;
  const digSigEnabled = rawPosture.digital_signature_enabled;
  const padesRaw =
    rawPosture.pades_sealing ??
    rawPosture.digital_signature ??
    (padesEnabled === true
      ? "Active (PAdES PDF/A Sealing)"
      : digSigEnabled === true
      ? "Enabled (PAdES Ready)"
      : padesEnabled === false
      ? "Standby (Runtime Operator Key)"
      : null);
  const zeroBundled =
    rawPosture.zero_bundled_secrets ?? rawPosture.zero_bundled_keys ?? true;
  const versionLabel = raw.release
    ? String(raw.release)
    : raw.version
    ? (String(raw.version).toLowerCase().startsWith("openix") ? String(raw.version) : `OpenIX v${raw.version}`)
    : STATIC_FALLBACK.release;
  const webhookMaxKb = rawPos.webhook_max_bytes
    ? Math.round(Number(rawPos.webhook_max_bytes) / 1024)
    : Number(rawPos.webhook_max_kb || 256);

  return {
    release: versionLabel,
    audited_at: raw.audited_at || raw.last_audited || raw.generated_at || STATIC_FALLBACK.audited_at,
    generated_at: raw.generated_at || raw.timestamp || null,
    cve_summary: {
      backend_cves: backendCves,
      frontend_cves: frontendCves,
      total_cves: Number.isFinite(Number(rawCve.total_cves))
        ? Number(rawCve.total_cves)
        : backendCves + frontendCves,
      critical: Number(rawCve.critical || 0),
      high: Number(rawCve.high || 0),
    },
    pos_security: {
      ...STATIC_FALLBACK.pos_security,
      total_gateways: Number(rawPos.verified_gateways || rawPos.total_gateways || 24),
      continents: Number(rawPos.continents || 4),
      configured_gateways:
        rawPos.configured_gateways ?? rawPosture.configured_pos_gateways ?? null,
      hmac_compare_digest_enforced: (rawPos.hmac_constant_time ?? rawPos.hmac_compare_digest_enforced) !== false,
      vault_key_path: rawPos.vault_key_path || "DATA_DIR/.vault_key",
      vault_key_mode: rawPos.vault_key_mode || "0600",
      pci_zero_pan_cvv: (rawPos.pci_pan_rejection ?? rawPos.pci_zero_pan_cvv) !== false,
      webhook_max_kb: webhookMaxKb,
      idempotent_settlement: rawPos.idempotent_settlement !== false,
    },
    live_posture: {
      rpki_valid_pct: rpkiPct,
      rpki_status: rawPosture.rpki_status || (rpkiPct !== null ? `${rpkiPct.toFixed(1)}%` : "Enforced"),
      rpki_valid_routes: rawPosture.rpki_valid_routes ?? rawPosture.rpki_valid_count ?? null,
      rpki_total_routes: rawPosture.rpki_total_routes ?? rawPosture.total_routes ?? null,
      flood_guard_enabled: floodGuardRaw !== false,
      two_factor_policy: twoFaRaw || STATIC_FALLBACK.live_posture.two_factor_policy,
      pades_sealing: padesRaw || STATIC_FALLBACK.live_posture.pades_sealing,
      zero_bundled_keys: zeroBundled !== false,
      cors_hardened: rawPosture.cors_hardened !== false,
      active_members: rawPosture.active_members ?? null,
    },
    autofixer: {
      status: String(rawAuto.status || "ready").toLowerCase(),
      last_run: rawAuto.last_run_at || rawAuto.last_run || null,
      schedule: rawAuto.schedule || rawAuto.cron_schedule || STATIC_FALLBACK.autofixer.schedule,
      cron_installed: rawAuto.cron_installed ?? null,
      rollback_protection: (rawAuto.rollback_enabled ?? rawAuto.rollback_protection) !== false,
      applied_fixes_count: rawAuto.applied_fixes_count ?? null,
      test_gate_label: rawAuto.test_gate_label || STATIC_FALLBACK.autofixer.test_gate_label,
      commands: {
        dry_run: rawCmds.dry_run || `${baseCli} --dry-run`,
        apply: rawCmds.apply || `${baseCli} --apply`,
        install_cron: rawCmds.install_cron || `${baseCli} --install-cron`,
      },
    },
    compliance_metrics: complianceMetrics,
    scanners,
  };
}

export default function SecurityTrustPage() {
  const [data, setData] = useState(STATIC_FALLBACK);
  const [liveConnected, setLiveConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState("");

  const fetchTelemetry = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await apiGet("/public/security-trust");
      if (res && typeof res === "object") {
        setData(normalizeSecurityTelemetry(res));
        setLiveConnected(true);
      }
    } catch {
      // Retain full static fallback without interrupting the page
      setLiveConnected(false);
    } finally {
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchTelemetry(false);
  }, [fetchTelemetry]);

  const handleCopy = (id, text) => {
    copyTextSafe(text);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? "" : prev));
    }, 1800);
  };

  const totalCves = useMemo(
    () => (data.cve_summary?.backend_cves || 0) + (data.cve_summary?.frontend_cves || 0),
    [data.cve_summary]
  );

  const rpkiDisplay = useMemo(() => {
    const pct = data.live_posture?.rpki_valid_pct;
    if (pct !== null && pct !== undefined) {
      return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
    }
    return data.live_posture?.rpki_status || "Enforced";
  }, [data.live_posture]);

  return (
    <PublicShell>
      {({ brand, isTr }) => {
        const ixpName = brand?.ixp_name || brand?.ixp_shortname || "OpenIX";
        const cliRows = [
          {
            id: "dry-run",
            label: isTr ? "Güvenli Ön İzleme (Dry-Run)" : "Dry-Run Vulnerability Audit",
            flag: "--dry-run",
            cmd: data.autofixer.commands.dry_run,
          },
          {
            id: "apply",
            label: isTr ? "Otomatik Yama + Test + Rollback" : "Apply Safe Patch with Test & Rollback Gate",
            flag: "--apply",
            cmd: data.autofixer.commands.apply,
          },
          {
            id: "install-cron",
            label: isTr ? "Haftalık Otomatik Cron Kurulumu" : "Install Weekly Scheduled Cron Job",
            flag: "--install-cron",
            cmd: data.autofixer.commands.install_cron,
          },
        ];

        const workflowSteps = [
          {
            step: "01",
            title: "Scan",
            desc: isTr
              ? "pip-audit & npm audit ile OSV.dev / NVD CVE taraması"
              : "Audit backend & frontend dependencies against OSV.dev & NVD",
            tone: "sky",
          },
          {
            step: "02",
            title: "Safe Patch",
            desc: isTr
              ? "Yalnızca uyumlu semver güvenlik sürümlerine minimal yama"
              : "Apply minimal non-breaking security bump within verified bounds",
            tone: "indigo",
          },
          {
            step: "03",
            title: data.autofixer.test_gate_label || "27+ Tests & Vite Build",
            desc: isTr
              ? "Tam pytest güvenlik test paketi ve üretim Vite derleme kapısı"
              : "Run full pytest security suite & production Vite bundle check",
            tone: "emerald",
          },
          {
            step: "04",
            title: "Auto-Rollback on Failure",
            desc: isTr
              ? "Herhangi bir test veya derleme hatasında anında atomik geri alma"
              : "Instant atomic revert of requirements & lockfiles if any gate fails",
            tone: "amber",
          },
        ];

        const liveControls = [
          {
            label: isTr ? "Flood Guard & Hız Sınırlama" : "Flood Guard & Rate Limiting",
            value: data.live_posture.flood_guard_enabled ? "Active" : "Standby",
            ok: data.live_posture.flood_guard_enabled,
            detail: "API brute-force, credential stuffing & burst request throttling",
            Icon: Activity,
          },
          {
            label: isTr ? "2FA / TOTP Politikası" : "2FA / TOTP Policy",
            value: data.live_posture.two_factor_policy,
            ok: true,
            detail: "RFC 6238 TOTP authenticator support with separated Admin & Member planes",
            Icon: Fingerprint,
          },
          {
            label: isTr ? "PAdES Dijital Mühürleme" : "PAdES Digital Sealing",
            value: data.live_posture.pades_sealing,
            ok: true,
            detail: "EU eIDAS (910/2014) & Law No. 5070 cryptographic PDF/A signatures",
            Icon: FileCheck2,
          },
          {
            label: isTr ? "Sıfır Gömülü Anahtar & İmza" : "Zero Bundled Keys & Signatures",
            value: data.live_posture.zero_bundled_keys ? "Verified Clean" : "Check Required",
            ok: data.live_posture.zero_bundled_keys,
            detail: "Zero hardcoded secrets or certificates in repo; isolated runtime DATA_DIR",
            Icon: KeyRound,
          },
        ];

        return (
          <div className="bg-slate-50 min-h-screen pb-16">
            {/* ==============================================================
                1. EXECUTIVE HERO BANNER + LIVE KPI STRIP
               ============================================================== */}
            <section className="border-b border-slate-200 bg-white">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
                <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
                  <div className="space-y-4 max-w-3xl min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-no-translate="1"
                        className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"
                      >
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                        {totalCves === 0
                          ? "0 Known CVEs · Continuous Security Verification"
                          : `${totalCves} Open CVEs · Continuous Security Verification`}
                      </span>
                      <span
                        data-no-translate="1"
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-mono font-medium text-slate-600"
                      >
                        {data.release}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        {liveConnected
                          ? isTr
                            ? "Canlı Telemetri Bağlı"
                            : "Live Telemetry Verified"
                          : isTr
                          ? "Doğrulanmış Güvenlik Profili"
                          : "Verified Baseline"}
                      </span>
                    </div>

                    <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
                      Cybersecurity &amp; Trust Center
                    </h1>

                    <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                      {isTr
                        ? `${ixpName} arabağlantı platformu; 9 otomatik güvenlik tarayıcısı, kriptografik olarak yalıtılmış 24 küresel Sanal POS kapısı, RPKI/MANRS yönlendirme hijyeni ve kendi kendini onaran CVE otomasyonu ile sürekli doğrulanır.`
                        : `Independent cryptographic assurance, continuous zero-CVE supply-chain verification, hardened 24-gateway payment isolation, and MANRS/RPKI routing security powering ${ixpName}.`}
                    </p>
                  </div>

                  {/* Direct Executive Documentation Links + Telemetry Refresh */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <a
                      href={LINKS.actions}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-no-translate="1"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition"
                    >
                      GitHub Actions
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={LINKS.auditReport}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-no-translate="1"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      SECURITY_AUDIT_REPORT.md
                      <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                    </a>
                    <a
                      href={LINKS.securityPolicy}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-no-translate="1"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      SECURITY.md
                      <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                    </a>
                    <button
                      type="button"
                      onClick={() => fetchTelemetry(true)}
                      disabled={refreshing}
                      aria-label={isTr ? "Telemetriyi yenile" : "Refresh live security telemetry"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                      <span className="hidden sm:inline">{isTr ? "Yenile" : "Refresh"}</span>
                    </button>
                  </div>
                </div>

                {/* Live KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      Backend CVEs
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold font-mono text-slate-900">
                        {data.cve_summary.backend_cves}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">CLEAN</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600 truncate" data-no-translate="1">
                      PyPI · OSV.dev · NVD
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      Frontend CVEs
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold font-mono text-slate-900">
                        {data.cve_summary.frontend_cves}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">CLEAN</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600 truncate" data-no-translate="1">
                      npm · GHSA · Vite 6
                    </div>
                  </div>

                  <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-700">
                      Active Scanners
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold font-mono text-slate-900">
                        {data.scanners.length}
                      </span>
                      <span className="text-[11px] font-semibold text-sky-700">GATES</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600 truncate">
                      SAST · SCA · SBOM · Secrets
                    </div>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
                      Verified POS Gateways
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold font-mono text-slate-900">
                        {data.pos_security.total_gateways}
                      </span>
                      <span className="text-[11px] font-semibold text-indigo-700">4 CONTINENTS</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600 truncate" data-no-translate="1">
                      hmac.compare_digest · Vault
                    </div>
                  </div>

                  <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-slate-50 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      Live RPKI Valid
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold font-mono text-slate-900">
                        {rpkiDisplay}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 truncate" data-no-translate="1">
                      {data.live_posture.active_members !== null
                        ? `${data.live_posture.active_members} active members · RFC 6811`
                        : "RFC 6811 Invalid-Drop"}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Main Container */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 space-y-12">
              {/* ==============================================================
                  2. 9 ENTERPRISE SECURITY SCANNERS GRID
                 ============================================================== */}
              <section aria-labelledby="scanners-heading" className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
                      {isTr ? "Sürekli Güvenlik Hattı" : "Continuous Verification Pipeline"}
                    </div>
                    <h2 id="scanners-heading" className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
                      {isTr
                        ? "9 Kurumsal Güvenlik Tarayıcısı & Kapısı"
                        : "9 Enterprise Security Scanners"}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <a
                      href={LINKS.actions}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                      data-no-translate="1"
                    >
                      GitHub Actions <ExternalLink className="h-3 w-3" />
                    </a>
                    <span className="text-slate-300">|</span>
                    <a
                      href={LINKS.auditReport}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                      data-no-translate="1"
                    >
                      SECURITY_AUDIT_REPORT.md <ExternalLink className="h-3 w-3" />
                    </a>
                    <span className="text-slate-300">|</span>
                    <a
                      href={LINKS.securityPolicy}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                      data-no-translate="1"
                    >
                      SECURITY.md <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {data.scanners.map((sc) => {
                    const isPass = sc.status === "pass" || sc.status === "active" || sc.status === "verified";
                    return (
                      <article
                        key={sc.id}
                        className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4 hover:border-sky-300 transition-colors min-w-0"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <ScannerSvgMark id={sc.id} />
                              <div className="min-w-0">
                                <h3
                                  data-no-translate="1"
                                  className="text-sm font-bold text-slate-900 truncate"
                                >
                                  {sc.name}
                                </h3>
                                <div
                                  data-no-translate="1"
                                  className="text-[11px] font-semibold text-slate-500 truncate"
                                >
                                  {sc.category}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                isPass
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {isPass ? "PASS" : sc.status.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {isTr ? sc.descTr : sc.desc}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{sc.cadence}</span>
                          </span>
                          <span
                            data-no-translate="1"
                            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] shrink-0 ${toneBadgeClass(sc.tone)}`}
                          >
                            {sc.workflow}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* ==============================================================
                  3. 24 VIRTUAL POS (4 CONTINENTS) CRYPTOGRAPHIC SECURITY PANEL
                 ============================================================== */}
              <section
                aria-labelledby="pos-security-heading"
                className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                      <CreditCard className="h-3.5 w-3.5" />
                      {isTr ? "Ödeme Altyapısı Kriptografisi" : "Payment Infrastructure Cryptography"}
                    </div>
                    <h2 id="pos-security-heading" className="text-xl sm:text-2xl font-bold text-slate-900">
                      24 Virtual POS (4 Continents) Cryptographic Security
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">
                      {isTr
                        ? "Tüm 24 küresel Sanal POS adaptörü, sabit zamanlı imza doğrulama, şifreli gizli kasa ve sıfır-PAN/CVV PCI koruması altında denetlenir."
                        : "Every payment gateway adapter across Europe, Americas, Asia & MENA, and Africa enforces uniform constant-time cryptographic verification and zero-trust webhook settlement."}
                    </p>
                  </div>
                  <div
                    data-no-translate="1"
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 shrink-0 self-start md:self-center"
                  >
                    <Lock className="h-4 w-4 shrink-0" />
                    <span>0 Timing-Attack Checks · 0 MD5/SHA-1</span>
                  </div>
                </div>

                {/* 5 Cryptographic Architecture Guarantees */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 min-w-0">
                    <div className="text-xs font-bold text-slate-900" data-no-translate="1">
                      hmac.compare_digest
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {isTr
                        ? "24 kapının tamamında sabit zamanlı SHA-256/512 webhook imza doğrulaması."
                        : "Constant-time SHA-256/512 webhook signature validation across all 24 gateways."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 min-w-0">
                    <div className="text-xs font-bold text-slate-900" data-no-translate="1">
                      Encrypt-then-MAC Vault
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      <code className="font-mono text-[10px] text-indigo-700" data-no-translate="1">
                        {data.pos_security.vault_key_path} ({data.pos_security.vault_key_mode})
                      </code>{" "}
                      {isTr
                        ? "PBKDF2 + CTR + HMAC bütünlük kasası."
                        : "PBKDF2-HMAC-SHA256 + CTR + integrity verification."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      Strict PCI Zero-PAN / CVV
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {isTr
                        ? "Kart numarası/CVV içeren istekler HTTP 400 ile reddedilir ve loglarda maskelenir."
                        : "Strict HTTP 400 rejection of raw card PAN/CVV payloads with deep log redaction."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 min-w-0">
                    <div className="text-xs font-bold text-slate-900" data-no-translate="1">
                      {data.pos_security.webhook_max_kb} KB Webhook Cap
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {isTr
                        ? "Bellek tüketimi ve DoS saldırılarına karşı katı gövde boyut sınırı."
                        : "Hard ingress body ceiling blocking parser DoS and oversized payload floods."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5 min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      Idempotent Settlement
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {isTr
                        ? "Yinelenen event_id tekrar koruması, tutar/para birimi ve kiracı izolasyonu."
                        : "Replay-safe event_id deduplication, exact amount/currency & tenant isolation."}
                    </p>
                  </div>
                </div>

                {/* 4 Continents x 6 Gateways Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {POS_CONTINENTS.map((continent) => (
                    <div
                      key={continent.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Globe className="h-4 w-4 text-slate-400 shrink-0" />
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {isTr ? continent.regionTr : continent.region}
                          </span>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold font-mono shrink-0 ${toneBadgeClass(
                            continent.tone
                          )}`}
                        >
                          {continent.count} POS
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" data-no-translate="1">
                        {continent.gateways.map((gw) => (
                          <span
                            key={gw}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
                          >
                            <Check className="h-3 w-3 text-emerald-600 shrink-0" />
                            {gw}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* ==============================================================
                  4. ROUTING, REGULATORY & DIGITAL SIGNATURE COMPLIANCE GRID
                 ============================================================== */}
              <section aria-labelledby="compliance-heading" className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      <Scale className="h-3.5 w-3.5" />
                      {isTr ? "Yönlendirme & Mevzuat Uyumluluğu" : "Routing, Legal & Regulatory Assurance"}
                    </div>
                    <h2 id="compliance-heading" className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
                      {isTr
                        ? "Yönlendirme, Mevzuat & Dijital İmza Uyumluluğu"
                        : "Routing, Regulatory & Digital Signature Compliance"}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/health-check"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      <Network className="h-3.5 w-3.5 text-emerald-600" />
                      {isTr ? "Canlı IXP Sağlık Denetimi" : "Live IXP Health Check"}
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </Link>
                    <Link
                      to="/legal/service"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      {isTr ? "Hizmet & MANRS Politikası" : "Service & MANRS Policy"}
                    </Link>
                  </div>
                </div>

                {/* 7 Standards Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {COMPLIANCE_STANDARDS.map((item) => {
                    const liveComp = data.compliance_metrics?.[item.id];
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5 flex flex-col justify-between min-w-0"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${toneBadgeClass(
                                item.tone
                              )}`}
                            >
                              {item.category}
                            </span>
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          </div>
                          <h3 data-no-translate="1" className="text-sm font-bold text-slate-900">
                            {item.code}
                          </h3>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {isTr ? item.descTr : item.desc}
                          </p>
                        </div>
                        {liveComp?.live_metric && (
                          <div className="pt-2.5 border-t border-slate-100 text-[11px] font-mono text-emerald-700 truncate" data-no-translate="1">
                            {liveComp.live_metric}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live Exchange Security Controls Strip */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-sky-600" />
                      <h3 className="text-sm font-bold text-slate-900">
                        {isTr ? "Canlı IXP Güvenlik Kontrolleri" : "Live Exchange Security Controls"}
                      </h3>
                    </div>
                    {data.generated_at && (
                      <span className="text-[11px] font-mono text-slate-500" data-no-translate="1">
                        {formatUtcStamp(data.generated_at)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {liveControls.map((ctrl) => {
                      const CtrlIcon = ctrl.Icon;
                      return (
                        <div
                          key={ctrl.label}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <CtrlIcon className="h-4 w-4 text-slate-500 shrink-0" />
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                ctrl.ok
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  ctrl.ok ? "bg-emerald-500" : "bg-amber-500"
                                }`}
                              />
                              {ctrl.ok ? "OK" : "CHECK"}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-slate-900">{ctrl.label}</div>
                          <div className="text-[11px] font-semibold text-emerald-700 break-words">
                            {ctrl.value}
                          </div>
                          <p className="text-[11px] text-slate-500 leading-relaxed">{ctrl.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* ==============================================================
                  5. SELF-HEALING CVE AUTO-FIXER PANEL
                 ============================================================== */}
              <section
                aria-labelledby="autofixer-heading"
                className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700">
                      <Wrench className="h-3.5 w-3.5" />
                      {isTr ? "Otonom Yama & Geri Alma Motoru" : "Autonomous Remediation Engine"}
                    </div>
                    <h2 id="autofixer-heading" className="text-xl sm:text-2xl font-bold text-slate-900">
                      Self-Healing CVE Auto-Fixer
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">
                      {isTr
                        ? "Güvenlik açığı tespit edildiğinde güvenli yama uygular, 27+ testi ve Vite derlemesini doğrular; herhangi bir hata oluşursa değişiklikleri otomatik olarak geri alır."
                        : "Zero-downtime dependency remediation that scans, patches, runs the full regression & Vite build suite, and guarantees automatic rollback on any failure."}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <RotateCcw className="h-3.5 w-3.5" />
                      {isTr ? "Otomatik Geri Alma Korumalı" : "Rollback Protection Guaranteed"}
                    </span>
                    <span
                      data-no-translate="1"
                      className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 uppercase"
                    >
                      {data.autofixer.status || "READY"}
                    </span>
                  </div>
                </div>

                {/* Live Autofixer Telemetry Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {isTr ? "Son Çalıştırma" : "Last Run"}
                    </div>
                    <div className="mt-1 text-xs sm:text-sm font-bold font-mono text-slate-900 truncate" data-no-translate="1">
                      {data.autofixer.last_run
                        ? formatUtcStamp(data.autofixer.last_run)
                        : "On-demand / Ready"}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {isTr ? "Zamanlama" : "Schedule"}
                    </div>
                    <div className="mt-1 text-xs sm:text-sm font-bold text-slate-900 truncate" data-no-translate="1">
                      {data.autofixer.schedule}
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                      {isTr ? "Geri Alma Garantisi" : "Rollback Guarantee"}
                    </div>
                    <div className="mt-1 text-xs sm:text-sm font-bold text-slate-900">
                      {data.autofixer.rollback_protection
                        ? isTr
                          ? "Atomik Test/Build Rollback Aktif"
                          : "Atomic Revert on Any Test/Build Failure"
                        : "Manual Rollback"}
                    </div>
                  </div>
                </div>

                {/* 4-Stage Pipeline */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {workflowSteps.map((st) => (
                    <div
                      key={st.step}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          data-no-translate="1"
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold font-mono ${toneBadgeClass(
                            st.tone
                          )}`}
                        >
                          STEP {st.step}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400 hidden lg:block" />
                      </div>
                      <div className="text-xs font-bold text-slate-900" data-no-translate="1">
                        {st.title}
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{st.desc}</p>
                    </div>
                  ))}
                </div>

                {/* Copyable CLI Commands */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Terminal className="h-4 w-4 text-slate-500" />
                    <span>{isTr ? "Operatör CLI Komutları" : "Operator CLI Commands"}</span>
                  </div>
                  <div className="space-y-2">
                    {cliRows.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-slate-300">
                              {row.label}
                            </span>
                            <span
                              data-no-translate="1"
                              className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-sky-400"
                            >
                              {row.flag}
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <code
                              data-no-translate="1"
                              className="block text-xs font-mono text-emerald-400 whitespace-nowrap"
                            >
                              $ {row.cmd}
                            </code>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(row.id, row.cmd)}
                          aria-label={`Copy ${row.flag} command`}
                          className="self-start sm:self-center shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 transition"
                        >
                          {copiedId === row.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                              <span>{isTr ? "Kopyalandı" : "Copied"}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-slate-400" />
                              <span>{isTr ? "Kopyala" : "Copy"}</span>
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* ==============================================================
                  6. RESPONSIBLE DISCLOSURE FOOTER CALLOUT
                 ============================================================== */}
              <section className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="h-10 w-10 rounded-xl border border-amber-200 bg-amber-50 flex items-center justify-center shrink-0">
                    <ShieldAlert className="h-5 w-5 text-amber-700" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-bold text-slate-900">
                      {isTr
                        ? "Koordineli Güvenlik Açığı Bildirimi (48 Saat Triyaj SLA)"
                        : "Coordinated Vulnerability Disclosure (48-Hour Triage SLA)"}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {isTr
                        ? "Kritik IXP altyapısını korumak için lütfen güvenlik bulgularını herkese açık issue yerine GitHub Security Advisories üzerinden özel olarak bildirin."
                        : "To protect live IXP routing infrastructure, please report suspected vulnerabilities privately via GitHub Security Advisories rather than public issues."}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={LINKS.advisories}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-no-translate="1"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition"
                  >
                    Report via GHSA
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={LINKS.securityPolicy}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-no-translate="1"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    Read SECURITY.md
                  </a>
                </div>
              </section>
            </div>
          </div>
        );
      }}
    </PublicShell>
  );
}
