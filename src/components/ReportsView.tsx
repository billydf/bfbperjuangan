import { useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { getCategoriesForUser } from '../data/seedData';
import { usePaginatedRfqs } from '../hooks/usePaginatedRfqs';
import { AppUser, ProductCategoryConfig, RFQ, RfqStatus } from '../types/rfq';
import {
  calculateRfqTotalCogs,
  calculateRfqTotalSelling,
  formatDisplayDate,
  formatIdr,
  getOffsetIsoDate,
  getTodayIsoDate,
  isDateInPeriod,
  matchesUnifiedStatusFilter,
  ReportPeriod,
  UNIFIED_STATUS_SELECT_OPTIONS,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { SlaAcceptanceWidget } from './SlaAcceptanceWidget';
import { StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

interface ReportsViewProps {
  currentUser: AppUser;
  rfqs: RFQ[]; // Already scoped to user hierarchy
  allRfqs?: RFQ[];
  users?: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  dataVersion?: number;
  onSelectRfq: (rfq: RFQ) => void;
  onOpenExport?: () => void;
}

const PERIODS: ReportPeriod[] = ['Daily', 'Weekly', 'Monthly'];
const ALL_STATUSES: RfqStatus[] = [
  'Submitted',
  'Accepted',
  'Partially Priced',
  'Priced / On Process',
  'Waiting Sales Admin',
  'Quotation In Progress',
  'Quotation Ready / On-Going Negotiation',
  'On-Going Negotiation (Partial)',
  'On-Going Negotiation',
  'Re-Negotiation (Product Review)',
  'Win',
  'Loss',
];

export function ReportsView({
  currentUser,
  rfqs,
  allRfqs,
  users = [],
  categoryConfigs,
  dataVersion = 0,
  onSelectRfq,
  onOpenExport,
}: ReportsViewProps) {
  const [period, setPeriod] = useState<ReportPeriod>('Monthly');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<UnifiedStatusFilter>('All');
  const winLossContainerRef = useRef<HTMLElement>(null);
  const historyContainerRef = useRef<HTMLElement>(null);

  const isSales =
    currentUser.role === 'SALES' ||
    currentUser.role === 'SALES_ADMIN' ||
    currentUser.role === 'SALES_MANAGER' ||
    currentUser.role === 'VP_SALES' ||
    currentUser.role === 'B2B_HEAD' ||
    currentUser.role === 'SUPER_ADMIN';
  const showSlaAnalytics =
    currentUser.role === 'PRODUCT_PIC' ||
    currentUser.role === 'PRODUCT_MANAGER' ||
    currentUser.role === 'VP_PRODUCT' ||
    currentUser.role === 'B2B_HEAD' ||
    currentUser.role === 'SUPER_ADMIN';
  const assignedCategories = getCategoriesForUser(currentUser, categoryConfigs);

  // For Product PIC / Product Exec COGS calculation, compute total COGS across items matching scoped categories
  const getRelevantCogs = (rfq: RFQ): number => {
    if (isSales) return calculateRfqTotalCogs(rfq);
    return rfq.items
      .filter((item) => assignedCategories.includes(item.category))
      .reduce((sum, item) => sum + (item.cogsIdr || 0) * item.quantity, 0);
  };

  const winLossRfqs = useMemo(
    () => rfqs.filter((r) => r.status === 'Win' || r.status === 'Loss'),
    [rfqs],
  );

  const winRfqs = useMemo(() => winLossRfqs.filter((r) => r.status === 'Win'), [winLossRfqs]);
  const lossRfqs = useMemo(() => winLossRfqs.filter((r) => r.status === 'Loss'), [winLossRfqs]);

  const totalClosed = winLossRfqs.length;
  const winRate = totalClosed > 0 ? Math.round((winRfqs.length / totalClosed) * 100) : 0;

  const totalWinValue = winRfqs.reduce(
    (sum, r) => sum + (isSales ? calculateRfqTotalSelling(r) : getRelevantCogs(r)),
    0,
  );
  const totalLossValue = lossRfqs.reduce(
    (sum, r) => sum + (isSales ? calculateRfqTotalSelling(r) : getRelevantCogs(r)),
    0,
  );

  // History Report filtered by Daily / Weekly / Monthly + Status
  const periodRfqs = useMemo(
    () => rfqs.filter((r) => isDateInPeriod(r.createdDate, period)),
    [rfqs, period],
  );

  const visiblePeriodRfqs = useMemo(
    () =>
      periodRfqs.filter((r) =>
        matchesUnifiedStatusFilter(r.status, historyStatusFilter, r.hasRevisionRequest),
      ),
    [periodRfqs, historyStatusFilter],
  );

  const statusBreakdown = useMemo(() => {
    const counts: Record<RfqStatus, number> = {
      Submitted: 0,
      Accepted: 0,
      'Partially Priced': 0,
      'Priced / On Process': 0,
      'Waiting Sales Admin': 0,
      'Quotation In Progress': 0,
      'Quotation Ready / On-Going Negotiation': 0,
      'On-Going Negotiation (Partial)': 0,
      'On-Going Negotiation': 0,
      'Re-Negotiation (Product Review)': 0,
      Win: 0,
      Loss: 0,
    };
    for (const r of periodRfqs) {
      counts[r.status] += 1;
    }
    return counts;
  }, [periodRfqs]);

  const periodDateRange = useMemo(() => {
    const today = getTodayIsoDate();
    if (period === 'Daily') return { dateFrom: today, dateTo: today };
    if (period === 'Weekly') return { dateFrom: getOffsetIsoDate(-6), dateTo: today };
    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const rolling30 = getOffsetIsoDate(-30);
    return { dateFrom: rolling30 < monthStart ? rolling30 : monthStart, dateTo: today };
  }, [period]);

  const roleServerScope = useMemo(() => {
    if (currentUser.role === 'SALES') return { salesId: currentUser.id };
    if (currentUser.role === 'SALES_MANAGER' || currentUser.role === 'VP_SALES') {
      return { salesSectors: currentUser.sectors ?? [] };
    }
    if (
      currentUser.role === 'PRODUCT_PIC' ||
      currentUser.role === 'PRODUCT_MANAGER' ||
      currentUser.role === 'VP_PRODUCT'
    ) {
      return { categories: assignedCategories };
    }
    return {};
  }, [currentUser, assignedCategories]);

  const winLossPagination = usePaginatedRfqs({
    clientRows: winLossRfqs,
    defaultPageSize: 20,
    resetDeps: [currentUser.id],
    enableServerPagination: true,
    serverFilters: {
      statusesIn: ['Win', 'Loss'],
      ...roleServerScope,
    },
    dataVersion,
  });

  const historyPagination = usePaginatedRfqs({
    clientRows: visiblePeriodRfqs,
    defaultPageSize: 20,
    resetDeps: [period, historyStatusFilter, currentUser.id],
    enableServerPagination: true,
    serverFilters: {
      statusFilter: historyStatusFilter,
      dateFrom: periodDateRange.dateFrom,
      dateTo: periodDateRange.dateTo,
      ...roleServerScope,
    },
    dataVersion,
  });

  return (
    <div className="space-y-6">
      {/* SLA Acceptance Counter & Team Response Time Widget */}
      {showSlaAnalytics && (
        <SlaAcceptanceWidget
          currentUser={currentUser}
          rfqs={allRfqs ?? rfqs}
          users={users}
          onSelectRfq={onSelectRfq}
        />
      )}

      {/* Section 1: Win vs Loss Visual Overview */}
      <section
        ref={winLossContainerRef}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              Win / Loss Performance Overview
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentUser.role === 'SALES'
                ? `Closed outcomes for RFQs created by ${currentUser.name}`
                : currentUser.role === 'SUPER_ADMIN' || currentUser.role === 'B2B_HEAD'
                ? 'Global closed outcomes across all Sales sectors and Product divisions'
                : isSales
                ? `Closed outcomes across ${currentUser.sectors?.join(' + ')} sector(s)`
                : `Closed outcomes across ${assignedCategories.join(', ')}`}
            </p>
          </div>
          <div className="flex items-center gap-4">
            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report</span>
              </button>
            )}
            <div className="text-right">
              <span className="text-xs text-slate-500 block">Win Rate</span>
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {winRate}%
              </span>
            </div>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 min-w-0">
            <div className="text-xs text-slate-500">Total Closed RFQs</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {totalClosed}
            </div>
          </div>
          <div className="border border-emerald-200 rounded-lg p-4 bg-emerald-50/50 min-w-0">
            <div className="text-xs text-emerald-700 font-medium">Win Count</div>
            <div className="text-2xl font-bold text-emerald-800 mt-1 tabular-nums">
              {winRfqs.length}
            </div>
            <div className="text-xs font-medium text-emerald-700 mt-1 tabular-nums">
              {formatIdr(totalWinValue)}
            </div>
          </div>
          <div className="border border-rose-200 rounded-lg p-4 bg-rose-50/50 min-w-0">
            <div className="text-xs text-rose-700 font-medium">Loss Count</div>
            <div className="text-2xl font-bold text-rose-800 mt-1 tabular-nums">
              {lossRfqs.length}
            </div>
            <div className="text-xs font-medium text-rose-700 mt-1 tabular-nums">
              {formatIdr(totalLossValue)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-4 bg-white flex flex-col justify-between min-w-0">
            <div className="text-xs text-slate-500">Win vs. Loss Ratio</div>
            <div className="mt-2">
              <div className="w-full h-3 rounded-md bg-slate-100 overflow-hidden flex">
                {totalClosed > 0 ? (
                  <>
                    <div
                      style={{ width: `${(winRfqs.length / totalClosed) * 100}%` }}
                      className="bg-emerald-600 h-full"
                    />
                    <div
                      style={{ width: `${(lossRfqs.length / totalClosed) * 100}%` }}
                      className="bg-rose-500 h-full"
                    />
                  </>
                ) : (
                  <div className="w-full bg-slate-200 h-full" />
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 mt-1.5 tabular-nums">
                <span>Win {winRate}%</span>
                <span>Loss {totalClosed > 0 ? 100 - winRate : 0}%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Win/Loss Table */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">{isSales ? 'RFQ Title' : 'Sales Name'}</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    {isSales ? 'Quoted Value (IDR)' : 'Total COGS (IDR)'}
                  </th>
                  <th className="py-2.5 px-4">Outcome Reason</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Final Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                {winLossPagination.paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No closed Win or Loss RFQs recorded yet.
                    </td>
                  </tr>
                ) : (
                  winLossPagination.paginatedRows.map((rfq) => (
                    <tr
                      key={rfq.id}
                      onClick={() => onSelectRfq(rfq)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                        {rfq.rfqNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {rfq.customerName}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {isSales ? rfq.title : rfq.salesName}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formatIdr(isSales ? calculateRfqTotalSelling(rfq) : getRelevantCogs(rfq))}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                        {rfq.winLossReason || '-'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusBadge status={rfq.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={winLossPagination.currentPage}
            pageSize={winLossPagination.pageSize}
            totalItems={winLossPagination.totalItems}
            onPageChange={winLossPagination.setCurrentPage}
            onPageSizeChange={winLossPagination.setPageSize}
            itemLabel="RFQs"
            scrollTargetRef={winLossContainerRef}
            isLoading={winLossPagination.isLoading}
          />
        </div>
      </section>

      {/* Section 2: Daily / Weekly / Monthly History Report */}
      <section
        ref={historyContainerRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              RFQ History Report ({period})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Status breakdown and transaction log filtered by {period.toLowerCase()} timeframe.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="reports-status-filter"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Status:
              </label>
              <select
                id="reports-status-filter"
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value as UnifiedStatusFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {UNIFIED_STATUS_SELECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    period === p
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Status Breakdown Strip */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {ALL_STATUSES.map((st) => (
            <div key={st} className="flex items-center justify-between gap-2 text-xs min-w-0">
              <span className="text-slate-600 truncate">{st}</span>
              <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                {statusBreakdown[st]}
              </span>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                <th className="py-2.5 px-4">Title</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">{isSales ? 'Assigned PIC(s)' : 'Sales Creator'}</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Total COGS (IDR)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
              {historyPagination.paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No RFQs recorded for the selected {period.toLowerCase()} timeframe and status.
                  </td>
                </tr>
              ) : (
                historyPagination.paginatedRows.map((rfq) => {
                  const pics = Array.from(new Set(rfq.items.map((i) => i.assignedPicName))).join(
                    ', ',
                  );
                  return (
                    <tr
                      key={rfq.id}
                      onClick={() => onSelectRfq(rfq)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                        {rfq.rfqNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatDisplayDate(rfq.createdDate)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{rfq.title}</td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {rfq.customerName}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {isSales ? pics : rfq.salesName}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-900 whitespace-nowrap tabular-nums">
                        {formatIdr(getRelevantCogs(rfq))}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusBadge
                          status={rfq.status}
                          hasRevisionRequest={rfq.hasRevisionRequest}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={historyPagination.currentPage}
          pageSize={historyPagination.pageSize}
          totalItems={historyPagination.totalItems}
          onPageChange={historyPagination.setCurrentPage}
          onPageSizeChange={historyPagination.setPageSize}
          itemLabel="RFQs"
          scrollTargetRef={historyContainerRef}
          isLoading={historyPagination.isLoading}
        />
      </section>
    </div>
  );
}
