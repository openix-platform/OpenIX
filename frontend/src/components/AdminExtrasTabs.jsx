import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PasswordInput from "./PasswordInput";

const PAGE_TARGETS = [
  { id: "all", label: "All Pages" },
  { id: "dashboard", label: "Overview" },
  { id: "members", label: "Members" },
  { id: "graphs", label: "Traffic Graphs" },
  { id: "looking-glass", label: "Network Tools" },
  { id: "switches", label: "Switches" },
  { id: "peering-matrix", label: "Peering Matrix" },
  { id: "tickets", label: "Tickets" },
];

export function AnnouncementsAndBroadcastTab() {
  const { swal, toast } = useAlerts();
  const [anns, setAnns] = useState([]);
  const [annForm, setAnnForm] = useState({ title: "", body: "", severity: "info", target_pages: ["all"], is_active: true });

  const [bc, setBc] = useState({ target: "all_users", custom_emails: "", subject: "", body: "" });
  const [preview, setPreview] = useState(null);
  const [sending, setSending] = useState(false);

  const loadAnns = () => apiGet("/announcements?include_inactive=true").then((d) => setAnns(d.items || [])).catch(() => {});
  useEffect(() => { loadAnns(); }, []);

  const toggleTarget = (id) => {
    if (id === "all") {
      setAnnForm((f) => ({ ...f, target_pages: ["all"] }));
      return;
    }
    setAnnForm((f) => {
      const base = (f.target_pages || []).filter((x) => x !== "all");
      const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
      return { ...f, target_pages: next.length ? next : ["all"] };
    });
  };

  const createAnn = async (e) => {
    e.preventDefault();
    try {
      await apiSend("/announcements", "POST", annForm);
      setAnnForm({ title: "", body: "", severity: "info", target_pages: ["all"], is_active: true });
      toast({ icon: "success", title: "Announcement Published" });
      loadAnns();
    } catch (ex) {
      swal({ icon: "error", title: "Error", text: ex.message });
    }
  };

  const toggleActive = async (a) => {
    await apiSend(`/announcements/${a.id}`, "PUT", { ...a, is_active: !a.is_active }).catch(() => {});
    loadAnns();
  };

  const delAnn = async (id) => {
    await apiSend(`/announcements/${id}`, "DELETE").catch(() => {});
    toast({ icon: "success", title: "Announcement Deleted" });
    loadAnns();
  };

  const previewBroadcast = async () => {
    if (!bc.subject.trim() || !bc.body.trim()) {
      swal({ icon: "warning", title: "Subject & Message Required", text: "Enter both subject and message body before previewing." });
      return;
    }
    try {
      const res = await apiSend("/broadcast/preview", "POST", bc);
      setPreview(res);
    } catch (ex) {
      swal({ icon: "error", title: "Preview Error", text: ex.message });
    }
  };

  const sendBroadcast = async () => {
    const ok = await swal({
      icon: "info",
      title: "Send Broadcast Email?",
      text: bc.target === "all_users" ? "Send this formatted email to all opted-in portal users?" : `Send to: ${bc.custom_emails}`,
      confirmText: "Send Now",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setSending(true);
    try {
      const res = await apiSend("/broadcast/send", "POST", bc);
      swal({ icon: "success", title: "Broadcast Complete", text: `Delivered: ${res.sent} / ${res.total} (Failed: ${res.failed})` });
      setPreview(null);
    } catch (ex) {
      swal({ icon: "error", title: "Broadcast Failed", text: ex.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Admin Announcements with Page Switchers */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
          <Megaphone className="h-4 w-4 text-sky-600" /> Portal Announcements (Per-Page Targeting)
        </div>
        <form onSubmit={createAnn} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} placeholder="Announcement title" className="sm:col-span-2 h-9 rounded-md border border-slate-200 px-3" />
            <select value={annForm.severity} onChange={(e) => setAnnForm({ ...annForm, severity: e.target.value })} className="h-9 rounded-md border border-slate-200 px-2.5">
              <option value="info">Info (Blue)</option>
              <option value="maintenance">Maintenance (Amber)</option>
              <option value="warning">Warning (Amber)</option>
              <option value="critical">Critical (Red)</option>
            </select>
          </div>
          <textarea required rows={2} value={annForm.body} onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })} placeholder="Announcement message..." className="w-full rounded-md border border-slate-200 p-3" />
          <div>
            <div className="font-semibold text-slate-700 mb-1.5">Display on Pages:</div>
            <div className="flex flex-wrap gap-2">
              {PAGE_TARGETS.map((pg) => {
                const active = annForm.target_pages.includes(pg.id);
                return (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => toggleTarget(pg.id)}
                    className={`rounded-md border px-2.5 py-1 font-semibold ${active ? "border-sky-600 bg-sky-50 text-sky-800" : "border-slate-200 text-slate-600"}`}
                  >
                    {pg.label}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700">
            <Plus className="h-3.5 w-3.5" /> Publish Announcement
          </button>
        </form>

        <div className="divide-y divide-slate-100 pt-2">
          {anns.map((a) => (
            <div key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-slate-900">{a.title} <span className="font-mono text-[10px] text-slate-500">[{a.target_pages.join(", ")}]</span></div>
                <div className="text-slate-600 truncate max-w-xl">{a.body}</div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => toggleActive(a)} className={`rounded px-2.5 py-1 font-semibold ${a.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {a.is_active ? "Active" : "Paused"}
                </button>
                <button type="button" onClick={() => delAnn(a.id)} className="text-red-600 p-1"><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Professional Bulk & Individual Email Broadcast (Preview -> Send) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
          <Send className="h-4 w-4 text-sky-600" /> Bulk &amp; Individual Email Broadcast (Preview → Send)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Recipients</label>
            <select value={bc.target} onChange={(e) => setBc({ ...bc, target: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3">
              <option value="all_users">All Opted-In Portal Members</option>
              <option value="custom_emails">Specific Email Addresses</option>
            </select>
          </div>
          {bc.target === "custom_emails" && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Emails (comma-separated)</label>
              <input value={bc.custom_emails} onChange={(e) => setBc({ ...bc, custom_emails: e.target.value })} placeholder="noc@peer1.net, noc@peer2.net" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
            </div>
          )}
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Subject</label>
          <input value={bc.subject} onChange={(e) => setBc({ ...bc, subject: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Message Body (formatted with active Mail Template Theme &amp; spam-safe headers)</label>
          <textarea rows={4} value={bc.body} onChange={(e) => setBc({ ...bc, body: e.target.value })} className="w-full rounded-md border border-slate-200 p-3" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={previewBroadcast} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100">
            <Eye className="h-3.5 w-3.5" /> 1. Preview Email
          </button>
          <button type="button" onClick={sendBroadcast} disabled={sending || !preview} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            <Send className="h-3.5 w-3.5" /> {sending ? "Sending..." : "2. Confirm & Send"}
          </button>
        </div>

        {preview && (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-2 font-mono text-[11px] text-slate-600">
              Preview Subject: <strong>{preview.subject}</strong>
            </div>
            <iframe title="Email Preview" srcDoc={preview.html} className="w-full h-72 bg-white" />
          </div>
        )}
      </div>
    </div>
  );
}

const FALLBACK_AI_PROVIDERS = [
  {
    id: "groq",
    name: "Groq (Default)",
    billing_label: "Free / Paid",
    url: "https://api.groq.com/openai/v1/chat/completions",
    models: [
      { id: "qwen/qwen3.8-27b", billing: "free_or_paid" },
      { id: "llama-3.3-70b-versatile", billing: "free_or_paid" },
      { id: "meta-llama/llama-4-scout-17b-16e-instruct", billing: "free_or_paid" },
      { id: "openai/gpt-oss-120b", billing: "free_or_paid" },
    ],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    billing_label: "Free / Paid",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    models: [
      { id: "gemini-2.5-flash", billing: "free_or_paid" },
      { id: "gemini-2.5-pro", billing: "free_or_paid" },
      { id: "gemini-2.0-flash", billing: "free_or_paid" },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    billing_label: "Paid",
    url: "https://api.deepseek.com/v1/chat/completions",
    models: [
      { id: "deepseek-chat", billing: "paid" },
      { id: "deepseek-reasoner", billing: "paid" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI (ChatGPT)",
    billing_label: "Paid",
    url: "https://api.openai.com/v1/chat/completions",
    models: [
      { id: "gpt-4.1", billing: "paid" },
      { id: "gpt-4.1-mini", billing: "paid" },
      { id: "o4-mini", billing: "paid" },
    ],
  },
  {
    id: "nvidia",
    name: "NVIDIA Build (NIM)",
    billing_label: "Free Dev / Trial",
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    models: [
      { id: "meta/llama-3.3-70b-instruct", billing: "free_dev_trial" },
      { id: "qwen/qwen3-235b-a22b", billing: "free_dev_trial" },
    ],
  },
  {
    id: "ollama_local",
    name: "Ollama (Local Self-Hosted)",
    billing_label: "Local",
    url: "http://localhost:11434/v1/chat/completions",
    models: [
      { id: "qwen3:32b", billing: "local" },
      { id: "llama4:scout", billing: "local" },
      { id: "deepseek-r1:32b", billing: "local" },
    ],
  },
  {
    id: "ollama_cloud",
    name: "Ollama Cloud",
    billing_label: "Paid",
    url: "https://ollama.com/v1/chat/completions",
    models: [
      { id: "qwen3-coder:480b-cloud", billing: "paid" },
      { id: "deepseek-v3.1:671b-cloud", billing: "paid" },
    ],
  },
  {
    id: "custom",
    name: "Custom (OpenAI-Compatible)",
    billing_label: "Custom",
    url: "",
    models: [],
  },
];

function ensureCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "").trim();
  if (!clean) return "";
  if (clean.endsWith("/chat/completions")) return clean;
  return `${clean.replace(/\/+$/, "")}/chat/completions`;
}

function aiBillingBadgeCls(label) {
  const low = String(label || "").toLowerCase();
  if (low.includes("free") && low.includes("trial")) return "border-sky-200 bg-sky-50 text-sky-700";
  if (low.includes("free")) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (low.includes("local")) return "border-indigo-200 bg-indigo-50 text-indigo-700";
  if (low.includes("custom")) return "border-slate-200 bg-slate-100 text-slate-700";
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function normalizeAiCatalogProviders(rawCatalog) {
  const rawList = Array.isArray(rawCatalog?.providers) ? rawCatalog.providers : [];
  if (rawList.length === 0) return FALLBACK_AI_PROVIDERS;

  const fallbackById = Object.fromEntries(FALLBACK_AI_PROVIDERS.map((p) => [p.id, p]));
  const mapped = rawList.map((p) => {
    let id = p.id || "custom";
    if (id === "ollama" && p.mode === "local") id = "ollama_local";
    if (id === "ollama" && p.mode === "cloud") id = "ollama_cloud";
    const fb = fallbackById[id] || {};
    const name =
      p.id === "ollama" && p.mode === "local"
        ? "Ollama (Local Self-Hosted)"
        : p.id === "ollama" && p.mode === "cloud"
          ? "Ollama Cloud"
          : p.display_name || fb.name || id;
    const billingLabel =
      p.id === "ollama" && p.mode === "local"
        ? "Local"
        : p.id === "ollama" && p.mode === "cloud"
          ? "Paid"
          : p.billing_label || fb.billing_label || "Paid";
    const models = Array.isArray(p.models) && p.models.length > 0
      ? p.models.map((m) => (typeof m === "string" ? { id: m, billing: billingLabel } : m))
      : fb.models || [];
    return {
      id,
      name,
      billing_label: billingLabel,
      url: ensureCompletionsUrl(p.base_url || fb.url || ""),
      models,
    };
  });

  if (!mapped.some((p) => p.id === "custom")) {
    mapped.push(fallbackById.custom);
  }
  return mapped;
}

export function AiAssistantTab({ form, setForm, onSave }) {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [catalogRaw, setCatalogRaw] = useState(null);
  const [prompt, setPrompt] = useState("");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [customModel, setCustomModel] = useState("");

  useEffect(() => {
    apiGet("/admin/ai/catalog")
      .then((cat) => setCatalogRaw(cat))
      .catch(() => {});
  }, []);

  const providers = useMemo(() => normalizeAiCatalogProviders(catalogRaw), [catalogRaw]);

  const rawProvider = form.ai_provider || "groq";
  const provider = providers.some((p) => p.id === rawProvider) ? rawProvider : "groq";
  const preset = providers.find((p) => p.id === provider) || providers[0];

  const catalogModelMap = useMemo(() => {
    const map = {};
    (preset.models || []).forEach((m) => {
      const mid = typeof m === "string" ? m : m.id;
      if (mid) map[mid] = typeof m === "string" ? { id: mid, billing: preset.billing_label } : m;
    });
    return map;
  }, [preset]);

  const catalogModelIds = useMemo(
    () => (preset.models || []).map((m) => (typeof m === "string" ? m : m.id)).filter(Boolean),
    [preset]
  );

  const savedModels = useMemo(() => {
    const fromForm = Array.isArray(form.ai_models) && form.ai_models.length > 0 ? form.ai_models : [];
    const base = fromForm.length > 0 ? fromForm : catalogModelIds;
    if (provider === "groq" && !base.includes("qwen/qwen3.8-27b")) {
      return ["qwen/qwen3.8-27b", ...base];
    }
    return base.length > 0 ? base : ["qwen/qwen3.8-27b"];
  }, [form.ai_models, catalogModelIds, provider]);

  const activeModel = form.ai_model || (provider === "groq" ? "qwen/qwen3.8-27b" : savedModels[0] || "");
  const activeEndpoint =
    form.ai_api_url || preset.url || "https://api.groq.com/openai/v1/chat/completions";

  const selectProvider = (pid) => {
    const p = providers.find((x) => x.id === pid) || providers[0];
    const pModels = (p.models || []).map((m) => (typeof m === "string" ? m : m.id)).filter(Boolean);
    const defaultModel = pid === "groq" ? "qwen/qwen3.8-27b" : pModels[0] || "";
    setTestResult(null);
    setForm({
      ...form,
      ai_provider: pid,
      ai_api_url: p.url || "",
      ai_models: pModels,
      ai_model: defaultModel,
    });
  };

  const fetchModelsLive = async () => {
    setFetchingModels(true);
    try {
      const res = await apiSend("/ai/models", "POST", {
        provider,
        api_url: activeEndpoint,
        api_key: form.ai_api_key || "",
      });
      const merged = Array.from(new Set([...(res.models || []), ...catalogModelIds, ...(form.ai_models || [])]));
      setForm({ ...form, ai_models: merged, ai_model: form.ai_model || merged[0] || "" });
      toast({
        icon: "success",
        title: res.source === "live" ? t("Live Models Fetched") : t("Preset Models Loaded"),
        text: `${merged.length} models available in selector.`,
      });
    } catch (ex) {
      swal({ icon: "error", title: t("Model Fetch Failed"), text: ex.message });
    } finally {
      setFetchingModels(false);
    }
  };

  const addCustomModel = () => {
    const m = customModel.trim();
    if (!m) return;
    const merged = Array.from(new Set([m, ...savedModels]));
    setForm({ ...form, ai_models: merged, ai_model: m });
    setCustomModel("");
  };

  const removeModel = (m) => {
    const next = savedModels.filter((x) => x !== m);
    setForm({ ...form, ai_models: next, ai_model: activeModel === m ? (next[0] || "") : activeModel });
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const t0 = performance.now();
    try {
      if (typeof onSave === "function") {
        await onSave();
      }
      const res = await apiSend("/ai/generate", "POST", {
        mode: "test",
        prompt: "Reply with OK",
        model: activeModel,
      });
      const latencyMs = Math.round(performance.now() - t0);
      setTestResult({
        ok: true,
        provider: preset.name,
        model: res?.model || activeModel,
        latencyMs,
        reply: (res?.text || "OK").trim(),
      });
      toast({
        icon: "success",
        title: t("AI Connection Verified"),
        text: `${preset.name} · ${res?.model || activeModel} (${latencyMs}ms)`,
      });
    } catch (ex) {
      const latencyMs = Math.round(performance.now() - t0);
      setTestResult({
        ok: false,
        provider: preset.name,
        model: activeModel,
        latencyMs,
        error: ex.message || "AI connection failed.",
      });
    } finally {
      setTesting(false);
    }
  };

  const generate = async (mode) => {
    setBusy(true);
    try {
      if (typeof onSave === "function") {
        await onSave();
      }
      const res = await apiSend("/ai/generate", "POST", { mode, prompt, model: activeModel });
      setOutput(res.text);
      toast({ icon: "success", title: t("AI Output Generated"), text: `Model: ${res.model}` });
    } catch (ex) {
      swal({ icon: "error", title: t("AI Request Failed"), text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-bold text-sm text-slate-900">
          <Bot className="h-4 w-4 text-sky-600" />
          <span>{t("AI Assistant Integration (Multi-Provider & Auto Model Discovery)")}</span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${aiBillingBadgeCls(
              preset.billing_label
            )}`}
          >
            {preset.billing_label}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/ai-studio"
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t("AI & MCP Orchestration Studio")}</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
          <button
            type="button"
            onClick={fetchModelsLive}
            disabled={fetchingModels}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
            {fetchingModels ? t("Fetching Models...") : t("Fetch Available Models")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="font-semibold text-slate-700">{t("AI Provider")}</label>
            <span
              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${aiBillingBadgeCls(
                preset.billing_label
              )}`}
            >
              {preset.billing_label}
            </span>
          </div>
          <select
            value={provider}
            onChange={(e) => selectProvider(e.target.value)}
            className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 font-semibold"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} [{p.billing_label}]
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">{t("API Endpoint")}</label>
          <input
            value={activeEndpoint}
            onChange={(e) => setForm({ ...form, ai_api_url: e.target.value })}
            placeholder="https://api.groq.com/openai/v1/chat/completions"
            className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 font-mono"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">{t("API Key")}</label>
          <PasswordInput
            value={form.ai_api_key || ""}
            onChange={(e) => setForm({ ...form, ai_api_key: e.target.value })}
            placeholder={provider === "ollama_local" ? t("Optional for Local Ollama") : "gsk_... / sk-..."}
            className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 font-mono"
          />
        </div>
      </div>

      {/* Multi-Model Selector + Add Custom Models */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t("Active Model (Select from Auto-Loaded List)")}
            </label>
            <select
              value={activeModel}
              onChange={(e) => setForm({ ...form, ai_model: e.target.value })}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 font-mono font-semibold"
            >
              {savedModels.map((m) => {
                const meta = catalogModelMap[m];
                const badge = meta?.billing ? String(meta.billing).replace(/_/g, " ") : preset.billing_label;
                return (
                  <option key={m} value={m}>
                    {m} [{badge}]
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("Add Additional Model ID")}</label>
            <div className="flex gap-2">
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. qwen/qwen3.8-27b, gemini-2.5-flash, gpt-4.1"
                className="flex-1 h-9 rounded-md border border-slate-200 bg-white px-3 font-mono"
              />
              <button
                type="button"
                onClick={addCustomModel}
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" /> {t("Add")}
              </button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {savedModels.slice(0, 18).map((m) => {
            const meta = catalogModelMap[m];
            const modelBilling = meta?.billing ? String(meta.billing).replace(/_/g, " ") : preset.billing_label;
            return (
              <span
                key={m}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                  m === activeModel
                    ? "border-sky-600 bg-sky-50 text-sky-800 font-bold"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                <button type="button" onClick={() => setForm({ ...form, ai_model: m })}>
                  {m}
                </button>
                <span
                  className={`rounded border px-1 py-px text-[9px] font-sans font-bold uppercase ${aiBillingBadgeCls(
                    modelBilling
                  )}`}
                >
                  {modelBilling}
                </span>
                <button type="button" onClick={() => removeModel(m)} className="text-slate-400 hover:text-red-600">
                  ×
                </button>
              </span>
            );
          })}
        </div>
      </div>

      {/* Prominent Test AI Connection Row & Live Status Box */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
        <div className="text-[11px] text-slate-600">
          <span className="font-semibold text-slate-800">{t("Verify Provider Credentials:")}</span>{" "}
          {t("Saves your current AI settings and sends a live test ping.")}
        </div>
        <button
          type="button"
          onClick={testConnection}
          disabled={testing || busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          {testing ? t("Testing Connection...") : t("Test AI Connection")}
        </button>
      </div>

      {testResult && (
        <div
          className={`rounded-lg border p-3.5 flex items-start gap-2.5 ${
            testResult.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-bold">
              <span>{testResult.ok ? t("AI Connection Healthy") : t("AI Connection Failed")}</span>
              <span className="font-mono text-[11px] opacity-80" data-no-translate="1">
                {testResult.provider} · {testResult.model} · {testResult.latencyMs}ms
              </span>
            </div>
            <div className="text-[11px] font-mono break-words whitespace-pre-wrap" data-no-translate="1">
              {testResult.ok ? testResult.reply : testResult.error}
            </div>
          </div>
        </div>
      )}

      <div>
        <label className="block font-semibold text-slate-700 mb-1">{t("Custom Prompt / Topic (Optional)")}</label>
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t("e.g. Scheduled 100G switch upgrade maintenance window")}
          className="w-full h-9 rounded-md border border-slate-200 bg-white px-3"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => generate("operational_report")}
          disabled={busy || testing}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <Sparkles className="h-3.5 w-3.5" />{" "}
          {busy ? t("Generating...") : t("Generate Live Operational Report")}
        </button>
        <button
          type="button"
          onClick={() => generate("draft_announcement")}
          disabled={busy || testing}
          className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
        >
          <Megaphone className="h-3.5 w-3.5" /> {t("Draft Member Announcement")}
        </button>
      </div>

      {output && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 whitespace-pre-wrap leading-relaxed text-slate-800">
          {output}
        </div>
      )}
    </div>
  );
}
