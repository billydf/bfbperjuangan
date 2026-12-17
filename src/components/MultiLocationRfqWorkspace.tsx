import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Layers,
  MapPin,
  Package,
  Sparkles,
  Truck,
  UserCheck,
} from 'lucide-react';
import { INITIAL_CUSTOMERS } from '../data/seedData';
import {
  assignRfqToSalesAdmin,
  fetchMultiLocationSnapshot,
  fetchSalesAdminWorkloads,
  pickLeastLoadedSalesAdmin,
  updateProductSkuCostAndDimensions,
  updateSplitFulfillmentMethods,
} from '../lib/multiLocationRfq';
import {
  AppUser,
  Customer,
  DgLevel,
  FulfillmentMethod,
  MultiLocationRfqHeader,
  RFQ,
  RfqShipmentSplit,
  RfqSkuItem,
  SalesAdminWorkloadRow,
} from '../types/rfq';
import { formatIdr, formatNameWithInactive, isUserActive } from '../utils/formatters';
import { SalesAdminLogisticsAndMarginPanel } from './SalesAdminLogisticsAndMarginPanel';

interface MultiLocationRfqWorkspaceProps {
  currentUser: AppUser;
  users: AppUser[];
  seedRfqs?: RFQ[];
  customers?: Customer[];
}

function getWorkloadBadgeStyle(activeSkuLoad: number): {
  bg: string;
  text: string;
  label: string;
} {
  if (activeSkuLoad < 15) {
    return {
      bg: 'bg-emerald-50 border-emerald-200',
      text: 'text-emerald-800',
      label: 'Light Load',
    };
  }
  if (activeSkuLoad <= 30) {
    return {
      bg: 'bg-amber-50 border-amber-200',
      text: 'text-amber-800',
      label: 'Moderate Load',
    };
  }
  return {
    bg: 'bg-rose-50 border-rose-200',
    text: 'text-rose-800',
    label: 'Heavy Load',
  };
}

