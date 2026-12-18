export type ProductCategory = string;

export type SalesSector = string;

export type ProductGroup = 'HICE' | 'General Industrial';

export type SectorAccessMode = 'NON_PUPUK' | 'RESTRICTED_SECTOR';

export type ShippingType = 'DIRECT_DROPSHIP' | 'VIA_WAREHOUSE' | 'NON_PHYSICAL';

export interface ProductCategoryConfig {
  id: string;
  name: ProductCategory;
  productGroup: ProductGroup;
  sectorAccess: SectorAccessMode;
  restrictedSector?: SalesSector;
  isActive?: boolean;
}

export type UserRole =
  | 'SALES'
  | 'SALES_ADMIN'
  | 'PRODUCT_PIC'
  | 'SALES_MANAGER'
  | 'VP_SALES'
  | 'PRODUCT_MANAGER'
  | 'VP_PRODUCT'
  | 'B2B_HEAD'
  | 'SUPER_ADMIN';

export type ItemPricingStatus =
  | 'Pending Pricing'
  | 'Priced'
  | 'Unable to Quote / Delayed'
  | 'Quoted';

export type RfqStatus =
  | 'Submitted'
  | 'Accepted'
  | 'Partially Priced'
  | 'Priced / On Process'
  | 'Waiting Sales Admin'
  | 'Quotation In Progress'
  | 'Quotation Ready / On-Going Negotiation'
  | 'On-Going Negotiation (Partial)'
  | 'On-Going Negotiation'
  | 'Re-Negotiation (Product Review)'
  | 'Win'
  | 'Loss';

export type UserStatus = 'Active' | 'Pending Activation' | 'Deactivated';

export interface AppUser {
  id: string;
  profileId?: string;
  name: string;
  email: string;
  phone?: string;
  password?: string;
  role: UserRole;
  title: string;
  status?: UserStatus;
  isActive?: boolean;
  deactivatedAt?: string | null;
  // Sales hierarchy
  sector?: SalesSector;
  sectors?: SalesSector[];
  // Hierarchy & organization mapping
  department?: string;
  managerId?: string;
  // Product hierarchy (multi-category support for Product PICs)
  assignedCategories?: ProductCategory[];
  productGroup?: ProductGroup;
  productGroups?: ProductGroup[];
}

export type TeamsWebhookKey =
  | 'webhook_hice'
  | 'webhook_genind'
  | 'webhook_sales_admin'
  | 'webhook_sales'
  | 'webhook_global';

export interface TeamsWebhookSettings {
  webhook_hice: string;
  webhook_genind: string;
  webhook_sales_admin: string;
  webhook_sales: string;
  webhook_global: string;
}

export type BrandingSettingKey =
  | 'branding_logo_left'
  | 'branding_logo_right'
  | 'branding_footer_banner';

export interface BrandingSettings {
  branding_logo_left: string;
  branding_logo_right: string;
  branding_footer_banner: string;
}

export interface Customer {
  id: string; // e.g., CUST-001
  companyName: string;
  address: string;
  picEmail: string;
  topDays?: number; // Terms of Payment in days (0, 14, 30, 45, 60, 75, 90, 120)
}

export interface RfqAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  dataUrl?: string;
}

export interface RfqItem {
  id: string;
  category: ProductCategory;
  assignedPicId: string;
  assignedPicName: string;
  assignedPicIds?: string[];
  assignedPicNames?: string[];
  title: string;
  originalItemName?: string;
  blibliSku?: string;
  salesNotes?: string;
  quantity: number;
  previousQuantity?: number;
  estimatedQuotationDate: string;

  // Item-level pricing workflow status
  pricingStatus: ItemPricingStatus;
  acceptedAt?: string;
  acceptedBy?: string;
  delayedReason?: string;
  quotedBatchNumber?: string; // e.g., QUO-20261212-005-B1
  qtyModifiedReverify?: boolean;

  // Product PIC pricing fields
  cogsIdr: number;
  previousCogsIdr?: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  dgLevel?: DgLevel;
  hasMultipleLocations?: boolean;
  shipmentSplits?: RfqShipmentSplit[];
  isNonPhysical: boolean;
  isDropship?: boolean;
  supplierCbd?: boolean;
  shippingType?: ShippingType;
  priceValidUntil: string;
  productNotes: string;
  attachments: RfqAttachment[];
  isPriced: boolean;
  pricedByPicName?: string;
  referenceImageName?: string;
  referenceImageUrl?: string;

