import {
  AppUser,
  CustomerQuoteLine,
  DgLevel,
  FulfillmentMethod,
  MultiLocationRfqHeader,
  PricingMode,
  RFQ,
  RfqItem,
  RfqShipmentSplit,
  RfqSkuItem,
  SalesAdminWorkloadRow,
  ShippingRateLookupRow,
  SkuCatalogEntry,
} from '../types/rfq';
import {
  COURIER_RATE_PRESETS,
  getCorporateDiscountDefault,
  isJabodetabekLocation,
} from '../utils/shipmentCalculator';
import { isUserActive } from '../utils/formatters';
import { isSupabaseConfigured, supabase } from './supabase';
import { toast } from './toast';

const MULTI_LOC_STORAGE_KEY = 'bfbperjuangan_multiloc_store_v1';

interface LocalMultiLocStore {
  headers: MultiLocationRfqHeader[];
  skuItems: RfqSkuItem[];
  splits: RfqShipmentSplit[];
}

export const SAMPLE_SKU_CATALOG: SkuCatalogEntry[] = [
  {
    sku_code: 'BLS-70240-0012',
    item_name: 'ThinkPad X1 Carbon Gen 12 Business Ultrabook 14"',
    category: 'Laptops & Desktops',
    uom: 'Unit',
    default_weight_kg: 1.8,
    default_length_cm: 36,
    default_width_cm: 26,
    default_height_cm: 7,
    dg_level: 2,
  },
  {
    sku_code: 'BLS-70240-0048',
    item_name: 'HP LaserJet Pro MFP 4103fdw Monochrome Printer',
    category: 'Printers & Scanners',
    uom: 'Unit',
    default_weight_kg: 12.6,
    default_length_cm: 49,
    default_width_cm: 42,
    default_height_cm: 39,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-0105',
    item_name: 'Dell PowerEdge R250 Rack Server 1U Xeon E-2336',
    category: 'Servers & Networking',
    uom: 'Unit',
    default_weight_kg: 14.5,
    default_length_cm: 75,
    default_width_cm: 55,
    default_height_cm: 18,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-0219',
    item_name: 'APC Smart-UPS 1500VA LCD 230V (Lithium / Battery)',
    category: 'UPS & Power',
    uom: 'Unit',
    default_weight_kg: 24.0,
    default_length_cm: 52,
    default_width_cm: 34,
    default_height_cm: 32,
    dg_level: 2,
  },
  {
    sku_code: 'BLS-70240-0311',
    item_name: 'Karcher Industrial Floor Cleaner Liquid 20L Jerrycan',
    category: 'Industrial Consumables',
    uom: 'Jerrycan',
    default_weight_kg: 21.5,
    default_length_cm: 32,
    default_width_cm: 28,
    default_height_cm: 42,
    dg_level: 1,
  },
  {
    sku_code: 'BLS-70240-0440',
    item_name: '3M Peltor X4A Over-Head Industrial Ear Muffs',
    category: 'Safety & PPE',
    uom: 'Box (10 pcs)',
    default_weight_kg: 3.2,
    default_length_cm: 40,
    default_width_cm: 30,
    default_height_cm: 25,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-0518',
    item_name: 'Makita Brushless Cordless Hammer Drill Kit 18V',
    category: 'Tools & Hardware',
    uom: 'Set',
    default_weight_kg: 4.8,
    default_length_cm: 44,
    default_width_cm: 34,
    default_height_cm: 16,
    dg_level: 2,
  },
  {
    sku_code: 'BLS-70240-0624',
    item_name: 'Cisco Catalyst 9200L 24-Port PoE+ Managed Switch',
    category: 'Servers & Networking',
    uom: 'Unit',
    default_weight_kg: 5.4,
    default_length_cm: 52,
    default_width_cm: 40,
    default_height_cm: 12,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-0730',
    item_name: 'PaperOne A4 80gsm Copy Paper Carton (5 Reams)',
    category: 'Office Supplies',
    uom: 'Carton',
    default_weight_kg: 12.5,
    default_length_cm: 32,
    default_width_cm: 23,
    default_height_cm: 26,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-0891',
    item_name: 'WD-40 Specialist Industrial Degreaser Drum 5L',
    category: 'Industrial Consumables',
    uom: 'Canister',
    default_weight_kg: 5.6,
    default_length_cm: 24,
    default_width_cm: 18,
    default_height_cm: 32,
    dg_level: 1,
  },
  {
    sku_code: 'BLS-70240-0915',
    item_name: 'Samsung 55" Commercial Digital Signage Display QB55C',
    category: 'Monitors & Displays',
    uom: 'Unit',
    default_weight_kg: 18.2,
    default_length_cm: 138,
    default_width_cm: 84,
    default_height_cm: 16,
    dg_level: 0,
  },
  {
    sku_code: 'BLS-70240-1042',
    item_name: 'Fluke 87V Industrial True-RMS Multimeter',
    category: 'Measurement & Lab',
    uom: 'Unit',
    default_weight_kg: 1.4,
    default_length_cm: 28,
    default_width_cm: 18,
    default_height_cm: 10,
    dg_level: 0,
  },
];

