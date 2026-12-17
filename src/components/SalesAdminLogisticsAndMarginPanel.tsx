import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  MapPin,
  Package,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import {
  fetchAllSplitsForSku,
  fetchWarehouseSplitsForSku,
  lookupShippingRatesFromJakarta,
  saveSplitLogisticsAndMarkSkuDone,
} from '../lib/multiLocationRfq';
import {
  PricingMode,
  RfqShipmentSplit,
  RfqSkuItem,
  ShippingRateLookupRow,
} from '../types/rfq';
import { formatIdr, roundMarginPercent, stepMarginPercent } from '../utils/formatters';
import {
  COURIER_RATE_PRESETS,
  calculateFinalQuotePrices,
  calculateSplitLogistics,
  getCorporateDiscountDefault,
  isJabodetabekLocation,
  ShipmentLogisticsResult,
} from '../utils/shipmentCalculator';

interface SalesAdminLogisticsAndMarginPanelProps {
  skuItem: RfqSkuItem;
  splits: RfqShipmentSplit[];
  onSaved: (info: { allSkusCompleted: boolean }) => void;
}

type DraftRateSource = 'db_saved' | 'lookup' | 'preset' | 'manual';

interface SplitDraftState {
  splitId: string;
  courier_service: string;
  base_rate_per_kg: number;
  min_weight_kg: number;
  min_charge: number | null;
  corporate_discount_pct: number;
  use_insurance: boolean;
  wooden_packing: boolean;
  require_physical_pod: boolean;
  rateSource: DraftRateSource;
}

function getPresetRateFallback(
  courierService: string,
  sp: RfqShipmentSplit,
): {
  courier_service: string;
  rate_per_kg: number;
  min_weight_kg: number;
  min_charge: number | null;
  corporate_discount_pct: number;
} | null {
  const preset = COURIER_RATE_PRESETS.find(
    (p) => p.courierService.toLowerCase() === courierService.trim().toLowerCase(),
  );
  if (!preset) return null;
  const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
  const baseRate = isJabo ? preset.jabodetabekRatePerKg : preset.outsideJabodetabekRatePerKg;
  return {
    courier_service: preset.courierService,
    rate_per_kg: baseRate,
    min_weight_kg: preset.minWeightKg,
    min_charge: preset.minCharge,
    corporate_discount_pct: getCorporateDiscountDefault(preset.courierService),
  };
}

interface EvaluatedCourierOption {
  rateRow: ShippingRateLookupRow;
  logistics: ShipmentLogisticsResult;
}

const MARGIN_PRESETS = [5, 8, 10, 15];

