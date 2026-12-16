import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";

const META_LABEL_MAP = {
  asn: "ASN",
  as_number: "ASN",
  switch: "Switch",
  switch_name: "Switch",
  switch_id: "Switch ID",
  member: "Member",
  member_name: "Member",
  member_id: "Member ID",
  request_id: "Request ID",
  ticket_id: "Ticket ID",
  port: "Port",
  port_name: "Port",
  vlan: "VLAN",
  vlan_id: "VLAN ID",
  ip: "IP",
  ipv4: "IPv4",
  ipv6: "IPv6",
  user_id: "User ID",
  email: "Email",
  username: "Username",
  status: "Status",
  grade: "Grade",
  score: "Score",
};

function parseMeta(notif) {
  if (!notif) return {};
  if (notif.meta && typeof notif.meta === "object" && !Array.isArray(notif.meta)) {
    return notif.meta;
  }
  if (notif.meta_json) {
    if (typeof notif.meta_json === "object" && !Array.isArray(notif.meta_json)) {
      return notif.meta_json;
    }
    try {
      const parsed = JSON.parse(notif.meta_json);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function getTargetUrl(notif) {
  if (!notif) return "";
  const raw = notif.target_url || parseMeta(notif).target_url || "";
  return typeof raw === "string" ? raw.trim() : "";
}

function formatMetaKey(key) {
  const lower = String(key || "").toLowerCase();
  if (META_LABEL_MAP[lower]) return META_LABEL_MAP[lower];
  return String(key || "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatMetaValue(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "object") {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function formatTimestamp(ts) {
  if (!ts) return "";
  return String(ts).slice(0, 19).replace("T", " ");
}

function getSeverityMeta(severity) {
  const sev = String(severity || "info").toLowerCase();
  if (sev === "critical" || sev === "error") {
    return {
      label: sev === "error" ? "error" : "critical",
      badge: "bg-red-100 text-red-700 border-red-200",
      dot: "bg-red-500",
      Icon: XCircle,
      iconColor: "text-red-600",
    };
  }
  if (sev === "warning" || sev === "warn") {
    return {
      label: "warning",
      badge: "bg-amber-100 text-amber-800 border-amber-200",
      dot: "bg-amber-500",
      Icon: AlertTriangle,
      iconColor: "text-amber-600",
    };
  }
  if (sev === "success") {
    return {
      label: "success",
      badge: "bg-emerald-100 text-emerald-700 border-emerald-200",
      dot: "bg-emerald-500",
      Icon: CheckCircle2,
      iconColor: "text-emerald-600",
    };
  }
  return {
    label: "info",
    badge: "bg-sky-100 text-sky-700 border-sky-200",
    dot: "bg-sky-500",
    Icon: Info,
    iconColor: "text-sky-600",
  };
}

export default function NotificationCenter({ isAdminOrStaff = false }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const alerts = useAlerts();
  const { muted, setMuted, toast, swal } = alerts || {};

  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread_count: 0 });
  const [selected, setSelected] = useState(null);
  const [busyClear, setBusyClear] = useState(false);
  const prevTopId = useRef(null);
  const ref = useRef(null);

  const load = useCallback(() => {
    return apiGet("/notifications?limit=40")
      .then((res) => {
        const items = Array.isArray(res?.items) ? res.items : [];
        const newest = items[0];
        if (newest && prevTopId.current !== null && newest.id > prevTopId.current) {
          if (!newest.is_read) {
            const sev = String(newest.severity || "info").toLowerCase();
            const toastIcon =
              sev === "critical" || sev === "error"
                ? "error"
                : sev === "warning"
                ? "warning"
                : sev === "success"
                ? "success"
                : "info";
            if (toast) {
              toast({ icon: toastIcon, title: newest.title, text: newest.message });
            } else if (!muted) {
              const chime = alerts?.playSound || alerts?.playAlertSound;
              if (typeof chime === "function") chime(toastIcon);
            }
          }
        }
        if (newest) prevTopId.current = newest.id;
        else if (prevTopId.current === null) prevTopId.current = 0;

        setData({
          items,
          unread_count: Number(res?.unread_count ?? items.filter((i) => !i.is_read).length),
        });
      })
      .catch(() => {});
  }, [alerts, muted, toast]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!open && !selected) return undefined;
    const onDoc = (e) => {
      if (selected) return;
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (selected) setSelected(null);
        else setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, selected]);

  const markRead = useCallback(async (notif) => {
    if (!notif || notif.is_read) return;
    setData((prev) => ({
      items: prev.items.map((item) => (item.id === notif.id ? { ...item, is_read: 1 } : item)),
      unread_count: Math.max(0, prev.unread_count - 1),
    }));
    setSelected((prev) => (prev && prev.id === notif.id ? { ...prev, is_read: 1 } : prev));
    await apiSend(`/notifications/${notif.id}/read`, "POST", {}).catch(() => {});
  }, []);

  const markAllRead = async () => {
    setData((prev) => ({
      items: prev.items.map((item) => ({ ...item, is_read: 1 })),
      unread_count: 0,
    }));
    await apiSend("/notifications/read-all", "POST", {}).catch(() => {});
    load();
  };

  const deleteNotification = async (notif, e) => {
    if (e) e.stopPropagation();
    if (!notif) return;
    const snapshot = data;
    const wasUnread = !notif.is_read;

    setData((prev) => ({
      items: prev.items.filter((item) => item.id !== notif.id),
      unread_count: wasUnread ? Math.max(0, prev.unread_count - 1) : prev.unread_count,
    }));
    if (selected?.id === notif.id) {
      setSelected(null);
    }

    try {
      await apiSend(`/notifications/${notif.id}`, "DELETE");
    } catch (ex) {
      setData(snapshot);
      if (toast) {
        toast({ icon: "error", title: "Delete Failed", text: ex.message || "Could not remove notification." });
      }
    }
  };

  const clearAll = async () => {
    if (busyClear || data.items.length === 0) return;
    const ok = swal
      ? await swal({
          icon: "warning",
          title: "Clear All Notifications?",
          text: `Remove all ${data.items.length} notification records from the notification center?`,
          cancelText: t("btn.cancel") || "Cancel",
          confirmText: "Clear All",
        })
      : window.confirm("Clear all notifications?");
    if (!ok) return;

    setBusyClear(true);
    try {
      await apiSend("/notifications", "DELETE");
      setData({ items: [], unread_count: 0 });
      setSelected(null);
      if (toast) {
        toast({ icon: "success", title: "Notifications Cleared", text: "All notifications have been removed." });
      }
    } catch (ex) {
      if (toast) {
        toast({ icon: "error", title: "Clear Failed", text: ex.message || "Failed to clear notifications." });
      }
      load();
    } finally {
      setBusyClear(false);
    }
  };

  const navigateToTarget = (notif, e) => {
    if (e) e.stopPropagation();
    const url = getTargetUrl(notif);
    if (!url) return;
    markRead(notif);
    setSelected(null);
    setOpen(false);
    if (url.startsWith("http://") || url.startsWith("https://")) {
      window.open(url, "_blank", "noopener,noreferrer");
    } else {
      nav(url);
    }
  };

  const openDetail = (notif) => {
    setSelected({ ...notif, is_read: 1 });
    markRead(notif);
  };

  const alertsLink = isAdminOrStaff ? "/admin/settings?tab=notifications" : "/profile#notifications";

  const selectedMeta = selected ? parseMeta(selected) : {};
  const selectedTargetUrl = selected ? getTargetUrl(selected) : "";
  const selectedSev = selected ? getSeverityMeta(selected.severity) : null;
  const selectedMetaEntries = Object.entries(selectedMeta).filter(
    ([k, v]) => k !== "target_url" && v !== null && v !== undefined && String(v).trim() !== ""
  );

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          load();
        }}
        className="relative inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 transition-colors"
        title="Notifications & Uptime Alerts"
        aria-label="Notifications & Uptime Alerts"
      >
        <Bell className="h-4 w-4" />
        {data.unread_count > 0 && (
          <span
            data-no-translate="1"
            className="absolute -top-1 -right-1 h-4 min-w-[16px] rounded-full bg-red-600 px-1 text-[10px] font-bold text-white flex items-center justify-center shadow-sm"
          >
            {data.unread_count > 9 ? "9+" : data.unread_count}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-[420px] z-50 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{t("notif.title") || "Notifications"}</span>
              {data.unread_count > 0 && (
                <span
                  data-no-translate="1"
                  className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700"
                >
                  {data.unread_count} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMuted && setMuted(!muted)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200 transition-colors"
                title={muted ? "Unmute alert sounds" : "Mute alert sounds"}
                aria-label={muted ? "Unmute alert sounds" : "Mute alert sounds"}
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5 text-red-500" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                )}
              </button>
              {data.items.length > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 text-[11px] text-sky-600 font-semibold hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{t("notif.mark_all") || "Mark all read"}</span>
                </button>
              )}
              {isAdminOrStaff && data.items.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  disabled={busyClear}
                  className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 transition-colors"
                  title="Clear all notifications"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear All</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {data.items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <Bell className="h-6 w-6 mx-auto mb-2 text-slate-300" />
                <div>{t("notif.empty") || "No notifications yet."}</div>
              </div>
            ) : (
              data.items.map((n) => {
                const sev = getSeverityMeta(n.severity);
                const targetUrl = getTargetUrl(n);
                return (
                  <div
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openDetail(n)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDetail(n);
                      }
                    }}
                    className={`group flex items-start gap-2.5 px-3.5 py-3 text-xs cursor-pointer transition-colors hover:bg-slate-50 ${
                      n.is_read ? "opacity-80" : "bg-sky-50/40"
                    }`}
                  >
                    <div className="pt-1.5 shrink-0">
                      <span
                        className={`block h-2 w-2 rounded-full ${
                          n.is_read ? "bg-slate-300" : sev.dot
                        }`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${sev.badge}`}
                          >
                            {n.category || "system"}
                          </span>
                          {String(n.severity || "").toLowerCase() === "critical" && (
                            <span className="text-[10px] font-bold uppercase text-red-600">
                              CRITICAL
                            </span>
                          )}
                        </div>
                        <span
                          data-no-translate="1"
                          className="font-mono text-[10px] text-slate-400 shrink-0"
                        >
                          {formatTimestamp(n.created_at)}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900 mt-1 leading-snug">
                        {n.title}
                      </div>
                      <div className="text-slate-600 mt-0.5 line-clamp-2 break-words">
                        {n.message}
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                      {targetUrl && (
                        <button
                          type="button"
                          onClick={(e) => navigateToTarget(n, e)}
                          title="Open related page"
                          aria-label="Open related page"
                          className="rounded-md border border-slate-200 bg-white p-1 text-sky-600 hover:bg-sky-50 hover:border-sky-300 transition-colors"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => deleteNotification(n, e)}
                        title="Delete notification"
                        aria-label="Delete notification"
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-3.5 py-2 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Click any item for full details</span>
            <Link
              to={alertsLink}
              onClick={() => setOpen(false)}
              className="font-semibold text-sky-600 hover:underline"
            >
              {t("notif.configure") || "Configure Alerts"}
            </Link>
          </div>
        </div>
      )}

      {/* Notification Detail Modal */}
      {selected &&
        selectedSev &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notif-detail-title"
            onClick={() => setSelected(null)}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                    {selected.category || "system"}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${selectedSev.badge}`}
                  >
                    <selectedSev.Icon className="h-3 w-3" />
                    {selectedSev.label}
                  </span>
                  <span
                    data-no-translate="1"
                    className="font-mono text-[11px] text-slate-500"
                  >
                    {formatTimestamp(selected.created_at)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close modal"
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
                <div>
                  <h3
                    id="notif-detail-title"
                    className="text-sm sm:text-base font-bold text-slate-900 leading-snug"
                  >
                    {selected.title}
                  </h3>
                  <p className="mt-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                    {selected.message}
                  </p>
                </div>

                {selectedMetaEntries.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Event Details
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedMetaEntries.map(([key, val]) => (
                        <div
                          key={key}
                          data-no-translate="1"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                        >
                          <span className="font-semibold text-slate-500">
                            {formatMetaKey(key)}:
                          </span>
                          <span className="font-mono font-semibold text-slate-900 break-all">
                            {formatMetaValue(val)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(selected.email_sent || selected.webhook_sent) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[10px] font-mono text-slate-500">
                    {Boolean(selected.email_sent) && (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                        Email Dispatched
                      </span>
                    )}
                    {Boolean(selected.webhook_sent) && (
                      <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700">
                        Webhook Dispatched
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button
                  type="button"
                  onClick={() => deleteNotification(selected)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Notification</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Close
                  </button>
                  {selectedTargetUrl && (
                    <button
                      type="button"
                      onClick={() => navigateToTarget(selected)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
                    >
                      <span>Go to Related Page</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
