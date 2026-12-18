import {
  AppNotification,
  AppUser,
  Customer,
  ProductCategory,
  ProductCategoryConfig,
  ProductGroup,
  RFQ,
  SalesSector,
} from '../types/rfq';
import { getHoursAgoIso, getOffsetIsoDate, getTodayIsoDate, isUserActive } from '../utils/formatters';

export const INITIAL_PRODUCT_CATEGORIES: ProductCategoryConfig[] = [
  {
    id: 'cat-server-storage',
    name: 'Server Storage',
    productGroup: 'HICE',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-laptop',
    name: 'Laptop',
    productGroup: 'HICE',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-pc-accessories',
    name: 'PC & Accessories',
    productGroup: 'HICE',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-cloud',
    name: 'Cloud',
    productGroup: 'HICE',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-electrical',
    name: 'Electrical',
    productGroup: 'General Industrial',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-voucher-lm',
    name: 'Voucher & LM',
    productGroup: 'General Industrial',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-otomotif',
    name: 'Otomotif',
    productGroup: 'General Industrial',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-gadget',
    name: 'Gadget',
    productGroup: 'HICE',
    sectorAccess: 'NON_PUPUK',
    isActive: true,
  },
  {
    id: 'cat-pupuk',
    name: 'Pupuk',
    productGroup: 'General Industrial',
    sectorAccess: 'RESTRICTED_SECTOR',
    restrictedSector: 'Pupuk',
    isActive: true,
  },
];

export function isCategoryActive(
  category?: Pick<ProductCategoryConfig, 'isActive'> | null,
): boolean {
  return category ? category.isActive !== false : true;
}

export const HICE_CATEGORIES: ProductCategory[] = INITIAL_PRODUCT_CATEGORIES.filter(
  (c) => c.productGroup === 'HICE',
).map((c) => c.name);

export const GENERAL_INDUSTRIAL_CATEGORIES: ProductCategory[] = INITIAL_PRODUCT_CATEGORIES.filter(
  (c) => c.productGroup === 'General Industrial',
).map((c) => c.name);

export const PRODUCT_CATEGORIES: ProductCategory[] = INITIAL_PRODUCT_CATEGORIES.map((c) => c.name);

export function getAllowedCategoriesForSalesSector(
  sector?: SalesSector,
  categoryConfigs: ProductCategoryConfig[] = INITIAL_PRODUCT_CATEGORIES,
  activeOnly = false,
): {
  hice: ProductCategory[];
  generalIndustrial: ProductCategory[];
  all: ProductCategory[];
  isPupukLocked: boolean;
} {
  const sourceCategories = activeOnly
    ? categoryConfigs.filter((c) => isCategoryActive(c))
    : categoryConfigs;

  if (sector === 'Pupuk') {
    const pupukAllowed = sourceCategories.filter(
      (c) => c.sectorAccess === 'RESTRICTED_SECTOR' && c.restrictedSector === 'Pupuk',
    );
    const fallback =
      pupukAllowed.length > 0 || activeOnly
        ? pupukAllowed
        : [{ name: 'Pupuk', productGroup: 'General Industrial' as ProductGroup }];
    return {
      hice: fallback.filter((c) => c.productGroup === 'HICE').map((c) => c.name),
      generalIndustrial: fallback
        .filter((c) => c.productGroup === 'General Industrial')
        .map((c) => c.name),
      all: fallback.map((c) => c.name),
      isPupukLocked: true,
    };
  }

  const allowed = sourceCategories.filter((c) => {
    if (c.sectorAccess === 'NON_PUPUK') return true;
    if (c.sectorAccess === 'RESTRICTED_SECTOR') {
      return Boolean(sector && c.restrictedSector === sector);
    }
    return false;
  });

  const hice = allowed.filter((c) => c.productGroup === 'HICE').map((c) => c.name);
  const generalIndustrial = allowed
    .filter((c) => c.productGroup === 'General Industrial')
    .map((c) => c.name);

  return {
    hice,
    generalIndustrial,
    all: [...hice, ...generalIndustrial],
    isPupukLocked: false,
  };
}

export const SALES_SECTORS: SalesSector[] = ['FMCG', 'FSI', 'Pupuk', 'Services'];

export const PRODUCT_GROUPS: ProductGroup[] = ['HICE', 'General Industrial'];

export function getProductGroupForCategory(
  category: ProductCategory,
  categoryConfigs: ProductCategoryConfig[] = INITIAL_PRODUCT_CATEGORIES,
): ProductGroup {
  const found = categoryConfigs.find((c) => c.name === category);
  if (found) return found.productGroup;
  return HICE_CATEGORIES.includes(category) ? 'HICE' : 'General Industrial';
}

export function getCategoriesForUser(
  user: AppUser,
  categoryConfigs: ProductCategoryConfig[] = INITIAL_PRODUCT_CATEGORIES,
): ProductCategory[] {
  if (user.role === 'PRODUCT_PIC') {
    return user.assignedCategories ?? [];
  }
  if (user.role === 'PRODUCT_MANAGER') {
    const groups = user.productGroups ?? (user.productGroup ? [user.productGroup] : []);
    return categoryConfigs.filter((c) => groups.includes(c.productGroup)).map((c) => c.name);
  }
  if (
    user.role === 'VP_PRODUCT' ||
    user.role === 'B2B_HEAD' ||
    user.role === 'SUPER_ADMIN'
  ) {
    return categoryConfigs.map((c) => c.name);
  }
  return user.assignedCategories ?? [];
}

// A. SALES ORGANIZATION (5 Reps -> 4 Managers -> 2 VPs)
export const SALES_USERS: AppUser[] = [
  {
    id: 'sales-hendra',
    name: 'Hendra',
    email: 'hendra.sales@company.com',
    phone: '+62857-1006-5623',
    role: 'SALES',
    title: 'Sales Representative — FMCG',
    sector: 'FMCG',
  },
  {
    id: 'sales-eka',
    name: 'Eka Putri',
    email: 'eka.sales@company.com',
    phone: '+62812-8834-2190',
    role: 'SALES',
    title: 'Sales Representative — FSI',
    sector: 'FSI',
  },
  {
    id: 'sales-andi',
    name: 'Andi Pratama',
    email: 'andi.sales@company.com',
    phone: '+62811-9420-3318',
    role: 'SALES',
    title: 'Sales Representative — Pupuk',
    sector: 'Pupuk',
  },
  {
    id: 'sales-budi',
    name: 'Budi Santoso',
    email: 'budi.sales@company.com',
    phone: '+62813-7752-4091',
    role: 'SALES',
    title: 'Sales Representative — Services',
    sector: 'Services',
  },
  {
    id: 'sales-citra',
    name: 'Citra Lestari',
    email: 'citra.sales@company.com',
    phone: '+62856-9120-7482',
    role: 'SALES',
    title: 'Sales Representative — FMCG',
    sector: 'FMCG',
  },
];

export const SALES_MANAGER_USERS: AppUser[] = [
  {
    id: 'mgr-sales-fmcg',
    name: 'Manager Sales FMCG',
    email: 'mgr.fmcg@company.com',
    role: 'SALES_MANAGER',
    title: 'Sales Manager — FMCG Sector',
    sector: 'FMCG',
    sectors: ['FMCG'],
  },
  {
    id: 'mgr-sales-fsi',
    name: 'Manager Sales FSI',
    email: 'mgr.fsi@company.com',
    role: 'SALES_MANAGER',
    title: 'Sales Manager — FSI Sector',
    sector: 'FSI',
    sectors: ['FSI'],
  },
  {
    id: 'mgr-sales-pupuk',
    name: 'Manager Sales Pupuk',
    email: 'mgr.pupuk@company.com',
    role: 'SALES_MANAGER',
    title: 'Sales Manager — Pupuk Sector',
    sector: 'Pupuk',
    sectors: ['Pupuk'],
  },
  {
    id: 'mgr-sales-services',
    name: 'Manager Sales Services',
    email: 'mgr.services@company.com',
    role: 'SALES_MANAGER',
    title: 'Sales Manager — Services Sector',
    sector: 'Services',
    sectors: ['Services'],
  },
];

