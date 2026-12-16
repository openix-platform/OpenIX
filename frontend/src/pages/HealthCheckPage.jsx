import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Network,
  Play,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";

function copyTextSafe(text) {
  if (!text) return Promise.resolve();
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).catch(() => {});
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    // ignore
  }
  document.body.removeChild(ta);
  return Promise.resolve();
}

function getGradeVisuals(grade) {
  const g = String(grade || "F").toUpperCase();
  if (g === "A+" || g === "A") {
    return {
      ring: "border-emerald-300 bg-emerald-50 text-emerald-700",
      bar: "bg-emerald-600",
      pill: "border-emerald-200 bg-emerald-50 text-emerald-700",
      stroke: "#059669",
    };
  }
  if (g === "B+" || g === "B") {
    return {
      ring: "border-sky-300 bg-sky-50 text-sky-700",
      bar: "bg-sky-600",
      pill: "border-sky-200 bg-sky-50 text-sky-700",
      stroke: "#0284c7",
    };
  }
  if (g === "C") {
    return {
      ring: "border-amber-300 bg-amber-50 text-amber-800",
      bar: "bg-amber-500",
      pill: "border-amber-200 bg-amber-50 text-amber-800",
      stroke: "#d97706",
    };
  }
  return {
    ring: "border-red-300 bg-red-50 text-red-700",
    bar: "bg-red-600",
    pill: "border-red-200 bg-red-50 text-red-700",
    stroke: "#dc2626",
  };
}

function getStatusVisuals(status) {
  if (status === "pass") {
    return {
      label: "PASS",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
      dotClass: "bg-emerald-500",
      Icon: CheckCircle2,
      iconClass: "text-emerald-600",
    };
  }
  if (status === "partial") {
    return {
      label: "PARTIAL",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
      dotClass: "bg-amber-500",
      Icon: AlertTriangle,
      iconClass: "text-amber-600",
    };
  }
  return {
    label: "MISSING",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-500",
    Icon: XCircle,
    iconClass: "text-red-600",
  };
}

const CATEGORY_ICONS = {
  registries: Globe,
  routing: Network,
  infrastructure: Server,
  operations: ShieldCheck,
};

