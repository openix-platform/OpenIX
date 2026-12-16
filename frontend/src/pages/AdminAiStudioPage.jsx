import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Database,
  Edit3,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Network,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Server,
  Shield,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";

const PROVIDER_FALLBACK_META = {
  groq: {
    display_name: "Groq (Default)",
    billing_label: "Free / Paid",
    base_url: "https://api.groq.com/openai/v1",
  },
  gemini: {
    display_name: "Google Gemini",
    billing_label: "Free / Paid",
    base_url: "https://generativelanguage.googleapis.com/v1beta/openai/",
  },
  nvidia: {
    display_name: "NVIDIA Build (NIM)",
    billing_label: "Free Dev / Trial",
    base_url: "https://integrate.api.nvidia.com/v1",
  },
  ollama_local: {
    display_name: "Ollama (Local Self-Hosted)",
    billing_label: "Local",
    base_url: "http://localhost:11434/v1",
  },
  ollama_cloud: {
    display_name: "Ollama Cloud",
    billing_label: "Paid",
    base_url: "https://ollama.com/v1",
  },
  deepseek: {
    display_name: "DeepSeek",
    billing_label: "Paid",
    base_url: "https://api.deepseek.com",
  },
  openai: {
    display_name: "OpenAI (ChatGPT)",
    billing_label: "Paid",
    base_url: "https://api.openai.com/v1",
  },
};

const CAPABILITY_DEFS = [
  { key: "tickets", label: "Tickets", desc: "Analyze & draft NOC ticket replies" },
  { key: "noc_diagnostics", label: "NOC Diagnostics", desc: "BGP, RPKI & latency triage" },
  { key: "router_provisioning", label: "Router Provisioning", desc: "Generate/stage IX port configs" },
  { key: "announcements", label: "Announcements", desc: "Draft maintenance & peering notices" },
  { key: "debate", label: "Multi-Agent Debate", desc: "Participate in peer-reviewed consensus" },
];

const DEBATE_PRESETS = [
  "Design a zero-downtime RPKI Invalid drop policy for our Route Servers with Grace Period communities and automated member alerting.",
  "Evaluate EVPN-VXLAN vs. pure L2 VPLS fabric expansion for scaling from 100G to 400G peering ports across 3 metro PoPs.",
  "Recommend BGP max-prefix limit calculation and automated quarantine VLAN workflow when a peer leaks a full transit table.",
];

const DEFAULT_AGENT_FORM = {
  name: "",
  provider: "groq",
  model: "qwen/qwen3.8-27b",
  base_url: "https://api.groq.com/openai/v1",
  api_key: "",
  fallback_provider: "",
  fallback_model: "",
  fallback_base_url: "",
  fallback_api_key: "",
  capabilities: {
    tickets: true,
    noc_diagnostics: true,
    router_provisioning: false,
    announcements: false,
    debate: true,
  },
  training_prompt: "",
  allow_router_actions: false,
  enabled: true,
};

function normalizeCatalog(raw) {
  const providersRaw = Array.isArray(raw?.providers) ? raw.providers : [];
  const providers = providersRaw.map((p) => {
    let normalizedId = p.id || "custom";
    if (normalizedId === "ollama" && p.mode === "local") normalizedId = "ollama_local";
    if (normalizedId === "ollama" && p.mode === "cloud") normalizedId = "ollama_cloud";
    const meta = PROVIDER_FALLBACK_META[normalizedId] || {};
    const displayName =
      p.id === "ollama" && p.mode === "local"
        ? "Ollama (Local Self-Hosted)"
        : p.id === "ollama" && p.mode === "cloud"
          ? "Ollama Cloud"
          : p.display_name || meta.display_name || normalizedId.replace(/_/g, " ").toUpperCase();
    const billingLabel =
      p.id === "ollama" && p.mode === "local"
        ? "Local"
        : p.id === "ollama" && p.mode === "cloud"
          ? "Paid"
          : p.billing_label || meta.billing_label || "Paid";
    return {
      ...p,
      id: normalizedId,
      raw_id: p.id,
      display_name: displayName,
      billing_label: billingLabel,
      base_url: p.base_url || meta.base_url || "",
      models: Array.isArray(p.models) ? p.models : [],
      older_compatible_models: Array.isArray(p.older_compatible_models) ? p.older_compatible_models : [],
    };
  });

  const totalModels = providers.reduce((acc, p) => acc + p.models.length, 0);
  return {
    checked_at: raw?.checked_at || "2026-12-16",
    defaults: raw?.defaults || { provider: "groq", model: "qwen/qwen3.8-27b" },
    scope: raw?.scope || "",
    providers,
    totalModels,
  };
}

