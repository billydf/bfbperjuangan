import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, MapPin, Plus, Search, Trash2, X } from 'lucide-react';
import {
  getAllowedCategoriesForSalesSector,
  getPrimaryPicForCategory,
} from '../data/seedData';
import { searchCustomersFromDb, uploadReferenceImage } from '../lib/supabaseData';
import {
  AppUser,
  Customer,
  ProductCategory,
  ProductCategoryConfig,
  RFQ,
  RfqItem,
  RfqShipmentSplit,
} from '../types/rfq';
import {
  calculateCofPercent,
  generateNextRfqNumber,
  getMinMarginPercent,
  getOffsetIsoDate,
  getTodayIsoDate,
  roundMarginPercent,
  stepMarginPercent,
} from '../utils/formatters';
import { ReferenceImageLink } from './ReferenceImageModal';

interface DraftSplitLocation {
  tempSplitId: string;
  destinationProvince: string;
  destinationCity: string;
  postalCode: string;
  deliveryAddress: string;
  splitQty: number;
}

interface DraftItemRow {
  tempId: string;
  category: ProductCategory;
  title: string;
  blibliSku: string;
  quantity: number;
  requestedMarginPercent: number;
  marginBelowMinimum: boolean;
  marginManuallyEdited: boolean;
  salesNotes: string;
  estimatedQuotationDate: string;
  referenceImageName?: string;
  referenceImageUrl?: string;
  hasMultipleLocations: boolean;
  destProvince: string;
  destCity: string;
  destPostalCode: string;
  destAddress: string;
  splits: DraftSplitLocation[];
}