export function MultiLocationRfqWorkspace({
  currentUser,
  users,
  seedRfqs = [],
}: MultiLocationRfqWorkspaceProps) {
  const isProduct = currentUser.role === 'PRODUCT_PIC';
  const isSalesAdmin = currentUser.role === 'SALES_ADMIN';

  const [headers, setHeaders] = useState<MultiLocationRfqHeader[]>([]);
  const [skuItems, setSkuItems] = useState<RfqSkuItem[]>([]);
  const [splits, setSplits] = useState<RfqShipmentSplit[]>([]);
  const [workloads, setWorkloads] = useState<SalesAdminWorkloadRow[]>([]);
  const [selectedRfqId, setSelectedRfqId] = useState<string>('');
  const [selectedSkuId, setSelectedSkuId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Product PIC consolidated edits map (keyed by skuItemId)
  const [productDrafts, setProductDrafts] = useState<
    Record<
      string,
      {
        unit_cogs: number;
        actual_weight_kg: number;
        length_cm: number;
        width_cm: number;
        height_cm: number;
        dg_level: DgLevel;
      }
    >
  >({});

  const refreshWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [snap, wl] = await Promise.all([
        fetchMultiLocationSnapshot(seedRfqs),
        fetchSalesAdminWorkloads(users),
      ]);
      setHeaders(snap.headers);
      setSkuItems(snap.skuItems);
      setSplits(snap.splits);
      setWorkloads(wl);

      setSelectedRfqId((prev) => {
        if (prev && snap.headers.some((h) => h.id === prev)) return prev;
        return snap.headers[0]?.id ?? '';
      });
    } finally {
      setLoading(false);
    }
  }, [seedRfqs, users]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // Sync Product PIC draft inputs from consolidated skuItems
  useEffect(() => {
    const next: typeof productDrafts = {};
    for (const s of skuItems) {
      next[s.id] = {
        unit_cogs: s.unit_cogs,
        actual_weight_kg: s.actual_weight_kg,
        length_cm: s.length_cm,
        width_cm: s.width_cm,
        height_cm: s.height_cm,
        dg_level: s.dg_level,
      };
    }
    setProductDrafts(next);
  }, [skuItems]);

  // For Sales Admin, only consider RFQs that have at least one WAREHOUSE split (exclude all-DROPSHIP RFQs)
  const warehouseHeaderIds = useMemo(() => {
    const ids = new Set<string>();
    for (const sp of splits) {
      if (sp.fulfillment_method === 'WAREHOUSE') {
        ids.add(sp.rfq_id);
      }
    }
    return ids;
  }, [splits]);

  const visibleHeaders = useMemo(
    () =>
      isSalesAdmin ? headers.filter((h) => warehouseHeaderIds.has(h.id)) : headers,
    [headers, isSalesAdmin, warehouseHeaderIds],
  );

  useEffect(() => {
    setSelectedRfqId((prev) => {
      if (prev && visibleHeaders.some((h) => h.id === prev)) return prev;
      return visibleHeaders[0]?.id ?? '';
    });
  }, [visibleHeaders]);

  const activeRfq = useMemo(
    () => visibleHeaders.find((h) => h.id === selectedRfqId) ?? null,
    [visibleHeaders, selectedRfqId],
  );

  const rfqSkus = useMemo(() => {
    const base = skuItems.filter((s) => s.rfq_id === selectedRfqId);
    if (!isSalesAdmin) return base;
    return base.filter((sku) =>
      splits.some(
        (sp) => sp.rfq_sku_item_id === sku.id && sp.fulfillment_method === 'WAREHOUSE',
      ),
    );
  }, [skuItems, selectedRfqId, isSalesAdmin, splits]);

  useEffect(() => {
    setSelectedSkuId((prev) => {
      if (prev && rfqSkus.some((s) => s.id === prev)) return prev;
      return rfqSkus[0]?.id ?? '';
    });
  }, [rfqSkus]);

  const selectedSku = useMemo(
    () => rfqSkus.find((s) => s.id === selectedSkuId) ?? null,
    [rfqSkus, selectedSkuId],
  );

  const selectedSkuSplits = useMemo(
    () => splits.filter((sp) => sp.rfq_sku_item_id === selectedSkuId),
    [splits, selectedSkuId],
  );

  const handleSaveProductSku = async (skuItemId: string) => {
    const draft = productDrafts[skuItemId];
    if (!draft) return;
    await updateProductSkuCostAndDimensions({
      skuItemId,
      unit_cogs: draft.unit_cogs,
      actual_weight_kg: draft.actual_weight_kg,
      length_cm: draft.length_cm,
      width_cm: draft.width_cm,
      height_cm: draft.height_cm,
      dg_level: draft.dg_level,
    });
    setBannerMsg('Saved consolidated Unit HPP & physical dimensions.');
    await refreshWorkspace();
  };

  const handleToggleSkuSplitsFulfillment = async (
    rfqId: string,
    skuItemId: string,
    splitMethods: Record<string, FulfillmentMethod>,
    feedback: string,
  ) => {
    await updateSplitFulfillmentMethods({
      rfqId,
      skuItemId,
      splitMethods,
    });
    setBannerMsg(feedback);
    await refreshWorkspace();
  };

  const handleClaimRfq = async (rfqId: string) => {
    await assignRfqToSalesAdmin({ rfqId, salesAdminId: currentUser.id });
    setSelectedRfqId(rfqId);
    setBannerMsg(`Claimed RFQ into ${currentUser.name}'s active warehouse logistics queue.`);
    await refreshWorkspace();
  };

  const handleSmartAutoAssign = async (rfqId: string) => {
    const targetAdmin = pickLeastLoadedSalesAdmin(workloads);
    if (!targetAdmin) {
      setBannerMsg('No Sales Admin users found for auto-assignment.');
      return;
    }
    await assignRfqToSalesAdmin({ rfqId, salesAdminId: targetAdmin.sales_admin_id });
    setSelectedRfqId(rfqId);
    setBannerMsg(
      `Smart Auto-Assigned to ${targetAdmin.sales_admin_name} (lowest warehouse load: ${targetAdmin.active_sku_load} SKUs, ${targetAdmin.active_shipment_points} locations, ${targetAdmin.active_warehouse_qty} qty).`,
    );
    await refreshWorkspace();
  };

  // Unassigned vs Assigned headers for Sales Admin Shared Pool (WAREHOUSE splits only)
  const unassignedHeaders = useMemo(
    () =>
      visibleHeaders.filter(
        (h) => !h.assigned_sales_admin_id || h.cost_calc_status === 'UNASSIGNED',
      ),
    [visibleHeaders],
  );

  const assignedHeaders = useMemo(
    () =>
      visibleHeaders.filter(
        (h) => h.assigned_sales_admin_id && h.cost_calc_status !== 'UNASSIGNED',
      ),
    [visibleHeaders],
  );

  const adminNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) {
      map.set(u.id, isUserActive(u) ? u.name : `${u.name} (Inactive)`);
    }
    for (const w of workloads) map.set(w.sales_admin_id, w.sales_admin_name);
    return map;
  }, [users, workloads]);

  return (
    <div className="space-y-5">
      {/* Shared-Pool Warehouse Workload Header Bar (Visible to Sales Admin) */}
      {isSalesAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Live Sales Admin Warehouse Workload Monitor (Excludes Dropship)
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Counts Warehouse splits only · Green &lt; 15 SKUs · Amber 15–30 · Red &gt; 30
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {workloads.map((wl) => {
              const style = getWorkloadBadgeStyle(wl.active_sku_load);
              const isMe = wl.sales_admin_id === currentUser.id;
              return (
                <div
                  key={wl.sales_admin_id}
                  className={`rounded-xl border px-3.5 py-3 flex flex-col justify-between gap-2.5 ${style.bg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className={`text-sm font-bold truncate ${style.text}`}>
                        {wl.sales_admin_name} {isMe && '(You)'}
                      </div>
                      <div className="text-[11px] text-slate-600 truncate">
                        {wl.sales_admin_email}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border bg-white/80 ${style.text} border-current/20 shrink-0`}
                    >
                      {style.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-black/5 text-center tabular-nums">
                    <div className="rounded bg-white/70 px-1.5 py-1">
                      <div className="text-[10px] text-slate-500">Locations</div>
                      <div className="text-xs font-bold text-slate-900">
                        {wl.active_shipment_points}
                      </div>
                    </div>
                    <div className="rounded bg-white/70 px-1.5 py-1">
                      <div className="text-[10px] text-slate-500">Unique SKUs</div>
                      <div className="text-xs font-bold text-slate-900">{wl.active_sku_load}</div>
                    </div>
                    <div className="rounded bg-white/70 px-1.5 py-1">
                      <div className="text-[10px] text-slate-500">Total Qty</div>
                      <div className="text-xs font-bold text-slate-900">
                        {wl.active_warehouse_qty}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                    <span>{wl.active_rfq_count} Active RFQs</span>
                    <span>{wl.completed_sku_count} Completed SKUs</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {bannerMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-medium flex items-center justify-between gap-3">
          <span>{bannerMsg}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SALES ADMIN: Unassigned Shared-Pool Warehouse RFQ Queue */}
      {isSalesAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Unassigned Warehouse Freight Queue ({unassignedHeaders.length})
              </h2>
              <p className="text-xs text-slate-500">
                Only RFQs with non-dropship (Via Warehouse) locations appear here. Claim manually or Smart Auto-Assign based on lowest Warehouse location/SKU/qty load.
              </p>
            </div>
          </div>

          {unassignedHeaders.length === 0 ? (
            <div className="px-5 py-6 text-xs text-slate-500 text-center">
              All Warehouse-routed RFQs are currently claimed or completed (Dropship-only RFQs are excluded).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">RFQ Number</th>
                    <th className="py-2.5 px-4 font-semibold">Customer & Title</th>
                    <th className="py-2.5 px-4 font-semibold">Sales Rep</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Warehouse SKUs</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Warehouse Locations</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Total Qty</th>
                    <th className="py-2.5 px-4 font-semibold">Product COGS</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unassignedHeaders.map((hdr) => {
                    const hdrWarehouseSplits = splits.filter(
                      (sp) => sp.rfq_id === hdr.id && sp.fulfillment_method === 'WAREHOUSE',
                    );
                    const warehouseSkuIds = new Set(
                      hdrWarehouseSplits.map((sp) => sp.rfq_sku_item_id),
                    );
                    const hdrSkus = skuItems.filter(
                      (s) => s.rfq_id === hdr.id && warehouseSkuIds.has(s.id),
                    );
                    const totalWarehouseQty = hdrWarehouseSplits.reduce(
                      (sum, sp) => sum + (sp.split_qty || 0),
                      0,
                    );
                    const pricedSkus = hdrSkus.filter((s) => s.unit_cogs > 0).length;
                    return (
                      <tr key={hdr.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {hdr.rfq_number}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{hdr.customer_name}</div>
                          <div className="text-slate-500">{hdr.title}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {formatNameWithInactive(hdr.sales_name, users, { id: hdr.sales_id })}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold tabular-nums text-slate-900">
                          {hdrSkus.length} SKUs
                        </td>
                        <td className="py-3 px-4 text-right font-semibold tabular-nums text-blue-700">
                          {hdrWarehouseSplits.length} Locations
                        </td>
                        <td className="py-3 px-4 text-right font-semibold tabular-nums text-slate-900">
                          {totalWarehouseQty} units
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-medium tabular-nums ${
                              hdrSkus.length > 0 && pricedSkus === hdrSkus.length
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {pricedSkus}/{hdrSkus.length} Ready
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => void handleClaimRfq(hdr.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Claim RFQ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSmartAutoAssign(hdr.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                            <span>Smart Auto-Assign</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* RFQ Selector Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
          <div className="min-w-[260px] flex-1 max-w-md">
            <label
              htmlFor="multiloc-rfq-selector"
              className="block text-[11px] font-semibold text-slate-500 mb-1"
            >
              {isSalesAdmin ? 'Active Warehouse-Routed RFQ' : 'Active Multi-Location RFQ'}
            </label>
            <select
              id="multiloc-rfq-selector"
              value={selectedRfqId}
              onChange={(e) => setSelectedRfqId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {(isSalesAdmin && assignedHeaders.length > 0
                ? [...assignedHeaders, ...unassignedHeaders]
                : visibleHeaders
              ).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.rfq_number} — {h.customer_name} ({h.cost_calc_status})
                </option>
              ))}
            </select>
          </div>

          {activeRfq && (
            <div className="flex flex-wrap items-center gap-2 text-xs pt-4 sm:pt-0">
              {(() => {
                const rfqSplits = splits.filter((s) => s.rfq_id === activeRfq.id);
                const whCount = rfqSplits.filter((s) => s.fulfillment_method === 'WAREHOUSE').length;
                const dsCount = rfqSplits.length - whCount;
                return (
                  <>
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium tabular-nums">
                      {rfqSkus.length} Unique SKU{rfqSkus.length === 1 ? '' : 's'}
                    </span>
                    <span className="px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-sky-800 font-medium tabular-nums">
                      {whCount} Warehouse
                    </span>
                    {dsCount > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium tabular-nums">
                        {dsCount} Dropship (Rp 0)
                      </span>
                    )}
                  </>
                );
              })()}
              <span
                className={`px-2.5 py-1 rounded-md border font-semibold ${
                  activeRfq.cost_calc_status === 'COMPLETED'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : activeRfq.cost_calc_status === 'IN_PROGRESS'
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {activeRfq.cost_calc_status}
              </span>
              {activeRfq.assigned_sales_admin_id && (
                <>
                  <span className="text-xs text-slate-600">
                    Admin:{' '}
                    <strong className="text-slate-900">
                      {adminNameMap.get(activeRfq.assigned_sales_admin_id) ??
                        activeRfq.assigned_sales_admin_id}
                    </strong>
                  </span>
                  {(() => {
                    const assignedAdmin = users.find(
                      (u) => u.id === activeRfq.assigned_sales_admin_id,
                    );
                    const needsReassign =
                      Boolean(assignedAdmin && !isUserActive(assignedAdmin)) &&
                      activeRfq.cost_calc_status !== 'COMPLETED';
                    if (!needsReassign) return null;
                    return (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-medium bg-amber-50 text-amber-800 border-amber-300">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Needs Reassignment</span>
                        </span>
                        {isSalesAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleClaimRfq(activeRfq.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>Reassign to Me</span>
                          </button>
                        )}
                      </>
                    );
                  })()}
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* === PRODUCT PIC VIEW (1 Consolidated Row Per SKU + Per-Location Dropship Checklist) === */}
      {isProduct && activeRfq && (
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-600" />
                <span>Consolidated SKU Cost, Dimensions &amp; Dropship Checklist ({rfqSkus.length} Unique SKUs)</span>
              </h3>
              <p className="text-xs text-slate-500">
                Enter Unit HPP (COGS), weight, dimensions (L×W×H), and Dangerous Goods level ONCE per SKU. Check <strong>All Locations Dropship</strong> or toggle individual locations below to route Warehouse shipments to Sales Admin.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">SKU & Product</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Total Qty (All Cities)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Unit HPP / COGS (IDR)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Weight (kg)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">L × W × H (cm)</th>
                  <th className="py-2.5 px-3 font-semibold">DG Level</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rfqSkus.map((sku) => {
                  const draft = productDrafts[sku.id] ?? {
                    unit_cogs: sku.unit_cogs,
                    actual_weight_kg: sku.actual_weight_kg,
                    length_cm: sku.length_cm,
                    width_cm: sku.width_cm,
                    height_cm: sku.height_cm,
                    dg_level: sku.dg_level,
                  };
                  const skuSplits = splits.filter((s) => s.rfq_sku_item_id === sku.id);
                  const dropshipCount = skuSplits.filter(
                    (s) => s.fulfillment_method === 'DROPSHIP',
                  ).length;
                  const allDropship =
                    skuSplits.length > 0 && dropshipCount === skuSplits.length;

                  return (
                    <Fragment key={sku.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 min-w-[230px]">
                          <div className="font-mono text-[11px] font-semibold text-blue-700">
                            {sku.sku_code}
                          </div>
                          <div className="font-semibold text-slate-900">{sku.item_name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            Status: {sku.calc_status}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <div className="text-sm font-bold text-slate-900">{sku.total_qty} units</div>
                          <div className="text-[11px] text-slate-500">
                            across {skuSplits.length} location{skuSplits.length === 1 ? '' : 's'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            value={draft.unit_cogs}
                            onChange={(e) =>
                              setProductDrafts((prev) => ({
                                ...prev,
                                [sku.id]: {
                                  ...prev[sku.id],
                                  unit_cogs: Math.max(0, Number(e.target.value) || 0),
                                },
                              }))
                            }
                            className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="py-3 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={draft.actual_weight_kg}
                            onChange={(e) =>
                              setProductDrafts((prev) => ({
                                ...prev,
                                [sku.id]: {
                                  ...prev[sku.id],
                                  actual_weight_kg: Math.max(0, Number(e.target.value) || 0),
                                },
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1 tabular-nums">
                            <input
                              type="number"
                              min="0"
                              aria-label="Length cm"
                              value={draft.length_cm}
                              onChange={(e) =>
                                setProductDrafts((prev) => ({
                                  ...prev,
                                  [sku.id]: {
                                    ...prev[sku.id],
                                    length_cm: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-14 rounded-lg border border-slate-300 px-1.5 py-1.5 text-right text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <span>×</span>
                            <input
                              type="number"
                              min="0"
                              aria-label="Width cm"
                              value={draft.width_cm}
                              onChange={(e) =>
                                setProductDrafts((prev) => ({
                                  ...prev,
                                  [sku.id]: {
                                    ...prev[sku.id],
                                    width_cm: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-14 rounded-lg border border-slate-300 px-1.5 py-1.5 text-right text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <span>×</span>
                            <input
                              type="number"
                              min="0"
                              aria-label="Height cm"
                              value={draft.height_cm}
                              onChange={(e) =>
                                setProductDrafts((prev) => ({
                                  ...prev,
                                  [sku.id]: {
                                    ...prev[sku.id],
                                    height_cm: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-14 rounded-lg border border-slate-300 px-1.5 py-1.5 text-right text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={draft.dg_level}
                            onChange={(e) =>
                              setProductDrafts((prev) => ({
                                ...prev,
                                [sku.id]: {
                                  ...prev[sku.id],
                                  dg_level: Number(e.target.value) as DgLevel,
                                },
                              }))
                            }
                            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value={0}>0 — Non-DG</option>
                            <option value={1}>1 — Liquids &gt; 100ml</option>
                            <option value={2}>2 — Lithium / Flammable</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void handleSaveProductSku(sku.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Save SKU</span>
                          </button>
                        </td>
                      </tr>

                      {/* Per-Location Dropship Checklist Table */}
                      <tr className="bg-slate-50/70">
                        <td colSpan={7} className="px-4 py-3">
                          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                                <span>
                                  Delivery Locations ({skuSplits.length}) — Dropship vs Via Warehouse
                                </span>
                              </div>
                              {skuSplits.length > 0 && (
                                <div className="flex items-center gap-2">
                                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-900 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={allDropship}
                                      onChange={(e) => {
                                        const nextMethod: FulfillmentMethod = e.target.checked
                                          ? 'DROPSHIP'
                                          : 'WAREHOUSE';
                                        const map: Record<string, FulfillmentMethod> = {};
                                        for (const sp of skuSplits) {
                                          map[sp.id] = nextMethod;
                                        }
                                        void handleToggleSkuSplitsFulfillment(
                                          activeRfq.id,
                                          sku.id,
                                          map,
                                          nextMethod === 'DROPSHIP'
                                            ? `Marked all ${skuSplits.length} locations for ${sku.sku_code} as Dropship (Rp 0 logistics, excluded from Sales Admin).`
                                            : `Routed all ${skuSplits.length} locations for ${sku.sku_code} Via Warehouse to Sales Admin queue.`,
                                        );
                                      }}
                                      className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-600"
                                    />
                                    <span>All Locations Dropship</span>
                                  </label>
                                  <span className="text-[11px] text-slate-600 tabular-nums">
                                    {skuSplits.length - dropshipCount} Warehouse · {dropshipCount} Dropship
                                  </span>
                                </div>
                              )}
                            </div>

                            {skuSplits.length === 0 ? (
                              <div className="px-4 py-3 text-xs text-slate-500">
                                No delivery location splits found for this SKU yet.
                              </div>
                            ) : (
                              <table className="w-full text-left border-collapse text-xs">
                                <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                                  <tr>
                                    <th className="py-1.5 px-3 font-medium">City / Province</th>
                                    <th className="py-1.5 px-3 font-medium">Postal</th>
                                    <th className="py-1.5 px-3 font-medium">Delivery Address</th>
                                    <th className="py-1.5 px-3 font-medium text-right">Qty</th>
                                    <th className="py-1.5 px-3 font-medium text-right">Routing</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {skuSplits.map((sp) => {
                                    const isDs = sp.fulfillment_method === 'DROPSHIP';
                                    return (
                                      <tr key={sp.id}>
                                        <td className="py-1.5 px-3 font-medium text-slate-800">
                                          {sp.destination_city || 'Jakarta'}
                                          {sp.destination_province
                                            ? `, ${sp.destination_province}`
                                            : ''}
                                        </td>
                                        <td className="py-1.5 px-3 font-mono tabular-nums text-slate-600">
                                          {sp.postal_code || '—'}
                                        </td>
                                        <td className="py-1.5 px-3 text-slate-600">
                                          {sp.delivery_address || '—'}
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-semibold tabular-nums text-slate-900">
                                          {sp.split_qty}
                                        </td>
                                        <td className="py-1.5 px-3 text-right">
                                          <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void handleToggleSkuSplitsFulfillment(
                                                  activeRfq.id,
                                                  sku.id,
                                                  { [sp.id]: 'DROPSHIP' },
                                                  `Set ${sp.destination_city} (${sp.split_qty} units) to Dropship (Rp 0 logistics).`,
                                                )
                                              }
                                              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                                isDs
                                                  ? 'bg-emerald-600 text-white'
                                                  : 'text-slate-600 hover:text-slate-900'
                                              }`}
                                            >
                                              Dropship
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void handleToggleSkuSplitsFulfillment(
                                                  activeRfq.id,
                                                  sku.id,
                                                  { [sp.id]: 'WAREHOUSE' },
                                                  `Queued ${sp.destination_city} (${sp.split_qty} units) Via Warehouse to Sales Admin.`,
                                                )
                                              }
                                              className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                                !isDs
                                                  ? 'bg-sky-600 text-white'
                                                  : 'text-slate-600 hover:text-slate-900'
                                              }`}
                                            >
                                              Via Warehouse
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
                {rfqSkus.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No SKUs in this RFQ yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* === SALES ADMIN SKU SELECTOR & LOGISTICS / MARGIN PANEL === */}
      {isSalesAdmin && activeRfq && (
        <div className="space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>
                  Select Warehouse-Routed SKU in {activeRfq.rfq_number} ({rfqSkus.length} SKUs)
                </span>
              </h3>
              {(!activeRfq.assigned_sales_admin_id ||
                activeRfq.cost_calc_status === 'UNASSIGNED') && (
                <button
                  type="button"
                  onClick={() => void handleClaimRfq(activeRfq.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Claim This RFQ</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {rfqSkus.map((sku) => {
                const isSelected = sku.id === selectedSkuId;
                const skuSplits = splits.filter((s) => s.rfq_sku_item_id === sku.id);
                const whSplits = skuSplits.filter((s) => s.fulfillment_method === 'WAREHOUSE');
                const whQty = whSplits.reduce((sum, s) => sum + (s.split_qty || 0), 0);
                return (
                  <button
                    key={sku.id}
                    type="button"
                    onClick={() => setSelectedSkuId(sku.id)}
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-blue-700">
                        {sku.sku_code}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                          sku.calc_status === 'DONE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {sku.calc_status}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 truncate mt-1">
                      {sku.item_name}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between tabular-nums">
                      <span>
                        {whQty} Warehouse qty · {whSplits.length} loc
                      </span>
                      <span>HPP: {sku.unit_cogs > 0 ? formatIdr(sku.unit_cogs) : 'Pending'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {selectedSku && (
            <SalesAdminLogisticsAndMarginPanel
              skuItem={selectedSku}
              splits={selectedSkuSplits}
              onSaved={() => void refreshWorkspace()}
            />
          )}
        </div>
      )}

      {isSalesAdmin && !activeRfq && !loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          No Warehouse-routed RFQs pending freight calculation. Any RFQs marked 100% Dropship are excluded automatically.
        </div>
      )}

      {loading && headers.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Loading multi-location RFQ workspace...
        </div>
      )}
    </div>
  );
}

void INITIAL_CUSTOMERS;
void Truck;

