import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileKey2,
  FileSignature,
  FileText,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  PenTool,
  Printer,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Type,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";
import PasswordInput from "../components/PasswordInput";
import SignaturePadCanvas from "../components/SignaturePadCanvas";

const MISSING_FIELD_LABELS = {
  company_name: "Company Legal Name",
  legal_address: "Registered Legal Address",
  legal_signatory_name: "Authorized Signatory Name",
  legal_signatory_title: "Signatory Title",
  legal_tax_id: "Tax / Registration ID",
  company_logo_url: "Company Logo",
};

const STATUS_STYLES = {
  approved: {
    label: "Approved",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  pending: {
    label: "Pending Review",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: Clock,
  },
  rejected: {
    label: "Rejected",
    cls: "bg-red-50 text-red-700 border-red-200",
    Icon: XCircle,
  },
};

const DEFAULT_FRAMEWORKS = [
  {
    id: "EU-eIDAS",
    name: "EU eIDAS (Regulation 910/2014)",
    law: "Regulation (EU) No 910/2014 (eIDAS)",
    countries: [
      "DE", "NL", "FR", "IT", "ES", "PL", "SE", "AT", "BE", "DK", "FI", "IE",
      "PT", "CZ", "RO", "BG", "GR", "HU", "SK", "HR", "LT", "LV", "EE", "LU",
      "SI", "CY", "MT", "NO", "IS", "LI", "CH", "GB",
    ],
    description:
      "European Union electronic identification & trust services framework with ISO 32000-2 PAdES cryptographic sealing.",
  },
  {
    id: "TR-5070",
    name: "Türkiye e-İmza (Law No. 5070 / TBK)",
    law: "5070 Sayılı Elektronik İmza Kanunu & TBK",
    countries: ["TR"],
    description:
      "Turkish Electronic Signature Law No. 5070, BTK Electronic Certificate Service Providers (ESHS), and Turkish Code of Obligations.",
  },
  {
    id: "INTL-UNCITRAL",
    name: "International (UNCITRAL)",
    law: "UNCITRAL Model Law on Electronic Signatures / ESIGN",
    countries: ["US", "GB", "CH", "CA", "SG", "JP", "AU", "AE", "BR", "IN", "KR", "ZA"],
    description:
      "Cross-border international electronic execution with SHA-256 tamper-evident PAdES audit sealing.",
  },
];

const DEFAULT_RECOGNIZED_TSPS = [
  "e-Tuğra",
  "E-Güven",
  "TürkTrust",
  "Kamu SM",
  "D-Trust",
  "InfoCert",
  "SwissSign",
  "GlobalSign",
  "DigiCert",
  "QuoVadis",
  "BankID",
  "Smart-ID",
];

const COUNTRY_NAMES = {
  AT: "Austria",
  AU: "Australia",
  AE: "United Arab Emirates",
  BE: "Belgium",
  BG: "Bulgaria",
  BR: "Brazil",
  CA: "Canada",
  CH: "Switzerland",
  CY: "Cyprus",
  CZ: "Czechia",
  DE: "Germany",
  DK: "Denmark",
  EE: "Estonia",
  ES: "Spain",
  FI: "Finland",
  FR: "France",
  GB: "United Kingdom",
  GR: "Greece",
  HR: "Croatia",
  HU: "Hungary",
  IE: "Ireland",
  IN: "India",
  IS: "Iceland",
  IT: "Italy",
  JP: "Japan",
  KR: "South Korea",
  LI: "Liechtenstein",
  LT: "Lithuania",
  LU: "Luxembourg",
  LV: "Latvia",
  MT: "Malta",
  NL: "Netherlands",
  NO: "Norway",
  PL: "Poland",
  PT: "Portugal",
  RO: "Romania",
  SE: "Sweden",
  SG: "Singapore",
  SI: "Slovenia",
  SK: "Slovakia",
  TR: "Türkiye",
  US: "United States",
  ZA: "South Africa",
};

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function safeParseJson(val) {
  if (!val) return {};
  if (typeof val === "object") return val;
  try {
    const parsed = JSON.parse(val);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function formatFrameworkBadge(code) {
  const norm = String(code || "").toUpperCase();
  if (norm.includes("EIDAS") || norm === "EU") {
    return { label: "EU eIDAS", cls: "border-indigo-200 bg-indigo-50 text-indigo-700" };
  }
  if (norm.includes("5070") || norm === "TR") {
    return { label: "TR 5070", cls: "border-sky-200 bg-sky-50 text-sky-700" };
  }
  if (norm.includes("UNCITRAL") || norm.includes("INTL")) {
    return { label: "UNCITRAL", cls: "border-slate-200 bg-slate-100 text-slate-700" };
  }
  if (norm) {
    return { label: code, cls: "border-slate-200 bg-slate-100 text-slate-700" };
  }
  return null;
}

function extractSubmissionSigMeta(sub) {
  const extra = {
    ...safeParseJson(sub?.digital_sig_meta_json),
    ...safeParseJson(sub?.signature_meta_json),
    ...safeParseJson(sub?.digital_signature_json),
    ...safeParseJson(sub?.verification_json),
    ...(sub?.signature_meta && typeof sub.signature_meta === "object" ? sub.signature_meta : {}),
    ...(sub?.verification && typeof sub.verification === "object" ? sub.verification : {}),
  };
  const firstSig = Array.isArray(extra.signatures) && extra.signatures.length > 0 ? extra.signatures[0] : {};
  const signatureUid = sub?.signature_uid || extra.signature_uid || "";
  const legalFramework = sub?.legal_framework || extra.legal_framework || "";
  const sha256 = sub?.document_sha256 || sub?.sha256 || extra.document_sha256 || extra.sha256 || "";
  const padesSigned = Boolean(
    sub?.pades_signed ||
      sub?.pades_intact ||
      extra.pades_signed ||
      extra.all_intact ||
      (extra.has_digital_signatures && extra.all_intact !== false)
  );
  const tampered = Boolean(
    (extra.has_digital_signatures && extra.all_intact === false) || sub?.pades_intact === false
  );
  const signerCn =
    sub?.signer_cn ||
    sub?.cert_subject_cn ||
    sub?.signer_name ||
    extra.signer_cn ||
    extra.signer_name ||
    firstSig.signer_cn ||
    "";
  const issuerCn =
    sub?.issuer_cn || sub?.cert_issuer_cn || extra.issuer_cn || firstSig.issuer_cn || "";
  const recognizedTsp =
    sub?.recognized_tsp || extra.recognized_tsp || firstSig.recognized_tsp || "";
  const method = sub?.signature_method || sub?.signing_method || extra.signature_method || "";

  return {
    signatureUid,
    legalFramework,
    sha256,
    padesSigned,
    tampered,
    signerCn,
    issuerCn,
    recognizedTsp,
    method,
    hasAnyDigital: Boolean(signatureUid || legalFramework || padesSigned || sha256 || signerCn),
  };
}

export default function ContractsPage() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    contract_required: false,
    contract_title: "INTERCONNECTION AGREEMENT",
    contract_subtitle: "Operating and Participation Rules",
    asns: [],
    active_asn: null,
    missing_member_fields: [],
    submissions: [],
    has_operator_signature: false,
    has_member_signature: false,
    member_signature_updated_at: "",
    digital_signature_enabled: true,
    digital_signature_require_otp: false,
    digital_signature_default_framework: "EU-eIDAS",
    digital_signature_seal_pdfs: true,
  });

  const [frameworks, setFrameworks] = useState(DEFAULT_FRAMEWORKS);
  const [recognizedTsps, setRecognizedTsps] = useState(DEFAULT_RECOGNIZED_TSPS);

  const [selectedAsn, setSelectedAsn] = useState("");
  const [activeTab, setActiveTab] = useState("esign"); // esign | p12 | upload

  // Step 1 & Member PNG state
  const [previewBusy, setPreviewBusy] = useState(false);
  const [memberSigBusy, setMemberSigBusy] = useState(false);
  const [memberSigPreviewUrl, setMemberSigPreviewUrl] = useState("");
  const memberSigInputRef = useRef(null);

  // Tab 1: Digital E-Sign state
  const [legalFramework, setLegalFramework] = useState("EU-eIDAS");
  const [countryCode, setCountryCode] = useState("DE");
  const [signerName, setSignerName] = useState("");
  const [signerTitle, setSignerTitle] = useState("");
  const [signatureMode, setSignatureMode] = useState("draw"); // draw | typed | uploaded_png
  const [drawnSignatureUrl, setDrawnSignatureUrl] = useState("");
  const [typedSignature, setTypedSignature] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpNotice, setOtpNotice] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [digitalSigning, setDigitalSigning] = useState(false);

  // Tab 2: X.509 .p12 / .pfx signing state
  const [p12File, setP12File] = useState(null);
  const [p12Passphrase, setP12Passphrase] = useState("");
  const [p12Signing, setP12Signing] = useState(false);
  const p12InputRef = useRef(null);

  // Tab 3: Upload & Verify PDF state
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [verifyingPdf, setVerifyingPdf] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);
  const fileInputRef = useRef(null);

  // Instant Success Receipt
  const [lastReceipt, setLastReceipt] = useState(null);
  const [copiedKey, setCopiedKey] = useState("");

  // History table state
  const [downloadingId, setDownloadingId] = useState(null);
  const [subSearch, setSubSearch] = useState("");
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);

  // OTP countdown timer
  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  const copyText = useCallback(
    async (text, key) => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 1800);
      } catch {
        toast({ icon: "info", title: "Copy Value", text });
      }
    },
    [toast]
  );

  const loadMemberSigPreview = useCallback(async (exists) => {
    if (!exists) {
      setMemberSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/v1/contracts/my-signature?t=${Date.now()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setMemberSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch {
      // ignore preview error
    }
  }, []);

  useEffect(() => {
    return () => {
      setMemberSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
    };
  }, []);

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [statusSettled, fwSettled] = await Promise.allSettled([
          apiGet("/contracts/status"),
          apiGet("/contracts/digital-signature/frameworks"),
        ]);

        if (fwSettled.status === "fulfilled" && fwSettled.value) {
          const fwRes = fwSettled.value;
          const rawFws = Array.isArray(fwRes.frameworks)
            ? fwRes.frameworks
            : fwRes.frameworks && typeof fwRes.frameworks === "object"
              ? Object.entries(fwRes.frameworks).map(([id, v]) => ({ id, ...(v || {}) }))
              : [];
          if (rawFws.length > 0) {
            setFrameworks(rawFws);
          }
          if (Array.isArray(fwRes.recognized_tsps) && fwRes.recognized_tsps.length > 0) {
            const normalizedTsps = fwRes.recognized_tsps
              .map((item) => (typeof item === "string" ? item : item?.name || item?.label || ""))
              .filter(Boolean);
            if (normalizedTsps.length > 0) setRecognizedTsps(normalizedTsps);
          }
        }

        if (statusSettled.status === "rejected") {
          throw statusSettled.reason;
        }
        const res = statusSettled.value || {};
        const asns = Array.isArray(res?.asns) ? res.asns : [];
        const hasMemSig = Boolean(res?.has_member_signature);
        const defaultFw =
          res?.digital_signature_default_framework ||
          (fwSettled.status === "fulfilled" && fwSettled.value?.default_framework) ||
          "EU-eIDAS";

        setData({
          contract_required: Boolean(res?.contract_required),
          contract_title: res?.contract_title || "INTERCONNECTION AGREEMENT",
          contract_subtitle: res?.contract_subtitle || "Operating and Participation Rules",
          asns,
          active_asn: res?.active_asn ?? null,
          missing_member_fields: Array.isArray(res?.missing_member_fields) ? res.missing_member_fields : [],
          submissions: Array.isArray(res?.submissions) ? res.submissions : [],
          has_operator_signature: Boolean(res?.has_operator_signature),
          has_member_signature: hasMemSig,
          member_signature_updated_at: res?.member_signature_updated_at || "",
          digital_signature_enabled:
            res?.digital_signature_enabled !== undefined ? Boolean(res.digital_signature_enabled) : true,
          digital_signature_require_otp: Boolean(
            res?.digital_signature_require_otp ||
              (fwSettled.status === "fulfilled" && fwSettled.value?.require_otp)
          ),
          digital_signature_default_framework: defaultFw,
          digital_signature_seal_pdfs:
            res?.digital_signature_seal_pdfs !== undefined ? Boolean(res.digital_signature_seal_pdfs) : true,
        });

        loadMemberSigPreview(hasMemSig);

        if (!silent) {
          setLegalFramework((prev) => prev || defaultFw);
          if (defaultFw === "TR-5070") {
            setCountryCode((prev) => (prev === "DE" ? "TR" : prev));
          }
        }

        const suggestedName = res?.legal_signatory_name || res?.member_signatory_name || res?.full_name || "";
        const suggestedTitle = res?.legal_signatory_title || res?.member_signatory_title || "";
        if (suggestedName) {
          setSignerName((prev) => prev || suggestedName);
          setTypedSignature((prev) => prev || suggestedName);
        }
        if (suggestedTitle) {
          setSignerTitle((prev) => prev || suggestedTitle);
        }

        setSelectedAsn((prev) => {
          if (prev && (asns.length === 0 || asns.map(String).includes(String(prev)))) {
            return prev;
          }
          if (res?.active_asn && (asns.length === 0 || asns.includes(Number(res.active_asn)))) {
            return String(res.active_asn);
          }
          if (asns.length > 0) return String(asns[0]);
          return res?.active_asn ? String(res.active_asn) : "";
        });
      } catch (err) {
        toast({ icon: "error", title: "Failed to Load Contracts", text: err.message });
      } finally {
        setLoading(false);
      }
    },
    [toast, loadMemberSigPreview]
  );

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const activeFrameworkObj = useMemo(() => {
    return frameworks.find((f) => f.id === legalFramework) || frameworks[0] || DEFAULT_FRAMEWORKS[0];
  }, [frameworks, legalFramework]);

  const countryOptions = useMemo(() => {
    const fwCountries = Array.isArray(activeFrameworkObj?.countries)
      ? activeFrameworkObj.countries.map((c) => String(c).toUpperCase())
      : [];
    const seen = new Set();
    const ordered = [];
    for (const code of fwCountries) {
      if (code && !seen.has(code)) {
        seen.add(code);
        ordered.push(code);
      }
    }
    for (const code of Object.keys(COUNTRY_NAMES)) {
      if (!seen.has(code)) {
        seen.add(code);
        ordered.push(code);
      }
    }
    return ordered;
  }, [activeFrameworkObj]);

  const handleFrameworkChange = (nextFwId) => {
    setLegalFramework(nextFwId);
    const target = frameworks.find((f) => f.id === nextFwId);
    const list = Array.isArray(target?.countries) ? target.countries.map((c) => String(c).toUpperCase()) : [];
    if (nextFwId === "TR-5070") {
      setCountryCode("TR");
    } else if (list.length > 0 && !list.includes(countryCode)) {
      setCountryCode(list[0]);
    }
  };

  const handleUploadMemberSig = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMemberSigBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = getAuthToken();
      const res = await fetch("/api/v1/contracts/my-signature", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || `Upload failed (HTTP ${res.status})`);
      toast({
        icon: "success",
        title: "Participant Signature Uploaded",
        text: "Your private PNG signature will be embedded on your Interconnection Agreement PDFs.",
      });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "Signature Upload Failed", text: err.message });
    } finally {
      setMemberSigBusy(false);
    }
  };

  const handleDeleteMemberSig = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Remove Your Signature?",
      text: "Your Agreement PDFs will revert to a blank participant signature line.",
      confirmText: "Remove Signature",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setMemberSigBusy(true);
    try {
      await apiSend("/contracts/my-signature", "DELETE");
      toast({ icon: "success", title: "Participant Signature Removed", text: "Your signature file has been deleted." });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "Remove Failed", text: err.message });
    } finally {
      setMemberSigBusy(false);
    }
  };

  const fetchAuthenticatedPdf = async (url, fallbackFilename, mode = "open") => {
    const token = getAuthToken();
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.detail || `Failed to fetch PDF (HTTP ${res.status})`);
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
  };

  const handlePreviewPdf = async (mode = "open") => {
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please choose a valid verified ASN first." });
      return;
    }
    setPreviewBusy(true);
    try {
      await fetchAuthenticatedPdf(
        `/api/v1/contracts/preview-pdf?asn=${encodeURIComponent(asnNum)}`,
        `Interconnection-Agreement-AS${asnNum}.pdf`,
        mode
      );
      toast({
        icon: "success",
        title: mode === "open" ? "Agreement PDF Opened" : "Agreement PDF Downloaded",
        text: `Auto-filled agreement prepared for AS${asnNum}.`,
      });
    } catch (err) {
      swal({ icon: "error", title: "PDF Generation Failed", text: err.message });
    } finally {
      setPreviewBusy(false);
    }
  };

  // Tab 1: Send Email OTP
  const handleSendOtp = async () => {
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please select a valid ASN first." });
      return;
    }
    setOtpSending(true);
    setOtpNotice("");
    try {
      const res = await apiSend("/contracts/digital-sign/send-otp", "POST", { asn: asnNum });
      setOtpCooldown(60);
      const sentInfo = res?.email || res?.sent_to || "your registered account email";
      setOtpNotice(`6-digit verification code sent to ${sentInfo}.`);
      toast({
        icon: "success",
        title: "Verification Code Sent",
        text: `Check ${sentInfo} for your 6-digit signing code.`,
      });
    } catch (err) {
      swal({ icon: "error", title: "Failed to Send OTP", text: err.message });
    } finally {
      setOtpSending(false);
    }
  };

  // Tab 1: Cryptographic Digital E-Sign Submit
  const handleDigitalSignSubmit = async (e) => {
    e.preventDefault();
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please select a valid ASN before signing." });
      return;
    }
    if (!signerName.trim()) {
      toast({ icon: "warning", title: "Signatory Name Required", text: "Enter the authorized signatory's full legal name." });
      return;
    }
    if (signatureMode === "draw" && !drawnSignatureUrl) {
      toast({ icon: "warning", title: "Signature Required", text: "Please draw your signature on the signature pad first." });
      return;
    }
    if (signatureMode === "typed" && !typedSignature.trim()) {
      toast({ icon: "warning", title: "Typed Signature Required", text: "Please enter your typed legal signature." });
      return;
    }
    if (signatureMode === "uploaded_png" && !data.has_member_signature) {
      toast({ icon: "warning", title: "No ISP PNG Uploaded", text: "Upload your transparent PNG signature in Step 1 first." });
      return;
    }
    if (data.digital_signature_require_otp && !otpCode.trim()) {
      toast({ icon: "warning", title: "Email OTP Required", text: "Send and enter the 6-digit email verification code." });
      return;
    }
    if (!consentAccepted) {
      toast({ icon: "warning", title: "Legal Consent Required", text: "Please confirm your legally binding intent checkbox." });
      return;
    }

    setDigitalSigning(true);
    try {
      const payload = {
        asn: asnNum,
        legal_framework: legalFramework,
        country_code: countryCode,
        signer_name: signerName.trim(),
        signer_title: signerTitle.trim(),
        consent_accepted: true,
        signature_mode: signatureMode,
        signature_data_url: signatureMode === "draw" ? drawnSignatureUrl : "",
        typed_signature: signatureMode === "typed" ? typedSignature.trim() : "",
        otp_code: otpCode.trim(),
      };
      const res = await apiSend("/contracts/digital-sign", "POST", payload);
      setLastReceipt({
        asn: asnNum,
        method: "esign",
        submission_id: res?.submission_id,
        signature_uid: res?.signature_uid || "",
        document_sha256: res?.document_sha256 || "",
        pades_signed: Boolean(res?.pades_signed),
        legal_framework: res?.legal_framework || legalFramework,
        verification_url: res?.verification_url || "",
        verification: res?.verification || null,
      });
      setOtpCode("");
      setOtpNotice("");
      toast({
        icon: "success",
        title: "Agreement Cryptographically Signed",
        text: `AS${asnNum} agreement signed (${res?.signature_uid || "PAdES PDF"}) and queued for NOC approval.`,
      });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "Digital Signing Failed", text: err.message });
    } finally {
      setDigitalSigning(false);
    }
  };

  // Tab 2: .p12 / .pfx file select & sign
  const handleP12FileChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setP12File(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".p12") && !lower.endsWith(".pfx")) {
      toast({ icon: "warning", title: "Invalid Certificate Format", text: "Please select a PKCS#12 (.p12 or .pfx) certificate bundle." });
      e.target.value = "";
      setP12File(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ icon: "warning", title: "File Too Large", text: "PKCS#12 certificate bundle must be 5 MB or smaller." });
      e.target.value = "";
      setP12File(null);
      return;
    }
    setP12File(file);
  };

  const handleSignWithP12 = async (e) => {
    e.preventDefault();
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please select a valid ASN before signing." });
      return;
    }
    if (!p12File) {
      toast({ icon: "warning", title: "Certificate Required", text: "Please choose your .p12 or .pfx X.509 certificate file." });
      return;
    }

    setP12Signing(true);
    try {
      const fd = new FormData();
      fd.append("asn", String(asnNum));
      fd.append("legal_framework", legalFramework);
      fd.append("country_code", countryCode);
      fd.append("passphrase", p12Passphrase);
      fd.append("file", p12File);

      const token = getAuthToken();
      const res = await fetch("/api/v1/contracts/sign-with-p12", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.detail || `Certificate signing failed (HTTP ${res.status})`);
      }

      setLastReceipt({
        asn: asnNum,
        method: "p12",
        submission_id: body?.submission_id,
        signature_uid: body?.signature_uid || "",
        document_sha256: body?.document_sha256 || "",
        pades_signed: Boolean(body?.pades_signed ?? true),
        legal_framework: body?.legal_framework || legalFramework,
        cert_info: body?.cert_info || null,
        verification: body?.verification || null,
      });

      // Immediately discard certificate file & passphrase from browser memory
      setP12File(null);
      setP12Passphrase("");
      if (p12InputRef.current) p12InputRef.current.value = "";

      toast({
        icon: "success",
        title: "Signed with X.509 Certificate",
        text: `AS${asnNum} signed in memory via ISO 32000-2 PAdES and submitted for NOC review.`,
      });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "PKCS#12 Signing Failed", text: err.message });
    } finally {
      setP12Signing(false);
    }
  };

  // Tab 3: Upload & Verify Signed PDF
  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    setVerifyResult(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      toast({ icon: "warning", title: "Invalid File Format", text: "Please select a valid PDF (.pdf) document." });
      e.target.value = "";
      setSelectedFile(null);
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast({ icon: "warning", title: "File Too Large", text: "Signed PDF must be 15 MB or smaller." });
      e.target.value = "";
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleVerifyPdf = async () => {
    if (!selectedFile) {
      toast({ icon: "warning", title: "No PDF Selected", text: "Select a signed PDF file to inspect its cryptographic signatures." });
      return;
    }
    setVerifyingPdf(true);
    setVerifyResult(null);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      const token = getAuthToken();
      const res = await fetch("/api/v1/contracts/verify-pdf", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.detail || `Verification failed (HTTP ${res.status})`);
      }
      setVerifyResult(body);
      if (body.has_digital_signatures && body.all_intact) {
        toast({
          icon: "success",
          title: "Digital Signature Verified",
          text: `${body.signature_count || 1} cryptographic PDF signature(s) intact.`,
        });
      } else if (body.has_digital_signatures) {
        toast({
          icon: "warning",
          title: "Signature Integrity Warning",
          text: "Digital signature found, but document integrity check reported modifications.",
        });
      } else {
        toast({
          icon: "info",
          title: "No Embedded PAdES Signature",
          text: "Document appears to be a wet-ink scan or unsigned visual PDF.",
        });
      }
    } catch (err) {
      swal({ icon: "error", title: "PDF Verification Failed", text: err.message });
    } finally {
      setVerifyingPdf(false);
    }
  };

  const handleSubmitSignedPdf = async (e) => {
    e.preventDefault();
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please select a valid ASN before uploading." });
      return;
    }
    if (!selectedFile) {
      toast({ icon: "warning", title: "No Signed PDF Selected", text: "Please attach your signed agreement PDF." });
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("asn", String(asnNum));
      formData.append("file", selectedFile);

      const token = getAuthToken();
      const res = await fetch("/api/v1/contracts/submit", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.detail || `Upload failed (HTTP ${res.status})`);
      }

      setSelectedFile(null);
      setVerifyResult(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast({
        icon: "success",
        title: "Signed Agreement Submitted",
        text: `Your signed PDF for AS${asnNum} is queued for exchange review.`,
      });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "Upload Failed", text: err.message });
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadSubmission = async (sub) => {
    setDownloadingId(sub.id);
    try {
      await fetchAuthenticatedPdf(
        `/api/v1/contracts/submission/${sub.id}/pdf`,
        sub.signed_pdf_filename || `signed-agreement-AS${sub.asn}.pdf`,
        "download"
      );
    } catch (err) {
      swal({ icon: "error", title: "Download Failed", text: err.message });
    } finally {
      setDownloadingId(null);
    }
  };

  const currentAsnSubmissions = data.submissions.filter((s) => String(s.asn) === String(selectedAsn));
  const latestForSelectedAsn = currentAsnSubmissions[0] || null;
  const hasMissingFields = data.missing_member_fields.length > 0;

  const filteredSubmissions = useMemo(() => {
    const ql = subSearch.trim().toLowerCase();
    if (!ql) return data.submissions;
    return data.submissions.filter((sub) => {
      const meta = extractSubmissionSigMeta(sub);
      return (
        `as${sub.asn || ""}`.includes(ql) ||
        String(sub.asn || "").includes(ql) ||
        String(sub.status || "").toLowerCase().includes(ql) ||
        String(sub.reviewer_note || "").toLowerCase().includes(ql) ||
        String(sub.id || "").includes(ql) ||
        String(sub.signed_pdf_filename || "").toLowerCase().includes(ql) ||
        String(meta.signatureUid || "").toLowerCase().includes(ql) ||
        String(meta.legalFramework || "").toLowerCase().includes(ql) ||
        String(meta.sha256 || "").toLowerCase().includes(ql)
      );
    });
  }, [data.submissions, subSearch]);

  const pagedSubmissions = useMemo(() => {
    const start = (subPage - 1) * subPageSize;
    return filteredSubmissions.slice(start, start + subPageSize);
  }, [filteredSubmissions, subPage, subPageSize]);

  return (
    <div className="space-y-6 text-xs min-w-0">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Interconnection Agreements</h1>
            {data.contract_required ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> Required for Port Activation
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                Optional Filing
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <Scale className="h-3 w-3" /> EU eIDAS &amp; TR 5070 PAdES
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Generate your auto-filled <span className="font-semibold text-slate-700">{data.contract_title}</span>, sign cryptographically via EU eIDAS / Türkiye 5070 PAdES or X.509 PKCS#12, or upload an externally signed PDF.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {/* Missing Member Profile Legal Details Alert */}
      {hasMissingFields && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg border border-amber-200 bg-white flex items-center justify-center shrink-0 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="font-bold text-amber-900 text-sm">Complete Your Corporate Legal Profile First</div>
              <p className="text-amber-800 leading-relaxed">
                Some details used to auto-populate your agreement are currently missing. Please update your company legal name, registered address, authorized signatory, and corporate logo in your profile before signing or downloading the PDF.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.missing_member_fields.map((field) => (
                  <span
                    key={field}
                    className="inline-flex items-center rounded-md border border-amber-300 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                  >
                    {MISSING_FIELD_LABELS[field] || field}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <Link
            to="/profile"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700 shrink-0"
          >
            Complete Profile <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Instant Digital Signature Success Receipt */}
      {lastReceipt && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg border border-emerald-200 bg-white flex items-center justify-center shrink-0 text-emerald-600">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-sm text-emerald-900">
                    Cryptographic Signing Receipt · <span className="font-mono" data-no-translate="1">AS{lastReceipt.asn}</span>
                  </span>
                  {lastReceipt.pades_signed && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white/90 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> PAdES Verified
                    </span>
                  )}
                  {(() => {
                    const fwBadge = formatFrameworkBadge(lastReceipt.legal_framework);
                    return fwBadge ? (
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${fwBadge.cls}`}>
                        {fwBadge.label}
                      </span>
                    ) : null;
                  })()}
                </div>
                <p className="text-emerald-800 text-[11px] leading-relaxed">
                  Your signed Interconnection Agreement has been sealed and queued for Exchange NOC verification. Retain the cryptographic digest below for independent audit verification.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              aria-label="Dismiss receipt"
              className="rounded-md p-1 text-emerald-700 hover:bg-emerald-100 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
            {lastReceipt.signature_uid && (
              <div className="rounded-lg border border-emerald-200 bg-white/90 px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Signature UID</div>
                  <div className="font-mono font-bold text-slate-900 truncate" data-no-translate="1">
                    {lastReceipt.signature_uid}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(lastReceipt.signature_uid, "receipt-uid")}
                  className="rounded-md border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-slate-100 shrink-0"
                  title="Copy Signature UID"
                >
                  {copiedKey === "receipt-uid" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}

            {lastReceipt.document_sha256 && (
              <div className="rounded-lg border border-emerald-200 bg-white/90 px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Document SHA-256 Digest</div>
                  <div
                    className="font-mono font-bold text-slate-900 truncate"
                    title={lastReceipt.document_sha256}
                    data-no-translate="1"
                  >
                    {lastReceipt.document_sha256.slice(0, 28)}...
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(lastReceipt.document_sha256, "receipt-sha")}
                  className="rounded-md border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-slate-100 shrink-0"
                  title="Copy full SHA-256"
                >
                  {copiedKey === "receipt-sha" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>

          {lastReceipt.cert_info && (
            <div className="rounded-lg border border-emerald-200 bg-white/90 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700">
              {(lastReceipt.cert_info.subject_cn || lastReceipt.cert_info.signer_cn) && (
                <span>
                  <span className="text-slate-500">Certificate CN:</span>{" "}
                  <span className="font-mono font-semibold text-slate-900" data-no-translate="1">
                    {lastReceipt.cert_info.subject_cn || lastReceipt.cert_info.signer_cn}
                  </span>
                </span>
              )}
              {lastReceipt.cert_info.issuer_cn && (
                <span>
                  <span className="text-slate-500">Issuer CA:</span>{" "}
                  <span className="font-mono font-semibold text-slate-900" data-no-translate="1">
                    {lastReceipt.cert_info.issuer_cn}
                  </span>
                </span>
              )}
              {lastReceipt.cert_info.recognized_tsp && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <Award className="h-3 w-3" /> {lastReceipt.cert_info.recognized_tsp}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {lastReceipt.submission_id && (
              <button
                type="button"
                onClick={() =>
                  handleDownloadSubmission({
                    id: lastReceipt.submission_id,
                    asn: lastReceipt.asn,
                    signed_pdf_filename: `signed-agreement-AS${lastReceipt.asn}.pdf`,
                  })
                }
                disabled={downloadingId === lastReceipt.submission_id}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {downloadingId === lastReceipt.submission_id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Download Sealed PAdES PDF
              </button>
            )}
            {lastReceipt.verification_url && (
              <a
                href={lastReceipt.verification_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Verification Proof
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Step Workflow Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Step 1: Select ASN & Preview/Download Auto-Filled PDF */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5 min-w-0">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <div className="min-w-0">
                  <h2 className="font-bold text-sm text-slate-900 truncate">Select ASN &amp; Generate Agreement</h2>
                  <p className="text-[11px] text-slate-500">Auto-populated with your company &amp; peering parameters</p>
                </div>
              </div>
              <Printer className="h-4 w-4 text-slate-400 shrink-0" />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="contract-asn-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Verified Autonomous System (ASN)
              </label>
              {data.asns.length > 0 ? (
                <select
                  id="contract-asn-select"
                  value={selectedAsn}
                  onChange={(e) => setSelectedAsn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
                  data-no-translate="1"
                >
                  {data.asns.map((asn) => (
                    <option key={asn} value={String(asn)}>
                      AS{asn} {Number(data.active_asn) === Number(asn) ? "(Active ASN)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-2">
                  <input
                    id="contract-asn-select"
                    type="number"
                    min="1"
                    placeholder="Enter your ASN (e.g. 64512)"
                    value={selectedAsn}
                    onChange={(e) => setSelectedAsn(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500">
                    No PeeringDB-verified ASNs linked yet. You can verify your ASN in{" "}
                    <Link to="/profile" className="font-semibold text-sky-600 hover:underline">
                      Profile Settings
                    </Link>
                    .
                  </p>
                </div>
              )}
            </div>

            {latestForSelectedAsn && (() => {
              const st = STATUS_STYLES[latestForSelectedAsn.status] || STATUS_STYLES.pending;
              const StIcon = st.Icon;
              return (
                <div className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2 ${st.cls}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <StIcon className="h-4 w-4 shrink-0" />
                    <span className="font-semibold truncate">
                      Latest filing for <span className="font-mono" data-no-translate="1">AS{selectedAsn}</span>: {st.label}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono opacity-80 shrink-0" data-no-translate="1">
                    #{latestForSelectedAsn.id}
                  </span>
                </div>
              );
            })()}

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1 text-[11px] text-slate-600">
              <div className="font-semibold text-slate-800">{data.contract_title}</div>
              <div>{data.contract_subtitle}</div>
              <p className="pt-1 text-slate-500 leading-relaxed">
                Review the auto-filled agreement PDF (including Annex A party details and dual signature blocks), then execute it digitally in Step 2 using browser PAdES e-sign, your X.509 <span className="font-mono">.p12/.pfx</span> certificate, or an externally signed PDF.
              </p>
            </div>

            {/* Participant ISP Self-Uploaded Signature (Private to Logged-In Account) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSignature className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-bold text-slate-900">Your Authorized ISP Signature (Optional PNG)</span>
                </div>
                {data.has_member_signature ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    Uploaded
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    Not Uploaded
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Stored strictly private to your account. Upload a transparent PNG signature to reuse it inside the Step 2 Digital E-Sign Studio or on generated PDF previews.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {data.has_member_signature && memberSigPreviewUrl && (
                  <div
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 shadow-sm logo-preview-light"
                    style={{ backgroundColor: "#ffffff" }}
                  >
                    <img src={memberSigPreviewUrl} alt="Your ISP Signature" className="h-9 max-w-[130px] object-contain" />
                  </div>
                )}
                <input
                  ref={memberSigInputRef}
                  type="file"
                  accept="image/png"
                  onChange={handleUploadMemberSig}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => memberSigInputRef.current?.click()}
                  disabled={memberSigBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {memberSigBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 text-sky-600" />}
                  {data.has_member_signature ? "Replace PNG" : "Upload PNG Signature"}
                </button>
                {data.has_member_signature && (
                  <button
                    type="button"
                    onClick={handleDeleteMemberSig}
                    disabled={memberSigBusy}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handlePreviewPdf("open")}
              disabled={previewBusy || !selectedAsn}
              className="flex-1 min-w-[190px] inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {previewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
              Preview Auto-Filled PDF
            </button>
            <button
              type="button"
              onClick={() => handlePreviewPdf("download")}
              disabled={previewBusy || !selectedAsn}
              title="Direct Download PDF"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-4 w-4" /> Save Copy
            </button>
          </div>
        </div>

        {/* Step 2: 3-Tab Execution & Digital Signing Studio */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-7 w-7 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <div className="min-w-0">
                <h2 className="font-bold text-sm text-slate-900 truncate">Execution &amp; Digital Signing Studio</h2>
                <p className="text-[11px] text-slate-500">
                  Target Filing:{" "}
                  <span className="font-mono font-bold text-slate-800" data-no-translate="1">
                    {selectedAsn ? `AS${selectedAsn}` : "Select ASN in Step 1"}
                  </span>
                </p>
              </div>
            </div>
            <Fingerprint className="h-4 w-4 text-indigo-600 shrink-0" />
          </div>

          {/* 3-Tab Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
            {[
              {
                id: "esign",
                title: "Digital E-Sign",
                sub: "EU eIDAS / TR 5070",
                Icon: PenTool,
              },
              {
                id: "p12",
                title: "X.509 Certificate",
                sub: ".p12 / .pfx QES",
                Icon: FileKey2,
              },
              {
                id: "upload",
                title: "Upload Signed PDF",
                sub: "USB e-İmza / Wet-Ink",
                Icon: Upload,
              },
            ].map(({ id, title, sub, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-all ${
                    active
                      ? "border-sky-300 bg-white text-slate-900 shadow-sm"
                      : "border-transparent bg-transparent text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <div
                    className={`h-7 w-7 rounded-md flex items-center justify-center shrink-0 ${
                      active ? "bg-sky-50 text-sky-700 border border-sky-200" : "bg-slate-200/70 text-slate-500"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-[11px] leading-tight truncate">{title}</div>
                    <div className="text-[10px] text-slate-500 truncate">{sub}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ================= TAB 1: DIGITAL E-SIGN (EU eIDAS / TR 5070) ================= */}
          {activeTab === "esign" && (
            <form onSubmit={handleDigitalSignSubmit} className="space-y-4">
              {!data.digital_signature_enabled && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-[11px] text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Browser Digital E-Sign Currently Disabled</div>
                    <p className="text-amber-800 mt-0.5">
                      The Exchange Operator has disabled browser e-signing. Please use the X.509 Certificate (.p12) tab or upload an externally signed PDF.
                    </p>
                  </div>
                </div>
              )}

              {/* Legal Framework & Country */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7 space-y-1">
                  <label htmlFor="ds-framework" className="block text-[11px] font-semibold text-slate-700">
                    Legal Framework
                  </label>
                  <select
                    id="ds-framework"
                    value={legalFramework}
                    onChange={(e) => handleFrameworkChange(e.target.value)}
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    {frameworks.map((fw) => (
                      <option key={fw.id} value={fw.id}>
                        {fw.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-5 space-y-1">
                  <label htmlFor="ds-country" className="block text-[11px] font-semibold text-slate-700">
                    Jurisdiction Country
                  </label>
                  <select
                    id="ds-country"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    {countryOptions.map((code) => (
                      <option key={code} value={code}>
                        {COUNTRY_NAMES[code] ? `${COUNTRY_NAMES[code]} (${code})` : code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeFrameworkObj && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 flex items-start gap-2">
                  <Scale className="h-3.5 w-3.5 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="font-bold">{activeFrameworkObj.law || activeFrameworkObj.name}:</span>{" "}
                    <span className="opacity-90">{activeFrameworkObj.description}</span>
                  </div>
                </div>
              )}

              {/* Signatory Full Name & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ds-signer-name" className="block text-[11px] font-semibold text-slate-700">
                    Authorized Signatory Full Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="ds-signer-name"
                    type="text"
                    required
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="e.g. Dr. Elena Lindqvist"
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ds-signer-title" className="block text-[11px] font-semibold text-slate-700">
                    Signatory Corporate Title
                  </label>
                  <input
                    id="ds-signer-title"
                    type="text"
                    value={signerTitle}
                    onChange={(e) => setSignerTitle(e.target.value)}
                    placeholder="e.g. Chief Network Officer / Managing Director"
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* 3 Visual Mark Sub-Tabs */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700">Visual Signature Mark</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    {[
                      { id: "draw", label: "Draw Signature", Icon: PenTool },
                      { id: "typed", label: "Typed Legal", Icon: Type },
                      { id: "uploaded_png", label: "Uploaded ISP PNG", Icon: FileSignature },
                    ].map(({ id, label, Icon }) => {
                      const active = signatureMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSignatureMode(id)}
                          disabled={!data.digital_signature_enabled || digitalSigning}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? "bg-white text-sky-700 shadow-sm border border-sky-200"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {signatureMode === "draw" && (
                  <SignaturePadCanvas
                    onChange={setDrawnSignatureUrl}
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    height={168}
                  />
                )}

                {signatureMode === "typed" && (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={typedSignature}
                      onChange={(e) => setTypedSignature(e.target.value)}
                      placeholder="Type your full legal name for cursive signature rendering"
                      disabled={!data.digital_signature_enabled || digitalSigning}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                    <div
                      className="rounded-xl border-2 border-slate-300 px-5 py-6 text-center logo-preview-light"
                      style={{ backgroundColor: "#ffffff" }}
                    >
                      <div
                        className="text-3xl leading-snug break-words select-none"
                        style={{
                          color: "#0f172a",
                          fontFamily: "'Brush Script MT', 'Segoe Script', 'Snell Roundhand', Georgia, cursive",
                          fontStyle: "italic",
                        }}
                      >
                        {typedSignature.trim() || signerName.trim() || "Authorized Signature"}
                      </div>
                      <div
                        className="mt-3 pt-2 border-t border-dashed text-[10px] font-mono"
                        style={{ borderColor: "#cbd5e1", color: "#64748b" }}
                      >
                        {signerName.trim() || "Signatory Name"}
                        {signerTitle.trim() ? ` · ${signerTitle.trim()}` : ""}
                      </div>
                    </div>
                  </div>
                )}

                {signatureMode === "uploaded_png" && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {data.has_member_signature && memberSigPreviewUrl ? (
                      <>
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm shrink-0 logo-preview-light"
                            style={{ backgroundColor: "#ffffff" }}
                          >
                            <img src={memberSigPreviewUrl} alt="Uploaded ISP Signature" className="h-11 max-w-[160px] object-contain" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-emerald-700">Uploaded ISP PNG Ready</div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Your private PNG signature will be visually embedded and cryptographically sealed inside the PAdES PDF.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => memberSigInputRef.current?.click()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-600" /> Replace
                        </button>
                      </>
                    ) : (
                      <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-[11px] text-slate-600">
                          <div className="font-bold text-slate-800">No Uploaded ISP PNG Signature Yet</div>
                          <p className="text-slate-500 mt-0.5">
                            Upload a transparent PNG signature now or switch to Draw / Typed Legal Signature above.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => memberSigInputRef.current?.click()}
                          disabled={memberSigBusy}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 shrink-0"
                        >
                          <Upload className="h-3.5 w-3.5" /> Upload PNG Signature
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Email OTP Identity Assurance */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <Mail className="h-3.5 w-3.5 text-sky-600" />
                    Email OTP Identity Verification
                  </div>
                  {data.digital_signature_require_otp ? (
                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Required by Exchange
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                      Optional Stronger Assurance
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={otpSending || otpCooldown > 0 || !selectedAsn || !data.digital_signature_enabled}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                  >
                    {otpSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5 text-sky-600" />}
                    {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : "Send 6-Digit Code"}
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9A-Za-z-]/g, ""))}
                    placeholder={data.digital_signature_require_otp ? "Enter 6-digit email OTP (required)" : "Enter 6-digit email OTP (optional)"}
                    disabled={!data.digital_signature_enabled || digitalSigning}
                    data-no-translate="1"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono tracking-widest text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                {otpNotice && (
                  <div className="text-[11px] font-medium text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{otpNotice}</span>
                  </div>
                )}
              </div>

              {/* Mandatory Legal Consent Checkbox */}
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer hover:border-sky-300 transition-colors">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  disabled={!data.digital_signature_enabled || digitalSigning}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 shrink-0"
                />
                <span className="text-[11px] text-slate-700 leading-relaxed">
                  I confirm that I am legally authorized to bind my organization for{" "}
                  <span className="font-mono font-bold text-slate-900" data-no-translate="1">
                    {selectedAsn ? `AS${selectedAsn}` : "the selected ASN"}
                  </span>{" "}
                  and agree to execute this Interconnection Agreement electronically with full legal intent under{" "}
                  <span className="font-semibold text-slate-900">EU eIDAS Regulation (EU) No 910/2014</span> and{" "}
                  <span className="font-semibold text-slate-900">Türkiye Law No. 5070 / TBK</span>, including SHA-256 document hashing, PAdES cryptographic sealing, and audit logging.
                </span>
              </label>

              <button
                type="submit"
                disabled={
                  !data.digital_signature_enabled ||
                  digitalSigning ||
                  !selectedAsn ||
                  !consentAccepted ||
                  !signerName.trim()
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {digitalSigning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {digitalSigning
                  ? "Sealing & Submitting PAdES PDF..."
                  : "Cryptographically Sign & Submit (PAdES PDF)"}
              </button>
            </form>
          )}

          {/* ================= TAB 2: SIGN WITH X.509 CERTIFICATE (.p12 / .pfx) ================= */}
          {activeTab === "p12" && (
            <form onSubmit={handleSignWithP12} className="space-y-4">
              {/* Zero-Retention Privacy Banner */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-start gap-3">
                <div className="h-8 w-8 rounded-lg border border-emerald-200 bg-white flex items-center justify-center text-emerald-600 shrink-0">
                  <Lock className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-emerald-900">Zero-Retention In-Memory PKCS#12 Signing</div>
                  <p className="text-[11px] text-emerald-800 leading-relaxed">
                    Signed in memory via ISO 32000-2 PAdES — your certificate and passphrase are NEVER saved to disk. Ideal for European QES and Turkish 5070 PKCS#12 X.509 certificate holders.
                  </p>
                </div>
              </div>

              {/* Legal Framework & Country */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7 space-y-1">
                  <label htmlFor="p12-framework" className="block text-[11px] font-semibold text-slate-700">
                    Legal Framework
                  </label>
                  <select
                    id="p12-framework"
                    value={legalFramework}
                    onChange={(e) => handleFrameworkChange(e.target.value)}
                    disabled={p12Signing}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    {frameworks.map((fw) => (
                      <option key={fw.id} value={fw.id}>
                        {fw.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-5 space-y-1">
                  <label htmlFor="p12-country" className="block text-[11px] font-semibold text-slate-700">
                    Jurisdiction Country
                  </label>
                  <select
                    id="p12-country"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    disabled={p12Signing}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    {countryOptions.map((code) => (
                      <option key={code} value={code}>
                        {COUNTRY_NAMES[code] ? `${COUNTRY_NAMES[code]} (${code})` : code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* .p12 / .pfx Upload Dropzone */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-700">
                  X.509 PKCS#12 Signing Certificate (<span className="font-mono">.p12</span> / <span className="font-mono">.pfx</span>)
                </label>
                <label
                  htmlFor="member-p12-file"
                  className="block rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-5 text-center cursor-pointer hover:border-sky-300 hover:bg-sky-50/40 transition-colors"
                >
                  <input
                    ref={p12InputRef}
                    id="member-p12-file"
                    type="file"
                    accept=".p12,.pfx,application/x-pkcs12"
                    onChange={handleP12FileChange}
                    className="sr-only"
                  />
                  <div className="mx-auto h-9 w-9 rounded-full border border-slate-200 bg-white flex items-center justify-center text-indigo-600 mb-2">
                    <FileKey2 className="h-4 w-4" />
                  </div>
                  {p12File ? (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 break-all" data-no-translate="1">
                        {p12File.name}
                      </div>
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Certificate ready · {formatFileSize(p12File.size)}
                      </div>
                      <div className="text-[10px] text-slate-500">Click to choose another certificate</div>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800">Select your .p12 or .pfx certificate file</div>
                      <div className="text-[11px] text-slate-500">PKCS#12 container with private key &amp; X.509 certificate chain</div>
                    </div>
                  )}
                </label>
              </div>

              {/* Passphrase using PasswordInput */}
              <div className="space-y-1">
                <label htmlFor="member-p12-passphrase" className="block text-[11px] font-semibold text-slate-700">
                  Certificate Passphrase / PIN
                </label>
                <PasswordInput
                  id="member-p12-passphrase"
                  value={p12Passphrase}
                  onChange={(e) => setP12Passphrase(e.target.value)}
                  placeholder="Enter PKCS#12 passphrase (leave blank if unprotected)"
                  autoComplete="new-password"
                  disabled={p12Signing}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {/* Recognized QTSPs / BTK ESHS Chips */}
              {recognizedTsps.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Recognized EU QTSP &amp; Türkiye BTK ESHS Issuers
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {recognizedTsps.slice(0, 14).map((tsp) => (
                      <span
                        key={tsp}
                        className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600"
                        data-no-translate="1"
                      >
                        {tsp}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={p12Signing || !p12File || !selectedAsn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {p12Signing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileKey2 className="h-4 w-4" />}
                {p12Signing ? "Signing PDF in Memory (PAdES)..." : "Sign PDF with .p12 & Submit"}
              </button>
            </form>
          )}

          {/* ================= TAB 3: UPLOAD SIGNED PDF (USB e-İmza / EU eID / Wet-Ink) ================= */}
          {activeTab === "upload" && (
            <form onSubmit={handleSubmitSignedPdf} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 leading-relaxed">
                Signed externally with a <span className="font-semibold text-slate-800">Turkish USB Smartcard e-İmza</span> (e-Tuğra, E-Güven, TürkTrust, Kamu SM),{" "}
                <span className="font-semibold text-slate-800">EU eID / QES</span> (D-Trust, InfoCert, SwissSign, BankID, Smart-ID), or printed &amp; wet-ink signed? Upload the PDF below and optionally inspect its embedded cryptographic signature before submitting.
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="signed-contract-file"
                  className="block rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center cursor-pointer hover:border-sky-300 hover:bg-sky-50/40 transition-colors"
                >
                  <input
                    ref={fileInputRef}
                    id="signed-contract-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <div className="mx-auto h-10 w-10 rounded-full border border-slate-200 bg-white flex items-center justify-center text-sky-600 mb-2.5">
                    <Upload className="h-5 w-5" />
                  </div>
                  {selectedFile ? (
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900 break-all" data-no-translate="1">
                        {selectedFile.name}
                      </div>
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Ready to verify or submit · {formatFileSize(selectedFile.size)}
                      </div>
                      <div className="text-[11px] text-slate-500">Click to replace file</div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-800">Click to choose your signed PDF file</div>
                      <div className="text-[11px] text-slate-500">
                        Accepted format: <span className="font-mono">application/pdf</span> (max 15 MB)
                      </div>
                    </div>
                  )}
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleVerifyPdf}
                    disabled={!selectedFile || verifyingPdf}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {verifyingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
                    {verifyingPdf ? "Inspecting Cryptographic Signatures..." : "Verify Digital Signature"}
                  </button>
                  <div className="text-[11px] text-slate-500">
                    Target:{" "}
                    <span className="font-mono font-bold text-slate-900" data-no-translate="1">
                      {selectedAsn ? `AS${selectedAsn}` : "Not selected"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Cryptographic PDF Verification Results Panel */}
              {verifyResult && (
                <div
                  className={`rounded-xl border p-3.5 space-y-3 ${
                    verifyResult.has_digital_signatures
                      ? verifyResult.all_intact
                        ? "border-emerald-200 bg-emerald-50/70"
                        : "border-red-200 bg-red-50/50"
                      : "border-amber-200 bg-amber-50/70"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {verifyResult.has_digital_signatures ? (
                        verifyResult.all_intact ? (
                          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        )
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900">
                          {verifyResult.has_digital_signatures
                            ? verifyResult.all_intact
                              ? `Cryptographic PDF Signature Verified (${verifyResult.signature_count || 1})`
                              : `Digital Signature Integrity Warning (${verifyResult.signature_count || 1})`
                            : "No Embedded Cryptographic PDF Signature Detected"}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {verifyResult.has_digital_signatures
                            ? verifyResult.all_intact
                              ? "All embedded ByteRange cryptographic digests match the PDF bytes without post-signing tampering."
                              : "One or more embedded signature ByteRange checks failed or were modified after signing."
                            : "This PDF will be filed as a visual / wet-ink scanned agreement for manual NOC inspection."}
                        </div>
                      </div>
                    </div>

                    {verifyResult.document_sha256 && (
                      <button
                        type="button"
                        onClick={() => copyText(verifyResult.document_sha256, "verify-sha")}
                        title={verifyResult.document_sha256}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-mono text-slate-700 hover:bg-slate-50 shrink-0"
                        data-no-translate="1"
                      >
                        SHA-256: {verifyResult.document_sha256.slice(0, 14)}...
                        {copiedKey === "verify-sha" ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                  </div>

                  {Array.isArray(verifyResult.signatures) && verifyResult.signatures.length > 0 && (
                    <div className="space-y-2">
                      {verifyResult.signatures.map((sig, idx) => (
                        <div
                          key={`${sig.field_name || "sig"}-${idx}`}
                          className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-bold text-slate-900" data-no-translate="1">
                              {sig.signer_cn || sig.field_name || `Signature #${idx + 1}`}
                              {sig.signer_org ? (
                                <span className="font-normal text-slate-500"> · {sig.signer_org}</span>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {sig.intact ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" /> ByteRange Intact
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                  <XCircle className="h-3 w-3" /> Integrity Failed
                                </span>
                              )}
                              {sig.assurance_level && (
                                <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                  {sig.assurance_level}
                                </span>
                              )}
                              {sig.recognized_tsp && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                  <Award className="h-3 w-3" /> {sig.recognized_tsp}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-600">
                            {sig.issuer_cn && (
                              <div className="truncate">
                                <span className="text-slate-400">Issuer CA:</span>{" "}
                                <span className="font-mono text-slate-800" data-no-translate="1">
                                  {sig.issuer_cn}
                                </span>
                              </div>
                            )}
                            {sig.signing_time && (
                              <div className="truncate">
                                <span className="text-slate-400">Signed At:</span>{" "}
                                <span className="font-mono text-slate-800" data-no-translate="1">
                                  {sig.signing_time}
                                </span>
                              </div>
                            )}
                            {sig.subfilter && (
                              <div className="truncate">
                                <span className="text-slate-400">SubFilter:</span>{" "}
                                <span className="font-mono text-slate-800" data-no-translate="1">
                                  {sig.subfilter}
                                </span>
                              </div>
                            )}
                            {sig.serial_hex && (
                              <div className="truncate">
                                <span className="text-slate-400">Cert Serial:</span>{" "}
                                <span className="font-mono text-slate-800" data-no-translate="1">
                                  {sig.serial_hex}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={uploading || !selectedFile || !selectedAsn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploading ? "Uploading Signed PDF..." : "Submit Signed Agreement for Review"}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Submission History Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-slate-500" />
            <h2 className="font-bold text-sm text-slate-900">{t("Submission History")}</h2>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            {data.submissions.length} {data.submissions.length === 1 ? t("record") : t("records")}
          </span>
        </div>

        {!loading && data.submissions.length > 0 && (
          <div className="border-b border-slate-200 px-4">
            <PaginationBar
              total={filteredSubmissions.length}
              page={subPage}
              pageSize={subPageSize}
              onPageChange={setSubPage}
              onPageSizeChange={setSubPageSize}
              search={subSearch}
              onSearchChange={setSubSearch}
              searchPlaceholder="Search ASN, status, signature UID, SHA-256, or note..."
            />
          </div>
        )}

        {loading ? (
          <div className="p-10 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("Loading submissions...")}
          </div>
        ) : filteredSubmissions.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <FileText className="h-7 w-7 text-slate-400 mx-auto" />
            <div className="font-semibold text-slate-700">
              {data.submissions.length === 0 ? t("No Agreements Submitted Yet") : t("No matching submissions found")}
            </div>
            <p className="text-[11px] text-slate-500 max-w-md mx-auto">
              {data.submissions.length === 0
                ? t("Sign your Interconnection Agreement digitally above or upload your countersigned PDF to begin NOC verification.")
                : t("Try clearing or adjusting your search query.")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">ASN</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Digital Signature &amp; Digest</th>
                  <th className="px-4 py-3">Reviewer Note</th>
                  <th className="px-4 py-3">Submitted / Approved</th>
                  <th className="px-4 py-3 text-right">Signed PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedSubmissions.map((sub) => {
                  const st = STATUS_STYLES[sub.status] || STATUS_STYLES.pending;
                  const StIcon = st.Icon;
                  const sigMeta = extractSubmissionSigMeta(sub);
                  const fwBadge = formatFrameworkBadge(sigMeta.legalFramework);

                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900" data-no-translate="1">
                          AS{sub.asn}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400" data-no-translate="1">
                          ID #{sub.id}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                          <StIcon className="h-3 w-3" />
                          {st.label}
                        </span>
                      </td>

                      <td className="px-4 py-3 max-w-[260px]">
                        <div className="flex flex-wrap items-center gap-1">
                          {sigMeta.padesSigned ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              <ShieldCheck className="h-3 w-3" /> PAdES Verified
                            </span>
                          ) : sigMeta.tampered ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                              <ShieldAlert className="h-3 w-3" /> Integrity Warning
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Wet-Ink / Uploaded PDF
                            </span>
                          )}
                          {fwBadge && (
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${fwBadge.cls}`}>
                              {fwBadge.label}
                            </span>
                          )}
                        </div>

                        {sigMeta.signatureUid && (
                          <div className="mt-1 flex items-center gap-1 text-[10px] font-mono text-slate-600" data-no-translate="1">
                            <span className="text-slate-400">UID:</span>
                            <span className="truncate max-w-[170px]" title={sigMeta.signatureUid}>
                              {sigMeta.signatureUid}
                            </span>
                          </div>
                        )}

                        {sigMeta.sha256 && (
                          <button
                            type="button"
                            onClick={() => copyText(sigMeta.sha256, `sub-sha-${sub.id}`)}
                            title={`Copy full SHA-256: ${sigMeta.sha256}`}
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-mono text-slate-500 hover:text-sky-700"
                            data-no-translate="1"
                          >
                            <span>SHA256: {sigMeta.sha256.slice(0, 14)}...</span>
                            {copiedKey === `sub-sha-${sub.id}` ? (
                              <Check className="h-2.5 w-2.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                          </button>
                        )}
                      </td>

                      <td className="px-4 py-3 max-w-xs">
                        {sub.reviewer_note ? (
                          <p className="text-slate-700 break-words leading-relaxed">{sub.reviewer_note}</p>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px]" data-no-translate="1">
                        {sub.approved_at ? (
                          <div className="text-emerald-700 font-semibold">Approved: {sub.approved_at}</div>
                        ) : (
                          <div className="text-slate-500">Approved: —</div>
                        )}
                        {sub.created_at && (
                          <div className="text-[10px] text-slate-400 mt-0.5">Uploaded: {sub.created_at}</div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDownloadSubmission(sub)}
                          disabled={downloadingId === sub.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {downloadingId === sub.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5 text-sky-600" />
                          )}
                          Download Signed PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
