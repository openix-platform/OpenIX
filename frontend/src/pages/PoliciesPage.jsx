import React, { useEffect, useState } from "react";
import { NavLink, useOutletContext, useParams } from "react-router-dom";
import { FileCheck2, Globe, Mail, Network, ShieldCheck, Trash2, UserCheck, Users } from "lucide-react";
import { apiGet } from "../lib/api";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";

const POLICY_PAGES = [
  { slug: "peering", key: "peering_policy", icon: ShieldCheck, titleKey: "pol.peering", fallbackTitle: "Peering Request & Anti-Spam Policy" },
  { slug: "user", key: "user_policy", icon: UserCheck, titleKey: "pol.user", fallbackTitle: "User Account Policy" },
  { slug: "service", key: "service_policy", icon: FileCheck2, titleKey: "pol.service", fallbackTitle: "Exchange Service & MANRS Policy" },
  { slug: "membership", key: "membership_policy", icon: Users, titleKey: "pol.membership", fallbackTitle: "Membership Policy" },
  { slug: "deletion", key: "deletion_policy", icon: Trash2, titleKey: "pol.deletion", fallbackTitle: "Account Deletion & GDPR Erasure Policy" },
];

const THEME_ACCENT = {
  "sidebar-classic": { pill: "bg-sky-700 text-white", iconBg: "bg-sky-50 text-sky-700", iconText: "text-sky-700" },
  "header-topbar": { pill: "bg-emerald-700 text-white", iconBg: "bg-emerald-50 text-emerald-700", iconText: "text-emerald-700" },
  "mega-menu": { pill: "bg-emerald-700 text-white", iconBg: "bg-emerald-50 text-emerald-700", iconText: "text-emerald-700" },
  "compact-rail": { pill: "bg-slate-900 text-white", iconBg: "bg-slate-100 text-slate-800", iconText: "text-slate-700" },
};

