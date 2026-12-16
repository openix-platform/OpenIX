import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Calendar, Check, Copy, Globe, Mail } from "lucide-react";
import { apiGet } from "../lib/api";
import { formatPortSpeed } from "../lib/format";
import { useI18n } from "../lib/i18n";
import TrafficChart from "../components/TrafficChart";
import MemberBadges from "../components/MemberBadges";
import MemberEmbedBuilder from "../components/MemberEmbedBuilder";

const VENDORS = [
  { id: "bird2", label: "BIRD 2 (Route Server)" },
  { id: "mikrotik", label: "MikroTik RouterOS v7" },
  { id: "frr", label: "FRRouting (FRR)" },
  { id: "arista", label: "Arista EOS (Switch Port)" },
];

function bgpBadgeClass(state) {
  const s = (state || "").toLowerCase();
  if (s === "established") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "configured" || s === "active" || s === "connect" || s === "opensent") {
    return "bg-amber-50 text-amber-800 border border-amber-200";
  }
  return "bg-slate-100 text-slate-600 border border-slate-200";
}

function copyTextSafe(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch { /* ignore */ }
  document.body.removeChild(ta);
  return Promise.resolve();
}

export default function MemberDetailPage() {
  const { id } = useParams();
  const { t } = useI18n();
  const [range, setRange] = useState("24h");
  const [vendor, setVendor] = useState("bird2");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setErr("");
    apiGet(`/members/${id}?range=${range}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setErr("");
      })
      .catch((e) => {
        if (!active) return;
        setData(null);
        setErr(e.message || "Member not found.");
      });
    return () => { active = false; };
  }, [id, range]);

  if (err) {
    return (
      <div className="space-y-4">
        <Link to="/members" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" /> {t("btn.back")}
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-2">
          <div className="text-sm font-bold text-red-800">Member Not Available</div>
          <p className="text-xs text-red-700">{err}</p>
          <Link to="/members" className="inline-flex items-center gap-1.5 mt-2 rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Return to Members Directory
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const m = data.member;
  const cfgText = data.configs?.[vendor] || "";
  const hasOptical =
    m.optical_rx_dbm !== null &&
    m.optical_rx_dbm !== undefined &&
    Number(m.optical_rx_dbm) !== 0;
  const websiteHref = m.website
    ? (/^https?:\/\//i.test(m.website) ? m.website : `https://${m.website}`)
    : "";

  const copyCfg = () => {
    copyTextSafe(cfgText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/members" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 mb-1">
            <ArrowLeft className="h-3.5 w-3.5" /> {t("btn.back")}
          </Link>
          <h1 className="text-xl font-bold text-slate-900 flex flex-wrap items-center gap-2" data-no-translate="1">
            <span className="font-mono text-sky-700">AS{m.asn}</span>
            <span>{m.name}</span>
            <MemberBadges isManrs={m.is_manrs_member} isEuroix={m.is_euroix_member} size="sm" />
            {(m.status || "active").toLowerCase() === "quarantine" && (
              <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-mono font-bold uppercase text-amber-800">
                QUARANTINE
              </span>
            )}
            {(m.status || "active").toLowerCase() === "suspended" && (
              <span className="inline-flex items-center rounded border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-mono font-bold uppercase text-red-700">
                SUSPENDED
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 font-mono" data-no-translate="1">
            {[
              m.switch_name || "Unassigned Switch",
              m.port_name ? `${m.port_name} (${formatPortSpeed(m.port_speed_mbps)})` : formatPortSpeed(m.port_speed_mbps),
              m.irr_as_set || `AS${m.asn}`,
              hasOptical ? `Rx ${m.optical_rx_dbm} dBm / Tx ${m.optical_tx_dbm ?? "—"} dBm` : null,
            ].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
          {["24h", "7d", "30d", "1y"].map((r) => (
            <button key={r} type="button" onClick={() => setRange(r)} className={`px-3 py-1 text-xs font-semibold rounded ${range === r ? "bg-slate-900 text-white" : "text-slate-600"}`}>
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Info cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-slate-500">IPv4 / IPv6</div>
          <div className="mt-1 font-mono font-semibold text-slate-900 break-all" data-no-translate="1">{m.ipv4 || "—"}</div>
          <div className="font-mono text-[11px] text-slate-500 break-all" data-no-translate="1">{m.ipv6 || "—"}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-slate-500">MAC &amp; BGP</div>
          <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">{m.mac_address || "—"}</div>
          <div className="mt-1">
            <span className={`inline-block rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${bgpBadgeClass(m.bgp_state)}`}>
              {m.bgp_state || "Unknown"}
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-slate-500">Prefixes (v4 / v6)</div>
          <div className="mt-1 font-mono font-semibold text-slate-900" data-no-translate="1">{m.prefixes_v4 ?? 0} / {m.prefixes_v6 ?? 0}</div>
          <div className="font-mono text-[11px] text-slate-500" data-no-translate="1">Max: {m.max_prefix_v4 ?? 0} / {m.max_prefix_v6 ?? 0}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-slate-500">RPKI &amp; Policy</div>
          <div className={`mt-1 inline-block rounded px-2 py-0.5 font-mono text-xs font-semibold uppercase ${
            m.rpki_status === "valid"
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : m.rpki_status === "invalid"
              ? "bg-red-50 text-red-700 border border-red-200"
              : m.rpki_status === "not-found"
              ? "bg-amber-50 text-amber-800 border border-amber-200"
              : "bg-slate-100 text-slate-600 border border-slate-200"
          }`}>{m.rpki_status || "not-found"}</div>
          <div className="text-[11px] text-slate-500 mt-1">{m.peering_policy || "—"} · RS: {m.rs_client ? "Yes" : "No"}</div>
        </div>
      </div>

      {/* Contact & Organization Metadata */}
      {(m.website || m.noc_email || m.joined_at) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex items-center gap-2.5 min-w-0">
            <Globe className="h-4 w-4 text-sky-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">Website</div>
              {websiteHref ? (
                <a href={websiteHref} target="_blank" rel="noreferrer" data-no-translate="1" className="font-mono font-semibold text-sky-700 hover:underline truncate block">
                  {m.website}
                </a>
              ) : (
                <div className="font-mono text-slate-500">—</div>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex items-center gap-2.5 min-w-0">
            <Mail className="h-4 w-4 text-sky-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">NOC Email</div>
              {m.noc_email ? (
                <a href={`mailto:${m.noc_email}`} data-no-translate="1" className="font-mono font-semibold text-sky-700 hover:underline truncate block">
                  {m.noc_email}
                </a>
              ) : (
                <div className="font-mono text-slate-500">—</div>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex items-center gap-2.5 min-w-0">
            <Calendar className="h-4 w-4 text-sky-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">Joined Exchange</div>
              <div className="font-mono font-semibold text-slate-900 truncate" data-no-translate="1">
                {m.joined_at ? String(m.joined_at).slice(0, 10) : "—"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Member Traffic Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900 mb-3" data-no-translate="1">AS{m.asn} · {m.shortname} ({range})</h2>
        <TrafficChart data={data.traffic} height={280} showStats />
      </div>

      {/* Embeddable Live Traffic Widget Customizer */}
      <MemberEmbedBuilder asn={m.asn} memberName={m.shortname || m.name} />

      {/* Multi-Vendor Config Generator */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex flex-wrap gap-1.5">
            {VENDORS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setVendor(v.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold border transition-colors ${
                  vendor === v.id ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={copyCfg}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t("btn.copied") : t("btn.copy")}
          </button>
        </div>
        <pre className="rounded-lg border border-slate-700 bg-[#0f172a] text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
          {cfgText}
        </pre>
      </div>
    </div>
  );
}
