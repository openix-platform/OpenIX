import React, { useEffect, useState } from "react";
import {
  Bot,
  Box,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  History,
  LayoutTemplate,
  Package,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";

const PACKAGE_ICON_MAP = {
  page_builder: { Icon: LayoutTemplate, accent: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  speedtest_engine: { Icon: Gauge, accent: "border-sky-200 bg-sky-50 text-sky-700" },
  contracts_pdf: { Icon: FileText, accent: "border-amber-200 bg-amber-50 text-amber-800" },
  ai_orchestrator_mcp: { Icon: Bot, accent: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  public_member_cards: { Icon: Users, accent: "border-sky-200 bg-sky-50 text-sky-700" },
  euroix_ixf_export: { Icon: Globe, accent: "border-emerald-200 bg-emerald-50 text-emerald-700" },
};

function SwitchToggle({ checked, onChange, disabled = false, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus:outline-none ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
      } ${
        checked
          ? "bg-emerald-600 border-emerald-600"
          : "bg-slate-300 border-slate-300"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

/**
 * Safely render inline Markdown bold (**text**) and inline code (`code`) into React elements.
 */
function renderInlineMarkdown(text) {
  if (!text) return null;
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function ReleaseNotesViewer({ markdown }) {
  const lines = String(markdown || "")
    .replace(/\r\n/g, "\n")
    .split("\n");

  const blocks = [];
  let bulletBuffer = [];

  const flushBullets = (keyPrefix) => {
    if (bulletBuffer.length > 0) {
      blocks.push(
        <ul key={`ul-${keyPrefix}`} className="space-y-2 pl-1">
          {bulletBuffer.map((item, i) => (
            <li key={i} className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span className="min-w-0 flex-1">{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ul>
      );
      bulletBuffer = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(idx);
      return;
    }
    if (line.startsWith("### ")) {
      flushBullets(idx);
      blocks.push(
        <h3 key={`h3-${idx}`} className="text-sm font-bold text-slate-900 pt-1">
          {renderInlineMarkdown(line.slice(4))}
        </h3>
      );
      return;
    }
    if (line.startsWith("## ")) {
      flushBullets(idx);
      blocks.push(
        <h2 key={`h2-${idx}`} className="text-base font-bold text-slate-900 pt-1">
          {renderInlineMarkdown(line.slice(3))}
        </h2>
      );
      return;
    }
    if (line.startsWith("# ")) {
      flushBullets(idx);
      blocks.push(
        <h2 key={`h1-${idx}`} className="text-base font-bold text-slate-900 pt-1">
          {renderInlineMarkdown(line.slice(2))}
        </h2>
      );
      return;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      bulletBuffer.push(line.slice(2).trim());
      return;
    }
    flushBullets(idx);
    blocks.push(
      <p key={`p-${idx}`} className="text-xs text-slate-700 leading-relaxed">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushBullets("end");

  if (blocks.length === 0) {
    return (
      <div className="text-xs text-slate-500 italic">
        No release notes available for this version.
      </div>
    );
  }

  return <div className="space-y-3">{blocks}</div>;
}

export default function AdminUpdatesPage() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [togglingPkgId, setTogglingPkgId] = useState(null);

  const [status, setStatus] = useState(null);
  const [autoUpdate, setAutoUpdate] = useState(false);
  const [releaseChannel, setReleaseChannel] = useState("stable");

  const applyStatusResponse = (data) => {
    setStatus(data);
    setAutoUpdate(Boolean(data?.auto_update_enabled));
    setReleaseChannel(data?.release_channel || "stable");
  };

  const loadStatus = async (force = false) => {
    if (force) setChecking(true);
    else setLoading(true);
    try {
      const data = await apiGet(force ? "/admin/updates/status?force=true" : "/admin/updates/status");
      applyStatusResponse(data);
      if (force) {
        toast({
          icon: data?.update_available ? "info" : "success",
          title: data?.update_available
            ? `New Release Available: v${data.latest_version}`
            : `Checked Releases — OpenIX v${data?.current_version || "4.0.0"} is up to date`,
          text:
            data?.source === "github_releases"
              ? t("Verified against OpenIX Official Release Channel.")
              : t("Loaded from local manifest."),
        });
      }
    } catch (ex) {
      swal({ icon: "error", title: t("Failed to Load Updates Status"), text: ex.message });
    } finally {
      setLoading(false);
      setChecking(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
  }, []);

  const saveConfig = async (e) => {
    if (e) e.preventDefault();
    setSavingCfg(true);
    try {
      await apiSend("/admin/updates/config", "PUT", {
        updater_auto_enabled: Boolean(autoUpdate),
        updater_release_channel: releaseChannel || "stable",
      });
      toast({ icon: "success", title: t("Update Settings Saved") });
      await loadStatus(false);
    } catch (ex) {
      swal({ icon: "error", title: t("Failed to Save Config"), text: ex.message });
    } finally {
      setSavingCfg(false);
    }
  };

  const applyOrStageUpdate = async () => {
    const targetVer = status?.latest_version || status?.current_version || "4.0.0";
    const ok = await swal({
      icon: status?.update_available ? "info" : "warning",
      title: status?.update_available
        ? `Apply / Stage OpenIX v${targetVer}?`
        : `Verify & Stage OpenIX v${targetVer}?`,
      text: status?.update_available
        ? `This verifies release v${targetVer} from the OpenIX Official Release Channel, queues the update, and records an entry in the Update Audit History.`
        : `OpenIX v${status?.current_version || "4.0.0"} already matches the latest release. Proceed to re-verify and log a staging check?`,
      confirmText: t("Apply / Stage Update"),
      cancelText: t("Cancel"),
    });
    if (!ok) return;

    setApplying(true);
    try {
      const res = await apiSend("/admin/updates/apply", "POST", {});
      await loadStatus(false);
      swal({
        icon: "success",
        title: `Release v${res?.applied_version || targetVer} Processed`,
        text: res?.message || "Update verified and staged successfully.",
      });
    } catch (ex) {
      swal({ icon: "error", title: "Update Staging Failed", text: ex.message });
    } finally {
      setApplying(false);
    }
  };

  const togglePackage = async (pkg) => {
    if (!status?.packages) return;
    const nextEnabled = !pkg.enabled;
    const nextPackagesList = status.packages.map((item) =>
      item.id === pkg.id ? { ...item, enabled: nextEnabled } : item
    );
    const packagesMap = {};
    nextPackagesList.forEach((item) => {
      packagesMap[item.id] = Boolean(item.enabled);
    });

    // Optimistic update
    setStatus((prev) => (prev ? { ...prev, packages: nextPackagesList } : prev));
    setTogglingPkgId(pkg.id);

    try {
      await apiSend("/admin/updates/config", "PUT", { packages: packagesMap });
      toast({
        icon: "success",
        title: `${pkg.name}: ${nextEnabled ? "Enabled" : "Disabled"}`,
        text: "Modular package state saved immediately.",
      });
    } catch (ex) {
      // Rollback on failure
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              packages: prev.packages.map((item) =>
                item.id === pkg.id ? { ...item, enabled: pkg.enabled } : item
              ),
            }
          : prev
      );
      swal({ icon: "error", title: "Package Toggle Failed", text: ex.message });
    } finally {
      setTogglingPkgId(null);
    }
  };

  if (loading && !status) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-slate-500">
        <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
        <span>Checking OpenIX release status &amp; modular packages...</span>
      </div>
    );
  }

  const currentVersion = status?.current_version || "4.0.0";
  const latestVersion = status?.latest_version || currentVersion;
  const updateAvailable = Boolean(status?.update_available);
  const packages = Array.isArray(status?.packages) ? status.packages : [];
  const enabledPkgCount = packages.filter((p) => p.enabled).length;
  const history = Array.isArray(status?.history) ? status.history : [];

  return (
    <div className="space-y-6 text-xs">
      {/* Top Release Status Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700">
                <Download className="h-4 w-4" />
              </span>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                System Updates &amp; Modular Feature Packages
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                  updateAvailable
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {updateAvailable ? (
                  <>
                    <Sparkles className="h-3 w-3" /> Update Available (v{latestVersion})
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3 w-3" /> Up to Date
                  </>
                )}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {t("Track official platform releases, stage upgrades, manage automatic updates, and enable or disable OpenIX")} v{currentVersion} {t("modular capability packages.")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadStatus(true)}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
              {checking ? t("Checking...") : t("Check for Updates")}
            </button>
            <button
              type="button"
              onClick={applyOrStageUpdate}
              disabled={applying}
              className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 font-semibold text-white disabled:opacity-60 ${
                updateAvailable
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-sky-600 hover:bg-sky-700"
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              {applying ? "Staging..." : "Apply / Stage Update"}
            </button>
          </div>
        </div>

        {/* Version Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between">
              <span>Current Installed Version</span>
              <Tag className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-slate-900">v{currentVersion}</span>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 uppercase">
                {releaseChannel}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between">
              <span>Latest Available Version</span>
              <GitBranch className="h-3.5 w-3.5 text-sky-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-slate-900">v{latestVersion}</span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                  updateAvailable
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {updateAvailable ? "NEW" : "LATEST"}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between">
              <span>Active Feature Packages</span>
              <Package className="h-3.5 w-3.5 text-indigo-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-xl font-bold text-slate-900">{enabledPkgCount}</span>
              <span className="text-[11px] text-slate-500">/ {packages.length} enabled</span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between">
              <span>Last Release Check</span>
              <Clock className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-1.5 font-mono text-xs font-bold text-slate-800 truncate">
              {status?.checked_at || "Just now"}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              Source: <span className="font-mono">{status?.source || "local_manifest"}</span>
            </div>
          </div>
        </div>

        {/* Updater Configuration Form */}
        <form
          onSubmit={saveConfig}
          className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
        >
          <div className="md:col-span-4 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Auto-Update</span>
              </div>
              <div className="text-[10px] text-slate-500">
                Automatically stage verified stable releases
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <SwitchToggle
                label="Auto-Update"
                checked={autoUpdate}
                onChange={setAutoUpdate}
              />
              <span className={`text-[10px] font-bold ${autoUpdate ? "text-emerald-700" : "text-slate-400"}`}>
                {autoUpdate ? "ON" : "OFF"}
              </span>
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="block font-semibold text-slate-700 mb-1">
              {t("Release Feed")}
            </label>
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="truncate">{t("Release Feed: OpenIX Official Stable Channel")}</span>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">
              Channel
            </label>
            <select
              value={releaseChannel}
              onChange={(e) => setReleaseChannel(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              <option value="stable">Stable</option>
              <option value="beta">Beta</option>
              <option value="nightly">Nightly</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={savingCfg}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {savingCfg ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </div>

      {/* English Release Notes / Changelog Viewer Panel */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <FileText className="h-4 w-4 text-sky-600" />
            <span>Release Notes &amp; Changelog (v{latestVersion})</span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            {status?.published_at && (
              <span className="font-mono">Published: {status.published_at.replace("T", " ").replace("Z", " UTC")}</span>
            )}
          </div>
        </div>
        <div className="p-5">
          <ReleaseNotesViewer markdown={status?.release_notes} />
        </div>
      </div>

      {/* Modular Feature Packages Grid (6 Cards) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Package className="h-4 w-4 text-emerald-600" />
              <span>Modular Feature Packages ({packages.length})</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Instantly toggle individual OpenIX v{currentVersion} subsystems ON or OFF. Changes save immediately to platform configuration.
            </p>
          </div>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
            {enabledPkgCount} of {packages.length} Active
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {packages.map((pkg) => {
            const meta = PACKAGE_ICON_MAP[pkg.id] || {
              Icon: Box,
              accent: "border-slate-200 bg-slate-100 text-slate-700",
            };
            const Icon = meta.Icon;
            const busy = togglingPkgId === pkg.id;

            return (
              <div
                key={pkg.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors shadow-sm ${
                  pkg.enabled
                    ? "border-slate-200 bg-white"
                    : "border-slate-200 bg-slate-50/70 opacity-85"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.accent}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-bold text-slate-900 leading-snug">{pkg.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                            v{pkg.version || currentVersion}
                          </span>
                          <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                            {pkg.category}
                          </span>
                        </div>
                      </div>
                    </div>

                    <SwitchToggle
                      label={`Toggle ${pkg.name}`}
                      checked={Boolean(pkg.enabled)}
                      disabled={busy}
                      onChange={() => togglePackage(pkg)}
                    />
                  </div>

                  <p className="text-[11px] text-slate-600 leading-relaxed">{pkg.description}</p>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[10px]">
                  <span className="font-mono text-slate-400">{pkg.id}</span>
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      pkg.enabled ? "text-emerald-700" : "text-slate-500"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        pkg.enabled ? "bg-emerald-500" : "bg-slate-400"
                      }`}
                    />
                    {busy ? "Saving..." : pkg.enabled ? "ACTIVE" : "DISABLED"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Update Audit History List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <History className="h-4 w-4 text-slate-500" />
            <span>Update Audit History ({history.length})</span>
          </div>
          <span className="text-[11px] text-slate-500">Most recent releases &amp; staging events</span>
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            No update history entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((item, idx) => (
              <div key={`${item.version}-${idx}`} className="p-4 flex flex-col sm:flex-row sm:items-start gap-3">
                <div className="flex items-center gap-2 shrink-0 sm:w-44">
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-mono text-[11px] font-bold text-emerald-700">
                    <Tag className="h-3 w-3" /> v{item.version}
                  </span>
                  {idx === 0 && (
                    <span className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 uppercase">
                      Latest
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="h-3 w-3" /> {item.applied_at || "—"}
                    </span>
                    {item.applied_by && (
                      <span>
                        Applied by: <strong className="text-slate-700">{item.applied_by}</strong>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {item.notes || "Release verified and applied."}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