  // Sales quotation handoff & Sales Admin calculation fields
  requestedMarginPercent?: number;
  marginBelowMinimum?: boolean;
  targetMarginAmountIdr?: number;
  cofPercent?: number;
  cofAmountIdr?: number;
  marginAmountIdr?: number;
  salesAdminRequestNote?: string;
  shippingRatePerKgIdr?: number;
  shippingManualOverride?: boolean;
  chargeableWeightKg?: number;
  shippingCostTotalIdr?: number;
  shipping_cost?: number;
  finalLineTotalIdr?: number;

  // Sales quotation & negotiation fields
  sellingPriceIdr?: number;
  markupPercent?: number;
  revisionRequested: boolean;
  revisionNote: string;
}

export interface QuotationRequestItemConfig {
  itemId: string;
  requestedMarginPercent: number;
  targetMarginAmountIdr: number;
  salesNote: string;
}

export interface QuotationRequest {
  id: string;
  rfqId: string;
  quotationNumber: string; // e.g., QUO-20261212-005-B1
  batchNumber: number;
  assignmentMode: 'DIRECT' | 'BROADCAST';
  assignedSalesAdminId?: string;
  assignedSalesAdminName?: string;
  claimedBySalesAdminId?: string;
  claimedBySalesAdminName?: string;
  status: 'Waiting Sales Admin' | 'Quotation In Progress' | 'Completed';
  createdAt: string;
  acceptedAt?: string;
  completedAt?: string;
  requestedBySalesId: string;
  requestedBySalesName: string;
  itemIds: string[];
  itemConfigs: QuotationRequestItemConfig[];
  includeTaxPpn: boolean;
  needsShippingCalc?: boolean;
  otherCostIdr?: number;
  otherCostDescription?: string;
}

export interface QuotationBatch {
  id: string;
  quotationNumber: string; // QUO-YYYYMMDD-XXX-B1
  batchNumber: number;
  createdAt: string;
  validUntil?: string;
  includeTaxPpn: boolean;
  ppnRate?: number;
  itemIds: string[];
  subtotalIdr: number;
  shippingTotalIdr?: number;
  otherCostIdr?: number;
  otherCostDescription?: string;
  cofTotalIdr?: number;
  marginTotalIdr?: number;
  ppnIdr: number;
  totalIdr: number;
  subtotal_excl_ppn?: number;
  ppn_rate?: number;
  ppn_amount?: number;
  grand_total_incl_ppn?: number;
  salesAdminId?: string;
  salesAdminName?: string;
  salesAdminEmail?: string;
  requestId?: string;
  revisionNumber?: number;
}

export interface RfqRevisionChangeItem {
  itemId: string;
  itemTitle: string;
  oldQty?: number;
  newQty?: number;
  oldCogsIdr?: number;
  newCogsIdr?: number;
  oldMarginPct?: number;
  newMarginPct?: number;
  flagged?: boolean;
  itemNote?: string;
}

export interface RfqRevisionHistoryEntry {
  id: string;
  revisionNumber: number;
  revisionLabel: string;
  timestamp: string;
  requestedById: string;
  requestedByName: string;
  requestedByEmail?: string;
  quotationNumber?: string;
  changes: RfqRevisionChangeItem[];
  note: string;
}

export interface RFQ {
  id: string;
  rfqNumber: string; // RFQ-YYYYMMDD-XXX
  title: string;
  createdDate: string; // YYYY-MM-DD
  createdAt: string; // ISO timestamp for 24h edit window
  updatedAt: string; // ISO string
  salesId: string;
  salesName: string;
  salesEmail: string;
  salesSector: SalesSector;
  customerId: string;
  customerName: string;
  customerAddress: string;
  customerPicEmail: string;
  topDays?: number;
  parentRfqId?: string;
  negotiationRound?: number;
  revisionNumber?: number;
  revisionHistory?: RfqRevisionHistoryEntry[];
  otherCostIdr?: number;
  otherCostDescription?: string;
  needsShippingCalc?: boolean;
  status: RfqStatus;
  hasRevisionRequest: boolean;
  revisionSummary?: string;
  acceptedAt?: string;
  acceptedBy?: string;
  acceptedByPicIds: string[];
  winLossReason?: string;
  quotationGeneratedAt?: string;
  includeTaxPpn?: boolean;
  quotationRequests?: QuotationRequest[];
  quotations: QuotationBatch[];
  assignedSalesAdminId?: string | null;
  costCalcStatus?: CostCalcStatus;
  assignedAt?: string | null;
  costCompletedAt?: string | null;
  referenceImageName?: string;
  referenceImageUrl?: string;
  items: RfqItem[];
}

