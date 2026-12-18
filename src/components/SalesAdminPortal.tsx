import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileDown,
  Inbox,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import { useClientPagination } from '../hooks/usePaginatedRfqs';
import {
  fetchActiveBuilderDataFromDb,
  lookupShippingRatesFromJakarta,
  saveSplitLogisticsAndMarkSkuDone,
} from '../lib/multiLocationRfq';
import { fetchRfqDetailFromDb } from '../lib/supabaseData';
import { toast } from '../lib/toast';
import {
  AppUser,
  Customer,
  DgLevel,
  QuotationBatch,
  QuotationRequest,
  RFQ,
  RfqItem,
  RfqShipmentSplit,
  RfqSkuItem,
  ShippingRateLookupRow,
} from '../types/rfq';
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
  isItemPricedByProduct,
  isItemPricedForCustomerQuote,
  rfqNeedsReassignment,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import {
  COURIER_RATE_PRESETS,
  calculateSplitLogistics,
  getCorporateDiscountDefault,
  isJabodetabekLocation,
  ShipmentLogisticsResult,
} from '../utils/shipmentCalculator';
import { BuilderErrorBoundary } from './BuilderErrorBoundary';
import { MultiLocationRfqWorkspace } from './MultiLocationRfqWorkspace';
import { QuotationBatchExtraMeta, QuotationPreviewModal } from './QuotationPreviewModal';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ShipmentCalculatorView } from './ShipmentCalculatorView';
import { RevisionBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

export type SalesAdminTab = 'multiloc' | 'incoming' | 'builder' | 'calculator';

interface SalesAdminPortalProps {
  currentUser: AppUser;
  allRfqs: RFQ[];
  users: AppUser[];
  customers?: Customer[];
  activeTab: SalesAdminTab;
  selectedRequestId: string | null;
  selectedRfqId?: string | null;
  onSelectRequestId: (reqId: string | null) => void;
  onSelectRfqId?: (rfqId: string | null) => void;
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
  onAssignSharedPoolRfq?: (rfqId: string, salesAdminId: string) => void;
  onOpenBuilderForRfq?: (rfqId: string) => void;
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

type SplitRateSource = 'db_saved' | 'lookup' | 'preset' | 'manual';

interface BuilderSplitDraft {
  splitId: string;
  courier_service: string;
  base_rate_per_kg: number;
  min_weight_kg: number;
  min_charge: number | null;
  corporate_discount_pct: number;
  use_insurance: boolean;
  wooden_packing: boolean;
  require_physical_pod: boolean;
  rateSource: SplitRateSource;
}

function getSplitPresetFallback(courierService: string, sp: RfqShipmentSplit) {
  const preset = COURIER_RATE_PRESETS.find(
    (p) => p.courierService.toLowerCase() === courierService.trim().toLowerCase(),
  );
  if (!preset) return null;
  const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
  return {
    courier_service: preset.courierService,
    rate_per_kg: isJabo ? preset.jabodetabekRatePerKg : preset.outsideJabodetabekRatePerKg,
    min_weight_kg: preset.minWeightKg,
    min_charge: preset.minCharge,
    corporate_discount_pct: getCorporateDiscountDefault(preset.courierService),
  };
}

export function SalesAdminPortal({
  currentUser,
  allRfqs,
  users,
  customers = INITIAL_CUSTOMERS,
  activeTab,
  selectedRequestId,
  selectedRfqId = null,
  onSelectRequestId,
  onSelectRfqId,
  onChangeTab,
  onAcceptRequest,
  onPublishQuotation,
  onAssignSharedPoolRfq,
  onOpenBuilderForRfq,
  onOpenExport,
}: SalesAdminPortalProps) {
  const resolveEffectiveTopDays = (rfq?: Pick<RFQ, 'topDays' | 'customerId' | 'customerName'> | null) => {
    if (!rfq) return 0;
    if (rfq.topDays !== null && rfq.topDays !== undefined) {
      return Number(rfq.topDays) || 0;
    }
    const matched = (customers ?? []).find(
      (c) =>
        (c?.id ?? '').toLowerCase() === (rfq.customerId || '').toLowerCase() ||
        (c?.companyName ?? '').trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
    );
    if (matched && matched.topDays !== null && matched.topDays !== undefined) {
      return Number(matched.topDays) || 0;
    }
    return 0;
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [queueFilter, setQueueFilter] = useState<'all' | 'mine' | 'team'>('all');
  const incomingContainerRef = useRef<HTMLElement>(null);
  const completedIncomingRef = useRef<HTMLElement>(null);
  const completedBuilderRef = useRef<HTMLElement>(null);

  // Extract IN_PROGRESS / assigned requests visible to this Sales Admin (claimed or auto-assigned from pool or direct), plus completed batches.
  // Unassigned UNASSIGNED / BROADCAST RFQs belong in Shared-Pool Multi-Loc.
  const { incomingRows, myInProgressRows, completedBatches } = useMemo(() => {
    const incoming: RequestWithRfq[] = [];
    const inProgress: RequestWithRfq[] = [];
    const completed: Array<{ rfq: RFQ; batch: QuotationBatch }> = [];

    const isClosedRfqStatus = (status: RFQ['status'] | undefined) =>
      status === 'Win' ||
      status === 'Loss' ||
      status === 'On-Going Negotiation' ||
      status === 'Quotation Ready / On-Going Negotiation';

    for (const rfq of allRfqs ?? []) {
      if (!rfq) continue;
      const isRfqCompleted = rfq.costCalcStatus === 'COMPLETED' || isClosedRfqStatus(rfq.status);
      let addedIncomingForRfq = false;

      for (const req of rfq.quotationRequests ?? []) {
        if (!req) continue;
        if (req.status === 'Completed') continue;

        const isDirectAssigned =
          req.assignmentMode === 'DIRECT' && Boolean(req.assignedSalesAdminId);
        const isInProgressReq = req.status === 'Quotation In Progress';
        const isRfqAssignedInProgress =
          rfq.costCalcStatus === 'IN_PROGRESS' || Boolean(rfq.assignedSalesAdminId);

        const isAssignedOrInProgress =
          !isRfqCompleted &&
          (isInProgressReq ||
            (isDirectAssigned && req.status === 'Waiting Sales Admin') ||
            (isRfqAssignedInProgress && req.status === 'Waiting Sales Admin'));

        if (isAssignedOrInProgress) {
          const resolvedAdminId =
            req.claimedBySalesAdminId ||
            req.assignedSalesAdminId ||
            rfq.assignedSalesAdminId ||
            undefined;
          const resolvedAdminUser = resolvedAdminId
            ? users.find((u) => u.id === resolvedAdminId)
            : undefined;
          const normalizedReq: QuotationRequest = {
            ...req,
            assignedSalesAdminId: req.assignedSalesAdminId ?? resolvedAdminId,
            assignedSalesAdminName:
              req.assignedSalesAdminName ?? resolvedAdminUser?.name ?? req.claimedBySalesAdminName,
            claimedBySalesAdminId: req.claimedBySalesAdminId ?? resolvedAdminId,
            claimedBySalesAdminName:
              req.claimedBySalesAdminName ?? resolvedAdminUser?.name ?? req.assignedSalesAdminName,
          };
          incoming.push({ rfq, request: normalizedReq });
          addedIncomingForRfq = true;

          const isMine =
            normalizedReq.claimedBySalesAdminId === currentUser.id ||
            normalizedReq.assignedSalesAdminId === currentUser.id;
          if (isMine && isInProgressReq) {
            inProgress.push({ rfq, request: normalizedReq });
          }
        }
      }

      // Also include RFQs claimed/auto-assigned in Shared-Pool (IN_PROGRESS / assignedSalesAdminId) even if quotationRequests is empty
      if (
        !addedIncomingForRfq &&
        !isRfqCompleted &&
        (rfq.costCalcStatus === 'IN_PROGRESS' || Boolean(rfq.assignedSalesAdminId))
      ) {
        const assignedAdminId = rfq.assignedSalesAdminId || currentUser.id;
        const assignedAdmin = users.find((u) => u.id === assignedAdminId);
        const safeItems = rfq.items ?? [];
        const safeRfqNumber = rfq.rfqNumber || rfq.id || 'RFQ';
        const nextBatchNum = (rfq.quotations?.length ?? 0) + 1;
        const syntheticReq: QuotationRequest = {
          id: `pool-req-${rfq.id}`,
          rfqId: rfq.id,
          quotationNumber: `${safeRfqNumber.replace(/^RFQ-/i, 'QUO-')}-B${nextBatchNum}`,
          batchNumber: nextBatchNum,
          assignmentMode: 'DIRECT',
          assignedSalesAdminId: assignedAdminId,
          assignedSalesAdminName: assignedAdmin?.name ?? 'Sales Admin',
          claimedBySalesAdminId: assignedAdminId,
          claimedBySalesAdminName: assignedAdmin?.name ?? 'Sales Admin',
          status: 'Quotation In Progress',
          createdAt: rfq.updatedAt || rfq.createdAt || new Date().toISOString(),
          acceptedAt: rfq.assignedAt || rfq.updatedAt || new Date().toISOString(),
          requestedBySalesId: rfq.salesId ?? '',
          requestedBySalesName: rfq.salesName ?? '',
          itemIds: safeItems.map((i) => i.id),
          itemConfigs: safeItems.map((item) => {
            const marginPct =
              item.requestedMarginPercent ??
              item.markupPercent ??
              getMinMarginPercent(item.category);
            return {
              itemId: item.id,
              requestedMarginPercent: marginPct,
              targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
              salesNote: item.salesNotes || item.salesAdminRequestNote || '',
            };
          }),
          includeTaxPpn: rfq.includeTaxPpn ?? true,
          needsShippingCalc: true,
        };
        incoming.push({ rfq, request: syntheticReq });
        if (assignedAdminId === currentUser.id) {
          inProgress.push({ rfq, request: syntheticReq });
        }
      }

      for (const batch of rfq.quotations ?? []) {
        if (batch && batch.salesAdminId === currentUser.id) {
          completed.push({ rfq, batch });
        }
      }
    }

    incoming.sort((a, b) =>
      (b.request?.acceptedAt || b.request?.createdAt || '').localeCompare(
        a.request?.acceptedAt || a.request?.createdAt || '',
      ),
    );
    inProgress.sort((a, b) =>
      (b.request?.acceptedAt || b.request?.createdAt || '').localeCompare(
        a.request?.acceptedAt || a.request?.createdAt || '',
      ),
    );
    completed.sort((a, b) => (b.batch?.createdAt ?? '').localeCompare(a.batch?.createdAt ?? ''));

    return {
      incomingRows: incoming,
      myInProgressRows: inProgress,
      completedBatches: completed,
    };
  }, [allRfqs, currentUser.id, users]);

  const isRowAssignedToMe = (rfq: RFQ, request: QuotationRequest) => {
    const assigneeId =
      request.claimedBySalesAdminId || request.assignedSalesAdminId || rfq.assignedSalesAdminId;
    return assigneeId === currentUser.id;
  };

  // Filtered Incoming Rows (Assigned & In-Progress)
  const filteredIncoming = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (incomingRows ?? []).filter(({ rfq, request }) => {
      if (!rfq || !request) return false;
      const assigneeId =
        request.claimedBySalesAdminId || request.assignedSalesAdminId || rfq.assignedSalesAdminId;
      const isMine = assigneeId === currentUser.id;
      if (queueFilter === 'mine' && !isMine) return false;
      if (queueFilter === 'team' && isMine) return false;

      if (!q) return true;
      return (
        (rfq.rfqNumber ?? '').toLowerCase().includes(q) ||
        (request.quotationNumber ?? '').toLowerCase().includes(q) ||
        (rfq.title ?? '').toLowerCase().includes(q) ||
        (rfq.customerName ?? '').toLowerCase().includes(q) ||
        (rfq.salesName ?? '').toLowerCase().includes(q) ||
        (request.assignedSalesAdminName ?? '').toLowerCase().includes(q) ||
        (request.claimedBySalesAdminName ?? '').toLowerCase().includes(q)
      );
    });
  }, [incomingRows, queueFilter, searchQuery, currentUser.id]);

  const incomingPagination = useClientPagination(
    filteredIncoming,
    [queueFilter, searchQuery, activeTab],
    20,
  );

  const completedPagination = useClientPagination(completedBatches, [activeTab], 20);

  const [itemDrafts, setItemDrafts] = useState<Record<string, BuilderItemDraft>>({});
  const [ppnRate, setPpnRate] = useState<number>(11);
  const [otherCostIdr, setOtherCostIdr] = useState<number>(0);
  const [otherCostDescription, setOtherCostDescription] = useState<string>('');
  const [otherCostError, setOtherCostError] = useState<string>('');
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [publishNotice, setPublishNotice] = useState<string>('');
  const [calculatorTargetItem, setCalculatorTargetItem] = useState<RfqItem | null>(null);

  // Per-location rfq_sku_items + rfq_shipment_splits state for Active Quotation Builder
  const [directBuilderRfq, setDirectBuilderRfq] = useState<RFQ | null>(null);
  const [builderLoadState, setBuilderLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>(
    'idle',
  );
  const [builderLoadError, setBuilderLoadError] = useState<string>('');
  const [builderReloadTick, setBuilderReloadTick] = useState<number>(0);
  const [dbSkuItems, setDbSkuItems] = useState<RfqSkuItem[]>([]);
  const [dbSplits, setDbSplits] = useState<RfqShipmentSplit[]>([]);
  const [splitDrafts, setSplitDrafts] = useState<Record<string, BuilderSplitDraft>>({});
  const [ratesBySplit, setRatesBySplit] = useState<Record<string, ShippingRateLookupRow[]>>({});
  const [loadingSplitRates, setLoadingSplitRates] = useState<boolean>(false);
  const [openCompareSplitId, setOpenCompareSplitId] = useState<string | null>(null);
  const prevBuilderReqIdRef = useRef<string | null>(null);
  const prevDraftRfqIdRef = useRef<string | null>(null);

  const allBuilderTargets: RequestWithRfq[] = useMemo(() => {
    const base = [...(myInProgressRows ?? [])];
    const seenRfqIds = new Set(base.map((b) => b.rfq.id));

    const makeSyntheticRequest = (rfq: RFQ): QuotationRequest => {
      const safeItems = (rfq.items ?? []).filter((i) => isItemPricedByProduct(i));
      const safeRfNumber = rfq.rfqNumber || rfq.id || 'RFQ';
      return {
        id: `pool-req-${rfq.id}`,
        rfqId: rfq.id,
        quotationNumber: `${safeRfNumber.replace(/^RFQ-/i, 'QUO-')}-B${(rfq.quotations?.length ?? 0) + 1}`,
        batchNumber: (rfq.quotations?.length ?? 0) + 1,
        assignmentMode: 'DIRECT',
        assignedSalesAdminId: currentUser.id,
        assignedSalesAdminName: currentUser.name,
        claimedBySalesAdminId: currentUser.id,
        claimedBySalesAdminName: currentUser.name,
        status: 'Quotation In Progress',
        createdAt: rfq.updatedAt || rfq.createdAt || new Date().toISOString(),
        acceptedAt: rfq.assignedAt || rfq.updatedAt || new Date().toISOString(),
        requestedBySalesId: rfq.salesId ?? '',
        requestedBySalesName: rfq.salesName ?? '',
        itemIds: safeItems.map((i) => i.id),
        itemConfigs: safeItems.map((item) => {
          const marginPct =
            item.requestedMarginPercent ??
            item.markupPercent ??
            getMinMarginPercent(item.category);
          return {
            itemId: item.id,
            requestedMarginPercent: marginPct,
            targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
            salesNote: item.salesNotes || item.salesAdminRequestNote || '',
          };
        }),
        includeTaxPpn: rfq.includeTaxPpn ?? true,
        needsShippingCalc: true,
      };
    };

    const candidates: RFQ[] = [];
    if (directBuilderRfq) candidates.push(directBuilderRfq);
    for (const rfq of allRfqs ?? []) {
      if (!rfq) continue;
      if (
        rfq.id === selectedRfqId ||
        rfq.rfqNumber === selectedRfqId ||
        (rfq.assignedSalesAdminId === currentUser.id && rfq.costCalcStatus !== 'COMPLETED')
      ) {
        candidates.push(rfq);
      }
    }

    for (const rfq of candidates) {
      if (!rfq || seenRfqIds.has(rfq.id)) continue;
      seenRfqIds.add(rfq.id);
      const existingReq =
        (rfq.quotationRequests ?? []).find((q) => q?.status === 'Quotation In Progress') ??
        (rfq.quotationRequests ?? []).find((q) => q?.status !== 'Completed');
      base.push({
        rfq,
        request: existingReq ?? makeSyntheticRequest(rfq),
      });
    }

    return base;
  }, [myInProgressRows, allRfqs, directBuilderRfq, selectedRfqId, currentUser.id, currentUser.name]);

  // Active Request for Builder Tab (supports both Incoming requests and claimed Shared-Pool RFQs)
  const activeBuilderTarget: RequestWithRfq | null = useMemo(() => {
    let chosen: RequestWithRfq | null = null;
    if (selectedRfqId) {
      chosen =
        allBuilderTargets.find(
          (r) => r.rfq.id === selectedRfqId || r.rfq.rfqNumber === selectedRfqId,
        ) ?? null;
    }
    if (!chosen && selectedRequestId) {
      chosen = allBuilderTargets.find((r) => r.request.id === selectedRequestId) ?? null;
    }
    if (!chosen) {
      chosen = allBuilderTargets[0] ?? null;
    }
    if (!chosen) return null;

    const rfqToUse =
      directBuilderRfq &&
      (directBuilderRfq.id === chosen.rfq.id || directBuilderRfq.rfqNumber === chosen.rfq.rfqNumber)
        ? directBuilderRfq
        : chosen.rfq;
    const safeItems = rfqToUse.items ?? [];
    const reqItemIds = chosen.request?.itemIds ?? [];
    const itemIds = reqItemIds.length > 0 ? reqItemIds : safeItems.map((i) => i.id);
    return {
      rfq: {
        ...rfqToUse,
        items: safeItems,
        quotations: rfqToUse.quotations ?? [],
        quotationRequests: rfqToUse.quotationRequests ?? [],
      },
      request: {
        ...chosen.request,
        itemIds,
        itemConfigs: chosen.request?.itemConfigs ?? [],
      },
    };
  }, [allBuilderTargets, selectedRfqId, selectedRequestId, directBuilderRfq]);

  const targetBuilderRfqId = selectedRfqId ?? activeBuilderTarget?.rfq?.id ?? null;

  // Directly hydrate RFQ header, rfq_sku_items (COGS, dims, weight, DG), and WAREHOUSE splits from Supabase
  useEffect(() => {
    if (activeTab !== 'builder' || !targetBuilderRfqId) {
      setBuilderLoadState('idle');
      setBuilderLoadError('');
      return;
    }
    let active = true;
    setBuilderLoadState('loading');
    setBuilderLoadError('');

    void Promise.all([
      fetchRfqDetailFromDb(targetBuilderRfqId),
      fetchActiveBuilderDataFromDb(targetBuilderRfqId),
    ])
      .then(([detailRfq, builderData]) => {
        if (!active) return;

        if (!builderData.ok && !detailRfq) {
          setBuilderLoadState('error');
          setBuilderLoadError(
            builderData.error || `Unable to load RFQ (${targetBuilderRfqId}) from Supabase.`,
          );
          return;
        }

        const safeAllRfqs = allRfqs ?? [];
        const baseFromList =
          safeAllRfqs.find(
            (r) => r.id === targetBuilderRfqId || r.rfqNumber === targetBuilderRfqId,
          ) ?? null;

        let baseRfq: RFQ | null = detailRfq ?? baseFromList;

        // Synthesize minimal RFQ from rfqs header + rfq_sku_items + rfq_shipment_splits if not present locally
        if (!baseRfq && builderData.header) {
          const hdr = builderData.header;
          const nowIso = hdr.created_at || new Date().toISOString();
          const topDaysVal = Number(hdr.top_days ?? 0);
          const synthItems: RfqItem[] = (builderData.skuItems ?? []).map((sku, idx) => {
            const skuSplits = (builderData.allSplits ?? []).filter(
              (sp) => sp.rfq_sku_item_id === sku.id,
            );
            const hasWh = skuSplits.some((sp) => (sp.fulfillment_method ?? 'WAREHOUSE') === 'WAREHOUSE');
            const skuCogs = Number(sku.unit_cogs ?? 0);
            const isSkuPriced = skuCogs > 0;
            return {
              id: sku.id || `sku-item-${idx + 1}`,
              category: 'IT & Peripherals',
              assignedPicId: '',
              assignedPicName: '',
              title: sku.item_name || sku.sku_code || `SKU #${idx + 1}`,
              blibliSku: sku.sku_code || undefined,
              quantity: Math.max(1, Number(sku.total_qty ?? 1)),
              estimatedQuotationDate: '',
              pricingStatus: isSkuPriced ? 'Priced' : 'Pending Pricing',
              cogsIdr: skuCogs,
              weightKg: Number(sku.actual_weight_kg ?? 0),
              lengthCm: Number(sku.length_cm ?? 0),
              widthCm: Number(sku.width_cm ?? 0),
              heightCm: Number(sku.height_cm ?? 0),
              dgLevel: ([0, 1, 2].includes(Number(sku.dg_level)) ? Number(sku.dg_level) : 0) as DgLevel,
              requestedMarginPercent: Number(sku.target_margin_pct ?? 8),
              markupPercent: Number(sku.target_margin_pct ?? 8),
              cofPercent: calculateCofPercent(topDaysVal, 'IT & Peripherals'),
              priceValidUntil: '',
              productNotes: '',
              attachments: [],
              isPriced: isSkuPriced,
              isNonPhysical: false,
              revisionRequested: false,
              revisionNote: '',
              shippingType: hasWh ? 'VIA_WAREHOUSE' : 'DIRECT_DROPSHIP',
              hasMultipleLocations: skuSplits.length > 1,
              shipmentSplits: skuSplits,
            };
          });

          baseRfq = {
            id: hdr.id,
            rfqNumber: hdr.rfq_number || hdr.id,
            title: hdr.title || 'Multi-Location RFQ',
            createdDate: nowIso.slice(0, 10),
            createdAt: nowIso,
            updatedAt: nowIso,
            customerId: '',
            customerName: hdr.customer_name || '',
            customerAddress: '',
            customerPicEmail: '',
            salesId: hdr.sales_id || '',
            salesEmail: '',
            salesName: hdr.sales_name || '',
            salesSector: 'Commercial',
            topDays: topDaysVal,
            status: 'Quotation In Progress',
            includeTaxPpn: true,
            hasRevisionRequest: false,
            assignedSalesAdminId: hdr.assigned_sales_admin_id ?? currentUser.id,
            costCalcStatus: hdr.cost_calc_status ?? 'IN_PROGRESS',
            assignedAt: hdr.assigned_at ?? null,
            costCompletedAt: hdr.cost_completed_at ?? null,
            items: synthItems,
            acceptedByPicIds: [],
            quotations: [],
            quotationRequests: [],
          };
        }

        if (baseRfq) {
          const safeDbSkus = builderData.skuItems ?? [];
          const safeDbSplits = builderData.allSplits ?? [];
          const usedSkuIds = new Set<string>();
          const enrichedItems = (baseRfq.items ?? []).map((item, idx) => {
            const expectedCode = `sku-${baseRfq!.rfqNumber ?? baseRfq!.id}-${idx + 1}`.toLowerCase();
            const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
            const titleNorm = (item.title || '').trim().toLowerCase();
            const origNorm = (item.originalItemName || '').trim().toLowerCase();

            const matchedSku =
              safeDbSkus.find(
                (s) =>
                  !usedSkuIds.has(s.id) &&
                  itemSkuCode &&
                  (s.sku_code ?? '').toLowerCase() === itemSkuCode,
              ) ??
              safeDbSkus.find(
                (s) =>
                  !usedSkuIds.has(s.id) &&
                  ((s.item_name ?? '').trim().toLowerCase() === titleNorm ||
                    (origNorm && (s.item_name ?? '').trim().toLowerCase() === origNorm)),
              ) ??
              safeDbSkus.find(
                (s) => !usedSkuIds.has(s.id) && (s.sku_code ?? '').toLowerCase() === expectedCode,
              ) ??
              (safeDbSkus[idx] && !usedSkuIds.has(safeDbSkus[idx].id)
                ? safeDbSkus[idx]
                : undefined);

            if (!matchedSku) return item;
            usedSkuIds.add(matchedSku.id);
            const itemSplits = safeDbSplits.filter(
              (sp) => sp.rfq_sku_item_id === matchedSku.id,
            );
            const hasWarehouseSplit = itemSplits.some(
              (sp) => (sp.fulfillment_method ?? 'WAREHOUSE') === 'WAREHOUSE',
            );

            return {
              ...item,
              cogsIdr: (item.cogsIdr ?? 0) > 0 ? item.cogsIdr : Number(matchedSku.unit_cogs ?? 0),
              weightKg:
                Number(matchedSku.actual_weight_kg ?? 0) > 0
                  ? Number(matchedSku.actual_weight_kg)
                  : Number(item.weightKg ?? 0),
              lengthCm:
                Number(matchedSku.length_cm ?? 0) > 0
                  ? Number(matchedSku.length_cm)
                  : Number(item.lengthCm ?? 0),
              widthCm:
                Number(matchedSku.width_cm ?? 0) > 0
                  ? Number(matchedSku.width_cm)
                  : Number(item.widthCm ?? 0),
              heightCm:
                Number(matchedSku.height_cm ?? 0) > 0
                  ? Number(matchedSku.height_cm)
                  : Number(item.heightCm ?? 0),
              dgLevel: (matchedSku.dg_level ?? item.dgLevel ?? 0) as DgLevel,
              shippingType: item.isNonPhysical
                ? ('NON_PHYSICAL' as const)
                : hasWarehouseSplit
                ? ('VIA_WAREHOUSE' as const)
                : item.shippingType,
              shipmentSplits: itemSplits.length > 0 ? itemSplits : item.shipmentSplits ?? [],
            };
          });

          setDirectBuilderRfq({
            ...baseRfq,
            topDays:
              builderData.header?.top_days !== undefined
                ? builderData.header.top_days
                : baseRfq.topDays,
            assignedSalesAdminId:
              builderData.header?.assigned_sales_admin_id ?? baseRfq.assignedSalesAdminId,
            costCalcStatus: builderData.header?.cost_calc_status ?? baseRfq.costCalcStatus,
            items: enrichedItems,
            quotations: baseRfq.quotations ?? [],
            quotationRequests: baseRfq.quotationRequests ?? [],
          });
        }

        setDbSkuItems(builderData.skuItems ?? []);
        setDbSplits(builderData.allSplits ?? []);
        setBuilderLoadState(builderData.ok ? 'loaded' : 'error');
        if (!builderData.ok && builderData.error) {
          setBuilderLoadError(builderData.error);
        }
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unexpected error loading Quotation Builder data.';
        console.error('[SalesAdminPortal] builder hydration exception:', err);
        toast.error(msg);
        setBuilderLoadState('error');
        setBuilderLoadError(msg);
      });

    return () => {
      active = false;
    };
  }, [activeTab, targetBuilderRfqId, builderReloadTick, allRfqs, currentUser.id]);

  // Initialize / update item drafts whenever activeBuilderTarget or freshly loaded DB SKU COGS change
  const dbSkuCogsKey = useMemo(
    () => (dbSkuItems ?? []).map((s) => `${s.id}:${s.unit_cogs}`).join('|'),
    [dbSkuItems],
  );

  useEffect(() => {
    if (!activeBuilderTarget) return;
    const { rfq, request } = activeBuilderTarget;
    const isNewRfq = prevDraftRfqIdRef.current !== rfq.id;
    prevDraftRfqIdRef.current = rfq.id;

    setItemDrafts((prev) => {
      const nextDrafts: Record<string, BuilderItemDraft> = isNewRfq ? {} : { ...prev };
      const reqItemIds = request?.itemIds ?? [];
      const reqConfigs = request?.itemConfigs ?? [];

      for (const item of rfq.items ?? []) {
        if (!item || (reqItemIds.length > 0 && !reqItemIds.includes(item.id))) continue;
        if (!isNewRfq && nextDrafts[item.id] && nextDrafts[item.id].unitSellingPriceIdr > 0) {
          continue;
        }
        const cfg = reqConfigs.find((c) => c?.itemId === item.id);
        const cogs = Number(item.cogsIdr || 0);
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
        const hasWarehouseSplits = (item.shipmentSplits ?? []).some(
          (sp) => (sp?.fulfillment_method ?? 'WAREHOUSE') === 'WAREHOUSE',
        );
        const needsShipping =
          !item.isNonPhysical && (item.shippingType === 'VIA_WAREHOUSE' || hasWarehouseSplits);

        nextDrafts[item.id] = {
          marginPercent: marginPct,
          unitMarginIdr: unitMargin,
          unitSellingPriceIdr: breakdown.unitSellingPrice,
          shippingRatePerKgIdr: needsShipping ? item.shippingRatePerKgIdr ?? 15000 : 0,
          useManualShippingOverride: Boolean(item.shippingManualOverride),
          manualShippingCostIdr: needsShipping ? item.shippingCostTotalIdr ?? 0 : 0,
        };
      }
      return nextDrafts;
    });

    if (isNewRfq) {
      setPpnRate((request?.includeTaxPpn ?? rfq.includeTaxPpn ?? true) ? 11 : 0);
      setOtherCostIdr(request?.otherCostIdr ?? rfq.otherCostIdr ?? 0);
      setOtherCostDescription(request?.otherCostDescription ?? rfq.otherCostDescription ?? '');
      setOtherCostError('');
      setShowPreviewModal(false);
      setPublishNotice('');
      setCalculatorTargetItem(null);
      setSplitDrafts({});
      setRatesBySplit({});
      setOpenCompareSplitId(null);
    }
  }, [activeBuilderTarget?.rfq.id, activeBuilderTarget?.request.id, dbSkuCogsKey]);

  // ALL Builder Hooks MUST stay unconditionally above any early tab returns
  const builderItems = useMemo(() => {
    if (!activeBuilderTarget?.rfq) return [];
    const items = (activeBuilderTarget.rfq.items ?? []).filter(Boolean);
    const reqIds = activeBuilderTarget.request?.itemIds ?? [];
    const scoped = reqIds.length > 0 ? items.filter((i) => reqIds.includes(i.id)) : items;
    return scoped.filter((i) => isItemPricedByProduct(i));
  }, [activeBuilderTarget]);

  const unpricedPendingItems = useMemo(() => {
    if (!activeBuilderTarget?.rfq) return [];
    return (activeBuilderTarget.rfq.items ?? []).filter(
      (i) => Boolean(i) && !isItemPricedByProduct(i),
    );
  }, [activeBuilderTarget]);

  // Match each builder item to its DB rfq_sku_items + rfq_shipment_splits
  const matchedSkuAndSplitsByItemId = useMemo(() => {
    const result = new Map<
      string,
      {
        skuItem: RfqSkuItem | null;
        allSplits: RfqShipmentSplit[];
        warehouseSplits: RfqShipmentSplit[];
        dropshipSplits: RfqShipmentSplit[];
        weightKg: number;
        lengthCm: number;
        widthCm: number;
        heightCm: number;
        dgLevel: DgLevel;
      }
    >();
    if (!activeBuilderTarget?.rfq) return result;
    const { rfq } = activeBuilderTarget;
    const matchedSkuIds = new Set<string>();
    const safeDbSkus = dbSkuItems ?? [];
    const safeDbSplits = dbSplits ?? [];

    (rfq.items ?? []).forEach((item, idx) => {
      if (!item) return;
      const expectedCode = `sku-${rfq.rfqNumber ?? rfq.id}-${idx + 1}`.toLowerCase();
      const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
      const titleNorm = (item.title || '').trim().toLowerCase();
      const origNorm = (item.originalItemName || '').trim().toLowerCase();

      const matchedSku =
        safeDbSkus.find(
          (s) =>
            !matchedSkuIds.has(s.id) &&
            itemSkuCode &&
            (s.sku_code ?? '').toLowerCase() === itemSkuCode,
        ) ??
        safeDbSkus.find(
          (s) =>
            !matchedSkuIds.has(s.id) &&
            ((s.item_name ?? '').trim().toLowerCase() === titleNorm ||
              (origNorm && (s.item_name ?? '').trim().toLowerCase() === origNorm)),
        ) ??
        safeDbSkus.find(
          (s) => !matchedSkuIds.has(s.id) && (s.sku_code ?? '').toLowerCase() === expectedCode,
        ) ??
        (safeDbSkus[idx] && !matchedSkuIds.has(safeDbSkus[idx].id)
          ? safeDbSkus[idx]
          : safeDbSkus.find((s) => !matchedSkuIds.has(s.id))) ??
        null;

      if (matchedSku) matchedSkuIds.add(matchedSku.id);

      const dbChildSplits = matchedSku
        ? safeDbSplits.filter((sp) => sp.rfq_sku_item_id === matchedSku.id)
        : [];
      const fallbackSplits: RfqShipmentSplit[] =
        item.shipmentSplits && item.shipmentSplits.length > 0
          ? item.shipmentSplits
          : [
              {
                id: `split-${item.id}-1`,
                rfq_sku_item_id: matchedSku?.id ?? `sku-${item.id}`,
                rfq_id: rfq.id,
                destination_province: '',
                destination_city: 'Jakarta',
                postal_code: '',
                delivery_address: rfq.customerAddress || '',
                split_qty: Math.max(1, item.quantity || 1),
                fulfillment_method: isItemDropshipOrNonPhysical(item) ? 'DROPSHIP' : 'WAREHOUSE',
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

      const effectiveSplits = dbChildSplits.length > 0 ? dbChildSplits : fallbackSplits;
      const nonPhysicalOrDropshipAll =
        item.isNonPhysical ||
        item.shippingType === 'NON_PHYSICAL' ||
        item.shippingType === 'DIRECT_DROPSHIP';

      const normalizedSplits = (effectiveSplits ?? []).map((sp) => ({
        ...sp,
        destination_province: sp.destination_province ?? '',
        destination_city: sp.destination_city ?? '',
        postal_code: sp.postal_code ?? '',
        delivery_address: sp.delivery_address ?? '',
        split_qty: Math.max(1, Number(sp.split_qty ?? 1)),
        fulfillment_method: (nonPhysicalOrDropshipAll
          ? 'DROPSHIP'
          : sp.fulfillment_method ?? 'WAREHOUSE') as RfqShipmentSplit['fulfillment_method'],
      }));

      const warehouseSplits = normalizedSplits.filter(
        (sp) => sp.fulfillment_method === 'WAREHOUSE',
      );
      const dropshipSplits = normalizedSplits.filter(
        (sp) => sp.fulfillment_method === 'DROPSHIP',
      );

      const weightKg =
        matchedSku && Number(matchedSku.actual_weight_kg ?? 0) > 0
          ? Number(matchedSku.actual_weight_kg)
          : Number(item.weightKg || 0);
      const lengthCm =
        matchedSku && Number(matchedSku.length_cm ?? 0) > 0
          ? Number(matchedSku.length_cm)
          : Number(item.lengthCm || 0);
      const widthCm =
        matchedSku && Number(matchedSku.width_cm ?? 0) > 0
          ? Number(matchedSku.width_cm)
          : Number(item.widthCm || 0);
      const heightCm =
        matchedSku && Number(matchedSku.height_cm ?? 0) > 0
          ? Number(matchedSku.height_cm)
          : Number(item.heightCm || 0);
      const dgLevel = (matchedSku?.dg_level ?? item.dgLevel ?? 0) as DgLevel;

      result.set(item.id, {
        skuItem: matchedSku,
        allSplits: normalizedSplits,
        warehouseSplits,
        dropshipSplits,
        weightKg,
        lengthCm,
        widthCm,
        heightCm,
        dgLevel,
      });
    });
    return result;
  }, [activeBuilderTarget, dbSkuItems, dbSplits]);

  const allBuilderWarehouseSplits = useMemo(() => {
    const list: Array<{
      item: RfqItem;
      split: RfqShipmentSplit;
      weightKg: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      dgLevel: DgLevel;
    }> = [];
    for (const item of builderItems ?? []) {
      if (!item || item.isNonPhysical || item.shippingType === 'NON_PHYSICAL') continue;
      const meta = matchedSkuAndSplitsByItemId.get(item.id);
      if (!meta || (meta.warehouseSplits ?? []).length === 0) continue;
      for (const sp of meta.warehouseSplits) {
        if (!sp) continue;
        list.push({
          item,
          split: sp,
          weightKg: Number(meta.weightKg ?? 0),
          lengthCm: Number(meta.lengthCm ?? 0),
          widthCm: Number(meta.widthCm ?? 0),
          heightCm: Number(meta.heightCm ?? 0),
          dgLevel: (meta.dgLevel ?? 0) as DgLevel,
        });
      }
    }
    return list;
  }, [builderItems, matchedSkuAndSplitsByItemId]);

  const builderWarehouseSplitIdsKey = useMemo(
    () => (allBuilderWarehouseSplits ?? []).map((x) => `${x.split.id}:${x.split.split_qty}`).join('|'),
    [allBuilderWarehouseSplits],
  );

  // Initialize split drafts without overwriting existing user selections or loaded rates
  useEffect(() => {
    const reqId = activeBuilderTarget?.request?.id ?? null;
    const isNewReq = prevBuilderReqIdRef.current !== reqId;
    prevBuilderReqIdRef.current = reqId;

    setSplitDrafts((prev) => {
      const next: Record<string, BuilderSplitDraft> = isNewReq ? {} : { ...prev };
      for (const { split: sp } of allBuilderWarehouseSplits ?? []) {
        if (!sp || next[sp.id]) continue;
        const defaultCourier = sp.courier_service || 'JNE Reg';
        const lookupRows = ratesBySplit[sp.id] ?? [];
        const lookupMatch = lookupRows.find(
          (r) => (r?.courier_service ?? '').toLowerCase() === defaultCourier.toLowerCase(),
        );
        const presetFallback = getSplitPresetFallback(defaultCourier, sp);
        const savedDbRate = Number(sp.base_rate_per_kg ?? 0);
        const initialRate =
          savedDbRate > 0
            ? savedDbRate
            : Number(lookupMatch?.rate_per_kg ?? presetFallback?.rate_per_kg ?? 0);

        next[sp.id] = {
          splitId: sp.id,
          courier_service: lookupMatch?.courier_service ?? defaultCourier,
          base_rate_per_kg: initialRate,
          min_weight_kg:
            sp.min_weight_kg ?? lookupMatch?.min_weight_kg ?? presetFallback?.min_weight_kg ?? 1,
          min_charge:
            sp.min_charge ?? lookupMatch?.min_charge ?? presetFallback?.min_charge ?? null,
          corporate_discount_pct:
            sp.courier_service && Number(sp.corporate_discount_pct ?? 0) >= 0
              ? Number(sp.corporate_discount_pct ?? 0)
              : lookupMatch?.corporate_discount_pct ??
                presetFallback?.corporate_discount_pct ??
                getCorporateDiscountDefault(defaultCourier),
          use_insurance: Boolean(sp.use_insurance),
          wooden_packing: Boolean(sp.wooden_packing),
          require_physical_pod: Boolean(sp.require_physical_pod),
          rateSource: savedDbRate > 0 ? 'db_saved' : lookupMatch ? 'lookup' : 'preset',
        };
      }
      return next;
    });
  }, [activeBuilderTarget?.request?.id, allBuilderWarehouseSplits, ratesBySplit]);

  const loadBuilderRatesForSplits = async (
    targetItemIds?: string[],
    autoSelectBest = false,
  ) => {
    const targets = targetItemIds
      ? (allBuilderWarehouseSplits ?? []).filter((x) => targetItemIds.includes(x.item.id))
      : allBuilderWarehouseSplits ?? [];
    if (targets.length === 0) return;

    setLoadingSplitRates(true);
    try {
      const entries = await Promise.all(
        targets.map(async ({ split: sp }) => {
          const rows = await lookupShippingRatesFromJakarta({
            destinationProvince: sp.destination_province ?? '',
            destinationCity: sp.destination_city ?? '',
            postalCode: sp.postal_code ?? '',
          });
          return [sp.id, rows ?? []] as const;
        }),
      );
      const nextRates: Record<string, ShippingRateLookupRow[]> = {};
      for (const [id, rows] of entries) {
        nextRates[id] = rows ?? [];
      }
      setRatesBySplit((prev) => ({ ...prev, ...nextRates }));

      setSplitDrafts((prev) => {
        const updated = { ...prev };
        for (const entry of targets) {
          const { item, split: sp, weightKg, lengthCm, widthCm, heightCm, dgLevel } = entry;
          const rows = nextRates[sp.id] ?? [];
          if (rows.length === 0) continue;

          const defaultCourier = sp.courier_service || 'JNE Reg';
          const currentDraft: BuilderSplitDraft = updated[sp.id] ?? {
            splitId: sp.id,
            courier_service: defaultCourier,
            base_rate_per_kg: Number(sp.base_rate_per_kg ?? 0),
            min_weight_kg: Number(sp.min_weight_kg ?? 1),
            min_charge: sp.min_charge ?? null,
            corporate_discount_pct: getCorporateDiscountDefault(defaultCourier),
            use_insurance: Boolean(sp.use_insurance),
            wooden_packing: Boolean(sp.wooden_packing),
            require_physical_pod: Boolean(sp.require_physical_pod),
            rateSource: Number(sp.base_rate_per_kg ?? 0) > 0 ? 'db_saved' : 'preset',
          };

          const shouldPopulate =
            autoSelectBest ||
            (currentDraft.rateSource !== 'manual' &&
              (Number(currentDraft.base_rate_per_kg) <= 0 ||
                currentDraft.rateSource === 'preset' ||
                !sp.courier_service));

          if (!shouldPopulate) continue;

          const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
          const evaluated = rows
            .map((row) => ({
              row,
              res: calculateSplitLogistics({
                qty: Number(sp.split_qty || 1),
                unitCogs: Number(item.cogsIdr || 0),
                actualWeightKg: Number(weightKg || 0),
                lengthCm: Number(lengthCm || 0),
                widthCm: Number(widthCm || 0),
                heightCm: Number(heightCm || 0),
                dgLevel: (dgLevel ?? 0) as DgLevel,
                isJabodetabek: isJabo,
                courierService: row.courier_service ?? defaultCourier,
                ratePerKg: Number(row.rate_per_kg ?? 0),
                minWeightKg: Number(row.min_weight_kg ?? 1),
                minCharge: row.min_charge ?? null,
                corporateDiscountPct: Number(row.corporate_discount_pct ?? 0),
                useInsurance: currentDraft.use_insurance,
                woodenPacking: currentDraft.wooden_packing,
                requirePhysicalPod: currentDraft.require_physical_pod,
              }),
            }))
            .filter((e) => e.res.eligible)
            .sort((a, b) => a.res.netLogisticsCost - b.res.netLogisticsCost);

          const chosenRow =
            autoSelectBest && evaluated.length > 0
              ? evaluated[0].row
              : rows.find(
                  (r) =>
                    (r?.courier_service ?? '').trim().toLowerCase() ===
                    (currentDraft.courier_service ?? '').trim().toLowerCase(),
                ) ??
                evaluated[0]?.row ??
                rows[0];

          if (chosenRow) {
            updated[sp.id] = {
              ...currentDraft,
              courier_service: chosenRow.courier_service ?? defaultCourier,
              base_rate_per_kg: Number(chosenRow.rate_per_kg) || 0,
              min_weight_kg: Number(chosenRow.min_weight_kg ?? 1),
              min_charge: chosenRow.min_charge ?? null,
              corporate_discount_pct: Number(
                chosenRow.corporate_discount_pct ??
                  getCorporateDiscountDefault(chosenRow.courier_service ?? defaultCourier),
              ),
              rateSource: 'lookup',
            };
          }
        }
        return updated;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed loading courier shipping rates.';
      console.error('[SalesAdminPortal] loadBuilderRatesForSplits exception:', err);
      toast.error(msg);
    } finally {
      setLoadingSplitRates(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'builder' && allBuilderWarehouseSplits.length > 0) {
      void loadBuilderRatesForSplits(undefined, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeBuilderTarget?.request?.id, builderWarehouseSplitIdsKey]);

  const splitLogisticsById = useMemo(() => {
    const map: Record<string, ShipmentLogisticsResult> = {};
    for (const { item, split: sp, weightKg, lengthCm, widthCm, heightCm, dgLevel } of allBuilderWarehouseSplits ?? []) {
      const draft = splitDrafts[sp.id];
      if (!draft) continue;
      const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
      map[sp.id] = calculateSplitLogistics({
        qty: Number(sp.split_qty || 1),
        unitCogs: Number(item.cogsIdr || 0),
        actualWeightKg: Number(weightKg || 0),
        lengthCm: Number(lengthCm || 0),
        widthCm: Number(widthCm || 0),
        heightCm: Number(heightCm || 0),
        dgLevel: (dgLevel ?? 0) as DgLevel,
        isJabodetabek: isJabo,
        courierService: draft.courier_service ?? 'JNE Reg',
        ratePerKg: Number(draft.base_rate_per_kg || 0),
        minWeightKg: Number(draft.min_weight_kg || 1),
        minCharge: draft.min_charge ?? null,
        corporateDiscountPct: Number(draft.corporate_discount_pct || 0),
        useInsurance: Boolean(draft.use_insurance),
        woodenPacking: Boolean(draft.wooden_packing),
        requirePhysicalPod: Boolean(draft.require_physical_pod),
      });
    }
    return map;
  }, [allBuilderWarehouseSplits, splitDrafts]);

  const evaluatedCouriersBySplit = useMemo(() => {
    const map: Record<
      string,
      Array<{ rateRow: ShippingRateLookupRow; logistics: ShipmentLogisticsResult }>
    > = {};
    for (const { item, split: sp, weightKg, lengthCm, widthCm, heightCm, dgLevel } of allBuilderWarehouseSplits ?? []) {
      const rows = ratesBySplit[sp.id] ?? [];
      const draft = splitDrafts[sp.id];
      const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
      const list = rows.map((rateRow) => ({
        rateRow,
        logistics: calculateSplitLogistics({
          qty: Number(sp.split_qty || 1),
          unitCogs: Number(item.cogsIdr || 0),
          actualWeightKg: Number(weightKg || 0),
          lengthCm: Number(lengthCm || 0),
          widthCm: Number(widthCm || 0),
          heightCm: Number(heightCm || 0),
          dgLevel: (dgLevel ?? 0) as DgLevel,
          isJabodetabek: isJabo,
          courierService: rateRow?.courier_service ?? 'JNE Reg',
          ratePerKg: Number(rateRow?.rate_per_kg ?? 0),
          minWeightKg: Number(rateRow?.min_weight_kg ?? 1),
          minCharge: rateRow?.min_charge ?? null,
          corporateDiscountPct: Number(rateRow?.corporate_discount_pct ?? 0),
          useInsurance: draft?.use_insurance ?? Boolean(sp.use_insurance),
          woodenPacking: draft?.wooden_packing ?? Boolean(sp.wooden_packing),
          requirePhysicalPod: draft?.require_physical_pod ?? Boolean(sp.require_physical_pod),
        }),
      }));
      list.sort((a, b) => {
        if (a.logistics.eligible !== b.logistics.eligible) {
          return a.logistics.eligible ? -1 : 1;
        }
        return (a.logistics.netLogisticsCost || 0) - (b.logistics.netLogisticsCost || 0);
      });
      map[sp.id] = list;
    }
    return map;
  }, [allBuilderWarehouseSplits, ratesBySplit, splitDrafts]);

  const handleAcceptAndOpen = (rfqId: string, requestId: string) => {
    onAcceptRequest(rfqId, requestId);
    onSelectRfqId?.(rfqId);
    onSelectRequestId(requestId);
    onChangeTab('builder');
  };

  const handleOpenInBuilder = (rfqId: string, requestId: string) => {
    onSelectRfqId?.(rfqId);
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
          ? (prev[itemId]?.manualShippingCostIdr ?? 0) > 0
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

  const updateSplitDraft = (splitId: string, patch: Partial<BuilderSplitDraft>) => {
    setSplitDrafts((prev) => {
      const curr = prev[splitId];
      if (!curr) return prev;
      return { ...prev, [splitId]: { ...curr, ...patch } };
    });
  };

  const applySplitCourierOption = (splitId: string, option: ShippingRateLookupRow) => {
    const chosenService = option?.courier_service ?? 'JNE Reg';
    updateSplitDraft(splitId, {
      courier_service: chosenService,
      base_rate_per_kg: Number(option?.rate_per_kg) || 0,
      min_weight_kg: Number(option?.min_weight_kg ?? 1),
      min_charge: option?.min_charge ?? null,
      corporate_discount_pct: Number(
        option?.corporate_discount_pct ?? getCorporateDiscountDefault(chosenService),
      ),
      rateSource: 'lookup',
    });
  };

  // ================= TAB 0: MULTI-LOCATION SHARED-POOL & LOGISTICS =================
  if (activeTab === 'multiloc') {
    return (
      <MultiLocationRfqWorkspace
        currentUser={currentUser}
        users={users}
        seedRfqs={allRfqs}
        customers={customers}
        onAssignRfq={onAssignSharedPoolRfq}
        onOpenInBuilder={onOpenBuilderForRfq}
      />
    );
  }

  // ================= TAB 0B: STANDALONE LOGISTICS CALCULATOR =================
  if (activeTab === 'calculator') {
    return <ShipmentCalculatorView rfqs={allRfqs} userRole={currentUser.role} />;
  }

  // ================= TAB 2: INCOMING REQUESTS (IN_PROGRESS / ASSIGNED) =================
  if (activeTab === 'incoming') {
    const myAssignedCount = incomingRows.filter(({ rfq, request }) =>
      isRowAssignedToMe(rfq, request),
    ).length;
    const teamAssignedCount = incomingRows.length - myAssignedCount;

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
                  Incoming Requests — Assigned &amp; In-Progress ({filteredIncoming.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  RFQs claimed or auto-assigned from Shared-Pool Multi-Loc appear here. Click Open Quotation Builder to calculate multi-location freight, margins, and publish the quote.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search QUO #, RFQ #, customer, admin..."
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
                  { id: 'all', label: `All In-Progress / Assigned (${incomingRows.length})` },
                  { id: 'mine', label: `Assigned to Me (${myAssignedCount})` },
                  { id: 'team', label: `Team Assigned (${teamAssignedCount})` },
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
            <div className="px-6 py-12 text-center space-y-3">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                No assigned or in-progress quotation requests in this view.
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Claim or Smart Auto-Assign an unassigned RFQ from Shared-Pool Multi-Loc to start working on it here.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => onChangeTab('multiloc')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Go to Shared-Pool Multi-Loc</span>
                </button>
              </div>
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
                    <th className="py-2.5 px-4 whitespace-nowrap">Assigned Sales Admin</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {incomingPagination.paginatedItems.map(({ rfq, request }) => {
                    const reqItems = (rfq.items ?? []).filter((i) =>
                      (request.itemIds ?? []).includes(i.id),
                    );
                    const displayItems = reqItems.length > 0 ? reqItems : rfq.items ?? [];
                    const warehouseCount = displayItems.filter(
                      (i) => !isItemDropshipOrNonPhysical(i) && i.shippingType === 'VIA_WAREHOUSE',
                    ).length;
                    const needsCalcBadge =
                      warehouseCount > 0 ||
                      Boolean(request.needsShippingCalc) ||
                      Boolean(rfq.needsShippingCalc);
                    const isWaiting = request.status === 'Waiting Sales Admin';
                    const assignedId =
                      request.claimedBySalesAdminId ||
                      request.assignedSalesAdminId ||
                      rfq.assignedSalesAdminId;
                    const assignedUser = assignedId
                      ? users.find((u) => u.id === assignedId)
                      : undefined;
                    const assignedName =
                      assignedUser?.name ||
                      request.claimedBySalesAdminName ||
                      request.assignedSalesAdminName ||
                      'Sales Admin';
                    const isMine = assignedId === currentUser.id;
                    const needsReassign = rfqNeedsReassignment(rfq, users);

                    return (
                      <tr key={`${rfq.id}-${request.id}`} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono font-semibold text-blue-700 tabular-nums">
                            <span>{request.quotationNumber}</span>
                            <RevisionBadge
                              revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
                              compact
                            />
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
                              {displayItems.length} item{displayItems.length === 1 ? '' : 's'}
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
                          {isMine ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-blue-50 text-blue-800 border-blue-200">
                              Assigned to Me
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-slate-100 text-slate-800 border-slate-200">
                              {formatNameWithInactive(assignedName, users, {
                                id: assignedId,
                              })}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge
                              status={
                                rfq.costCalcStatus === 'IN_PROGRESS' &&
                                request.status === 'Waiting Sales Admin'
                                  ? 'Quotation In Progress'
                                  : request.status
                              }
                            />
                            {needsReassign && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-amber-50 text-amber-800 border-amber-300">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Needs Reassignment</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          {needsReassign && onAssignSharedPoolRfq && (
                            <button
                              type="button"
                              onClick={() => {
                                onAssignSharedPoolRfq(rfq.id, currentUser.id);
                                handleOpenInBuilder(rfq.id, request.id);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Reassign to Me</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isWaiting) {
                                handleAcceptAndOpen(rfq.id, request.id);
                              } else {
                                handleOpenInBuilder(rfq.id, request.id);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                          >
                            <Calculator className="w-3.5 h-3.5" />
                            <span>Open Quotation Builder</span>
                          </button>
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
                    <span className="text-slate-500">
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
  const effectiveTopDays = activeBuilderTarget
    ? resolveEffectiveTopDays(activeBuilderTarget.rfq)
    : 0;
  let itemsSellingSubtotal = 0;
  let totalShippingCost = 0;
  let totalCofIdr = 0;
  let totalMarginIdr = 0;
  let hasAnyWarehouseItem = false;

  const computedRows = (builderItems ?? []).map((item) => {
    const cogs = Number(item.cogsIdr || 0);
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

    const skuMeta = matchedSkuAndSplitsByItemId.get(item.id);
    const effWeightKg = Number(skuMeta?.weightKg ?? item.weightKg ?? 0);
    const effLengthCm = Number(skuMeta?.lengthCm ?? item.lengthCm ?? 0);
    const effWidthCm = Number(skuMeta?.widthCm ?? item.widthCm ?? 0);
    const effHeightCm = Number(skuMeta?.heightCm ?? item.heightCm ?? 0);
    const effDgLevel = (skuMeta?.dgLevel ?? item.dgLevel ?? 0) as DgLevel;
    const warehouseSplits = skuMeta?.warehouseSplits ?? [];
    const dropshipSplits = skuMeta?.dropshipSplits ?? [];

    const isWarehouse =
      !item.isNonPhysical &&
      item.shippingType !== 'NON_PHYSICAL' &&
      warehouseSplits.length > 0;
    if (isWarehouse) hasAnyWarehouseItem = true;

    const volumetricWeightUnit = isWarehouse
      ? calculateVolumetricWeightKg(effLengthCm, effWidthCm, effHeightCm)
      : 0;

    const splitSumChargeableKg = isWarehouse
      ? warehouseSplits.reduce(
          (sum, sp) =>
            sum +
            Number(
              splitLogisticsById[sp.id]?.chargeableWeightKg ??
                calculateChargeableWeightKg({
                  quantity: sp.split_qty || 1,
                  weightKg: effWeightKg,
                  lengthCm: effLengthCm,
                  widthCm: effWidthCm,
                  heightCm: effHeightCm,
                }),
            ),
          0,
        )
      : 0;

    const chargeableWeightTotal = isWarehouse
      ? splitSumChargeableKg > 0
        ? splitSumChargeableKg
        : calculateChargeableWeightKg({
            quantity: item.quantity || 1,
            weightKg: effWeightKg,
            lengthCm: effLengthCm,
            widthCm: effWidthCm,
            heightCm: effHeightCm,
          })
      : 0;

    const multiLocationFreightTotal = isWarehouse
      ? warehouseSplits.reduce((sum, sp) => {
          const res = splitLogisticsById[sp.id];
          if (res && res.eligible) {
            return sum + Math.round(res.netLogisticsCost || 0);
          }
          return sum + Math.round(sp.net_logistics_cost || 0);
        }, 0)
      : 0;

    const itemShippingCost = isWarehouse
      ? draft.useManualShippingOverride
        ? Math.max(0, Math.round(draft.manualShippingCostIdr || 0))
        : multiLocationFreightTotal
      : 0;

    const breakdown = computeLinePricing({
      cogsIdr: cogs,
      quantity: item.quantity || 1,
      marginPercent: draft.marginPercent ?? defaultPct,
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
      skuItem: skuMeta?.skuItem ?? null,
      allSplits: skuMeta?.allSplits ?? item.shipmentSplits ?? [],
      warehouseSplits,
      dropshipSplits,
      effWeightKg,
      effLengthCm,
      effWidthCm,
      effHeightCm,
      effDgLevel,
      isWarehouse,
      volumetricWeightUnit,
      chargeableWeightTotal,
      rateCalculatedShipping: multiLocationFreightTotal,
      itemShippingCost,
      cofPct,
      breakdown,
      unitMarginAmount: draft.unitMarginIdr ?? 0,
      unitSellingPriceExclPpn: breakdown.unitSellingPrice,
      itemsLineTotal: breakdown.itemSellingSubtotal,
      finalLineTotal: breakdown.lineTotalWithShipping,
    };
  });

  const normalizedOtherCostIdr = Math.max(0, Math.round(otherCostIdr || 0));
  const combinedSubtotalExclPpn = itemsSellingSubtotal;
  const normalizedPpnRate = Number.isFinite(ppnRate) ? Math.max(0, ppnRate) : 0;
  const includeTaxPpn = normalizedPpnRate > 0;
  const ppnAmount = Math.round(combinedSubtotalExclPpn * (normalizedPpnRate / 100));
  const grandTotalInclPpn =
    combinedSubtotalExclPpn + ppnAmount + totalShippingCost + normalizedOtherCostIdr;

  const buildUpdatedItemsFromDraft = (overrideItems?: RfqItem[]): RfqItem[] => {
    if (!activeBuilderTarget?.rfq) return [];
    const { rfq, request } = activeBuilderTarget;
    return (rfq.items ?? []).map((item) => {
      const override = overrideItems?.find((o) => o.id === item.id);
      const row = computedRows.find((r) => r.item.id === item.id);
      if (!row && !override) return item;
      const effectiveItem = override ?? item;
      if (!isItemPricedByProduct(effectiveItem) || (!row && Number(effectiveItem.cogsIdr || 0) <= 0)) {
        return item;
      }
      const fallbackPct =
        effectiveItem.requestedMarginPercent ??
        effectiveItem.markupPercent ??
        getMinMarginPercent(effectiveItem.category);
      const marginPct = override
        ? override.markupPercent ?? row?.draft?.marginPercent ?? fallbackPct
        : row?.draft?.marginPercent ?? fallbackPct;
      const cofPct = calculateCofPercent(effectiveTopDays, effectiveItem.category);
      const isWare =
        !isItemDropshipOrNonPhysical(effectiveItem) &&
        (effectiveItem.shippingType === 'VIA_WAREHOUSE' || (row?.warehouseSplits?.length ?? 0) > 0);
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
      if (calc.unitSellingPrice <= 0) return item;

      const updatedSplits = (row?.allSplits ?? effectiveItem.shipmentSplits ?? []).map((sp) => {
        if (!isWare || sp.fulfillment_method === 'DROPSHIP') {
          return {
            ...sp,
            courier_service: null,
            base_rate_per_kg: 0,
            corporate_discount_pct: 0,
            use_insurance: false,
            wooden_packing: false,
            require_physical_pod: false,
            net_logistics_cost: 0,
            final_selling_price_unit: calc.unitSellingPrice,
            final_selling_price_total: Math.round(calc.unitSellingPrice * (sp.split_qty || 1)),
          };
        }
        const sDraft = splitDrafts[sp.id];
        const sLog = splitLogisticsById[sp.id];
        const netLog = Math.round(sLog?.eligible ? sLog.netLogisticsCost : sp.net_logistics_cost || 0);
        const splitSellTotal = Math.round(calc.unitSellingPrice * (sp.split_qty || 1) + netLog);
        const splitSellUnit =
          (sp.split_qty || 0) > 0 ? Math.round(splitSellTotal / (sp.split_qty || 1)) : calc.unitSellingPrice;
        return {
          ...sp,
          courier_service: sDraft?.courier_service ?? sp.courier_service,
          base_rate_per_kg: sDraft?.base_rate_per_kg ?? sp.base_rate_per_kg,
          min_weight_kg: sDraft?.min_weight_kg ?? sp.min_weight_kg,
          min_charge: sDraft?.min_charge ?? sp.min_charge,
          corporate_discount_pct: sDraft?.corporate_discount_pct ?? sp.corporate_discount_pct,
          use_insurance: sDraft?.use_insurance ?? sp.use_insurance,
          wooden_packing: sDraft?.wooden_packing ?? sp.wooden_packing,
          require_physical_pod: sDraft?.require_physical_pod ?? sp.require_physical_pod,
          net_logistics_cost: netLog,
          final_selling_price_unit: splitSellUnit,
          final_selling_price_total: splitSellTotal,
        };
      });

      const firstWarehouseSplit = updatedSplits.find((sp) => sp.fulfillment_method === 'WAREHOUSE');

      return {
        ...effectiveItem,
        weightKg: row ? row.effWeightKg : effectiveItem.weightKg,
        lengthCm: row ? row.effLengthCm : effectiveItem.lengthCm,
        widthCm: row ? row.effWidthCm : effectiveItem.widthCm,
        heightCm: row ? row.effHeightCm : effectiveItem.heightCm,
        dgLevel: row ? row.effDgLevel : effectiveItem.dgLevel,
        shipmentSplits: updatedSplits,
        markupPercent: marginPct,
        targetMarginAmountIdr: Math.round((effectiveItem.cogsIdr || 0) * (marginPct / 100)),
        marginAmountIdr: calc.marginAmount,
        cofPercent: cofPct,
        cofAmountIdr: calc.cofAmount,
        sellingPriceIdr: calc.unitSellingPrice,
        shippingRatePerKgIdr: isWare
          ? firstWarehouseSplit?.base_rate_per_kg ?? row?.draft?.shippingRatePerKgIdr ?? 0
          : 0,
        shippingManualOverride: isWare ? row?.draft?.useManualShippingOverride ?? false : false,
        chargeableWeightKg:
          isWare && row ? Number((row.chargeableWeightTotal ?? 0).toFixed(2)) : 0,
        shippingCostTotalIdr: isWare ? shipCost : 0,
        shipping_cost: isWare ? shipCost : 0,
        finalLineTotalIdr: calc.lineTotalWithShipping,
        pricingStatus: 'Quoted' as const,
        quotedBatchNumber: request?.quotationNumber ?? '',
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
    const reqIds = request?.itemIds ?? [];
    const reqItems = updatedItems.filter(
      (i) => reqIds.includes(i.id) && isItemPricedForCustomerQuote(i),
    );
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
    const effSubtotal = itemsSellSum;
    const effPpn = Math.round(effSubtotal * (effPpnRate / 100));
    const effTotal = effSubtotal + effPpn + shipSum + effectiveOtherCost;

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
      // Persist per-split courier logistics & mark priced SKUs DONE in Supabase
      for (const row of computedRows) {
        const savedItem = updatedItems.find((i) => i.id === row.item.id);
        if (
          row.skuItem &&
          savedItem?.shipmentSplits &&
          savedItem.pricingStatus === 'Quoted' &&
          isItemPricedForCustomerQuote(savedItem)
        ) {
          void saveSplitLogisticsAndMarkSkuDone({
            rfqId: rfq.id,
            skuItemId: row.skuItem.id,
            targetMarginPct: savedItem.markupPercent ?? row.draft.marginPercent,
            includePpn: effIncludePpn,
            pricingMode: row.skuItem.pricing_mode ?? 'ITEMIZED',
            splits: savedItem.shipmentSplits,
            markDone: true,
          });
        }
      }

      downloadQuotationPdf(result.rfq, result.batch, users, customers);
      setPublishNotice(
        `Published ${result.batch.quotationNumber} (${formatIdr(result.batch.totalIdr)}) and notified ${result.rfq.salesName}.`,
      );
      setShowPreviewModal(false);
      onSelectRequestId(null);
      onSelectRfqId?.(null);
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
        items: (activeBuilderTarget.rfq.items ?? []).map((item) => {
          const row = computedRows.find((r) => r.item.id === item.id);
          if (!row || !isItemPricedByProduct(item) || row.unitSellingPriceExclPpn <= 0) {
            return item;
          }
          return {
            ...item,
            weightKg: row.effWeightKg,
            lengthCm: row.effLengthCm,
            widthCm: row.effWidthCm,
            heightCm: row.effHeightCm,
            dgLevel: row.effDgLevel,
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

  const isWaitingForInitialBuilderLoad =
    !activeBuilderTarget &&
    (builderLoadState === 'loading' || (Boolean(targetBuilderRfqId) && builderLoadState === 'idle'));

  return (
    <BuilderErrorBoundary
      resetKey={`${targetBuilderRfqId ?? 'none'}-${builderReloadTick}`}
      onRetry={() => setBuilderReloadTick((t) => t + 1)}
      onBack={() => onChangeTab('incoming')}
    >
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
          <section className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
            {isWaitingForInitialBuilderLoad ? (
              <>
                <RefreshCw className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
                <h2 className="text-base font-semibold text-slate-800">
                  Loading Active Quotation Builder from Supabase...
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Fetching RFQ header, SKU unit COGS/dimensions, and Via Warehouse delivery locations for{' '}
                  <span className="font-mono font-semibold text-slate-700">{targetBuilderRfqId}</span>.
                </p>
              </>
          ) : builderLoadState === 'error' ? (
            <>
              <AlertTriangle className="w-9 h-9 text-rose-500 mx-auto" />
              <h2 className="text-base font-semibold text-slate-800">
                Failed to Load Quotation Builder Data
              </h2>
              <p className="text-xs text-rose-700 max-w-md mx-auto bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {builderLoadError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setBuilderReloadTick((t) => t + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Supabase Load</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTab('multiloc')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Back to Shared-Pool</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <Calculator className="w-9 h-9 text-slate-300 mx-auto" />
              <h2 className="text-base font-semibold text-slate-800">
                No Active Quotation Claimed or Selected
              </h2>
              <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                Your Active Quotation Builder is empty because no RFQ has been claimed or opened yet. Claim an unassigned warehouse RFQ from the Shared-Pool or accept a request from Incoming Requests to begin calculating courier rates and margins.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onChangeTab('multiloc')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Go to Shared-Pool Multi-Loc</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTab('incoming')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                >
                  <Inbox className="w-3.5 h-3.5" />
                  <span>Go to Incoming Requests ({incomingRows.length})</span>
                </button>
              </div>
            </>
          )}
        </section>
      ) : (
        <div className="space-y-5">
          {/* Active Request Selector Strip */}
          {allBuilderTargets.length > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 mr-1">
                My Active RFQs ({allBuilderTargets.length}):
              </span>
              {allBuilderTargets.map(({ rfq, request }) => (
                <button
                  key={rfq.id}
                  type="button"
                  onClick={() => {
                    onSelectRfqId?.(rfq.id);
                    onSelectRequestId(request.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-sans font-medium cursor-pointer transition-colors ${
                    rfq.id === activeBuilderTarget.rfq.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span className="font-mono tabular-nums">{request.quotationNumber}</span>
                  {(rfq.revisionNumber ?? rfq.negotiationRound ?? 0) > 0 && (
                    <span className="ml-1 font-mono text-[11px] font-semibold text-orange-500">
                      Rev {rfq.revisionNumber ?? rfq.negotiationRound}
                    </span>
                  )}{' '}
                  · {rfq.customerName}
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
                  <RevisionBadge
                    revisionNumber={
                      activeBuilderTarget.rfq.revisionNumber ??
                      activeBuilderTarget.rfq.negotiationRound
                    }
                  />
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

            {builderLoadState === 'loading' && (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-blue-600" />
                <span>
                  Syncing RFQ header, SKU COGS &amp; dimensions, and WAREHOUSE delivery splits from Supabase...
                </span>
              </div>
            )}

            {builderLoadState === 'error' && builderLoadError && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                  <span>Supabase sync warning: {builderLoadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBuilderReloadTick((t) => t + 1)}
                  className="font-semibold underline cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {(activeBuilderTarget.rfq.revisionHistory?.length ?? 0) > 0 && (
              <div className="px-3.5 py-2.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900 space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span>Revision &amp; Re-Negotiation Log</span>
                  <RevisionBadge
                    revisionNumber={
                      activeBuilderTarget.rfq.revisionNumber ??
                      activeBuilderTarget.rfq.negotiationRound
                    }
                    compact
                  />
                </div>
                <div className="space-y-1">
                  {[...(activeBuilderTarget.rfq.revisionHistory ?? [])]
                    .slice(-3)
                    .reverse()
                    .map((entry) => (
                      <div key={entry.id} className="text-[11px] text-orange-900">
                        <span className="font-mono font-semibold">{entry.revisionLabel}</span> ·{' '}
                        {entry.requestedByName} ({formatCompactTimestamp(entry.timestamp)})
                        {entry.note ? `: ${entry.note}` : ''}
                      </div>
                    ))}
                </div>
              </div>
            )}

            {unpricedPendingItems.length > 0 && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    {unpricedPendingItems.length} unpriced item
                    {unpricedPendingItems.length === 1 ? '' : 's'} hidden from customer quotation:
                  </span>{' '}
                  {unpricedPendingItems.map((i) => i.title).join(', ')}. Preserved in the database so Product can finish pricing them for a subsequent quotation batch.
                </div>
              </div>
            )}

            {/* Line-Item Margin & Shipping Calculator Cards */}
            <div className="space-y-4">
              {computedRows.length === 0 ? (
                <div className="border border-slate-200 rounded-xl p-8 text-center space-y-3 bg-slate-50">
                  <Package className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-700">
                    No line items found for this quotation request.
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {builderLoadError
                      ? builderLoadError
                      : 'Supabase returned 0 line items for this RFQ. Click Retry to reload from the database.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setBuilderReloadTick((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reload Items</span>
                  </button>
                </div>
              ) : (
                computedRows.map((row, idx) => {
                  const { item, draft, isWarehouse } = row;
                  const cfg = (activeBuilderTarget.request?.itemConfigs ?? []).find(
                    (c) => c?.itemId === item.id,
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

                      {/* Step B: Per-Location Warehouse Freight Queue (15-Courier Multi-Location Calculator) */}
                      <div className="lg:col-span-7 min-w-0 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                            <Truck className="w-3.5 h-3.5 text-blue-600" />
                            <span>
                              Step B — Warehouse Freight Queue
                              {row.isWarehouse
                                ? ` (${row.warehouseSplits.length} location${
                                    row.warehouseSplits.length === 1 ? '' : 's'
                                  })`
                                : ''}
                            </span>
                          </div>
                          {!isWarehouse ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-emerald-50 text-emerald-800 border-emerald-200">
                              Dropship / Non-Physical (Locked Rp 0)
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={loadingSplitRates}
                                onClick={() => void loadBuilderRatesForSplits([item.id], true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Auto-Pick Cheapest</span>
                              </button>
                              <button
                                type="button"
                                disabled={loadingSplitRates}
                                onClick={() => void loadBuilderRatesForSplits([item.id], false)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${loadingSplitRates ? 'animate-spin' : ''}`} />
                                <span>Refresh Rates</span>
                              </button>
                              <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 cursor-pointer ml-1">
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
                                <span>Manual Override</span>
                              </label>
                            </div>
                          )}
                        </div>

                        {!isWarehouse ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 py-3 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
                            <span className="min-w-0">
                              {item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
                                ? 'Software / Non-Physical item requires no warehouse freight.'
                                : 'All delivery locations for this SKU are Direct Dropship (vendor delivery included in Unit COGS).'}
                            </span>
                            <span className="font-sans font-semibold text-emerald-700 tabular-nums shrink-0">
                              {item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
                                ? 'Rp 0'
                                : 'Rp 0 - Dropship'}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {/* Synced Physical Dimensions, Weight & DG Level from rfq_sku_items */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[11px] text-slate-500 block truncate">
                                  Dimensions (L×W×H)
                                </span>
                                <span className="font-sans font-semibold text-slate-800 tabular-nums">
                                  {row.effLengthCm}×{row.effWidthCm}×{row.effHeightCm} cm
                                </span>
                              </div>
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[11px] text-slate-500 block truncate">
                                  Actual Weight / Unit
                                </span>
                                <span className="font-sans font-semibold text-slate-800 tabular-nums">
                                  {(row.effWeightKg ?? 0).toFixed(2)} kg
                                </span>
                              </div>
                              <div className="min-w-0 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[11px] text-slate-500 block truncate">
                                  Volumetric / Unit
                                </span>
                                <span className="font-sans font-semibold text-slate-800 tabular-nums">
                                  {(row.volumetricWeightUnit ?? 0).toFixed(2)} kg
                                </span>
                              </div>
                              <div className="min-w-0 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5">
                                <span className="text-[11px] text-sky-700 block truncate">
                                  Warehouse Chargeable
                                </span>
                                <span className="font-sans font-bold text-sky-900 tabular-nums">
                                  {(row.chargeableWeightTotal ?? 0).toFixed(2)} kg
                                  {(row.effDgLevel ?? 0) > 0 ? ` · DG ${row.effDgLevel}` : ''}
                                </span>
                              </div>
                            </div>

                            {(row.dropshipSplits ?? []).length > 0 && (
                              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex flex-wrap items-center gap-2 text-[11px] text-emerald-900">
                                <span className="font-semibold">
                                  Excluded Dropship ({(row.dropshipSplits ?? []).length}):
                                </span>
                                {(row.dropshipSplits ?? []).map((ds) => (
                                  <span
                                    key={ds.id}
                                    className="px-2 py-0.5 rounded bg-white border border-emerald-200 font-medium tabular-nums"
                                  >
                                    {ds.destination_city || 'Jakarta'} · {ds.split_qty ?? 1} units (Rp 0)
                                  </span>
                                ))}
                              </div>
                            )}

                            {draft.useManualShippingOverride ? (
                              <div className="bg-white border border-blue-200 rounded-lg p-3 space-y-1.5">
                                <label className="block text-xs font-semibold text-slate-700">
                                  Manual Lump-Sum Warehouse Shipping Cost (IDR)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step={50000}
                                  value={draft.manualShippingCostIdr ?? 0}
                                  onChange={(e) =>
                                    handleManualShippingCostChange(
                                      item.id,
                                      Number.parseFloat(e.target.value) || 0,
                                    )
                                  }
                                  className="w-full rounded-lg border border-blue-400 bg-white px-3 py-2 text-xs font-sans font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                {(row.warehouseSplits ?? []).map((sp) => {
                                  const sDraft = splitDrafts[sp.id];
                                  const sLogistics = splitLogisticsById[sp.id];
                                  const options = evaluatedCouriersBySplit[sp.id] ?? [];
                                  const isJabo = isJabodetabekLocation(
                                    sp.destination_province ?? '',
                                    sp.destination_city ?? '',
                                  );
                                  const isCompareOpen = openCompareSplitId === sp.id;
                                  const fallbackChargeable = calculateChargeableWeightKg({
                                    quantity: sp.split_qty ?? 1,
                                    weightKg: row.effWeightKg ?? 0,
                                    lengthCm: row.effLengthCm ?? 0,
                                    widthCm: row.effWidthCm ?? 0,
                                    heightCm: row.effHeightCm ?? 0,
                                  });

                                  return (
                                    <div
                                      key={sp.id}
                                      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                                    >
                                      {/* Split Location Header */}
                                      <div className="px-3 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-start gap-2 min-w-0">
                                          <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                                          <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                              <span className="font-bold text-slate-900">
                                                {sp.destination_city || 'Jakarta'}
                                                {sp.destination_province
                                                  ? `, ${sp.destination_province}`
                                                  : ''}
                                              </span>
                                              {sp.postal_code && (
                                                <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                                                  {sp.postal_code}
                                                </span>
                                              )}
                                              <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                                                {isJabo ? 'Jabodetabek' : 'Outside Jabodetabek'}
                                              </span>
                                            </div>
                                            {sp.delivery_address && (
                                              <p className="text-[11px] text-slate-500 truncate max-w-md mt-0.5">
                                                {sp.delivery_address}
                                              </p>
                                            )}
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
                                          <div className="text-right">
                                            <span className="text-[10px] text-slate-500 block">
                                              Split Qty · Chargeable
                                            </span>
                                            <span className="font-semibold text-slate-800">
                                              {sp.split_qty ?? 1} units ·{' '}
                                              {Number(
                                                sLogistics?.chargeableWeightKg ?? fallbackChargeable ?? 0,
                                              ).toFixed(2)}{' '}
                                              kg
                                            </span>
                                          </div>
                                          <div className="text-right">
                                            <span className="text-[10px] text-slate-500 block">
                                              Net Logistics (incl. 1.1%)
                                            </span>
                                            <span className="font-bold text-blue-700">
                                              {sLogistics?.eligible
                                                ? formatIdr(Math.round(sLogistics.netLogisticsCost ?? 0))
                                                : 'Ineligible'}
                                            </span>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Split Courier Controls */}
                                      {sDraft && (
                                        <div className="p-3 space-y-2.5">
                                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                            <div className="sm:col-span-6 min-w-0">
                                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                                Courier Service (15 Couriers)
                                              </label>
                                              <select
                                                value={
                                                  options.find(
                                                    (o) =>
                                                      (o?.rateRow?.courier_service ?? '')
                                                        .trim()
                                                        .toLowerCase() ===
                                                      (sDraft?.courier_service ?? '')
                                                        .trim()
                                                        .toLowerCase(),
                                                  )?.rateRow?.courier_service ??
                                                  options[0]?.rateRow?.courier_service ??
                                                  sDraft?.courier_service ??
                                                  'JNE Reg'
                                                }
                                                onChange={(e) => {
                                                  const chosen = e.target.value;
                                                  const matched = options.find(
                                                    (o) =>
                                                      (o?.rateRow?.courier_service ?? '')
                                                        .trim()
                                                        .toLowerCase() ===
                                                      chosen.trim().toLowerCase(),
                                                  );
                                                  if (matched) {
                                                    applySplitCourierOption(sp.id, matched.rateRow);
                                                  } else {
                                                    const preset = getSplitPresetFallback(chosen, sp);
                                                    updateSplitDraft(sp.id, {
                                                      courier_service:
                                                        preset?.courier_service ?? chosen,
                                                      base_rate_per_kg:
                                                        preset?.rate_per_kg ??
                                                        sDraft?.base_rate_per_kg ??
                                                        0,
                                                      min_weight_kg:
                                                        preset?.min_weight_kg ?? sDraft?.min_weight_kg ?? 1,
                                                      min_charge:
                                                        preset?.min_charge ?? sDraft?.min_charge ?? null,
                                                      corporate_discount_pct:
                                                        preset?.corporate_discount_pct ??
                                                        getCorporateDiscountDefault(chosen),
                                                      rateSource: 'lookup',
                                                    });
                                                  }
                                                }}
                                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                              >
                                                {options.length === 0 && (
                                                  <option value={sDraft?.courier_service ?? 'JNE Reg'}>
                                                    {sDraft?.courier_service ?? 'JNE Reg'}
                                                  </option>
                                                )}
                                                {options.map((opt) => (
                                                  <option
                                                    key={opt?.rateRow?.courier_service ?? 'courier'}
                                                    value={opt?.rateRow?.courier_service ?? ''}
                                                  >
                                                    {opt?.rateRow?.courier_service ?? 'Courier'}
                                                    {opt?.logistics?.eligible
                                                      ? ` — ${formatIdr(
                                                          Math.round(opt.logistics.netLogisticsCost ?? 0),
                                                        )}`
                                                      : ` (${opt?.logistics?.ineligibleReason ?? 'Ineligible'})`}
                                                  </option>
                                                ))}
                                              </select>
                                            </div>

                                            <div className="sm:col-span-3 min-w-0">
                                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                                Rate / kg (IDR)
                                              </label>
                                              <input
                                                type="number"
                                                min={0}
                                                value={sDraft.base_rate_per_kg}
                                                onChange={(e) =>
                                                  updateSplitDraft(sp.id, {
                                                    base_rate_per_kg: Math.max(
                                                      0,
                                                      Number(e.target.value) || 0,
                                                    ),
                                                    rateSource: 'manual',
                                                  })
                                                }
                                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-right tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                              />
                                            </div>

                                            <div className="sm:col-span-3 min-w-0">
                                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                                Corp. Disc (%)
                                              </label>
                                              <input
                                                type="number"
                                                min={0}
                                                max={100}
                                                step="0.5"
                                                value={sDraft.corporate_discount_pct}
                                                onChange={(e) =>
                                                  updateSplitDraft(sp.id, {
                                                    corporate_discount_pct: Math.min(
                                                      100,
                                                      Math.max(0, Number(e.target.value) || 0),
                                                    ),
                                                  })
                                                }
                                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-right tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                              />
                                            </div>
                                          </div>

                                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                                            <div className="flex flex-wrap items-center gap-3 text-slate-700">
                                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={sDraft.use_insurance}
                                                  onChange={(e) =>
                                                    updateSplitDraft(sp.id, {
                                                      use_insurance: e.target.checked,
                                                    })
                                                  }
                                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                                />
                                                <span>Insurance (0.2%)</span>
                                              </label>
                                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={sDraft.wooden_packing}
                                                  onChange={(e) =>
                                                    updateSplitDraft(sp.id, {
                                                      wooden_packing: e.target.checked,
                                                    })
                                                  }
                                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                                />
                                                <span>Wooden Pack</span>
                                              </label>
                                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={sDraft.require_physical_pod}
                                                  onChange={(e) =>
                                                    updateSplitDraft(sp.id, {
                                                      require_physical_pod: e.target.checked,
                                                    })
                                                  }
                                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                                />
                                                <span>Physical POD</span>
                                              </label>
                                            </div>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                setOpenCompareSplitId((prev) =>
                                                  prev === sp.id ? null : sp.id,
                                                )
                                              }
                                              className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
                                            >
                                              <span>Compare {options.length} Couriers</span>
                                              {isCompareOpen ? (
                                                <ChevronUp className="w-3 h-3" />
                                              ) : (
                                                <ChevronDown className="w-3 h-3" />
                                              )}
                                            </button>
                                          </div>

                                          {sLogistics && !sLogistics.eligible && (
                                            <div className="rounded bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 flex items-center gap-1.5">
                                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                              <span>{sLogistics.ineligibleReason}</span>
                                            </div>
                                          )}

                                          {isCompareOpen && options.length > 0 && (
                                            <div className="border border-slate-200 rounded-md overflow-x-auto mt-1">
                                              <table className="w-full text-left border-collapse text-[11px]">
                                                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                  <tr>
                                                    <th className="py-1.5 px-2.5 font-semibold">Courier</th>
                                                    <th className="py-1.5 px-2.5 font-semibold text-right">
                                                      Rate/kg
                                                    </th>
                                                    <th className="py-1.5 px-2.5 font-semibold text-right">
                                                      Disc %
                                                    </th>
                                                    <th className="py-1.5 px-2.5 font-semibold text-right">
                                                      Billable kg
                                                    </th>
                                                    <th className="py-1.5 px-2.5 font-semibold text-right">
                                                      Net Logistics
                                                    </th>
                                                    <th className="py-1.5 px-2.5 font-semibold text-right">
                                                      Pick
                                                    </th>
                                                  </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 tabular-nums">
                                                  {options.map((opt) => {
                                                    const courierLabel = opt?.rateRow?.courier_service ?? '';
                                                    const isSelected =
                                                      courierLabel.toLowerCase() ===
                                                      (sDraft?.courier_service ?? '').toLowerCase();
                                                    return (
                                                      <tr
                                                        key={opt.rateRow.courier_service}
                                                        className={
                                                          !opt.logistics.eligible
                                                            ? 'bg-slate-50 text-slate-400'
                                                            : isSelected
                                                            ? 'bg-blue-50/70'
                                                            : 'hover:bg-slate-50'
                                                        }
                                                      >
                                                        <td className="py-1.5 px-2.5 font-medium text-slate-800">
                                                          {opt.rateRow.courier_service}
                                                          {!opt.logistics.eligible && (
                                                            <span className="ml-1.5 text-[10px] text-rose-600">
                                                              ({opt.logistics.ineligibleReason})
                                                            </span>
                                                          )}
                                                        </td>
                                                        <td className="py-1.5 px-2.5 text-right">
                                                          {formatIdr(opt.rateRow.rate_per_kg)}
                                                        </td>
                                                        <td className="py-1.5 px-2.5 text-right">
                                                          {opt.rateRow.corporate_discount_pct}%
                                                        </td>
                                                        <td className="py-1.5 px-2.5 text-right">
                                                          {opt.logistics.eligible
                                                            ? opt.logistics.billableWeightKg
                                                            : '—'}
                                                        </td>
                                                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                                          {opt.logistics.eligible
                                                            ? formatIdr(
                                                                Math.round(
                                                                  opt.logistics.netLogisticsCost,
                                                                ),
                                                              )
                                                            : 'Ineligible'}
                                                        </td>
                                                        <td className="py-1.5 px-2.5 text-right">
                                                          <button
                                                            type="button"
                                                            disabled={!opt.logistics.eligible}
                                                            onClick={() =>
                                                              applySplitCourierOption(
                                                                sp.id,
                                                                opt.rateRow,
                                                              )
                                                            }
                                                            className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:bg-slate-200 disabled:text-slate-400"
                                                          >
                                                            Select
                                                          </button>
                                                        </td>
                                                      </tr>
                                                    );
                                                  })}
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
                            )}

                            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
                              <span className="text-slate-600 font-medium">
                                Total Warehouse Freight ({row.warehouseSplits.length} location
                                {row.warehouseSplits.length === 1 ? '' : 's'})
                              </span>
                              <span className="font-sans font-bold text-slate-900 tabular-nums">
                                {formatIdr(row.itemShippingCost)}
                              </span>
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
                })
              )}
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
                  <div className="flex items-center justify-between gap-2 text-slate-700 font-medium">
                    <span>Product Subtotal (Excl. PPN)</span>
                    <span className="font-sans font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatIdr(combinedSubtotalExclPpn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>
                      PPN ({normalizedPpnRate}%{normalizedPpnRate === 0 ? ' — Tax-Exempt' : ' of Product Subtotal'})
                    </span>
                    <span className="font-sans font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatIdr(ppnAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span>Ongkos Kirim (Incl. 1.1% Freight VAT)</span>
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
                  <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Grand Total Quotation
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
                  <span className="text-slate-500">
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
    </BuilderErrorBoundary>
  );
}
