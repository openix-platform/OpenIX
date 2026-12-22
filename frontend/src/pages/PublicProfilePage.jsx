import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Activity,
  Building2,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Info,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  Network,
  Phone,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  User,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { formatPortSpeed } from "../lib/format";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";
import TrafficChart from "../components/TrafficChart";
import MediaViewerModal from "../components/MediaViewerModal";
import PostComposerModal from "../components/PostComposerModal";

const SOCIAL_META = {
  linkedin: { label: "LinkedIn", color: "hover:border-sky-400 hover:text-sky-700" },
  x: { label: "X / Twitter", color: "hover:border-slate-500 hover:text-slate-900" },
  github: { label: "GitHub", color: "hover:border-slate-500 hover:text-slate-900" },
  telegram: { label: "Telegram", color: "hover:border-sky-400 hover:text-sky-700" },
  instagram: { label: "Instagram", color: "hover:border-pink-400 hover:text-pink-700" },
  youtube: { label: "YouTube", color: "hover:border-red-400 hover:text-red-700" },
  discord: { label: "Discord", color: "hover:border-indigo-400 hover:text-indigo-700" },
};

function socialHref(key, val) {
  if (!val) return "#";
  if (key === "telegram" && val.startsWith("@")) return `https://t.me/${val.slice(1)}`;
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
}

