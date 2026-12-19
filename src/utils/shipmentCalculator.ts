import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface ShipmentCalculationInput {
  qty: number;
  unitCogs: number; // Internal HPP
  actualWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  dgLevel: 0 | 1 | 2; // 0 = Non-DG, 1 = Liquids > 100ml, 2 = Lithium/Flammable/Corrosive
  isJabodetabek: boolean;
  courierService: string;
  ratePerKg: number;
  minWeightKg: number;
  minCharge?: number | null;
  corporateDiscountPct: number; // e.g., 20 for JNE Reg, 15 for IDL, 5 for FL
  useInsurance: boolean;
  insuranceRate?: number; // Default 0.002 (0.2%)
  woodenPacking: boolean;
  requirePhysicalPod: boolean;
  targetMarginPct?: number; // Standard gross margin %
  includePpn?: boolean; // 11% B2B VAT
}

export interface ShipmentLogisticsResult {
  eligible: boolean;
  ineligibleReason?: string;
  chargeableWeightKg: number;
  billableWeightKg: number;
  grossShippingCost: number;
  netShippingCost: number;
  insuranceCost: number;
  woodenPackingCost: number;
  returnPodCost: number;
  netLogisticsCost: number; // Total freight + extras + 1.1% freight VAT
}

export interface ShipmentCalculationResult {
  eligible: boolean;
  ineligibleReason?: string;
  chargeableWeightKg: number;
  billableWeightKg: number;
  grossShippingCost: number;
  netShippingCost: number;
  insuranceCost: number;
  woodenPackingCost: number;
  returnPodCost: number;
  totalLogisticsCost: number; // Includes 1.1% freight VAT
  totalCogs: number;
  totalBaseCost: number;
  sellingPriceExclPpn: number;
  ppnAmount: number;
  finalSellingPriceTotal: number;
  finalSellingPriceUnit: number;
  netProfitRp: number;
}

const DG_1_ALLOWED_OUTSIDE = [
  'JNE Land (JTR)',
  'MEX',
  'IDL',
  '21 Express Land',
  'First Logistics (FL)',
];

const DG_2_ALLOWED_OUTSIDE = ['JNE Land (JTR)', 'MEX', 'IDL', '21 Express Land'];

export function isJabodetabekLocation(province?: string | null, city?: string | null): boolean {
  const text = `${province ?? ''} ${city ?? ''}`.toLowerCase();
  if (!text.trim()) return false;
  return (
    text.includes('jakarta') ||
    text.includes('dki') ||
    text.includes('bogor') ||
    text.includes('depok') ||
    text.includes('tangerang') ||
    text.includes('bekasi')
  );
}

export function getCorporateDiscountDefault(courierService: string): number {
  const normalized = courierService.trim().toLowerCase();
  if (normalized === 'jne reg') return 20;
  if (normalized === 'idl') return 15;
  if (normalized === 'first logistics (fl)' || normalized === 'first logistics') return 5;
  const preset = COURIER_RATE_PRESETS.find(
    (c) => c.courierService.toLowerCase() === normalized,
  );
  return preset ? preset.corporateDiscountPct : 10;
}

