import { useMemo, useRef, useState, useEffect } from 'react';
import { Check, ChevronDown, ImagePlus, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import {
  getAllowedCategoriesForSalesSector,
  getPrimaryPicForCategory,
} from '../data/seedData';
import {
  AppUser,
  Customer,
  ProductCategory,
  ProductCategoryConfig,
  RFQ,
  RfqItem,
} from '../types/rfq';
import {
  generateNextCustomerId,
  generateNextRfqNumber,
  getOffsetIsoDate,
  getTodayIsoDate,
} from '../utils/formatters';
import { uploadReferenceImage } from '../lib/supabaseData';
import { ReferenceImageLink } from './ReferenceImageModal';

interface DraftItemRow {
  tempId: string;
  category: ProductCategory;
  title: string;
  quantity: number;
  estimatedQuotationDate: string;
  referenceImageName?: string;
  referenceImageUrl?: string;
}

interface SalesCreateRfqProps {
  currentUser: AppUser;
  customers: Customer[];
  existingRfqs: RFQ[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  onAddCustomer: (customer: Customer) => void;
  onCreateRfq: (rfq: RFQ) => Promise<void> | void;
}

export function SalesCreateRfq({
  currentUser,
  customers,
  existingRfqs,
  users,
  categoryConfigs,
  onAddCustomer,
  onCreateRfq,
}: SalesCreateRfqProps) {
  const todayIso = getTodayIsoDate();
  const defaultEstDate = getOffsetIsoDate(3);

  const [rfqTitle, setRfqTitle] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(customers[0]?.id ?? '');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

  // New Customer Modal state
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newPicEmail, setNewPicEmail] = useState('');
  const [customerError, setCustomerError] = useState('');

  const allowedCategories = useMemo(
    () => getAllowedCategoriesForSalesSector(currentUser.sector, categoryConfigs),
    [currentUser.sector, categoryConfigs],
  );
  const defaultCategory = allowedCategories.all[0] ?? 'Server Storage';

  // Dynamic Item Rows
  const [rows, setRows] = useState<DraftItemRow[]>([
    {
      tempId: `row-${Date.now()}`,
      category: defaultCategory,
      title: '',
      quantity: 1,
      estimatedQuotationDate: defaultEstDate,
    },
  ]);

  const [formError, setFormError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [headerRefImageName, setHeaderRefImageName] = useState<string | undefined>(undefined);
  const [headerRefImageUrl, setHeaderRefImageUrl] = useState<string | undefined>(undefined);

  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCustomerDropdownOpen(false);
      }
    }
    if (customerDropdownOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [customerDropdownOpen]);

  const nextRfqNumber = useMemo(
    () => generateNextRfqNumber(existingRfqs, todayIso),
    [existingRfqs, todayIso],
  );

  const nextCustomerId = useMemo(
    () => generateNextCustomerId(customers.map((c) => c.id)),
    [customers],
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.companyName.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.picEmail.toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        tempId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: defaultCategory,
        title: '',
        quantity: 1,
        estimatedQuotationDate: defaultEstDate,
      },
    ]);
  };

  const handleRemoveRow = (tempId: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const handleRowChange = <K extends keyof DraftItemRow>(
    tempId: string,
    field: K,
    value: DraftItemRow[K],
  ) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, [field]: value } : r)));
  };

  const handleHeaderRefImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setFormError('');
    try {
      const { name, url } = await uploadReferenceImage(file, nextRfqNumber);
      setHeaderRefImageName(name);
      setHeaderRefImageUrl(url);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to attach reference image.');
    }
  };

  const handleRowRefImageUpload = async (tempId: string, file: File | undefined) => {
    if (!file) return;
    setFormError('');
    try {
      const { name, url } = await uploadReferenceImage(file, `${nextRfqNumber}_items`);
      setRows((prev) =>
        prev.map((r) =>
          r.tempId === tempId ? { ...r, referenceImageName: name, referenceImageUrl: url } : r,
        ),
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to attach reference image.');
    }
  };

  const handleSaveNewCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyName.trim() || !newAddress.trim() || !newPicEmail.trim()) {
      setCustomerError('Please fill out Company Name, Address, and PIC Email.');
      return;
    }
    const created: Customer = {
      id: nextCustomerId,
      companyName: newCompanyName.trim(),
      address: newAddress.trim(),
      picEmail: newPicEmail.trim(),
    };
    onAddCustomer(created);
    setSelectedCustomerId(created.id);
    setCustomerSearch('');
    setNewCompanyName('');
    setNewAddress('');
    setNewPicEmail('');
    setCustomerError('');
    setShowNewCustomerModal(false);
  };

  const handleSubmitRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError('');
    setSuccessBanner('');

    if (!rfqTitle.trim()) {
      setFormError('Please enter an RFQ Title.');
      return;
    }
    if (!selectedCustomer) {
      setFormError('Please select or create a customer.');
      return;
    }

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row.title.trim()) {
        setFormError(`Item row #${i + 1} requires an Item Request Title / Spec.`);
        return;
      }
      if (!row.quantity || row.quantity < 1) {
        setFormError(`Item row #${i + 1} quantity must be at least 1.`);
        return;
      }
      if (!row.estimatedQuotationDate) {
        setFormError(`Item row #${i + 1} requires an Estimated Quotation Date.`);
        return;
      }
    }

    const rfqItems: RfqItem[] = rows.map((row, idx) => {
      const { primary, all } = getPrimaryPicForCategory(row.category, users);
      const isCloud = row.category === 'Cloud';
      return {
        id: `item-${Date.now()}-${idx}`,
        category: row.category,
        assignedPicId: primary?.id ?? '',
        assignedPicName: all.length > 0 ? all.map((p) => p.name).join(', ') : 'Unassigned',
        assignedPicIds: all.map((p) => p.id),
        assignedPicNames: all.map((p) => p.name),
        title: row.title.trim(),
        quantity: Number(row.quantity),
        estimatedQuotationDate: row.estimatedQuotationDate,
        pricingStatus: 'Pending Pricing',
        cogsIdr: 0,
        lengthCm: isCloud ? 0 : 1,
        widthCm: isCloud ? 0 : 1,
        heightCm: isCloud ? 0 : 1,
        weightKg: isCloud ? 0 : 1,
        isNonPhysical: isCloud,
        priceValidUntil: '',
        productNotes: '',
        attachments: [],
        isPriced: false,
        referenceImageName: row.referenceImageName,
        referenceImageUrl: row.referenceImageUrl,
        revisionRequested: false,
        revisionNote: '',
      };
    });

    const nowIso = new Date().toISOString();
    const newRfq: RFQ = {
      id: `rfq-${Date.now()}`,
      rfqNumber: nextRfqNumber,
      title: rfqTitle.trim(),
      createdDate: todayIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      salesId: currentUser.id,
      salesName: currentUser.name,
      salesEmail: currentUser.email,
      salesSector: currentUser.sector ?? 'FMCG',
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.companyName,
      customerAddress: selectedCustomer.address,
      customerPicEmail: selectedCustomer.picEmail,
      status: 'Submitted',
      hasRevisionRequest: false,
      acceptedByPicIds: [],
      quotations: [],
      referenceImageName: headerRefImageName,
      referenceImageUrl: headerRefImageUrl,
      items: rfqItems,
    };

    setIsSubmitting(true);
    try {
      await onCreateRfq(newRfq);
      setSuccessBanner(
        `${newRfq.rfqNumber} created and submitted. Assigned Product PICs have been notified.`,
      );
      setRfqTitle('');
      setHeaderRefImageName(undefined);
      setHeaderRefImageUrl(undefined);
      setRows([
        {
          tempId: `row-${Date.now()}`,
          category: defaultCategory,
          title: '',
          quantity: 1,
          estimatedQuotationDate: defaultEstDate,
        },
      ]);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {successBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-4">
          <span>{successBanner}</span>
          <button
            type="button"
            onClick={() => setSuccessBanner('')}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {formError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm">
          {formError}
        </div>
      )}

      <form onSubmit={handleSubmitRfq} className="space-y-6">
        {/* RFQ Header & Customer Details */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: General RFQ Metadata */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <h2 className="text-base font-display font-semibold text-slate-900">
                RFQ Header Details
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{nextRfqNumber}</span>
            </div>

            <div>
              <label htmlFor="rfq-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                RFQ Title <span className="text-rose-600">*</span>
              </label>
              <input
                id="rfq-title"
                type="text"
                value={rfqTitle}
                onChange={(e) => setRfqTitle(e.target.value)}
                placeholder="e.g., Enterprise Storage & Cloud Infrastructure Refresh"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rfq-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                  RFQ Date
                </label>
                <input
                  id="rfq-date"
                  type="text"
                  value={todayIso}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-mono text-slate-600 cursor-not-allowed tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="sales-creator" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Sales Creator
                </label>
                <input
                  id="sales-creator"
                  type="text"
                  value={currentUser.name}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-600 cursor-not-allowed"
                />
              </div>
            </div>

            <div className="pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="rfq-header-ref-image"
                  className="block text-xs font-medium text-slate-700"
                >
                  Reference Image (Optional)
                </label>
                <span className="text-[11px] text-slate-400">PNG, JPEG, WebP · Link-only preview</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <label
                  htmlFor="rfq-header-ref-image"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                  <span>{headerRefImageName ? 'Replace Image' : 'Attach Image'}</span>
                </label>
                <input
                  id="rfq-header-ref-image"
                  type="file"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={(e) => {
                    void handleHeaderRefImageUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
                {headerRefImageName && headerRefImageUrl ? (
                  <ReferenceImageLink
                    imageName={headerRefImageName}
                    imageUrl={headerRefImageUrl}
                    contextLabel={rfqTitle || nextRfqNumber}
                    onRemove={() => {
                      setHeaderRefImageName(undefined);
                      setHeaderRefImageUrl(undefined);
                    }}
                  />
                ) : (
                  <span className="text-xs text-slate-400">No header reference attached</span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Customer Master Selector */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <h2 className="text-base font-display font-semibold text-slate-900">
                Customer Information
              </h2>
              <button
                type="button"
                onClick={() => setShowNewCustomerModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Create New Customer</span>
              </button>
            </div>

            {/* Searchable Dropdown */}
            <div className="relative" ref={dropdownRef}>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Select Corporate Customer <span className="text-rose-600">*</span>
              </label>
              <button
                type="button"
                onClick={() => setCustomerDropdownOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-left text-slate-900 hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <span className="truncate">
                  {selectedCustomer
                    ? `${selectedCustomer.id} — ${selectedCustomer.companyName}`
                    : 'Search and select customer...'}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {customerDropdownOpen && (
                <div className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                  <div className="p-2 border-b border-slate-100 flex items-center gap-2">
                    <Search className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Filter by company name, ID, or email..."
                      autoFocus
                      className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                    {filteredCustomers.length === 0 ? (
                      <div className="px-3.5 py-4 text-xs text-slate-500 text-center">
                        No matching customer found.
                      </div>
                    ) : (
                      filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setCustomerDropdownOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/60 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {c.companyName}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {c.id} · {c.picEmail}
                            </div>
                          </div>
                          {c.id === selectedCustomerId && (
                            <Check className="w-4 h-4 text-blue-600 shrink-0" />
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Auto-filled Customer Fields */}
            {selectedCustomer && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">Company ID</span>
                  <div className="mt-0.5 text-sm font-mono text-slate-900">
                    {selectedCustomer.id}
                  </div>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">PIC Email</span>
                  <div className="mt-0.5 text-sm font-mono text-slate-900 truncate">
                    {selectedCustomer.picEmail}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="block text-[11px] font-medium text-slate-500">Address</span>
                  <div className="mt-0.5 text-xs text-slate-700 leading-relaxed">
                    {selectedCustomer.address}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Request Items Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-display font-semibold text-slate-900">
                Request Line Items
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {allowedCategories.isPupukLocked
                  ? 'Pupuk sector policy: all requests are locked to the Pupuk category under Dedi Kurniawan.'
                  : 'Selecting a category automatically assigns the responsible Product PIC.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Item Row</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4 w-44">Category</th>
                  <th className="py-2.5 px-4 w-48">Assigned Product PIC</th>
                  <th className="py-2.5 px-4 min-w-[240px]">Item Request Title / Spec</th>
                  <th className="py-2.5 px-4 w-24">Qty</th>
                  <th className="py-2.5 px-4 w-40">Est. Quotation Date</th>
                  <th className="py-2.5 px-4 min-w-[190px]">Reference Image (Optional)</th>
                  <th className="py-2.5 px-4 w-14 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {rows.map((row) => {
                  const { all: assignedPics } = getPrimaryPicForCategory(row.category, users);
                  return (
                    <tr key={row.tempId} className="align-top">
                      <td className="py-3 px-4">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            handleRowChange(
                              row.tempId,
                              'category',
                              e.target.value as ProductCategory,
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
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

                      <td className="py-3 px-4">
                        {assignedPics.length === 0 ? (
                          <div className="text-xs text-amber-700 font-medium">
                            No PIC assigned
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {assignedPics.map((pic) => (
                              <div key={pic.id}>
                                <div className="text-xs font-medium text-slate-900">
                                  {pic.name}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono truncate">
                                  {pic.email}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <input
                          type="text"
                          value={row.title}
                          onChange={(e) => handleRowChange(row.tempId, 'title', e.target.value)}
                          placeholder="Enter product name, model, or technical specs..."
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </td>

                      <td className="py-3 px-4">
                        <input
                          type="number"
                          min={1}
                          value={row.quantity}
                          onChange={(e) =>
                            handleRowChange(
                              row.tempId,
                              'quantity',
                              Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </td>

                      <td className="py-3 px-4">
                        <input
                          type="date"
                          value={row.estimatedQuotationDate}
                          onChange={(e) =>
                            handleRowChange(row.tempId, 'estimatedQuotationDate', e.target.value)
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </td>

                      <td className="py-3 px-4">
                        <div className="space-y-1.5">
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                            <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                            <span>{row.referenceImageName ? 'Replace' : 'Upload Image'}</span>
                            <input
                              type="file"
                              accept="image/png, image/jpeg, image/webp"
                              onChange={(e) => {
                                void handleRowRefImageUpload(row.tempId, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                              className="sr-only"
                            />
                          </label>
                          {row.referenceImageName && row.referenceImageUrl && (
                            <div className="max-w-[200px]">
                              <ReferenceImageLink
                                imageName={row.referenceImageName}
                                imageUrl={row.referenceImageUrl}
                                contextLabel={row.title || `Line Item (${row.category})`}
                                onRemove={() =>
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.tempId === row.tempId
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

                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.tempId)}
                          disabled={rows.length <= 1}
                          title="Remove row"
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-500">
              Total line items: <span className="font-mono font-semibold text-slate-900 tabular-nums">{rows.length}</span>
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <span>{isSubmitting ? 'Creating & Notifying...' : 'Create RFQ'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Create New Customer Modal */}
      {showNewCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-display font-semibold text-slate-900">
                  Create New Customer
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auto-generated Company ID: <span className="font-mono">{nextCustomerId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewCustomerModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewCustomer} className="p-6 space-y-4">
              {customerError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg px-3 py-2 text-xs">
                  {customerError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Company ID</label>
                <input
                  type="text"
                  value={nextCustomerId}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-600 cursor-not-allowed"
                />
              </div>

              <div>
                <label
                  htmlFor="new-company-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Company Name <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-company-name"
                  type="text"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  placeholder="e.g., PT Mega Solusi Indonesia"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="new-company-address"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Address <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="new-company-address"
                  rows={2}
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="Full corporate billing / delivery address"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="new-pic-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  PIC Email <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-pic-email"
                  type="email"
                  value={newPicEmail}
                  onChange={(e) => setNewPicEmail(e.target.value)}
                  placeholder="procurement@company.co.id"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewCustomerModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white cursor-pointer"
                >
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