export const VP_SALES_USERS: AppUser[] = [
  {
    id: 'vp-sales-1',
    name: 'VP Sales 1 - Consumer & Finance',
    email: 'vp.sales1@company.com',
    role: 'VP_SALES',
    title: 'VP Sales — FMCG & FSI Divisions',
    sectors: ['FMCG', 'FSI'],
  },
  {
    id: 'vp-sales-2',
    name: 'VP Sales 2 - Agro & Services',
    email: 'vp.sales2@company.com',
    role: 'VP_SALES',
    title: 'VP Sales — Pupuk & Services Divisions',
    sectors: ['Pupuk', 'Services'],
  },
];

// B. PRODUCT ORGANIZATION (8 PICs across 2 Groups -> 2 Managers -> 1 VP)
// Rudi Hartono is pre-configured with 2 assignedCategories (Server Storage & Cloud)
export const PRODUCT_PIC_USERS: AppUser[] = [
  // Group 1: HICE
  {
    id: 'pic-server',
    name: 'Rudi Hartono',
    email: 'prod.server@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Server Storage & Cloud (HICE)',
    department: 'HICE',
    managerId: 'mgr-prod-hice',
    productGroup: 'HICE',
    assignedCategories: ['Server Storage', 'Cloud'],
  },
  {
    id: 'pic-laptop',
    name: 'Indra Gunawan',
    email: 'prod.laptop@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Laptop & Gadget (HICE)',
    department: 'HICE',
    managerId: 'mgr-prod-hice',
    productGroup: 'HICE',
    assignedCategories: ['Laptop', 'Gadget'],
  },
  {
    id: 'pic-pc',
    name: 'Joko Susilo',
    email: 'prod.pc@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — PC & Accessories (HICE)',
    department: 'HICE',
    managerId: 'mgr-prod-hice',
    productGroup: 'HICE',
    assignedCategories: ['PC & Accessories'],
  },
  {
    id: 'pic-cloud',
    name: 'Kartika Sari',
    email: 'prod.cloud@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Cloud (HICE)',
    department: 'HICE',
    managerId: 'mgr-prod-hice',
    productGroup: 'HICE',
    assignedCategories: ['Cloud'],
  },
  // Group 2: General Industrial
  {
    id: 'pic-electrical',
    name: 'Taufik Hidayat',
    email: 'prod.electrical@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Electrical (General Industrial)',
    department: 'General Industrial',
    managerId: 'mgr-prod-genind',
    productGroup: 'General Industrial',
    assignedCategories: ['Electrical'],
  },
  {
    id: 'pic-voucher',
    name: 'Sari Permata',
    email: 'prod.voucher@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Voucher & LM (General Industrial)',
    department: 'General Industrial',
    managerId: 'mgr-prod-genind',
    productGroup: 'General Industrial',
    assignedCategories: ['Voucher & LM'],
  },
  {
    id: 'pic-otomotif',
    name: 'Wahyu Nugroho',
    email: 'prod.otomotif@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Otomotif (General Industrial)',
    department: 'General Industrial',
    managerId: 'mgr-prod-genind',
    productGroup: 'General Industrial',
    assignedCategories: ['Otomotif'],
  },
  {
    id: 'pic-pupuk',
    name: 'Dedi Kurniawan',
    email: 'prod.pupuk@company.com',
    role: 'PRODUCT_PIC',
    title: 'Product PIC — Pupuk (General Industrial)',
    department: 'General Industrial',
    managerId: 'mgr-prod-genind',
    productGroup: 'General Industrial',
    assignedCategories: ['Pupuk'],
  },
];

export const PRODUCT_MANAGER_USERS: AppUser[] = [
  {
    id: 'mgr-prod-hice',
    name: 'Manager Product HICE',
    email: 'mgr.hice@company.com',
    role: 'PRODUCT_MANAGER',
    title: 'Product Manager — HICE Division',
    department: 'HICE',
    managerId: 'vp-product',
    productGroup: 'HICE',
    productGroups: ['HICE'],
  },
  {
    id: 'mgr-prod-genind',
    name: 'Manager Product General Industrial',
    email: 'mgr.genind@company.com',
    role: 'PRODUCT_MANAGER',
    title: 'Product Manager — General Industrial Division',
    department: 'General Industrial',
    managerId: 'vp-product',
    productGroup: 'General Industrial',
    productGroups: ['General Industrial'],
  },
];

export const VP_PRODUCT_USERS: AppUser[] = [
  {
    id: 'vp-product',
    name: 'VP Product',
    email: 'vp.product@company.com',
    role: 'VP_PRODUCT',
    title: 'VP Product — HICE & General Industrial',
    department: 'Product Division',
    managerId: 'b2b-head',
    productGroups: ['HICE', 'General Industrial'],
  },
];

// C. SALES ADMIN TEAM (4 PICs)
export const SALES_ADMIN_USERS: AppUser[] = [
  {
    id: 'sadmin-1',
    name: 'Rina Marlina',
    email: 'sadmin1@company.com',
    role: 'SALES_ADMIN',
    title: 'Sales Admin 1 — Quotation & Commercial Ops',
  },
  {
    id: 'sadmin-2',
    name: 'Dian Permatasari',
    email: 'sadmin2@company.com',
    role: 'SALES_ADMIN',
    title: 'Sales Admin 2 — Quotation & Commercial Ops',
  },
  {
    id: 'sadmin-3',
    name: 'Fajar Nugraha',
    email: 'sadmin3@company.com',
    role: 'SALES_ADMIN',
    title: 'Sales Admin 3 — Quotation & Commercial Ops',
  },
  {
    id: 'sadmin-4',
    name: 'Maya Anggraini',
    email: 'sadmin4@company.com',
    role: 'SALES_ADMIN',
    title: 'Sales Admin 4 — Quotation & Commercial Ops',
  },
];

// D. GLOBAL EXECUTIVE & ADMINISTRATION
export const B2B_HEAD_USERS: AppUser[] = [
  {
    id: 'b2b-head',
    name: 'B2B Head',
    email: 'b2b.head@company.com',
    role: 'B2B_HEAD',
    title: 'Head of B2B — Global Executive Overview (Read-Only)',
  },
];

export const SUPER_ADMIN_USERS: AppUser[] = [
  {
    id: 'super-admin',
    name: 'Super Admin',
    email: 'superadmin@company.com',
    role: 'SUPER_ADMIN',
    title: 'Global System & Procurement Administrator',
  },
];

export const DEFAULT_USER_PASSWORD = 'sarjay8b';

export const ALL_USERS: AppUser[] = [
  ...B2B_HEAD_USERS,
  ...SUPER_ADMIN_USERS,
  ...SALES_USERS,
  ...SALES_ADMIN_USERS,
  ...SALES_MANAGER_USERS,
  ...VP_SALES_USERS,
  ...PRODUCT_PIC_USERS,
  ...PRODUCT_MANAGER_USERS,
  ...VP_PRODUCT_USERS,
].map((user) => ({
  ...user,
  password: user.password ?? DEFAULT_USER_PASSWORD,
}));

export function getPicsForCategory(
  category: ProductCategory,
  users: AppUser[] = ALL_USERS,
): AppUser[] {
  return users.filter(
    (u) =>
      isUserActive(u) &&
      u.role === 'PRODUCT_PIC' &&
      (u.assignedCategories ?? []).includes(category),
  );
}