export function calculateSplitLogistics(
  input: ShipmentCalculationInput,
): ShipmentLogisticsResult {
  // 1. Dangerous Goods (DG) Eligibility Check
  if (!input.isJabodetabek) {
    if (input.dgLevel === 1 && !DG_1_ALLOWED_OUTSIDE.includes(input.courierService)) {
      return {
        eligible: false,
        ineligibleReason: 'Out of Area for DG Level 1',
        chargeableWeightKg: 0,
        billableWeightKg: 0,
        grossShippingCost: 0,
        netShippingCost: 0,
        insuranceCost: 0,
        woodenPackingCost: 0,
        returnPodCost: 0,
        netLogisticsCost: 0,
      };
    }
    if (input.dgLevel === 2 && !DG_2_ALLOWED_OUTSIDE.includes(input.courierService)) {
      return {
        eligible: false,
        ineligibleReason: 'Out of Area for DG Level 2',
        chargeableWeightKg: 0,
        billableWeightKg: 0,
        grossShippingCost: 0,
        netShippingCost: 0,
        insuranceCost: 0,
        woodenPackingCost: 0,
        returnPodCost: 0,
        netLogisticsCost: 0,
      };
    }
  }

  // 2. Physical POD Check
  if (
    input.requirePhysicalPod &&
    (input.courierService === 'BES Reg' || input.courierService === 'BES Trucking')
  ) {
    return {
      eligible: false,
      ineligibleReason: 'Physical Return POD Not Supported',
      chargeableWeightKg: 0,
      billableWeightKg: 0,
      grossShippingCost: 0,
      netShippingCost: 0,
      insuranceCost: 0,
      woodenPackingCost: 0,
      returnPodCost: 0,
      netLogisticsCost: 0,
    };
  }

  // 3. Volumetric & 300g Rounding Rule
  const divisor =
    input.courierService === 'Ginta Cargo' || input.courierService === 'JANIA' ? 4000 : 6000;
  const totalVolumetric =
    ((input.lengthCm * input.widthCm * input.heightCm) / divisor) * input.qty;
  const totalActual = input.actualWeightKg * input.qty;
  const rawMaxWeight = Math.max(totalActual, totalVolumetric);

  let roundedWeight = 0;
  if (rawMaxWeight > 0) {
    if (rawMaxWeight < 1) {
      roundedWeight = 1;
    } else {
      const decimalPart = rawMaxWeight - Math.floor(rawMaxWeight);
      roundedWeight = decimalPart < 0.3 ? Math.floor(rawMaxWeight) : Math.ceil(rawMaxWeight);
    }
  }

  // JNE Reg Wooden Packing 1.5x weight multiplier
  const chargeableWeightKg =
    input.courierService === 'JNE Reg' && input.woodenPacking
      ? roundedWeight * 1.5
      : roundedWeight;

  // 4. Minimum Weight / Trucking Enforcement
  const billableWeightKg = Math.max(input.minWeightKg || 1, chargeableWeightKg);

  // 5. Gross & Discounted Shipping Cost
  let grossShippingCost = billableWeightKg * input.ratePerKg;
  if (input.minCharge && grossShippingCost < input.minCharge) {
    grossShippingCost = input.minCharge;
  }
  const netShippingCost = grossShippingCost * (1 - input.corporateDiscountPct / 100);

  // 6. Additional Fees (Insurance, Wooden Packing, Return POD)
  const totalCogs = input.qty * input.unitCogs;
  const insRate = input.insuranceRate ?? 0.002;
  const insuranceCost = input.useInsurance ? (totalCogs + netShippingCost) * insRate : 0;
  const woodenPackingCost = input.woodenPacking
    ? ((input.lengthCm + input.widthCm + input.heightCm) / 3) * 3500
    : 0;

  let returnPodCost = 0;
  if (input.requirePhysicalPod) {
    if (input.courierService === 'NCS') {
      returnPodCost = input.isJabodetabek ? 6000 : 8000;
    } else if (input.courierService === 'J&T Cargo') {
      returnPodCost = input.isJabodetabek ? 20000 : 30000;
    }
  }

  // Logistics Total including 1.1% Freight VAT
  const netLogisticsCost =
    (netShippingCost + insuranceCost + woodenPackingCost + returnPodCost) * 1.011;

  return {
    eligible: true,
    chargeableWeightKg,
    billableWeightKg,
    grossShippingCost,
    netShippingCost,
    insuranceCost,
    woodenPackingCost,
    returnPodCost,
    netLogisticsCost,
  };
}

export interface SplitQuoteInput {
  splitId: string;
  qty: number;
  netLogisticsCost: number;
}

export interface SplitQuoteOutput {
  splitId: string;
  qty: number;
  netLogisticsCost: number;
  sellingPriceExclPpn: number;
  ppnAmount: number;
  finalSellingPriceTotal: number;
  finalSellingPriceUnit: number;
}

