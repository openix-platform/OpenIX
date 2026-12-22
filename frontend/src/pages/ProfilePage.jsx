import React, { useEffect, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Gauge,
  Globe,
  KeyRound,
  Mail,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sun,
  Terminal,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";

const VISIBILITY_SWITCHES = [
  { k: "show_cover", label: "Cover Banner (Image / GIF / MP4)", def: true },
  { k: "show_avatar", label: "Operator Avatar", def: true },
  { k: "show_company_logo", label: "Company Logo", def: true },
  { k: "show_bio", label: "Tagline & Network Bio", def: true },
  { k: "show_asns", label: "Authorized ASNs", def: true },
  { k: "show_traffic_graph", label: "Live Network Traffic Graph", def: true },
  { k: "show_peering_info", label: "Peering Policy, Port Speed & MANRS", def: true },
  { k: "show_location", label: "Location / PoP", def: true },
  { k: "show_ix_connections", label: "IX Connections Table", def: true },
  // Contact & social default to HIDDEN (false)
  { k: "show_contact_email", label: "Primary Account Email", def: false },
  { k: "show_noc_email", label: "NOC Email", def: false },
  { k: "show_peering_email", label: "Peering Email", def: false },
  { k: "show_abuse_email", label: "Abuse Email", def: false },
  { k: "show_phone", label: "Phone Number", def: false },
  { k: "show_website", label: "Organization Website", def: false },
  { k: "show_looking_glass", label: "Looking Glass URL", def: false },
  { k: "show_social_links", label: "Social Media Accounts", def: false },
];

const SOCIAL_FIELDS = [
  { k: "linkedin", label: "LinkedIn", ph: "https://linkedin.com/company/..." },
  { k: "x", label: "X / Twitter", ph: "https://x.com/..." },
  { k: "github", label: "GitHub", ph: "https://github.com/..." },
  { k: "telegram", label: "Telegram", ph: "@channel or https://t.me/..." },
  { k: "instagram", label: "Instagram", ph: "https://instagram.com/..." },
  { k: "youtube", label: "YouTube", ph: "https://youtube.com/@..." },
  { k: "discord", label: "Discord", ph: "https://discord.gg/..." },
];

export default function ProfilePage() {
  const { reloadMe, me } = useOutletContext() || {};
  const location = useLocation();
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [profile, setProfile] = useState(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  // Verified ASN Lookup & WHOIS 6-Digit Email OTP
  const [lookupAsnInput, setLookupAsnInput] = useState("");
  const [asnLookup, setAsnLookup] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [selectedWhoisEmail, setSelectedWhoisEmail] = useState("");
  const [otpSentTo, setOtpSentTo] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);

  // Self-Hosted Member Speed Test Nodes
  const [stMeta, setStMeta] = useState({ speedtest_enabled: true, allow_member_nodes: true, nodes: [] });
  const [nodeForm, setNodeForm] = useState({
    name: "",
    asn: "",
    host: "",
    port: 8099,
    scheme: "http",
    location: "",
    port_speed_mbps: "",
  });
  const [installCmd, setInstallCmd] = useState("");
  const [nodeBusy, setNodeBusy] = useState(false);

  // Member 2FA (Google Authenticator TOTP & Email 6-Digit OTP)
  const [totpData, setTotpData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpBusy, setTotpBusy] = useState(false);
  const [email2faBusy, setEmail2faBusy] = useState(false);

  const loadMySpeedNodes = () =>
    apiGet("/speedtest/my-nodes")
      .then((d) => setStMeta(d))
      .catch(() => {});

  const load = () =>
    apiGet("/profile")
      .then((d) => {
        setProfile(d);
        setErr("");
        if (d.active_asn) {
          setNodeForm((f) => (f.asn ? f : { ...f, asn: String(d.active_asn) }));
        }
      })
      .catch((e) => {
        setErr(e.message || "Failed to load profile.");
        swal({ icon: "error", title: "Sign In Required", text: e.message });
      });

  useEffect(() => {
    load();
    loadMySpeedNodes();
  }, []);

  useEffect(() => {
    if (!profile || !location.hash) return;
    const id = location.hash.replace(/^#/, "");
    const el = document.getElementById(id);
    if (el) {
      setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
  }, [profile, location.hash]);

  const uploadMedia = async (kind, file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch(`/api/v1/profile/upload?kind=${kind}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      if (kind === "cover") {
        setProfile((p) => ({ ...p, cover_media_url: data.url, cover_media_type: data.media_type || "image" }));
      } else if (kind === "company_logo_dark") {
        setProfile((p) => ({ ...p, company_logo_dark_url: data.url }));
      } else {
        setProfile((p) => ({ ...p, [kind === "avatar" ? "avatar_url" : "company_logo_url"]: data.url }));
      }
      if (reloadMe) await reloadMe();
      toast({
        icon: "success",
        title:
          kind === "cover"
            ? "Cover Media Updated"
            : kind === "avatar"
              ? "Avatar Updated"
              : kind === "company_logo_dark"
                ? "Dark Mode Company Logo Updated"
                : "Light Mode Company Logo Updated",
      });
    } catch (ex) {
      swal({ icon: "error", title: "Upload Failed", text: ex.message });
    }
  };

  // ASN WHOIS / PeeringDB Lookup + 6-digit OTP
  const handleAsnLookup = async () => {
    const clean = Number(String(lookupAsnInput).replace(/[^0-9]/g, ""));
    if (!clean) return;
    setLookupBusy(true);
    setAsnLookup(null);
    setOtpSentTo("");
    setOtpCode("");
    try {
      const res = await apiGet(`/profile/asn/lookup?asn=${clean}`);
      setAsnLookup(res);
      setSelectedWhoisEmail(res.whois_emails?.[0]?.email || "");
    } catch (ex) {
      swal({ icon: "error", title: "ASN Lookup Failed", text: ex.message });
    } finally {
      setLookupBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    if (!asnLookup?.asn || !selectedWhoisEmail) return;
    setOtpBusy(true);
    try {
      const res = await apiSend("/profile/asn/request-code", "POST", {
        asn: asnLookup.asn,
        email: selectedWhoisEmail,
      });
      setOtpSentTo(res.sent_to);
      toast({ icon: "success", title: "6-Digit Code Sent", text: res.message });
    } catch (ex) {
      swal({ icon: "error", title: "Could Not Send Code", text: ex.message });
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!asnLookup?.asn || otpCode.trim().length !== 6) {
      swal({ icon: "warning", title: "Enter 6-Digit Code", text: "Please enter the 6-digit verification code sent to the WHOIS email." });
      return;
    }
    setOtpBusy(true);
    try {
      const res = await apiSend("/profile/asn/verify-code", "POST", {
        asn: asnLookup.asn,
        code: otpCode.trim(),
      });
      setProfile((p) => ({ ...p, asns: res.asns, active_asn: res.active_asn }));
      setAsnLookup(null);
      setLookupAsnInput("");
      setOtpSentTo("");
      setOtpCode("");
      if (reloadMe) await reloadMe();
      toast({ icon: "success", title: `AS${res.asn} Verified & Linked` });
    } catch (ex) {
      swal({ icon: "error", title: "Verification Failed", text: ex.message });
    } finally {
      setOtpBusy(false);
    }
  };

  const removeAsn = async (num) => {
    const ok = await swal({
      icon: "warning",
      title: `Remove AS${num}?`,
      text: "You will need to re-verify via PeeringDB or WHOIS email OTP to add this ASN again.",
      confirmText: "Remove ASN",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      const res = await apiSend(`/profile/asn/${num}`, "DELETE");
      setProfile((p) => ({ ...p, asns: res.asns, active_asn: res.active_asn }));
      if (reloadMe) await reloadMe();
      toast({ icon: "success", title: `AS${num} Removed` });
    } catch (ex) {
      swal({ icon: "error", title: "Remove Failed", text: ex.message });
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiSend("/profile", "PUT", {
        full_name: profile.full_name,
        company_name: profile.company_name,
        noc_phone: profile.noc_phone,
        active_asn: profile.active_asn ? Number(profile.active_asn) : null,
        notify_prefs: profile.notify_prefs || {},
        public_profile_enabled: Boolean(profile.public_profile_enabled),
        public_slug: profile.public_slug || "",
        profile_tagline: profile.profile_tagline || "",
        profile_bio: profile.profile_bio || "",
        profile_website: profile.profile_website || "",
        profile_location: profile.profile_location || "",
        profile_visibility: profile.profile_visibility || {},
        contact_details: profile.contact_details || {},
        social_links: profile.social_links || {},
        ix_connections: profile.ix_connections || [],
        legal_tax_id: profile.legal_tax_id || "",
        legal_address: profile.legal_address || "",
        legal_signatory_name: profile.legal_signatory_name || "",
        legal_signatory_title: profile.legal_signatory_title || "",
        as_set: profile.as_set || "",
        email_2fa_enabled: Boolean(profile.email_2fa_enabled),
      });
      setProfile((p) => ({ ...p, public_slug: res.public_slug || p.public_slug }));
      if (reloadMe) await reloadMe();
      toast({ icon: "success", title: "Profile & Public Card Saved" });
    } catch (ex) {
      swal({ icon: "error", title: "Save Failed", text: ex.message });
    } finally {
      setSaving(false);
    }
  };

  // Self-Hosted Member Speed Test Node Handlers
  const createSpeedNode = async (e) => {
    e.preventDefault();
    setNodeBusy(true);
    try {
      const res = await apiSend("/speedtest/my-nodes", "POST", {
        ...nodeForm,
        asn: nodeForm.asn ? Number(nodeForm.asn) : profile?.active_asn || null,
        port: Number(nodeForm.port) || 8099,
        port_speed_mbps: nodeForm.port_speed_mbps ? Number(nodeForm.port_speed_mbps) : 0,
      });
      setInstallCmd(res.install_command || "");
      setNodeForm({
        name: "",
        asn: profile?.active_asn ? String(profile.active_asn) : "",
        host: "",
        port: 8099,
        scheme: "http",
        location: "",
        port_speed_mbps: "",
      });
      await loadMySpeedNodes();
      toast({ icon: "success", title: "Speed Test Node Created", text: "Run the 1-line bash installer on your VPS to bring it online." });
    } catch (ex) {
      swal({ icon: "error", title: "Could Not Create Node", text: ex.message });
    } finally {
      setNodeBusy(false);
    }
  };

  const toggleMyNode = async (node) => {
    try {
      await apiSend(`/speedtest/my-nodes/${node.id}`, "PUT", { enabled: !node.enabled });
      await loadMySpeedNodes();
      toast({ icon: "success", title: !node.enabled ? "Node Enabled in Speed Test" : "Node Paused" });
    } catch (ex) {
      swal({ icon: "error", title: "Update Failed", text: ex.message });
    }
  };

  const rotateMyNodeToken = async (node) => {
    try {
      const res = await apiSend(`/speedtest/my-nodes/${node.id}/rotate-token`, "POST", {});
      setInstallCmd(res.install_command || "");
      toast({ icon: "success", title: "New Install Script Generated" });
    } catch (ex) {
      swal({ icon: "error", title: "Token Rotation Failed", text: ex.message });
    }
  };

  const deleteMyNode = async (node) => {
    const ok = await swal({
      icon: "warning",
      title: `Delete ${node.name}?`,
      text: "This will remove your Speed Test node from the exchange list.",
      confirmText: "Delete",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/speedtest/my-nodes/${node.id}`, "DELETE");
      await loadMySpeedNodes();
      toast({ icon: "success", title: "Node Deleted" });
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  // 2FA handlers
  const start2FA = async () => {
    setTotpBusy(true);
    try {
      const res = await apiSend("/auth/2fa/setup", "POST", {});
      setTotpData(res);
    } catch (ex) {
      swal({ icon: "error", title: "2FA Setup Failed", text: ex.message });
    } finally {
      setTotpBusy(false);
    }
  };

  const confirm2FA = async (e) => {
    e.preventDefault();
    if (totpCode.trim().length !== 6) {
      swal({ icon: "warning", title: "Invalid Code", text: "Enter the 6-digit code from Google Authenticator." });
      return;
    }
    setTotpBusy(true);
    try {
      await apiSend("/auth/2fa/verify", "POST", { code: totpCode.trim() });
      setTotpData(null);
      setTotpCode("");
      setProfile((p) => (p ? { ...p, totp_enabled: true } : p));
      if (reloadMe) await reloadMe();
      toast({ icon: "success", title: "2FA Enabled", text: "Google Authenticator 2FA is now active on your account." });
    } catch (ex) {
      swal({ icon: "error", title: "Verification Failed", text: ex.message });
    } finally {
      setTotpBusy(false);
    }
  };

  const disable2FA = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Disable Two-Factor Authentication?",
      text: "Disabling Google Authenticator reduces your account security.",
      confirmText: "Disable 2FA",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setTotpBusy(true);
    try {
      await apiSend("/auth/2fa/disable", "POST", {});
      setProfile((p) => (p ? { ...p, totp_enabled: false } : p));
      if (reloadMe) await reloadMe();
      toast({ icon: "success", title: "2FA Disabled", text: "Google Authenticator 2FA has been disabled." });
    } catch (ex) {
      swal({ icon: "error", title: "Could Not Disable 2FA", text: ex.message });
    } finally {
      setTotpBusy(false);
    }
  };

  const toggleEmail2FA = async (nextEnabled) => {
    setEmail2faBusy(true);
    try {
      await apiSend("/profile", "PUT", { email_2fa_enabled: Boolean(nextEnabled) });
      setProfile((p) => (p ? { ...p, email_2fa_enabled: Boolean(nextEnabled) } : p));
      if (reloadMe) await reloadMe();
      toast({
        icon: "success",
        title: nextEnabled ? "Email 6-Digit 2FA Enabled" : "Email 6-Digit 2FA Disabled",
        text: nextEnabled
          ? `A 6-digit login code will be emailed to ${profile.email} on sign-in.`
          : "Email 6-digit login verification has been turned off.",
      });
    } catch (ex) {
      swal({ icon: "error", title: "Could Not Update Email 2FA", text: ex.message });
    } finally {
      setEmail2faBusy(false);
    }
  };

  const requestDelete = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Request Account Deletion?",
      text: "Under our GDPR & Membership Policy, your account erasure request will be sent to exchange administrators.",
      confirmText: "Submit Request",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      const res = await apiSend("/profile/delete-request", "POST", {});
      swal({ icon: "info", title: "Request Submitted", text: res.message });
    } catch (ex) {
      swal({ icon: "error", title: "Error", text: ex.message });
    }
  };

  if (err && !profile) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">{err}</div>;
  if (!profile) return <div className="py-12 text-center text-xs text-slate-500">Loading profile...</div>;

  const isTotpEnabled = Boolean(me?.totp_enabled ?? profile.totp_enabled);
  const isEmail2faEnabled = Boolean(profile.email_2fa_enabled ?? me?.email_2fa_enabled);
  const publicUrl = `${window.location.origin}/u/${profile.public_slug || `member-${profile.id}`}`;

  return (
    <div className="space-y-6 text-xs">
      <form onSubmit={save} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{t("profile.title")}</h1>
            <p className="text-xs text-slate-500 mt-0.5">{t("profile.sub")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {profile.public_profile_enabled && (
              <a
                href={`/u/${profile.public_slug || `member-${profile.id}`}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5 text-sky-600" /> Open Public Card
              </a>
            )}
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700">
              <Check className="h-4 w-4" /> {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Personal Profile & Avatar (Supports PNG/JPG/WEBP/GIF) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <User className="h-4 w-4 text-sky-600" /> Operator Profile
            </div>
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-full border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-7 w-7 text-slate-400" />
                )}
              </div>
              <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100">
                <Upload className="h-3.5 w-3.5" /> Upload Avatar (PNG/JPG/WEBP/GIF)
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => uploadMedia("avatar", e.target.files?.[0])} />
              </label>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
              <input value={profile.full_name || ""} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input readOnly value={profile.email || ""} className="w-full h-9 rounded-md border border-slate-200 bg-slate-50 px-3 font-mono text-slate-500" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NOC Phone</label>
              <input value={profile.noc_phone || ""} onChange={(e) => setProfile({ ...profile, noc_phone: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
            </div>
          </div>

          {/* Corporate Profile & Verified Multi-ASN (PeeringDB / WHOIS OTP) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <Building2 className="h-4 w-4 text-sky-600" /> Corporate Profile &amp; Verified ASNs
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Light Mode Company Logo */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>Light Mode Company Logo</span>
                </div>
                <div className="h-14 w-full rounded-lg border border-slate-200 bg-[#ffffff] overflow-hidden flex items-center justify-center p-2">
                  {profile.company_logo_url ? (
                    <img src={profile.company_logo_url} alt="Light Mode Company Logo" className="max-h-10 max-w-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-[#64748b]">Light Logo</span>
                  )}
                </div>
                <label className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> Upload Light Logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      uploadMedia("company_logo", f);
                    }}
                  />
                </label>
              </div>

              {/* Dark Mode Company Logo */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Moon className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Dark Mode Company Logo</span>
                </div>
                <div className="h-14 w-full rounded-lg border border-slate-700 bg-[#0f172a] overflow-hidden flex items-center justify-center p-2">
                  {profile.company_logo_dark_url ? (
                    <img src={profile.company_logo_dark_url} alt="Dark Mode Company Logo" className="max-h-10 max-w-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-[#94a3b8]">Dark Logo</span>
                  )}
                </div>
                <label className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> Upload Dark Logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      uploadMedia("company_logo_dark", f);
                    }}
                  />
                </label>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Organization / Company Name</label>
              <input value={profile.company_name || ""} onChange={(e) => setProfile({ ...profile, company_name: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
            </div>

            {/* Verified ASNs List */}
            <div className="space-y-2 pt-1">
              <label className="block font-semibold text-slate-700">Verified ASNs (Synced via PeeringDB or WHOIS 6-Digit Email OTP)</label>
              <div className="flex flex-wrap gap-2">
                {(profile.asns || []).length > 0 ? (
                  (profile.asns || []).map((asn) => {
                    const active = profile.active_asn === asn;
                    return (
                      <div key={asn} data-no-translate="1" className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono ${active ? "border-sky-600 bg-sky-50 text-sky-800 font-bold" : "border-slate-200 bg-slate-50"}`}>
                        <button type="button" onClick={() => setProfile({ ...profile, active_asn: asn })} title="Set Active ASN">
                          AS{asn}
                        </button>
                        <button type="button" onClick={() => removeAsn(asn)} className="text-slate-400 hover:text-red-600" title="Remove ASN">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <span className="text-[11px] text-slate-400">No verified ASNs linked yet. Sign in with PeeringDB or verify via WHOIS email below.</span>
                )}
              </div>

              {/* Manual ASN Verification via WHOIS / RDAP Email 6-Digit Code */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 mt-2">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-sky-600" /> Verify &amp; Link ASN via WHOIS Email (6-Digit OTP)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={lookupAsnInput}
                    onChange={(e) => setLookupAsnInput(e.target.value)}
                    placeholder="Enter ASN (e.g. 64512)"
                    className="flex-1 h-8 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
                  />
                  <button
                    type="button"
                    disabled={lookupBusy}
                    onClick={handleAsnLookup}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 text-white font-semibold hover:bg-slate-800 disabled:opacity-60"
                  >
                    <Search className="h-3.5 w-3.5" /> {lookupBusy ? "Checking..." : "Check WHOIS"}
                  </button>
                </div>

                {asnLookup && (
                  <div className="rounded-md border border-sky-200 bg-white p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900" data-no-translate="1">
                        AS{asnLookup.asn} — {asnLookup.org_name} {asnLookup.country ? `(${asnLookup.country})` : ""}
                      </span>
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${asnLookup.in_peeringdb ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
                        {asnLookup.in_peeringdb ? "PeeringDB Listed" : "Not in PeeringDB"}
                      </span>
                    </div>

                    {asnLookup.whois_emails?.length > 0 ? (
                      <>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Select Official WHOIS / RDAP Email for 6-Digit Code</label>
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={selectedWhoisEmail}
                              onChange={(e) => setSelectedWhoisEmail(e.target.value)}
                              className="flex-1 min-w-[200px] h-8 rounded-md border border-slate-200 bg-white px-2.5 font-mono text-[11px]"
                              data-no-translate="1"
                            >
                              {asnLookup.whois_emails.map((item) => (
                                <option key={item.email} value={item.email}>
                                  {item.email} ({item.source})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={otpBusy}
                              onClick={handleRequestOtp}
                              className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-3 text-white font-semibold hover:bg-sky-700 disabled:opacity-60"
                            >
                              <Mail className="h-3.5 w-3.5" /> Send 6-Digit Code
                            </button>
                          </div>
                        </div>

                        {otpSentTo && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                            <input
                              type="text"
                              maxLength={6}
                              inputMode="numeric"
                              value={otpCode}
                              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                              placeholder="6-digit code"
                              className="w-36 h-8 rounded-md border border-slate-200 px-2.5 font-mono text-center tracking-widest"
                            />
                            <button
                              type="button"
                              disabled={otpBusy}
                              onClick={handleVerifyOtp}
                              className="rounded-md bg-emerald-600 px-3 py-1.5 text-white font-semibold hover:bg-emerald-700 disabled:opacity-60"
                            >
                              Verify &amp; Link AS{asnLookup.asn}
                            </button>
                            <span className="text-[11px] text-slate-500">Sent to <strong data-no-translate="1">{otpSentTo}</strong></span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-[11px] text-amber-700">
                        No public WHOIS/RDAP contact email was found for AS{asnLookup.asn}. Sign in via PeeringDB OAuth to link this ASN automatically.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Legal & Interconnection Contract Details */}
        <section id="legal-contract" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="h-4 w-4 text-sky-600" /> Legal &amp; Interconnection Contract Details
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Auto-populates your official IXP Interconnection Agreement PDF, Annex A routing details, and authorized signatory block.
              </p>
            </div>
            <Link
              to="/contracts"
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-3 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 transition-colors"
            >
              <span>View Interconnection Agreement PDF</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tax / Registration ID</label>
              <input
                value={profile.legal_tax_id || ""}
                onChange={(e) => setProfile({ ...profile, legal_tax_id: e.target.value })}
                placeholder="VAT / EIN / Reg No."
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">IRR AS-SET</label>
              <input
                value={profile.as_set || ""}
                onChange={(e) => setProfile({ ...profile, as_set: e.target.value })}
                placeholder="AS-EXAMPLE"
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Authorized Signatory Name</label>
              <input
                value={profile.legal_signatory_name || ""}
                onChange={(e) => setProfile({ ...profile, legal_signatory_name: e.target.value })}
                placeholder="Jane Doe"
                className="w-full h-9 rounded-md border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Signatory Title</label>
              <input
                value={profile.legal_signatory_title || ""}
                onChange={(e) => setProfile({ ...profile, legal_signatory_title: e.target.value })}
                placeholder="Chief Executive Officer / CTO"
                className="w-full h-9 rounded-md border border-slate-200 px-3"
              />
            </div>
            <div className="md:col-span-2 lg:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">Registered Legal Address</label>
              <input
                value={profile.legal_address || ""}
                onChange={(e) => setProfile({ ...profile, legal_address: e.target.value })}
                placeholder="Street, Suite, Postal Code, City, Country"
                className="w-full h-9 rounded-md border border-slate-200 px-3"
              />
            </div>
          </div>
        </section>

        {/* PUBLIC MEMBER NETWORK CARD STUDIO (Cover Image/GIF/MP4 + 10 Granular Visibility Switchers) */}
        <section id="public-card" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Globe className="h-4 w-4 text-sky-600" /> Public Member Network Card &amp; Rich Media Profile
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Share a professional public network card with live traffic metrics, cover banner (PNG/JPG/WEBP/GIF/MP4), and per-field visibility switches.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(profile.public_profile_enabled)}
                onChange={(e) => setProfile({ ...profile, public_profile_enabled: e.target.checked })}
                className="h-4 w-4 accent-sky-600"
              />
              <span className="font-bold text-slate-900">
                {profile.public_profile_enabled ? "Public Profile ACTIVE" : "Public Profile PRIVATE"}
              </span>
            </label>
          </div>

          {/* Cover Media Preview & Upload (Image / GIF / MP4 up to 15 MB) */}
          <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-900">
            <div className="relative h-44 w-full flex items-center justify-center bg-gradient-to-r from-slate-900 via-slate-800 to-sky-950">
              {profile.cover_media_url ? (
                profile.cover_media_type === "video" || /\.mp4(\?|$)/i.test(profile.cover_media_url) ? (
                  <video
                    src={profile.cover_media_url}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img src={profile.cover_media_url} alt="Profile cover" className="h-full w-full object-cover" />
                )
              ) : (
                <div className="text-center text-slate-400 space-y-1">
                  <Film className="h-7 w-7 mx-auto opacity-70" />
                  <div className="text-xs font-semibold">No Cover Media Uploaded Yet</div>
                  <div className="text-[11px] opacity-80">Supports PNG, JPG, WEBP, Animated GIF, and Looping MP4 (max 15 MB)</div>
                </div>
              )}
              <label className="absolute bottom-3 right-3 cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-slate-950/80 backdrop-blur px-3 py-1.5 font-semibold text-white border border-white/20 hover:bg-slate-900">
                <Upload className="h-3.5 w-3.5" /> Upload Cover (Image / GIF / MP4)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4"
                  className="hidden"
                  onChange={(e) => uploadMedia("cover", e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {/* Slug & Rich Card Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Public Card URL Slug</label>
              <div className="flex items-center rounded-md border border-slate-200 bg-white overflow-hidden">
                <span className="bg-slate-50 px-2.5 h-9 inline-flex items-center text-slate-500 font-mono border-r border-slate-200">/u/</span>
                <input
                  value={profile.public_slug || ""}
                  onChange={(e) => setProfile({ ...profile, public_slug: e.target.value })}
                  placeholder="my-network"
                  className="flex-1 h-9 px-2.5 font-mono outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Network Tagline</label>
              <input
                value={profile.profile_tagline || ""}
                onChange={(e) => setProfile({ ...profile, profile_tagline: e.target.value })}
                placeholder="Low-latency Carrier & Cloud Backbone"
                className="w-full h-9 rounded-md border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Website URL</label>
              <input
                value={profile.profile_website || ""}
                onChange={(e) => setProfile({ ...profile, profile_website: e.target.value })}
                placeholder="https://example.net"
                className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Location / Primary PoP</label>
              <input
                value={profile.profile_location || ""}
                onChange={(e) => setProfile({ ...profile, profile_location: e.target.value })}
                placeholder="Frankfurt, DE"
                className="w-full h-9 rounded-md border border-slate-200 px-3"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Public Network Bio / Peering Overview</label>
            <textarea
              rows={3}
              value={profile.profile_bio || ""}
              onChange={(e) => setProfile({ ...profile, profile_bio: e.target.value })}
              placeholder="Describe your autonomous system, peering policy, PoP presence, and interconnection details..."
              className="w-full rounded-md border border-slate-200 p-3"
            />
          </div>

          {/* 10 Granular Visibility Switchers */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Eye className="h-4 w-4 text-sky-600" /> Public Card Visibility Switchers
              </div>
              {profile.public_profile_enabled && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(publicUrl);
                    toast({ icon: "success", title: "Public Card URL Copied" });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-700 hover:underline"
                  data-no-translate="1"
                >
                  <Copy className="h-3 w-3" /> {publicUrl}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {VISIBILITY_SWITCHES.map((item) => {
                const rawVal = profile.profile_visibility?.[item.k];
                const on = rawVal === undefined ? Boolean(item.def) : Boolean(rawVal);
                return (
                  <label
                    key={item.k}
                    className={`flex items-center gap-2 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                      on ? "border-sky-200 bg-sky-50/50" : "border-slate-200 bg-slate-50/50 opacity-75"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          profile_visibility: { ...(profile.profile_visibility || {}), [item.k]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 accent-sky-600 shrink-0"
                    />
                    <span className="font-semibold text-slate-800 leading-tight">{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* PeeringDB-style Extra Contact Details */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <div className="font-bold text-slate-900 flex items-center gap-1.5">
              <Mail className="h-4 w-4 text-sky-600" /> PeeringDB-Style Contact Details (Hidden by default until toggled ON above)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { k: "noc_email", label: "NOC Email", ph: "noc@example.net" },
                { k: "peering_email", label: "Peering Email", ph: "peering@example.net" },
                { k: "abuse_email", label: "Abuse Email", ph: "abuse@example.net" },
                { k: "phone", label: "Public / NOC Phone", ph: "+1 555 0100" },
                { k: "looking_glass_url", label: "Looking Glass URL", ph: "https://lg.example.net" },
              ].map((f) => (
                <div key={f.k}>
                  <label className="block font-semibold text-slate-700 mb-1">{f.label}</label>
                  <input
                    value={profile.contact_details?.[f.k] || ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        contact_details: { ...(profile.contact_details || {}), [f.k]: e.target.value },
                      })
                    }
                    placeholder={f.ph}
                    className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Social Media Accounts */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <div className="font-bold text-slate-900 flex items-center gap-1.5">
              <Globe className="h-4 w-4 text-sky-600" /> Social Media Accounts (Hidden by default until toggled ON above)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {SOCIAL_FIELDS.map((f) => (
                <div key={f.k}>
                  <label className="block font-semibold text-slate-700 mb-1">{f.label}</label>
                  <input
                    value={profile.social_links?.[f.k] || ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        social_links: { ...(profile.social_links || {}), [f.k]: e.target.value },
                      })
                    }
                    placeholder={f.ph}
                    className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* PeeringDB-style IX Connections Manager */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Server className="h-4 w-4 text-sky-600" /> Public Peering IX Connections (Local VER-IX visible by default)
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = [
                    ...(profile.ix_connections || []),
                    {
                      id: `ix-${Date.now()}`,
                      name: "",
                      asn: profile.active_asn || "",
                      ipv4: "",
                      ipv6: "",
                      speed_mbps: 10000,
                      rs_client: true,
                      country: "",
                      is_local_ix: false,
                      visible: true,
                    },
                  ];
                  setProfile({ ...profile, ix_connections: next });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add IX Connection
              </button>
            </div>
            <div className="space-y-2">
              {(profile.ix_connections || []).map((ix, idx) => (
                <div
                  key={ix.id || idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 bg-slate-50/60 p-2.5"
                >
                  <input
                    value={ix.name || ""}
                    disabled={ix.is_local_ix}
                    onChange={(e) => {
                      const next = [...(profile.ix_connections || [])];
                      next[idx] = { ...ix, name: e.target.value };
                      setProfile({ ...profile, ix_connections: next });
                    }}
                    placeholder="IX Name (e.g. DE-CIX)"
                    className="sm:col-span-3 h-8 rounded border border-slate-200 bg-white px-2 disabled:opacity-70"
                  />
                  <input
                    value={ix.ipv4 || ""}
                    disabled={ix.is_local_ix}
                    onChange={(e) => {
                      const next = [...(profile.ix_connections || [])];
                      next[idx] = { ...ix, ipv4: e.target.value };
                      setProfile({ ...profile, ix_connections: next });
                    }}
                    placeholder="IPv4"
                    className="sm:col-span-2 h-8 rounded border border-slate-200 bg-white px-2 font-mono disabled:opacity-70"
                  />
                  <input
                    value={ix.ipv6 || ""}
                    disabled={ix.is_local_ix}
                    onChange={(e) => {
                      const next = [...(profile.ix_connections || [])];
                      next[idx] = { ...ix, ipv6: e.target.value };
                      setProfile({ ...profile, ix_connections: next });
                    }}
                    placeholder="IPv6"
                    className="sm:col-span-3 h-8 rounded border border-slate-200 bg-white px-2 font-mono disabled:opacity-70"
                  />
                  <input
                    type="number"
                    value={ix.speed_mbps || ""}
                    disabled={ix.is_local_ix}
                    onChange={(e) => {
                      const next = [...(profile.ix_connections || [])];
                      next[idx] = { ...ix, speed_mbps: Number(e.target.value) || 0 };
                      setProfile({ ...profile, ix_connections: next });
                    }}
                    placeholder="Mbps"
                    className="sm:col-span-2 h-8 rounded border border-slate-200 bg-white px-2 font-mono disabled:opacity-70"
                  />
                  <div className="sm:col-span-2 flex items-center justify-end gap-2">
                    <label className="inline-flex items-center gap-1 cursor-pointer text-[11px] font-semibold">
                      <input
                        type="checkbox"
                        checked={ix.visible !== false}
                        onChange={(e) => {
                          const next = [...(profile.ix_connections || [])];
                          next[idx] = { ...ix, visible: e.target.checked };
                          setProfile({ ...profile, ix_connections: next });
                        }}
                        className="accent-emerald-600"
                      />
                      Show
                    </label>
                    {!ix.is_local_ix && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = (profile.ix_connections || []).filter((_, i) => i !== idx);
                          setProfile({ ...profile, ix_connections: next });
                        }}
                        className="text-slate-400 hover:text-red-600 p-1"
                        title="Remove"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {(!profile.ix_connections || profile.ix_connections.length === 0) && (
                <div className="text-[11px] text-slate-400">
                  Link your ASN above to auto-populate your local exchange connection, or click &quot;Add IX Connection&quot;.
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Notification Personalization + GDPR Deletion */}
        <section id="notifications" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Notification Preferences &amp; Privacy</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { k: "email", label: "Receive Email Notifications" },
              { k: "tickets", label: "Ticket Reply Alerts" },
              { k: "announcements", label: "Exchange Announcements" },
              { k: "sound", label: "Alert Sound Chimes" },
            ].map((item) => (
              <label key={item.k} className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.notify_prefs?.[item.k] !== false}
                  onChange={(e) => setProfile({ ...profile, notify_prefs: { ...(profile.notify_prefs || {}), [item.k]: e.target.checked } })}
                  className="h-4 w-4 accent-sky-600"
                />
                <span className="font-semibold text-slate-800">{item.label}</span>
              </label>
            ))}
          </div>
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">Need to close your operator account under GDPR Right to Erasure?</span>
            <button type="button" onClick={requestDelete} className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100">
              Request Account Deletion
            </button>
          </div>
        </section>
      </form>

      {/* SELF-HOSTED MEMBER ASN SPEED TEST NODE STUDIO (1-Line Bash Installer) */}
      {stMeta.speedtest_enabled && stMeta.allow_member_nodes && (
        <section id="speedtest-nodes" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Gauge className="h-4 w-4 text-sky-600" /> {t("Host Your Own ASN Speed Test Node (1-Line Bash Agent)")}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {t("Deploy a lightweight Speed Test server on any Linux VPS for your verified ASN. Once running, it automatically appears in the exchange Speed Test node list and reports its NIC link speed on heartbeat.")}
              </p>
            </div>
          </div>

          <form onSubmit={createSpeedNode} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{t("Node Name")}</label>
                <input
                  required
                  value={nodeForm.name}
                  onChange={(e) => setNodeForm({ ...nodeForm, name: e.target.value })}
                  placeholder="AS64512 Frankfurt Speed"
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{t("Verified ASN")}</label>
                <select
                  value={nodeForm.asn}
                  onChange={(e) => setNodeForm({ ...nodeForm, asn: e.target.value })}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
                >
                  <option value="">{t("Account Default")}</option>
                  {(profile.asns || []).map((a) => (
                    <option key={a} value={a}>AS{a}</option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{t("VPS Host / IP")}</label>
                <input
                  required
                  value={nodeForm.host}
                  onChange={(e) => setNodeForm({ ...nodeForm, host: e.target.value })}
                  placeholder="speed.mynetwork.net"
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
                />
              </div>
              <div className="lg:col-span-1">
                <label className="block font-semibold text-slate-700 mb-1">{t("Port")}</label>
                <input
                  type="number"
                  value={nodeForm.port}
                  onChange={(e) => setNodeForm({ ...nodeForm, port: Number(e.target.value) })}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 font-mono"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  {t("Uplink Speed (Auto-detected from NIC)")}
                </label>
                <input
                  type="number"
                  min={0}
                  max={400000}
                  value={nodeForm.port_speed_mbps}
                  onChange={(e) => setNodeForm({ ...nodeForm, port_speed_mbps: e.target.value })}
                  placeholder={t("Auto (optional Mbps)")}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 font-mono"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{t("Location / PoP")}</label>
                <input
                  value={nodeForm.location}
                  onChange={(e) => setNodeForm({ ...nodeForm, location: e.target.value })}
                  placeholder="Frankfurt, DE"
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div className="lg:col-span-1">
                <button
                  type="submit"
                  disabled={nodeBusy}
                  className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-3 font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" /> {t("Add")}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              {t("Leave Uplink Speed blank — the OpenIX Speed Test agent automatically detects your server's network interface link speed (e.g. 1G / 10G) on every heartbeat.")}
            </p>
          </form>

          {installCmd && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sky-900 flex items-center gap-1.5">
                  <Terminal className="h-4 w-4" /> {t("Run This 1-Line Bash Installer on Your Linux VPS:")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(installCmd);
                    toast({ icon: "success", title: t("1-Line Installer Copied") });
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-700"
                >
                  <Copy className="h-3.5 w-3.5" /> {t("Copy Command")}
                </button>
              </div>
              <code className="block rounded-md bg-slate-950 text-emerald-300 p-3 font-mono text-[11px] break-all select-all" data-no-translate="1">
                {installCmd}
              </code>
            </div>
          )}

          {(stMeta.nodes || []).length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs" data-no-translate="1">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                    <th className="px-3 py-2 font-semibold">{t("Node")}</th>
                    <th className="px-3 py-2 font-semibold">{t("ASN")}</th>
                    <th className="px-3 py-2 font-semibold">{t("Endpoint")}</th>
                    <th className="px-3 py-2 font-semibold">{t("Uplink")}</th>
                    <th className="px-3 py-2 font-semibold">{t("Heartbeat")}</th>
                    <th className="px-3 py-2 font-semibold text-right">{t("Controls")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stMeta.nodes.map((n) => {
                    const mbps = Number(n.port_speed_mbps || 0);
                    const spdLabel = mbps <= 0 ? "Auto" : mbps >= 1000 ? `${Number.isInteger(mbps / 1000) ? mbps / 1000 : (mbps / 1000).toFixed(1)}G` : `${mbps}M`;
                    return (
                      <tr key={n.id}>
                        <td className="px-3 py-2 font-semibold text-slate-900">{n.name}</td>
                        <td className="px-3 py-2 font-mono text-sky-700">{n.asn ? `AS${n.asn}` : "—"}</td>
                        <td className="px-3 py-2 font-mono">{n.host}:{n.port}</td>
                        <td className="px-3 py-2">
                          {n.uplink_auto && n.uplink_iface ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              <Cpu className="h-2.5 w-2.5 shrink-0" />
                              {spdLabel} ({n.uplink_iface} auto)
                            </span>
                          ) : n.uplink_auto ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              <Cpu className="h-2.5 w-2.5 shrink-0" />
                              {spdLabel} (auto)
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                              {spdLabel}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${n.status === "online" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
                            {n.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleMyNode(n)}
                            className={`rounded px-2 py-1 font-semibold ${n.enabled ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}
                          >
                            {n.enabled ? t("Enabled") : t("Disabled")}
                          </button>
                          <button
                            type="button"
                            onClick={() => rotateMyNodeToken(n)}
                            className="rounded border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                            title={t("Generate new 1-line bash install command")}
                          >
                            <RefreshCw className="h-3 w-3 inline mr-1" /> {t("Script")}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMyNode(n)}
                            className="rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Security & 2FA (Google Authenticator TOTP + Email 6-Digit 2FA) */}
      <section id="security" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">Security &amp; 2FA (Google Authenticator TOTP &amp; Email 6-Digit OTP)</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${isTotpEnabled ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
              {isTotpEnabled ? "TOTP ACTIVE" : "TOTP OFF"}
            </span>
            <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${isEmail2faEnabled ? "bg-sky-50 text-sky-700 border border-sky-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
              {isEmail2faEnabled ? "EMAIL 2FA ACTIVE" : "EMAIL 2FA OFF"}
            </span>
          </div>
        </div>

        <p className="text-slate-600">
          Protect your exchange portal account using Google Authenticator TOTP, Email 6-Digit 2FA, or both simultaneously.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Method 1: Google Authenticator TOTP */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-emerald-600" /> Google Authenticator (TOTP)
              </div>
              <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${isTotpEnabled ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
                {isTotpEnabled ? "ACTIVE" : "NOT ENROLLED"}
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              RFC 6238 time-based 6-digit codes via Google Authenticator, 1Password, Authy, or Bitwarden.
            </p>

            {isTotpEnabled ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                  Your account (<strong data-no-translate="1">{profile.email}</strong>) is protected with RFC 6238 Google Authenticator 2FA.
                </div>
                <button
                  type="button"
                  onClick={disable2FA}
                  disabled={totpBusy}
                  className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  {totpBusy ? "Processing..." : "Disable Google Authenticator"}
                </button>
              </div>
            ) : !totpData ? (
              <button
                type="button"
                onClick={start2FA}
                disabled={totpBusy}
                className="rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {totpBusy ? "Generating QR..." : "Generate Google Authenticator QR Code"}
              </button>
            ) : (
              <form onSubmit={confirm2FA} className="space-y-3 rounded-lg border border-sky-200 bg-sky-50/40 p-4">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <img src={totpData.qr_svg} alt="Google Authenticator QR" className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-2 shrink-0" />
                  <div className="space-y-2 min-w-0">
                    <div className="font-bold text-slate-900">1. Scan with Google Authenticator</div>
                    <p className="text-slate-600">Or enter this manual Base32 secret key:</p>
                    <code data-no-translate="1" className="block rounded bg-white border border-slate-200 px-2.5 py-1.5 font-mono text-[11px] select-all break-all">
                      {totpData.secret}
                    </code>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    required
                    maxLength={6}
                    inputMode="numeric"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit code"
                    className="flex-1 min-w-[160px] h-9 rounded-md border border-slate-200 px-3 font-mono text-center tracking-widest"
                  />
                  <button type="submit" disabled={totpBusy} className="rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                    {totpBusy ? "Verifying..." : "Verify & Activate"}
                  </button>
                  <button type="button" onClick={() => { setTotpData(null); setTotpCode(""); }} className="rounded-md border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50">
                    {t("btn.cancel")}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Method 2: Email 6-Digit 2FA Toggle Switcher */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Mail className="h-4 w-4 text-sky-600" /> Email 6-Digit 2FA
                </div>
                <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${isEmail2faEnabled ? "bg-sky-50 text-sky-700 border border-sky-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
                  {isEmail2faEnabled ? "ENABLED" : "DISABLED"}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Receive a one-time 6-digit security verification code at <strong className="font-mono text-slate-800" data-no-translate="1">{profile.email}</strong> whenever you sign in. Ideal if you prefer email verification or want a backup alongside Google Authenticator.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
              <div>
                <div className="font-semibold text-slate-900">Require Email 6-Digit Code on Login</div>
                <div className="text-[11px] text-slate-500">
                  {isEmail2faEnabled ? "Active — codes are sent to your account email." : "Off — toggle on to enable email OTP 2FA."}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isEmail2faEnabled}
                disabled={email2faBusy}
                onClick={() => toggleEmail2FA(!isEmail2faEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none disabled:opacity-50 ${
                  isEmail2faEnabled ? "bg-sky-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#ffffff] shadow transition-transform ${
                    isEmail2faEnabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
