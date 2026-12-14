import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivateAccountPage } from './components/ActivateAccountPage';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { ExecutiveRfqDetailModal } from './components/ExecutiveRfqDetailModal';
import { ExportReportModal } from './components/ExportReportModal';
import { LoginPage } from './components/LoginPage';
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
import { TopBar } from './components/TopBar';
import {
  ALL_USERS,
  buildSeedNotifications,
  buildSeedRfqs,
  getCategoriesForUser,
  getPicRecipientsForCategory,
  INITIAL_CUSTOMERS,
  INITIAL_PRODUCT_CATEGORIES,
} from './data/seedData';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  EMPTY_WEBHOOK_SETTINGS,
  fetchAllAppData,
  fetchRfqDetailFromDb,
  saveWebhookSettingsInDb,
  seedDatabaseWithInitialData,
  subscribeToDatabaseChanges,
  upsertCategoryInDb,
  upsertCustomerInDb,
  upsertRfqAndItemsInDb,
  upsertUserInDb,
} from './lib/supabaseData';
import {
  notifyTeamsOutcomeClosed,
  notifyTeamsProductPriced,
  notifyTeamsQuotationPublished,
  notifyTeamsQuotationRequested,
  notifyTeamsRfqSubmittedOrEdited,
  sendTeamsNotification,
} from './lib/teamsWebhook';
import {
  AppNotification,
  AppUser,
  Customer,
  ProductCategoryConfig,
  QuotationBatch,
  QuotationRequest,
  QuotationRequestItemConfig,
  RFQ,
  RfqItem,
  TeamsWebhookSettings,
} from './types/rfq';
import { deriveRfqStatusFromItems, formatIdr, UnifiedStatusFilter } from './utils/formatters';

