import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivateAccountPage } from './components/ActivateAccountPage';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { ExecutiveRfqDetailModal } from './components/ExecutiveRfqDetailModal';
import { ExportReportModal } from './components/ExportReportModal';
import { DEACTIVATED_ACCOUNT_ERROR, LoginPage } from './components/LoginPage';
import { MultiLocationRfqWorkspace } from './components/MultiLocationRfqWorkspace';
import { ProductPricingModal } from './components/ProductPricingModal';
import { ProductQueue } from './components/ProductQueue';
import { ReportsView } from './components/ReportsView';
import { SalesAdminPortal, SalesAdminTab } from './components/SalesAdminPortal';
import { SalesCreateRfq } from './components/SalesCreateRfq';
import { SalesRfqList } from './components/SalesRfqList';
import { SalesRfqModal } from './components/SalesRfqModal';
import { ExecutiveTab, ProductTab, SalesTab, Sidebar } from './components/Sidebar';
import { SummaryMetric, SummaryWidgets } from './components/SummaryWidgets';
import { SuperAdminConsole, SuperAdminTab } from './components/SuperAdminConsole';
import { SystemFlowGuide } from './components/SystemFlowGuide';
import { ToastContainer } from './components/ToastContainer';
import { TopBar } from './components/TopBar';
import {
  ALL_USERS,
  buildSeedNotifications,
  buildSeedRfqs,
  getCategoriesForUser,
  getPicRecipientsForCategory,
  getPrimaryPicForCategory,
  INITIAL_CUSTOMERS,
  INITIAL_PRODUCT_CATEGORIES,
} from './data/seedData';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { toast } from './lib/toast';
import {
  syncCreatedRfqToMultiLoc,
  syncProductPricingToMultiLoc,
} from './lib/multiLocationRfq';
import {
  checkProfileIsActive,
  EMPTY_BRANDING_SETTINGS,
  EMPTY_WEBHOOK_SETTINGS,
  fetchAllAppData,
  fetchCategoriesFromDb,
  fetchLatestCustomerTopDays,
  fetchLiveUsersWithProfilesFromDb,
  fetchRfqDetailFromDb,
  fetchWebhookSettingsWithStatusFromDb,
  mergeProfilesIntoUsers,
  saveBrandingSettingsInDb,
  saveWebhookSettingsInDb,
  seedDatabaseWithInitialData,
  subscribeToDatabaseChanges,
  updateCategoryActiveStatusInDb,
  updateUserProfileActiveStatusInDb,
  upsertCategoryInDb,
  upsertRfqAndItemsInDb,
  upsertUserInDb,
} from './lib/supabaseData';
import { QuotationBatchExtraMeta } from './components/QuotationPreviewModal';
import {
  notifyTeamsOutcomeClosed,
  notifyTeamsProductPriced,
  notifyTeamsQuotationPublished,
  notifyTeamsQuotationRequested,
  notifyTeamsReNegotiation,
  notifyTeamsRfqSubmittedOrEdited,
  sendTeamsNotification,
} from './lib/teamsWebhook';
import {
  AppNotification,
  AppUser,
  BrandingSettings,
  Customer,
  ProductCategoryConfig,
  QuotationBatch,
  QuotationRequest,
  QuotationRequestItemConfig,
  RFQ,
  RfqItem,
  RfqRevisionChangeItem,
  RfqRevisionHistoryEntry,
  TeamsWebhookSettings,
} from './types/rfq';
import { setPdfBrandingSettings } from './utils/pdfGenerator';
import {
  calculateCofPercent,
  computeLinePricing,
  deriveRfqStatusFromItems,
  formatIdr,
  generateBatchQuotationNumber,
  generateNextRfqNumber,
  getMinMarginPercent,
  getOffsetIsoDate,
  getTodayIsoDate,
  isItemDropshipOrNonPhysical,
  isItemPricedByProduct,
  isItemPricedForCustomerQuote,
  isUserActive,
  rfqNeedsShippingCalculation,
  UnifiedStatusFilter,
} from './utils/formatters';

const STORAGE_KEYS = {
  rfqs: 'bfbperjuangan_rfqs_v9',
  notifications: 'bfbperjuangan_notifications_v8',
  currentUserId: 'bfbperjuangan_current_user_v7',
  users: 'bfbperjuangan_users_v9',
  categories: 'bfbperjuangan_categories_v5',
  webhooks: 'bfbperjuangan_teams_webhooks_v1',
  branding: 'bfbperjuangan_branding_v1',
};

function loadFromStorage<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

