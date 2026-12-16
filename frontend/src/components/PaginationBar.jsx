import React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useI18n } from "../lib/i18n";

/**
 * Reusable live table toolbar + pagination bar (Light & Dark compatible, 30-language i18n).
 * Supports both client-side and server-side pagination seamlessly.
 */
export default function PaginationBar({
  total = 0,
  page = 1,
  pageSize = 10,
  onPageChange,
  onPageSizeChange,
  search = "",
  onSearchChange,
  searchPlaceholder = "Search...",
  pageSizes = [10, 25, 50],
  compact = false,
  rightSlot = null,
}) {
  const { t } = useI18n();
  const safeSize = Math.max(1, Number(pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil((Number(total) || 0) / safeSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * safeSize + 1;
  const end = Math.min(total, safePage * safeSize);

  const pageNums = [];
  const windowSize = 5;
  let pStart = Math.max(1, safePage - Math.floor(windowSize / 2));
  let pEnd = Math.min(totalPages, pStart + windowSize - 1);
  if (pEnd - pStart + 1 < windowSize) {
    pStart = Math.max(1, pEnd - windowSize + 1);
  }
  for (let i = pStart; i <= pEnd; i++) pageNums.push(i);

  return (
    <div className={`flex flex-wrap items-center justify-between gap-2.5 ${compact ? "py-2" : "py-2.5 px-1"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {typeof onSearchChange === "function" && (
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                onSearchChange(e.target.value);
                if (onPageChange) onPageChange(1);
              }}
              placeholder={t(searchPlaceholder)}
              className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none w-48 sm:w-56"
            />
          </div>
        )}
        <span className="text-xs text-slate-500">
          {t("Showing")} <strong className="text-slate-700">{start}–{end}</strong> {t("of")}{" "}
          <strong className="text-slate-700">{total}</strong>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {rightSlot}
        {typeof onPageSizeChange === "function" && (
          <select
            value={safeSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              if (onPageChange) onPageChange(1);
            }}
            aria-label={t("Rows per page")}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
          >
            {pageSizes.map((sz) => (
              <option key={sz} value={sz}>
                {sz} / {t("page")}
              </option>
            ))}
          </select>
        )}

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange && onPageChange(safePage - 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t("Previous")}</span>
          </button>

          {pStart > 1 && (
            <button
              type="button"
              onClick={() => onPageChange && onPageChange(1)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              1
            </button>
          )}
          {pStart > 2 && <span className="px-1 text-xs text-slate-400">…</span>}

          {pageNums.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onPageChange && onPageChange(n)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                n === safePage
                  ? "border-sky-600 bg-sky-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {n}
            </button>
          ))}

          {pEnd < totalPages - 1 && <span className="px-1 text-xs text-slate-400">…</span>}
          {pEnd < totalPages && (
            <button
              type="button"
              onClick={() => onPageChange && onPageChange(totalPages)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {totalPages}
            </button>
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange && onPageChange(safePage + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="hidden sm:inline">{t("Next")}</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
