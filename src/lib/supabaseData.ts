import { DEFAULT_USER_PASSWORD, INITIAL_CUSTOMERS } from '../data/seedData';
import {
  AppUser,
  BrandingSettingKey,
  BrandingSettings,
  CostCalcStatus,
  Customer,
  DgLevel,
  ItemPricingStatus,
  ProductCategoryConfig,
  ProductGroup,
  QuotationBatch,
  QuotationRequest,
  RFQ,
  RfqAttachment,
  RfqItem,
  RfqRevisionHistoryEntry,
  RfqShipmentSplit,
  RfqStatus,
  ShippingType,
  TeamsWebhookKey,
  TeamsWebhookSettings,
  UserRole,
  UserStatus,
} from '../types/rfq';
import { calculateCofPercent, isUserActive, UnifiedStatusFilter } from '../utils/formatters';
import { isSupabaseConfigured, supabase } from './supabase';
import { toast } from './toast';

// Selective column lists to minimize Supabase free-tier egress (avoid select('*') on list views)
export const LEGACY_RFQ_SUMMARY_COLUMNS = [
  'id',
  'rfq_number',
  'title',
  'customer_id',
  'customer_name',
  'customer_address',
  'customer_pic_email',
  'sales_id',
  'sales_email',
  'sales_name',
  'sales_sector',
  'status',
  'include_tax_ppn',
  'win_loss_reason',
  'has_revision_request',
  'accepted_at',
  'accepted_by',
  'accepted_by_pic_ids',
  'quotation_requests',
  'quotations',
  'created_date',
  'created_at',
  'updated_at',
].join(',');

export const RFQ_SUMMARY_COLUMNS = [
  LEGACY_RFQ_SUMMARY_COLUMNS,
  'top_days',
  'parent_rfq_id',
  'negotiation_round',
  'revision_number',
  'revision_history',
  'other_cost_idr',
  'other_cost_description',
  'needs_shipping_calc',
  'assigned_sales_admin_id',
  'cost_calc_status',
  'assigned_at',
  'cost_completed_at',
].join(',');

export const LEGACY_RFQ_ITEM_SUMMARY_COLUMNS = [
  'id',
  'rfq_id',
  'category',
  'item_title',
  'quantity',
  'est_quotation_date',
  'cogs',
  'selling_price',
  'final_line_total_idr',
  'shipping_cost',
  'is_software',
  'is_dropship',
  'shipping_type',
  'item_status',
  'accepted_at',
  'accepted_by',
  'qty_modified_reverify',
  'needs_revision',
  'quotation_batch',
  'assigned_pic_id',
  'assigned_pic_name',
  'assigned_pic_ids',
  'assigned_pic_names',
  'priced_by_pic_name',
  'requested_margin',
  'final_margin',
  'target_margin_amount_idr',
  'shipping_rate_per_kg_idr',
  'chargeable_weight_kg',
].join(',');

export const RFQ_ITEM_SUMMARY_COLUMNS = [
  LEGACY_RFQ_ITEM_SUMMARY_COLUMNS,
  'original_item_name',
  'blibli_sku',
  'sales_notes',
  'previous_quantity',
  'previous_cogs_idr',
  'length_cm',
  'width_cm',
  'height_cm',
  'weight_kg',
  'supplier_cbd',
  'margin_below_minimum',
  'margin_amount_idr',
  'cof_percent',
  'cof_amount_idr',
].join(',');

export const LEGACY_RFQ_DETAIL_COLUMNS = [
  LEGACY_RFQ_SUMMARY_COLUMNS,
  'assigned_sales_admin',
  'ppn_rate',
  'ppn_amount',
  'grand_total_incl_ppn',
  'revision_summary',
  'reference_image_name',
  'reference_image_url',
  'quotation_generated_at',
].join(',');

export const RFQ_DETAIL_COLUMNS = [
  RFQ_SUMMARY_COLUMNS,
  'assigned_sales_admin',
  'ppn_rate',
  'ppn_amount',
  'grand_total_incl_ppn',
  'revision_summary',
  'reference_image_name',
  'reference_image_url',
  'quotation_generated_at',
].join(',');

export const LEGACY_RFQ_ITEM_DETAIL_COLUMNS = [
  LEGACY_RFQ_ITEM_SUMMARY_COLUMNS,
  'reference_image_name',
  'reference_image_url',
  'length_cm',
  'width_cm',
  'height_cm',
  'weight_kg',
  'valid_until',
  'product_notes',
  'attachment_name',
  'sales_admin_request_note',
  'shipping_manual_override',
  'delayed_reason',
  'revision_note',
].join(',');

export const RFQ_ITEM_DETAIL_COLUMNS = [
  RFQ_ITEM_SUMMARY_COLUMNS,
  'reference_image_name',
  'reference_image_url',
  'length_cm',
  'width_cm',
  'height_cm',
  'weight_kg',
  'valid_until',
  'product_notes',
  'attachment_name',
  'sales_admin_request_note',
  'shipping_manual_override',
  'delayed_reason',
  'revision_note',
].join(',');

export const EMPTY_WEBHOOK_SETTINGS: TeamsWebhookSettings = {
  webhook_hice: '',
  webhook_genind: '',
  webhook_sales_admin: '',
  webhook_sales: '',
  webhook_global: '',
};

const WEBHOOK_KEYS: TeamsWebhookKey[] = [
  'webhook_hice',
  'webhook_genind',
  'webhook_sales_admin',
  'webhook_sales',
  'webhook_global',
];

export const EMPTY_BRANDING_SETTINGS: BrandingSettings = {
  branding_logo_left: '',
  branding_logo_right: '',
  branding_footer_banner: '',
};

export const BRANDING_KEYS: BrandingSettingKey[] = [
  'branding_logo_left',
  'branding_logo_right',
  'branding_footer_banner',
];

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// === ROLE MAPPERS (UI UserRole <-> DB app_users.role) ===
export function mapUserRoleToDbRole(role: UserRole): string {
  switch (role) {
    case 'SALES':
      return 'Sales';
    case 'PRODUCT_PIC':
      return 'Product PIC';
    case 'SALES_ADMIN':
      return 'Sales Admin';
    case 'SALES_MANAGER':
    case 'PRODUCT_MANAGER':
      return 'Manager';
    case 'VP_SALES':
    case 'VP_PRODUCT':
      return 'VP';
    case 'B2B_HEAD':
      return 'B2B Head';
    case 'SUPER_ADMIN':
      return 'Super Admin';
  }
}

export function mapDbRoleToUserRole(
  dbRole: string,
  managedSectors?: string[] | null,
  managedGroups?: string[] | null,
  productGroup?: string | null,
): UserRole {
  const norm = dbRole.trim();
  if (
    norm === 'SALES' ||
    norm === 'PRODUCT_PIC' ||
    norm === 'SALES_ADMIN' ||
    norm === 'SALES_MANAGER' ||
    norm === 'PRODUCT_MANAGER' ||
    norm === 'VP_SALES' ||
    norm === 'VP_PRODUCT' ||
    norm === 'B2B_HEAD' ||
    norm === 'SUPER_ADMIN'
  ) {
    return norm;
  }

  switch (norm.toLowerCase()) {
    case 'sales':
      return 'SALES';
    case 'product':
    case 'product pic':
      return 'PRODUCT_PIC';
    case 'sales_admin':
    case 'sales admin':
      return 'SALES_ADMIN';
    case 'manager':
      return (managedGroups && managedGroups.length > 0) || productGroup
        ? 'PRODUCT_MANAGER'
        : 'SALES_MANAGER';
    case 'vp':
      return (managedGroups && managedGroups.length > 0) || productGroup
        ? 'VP_PRODUCT'
        : 'VP_SALES';
    case 'b2b head':
      return 'B2B_HEAD';
    case 'super admin':
      return 'SUPER_ADMIN';
    default:
      return managedSectors && managedSectors.length > 0 ? 'SALES_MANAGER' : 'SALES';
  }
}

// === ROW MAPPERS ===
interface DbAppUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  password?: string | null;
  role: string;
  title?: string | null;
  sector?: string | null;
  product_group?: string | null;
  department?: string | null;
  manager_id?: string | null;
  assigned_categories?: string[] | null;
  managed_sectors?: string[] | null;
  managed_groups?: string[] | null;
  status?: string | null;
}

export interface DbProfile {
  id: string;
  email: string;
  is_active?: boolean | null;
  deactivated_at?: string | null;
}

export function mapDbUserToAppUser(row: DbAppUser): AppUser {
  const role = mapDbRoleToUserRole(
    row.role,
    row.managed_sectors,
    row.managed_groups,
    row.product_group,
  );
  const status: UserStatus =
    row.status === 'Deactivated'
      ? 'Deactivated'
      : row.status === 'Pending Activation'
        ? 'Pending Activation'
        : 'Active';

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? undefined,
    password: row.password || DEFAULT_USER_PASSWORD,
    role,
    title: row.title || row.role,
    status,
    isActive: status !== 'Deactivated',
    deactivatedAt: null,
    department: row.department ?? (row.product_group || row.sector || undefined),
    managerId: row.manager_id ?? undefined,
    sector: row.sector ?? undefined,
    sectors: row.managed_sectors && row.managed_sectors.length > 0 ? row.managed_sectors : undefined,
    productGroup: (row.product_group as ProductGroup) ?? undefined,
    productGroups:
      row.managed_groups && row.managed_groups.length > 0
        ? (row.managed_groups as ProductGroup[])
        : undefined,
    assignedCategories:
      row.assigned_categories && row.assigned_categories.length > 0
        ? row.assigned_categories
        : undefined,
  };
}

export function mapAppUserToDbUser(user: AppUser): DbAppUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email.toLowerCase(),
    phone: user.phone?.trim() || null,
    password: user.password || DEFAULT_USER_PASSWORD,
    role: mapUserRoleToDbRole(user.role),
    title: user.title || '',
    sector: user.sector ?? null,
    product_group: user.productGroup ?? null,
    department: user.department ?? user.productGroup ?? user.sector ?? null,
    manager_id: user.managerId ?? null,
    assigned_categories: user.assignedCategories ?? [],
    managed_sectors: user.sectors ?? [],
    managed_groups: user.productGroups ?? [],
    status: user.status ?? 'Active',
  };
}

interface DbProductCategory {
  id: string;
  name: string;
  product_group: string;
  sector_access?: string | null;
  restricted_sector?: string | null;
  is_active?: boolean | null;
}

export function mapDbCategoryToConfig(row: DbProductCategory): ProductCategoryConfig {
  const restrictedSector = row.restricted_sector || undefined;
  const sectorAccess =
    row.sector_access === 'RESTRICTED_SECTOR' || restrictedSector
      ? 'RESTRICTED_SECTOR'
      : 'NON_PUPUK';
  return {
    id: row.id,
    name: row.name,
    productGroup: (row.product_group as ProductGroup) === 'General Industrial'
      ? 'General Industrial'
      : 'HICE',
    sectorAccess,
    restrictedSector,
    isActive: row.is_active !== false,
  };
}

export function mapConfigToDbCategory(cat: ProductCategoryConfig): DbProductCategory {
  return {
    id: cat.id,
    name: cat.name,
    product_group: cat.productGroup,
    sector_access: cat.sectorAccess,
    restricted_sector: cat.restrictedSector ?? null,
    is_active: cat.isActive !== false,
  };
}

interface DbCustomer {
  id: string;
  company_code?: string | null;
  company_name: string;
  address: string;
  pic_email: string;
  top_days?: number | null;
}

export function mapDbCustomerToCustomer(row: DbCustomer): Customer {
  const code = row.company_code || row.id;
  const seedMatch = INITIAL_CUSTOMERS.find(
    (c) =>
      c.id.toLowerCase() === code.toLowerCase() ||
      c.companyName.toLowerCase() === row.company_name.toLowerCase(),
  );
  return {
    id: code,
    companyName: row.company_name,
    address: row.address,
    picEmail: row.pic_email,
    topDays:
      row.top_days !== null && row.top_days !== undefined
        ? Number(row.top_days)
        : seedMatch?.topDays !== null && seedMatch?.topDays !== undefined
        ? Number(seedMatch.topDays)
        : 0,
  };
}