export default function PublicProfilePage() {
  const { slug = "" } = useParams();
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const { swal, toast } = useAlerts();

  const [prof, setProf] = useState(null);
  const [traffic, setTraffic] = useState(null);
  const [posts, setPosts] = useState([]);
  const [friendState, setFriendState] = useState({ status: "none", friendship_id: null, target_user_id: null });
  const [range, setRange] = useState("24h");
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mediaItem, setMediaItem] = useState(null);
  const [composerOpen, setComposerOpen] = useState(false);

  const isLoggedIn = Boolean(getAuthToken());

  const loadPosts = () => {
    apiGet(`/community/profile/${encodeURIComponent(slug)}/posts`)
      .then((d) => setPosts(d.items || []))
      .catch(() => setPosts([]));
  };

  const loadFriendState = () => {
    if (!isLoggedIn) return;
    apiGet(`/community/friends/status/${encodeURIComponent(slug)}`)
      .then((d) => setFriendState(d || { status: "none", friendship_id: null, target_user_id: null }))
      .catch(() => {});
  };

  useEffect(() => {
    setNotFound(false);
    apiGet(`/public/profile/${encodeURIComponent(slug)}`)
      .then((d) => {
        setProf(d);
        if (d.full_name || d.company_name) {
          document.title = `${d.company_name || d.full_name} — Network Profile`;
        }
      })
      .catch(() => setNotFound(true));
    loadPosts();
    loadFriendState();
  }, [slug]);

  useEffect(() => {
    if (!prof?.traffic_asn) return;
    apiGet(`/public/embed/member/${encodeURIComponent(prof.traffic_asn)}?range=${range}`)
      .then((d) => setTraffic(d.traffic || null))
      .catch(() => {});
  }, [prof?.traffic_asn, range]);

  const copyShare = () => {
    try {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };

  const handleFriendAction = async () => {
    try {
      if (friendState.status === "none") {
        const res = await apiSend("/community/friends/request", "POST", { target_slug: slug });
        setFriendState((s) => ({ ...s, status: res.status || "pending_sent", friendship_id: res.id }));
        toast({ icon: "success", title: isTr ? "Arkadaşlık İsteği Gönderildi" : "Friend Request Sent" });
      } else if (friendState.status === "pending_received" && friendState.friendship_id) {
        await apiSend(`/community/friends/${friendState.friendship_id}/respond`, "POST", { action: "accept" });
        setFriendState((s) => ({ ...s, status: "accepted" }));
        toast({ icon: "success", title: isTr ? "Arkadaşlık Kabul Edildi" : "Friend Request Accepted" });
      }
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const deletePost = async (post) => {
    const ok = await swal({
      icon: "warning",
      title: isTr ? "Paylaşım silinsin mi?" : "Delete this post?",
      text: post.title,
      confirmText: isTr ? "Sil" : "Delete",
      cancelText: isTr ? "İptal" : "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/community/posts/${post.id}`, "DELETE");
      setPosts((list) => list.filter((x) => x.id !== post.id));
      toast({ icon: "success", title: isTr ? "Paylaşım Silindi" : "Post Deleted" });
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const websiteHref = prof?.website
    ? (/^https?:\/\//i.test(prof.website) ? prof.website : `https://${prof.website}`)
    : "";
  const routerVendor = prof?.member?.router_vendor || prof?.router_vendor || "";
  const routerModel = prof?.member?.router_model || prof?.router_model || "";

  const cd = prof?.contact_details || {};
  const hasVisibleContact = Boolean(
    prof?.contact_email || cd.noc_email || cd.peering_email || cd.abuse_email || cd.phone || cd.looking_glass_url || prof?.website
  );
  const socialEntries = Object.entries(prof?.social_links || {}).filter(([, v]) => Boolean(v));
  const ixConnections = Array.isArray(prof?.ix_connections) ? prof.ix_connections : [];
  const isOwner = friendState.status === "self";

  return (
    <PublicShell>
      {notFound ? (
        <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
          <div className="h-12 w-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {isTr ? "Bu Profil Gizli veya Bulunamadı" : "Profile Is Private or Unavailable"}
          </h1>
          <p className="text-xs text-slate-500">
            {isTr
              ? "Üye profilini herkese açık olarak etkinleştirmediği sürece harici erişime kapalıdır."
              : "This network operator has chosen to keep their public profile card private."}
          </p>
          <Link to="/" className="inline-flex rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
            {isTr ? "Ana Sayfaya Dön" : "Return to Homepage"}
          </Link>
        </div>
      ) : !prof ? (
        <div className="py-20 text-center text-xs text-slate-500">Loading network profile...</div>
      ) : (
        <div className="bg-slate-50 min-h-full py-6 sm:py-10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
            {/* Hero Profile Card with Image / GIF / MP4 Cover */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              {prof.visibility?.show_cover !== false && (
                <div className="relative h-44 sm:h-60 w-full bg-[#0b1322] overflow-hidden">
                  {prof.cover_media_url ? (
                    prof.cover_media_type === "video" ? (
                      <video
                        src={prof.cover_media_url}
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <img src={prof.cover_media_url} alt="Cover" className="h-full w-full object-cover" />
                    )
                  ) : (
                    <div className="h-full w-full bg-gradient-to-r from-[#0b1322] via-[#10253f] to-[#064e3b]" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
                </div>
              )}

              <div className="px-5 sm:px-8 pb-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-4">
                  <div className="flex items-end gap-4 min-w-0">
                    {prof.visibility?.show_avatar !== false && (
                      <div className={`${prof.visibility?.show_cover !== false ? "-mt-14 sm:-mt-16 relative z-10" : ""} h-24 w-24 sm:h-28 sm:w-28 rounded-2xl border-4 border-white bg-slate-100 shadow-md overflow-hidden flex items-center justify-center shrink-0`}>
                        {prof.avatar_url ? (
                          <img src={prof.avatar_url} alt={prof.full_name} className="h-full w-full object-cover" />
                        ) : (
                          <User className="h-10 w-10 text-slate-400" />
                        )}
                      </div>
                    )}
                    <div className="pb-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 truncate">
                          {prof.company_name || prof.full_name}
                        </h1>
                        {prof.member?.is_manrs_member && <MemberBadges isManrs size="sm" />}
                        {routerVendor && (
                          <RouterVendorBadge vendor={routerVendor} model={routerModel} size="sm" />
                        )}
                      </div>
                      {prof.company_name && prof.full_name && prof.company_name !== prof.full_name && (
                        <div className="text-xs font-medium text-slate-500">{prof.full_name}</div>
                      )}
                      {prof.tagline && (
                        <p className="text-xs sm:text-sm text-slate-600 mt-1">{prof.tagline}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {prof.company_logo_url && (
                      <div className="h-10 px-3 rounded-lg border border-slate-200 bg-white flex items-center justify-center">
                        <img src={prof.company_logo_url} alt="Logo" className="max-h-7 max-w-[110px] object-contain" />
                      </div>
                    )}
                    {isLoggedIn && !isOwner && (
                      friendState.status === "accepted" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                          <UserCheck className="h-3.5 w-3.5" /> {isTr ? "Arkadaş" : "Friends"}
                        </span>
                      ) : friendState.status === "pending_sent" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                          {isTr ? "İstek Gönderildi" : "Request Sent"}
                        </span>
                      ) : friendState.status === "pending_received" ? (
                        <button type="button" onClick={handleFriendAction} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-semibold text-white">
                          <UserCheck className="h-3.5 w-3.5" /> {isTr ? "İsteği Kabul Et" : "Accept Request"}
                        </button>
                      ) : (
                        <button type="button" onClick={handleFriendAction} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-semibold text-white">
                          <UserPlus className="h-3.5 w-3.5" /> {isTr ? "Arkadaş Ekle" : "Add Friend"}
                        </button>
                      )
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setComposerOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-semibold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" /> {isTr ? "Paylaşım Yap" : "New Post"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={copyShare}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? (isTr ? "Kopyalandı" : "Copied") : (isTr ? "Profil Linki" : "Share Card")}
                    </button>
                  </div>
                </div>

                {/* Metadata Badges */}
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 pt-4 border-t border-slate-100">
                  {prof.location && (
                    <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-emerald-700" /> {prof.location}</span>
                  )}
                  {prof.website && (
                    <a href={websiteHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-emerald-700 hover:underline font-mono">
                      <Globe className="h-3.5 w-3.5" /> {prof.website}
                    </a>
                  )}
                  {prof.asns?.length > 0 && (
                    <div className="inline-flex flex-wrap items-center gap-1.5" data-no-translate="1">
                      {prof.asns.map((asn) => (
                        <span key={asn} className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                          AS{asn}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Social Media Links (Only shown if visibility toggle ON) */}
                {socialEntries.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {socialEntries.map(([key, val]) => {
                      const meta = SOCIAL_META[key] || { label: key, color: "hover:border-slate-400" };
                      return (
                        <a
                          key={key}
                          href={socialHref(key, val)}
                          target="_blank"
                          rel="noreferrer"
                          className={`inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-700 transition-colors ${meta.color}`}
                        >
                          <ExternalLink className="h-3 w-3 opacity-70" />
                          <span>{meta.label}</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Bio, PeeringDB-style Contact & Peering Cards Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {prof.bio && (
                <div className={`${prof.member ? "lg:col-span-7" : "lg:col-span-12"} rounded-2xl border border-slate-200 bg-white p-6 space-y-2.5 shadow-sm`}>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Building2 className="h-4 w-4 text-emerald-700" /> {isTr ? "Ağ & Kuruluş Hakkında" : "About Network"}
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{prof.bio}</p>
                </div>
              )}

              {prof.member && (
                <div className={`${prof.bio ? "lg:col-span-5" : "lg:col-span-12"} rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-sm text-xs`}>
                  <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-slate-500">
                    <Network className="h-4 w-4 text-emerald-700" /> {isTr ? "Peering Özellikleri" : "Peering Profile"}
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500 uppercase">ASN</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5" data-no-translate="1">AS{prof.member.asn}</div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500 uppercase">{isTr ? "Port Hızı" : "Port Speed"}</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5" data-no-translate="1">{formatPortSpeed(prof.member.port_speed_mbps)}</div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500 uppercase">{isTr ? "Politika" : "Policy"}</div>
                      <div className="font-semibold text-slate-900 mt-0.5">{prof.member.peering_policy}</div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500 uppercase">RPKI / RS</div>
                      <div className="font-mono font-semibold text-emerald-700 mt-0.5 uppercase">
                        {prof.member.rpki_status || "valid"} · {prof.member.rs_client ? "RS" : "PNI"}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* PeeringDB-style Public Contact Information (ONLY fields explicitly toggled ON!) */}
            {hasVisibleContact && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-sm text-xs">
                <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-slate-500">
                  <Mail className="h-4 w-4 text-emerald-700" /> {isTr ? "İletişim Bilgileri" : "Contact Information"}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {prof.contact_email && (
                    <a href={`mailto:${prof.contact_email}`} className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">{isTr ? "Genel / Operatör E-posta" : "Primary Email"}</div>
                      <div className="font-mono text-slate-900 mt-0.5 truncate">{prof.contact_email}</div>
                    </a>
                  )}
                  {cd.noc_email && (
                    <a href={`mailto:${cd.noc_email}`} className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">NOC</div>
                      <div className="font-mono text-slate-900 mt-0.5 truncate">{cd.noc_email}</div>
                    </a>
                  )}
                  {cd.peering_email && (
                    <a href={`mailto:${cd.peering_email}`} className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">Peering</div>
                      <div className="font-mono text-slate-900 mt-0.5 truncate">{cd.peering_email}</div>
                    </a>
                  )}
                  {cd.abuse_email && (
                    <a href={`mailto:${cd.abuse_email}`} className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">Abuse</div>
                      <div className="font-mono text-slate-900 mt-0.5 truncate">{cd.abuse_email}</div>
                    </a>
                  )}
                  {cd.phone && (
                    <a href={`tel:${cd.phone}`} className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold flex items-center gap-1"><Phone className="h-3 w-3" /> {isTr ? "Telefon" : "Phone"}</div>
                      <div className="font-mono text-slate-900 mt-0.5">{cd.phone}</div>
                    </a>
                  )}
                  {cd.looking_glass_url && (
                    <a href={cd.looking_glass_url} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-100 bg-slate-50 p-3 hover:border-emerald-300 transition-colors">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold flex items-center gap-1"><Search className="h-3 w-3" /> Looking Glass</div>
                      <div className="font-mono text-emerald-700 mt-0.5 truncate">{cd.looking_glass_url}</div>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* PeeringDB-style IX Connections Table (VER-IX / Local IX visible by default!) */}
            {ixConnections.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Network className="h-4 w-4 text-emerald-700" />
                    {isTr ? "IXP Bağlantıları (Public Peering Exchange Points)" : "Public Peering Exchange Points"}
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    {ixConnections.length}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                      <tr>
                        <th className="px-5 py-2.5">{isTr ? "Exchange" : "Exchange"}</th>
                        <th className="px-4 py-2.5">ASN</th>
                        <th className="px-4 py-2.5">IPv4</th>
                        <th className="px-4 py-2.5">IPv6</th>
                        <th className="px-4 py-2.5">{isTr ? "Hız" : "Speed"}</th>
                        <th className="px-4 py-2.5">RS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ixConnections.map((ix) => (
                        <tr key={ix.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3 font-bold text-slate-900">
                            <div className="flex items-center gap-2">
                              <span>{ix.name}</span>
                              {ix.is_local_ix && (
                                <span className="rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[9px] font-bold uppercase">
                                  Local
                                </span>
                              )}
                              {ix.country && (
                                <span className="text-[10px] font-mono text-slate-400">{ix.country}</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-700" data-no-translate="1">
                            {ix.asn ? `AS${ix.asn}` : "—"}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600" data-no-translate="1">{ix.ipv4 || "—"}</td>
                          <td className="px-4 py-3 font-mono text-slate-600" data-no-translate="1">{ix.ipv6 || "—"}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900" data-no-translate="1">
                            {ix.speed_mbps ? formatPortSpeed(ix.speed_mbps) : "—"}
                          </td>
                          <td className="px-4 py-3">
                            {ix.rs_client ? (
                              <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">RS</span>
                            ) : (
                              <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">PNI</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Live Network Traffic Metric Card */}
            {prof.traffic_asn && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-emerald-700" />
                    <h2 className="text-sm font-bold text-slate-900">
                      {isTr ? `Canlı Ağ Trafiği — AS${prof.traffic_asn}` : `Live Network Metrics — AS${prof.traffic_asn}`}
                    </h2>
                  </div>
                  <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    {["24h", "7d", "30d", "1y"].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRange(r)}
                        className={`px-2.5 py-1 rounded font-semibold ${range === r ? "bg-emerald-700 text-white" : "text-slate-600"}`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <TrafficChart data={traffic} height={270} showStats />
              </div>
            )}

            {/* Company Posts (Duyuru & Bilgilendirme — both Public & Profile-Only visible here!) */}
            {posts.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-emerald-700" />
                    {isTr ? "Duyurular ve Bilgilendirmeler" : "Announcements & Updates"} ({posts.length})
                  </h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {posts.map((post) => {
                    const isAnn = post.card_type === "announcement";
                    const isVid = post.media_type === "video" || /\.(mp4|webm)(\?|$)/i.test(post.media_url || "");
                    const isGif = post.media_type === "gif" || /\.gif(\?|$)/i.test(post.media_url || "");
                    return (
                      <article key={post.id} className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm flex flex-col">
                        <div className="p-4 space-y-2 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isAnn ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-200 bg-sky-50 text-sky-800"
                            }`}>
                              {isAnn ? <Megaphone className="h-3 w-3" /> : <Info className="h-3 w-3" />}
                              {isAnn ? (isTr ? "Duyuru" : "Announcement") : (isTr ? "Bilgilendirme" : "Information")}
                            </span>
                            <div className="flex items-center gap-2">
                              {post.visibility === "profile_only" && (
                                <span className="inline-flex items-center gap-1 rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  <Lock className="h-2.5 w-2.5" /> {isTr ? "Profil" : "Profile"}
                                </span>
                              )}
                              <span className="text-[10px] font-mono text-slate-400">
                                {String(post.created_at || "").slice(0, 10)}
                              </span>
                            </div>
                          </div>
                          <Link to={`/post/${post.slug}`} className="block text-sm font-bold text-slate-900 hover:text-emerald-700">
                            {post.title}
                          </Link>
                          <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line line-clamp-4">
                            {post.body}
                          </p>
                        </div>

                        {post.media_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setMediaItem({
                                media_url: post.media_url,
                                media_type: post.media_type,
                                title: post.title,
                                subtitle: prof.company_name || prof.full_name,
                              })
                            }
                            className="relative w-full h-48 bg-slate-950 overflow-hidden group cursor-pointer"
                          >
                            {isVid ? (
                              <>
                                <video src={post.media_url} muted playsInline className="h-full w-full object-cover" />
                                <div className="absolute inset-0 flex items-center justify-center">
                                  <span className="h-12 w-12 rounded-full bg-emerald-600/90 text-white shadow-lg flex items-center justify-center">
                                    <Play className="h-5 w-5 ml-0.5" />
                                  </span>
                                </div>
                              </>
                            ) : (
                              <img src={post.media_url} alt={post.title} className="h-full w-full object-cover group-hover:scale-[1.02] transition-transform" />
                            )}
                            {isGif && (
                              <span className="absolute top-2 left-2 rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                GIF
                              </span>
                            )}
                          </button>
                        )}

                        <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                          <Link to={`/post/${post.slug}`} className="inline-flex items-center gap-1 font-semibold hover:text-emerald-700">
                            <Share2 className="h-3.5 w-3.5" /> {isTr ? "Tekil Link" : "Permalink"}
                          </Link>
                          {post.can_delete && (
                            <button type="button" onClick={() => deletePost(post)} className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline">
                              <Trash2 className="h-3.5 w-3.5" /> {isTr ? "Sil" : "Delete"}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {composerOpen && (
        <PostComposerModal
          mode="post"
          isTr={isTr}
          onClose={() => setComposerOpen(false)}
          onCreated={loadPosts}
        />
      )}

      {mediaItem && <MediaViewerModal item={mediaItem} onClose={() => setMediaItem(null)} />}
    </PublicShell>
  );
}