export function getPrimaryPicForCategory(
  category: ProductCategory,
  users: AppUser[] = ALL_USERS,
): {
  primary: AppUser | null;
  all: AppUser[];
} {
  const matching = getPicsForCategory(category, users);
  return {
    primary: matching[0] ?? null,
    all: matching,
  };
}

export function getPicRecipientsForCategory(
  category: ProductCategory,
  users: AppUser[] = ALL_USERS,
): AppUser[] {
  return getPicsForCategory(category, users);
}

export const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: 'CUST-001',
    companyName: 'PT Maju Bersama',
    address: 'Jl. Jend. Sudirman Kav. 52-53, SCBD, Jakarta Selatan 12190',
    picEmail: 'procurement@majubersama.co.id',
    topDays: 30,
  },
  {
    id: 'CUST-002',
    companyName: 'PT Nusantara Tech',
    address: 'Jl. HR Rasuna Said Blok X-5 Kav. 13, Kuningan, Jakarta Selatan 12950',
    picEmail: 'it.sourcing@nusantaratech.id',
    topDays: 60,
  },
  {
    id: 'CUST-003',
    companyName: 'PT Bank Sentosa Tbk',
    address: 'Menara Sentosa Lt. 18, Jl. MH Thamrin No. 28, Jakarta Pusat 10350',
    picEmail: 'vendor.mgmt@banksentosa.co.id',
    topDays: 60,
  },
  {
    id: 'CUST-004',
    companyName: 'PT Karya Digital',
    address: 'BSD Green Office Park Kav. 9, Tangerang Selatan, Banten 15345',
    picEmail: 'ops.purchasing@karyadigital.co.id',
    topDays: 14,
  },
  {
    id: 'CUST-005',
    companyName: 'PT Sinar Logistik',
    address: 'Jl. Yos Sudarso No. 89, Sunter Jaya, Jakarta Utara 14350',
    picEmail: 'infra.procure@sinarlogistik.id',
    topDays: 75,
  },
  {
    id: 'CUST-006',
    companyName: 'PT Petrokimia Mandiri',
    address: 'Jl. Ahmad Yani No. 120, Gresik, Jawa Timur 61119',
    picEmail: 'supplychain@petrokimiamandiri.co.id',
    topDays: 90,
  },
  {
    id: 'CUST-007',
    companyName: 'PT Retailindo Perkasa Tbk',
    address: 'Jl. Gatot Subroto Kav. 71-73, Pancoran, Jakarta Selatan 12870',
    picEmail: 'purchasing@retailindoperkasa.co.id',
    topDays: 0,
  },
  {
    id: 'CUST-008',
    companyName: 'PT Telkom Akses Digital',
    address: 'Jl. Letjen S. Parman Kav. 8, Slipi, Jakarta Barat 11440',
    picEmail: 'procurement.ops@telkomaksesdigital.id',
    topDays: 120,
  },
  {
    id: 'CUST-009',
    companyName: 'PT Astra Mitra Industri',
    address: 'Jl. Gaya Motor Raya No. 8, Sunter II, Jakarta Utara 14330',
    picEmail: 'vendor.desk@astramitra.co.id',
    topDays: 45,
  },
  {
    id: 'CUST-010',
    companyName: 'PT Medika Prima Sejahtera',
    address: 'Jl. Panjang No. 45, Kebon Jeruk, Jakarta Barat 11530',
    picEmail: 'sourcing@medikaprima.co.id',
    topDays: 60,
  },
];

