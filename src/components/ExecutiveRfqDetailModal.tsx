import { Clock, Eye, FileDown, Paperclip, X } from 'lucide-react';
import { getCategoriesForUser } from '../data/seedData';
import { AppUser, ProductCategoryConfig, RFQ } from '../types/rfq';
import {
  calculateRfqProjectValue,
  calculateRfqTotalCogs,
  formatCompactTimestamp,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  getEditWindowInfo,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { ReferenceImageLink } from './ReferenceImageModal';
import { RfqSlaBadge, RfqSlaCell } from './RfqSlaBadge';
import { ItemStatusBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface ExecutiveRfqDetailModalProps {
  rfq: RFQ;
  currentUser: AppUser;
  categoryConfigs: ProductCategoryConfig[];
  onClose: () => void;
}

export function ExecutiveRfqDetailModal({
  rfq,
  currentUser,
  categoryConfigs,
  onClose,
}: ExecutiveRfqDetailModalProps) {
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
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs font-semibold text-blue-700">
                {rfq.rfqNumber}
              </span>
              <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium border rounded-md bg-slate-100 text-slate-700 border-slate-300">
                <Eye className="w-3 h-3" />
                <span>Read-Only Executive View</span>
              </span>
              {!isClosed && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium border rounded-md bg-white text-slate-600 border-slate-200">
                  <Clock className="w-3 h-3" />
                  <span>{editWindow.label}</span>
                </span>
              )}
            </div>
            <h2 className="text-lg font-display font-bold text-slate-900 mt-1">{rfq.title}</h2>
            <div className="text-xs text-slate-500 mt-1">
              {rfq.customerName} ({rfq.customerId}) · Sector: {rfq.salesSector} · Created{' '}
              {formatDisplayDate(rfq.createdDate)}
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
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div>
              <div className="text-[11px] font-medium text-slate-500">Customer PIC &amp; TOP</div>
              <div className="text-xs font-mono text-slate-900 mt-0.5 break-all">
                {rfq.customerPicEmail}
              </div>
              <div className="text-xs text-slate-600 mt-1">{rfq.customerAddress}</div>
              <div className="mt-1.5 inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-medium rounded border bg-white text-slate-700 border-slate-200">
                TOP {rfq.topDays ?? 30} Days
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Sales Representative</div>
              <div className="text-xs font-medium text-slate-900 mt-0.5">
                {rfq.salesName} ({rfq.salesSector})
              </div>
              <div className="text-xs font-mono text-slate-500 mt-0.5">{rfq.salesEmail}</div>
              {rfq.parentRfqId && (
                <div className="text-[11px] text-blue-700 mt-1 font-medium">
                  Repeat Order (Parent: {rfq.parentRfqId})
                </div>
              )}
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {scopedCategories ? 'Scoped Project Value' : 'Total Project Value'}
              </div>
              <div className="text-base font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatIdr(totalProjectVal)}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                COGS: {formatIdr(totalCogs)}
              </div>
              {(rfq.otherCostIdr ?? 0) > 0 && (
                <div className="text-[11px] text-slate-600 mt-0.5">
                  Biaya Lain-Lain: {formatIdr(rfq.otherCostIdr || 0)}
                  {rfq.otherCostDescription ? ` (${rfq.otherCostDescription})` : ''}
                </div>
              )}
              {rfq.winLossReason && (
                <div className="text-xs text-slate-600 mt-1">
                  Outcome Note: {rfq.winLossReason}
                </div>
              )}
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500 mb-1">SLA Accept (24h)</div>
              <RfqSlaCell rfq={rfq} scopedCategories={scopedCategories} />
            </div>
            {rfq.referenceImageName && rfq.referenceImageUrl && (
              <div className="md:col-span-4 pt-2 border-t border-slate-200">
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
              <h3 className="text-xs font-display font-semibold text-slate-900">
                Generated Quotation Batches ({rfq.quotations.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {rfq.quotations.map((batch) => (
                  <div
                    key={batch.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-blue-700">
                        {batch.quotationNumber}
                      </span>
                      <span className="text-slate-500 ml-2">
                        · {batch.itemIds.length} item{batch.itemIds.length === 1 ? '' : 's'} ·{' '}
                        {formatCompactTimestamp(batch.createdAt)}
                        {batch.salesAdminName ? ` · Sales Admin: ${batch.salesAdminName}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatIdr(batch.totalIdr)}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadQuotationPdf(rfq, batch)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer"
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
            <h3 className="text-sm font-display font-semibold text-slate-900">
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
                          <span className="font-mono font-semibold text-slate-700">#{idx + 1}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-800">{item.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>PIC: {item.assignedPicName}</span>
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
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md bg-orange-50 text-orange-800 border-orange-200">
                              Qty Modified by Sales - Re-verify Price
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right text-xs font-mono font-semibold text-slate-900 tabular-nums">
                        {item.quantity} unit{item.quantity === 1 ? '' : 's'}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-600">
                        Item Acceptance SLA (24h):
                      </span>
                      <RfqSlaBadge
                        createdAt={rfq.createdAt}
                        acceptedAt={item.acceptedAt}
                        acceptedBy={item.acceptedBy ?? item.assignedPicName}
                      />
                    </div>

                    {item.referenceImageName && item.referenceImageUrl && (
                      <div>
                        <ReferenceImageLink
                          prefix="Reference Image:"
                          imageName={item.referenceImageName}
                          imageUrl={item.referenceImageUrl}
                          contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Unit COGS</span>
                        <span className="font-mono text-slate-900 tabular-nums">
                          {item.isPriced ? formatIdr(item.cogsIdr) : 'Pending'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Selling Price</span>
                        <span className="font-mono font-medium text-slate-900 tabular-nums">
                          {item.sellingPriceIdr ? formatIdr(item.sellingPriceIdr) : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Specs / Weight</span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          {item.isNonPhysical
                            ? 'Non-Physical'
                            : `${item.lengthCm}×${item.widthCm}×${item.heightCm} cm · ${item.weightKg} kg`}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Valid Until</span>
                        <span className="font-mono text-slate-700 tabular-nums">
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
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700"
                          >
                            <Paperclip className="w-3 h-3 text-slate-500" />
                            <span className="font-mono">{att.name}</span>
                            <span className="text-slate-400">({formatFileSize(att.size)})</span>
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
