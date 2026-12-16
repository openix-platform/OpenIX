import React, { useEffect, useState } from "react";
import { Code2, Copy, ExternalLink, Key, Play, Plus, Trash2 } from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";

const ENDPOINT_GROUPS = [
  {
    group: "Platform & Telemetry",
    items: [
      { method: "GET", path: "/api/v1/health", desc: "Platform health & version status" },
      { method: "GET", path: "/api/v1/dashboard?range=24h", desc: "Aggregate KPIs, traffic series & switch summary" },
      { method: "GET", path: "/api/v1/traffic?scope=aggregate&target_id=0&range=24h", desc: "Auto-scaled bps/Gbps traffic series (aggregate, switch, or member)" },
      { method: "GET", path: "/api/v1/ixf/member-export.json", desc: "Official Euro-IX IX-F v1.0 JSON member export" },
    ],
  },
  {
    group: "Members, Euro-IX & PeeringDB",
    items: [
      { method: "GET", path: "/api/v1/members?page=1&per_page=25", desc: "Paginated IXP members directory (filter by q, policy, rpki)" },
      { method: "POST", path: "/api/v1/members", desc: "Create a new member ASN record (admin/staff)" },
      { method: "POST", path: "/api/v1/members/bulk-delete", desc: "Bulk delete selected or imported members (admin/staff)" },
      { method: "POST", path: "/api/v1/members/refresh-rpki", desc: "Verify RPKI ROA validity for all members via RIPE Stat" },
      { method: "GET", path: "/api/v1/euroix/ixp?country=DE", desc: "Search exchanges in Euro-IX IXPDB" },
      { method: "POST", path: "/api/v1/euroix/import", desc: "Import IXP profile & member list from Euro-IX IXPDB" },
      { method: "GET", path: "/api/v1/peeringdb/ix?country=DE", desc: "Search exchanges in PeeringDB" },
      { method: "POST", path: "/api/v1/peeringdb/import", desc: "Import real member ASNs from PeeringDB" },
    ],
  },
  {
    group: "Switch Fabric & Telemetry Polling",
    items: [
      { method: "GET", path: "/api/v1/switches", desc: "List physical switches & discovered interface counters" },
      { method: "POST", path: "/api/v1/switches", desc: "Connect a MikroTik RouterOS (SSH/REST) or SNMP v2c switch" },
      { method: "PUT", path: "/api/v1/switches/{id}", desc: "Update switch credentials, polling driver, or metadata" },
      { method: "POST", path: "/api/v1/switches/{id}/poll", desc: "Trigger immediate live interface counter poll" },
      { method: "POST", path: "/api/v1/switches/{id}/assign-port", desc: "Map a physical switch port to an IXP member ASN" },
      { method: "POST", path: "/api/v1/switches/{id}/auto-match-ports", desc: "Auto-match interface descriptions to registered member ASNs" },
    ],
  },
  {
    group: "Peering Matrix & Network Tools",
    items: [
      { method: "GET", path: "/api/v1/peering-matrix?page=1&per_page=15", desc: "Paginated Route Server & bilateral peering matrix" },
      { method: "POST", path: "/api/v1/peering-requests", desc: "Submit bilateral peering request & dispatch email template" },
      { method: "GET", path: "/api/v1/looking-glass?q=1.1.1.0/24", desc: "Live BGP Looking Glass & RPKI ROA lookup" },
      { method: "GET", path: "/api/v1/tools/rpki?prefix=1.1.1.0/24&asn=13335", desc: "Live RPKI ROA validator" },
      { method: "GET", path: "/api/v1/tools/rdap?q=AS13335", desc: "RDAP / WHOIS lookup for IP or ASN" },
      { method: "GET", path: "/api/v1/tools/dns?target=1.1.1.1", desc: "DNS & Reverse PTR lookup" },
      { method: "GET", path: "/api/v1/tools/cidr?cidr=192.0.2.0/24", desc: "IPv4/IPv6 CIDR subnet calculator" },
    ],
  },
  {
    group: "Tickets, Policies, Profile & API Keys",
    items: [
      { method: "GET", path: "/api/v1/tickets", desc: "List NOC support tickets for current account or exchange" },
      { method: "POST", path: "/api/v1/tickets", desc: "Open a new NOC support ticket with ASN & priority" },
      { method: "GET", path: "/api/v1/policies?lang=en", desc: "Fetch localized Peering, User, MANRS, Membership & GDPR policies" },
      { method: "GET", path: "/api/v1/profile", desc: "Read current operator profile, ASNs & notification preferences" },
      { method: "GET", path: "/api/v1/api-keys", desc: "List active personal API keys and scopes" },
      { method: "POST", path: "/api/v1/api-keys", desc: "Generate a new scoped personal API key (read / read,write)" },
    ],
  },
];