function buildInitialMultiLocStore(seedRfqs?: RFQ[]): LocalMultiLocStore {
  const now = new Date().toISOString();
  const baseRfq1 = seedRfqs?.[0];
  const baseRfq2 = seedRfqs?.[1];

  const rfqId1 = baseRfq1?.id ?? 'rfq-ml-001';
  const rfqId2 = baseRfq2?.id ?? 'rfq-ml-002';

  const headers: MultiLocationRfqHeader[] = [
    {
      id: rfqId1,
      rfq_number: baseRfq1?.rfqNumber ?? 'RFQ-20261215-101',
      title: baseRfq1?.title ?? 'National Branch IT & UPS Refresh (4 Cities)',
      customer_name: baseRfq1?.customerName ?? 'PT Pupuk Indonesia (Persero)',
      sales_id: baseRfq1?.salesId ?? 'u-sales-1',
      sales_name: baseRfq1?.salesName ?? 'Raka Pratama',
      assigned_sales_admin_id: null,
      cost_calc_status: 'UNASSIGNED',
      assigned_at: null,
      cost_completed_at: null,
      top_days: baseRfq1?.topDays ?? 60,
      created_at: baseRfq1?.createdAt ?? now,
    },
    {
      id: rfqId2,
      rfq_number: baseRfq2?.rfqNumber ?? 'RFQ-20261215-102',
      title: baseRfq2?.title ?? 'Regional Plant Chemical & PPE Distribution',
      customer_name: baseRfq2?.customerName ?? 'PT Petrokimia Gresik',
      sales_id: baseRfq2?.salesId ?? 'u-sales-2',
      sales_name: baseRfq2?.salesName ?? 'Dina Wijaya',
      assigned_sales_admin_id: null,
      cost_calc_status: 'UNASSIGNED',
      assigned_at: null,
      cost_completed_at: null,
      top_days: baseRfq2?.topDays ?? 45,
      created_at: baseRfq2?.createdAt ?? now,
    },
  ];

  const skuItems: RfqSkuItem[] = [
    {
      id: 'sku-ml-1',
      rfq_id: rfqId1,
      sku_code: 'BLS-70240-0012',
      item_name: 'ThinkPad X1 Carbon Gen 12 Business Ultrabook 14"',
      total_qty: 28,
      actual_weight_kg: 1.8,
      length_cm: 36,
      width_cm: 26,
      height_cm: 7,
      dg_level: 2,
      unit_cogs: 21500000,
      target_margin_pct: 8,
      include_ppn: true,
      pricing_mode: 'BLENDED',
      assigned_sales_admin_id: null,
      calc_status: 'PENDING',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'sku-ml-2',
      rfq_id: rfqId1,
      sku_code: 'BLS-70240-0048',
      item_name: 'HP LaserJet Pro MFP 4103fdw Monochrome Printer',
      total_qty: 12,
      actual_weight_kg: 12.6,
      length_cm: 49,
      width_cm: 42,
      height_cm: 39,
      dg_level: 0,
      unit_cogs: 6850000,
      target_margin_pct: 10,
      include_ppn: true,
      pricing_mode: 'ITEMIZED',
      assigned_sales_admin_id: null,
      calc_status: 'PENDING',
      created_at: now,
      updated_at: now,
    },
    {
      id: 'sku-ml-3',
      rfq_id: rfqId2,
      sku_code: 'BLS-70240-0311',
      item_name: 'Karcher Industrial Floor Cleaner Liquid 20L Jerrycan',
      total_qty: 40,
      actual_weight_kg: 21.5,
      length_cm: 32,
      width_cm: 28,
      height_cm: 42,
      dg_level: 1,
      unit_cogs: 1240000,
      target_margin_pct: 8,
      include_ppn: true,
      pricing_mode: 'ITEMIZED',
      assigned_sales_admin_id: null,
      calc_status: 'PENDING',
      created_at: now,
      updated_at: now,
    },
  ];

  const splits: RfqShipmentSplit[] = [
    {
      id: 'split-ml-1',
      rfq_sku_item_id: 'sku-ml-1',
      rfq_id: rfqId1,
      destination_province: 'DKI Jakarta',
      destination_city: 'Jakarta Pusat',
      postal_code: '10110',
      delivery_address: 'Jl. Taman Anggrek Kemanggisan No. 12, Jakarta Barat',
      split_qty: 10,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: true,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-2',
      rfq_sku_item_id: 'sku-ml-1',
      rfq_id: rfqId1,
      destination_province: 'Jawa Timur',
      destination_city: 'Surabaya',
      postal_code: '60271',
      delivery_address: 'Jl. Basuki Rahmat No. 88, Surabaya',
      split_qty: 8,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: true,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-3',
      rfq_sku_item_id: 'sku-ml-1',
      rfq_id: rfqId1,
      destination_province: 'Sumatera Utara',
      destination_city: 'Medan',
      postal_code: '20111',
      delivery_address: 'Jl. Jend. Sudirman No. 45, Medan',
      split_qty: 6,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: false,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-4',
      rfq_sku_item_id: 'sku-ml-1',
      rfq_id: rfqId1,
      destination_province: 'Kalimantan Timur',
      destination_city: 'Balikpapan',
      postal_code: '76114',
      delivery_address: 'Jl. Marsma R. Iswahyudi No. 19, Balikpapan',
      split_qty: 4,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: false,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-5',
      rfq_sku_item_id: 'sku-ml-2',
      rfq_id: rfqId1,
      destination_province: 'Jawa Barat',
      destination_city: 'Bandung',
      postal_code: '40115',
      delivery_address: 'Jl. Asia Afrika No. 112, Bandung',
      split_qty: 7,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: true,
      require_physical_pod: false,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-6',
      rfq_sku_item_id: 'sku-ml-2',
      rfq_id: rfqId1,
      destination_province: 'Jawa Tengah',
      destination_city: 'Semarang',
      postal_code: '50132',
      delivery_address: 'Jl. Pemuda No. 150, Semarang',
      split_qty: 5,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: true,
      require_physical_pod: false,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-7',
      rfq_sku_item_id: 'sku-ml-3',
      rfq_id: rfqId2,
      destination_province: 'Jawa Timur',
      destination_city: 'Gresik',
      postal_code: '61119',
      delivery_address: 'Jl. Jenderal Ahmad Yani Gresik No. 1',
      split_qty: 25,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: true,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
    {
      id: 'split-ml-8',
      rfq_sku_item_id: 'sku-ml-3',
      rfq_id: rfqId2,
      destination_province: 'Sulawesi Selatan',
      destination_city: 'Makassar',
      postal_code: '90111',
      delivery_address: 'Kawasan Industri Makassar Kav. 8',
      split_qty: 15,
      fulfillment_method: 'WAREHOUSE',
      courier_service: null,
      base_rate_per_kg: 0,
      corporate_discount_pct: 0,
      use_insurance: true,
      wooden_packing: false,
      require_physical_pod: false,
      net_logistics_cost: 0,
      final_selling_price_unit: 0,
      final_selling_price_total: 0,
    },
  ];

  return { headers, skuItems, splits };
}

function loadLocalStore(seedRfqs?: RFQ[]): LocalMultiLocStore {
  try {
    const raw = localStorage.getItem(MULTI_LOC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalMultiLocStore;
      if (parsed && Array.isArray(parsed.headers) && Array.isArray(parsed.skuItems)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  const initial = buildInitialMultiLocStore(seedRfqs);
  saveLocalStore(initial);
  return initial;
}

function saveLocalStore(store: LocalMultiLocStore): void {
  try {
    localStorage.setItem(MULTI_LOC_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

function recalculateLocalTotals(store: LocalMultiLocStore): LocalMultiLocStore {
  const nextSkuItems = store.skuItems.map((sku) => {
    const total_qty = store.splits
      .filter((s) => s.rfq_sku_item_id === sku.id)
      .reduce((acc, s) => acc + Math.max(0, Number(s.split_qty || 0)), 0);
    return { ...sku, total_qty };
  });
  return { ...store, skuItems: nextSkuItems };
}

// === SKU CATALOG SEARCH (Supports 30,000-SKU Supabase table + curated fallback) ===
export async function searchSkuCatalog(query: string): Promise<SkuCatalogEntry[]> {
  const q = query.trim();
  if (isSupabaseConfigured && supabase) {
    try {
      const tableCandidates = ['sku_catalog', 'product_catalog', 'products'];
      for (const table of tableCandidates) {
        const builder = supabase
          .from(table)
          .select('sku_code,item_name,category,uom,actual_weight_kg,length_cm,width_cm,height_cm,dg_level')
          .limit(30);
        const { data, error } = q
          ? await builder.or(`sku_code.ilike.%${q}%,item_name.ilike.%${q}%`)
          : await builder;
        if (!error && data && data.length > 0) {
          return (data as Array<Record<string, unknown>>).map((row) => ({
            sku_code: String(row.sku_code ?? ''),
            item_name: String(row.item_name ?? ''),
            category: row.category ? String(row.category) : undefined,
            uom: row.uom ? String(row.uom) : 'Unit',
            default_weight_kg: Number(row.actual_weight_kg ?? 1),
            default_length_cm: Number(row.length_cm ?? 30),
            default_width_cm: Number(row.width_cm ?? 20),
            default_height_cm: Number(row.height_cm ?? 15),
            dg_level: ([0, 1, 2].includes(Number(row.dg_level))
              ? Number(row.dg_level)
              : 0) as DgLevel,
          }));
        }
      }
    } catch {
      // fallback cleanly to local sample catalog
    }
  }

  const norm = q.toLowerCase();
  if (!norm) return SAMPLE_SKU_CATALOG;
  return SAMPLE_SKU_CATALOG.filter(
    (entry) =>
      entry.sku_code.toLowerCase().includes(norm) ||
      entry.item_name.toLowerCase().includes(norm) ||
      (entry.category ?? '').toLowerCase().includes(norm),
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapDbSplitRow(sp: Record<string, unknown>): RfqShipmentSplit {
  return {
    id: String(sp.id),
    rfq_sku_item_id: String(sp.rfq_sku_item_id),
    rfq_id: String(sp.rfq_id),
    destination_province: String(sp.destination_province ?? ''),
    destination_city: String(sp.destination_city ?? ''),
    postal_code: String(sp.postal_code ?? ''),
    delivery_address: String(sp.delivery_address ?? ''),
    split_qty: Number(sp.split_qty ?? 0),
    fulfillment_method: sp.fulfillment_method === 'DROPSHIP' ? 'DROPSHIP' : 'WAREHOUSE',
    courier_service: sp.courier_service ? String(sp.courier_service) : null,
    base_rate_per_kg: Number(sp.base_rate_per_kg ?? 0),
    corporate_discount_pct: Number(sp.corporate_discount_pct ?? 0),
    use_insurance: Boolean(sp.use_insurance),
    wooden_packing: Boolean(sp.wooden_packing),
    require_physical_pod: Boolean(sp.require_physical_pod),
    net_logistics_cost: Number(sp.net_logistics_cost ?? 0),
    final_selling_price_unit: Number(sp.final_selling_price_unit ?? 0),
    final_selling_price_total: Number(sp.final_selling_price_total ?? 0),
    created_at: sp.created_at ? String(sp.created_at) : undefined,
  };
}

function makeUniqueSkuCode(
  rawSku: string | undefined,
  rfqNumber: string,
  idx: number,
  usedCodes: Set<string>,
): string {
  const base = (rawSku || `SKU-${rfqNumber}-${idx + 1}`).trim() || `SKU-${rfqNumber}-${idx + 1}`;
  let candidate = base;
  let suffix = 2;
  while (usedCodes.has(candidate.toLowerCase())) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedCodes.add(candidate.toLowerCase());
  return candidate;
}

function buildSkuAndSplitsFromRfq(rfq: RFQ): {
  header: MultiLocationRfqHeader;
  skus: RfqSkuItem[];
  splits: RfqShipmentSplit[];
} {
  const now = rfq.createdAt || new Date().toISOString();
  const isAlreadyQuotedOrClosed =
    rfq.status === 'Win' ||
    rfq.status === 'Loss' ||
    rfq.status === 'On-Going Negotiation' ||
    rfq.status === 'Quotation Ready / On-Going Negotiation';
  const resolvedCostCalcStatus =
    rfq.costCalcStatus ??
    (isAlreadyQuotedOrClosed
      ? 'COMPLETED'
      : rfq.assignedSalesAdminId
      ? 'IN_PROGRESS'
      : 'UNASSIGNED');
  const header: MultiLocationRfqHeader = {
    id: rfq.id,
    rfq_number: rfq.rfqNumber,
    title: rfq.title,
    customer_name: rfq.customerName,
    sales_id: rfq.salesId,
    sales_name: rfq.salesName,
    assigned_sales_admin_id: rfq.assignedSalesAdminId ?? null,
    cost_calc_status: resolvedCostCalcStatus,
    assigned_at: rfq.assignedAt ?? null,
    cost_completed_at: rfq.costCompletedAt ?? null,
    top_days: rfq.topDays !== null && rfq.topDays !== undefined ? Number(rfq.topDays) : 0,
    created_at: now,
  };

  const skus: RfqSkuItem[] = [];
  const splits: RfqShipmentSplit[] = [];
  const usedCodes = new Set<string>();

  for (let idx = 0; idx < rfq.items.length; idx += 1) {
    const item = rfq.items[idx];
    const skuCode = makeUniqueSkuCode(item.blibliSku, rfq.rfqNumber, idx, usedCodes);
    const skuId = `sku-${item.id}`;
    const hasExplicitSplits = Array.isArray(item.shipmentSplits) && item.shipmentSplits.length > 0;
    const itemSplits: RfqShipmentSplit[] = hasExplicitSplits
      ? item.shipmentSplits!.map((sp, sIdx) => ({
          ...sp,
          id: sp.id || `split-${item.id}-${sIdx + 1}`,
          rfq_sku_item_id: skuId,
          rfq_id: rfq.id,
          fulfillment_method:
            item.isNonPhysical || sp.fulfillment_method === 'DROPSHIP' ? 'DROPSHIP' : 'WAREHOUSE',
        }))
      : item.hasMultipleLocations
      ? []
      : [
          {
            id: `split-${item.id}-1`,
            rfq_sku_item_id: skuId,
            rfq_id: rfq.id,
            destination_province: '',
            destination_city: 'Jakarta',
            postal_code: '',
            delivery_address: rfq.customerAddress || '',
            split_qty: Math.max(1, item.quantity || 1),
            fulfillment_method: item.isNonPhysical || item.isDropship ? 'DROPSHIP' : 'WAREHOUSE',
            courier_service: null,
            base_rate_per_kg: 0,
            corporate_discount_pct: 0,
            use_insurance: false,
            wooden_packing: false,
            require_physical_pod: false,
            net_logistics_cost: 0,
            final_selling_price_unit: 0,
            final_selling_price_total: 0,
            created_at: now,
          },
        ];

    skus.push({
      id: skuId,
      rfq_id: rfq.id,
      sku_code: skuCode,
      item_name: item.title,
      total_qty: itemSplits.reduce((s, sp) => s + Math.max(1, sp.split_qty || 1), 0),
      actual_weight_kg: item.weightKg ?? 1,
      length_cm: item.lengthCm ?? 1,
      width_cm: item.widthCm ?? 1,
      height_cm: item.heightCm ?? 1,
      dg_level: item.dgLevel ?? 0,
      unit_cogs: item.cogsIdr ?? 0,
      target_margin_pct: item.requestedMarginPercent ?? item.markupPercent ?? 8,
      include_ppn: rfq.includeTaxPpn !== false,
      pricing_mode: 'ITEMIZED',
      assigned_sales_admin_id: rfq.assignedSalesAdminId ?? null,
      calc_status: resolvedCostCalcStatus === 'COMPLETED' ? 'DONE' : 'PENDING',
      created_at: now,
      updated_at: now,
    });

    for (const sp of itemSplits) {
      splits.push(sp);
    }
  }

  return { header, skus, splits };
}

// === WORKSPACE SNAPSHOT LOADERS ===
export async function fetchMultiLocationSnapshot(seedRfqs?: RFQ[]): Promise<LocalMultiLocStore> {
  const local = loadLocalStore(seedRfqs);
  if (!isSupabaseConfigured || !supabase) {
    return local;
  }

  try {
    const [rfqRes, skuRes, splitRes] = await Promise.all([
      supabase
        .from('rfqs')
        .select(
          'id,rfq_number,title,customer_name,sales_id,sales_name,assigned_sales_admin_id,cost_calc_status,assigned_at,cost_completed_at,top_days,created_at',
        )
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('rfq_sku_items')
        .select(
          'id,rfq_id,sku_code,item_name,total_qty,actual_weight_kg,length_cm,width_cm,height_cm,dg_level,unit_cogs,target_margin_pct,include_ppn,pricing_mode,assigned_sales_admin_id,calc_status,created_at,updated_at',
        )
        .order('created_at', { ascending: true }),
      supabase
        .from('rfq_shipment_splits')
        .select(
          'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
        )
        .order('created_at', { ascending: true }),
    ]);

    if (rfqRes.error || skuRes.error || splitRes.error) {
      const err = rfqRes.error ?? skuRes.error ?? splitRes.error;
      console.error('[multiLocationRfq] fetchMultiLocationSnapshot Supabase error:', err);
      if (err?.message) toast.error(`Shared-Pool sync error: ${err.message}`);
      return local;
    }

    const dbHeaders: MultiLocationRfqHeader[] = (rfqRes.data ?? []).map((r) => ({
      id: String(r.id),
      rfq_number: String(r.rfq_number ?? r.id),
      title: String(r.title ?? 'Multi-Location RFQ'),
      customer_name: String(r.customer_name ?? ''),
      sales_id: String(r.sales_id ?? ''),
      sales_name: String(r.sales_name ?? ''),
      assigned_sales_admin_id: r.assigned_sales_admin_id
        ? String(r.assigned_sales_admin_id)
        : null,
      cost_calc_status:
        r.cost_calc_status === 'IN_PROGRESS' || r.cost_calc_status === 'COMPLETED'
          ? r.cost_calc_status
          : 'UNASSIGNED',
      assigned_at: r.assigned_at ? String(r.assigned_at) : null,
      cost_completed_at: r.cost_completed_at ? String(r.cost_completed_at) : null,
      top_days: r.top_days !== null && r.top_days !== undefined ? Number(r.top_days) : 0,
      created_at: String(r.created_at ?? new Date().toISOString()),
    }));

    const dbSkus: RfqSkuItem[] = (skuRes.data ?? []).map((s) => ({
      id: String(s.id),
      rfq_id: String(s.rfq_id),
      sku_code: String(s.sku_code ?? ''),
      item_name: String(s.item_name ?? ''),
      total_qty: Number(s.total_qty ?? 0),
      actual_weight_kg: Number(s.actual_weight_kg ?? 0),
      length_cm: Number(s.length_cm ?? 0),
      width_cm: Number(s.width_cm ?? 0),
      height_cm: Number(s.height_cm ?? 0),
      dg_level: ([0, 1, 2].includes(Number(s.dg_level)) ? Number(s.dg_level) : 0) as DgLevel,
      unit_cogs: Number(s.unit_cogs ?? 0),
      target_margin_pct: Number(s.target_margin_pct ?? 8),
      include_ppn: s.include_ppn !== false,
      pricing_mode: s.pricing_mode === 'BLENDED' ? 'BLENDED' : 'ITEMIZED',
      assigned_sales_admin_id: s.assigned_sales_admin_id
        ? String(s.assigned_sales_admin_id)
        : null,
      calc_status:
        s.calc_status === 'IN_PROGRESS' || s.calc_status === 'DONE' ? s.calc_status : 'PENDING',
      created_at: s.created_at ? String(s.created_at) : undefined,
      updated_at: s.updated_at ? String(s.updated_at) : undefined,
    }));

    const dbSplits: RfqShipmentSplit[] = (
      (splitRes.data ?? []) as Array<Record<string, unknown>>
    ).map(mapDbSplitRow);

    if (dbHeaders.length === 0 && dbSkus.length === 0) {
      return local;
    }

    // Preserve any local or seed RFQ headers, SKUs, and splits not yet persisted to DB
    const mergedHeaders = [...dbHeaders];
    const dbHeaderIds = new Set(dbHeaders.map((h) => h.id));
    for (const lh of local.headers) {
      if (!dbHeaderIds.has(lh.id)) {
        mergedHeaders.push(lh);
        dbHeaderIds.add(lh.id);
      }
    }
    if (seedRfqs) {
      for (const sr of seedRfqs) {
        if (!dbHeaderIds.has(sr.id)) {
          const built = buildSkuAndSplitsFromRfq(sr);
          mergedHeaders.push(built.header);
          dbHeaderIds.add(sr.id);
        }
      }
    }

    const dbSkuRfqIds = new Set(dbSkus.map((s) => s.rfq_id));
    const dbSplitRfqIds = new Set(dbSplits.map((sp) => sp.rfq_id));
    const mergedSkus = [...dbSkus];
    const mergedSplits = [...dbSplits];

    for (const h of mergedHeaders) {
      const hasSkusInDb = dbSkuRfqIds.has(h.id);
      const hasSplitsInDb = dbSplitRfqIds.has(h.id);
      if (hasSkusInDb && hasSplitsInDb) continue;

      const localSkusForRfq = local.skuItems.filter((s) => s.rfq_id === h.id);
      const localSplitsForRfq = local.splits.filter((sp) => sp.rfq_id === h.id);
      if (!hasSkusInDb && localSkusForRfq.length > 0 && localSplitsForRfq.length > 0) {
        mergedSkus.push(...localSkusForRfq);
        mergedSplits.push(...localSplitsForRfq);
        continue;
      }
      const seedMatch = seedRfqs?.find((r) => r.id === h.id);
      if (seedMatch && seedMatch.items.length > 0) {
        const built = buildSkuAndSplitsFromRfq(seedMatch);
        if (!hasSkusInDb) {
          mergedSkus.push(...built.skus);
          mergedSplits.push(...built.splits);
        } else if (!hasSplitsInDb) {
          // DB has SKU rows without splits yet; attach seed/local splits mapped to DB SKU IDs
          const existingDbSkus = mergedSkus.filter((s) => s.rfq_id === h.id);
          for (let i = 0; i < built.skus.length; i += 1) {
            const bSku = built.skus[i];
            const dbSku =
              existingDbSkus.find(
                (s) =>
                  s.sku_code.toLowerCase() === bSku.sku_code.toLowerCase() ||
                  s.item_name.trim().toLowerCase() === bSku.item_name.trim().toLowerCase(),
              ) ?? existingDbSkus[i];
            if (!dbSku) continue;
            const bSplits = built.splits
              .filter((sp) => sp.rfq_sku_item_id === bSku.id)
              .map((sp) => ({ ...sp, rfq_sku_item_id: dbSku.id }));
            mergedSplits.push(...bSplits);
          }
        }
      }
    }

    const synced = recalculateLocalTotals({
      headers: mergedHeaders,
      skuItems: mergedSkus,
      splits: mergedSplits,
    });
    saveLocalStore(synced);
    return synced;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load Shared-Pool snapshot.';
    console.error('[multiLocationRfq] fetchMultiLocationSnapshot exception:', err);
    toast.error(msg);
    return local;
  }
}

export async function fetchAllSplitsForSku(skuItemId: string): Promise<RfqShipmentSplit[]> {
  const local = loadLocalStore().splits.filter((sp) => sp.rfq_sku_item_id === skuItemId);
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(skuItemId)) {
    return local;
  }

  try {
    const { data, error } = await supabase
      .from('rfq_shipment_splits')
      .select(
        'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
      )
      .eq('rfq_sku_item_id', skuItemId)
      .order('created_at', { ascending: true });

    if (error || !data) return local;
    return (data as Array<Record<string, unknown>>).map(mapDbSplitRow);
  } catch {
    return local;
  }
}

export async function fetchWarehouseSplitsForSku(skuItemId: string): Promise<RfqShipmentSplit[]> {
  const local = loadLocalStore().splits.filter(
    (sp) => sp.rfq_sku_item_id === skuItemId && sp.fulfillment_method === 'WAREHOUSE',
  );
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(skuItemId)) {
    return local;
  }

  try {
    const { data, error } = await supabase
      .from('rfq_shipment_splits')
      .select(
        'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
      )
      .eq('rfq_sku_item_id', skuItemId)
      .eq('fulfillment_method', 'WAREHOUSE')
      .order('created_at', { ascending: true });

    if (error || !data) return local;
    return (data as Array<Record<string, unknown>>).map(mapDbSplitRow);
  } catch {
    return local;
  }
}

export async function fetchSplitsForRfqFromDb(rfqId: string): Promise<{
  skuItems: RfqSkuItem[];
  splits: RfqShipmentSplit[];
  error?: string;
}> {
  const localStore = loadLocalStore();
  const localSkus = localStore.skuItems.filter((s) => s.rfq_id === rfqId);
  const localSplits = localStore.splits.filter((sp) => sp.rfq_id === rfqId);
  if (!isSupabaseConfigured || !supabase) {
    return { skuItems: localSkus, splits: localSplits };
  }

  try {
    const skuRes = await supabase
      .from('rfq_sku_items')
      .select(
        'id,rfq_id,sku_code,item_name,total_qty,actual_weight_kg,length_cm,width_cm,height_cm,dg_level,unit_cogs,target_margin_pct,include_ppn,pricing_mode,assigned_sales_admin_id,calc_status,created_at,updated_at',
      )
      .eq('rfq_id', rfqId)
      .order('created_at', { ascending: true });

    if (skuRes.error) {
      console.error('[multiLocationRfq] fetchSplitsForRfqFromDb rfq_sku_items error:', skuRes.error);
      toast.error(`Failed loading SKU items: ${skuRes.error.message}`);
      return { skuItems: localSkus, splits: localSplits, error: skuRes.error.message };
    }

    const dbSkus: RfqSkuItem[] = (skuRes.data ?? []).map((s) => ({
      id: String(s.id),
      rfq_id: String(s.rfq_id),
      sku_code: String(s.sku_code ?? ''),
      item_name: String(s.item_name ?? ''),
      total_qty: Number(s.total_qty ?? 0),
      actual_weight_kg: Number(s.actual_weight_kg ?? 0),
      length_cm: Number(s.length_cm ?? 0),
      width_cm: Number(s.width_cm ?? 0),
      height_cm: Number(s.height_cm ?? 0),
      dg_level: ([0, 1, 2].includes(Number(s.dg_level)) ? Number(s.dg_level) : 0) as DgLevel,
      unit_cogs: Number(s.unit_cogs ?? 0),
      target_margin_pct: Number(s.target_margin_pct ?? 8),
      include_ppn: s.include_ppn !== false,
      pricing_mode: s.pricing_mode === 'BLENDED' ? 'BLENDED' : 'ITEMIZED',
      assigned_sales_admin_id: s.assigned_sales_admin_id
        ? String(s.assigned_sales_admin_id)
        : null,
      calc_status:
        s.calc_status === 'IN_PROGRESS' || s.calc_status === 'DONE' ? s.calc_status : 'PENDING',
      created_at: s.created_at ? String(s.created_at) : undefined,
      updated_at: s.updated_at ? String(s.updated_at) : undefined,
    }));

    if (dbSkus.length === 0) {
      return { skuItems: localSkus, splits: localSplits };
    }

    // Strictly query rfq_shipment_splits by rfq_sku_item_id (always returning ALL rows)
    const skuIds = dbSkus.map((s) => s.id);
    const splitRes = await supabase
      .from('rfq_shipment_splits')
      .select(
        'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
      )
      .in('rfq_sku_item_id', skuIds)
      .order('created_at', { ascending: true });

    if (splitRes.error) {
      console.error('[multiLocationRfq] fetchSplitsForRfqFromDb rfq_shipment_splits error:', splitRes.error);
      toast.error(`Failed loading delivery splits: ${splitRes.error.message}`);
      return { skuItems: dbSkus, splits: localSplits, error: splitRes.error.message };
    }

    const dbSplits: RfqShipmentSplit[] = (
      (splitRes.data ?? []) as Array<Record<string, unknown>>
    ).map(mapDbSplitRow);

    // Keep local cache in sync with fresh DB rows for this RFQ
    const updatedStore = loadLocalStore();
    updatedStore.skuItems = [
      ...updatedStore.skuItems.filter((s) => s.rfq_id !== rfqId),
      ...dbSkus,
    ];
    updatedStore.splits = [
      ...updatedStore.splits.filter((sp) => sp.rfq_id !== rfqId),
      ...dbSplits,
    ];
    saveLocalStore(recalculateLocalTotals(updatedStore));

    return { skuItems: dbSkus, splits: dbSplits };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error fetching RFQ splits.';
    console.error('[multiLocationRfq] fetchSplitsForRfqFromDb exception:', err);
    toast.error(msg);
    return { skuItems: localSkus, splits: localSplits, error: msg };
  }
}

// === STRICT CONFIDENTIAL CUSTOMER QUOTE PROJECTION (Sales Role Only Reads Safe View/Projection) ===
export async function fetchCustomerQuoteLines(
  rfqId: string,
): Promise<CustomerQuoteLine[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('vw_rfq_customer_quote')
        .select(
          'split_id,rfq_id,rfq_sku_item_id,sku_code,item_name,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,pricing_mode,include_ppn,final_selling_price_unit,final_selling_price_total,calc_status',
        )
        .eq('rfq_id', rfqId);

      if (!error && data && data.length > 0) {
        return (data as Array<Record<string, unknown>>).map((row) => ({
          split_id: String(row.split_id ?? row.id ?? ''),
          rfq_id: String(row.rfq_id ?? rfqId),
          rfq_sku_item_id: String(row.rfq_sku_item_id ?? ''),
          sku_code: String(row.sku_code ?? ''),
          item_name: String(row.item_name ?? ''),
          destination_province: String(row.destination_province ?? ''),
          destination_city: String(row.destination_city ?? ''),
          postal_code: String(row.postal_code ?? ''),
          delivery_address: String(row.delivery_address ?? ''),
          split_qty: Number(row.split_qty ?? 0),
          fulfillment_method: row.fulfillment_method === 'DROPSHIP' ? 'DROPSHIP' : 'WAREHOUSE',
          courier_service: row.courier_service ? String(row.courier_service) : null,
          pricing_mode: row.pricing_mode === 'BLENDED' ? 'BLENDED' : 'ITEMIZED',
          include_ppn: row.include_ppn !== false,
          final_selling_price_unit: Number(row.final_selling_price_unit ?? 0),
          final_selling_price_total: Number(row.final_selling_price_total ?? 0),
          calc_status:
            row.calc_status === 'DONE' || row.calc_status === 'IN_PROGRESS'
              ? row.calc_status
              : 'PENDING',
        }));
      }
    } catch {
      // Fallback to sanitized local projection
    }
  }

  const store = loadLocalStore();
  const skuMap = new Map(store.skuItems.map((s) => [s.id, s]));
  return store.splits
    .filter((sp) => sp.rfq_id === rfqId)
    .map((sp) => {
      const parent = skuMap.get(sp.rfq_sku_item_id);
      return {
        split_id: sp.id,
        rfq_id: sp.rfq_id,
        rfq_sku_item_id: sp.rfq_sku_item_id,
        sku_code: parent?.sku_code ?? '-',
        item_name: parent?.item_name ?? '-',
        destination_province: sp.destination_province,
        destination_city: sp.destination_city,
        postal_code: sp.postal_code,
        delivery_address: sp.delivery_address,
        split_qty: sp.split_qty,
        fulfillment_method: sp.fulfillment_method ?? 'WAREHOUSE',
        courier_service: sp.courier_service,
        pricing_mode: parent?.pricing_mode ?? 'ITEMIZED',
        include_ppn: parent?.include_ppn ?? true,
        final_selling_price_unit: sp.final_selling_price_unit,
        final_selling_price_total: sp.final_selling_price_total,
        calc_status: parent?.calc_status ?? 'PENDING',
      };
    });
}

// === SALES: CREATE MULTI-LOCATION RFQ & UPSERT SKU SPLITS ===
export async function createMultiLocationRfqHeader(params: {
  rfqNumber: string;
  title: string;
  customerName: string;
  salesUser: AppUser;
  topDays: number;
}): Promise<MultiLocationRfqHeader> {
  const now = new Date().toISOString();
  const header: MultiLocationRfqHeader = {
    id: `rfq-ml-${Date.now()}`,
    rfq_number: params.rfqNumber,
    title: params.title.trim(),
    customer_name: params.customerName.trim(),
    sales_id: params.salesUser.id,
    sales_name: params.salesUser.name,
    assigned_sales_admin_id: null,
    cost_calc_status: 'UNASSIGNED',
    assigned_at: null,
    cost_completed_at: null,
    top_days: params.topDays,
    created_at: now,
  };

  const store = loadLocalStore();
  const next = { ...store, headers: [header, ...store.headers] };
  saveLocalStore(next);

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('rfqs').upsert(
        {
          id: header.id,
          rfq_number: header.rfq_number,
          title: header.title,
          customer_name: header.customer_name,
          sales_id: header.sales_id,
          sales_email: params.salesUser.email,
          sales_name: header.sales_name,
          sales_sector: params.salesUser.sector ?? 'B2B',
          status: 'Submitted',
          top_days: header.top_days,
          assigned_sales_admin_id: null,
          cost_calc_status: 'UNASSIGNED',
          created_date: now.slice(0, 10),
          created_at: now,
          updated_at: now,
        },
        { onConflict: 'id' },
      );
    } catch {
      // keep local store operational
    }
  }

  return header;
}

export async function addShipmentSplitWithSkuUpsert(params: {
  rfqId: string;
  skuCode: string;
  itemName: string;
  defaultWeightKg?: number;
  defaultLengthCm?: number;
  defaultWidthCm?: number;
  defaultHeightCm?: number;
  defaultDgLevel?: DgLevel;
  destinationProvince: string;
  destinationCity: string;
  postalCode: string;
  deliveryAddress: string;
  splitQty: number;
}): Promise<{ skuItem: RfqSkuItem; split: RfqShipmentSplit }> {
  const now = new Date().toISOString();
  const store = loadLocalStore();
  const cleanSkuCode = params.skuCode.trim().toUpperCase();
  const cleanItemName = params.itemName.trim();

  let skuItem = store.skuItems.find(
    (s) => s.rfq_id === params.rfqId && s.sku_code.toUpperCase() === cleanSkuCode,
  );

  if (!skuItem) {
    skuItem = {
      id: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      rfq_id: params.rfqId,
      sku_code: cleanSkuCode,
      item_name: cleanItemName,
      total_qty: params.splitQty,
      actual_weight_kg: params.defaultWeightKg ?? 1,
      length_cm: params.defaultLengthCm ?? 30,
      width_cm: params.defaultWidthCm ?? 20,
      height_cm: params.defaultHeightCm ?? 15,
      dg_level: params.defaultDgLevel ?? 0,
      unit_cogs: 0,
      target_margin_pct: 8,
      include_ppn: true,
      pricing_mode: 'ITEMIZED',
      assigned_sales_admin_id:
        store.headers.find((h) => h.id === params.rfqId)?.assigned_sales_admin_id ?? null,
      calc_status: 'PENDING',
      created_at: now,
      updated_at: now,
    };
    store.skuItems = [...store.skuItems, skuItem];
  }

  const split: RfqShipmentSplit = {
    id: `split-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    rfq_sku_item_id: skuItem.id,
    rfq_id: params.rfqId,
    destination_province: params.destinationProvince.trim(),
    destination_city: params.destinationCity.trim(),
    postal_code: params.postalCode.trim(),
    delivery_address: params.deliveryAddress.trim(),
    split_qty: Math.max(1, Math.round(params.splitQty)),
    fulfillment_method: 'WAREHOUSE',
    courier_service: null,
    base_rate_per_kg: 0,
    corporate_discount_pct: 0,
    use_insurance: false,
    wooden_packing: false,
    require_physical_pod: false,
    net_logistics_cost: 0,
    final_selling_price_unit: 0,
    final_selling_price_total: 0,
    created_at: now,
  };

  store.splits = [...store.splits, split];
  const updated = recalculateLocalTotals(store);
  saveLocalStore(updated);

  if (isSupabaseConfigured && supabase) {
    try {
      const { data: upsertedSku, error: skuErr } = await supabase
        .from('rfq_sku_items')
        .upsert(
          {
            rfq_id: params.rfqId,
            sku_code: skuItem.sku_code,
            item_name: skuItem.item_name,
            actual_weight_kg: skuItem.actual_weight_kg,
            length_cm: skuItem.length_cm,
            width_cm: skuItem.width_cm,
            height_cm: skuItem.height_cm,
            dg_level: skuItem.dg_level,
            unit_cogs: skuItem.unit_cogs,
            target_margin_pct: skuItem.target_margin_pct,
            include_ppn: skuItem.include_ppn,
            pricing_mode: skuItem.pricing_mode,
            assigned_sales_admin_id: skuItem.assigned_sales_admin_id,
            calc_status: skuItem.calc_status,
          },
          { onConflict: 'rfq_id,sku_code' },
        )
        .select('id')
        .single();

      const resolvedSkuId = !skuErr && upsertedSku?.id ? String(upsertedSku.id) : skuItem.id;
      await supabase.from('rfq_shipment_splits').insert({
        rfq_sku_item_id: resolvedSkuId,
        rfq_id: params.rfqId,
        destination_province: split.destination_province,
        destination_city: split.destination_city,
        postal_code: split.postal_code,
        delivery_address: split.delivery_address,
        split_qty: split.split_qty,
      });
    } catch {
      // local state already updated
    }
  }

  return {
    skuItem: updated.skuItems.find((s) => s.id === skuItem!.id) ?? skuItem,
    split,
  };
}

export async function deleteShipmentSplit(splitId: string): Promise<void> {
  const store = loadLocalStore();
  const target = store.splits.find((s) => s.id === splitId);
  if (!target) return;
  store.splits = store.splits.filter((s) => s.id !== splitId);
  const remainingForSku = store.splits.some((s) => s.rfq_sku_item_id === target.rfq_sku_item_id);
  if (!remainingForSku) {
    store.skuItems = store.skuItems.filter((s) => s.id !== target.rfq_sku_item_id);
  }
  saveLocalStore(recalculateLocalTotals(store));

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('rfq_shipment_splits').delete().eq('id', splitId);
      if (!remainingForSku) {
        await supabase.from('rfq_sku_items').delete().eq('id', target.rfq_sku_item_id);
      }
    } catch {
      // ignore offline
    }
  }
}

// === UNIFIED CREATE RFQ & PRODUCT PRICING SYNC HELPERS ===
export function getLocalSplitsForRfq(rfqId: string): RfqShipmentSplit[] {
  const store = loadLocalStore();
  return store.splits.filter((sp) => sp.rfq_id === rfqId);
}

export function getLocalSkuItemsForRfq(rfqId: string): RfqSkuItem[] {
  const store = loadLocalStore();
  return store.skuItems.filter((s) => s.rfq_id === rfqId);
}

async function ensureDbSkuRow(sku: RfqSkuItem, now: string): Promise<string | null> {
  if (!supabase) return null;

  const basePayload = {
    rfq_id: sku.rfq_id,
    sku_code: sku.sku_code,
    item_name: sku.item_name,
    actual_weight_kg: sku.actual_weight_kg,
    length_cm: sku.length_cm,
    width_cm: sku.width_cm,
    height_cm: sku.height_cm,
    dg_level: sku.dg_level,
    unit_cogs: sku.unit_cogs,
    target_margin_pct: sku.target_margin_pct,
    include_ppn: sku.include_ppn,
    pricing_mode: sku.pricing_mode,
    calc_status: sku.calc_status,
    updated_at: now,
  };

  // 1. Check if already in DB by rfq_id + sku_code
  const { data: existing, error: existingErr } = await supabase
    .from('rfq_sku_items')
    .select('id')
    .eq('rfq_id', sku.rfq_id)
    .eq('sku_code', sku.sku_code)
    .limit(1);

  if (existingErr) {
    console.error('[multiLocationRfq] ensureDbSkuRow lookup error:', existingErr);
  }

  if (existing && existing.length > 0 && existing[0]?.id) {
    const existingId = String(existing[0].id);
    const { error: updErr } = await supabase
      .from('rfq_sku_items')
      .update(basePayload)
      .eq('id', existingId);
    if (updErr) {
      console.error('[multiLocationRfq] ensureDbSkuRow update error:', updErr);
      toast.error(`Failed updating SKU ${sku.sku_code}: ${updErr.message}`);
    }
    return existingId;
  }

  // 2. Try upsert with total_qty (avoid .single() so empty/multi never throws)
  const { data: upSkus, error: upErr } = await supabase
    .from('rfq_sku_items')
    .upsert({ ...basePayload, total_qty: sku.total_qty }, { onConflict: 'rfq_id,sku_code' })
    .select('id');
  if (!upErr && Array.isArray(upSkus) && upSkus[0]?.id) {
    return String(upSkus[0].id);
  }
  if (upErr) {
    console.error('[multiLocationRfq] ensureDbSkuRow upsert error:', upErr);
  }

  // 3. Fallback plain insert with total_qty, then without total_qty
  const { data: ins1, error: ins1Err } = await supabase
    .from('rfq_sku_items')
    .insert({ ...basePayload, total_qty: sku.total_qty })
    .select('id');
  if (!ins1Err && Array.isArray(ins1) && ins1[0]?.id) {
    return String(ins1[0].id);
  }
  if (ins1Err) {
    console.error('[multiLocationRfq] ensureDbSkuRow insert1 error:', ins1Err);
  }

  const { data: ins2, error: ins2Err } = await supabase
    .from('rfq_sku_items')
    .insert(basePayload)
    .select('id');
  if (!ins2Err && Array.isArray(ins2) && ins2[0]?.id) {
    return String(ins2[0].id);
  }
  if (ins2Err) {
    console.error('[multiLocationRfq] ensureDbSkuRow insert2 error:', ins2Err);
  }

  // 4. Final select check in case concurrent insert succeeded
  const { data: retryExisting, error: retryErr } = await supabase
    .from('rfq_sku_items')
    .select('id')
    .eq('rfq_id', sku.rfq_id)
    .eq('sku_code', sku.sku_code)
    .limit(1);
  if (retryExisting && retryExisting.length > 0 && retryExisting[0]?.id) {
    return String(retryExisting[0].id);
  }

  const finalErrMsg =
    ins2Err?.message || ins1Err?.message || upErr?.message || retryErr?.message || `Failed to save SKU ${sku.sku_code}`;
  console.error('[multiLocationRfq] ensureDbSkuRow failed completely:', finalErrMsg);
  toast.error(finalErrMsg);
  return null;
}

export async function syncCreatedRfqToMultiLoc(
  rfq: RFQ,
): Promise<{ ok: boolean; skus: RfqSkuItem[]; splits: RfqShipmentSplit[]; error?: string }> {
  const now = new Date().toISOString();
  const { header, skus: newSkus, splits: newSplits } = buildSkuAndSplitsFromRfq(rfq);
  const store = loadLocalStore();

  store.headers = [header, ...store.headers.filter((h) => h.id !== rfq.id)];
  store.skuItems = [...store.skuItems.filter((s) => s.rfq_id !== rfq.id), ...newSkus];
  store.splits = [...store.splits.filter((sp) => sp.rfq_id !== rfq.id), ...newSplits];
  saveLocalStore(recalculateLocalTotals(store));

  if (isSupabaseConfigured && supabase) {
    try {
      const persistedSkus: RfqSkuItem[] = [];
      const persistedSplits: RfqShipmentSplit[] = [];
      let lastError: string | undefined;

      for (const sku of newSkus) {
        const relatedSplits = newSplits.filter((sp) => sp.rfq_sku_item_id === sku.id);
        const resolvedSkuId = await ensureDbSkuRow(sku, now);

        if (!resolvedSkuId) {
          lastError = `Failed creating rfq_sku_items row for ${sku.item_name}`;
          persistedSkus.push(sku);
          persistedSplits.push(...relatedSplits);
          continue;
        }

        persistedSkus.push({ ...sku, id: resolvedSkuId });

        // Replace existing splits for this SKU sequentially so retries never duplicate or drop splits
        const { error: delErr } = await supabase
          .from('rfq_shipment_splits')
          .delete()
          .eq('rfq_sku_item_id', resolvedSkuId);
        if (delErr) {
          console.error('[multiLocationRfq] syncCreatedRfqToMultiLoc delete splits error:', delErr);
          toast.error(`Failed clearing stale splits: ${delErr.message}`);
          lastError = delErr.message;
        }

        if (relatedSplits.length > 0) {
          const splitPayloads = relatedSplits.map((sp) => ({
            rfq_sku_item_id: resolvedSkuId,
            rfq_id: rfq.id,
            destination_province: sp.destination_province,
            destination_city: sp.destination_city,
            postal_code: sp.postal_code,
            delivery_address: sp.delivery_address,
            split_qty: sp.split_qty,
            fulfillment_method: sp.fulfillment_method,
          }));

          const { data: insertedRows, error: insertErr } = await supabase
            .from('rfq_shipment_splits')
            .insert(splitPayloads)
            .select(
              'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
            );

          if (!insertErr && insertedRows && insertedRows.length > 0) {
            persistedSplits.push(
              ...(insertedRows as Array<Record<string, unknown>>).map(mapDbSplitRow),
            );
          } else {
            if (insertErr) {
              console.error('[multiLocationRfq] syncCreatedRfqToMultiLoc batch split insert error:', insertErr);
              toast.error(`Failed saving delivery splits: ${insertErr.message}`);
              lastError = insertErr.message;
            }
            // Sequential fallback per split row (never .single())
            for (const payload of splitPayloads) {
              const { data: insertedSingleList, error: rowErr } = await supabase
                .from('rfq_shipment_splits')
                .insert(payload)
                .select(
                  'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
                );
              if (rowErr) {
                console.error('[multiLocationRfq] syncCreatedRfqToMultiLoc row split insert error:', rowErr);
                toast.error(`Failed saving location ${payload.destination_city}: ${rowErr.message}`);
                lastError = rowErr.message;
              } else if (Array.isArray(insertedSingleList) && insertedSingleList[0]) {
                persistedSplits.push(mapDbSplitRow(insertedSingleList[0] as Record<string, unknown>));
              }
            }
          }
        }
      }

      const refreshed = loadLocalStore();
      refreshed.skuItems = [
        ...refreshed.skuItems.filter((s) => s.rfq_id !== rfq.id),
        ...persistedSkus,
      ];
      refreshed.splits = [
        ...refreshed.splits.filter((sp) => sp.rfq_id !== rfq.id),
        ...persistedSplits,
      ];
      const finalStore = recalculateLocalTotals(refreshed);
      saveLocalStore(finalStore);
      return { ok: !lastError, skus: persistedSkus, splits: persistedSplits, error: lastError };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error saving multi-location splits.';
      console.error('[multiLocationRfq] syncCreatedRfqToMultiLoc exception:', err);
      toast.error(msg);
      return { ok: false, skus: newSkus, splits: newSplits, error: msg };
    }
  }

  return { ok: true, skus: newSkus, splits: newSplits };
}

export async function syncProductPricingToMultiLoc(
  rfq: RFQ,
  updatedItems: RfqItem[],
): Promise<void> {
  const now = new Date().toISOString();

  // Always hydrate DB SKU & split UUIDs first when Supabase is configured so updates target real rows
  let dbSkusForRfq: RfqSkuItem[] = [];
  let dbSplitsForRfq: RfqShipmentSplit[] = [];
  if (isSupabaseConfigured && supabase) {
    const dbData = await fetchSplitsForRfqFromDb(rfq.id);
    dbSkusForRfq = dbData.skuItems;
    dbSplitsForRfq = dbData.splits;
  }

  const nextStore = loadLocalStore();
  if (dbSkusForRfq.length > 0) {
    nextStore.skuItems = [
      ...nextStore.skuItems.filter((s) => s.rfq_id !== rfq.id),
      ...dbSkusForRfq,
    ];
  }
  if (dbSplitsForRfq.length > 0) {
    nextStore.splits = [
      ...nextStore.splits.filter((sp) => sp.rfq_id !== rfq.id),
      ...dbSplitsForRfq,
    ];
  }
  if (!nextStore.headers.some((h) => h.id === rfq.id)) {
    const { header } = buildSkuAndSplitsFromRfq({ ...rfq, items: updatedItems });
    nextStore.headers = [header, ...nextStore.headers];
  }

  let hasAnyWarehouseSplit = false;
  const dbSkuUpdates: Array<{
    sku: RfqSkuItem;
    splits: RfqShipmentSplit[];
  }> = [];
  const usedCodes = new Set<string>();
  const matchedSkuIds = new Set<string>();
  const rfqSkusPool = nextStore.skuItems.filter((s) => s.rfq_id === rfq.id);

  for (let idx = 0; idx < updatedItems.length; idx += 1) {
    const item = updatedItems[idx];
    const skuCode = makeUniqueSkuCode(item.blibliSku, rfq.rfqNumber, idx, usedCodes);
    const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
    const expectedCode = `sku-${rfq.rfqNumber}-${idx + 1}`.toLowerCase();
    const titleNorm = item.title.trim().toLowerCase();
    const origNorm = (item.originalItemName || '').trim().toLowerCase();

    const matchedSku =
      rfqSkusPool.find((s) => !matchedSkuIds.has(s.id) && s.id === `sku-${item.id}`) ??
      rfqSkusPool.find(
        (s) => !matchedSkuIds.has(s.id) && itemSkuCode && s.sku_code.toLowerCase() === itemSkuCode,
      ) ??
      rfqSkusPool.find(
        (s) =>
          !matchedSkuIds.has(s.id) &&
          (s.item_name.trim().toLowerCase() === titleNorm ||
            (origNorm && s.item_name.trim().toLowerCase() === origNorm)),
      ) ??
      rfqSkusPool.find((s) => !matchedSkuIds.has(s.id) && s.sku_code.toLowerCase() === expectedCode) ??
      rfqSkusPool.find((s) => !matchedSkuIds.has(s.id) && s.sku_code.toLowerCase() === skuCode.toLowerCase()) ??
      (rfqSkusPool[idx] && !matchedSkuIds.has(rfqSkusPool[idx].id) ? rfqSkusPool[idx] : undefined);

    if (matchedSku) matchedSkuIds.add(matchedSku.id);
    const skuId = matchedSku?.id ?? `sku-${item.id}`;
    const updatedSkuObj: RfqSkuItem = {
      id: skuId,
      rfq_id: rfq.id,
      sku_code: matchedSku?.sku_code ?? skuCode,
      item_name: item.title,
      total_qty: matchedSku?.total_qty ?? item.quantity,
      unit_cogs: item.cogsIdr || 0,
      actual_weight_kg: item.isNonPhysical ? 0 : item.weightKg || 0,
      length_cm: item.isNonPhysical ? 0 : item.lengthCm || 0,
      width_cm: item.isNonPhysical ? 0 : item.widthCm || 0,
      height_cm: item.isNonPhysical ? 0 : item.heightCm || 0,
      dg_level: item.dgLevel ?? matchedSku?.dg_level ?? 0,
      target_margin_pct:
        item.markupPercent ?? item.requestedMarginPercent ?? matchedSku?.target_margin_pct ?? 8,
      include_ppn: rfq.includeTaxPpn !== false,
      pricing_mode: matchedSku?.pricing_mode ?? 'ITEMIZED',
      assigned_sales_admin_id: matchedSku?.assigned_sales_admin_id ?? null,
      calc_status: matchedSku?.calc_status ?? 'PENDING',
      created_at: matchedSku?.created_at ?? now,
      updated_at: now,
    };

    if (matchedSku) {
      nextStore.skuItems = nextStore.skuItems.map((s) =>
        s.id === skuId ? updatedSkuObj : s,
      );
    } else {
      nextStore.skuItems = [...nextStore.skuItems, updatedSkuObj];
    }

    let skuSplitsResult: RfqShipmentSplit[] = [];
    if (item.shipmentSplits && item.shipmentSplits.length > 0) {
      const splitUpdatesMap = new Map(item.shipmentSplits.map((sp) => [sp.id, sp]));
      const existingForSku = nextStore.splits.filter((sp) => sp.rfq_sku_item_id === skuId);
      if (existingForSku.length > 0) {
        nextStore.splits = nextStore.splits.map((sp) => {
          if (sp.rfq_sku_item_id !== skuId) return sp;
          const upd =
            splitUpdatesMap.get(sp.id) ??
            item.shipmentSplits!.find(
              (cand) =>
                cand.destination_city.trim().toLowerCase() ===
                  sp.destination_city.trim().toLowerCase() &&
                cand.postal_code.trim() === sp.postal_code.trim() &&
                cand.split_qty === sp.split_qty,
            ) ??
            item.shipmentSplits!.find(
              (cand) =>
                cand.destination_city.trim().toLowerCase() ===
                  sp.destination_city.trim().toLowerCase() &&
                cand.split_qty === sp.split_qty,
            );
          if (!upd) {
            if (sp.fulfillment_method !== 'DROPSHIP' && !item.isNonPhysical) {
              hasAnyWarehouseSplit = true;
            }
            skuSplitsResult.push(sp);
            return sp;
          }
          const isDropship = item.isNonPhysical || upd.fulfillment_method === 'DROPSHIP';
          if (!isDropship) hasAnyWarehouseSplit = true;
          const mergedSp: RfqShipmentSplit = {
            ...sp,
            fulfillment_method: isDropship ? 'DROPSHIP' : 'WAREHOUSE',
            courier_service: isDropship ? null : sp.courier_service,
            net_logistics_cost: isDropship ? 0 : sp.net_logistics_cost,
          };
          skuSplitsResult.push(mergedSp);
          return mergedSp;
        });
      } else {
        for (const sp of item.shipmentSplits) {
          const isDropship = item.isNonPhysical || sp.fulfillment_method === 'DROPSHIP';
          if (!isDropship) hasAnyWarehouseSplit = true;
          const newSp: RfqShipmentSplit = {
            ...sp,
            rfq_sku_item_id: skuId,
            rfq_id: rfq.id,
            fulfillment_method: isDropship ? 'DROPSHIP' : 'WAREHOUSE',
            courier_service: isDropship ? null : sp.courier_service,
            net_logistics_cost: isDropship ? 0 : sp.net_logistics_cost,
          };
          nextStore.splits.push(newSp);
          skuSplitsResult.push(newSp);
        }
      }
    } else {
      const isDropship = item.shippingType === 'DIRECT_DROPSHIP' || item.isNonPhysical;
      if (!isDropship) hasAnyWarehouseSplit = true;
      nextStore.splits = nextStore.splits.map((sp) => {
        if (sp.rfq_sku_item_id !== skuId) return sp;
        const nextSp: RfqShipmentSplit = {
          ...sp,
          fulfillment_method: isDropship ? 'DROPSHIP' : 'WAREHOUSE',
          courier_service: isDropship ? null : sp.courier_service,
          net_logistics_cost: isDropship ? 0 : sp.net_logistics_cost,
        };
        skuSplitsResult.push(nextSp);
        return nextSp;
      });
    }

    const skuAllDropship =
      skuSplitsResult.length > 0 &&
      skuSplitsResult.every((sp) => sp.fulfillment_method === 'DROPSHIP');
    updatedSkuObj.calc_status = skuAllDropship
      ? 'DONE'
      : updatedSkuObj.calc_status === 'DONE'
      ? 'PENDING'
      : updatedSkuObj.calc_status;
    nextStore.skuItems = nextStore.skuItems.map((s) =>
      s.id === skuId ? { ...s, calc_status: updatedSkuObj.calc_status } : s,
    );

    dbSkuUpdates.push({ sku: updatedSkuObj, splits: skuSplitsResult });
  }

  // If all splits are DROPSHIP, mark RFQ as COMPLETED so it's excluded from Sales Admin queue;
  // otherwise keep UNASSIGNED / IN_PROGRESS so it enters Shared-Pool cleanly.
  if (!hasAnyWarehouseSplit) {
    nextStore.headers = nextStore.headers.map((h) =>
      h.id === rfq.id
        ? { ...h, cost_calc_status: 'COMPLETED', cost_completed_at: now }
        : h,
    );
    nextStore.skuItems = nextStore.skuItems.map((s) =>
      s.rfq_id === rfq.id ? { ...s, calc_status: 'DONE', updated_at: now } : s,
    );
  } else {
    nextStore.headers = nextStore.headers.map((h) =>
      h.id === rfq.id && (!h.cost_calc_status || h.cost_calc_status === 'COMPLETED')
        ? {
            ...h,
            cost_calc_status: h.assigned_sales_admin_id ? 'IN_PROGRESS' : 'UNASSIGNED',
            cost_completed_at: null,
          }
        : h,
    );
  }

  saveLocalStore(recalculateLocalTotals(nextStore));

  if (isSupabaseConfigured && supabase) {
    try {
      for (const entry of dbSkuUpdates) {
        const { sku, splits: skuSplits } = entry;
        let resolvedSkuId: string | null = UUID_RE.test(sku.id) ? sku.id : null;

        if (resolvedSkuId) {
          const { error: skuUpdErr } = await supabase
            .from('rfq_sku_items')
            .update({
              item_name: sku.item_name,
              unit_cogs: sku.unit_cogs,
              actual_weight_kg: sku.actual_weight_kg,
              length_cm: sku.length_cm,
              width_cm: sku.width_cm,
              height_cm: sku.height_cm,
              dg_level: sku.dg_level,
              calc_status: sku.calc_status,
              updated_at: now,
            })
            .eq('id', resolvedSkuId);
          if (skuUpdErr) {
            console.error('[multiLocationRfq] syncProductPricingToMultiLoc update rfq_sku_items error:', skuUpdErr);
            toast.error(`Failed saving SKU dimensions/COGS: ${skuUpdErr.message}`);
          }
        } else {
          resolvedSkuId = await ensureDbSkuRow(sku, now);
        }

        if (resolvedSkuId && UUID_RE.test(resolvedSkuId)) {
          const existingDbSplitsForSku = dbSplitsForRfq.filter(
            (sp) => sp.rfq_sku_item_id === resolvedSkuId,
          );
          if (existingDbSplitsForSku.length === 0 && skuSplits.length > 0) {
            const payloads = skuSplits.map((sp) => ({
              rfq_sku_item_id: resolvedSkuId!,
              rfq_id: rfq.id,
              destination_province: sp.destination_province,
              destination_city: sp.destination_city,
              postal_code: sp.postal_code,
              delivery_address: sp.delivery_address,
              split_qty: sp.split_qty,
              fulfillment_method: sp.fulfillment_method,
            }));
            const { data: insSplits, error: insSplitErr } = await supabase
              .from('rfq_shipment_splits')
              .insert(payloads)
              .select(
                'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
              );
            if (insSplitErr) {
              console.error('[multiLocationRfq] syncProductPricingToMultiLoc insert splits error:', insSplitErr);
              toast.error(`Failed saving delivery locations: ${insSplitErr.message}`);
            } else if (Array.isArray(insSplits) && insSplits.length > 0) {
              const mappedInserted = (insSplits as Array<Record<string, unknown>>).map(mapDbSplitRow);
              const refreshStore = loadLocalStore();
              refreshStore.splits = [
                ...refreshStore.splits.filter((sp) => sp.rfq_sku_item_id !== resolvedSkuId),
                ...mappedInserted,
              ];
              saveLocalStore(recalculateLocalTotals(refreshStore));
            }
          } else {
            for (const sp of skuSplits) {
              const isDs = sp.fulfillment_method === 'DROPSHIP';
              const targetSplitId = UUID_RE.test(sp.id)
                ? sp.id
                : existingDbSplitsForSku.find(
                    (cand) =>
                      cand.destination_city.trim().toLowerCase() ===
                        sp.destination_city.trim().toLowerCase() &&
                      cand.postal_code.trim() === sp.postal_code.trim() &&
                      cand.split_qty === sp.split_qty,
                  )?.id ??
                  existingDbSplitsForSku.find(
                    (cand) =>
                      cand.destination_city.trim().toLowerCase() ===
                        sp.destination_city.trim().toLowerCase() &&
                      cand.split_qty === sp.split_qty,
                  )?.id;

              if (targetSplitId && UUID_RE.test(targetSplitId)) {
                const { error: spUpdErr } = await supabase
                  .from('rfq_shipment_splits')
                  .update({
                    fulfillment_method: sp.fulfillment_method,
                    ...(isDs ? { courier_service: null, net_logistics_cost: 0 } : {}),
                  })
                  .eq('id', targetSplitId);
                if (spUpdErr) {
                  console.error('[multiLocationRfq] syncProductPricingToMultiLoc split update error:', spUpdErr);
                  toast.error(`Failed updating fulfillment method: ${spUpdErr.message}`);
                }
              }
            }
          }
        }
      }

      if (!hasAnyWarehouseSplit) {
        const { error: rfqCompErr } = await supabase
          .from('rfqs')
          .update({
            cost_calc_status: 'COMPLETED',
            cost_completed_at: now,
            updated_at: now,
          })
          .eq('id', rfq.id);
        if (rfqCompErr) {
          console.error('[multiLocationRfq] syncProductPricingToMultiLoc mark COMPLETED error:', rfqCompErr);
          toast.error(`Failed updating RFQ pool status: ${rfqCompErr.message}`);
        }
      } else {
        const { data: hdrRows, error: hdrFetchErr } = await supabase
          .from('rfqs')
          .select('assigned_sales_admin_id,cost_calc_status')
          .eq('id', rfq.id)
          .limit(1);
        if (hdrFetchErr) {
          console.error('[multiLocationRfq] syncProductPricingToMultiLoc fetch rfqs header error:', hdrFetchErr);
        }
        const existingAdminId = hdrRows?.[0]?.assigned_sales_admin_id ?? null;
        const nextCostStatus = existingAdminId ? 'IN_PROGRESS' : 'UNASSIGNED';
        const { error: rfqPoolErr } = await supabase
          .from('rfqs')
          .update({
            cost_calc_status: nextCostStatus,
            assigned_sales_admin_id: existingAdminId,
            cost_completed_at: null,
            updated_at: now,
          })
          .eq('id', rfq.id);
        if (rfqPoolErr) {
          console.error('[multiLocationRfq] syncProductPricingToMultiLoc set UNASSIGNED error:', rfqPoolErr);
          toast.error(`Failed routing RFQ to Shared-Pool: ${rfqPoolErr.message}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed syncing Product pricing to Shared-Pool.';
      console.error('[multiLocationRfq] syncProductPricingToMultiLoc exception:', err);
      toast.error(msg);
    }
  }
}

export async function updateSplitFulfillmentMethods(params: {
  rfqId: string;
  skuItemId: string;
  splitMethods: Record<string, FulfillmentMethod>;
}): Promise<void> {
  const now = new Date().toISOString();
  const store = loadLocalStore();

  store.splits = store.splits.map((sp) => {
    const nextMethod = params.splitMethods[sp.id];
    if (!nextMethod) return sp;
    const isDropship = nextMethod === 'DROPSHIP';
    return {
      ...sp,
      fulfillment_method: nextMethod,
      courier_service: isDropship ? null : sp.courier_service,
      net_logistics_cost: isDropship ? 0 : sp.net_logistics_cost,
    };
  });

  const rfqSplits = store.splits.filter((sp) => sp.rfq_id === params.rfqId);
  const skuSplits = rfqSplits.filter((sp) => sp.rfq_sku_item_id === params.skuItemId);
  const skuAllDropship =
    skuSplits.length > 0 && skuSplits.every((sp) => sp.fulfillment_method === 'DROPSHIP');
  const existingSku = store.skuItems.find((s) => s.id === params.skuItemId);
  const nextSkuCalcStatus = skuAllDropship
    ? 'DONE'
    : existingSku?.calc_status === 'DONE'
    ? 'PENDING'
    : existingSku?.calc_status ?? 'PENDING';

  store.skuItems = store.skuItems.map((s) =>
    s.id === params.skuItemId
      ? {
          ...s,
          calc_status: nextSkuCalcStatus,
          updated_at: now,
        }
      : s,
  );

  const rfqHasWarehouse = rfqSplits.some((sp) => sp.fulfillment_method === 'WAREHOUSE');
  if (!rfqHasWarehouse && rfqSplits.length > 0) {
    store.headers = store.headers.map((h) =>
      h.id === params.rfqId
        ? { ...h, cost_calc_status: 'COMPLETED', cost_completed_at: now }
        : h,
    );
  } else if (rfqHasWarehouse) {
    store.headers = store.headers.map((h) =>
      h.id === params.rfqId && h.cost_calc_status === 'COMPLETED'
        ? {
            ...h,
            cost_calc_status: h.assigned_sales_admin_id ? 'IN_PROGRESS' : 'UNASSIGNED',
            cost_completed_at: null,
          }
        : h,
    );
  }
  saveLocalStore(store);

  if (isSupabaseConfigured && supabase) {
    try {
      for (const [splitId, method] of Object.entries(params.splitMethods)) {
        if (!UUID_RE.test(splitId)) continue;
        const { error: spErr } = await supabase
          .from('rfq_shipment_splits')
          .update({
            fulfillment_method: method,
            ...(method === 'DROPSHIP' ? { net_logistics_cost: 0, courier_service: null } : {}),
          })
          .eq('id', splitId);
        if (spErr) {
          console.error('[multiLocationRfq] updateSplitFulfillmentMethods split error:', spErr);
          toast.error(`Failed saving split fulfillment: ${spErr.message}`);
        }
      }

      if (UUID_RE.test(params.skuItemId)) {
        const { error: skuErr } = await supabase
          .from('rfq_sku_items')
          .update({
            calc_status: nextSkuCalcStatus,
            updated_at: now,
          })
          .eq('id', params.skuItemId);
        if (skuErr) {
          console.error('[multiLocationRfq] updateSplitFulfillmentMethods sku error:', skuErr);
        }
      }

      if (!rfqHasWarehouse && rfqSplits.length > 0) {
        const { error: rfqErr } = await supabase
          .from('rfqs')
          .update({
            cost_calc_status: 'COMPLETED',
            cost_completed_at: now,
            updated_at: now,
          })
          .eq('id', params.rfqId);
        if (rfqErr) {
          console.error('[multiLocationRfq] updateSplitFulfillmentMethods rfq COMPLETED error:', rfqErr);
          toast.error(`Failed updating RFQ status: ${rfqErr.message}`);
        }
      } else if (rfqHasWarehouse) {
        const { data: hdrRows } = await supabase
          .from('rfqs')
          .select('assigned_sales_admin_id')
          .eq('id', params.rfqId)
          .limit(1);
        const existingAdminId = hdrRows?.[0]?.assigned_sales_admin_id ?? null;
        const { error: rfqErr } = await supabase
          .from('rfqs')
          .update({
            cost_calc_status: existingAdminId ? 'IN_PROGRESS' : 'UNASSIGNED',
            assigned_sales_admin_id: existingAdminId,
            cost_completed_at: null,
            updated_at: now,
          })
          .eq('id', params.rfqId);
        if (rfqErr) {
          console.error('[multiLocationRfq] updateSplitFulfillmentMethods rfq UNASSIGNED error:', rfqErr);
          toast.error(`Failed routing RFQ to Shared-Pool: ${rfqErr.message}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed updating fulfillment method.';
      console.error('[multiLocationRfq] updateSplitFulfillmentMethods exception:', err);
      toast.error(msg);
    }
  }
}

// === PRODUCT PIC: CONSOLIDATED SKU HPP & DIMENSION UPDATE (ONCE PER SKU) ===
export async function updateProductSkuCostAndDimensions(params: {
  skuItemId: string;
  unit_cogs: number;
  actual_weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  dg_level: DgLevel;
}): Promise<void> {
  const now = new Date().toISOString();
  const store = loadLocalStore();
  store.skuItems = store.skuItems.map((s) =>
    s.id === params.skuItemId
      ? {
          ...s,
          unit_cogs: Math.max(0, Number(params.unit_cogs) || 0),
          actual_weight_kg: Math.max(0, Number(params.actual_weight_kg) || 0),
          length_cm: Math.max(0, Number(params.length_cm) || 0),
          width_cm: Math.max(0, Number(params.width_cm) || 0),
          height_cm: Math.max(0, Number(params.height_cm) || 0),
          dg_level: params.dg_level,
          updated_at: now,
        }
      : s,
  );
  saveLocalStore(store);

  if (isSupabaseConfigured && supabase && UUID_RE.test(params.skuItemId)) {
    try {
      await supabase
        .from('rfq_sku_items')
        .update({
          unit_cogs: Math.max(0, Number(params.unit_cogs) || 0),
          actual_weight_kg: Math.max(0, Number(params.actual_weight_kg) || 0),
          length_cm: Math.max(0, Number(params.length_cm) || 0),
          width_cm: Math.max(0, Number(params.width_cm) || 0),
          height_cm: Math.max(0, Number(params.height_cm) || 0),
          dg_level: params.dg_level,
          updated_at: now,
        })
        .eq('id', params.skuItemId);
    } catch {
      // keep local store synced
    }
  }
}

// === SALES ADMIN: WORKLOAD MONITOR (Counts ONLY WAREHOUSE splits — excludes DROPSHIP) ===
export async function fetchSalesAdminWorkloads(
  users: AppUser[],
): Promise<SalesAdminWorkloadRow[]> {
  const salesAdmins = users.filter((u) => u.role === 'SALES_ADMIN' && isUserActive(u));

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('vw_sales_admin_workload')
        .select(
          'sales_admin_id,sales_admin_email,active_rfq_count,active_sku_load,active_shipment_points,active_warehouse_qty,completed_sku_count',
        );
      if (!error && data && data.length > 0) {
        const rows = (data as Array<Record<string, unknown>>)
          .map((row) => {
            const id = String(row.sales_admin_id ?? '');
            const rowEmail = String(row.sales_admin_email ?? '').toLowerCase();
            const matchedUser = salesAdmins.find(
              (u) => u.id === id || u.email.toLowerCase() === rowEmail,
            );
            if (!matchedUser) return null;
            return {
              sales_admin_id: id,
              sales_admin_name: matchedUser.name,
              sales_admin_email: String(row.sales_admin_email ?? matchedUser.email ?? ''),
              active_rfq_count: Number(row.active_rfq_count ?? 0),
              active_sku_load: Number(row.active_sku_load ?? 0),
              active_shipment_points: Number(row.active_shipment_points ?? 0),
              active_warehouse_qty: Number(row.active_warehouse_qty ?? 0),
              completed_sku_count: Number(row.completed_sku_count ?? 0),
            };
          })
          .filter((r): r is SalesAdminWorkloadRow => r !== null);
        if (rows.length > 0 || salesAdmins.length === 0) {
          return rows;
        }
      }
    } catch {
      // fall through to local computation
    }
  }

  const store = loadLocalStore();
  return salesAdmins.map((admin) => {
    const assignedRfqs = store.headers.filter(
      (h) => h.assigned_sales_admin_id === admin.id && h.cost_calc_status !== 'COMPLETED',
    );
    const assignedRfqIds = new Set(assignedRfqs.map((h) => h.id));
    const warehouseSplits = store.splits.filter(
      (sp) => sp.fulfillment_method === 'WAREHOUSE',
    );
    const skuIdsWithWarehouse = new Set(warehouseSplits.map((sp) => sp.rfq_sku_item_id));

    const activeSkus = store.skuItems.filter(
      (sku) =>
        (sku.assigned_sales_admin_id === admin.id || assignedRfqIds.has(sku.rfq_id)) &&
        sku.calc_status !== 'DONE' &&
        skuIdsWithWarehouse.has(sku.id),
    );
    const activeSkuIds = new Set(activeSkus.map((s) => s.id));
    const activeWarehouseSplits = warehouseSplits.filter((sp) =>
      activeSkuIds.has(sp.rfq_sku_item_id),
    );
    const activeRfqIdsWithWarehouse = new Set(activeSkus.map((s) => s.rfq_id));
    const completedSkuCount = store.skuItems.filter(
      (sku) =>
        sku.assigned_sales_admin_id === admin.id &&
        sku.calc_status === 'DONE' &&
        skuIdsWithWarehouse.has(sku.id),
    ).length;

    return {
      sales_admin_id: admin.id,
      sales_admin_name: admin.name,
      sales_admin_email: admin.email,
      active_rfq_count: activeRfqIdsWithWarehouse.size,
      active_sku_load: activeSkus.length,
      active_shipment_points: activeWarehouseSplits.length,
      active_warehouse_qty: activeWarehouseSplits.reduce(
        (sum, sp) => sum + (sp.split_qty || 0),
        0,
      ),
      completed_sku_count: completedSkuCount,
    };
  });
}

// === SALES ADMIN: CLAIM RFQ OR SMART AUTO-ASSIGN ===
export async function assignRfqToSalesAdmin(params: {
  rfqId: string;
  salesAdminId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const now = new Date().toISOString();
  const store = loadLocalStore();
  store.headers = store.headers.map((h) =>
    h.id === params.rfqId
      ? {
          ...h,
          assigned_sales_admin_id: params.salesAdminId,
          cost_calc_status: 'IN_PROGRESS',
          assigned_at: h.assigned_at ?? now,
        }
      : h,
  );
  store.skuItems = store.skuItems.map((s) =>
    s.rfq_id === params.rfqId
      ? {
          ...s,
          assigned_sales_admin_id: params.salesAdminId,
          calc_status: s.calc_status === 'DONE' ? 'DONE' : 'IN_PROGRESS',
          updated_at: now,
        }
      : s,
  );
  saveLocalStore(store);

  if (isSupabaseConfigured && supabase) {
    try {
      const { error: rfqErr } = await supabase
        .from('rfqs')
        .update({
          assigned_sales_admin_id: params.salesAdminId,
          cost_calc_status: 'IN_PROGRESS',
          assigned_at: now,
          updated_at: now,
        })
        .eq('id', params.rfqId);

      if (rfqErr) {
        console.error('[multiLocationRfq] assignRfqToSalesAdmin rfqs update error:', rfqErr);
        toast.error(`Failed claiming RFQ: ${rfqErr.message}`);
        return { ok: false, error: rfqErr.message };
      }

      const { error: skuErr } = await supabase
        .from('rfq_sku_items')
        .update({
          assigned_sales_admin_id: params.salesAdminId,
          calc_status: 'IN_PROGRESS',
          updated_at: now,
        })
        .eq('rfq_id', params.rfqId)
        .neq('calc_status', 'DONE');

      if (skuErr) {
        console.error('[multiLocationRfq] assignRfqToSalesAdmin rfq_sku_items update error:', skuErr);
        toast.error(`Failed assigning SKUs: ${skuErr.message}`);
        return { ok: false, error: skuErr.message };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error assigning RFQ.';
      console.error('[multiLocationRfq] assignRfqToSalesAdmin exception:', err);
      toast.error(msg);
      return { ok: false, error: msg };
    }
  }
  return { ok: true };
}

// === DIRECT SUPABASE LOADER FOR ACTIVE QUOTATION BUILDER ===
export interface ActiveBuilderDbData {
  ok: boolean;
  header?: MultiLocationRfqHeader;
  skuItems: RfqSkuItem[];
  warehouseSplits: RfqShipmentSplit[];
  allSplits: RfqShipmentSplit[];
  error?: string;
}

export async function fetchActiveBuilderDataFromDb(rfqId: string): Promise<ActiveBuilderDbData> {
  const store = loadLocalStore();
  const localHeader = store.headers.find((h) => h.id === rfqId);
  const localSkus = store.skuItems.filter((s) => s.rfq_id === rfqId);
  const localAllSplits = store.splits.filter((sp) => sp.rfq_id === rfqId);
  const localWarehouseSplits = localAllSplits.filter((sp) => sp.fulfillment_method === 'WAREHOUSE');

  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: true,
      header: localHeader,
      skuItems: localSkus,
      warehouseSplits: localWarehouseSplits,
      allSplits: localAllSplits,
    };
  }

  try {
    let hdrRes = await supabase
      .from('rfqs')
      .select(
        'id,rfq_number,title,customer_name,sales_id,sales_name,assigned_sales_admin_id,cost_calc_status,assigned_at,cost_completed_at,top_days,created_at',
      )
      .eq('id', rfqId)
      .limit(1);

    if (!hdrRes.error && (!hdrRes.data || hdrRes.data.length === 0)) {
      hdrRes = await supabase
        .from('rfqs')
        .select(
          'id,rfq_number,title,customer_name,sales_id,sales_name,assigned_sales_admin_id,cost_calc_status,assigned_at,cost_completed_at,top_days,created_at',
        )
        .eq('rfq_number', rfqId)
        .limit(1);
    }

    if (hdrRes.error) {
      console.error('[multiLocationRfq] fetchActiveBuilderDataFromDb rfqs error:', hdrRes.error);
      toast.error(`Failed loading RFQ header: ${hdrRes.error.message}`);
      return {
        ok: false,
        header: localHeader,
        skuItems: localSkus,
        warehouseSplits: localWarehouseSplits,
        allSplits: localAllSplits,
        error: hdrRes.error.message,
      };
    }

    const r = hdrRes.data?.[0];
    const resolvedRfqId = r?.id ? String(r.id) : rfqId;

    const skuRes = await supabase
      .from('rfq_sku_items')
      .select(
        'id,rfq_id,sku_code,item_name,total_qty,actual_weight_kg,length_cm,width_cm,height_cm,dg_level,unit_cogs,target_margin_pct,include_ppn,pricing_mode,assigned_sales_admin_id,calc_status,created_at,updated_at',
      )
      .eq('rfq_id', resolvedRfqId)
      .order('created_at', { ascending: true });

    if (skuRes.error) {
      console.error('[multiLocationRfq] fetchActiveBuilderDataFromDb rfq_sku_items error:', skuRes.error);
      toast.error(`Failed loading SKU costs & dimensions: ${skuRes.error.message}`);
      return {
        ok: false,
        header: localHeader,
        skuItems: localSkus,
        warehouseSplits: localWarehouseSplits,
        allSplits: localAllSplits,
        error: skuRes.error.message,
      };
    }

    const header: MultiLocationRfqHeader | undefined = r
      ? {
          id: String(r.id),
          rfq_number: String(r.rfq_number ?? r.id),
          title: String(r.title ?? 'RFQ'),
          customer_name: String(r.customer_name ?? ''),
          sales_id: String(r.sales_id ?? ''),
          sales_name: String(r.sales_name ?? ''),
          assigned_sales_admin_id: r.assigned_sales_admin_id
            ? String(r.assigned_sales_admin_id)
            : null,
          cost_calc_status:
            r.cost_calc_status === 'IN_PROGRESS' || r.cost_calc_status === 'COMPLETED'
              ? r.cost_calc_status
              : 'UNASSIGNED',
          assigned_at: r.assigned_at ? String(r.assigned_at) : null,
          cost_completed_at: r.cost_completed_at ? String(r.cost_completed_at) : null,
          top_days: r.top_days !== null && r.top_days !== undefined ? Number(r.top_days) : 0,
          created_at: String(r.created_at ?? new Date().toISOString()),
        }
      : localHeader;

    const skuItems: RfqSkuItem[] = (skuRes.data ?? []).map((s) => ({
      id: String(s.id),
      rfq_id: String(s.rfq_id),
      sku_code: String(s.sku_code ?? ''),
      item_name: String(s.item_name ?? ''),
      total_qty: Number(s.total_qty ?? 0),
      actual_weight_kg: Number(s.actual_weight_kg ?? 0),
      length_cm: Number(s.length_cm ?? 0),
      width_cm: Number(s.width_cm ?? 0),
      height_cm: Number(s.height_cm ?? 0),
      dg_level: ([0, 1, 2].includes(Number(s.dg_level)) ? Number(s.dg_level) : 0) as DgLevel,
      unit_cogs: Number(s.unit_cogs ?? 0),
      target_margin_pct: Number(s.target_margin_pct ?? 8),
      include_ppn: s.include_ppn !== false,
      pricing_mode: s.pricing_mode === 'BLENDED' ? 'BLENDED' : 'ITEMIZED',
      assigned_sales_admin_id: s.assigned_sales_admin_id
        ? String(s.assigned_sales_admin_id)
        : null,
      calc_status:
        s.calc_status === 'IN_PROGRESS' || s.calc_status === 'DONE' ? s.calc_status : 'PENDING',
      created_at: s.created_at ? String(s.created_at) : undefined,
      updated_at: s.updated_at ? String(s.updated_at) : undefined,
    }));

    const skuIds = skuItems.map((s) => s.id);
    let allSplits: RfqShipmentSplit[] = [];

    if (skuIds.length > 0) {
      const splitRes = await supabase
        .from('rfq_shipment_splits')
        .select(
          'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
        )
        .in('rfq_sku_item_id', skuIds)
        .order('created_at', { ascending: true });

      if (splitRes.error) {
        console.error('[multiLocationRfq] fetchActiveBuilderDataFromDb splits error:', splitRes.error);
        toast.error(`Failed loading warehouse splits: ${splitRes.error.message}`);
        return {
          ok: false,
          header,
          skuItems,
          warehouseSplits: localWarehouseSplits,
          allSplits: localAllSplits,
          error: splitRes.error.message,
        };
      }

      allSplits = ((splitRes.data ?? []) as Array<Record<string, unknown>>).map(mapDbSplitRow);
    }

    const warehouseSplits = allSplits.filter((sp) => sp.fulfillment_method === 'WAREHOUSE');

    // Sync local store cache
    const nextStore = loadLocalStore();
    if (header) {
      nextStore.headers = [header, ...nextStore.headers.filter((h) => h.id !== resolvedRfqId)];
    }
    if (skuItems.length > 0) {
      nextStore.skuItems = [
        ...nextStore.skuItems.filter((s) => s.rfq_id !== resolvedRfqId),
        ...skuItems,
      ];
      nextStore.splits = [
        ...nextStore.splits.filter((sp) => sp.rfq_id !== resolvedRfqId),
        ...allSplits,
      ];
    }
    saveLocalStore(recalculateLocalTotals(nextStore));

    return {
      ok: true,
      header,
      skuItems: skuItems.length > 0 ? skuItems : localSkus,
      warehouseSplits: allSplits.length > 0 ? warehouseSplits : localWarehouseSplits,
      allSplits: allSplits.length > 0 ? allSplits : localAllSplits,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed loading Active Quotation Builder data.';
    console.error('[multiLocationRfq] fetchActiveBuilderDataFromDb exception:', err);
    toast.error(msg);
    return {
      ok: false,
      header: localHeader,
      skuItems: localSkus,
      warehouseSplits: localWarehouseSplits,
      allSplits: localAllSplits,
      error: msg,
    };
  }
}

export function pickLeastLoadedSalesAdmin(
  workloads: SalesAdminWorkloadRow[],
): SalesAdminWorkloadRow | null {
  if (workloads.length === 0) return null;
  const sorted = [...workloads].sort((a, b) => {
    if (a.active_sku_load !== b.active_sku_load) {
      return a.active_sku_load - b.active_sku_load;
    }
    if (a.active_shipment_points !== b.active_shipment_points) {
      return a.active_shipment_points - b.active_shipment_points;
    }
    if (a.active_warehouse_qty !== b.active_warehouse_qty) {
      return a.active_warehouse_qty - b.active_warehouse_qty;
    }
    return a.active_rfq_count - b.active_rfq_count;
  });
  return sorted[0];
}

// === LIVE 15-COURIER RATE LOOKUP (shipping_rates_postalcode -> shipping_rates_city -> preset fallback) ===
export async function lookupShippingRatesFromJakarta(params: {
  destinationProvince: string;
  destinationCity: string;
  postalCode?: string;
}): Promise<ShippingRateLookupRow[]> {
  const isJabo = isJabodetabekLocation(params.destinationProvince, params.destinationCity);
  const cityClean = params.destinationCity.trim();
  const postalClean = (params.postalCode ?? '').trim();

  const rateMap = new Map<string, ShippingRateLookupRow>();

  // Seed with all 15 baseline presets so every courier is always represented
  for (const preset of COURIER_RATE_PRESETS) {
    const cityNorm = cityClean.toLowerCase();
    // Apply slight realistic regional tier factor when outside Jabodetabek in offline mode
    const remoteFactor = isJabo
      ? 1
      : cityNorm.includes('makassar') ||
        cityNorm.includes('balikpapan') ||
        cityNorm.includes('papua') ||
        cityNorm.includes('jayapura')
      ? 1.35
      : cityNorm.includes('medan') || cityNorm.includes('palembang') || cityNorm.includes('batam')
      ? 1.15
      : 1;

    const baseRate = isJabo ? preset.jabodetabekRatePerKg : preset.outsideJabodetabekRatePerKg;
    rateMap.set(preset.courierService.toLowerCase(), {
      courier_service: preset.courierService,
      origin_city: 'JAKARTA',
      destination_city: cityClean || 'JAKARTA',
      postal_code: postalClean || null,
      rate_per_kg: Math.round((baseRate * remoteFactor) / 100) * 100,
      min_weight_kg: preset.minWeightKg,
      min_charge: preset.minCharge,
      corporate_discount_pct: getCorporateDiscountDefault(preset.courierService),
      source_table: 'preset_fallback',
    });
  }

  if (isSupabaseConfigured && supabase) {
    try {
      // 1. Try shipping_rates_city first across all 15 couriers from JAKARTA
      if (cityClean) {
        const { data: cityData } = await supabase
          .from('shipping_rates_city')
          .select('courier_service,origin_city,destination_city,rate_per_kg,min_weight_kg,min_charge')
          .ilike('origin_city', '%JAKARTA%')
          .ilike('destination_city', `%${cityClean}%`);

        if (cityData && cityData.length > 0) {
          for (const row of cityData as Array<Record<string, unknown>>) {
            const name = String(row.courier_service ?? '').trim();
            if (!name) continue;
            const existing = rateMap.get(name.toLowerCase());
            const dbRate = Number(row.rate_per_kg ?? 0);
            rateMap.set(name.toLowerCase(), {
              courier_service: name,
              origin_city: String(row.origin_city ?? 'JAKARTA'),
              destination_city: String(row.destination_city ?? cityClean),
              postal_code: null,
              rate_per_kg: dbRate > 0 ? dbRate : existing?.rate_per_kg ?? 0,
              min_weight_kg: Number(row.min_weight_kg ?? existing?.min_weight_kg ?? 1),
              min_charge:
                row.min_charge !== null && row.min_charge !== undefined
                  ? Number(row.min_charge)
                  : existing?.min_charge ?? null,
              corporate_discount_pct: getCorporateDiscountDefault(name),
              source_table: 'shipping_rates_city',
            });
          }
        }
      }

      // 2. If postal code is provided, prioritize shipping_rates_postalcode exact matches
      if (postalClean) {
        const { data: postalData } = await supabase
          .from('shipping_rates_postalcode')
          .select(
            'courier_service,origin_city,destination_city,postal_code,rate_per_kg,min_weight_kg,min_charge',
          )
          .ilike('origin_city', '%JAKARTA%')
          .eq('postal_code', postalClean);

        if (postalData && postalData.length > 0) {
          for (const row of postalData as Array<Record<string, unknown>>) {
            const name = String(row.courier_service ?? '').trim();
            if (!name) continue;
            const existing = rateMap.get(name.toLowerCase());
            const dbRate = Number(row.rate_per_kg ?? 0);
            rateMap.set(name.toLowerCase(), {
              courier_service: name,
              origin_city: String(row.origin_city ?? 'JAKARTA'),
              destination_city: String(row.destination_city ?? cityClean),
              postal_code: String(row.postal_code ?? postalClean),
              rate_per_kg: dbRate > 0 ? dbRate : existing?.rate_per_kg ?? 0,
              min_weight_kg: Number(row.min_weight_kg ?? existing?.min_weight_kg ?? 1),
              min_charge:
                row.min_charge !== null && row.min_charge !== undefined
                  ? Number(row.min_charge)
                  : existing?.min_charge ?? null,
              corporate_discount_pct: getCorporateDiscountDefault(name),
              source_table: 'shipping_rates_postalcode',
            });
          }
        }
      }
    } catch {
      // Fallback preset rates already populated
    }
  }

  return Array.from(rateMap.values());
}

// === SALES ADMIN: SAVE SPLIT LOGISTICS, MARGIN & MARK SKU DONE ===
export async function saveSplitLogisticsAndMarkSkuDone(params: {
  rfqId: string;
  skuItemId: string;
  targetMarginPct: number;
  includePpn: boolean;
  pricingMode: PricingMode;
  splits: RfqShipmentSplit[];
  markDone?: boolean;
}): Promise<{ allSkusCompleted: boolean }> {
  const now = new Date().toISOString();
  const nextStatus = params.markDone === false ? 'IN_PROGRESS' : 'DONE';

  const store = loadLocalStore();
  store.skuItems = store.skuItems.map((s) =>
    s.id === params.skuItemId
      ? {
          ...s,
          target_margin_pct: params.targetMarginPct,
          include_ppn: params.includePpn,
          pricing_mode: params.pricingMode,
          calc_status: nextStatus,
          updated_at: now,
        }
      : s,
  );

  const updatedSplitMap = new Map(params.splits.map((sp) => [sp.id, sp]));
  store.splits = store.splits.map((sp) => updatedSplitMap.get(sp.id) ?? sp);

  const rfqSkus = store.skuItems.filter((s) => s.rfq_id === params.rfqId);
  const allSkusCompleted =
    rfqSkus.length > 0 && rfqSkus.every((s) => s.calc_status === 'DONE');

  store.headers = store.headers.map((h) =>
    h.id === params.rfqId
      ? {
          ...h,
          cost_calc_status: allSkusCompleted ? 'COMPLETED' : 'IN_PROGRESS',
          cost_completed_at: allSkusCompleted ? now : null,
        }
      : h,
  );
  saveLocalStore(store);

  if (isSupabaseConfigured && supabase) {
    try {
      for (const sp of params.splits) {
        if (!UUID_RE.test(sp.id)) continue;
        const { error: spErr } = await supabase
          .from('rfq_shipment_splits')
          .update({
            courier_service: sp.courier_service,
            base_rate_per_kg: sp.base_rate_per_kg,
            corporate_discount_pct: sp.corporate_discount_pct,
            use_insurance: sp.use_insurance,
            wooden_packing: sp.wooden_packing,
            require_physical_pod: sp.require_physical_pod,
            net_logistics_cost: sp.net_logistics_cost,
            final_selling_price_unit: sp.final_selling_price_unit,
            final_selling_price_total: sp.final_selling_price_total,
          })
          .eq('id', sp.id);
        if (spErr) {
          console.error('[multiLocationRfq] saveSplitLogisticsAndMarkSkuDone split error:', spErr);
          toast.error(`Failed saving split courier rate: ${spErr.message}`);
        }
      }

      if (UUID_RE.test(params.skuItemId)) {
        const { error: skuErr } = await supabase
          .from('rfq_sku_items')
          .update({
            target_margin_pct: params.targetMarginPct,
            include_ppn: params.includePpn,
            pricing_mode: params.pricingMode,
            calc_status: nextStatus,
            updated_at: now,
          })
          .eq('id', params.skuItemId);
        if (skuErr) {
          console.error('[multiLocationRfq] saveSplitLogisticsAndMarkSkuDone sku error:', skuErr);
          toast.error(`Failed updating SKU status: ${skuErr.message}`);
        }
      }

      if (allSkusCompleted) {
        const { error: rfqErr } = await supabase
          .from('rfqs')
          .update({
            cost_calc_status: 'COMPLETED',
            cost_completed_at: now,
            updated_at: now,
          })
          .eq('id', params.rfqId);
        if (rfqErr) {
          console.error('[multiLocationRfq] saveSplitLogisticsAndMarkSkuDone rfq error:', rfqErr);
          toast.error(`Failed completing RFQ logistics status: ${rfqErr.message}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed saving split logistics calculation.';
      console.error('[multiLocationRfq] saveSplitLogisticsAndMarkSkuDone exception:', err);
      toast.error(msg);
    }
  }

  return { allSkusCompleted };
}