export function mapCustomerToDbCustomer(customer: Customer): DbCustomer {
  return {
    id: customer.id,
    company_code: customer.id,
    company_name: customer.companyName,
    address: customer.address,
    pic_email: customer.picEmail,
    top_days:
      customer.topDays !== null && customer.topDays !== undefined
        ? Number(customer.topDays)
        : 0,
  };
}

interface DbRfq {
  id: string;
  rfq_number: string;
  title: string;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_address?: string | null;
  customer_pic_email?: string | null;
  top_days?: number | null;
  parent_rfq_id?: string | null;
  negotiation_round?: number | null;
  other_cost_idr?: number | null;
  other_cost_description?: string | null;
  needs_shipping_calc?: boolean | null;
  sales_id?: string | null;
  sales_email: string;
  sales_name: string;
  sales_sector: string;
  status: string;
  assigned_sales_admin?: string | null;
  assigned_sales_admin_id?: string | null;
  cost_calc_status?: string | null;
  assigned_at?: string | null;
  cost_completed_at?: string | null;
  include_tax_ppn?: boolean | null;
  ppn_rate?: number | null;
  ppn_amount?: number | null;
  grand_total_incl_ppn?: number | null;
  win_loss_reason?: string | null;
  has_revision_request?: boolean | null;
  revision_summary?: string | null;
  accepted_at?: string | null;
  accepted_by?: string | null;
  accepted_by_pic_ids?: string[] | null;
  quotation_requests?: QuotationRequest[] | null;
  quotations?: QuotationBatch[] | null;
  reference_image_name?: string | null;
  reference_image_url?: string | null;
  quotation_generated_at?: string | null;
  created_date?: string | null;
  created_at: string;
  updated_at?: string | null;
  revision_number?: number | null;
  revision_history?: RfqRevisionHistoryEntry[] | null;
}

const REVISION_HISTORY_CACHE_KEY = 'bfbperjuangan_revision_history_v1';