function formatUtcStamp(iso) {
  if (!iso) return "";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/**
 * Safe lightweight inline Markdown renderer (zero dangerouslySetInnerHTML).
 * Supports **bold**, `code`, and clickable https:// URLs.
 */
function renderInlineMd(text) {
  if (!text) return null;
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)<>]+)/g;
  const parts = String(text).split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          data-no-translate="1"
          className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800 break-all"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^https?:\/\//.test(part)) {
      const cleaned = part.replace(/[.,;:]+$/, "");
      const trailing = part.slice(cleaned.length);
      return (
        <React.Fragment key={idx}>
          <a
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            data-no-translate="1"
            className="inline-flex items-center gap-0.5 font-medium text-sky-700 hover:underline break-all"
          >
            <span>{cleaned}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function CodeBlock({ lang, code }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    copyTextSafe(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0f172a] overflow-hidden my-2" data-no-translate="1">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900/90 text-[10px] font-mono text-slate-400">
        <span className="uppercase tracking-wider">{lang || "config"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="p-3 text-[11px] font-mono text-slate-100 overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Safe block-level Markdown renderer (headings, fenced code blocks, ordered & bullet lists, paragraphs).
 */
function SafeMarkdown({ content }) {
  const blocks = useMemo(() => {
    const rawLines = String(content || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < rawLines.length) {
      const rawLine = rawLines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith("```")) {
        const lang = trimmed.slice(3).trim();
        const codeLines = [];
        i += 1;
        while (i < rawLines.length && !rawLines[i].trim().startsWith("```")) {
          codeLines.push(rawLines[i]);
          i += 1;
        }
        i += 1; // skip closing fence
        out.push({ type: "code", lang, code: codeLines.join("\n") });
        continue;
      }

      // Headings
      if (trimmed.startsWith("### ")) {
        out.push({ type: "h3", text: trimmed.slice(4).trim() });
        i += 1;
        continue;
      }
      if (trimmed.startsWith("## ")) {
        out.push({ type: "h2", text: trimmed.slice(3).trim() });
        i += 1;
        continue;
      }
      if (trimmed.startsWith("# ")) {
        out.push({ type: "h2", text: trimmed.slice(2).trim() });
        i += 1;
        continue;
      }

      // Numbered list item (can have nested bullets below it, handled cleanly as distinct blocks)
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (numMatch) {
        out.push({ type: "step", num: numMatch[1], text: numMatch[2] });
        i += 1;
        continue;
      }

      // Unordered list block
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        const items = [];
        while (i < rawLines.length) {
          const t = rawLines[i].trim();
          if (t.startsWith("- ") || t.startsWith("* ")) {
            items.push(t.slice(2).trim());
            i += 1;
          } else {
            break;
          }
        }
        out.push({ type: "ul", items });
        continue;
      }

      // Regular paragraph
      out.push({ type: "p", text: trimmed });
      i += 1;
    }
    return out;
  }, [content]);

  return (
    <div className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
      {blocks.map((blk, idx) => {
        if (blk.type === "code") {
          return <CodeBlock key={idx} lang={blk.lang} code={blk.code} />;
        }
        if (blk.type === "h2") {
          return (
            <h3 key={idx} className="text-sm font-bold text-slate-900 pt-1">
              {renderInlineMd(blk.text)}
            </h3>
          );
        }
        if (blk.type === "h3") {
          return (
            <h4 key={idx} className="text-xs font-bold uppercase tracking-wide text-slate-800 pt-1">
              {renderInlineMd(blk.text)}
            </h4>
          );
        }
        if (blk.type === "step") {
          return (
            <div key={idx} className="flex items-start gap-2.5 pt-1">
              <span
                data-no-translate="1"
                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-[10px] font-bold text-slate-700"
              >
                {blk.num}
              </span>
              <div className="min-w-0 flex-1 font-medium text-slate-800">{renderInlineMd(blk.text)}</div>
            </div>
          );
        }
        if (blk.type === "ul") {
          return (
            <ul key={idx} className="space-y-1.5 pl-4">
              {blk.items.map((item, liIdx) => (
                <li key={liIdx} className="flex items-start gap-2 text-xs text-slate-700">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                  <span className="min-w-0 flex-1">{renderInlineMd(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="text-xs text-slate-700 leading-relaxed">
            {renderInlineMd(blk.text)}
          </p>
        );
      })}
    </div>
  );
}

function As112InlineForm({ config, onSaved }) {
  const { toast } = useAlerts();
  const [enabled, setEnabled] = useState(Boolean(config?.as112_enabled));
  const [ipv4, setIpv4] = useState(config?.as112_ipv4 || "");
  const [ipv6, setIpv6] = useState(config?.as112_ipv6 || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(Boolean(config?.as112_enabled));
    setIpv4(config?.as112_ipv4 || "");
    setIpv6(config?.as112_ipv6 || "");
  }, [config?.as112_enabled, config?.as112_ipv4, config?.as112_ipv6]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiSend("/admin/health-check/as112", "PUT", {
        as112_enabled: enabled,
        as112_ipv4: ipv4.trim(),
        as112_ipv6: ipv6.trim(),
      });
      toast({
        icon: "success",
        title: "AS112 Configuration Saved",
        text: enabled
          ? "AS112 service enabled and IXP readiness grade recalculated."
          : "AS112 service disabled and readiness grade updated.",
      });
      if (onSaved && res?.audit) {
        onSaved(res.audit);
      }
    } catch (err) {
      toast({
        icon: "error",
        title: "Failed to Save AS112",
        text: err?.message || "Please verify your IPv4/IPv6 addresses.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-sky-700" />
          <span className="text-xs font-bold text-slate-900">Configure AS112 Service</span>
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-sky-500"
          />
          <span className="text-xs font-semibold text-slate-800">Enable AS112</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            AS112 IPv4 (Peering LAN)
          </label>
          <input
            type="text"
            value={ipv4}
            onChange={(e) => setIpv4(e.target.value)}
            placeholder="e.g. 192.0.2.112"
            data-no-translate="1"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:border-sky-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            AS112 IPv6 (Peering LAN)
          </label>
          <input
            type="text"
            value={ipv6}
            onChange={(e) => setIpv6(e.target.value)}
            placeholder="e.g. 2001:db8::112"
            data-no-translate="1"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-slate-500">
          {config?.detected_as112_member
            ? "Active AS112 peer also detected in your Members directory."
            : "Saving immediately updates settings and recalculates your IXP Grade."}
        </span>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
        >
          {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span>{saving ? "Saving..." : "Save AS112"}</span>
        </button>
      </div>
    </form>
  );
}

function CheckCard({ item, expanded, onToggle, adminMode, as112Config, onAuditUpdate }) {
  const st = getStatusVisuals(item.status);
  const StatusIcon = st.Icon;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden transition-shadow hover:shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full text-left px-4 py-3.5 flex items-start sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="mt-0.5 shrink-0">
            <StatusIcon className={`h-4 w-4 ${st.iconClass}`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-no-translate="1"
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wider ${st.badgeClass}`}
              >
                {st.label}
              </span>
              <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
              <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {item.category_label}
              </span>
              {item.live_verified && (
                <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                  <Activity className="h-2.5 w-2.5" />
                  <span>Live Verified</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-1 line-clamp-2">{item.summary}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <div className="text-xs font-bold font-mono text-slate-900" data-no-translate="1">
              {item.score} / {item.weight} pts
            </div>
            <div className="mt-1 h-1.5 w-16 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${st.dotClass}`}
                style={{ width: `${Math.min(100, Math.round((item.score / Math.max(1, item.weight)) * 100))}%` }}
              />
            </div>
          </div>
          <div className="text-slate-400">
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </div>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-4 space-y-4">
          {/* What it is & Why it Matters */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              What It Is & Why It Matters
            </div>
            <SafeMarkdown content={item.summary_md} />
          </div>

          {/* Live Evidence */}
          {Array.isArray(item.evidence) && item.evidence.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Live Verification Evidence
              </div>
              <ul className="space-y-1.5">
                {item.evidence.map((ev, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${st.dotClass}`} />
                    <span className="min-w-0 flex-1">{renderInlineMd(ev)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Admin-only AS112 inline configuration form */}
          {adminMode && item.id === "as112" && (
            <As112InlineForm config={as112Config} onSaved={onAuditUpdate} />
          )}

          {/* Admin-only A-Z Step-by-Step How-To Guide */}
          {adminMode && item.admin_guide_md && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <BookOpen className="h-4 w-4 text-emerald-600" />
                  <span>Operator Step-by-Step Setup Guide</span>
                </div>
                {item.fix_path && item.fix_path !== "/admin/health-check" && (
                  <Link
                    to={item.fix_path}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
                  >
                    <span>Configure / Fix Now</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
              <SafeMarkdown content={item.admin_guide_md} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OperatorManualView({ categories, checks, searchQuery }) {
  const [openIds, setOpenIds] = useState(() => new Set(checks.slice(0, 3).map((c) => c.id)));

  const filtered = useMemo(() => {
    const q = (searchQuery || "").trim().toLowerCase();
    if (!q) return checks;
    return checks.filter((c) =>
      [c.title, c.summary, c.summary_md, c.admin_guide_md, c.category_label]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [checks, searchQuery]);

  const toggleOne = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setOpenIds(new Set(filtered.map((c) => c.id)));
  const collapseAll = () => setOpenIds(new Set());

  return (
    <div className="space-y-5">
      {/* Manual Toolbar & Quick Index */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-emerald-600" />
              <span>Complete A-Z IXP Operator Setup Manual</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Production blueprints for MANRS, PeeringDB, Euro-IX, IX-F v1.0, BIRD 2 Route Servers, RPKI/bgpq4, AS112, Switch Hardening, DNS SPF/DMARC, and TLS.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={expandAll}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Collapse All
            </button>
          </div>
        </div>

        {/* Category Jump Pills */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          {categories.map((cat) => {
            const CatIcon = CATEGORY_ICONS[cat.id] || Globe;
            const countInCat = filtered.filter((c) => c.category === cat.id).length;
            return (
              <a
                key={cat.id}
                href={`#manual-cat-${cat.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CatIcon className="h-3.5 w-3.5 text-slate-500" />
                <span>{cat.short_title}</span>
                <span className="font-mono text-slate-500" data-no-translate="1">({countInCat})</span>
              </a>
            );
          })}
        </div>
      </div>

      {/* Grouped Manual Sections */}
      {categories.map((cat, catIdx) => {
        const items = filtered.filter((c) => c.category === cat.id);
        if (items.length === 0) return null;
        const CatIcon = CATEGORY_ICONS[cat.id] || Globe;

        return (
          <section key={cat.id} id={`manual-cat-${cat.id}`} className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span
                  data-no-translate="1"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-700"
                >
                  {catIdx + 1}
                </span>
                <CatIcon className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">{cat.title}</h3>
              </div>
              <span className="text-xs font-mono text-slate-500" data-no-translate="1">
                {cat.score} / {cat.weight} pts ({cat.percent}%)
              </span>
            </div>

            <div className="space-y-2.5">
              {items.map((item) => {
                const isOpen = openIds.has(item.id);
                const st = getStatusVisuals(item.status);
                return (
                  <div key={item.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleOne(item.id)}
                      className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          data-no-translate="1"
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${st.badgeClass}`}
                        >
                          {st.label}
                        </span>
                        <span className="text-sm font-bold text-slate-900">{item.title}</span>
                        <span className="text-xs font-mono text-slate-500" data-no-translate="1">
                          ({item.weight} pts)
                        </span>
                      </div>
                      <div className="text-slate-400 shrink-0">
                        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-100 p-4 space-y-4 bg-slate-50/30">
                        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                          <SafeMarkdown content={item.summary_md} />
                        </div>
                        {item.admin_guide_md && (
                          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                            <SafeMarkdown content={item.admin_guide_md} />
                            {item.fix_path && item.fix_path !== "/admin/health-check" && (
                              <div className="pt-2 border-t border-slate-100 flex justify-end">
                                <Link
                                  to={item.fix_path}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                                >
                                  <span>Configure / Fix Now</span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {filtered.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          No operator manual sections match your search query.
        </div>
      )}
    </div>
  );
}

export default function HealthCheckPage({ adminMode = false }) {
  const { toast } = useAlerts();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [runningLive, setRunningLive] = useState(false);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState("checklist"); // checklist | manual
  const [statusFilter, setStatusFilter] = useState("all"); // all | missing | partial | pass
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const loadHealthCheck = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiGet("/health-check");
      setData(res);
      setError("");
    } catch (err) {
      setError(err?.message || "Failed to load IXP readiness audit.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealthCheck(false);
  }, [loadHealthCheck]);

  const handleRunLiveAudit = async () => {
    if (!adminMode || runningLive) return;
    setRunningLive(true);
    try {
      const res = await apiSend("/admin/health-check/run", "POST");
      setData(res);
      setError("");
      toast({
        icon: "success",
        title: `Live External Audit Complete — Grade ${res.grade}`,
        text: `Score ${res.score}/100 (${res.passed} passed, ${res.partial} partial, ${res.missing} missing).`,
      });
    } catch (err) {
      toast({
        icon: "error",
        title: "Live External Audit Failed",
        text: err?.message || "Could not complete external probes.",
      });
    } finally {
      setRunningLive(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const checks = useMemo(() => data?.checks || [], [data]);
  const categories = useMemo(() => data?.categories || [], [data]);
  const effectiveAdmin = Boolean(adminMode && data?.is_admin);

  const filteredChecks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return checks.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (categoryFilter !== "all" && c.category !== categoryFilter) return false;
      if (q) {
        const hay = [c.title, c.summary, c.category_label, ...(c.evidence || []), c.summary_md]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [checks, statusFilter, categoryFilter, searchQuery]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 animate-pulse space-y-4">
          <div className="h-6 w-56 rounded bg-slate-200" />
          <div className="h-4 w-96 max-w-full rounded bg-slate-100" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-20 rounded-xl bg-slate-100" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-red-700">
          <XCircle className="h-4 w-4" />
          <span>Unable to Load IXP Readiness Audit</span>
        </div>
        <p className="text-xs text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => loadHealthCheck(false)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const gradeVis = getGradeVisuals(data?.grade);
  const score = Number(data?.score || 0);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (score / 100) * circumference;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">
              IXP Readiness & Health Check
            </h1>
            {data?.ixp_shortname && (
              <span
                data-no-translate="1"
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-mono font-semibold text-slate-700"
              >
                {data.ixp_shortname}{data.ixp_asn ? ` · AS${data.ixp_asn}` : ""}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            18-point carrier-grade compliance benchmark covering MANRS, PeeringDB, Euro-IX IX-F v1.0, BGP/RPKI hygiene, AS112, telemetry, and DNS/TLS security.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadHealthCheck(true)}
            disabled={loading || runningLive}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          {adminMode && (
            <button
              type="button"
              onClick={handleRunLiveAudit}
              disabled={runningLive}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors shadow-sm"
            >
              {runningLive ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{runningLive ? "Running Live Probes..." : "Run Live External Audit"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Hero Score & Grade Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-5">
          {/* Circular Grade Ring */}
          <div className="flex items-center gap-4 shrink-0">
            <div className="relative h-24 w-24 flex items-center justify-center shrink-0">
              <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-slate-100"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke={gradeVis.stroke}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-700 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span
                  data-no-translate="1"
                  className="text-2xl font-extrabold tracking-tight text-slate-900 leading-none"
                >
                  {data?.grade || "—"}
                </span>
                <span data-no-translate="1" className="text-[10px] font-mono font-semibold text-slate-500 mt-1">
                  {score}%
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${gradeVis.pill}`}>
                {data?.grade_label || "Readiness Assessment"}
              </div>
              <div className="text-xs font-mono text-slate-600" data-no-translate="1">
                {data?.earned_points ?? 0} / {data?.total_weight ?? 100} weighted pts
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 shrink-0" />
                {data?.live_checked_at ? (
                  <span>
                    Live external audit: <span data-no-translate="1">{formatUtcStamp(data.live_checked_at)}</span>
                  </span>
                ) : (
                  <span>Fast DB audit (run Live Audit for API/DNS/TLS verification)</span>
                )}
              </div>
            </div>
          </div>

          {/* Animated Progress Bar & Counters */}
          <div className="flex-1 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">Overall IXP Readiness Score</span>
              <span className="font-mono font-bold text-slate-900" data-no-translate="1">
                {score} / 100
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ease-out ${gradeVis.bar}`}
                style={{ width: `${score}%` }}
              />
            </div>

            {/* Summary Counter Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("checklist");
                  setStatusFilter(statusFilter === "pass" ? "all" : "pass");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === "pass"
                    ? "border-emerald-400 bg-emerald-100 text-emerald-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span data-no-translate="1">{data?.passed ?? 0}</span>
                <span>Passed</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("checklist");
                  setStatusFilter(statusFilter === "partial" ? "all" : "partial");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === "partial"
                    ? "border-amber-400 bg-amber-100 text-amber-900"
                    : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span data-no-translate="1">{data?.partial ?? 0}</span>
                <span>Partial</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("checklist");
                  setStatusFilter(statusFilter === "missing" ? "all" : "missing");
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === "missing"
                    ? "border-red-400 bg-red-100 text-red-800"
                    : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100/70"
                }`}
              >
                <XCircle className="h-3.5 w-3.5" />
                <span data-no-translate="1">{data?.missing ?? 0}</span>
                <span>Missing</span>
              </button>

              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                <Network className="h-3.5 w-3.5 text-slate-500" />
                <span data-no-translate="1">{data?.members_count ?? 0}</span>
                <span>Active ASNs</span>
                {Number(data?.total_capacity_gbps || 0) > 0 && (
                  <span className="text-slate-400 font-mono" data-no-translate="1">
                    · {data.total_capacity_gbps}G
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* 4 Category Progress Bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
          {categories.map((cat) => {
            const CatIcon = CATEGORY_ICONS[cat.id] || Globe;
            const active = categoryFilter === cat.id && activeTab === "checklist";
            const pct = Number(cat.percent || 0);
            const barColor =
              pct >= 85 ? "bg-emerald-600" : pct >= 60 ? "bg-sky-600" : pct >= 40 ? "bg-amber-500" : "bg-red-500";
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveTab("checklist");
                  setCategoryFilter(active ? "all" : cat.id);
                }}
                className={`text-left rounded-xl border p-3.5 transition-all ${
                  active
                    ? "border-sky-400 bg-sky-50/50 ring-1 ring-sky-300"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CatIcon className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-900 truncate">{cat.short_title}</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-800 shrink-0" data-no-translate="1">
                    {pct}%
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ease-out ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 font-mono" data-no-translate="1">
                  <span>{cat.score}/{cat.weight} pts</span>
                  <span>{cat.passed}/{cat.total} OK</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode Switcher (Admin Only) + Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        {effectiveAdmin && (
          <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-100">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setActiveTab("checklist")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "checklist"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Live Readiness Checklist</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("manual")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "manual"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Complete A-Z Operator Setup Manual</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {activeTab === "checklist" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: "all", label: `All (${data?.total_checks ?? checks.length})` },
                { key: "missing", label: `Missing (${data?.missing ?? 0})` },
                { key: "partial", label: `Partial (${data?.partial ?? 0})` },
                { key: "pass", label: `Passed (${data?.passed ?? 0})` },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    statusFilter === pill.key
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {pill.label}
                </button>
              ))}

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.short_title}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="text-xs text-slate-600">
              Search across all 18 operator blueprints, CLI commands, and RFC configurations.
            </div>
          )}

          {/* Search Input */}
          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search checks, ASN, BIRD, RPKI, AS112..."
              className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {activeTab === "manual" && effectiveAdmin ? (
        <OperatorManualView
          categories={categories}
          checks={checks}
          searchQuery={searchQuery}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredChecks.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-800">No checks match your filters</div>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  setCategoryFilter("all");
                  setSearchQuery("");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filteredChecks.map((item) => (
              <CheckCard
                key={item.id}
                item={item}
                expanded={expandedIds.has(item.id)}
                onToggle={() => toggleExpand(item.id)}
                adminMode={effectiveAdmin}
                as112Config={data?.as112_config}
                onAuditUpdate={(updatedAudit) => setData(updatedAudit)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