interface SalesCreateRfqProps {
  currentUser: AppUser;
  existingRfqs: RFQ[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  onCreateRfq: (rfq: RFQ) => Promise<{ ok: boolean; error?: string } | void> | void;
}

const INDONESIAN_PROVINCES = [
  'DKI Jakarta',
  'Jawa Barat',
  'Banten',
  'Jawa Tengah',
  'DI Yogyakarta',
  'Jawa Timur',
  'Sumatera Utara',
  'Sumatera Selatan',
  'Riau',
  'Kepulauan Riau',
  'Kalimantan Timur',
  'Kalimantan Selatan',
  'Sulawesi Selatan',
  'Bali',
  'Papua',
];

function getCityFromAddress(address: string): string {
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  return parts[parts.length - 1].replace(/\b\d{5}\b/g, '').trim();
}

function getPostalFromAddress(address: string): string {
  const match = address.match(/\b(\d{5})\b/);
  return match ? match[1] : '';
}

function guessProvinceFromCity(city: string): string {
  const c = city.toLowerCase();
  if (c.includes('jakarta')) return 'DKI Jakarta';
  if (c.includes('bekasi') || c.includes('bogor') || c.includes('depok') || c.includes('bandung') || c.includes('karawang') || c.includes('cikarang')) return 'Jawa Barat';
  if (c.includes('tangerang') || c.includes('serang') || c.includes('cilegon')) return 'Banten';
  if (c.includes('semarang') || c.includes('solo') || c.includes('surakarta')) return 'Jawa Tengah';
  if (c.includes('yogyakarta') || c.includes('jogja')) return 'DI Yogyakarta';
  if (c.includes('surabaya') || c.includes('malang') || c.includes('sidoarjo') || c.includes('gresik')) return 'Jawa Timur';
  if (c.includes('medan')) return 'Sumatera Utara';
  if (c.includes('palembang')) return 'Sumatera Selatan';
  if (c.includes('pekanbaru')) return 'Riau';
  if (c.includes('batam')) return 'Kepulauan Riau';
  if (c.includes('balikpapan') || c.includes('samarinda')) return 'Kalimantan Timur';
  if (c.includes('banjarmasin')) return 'Kalimantan Selatan';
  if (c.includes('makassar')) return 'Sulawesi Selatan';
  if (c.includes('denpasar') || c.includes('bali')) return 'Bali';
  return 'DKI Jakarta';
}

function createEmptySplit(seed?: Partial<DraftSplitLocation>): DraftSplitLocation {
  return {
    tempSplitId: `split-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    destinationProvince: seed?.destinationProvince ?? 'DKI Jakarta',
    destinationCity: seed?.destinationCity ?? '',
    postalCode: seed?.postalCode ?? '',
    deliveryAddress: seed?.deliveryAddress ?? '',
    splitQty: seed?.splitQty ?? 1,
  };
}

export function SalesCreateRfq({
  currentUser,
  existingRfqs,
  users,
  categoryConfigs,
  onCreateRfq,
}: SalesCreateRfqProps) {
  const todayIso = getTodayIsoDate();
  const defaultEstDate = getOffsetIsoDate(3);

  const [rfqTitle, setRfqTitle] = useState('');

  // Customer Master Autocomplete state (Supabase .ilike + .limit(10) on >= 2 chars)
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSuggestions, setCustomerSuggestions] = useState<Customer[]>([]);
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);
  const [hasSearchedCustomers, setHasSearchedCustomers] = useState(false);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

  const allowedCategories = useMemo(
    () => getAllowedCategoriesForSalesSector(currentUser.sector, categoryConfigs, true),
    [currentUser.sector, categoryConfigs],
  );
  const defaultCategory = allowedCategories.all[0] ?? '';

  const makeDefaultRow = (customer?: Customer | null): DraftItemRow => {
    const city = customer ? getCityFromAddress(customer.address) : '';
    const postal = customer ? getPostalFromAddress(customer.address) : '';
    return {
      tempId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: defaultCategory,
      title: '',
      blibliSku: '',
      quantity: 1,
      requestedMarginPercent: getMinMarginPercent(defaultCategory),
      marginBelowMinimum: false,
      marginManuallyEdited: false,
      salesNotes: '',
      estimatedQuotationDate: defaultEstDate,
      hasMultipleLocations: false,
      destProvince: city ? guessProvinceFromCity(city) : 'DKI Jakarta',
      destCity: city,
      destPostalCode: postal,
      destAddress: customer?.address ?? '',
      splits: [],
    };
  };

  // Dynamic Item Rows
  const [rows, setRows] = useState<DraftItemRow[]>(() => [makeDefaultRow(null)]);

  const [formError, setFormError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [headerRefImageName, setHeaderRefImageName] = useState<string | undefined>(undefined);
  const [headerRefImageUrl, setHeaderRefImageUrl] = useState<string | undefined>(undefined);

  const autocompleteRef = useRef<HTMLDivElement | null>(null);
  const customerInputRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (autocompleteRef.current && !autocompleteRef.current.contains(e.target as Node)) {
        setCustomerDropdownOpen(false);
      }
    }
    if (customerDropdownOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [customerDropdownOpen]);

  // Debounced (300ms) master customer search when >= 2 characters typed
  useEffect(() => {
    if (selectedCustomer) {
      setIsSearchingCustomers(false);
      return;
    }

    const trimmed = customerSearch.trim();
    if (trimmed.length < 2) {
      searchSeqRef.current += 1;
      setCustomerSuggestions([]);
      setHasSearchedCustomers(false);
      setIsSearchingCustomers(false);
      return;
    }

    const currentSeq = ++searchSeqRef.current;
    setIsSearchingCustomers(true);

    const timer = setTimeout(() => {
      void searchCustomersFromDb(trimmed).then((results) => {
        if (searchSeqRef.current !== currentSeq) return;
        setCustomerSuggestions(results);
        setHasSearchedCustomers(true);
        setIsSearchingCustomers(false);
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [customerSearch, selectedCustomer]);

  const nextRfqNumber = useMemo(
    () => generateNextRfqNumber(existingRfqs, todayIso),
    [existingRfqs, todayIso],
  );

  // Keep draft row categories aligned with currently active categories
  useEffect(() => {
    setRows((prev) =>
      prev.map((r) => {
        if (allowedCategories.all.includes(r.category)) return r;
        const fallback = allowedCategories.all[0] ?? '';
        const nextMin = fallback ? getMinMarginPercent(fallback) : r.requestedMarginPercent;
        return {
          ...r,
          category: fallback,
          requestedMarginPercent: r.marginManuallyEdited ? r.requestedMarginPercent : nextMin,
        };
      }),
    );
  }, [allowedCategories]);

  const handleSelectCustomer = (customer: Customer) => {
    setSelectedCustomer(customer);
    setCustomerSearch(`${customer.id} — ${customer.companyName}`);
    setCustomerSuggestions([]);
    setHasSearchedCustomers(false);
    setCustomerDropdownOpen(false);
    setFormError('');

    const defaultCity = getCityFromAddress(customer.address);
    const defaultPostal = getPostalFromAddress(customer.address);
    const defaultProv = defaultCity ? guessProvinceFromCity(defaultCity) : 'DKI Jakarta';

    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        destCity: r.destCity || defaultCity,
        destPostalCode: r.destPostalCode || defaultPostal,
        destAddress: r.destAddress || customer.address,
        destProvince: r.destCity ? r.destProvince : defaultProv,
      })),
    );
  };

  const handleClearCustomer = () => {
    searchSeqRef.current += 1;
    setSelectedCustomer(null);
    setCustomerSearch('');
    setCustomerSuggestions([]);
    setHasSearchedCustomers(false);
    setIsSearchingCustomers(false);
    setCustomerDropdownOpen(false);
    customerInputRef.current?.focus();
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, makeDefaultRow(selectedCustomer)]);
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
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r;
        if (field === 'category') {
          const nextCat = value as ProductCategory;
          const nextMin = getMinMarginPercent(nextCat);
          return {
            ...r,
            category: nextCat,
            requestedMarginPercent: r.marginManuallyEdited ? r.requestedMarginPercent : nextMin,
            marginBelowMinimum: r.marginManuallyEdited
              ? r.requestedMarginPercent < nextMin && r.marginBelowMinimum
              : false,
          };
        }
        return { ...r, [field]: value };
      }),
    );
  };

  const handleToggleMultipleLocations = (tempId: string, enabled: boolean) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r;
        if (enabled) {
          const existingSplits =
            r.splits.length > 0
              ? r.splits
              : [
                  createEmptySplit({
                    destinationProvince: r.destProvince || 'DKI Jakarta',
                    destinationCity: r.destCity || '',
                    postalCode: r.destPostalCode || '',
                    deliveryAddress: r.destAddress || '',
                    splitQty: Math.max(1, r.quantity || 1),
                  }),
                  createEmptySplit({
                    destinationProvince: 'Jawa Timur',
                    destinationCity: '',
                    postalCode: '',
                    deliveryAddress: '',
                    splitQty: 1,
                  }),
                ];
          const total = existingSplits.reduce((s, sp) => s + Math.max(1, sp.splitQty || 1), 0);
          return {
            ...r,
            hasMultipleLocations: true,
            splits: existingSplits,
            quantity: total,
          };
        }
        const firstSplit = r.splits[0];
        return {
          ...r,
          hasMultipleLocations: false,
          destProvince: firstSplit?.destinationProvince || r.destProvince,
          destCity: firstSplit?.destinationCity || r.destCity,
          destPostalCode: firstSplit?.postalCode || r.destPostalCode,
          destAddress: firstSplit?.deliveryAddress || r.destAddress,
          quantity: Math.max(1, r.quantity || 1),
        };
      }),
    );
  };

  const handleAddSplitToRow = (tempId: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r;
        const nextSplits = [
          ...r.splits,
          createEmptySplit({
            destinationProvince: r.destProvince || 'DKI Jakarta',
            splitQty: 1,
          }),
        ];
        const total = nextSplits.reduce((s, sp) => s + Math.max(1, sp.splitQty || 1), 0);
        return { ...r, splits: nextSplits, quantity: total };
      }),
    );
  };

  const handleUpdateSplitInRow = <K extends keyof DraftSplitLocation>(
    tempId: string,
    splitId: string,
    field: K,
    value: DraftSplitLocation[K],
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId) return r;
        const nextSplits = r.splits.map((sp) => {
          if (sp.tempSplitId !== splitId) return sp;
          const updated: DraftSplitLocation = { ...sp, [field]: value };
          if (field === 'destinationCity' && typeof value === 'string' && value.trim()) {
            updated.destinationProvince = guessProvinceFromCity(value);
          }
          return updated;
        });
        const total = nextSplits.reduce((s, sp) => s + Math.max(1, sp.splitQty || 1), 0);
        return { ...r, splits: nextSplits, quantity: total };
      }),
    );
  };

  const handleRemoveSplitFromRow = (tempId: string, splitId: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.tempId !== tempId || r.splits.length <= 1) return r;
        const nextSplits = r.splits.filter((sp) => sp.tempSplitId !== splitId);
        const total = nextSplits.reduce((s, sp) => s + Math.max(1, sp.splitQty || 1), 0);
        return { ...r, splits: nextSplits, quantity: total };
      }),
    );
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
      setFormError('Please search and select a valid corporate customer from the master list.');
      return;
    }

    const activeTopDays =
      selectedCustomer.topDays !== null && selectedCustomer.topDays !== undefined
        ? Number(selectedCustomer.topDays)
        : 0;

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row.category || !allowedCategories.all.includes(row.category)) {
        setFormError(
          `Item row #${i + 1} requires an active Product Category.`,
        );
        return;
      }
      const minMargin = getMinMarginPercent(row.category);
      if (!row.title.trim()) {
        setFormError(`Item row #${i + 1} requires an Item Request Title / Spec.`);
        return;
      }
      if (row.hasMultipleLocations) {
        if (row.splits.length === 0) {
          setFormError(`Item row #${i + 1} has Multiple Delivery Locations enabled — add at least 1 location split.`);
          return;
        }
        for (let sIdx = 0; sIdx < row.splits.length; sIdx += 1) {
          const sp = row.splits[sIdx];
          if (!sp.destinationCity.trim()) {
            setFormError(
              `Item row #${i + 1}, location split #${sIdx + 1} requires a Destination City.`,
            );
            return;
          }
          if (!sp.splitQty || sp.splitQty < 1) {
            setFormError(
              `Item row #${i + 1}, location split #${sIdx + 1} requires Split Qty of at least 1.`,
            );
            return;
          }
        }
      } else if (!row.quantity || row.quantity < 1) {
        setFormError(`Item row #${i + 1} quantity must be at least 1.`);
        return;
      }