export interface FinalQuotePricingResult {
  pricingMode: 'BLENDED' | 'ITEMIZED';
  totalQty: number;
  totalCogs: number;
  totalNetLogisticsCost: number;
  totalBaseCost: number;
  grandTotalExclPpn: number;
  grandPpnAmount: number;
  grandTotalInclPpn: number;
  blendedSellingPriceUnit: number;
  netProfitRp: number;
  splitQuotes: SplitQuoteOutput[];
}

export function calculateFinalQuotePrices(params: {
  splits: SplitQuoteInput[];
  unitCogs: number;
  targetMarginPct: number;
  includePpn: boolean;
  pricingMode: 'BLENDED' | 'ITEMIZED';
}): FinalQuotePricingResult {
  const { splits, unitCogs, targetMarginPct, includePpn, pricingMode } = params;
  const totalQty = splits.reduce((acc, s) => acc + Math.max(0, s.qty), 0);
  const totalCogsAll = totalQty * unitCogs;
  const totalLogisticsAll = splits.reduce((acc, s) => acc + Math.max(0, s.netLogisticsCost), 0);
  const totalBaseCost = totalCogsAll + totalLogisticsAll;
  const safeMarginDivisor = Math.max(0.01, 1 - targetMarginPct / 100);

  if (pricingMode === 'BLENDED') {
    const grandTotalExclPpn = totalCogsAll / safeMarginDivisor;
    const grandPpnAmount = includePpn ? grandTotalExclPpn * 0.11 : 0;
    const grandTotalInclPpn = Math.ceil(
      grandTotalExclPpn + grandPpnAmount + totalLogisticsAll,
    );
    const blendedUnit = totalQty > 0 ? Math.ceil(grandTotalInclPpn / totalQty) : 0;

    return {
      pricingMode,
      totalQty,
      totalCogs: totalCogsAll,
      totalNetLogisticsCost: totalLogisticsAll,
      totalBaseCost,
      grandTotalExclPpn,
      grandPpnAmount,
      grandTotalInclPpn: splits.reduce((sum, s) => sum + blendedUnit * s.qty, 0),
      blendedSellingPriceUnit: blendedUnit,
      netProfitRp: grandTotalExclPpn - totalCogsAll,
      splitQuotes: splits.map((s) => {
        const share = totalQty > 0 ? s.qty / totalQty : 0;
        const splitExclPpn = grandTotalExclPpn * share;
        const splitPpn = grandPpnAmount * share;
        return {
          splitId: s.splitId,
          qty: s.qty,
          netLogisticsCost: s.netLogisticsCost,
          sellingPriceExclPpn: splitExclPpn,
          ppnAmount: splitPpn,
          finalSellingPriceUnit: blendedUnit,
          finalSellingPriceTotal: blendedUnit * s.qty,
        };
      }),
    };
  }

  // ITEMIZED mode: exact margin & PPN on product COGS, with freight (incl. 1.1% VAT) added after PPN
  const splitQuotes: SplitQuoteOutput[] = splits.map((s) => {
    const safeQty = Math.max(1, s.qty);
    const splitCogs = s.qty * unitCogs;
    const splitExclPpn = splitCogs / safeMarginDivisor;
    const splitPpn = includePpn ? splitExclPpn * 0.11 : 0;
    const splitTotal = Math.ceil(splitExclPpn + splitPpn + s.netLogisticsCost);
    const splitUnit = s.qty > 0 ? Math.ceil(splitTotal / safeQty) : 0;
    return {
      splitId: s.splitId,
      qty: s.qty,
      netLogisticsCost: s.netLogisticsCost,
      sellingPriceExclPpn: splitExclPpn,
      ppnAmount: splitPpn,
      finalSellingPriceTotal: splitTotal,
      finalSellingPriceUnit: splitUnit,
    };
  });

  const grandTotalExclPpn = splitQuotes.reduce((acc, q) => acc + q.sellingPriceExclPpn, 0);
  const grandPpnAmount = splitQuotes.reduce((acc, q) => acc + q.ppnAmount, 0);
  const grandTotalInclPpn = splitQuotes.reduce((acc, q) => acc + q.finalSellingPriceTotal, 0);

  return {
    pricingMode,
    totalQty,
    totalCogs: totalCogsAll,
    totalNetLogisticsCost: totalLogisticsAll,
    totalBaseCost,
    grandTotalExclPpn,
    grandPpnAmount,
    grandTotalInclPpn,
    blendedSellingPriceUnit: totalQty > 0 ? Math.ceil(grandTotalInclPpn / totalQty) : 0,
    netProfitRp: grandTotalExclPpn - totalCogsAll,
    splitQuotes,
  };
}

