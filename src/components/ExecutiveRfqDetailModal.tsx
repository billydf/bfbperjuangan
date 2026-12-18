import { AlertTriangle, Clock, Eye, FileDown, Paperclip, X } from 'lucide-react';
import { getCategoriesForUser, INITIAL_CUSTOMERS } from '../data/seedData';
import { AppUser, Customer, ProductCategoryConfig, RFQ } from '../types/rfq';
import {
  calculateRfqProjectValue,
  calculateRfqTotalCogs,
  formatCompactTimestamp,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  formatNameWithInactive,
  getEditWindowInfo,
  rfqNeedsReassignment,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ItemStatusBadge, RevisionBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface ExecutiveRfqDetailModalProps {
  rfq: RFQ;
  currentUser: AppUser;
  users?: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  customers?: Customer[];
  onClose: () => void;
}

export function ExecutiveRfqDetailModal({
  rfq,
  currentUser,
  users = [],
  categoryConfigs,
  customers = INITIAL_CUSTOMERS,
  onClose,
}: ExecutiveRfqDetailModalProps) {
  const matchedCustomer = customers.find(
    (c) =>
      c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
      c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
  );
  const effectiveTopDays =
    rfq.topDays !== null && rfq.topDays !== undefined
      ? Number(rfq.topDays)
      : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
      ? Number(matchedCustomer.topDays)
      : 0;
  const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';
  const editWindow = getEditWindowInfo(rfq.createdAt, rfq.status);
  const scopedCategories =
    currentUser.role === 'PRODUCT_MANAGER' || currentUser.role === 'VP_PRODUCT'
      ? getCategoriesForUser(currentUser, categoryConfigs)
      : undefined;

  const totalCogs = calculateRfqTotalCogs(rfq, scopedCategories);
  const totalProjectVal = calculateRfqProjectValue(rfq, scopedCategories);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
      <div className="bg-white w-full max-w-4xl h-full flex flex-col border-l border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                {rfq.rfqNumber}
              </span>
              <RevisionBadge
                revisionNumber={rfq.revisionNumber ?? rfq.negotiationRound}
              />
              <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
              {rfqNeedsReassignment(rfq, users) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full bg-amber-50 text-amber-800 border-amber-300 whitespace-nowrap">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>Needs Reassignment</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full bg-slate-100 text-slate-700 border-slate-300 whitespace-nowrap">
                <Eye className="w-3 h-3" />
                <span>Read-Only Executive View</span>
              </span>
              {!isClosed && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full bg-white text-slate-600 border-slate-200 whitespace-nowrap">
                  <Clock className="w-3 h-3" />
                  <span>{editWindow.label}</span>
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1 break-words">{rfq.title}</h2>
            <div className="text-xs text-slate-500 mt-1">
              {rfq.customerName} (<span className="font-mono">{rfq.customerId}</span>) · Sector:{' '}
              {rfq.salesSector} · Created {formatDisplayDate(rfq.createdDate)}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail view"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">Customer PIC &amp; TOP</div>
              <div
                className="text-sm font-medium text-slate-900 mt-0.5 truncate"
                title={rfq.customerPicEmail}
              >
                {rfq.customerPicEmail}
              </div>
              <div className="text-xs text-slate-600 mt-1 break-words">{rfq.customerAddress}</div>
              <div className="mt-1.5 inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border bg-white text-slate-700 border-slate-200">
                TOP {effectiveTopDays} Days
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">Sales Representative</div>
              <div className="text-sm font-medium text-slate-900 mt-0.5 break-words">
                {formatNameWithInactive(rfq.salesName, users, {
                  id: rfq.salesId,
                  email: rfq.salesEmail,
                })}{' '}
                ({rfq.salesSector})
              </div>
              <div
                className="text-xs text-slate-500 mt-0.5 break-all"
                title={rfq.salesEmail}
              >
                {rfq.salesEmail}
              </div>
              {rfq.parentRfqId && (
                <div className="text-xs text-blue-700 mt-1 font-medium">
                  Repeat Order (Parent: <span className="font-mono">{rfq.parentRfqId}</span>)
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">
                {scopedCategories ? 'Scoped Project Value' : 'Total Project Value'}
              </div>
              <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatIdr(totalProjectVal)}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                COGS: {formatIdr(totalCogs)}
              </div>
              {(rfq.otherCostIdr ?? 0) > 0 && (
                <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                  Biaya Lain-Lain: {formatIdr(rfq.otherCostIdr || 0)}
                  {rfq.otherCostDescription ? ` (${rfq.otherCostDescription})` : ''}
                </div>
              )}
              {rfq.winLossReason && (
                <div className="text-xs text-slate-600 mt-1 break-words">
                  Outcome Note: {rfq.winLossReason}
                </div>
              )}
            </div>
            {rfq.referenceImageName && rfq.referenceImageUrl && (
              <div className="sm:col-span-2 pt-2 border-t border-slate-200 min-w-0">
                <ReferenceImageLink
                  prefix="RFQ Reference Image:"
                  imageName={rfq.referenceImageName}
                  imageUrl={rfq.referenceImageUrl}
                  contextLabel={`${rfq.rfqNumber} · ${rfq.title}`}
                />
              </div>
            )}
          </div>

          {rfq.quotations.length > 0 && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-white">
              <h3 className="text-base font-semibold text-slate-800">
                Generated Quotation Batches ({rfq.quotations.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {rfq.quotations.map((batch) => (
                  <div
                    key={batch.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 text-xs"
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
                      <span className="text-slate-500 tabular-nums">
                        · {batch.itemIds.length} item{batch.itemIds.length === 1 ? '' : 's'} ·{' '}
                        {formatCompactTimestamp(batch.createdAt)}
                        {batch.salesAdminName
                          ? ` · Sales Admin: ${formatNameWithInactive(batch.salesAdminName, users, {
                              id: batch.salesAdminId,
                            })}`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatIdr(batch.totalIdr)}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadQuotationPdf(rfq, batch, [], customers)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        <FileDown className="w-3 h-3" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h3 className="text-base font-semibold text-slate-800">
              Line Items Breakdown ({rfq.items.length})
            </h3>
            <div className="space-y-3">
              {rfq.items.map((item, idx) => {
                const inScope = !scopedCategories || scopedCategories.includes(item.category);
                return (
                  <div
                    key={item.id}
                    className={`border rounded-xl p-4 space-y-2.5 ${
                      inScope ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50/60 opacity-75'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-700 tabular-nums">#{idx + 1}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-800">{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            PIC:{' '}
                            {formatNameWithInactive(item.assignedPicName, users, {
                              id: item.assignedPicId,
                            })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Est. Quote: {formatDisplayDate(item.estimatedQuotationDate)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                          <ItemStatusBadge
                            status={item.pricingStatus}
                            quotedBatchNumber={item.quotedBatchNumber}
                          />
                          {(item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted') && (
                            <ShippingTypeBadge
                              shippingType={item.shippingType}
                              isNonPhysical={item.isNonPhysical}
                            />
                          )}
                          {item.qtyModifiedReverify && (
                            <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-full bg-orange-50 text-orange-800 border-orange-200">
                              Qty Modified by Sales - Re-verify Price
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right text-sm font-medium text-slate-900 tabular-nums shrink-0">
                        {item.quantity} unit{item.quantity === 1 ? '' : 's'}
                      </div>
                    </div>

                    {item.referenceImageName && item.referenceImageUrl && (
                      <div className="min-w-0">
                        <ReferenceImageLink
                          prefix="Reference Image:"
                          imageName={item.referenceImageName}
                          imageUrl={item.referenceImageUrl}
                          contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2.5 border-t border-slate-100 text-sm">
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Unit COGS</span>
                        <span className="font-medium text-slate-900 tabular-nums">
                          {item.isPriced ? formatIdr(item.cogsIdr) : 'Pending'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Selling Price</span>
                        <span className="font-medium text-slate-900 tabular-nums">
                          {item.sellingPriceIdr ? formatIdr(item.sellingPriceIdr) : '-'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Specs / Weight</span>
                        <span className="text-slate-700 tabular-nums">
                          {item.isNonPhysical
                            ? 'Non-Physical'
                            : `${item.lengthCm}×${item.widthCm}×${item.heightCm} cm · ${item.weightKg} kg`}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-slate-500 block">Valid Until</span>
                        <span className="text-slate-700 tabular-nums">
                          {item.priceValidUntil ? formatDisplayDate(item.priceValidUntil) : '-'}
                        </span>
                      </div>
                    </div>

                    {item.productNotes && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700">
                        <span className="font-medium text-slate-900">Product Notes: </span>
                        {item.productNotes}
                      </div>
                    )}

                    {item.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {item.attachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 max-w-full min-w-0"
                          >
                            <Paperclip className="w-3 h-3 text-slate-500 shrink-0" />
                            <span className="truncate">{att.name}</span>
                            <span className="text-slate-400 shrink-0">({formatFileSize(att.size)})</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            Executive Read-Only View — editing and pricing actions are restricted to assigned Sales & Product PICs.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