      if (!Number.isFinite(row.requestedMarginPercent) || row.requestedMarginPercent < 0) {
        setFormError(`Item row #${i + 1} requires a valid Target Net Margin (%).`);
        return;
      }
      if (row.requestedMarginPercent < minMargin && !row.marginBelowMinimum) {
        setFormError(
          `Item row #${i + 1} (${row.category}) Target Net Margin ${row.requestedMarginPercent}% is below minimum ${minMargin}%. Increase margin or tick "Flag for Exception Approval".`,
        );
        return;
      }
      if (!row.estimatedQuotationDate) {
        setFormError(`Item row #${i + 1} requires an Estimated Quotation Date.`);
        return;
      }
    }

    const rfqId = `rfq-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const rfqItems: RfqItem[] = rows.map((row, idx) => {
      const itemId = `item-${Date.now()}-${idx}`;
      const skuId = `sku-${itemId}`;
      const { primary, all } = getPrimaryPicForCategory(row.category, users);
      const isCloud = row.category === 'Cloud';
      const cofPercent = calculateCofPercent(activeTopDays, row.category);

      const totalQty = row.hasMultipleLocations
        ? row.splits.reduce((s, sp) => s + Math.max(1, Number(sp.splitQty) || 1), 0)
        : Math.max(1, Number(row.quantity) || 1);

      const singleCity =
        row.destCity.trim() || getCityFromAddress(selectedCustomer.address) || 'Jakarta';
      const singlePostal =
        row.destPostalCode.trim() || getPostalFromAddress(selectedCustomer.address);
      const singleAddr = row.destAddress.trim() || selectedCustomer.address;

      const shipmentSplits: RfqShipmentSplit[] = row.hasMultipleLocations
        ? row.splits.map((sp, sIdx) => ({
            id: `split-${itemId}-${sIdx + 1}`,
            rfq_sku_item_id: skuId,
            rfq_id: rfqId,
            destination_province:
              sp.destinationProvince.trim() || guessProvinceFromCity(sp.destinationCity),
            destination_city: sp.destinationCity.trim(),
            postal_code: sp.postalCode.trim(),
            delivery_address: sp.deliveryAddress.trim(),
            split_qty: Math.max(1, Number(sp.splitQty) || 1),
            fulfillment_method: isCloud ? 'DROPSHIP' : 'WAREHOUSE',
            courier_service: null,
            base_rate_per_kg: 0,
            corporate_discount_pct: 0,
            use_insurance: false,
            wooden_packing: false,
            require_physical_pod: false,
            net_logistics_cost: 0,
            final_selling_price_unit: 0,
            final_selling_price_total: 0,
            created_at: nowIso,
          }))
        : [
            {
              id: `split-${itemId}-1`,
              rfq_sku_item_id: skuId,
              rfq_id: rfqId,
              destination_province:
                row.destProvince.trim() || guessProvinceFromCity(singleCity),
              destination_city: singleCity,
              postal_code: singlePostal,
              delivery_address: singleAddr,
              split_qty: totalQty,
              fulfillment_method: isCloud ? 'DROPSHIP' : 'WAREHOUSE',
              courier_service: null,
              base_rate_per_kg: 0,
              corporate_discount_pct: 0,
              use_insurance: false,
              wooden_packing: false,
              require_physical_pod: false,
              net_logistics_cost: 0,
              final_selling_price_unit: 0,
              final_selling_price_total: 0,
              created_at: nowIso,
            },
          ];

      return {
        id: itemId,
        category: row.category,
        assignedPicId: primary?.id ?? '',
        assignedPicName: all.length > 0 ? all.map((p) => p.name).join(', ') : 'Unassigned',
        assignedPicIds: all.map((p) => p.id),
        assignedPicNames: all.map((p) => p.name),
        title: row.title.trim(),
        originalItemName: row.title.trim(),
        blibliSku: row.blibliSku.trim() || undefined,
        salesNotes: row.salesNotes.trim() || undefined,
        quantity: totalQty,
        estimatedQuotationDate: row.estimatedQuotationDate,
        pricingStatus: 'Pending Pricing',
        cogsIdr: 0,
        lengthCm: isCloud ? 0 : 1,
        widthCm: isCloud ? 0 : 1,
        heightCm: isCloud ? 0 : 1,
        weightKg: isCloud ? 0 : 1,
        dgLevel: 0,
        isNonPhysical: isCloud,
        requestedMarginPercent: Number(row.requestedMarginPercent),
        markupPercent: Number(row.requestedMarginPercent),
        marginBelowMinimum: Boolean(
          row.requestedMarginPercent < getMinMarginPercent(row.category) && row.marginBelowMinimum,
        ),
        cofPercent,
        priceValidUntil: '',
        productNotes: '',
        attachments: [],
        isPriced: false,
        referenceImageName: row.referenceImageName,
        referenceImageUrl: row.referenceImageUrl,
        revisionRequested: false,
        revisionNote: '',
        hasMultipleLocations: row.hasMultipleLocations,
        shipmentSplits,
      };
    });

    const newRfq: RFQ = {
      id: rfqId,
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
      topDays: activeTopDays,
      negotiationRound: 0,
      revisionNumber: 0,
      revisionHistory: [],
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
      const res = await onCreateRfq(newRfq);
      if (res && typeof res === 'object' && res.ok === false) {
        setFormError(res.error || 'Failed to save RFQ and delivery splits to Supabase.');
        return;
      }
      setSuccessBanner(
        `${newRfq.rfqNumber} created and submitted (TOP ${activeTopDays} Days). Assigned Product PICs have been notified.`,
      );
      setRfqTitle('');
      setSelectedCustomer(null);
      setCustomerSearch('');
      setCustomerSuggestions([]);
      setHasSearchedCustomers(false);
      setHeaderRefImageName(undefined);
      setHeaderRefImageUrl(undefined);
      setRows([makeDefaultRow(null)]);
    } finally {
      setIsSubmitting(false);
    }
  };

  const trimmedQuery = customerSearch.trim();
  const showDropdown =
    customerDropdownOpen && !selectedCustomer && trimmedQuery.length > 0;

  return (
    <div className="space-y-4">
      {/* Combined Compact Page Header + RFQ Number Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-2 min-w-0">
        <div className="min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Create RFQ</h1>
          <p className="text-xs text-slate-500 truncate">
            Signed in as <span className="font-medium text-slate-700">{currentUser.name}</span> ·{' '}
            <span className="text-slate-600">{currentUser.email}</span>
            {currentUser.sector && ` · Sector: ${currentUser.sector}`}
          </p>
        </div>
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-slate-200 bg-white text-xs font-mono font-medium text-slate-700 tabular-nums shrink-0">
          {nextRfqNumber}
        </span>
      </div>

      {successBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-sm flex items-center justify-between gap-4">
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
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-2.5 text-sm">
          {formError}
        </div>
      )}

      <form noValidate onSubmit={handleSubmitRfq} className="space-y-4">
        {/* Compact Unified Header & Customer Information Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              RFQ Header &amp; Customer Information
            </h2>
          </div>

          {/* Row 1 — RFQ Title (*) + Corporate Customer (*) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 min-w-0">
              <label htmlFor="rfq-title" className="block text-xs font-medium text-slate-700 mb-1">
                RFQ Title <span className="text-rose-600">*</span>
              </label>
              <input
                id="rfq-title"
                type="text"
                value={rfqTitle}
                onChange={(e) => setRfqTitle(e.target.value)}
                placeholder="e.g., Enterprise Storage & Cloud Infrastructure Refresh"
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-6 min-w-0" ref={autocompleteRef}>
              <div className="relative">
                <label
                  htmlFor="customer-autocomplete"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Corporate Customer <span className="text-rose-600">*</span>
                </label>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={customerInputRef}
                    id="customer-autocomplete"
                    type="text"
                    value={customerSearch}
                    onFocus={() => {
                      if (!selectedCustomer && customerSearch.trim().length > 0) {
                        setCustomerDropdownOpen(true);
                      }
                    }}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      if (selectedCustomer) {
                        setSelectedCustomer(null);
                      }
                      setCustomerSearch(nextVal);
                      setCustomerDropdownOpen(nextVal.trim().length > 0);
                    }}
                    placeholder='Type company name or Customer ID, e.g. "Maju Bersama"...'
                    autoComplete="off"
                    className={`w-full h-9 rounded-lg border pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 ${
                      selectedCustomer
                        ? 'border-blue-300 bg-blue-50/30 font-medium'
                        : 'border-slate-300 bg-white'
                    }`}
                  />
                  {(selectedCustomer || customerSearch.length > 0) && (
                    <button
                      type="button"
                      onClick={handleClearCustomer}
                      aria-label="Reset customer selection"
                      title="Clear customer selection"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {showDropdown && (
                  <div className="absolute z-20 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                    {trimmedQuery.length < 2 ? (
                      <div className="px-4 py-3 text-xs text-slate-500">
                        Type at least 2 characters to search corporate customers...
                      </div>
                    ) : isSearchingCustomers ? (
                      <div className="px-4 py-3.5 text-xs text-slate-500 flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                        <span>Searching Customer Master...</span>
                      </div>
                    ) : customerSuggestions.length === 0 && hasSearchedCustomers ? (
                      <div className="px-4 py-3.5 text-xs text-slate-500">
                        No matching corporate customers found for &ldquo;{trimmedQuery}&rdquo;.
                      </div>
                    ) : (
                      <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                        {customerSuggestions.map((c) => {
                          const city = getCityFromAddress(c.address);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectCustomer(c)}
                              className="w-full text-left px-4 py-2.5 hover:bg-blue-50/70 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-slate-200 bg-slate-100 text-xs font-mono font-medium text-slate-700 tabular-nums shrink-0">
                                    {c.id}
                                  </span>
                                  <span className="text-sm font-medium text-slate-900 truncate min-w-0">
                                    {c.companyName}
                                  </span>
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-xs font-sans font-medium text-amber-800 shrink-0">
                                    {(c.topDays !== null && c.topDays !== undefined
                                      ? Number(c.topDays)
                                      : 0) === 0
                                      ? 'TOP 0 Days (CBD)'
                                      : `TOP ${Number(c.topDays)} Days`}
                                  </span>
                                </div>
                                <div
                                  className="text-xs text-slate-500 truncate min-w-0"
                                  title={c.picEmail}
                                >
                                  <span className="font-sans">{c.picEmail}</span>
                                  {city ? ` · ${city}` : ''}
                                </div>
                              </div>
                              <Check className="w-4 h-4 text-blue-600 opacity-0 group-hover:opacity-100 shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Compact Single Inline Pill Strip when Customer is Selected */}
              {selectedCustomer && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 min-w-0"
                  title={selectedCustomer.address}
                >
                  <span className="font-mono font-semibold text-blue-700 tabular-nums shrink-0">
                    {selectedCustomer.id}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-xs font-medium text-amber-800 shrink-0">
                    {(selectedCustomer.topDays !== null && selectedCustomer.topDays !== undefined
                      ? Number(selectedCustomer.topDays)
                      : 0) === 0
                      ? 'TOP 0 Days (CBD)'
                      : `TOP ${Number(selectedCustomer.topDays)} Days`}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate min-w-0" title={selectedCustomer.picEmail || '-'}>
                    {selectedCustomer.picEmail || '-'}
                  </span>
                  {getCityFromAddress(selectedCustomer.address) && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className="truncate shrink-0"
                        title={selectedCustomer.address}
                      >
                        {getCityFromAddress(selectedCustomer.address)}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Row 2 — Compact Metadata & Inline Reference Image Strip */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
            <div className="md:col-span-3 min-w-0">
              <label htmlFor="rfq-date" className="block text-xs font-medium text-slate-700 mb-1">
                RFQ Date
              </label>
              <input
                id="rfq-date"
                type="text"
                value={todayIso}
                readOnly
                className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-sans text-slate-600 cursor-not-allowed tabular-nums"
              />
            </div>

            <div className="md:col-span-4 min-w-0">
              <label
                htmlFor="sales-creator"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Sales Creator
              </label>
              <input
                id="sales-creator"
                type="text"
                value={currentUser.name}
                readOnly
                className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 cursor-not-allowed truncate"
              />
            </div>

            <div className="md:col-span-5 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1 min-w-0">
                <label
                  htmlFor="rfq-header-ref-image"
                  className="block text-xs font-medium text-slate-700 truncate"
                >
                  Reference Image (Optional)
                </label>
                <span className="text-[11px] text-slate-400 shrink-0">PNG, JPEG, WebP</span>
              </div>
              <div className="h-9 flex items-center gap-2.5 min-w-0 rounded-lg border border-slate-200 bg-slate-50/50 px-2">
                <label
                  htmlFor="rfq-header-ref-image"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer shrink-0"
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
                <div className="min-w-0 flex-1 truncate">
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
                    <span className="text-xs text-slate-400 truncate">No file attached</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Request Items Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                Request Line Items
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {allowedCategories.isPupukLocked
                  ? 'Pupuk sector policy: all requests are locked to the Pupuk category under Dedi Kurniawan.'
                  : 'Selecting a category automatically assigns the responsible Product PIC. Enable "Multiple Delivery Locations?" on any SKU to split quantities across cities.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Item Row</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3 min-w-[155px]">Category</th>
                  <th className="py-2.5 px-3 min-w-[160px]">Assigned Product PIC</th>
                  <th className="py-2.5 px-3 min-w-[270px]">Item Title, SKU &amp; Delivery Location</th>
                  <th className="py-2.5 px-3 w-28 min-w-[96px] text-center">Qty</th>
                  <th className="py-2.5 px-3 w-36 min-w-[135px]">Target Margin &amp; CoF</th>
                  <th className="py-2.5 px-3 w-36 min-w-[135px]">Est. Quotation Date</th>
                  <th className="py-2.5 px-3 w-32 min-w-[120px]">Reference Image</th>
                  <th className="py-2.5 px-3 w-12 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {rows.map((row) => {
                  const { all: assignedPics } = getPrimaryPicForCategory(row.category, users);
                  const minMargin = getMinMarginPercent(row.category);
                  const isBelowMin = row.requestedMarginPercent < minMargin;
                  const activeTopDays =
                    selectedCustomer &&
                    selectedCustomer.topDays !== null &&
                    selectedCustomer.topDays !== undefined
                      ? Number(selectedCustomer.topDays)
                      : 0;
                  const cofPreview = calculateCofPercent(activeTopDays, row.category);
                  const displayQty = row.hasMultipleLocations
                    ? row.splits.reduce((s, sp) => s + Math.max(1, sp.splitQty || 1), 0)
                    : row.quantity;

                  return (
                    <Fragment key={row.tempId}>
                      <tr className="align-top">
                        <td className="py-3 px-3 min-w-[155px]">
                          <select
                            value={row.category}
                            onChange={(e) =>
                              handleRowChange(
                                row.tempId,
                                'category',
                                e.target.value as ProductCategory,
                              )
                            }
                            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            {allowedCategories.all.length === 0 && (
                              <option value="">No active categories available</option>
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

                        <td className="py-3 px-3 min-w-[160px] max-w-[185px]">
                          {assignedPics.length === 0 ? (
                            <div className="text-xs text-amber-700 font-medium">
                              No PIC assigned
                            </div>
                          ) : (
                            <div className="space-y-1.5 min-w-0">
                              {assignedPics.map((pic) => (
                                <div key={pic.id} className="min-w-0">
                                  <div className="text-xs font-medium text-slate-900 truncate">
                                    {pic.name}
                                  </div>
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

                        <td className="py-3 px-3 min-w-[270px] space-y-2">
                          <input
                            type="text"
                            value={row.title}
                            onChange={(e) => handleRowChange(row.tempId, 'title', e.target.value)}
                            placeholder="Enter product name, model, or technical specs..."
                            className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={row.blibliSku}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'blibliSku', e.target.value)
                              }
                              placeholder="Blibli SKU / Ref (Optional)"
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-sans text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <input
                              type="text"
                              value={row.salesNotes}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'salesNotes', e.target.value)
                              }
                              placeholder="Sales notes for Product PIC..."
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </div>

                          {/* Multiple Delivery Locations? Toggle */}
                          <div className="pt-1 border-t border-slate-100 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={row.hasMultipleLocations}
                                  onChange={(e) =>
                                    handleToggleMultipleLocations(row.tempId, e.target.checked)
                                  }
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                />
                                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                                <span>Multiple Delivery Locations?</span>
                              </label>
                              {row.hasMultipleLocations && (
                                <span className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 tabular-nums">
                                  {row.splits.length} split{row.splits.length === 1 ? '' : 's'} · Total{' '}
                                  {displayQty}
                                </span>
                              )}
                            </div>

                            {!row.hasMultipleLocations && (
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                                <input
                                  type="text"
                                  value={row.destCity}
                                  onChange={(e) => {
                                    const nextCity = e.target.value;
                                    setRows((prev) =>
                                      prev.map((r) =>
                                        r.tempId === row.tempId
                                          ? {
                                              ...r,
                                              destCity: nextCity,
                                              destProvince: nextCity.trim()
                                                ? guessProvinceFromCity(nextCity)
                                                : r.destProvince,
                                            }
                                          : r,
                                      ),
                                    );
                                  }}
                                  placeholder="City (e.g. Jakarta Pusat)"
                                  className="sm:col-span-4 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                                <input
                                  type="text"
                                  value={row.destPostalCode}
                                  onChange={(e) =>
                                    handleRowChange(row.tempId, 'destPostalCode', e.target.value)
                                  }
                                  placeholder="Postal"
                                  className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                                <input
                                  type="text"
                                  value={row.destAddress}
                                  onChange={(e) =>
                                    handleRowChange(row.tempId, 'destAddress', e.target.value)
                                  }
                                  placeholder="Delivery Address..."
                                  className="sm:col-span-5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3 w-28 min-w-[96px]">
                          <input
                            type="number"
                            min={1}
                            readOnly={row.hasMultipleLocations}
                            value={displayQty}
                            onChange={(e) =>
                              handleRowChange(
                                row.tempId,
                                'quantity',
                                Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                              )
                            }
                            title={
                              row.hasMultipleLocations
                                ? 'Auto-summed from delivery splits below'
                                : 'Order quantity'
                            }
                            className={`w-full min-w-[96px] h-9 rounded-lg border px-2.5 text-sm font-medium text-center font-sans tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                              row.hasMultipleLocations
                                ? 'border-blue-200 bg-blue-50/70 text-blue-900 cursor-not-allowed'
                                : 'border-slate-300 bg-white text-slate-900'
                            }`}
                          />
                          {row.hasMultipleLocations && (
                            <div className="text-[10px] text-center text-blue-700 font-medium mt-1">
                              Auto-summed
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 w-36 min-w-[135px] space-y-1.5">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              step="0.1"
                              value={row.requestedMarginPercent}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  const nextVal = stepMarginPercent(
                                    row.requestedMarginPercent,
                                    e.key === 'ArrowUp' ? 0.1 : -0.1,
                                  );
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.tempId === row.tempId
                                        ? {
                                            ...r,
                                            requestedMarginPercent: nextVal,
                                            marginManuallyEdited: true,
                                          }
                                        : r,
                                    ),
                                  );
                                }
                              }}
                              onChange={(e) => {
                                const parsed = Number.parseFloat(e.target.value);
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.tempId === row.tempId
                                      ? {
                                          ...r,
                                          requestedMarginPercent: Number.isNaN(parsed)
                                            ? 0
                                            : roundMarginPercent(parsed),
                                          marginManuallyEdited: true,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              className={`w-20 h-9 rounded-lg border px-2 text-xs font-sans tabular-nums focus:outline-none focus:ring-2 ${
                                isBelowMin
                                  ? 'border-amber-400 bg-amber-50 text-amber-900 focus:ring-amber-500'
                                  : 'border-slate-300 bg-white text-slate-900 focus:ring-blue-600'
                              }`}
                            />
                            <span className="text-xs text-slate-500">%</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded-full border border-indigo-200 bg-indigo-50 text-[11px] font-sans font-medium text-indigo-800 whitespace-nowrap tabular-nums"
                              title={`CoF for TOP ${activeTopDays} Days (${row.category})`}
                            >
                              CoF {cofPreview.toFixed(2)}%
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              Min {minMargin}%
                            </span>
                          </div>
                          {isBelowMin && (
                            <div className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 space-y-1">
                              <div className="text-[11px] font-semibold text-amber-800">
                                Below min {minMargin}%
                              </div>
                              <label className="inline-flex items-center gap-1 text-[11px] text-amber-900 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={row.marginBelowMinimum}
                                  onChange={(e) =>
                                    handleRowChange(
                                      row.tempId,
                                      'marginBelowMinimum',
                                      e.target.checked,
                                    )
                                  }
                                  className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                                />
                                <span>Exception</span>
                              </label>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 w-36 min-w-[135px]">
                          <input
                            type="date"
                            value={row.estimatedQuotationDate}
                            onChange={(e) =>
                              handleRowChange(row.tempId, 'estimatedQuotationDate', e.target.value)
                            }
                            className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-sans text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </td>

                        <td className="py-3 px-3 w-32 min-w-[120px]">
                          <div className="space-y-1.5 min-w-0">
                            <label className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                              <ImagePlus className="w-3.5 h-3.5 text-slate-500" />
                              <span>{row.referenceImageName ? 'Replace' : 'Upload'}</span>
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
                              <div className="max-w-[120px] min-w-0">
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

                        <td className="py-3 px-3 w-12 text-center">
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

                      {/* Inline Expandable Multi-Location Splits Sub-Table */}
                      {row.hasMultipleLocations && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-4 py-3 border-t border-blue-100">
                            <div className="rounded-xl border border-blue-200 bg-white overflow-hidden">
                              <div className="px-3.5 py-2 bg-blue-50/70 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs font-semibold text-blue-900">
                                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                                  <span>
                                    Delivery Splits for &ldquo;{row.title.trim() || 'This SKU'}&rdquo;
                                  </span>
                                  <span className="text-[11px] font-normal text-blue-700">
                                    (Split Qty auto-sums into parent Qty: {displayQty})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAddSplitToRow(row.tempId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Add Split Location</span>
                                </button>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                    <tr>
                                      <th className="py-2 px-3 font-semibold w-44">Province</th>
                                      <th className="py-2 px-3 font-semibold w-44">
                                        Destination City <span className="text-rose-600">*</span>
                                      </th>
                                      <th className="py-2 px-3 font-semibold w-28">Postal Code</th>
                                      <th className="py-2 px-3 font-semibold">Delivery Address</th>
                                      <th className="py-2 px-3 font-semibold w-28 text-right">
                                        Split Qty <span className="text-rose-600">*</span>
                                      </th>
                                      <th className="py-2 px-3 font-semibold w-14 text-center">Del</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {row.splits.map((sp) => (
                                      <tr key={sp.tempSplitId}>
                                        <td className="py-2 px-3">
                                          <select
                                            value={sp.destinationProvince}
                                            onChange={(e) =>
                                              handleUpdateSplitInRow(
                                                row.tempId,
                                                sp.tempSplitId,
                                                'destinationProvince',
                                                e.target.value,
                                              )
                                            }
                                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                          >
                                            {INDONESIAN_PROVINCES.map((prov) => (
                                              <option key={prov} value={prov}>
                                                {prov}
                                              </option>
                                            ))}
                                          </select>
                                        </td>
                                        <td className="py-2 px-3">
                                          <input
                                            type="text"
                                            value={sp.destinationCity}
                                            onChange={(e) =>
                                              handleUpdateSplitInRow(
                                                row.tempId,
                                                sp.tempSplitId,
                                                'destinationCity',
                                                e.target.value,
                                              )
                                            }
                                            placeholder="e.g., Surabaya"
                                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                          />
                                        </td>
                                        <td className="py-2 px-3">
                                          <input
                                            type="text"
                                            value={sp.postalCode}
                                            onChange={(e) =>
                                              handleUpdateSplitInRow(
                                                row.tempId,
                                                sp.tempSplitId,
                                                'postalCode',
                                                e.target.value,
                                              )
                                            }
                                            placeholder="60271"
                                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                          />
                                        </td>
                                        <td className="py-2 px-3">
                                          <input
                                            type="text"
                                            value={sp.deliveryAddress}
                                            onChange={(e) =>
                                              handleUpdateSplitInRow(
                                                row.tempId,
                                                sp.tempSplitId,
                                                'deliveryAddress',
                                                e.target.value,
                                              )
                                            }
                                            placeholder="Street, building, branch name..."
                                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                          />
                                        </td>
                                        <td className="py-2 px-3">
                                          <input
                                            type="number"
                                            min={1}
                                            value={sp.splitQty}
                                            onChange={(e) =>
                                              handleUpdateSplitInRow(
                                                row.tempId,
                                                sp.tempSplitId,
                                                'splitQty',
                                                Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                                              )
                                            }
                                            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs font-semibold text-right tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                          />
                                        </td>
                                        <td className="py-2 px-3 text-center">
                                          <button
                                            type="button"
                                            disabled={row.splits.length <= 1}
                                            onClick={() =>
                                              handleRemoveSplitFromRow(row.tempId, sp.tempSplitId)
                                            }
                                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                                            title="Remove split"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-500">
              Total line items:{' '}
              <span className="font-sans font-semibold text-slate-900 tabular-nums">
                {rows.length}
              </span>
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium px-5 py-2 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <span>{isSubmitting ? 'Creating & Notifying...' : 'Create RFQ'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