function billingBadgeStyle(label) {
  const low = String(label || "").toLowerCase();
  if (low.includes("free") && low.includes("trial")) {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  if (low.includes("free")) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (low.includes("local")) {
    return "border-indigo-200 bg-indigo-50 text-indigo-700";
  }
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function formatModelBilling(model) {
  if (!model) return "";
  const parts = [];
  if (model.billing) parts.push(String(model.billing).replace(/_/g, " "));
  if (model.status) parts.push(String(model.status).replace(/_/g, " "));
  if (model.served_version) parts.push(model.served_version);
  if (typeof model.input_usd_per_million === "number" && typeof model.output_usd_per_million === "number") {
    parts.push(`$${model.input_usd_per_million}/$${model.output_usd_per_million} per 1M`);
  } else if (typeof model.peak_input_usd_per_million === "number") {
    parts.push(`Peak $${model.peak_input_usd_per_million}/$${model.peak_output_usd_per_million} per 1M`);
  }
  return parts.join(" | ");
}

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

export default function AdminAiStudioPage() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [catalogRaw, setCatalogRaw] = useState(null);
  const [stateData, setStateData] = useState(null);
  const [activeTab, setActiveTab] = useState("agents");

  // Master config state
  const [cfg, setCfg] = useState({
    ai_management_enabled: false,
    ai_mcp_enabled: true,
    ai_auto_provision_enabled: false,
    ai_default_provider: "groq",
    ai_default_model: "qwen/qwen3.8-27b",
  });
  const [savingCfg, setSavingCfg] = useState(false);

  // Tab 1: Add / Edit Agent form state
  const [editingAgentId, setEditingAgentId] = useState(null);
  const [agentForm, setAgentForm] = useState(DEFAULT_AGENT_FORM);
  const [savingAgent, setSavingAgent] = useState(false);
  const [showPrimaryKey, setShowPrimaryKey] = useState(false);
  const [showFallbackKey, setShowFallbackKey] = useState(false);
  const [togglingAgentId, setTogglingAgentId] = useState(null);
  const [testingAgentId, setTestingAgentId] = useState(null);
  const [agentTestResults, setAgentTestResults] = useState({});
  const [agentSearch, setAgentSearch] = useState("");
  const [agentPage, setAgentPage] = useState(1);
  const [agentPageSize, setAgentPageSize] = useState(10);

  // Tab 2: Multi-Agent Debate state
  const [debateTopic, setDebateTopic] = useState("");
  const [selectedDebateAgents, setSelectedDebateAgents] = useState([]);
  const [runningDebate, setRunningDebate] = useState(false);
  const [liveDebate, setLiveDebate] = useState(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState(null);

  // Tab 3: MCP Server & Prompts state
  const [rotatedToken, setRotatedToken] = useState("");
  const [revealRotated, setRevealRotated] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [injectLiveToken, setInjectLiveToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  // Tab 4: Auto Port Delivery state
  const [portForm, setPortForm] = useState({
    asn: "",
    member_email: "",
    switch_name: "core-sw01",
    port_name: "et-0/0/12",
    port_speed_mbps: 10000,
    vlan_id: 100,
    ipv4: "",
    ipv6: "",
    probe_target_ip: "",
    send_email: true,
  });
  const [provisioningPort, setProvisioningPort] = useState(false);
  const [provisionResult, setProvisionResult] = useState(null);

  const catalog = useMemo(() => normalizeCatalog(catalogRaw), [catalogRaw]);

  const providerMap = useMemo(() => {
    const map = {};
    catalog.providers.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [catalog.providers]);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [cat, st] = await Promise.all([
        apiGet("/admin/ai/catalog"),
        apiGet("/admin/ai/state"),
      ]);
      setCatalogRaw(cat);
      setStateData(st);
      if (st?.config) {
        setCfg({
          ai_management_enabled: Boolean(st.config.ai_management_enabled),
          ai_mcp_enabled: Boolean(st.config.ai_mcp_enabled),
          ai_auto_provision_enabled: Boolean(st.config.ai_auto_provision_enabled),
          ai_default_provider: st.config.ai_default_provider || "groq",
          ai_default_model: st.config.ai_default_model || "qwen/qwen3.8-27b",
        });
      }
      const enabledIds = (st?.agents || []).filter((a) => a.enabled).map((a) => a.id);
      setSelectedDebateAgents((prev) => {
        const validPrev = prev.filter((id) => enabledIds.includes(id));
        return validPrev.length >= 2 ? validPrev : enabledIds.slice(0, 3);
      });
    } catch (ex) {
      swal({ icon: "error", title: "Failed to Load AI Studio", text: ex.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const copyText = async (text, key, label = "Copied to clipboard") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast({ icon: "success", title: label });
      setTimeout(() => setCopiedKey((curr) => (curr === key ? "" : curr)), 2000);
    } catch {
      swal({ icon: "warning", title: "Clipboard Unavailable", text: "Please select and copy the text manually." });
    }
  };

  const saveConfig = async () => {
    setSavingCfg(true);
    try {
      await apiSend("/admin/ai/config", "PUT", cfg);
      toast({ icon: "success", title: "AI Orchestrator Config Saved" });
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Config Save Failed", text: ex.message });
    } finally {
      setSavingCfg(false);
    }
  };

  // Primary provider selection handler (auto-fills base_url & first model)
  const handlePrimaryProviderChange = (newProvId) => {
    const prov = providerMap[newProvId];
    const defaultModel =
      newProvId === catalog.defaults?.provider && catalog.defaults?.model
        ? catalog.defaults.model
        : prov?.models?.[0]?.id || "";
    setAgentForm((f) => ({
      ...f,
      provider: newProvId,
      base_url: prov?.base_url || PROVIDER_FALLBACK_META[newProvId]?.base_url || "",
      model: defaultModel,
    }));
  };

  // Failover provider selection handler
  const handleFallbackProviderChange = (newProvId) => {
    if (!newProvId) {
      setAgentForm((f) => ({
        ...f,
        fallback_provider: "",
        fallback_model: "",
        fallback_base_url: "",
        fallback_api_key: "",
      }));
      return;
    }
    const prov = providerMap[newProvId];
    const firstModel = prov?.models?.[0]?.id || "";
    setAgentForm((f) => ({
      ...f,
      fallback_provider: newProvId,
      fallback_base_url: prov?.base_url || PROVIDER_FALLBACK_META[newProvId]?.base_url || "",
      fallback_model: firstModel,
    }));
  };

  const resetAgentForm = () => {
    setEditingAgentId(null);
    const defaultProvId = catalog.defaults?.provider || "groq";
    const defaultProv = providerMap[defaultProvId];
    setAgentForm({
      ...DEFAULT_AGENT_FORM,
      provider: defaultProvId,
      model: catalog.defaults?.model || defaultProv?.models?.[0]?.id || "qwen/qwen3.8-27b",
      base_url: defaultProv?.base_url || "https://api.groq.com/openai/v1",
    });
    setShowPrimaryKey(false);
    setShowFallbackKey(false);
  };

  const startEditAgent = (agent) => {
    setEditingAgentId(agent.id);
    setAgentForm({
      name: agent.name || "",
      provider: agent.provider || "groq",
      model: agent.model || "",
      base_url: agent.base_url || providerMap[agent.provider]?.base_url || "",
      api_key: "",
      fallback_provider: agent.fallback_provider || "",
      fallback_model: agent.fallback_model || "",
      fallback_base_url: agent.fallback_base_url || "",
      fallback_api_key: "",
      capabilities: {
        tickets: Boolean(agent.capabilities?.tickets),
        noc_diagnostics: Boolean(agent.capabilities?.noc_diagnostics),
        router_provisioning: Boolean(agent.capabilities?.router_provisioning),
        announcements: Boolean(agent.capabilities?.announcements),
        debate: Boolean(agent.capabilities?.debate),
      },
      training_prompt: agent.training_prompt || "",
      allow_router_actions: Boolean(agent.allow_router_actions),
      enabled: Boolean(agent.enabled),
    });
    setShowPrimaryKey(false);
    setShowFallbackKey(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submitAgent = async (e) => {
    e.preventDefault();
    if (!agentForm.name.trim()) {
      swal({ icon: "warning", title: "Agent Name Required", text: "Please enter a descriptive name for this AI agent." });
      return;
    }
    setSavingAgent(true);
    try {
      if (editingAgentId) {
        await apiSend(`/admin/ai/agents/${editingAgentId}`, "PUT", agentForm);
        toast({ icon: "success", title: "AI Agent Updated", text: `${agentForm.name} (${agentForm.provider})` });
      } else {
        await apiSend("/admin/ai/agents", "POST", agentForm);
        toast({ icon: "success", title: "AI Agent Created", text: `${agentForm.name} (${agentForm.provider})` });
      }
      resetAgentForm();
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Agent Save Failed", text: ex.message });
    } finally {
      setSavingAgent(false);
    }
  };

  const toggleAgentEnabled = async (agent) => {
    setTogglingAgentId(agent.id);
    try {
      await apiSend(`/admin/ai/agents/${agent.id}`, "PUT", {
        name: agent.name,
        provider: agent.provider,
        model: agent.model,
        base_url: agent.base_url,
        api_key: "",
        fallback_provider: agent.fallback_provider || "",
        fallback_model: agent.fallback_model || "",
        fallback_base_url: agent.fallback_base_url || "",
        fallback_api_key: "",
        capabilities: agent.capabilities || DEFAULT_AGENT_FORM.capabilities,
        training_prompt: agent.training_prompt || "",
        allow_router_actions: Boolean(agent.allow_router_actions),
        enabled: !agent.enabled,
      });
      toast({
        icon: "success",
        title: !agent.enabled ? "Agent Enabled" : "Agent Disabled",
        text: agent.name,
      });
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Status Update Failed", text: ex.message });
    } finally {
      setTogglingAgentId(null);
    }
  };

  const testAgent = async (agent) => {
    setTestingAgentId(agent.id);
    try {
      const res = await apiSend(`/admin/ai/agents/${agent.id}/test`, "POST", {});
      const latency = res?.latency_ms !== undefined ? Math.round(Number(res.latency_ms)) : null;
      setAgentTestResults((prev) => ({
        ...prev,
        [agent.id]: {
          ok: true,
          latency_ms: latency,
          model: res?.model || agent.model,
          provider: res?.provider || agent.provider,
          failover: Boolean(res?.failover),
          content: (res?.content || "OK").trim(),
        },
      }));
      toast({
        icon: "success",
        title: `${agent.name}: OK`,
        text: `${latency !== null ? `${latency}ms · ` : ""}${res?.model || agent.model}`,
      });
    } catch (ex) {
      setAgentTestResults((prev) => ({
        ...prev,
        [agent.id]: {
          ok: false,
          error: ex.message || "Agent health check failed.",
        },
      }));
    } finally {
      setTestingAgentId(null);
    }
  };

  const deleteAgent = async (agent) => {
    const ok = await swal({
      icon: "warning",
      title: `Delete AI Agent "${agent.name}"?`,
      text: "This permanently removes the agent bridge and its persistent customer memory records.",
      confirmText: "Delete Agent",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/admin/ai/agents/${agent.id}`, "DELETE");
      if (editingAgentId === agent.id) resetAgentForm();
      toast({ icon: "success", title: "AI Agent Deleted", text: agent.name });
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  // Multi-Agent Debate runner
  const toggleDebateAgent = (id) => {
    setSelectedDebateAgents((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const launchDebate = async (e) => {
    e.preventDefault();
    if (debateTopic.trim().length < 5) {
      swal({ icon: "warning", title: "Question Too Short", text: "Enter at least 5 characters describing the BGP or peering engineering question." });
      return;
    }
    if (selectedDebateAgents.length < 2) {
      swal({ icon: "warning", title: "Select 2+ Agents", text: "Multi-Agent Debate requires at least 2 enabled AI agents." });
      return;
    }
    setRunningDebate(true);
    setLiveDebate(null);
    try {
      const res = await apiSend("/admin/ai/debate", "POST", {
        topic: debateTopic.trim(),
        agent_ids: selectedDebateAgents,
      });
      setLiveDebate(res);
      toast({ icon: "success", title: "Multi-Agent Consensus Reached", text: `Debate #${res.debate_id} recorded.` });
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Debate Execution Failed", text: ex.message });
    } finally {
      setRunningDebate(false);
    }
  };

  // Rotate MCP token
  const rotateMcpToken = async () => {
    const ok = await swal({
      icon: "warning",
      title: "Rotate MCP JSON-RPC Token?",
      text: "Existing MCP clients (Antigravity, Claude, Codex, DeepSeek) using the old token will immediately disconnect until updated.",
      confirmText: "Rotate & Reveal",
      cancelText: "Cancel",
    });
    if (!ok) return;
    setRotatingToken(true);
    try {
      const res = await apiSend("/admin/ai/mcp/rotate-token", "POST", {});
      if (res?.mcp_token) {
        setRotatedToken(res.mcp_token);
        setRevealRotated(true);
      }
      toast({ icon: "success", title: "MCP Token Rotated", text: "Copy the new token now; it is blurred when hidden." });
      await loadAll(true);
    } catch (ex) {
      swal({ icon: "error", title: "Token Rotation Failed", text: ex.message });
    } finally {
      setRotatingToken(false);
    }
  };

  // Automated Port Delivery
  const submitPortDelivery = async (e) => {
    e.preventDefault();
    if (!portForm.asn || !portForm.member_email.trim()) {
      swal({ icon: "warning", title: "Missing Required Fields", text: "Please provide both ASN and Member Email." });
      return;
    }
    setProvisioningPort(true);
    setProvisionResult(null);
    try {
      const payload = {
        asn: Number(portForm.asn),
        member_email: portForm.member_email.trim(),
        switch_name: portForm.switch_name.trim() || "core-sw01",
        port_name: portForm.port_name.trim() || "et-0/0/12",
        port_speed_mbps: Number(portForm.port_speed_mbps) || 10000,
        vlan_id: Number(portForm.vlan_id) || 100,
        ipv4: portForm.ipv4.trim(),
        ipv6: portForm.ipv6.trim(),
        probe_target_ip: portForm.probe_target_ip.trim(),
        send_email: Boolean(portForm.send_email),
      };
      const res = await apiSend("/admin/ai/provision-port", "POST", payload);
      setProvisionResult({ ...res, request: payload });
      toast({
        icon: "success",
        title: `Port Provisioned for AS${payload.asn}`,
        text: res.mail_sent ? "Initial telemetry & welcome email dispatched." : "Port activation recorded.",
      });
    } catch (ex) {
      swal({ icon: "error", title: "Port Provisioning Failed", text: ex.message });
    } finally {
      setProvisioningPort(false);
    }
  };

  const agents = stateData?.agents || [];
  const enabledAgents = agents.filter((a) => a.enabled);
  const filteredAgents = useMemo(() => {
    const ql = agentSearch.trim().toLowerCase();
    if (!ql) return agents;
    return agents.filter((a) => {
      const provName = String(providerMap[a.provider]?.display_name || a.provider || "").toLowerCase();
      return (
        String(a.name || "").toLowerCase().includes(ql) ||
        String(a.provider || "").toLowerCase().includes(ql) ||
        provName.includes(ql) ||
        String(a.model || "").toLowerCase().includes(ql) ||
        String(a.base_url || "").toLowerCase().includes(ql)
      );
    });
  }, [agents, agentSearch, providerMap]);

  const pagedAgents = useMemo(() => {
    const start = (agentPage - 1) * agentPageSize;
    return filteredAgents.slice(start, start + agentPageSize);
  }, [filteredAgents, agentPage, agentPageSize]);

  const activeLocks = stateData?.active_locks || [];
  const memoryRecords = stateData?.memory_records ?? 0;
  const debatesHistory = stateData?.debates || [];

  const selectedPrimaryProv = providerMap[agentForm.provider];
  const selectedPrimaryModelObj = useMemo(() => {
    if (!selectedPrimaryProv) return null;
    return (
      selectedPrimaryProv.models.find((m) => m.id === agentForm.model) ||
      selectedPrimaryProv.older_compatible_models.find((m) => m.id === agentForm.model) ||
      null
    );
  }, [selectedPrimaryProv, agentForm.model]);

  const selectedFallbackProv = agentForm.fallback_provider ? providerMap[agentForm.fallback_provider] : null;
  const selectedFallbackModelObj = useMemo(() => {
    if (!selectedFallbackProv) return null;
    return (
      selectedFallbackProv.models.find((m) => m.id === agentForm.fallback_model) ||
      selectedFallbackProv.older_compatible_models.find((m) => m.id === agentForm.fallback_model) ||
      null
    );
  }, [selectedFallbackProv, agentForm.fallback_model]);

  const mcpPrompts = stateData?.mcp?.prompts || {};
  const renderPromptText = (rawText) => {
    if (!rawText) return "";
    if (injectLiveToken && rotatedToken) {
      return rawText.replaceAll("<YOUR_MCP_TOKEN>", rotatedToken);
    }
    return rawText;
  };

  const promptCards = [
    {
      id: "antigravity",
      title: "Antigravity",
      subtitle: "Autonomous IXP NOC & Ticket Orchestration",
      badge: "Agent Prompt",
      badgeCls: "border-emerald-200 bg-emerald-50 text-emerald-700",
      text: renderPromptText(mcpPrompts.antigravity),
    },
    {
      id: "claude",
      title: "Claude (MCP JSON)",
      subtitle: "Claude Desktop / Claude Code mcpServers config",
      badge: "MCP JSON",
      badgeCls: "border-indigo-200 bg-indigo-50 text-indigo-700",
      text: renderPromptText(mcpPrompts.claude),
      isCode: true,
    },
    {
      id: "codex",
      title: "Codex",
      subtitle: "Engineering Validation, Probes & Contract Queue",
      badge: "Agent Prompt",
      badgeCls: "border-sky-200 bg-sky-50 text-sky-700",
      text: renderPromptText(mcpPrompts.codex),
    },
    {
      id: "deepseek",
      title: "DeepSeek",
      subtitle: "Senior IXP NOC Engineer & Per-ASN Memory",
      badge: "System Prompt",
      badgeCls: "border-amber-200 bg-amber-50 text-amber-800",
      text: renderPromptText(mcpPrompts.deepseek),
    },
  ];

  const tabs = [
    { id: "agents", label: "Agents & Multi-API", icon: Bot, count: agents.length },
    { id: "debate", label: "Multi-Agent Debate", icon: MessageSquare, count: debatesHistory.length },
    { id: "mcp", label: "MCP Server & AI Prompts", icon: Terminal, count: 4 },
    { id: "provision", label: "Auto Port Delivery", icon: Network },
  ];

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-slate-500">
        <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
        <span>Loading AI Studio, 104-Model Catalog &amp; MCP Orchestrator...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Top Header & Master Switchers */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
                <Sparkles className="h-4 w-4" />
              </span>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                AI Management Studio &amp; Multi-Agent Orchestrator
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-700">
                {catalog.totalModels} Models · {catalog.checked_at}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Configure independent multi-API LLM agents with automatic failover, atomic ticket locking, persistent per-ASN memory, Multi-Agent Debate, MCP JSON-RPC 2.0, and automated port delivery.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadAll(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={saveConfig}
              disabled={savingCfg}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" /> {savingCfg ? "Saving..." : "Save Config"}
            </button>
          </div>
        </div>

        {/* 3 Master Toggle Switchers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Bot className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Enable AI Management &amp; Orchestrator</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Master switch for multi-agent NOC assistance, ticket lock orchestration, and persistent memory.
              </p>
            </div>
            <SwitchToggle
              label="Enable AI Management & Orchestrator"
              checked={cfg.ai_management_enabled}
              onChange={(v) => setCfg((c) => ({ ...c, ai_management_enabled: v }))}
            />
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                <span>Enable MCP JSON-RPC Server</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Exposes authenticated <code className="font-mono">/api/v1/mcp</code> JSON-RPC 2.0 endpoint for external AI IDEs.
              </p>
            </div>
            <SwitchToggle
              label="Enable MCP JSON-RPC Server"
              checked={cfg.ai_mcp_enabled}
              onChange={(v) => setCfg((c) => ({ ...c, ai_mcp_enabled: v }))}
            />
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>Allow Automated Port Provisioning</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Permits automated member port activation, initial Ping/Jitter quality probes, and welcome emails.
              </p>
            </div>
            <SwitchToggle
              label="Allow Automated Port Provisioning"
              checked={cfg.ai_auto_provision_enabled}
              onChange={(v) => setCfg((c) => ({ ...c, ai_auto_provision_enabled: v }))}
            />
          </div>
        </div>
      </div>

      {/* Categorized 4-Tab Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-t-lg border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-emerald-600 bg-white text-emerald-700"
                  : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === "number" && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: AGENTS & MULTI-API                                           */}
      {/* =================================================================== */}
      {activeTab === "agents" && (
        <div className="space-y-6">
          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-slate-500 font-semibold">
                <span>Active Agents</span>
                <Bot className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">{enabledAgents.length}</span>
                <span className="text-[11px] text-slate-500">/ {agents.length} configured</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-slate-500 font-semibold">
                <span>Atomic Active Locks</span>
                <Lock className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">{activeLocks.length}</span>
                <span className="text-[11px] text-slate-500">collision guard</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-slate-500 font-semibold">
                <span>Persistent Customer Memory</span>
                <Database className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">{memoryRecords}</span>
                <span className="text-[11px] text-slate-500">records stored</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-slate-500 font-semibold">
                <span>Catalog Models</span>
                <Cpu className="h-4 w-4 text-sky-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900">{catalog.totalModels || 104}</span>
                <span className="text-[11px] text-slate-500">{catalog.providers.length} providers</span>
              </div>
            </div>
          </div>

          {/* Add / Edit Agent Form */}
          <form
            onSubmit={submitAgent}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                {editingAgentId ? (
                  <>
                    <Edit3 className="h-4 w-4 text-sky-600" />
                    <span>Edit AI Agent #{editingAgentId}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4 text-emerald-600" />
                    <span>Add New AI Agent Bridge</span>
                  </>
                )}
              </div>
              {editingAgentId && (
                <button
                  type="button"
                  onClick={resetAgentForm}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" /> Cancel Edit
                </button>
              )}
            </div>

            {/* Primary Provider & Credentials */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Agent Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={agentForm.name}
                  onChange={(e) => setAgentForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Primary BGP NOC Architect"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Primary Provider</label>
                  {selectedPrimaryProv && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${billingBadgeStyle(
                        selectedPrimaryProv.billing_label
                      )}`}
                    >
                      {selectedPrimaryProv.billing_label}
                    </span>
                  )}
                </div>
                <select
                  value={agentForm.provider}
                  onChange={(e) => handlePrimaryProviderChange(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {catalog.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name} [{p.billing_label}] ({p.models.length} models)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Primary Model
                </label>
                <select
                  value={agentForm.model}
                  onChange={(e) => setAgentForm((f) => ({ ...f, model: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                >
                  {selectedPrimaryProv?.models?.length > 0 && (
                    <optgroup label={`2026 Catalog (${selectedPrimaryProv.models.length})`}>
                      {selectedPrimaryProv.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                          {m.billing ? ` — ${String(m.billing).replace(/_/g, " ")}` : ""}
                          {m.status ? ` (${String(m.status).replace(/_/g, " ")})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {selectedPrimaryProv?.older_compatible_models?.length > 0 && (
                    <optgroup label="Older Compatible Models">
                      {selectedPrimaryProv.older_compatible_models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} — {String(m.billing || "").replace(/_/g, " ")} ({m.status || "compat"})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {selectedPrimaryModelObj && (
                  <div className="mt-1 text-[10px] text-slate-500 font-mono truncate" title={formatModelBilling(selectedPrimaryModelObj)}>
                    {formatModelBilling(selectedPrimaryModelObj)}
                    {selectedPrimaryModelObj.pricing_note ? ` · ${selectedPrimaryModelObj.pricing_note}` : ""}
                  </div>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Primary Base URL <span className="text-[10px] font-normal text-slate-500">(auto-filled from catalog)</span>
                </label>
                <input
                  type="text"
                  value={agentForm.base_url}
                  onChange={(e) => setAgentForm((f) => ({ ...f, base_url: e.target.value }))}
                  placeholder="https://api.groq.com/openai/v1"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Primary API Key
                  {editingAgentId && (
                    <span className="ml-1 text-[10px] font-normal text-slate-500">(blank = keep existing)</span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showPrimaryKey ? "text" : "password"}
                    value={agentForm.api_key}
                    onChange={(e) => setAgentForm((f) => ({ ...f, api_key: e.target.value }))}
                    placeholder={agentForm.provider === "ollama_local" ? "Optional for local Ollama" : "gsk_... / sk-..."}
                    autoComplete="new-password"
                    className={`w-full rounded-md border border-slate-300 bg-white pl-3 pr-9 py-2 text-xs font-mono text-slate-900 transition ${
                      showPrimaryKey ? "" : "blur-[2px] focus:blur-none"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPrimaryKey((v) => !v)}
                    title={showPrimaryKey ? "Hide API Key" : "Reveal API Key"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPrimaryKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Redundant Failover Provider Section */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                  <GitBranch className="h-4 w-4 text-sky-600" />
                  <span>Redundant Failover Provider (Automatic Fallback)</span>
                </div>
                {selectedFallbackProv && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${billingBadgeStyle(
                      selectedFallbackProv.billing_label
                    )}`}
                  >
                    Failover: {selectedFallbackProv.billing_label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Failover Provider</label>
                  <select
                    value={agentForm.fallback_provider}
                    onChange={(e) => handleFallbackProviderChange(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  >
                    <option value="">— No Failover —</option>
                    {catalog.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_name} [{p.billing_label}]
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Failover Model</label>
                  <select
                    value={agentForm.fallback_model}
                    disabled={!agentForm.fallback_provider}
                    onChange={(e) => setAgentForm((f) => ({ ...f, fallback_model: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 disabled:opacity-50"
                  >
                    {!agentForm.fallback_provider && <option value="">Select provider first</option>}
                    {selectedFallbackProv?.models?.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} ({String(m.billing || "").replace(/_/g, " ")})
                      </option>
                    ))}
                    {selectedFallbackProv?.older_compatible_models?.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} (compat)
                      </option>
                    ))}
                  </select>
                  {selectedFallbackModelObj && (
                    <div className="mt-1 text-[10px] text-slate-500 font-mono truncate">
                      {formatModelBilling(selectedFallbackModelObj)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Failover Base URL</label>
                  <input
                    type="text"
                    disabled={!agentForm.fallback_provider}
                    value={agentForm.fallback_base_url}
                    onChange={(e) => setAgentForm((f) => ({ ...f, fallback_base_url: e.target.value }))}
                    placeholder="Auto-filled"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Failover API Key</label>
                  <div className="relative">
                    <input
                      type={showFallbackKey ? "text" : "password"}
                      disabled={!agentForm.fallback_provider}
                      value={agentForm.fallback_api_key}
                      onChange={(e) => setAgentForm((f) => ({ ...f, fallback_api_key: e.target.value }))}
                      placeholder={editingAgentId ? "Blank = keep existing" : "Backup key"}
                      autoComplete="new-password"
                      className={`w-full rounded-md border border-slate-300 bg-white pl-3 pr-9 py-2 text-xs font-mono text-slate-900 disabled:opacity-50 transition ${
                        showFallbackKey ? "" : "blur-[2px] focus:blur-none"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={!agentForm.fallback_provider}
                      onClick={() => setShowFallbackKey((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 disabled:opacity-40"
                    >
                      {showFallbackKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Capabilities + Allow Router Actions */}
            <div className="space-y-3">
              <div className="font-bold text-slate-800">Agent Capabilities &amp; Safety Guardrails</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {CAPABILITY_DEFS.map((cap) => (
                  <div
                    key={cap.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{cap.label}</div>
                      <div className="text-[10px] text-slate-500 truncate">{cap.desc}</div>
                    </div>
                    <SwitchToggle
                      label={cap.label}
                      checked={Boolean(agentForm.capabilities[cap.key])}
                      onChange={(v) =>
                        setAgentForm((f) => ({
                          ...f,
                          capabilities: { ...f.capabilities, [cap.key]: v },
                        }))
                      }
                    />
                  </div>
                ))}

                {/* Allow Router Actions Switcher */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="font-bold text-amber-900 flex items-center gap-1">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      <span>Allow Router Actions</span>
                    </div>
                    <div className="text-[10px] text-amber-800 truncate">
                      Permit active BGP / switch port execution
                    </div>
                  </div>
                  <SwitchToggle
                    label="Allow Router Actions"
                    checked={Boolean(agentForm.allow_router_actions)}
                    onChange={(v) => setAgentForm((f) => ({ ...f, allow_router_actions: v }))}
                  />
                </div>
              </div>
            </div>

            {/* Training Playbook / System Instructions */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Training Playbook / System Instructions
              </label>
              <textarea
                rows={3}
                value={agentForm.training_prompt}
                onChange={(e) => setAgentForm((f) => ({ ...f, training_prompt: e.target.value }))}
                placeholder="Define IXP NOC operating procedures, RPKI strictness, PeeringDB verification requirements, tone, and escalation boundaries..."
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <SwitchToggle
                  label="Agent Enabled"
                  checked={Boolean(agentForm.enabled)}
                  onChange={(v) => setAgentForm((f) => ({ ...f, enabled: v }))}
                />
                <span>Agent Enabled Immediately</span>
              </label>
              <button
                type="submit"
                disabled={savingAgent}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-5 py-2 font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
              >
                {editingAgentId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {savingAgent
                  ? "Saving..."
                  : editingAgentId
                    ? "Update AI Agent"
                    : "Add AI Agent"}
              </button>
            </div>
          </form>

          {/* Configured Agents Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="font-bold text-slate-900 flex items-center gap-2">
                <Server className="h-4 w-4 text-emerald-600" />
                <span>{t("Configured Multi-API Agents")} ({agents.length})</span>
              </div>
              <span className="text-[11px] text-slate-500">
                {t("API keys are screenshot-blurred by default (hover to inspect masked preview)")}
              </span>
            </div>

            <div className="border-b border-slate-200 px-4">
              <PaginationBar
                total={filteredAgents.length}
                page={agentPage}
                pageSize={agentPageSize}
                onPageChange={setAgentPage}
                onPageSizeChange={setAgentPageSize}
                search={agentSearch}
                onSearchChange={setAgentSearch}
                searchPlaceholder="Search agents, providers, or models..."
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-slate-500">
                    <th className="px-4 py-2.5 font-semibold">{t("Agent")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Primary Provider / Model")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Masked API Key")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Failover")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Capabilities")}</th>
                    <th className="px-4 py-2.5 font-semibold">{t("Status")}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedAgents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                        {agents.length === 0
                          ? t("No AI agents configured yet. Add your first Groq, Gemini, DeepSeek, OpenAI, NVIDIA, or Ollama agent above.")
                          : t("No configured agents match your search filter.")}
                      </td>
                    </tr>
                  ) : (
                    pagedAgents.map((a) => {
                      const provMeta = providerMap[a.provider] || PROVIDER_FALLBACK_META[a.provider] || {};
                      const activeCaps = CAPABILITY_DEFS.filter((c) => a.capabilities?.[c.key]);
                      const testRes = agentTestResults[a.id];
                      const isTesting = testingAgentId === a.id;
                      return (
                        <tr key={a.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5">
                              <span>{a.name}</span>
                              {a.allow_router_actions && (
                                <span
                                  title="Router actions enabled"
                                  className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800"
                                >
                                  <ShieldAlert className="h-2.5 w-2.5" /> ROUTER
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono truncate max-w-[200px]">
                              {a.base_url}
                            </div>
                            {testRes && (
                              <div
                                className={`mt-1.5 inline-flex items-start gap-1.5 rounded-md border px-2 py-1 text-[10px] max-w-[280px] ${
                                  testRes.ok
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                    : "border-red-200 bg-red-50 text-red-700"
                                }`}
                                data-no-translate="1"
                              >
                                {testRes.ok ? (
                                  <CheckCircle2 className="h-3 w-3 shrink-0 mt-0.5 text-emerald-600" />
                                ) : (
                                  <XCircle className="h-3 w-3 shrink-0 mt-0.5 text-red-600" />
                                )}
                                <div className="min-w-0 break-words font-mono">
                                  {testRes.ok ? (
                                    <span>
                                      <strong>OK</strong>
                                      {testRes.latency_ms !== null ? ` · ${testRes.latency_ms}ms` : ""}
                                      {testRes.model ? ` · ${testRes.model}` : ""}
                                      {testRes.failover ? " (failover)" : ""}
                                    </span>
                                  ) : (
                                    <span>{testRes.error}</span>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-800">
                                {provMeta.display_name || a.provider}
                              </span>
                              <span
                                className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${billingBadgeStyle(
                                  provMeta.billing_label
                                )}`}
                              >
                                {provMeta.billing_label || "API"}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-600 mt-0.5">{a.model}</div>
                          </td>
                          <td className="px-4 py-3">
                            {a.has_api_key ? (
                              <span
                                title="Hover to inspect masked API key"
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700 blur-[4px] hover:blur-none transition duration-150 select-none"
                              >
                                <KeyRound className="h-3 w-3 text-slate-500 shrink-0" />
                                {a.api_key_masked}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No key (local/none)</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {a.fallback_provider ? (
                              <div className="inline-flex flex-col rounded-md border border-sky-200 bg-sky-50 px-2 py-1">
                                <span className="text-[10px] font-bold text-sky-700">
                                  {providerMap[a.fallback_provider]?.display_name || a.fallback_provider}
                                </span>
                                <span className="font-mono text-[10px] text-sky-600">{a.fallback_model}</span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">None</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1 max-w-[220px]">
                              {activeCaps.map((c) => (
                                <span
                                  key={c.key}
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                                >
                                  {c.label}
                                </span>
                              ))}
                              {activeCaps.length === 0 && (
                                <span className="text-[10px] text-slate-400">None</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <SwitchToggle
                                label={`Toggle ${a.name}`}
                                checked={Boolean(a.enabled)}
                                disabled={togglingAgentId === a.id}
                                onChange={() => toggleAgentEnabled(a)}
                              />
                              <span
                                className={`text-[10px] font-bold ${
                                  a.enabled ? "text-emerald-700" : "text-slate-400"
                                }`}
                              >
                                {a.enabled ? "ON" : "OFF"}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isTesting}
                                onClick={() => testAgent(a)}
                                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                {isTesting ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Zap className="h-3 w-3" />
                                )}
                                {isTesting ? t("Testing...") : t("Test")}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditAgent(a)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Edit3 className="h-3 w-3" /> {t("Edit")}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteAgent(a)}
                                className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3 w-3" /> {t("Delete")}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Active Atomic Locks Panel (if any) */}
          {activeLocks.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-2">
              <div className="font-bold text-amber-900 flex items-center gap-1.5">
                <Lock className="h-4 w-4" />
                <span>Active Atomic Collision Locks ({activeLocks.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {activeLocks.map((lk) => (
                  <div
                    key={lk.resource_key}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-2 flex items-center justify-between text-[11px]"
                  >
                    <span className="font-mono font-semibold text-slate-800">{lk.resource_key}</span>
                    <span className="text-slate-500">Agent #{lk.agent_id} · until {lk.locked_until}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: MULTI-AGENT DEBATE                                           */}
      {/* =================================================================== */}
      {activeTab === "debate" && (
        <div className="space-y-6">
          <form
            onSubmit={launchDebate}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-sky-600" />
                  Multi-Agent BGP &amp; Peering Engineering Debate
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Select 2 or more enabled agents to run a structured 3-stage engineering review: Proposal, Critique &amp; Verification, and Final Consensus.
                </p>
              </div>
            </div>

            {/* Topic textarea + quick presets */}
            <div className="space-y-2">
              <label className="block font-semibold text-slate-700">
                Engineering Topic / Complex BGP or Peering Question
              </label>
              <textarea
                rows={4}
                required
                value={debateTopic}
                onChange={(e) => setDebateTopic(e.target.value)}
                placeholder="Describe a complex BGP routing policy, RPKI validation edge case, EVPN fabric migration, or peering anomaly for multi-agent peer review..."
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-semibold text-slate-500">Quick scenarios:</span>
                {DEBATE_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setDebateTopic(preset)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    Preset #{idx + 1}
                  </button>
                ))}
              </div>
            </div>

            {/* Participant Checkboxes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Select Participating Agents (minimum 2 enabled)
                </span>
                <span className="text-[11px] text-slate-500">
                  {selectedDebateAgents.length} selected / {enabledAgents.length} enabled
                </span>
              </div>

              {enabledAgents.length < 2 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 flex items-center justify-between gap-3">
                  <span>
                    At least 2 enabled AI agents are required to run a Multi-Agent Debate. Currently {enabledAgents.length} enabled.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("agents")}
                    className="rounded-md bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 shrink-0"
                  >
                    Configure Agents
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {enabledAgents.map((a) => {
                    const checked = selectedDebateAgents.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                          checked
                            ? "border-emerald-300 bg-emerald-50/60"
                            : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDebateAgent(a.id)}
                          className="mt-0.5 h-4 w-4 accent-emerald-600"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{a.name}</div>
                          <div className="font-mono text-[10px] text-slate-500 truncate">
                            {a.provider} / {a.model}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={runningDebate || selectedDebateAgents.length < 2}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {runningDebate ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" /> Running 3-Stage Debate...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" /> Launch Multi-Agent Debate
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Live 3-Stage Debate Output Cards */}
          {liveDebate?.transcript && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  Live Debate Transcript (#{liveDebate.debate_id})
                </h3>
                <button
                  type="button"
                  onClick={() => copyText(liveDebate.consensus || "", "live_consensus", "Consensus copied")}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copiedKey === "live_consensus" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Consensus
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {liveDebate.transcript.map((stage, idx) => {
                  const stageStyle =
                    idx === 0
                      ? { wrap: "border-sky-200 bg-sky-50/40", badge: "bg-sky-100 text-sky-800 border-sky-200", step: "Stage 1" }
                      : idx === 1
                        ? { wrap: "border-amber-200 bg-amber-50/40", badge: "bg-amber-100 text-amber-800 border-amber-200", step: "Stage 2" }
                        : { wrap: "border-emerald-200 bg-emerald-50/50", badge: "bg-emerald-100 text-emerald-800 border-emerald-200", step: "Stage 3" };
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border p-4 flex flex-col gap-3 ${stageStyle.wrap}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${stageStyle.badge}`}>
                            {stageStyle.step} · {stage.role}
                          </span>
                          <div className="font-bold text-slate-900 mt-1.5">{stage.agent}</div>
                          <div className="font-mono text-[10px] text-slate-500">{stage.model}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(stage.content || "", `stage_${idx}`, `${stage.role} copied`)}
                          className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
                          title="Copy stage output"
                        >
                          {copiedKey === `stage_${idx}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                      <div className="rounded-lg border border-slate-200/80 bg-white p-3 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
                        {stage.content}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Past Debates History */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 font-bold text-slate-900 flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-500" />
              <span>Past Multi-Agent Debates History ({debatesHistory.length})</span>
            </div>
            {debatesHistory.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No debates recorded yet. Launch your first engineering debate above.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {debatesHistory.map((d) => {
                  const open = expandedHistoryId === d.id;
                  return (
                    <div key={d.id} className="p-4 hover:bg-slate-50/60 transition-colors">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedHistoryId(open ? null : d.id)}
                          className="text-left flex-1 min-w-0"
                        >
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                              #{d.id}
                            </span>
                            <span className="font-bold text-slate-900 truncate">{d.topic}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-1">{d.created_at}</div>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(d.consensus || "", `hist_${d.id}`, "Consensus copied")}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            {copiedKey === `hist_${d.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedHistoryId(open ? null : d.id)}
                            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {open ? "Collapse" : "View Consensus"}
                          </button>
                        </div>
                      </div>
                      {open && (
                        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 mb-1.5">
                            Final Consensus Recommendation
                          </div>
                          {d.consensus}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: MCP SERVER & AI PROMPTS                                      */}
      {/* =================================================================== */}
      {activeTab === "mcp" && (
        <div className="space-y-6">
          {/* MCP JSON-RPC 2.0 Connection Details */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-sky-600" />
                  OpenIX MCP JSON-RPC 2.0 Server
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Connect Antigravity, Claude, Codex, or DeepSeek directly to your exchange telemetry, members, tickets, and contracts queue.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                  cfg.ai_mcp_enabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-red-200 bg-red-50 text-red-700"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${cfg.ai_mcp_enabled ? "bg-emerald-500" : "bg-red-500"}`}
                />
                {cfg.ai_mcp_enabled ? "MCP ENDPOINT ACTIVE" : "MCP ENDPOINT DISABLED"}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Endpoint URL */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="font-semibold text-slate-700">MCP JSON-RPC 2.0 Endpoint URL</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900">
                    {stateData?.mcp?.endpoint || `${window.location.origin}/api/v1/mcp`}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        stateData?.mcp?.endpoint || `${window.location.origin}/api/v1/mcp`,
                        "mcp_url",
                        "MCP Endpoint URL copied"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-2 font-semibold text-white hover:bg-sky-700 shrink-0"
                  >
                    {copiedKey === "mcp_url" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy
                  </button>
                </div>
                <div className="text-[10px] text-slate-500">
                  Auth Header: <code className="font-mono text-slate-700">X-MCP-Token: &lt;TOKEN&gt;</code> or{" "}
                  <code className="font-mono text-slate-700">Authorization: Bearer &lt;TOKEN&gt;</code>
                </div>
              </div>

              {/* Masked/Blurred MCP Token + Rotate */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">MCP Authentication Token</span>
                  {rotatedToken && (
                    <button
                      type="button"
                      onClick={() => setRevealRotated((v) => !v)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 hover:underline"
                    >
                      {revealRotated ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      {revealRotated ? "Blur Token" : "Reveal Token"}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[160px] rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 overflow-hidden">
                    <span
                      className={`inline-block truncate max-w-full transition ${
                        rotatedToken && revealRotated
                          ? ""
                          : "blur-[4px] hover:blur-none select-none"
                      }`}
                    >
                      {rotatedToken || stateData?.mcp?.token_masked || "oix_mcp_••••••••••••"}
                    </span>
                  </div>
                  {rotatedToken && (
                    <button
                      type="button"
                      onClick={() => copyText(rotatedToken, "mcp_tok", "New MCP Token copied")}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-700 hover:bg-emerald-100 shrink-0"
                    >
                      {copiedKey === "mcp_tok" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={rotateMcpToken}
                    disabled={rotatingToken}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-60 shrink-0"
                  >
                    <RotateCw className={`h-3.5 w-3.5 ${rotatingToken ? "animate-spin" : ""}`} />
                    {rotatingToken ? "Rotating..." : "Rotate & Reveal Token"}
                  </button>
                </div>

                {rotatedToken ? (
                  <label className="inline-flex items-center gap-2 text-[11px] text-emerald-700 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={injectLiveToken}
                      onChange={(e) => setInjectLiveToken(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <span>Substitute newly rotated token directly into prompt cards below</span>
                  </label>
                ) : (
                  <div className="text-[10px] text-slate-500">
                    Token is masked &amp; blurred for screen-sharing safety. Click <strong>Rotate &amp; Reveal Token</strong> to generate a fresh secret.
                  </div>
                )}
              </div>
            </div>

            {/* Available JSON-RPC Tools Strip */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-700 mr-1">Exposed MCP Tools:</span>
              {["get_exchange_overview", "list_members", "list_tickets", "list_contracts"].map((tool) => (
                <span
                  key={tool}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                >
                  {tool}
                </span>
              ))}
            </div>
          </div>

          {/* 4 Ready-to-Copy Integration Prompt Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {promptCards.map((card) => (
              <div
                key={card.id}
                className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${card.badgeCls}`}>
                        {card.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{card.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(card.text, `prompt_${card.id}`, `${card.title} prompt copied`)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 shrink-0"
                  >
                    {copiedKey === `prompt_${card.id}` ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>

                <pre
                  className={`rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap break-all overflow-x-auto ${
                    card.isCode ? "font-mono" : "font-sans"
                  }`}
                >
                  {card.text}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: AUTO PORT DELIVERY                                           */}
      {/* =================================================================== */}
      {activeTab === "provision" && (
        <div className="space-y-6">
          {!cfg.ai_auto_provision_enabled && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3 text-amber-900">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 shrink-0" />
                <span>
                  <strong>Notice:</strong> Automated Port Provisioning master switch is currently <strong>OFF</strong>. Manual admin execution below still works, or enable the master switch in the top bar for autonomous agent triggers.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCfg((c) => ({ ...c, ai_auto_provision_enabled: true }))}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Enable Switch (Unsaved)
              </button>
            </div>
          )}

          <form
            onSubmit={submitPortDelivery}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 shadow-sm"
          >
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Network className="h-4 w-4 text-emerald-600" />
                Automated IX Port Delivery &amp; Initial Quality Telemetry
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Activates the member IX port, runs an initial 8-sample ICMP Ping + RFC 3550 Jitter + TCP Handshake quality probe, and optionally dispatches a formatted HTML welcome report.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Member ASN <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={portForm.asn}
                  onChange={(e) => setPortForm((f) => ({ ...f, asn: e.target.value }))}
                  placeholder="e.g. 64512"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Member NOC Email <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={portForm.member_email}
                  onChange={(e) => setPortForm((f) => ({ ...f, member_email: e.target.value }))}
                  placeholder="noc@member-network.net"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Switch Name</label>
                <input
                  type="text"
                  value={portForm.switch_name}
                  onChange={(e) => setPortForm((f) => ({ ...f, switch_name: e.target.value }))}
                  placeholder="core-sw01"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Port Name</label>
                <input
                  type="text"
                  value={portForm.port_name}
                  onChange={(e) => setPortForm((f) => ({ ...f, port_name: e.target.value }))}
                  placeholder="et-0/0/12"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Port Speed (Mbps)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={portForm.port_speed_mbps}
                    onChange={(e) => setPortForm((f) => ({ ...f, port_speed_mbps: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    {[1000, 10000, 100000].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPortForm((f) => ({ ...f, port_speed_mbps: spd }))}
                        className={`rounded border px-1.5 py-1.5 text-[10px] font-bold ${
                          Number(portForm.port_speed_mbps) === spd
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {spd / 1000}G
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">VLAN ID</label>
                <input
                  type="number"
                  min={1}
                  max={4094}
                  value={portForm.vlan_id}
                  onChange={(e) => setPortForm((f) => ({ ...f, vlan_id: e.target.value }))}
                  placeholder="100"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Peering IPv4</label>
                <input
                  type="text"
                  value={portForm.ipv4}
                  onChange={(e) => setPortForm((f) => ({ ...f, ipv4: e.target.value }))}
                  placeholder="185.1.100.42"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Peering IPv6</label>
                <input
                  type="text"
                  value={portForm.ipv6}
                  onChange={(e) => setPortForm((f) => ({ ...f, ipv6: e.target.value }))}
                  placeholder="2001:7f8:100::42"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Initial Quality Probe Target IP
                </label>
                <input
                  type="text"
                  value={portForm.probe_target_ip}
                  onChange={(e) => setPortForm((f) => ({ ...f, probe_target_ip: e.target.value }))}
                  placeholder="e.g. 185.1.100.42 or 1.1.1.1"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(portForm.send_email)}
                  onChange={(e) => setPortForm((f) => ({ ...f, send_email: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-sky-600" />
                  Send Welcome Telemetry Email
                </span>
              </label>

              <button
                type="submit"
                disabled={provisioningPort}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {provisioningPort ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" /> Provisioning &amp; Probing...
                  </>
                ) : (
                  <>
                    <Activity className="h-4 w-4" /> Provision Port &amp; Run Quality Probe
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Live Provisioning Result & Initial Telemetry Table */}
          {provisionResult && (
            <div className="rounded-xl border border-emerald-200 bg-white p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Port Activated for AS{provisionResult.asn}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {provisionResult.request.switch_name} : {provisionResult.request.port_name} ·{" "}
                      {provisionResult.request.port_speed_mbps} Mbps · VLAN {provisionResult.request.vlan_id}
                    </div>
                  </div>
                </div>

                {/* Email Dispatch Confirmation Badge */}
                {provisionResult.request.send_email ? (
                  provisionResult.mail_sent ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                      <Mail className="h-3.5 w-3.5" /> Welcome Telemetry Email Sent to {provisionResult.request.member_email}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800">
                      <Mail className="h-3.5 w-3.5" /> Email Not Sent: {provisionResult.mail_error || "SMTP unavailable"}
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                    Email dispatch skipped
                  </span>
                )}
              </div>

              {provisionResult.probe ? (
                <div className="rounded-lg border border-slate-200 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                        <th className="px-4 py-2.5 font-semibold">Probe Target IP</th>
                        <th className="px-4 py-2.5 font-semibold">Min RTT</th>
                        <th className="px-4 py-2.5 font-semibold">Avg RTT</th>
                        <th className="px-4 py-2.5 font-semibold">P95 RTT</th>
                        <th className="px-4 py-2.5 font-semibold">Max RTT</th>
                        <th className="px-4 py-2.5 font-semibold">RFC 3550 Jitter</th>
                        <th className="px-4 py-2.5 font-semibold">Packet Loss</th>
                        <th className="px-4 py-2.5 font-semibold">TCP Handshake</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-white font-mono">
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {provisionResult.probe.target_ip}
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {provisionResult.probe.icmp?.min_ms ?? 0} ms
                        </td>
                        <td className="px-4 py-3 font-bold text-sky-700">
                          {provisionResult.probe.icmp?.avg_ms ?? 0} ms
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {provisionResult.probe.icmp?.p95_ms ?? 0} ms
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {provisionResult.probe.icmp?.max_ms ?? 0} ms
                        </td>
                        <td className="px-4 py-3 text-indigo-700">
                          {provisionResult.probe.icmp?.jitter_ms ?? 0} ms
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              (provisionResult.probe.icmp?.packet_loss_pct ?? 0) === 0
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {provisionResult.probe.icmp?.packet_loss_pct ?? 0}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {provisionResult.probe.tcp?.reachable
                            ? `${provisionResult.probe.tcp.handshake_ms} ms (:${provisionResult.probe.tcp.port})`
                            : "Unreachable"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-600">
                  No probe target IP was supplied — port status and speed were updated without running an ICMP/TCP latency probe.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
