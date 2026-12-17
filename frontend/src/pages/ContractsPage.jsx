import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  FileSignature,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";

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

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
  });
  const [selectedAsn, setSelectedAsn] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [esignSubmitting, setEsignSubmitting] = useState(false);
  const [memberSigBusy, setMemberSigBusy] = useState(false);
  const [memberSigPreviewUrl, setMemberSigPreviewUrl] = useState("");
  const [downloadingId, setDownloadingId] = useState(null);
  const [subSearch, setSubSearch] = useState("");
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);
  const fileInputRef = useRef(null);
  const memberSigInputRef = useRef(null);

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
        const res = await apiGet("/contracts/status");
        const asns = Array.isArray(res?.asns) ? res.asns : [];
        const hasMemSig = Boolean(res?.has_member_signature);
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
        });
        loadMemberSigPreview(hasMemSig);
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

  const handleESignSubmit = async () => {
    const asnNum = Number(String(selectedAsn).replace(/[^0-9]/g, ""));
    if (!asnNum || asnNum < 1) {
      toast({ icon: "warning", title: "Select an ASN", text: "Please select a valid ASN first." });
      return;
    }
    const ok = await swal({
      icon: "info",
      title: `E-Sign & Submit AS${asnNum} Agreement?`,
      text: "This will generate the Interconnection Agreement countersigned with your uploaded ISP signature PNG and queue it for Exchange NOC approval.",
      confirmText: "E-Sign & Submit",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setEsignSubmitting(true);
    try {
      await apiSend("/contracts/submit-with-signature", "POST", { asn: asnNum });
      toast({
        icon: "success",
        title: "Signed Agreement Submitted",
        text: `Your e-signed Interconnection Agreement for AS${asnNum} is queued for exchange review.`,
      });
      await loadStatus(true);
    } catch (err) {
      swal({ icon: "error", title: "Submission Failed", text: err.message });
    } finally {
      setEsignSubmitting(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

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
        // Fallback to direct download if browser blocks popups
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

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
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
    return data.submissions.filter((sub) =>
      `as${sub.asn || ""}`.includes(ql) ||
      String(sub.asn || "").includes(ql) ||
      String(sub.status || "").toLowerCase().includes(ql) ||
      String(sub.reviewer_note || "").toLowerCase().includes(ql) ||
      String(sub.id || "").includes(ql) ||
      String(sub.signed_pdf_filename || "").toLowerCase().includes(ql)
    );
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
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Generate your auto-filled <span className="font-semibold text-slate-700">{data.contract_title}</span>, sign it, and upload the countersigned PDF for NOC verification.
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
                Some details used to auto-populate your agreement are currently missing. Please update your company legal name, registered address, authorized signatory, and corporate logo in your profile before downloading the PDF.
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

      {/* Main 2-Step Workflow Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Step 1: Select ASN & Preview/Download Auto-Filled PDF */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5 min-w-0">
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
                Click below to render the latest auto-filled PDF (including Annex A party details and dual signature blocks). Upload your own ISP signature PNG below for digital signing, or print, wet-sign, and upload the PDF in Step 2.
              </p>
            </div>

            {/* Participant ISP Self-Uploaded Signature (Private to Logged-In Account) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSignature className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-bold text-slate-900">Your Authorized ISP Signature (Optional Transparent PNG)</span>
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
                Stored strictly private to your account. Upload your own transparent PNG signature to automatically populate the Participant signature block on your generated Agreement PDF.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {data.has_member_signature && memberSigPreviewUrl && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 shadow-sm" style={{ backgroundColor: "#ffffff" }}>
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
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {previewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
              Preview &amp; Download Auto-Filled PDF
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

        {/* Step 2: Upload Signed PDF */}
        <form
          onSubmit={handleSubmitSignedPdf}
          className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5 min-w-0"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <div className="min-w-0">
                  <h2 className="font-bold text-sm text-slate-900 truncate">Upload Signed Agreement PDF</h2>
                  <p className="text-[11px] text-slate-500">PDF document up to 15 MB with authorized signature</p>
                </div>
              </div>
              <FileCheck2 className="h-4 w-4 text-slate-400 shrink-0" />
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
                      Ready to submit · {formatFileSize(selectedFile.size)}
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
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center justify-between gap-2">
              <span>Filing Target ASN</span>
              <span className="font-mono font-bold text-slate-900" data-no-translate="1">
                {selectedAsn ? `AS${selectedAsn}` : "Not selected"}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {data.has_member_signature && (
              <button
                type="button"
                onClick={handleESignSubmit}
                disabled={esignSubmitting || !selectedAsn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {esignSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSignature className="h-4 w-4" />}
                {esignSubmitting ? "Submitting E-Signed Agreement..." : "E-Sign & Submit Using Your Uploaded Signature"}
              </button>
            )}
            <button
              type="submit"
              disabled={uploading || !selectedFile || !selectedAsn}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {uploading ? "Uploading Signed PDF..." : "Submit Signed Agreement for Review"}
            </button>
          </div>
        </form>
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
              searchPlaceholder="Search ASN, status, or note..."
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
                ? t("Download your auto-filled agreement above, have an authorized representative sign it, and upload the PDF to begin verification.")
                : t("Try clearing or adjusting your search query.")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">ASN</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Reviewer Note</th>
                  <th className="px-4 py-3">Submitted / Approved</th>
                  <th className="px-4 py-3 text-right">Signed PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedSubmissions.map((sub) => {
                  const st = STATUS_STYLES[sub.status] || STATUS_STYLES.pending;
                  const StIcon = st.Icon;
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
