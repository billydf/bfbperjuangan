import { RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TablePaginationProps {
  currentPage: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  scrollTargetRef?: RefObject<HTMLElement | null>;
  isLoading?: boolean;
}

type PageToken = number | 'ellipsis-left' | 'ellipsis-right';

function buildPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const tokens: PageToken[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    tokens.push('ellipsis-left');
  }

  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }

  if (windowEnd < totalPages - 1) {
    tokens.push('ellipsis-right');
  }

  tokens.push(totalPages);
  return tokens;
}

export function TablePagination({
  currentPage,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [20, 50, 100],
  itemLabel = 'RFQs',
  scrollTargetRef,
  isLoading = false,
}: TablePaginationProps) {
  const safeTotal = Math.max(0, totalItems);
  const totalPages = Math.max(1, Math.ceil(safeTotal / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const startRow = safeTotal === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endRow = safeTotal === 0 ? 0 : Math.min(safeCurrentPage * pageSize, safeTotal);

  const pageTokens = buildPageTokens(safeCurrentPage, totalPages);

  const scrollToTop = () => {
    if (scrollTargetRef?.current) {
      scrollTargetRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectPage = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped === safeCurrentPage) return;
    onPageChange(clamped);
    scrollToTop();
  };

  const handleSelectPageSize = (nextSize: number) => {
    if (!onPageSizeChange) return;
    onPageSizeChange(nextSize);
    onPageChange(1);
    scrollToTop();
  };

  return (
    <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      {/* Left: Compact range & total count */}
      <div className="text-xs text-slate-600 tabular-nums flex items-center gap-2">
        {safeTotal === 0 ? (
          <span>Showing 0 of 0 {itemLabel}</span>
        ) : (
          <span>
            Showing{' '}
            <span className="font-semibold text-slate-900">
              {startRow}–{endRow}
            </span>{' '}
            of <span className="font-semibold text-slate-900">{safeTotal}</span> {itemLabel}
          </span>
        )}
        {isLoading && (
          <span className="text-[11px] font-medium text-blue-600 animate-pulse">
            Loading...
          </span>
        )}
      </div>

      {/* Center / Right: Page-size selector + Prev / Page Numbers / Next */}
      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <select
              aria-label={`Rows per page for ${itemLabel}`}
              value={pageSize}
              onChange={(e) => handleSelectPageSize(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / page
                </option>
              ))}
            </select>
          </div>
        )}

        <nav aria-label="Pagination" className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={safeCurrentPage <= 1}
            onClick={() => handleSelectPage(safeCurrentPage - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Previous</span>
          </button>

          <div className="hidden xs:inline-flex sm:inline-flex items-center gap-1">
            {pageTokens.map((token) => {
              if (token === 'ellipsis-left' || token === 'ellipsis-right') {
                return (
                  <span
                    key={token}
                    className="px-1.5 py-1 text-xs text-slate-400 select-none"
                  >
                    ...
                  </span>
                );
              }

              const isActive = token === safeCurrentPage;
              return (
                <button
                  key={token}
                  type="button"
                  onClick={() => handleSelectPage(token)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`min-w-[30px] h-[30px] px-2 rounded-lg text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white border border-blue-600 shadow-xs'
                      : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {token}
                </button>
              );
            })}
          </div>

          <span className="sm:hidden text-xs font-sans text-slate-600 px-2 tabular-nums">
            {safeCurrentPage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={safeCurrentPage >= totalPages}
            onClick={() => handleSelectPage(safeCurrentPage + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-white text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </nav>
      </div>
    </div>
  );
}
