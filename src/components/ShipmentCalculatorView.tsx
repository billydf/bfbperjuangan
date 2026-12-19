import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Check,
  Package,
  RotateCcw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { fetchActiveBuilderDataFromDb } from '../lib/multiLocationRfq';
import { fetchRfqDetailFromDb } from '../lib/supabaseData';
import { RFQ, RfqItem, RfqSkuItem, UserRole } from '../types/rfq';
import { formatIdr, roundMarginPercent, stepMarginPercent } from '../utils/formatters';
import {
  calculateRfqPricing,
  compareCouriersForShipment,
  COURIER_RATE_PRESETS,
  CourierPreset,
  fetchCourierCatalogFromSupabase,
  ShipmentCalculationInput,
  ShipmentCalculationResult,
} from '../utils/shipmentCalculator';

interface ShipmentCalculatorViewProps {
  rfqs?: RFQ[];
  userRole?: UserRole;
  initialValues?: Partial<ShipmentCalculationInput>;
  contextLabel?: string;
  onApplyLogisticsCost?: (
    totalLogisticsCostRounded: number,
    result: ShipmentCalculationResult,
    input: ShipmentCalculationInput,
  ) => void;
  onCancelModal?: () => void;
}

const DEFAULT_INPUT: ShipmentCalculationInput = {
  qty: 5,
  unitCogs: 4500000,
  actualWeightKg: 4.5,
  lengthCm: 42,
  widthCm: 32,
  heightCm: 24,
  dgLevel: 0,
  isJabodetabek: true,
  courierService: 'JNE Reg',
  ratePerKg: 10000,
  minWeightKg: 1,
  minCharge: null,
  corporateDiscountPct: 20,
  useInsurance: true,
  insuranceRate: 0.002,
  woodenPacking: false,
  requirePhysicalPod: false,
  targetMarginPct: 8,
  includePpn: true,
};