const STORAGE_KEYS = {
  rfqs: 'bfbperjuangan_rfqs_v9',
  customers: 'bfbperjuangan_customers_v1',
  notifications: 'bfbperjuangan_notifications_v8',
  currentUserId: 'bfbperjuangan_current_user_v7',
  users: 'bfbperjuangan_users_v9',
  categories: 'bfbperjuangan_categories_v5',
  webhooks: 'bfbperjuangan_teams_webhooks_v1',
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
  const [customers, setCustomers] = useState<Customer[]>(() =>
    loadFromStorage(STORAGE_KEYS.customers, () => INITIAL_CUSTOMERS),
  );
  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    loadFromStorage(STORAGE_KEYS.notifications, buildSeedNotifications),
  );
  const [users, setUsers] = useState<AppUser[]>(() =>
    loadFromStorage(STORAGE_KEYS.users, () => ALL_USERS),
  );
  const [categoryConfigs, setCategoryConfigs] = useState<ProductCategoryConfig[]>(() =>
    loadFromStorage(STORAGE_KEYS.categories, () => INITIAL_PRODUCT_CATEGORIES),
  );
  const [webhookSettings, setWebhookSettings] = useState<TeamsWebhookSettings>(() =>
    loadFromStorage(STORAGE_KEYS.webhooks, () => EMPTY_WEBHOOK_SETTINGS),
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
  const [salesAdminTab, setSalesAdminTab] = useState<SalesAdminTab>('incoming');
  const [selectedSalesAdminRequestId, setSelectedSalesAdminRequestId] = useState<string | null>(
    null,
  );
  const [productTab, setProductTab] = useState<ProductTab>('queue');
  const [executiveTab, setExecutiveTab] = useState<ExecutiveTab>('overview');
  const [superAdminTab, setSuperAdminTab] = useState<SuperAdminTab>('overview');
  const [salesStatusFilter, setSalesStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [productStatusFilter, setProductStatusFilter] = useState<UnifiedStatusFilter>('All');
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [rfqDataVersion, setRfqDataVersion] = useState(0);

  const hydrateFromSupabase = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const res = await fetchAllAppData();
    if (!res.configured || !res.dbReady) return;

    if (res.isEmpty) {
      setUsers([]);
      setRfqs([]);
      setCustomers([]);
      setCategoryConfigs(res.categoryConfigs ?? []);
      setWebhookSettings(res.webhookSettings ?? EMPTY_WEBHOOK_SETTINGS);
      setRfqDataVersion((v) => v + 1);
      return;
    }

    if (res.users) setUsers(res.users);
    if (res.categoryConfigs && res.categoryConfigs.length > 0) {
      setCategoryConfigs(res.categoryConfigs);
    }
    if (res.customers) setCustomers(res.customers);
    if (res.rfqs) setRfqs(res.rfqs);
    if (res.webhookSettings) setWebhookSettings(res.webhookSettings);
    setRfqDataVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    void hydrateFromSupabase();
    const unsubscribe = subscribeToDatabaseChanges(() => {
      void hydrateFromSupabase();
    });
    return unsubscribe;
  }, [hydrateFromSupabase]);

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
      localStorage.setItem(STORAGE_KEYS.customers, JSON.stringify(customers));
    } catch {
      // Ignore storage quota errors
    }
  }, [customers]);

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
        const hasRelevantReq = (r.quotationRequests ?? []).some(
          (req) =>
            (req.assignmentMode === 'BROADCAST' && req.status === 'Waiting Sales Admin') ||
            req.assignedSalesAdminId === currentUser.id ||
            req.claimedBySalesAdminId === currentUser.id,
        );
        const hasHandledBatch = r.quotations.some((b) => b.salesAdminId === currentUser.id);
        return hasRelevantReq || hasHandledBatch;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rfqs, currentUser]);

  const selectedRfq = useMemo(
    () => rfqs.find((r) => r.id === selectedRfqId) ?? null,
    [rfqs, selectedRfqId],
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
          ? prev.map((r) => (r.id === fullRfq.id ? fullRfq : r))
          : [fullRfq, ...prev],
      );
    });
  }, []);

  const handleOpenRfqDetail = useCallback(
    (rfq: RFQ) => {
      handleEnsureRfqDetail(rfq.id, rfq);
      setSelectedRfqId(rfq.id);
    },
    [handleEnsureRfqDetail],
  );

  const handleLogin = (user: AppUser) => {
    setUsers((prev) =>
      prev.some((u) => u.id === user.id)
        ? prev.map((u) => (u.id === user.id ? { ...u, ...user } : u))
        : [...prev, user],
    );
    setCurrentUserId(user.id);
    setSelectedRfqId(null);
    setSelectedSalesAdminRequestId(null);
    setIsExportModalOpen(false);
    setSalesStatusFilter('All');
    setProductStatusFilter('All');
    if (user.role === 'SALES') {
      setSalesTab('ongoing');
    } else if (user.role === 'SALES_ADMIN') {
      setSalesAdminTab('incoming');
    } else if (user.role === 'PRODUCT_PIC') {
      setProductTab('queue');
    } else if (user.role === 'SUPER_ADMIN') {
      setSuperAdminTab('overview');
    } else {
      setExecutiveTab('overview');
    }
  };

  const handleLogout = () => {
    if (supabase) {
      void supabase.auth.signOut();
    }
    setCurrentUserId(null);
    setSelectedRfqId(null);
    setIsExportModalOpen(false);
  };

  const handleResetDemoData = () => {
    const seedRfqs = buildSeedRfqs();
    setRfqs(seedRfqs);
    setCustomers(INITIAL_CUSTOMERS);
    setNotifications(buildSeedNotifications());
    setUsers(ALL_USERS);
    setCategoryConfigs(INITIAL_PRODUCT_CATEGORIES);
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
      });
    }
  };

  const pushNotifications = (newItems: AppNotification[]) => {
    setNotifications((prev) => [...newItems, ...prev]);
  };

  const handleAddCustomer = (customer: Customer) => {
    setCustomers((prev) => [...prev, customer]);
    void upsertCustomerInDb(customer);
  };

  const handleSaveUser = (savedUser: AppUser, isNew: boolean) => {
    setUsers((prev) =>
      isNew ? [...prev, savedUser] : prev.map((u) => (u.id === savedUser.id ? savedUser : u)),
    );
    void upsertUserInDb(savedUser);
  };

  const handleSaveWebhookSettings = async (
    nextSettings: TeamsWebhookSettings,
  ): Promise<{ ok: boolean; error?: string }> => {
    setWebhookSettings(nextSettings);
    return saveWebhookSettingsInDb(nextSettings);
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
      void upsertUserInDb(nextUser);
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

  const handleCreateRfq = async (newRfq: RFQ): Promise<void> => {
    setRfqs((prev) => [newRfq, ...prev]);
    await upsertRfqAndItemsInDb(newRfq);
    setRfqDataVersion((v) => v + 1);
    await sendTeamsNotification({
      event: 'RFQ_CREATED',
      webhooks: webhookSettings,
      rfq: newRfq,
      users,
      categoryConfigs,
    });

    const recipientIds = new Set<string>();
    for (const item of newRfq.items) {
      for (const pic of getPicRecipientsForCategory(item.category, users)) {
        recipientIds.add(pic.id);
      }
    }

    const now = new Date().toISOString();
    const alerts: AppNotification[] = Array.from(recipientIds).map((uid, idx) => ({
      id: `notif-${Date.now()}-${idx}`,
      recipientUserId: uid,
      rfqId: newRfq.id,
      rfqNumber: newRfq.rfqNumber,
      title: 'New Incoming RFQ',
      message: `${newRfq.salesName} (${newRfq.salesSector}) submitted "${newRfq.title}" for ${newRfq.customerName}.`,
      createdAt: now,
      read: false,
      type: 'new_rfq',
    }));

    pushNotifications(alerts);
    setSalesTab('ongoing');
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

  const handlePicSavePricing = (rfqId: string, updatedItems: RfqItem[]) => {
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

    const nextStatus = deriveRfqStatusFromItems(
      target.status,
      stampedItems,
      target.quotations.length > 0,
      true,
      target.quotationRequests,
    );

    const updatedRfq: RFQ = {
      ...target,
      status: nextStatus,
      acceptedAt: target.acceptedAt ?? now,
      acceptedBy: target.acceptedBy ?? currentUser.name,
      acceptedByPicIds: nextAccepted,
      hasRevisionRequest: false,
      items: stampedItems,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
    void upsertRfqAndItemsInDb(updatedRfq);
    void notifyTeamsProductPriced({
      webhooks: webhookSettings,
      rfq: updatedRfq,
      picName: currentUser.name,
    });

    const isFollowUpAfterPartial =
      target.quotations.length > 0 && target.status === 'On-Going Negotiation (Partial)';

    const notifTitle = isFollowUpAfterPartial
      ? 'Remaining Item(s) Priced — Ready for Batch 2'
      : nextStatus === 'Partially Priced'
      ? 'Partially Priced — Ready for Quotation'
      : target.status === 'On-Going Negotiation'
      ? 'Revised Pricing Returned'
      : 'Pricing Ready for Quotation';

    const notifMessage = isFollowUpAfterPartial
      ? `${currentUser.name} priced remaining item(s) on ${target.rfqNumber}. You can now create an additional quotation batch.`
      : nextStatus === 'Partially Priced'
      ? `${currentUser.name} submitted COGS on ${target.rfqNumber}. Other categories are still pending—you can create a partial quotation now.`
      : `${currentUser.name} updated COGS pricing for ${target.rfqNumber} (${target.customerName}).`;

    pushNotifications([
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
    ]);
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

    const configMap = new Map(payload.itemConfigs.map((c) => [c.itemId, c]));
    const nextItems = target.items.map((item) => {
      const cfg = configMap.get(item.id);
      if (!cfg) return item;
      return {
        ...item,
        requestedMarginPercent: cfg.requestedMarginPercent,
        targetMarginAmountIdr: cfg.targetMarginAmountIdr,
        salesAdminRequestNote: cfg.salesNote,
        markupPercent: cfg.requestedMarginPercent,
        sellingPriceIdr: (item.cogsIdr || 0) + cfg.targetMarginAmountIdr,
      };
    });

    const updatedRfq: RFQ = {
      ...target,
      status: 'Waiting Sales Admin',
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
        ? users.filter((u) => u.role === 'SALES_ADMIN')
        : assignedSaUser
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
      quotationRequests: nextReqs,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === rfqId ? updatedRfq : r)));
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
    ppnIdr: number;
    totalIdr: number;
  }): { rfq: RFQ; batch: QuotationBatch } | null => {
    if (!currentUser) return null;
    const target = rfqs.find((r) => r.id === payload.rfqId);
    const targetReq = target?.quotationRequests?.find((q) => q.id === payload.requestId);
    if (!target || !targetReq) return null;

    const now = new Date().toISOString();
    const batchItems = payload.updatedItems.filter((i) => targetReq.itemIds.includes(i.id));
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
      itemIds: targetReq.itemIds,
      subtotalIdr: payload.subtotalIdr,
      shippingTotalIdr: payload.shippingTotalIdr,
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
    };

    const nextReqs = (target.quotationRequests ?? []).map((q) =>
      q.id === payload.requestId
        ? {
            ...q,
            status: 'Completed' as const,
            claimedBySalesAdminId: currentUser.id,
            claimedBySalesAdminName: currentUser.name,
            completedAt: now,
          }
        : q,
    );

    const updatedRfq: RFQ = {
      ...target,
      status: 'Quotation Ready / On-Going Negotiation',
      includeTaxPpn: payload.includeTaxPpn,
      quotationGeneratedAt: target.quotationGeneratedAt ?? now,
      quotationRequests: nextReqs,
      quotations: [...target.quotations, newBatch],
      items: payload.updatedItems,
      updatedAt: now,
    };

    setRfqs((prev) => prev.map((r) => (r.id === payload.rfqId ? updatedRfq : r)));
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
  ) => {
    const now = new Date().toISOString();

    setRfqs((prev) =>
      prev.map((r) => {
        if (r.id !== rfqId) return r;

        const nextItems = updatedItems.map((item) =>
          selectedItemIds.includes(item.id)
            ? {
                ...item,
                pricingStatus: 'Quoted' as const,
                quotedBatchNumber: quotationNumber,
              }
            : item,
        );

        const batchItems = nextItems.filter((i) => selectedItemIds.includes(i.id));
        const shippingTotalIdr = batchItems.reduce(
          (sum, i) => sum + (i.shippingCostTotalIdr || 0),
          0,
        );
        const subtotalIdr = batchItems.reduce(
          (sum, i) =>
            sum + ((i.sellingPriceIdr || 0) * i.quantity + (i.shippingCostTotalIdr || 0)),
          0,
        );
        const ppnRate = includeTaxPpn ? 11 : 0;
        const ppnIdr = includeTaxPpn ? Math.round(subtotalIdr * (ppnRate / 100)) : 0;
        const totalIdr = subtotalIdr + ppnIdr;

        const newBatch: QuotationBatch = {
          id: `quo-${Date.now()}`,
          quotationNumber,
          batchNumber,
          createdAt: now,
          includeTaxPpn,
          ppnRate,
          itemIds: selectedItemIds,
          subtotalIdr,
          shippingTotalIdr,
          ppnIdr,
          totalIdr,
          subtotal_excl_ppn: subtotalIdr,
          ppn_rate: ppnRate,
          ppn_amount: ppnIdr,
          grand_total_incl_ppn: totalIdr,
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
  ) => {
    const now = new Date().toISOString();
    setRfqs((prev) =>
      prev.map((r) => {
        if (r.id !== rfqId) return r;

        const nextQuotations = r.quotations.map((b) => {
          if (b.id !== batchId) return b;
          const batchItems = updatedItems.filter((i) => b.itemIds.includes(i.id));
          const shippingTotalIdr = batchItems.reduce(
            (sum, i) => sum + (i.shippingCostTotalIdr || 0),
            0,
          );
          const subtotalIdr = batchItems.reduce(
            (sum, i) =>
              sum + ((i.sellingPriceIdr || 0) * i.quantity + (i.shippingCostTotalIdr || 0)),
            0,
          );
          const ppnRate = includeTaxPpn ? (b.ppnRate && b.ppnRate > 0 ? b.ppnRate : 11) : 0;
          const ppnIdr = includeTaxPpn ? Math.round(subtotalIdr * (ppnRate / 100)) : 0;
          const totalIdr = subtotalIdr + ppnIdr;
          return {
            ...b,
            includeTaxPpn,
            ppnRate,
            shippingTotalIdr,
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
          quotations: nextQuotations,
          updatedAt: now,
        };
        void upsertRfqAndItemsInDb(nextRfq);
        return nextRfq;
      }),
    );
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
    const updatedRfq: RFQ = {
      ...target,
      items: updatedItems,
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
      } else {
        setSalesAdminTab('incoming');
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
    );
  }

  if (!currentUser) {
    return <LoginPage users={users} onLogin={handleLogin} />;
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
      for (const req of r.quotationRequests ?? []) {
        if (req.assignmentMode === 'BROADCAST' && req.status === 'Waiting Sales Admin') {
          broadcastWaiting += 1;
        }
        if (
          (req.assignmentMode === 'DIRECT' &&
            req.assignedSalesAdminId === currentUser.id &&
            req.status === 'Waiting Sales Admin') ||
          (req.status === 'Quotation In Progress' &&
            (req.claimedBySalesAdminId === currentUser.id ||
              req.assignedSalesAdminId === currentUser.id))
        ) {
          myIncoming += 1;
        }
      }
      for (const b of r.quotations) {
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

  const breadcrumb = isSales
    ? salesTab === 'create'
      ? 'Create RFQ'
      : salesTab === 'ongoing'
      ? 'On-Going RFQs & Quotations'
      : 'Win/Loss Dashboard & Reports'
    : isSalesAdmin
    ? salesAdminTab === 'incoming'
      ? 'Incoming Quotation Requests (Pool & Direct)'
      : 'Active Quotation Builder & Shipping Calculator'
    : isProductPic
    ? productTab === 'queue'
      ? 'Incoming & Active RFQ Queue'
      : 'Win/Loss Tracking & Reports'
    : isSuperAdmin
    ? superAdminTab === 'overview'
      ? 'Global RFQ & Performance Dashboard'
      : superAdminTab === 'users'
      ? 'Manage Users & Role Assignments'
      : superAdminTab === 'categories'
      ? 'Manage Product Categories'
      : 'Microsoft Teams Integration'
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
        onSelectSalesTab={setSalesTab}
        onSelectSalesAdminTab={setSalesAdminTab}
        onSelectProductTab={setProductTab}
        onSelectExecutiveTab={setExecutiveTab}
        onSelectSuperAdminTab={setSuperAdminTab}
        onSwitchUser={handleLogin}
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
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Welcome Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">
                {breadcrumb}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Signed in as <span className="font-medium text-slate-700">{currentUser.name}</span>{' '}
                · <span className="font-mono">{currentUser.email}</span>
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

          {/* Clickable Summary Widgets (Sales, Sales Admin & Product PIC) */}
          {(isSales || isSalesAdmin || isProductPic) && (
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
                  customers={customers}
                  existingRfqs={rfqs}
                  users={users}
                  categoryConfigs={categoryConfigs}
                  onAddCustomer={handleAddCustomer}
                  onCreateRfq={handleCreateRfq}
                />
              )}
              {salesTab === 'ongoing' && (
                <SalesRfqList
                  currentUser={currentUser}
                  rfqs={salesRfqs}
                  users={users}
                  statusFilter={salesStatusFilter}
                  dataVersion={rfqDataVersion}
                  onChangeStatusFilter={setSalesStatusFilter}
                  onSelectRfq={handleOpenRfqDetail}
                  onJumpToCreate={() => setSalesTab('create')}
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
              activeTab={salesAdminTab}
              selectedRequestId={selectedSalesAdminRequestId}
              onSelectRequestId={(reqId) => {
                setSelectedSalesAdminRequestId(reqId);
                if (reqId) {
                  const matched = rfqs.find((r) =>
                    (r.quotationRequests ?? []).some((q) => q.id === reqId),
                  );
                  if (matched) handleEnsureRfqDetail(matched.id, matched);
                }
              }}
              onChangeTab={setSalesAdminTab}
              onAcceptRequest={handleAcceptQuotationRequest}
              onPublishQuotation={handlePublishQuotationFromAdmin}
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
              onSelectRfq={handleOpenRfqDetail}
              onSaveUser={handleSaveUser}
              onSaveCategory={handleSaveCategory}
              onOpenExport={() => setIsExportModalOpen(true)}
            />
          )}
        </main>
      </div>

      {/* Role-Specific Detail Drawer / Modal */}
      {selectedRfq && isSales && (
        <SalesRfqModal
          rfq={selectedRfq}
          users={users}
          categoryConfigs={categoryConfigs}
          onClose={() => setSelectedRfqId(null)}
          onSaveEditedRfq={handleSaveEditedRfq}
          onSubmitQuotationRequest={handleSubmitQuotationRequest}
          onGenerateBatchQuotation={handleGenerateBatchQuotation}
          onUpdateExistingBatch={handleUpdateExistingBatch}
          onDropUnquotedItems={handleDropUnquotedItems}
          onSendRevisionToProduct={handleSendRevisionToProduct}
          onMarkOutcome={handleMarkOutcome}
        />
      )}

      {selectedRfq && isProductPic && (
        <ProductPricingModal
          rfq={selectedRfq}
          currentUser={currentUser}
          onClose={() => setSelectedRfqId(null)}
          onAcceptRfq={handleAcceptRfq}
          onSaveAndReturnToSales={handlePicSavePricing}
        />
      )}

      {selectedRfq && (isExecutive || isB2BHead || isSuperAdmin) && (
        <ExecutiveRfqDetailModal
          rfq={selectedRfq}
          currentUser={currentUser}
          categoryConfigs={categoryConfigs}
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
    </div>
  );
}
