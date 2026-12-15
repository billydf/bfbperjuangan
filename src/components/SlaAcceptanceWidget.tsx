import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  Timer,
  Users,
} from 'lucide-react';
import { useClientPagination } from '../hooks/usePaginatedRfqs';
import { AppUser, RFQ, RfqItem } from '../types/rfq';
import {
  formatSlaBufferJm,
  formatSlaDurationJmd,
  formatSlaTimestamp,
  isTimestampInSlaPeriod,
  SLA_LIMIT_MS,
  SlaPeriodFilter,
} from '../utils/formatters';
import { StatusBadge } from './StatusBadge';
import { TablePagination } from './TablePagination';

interface SlaAcceptanceWidgetProps {
  currentUser: AppUser;
  rfqs: RFQ[];
  users: AppUser[];
  onSelectRfq?: (rfq: RFQ) => void;
  compactForQueue?: boolean;
}

type ScopeFilter = 'ALL' | 'MY_TEAM';
type SortMode = 'FASTEST' | 'BOTTLENECK';

interface SlaSessionMeta {
  sessionNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  shortLabel: string;
  badgeClass: string;
  barClass: string;
  isOverdue: boolean;
}

function getSlaSessionMetaFromMs(durationMs: number): SlaSessionMeta {
  const hours = Math.max(0, durationMs) / (60 * 60 * 1000);
  if (hours < 4) {
    return {
      sessionNumber: 1,
      label: 'Session 1: 0-4h',
      shortLabel: 'Session 1 (0-4h)',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      barClass: 'bg-emerald-500',
      isOverdue: false,
    };
  }
  if (hours < 8) {
    return {
      sessionNumber: 2,
      label: 'Session 2: 4-8h',
      shortLabel: 'Session 2 (4-8h)',
      badgeClass: 'bg-teal-100 text-teal-800 border-teal-300',
      barClass: 'bg-teal-500',
      isOverdue: false,
    };
  }
  if (hours < 12) {
    return {
      sessionNumber: 3,
      label: 'Session 3: 8-12h',
      shortLabel: 'Session 3 (8-12h)',
      badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
      barClass: 'bg-blue-500',
      isOverdue: false,
    };
  }
  if (hours < 16) {
    return {
      sessionNumber: 4,
      label: 'Session 4: 12-16h',
      shortLabel: 'Session 4 (12-16h)',
      badgeClass: 'bg-yellow-100 text-yellow-800 border-yellow-300',
      barClass: 'bg-yellow-500',
      isOverdue: false,
    };
  }
  if (hours < 20) {
    return {
      sessionNumber: 5,
      label: 'Session 5: 16-20h',
      shortLabel: 'Session 5 (16-20h)',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
      barClass: 'bg-amber-500',
      isOverdue: false,
    };
  }
  if (hours < 24) {
    return {
      sessionNumber: 6,
      label: 'Session 6: 20-24h',
      shortLabel: 'Session 6 (20-24h)',
      badgeClass: 'bg-orange-100 text-orange-800 border-orange-300',
      barClass: 'bg-orange-500',
      isOverdue: false,
    };
  }
  return {
    sessionNumber: 7,
    label: 'Overdue >24h',
    shortLabel: 'Overdue (>24h)',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
    barClass: 'bg-red-500',
    isOverdue: true,
  };
}

interface PicRfqSlaEntry {
  rfq: RFQ;
  state: 'ACCEPTED' | 'PENDING';
  createdAt: string;
  acceptedAt?: string;
  durationMs: number;
  isOverdue: boolean;
  session: SlaSessionMeta;
  itemTitles: string[];
}

interface PicSlaSummary {
  pic: AppUser;
  managerName: string;
  departmentLabel: string;
  acceptedCount: number;
  pendingCount: number;
  pendingOverdueCount: number;
  avgResponseMs: number | null;
  fastestResponseMs: number | null;
  onTimeAcceptedCount: number;
  overdueAcceptedCount: number;
  overdueTotalCount: number;
  complianceRate: number | null;
  avgSession: SlaSessionMeta | null;
  entries: PicRfqSlaEntry[];
}

