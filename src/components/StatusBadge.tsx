import { ItemPricingStatus, RfqStatus, ShippingType } from '../types/rfq';

export type AnyStatusBadge = RfqStatus | 'Completed';

interface StatusBadgeProps {
  status: AnyStatusBadge;
  hasRevisionRequest?: boolean;
}

const STATUS_STYLES: Record<AnyStatusBadge, string> = {
  Submitted: 'bg-slate-100 text-slate-700 border-slate-300',
  Accepted: 'bg-blue-50 text-blue-700 border-blue-200',
  'Partially Priced': 'bg-sky-50 text-sky-800 border-sky-300',
  'Priced / On Process': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Waiting Sales Admin': 'bg-violet-50 text-violet-800 border-violet-300',
  'Quotation In Progress': 'bg-cyan-50 text-cyan-800 border-cyan-300',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Quotation Ready / On-Going Negotiation': 'bg-amber-50 text-amber-800 border-amber-300',
  'On-Going Negotiation (Partial)': 'bg-amber-50 text-amber-800 border-amber-300',
  'On-Going Negotiation': 'bg-amber-50 text-amber-800 border-amber-200',
  'Re-Negotiation (Product Review)': 'bg-orange-50 text-orange-800 border-orange-300',
  Win: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Loss: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function StatusBadge({ status, hasRevisionRequest }: StatusBadgeProps) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap ${STATUS_STYLES[status]}`}
      >
        {status}
      </span>
      {hasRevisionRequest && (
        <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap bg-orange-50 text-orange-800 border-orange-200">
          Revision Requested
        </span>
      )}
    </span>
  );
}

export function RevisionBadge({
  revisionNumber,
  compact = false,
}: {
  revisionNumber?: number | null;
  compact?: boolean;
}) {
  const rev = Number(revisionNumber ?? 0);
  if (!Number.isFinite(rev) || rev <= 0) return null;
  return (
    <span
      className={`inline-flex items-center font-mono font-semibold border rounded-full whitespace-nowrap bg-orange-50 text-orange-800 border-orange-300 tabular-nums ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
      }`}
    >
      Rev {rev}
    </span>
  );
}

const ITEM_STATUS_STYLES: Record<ItemPricingStatus, string> = {
  'Pending Pricing': 'bg-slate-100 text-slate-700 border-slate-300',
  Priced: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Unable to Quote / Delayed': 'bg-rose-50 text-rose-700 border-rose-200',
  Quoted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

interface ItemStatusBadgeProps {
  status: ItemPricingStatus;
  quotedBatchNumber?: string;
}

export function ItemStatusBadge({ status, quotedBatchNumber }: ItemStatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap ${ITEM_STATUS_STYLES[status]}`}
    >
      {status === 'Quoted' && quotedBatchNumber ? `Quoted (${quotedBatchNumber})` : status}
    </span>
  );
}

export function ShippingTypeBadge({
  shippingType,
  isNonPhysical,
}: {
  shippingType?: ShippingType;
  isNonPhysical?: boolean;
}) {
  const effective: ShippingType = isNonPhysical
    ? 'NON_PHYSICAL'
    : shippingType ?? 'VIA_WAREHOUSE';

  if (effective === 'NON_PHYSICAL') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-slate-100 text-slate-700 border-slate-300 whitespace-nowrap">
        Non-Physical (No Shipping)
      </span>
    );
  }
  if (effective === 'DIRECT_DROPSHIP') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-emerald-50 text-emerald-800 border-emerald-200 whitespace-nowrap">
        Direct Dropship (Included)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-sky-50 text-sky-800 border-sky-200 whitespace-nowrap">
      Via Warehouse (Shipping Calc)
    </span>
  );
}