export function ShipmentCalculatorView({
  rfqs = [],
  userRole,
  initialValues,
  contextLabel,
  onApplyLogisticsCost,
  onCancelModal,
}: ShipmentCalculatorViewProps) {
  const isAuthorizedAdmin = !userRole || userRole === 'SALES_ADMIN';
  const [courierCatalog, setCourierCatalog] = useState<CourierPreset[]>(COURIER_RATE_PRESETS);
  const [selectedRfqId, setSelectedRfqId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [loadingRfqSku, setLoadingRfqSku] = useState(false);

  const loadedRfqCacheRef = useRef<
    Record<string, { skuItems: RfqSkuItem[]; detailRfq?: RFQ | null }>
  >({});
  const activeFetchSeqRef = useRef(0);
  const selectedRfqIdRef = useRef('');
  const selectedItemIdRef = useRef('');
  selectedRfqIdRef.current = selectedRfqId;
  selectedItemIdRef.current = selectedItemId;

  const [input, setInput] = useState<ShipmentCalculationInput>(() => ({
    ...DEFAULT_INPUT,
    ...initialValues,
  }));

  useEffect(() => {
    let active = true;
    void fetchCourierCatalogFromSupabase().then((catalog) => {
      if (active) setCourierCatalog(catalog);
    });
    return () => {
      active = false;
    };
  }, []);

  const selectableRfqs = useMemo(
    () => rfqs.filter((r) => r.items && r.items.length > 0),
    [rfqs],
  );

  const selectedRfq = useMemo(
    () => selectableRfqs.find((r) => r.id === selectedRfqId) ?? null,
    [selectableRfqs, selectedRfqId],
  );

  const matchSkuForRfqItem = (
    rfq: RFQ,
    item: RfqItem,
    itemIdx: number,
    skuItems: RfqSkuItem[],
  ): RfqSkuItem | undefined => {
    if (!skuItems || skuItems.length === 0) return undefined;
    const expectedCode = `sku-${rfq.rfqNumber ?? rfq.id}-${itemIdx + 1}`.toLowerCase();
    const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
    const titleNorm = (item.title || '').trim().toLowerCase();
    const origNorm = (item.originalItemName || '').trim().toLowerCase();

    return (
      skuItems.find((s) => itemSkuCode && (s.sku_code ?? '').toLowerCase() === itemSkuCode) ??
      skuItems.find(
        (s) =>
          (s.item_name ?? '').trim().toLowerCase() === titleNorm ||
          (origNorm && (s.item_name ?? '').trim().toLowerCase() === origNorm),
      ) ??
      skuItems.find((s) => (s.sku_code ?? '').toLowerCase() === expectedCode) ??
      skuItems[itemIdx]
    );
  };

  const applyRfqItem = (
    rfq: RFQ,
    item: RfqItem,
    itemIdx: number,
    cachedData?: { skuItems: RfqSkuItem[]; detailRfq?: RFQ | null },
  ) => {
    const effectiveRfq = cachedData?.detailRfq ?? rfq;
    const detailItem =
      cachedData?.detailRfq?.items?.find((i) => i.id === item.id) ??
      cachedData?.detailRfq?.items?.[itemIdx] ??
      item;
    const matchedSku = cachedData?.skuItems
      ? matchSkuForRfqItem(effectiveRfq, detailItem, itemIdx, cachedData.skuItems)
      : undefined;

    const skuUnitCogs = Number(matchedSku?.unit_cogs ?? 0);
    const resolvedUnitCogs =
      skuUnitCogs > 0 ? skuUnitCogs : Math.max(0, Number(detailItem.cogsIdr || 0));

    const skuWeight = Number(matchedSku?.actual_weight_kg ?? 0);
    const resolvedWeight =
      skuWeight > 0 ? skuWeight : Math.max(0, Number(detailItem.weightKg || 1));

    const skuLength = Number(matchedSku?.length_cm ?? 0);
    const resolvedLength =
      skuLength > 0 ? skuLength : Math.max(0, Number(detailItem.lengthCm || 1));

    const skuWidth = Number(matchedSku?.width_cm ?? 0);
    const resolvedWidth =
      skuWidth > 0 ? skuWidth : Math.max(0, Number(detailItem.widthCm || 1));

    const skuHeight = Number(matchedSku?.height_cm ?? 0);
    const resolvedHeight =
      skuHeight > 0 ? skuHeight : Math.max(0, Number(detailItem.heightCm || 1));

    setInput((prev) => ({
      ...prev,
      qty: Math.max(1, detailItem.quantity || Number(matchedSku?.total_qty ?? 1) || 1),
      unitCogs: Math.max(0, resolvedUnitCogs),
      actualWeightKg: resolvedWeight,
      lengthCm: resolvedLength,
      widthCm: resolvedWidth,
      heightCm: resolvedHeight,
      dgLevel: matchedSku ? matchedSku.dg_level : (detailItem.dgLevel ?? prev.dgLevel),
      targetMarginPct: roundMarginPercent(
        detailItem.markupPercent ??
          detailItem.requestedMarginPercent ??
          matchedSku?.target_margin_pct ??
          prev.targetMarginPct ??
          8,
      ),
      includePpn: effectiveRfq.includeTaxPpn ?? matchedSku?.include_ppn ?? prev.includePpn,
    }));
  };

  const hydrateRfqSkuAndApply = (rfq: RFQ, initialItem: RfqItem, initialIdx: number) => {
    const cached = loadedRfqCacheRef.current[rfq.id];
    applyRfqItem(rfq, initialItem, initialIdx, cached);

    const seq = ++activeFetchSeqRef.current;
    setLoadingRfqSku(true);
    void Promise.all([
      fetchActiveBuilderDataFromDb(rfq.id),
      fetchRfqDetailFromDb(rfq.id),
    ])
      .then(([builderData, detailRfq]) => {
        if (seq !== activeFetchSeqRef.current) return;
        const entry = {
          skuItems: builderData.skuItems ?? [],
          detailRfq,
        };
        loadedRfqCacheRef.current[rfq.id] = entry;

        if (selectedRfqIdRef.current !== rfq.id) return;
        const currentItemId = selectedItemIdRef.current || initialItem.id;
        const currentIdx = Math.max(
          0,
          rfq.items.findIndex((i) => i.id === currentItemId),
        );
        const currentItem = rfq.items[currentIdx] ?? initialItem;
        applyRfqItem(rfq, currentItem, currentIdx, entry);
      })
      .finally(() => {
        if (seq === activeFetchSeqRef.current) {
          setLoadingRfqSku(false);
        }
      });
  };

  const handleSelectCourierPreset = (
    courierService: string,
    overrideJabodetabek?: boolean,
  ) => {
    const preset = courierCatalog.find((c) => c.courierService === courierService);
    const jabodetabek = overrideJabodetabek ?? input.isJabodetabek;
    if (!preset) {
      setInput((prev) => ({ ...prev, courierService }));
      return;
    }
    setInput((prev) => ({
      ...prev,
      isJabodetabek: jabodetabek,
      courierService: preset.courierService,
      ratePerKg: jabodetabek ? preset.jabodetabekRatePerKg : preset.outsideJabodetabekRatePerKg,
      minWeightKg: preset.minWeightKg,
      minCharge: preset.minCharge,
      corporateDiscountPct: preset.corporateDiscountPct,
    }));
  };

  const handleToggleRegion = (jabodetabek: boolean) => {
    const preset = courierCatalog.find((c) => c.courierService === input.courierService);
    setInput((prev) => ({
      ...prev,
      isJabodetabek: jabodetabek,
      ...(preset
        ? {
            ratePerKg: jabodetabek
              ? preset.jabodetabekRatePerKg
              : preset.outsideJabodetabekRatePerKg,
          }
        : {}),
    }));
  };

  const result = useMemo(() => calculateRfqPricing(input), [input]);

  const comparisonRows = useMemo(
    () =>
      compareCouriersForShipment(
        {
          qty: input.qty,
          unitCogs: input.unitCogs,
          actualWeightKg: input.actualWeightKg,
          lengthCm: input.lengthCm,
          widthCm: input.widthCm,
          heightCm: input.heightCm,
          dgLevel: input.dgLevel,
          isJabodetabek: input.isJabodetabek,
          useInsurance: input.useInsurance,
          insuranceRate: input.insuranceRate,
          woodenPacking: input.woodenPacking,
          requirePhysicalPod: input.requirePhysicalPod,
          targetMarginPct: input.targetMarginPct,
          includePpn: input.includePpn,
        },
        courierCatalog,
      ),
    [
      input.qty,
      input.unitCogs,
      input.actualWeightKg,
      input.lengthCm,
      input.widthCm,
      input.heightCm,
      input.dgLevel,
      input.isJabodetabek,
      input.useInsurance,
      input.insuranceRate,
      input.woodenPacking,
      input.requirePhysicalPod,
      input.targetMarginPct,
      input.includePpn,
      courierCatalog,
    ],
  );

  const activeDivisor =
    input.courierService === 'Ginta Cargo' || input.courierService === 'JANIA' ? 4000 : 6000;
  const rawVolumetricTotal =
    ((input.lengthCm * input.widthCm * input.heightCm) / activeDivisor) * input.qty;
  const rawActualTotal = input.actualWeightKg * input.qty;

  const isModal = Boolean(onApplyLogisticsCost || onCancelModal);

  if (!isAuthorizedAdmin) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Top Utility Bar (Load from RFQ + Reset) */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              B2B RFQ Pricing &amp; Logistics Calculator
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {contextLabel ||
              'Calculate courier eligibility, volumetric 300g rounding, corporate discounts, insurance, wooden packing, POD, 1.1% freight VAT, gross margin, and 11% PPN.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isModal && selectableRfqs.length > 0 && (
            <>
              <select
                value={selectedRfqId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedRfqId(nextId);
                  setSelectedItemId('');
                  const found = selectableRfqs.find((r) => r.id === nextId);
                  if (found && found.items.length > 0) {
                    setSelectedItemId(found.items[0].id);
                    hydrateRfqSkuAndApply(found, found.items[0], 0);
                  } else {
                    activeFetchSeqRef.current += 1;
                    setLoadingRfqSku(false);
                  }
                }}
                aria-label="Load RFQ into calculator"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 max-w-[240px] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Load from RFQ...</option>
                {selectableRfqs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.rfqNumber} — {r.customerName}
                  </option>
                ))}
              </select>

              {selectedRfq && (
                <select
                  value={selectedItemId}
                  onChange={(e) => {
                    const itemId = e.target.value;
                    setSelectedItemId(itemId);
                    const foundIdx = selectedRfq.items.findIndex((i) => i.id === itemId);
                    const foundItem = foundIdx >= 0 ? selectedRfq.items[foundIdx] : undefined;
                    if (foundItem) {
                      const cached = loadedRfqCacheRef.current[selectedRfq.id];
                      if (cached) {
                        applyRfqItem(selectedRfq, foundItem, foundIdx, cached);
                      } else {
                        hydrateRfqSkuAndApply(selectedRfq, foundItem, foundIdx);
                      }
                    }
                  }}
                  aria-label="Load RFQ line item"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 max-w-[220px] focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {selectedRfq.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({item.quantity}x)
                    </option>
                  ))}
                </select>
              )}
              {loadingRfqSku && (
                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  Loading SKU COGS...
                </span>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => {
              activeFetchSeqRef.current += 1;
              setLoadingRfqSku(false);
              setSelectedRfqId('');
              setSelectedItemId('');
              setInput({ ...DEFAULT_INPUT, ...initialValues });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Calculator Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Inputs */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {/* Section A: Item Cost & Target Margin */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                01. Item COGS &amp; Commercial Margin
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={input.includePpn}
                  onChange={(e) =>
                    setInput((prev) => ({ ...prev, includePpn: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Include 11% B2B PPN</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Quantity (Units)
                </label>
                <input
                  type="number"
                  min={1}
                  value={input.qty}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      qty: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Unit COGS / HPP (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={input.unitCogs}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      unitCogs: Math.max(0, Math.round(Number.parseFloat(e.target.value) || 0)),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Target Gross Margin (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={99.9}
                  step="0.1"
                  value={input.targetMarginPct}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      setInput((prev) => ({
                        ...prev,
                        targetMarginPct: Math.min(
                          99.9,
                          stepMarginPercent(
                            prev.targetMarginPct ?? 8,
                            e.key === 'ArrowUp' ? 0.1 : -0.1,
                          ),
                        ),
                      }));
                    }
                  }}
                  onChange={(e) => {
                    const parsed = Number.parseFloat(e.target.value);
                    setInput((prev) => ({
                      ...prev,
                      targetMarginPct: Number.isNaN(parsed)
                        ? 0
                        : Math.min(99.9, roundMarginPercent(parsed)),
                    }));
                  }}
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Section B: Dimensions & Weight */}
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                02. Weight &amp; Volumetric Dimensions
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                Actual: {rawActualTotal.toFixed(2)} kg · Vol (÷{activeDivisor}):{' '}
                {rawVolumetricTotal.toFixed(2)} kg
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Actual Weight / Unit (kg)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={input.actualWeightKg}
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    setInput((prev) => ({
                      ...prev,
                      actualWeightKg: Number.isNaN(val) ? 0 : Math.max(0, val),
                    }));
                  }}
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Length (cm)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={input.lengthCm}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      lengthCm: Math.max(0, Number.parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Width (cm)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={input.widthCm}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      widthCm: Math.max(0, Number.parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Height (cm)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={input.heightCm}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      heightCm: Math.max(0, Number.parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Section C: Route, DG & Surcharges */}
          <div className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              03. Route, Dangerous Goods &amp; Handling Options
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">
                  Delivery Region
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => handleToggleRegion(true)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      input.isJabodetabek
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Jabodetabek
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleRegion(false)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      !input.isJabodetabek
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Outside Jabodetabek
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Dangerous Goods (DG) Classification
                </label>
                <select
                  value={input.dgLevel}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      dgLevel: Number(e.target.value) as 0 | 1 | 2,
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value={0}>Level 0 — Non-Dangerous Goods</option>
                  <option value={1}>Level 1 — Liquids &gt; 100ml</option>
                  <option value={2}>Level 2 — Lithium / Flammable / Corrosive</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:border-slate-300 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={input.useInsurance}
                  onChange={(e) =>
                    setInput((prev) => ({ ...prev, useInsurance: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">Cargo Insurance</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    0.2% of (COGS + Net Freight)
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:border-slate-300 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={input.woodenPacking}
                  onChange={(e) =>
                    setInput((prev) => ({ ...prev, woodenPacking: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">Wooden Packing</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    (L+W+H)/3 × Rp 3,500
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:border-slate-300 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={input.requirePhysicalPod}
                  onChange={(e) =>
                    setInput((prev) => ({ ...prev, requirePhysicalPod: e.target.checked }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">Physical Return POD</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Hardcopy signed delivery proof
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Section D: Courier Service & Rate Card Parameters */}
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                04. Courier Service &amp; Tariff Override
              </h3>
              <span className="text-xs text-slate-500">
                Freight VAT: <span className="font-medium text-slate-700 tabular-nums">1.1%</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Courier Service
                </label>
                <select
                  value={input.courierService}
                  onChange={(e) => handleSelectCourierPreset(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {courierCatalog.map((preset) => (
                    <option key={preset.courierService} value={preset.courierService}>
                      {preset.courierService} ({preset.serviceMode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Rate / kg (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={input.ratePerKg}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      ratePerKg: Math.max(0, Math.round(Number.parseFloat(e.target.value) || 0)),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2 min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Min Weight (kg)
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={input.minWeightKg}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      minWeightKg: Math.max(1, Number.parseFloat(e.target.value) || 1),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2 min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Disc (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={input.corporateDiscountPct}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      corporateDiscountPct: Math.min(
                        100,
                        Math.max(0, Number.parseFloat(e.target.value) || 0),
                      ),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Minimum Charge (IDR, Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={input.minCharge ?? ''}
                  placeholder="None"
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    setInput((prev) => ({
                      ...prev,
                      minCharge: raw === '' ? null : Math.max(0, Number.parseFloat(raw) || 0),
                    }));
                  }}
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Insurance Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.05"
                  disabled={!input.useInsurance}
                  value={Number(((input.insuranceRate ?? 0.002) * 100).toFixed(3))}
                  onChange={(e) => {
                    const pct = Number.parseFloat(e.target.value);
                    setInput((prev) => ({
                      ...prev,
                      insuranceRate: Number.isNaN(pct) ? 0.002 : Math.max(0, pct / 100),
                    }));
                  }}
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Live Results */}
        <div className="xl:col-span-5 space-y-4">
          {!result.eligible ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-rose-900">
                    Courier Ineligible — {result.ineligibleReason}
                  </div>
                  <p className="text-xs text-rose-800 mt-1">
                    {input.courierService} cannot be used with the current delivery region, DG level, or Physical Return POD requirement. Select an eligible carrier from the comparison table below.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Hero Result Summary */}
              <div className="px-5 py-4 bg-slate-900 text-white space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span className="font-medium">
                    {input.courierService} ·{' '}
                    {input.isJabodetabek ? 'Jabodetabek' : 'Outside Jabodetabek'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Eligible</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400">
                      Final Selling Total {input.includePpn ? '(Incl. PPN 11%)' : '(Excl. PPN)'}
                    </div>
                    <div className="text-xl sm:text-2xl font-bold text-white tabular-nums mt-0.5">
                      {formatIdr(result.finalSellingPriceTotal)}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-xs text-slate-400">Final Selling / Unit</div>
                    <div className="text-xl sm:text-2xl font-bold text-blue-300 tabular-nums mt-0.5">
                      {formatIdr(result.finalSellingPriceUnit)}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-400">Gross Net Profit ({input.targetMarginPct}%)</span>
                  <span className="font-semibold text-emerald-400 tabular-nums">
                    {formatIdr(Math.round(result.netProfitRp))}
                  </span>
                </div>
              </div>

              {/* Weight & Logistics Cost Breakdown */}
              <div className="p-5 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Truck className="w-3.5 h-3.5 text-slate-500" />
                    <span>Weight &amp; Logistics Breakdown</span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>
                        Chargeable Weight (÷{activeDivisor}, 300g rule
                        {input.courierService === 'JNE Reg' && input.woodenPacking
                          ? ', 1.5x wood'
                          : ''}
                        )
                      </span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {result.chargeableWeightKg.toFixed(2)} kg
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Billable Weight (Min {input.minWeightKg || 1} kg)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {result.billableWeightKg.toFixed(2)} kg
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Gross Shipping Cost</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.grossShippingCost))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Net Shipping ({input.corporateDiscountPct}% Corporate Disc.)</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.netShippingCost))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Cargo Insurance</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.insuranceCost))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Wooden Packing</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.woodenPackingCost))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Physical Return POD</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.returnPodCost))}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between font-semibold text-slate-900">
                      <span>Total Logistics Cost (Incl. 1.1% Freight VAT)</span>
                      <span className="text-blue-700 tabular-nums">
                        {formatIdr(Math.round(result.totalLogisticsCost))}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Margin & PPN Waterfall */}
                <div className="pt-4 border-t border-slate-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Package className="w-3.5 h-3.5 text-slate-500" />
                    <span>B2B Pricing &amp; Margin Waterfall</span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Total Product COGS ({input.qty} × {formatIdr(input.unitCogs)})</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.totalCogs))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Product Selling Price (Excl. PPN · {input.targetMarginPct}% GM)</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.sellingPriceExclPpn))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>B2B PPN ({input.includePpn ? '11% of Product' : '0%'})</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.ppnAmount))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Total Logistics Cost (Incl. 1.1% Freight VAT)</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatIdr(Math.round(result.totalLogisticsCost))}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-slate-900">
                      <span>Final Selling Price (Total)</span>
                      <span className="text-blue-700 tabular-nums">
                        {formatIdr(result.finalSellingPriceTotal)}
                      </span>
                    </div>
                  </div>
                </div>

                {(onApplyLogisticsCost || onCancelModal) && (
                  <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                    {onCancelModal && (
                      <button
                        type="button"
                        onClick={onCancelModal}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {onApplyLogisticsCost && (
                      <button
                        type="button"
                        onClick={() =>
                          onApplyLogisticsCost(
                            Math.round(result.totalLogisticsCost),
                            result,
                            input,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          Apply {formatIdr(Math.round(result.totalLogisticsCost))} Logistics Cost
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Full-Width Courier Eligibility & Cost Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Courier Eligibility &amp; Rate Comparison Matrix
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Instant evaluation across all couriers for {input.qty} unit{input.qty === 1 ? '' : 's'},{' '}
              {input.isJabodetabek ? 'Jabodetabek' : 'Outside Jabodetabek'}, DG Level {input.dgLevel}
              {input.requirePhysicalPod ? ', Physical POD' : ''}.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {comparisonRows.filter((r) => r.result.eligible).length} of {comparisonRows.length} eligible
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">Courier Service</th>
                <th className="py-2.5 px-4">Eligibility</th>
                <th className="py-2.5 px-4 text-right">Rate / kg</th>
                <th className="py-2.5 px-4 text-right">Billable kg</th>
                <th className="py-2.5 px-4 text-right">Corp. Disc</th>
                <th className="py-2.5 px-4 text-right">Total Logistics (+1.1%)</th>
                <th className="py-2.5 px-4 text-right">Final Selling Total</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {comparisonRows.map(({ preset, appliedRatePerKg, result: rowRes }) => {
                const isSelected = input.courierService === preset.courierService;
                return (
                  <tr
                    key={preset.courierService}
                    className={
                      isSelected
                        ? 'bg-blue-50/60'
                        : !rowRes.eligible
                        ? 'bg-slate-50/60 text-slate-400'
                        : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{preset.courierService}</div>
                      <div className="text-[11px] text-slate-500">
                        {preset.serviceMode} · ÷{preset.volumetricDivisor} · Min {preset.minWeightKg} kg
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      {rowRes.eligible ? (
                        <span className="font-medium text-emerald-700">Eligible</span>
                      ) : (
                        <span className="font-medium text-rose-600">{rowRes.ineligibleReason}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                      {formatIdr(appliedRatePerKg)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                      {rowRes.eligible ? `${rowRes.billableWeightKg.toFixed(2)} kg` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                      {preset.corporateDiscountPct}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-slate-900">
                      {rowRes.eligible ? formatIdr(Math.round(rowRes.totalLogisticsCost)) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-blue-700">
                      {rowRes.eligible ? formatIdr(rowRes.finalSellingPriceTotal) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        disabled={!rowRes.eligible}
                        onClick={() => handleSelectCourierPreset(preset.courierService)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{isSelected ? 'Selected' : 'Select'}</span>
                        {!isSelected && <ArrowRight className="w-3 h-3" />}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
