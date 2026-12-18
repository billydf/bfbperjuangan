import { useEffect, useState } from 'react';
import { Clock, ImagePlus, Plus, Save, Trash2, X } from 'lucide-react';
import {
  getAllowedCategoriesForSalesSector,
  getPrimaryPicForCategory,
} from '../data/seedData';
import { AppUser, ProductCategory, ProductCategoryConfig, RFQ, RfqItem } from '../types/rfq';
import {
  calculateCofPercent,
  getEditWindowInfo,
  getMinMarginPercent,
  getOffsetIsoDate,
} from '../utils/formatters';
import { uploadReferenceImage } from '../lib/supabaseData';
import { ReferenceImageLink } from './ReferenceImageModal';
import { ItemStatusBadge } from './StatusBadge';

interface EditableRow {
  id: string;
  isNew: boolean;
  originalCategory: ProductCategory;
  originalQuantity: number;
  wasPricedOrQuoted: boolean;
  category: ProductCategory;
  title: string;
  quantity: number;
  estimatedQuotationDate: string;
  referenceImageName?: string;
  referenceImageUrl?: string;
  originalItem?: RfqItem;
}

interface SalesEditRfqModalProps {
  rfq: RFQ;
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  onClose: () => void;
  onSaveEdit: (
    rfqId: string,
    updatedTitle: string,
    nextItems: RfqItem[],
    headerRefImage?: { referenceImageName?: string; referenceImageUrl?: string },
  ) => void;
}

