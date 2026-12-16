import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Activity,
  Building2,
  Check,
  Copy,
  Globe,
  Lock,
  Mail,
  MapPin,
  Network,
  ShieldCheck,
  User,
} from "lucide-react";
import { apiGet } from "../lib/api";
import { formatPortSpeed } from "../lib/format";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";
import MemberBadges from "../components/MemberBadges";
import RouterVendorBadge from "../components/RouterVendorBadge";
import TrafficChart from "../components/TrafficChart";

export default function PublicProfilePage() {
  const { slug = "" } = useParams();
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");

  const [prof, setProf] = useState(null);
  const [traffic, setTraffic] = useState(null);
  const [range, setRange] = useState("24h");
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);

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

  const websiteHref = prof?.website
    ? (/^https?:\/\//i.test(prof.website) ? prof.website : `https://${prof.website}`)
    : "";
  const routerVendor = prof?.member?.router_vendor || prof?.router_vendor || "";
  const routerModel = prof?.member?.router_model || prof?.router_model || "";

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
                      <div className={`${prof.visibility?.show_cover !== false ? "-mt-14 sm:-mt-16 relative z-10" : ""} h-24 w-24 sm:h-28 sm:w-28 rounded-2xl border-4 border-white dark:border-slate-900 bg-slate-100 shadow-md overflow-hidden flex items-center justify-center shrink-0`}>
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
                  {prof.contact_email && (
                    <a href={`mailto:${prof.contact_email}`} className="inline-flex items-center gap-1.5 hover:text-slate-900 font-mono">
                      <Mail className="h-3.5 w-3.5 text-slate-400" /> {prof.contact_email}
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
              </div>
            </div>

            {/* Bio & Peering Cards Grid */}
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
          </div>
        </div>
      )}
    </PublicShell>
  );
}
