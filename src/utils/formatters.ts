import { AppUser, ProductCategory, QuotationRequest, RFQ, RfqItem, RfqStatus } from '../types/rfq';

export function formatIdr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID').format(safe);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOffsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getHoursAgoIso(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString();
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return dateObj.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatCompactTimestamp(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SLA_LIMIT_MS = 24 * 60 * 60 * 1000; // 86,400,000 ms (24 hours)

const SLA_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatSlaTimestamp(isoString: string, includeSeconds: boolean = true): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const dd = String(d.getDate()).padStart(2, '0');
  const mmm = SLA_MONTH_NAMES[d.getMonth()];
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return includeSeconds ? `${dd} ${mmm} ${yyyy}, ${hh}:${min}:${ss}` : `${dd} ${mmm} ${yyyy}, ${hh}:${min}`;
}

export function formatSlaDurationHms(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${hh}h ${mm}m ${ss}s`;
}

export function formatSlaDurationJmd(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${hh}j ${mm}m ${ss}d`;
}

export function formatSlaBufferJm(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return `${hh}j ${mm}m`;
}

export type SlaPeriodFilter = 'TODAY' | 'LAST_7_DAYS' | 'THIS_MONTH' | 'ALL_TIME';

export function isTimestampInSlaPeriod(isoString: string, period: SlaPeriodFilter): boolean {
  if (period === 'ALL_TIME') return true;
  const target = new Date(isoString);
  if (Number.isNaN(target.getTime())) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMs = target.getTime();

  if (period === 'TODAY') {
    return targetMs >= startOfToday;
  }
  if (period === 'LAST_7_DAYS') {
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    return targetMs >= sevenDaysAgo;
  }
  // THIS_MONTH
  return target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth();
}

export interface SlaSessionInfo {
  sessionNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  badgeClass: string;
  textClass: string;
  isAccepted: boolean;
  isOverdue: boolean;
  elapsedMs: number;
  remainingMs: number;
  overdueMs: number;
  timeDisplay: string;
}