export default function App() {
  const [rfqs, setRfqs] = useState<RFQ[]>(() => loadFromStorage(STORAGE_KEYS.rfqs, buildSeedRfqs));
  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    loadFromStorage(STORAGE_KEYS.notifications, buildSeedNotifications),
  );
  const [users, setUsers] = useState<AppUser[]>(() =>
    loadFromStorage(STORAGE_KEYS.users, () => ALL_USERS),
  );
  const [categoryConfigs, setCategoryConfigs] = useState<ProductCategoryConfig[]>(() =>
    loadFromStorage(STORAGE_KEYS.categories, () => INITIAL_PRODUCT_CATEGORIES),
  );
  const [customers, setCustomers] = useState<Customer[]>(INITIAL_CUSTOMERS);
  const [webhookSettings, setWebhookSettings] = useState<TeamsWebhookSettings>(() =>
    loadFromStorage(STORAGE_KEYS.webhooks, () => EMPTY_WEBHOOK_SETTINGS),
  );
  const [brandingSettings, setBrandingSettings] = useState<BrandingSettings>(() =>
    loadFromStorage(STORAGE_KEYS.branding, () => EMPTY_BRANDING_SETTINGS),
  );
  const [isActivationRoute, setIsActivationRoute] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/activate-account';
    } catch {
      return false;
    }
  });
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.currentUserId);
    } catch {
      return null;
    }
  });

  const [salesTab, setSalesTab] = useState<SalesTab>('ongoing');
  const [salesAdminTab, setSalesAdminTab] = useState<SalesAdminTab>('multiloc');
  const [selectedSalesAdminRequestId, setSelectedSalesAdminRequestId] = useState<string | null>(
    null,
  );
  const [selectedBuilderRfqId, setSelectedBuilderRfqId] = useState<string | null>(null);
  const [productTab, setProductTab] = useState<ProductTab>('queue');
  const [executiveTab, setExecutiveTab] = useState<ExecutiveTab>('overview');
  const [superAdminTab, setSuperAdminTab] = useState<SuperAdminTab>('overview');
  const [salesStatusFilter, setSalesStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [productStatusFilter, setProductStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [deepLinkedRfqFallback, setDeepLinkedRfqFallback] = useState<RFQ | null>(null);
  const [pendingDeepLinkRfqKey, setPendingDeepLinkRfqKey] = useState<string | null>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('rfq');
      return param ? param.trim() : null;
    } catch {
      return null;
    }
  });
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [showSystemGuide, setShowSystemGuide] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [rfqDataVersion, setRfqDataVersion] = useState(0);
  const [sessionErrorMsg, setSessionErrorMsg] = useState('');
  const userStatusEpochRef = useRef(0);
  const handledDeepLinkKeyRef = useRef<string | null>(null);
  const rfqsRef = useRef<RFQ[]>(rfqs);
  useEffect(() => {
    rfqsRef.current = rfqs;
  }, [rfqs]);

  const refreshProfilesFromSupabase = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!isSupabaseConfigured) return { ok: true };
    const startEpoch = userStatusEpochRef.current;
    const res = await fetchLiveUsersWithProfilesFromDb();
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Failed to load live user status from public.profiles.',
      };
    }
    // Discard stale fetch results if a user status mutation occurred while in-flight
    if (userStatusEpochRef.current !== startEpoch) {
      return { ok: true };
    }
    if (res.users) {
      setUsers(res.users);
    } else if (res.profiles) {
      setUsers((prev) => mergeProfilesIntoUsers(prev, res.profiles!));
    }
    return { ok: true };
  }, []);

  const hydrateFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const startEpoch = userStatusEpochRef.current;
    const res = await fetchAllAppData();
    if (!res.configured || !res.dbReady) return;

    if (res.isEmpty) {
      if (userStatusEpochRef.current === startEpoch) {
        setUsers([]);
      }
      setRfqs([]);
      setCategoryConfigs(res.categoryConfigs ?? []);
      if (res.customers && res.customers.length > 0) setCustomers(res.customers);
      setWebhookSettings(res.webhookSettings ?? EMPTY_WEBHOOK_SETTINGS);
      setBrandingSettings(res.brandingSettings ?? EMPTY_BRANDING_SETTINGS);
      setRfqDataVersion((v) => v + 1);
      return;
    }

    if (res.users && userStatusEpochRef.current === startEpoch) {
      setUsers(res.users);
    }
    if (res.categoryConfigs && res.categoryConfigs.length > 0) {
      setCategoryConfigs(res.categoryConfigs);
    }
    if (res.customers && res.customers.length > 0) {
      setCustomers(res.customers);
    }
    if (res.rfqs) setRfqs(res.rfqs);
    if (res.webhookSettings) setWebhookSettings(res.webhookSettings);
    if (res.brandingSettings) setBrandingSettings(res.brandingSettings);
    setRfqDataVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    void refreshProfilesFromSupabase();
    void hydrateFromSupabase();
    const unsubscribe = subscribeToDatabaseChanges(() => {
      void refreshProfilesFromSupabase();
      void hydrateFromSupabase();
    });
    return unsubscribe;
  }, [hydrateFromSupabase, refreshProfilesFromSupabase]);

  useEffect(() => {
    if (!supabase) return;
    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsActivationRoute(true);
      }
    });
    return () => {
      authSub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.rfqs, JSON.stringify(rfqs));
    } catch {
      // Ignore storage quota errors
    }
  }, [rfqs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.notifications, JSON.stringify(notifications));
    } catch {
      // Ignore storage quota errors
    }
  }, [notifications]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
    } catch {
      // Ignore storage quota errors
    }
  }, [users]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(categoryConfigs));
    } catch {
      // Ignore storage quota errors
    }
  }, [categoryConfigs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.webhooks, JSON.stringify(webhookSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [webhookSettings]);

  useEffect(() => {
    setPdfBrandingSettings(brandingSettings);
    try {
      localStorage.setItem(STORAGE_KEYS.branding, JSON.stringify(brandingSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [brandingSettings]);

  useEffect(() => {
    try {
      if (currentUserId) {
        localStorage.setItem(STORAGE_KEYS.currentUserId, currentUserId);
      } else {
        localStorage.removeItem(STORAGE_KEYS.currentUserId);
      }
    } catch {
      // Ignore storage errors
    }
  }, [currentUserId]);

  const currentUser: AppUser | null = useMemo(
    () => users.find((u) => u.id === currentUserId) ?? null,
    [users, currentUserId],
  );

  // Enforce active profile check for signed-in / persisted sessions
  useEffect(() => {
    if (!currentUser) return;
    if (!isUserActive(currentUser)) {
      if (supabase) void supabase.auth.signOut();
      setCurrentUserId(null);
      setSessionErrorMsg(DEACTIVATED_ACCOUNT_ERROR);
      return;
    }

    if (!isSupabaseConfigured || !supabase) return;
    let cancelled = false;
    void (async () => {
      const dbActive = await checkProfileIsActive(
        currentUser.profileId ?? currentUser.id,
        currentUser.email,
      );
      if (!cancelled && dbActive === false) {
        await supabase.auth.signOut();
        setCurrentUserId(null);
        setSessionErrorMsg(DEACTIVATED_ACCOUNT_ERROR);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  // Strict route & tab guard: Logistics Calculator is exclusively accessible by SALES_ADMIN
  useEffect(() => {
    if (!currentUser) return;
    try {
      const pathAndHash = `${window.location.pathname}${window.location.hash}`.toLowerCase();
      const isCalculatorUrl =
        pathAndHash.includes('logistics-calculator') || pathAndHash.includes('/calculator');
      if (isCalculatorUrl) {
        if (currentUser.role === 'SALES_ADMIN') {
          setSalesAdminTab('calculator');
        } else {
          window.history.replaceState({}, '', '/');
          if (currentUser.role === 'SALES') {
            setSalesTab('ongoing');
          } else if (currentUser.role === 'PRODUCT_PIC') {
            setProductTab('queue');
          } else if (currentUser.role === 'SUPER_ADMIN') {
            setSuperAdminTab('overview');
          } else {
            setExecutiveTab('overview');
          }
        }
      }
    } catch {
      // Ignore history API errors in restricted frames
    }
  }, [currentUser]);

  const userNotifications = useMemo(() => {
    if (!currentUser) return [];
    return notifications
      .filter((n) => n.recipientUserId === currentUser.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [notifications, currentUser]);

  // Scoped RFQs per role
  const salesRfqs = useMemo(() => {
    if (!currentUser || currentUser.role !== 'SALES') return [];
    return rfqs
      .filter((r) => r.salesId === currentUser.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rfqs, currentUser]);

  const picRfqs = useMemo(() => {
    if (!currentUser || currentUser.role !== 'PRODUCT_PIC') return [];
    const cats = currentUser.assignedCategories ?? [];
    return rfqs
      .filter((r) => r.items.some((item) => cats.includes(item.category)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rfqs, currentUser]);

  const executiveScopedRfqs = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'SUPER_ADMIN' || currentUser.role === 'B2B_HEAD') {
      return [...rfqs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    if (currentUser.role === 'SALES_MANAGER' || currentUser.role === 'VP_SALES') {
      const sectors = currentUser.sectors ?? [];
      return rfqs
        .filter((r) => sectors.includes(r.salesSector))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    if (currentUser.role === 'PRODUCT_MANAGER' || currentUser.role === 'VP_PRODUCT') {
      const cats = getCategoriesForUser(currentUser, categoryConfigs);
      return rfqs
        .filter((r) => r.items.some((item) => cats.includes(item.category)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return [];
  }, [rfqs, currentUser, categoryConfigs]);

  const salesAdminRfqs = useMemo(() => {
    if (!currentUser || currentUser.role !== 'SALES_ADMIN') return [];
    return rfqs
      .filter((r) => {
        const isPoolOrAssigned =
          r.costCalcStatus === 'UNASSIGNED' ||
          r.costCalcStatus === 'IN_PROGRESS' ||
          r.assignedSalesAdminId === currentUser.id;
        const hasRelevantReq = (r.quotationRequests ?? []).some(
          (req) =>
            (req.assignmentMode === 'BROADCAST' && req.status === 'Waiting Sales Admin') ||
            req.status === 'Quotation In Progress' ||
            req.assignedSalesAdminId === currentUser.id ||
            req.claimedBySalesAdminId === currentUser.id,
        );
        const hasHandledBatch = (r.quotations ?? []).some((b) => b.salesAdminId === currentUser.id);
        return isPoolOrAssigned || hasRelevantReq || hasHandledBatch;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rfqs, currentUser]);

  const selectedRfq = useMemo(
    () =>
      rfqs.find((r) => r.id === selectedRfqId) ??
      (deepLinkedRfqFallback && deepLinkedRfqFallback.id === selectedRfqId
        ? deepLinkedRfqFallback
        : null),
    [rfqs, selectedRfqId, deepLinkedRfqFallback],
  );

  const handleEnsureRfqDetail = useCallback((rfqId: string, summaryFallback?: RFQ) => {
    if (summaryFallback) {
      setRfqs((prev) =>
        prev.some((r) => r.id === rfqId) ? prev : [summaryFallback, ...prev],
      );
    }
    if (!isSupabaseConfigured) return;
    void fetchRfqDetailFromDb(rfqId).then((fullRfq) => {
      if (!fullRfq) return;
      setRfqs((prev) =>
        prev.some((r) => r.id === fullRfq.id)
          ? prev.map((r) => {
              if (r.id !== fullRfq.id) return r;
              const prevMap = new Map(r.items.map((it) => [it.id, it]));
              return {
                ...fullRfq,
                items: fullRfq.items.map((it) => {
                  const oldIt = prevMap.get(it.id);
                  if (
                    (!it.shipmentSplits || it.shipmentSplits.length === 0) &&
                    oldIt?.shipmentSplits &&
                    oldIt.shipmentSplits.length > 0
                  ) {
                    return {
                      ...it,
                      hasMultipleLocations: oldIt.hasMultipleLocations,
                      shipmentSplits: oldIt.shipmentSplits,
                    };
                  }
                  return it;
                }),
              };
            })
          : [fullRfq, ...prev],
      );
    });
  }, []);

  const handleOpenRfqDetail = useCallback(
    (rfq: RFQ) => {
      setDeepLinkedRfqFallback(null);
      handleEnsureRfqDetail(rfq.id, rfq);
      setSelectedRfqId(rfq.id);
    },
    [handleEnsureRfqDetail],
  );

  // Deep-link routing for ?rfq=<id|rfqNumber> links (e.g. Microsoft Teams "Open RFQ" Action.OpenUrl)
  useEffect(() => {
    if (isActivationRoute || !currentUser || !pendingDeepLinkRfqKey) return;
    if (handledDeepLinkKeyRef.current === pendingDeepLinkRfqKey) return;
    handledDeepLinkKeyRef.current = pendingDeepLinkRfqKey;

    let cancelled = false;
    const targetKey = pendingDeepLinkRfqKey;

    void (async () => {
      const normalized = targetKey.toLowerCase();
      const localMatch =
        rfqsRef.current.find(
          (r) => r.id === targetKey || r.rfqNumber.toLowerCase() === normalized,
        ) ?? null;

      const remoteMatch = isSupabaseConfigured
        ? await fetchRfqDetailFromDb(targetKey)
        : null;

      if (cancelled) return;

      const resolvedRfq = remoteMatch ?? localMatch;
      if (!resolvedRfq) {
        toast.error(`Unable to locate RFQ "${targetKey}".`);
      } else {
        setDeepLinkedRfqFallback(resolvedRfq);
        setRfqs((prev) =>
          prev.some((r) => r.id === resolvedRfq.id)
            ? prev.map((r) => (r.id === resolvedRfq.id ? resolvedRfq : r))
            : [resolvedRfq, ...prev],
        );

        if (currentUser.role === 'SALES') {
          setSalesTab('ongoing');
          setSelectedRfqId(resolvedRfq.id);
        } else if (currentUser.role === 'PRODUCT_PIC') {
          setProductTab('queue');
          setSelectedRfqId(resolvedRfq.id);
        } else if (currentUser.role === 'SALES_ADMIN') {
          const matchingReq =
            (resolvedRfq.quotationRequests ?? []).find(
              (q) =>
                q.status === 'Quotation In Progress' &&
                (q.claimedBySalesAdminId === currentUser.id ||
                  q.assignedSalesAdminId === currentUser.id),
            ) ??
            (resolvedRfq.quotationRequests ?? []).find((q) => q.status !== 'Completed');
          setSelectedBuilderRfqId(resolvedRfq.id);
          setSelectedSalesAdminRequestId(
            matchingReq ? matchingReq.id : `pool-req-${resolvedRfq.id}`,
          );
          setSalesAdminTab('builder');
        } else if (currentUser.role === 'SUPER_ADMIN') {
          setSuperAdminTab('overview');
          setSelectedRfqId(resolvedRfq.id);
        } else {
          setExecutiveTab('overview');
          setSelectedRfqId(resolvedRfq.id);
        }
      }

      setPendingDeepLinkRfqKey(null);
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('rfq')) {
          url.searchParams.delete('rfq');
          const cleanPath = `${url.pathname}${url.search}${url.hash}`;
          window.history.replaceState({}, '', cleanPath || '/');
        }
      } catch {
        // Ignore history API errors in restricted frames
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isActivationRoute, currentUser, pendingDeepLinkRfqKey]);

  const handleLogin = (user: AppUser) => {
    if (!isUserActive(user)) {
      if (supabase) void supabase.auth.signOut();
      setCurrentUserId(null);
      setSessionErrorMsg(DEACTIVATED_ACCOUNT_ERROR);
      return;
    }
    setSessionErrorMsg('');
    setUsers((prev) =>
      prev.some((u) => u.id === user.id)
        ? prev.map((u) => (u.id === user.id ? { ...u, ...user } : u))
        : [...prev, user],
    );
    setCurrentUserId(user.id);
    setSelectedRfqId(null);
    setDeepLinkedRfqFallback(null);
    setSelectedSalesAdminRequestId(null);
    setSelectedBuilderRfqId(null);
    setIsExportModalOpen(false);
    setShowSystemGuide(false);
    setSalesStatusFilter('All');
    setProductStatusFilter('All');
    if (user.role === 'SALES') {
      setSalesTab('ongoing');
    } else if (user.role === 'SALES_ADMIN') {
      setSalesAdminTab('multiloc');
    } else if (user.role === 'PRODUCT_PIC') {
      setProductTab('queue');
    } else if (user.role === 'SUPER_ADMIN') {
      setSuperAdminTab('overview');
    } else {
      setExecutiveTab('overview');
    }
    try {
      const pathAndHash = `${window.location.pathname}${window.location.hash}`.toLowerCase();
      if (
        user.role !== 'SALES_ADMIN' &&
        (pathAndHash.includes('logistics-calculator') || pathAndHash.includes('/calculator'))
      ) {
        window.history.replaceState({}, '', '/');
      }
    } catch {
      // Ignore history API errors
    }
  };

  const handleLogout = () => {
    if (supabase) {
      void supabase.auth.signOut();
    }
    setCurrentUserId(null);
    setSelectedRfqId(null);
    setDeepLinkedRfqFallback(null);
    setSelectedSalesAdminRequestId(null);
    setSelectedBuilderRfqId(null);
    setIsExportModalOpen(false);
    setShowSystemGuide(false);
  };

  const handleResetDemoData = () => {
    const seedRfqs = buildSeedRfqs();
    setRfqs(seedRfqs);
    setNotifications(buildSeedNotifications());
    // Never overwrite existing deactivation state when resetting demo RFQs/catalog
    setUsers((prev) =>
      ALL_USERS.map((seedUser) => {
        const existing = prev.find(
          (u) =>
            u.id === seedUser.id ||
            u.email.trim().toLowerCase() === seedUser.email.trim().toLowerCase(),
        );
        return existing && !isUserActive(existing)
          ? {
              ...seedUser,
              profileId: existing.profileId,
              isActive: false,
              deactivatedAt: existing.deactivatedAt ?? null,
              status: 'Deactivated',
            }
          : seedUser;
      }),
    );
    setCategoryConfigs(INITIAL_PRODUCT_CATEGORIES);
    setCustomers(INITIAL_CUSTOMERS);
    setSalesStatusFilter('All');
    setProductStatusFilter('All');
    setSelectedRfqId(null);
    setIsExportModalOpen(false);
    if (isSupabaseConfigured) {
      void seedDatabaseWithInitialData({
        users: ALL_USERS,
        categories: INITIAL_PRODUCT_CATEGORIES,
        customers: INITIAL_CUSTOMERS,
        rfqs: seedRfqs,
      }).then((res) => {
        if (res.users) {
          setUsers(res.users);
        }
        void refreshProfilesFromSupabase();
      });
    }
  };

  const pushNotifications = (newItems: AppNotification[]) => {
    setNotifications((prev) => [...newItems, ...prev]);
  };

  const handleSaveUser = (savedUser: AppUser, isNew: boolean) => {
    setUsers((prev) =>
      isNew ? [...prev, savedUser] : prev.map((u) => (u.id === savedUser.id ? savedUser : u)),
    );
    void upsertUserInDb(savedUser, { isNew });
  };

  const handleToggleUserActive = async (
    targetUser: AppUser,
    nextIsActive: boolean,
  ): Promise<{ ok: boolean; error?: string }> => {
    userStatusEpochRef.current += 1;
    const result = await updateUserProfileActiveStatusInDb(targetUser, nextIsActive);
    if (!result.ok) {
      const errorMsg =
        result.error ||
        'Failed to update user active status in Supabase (public.profiles).';
      toast.error(errorMsg);
      return {
        ok: false,
        error: errorMsg,
      };
    }
    userStatusEpochRef.current += 1;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === targetUser.id || u.email.toLowerCase() === targetUser.email.toLowerCase()
          ? {
              ...u,
              profileId: result.profileId ?? u.profileId,
              isActive: nextIsActive,
              deactivatedAt: result.deactivatedAt,
              status: nextIsActive ? 'Active' : 'Deactivated',
            }
          : u,
      ),
    );
    toast.success(
      `${targetUser.name} has been ${nextIsActive ? 'reactivated' : 'deactivated'}.`,
    );
    return { ok: true };
  };

  const refreshWebhookSettingsFromSupabase = useCallback(async (): Promise<{
    ok: boolean;
    settings?: TeamsWebhookSettings | null;
    error?: string;
  }> => {
    if (!isSupabaseConfigured) {
      return { ok: true, settings: null };
    }
    const res = await fetchWebhookSettingsWithStatusFromDb();
    if (!res.ok) {
      return {
        ok: false,
        settings: null,
        error: res.error || 'Failed to load webhook URLs from public.system_settings.',
      };
    }
    if (res.settings) {
      setWebhookSettings(res.settings);
    }
    return { ok: true, settings: res.settings };
  }, []);

  const handleSaveWebhookSettings = async (
    nextSettings: TeamsWebhookSettings,
  ): Promise<{ ok: boolean; error?: string }> => {
    const trimmed: TeamsWebhookSettings = {
      webhook_hice: (nextSettings.webhook_hice || '').trim(),
      webhook_genind: (nextSettings.webhook_genind || '').trim(),
      webhook_sales_admin: (nextSettings.webhook_sales_admin || '').trim(),
      webhook_sales: (nextSettings.webhook_sales || '').trim(),
      webhook_global: (nextSettings.webhook_global || '').trim(),
    };
    const saveRes = await saveWebhookSettingsInDb(trimmed);
    if (!saveRes.ok) {
      return saveRes;
    }
    const refreshed = await fetchWebhookSettingsWithStatusFromDb();
    if (refreshed.ok && refreshed.settings) {
      setWebhookSettings(refreshed.settings);
    } else {
      setWebhookSettings(trimmed);
    }
    return { ok: true };
  };

  const handleSaveBrandingSettings = async (
    nextBranding: BrandingSettings,
  ): Promise<{ ok: boolean; error?: string }> => {
    setBrandingSettings(nextBranding);
    setPdfBrandingSettings(nextBranding);
    return saveBrandingSettingsInDb(nextBranding);
  };

  const handleSaveCategory = (
    savedCat: ProductCategoryConfig,
    assignedPicIds: string[],
    isNew: boolean,
  ) => {
    const existingCat = categoryConfigs.find((c) => c.id === savedCat.id);
    const oldName = existingCat?.name;

    setCategoryConfigs((prev) =>
      isNew ? [...prev, savedCat] : prev.map((c) => (c.id === savedCat.id ? savedCat : c)),
    );
    void upsertCategoryInDb(savedCat);

    // Sync assignedCategories on Product PIC users
    const updatedUsersList = users.map((u) => {
      if (u.role !== 'PRODUCT_PIC') return u;
      const currentCats = (u.assignedCategories ?? []).filter(
        (cat) => cat !== oldName && cat !== savedCat.name,
      );
      const nextCats = assignedPicIds.includes(u.id)
        ? [...currentCats, savedCat.name]
        : currentCats;
      const nextUser = {
        ...u,
        assignedCategories: nextCats,
      };
      void upsertUserInDb(nextUser, { isNew: false });
      return nextUser;
    });
    setUsers(updatedUsersList);

    // If category was renamed, update existing RFQ items so history stays connected
    if (oldName && oldName !== savedCat.name) {
      setRfqs((prev) =>
        prev.map((rfq) => {
          const nextRfq = {
            ...rfq,
            items: rfq.items.map((item) =>
              item.category === oldName ? { ...item, category: savedCat.name } : item,
            ),
          };
          void upsertRfqAndItemsInDb(nextRfq);
          return nextRfq;
        }),
      );
    }
  };

  const handleToggleCategoryActive = async (
    targetCategory: ProductCategoryConfig,
    nextIsActive: boolean,
  ): Promise<{ ok: boolean; error?: string }> => {
    const result = await updateCategoryActiveStatusInDb(targetCategory.id, nextIsActive);
    if (!result.ok) {
      const errorMsg =
        result.error ||
        `Failed to update status for ${targetCategory.name} in public.product_categories.`;
      toast.error(errorMsg);
      return { ok: false, error: errorMsg };
    }

    const refreshed = await fetchCategoriesFromDb();
    if (refreshed.ok && refreshed.categories) {
      setCategoryConfigs(refreshed.categories);
    } else {
      if (!refreshed.ok && refreshed.error) {
        toast.error(refreshed.error);
      }
      setCategoryConfigs((prev) =>
        prev.map((c) =>
          c.id === targetCategory.id ? { ...c, isActive: nextIsActive } : c,
        ),
      );
    }

    toast.success(
      nextIsActive
        ? `Category "${targetCategory.name}" has been reactivated.`
        : `Category "${targetCategory.name}" has been deactivated and hidden from new RFQ creation.`,
    );
    return { ok: true };
  };

  const resolveRfqTopDays = useCallback(
    (rfq: Pick<RFQ, 'topDays' | 'customerId' | 'customerName'>): number => {
      if (rfq.topDays !== null && rfq.topDays !== undefined) {
        return Number(rfq.topDays);
      }
      const matched = customers.find(
        (c) =>
          c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
          c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
      );
      if (matched && matched.topDays !== null && matched.topDays !== undefined) {
        return Number(matched.topDays);
      }
      return 0;
    },
    [customers],
  );

  const handleCreateRfq = async (
    newRfq: RFQ,
  ): Promise<{ ok: boolean; error?: string }> => {
    const authoritativeTopDays = resolveRfqTopDays(newRfq);
    const normalizedRfq: RFQ = {
      ...newRfq,
      topDays: authoritativeTopDays,
      items: newRfq.items.map((item) => ({
        ...item,
        cofPercent: calculateCofPercent(authoritativeTopDays, item.category),
      })),
    };

    const dbRes = await upsertRfqAndItemsInDb(normalizedRfq, { includeTopDays: true });
    if (!dbRes.ok) {
      return {
        ok: false,
        error: dbRes.error || 'Failed to save RFQ to database.',
      };
    }

    const syncedMultiLoc = await syncCreatedRfqToMultiLoc(normalizedRfq);
    let finalRfqToStore = normalizedRfq;

    if (syncedMultiLoc.skus.length > 0 && syncedMultiLoc.splits.length > 0) {
      const usedSkuIds = new Set<string>();
      const hydratedItems = normalizedRfq.items.map((item, idx) => {
        const expectedCode = `sku-${normalizedRfq.rfqNumber}-${idx + 1}`.toLowerCase();
        const itemSkuCode = (item.blibliSku || '').trim().toLowerCase();
        const titleNorm = item.title.trim().toLowerCase();
        const matchedSku =
          syncedMultiLoc.skus.find(
            (s) => !usedSkuIds.has(s.id) && itemSkuCode && s.sku_code.toLowerCase() === itemSkuCode,
          ) ??
          syncedMultiLoc.skus.find(
            (s) => !usedSkuIds.has(s.id) && s.item_name.trim().toLowerCase() === titleNorm,
          ) ??
          syncedMultiLoc.skus.find(
            (s) => !usedSkuIds.has(s.id) && s.sku_code.toLowerCase() === expectedCode,
          ) ??
          (syncedMultiLoc.skus[idx] && !usedSkuIds.has(syncedMultiLoc.skus[idx].id)
            ? syncedMultiLoc.skus[idx]
            : undefined);
        if (!matchedSku) return item;
        usedSkuIds.add(matchedSku.id);
        const itemSplits = syncedMultiLoc.splits.filter((sp) => sp.rfq_sku_item_id === matchedSku.id);
        return itemSplits.length > 0 ? { ...item, shipmentSplits: itemSplits } : item;
      });
      finalRfqToStore = { ...normalizedRfq, items: hydratedItems };
    }

    setRfqs((prev) => [
      finalRfqToStore,
      ...prev.filter((r) => r.id !== finalRfqToStore.id),
    ]);

    if (!syncedMultiLoc.ok) {
      return {
        ok: false,
        error: syncedMultiLoc.error || 'Failed to save multi-location delivery splits to database.',
      };
    }

    setRfqDataVersion((v) => v + 1);
    const liveWebhookRes = await fetchWebhookSettingsWithStatusFromDb();
    const latestWebhooks =
      liveWebhookRes.ok && liveWebhookRes.settings ? liveWebhookRes.settings : webhookSettings;
    if (liveWebhookRes.ok && liveWebhookRes.settings) {
      setWebhookSettings(liveWebhookRes.settings);
    }
    await sendTeamsNotification({
      event: 'RFQ_CREATED',
      webhooks: latestWebhooks,
      rfq: finalRfqToStore,
      users,
      categoryConfigs,
    });

    const recipientIds = new Set<string>();
    for (const item of finalRfqToStore.items) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const now = new Date().toISOString();
    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-${idx}`,
      recipientUserId: uid,
      rfqId: finalRfqToStore.id,
      rfqNumber: finalRfqToStore.rfqNumber,
      title: 'New Incoming RFQ',
      message: `${finalRfqToStore.salesName} (${finalRfqToStore.salesSector}) submitted "${finalRfqToStore.title}" for ${finalRfqToStore.customerName}.`,
      createdAt: now,
      read: false,
      type: 'new_rfq',
    }));

    pushNotifications(alerts);
    setSalesTab('ongoing');
    return { ok: true };
  };

  // 24-Hour Post-Creation Edit Sync & Re-routing Handler
  const handleSaveEditedRfq = (
    rfqId: string,
    updatedTitle: string,
    nextItems: RfqItem[],
    headerRefImage?: { referenceImageName?: string; referenceImageUrl?: string },
  ) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const alerts: AppNotification[] = [];
    const oldMap = new Map(target.items.map((item) => [item.id, item]));

    nextItems.forEach((nextItem, idx) => {
      const oldItem = oldMap.get(nextItem.id);
      const recipients = getPicRecipientsForCategory(nextItem.category, users);
      const recipientIds =
        recipients.length > 0
          ? recipients.map((p) => p.id)
          : nextItem.assignedPicId
          ? [nextItem.assignedPicId]
          : [];

      if (!oldItem) {
        recipientIds.forEach((uid, rIdx) => {
          alerts.push({
            id: `notif-${Date.now()}-new-${idx}-${rIdx}`,
            recipientUserId: uid,
            rfqId: target.id,
            rfqNumber: target.rfqNumber,
            title: 'New Item Added to RFQ',
            message: `${currentUser.name} added "${nextItem.title}" (${nextItem.category}) to ${target.rfqNumber}.`,
            createdAt: now,
            read: false,
            type: 'edited',
          });
        });
      } else if (oldItem.category !== nextItem.category) {
        recipientIds.forEach((uid, rIdx) => {
          alerts.push({
            id: `notif-${Date.now()}-cat-${idx}-${rIdx}`,
            recipientUserId: uid,
            rfqId: target.id,
            rfqNumber: target.rfqNumber,
            title: 'Item Reassigned to Your Category',
            message: `${currentUser.name} changed category to ${nextItem.category} for "${nextItem.title}" on ${target.rfqNumber}. COGS pricing reset.`,
            createdAt: now,
            read: false,
            type: 'edited',
          });
        });
      } else if (nextItem.qtyModifiedReverify && !oldItem.qtyModifiedReverify) {
        recipientIds.forEach((uid, rIdx) => {
          alerts.push({
            id: `notif-${Date.now()}-qty-${idx}-${rIdx}`,
            recipientUserId: uid,
            rfqId: target.id,
            rfqNumber: target.rfqNumber,
            title: 'Qty Modified by Sales — Re-verify Price',
            message: `${currentUser.name} updated quantity (${oldItem.quantity} → ${nextItem.quantity}) for "${nextItem.title}" on ${target.rfqNumber}. Please re-verify COGS.`,
            createdAt: now,
            read: false,
            type: 'edited',
          });
        });
      }
    });

    const nextStatus = deriveRfqStatusFromItems(
      target.status,
      nextItems,
      target.quotations.length > 0,
      target.acceptedByPicIds.length > 0,
      target.quotationRequests,
    );

    const updatedRfq: RFQ = {
      ...target,
      title: updatedTitle,
      items: nextItems,
      status: nextStatus,
      ...(headerRefImage !== undefined
        ? {
            referenceImageName: headerRefImage.referenceImageName,
            referenceImageUrl: headerRefImage.referenceImageUrl,
          }
        : {}),
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsRfqSubmittedOrEdited({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      users,
      categoryConfigs,
      isEdit: true,
    });

    if (alerts.length > 0) {
      pushNotifications(alerts);
    }
  };

  const handleAcceptRfq = async (rfqId: string): Promise<void> => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId) ?? (await fetchRfqDetailFromDb(rfqId));
    if (!target) return;

    const now = new Date().toISOString();
    const assignedCategories = currentUser.assignedCategories ?? [];
    const nextAccepted = target.acceptedByPicIds.includes(currentUser.id)
      ? target.acceptedByPicIds
      : [...target.acceptedByPicIds, currentUser.id];

    const nextItems = target.items.map((item) => {
      const isMyItem =
        assignedCategories.length === 0 || assignedCategories.includes(item.category);
      if (!isMyItem || item.acceptedAt) return item;
      return {
        ...item,
        acceptedAt: now,
        acceptedBy: currentUser.name,
      };
    });

    const updatedRfq: RFQ = {
      ...target,
      status: target.status === 'Submitted' ? 'Accepted' : target.status,
      acceptedAt: target.acceptedAt ?? now,
      acceptedBy: target.acceptedBy ?? currentUser.name,
      acceptedByPicIds: nextAccepted,
      items: nextItems,
      updatedAt: now,
    };

    setRfqs((prev) =>
      prev.some((r) => r.id === rfqId)
        ? prev.map((r) => (r.id === rfqId ? updatedRfq : r))
        : [updatedRfq, ...prev],
    );
    await upsertRfqAndItemsInDb(updatedRfq);
    setRfqDataVersion((v) => v + 1);
    await sendTeamsNotification({
      event: 'RFQ_ACCEPTED',
      webhooks: webhookSettings,
      rfq: updatedRfq,
      users,
      acceptedByUser: currentUser,
      acceptedAtIso: now,
    });

    pushNotifications([
      {
        id: `notif-${Date.now()}`,
        recipientUserId: target.salesId,
        rfqId: target.id,
        rfqNumber: target.rfqNumber,
        title: 'RFQ Accepted by Product PIC',
        message: `${currentUser.name} accepted ${target.rfqNumber} (${target.title}) for pricing.`,
        createdAt: now,
        read: false,
        type: 'accepted',
      },
    ]);
  };

  const handlePicSavePricing = async (rfqId: string, updatedItems: RfqItem[]) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const assignedCategories = currentUser.assignedCategories ?? [];
    const stampedItems = updatedItems.map((item) => {
      if (assignedCategories.includes(item.category) && !item.acceptedAt) {
        return {
          ...item,
          acceptedAt: now,
          acceptedBy: currentUser.name,
        };
      }
      return item;
    });

    const nextAccepted = target.acceptedByPicIds.includes(currentUser.id)
      ? target.acceptedByPicIds
      : [...target.acceptedByPicIds, currentUser.id];

    const allItemsReady =
      stampedItems.length > 0 &&
      stampedItems.every((i) => i.pricingStatus === 'Priced' || i.pricingStatus === 'Quoted');
    const pricedItems = stampedItems.filter((i) => i.pricingStatus === 'Priced');
    const needsShippingCalc = rfqNeedsShippingCalculation(stampedItems);

    const activeRequestedItemIds = new Set(
      (target.quotationRequests ?? [])
        .filter((q) => q.status !== 'Completed')
        .flatMap((q) => q.itemIds),
    );
    const unrequestedPricedItems = pricedItems.filter(
      (i) => !activeRequestedItemIds.has(i.id),
    );

    let nextRequests = target.quotationRequests ?? [];
    let autoCreatedReq: QuotationRequest | null = null;

    if (allItemsReady && needsShippingCalc && unrequestedPricedItems.length > 0) {
      const nextBatchNum =
        (target.quotations?.length ?? 0) +
        nextRequests.filter((q) => q.status !== 'Completed').length +
        1;
      const quotationNumber = generateBatchQuotationNumber(target.rfqNumber, nextBatchNum);
      autoCreatedReq = {
        id: `qreq-${Date.now()}`,
        rfqId: target.id,
        quotationNumber,
        batchNumber: nextBatchNum,
        assignmentMode: 'BROADCAST',
        status: 'Waiting Sales Admin',
        createdAt: now,
        requestedBySalesId: target.salesId,
        requestedBySalesName: target.salesName,
        itemIds: unrequestedPricedItems.map((i) => i.id),
        itemConfigs: unrequestedPricedItems.map((item) => {
          const marginPct =
            item.requestedMarginPercent ??
            item.markupPercent ??
            getMinMarginPercent(item.category);
          return {
            itemId: item.id,
            requestedMarginPercent: marginPct,
            targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
            salesNote: item.salesNotes || item.salesAdminRequestNote || '',
          };
        }),
        includeTaxPpn: target.includeTaxPpn ?? true,
        needsShippingCalc: true,
      };
      nextRequests = [...nextRequests, autoCreatedReq];
    }

    const lockedTopDays = resolveRfqTopDays(target);
    const finalItems = stampedItems.map((item) => {
      const cofPercent = calculateCofPercent(lockedTopDays, item.category);
      if (isItemDropshipOrNonPhysical(item)) {
        return {
          ...item,
          cofPercent,
          shippingCostTotalIdr: 0,
          shipping_cost: 0,
        };
      }
      return {
        ...item,
        cofPercent,
      };
    });

    const derivedStatus = deriveRfqStatusFromItems(
      target.status,
      finalItems,
      target.quotations.length > 0,
      true,
      nextRequests,
    );
    const nextStatus =
      autoCreatedReq !== null
        ? 'Waiting Sales Admin'
        : allItemsReady && !needsShippingCalc && target.quotations.length === 0
        ? 'Priced / On Process'
        : derivedStatus;

    const hasWarehouseSplit = finalItems.some(
      (item) =>
        !item.isNonPhysical &&
        (item.shipmentSplits ?? []).some((sp) => sp.fulfillment_method !== 'DROPSHIP'),
    );
    const nextCostCalcStatus =
      hasWarehouseSplit || needsShippingCalc
        ? target.assignedSalesAdminId
          ? ('IN_PROGRESS' as const)
          : ('UNASSIGNED' as const)
        : ('COMPLETED' as const);

    const updatedRfq: RFQ = {
      ...target,
      status: nextStatus,
      needsShippingCalc,
      costCalcStatus: nextCostCalcStatus,
      acceptedAt: target.acceptedAt ?? now,
      acceptedBy: target.acceptedBy ?? currentUser.name,
      acceptedByPicIds: nextAccepted,
      hasRevisionRequest: false,
      quotationRequests: nextRequests,
      items: finalItems,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    await upsertRfqAndItemsInDb(updatedRfq);
    await syncProductPricingToMultiLoc(updatedRfq, finalItems);
    setRfqDataVersion((v) => v + 1);
    void notifyTeamsProductPriced({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      picName: currentUser.name,
    });

    if (autoCreatedReq) {
      void notifyTeamsQuotationRequested({
        webhooks: webhookSettings,
        rfq: updatedRfq,
        quotationNumber: autoCreatedReq.quotationNumber,
        itemCount: autoCreatedReq.itemIds.length,
        assignmentMode: 'BROADCAST',
      });
    }

    const isFollowUpAfterPartial =
      target.quotations.length > 0 && target.status === 'On-Going Negotiation (Partial)';

    const notifTitle = autoCreatedReq
      ? 'Warehouse Shipping Calculation Needed'
      : isFollowUpAfterPartial
      ? 'Remaining Item(s) Priced — Ready for Batch 2'
      : nextStatus === 'Partially Priced'
      ? 'Partially Priced — Ready for Quotation'
      : target.status === 'On-Going Negotiation' ||
        target.status === 'Re-Negotiation (Product Review)'
      ? 'Revised Pricing Returned'
      : 'Pricing Ready for Quotation (Dropship)';

    const notifMessage = autoCreatedReq
      ? `${currentUser.name} completed COGS on ${target.rfqNumber}. Routed automatically to Sales Admin (${autoCreatedReq.quotationNumber}) for warehouse shipping & other cost calculation.`
      : isFollowUpAfterPartial
      ? `${currentUser.name} priced remaining item(s) on ${target.rfqNumber}. You can now create an additional quotation batch.`
      : nextStatus === 'Partially Priced'
      ? `${currentUser.name} submitted COGS on ${target.rfqNumber}. Other categories are still pending—you can create a partial quotation now.`
      : `${currentUser.name} updated COGS pricing for ${target.rfqNumber} (${target.customerName}). You can generate the Quotation directly.`;

    const alerts: AppNotification[] = [
      {
        id: `notif-${Date.now()}`,
        recipientUserId: target.salesId,
        rfqId: target.id,
        rfqNumber: target.rfqNumber,
        title: notifTitle,
        message: notifMessage,
        createdAt: now,
        read: false,
        type: 'priced',
      },
    ];

    if (autoCreatedReq) {
      users
        .filter((u) => u.role === 'SALES_ADMIN' && isUserActive(u))
        .forEach((sa, idx) => {
          alerts.push({
            id: `notif-${Date.now()}-sa-${idx}`,
            recipientUserId: sa.id,
            rfqId: target.id,
            rfqNumber: target.rfqNumber,
            title: 'Needs Shipping & Other Cost Calculation',
            message: `${autoCreatedReq.quotationNumber} for ${target.rfqNumber} (${target.customerName}) has Via Warehouse item(s) ready for freight & other cost calculation.`,
            createdAt: now,
            read: false,
            type: 'quotation_request',
          });
        });
    }

    pushNotifications(alerts);
  };

  const handleSubmitQuotationRequest = (payload: {
    rfqId: string;
    selectedItemIds: string[];
    itemConfigs: QuotationRequestItemConfig[];
    assignmentMode: 'DIRECT' | 'BROADCAST';
    assignedSalesAdminId?: string;
    includeTaxPpn: boolean;
    quotationNumber: string;
    batchNumber: number;
  }) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === payload.rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const assignedSaUser = payload.assignedSalesAdminId
      ? users.find((u) => u.id === payload.assignedSalesAdminId)
      : undefined;

    const newReq: QuotationRequest = {
      id: `qreq-${Date.now()}`,
      rfqId: payload.rfqId,
      quotationNumber: payload.quotationNumber,
      batchNumber: payload.batchNumber,
      assignmentMode: payload.assignmentMode,
      assignedSalesAdminId: assignedSaUser?.id,
      assignedSalesAdminName: assignedSaUser?.name,
      status: 'Waiting Sales Admin',
      createdAt: now,
      requestedBySalesId: currentUser.id,
      requestedBySalesName: currentUser.name,
      itemIds: payload.selectedItemIds,
      itemConfigs: payload.itemConfigs,
      includeTaxPpn: payload.includeTaxPpn,
    };

    const authoritativeTopDays = resolveRfqTopDays(target);
    const configMap = new Map(payload.itemConfigs.map((c) => [c.itemId, c]));
    const nextItems = target.items.map((item) => {
      const cfg = configMap.get(item.id);
      if (!cfg) return item;
      const cofPct = calculateCofPercent(authoritativeTopDays, item.category);
      const ship = isItemDropshipOrNonPhysical(item)
        ? 0
        : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
      const breakdown = computeLinePricing({
        cogsIdr: item.cogsIdr || 0,
        quantity: item.quantity || 1,
        marginPercent: cfg.requestedMarginPercent,
        cofPercent: cofPct,
        shippingCostIdr: ship,
      });
      return {
        ...item,
        requestedMarginPercent: cfg.requestedMarginPercent,
        targetMarginAmountIdr: cfg.targetMarginAmountIdr,
        marginAmountIdr: breakdown.marginAmount,
        cofPercent: cofPct,
        cofAmountIdr: breakdown.cofAmount,
        salesAdminRequestNote: cfg.salesNote,
        markupPercent: cfg.requestedMarginPercent,
        sellingPriceIdr: breakdown.unitSellingPrice,
        finalLineTotalIdr: breakdown.lineTotalWithShipping,
      };
    });

    const isDirect = payload.assignmentMode === 'DIRECT' && Boolean(assignedSaUser?.id);
    const updatedRfq: RFQ = {
      ...target,
      status: isDirect ? 'Quotation In Progress' : 'Waiting Sales Admin',
      assignedSalesAdminId: isDirect
        ? assignedSaUser!.id
        : (target.assignedSalesAdminId ?? null),
      costCalcStatus: isDirect
        ? 'IN_PROGRESS'
        : target.assignedSalesAdminId
        ? 'IN_PROGRESS'
        : 'UNASSIGNED',
      assignedAt: isDirect ? (target.assignedAt ?? now) : target.assignedAt,
      includeTaxPpn: payload.includeTaxPpn,
      quotationRequests: [...(target.quotationRequests ?? []), newReq],
      items: nextItems,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === payload.rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsQuotationRequested({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      quotationNumber: payload.quotationNumber,
      itemCount: payload.selectedItemIds.length,
      assignmentMode: payload.assignmentMode,
      assignedAdminName: assignedSaUser?.name,
    });

    const recipients =
      payload.assignmentMode === 'BROADCAST'
        ? users.filter((u) => u.role === 'SALES_ADMIN' && isUserActive(u))
        : assignedSaUser && isUserActive(assignedSaUser)
        ? [assignedSaUser]
        : [];

    const alerts: AppNotification[] = recipients.map((sa, idx) => ({
      id: `notif-${Date.now()}-qreq-${idx}`,
      recipientUserId: sa.id,
      rfqId: target.id,
      rfqNumber: target.rfqNumber,
      title:
        payload.assignmentMode === 'BROADCAST'
          ? 'Broadcast Quotation Request'
          : 'Direct Quotation Request Assigned',
      message: `${currentUser.name} requested ${payload.quotationNumber} (${payload.selectedItemIds.length} item${
        payload.selectedItemIds.length === 1 ? '' : 's'
      }) for ${target.customerName}.`,
      createdAt: now,
      read: false,
      type: 'quotation_request',
    }));

    if (alerts.length > 0) {
      pushNotifications(alerts);
    }
  };

  const handleAssignSharedPoolRfq = async (rfqId: string, salesAdminId: string) => {
    const target = rfqs.find((r) => r.id === rfqId) ?? (await fetchRfqDetailFromDb(rfqId));
    const targetAdmin = users.find((u) => u.id === salesAdminId);
    if (!target || !targetAdmin) return;

    const now = new Date().toISOString();
    const existingReqs = target.quotationRequests ?? [];
    const activePendingReq = existingReqs.find((q) => q.status !== 'Completed');
    let nextReqs: QuotationRequest[];
    let resolvedReqId: string;

    if (activePendingReq) {
      resolvedReqId = activePendingReq.id;
      nextReqs = existingReqs.map((q) =>
        q.id === activePendingReq.id
          ? {
              ...q,
              status: 'Quotation In Progress' as const,
              assignmentMode: 'DIRECT' as const,
              assignedSalesAdminId: targetAdmin.id,
              assignedSalesAdminName: targetAdmin.name,
              claimedBySalesAdminId: targetAdmin.id,
              claimedBySalesAdminName: targetAdmin.name,
              acceptedAt: q.acceptedAt ?? now,
            }
          : q,
      );
    } else {
      const nextBatchNum =
        (target.quotations?.length ?? 0) +
        existingReqs.filter((q) => q.status !== 'Completed').length +
        1;
      const quotationNumber = generateBatchQuotationNumber(target.rfqNumber, nextBatchNum);
      const targetItems =
        target.items.filter((i) => i.pricingStatus === 'Priced').length > 0
          ? target.items.filter((i) => i.pricingStatus === 'Priced')
          : target.items;
      const createdReq: QuotationRequest = {
        id: `qreq-${Date.now()}`,
        rfqId: target.id,
        quotationNumber,
        batchNumber: nextBatchNum,
        assignmentMode: 'DIRECT',
        assignedSalesAdminId: targetAdmin.id,
        assignedSalesAdminName: targetAdmin.name,
        claimedBySalesAdminId: targetAdmin.id,
        claimedBySalesAdminName: targetAdmin.name,
        status: 'Quotation In Progress',
        createdAt: now,
        acceptedAt: now,
        requestedBySalesId: target.salesId,
        requestedBySalesName: target.salesName,
        itemIds: targetItems.map((i) => i.id),
        itemConfigs: targetItems.map((item) => {
          const marginPct =
            item.requestedMarginPercent ??
            item.markupPercent ??
            getMinMarginPercent(item.category);
          return {
            itemId: item.id,
            requestedMarginPercent: marginPct,
            targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
            salesNote: item.salesNotes || item.salesAdminRequestNote || '',
          };
        }),
        includeTaxPpn: target.includeTaxPpn ?? true,
        needsShippingCalc: true,
      };
      resolvedReqId = createdReq.id;
      nextReqs = [...existingReqs, createdReq];
    }

    const updatedRfq: RFQ = {
      ...target,
      status: 'Quotation In Progress',
      assignedSalesAdminId: targetAdmin.id,
      costCalcStatus: 'IN_PROGRESS',
      assignedAt: target.assignedAt ?? now,
      quotationRequests: nextReqs,
      updatedAt: now,
    };

    setRfqs((prev) =>
      prev.some((r) => r.id === rfqId)
        ? prev.map((r) => (r.id === rfqId ? updatedRfq : r))
        : [updatedRfq, ...prev],
    );
    if (currentUser && targetAdmin.id === currentUser.id) {
      setSelectedBuilderRfqId(rfqId);
      setSelectedSalesAdminRequestId(resolvedReqId);
    }
    await upsertRfqAndItemsInDb(updatedRfq);
  };

  const handleOpenSharedPoolRfqInBuilder = (rfqId: string) => {
    setSelectedBuilderRfqId(rfqId);
    setSalesAdminTab('builder');
    const target = rfqs.find((r) => r.id === rfqId);
    if (target) {
      const req =
        (target.quotationRequests ?? []).find(
          (q) =>
            q.status === 'Quotation In Progress' &&
            (q.claimedBySalesAdminId === currentUser?.id ||
              q.assignedSalesAdminId === currentUser?.id),
        ) ?? (target.quotationRequests ?? []).find((q) => q.status !== 'Completed');
      if (req) {
        setSelectedSalesAdminRequestId(req.id);
      } else {
        setSelectedSalesAdminRequestId(`pool-req-${rfqId}`);
      }
      handleEnsureRfqDetail(target.id, target);
    } else {
      setSelectedSalesAdminRequestId(`pool-req-${rfqId}`);
      handleEnsureRfqDetail(rfqId);
    }
  };

  const handleAcceptQuotationRequest = (rfqId: string, requestId: string) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    const targetReq = target?.quotationRequests?.find((q) => q.id === requestId);
    if (!target || !targetReq) return;

    const now = new Date().toISOString();
    const nextReqs = (target.quotationRequests ?? []).map((q) =>
      q.id === requestId
        ? {
            ...q,
            status: 'Quotation In Progress' as const,
            claimedBySalesAdminId: currentUser.id,
            claimedBySalesAdminName: currentUser.name,
            acceptedAt: now,
          }
        : q,
    );
    const updatedRfq: RFQ = {
      ...target,
      status: 'Quotation In Progress',
      assignedSalesAdminId: currentUser.id,
      costCalcStatus: 'IN_PROGRESS',
      assignedAt: target.assignedAt ?? now,
      quotationRequests: nextReqs,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    setSelectedBuilderRfqId(rfqId);
    setSelectedSalesAdminRequestId(requestId);
    handleEnsureRfqDetail(rfqId, updatedRfq);
    void upsertRfqAndItemsInDb(updatedRfq);

    pushNotifications([
      {
        id: `notif-${Date.now()}-claimed`,
        recipientUserId: target.salesId,
        rfqId: target.id,
        rfqNumber: target.rfqNumber,
        title: 'Quotation Request Accepted by Sales Admin',
        message: `${currentUser.name} claimed ${targetReq.quotationNumber} for ${target.rfqNumber} and is preparing margin & shipping calculations.`,
        createdAt: now,
        read: false,
        type: 'quotation_claimed',
      },
    ]);
  };

  const handlePublishQuotationFromAdmin = (payload: {
    rfqId: string;
    requestId: string;
    updatedItems: RfqItem[];
    includeTaxPpn: boolean;
    ppnRate: number;
    subtotalIdr: number;
    shippingTotalIdr: number;
    otherCostIdr: number;
    otherCostDescription: string;
    cofTotalIdr: number;
    marginTotalIdr: number;
    ppnIdr: number;
    totalIdr: number;
  }): { rfq: RFQ; batch: QuotationBatch } | null => {
    if (!currentUser) return null;
    const target = rfqs.find((r) => r.id === payload.rfqId);
    if (!target) return null;

    const now = new Date().toISOString();
    const existingReq = target.quotationRequests?.find((q) => q.id === payload.requestId);
    const isSyntheticPoolReq = !existingReq && payload.requestId.startsWith('pool-req-');

    const fallbackBatchNum =
      (target.quotations?.length ?? 0) +
      (target.quotationRequests ?? []).filter((q) => q.status !== 'Completed').length +
      1;
    const pricedUpdatedItems = payload.updatedItems.filter((i) =>
      isItemPricedForCustomerQuote(i),
    );
    const targetReq: QuotationRequest | undefined = existingReq
      ? existingReq
      : isSyntheticPoolReq
      ? {
          id: payload.requestId,
          rfqId: target.id,
          quotationNumber: generateBatchQuotationNumber(target.rfqNumber, fallbackBatchNum),
          batchNumber: fallbackBatchNum,
          assignmentMode: 'DIRECT',
          assignedSalesAdminId: currentUser.id,
          assignedSalesAdminName: currentUser.name,
          claimedBySalesAdminId: currentUser.id,
          claimedBySalesAdminName: currentUser.name,
          status: 'Quotation In Progress',
          createdAt: target.assignedAt ?? now,
          acceptedAt: target.assignedAt ?? now,
          requestedBySalesId: target.salesId,
          requestedBySalesName: target.salesName,
          itemIds: pricedUpdatedItems.map((i) => i.id),
          itemConfigs: pricedUpdatedItems.map((item) => {
            const marginPct =
              item.requestedMarginPercent ??
              item.markupPercent ??
              getMinMarginPercent(item.category);
            return {
              itemId: item.id,
              requestedMarginPercent: marginPct,
              targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
              salesNote: item.salesNotes || item.salesAdminRequestNote || '',
            };
          }),
          includeTaxPpn: payload.includeTaxPpn,
          needsShippingCalc: true,
        }
      : undefined;

    if (!targetReq) return null;

    const batchItems = payload.updatedItems.filter(
      (i) => targetReq.itemIds.includes(i.id) && isItemPricedForCustomerQuote(i),
    );
    const validBatchItemIds = batchItems.map((i) => i.id);
    const validDates = batchItems
      .map((i) => i.priceValidUntil)
      .filter(Boolean)
      .sort();

    const newBatch: QuotationBatch = {
      id: `quo-${Date.now()}`,
      quotationNumber: targetReq.quotationNumber,
      batchNumber: targetReq.batchNumber,
      createdAt: now,
      validUntil: validDates[0] || undefined,
      includeTaxPpn: payload.includeTaxPpn,
      ppnRate: payload.ppnRate,
      itemIds: validBatchItemIds,
      subtotalIdr: payload.subtotalIdr,
      shippingTotalIdr: payload.shippingTotalIdr,
      otherCostIdr: payload.otherCostIdr,
      otherCostDescription: payload.otherCostDescription,
      cofTotalIdr: payload.cofTotalIdr,
      marginTotalIdr: payload.marginTotalIdr,
      ppnIdr: payload.ppnIdr,
      totalIdr: payload.totalIdr,
      subtotal_excl_ppn: payload.subtotalIdr,
      ppn_rate: payload.ppnRate,
      ppn_amount: payload.ppnIdr,
      grand_total_incl_ppn: payload.totalIdr,
      salesAdminId: currentUser.id,
      salesAdminName: currentUser.name,
      salesAdminEmail: currentUser.email,
      requestId: targetReq.id,
      revisionNumber: target.revisionNumber ?? target.negotiationRound ?? 0,
    };

    const nextReqs = existingReq
      ? (target.quotationRequests ?? []).map((q) =>
          q.id === payload.requestId
            ? {
                ...q,
                status: 'Completed' as const,
                claimedBySalesAdminId: currentUser.id,
                claimedBySalesAdminName: currentUser.name,
                completedAt: now,
              }
            : q,
        )
      : [
          ...(target.quotationRequests ?? []),
          {
            ...targetReq,
            status: 'Completed' as const,
            claimedBySalesAdminId: currentUser.id,
            claimedBySalesAdminName: currentUser.name,
            completedAt: now,
          },
        ];

    const nextStatus = deriveRfqStatusFromItems(
      target.status,
      payload.updatedItems,
      true,
      true,
      nextReqs,
    );

    const updatedRfq: RFQ = {
      ...target,
      status: nextStatus,
      includeTaxPpn: payload.includeTaxPpn,
      otherCostIdr: payload.otherCostIdr,
      otherCostDescription: payload.otherCostDescription,
      needsShippingCalc: false,
      costCalcStatus: 'COMPLETED',
      costCompletedAt: now,
      quotationGeneratedAt: target.quotationGeneratedAt ?? now,
      quotationRequests: nextReqs,
      quotations: [...target.quotations, newBatch],
      items: payload.updatedItems,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === payload.rfqId ? updatedRfq : r)));
    if (selectedBuilderRfqId === payload.rfqId) {
      setSelectedBuilderRfqId(null);
    }
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsQuotationPublished({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      batch: newBatch,
    });

    pushNotifications([
      {
        id: `notif-${Date.now()}-qready`,
        recipientUserId: target.salesId,
        rfqId: target.id,
        rfqNumber: target.rfqNumber,
        title: 'Quotation PDF Ready for Download',
        message: `${currentUser.name} published ${newBatch.quotationNumber} (${formatIdr(
          newBatch.totalIdr,
        )}) for ${target.customerName}. Download PDF from your RFQ list.`,
        createdAt: now,
        read: false,
        type: 'quotation_ready',
      },
    ]);

    return { rfq: updatedRfq, batch: newBatch };
  };

  const handleGenerateBatchQuotation = (
    rfqId: string,
    selectedItemIds: string[],
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    quotationNumber: string,
    batchNumber: number,
    extraMeta?: QuotationBatchExtraMeta,
  ) => {
    const now = new Date().toISOString();

    setRfqs((prev) =>
      prev.map((r) => {
        if (r.id !== rfqId) return r;

        const topDays = resolveRfqTopDays(r);
        const nextItems = updatedItems.map((item) => {
          if (!selectedItemIds.includes(item.id) || !isItemPricedByProduct(item)) return item;
          const cofPct = calculateCofPercent(topDays, item.category);
          const marginPct =
            item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
          const ship = isItemDropshipOrNonPhysical(item)
            ? 0
            : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
          const breakdown = computeLinePricing({
            cogsIdr: item.cogsIdr || 0,
            quantity: item.quantity || 1,
            marginPercent: marginPct,
            cofPercent: cofPct,
            shippingCostIdr: ship,
          });
          if (breakdown.unitSellingPrice <= 0) return item;
          return {
            ...item,
            markupPercent: marginPct,
            cofPercent: cofPct,
            cofAmountIdr: breakdown.cofAmount,
            marginAmountIdr: breakdown.marginAmount,
            sellingPriceIdr: breakdown.unitSellingPrice,
            shippingCostTotalIdr: ship,
            shipping_cost: ship,
            finalLineTotalIdr: breakdown.lineTotalWithShipping,
            pricingStatus: 'Quoted' as const,
            quotedBatchNumber: quotationNumber,
          };
        });

        const batchItems = nextItems.filter(
          (i) => selectedItemIds.includes(i.id) && isItemPricedForCustomerQuote(i),
        );
        const validBatchItemIds = batchItems.map((i) => i.id);
        const shippingTotalIdr = batchItems.reduce(
          (sum, i) => sum + (isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0),
          0,
        );
        const itemsSubtotal = batchItems.reduce((sum, i) => {
          const ship = isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0;
          const line = i.finalLineTotalIdr ?? (i.sellingPriceIdr || 0) * i.quantity + ship;
          return sum + Math.max(0, line - ship);
        }, 0);
        const otherCostIdr = Math.max(
          0,
          Math.round(extraMeta?.otherCostIdr ?? r.otherCostIdr ?? 0),
        );
        const otherCostDescription =
          extraMeta?.otherCostDescription ?? r.otherCostDescription ?? '';
        const cofTotalIdr =
          extraMeta?.cofTotalIdr ??
          batchItems.reduce((sum, i) => sum + (i.cofAmountIdr || 0), 0);
        const marginTotalIdr =
          extraMeta?.marginTotalIdr ??
          batchItems.reduce((sum, i) => sum + (i.marginAmountIdr || 0), 0);
        const subtotalIdr = itemsSubtotal;
        const ppnRate = includeTaxPpn ? 11 : 0;
        const ppnIdr = includeTaxPpn ? Math.round(subtotalIdr * (ppnRate / 100)) : 0;
        const totalIdr = subtotalIdr + ppnIdr + shippingTotalIdr + otherCostIdr;

        const newBatch: QuotationBatch = {
          id: `quo-${Date.now()}`,
          quotationNumber,
          batchNumber,
          createdAt: now,
          includeTaxPpn,
          ppnRate,
          itemIds: validBatchItemIds,
          subtotalIdr,
          shippingTotalIdr,
          otherCostIdr,
          otherCostDescription,
          cofTotalIdr,
          marginTotalIdr,
          ppnIdr,
          totalIdr,
          subtotal_excl_ppn: subtotalIdr,
          ppn_rate: ppnRate,
          ppn_amount: ppnIdr,
          grand_total_incl_ppn: totalIdr,
          revisionNumber: r.revisionNumber ?? r.negotiationRound ?? 0,
        };

        const nextQuotations = [...r.quotations, newBatch];
        const nextStatus = deriveRfqStatusFromItems(
          r.status,
          nextItems,
          true,
          true,
          r.quotationRequests,
        );

        const nextRfq: RFQ = {
          ...r,
          status: nextStatus,
          includeTaxPpn,
          otherCostIdr,
          otherCostDescription,
          quotationGeneratedAt: r.quotationGeneratedAt ?? now,
          quotations: nextQuotations,
          items: nextItems,
          updatedAt: now,
        };
        void upsertRfqAndItemsInDb(nextRfq);
        return nextRfq;
      }),
    );
  };

  const handleUpdateExistingBatch = (
    rfqId: string,
    batchId: string,
    updatedItems: RfqItem[],
    includeTaxPpn: boolean,
    extraMeta?: QuotationBatchExtraMeta,
  ) => {
    const now = new Date().toISOString();
    setRfqs((prev) =>
      prev.map((r) => {
        if (r.id !== rfqId) return r;

        const nextQuotations = r.quotations.map((b) => {
          if (b.id !== batchId) return b;
          const batchItems = updatedItems.filter(
            (i) => b.itemIds.includes(i.id) && isItemPricedForCustomerQuote(i),
          );
          const shippingTotalIdr = batchItems.reduce(
            (sum, i) => sum + (isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0),
            0,
          );
          const itemsSubtotal = batchItems.reduce((sum, i) => {
            const ship = isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0;
            const line = i.finalLineTotalIdr ?? (i.sellingPriceIdr || 0) * i.quantity + ship;
            return sum + Math.max(0, line - ship);
          }, 0);
          const otherCostIdr = Math.max(
            0,
            Math.round(extraMeta?.otherCostIdr ?? b.otherCostIdr ?? r.otherCostIdr ?? 0),
          );
          const otherCostDescription =
            extraMeta?.otherCostDescription ?? b.otherCostDescription ?? r.otherCostDescription ?? '';
          const cofTotalIdr =
            extraMeta?.cofTotalIdr ??
            batchItems.reduce((sum, i) => sum + (i.cofAmountIdr || 0), 0);
          const marginTotalIdr =
            extraMeta?.marginTotalIdr ??
            batchItems.reduce((sum, i) => sum + (i.marginAmountIdr || 0), 0);
          const subtotalIdr = itemsSubtotal;
          const ppnRate = includeTaxPpn ? (b.ppnRate && b.ppnRate > 0 ? b.ppnRate : 11) : 0;
          const ppnIdr = includeTaxPpn ? Math.round(subtotalIdr * (ppnRate / 100)) : 0;
          const totalIdr = subtotalIdr + ppnIdr + shippingTotalIdr + otherCostIdr;
          return {
            ...b,
            itemIds: batchItems.map((i) => i.id),
            includeTaxPpn,
            ppnRate,
            shippingTotalIdr,
            otherCostIdr,
            otherCostDescription,
            cofTotalIdr,
            marginTotalIdr,
            subtotalIdr,
            ppnIdr,
            totalIdr,
            subtotal_excl_ppn: subtotalIdr,
            ppn_rate: ppnRate,
            ppn_amount: ppnIdr,
            grand_total_incl_ppn: totalIdr,
          };
        });

        const nextRfq: RFQ = {
          ...r,
          items: updatedItems,
          includeTaxPpn,
          otherCostIdr: extraMeta?.otherCostIdr ?? r.otherCostIdr,
          otherCostDescription: extraMeta?.otherCostDescription ?? r.otherCostDescription,
          quotations: nextQuotations,
          updatedAt: now,
        };
        void upsertRfqAndItemsInDb(nextRfq);
        return nextRfq;
      }),
    );
  };

  const handleSaveQuotationMarginNegotiation = (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionNote: string,
  ) => {
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const topDays = resolveRfqTopDays(target);
    const recalculatedItems = updatedItems.map((item) => {
      if (!isItemPricedByProduct(item)) return item;
      const marginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const cofPct = calculateCofPercent(topDays, item.category);
      const ship = isItemDropshipOrNonPhysical(item)
        ? 0
        : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
      const breakdown = computeLinePricing({
        cogsIdr: item.cogsIdr || 0,
        quantity: item.quantity || 1,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: ship,
      });
      return {
        ...item,
        markupPercent: marginPct,
        requestedMarginPercent: marginPct,
        targetMarginAmountIdr: Math.round((item.cogsIdr || 0) * (marginPct / 100)),
        marginAmountIdr: breakdown.marginAmount,
        cofPercent: cofPct,
        cofAmountIdr: breakdown.cofAmount,
        sellingPriceIdr: breakdown.unitSellingPrice,
        finalLineTotalIdr: breakdown.lineTotalWithShipping,
      };
    });

    const latestBatchId =
      target.quotations.length > 0
        ? target.quotations[target.quotations.length - 1].id
        : null;

    const nextQuotations = target.quotations.map((b) => {
      if (b.id !== latestBatchId) return b;
      const batchItems = recalculatedItems.filter(
        (i) => b.itemIds.includes(i.id) && isItemPricedForCustomerQuote(i),
      );
      const shippingTotalIdr = batchItems.reduce(
        (sum, i) => sum + (isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0),
        0,
      );
      const itemsSubtotal = batchItems.reduce((sum, i) => {
        const ship = isItemDropshipOrNonPhysical(i) ? 0 : i.shippingCostTotalIdr || 0;
        const line = i.finalLineTotalIdr ?? (i.sellingPriceIdr || 0) * i.quantity + ship;
        return sum + Math.max(0, line - ship);
      }, 0);
      const otherCostIdr = Math.max(0, Math.round(b.otherCostIdr ?? target.otherCostIdr ?? 0));
      const cofTotalIdr = batchItems.reduce((sum, i) => sum + (i.cofAmountIdr || 0), 0);
      const marginTotalIdr = batchItems.reduce((sum, i) => sum + (i.marginAmountIdr || 0), 0);
      const subtotalIdr = itemsSubtotal;
      const batchRate = Number(b.ppn_rate ?? b.ppnRate ?? 0);
      const ppnRate = b.includeTaxPpn ? (batchRate > 0 ? batchRate : 11) : 0;
      const ppnIdr = b.includeTaxPpn ? Math.round(subtotalIdr * (ppnRate / 100)) : 0;
      const totalIdr = subtotalIdr + ppnIdr + shippingTotalIdr + otherCostIdr;
      return {
        ...b,
        itemIds: batchItems.map((i) => i.id),
        shippingTotalIdr,
        cofTotalIdr,
        marginTotalIdr,
        subtotalIdr,
        ppnIdr,
        totalIdr,
        subtotal_excl_ppn: subtotalIdr,
        ppn_amount: ppnIdr,
        grand_total_incl_ppn: totalIdr,
      };
    });

    const updatedRfq: RFQ = {
      ...target,
      items: recalculatedItems,
      quotations: nextQuotations,
      revisionSummary: revisionNote || target.revisionSummary,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
  };

  const handleSendReNegotiationToProduct = (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionSummary: string,
  ) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const nextRound = (target.revisionNumber ?? target.negotiationRound ?? 0) + 1;
    const origMap = new Map(target.items.map((i) => [i.id, i]));
    const revisionChanges: RfqRevisionChangeItem[] = [];

    const nextItems: RfqItem[] = updatedItems.map((item) => {
      const orig = origMap.get(item.id);
      const qtyChanged = orig ? item.quantity !== orig.quantity : false;
      const cogsChanged = orig ? (item.cogsIdr || 0) !== (orig.cogsIdr || 0) : false;
      const oldMarginPct = orig
        ? orig.markupPercent ?? orig.requestedMarginPercent ?? getMinMarginPercent(orig.category)
        : 0;
      const newMarginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const marginChanged = orig ? Math.abs(newMarginPct - oldMarginPct) > 0.001 : false;
      const needsReview = qtyChanged || cogsChanged || marginChanged || item.revisionRequested;
      if (!needsReview || !orig) return item;

      revisionChanges.push({
        itemId: item.id,
        itemTitle: item.title,
        ...(qtyChanged ? { oldQty: orig.quantity, newQty: item.quantity } : {}),
        ...(cogsChanged ? { oldCogsIdr: orig.cogsIdr, newCogsIdr: item.cogsIdr } : {}),
        ...(marginChanged ? { oldMarginPct, newMarginPct } : {}),
        flagged: Boolean(item.revisionRequested),
        itemNote: item.revisionNote || undefined,
      });

      return {
        ...item,
        previousQuantity: orig.quantity,
        previousCogsIdr: orig.cogsIdr,
        pricingStatus: 'Pending Pricing',
        isPriced: false,
        qtyModifiedReverify: true,
        revisionRequested: true,
      };
    });

    const latestQuoNum =
      target.quotations.length > 0
        ? target.quotations[target.quotations.length - 1].quotationNumber
        : undefined;
    const historyEntry: RfqRevisionHistoryEntry = {
      id: `rev-${Date.now()}`,
      revisionNumber: nextRound,
      revisionLabel: `Rev ${nextRound}`,
      timestamp: now,
      requestedById: currentUser.id,
      requestedByName: currentUser.name,
      requestedByEmail: currentUser.email,
      quotationNumber: latestQuoNum,
      changes: revisionChanges,
      note: revisionSummary,
    };

    const updatedRfq: RFQ = {
      ...target,
      status: 'Re-Negotiation (Product Review)',
      negotiationRound: nextRound,
      revisionNumber: nextRound,
      revisionHistory: [...(target.revisionHistory ?? []), historyEntry],
      hasRevisionRequest: true,
      revisionSummary,
      items: nextItems,
      updatedAt: now,
    };

    const changedItems = nextItems.filter((i) => i.revisionRequested || i.qtyModifiedReverify);
    const itemsToNotify = changedItems.length > 0 ? changedItems : nextItems;

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsReNegotiation({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      changedItems: itemsToNotify,
      users,
      categoryConfigs,
      round: nextRound,
      note: revisionSummary,
    });
    const recipientIds = new Set<string>();
    for (const item of itemsToNotify) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-reneg-${idx}`,
      recipientUserId: uid,
      rfqId: target.id,
      rfqNumber: target.rfqNumber,
      title: `Re-Negotiation Round #${nextRound} (Product Review)`,
      message: `${currentUser.name} modified Qty/COGS on ${target.rfqNumber}. Please review & re-price.`,
      createdAt: now,
      read: false,
      type: 'renegotiation',
    }));

    pushNotifications(alerts);
  };

  const handleRepeatOrderRfq = async (sourceRfq: RFQ) => {
    if (!currentUser) return;
    const today = getTodayIsoDate();
    const now = new Date().toISOString();
    const nextRfqNumber = generateNextRfqNumber(rfqs, today);
    const estDate = getOffsetIsoDate(2);

    // Repeat Orders refresh TOP terms from the customer's current active master record
    const liveDbTop = await fetchLatestCustomerTopDays(
      sourceRfq.customerId,
      sourceRfq.customerName,
    );
    const matchedCustomer = customers.find(
      (c) =>
        c.id.toLowerCase() === (sourceRfq.customerId || '').toLowerCase() ||
        c.companyName.trim().toLowerCase() === (sourceRfq.customerName || '').trim().toLowerCase(),
    );
    const topDays =
      liveDbTop !== null && liveDbTop !== undefined
        ? Number(liveDbTop)
        : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
        ? Number(matchedCustomer.topDays)
        : sourceRfq.topDays !== null && sourceRfq.topDays !== undefined
        ? Number(sourceRfq.topDays)
        : 0;

    const clonedItems: RfqItem[] = sourceRfq.items.map((item, idx) => {
      const activePicInfo = getPrimaryPicForCategory(item.category, users);
      return {
        ...item,
        id: `item-${Date.now()}-${idx}`,
        assignedPicId: activePicInfo.primary?.id ?? '',
        assignedPicName: activePicInfo.primary?.name ?? 'Unassigned',
        assignedPicIds: activePicInfo.all.map((p) => p.id),
        assignedPicNames: activePicInfo.all.map((p) => p.name),
        cogsIdr: 0,
        previousQuantity: undefined,
        previousCogsIdr: undefined,
        isPriced: false,
        pricingStatus: 'Pending Pricing',
        acceptedAt: undefined,
        acceptedBy: undefined,
        delayedReason: undefined,
        quotedBatchNumber: undefined,
        qtyModifiedReverify: false,
        priceValidUntil: '',
        productNotes: '',
        attachments: [],
        pricedByPicName: undefined,
        sellingPriceIdr: undefined,
        finalLineTotalIdr: undefined,
        shippingCostTotalIdr: 0,
        shipping_cost: 0,
        shippingRatePerKgIdr: undefined,
        shippingManualOverride: false,
        chargeableWeightKg: undefined,
        targetMarginAmountIdr: 0,
        marginAmountIdr: 0,
        cofPercent: calculateCofPercent(topDays, item.category),
        cofAmountIdr: 0,
        revisionRequested: false,
        revisionNote: '',
        estimatedQuotationDate: estDate,
      };
    });

    const clonedRfq: RFQ = {
      id: `rfq-${Date.now()}`,
      rfqNumber: nextRfqNumber,
      title: sourceRfq.title.includes('(Repeat Order)')
        ? sourceRfq.title
        : `${sourceRfq.title} (Repeat Order)`,
      createdDate: today,
      createdAt: now,
      updatedAt: now,
      salesId: currentUser.role === 'SALES' ? currentUser.id : sourceRfq.salesId,
      salesName: currentUser.role === 'SALES' ? currentUser.name : sourceRfq.salesName,
      salesEmail: currentUser.role === 'SALES' ? currentUser.email : sourceRfq.salesEmail,
      salesSector:
        currentUser.role === 'SALES'
          ? currentUser.sector ?? sourceRfq.salesSector
          : sourceRfq.salesSector,
      customerId: sourceRfq.customerId,
      customerName: sourceRfq.customerName,
      customerAddress: sourceRfq.customerAddress,
      customerPicEmail: sourceRfq.customerPicEmail,
      topDays,
      parentRfqId: sourceRfq.rfqNumber,
      negotiationRound: 0,
      revisionNumber: 0,
      revisionHistory: [],
      otherCostIdr: 0,
      otherCostDescription: '',
      needsShippingCalc: false,
      status: 'Submitted',
      hasRevisionRequest: false,
      revisionSummary: undefined,
      acceptedAt: undefined,
      acceptedBy: undefined,
      acceptedByPicIds: [],
      winLossReason: undefined,
      quotationGeneratedAt: undefined,
      includeTaxPpn: sourceRfq.includeTaxPpn ?? true,
      quotationRequests: [],
      quotations: [],
      referenceImageName: sourceRfq.referenceImageName,
      referenceImageUrl: sourceRfq.referenceImageUrl,
      items: clonedItems,
    };

    void handleCreateRfq(clonedRfq);
  };

  const handleDropUnquotedItems = (rfqId: string) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const droppedItems = target.items.filter((i) => i.pricingStatus !== 'Quoted');
    const keptItems = target.items.filter((i) => i.pricingStatus === 'Quoted');
    if (keptItems.length === 0) return;

    const now = new Date().toISOString();
    const updatedRfq: RFQ = {
      ...target,
      items: keptItems,
      status: 'On-Going Negotiation',
      updatedAt: now,
    };
    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);

    const recipientIds = new Set<string>();
    for (const item of droppedItems) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-${idx}`,
      recipientUserId: uid,
      rfqId: target.id,
      rfqNumber: target.rfqNumber,
      title: 'Unquoted Items Closed by Sales',
      message: `${currentUser.name} closed/dropped remaining unquoted item(s) on ${target.rfqNumber}.`,
      createdAt: now,
      read: false,
      type: 'outcome',
    }));

    pushNotifications(alerts);
  };

  const handleSendRevisionToProduct = (
    rfqId: string,
    updatedItems: RfqItem[],
    revisionSummary: string,
  ) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const nextRev = (target.revisionNumber ?? target.negotiationRound ?? 0) + 1;
    const origMap = new Map(target.items.map((i) => [i.id, i]));
    const revisionChanges: RfqRevisionChangeItem[] = [];
    for (const item of updatedItems) {
      const orig = origMap.get(item.id);
      if (!orig) continue;
      const qtyChanged = item.quantity !== orig.quantity;
      const cogsChanged = (item.cogsIdr || 0) !== (orig.cogsIdr || 0);
      const oldMarginPct =
        orig.markupPercent ?? orig.requestedMarginPercent ?? getMinMarginPercent(orig.category);
      const newMarginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const marginChanged = Math.abs(newMarginPct - oldMarginPct) > 0.001;
      if (qtyChanged || cogsChanged || marginChanged || item.revisionRequested) {
        revisionChanges.push({
          itemId: item.id,
          itemTitle: item.title,
          ...(qtyChanged ? { oldQty: orig.quantity, newQty: item.quantity } : {}),
          ...(cogsChanged ? { oldCogsIdr: orig.cogsIdr, newCogsIdr: item.cogsIdr } : {}),
          ...(marginChanged ? { oldMarginPct, newMarginPct } : {}),
          flagged: Boolean(item.revisionRequested),
          itemNote: item.revisionNote || undefined,
        });
      }
    }

    const latestQuoNum =
      target.quotations.length > 0
        ? target.quotations[target.quotations.length - 1].quotationNumber
        : undefined;
    const historyEntry: RfqRevisionHistoryEntry = {
      id: `rev-${Date.now()}`,
      revisionNumber: nextRev,
      revisionLabel: `Rev ${nextRev}`,
      timestamp: now,
      requestedById: currentUser.id,
      requestedByName: currentUser.name,
      requestedByEmail: currentUser.email,
      quotationNumber: latestQuoNum,
      changes: revisionChanges,
      note: revisionSummary,
    };

    const updatedRfq: RFQ = {
      ...target,
      items: updatedItems,
      negotiationRound: nextRev,
      revisionNumber: nextRev,
      revisionHistory: [...(target.revisionHistory ?? []), historyEntry],
      hasRevisionRequest: true,
      revisionSummary,
      updatedAt: now,
    };
    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);

    const flaggedItems = updatedItems.filter((i) => i.revisionRequested);
    const itemsToNotify = flaggedItems.length > 0 ? flaggedItems : updatedItems;
    const recipientIds = new Set<string>();
    for (const item of itemsToNotify) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-${idx}`,
      recipientUserId: uid,
      rfqId: target.id,
      rfqNumber: target.rfqNumber,
      title: 'Negotiation Revision Requested',
      message: `${currentUser.name} sent a negotiation revision for ${target.rfqNumber}: ${
        revisionSummary || 'Please review flagged items.'
      }`,
      createdAt: now,
      read: false,
      type: 'revision',
    }));

    pushNotifications(alerts);
  };

  const handleMarkOutcome = (rfqId: string, outcome: 'Win' | 'Loss', reason: string) => {
    if (!currentUser) return;
    const target = rfqs.find((r) => r.id === rfqId);
    if (!target) return;

    const now = new Date().toISOString();
    const updatedRfq: RFQ = {
      ...target,
      status: outcome,
      winLossReason: reason,
      hasRevisionRequest: false,
      updatedAt: now,
    };
    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsOutcomeClosed({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      outcome,
      reason,
    });

    const recipientIds = new Set<string>();
    for (const item of target.items) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-${idx}`,
      recipientUserId: uid,
      rfqId: target.id,
      rfqNumber: target.rfqNumber,
      title: `RFQ Marked as ${outcome}`,
      message: `${currentUser.name} closed ${target.rfqNumber} (${target.customerName}) as ${outcome}.`,
      createdAt: now,
      read: false,
      type: 'outcome',
    }));

    pushNotifications(alerts);
  };

  const handleMarkAllNotificationsRead = () => {
    if (!currentUser) return;
    setNotifications((prev) =>
      prev.map((n) => (n.recipientUserId === currentUser.id ? { ...n, read: true } : n)),
    );
  };

  const handleClickNotification = (notif: AppNotification) => {
    setShowSystemGuide(false);
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)),
    );
    if (currentUser?.role === 'SALES') {
      setSalesTab('ongoing');
      setSelectedRfqId(notif.rfqId);
    } else if (currentUser?.role === 'SALES_ADMIN') {
      const targetRfq = rfqs.find((r) => r.id === notif.rfqId);
      const myInProgress = targetRfq?.quotationRequests?.find(
        (q) =>
          q.status === 'Quotation In Progress' &&
          (q.claimedBySalesAdminId === currentUser.id ||
            q.assignedSalesAdminId === currentUser.id),
      );
      if (myInProgress) {
        setSelectedSalesAdminRequestId(myInProgress.id);
        setSalesAdminTab('builder');
      } else if (
        targetRfq &&
        targetRfq.costCalcStatus !== 'COMPLETED' &&
        (targetRfq.costCalcStatus === 'IN_PROGRESS' || Boolean(targetRfq.assignedSalesAdminId))
      ) {
        setSalesAdminTab('incoming');
      } else {
        setSalesAdminTab('multiloc');
      }
    } else if (currentUser?.role === 'PRODUCT_PIC') {
      setProductTab('queue');
      setSelectedRfqId(notif.rfqId);
    } else if (currentUser?.role === 'SUPER_ADMIN') {
      setSuperAdminTab('overview');
      setSelectedRfqId(notif.rfqId);
    } else {
      setExecutiveTab('overview');
      setSelectedRfqId(notif.rfqId);
    }
  };

  if (isActivationRoute) {
    return (
      <>
        <ActivateAccountPage
          users={users}
          onActivatedLogin={(activatedUser) => {
            setUsers((prev) => {
              const exists = prev.some((u) => u.id === activatedUser.id);
              return exists
                ? prev.map((u) => (u.id === activatedUser.id ? activatedUser : u))
                : [...prev, activatedUser];
            });
            window.history.replaceState({}, '', '/');
            setIsActivationRoute(false);
            handleLogin(activatedUser);
          }}
          onBackToLogin={() => {
            window.history.replaceState({}, '', '/');
            setIsActivationRoute(false);
          }}
        />
        <ToastContainer />
      </>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginPage
          users={users}
          externalError={sessionErrorMsg}
          onClearExternalError={() => setSessionErrorMsg('')}
          onLogin={handleLogin}
        />
        <ToastContainer />
      </>
    );
  }

  const isSales = currentUser.role === 'SALES';
  const isSalesAdmin = currentUser.role === 'SALES_ADMIN';
  const isProductPic = currentUser.role === 'PRODUCT_PIC';
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const isB2BHead = currentUser.role === 'B2B_HEAD';
  const isExecutive =
    !isSales && !isSalesAdmin && !isProductPic && !isSuperAdmin && !isB2BHead;

  const exportScopedRfqs = isSales
    ? salesRfqs
    : isSalesAdmin
    ? salesAdminRfqs
    : isProductPic
    ? picRfqs
    : executiveScopedRfqs;

  const salesAdminStats = (() => {
    if (!isSalesAdmin) {
      return { broadcastWaiting: 0, myIncoming: 0, completedCount: 0, totalQuotedIdr: 0 };
    }
    let broadcastWaiting = 0;
    let myIncoming = 0;
    let completedCount = 0;
    let totalQuotedIdr = 0;
    for (const r of rfqs) {
      const isClosed =
        r.costCalcStatus === 'COMPLETED' ||
        r.status === 'Win' ||
        r.status === 'Loss' ||
        r.status === 'On-Going Negotiation' ||
        r.status === 'Quotation Ready / On-Going Negotiation';

      if (!isClosed && r.costCalcStatus === 'UNASSIGNED' && !r.assignedSalesAdminId) {
        broadcastWaiting += 1;
      } else if (
        !isClosed &&
        (r.quotationRequests ?? []).some(
          (req) => req.assignmentMode === 'BROADCAST' && req.status === 'Waiting Sales Admin',
        ) &&
        !r.assignedSalesAdminId
      ) {
        broadcastWaiting += 1;
      }

      const activeReqs = (r.quotationRequests ?? []).filter(
        (req) =>
          req.status !== 'Completed' &&
          ((req.assignmentMode === 'DIRECT' &&
            req.assignedSalesAdminId === currentUser.id &&
            req.status === 'Waiting Sales Admin') ||
            (req.status === 'Quotation In Progress' &&
              (req.claimedBySalesAdminId === currentUser.id ||
                req.assignedSalesAdminId === currentUser.id))),
      );
      if (activeReqs.length > 0) {
        myIncoming += activeReqs.length;
      } else if (
        !isClosed &&
        r.assignedSalesAdminId === currentUser.id &&
        r.costCalcStatus === 'IN_PROGRESS'
      ) {
        myIncoming += 1;
      }

      for (const b of r.quotations ?? []) {
        if (b.salesAdminId === currentUser.id) {
          completedCount += 1;
          totalQuotedIdr += b.totalIdr || 0;
        }
      }
    }
    return { broadcastWaiting, myIncoming, completedCount, totalQuotedIdr };
  })();

  const summaryMetrics: SummaryMetric[] = isSales
    ? [
        {
          label: 'Total RFQs',
          value: salesRfqs.length,
          accent: 'neutral',
          filterKey: 'All',
        },
        {
          label: 'Waiting Acceptance',
          value: salesRfqs.filter((r) => r.status === 'Submitted').length,
          sublabel: 'Submitted',
          accent: 'neutral',
          filterKey: 'Submitted',
        },
        {
          label: 'In Pricing',
          value: salesRfqs.filter((r) => r.status === 'Accepted').length,
          sublabel: 'Accepted',
          accent: 'blue',
          filterKey: 'Accepted',
        },
    {
      label: 'Ready for Quotation',
      value: salesRfqs.filter(
        (r) =>
          r.status === 'Priced / On Process' ||
          r.status === 'Partially Priced' ||
          r.status === 'Waiting Sales Admin' ||
          r.status === 'Quotation In Progress',
      ).length,
      sublabel: 'Full / Partial / Admin',
      accent: 'indigo',
      filterKey: 'READY_GROUP',
    },
    {
      label: 'On-Going Negotiation',
      value: salesRfqs.filter(
        (r) =>
          r.status === 'Quotation Ready / On-Going Negotiation' ||
          r.status === 'On-Going Negotiation' ||
          r.status === 'On-Going Negotiation (Partial)',
      ).length,
      accent: 'amber',
      filterKey: 'On-Going Negotiation',
    },
    {
      label: 'Win',
      value: salesRfqs.filter((r) => r.status === 'Win').length,
      accent: 'emerald',
      filterKey: 'Win',
    },
    {
      label: 'Loss',
      value: salesRfqs.filter((r) => r.status === 'Loss').length,
      accent: 'rose',
      filterKey: 'Loss',
    },
  ]
  : isSalesAdmin
  ? [
      {
        label: 'Unclaimed Broadcast Requests',
        value: salesAdminStats.broadcastWaiting,
        sublabel: 'First-to-Accept Pool',
        accent: 'indigo',
      },
      {
        label: 'My Incoming Quotations',
        value: salesAdminStats.myIncoming,
        sublabel: 'Direct & In-Progress',
        accent: 'blue',
      },
      {
        label: 'Completed Quotations',
        value: salesAdminStats.completedCount,
        sublabel: 'PDF Published',
        accent: 'emerald',
      },
      {
        label: 'Total Quoted Value (IDR)',
        value: formatIdr(salesAdminStats.totalQuotedIdr),
        accent: 'neutral',
      },
    ]
  : isProductPic
  ? [
      {
        label: 'New Incoming RFQs',
        value: picRfqs.filter((r) => r.status === 'Submitted').length,
        sublabel: 'Submitted',
        accent: 'blue',
        filterKey: 'Submitted',
      },
      {
        label: 'In Progress',
        value: picRfqs.filter(
          (r) =>
            r.status === 'Accepted' ||
            r.status === 'Partially Priced' ||
            r.status === 'On-Going Negotiation (Partial)',
        ).length,
        sublabel: 'Open / Partial',
        accent: 'indigo',
        filterKey: 'IN_PROGRESS_PIC',
      },
      {
        label: 'Revision Requested',
        value: picRfqs.filter((r) => r.hasRevisionRequest).length,
        sublabel: 'Negotiation',
        accent: 'orange',
        filterKey: 'REVISION',
      },
      {
        label: 'Completed Pricing',
        value: picRfqs.filter((r) => r.status === 'Priced / On Process').length,
        sublabel: 'Priced',
        accent: 'amber',
        filterKey: 'Priced / On Process',
      },
      {
        label: 'Win',
        value: picRfqs.filter((r) => r.status === 'Win').length,
        accent: 'emerald',
        filterKey: 'Win',
      },
      {
        label: 'Loss',
        value: picRfqs.filter((r) => r.status === 'Loss').length,
        accent: 'rose',
        filterKey: 'Loss',
      },
    ]
  : [];

  const isGuideActive = showSystemGuide || (isSuperAdmin && superAdminTab === 'guide');

  const breadcrumb = isGuideActive
    ? 'System Flow & User Guide'
    : isSales
    ? salesTab === 'create'
      ? 'Create RFQ'
      : salesTab === 'ongoing'
      ? 'On-Going RFQs & Quotations'
      : 'Win/Loss Dashboard & Reports'
    : isSalesAdmin
    ? salesAdminTab === 'multiloc'
      ? 'Shared-Pool Multi-Location Logistics & Margin Desk'
      : salesAdminTab === 'incoming'
      ? 'Incoming Requests (Assigned & In-Progress)'
      : salesAdminTab === 'builder'
      ? 'Active Quotation Builder & Shipping Calculator'
      : 'Logistics & Pricing Calculator'
    : isProductPic
    ? productTab === 'queue'
      ? 'Incoming & Active RFQ Queue'
      : productTab === 'multiloc'
      ? 'Multi-Location Consolidated SKU Cost & Dimensions'
      : 'Win/Loss Tracking & Reports'
    : isSuperAdmin
    ? superAdminTab === 'overview'
      ? 'Global RFQ & Performance Dashboard'
      : superAdminTab === 'users'
      ? 'Manage Users & Role Assignments'
      : superAdminTab === 'categories'
      ? 'Manage Product Categories'
      : superAdminTab === 'teams'
      ? 'Microsoft Teams Integration'
      : superAdminTab === 'guide'
      ? 'System Flow & User Guide'
      : 'Quotation PDF Branding'
    : isB2BHead
    ? executiveTab === 'overview'
      ? 'B2B Head Global Executive Dashboard'
      : 'Win/Loss & History Reports'
    : executiveTab === 'overview'
    ? 'Executive Monitoring Dashboard'
    : 'Win/Loss & History Reports';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        currentUser={currentUser}
        users={users}
        salesTab={salesTab}
        salesAdminTab={salesAdminTab}
        productTab={productTab}
        executiveTab={executiveTab}
        superAdminTab={superAdminTab}
        onSelectSalesTab={(tab) => {
          setShowSystemGuide(false);
          setSalesTab(tab);
        }}
        onSelectSalesAdminTab={(tab) => {
          setShowSystemGuide(false);
          setSalesAdminTab(tab);
        }}
        onSelectProductTab={(tab) => {
          setShowSystemGuide(false);
          setProductTab(tab);
        }}
        onSelectExecutiveTab={(tab) => {
          setShowSystemGuide(false);
          setExecutiveTab(tab);
        }}
        onSelectSuperAdminTab={(tab) => {
          setShowSystemGuide(false);
          setSuperAdminTab(tab);
        }}
        onSwitchUser={handleLogin}
        onRefreshProfiles={refreshProfilesFromSupabase}
        onLogout={handleLogout}
        onResetData={handleResetDemoData}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          currentUser={currentUser}
          breadcrumb={breadcrumb}
          notifications={userNotifications}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClickNotification={handleClickNotification}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onUpdateMyPhone={(phone) => {
            if (currentUser) {
              handleSaveUser({ ...currentUser, phone }, false);
            }
          }}
          isGuideOpen={isGuideActive}
          onToggleSystemGuide={() => {
            if (isSuperAdmin) {
              if (superAdminTab === 'guide' || showSystemGuide) {
                setShowSystemGuide(false);
                setSuperAdminTab('overview');
              } else {
                setSuperAdminTab('guide');
              }
            } else {
              setShowSystemGuide((prev) => !prev);
            }
          }}
        />

        <main
          className={`flex-1 max-w-[1520px] w-full mx-auto ${
            isSales && salesTab === 'create' && !isGuideActive
              ? 'px-4 sm:px-6 py-3 sm:py-4 space-y-4'
              : 'p-4 sm:p-6 space-y-6'
          }`}
        >
          {/* Welcome Header (Create RFQ & System Guide render their own compact header) */}
          {!isGuideActive && !(isSales && salesTab === 'create') && (
            <div className="flex flex-wrap items-end justify-between gap-4 no-print">
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                  {breadcrumb}
                </h1>
                <p className="text-xs text-slate-500 mt-1 break-words">
                  Signed in as <span className="font-medium text-slate-700">{currentUser.name}</span>{' '}
                  · <span className="text-slate-600">{currentUser.email}</span>
                  {currentUser.sector && ` · Sector: ${currentUser.sector}`}
                  {currentUser.sectors &&
                    !currentUser.sector &&
                    ` · Sectors: ${currentUser.sectors.join(' + ')}`}
                  {currentUser.assignedCategories &&
                    currentUser.assignedCategories.length > 0 &&
                    ` · Categories: ${currentUser.assignedCategories.join(', ')}`}
                </p>
              </div>
            </div>
          )}

          {showSystemGuide && !(isSuperAdmin && superAdminTab === 'guide') ? (
            <SystemFlowGuide
              currentUser={currentUser}
              onBackToWorkspace={() => setShowSystemGuide(false)}
            />
          ) : (
            <>
              {/* Clickable Summary Widgets (Sales On-Going/Reports, Sales Admin & Product PIC) */}
              {((isSales && salesTab !== 'create') ||
                (isSalesAdmin && salesAdminTab !== 'calculator' && salesAdminTab !== 'multiloc') ||
                (isProductPic && productTab !== 'multiloc')) && (
                <SummaryWidgets
                  metrics={summaryMetrics}
                  activeFilter={isSales ? salesStatusFilter : isProductPic ? productStatusFilter : undefined}
                  onSelectMetric={
                    isSalesAdmin
                      ? undefined
                      : (filterKey) => {
                          if (isSales) {
                            setSalesStatusFilter((prev) =>
                              prev === filterKey && filterKey !== 'All' ? 'All' : filterKey,
                            );
                            setSalesTab('ongoing');
                          } else {
                            setProductStatusFilter((prev) => (prev === filterKey ? 'All' : filterKey));
                            setProductTab('queue');
                          }
                        }
                  }
                />
              )}

          {/* Active Workspace Tab */}
          {isSales && (
            <>
              {salesTab === 'create' && (
                <SalesCreateRfq
                  key={currentUser.id}
                  currentUser={currentUser}
                  existingRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  onCreateRfq={handleCreateRfq}
                />
              )}
              {salesTab === 'ongoing' && (
                <SalesRfqList
                  currentUser={currentUser}
                  rfqs={salesRfqs}
                  users={users}
                  customers={customers}
                  statusFilter={salesStatusFilter}
                  dataVersion={rfqDataVersion}
                  onChangeStatusFilter={setSalesStatusFilter}
                  onSelectRfq={handleOpenRfqDetail}
                  onJumpToCreate={() => setSalesTab('create')}
                  onRepeatOrder={handleRepeatOrderRfq}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
              {salesTab === 'reports' && (
                <ReportsView
                  currentUser={currentUser}
                  rfqs={salesRfqs}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
            </>
          )}

          {isSalesAdmin && (
            <SalesAdminPortal
              currentUser={currentUser}
              allRfqs={rfqs}
              users={users}
              customers={customers}
              activeTab={salesAdminTab}
              selectedRequestId={selectedSalesAdminRequestId}
              selectedRfqId={selectedBuilderRfqId}
              onSelectRequestId={(reqId) => {
                setSelectedSalesAdminRequestId(reqId);
                if (reqId) {
                  const matched = rfqs.find((r) =>
                    (r.quotationRequests ?? []).some((q) => q.id === reqId),
                  );
                  if (matched) {
                    setSelectedBuilderRfqId(matched.id);
                    handleEnsureRfqDetail(matched.id, matched);
                  }
                }
              }}
              onSelectRfqId={setSelectedBuilderRfqId}
              onChangeTab={setSalesAdminTab}
              onAcceptRequest={handleAcceptQuotationRequest}
              onPublishQuotation={handlePublishQuotationFromAdmin}
              onAssignSharedPoolRfq={handleAssignSharedPoolRfq}
              onOpenBuilderForRfq={handleOpenSharedPoolRfqInBuilder}
              onOpenExport={() => setIsExportModalOpen(true)}
            />
          )}

          {isProductPic && (
            <>
              {productTab === 'queue' && (
                <ProductQueue
                  currentUser={currentUser}
                  users={users}
                  rfqs={picRfqs}
                  statusFilter={productStatusFilter}
                  dataVersion={rfqDataVersion}
                  onChangeStatusFilter={setProductStatusFilter}
                  onAcceptRfq={handleAcceptRfq}
                  onOpenPricing={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
              {productTab === 'multiloc' && (
                <MultiLocationRfqWorkspace
                  currentUser={currentUser}
                  users={users}
                  seedRfqs={rfqs}
                  customers={customers}
                />
              )}
              {productTab === 'reports' && (
                <ReportsView
                  currentUser={currentUser}
                  rfqs={picRfqs}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
            </>
          )}

          {isExecutive && (
            <>
              {executiveTab === 'overview' && (
                <ExecutiveDashboard
                  currentUser={currentUser}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
              {executiveTab === 'reports' && (
                <ReportsView
                  currentUser={currentUser}
                  rfqs={executiveScopedRfqs}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
            </>
          )}

          {isB2BHead && (
            <>
              {executiveTab === 'overview' && (
                <SuperAdminConsole
                  activeTab="overview"
                  readOnly
                  currentUser={currentUser}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onSaveUser={handleSaveUser}
                  onSaveCategory={handleSaveCategory}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
              {executiveTab === 'reports' && (
                <ReportsView
                  currentUser={currentUser}
                  rfqs={executiveScopedRfqs}
                  allRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  dataVersion={rfqDataVersion}
                  onSelectRfq={handleOpenRfqDetail}
                  onOpenExport={() => setIsExportModalOpen(true)}
                />
              )}
            </>
          )}

          {isSuperAdmin && (
            <SuperAdminConsole
              activeTab={superAdminTab}
              currentUser={currentUser}
              allRfqs={rfqs}
              users={users}
              categoryConfigs={categoryConfigs}
              dataVersion={rfqDataVersion}
              webhookSettings={webhookSettings}
              onSaveWebhookSettings={handleSaveWebhookSettings}
              onRefreshWebhookSettings={refreshWebhookSettingsFromSupabase}
              brandingSettings={brandingSettings}
              onSaveBrandingSettings={handleSaveBrandingSettings}
              onSelectRfq={handleOpenRfqDetail}
              onSaveUser={handleSaveUser}
              onToggleUserActive={handleToggleUserActive}
              onRefreshProfiles={refreshProfilesFromSupabase}
              onSaveCategory={handleSaveCategory}
              onToggleCategoryActive={handleToggleCategoryActive}
              onOpenExport={() => setIsExportModalOpen(true)}
            />
          )}
            </>
          )}
        </main>
      </div>

      {/* Role-Specific Detail Drawer / Modal */}
      {selectedRfq && isSales && (
        <SalesRfqModal
          rfq={selectedRfq}
          users={users}
          customers={customers}
          categoryConfigs={categoryConfigs}
          onClose={() => setSelectedRfqId(null)}
          onSaveEditedRfq={handleSaveEditedRfq}
          onSubmitQuotationRequest={handleSubmitQuotationRequest}
          onGenerateBatchQuotation={handleGenerateBatchQuotation}
          onUpdateExistingBatch={handleUpdateExistingBatch}
          onDropUnquotedItems={handleDropUnquotedItems}
          onSendRevisionToProduct={handleSendRevisionToProduct}
          onSaveQuotationMarginNegotiation={handleSaveQuotationMarginNegotiation}
          onSendReNegotiationToProduct={handleSendReNegotiationToProduct}
          onRepeatOrderRfq={handleRepeatOrderRfq}
          onMarkOutcome={handleMarkOutcome}
        />
      )}

      {selectedRfq && isProductPic && (
        <ProductPricingModal
          rfq={selectedRfq}
          currentUser={currentUser}
          customers={customers}
          onClose={() => setSelectedRfqId(null)}
          onAcceptRfq={handleAcceptRfq}
          onSaveAndReturnToSales={handlePicSavePricing}
        />
      )}

      {selectedRfq && (isExecutive || isB2BHead || isSuperAdmin) && (
        <ExecutiveRfqDetailModal
          rfq={selectedRfq}
          currentUser={currentUser}
          users={users}
          categoryConfigs={categoryConfigs}
          customers={customers}
          onClose={() => setSelectedRfqId(null)}
        />
      )}

      {isExportModalOpen && (
        <ExportReportModal
          currentUser={currentUser}
          scopedRfqs={exportScopedRfqs}
          users={users}
          categoryConfigs={categoryConfigs}
          onClose={() => setIsExportModalOpen(false)}
        />
      )}
      <ToastContainer />
    </div>
  );
}
