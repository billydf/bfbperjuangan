import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  Inbox,
  Package,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import { useClientPagination } from '../hooks/usePaginatedRfqs';
import { AppUser, Customer, QuotationBatch, QuotationRequest, RFQ, RfqItem } from '../types/rfq';
import {
  calculateChargeableWeightKg,
  calculateCofPercent,
  calculateVolumetricWeightKg,
  computeLinePricing,
  formatCompactTimestamp,
  formatDisplayDate,
  formatIdr,
  formatNameWithInactive,
  getMinMarginPercent,
  isItemDropshipOrNonPhysical,
  rfqNeedsReassignment,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { MultiLocationRfqWorkspace } from './MultiLocationRfqWorkspace';
import { QuotationBatchExtraMeta, QuotationPreviewModal } from './QuotationPreviewModal';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ShipmentCalculatorView } from './ShipmentCalculatorView';
import { ShippingTypeBadge, StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

export type SalesAdminTab = 'incoming' | 'builder' | 'multiloc' | 'calculator';

interface SalesAdminPortalProps {
  currentUser: AppUser;
  allRfqs: RFQ[];
  users: AppUser[];
  customers?: Customer[];
  activeTab: SalesAdminTab;
  selectedRequestId: string | null;
  onSelectRequestId: (reqId: string | null) => void;
  onChangeTab: (tab: SalesAdminTab) => void;
  onAcceptRequest: (rfqId: string, requestId: string) => void;
  onPublishQuotation: (payload: {
    rfqId: string;
    requestId: string;
    updatedItems: RfqItem[];
    includeTaxPpn: boolean;
    ppnRate: number;
    subtotalIdr: number;
    shippingTotalIdr: number;
    otherCostIdr: number;
    otherCostDescription: string;
    cofTotalIdr: number;
    marginTotalIdr: number;
    ppnIdr: number;
    totalIdr: number;
  }) => { rfq: RFQ; batch: QuotationBatch } | null;
  onOpenExport?: () => void;
}

interface RequestWithRfq {
  rfq: RFQ;
  request: QuotationRequest;
}

interface BuilderItemDraft {
  marginPercent: number;
  unitMarginIdr: number;
  unitSellingPriceIdr: number;
  shippingRatePerKgIdr: number;
  useManualShippingOverride: boolean;
  manualShippingCostIdr: number;
}

export function SalesAdminPortal({
  currentUser,
  allRfqs,
  users,
  customers = INITIAL_CUSTOMERS,
  activeTab,
  selectedRequestId,
  onSelectRequestId,
  onChangeTab,
  onAcceptRequest,
  onPublishQuotation,
  onOpenExport,
}: SalesAdminPortalProps) {
  const resolveEffectiveTopDays = (rfq: Pick<RFQ, 'topDays' | 'customerId' | 'customerName'>) => {
    if (rfq.topDays !== null && rfq.topDays !== undefined) {
      return Number(rfq.topDays);
    }
    const matched = customers.find(
      (c) =>
        c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
        c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
    );
    if (matched && matched.topDays !== null && matched.topDays !== undefined) {
      return Number(matched.topDays);
    }
    return 0;
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [queueFilter, setQueueFilter] = useState<'all' | 'broadcast' | 'direct' | 'in_progress'>(
    'all',
  );
  const incomingContainerRef = useRef<HTMLElement>(null);
  const completedIncomingRef = useRef<HTMLElement>(null);
  const completedBuilderRef = useRef<HTMLElement>(null);

  // Extract incoming / active / completed requests visible to this Sales Admin
  const { incomingRows, myInProgressRows, completedBatches } = useMemo(() => {
    const incoming: RequestWithRfq[] = [];
    const inProgress: RequestWithRfq[] = [];
    const completed: Array<{ rfq: RFQ; batch: QuotationBatch }> = [];

    for (const rfq of allRfqs) {
      for (const req of rfq.quotationRequests ?? []) {
        const isBroadcastWaiting =
          req.assignmentMode === 'BROADCAST' && req.status === 'Waiting Sales Admin';
        const isDirectToMeWaiting =
          req.assignmentMode === 'DIRECT' &&
          req.assignedSalesAdminId === currentUser.id &&
          req.status === 'Waiting Sales Admin';
        const isClaimedByMeInProgress =
          req.status === 'Quotation In Progress' &&
          (req.claimedBySalesAdminId === currentUser.id ||
            (req.assignmentMode === 'DIRECT' && req.assignedSalesAdminId === currentUser.id));

        if (isBroadcastWaiting || isDirectToMeWaiting || isClaimedByMeInProgress) {
          incoming.push({ rfq, request: req });
        }
        if (isClaimedByMeInProgress) {
          inProgress.push({ rfq, request: req });
        }
      }

      for (const batch of rfq.quotations) {
        if (batch.salesAdminId === currentUser.id) {
          completed.push({ rfq, batch });
        }
      }
    }

    incoming.sort((a, b) => b.request.createdAt.localeCompare(a.request.createdAt));
    inProgress.sort((a, b) =>
      (b.request.acceptedAt || b.request.createdAt).localeCompare(
        a.request.acceptedAt || a.request.createdAt,
      ),
    );
    completed.sort((a, b) => b.batch.createdAt.localeCompare(a.batch.createdAt));

    return {
      incomingRows: incoming,
      myInProgressRows: inProgress,
      completedBatches: completed,
    };
  }, [allRfqs, currentUser.id]);

  // Filtered Incoming Rows
  const filteredIncoming = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incomingRows.filter(({ rfq, request }) => {
      if (queueFilter === 'broadcast') {
        if (!(request.assignmentMode === 'BROADCAST' && request.status === 'Waiting Sales Admin')) {
          return false;
        }
      } else if (queueFilter === 'direct') {
        if (!(request.assignmentMode === 'DIRECT' && request.status === 'Waiting Sales Admin')) {
          return false;
        }
      } else if (queueFilter === 'in_progress') {
        if (request.status !== 'Quotation In Progress') return false;
      }

      if (!q) return true;
      return (
        rfq.rfqNumber.toLowerCase().includes(q) ||
        request.quotationNumber.toLowerCase().includes(q) ||
        rfq.title.toLowerCase().includes(q) ||
        rfq.customerName.toLowerCase().includes(q) ||
        rfq.salesName.toLowerCase().includes(q)
      );
    });
  }, [incomingRows, queueFilter, searchQuery]);

  const incomingPagination = useClientPagination(
    filteredIncoming,
    [queueFilter, searchQuery, activeTab],
    20,
  );

  const completedPagination = useClientPagination(completedBatches, [activeTab], 20);

  // Active Request for Builder Tab
  const activeBuilderTarget: RequestWithRfq | null = useMemo(() => {
    if (myInProgressRows.length === 0) return null;
    if (selectedRequestId) {
      const found = myInProgressRows.find((r) => r.request.id === selectedRequestId);
      if (found) return found;
    }
    return myInProgressRows[0];
  }, [myInProgressRows, selectedRequestId]);

  const [itemDrafts, setItemDrafts] = useState<Record<string, BuilderItemDraft>>({});
  const [ppnRate, setPpnRate] = useState<number>(11);
  const [otherCostIdr, setOtherCostIdr] = useState<number>(0);
  const [otherCostDescription, setOtherCostDescription] = useState<string>('');
  const [otherCostError, setOtherCostError] = useState<string>('');
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [publishNotice, setPublishNotice] = useState<string>('');
  const [calculatorTargetItem, setCalculatorTargetItem] = useState<RfqItem | null>(null);

  // Initialize drafts whenever activeBuilderTarget changes
  useEffect(() => {
    if (!activeBuilderTarget) return;
    const { rfq, request } = activeBuilderTarget;
    const nextDrafts: Record<string, BuilderItemDraft> = {};

    for (const item of rfq.items) {
      if (!request.itemIds.includes(item.id)) continue;
      const cfg = request.itemConfigs.find((c) => c.itemId === item.id);
      const cogs = item.cogsIdr || 0;
      const marginPct =
        cfg?.requestedMarginPercent ??
        item.requestedMarginPercent ??
        item.markupPercent ??
        getMinMarginPercent(item.category);
      const rfqTopDays = resolveEffectiveTopDays(rfq);
      const cofPct = calculateCofPercent(rfqTopDays, item.category);
      const breakdown = computeLinePricing({
        cogsIdr: cogs,
        quantity: item.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
      });
      const unitMargin = Math.round(cogs * (marginPct / 100));
      const needsShipping =
        !isItemDropshipOrNonPhysical(item) && item.shippingType === 'VIA_WAREHOUSE';

      nextDrafts[item.id] = {
        marginPercent: marginPct,
        unitMarginIdr: unitMargin,
        unitSellingPriceIdr: breakdown.unitSellingPrice,
        shippingRatePerKgIdr: needsShipping ? item.shippingRatePerKgIdr ?? 15000 : 0,
        useManualShippingOverride: Boolean(item.shippingManualOverride),
        manualShippingCostIdr: needsShipping ? item.shippingCostTotalIdr ?? 0 : 0,
      };
    }

    setItemDrafts(nextDrafts);
    setPpnRate(request.includeTaxPpn ? 11 : 0);
    setOtherCostIdr(request.otherCostIdr ?? rfq.otherCostIdr ?? 0);
    setOtherCostDescription(request.otherCostDescription ?? rfq.otherCostDescription ?? '');
    setOtherCostError('');
    setShowPreviewModal(false);
    setPublishNotice('');
    setCalculatorTargetItem(null);
  }, [activeBuilderTarget?.request.id]);

  const handleAcceptAndOpen = (rfqId: string, requestId: string) => {
    onAcceptRequest(rfqId, requestId);
    onSelectRequestId(requestId);
    onChangeTab('builder');
  };

  const handleOpenInBuilder = (requestId: string) => {
    onSelectRequestId(requestId);
    onChangeTab('builder');
  };

  const handleDraftMarginPctChange = (item: RfqItem, pct: number) => {
    const safePct = Number.isFinite(pct) ? roundMarginPercent(pct) : 0;
    const cogs = item.cogsIdr || 0;
    const topDays = activeBuilderTarget ? resolveEffectiveTopDays(activeBuilderTarget.rfq) : 0;
    const cofPct = calculateCofPercent(topDays, item.category);
    const breakdown = computeLinePricing({
      cogsIdr: cogs,
      quantity: item.quantity || 1,
      marginPercent: safePct,
      cofPercent: cofPct,
    });
    const unitMargin = Math.round(cogs * (safePct / 100));
    setItemDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...prev[item.id],
        marginPercent: safePct,
        unitMarginIdr: unitMargin,
        unitSellingPriceIdr: breakdown.unitSellingPrice,
      },
    }));
  };

  const handleDraftUnitMarginChange = (item: RfqItem, marginIdr: number) => {
    const safeMargin = Math.max(0, Math.round(marginIdr) || 0);
    const cogs = item.cogsIdr || 0;
    const computedPct =
      cogs > 0 ? Number(((safeMargin / cogs) * 100).toFixed(2)) : 0;
    const topDays = activeBuilderTarget ? resolveEffectiveTopDays(activeBuilderTarget.rfq) : 0;
    const cofPct = calculateCofPercent(topDays, item.category);
    const breakdown = computeLinePricing({
      cogsIdr: cogs,
      quantity: item.quantity || 1,
      marginPercent: computedPct,
      cofPercent: cofPct,
    });
    setItemDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...prev[item.id],
        unitMarginIdr: safeMargin,
        unitSellingPriceIdr: breakdown.unitSellingPrice,
        marginPercent: computedPct,
      },
    }));
  };

  const handleDraftShippingRateChange = (itemId: string, ratePerKg: number) => {
    const safeRate = Math.max(0, Math.round(ratePerKg) || 0);
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        shippingRatePerKgIdr: safeRate,
      },
    }));
  };

  const handleToggleManualShippingOverride = (
    itemId: string,
    checked: boolean,
    computedRateCost: number,
  ) => {
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        useManualShippingOverride: checked,
        manualShippingCostIdr: checked
          ? prev[itemId]?.manualShippingCostIdr > 0
            ? prev[itemId].manualShippingCostIdr
            : computedRateCost
          : prev[itemId]?.manualShippingCostIdr ?? 0,
      },
    }));
  };

  const handleManualShippingCostChange = (itemId: string, costIdr: number) => {
    const safeCost = Math.max(0, Math.round(costIdr) || 0);
    setItemDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        manualShippingCostIdr: safeCost,
      },
    }));
  };

  // ================= TAB 0: MULTI-LOCATION SHARED-POOL & LOGISTICS =================
  if (activeTab === 'multiloc') {
    return (
      <MultiLocationRfqWorkspace
        currentUser={currentUser}
        users={users}
        seedRfqs={allRfqs}
        customers={customers}
      />
    );
  }

  // ================= TAB 0B: STANDALONE LOGISTICS CALCULATOR =================
  if (activeTab === 'calculator') {
    return <ShipmentCalculatorView rfqs={allRfqs} userRole={currentUser.role} />;
  }

  // ================= TAB 1: INCOMING QUOTATION REQUESTS =================
  if (activeTab === 'incoming') {
    return (
      <div className="space-y-6">
        <section
          ref={incomingContainerRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-800">
                  Incoming Quotation Requests — Pool &amp; Direct ({filteredIncoming.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Accept broadcast requests first to claim ownership, or open directly assigned requests in the Quotation Builder.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search QUO #, RFQ #, customer..."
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

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: `All Queue (${incomingRows.length})` },
                  {
                    id: 'broadcast',
                    label: `Unclaimed Broadcast Pool (${
                      incomingRows.filter(
                        (r) =>
                          r.request.assignmentMode === 'BROADCAST' &&
                          r.request.status === 'Waiting Sales Admin',
                      ).length
                    })`,
                  },
                  {
                    id: 'direct',
                    label: `Direct to Me (${
                      incomingRows.filter(
                        (r) =>
                          r.request.assignmentMode === 'DIRECT' &&
                          r.request.status === 'Waiting Sales Admin',
                      ).length
                    })`,
                  },
                  {
                    id: 'in_progress',
                    label: `My In-Progress (${myInProgressRows.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    queueFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredIncoming.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                No incoming or active quotation requests in this view.
              </p>
              <p className="text-xs text-slate-500">
                When Sales submits a quotation request directly to you or broadcasts to all Sales Admins, it will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Quotation / RFQ</th>
                    <th className="py-2.5 px-4">Project &amp; Items</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Sales Requester</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Assignment</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {incomingPagination.paginatedItems.map(({ rfq, request }) => {
                    const reqItems = rfq.items.filter((i) => request.itemIds.includes(i.id));
                    const warehouseCount = reqItems.filter(
                      (i) => !isItemDropshipOrNonPhysical(i) && i.shippingType === 'VIA_WAREHOUSE',
                    ).length;
                    const needsCalcBadge =
                      warehouseCount > 0 ||
                      Boolean(request.needsShippingCalc) ||
                      Boolean(rfq.needsShippingCalc);
                    const isWaiting = request.status === 'Waiting Sales Admin';

                    return (
                      <tr key={request.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-semibold text-blue-700 tabular-nums">
                            {request.quotationNumber}
                          </div>
                          <div className="font-mono text-xs text-slate-500 mt-0.5 tabular-nums">
                            {rfq.rfqNumber}
                          </div>
                        </td>
                        <td className="py-3 px-4 min-w-0">
                          <div className="font-medium text-sm text-slate-900 line-clamp-1">{rfq.title}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {needsCalcBadge ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium rounded-full border bg-amber-50 text-amber-900 border-amber-300">
                                <Truck className="w-3 h-3" />
                                <span>Needs Shipping &amp; Other Cost Calculation</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-emerald-50 text-emerald-800 border-emerald-200">
                                Dropship / Non-Physical only
                              </span>
                            )}
                            <span className="text-xs text-slate-500 tabular-nums">
                              {reqItems.length} item{reqItems.length === 1 ? '' : 's'}
                            </span>
                          </div>
                          {rfq.referenceImageName && rfq.referenceImageUrl && (
                            <div className="mt-1">
                              <ReferenceImageLink
                                imageName={rfq.referenceImageName}
                                imageUrl={rfq.referenceImageUrl}
                                contextLabel={`${rfq.rfqNumber} · ${rfq.title}`}
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap min-w-0">
                          <div className="text-sm font-medium text-slate-800">{rfq.customerName}</div>
                          <div className="text-xs font-sans text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="font-mono tabular-nums">{rfq.customerId}</span>
                            <span aria-hidden="true">·</span>
                            <span>TOP {resolveEffectiveTopDays(rfq)} Days</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-slate-900 font-medium text-sm">
                            {formatNameWithInactive(rfq.salesName, users, {
                              id: rfq.salesId,
                              email: rfq.salesEmail,
                            })}
                          </div>
                          <div className="text-xs text-slate-500">{rfq.salesSector}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {request.assignmentMode === 'BROADCAST' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-violet-50 text-violet-800 border-violet-200">
                              Broadcast Pool
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-blue-50 text-blue-800 border-blue-200">
                              Direct to Me
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={request.status} />
                            {rfqNeedsReassignment(rfq, users) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-amber-50 text-amber-800 border-amber-300">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Needs Reassignment</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isWaiting ? (
                            <button
                              type="button"
                              onClick={() => handleAcceptAndOpen(rfq.id, request.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Accept Quotation Request</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenInBuilder(request.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                            >
                              <Calculator className="w-3.5 h-3.5" />
                              <span>Open Quotation Builder</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <TablePagination
            currentPage={incomingPagination.currentPage}
            pageSize={incomingPagination.pageSize}
            totalItems={incomingPagination.totalItems}
            onPageChange={incomingPagination.setCurrentPage}
            onPageSizeChange={incomingPagination.setPageSize}
            itemLabel="requests"
            scrollTargetRef={incomingContainerRef}
          />
        </section>

        {/* Completed Quotations Quick Access */}
        {completedBatches.length > 0 && (
          <section
            ref={completedIncomingRef}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-800">
                My Completed Quotations ({completedBatches.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Published quotations ready for download by Sales or Sales Admin.
              </p>
            </div>
            <div className="divide-y divide-slate-200">
              {completedPagination.paginatedItems.map(({ rfq, batch }) => (
                <div
                  key={batch.id}
                  className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-blue-700 tabular-nums">
                      {batch.quotationNumber}
                    </span>
                    <span className="text-slate-500 ml-2">
                      · <span className="font-mono tabular-nums">{rfq.rfqNumber}</span> · {rfq.customerName} · {formatCompactTimestamp(batch.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-sans font-semibold text-slate-900 tabular-nums">
                      {formatIdr(batch.totalIdr)}
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadQuotationPdf(rfq, batch, users, customers)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <TablePagination
              currentPage={completedPagination.currentPage}
              pageSize={completedPagination.pageSize}
              totalItems={completedPagination.totalItems}
              onPageChange={completedPagination.setCurrentPage}
              onPageSizeChange={completedPagination.setPageSize}
              itemLabel="quotations"
              scrollTargetRef={completedIncomingRef}
            />
          </section>
        )}
      </div>
    );
  }

  // ================= TAB 2: ACTIVE QUOTATION BUILDER =================
  const builderItems = activeBuilderTarget
    ? activeBuilderTarget.rfq.items.filter((i) =>
        activeBuilderTarget.request.itemIds.includes(i.id),
      )
    : [];

  const effectiveTopDays = activeBuilderTarget
    ? resolveEffectiveTopDays(activeBuilderTarget.rfq)
    : 30;
  let itemsSellingSubtotal = 0;
  let totalShippingCost = 0;
  let totalCofIdr = 0;
  let totalMarginIdr = 0;
  let hasAnyWarehouseItem = false;

  const computedRows = builderItems.map((item) => {
    const cogs = item.cogsIdr || 0;
    const defaultPct =
      item.requestedMarginPercent ?? item.markupPercent ?? getMinMarginPercent(item.category);
    const cofPct = calculateCofPercent(effectiveTopDays, item.category);
    const defaultBreakdown = computeLinePricing({
      cogsIdr: cogs,
      quantity: item.quantity || 1,
      marginPercent: defaultPct,
      cofPercent: cofPct,
    });
    const draft = itemDrafts[item.id] ?? {
      marginPercent: defaultPct,
      unitMarginIdr: Math.round(cogs * (defaultPct / 100)),
      unitSellingPriceIdr: defaultBreakdown.unitSellingPrice,
      shippingRatePerKgIdr: 0,
      useManualShippingOverride: false,
      manualShippingCostIdr: 0,
    };
    const isWarehouse =
      !isItemDropshipOrNonPhysical(item) && item.shippingType === 'VIA_WAREHOUSE';
    if (isWarehouse) hasAnyWarehouseItem = true;

    const volumetricWeightUnit = isWarehouse
      ? calculateVolumetricWeightKg(item.lengthCm, item.widthCm, item.heightCm)
      : 0;
    const chargeableWeightTotal = isWarehouse ? calculateChargeableWeightKg(item) : 0;
    const rateCalculatedShipping = isWarehouse
      ? Math.round(chargeableWeightTotal * (draft.shippingRatePerKgIdr || 0))
      : 0;
    const itemShippingCost = isWarehouse
      ? draft.useManualShippingOverride
        ? Math.max(0, Math.round(draft.manualShippingCostIdr || 0))
        : rateCalculatedShipping
      : 0;

    const breakdown = computeLinePricing({
      cogsIdr: cogs,
      quantity: item.quantity || 1,
      marginPercent: draft.marginPercent,
      cofPercent: cofPct,
      shippingCostIdr: itemShippingCost,
    });

    itemsSellingSubtotal += breakdown.itemSellingSubtotal;
    totalShippingCost += itemShippingCost;
    totalCofIdr += breakdown.cofAmount;
    totalMarginIdr += breakdown.marginAmount;

    return {
      item,
      draft,
      isWarehouse,
      volumetricWeightUnit,
      chargeableWeightTotal,
      rateCalculatedShipping,
      itemShippingCost,
      cofPct,
      breakdown,
      unitMarginAmount: draft.unitMarginIdr,
      unitSellingPriceExclPpn: breakdown.unitSellingPrice,
      itemsLineTotal: breakdown.itemSellingSubtotal,
      finalLineTotal: breakdown.lineTotalWithShipping,
    };
  });

  const normalizedOtherCostIdr = Math.max(0, Math.round(otherCostIdr || 0));
  const combinedSubtotalExclPpn =
    itemsSellingSubtotal + totalShippingCost + normalizedOtherCostIdr;
  const normalizedPpnRate = Number.isFinite(ppnRate) ? Math.max(0, ppnRate) : 0;
  const includeTaxPpn = normalizedPpnRate > 0;
  const ppnAmount = Math.round(combinedSubtotalExclPpn * (normalizedPpnRate / 100));
  const grandTotalInclPpn = combinedSubtotalExclPpn + ppnAmount;

  const buildUpdatedItemsFromDraft = (overrideItems?: RfqItem[]): RfqItem[] => {
    if (!activeBuilderTarget) return [];
    const { rfq, request } = activeBuilderTarget;
    return rfq.items.map((item) => {
      const override = overrideItems?.find((o) => o.id === item.id);
      const row = computedRows.find((r) => r.item.id === item.id);
      if (!row && !override) return item;
      const effectiveItem = override ?? item;
      const marginPct = override
        ? override.markupPercent ?? row?.draft.marginPercent ?? 0
        : row!.draft.marginPercent;
      const cofPct = calculateCofPercent(effectiveTopDays, effectiveItem.category);
      const isWare =
        !isItemDropshipOrNonPhysical(effectiveItem) &&
        effectiveItem.shippingType === 'VIA_WAREHOUSE';
      const shipCost = row
        ? row.itemShippingCost
        : effectiveItem.shippingCostTotalIdr ?? effectiveItem.shipping_cost ?? 0;
      const calc = computeLinePricing({
        cogsIdr: effectiveItem.cogsIdr || 0,
        quantity: effectiveItem.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: isWare ? shipCost : 0,
      });
      return {
        ...effectiveItem,
        markupPercent: marginPct,
        targetMarginAmountIdr: Math.round((effectiveItem.cogsIdr || 0) * (marginPct / 100)),
        marginAmountIdr: calc.marginAmount,
        cofPercent: cofPct,
        cofAmountIdr: calc.cofAmount,
        sellingPriceIdr: calc.unitSellingPrice,
        shippingRatePerKgIdr: isWare ? row?.draft.shippingRatePerKgIdr ?? 0 : 0,
        shippingManualOverride: isWare ? row?.draft.useManualShippingOverride ?? false : false,
        chargeableWeightKg:
          isWare && row ? Number(row.chargeableWeightTotal.toFixed(2)) : 0,
        shippingCostTotalIdr: isWare ? shipCost : 0,
        shipping_cost: isWare ? shipCost : 0,
        finalLineTotalIdr: calc.lineTotalWithShipping,
        pricingStatus: 'Quoted' as const,
        quotedBatchNumber: request.quotationNumber,
      };
    });
  };

  const validateBeforeProceed = (): boolean => {
    setOtherCostError('');
    if (normalizedOtherCostIdr > 0 && !otherCostDescription.trim()) {
      setOtherCostError(
        'Keterangan Biaya Lain-Lain is mandatory whenever Biaya Lain-Lain > Rp 0.',
      );
      return false;
    }
    return true;
  };

  const handleOpenPreviewModal = () => {
    if (!validateBeforeProceed()) return;
    setShowPreviewModal(true);
  };

  const handlePublishAndDownload = (
    overrideItems?: RfqItem[],
    overrideIncludePpn?: boolean,
    overrideMeta?: QuotationBatchExtraMeta,
  ) => {
    if (!activeBuilderTarget) return;
    const { rfq, request } = activeBuilderTarget;
    const effectiveOtherCost =
      overrideMeta !== undefined ? overrideMeta.otherCostIdr : normalizedOtherCostIdr;
    const effectiveOtherDesc =
      overrideMeta !== undefined
        ? overrideMeta.otherCostDescription
        : normalizedOtherCostIdr > 0
        ? otherCostDescription.trim()
        : '';

    if (effectiveOtherCost > 0 && !effectiveOtherDesc.trim()) {
      setOtherCostError(
        'Keterangan Biaya Lain-Lain is mandatory whenever Biaya Lain-Lain > Rp 0.',
      );
      return;
    }

    const updatedItems = buildUpdatedItemsFromDraft(overrideItems);
    const reqItems = updatedItems.filter((i) => request.itemIds.includes(i.id));
    const itemsSellSum = reqItems.reduce((sum, i) => {
      const ship = isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0;
      const line = i.finalLineTotalIdr ?? (i.sellingPriceIdr || 0) * i.quantity + ship;
      return sum + Math.max(0, line - ship);
    }, 0);
    const shipSum = reqItems.reduce(
      (sum, i) => sum + (isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0),
      0,
    );
    const cofSum =
      overrideMeta?.cofTotalIdr ??
      reqItems.reduce((sum, i) => sum + (i.cofAmountIdr || 0), 0);
    const marginSum =
      overrideMeta?.marginTotalIdr ??
      reqItems.reduce((sum, i) => sum + (i.marginAmountIdr || 0), 0);
    const effPpnRate =
      overrideIncludePpn !== undefined
        ? overrideIncludePpn
          ? normalizedPpnRate > 0
            ? normalizedPpnRate
            : 11
          : 0
        : normalizedPpnRate;
    const effIncludePpn = effPpnRate > 0;
    const effSubtotal = itemsSellSum + shipSum + effectiveOtherCost;
    const effPpn = Math.round(effSubtotal * (effPpnRate / 100));
    const effTotal = effSubtotal + effPpn;

    const result = onPublishQuotation({
      rfqId: rfq.id,
      requestId: request.id,
      updatedItems,
      includeTaxPpn: effIncludePpn,
      ppnRate: effPpnRate,
      subtotalIdr: effSubtotal,
      shippingTotalIdr: shipSum,
      otherCostIdr: effectiveOtherCost,
      otherCostDescription: effectiveOtherDesc,
      cofTotalIdr: cofSum,
      marginTotalIdr: marginSum,
      ppnIdr: effPpn,
      totalIdr: effTotal,
    });

    if (result) {
      downloadQuotationPdf(result.rfq, result.batch, users, customers);
      setPublishNotice(
        `Published ${result.batch.quotationNumber} (${formatIdr(result.batch.totalIdr)}) and notified ${result.rfq.salesName}.`,
      );
      setShowPreviewModal(false);
      onSelectRequestId(null);
    }
  };

  const previewDraftRfq: RFQ | null = activeBuilderTarget
    ? {
        ...activeBuilderTarget.rfq,
        topDays: effectiveTopDays,
        includeTaxPpn,
        otherCostIdr: normalizedOtherCostIdr,
        otherCostDescription:
          normalizedOtherCostIdr > 0 ? otherCostDescription.trim() : '',
        items: activeBuilderTarget.rfq.items.map((item) => {
          const row = computedRows.find((r) => r.item.id === item.id);
          if (!row) return item;
          return {
            ...item,
            pricingStatus: 'Priced',
            markupPercent: row.draft.marginPercent,
            cofPercent: row.cofPct,
            cofAmountIdr: row.breakdown.cofAmount,
            marginAmountIdr: row.breakdown.marginAmount,
            sellingPriceIdr: row.unitSellingPriceExclPpn,
            shippingCostTotalIdr: row.itemShippingCost,
            shipping_cost: row.itemShippingCost,
            finalLineTotalIdr: row.finalLineTotal,
          };
        }),
      }
    : null;

  return (
    <div className="space-y-6">
      {publishNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{publishNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeTab('incoming')}
            className="text-emerald-800 font-semibold hover:underline cursor-pointer"
          >
            Back to Incoming Queue
          </button>
        </div>
      )}

      {!activeBuilderTarget ? (
        <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Calculator className="w-9 h-9 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-800">
            No Active Quotation Selected
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Accept a broadcast request or open a direct assignment from your Incoming Quotation Requests queue to calculate margins and shipping costs.
          </p>
          <button
            type="button"
            onClick={() => onChangeTab('incoming')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <Inbox className="w-3.5 h-3.5" />
            <span>Go to Incoming Requests ({incomingRows.length})</span>
          </button>
        </section>
      ) : (
        <div className="space-y-5">
          {/* Active Request Selector Strip */}
          {myInProgressRows.length > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 mr-1">
                My Active Requests ({myInProgressRows.length}):
              </span>
              {myInProgressRows.map(({ rfq, request }) => (
                <button
                  key={request.id}
                  type="button"
                  onClick={() => onSelectRequestId(request.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-sans font-medium cursor-pointer transition-colors ${
                    request.id === activeBuilderTarget.request.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span className="font-mono tabular-nums">{request.quotationNumber}</span> · {rfq.customerName}
                </button>
              ))}
            </div>
          )}

          {/* Header Summary Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-2.5 py-0.5 tabular-nums">
                    {activeBuilderTarget.request.quotationNumber}
                  </span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {activeBuilderTarget.rfq.rfqNumber}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-sans font-medium border rounded-full bg-slate-100 text-slate-800 border-slate-300">
                    TOP {effectiveTopDays} Days
                  </span>
                  <StatusBadge status={activeBuilderTarget.request.status} />
                </div>
                <h2 className="text-xl font-bold text-slate-900 mt-1.5 break-words">
                  {activeBuilderTarget.rfq.title}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customer: {activeBuilderTarget.rfq.customerName} · Sales Rep:{' '}
                  {activeBuilderTarget.rfq.salesName} ({activeBuilderTarget.rfq.salesSector})
                </p>
                {activeBuilderTarget.rfq.referenceImageName &&
                  activeBuilderTarget.rfq.referenceImageUrl && (
                    <div className="mt-2">
                      <ReferenceImageLink
                        prefix="RFQ Reference Image:"
                        imageName={activeBuilderTarget.rfq.referenceImageName}
                        imageUrl={activeBuilderTarget.rfq.referenceImageUrl}
                        contextLabel={`${activeBuilderTarget.rfq.rfqNumber} · ${activeBuilderTarget.rfq.title}`}
                      />
                    </div>
                  )}
              </div>

              <div className="text-right shrink-0">
                <div className="text-xs font-medium text-slate-500">Tax Mode</div>
                <div className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800">
                  <span>PPN Rate:</span>
                  <span className="font-sans font-bold text-blue-700 tabular-nums">{normalizedPpnRate}%</span>
                </div>
              </div>
            </div>

            {/* Line-Item Margin & Shipping Calculator Cards */}
            <div className="space-y-4">
              {computedRows.map((row, idx) => {
                const { item, draft, isWarehouse } = row;
                const cfg = activeBuilderTarget.request.itemConfigs.find(
                  (c) => c.itemId === item.id,
                );

                return (
                  <div
                    key={item.id}
                    className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-sans font-semibold text-slate-700 tabular-nums">#{idx + 1}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-800">{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">Qty: {item.quantity}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">Valid Until: {formatDisplayDate(item.priceValidUntil)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          <h3 className="text-sm font-semibold text-slate-900 break-words">{item.title}</h3>
                          <ShippingTypeBadge
                            shippingType={item.shippingType}
                            isNonPhysical={item.isNonPhysical}
                          />
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs text-slate-500">Unit COGS (Excl. PPN)</div>
                        <div className="text-sm font-sans font-bold text-slate-900 tabular-nums">
                          {formatIdr(item.cogsIdr)}
                        </div>
                      </div>
                    </div>

                    {item.referenceImageName && item.referenceImageUrl && (
                      <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                        <ReferenceImageLink
                          prefix="Reference Image:"
                          imageName={item.referenceImageName}
                          imageUrl={item.referenceImageUrl}
                          contextLabel={`${activeBuilderTarget.rfq.rfqNumber} · ${item.title}`}
                        />
                      </div>
                    )}

                    {/* Sales Request Margin & Note Strip */}
                    <div className="bg-blue-50/60 border border-blue-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-950">
                      <div className="min-w-0">
                        <span className="font-semibold">Sales Requested Margin: </span>
                        <span className="font-sans font-semibold tabular-nums">
                          {cfg?.requestedMarginPercent ?? item.requestedMarginPercent ?? 15}%
                        </span>{' '}
                        (
                        <span className="font-sans tabular-nums">
                          {formatIdr(
                            cfg?.targetMarginAmountIdr ?? item.targetMarginAmountIdr ?? 0,
                          )}
                          /unit
                        </span>
                        )
                      </div>
                      {(cfg?.salesNote || item.salesAdminRequestNote) && (
                        <div className="text-blue-900 min-w-0 break-words">
                          <span className="font-semibold">Sales Note: </span>
                          {cfg?.salesNote || item.salesAdminRequestNote}
                        </div>
                      )}
                    </div>

                    {/* Step A & Step B Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Step A: Base Selling Price (Exclude PPN) with Net Margin + CoF */}
                      <div className="lg:col-span-5 min-w-0 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-800">
                            Step A — Margin &amp; CoF Selling Price (Excl. PPN)
                          </div>
                          <span className="text-xs font-sans text-slate-500 tabular-nums">
                            Base: {formatIdr(row.breakdown.itemBaseTotal)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Margin (%) · Min {getMinMarginPercent(item.category)}%
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.1"
                              value={draft.marginPercent}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  handleDraftMarginPctChange(
                                    item,
                                    stepMarginPercent(
                                      draft.marginPercent,
                                      e.key === 'ArrowUp' ? 0.1 : -0.1,
                                    ),
                                  );
                                }
                              }}
                              onChange={(e) =>
                                handleDraftMarginPctChange(
                                  item,
                                  Number.parseFloat(e.target.value),
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Unit Margin (IDR)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={50000}
                              value={draft.unitMarginIdr}
                              onChange={(e) =>
                                handleDraftUnitMarginChange(
                                  item,
                                  Number.parseFloat(e.target.value) || 0,
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                        </div>

                        {draft.marginPercent < getMinMarginPercent(item.category) && (
                          <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                            <span>
                              Margin below minimum {getMinMarginPercent(item.category)}%
                              {item.marginBelowMinimum ? ' (Exception Flagged by Sales)' : ''}
                            </span>
                          </div>
                        )}

                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                            <span>Margin Amount ({draft.marginPercent}%):</span>
                            <span className="font-sans font-medium text-emerald-700 tabular-nums shrink-0">
                              {formatIdr(row.breakdown.marginAmount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                            <span>
                              CoF (TOP {effectiveTopDays}d · {row.cofPct}%):
                            </span>
                            <span className="font-sans font-medium text-amber-700 tabular-nums shrink-0">
                              {formatIdr(row.breakdown.cofAmount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100">
                            <span className="text-slate-600 font-medium">
                              Unit Selling Price (Excl. PPN):
                            </span>
                            <span className="font-sans font-bold text-slate-900 tabular-nums shrink-0">
                              {formatIdr(row.unitSellingPriceExclPpn)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                            <span>Item Subtotal (Base + Margin + CoF)</span>
                            <span className="font-sans font-semibold text-slate-800 tabular-nums shrink-0">
                              {formatIdr(row.itemsLineTotal)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Step B: Warehouse Shipping Calculation */}
                      <div className="lg:col-span-7 min-w-0 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                            <Truck className="w-3.5 h-3.5 text-slate-600" />
                            <span>Step B — Warehouse Shipping Calculation</span>
                          </div>
                          {!isWarehouse ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-emerald-50 text-emerald-800 border-emerald-200">
                              Dropship / Non-Physical (Locked Rp 0)
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCalculatorTargetItem(item)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-700 cursor-pointer whitespace-nowrap"
                            >
                              <Calculator className="w-3.5 h-3.5" />
                              <span>Courier Calculator</span>
                            </button>
                          )}
                        </div>

                        {!isWarehouse ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 py-3 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
                            <span className="min-w-0">
                              {item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
                                ? 'Software / Non-Physical item requires no warehouse freight.'
                                : 'Direct Dropship item includes vendor delivery in Unit COGS.'}
                            </span>
                            <span className="font-sans font-semibold text-emerald-700 tabular-nums shrink-0">
                              {item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
                                ? 'Rp 0'
                                : 'Rp 0 - Dropship'}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-xs text-slate-500 block truncate">
                                  Dimensions (L×W×H)
                                </span>
                                <span className="font-sans font-medium text-slate-800 tabular-nums">
                                  {item.lengthCm}×{item.widthCm}×{item.heightCm} cm
                                </span>
                              </div>
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-xs text-slate-500 block truncate">
                                  Actual Weight (kg)
                                </span>
                                <span className="font-sans font-medium text-slate-800 tabular-nums">
                                  {item.weightKg.toFixed(2)} kg
                                </span>
                              </div>
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-xs text-slate-500 block truncate">
                                  Volumetric
                                </span>
                                <span className="font-sans font-medium text-slate-800 tabular-nums">
                                  {row.volumetricWeightUnit.toFixed(2)} kg
                                </span>
                              </div>
                              <div className="min-w-0 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5">
                                <span className="text-xs text-sky-700 block truncate">
                                  Chargeable (×{item.quantity})
                                </span>
                                <span className="font-sans font-bold text-sky-900 tabular-nums">
                                  {row.chargeableWeightTotal.toFixed(2)} kg
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                                  <label className="block text-xs font-medium text-slate-600">
                                    Shipping Rate per kg (IDR)
                                  </label>
                                  <label className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={draft.useManualShippingOverride}
                                      onChange={(e) =>
                                        handleToggleManualShippingOverride(
                                          item.id,
                                          e.target.checked,
                                          row.rateCalculatedShipping,
                                        )
                                      }
                                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                    />
                                    <span>Lump-Sum Override</span>
                                  </label>
                                </div>
                                <input
                                  type="number"
                                  min={0}
                                  step={1000}
                                  disabled={draft.useManualShippingOverride}
                                  value={draft.shippingRatePerKgIdr}
                                  onChange={(e) =>
                                    handleDraftShippingRateChange(
                                      item.id,
                                      Number.parseFloat(e.target.value) || 0,
                                    )
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-sans text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                              </div>

                              <div className="min-w-0">
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                  {draft.useManualShippingOverride
                                    ? 'Manual Lump-Sum Shipping Cost (IDR)'
                                    : 'Item Shipping Cost (Weight × Rate)'}
                                </label>
                                {draft.useManualShippingOverride ? (
                                  <input
                                    type="number"
                                    min={0}
                                    step={50000}
                                    value={draft.manualShippingCostIdr}
                                    onChange={(e) =>
                                      handleManualShippingCostChange(
                                        item.id,
                                        Number.parseFloat(e.target.value) || 0,
                                      )
                                    }
                                    className="w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1.5 text-xs font-sans font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                                  />
                                ) : (
                                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
                                    <span className="text-xs text-slate-500 tabular-nums truncate">
                                      {row.chargeableWeightTotal.toFixed(2)} kg ×{' '}
                                      {formatIdr(draft.shippingRatePerKgIdr)}
                                    </span>
                                    <span className="font-sans font-bold text-slate-900 text-xs tabular-nums shrink-0">
                                      {formatIdr(row.itemShippingCost)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Step C: Line Item Subtotal (Exclude PPN) */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 font-sans tabular-nums">
                        {formatIdr(row.itemsLineTotal)} Items (Base + Margin + CoF) +{' '}
                        {row.itemShippingCost > 0
                          ? `${formatIdr(row.itemShippingCost)} Shipping`
                          : 'Rp 0 Shipping'}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-slate-600 font-medium">
                          Line Subtotal (Excl. PPN):
                        </span>
                        <span className="text-sm font-sans font-bold text-blue-700 tabular-nums">
                          {formatIdr(row.finalLineTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Step D: Other Costs (Biaya Lain-Lain), Tax (PPN) & Grand Total Summary */}
            <div className="pt-5 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 min-w-0 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Step D — Other Costs (Biaya Lain-Lain) &amp; Tax (PPN)
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add optional miscellaneous costs with a mandatory description, and configure PPN (default 11%).
                  </p>
                </div>

                {/* Biaya Lain-Lain Inputs */}
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-5 min-w-0">
                      <label
                        htmlFor="builder-other-cost"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Biaya Lain-Lain (IDR)
                      </label>
                      <input
                        id="builder-other-cost"
                        type="number"
                        min={0}
                        step={50000}
                        value={otherCostIdr}
                        onChange={(e) => {
                          const val = Number.parseFloat(e.target.value);
                          setOtherCostIdr(
                            Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0,
                          );
                          setOtherCostError('');
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-sans font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div className="sm:col-span-7 min-w-0">
                      <label
                        htmlFor="builder-other-desc"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Keterangan Biaya Lain-Lain{' '}
                        {normalizedOtherCostIdr > 0 ? (
                          <span className="text-rose-600">* (Required)</span>
                        ) : (
                          <span className="text-slate-400">(Optional)</span>
                        )}
                      </label>
                      <input
                        id="builder-other-desc"
                        type="text"
                        value={otherCostDescription}
                        onChange={(e) => {
                          setOtherCostDescription(e.target.value);
                          setOtherCostError('');
                        }}
                        placeholder="e.g., Special Packaging, Installation Fee, Insurance..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                  {otherCostError && (
                    <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5">
                      {otherCostError}
                    </div>
                  )}
                </div>

                {/* PPN Config */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-36 min-w-0">
                    <label
                      htmlFor="builder-ppn-rate"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      PPN (VAT) Rate (%)
                    </label>
                    <input
                      id="builder-ppn-rate"
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={ppnRate}
                      onChange={(e) => {
                        const val = Number.parseFloat(e.target.value);
                        setPpnRate(Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-sans font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-4">
                    <button
                      type="button"
                      onClick={() => setPpnRate(11)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        normalizedPpnRate === 11
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      11% Standard
                    </button>
                    <button
                      type="button"
                      onClick={() => setPpnRate(0)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        normalizedPpnRate === 0
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      0% Tax-Exempt
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      Total Margin:{' '}
                      <span className="font-sans font-semibold text-emerald-700 tabular-nums">
                        {formatIdr(totalMarginIdr)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span>
                      Total CoF ({effectiveTopDays}d):{' '}
                      <span className="font-sans font-semibold text-amber-700 tabular-nums">
                        {formatIdr(totalCofIdr)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>Subtotal Items (Incl. Margin + CoF)</span>
                    <span className="font-sans font-medium text-slate-900 tabular-nums shrink-0">
                      {formatIdr(itemsSellingSubtotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>Total Shipping Cost</span>
                    <span className="font-sans font-medium text-slate-900 tabular-nums shrink-0">
                      {totalShippingCost > 0
                        ? formatIdr(totalShippingCost)
                        : hasAnyWarehouseItem
                        ? 'Rp 0'
                        : 'Rp 0 - Dropship'}
                    </span>
                  </div>
                  {normalizedOtherCostIdr > 0 && (
                    <div className="flex items-start justify-between gap-2 text-slate-600">
                      <span className="min-w-0 break-words">
                        Biaya Lain-Lain
                        {otherCostDescription.trim() ? ` (${otherCostDescription.trim()})` : ''}
                      </span>
                      <span className="font-sans font-medium text-slate-900 tabular-nums shrink-0">
                        {formatIdr(normalizedOtherCostIdr)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-slate-700 font-medium">
                    <span>Total Subtotal (Exclude PPN)</span>
                    <span className="font-sans font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatIdr(combinedSubtotalExclPpn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>
                      PPN ({normalizedPpnRate}%{normalizedPpnRate === 0 ? ' — Tax-Exempt' : ''})
                    </span>
                    <span className="font-sans font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatIdr(ppnAmount)}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Grand Total Quotation (Include PPN)
                    </span>
                    <span className="text-xl font-sans font-bold text-blue-700 tabular-nums shrink-0">
                      {formatIdr(grandTotalInclPpn)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={handleOpenPreviewModal}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Preview Quotation</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePublishAndDownload()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shadow-sm"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Generate &amp; Publish Quotation PDF</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {showPreviewModal && previewDraftRfq && (
        <QuotationPreviewModal
          rfq={previewDraftRfq}
          users={users}
          customers={customers}
          onClose={() => setShowPreviewModal(false)}
          onGenerateBatchQuotation={(
            _selectedIds,
            previewItems,
            previewIncludePpn,
            _quotationNumber,
            _batchNumber,
            extraMeta,
          ) => {
            if (extraMeta) {
              setOtherCostIdr(extraMeta.otherCostIdr);
              setOtherCostDescription(extraMeta.otherCostDescription);
            }
            handlePublishAndDownload(previewItems, previewIncludePpn, extraMeta);
          }}
        />
      )}

      {calculatorTargetItem && activeBuilderTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-slate-50 border border-slate-200 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  Courier &amp; Logistics Calculator — {calculatorTargetItem.title}
                </div>
                <div className="text-xs text-slate-500">
                  {activeBuilderTarget.rfq.rfqNumber} · {activeBuilderTarget.rfq.customerName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCalculatorTargetItem(null)}
                aria-label="Close logistics calculator modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              <ShipmentCalculatorView
                userRole={currentUser.role}
                contextLabel={`Calculating courier logistics cost (incl. 1.1% freight VAT) for ${calculatorTargetItem.quantity} unit(s) of "${calculatorTargetItem.title}".`}
                initialValues={{
                  qty: Math.max(1, calculatorTargetItem.quantity || 1),
                  unitCogs: Math.max(0, calculatorTargetItem.cogsIdr || 0),
                  actualWeightKg: Math.max(0, calculatorTargetItem.weightKg || 1),
                  lengthCm: Math.max(0, calculatorTargetItem.lengthCm || 1),
                  widthCm: Math.max(0, calculatorTargetItem.widthCm || 1),
                  heightCm: Math.max(0, calculatorTargetItem.heightCm || 1),
                  targetMarginPct:
                    itemDrafts[calculatorTargetItem.id]?.marginPercent ??
                    calculatorTargetItem.markupPercent ??
                    getMinMarginPercent(calculatorTargetItem.category),
                  includePpn: normalizedPpnRate > 0,
                  isJabodetabek: (activeBuilderTarget.rfq.customerAddress || '')
                    .toLowerCase()
                    .match(/jakarta|bogor|depok|tangerang|bekasi/)
                    ? true
                    : false,
                }}
                onCancelModal={() => setCalculatorTargetItem(null)}
                onApplyLogisticsCost={(totalLogisticsCostRounded) => {
                  const targetId = calculatorTargetItem.id;
                  setItemDrafts((prev) => ({
                    ...prev,
                    [targetId]: {
                      ...prev[targetId],
                      useManualShippingOverride: true,
                      manualShippingCostIdr: totalLogisticsCostRounded,
                    },
                  }));
                  setCalculatorTargetItem(null);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Completed Quotations History */}
      {completedBatches.length > 0 && (
        <section
          ref={completedBuilderRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-800">
                Completed Quotations ({completedBatches.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Previously published quotations handled by {currentUser.name}.
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-200">
            {completedPagination.paginatedItems.map(({ rfq, batch }) => (
              <div
                key={batch.id}
                className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-blue-700 tabular-nums">
                    {batch.quotationNumber}
                  </span>
                  <span className="text-slate-500 ml-2">
                    · <span className="font-mono tabular-nums">{rfq.rfqNumber}</span> · {rfq.customerName} · {formatCompactTimestamp(batch.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-sans font-semibold text-slate-900 tabular-nums">
                    {formatIdr(batch.totalIdr)}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadQuotationPdf(rfq, batch, users, customers)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
          <TablePagination
            currentPage={completedPagination.currentPage}
            pageSize={completedPagination.pageSize}
            totalItems={completedPagination.totalItems}
            onPageChange={completedPagination.setCurrentPage}
            onPageSizeChange={completedPagination.setPageSize}
            itemLabel="quotations"
            scrollTargetRef={completedBuilderRef}
          />
        </section>
      )}
    </div>
  );
}
