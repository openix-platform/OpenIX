import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, ScrollText, ShieldCheck } from "lucide-react";
import { apiGet } from "../lib/api";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";

function actionBadgeClass(action) {
  const a = (action || "").toLowerCase();
  if (a.includes("delete") || a.includes("remove") || a.includes("revoke")) {
    return "bg-red-50 text-red-700 border border-red-200";
  }
  if (a.includes("create") || a.includes("add") || a.includes("import")) {
    return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  }
  if (a.includes("update") || a.includes("edit") || a.includes("settings")) {
    return "bg-sky-50 text-sky-700 border border-sky-200";
  }
  if (a.includes("login") || a.includes("auth") || a.includes("2fa")) {
    return "bg-indigo-50 text-indigo-700 border border-indigo-200";
  }
  return "bg-slate-100 text-slate-700 border border-slate-200";
}

function formatUtcTimestamp(ts) {
  if (!ts) return "—";
  try {
    return String(ts).replace("T", " ").replace(/\.\d+/, "").replace("+00:00", " UTC").replace("Z", " UTC");
  } catch {
    return String(ts);
  }
}

export default function AuditLogsPage() {
  const { t } = useI18n();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const load = useCallback(() => {
    setLoading(true);
    setErr("");
    const params = new URLSearchParams({
      q: debouncedQ.trim(),
      page: String(page),
      per_page: String(pageSize),
    });
    apiGet(`/admin/audit-logs?${params.toString()}`)
      .then((d) => {
        setItems(d.items || []);
        setTotal(d.total ?? 0);
      })
      .catch((ex) => {
        setErr(ex.message || "Failed to load audit logs.");
      })
      .finally(() => setLoading(false));
  }, [debouncedQ, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-amber-600" />
            <span>{t("Audit Logs")}</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {t("Immutable administrative & NOC operational audit trail")} ({total.toLocaleString()} {t("recorded events")}).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" /> {t("Read-Only Ledger")}
          </span>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
          </button>
        </div>
      </div>

      {/* Audit Table with Live Search & Pagination */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4">
          <PaginationBar
            total={total}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            search={q}
            onSearchChange={setQ}
            searchPlaceholder="Filter actor, action, target, summary, IP..."
          />
        </div>

        <div className="overflow-x-auto">
          {err ? (
            <div className="p-6 text-center text-xs text-red-700 bg-red-50">{err}</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">{t("Timestamp (UTC)")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Actor")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Action")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Target")}</th>
                  <th className="px-4 py-3 font-semibold">{t("Summary")}</th>
                  <th className="px-4 py-3 font-semibold text-right">{t("IP Address")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">{t("common.loading")}</td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {debouncedQ.trim() ? t("No audit events match your search filter.") : t("No audit log entries recorded yet.")}
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap" data-no-translate="1">
                        {formatUtcTimestamp(row.created_at)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900" data-no-translate="1">{row.actor_email || "system"}</div>
                        <div className="text-[10px] uppercase font-bold text-slate-500">{row.actor_role || "admin"}</div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap" data-no-translate="1">
                        <span className={`inline-block rounded px-2 py-0.5 font-mono text-[10px] font-bold ${actionBadgeClass(row.action)}`}>
                          {row.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap" data-no-translate="1">
                        {row.target_type ? (
                          <span>
                            {row.target_type}
                            {row.target_id ? <span className="text-slate-400"> #{row.target_id}</span> : null}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-[380px] break-words">
                        {row.summary || "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] text-slate-600 whitespace-nowrap" data-no-translate="1">
                        {row.ip_address || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {total > pageSize && (
          <div className="border-t border-slate-200 px-4">
            <PaginationBar
              compact
              total={total}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </div>
    </div>
  );
}