export function SalesEditRfqModal({
  rfq,
  users,
  categoryConfigs,
  onClose,
  onSaveEdit,
}: SalesEditRfqModalProps) {
  const defaultEstDate = getOffsetIsoDate(3);
  const allowedCategories = getAllowedCategoriesForSalesSector(
    rfq.salesSector,
    categoryConfigs,
    true,
  );
  const defaultCategory = allowedCategories.all[0] ?? '';
  const [title, setTitle] = useState(rfq.title);
  const [headerRefImageName, setHeaderRefImageName] = useState<string | undefined>(
    rfq.referenceImageName,
  );
  const [headerRefImageUrl, setHeaderRefImageUrl] = useState<string | undefined>(
    rfq.referenceImageUrl,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const editWindow = getEditWindowInfo(rfq.createdAt, rfq.status, nowMs);

  const [rows, setRows] = useState<EditableRow[]>(() =>
    rfq.items.map((item) => ({
      id: item.id,
      isNew: false,
      originalCategory: item.category,
      originalQuantity: item.quantity,
      wasPricedOrQuoted:
        item.pricingStatus === 'Priced' || item.pricingStatus === 'Quoted',
      category: item.category,
      title: item.title,
      quantity: item.quantity,
      estimatedQuotationDate: item.estimatedQuotationDate,
      referenceImageName: item.referenceImageName,
      referenceImageUrl: item.referenceImageUrl,
      originalItem: item,
    })),
  );

  const handleRowChange = <K extends keyof EditableRow>(
    rowId: string,
    field: K,
    value: EditableRow[K],
  ) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)));
  };

  const handleHeaderRefUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    try {
      const { name, url } = await uploadReferenceImage(file, rfq.rfqNumber);
      setHeaderRefImageName(name);
      setHeaderRefImageUrl(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach reference image.');
    }
  };

  const handleRowRefUpload = async (rowId: string, file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    try {
      const { name, url } = await uploadReferenceImage(file, `${rfq.rfqNumber}_items`);
      setRows((prev) =>
        prev.map((r) =>
          r.id === rowId ? { ...r, referenceImageName: name, referenceImageUrl: url } : r,
        ),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach reference image.');
    }
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isNew: true,
        originalCategory: defaultCategory,
        originalQuantity: 1,
        wasPricedOrQuoted: false,
        category: defaultCategory,
        title: '',
        quantity: 1,
        estimatedQuotationDate: defaultEstDate,
      },
    ]);
  };

  const handleRemoveNewRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => !(r.id === rowId && r.isNew)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!editWindow.isEditable) {
      setErrorMsg('The 24-hour edit window for this RFQ has expired.');
      return;
    }

    if (!title.trim()) {
      setErrorMsg('RFQ Title cannot be empty.');
      return;
    }

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if ((r.isNew || r.category !== r.originalCategory) && !allowedCategories.all.includes(r.category)) {
        setErrorMsg(`Row #${i + 1} requires an active Product Category.`);
        return;
      }
      if (!r.title.trim()) {
        setErrorMsg(`Row #${i + 1} requires an Item Request Title / Spec.`);
        return;
      }
      if (!r.quantity || r.quantity < 1) {
        setErrorMsg(`Row #${i + 1} quantity must be at least 1.`);
        return;
      }
    }

    const nextItems: RfqItem[] = rows.map((row) => {
      const { primary, all } = getPrimaryPicForCategory(row.category, users);
      const isCloud = row.category === 'Cloud';
      const picNamesStr = all.length > 0 ? all.map((p) => p.name).join(', ') : 'Unassigned';
      const minMargin = getMinMarginPercent(row.category);
      const effectiveTopDays =
        rfq.topDays !== null && rfq.topDays !== undefined ? Number(rfq.topDays) : 0;
      const cofPercent = calculateCofPercent(effectiveTopDays, row.category);

      if (row.isNew || !row.originalItem) {
        return {
          id: row.id,
          category: row.category,
          assignedPicId: primary?.id ?? '',
          assignedPicName: picNamesStr,
          assignedPicIds: all.map((p) => p.id),
          assignedPicNames: all.map((p) => p.name),
          title: row.title.trim(),
          originalItemName: row.title.trim(),
          quantity: Number(row.quantity),
          estimatedQuotationDate: row.estimatedQuotationDate,
          pricingStatus: 'Pending Pricing',
          cogsIdr: 0,
          lengthCm: isCloud ? 0 : 1,
          widthCm: isCloud ? 0 : 1,
          heightCm: isCloud ? 0 : 1,
          weightKg: isCloud ? 0 : 1,
          isNonPhysical: isCloud,
          requestedMarginPercent: minMargin,
          markupPercent: minMargin,
          cofPercent,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          referenceImageName: row.referenceImageName,
          referenceImageUrl: row.referenceImageUrl,
          revisionRequested: false,
          revisionNote: '',
          qtyModifiedReverify: false,
        };
      }

      const categoryChanged = row.category !== row.originalCategory;
      const qtyChanged = Number(row.quantity) !== row.originalQuantity;

      // Rule 1: Category changed -> reassign PIC(s), reset COGS/pricing, set Pending Pricing
      if (categoryChanged) {
        return {
          ...row.originalItem,
          category: row.category,
          assignedPicId: primary?.id ?? '',
          assignedPicName: picNamesStr,
          assignedPicIds: all.map((p) => p.id),
          assignedPicNames: all.map((p) => p.name),
          title: row.title.trim(),
          originalItemName: row.originalItem.originalItemName || row.title.trim(),
          quantity: Number(row.quantity),
          estimatedQuotationDate: row.estimatedQuotationDate,
          referenceImageName: row.referenceImageName,
          referenceImageUrl: row.referenceImageUrl,
          pricingStatus: 'Pending Pricing',
          acceptedAt: undefined,
          acceptedBy: undefined,
          cogsIdr: 0,
          sellingPriceIdr: undefined,
          requestedMarginPercent: minMargin,
          markupPercent: minMargin,
          cofPercent,
          isPriced: false,
          pricedByPicName: undefined,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          quotedBatchNumber: undefined,
          qtyModifiedReverify: false,
          isNonPhysical: isCloud,
          lengthCm: isCloud ? 0 : 1,
          widthCm: isCloud ? 0 : 1,
          heightCm: isCloud ? 0 : 1,
          weightKg: isCloud ? 0 : 1,
        };
      }

      // Rule 2: Quantity changed on already Priced/Quoted item -> revert to Pending Pricing + re-verify flag
      if (qtyChanged && row.wasPricedOrQuoted) {
        return {
          ...row.originalItem,
          title: row.title.trim(),
          quantity: Number(row.quantity),
          estimatedQuotationDate: row.estimatedQuotationDate,
          referenceImageName: row.referenceImageName,
          referenceImageUrl: row.referenceImageUrl,
          pricingStatus: 'Pending Pricing',
          isPriced: false,
          quotedBatchNumber: undefined,
          qtyModifiedReverify: true,
        };
      }

      // Otherwise keep existing pricing state
      return {
        ...row.originalItem,
        title: row.title.trim(),
        quantity: Number(row.quantity),
        estimatedQuotationDate: row.estimatedQuotationDate,
        referenceImageName: row.referenceImageName,
        referenceImageUrl: row.referenceImageUrl,
      };
    });

    onSaveEdit(rfq.id, title.trim(), nextItems, {
      referenceImageName: headerRefImageName,
      referenceImageUrl: headerRefImageUrl,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <h3 className="text-base font-semibold text-slate-800">
                Edit RFQ — <span className="font-mono tabular-nums">{rfq.rfqNumber}</span>
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap ${
                  editWindow.isEditable
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{editWindow.label}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Changing category re-routes to the new Product PIC and resets COGS. Modifying quantity on priced items triggers re-verification.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-4 py-2.5 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-7">
              <label htmlFor="edit-rfq-title" className="block text-xs font-medium text-slate-700 mb-1">
                RFQ Title
              </label>
              <input
                id="edit-rfq-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="md:col-span-5">
              <label
                htmlFor="edit-rfq-header-ref-image"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Reference Image (Optional)
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="edit-rfq-header-ref-image"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                  <span>{headerRefImageName ? 'Replace Image' : 'Attach Image'}</span>
                </label>
                <input
                  id="edit-rfq-header-ref-image"
                  type="file"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={(e) => {
                    void handleHeaderRefUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
                {headerRefImageName && headerRefImageUrl ? (
                  <ReferenceImageLink
                    imageName={headerRefImageName}
                    imageUrl={headerRefImageUrl}
                    contextLabel={title || rfq.rfqNumber}
                    onRemove={() => {
                      setHeaderRefImageName(undefined);
                      setHeaderRefImageUrl(undefined);
                    }}
                  />
                ) : (
                  <span className="text-xs text-slate-400">No header image</span>
                )}
              </div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-slate-800">
                  Line Items ({rows.length})
                </span>
                {allowedCategories.isPupukLocked && (
                  <span className="text-xs text-slate-500">
                    · Pupuk sector restricted to Pupuk category
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item Row</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3 w-44">Category</th>
                    <th className="py-2.5 px-3 w-44">Assigned PIC</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Item Request Title / Spec</th>
                    <th className="py-2.5 px-3 w-20">Qty</th>
                    <th className="py-2.5 px-3 w-36">Est. Quote Date</th>
                    <th className="py-2.5 px-3 min-w-[180px]">Reference Image (Optional)</th>
                    <th className="py-2.5 px-3 w-44">Impact / Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {rows.map((row) => {
                    const { all: assignedPics } = getPrimaryPicForCategory(row.category, users);
                    const categoryChanged = !row.isNew && row.category !== row.originalCategory;
                    const qtyChanged = !row.isNew && Number(row.quantity) !== row.originalQuantity;

                    return (
                      <tr key={row.id} className="align-top">
                        <td className="py-3 px-3">
                          <select
                            value={row.category}
                            onChange={(e) =>
                              handleRowChange(
                                row.id,
                                'category',
                                e.target.value as ProductCategory,
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            {row.isNew && allowedCategories.all.length === 0 && (
                              <option value="">No active categories available</option>
                            )}
                            {!row.isNew && !allowedCategories.all.includes(row.category) && (
                              <option value={row.category} disabled>
                                {row.category} (Inactive / Historical)
                              </option>
                            )}
                            {allowedCategories.hice.length > 0 && (
                              <optgroup label="HICE">
                                {allowedCategories.hice.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {allowedCategories.generalIndustrial.length > 0 && (
                              <optgroup label="General Industrial">
                                {allowedCategories.generalIndustrial.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </td>

                        <td className="py-3 px-3 max-w-[180px]">
                          {assignedPics.length === 0 ? (
                            <div className="text-amber-700 font-medium">No PIC assigned</div>
                          ) : (
                            <div className="space-y-1 min-w-0">
                              {assignedPics.map((pic) => (
                                <div key={pic.id} className="min-w-0">
                                  <div className="font-medium text-slate-900 truncate">{pic.name}</div>
                                  <div
                                    className="text-xs text-slate-500 font-sans truncate"
                                    title={pic.email}
                                  >
                                    {pic.email}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <input
                            type="text"
                            value={row.title}
                            onChange={(e) => handleRowChange(row.id, 'title', e.target.value)}
                            placeholder="Item specification..."
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onChange={(e) =>
                              handleRowChange(
                                row.id,
                                'quantity',
                                Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-sans tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <input
                            type="date"
                            value={row.estimatedQuotationDate}
                            onChange={(e) =>
                              handleRowChange(row.id, 'estimatedQuotationDate', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-sans tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <div className="space-y-1.5">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                              <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                              <span>{row.referenceImageName ? 'Replace' : 'Upload Image'}</span>
                              <input
                                type="file"
                                accept="image/png, image/jpeg, image/webp"
                                onChange={(e) => {
                                  void handleRowRefUpload(row.id, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                                className="sr-only"
                              />
                            </label>
                            {row.referenceImageName && row.referenceImageUrl && (
                              <div className="max-w-[180px]">
                                <ReferenceImageLink
                                  imageName={row.referenceImageName}
                                  imageUrl={row.referenceImageUrl}
                                  contextLabel={row.title || rfq.rfqNumber}
                                  onRemove={() =>
                                    setRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? {
                                              ...r,
                                              referenceImageName: undefined,
                                              referenceImageUrl: undefined,
                                            }
                                          : r,
                                      ),
                                    )
                                  }
                                />
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          {row.isNew ? (
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full border bg-blue-50 text-blue-700 border-blue-200">
                                New Item (Notify PIC)
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveNewRow(row.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="Remove new row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : categoryChanged ? (
                            <span className="inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                              Re-routes to{' '}
                              {assignedPics.length > 0
                                ? assignedPics.map((p) => p.name).join(', ')
                                : 'Unassigned'}{' '}
                              &amp; Resets COGS
                            </span>
                          ) : qtyChanged && row.wasPricedOrQuoted ? (
                            <span className="inline-flex px-2.5 py-0.5 text-xs font-medium rounded-full border bg-orange-50 text-orange-800 border-orange-200">
                              Qty Changed — Re-verify Price
                            </span>
                          ) : (
                            row.originalItem && (
                              <ItemStatusBadge
                                status={row.originalItem.pricingStatus}
                                quotedBatchNumber={row.originalItem.quotedBatchNumber}
                              />
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!editWindow.isEditable}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-medium cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Changes & Sync PICs</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
