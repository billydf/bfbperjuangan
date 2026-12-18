import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Download, Edit3, Search } from 'lucide-react';
import { usePaginatedRfqs } from '../hooks/usePaginatedRfqs';
import { AppUser, RFQ } from '../types/rfq';
import {
  formatDisplayDate,
  formatNameWithInactive,
  matchesUnifiedStatusFilter,
  rfqNeedsReassignment,
  UNIFIED_STATUS_SELECT_OPTIONS,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { RfqSlaCell } from './RfqSlaBadge';
import { SlaAcceptanceWidget } from './SlaAcceptanceWidget';
import { RevisionBadge, StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

interface ProductQueueProps {
  currentUser: AppUser;
  users?: AppUser[];
  rfqs: RFQ[];
  statusFilter: UnifiedStatusFilter;
  dataVersion?: number;
  onChangeStatusFilter: (filter: UnifiedStatusFilter) => void;
  onAcceptRfq: (rfqId: string) => Promise<void> | void;
  onOpenPricing: (rfq: RFQ) => void;
  onOpenExport?: () => void;
}

const QUICK_QUEUE_FILTERS: Array<{ value: UnifiedStatusFilter; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'Re-Negotiation (Product Review)', label: 'Re-Negotiation Review' },
  { value: 'On-Going Negotiation', label: 'On-Going Negotiation' },
  { value: 'REVISION', label: 'Revision Requested' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

export function ProductQueue({
  currentUser,
  users = [],
  rfqs,
  statusFilter,
  dataVersion = 0,
  onChangeStatusFilter,
  onAcceptRfq,
  onOpenPricing,
  onOpenExport,
}: ProductQueueProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [acceptingRfqId, setAcceptingRfqId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const queueContainerRef = useRef<HTMLDivElement>(null);

  const handleAcceptClick = async (rfqId: string) => {
    if (acceptingRfqId) return;
    setAcceptingRfqId(rfqId);
    try {
      await onAcceptRfq(rfqId);
    } finally {
      setAcceptingRfqId(null);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const assignedCategories = currentUser.assignedCategories ?? [];

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rfqs.filter((rfq) => {
      if (!matchesUnifiedStatusFilter(rfq.status, statusFilter, rfq.hasRevisionRequest)) {
        return false;
      }
      if (!q) return true;
      return (
        rfq.rfqNumber.toLowerCase().includes(q) ||
        rfq.title.toLowerCase().includes(q) ||
        rfq.customerName.toLowerCase().includes(q) ||
        rfq.salesName.toLowerCase().includes(q)
      );
    });
  }, [rfqs, statusFilter, searchQuery]);

  const {
    currentPage,
    pageSize,
    totalItems,
    paginatedRows,
    isLoading,
    setCurrentPage,
    setPageSize,
  } = usePaginatedRfqs({
    clientRows: filtered,
    defaultPageSize: 20,
    resetDeps: [searchQuery, statusFilter, currentUser.id],
    enableServerPagination: assignedCategories.length > 0,
    serverFilters:
      assignedCategories.length > 0
        ? {
            searchQuery,
            statusFilter,
            categories: assignedCategories,
          }
        : undefined,
    dataVersion,
  });

  return (
    <div className="space-y-6">
      <SlaAcceptanceWidget
        currentUser={currentUser}
        rfqs={rfqs}
        users={users.length > 0 ? users : [currentUser]}
        onSelectRfq={onOpenPricing}
        compactForQueue
      />

      <div
        ref={queueContainerRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              Incoming &amp; Active RFQ Queue ({totalItems})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing RFQs containing{' '}
              <span className="font-medium text-slate-700">
                {assignedCategories.join(', ') || 'No Categories Assigned'}
              </span>{' '}
              items{currentUser.productGroup ? ` (${currentUser.productGroup} Division)` : ''}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="flex items-center gap-2">
              <label
                htmlFor="product-status-filter"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Filter by RFQ Status:
              </label>
              <select
                id="product-status-filter"
                value={statusFilter}
                onChange={(e) => onChangeStatusFilter(e.target.value as UnifiedStatusFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {UNIFIED_STATUS_SELECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="REVISION">Revision Requested</option>
                <option value="IN_PROGRESS_PIC">In Progress (Accepted / Partial)</option>
              </select>
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search RFQ #, customer, Sales..."
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {QUICK_QUEUE_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChangeStatusFilter(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === opt.value
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">
            No RFQs found in this status filter.
          </p>
          <p className="text-xs text-slate-500">
            New RFQs submitted by Sales for {assignedCategories.join(' & ') || 'your categories'} will appear here automatically.
          </p>
          {statusFilter !== 'All' && (
            <button
              type="button"
              onClick={() => onChangeStatusFilter('All')}
              className="mt-2 inline-flex items-center justify-center px-4 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
            >
              Show All Statuses
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                <th className="py-2.5 px-4">Title &amp; My Assigned Items</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Sales Creator</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Created Date</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap min-w-[225px]">SLA Accept (24h)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Workflow Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {paginatedRows.map((rfq) => {
                const matchingItems = rfq.items.filter((item) =>
                  assignedCategories.includes(item.category),
                );
                const myPendingCount = matchingItems.filter(
                  (i) =>
                    i.pricingStatus === 'Pending Pricing' ||
                    i.pricingStatus === 'Unable to Quote / Delayed',
                ).length;
                const myPricedCount = matchingItems.filter(
                  (i) => i.pricingStatus === 'Priced' || i.pricingStatus === 'Quoted',
                ).length;
                const hasFlaggedItem = matchingItems.some(
                  (item) => item.revisionRequested || item.qtyModifiedReverify,
                );
                const hasQtyReverify = matchingItems.some((item) => item.qtyModifiedReverify);
                const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';
                const isSubmitted = rfq.status === 'Submitted';
                const isReNegotiation = rfq.status === 'Re-Negotiation (Product Review)';
                const hasUnacceptedMatchingItems =
                  !isClosed &&
                  !isReNegotiation &&
                  matchingItems.some(
                    (item) => !item.acceptedAt && item.pricingStatus === 'Pending Pricing',
                  );
                const needsAcceptance = !isClosed && (isSubmitted || hasUnacceptedMatchingItems);

                return (
                  <tr
                    key={rfq.id}
                    className={`transition-colors ${
                      hasFlaggedItem || rfq.hasRevisionRequest || isReNegotiation
                        ? 'bg-orange-50/40 hover:bg-orange-50/70'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{rfq.rfqNumber}</span>
                        <RevisionBadge
                          revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                          compact
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 text-xs sm:text-sm line-clamp-1">
                        {rfq.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {matchingItems.length} assigned item{matchingItems.length === 1 ? '' : 's'}
                        {myPendingCount > 0 ? ` · ${myPendingCount} Pending` : ''}
                        {myPricedCount > 0 ? ` · ${myPricedCount} Priced/Quoted` : ''}
                        {hasQtyReverify ? ' · Qty Modified - Re-verify' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-0">
                      <div className="text-sm font-medium text-slate-800 whitespace-nowrap">
                        {rfq.customerName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">{rfq.customerId}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {formatNameWithInactive(rfq.salesName, users, {
                        id: rfq.salesId,
                        email: rfq.salesEmail,
                      })}
                    </td>
                    <td className="py-3 px-4 text-xs font-sans text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDisplayDate(rfq.createdDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge
                          status={rfq.status}
                          hasRevisionRequest={rfq.hasRevisionRequest}
                        />
                        {rfqNeedsReassignment(rfq, users) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-amber-50 text-amber-800 border-amber-300">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Needs Reassignment</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-top">
                      <RfqSlaCell
                        rfq={rfq}
                        nowMs={nowMs}
                        scopedCategories={assignedCategories}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {needsAcceptance ? (
                          <button
                            type="button"
                            disabled={acceptingRfqId === rfq.id}
                            onClick={() => void handleAcceptClick(rfq.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {acceptingRfqId === rfq.id
                                ? 'Accepting...'
                                : isSubmitted
                                ? 'Accept RFQ'
                                : 'Accept Item'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenPricing(rfq)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                              rfq.hasRevisionRequest ||
                              isReNegotiation ||
                              rfq.status === 'Accepted' ||
                              myPendingCount > 0
                                ? 'bg-slate-900 hover:bg-slate-800 text-white'
                                : 'border border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>
                              {isReNegotiation
                                ? 'Review Re-Negotiation'
                                : rfq.hasRevisionRequest
                                ? 'Review Revision'
                                : myPendingCount > 0
                                ? 'Fill Pricing'
                                : 'View / Edit Pricing'}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <TablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="RFQs"
        scrollTargetRef={queueContainerRef}
        isLoading={isLoading}
      />
      </div>
    </div>
  );
}