function loadRevisionHistoryCache(): Record<string, { revisionNumber: number; history: RfqRevisionHistoryEntry[] }> {
  try {
    const raw = localStorage.getItem(REVISION_HISTORY_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRevisionHistoryCache(
  rfqId: string,
  revisionNumber: number,
  history: RfqRevisionHistoryEntry[],
): void {
  try {
    const cache = loadRevisionHistoryCache();
    cache[rfqId] = { revisionNumber, history };
    localStorage.setItem(REVISION_HISTORY_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage write errors
  }
}

interface DbRfqItem {
  id: string;
  rfq_id: string;
  category: string;
  item_title: string;
  original_item_name?: string | null;
  blibli_sku?: string | null;
  sales_notes?: string | null;
  quantity: number;
  previous_quantity?: number | null;
  est_quotation_date?: string | null;
  reference_image_name?: string | null;
  reference_image_url?: string | null;
  cogs?: number | null;
  previous_cogs_idr?: number | null;
  length_cm?: number | null;
  width_cm?: number | null;
  height_cm?: number | null;
  weight_kg?: number | null;
  is_software?: boolean | null;
  is_dropship?: boolean | null;
  supplier_cbd?: boolean | null;
  shipping_type?: string | null;
  valid_until?: string | null;
  product_notes?: string | null;
  attachment_name?: string | null;
  requested_margin?: number | null;
  margin_below_minimum?: boolean | null;
  final_margin?: number | null;
  target_margin_amount_idr?: number | null;
  margin_amount_idr?: number | null;
  cof_percent?: number | null;
  cof_amount_idr?: number | null;
  sales_admin_request_note?: string | null;
  shipping_rate_per_kg_idr?: number | null;
  shipping_manual_override?: boolean | null;
  chargeable_weight_kg?: number | null;
  shipping_cost?: number | null;
  selling_price?: number | null;
  final_line_total_idr?: number | null;
  item_status?: string | null;
  accepted_at?: string | null;
  accepted_by?: string | null;
  delayed_reason?: string | null;
  qty_modified_reverify?: boolean | null;
  needs_revision?: boolean | null;
  revision_note?: string | null;
  quotation_batch?: string | null;
  assigned_pic_id?: string | null;
  assigned_pic_name?: string | null;
  assigned_pic_ids?: string[] | null;
  assigned_pic_names?: string[] | null;
  priced_by_pic_name?: string | null;
}

function mapDbItemToRfqItem(row: DbRfqItem): RfqItem {
  const isNonPhysical = Boolean(row.is_software);
  const shippingType: ShippingType | undefined =
    row.shipping_type === 'DIRECT_DROPSHIP' ||
    row.shipping_type === 'VIA_WAREHOUSE' ||
    row.shipping_type === 'NON_PHYSICAL'
      ? row.shipping_type
      : isNonPhysical
      ? 'NON_PHYSICAL'
      : row.is_dropship
      ? 'DIRECT_DROPSHIP'
      : row.cogs && Number(row.cogs) > 0
      ? 'VIA_WAREHOUSE'
      : undefined;

  const pricingStatus = (row.item_status as ItemPricingStatus) || 'Pending Pricing';
  const attachments: RfqAttachment[] = row.attachment_name
    ? [
        {
          id: `att-${row.id}`,
          name: row.attachment_name,
          size: 0,
          type: 'application/octet-stream',
        },
      ]
    : [];

  return {
    id: row.id,
    category: row.category,
    assignedPicId: row.assigned_pic_id || '',
    assignedPicName: row.assigned_pic_name || '',
    assignedPicIds: row.assigned_pic_ids ?? undefined,
    assignedPicNames: row.assigned_pic_names ?? undefined,
    title: row.item_title,
    originalItemName: row.original_item_name ?? undefined,
    blibliSku: row.blibli_sku ?? undefined,
    salesNotes: row.sales_notes ?? undefined,
    quantity: Number(row.quantity || 1),
    previousQuantity:
      row.previous_quantity != null ? Number(row.previous_quantity) : undefined,
    estimatedQuotationDate: row.est_quotation_date || '',
    pricingStatus,
    acceptedAt: row.accepted_at ?? undefined,
    acceptedBy: row.accepted_by ?? undefined,
    delayedReason: row.delayed_reason ?? undefined,
    quotedBatchNumber: row.quotation_batch ?? undefined,
    qtyModifiedReverify: Boolean(row.qty_modified_reverify),
    cogsIdr: Number(row.cogs || 0),
    previousCogsIdr:
      row.previous_cogs_idr != null ? Number(row.previous_cogs_idr) : undefined,
    lengthCm: Number(row.length_cm || 0),
    widthCm: Number(row.width_cm || 0),
    heightCm: Number(row.height_cm || 0),
    weightKg: Number(row.weight_kg || 0),
    isNonPhysical,
    isDropship: Boolean(row.is_dropship) || shippingType === 'DIRECT_DROPSHIP',
    supplierCbd: Boolean(row.supplier_cbd),
    shippingType,
    priceValidUntil: row.valid_until || '',
    productNotes: row.product_notes || '',
    attachments,
    isPriced: pricingStatus === 'Priced' || pricingStatus === 'Quoted',
    pricedByPicName: row.priced_by_pic_name ?? undefined,
    referenceImageName: row.reference_image_name ?? undefined,
    referenceImageUrl: row.reference_image_url ?? undefined,
    requestedMarginPercent:
      row.requested_margin != null ? Number(row.requested_margin) : undefined,
    marginBelowMinimum: Boolean(row.margin_below_minimum),
    targetMarginAmountIdr:
      row.target_margin_amount_idr != null
        ? Number(row.target_margin_amount_idr)
        : undefined,
    marginAmountIdr:
      row.margin_amount_idr != null ? Number(row.margin_amount_idr) : undefined,
    cofPercent: row.cof_percent != null ? Number(row.cof_percent) : undefined,
    cofAmountIdr: row.cof_amount_idr != null ? Number(row.cof_amount_idr) : undefined,
    salesAdminRequestNote: row.sales_admin_request_note ?? undefined,
    shippingRatePerKgIdr:
      row.shipping_rate_per_kg_idr != null
        ? Number(row.shipping_rate_per_kg_idr)
        : undefined,
    shippingManualOverride: Boolean(row.shipping_manual_override),
    chargeableWeightKg:
      row.chargeable_weight_kg != null ? Number(row.chargeable_weight_kg) : undefined,
    shippingCostTotalIdr:
      row.shipping_cost != null ? Number(row.shipping_cost) : undefined,
    shipping_cost: row.shipping_cost != null ? Number(row.shipping_cost) : undefined,
    finalLineTotalIdr:
      row.final_line_total_idr != null ? Number(row.final_line_total_idr) : undefined,
    sellingPriceIdr:
      row.selling_price != null && Number(row.selling_price) > 0
        ? Number(row.selling_price)
        : undefined,
    markupPercent:
      row.final_margin != null
        ? Number(row.final_margin)
        : row.requested_margin != null
        ? Number(row.requested_margin)
        : undefined,
    revisionRequested: Boolean(row.needs_revision),
    revisionNote: row.revision_note || '',
  };
}

function mapRfqItemToDbItem(rfqId: string, item: RfqItem, rfqTopDays?: number): DbRfqItem {
  const isDropship = Boolean(item.isDropship || item.shippingType === 'DIRECT_DROPSHIP');
  const resolvedCofPct =
    item.cofPercent !== null && item.cofPercent !== undefined
      ? Number(item.cofPercent)
      : calculateCofPercent(
          rfqTopDays !== null && rfqTopDays !== undefined ? Number(rfqTopDays) : 0,
          item.category,
        );
  return {
    id: item.id,
    rfq_id: rfqId,
    category: item.category,
    item_title: item.title,
    original_item_name: item.originalItemName ?? null,
    blibli_sku: item.blibliSku ?? null,
    sales_notes: item.salesNotes ?? '',
    quantity: Number(item.quantity || 1),
    previous_quantity: item.previousQuantity ?? null,
    est_quotation_date: item.estimatedQuotationDate || null,
    reference_image_name: item.referenceImageName ?? null,
    reference_image_url: item.referenceImageUrl ?? null,
    cogs: Number(item.cogsIdr || 0),
    previous_cogs_idr: item.previousCogsIdr ?? null,
    length_cm: Number(item.lengthCm || 0),
    width_cm: Number(item.widthCm || 0),
    height_cm: Number(item.heightCm || 0),
    weight_kg: Number(item.weightKg || 0),
    is_software: Boolean(item.isNonPhysical),
    is_dropship: isDropship,
    supplier_cbd: Boolean(item.supplierCbd),
    shipping_type: item.shippingType ?? null,
    valid_until: item.priceValidUntil || null,
    product_notes: item.productNotes || '',
    attachment_name: item.attachments?.[0]?.name ?? null,
    requested_margin: Number(item.requestedMarginPercent ?? 0),
    margin_below_minimum: Boolean(item.marginBelowMinimum),
    final_margin: Number(item.markupPercent ?? item.requestedMarginPercent ?? 0),
    target_margin_amount_idr: Number(item.targetMarginAmountIdr ?? 0),
    margin_amount_idr: Number(item.marginAmountIdr ?? item.targetMarginAmountIdr ?? 0),
    cof_percent: resolvedCofPct,
    cof_amount_idr: Number(item.cofAmountIdr ?? 0),
    sales_admin_request_note: item.salesAdminRequestNote ?? null,
    shipping_rate_per_kg_idr: Number(item.shippingRatePerKgIdr ?? 0),
    shipping_manual_override: Boolean(item.shippingManualOverride),
    chargeable_weight_kg: Number(item.chargeableWeightKg ?? 0),
    shipping_cost: Number(item.shippingCostTotalIdr ?? item.shipping_cost ?? 0),
    selling_price: Number(item.sellingPriceIdr ?? 0),
    final_line_total_idr: Number(item.finalLineTotalIdr ?? 0),
    item_status: item.pricingStatus,
    accepted_at: item.acceptedAt ?? null,
    accepted_by: item.acceptedBy ?? null,
    delayed_reason: item.delayedReason ?? null,
    qty_modified_reverify: Boolean(item.qtyModifiedReverify),
    needs_revision: Boolean(item.revisionRequested),
    revision_note: item.revisionNote || '',
    quotation_batch: item.quotedBatchNumber ?? null,
    assigned_pic_id: item.assignedPicId || '',
    assigned_pic_name: item.assignedPicName || '',
    assigned_pic_ids: item.assignedPicIds ?? [],
    assigned_pic_names: item.assignedPicNames ?? [],
    priced_by_pic_name: item.pricedByPicName ?? null,
  };
}

function mapRfqToDbRfq(
  rfq: RFQ,
  options?: { includeTopDays?: boolean },
): Record<string, unknown> {
  const latestBatch = rfq.quotations[rfq.quotations.length - 1];
  const latestReq = rfq.quotationRequests?.[rfq.quotationRequests.length - 1];
  const assignedAdmin =
    latestBatch?.salesAdminName ||
    latestReq?.claimedBySalesAdminName ||
    latestReq?.assignedSalesAdminName ||
    null;

  const resolvedRevisionNumber = rfq.revisionNumber ?? rfq.negotiationRound ?? 0;
  const resolvedIncludePpn = latestBatch?.includeTaxPpn ?? rfq.includeTaxPpn ?? true;
  const rawLatestPpn = Number(latestBatch?.ppn_rate ?? latestBatch?.ppnRate ?? 0);
  const resolvedDbPpnRate = resolvedIncludePpn ? (rawLatestPpn > 0 ? rawLatestPpn : 11) : 0;

  const basePayload: Omit<DbRfq, 'top_days'> = {
    id: rfq.id,
    rfq_number: rfq.rfqNumber,
    title: rfq.title,
    customer_id: rfq.customerId,
    customer_name: rfq.customerName,
    customer_address: rfq.customerAddress,
    customer_pic_email: rfq.customerPicEmail,
    parent_rfq_id: rfq.parentRfqId ?? null,
    negotiation_round: resolvedRevisionNumber,
    revision_number: resolvedRevisionNumber,
    revision_history: rfq.revisionHistory ?? [],
    other_cost_idr: Number(rfq.otherCostIdr ?? latestBatch?.otherCostIdr ?? 0),
    other_cost_description:
      rfq.otherCostDescription ?? latestBatch?.otherCostDescription ?? '',
    needs_shipping_calc: Boolean(rfq.needsShippingCalc),
    sales_id: rfq.salesId,
    sales_email: rfq.salesEmail,
    sales_name: rfq.salesName,
    sales_sector: rfq.salesSector,
    status: rfq.status,
    assigned_sales_admin: assignedAdmin,
    include_tax_ppn: resolvedIncludePpn,
    ppn_rate: resolvedDbPpnRate,
    ppn_amount: latestBatch?.ppn_amount ?? latestBatch?.ppnIdr ?? 0,
    grand_total_incl_ppn: latestBatch?.grand_total_incl_ppn ?? latestBatch?.totalIdr ?? 0,
    win_loss_reason: rfq.winLossReason ?? null,
    has_revision_request: Boolean(rfq.hasRevisionRequest),
    revision_summary: rfq.revisionSummary ?? null,
    accepted_at: rfq.acceptedAt ?? null,
    accepted_by: rfq.acceptedBy ?? null,
    accepted_by_pic_ids: rfq.acceptedByPicIds ?? [],
    quotation_requests: rfq.quotationRequests ?? [],
    quotations: rfq.quotations ?? [],
    reference_image_name: rfq.referenceImageName ?? null,
    reference_image_url: rfq.referenceImageUrl ?? null,
    quotation_generated_at: rfq.quotationGeneratedAt ?? null,
    created_date: rfq.createdDate,
    created_at: rfq.createdAt,
    updated_at: rfq.updatedAt,
  };

  if (options?.includeTopDays) {
    return {
      ...basePayload,
      top_days:
        rfq.topDays !== null && rfq.topDays !== undefined ? Number(rfq.topDays) : 0,
    };
  }

  return basePayload;
}

function buildCustomerLookup(rows: DbCustomer[]): {
  customers: Customer[];
  lookup: Map<string, Customer>;
} {
  const lookup = new Map<string, Customer>();
  const customers: Customer[] = [];
  for (const row of rows) {
    const mapped = mapDbCustomerToCustomer(row);
    customers.push(mapped);
    if (row.id) lookup.set(row.id.toLowerCase(), mapped);
    if (row.company_code) lookup.set(row.company_code.toLowerCase(), mapped);
    if (mapped.companyName) lookup.set(mapped.companyName.trim().toLowerCase(), mapped);
  }
  return { customers, lookup };
}

async function fetchCustomersLookupFromDb(): Promise<{
  customers: Customer[];
  lookup: Map<string, Customer>;
}> {
  if (!isSupabaseConfigured || !supabase) {
    const fallbackLookup = new Map<string, Customer>();
    for (const c of INITIAL_CUSTOMERS) {
      fallbackLookup.set(c.id.toLowerCase(), c);
      fallbackLookup.set(c.companyName.trim().toLowerCase(), c);
    }
    return { customers: INITIAL_CUSTOMERS, lookup: fallbackLookup };
  }

  try {
    let { data, error } = await supabase
      .from('customers')
      .select('id,company_code,company_name,address,pic_email,top_days')
      .order('company_name', { ascending: true });

    if (error && /top_days/i.test(error.message)) {
      const retry = await supabase
        .from('customers')
        .select('id,company_code,company_name,address,pic_email')
        .order('company_name', { ascending: true });
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error || !data || data.length === 0) {
      const fallbackLookup = new Map<string, Customer>();
      for (const c of INITIAL_CUSTOMERS) {
        fallbackLookup.set(c.id.toLowerCase(), c);
        fallbackLookup.set(c.companyName.trim().toLowerCase(), c);
      }
      return { customers: INITIAL_CUSTOMERS, lookup: fallbackLookup };
    }

    return buildCustomerLookup(data as DbCustomer[]);
  } catch {
    const fallbackLookup = new Map<string, Customer>();
    for (const c of INITIAL_CUSTOMERS) {
      fallbackLookup.set(c.id.toLowerCase(), c);
      fallbackLookup.set(c.companyName.trim().toLowerCase(), c);
    }
    return { customers: INITIAL_CUSTOMERS, lookup: fallbackLookup };
  }
}

function extractMissingColumn(errorMessage: string, candidateColumns: string[]): string | null {
  for (const col of candidateColumns) {
    const pattern = new RegExp(`['"\\.]${col}(?:['"\\s]|$)`, 'i');
    if (pattern.test(errorMessage)) return col;
  }
  return null;
}

function mapDbRfqToRfq(
  row: DbRfq,
  items: RfqItem[],
  customerLookup: Map<string, Customer>,
  userLookupByEmail: Map<string, AppUser>,
): RFQ {
  const custIdKey = row.customer_id?.trim().toLowerCase() ?? '';
  const custNameKey = row.customer_name?.trim().toLowerCase() ?? '';
  const matchedCustomer =
    (custIdKey ? customerLookup.get(custIdKey) : undefined) ??
    (custNameKey ? customerLookup.get(custNameKey) : undefined);
  const seedCustomerMatch =
    (custIdKey
      ? INITIAL_CUSTOMERS.find((c) => c.id.toLowerCase() === custIdKey)
      : undefined) ??
    (custNameKey
      ? INITIAL_CUSTOMERS.find((c) => c.companyName.trim().toLowerCase() === custNameKey)
      : undefined);
  const matchedSales = userLookupByEmail.get(row.sales_email.toLowerCase());
  const rawQuotations = Array.isArray(row.quotations) ? row.quotations : [];
  const quotations = rawQuotations.map((b) => {
    const bIncludePpn =
      typeof b.includeTaxPpn === 'boolean' ? b.includeTaxPpn : row.include_tax_ppn ?? true;
    const rawRate = Number(b.ppn_rate ?? b.ppnRate ?? 0);
    const syncedRate = bIncludePpn ? (rawRate > 0 ? rawRate : 11) : 0;
    return {
      ...b,
      includeTaxPpn: bIncludePpn,
      ppnRate: syncedRate,
      ppn_rate: syncedRate,
    };
  });
  const latestBatch = quotations[quotations.length - 1];
  const quotationRequests = Array.isArray(row.quotation_requests) ? row.quotation_requests : [];
  const latestReq = quotationRequests[quotationRequests.length - 1];
  const cachedRev = loadRevisionHistoryCache()[row.id];
  const dbHistory = Array.isArray(row.revision_history) ? row.revision_history : [];
  const mergedHistory =
    dbHistory.length >= (cachedRev?.history?.length ?? 0)
      ? dbHistory
      : cachedRev?.history ?? [];
  const resolvedRevisionNumber = Math.max(
    Number(row.revision_number ?? 0) || 0,
    Number(row.negotiation_round ?? 0) || 0,
    Number(cachedRev?.revisionNumber ?? 0) || 0,
    mergedHistory.length,
  );
  const resolvedIncludeTaxPpn =
    row.include_tax_ppn !== null && row.include_tax_ppn !== undefined
      ? Boolean(row.include_tax_ppn)
      : latestBatch?.includeTaxPpn ?? true;

  const effectiveTopDays =
    row.top_days !== null && row.top_days !== undefined
      ? Number(row.top_days)
      : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
      ? Number(matchedCustomer.topDays)
      : seedCustomerMatch?.topDays !== null && seedCustomerMatch?.topDays !== undefined
      ? Number(seedCustomerMatch.topDays)
      : 0;

  const syncedItems = items.map((item) => {
    const expectedCof = calculateCofPercent(effectiveTopDays, item.category);
    const syncedCof =
      item.cofPercent == null || Math.abs(item.cofPercent - expectedCof) > 0.001
        ? expectedCof
        : item.cofPercent;
    return {
      ...item,
      cofPercent: syncedCof,
    };
  });

  return {
    id: row.id,
    rfqNumber: row.rfq_number,
    title: row.title,
    createdDate: row.created_date || row.created_at.slice(0, 10),
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    salesId: row.sales_id || matchedSales?.id || '',
    salesName: row.sales_name,
    salesEmail: row.sales_email,
    salesSector: row.sales_sector,
    customerId: row.customer_id || matchedCustomer?.id || '',
    customerName: row.customer_name || matchedCustomer?.companyName || 'Corporate Customer',
    customerAddress: row.customer_address || matchedCustomer?.address || '',
    customerPicEmail: row.customer_pic_email || matchedCustomer?.picEmail || '',
    topDays: effectiveTopDays,
    parentRfqId: row.parent_rfq_id ?? undefined,
    negotiationRound: resolvedRevisionNumber,
    revisionNumber: resolvedRevisionNumber,
    revisionHistory: mergedHistory,
    otherCostIdr:
      row.other_cost_idr != null
        ? Number(row.other_cost_idr)
        : latestBatch?.otherCostIdr ?? latestReq?.otherCostIdr ?? undefined,
    otherCostDescription:
      row.other_cost_description ||
      latestBatch?.otherCostDescription ||
      latestReq?.otherCostDescription ||
      undefined,
    needsShippingCalc:
      row.needs_shipping_calc != null
        ? Boolean(row.needs_shipping_calc)
        : latestReq?.needsShippingCalc,
    status: row.status as RfqStatus,
    hasRevisionRequest: Boolean(row.has_revision_request),
    revisionSummary: row.revision_summary ?? undefined,
    acceptedAt: row.accepted_at ?? undefined,
    acceptedBy: row.accepted_by ?? undefined,
    acceptedByPicIds: row.accepted_by_pic_ids ?? [],
    winLossReason: row.win_loss_reason ?? undefined,
    quotationGeneratedAt: row.quotation_generated_at ?? undefined,
    includeTaxPpn: resolvedIncludeTaxPpn,
    quotationRequests,
    quotations,
    assignedSalesAdminId: row.assigned_sales_admin_id ?? null,
    costCalcStatus:
      row.cost_calc_status === 'UNASSIGNED' ||
      row.cost_calc_status === 'IN_PROGRESS' ||
      row.cost_calc_status === 'COMPLETED'
        ? (row.cost_calc_status as CostCalcStatus)
        : undefined,
    assignedAt: row.assigned_at ?? null,
    costCompletedAt: row.cost_completed_at ?? null,
    referenceImageName: row.reference_image_name ?? undefined,
    referenceImageUrl: row.reference_image_url ?? undefined,
    items: syncedItems,
  };
}

function sortDbRfqItems(rows: DbRfqItem[]): DbRfqItem[] {
  return [...rows].sort((a, b) => {
    const ma = /-(\d+)$/.exec(a.id);
    const mb = /-(\d+)$/.exec(b.id);
    if (ma && mb) {
      const prefixA = a.id.slice(0, ma.index);
      const prefixB = b.id.slice(0, mb.index);
      if (prefixA === prefixB) {
        return Number(ma[1]) - Number(mb[1]);
      }
    }
    return a.id.localeCompare(b.id);
  });
}

async function attachShipmentSplitsToRfqs(rfqs: RFQ[]): Promise<RFQ[]> {
  if (!isSupabaseConfigured || !supabase || rfqs.length === 0) return rfqs;
  try {
    const rfqIds = rfqs.map((r) => r.id);
    const skuRes = await supabase
      .from('rfq_sku_items')
      .select(
        'id,rfq_id,sku_code,item_name,unit_cogs,actual_weight_kg,length_cm,width_cm,height_cm,dg_level',
      )
      .in('rfq_id', rfqIds)
      .order('created_at', { ascending: true });

    if (skuRes.error) {
      console.error('[supabaseData] attachShipmentSplitsToRfqs rfq_sku_items error:', skuRes.error);
      toast.error(`Failed loading SKU metadata: ${skuRes.error.message}`);
      return rfqs;
    }

    const skus = (skuRes.data ?? []) as Array<{
      id: string;
      rfq_id: string;
      sku_code: string;
      item_name: string;
      unit_cogs?: number;
      actual_weight_kg?: number;
      length_cm?: number;
      width_cm?: number;
      height_cm?: number;
      dg_level?: number;
    }>;
    if (skus.length === 0) return rfqs;

    // Query rfq_shipment_splits strictly by rfq_sku_item_id (always returning ALL array rows)
    const skuIds = skus.map((s) => s.id);
    const splitRes = await supabase
      .from('rfq_shipment_splits')
      .select(
        'id,rfq_sku_item_id,rfq_id,destination_province,destination_city,postal_code,delivery_address,split_qty,fulfillment_method,courier_service,base_rate_per_kg,corporate_discount_pct,use_insurance,wooden_packing,require_physical_pod,net_logistics_cost,final_selling_price_unit,final_selling_price_total,created_at',
      )
      .in('rfq_sku_item_id', skuIds)
      .order('created_at', { ascending: true });

    if (splitRes.error) {
      console.error('[supabaseData] attachShipmentSplitsToRfqs rfq_shipment_splits error:', splitRes.error);
      toast.error(`Failed loading delivery splits: ${splitRes.error.message}`);
      return rfqs;
    }

    const rawSplits = (splitRes.data ?? []) as Array<Record<string, unknown>>;

    const splitsBySkuId = new Map<string, RfqShipmentSplit[]>();
    for (const sp of rawSplits) {
      const skuId = String(sp.rfq_sku_item_id ?? '');
      if (!skuId) continue;
      const mapped: RfqShipmentSplit = {
        id: String(sp.id),
        rfq_sku_item_id: skuId,
        rfq_id: String(sp.rfq_id ?? ''),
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
      const arr = splitsBySkuId.get(skuId) ?? [];
      arr.push(mapped);
      splitsBySkuId.set(skuId, arr);
    }

    const skusByRfqId = new Map<string, typeof skus>();
    for (const s of skus) {
      const arr = skusByRfqId.get(s.rfq_id) ?? [];
      arr.push(s);
      skusByRfqId.set(s.rfq_id, arr);
    }

    return rfqs.map((rfq) => {
      const rfqSkus = skusByRfqId.get(rfq.id);
      if (!rfqSkus || rfqSkus.length === 0) return rfq;
      const matchedSkuIds = new Set<string>();
      const nextItems = rfq.items.map((item, idx) => {
        const expectedCode = `sku-${rfq.rfqNumber}-${idx + 1}`.toLowerCase();
        const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
        const titleNorm = item.title.trim().toLowerCase();
        const origNorm = (item.originalItemName || '').trim().toLowerCase();

        // Priority: exact blibliSku -> item_name / originalItemName -> generated SKU code -> positional
        const matchedSku =
          rfqSkus.find((s) => !matchedSkuIds.has(s.id) && itemSkuCode && s.sku_code.toLowerCase() === itemSkuCode) ??
          rfqSkus.find(
            (s) =>
              !matchedSkuIds.has(s.id) &&
              (s.item_name.trim().toLowerCase() === titleNorm ||
                (origNorm && s.item_name.trim().toLowerCase() === origNorm)),
          ) ??
          rfqSkus.find((s) => !matchedSkuIds.has(s.id) && s.sku_code.toLowerCase() === expectedCode) ??
          (rfqSkus[idx] && !matchedSkuIds.has(rfqSkus[idx].id)
            ? rfqSkus[idx]
            : rfqSkus.find((s) => !matchedSkuIds.has(s.id)));

        if (!matchedSku) return item;
        matchedSkuIds.add(matchedSku.id);
        const itemSplits = splitsBySkuId.get(matchedSku.id) ?? [];
        const dg = ([0, 1, 2].includes(Number(matchedSku.dg_level))
          ? Number(matchedSku.dg_level)
          : item.dgLevel ?? 0) as DgLevel;
        const dbWeight = Number(matchedSku.actual_weight_kg ?? 0);
        const dbLen = Number(matchedSku.length_cm ?? 0);
        const dbWid = Number(matchedSku.width_cm ?? 0);
        const dbHei = Number(matchedSku.height_cm ?? 0);
        const dbCogs = Number(matchedSku.unit_cogs ?? 0);
        return {
          ...item,
          cogsIdr: item.cogsIdr > 0 ? item.cogsIdr : dbCogs,
          weightKg: dbWeight > 0 ? dbWeight : item.weightKg,
          lengthCm: dbLen > 0 ? dbLen : item.lengthCm,
          widthCm: dbWid > 0 ? dbWid : item.widthCm,
          heightCm: dbHei > 0 ? dbHei : item.heightCm,
          dgLevel: dg,
          hasMultipleLocations: itemSplits.length > 1 || Boolean(item.hasMultipleLocations),
          shipmentSplits: itemSplits.length > 0 ? itemSplits : item.shipmentSplits,
        };
      });

      return { ...rfq, items: nextItems };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error loading shipment splits';
    console.error('[supabaseData] attachShipmentSplitsToRfqs exception:', err);
    toast.error(msg);
    return rfqs;
  }
}

// === FULL HYDRATION ===
export interface SupabaseHydrationResult {
  configured: boolean;
  dbReady: boolean;
  isEmpty?: boolean;
  users?: AppUser[];
  categoryConfigs?: ProductCategoryConfig[];
  customers?: Customer[];
  rfqs?: RFQ[];
  webhookSettings?: TeamsWebhookSettings;
  brandingSettings?: BrandingSettings;
  error?: string;
}

export async function fetchAllAppData(): Promise<SupabaseHydrationResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { configured: false, dbReady: false };
  }

  try {
    const selectRfqColumns = async (initialCols: string) => {
      let cols = initialCols.split(',');
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const res = await supabase!
          .from('rfqs')
          .select(cols.join(','))
          .order('created_at', { ascending: false })
          .range(0, 199);
        if (!res.error) return res;
        const missing = extractMissingColumn(res.error.message, cols);
        if (missing) {
          cols = cols.filter((c) => c !== missing);
          continue;
        }
        if (/column|top_days|parent_rfq_id|negotiation_round|revision_number|revision_history|other_cost|needs_shipping_calc/i.test(res.error.message)) {
          return supabase!
            .from('rfqs')
            .select(LEGACY_RFQ_SUMMARY_COLUMNS)
            .order('created_at', { ascending: false })
            .range(0, 199);
        }
        return res;
      }
      return supabase!
        .from('rfqs')
        .select(LEGACY_RFQ_SUMMARY_COLUMNS)
        .order('created_at', { ascending: false })
        .range(0, 199);
    };

    const selectUsersWithFallback = async () => {
      const fullCols =
        'id,name,email,phone,password,role,title,sector,product_group,department,manager_id,assigned_categories,managed_sectors,managed_groups,status';
      const res = await supabase!.from('app_users').select(fullCols).order('name', { ascending: true });
      if (res.error && /phone/i.test(res.error.message)) {
        return supabase!
          .from('app_users')
          .select(
            'id,name,email,password,role,title,sector,product_group,department,manager_id,assigned_categories,managed_sectors,managed_groups,status',
          )
          .order('name', { ascending: true });
      }
      return res;
    };

    const selectCategoriesWithFallback = async () => {
      const res = await supabase!
        .from('product_categories')
        .select('id,name,product_group,sector_access,restricted_sector,is_active')
        .order('name', { ascending: true });
      if (res.error && /is_active/i.test(res.error.message)) {
        return supabase!
          .from('product_categories')
          .select('id,name,product_group,sector_access,restricted_sector')
          .order('name', { ascending: true });
      }
      return res;
    };

    const [usersRes, profilesRes, catsRes, rfqsRes, settingsRes, customerBundle] = await Promise.all([
      selectUsersWithFallback(),
      fetchProfilesWithStatusFromDb(),
      selectCategoriesWithFallback(),
      selectRfqColumns(RFQ_SUMMARY_COLUMNS),
      supabase.from('system_settings').select('key,value'),
      fetchCustomersLookupFromDb(),
    ]);

    const firstError =
      usersRes.error ||
      (profilesRes.ok ? null : { message: profilesRes.error || 'Failed to load profiles.' }) ||
      catsRes.error ||
      rfqsRes.error ||
      settingsRes.error;

    if (firstError) {
      return {
        configured: true,
        dbReady: false,
        error: firstError.message,
      };
    }

    const profilesList = profilesRes.profiles;

    const rfqRows = (rfqsRes.data ?? []) as unknown as DbRfq[];
    const rfqIds = rfqRows.map((r) => r.id);

    let itemRows: DbRfqItem[] = [];
    if (rfqIds.length > 0) {
      let itemCols = RFQ_ITEM_SUMMARY_COLUMNS.split(',');
      let itemsRes = await supabase
        .from('rfq_items')
        .select(itemCols.join(','))
        .in('rfq_id', rfqIds)
        .order('id', { ascending: true });
      for (let attempt = 0; attempt < 12 && itemsRes.error; attempt += 1) {
        const missing = extractMissingColumn(itemsRes.error.message, itemCols);
        if (missing) {
          itemCols = itemCols.filter((c) => c !== missing);
          itemsRes = await supabase
            .from('rfq_items')
            .select(itemCols.join(','))
            .in('rfq_id', rfqIds)
            .order('id', { ascending: true });
          continue;
        }
        if (/column|original_item_name|blibli_sku|sales_notes|previous_|supplier_cbd|margin_below|margin_amount|cof_|length_cm|width_cm|height_cm|weight_kg/i.test(itemsRes.error.message)) {
          itemsRes = await supabase
            .from('rfq_items')
            .select(LEGACY_RFQ_ITEM_SUMMARY_COLUMNS)
            .in('rfq_id', rfqIds)
            .order('id', { ascending: true });
        }
        break;
      }
      if (itemsRes.error) {
        return {
          configured: true,
          dbReady: false,
          error: itemsRes.error.message,
        };
      }
      itemRows = sortDbRfqItems((itemsRes.data ?? []) as unknown as DbRfqItem[]);
    }

    const baseMappedUsers: AppUser[] = ((usersRes.data ?? []) as DbAppUser[]).map(mapDbUserToAppUser);
    const mappedUsers: AppUser[] = mergeProfilesIntoUsers(baseMappedUsers, profilesList);
    const mappedCats = ((catsRes.data ?? []) as DbProductCategory[]).map(mapDbCategoryToConfig);

    const userLookupByEmail = new Map(mappedUsers.map((u) => [u.email.toLowerCase(), u]));

    const itemsByRfqId = new Map<string, RfqItem[]>();
    for (const rawItem of itemRows) {
      const mapped = mapDbItemToRfqItem(rawItem);
      const list = itemsByRfqId.get(rawItem.rfq_id) ?? [];
      list.push(mapped);
      itemsByRfqId.set(rawItem.rfq_id, list);
    }

    const baseMappedRfqs = rfqRows.map((r) =>
      mapDbRfqToRfq(r, itemsByRfqId.get(r.id) ?? [], customerBundle.lookup, userLookupByEmail),
    );
    const mappedRfqs = await attachShipmentSplitsToRfqs(baseMappedRfqs);

    const webhookSettings: TeamsWebhookSettings = { ...EMPTY_WEBHOOK_SETTINGS };
    const brandingSettings: BrandingSettings = { ...EMPTY_BRANDING_SETTINGS };
    for (const row of (settingsRes.data ?? []) as Array<{ key: string; value: string }>) {
      if (WEBHOOK_KEYS.includes(row.key as TeamsWebhookKey)) {
        webhookSettings[row.key as TeamsWebhookKey] = row.value || '';
      }
      if (BRANDING_KEYS.includes(row.key as BrandingSettingKey)) {
        brandingSettings[row.key as BrandingSettingKey] = row.value || '';
      }
    }

    return {
      configured: true,
      dbReady: true,
      isEmpty: mappedUsers.length === 0,
      users: mappedUsers,
      categoryConfigs: mappedCats,
      customers: customerBundle.customers,
      rfqs: mappedRfqs,
      webhookSettings,
      brandingSettings,
    };
  } catch (err) {
    return {
      configured: true,
      dbReady: false,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}

// === SERVER-SIDE PAGINATED RFQ QUERY (.range() + count:'exact' + selective columns) ===
export interface PaginatedRfqsQueryParams {
  page: number;
  pageSize: number;
  searchQuery?: string;
  statusFilter?: UnifiedStatusFilter;
  salesId?: string;
  salesSector?: string;
  salesSectors?: string[];
  categories?: string[];
  dateFrom?: string;
  dateTo?: string;
  statusesIn?: string[];
}

export interface PaginatedRfqsResult {
  ok: boolean;
  rows: RFQ[];
  totalCount: number;
  error?: string;
}

export async function fetchPaginatedRfqsFromDb(
  params: PaginatedRfqsQueryParams,
): Promise<PaginatedRfqsResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, rows: [], totalCount: 0, error: 'Supabase is not configured.' };
  }

  try {
    const safePage = Math.max(1, params.page);
    const safePageSize = Math.max(1, params.pageSize);
    const from = (safePage - 1) * safePageSize;
    const to = safePage * safePageSize - 1;

    // Optional category scoping via selective single-column rfq_items query
    let categoryRfqIds: string[] | null = null;
    if (params.categories && params.categories.length > 0) {
      const { data: catRows, error: catErr } = await supabase
        .from('rfq_items')
        .select('rfq_id')
        .in('category', params.categories);
      if (catErr) {
        return { ok: false, rows: [], totalCount: 0, error: catErr.message };
      }
      categoryRfqIds = Array.from(
        new Set(((catRows ?? []) as Array<{ rfq_id: string }>).map((r) => r.rfq_id)),
      );
      if (categoryRfqIds.length === 0) {
        return { ok: true, rows: [], totalCount: 0 };
      }
    }

    const sb = supabase;
    const buildRfqQuery = (columns: string) => {
      let query = sb.from('rfqs').select(columns, { count: 'exact' });

      if (params.salesId) {
        query = query.eq('sales_id', params.salesId);
      }
      if (params.salesSector && params.salesSector !== 'All') {
        query = query.eq('sales_sector', params.salesSector);
      } else if (params.salesSectors && params.salesSectors.length > 0) {
        query = query.in('sales_sector', params.salesSectors);
      }
      if (categoryRfqIds) {
        query = query.in('id', categoryRfqIds);
      }
      if (params.dateFrom) {
        query = query.gte('created_date', params.dateFrom);
      }
      if (params.dateTo) {
        query = query.lte('created_date', params.dateTo);
      }
      if (params.statusesIn && params.statusesIn.length > 0) {
        query = query.in('status', params.statusesIn);
      } else if (params.statusFilter && params.statusFilter !== 'All') {
        if (params.statusFilter === 'REVISION') {
          query = query.eq('has_revision_request', true);
        } else if (params.statusFilter === 'READY_GROUP') {
          query = query.in('status', ['Priced / On Process', 'Partially Priced']);
        } else if (params.statusFilter === 'IN_PROGRESS_PIC') {
          query = query.in('status', [
            'Accepted',
            'Partially Priced',
            'On-Going Negotiation (Partial)',
            'Re-Negotiation (Product Review)',
          ]);
        } else if (params.statusFilter === 'ONGOING_ALL') {
          query = query.not('status', 'in', '("Win","Loss")');
        } else if (params.statusFilter === 'On-Going Negotiation') {
          query = query.in('status', [
            'On-Going Negotiation',
            'On-Going Negotiation (Partial)',
            'Quotation Ready / On-Going Negotiation',
          ]);
        } else {
          query = query.eq('status', params.statusFilter);
        }
      }

      const q = params.searchQuery?.trim();
      if (q) {
        const escaped = q.replace(/[%_,()]/g, '');
        if (escaped) {
          query = query.or(
            `rfq_number.ilike.%${escaped}%,title.ilike.%${escaped}%,customer_name.ilike.%${escaped}%,sales_name.ilike.%${escaped}%`,
          );
        }
      }

      return query.order('updated_at', { ascending: false }).range(from, to);
    };

    let rfqCols = RFQ_SUMMARY_COLUMNS.split(',');
    let { data, count, error } = await buildRfqQuery(rfqCols.join(','));
    for (let attempt = 0; attempt < 8 && error; attempt += 1) {
      const missing = extractMissingColumn(error.message, rfqCols);
      if (missing) {
        rfqCols = rfqCols.filter((c) => c !== missing);
        const retry = await buildRfqQuery(rfqCols.join(','));
        data = retry.data;
        count = retry.count;
        error = retry.error;
        continue;
      }
      if (/column|top_days|parent_rfq_id|negotiation_round|other_cost|needs_shipping_calc/i.test(error.message)) {
        const retry = await buildRfqQuery(LEGACY_RFQ_SUMMARY_COLUMNS);
        data = retry.data;
        count = retry.count;
        error = retry.error;
      }
      break;
    }

    if (error) {
      return { ok: false, rows: [], totalCount: 0, error: error.message };
    }

    const rfqRows = (data ?? []) as unknown as DbRfq[];
    const rfqIds = rfqRows.map((r) => r.id);

    const itemsByRfqId = new Map<string, RfqItem[]>();
    const [customerBundle] = await Promise.all([
      fetchCustomersLookupFromDb(),
      (async () => {
        if (rfqIds.length === 0) return;
        let itemCols = RFQ_ITEM_SUMMARY_COLUMNS.split(',');
        let itemRes = await supabase!
          .from('rfq_items')
          .select(itemCols.join(','))
          .in('rfq_id', rfqIds)
          .order('id', { ascending: true });
        for (let attempt = 0; attempt < 12 && itemRes.error; attempt += 1) {
          const missing = extractMissingColumn(itemRes.error.message, itemCols);
          if (missing) {
            itemCols = itemCols.filter((c) => c !== missing);
            itemRes = await supabase!
              .from('rfq_items')
              .select(itemCols.join(','))
              .in('rfq_id', rfqIds)
              .order('id', { ascending: true });
            continue;
          }
          if (/column|original_item_name|blibli_sku|sales_notes|previous_|supplier_cbd|margin_below|margin_amount|cof_|length_cm|width_cm|height_cm|weight_kg/i.test(itemRes.error.message)) {
            itemRes = await supabase!
              .from('rfq_items')
              .select(LEGACY_RFQ_ITEM_SUMMARY_COLUMNS)
              .in('rfq_id', rfqIds)
              .order('id', { ascending: true });
          }
          break;
        }
        if (itemRes.error) {
          throw new Error(itemRes.error.message);
        }
        for (const rawItem of sortDbRfqItems((itemRes.data ?? []) as unknown as DbRfqItem[])) {
          const mapped = mapDbItemToRfqItem(rawItem);
          const list = itemsByRfqId.get(rawItem.rfq_id) ?? [];
          list.push(mapped);
          itemsByRfqId.set(rawItem.rfq_id, list);
        }
      })(),
    ]);

    const emptyUsers = new Map<string, AppUser>();
    const baseMappedRfqs = rfqRows.map((r) =>
      mapDbRfqToRfq(r, itemsByRfqId.get(r.id) ?? [], customerBundle.lookup, emptyUsers),
    );
    const mappedRfqs = await attachShipmentSplitsToRfqs(baseMappedRfqs);

    return {
      ok: true,
      rows: mappedRfqs,
      totalCount: count ?? mappedRfqs.length,
    };
  } catch (err) {
    return {
      ok: false,
      rows: [],
      totalCount: 0,
      error: err instanceof Error ? err.message : 'Failed to fetch paginated RFQs.',
    };
  }
}

// === ON-DEMAND SINGLE RFQ DETAIL FETCH (full line-item details & reference images) ===
export async function fetchRfqDetailFromDb(rfqIdOrNumber: string): Promise<RFQ | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const lookupKey = rfqIdOrNumber.trim();
  if (!lookupKey) return null;

  try {
    const fetchRfqRowByColumn = async (column: 'id' | 'rfq_number', value: string) => {
      let cols = RFQ_DETAIL_COLUMNS.split(',');
      let res = await supabase!
        .from('rfqs')
        .select(cols.join(','))
        .eq(column, value)
        .maybeSingle();
      for (let attempt = 0; attempt < 8 && res.error; attempt += 1) {
        const missing = extractMissingColumn(res.error.message, cols);
        if (missing) {
          cols = cols.filter((c) => c !== missing);
          res = await supabase!
            .from('rfqs')
            .select(cols.join(','))
            .eq(column, value)
            .maybeSingle();
          continue;
        }
        if (/column|top_days|parent_rfq_id|negotiation_round|revision_number|revision_history|other_cost|needs_shipping_calc/i.test(res.error.message)) {
          res = await supabase!
            .from('rfqs')
            .select(LEGACY_RFQ_DETAIL_COLUMNS)
            .eq(column, value)
            .maybeSingle();
        }
        break;
      }
      return res;
    };

    const fetchItemRows = async (targetRfqId: string) => {
      let cols = RFQ_ITEM_DETAIL_COLUMNS.split(',');
      let res = await supabase!
        .from('rfq_items')
        .select(cols.join(','))
        .eq('rfq_id', targetRfqId)
        .order('id', { ascending: true });
      for (let attempt = 0; attempt < 10 && res.error; attempt += 1) {
        const missing = extractMissingColumn(res.error.message, cols);
        if (missing) {
          cols = cols.filter((c) => c !== missing);
          res = await supabase!
            .from('rfq_items')
            .select(cols.join(','))
            .eq('rfq_id', targetRfqId)
            .order('id', { ascending: true });
          continue;
        }
        if (/column|original_item_name|blibli_sku|sales_notes|previous_|supplier_cbd|margin_below|margin_amount|cof_/i.test(res.error.message)) {
          res = await supabase!
            .from('rfq_items')
            .select(LEGACY_RFQ_ITEM_DETAIL_COLUMNS)
            .eq('rfq_id', targetRfqId)
            .order('id', { ascending: true });
        }
        break;
      }
      return res;
    };

    let rfqRes = await fetchRfqRowByColumn('id', lookupKey);
    if (!rfqRes.data) {
      const byNumberRes = await fetchRfqRowByColumn('rfq_number', lookupKey);
      if (byNumberRes.data) {
        rfqRes = byNumberRes;
      }
    }

    if (rfqRes.error || !rfqRes.data) return null;

    const rawRfq = rfqRes.data as unknown as DbRfq;
    const [itemsRes, customerBundle] = await Promise.all([
      fetchItemRows(rawRfq.id),
      fetchCustomersLookupFromDb(),
    ]);

    const rawItems = sortDbRfqItems((itemsRes.data ?? []) as unknown as DbRfqItem[]);
    const mappedItems = rawItems.map(mapDbItemToRfqItem);

    const mapped = mapDbRfqToRfq(rawRfq, mappedItems, customerBundle.lookup, new Map());
    const [withSplits] = await attachShipmentSplitsToRfqs([mapped]);
    return withSplits ?? mapped;
  } catch {
    return null;
  }
}

// === PROFILES (SOFT DELETE / USER DEACTIVATION) ===
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mergeProfilesIntoUsers(
  usersList: AppUser[],
  profilesList: DbProfile[],
): AppUser[] {
  const profileById = new Map<string, DbProfile>();
  const profileByEmail = new Map<string, DbProfile>();
  for (const p of profilesList) {
    if (p.id) {
      profileById.set(String(p.id).trim().toLowerCase(), p);
    }
    if (p.email) {
      const emailKey = p.email.trim().toLowerCase();
      const existing = profileByEmail.get(emailKey);
      // If duplicate email rows ever exist in public.profiles, never let a stale active row hide a deactivated one
      if (!existing || (existing.is_active !== false && p.is_active === false)) {
        profileByEmail.set(emailKey, p);
      }
    }
  }

  return usersList.map((base) => {
    const matchedProfile =
      (base.profileId
        ? profileById.get(String(base.profileId).trim().toLowerCase())
        : undefined) ??
      profileById.get(String(base.id).trim().toLowerCase()) ??
      profileByEmail.get(base.email.trim().toLowerCase());
    if (!matchedProfile) return base;
    const isActive = matchedProfile.is_active !== false;
    const nextStatus: UserStatus = isActive
      ? base.status === 'Pending Activation'
        ? 'Pending Activation'
        : 'Active'
      : 'Deactivated';
    return {
      ...base,
      profileId: matchedProfile.id,
      isActive,
      deactivatedAt: matchedProfile.deactivated_at ?? null,
      status: nextStatus,
    };
  });
}

export async function fetchProfilesWithStatusFromDb(): Promise<{
  ok: boolean;
  profiles: DbProfile[];
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, profiles: [], error: 'Supabase is not configured.' };
  }
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,email,is_active,deactivated_at');
    if (error) {
      return { ok: false, profiles: [], error: error.message };
    }
    return { ok: true, profiles: (data ?? []) as DbProfile[] };
  } catch (err) {
    return {
      ok: false,
      profiles: [],
      error: err instanceof Error ? err.message : 'Failed to fetch profiles.',
    };
  }
}