export function calculateRfqPricing(input: ShipmentCalculationInput): ShipmentCalculationResult {
  const targetMarginPct = input.targetMarginPct ?? 8;
  const includePpn = input.includePpn ?? true;

  const logistics = calculateSplitLogistics(input);
  if (!logistics.eligible) {
    return {
      eligible: false,
      ineligibleReason: logistics.ineligibleReason,
      chargeableWeightKg: 0,
      billableWeightKg: 0,
      grossShippingCost: 0,
      netShippingCost: 0,
      insuranceCost: 0,
      woodenPackingCost: 0,
      returnPodCost: 0,
      totalLogisticsCost: 0,
      totalCogs: 0,
      totalBaseCost: 0,
      sellingPriceExclPpn: 0,
      ppnAmount: 0,
      finalSellingPriceTotal: 0,
      finalSellingPriceUnit: 0,
      netProfitRp: 0,
    };
  }

  // Guard invalid margin divisor (>= 100%)
  if (targetMarginPct >= 100) {
    return {
      eligible: false,
      ineligibleReason: 'Target Margin % must be below 100%',
      chargeableWeightKg: 0,
      billableWeightKg: 0,
      grossShippingCost: 0,
      netShippingCost: 0,
      insuranceCost: 0,
      woodenPackingCost: 0,
      returnPodCost: 0,
      totalLogisticsCost: 0,
      totalCogs: 0,
      totalBaseCost: 0,
      sellingPriceExclPpn: 0,
      ppnAmount: 0,
      finalSellingPriceTotal: 0,
      finalSellingPriceUnit: 0,
      netProfitRp: 0,
    };
  }

  // B2B Gross Margin & 11% PPN Calculation (PPN applies strictly to Product Selling Price; Logistics already includes 1.1% Freight VAT)
  const totalCogs = input.qty * input.unitCogs;
  const totalLogisticsCost = logistics.netLogisticsCost;
  const totalBaseCost = totalCogs + totalLogisticsCost;
  const sellingPriceExclPpn = totalCogs / (1 - targetMarginPct / 100);
  const ppnAmount = includePpn ? sellingPriceExclPpn * 0.11 : 0;
  const finalSellingPriceTotal = Math.ceil(sellingPriceExclPpn + ppnAmount + totalLogisticsCost);
  const safeQty = input.qty > 0 ? input.qty : 1;
  const finalSellingPriceUnit = Math.ceil(finalSellingPriceTotal / safeQty);
  const netProfitRp = sellingPriceExclPpn - totalCogs;

  return {
    eligible: true,
    chargeableWeightKg: logistics.chargeableWeightKg,
    billableWeightKg: logistics.billableWeightKg,
    grossShippingCost: logistics.grossShippingCost,
    netShippingCost: logistics.netShippingCost,
    insuranceCost: logistics.insuranceCost,
    woodenPackingCost: logistics.woodenPackingCost,
    returnPodCost: logistics.returnPodCost,
    totalLogisticsCost,
    totalCogs,
    totalBaseCost,
    sellingPriceExclPpn,
    ppnAmount,
    finalSellingPriceTotal,
    finalSellingPriceUnit,
    netProfitRp,
  };
}

