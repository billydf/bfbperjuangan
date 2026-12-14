import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileDown,
  Inbox,
  Package,
  Search,
  Truck,
} from 'lucide-react';
import { useClientPagination } from '../hooks/usePaginatedRfqs';
import { AppUser, QuotationBatch, QuotationRequest, RFQ, RfqItem } from '../types/rfq';
import {
  calculateChargeableWeightKg,
  calculateVolumetricWeightKg,
  formatCompactTimestamp,
  formatDisplayDate,
  formatIdr,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ShippingTypeBadge, StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

export type SalesAdminTab = 'incoming' | 'builder';

interface SalesAdminPortalProps {
  currentUser: AppUser;
  allRfqs: RFQ[];
  users: AppUser[];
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
  activeTab,
  selectedRequestId,
  onSelectRequestId,
  onChangeTab,
  onAcceptRequest,
  onPublishQuotation,
  onOpenExport,
}: SalesAdminPortalProps) {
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
  const [publishNotice, setPublishNotice] = useState<string>('');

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
        cfg?.requestedMarginPercent ?? item.requestedMarginPercent ?? item.markupPercent ?? 15;
      const targetAmt = cfg?.targetMarginAmountIdr ?? item.targetMarginAmountIdr;
      const unitMargin =
        targetAmt !== undefined ? targetAmt : Math.round(cogs * (marginPct / 100));
      const computedPct =
        cogs > 0 ? Number(((unitMargin / cogs) * 100).toFixed(2)) : marginPct;
      const unitSell = cogs + unitMargin;
      const needsShipping = !item.isNonPhysical && item.shippingType === 'VIA_WAREHOUSE';

      nextDrafts[item.id] = {
        marginPercent: computedPct,
        unitMarginIdr: unitMargin,
        unitSellingPriceIdr: unitSell,
        shippingRatePerKgIdr: needsShipping ? item.shippingRatePerKgIdr ?? 15000 : 0,
        useManualShippingOverride: Boolean(item.shippingManualOverride),
        manualShippingCostIdr: needsShipping ? item.shippingCostTotalIdr ?? 0 : 0,
      };
    }

    setItemDrafts(nextDrafts);
    setPpnRate(request.includeTaxPpn ? 11 : 0);
    setPublishNotice('');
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
    const safePct = Number.isFinite(pct) ? Math.max(0, pct) : 0;
    const cogs = item.cogsIdr || 0;
    const unitMargin = Math.round(cogs * (safePct / 100));
    const newSell = cogs + unitMargin;
    setItemDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...prev[item.id],
        marginPercent: safePct,
        unitMarginIdr: unitMargin,
        unitSellingPriceIdr: newSell,
      },
    }));
  };

  const handleDraftUnitMarginChange = (item: RfqItem, marginIdr: number) => {
    const safeMargin = Math.max(0, Math.round(marginIdr) || 0);
    const cogs = item.cogsIdr || 0;
    const newSell = cogs + safeMargin;
    const computedPct =
      cogs > 0 ? Number(((safeMargin / cogs) * 100).toFixed(2)) : 0;
    setItemDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...prev[item.id],
        unitMarginIdr: safeMargin,
        unitSellingPriceIdr: newSell,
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
              <div>
                <h2 className="text-base font-display font-semibold text-slate-900">
                  Incoming Quotation Requests — Pool & Direct ({filteredIncoming.length})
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
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Quotation / RFQ</th>
                    <th className="py-2.5 px-4">Project & Items</th>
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
                      (i) => !i.isNonPhysical && i.shippingType === 'VIA_WAREHOUSE',
                    ).length;
                    const isWaiting = request.status === 'Waiting Sales Admin';

                    return (
                      <tr key={request.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-semibold text-blue-700">
                            {request.quotationNumber}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                            {rfq.rfqNumber}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 line-clamp-1">{rfq.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {reqItems.length} item{reqItems.length === 1 ? '' : 's'}
                            {warehouseCount > 0
                              ? ` · ${warehouseCount} Via Warehouse (Shipping Calc)`
                              : ' · Dropship / Non-Physical only'}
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
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{rfq.customerName}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {rfq.customerId}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-slate-900 font-medium">{rfq.salesName}</div>
                          <div className="text-[11px] text-slate-500">{rfq.salesSector}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {request.assignmentMode === 'BROADCAST' ? (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md border bg-violet-50 text-violet-800 border-violet-200">
                              Broadcast Pool
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md border bg-blue-50 text-blue-800 border-blue-200">
                              Direct to Me
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusBadge status={request.status} />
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
              <h3 className="text-sm font-display font-semibold text-slate-900">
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
                  <div>
                    <span className="font-mono font-semibold text-blue-700">
                      {batch.quotationNumber}
                    </span>
                    <span className="text-slate-500 ml-2">
                      · {rfq.rfqNumber} · {rfq.customerName} · {formatCompactTimestamp(batch.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatIdr(batch.totalIdr)}
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadQuotationPdf(rfq, batch, users)}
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

  let itemsSellingSubtotal = 0;
  let totalShippingCost = 0;

  const computedRows = builderItems.map((item) => {
    const cogs = item.cogsIdr || 0;
    const defaultPct = item.requestedMarginPercent ?? 15;
    const defaultMargin = Math.round(cogs * (defaultPct / 100));
    const draft = itemDrafts[item.id] ?? {
      marginPercent: defaultPct,
      unitMarginIdr: defaultMargin,
      unitSellingPriceIdr: cogs + defaultMargin,
      shippingRatePerKgIdr: 0,
      useManualShippingOverride: false,
      manualShippingCostIdr: 0,
    };
    const isWarehouse = !item.isNonPhysical && item.shippingType === 'VIA_WAREHOUSE';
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

    const unitMarginAmount = draft.unitMarginIdr;
    const unitSellingPriceExclPpn = cogs + unitMarginAmount;
    const itemsLineTotal = unitSellingPriceExclPpn * item.quantity;
    const finalLineTotal = itemsLineTotal + itemShippingCost;

    itemsSellingSubtotal += itemsLineTotal;
    totalShippingCost += itemShippingCost;

    return {
      item,
      draft,
      isWarehouse,
      volumetricWeightUnit,
      chargeableWeightTotal,
      rateCalculatedShipping,
      itemShippingCost,
      unitMarginAmount,
      unitSellingPriceExclPpn,
      itemsLineTotal,
      finalLineTotal,
    };
  });

  const combinedSubtotalExclPpn = itemsSellingSubtotal + totalShippingCost;
  const normalizedPpnRate = Number.isFinite(ppnRate) ? Math.max(0, ppnRate) : 0;
  const includeTaxPpn = normalizedPpnRate > 0;
  const ppnAmount = Math.round(combinedSubtotalExclPpn * (normalizedPpnRate / 100));
  const grandTotalInclPpn = combinedSubtotalExclPpn + ppnAmount;

  const handlePublishAndDownload = () => {
    if (!activeBuilderTarget) return;
    const { rfq, request } = activeBuilderTarget;

    const updatedItems = rfq.items.map((item) => {
      const row = computedRows.find((r) => r.item.id === item.id);
      if (!row) return item;
      return {
        ...item,
        markupPercent: row.draft.marginPercent,
        targetMarginAmountIdr: row.unitMarginAmount,
        sellingPriceIdr: row.unitSellingPriceExclPpn,
        shippingRatePerKgIdr: row.isWarehouse ? row.draft.shippingRatePerKgIdr : 0,
        shippingManualOverride: row.isWarehouse ? row.draft.useManualShippingOverride : false,
        chargeableWeightKg: row.isWarehouse ? Number(row.chargeableWeightTotal.toFixed(2)) : 0,
        shippingCostTotalIdr: row.itemShippingCost,
        shipping_cost: row.itemShippingCost,
        finalLineTotalIdr: row.finalLineTotal,
        pricingStatus: 'Quoted' as const,
        quotedBatchNumber: request.quotationNumber,
      };
    });

    const result = onPublishQuotation({
      rfqId: rfq.id,
      requestId: request.id,
      updatedItems,
      includeTaxPpn,
      ppnRate: normalizedPpnRate,
      subtotalIdr: combinedSubtotalExclPpn,
      shippingTotalIdr: totalShippingCost,
      ppnIdr: ppnAmount,
      totalIdr: grandTotalInclPpn,
    });

    if (result) {
      downloadQuotationPdf(result.rfq, result.batch, users);
      setPublishNotice(
        `Published ${result.batch.quotationNumber} (${formatIdr(result.batch.totalIdr)}) and notified ${result.rfq.salesName}.`,
      );
      onSelectRequestId(null);
    }
  };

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
          <h2 className="text-base font-display font-semibold text-slate-900">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium cursor-pointer transition-colors ${
                    request.id === activeBuilderTarget.request.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {request.quotationNumber} · {rfq.customerName}
                </button>
              ))}
            </div>
          )}

          {/* Header Summary Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5">
                    {activeBuilderTarget.request.quotationNumber}
                  </span>
                  <span className="font-mono text-xs text-slate-500">
                    {activeBuilderTarget.rfq.rfqNumber}
                  </span>
                  <StatusBadge status={activeBuilderTarget.request.status} />
                </div>
                <h2 className="text-lg font-display font-bold text-slate-900 mt-1.5">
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
                <div className="text-[11px] font-medium text-slate-500">Tax Mode</div>
                <div className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800">
                  <span>PPN Rate:</span>
                  <span className="font-mono font-bold text-blue-700">{normalizedPpnRate}%</span>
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
                          <span className="font-mono font-semibold text-slate-700">#{idx + 1}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-800">{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>Qty: {item.quantity}</span>
                          <span aria-hidden="true">·</span>
                          <span>Valid Until: {formatDisplayDate(item.priceValidUntil)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                          <ShippingTypeBadge
                            shippingType={item.shippingType}
                            isNonPhysical={item.isNonPhysical}
                          />
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-slate-500">Unit COGS (Excl. PPN)</div>
                        <div className="text-sm font-mono font-bold text-slate-900 tabular-nums">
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
                      <div>
                        <span className="font-semibold">Sales Requested Margin: </span>
                        <span className="font-mono font-semibold">
                          {cfg?.requestedMarginPercent ?? item.requestedMarginPercent ?? 15}%
                        </span>{' '}
                        (
                        <span className="font-mono">
                          {formatIdr(
                            cfg?.targetMarginAmountIdr ?? item.targetMarginAmountIdr ?? 0,
                          )}
                          /unit
                        </span>
                        )
                      </div>
                      {(cfg?.salesNote || item.salesAdminRequestNote) && (
                        <div className="text-blue-900">
                          <span className="font-semibold">Sales Note: </span>
                          {cfg?.salesNote || item.salesAdminRequestNote}
                        </div>
                      )}
                    </div>

                    {/* Step A & Step B Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Step A: Base Selling Price (Exclude PPN) */}
                      <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-800">
                            Step A — Base Selling Price (Excl. PPN)
                          </div>
                          <span className="text-[10px] font-mono text-slate-500">
                            COGS: {formatIdr(item.cogsIdr)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Margin (%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={draft.marginPercent}
                              onChange={(e) =>
                                handleDraftMarginPctChange(
                                  item,
                                  Number.parseFloat(e.target.value),
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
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
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-600 font-medium">
                              Unit Selling Price (Excl. PPN):
                            </span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {formatIdr(row.unitSellingPriceExclPpn)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>
                              COGS + Margin × {item.quantity} unit{item.quantity === 1 ? '' : 's'}
                            </span>
                            <span className="font-mono font-medium text-slate-800 tabular-nums">
                              {formatIdr(row.itemsLineTotal)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Step B: Warehouse Shipping Calculation */}
                      <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                            <Truck className="w-3.5 h-3.5 text-slate-600" />
                            <span>Step B — Warehouse Shipping Calculation</span>
                          </div>
                          {!isWarehouse && (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md bg-emerald-50 text-emerald-800 border-emerald-200">
                              Dropship / Non-Physical (No Extra Shipping)
                            </span>
                          )}
                        </div>

                        {!isWarehouse ? (
                          <div className="flex items-center justify-between py-3 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
                            <span>
                              {item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
                                ? 'Software / Non-Physical item requires no warehouse freight.'
                                : 'Direct Dropship item includes vendor delivery in Unit COGS.'}
                            </span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0 ml-3">
                              Rp 0
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                              <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[10px] text-slate-500 block">
                                  Dimensions (L×W×H)
                                </span>
                                <span className="font-mono font-medium text-slate-800 tabular-nums">
                                  {item.lengthCm}×{item.widthCm}×{item.heightCm} cm
                                </span>
                              </div>
                              <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[10px] text-slate-500 block">
                                  Actual Weight (kg)
                                </span>
                                <span className="font-mono font-medium text-slate-800 tabular-nums">
                                  {item.weightKg.toFixed(2)} kg
                                </span>
                              </div>
                              <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[10px] text-slate-500 block">
                                  Volumetric ((L×W×H)/6000)
                                </span>
                                <span className="font-mono font-medium text-slate-800 tabular-nums">
                                  {row.volumetricWeightUnit.toFixed(2)} kg
                                </span>
                              </div>
                              <div className="bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[10px] text-sky-700 block">
                                  Total Chargeable (×{item.quantity})
                                </span>
                                <span className="font-mono font-bold text-sky-900 tabular-nums">
                                  {row.chargeableWeightTotal.toFixed(2)} kg
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <label className="block text-[11px] font-medium text-slate-600">
                                    Shipping Rate per kg (IDR)
                                  </label>
                                  <label className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 cursor-pointer">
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
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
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
                                    className="w-full rounded-lg border border-blue-400 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                                  />
                                ) : (
                                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 flex items-center justify-between">
                                    <span className="text-[11px] text-slate-500 tabular-nums">
                                      {row.chargeableWeightTotal.toFixed(2)} kg ×{' '}
                                      {formatIdr(draft.shippingRatePerKgIdr)}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900 text-xs tabular-nums">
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
                      <span className="text-slate-500 font-mono">
                        ({formatIdr(row.unitSellingPriceExclPpn)} Unit Sell × {item.quantity}) +{' '}
                        {formatIdr(row.itemShippingCost)} Shipping
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-medium">
                          Line Subtotal (Excl. PPN):
                        </span>
                        <span className="text-sm font-mono font-bold text-blue-700 tabular-nums">
                          {formatIdr(row.finalLineTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Step D: Quotation Tax (PPN) & Grand Total Summary */}
            <div className="pt-5 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Step D — Quotation Tax (PPN / VAT) Configuration
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Default 11% PPN applied on Total Subtotal (Excl. PPN). Set 0% for tax-exempt customers.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-36">
                    <label
                      htmlFor="builder-ppn-rate"
                      className="block text-[11px] font-medium text-slate-600 mb-1"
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
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                      Items Base:{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatIdr(itemsSellingSubtotal)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      Shipping Total:{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatIdr(totalShippingCost)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Total Subtotal (Exclude PPN)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatIdr(combinedSubtotalExclPpn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      PPN ({normalizedPpnRate}%{normalizedPpnRate === 0 ? ' — Tax-Exempt' : ''})
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatIdr(ppnAmount)}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-sm font-display font-bold text-slate-900">
                      Grand Total Quotation (Include PPN)
                    </span>
                    <span className="text-xl font-mono font-bold text-blue-700 tabular-nums">
                      {formatIdr(grandTotalInclPpn)}
                    </span>
                  </div>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={handlePublishAndDownload}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shadow-sm"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Generate & Publish Quotation PDF</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Completed Quotations History */}
      {completedBatches.length > 0 && (
        <section
          ref={completedBuilderRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900">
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
                <div>
                  <span className="font-mono font-semibold text-blue-700">
                    {batch.quotationNumber}
                  </span>
                  <span className="text-slate-500 ml-2">
                    · {rfq.rfqNumber} · {rfq.customerName} · {formatCompactTimestamp(batch.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatIdr(batch.totalIdr)}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadQuotationPdf(rfq, batch, users)}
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
