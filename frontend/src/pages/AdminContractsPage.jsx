import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  FileKey2,
  FileSignature,
  FileText,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";
import PasswordInput from "../components/PasswordInput";

const IXP_FIELD_LABELS = {
  ixp_legal_name: "Exchange Legal Name",
  ixp_tax_id: "Exchange Tax / Reg ID",
  ixp_registered_address: "Registered Office Address",
  ixp_signatory_name: "Authorized Signatory Name",
};

const STATUS_BADGE = {
  approved: {
    label: "Approved",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  pending: {
    label: "Pending",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: Clock,
  },
  rejected: {
    label: "Rejected",
    cls: "bg-red-50 text-red-700 border-red-200",
    Icon: XCircle,
  },
};

const FRAMEWORK_OPTIONS = [
  { id: "EU-eIDAS", label: "EU eIDAS (Regulation (EU) No 910/2014)" },
  { id: "TR-5070", label: "Türkiye e-İmza (Law No. 5070 / TBK)" },
  { id: "INTL-UNCITRAL", label: "International (UNCITRAL Model Law)" },
];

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

function normalizeCertInfo(raw) {
  if (!raw || typeof raw !== "object") return null;
  const subjectCn = raw.subject_cn || raw.signer_cn || raw.cn || raw.common_name || "";
  const subjectOrg = raw.subject_org || raw.signer_org || raw.organization || raw.org || "";
  const issuerCn = raw.issuer_cn || raw.issuer || raw.issuer_name || "";
  const serialHex = raw.serial_hex || raw.serial_number || raw.serial || "";
  const notBefore = raw.not_before || raw.valid_from || "";
  const notAfter = raw.not_after || raw.valid_until || raw.valid_to || raw.expires_at || "";
  const recognizedTsp = raw.recognized_tsp || raw.tsp_name || "";
  const updatedAt = raw.updated_at || raw.uploaded_at || "";
  if (!subjectCn && !issuerCn && !serialHex && !subjectOrg) return null;
  return {
    subjectCn,
    subjectOrg,
    issuerCn,
    serialHex,
    notBefore,
    notAfter,
    recognizedTsp,
    updatedAt,
  };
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

function extractAdminSubmissionSigMeta(sub) {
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
  const method = String(sub?.signature_method || sub?.signing_method || extra.signature_method || "").toLowerCase();
  const padesIntact = Boolean(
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
  const assuranceLevel =
    sub?.assurance_level || extra.assurance_level || firstSig.assurance_level || "";

  const isExternalQes =
    Boolean(recognizedTsp) ||
    method.includes("p12") ||
    method.includes("external") ||
    method.includes("qes") ||
    String(assuranceLevel).toUpperCase().includes("QES");

  return {
    signatureUid,
    legalFramework,
    sha256,
    method,
    padesIntact,
    tampered,
    signerCn,
    issuerCn,
    recognizedTsp,
    assuranceLevel,
    isExternalQes,
  };
}

export default function AdminContractsPage() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState({
    contract_required: false,
    contract_pdf_style: "theme",
    contract_title: "INTERCONNECTION AGREEMENT",
    contract_subtitle: "Operating and Participation Rules",
    contract_body: "",
    ixp_legal_name: "",
    ixp_tax_id: "",
    ixp_registered_address: "",
    ixp_signatory_name: "",
    ixp_signatory_title: "Exchange Director",
    ixp_jurisdiction: "European Union / Local Jurisdiction",
  });
  const [missingIxpFields, setMissingIxpFields] = useState([]);
  const [variables, setVariables] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [subSearch, setSubSearch] = useState("");
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);
  const [busySubId, setBusySubId] = useState(null);
  const [viewingId, setViewingId] = useState(null);
  const [hasOpSig, setHasOpSig] = useState(false);
  const [opSigUpdatedAt, setOpSigUpdatedAt] = useState("");
  const [opSigPreviewUrl, setOpSigPreviewUrl] = useState("");
  const [uploadingSig, setUploadingSig] = useState(false);
  const sigInputRef = useRef(null);

  // Digital Signature & PKI Studio state
  const [dsConfig, setDsConfig] = useState({
    digital_signature_enabled: true,
    digital_signature_default_framework: "EU-eIDAS",
    digital_signature_require_otp: false,
    digital_signature_seal_pdfs: true,
    digital_signature_tsa_url: "",
  });
  const [dsSaving, setDsSaving] = useState(false);
  const [hasOpP12, setHasOpP12] = useState(false);
  const [opP12Info, setOpP12Info] = useState(null);
  const [p12File, setP12File] = useState(null);
  const [p12Passphrase, setP12Passphrase] = useState("");
  const [p12Busy, setP12Busy] = useState(false);
  const opP12InputRef = useRef(null);

  // Expandable SHA-256 rows + copy feedback
  const [expandedShaIds, setExpandedShaIds] = useState({});
  const [copiedKey, setCopiedKey] = useState("");

  // Reject note modal state
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectNote, setRejectNote] = useState("");

  const bodyRef = useRef(null);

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

  const loadOpSignaturePreview = useCallback(async (exists) => {
    if (!exists) {
      setOpSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/v1/admin/contracts/operator-signature?t=${Date.now()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const nextUrl = URL.createObjectURL(blob);
      setOpSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch {
      // ignore preview fetch error
    }
  }, []);

  useEffect(() => {
    return () => {
      setOpSigPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
    };
  }, []);

  const applyDsConfigResponse = useCallback((dsRes) => {
    if (!dsRes || typeof dsRes !== "object") return;
    const src = dsRes.config && typeof dsRes.config === "object" ? dsRes.config : dsRes;
    setDsConfig((prev) => ({
      digital_signature_enabled:
        src.digital_signature_enabled !== undefined ? Boolean(src.digital_signature_enabled) : prev.digital_signature_enabled,
      digital_signature_default_framework:
        src.digital_signature_default_framework || prev.digital_signature_default_framework,
      digital_signature_require_otp:
        src.digital_signature_require_otp !== undefined
          ? Boolean(src.digital_signature_require_otp)
          : prev.digital_signature_require_otp,
      digital_signature_seal_pdfs:
        src.digital_signature_seal_pdfs !== undefined
          ? Boolean(src.digital_signature_seal_pdfs)
          : prev.digital_signature_seal_pdfs,
      digital_signature_tsa_url:
        src.digital_signature_tsa_url !== undefined ? String(src.digital_signature_tsa_url || "") : prev.digital_signature_tsa_url,
    }));

    const certRaw = dsRes.operator_p12_info || dsRes.operator_p12 || dsRes.cert_info || src.operator_p12_info || null;
    const parsedCert = normalizeCertInfo(certRaw);
    const hasCert =
      dsRes.has_operator_p12 !== undefined
        ? Boolean(dsRes.has_operator_p12)
        : dsRes.operator_p12_configured !== undefined
        ? Boolean(dsRes.operator_p12_configured)
        : Boolean(parsedCert);
    setHasOpP12(hasCert);
    setOpP12Info(hasCert ? parsedCert : null);
  }, []);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [cfgSettled, subSettled, dsSettled] = await Promise.allSettled([
          apiGet("/admin/contracts/config"),
          apiGet("/admin/contracts/submissions"),
          apiGet("/admin/contracts/digital-signature/config"),
        ]);

        if (cfgSettled.status === "rejected") throw cfgSettled.reason;
        const cfgRes = cfgSettled.value;
        const subRes = subSettled.status === "fulfilled" ? subSettled.value : { submissions: [] };

        if (cfgRes?.config) {
          setConfig((prev) => ({ ...prev, ...cfgRes.config }));
        }
        setMissingIxpFields(Array.isArray(cfgRes?.missing_ixp_fields) ? cfgRes.missing_ixp_fields : []);
        setVariables(Array.isArray(cfgRes?.variables) ? cfgRes.variables : []);
        setSubmissions(Array.isArray(subRes?.submissions) ? subRes.submissions : []);
        const sigExists = Boolean(cfgRes?.has_operator_signature);
        setHasOpSig(sigExists);
        setOpSigUpdatedAt(cfgRes?.operator_signature_updated_at || "");
        loadOpSignaturePreview(sigExists);

        if (dsSettled.status === "fulfilled" && dsSettled.value) {
          applyDsConfigResponse(dsSettled.value);
        }
      } catch (err) {
        toast({ icon: "error", title: "Load Failed", text: err.message });
      } finally {
        setLoading(false);
      }
    },
    [toast, loadOpSignaturePreview, applyDsConfigResponse]
  );

  const handleUploadOpSignature = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingSig(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = getAuthToken();
      const res = await fetch("/api/v1/admin/contracts/operator-signature", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Upload failed (HTTP ${res.status})`);
      toast({
        icon: "success",
        title: "Operator Signature Uploaded",
        text: "Your private PNG signature will be embedded in your exchange's Interconnection Agreement and LOA PDFs.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Signature Upload Failed", text: err.message });
    } finally {
      setUploadingSig(false);
    }
  };

  const handleDeleteOpSignature = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Remove Operator Signature?",
      text: "Generated Interconnection Agreements and LOAs will revert to a blank operator signature line.",
      confirmText: "Remove Signature",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setUploadingSig(true);
    try {
      await apiSend("/admin/contracts/operator-signature", "DELETE");
      toast({
        icon: "success",
        title: "Operator Signature Removed",
        text: "Generated PDFs will now use a blank operator signature line.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Remove Failed", text: err.message });
    } finally {
      setUploadingSig(false);
    }
  };

  // Digital Signature & PKI Studio handlers
  const updateDsField = (key, value) => {
    setDsConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleSaveDsConfig = async (e) => {
    if (e) e.preventDefault();
    setDsSaving(true);
    try {
      const res = await apiSend("/admin/contracts/digital-signature/config", "PUT", {
        digital_signature_enabled: Boolean(dsConfig.digital_signature_enabled),
        digital_signature_default_framework: dsConfig.digital_signature_default_framework,
        digital_signature_require_otp: Boolean(dsConfig.digital_signature_require_otp),
        digital_signature_seal_pdfs: Boolean(dsConfig.digital_signature_seal_pdfs),
        digital_signature_tsa_url: (dsConfig.digital_signature_tsa_url || "").trim(),
      });
      if (res) applyDsConfigResponse(res);
      toast({
        icon: "success",
        title: "Digital Signature Settings Saved",
        text: "EU eIDAS / Türkiye 5070 signing policy, OTP rules, and PAdES sealing settings updated.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Save Failed", text: err.message });
    } finally {
      setDsSaving(false);
    }
  };

  const handleOpP12FileChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setP12File(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".p12") && !lower.endsWith(".pfx")) {
      toast({ icon: "warning", title: "Invalid Certificate File", text: "Select a valid .p12 or .pfx PKCS#12 file." });
      e.target.value = "";
      setP12File(null);
      return;
    }
    setP12File(file);
  };

  const handleUploadOpP12 = async (e) => {
    e.preventDefault();
    if (!p12File) {
      toast({ icon: "warning", title: "No Certificate Selected", text: "Choose your Exchange Operator .p12 or .pfx file first." });
      return;
    }
    setP12Busy(true);
    try {
      const fd = new FormData();
      fd.append("file", p12File);
      fd.append("passphrase", p12Passphrase);
      const token = getAuthToken();
      const res = await fetch("/api/v1/admin/contracts/digital-signature/operator-p12", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || `Certificate upload failed (HTTP ${res.status})`);

      setP12File(null);
      setP12Passphrase("");
      if (opP12InputRef.current) opP12InputRef.current.value = "";

      const parsed = normalizeCertInfo(body?.cert_info || body?.operator_p12_info || body?.operator_p12);
      if (parsed) {
        setHasOpP12(true);
        setOpP12Info(parsed);
      }

      toast({
        icon: "success",
        title: "Operator X.509 Certificate Configured",
        text: "Your corporate PKCS#12 certificate is now active for PAdES PDF sealing.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Certificate Upload Failed", text: err.message });
    } finally {
      setP12Busy(false);
    }
  };

  const handleDeleteOpP12 = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Remove Corporate X.509 Certificate?",
      text: "PAdES PDF sealing will fall back to your private instance-local auto-generated sealing certificate until a new corporate .p12 is uploaded.",
      confirmText: "Remove Certificate",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setP12Busy(true);
    try {
      await apiSend("/admin/contracts/digital-signature/operator-p12", "DELETE");
      setHasOpP12(false);
      setOpP12Info(null);
      toast({
        icon: "success",
        title: "Corporate Certificate Removed",
        text: "Instance-local sealing certificate will be used for PAdES sealing.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Remove Failed", text: err.message });
    } finally {
      setP12Busy(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const updateField = (key, value) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleInsertVariable = (rawKey) => {
    const token = rawKey.startsWith("{") && rawKey.endsWith("}") ? rawKey : `{${rawKey}}`;
    const el = bodyRef.current;
    const current = config.contract_body || "";

    if (el && typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const nextValue = current.slice(0, start) + token + current.slice(end);
      updateField("contract_body", nextValue);
      requestAnimationFrame(() => {
        el.focus();
        const cursor = start + token.length;
        el.setSelectionRange(cursor, cursor);
      });
    } else {
      const sep = current && !current.endsWith(" ") && !current.endsWith("\n") ? " " : "";
      updateField("contract_body", current + sep + token);
    }
  };

  const handleSaveConfig = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      await apiSend("/admin/contracts/config", "PUT", config);
      toast({
        icon: "success",
        title: "Contract Configuration Saved",
        text: "Agreement settings, legal entity metadata, and PDF template updated.",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Save Failed", text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleViewSignedPdf = async (sub) => {
    setViewingId(sub.id);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/v1/contracts/submission/${sub.id}/pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Failed to fetch PDF (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, "_blank", "noopener,noreferrer");
      if (!win) {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = sub.signed_pdf_filename || `signed-AS${sub.asn}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      swal({ icon: "error", title: "Unable to Open PDF", text: err.message });
    } finally {
      setViewingId(null);
    }
  };

  const handleApproveAndActivate = async (sub) => {
    const ok = await swal({
      icon: "info",
      title: `Approve AS${sub.asn} Agreement?`,
      text: `This will approve submission #${sub.id} for ${sub.company_name || sub.full_name || sub.email} and automatically set their IX member port to ACTIVE.`,
      confirmText: "Approve & Activate Port",
      cancelText: "Cancel",
    });
    if (!ok) return;

    setBusySubId(sub.id);
    try {
      const res = await apiSend(`/admin/contracts/submissions/${sub.id}/review`, "POST", {
        decision: "approve",
        note: "",
        activate_member_port: true,
      });
      toast({
        icon: "success",
        title: `AS${sub.asn} Approved`,
        text: res?.port_activated
          ? "Agreement approved and IX member port activated."
          : "Agreement approved (no matching pending member port row required activation).",
      });
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Approval Failed", text: err.message });
    } finally {
      setBusySubId(null);
    }
  };

  const openRejectModal = (sub) => {
    setRejectTarget(sub);
    setRejectNote(sub.reviewer_note || "");
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusySubId(rejectTarget.id);
    try {
      await apiSend(`/admin/contracts/submissions/${rejectTarget.id}/review`, "POST", {
        decision: "reject",
        note: rejectNote.trim(),
        activate_member_port: false,
      });
      toast({
        icon: "warning",
        title: `AS${rejectTarget.asn} Rejected`,
        text: "The member can view your reviewer note and upload a corrected PDF.",
      });
      setRejectTarget(null);
      setRejectNote("");
      await loadAll(true);
    } catch (err) {
      swal({ icon: "error", title: "Rejection Failed", text: err.message });
    } finally {
      setBusySubId(null);
    }
  };

  const pendingCount = submissions.filter((s) => s.status === "pending").length;
  const approvedCount = submissions.filter((s) => s.status === "approved").length;
  const rejectedCount = submissions.filter((s) => s.status === "rejected").length;

  const filteredSubmissions = useMemo(() => {
    const byStatus = statusFilter === "all" ? submissions : submissions.filter((s) => s.status === statusFilter);
    const ql = subSearch.trim().toLowerCase();
    if (!ql) return byStatus;
    return byStatus.filter((sub) => {
      const sigMeta = extractAdminSubmissionSigMeta(sub);
      return (
        String(sub.company_name || "").toLowerCase().includes(ql) ||
        String(sub.full_name || "").toLowerCase().includes(ql) ||
        String(sub.email || "").toLowerCase().includes(ql) ||
        `as${sub.asn || ""}`.includes(ql) ||
        String(sub.asn || "").includes(ql) ||
        String(sub.status || "").toLowerCase().includes(ql) ||
        String(sub.reviewer_note || "").toLowerCase().includes(ql) ||
        String(sub.id || "").includes(ql) ||
        String(sigMeta.signatureUid || "").toLowerCase().includes(ql) ||
        String(sigMeta.legalFramework || "").toLowerCase().includes(ql) ||
        String(sigMeta.signerCn || "").toLowerCase().includes(ql) ||
        String(sigMeta.issuerCn || "").toLowerCase().includes(ql) ||
        String(sigMeta.sha256 || "").toLowerCase().includes(ql)
      );
    });
  }, [submissions, statusFilter, subSearch]);

  const pagedSubmissions = useMemo(() => {
    const start = (subPage - 1) * subPageSize;
    return filteredSubmissions.slice(start, start + subPageSize);
  }, [filteredSubmissions, subPage, subPageSize]);

  return (
    <div className="space-y-6 text-xs min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileSignature className="h-5 w-5 text-emerald-600 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">Interconnection Agreements &amp; Contract Studio</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <Scale className="h-3 w-3" /> EU eIDAS &amp; TR 5070 PKI
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Configure mandatory signing rules, legal entity details, dynamic PDF templates, cryptographic PAdES PKI settings, and review member-signed contracts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Configuration
          </button>
        </div>
      </div>

      {/* Warning Banner if missing_ixp_fields is non-empty */}
      {missingIxpFields.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg border border-amber-200 bg-white flex items-center justify-center shrink-0 text-amber-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="font-bold text-amber-900 text-sm">
              Exchange Legal Entity Information Incomplete
            </div>
            <p className="text-amber-800 leading-relaxed">
              Generated Interconnection Agreement PDFs will contain placeholder values until all required Exchange Operator legal fields are completed and saved below:
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {missingIxpFields.map((field) => (
                <span
                  key={field}
                  className="inline-flex items-center rounded-md border border-amber-300 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                >
                  {IXP_FIELD_LABELS[field] || field}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Configuration Form */}
      <form onSubmit={handleSaveConfig} className="space-y-6">
        {/* Top Policy & PDF Style Section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Master Switcher */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <h2 className="font-bold text-sm text-slate-900">
                    Require Signed Interconnection Agreement for ASN Port Activation
                  </h2>
                </div>
                <p className="text-slate-500 leading-relaxed">
                  When enabled, members must sign or upload an approved Interconnection Agreement before their peering port is activated on the shared fabric.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(config.contract_required)}
                onClick={() => updateField("contract_required", !config.contract_required)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                  config.contract_required ? "bg-emerald-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    config.contract_required ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between text-[11px]">
              <span className="text-slate-600">Current Enforcement Status</span>
              <span
                className={`font-bold ${
                  config.contract_required ? "text-emerald-700" : "text-slate-600"
                }`}
              >
                {config.contract_required ? "MANDATORY FOR ACTIVATION" : "OPTIONAL / ADVISORY"}
              </span>
            </div>
          </div>

          {/* PDF Style Selector */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-600 shrink-0" />
              <h2 className="font-bold text-sm text-slate-900">Agreement PDF Visual Style</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors flex items-start gap-2.5 ${
                  config.contract_pdf_style === "theme"
                    ? "border-emerald-300 bg-emerald-50/70"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="contract_pdf_style"
                  value="theme"
                  checked={config.contract_pdf_style === "theme"}
                  onChange={() => updateField("contract_pdf_style", "theme")}
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">Theme-Matched Corporate PDF</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Modern sans-serif typography, emerald accent headings, header bar &amp; dual logos.
                  </p>
                </div>
              </label>

              <label
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors flex items-start gap-2.5 ${
                  config.contract_pdf_style === "classic"
                    ? "border-sky-300 bg-sky-50/70"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="contract_pdf_style"
                  value="classic"
                  checked={config.contract_pdf_style === "classic"}
                  onChange={() => updateField("contract_pdf_style", "classic")}
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">Classic Minimal Legal PDF</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Traditional Times-Roman serif layout with monochrome legal hierarchy.
                  </p>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Exchange Legal Entity & Signatory Form */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building2 className="h-4 w-4 text-sky-600 shrink-0" />
            <div>
              <h2 className="font-bold text-sm text-slate-900">Exchange Legal Entity &amp; Authorized Signatory</h2>
              <p className="text-[11px] text-slate-500">
                Automatically injected into the agreement clauses and Annex A countersignature block.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label htmlFor="ixp_legal_name" className="block font-semibold text-slate-700">
                Exchange Legal Name <span className="text-red-600">*</span>
              </label>
              <input
                id="ixp_legal_name"
                type="text"
                value={config.ixp_legal_name}
                onChange={(e) => updateField("ixp_legal_name", e.target.value)}
                placeholder="e.g. OpenIX Internet Exchange Foundation"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ixp_tax_id" className="block font-semibold text-slate-700">
                Tax / Company Registration ID <span className="text-red-600">*</span>
              </label>
              <input
                id="ixp_tax_id"
                type="text"
                value={config.ixp_tax_id}
                onChange={(e) => updateField("ixp_tax_id", e.target.value)}
                placeholder="e.g. EU-VAT-123456789"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ixp_jurisdiction" className="block font-semibold text-slate-700">
                Governing Law / Jurisdiction
              </label>
              <input
                id="ixp_jurisdiction"
                type="text"
                value={config.ixp_jurisdiction}
                onChange={(e) => updateField("ixp_jurisdiction", e.target.value)}
                placeholder="e.g. The Netherlands / European Union"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1 md:col-span-2 lg:col-span-3">
              <label htmlFor="ixp_registered_address" className="block font-semibold text-slate-700">
                Registered Legal Address <span className="text-red-600">*</span>
              </label>
              <input
                id="ixp_registered_address"
                type="text"
                value={config.ixp_registered_address}
                onChange={(e) => updateField("ixp_registered_address", e.target.value)}
                placeholder="Street, Suite, Postal Code, City, Country"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ixp_signatory_name" className="block font-semibold text-slate-700">
                Authorized Signatory Name <span className="text-red-600">*</span>
              </label>
              <input
                id="ixp_signatory_name"
                type="text"
                value={config.ixp_signatory_name}
                onChange={(e) => updateField("ixp_signatory_name", e.target.value)}
                placeholder="Full legal name of representative"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1 md:col-span-1 lg:col-span-2">
              <label htmlFor="ixp_signatory_title" className="block font-semibold text-slate-700">
                Signatory Title
              </label>
              <input
                id="ixp_signatory_title"
                type="text"
                value={config.ixp_signatory_title}
                onChange={(e) => updateField("ixp_signatory_title", e.target.value)}
                placeholder="e.g. Managing Director / Head of Operations"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Self-Uploaded Exchange Operator PNG Signature (Private Per Instance) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <FileSignature className="h-4 w-4 text-emerald-600 shrink-0" />
                <span className="font-bold text-slate-900">Exchange Operator Signature (Self-Uploaded Transparent PNG)</span>
                {hasOpSig ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    Active on PDFs
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    Not Uploaded
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Each exchange operator uploads their own transparent PNG signature here (stored privately on your own server volume, never bundled in OpenIX). When uploaded, it is embedded in your operator countersignature block on Agreement and LOA PDFs.
              </p>
              {hasOpSig && opSigUpdatedAt && (
                <div className="text-[10px] font-mono text-slate-400" data-no-translate="1">
                  Updated: {opSigUpdatedAt}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {hasOpSig && opSigPreviewUrl && (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm logo-preview-light" style={{ backgroundColor: "#ffffff" }}>
                  <img
                    src={opSigPreviewUrl}
                    alt="Operator Signature"
                    className="h-10 max-w-[140px] object-contain"
                  />
                </div>
              )}
              <input
                ref={sigInputRef}
                type="file"
                accept="image/png"
                onChange={handleUploadOpSignature}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => sigInputRef.current?.click()}
                disabled={uploadingSig}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {uploadingSig ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 text-sky-600" />}
                {hasOpSig ? "Replace PNG" : "Upload PNG Signature"}
              </button>
              {hasOpSig && (
                <button
                  type="button"
                  onClick={handleDeleteOpSignature}
                  disabled={uploadingSig}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Contract Template Editor */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-emerald-600 shrink-0" />
              <div>
                <h2 className="font-bold text-sm text-slate-900">Contract Template Editor</h2>
                <p className="text-[11px] text-slate-500">
                  Customize clauses and click any variable pill below to insert dynamic placeholders at the cursor position.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="contract_title" className="block font-semibold text-slate-700">
                Document Title
              </label>
              <input
                id="contract_title"
                type="text"
                value={config.contract_title}
                onChange={(e) => updateField("contract_title", e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="contract_subtitle" className="block font-semibold text-slate-700">
                Document Subtitle
              </label>
              <input
                id="contract_subtitle"
                type="text"
                value={config.contract_subtitle}
                onChange={(e) => updateField("contract_subtitle", e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Clickable Variable Pills */}
          {variables.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Insert Dynamic Variable (click to insert into template)
              </div>
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {variables.map((v) => {
                  const keyStr = v.key || "";
                  return (
                    <button
                      key={keyStr}
                      type="button"
                      onClick={() => handleInsertVariable(keyStr)}
                      title={`Insert ${keyStr} (${v.label})`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 transition-colors"
                    >
                      <Plus className="h-3 w-3 text-emerald-600 shrink-0" />
                      <span className="font-mono font-semibold" data-no-translate="1">
                        {keyStr}
                      </span>
                      <span className="text-slate-400 hidden sm:inline">· {v.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Body Textarea */}
          <div className="space-y-1.5">
            <label htmlFor="contract_body" className="block font-semibold text-slate-700">
              Agreement Clauses Body
            </label>
            <textarea
              ref={bodyRef}
              id="contract_body"
              rows={16}
              value={config.contract_body}
              onChange={(e) => updateField("contract_body", e.target.value)}
              placeholder="Write numbered agreement clauses (e.g., '1. Purpose and Parties'). Annex A is appended automatically."
              className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-xs font-mono leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Lines beginning with a clause number (e.g. &quot;1. Purpose and Parties&quot;) are styled automatically as section headers.</span>
              <span>Annex A (Parties, Technical Parameters &amp; Dual Signatures) is appended automatically on a new page.</span>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving || loading}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving Configuration..." : "Save Configuration"}
            </button>
          </div>
        </div>
      </form>

      {/* ================= EU eIDAS & TÜRKİYE 5070 DIGITAL SIGNATURE & PKI STUDIO ================= */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-lg border border-indigo-200 bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-sm text-slate-900">
                  EU eIDAS &amp; Türkiye 5070 Digital Signature &amp; PKI Studio
                </h2>
                {dsConfig.digital_signature_enabled ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <ShieldCheck className="h-3 w-3" /> Active
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    Disabled
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Configure cryptographic ISO 32000-2 PAdES PDF sealing, EU eIDAS / Türkiye Law No. 5070 defaults, Email OTP requirements, RFC 3161 TSA timestamping, and your Exchange Operator X.509 signing certificate.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveDsConfig}
            disabled={dsSaving || loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 shrink-0"
          >
            {dsSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {dsSaving ? "Saving..." : "Save Digital Signature Settings"}
          </button>
        </div>

        {/* 3 Toggle Switchers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[
            {
              key: "digital_signature_enabled",
              title: "Enable Digital Signing",
              desc: "Allow members to execute agreements via EU eIDAS / TR 5070 browser e-sign & PKCS#12 .p12 signing.",
              Icon: ShieldCheck,
              iconColor: "text-emerald-600",
            },
            {
              key: "digital_signature_seal_pdfs",
              title: "Cryptographic PAdES PDF Sealing",
              desc: "Embed ISO 32000-2 CMS/PKCS#7 PAdES seals with SHA-256 tamper detection on signed PDFs.",
              Icon: Lock,
              iconColor: "text-indigo-600",
            },
            {
              key: "digital_signature_require_otp",
              title: "Require Email OTP for Browser E-Sign",
              desc: "Mandate a 6-digit email verification code before accepting drawn or typed browser signatures.",
              Icon: KeyRound,
              iconColor: "text-sky-600",
            },
          ].map(({ key, title, desc, Icon, iconColor }) => {
            const checked = Boolean(dsConfig[key]);
            return (
              <div
                key={key}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <Icon className={`h-4 w-4 ${iconColor} shrink-0 mt-0.5`} />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 leading-snug">{title}</div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() => updateDsField(key, !checked)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                      checked ? "bg-emerald-600" : "bg-slate-300"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        checked ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider">
                  <span className={checked ? "text-emerald-700" : "text-slate-500"}>
                    {checked ? "ENABLED" : "DISABLED"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Default Framework & RFC 3161 TSA URL */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="ds-default-framework" className="block font-semibold text-slate-700">
              Default Legal Framework
            </label>
            <select
              id="ds-default-framework"
              value={dsConfig.digital_signature_default_framework}
              onChange={(e) => updateDsField("digital_signature_default_framework", e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-sky-500 focus:outline-none"
            >
              {FRAMEWORK_OPTIONS.map((fw) => (
                <option key={fw.id} value={fw.id}>
                  {fw.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500">
              Pre-selected jurisdiction framework in the Member Contracts Portal.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="ds-tsa-url" className="block font-semibold text-slate-700">
              Optional RFC 3161 Timestamp Authority (TSA) URL
            </label>
            <input
              id="ds-tsa-url"
              type="url"
              value={dsConfig.digital_signature_tsa_url}
              onChange={(e) => updateDsField("digital_signature_tsa_url", e.target.value)}
              placeholder="e.g. https://freetsa.org/tsr or DigiCert / Kamu SM TSA endpoint"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-sky-500 focus:outline-none"
              data-no-translate="1"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Attaches trusted RFC 3161 cryptographic timestamps to sealed PDFs when reachable.</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateDsField("digital_signature_tsa_url", "https://freetsa.org/tsr")}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 hover:border-sky-300 hover:text-sky-700"
                >
                  FreeTSA
                </button>
                <button
                  type="button"
                  onClick={() => updateDsField("digital_signature_tsa_url", "http://timestamp.digicert.com")}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 hover:border-sky-300 hover:text-sky-700"
                >
                  DigiCert
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Exchange Operator X.509 Signing Certificate (.p12 / .pfx) Panel */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <FileKey2 className="h-4 w-4 text-indigo-600 shrink-0" />
                <h3 className="font-bold text-slate-900">
                  Exchange Operator X.509 Signing Certificate (<span className="font-mono">.p12</span> / <span className="font-mono">.pfx</span>)
                </h3>
                {hasOpP12 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Corporate X.509 Active
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                    Instance-Local Fallback Cert
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Zero bundled certificates — OpenIX ships with no embedded private keys. Upload your Exchange&apos;s own corporate QTSP, BTK ESHS, or enterprise PKCS#12 certificate to seal agreements under your organization&apos;s PKI identity. If no corporate <span className="font-mono">.p12</span> is uploaded, PAdES sealing automatically falls back to a private instance-local sealing certificate generated on your own volume.
              </p>
            </div>

            {hasOpP12 && (
              <button
                type="button"
                onClick={handleDeleteOpP12}
                disabled={p12Busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 shrink-0"
              >
                {p12Busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                Remove Certificate
              </button>
            )}
          </div>

          {/* Parsed Corporate Certificate Details */}
          {hasOpP12 && opP12Info && (
            <div className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-bold text-slate-900 truncate" data-no-translate="1">
                    {opP12Info.subjectCn || "Configured Exchange X.509 Certificate"}
                  </span>
                </div>
                {opP12Info.recognizedTsp ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    <Award className="h-3 w-3" /> Recognized QTSP / BTK: {opP12Info.recognizedTsp}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    Corporate / Private CA
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Subject Organization</div>
                  <div className="font-semibold text-slate-800 truncate mt-0.5" data-no-translate="1">
                    {opP12Info.subjectOrg || "—"}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Issuer CA</div>
                  <div className="font-mono text-slate-800 truncate mt-0.5" title={opP12Info.issuerCn} data-no-translate="1">
                    {opP12Info.issuerCn || "—"}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Serial Number</div>
                  <div className="font-mono text-slate-800 truncate mt-0.5" title={opP12Info.serialHex} data-no-translate="1">
                    {opP12Info.serialHex || "—"}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Validity Window</div>
                  <div className="font-mono text-slate-800 truncate mt-0.5" data-no-translate="1">
                    {opP12Info.notBefore || "—"} → {opP12Info.notAfter || "—"}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Upload / Replace Operator .p12 Form */}
          <form onSubmit={handleUploadOpP12} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 space-y-1">
              <label htmlFor="op-p12-file" className="block text-[11px] font-semibold text-slate-700">
                PKCS#12 Certificate File (<span className="font-mono">.p12</span> / <span className="font-mono">.pfx</span>)
              </label>
              <input
                ref={opP12InputRef}
                id="op-p12-file"
                type="file"
                accept=".p12,.pfx,application/x-pkcs12"
                onChange={handleOpP12FileChange}
                disabled={p12Busy}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 file:mr-2.5 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-[11px] file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
              />
            </div>

            <div className="md:col-span-4 space-y-1">
              <label htmlFor="op-p12-pass" className="block text-[11px] font-semibold text-slate-700">
                Certificate Passphrase
              </label>
              <PasswordInput
                id="op-p12-pass"
                value={p12Passphrase}
                onChange={(e) => setP12Passphrase(e.target.value)}
                placeholder="Enter .p12 passphrase"
                autoComplete="new-password"
                disabled={p12Busy}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={p12Busy || !p12File}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {p12Busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {hasOpP12 ? "Replace .p12 Cert" : "Upload .p12 Cert"}
              </button>
            </div>
          </form>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handleSaveDsConfig}
            disabled={dsSaving || loading}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {dsSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {dsSaving ? "Saving Digital Signature Settings..." : "Save Digital Signature Settings"}
          </button>
        </div>
      </div>

      {/* Submissions Review Queue */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSignature className="h-4 w-4 text-sky-600" />
            <h2 className="font-bold text-sm text-slate-900">Signed Submissions Review Queue</h2>
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                {pendingCount} Pending
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: "all", label: `All (${submissions.length})` },
              { id: "pending", label: `Pending (${pendingCount})` },
              { id: "approved", label: `Approved (${approvedCount})` },
              { id: "rejected", label: `Rejected (${rejectedCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setSubPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  statusFilter === tab.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {!loading && (
          <div className="border-b border-slate-200 px-4">
            <PaginationBar
              total={filteredSubmissions.length}
              page={subPage}
              pageSize={subPageSize}
              onPageChange={setSubPage}
              onPageSizeChange={setSubPageSize}
              search={subSearch}
              onSearchChange={setSubSearch}
              searchPlaceholder="Search member, ASN, signer CN, signature UID, or SHA-256..."
            />
          </div>
        )}

        {loading ? (
          <div className="p-10 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading review queue...
          </div>
        ) : filteredSubmissions.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <FileText className="h-7 w-7 text-slate-400 mx-auto" />
            <div className="font-semibold text-slate-700">No Contract Submissions Found</div>
            <p className="text-[11px] text-slate-500">
              {statusFilter === "all"
                ? "Signed Interconnection Agreements uploaded by members will appear here for review."
                : `No submissions with status "${statusFilter}".`}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[960px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Member / Organization</th>
                  <th className="px-4 py-3">ASN</th>
                  <th className="px-4 py-3">Digital Signature &amp; PKI</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Uploaded At</th>
                  <th className="px-4 py-3 text-right">Review Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedSubmissions.map((sub) => {
                  const badge = STATUS_BADGE[sub.status] || STATUS_BADGE.pending;
                  const BadgeIcon = badge.Icon;
                  const isBusy = busySubId === sub.id;
                  const sigMeta = extractAdminSubmissionSigMeta(sub);
                  const fwBadge = formatFrameworkBadge(sigMeta.legalFramework);
                  const isShaExpanded = Boolean(expandedShaIds[sub.id]);

                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="px-4 py-3 max-w-[220px]">
                        <div className="font-bold text-slate-900 truncate">
                          {sub.company_name || sub.full_name || `User #${sub.user_id}`}
                        </div>
                        {sub.company_name && sub.full_name && (
                          <div className="text-[11px] text-slate-600 truncate">{sub.full_name}</div>
                        )}
                        <div className="text-[11px] font-mono text-slate-500 truncate" data-no-translate="1">
                          {sub.email || "—"}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900" data-no-translate="1">
                          AS{sub.asn}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400" data-no-translate="1">
                          Sub #{sub.id}
                        </div>
                      </td>

                      <td className="px-4 py-3 max-w-[300px] space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {sigMeta.padesIntact ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              <ShieldCheck className="h-3 w-3" />
                              {sigMeta.isExternalQes ? "External QES / 5070" : "PAdES Intact"}
                            </span>
                          ) : sigMeta.tampered ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                              <ShieldAlert className="h-3 w-3" /> Integrity Warning
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Wet-Ink PDF
                            </span>
                          )}

                          {fwBadge && (
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${fwBadge.cls}`}>
                              {fwBadge.label}
                            </span>
                          )}

                          {sigMeta.recognizedTsp && (
                            <span className="inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                              <Award className="h-2.5 w-2.5" /> {sigMeta.recognizedTsp}
                            </span>
                          )}
                        </div>

                        {(sigMeta.signerCn || sigMeta.issuerCn) && (
                          <div className="space-y-0.5 text-[11px] leading-tight">
                            {sigMeta.signerCn && (
                              <div className="truncate text-slate-800">
                                <span className="text-slate-400">CN:</span>{" "}
                                <span className="font-semibold font-mono" data-no-translate="1">
                                  {sigMeta.signerCn}
                                </span>
                              </div>
                            )}
                            {sigMeta.issuerCn && (
                              <div className="truncate text-slate-600">
                                <span className="text-slate-400">CA:</span>{" "}
                                <span className="font-mono" data-no-translate="1">
                                  {sigMeta.issuerCn}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {sigMeta.signatureUid && (
                          <div className="flex items-center gap-1 text-[10px] font-mono text-slate-600" data-no-translate="1">
                            <span className="text-slate-400">UID:</span>
                            <span className="truncate max-w-[180px]" title={sigMeta.signatureUid}>
                              {sigMeta.signatureUid}
                            </span>
                          </div>
                        )}

                        {sigMeta.sha256 && (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedShaIds((prev) => ({ ...prev, [sub.id]: !prev[sub.id] }))
                                }
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 hover:border-sky-300 hover:text-sky-700"
                                data-no-translate="1"
                              >
                                <span>SHA256: {sigMeta.sha256.slice(0, 12)}...</span>
                                {isShaExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => copyText(sigMeta.sha256, `adm-sha-${sub.id}`)}
                                title="Copy full SHA-256 digest"
                                className="rounded border border-slate-200 bg-white p-0.5 text-slate-500 hover:text-sky-700"
                              >
                                {copiedKey === `adm-sha-${sub.id}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                            {isShaExpanded && (
                              <div
                                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-mono text-slate-700 break-all"
                                data-no-translate="1"
                              >
                                {sigMeta.sha256}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          <BadgeIcon className="h-3 w-3" />
                          {badge.label}
                        </span>
                        {sub.reviewer_note && (
                          <div className="text-[11px] text-slate-500 mt-1 max-w-[200px] break-words">
                            Note: {sub.reviewer_note}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px]" data-no-translate="1">
                        <div className="text-slate-700">{sub.created_at || "—"}</div>
                        {sub.approved_at && (
                          <div className="text-[10px] text-emerald-700 mt-0.5">
                            Approved: {sub.approved_at}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleViewSignedPdf(sub)}
                            disabled={viewingId === sub.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {viewingId === sub.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="h-3.5 w-3.5 text-sky-600" />
                            )}
                            View Signed PDF
                          </button>

                          <button
                            type="button"
                            onClick={() => handleApproveAndActivate(sub)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Approve &amp; Activate IX Port
                          </button>

                          <button
                            type="button"
                            onClick={() => openRejectModal(sub)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reject Note Modal */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setRejectTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
        >
          <form
            onSubmit={handleConfirmReject}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Reject Signed Agreement (AS{rejectTarget.asn})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Provide a clear reason so the member knows what to fix before re-uploading.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reject-note-input" className="block font-semibold text-slate-700">
                Reviewer Note
              </label>
              <textarea
                id="reject-note-input"
                rows={4}
                autoFocus
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="e.g. Signature missing on Annex A, or company tax ID does not match corporate registration."
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busySubId === rejectTarget.id}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busySubId === rejectTarget.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