export function getSlaSessionInfo(
  createdAtIso: string,
  acceptedAtIso?: string | null,
  nowMs: number = Date.now(),
): SlaSessionInfo {
  const createdMs = new Date(createdAtIso).getTime();
  const parsedAccepted = acceptedAtIso ? new Date(acceptedAtIso).getTime() : Number.NaN;
  const isAccepted = Boolean(acceptedAtIso && !Number.isNaN(parsedAccepted));
  const endMs = isAccepted ? parsedAccepted : nowMs;
  const elapsedMs = Number.isNaN(createdMs) ? 0 : Math.max(0, endMs - createdMs);

  const elapsedHours = elapsedMs / (60 * 60 * 1000);
  const isOverdue = elapsedMs >= SLA_LIMIT_MS;
  const remainingMs = Math.max(0, SLA_LIMIT_MS - elapsedMs);
  const overdueMs = Math.max(0, elapsedMs - SLA_LIMIT_MS);

  const timeDisplay = isOverdue
    ? `Overdue (+${formatSlaDurationHms(overdueMs)})`
    : `Sisa: -${formatSlaDurationHms(remainingMs)}`;

  if (elapsedHours < 4) {
    return {
      sessionNumber: 1,
      label: 'Session 1 (0-4h)',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      textClass: 'text-emerald-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }
  if (elapsedHours < 8) {
    return {
      sessionNumber: 2,
      label: 'Session 2 (4-8h)',
      badgeClass: 'bg-teal-100 text-teal-800 border-teal-300',
      textClass: 'text-teal-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }
  if (elapsedHours < 12) {
    return {
      sessionNumber: 3,
      label: 'Session 3 (8-12h)',
      badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
      textClass: 'text-blue-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }
  if (elapsedHours < 16) {
    return {
      sessionNumber: 4,
      label: 'Session 4 (12-16h)',
      badgeClass: 'bg-yellow-100 text-yellow-800 border-yellow-300',
      textClass: 'text-yellow-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }
  if (elapsedHours < 20) {
    return {
      sessionNumber: 5,
      label: 'Session 5 (16-20h)',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
      textClass: 'text-amber-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }
  if (elapsedHours < 24) {
    return {
      sessionNumber: 6,
      label: 'Session 6 (20-24h)',
      badgeClass: 'bg-orange-100 text-orange-800 border-orange-300',
      textClass: 'text-orange-700',
      isAccepted,
      isOverdue: false,
      elapsedMs,
      remainingMs,
      overdueMs: 0,
      timeDisplay,
    };
  }

  return {
    sessionNumber: 7,
    label: 'Overdue (>24h)',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    textClass: 'text-red-700 font-bold',
    isAccepted,
    isOverdue: true,
    elapsedMs,
    remainingMs: 0,
    overdueMs,
    timeDisplay,
  };
}

export interface EditWindowInfo {
  isEditable: boolean;
  isClosed: boolean;
  label: string;
}

export function getEditWindowInfo(
  createdAtIso: string,
  status: RfqStatus,
  nowMs: number = Date.now(),
): EditWindowInfo {
  if (status === 'Win' || status === 'Loss') {
    return {
      isEditable: false,
      isClosed: true,
      label: `Closed (${status})`,
    };
  }

  const createdMs = new Date(createdAtIso).getTime();
  if (Number.isNaN(createdMs)) {
    return {
      isEditable: false,
      isClosed: false,
      label: 'Edit Window Expired (>24h)',
    };
  }

  const deadlineMs = createdMs + 24 * 60 * 60 * 1000;
  const remainingMs = deadlineMs - nowMs;

  if (remainingMs <= 0) {
    return {
      isEditable: false,
      isClosed: false,
      label: 'Edit Window Expired (>24h)',
    };
  }

  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  return {
    isEditable: true,
    isClosed: false,
    label: `Edit Window: ${hours}h ${minutes}m left`,
  };
}

export function generateNextRfqNumber(existingRfqs: RFQ[], dateIso: string = getTodayIsoDate()): string {
  const compactDate = dateIso.replace(/-/g, '');
  const prefix = `RFQ-${compactDate}-`;
  let maxSeq = 0;

  for (const r of existingRfqs) {
    if (r.rfqNumber.startsWith(prefix)) {
      const seqPart = Number.parseInt(r.rfqNumber.slice(prefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxSeq) {
        maxSeq = seqPart;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function generateBatchQuotationNumber(rfqNumber: string, batchNumber: number): string {
  const core = rfqNumber.replace(/^RFQ-/, '');
  return `QUO-${core}-B${batchNumber}`;
}

export function deriveRfqStatusFromItems(
  currentStatus: RfqStatus,
  items: RfqItem[],
  hasQuotations: boolean,
  hasAnyAcceptedPic: boolean = true,
  quotationRequests?: QuotationRequest[],
): RfqStatus {
  if (currentStatus === 'Win' || currentStatus === 'Loss') {
    return currentStatus;
  }

  const hasInProgressReq = quotationRequests?.some((q) => q.status === 'Quotation In Progress');
  if (hasInProgressReq) {
    return 'Quotation In Progress';
  }

  const hasWaitingReq = quotationRequests?.some((q) => q.status === 'Waiting Sales Admin');
  if (hasWaitingReq) {
    return 'Waiting Sales Admin';
  }

  if (currentStatus === 'Re-Negotiation (Product Review)') {
    const anyPendingOrDelayed = items.some(
      (i) => i.pricingStatus === 'Pending Pricing' || i.pricingStatus === 'Unable to Quote / Delayed',
    );
    if (anyPendingOrDelayed) {
      return 'Re-Negotiation (Product Review)';
    }
  }

  const quotedCount = items.filter((i) => i.pricingStatus === 'Quoted').length;
  const pricedCount = items.filter((i) => i.pricingStatus === 'Priced').length;
  const pendingOrDelayedCount = items.filter(
    (i) => i.pricingStatus === 'Pending Pricing' || i.pricingStatus === 'Unable to Quote / Delayed',
  ).length;

  if (hasQuotations || quotedCount > 0) {
    if (quotedCount === items.length && items.length > 0) {
      return currentStatus === 'On-Going Negotiation'
        ? 'On-Going Negotiation'
        : 'Quotation Ready / On-Going Negotiation';
    }
    if (currentStatus === 'Quotation Ready / On-Going Negotiation') {
      return 'Quotation Ready / On-Going Negotiation';
    }
    return 'On-Going Negotiation (Partial)';
  }

  if (pricedCount > 0 && pendingOrDelayedCount > 0) {
    return 'Partially Priced';
  }

  if (pricedCount === items.length && items.length > 0) {
    return 'Priced / On Process';
  }

  if (currentStatus === 'Submitted' && !hasAnyAcceptedPic) {
    return 'Submitted';
  }

  return 'Accepted';
}

export function generateNextCustomerId(existingIds: string[]): string {
  let maxSeq = 0;
  for (const id of existingIds) {
    if (id.startsWith('CUST-')) {
      const num = Number.parseInt(id.slice(5), 10);
      if (!Number.isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  return `CUST-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function calculateVolumetricWeightKg(
  lengthCm: number,
  widthCm: number,
  heightCm: number,
): number {
  const l = Math.max(0, lengthCm || 0);
  const w = Math.max(0, widthCm || 0);
  const h = Math.max(0, heightCm || 0);
  return (l * w * h) / 6000;
}

export function calculateChargeableWeightKg(
  item: Pick<RfqItem, 'quantity' | 'weightKg' | 'lengthCm' | 'widthCm' | 'heightCm'> &
    Partial<Pick<RfqItem, 'isNonPhysical' | 'shippingType'>>,
): number {
  if (item.isNonPhysical || item.shippingType === 'NON_PHYSICAL' || item.shippingType === 'DIRECT_DROPSHIP') {
    return 0;
  }
  const vol = calculateVolumetricWeightKg(item.lengthCm, item.widthCm, item.heightCm);
  const unitChargeable = Math.max(item.weightKg || 0, vol);
  return unitChargeable * (item.quantity || 0);
}

export type CofGroup = 'ALL_PRODUCTS' | 'GADGET' | 'OTOMOTIF_LM_VOUCHER';

export function getCofProductGroup(categoryName: string): CofGroup {
  const norm = (categoryName || '').trim().toLowerCase();
  if (norm.includes('gadget')) {
    return 'GADGET';
  }
  if (
    norm.includes('otomotif') ||
    norm.includes('voucher') ||
    norm.includes('e-money') ||
    norm.includes('emoney') ||
    norm === 'lm' ||
    /\blm\b/.test(norm)
  ) {
    return 'OTOMOTIF_LM_VOUCHER';
  }
  return 'ALL_PRODUCTS';
}

export function calculateCofPercent(topDays: number | undefined, categoryName: string): number {
  const days =
    topDays !== null && topDays !== undefined ? Math.max(0, Number(topDays)) : 0;
  const group = getCofProductGroup(categoryName);

  if (group === 'GADGET') {
    if (days <= 14) return 0.0;
    if (days <= 30) return 0.5;
    if (days <= 45) return 1.0;
    if (days <= 60) return 1.5;
    if (days <= 75) return 2.0;
    if (days <= 90) return 2.5;
    return 4.15;
  }

  if (group === 'OTOMOTIF_LM_VOUCHER') {
    if (days <= 0) return 0.0;
    if (days <= 14) return 0.5;
    if (days <= 30) return 1.0;
    if (days <= 45) return 1.5;
    if (days <= 60) return 2.0;
    if (days <= 75) return 2.5;
    if (days <= 90) return 3.0;
    return 4.65;
  }

  // Group A: All Products (PC, Laptop, Server, Cloud, Electrical, General Industrial, Pupuk, etc.)
  if (days <= 30) return 0.0;
  if (days <= 45) return 0.5;
  if (days <= 60) return 1.0;
  if (days <= 75) return 1.5;
  if (days <= 90) return 2.0;
  return 3.65;
}

export function getMinMarginPercent(categoryName: string): number {
  const norm = (categoryName || '').trim().toLowerCase();
  if (norm.includes('gadget')) return 2;
  if (norm.includes('voucher') || norm.includes('e-money') || norm.includes('emoney')) {
    return 2.91;
  }
  if (norm.includes('otomotif') || norm === 'lm' || /\blm\b/.test(norm)) {
    return 3;
  }
  return 6;
}

export function roundMarginPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Number(val.toFixed(2)));
}

export function stepMarginPercent(current: number, delta: number): number {
  const base = Number.isFinite(current) ? Math.max(0, current) : 0;
  return Math.max(0, Number((base + delta).toFixed(2)));
}

export interface LinePricingBreakdown {
  baseUnitCogs: number;
  itemBaseTotal: number;
  marginPercent: number;
  marginAmount: number;
  cofPercent: number;
  cofAmount: number;
  unitSellingPrice: number;
  itemSellingSubtotal: number;
  shippingCostIdr: number;
  lineTotalWithShipping: number;
}

export function computeLinePricing(params: {
  cogsIdr: number;
  quantity: number;
  marginPercent: number;
  cofPercent: number;
  shippingCostIdr?: number;
}): LinePricingBreakdown {
  const baseUnitCogs = Math.max(0, Number(params.cogsIdr) || 0);
  const qty = Math.max(1, Number(params.quantity) || 1);
  const marginPercent = Number.isFinite(params.marginPercent) ? Math.max(0, params.marginPercent) : 0;
  const cofPercent = Number.isFinite(params.cofPercent) ? Math.max(0, params.cofPercent) : 0;
  const shippingCostIdr = Math.max(0, Math.round(Number(params.shippingCostIdr) || 0));

  const itemBaseTotal = Math.round(baseUnitCogs * qty);
  const marginAmount = Math.round(itemBaseTotal * (marginPercent / 100));
  const cofAmount = Math.round(itemBaseTotal * (cofPercent / 100));
  const itemSellingSubtotal = itemBaseTotal + marginAmount + cofAmount;
  const unitSellingPrice = Math.round(itemSellingSubtotal / qty);
  const lineTotalWithShipping = itemSellingSubtotal + shippingCostIdr;

  return {
    baseUnitCogs,
    itemBaseTotal,
    marginPercent,
    marginAmount,
    cofPercent,
    cofAmount,
    unitSellingPrice,
    itemSellingSubtotal,
    shippingCostIdr,
    lineTotalWithShipping,
  };
}

export function isItemDropshipOrNonPhysical(item: RfqItem): boolean {
  return Boolean(
    item.isNonPhysical ||
      item.isDropship ||
      item.shippingType === 'DIRECT_DROPSHIP' ||
      item.shippingType === 'NON_PHYSICAL',
  );
}

export function rfqNeedsShippingCalculation(items: RfqItem[]): boolean {
  return items.some((item) => !isItemDropshipOrNonPhysical(item) && item.shippingType === 'VIA_WAREHOUSE');
}

export function isItemPricedByProduct(item?: RfqItem | null): boolean {
  if (!item) return false;
  if (
    item.pricingStatus === 'Pending Pricing' ||
    item.pricingStatus === 'Unable to Quote / Delayed'
  ) {
    return false;
  }
  return (
    Number(item.cogsIdr || 0) > 0 ||
    Number(item.sellingPriceIdr || 0) > 0 ||
    Number(item.finalLineTotalIdr || 0) > 0
  );
}

export function isItemPricedForCustomerQuote(
  item?: RfqItem | null,
  unitSellExclPpn?: number,
  lineTotal?: number,
): boolean {
  if (!isItemPricedByProduct(item) || !item) return false;
  const qty = Math.max(1, Number(item.quantity || 1));
  const resolvedUnitSell = Number(unitSellExclPpn ?? item.sellingPriceIdr ?? 0);
  const resolvedLineTotal = Number(
    lineTotal ?? item.finalLineTotalIdr ?? resolvedUnitSell * qty,
  );
  return resolvedUnitSell > 0 && resolvedLineTotal > 0;
}

export function getItemProjectValue(item: RfqItem): number {
  if (item.finalLineTotalIdr && item.finalLineTotalIdr > 0) {
    return item.finalLineTotalIdr;
  }
  const unitVal =
    item.sellingPriceIdr && item.sellingPriceIdr > 0
      ? item.sellingPriceIdr
      : item.cogsIdr || 0;
  return unitVal * (item.quantity || 0) + (item.shippingCostTotalIdr || 0);
}

export function calculateRfqTotalCogs(rfq: RFQ, scopedCategories?: ProductCategory[]): number {
  const items = scopedCategories
    ? rfq.items.filter((i) => scopedCategories.includes(i.category))
    : rfq.items;
  return items.reduce((sum, item) => sum + (item.cogsIdr || 0) * (item.quantity || 0), 0);
}

export function calculateRfqTotalSelling(rfq: RFQ, scopedCategories?: ProductCategory[]): number {
  const items = scopedCategories
    ? rfq.items.filter((i) => scopedCategories.includes(i.category))
    : rfq.items;
  return items.reduce((sum, item) => {
    if (item.finalLineTotalIdr && item.finalLineTotalIdr > 0) {
      return sum + Math.max(0, item.finalLineTotalIdr - (item.shippingCostTotalIdr || 0));
    }
    if (item.sellingPriceIdr && item.sellingPriceIdr > 0) {
      return sum + item.sellingPriceIdr * (item.quantity || 0);
    }
    const marginPct = item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
    const cofPct = calculateCofPercent(rfq.topDays, item.category);
    const breakdown = computeLinePricing({
      cogsIdr: item.cogsIdr || 0,
      quantity: item.quantity || 1,
      marginPercent: marginPct,
      cofPercent: cofPct,
    });
    return sum + breakdown.itemSellingSubtotal;
  }, 0);
}

export function calculateRfqProjectValue(rfq: RFQ, scopedCategories?: ProductCategory[]): number {
  const items = scopedCategories
    ? rfq.items.filter((i) => scopedCategories.includes(i.category))
    : rfq.items;
  return (
    items.reduce((sum, item) => sum + getItemProjectValue(item), 0) +
    (scopedCategories ? 0 : rfq.otherCostIdr || 0)
  );
}

export type ReportPeriod = 'Daily' | 'Weekly' | 'Monthly';

export function isDateInPeriod(isoDate: string, period: ReportPeriod): boolean {
  if (!isoDate) return false;
  const todayStr = getTodayIsoDate();
  if (period === 'Daily') {
    return isoDate === todayStr;
  }

  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((todayMidnight.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));

  if (period === 'Weekly') {
    return diffDays >= 0 && diffDays <= 6;
  }

  return (
    (target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth()) ||
    (diffDays >= 0 && diffDays <= 30)
  );
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ONGOING_RFQ_STATUSES: RfqStatus[] = [
  'Submitted',
  'Accepted',
  'Partially Priced',
  'Priced / On Process',
  'Waiting Sales Admin',
  'Quotation In Progress',
  'Quotation Ready / On-Going Negotiation',
  'On-Going Negotiation (Partial)',
  'On-Going Negotiation',
  'Re-Negotiation (Product Review)',
];

export type UnifiedStatusFilter =
  | 'All'
  | RfqStatus
  | 'ONGOING_ALL'
  | 'READY_GROUP'
  | 'IN_PROGRESS_PIC'
  | 'REVISION';

export const UNIFIED_STATUS_SELECT_OPTIONS: Array<{
  value: UnifiedStatusFilter;
  label: string;
}> = [
  { value: 'All', label: 'All Statuses' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'Waiting Sales Admin', label: 'Waiting Sales Admin' },
  { value: 'Quotation In Progress', label: 'Quotation In Progress' },
  {
    value: 'Quotation Ready / On-Going Negotiation',
    label: 'Quotation Ready / On-Going Negotiation',
  },
  { value: 'On-Going Negotiation', label: 'On-Going Negotiation' },
  { value: 'On-Going Negotiation (Partial)', label: 'On-Going Negotiation (Partial)' },
  { value: 'Re-Negotiation (Product Review)', label: 'Re-Negotiation (Product Review)' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

export function matchesUnifiedStatusFilter(
  rfqStatus: RfqStatus,
  filter: UnifiedStatusFilter,
  hasRevisionRequest?: boolean,
): boolean {
  if (filter === 'All') return true;
  if (filter === 'ONGOING_ALL') return ONGOING_RFQ_STATUSES.includes(rfqStatus);
  if (filter === 'READY_GROUP') {
    return rfqStatus === 'Priced / On Process' || rfqStatus === 'Partially Priced';
  }
  if (filter === 'IN_PROGRESS_PIC') {
    return (
      rfqStatus === 'Accepted' ||
      rfqStatus === 'Partially Priced' ||
      rfqStatus === 'On-Going Negotiation (Partial)' ||
      rfqStatus === 'Re-Negotiation (Product Review)'
    );
  }
  if (filter === 'REVISION') return Boolean(hasRevisionRequest);
  if (filter === 'On-Going Negotiation') {
    return (
      rfqStatus === 'On-Going Negotiation' ||
      rfqStatus === 'On-Going Negotiation (Partial)' ||
      rfqStatus === 'Quotation Ready / On-Going Negotiation'
    );
  }
  return rfqStatus === filter;
}

export function isUserActive(user?: Pick<AppUser, 'isActive' | 'status'> | null): boolean {
  if (!user) return false;
  return user.isActive !== false && user.status !== 'Deactivated';
}

export function findMatchingUser(
  users: AppUser[],
  opts: { id?: string | null; email?: string | null; name?: string | null },
): AppUser | undefined {
  const cleanId = String(opts.id || '').trim();
  const cleanEmail = String(opts.email || '').trim().toLowerCase();
  const cleanName = String(opts.name || '').trim().toLowerCase();

  if (cleanId) {
    const byId = users.find((u) => u.id === cleanId);
    if (byId) return byId;
  }
  if (cleanEmail) {
    const byEmail = users.find((u) => u.email.trim().toLowerCase() === cleanEmail);
    if (byEmail) return byEmail;
  }
  if (cleanName) {
    const baseName = cleanName.replace(/\s*\(inactive\)\s*$/i, '').trim();
    const byName = users.find((u) => u.name.trim().toLowerCase() === baseName);
    if (byName) return byName;
  }
  return undefined;
}

export function isUserDeactivatedByRef(
  users: AppUser[],
  opts: { id?: string | null; email?: string | null; name?: string | null },
): boolean {
  const matched = findMatchingUser(users, opts);
  return Boolean(matched && !isUserActive(matched));
}

export function formatNameWithInactive(
  name: string,
  users: AppUser[],
  opts?: { id?: string | null; email?: string | null },
): string {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '-';
  if (/\(Inactive\)$/i.test(trimmed)) return trimmed;
  const deactivated = isUserDeactivatedByRef(users, {
    id: opts?.id,
    email: opts?.email,
    name: trimmed,
  });
  return deactivated ? `${trimmed} (Inactive)` : trimmed;
}

export function rfqNeedsReassignment(rfq: RFQ, users: AppUser[]): boolean {
  if (!rfq || rfq.status === 'Win' || rfq.status === 'Loss') return false;

  if (
    isUserDeactivatedByRef(users, {
      id: rfq.salesId,
      email: rfq.salesEmail,
      name: rfq.salesName,
    })
  ) {
    return true;
  }

  for (const item of rfq.items || []) {
    if (item.pricingStatus === 'Quoted') continue;
    if (
      item.assignedPicId &&
      isUserDeactivatedByRef(users, { id: item.assignedPicId, name: item.assignedPicName })
    ) {
      return true;
    }
    const picIds = item.assignedPicIds || [];
    if (picIds.some((pid) => isUserDeactivatedByRef(users, { id: pid }))) {
      return true;
    }
  }

  for (const req of rfq.quotationRequests || []) {
    if (req.status === 'Completed') continue;
    if (
      req.assignedSalesAdminId &&
      isUserDeactivatedByRef(users, { id: req.assignedSalesAdminId, name: req.assignedSalesAdminName })
    ) {
      return true;
    }
    if (
      req.claimedBySalesAdminId &&
      isUserDeactivatedByRef(users, { id: req.claimedBySalesAdminId, name: req.claimedBySalesAdminName })
    ) {
      return true;
    }
  }

  return false;
}