export async function fetchProfilesFromDb(): Promise<DbProfile[]> {
  const res = await fetchProfilesWithStatusFromDb();
  return res.ok ? res.profiles : [];
}

export async function fetchLiveUsersWithProfilesFromDb(): Promise<{
  ok: boolean;
  users?: AppUser[];
  profiles?: DbProfile[];
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true };
  }
  try {
    const selectUsers = async () => {
      const fullCols =
        'id,name,email,phone,password,role,title,sector,product_group,department,manager_id,assigned_categories,managed_sectors,managed_groups,status';
      const res = await supabase!.from('app_users').select(fullCols).order('name', { ascending: true });
      if (res.error && /phone/i.test(res.error.message)) {
        return supabase!
          .from('app_users')
          .select(
            'id,name,email,password,role,title,sector,product_group,department,manager_id,assigned_categories,managed_sectors,managed_groups,status',
          )
          .order('name', { ascending: true });
      }
      return res;
    };

    const [usersRes, profilesRes] = await Promise.all([
      selectUsers(),
      fetchProfilesWithStatusFromDb(),
    ]);

    if (!profilesRes.ok) {
      return {
        ok: false,
        error: profilesRes.error || 'Failed to load live statuses from public.profiles.',
      };
    }

    if (usersRes.error || !usersRes.data || usersRes.data.length === 0) {
      return {
        ok: true,
        profiles: profilesRes.profiles,
      };
    }

    const baseUsers = ((usersRes.data ?? []) as DbAppUser[]).map(mapDbUserToAppUser);
    return {
      ok: true,
      users: mergeProfilesIntoUsers(baseUsers, profilesRes.profiles),
      profiles: profilesRes.profiles,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to hydrate live user profiles.',
    };
  }
}

