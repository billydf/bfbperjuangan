import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  Paperclip,
  Send,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import {
  AppUser,
  Customer,
  ProductCategoryConfig,
  QuotationBatch,
  QuotationRequestItemConfig,
  RFQ,
  RfqAttachment,
  RfqItem,
} from '../types/rfq';
import {
  calculateCofPercent,
  calculateRfqTotalCogs,
  computeLinePricing,
  formatCompactTimestamp,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  formatNameWithInactive,
  getEditWindowInfo,
  getMinMarginPercent,
  isItemDropshipOrNonPhysical,
  isItemPricedByProduct,
  rfqNeedsReassignment,
  rfqNeedsShippingCalculation,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { QuotationBatchExtraMeta, QuotationPreviewModal } from './QuotationPreviewModal';
import { ReferenceImageLink } from './ReferenceImageModal';
import { SalesEditRfqModal } from './SalesEditRfqModal';
import { SalesRequestQuotationModal } from './SalesRequestQuotationModal';
import { ItemStatusBadge, RevisionBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface SalesRfqModalProps {
  rfq: RFQ;
  users: AppUser[];
  customers?: Customer[];
  categoryConfigs: ProductCategoryConfig[];
  onClose: () => void;
  onSaveEditedRfq: (
    rfqId: string,
    updatedTitle: string,
    nextItems: RfqItem[],
    headerRefImage?: { referenceImageName?: string; referenceImageUrl?: string },
  ) => void;
  onSubmitQuotationRequest: (payload: {
    rfqId: string;
    selectedItemIds: string[];
    itemConfigs: QuotationRequestItemConfig[];
    assignmentMode: 'DIRECT' | 'BROADCAST';
    assignedSalesAdminId?: string;
    includeTaxPpn: boolean;
    quotationNumber: string;
    batchNumber: number;
  }) => void;
  onGenerateBatchQuotation: (
    rfqId: string,
    selectedItemIds: string[],
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    quotationNumber: string,
    batchNumber: number,
    extraMeta?: QuotationBatchExtraMeta,
  ) => void;
  onUpdateExistingBatch: (
    rfqId: string,
    batchId: string,
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    extraMeta?: QuotationBatchExtraMeta,
  ) => void;
  onDropUnquotedItems: (rfqId: string) => void;
  onSendRevisionToProduct: (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionSummary: string,
  ) => void;
  onSaveQuotationMarginNegotiation: (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionNote: string,
  ) => void;
  onSendReNegotiationToProduct: (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionSummary: string,
  ) => void;
  onRepeatOrderRfq: (rfq: RFQ) => void;
  onMarkOutcome: (rfqId: string, outcome: 'Win' | 'Loss', reason: string) => void;
}

export function SalesRfqModal({
  rfq,
  users,
  customers = INITIAL_CUSTOMERS,
  categoryConfigs,
  onClose,
  onSaveEditedRfq,
  onSubmitQuotationRequest,
  onGenerateBatchQuotation,
  onUpdateExistingBatch,
  onDropUnquotedItems,
  onSendRevisionToProduct,
  onSaveQuotationMarginNegotiation,
  onSendReNegotiationToProduct,
  onRepeatOrderRfq,
  onMarkOutcome,
}: SalesRfqModalProps) {
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [showBuilderModal, setShowBuilderModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [activeBatchToView, setActiveBatchToView] = useState<QuotationBatch | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Revision / Negotiation state
  const [editableItems, setEditableItems] = useState<RfqItem[]>(() =>
    rfq.items.map((item) => ({ ...item })),
  );
  const [revisionSummary, setRevisionSummary] = useState(rfq.revisionSummary ?? '');
  const [revisionError, setRevisionError] = useState('');
  const [negotiationSuccessMsg, setNegotiationSuccessMsg] = useState('');

  useEffect(() => {
    setEditableItems(rfq.items.map((item) => ({ ...item })));
    setRevisionSummary(rfq.revisionSummary ?? '');
  }, [rfq]);

  // Win / Loss state
  const [outcomeMode, setOutcomeMode] = useState<'Win' | 'Loss' | null>(null);
  const [outcomeReason, setOutcomeReason] = useState(rfq.winLossReason ?? '');

  const matchedCustomer = customers.find(
    (c) =>
      c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
      c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
  );
  const effectiveTopDays =
    rfq.topDays !== null && rfq.topDays !== undefined
      ? Number(rfq.topDays)
      : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
      ? Number(matchedCustomer.topDays)
      : 0;
  const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';
  const editWindow = getEditWindowInfo(rfq.createdAt, rfq.status, nowMs);
  const activeRequests = (rfq.quotationRequests ?? []).filter((q) => q.status !== 'Completed');
  const activeRequestedItemIds = new Set(activeRequests.flatMap((q) => q.itemIds));
  const hasReadyUnquotedItem = rfq.items.some(
    (i) =>
      i.pricingStatus === 'Priced' &&
      isItemPricedByProduct(i) &&
      !activeRequestedItemIds.has(i.id),
  );
  const hasUnquotedItems = rfq.items.some((i) => i.pricingStatus !== 'Quoted');
  const hasQuotedItems = rfq.items.some((i) => i.pricingStatus === 'Quoted');
  const isDropshipOnlyReady =
    hasReadyUnquotedItem &&
    !rfqNeedsShippingCalculation(rfq.items.filter((i) => i.pricingStatus === 'Priced'));
  const isNegotiationPhase =
    rfq.status === 'Quotation Ready / On-Going Negotiation' ||
    rfq.status === 'On-Going Negotiation' ||
    rfq.status === 'On-Going Negotiation (Partial)';

  const latestBatch =
    rfq.quotations.length > 0 ? rfq.quotations[rfq.quotations.length - 1] : null;
  const totalCogs = calculateRfqTotalCogs(rfq);

  // Detect changes in negotiation inputs (Margin % vs Qty / Target COGS)
  const negotiationDiff = useMemo(() => {
    const origMap = new Map(rfq.items.map((i) => [i.id, i]));
    let hasQtyChange = false;
    let hasCogsChange = false;
    let hasMarginChange = false;
    let hasManualFlag = false;

    for (const item of editableItems) {
      const orig = origMap.get(item.id);
      if (!orig) continue;
      if (item.quantity !== orig.quantity) hasQtyChange = true;
      if ((item.cogsIdr || 0) !== (orig.cogsIdr || 0)) hasCogsChange = true;
      const origMargin =
        orig.markupPercent ?? orig.requestedMarginPercent ?? getMinMarginPercent(orig.category);
      const currMargin =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      if (Math.abs(currMargin - origMargin) > 0.001) hasMarginChange = true;
      if (item.revisionRequested) hasManualFlag = true;
    }

    const requiresProductReview = hasQtyChange || hasCogsChange || hasManualFlag;
    return {
      hasQtyChange,
      hasCogsChange,
      hasMarginChange,
      hasManualFlag,
      requiresProductReview,
    };
  }, [editableItems, rfq.items]);

  // Live recalculated quotation preview for negotiation mode
  const liveNegotiationPreview = useMemo(() => {
    let itemsSell = 0;
    let totalShip = 0;
    let totalMargin = 0;
    let totalCof = 0;

    for (const item of editableItems) {
      if (!isItemPricedByProduct(item)) continue;
      const marginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const cofPct = calculateCofPercent(effectiveTopDays, item.category);
      const ship = isItemDropshipOrNonPhysical(item)
        ? 0
        : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
      const breakdown = computeLinePricing({
        cogsIdr: item.cogsIdr || 0,
        quantity: item.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: ship,
      });
      itemsSell += breakdown.itemSellingSubtotal;
      totalShip += ship;
      totalMargin += breakdown.marginAmount;
      totalCof += breakdown.cofAmount;
    }

    const otherCost = Math.max(0, Math.round(rfq.otherCostIdr || 0));
    const subtotalExclPpn = itemsSell;
    const includePpn =
      typeof latestBatch?.includeTaxPpn === 'boolean'
        ? latestBatch.includeTaxPpn
        : rfq.includeTaxPpn ?? true;
    const rawBatchPpnRate = Number(latestBatch?.ppn_rate ?? latestBatch?.ppnRate ?? 0);
    const ppnRate = includePpn ? (rawBatchPpnRate > 0 ? rawBatchPpnRate : 11) : 0;
    const ppnAmount = includePpn ? Math.round(subtotalExclPpn * (ppnRate / 100)) : 0;
    const grandTotal = subtotalExclPpn + ppnAmount + totalShip + otherCost;

    return {
      itemsSell,
      totalShip,
      otherCost,
      totalMargin,
      totalCof,
      subtotalExclPpn,
      includePpn,
      ppnRate,
      ppnAmount,
      grandTotal,
    };
  }, [editableItems, effectiveTopDays, rfq.otherCostIdr, rfq.includeTaxPpn, latestBatch]);

  const handleToggleItemRevision = (itemId: string, checked: boolean) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, revisionRequested: checked } : i)),
    );
    setNegotiationSuccessMsg('');
  };

  const handleItemQtyChange = (itemId: string, qty: number) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, quantity: Math.max(1, qty || 1) } : i)),
    );
    setRevisionError('');
    setNegotiationSuccessMsg('');
  };

  const handleItemTargetCogsChange = (itemId: string, cogsVal: number) => {
    const safeCogs = Math.max(0, Math.round(cogsVal) || 0);
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, cogsIdr: safeCogs } : i)),
    );
    setRevisionError('');
    setNegotiationSuccessMsg('');
  };

  const handleItemMarginPctChange = (itemId: string, pctVal: number) => {
    const safePct = Number.isFinite(pctVal) ? roundMarginPercent(pctVal) : 0;
    setEditableItems((prev) =>
      prev.map((i) => {
        if (i.id !== itemId) return i;
        const cofPct = calculateCofPercent(effectiveTopDays, i.category);
        const ship = isItemDropshipOrNonPhysical(i)
          ? 0
          : i.shippingCostTotalIdr ?? i.shipping_cost ?? 0;
        const breakdown = computeLinePricing({
          cogsIdr: i.cogsIdr || 0,
          quantity: i.quantity || 1,
          marginPercent: safePct,
          cofPercent: cofPct,
          shippingCostIdr: ship,
        });
        return {
          ...i,
          markupPercent: safePct,
          requestedMarginPercent: safePct,
          targetMarginAmountIdr: Math.round((i.cogsIdr || 0) * (safePct / 100)),
          marginAmountIdr: breakdown.marginAmount,
          cofPercent: cofPct,
          cofAmountIdr: breakdown.cofAmount,
          sellingPriceIdr: breakdown.unitSellingPrice,
          finalLineTotalIdr: breakdown.lineTotalWithShipping,
        };
      }),
    );
    setRevisionError('');
    setNegotiationSuccessMsg('');
  };

  const handleToggleExceptionFlag = (itemId: string, checked: boolean) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, marginBelowMinimum: checked } : i)),
    );
    setRevisionError('');
  };

  const handleItemRevisionNote = (itemId: string, note: string) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, revisionNote: note } : i)),
    );
  };

  const handleOpenRequestQuotation = () => {
    setShowRequestModal(true);
  };

  const handleOpenDirectBuilderModal = () => {
    setActiveBatchToView(null);
    setShowBuilderModal(true);
  };

  const handleOpenExistingBatch = (batch: QuotationBatch) => {
    setActiveBatchToView(batch);
    setShowBuilderModal(true);
  };

  const handleSaveMarginOnlyNegotiation = () => {
    setRevisionError('');
    setNegotiationSuccessMsg('');

    for (const item of editableItems) {
      const minMargin = getMinMarginPercent(item.category);
      const currMargin =
        item.markupPercent ?? item.requestedMarginPercent ?? minMargin;
      if (currMargin < minMargin && !item.marginBelowMinimum) {
        setRevisionError(
          `Item "${item.title}" margin (${currMargin}%) is below the ${item.category} minimum (${minMargin}%). Raise margin or check "Flag Exception".`,
        );
        return;
      }
    }

    onSaveQuotationMarginNegotiation(rfq.id, editableItems, revisionSummary.trim());
    setNegotiationSuccessMsg(
      'Margin updated and quotation totals recalculated without Product PIC re-approval.',
    );
  };

  const handleSubmitReNegotiation = () => {
    setRevisionError('');
    setNegotiationSuccessMsg('');

    if (
      !negotiationDiff.requiresProductReview &&
      !negotiationDiff.hasMarginChange &&
      !revisionSummary.trim()
    ) {
      setRevisionError(
        'Modify Quantity, Target COGS, Margin %, or enter a negotiation note before sending to Product PIC.',
      );
      return;
    }

    if (
      negotiationDiff.hasQtyChange ||
      negotiationDiff.hasCogsChange ||
      negotiationDiff.hasMarginChange
    ) {
      onSendReNegotiationToProduct(rfq.id, editableItems, revisionSummary.trim());
    } else {
      onSendRevisionToProduct(rfq.id, editableItems, revisionSummary.trim());
    }
    onClose();
  };

  const handleConfirmOutcome = (outcome: 'Win' | 'Loss') => {
    onMarkOutcome(rfq.id, outcome, outcomeReason.trim());
    onClose();
  };

  const handleOpenAttachment = (att: RfqAttachment) => {
    if (att.dataUrl) {
      const link = document.createElement('a');
      link.href = att.dataUrl;
      link.download = att.name;
      link.click();
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/50 flex justify-end">
        <div className="bg-white w-full max-w-4xl h-full flex flex-col border-l border-slate-200 shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                  {rfq.rfqNumber}
                </span>
                <RevisionBadge
                  revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                />
                <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
                <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-white text-slate-700 border-slate-200 whitespace-nowrap">
                  TOP {effectiveTopDays} Days
                </span>
                {(rfq.revisionNumber ?? rfq.negotiationRound ?? 0) > 0 && (
                  <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-orange-50 text-orange-800 border-orange-200 whitespace-nowrap">
                    Re-Negotiation Round #{rfq.revisionNumber ?? rfq.negotiationRound}
                  </span>
                )}
                {rfq.parentRfqId && (
                  <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-indigo-50 text-indigo-700 border-indigo-200 whitespace-nowrap">
                    Repeat of <span className="font-mono ml-1">{rfq.parentRfqId}</span>
                  </span>
                )}
                {!isClosed && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap ${
                      editWindow.isEditable
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{editWindow.label}</span>
                  </span>
                )}
              </div>
              <h2 className="text-xl font-bold text-slate-900 mt-1 break-words">{rfq.title}</h2>
              <div className="text-xs text-slate-500 mt-1">
                {rfq.customerName} (<span className="font-mono">{rfq.customerId}</span>) · Created{' '}
                {formatDisplayDate(rfq.createdDate)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(rfq.quotations.length > 0 || isClosed) && (
                <button
                  type="button"
                  onClick={() => {
                    onRepeatOrderRfq(rfq);
                    onClose();
                  }}
                  title="Duplicate this RFQ with a new RFQ number for Repeat Order"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Repeat Order</span>
                </button>
              )}
              {!isClosed && (
                <button
                  type="button"
                  disabled={!editWindow.isEditable}
                  onClick={() => setShowEditModal(true)}
                  title={editWindow.label}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit RFQ</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close RFQ details"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Customer & Totals Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">Customer PIC</div>
                <div
                  className="text-sm font-medium text-slate-900 mt-0.5 break-all"
                  title={rfq.customerPicEmail}
                >
                  {rfq.customerPicEmail}
                </div>
                <div className="text-xs text-slate-600 mt-1 break-words">{rfq.customerAddress}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">Sales Owner</div>
                <div className="text-sm font-medium text-slate-900 mt-0.5 break-words">
                  {formatNameWithInactive(rfq.salesName, users, {
                    id: rfq.salesId,
                    email: rfq.salesEmail,
                  })}
                </div>
                <div
                  className="text-xs text-slate-500 mt-0.5 break-all"
                  title={rfq.salesEmail}
                >
                  {rfq.salesEmail}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">Priced COGS (IDR)</div>
                {totalCogs > 0 ? (
                  <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
                    {formatIdr(totalCogs)}
                  </div>
                ) : (
                  <div className="text-sm font-medium text-slate-500 mt-0.5">
                    Pending PIC Pricing
                  </div>
                )}
                {(rfq.otherCostIdr ?? 0) > 0 && (
                  <div className="text-xs text-slate-600 mt-1 tabular-nums">
                    Biaya Lain-Lain: {formatIdr(rfq.otherCostIdr || 0)}
                    {rfq.otherCostDescription ? ` (${rfq.otherCostDescription})` : ''}
                  </div>
                )}
                {rfq.winLossReason && (
                  <div className="text-xs text-slate-600 mt-1 break-words">
                    Outcome Note: {rfq.winLossReason}
                  </div>
                )}
              </div>
              {rfq.referenceImageName && rfq.referenceImageUrl && (
                <div className="sm:col-span-2 pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2 min-w-0">
                  <ReferenceImageLink
                    prefix="RFQ Reference Image:"
                    imageName={rfq.referenceImageName}
                    imageUrl={rfq.referenceImageUrl}
                    contextLabel={`${rfq.rfqNumber} · ${rfq.title}`}
                  />
                </div>
              )}
            </div>

            {/* Active Sales Admin Quotation Requests */}
            {activeRequests.length > 0 && (
              <div className="border border-violet-200 rounded-xl p-4 space-y-2.5 bg-violet-50/40">
                <div className="flex items-center gap-2 text-base font-semibold text-violet-950">
                  <Users className="w-4 h-4 text-violet-700 shrink-0" />
                  <span>Sales Admin Quotation Queue ({activeRequests.length})</span>
                </div>
                <div className="space-y-2">
                  {activeRequests.map((req) => (
                    <div
                      key={req.id}
                      className="bg-white border border-violet-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-violet-800 tabular-nums">
                          {req.quotationNumber}
                        </span>
                        <RevisionBadge
                          revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                          compact
                        />
                        <span className="text-slate-600">
                          · {req.itemIds.length} item{req.itemIds.length === 1 ? '' : 's'} ·{' '}
                          {req.assignmentMode === 'BROADCAST'
                            ? req.claimedBySalesAdminName
                              ? `Broadcast (Claimed by ${formatNameWithInactive(
                                  req.claimedBySalesAdminName,
                                  users,
                                  { id: req.claimedBySalesAdminId },
                                )})`
                              : 'Broadcast Pool (Waiting First Sales Admin to Accept)'
                            : `Assigned to ${formatNameWithInactive(
                                req.assignedSalesAdminName || '',
                                users,
                                { id: req.assignedSalesAdminId },
                              )}`}
                        </span>
                      </div>
                      <StatusBadge status={req.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rfqNeedsReassignment(rfq, users) && (
              <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-4 py-3 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Needs Reassignment:</span> One or more assigned
                  colleagues on this active RFQ have been deactivated. Historical names remain
                  preserved below for audit traceability.
                </div>
              </div>
            )}

            {/* Generated Quotation Batches */}
            {rfq.quotations.length > 0 && (
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-800">
                    Generated Quotation Batches ({rfq.quotations.length})
                  </h3>
                  {(rfq.status === 'On-Going Negotiation (Partial)' ||
                    rfq.status === 'Quotation Ready / On-Going Negotiation') &&
                    hasUnquotedItems && (
                      <span className="text-xs text-amber-700 font-medium">
                        Partial batch sent · Remaining item(s) still open
                      </span>
                    )}
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {rfq.quotations.map((batch) => (
                    <div
                      key={batch.id}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 text-xs"
                    >
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-blue-700 tabular-nums">
                          {batch.quotationNumber}
                        </span>
                        <RevisionBadge
                          revisionNumber={
                            rfq.revisionNumber ?? rfq.negotiationRound ?? batch.revisionNumber
                          }
                          compact
                        />
                        <span className="text-slate-500 tabular-nums">
                          · {batch.itemIds.length} item{batch.itemIds.length === 1 ? '' : 's'} ·{' '}
                          {formatCompactTimestamp(batch.createdAt)}
                          {batch.salesAdminName ? ` · Sales Admin: ${batch.salesAdminName}` : ''}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 tabular-nums mr-1">
                          {formatIdr(batch.totalIdr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => downloadQuotationPdf(rfq, batch, users, customers)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Quotation PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenExistingBatch(batch)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Preview</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Line Items Detail */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-800">
                  Requested Line Items &amp; Product Pricing
                </h3>
                {isNegotiationPhase && (
                  <span className="text-xs text-amber-700 font-medium inline-flex items-center gap-1">
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Edit Margin % directly (no PIC re-approval) or modify Qty / Target COGS (sends to Product PIC)
                    </span>
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {editableItems.map((item, idx) => {
                  const origItem = rfq.items.find((o) => o.id === item.id);
                  const minMargin = getMinMarginPercent(item.category);
                  const currMargin =
                    item.markupPercent ?? item.requestedMarginPercent ?? minMargin;
                  const cofPct = calculateCofPercent(effectiveTopDays, item.category);
                  const shipCost = isItemDropshipOrNonPhysical(item)
                    ? 0
                    : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
                  const lineCalc = computeLinePricing({
                    cogsIdr: item.cogsIdr || 0,
                    quantity: item.quantity || 1,
                    marginPercent: currMargin,
                    cofPercent: cofPct,
                    shippingCostIdr: shipCost,
                  });
                  const qtyChanged = origItem ? item.quantity !== origItem.quantity : false;
                  const cogsChanged = origItem
                    ? (item.cogsIdr || 0) !== (origItem.cogsIdr || 0)
                    : false;

                  return (
                    <div
                      key={item.id}
                      className={`border rounded-xl p-4 space-y-3 ${
                        item.revisionRequested || qtyChanged || cogsChanged
                          ? 'border-orange-300 bg-orange-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-semibold text-slate-700 tabular-nums">
                              #{idx + 1}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-800">{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              PIC:{' '}
                              {formatNameWithInactive(item.assignedPicName, users, {
                                id: item.assignedPicId,
                              })}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Est. Quote: {formatDisplayDate(item.estimatedQuotationDate)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                            <ItemStatusBadge
                              status={item.pricingStatus}
                              quotedBatchNumber={item.quotedBatchNumber}
                            />
                            {(item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted') && (
                              <ShippingTypeBadge
                                shippingType={item.shippingType}
                                isNonPhysical={item.isNonPhysical}
                              />
                            )}
                            {item.qtyModifiedReverify && (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-orange-50 text-orange-800 border-orange-200">
                                Re-Negotiation Review
                              </span>
                            )}
                          </div>
                          {item.originalItemName && item.originalItemName !== item.title && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              Requested as: {item.originalItemName}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs text-slate-500">Quantity</div>
                          {isNegotiationPhase ? (
                            <input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={(e) =>
                                handleItemQtyChange(item.id, Number.parseInt(e.target.value, 10))
                              }
                              className="mt-0.5 w-20 text-right rounded border border-slate-300 bg-white px-2 py-1 text-sm tabular-nums"
                            />
                          ) : (
                            <div className="text-sm font-medium text-slate-900 tabular-nums">
                              {item.quantity} unit{item.quantity === 1 ? '' : 's'}
                            </div>
                          )}
                        </div>
                      </div>

                      {item.referenceImageName && item.referenceImageUrl && (
                        <div className="pt-1 flex flex-wrap items-center gap-2 min-w-0">
                          <ReferenceImageLink
                            prefix="Reference Image:"
                            imageName={item.referenceImageName}
                            imageUrl={item.referenceImageUrl}
                            contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                          />
                        </div>
                      )}

                      {/* Product PIC Returned Pricing Data */}
                      {item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-sm">
                          <div className="min-w-0">
                            <span className="text-xs text-slate-500 block">Unit COGS (Excl. PPN)</span>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {formatIdr(item.cogsIdr)}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs text-slate-500 block">
                              Unit Sell / CoF ({cofPct}%)
                            </span>
                            <span className="font-medium text-slate-900 tabular-nums">
                              {formatIdr(lineCalc.unitSellingPrice)}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs text-slate-500 block">
                              Dimensions / Weight
                            </span>
                            <span className="text-slate-700 tabular-nums">
                              {item.isNonPhysical
                                ? 'Software / Non-Physical'
                                : `${item.lengthCm}×${item.widthCm}×${item.heightCm} cm · ${item.weightKg} kg`}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs text-slate-500 block">
                              Price Valid Until
                            </span>
                            <span className="text-slate-700 tabular-nums">
                              {formatDisplayDate(item.priceValidUntil)}
                            </span>
                          </div>

                          {item.productNotes && (
                            <div className="sm:col-span-2 lg:col-span-4 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 min-w-0">
                              <span className="font-medium text-slate-900">Product Notes: </span>
                              {item.productNotes}
                            </div>
                          )}

                          {item.attachments.length > 0 && (
                            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2 min-w-0">
                              {item.attachments.map((att) => (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() => handleOpenAttachment(att)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer max-w-full min-w-0"
                                >
                                  <Paperclip className="w-3 h-3 text-slate-500 shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                  <span className="text-slate-400 shrink-0">({formatFileSize(att.size)})</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : item.pricingStatus === 'Unable to Quote / Delayed' ? (
                        <div className="pt-2 border-t border-slate-100 text-xs text-rose-700">
                          Marked Unable to Quote / Delayed by {item.assignedPicName}
                          {item.delayedReason ? `: ${item.delayedReason}` : '.'}
                        </div>
                      ) : (
                        <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                          Waiting for Product PIC ({item.assignedPicName}) to submit COGS and specs.
                        </div>
                      )}

                      {/* Sales Negotiation Controls (Margin %, Target COGS, Revision Flag) */}
                      {isNegotiationPhase && (
                        <div className="pt-3 border-t border-slate-200 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-slate-50 border border-slate-200 rounded-lg p-3">
                            <div className="sm:col-span-4 min-w-0">
                              <label className="block text-xs font-medium text-slate-700 mb-1">
                                Margin (%) · Min {minMargin}%
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                value={currMargin}
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    handleItemMarginPctChange(
                                      item.id,
                                      stepMarginPercent(
                                        currMargin,
                                        e.key === 'ArrowUp' ? 0.1 : -0.1,
                                      ),
                                    );
                                  }
                                }}
                                onChange={(e) =>
                                  handleItemMarginPctChange(
                                    item.id,
                                    Number.parseFloat(e.target.value),
                                  )
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <div className="sm:col-span-4 min-w-0">
                              <label className="block text-xs font-medium text-slate-700 mb-1">
                                Target COGS / Unit (IDR)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step={50000}
                                value={item.cogsIdr || 0}
                                onChange={(e) =>
                                  handleItemTargetCogsChange(
                                    item.id,
                                    Number.parseFloat(e.target.value) || 0,
                                  )
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-500"
                              />
                            </div>
                            <div className="sm:col-span-4 text-right min-w-0">
                              <div className="text-xs text-slate-500">
                                Recalculated Line (Excl. PPN)
                              </div>
                              <div className="text-sm font-bold text-blue-700 tabular-nums">
                                {formatIdr(lineCalc.lineTotalWithShipping)}
                              </div>
                              {currMargin < minMargin && (
                                <label className="inline-flex items-center gap-1 mt-1 text-xs text-amber-800 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(item.marginBelowMinimum)}
                                    onChange={(e) =>
                                      handleToggleExceptionFlag(item.id, e.target.checked)
                                    }
                                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-600"
                                  />
                                  <span>Flag Exception</span>
                                </label>
                              )}
                            </div>
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.revisionRequested}
                              onChange={(e) =>
                                handleToggleItemRevision(item.id, e.target.checked)
                              }
                              className="rounded border-slate-300 text-orange-600 focus:ring-orange-600"
                            />
                            <span>Flag this item for Product PIC revision</span>
                          </label>
                          {(item.revisionRequested || qtyChanged || cogsChanged) && (
                            <input
                              type="text"
                              value={item.revisionNote}
                              onChange={(e) => handleItemRevisionNote(item.id, e.target.value)}
                              placeholder="e.g., Customer requested qty change or lower target COGS..."
                              className="w-full rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Edit / Negotiate Quotation Action Box */}
            {isNegotiationPhase && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <SlidersHorizontal className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Edit / Negotiate Quotation</span>
                    <RevisionBadge
                      revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                      compact
                    />
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-slate-900 tabular-nums">
                      Live Total (Incl. PPN {liveNegotiationPreview.ppnRate}%):{' '}
                      <span className="text-blue-700">
                        {formatIdr(liveNegotiationPreview.grandTotal)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      Product: {formatIdr(liveNegotiationPreview.subtotalExclPpn)} · PPN{' '}
                      {liveNegotiationPreview.ppnRate}%:{' '}
                      {formatIdr(liveNegotiationPreview.ppnAmount)} · Shipping:{' '}
                      {formatIdr(liveNegotiationPreview.totalShip)}
                      {liveNegotiationPreview.otherCost > 0
                        ? ` · Other: ${formatIdr(liveNegotiationPreview.otherCost)}`
                        : ''}
                    </div>
                  </div>
                </div>

                {negotiationDiff.requiresProductReview && (
                  <div className="flex items-start gap-2 text-xs text-orange-900 bg-orange-50 border border-orange-300 rounded-lg px-3.5 py-2.5">
                    <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Product PIC Re-Approval Required: </span>
                      Changing Quantity or Target COGS will return this RFQ to the Product PIC queue (Status: <span className="font-semibold">Re-Negotiation (Product Review)</span>) and notify the assigned Product PICs.
                    </div>
                  </div>
                )}

                {!negotiationDiff.requiresProductReview && negotiationDiff.hasMarginChange && (
                  <div className="flex items-start gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-lg px-3.5 py-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Margin-Only Update: </span>
                      Recalculates Quotation totals immediately without sending back to Product PIC.
                    </div>
                  </div>
                )}

                {revisionError && (
                  <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {revisionError}
                  </div>
                )}
                {negotiationSuccessMsg && (
                  <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    {negotiationSuccessMsg}
                  </div>
                )}

                <textarea
                  rows={2}
                  value={revisionSummary}
                  onChange={(e) => setRevisionSummary(e.target.value)}
                  placeholder="Optional negotiation summary or instructions for Product PIC..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!negotiationDiff.requiresProductReview && (
                    <button
                      type="button"
                      onClick={handleSaveMarginOnlyNegotiation}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Save Margin &amp; Recalculate Quotation</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSubmitReNegotiation}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {negotiationDiff.hasQtyChange ||
                      negotiationDiff.hasCogsChange ||
                      negotiationDiff.hasMarginChange
                        ? 'Send Re-Negotiation to Product PIC'
                        : 'Send Revision to Product'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Negotiation & Revision History Log */}
            {(rfq.revisionHistory?.length ?? 0) > 0 && (
              <div className="border border-orange-200 rounded-xl p-4 bg-orange-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-orange-950">
                    <Clock className="w-4 h-4 text-orange-600 shrink-0" />
                    <span>Revision &amp; Re-Negotiation History ({rfq.revisionHistory?.length})</span>
                  </div>
                  <RevisionBadge
                    revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                    compact
                  />
                </div>
                <div className="space-y-2.5">
                  {[...(rfq.revisionHistory ?? [])].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="bg-white border border-orange-200 rounded-lg px-3.5 py-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-100 border border-orange-300 font-mono font-semibold text-orange-900 text-[11px]">
                            {entry.revisionLabel || `Rev ${entry.revisionNumber}`}
                          </span>
                          {entry.quotationNumber && (
                            <span className="font-mono font-semibold text-blue-700 tabular-nums">
                              {entry.quotationNumber}
                            </span>
                          )}
                          <span className="text-slate-600">
                            by <span className="font-medium text-slate-900">{entry.requestedByName}</span>
                          </span>
                        </div>
                        <span className="text-slate-400 tabular-nums">
                          {formatCompactTimestamp(entry.timestamp)}
                        </span>
                      </div>
                      {entry.note && (
                        <div className="text-slate-700">
                          <span className="font-medium text-slate-900">Note:</span> {entry.note}
                        </div>
                      )}
                      {entry.changes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {entry.changes.map((chg) => (
                            <span
                              key={`${entry.id}-${chg.itemId}`}
                              className="inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded bg-orange-50 border border-orange-200 text-[11px] text-orange-900 tabular-nums"
                            >
                              <span className="font-semibold">{chg.itemTitle}:</span>
                              {chg.oldQty !== undefined && chg.newQty !== undefined && chg.oldQty !== chg.newQty && (
                                <span>
                                  Qty {chg.oldQty}&rarr;{chg.newQty}
                                </span>
                              )}
                              {chg.oldCogsIdr !== undefined &&
                                chg.newCogsIdr !== undefined &&
                                chg.oldCogsIdr !== chg.newCogsIdr && (
                                  <span>
                                    COGS {formatIdr(chg.oldCogsIdr)}&rarr;{formatIdr(chg.newCogsIdr)}
                                  </span>
                                )}
                              {chg.oldMarginPct !== undefined &&
                                chg.newMarginPct !== undefined &&
                                Math.abs(chg.oldMarginPct - chg.newMarginPct) > 0.001 && (
                                  <span>
                                    Margin {chg.oldMarginPct}%&rarr;{chg.newMarginPct}%
                                  </span>
                                )}
                              {chg.itemNote && <span>({chg.itemNote})</span>}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Final Win/Loss Outcome Form */}
            {isNegotiationPhase && outcomeMode && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Confirm Final RFQ Outcome: {outcomeMode}
                </div>
                <input
                  type="text"
                  value={outcomeReason}
                  onChange={(e) => setOutcomeReason(e.target.value)}
                  placeholder={
                    outcomeMode === 'Win'
                      ? 'Optional Win note (e.g., PO received, competitive SLA)...'
                      : 'Optional Loss reason (e.g., budget cut, competitor pricing)...'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOutcomeMode(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmOutcome(outcomeMode)}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer ${
                      outcomeMode === 'Win'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Confirm {outcomeMode}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              {rfq.status === 'Submitted' && 'Waiting for assigned Product PIC to accept RFQ.'}
              {rfq.status === 'Accepted' && 'Product PIC is preparing COGS pricing.'}
              {rfq.status === 'Partially Priced' &&
                'At least 1 item is priced. Submit a partial quotation request to Sales Admin anytime.'}
              {rfq.status === 'Priced / On Process' &&
                (isDropshipOnlyReady
                  ? 'All Dropship/Non-Physical items priced! Preview & Generate Quotation directly or route to Sales Admin.'
                  : 'All items priced. Request Quotation from Sales Admin for warehouse shipping calculation.')}
              {rfq.status === 'Waiting Sales Admin' &&
                'Waiting for Sales Admin acceptance & shipping/other cost calculation.'}
              {rfq.status === 'Quotation In Progress' &&
                'Sales Admin claimed this request and is finalizing margin, shipping, & other costs.'}
              {rfq.status === 'Quotation Ready / On-Going Negotiation' &&
                'Customer Quotation PDF is ready! Download PDF, negotiate margin/qty/COGS, or close Win/Loss.'}
              {rfq.status === 'On-Going Negotiation (Partial)' &&
                (hasReadyUnquotedItem
                  ? 'Remaining category pricing is now ready! Create an additional quotation batch or drop unquoted items.'
                  : 'Partial quotation sent. Waiting on remaining category or close/drop unquoted items.')}
              {rfq.status === 'On-Going Negotiation' &&
                'Download quotation PDF, negotiate margin/qty/COGS, or close as Win/Loss.'}
              {rfq.status === 'Re-Negotiation (Product Review)' &&
                'Re-negotiation sent to Product PIC. Waiting for revised COGS & confirmation.'}
              {isClosed && `Closed as ${rfq.status}. Use Repeat Order above to duplicate this RFQ.`}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {latestBatch && (
                <button
                  type="button"
                  onClick={() => downloadQuotationPdf(rfq, latestBatch, users, customers)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Quotation PDF</span>
                </button>
              )}

              {!isClosed && hasQuotedItems && hasUnquotedItems && (
                <button
                  type="button"
                  onClick={() => onDropUnquotedItems(rfq.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Close / Drop Unquoted Items</span>
                </button>
              )}

              {isNegotiationPhase && !outcomeMode && (
                <>
                  <button
                    type="button"
                    onClick={() => setOutcomeMode('Loss')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Mark Loss</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutcomeMode('Win')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Mark Win</span>
                  </button>
                </>
              )}

              {!isClosed && isDropshipOnlyReady && (
                <button
                  type="button"
                  onClick={handleOpenDirectBuilderModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Preview &amp; Generate Quotation</span>
                </button>
              )}

              {!isClosed && hasReadyUnquotedItem && (
                <button
                  type="button"
                  onClick={handleOpenRequestQuotation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {rfq.quotations.length > 0 || activeRequests.length > 0
                      ? 'Request Additional Quotation'
                      : 'Request Sales Admin Quotation'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {showEditModal && (
        <SalesEditRfqModal
          rfq={rfq}
          users={users}
          categoryConfigs={categoryConfigs}
          onClose={() => setShowEditModal(false)}
          onSaveEdit={(rfqId, updatedTitle, nextItems, headerRefImage) => {
            onSaveEditedRfq(rfqId, updatedTitle, nextItems, headerRefImage);
            setEditableItems(nextItems.map((i) => ({ ...i })));
          }}
        />
      )}

      {showRequestModal && (
        <SalesRequestQuotationModal
          rfq={rfq}
          users={users}
          onClose={() => setShowRequestModal(false)}
          onSubmitQuotationRequest={onSubmitQuotationRequest}
        />
      )}

      {showBuilderModal && (
        <QuotationPreviewModal
          rfq={rfq}
          existingBatch={activeBatchToView}
          users={users}
          customers={customers}
          onClose={() => {
            setShowBuilderModal(false);
            setActiveBatchToView(null);
          }}
          onGenerateBatchQuotation={(
            selectedItemIds,
            updatedItems,
            includeTaxPpn,
            quotationNumber,
            batchNumber,
            extraMeta,
          ) =>
            onGenerateBatchQuotation(
              rfq.id,
              selectedItemIds,
              updatedItems,
              includeTaxPpn,
              quotationNumber,
              batchNumber,
              extraMeta,
            )
          }
          onUpdateExistingBatch={(batchId, updatedItems, includeTaxPpn, extraMeta) =>
            onUpdateExistingBatch(rfq.id, batchId, updatedItems, includeTaxPpn, extraMeta)
          }
        />
      )}
    </>
  );
}