function isItemAssignedToPic(item: RfqItem, pic: AppUser): boolean {
  if (item.assignedPicId === pic.id) return true;
  if (item.assignedPicIds?.includes(pic.id)) return true;
  return (pic.assignedCategories ?? []).includes(item.category);
}

const PERIOD_OPTIONS: Array<{ value: SlaPeriodFilter; label: string }> = [
  { value: 'TODAY', label: 'Today' },
  { value: 'LAST_7_DAYS', label: 'Last 7 Days' },
  { value: 'THIS_MONTH', label: 'This Month' },
  { value: 'ALL_TIME', label: 'All Time' },
];

export function SlaAcceptanceWidget({
  currentUser,
  rfqs,
  users,
  onSelectRfq,
  compactForQueue = false,
}: SlaAcceptanceWidgetProps) {
  const isProductPic = currentUser.role === 'PRODUCT_PIC';
  const isProductManager = currentUser.role === 'PRODUCT_MANAGER';

  const [periodFilter, setPeriodFilter] = useState<SlaPeriodFilter>('ALL_TIME');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>(() =>
    isProductManager ? 'MY_TEAM' : 'ALL',
  );
  const [sortMode, setSortMode] = useState<SortMode>('FASTEST');
  const [expandedPicId, setExpandedPicId] = useState<string | null>(null);
  const [showPersonalDetailList, setShowPersonalDetailList] = useState<boolean>(!compactForQueue);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const productPics = useMemo(
    () => users.filter((u) => u.role === 'PRODUCT_PIC'),
    [users],
  );

  // Determine which Product PICs belong to "My Direct Team"
  const isPicInMyDirectTeam = useMemo(() => {
    const directSubordinateIds = new Set(
      users.filter((u) => u.managerId === currentUser.id).map((u) => u.id),
    );
    const currentGroups = new Set<string>(
      currentUser.productGroups ?? (currentUser.productGroup ? [currentUser.productGroup] : []),
    );
    const currentDept = currentUser.department?.trim().toLowerCase();

    return (pic: AppUser): boolean => {
      if (pic.managerId === currentUser.id) return true;
      if (pic.managerId && directSubordinateIds.has(pic.managerId)) return true;
      if (currentDept && pic.department && pic.department.trim().toLowerCase() === currentDept) {
        return true;
      }
      if (pic.productGroup && currentGroups.has(pic.productGroup)) {
        return true;
      }
      return false;
    };
  }, [users, currentUser]);

  const scopedPics = useMemo(() => {
    if (isProductPic) {
      const self = productPics.find((p) => p.id === currentUser.id) ?? currentUser;
      return [self];
    }
    if (scopeFilter === 'MY_TEAM') {
      return productPics.filter(isPicInMyDirectTeam);
    }
    return productPics;
  }, [isProductPic, productPics, currentUser, scopeFilter, isPicInMyDirectTeam]);

  const periodRfqs = useMemo(
    () => rfqs.filter((rfq) => isTimestampInSlaPeriod(rfq.createdAt, periodFilter)),
    [rfqs, periodFilter],
  );

  // Build per-PIC SLA summaries purely client-side from in-memory props
  const picSummaries = useMemo<PicSlaSummary[]>(() => {
    return scopedPics.map((pic) => {
      const entries: PicRfqSlaEntry[] = [];
      const responseTimes: number[] = [];
      let onTimeAcceptedCount = 0;
      let overdueAcceptedCount = 0;
      let pendingCount = 0;
      let pendingOverdueCount = 0;

      for (const rfq of periodRfqs) {
        const assignedItems = rfq.items.filter((item) => isItemAssignedToPic(item, pic));
        if (assignedItems.length === 0) continue;

        const createdMs = new Date(rfq.createdAt).getTime();
        if (Number.isNaN(createdMs)) continue;

        // Item-level acceptedAt first; fallback to rfq.acceptedAt if item-level is null
        const itemAcceptedTimes = assignedItems
          .map((i) => i.acceptedAt)
          .filter((t): t is string => Boolean(t && !Number.isNaN(new Date(t).getTime())))
          .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

        const picAcceptedAtRfqLevel =
          Boolean(rfq.acceptedAt && !Number.isNaN(new Date(rfq.acceptedAt).getTime())) &&
          ((rfq.acceptedByPicIds ?? []).includes(pic.id) ||
            rfq.acceptedBy === pic.name ||
            rfq.status !== 'Submitted');

        const effectiveAcceptedAt =
          itemAcceptedTimes[0] ?? (picAcceptedAtRfqLevel ? rfq.acceptedAt : undefined);

        const hasUnacceptedPendingItems = assignedItems.some(
          (i) => !i.acceptedAt && i.pricingStatus === 'Pending Pricing',
        );

        const isClosed = rfq.status === 'Win' || rfq.status === 'Loss';

        if (effectiveAcceptedAt && (!hasUnacceptedPendingItems || itemAcceptedTimes.length > 0)) {
          const acceptedMs = new Date(effectiveAcceptedAt).getTime();
          const responseMs = Math.max(0, acceptedMs - createdMs);
          const session = getSlaSessionMetaFromMs(responseMs);
          const isOverdue = responseMs >= SLA_LIMIT_MS;

          responseTimes.push(responseMs);
          if (isOverdue) {
            overdueAcceptedCount += 1;
          } else {
            onTimeAcceptedCount += 1;
          }

          entries.push({
            rfq,
            state: 'ACCEPTED',
            createdAt: rfq.createdAt,
            acceptedAt: effectiveAcceptedAt,
            durationMs: responseMs,
            isOverdue,
            session,
            itemTitles: assignedItems.map((i) => `${i.category}: ${i.title}`),
          });
        } else if (!isClosed && hasUnacceptedPendingItems) {
          const elapsedMs = Math.max(0, nowMs - createdMs);
          const session = getSlaSessionMetaFromMs(elapsedMs);
          const isOverdue = elapsedMs >= SLA_LIMIT_MS;

          pendingCount += 1;
          if (isOverdue) {
            pendingOverdueCount += 1;
          }

          entries.push({
            rfq,
            state: 'PENDING',
            createdAt: rfq.createdAt,
            durationMs: elapsedMs,
            isOverdue,
            session,
            itemTitles: assignedItems.map((i) => `${i.category}: ${i.title}`),
          });
        }
      }

      entries.sort((a, b) => {
        if (a.state !== b.state) return a.state === 'PENDING' ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });

      const acceptedCount = responseTimes.length;
      const avgResponseMs =
        acceptedCount > 0
          ? Math.round(responseTimes.reduce((sum, ms) => sum + ms, 0) / acceptedCount)
          : null;
      const fastestResponseMs = acceptedCount > 0 ? Math.min(...responseTimes) : null;
      const complianceRate =
        acceptedCount > 0
          ? Math.round((onTimeAcceptedCount / acceptedCount) * 1000) / 10
          : null;
      const avgSession = avgResponseMs !== null ? getSlaSessionMetaFromMs(avgResponseMs) : null;

      const managerUser = pic.managerId ? usersById.get(pic.managerId) : undefined;
      const departmentLabel = pic.department || pic.productGroup || 'Product Division';

      return {
        pic,
        managerName: managerUser ? managerUser.name : 'Unassigned Manager',
        departmentLabel,
        acceptedCount,
        pendingCount,
        pendingOverdueCount,
        avgResponseMs,
        fastestResponseMs,
        onTimeAcceptedCount,
        overdueAcceptedCount,
        overdueTotalCount: overdueAcceptedCount + pendingOverdueCount,
        complianceRate,
        avgSession,
        entries,
      };
    });
  }, [scopedPics, periodRfqs, nowMs, usersById]);

  const totalPendingGlobal = useMemo(
    () => picSummaries.reduce((sum, s) => sum + s.pendingCount, 0),
    [picSummaries],
  );

  // Tick every second only when there are pending items waiting for acceptance
  useEffect(() => {
    if (totalPendingGlobal === 0) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [totalPendingGlobal]);

  // Top KPI Aggregate Stats across scoped PICs
  const aggregateKpis = useMemo(() => {
    const allAcceptedEntries = picSummaries.flatMap((s) =>
      s.entries.filter((e) => e.state === 'ACCEPTED'),
    );
    const totalAccepted = allAcceptedEntries.length;
    const avgMs =
      totalAccepted > 0
        ? Math.round(
            allAcceptedEntries.reduce((sum, e) => sum + e.durationMs, 0) / totalAccepted,
          )
        : null;
    const onTimeCount = allAcceptedEntries.filter((e) => !e.isOverdue).length;
    const complianceRate =
      totalAccepted > 0 ? Math.round((onTimeCount / totalAccepted) * 1000) / 10 : null;

    let fastestEntry: { durationMs: number; picName: string; rfqNumber: string } | null = null;
    for (const s of picSummaries) {
      for (const e of s.entries) {
        if (e.state !== 'ACCEPTED') continue;
        if (!fastestEntry || e.durationMs < fastestEntry.durationMs) {
          fastestEntry = {
            durationMs: e.durationMs,
            picName: s.pic.name,
            rfqNumber: e.rfq.rfqNumber,
          };
        }
      }
    }

    const totalPending = picSummaries.reduce((sum, s) => sum + s.pendingCount, 0);
    const totalPendingOverdue = picSummaries.reduce((sum, s) => sum + s.pendingOverdueCount, 0);
    const avgSession = avgMs !== null ? getSlaSessionMetaFromMs(avgMs) : null;

    return {
      totalAccepted,
      onTimeCount,
      avgMs,
      avgSession,
      complianceRate,
      fastestEntry,
      totalPending,
      totalPendingOverdue,
    };
  }, [picSummaries]);

  // Sorted leaderboard rows for Management view
  const sortedPicSummaries = useMemo(() => {
    const copy = [...picSummaries];
    if (sortMode === 'BOTTLENECK') {
      copy.sort((a, b) => {
        if (b.pendingOverdueCount !== a.pendingOverdueCount) {
          return b.pendingOverdueCount - a.pendingOverdueCount;
        }
        if (b.pendingCount !== a.pendingCount) {
          return b.pendingCount - a.pendingCount;
        }
        if (b.overdueTotalCount !== a.overdueTotalCount) {
          return b.overdueTotalCount - a.overdueTotalCount;
        }
        return (b.avgResponseMs ?? -1) - (a.avgResponseMs ?? -1);
      });
      return copy;
    }

    // Default: Fastest Avg SLA Response Time (PICs with data first, then no-data PICs alphabetically)
    copy.sort((a, b) => {
      if (a.avgResponseMs !== null && b.avgResponseMs !== null) {
        if (a.avgResponseMs !== b.avgResponseMs) return a.avgResponseMs - b.avgResponseMs;
        return b.acceptedCount - a.acceptedCount;
      }
      if (a.avgResponseMs !== null) return -1;
      if (b.avgResponseMs !== null) return 1;
      if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
      return a.pic.name.localeCompare(b.pic.name);
    });
    return copy;
  }, [picSummaries, sortMode]);

  const personalSummary = picSummaries[0];

  const bufferInfo = useMemo(() => {
    if (aggregateKpis.avgMs === null) return null;
    if (aggregateKpis.avgMs < SLA_LIMIT_MS) {
      const remaining = SLA_LIMIT_MS - aggregateKpis.avgMs;
      return {
        isOverdue: false,
        text: `${formatSlaBufferJm(remaining)} buffer under 24h target`,
      };
    }
    const over = aggregateKpis.avgMs - SLA_LIMIT_MS;
    return {
      isOverdue: true,
      text: `Overdue +${formatSlaBufferJm(over)} above 24h target`,
    };
  }, [aggregateKpis.avgMs]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Widget Header & Filter Bar */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-slate-50/60">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <Timer className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800">
              {isProductPic
                ? 'My SLA Acceptance Counter & Response Time'
                : 'Product Team SLA Leaderboard & Subordinates Overview'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Measures Product PIC RFQ acceptance speed (accepted time vs. created time) against the 24-hour / 6-session SLA target.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Filter (Managers, VPs, B2B Head, Super Admin) */}
          {!isProductPic && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setScopeFilter('ALL')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  scopeFilter === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>All Product PICs</span>
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('MY_TEAM')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  scopeFilter === 'MY_TEAM'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>My Direct Team</span>
              </button>
            </div>
          )}

          {/* Period Filter */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPeriodFilter(opt.value)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  periodFilter === opt.value
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top 4-Card SLA KPI Grid */}
      <div className="p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Average SLA Response Time */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              {isProductPic ? 'My Average Response Time' : 'Team Average Response Time'}
            </span>
            <Clock className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-2xl font-mono font-bold text-slate-900 tabular-nums">
              {aggregateKpis.avgMs !== null
                ? formatSlaDurationJmd(aggregateKpis.avgMs)
                : '00j 00m 00d'}
            </span>
            {aggregateKpis.avgSession ? (
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium ${aggregateKpis.avgSession.badgeClass}`}
              >
                {aggregateKpis.avgSession.label}
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                No Accepted RFQs
              </span>
            )}
          </div>
          <div
            className={`text-xs font-medium ${
              bufferInfo
                ? bufferInfo.isOverdue
                  ? 'text-red-700'
                  : 'text-emerald-700'
                : 'text-slate-400'
            }`}
          >
            {bufferInfo
              ? bufferInfo.text
              : `${aggregateKpis.totalAccepted} accepted RFQ(s) in selected period`}
          </div>
        </div>

        {/* Card 2: 24h SLA Compliance Rate */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">24h SLA Compliance Rate</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {aggregateKpis.complianceRate !== null
                ? `${aggregateKpis.complianceRate.toFixed(1)}%`
                : '—'}
            </span>
            <span className="text-xs font-medium text-emerald-700">
              {aggregateKpis.complianceRate !== null ? 'On-Time' : 'No Data'}
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  (aggregateKpis.complianceRate ?? 0) >= 85
                    ? 'bg-emerald-500'
                    : (aggregateKpis.complianceRate ?? 0) >= 60
                    ? 'bg-amber-500'
                    : 'bg-red-500'
                }`}
                style={{ width: `${aggregateKpis.complianceRate ?? 0}%` }}
              />
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {aggregateKpis.onTimeCount} of {aggregateKpis.totalAccepted} accepted within 24h
            </div>
          </div>
        </div>

        {/* Card 3: Fastest / Best Response Time */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Fastest / Best Response</span>
            <Award className="w-4 h-4 text-teal-600 shrink-0" />
          </div>
          <div className="text-2xl font-mono font-bold text-teal-700 tabular-nums">
            {aggregateKpis.fastestEntry
              ? formatSlaDurationJmd(aggregateKpis.fastestEntry.durationMs)
              : '—'}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {aggregateKpis.fastestEntry
              ? isProductPic
                ? `Best record on ${aggregateKpis.fastestEntry.rfqNumber}`
                : `${aggregateKpis.fastestEntry.picName} · ${aggregateKpis.fastestEntry.rfqNumber}`
              : 'Waiting for accepted RFQs'}
          </div>
        </div>

        {/* Card 4: Pending Acceptance Now */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-2 min-w-0 ${
            aggregateKpis.totalPendingOverdue > 0
              ? 'border-red-300 bg-red-50/60'
              : aggregateKpis.totalPending > 0
              ? 'border-amber-200 bg-amber-50/40'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-xs font-medium ${
                aggregateKpis.totalPendingOverdue > 0 ? 'text-red-800' : 'text-slate-500'
              }`}
            >
              Pending Acceptance Now
            </span>
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                aggregateKpis.totalPendingOverdue > 0
                  ? 'text-red-600'
                  : aggregateKpis.totalPending > 0
                  ? 'text-amber-600'
                  : 'text-slate-400'
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span
              className={`text-2xl font-bold tabular-nums ${
                aggregateKpis.totalPendingOverdue > 0
                  ? 'text-red-700'
                  : aggregateKpis.totalPending > 0
                  ? 'text-amber-800'
                  : 'text-slate-900'
              }`}
            >
              {aggregateKpis.totalPending}
            </span>
            <span className="text-xs text-slate-600">
              unaccepted RFQ{aggregateKpis.totalPending === 1 ? '' : 's'}
            </span>
          </div>
          <div
            className={`text-xs font-medium ${
              aggregateKpis.totalPendingOverdue > 0
                ? 'text-red-700'
                : aggregateKpis.totalPending > 0
                ? 'text-amber-700'
                : 'text-slate-500'
            }`}
          >
            {aggregateKpis.totalPendingOverdue > 0
              ? `${aggregateKpis.totalPendingOverdue} currently overdue (>24h)!`
              : aggregateKpis.totalPending > 0
              ? 'All pending RFQs still inside 24h SLA window'
              : 'All assigned RFQs accepted'}
          </div>
        </div>
      </div>

      {/* Product PIC Personal Breakdown Drawer (Toggleable on Queue, Expanded on Reports) */}
      {isProductPic && personalSummary && (
        <div className="border-t border-slate-200">
          <div className="px-6 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600">
              Personal SLA Ledger:{' '}
              <span className="font-semibold text-slate-900">
                {personalSummary.acceptedCount} Accepted
              </span>{' '}
              ·{' '}
              <span className="font-semibold text-amber-700">
                {personalSummary.pendingCount} Pending
              </span>
              {personalSummary.overdueTotalCount > 0 && (
                <>
                  {' '}
                  ·{' '}
                  <span className="font-semibold text-red-700">
                    {personalSummary.overdueTotalCount} Overdue (&gt;24h)
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowPersonalDetailList((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              {showPersonalDetailList ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Hide My RFQ Response Log</span>
                </>
              ) : (
                <>
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>Show My RFQ Response Log ({personalSummary.entries.length})</span>
                </>
              )}
            </button>
          </div>

          {showPersonalDetailList && (
            <PicEntriesTable entries={personalSummary.entries} onSelectRfq={onSelectRfq} />
          )}
        </div>
      )}

      {/* Management Team Leaderboard Table (Manager, VP Product, B2B Head, Super Admin) */}
      {!isProductPic && (
        <SlaLeaderboardSection
          sortedPicSummaries={sortedPicSummaries}
          scopeFilter={scopeFilter}
          setScopeFilter={setScopeFilter}
          periodFilter={periodFilter}
          sortMode={sortMode}
          setSortMode={setSortMode}
          currentUser={currentUser}
          expandedPicId={expandedPicId}
          setExpandedPicId={setExpandedPicId}
          onSelectRfq={onSelectRfq}
        />
      )}
    </section>
  );
}

function SlaLeaderboardSection({
  sortedPicSummaries,
  scopeFilter,
  setScopeFilter,
  periodFilter,
  sortMode,
  setSortMode,
  currentUser,
  expandedPicId,
  setExpandedPicId,
  onSelectRfq,
}: {
  sortedPicSummaries: PicSlaSummary[];
  scopeFilter: ScopeFilter;
  setScopeFilter: (val: ScopeFilter) => void;
  periodFilter: SlaPeriodFilter;
  sortMode: SortMode;
  setSortMode: (val: SortMode) => void;
  currentUser: AppUser;
  expandedPicId: string | null;
  setExpandedPicId: (updater: (prev: string | null) => string | null) => void;
  onSelectRfq?: (rfq: RFQ) => void;
}) {
  const leaderboardRef = useRef<HTMLDivElement>(null);
  const leaderboardPagination = useClientPagination(
    sortedPicSummaries,
    [scopeFilter, periodFilter, sortMode],
    20,
  );

  return (
        <div ref={leaderboardRef} className="border-t border-slate-200 scroll-mt-4">
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              Showing{' '}
              <span className="font-semibold text-slate-900">
                {sortedPicSummaries.length} Product PIC{sortedPicSummaries.length === 1 ? '' : 's'}
              </span>{' '}
              ({scopeFilter === 'MY_TEAM' ? 'My Direct Team' : 'All Divisions'}). Click any row to inspect individual accepted &amp; pending RFQs.
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">Sort by:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setSortMode('FASTEST')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    sortMode === 'FASTEST'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Fastest Avg SLA
                </button>
                <button
                  type="button"
                  onClick={() => setSortMode('BOTTLENECK')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    sortMode === 'BOTTLENECK'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Most Pending / Overdue
                </button>
              </div>
            </div>
          </div>

          {sortedPicSummaries.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                No direct Product PIC subordinates found for {currentUser.name}.
              </p>
              <p className="text-xs text-slate-500">
                Assign subordinates via Super Admin &rarr; Manage Users or switch scope to All Product PICs.
              </p>
              {scopeFilter === 'MY_TEAM' && (
                <button
                  type="button"
                  onClick={() => setScopeFilter('ALL')}
                  className="mt-1 inline-flex items-center px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  View All Product PICs
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-4">Product PIC Name &amp; Dept / Manager</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Accepted</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Pending</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Avg SLA Response Time</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Avg Session Badge</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">On-Time Rate (%)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Overdue Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                  {leaderboardPagination.paginatedItems.map((row) => {
                    const isExpanded = expandedPicId === row.pic.id;
                    return (
                      <Fragment key={row.pic.id}>
                        <tr
                          onClick={() =>
                            setExpandedPicId((prev) => (prev === row.pic.id ? null : row.pic.id))
                          }
                          className={`cursor-pointer transition-colors ${
                            isExpanded ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-start gap-2 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900">{row.pic.name}</div>
                                <div className="text-xs text-slate-500">
                                  {row.departmentLabel} · Reports to:{' '}
                                  <span className="font-medium text-slate-700">{row.managerName}</span>
                                </div>
                                <div className="text-xs text-slate-400 mt-0.5">
                                  {(row.pic.assignedCategories ?? []).join(' · ') || 'No Categories'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                            {row.acceptedCount}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {row.pendingCount > 0 ? (
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium ${
                                  row.pendingOverdueCount > 0
                                    ? 'bg-red-100 text-red-800 border-red-300'
                                    : 'bg-amber-100 text-amber-800 border-amber-300'
                                }`}
                              >
                                {row.pendingCount}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                            {row.avgResponseMs !== null
                              ? formatSlaDurationJmd(row.avgResponseMs)
                              : '—'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {row.avgSession ? (
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium ${row.avgSession.badgeClass}`}
                              >
                                {row.avgSession.label}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">No Accepted RFQs</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {row.complianceRate !== null ? (
                              <span
                                className={`font-semibold ${
                                  row.complianceRate >= 85
                                    ? 'text-emerald-700'
                                    : row.complianceRate >= 60
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                                }`}
                              >
                                {row.complianceRate.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {row.overdueTotalCount > 0 ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-red-300 bg-red-100 text-red-800 text-xs font-medium">
                                {row.overdueTotalCount}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={7} className="p-0">
                              <div className="px-6 py-4 border-t border-slate-200 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-800">
                                    {row.pic.name} — Accepted &amp; Pending RFQs ({row.entries.length})
                                  </span>
                                  {row.fastestResponseMs !== null && (
                                    <span className="text-xs text-teal-700 font-medium tabular-nums">
                                      Fastest:{' '}
                                      <span className="font-mono font-semibold tabular-nums">
                                        {formatSlaDurationJmd(row.fastestResponseMs)}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <PicEntriesTable entries={row.entries} onSelectRfq={onSelectRfq} />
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
          )}

          {sortedPicSummaries.length > 0 && (
            <TablePagination
              currentPage={leaderboardPagination.currentPage}
              pageSize={leaderboardPagination.pageSize}
              totalItems={leaderboardPagination.totalItems}
              onPageChange={leaderboardPagination.setCurrentPage}
              onPageSizeChange={leaderboardPagination.setPageSize}
              itemLabel="Product PICs"
              scrollTargetRef={leaderboardRef}
            />
          )}
        </div>
  );
}

function PicEntriesTable({
  entries,
  onSelectRfq,
}: {
  entries: PicRfqSlaEntry[];
  onSelectRfq?: (rfq: RFQ) => void;
}) {
  const entriesContainerRef = useRef<HTMLDivElement>(null);
  const entriesPagination = useClientPagination(entries, [entries.length], 20);

  if (entries.length === 0) {
    return (
      <div className="px-4 py-6 text-center text-xs text-slate-500 bg-white border border-slate-200 rounded-lg">
        No accepted or pending RFQs found in the selected time period.
      </div>
    );
  }

  return (
    <div
      ref={entriesContainerRef}
      className="bg-white border border-slate-200 rounded-lg overflow-hidden scroll-mt-4"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-2 px-3 whitespace-nowrap">RFQ Number</th>
              <th className="py-2 px-3">Customer &amp; Assigned Items</th>
              <th className="py-2 px-3 whitespace-nowrap">Created At</th>
              <th className="py-2 px-3 whitespace-nowrap">Accepted At</th>
              <th className="py-2 px-3 whitespace-nowrap">Response / Elapsed</th>
              <th className="py-2 px-3 whitespace-nowrap">Session</th>
              <th className="py-2 px-3 whitespace-nowrap">RFQ Status</th>
              {onSelectRfq && <th className="py-2 px-3 text-right whitespace-nowrap">Inspect</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
            {entriesPagination.paginatedItems.map((entry) => (
            <tr
              key={entry.rfq.id}
              onClick={onSelectRfq ? () => onSelectRfq(entry.rfq) : undefined}
              className={
                onSelectRfq
                  ? 'hover:bg-slate-50 cursor-pointer transition-colors'
                  : 'hover:bg-slate-50'
              }
            >
              <td className="py-2.5 px-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                {entry.rfq.rfqNumber}
              </td>
              <td className="py-2.5 px-3">
                <div className="font-medium text-slate-900">{entry.rfq.customerName}</div>
                <div className="text-xs text-slate-500 line-clamp-1">
                  {entry.itemTitles.join(' · ')}
                </div>
              </td>
              <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                {formatSlaTimestamp(entry.createdAt, true)}
              </td>
              <td className="py-2.5 px-3 text-xs whitespace-nowrap tabular-nums">
                {entry.state === 'ACCEPTED' && entry.acceptedAt ? (
                  <span className="text-slate-700">{formatSlaTimestamp(entry.acceptedAt, true)}</span>
                ) : (
                  <span className="font-medium text-amber-700">Pending Acceptance</span>
                )}
              </td>
              <td className="py-2.5 px-3 font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                <span className={entry.isOverdue ? 'text-red-700' : 'text-slate-900'}>
                  {formatSlaDurationJmd(entry.durationMs)}
                </span>
              </td>
              <td className="py-2.5 px-3 whitespace-nowrap">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium ${entry.session.badgeClass}`}
                >
                  {entry.session.label}
                </span>
              </td>
              <td className="py-2.5 px-3 whitespace-nowrap">
                <StatusBadge
                  status={entry.rfq.status}
                  hasRevisionRequest={entry.rfq.hasRevisionRequest}
                />
              </td>
              {onSelectRfq && (
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectRfq(entry.rfq);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>View</span>
                  </button>
                </td>
              )}
            </tr>
          ))}
          </tbody>
        </table>
      </div>
      <TablePagination
        currentPage={entriesPagination.currentPage}
        pageSize={entriesPagination.pageSize}
        totalItems={entriesPagination.totalItems}
        onPageChange={entriesPagination.setCurrentPage}
        onPageSizeChange={entriesPagination.setPageSize}
        itemLabel="RFQs"
        scrollTargetRef={entriesContainerRef}
      />
    </div>
  );
}