export async function checkProfileIsActive(
  userId?: string | null,
  email?: string | null,
): Promise<boolean | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanId = String(userId || '').trim();

    if (cleanEmail) {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,email,is_active')
        .ilike('email', cleanEmail);
      if (!error && Array.isArray(data) && data.length > 0) {
        if (data.some((row) => row.is_active === false)) return false;
        return data[0].is_active !== false;
      }
    }

    // Only query public.profiles.id (uuid column) when cleanId is a valid UUID
    if (cleanId && UUID_REGEX.test(cleanId)) {
      const { data, error } = await supabase
        .from('profiles')
        .select('id,email,is_active')
        .eq('id', cleanId)
        .limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        return data[0].is_active !== false;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function updateUserProfileActiveStatusInDb(
  user: Pick<AppUser, 'id' | 'profileId' | 'email' | 'status'>,
  isActive: boolean,
): Promise<{
  ok: boolean;
  deactivatedAt: string | null;
  profileId?: string;
  error?: string;
}> {
  const deactivatedAt = isActive ? null : new Date().toISOString();
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, deactivatedAt };
  }

  try {
    const emailLower = user.email.trim().toLowerCase();
    const cleanProfileId = String(user.profileId || '').trim();
    const cleanUserId = String(user.id || '').trim();
    const candidateUuid =
      cleanProfileId && UUID_REGEX.test(cleanProfileId)
        ? cleanProfileId
        : cleanUserId && UUID_REGEX.test(cleanUserId)
        ? cleanUserId
        : '';

    const patch = isActive
      ? { is_active: true, deactivated_at: null }
      : { is_active: false, deactivated_at: deactivatedAt };

    // 1) Look up existing row(s) in public.profiles first (by valid UUID or email)
    const existingIds = new Set<string>();
    if (candidateUuid) {
      const { data: idLookup, error: idLookupErr } = await supabase
        .from('profiles')
        .select('id,email,is_active,deactivated_at')
        .eq('id', candidateUuid);
      if (idLookupErr) {
        return { ok: false, deactivatedAt, error: idLookupErr.message };
      }
      for (const row of idLookup ?? []) {
        if (row.id) existingIds.add(String(row.id));
      }
    }
    if (emailLower) {
      const { data: emailLookup, error: emailLookupErr } = await supabase
        .from('profiles')
        .select('id,email,is_active,deactivated_at')
        .ilike('email', emailLower);
      if (emailLookupErr) {
        return { ok: false, deactivatedAt, error: emailLookupErr.message };
      }
      for (const row of emailLookup ?? []) {
        if (row.id) existingIds.add(String(row.id));
      }
    }

    let persistedProfileId: string | undefined;
    let persistedDeactivatedAt: string | null = deactivatedAt;

    if (existingIds.size > 0) {
      // 2) Execute direct UPDATE on all matched public.profiles rows and verify the updated rows
      const idList = Array.from(existingIds);
      const updateQuery =
        idList.length === 1
          ? supabase.from('profiles').update(patch).eq('id', idList[0])
          : supabase.from('profiles').update(patch).in('id', idList);

      const { data: updatedRows, error: updateErr } = await updateQuery.select(
        'id,email,is_active,deactivated_at',
      );
      if (updateErr) {
        return { ok: false, deactivatedAt, error: updateErr.message };
      }
      if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
        return {
          ok: false,
          deactivatedAt,
          error:
            'Supabase UPDATE on public.profiles affected 0 rows. Please check RLS UPDATE permissions on public.profiles.',
        };
      }
      const mismatch = updatedRows.find((r) => r.is_active !== isActive);
      if (mismatch) {
        return {
          ok: false,
          deactivatedAt,
          error: 'Supabase public.profiles did not retain the updated is_active status.',
        };
      }
      persistedProfileId = String(updatedRows[0].id);
      persistedDeactivatedAt = updatedRows[0].deactivated_at ?? deactivatedAt;
    } else {
      // 3) Only if no profile row exists yet in public.profiles, insert one with a valid UUID
      const safeProfileId =
        candidateUuid ||
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : '');
      if (!safeProfileId) {
        return {
          ok: false,
          deactivatedAt,
          error: 'Unable to generate a valid UUID for public.profiles.',
        };
      }
      const { data: insertedRows, error: insertErr } = await supabase
        .from('profiles')
        .insert({
          id: safeProfileId,
          email: emailLower,
          is_active: isActive,
          deactivated_at: deactivatedAt,
        })
        .select('id,email,is_active,deactivated_at');

      if (insertErr) {
        return { ok: false, deactivatedAt, error: insertErr.message };
      }
      if (!Array.isArray(insertedRows) || insertedRows.length === 0) {
        return {
          ok: false,
          deactivatedAt,
          error:
            'Insert into public.profiles could not be verified (check RLS INSERT/SELECT policies on public.profiles).',
        };
      }
      persistedProfileId = String(insertedRows[0].id);
      persistedDeactivatedAt = insertedRows[0].deactivated_at ?? deactivatedAt;
    }

    // 4) Best-effort sync to app_users.status (non-blocking if check constraint restricts status)
    try {
      const appUserFilter =
        cleanUserId && emailLower
          ? `id.eq.${cleanUserId},email.eq.${emailLower}`
          : cleanUserId
          ? `id.eq.${cleanUserId}`
          : `email.eq.${emailLower}`;
      await supabase
        .from('app_users')
        .update({ status: isActive ? 'Active' : 'Deactivated' })
        .or(appUserFilter);
    } catch {
      // Ignore if app_users status check constraint hasn't been migrated
    }

    return {
      ok: true,
      deactivatedAt: persistedDeactivatedAt,
      profileId: persistedProfileId,
    };
  } catch (err) {
    return {
      ok: false,
      deactivatedAt,
      error: err instanceof Error ? err.message : 'Failed to update profile status in public.profiles.',
    };
  }
}

