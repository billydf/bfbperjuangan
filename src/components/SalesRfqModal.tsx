import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  Paperclip,
  Send,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AppUser,
  ProductCategoryConfig,
  QuotationBatch,
  QuotationRequestItemConfig,
  RFQ,
  RfqAttachment,
  RfqItem,
} from '../types/rfq';
import {
  calculateRfqTotalCogs,
  formatCompactTimestamp,
  formatDisplayDate,
  formatFileSize,
  formatIdr,
  getEditWindowInfo,
} from '../utils/formatters';
import { downloadQuotationPdf } from '../utils/pdfGenerator';
import { QuotationPreviewModal } from './QuotationPreviewModal';
import { ReferenceImageLink } from './ReferenceImageModal';
import { RfqSlaBadge, RfqSlaCell } from './RfqSlaBadge';
import { SalesEditRfqModal } from './SalesEditRfqModal';
import { SalesRequestQuotationModal } from './SalesRequestQuotationModal';
import { ItemStatusBadge, ShippingTypeBadge, StatusBadge } from './StatusBadge';

interface SalesRfqModalProps {
  rfq: RFQ;
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  onClose: () => void;
  onSaveEditedRfq: (
    rfqId: string,
    updatedTitle: string,
    nextItems: RfqItem[],
    headerRefImage?: { referenceImageName?: string; referenceImageUrl?: string },
  ) => void;
  onSubmitQuotationRequest: (payload: {
    rfqId: string;
    selectedItemIds: string[];
    itemConfigs: QuotationRequestItemConfig[];
    assignmentMode: 'DIRECT' | 'BROADCAST';
    assignedSalesAdminId?: string;
    includeTaxPpn: boolean;
    quotationNumber: string;
    batchNumber: number;
  }) => void;
  onGenerateBatchQuotation: (
    rfqId: string,
    selectedItemIds: string[],
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    quotationNumber: string,
    batchNumber: number,
  ) => void;
  onUpdateExistingBatch: (
    rfqId: string,
    batchId: string,
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
  ) => void;
  onDropUnquotedItems: (rfqId: string) => void;
  onSendRevisionToProduct: (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionSummary: string,
  ) => void;
  onMarkOutcome: (rfqId: string, outcome: 'Win' | 'Loss', reason: string) => void;
}

