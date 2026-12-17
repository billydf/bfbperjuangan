import { useMemo, useState } from 'react';
import { Send, Users, X } from 'lucide-react';
import { AppUser, QuotationRequestItemConfig, RFQ } from '../types/rfq';
import {
  calculateCofPercent,
  computeLinePricing,
  formatIdr,
  generateBatchQuotationNumber,
  getMinMarginPercent,
  isItemPricedByProduct,
  isUserActive,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ItemStatusBadge, ShippingTypeBadge } from './StatusBadge';

interface SalesRequestQuotationModalProps {
  rfq: RFQ;
  users: AppUser[];
  onClose: () => void;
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
}

export function SalesRequestQuotationModal({
  rfq,
  users,
  onClose,
  onSubmitQuotationRequest,
}: SalesRequestQuotationModalProps) {
  const salesAdmins = useMemo(
    () => users.filter((u) => u.role === 'SALES_ADMIN' && isUserActive(u)),
    [users],
  );

  // Items currently locked in an active (non-completed) quotation request
  const activeRequestedItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const req of rfq.quotationRequests ?? []) {
      if (req.status !== 'Completed') {
        req.itemIds.forEach((id) => ids.add(id));
      }
    }
    return ids;
  }, [rfq.quotationRequests]);

  const nextBatchNumber =
    (rfq.quotations?.length ?? 0) +
    (rfq.quotationRequests?.filter((q) => q.status !== 'Completed').length ?? 0) +
    1;
  const quotationNumber = generateBatchQuotationNumber(rfq.rfqNumber, nextBatchNumber);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    rfq.items
      .filter(
        (i) =>
          i.pricingStatus === 'Priced' &&
          isItemPricedByProduct(i) &&
          !activeRequestedItemIds.has(i.id),
      )
      .map((i) => i.id),
  );

  const [itemInputs, setItemInputs] = useState<Record<string, QuotationRequestItemConfig>>(() => {
    const map: Record<string, QuotationRequestItemConfig> = {};
    for (const item of rfq.items) {
      const pct =
        item.requestedMarginPercent ?? item.markupPercent ?? getMinMarginPercent(item.category);
      const amt =
        item.targetMarginAmountIdr ?? Math.round((item.cogsIdr || 0) * (pct / 100));
      map[item.id] = {
        itemId: item.id,
        requestedMarginPercent: pct,
        targetMarginAmountIdr: amt,
        salesNote: item.salesAdminRequestNote ?? '',
      };
    }
    return map;
  });

  const [assignmentTarget, setAssignmentTarget] = useState<string>('BROADCAST');
  const [includeTaxPpn, setIncludeTaxPpn] = useState<boolean>(rfq.includeTaxPpn ?? true);
  const [errorMsg, setErrorMsg] = useState('');

  const handleToggleItem = (itemId: string) => {
    setSelectedIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  };

  const handleMarginPctChange = (itemId: string, cogsIdr: number, pctVal: number) => {
    const safePct = Number.isFinite(pctVal) ? roundMarginPercent(pctVal) : 0;
    const computedAmt = Math.round((cogsIdr || 0) * (safePct / 100));
    setItemInputs((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        requestedMarginPercent: safePct,
        targetMarginAmountIdr: computedAmt,
      },
    }));
  };

  const handleMarginAmountChange = (itemId: string, cogsIdr: number, amtVal: number) => {
    const safeAmt = Math.max(0, Math.round(amtVal) || 0);
    const computedPct =
      cogsIdr > 0 ? Number(((safeAmt / cogsIdr) * 100).toFixed(2)) : 0;
    setItemInputs((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        targetMarginAmountIdr: safeAmt,
        requestedMarginPercent: computedPct,
      },
    }));
  };

  const handleNoteChange = (itemId: string, note: string) => {
    setItemInputs((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        salesNote: note,
      },
    }));
  };

  const selectedItems = useMemo(
    () => rfq.items.filter((i) => selectedIds.includes(i.id)),
    [rfq.items, selectedIds],
  );

  const effectiveTopDays =
    rfq.topDays !== null && rfq.topDays !== undefined ? Number(rfq.topDays) : 0;
  const estimatedPreShippingTotal = selectedItems.reduce((sum, item) => {
    const cfg = itemInputs[item.id];
    const cofPct = item.cofPercent ?? calculateCofPercent(effectiveTopDays, item.category);
    const breakdown = computeLinePricing({
      cogsIdr: item.cogsIdr || 0,
      quantity: item.quantity || 1,
      marginPercent: cfg?.requestedMarginPercent ?? getMinMarginPercent(item.category),
      cofPercent: cofPct,
    });
    return sum + breakdown.itemSellingSubtotal;
  }, 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (selectedIds.length === 0) {
      setErrorMsg('Please select at least 1 Priced line item to send to Sales Admin.');
      return;
    }

    const isBroadcast = assignmentTarget === 'BROADCAST';
    if (!isBroadcast && !salesAdmins.some((sa) => sa.id === assignmentTarget)) {
      setErrorMsg('Please select a valid Sales Admin or choose Broadcast.');
      return;
    }

    onSubmitQuotationRequest({
      rfqId: rfq.id,
      selectedItemIds: selectedIds,
      itemConfigs: selectedIds.map((id) => itemInputs[id]),
      assignmentMode: isBroadcast ? 'BROADCAST' : 'DIRECT',
      assignedSalesAdminId: isBroadcast ? undefined : assignmentTarget,
      includeTaxPpn,
      quotationNumber,
      batchNumber: nextBatchNumber,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                {quotationNumber}
              </span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">{rfq.rfqNumber}</span>
              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-sans font-medium rounded-full border bg-white text-slate-700 border-slate-200">
                TOP {effectiveTopDays} Days
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-800 mt-1">
              Request Quotation from Sales Admin
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select Priced items, specify target margin, and route to a specific Sales Admin or broadcast to the pool.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request quotation modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-2.5 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Sales Admin Assignment Selector */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Sales Admin Assignment</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                  assignmentTarget === 'BROADCAST'
                    ? 'bg-blue-50/70 border-blue-400 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="sadmin-assign"
                  checked={assignmentTarget === 'BROADCAST'}
                  onChange={() => setAssignmentTarget('BROADCAST')}
                  className="mt-0.5 text-blue-600 focus:ring-blue-600"
                />
                <div>
                  <div className="font-semibold text-slate-900">
                    All Sales Admins (Broadcast / First-to-Accept)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Broadcasts to all {salesAdmins.length} Sales Admins. First to accept claims ownership.
                  </div>
                </div>
              </label>

              {salesAdmins.map((sa) => (
                <label
                  key={sa.id}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                    assignmentTarget === sa.id
                      ? 'bg-blue-50/70 border-blue-400 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="sadmin-assign"
                    checked={assignmentTarget === sa.id}
                    onChange={() => setAssignmentTarget(sa.id)}
                    className="mt-0.5 text-blue-600 focus:ring-blue-600"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{sa.name}</div>
                    <div
                      className="text-xs font-sans text-slate-500 truncate"
                      title={sa.email}
                    >
                      {sa.email} · Direct Assignment
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Item Selection & Target Margin */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-800">
                Select Priced Items & Requested Margin ({selectedIds.length} selected)
              </h4>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTaxPpn}
                  onChange={(e) => setIncludeTaxPpn(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Include PPN 11% on Customer Quote</span>
              </label>
            </div>

            <div className="space-y-3">
              {rfq.items.map((item) => {
                const isInActiveRequest = activeRequestedItemIds.has(item.id);
                const isEligible = item.pricingStatus === 'Priced' && !isInActiveRequest;
                const isChecked = selectedIds.includes(item.id);
                const cfg = itemInputs[item.id];
                const cofPct = item.cofPercent ?? calculateCofPercent(effectiveTopDays, item.category);
                const estBreakdown = computeLinePricing({
                  cogsIdr: item.cogsIdr || 0,
                  quantity: item.quantity || 1,
                  marginPercent: cfg?.requestedMarginPercent ?? getMinMarginPercent(item.category),
                  cofPercent: cofPct,
                });
                const estUnitSell = estBreakdown.unitSellingPrice;

                return (
                  <div
                    key={item.id}
                    className={`border rounded-xl p-4 space-y-3 ${
                      !isEligible
                        ? 'border-slate-200 bg-slate-50/80 opacity-80'
                        : isChecked
                        ? 'border-blue-300 bg-white'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <label
                        className={`flex items-start gap-3 flex-1 min-w-0 ${
                          isEligible ? 'cursor-pointer' : 'cursor-not-allowed'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isEligible}
                          onChange={() => handleToggleItem(item.id)}
                          className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-600 disabled:opacity-50"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 break-words">
                              {item.title}
                            </span>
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
                            {isInActiveRequest && (
                              <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-violet-50 text-violet-800 border-violet-200">
                                Already in Sales Admin Queue
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {item.category} · Qty: {item.quantity} · PIC: {item.assignedPicName}
                            {(item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted') &&
                              ` · Unit COGS: ${formatIdr(item.cogsIdr)}`}
                          </div>
                          {item.referenceImageName && item.referenceImageUrl && (
                            <div className="mt-1.5">
                              <ReferenceImageLink
                                prefix="Reference Image:"
                                imageName={item.referenceImageName}
                                imageUrl={item.referenceImageUrl}
                                contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                              />
                            </div>
                          )}
                        </div>
                      </label>
                    </div>

                    {isEligible && isChecked && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-3 border-t border-slate-100 items-end">
                        <div className="sm:col-span-3 min-w-0">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Requested Margin (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.1"
                            value={cfg.requestedMarginPercent}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                e.preventDefault();
                                handleMarginPctChange(
                                  item.id,
                                  item.cogsIdr,
                                  stepMarginPercent(
                                    cfg.requestedMarginPercent,
                                    e.key === 'ArrowUp' ? 0.1 : -0.1,
                                  ),
                                );
                              }
                            }}
                            onChange={(e) =>
                              handleMarginPctChange(
                                item.id,
                                item.cogsIdr,
                                Number.parseFloat(e.target.value),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>

                        <div className="sm:col-span-4 min-w-0">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Target Margin Amount / Unit (IDR)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={50000}
                            value={cfg.targetMarginAmountIdr}
                            onChange={(e) =>
                              handleMarginAmountChange(
                                item.id,
                                item.cogsIdr,
                                Number.parseFloat(e.target.value),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>

                        <div className="sm:col-span-5 min-w-0">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Note for Sales Admin (Optional)
                          </label>
                          <input
                            type="text"
                            value={cfg.salesNote}
                            onChange={(e) => handleNoteChange(item.id, e.target.value)}
                            placeholder="e.g., Target shipping under Rp 500k, urgent SLA..."
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>

                        <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-1.5 min-w-0">
                          <span>
                            CoF ({effectiveTopDays}d TOP):{' '}
                            <span className="font-sans font-semibold text-amber-700 tabular-nums">
                              {cofPct}% ({formatIdr(estBreakdown.cofAmount)})
                            </span>{' '}
                            · Pre-Shipping Unit Sell:{' '}
                            <span className="font-sans font-semibold text-slate-900 tabular-nums">
                              {formatIdr(estUnitSell)}
                            </span>
                          </span>
                          <span>
                            {item.shippingType === 'VIA_WAREHOUSE' && !item.isNonPhysical
                              ? 'Sales Admin will calculate warehouse shipping cost before PDF publish.'
                              : 'Shipping locked at Rp 0 - Dropship / Non-Physical.'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Summary & Submit */}
          <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600 min-w-0">
              Est. Pre-Shipping Selling Total ({selectedIds.length} item
              {selectedIds.length === 1 ? '' : 's'}):{' '}
              <span className="font-sans font-bold text-slate-900 tabular-nums">
                {formatIdr(estimatedPreShippingTotal)}
              </span>
              {includeTaxPpn ? ' + PPN 11%' : ''}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={selectedIds.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit to Sales Admin</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