function methodBadge(method) {
  if (method === "GET") return "bg-emerald-50 border-emerald-200 text-emerald-700";
  if (method === "POST") return "bg-sky-50 border-sky-200 text-sky-700";
  if (method === "PUT") return "bg-amber-50 border-amber-200 text-amber-800";
  return "bg-red-50 border-red-200 text-red-700";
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

export default function ApiDocsPage() {
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [keys, setKeys] = useState([]);
  const [keyName, setKeyName] = useState("");
  const [keyScope, setKeyScope] = useState("read");
  const [newKey, setNewKey] = useState("");
  const [tryOut, setTryOut] = useState(null);
  const [tryingPath, setTryingPath] = useState("");

  const loadKeys = () => apiGet("/api-keys").then((d) => setKeys(d.items || [])).catch(() => {});
  useEffect(() => { loadKeys(); }, []);

  const createKey = async (e) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    try {
      const res = await apiSend("/api-keys", "POST", { name: keyName.trim(), scopes: keyScope });
      setNewKey(res.api_key);
      setKeyName("");
      toast({ icon: "success", title: "API Key Created", text: "Copy your key now — it will not be shown again." });
      loadKeys();
    } catch (ex) {
      swal({ icon: "error", title: "Sign In Required", text: ex.message });
    }
  };

  const revoke = async (id) => {
    const ok = await swal({ icon: "warning", title: "Revoke API Key?", text: "Applications using this key will immediately lose access.", confirmText: "Revoke", cancelText: "Cancel" });
    if (!ok) return;
    await apiSend(`/api-keys/${id}`, "DELETE").catch(() => {});
    toast({ icon: "success", title: "API Key Revoked" });
    loadKeys();
  };

  const testEndpoint = async (ep) => {
    setTryingPath(ep.path);
    try {
      const tok = getAuthToken();
      const headers = { Accept: "application/json" };
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const res = await fetch(ep.path, { headers });
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch { /* keep raw text */ }
      setTryOut({ path: ep.path, status: res.status, body: formatted.slice(0, 2400) });
    } catch (ex) {
      setTryOut({ path: ep.path, status: "ERR", body: ex.message });
    } finally {
      setTryingPath("");
    }
  };

  const copyNewKey = () => {
    copyTextSafe(newKey);
    toast({ icon: "success", title: "Copied" });
  };

  const origin = window.location.origin;

  return (
    <div className="space-y-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("apidocs.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("apidocs.sub")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5 text-sky-600" /> Swagger /docs
          </a>
          <a href="/openapi.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5 text-sky-600" /> OpenAPI JSON
          </a>
        </div>
      </div>

      {/* API Keys Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
          <Key className="h-4 w-4 text-sky-600" /> Personal API Keys
        </div>
        <form onSubmit={createKey} className="flex flex-wrap gap-2">
          <input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key label (e.g. Provisioning CI)" className="flex-1 min-w-[200px] h-9 rounded-md border border-slate-200 px-3" />
          <select value={keyScope} onChange={(e) => setKeyScope(e.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-3 font-mono text-xs">
            <option value="read">Scope: read (Read-Only)</option>
            <option value="read,write">Scope: read,write (Full Automation)</option>
          </select>
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 h-9 font-semibold text-white hover:bg-sky-700">
            <Plus className="h-3.5 w-3.5" /> Generate Key
          </button>
        </form>

        {newKey && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 flex flex-wrap items-center justify-between gap-2">
            <code data-no-translate="1" className="font-mono font-bold text-emerald-900 break-all">{newKey}</code>
            <button type="button" onClick={copyNewKey} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1 font-semibold text-white hover:bg-emerald-800">
              <Copy className="h-3 w-3" /> Copy Key
            </button>
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {keys.length === 0 ? (
            <div className="py-4 text-slate-500">No active API keys. Sign in and generate a key above.</div>
          ) : (
            keys.map((k) => (
              <div key={k.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900" data-no-translate="1">{k.name}</span>
                  <span className="font-mono text-slate-500" data-no-translate="1">{k.key_prefix}...</span>
                  {k.scopes && (
                    <span data-no-translate="1" className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                      {k.scopes}
                    </span>
                  )}
                  <span data-no-translate="1" className="text-[11px] font-mono text-slate-400">
                    Last used: {k.last_used_at ? String(k.last_used_at).slice(0, 19).replace("T", " ") + " UTC" : "Never"}
                  </span>
                </div>
                <button type="button" onClick={() => revoke(k.id)} className="text-red-600 hover:underline inline-flex items-center gap-1">
                  <Trash2 className="h-3.5 w-3.5" /> Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Interactive Endpoint Reference */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900"><Code2 className="h-4 w-4 text-sky-600" /> Interactive API Reference</div>
          <code data-no-translate="1" className="text-[11px] text-slate-500">curl -H &quot;X-API-Key: oix_...&quot; {origin}/api/v1/members</code>
        </div>

        <div className="divide-y divide-slate-200">
          {ENDPOINT_GROUPS.map((grp) => (
            <div key={grp.group}>
              <div className="bg-slate-50/80 px-5 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {grp.group}
              </div>
              <div className="divide-y divide-slate-100">
                {grp.items.map((ep) => {
                  const canTryLive = ep.method === "GET" && !ep.path.includes("{");
                  return (
                    <div key={`${ep.method}-${ep.path}`} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span data-no-translate="1" className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${methodBadge(ep.method)}`}>
                          {ep.method}
                        </span>
                        <code data-no-translate="1" className="font-mono font-semibold text-slate-900 break-all">{ep.path}</code>
                        <span className="text-slate-500">— {ep.desc}</span>
                      </div>
                      {canTryLive && (
                        <button
                          type="button"
                          disabled={tryingPath === ep.path}
                          onClick={() => testEndpoint(ep)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3 text-sky-600" /> {tryingPath === ep.path ? "Running..." : "Try Live"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {tryOut && (
          <div className="border-t border-slate-700 bg-slate-950 text-slate-100 p-4 font-mono text-[11px]" data-no-translate="1">
            <div className="text-emerald-400 mb-2">HTTP {tryOut.status} · {tryOut.path}</div>
            <pre className="whitespace-pre-wrap overflow-x-auto max-h-80">{tryOut.body}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