async function ensureNewUserProfileExistsInDb(user: AppUser): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const emailLower = user.email.trim().toLowerCase();
    const cleanUserId = String(user.id || '').trim();
    const hasUuidId = Boolean(cleanUserId && UUID_REGEX.test(cleanUserId));

    const { data: existing } = hasUuidId
      ? await supabase
          .from('profiles')
          .select('id')
          .or(`id.eq.${cleanUserId},email.eq.${emailLower}`)
          .limit(1)
      : await supabase
          .from('profiles')
          .select('id')
          .ilike('email', emailLower)
          .limit(1);

    if (existing && existing.length > 0) {
      // Never overwrite existing records in public.profiles
      return;
    }

    const safeProfileId = hasUuidId
      ? cleanUserId
      : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : '';
    if (!safeProfileId) return;

    await supabase.from('profiles').insert({
      id: safeProfileId,
      email: emailLower,
      is_active: true,
      deactivated_at: null,
    });
  } catch {
    // Non-blocking for new-user profile bootstrap
  }
}

export async function upsertUserInDb(
  user: AppUser,
  options?: { isNew?: boolean },
): Promise<void> {
  if (!supabase) return;
  try {
    const dbUser = mapAppUserToDbUser(user);
    let payload: Record<string, unknown> = { ...dbUser };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { error } = await supabase.from('app_users').upsert(payload, { onConflict: 'id' });
      if (!error) break;
      const missingCol = extractMissingColumn(error.message, Object.keys(payload));
      if (missingCol) {
        const next = { ...payload };
        delete next[missingCol];
        payload = next;
        continue;
      }
      if (/department|manager_id|phone/i.test(error.message)) {
        const { department: _d, manager_id: _m, phone: _p, ...legacyUser } = payload as Record<string, unknown>;
        payload = legacyUser;
        continue;
      }
      if (payload.status === 'Deactivated' && /status|check constraint/i.test(error.message)) {
        // Legacy app_users check constraint fallback; public.profiles remains source of truth
        payload = { ...payload, status: 'Active' };
        continue;
      }
      break;
    }

    // Only create a profile row for newly invited users; NEVER overwrite existing public.profiles.is_active
    if (options?.isNew) {
      await ensureNewUserProfileExistsInDb(user);
    }
  } catch {
    // Non-blocking fallback
  }
}