export interface CourierPreset {
  courierService: string;
  serviceMode: 'Express' | 'Land / Trucking' | 'Air & Land Cargo';
  jabodetabekRatePerKg: number;
  outsideJabodetabekRatePerKg: number;
  minWeightKg: number;
  minCharge: number | null;
  corporateDiscountPct: number;
  volumetricDivisor: 4000 | 6000;
  notes: string;
}

export const COURIER_RATE_PRESETS: CourierPreset[] = [
  {
    courierService: 'JNE Reg',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 10000,
    outsideJabodetabekRatePerKg: 24000,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 20,
    volumetricDivisor: 6000,
    notes: '20% corporate discount; 1.5x chargeable weight multiplier if Wooden Packing is enabled.',
  },
  {
    courierService: 'JNE Land (JTR)',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 4000,
    outsideJabodetabekRatePerKg: 8500,
    minWeightKg: 10,
    minCharge: 40000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Min 10 kg; supports DG Level 1 & Level 2 outside Jabodetabek.',
  },
  {
    courierService: 'JNE YES',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 18000,
    outsideJabodetabekRatePerKg: 38000,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 15,
    volumetricDivisor: 6000,
    notes: 'Next-day priority air express service.',
  },
  {
    courierService: 'IDL',
    serviceMode: 'Air & Land Cargo',
    jabodetabekRatePerKg: 4500,
    outsideJabodetabekRatePerKg: 9500,
    minWeightKg: 10,
    minCharge: 50000,
    corporateDiscountPct: 15,
    volumetricDivisor: 6000,
    notes: '15% corporate discount; supports DG Level 1 & Level 2 outside Jabodetabek.',
  },
  {
    courierService: 'MEX',
    serviceMode: 'Air & Land Cargo',
    jabodetabekRatePerKg: 5000,
    outsideJabodetabekRatePerKg: 11000,
    minWeightKg: 10,
    minCharge: 50000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Supports DG Level 1 & Level 2 outside Jabodetabek.',
  },
  {
    courierService: '21 Express Land',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 4000,
    outsideJabodetabekRatePerKg: 8000,
    minWeightKg: 10,
    minCharge: 40000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Supports DG Level 1 & Level 2 outside Jabodetabek.',
  },
  {
    courierService: 'First Logistics (FL)',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 9000,
    outsideJabodetabekRatePerKg: 19000,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 5,
    volumetricDivisor: 6000,
    notes: '5% corporate discount; supports DG Level 1 outside Jabodetabek (non-DG2).',
  },
  {
    courierService: 'Ginta Cargo',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 3500,
    outsideJabodetabekRatePerKg: 7500,
    minWeightKg: 20,
    minCharge: 75000,
    corporateDiscountPct: 10,
    volumetricDivisor: 4000,
    notes: 'Uses 4,000 volumetric divisor; min 20 kg.',
  },
  {
    courierService: 'JANIA',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 3800,
    outsideJabodetabekRatePerKg: 7800,
    minWeightKg: 20,
    minCharge: 75000,
    corporateDiscountPct: 10,
    volumetricDivisor: 4000,
    notes: 'Uses 4,000 volumetric divisor; min 20 kg.',
  },
  {
    courierService: 'BES Reg',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 8500,
    outsideJabodetabekRatePerKg: 18500,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Physical Return POD is not supported.',
  },
  {
    courierService: 'BES Trucking',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 3500,
    outsideJabodetabekRatePerKg: 7000,
    minWeightKg: 15,
    minCharge: 60000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Min 15 kg; Physical Return POD is not supported.',
  },
  {
    courierService: 'NCS',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 9500,
    outsideJabodetabekRatePerKg: 21000,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Physical Return POD surcharge: Rp 6,000 (Jabodetabek) / Rp 8,000 (Outside).',
  },
  {
    courierService: 'J&T Cargo',
    serviceMode: 'Air & Land Cargo',
    jabodetabekRatePerKg: 4200,
    outsideJabodetabekRatePerKg: 8800,
    minWeightKg: 10,
    minCharge: 45000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Physical Return POD surcharge: Rp 20,000 (Jabodetabek) / Rp 30,000 (Outside).',
  },
  {
    courierService: 'TIKI Reg',
    serviceMode: 'Express',
    jabodetabekRatePerKg: 9500,
    outsideJabodetabekRatePerKg: 22500,
    minWeightKg: 1,
    minCharge: null,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Standard national express parcel coverage.',
  },
  {
    courierService: 'SiCepat Cargo',
    serviceMode: 'Land / Trucking',
    jabodetabekRatePerKg: 4300,
    outsideJabodetabekRatePerKg: 9000,
    minWeightKg: 10,
    minCharge: 45000,
    corporateDiscountPct: 10,
    volumetricDivisor: 6000,
    notes: 'Regional cargo trucking across Java, Sumatra, Kalimantan & Sulawesi.',
  },
];

