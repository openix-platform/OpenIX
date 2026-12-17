import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Lock,
  Moon,
  Network,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import PublicShell from "../components/PublicShell";
import PeeringDBLogo from "../components/PeeringDBLogo";
import OpenIXMark from "../components/OpenIXMark";
import LanguagePicker from "../components/LanguagePicker";
import { apiGet } from "../lib/api";
import { useAlerts } from "../lib/alerts";

const PEERINGDB_APPS_URL = "https://www.peeringdb.com/oauth2/applications/";
const OAUTH_SCOPES = "profile email networks";

export default function PeeringDbGuidePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const alerts = useAlerts();
  const [copiedKey, setCopiedKey] = useState("");
  const fromSetup = searchParams.get("from") === "setup";
  const [setupCompleted, setSetupCompleted] = useState(() => {
    if (typeof window !== "undefined" && window.__OPENIX_BOOT__?.setup_status) {
      return Boolean(window.__OPENIX_BOOT__.setup_status.setup_completed);
    }
    return fromSetup ? false : null;
  });
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("openix_color_mode") === "dark";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (fromSetup || setupCompleted !== null) return undefined;
    let cancelled = false;
    apiGet("/setup/status")
      .then((s) => {
        if (!cancelled) setSetupCompleted(Boolean(s?.setup_completed));
      })
      .catch(() => {
        if (!cancelled) setSetupCompleted(true);
      });
    return () => {
      cancelled = true;
    };
  }, [fromSetup, setupCompleted]);

  const isStandalone = fromSetup || setupCompleted === false;

  useEffect(() => {
    if (!isStandalone) return;
    document.documentElement.classList.toggle("dark", dark);
  }, [isStandalone, dark]);

  const toggleStandaloneDark = () => {
    const next = !dark;
    setDark(next);
    try {
      localStorage.setItem("openix_color_mode", next ? "dark" : "light");
    } catch {
      /* ignore */
    }
  };

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://portal.your-ixp.net";
  const redirectUri = `${origin}/api/v1/auth/peeringdb/callback`;

  const copyText = async (key, value, label) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setCopiedKey(key);
      if (alerts?.toast) {
        alerts.toast({ icon: "success", title: "Copied to Clipboard", text: `${label} copied.` });
      }
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2200);
    } catch {
      if (alerts?.toast) {
        alerts.toast({ icon: "warning", title: "Copy Manually", text: value });
      }
    }
  };

  const handleBack = () => {
    if (window.opener || fromSetup) {
      window.close();
      setTimeout(() => {
        if (!window.closed) {
          navigate(isStandalone ? "/setup" : "/", { replace: true });
        }
      }, 120);
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(isStandalone ? "/setup" : "/");
    }
  };

  const content = (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8 text-xs min-w-0">
      {/* Top Navigation Bar & Title */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {window.opener || fromSetup ? (
              <>
                <X className="h-3.5 w-3.5" /> Close / Back to Setup
              </>
            ) : (
              <>
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </>
            )}
          </button>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" /> IXP Administrator Setup Guide
          </div>
        </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="h-11 w-11 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                <PeeringDBLogo className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                  PeeringDB OAuth2 Application Setup
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Connect your OpenIX Exchange Portal to PeeringDB for verified ASN authentication and automated network synchronization.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Step 1 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <span className="h-7 w-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div className="min-w-0 space-y-2 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Open the PeeringDB OAuth2 Applications Console
              </h2>
              <p className="text-slate-600 leading-relaxed">
                Sign in with your PeeringDB administrator account, open the OAuth2 Applications portal below, and click{" "}
                <span className="font-semibold text-slate-900">&quot;New Application&quot;</span> (or{" "}
                <span className="font-semibold text-slate-900">&quot;Click here to register a new application&quot;</span>).
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <a
                  href={PEERINGDB_APPS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <PeeringDBLogo className="h-4 w-4" />
                  Open PeeringDB OAuth2 Applications
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <span className="font-mono text-[11px] text-slate-500 break-all" data-no-translate="1">
                  {PEERINGDB_APPS_URL}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Step 2 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <span className="h-7 w-7 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <div className="min-w-0 space-y-3 flex-1">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Configure Required OAuth2 Application Parameters
                </h2>
                <p className="text-slate-600 mt-0.5 leading-relaxed">
                  Fill in the exact Redirect URI, Client Type, Authorization Grant Type, and Scopes shown below so callbacks validate cleanly.
                </p>
              </div>

              {/* Exact Redirect URI Box with 1-Click Copy */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sky-800">
                    Exact Redirect URI
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("redirect", redirectUri, "Redirect URI")}
                    className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                  >
                    {copiedKey === "redirect" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy Redirect URI
                      </>
                    )}
                  </button>
                </div>
                <div
                  className="rounded-lg border border-sky-200 bg-white px-3 py-2.5 font-mono text-xs font-semibold text-slate-900 break-all"
                  data-no-translate="1"
                >
                  {redirectUri}
                </div>
              </div>

              {/* Other Required Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Client Type</div>
                  <div className="font-mono text-xs font-bold text-slate-900" data-no-translate="1">
                    Confidential
                  </div>
                  <div className="text-[11px] text-slate-500">Server-side token exchange</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Authorization Grant Type
                  </div>
                  <div className="font-mono text-xs font-bold text-slate-900" data-no-translate="1">
                    Authorization code
                  </div>
                  <div className="text-[11px] text-slate-500">Standard OAuth 2.0 flow</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Scopes</span>
                    <button
                      type="button"
                      onClick={() => copyText("scopes", OAUTH_SCOPES, "OAuth Scopes")}
                      className="text-[10px] font-semibold text-sky-600 hover:underline inline-flex items-center gap-0.5"
                    >
                      {copiedKey === "scopes" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1" data-no-translate="1">
                    {OAUTH_SCOPES.split(" ").map((sc) => (
                      <span
                        key={sc}
                        className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-700"
                      >
                        {sc}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Step 3: Visual SVG/HTML Illustration Mapping PeeringDB Form -> OpenIX Setup Wizard */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <span className="h-7 w-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <div className="min-w-0 space-y-1 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Copy Client ID &amp; Client Secret into OpenIX Setup Wizard
              </h2>
              <p className="text-slate-600 leading-relaxed">
                Before saving the PeeringDB form, copy the generated <span className="font-semibold text-slate-900">Client ID</span> and{" "}
                <span className="font-semibold text-slate-900">Client Secret</span> (PeeringDB hashes the secret after creation) and paste them into the matching fields in OpenIX Setup Wizard or{" "}
                <span className="font-mono text-slate-800" data-no-translate="1">Admin → Settings</span>.
              </p>
            </div>
          </div>

          {/* Responsive Visual Mapping Diagram */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="grid grid-cols-1 md:grid-cols-11 gap-4 items-center">
              {/* Left Mock Card: PeeringDB Application Form */}
              <div className="md:col-span-6 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden min-w-0">
                {/* Browser Window Bar */}
                <div className="border-b border-slate-200 bg-slate-100 px-3.5 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <div
                    className="flex items-center gap-1.5 rounded bg-white border border-slate-200 px-2.5 py-0.5 text-[10px] font-mono text-slate-500 truncate min-w-0"
                    data-no-translate="1"
                  >
                    <Lock className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                    <span className="truncate">peeringdb.com/oauth2/applications/register/</span>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <PeeringDBLogo className="h-4 w-4" withWordmark />
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      New Application
                    </span>
                  </div>

                  {/* Field: Name */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-500">Name</div>
                    <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700">
                      OpenIX Exchange Portal
                    </div>
                  </div>

                  {/* Field: Client ID (Highlighted Callout #1) */}
                  <div className="rounded-lg border-2 border-emerald-400 bg-emerald-50/60 p-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                        Client id
                      </span>
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white shrink-0">
                        FIELD A
                      </span>
                    </div>
                    <div
                      className="rounded border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 select-none overflow-hidden"
                      aria-label="Blurred placeholder Client ID"
                      data-no-translate="1"
                    >
                      <span className="blur-[3px] inline-block max-w-full truncate">pdb_9xK4mN8pQ2rT7vW1zA5cE3gH</span>
                    </div>
                  </div>

                  {/* Field: Client Secret (Highlighted Callout #2) */}
                  <div className="rounded-lg border-2 border-sky-400 bg-sky-50/60 p-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-sky-800 uppercase tracking-wider">
                        Client secret
                      </span>
                      <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold text-white shrink-0">
                        FIELD B
                      </span>
                    </div>
                    <div
                      className="rounded border border-sky-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 select-none overflow-hidden"
                      aria-label="Blurred placeholder Client Secret"
                      data-no-translate="1"
                    >
                      <span className="blur-[3px] inline-block max-w-full truncate">sec_L8wY4nB2vM6jK9dF1sP0xR3tU7q</span>
                    </div>
                  </div>

                  {/* Compact summary of remaining form fields */}
                  <div className="grid grid-cols-2 gap-2 pt-0.5 text-[10px]">
                    <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5">
                      <span className="text-slate-400 block">Client type</span>
                      <span className="font-mono font-semibold text-slate-700" data-no-translate="1">
                        Confidential
                      </span>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5">
                      <span className="text-slate-400 block">Grant type</span>
                      <span className="font-mono font-semibold text-slate-700" data-no-translate="1">
                        Authorization code
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px]">
                    <span className="text-slate-400 block">Redirect uris</span>
                    <span className="font-mono font-semibold text-slate-700 break-all" data-no-translate="1">
                      {redirectUri}
                    </span>
                  </div>
                </div>
              </div>

              {/* Center Visual Callout Arrows (SVG on desktop, compact down indicator on mobile) */}
              <div className="md:col-span-1 flex items-center justify-center py-1">
                <svg
                  viewBox="0 0 64 160"
                  className="hidden md:block w-12 h-40 shrink-0"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  {/* Top emerald arrow (Client ID -> Field A) */}
                  <path
                    d="M4 46 C 24 46, 36 46, 54 46"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M49 40 L57 46 L49 52"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Bottom sky arrow (Client Secret -> Field B) */}
                  <path
                    d="M4 114 C 24 114, 36 114, 54 114"
                    stroke="#0284C7"
                    strokeWidth="2.5"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M49 108 L57 114 L49 120"
                    stroke="#0284C7"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                <div className="md:hidden inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-600">
                  <ArrowDown className="h-3.5 w-3.5 text-emerald-600" /> Map fields to OpenIX
                </div>
              </div>

              {/* Right Mock Card: OpenIX Setup Wizard Target Fields */}
              <div className="md:col-span-4 rounded-xl border border-slate-200 bg-white shadow-sm p-4 space-y-3.5 min-w-0">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
                  <div className="h-6 w-6 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <KeyRound className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">OpenIX Setup Wizard</div>
                    <div className="text-[10px] text-slate-500">PeeringDB OAuth2 Settings</div>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-300 bg-emerald-50/50 p-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-emerald-800 uppercase">PeeringDB Client ID</span>
                    <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white shrink-0">
                      ← FIELD A
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Paste the <span className="font-mono font-semibold text-slate-800">Client id</span> from PeeringDB here.
                  </div>
                </div>

                <div className="rounded-lg border border-sky-300 bg-sky-50/50 p-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-sky-800 uppercase">PeeringDB Client Secret</span>
                    <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold text-white shrink-0">
                      ← FIELD B
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Paste the <span className="font-mono font-semibold text-slate-800">Client secret</span> immediately before saving PeeringDB.
                  </div>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 leading-relaxed">
                  <strong>Important:</strong> Save your PeeringDB application right after copying the Client Secret—PeeringDB will not display the plain secret again.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Step 4: Auto-Sync Reminder */}
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <span className="h-7 w-7 rounded-lg bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0">
              4
            </span>
            <div className="min-w-0 space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-emerald-900">
                  Automatic PeeringDB Profile &amp; ASN Synchronization
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <Sparkles className="h-3 w-3" /> Zero Manual Entry
                </span>
              </div>
              <p className="text-emerald-800 leading-relaxed">
                Once your PeeringDB OAuth2 credentials are saved in OpenIX, every time a network operator signs in with PeeringDB, OpenIX automatically synchronizes missing account metadata directly from their verified PeeringDB record:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                <div className="rounded-xl border border-emerald-200 bg-white p-3 flex items-start gap-2">
                  <Building2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">Organization Name</div>
                    <div className="text-[11px] text-slate-500">Auto-fills missing company names</div>
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-white p-3 flex items-start gap-2">
                  <Network className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">Authorized ASNs</div>
                    <div className="text-[11px] text-slate-500">Verifies multi-ASN ownership</div>
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-white p-3 flex items-start gap-2">
                  <Globe className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">Websites</div>
                    <div className="text-[11px] text-slate-500">Syncs official network URLs</div>
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-white p-3 flex items-start gap-2">
                  <RefreshCw className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">IRR AS-SETs</div>
                    <div className="text-[11px] text-slate-500">Populates routing filter sets</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {window.opener || fromSetup ? (
              <>
                <X className="h-3.5 w-3.5" /> Close &amp; Return to Setup
              </>
            ) : (
              <>
                <ArrowLeft className="h-3.5 w-3.5" /> Return to Previous Page
              </>
            )}
          </button>
          <a
            href={PEERINGDB_APPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Go to PeeringDB OAuth2 Console <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <OpenIXMark className="h-7 w-7 text-sky-600 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">OpenIX Setup Documentation</div>
                <div className="text-[11px] text-slate-500 truncate">PeeringDB OAuth2 Integration Guide</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <LanguagePicker />
              <button
                type="button"
                onClick={toggleStandaloneDark}
                aria-label={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                title={dark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 shadow-sm"
              >
                {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
              >
                {window.opener || fromSetup ? <X className="h-3.5 w-3.5" /> : <ArrowLeft className="h-3.5 w-3.5" />}
                <span>{window.opener || fromSetup ? "Close" : "Back"}</span>
              </button>
            </div>
          </div>
        </header>
        <main>{content}</main>
      </div>
    );
  }

  return <PublicShell>{content}</PublicShell>;
}