const DG_BADGE_MAP: Record<0 | 1 | 2, { label: string; cls: string }> = {
  0: { label: 'Non-DG (Level 0)', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  1: { label: 'DG Level 1 (Liquids > 100ml)', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  2: {
    label: 'DG Level 2 (Lithium / Flammable)',
    cls: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export function SalesAdminLogisticsAndMarginPanel({
  skuItem,
  splits,
  onSaved,
}: SalesAdminLogisticsAndMarginPanelProps) {
  const [targetMarginPct, setTargetMarginPct] = useState<number>(() =>
    roundMarginPercent(skuItem.target_margin_pct ?? 8),
  );
  const [includePpn, setIncludePpn] = useState<boolean>(skuItem.include_ppn !== false);
  const [pricingMode, setPricingMode] = useState<PricingMode>(
    skuItem.pricing_mode ?? 'ITEMIZED',
  );

  const [dbAllSplits, setDbAllSplits] = useState<RfqShipmentSplit[] | null>(null);
  const [dbWarehouseSplits, setDbWarehouseSplits] = useState<RfqShipmentSplit[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, SplitDraftState>>({});
  const [ratesBySplit, setRatesBySplit] = useState<Record<string, ShippingRateLookupRow[]>>({});
  const [openCompareSplitId, setOpenCompareSplitId] = useState<string | null>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const prevSkuIdRef = useRef<string | null>(null);

  const propSplitsKey = useMemo(
    () =>
      splits
        .map(
          (s) =>
            `${s.id}:${s.fulfillment_method}:${s.split_qty}:${s.courier_service ?? ''}:${s.base_rate_per_kg ?? 0}`,
        )
        .join('|'),
    [splits],
  );

  // Directly query ALL splits and WAREHOUSE splits for this SKU from rfq_shipment_splits (never .single() or .limit(1))
  useEffect(() => {
    let active = true;
    void (async () => {
      const [whRows, allRows] = await Promise.all([
        fetchWarehouseSplitsForSku(skuItem.id),
        fetchAllSplitsForSku(skuItem.id),
      ]);
      if (!active) return;
      if (allRows.length > 0) {
        setDbAllSplits(allRows);
      }
      if (whRows.length > 0 || allRows.length > 0) {
        setDbWarehouseSplits(whRows);
      }
    })();
    return () => {
      active = false;
    };
  }, [skuItem.id, propSplitsKey]);

  const effectiveSplits = useMemo(() => {
    if (dbAllSplits && dbAllSplits.length > 0) {
      return dbAllSplits;
    }
    return splits;
  }, [dbAllSplits, splits]);

  const warehouseSplits = useMemo(() => {
    if (dbWarehouseSplits !== null) {
      return dbWarehouseSplits;
    }
    return effectiveSplits.filter((sp) => sp.fulfillment_method === 'WAREHOUSE');
  }, [dbWarehouseSplits, effectiveSplits]);

  const dropshipSplits = useMemo(
    () => effectiveSplits.filter((sp) => sp.fulfillment_method === 'DROPSHIP'),
    [effectiveSplits],
  );

  const warehouseSplitIdsKey = useMemo(
    () => warehouseSplits.map((sp) => sp.id).join('|'),
    [warehouseSplits],
  );

  // Reset SKU-level pricing controls ONLY when switching to a different SKU
  useEffect(() => {
    setTargetMarginPct(roundMarginPercent(skuItem.target_margin_pct ?? 8));
    setIncludePpn(skuItem.include_ppn !== false);
    setPricingMode(skuItem.pricing_mode ?? 'ITEMIZED');
    setSaveBanner(null);
    setDbAllSplits(null);
    setDbWarehouseSplits(null);
    setRatesBySplit({});
    setOpenCompareSplitId(null);
  }, [skuItem.id]);

  // Initialize drafts for warehouse splits without overwriting existing user selections/rates on re-render
  useEffect(() => {
    const isNewSku = prevSkuIdRef.current !== skuItem.id;
    prevSkuIdRef.current = skuItem.id;

    setDrafts((prev) => {
      const next: Record<string, SplitDraftState> = isNewSku ? {} : { ...prev };
      for (const sp of warehouseSplits) {
        const existing = next[sp.id];
        if (existing) continue;

        const defaultCourier = sp.courier_service || 'JNE Reg';
        const lookupRows = ratesBySplit[sp.id] ?? [];
        const lookupMatch = lookupRows.find(
          (r) => r.courier_service.toLowerCase() === defaultCourier.toLowerCase(),
        );
        const presetFallback = getPresetRateFallback(defaultCourier, sp);
        const savedDbRate = Number(sp.base_rate_per_kg ?? 0);

        const initialRate =
          savedDbRate > 0
            ? savedDbRate
            : Number(lookupMatch?.rate_per_kg ?? presetFallback?.rate_per_kg ?? 0);
        const rateSource: DraftRateSource =
          savedDbRate > 0 ? 'db_saved' : lookupMatch ? 'lookup' : 'preset';

        next[sp.id] = {
          splitId: sp.id,
          courier_service: lookupMatch?.courier_service ?? defaultCourier,
          base_rate_per_kg: initialRate,
          min_weight_kg:
            sp.min_weight_kg ??
            lookupMatch?.min_weight_kg ??
            presetFallback?.min_weight_kg ??
            1,
          min_charge:
            sp.min_charge ?? lookupMatch?.min_charge ?? presetFallback?.min_charge ?? null,
          corporate_discount_pct:
            sp.courier_service && sp.corporate_discount_pct >= 0
              ? sp.corporate_discount_pct
              : lookupMatch?.corporate_discount_pct ??
                presetFallback?.corporate_discount_pct ??
                getCorporateDiscountDefault(defaultCourier),
          use_insurance: sp.use_insurance,
          wooden_packing: sp.wooden_packing,
          require_physical_pod: sp.require_physical_pod,
          rateSource,
        };
      }
      return next;
    });
  }, [skuItem.id, warehouseSplits, ratesBySplit]);

  // Query shipping_rates_postalcode / shipping_rates_city for all 15 couriers per WAREHOUSE split
  const loadRatesForAllSplits = async (autoSelectBest: boolean) => {
    if (warehouseSplits.length === 0) return;
    setLoadingRates(true);
    try {
      const entries = await Promise.all(
        warehouseSplits.map(async (sp) => {
          const rows = await lookupShippingRatesFromJakarta({
            destinationProvince: sp.destination_province,
            destinationCity: sp.destination_city,
            postalCode: sp.postal_code,
          });
          return [sp.id, rows] as const;
        }),
      );

      const nextRates: Record<string, ShippingRateLookupRow[]> = {};
      for (const [id, rows] of entries) {
        nextRates[id] = rows;
      }
      setRatesBySplit((prev) => ({ ...prev, ...nextRates }));

      // Populate base rates for unpriced warehouse splits or when auto-selecting cheapest eligible
      setDrafts((prev) => {
        const updated = { ...prev };
        for (const sp of warehouseSplits) {
          const rows = nextRates[sp.id] ?? [];
          if (rows.length === 0) continue;

          const defaultCourier = sp.courier_service || 'JNE Reg';
          const currentDraft: SplitDraftState = updated[sp.id] ?? {
            splitId: sp.id,
            courier_service: defaultCourier,
            base_rate_per_kg: Number(sp.base_rate_per_kg ?? 0),
            min_weight_kg: sp.min_weight_kg ?? 1,
            min_charge: sp.min_charge ?? null,
            corporate_discount_pct: getCorporateDiscountDefault(defaultCourier),
            use_insurance: sp.use_insurance,
            wooden_packing: sp.wooden_packing,
            require_physical_pod: sp.require_physical_pod,
            rateSource: Number(sp.base_rate_per_kg ?? 0) > 0 ? 'db_saved' : 'preset',
          };

          const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
          const shouldPopulate =
            autoSelectBest ||
            (currentDraft.rateSource !== 'manual' &&
              (Number(currentDraft.base_rate_per_kg) <= 0 ||
                currentDraft.rateSource === 'preset' ||
                !sp.courier_service));

          if (shouldPopulate) {
            const evaluated = rows
              .map((row) => ({
                row,
                res: calculateSplitLogistics({
                  qty: sp.split_qty,
                  unitCogs: skuItem.unit_cogs,
                  actualWeightKg: skuItem.actual_weight_kg,
                  lengthCm: skuItem.length_cm,
                  widthCm: skuItem.width_cm,
                  heightCm: skuItem.height_cm,
                  dgLevel: skuItem.dg_level,
                  isJabodetabek: isJabo,
                  courierService: row.courier_service,
                  ratePerKg: row.rate_per_kg,
                  minWeightKg: row.min_weight_kg,
                  minCharge: row.min_charge,
                  corporateDiscountPct: row.corporate_discount_pct,
                  useInsurance: currentDraft.use_insurance,
                  woodenPacking: currentDraft.wooden_packing,
                  requirePhysicalPod: currentDraft.require_physical_pod,
                }),
              }))
              .filter((e) => e.res.eligible)
              .sort((a, b) => a.res.netLogisticsCost - b.res.netLogisticsCost);

            const targetRow =
              autoSelectBest && evaluated.length > 0
                ? evaluated[0].row
                : rows.find(
                    (r) =>
                      r.courier_service.trim().toLowerCase() ===
                      currentDraft.courier_service.trim().toLowerCase(),
                  ) ??
                  evaluated[0]?.row ??
                  rows[0];

            if (targetRow) {
              updated[sp.id] = {
                ...currentDraft,
                courier_service: targetRow.courier_service,
                base_rate_per_kg: Number(targetRow.rate_per_kg) || 0,
                min_weight_kg: Number(targetRow.min_weight_kg ?? 1),
                min_charge: targetRow.min_charge ?? null,
                corporate_discount_pct: Number(
                  targetRow.corporate_discount_pct ??
                    getCorporateDiscountDefault(targetRow.courier_service),
                ),
                rateSource: 'lookup',
              };
            }
          }
        }
        return updated;
      });
    } finally {
      setLoadingRates(false);
    }
  };

  useEffect(() => {
    void loadRatesForAllSplits(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skuItem.id, warehouseSplitIdsKey]);

  const evaluatedCouriersBySplit = useMemo(() => {
    const map: Record<string, EvaluatedCourierOption[]> = {};
    for (const sp of warehouseSplits) {
      const rows = ratesBySplit[sp.id] ?? [];
      const draft = drafts[sp.id];
      const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);

      const list: EvaluatedCourierOption[] = rows.map((rateRow) => ({
        rateRow,
        logistics: calculateSplitLogistics({
          qty: sp.split_qty,
          unitCogs: skuItem.unit_cogs,
          actualWeightKg: skuItem.actual_weight_kg,
          lengthCm: skuItem.length_cm,
          widthCm: skuItem.width_cm,
          heightCm: skuItem.height_cm,
          dgLevel: skuItem.dg_level,
          isJabodetabek: isJabo,
          courierService: rateRow.courier_service,
          ratePerKg: rateRow.rate_per_kg,
          minWeightKg: rateRow.min_weight_kg,
          minCharge: rateRow.min_charge,
          corporateDiscountPct: rateRow.corporate_discount_pct,
          useInsurance: draft?.use_insurance ?? sp.use_insurance,
          woodenPacking: draft?.wooden_packing ?? sp.wooden_packing,
          requirePhysicalPod: draft?.require_physical_pod ?? sp.require_physical_pod,
        }),
      }));

      list.sort((a, b) => {
        if (a.logistics.eligible !== b.logistics.eligible) {
          return a.logistics.eligible ? -1 : 1;
        }
        return a.logistics.netLogisticsCost - b.logistics.netLogisticsCost;
      });
      map[sp.id] = list;
    }
    return map;
  }, [warehouseSplits, ratesBySplit, drafts, skuItem]);

  const splitLogisticsById = useMemo(() => {
    const map: Record<string, ShipmentLogisticsResult> = {};
    for (const sp of warehouseSplits) {
      const draft = drafts[sp.id];
      const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
      if (!draft) continue;
      map[sp.id] = calculateSplitLogistics({
        qty: sp.split_qty,
        unitCogs: skuItem.unit_cogs,
        actualWeightKg: skuItem.actual_weight_kg,
        lengthCm: skuItem.length_cm,
        widthCm: skuItem.width_cm,
        heightCm: skuItem.height_cm,
        dgLevel: skuItem.dg_level,
        isJabodetabek: isJabo,
        courierService: draft.courier_service,
        ratePerKg: draft.base_rate_per_kg,
        minWeightKg: draft.min_weight_kg,
        minCharge: draft.min_charge,
        corporateDiscountPct: draft.corporate_discount_pct,
        useInsurance: draft.use_insurance,
        woodenPacking: draft.wooden_packing,
        requirePhysicalPod: draft.require_physical_pod,
      });
    }
    return map;
  }, [warehouseSplits, drafts, skuItem]);

  const finalQuote = useMemo(() => {
    return calculateFinalQuotePrices({
      splits: effectiveSplits.map((sp) => ({
        splitId: sp.id,
        qty: sp.split_qty,
        netLogisticsCost:
          sp.fulfillment_method === 'DROPSHIP'
            ? 0
            : splitLogisticsById[sp.id]?.eligible
            ? splitLogisticsById[sp.id].netLogisticsCost
            : 0,
      })),
      unitCogs: skuItem.unit_cogs,
      targetMarginPct,
      includePpn,
      pricingMode,
    });
  }, [effectiveSplits, splitLogisticsById, skuItem.unit_cogs, targetMarginPct, includePpn, pricingMode]);

  const hasIneligibleSplit = warehouseSplits.some(
    (sp) => splitLogisticsById[sp.id] && !splitLogisticsById[sp.id].eligible,
  );
  const missingCogs = skuItem.unit_cogs <= 0;

  const updateDraft = (splitId: string, patch: Partial<SplitDraftState>) => {
    setDrafts((prev) => {
      const curr = prev[splitId];
      if (!curr) return prev;
      return { ...prev, [splitId]: { ...curr, ...patch } };
    });
  };

  const applyCourierOption = (splitId: string, option: ShippingRateLookupRow) => {
    updateDraft(splitId, {
      courier_service: option.courier_service,
      base_rate_per_kg: Number(option.rate_per_kg) || 0,
      min_weight_kg: Number(option.min_weight_kg ?? 1),
      min_charge: option.min_charge ?? null,
      corporate_discount_pct: Number(
        option.corporate_discount_pct ?? getCorporateDiscountDefault(option.courier_service),
      ),
      rateSource: 'lookup',
    });
  };

  const handleSave = async (markDone: boolean) => {
    setIsSaving(true);
    setSaveBanner(null);
    try {
      const quoteBySplitId = new Map(finalQuote.splitQuotes.map((q) => [q.splitId, q]));
      const updatedSplits: RfqShipmentSplit[] = effectiveSplits.map((sp) => {
        const q = quoteBySplitId.get(sp.id);
        if (sp.fulfillment_method === 'DROPSHIP') {
          return {
            ...sp,
            courier_service: null,
            base_rate_per_kg: 0,
            corporate_discount_pct: 0,
            use_insurance: false,
            wooden_packing: false,
            require_physical_pod: false,
            net_logistics_cost: 0,
            final_selling_price_unit: q?.finalSellingPriceUnit ?? 0,
            final_selling_price_total: q?.finalSellingPriceTotal ?? 0,
          };
        }
        const draft = drafts[sp.id];
        const logistics = splitLogisticsById[sp.id];
        return {
          ...sp,
          courier_service: draft?.courier_service ?? sp.courier_service,
          base_rate_per_kg: draft?.base_rate_per_kg ?? sp.base_rate_per_kg,
          min_weight_kg: draft?.min_weight_kg ?? sp.min_weight_kg,
          min_charge: draft?.min_charge ?? sp.min_charge,
          corporate_discount_pct:
            draft?.corporate_discount_pct ?? sp.corporate_discount_pct,
          use_insurance: draft?.use_insurance ?? sp.use_insurance,
          wooden_packing: draft?.wooden_packing ?? sp.wooden_packing,
          require_physical_pod: draft?.require_physical_pod ?? sp.require_physical_pod,
          net_logistics_cost: Math.round(logistics?.netLogisticsCost ?? 0),
          final_selling_price_unit: q?.finalSellingPriceUnit ?? 0,
          final_selling_price_total: q?.finalSellingPriceTotal ?? 0,
        };
      });

      const res = await saveSplitLogisticsAndMarkSkuDone({
        rfqId: skuItem.rfq_id,
        skuItemId: skuItem.id,
        targetMarginPct,
        includePpn,
        pricingMode,
        splits: updatedSplits,
        markDone,
      });

      setSaveBanner(
        markDone
          ? res.allSkusCompleted
            ? 'SKU marked DONE and all SKUs in this RFQ are now COMPLETED.'
            : 'SKU logistics & quote saved and marked DONE.'
          : 'Draft logistics & margin saved.',
      );
      onSaved(res);
    } finally {
      setIsSaving(false);
    }
  };

  const dgMeta = DG_BADGE_MAP[skuItem.dg_level] ?? DG_BADGE_MAP[0];

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      {/* SKU Header Summary */}
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-900 text-white tabular-nums">
              {skuItem.sku_code}
            </span>
            <span
              className={`text-xs font-medium px-2 py-0.5 rounded border ${dgMeta.cls}`}
            >
              {dgMeta.label}
            </span>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                skuItem.calc_status === 'DONE'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-blue-50 text-blue-700 border-blue-200'
              }`}
            >
              {skuItem.calc_status}
            </span>
          </div>
          <h3 className="text-base font-bold text-slate-900 break-words">{skuItem.item_name}</h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
            <span>
              Total Qty: <strong className="text-slate-900">{skuItem.total_qty}</strong> units across{' '}
              <strong className="text-slate-900">{effectiveSplits.length}</strong> location
              {effectiveSplits.length === 1 ? '' : 's'}
            </span>
            <span>
              Unit HPP (COGS):{' '}
              <strong className={missingCogs ? 'text-rose-600' : 'text-slate-900'}>
                {missingCogs ? 'Pending Product PIC' : formatIdr(skuItem.unit_cogs)}
              </strong>
            </span>
            <span>
              Dim / Weight:{' '}
              <strong className="text-slate-900">
                {skuItem.actual_weight_kg} kg · {skuItem.length_cm}×{skuItem.width_cm}×
                {skuItem.height_cm} cm
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingRates}
            onClick={() => void loadRatesForAllSplits(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Auto-Pick Cheapest Eligible Couriers</span>
          </button>
          <button
            type="button"
            disabled={loadingRates}
            onClick={() => void loadRatesForAllSplits(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRates ? 'animate-spin' : ''}`} />
            <span>Refresh 15-Courier Rates</span>
          </button>
        </div>
      </div>

      {/* Pricing Mode, Margin & PPN Controls */}
      <div className="px-5 py-4 border-b border-slate-200 grid grid-cols-1 lg:grid-cols-3 gap-4 items-end bg-white">
        {/* Pricing Mode Switcher */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Quotation Pricing Mode
          </label>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setPricingMode('BLENDED')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                pricingMode === 'BLENDED'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Blended (Uniform)
            </button>
            <button
              type="button"
              onClick={() => setPricingMode('ITEMIZED')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                pricingMode === 'ITEMIZED'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Itemized (Per City)
            </button>
          </div>
        </div>

        {/* Margin Selector + 0.1% Stepper */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor={`sku-margin-${skuItem.id}`}
              className="text-xs font-semibold text-slate-700"
            >
              Target Gross Margin (%)
            </label>
            <div className="flex items-center gap-1">
              {MARGIN_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTargetMarginPct(preset)}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                    Math.abs(targetMarginPct - preset) < 0.01
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setTargetMarginPct((m) => Math.max(0, stepMarginPercent(m, -0.1)))
              }
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              aria-label="Decrease margin by 0.1%"
            >
              -0.1
            </button>
            <input
              id={`sku-margin-${skuItem.id}`}
              type="number"
              step="0.1"
              min="0"
              max="95"
              value={targetMarginPct}
              onChange={(e) => setTargetMarginPct(roundMarginPercent(Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900 text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={() =>
                setTargetMarginPct((m) => Math.min(95, stepMarginPercent(m, 0.1)))
              }
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              aria-label="Increase margin by 0.1%"
            >
              +0.1
            </button>
          </div>
        </div>

        {/* 11% PPN Toggle */}
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50">
          <div>
            <div className="text-xs font-semibold text-slate-800">Include B2B PPN (11%)</div>
            <div className="text-[11px] text-slate-500">
              {includePpn ? 'Final unit price includes 11% VAT' : 'Quoted Excl. PPN'}
            </div>
          </div>
          <label className="inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={includePpn}
              onChange={(e) => setIncludePpn(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
          </label>
        </div>
      </div>

      {/* Warning Banners */}
      {(missingCogs || hasIneligibleSplit) && (
        <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {missingCogs
              ? 'Product PIC has not entered Unit HPP (COGS) yet. Logistics can be simulated, or wait for COGS before finalizing.'
              : 'One or more destination splits use an ineligible courier for DG Level or Physical Return POD. Please switch courier.'}
          </span>
        </div>
      )}

      {/* Per-Destination Warehouse Shipment Splits */}
      <div className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Truck className="w-4 h-4 text-blue-600" />
            <span>
              Warehouse Freight Queue ({warehouseSplits.length} location
              {warehouseSplits.length === 1 ? '' : 's'})
            </span>
          </h4>
          <span className="text-xs text-slate-500">
            Origin: JAKARTA · Freight VAT 1.1% applied automatically
          </span>
        </div>

        {dropshipSplits.length > 0 && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 space-y-1.5">
            <div className="text-xs font-semibold text-emerald-900">
              Excluded Dropship Locations ({dropshipSplits.length}) — Net Logistics Locked at Rp 0
            </div>
            <div className="flex flex-wrap gap-2">
              {dropshipSplits.map((sp) => (
                <span
                  key={sp.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-200 bg-white text-[11px] text-emerald-900 tabular-nums"
                >
                  <strong>{sp.destination_city || 'Jakarta'}</strong> · {sp.split_qty} units · Rp 0 Freight
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          {warehouseSplits.map((sp) => {
            const draft = drafts[sp.id];
            const logistics = splitLogisticsById[sp.id];
            const options = evaluatedCouriersBySplit[sp.id] ?? [];
            const quoteLine = finalQuote.splitQuotes.find((q) => q.splitId === sp.id);
            const isJabo = isJabodetabekLocation(sp.destination_province, sp.destination_city);
            const isCompareOpen = openCompareSplitId === sp.id;
            const rateSource = options[0]?.rateRow.source_table;

            if (!draft) return null;

            return (
              <div
                key={sp.id}
                className="border border-slate-200 rounded-xl bg-slate-50/60 overflow-hidden"
              >
                {/* Split Header */}
                <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {sp.destination_city}, {sp.destination_province}
                        </span>
                        {sp.postal_code && (
                          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                            {sp.postal_code}
                          </span>
                        )}
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {isJabo ? 'Jabodetabek' : 'Outside Jabodetabek'}
                        </span>
                        {rateSource && (
                          <span className="text-[11px] text-slate-500">
                            {rateSource === 'shipping_rates_postalcode'
                              ? 'Postal Code DB Rate'
                              : rateSource === 'shipping_rates_city'
                              ? 'City DB Rate'
                              : '15-Courier Master Rate'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {sp.delivery_address || 'No street address entered'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 tabular-nums">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Split Qty</div>
                      <div className="text-sm font-bold text-slate-900">{sp.split_qty} units</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Net Logistics (incl. 1.1%)</div>
                      <div className="text-sm font-bold text-slate-900">
                        {logistics?.eligible ? formatIdr(Math.round(logistics.netLogisticsCost)) : '—'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Quote Unit / Total</div>
                      <div className="text-sm font-bold text-blue-700">
                        {formatIdr(quoteLine?.finalSellingPriceUnit ?? 0)}{' '}
                        <span className="text-xs font-medium text-slate-500">
                          ({formatIdr(quoteLine?.finalSellingPriceTotal ?? 0)})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Split Controls */}
                <div className="p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Courier Service
                    </label>
                    <select
                      value={
                        options.find(
                          (o) =>
                            o.rateRow.courier_service.trim().toLowerCase() ===
                            draft.courier_service.trim().toLowerCase(),
                        )?.rateRow.courier_service ??
                        options[0]?.rateRow.courier_service ??
                        draft.courier_service
                      }
                      onChange={(e) => {
                        const chosen = e.target.value;
                        const matched = options.find(
                          (o) =>
                            o.rateRow.courier_service.trim().toLowerCase() ===
                            chosen.trim().toLowerCase(),
                        );
                        if (matched) {
                          applyCourierOption(sp.id, matched.rateRow);
                        } else {
                          const preset = getPresetRateFallback(chosen, sp);
                          updateDraft(sp.id, {
                            courier_service: preset?.courier_service ?? chosen,
                            base_rate_per_kg: preset?.rate_per_kg ?? draft.base_rate_per_kg,
                            min_weight_kg: preset?.min_weight_kg ?? draft.min_weight_kg,
                            min_charge: preset?.min_charge ?? draft.min_charge,
                            corporate_discount_pct:
                              preset?.corporate_discount_pct ??
                              getCorporateDiscountDefault(chosen),
                            rateSource: 'lookup',
                          });
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {options.length === 0 && (
                        <option value={draft.courier_service}>{draft.courier_service}</option>
                      )}
                      {options.map((opt) => (
                        <option key={opt.rateRow.courier_service} value={opt.rateRow.courier_service}>
                          {opt.rateRow.courier_service}
                          {opt.logistics.eligible
                            ? ` — ${formatIdr(Math.round(opt.logistics.netLogisticsCost))}`
                            : ` (${opt.logistics.ineligibleReason})`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Rate / kg (IDR)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={draft.base_rate_per_kg}
                      onChange={(e) =>
                        updateDraft(sp.id, {
                          base_rate_per_kg: Math.max(0, Number(e.target.value) || 0),
                          rateSource: 'manual',
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-right tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Corp. Disc (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={draft.corporate_discount_pct}
                      onChange={(e) =>
                        updateDraft(sp.id, {
                          corporate_discount_pct: Math.min(
                            100,
                            Math.max(0, Number(e.target.value) || 0),
                          ),
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-right tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="md:col-span-4 flex flex-wrap items-center gap-3 pb-1.5">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.use_insurance}
                        onChange={(e) =>
                          updateDraft(sp.id, { use_insurance: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Insurance (0.2%)</span>
                    </label>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.wooden_packing}
                        onChange={(e) =>
                          updateDraft(sp.id, { wooden_packing: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Wooden Pack</span>
                    </label>

                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.require_physical_pod}
                        onChange={(e) =>
                          updateDraft(sp.id, { require_physical_pod: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Physical POD</span>
                    </label>
                  </div>
                </div>

                {/* Weight & Eligibility Bar + 15-Courier Drawer Toggle */}
                <div className="px-4 py-2.5 bg-slate-100/70 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  {logistics?.eligible ? (
                    <div className="flex flex-wrap items-center gap-3 text-slate-600 tabular-nums">
                      <span>
                        Chargeable: <strong>{logistics.chargeableWeightKg} kg</strong>
                      </span>
                      <span>
                        Billable: <strong>{logistics.billableWeightKg} kg</strong>
                      </span>
                      <span>
                        Net Freight: <strong>{formatIdr(Math.round(logistics.netShippingCost))}</strong>
                      </span>
                      {logistics.insuranceCost > 0 && (
                        <span>
                          Ins: <strong>{formatIdr(Math.round(logistics.insuranceCost))}</strong>
                        </span>
                      )}
                      {logistics.woodenPackingCost > 0 && (
                        <span>
                          Wood: <strong>{formatIdr(Math.round(logistics.woodenPackingCost))}</strong>
                        </span>
                      )}
                      {logistics.returnPodCost > 0 && (
                        <span>
                          POD: <strong>{formatIdr(Math.round(logistics.returnPodCost))}</strong>
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="text-rose-700 font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{logistics?.ineligibleReason ?? 'Ineligible Courier'}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setOpenCompareSplitId((prev) => (prev === sp.id ? null : sp.id))
                    }
                    className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
                  >
                    <span>Compare All {options.length} Couriers</span>
                    {isCompareOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* 15-Courier Rate Comparison Table */}
                {isCompareOpen && (
                  <div className="border-t border-slate-200 bg-white overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 font-semibold">Courier</th>
                          <th className="py-2 px-3 font-semibold text-right">Rate/kg</th>
                          <th className="py-2 px-3 font-semibold text-right">Min kg</th>
                          <th className="py-2 px-3 font-semibold text-right">Disc %</th>
                          <th className="py-2 px-3 font-semibold text-right">Billable kg</th>
                          <th className="py-2 px-3 font-semibold text-right">Net Logistics Cost</th>
                          <th className="py-2 px-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {options.map((opt) => {
                          const isSelected =
                            opt.rateRow.courier_service.toLowerCase() ===
                            draft.courier_service.toLowerCase();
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
                              <td className="py-2 px-3 font-medium text-slate-800">
                                {opt.rateRow.courier_service}
                                {!opt.logistics.eligible && (
                                  <span className="ml-2 text-[11px] text-rose-600 font-normal">
                                    ({opt.logistics.ineligibleReason})
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {formatIdr(opt.rateRow.rate_per_kg)}
                              </td>
                              <td className="py-2 px-3 text-right">{opt.rateRow.min_weight_kg}</td>
                              <td className="py-2 px-3 text-right">
                                {opt.rateRow.corporate_discount_pct}%
                              </td>
                              <td className="py-2 px-3 text-right">
                                {opt.logistics.eligible ? opt.logistics.billableWeightKg : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-slate-900">
                                {opt.logistics.eligible
                                  ? formatIdr(Math.round(opt.logistics.netLogisticsCost))
                                  : 'Ineligible'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  disabled={!opt.logistics.eligible}
                                  onClick={() => applyCourierOption(sp.id, opt.rateRow)}
                                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                                    isSelected
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700'
                                  }`}
                                >
                                  {isSelected ? 'Selected' : 'Select'}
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
            );
          })}
        </div>

        {/* Summary Output & Actions */}
        <div className="rounded-xl border border-slate-200 bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 tabular-nums">
            <div>
              <div className="text-[11px] text-slate-400">Total COGS (HPP)</div>
              <div className="text-sm font-bold">{formatIdr(finalQuote.totalCogs)}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Total Net Logistics</div>
              <div className="text-sm font-bold">
                {formatIdr(Math.round(finalQuote.totalNetLogisticsCost))}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">
                {pricingMode === 'BLENDED' ? 'Uniform Unit Quote' : 'Avg. Unit Quote'}
              </div>
              <div className="text-sm font-bold text-blue-300">
                {formatIdr(finalQuote.blendedSellingPriceUnit)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">
                Grand Quote Total ({includePpn ? 'Incl. 11% PPN' : 'Excl. PPN'})
              </div>
              <div className="text-base font-bold text-emerald-300">
                {formatIdr(finalQuote.grandTotalInclPpn)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSaving || effectiveSplits.length === 0}
              onClick={() => void handleSave(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Draft</span>
            </button>
            <button
              type="button"
              disabled={isSaving || effectiveSplits.length === 0 || hasIneligibleSplit}
              onClick={() => void handleSave(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Save & Mark SKU Done</span>
            </button>
          </div>
        </div>

        {saveBanner && (
          <div className="px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveBanner}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Keep unused import guard clean
void Layers;
void Package;
