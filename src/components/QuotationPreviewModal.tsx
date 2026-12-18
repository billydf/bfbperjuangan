import { useMemo, useState } from 'react';
import { CheckCircle2, FileDown, Loader2, X } from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import { AppUser, BrandingSettings, Customer, QuotationBatch, RFQ, RfqItem } from '../types/rfq';
import {
  calculateCofPercent,
  computeLinePricing,
  formatDisplayDate,
  formatIdr,
  generateBatchQuotationNumber,
  getMinMarginPercent,
  getTodayIsoDate,
  isItemDropshipOrNonPhysical,
  isItemPricedByProduct,
  isItemPricedForCustomerQuote,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { RevisionBadge } from './StatusBadge';

export interface QuotationBatchExtraMeta {
  otherCostIdr: number;
  otherCostDescription: string;
  cofTotalIdr: number;
  marginTotalIdr: number;
}

interface QuotationPreviewModalProps {
  rfq: RFQ;
  existingBatch?: QuotationBatch | null;
  users?: AppUser[];
  customers?: Customer[];
  brandingSettings?: BrandingSettings;
  onClose: () => void;
  onGenerateBatchQuotation: (
    selectedItemIds: string[],
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    quotationNumber: string,
    batchNumber: number,
    extraMeta?: QuotationBatchExtraMeta,
  ) => void;
  onUpdateExistingBatch?: (
    batchId: string,
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    extraMeta?: QuotationBatchExtraMeta,
  ) => void;
}

export function QuotationPreviewModal({
  rfq,
  existingBatch = null,
  users = [],
  customers = INITIAL_CUSTOMERS,
  brandingSettings,
  onClose,
  onGenerateBatchQuotation,
  onUpdateExistingBatch,
}: QuotationPreviewModalProps) {
  const isBuilderMode = !existingBatch;
  const nextBatchNumber = (rfq.quotations?.length ?? 0) + 1;
  const quotationNumber = existingBatch
    ? existingBatch.quotationNumber
    : generateBatchQuotationNumber(rfq.rfqNumber, nextBatchNumber);
  const matchedCustomer = (customers ?? []).find(
    (c) =>
      (c?.id ?? '').toLowerCase() === (rfq.customerId || '').toLowerCase() ||
      (c?.companyName ?? '').trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
  );
  const effectiveTopDays =
    rfq.topDays !== null && rfq.topDays !== undefined
      ? Number(rfq.topDays)
      : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
      ? Number(matchedCustomer.topDays)
      : 0;

  const [items, setItems] = useState<RfqItem[]>(() =>
    (rfq.items ?? []).map((item) => {
      const marginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const cofPct = calculateCofPercent(effectiveTopDays, item.category);
      const shipCost = isItemDropshipOrNonPhysical(item)
        ? 0
        : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
      const breakdown = computeLinePricing({
        cogsIdr: item.cogsIdr || 0,
        quantity: item.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: shipCost,
      });
      return {
        ...item,
        markupPercent: marginPct,
        cofPercent: cofPct,
        cofAmountIdr: breakdown.cofAmount,
        marginAmountIdr: breakdown.marginAmount,
        targetMarginAmountIdr:
          item.cogsIdr > 0 ? Math.round(item.cogsIdr * (marginPct / 100)) : 0,
        sellingPriceIdr:
          !isBuilderMode && item.sellingPriceIdr && item.sellingPriceIdr > 0
            ? item.sellingPriceIdr
            : breakdown.unitSellingPrice,
        finalLineTotalIdr:
          !isBuilderMode && item.finalLineTotalIdr && item.finalLineTotalIdr > 0
            ? item.finalLineTotalIdr
            : breakdown.lineTotalWithShipping,
      };
    }),
  );

  // In builder mode, items with pricingStatus === 'Priced' are checked by default.
  // Pending Pricing, Unable to Quote / Delayed, and already Quoted items are unchecked and disabled.
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (existingBatch) {
      const batchIdSet = new Set(existingBatch.itemIds ?? []);
      return (rfq.items ?? [])
        .filter((i) => batchIdSet.has(i.id) && isItemPricedForCustomerQuote(i))
        .map((i) => i.id);
    }
    return (rfq.items ?? [])
      .filter((i) => i?.pricingStatus === 'Priced' && isItemPricedByProduct(i))
      .map((i) => i.id);
  });

  const [includePpn, setIncludePpn] = useState<boolean>(() => {
    if (existingBatch) {
      if (typeof existingBatch.includeTaxPpn === 'boolean') {
        return existingBatch.includeTaxPpn;
      }
      const batchRate = Number(existingBatch.ppn_rate ?? existingBatch.ppnRate ?? 0);
      if (batchRate > 0) return true;
    }
    return rfq.includeTaxPpn ?? true;
  });
  const [otherCostIdr, setOtherCostIdr] = useState<number>(
    existingBatch?.otherCostIdr ?? rfq.otherCostIdr ?? 0,
  );
  const [otherCostDescription, setOtherCostDescription] = useState<string>(
    existingBatch?.otherCostDescription ?? rfq.otherCostDescription ?? '',
  );
  const [validationError, setValidationError] = useState('');
  const [generatedBatchInSession, setGeneratedBatchInSession] = useState(false);
  const [generatedNotice, setGeneratedNotice] = useState('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const handleToggleSelect = (itemId: string) => {
    setSelectedIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  };

  const handleMarkupChange = (itemId: string, markupPct: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const safeMarkup = Number.isFinite(markupPct) ? roundMarginPercent(markupPct) : 0;
        const cofPct = calculateCofPercent(effectiveTopDays, item.category);
        const shipCost = isItemDropshipOrNonPhysical(item)
          ? 0
          : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
        const breakdown = computeLinePricing({
          cogsIdr: item.cogsIdr || 0,
          quantity: item.quantity || 1,
          marginPercent: safeMarkup,
          cofPercent: cofPct,
          shippingCostIdr: shipCost,
        });
        return {
          ...item,
          markupPercent: safeMarkup,
          cofPercent: cofPct,
          cofAmountIdr: breakdown.cofAmount,
          marginAmountIdr: breakdown.marginAmount,
          targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (safeMarkup / 100)),
          sellingPriceIdr: breakdown.unitSellingPrice,
          finalLineTotalIdr: breakdown.lineTotalWithShipping,
        };
      }),
    );
  };

  const handleSellingPriceChange = (itemId: string, newUnitSell: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const safeSell = Math.max(0, Math.round(newUnitSell) || 0);
        const cofPct = calculateCofPercent(effectiveTopDays, item.category);
        const qty = Math.max(1, item.quantity || 1);
        const itemBaseTotal = (item.cogsIdr || 0) * qty;
        const cofAmount = Math.round(itemBaseTotal * (cofPct / 100));
        const itemSellingSubtotal = safeSell * qty;
        const marginAmount = Math.max(0, itemSellingSubtotal - itemBaseTotal - cofAmount);
        const computedMarkup =
          itemBaseTotal > 0 ? Number(((marginAmount / itemBaseTotal) * 100).toFixed(2)) : 0;
        const shipCost = isItemDropshipOrNonPhysical(item)
          ? 0
          : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
        return {
          ...item,
          sellingPriceIdr: safeSell,
          markupPercent: computedMarkup,
          cofPercent: cofPct,
          cofAmountIdr: cofAmount,
          marginAmountIdr: marginAmount,
          targetMarginAmountIdr: Math.round(marginAmount / qty),
          finalLineTotalIdr: itemSellingSubtotal + shipCost,
        };
      }),
    );
  };

  const selectedItems = useMemo(
    () =>
      items.filter((item) => {
        if (!selectedIds.includes(item.id)) return false;
        const qty = Math.max(1, item.quantity || 1);
        const cofPct = calculateCofPercent(effectiveTopDays, item.category);
        const marginPct = item.markupPercent ?? item.requestedMarginPercent ?? 0;
        const isDropship = isItemDropshipOrNonPhysical(item);
        const shipCost = isDropship ? 0 : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
        const breakdown = computeLinePricing({
          cogsIdr: item.cogsIdr || 0,
          quantity: qty,
          marginPercent: marginPct,
          cofPercent: cofPct,
          shippingCostIdr: shipCost,
        });
        const unitSell =
          item.sellingPriceIdr && item.sellingPriceIdr > 0
            ? item.sellingPriceIdr
            : breakdown.unitSellingPrice;
        const lineExclPpn = unitSell * qty;
        return isItemPricedForCustomerQuote(item, unitSell, lineExclPpn);
      }),
    [items, selectedIds, effectiveTopDays],
  );

  const effectiveSelectedIds = useMemo(
    () => selectedItems.map((item) => item.id),
    [selectedItems],
  );

  const isPartialBatch = selectedItems.length > 0 && selectedItems.length < items.length;

  const rawBatchPpnRate = Number(existingBatch?.ppn_rate ?? existingBatch?.ppnRate ?? 0);
  const activePpnRate = includePpn ? (rawBatchPpnRate > 0 ? rawBatchPpnRate : 11) : 0;

  const financials = useMemo(() => {
    let itemsSellingSubtotal = 0;
    let totalCogs = 0;
    let totalMargin = 0;
    let totalCof = 0;
    let totalShipping = 0;
    let hasWarehouseItem = false;

    for (const item of selectedItems) {
      const cogs = item.cogsIdr || 0;
      const qty = Math.max(1, item.quantity || 1);
      const marginPct = item.markupPercent ?? item.requestedMarginPercent ?? 0;
      const cofPct = calculateCofPercent(effectiveTopDays, item.category);
      const isDropship = isItemDropshipOrNonPhysical(item);
      if (!isDropship && item.shippingType === 'VIA_WAREHOUSE') {
        hasWarehouseItem = true;
      }
      const shipCost = isDropship ? 0 : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
      const breakdown = computeLinePricing({
        cogsIdr: cogs,
        quantity: qty,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: shipCost,
      });

      totalCogs += breakdown.itemBaseTotal;
      totalMargin += breakdown.marginAmount;
      totalCof += breakdown.cofAmount;
      itemsSellingSubtotal += breakdown.itemSellingSubtotal;
      totalShipping += shipCost;
    }

    const normalizedOtherCost = Math.max(0, Math.round(otherCostIdr || 0));
    const subtotalExclPpn = itemsSellingSubtotal;
    const ppnAmount = includePpn ? Math.round(subtotalExclPpn * (activePpnRate / 100)) : 0;
    const grandTotal = subtotalExclPpn + ppnAmount + totalShipping + normalizedOtherCost;

    return {
      itemsSellingSubtotal,
      totalCogs,
      totalMargin,
      totalCof,
      totalShipping,
      hasWarehouseItem,
      normalizedOtherCost,
      subtotalExclPpn,
      ppnAmount,
      grandTotal,
    };
  }, [selectedItems, effectiveTopDays, otherCostIdr, includePpn, activePpnRate]);

  const validityDates = selectedItems.map((i) => i.priceValidUntil).filter(Boolean).sort();
  const earliestValidity = validityDates[0] ?? '';

  const validateOtherCost = (): boolean => {
    setValidationError('');
    if (financials.normalizedOtherCost > 0 && !otherCostDescription.trim()) {
      setValidationError(
        'Please enter a description (Keterangan Biaya Lain-Lain) when Other Costs > Rp 0.',
      );
      return false;
    }
    return true;
  };

  const extraMeta: QuotationBatchExtraMeta = {
    otherCostIdr: financials.normalizedOtherCost,
    otherCostDescription:
      financials.normalizedOtherCost > 0 ? otherCostDescription.trim() : '',
    cofTotalIdr: financials.totalCof,
    marginTotalIdr: financials.totalMargin,
  };

  const handleGenerateAndSave = () => {
    if (effectiveSelectedIds.length === 0) return;
    if (!validateOtherCost()) return;

    if (existingBatch && onUpdateExistingBatch) {
      onUpdateExistingBatch(existingBatch.id, items, includePpn, extraMeta);
      setGeneratedNotice(`Updated ${quotationNumber}.`);
      return;
    }
    if (!generatedBatchInSession) {
      onGenerateBatchQuotation(
        effectiveSelectedIds,
        items,
        includePpn,
        quotationNumber,
        nextBatchNumber,
        extraMeta,
      );
      setGeneratedBatchInSession(true);
    }
    onClose();
  };

  const handleDownloadOfficialPdf = async () => {
    if (effectiveSelectedIds.length === 0) return;
    if (!validateOtherCost()) return;

    setIsDownloadingPdf(true);
    try {
      if (existingBatch && onUpdateExistingBatch) {
        onUpdateExistingBatch(existingBatch.id, items, includePpn, extraMeta);
      } else if (isBuilderMode && !generatedBatchInSession) {
        onGenerateBatchQuotation(
          effectiveSelectedIds,
          items,
          includePpn,
          quotationNumber,
          nextBatchNumber,
          extraMeta,
        );
        setGeneratedBatchInSession(true);
      }

      const rfqForPdf: RFQ = {
        ...rfq,
        topDays: effectiveTopDays,
        includeTaxPpn: includePpn,
        otherCostIdr: financials.normalizedOtherCost,
        otherCostDescription: extraMeta.otherCostDescription,
        items,
      };

      const resolvedRevisionNum =
        rfq.revisionNumber ?? rfq.negotiationRound ?? existingBatch?.revisionNumber ?? 0;

      const batchForPdf: QuotationBatch = existingBatch
        ? {
            ...existingBatch,
            includeTaxPpn: includePpn,
            ppnRate: activePpnRate,
            revisionNumber: resolvedRevisionNum,
            itemIds: effectiveSelectedIds,
            subtotalIdr: financials.subtotalExclPpn,
            shippingTotalIdr: financials.totalShipping,
            otherCostIdr: financials.normalizedOtherCost,
            otherCostDescription: extraMeta.otherCostDescription,
            cofTotalIdr: financials.totalCof,
            marginTotalIdr: financials.totalMargin,
            ppnIdr: financials.ppnAmount,
            totalIdr: financials.grandTotal,
            subtotal_excl_ppn: financials.subtotalExclPpn,
            ppn_rate: activePpnRate,
            ppn_amount: financials.ppnAmount,
            grand_total_incl_ppn: financials.grandTotal,
          }
        : {
            id: `quo-${Date.now()}`,
            quotationNumber,
            batchNumber: nextBatchNumber,
            revisionNumber: resolvedRevisionNum,
            createdAt: new Date().toISOString(),
            validUntil: earliestValidity || undefined,
            includeTaxPpn: includePpn,
            ppnRate: activePpnRate,
            itemIds: effectiveSelectedIds,
            subtotalIdr: financials.subtotalExclPpn,
            shippingTotalIdr: financials.totalShipping,
            otherCostIdr: financials.normalizedOtherCost,
            otherCostDescription: extraMeta.otherCostDescription,
            cofTotalIdr: financials.totalCof,
            marginTotalIdr: financials.totalMargin,
            ppnIdr: financials.ppnAmount,
            totalIdr: financials.grandTotal,
            subtotal_excl_ppn: financials.subtotalExclPpn,
            ppn_rate: activePpnRate,
            ppn_amount: financials.ppnAmount,
            grand_total_incl_ppn: financials.grandTotal,
          };

      await downloadQuotationPdf(rfqForPdf, batchForPdf, users, customers, brandingSettings);
      setGeneratedNotice(`Downloaded Official PDF (${quotationNumber}).`);
    } catch (err) {
      setValidationError(
        err instanceof Error ? `PDF export failed: ${err.message}` : 'Failed to generate Official PDF.',
      );
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-6 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl print-only-area">
        {/* Top Action Bar (Hidden in Print) */}
        <div className="px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-800">
                {isBuilderMode
                  ? `Quotation Builder — Batch ${nextBatchNumber}`
                  : `Quotation Preview — ${quotationNumber}`}
              </h3>
              <span className="font-mono text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-2.5 py-0.5 tabular-nums">
                {quotationNumber}
              </span>
              <RevisionBadge
                revisionNumber={
                  rfq.revisionNumber ?? rfq.negotiationRound ?? existingBatch?.revisionNumber
                }
              />
              <span className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-full px-2.5 py-0.5">
                TOP {effectiveTopDays} Days
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isBuilderMode
                ? 'Select priced items to include in this quotation batch. Selling prices incorporate Net Margin + CoF (TOP).'
                : `Review or reprint generated batch for ${rfq.customerName}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {generatedNotice && (
              <span className="text-xs font-medium text-emerald-700 mr-1">
                {generatedNotice}
              </span>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 mr-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includePpn}
                onChange={(e) => setIncludePpn(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Include PPN 11%</span>
            </label>
            <button
              type="button"
              onClick={handleGenerateAndSave}
              disabled={effectiveSelectedIds.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {isBuilderMode
                  ? `Generate Quotation (${effectiveSelectedIds.length} Item${effectiveSelectedIds.length === 1 ? '' : 's'})`
                  : 'Save Changes'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadOfficialPdf()}
              disabled={effectiveSelectedIds.length === 0 || isDownloadingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {isDownloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>{isDownloadingPdf ? 'Generating PDF...' : 'Download Official PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quotation builder"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-6 bg-white">
          {validationError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-2.5 text-xs no-print">
              {validationError}
            </div>
          )}

          {/* Builder Selection Matrix + Biaya Lain-Lain (Hidden in Print) */}
          {isBuilderMode && (
            <section className="border border-slate-200 rounded-xl overflow-hidden no-print">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-base font-semibold text-slate-800">
                    Step 1 — Select Ready Line Items &amp; Verify Pricing for{' '}
                    <span className="font-mono">{quotationNumber}</span>
                  </h4>
                  <p className="text-xs text-slate-500">
                    Formula: Selling Subtotal = (COGS × Qty) + Margin + CoF ({effectiveTopDays}d TOP).
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-700 tabular-nums shrink-0">
                  {effectiveSelectedIds.length} of {items.length} selected
                </span>
              </div>

              <div className="divide-y divide-slate-200">
                {items.map((item) => {
                  const hasProductPrice = isItemPricedByProduct(item);
                  const isReady = item.pricingStatus === 'Priced' && hasProductPrice;
                  const isAlreadyQuoted = item.pricingStatus === 'Quoted' && hasProductPrice;
                  const isExcludedNotReady = !isReady && !isAlreadyQuoted;
                  const isChecked = selectedIds.includes(item.id);
                  const cofPct = calculateCofPercent(effectiveTopDays, item.category);
                  const minMargin = getMinMarginPercent(item.category);
                  const isBelowMin = (item.markupPercent ?? 0) < minMargin;

                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3 flex flex-wrap items-center justify-between gap-4 ${
                        isExcludedNotReady || isAlreadyQuoted ? 'bg-slate-50/80' : 'bg-white'
                      }`}
                    >
                      <label
                        className={`flex items-start gap-3 flex-1 min-w-[220px] ${
                          isReady ? 'cursor-pointer' : 'cursor-not-allowed'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isReady}
                          onChange={() => handleToggleSelect(item.id)}
                          className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-600 disabled:opacity-50"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {item.title}
                            </span>
                            {isExcludedNotReady && (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                                Price Not Ready - Excluded from this Quotation
                              </span>
                            )}
                            {isAlreadyQuoted && (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200">
                                Already Quoted ({item.quotedBatchNumber})
                              </span>
                            )}
                            {isBelowMin && (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                                Below Min {minMargin}%
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {item.category} · PIC: {item.assignedPicName} · Qty: {item.quantity} · CoF:{' '}
                            <span className="font-semibold text-slate-700 tabular-nums">
                              {cofPct}%
                            </span>
                            {item.pricingStatus === 'Unable to Quote / Delayed' &&
                              item.delayedReason &&
                              ` · Reason: ${item.delayedReason}`}
                          </div>
                        </div>
                      </label>

                      {isReady ? (
                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="text-xs text-slate-500">COGS / unit</div>
                            <div className="text-sm font-medium text-slate-700 tabular-nums">
                              {formatIdr(item.cogsIdr)}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-500">Margin %</div>
                            <input
                              type="number"
                              min={0}
                              step="0.1"
                              disabled={!isChecked}
                              value={item.markupPercent ?? minMargin}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  handleMarkupChange(
                                    item.id,
                                    stepMarginPercent(
                                      item.markupPercent ?? minMargin,
                                      e.key === 'ArrowUp' ? 0.1 : -0.1,
                                    ),
                                  );
                                }
                              }}
                              onChange={(e) =>
                                handleMarkupChange(item.id, Number.parseFloat(e.target.value))
                              }
                              className="w-16 text-right rounded border border-slate-300 px-1.5 py-1 text-sm tabular-nums disabled:bg-slate-100"
                            />
                          </div>
                          <div>
                            <div className="text-xs text-slate-500">Unit Sell (Incl. CoF)</div>
                            <input
                              type="number"
                              min={0}
                              step={50000}
                              disabled={!isChecked}
                              value={item.sellingPriceIdr ?? 0}
                              onChange={(e) =>
                                handleSellingPriceChange(
                                  item.id,
                                  Number.parseFloat(e.target.value) || 0,
                                )
                              }
                              className="w-32 text-right rounded border border-slate-300 px-2 py-1 text-sm text-slate-900 tabular-nums disabled:bg-slate-100"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="text-sm font-medium text-slate-400 shrink-0 tabular-nums">
                          {isAlreadyQuoted ? formatIdr(item.sellingPriceIdr ?? 0) : 'COGS Pending'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Optional Other Costs (Biaya Lain-Lain) */}
              <div className="px-4 py-3.5 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-4 min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Biaya Lain-Lain / Other Costs (IDR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={50000}
                    value={otherCostIdr}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value);
                      setOtherCostIdr(Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0);
                      setValidationError('');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="sm:col-span-8 min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Keterangan Biaya Lain-Lain{' '}
                    {otherCostIdr > 0 ? (
                      <span className="text-rose-600">* (Required when Other Cost &gt; 0)</span>
                    ) : (
                      <span className="text-slate-400">(Optional)</span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={otherCostDescription}
                    onChange={(e) => {
                      setOtherCostDescription(e.target.value);
                      setValidationError('');
                    }}
                    placeholder="e.g., Special Packaging, Installation Service, Insurance..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Corporate Letterhead & Printable Document Preview */}
          {selectedItems.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Select at least one Priced line item above to preview and generate this quotation batch.
            </div>
          ) : (
            <div className="space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-200 pb-6">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                      BF
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xl tracking-tight text-slate-900">
                        BFBPerjuangan
                      </div>
                      <div className="text-xs text-slate-500">
                        PT BFBPerjuangan Teknologi Nusantara
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 mt-3 max-w-sm leading-relaxed">
                    Menara Enterprise Lt. 12, Jl. Jend. Gatot Subroto Kav. 21, Jakarta Selatan 12930
                    <br />
                    Commercial Desk: {rfq.salesEmail}
                  </p>
                </div>

                <div className="text-left sm:text-right space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-blue-600">
                    {isPartialBatch ? 'OFFICIAL QUOTATION (PARTIAL BATCH)' : 'OFFICIAL QUOTATION'}
                  </div>
                  <div className="flex flex-wrap items-center sm:justify-end gap-2">
                    <span className="text-lg font-mono font-bold text-slate-900 tabular-nums">
                      {quotationNumber}
                    </span>
                    <RevisionBadge
                      revisionNumber={
                        rfq.revisionNumber ?? rfq.negotiationRound ?? existingBatch?.revisionNumber
                      }
                    />
                  </div>
                  <div className="text-xs text-slate-600">
                    RFQ Reference: <span className="font-mono tabular-nums">{rfq.rfqNumber}</span>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    Issue Date:{' '}
                    <span className="font-medium text-slate-900">
                      {formatDisplayDate(getTodayIsoDate())}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Terms of Payment:{' '}
                    <span className="font-medium text-slate-900">
                      TOP {effectiveTopDays} Days
                    </span>
                  </div>
                  {earliestValidity && (
                    <div className="text-xs text-slate-600 tabular-nums">
                      Valid Until:{' '}
                      <span className="font-medium text-slate-900">
                        {formatDisplayDate(earliestValidity)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Customer & Project Block */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 bg-slate-50 border border-slate-200 rounded-xl p-5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-500 mb-1">Prepared For</div>
                  <div className="text-sm font-semibold text-slate-900">{rfq.customerName}</div>
                  <div className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
                    {rfq.customerAddress}
                  </div>
                  <div
                    className="text-xs text-slate-600 mt-1 break-all"
                    title={rfq.customerPicEmail}
                  >
                    Attention: <span className="font-medium">{rfq.customerPicEmail}</span>
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-500 mb-1">
                    Project &amp; Account PIC
                  </div>
                  <div className="text-sm font-semibold text-slate-900 break-words">{rfq.title}</div>
                  <div className="text-xs text-slate-600 mt-1 break-words">
                    Account Representative: {rfq.salesName}
                  </div>
                  <div
                    className="text-xs text-slate-600 mt-0.5 break-all"
                    title={rfq.salesEmail}
                  >
                    {rfq.salesEmail}
                  </div>
                </div>
              </div>

              {/* Pricing Line Items Table (Internal COGS / Margin / CoF hidden in Print) */}
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3 w-10">#</th>
                      <th className="py-2.5 px-3">Item Description &amp; Specification</th>
                      <th className="py-2.5 px-3 text-right w-16">Qty</th>
                      <th className="py-2.5 px-3 text-right w-32 no-print">Internal COGS</th>
                      <th className="py-2.5 px-3 text-right w-20 no-print">Margin %</th>
                      <th className="py-2.5 px-3 text-right w-20 no-print">CoF %</th>
                      <th className="py-2.5 px-3 text-right w-36">Unit Price (Excl. PPN)</th>
                      <th className="py-2.5 px-3 text-right w-32">Shipping</th>
                      <th className="py-2.5 px-3 text-right w-40">Line Total (Excl. PPN)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                    {selectedItems.map((item, idx) => {
                      const cofPct = calculateCofPercent(effectiveTopDays, item.category);
                      const marginPct = item.markupPercent ?? item.requestedMarginPercent ?? 0;
                      const isDropship = isItemDropshipOrNonPhysical(item);
                      const shipCost = isDropship
                        ? 0
                        : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
                      const breakdown = computeLinePricing({
                        cogsIdr: item.cogsIdr || 0,
                        quantity: item.quantity || 1,
                        marginPercent: marginPct,
                        cofPercent: cofPct,
                        shippingCostIdr: shipCost,
                      });
                      const unitSell = item.sellingPriceIdr || breakdown.unitSellingPrice;
                      const lineTotal =
                        item.finalLineTotalIdr && item.finalLineTotalIdr > 0
                          ? item.finalLineTotalIdr
                          : breakdown.lineTotalWithShipping;

                      return (
                        <tr key={item.id} className="align-top">
                          <td className="py-3 px-3 text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-medium text-slate-900">{item.title}</div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {item.category}
                              {item.isNonPhysical
                                ? ' · Digital / Non-Physical Delivery'
                                : ` · ${item.lengthCm}×${item.widthCm}×${item.heightCm} cm · ${item.weightKg} kg`}
                            </div>
                            {item.productNotes && (
                              <div className="text-xs text-slate-600 mt-1">
                                Note: {item.productNotes}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right text-slate-900 tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="py-3 px-3 text-right text-slate-500 tabular-nums no-print">
                            {formatIdr(item.cogsIdr)}
                          </td>
                          <td className="py-3 px-3 text-right no-print">
                            <input
                              type="number"
                              min={0}
                              step="0.1"
                              value={marginPct}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  handleMarkupChange(
                                    item.id,
                                    stepMarginPercent(
                                      marginPct,
                                      e.key === 'ArrowUp' ? 0.1 : -0.1,
                                    ),
                                  );
                                }
                              }}
                              onChange={(e) =>
                                handleMarkupChange(item.id, Number.parseFloat(e.target.value))
                              }
                              className="w-16 text-right rounded border border-slate-300 px-1.5 py-1 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </td>
                          <td className="py-3 px-3 text-right text-slate-600 tabular-nums no-print">
                            {cofPct}%
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            <span className="hidden print:inline font-medium text-slate-900">
                              {formatIdr(unitSell)}
                            </span>
                            <input
                              type="number"
                              min={0}
                              step={50000}
                              value={unitSell}
                              onChange={(e) =>
                                handleSellingPriceChange(
                                  item.id,
                                  Number.parseFloat(e.target.value) || 0,
                                )
                              }
                              className="w-32 text-right rounded border border-slate-300 px-2 py-1 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600 no-print"
                            />
                          </td>
                          <td className="py-3 px-3 text-right text-slate-700 tabular-nums">
                            {shipCost > 0
                              ? formatIdr(shipCost)
                              : item.isDropship || item.shippingType === 'DIRECT_DROPSHIP'
                              ? 'Rp 0 - Dropship'
                              : 'Rp 0'}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums">
                            {formatIdr(lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totals & Internal Margin/CoF Breakdown */}
              <div className="flex flex-col lg:flex-row justify-between gap-6 items-start">
                <div className="text-xs text-slate-600 space-y-1.5 max-w-md min-w-0">
                  <div className="font-semibold text-slate-900">Commercial Terms &amp; Conditions</div>
                  <p>1. All prices quoted in Indonesian Rupiah (IDR).</p>
                  <p>
                    {activePpnRate > 0
                      ? `2. Product prices exclude PPN; ${activePpnRate}% PPN is applied strictly to the Product Subtotal (Ongkos Kirim already includes 1.1% Freight VAT).`
                      : '2. Prices exclude PPN (0% PPN / Tax-Exempt status applies as detailed above).'}
                  </p>
                  <p>3. Terms of Payment: TOP {effectiveTopDays} Days from invoice receipt.</p>
                  <p>4. Delivery schedule and warranty follow manufacturer SLA noted per line item.</p>
                  <p>
                    5. Purchase Order (PO) to be addressed to PT BFBPerjuangan Teknologi Nusantara.
                  </p>

                  {/* Internal Margin & CoF Breakdown (NO-PRINT) */}
                  <div className="mt-4 pt-3 border-t border-slate-200 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs text-slate-600 no-print">
                    <div className="font-semibold text-slate-800">
                      Internal Profitability &amp; Cost Breakdown (Not Shown on Customer PDF)
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Total Base COGS:</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(financials.totalCogs)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Total Net Margin:</span>
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {formatIdr(financials.totalMargin)} (
                        {financials.totalCogs > 0
                          ? `${((financials.totalMargin / financials.totalCogs) * 100).toFixed(2)}%`
                          : '0%'}
                        )
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Total CoF (TOP {effectiveTopDays}d):</span>
                      <span className="font-semibold text-amber-700 tabular-nums">
                        {formatIdr(financials.totalCof)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="w-full lg:w-96 border border-slate-200 rounded-xl p-4 space-y-2.5 bg-slate-50 min-w-0">
                  <div className="flex items-center justify-between text-xs text-slate-700 font-medium">
                    <span>Product Subtotal (Excl. PPN)</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatIdr(financials.subtotalExclPpn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      {activePpnRate > 0
                        ? `PPN (${activePpnRate}% of Product Subtotal)`
                        : 'PPN (0% - Tax Exempt)'}
                    </span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {formatIdr(financials.ppnAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Ongkos Kirim (Incl. 1.1% Freight VAT)</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {financials.totalShipping > 0
                        ? formatIdr(financials.totalShipping)
                        : financials.hasWarehouseItem
                        ? 'Rp 0'
                        : 'Rp 0 - Dropship'}
                    </span>
                  </div>
                  {financials.normalizedOtherCost > 0 && (
                    <div className="flex items-start justify-between gap-2 text-xs text-slate-600">
                      <span className="min-w-0">
                        Biaya Lain-Lain
                        {otherCostDescription.trim() ? ` (${otherCostDescription.trim()})` : ''}
                      </span>
                      <span className="font-medium text-slate-900 tabular-nums shrink-0">
                        {formatIdr(financials.normalizedOtherCost)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span className="text-blue-700 tabular-nums">
                      {formatIdr(financials.grandTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

