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

export type UserStatus = 'Active' | 'Pending Activation';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  password?: string;
  role: UserRole;
  title: string;
  status?: UserStatus;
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