export interface CourierComparisonRow {
  preset: CourierPreset;
  appliedRatePerKg: number;
  result: ShipmentCalculationResult;
}

export function compareCouriersForShipment(
  baseInput: Omit<
    ShipmentCalculationInput,
    'courierService' | 'ratePerKg' | 'minWeightKg' | 'minCharge' | 'corporateDiscountPct'
  >,
  catalog: CourierPreset[] = COURIER_RATE_PRESETS,
): CourierComparisonRow[] {
  return catalog.map((preset) => {
    const appliedRatePerKg = baseInput.isJabodetabek
      ? preset.jabodetabekRatePerKg
      : preset.outsideJabodetabekRatePerKg;
    const result = calculateRfqPricing({
      ...baseInput,
      courierService: preset.courierService,
      ratePerKg: appliedRatePerKg,
      minWeightKg: preset.minWeightKg,
      minCharge: preset.minCharge,
      corporateDiscountPct: preset.corporateDiscountPct,
    });
    return { preset, appliedRatePerKg, result };
  });
}

export async function fetchCourierCatalogFromSupabase(): Promise<CourierPreset[]> {
  if (!isSupabaseConfigured || !supabase) {
    return COURIER_RATE_PRESETS;
  }
  try {
    const { data, error } = await supabase
      .from('courier_rates')
      .select(
        'courier_service,service_mode,jabodetabek_rate_per_kg,outside_jabodetabek_rate_per_kg,min_weight_kg,min_charge,corporate_discount_pct,volumetric_divisor,notes',
      );
    if (error || !data || data.length === 0) {
      return COURIER_RATE_PRESETS;
    }
    const dbMap = new Map<string, CourierPreset>();
    for (const row of data as Array<Record<string, unknown>>) {
      const name = String(row.courier_service ?? '').trim();
      if (!name) continue;
      dbMap.set(name, {
        courierService: name,
        serviceMode:
          row.service_mode === 'Express' ||
          row.service_mode === 'Land / Trucking' ||
          row.service_mode === 'Air & Land Cargo'
            ? row.service_mode
            : 'Land / Trucking',
        jabodetabekRatePerKg: Number(row.jabodetabek_rate_per_kg ?? 5000),
        outsideJabodetabekRatePerKg: Number(row.outside_jabodetabek_rate_per_kg ?? 10000),
        minWeightKg: Number(row.min_weight_kg ?? 1),
        minCharge:
          row.min_charge !== null && row.min_charge !== undefined
            ? Number(row.min_charge)
            : null,
        corporateDiscountPct: Number(row.corporate_discount_pct ?? 0),
        volumetricDivisor: Number(row.volumetric_divisor) === 4000 ? 4000 : 6000,
        notes: String(row.notes ?? ''),
      });
    }
    if (dbMap.size === 0) return COURIER_RATE_PRESETS;
    const merged = COURIER_RATE_PRESETS.map((preset) => dbMap.get(preset.courierService) ?? preset);
    for (const [name, row] of dbMap.entries()) {
      if (!merged.some((m) => m.courierService === name)) {
        merged.push(row);
      }
    }
    return merged;
  } catch {
    return COURIER_RATE_PRESETS;
  }
}
