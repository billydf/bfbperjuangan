import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  MapPin,
  Paperclip,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import {
  fetchSplitsForRfqFromDb,
  getLocalSkuItemsForRfq,
  getLocalSplitsForRfq,
} from '../lib/multiLocationRfq';
import {
  AppUser,
  Customer,
  DgLevel,
  FulfillmentMethod,
  ItemPricingStatus,
  RFQ,
  RfqAttachment,
  RfqItem,
  RfqShipmentSplit,
  ShippingType,
} from '../types/rfq';
import { toast } from '../lib/toast';
import {
  calculateCofPercent,
  computeLinePricing,
  formatCompactTimestamp,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  getMinMarginPercent,
  getOffsetIsoDate,
} from '../utils/formatters';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ItemStatusBadge, RevisionBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface ProductPricingModalProps {
  rfq: RFQ;
  currentUser: AppUser;
  customers?: Customer[];
  onClose: () => void;
  onAcceptRfq?: (rfqId: string) => Promise<void> | void;
  onSaveAndReturnToSales: (rfqId: string, updatedItems: RfqItem[]) => void;
}

export function ProductPricingModal({
  rfq,
  currentUser,
  customers = INITIAL_CUSTOMERS,
  onClose,
  onAcceptRfq,
  onSaveAndReturnToSales,
}: ProductPricingModalProps) {
  const assignedCategories = currentUser.assignedCategories ?? [];
  const defaultValidity = getOffsetIsoDate(14);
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

  const [items, setItems] = useState<RfqItem[]>(() => {
    const localSkus = getLocalSkuItemsForRfq(rfq.id);
    const localSplits = getLocalSplitsForRfq(rfq.id);
    const matchedLocalSkuIds = new Set<string>();

    return rfq.items.map((item, idx) => {
      const isCloud = item.category === 'Cloud';
      const nonPhysical = item.isNonPhysical || isCloud;
      const defaultMethod: FulfillmentMethod =
        nonPhysical || item.shippingType === 'DIRECT_DROPSHIP' ? 'DROPSHIP' : 'WAREHOUSE';

      const skuIdGuess = `sku-${item.id}`;
      const expectedCode = `sku-${rfq.rfqNumber}-${idx + 1}`.toLowerCase();
      const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
      const titleNorm = item.title.trim().toLowerCase();
      const origNorm = (item.originalItemName || '').trim().toLowerCase();

      const matchedSku =
        localSkus.find((s) => !matchedLocalSkuIds.has(s.id) && s.id === skuIdGuess) ??
        localSkus.find(
          (s) => !matchedLocalSkuIds.has(s.id) && itemSkuCode && s.sku_code.toLowerCase() === itemSkuCode,
        ) ??
        localSkus.find(
          (s) =>
            !matchedLocalSkuIds.has(s.id) &&
            (s.item_name.trim().toLowerCase() === titleNorm ||
              (origNorm && s.item_name.trim().toLowerCase() === origNorm)),
        ) ??
        localSkus.find((s) => !matchedLocalSkuIds.has(s.id) && s.sku_code.toLowerCase() === expectedCode) ??
        (localSkus[idx] && !matchedLocalSkuIds.has(localSkus[idx].id) ? localSkus[idx] : undefined);

      if (matchedSku) matchedLocalSkuIds.add(matchedSku.id);

      const matchedLocalSplits = matchedSku
        ? localSplits.filter((sp) => sp.rfq_sku_item_id === matchedSku.id)
        : localSplits.filter((sp) => sp.rfq_sku_item_id === skuIdGuess);

      const resolvedSplits: RfqShipmentSplit[] =
        item.shipmentSplits && item.shipmentSplits.length > 0
          ? item.shipmentSplits.map((sp) => ({
              ...sp,
              fulfillment_method: nonPhysical ? 'DROPSHIP' : sp.fulfillment_method ?? defaultMethod,
            }))
          : matchedLocalSplits.length > 0
          ? matchedLocalSplits.map((sp) => ({
              ...sp,
              fulfillment_method: nonPhysical ? 'DROPSHIP' : sp.fulfillment_method ?? defaultMethod,
            }))
          : item.hasMultipleLocations
          ? []
          : [
              {
                id: `split-${item.id}-${idx + 1}`,
                rfq_sku_item_id: matchedSku?.id ?? skuIdGuess,
                rfq_id: rfq.id,
                destination_province: '',
                destination_city: 'Jakarta',
                postal_code: '',
                delivery_address: rfq.customerAddress || '',
                split_qty: Math.max(1, item.quantity || 1),
                fulfillment_method: defaultMethod,
                courier_service: null,
                base_rate_per_kg: 0,
                corporate_discount_pct: 0,
                use_insurance: false,
                wooden_packing: false,
                require_physical_pod: false,
                net_logistics_cost: 0,
                final_selling_price_unit: 0,
                final_selling_price_total: 0,
              },
            ];

      const allDropship =
        resolvedSplits.length > 0 &&
        resolvedSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP');
      const derivedShippingType: ShippingType | undefined = nonPhysical
        ? 'NON_PHYSICAL'
        : item.shippingType
        ? item.shippingType
        : allDropship
        ? 'DIRECT_DROPSHIP'
        : 'VIA_WAREHOUSE';

      return {
        ...item,
        originalItemName: item.originalItemName || item.title,
        isNonPhysical: nonPhysical,
        isDropship: Boolean(item.isDropship || derivedShippingType === 'DIRECT_DROPSHIP'),
        supplierCbd: Boolean(item.supplierCbd),
        shippingType: derivedShippingType,
        lengthCm: nonPhysical ? 0 : item.lengthCm > 0 ? item.lengthCm : matchedSku?.length_cm || 1,
        widthCm: nonPhysical ? 0 : item.widthCm > 0 ? item.widthCm : matchedSku?.width_cm || 1,
        heightCm: nonPhysical ? 0 : item.heightCm > 0 ? item.heightCm : matchedSku?.height_cm || 1,
        weightKg: nonPhysical ? 0 : item.weightKg > 0 ? item.weightKg : matchedSku?.actual_weight_kg || 1,
        dgLevel: item.dgLevel ?? matchedSku?.dg_level ?? 0,
        priceValidUntil: item.priceValidUntil || defaultValidity,
        shipmentSplits: resolvedSplits,
      };
    });
  });

  const [errorMsg, setErrorMsg] = useState('');
  const [invalidCogsItemIds, setInvalidCogsItemIds] = useState<string[]>([]);
  const [isAccepting, setIsAccepting] = useState(false);
  const [isLoadingSplits, setIsLoadingSplits] = useState(true);

  // Ensure multi-location splits & dimensions from Supabase are always hydrated strictly by rfq_sku_item_id
  useEffect(() => {
    let active = true;
    setIsLoadingSplits(true);
    void fetchSplitsForRfqFromDb(rfq.id)
      .then(({ skuItems: dbSkus, splits: dbSplits, error }) => {
        if (!active) return;
        if (error) {
          setErrorMsg((prev) => prev || `Failed loading delivery splits from database: ${error}`);
        }
        if (dbSkus.length === 0 && dbSplits.length === 0) return;

        setItems((prev) => {
          const matchedSkuIds = new Set<string>();
          return prev.map((item, idx) => {
            const nonPhysical = item.isNonPhysical || item.category === 'Cloud';
            const expectedCode = `sku-${rfq.rfqNumber}-${idx + 1}`.toLowerCase();
            const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
            const titleNorm = item.title.trim().toLowerCase();
            const origNorm = (item.originalItemName || '').trim().toLowerCase();

            // Priority: exact blibliSku -> item_name / originalItemName -> generated SKU code -> positional
            const matchedSku =
              dbSkus.find((s) => !matchedSkuIds.has(s.id) && itemSkuCode && s.sku_code.toLowerCase() === itemSkuCode) ??
              dbSkus.find(
                (s) =>
                  !matchedSkuIds.has(s.id) &&
                  (s.item_name.trim().toLowerCase() === titleNorm ||
                    (origNorm && s.item_name.trim().toLowerCase() === origNorm)),
              ) ??
              dbSkus.find((s) => !matchedSkuIds.has(s.id) && s.sku_code.toLowerCase() === expectedCode) ??
              (dbSkus[idx] && !matchedSkuIds.has(dbSkus[idx].id)
                ? dbSkus[idx]
                : dbSkus.find((s) => !matchedSkuIds.has(s.id)));

            if (!matchedSku) return item;
            matchedSkuIds.add(matchedSku.id);
            const matchedSplits = dbSplits.filter((sp) => sp.rfq_sku_item_id === matchedSku.id);

            const nextSplits =
              matchedSplits.length > 0
                ? matchedSplits.map((sp) => ({
                    ...sp,
                    fulfillment_method: (nonPhysical ? 'DROPSHIP' : sp.fulfillment_method) as FulfillmentMethod,
                  }))
                : item.shipmentSplits ?? [];
            const allDs =
              nextSplits.length > 0 && nextSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP');

            return {
              ...item,
              lengthCm:
                nonPhysical
                  ? 0
                  : item.lengthCm > 1 || matchedSku.length_cm <= 0
                  ? item.lengthCm
                  : matchedSku.length_cm,
              widthCm:
                nonPhysical
                  ? 0
                  : item.widthCm > 1 || matchedSku.width_cm <= 0
                  ? item.widthCm
                  : matchedSku.width_cm,
              heightCm:
                nonPhysical
                  ? 0
                  : item.heightCm > 1 || matchedSku.height_cm <= 0
                  ? item.heightCm
                  : matchedSku.height_cm,
              weightKg:
                nonPhysical
                  ? 0
                  : item.weightKg > 1 || matchedSku.actual_weight_kg <= 0
                  ? item.weightKg
                  : matchedSku.actual_weight_kg,
              dgLevel: matchedSku.dg_level ?? item.dgLevel ?? 0,
              hasMultipleLocations: nextSplits.length > 1 || Boolean(item.hasMultipleLocations),
              shippingType: nonPhysical
                ? 'NON_PHYSICAL'
                : allDs
                ? 'DIRECT_DROPSHIP'
                : 'VIA_WAREHOUSE',
              isDropship: allDs,
              shipmentSplits: nextSplits,
            };
          });
        });
      })
      .finally(() => {
        if (active) setIsLoadingSplits(false);
      });
    return () => {
      active = false;
    };
  }, [rfq.id, rfq.rfqNumber]);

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
        const nextSplits = (item.shipmentSplits ?? []).map((sp) => ({
          ...sp,
          fulfillment_method: (checked ? 'DROPSHIP' : sp.fulfillment_method) as FulfillmentMethod,
          courier_service: checked ? null : sp.courier_service,
          net_logistics_cost: checked ? 0 : sp.net_logistics_cost,
        }));
        return {
          ...item,
          isNonPhysical: checked,
          shippingType: checked
            ? 'NON_PHYSICAL'
            : nextSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP')
            ? 'DIRECT_DROPSHIP'
            : 'VIA_WAREHOUSE',
          lengthCm: checked ? 0 : item.lengthCm || 1,
          widthCm: checked ? 0 : item.widthCm || 1,
          heightCm: checked ? 0 : item.heightCm || 1,
          weightKg: checked ? 0 : item.weightKg || 1,
          shipmentSplits: nextSplits,
        };
      }),
    );
  };

  const handleSetAllSplitsMethod = (itemId: string, method: FulfillmentMethod) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const nextSplits = (item.shipmentSplits ?? []).map((sp) => ({
          ...sp,
          fulfillment_method: method,
          courier_service: method === 'DROPSHIP' ? null : sp.courier_service,
          net_logistics_cost: method === 'DROPSHIP' ? 0 : sp.net_logistics_cost,
        }));
        return {
          ...item,
          shippingType: method === 'DROPSHIP' ? 'DIRECT_DROPSHIP' : 'VIA_WAREHOUSE',
          isDropship: method === 'DROPSHIP',
          shipmentSplits: nextSplits,
        };
      }),
    );
  };

  const handleSetSingleSplitMethod = (
    itemId: string,
    splitId: string,
    method: FulfillmentMethod,
  ) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const nextSplits = (item.shipmentSplits ?? []).map((sp) =>
          sp.id === splitId
            ? {
                ...sp,
                fulfillment_method: method,
                courier_service: method === 'DROPSHIP' ? null : sp.courier_service,
                net_logistics_cost: method === 'DROPSHIP' ? 0 : sp.net_logistics_cost,
              }
            : sp,
        );
        const allDropship =
          nextSplits.length > 0 && nextSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP');
        return {
          ...item,
          shippingType: allDropship ? 'DIRECT_DROPSHIP' : 'VIA_WAREHOUSE',
          isDropship: allDropship,
          shipmentSplits: nextSplits,
        };
      }),
    );
  };

  const handleToggleDelayed = (itemId: string, checked: boolean) => {
    if (checked) {
      setInvalidCogsItemIds((prev) => prev.filter((id) => id !== itemId));
    }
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
    const badCogsIds = myItems
      .filter(
        (item) =>
          item.pricingStatus !== 'Unable to Quote / Delayed' &&
          (!Number.isFinite(item.cogsIdr) || item.cogsIdr <= 0),
      )
      .map((item) => item.id);

    if (badCogsIds.length > 0) {
      setInvalidCogsItemIds(badCogsIds);
      const msg =
        'Unit COGS is mandatory and must be greater than Rp 0 before forwarding to Sales Admin.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    setInvalidCogsItemIds([]);

    for (const item of myItems) {
      if (item.pricingStatus === 'Unable to Quote / Delayed') continue;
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

      const itemSplits = (item.shipmentSplits ?? []).map((sp) => ({
        ...sp,
        fulfillment_method: (item.isNonPhysical
          ? 'DROPSHIP'
          : sp.fulfillment_method ?? 'WAREHOUSE') as FulfillmentMethod,
        courier_service:
          item.isNonPhysical || sp.fulfillment_method === 'DROPSHIP' ? null : sp.courier_service,
        net_logistics_cost:
          item.isNonPhysical || sp.fulfillment_method === 'DROPSHIP' ? 0 : sp.net_logistics_cost,
      }));
      const allSplitsDropship =
        itemSplits.length > 0 && itemSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP');

      const effectiveShippingType: ShippingType = item.isNonPhysical
        ? 'NON_PHYSICAL'
        : allSplitsDropship
        ? 'DIRECT_DROPSHIP'
        : 'VIA_WAREHOUSE';

      const isDropship = effectiveShippingType === 'DIRECT_DROPSHIP';
      const marginPct =
        item.markupPercent ??
        item.requestedMarginPercent ??
        getMinMarginPercent(item.category);
      const cofPct = calculateCofPercent(effectiveTopDays, item.category);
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
        shipmentSplits: itemSplits,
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
        {/* Compact Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                {rfq.rfqNumber}
              </span>
              <RevisionBadge
                revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
              />
              {rfq.quotations.length > 0 && (
                <span className="font-mono text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-full px-2.5 py-0.5 tabular-nums">
                  {rfq.quotations[rfq.quotations.length - 1].quotationNumber}
                </span>
              )}
              <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-xs font-sans font-medium text-amber-800">
                TOP {effectiveTopDays} Days
              </span>
              {(rfq.revisionNumber ?? rfq.negotiationRound ?? 0) > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-orange-200 bg-orange-50 text-xs font-medium text-orange-800">
                  Re-Negotiation Round #{rfq.revisionNumber ?? rfq.negotiationRound}
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1 break-words">{rfq.title}</h2>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span className="font-medium text-slate-700">{rfq.customerName}</span>
              <span aria-hidden="true">·</span>
              <span>Sales: {rfq.salesName}</span>
              <span className="truncate max-w-full" title={rfq.salesEmail}>
                ({rfq.salesEmail})
              </span>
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

          <div className="flex items-center gap-2 shrink-0">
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
            <button
              type="button"
              onClick={onClose}
              aria-label="Close pricing workspace"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form
          id="product-pricing-form"
          onSubmit={handleSubmitPricing}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {(rfq.hasRevisionRequest || (rfq.revisionHistory?.length ?? 0) > 0) && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-orange-900">
                  <AlertTriangle className="w-4 h-4 text-orange-600" />
                  <span>Sales Negotiation Revision Request</span>
                </div>
                <RevisionBadge
                  revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                  compact
                />
              </div>
              <p className="text-xs text-orange-800">
                {rfq.revisionSummary ||
                  'Sales flagged item(s) below for COGS adjustment or line-item removal.'}
              </p>
              {(rfq.revisionHistory?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-orange-200/80">
                  {[...(rfq.revisionHistory ?? [])].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="bg-white/90 border border-orange-200 rounded-lg px-3 py-2 text-[11px] text-orange-950 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          <span className="font-mono text-orange-800 mr-1.5">
                            {entry.revisionLabel || `Rev ${entry.revisionNumber}`}
                          </span>
                          requested by {entry.requestedByName}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {formatCompactTimestamp(entry.timestamp)}
                        </span>
                      </div>
                      {entry.note && <div className="text-slate-700">Note: {entry.note}</div>}
                      {entry.changes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {entry.changes.map((chg) => (
                            <span
                              key={`${entry.id}-${chg.itemId}`}
                              className="inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-900 tabular-nums"
                            >
                              <span className="font-semibold">{chg.itemTitle}:</span>
                              {chg.oldQty !== undefined &&
                                chg.newQty !== undefined &&
                                chg.oldQty !== chg.newQty && (
                                  <span>
                                    Qty {chg.oldQty}&rarr;{chg.newQty}
                                  </span>
                                )}
                              {chg.oldCogsIdr !== undefined &&
                                chg.newCogsIdr !== undefined &&
                                chg.oldCogsIdr !== chg.newCogsIdr && (
                                  <span>
                                    COGS {formatIdr(chg.oldCogsIdr)}&rarr;
                                    {formatIdr(chg.newCogsIdr)}
                                  </span>
                                )}
                              {chg.oldMarginPct !== undefined &&
                                chg.newMarginPct !== undefined &&
                                Math.abs(chg.oldMarginPct - chg.newMarginPct) > 0.001 && (
                                  <span>
                                    Margin {chg.oldMarginPct}%&rarr;{chg.newMarginPct}%
                                  </span>
                                )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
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

                          {/* COGS & Price Valid Until & Item Options */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
                            <div className="min-w-0">
                              <div className="h-6 flex items-center gap-2 mb-1 min-w-0">
                                <label
                                  htmlFor={`cogs-input-${item.id}`}
                                  className="text-xs font-medium text-slate-700 whitespace-nowrap"
                                >
                                  Unit COGS (IDR) <span className="text-rose-600">*</span>
                                </label>
                                <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap shrink-0">
                                  Excl. PPN
                                </span>
                              </div>
                              <input
                                id={`cogs-input-${item.id}`}
                                type="number"
                                min={1}
                                step={10000}
                                value={item.cogsIdr}
                                onChange={(e) => {
                                  const nextCogs = Math.max(
                                    0,
                                    Number.parseInt(e.target.value, 10) || 0,
                                  );
                                  handleFieldChange(item.id, 'cogsIdr', nextCogs);
                                  if (nextCogs > 0) {
                                    setInvalidCogsItemIds((prev) =>
                                      prev.filter((id) => id !== item.id),
                                    );
                                  }
                                }}
                                className={`w-full h-10 rounded-lg border px-3 text-sm font-sans tabular-nums focus:outline-none focus:ring-2 ${
                                  invalidCogsItemIds.includes(item.id)
                                    ? 'border-rose-500 bg-rose-50 text-rose-900 focus:ring-rose-500'
                                    : 'border-slate-300 text-slate-900 focus:ring-blue-600'
                                }`}
                              />
                              {invalidCogsItemIds.includes(item.id) && (
                                <div className="text-[11px] font-semibold text-rose-600 mt-1">
                                  Unit COGS must be greater than Rp 0.
                                </div>
                              )}
                              <div className="text-xs font-sans text-slate-600 mt-1.5 tabular-nums">
                                {formatIdr(item.cogsIdr)} / unit · Total{' '}
                                {formatIdr(item.cogsIdr * item.quantity)}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Excludes PPN — calculated by Sales Admin
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="h-6 flex items-center mb-1 min-w-0">
                                <label
                                  htmlFor={`valid-until-input-${item.id}`}
                                  className="text-xs font-medium text-slate-700 whitespace-nowrap"
                                >
                                  Price Valid Until <span className="text-rose-600">*</span>
                                </label>
                              </div>
                              <input
                                id={`valid-until-input-${item.id}`}
                                type="date"
                                value={item.priceValidUntil}
                                onChange={(e) =>
                                  handleFieldChange(item.id, 'priceValidUntil', e.target.value)
                                }
                                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-sans font-medium tabular-nums">
                                  Sales Margin: {(item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category))}%
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-sans font-medium tabular-nums">
                                  CoF: {calculateCofPercent(effectiveTopDays, item.category).toFixed(2)}%
                                </span>
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="h-6 flex items-center mb-1 min-w-0">
                                <span className="text-xs font-medium text-slate-700 whitespace-nowrap">
                                  Item Options
                                </span>
                              </div>
                              <div className="min-h-10 flex flex-col justify-center gap-1.5">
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
                          </div>

                          {/* Per-Location Dropship Checklist & Warehouse Routing */}
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                            {(() => {
                              const itemSplits = item.shipmentSplits ?? [];
                              const dropshipCount = itemSplits.filter(
                                (sp) => sp.fulfillment_method === 'DROPSHIP',
                              ).length;
                              const warehouseCount = itemSplits.length - dropshipCount;
                              const allDropship =
                                itemSplits.length > 0 && dropshipCount === itemSplits.length;
                              return (
                                <>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                        <MapPin className="w-3.5 h-3.5 text-blue-600" />
                                        <span>
                                          Per-Location Fulfillment &amp; Dropship Routing{' '}
                                          {!item.isNonPhysical && (
                                            <span className="text-rose-600">*</span>
                                          )}
                                        </span>
                                      </span>
                                      <p className="text-[11px] text-slate-500 mt-0.5">
                                        Locations marked <strong>Dropship</strong> lock logistics at Rp 0 &amp; are excluded from Sales Admin. Locations marked <strong>Via Warehouse</strong> are queued to Sales Admin.
                                      </p>
                                    </div>
                                    {item.isNonPhysical ? (
                                      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-white text-slate-700 border-slate-300">
                                        Non-Physical (No Shipping)
                                      </span>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-2">
                                        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-900 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={allDropship}
                                            onChange={(e) =>
                                              handleSetAllSplitsMethod(
                                                item.id,
                                                e.target.checked ? 'DROPSHIP' : 'WAREHOUSE',
                                              )
                                            }
                                            className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-600"
                                          />
                                          <span>All Locations Dropship</span>
                                        </label>
                                        <span className="text-[11px] font-medium px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 tabular-nums">
                                          {warehouseCount} Warehouse · {dropshipCount} Dropship
                                        </span>
                                      </div>
                                    )}
                                  </div>

                                  {!item.isNonPhysical && isLoadingSplits && itemSplits.length === 0 && (
                                    <div className="px-3 py-2 text-xs text-slate-500 bg-white border border-slate-200 rounded-lg">
                                      Loading delivery split locations from Supabase...
                                    </div>
                                  )}
                                  {!item.isNonPhysical && !isLoadingSplits && itemSplits.length === 0 && (
                                    <div className="px-3 py-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg">
                                      No delivery split locations found in database for this SKU.
                                    </div>
                                  )}
                                  {!item.isNonPhysical && itemSplits.length > 0 && (
                                    <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
                                      <table className="w-full text-left border-collapse text-xs">
                                        <thead className="bg-slate-100/70 text-slate-600 border-b border-slate-200">
                                          <tr>
                                            <th className="py-2 px-3 font-semibold">Destination</th>
                                            <th className="py-2 px-3 font-semibold">Postal</th>
                                            <th className="py-2 px-3 font-semibold">Delivery Address</th>
                                            <th className="py-2 px-3 font-semibold text-right">Qty</th>
                                            <th className="py-2 px-3 font-semibold text-right">
                                              Dropship vs Via Warehouse
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {itemSplits.map((sp) => {
                                            const isDropshipSplit =
                                              sp.fulfillment_method === 'DROPSHIP';
                                            return (
                                              <tr key={sp.id}>
                                                <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                                                  {sp.destination_city || '—'}
                                                  {sp.destination_province
                                                    ? `, ${sp.destination_province}`
                                                    : ''}
                                                </td>
                                                <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                                                  {sp.postal_code || '—'}
                                                </td>
                                                <td className="py-2 px-3 text-slate-600 break-words">
                                                  {sp.delivery_address || '—'}
                                                </td>
                                                <td className="py-2 px-3 text-right font-semibold tabular-nums text-slate-900">
                                                  {sp.split_qty}
                                                </td>
                                                <td className="py-2 px-3 text-right whitespace-nowrap">
                                                  <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleSetSingleSplitMethod(
                                                          item.id,
                                                          sp.id,
                                                          'DROPSHIP',
                                                        )
                                                      }
                                                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                                                        isDropshipSplit
                                                          ? 'bg-emerald-600 text-white'
                                                          : 'text-slate-600 hover:text-slate-900'
                                                      }`}
                                                    >
                                                      Dropship (Rp 0)
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleSetSingleSplitMethod(
                                                          item.id,
                                                          sp.id,
                                                          'WAREHOUSE',
                                                        )
                                                      }
                                                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                                                        !isDropshipSplit
                                                          ? 'bg-sky-600 text-white'
                                                          : 'text-slate-600 hover:text-slate-900'
                                                      }`}
                                                    >
                                                      Via Warehouse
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
                                </>
                              );
                            })()}
                          </div>

                          {/* Dimensions, Weight & DG Level (Entered ONCE per SKU) */}
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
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
                            <div className="min-w-0 col-span-2 sm:col-span-1">
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                DG Level
                              </label>
                              <select
                                disabled={item.isNonPhysical}
                                value={item.dgLevel ?? 0}
                                onChange={(e) =>
                                  handleFieldChange(
                                    item.id,
                                    'dgLevel',
                                    Number(e.target.value) as DgLevel,
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-sans text-slate-900 bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              >
                                <option value={0}>0 — Non-DG</option>
                                <option value={1}>1 — Liquids &gt; 100ml</option>
                                <option value={2}>2 — Lithium / Flammable</option>
                              </select>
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
                    <div className="space-y-3">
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

                      {!item.isNonPhysical && (item.shipmentSplits ?? []).length > 0 && (
                        <div className="border border-slate-200 rounded-lg bg-white overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                              <tr>
                                <th className="py-1.5 px-3 font-semibold">Destination</th>
                                <th className="py-1.5 px-3 font-semibold">Postal</th>
                                <th className="py-1.5 px-3 font-semibold">Delivery Address</th>
                                <th className="py-1.5 px-3 font-semibold text-right">Qty</th>
                                <th className="py-1.5 px-3 font-semibold text-right">Routing</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {(item.shipmentSplits ?? []).map((sp) => (
                                <tr key={sp.id}>
                                  <td className="py-1.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                                    {sp.destination_city || 'Jakarta'}
                                    {sp.destination_province ? `, ${sp.destination_province}` : ''}
                                  </td>
                                  <td className="py-1.5 px-3 font-mono tabular-nums text-slate-600">
                                    {sp.postal_code || '—'}
                                  </td>
                                  <td className="py-1.5 px-3 text-slate-600 break-words">
                                    {sp.delivery_address || '—'}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-semibold tabular-nums text-slate-900">
                                    {sp.split_qty}
                                  </td>
                                  <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                    <span
                                      className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                                        sp.fulfillment_method === 'DROPSHIP'
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : 'bg-sky-50 text-sky-700 border border-sky-200'
                                      }`}
                                    >
                                      {sp.fulfillment_method === 'DROPSHIP' ? 'Dropship' : 'Via Warehouse'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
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
