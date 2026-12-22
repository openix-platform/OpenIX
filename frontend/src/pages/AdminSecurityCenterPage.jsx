import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  FileWarning,
  Globe,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Unlock,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";

function SwitchToggle({ checked, onChange, disabled = false, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label || "Toggle"}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
      } ${checked ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600"}`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

export default function AdminSecurityCenterPage() {
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const { swal, toast } = useAlerts();

  const [tab, setTab] = useState("events"); // events | targets | ips | abuse | settings
  const [metrics, setMetrics] = useState({});
  const [cfg, setCfg] = useState(null);
  const [autoSaveState, setAutoSaveState] = useState("idle");
  const autoTimer = useRef(null);

  // Events pagination
  const [events, setEvents] = useState([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [eventsPage, setEventsPage] = useState(1);
  const [eventsQ, setEventsQ] = useState("");
  const [acctFilter, setAcctFilter] = useState("all");

  // Targets pagination
  const [targets, setTargets] = useState([]);
  const [targetsTotal, setTargetsTotal] = useState(0);
  const [targetsPage, setTargetsPage] = useState(1);

  // IPs pagination
  const [ips, setIps] = useState([]);
  const [ipsTotal, setIpsTotal] = useState(0);
  const [ipsPage, setIpsPage] = useState(1);
  const [ipsQ, setIpsQ] = useState("");

  // Abuse reports & modal
  const [abuseReports, setAbuseReports] = useState([]);
  const [abuseTotal, setAbuseTotal] = useState(0);
  const [abusePage, setAbusePage] = useState(1);
  const [abuseModal, setAbuseModal] = useState(null);
  const [abuseSending, setAbuseSending] = useState(false);

  const loadOverview = () =>
    apiGet("/admin/security-center/overview")
      .then((d) => {
        setMetrics(d.metrics || {});
        setCfg(d.settings || null);
      })
      .catch(() => {});

  const loadEvents = (p = eventsPage, q = eventsQ, af = acctFilter) =>
    apiGet(`/admin/security-center/events?page=${p}&page_size=20&account_filter=${af}&q=${encodeURIComponent(q)}`)
      .then((d) => {
        setEvents(d.items || []);
        setEventsTotal(d.total || 0);
      })
      .catch(() => {});

  const loadTargets = (p = targetsPage, af = acctFilter) =>
    apiGet(`/admin/security-center/targets?page=${p}&page_size=20&account_filter=${af}`)
      .then((d) => {
        setTargets(d.items || []);
        setTargetsTotal(d.total || 0);
      })
      .catch(() => {});

  const loadIps = (p = ipsPage, q = ipsQ) =>
    apiGet(`/admin/security-center/ips?page=${p}&page_size=20&q=${encodeURIComponent(q)}`)
      .then((d) => {
        setIps(d.items || []);
        setIpsTotal(d.total || 0);
      })
      .catch(() => {});

  const loadAbuse = (p = abusePage) =>
    apiGet(`/admin/security-center/abuse/reports?page=${p}&page_size=20`)
      .then((d) => {
        setAbuseReports(d.items || []);
        setAbuseTotal(d.total || 0);
      })
      .catch(() => {});

  useEffect(() => {
    loadOverview();
    return () => { if (autoTimer.current) clearTimeout(autoTimer.current); };
  }, []);

  useEffect(() => {
    if (tab === "events") loadEvents(eventsPage, eventsQ, acctFilter);
    if (tab === "targets") loadTargets(targetsPage, acctFilter);
    if (tab === "ips") loadIps(ipsPage, ipsQ);
    if (tab === "abuse") loadAbuse(abusePage);
  }, [tab, eventsPage, targetsPage, ipsPage, abusePage, acctFilter]);

  const autoSaveCfg = async (patch) => {
    const prev = cfg;
    setCfg((c) => ({ ...(c || {}), ...patch }));
    setAutoSaveState("saving");
    if (autoTimer.current) clearTimeout(autoTimer.current);
    try {
      const res = await apiSend("/admin/security-center/settings", "PUT", patch);
      if (res?.settings) setCfg(res.settings);
      setAutoSaveState("saved");
      autoTimer.current = setTimeout(() => setAutoSaveState("idle"), 2200);
    } catch (ex) {
      setCfg(prev);
      setAutoSaveState("idle");
      swal({ icon: "error", title: "Save Error", text: ex.message });
    }
  };

  const handleIpAction = async (ip, action) => {
    try {
      await apiSend("/admin/security-center/ip-action", "POST", { ip, action, duration_minutes: 60 });
      toast({
        icon: "success",
        title: action === "waf_trap" ? `${ip} WAF CAPTCHA duvarına alındı` : action === "block" ? `${ip} engellendi` : `${ip} kilidi kaldırıldı`,
      });
      loadIps();
      loadOverview();
    } catch (ex) {
      swal({ icon: "error", title: "Action Failed", text: ex.message });
    }
  };

  const openAbusePreview = async (ip) => {
    try {
      const d = await apiGet(`/admin/security-center/abuse/preview?ip=${encodeURIComponent(ip)}`);
      setAbuseModal(d);
    } catch (ex) {
      swal({ icon: "error", title: "Abuse Preview Failed", text: ex.message });
    }
  };

  const sendAbuseReport = async (e) => {
    e.preventDefault();
    if (!abuseModal?.abuse_email?.trim()) {
      swal({ icon: "warning", title: isTr ? "Abuse E-posta Gerekli" : "Abuse Email Required" });
      return;
    }
    setAbuseSending(true);
    try {
      await apiSend("/admin/security-center/abuse/send", "POST", {
        ip: abuseModal.ip,
        abuse_email: abuseModal.abuse_email.trim(),
        subject: abuseModal.subject,
        body_text: abuseModal.body_text,
      });
      toast({ icon: "success", title: isTr ? "ISP Abuse Raporu Gönderildi" : "ISP Abuse Report Sent" });
      setAbuseModal(null);
      loadOverview();
      loadIps();
      loadAbuse();
    } catch (ex) {
      swal({ icon: "error", title: "Send Failed", text: ex.message });
    } finally {
      setAbuseSending(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-emerald-700" />
            {isTr ? "Güvenlik Merkezi — Brute-Force, WAF & ISP Abuse" : "Security Center — Brute-Force, WAF & ISP Abuse"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isTr
              ? "Canlı saldırı telemetrisi, mevcut/olmayan hesap analizleri, etkileşimli WAF CAPTCHA duvarı ve otomatik ISP Abuse bildirimi."
              : "Live attack telemetry, existing vs non-existent account probing, interactive WAF CAPTCHA wall, and automated ISP abuse reporting."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {autoSaveState === "saving" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 border border-sky-200 px-3 py-1 text-[11px] font-semibold text-sky-700">
              <Loader2 className="h-3 w-3 animate-spin" /> {isTr ? "Kaydediliyor..." : "Saving..."}
            </span>
          )}
          {autoSaveState === "saved" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-700">
              <Check className="h-3 w-3" /> {isTr ? "Otomatik kaydedildi" : "Auto-saved"}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              loadOverview();
              if (tab === "events") loadEvents();
              if (tab === "targets") loadTargets();
              if (tab === "ips") loadIps();
              if (tab === "abuse") loadAbuse();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> {isTr ? "Yenile" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Executive Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: isTr ? "Son 24s Olay" : "Events (24h)", val: metrics.events_24h ?? 0, sub: `Total: ${metrics.total_events ?? 0}`, icon: Activity, cls: "text-sky-700" },
          { label: isTr ? "Aktif WAF IP" : "WAF-Trapped IPs", val: metrics.waf_active_ips ?? 0, sub: `Blocked: ${metrics.blocked_active_ips ?? 0}`, icon: ShieldAlert, cls: "text-amber-600" },
          { label: isTr ? "Mevcut Hesaba Atak" : "Existing Accounts", val: metrics.existing_account_hits ?? 0, sub: isTr ? "Kayıtlı hesaplar" : "Registered accounts", icon: UserCheck, cls: "text-red-600" },
          { label: isTr ? "Olmayan Hesap Probu" : "Non-Existent Probes", val: metrics.nonexistent_account_hits ?? 0, sub: isTr ? "Geçersiz kullanıcı adları" : "Unknown usernames", icon: UserX, cls: "text-slate-700" },
          { label: isTr ? "Abuse Raporları" : "ISP Abuse Reports", val: metrics.abuse_reports_sent ?? 0, sub: `Total: ${metrics.abuse_reports_total ?? 0}`, icon: FileWarning, cls: "text-emerald-700" },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-semibold">{m.label}</span>
                <Icon className={`h-4 w-4 ${m.cls}`} />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{m.val}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">{m.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {[
            { id: "events", icon: Activity, label: isTr ? "Canlı Saldırı Logları" : "Live Attack Logs" },
            { id: "targets", icon: UserCheck, label: isTr ? "Hedef Hesaplar" : "Targeted Accounts" },
            { id: "ips", icon: Globe, label: isTr ? "Saldırgan IP'ler & WAF" : "Attacker IPs & WAF" },
            { id: "abuse", icon: Mail, label: isTr ? "ISP Abuse & Şablon" : "ISP Abuse & Template" },
            { id: "settings", icon: SlidersHorizontal, label: isTr ? "Koruma Ayarları" : "Defense Settings" },
          ].map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold transition-colors ${
                tab === id ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: LIVE ATTACK LOGS */}
      {tab === "events" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {[
                { id: "all", label: isTr ? "Tümü" : "All" },
                { id: "existing", label: isTr ? "Mevcut Hesaplar" : "Existing Accounts" },
                { id: "nonexistent", label: isTr ? "Olmayan Hesaplar" : "Non-Existent" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setAcctFilter(f.id); setEventsPage(1); }}
                  className={`rounded-lg px-3 py-1.5 font-semibold ${
                    acctFilter === f.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); setEventsPage(1); loadEvents(1, eventsQ, acctFilter); }} className="flex gap-1.5">
              <input
                value={eventsQ}
                onChange={(e) => setEventsQ(e.target.value)}
                placeholder={isTr ? "IP, hedef hesap veya ISP ara..." : "Search IP, account, ISP..."}
                className="h-8 w-52 rounded-lg border border-slate-200 px-2.5"
              />
              <button type="submit" className="h-8 rounded-lg bg-slate-900 px-3 text-white font-semibold">
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="px-4 py-2.5">UTC</th>
                  <th className="px-4 py-2.5">IP &amp; Geo</th>
                  <th className="px-4 py-2.5">ISP / ASN</th>
                  <th className="px-4 py-2.5">{isTr ? "Hedef Hesap" : "Target Account"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Olay" : "Event"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{ev.created_at}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      <span className="mr-1.5">{ev.country_flag}</span>{ev.ip}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-[200px] truncate">
                      {ev.isp || "—"}{ev.asn ? ` (AS${ev.asn})` : ""}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-800">{ev.target_identifier || "—"}</span>
                        {ev.target_identifier && (
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            ev.account_exists ? "bg-red-50 text-red-700 border border-red-200" : "bg-slate-100 text-slate-600 border border-slate-200"
                          }`}>
                            {ev.account_exists ? (isTr ? "Mevcut" : "Exists") : (isTr ? "Yok" : "Unknown")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {ev.event_type}
                      </span>
                    </td>
                  </tr>
                ))}
                {events.length === 0 && (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">{isTr ? "Kayıt bulunamadı." : "No security events recorded yet."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="p-3 border-t border-slate-100">
            <PaginationBar page={eventsPage} pageSize={20} total={eventsTotal} onPageChange={setEventsPage} />
          </div>
        </div>
      )}

      {/* TAB 2: TARGETED ACCOUNTS (EXISTING VS NON-EXISTENT) */}
      {tab === "targets" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 flex items-center gap-1.5">
            {[
              { id: "all", label: isTr ? "Tümü" : "All Targets" },
              { id: "existing", label: isTr ? "Mevcut Hesaplar" : "Existing Accounts" },
              { id: "nonexistent", label: isTr ? "Olmayan Hesaplar" : "Non-Existent Nicknames" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => { setAcctFilter(f.id); setTargetsPage(1); }}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  acctFilter === f.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="px-4 py-2.5">{isTr ? "Hedef Hesap / Nick" : "Target Identifier"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Durum" : "Account Status"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Hatalı Deneme" : "Attempts"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Farklı IP" : "Distinct IPs"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Son Deneme" : "Last Attempt"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {targets.map((t) => (
                  <tr key={t.target}>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{t.target}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        t.account_exists ? "bg-red-50 text-red-700 border border-red-200" : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}>
                        {t.account_exists ? (isTr ? "Kayıtlı Hesap" : "Existing Account") : (isTr ? "Olmayan Hesap" : "Non-Existent")}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-red-700">{t.attempts}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">{t.distinct_ips}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{t.last_attempt}</td>
                  </tr>
                ))}
                {targets.length === 0 && (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">{isTr ? "Hedef hesap kaydı yok." : "No targeted accounts yet."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="p-3 border-t border-slate-100">
            <PaginationBar page={targetsPage} pageSize={20} total={targetsTotal} onPageChange={setTargetsPage} />
          </div>
        </div>
      )}

      {/* TAB 3: ATTACKER IPS & WAF / ABUSE CONTROLS */}
      {tab === "ips" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 flex justify-end">
            <form onSubmit={(e) => { e.preventDefault(); setIpsPage(1); loadIps(1, ipsQ); }} className="flex gap-1.5">
              <input value={ipsQ} onChange={(e) => setIpsQ(e.target.value)} placeholder="IP / ISP / ASN..." className="h-8 w-52 rounded-lg border border-slate-200 px-2.5" />
              <button type="submit" className="h-8 rounded-lg bg-slate-900 px-3 text-white"><Search className="h-3.5 w-3.5" /></button>
            </form>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                <tr>
                  <th className="px-4 py-2.5">IP</th>
                  <th className="px-4 py-2.5">ISP / ASN</th>
                  <th className="px-4 py-2.5">{isTr ? "Deneme (Mevcut/Yok)" : "Attempts (Exist/Unk)"}</th>
                  <th className="px-4 py-2.5">{isTr ? "Durum" : "Status"}</th>
                  <th className="px-4 py-2.5 text-right">{isTr ? "İşlemler" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ips.map((row) => (
                  <tr key={row.ip}>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <span className="mr-1.5">{row.country_flag}</span>{row.ip}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <div>{row.isp || "—"}{row.asn ? ` (AS${row.asn})` : ""}</div>
                      {row.abuse_email && <div className="text-[10px] font-mono text-slate-400">{row.abuse_email}</div>}
                    </td>
                    <td className="px-4 py-2.5 font-mono">
                      <strong className="text-red-700">{row.total_attempts}</strong>
                      <span className="text-slate-400 ml-1">({row.existing_count}/{row.nonexistent_count})</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        row.is_blocked_active ? "bg-red-100 text-red-800" :
                        row.is_waf_active ? "bg-amber-100 text-amber-800" :
                        row.status === "abuse_reported" ? "bg-purple-100 text-purple-800" :
                        "bg-slate-100 text-slate-600"
                      }`}>
                        {row.is_blocked_active ? "BLOCKED" : row.is_waf_active ? "WAF CAPTCHA" : row.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => handleIpAction(row.ip, "waf_trap")} className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-100">
                        WAF
                      </button>
                      <button type="button" onClick={() => handleIpAction(row.ip, "block")} className="rounded-md border border-red-200 bg-red-50 px-2 py-1 font-semibold text-red-700 hover:bg-red-100">
                        <Ban className="h-3 w-3 inline mr-0.5" /> {isTr ? "Engelle" : "Block"}
                      </button>
                      {(row.is_waf_active || row.is_blocked_active) && (
                        <button type="button" onClick={() => handleIpAction(row.ip, "unblock")} className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-700">
                          <Unlock className="h-3 w-3 inline mr-0.5" /> {isTr ? "Aç" : "Unblock"}
                        </button>
                      )}
                      <button type="button" onClick={() => openAbusePreview(row.ip)} className="rounded-md bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800">
                        <Mail className="h-3 w-3 inline mr-1" /> Abuse
                      </button>
                    </td>
                  </tr>
                ))}
                {ips.length === 0 && (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">{isTr ? "Saldırgan IP kaydı yok." : "No attacker IPs recorded yet."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="p-3 border-t border-slate-100">
            <PaginationBar page={ipsPage} pageSize={20} total={ipsTotal} onPageChange={setIpsPage} />
          </div>
        </div>
      )}

      {/* TAB 4: ABUSE TEMPLATE & SENT REPORTS */}
      {tab === "abuse" && cfg && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{isTr ? "Profesyonel ISP Abuse Şablonu" : "ISP Abuse Report Template"}</h2>
                <p className="text-[11px] text-slate-500">
                  Değişkenler: <code>{"{ip}"}</code>, <code>{"{asn}"}</code>, <code>{"{isp}"}</code>, <code>{"{country}"}</code>, <code>{"{attempts}"}</code>, <code>{"{targets}"}</code>, <code>{"{log_table}"}</code>, <code>{"{ixp_name}"}</code>, <code>{"{noc_email}"}</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => autoSaveCfg({ bf_abuse_template: cfg.bf_abuse_template })}
                className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 font-semibold text-white"
              >
                {isTr ? "Şablonu Kaydet" : "Save Template"}
              </button>
            </div>
            <textarea
              rows={10}
              value={cfg.bf_abuse_template || ""}
              onChange={(e) => setCfg({ ...cfg, bf_abuse_template: e.target.value })}
              className="w-full rounded-lg border border-slate-200 p-3 font-mono text-[11px] leading-relaxed"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-900">
              {isTr ? "Abuse Bildirim Geçmişi" : "Abuse Report History"} ({abuseTotal})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                  <tr>
                    <th className="px-4 py-2.5">UTC</th>
                    <th className="px-4 py-2.5">IP / ISP</th>
                    <th className="px-4 py-2.5">Abuse Email</th>
                    <th className="px-4 py-2.5">{isTr ? "Deneme" : "Attempts"}</th>
                    <th className="px-4 py-2.5">{isTr ? "Durum" : "Status"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {abuseReports.map((rep) => (
                    <tr key={rep.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{rep.created_at}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold">{rep.country_flag} {rep.ip} ({rep.isp})</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{rep.abuse_email || "—"}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-red-700">{rep.total_attempts}</td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          rep.status === "sent" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
                        }`}>
                          {rep.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {abuseReports.length === 0 && (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-400">{isTr ? "Henüz abuse raporu yok." : "No abuse reports yet."}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-3 border-t border-slate-100">
              <PaginationBar page={abusePage} pageSize={20} total={abuseTotal} onPageChange={setAbusePage} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: MODERN AUTO-SAVING SWITCHERS & THRESHOLD RULES */}
      {tab === "settings" && cfg && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { k: "bf_enabled", title: isTr ? "Brute-Force Koruması" : "Brute-Force Protection", desc: isTr ? "Hatalı giriş denemelerini gerçek zamanlı izle ve engelle" : "Real-time authentication attack mitigation" },
              { k: "bf_waf_enabled", title: isTr ? "WAF CAPTCHA Duvarı" : "Interactive WAF CAPTCHA Wall", desc: isTr ? "Kesinleşmiş brute-force IP'lerini WAF CAPTCHA ekranında tut" : "Trap confirmed attacker IPs behind WAF CAPTCHA" },
              { k: "bf_user_failed_login_mail", title: isTr ? "Hatalı Giriş Kullanıcı Uyarısı" : "Failed Login User Email Alerts", desc: isTr ? "Yanlış şifre ve 20+ denemede ülke bayraklı ISP raporu gönder" : "Email users on wrong password & 20+ brute-force attempts" },
              { k: "bf_user_reset_mail", title: isTr ? "Parola Sıfırlama Güvenlik Maili" : "Password Reset Security Notice", desc: isTr ? "Sıfırlama talebinde 'Bu işlem size mi ait?' tablolı uyarı maili" : "Send tabulated ISP/Geo warning on password reset" },
              { k: "bf_abuse_enabled", title: isTr ? "ISP Abuse Raporlama" : "ISP Abuse Reporting", desc: isTr ? "Üst sınır aşılınca ilgili ISP abuse adresini otomatik bul" : "Auto-discover ISP abuse-mailbox and build report" },
              { k: "bf_abuse_auto_send", title: isTr ? "Otomatik Abuse Maili Gönder" : "Auto-Send ISP Abuse Email", desc: isTr ? "Kesinleşmiş eşik aşılınca ISP abuse adresine otomatik ilet" : "Automatically dispatch abuse email when threshold hit" },
            ].map((sw) => {
              const on = Boolean(cfg[sw.k]);
              return (
                <div key={sw.k} className={`flex items-center justify-between gap-3 rounded-xl border p-4 shadow-sm ${on ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 bg-white"}`}>
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{sw.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{sw.desc}</div>
                  </div>
                  <SwitchToggle checked={on} onChange={(val) => autoSaveCfg({ [sw.k]: val })} label={sw.title} />
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-slate-900">
                {isTr ? "Otomatik / Özel Kural Eşikleri (X Hatalı İstek → Aksiyon)" : "Auto / Custom Rule Thresholds"}
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {["auto", "custom"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => autoSaveCfg({ bf_mode: m })}
                    className={`rounded-md px-3 py-1 font-semibold ${cfg.bf_mode === m ? "bg-emerald-700 text-white" : "text-slate-600"}`}
                  >
                    {m === "auto" ? (isTr ? "Oto Koruma" : "Auto Protection") : (isTr ? "Özel Kurallar" : "Custom Rules")}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "İlk Eşik (X Hatalı Deneme)" : "Initial Threshold (Attempts)"}</label>
                <input type="number" min={2} max={100} value={cfg.bf_max_attempts} onChange={(e) => setCfg({ ...cfg, bf_max_attempts: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Zaman Penceresi (Dakika)" : "Window (Minutes)"}</label>
                <input type="number" min={1} max={1440} value={cfg.bf_window_minutes} onChange={(e) => setCfg({ ...cfg, bf_window_minutes: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "İlk Aksiyon" : "Primary Action"}</label>
                <select value={cfg.bf_action} onChange={(e) => setCfg({ ...cfg, bf_action: e.target.value })} className="w-full h-9 rounded-lg border border-slate-200 px-2.5">
                  <option value="captcha_waf">{isTr ? "WAF CAPTCHA Duvarına Al" : "Trap in WAF CAPTCHA"}</option>
                  <option value="temp_block">{isTr ? "Geçici IP Engelle" : "Temporary IP Block"}</option>
                  <option value="alert_only">{isTr ? "Sadece Logla & Uyar" : "Log & Alert Only"}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "WAF Duvarı Eşiği" : "WAF Trap Threshold"}</label>
                <input type="number" min={3} max={500} value={cfg.bf_waf_threshold} onChange={(e) => setCfg({ ...cfg, bf_waf_threshold: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "WAF Süresi (Dakika)" : "WAF Duration (Minutes)"}</label>
                <input type="number" min={5} max={10080} value={cfg.bf_waf_duration_minutes} onChange={(e) => setCfg({ ...cfg, bf_waf_duration_minutes: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Hesap Brute-Force Uyarısı" : "Account Alert Threshold"}</label>
                <input type="number" min={3} max={500} value={cfg.bf_account_alert_threshold} onChange={(e) => setCfg({ ...cfg, bf_account_alert_threshold: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "ISP Abuse Üst Sınırı" : "ISP Abuse Threshold"}</label>
                <input type="number" min={5} max={1000} value={cfg.bf_abuse_threshold} onChange={(e) => setCfg({ ...cfg, bf_abuse_threshold: Number(e.target.value) })} className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono" />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() =>
                    autoSaveCfg({
                      bf_max_attempts: Number(cfg.bf_max_attempts),
                      bf_window_minutes: Number(cfg.bf_window_minutes),
                      bf_action: cfg.bf_action,
                      bf_waf_threshold: Number(cfg.bf_waf_threshold),
                      bf_waf_duration_minutes: Number(cfg.bf_waf_duration_minutes),
                      bf_account_alert_threshold: Number(cfg.bf_account_alert_threshold),
                      bf_abuse_threshold: Number(cfg.bf_abuse_threshold),
                    })
                  }
                  className="w-full h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 font-semibold text-white"
                >
                  {isTr ? "Eşikleri Kaydet" : "Save Thresholds"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE-PAGE ISP ABUSE REPORT PREVIEW & SEND MODAL */}
      {abuseModal && (
        <div className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setAbuseModal(null)}>
          <form onSubmit={sendAbuseReport} onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-600" />
                {isTr ? "ISP Abuse Raporu ve Bildirimi" : "ISP Abuse Report & Dispatch"} — {abuseModal.country_flag} {abuseModal.ip}
              </div>
              <button type="button" onClick={() => setAbuseModal(null)} className="p-1 text-slate-500 hover:bg-slate-200 rounded">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ISP Abuse Mailbox</label>
                  <input
                    required
                    type="email"
                    value={abuseModal.abuse_email || ""}
                    onChange={(e) => setAbuseModal({ ...abuseModal, abuse_email: e.target.value })}
                    placeholder="abuse@isp.example"
                    className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ISP / ASN</label>
                  <input readOnly value={`${abuseModal.isp} (AS${abuseModal.asn})`} className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-slate-600" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Konu" : "Subject"}</label>
                <input value={abuseModal.subject || ""} onChange={(e) => setAbuseModal({ ...abuseModal, subject: e.target.value })} className="w-full h-9 rounded-lg border border-slate-200 px-3" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{isTr ? "Abuse Raporu İçeriği" : "Report Body"}</label>
                <textarea rows={12} value={abuseModal.body_text || ""} onChange={(e) => setAbuseModal({ ...abuseModal, body_text: e.target.value })} className="w-full rounded-lg border border-slate-200 p-3 font-mono text-[11px]" />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setAbuseModal(null)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700">
                {isTr ? "Kapat" : "Close"}
              </button>
              <button type="submit" disabled={abuseSending} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-60">
                <Send className="h-3.5 w-3.5" /> {abuseSending ? (isTr ? "Gönderiliyor..." : "Sending...") : (isTr ? "Abuse Bildirimini Gönder" : "Send Abuse Report")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