function makeRfqNumber(isoDate: string, seq: number): string {
  return `RFQ-${isoDate.replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
}

function makeSampleDiagramDataUrl(
  heading: string,
  subHeading: string,
  blocks: Array<{ code: string; label: string; metric: string }>,
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cards = blocks
    .slice(0, 3)
    .map((b, i) => {
      const x = 48 + i * 244;
      return `
        <rect x="${x}" y="138" width="224" height="190" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
        <rect x="${x}" y="138" width="224" height="36" rx="10" fill="#1e293b"/>
        <text x="${x + 16}" y="161" font-family="monospace" font-size="13" font-weight="bold" fill="#93c5fd">${esc(b.code)}</text>
        <text x="${x + 16}" y="206" font-family="sans-serif" font-size="15" font-weight="bold" fill="#0f172a">${esc(b.label)}</text>
        <text x="${x + 16}" y="236" font-family="monospace" font-size="13" fill="#475569">${esc(b.metric)}</text>
        <line x1="${x + 16}" y1="262" x2="${x + 208}" y2="262" stroke="#e2e8f0" stroke-width="1.5"/>
        <text x="${x + 16}" y="294" font-family="sans-serif" font-size="12" fill="#2563eb">Customer Spec Reference</text>
      `;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="820" height="420" viewBox="0 0 820 420">
    <rect width="820" height="420" fill="#f8fafc"/>
    <rect x="24" y="24" width="772" height="372" rx="14" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="2"/>
    <rect x="24" y="24" width="772" height="80" rx="14" fill="#0f172a"/>
    <text x="48" y="60" font-family="sans-serif" font-size="20" font-weight="bold" fill="#ffffff">${esc(heading)}</text>
    <text x="48" y="84" font-family="monospace" font-size="13" fill="#94a3b8">${esc(subHeading)}</text>
    ${cards}
    <text x="48" y="370" font-family="monospace" font-size="12" fill="#64748b">BFBPerjuangan Technical Reference Diagram · Attach visual customer specs during RFQ creation</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildSeedRfqs(): RFQ[] {
  const today = getTodayIsoDate();
  const minus1 = getOffsetIsoDate(-1);
  const minus3 = getOffsetIsoDate(-3);
  const minus4 = getOffsetIsoDate(-4);
  const minus8 = getOffsetIsoDate(-8);
  const minus12 = getOffsetIsoDate(-12);
  const minus18 = getOffsetIsoDate(-18);
  const validPlus14 = getOffsetIsoDate(14);
  const validPlus21 = getOffsetIsoDate(21);
  const estPlus3 = getOffsetIsoDate(3);
  const estPlus5 = getOffsetIsoDate(5);

  return [
    // 0. Created < 1h ago (Editable 24h window!) — Andi Pratama (Pupuk) -> Pupuk category assigned to Dedi Kurniawan
    {
      id: 'rfq-seed-pupuk-dedi',
      rfqNumber: 'RFQ-20261212-006',
      title: 'NPK Phonska & Urea Subsidized Agro-Supply Batch Q1',
      createdDate: today,
      createdAt: getHoursAgoIso(0.6), // < 1 hour ago -> Editable within 24h
      updatedAt: getHoursAgoIso(0.6),
      salesId: 'sales-andi',
      salesName: 'Andi Pratama',
      salesEmail: 'andi.sales@company.com',
      salesSector: 'Pupuk',
      customerId: 'CUST-001',
      customerName: 'PT Maju Bersama',
      customerAddress: 'Jl. Jend. Sudirman Kav. 52-53, SCBD, Jakarta Selatan 12190',
      customerPicEmail: 'procurement@majubersama.co.id',
      status: 'Submitted',
      hasRevisionRequest: false,
      acceptedByPicIds: [],
      quotations: [],
      items: [
        {
          id: 'item-seed-pupuk-dedi-a',
          category: 'Pupuk',
          assignedPicId: 'pic-pupuk',
          assignedPicName: 'Dedi Kurniawan',
          title: 'Pupuk NPK Phonska 15-15-15 Granular (50 kg / Bag)',
          quantity: 400,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          cogsIdr: 0,
          lengthCm: 1,
          widthCm: 1,
          heightCm: 1,
          weightKg: 1,
          isNonPhysical: false,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          referenceImageName: 'npk-phonska-pallet-spec.svg',
          referenceImageUrl: makeSampleDiagramDataUrl(
            'NPK Phonska 15-15-15 Pallet & Packaging Spec',
            'REF-PUPUK-006 · 400 Bags @ 50 kg (20 Ton Total)',
            [
              { code: 'BAG-SPEC', label: 'Woven PP + Inner PE', metric: '50 kg / Bag · Sealed' },
              { code: 'PALLET', label: '40 Bags / Wooden Pallet', metric: '10 Pallets Required' },
              { code: 'DELIVERY', label: 'Curah / Forklift Dock', metric: 'Jakarta Selatan Site' },
            ],
          ),
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-pupuk-dedi-b',
          category: 'Pupuk',
          assignedPicId: 'pic-pupuk',
          assignedPicName: 'Dedi Kurniawan',
          title: 'Pupuk Urea Prill Nitrogen 46% Bulk Palletized (50 kg / Bag)',
          quantity: 250,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          cogsIdr: 0,
          lengthCm: 1,
          widthCm: 1,
          heightCm: 1,
          weightKg: 1,
          isNonPhysical: false,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 1. Created < 2h ago (Editable 24h window!) — Andi Pratama (Pupuk) — Partial Quotation Sample
    {
      id: 'rfq-seed-partial-5',
      rfqNumber: 'RFQ-20261212-005',
      title: 'Urgent Core SAN Storage & Branch Workstation Rollout',
      createdDate: today,
      createdAt: getHoursAgoIso(1.5), // < 2 hours ago -> Edit Window ~22h 30m left
      updatedAt: getHoursAgoIso(0.5),
      salesId: 'sales-andi',
      salesName: 'Andi Pratama',
      salesEmail: 'andi.sales@company.com',
      salesSector: 'Pupuk',
      customerId: 'CUST-003',
      customerName: 'PT Bank Sentosa Tbk',
      customerAddress: 'Menara Sentosa Lt. 18, Jl. MH Thamrin No. 28, Jakarta Pusat 10350',
      customerPicEmail: 'vendor.mgmt@banksentosa.co.id',
      status: 'Partially Priced',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(0.8),
      acceptedBy: 'Rudi Hartono',
      acceptedByPicIds: ['pic-server'],
      quotations: [],
      items: [
        {
          id: 'item-seed-partial-5a',
          category: 'Server Storage',
          assignedPicId: 'pic-server',
          assignedPicName: 'Rudi Hartono',
          title: 'Enterprise SAN Storage Array 96TB NVMe Dual-Controller + Redundant Fabric',
          quantity: 2,
          estimatedQuotationDate: today,
          pricingStatus: 'Priced',
          acceptedAt: getHoursAgoIso(0.8), // 0.7h after createdAt -> Session 1 (0-4h)
          acceptedBy: 'Rudi Hartono',
          cogsIdr: 185000000,
          lengthCm: 88,
          widthCm: 48,
          heightCm: 18,
          weightKg: 32,
          isNonPhysical: false,
          shippingType: 'VIA_WAREHOUSE',
          priceValidUntil: validPlus21,
          productNotes: 'Stock allocated in Jakarta DC warehouse. Urgent 2-day delivery confirmed.',
          attachments: [
            {
              id: 'att-seed-partial-5a',
              name: 'SAN_96TB_Spec_Quote.pdf',
              size: 512000,
              type: 'application/pdf',
            },
          ],
          isPriced: true,
          pricedByPicName: 'Rudi Hartono',
          referenceImageName: 'san-96tb-rack-topology.svg',
          referenceImageUrl: makeSampleDiagramDataUrl(
            'Enterprise SAN 96TB Rack & Fabric Topology',
            'REF-PARTIAL-005 · PT Bank Sentosa Tbk · 2x Dual-Controller Nodes',
            [
              { code: 'RACK-U12', label: 'Primary SAN Array #1', metric: '2U · 48TB NVMe · 32kg' },
              { code: 'RACK-U15', label: 'Redundant SAN #2', metric: '2U · 48TB NVMe · 32kg' },
              { code: 'FC-FAB', label: 'Dual 32Gb FC Switch', metric: 'Active-Active Multipath' },
            ],
          ),
          markupPercent: 15,
          sellingPriceIdr: 212750000,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-partial-5b',
          category: 'PC & Accessories',
          assignedPicId: 'pic-pc',
          assignedPicName: 'Joko Susilo',
          title: 'Branch Teller Desktop i5 / 16GB / 512GB + Dual Display Bundle',
          quantity: 30,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          cogsIdr: 0,
          lengthCm: 1,
          widthCm: 1,
          heightCm: 1,
          weightKg: 1,
          isNonPhysical: false,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 2. Created < 2h ago (Editable 24h window!) — Hendra (FMCG) — General Industrial (Electrical + Voucher & LM)
    {
      id: 'rfq-seed-fmcg-1',
      rfqNumber: makeRfqNumber(today, 1),
      title: 'FMCG Distribution Hub Panel Electrical & Dealer Incentive LM',
      createdDate: today,
      createdAt: getHoursAgoIso(5.2), // Still < 24h editable window
      updatedAt: getHoursAgoIso(0.8),
      salesId: 'sales-hendra',
      salesName: 'Hendra',
      salesEmail: 'hendra.sales@company.com',
      salesSector: 'FMCG',
      customerId: 'CUST-001',
      customerName: 'PT Maju Bersama',
      customerAddress: 'Jl. Jend. Sudirman Kav. 52-53, SCBD, Jakarta Selatan 12190',
      customerPicEmail: 'procurement@majubersama.co.id',
      status: 'Priced / On Process',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(4.4),
      acceptedBy: 'Taufik Hidayat',
      acceptedByPicIds: ['pic-electrical', 'pic-voucher'],
      quotations: [],
      items: [
        {
          id: 'item-seed-fmcg-1a',
          category: 'Electrical',
          assignedPicId: 'pic-electrical',
          assignedPicName: 'Taufik Hidayat',
          title: 'Industrial 3-Phase Distribution Panel & UPS Backup 40kVA',
          quantity: 3,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Priced',
          acceptedAt: getHoursAgoIso(4.4), // 0.8h elapsed -> Session 1
          acceptedBy: 'Taufik Hidayat',
          cogsIdr: 78000000,
          lengthCm: 120,
          widthCm: 80,
          heightCm: 180,
          weightKg: 165,
          isNonPhysical: false,
          shippingType: 'DIRECT_DROPSHIP',
          priceValidUntil: validPlus14,
          productNotes: 'Includes factory acceptance test & installation supervision.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Taufik Hidayat',
          markupPercent: 14,
          sellingPriceIdr: 88920000,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-fmcg-1b',
          category: 'Voucher & LM',
          assignedPicId: 'pic-voucher',
          assignedPicName: 'Sari Permata',
          title: 'Corporate Gold Bar LM 10g & Retail Gift Voucher Q4 Rewards',
          quantity: 50,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Priced',
          acceptedAt: getHoursAgoIso(0.9), // 4.3h elapsed -> Session 2 (4-8h)
          acceptedBy: 'Sari Permata',
          cogsIdr: 15800000,
          lengthCm: 12,
          widthCm: 8,
          heightCm: 2,
          weightKg: 0.1,
          isNonPhysical: false,
          shippingType: 'VIA_WAREHOUSE',
          priceValidUntil: validPlus14,
          productNotes: 'Certified Antam packaging with serialized sleeve.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Sari Permata',
          markupPercent: 8,
          sellingPriceIdr: 17064000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 3. Created > 48 hours ago (Edit Window Expired >24h!) — Andi Pratama (Pupuk) — Accepted
    {
      id: 'rfq-seed-expired-edit',
      rfqNumber: makeRfqNumber(minus3, 1),
      title: 'Plant Telemetry Cloud & Field Operations Laptop Batch',
      createdDate: minus3,
      createdAt: getHoursAgoIso(56), // > 48 hours ago -> Edit Window Expired (>24h)
      updatedAt: getHoursAgoIso(18),
      salesId: 'sales-andi',
      salesName: 'Andi Pratama',
      salesEmail: 'andi.sales@company.com',
      salesSector: 'Pupuk',
      customerId: 'CUST-002',
      customerName: 'PT Nusantara Tech',
      customerAddress: 'Jl. HR Rasuna Said Blok X-5 Kav. 13, Kuningan, Jakarta Selatan 12950',
      customerPicEmail: 'it.sourcing@nusantaratech.id',
      status: 'Accepted',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(46),
      acceptedBy: 'Indra Gunawan',
      acceptedByPicIds: ['pic-laptop', 'pic-cloud'],
      quotations: [],
      items: [
        {
          id: 'item-seed-exp-1a',
          category: 'Laptop',
          assignedPicId: 'pic-laptop',
          assignedPicName: 'Indra Gunawan',
          title: 'Ruggedized Field Laptop 14" Core Ultra 7 / 32GB / 1TB NVMe',
          quantity: 20,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          acceptedAt: getHoursAgoIso(46), // 10h elapsed -> Session 3 (8-12h)
          acceptedBy: 'Indra Gunawan',
          cogsIdr: 0,
          lengthCm: 1,
          widthCm: 1,
          heightCm: 1,
          weightKg: 1,
          isNonPhysical: false,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-exp-1b',
          category: 'Cloud',
          assignedPicId: 'pic-cloud',
          assignedPicName: 'Kartika Sari',
          title: 'IoT Telemetry Cloud Ingestion & Analytics Subscription (12 Months)',
          quantity: 1,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          acceptedAt: getHoursAgoIso(29.5), // 26.5h elapsed -> Overdue (>24h)
          acceptedBy: 'Kartika Sari',
          cogsIdr: 0,
          lengthCm: 0,
          widthCm: 0,
          heightCm: 0,
          weightKg: 0,
          isNonPhysical: true,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 4. FSI Sector (Eka Putri) — Win — HICE (Cloud + Server Storage)
    {
      id: 'rfq-seed-fsi-win',
      rfqNumber: makeRfqNumber(minus4, 1),
      title: 'Core Banking Zero-Trust Cloud & Disaster Recovery Array',
      createdDate: minus4,
      createdAt: getHoursAgoIso(96),
      updatedAt: getHoursAgoIso(24),
      salesId: 'sales-eka',
      salesName: 'Eka Putri',
      salesEmail: 'eka.sales@company.com',
      salesSector: 'FSI',
      customerId: 'CUST-003',
      customerName: 'PT Bank Sentosa Tbk',
      customerAddress: 'Menara Sentosa Lt. 18, Jl. MH Thamrin No. 28, Jakarta Pusat 10350',
      customerPicEmail: 'vendor.mgmt@banksentosa.co.id',
      status: 'Win',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(82),
      acceptedBy: 'Kartika Sari',
      acceptedByPicIds: ['pic-cloud', 'pic-server'],
      quotationGeneratedAt: `${minus4}T15:00:00`,
      includeTaxPpn: true,
      quotations: [
        {
          id: 'quo-seed-fsi-b1',
          quotationNumber: `QUO-${minus4.replace(/-/g, '')}-001-B1`,
          batchNumber: 1,
          createdAt: `${minus4}T15:00:00`,
          includeTaxPpn: true,
          itemIds: ['item-seed-fsi-a', 'item-seed-fsi-b'],
          subtotalIdr: 821200000,
          ppnIdr: 90332000,
          totalIdr: 911532000,
        },
      ],
      winLossReason: 'Approved by IT Security & Risk Committee with 3-year SLA lock.',
      items: [
        {
          id: 'item-seed-fsi-a',
          category: 'Cloud',
          assignedPicId: 'pic-cloud',
          assignedPicName: 'Kartika Sari',
          title: 'Zero-Trust Cloud Access Enterprise License (500 Seats / 1 Year)',
          quantity: 500,
          estimatedQuotationDate: minus1,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(82), // 14h elapsed -> Session 4 (12-16h)
          acceptedBy: 'Kartika Sari',
          quotedBatchNumber: `QUO-${minus4.replace(/-/g, '')}-001-B1`,
          cogsIdr: 680000,
          lengthCm: 0,
          widthCm: 0,
          heightCm: 0,
          weightKg: 0,
          isNonPhysical: true,
          priceValidUntil: validPlus21,
          productNotes: 'Digital license activation within 24 hours.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Kartika Sari',
          markupPercent: 18,
          sellingPriceIdr: 802400,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-fsi-b',
          category: 'Server Storage',
          assignedPicId: 'pic-server',
          assignedPicName: 'Rudi Hartono',
          title: '2U DR Replication Storage Node 48TB SAS',
          quantity: 2,
          estimatedQuotationDate: minus1,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(84), // 12h elapsed -> Session 4 (12-16h)
          acceptedBy: 'Rudi Hartono',
          quotedBatchNumber: `QUO-${minus4.replace(/-/g, '')}-001-B1`,
          cogsIdr: 185000000,
          lengthCm: 86,
          widthCm: 48,
          heightCm: 9,
          weightKg: 26,
          isNonPhysical: false,
          priceValidUntil: validPlus21,
          productNotes: 'Dual redundant PSU & rack mount kit included.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Rudi Hartono',
          markupPercent: 13.5,
          sellingPriceIdr: 210000000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 5. FSI Sector (Eka Putri) — Submitted today (<2h ago)
    {
      id: 'rfq-seed-fsi-2',
      rfqNumber: makeRfqNumber(today, 2),
      title: 'Branch Security Desk PC & Queue Monitor Refresh',
      createdDate: today,
      createdAt: getHoursAgoIso(17.2), // Unaccepted for 17.2h -> Session 5 (16-20h) live ticking!
      updatedAt: getHoursAgoIso(17.2),
      salesId: 'sales-eka',
      salesName: 'Eka Putri',
      salesEmail: 'eka.sales@company.com',
      salesSector: 'FSI',
      customerId: 'CUST-003',
      customerName: 'PT Bank Sentosa Tbk',
      customerAddress: 'Menara Sentosa Lt. 18, Jl. MH Thamrin No. 28, Jakarta Pusat 10350',
      customerPicEmail: 'vendor.mgmt@banksentosa.co.id',
      status: 'Submitted',
      hasRevisionRequest: false,
      acceptedByPicIds: [],
      quotations: [],
      items: [
        {
          id: 'item-seed-fsi-2a',
          category: 'PC & Accessories',
          assignedPicId: 'pic-pc',
          assignedPicName: 'Joko Susilo',
          title: 'Mini PC Core i5 / 16GB / 512GB + VESA Mount',
          quantity: 40,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Pending Pricing',
          cogsIdr: 0,
          lengthCm: 1,
          widthCm: 1,
          heightCm: 1,
          weightKg: 1,
          isNonPhysical: false,
          priceValidUntil: '',
          productNotes: '',
          attachments: [],
          isPriced: false,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 6. Services Sector (Budi Santoso) — On-Going Negotiation (Otomotif + Electrical)
    {
      id: 'rfq-seed-services-1',
      rfqNumber: makeRfqNumber(minus1, 1),
      title: 'Logistics Fleet Operational Vehicles & Depot EV Chargers',
      createdDate: minus1,
      createdAt: getHoursAgoIso(28), // >24h ago
      updatedAt: getHoursAgoIso(3),
      salesId: 'sales-budi',
      salesName: 'Budi Santoso',
      salesEmail: 'budi.sales@company.com',
      salesSector: 'Services',
      customerId: 'CUST-005',
      customerName: 'PT Sinar Logistik',
      customerAddress: 'Jl. Yos Sudarso No. 89, Sunter Jaya, Jakarta Utara 14350',
      customerPicEmail: 'infra.procure@sinarlogistik.id',
      status: 'On-Going Negotiation',
      hasRevisionRequest: true,
      revisionSummary: 'Customer requested fleet discount on 4 units of commercial vans.',
      acceptedAt: getHoursAgoIso(7),
      acceptedBy: 'Wahyu Nugroho',
      acceptedByPicIds: ['pic-otomotif', 'pic-electrical'],
      quotationGeneratedAt: `${minus1}T16:10:00`,
      includeTaxPpn: true,
      quotations: [
        {
          id: 'quo-seed-srv-b1',
          quotationNumber: `QUO-${minus1.replace(/-/g, '')}-001-B1`,
          batchNumber: 1,
          createdAt: `${minus1}T16:10:00`,
          includeTaxPpn: true,
          itemIds: ['item-seed-srv-a', 'item-seed-srv-b'],
          subtotalIdr: 1476000000,
          ppnIdr: 162360000,
          totalIdr: 1638360000,
        },
      ],
      items: [
        {
          id: 'item-seed-srv-a',
          category: 'Otomotif',
          assignedPicId: 'pic-otomotif',
          assignedPicName: 'Wahyu Nugroho',
          title: 'Commercial Blind Van Fleet Unit 1.5L + GPS Telematics',
          quantity: 4,
          estimatedQuotationDate: estPlus5,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(7), // 21h elapsed -> Session 6 (20-24h)
          acceptedBy: 'Wahyu Nugroho',
          quotedBatchNumber: `QUO-${minus1.replace(/-/g, '')}-001-B1`,
          cogsIdr: 295000000,
          lengthCm: 440,
          widthCm: 170,
          heightCm: 190,
          weightKg: 1320,
          isNonPhysical: false,
          priceValidUntil: validPlus21,
          productNotes: 'On-the-road Jakarta registration included.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Wahyu Nugroho',
          markupPercent: 10,
          sellingPriceIdr: 324500000,
          revisionRequested: true,
          revisionNote: 'Client target Rp 312M/unit for 4-unit fleet commitment.',
        },
        {
          id: 'item-seed-srv-b',
          category: 'Electrical',
          assignedPicId: 'pic-electrical',
          assignedPicName: 'Taufik Hidayat',
          title: 'Commercial AC Dual-Port Depot Charger 22kW + Surge Protection',
          quantity: 4,
          estimatedQuotationDate: estPlus5,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(10), // 18h elapsed -> Session 5 (16-20h)
          acceptedBy: 'Taufik Hidayat',
          quotedBatchNumber: `QUO-${minus1.replace(/-/g, '')}-001-B1`,
          cogsIdr: 38000000,
          lengthCm: 55,
          widthCm: 40,
          heightCm: 140,
          weightKg: 48,
          isNonPhysical: false,
          priceValidUntil: validPlus21,
          productNotes: 'IP54 outdoor enclosure.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Taufik Hidayat',
          markupPercent: 17.1,
          sellingPriceIdr: 44500000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 7. FMCG Sector (Citra Lestari) — Win
    {
      id: 'rfq-seed-citra-win',
      rfqNumber: makeRfqNumber(minus8, 1),
      title: 'Sales Force Tablet & Mobile Ultrabook Rollout',
      createdDate: minus8,
      createdAt: getHoursAgoIso(192),
      updatedAt: getHoursAgoIso(72),
      salesId: 'sales-citra',
      salesName: 'Citra Lestari',
      salesEmail: 'citra.sales@company.com',
      salesSector: 'FMCG',
      customerId: 'CUST-004',
      customerName: 'PT Karya Digital',
      customerAddress: 'BSD Green Office Park Kav. 9, Tangerang Selatan, Banten 15345',
      customerPicEmail: 'ops.purchasing@karyadigital.co.id',
      status: 'Win',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(189),
      acceptedBy: 'Indra Gunawan',
      acceptedByPicIds: ['pic-laptop'],
      quotationGeneratedAt: `${minus8}T14:00:00`,
      includeTaxPpn: true,
      quotations: [
        {
          id: 'quo-seed-citra-b1',
          quotationNumber: `QUO-${minus8.replace(/-/g, '')}-001-B1`,
          batchNumber: 1,
          createdAt: `${minus8}T14:00:00`,
          includeTaxPpn: true,
          itemIds: ['item-seed-citra-a'],
          subtotalIdr: 476100000,
          ppnIdr: 52371000,
          totalIdr: 528471000,
        },
      ],
      winLossReason: 'Fast 3-day delivery SLA won national rollout contract.',
      items: [
        {
          id: 'item-seed-citra-a',
          category: 'Laptop',
          assignedPicId: 'pic-laptop',
          assignedPicName: 'Indra Gunawan',
          title: 'Business Ultrabook 14" Core Ultra 5 / 16GB / 512GB + LTE',
          quantity: 18,
          estimatedQuotationDate: minus4,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(189),
          acceptedBy: 'Indra Gunawan',
          quotedBatchNumber: `QUO-${minus8.replace(/-/g, '')}-001-B1`,
          cogsIdr: 23000000,
          lengthCm: 36,
          widthCm: 25,
          heightCm: 5,
          weightKg: 1.9,
          isNonPhysical: false,
          priceValidUntil: validPlus14,
          productNotes: 'Pre-imaged with corporate MDM profile.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Indra Gunawan',
          markupPercent: 15,
          sellingPriceIdr: 26450000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 8. Services Sector (Budi Santoso) — Loss
    {
      id: 'rfq-seed-budi-loss',
      rfqNumber: makeRfqNumber(minus12, 1),
      title: 'Regional Call Center AIO Desktop & Voucher Incentive',
      createdDate: minus12,
      createdAt: getHoursAgoIso(288),
      updatedAt: getHoursAgoIso(120),
      salesId: 'sales-budi',
      salesName: 'Budi Santoso',
      salesEmail: 'budi.sales@company.com',
      salesSector: 'Services',
      customerId: 'CUST-005',
      customerName: 'PT Sinar Logistik',
      customerAddress: 'Jl. Yos Sudarso No. 89, Sunter Jaya, Jakarta Utara 14350',
      customerPicEmail: 'infra.procure@sinarlogistik.id',
      status: 'Loss',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(270),
      acceptedBy: 'Joko Susilo',
      acceptedByPicIds: ['pic-pc', 'pic-voucher'],
      quotationGeneratedAt: `${minus12}T16:00:00`,
      includeTaxPpn: true,
      quotations: [
        {
          id: 'quo-seed-budi-b1',
          quotationNumber: `QUO-${minus12.replace(/-/g, '')}-001-B1`,
          batchNumber: 1,
          createdAt: `${minus12}T16:00:00`,
          includeTaxPpn: true,
          itemIds: ['item-seed-budi-a', 'item-seed-budi-b'],
          subtotalIdr: 429000000,
          ppnIdr: 47190000,
          totalIdr: 476190000,
        },
      ],
      winLossReason: 'Customer opted for 36-month hardware leasing vendor.',
      items: [
        {
          id: 'item-seed-budi-a',
          category: 'PC & Accessories',
          assignedPicId: 'pic-pc',
          assignedPicName: 'Joko Susilo',
          title: 'All-in-One Desktop 23.8" + USB Headset',
          quantity: 30,
          estimatedQuotationDate: minus8,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(278),
          acceptedBy: 'Joko Susilo',
          quotedBatchNumber: `QUO-${minus12.replace(/-/g, '')}-001-B1`,
          cogsIdr: 10800000,
          lengthCm: 58,
          widthCm: 45,
          heightCm: 20,
          weightKg: 7.4,
          isNonPhysical: false,
          priceValidUntil: validPlus14,
          productNotes: 'Standard 3Y onsite warranty.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Joko Susilo',
          markupPercent: 14,
          sellingPriceIdr: 12300000,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-budi-b',
          category: 'Voucher & LM',
          assignedPicId: 'pic-voucher',
          assignedPicName: 'Sari Permata',
          title: 'Digital E-Voucher Employee Recognition Pack (Rp 500k)',
          quantity: 100,
          estimatedQuotationDate: minus8,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(270),
          acceptedBy: 'Sari Permata',
          quotedBatchNumber: `QUO-${minus12.replace(/-/g, '')}-001-B1`,
          cogsIdr: 500000,
          lengthCm: 0,
          widthCm: 0,
          heightCm: 0,
          weightKg: 0,
          isNonPhysical: true,
          priceValidUntil: validPlus14,
          productNotes: 'Instant digital voucher code delivery.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Sari Permata',
          markupPercent: 20,
          sellingPriceIdr: 600000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 9. Pupuk Sector (Andi Pratama) — Win — Otomotif + Server Storage
    {
      id: 'rfq-seed-pupuk-win',
      rfqNumber: makeRfqNumber(minus18, 1),
      title: 'Agro Estate Utility Vehicles & Site HCI Server',
      createdDate: minus18,
      createdAt: getHoursAgoIso(432),
      updatedAt: getHoursAgoIso(240),
      salesId: 'sales-andi',
      salesName: 'Andi Pratama',
      salesEmail: 'andi.sales@company.com',
      salesSector: 'Pupuk',
      customerId: 'CUST-001',
      customerName: 'PT Maju Bersama',
      customerAddress: 'Jl. Jend. Sudirman Kav. 52-53, SCBD, Jakarta Selatan 12190',
      customerPicEmail: 'procurement@majubersama.co.id',
      status: 'Win',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(423),
      acceptedBy: 'Wahyu Nugroho',
      acceptedByPicIds: ['pic-otomotif', 'pic-server'],
      quotationGeneratedAt: `${minus18}T11:30:00`,
      includeTaxPpn: true,
      quotations: [
        {
          id: 'quo-seed-pupuk-b1',
          quotationNumber: `QUO-${minus18.replace(/-/g, '')}-001-B1`,
          batchNumber: 1,
          createdAt: `${minus18}T11:30:00`,
          includeTaxPpn: true,
          itemIds: ['item-seed-pupuk-a', 'item-seed-pupuk-b'],
          subtotalIdr: 1580000000,
          ppnIdr: 173800000,
          totalIdr: 1753800000,
        },
      ],
      winLossReason: 'Bundled site infra & operational vehicle PO approved.',
      items: [
        {
          id: 'item-seed-pupuk-a',
          category: 'Otomotif',
          assignedPicId: 'pic-otomotif',
          assignedPicName: 'Wahyu Nugroho',
          title: '4x4 Double Cabin Site Operations Vehicle + Off-Road Kit',
          quantity: 2,
          estimatedQuotationDate: minus12,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(426),
          acceptedBy: 'Wahyu Nugroho',
          quotedBatchNumber: `QUO-${minus18.replace(/-/g, '')}-001-B1`,
          cogsIdr: 495000000,
          lengthCm: 532,
          widthCm: 185,
          heightCm: 181,
          weightKg: 2050,
          isNonPhysical: false,
          priceValidUntil: validPlus21,
          productNotes: 'Delivered to Palembang depot.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Wahyu Nugroho',
          markupPercent: 9.1,
          sellingPriceIdr: 540000000,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-pupuk-b',
          category: 'Server Storage',
          assignedPicId: 'pic-server',
          assignedPicName: 'Rudi Hartono',
          title: '2-Node Edge HCI Appliance + 24TB NVMe Cache',
          quantity: 1,
          estimatedQuotationDate: minus12,
          pricingStatus: 'Quoted',
          acceptedAt: getHoursAgoIso(423),
          acceptedBy: 'Rudi Hartono',
          quotedBatchNumber: `QUO-${minus18.replace(/-/g, '')}-001-B1`,
          cogsIdr: 450000000,
          lengthCm: 92,
          widthCm: 54,
          heightCm: 18,
          weightKg: 42,
          isNonPhysical: false,
          priceValidUntil: validPlus21,
          productNotes: '5-year mission critical 4h support.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Rudi Hartono',
          markupPercent: 11.1,
          sellingPriceIdr: 500000000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
    // 10. Broadcast Waiting Sales Admin Sample — Citra Lestari (FMCG) -> Priced by Product PICs, Waiting Sales Admin Claim
    {
      id: 'rfq-seed-sadmin-broadcast',
      rfqNumber: makeRfqNumber(today, 7),
      title: 'HQ Enterprise Mobility Refresh & Cloud Endpoint Security',
      createdDate: today,
      createdAt: getHoursAgoIso(2.5),
      updatedAt: getHoursAgoIso(0.4),
      salesId: 'sales-citra',
      salesName: 'Citra Lestari',
      salesEmail: 'citra.sales@company.com',
      salesSector: 'FMCG',
      customerId: 'CUST-004',
      customerName: 'PT Karya Digital',
      customerAddress: 'BSD Green Office Park Kav. 9, Tangerang Selatan, Banten 15345',
      customerPicEmail: 'ops.purchasing@karyadigital.co.id',
      status: 'Waiting Sales Admin',
      hasRevisionRequest: false,
      acceptedAt: getHoursAgoIso(1.9),
      acceptedBy: 'Indra Gunawan',
      acceptedByPicIds: ['pic-laptop', 'pic-cloud'],
      quotations: [],
      quotationRequests: [
        {
          id: 'qreq-seed-broadcast-1',
          rfqId: 'rfq-seed-sadmin-broadcast',
          quotationNumber: `QUO-${today.replace(/-/g, '')}-007-B1`,
          batchNumber: 1,
          assignmentMode: 'BROADCAST',
          status: 'Waiting Sales Admin',
          createdAt: getHoursAgoIso(0.4),
          requestedBySalesId: 'sales-citra',
          requestedBySalesName: 'Citra Lestari',
          itemIds: ['item-seed-sa-a', 'item-seed-sa-b'],
          includeTaxPpn: true,
          itemConfigs: [
            {
              itemId: 'item-seed-sa-a',
              requestedMarginPercent: 12,
              salesNote: 'Include Jakarta-BSD delivery via warehouse pallet.',
            },
            {
              itemId: 'item-seed-sa-b',
              requestedMarginPercent: 18,
              salesNote: 'Standard 1-year enterprise digital license.',
            },
          ].map((c) => ({
            ...c,
            targetMarginAmountIdr:
              c.itemId === 'item-seed-sa-a' ? 2700000 : 180000,
          })),
        },
      ],
      referenceImageName: 'hq-mobility-deployment-floorplan.svg',
      referenceImageUrl: makeSampleDiagramDataUrl(
        'HQ Enterprise Mobility & EDR Deployment Spec',
        'REF-SA-007 · PT Karya Digital · BSD Green Office Park',
        [
          { code: 'PHASE-1', label: '12x Core Ultra 7 Units', metric: 'Via Warehouse · Pallet' },
          { code: 'PHASE-2', label: '50x Cloud EDR Seats', metric: 'Non-Physical Tenant' },
          { code: 'HANDOFF', label: 'IT Staging Room Lt. 4', metric: 'Asset Tagging Req.' },
        ],
      ),
      items: [
        {
          id: 'item-seed-sa-a',
          category: 'Laptop',
          assignedPicId: 'pic-laptop',
          assignedPicName: 'Indra Gunawan',
          title: 'Corporate Laptop 14" Core Ultra 7 / 32GB / 1TB SSD',
          quantity: 12,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Priced',
          acceptedAt: getHoursAgoIso(1.9),
          acceptedBy: 'Indra Gunawan',
          cogsIdr: 22500000,
          lengthCm: 42,
          widthCm: 30,
          heightCm: 9,
          weightKg: 2.2,
          isNonPhysical: false,
          shippingType: 'VIA_WAREHOUSE',
          priceValidUntil: validPlus14,
          productNotes: 'Units arrive at warehouse; requires repacking & regional delivery.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Indra Gunawan',
          referenceImageName: 'laptop-box-pallet-dimensions.svg',
          referenceImageUrl: makeSampleDiagramDataUrl(
            'Laptop Carton & Warehouse Pallet Spec',
            'ITEM-SA-A · 12 Units · 42x30x9 cm @ 2.2 kg/unit',
            [
              { code: 'CARTON', label: 'Single Unit Box', metric: '42 x 30 x 9 cm' },
              { code: 'VOL-WT', label: 'Volumetric (÷6000)', metric: '1.89 kg vs 2.20 kg' },
              { code: 'CHARGE', label: 'Chargeable Total (12x)', metric: '26.40 kg Total' },
            ],
          ),
          requestedMarginPercent: 12,
          targetMarginAmountIdr: 2700000,
          salesAdminRequestNote: 'Include Jakarta-BSD delivery via warehouse pallet.',
          markupPercent: 12,
          sellingPriceIdr: 25200000,
          revisionRequested: false,
          revisionNote: '',
        },
        {
          id: 'item-seed-sa-b',
          category: 'Cloud',
          assignedPicId: 'pic-cloud',
          assignedPicName: 'Kartika Sari',
          title: 'Cloud Endpoint EDR Security Subscription (12 Months)',
          quantity: 50,
          estimatedQuotationDate: estPlus3,
          pricingStatus: 'Priced',
          acceptedAt: getHoursAgoIso(1.4),
          acceptedBy: 'Kartika Sari',
          cogsIdr: 1000000,
          lengthCm: 0,
          widthCm: 0,
          heightCm: 0,
          weightKg: 0,
          isNonPhysical: true,
          shippingType: 'NON_PHYSICAL',
          priceValidUntil: validPlus14,
          productNotes: 'Digital tenant activation within 24 hours.',
          attachments: [],
          isPriced: true,
          pricedByPicName: 'Kartika Sari',
          requestedMarginPercent: 18,
          targetMarginAmountIdr: 180000,
          salesAdminRequestNote: 'Standard 1-year enterprise digital license.',
          markupPercent: 18,
          sellingPriceIdr: 1180000,
          revisionRequested: false,
          revisionNote: '',
        },
      ],
    },
  ];
}

export function buildSeedNotifications(): AppNotification[] {
  const today = getTodayIsoDate();
  return [
    {
      id: 'notif-seed-partial-5',
      recipientUserId: 'sales-andi',
      rfqId: 'rfq-seed-partial-5',
      rfqNumber: 'RFQ-20261212-005',
      title: 'Partially Priced — Ready for Split Quotation',
      message:
        'Rudi Hartono priced Server Storage for RFQ-20261212-005. PC & Accessories is still Pending Pricing under Joko Susilo.',
      createdAt: getHoursAgoIso(0.5),
      read: false,
      type: 'priced',
    },
    {
      id: 'notif-seed-fmcg-1',
      recipientUserId: 'sales-hendra',
      rfqId: 'rfq-seed-fmcg-1',
      rfqNumber: makeRfqNumber(today, 1),
      title: 'Pricing Ready for Quotation',
      message:
        'Taufik Hidayat & Sari Permata submitted COGS for FMCG Distribution Hub Panel Electrical & Dealer Incentive LM.',
      createdAt: getHoursAgoIso(0.8),
      read: false,
      type: 'priced',
    },
    {
      id: 'notif-seed-pc-1',
      recipientUserId: 'pic-pc',
      rfqId: 'rfq-seed-partial-5',
      rfqNumber: 'RFQ-20261212-005',
      title: 'Pending Item in Partially Priced RFQ',
      message:
        'Andi Pratama needs PC & Accessories pricing on RFQ-20261212-005 (Server Storage already priced).',
      createdAt: getHoursAgoIso(1.0),
      read: false,
      type: 'new_rfq',
    },
    {
      id: 'notif-seed-pc-2',
      recipientUserId: 'pic-pc',
      rfqId: 'rfq-seed-fsi-2',
      rfqNumber: makeRfqNumber(today, 2),
      title: 'New Incoming RFQ',
      message:
        'Eka Putri submitted Branch Security Desk PC & Queue Monitor Refresh for PT Bank Sentosa Tbk.',
      createdAt: getHoursAgoIso(0.75),
      read: false,
      type: 'new_rfq',
    },
    {
      id: 'notif-seed-pupuk-dedi',
      recipientUserId: 'pic-pupuk',
      rfqId: 'rfq-seed-pupuk-dedi',
      rfqNumber: 'RFQ-20261212-006',
      title: 'New Incoming Pupuk RFQ',
      message:
        'Andi Pratama (Pupuk) submitted NPK Phonska & Urea Subsidized Agro-Supply Batch Q1 for PT Maju Bersama.',
      createdAt: getHoursAgoIso(0.6),
      read: false,
      type: 'new_rfq',
    },
    {
      id: 'notif-seed-oto-rev',
      recipientUserId: 'pic-otomotif',
      rfqId: 'rfq-seed-services-1',
      rfqNumber: makeRfqNumber(getOffsetIsoDate(-1), 1),
      title: 'Negotiation Revision Requested',
      message:
        'Budi Santoso requested a fleet discount review on Commercial Blind Van Fleet Unit 1.5L.',
      createdAt: getHoursAgoIso(3),
      read: false,
      type: 'revision',
    },
    {
      id: 'notif-seed-sadmin-broadcast-1',
      recipientUserId: 'sadmin-1',
      rfqId: 'rfq-seed-sadmin-broadcast',
      rfqNumber: makeRfqNumber(today, 7),
      title: 'New Broadcast Quotation Request',
      message:
        'Citra Lestari (FMCG) broadcast quotation request for HQ Enterprise Mobility Refresh & Cloud Endpoint Security.',
      createdAt: getHoursAgoIso(0.4),
      read: false,
      type: 'quotation_request',
    },
    {
      id: 'notif-seed-sadmin-broadcast-2',
      recipientUserId: 'sadmin-2',
      rfqId: 'rfq-seed-sadmin-broadcast',
      rfqNumber: makeRfqNumber(today, 7),
      title: 'New Broadcast Quotation Request',
      message:
        'Citra Lestari (FMCG) broadcast quotation request for HQ Enterprise Mobility Refresh & Cloud Endpoint Security.',
      createdAt: getHoursAgoIso(0.4),
      read: false,
      type: 'quotation_request',
    },
    {
      id: 'notif-seed-sadmin-broadcast-3',
      recipientUserId: 'sadmin-3',
      rfqId: 'rfq-seed-sadmin-broadcast',
      rfqNumber: makeRfqNumber(today, 7),
      title: 'New Broadcast Quotation Request',
      message:
        'Citra Lestari (FMCG) broadcast quotation request for HQ Enterprise Mobility Refresh & Cloud Endpoint Security.',
      createdAt: getHoursAgoIso(0.4),
      read: false,
      type: 'quotation_request',
    },
    {
      id: 'notif-seed-sadmin-broadcast-4',
      recipientUserId: 'sadmin-4',
      rfqId: 'rfq-seed-sadmin-broadcast',
      rfqNumber: makeRfqNumber(today, 7),
      title: 'New Broadcast Quotation Request',
      message:
        'Citra Lestari (FMCG) broadcast quotation request for HQ Enterprise Mobility Refresh & Cloud Endpoint Security.',
      createdAt: getHoursAgoIso(0.4),
      read: false,
      type: 'quotation_request',
    },
  ];
}
