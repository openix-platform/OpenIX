import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileSignature,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Save,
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

  // Reject note modal state
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectNote, setRejectNote] = useState("");

  const bodyRef = useRef(null);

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

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [cfgRes, subRes] = await Promise.all([
          apiGet("/admin/contracts/config"),
          apiGet("/admin/contracts/submissions"),
        ]);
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
      } catch (err) {
        toast({ icon: "error", title: "Load Failed", text: err.message });
      } finally {
        setLoading(false);
      }
    },
    [toast, loadOpSignaturePreview]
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
    return byStatus.filter((sub) =>
      String(sub.company_name || "").toLowerCase().includes(ql) ||
      String(sub.full_name || "").toLowerCase().includes(ql) ||
      String(sub.email || "").toLowerCase().includes(ql) ||
      `as${sub.asn || ""}`.includes(ql) ||
      String(sub.asn || "").includes(ql) ||
      String(sub.status || "").toLowerCase().includes(ql) ||
      String(sub.reviewer_note || "").toLowerCase().includes(ql) ||
      String(sub.id || "").includes(ql)
    );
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
          <div className="flex items-center gap-2">
            <FileSignature className="h-5 w-5 text-emerald-600 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">Interconnection Agreements &amp; Contract Studio</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Configure mandatory signing rules, legal entity details, dynamic PDF templates, and review member-signed contracts.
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
                  When enabled, members must download, sign, and upload an approved Interconnection Agreement before their peering port is activated on the shared fabric.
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
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-sm" style={{ backgroundColor: "#ffffff" }}>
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
              searchPlaceholder="Search member, email, or ASN..."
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
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Member / Organization</th>
                  <th className="px-4 py-3">ASN</th>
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
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 max-w-[240px]">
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

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          <BadgeIcon className="h-3 w-3" />
                          {badge.label}
                        </span>
                        {sub.reviewer_note && (
                          <div className="text-[11px] text-slate-500 mt-1 max-w-[220px] break-words">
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