export async function updateUserActivationInDb(
  userId: string,
  email: string,
  password?: string,
): Promise<void> {
  if (!supabase) return;
  try {
    const payload: Record<string, unknown> = { status: 'Active' };
    if (password) {
      payload.password = password;
    }
    await supabase
      .from('app_users')
      .update(payload)
      .or(`id.eq.${userId},email.eq.${email.toLowerCase()}`);
  } catch {
    // Non-blocking fallback
  }
}

export async function fetchCategoriesFromDb(): Promise<{
  ok: boolean;
  categories?: ProductCategoryConfig[];
  error?: string;
}> {
  if (!supabase) {
    return { ok: true };
  }
  try {
    let { data, error } = await supabase
      .from('product_categories')
      .select('id,name,product_group,sector_access,restricted_sector,is_active')
      .order('name', { ascending: true });

    if (error && /is_active/i.test(error.message)) {
      const retry = await supabase
        .from('product_categories')
        .select('id,name,product_group,sector_access,restricted_sector')
        .order('name', { ascending: true });
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      return { ok: false, error: error.message };
    }

    return {
      ok: true,
      categories: ((data ?? []) as DbProductCategory[]).map(mapDbCategoryToConfig),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch product categories.',
    };
  }
}

export async function updateCategoryActiveStatusInDb(
  categoryId: string,
  isActive: boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) {
    return { ok: true };
  }
  try {
    const { error } = await supabase
      .from('product_categories')
      .update({ is_active: isActive })
      .eq('id', categoryId);

    if (error) {
      console.error('[updateCategoryActiveStatusInDb] Supabase error:', error);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to update product category status.';
    console.error('[updateCategoryActiveStatusInDb] Unexpected error:', err);
    return { ok: false, error: message };
  }
}

export async function upsertCategoryInDb(cat: ProductCategoryConfig): Promise<void> {
  if (!supabase) return;
  try {
    const dbCat = mapConfigToDbCategory(cat);
    const { error } = await supabase
      .from('product_categories')
      .upsert(dbCat, { onConflict: 'id' });
    if (error && /is_active/i.test(error.message)) {
      const { is_active: _ia, ...legacyCat } = dbCat;
      await supabase
        .from('product_categories')
        .upsert(legacyCat, { onConflict: 'id' });
    }
  } catch {
    // Non-blocking fallback
  }
}

export async function searchCustomersFromDb(query: string): Promise<Customer[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  if (!isSupabaseConfigured || !supabase) {
    const q = trimmed.toLowerCase();
    return INITIAL_CUSTOMERS.filter(
      (c) =>
        c.companyName.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.picEmail.toLowerCase().includes(q),
    ).slice(0, 10);
  }

  try {
    const escaped = trimmed.replace(/[%_,()]/g, '');
    if (!escaped) return [];

    let { data, error } = await supabase
      .from('customers')
      .select('id,company_code,company_name,address,pic_email,top_days')
      .or(`company_name.ilike.%${escaped}%,id.ilike.%${escaped}%,company_code.ilike.%${escaped}%`)
      .order('company_name', { ascending: true })
      .limit(10);

    if (error && /top_days/i.test(error.message)) {
      const retry = await supabase
        .from('customers')
        .select('id,company_code,company_name,address,pic_email')
        .or(`company_name.ilike.%${escaped}%,id.ilike.%${escaped}%,company_code.ilike.%${escaped}%`)
        .order('company_name', { ascending: true })
        .limit(10);
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error || !data) return [];
    return (data as DbCustomer[]).map(mapDbCustomerToCustomer);
  } catch {
    return [];
  }
}

export async function upsertCustomerInDb(customer: Customer): Promise<void> {
  if (!supabase) return;
  try {
    const dbCust = mapCustomerToDbCustomer(customer);
    const { error } = await supabase
      .from('customers')
      .upsert(dbCust, { onConflict: 'id' });
    if (error && /top_days/i.test(error.message)) {
      const { top_days: _td, ...legacyCust } = dbCust;
      await supabase.from('customers').upsert(legacyCust, { onConflict: 'id' });
    }
  } catch {
    // Non-blocking fallback
  }
}

export async function fetchLatestCustomerTopDays(
  customerId: string,
  customerName?: string,
): Promise<number | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const cleanId = customerId.trim();
    if (cleanId) {
      const { data, error } = await supabase
        .from('customers')
        .select('top_days')
        .or(`id.eq.${cleanId},company_code.eq.${cleanId}`)
        .limit(1);
      if (!error && data && data.length > 0 && data[0].top_days !== null && data[0].top_days !== undefined) {
        return Number(data[0].top_days);
      }
    }
    const cleanName = (customerName || '').trim();
    if (cleanName) {
      const { data, error } = await supabase
        .from('customers')
        .select('top_days')
        .ilike('company_name', cleanName)
        .limit(1);
      if (!error && data && data.length > 0 && data[0].top_days !== null && data[0].top_days !== undefined) {
        return Number(data[0].top_days);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function stripLegacyRfqColumns(dbRfq: DbRfq, includeAccepted: boolean): Record<string, unknown> {
  const {
    top_days: _td,
    parent_rfq_id: _pr,
    negotiation_round: _nr,
    revision_number: _rn,
    revision_history: _rh,
    other_cost_idr: _oci,
    other_cost_description: _ocd,
    needs_shipping_calc: _nsc,
    ...rest
  } = dbRfq;
  if (!includeAccepted) {
    const { accepted_at: _a, accepted_by: _b, ...older } = rest;
    return older;
  }
  return rest;
}

function stripLegacyItemColumns(dbItem: DbRfqItem, includeAccepted: boolean): Record<string, unknown> {
  const {
    original_item_name: _oin,
    blibli_sku: _bs,
    sales_notes: _sn,
    previous_quantity: _pq,
    previous_cogs_idr: _pc,
    supplier_cbd: _sc,
    margin_below_minimum: _mbm,
    margin_amount_idr: _ma,
    cof_percent: _cp,
    cof_amount_idr: _ca,
    ...rest
  } = dbItem;
  if (!includeAccepted) {
    const { accepted_at: _a, accepted_by: _b, ...older } = rest;
    return older;
  }
  return rest;
}

async function upsertWithSurgicalColumnFallback(
  table: 'rfqs' | 'rfq_items',
  initialRows: Record<string, unknown>[],
  legacyFallback: (rows: Record<string, unknown>[], includeAccepted: boolean) => Record<string, unknown>[],
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || initialRows.length === 0) return { ok: true };

  let currentRows = initialRows.map((r) => ({ ...r }));
  let lastError = '';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { error } = await supabase.from(table).upsert(currentRows, { onConflict: 'id' });
    if (!error) return { ok: true };

    lastError = error.message;
    const candidateKeys = Object.keys(currentRows[0] ?? {});
    const missingCol = extractMissingColumn(error.message, candidateKeys);
    if (missingCol) {
      currentRows = currentRows.map((row) => {
        const copy = { ...row };
        delete copy[missingCol];
        return copy;
      });
      continue;
    }

    if (/column|schema cache|accepted_at|accepted_by/i.test(error.message)) {
      const retry = await supabase
        .from(table)
        .upsert(legacyFallback(currentRows, true), { onConflict: 'id' });
      if (!retry.error) return { ok: true };
      lastError = retry.error.message;
      if (/accepted_at|accepted_by/i.test(retry.error.message)) {
        const retryOlder = await supabase
          .from(table)
          .upsert(legacyFallback(currentRows, false), { onConflict: 'id' });
        if (!retryOlder.error) return { ok: true };
        lastError = retryOlder.error.message;
      }
    }
    return { ok: false, error: lastError };
  }
  return { ok: false, error: lastError || `Failed to save ${table}` };
}

async function updateExistingRfqWithoutTopDays(
  rfqId: string,
  initialRow: Record<string, unknown>,
): Promise<boolean> {
  if (!supabase) return false;

  let currentRow = { ...initialRow };
  delete currentRow.top_days;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { data, error } = await supabase
      .from('rfqs')
      .update(currentRow)
      .eq('id', rfqId)
      .select('id');

    if (!error) {
      return Array.isArray(data) && data.length > 0;
    }

    const candidateKeys = Object.keys(currentRow);
    const missingCol = extractMissingColumn(error.message, candidateKeys);
    if (missingCol) {
      const next = { ...currentRow };
      delete next[missingCol];
      currentRow = next;
      continue;
    }

    if (/column|schema cache|accepted_at|accepted_by/i.test(error.message)) {
      const legacy = stripLegacyRfqColumns(currentRow as unknown as DbRfq, true);
      const retry = await supabase.from('rfqs').update(legacy).eq('id', rfqId).select('id');
      if (!retry.error) {
        return Array.isArray(retry.data) && retry.data.length > 0;
      }
      if (/accepted_at|accepted_by/i.test(retry.error.message)) {
        const older = stripLegacyRfqColumns(currentRow as unknown as DbRfq, false);
        const retryOlder = await supabase.from('rfqs').update(older).eq('id', rfqId).select('id');
        return !retryOlder.error && Array.isArray(retryOlder.data) && retryOlder.data.length > 0;
      }
    }
    console.error('[supabaseData] updateExistingRfqWithoutTopDays error:', error);
    return false;
  }
  return false;
}

