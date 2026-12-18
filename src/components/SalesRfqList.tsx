import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Copy, Download, Eye, FileDown, Search, AlertTriangle } from 'lucide-react';
import { usePaginatedRfqs } from '../hooks/usePaginatedRfqs';
import { AppUser, Customer, RFQ } from '../types/rfq';
import {
  formatDisplayDate,
  formatNameWithInactive,
  getEditWindowInfo,
  matchesUnifiedStatusFilter,
  rfqNeedsReassignment,
  UNIFIED_STATUS_SELECT_OPTIONS,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { RfqSlaCell } from './RfqSlaBadge';
import { RevisionBadge, StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

interface SalesRfqListProps {
  currentUser?: AppUser;
  rfqs: RFQ[];
  users?: AppUser[];
  customers?: Customer[];
  statusFilter: UnifiedStatusFilter;
  dataVersion?: number;
  onChangeStatusFilter: (filter: UnifiedStatusFilter) => void;
  onSelectRfq: (rfq: RFQ) => void;
  onJumpToCreate: () => void;
  onRepeatOrder?: (rfq: RFQ) => void;
  onOpenExport?: () => void;
}

const QUICK_FILTER_BUTTONS: Array<{ value: UnifiedStatusFilter; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'Waiting Sales Admin', label: 'Waiting Sales Admin' },
  { value: 'Quotation In Progress', label: 'Quotation In Progress' },
  { value: 'On-Going Negotiation', label: 'Quotation Ready / Negotiation' },
  { value: 'Re-Negotiation (Product Review)', label: 'Re-Negotiation' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

export function SalesRfqList({
  currentUser,
  rfqs,
  users = [],
  customers = [],
  statusFilter,
  dataVersion = 0,
  onChangeStatusFilter,
  onSelectRfq,
  onJumpToCreate,
  onRepeatOrder,
  onOpenExport,
}: SalesRfqListProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const tableContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rfqs.filter((rfq) => {
      if (!matchesUnifiedStatusFilter(rfq.status, statusFilter, rfq.hasRevisionRequest)) {
        return false;
      }
      if (!q) return true;
      const picNames = rfq.items
        .map((i) => `${i.assignedPicName} ${(i.assignedPicNames ?? []).join(' ')}`.toLowerCase())
        .join(' ');
      return (
        rfq.rfqNumber.toLowerCase().includes(q) ||
        rfq.title.toLowerCase().includes(q) ||
        rfq.customerName.toLowerCase().includes(q) ||
        picNames.includes(q)
      );
    });
  }, [rfqs, searchQuery, statusFilter]);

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
    resetDeps: [searchQuery, statusFilter, currentUser?.id],
    enableServerPagination: Boolean(currentUser?.id),
    serverFilters: currentUser?.id
      ? {
          searchQuery,
          statusFilter,
          salesId: currentUser.id,
        }
      : undefined,
    dataVersion,
  });

  return (
    <div
      ref={tableContainerRef}
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Toolbar */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              RFQ &amp; Quotation Pipeline ({totalItems})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any RFQ row to review Product PIC pricing, generate full or partial quotations, send revisions, or close Win/Loss.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="flex items-center gap-2">
              <label
                htmlFor="sales-status-filter"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Filter by RFQ Status:
              </label>
              <select
                id="sales-status-filter"
                value={statusFilter}
                onChange={(e) => onChangeStatusFilter(e.target.value as UnifiedStatusFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {UNIFIED_STATUS_SELECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="READY_GROUP">Ready for Quotation (Full & Partial)</option>
              </select>
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search RFQ #, title, customer, PIC..."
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

        {/* Interactive Status Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {QUICK_FILTER_BUTTONS.map((opt) => (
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

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700">No RFQs match the current filter.</p>
          <p className="text-xs text-slate-500">
            Adjust your status filter or create a new Request for Quotation.
          </p>
          <div className="flex items-center justify-center gap-2">
            {statusFilter !== 'All' && (
              <button
                type="button"
                onClick={() => onChangeStatusFilter('All')}
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
              >
                Show All Statuses
              </button>
            )}
            <button
              type="button"
              onClick={onJumpToCreate}
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              Create RFQ
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                <th className="py-2.5 px-4">Title</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Created Date</th>
                <th className="py-2.5 px-4">Assigned PIC(s)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap min-w-[225px]">SLA Accept (24h)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {paginatedRows.map((rfq) => {
                const uniquePics = Array.from(
                  new Set(
                    rfq.items.flatMap((i) => {
                      if (i.assignedPicNames && i.assignedPicNames.length > 0) {
                        return i.assignedPicNames.map((name, idx) =>
                          formatNameWithInactive(name, users, {
                            id: i.assignedPicIds?.[idx],
                          }),
                        );
                      }
                      return [
                        formatNameWithInactive(i.assignedPicName, users, {
                          id: i.assignedPicId,
                        }),
                      ];
                    }),
                  ),
                );
                const pricedCount = rfq.items.filter((i) => i.pricingStatus === 'Priced').length;
                const quotedCount = rfq.items.filter((i) => i.pricingStatus === 'Quoted').length;
                const pendingCount = rfq.items.filter(
                  (i) => i.pricingStatus === 'Pending Pricing',
                ).length;
                const editWindow = getEditWindowInfo(rfq.createdAt, rfq.status, nowMs);

                return (
                  <tr
                    key={rfq.id}
                    onClick={() => onSelectRfq(rfq)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{rfq.rfqNumber}</span>
                        <RevisionBadge
                          revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                          compact
                        />
                      </div>
                      {!editWindow.isClosed && (
                        <div
                          className={`inline-flex items-center gap-1 mt-1 text-[10px] font-sans font-medium ${
                            editWindow.isEditable ? 'text-blue-600' : 'text-slate-400'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          <span>{editWindow.label}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 text-xs sm:text-sm line-clamp-1">
                        {rfq.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                        <span>
                          {rfq.items.length} item{rfq.items.length === 1 ? '' : 's'}
                          {pricedCount > 0 ? ` · ${pricedCount} Priced` : ''}
                          {quotedCount > 0 ? ` · ${quotedCount} Quoted` : ''}
                          {pendingCount > 0 ? ` · ${pendingCount} Pending` : ''}
                          {rfq.quotations.length > 0 ? ` · ${rfq.quotations.length} Batch` : ''}
                        </span>
                        {rfq.parentRfqId && (
                          <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-indigo-50 text-indigo-700 border-indigo-200">
                            Repeat
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-0">
                      <div className="text-sm font-medium text-slate-800 whitespace-nowrap">
                        {rfq.customerName}
                      </div>
                      <div className="text-xs text-slate-500 font-sans flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums">{rfq.customerId}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {(rfq.topDays !== null && rfq.topDays !== undefined
                            ? Number(rfq.topDays)
                            : 0) === 0
                            ? 'TOP 0 Days (CBD)'
                            : `TOP ${Number(rfq.topDays)} Days`}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-sans text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDisplayDate(rfq.createdDate)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {uniquePics.join(', ')}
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
                      <RfqSlaCell rfq={rfq} nowMs={nowMs} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {rfq.quotations.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const latest = rfq.quotations[rfq.quotations.length - 1];
                              void downloadQuotationPdf(rfq, latest, users, customers);
                            }}
                            title={`Download ${rfq.quotations[rfq.quotations.length - 1].quotationNumber}.pdf`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>Download PDF</span>
                          </button>
                        )}
                        {onRepeatOrder &&
                          (rfq.quotations.length > 0 ||
                            rfq.status === 'Win' ||
                            rfq.status === 'Loss') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRepeatOrder(rfq);
                              }}
                              title="Duplicate this RFQ as a Repeat Order with a new RFQ number"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-medium text-indigo-700 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Repeat Order</span>
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRfq(rfq);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Details</span>
                        </button>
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
        scrollTargetRef={tableContainerRef}
        isLoading={isLoading}
      />
    </div>
  );
}