export interface AppNotification {
  id: string;
  recipientUserId: string;
  rfqId: string;
  rfqNumber: string;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  type:
    | 'new_rfq'
    | 'accepted'
    | 'priced'
    | 'revision'
    | 'renegotiation'
    | 'outcome'
    | 'edited'
    | 'quotation_request'
    | 'quotation_claimed'
    | 'quotation_ready';
}

// === Multi-Location RFQ, 3-Role Separation & Shared-Pool Workload Types ===

export type CostCalcStatus = 'UNASSIGNED' | 'IN_PROGRESS' | 'COMPLETED';
export type SkuCalcStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';
export type PricingMode = 'BLENDED' | 'ITEMIZED';
export type FulfillmentMethod = 'DROPSHIP' | 'WAREHOUSE';
export type DgLevel = 0 | 1 | 2;

export interface SkuCatalogEntry {
  sku_code: string;
  item_name: string;
  category?: string;
  uom?: string;
  default_weight_kg?: number;
  default_length_cm?: number;
  default_width_cm?: number;
  default_height_cm?: number;
  dg_level?: DgLevel;
}

export interface RfqSkuItem {
  id: string;
  rfq_id: string;
  sku_code: string;
  item_name: string;
  total_qty: number; // Auto-summed across rfq_shipment_splits
  actual_weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  dg_level: DgLevel;
  unit_cogs: number;
  target_margin_pct: number;
  include_ppn: boolean;
  pricing_mode: PricingMode;
  assigned_sales_admin_id: string | null;
  calc_status: SkuCalcStatus;
  created_at?: string;
  updated_at?: string;
}

export interface RfqShipmentSplit {
  id: string;
  rfq_sku_item_id: string;
  rfq_id: string;
  destination_province: string;
  destination_city: string;
  postal_code: string;
  delivery_address: string;
  split_qty: number;
  fulfillment_method: FulfillmentMethod;
  courier_service: string | null;
  base_rate_per_kg: number;
  min_weight_kg?: number;
  min_charge?: number | null;
  corporate_discount_pct: number;
  use_insurance: boolean;
  wooden_packing: boolean;
  require_physical_pod: boolean;
  net_logistics_cost: number;
  final_selling_price_unit: number;
  final_selling_price_total: number;
  created_at?: string;
}

export interface MultiLocationRfqHeader {
  id: string;
  rfq_number: string;
  title: string;
  customer_name: string;
  sales_id: string;
  sales_name: string;
  assigned_sales_admin_id: string | null;
  cost_calc_status: CostCalcStatus;
  assigned_at: string | null;
  cost_completed_at: string | null;
  top_days: number;
  created_at: string;
}

export interface SalesAdminWorkloadRow {
  sales_admin_id: string;
  sales_admin_name: string;
  sales_admin_email: string;
  active_rfq_count: number;
  active_sku_load: number;
  active_shipment_points: number;
  active_warehouse_qty: number;
  completed_sku_count: number;
}

// Strictly sanitized projection for Sales role (no unit_cogs, discounts, net_logistics_cost, or margin %)
export interface CustomerQuoteLine {
  split_id: string;
  rfq_id: string;
  rfq_sku_item_id: string;
  sku_code: string;
  item_name: string;
  destination_province: string;
  destination_city: string;
  postal_code: string;
  delivery_address: string;
  split_qty: number;
  fulfillment_method: FulfillmentMethod;
  courier_service: string | null;
  pricing_mode: PricingMode;
  include_ppn: boolean;
  final_selling_price_unit: number;
  final_selling_price_total: number;
  calc_status: SkuCalcStatus;
}

export interface ShippingRateLookupRow {
  courier_service: string;
  origin_city: string;
  destination_city: string;
  postal_code?: string | null;
  rate_per_kg: number;
  min_weight_kg: number;
  min_charge: number | null;
  corporate_discount_pct: number;
  source_table: 'shipping_rates_postalcode' | 'shipping_rates_city' | 'preset_fallback';
}

