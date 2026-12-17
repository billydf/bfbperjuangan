import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, Eye, Search } from 'lucide-react';
import {
  getCategoriesForUser,
  getProductGroupForCategory,
} from '../data/seedData';
import { useClientPagination, usePaginatedRfqs } from '../hooks/usePaginatedRfqs';
import {
  AppUser,
  ProductCategoryConfig,
  ProductGroup,
  RFQ,
  SalesSector,
} from '../types/rfq';
import {
  calculateRfqProjectValue,
  formatDisplayDate,
  formatIdr,
  formatNameWithInactive,
  isUserActive,
  matchesUnifiedStatusFilter,
  ONGOING_RFQ_STATUSES,
  rfqNeedsReassignment,
  UNIFIED_STATUS_SELECT_OPTIONS,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { SlaAcceptanceWidget } from './SlaAcceptanceWidget';
import { StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

interface ExecutiveDashboardProps {
  currentUser: AppUser;
  allRfqs: RFQ[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  dataVersion?: number;
  onSelectRfq: (rfq: RFQ) => void;
  onOpenExport?: () => void;
}

const QUICK_STATUS_BUTTONS: Array<{ value: UnifiedStatusFilter; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'On-Going Negotiation', label: 'On-Going Negotiation' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

export function ExecutiveDashboard({
  currentUser,
  allRfqs,
  users,
  categoryConfigs,
  dataVersion = 0,
  onSelectRfq,
  onOpenExport,
}: ExecutiveDashboardProps) {
  const isSalesSide =
    currentUser.role === 'SALES_MANAGER' || currentUser.role === 'VP_SALES';
  const isVpSales = currentUser.role === 'VP_SALES';
  const isVpProduct = currentUser.role === 'VP_PRODUCT';

  const [divisionFilter, setDivisionFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [memberFilter, setMemberFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const teamTableContainerRef = useRef<HTMLElement>(null);
  const rfqsTableContainerRef = useRef<HTMLElement>(null);

  const allowedProductCategories = useMemo(
    () => getCategoriesForUser(currentUser, categoryConfigs),
    [currentUser, categoryConfigs],
  );

  const availableCategoryOptions = useMemo(() => {
    if (isSalesSide) return [];
    return categoryConfigs.filter((c) => {
      if (!allowedProductCategories.includes(c.name)) return false;
      if (divisionFilter !== 'All' && c.productGroup !== divisionFilter) return false;
      return true;
    });
  }, [isSalesSide, categoryConfigs, allowedProductCategories, divisionFilter]);

  // Determine subordinates in this executive's hierarchy
  const hierarchyMembers = useMemo(() => {
    if (isSalesSide) {
      const allowedSectors = currentUser.sectors ?? [];
      return users.filter(
        (u) =>
          u.role === 'SALES' &&
          u.sector &&
          allowedSectors.includes(u.sector) &&
          (divisionFilter === 'All' || u.sector === divisionFilter),
      );
    }

    const allowedGroups = currentUser.productGroups ?? [];
    return users.filter((u) => {
      if (u.role !== 'PRODUCT_PIC') return false;
      const picCats = u.assignedCategories ?? [];
      const matchesAllowedGroup =
        (u.productGroup && allowedGroups.includes(u.productGroup)) ||
        picCats.some((cat) =>
          allowedGroups.includes(getProductGroupForCategory(cat, categoryConfigs)),
        );
      if (!matchesAllowedGroup) return false;

      if (divisionFilter !== 'All') {
        const matchesDivision =
          u.productGroup === divisionFilter ||
          picCats.some(
            (cat) => getProductGroupForCategory(cat, categoryConfigs) === divisionFilter,
          );
        if (!matchesDivision) return false;
      }

      if (categoryFilter !== 'All' && !picCats.includes(categoryFilter)) {
        return false;
      }

      return true;
    });
  }, [isSalesSide, currentUser, users, divisionFilter, categoryFilter, categoryConfigs]);

  // Base RFQs in executive's hierarchy (filtered by division/category/member)
  const scopedRfqs = useMemo(() => {
    if (isSalesSide) {
      const allowedSectors = currentUser.sectors ?? [];
      return allRfqs
        .filter((rfq) => {
          if (!allowedSectors.includes(rfq.salesSector)) return false;
          if (divisionFilter !== 'All' && rfq.salesSector !== divisionFilter) return false;
          if (memberFilter !== 'All' && rfq.salesId !== memberFilter) return false;
          return true;
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }

    const selectedPic =
      memberFilter !== 'All' ? users.find((u) => u.id === memberFilter) : undefined;
    const selectedPicCats = selectedPic?.assignedCategories ?? [];

    return allRfqs
      .filter((rfq) => {
        const matchingItems = rfq.items.filter((item) => {
          if (!allowedProductCategories.includes(item.category)) return false;
          if (
            divisionFilter !== 'All' &&
            getProductGroupForCategory(item.category, categoryConfigs) !== divisionFilter
          ) {
            return false;
          }
          if (categoryFilter !== 'All' && item.category !== categoryFilter) {
            return false;
          }
          if (memberFilter !== 'All') {
            return (
              item.assignedPicId === memberFilter ||
              (item.assignedPicIds?.includes(memberFilter) ?? false) ||
              selectedPicCats.includes(item.category)
            );
          }
          return true;
        });
        return matchingItems.length > 0;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [
    allRfqs,
    isSalesSide,
    currentUser,
    divisionFilter,
    categoryFilter,
    memberFilter,
    allowedProductCategories,
    categoryConfigs,
    users,
  ]);

  // Compute scoped value for a single RFQ
  const getScopedValueForRfq = (rfq: RFQ, specificMember?: AppUser): number => {
    if (isSalesSide) {
      return calculateRfqProjectValue(rfq);
    }
    const targetMember =
      specificMember ?? (memberFilter !== 'All' ? users.find((u) => u.id === memberFilter) : undefined);
    const targetPicCats = targetMember?.assignedCategories ?? [];

    const relevantItems = rfq.items.filter((item) => {
      if (!allowedProductCategories.includes(item.category)) return false;
      if (
        divisionFilter !== 'All' &&
        getProductGroupForCategory(item.category, categoryConfigs) !== divisionFilter
      ) {
        return false;
      }
      if (categoryFilter !== 'All' && item.category !== categoryFilter) {
        return false;
      }
      if (targetMember) {
        return (
          item.assignedPicId === targetMember.id ||
          (item.assignedPicIds?.includes(targetMember.id) ?? false) ||
          targetPicCats.includes(item.category)
        );
      }
      return true;
    });

    return relevantItems.reduce((sum, item) => {
      const unitVal =
        item.sellingPriceIdr && item.sellingPriceIdr > 0
          ? item.sellingPriceIdr
          : item.cogsIdr || 0;
      return sum + unitVal * (item.quantity || 0);
    }, 0);
  };

  // Top KPI computations
  const totalCount = scopedRfqs.length;
  const ongoingCount = scopedRfqs.filter((r) => ONGOING_RFQ_STATUSES.includes(r.status)).length;
  const winRfqs = scopedRfqs.filter((r) => r.status === 'Win');
  const lossCount = scopedRfqs.filter((r) => r.status === 'Loss').length;
  const closedCount = winRfqs.length + lossCount;
  const winRate = closedCount > 0 ? Math.round((winRfqs.length / closedCount) * 100) : 0;

  const totalProjectValueIdr = scopedRfqs.reduce(
    (sum, rfq) => sum + getScopedValueForRfq(rfq),
    0,
  );
  const totalWinValueIdr = winRfqs.reduce((sum, rfq) => sum + getScopedValueForRfq(rfq), 0);

  // Team Performance Breakdown Table
  const teamStats = useMemo(() => {
    return hierarchyMembers.map((member) => {
      const memberCats = member.assignedCategories ?? [];
      const memberRfqs = isSalesSide
        ? allRfqs.filter((r) => r.salesId === member.id)
        : allRfqs.filter((r) =>
            r.items.some(
              (i) =>
                allowedProductCategories.includes(i.category) &&
                (i.assignedPicId === member.id ||
                  (i.assignedPicIds?.includes(member.id) ?? false) ||
                  memberCats.includes(i.category)),
            ),
          );

      const total = memberRfqs.length;
      const ongoing = memberRfqs.filter((r) => ONGOING_RFQ_STATUSES.includes(r.status)).length;
      const wins = memberRfqs.filter((r) => r.status === 'Win');
      const losses = memberRfqs.filter((r) => r.status === 'Loss').length;
      const closed = wins.length + losses;
      const memberWinRate = closed > 0 ? Math.round((wins.length / closed) * 100) : 0;

      const projectValue = memberRfqs.reduce(
        (sum, r) => sum + getScopedValueForRfq(r, member),
        0,
      );
      const winValue = wins.reduce((sum, r) => sum + getScopedValueForRfq(r, member), 0);

      return {
        member,
        total,
        ongoing,
        winCount: wins.length,
        lossCount: losses,
        winRate: memberWinRate,
        projectValue,
        winValue,
      };
    });
  }, [hierarchyMembers, allRfqs, isSalesSide, allowedProductCategories, divisionFilter, categoryFilter]);

  // Underlying RFQ table search + unified status filter
  const visibleRfqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRfqs.filter((rfq) => {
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
  }, [scopedRfqs, statusFilter, searchQuery]);

  const divisionOptions: Array<SalesSector | ProductGroup> = isVpSales
    ? currentUser.sectors ?? []
    : isVpProduct
    ? currentUser.productGroups ?? []
    : [];

  const effectiveServerCategories = useMemo(() => {
    if (isSalesSide) return undefined;
    if (categoryFilter !== 'All') return [categoryFilter];
    return availableCategoryOptions.map((c) => c.name);
  }, [isSalesSide, categoryFilter, availableCategoryOptions]);

  const teamPagination = useClientPagination(
    teamStats,
    [divisionFilter, categoryFilter, currentUser.id],
    20,
  );

  const rfqPagination = usePaginatedRfqs({
    clientRows: visibleRfqs,
    defaultPageSize: 20,
    resetDeps: [divisionFilter, categoryFilter, memberFilter, statusFilter, searchQuery, currentUser.id],
    enableServerPagination: isSalesSide || memberFilter === 'All',
    serverFilters: {
      searchQuery,
      statusFilter,
      salesId: isSalesSide && memberFilter !== 'All' ? memberFilter : undefined,
      salesSectors: isSalesSide
        ? divisionFilter !== 'All'
          ? [divisionFilter]
          : currentUser.sectors ?? []
        : undefined,
      categories: effectiveServerCategories,
    },
    dataVersion,
  });

  return (
    <div className="space-y-6">
      {/* Drill-down Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          {(isVpSales || isVpProduct) && (
            <div>
              <label
                htmlFor="exec-division-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                {isVpSales ? 'Filter by Sales Sector' : 'Filter by Product Division'}
              </label>
              <select
                id="exec-division-filter"
                value={divisionFilter}
                onChange={(e) => {
                  setDivisionFilter(e.target.value);
                  setCategoryFilter('All');
                  setMemberFilter('All');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">
                  {isVpSales
                    ? `All Sectors (${divisionOptions.join(' + ')})`
                    : `All Divisions (${divisionOptions.join(' + ')})`}
                </option>
                {divisionOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isSalesSide && (
            <div>
              <label
                htmlFor="exec-category-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Filter by Product Category
              </label>
              <select
                id="exec-category-filter"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setMemberFilter('All');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">
                  All Categories ({availableCategoryOptions.length})
                </option>
                {availableCategoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="exec-member-filter"
              className="block text-[11px] font-medium text-slate-500 mb-1"
            >
              {isSalesSide ? 'Drill-Down by Sales Rep' : 'Drill-Down by Product PIC'}
            </label>
            <select
              id="exec-member-filter"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="All">
                All Team Members ({hierarchyMembers.length})
              </option>
              {hierarchyMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({isSalesSide ? m.sector : (m.assignedCategories ?? []).join(', ')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="exec-status-filter"
              className="block text-[11px] font-medium text-slate-500 mb-1"
            >
              Filter by RFQ Status
            </label>
            <select
              id="exec-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as UnifiedStatusFilter)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {UNIFIED_STATUS_SELECT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              <option value="ONGOING_ALL">All Active / On-Going</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700">
            <Eye className="w-3.5 h-3.5 text-slate-500" />
            <span>Read-Only Monitoring Mode</span>
          </div>

          {onOpenExport && (
            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Report</span>
            </button>
          )}
        </div>
      </section>

      {/* Top Clickable Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('All')}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
            statusFilter === 'All'
              ? 'border-blue-500 ring-2 ring-blue-100'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Total RFQs Created</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {totalCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('ONGOING_ALL')}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
            statusFilter === 'ONGOING_ALL'
              ? 'border-blue-500 ring-2 ring-blue-100'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">On-Going RFQs</div>
          <div className="text-2xl font-bold text-blue-700 mt-1.5 tabular-nums">
            {ongoingCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Win')}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
            statusFilter === 'Win'
              ? 'border-emerald-500 ring-2 ring-emerald-100'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Win Count &amp; Rate</div>
          <div className="mt-1.5 flex items-baseline gap-2 min-w-0">
            <span className="text-2xl font-bold text-emerald-700 tabular-nums">
              {winRfqs.length}
            </span>
            <span className="text-xs font-medium text-emerald-700 tabular-nums">
              ({winRate}%)
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Loss')}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
            statusFilter === 'Loss'
              ? 'border-rose-500 ring-2 ring-rose-100'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Loss Count</div>
          <div className="text-2xl font-bold text-rose-700 mt-1.5 tabular-nums">
            {lossCount}
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 min-w-0">
          <div className="text-xs font-medium text-slate-500">Total Project Value</div>
          <div className="text-base font-bold text-slate-900 mt-2 tabular-nums truncate">
            {formatIdr(totalProjectValueIdr)}
          </div>
        </div>

        <div className="bg-emerald-50/30 border border-emerald-200 rounded-xl px-4 py-3.5 min-w-0">
          <div className="text-xs font-medium text-emerald-800">Total Win Value</div>
          <div className="text-base font-bold text-emerald-800 mt-2 tabular-nums truncate">
            {formatIdr(totalWinValueIdr)}
          </div>
        </div>
      </section>

      {/* Product Team SLA Leaderboard & Subordinates Overview */}
      {!isSalesSide && (
        <SlaAcceptanceWidget
          currentUser={currentUser}
          rfqs={allRfqs}
          users={users}
          onSelectRfq={onSelectRfq}
        />
      )}

      {/* Team Performance Breakdown Table */}
      <section
        ref={teamTableContainerRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              {isSalesSide ? 'Sales Team Performance Breakdown' : 'Product PIC Performance Breakdown'} ({teamPagination.totalItems})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any team member row to filter the RFQ table below.
            </p>
          </div>
          {memberFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setMemberFilter('All')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Clear member filter
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">{isSalesSide ? 'Sales Rep' : 'Product PIC'}</th>
                <th className="py-2.5 px-4">{isSalesSide ? 'Sector' : 'Assigned Categories'}</th>
                <th className="py-2.5 px-4 text-right">Total RFQs</th>
                <th className="py-2.5 px-4 text-right">On-Going</th>
                <th className="py-2.5 px-4 text-right">Win</th>
                <th className="py-2.5 px-4 text-right">Loss</th>
                <th className="py-2.5 px-4 text-right">Win Rate</th>
                <th className="py-2.5 px-4 text-right">Total Project Value</th>
                <th className="py-2.5 px-4 text-right">Total Win Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
              {teamPagination.paginatedItems.map((row) => {
                const isSelected = memberFilter === row.member.id;
                return (
                  <tr
                    key={row.member.id}
                    onClick={() =>
                      setMemberFilter((prev) => (prev === row.member.id ? 'All' : row.member.id))
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 max-w-[240px]">
                      <div className="font-semibold text-slate-900">
                        {row.member.name}
                        {!isUserActive(row.member) && (
                          <span className="ml-1.5 text-xs font-normal text-rose-600">(Inactive)</span>
                        )}
                      </div>
                      <div
                        className="text-xs text-slate-500 truncate"
                        title={row.member.email}
                      >
                        {row.member.email}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {isSalesSide
                        ? row.member.sector
                        : `${(row.member.assignedCategories ?? []).join(', ')} (${row.member.productGroup})`}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                      {row.total}
                    </td>
                    <td className="py-3 px-4 text-right text-blue-700 tabular-nums">
                      {row.ongoing}
                    </td>
                    <td className="py-3 px-4 text-right font-medium text-emerald-700 tabular-nums">
                      {row.winCount}
                    </td>
                    <td className="py-3 px-4 text-right font-medium text-rose-700 tabular-nums">
                      {row.lossCount}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700 tabular-nums">
                      {row.winRate}%
                    </td>
                    <td className="py-3 px-4 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIdr(row.projectValue)}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatIdr(row.winValue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={teamPagination.currentPage}
          pageSize={teamPagination.pageSize}
          totalItems={teamPagination.totalItems}
          onPageChange={teamPagination.setCurrentPage}
          onPageSizeChange={teamPagination.setPageSize}
          itemLabel="members"
          scrollTargetRef={teamTableContainerRef}
        />
      </section>

      {/* Underlying Scoped RFQs Table */}
      <section
        ref={rfqsTableContainerRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                Scoped RFQs ({rfqPagination.totalItems})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any RFQ row to inspect line items, COGS, selling prices, and quotation batches (Read-Only).
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search RFQ #, title, customer, rep..."
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {QUICK_STATUS_BUTTONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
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

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                <th className="py-2.5 px-4">Title</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Sales Rep / Sector</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Created Date</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Scoped Value (IDR)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">View</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
              {rfqPagination.paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No RFQs match the selected hierarchy filters.
                  </td>
                </tr>
              ) : (
                rfqPagination.paginatedRows.map((rfq) => (
                  <tr
                    key={rfq.id}
                    onClick={() => onSelectRfq(rfq)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                      {rfq.rfqNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 line-clamp-1">{rfq.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {rfq.items.map((i) => i.category).join(' · ')}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {rfq.customerName}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {formatNameWithInactive(rfq.salesName, users, {
                        id: rfq.salesId,
                        email: rfq.salesEmail,
                      })}{' '}
                      ({rfq.salesSector})
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatDisplayDate(rfq.createdDate)}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {formatIdr(getScopedValueForRfq(rfq))}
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
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectRfq(rfq);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={rfqPagination.currentPage}
          pageSize={rfqPagination.pageSize}
          totalItems={rfqPagination.totalItems}
          onPageChange={rfqPagination.setCurrentPage}
          onPageSizeChange={rfqPagination.setPageSize}
          itemLabel="RFQs"
          scrollTargetRef={rfqsTableContainerRef}
          isLoading={rfqPagination.isLoading}
        />
      </section>
    </div>
  );
}
