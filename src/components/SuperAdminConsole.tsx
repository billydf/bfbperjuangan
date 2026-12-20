import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  Image as ImageIcon,
  Mail,
  MessageSquareShare,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  DEFAULT_USER_PASSWORD,
  getProductGroupForCategory,
  isCategoryActive,
  PRODUCT_GROUPS,
  SALES_SECTORS,
} from '../data/seedData';
import {
  EMPTY_BRANDING_SETTINGS,
  EMPTY_WEBHOOK_SETTINGS,
  fetchWebhookSettingsWithStatusFromDb,
  sendUserEmailInvite,
} from '../lib/supabaseData';
import { toast } from '../lib/toast';
import {
  TEAMS_WEBHOOK_CHANNELS,
  testTeamsWebhookChannel,
  validateTeamsWebhookUrl,
} from '../lib/teamsWebhook';
import {
  AppUser,
  BrandingSettingKey,
  BrandingSettings,
  ProductCategoryConfig,
  ProductGroup,
  RFQ,
  SalesSector,
  SectorAccessMode,
  TeamsWebhookKey,
  TeamsWebhookSettings,
  UserRole,
} from '../types/rfq';
import {
  calculateRfqProjectValue,
  formatDisplayDate,
  formatIdr,
  formatNameWithInactive,
  isUserActive,
  matchesUnifiedStatusFilter,
  ONGOING_RFQ_STATUSES,
  rfqNeedsReassignment,
  UNIFIED_STATUS_SELECT_OPTIONS,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { useClientPagination, usePaginatedRfqs } from '../hooks/usePaginatedRfqs';
import { SlaAcceptanceWidget } from './SlaAcceptanceWidget';
import { StatusBadge } from './StatusBadge';
import { SystemFlowGuide } from './SystemFlowGuide';
import { TablePagination } from './TablePagination';

export type SuperAdminTab = 'overview' | 'users' | 'categories' | 'teams' | 'branding' | 'guide';

interface SuperAdminConsoleProps {
  activeTab: SuperAdminTab;
  readOnly?: boolean;
  currentUser?: AppUser;
  allRfqs: RFQ[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  webhookSettings?: TeamsWebhookSettings;
  onSaveWebhookSettings?: (
    settings: TeamsWebhookSettings,
  ) => Promise<{ ok: boolean; error?: string }>;
  onRefreshWebhookSettings?: () => Promise<{
    ok: boolean;
    settings?: TeamsWebhookSettings | null;
    error?: string;
  }>;
  brandingSettings?: BrandingSettings;
  onSaveBrandingSettings?: (
    settings: BrandingSettings,
  ) => Promise<{ ok: boolean; error?: string }>;
  onSelectRfq: (rfq: RFQ) => void;
  onSaveUser: (user: AppUser, isNew: boolean) => void;
  onToggleUserActive?: (
    user: AppUser,
    isActive: boolean,
  ) => Promise<{ ok: boolean; error?: string }>;
  onRefreshProfiles?: () => Promise<{ ok: boolean; error?: string } | void>;
  onSaveCategory: (
    category: ProductCategoryConfig,
    assignedPicIds: string[],
    isNew: boolean,
  ) => void;
  onToggleCategoryActive?: (
    category: ProductCategoryConfig,
    isActive: boolean,
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenExport?: () => void;
  dataVersion?: number;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SALES: 'Sales Rep',
  SALES_ADMIN: 'Sales Admin',
  PRODUCT_PIC: 'Product PIC',
  SALES_MANAGER: 'Sales Manager',
  VP_SALES: 'VP Sales',
  PRODUCT_MANAGER: 'Product Manager',
  VP_PRODUCT: 'VP Product',
  B2B_HEAD: 'B2B Head (Read-Only)',
  SUPER_ADMIN: 'Super Admin',
};

const QUICK_STATUS_BUTTONS: Array<{ value: UnifiedStatusFilter; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'Waiting Sales Admin', label: 'Waiting Sales Admin' },
  { value: 'Quotation In Progress', label: 'Quotation In Progress' },
  { value: 'On-Going Negotiation', label: 'On-Going Negotiation' },
  { value: 'Re-Negotiation (Product Review)', label: 'Re-Negotiation' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

export function SuperAdminConsole({
  activeTab,
  readOnly = false,
  currentUser,
  allRfqs,
  users,
  categoryConfigs,
  webhookSettings = EMPTY_WEBHOOK_SETTINGS,
  onSaveWebhookSettings,
  onRefreshWebhookSettings,
  brandingSettings = EMPTY_BRANDING_SETTINGS,
  onSaveBrandingSettings,
  onSelectRfq,
  onSaveUser,
  onToggleUserActive,
  onRefreshProfiles,
  onSaveCategory,
  onToggleCategoryActive,
  onOpenExport,
  dataVersion = 0,
}: SuperAdminConsoleProps) {
  const effectiveCurrentUser = useMemo(
    () =>
      currentUser ??
      users.find((u) => u.role === (readOnly ? 'B2B_HEAD' : 'SUPER_ADMIN')) ??
      users[0],
    [currentUser, users, readOnly],
  );
  // === TAB 1: GLOBAL DASHBOARD STATE ===
  const [sectorFilter, setSectorFilter] = useState<string>('All');
  const [productGroupFilter, setProductGroupFilter] = useState<'All' | ProductGroup>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [perfView, setPerfView] = useState<'sales' | 'product'>('sales');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('All');

  // === TAB 2: MANAGE USERS STATE ===
  const [userRoleFilter, setUserRoleFilter] = useState<'All' | UserRole>('All');
  const [userSearch, setUserSearch] = useState('');
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [confirmDeactivateUser, setConfirmDeactivateUser] = useState<AppUser | null>(null);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [deactivateModalError, setDeactivateModalError] = useState('');
  const [userActionToast, setUserActionToast] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [inviteBanner, setInviteBanner] = useState<{
    email: string;
    activationUrl: string;
    sentViaEmail: boolean;
    note?: string;
  } | null>(null);
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null);

  // User Form State
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uPassword, setUPassword] = useState(DEFAULT_USER_PASSWORD);
  const [showUPassword, setShowUPassword] = useState(false);
  const [uRole, setURole] = useState<UserRole>('SALES');
  const [uTitle, setUTitle] = useState('');
  const [uSector, setUSector] = useState<SalesSector>('FMCG');
  const [uCustomSector, setUCustomSector] = useState('');
  const [uSectors, setUSectors] = useState<SalesSector[]>(['FMCG']);
  const [uProductGroup, setUProductGroup] = useState<ProductGroup>('HICE');
  const [uProductGroups, setUProductGroups] = useState<ProductGroup[]>(['HICE']);
  const [uAssignedCategories, setUAssignedCategories] = useState<string[]>([]);
  const [uDepartment, setUDepartment] = useState('');
  const [uManagerId, setUManagerId] = useState('');
  const [uFormError, setUFormError] = useState('');

  // === TAB 3: MANAGE CATEGORIES STATE ===
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategoryConfig | null>(null);
  const [cName, setCName] = useState('');
  const [cGroup, setCGroup] = useState<ProductGroup>('HICE');
  const [cSectorAccess, setCSectorAccess] = useState<SectorAccessMode>('NON_PUPUK');
  const [cRestrictedSector, setCRestrictedSector] = useState<SalesSector>('Pupuk');
  const [cAssignedPicIds, setCAssignedPicIds] = useState<string[]>([]);
  const [cFormError, setCFormError] = useState('');
  const [confirmDeactivateCategory, setConfirmDeactivateCategory] =
    useState<ProductCategoryConfig | null>(null);
  const [togglingCategoryId, setTogglingCategoryId] = useState<string | null>(null);
  const [deactivateCatModalError, setDeactivateCatModalError] = useState('');

  // === TAB 4: MICROSOFT TEAMS INTEGRATION STATE ===
  const [draftWebhooks, setDraftWebhooks] = useState<TeamsWebhookSettings>(webhookSettings);
  const [loadingWebhooks, setLoadingWebhooks] = useState(false);
  const [savingWebhooks, setSavingWebhooks] = useState(false);
  const [webhookSaveStatus, setWebhookSaveStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingKey, setTestingKey] = useState<TeamsWebhookKey | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<TeamsWebhookKey, { ok: boolean; note: string }>>
  >({});

  // === TAB 5: QUOTATION BRANDING ASSETS STATE ===
  const [draftBranding, setDraftBranding] = useState<BrandingSettings>(brandingSettings);
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingStatus, setBrandingStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setDraftWebhooks(webhookSettings);
  }, [webhookSettings]);

  useEffect(() => {
    setDraftBranding(brandingSettings);
  }, [brandingSettings]);

  useEffect(() => {
    if (activeTab === 'users' && onRefreshProfiles) {
      void Promise.resolve(onRefreshProfiles()).then((res) => {
        if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
          const msg =
            res.error || 'Failed to hydrate live user statuses from public.profiles.';
          setUserActionToast({
            ok: false,
            message: msg,
          });
          toast.error(msg);
        }
      });
    }
  }, [activeTab, onRefreshProfiles]);

  useEffect(() => {
    if (activeTab !== 'teams') return;
    let cancelled = false;
    setLoadingWebhooks(true);
    const loader = onRefreshWebhookSettings
      ? onRefreshWebhookSettings()
      : fetchWebhookSettingsWithStatusFromDb();

    void Promise.resolve(loader).then((res) => {
      if (cancelled) return;
      setLoadingWebhooks(false);
      if (!res.ok) {
        const msg =
          res.error || 'Failed to load webhook URLs from public.system_settings.';
        setWebhookSaveStatus({ ok: false, message: msg });
        toast.error(msg);
        return;
      }
      if (res.settings) {
        setDraftWebhooks(res.settings);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeTab, onRefreshWebhookSettings]);

  // Dynamic sector list across seed + users + RFQs + categories
  const availableSectors = useMemo(() => {
    const set = new Set<string>(SALES_SECTORS);
    for (const u of users) {
      if (u.sector) set.add(u.sector);
      u.sectors?.forEach((s) => set.add(s));
    }
    for (const r of allRfqs) {
      if (r.salesSector) set.add(r.salesSector);
    }
    for (const c of categoryConfigs) {
      if (c.restrictedSector) set.add(c.restrictedSector);
    }
    return Array.from(set);
  }, [users, allRfqs, categoryConfigs]);

  const productPics = useMemo(
    () => users.filter((u) => u.role === 'PRODUCT_PIC'),
    [users],
  );
  const salesReps = useMemo(() => users.filter((u) => u.role === 'SALES'), [users]);

  const categoriesForSelectedGroup = useMemo(() => {
    if (productGroupFilter === 'All') return categoryConfigs;
    return categoryConfigs.filter((c) => c.productGroup === productGroupFilter);
  }, [categoryConfigs, productGroupFilter]);

  // Helper: does an RFQ match current Product Group / Category filter?
  const rfqMatchesProductFilter = (rfq: RFQ): boolean => {
    if (productGroupFilter === 'All' && categoryFilter === 'All') return true;
    return rfq.items.some((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (
        productGroupFilter !== 'All' &&
        getProductGroupForCategory(item.category, categoryConfigs) !== productGroupFilter
      ) {
        return false;
      }
      return true;
    });
  };

  // Compute scoped value for an RFQ respecting Product Group / Category filters
  const getScopedValue = (rfq: RFQ, specificMember?: AppUser): number => {
    if (!specificMember && productGroupFilter === 'All' && categoryFilter === 'All') {
      return calculateRfqProjectValue(rfq);
    }

    const relevantItems = rfq.items.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (
        productGroupFilter !== 'All' &&
        getProductGroupForCategory(item.category, categoryConfigs) !== productGroupFilter
      ) {
        return false;
      }
      if (specificMember && specificMember.role === 'PRODUCT_PIC') {
        const picCats = specificMember.assignedCategories ?? [];
        return (
          item.assignedPicId === specificMember.id ||
          (item.assignedPicIds?.includes(specificMember.id) ?? false) ||
          picCats.includes(item.category)
        );
      }
      return true;
    });

    return relevantItems.reduce((sum, item) => {
      const unitVal =
        item.sellingPriceIdr && item.sellingPriceIdr > 0
          ? item.sellingPriceIdr
          : item.cogsIdr || 0;
      return sum + unitVal * (item.quantity || 0);
    }, 0);
  };

  // Base RFQs filtered by Sector + Product Group + Category (used for KPI strip)
  const dimensionFilteredRfqs = useMemo(() => {
    return allRfqs
      .filter((rfq) => {
        if (sectorFilter !== 'All' && rfq.salesSector !== sectorFilter) return false;
        if (!rfqMatchesProductFilter(rfq)) return false;
        if (selectedMemberId !== 'All') {
          const member = users.find((u) => u.id === selectedMemberId);
          if (member?.role === 'SALES' && rfq.salesId !== member.id) return false;
          if (member?.role === 'PRODUCT_PIC') {
            const picCats = member.assignedCategories ?? [];
            const hasPicItem = rfq.items.some(
              (item) =>
                item.assignedPicId === member.id ||
                (item.assignedPicIds?.includes(member.id) ?? false) ||
                picCats.includes(item.category),
            );
            if (!hasPicItem) return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [allRfqs, sectorFilter, productGroupFilter, categoryFilter, selectedMemberId, users, categoryConfigs]);

  // KPI Metrics (from dimensionFilteredRfqs)
  const totalCount = dimensionFilteredRfqs.length;
  const ongoingCount = dimensionFilteredRfqs.filter((r) =>
    ONGOING_RFQ_STATUSES.includes(r.status),
  ).length;
  const winRfqs = dimensionFilteredRfqs.filter((r) => r.status === 'Win');
  const lossCount = dimensionFilteredRfqs.filter((r) => r.status === 'Loss').length;
  const closedCount = winRfqs.length + lossCount;
  const winRate = closedCount > 0 ? Math.round((winRfqs.length / closedCount) * 100) : 0;
  const totalProjectValue = dimensionFilteredRfqs.reduce(
    (sum, rfq) => sum + getScopedValue(rfq),
    0,
  );
  const totalWinValue = winRfqs.reduce((sum, rfq) => sum + getScopedValue(rfq), 0);

  // Visible RFQs in table (dimensionFilteredRfqs + statusFilter + searchQuery)
  const visibleRfqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dimensionFilteredRfqs.filter((rfq) => {
      if (!matchesUnifiedStatusFilter(rfq.status, statusFilter, rfq.hasRevisionRequest)) {
        return false;
      }
      if (!q) return true;
      const picText = rfq.items
        .map((i) => `${i.assignedPicName} ${(i.assignedPicIds ?? []).join(' ')}`)
        .join(' ')
        .toLowerCase();
      return (
        rfq.rfqNumber.toLowerCase().includes(q) ||
        rfq.title.toLowerCase().includes(q) ||
        rfq.customerName.toLowerCase().includes(q) ||
        rfq.salesName.toLowerCase().includes(q) ||
        picText.includes(q)
      );
    });
  }, [dimensionFilteredRfqs, statusFilter, searchQuery]);

  // Individual Performance Breakdown (Sales & Product)
  const salesPerfStats = useMemo(() => {
    const filteredReps =
      sectorFilter === 'All'
        ? salesReps
        : salesReps.filter((rep) => rep.sector === sectorFilter);

    return filteredReps.map((rep) => {
      const repRfqs = allRfqs.filter(
        (r) =>
          r.salesId === rep.id &&
          rfqMatchesProductFilter(r) &&
          matchesUnifiedStatusFilter(r.status, statusFilter, r.hasRevisionRequest),
      );
      const total = repRfqs.length;
      const ongoing = repRfqs.filter((r) => ONGOING_RFQ_STATUSES.includes(r.status)).length;
      const wins = repRfqs.filter((r) => r.status === 'Win');
      const losses = repRfqs.filter((r) => r.status === 'Loss').length;
      const closed = wins.length + losses;
      const rate = closed > 0 ? Math.round((wins.length / closed) * 100) : 0;
      const projectVal = repRfqs.reduce((s, r) => s + getScopedValue(r), 0);
      const winVal = wins.reduce((s, r) => s + getScopedValue(r), 0);
      return { member: rep, total, ongoing, winCount: wins.length, lossCount: losses, rate, projectVal, winVal };
    });
  }, [salesReps, sectorFilter, allRfqs, productGroupFilter, categoryFilter, statusFilter, categoryConfigs]);

  const productPerfStats = useMemo(() => {
    const filteredPics = productPics.filter((pic) => {
      const picCats = pic.assignedCategories ?? [];
      if (categoryFilter !== 'All' && !picCats.includes(categoryFilter)) return false;
      if (productGroupFilter !== 'All') {
        const matchesGroup =
          pic.productGroup === productGroupFilter ||
          picCats.some(
            (cat) => getProductGroupForCategory(cat, categoryConfigs) === productGroupFilter,
          );
        if (!matchesGroup) return false;
      }
      return true;
    });

    return filteredPics.map((pic) => {
      const picCats = pic.assignedCategories ?? [];
      const picRfqs = allRfqs.filter((r) => {
        if (sectorFilter !== 'All' && r.salesSector !== sectorFilter) return false;
        if (!rfqMatchesProductFilter(r)) return false;
        if (!matchesUnifiedStatusFilter(r.status, statusFilter, r.hasRevisionRequest)) return false;
        return r.items.some(
          (item) =>
            item.assignedPicId === pic.id ||
            (item.assignedPicIds?.includes(pic.id) ?? false) ||
            picCats.includes(item.category),
        );
      });
      const total = picRfqs.length;
      const ongoing = picRfqs.filter((r) => ONGOING_RFQ_STATUSES.includes(r.status)).length;
      const wins = picRfqs.filter((r) => r.status === 'Win');
      const losses = picRfqs.filter((r) => r.status === 'Loss').length;
      const closed = wins.length + losses;
      const rate = closed > 0 ? Math.round((wins.length / closed) * 100) : 0;
      const projectVal = picRfqs.reduce((s, r) => s + getScopedValue(r, pic), 0);
      const winVal = wins.reduce((s, r) => s + getScopedValue(r, pic), 0);
      return { member: pic, total, ongoing, winCount: wins.length, lossCount: losses, rate, projectVal, winVal };
    });
  }, [productPics, categoryFilter, productGroupFilter, sectorFilter, statusFilter, allRfqs, categoryConfigs]);

  // === USER MODAL HANDLERS ===
  const openCreateUserModal = () => {
    setEditingUser(null);
    setUName('');
    setUEmail('');
    setUPhone('');
    setUPassword(DEFAULT_USER_PASSWORD);
    setShowUPassword(false);
    setURole('SALES');
    setUTitle('');
    setUSector('FMCG');
    setUCustomSector('');
    setUSectors(['FMCG']);
    setUProductGroup('HICE');
    setUProductGroups(['HICE']);
    const defaultActiveCat =
      categoryConfigs.find((c) => isCategoryActive(c)) ?? categoryConfigs[0];
    setUAssignedCategories(defaultActiveCat ? [defaultActiveCat.name] : []);
    setUDepartment('');
    setUManagerId('');
    setUFormError('');
    setIsUserModalOpen(true);
  };

  const openEditUserModal = (user: AppUser) => {
    setEditingUser(user);
    setUName(user.name);
    setUEmail(user.email);
    setUPhone(user.phone ?? '');
    setUPassword(user.password || DEFAULT_USER_PASSWORD);
    setShowUPassword(false);
    setURole(user.role);
    setUTitle(user.title);
    setUSector(user.sector ?? 'FMCG');
    setUCustomSector('');
    setUSectors(user.sectors ?? (user.sector ? [user.sector] : ['FMCG']));
    setUProductGroup(user.productGroup ?? 'HICE');
    setUProductGroups(
      user.productGroups ?? (user.productGroup ? [user.productGroup] : ['HICE']),
    );
    setUAssignedCategories(user.assignedCategories ?? []);
    setUDepartment(user.department ?? user.productGroup ?? user.sector ?? '');
    setUManagerId(user.managerId ?? '');
    setUFormError('');
    setIsUserModalOpen(true);
  };

  const toggleAssignedCategory = (catName: string) => {
    setUAssignedCategories((prev) =>
      prev.includes(catName) ? prev.filter((c) => c !== catName) : [...prev, catName],
    );
  };

  const toggleMultiSector = (sector: string) => {
    setUSectors((prev) =>
      prev.includes(sector) ? prev.filter((s) => s !== sector) : [...prev, sector],
    );
  };

  const toggleMultiGroup = (grp: ProductGroup) => {
    setUProductGroups((prev) =>
      prev.includes(grp) ? prev.filter((g) => g !== grp) : [...prev, grp],
    );
  };

  const handleSaveUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUFormError('');

    const trimmedName = uName.trim();
    const trimmedEmail = uEmail.trim().toLowerCase();
    if (!trimmedName || !trimmedEmail) {
      setUFormError('Full name and email address are required.');
      return;
    }

    const emailTaken = users.some(
      (u) => u.email.toLowerCase() === trimmedEmail && u.id !== editingUser?.id,
    );
    if (emailTaken) {
      setUFormError('Another user already uses this email address.');
      return;
    }

    const effectiveSector =
      uSector === '__CUSTOM__' ? uCustomSector.trim() : uSector;

    if (uRole === 'SALES' && !effectiveSector) {
      setUFormError('Please select or enter a Sales Team Sector.');
      return;
    }
    if (uRole === 'PRODUCT_PIC' && uAssignedCategories.length === 0) {
      setUFormError('Select at least 1 Product Category for this Product PIC.');
      return;
    }
    if ((uRole === 'SALES_MANAGER' || uRole === 'VP_SALES') && uSectors.length === 0) {
      setUFormError('Select at least 1 Sales Sector scope.');
      return;
    }
    if (
      (uRole === 'PRODUCT_MANAGER' || uRole === 'VP_PRODUCT') &&
      uProductGroups.length === 0
    ) {
      setUFormError('Select at least 1 Product Group scope.');
      return;
    }

    const defaultTitle =
      uRole === 'SALES'
        ? `Sales Representative — ${effectiveSector}`
        : uRole === 'SALES_ADMIN'
        ? 'Sales Admin — Quotation & Commercial Ops'
        : uRole === 'PRODUCT_PIC'
        ? `Product PIC — ${uAssignedCategories.join(' & ')} (${uProductGroup})`
        : uRole === 'SALES_MANAGER'
        ? `Sales Manager — ${uSectors.join(', ')}`
        : uRole === 'VP_SALES'
        ? `VP Sales — ${uSectors.join(' & ')}`
        : uRole === 'PRODUCT_MANAGER'
        ? `Product Manager — ${uProductGroups.join(' & ')}`
        : uRole === 'VP_PRODUCT'
        ? 'VP Product — All Divisions'
        : uRole === 'B2B_HEAD'
        ? 'Head of B2B — Global Executive Overview (Read-Only)'
        : 'Global System & Procurement Administrator';

    const isNew = !editingUser;
    const nextUser: AppUser = {
      id: editingUser?.id ?? `user-${Date.now()}`,
      profileId: editingUser?.profileId,
      name: trimmedName,
      email: trimmedEmail,
      phone: uPhone.trim() || undefined,
      password: uPassword.trim() || DEFAULT_USER_PASSWORD,
      role: uRole,
      title: uTitle.trim() || defaultTitle,
      status: isNew ? 'Pending Activation' : editingUser?.status ?? 'Active',
      isActive: isNew ? true : editingUser?.isActive ?? true,
      deactivatedAt: isNew ? null : editingUser?.deactivatedAt ?? null,
      sector: uRole === 'SALES' ? effectiveSector : uRole === 'SALES_MANAGER' ? uSectors[0] : undefined,
      sectors:
        uRole === 'SALES_MANAGER' || uRole === 'VP_SALES' ? uSectors : undefined,
      productGroup:
        uRole === 'PRODUCT_PIC'
          ? uProductGroup
          : uRole === 'PRODUCT_MANAGER'
          ? uProductGroups[0]
          : undefined,
      productGroups:
        uRole === 'PRODUCT_MANAGER' || uRole === 'VP_PRODUCT'
          ? uProductGroups
          : undefined,
      assignedCategories: uRole === 'PRODUCT_PIC' ? uAssignedCategories : undefined,
      department:
        uDepartment.trim() ||
        (uRole === 'PRODUCT_PIC'
          ? uProductGroup
          : uRole === 'PRODUCT_MANAGER'
          ? uProductGroups[0]
          : uRole === 'SALES'
          ? effectiveSector
          : undefined),
      managerId: uManagerId.trim() || undefined,
    };

    onSaveUser(nextUser, isNew);
    setIsUserModalOpen(false);

    if (isNew) {
      const activationUrl = `${window.location.origin}/activate-account?email=${encodeURIComponent(
        nextUser.email,
      )}`;
      void sendUserEmailInvite(nextUser.email).then((res) => {
        setInviteBanner({
          email: nextUser.email,
          activationUrl,
          sentViaEmail: res.sent,
          note: res.error,
        });
      });
    }
  };

  const getActivationUrlForEmail = (emailAddr: string) =>
    `${window.location.origin}/activate-account?email=${encodeURIComponent(emailAddr)}`;

  const handleCopyActivationLink = (user: AppUser) => {
    const url = getActivationUrlForEmail(user.email);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedUserId(user.id);
    setTimeout(() => {
      setCopiedUserId((prev) => (prev === user.id ? null : prev));
    }, 2500);
  };

  const handleSaveWebhooksSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookSaveStatus(null);
    const normalizedWebhooks: TeamsWebhookSettings = {
      webhook_hice: (draftWebhooks.webhook_hice || '').trim(),
      webhook_genind: (draftWebhooks.webhook_genind || '').trim(),
      webhook_sales_admin: (draftWebhooks.webhook_sales_admin || '').trim(),
      webhook_sales: (draftWebhooks.webhook_sales || '').trim(),
      webhook_global: (draftWebhooks.webhook_global || '').trim(),
    };
    for (const channel of TEAMS_WEBHOOK_CHANNELS) {
      const check = validateTeamsWebhookUrl(normalizedWebhooks[channel.key]);
      if (!check.valid) {
        const errMsg = `${channel.label}: ${check.error}`;
        setWebhookSaveStatus({
          ok: false,
          message: errMsg,
        });
        toast.error(errMsg);
        return;
      }
    }

    setSavingWebhooks(true);
    setDraftWebhooks(normalizedWebhooks);
    if (onSaveWebhookSettings) {
      const res = await onSaveWebhookSettings(normalizedWebhooks);
      const msg = res.ok
        ? 'Microsoft Teams Webhook URLs saved to public.system_settings.'
        : res.error || 'Failed to save webhook URLs to public.system_settings.';
      setWebhookSaveStatus({
        ok: res.ok,
        message: msg,
      });
      if (res.ok) {
        toast.success(msg);
      } else {
        toast.error(msg);
      }
    } else {
      const msg = 'Microsoft Teams Webhook URLs saved locally.';
      setWebhookSaveStatus({
        ok: true,
        message: msg,
      });
      toast.success(msg);
    }
    setSavingWebhooks(false);
  };

  const handleTestWebhook = async (key: TeamsWebhookKey) => {
    const channel = TEAMS_WEBHOOK_CHANNELS.find((c) => c.key === key);
    if (!channel) return;
    setTestingKey(key);
    const res = await testTeamsWebhookChannel(channel, draftWebhooks[key]);
    setTestingKey(null);
    setTestResults((prev) => ({
      ...prev,
      [key]: res,
    }));
  };

  const compressBrandingImage = (
    file: File,
    maxWidth: number,
    maxHeight: number,
  ): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type.toLowerCase())) {
        reject(new Error('Only PNG or JPEG images are supported for quotation PDF branding.'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('Image file must be 5 MB or smaller.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('Failed to read image file.'));
          return;
        }
        const img = new window.Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
          const targetW = Math.max(1, Math.round(img.width * scale));
          const targetH = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(reader.result as string);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const isPng = file.type.toLowerCase() === 'image/png';
          const dataUrl = isPng
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.88);
          resolve(dataUrl);
        };
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

  const handleBrandingFileSelect = async (
    key: BrandingSettingKey,
    file: File | undefined,
  ) => {
    if (!file) return;
    setBrandingStatus(null);
    try {
      const isFooter = key === 'branding_footer_banner';
      const compressed = await compressBrandingImage(
        file,
        isFooter ? 1200 : 520,
        isFooter ? 180 : 180,
      );
      setDraftBranding((prev) => ({ ...prev, [key]: compressed }));
    } catch (err) {
      setBrandingStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to process image.',
      });
    }
  };

  const handleSaveBrandingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandingStatus(null);
    setSavingBranding(true);
    if (onSaveBrandingSettings) {
      const res = await onSaveBrandingSettings(draftBranding);
      setBrandingStatus({
        ok: res.ok,
        message: res.ok
          ? 'Quotation PDF branding assets saved to system_settings.'
          : res.error || 'Failed to save branding assets.',
      });
    } else {
      setBrandingStatus({
        ok: true,
        message: 'Quotation PDF branding assets saved locally.',
      });
    }
    setSavingBranding(false);
  };

  // === CATEGORY MODAL HANDLERS ===
  const openCreateCategoryModal = () => {
    setEditingCategory(null);
    setCName('');
    setCGroup('HICE');
    setCSectorAccess('NON_PUPUK');
    setCRestrictedSector('Pupuk');
    setCAssignedPicIds([]);
    setCFormError('');
    setIsCatModalOpen(true);
  };

  const openEditCategoryModal = (cat: ProductCategoryConfig) => {
    setEditingCategory(cat);
    setCName(cat.name);
    setCGroup(cat.productGroup);
    setCSectorAccess(cat.sectorAccess);
    setCRestrictedSector(cat.restrictedSector ?? 'Pupuk');
    setCAssignedPicIds(
      productPics
        .filter((u) => (u.assignedCategories ?? []).includes(cat.name))
        .map((u) => u.id),
    );
    setCFormError('');
    setIsCatModalOpen(true);
  };

  const toggleCategoryPic = (picId: string) => {
    setCAssignedPicIds((prev) =>
      prev.includes(picId) ? prev.filter((id) => id !== picId) : [...prev, picId],
    );
  };

  const handleSaveCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCFormError('');

    const trimmedName = cName.trim();
    if (!trimmedName) {
      setCFormError('Category Name is required.');
      return;
    }

    const duplicate = categoryConfigs.some(
      (c) =>
        c.name.toLowerCase() === trimmedName.toLowerCase() &&
        c.id !== editingCategory?.id,
    );
    if (duplicate) {
      setCFormError('A category with this name already exists.');
      return;
    }

    if (cSectorAccess === 'RESTRICTED_SECTOR' && !cRestrictedSector.trim()) {
      setCFormError('Please specify the restricted sales sector.');
      return;
    }

    const nextCat: ProductCategoryConfig = {
      id: editingCategory?.id ?? `cat-${Date.now()}`,
      name: editingCategory ? editingCategory.name : trimmedName,
      productGroup: cGroup,
      sectorAccess: cSectorAccess,
      restrictedSector:
        cSectorAccess === 'RESTRICTED_SECTOR' ? cRestrictedSector : undefined,
      isActive: editingCategory ? isCategoryActive(editingCategory) : true,
    };

    onSaveCategory(nextCat, cAssignedPicIds, !editingCategory);
    setIsCatModalOpen(false);
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'All' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.sector ?? '').toLowerCase().includes(q) ||
        (u.assignedCategories ?? []).join(' ').toLowerCase().includes(q)
      );
    });
  }, [users, userRoleFilter, userSearch]);

  const activeStats = perfView === 'sales' ? salesPerfStats : productPerfStats;
  const perfTableRef = useRef<HTMLElement>(null);
  const globalRfqsTableRef = useRef<HTMLElement>(null);
  const usersTableRef = useRef<HTMLElement>(null);
  const categoriesTableRef = useRef<HTMLElement>(null);

  const selectedCategoryFilterList = useMemo(() => {
    if (categoryFilter !== 'All') return [categoryFilter];
    if (productGroupFilter !== 'All') return categoriesForSelectedGroup.map((c) => c.name);
    return undefined;
  }, [categoryFilter, productGroupFilter, categoriesForSelectedGroup]);

  const selectedMember = useMemo(
    () => (selectedMemberId !== 'All' ? users.find((u) => u.id === selectedMemberId) : undefined),
    [selectedMemberId, users],
  );
  const canUseServerGlobalPagination =
    selectedMemberId === 'All' || selectedMember?.role === 'SALES';

  const perfPagination = useClientPagination(
    activeStats,
    [perfView, sectorFilter, productGroupFilter, categoryFilter, statusFilter, activeTab],
    20,
  );

  const rfqPagination = usePaginatedRfqs({
    clientRows: visibleRfqs,
    defaultPageSize: 20,
    resetDeps: [
      sectorFilter,
      productGroupFilter,
      categoryFilter,
      statusFilter,
      selectedMemberId,
      searchQuery,
      activeTab,
    ],
    enableServerPagination: canUseServerGlobalPagination,
    serverFilters: canUseServerGlobalPagination
      ? {
          searchQuery,
          statusFilter,
          salesSector: sectorFilter,
          salesId: selectedMember?.role === 'SALES' ? selectedMember.id : undefined,
          categories: selectedCategoryFilterList,
        }
      : undefined,
    dataVersion,
  });

  const usersPagination = useClientPagination(
    filteredUsers,
    [userRoleFilter, userSearch, activeTab],
    20,
  );

  const categoriesPagination = useClientPagination(categoryConfigs, [activeTab], 20);

  // ================= TAB: SYSTEM FLOW & GUIDE =================
  if (activeTab === 'guide') {
    return <SystemFlowGuide currentUser={currentUser} />;
  }

  // ================= TAB 1: GLOBAL DASHBOARD =================
  if (activeTab === 'overview' || readOnly) {
    return (
      <div className="space-y-6">
        {/* Multi-Dimensional Filter Bar */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label
                htmlFor="sa-sector-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Sales Team / Sector
              </label>
              <select
                id="sa-sector-filter"
                value={sectorFilter}
                onChange={(e) => {
                  setSectorFilter(e.target.value);
                  setSelectedMemberId('All');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">All Sectors ({availableSectors.length})</option>
                {availableSectors.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sa-group-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Product Group
              </label>
              <select
                id="sa-group-filter"
                value={productGroupFilter}
                onChange={(e) => {
                  setProductGroupFilter(e.target.value as 'All' | ProductGroup);
                  setCategoryFilter('All');
                  setSelectedMemberId('All');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">All Groups (HICE & General Industrial)</option>
                {PRODUCT_GROUPS.map((grp) => (
                  <option key={grp} value={grp}>
                    {grp}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sa-category-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Product Category
              </label>
              <select
                id="sa-category-filter"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setSelectedMemberId('All');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">
                  All Categories ({categoriesForSelectedGroup.length})
                </option>
                {categoriesForSelectedGroup.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name} ({cat.productGroup})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sa-status-filter"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Filter by RFQ Status
              </label>
              <select
                id="sa-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as UnifiedStatusFilter)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {UNIFIED_STATUS_SELECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="ONGOING_ALL">All Active / On-Going</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="sa-search"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Search RFQs
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="sa-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="RFQ #, title, customer, Sales/PIC..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_STATUS_BUTTONS.map((btn) => (
                <button
                  key={btn.value}
                  type="button"
                  onClick={() => setStatusFilter(btn.value)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    statusFilter === btn.value
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            {(sectorFilter !== 'All' ||
              productGroupFilter !== 'All' ||
              categoryFilter !== 'All' ||
              statusFilter !== 'All' ||
              selectedMemberId !== 'All' ||
              searchQuery.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setSectorFilter('All');
                  setProductGroupFilter('All');
                  setCategoryFilter('All');
                  setStatusFilter('All');
                  setSelectedMemberId('All');
                  setSearchQuery('');
                }}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
              >
                Reset All Filters
              </button>
            )}
          </div>
        </section>

        {/* Global Clickable KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <button
            type="button"
            onClick={() => setStatusFilter('All')}
            className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
              statusFilter === 'All'
                ? 'border-blue-500 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-medium text-slate-500">Global RFQs</div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {totalCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('ONGOING_ALL')}
            className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
              statusFilter === 'ONGOING_ALL'
                ? 'border-blue-500 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-medium text-slate-500">Active / On-Going</div>
            <div className="text-2xl font-bold text-blue-700 mt-1.5 tabular-nums">
              {ongoingCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('Win')}
            className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
              statusFilter === 'Win'
                ? 'border-emerald-500 ring-2 ring-emerald-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-medium text-slate-500">Win Count &amp; Rate</div>
            <div className="mt-1.5 flex items-baseline gap-2 min-w-0">
              <span className="text-2xl font-bold text-emerald-700 tabular-nums">
                {winRfqs.length}
              </span>
              <span className="text-xs font-medium text-emerald-700 tabular-nums">
                ({winRate}%)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('Loss')}
            className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer min-w-0 ${
              statusFilter === 'Loss'
                ? 'border-rose-500 ring-2 ring-rose-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-medium text-slate-500">Loss Count</div>
            <div className="text-2xl font-bold text-rose-700 mt-1.5 tabular-nums">
              {lossCount}
            </div>
          </button>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 min-w-0">
            <div className="text-xs font-medium text-slate-500">Total Project Value</div>
            <div className="text-base font-bold text-slate-900 mt-2 tabular-nums truncate">
              {formatIdr(totalProjectValue)}
            </div>
          </div>

          <div className="bg-emerald-50/40 border border-emerald-200 rounded-xl px-4 py-3.5 min-w-0">
            <div className="text-xs font-medium text-emerald-800">Total Win Value</div>
            <div className="text-base font-bold text-emerald-800 mt-2 tabular-nums truncate">
              {formatIdr(totalWinValue)}
            </div>
          </div>
        </section>

        {/* Product Team SLA Leaderboard & Subordinates Overview */}
        {effectiveCurrentUser && (
          <SlaAcceptanceWidget
            currentUser={effectiveCurrentUser}
            rfqs={allRfqs}
            users={users}
            onSelectRfq={onSelectRfq}
          />
        )}

        {/* Cross-Organization Performance Breakdown */}
        <section
          ref={perfTableRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-4"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                Cross-Organization Individual Performance
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any Sales Rep or Product PIC row to isolate their RFQs below.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {selectedMemberId !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedMemberId('All')}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  Clear member filter
                </button>
              )}
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setPerfView('sales');
                    setSelectedMemberId('All');
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    perfView === 'sales'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sales Team ({salesPerfStats.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPerfView('product');
                    setSelectedMemberId('All');
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    perfView === 'product'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Product PICs ({productPerfStats.length})
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">
                    {perfView === 'sales' ? 'Sales Representative' : 'Product PIC'}
                  </th>
                  <th className="py-2.5 px-4">
                    {perfView === 'sales' ? 'Sector' : 'Assigned Categories'}
                  </th>
                  <th className="py-2.5 px-4 text-right">Total RFQs</th>
                  <th className="py-2.5 px-4 text-right">On-Going</th>
                  <th className="py-2.5 px-4 text-right">Win</th>
                  <th className="py-2.5 px-4 text-right">Loss</th>
                  <th className="py-2.5 px-4 text-right">Win Rate</th>
                  <th className="py-2.5 px-4 text-right">Total Project Value</th>
                  <th className="py-2.5 px-4 text-right">Total Win Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                {perfPagination.paginatedItems.map((row) => {
                  const isSelected = selectedMemberId === row.member.id;
                  return (
                    <tr
                      key={row.member.id}
                      onClick={() =>
                        setSelectedMemberId((prev) =>
                          prev === row.member.id ? 'All' : row.member.id,
                        )
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="font-semibold text-slate-900">
                          {row.member.name}
                          {!isUserActive(row.member) && (
                            <span className="ml-1.5 text-xs font-normal text-rose-600">(Inactive)</span>
                          )}
                        </div>
                        <div
                          className="text-xs text-slate-500 truncate"
                          title={row.member.email}
                        >
                          {row.member.email}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {perfView === 'sales'
                          ? row.member.sector
                          : `${(row.member.assignedCategories ?? []).join(', ')} · ${row.member.productGroup}`}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                        {row.total}
                      </td>
                      <td className="py-3 px-4 text-right text-blue-700 tabular-nums">
                        {row.ongoing}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-emerald-700 tabular-nums">
                        {row.winCount}
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-rose-700 tabular-nums">
                        {row.lossCount}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700 tabular-nums">
                        {row.rate}%
                      </td>
                      <td className="py-3 px-4 text-right font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIdr(row.projectVal)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatIdr(row.winVal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={perfPagination.currentPage}
            pageSize={perfPagination.pageSize}
            totalItems={perfPagination.totalItems}
            onPageChange={perfPagination.setCurrentPage}
            onPageSizeChange={perfPagination.setPageSize}
            itemLabel={perfView === 'sales' ? 'Sales Reps' : 'Product PICs'}
            scrollTargetRef={perfTableRef}
          />
        </section>

        {/* Global RFQs Table */}
        <section
          ref={globalRfqsTableRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-4"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                Global Enterprise RFQs ({rfqPagination.totalItems})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {readOnly
                  ? 'Full cross-company executive visibility across all Sales sectors and Product divisions (Read-Only).'
                  : 'Full cross-company visibility across all Sales sectors and Product divisions.'}
              </p>
            </div>

            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">RFQ Number</th>
                  <th className="py-2.5 px-4">Title &amp; Categories</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Sales Rep / Sector</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Created Date</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Project Value (IDR)</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                {rfqPagination.paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      {rfqPagination.isLoading
                        ? 'Loading RFQs...'
                        : 'No RFQs match the selected global filters.'}
                    </td>
                  </tr>
                ) : (
                  rfqPagination.paginatedRows.map((rfq) => (
                    <tr
                      key={rfq.id}
                      onClick={() => onSelectRfq(rfq)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                        {rfq.rfqNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 line-clamp-1">{rfq.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {rfq.items.map((i) => i.category).join(' · ')}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {rfq.customerName}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {formatNameWithInactive(rfq.salesName, users, {
                          id: rfq.salesId,
                          email: rfq.salesEmail,
                        })}{' '}
                        ({rfq.salesSector})
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatDisplayDate(rfq.createdDate)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatIdr(getScopedValue(rfq))}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge
                            status={rfq.status}
                            hasRevisionRequest={rfq.hasRevisionRequest}
                          />
                          {rfqNeedsReassignment(rfq, users) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-amber-50 text-amber-800 border-amber-300">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>Needs Reassignment</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRfq(rfq);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={rfqPagination.currentPage}
            pageSize={rfqPagination.pageSize}
            totalItems={rfqPagination.totalItems}
            onPageChange={rfqPagination.setCurrentPage}
            onPageSizeChange={rfqPagination.setPageSize}
            itemLabel="RFQs"
            scrollTargetRef={globalRfqsTableRef}
            isLoading={rfqPagination.isLoading}
          />
        </section>
      </div>
    );
  }

  // ================= TAB 2: MANAGE USERS =================
  if (activeTab === 'users') {
    return (
      <div className="space-y-6">
        {userActionToast && (
          <div
            role="alert"
            className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-xs ${
              userActionToast.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {userActionToast.ok ? (
                <UserCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold">
                  {userActionToast.ok ? 'User Status Updated' : 'Supabase Update Error'}
                </div>
                <p className="mt-0.5">{userActionToast.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUserActionToast(null)}
              aria-label="Dismiss notification"
              className={`p-1 rounded-lg cursor-pointer ${
                userActionToast.ok
                  ? 'text-emerald-600 hover:bg-emerald-100'
                  : 'text-rose-600 hover:bg-rose-100'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {inviteBanner && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-blue-950">
              <Mail className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  User Created — {inviteBanner.email} (Pending Activation)
                </div>
                <p className="text-blue-800 mt-0.5">
                  {inviteBanner.sentViaEmail
                    ? 'Activation invitation email sent via Supabase Auth. You can also copy and share their activation link directly.'
                    : inviteBanner.note ||
                      'Share the activation link below so your colleague can set their password.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(inviteBanner.activationUrl);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Activation Link</span>
              </button>
              <button
                type="button"
                onClick={() => setInviteBanner(null)}
                aria-label="Dismiss invitation banner"
                className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <section
          ref={usersTableRef}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-4"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                User &amp; Role Directory ({filteredUsers.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Invite new colleagues via activation link or edit Sales Reps, multi-category Product PICs, Managers, and VPs.
              </p>
            </div>

            <button
              type="button"
              onClick={openCreateUserModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add New User</span>
            </button>
          </div>

          <div className="px-6 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <label htmlFor="sa-user-role-filter" className="text-xs font-medium text-slate-600">
                Filter Role:
              </label>
              <select
                id="sa-user-role-filter"
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value as 'All' | UserRole)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="All">All Roles ({users.length})</option>
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email, sector, category..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Name &amp; Title</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Role</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4">Assigned Categories / Scope</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                {usersPagination.paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No users match the selected role or search query.
                    </td>
                  </tr>
                ) : (
                  usersPagination.paginatedItems.map((user) => {
                  const scopeText =
                    user.role === 'PRODUCT_PIC'
                      ? (user.assignedCategories ?? []).join(' · ') || 'Unassigned'
                      : user.role === 'SALES'
                      ? `Sector: ${user.sector}`
                      : user.role === 'SALES_ADMIN'
                      ? 'Quotation Pool & Margin/Shipping Calculation'
                      : user.role === 'SALES_MANAGER' || user.role === 'VP_SALES'
                      ? `Sectors: ${(user.sectors ?? []).join(' · ')}`
                      : user.role === 'PRODUCT_MANAGER' || user.role === 'VP_PRODUCT'
                      ? `Groups: ${(user.productGroups ?? []).join(' · ')}`
                      : 'All Organization Scope';

                  const active = isUserActive(user);
                  const isPending = active && user.status === 'Pending Activation';
                  const isSelf = effectiveCurrentUser?.id === user.id;
                  const isToggling = togglingUserId === user.id;
                  const managerObj = user.managerId
                    ? users.find((m) => m.id === user.managerId)
                    : undefined;

                  return (
                    <tr
                      key={user.id}
                      className={`transition-colors ${active ? 'hover:bg-slate-50' : 'bg-slate-50/70'}`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {user.name}
                          {!active && (
                            <span className="ml-1.5 text-xs font-normal text-slate-500">
                              (Deactivated)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{user.title}</div>
                      </td>
                      <td
                        className="py-3 px-4 text-slate-700 whitespace-nowrap max-w-[240px]"
                        title={user.email}
                      >
                        <div className="truncate">{user.email}</div>
                        {user.phone && (
                          <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                            {user.phone}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800">
                        {ROLE_LABELS[user.role]}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full border text-xs font-medium ${
                            !active
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : isPending
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {!active ? 'Deactivated' : isPending ? 'Pending Activation' : 'Active'}
                        </span>
                        {!active && user.deactivatedAt && (
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            {formatDisplayDate(user.deactivatedAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        <div>{scopeText}</div>
                        {(user.department || managerObj) && (
                          <div className="text-xs text-slate-500 mt-0.5">
                            {user.department ? `Dept: ${user.department}` : ''}
                            {user.department && managerObj ? ' · ' : ''}
                            {managerObj
                              ? `Reports to: ${formatNameWithInactive(managerObj.name, users, {
                                  id: managerObj.id,
                                  email: managerObj.email,
                                })}`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isPending && (
                            <button
                              type="button"
                              onClick={() => handleCopyActivationLink(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-700 cursor-pointer"
                            >
                              {copiedUserId === user.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy Activation Link</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditUserModal(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {onToggleUserActive && (
                            active ? (
                              <button
                                type="button"
                                disabled={isSelf || isToggling}
                                title={
                                  isSelf
                                    ? 'You cannot deactivate your own active session'
                                    : 'Deactivate user account'
                                }
                                onClick={() => {
                                  setDeactivateModalError('');
                                  setConfirmDeactivateUser(user);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-rose-700 cursor-pointer"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>Deactivate</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={async () => {
                                  setTogglingUserId(user.id);
                                  setUserActionToast(null);
                                  try {
                                    const res = await onToggleUserActive(user, true);
                                    if (!res.ok) {
                                      setUserActionToast({
                                        ok: false,
                                        message:
                                          res.error ||
                                          `Failed to reactivate ${user.name} in public.profiles.`,
                                      });
                                    } else {
                                      setUserActionToast({
                                        ok: true,
                                        message: `${user.name} has been reactivated in public.profiles.`,
                                      });
                                      if (onRefreshProfiles) void onRefreshProfiles();
                                    }
                                  } finally {
                                    setTogglingUserId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-medium text-emerald-700 cursor-pointer"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>{isToggling ? 'Updating...' : 'Reactivate'}</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={usersPagination.currentPage}
            pageSize={usersPagination.pageSize}
            totalItems={usersPagination.totalItems}
            onPageChange={usersPagination.setCurrentPage}
            onPageSizeChange={usersPagination.setPageSize}
            itemLabel="Users"
            scrollTargetRef={usersTableRef}
          />
        </section>

        {/* Deactivate User Confirmation Modal */}
        {confirmDeactivateUser && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-slate-200 bg-rose-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-rose-900 font-semibold text-base">
                  <UserX className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Deactivate User Account</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeactivateModalError('');
                    setConfirmDeactivateUser(null);
                  }}
                  aria-label="Close confirmation modal"
                  className="p-1.5 rounded-lg text-rose-500 hover:text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 space-y-3 text-sm text-slate-700">
                <p>
                  Are you sure you want to deactivate{' '}
                  <strong className="text-slate-900">{confirmDeactivateUser.name}</strong> (
                  <span className="text-slate-600">{confirmDeactivateUser.email}</span>)?
                </p>
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">What happens next:</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li>This user will immediately lose sign-in and Quick Switch access.</li>
                    <li>They will be excluded from new RFQ auto-assignments and Sales Admin workloads.</li>
                    <li>
                      All historical RFQs, pricing quotes, and audit trails remain completely intact.
                    </li>
                  </ul>
                </div>
                {deactivateModalError && (
                  <div
                    role="alert"
                    className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-800 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{deactivateModalError}</span>
                  </div>
                )}
              </div>
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDeactivateModalError('');
                    setConfirmDeactivateUser(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={togglingUserId === confirmDeactivateUser.id}
                  onClick={async () => {
                    const target = confirmDeactivateUser;
                    if (!onToggleUserActive) return;
                    setTogglingUserId(target.id);
                    setDeactivateModalError('');
                    setUserActionToast(null);
                    try {
                      const res = await onToggleUserActive(target, false);
                      if (!res.ok) {
                        const msg =
                          res.error ||
                          `Failed to deactivate ${target.name} in public.profiles.`;
                        setDeactivateModalError(msg);
                        setUserActionToast({ ok: false, message: msg });
                      } else {
                        setConfirmDeactivateUser(null);
                        setUserActionToast({
                          ok: true,
                          message: `${target.name} has been deactivated in public.profiles.`,
                        });
                        if (onRefreshProfiles) void onRefreshProfiles();
                      }
                    } finally {
                      setTogglingUserId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-medium cursor-pointer"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>
                    {togglingUserId === confirmDeactivateUser.id
                      ? 'Deactivating...'
                      : 'Confirm Deactivate'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add / Edit User Modal */}
        {isUserModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-800">
                    {editingUser ? `Edit User — ${editingUser.name}` : 'Add New User'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configure account credentials, role hierarchy, and multi-category assignments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  aria-label="Close user modal"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveUserSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
                {uFormError && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 text-xs">
                    {uFormError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <label htmlFor="u-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="u-name"
                      type="text"
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      placeholder="e.g., Rina Wijaya"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="u-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Corporate Email <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="u-email"
                      type="email"
                      value={uEmail}
                      onChange={(e) => setUEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <label htmlFor="u-role" className="block text-xs font-medium text-slate-700 mb-1">
                      Role <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="u-role"
                      value={uRole}
                      disabled={editingUser?.role === 'SUPER_ADMIN'}
                      onChange={(e) => setURole(e.target.value as UserRole)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="SALES">Sales Rep</option>
                      <option value="SALES_ADMIN">Sales Admin (Quotation Desk)</option>
                      <option value="PRODUCT_PIC">Product PIC (Multi-Category)</option>
                      <option value="SALES_MANAGER">Sales Manager</option>
                      <option value="VP_SALES">VP Sales</option>
                      <option value="PRODUCT_MANAGER">Product Manager</option>
                      <option value="VP_PRODUCT">VP Product</option>
                      <option value="B2B_HEAD">B2B Head (Global Read-Only)</option>
                      {editingUser?.role === 'SUPER_ADMIN' && (
                        <option value="SUPER_ADMIN">Super Admin</option>
                      )}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="u-title" className="block text-xs font-medium text-slate-700 mb-1">
                      Job Title (Optional)
                    </label>
                    <input
                      id="u-title"
                      type="text"
                      value={uTitle}
                      onChange={(e) => setUTitle(e.target.value)}
                      placeholder="Auto-filled from role if left blank"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="u-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone / WhatsApp Number (for Quotation Signature)
                  </label>
                  <input
                    id="u-phone"
                    type="tel"
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    placeholder="e.g., +62857-1006-5623"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="u-password" className="block text-xs font-medium text-slate-700">
                      Login Password
                    </label>
                    <span className="text-xs text-slate-500">
                      Default: {DEFAULT_USER_PASSWORD}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="u-password"
                      type={showUPassword ? 'text' : 'password'}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      placeholder={DEFAULT_USER_PASSWORD}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUPassword((prev) => !prev)}
                      aria-label={showUPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showUPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Pre-filled with <span className="font-medium text-slate-700">{DEFAULT_USER_PASSWORD}</span> so newly created accounts can sign in immediately.
                  </p>
                </div>

                {/* Optional Department & Reporting Manager Mapping */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="u-department"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Department / Division (Optional)
                    </label>
                    <input
                      id="u-department"
                      type="text"
                      value={uDepartment}
                      onChange={(e) => setUDepartment(e.target.value)}
                      placeholder="e.g., HICE, General Industrial, FMCG"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="u-manager"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Reports To (Manager / VP)
                    </label>
                    <select
                      id="u-manager"
                      value={uManagerId}
                      onChange={(e) => setUManagerId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="">— No Direct Manager Assigned —</option>
                      {users
                        .filter(
                          (m) =>
                            m.id !== editingUser?.id &&
                            (m.role === 'PRODUCT_MANAGER' ||
                              m.role === 'VP_PRODUCT' ||
                              m.role === 'SALES_MANAGER' ||
                              m.role === 'VP_SALES' ||
                              m.role === 'B2B_HEAD' ||
                              m.role === 'SUPER_ADMIN'),
                        )
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({ROLE_LABELS[m.role]})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                {/* Role-Specific Assignment */}
                {uRole === 'SALES' && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <label htmlFor="u-sector" className="block text-xs font-semibold text-slate-900">
                      Assign Sales Team Sector <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="u-sector"
                      value={availableSectors.includes(uSector) ? uSector : '__CUSTOM__'}
                      onChange={(e) => setUSector(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {availableSectors.map((sec) => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                      <option value="__CUSTOM__">+ Enter New Sales Sector...</option>
                    </select>
                    {uSector === '__CUSTOM__' && (
                      <input
                        type="text"
                        value={uCustomSector}
                        onChange={(e) => setUCustomSector(e.target.value)}
                        placeholder="e.g., Healthcare or Energy"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    )}
                  </div>
                )}

                {uRole === 'PRODUCT_PIC' && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                    <div>
                      <label
                        htmlFor="u-prod-group"
                        className="block text-xs font-semibold text-slate-900 mb-1.5"
                      >
                        Primary Product Division
                      </label>
                      <select
                        id="u-prod-group"
                        value={uProductGroup}
                        onChange={(e) => setUProductGroup(e.target.value as ProductGroup)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {PRODUCT_GROUPS.map((grp) => (
                          <option key={grp} value={grp}>
                            {grp}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-slate-900">
                          Assigned Product Categories (Select 1 or Multiple){' '}
                          <span className="text-rose-600">*</span>
                        </span>
                        <span className="text-xs text-slate-600 tabular-nums">
                          {uAssignedCategories.length} selected
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {PRODUCT_GROUPS.map((grp) => {
                          const groupCats = categoryConfigs.filter((c) => c.productGroup === grp);
                          return (
                            <div
                              key={grp}
                              className="bg-white border border-slate-200 rounded-lg p-3 space-y-2"
                            >
                              <div className="text-[11px] font-semibold text-slate-500">
                                {grp}
                              </div>
                              <div className="space-y-1.5">
                                {groupCats.map((cat) => {
                                  const catActive = isCategoryActive(cat);
                                  const isChecked = uAssignedCategories.includes(cat.name);
                                  return (
                                    <label
                                      key={cat.id}
                                      className={`flex items-center gap-2 text-xs ${
                                        !catActive && !isChecked
                                          ? 'text-slate-400 cursor-not-allowed'
                                          : 'text-slate-800 cursor-pointer'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={!catActive && !isChecked}
                                        checked={isChecked}
                                        onChange={() => toggleAssignedCategory(cat.name)}
                                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                      />
                                      <span>
                                        {cat.name}
                                        {!catActive && (
                                          <span className="ml-1 text-[11px] text-rose-600">
                                            (Inactive)
                                          </span>
                                        )}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {(uRole === 'SALES_MANAGER' || uRole === 'VP_SALES') && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Managed Sales Sectors <span className="text-rose-600">*</span>
                    </div>
                    <div className="flex flex-wrap gap-3 pt-1">
                      {availableSectors.map((sec) => (
                        <label
                          key={sec}
                          className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={uSectors.includes(sec)}
                            onChange={() => toggleMultiSector(sec)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>{sec}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {(uRole === 'PRODUCT_MANAGER' || uRole === 'VP_PRODUCT') && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Managed Product Divisions <span className="text-rose-600">*</span>
                    </div>
                    <div className="flex flex-wrap gap-4 pt-1">
                      {PRODUCT_GROUPS.map((grp) => (
                        <label
                          key={grp}
                          className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={uProductGroups.includes(grp)}
                            onChange={() => toggleMultiGroup(grp)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>{grp}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsUserModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{editingUser ? 'Save User Changes' : 'Create User'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ================= TAB 4: MICROSOFT TEAMS INTEGRATION =================
  if (activeTab === 'teams') {
    return (
      <div className="space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                <MessageSquareShare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-800">
                  Microsoft Teams Workflows Webhook Integration
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure HTTPS Power Automate / Teams Workflows webhook URLs per division channel. Notifications fire automatically as Adaptive Cards without blocking RFQ updates.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveWebhooksSubmit} className="p-6 space-y-5">
            {webhookSaveStatus && (
              <div
                className={`rounded-lg border px-4 py-3 text-xs font-medium ${
                  webhookSaveStatus.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {webhookSaveStatus.message}
              </div>
            )}

            <div className="space-y-4">
              {TEAMS_WEBHOOK_CHANNELS.map((channel) => {
                const value = draftWebhooks[channel.key];
                const testResult = testResults[channel.key];
                return (
                  <div
                    key={channel.key}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`teams-${channel.key}`}
                        className="text-xs font-semibold text-slate-900"
                      >
                        {channel.label}
                      </label>
                      <span className="text-xs text-slate-500">{channel.key}</span>
                    </div>
                    <p className="text-xs text-slate-500">{channel.description}</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id={`teams-${channel.key}`}
                        type="url"
                        value={value}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setDraftWebhooks((prev) => ({ ...prev, [channel.key]: nextVal }));
                          setWebhookSaveStatus(null);
                        }}
                        placeholder={channel.placeholder}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        disabled={!value.trim() || testingKey === channel.key}
                        onClick={() => void handleTestWebhook(channel.key)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5 text-blue-600" />
                        <span>
                          {testingKey === channel.key
                            ? 'Sending...'
                            : 'Send Test Notification'}
                        </span>
                      </button>
                    </div>
                    {testResult && (
                      <div
                        className={`text-xs font-medium ${
                          testResult.ok ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {testResult.note}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-4 flex-wrap">
              <span className="text-xs text-slate-500">
                {loadingWebhooks
                  ? 'Syncing saved webhook URLs from public.system_settings...'
                  : 'Stored in public.system_settings. Only HTTPS Teams/Workflow URLs are permitted.'}
              </span>
              <button
                type="submit"
                disabled={savingWebhooks || loadingWebhooks}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingWebhooks ? 'Saving...' : 'Save Webhook URLs'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // ================= TAB 5: QUOTATION PDF BRANDING ASSETS =================
  if (activeTab === 'branding') {
    const brandingFields: Array<{
      key: BrandingSettingKey;
      label: string;
      description: string;
      fallbackSummary: string;
      acceptHint: string;
    }> = [
      {
        key: 'branding_logo_left',
        label: 'Top-Left Corporate Logo (GDN — Global Digital Niaga)',
        description:
          'Appears on the top-left of every generated A4 Surat Penawaran PDF. Leave blank to render the crisp vector GDN Global Digital Niaga badge.',
        fallbackSummary: 'Vector Default: GDN — PT Global Digital Niaga Tbk',
        acceptHint: 'Recommended PNG/JPEG ~400×120px',
      },
      {
        key: 'branding_logo_right',
        label: 'Top-Right Brand Logo (Blibli for Business)',
        description:
          'Appears on the top-right of every generated A4 Surat Penawaran PDF. Leave blank to render the crisp vector blibli for business badge.',
        fallbackSummary: 'Vector Default: blibli for business',
        acceptHint: 'Recommended PNG/JPEG ~400×120px',
      },
      {
        key: 'branding_footer_banner',
        label: 'Bottom Footer Banner (Gedung Sarana Jaya Strip)',
        description:
          'Appears along the bottom edge of every PDF page. Leave blank to render the Blibli blue footer strip with Gedung Sarana Jaya address & phone.',
        fallbackSummary:
          'Vector Default: Gedung Sarana Jaya, Jl. Budi Kemuliaan No.1, Gambir, Jakarta Pusat 10110 · +62 21 50881370',
        acceptHint: 'Recommended wide banner PNG/JPEG ~1200×140px',
      },
    ];

    return (
      <div className="space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-800">
                  Official Quotation PDF Branding Assets (Surat Penawaran)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload custom PNG/JPEG logos or paste HTTPS image URLs stored in{' '}
                  <span className="font-mono text-slate-700">system_settings</span>. Vector defaults apply automatically whenever a slot is empty.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveBrandingSubmit} className="p-6 space-y-5">
            {brandingStatus && (
              <div
                className={`rounded-lg border px-4 py-3 text-xs font-medium ${
                  brandingStatus.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {brandingStatus.message}
              </div>
            )}

            <div className="space-y-4">
              {brandingFields.map((field) => {
                const value = draftBranding[field.key];
                return (
                  <div
                    key={field.key}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{field.label}</div>
                        <p className="text-xs text-slate-500 mt-0.5">{field.description}</p>
                      </div>
                      <span className="text-xs font-mono text-slate-500">{field.key}</span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-3 min-h-[76px] flex items-center justify-center overflow-hidden">
                        {value ? (
                          <img
                            src={value}
                            alt={field.label}
                            className="max-h-14 max-w-full object-contain"
                          />
                        ) : (
                          <div className="text-center px-2">
                            {field.key === 'branding_logo_left' && (
                              <div className="inline-flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-xs font-bold tracking-wider">
                                  GDN
                                </span>
                                <span className="text-xs font-semibold text-slate-800">
                                  PT Global Digital Niaga Tbk
                                </span>
                              </div>
                            )}
                            {field.key === 'branding_logo_right' && (
                              <div className="inline-flex flex-col items-end leading-tight">
                                <span className="text-base font-extrabold text-sky-600 tracking-tight lowercase">
                                  blibli
                                </span>
                                <span className="text-[11px] font-semibold text-slate-600 -mt-1">
                                  for business
                                </span>
                              </div>
                            )}
                            {field.key === 'branding_footer_banner' && (
                              <div className="w-full bg-sky-600 text-white text-[11px] font-medium px-3 py-1.5 rounded">
                                Gedung Sarana Jaya, Jl. Budi Kemuliaan No.1, Gambir, Jakarta Pusat 10110 · +62 21 50881370
                              </div>
                            )}
                            <div className="text-[11px] text-slate-400 mt-1">
                              {field.fallbackSummary}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="lg:col-span-7 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                            <Upload className="w-3.5 h-3.5 text-blue-600" />
                            <span>Upload PNG / JPEG</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                void handleBrandingFileSelect(field.key, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {value && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftBranding((prev) => ({ ...prev, [field.key]: '' }))
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Use Vector Default</span>
                            </button>
                          )}
                          <span className="text-xs text-slate-500">{field.acceptHint}</span>
                        </div>

                        <input
                          type="text"
                          value={value.startsWith('data:image/') ? '' : value}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setDraftBranding((prev) => ({ ...prev, [field.key]: nextVal }));
                            setBrandingStatus(null);
                          }}
                          placeholder={
                            value.startsWith('data:image/')
                              ? 'Compressed image uploaded (clear to enter custom HTTPS URL)'
                              : 'Or paste an HTTPS image URL (e.g., https://.../logo.png)'
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-4 flex-wrap">
              <span className="text-xs text-slate-500">
                Changes take effect immediately on all newly downloaded Surat Penawaran PDFs.
              </span>
              <button
                type="submit"
                disabled={savingBranding}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingBranding ? 'Saving...' : 'Save Branding Assets'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // ================= TAB 3: MANAGE PRODUCT CATEGORIES =================
  return (
    <div className="space-y-6">
      <section
        ref={categoriesTableRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-4"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              Product Categories &amp; Routing Matrix ({categoryConfigs.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Create new product categories, set Sales sector access policies, and assign one or more Product PICs.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateCategoryModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Create New Category</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">Category Name</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Product Group</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4">Sales Sector Restriction</th>
                <th className="py-2.5 px-4">Assigned Product PIC(s)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
              {categoriesPagination.paginatedItems.map((cat) => {
                const assignedPics = productPics.filter((u) =>
                  (u.assignedCategories ?? []).includes(cat.name),
                );
                const active = isCategoryActive(cat);
                const isToggling = togglingCategoryId === cat.id;
                return (
                  <tr
                    key={cat.id}
                    className={`transition-colors ${active ? 'hover:bg-slate-50' : 'bg-slate-50/70'}`}
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      <span>{cat.name}</span>
                      {!active && (
                        <span className="ml-1.5 text-xs font-normal text-slate-500">
                          (Hidden from new RFQs)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {cat.productGroup}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full border text-xs font-medium ${
                          active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {cat.sectorAccess === 'NON_PUPUK'
                        ? 'All Non-Pupuk Sales'
                        : `Locked to ${cat.restrictedSector} Sales Only`}
                    </td>
                    <td className="py-3 px-4">
                      {assignedPics.length === 0 ? (
                        <span className="text-amber-700 font-medium">No Product PIC assigned</span>
                      ) : (
                        <div className="space-y-0.5">
                          {assignedPics.map((pic) => (
                            <div key={pic.id} className="text-slate-800">
                              <span className="font-medium">{pic.name}</span>{' '}
                              <span className="text-xs text-slate-500">
                                ({pic.email})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCategoryModal(cat)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {onToggleCategoryActive && (
                          active ? (
                            <button
                              type="button"
                              disabled={isToggling}
                              onClick={() => {
                                setDeactivateCatModalError('');
                                setConfirmDeactivateCategory(cat);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-rose-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Deactivate</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isToggling}
                              onClick={async () => {
                                setTogglingCategoryId(cat.id);
                                try {
                                  await onToggleCategoryActive(cat, true);
                                } finally {
                                  setTogglingCategoryId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-medium text-emerald-700 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isToggling ? 'Updating...' : 'Reactivate'}</span>
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination
          currentPage={categoriesPagination.currentPage}
          pageSize={categoriesPagination.pageSize}
          totalItems={categoriesPagination.totalItems}
          onPageChange={categoriesPagination.setCurrentPage}
          onPageSizeChange={categoriesPagination.setPageSize}
          itemLabel="Categories"
          scrollTargetRef={categoriesTableRef}
        />
      </section>

      {/* Deactivate Category Confirmation Modal */}
      {confirmDeactivateCategory && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 bg-rose-50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-rose-900 font-semibold text-base">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Deactivate Product Category</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeactivateCatModalError('');
                  setConfirmDeactivateCategory(null);
                }}
                aria-label="Close confirmation modal"
                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-800 hover:bg-rose-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-sm text-slate-700">
              <p>
                Are you sure you want to deactivate{' '}
                <strong className="text-slate-900">{confirmDeactivateCategory.name}</strong> (
                <span className="text-slate-600">{confirmDeactivateCategory.productGroup}</span>)?
              </p>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                <div className="font-semibold">What happens next:</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>
                    This category will be hidden from all new RFQ creation and new-item category dropdowns.
                  </li>
                  <li>
                    All historical RFQs, line items, and published quotations referencing this category remain completely intact.
                  </li>
                  <li>You can reactivate it anytime from this matrix.</li>
                </ul>
              </div>
              {deactivateCatModalError && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-800 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{deactivateCatModalError}</span>
                </div>
              )}
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeactivateCatModalError('');
                  setConfirmDeactivateCategory(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={togglingCategoryId === confirmDeactivateCategory.id}
                onClick={async () => {
                  const target = confirmDeactivateCategory;
                  if (!onToggleCategoryActive) return;
                  setTogglingCategoryId(target.id);
                  setDeactivateCatModalError('');
                  try {
                    const res = await onToggleCategoryActive(target, false);
                    if (!res.ok) {
                      setDeactivateCatModalError(
                        res.error ||
                          `Failed to deactivate ${target.name} in public.product_categories.`,
                      );
                    } else {
                      setConfirmDeactivateCategory(null);
                    }
                  } finally {
                    setTogglingCategoryId(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-medium cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>
                  {togglingCategoryId === confirmDeactivateCategory.id
                    ? 'Deactivating...'
                    : 'Confirm Deactivate'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Category Modal */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-800">
                  {editingCategory
                    ? `Edit Category — ${editingCategory.name}`
                    : 'Create New Product Category'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  New categories immediately appear in Sales RFQ forms and Manager/VP dashboards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                aria-label="Close category modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveCategorySubmit}
              className="flex-1 overflow-y-auto p-6 space-y-4"
            >
              {cFormError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 text-xs">
                  {cFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="cat-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Category Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="cat-name"
                    type="text"
                    value={cName}
                    disabled={Boolean(editingCategory)}
                    onChange={(e) => setCName(e.target.value)}
                    placeholder="e.g., Networking, Solar Panel"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cat-group"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Product Group <span className="text-rose-600">*</span>
                  </label>
                  <select
                    id="cat-group"
                    value={cGroup}
                    onChange={(e) => setCGroup(e.target.value as ProductGroup)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {PRODUCT_GROUPS.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-900">Sales Sector Access</div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="sector-access"
                      checked={cSectorAccess === 'NON_PUPUK'}
                      onChange={() => setCSectorAccess('NON_PUPUK')}
                      className="text-blue-600 focus:ring-blue-600"
                    />
                    <span>Standard — All Non-Pupuk Sales (FMCG, FSI, Services)</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="sector-access"
                      checked={cSectorAccess === 'RESTRICTED_SECTOR'}
                      onChange={() => setCSectorAccess('RESTRICTED_SECTOR')}
                      className="text-blue-600 focus:ring-blue-600"
                    />
                    <span>Restricted to Specific Sales Sector</span>
                  </label>

                  {cSectorAccess === 'RESTRICTED_SECTOR' && (
                    <div className="pl-6">
                      <select
                        value={cRestrictedSector}
                        onChange={(e) => setCRestrictedSector(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {availableSectors.map((sec) => (
                          <option key={sec} value={sec}>
                            {sec} Sales Only
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Assign Product PIC(s)
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {cAssignedPicIds.length} assigned
                  </span>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                  {productPics.map((pic) => {
                    const picActive = isUserActive(pic);
                    const isChecked = cAssignedPicIds.includes(pic.id);
                    return (
                      <label
                        key={pic.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                          !picActive && !isChecked
                            ? 'bg-slate-50 opacity-60 cursor-not-allowed'
                            : 'hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!picActive && !isChecked}
                            checked={isChecked}
                            onChange={() => toggleCategoryPic(pic.id)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {pic.name}
                              {!picActive && (
                                <span className="ml-1.5 text-[11px] text-rose-600">(Inactive)</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 truncate" title={pic.email}>
                              {pic.email}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs text-slate-500 shrink-0">
                          {(pic.assignedCategories ?? []).join(', ') || 'None'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingCategory ? 'Save Category' : 'Create Category'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
