import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Paperclip,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppUser, ItemPricingStatus, RFQ, RfqAttachment, RfqItem, ShippingType } from '../types/rfq';
import {
  calculateCofPercent,
  computeLinePricing,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  getMinMarginPercent,
  getOffsetIsoDate,
} from '../utils/formatters';
import { ReferenceImageLink } from './ReferenceImageModal';
import { RfqSlaBadge, RfqSlaCell } from './RfqSlaBadge';
import { ItemStatusBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface ProductPricingModalProps {
  rfq: RFQ;
  currentUser: AppUser;
  onClose: () => void;
  onAcceptRfq?: (rfqId: string) => Promise<void> | void;
  onSaveAndReturnToSales: (rfqId: string, updatedItems: RfqItem[]) => void;
}

export function ProductPricingModal({
  rfq,
  currentUser,
  onClose,
  onAcceptRfq,
  onSaveAndReturnToSales,
}: ProductPricingModalProps) {
  const assignedCategories = currentUser.assignedCategories ?? [];
  const defaultValidity = getOffsetIsoDate(14);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [items, setItems] = useState<RfqItem[]>(() =>
    rfq.items.map((item) => {
      const isCloud = item.category === 'Cloud';
      const nonPhysical = item.isNonPhysical || isCloud;
      return {
        ...item,
        originalItemName: item.originalItemName || item.title,
        isNonPhysical: nonPhysical,
        isDropship: Boolean(item.isDropship || item.shippingType === 'DIRECT_DROPSHIP'),
        supplierCbd: Boolean(item.supplierCbd),
        shippingType: nonPhysical
          ? ('NON_PHYSICAL' as ShippingType)
          : item.shippingType && item.shippingType !== 'NON_PHYSICAL'
          ? item.shippingType
          : undefined,
        lengthCm: nonPhysical ? 0 : item.lengthCm ?? 1,
        widthCm: nonPhysical ? 0 : item.widthCm ?? 1,
        heightCm: nonPhysical ? 0 : item.heightCm ?? 1,
        weightKg: nonPhysical ? 0 : item.weightKg ?? 1,
        priceValidUntil: item.priceValidUntil || defaultValidity,
      };
    }),
  );

  const [errorMsg, setErrorMsg] = useState('');
  const [isAccepting, setIsAccepting] = useState(false);

  const handleAcceptClick = async () => {
    if (!onAcceptRfq || isAccepting) return;
    setIsAccepting(true);
    try {
      await onAcceptRfq(rfq.id);
    } finally {
      setIsAccepting(false);
    }
  };

  const canEditItem = (item: RfqItem) => assignedCategories.includes(item.category);

  const handleFieldChange = <K extends keyof RfqItem>(
    itemId: string,
    field: K,
    value: RfqItem[K],
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, [field]: value } : item)),
    );
  };

  const handleToggleNonPhysical = (itemId: string, checked: boolean) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          isNonPhysical: checked,
          shippingType: checked
            ? 'NON_PHYSICAL'
            : item.shippingType && item.shippingType !== 'NON_PHYSICAL'
            ? item.shippingType
            : undefined,
          lengthCm: checked ? 0 : item.lengthCm || 1,
          widthCm: checked ? 0 : item.widthCm || 1,
          heightCm: checked ? 0 : item.heightCm || 1,
          weightKg: checked ? 0 : item.weightKg || 1,
        };
      }),
    );
  };

  const handleToggleDelayed = (itemId: string, checked: boolean) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          pricingStatus: checked ? 'Unable to Quote / Delayed' : 'Pending Pricing',
          isPriced: false,
        };
      }),
    );
  };

  const handleUploadAttachments = (itemId: string, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    Array.from(fileList).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const attachment: RfqAttachment = {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream',
          dataUrl:
            typeof reader.result === 'string' && file.size < 1_500_000 ? reader.result : undefined,
        };
        setItems((prev) =>
          prev.map((item) =>
            item.id === itemId
              ? { ...item, attachments: [...item.attachments, attachment] }
              : item,
          ),
        );
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemoveAttachment = (itemId: string, attachmentId: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? {
              ...item,
              attachments: item.attachments.filter((a) => a.id !== attachmentId),
            }
          : item,
      ),
    );
  };

  const handleDeleteFlaggedItem = (itemId: string) => {
    if (items.length <= 1) {
      setErrorMsg('An RFQ must retain at least 1 line item.');
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== itemId));
  };

  const handleSubmitPricing = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const myItems = items.filter(canEditItem);
    for (const item of myItems) {
      if (item.pricingStatus === 'Unable to Quote / Delayed') continue;
      if (item.cogsIdr < 0 || Number.isNaN(item.cogsIdr)) {
        setErrorMsg(`Please enter a valid COGS (IDR) for "${item.title}".`);
        return;
      }
      if (!item.priceValidUntil) {
        setErrorMsg(`Please select a Price Valid Until date for "${item.title}".`);
        return;
      }
      if (!item.isNonPhysical && item.shippingType !== 'DIRECT_DROPSHIP' && item.shippingType !== 'VIA_WAREHOUSE') {
        setErrorMsg(
          `Please select a Shipping Mode (Direct Dropship or Via Warehouse) for "${item.title}".`,
        );
        return;
      }
    }

    const finalized = items.map((item) => {
      if (!canEditItem(item)) return item;

      if (item.pricingStatus === 'Unable to Quote / Delayed') {
        return {
          ...item,
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        };
      }

      const effectiveShippingType: ShippingType = item.isNonPhysical
        ? 'NON_PHYSICAL'
        : item.shippingType === 'DIRECT_DROPSHIP'
        ? 'DIRECT_DROPSHIP'
        : 'VIA_WAREHOUSE';

      const isDropship = effectiveShippingType === 'DIRECT_DROPSHIP';
      const marginPct =
        item.markupPercent ??
        item.requestedMarginPercent ??
        getMinMarginPercent(item.category);
      const cofPct = calculateCofPercent(rfq.topDays, item.category);
      const pricing = computeLinePricing({
        cogsIdr: item.cogsIdr || 0,
        quantity: item.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: isDropship || item.isNonPhysical ? 0 : item.shippingCostTotalIdr ?? 0,
      });

      // Preserve 'Quoted' if already quoted in a batch; otherwise set 'Priced'
      const nextPricingStatus: ItemPricingStatus =
        item.pricingStatus === 'Quoted' && rfq.status !== 'Re-Negotiation (Product Review)'
          ? 'Quoted'
          : 'Priced';

      return {
        ...item,
        title: item.title.trim() || item.originalItemName || item.title,
        originalItemName: item.originalItemName || item.title,
        shippingType: effectiveShippingType,
        isDropship,
        pricingStatus: nextPricingStatus,
        isPriced: true,
        pricedByPicName: currentUser.name,
        markupPercent: marginPct,
        requestedMarginPercent: item.requestedMarginPercent ?? marginPct,
        targetMarginAmountIdr: pricing.marginAmount,
        marginAmountIdr: pricing.marginAmount,
        cofPercent: cofPct,
        cofAmountIdr: pricing.cofAmount,
        sellingPriceIdr: pricing.unitSellingPrice,
        shippingCostTotalIdr: isDropship || item.isNonPhysical ? 0 : item.shippingCostTotalIdr,
        finalLineTotalIdr: pricing.lineTotalWithShipping,
        revisionRequested: false,
        revisionNote: '',
        qtyModifiedReverify: false,
      };
    });

    onSaveAndReturnToSales(rfq.id, finalized);
    onClose();
  };

  const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';
  const hasUnacceptedMyItems =
    !isClosed &&
    rfq.items.some(
      (item) =>
        canEditItem(item) && !item.acceptedAt && item.pricingStatus === 'Pending Pricing',
    );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
      <div className="bg-white w-full max-w-4xl h-full flex flex-col border-l border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                {rfq.rfqNumber}
              </span>
              <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-xs font-sans font-medium text-amber-800">
                TOP {rfq.topDays ?? 30} Days
              </span>
              {(rfq.negotiationRound ?? 0) > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-orange-200 bg-orange-50 text-xs font-medium text-orange-800">
                  Re-Negotiation Round #{rfq.negotiationRound}
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1.5 break-words">{rfq.title}</h2>
            <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className="font-medium text-slate-700">{rfq.customerName}</span>
              <span aria-hidden="true">·</span>
              <span>Sales: {rfq.salesName}</span>
              <span className="truncate max-w-full" title={rfq.salesEmail}>
                ({rfq.salesEmail})
              </span>
            </div>
            <div className="mt-2.5 bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 mb-0.5">
                  SLA Accept (24h)
                </div>
                <RfqSlaCell
                  rfq={rfq}
                  nowMs={nowMs}
                  scopedCategories={assignedCategories}
                />
              </div>
              {hasUnacceptedMyItems && onAcceptRfq && (
                <button
                  type="button"
                  disabled={isAccepting}
                  onClick={() => void handleAcceptClick()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {isAccepting
                      ? 'Accepting...'
                      : rfq.status === 'Submitted'
                      ? 'Accept RFQ'
                      : 'Accept Item'}
                  </span>
                </button>
              )}
            </div>
            {rfq.referenceImageName && rfq.referenceImageUrl && (
              <div className="mt-2">
                <ReferenceImageLink
                  prefix="RFQ Reference Image:"
                  imageName={rfq.referenceImageName}
                  imageUrl={rfq.referenceImageUrl}
                  contextLabel={`${rfq.rfqNumber} · ${rfq.title}`}
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close pricing workspace"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          id="product-pricing-form"
          onSubmit={handleSubmitPricing}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {rfq.hasRevisionRequest && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-orange-900">
                <AlertTriangle className="w-4 h-4 text-orange-600" />
                <span>Sales Negotiation Revision Request</span>
              </div>
              <p className="text-xs text-orange-800">
                {rfq.revisionSummary ||
                  'Sales flagged item(s) below for COGS adjustment or line-item removal.'}
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="space-y-4">
            {items.map((item, idx) => {
              const editable = canEditItem(item) && !isClosed;
              const isCloud = item.category === 'Cloud';
              const isDelayed = item.pricingStatus === 'Unable to Quote / Delayed';
              const isAlreadyQuotedLocked =
                item.pricingStatus === 'Quoted' && !item.revisionRequested;

              return (
                <div
                  key={item.id}
                  className={`border rounded-xl p-5 space-y-4 ${
                    item.revisionRequested
                      ? 'border-orange-300 bg-orange-50/30'
                      : editable && !isAlreadyQuotedLocked
                      ? 'border-slate-200 bg-white'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-sans font-semibold text-slate-700 tabular-nums">#{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800">{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Qty: {item.quantity}</span>
                        {item.previousQuantity != null && item.previousQuantity !== item.quantity && (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-orange-300 bg-orange-50 text-xs font-sans font-medium text-orange-800 tabular-nums">
                            Old Qty: {item.previousQuantity} &rarr; New Qty: {item.quantity}
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Est. Quote: {formatDisplayDate(item.estimatedQuotationDate)}</span>
                        {item.blibliSku && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-600">
                              SKU: <span className="font-mono tabular-nums">{item.blibliSku}</span>
                            </span>
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <h3 className="text-sm font-semibold text-slate-900 break-words">{item.title}</h3>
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
                        {item.supplierCbd && (
                          <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-purple-50 text-purple-800 border-purple-200">
                            Supplier CBD
                          </span>
                        )}
                        {item.qtyModifiedReverify && (
                          <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-orange-50 text-orange-800 border-orange-200">
                            Qty Modified by Sales - Re-verify Price
                          </span>
                        )}
                      </div>
                      {item.originalItemName && item.originalItemName !== item.title && (
                        <div className="text-xs text-slate-500 mt-1">
                          Requested as: <span className="italic">{item.originalItemName}</span>
                        </div>
                      )}
                      {item.salesNotes && (
                        <div className="text-xs text-blue-800 bg-blue-50 border border-blue-100 rounded px-2.5 py-1.5 mt-1.5 break-words">
                          <span className="font-semibold">Sales Notes:</span> {item.salesNotes}
                        </div>
                      )}
                      {item.previousCogsIdr != null && item.previousCogsIdr !== item.cogsIdr && (
                        <div className="text-xs font-sans text-orange-800 bg-orange-50 border border-orange-200 rounded px-2.5 py-1.5 mt-1.5 tabular-nums">
                          Re-Negotiation Target COGS: {formatIdr(item.previousCogsIdr)} &rarr;{' '}
                          {formatIdr(item.cogsIdr)}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!canEditItem(item) && (
                        <span className="text-[11px] text-slate-500 bg-slate-100 border border-slate-200 rounded px-2 py-0.5">
                          Assigned to {item.assignedPicName}
                        </span>
                      )}
                      {editable && item.revisionRequested && items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteFlaggedItem(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Item</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-600">
                      Item Acceptance SLA (24h):
                    </span>
                    <RfqSlaBadge
                      createdAt={rfq.createdAt}
                      acceptedAt={item.acceptedAt}
                      acceptedBy={item.acceptedBy ?? item.assignedPicName}
                      nowMs={nowMs}
                    />
                  </div>

                  {item.referenceImageName && item.referenceImageUrl && (
                    <div className="flex flex-wrap items-center gap-2 bg-blue-50/50 border border-blue-100 rounded-lg px-3 py-2">
                      <ReferenceImageLink
                        prefix="Customer Reference Image:"
                        imageName={item.referenceImageName}
                        imageUrl={item.referenceImageUrl}
                        contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                      />
                    </div>
                  )}

                  {/* Highlighted Revision Note from Sales */}
                  {item.revisionRequested && (
                    <div className="bg-orange-100/70 border border-orange-200 rounded-lg px-3.5 py-2.5 text-xs text-orange-900">
                      <span className="font-semibold">Sales Revision Note: </span>
                      {item.revisionNote || 'Flagged for price or spec review.'}
                    </div>
                  )}

                  {editable && !isAlreadyQuotedLocked ? (
                    <div className="space-y-4">
                      {/* Optional Unable to Quote / Delayed toggle */}
                      {item.pricingStatus !== 'Quoted' && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isDelayed}
                              onChange={(e) => handleToggleDelayed(item.id, e.target.checked)}
                              className="rounded border-slate-300 text-rose-600 focus:ring-rose-600"
                            />
                            <Clock className="w-3.5 h-3.5 text-slate-500" />
                            <span>Mark as Unable to Quote / Delayed (Optional)</span>
                          </label>
                          {isDelayed && (
                            <input
                              type="text"
                              value={item.delayedReason ?? ''}
                              onChange={(e) =>
                                handleFieldChange(item.id, 'delayedReason', e.target.value)
                              }
                              placeholder="Reason or expected principal ETA (e.g., Awaiting distributor special bid)..."
                              className="w-full rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                            />
                          )}
                        </div>
                      )}

                      {!isDelayed && (
                        <>
                          {/* Official Product / Item Name (Editable by Product PIC) */}
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                              <label
                                htmlFor={`pic-item-name-${item.id}`}
                                className="block text-xs font-medium text-slate-700"
                              >
                                Official Product / Item Name (Editable for Quotation)
                              </label>
                              {item.originalItemName && item.originalItemName !== item.title && (
                                <span className="text-[11px] text-slate-500">
                                  Requested as:{' '}
                                  <span className="font-medium text-slate-700">
                                    {item.originalItemName}
                                  </span>
                                </span>
                              )}
                            </div>
                            <input
                              id={`pic-item-name-${item.id}`}
                              type="text"
                              value={item.title}
                              onChange={(e) =>
                                handleFieldChange(item.id, 'title', e.target.value)
                              }
                              placeholder="Confirm or standardize official SKU/product name..."
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          {/* COGS & Price Valid Until & Software + Supplier CBD Checkboxes */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                                <label
                                  htmlFor={`cogs-input-${item.id}`}
                                  className="block text-xs font-medium text-slate-700"
                                >
                                  Unit COGS (IDR - Exclude PPN) <span className="text-rose-600">*</span>
                                </label>
                                <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                                  Excl. PPN
                                </span>
                              </div>
                              <input
                                id={`cogs-input-${item.id}`}
                                type="number"
                                min={0}
                                step={10000}
                                value={item.cogsIdr}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'cogsIdr',
                                    Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                              <div className="text-xs font-sans text-slate-500 mt-1 tabular-nums">
                                {formatIdr(item.cogsIdr)} / unit (Excl. PPN) · Total{' '}
                                {formatIdr(item.cogsIdr * item.quantity)}
                              </div>
                              <div className="mt-1.5 rounded-md bg-blue-50/70 border border-blue-200 px-2.5 py-1.5 text-xs text-blue-900 leading-snug">
                                Input base unit cost excluding PPN (VAT). PPN will be calculated by Sales Admin during Quotation generation.
                              </div>
                            </div>

                            <div className="min-w-0">
                              <label className="block text-xs font-medium text-slate-700 mb-1">
                                Price Valid Until <span className="text-rose-600">*</span>
                              </label>
                              <input
                                type="date"
                                value={item.priceValidUntil}
                                onChange={(e) =>
                                  handleFieldChange(item.id, 'priceValidUntil', e.target.value)
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-sans font-medium tabular-nums">
                                  Sales Margin: {(item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category))}%
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-sans font-medium tabular-nums">
                                  CoF: {calculateCofPercent(rfq.topDays, item.category).toFixed(2)}%
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2.5 pt-2 min-w-0">
                              <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={item.isNonPhysical}
                                  onChange={(e) =>
                                    handleToggleNonPhysical(item.id, e.target.checked)
                                  }
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                />
                                <span>
                                  Software / Digital License (Non-Physical)
                                  {isCloud ? ' — Cloud' : ''}
                                </span>
                              </label>
                              <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(item.supplierCbd)}
                                  onChange={(e) =>
                                    handleFieldChange(item.id, 'supplierCbd', e.target.checked)
                                  }
                                  className="rounded border-slate-300 text-purple-600 focus:ring-purple-600"
                                />
                                <span>Supplier CBD (Cash Before Delivery)</span>
                              </label>
                            </div>
                          </div>

                          {/* Mandatory Dropship vs. Warehouse Shipping Mode */}
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-800">
                                Fulfillment &amp; Shipping Mode{' '}
                                {!item.isNonPhysical && <span className="text-rose-600">*</span>}
                              </span>
                              {item.isNonPhysical && (
                                <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-white text-slate-700 border-slate-300">
                                  Non-Physical (No Shipping)
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <label
                                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs transition-colors ${
                                  item.isNonPhysical
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                    : item.shippingType === 'DIRECT_DROPSHIP'
                                    ? 'bg-emerald-50/70 border-emerald-300 text-slate-900 cursor-pointer'
                                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 cursor-pointer'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`shipping-type-${item.id}`}
                                  disabled={item.isNonPhysical}
                                  checked={
                                    !item.isNonPhysical &&
                                    item.shippingType === 'DIRECT_DROPSHIP'
                                  }
                                  onChange={() =>
                                    handleFieldChange(item.id, 'shippingType', 'DIRECT_DROPSHIP')
                                  }
                                  className="mt-0.5 text-blue-600 focus:ring-blue-600 disabled:opacity-50"
                                />
                                <div>
                                  <div className="font-semibold">
                                    Direct Dropship (Shipping Included)
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    Ships straight from vendor to customer; Sales Admin locks shipping at Rp 0.
                                  </div>
                                </div>
                              </label>

                              <label
                                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs transition-colors ${
                                  item.isNonPhysical
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                    : item.shippingType === 'VIA_WAREHOUSE'
                                    ? 'bg-sky-50/70 border-sky-300 text-slate-900 cursor-pointer'
                                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 cursor-pointer'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`shipping-type-${item.id}`}
                                  disabled={item.isNonPhysical}
                                  checked={
                                    !item.isNonPhysical && item.shippingType === 'VIA_WAREHOUSE'
                                  }
                                  onChange={() =>
                                    handleFieldChange(item.id, 'shippingType', 'VIA_WAREHOUSE')
                                  }
                                  className="mt-0.5 text-blue-600 focus:ring-blue-600 disabled:opacity-50"
                                />
                                <div>
                                  <div className="font-semibold">
                                    Via Warehouse (Needs Shipping Calculation)
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    Requires volumetric/actual weight shipping rate calculation by Sales Admin.
                                  </div>
                                </div>
                              </label>
                            </div>
                          </div>

                          {/* Dimensions & Weight */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="min-w-0">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Length (cm)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                disabled={item.isNonPhysical}
                                value={item.lengthCm}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'lengthCm',
                                    Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-sans tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Width (cm)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                disabled={item.isNonPhysical}
                                value={item.widthCm}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'widthCm',
                                    Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-sans tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Height (cm)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                disabled={item.isNonPhysical}
                                value={item.heightCm}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'heightCm',
                                    Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-sans tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Weight (kg)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                disabled={item.isNonPhysical}
                                value={item.weightKg}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'weightKg',
                                    Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-sans tabular-nums disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                          </div>

                          {/* Product Notes */}
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Product Notes (Technical Specs / Lead Time / Warranty Terms)
                            </label>
                            <textarea
                              rows={2}
                              value={item.productNotes}
                              onChange={(e) =>
                                handleFieldChange(item.id, 'productNotes', e.target.value)
                              }
                              placeholder="Add principal BOM notes, stock availability, SLA terms..."
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          {/* Attachment Upload */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-xs font-medium text-slate-700">
                                Attachments (Datasheet / BOM / Principal Quote)
                              </label>
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
                                <Upload className="w-3.5 h-3.5" />
                                <span>Upload File</span>
                                <input
                                  type="file"
                                  multiple
                                  onChange={(e) => {
                                    handleUploadAttachments(item.id, e.target.files);
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>

                            {item.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {item.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 max-w-full"
                                  >
                                    <Paperclip className="w-3 h-3 text-slate-500 shrink-0" />
                                    <span className="font-sans truncate max-w-[200px]" title={att.name}>{att.name}</span>
                                    <span className="text-slate-400 shrink-0">
                                      ({formatFileSize(att.size)})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveAttachment(item.id, att.id)}
                                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                      aria-label={`Remove ${att.name}`}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="text-sm text-slate-700 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Unit COGS (Excl. PPN)</span>
                        <span className="text-sm font-sans font-medium text-slate-800 tabular-nums">
                          {item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted'
                            ? formatIdr(item.cogsIdr)
                            : 'Pending'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Shipping Mode</span>
                        <div className="mt-0.5">
                          <ShippingTypeBadge
                            shippingType={item.shippingType}
                            isNonPhysical={item.isNonPhysical}
                          />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Valid Until</span>
                        <span className="text-sm font-sans text-slate-700 tabular-nums">
                          {item.priceValidUntil ? formatDisplayDate(item.priceValidUntil) : '-'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Item Status</span>
                        <span className="text-sm font-medium text-slate-700">
                          {item.pricingStatus === 'Quoted'
                            ? `Included in ${item.quotedBatchNumber}`
                            : item.pricingStatus}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {isClosed
              ? `This RFQ is closed (${rfq.status}) and read-only.`
              : rfq.status === 'On-Going Negotiation (Partial)'
              ? 'Saving notifies Sales that remaining category pricing is ready for Batch 2 quotation.'
              : rfq.status === 'On-Going Negotiation'
              ? 'Saving returns updated pricing directly to Sales in On-Going Negotiation.'
              : 'Saving updates item status to Priced (or Partially Priced if other categories are pending).'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Close
            </button>
            {!isClosed && (
              <button
                type="submit"
                form="product-pricing-form"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Save & Send to Sales</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