export async function upsertRfqAndItemsInDb(
  rfq: RFQ,
  options?: { includeTopDays?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  if (rfq.revisionNumber != null || (rfq.revisionHistory && rfq.revisionHistory.length > 0)) {
    saveRevisionHistoryCache(
      rfq.id,
      rfq.revisionNumber ?? rfq.negotiationRound ?? 0,
      rfq.revisionHistory ?? [],
    );
  }
  if (!supabase) return { ok: true };
  try {
    if (options?.includeTopDays) {
      const dbRfq = mapRfqToDbRfq(rfq, { includeTopDays: true });
      const rfqRes = await upsertWithSurgicalColumnFallback(
        'rfqs',
        [dbRfq],
        (rows, includeAccepted) =>
          rows.map((r) => stripLegacyRfqColumns(r as unknown as DbRfq, includeAccepted)),
      );
      if (!rfqRes.ok) {
        console.error('[supabaseData] upsertRfqAndItemsInDb rfqs error:', rfqRes.error);
        toast.error(`Failed saving RFQ header: ${rfqRes.error}`);
        return rfqRes;
      }
    } else {
      const updatePayload = mapRfqToDbRfq(rfq, { includeTopDays: false });
      const updatedExisting = await updateExistingRfqWithoutTopDays(rfq.id, updatePayload);
      if (!updatedExisting) {
        const insertPayload = mapRfqToDbRfq(rfq, { includeTopDays: true });
        const rfqRes = await upsertWithSurgicalColumnFallback(
          'rfqs',
          [insertPayload],
          (rows, includeAccepted) =>
            rows.map((r) => stripLegacyRfqColumns(r as unknown as DbRfq, includeAccepted)),
        );
        if (!rfqRes.ok) {
          console.error('[supabaseData] upsertRfqAndItemsInDb rfqs fallback error:', rfqRes.error);
          toast.error(`Failed saving RFQ header: ${rfqRes.error}`);
          return rfqRes;
        }
      }
    }

    const dbItems = rfq.items.map((item) => mapRfqItemToDbItem(rfq.id, item, rfq.topDays));
    if (dbItems.length > 0) {
      const itemsRes = await upsertWithSurgicalColumnFallback(
        'rfq_items',
        dbItems as unknown as Record<string, unknown>[],
        (rows, includeAccepted) =>
          rows.map((i) => stripLegacyItemColumns(i as unknown as DbRfqItem, includeAccepted)),
      );
      if (!itemsRes.ok) {
        console.error('[supabaseData] upsertRfqAndItemsInDb rfq_items error:', itemsRes.error);
        toast.error(`Failed saving RFQ line items: ${itemsRes.error}`);
        return itemsRes;
      }
    }
    // Remove orphaned items if items were dropped
    const { data: existingRows, error: existingErr } = await supabase
      .from('rfq_items')
      .select('id')
      .eq('rfq_id', rfq.id);
    if (existingErr) {
      console.error('[supabaseData] upsertRfqAndItemsInDb fetch existing items error:', existingErr);
    } else if (existingRows && existingRows.length > 0) {
      const keptIds = new Set(rfq.items.map((i) => i.id));
      const toDelete = existingRows
        .map((r: { id: string }) => r.id)
        .filter((id: string) => !keptIds.has(id));
      if (toDelete.length > 0) {
        const { error: delErr } = await supabase.from('rfq_items').delete().in('id', toDelete);
        if (delErr) {
          console.error('[supabaseData] upsertRfqAndItemsInDb delete orphaned items error:', delErr);
        }
      }
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected database error saving RFQ.';
    console.error('[supabaseData] upsertRfqAndItemsInDb exception:', err);
    toast.error(message);
    return { ok: false, error: message };
  }
}

export async function fetchWebhookSettingsWithStatusFromDb(): Promise<{
  ok: boolean;
  settings: TeamsWebhookSettings | null;
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, settings: null };
  }
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('key,value')
      .in('key', WEBHOOK_KEYS);
    if (error) {
      console.error('[supabaseData] fetchWebhookSettingsWithStatusFromDb error:', error);
      return { ok: false, settings: null, error: error.message };
    }
    const settings: TeamsWebhookSettings = { ...EMPTY_WEBHOOK_SETTINGS };
    for (const row of (data ?? []) as Array<{ key: string; value: string }>) {
      if (WEBHOOK_KEYS.includes(row.key as TeamsWebhookKey)) {
        settings[row.key as TeamsWebhookKey] = (row.value || '').trim();
      }
    }
    return { ok: true, settings };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load webhook settings from system_settings.';
    console.error('[supabaseData] fetchWebhookSettingsWithStatusFromDb exception:', err);
    return { ok: false, settings: null, error: message };
  }
}

export async function fetchWebhookSettingsFromDb(): Promise<TeamsWebhookSettings | null> {
  const res = await fetchWebhookSettingsWithStatusFromDb();
  return res.ok ? res.settings : null;
}

export async function saveWebhookSettingsInDb(
  settings: TeamsWebhookSettings,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const now = new Date().toISOString();
    const rowsWithTimestamp = WEBHOOK_KEYS.map((key) => ({
      key,
      value: (settings[key] || '').trim(),
      updated_at: now,
    }));

    let { error } = await supabase
      .from('system_settings')
      .upsert(rowsWithTimestamp, { onConflict: 'key' });

    if (error && /updated_at|column/i.test(error.message)) {
      const rowsWithoutTimestamp = WEBHOOK_KEYS.map((key) => ({
        key,
        value: (settings[key] || '').trim(),
      }));
      const retry = await supabase
        .from('system_settings')
        .upsert(rowsWithoutTimestamp, { onConflict: 'key' });
      error = retry.error;
    }

    if (error && /on_conflict|unique|constraint/i.test(error.message)) {
      for (const key of WEBHOOK_KEYS) {
        const value = (settings[key] || '').trim();
        const { data: existingRows } = await supabase
          .from('system_settings')
          .select('key')
          .eq('key', key)
          .limit(1);
        if (existingRows && existingRows.length > 0) {
          const upd = await supabase
            .from('system_settings')
            .update({ value })
            .eq('key', key);
          if (upd.error) {
            error = upd.error;
            break;
          }
        } else {
          const ins = await supabase
            .from('system_settings')
            .insert({ key, value });
          if (ins.error) {
            error = ins.error;
            break;
          }
        }
        error = null;
      }
    }

    if (error) {
      console.error('[supabaseData] saveWebhookSettingsInDb error:', error);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save webhook settings.';
    console.error('[supabaseData] saveWebhookSettingsInDb exception:', err);
    return {
      ok: false,
      error: message,
    };
  }
}

export async function saveBrandingSettingsInDb(
  settings: BrandingSettings,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const now = new Date().toISOString();
    const rows = BRANDING_KEYS.map((key) => ({
      key,
      value: (settings[key] || '').trim(),
      updated_at: now,
    }));
    const { error } = await supabase
      .from('system_settings')
      .upsert(rows, { onConflict: 'key' });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save branding assets.',
    };
  }
}

// === SEEDER ===
export async function seedDatabaseWithInitialData(params: {
  users: AppUser[];
  categories: ProductCategoryConfig[];
  customers: Customer[];
  rfqs: RFQ[];
}): Promise<{ ok: boolean; users?: AppUser[]; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    // Preserve live deactivation status from public.profiles so seeding never resets deactivated users
    const profilesRes = await fetchProfilesWithStatusFromDb();
    const mergedSeedUsers = profilesRes.ok
      ? mergeProfilesIntoUsers(
          params.users.map((u) => ({
            ...u,
            password: u.password || DEFAULT_USER_PASSWORD,
            status: u.status ?? 'Active',
          })),
          profilesRes.profiles,
        )
      : params.users.map((u) => ({
          ...u,
          password: u.password || DEFAULT_USER_PASSWORD,
          status: u.status ?? 'Active',
        }));

    const dbUsers = mergedSeedUsers.map((u) =>
      mapAppUserToDbUser({
        ...u,
        status: u.status ?? 'Active',
      }),
    );
    const existingCatsRes = await fetchCategoriesFromDb();
    const existingCatMap = new Map(
      (existingCatsRes.categories ?? []).map((c) => [c.id, c.isActive !== false]),
    );
    const dbCats = params.categories.map((cat) =>
      mapConfigToDbCategory({
        ...cat,
        isActive: existingCatMap.has(cat.id) ? existingCatMap.get(cat.id) : cat.isActive !== false,
      }),
    );
    const dbCustomers = params.customers.map(mapCustomerToDbCustomer);
    const dbRfqs = params.rfqs.map((r) => mapRfqToDbRfq(r, { includeTopDays: true }));
    const dbItems = params.rfqs.flatMap((r) =>
      r.items.map((item) => mapRfqItemToDbItem(r.id, item, r.topDays)),
    );

    let { error: uErr } = await supabase
      .from('app_users')
      .upsert(dbUsers, { onConflict: 'id' });
    if (uErr && /department|manager_id|phone/i.test(uErr.message)) {
      const legacyUsers = dbUsers.map(({ department: _d, manager_id: _m, phone: _p, ...rest }) => rest);
      const retry = await supabase.from('app_users').upsert(legacyUsers, { onConflict: 'id' });
      uErr = retry.error;
    }
    if (uErr && /status|check constraint/i.test(uErr.message)) {
      const fallbackUsers = dbUsers.map((u) => ({
        ...u,
        status: u.status === 'Deactivated' ? 'Active' : u.status,
      }));
      const retry = await supabase.from('app_users').upsert(fallbackUsers, { onConflict: 'id' });
      uErr = retry.error;
    }
    if (uErr) return { ok: false, error: uErr.message };

    let { error: cErr } = await supabase
      .from('product_categories')
      .upsert(dbCats, { onConflict: 'id' });
    if (cErr && /is_active/i.test(cErr.message)) {
      const legacyCats = dbCats.map(({ is_active: _ia, ...rest }) => rest);
      const retry = await supabase.from('product_categories').upsert(legacyCats, { onConflict: 'id' });
      cErr = retry.error;
    }
    if (cErr) return { ok: false, error: cErr.message };

    let { error: custErr } = await supabase
      .from('customers')
      .upsert(dbCustomers, { onConflict: 'id' });
    if (custErr && /top_days/i.test(custErr.message)) {
      const legacyCustomers = dbCustomers.map(({ top_days: _td, ...rest }) => rest);
      const retry = await supabase.from('customers').upsert(legacyCustomers, { onConflict: 'id' });
      custErr = retry.error;
    }
    if (custErr) return { ok: false, error: custErr.message };

    let { error: rfqErr } = await supabase
      .from('rfqs')
      .upsert(dbRfqs, { onConflict: 'id' });
    if (rfqErr && /top_days|parent_rfq_id|negotiation_round|other_cost|needs_shipping_calc|column|accepted_at|accepted_by/i.test(rfqErr.message)) {
      const retry = await supabase
        .from('rfqs')
        .upsert(
          dbRfqs.map((r) => stripLegacyRfqColumns(r as unknown as DbRfq, false)),
          { onConflict: 'id' },
        );
      rfqErr = retry.error;
    }
    if (rfqErr) return { ok: false, error: rfqErr.message };

    if (dbItems.length > 0) {
      let { error: itemErr } = await supabase
        .from('rfq_items')
        .upsert(dbItems, { onConflict: 'id' });
      if (itemErr && /original_item_name|blibli_sku|sales_notes|previous_|supplier_cbd|margin_below|margin_amount|cof_|column|accepted_at|accepted_by/i.test(itemErr.message)) {
        const retry = await supabase
          .from('rfq_items')
          .upsert(dbItems.map((i) => stripLegacyItemColumns(i, false)), { onConflict: 'id' });
        itemErr = retry.error;
      }
      if (itemErr) return { ok: false, error: itemErr.message };
    }

    return { ok: true, users: mergedSeedUsers };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to seed initial data.',
    };
  }
}

// === STORAGE UPLOAD (rfq-references bucket with local Data URL fallback) ===
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the selected image file.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadReferenceImage(
  file: File,
  scopePrefix = 'general',
): Promise<{ name: string; url: string; storageBacked: boolean }> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Only PNG, JPEG, or WebP images are supported.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Reference image must be 5 MB or smaller.');
  }

  if (supabase) {
    try {
      const safeScope = scopePrefix.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objectPath = `${safeScope}/${Date.now()}_${safeFileName}`;
      const { error: uploadError } = await supabase.storage
        .from('rfq-references')
        .upload(objectPath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type,
        });

      if (!uploadError) {
        const { data } = supabase.storage.from('rfq-references').getPublicUrl(objectPath);
        if (data?.publicUrl) {
          return {
            name: file.name,
            url: data.publicUrl,
            storageBacked: true,
          };
        }
      }
    } catch {
      // Fall back gracefully to Data URL
    }
  }

  const dataUrl = await readFileAsDataUrl(file);
  return {
    name: file.name,
    url: dataUrl,
    storageBacked: false,
  };
}

// === SUPER ADMIN EMAIL INVITATION (Supabase Auth OTP / Magic Link) ===
export async function sendUserEmailInvite(
  email: string,
): Promise<{ sent: boolean; error?: string }> {
  if (!supabase) {
    return {
      sent: false,
      error: 'Local preview mode: copy the activation link to test password setup.',
    };
  }
  try {
    const redirectTo = `${window.location.origin}/activate-account`;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: redirectTo,
      },
    });
    if (error) {
      return { sent: false, error: error.message };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Unable to send activation email.',
    };
  }
}

// === REALTIME SUBSCRIPTION ===
export function subscribeToDatabaseChanges(onRemoteChange: () => void): () => void {
  const client = supabase;
  if (!client) return () => {};

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const triggerRefresh = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onRemoteChange();
    }, 350);
  };

  const channel = client
    .channel('bfbperjuangan-realtime-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rfqs' },
      triggerRefresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rfq_items' },
      triggerRefresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'app_users' },
      triggerRefresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'profiles' },
      triggerRefresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'product_categories' },
      triggerRefresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'system_settings' },
      triggerRefresh,
    )
    .subscribe();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    void client.removeChannel(channel);
  };
}