export function SalesRfqModal({
  rfq,
  users,
  categoryConfigs,
  onClose,
  onSaveEditedRfq,
  onSubmitQuotationRequest,
  onGenerateBatchQuotation,
  onUpdateExistingBatch,
  onDropUnquotedItems,
  onSendRevisionToProduct,
  onMarkOutcome,
}: SalesRfqModalProps) {
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [showBuilderModal, setShowBuilderModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [activeBatchToView, setActiveBatchToView] = useState<QuotationBatch | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Revision state
  const [editableItems, setEditableItems] = useState<RfqItem[]>(() =>
    rfq.items.map((item) => ({ ...item })),
  );
  const [revisionSummary, setRevisionSummary] = useState(rfq.revisionSummary ?? '');
  const [revisionError, setRevisionError] = useState('');

  // Win / Loss state
  const [outcomeMode, setOutcomeMode] = useState<'Win' | 'Loss' | null>(null);
  const [outcomeReason, setOutcomeReason] = useState(rfq.winLossReason ?? '');

  const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';
  const editWindow = getEditWindowInfo(rfq.createdAt, rfq.status, nowMs);
  const activeRequests = (rfq.quotationRequests ?? []).filter((q) => q.status !== 'Completed');
  const activeRequestedItemIds = new Set(activeRequests.flatMap((q) => q.itemIds));
  const hasReadyUnquotedItem = rfq.items.some(
    (i) => i.pricingStatus === 'Priced' && !activeRequestedItemIds.has(i.id),
  );
  const hasUnquotedItems = rfq.items.some((i) => i.pricingStatus !== 'Quoted');
  const hasQuotedItems = rfq.items.some((i) => i.pricingStatus === 'Quoted');
  const isNegotiationPhase =
    rfq.status === 'Quotation Ready / On-Going Negotiation' ||
    rfq.status === 'On-Going Negotiation' ||
    rfq.status === 'On-Going Negotiation (Partial)';

  const latestBatch =
    rfq.quotations.length > 0 ? rfq.quotations[rfq.quotations.length - 1] : null;
  const totalCogs = calculateRfqTotalCogs(rfq);

  const handleToggleItemRevision = (itemId: string, checked: boolean) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, revisionRequested: checked } : i)),
    );
  };

  const handleItemQtyChange = (itemId: string, qty: number) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, quantity: Math.max(1, qty || 1) } : i)),
    );
  };

  const handleItemRevisionNote = (itemId: string, note: string) => {
    setEditableItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, revisionNote: note } : i)),
    );
  };

  const handleOpenRequestQuotation = () => {
    setShowRequestModal(true);
  };

  const handleOpenExistingBatch = (batch: QuotationBatch) => {
    setActiveBatchToView(batch);
    setShowBuilderModal(true);
  };

  const handleSubmitRevision = () => {
    setRevisionError('');
    const flaggedCount = editableItems.filter((i) => i.revisionRequested).length;
    if (flaggedCount === 0 && !revisionSummary.trim()) {
      setRevisionError(
        'Please check at least one line item for revision or enter a revision summary note.',
      );
      return;
    }
    onSendRevisionToProduct(rfq.id, editableItems, revisionSummary.trim());
    onClose();
  };

  const handleConfirmOutcome = (outcome: 'Win' | 'Loss') => {
    onMarkOutcome(rfq.id, outcome, outcomeReason.trim());
    onClose();
  };

  const handleOpenAttachment = (att: RfqAttachment) => {
    if (att.dataUrl) {
      const link = document.createElement('a');
      link.href = att.dataUrl;
      link.download = att.name;
      link.click();
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/50 flex justify-end">
        <div className="bg-white w-full max-w-4xl h-full flex flex-col border-l border-slate-200 shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs font-semibold text-blue-700">
                  {rfq.rfqNumber}
                </span>
                <StatusBadge status={rfq.status} hasRevisionRequest={rfq.hasRevisionRequest} />
                {!isClosed && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium border rounded-md whitespace-nowrap ${
                      editWindow.isEditable
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{editWindow.label}</span>
                  </span>
                )}
              </div>
              <h2 className="text-lg font-display font-bold text-slate-900 mt-1">{rfq.title}</h2>
              <div className="text-xs text-slate-500 mt-1">
                {rfq.customerName} ({rfq.customerId}) · Created {formatDisplayDate(rfq.createdDate)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!isClosed && (
                <button
                  type="button"
                  disabled={!editWindow.isEditable}
                  onClick={() => setShowEditModal(true)}
                  title={editWindow.label}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit RFQ</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close RFQ details"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Customer & Totals Strip */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Customer PIC</div>
                <div className="text-xs font-mono text-slate-900 mt-0.5 break-all">
                  {rfq.customerPicEmail}
                </div>
                <div className="text-xs text-slate-600 mt-1">{rfq.customerAddress}</div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Sales Owner</div>
                <div className="text-xs font-medium text-slate-900 mt-0.5">{rfq.salesName}</div>
                <div className="text-xs font-mono text-slate-500 mt-0.5">{rfq.salesEmail}</div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Priced COGS (IDR)</div>
                <div className="text-base font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                  {totalCogs > 0 ? formatIdr(totalCogs) : 'Pending PIC Pricing'}
                </div>
                {rfq.winLossReason && (
                  <div className="text-xs text-slate-600 mt-1">
                    Outcome Note: {rfq.winLossReason}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500 mb-1">
                  SLA Accept (24h)
                </div>
                <RfqSlaCell rfq={rfq} nowMs={nowMs} />
              </div>
              {rfq.referenceImageName && rfq.referenceImageUrl && (
                <div className="md:col-span-4 pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                  <ReferenceImageLink
                    prefix="RFQ Reference Image:"
                    imageName={rfq.referenceImageName}
                    imageUrl={rfq.referenceImageUrl}
                    contextLabel={`${rfq.rfqNumber} · ${rfq.title}`}
                  />
                </div>
              )}
            </div>

            {/* Active Sales Admin Quotation Requests */}
            {activeRequests.length > 0 && (
              <div className="border border-violet-200 rounded-xl p-4 space-y-2.5 bg-violet-50/40">
                <div className="flex items-center gap-2 text-xs font-display font-semibold text-violet-950">
                  <Users className="w-4 h-4 text-violet-700" />
                  <span>Sales Admin Quotation Queue ({activeRequests.length})</span>
                </div>
                <div className="space-y-2">
                  {activeRequests.map((req) => (
                    <div
                      key={req.id}
                      className="bg-white border border-violet-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-violet-800">
                          {req.quotationNumber}
                        </span>
                        <span className="text-slate-600 ml-2">
                          · {req.itemIds.length} item{req.itemIds.length === 1 ? '' : 's'} ·{' '}
                          {req.assignmentMode === 'BROADCAST'
                            ? req.claimedBySalesAdminName
                              ? `Broadcast (Claimed by ${req.claimedBySalesAdminName})`
                              : 'Broadcast Pool (Waiting First Sales Admin to Accept)'
                            : `Assigned to ${req.assignedSalesAdminName}`}
                        </span>
                      </div>
                      <StatusBadge status={req.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Generated Quotation Batches */}
            {rfq.quotations.length > 0 && (
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-white">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-display font-semibold text-slate-900">
                    Generated Quotation Batches ({rfq.quotations.length})
                  </h3>
                  {(rfq.status === 'On-Going Negotiation (Partial)' ||
                    rfq.status === 'Quotation Ready / On-Going Negotiation') &&
                    hasUnquotedItems && (
                      <span className="text-[11px] text-amber-700 font-medium">
                        Partial batch sent · Remaining item(s) still open
                      </span>
                    )}
                </div>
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
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900 tabular-nums mr-1">
                          {formatIdr(batch.totalIdr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => downloadQuotationPdf(rfq, batch, users)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Quotation PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenExistingBatch(batch)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Preview</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Line Items Detail */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-display font-semibold text-slate-900">
                  Requested Line Items & Product Pricing
                </h3>
                {isNegotiationPhase && (
                  <span className="text-xs text-amber-700 font-medium">
                    Negotiation Mode: Check items below to request Product PIC revision
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {editableItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`border rounded-xl p-4 space-y-3 ${
                      item.revisionRequested
                        ? 'border-orange-300 bg-orange-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-700">
                            #{idx + 1}
                          </span>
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

                      <div className="text-right shrink-0">
                        <div className="text-xs text-slate-500">Quantity</div>
                        {isNegotiationPhase ? (
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              handleItemQtyChange(item.id, Number.parseInt(e.target.value, 10))
                            }
                            className="mt-0.5 w-20 text-right rounded border border-slate-300 px-2 py-1 text-xs font-mono tabular-nums"
                          />
                        ) : (
                          <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                            {item.quantity} unit{item.quantity === 1 ? '' : 's'}
                          </div>
                        )}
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
                        nowMs={nowMs}
                      />
                    </div>

                    {item.referenceImageName && item.referenceImageUrl && (
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <ReferenceImageLink
                          prefix="Reference Image:"
                          imageName={item.referenceImageName}
                          imageUrl={item.referenceImageUrl}
                          contextLabel={`${rfq.rfqNumber} · ${item.title}`}
                        />
                      </div>
                    )}

                    {/* Product PIC Returned Pricing Data */}
                    {item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block">Unit COGS (Excl. PPN)</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatIdr(item.cogsIdr)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            Dimensions / Weight
                          </span>
                          <span className="font-mono text-slate-800 tabular-nums">
                            {item.isNonPhysical
                              ? 'Software / Non-Physical'
                              : `${item.lengthCm}×${item.widthCm}×${item.heightCm} cm · ${item.weightKg} kg`}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            Price Valid Until
                          </span>
                          <span className="font-mono text-slate-800 tabular-nums">
                            {formatDisplayDate(item.priceValidUntil)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">Priced By</span>
                          <span className="text-slate-800">
                            {item.pricedByPicName ?? item.assignedPicName}
                          </span>
                        </div>

                        {item.productNotes && (
                          <div className="col-span-2 sm:col-span-4 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700">
                            <span className="font-medium text-slate-900">Product Notes: </span>
                            {item.productNotes}
                          </div>
                        )}

                        {item.attachments.length > 0 && (
                          <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-2">
                            {item.attachments.map((att) => (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => handleOpenAttachment(att)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer"
                              >
                                <Paperclip className="w-3 h-3 text-slate-500" />
                                <span className="font-mono">{att.name}</span>
                                <span className="text-slate-400">({formatFileSize(att.size)})</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : item.pricingStatus === 'Unable to Quote / Delayed' ? (
                      <div className="pt-2 border-t border-slate-100 text-xs text-rose-700">
                        Marked Unable to Quote / Delayed by {item.assignedPicName}
                        {item.delayedReason ? `: ${item.delayedReason}` : '.'}
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                        Waiting for Product PIC ({item.assignedPicName}) to submit COGS and specs.
                      </div>
                    )}

                    {/* Sales Negotiation Revision Controls */}
                    {isNegotiationPhase && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.revisionRequested}
                            onChange={(e) =>
                              handleToggleItemRevision(item.id, e.target.checked)
                            }
                            className="rounded border-slate-300 text-orange-600 focus:ring-orange-600"
                          />
                          <span>Flag this item for Product PIC revision</span>
                        </label>
                        {item.revisionRequested && (
                          <input
                            type="text"
                            value={item.revisionNote}
                            onChange={(e) => handleItemRevisionNote(item.id, e.target.value)}
                            placeholder="e.g., Request lower price, target Rp 140M, or remove item..."
                            className="w-full rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                          />
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Negotiation Revision Action Box */}
            {isNegotiationPhase && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Negotiation Revision Request</span>
                </div>
                {revisionError && (
                  <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {revisionError}
                  </div>
                )}
                <textarea
                  rows={2}
                  value={revisionSummary}
                  onChange={(e) => setRevisionSummary(e.target.value)}
                  placeholder="Optional overall revision instructions for Product PIC team..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSubmitRevision}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Revision to Product</span>
                  </button>
                </div>
              </div>
            )}

            {/* Final Win/Loss Outcome Form */}
            {isNegotiationPhase && outcomeMode && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Confirm Final RFQ Outcome: {outcomeMode}
                </div>
                <input
                  type="text"
                  value={outcomeReason}
                  onChange={(e) => setOutcomeReason(e.target.value)}
                  placeholder={
                    outcomeMode === 'Win'
                      ? 'Optional Win note (e.g., PO received, competitive SLA)...'
                      : 'Optional Loss reason (e.g., budget cut, competitor pricing)...'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOutcomeMode(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmOutcome(outcomeMode)}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer ${
                      outcomeMode === 'Win'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Confirm {outcomeMode}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              {rfq.status === 'Submitted' && 'Waiting for assigned Product PIC to accept RFQ.'}
              {rfq.status === 'Accepted' && 'Product PIC is preparing COGS pricing.'}
              {rfq.status === 'Partially Priced' &&
                'At least 1 item is priced. Submit a partial quotation request to Sales Admin anytime.'}
              {rfq.status === 'Priced / On Process' &&
                'All items priced. Click Create / Request Quotation to assign a Sales Admin.'}
              {rfq.status === 'Waiting Sales Admin' &&
                'Quotation request sent. Waiting for Sales Admin acceptance & shipping calculation.'}
              {rfq.status === 'Quotation In Progress' &&
                'Sales Admin claimed this request and is finalizing margin & shipping costs.'}
              {rfq.status === 'Quotation Ready / On-Going Negotiation' &&
                'Customer Quotation PDF is ready! Download PDF, send revisions to Product PIC, or close Win/Loss.'}
              {rfq.status === 'On-Going Negotiation (Partial)' &&
                (hasReadyUnquotedItem
                  ? 'Remaining category pricing is now ready! Request an additional Batch quotation or drop unquoted items.'
                  : 'Partial quotation sent. Waiting on remaining category or close/drop unquoted items.')}
              {rfq.status === 'On-Going Negotiation' &&
                'Download quotation PDF, send revisions to Product PIC, or close as Win/Loss.'}
              {isClosed && `Closed as ${rfq.status}.`}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {latestBatch && (
                <button
                  type="button"
                  onClick={() => downloadQuotationPdf(rfq, latestBatch, users)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Quotation PDF</span>
                </button>
              )}

              {!isClosed && hasQuotedItems && hasUnquotedItems && (
                <button
                  type="button"
                  onClick={() => onDropUnquotedItems(rfq.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Close / Drop Unquoted Items</span>
                </button>
              )}

              {isNegotiationPhase && !outcomeMode && (
                <>
                  <button
                    type="button"
                    onClick={() => setOutcomeMode('Loss')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Mark Loss</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutcomeMode('Win')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Mark Win</span>
                  </button>
                </>
              )}

              {!isClosed && hasReadyUnquotedItem && (
                <button
                  type="button"
                  onClick={handleOpenRequestQuotation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {rfq.quotations.length > 0 || activeRequests.length > 0
                      ? 'Request Additional Quotation'
                      : 'Create / Request Quotation'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {showEditModal && (
        <SalesEditRfqModal
          rfq={rfq}
          users={users}
          categoryConfigs={categoryConfigs}
          onClose={() => setShowEditModal(false)}
          onSaveEdit={(rfqId, updatedTitle, nextItems, headerRefImage) => {
            onSaveEditedRfq(rfqId, updatedTitle, nextItems, headerRefImage);
            setEditableItems(nextItems.map((i) => ({ ...i })));
          }}
        />
      )}

      {showRequestModal && (
        <SalesRequestQuotationModal
          rfq={rfq}
          users={users}
          onClose={() => setShowRequestModal(false)}
          onSubmitQuotationRequest={onSubmitQuotationRequest}
        />
      )}

      {showBuilderModal && (
        <QuotationPreviewModal
          rfq={rfq}
          existingBatch={activeBatchToView}
          onClose={() => {
            setShowBuilderModal(false);
            setActiveBatchToView(null);
          }}
          onGenerateBatchQuotation={(
            selectedItemIds,
            updatedItems,
            includeTaxPpn,
            quotationNumber,
            batchNumber,
          ) =>
            onGenerateBatchQuotation(
              rfq.id,
              selectedItemIds,
              updatedItems,
              includeTaxPpn,
              quotationNumber,
              batchNumber,
            )
          }
          onUpdateExistingBatch={(batchId, updatedItems, includeTaxPpn) =>
            onUpdateExistingBatch(rfq.id, batchId, updatedItems, includeTaxPpn)
          }
        />
      )}
    </>
  );
}