export default function PoliciesPage({ publicStandalone = false }) {
  const { slug = "peering" } = useParams();
  const outletCtx = useOutletContext() || {};
  const { t, lang } = useI18n();
  const [pol, setPol] = useState(null);
  const [err, setErr] = useState("");
  const [settings, setSettings] = useState(outletCtx.settings || null);

  useEffect(() => {
    let active = true;
    setErr("");
    apiGet(`/policies?lang=${encodeURIComponent(lang || "en")}`)
      .then((res) => {
        if (!active) return;
        setPol(res);
        setErr("");
      })
      .catch((e) => {
        if (!active) return;
        setErr(e.message || "Failed to load exchange policies.");
      });
    if (!outletCtx.settings) {
      apiGet("/settings").then((s) => { if (active) setSettings(s); }).catch(() => {});
    } else {
      setSettings(outletCtx.settings);
    }
    return () => { active = false; };
  }, [outletCtx.settings, lang]);

  const current = POLICY_PAGES.find((p) => p.slug === slug) || POLICY_PAGES[0];
  const Icon = current.icon;
  const basePath = publicStandalone ? "/legal" : "/policies";
  const themeKey = settings?.theme_layout || "mega-menu";
  const accent = THEME_ACCENT[themeKey] || THEME_ACCENT["mega-menu"];

  const entry = pol?.structured?.[current.key];
  const meta = pol?.meta || {};
  const hasEmail = Boolean(meta.noc_email && meta.noc_email !== "—");
  const hasWebsite = Boolean(meta.website && meta.website !== "—");
  const websiteHref = hasWebsite
    ? (/^https?:\/\//i.test(meta.website) ? meta.website : `https://${meta.website}`)
    : "";

  const bodyContent = (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("nav.policies")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {meta.ixp_name || settings?.ixp_name || "Internet Exchange"} — Governance, Anti-Spam Peering, MANRS Routing &amp; GDPR Compliance
          </p>
        </div>
        {meta.ixp_asn ? (
          <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-mono" data-no-translate="1">
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700">
              AS{meta.ixp_asn}
            </span>
            {meta.vlan_id ? (
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-600">
                VLAN {meta.vlan_id}
              </span>
            ) : null}
            {meta.city && meta.city !== "—" ? (
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-600">
                {meta.city}, {meta.country}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Live Auto-Populated Exchange Governance Parameters (Email-Only NOC — Zero Phone Numbers) */}
      {pol?.meta && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              <Network className={`h-3.5 w-3.5 ${accent.iconText}`} /> Peering LAN
            </div>
            <div className="mt-1 font-mono font-semibold text-slate-900 truncate" data-no-translate="1">{meta.peering_lan_v4 || "—"}</div>
            <div className="font-mono text-[11px] text-slate-500 truncate" data-no-translate="1">{meta.peering_lan_v6 || "—"}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              <Mail className={`h-3.5 w-3.5 ${accent.iconText}`} /> NOC &amp; Abuse Contact
            </div>
            {hasEmail ? (
              <a href={`mailto:${meta.noc_email}`} data-no-translate="1" className="mt-1 block font-mono font-semibold text-emerald-700 hover:underline truncate">
                {meta.noc_email}
              </a>
            ) : (
              <div className="mt-1 font-mono font-semibold text-slate-900 truncate">—</div>
            )}
            <div className="text-[11px] text-slate-500">24/7 Email &amp; Ticket Operations Desk</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              <Globe className={`h-3.5 w-3.5 ${accent.iconText}`} /> Official Website
            </div>
            {hasWebsite ? (
              <a href={websiteHref} target="_blank" rel="noreferrer" data-no-translate="1" className="mt-1 block font-mono font-semibold text-emerald-700 hover:underline truncate">
                {meta.website}
              </a>
            ) : (
              <div className="mt-1 font-mono font-semibold text-slate-900 truncate">—</div>
            )}
            <div className="text-[11px] text-slate-500" data-no-translate="1">
              {meta.ixp_shortname}{meta.city && meta.city !== "—" ? ` · ${meta.city}, ${meta.country}` : ""}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
        {/* Policy Suite Navigation */}
        <nav className="space-y-1.5">
          {POLICY_PAGES.map((p) => {
            const PIcon = p.icon;
            return (
              <NavLink
                key={p.slug}
                to={`${basePath}/${p.slug}`}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? `${accent.pill} shadow-sm`
                      : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`
                }
              >
                <PIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">{t(p.titleKey) !== p.titleKey ? t(p.titleKey) : p.fallbackTitle}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Active Policy Document */}
        <article className="md:col-span-3 rounded-lg border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${accent.iconBg}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {t(current.titleKey) !== current.titleKey ? t(current.titleKey) : current.fallbackTitle}
              </h2>
              <div className="text-[11px] font-mono text-slate-500" data-no-translate="1">
                {meta.ixp_name || settings?.ixp_name || "Exchange"} · {basePath}/{current.slug}
              </div>
            </div>
          </div>

          {err ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">{err}</div>
          ) : !pol ? (
            <div className="py-10 text-center text-xs text-slate-500">{t("common.loading")}</div>
          ) : entry?.custom ? (
            <div className="text-sm text-slate-700 leading-7 whitespace-pre-wrap">{entry.custom}</div>
          ) : entry?.sections ? (
            <div className="space-y-4">
              {entry.sections.map((sec, idx) => (
                <section key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                  <h3 className="text-sm font-bold text-slate-900">{sec.heading}</h3>
                  <p className="text-xs sm:text-sm text-slate-700 leading-6">{sec.body}</p>
                </section>
              ))}
            </div>
          ) : (
            <div className="text-sm text-slate-700 leading-7 whitespace-pre-wrap">{pol[current.key]}</div>
          )}
        </article>
      </div>
    </div>
  );

  // Inside authenticated Layout, render pure content inheriting active portal shell.
  if (!publicStandalone) {
    return bodyContent;
  }

  // Public standalone view (/legal/*) wraps in PublicShell so the FULL Corporate Mega-Menu & Footer stay intact!
  return (
    <PublicShell exchangeOverride={settings}>
      <div className="bg-slate-50 min-h-full">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          {bodyContent}
        </div>
      </div>
    </PublicShell>
  );
}
