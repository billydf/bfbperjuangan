import { useEffect, useState } from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { RFQ, RfqItem } from '../types/rfq';
import { formatSlaTimestamp, getSlaSessionInfo } from '../utils/formatters';

interface RfqSlaBadgeProps {
  createdAt: string;
  acceptedAt?: string | null;
  acceptedBy?: string | null;
  nowMs?: number;
  waitingLabel?: string;
  compact?: boolean;
}

export function RfqSlaBadge({
  createdAt,
  acceptedAt,
  acceptedBy,
  nowMs: externalNowMs,
  waitingLabel = 'Waiting Accept...',
  compact = false,
}: RfqSlaBadgeProps) {
  const [internalNowMs, setInternalNowMs] = useState(() => Date.now());
  const isAccepted = Boolean(acceptedAt && !Number.isNaN(new Date(acceptedAt).getTime()));
  const shouldSelfTick = externalNowMs === undefined && !isAccepted;

  useEffect(() => {
    if (!shouldSelfTick) return;
    setInternalNowMs(Date.now());
    const timer = setInterval(() => {
      setInternalNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [shouldSelfTick]);

  const effectiveNow = externalNowMs ?? internalNowMs;
  const info = getSlaSessionInfo(createdAt, acceptedAt, effectiveNow);

  return (
    <div className={compact ? 'inline-flex flex-wrap items-center gap-2 min-w-0' : 'space-y-1 min-w-0'}>
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full whitespace-nowrap ${info.badgeClass}`}
        >
          {info.isAccepted ? (
            <CheckCircle2 className="w-3 h-3 shrink-0" />
          ) : (
            <Clock className="w-3 h-3 shrink-0" />
          )}
          <span>{info.label}</span>
        </span>
      </div>

      <div
        className={`text-xs font-mono tabular-nums whitespace-nowrap ${
          info.isOverdue ? 'text-red-700 font-bold' : `font-medium ${info.textClass}`
        }`}
      >
        {info.timeDisplay}
      </div>

      {info.isAccepted && acceptedAt ? (
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1 tabular-nums min-w-0">
          <span>Accepted: {formatSlaTimestamp(acceptedAt, true)}</span>
          {acceptedBy && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[160px]" title={acceptedBy}>
                {acceptedBy}
              </span>
            </>
          )}
        </div>
      ) : (
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums min-w-0">
          <span>Created: {formatSlaTimestamp(createdAt, false)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            <span>{waitingLabel}</span>
          </span>
        </div>
      )}
    </div>
  );
}

interface PicSlaGroupStatus {
  picName: string;
  categories: string[];
  allAccepted: boolean;
  latestAcceptedAt: string | null;
  pendingCount: number;
  totalCount: number;
}

function groupItemsByPic(items: RfqItem[]): PicSlaGroupStatus[] {
  const map = new Map<string, RfqItem[]>();
  for (const item of items) {
    const key = (item.acceptedBy || item.assignedPicName || 'Unassigned').trim();
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }

  return Array.from(map.entries()).map(([picName, groupItems]) => {
    const acceptedTimestamps = groupItems
      .map((i) => i.acceptedAt)
      .filter((ts): ts is string => Boolean(ts && !Number.isNaN(new Date(ts).getTime())))
      .sort();
    const pendingCount = groupItems.filter((i) => !i.acceptedAt).length;
    return {
      picName,
      categories: Array.from(new Set(groupItems.map((i) => i.category))),
      allAccepted: pendingCount === 0 && acceptedTimestamps.length > 0,
      latestAcceptedAt:
        acceptedTimestamps.length > 0
          ? acceptedTimestamps[acceptedTimestamps.length - 1]
          : null,
      pendingCount,
      totalCount: groupItems.length,
    };
  });
}

interface RfqSlaCellProps {
  rfq: RFQ;
  nowMs?: number;
  scopedCategories?: string[];
}

export function RfqSlaCell({ rfq, nowMs, scopedCategories }: RfqSlaCellProps) {
  const relevantItems = scopedCategories
    ? rfq.items.filter((i) => scopedCategories.includes(i.category))
    : rfq.items;

  // Product PIC view (or single-PIC / empty fallback)
  if (scopedCategories) {
    const allMyItemsAccepted =
      relevantItems.length > 0 && relevantItems.every((i) => Boolean(i.acceptedAt));
    const myAcceptedTimes = relevantItems
      .map((i) => i.acceptedAt)
      .filter((ts): ts is string => Boolean(ts && !Number.isNaN(new Date(ts).getTime())))
      .sort();
    const latestMyAcceptedAt =
      allMyItemsAccepted && myAcceptedTimes.length > 0
        ? myAcceptedTimes[myAcceptedTimes.length - 1]
        : null;
    const myAcceptedBy = allMyItemsAccepted
      ? relevantItems.find((i) => i.acceptedAt === latestMyAcceptedAt)?.acceptedBy ??
        rfq.acceptedBy
      : undefined;

    return (
      <RfqSlaBadge
        createdAt={rfq.createdAt}
        acceptedAt={latestMyAcceptedAt}
        acceptedBy={myAcceptedBy}
        nowMs={nowMs}
      />
    );
  }

  // Sales view: handle single PIC vs Multi-PIC breakdown clearly
  const picGroups = groupItemsByPic(relevantItems);
  const allItemsAccepted =
    relevantItems.length > 0 && relevantItems.every((i) => Boolean(i.acceptedAt));
  const acceptedTimes = relevantItems
    .map((i) => i.acceptedAt)
    .filter((ts): ts is string => Boolean(ts && !Number.isNaN(new Date(ts).getTime())))
    .sort();

  // Fallback for legacy records where rfq.acceptedAt is set even if items lacked acceptedAt
  const legacyAcceptedAt =
    relevantItems.every((i) => !i.acceptedAt) && rfq.status !== 'Submitted' && rfq.acceptedAt
      ? rfq.acceptedAt
      : null;

  const overallAcceptedAt = allItemsAccepted
    ? acceptedTimes[acceptedTimes.length - 1] ?? rfq.acceptedAt ?? null
    : legacyAcceptedAt;

  const overallAcceptedBy =
    allItemsAccepted && picGroups.length === 1
      ? picGroups[0].picName
      : allItemsAccepted && picGroups.length > 1
      ? `All ${picGroups.length} PICs`
      : legacyAcceptedAt
      ? rfq.acceptedBy
      : undefined;

  const acceptedPicCount = picGroups.filter((g) => g.allAccepted).length;
  const isMultiPic = picGroups.length > 1;

  return (
    <div className="space-y-1.5">
      <RfqSlaBadge
        createdAt={rfq.createdAt}
        acceptedAt={overallAcceptedAt}
        acceptedBy={overallAcceptedBy}
        nowMs={nowMs}
        waitingLabel={
          isMultiPic && acceptedPicCount > 0
            ? `Waiting Accept (${acceptedPicCount}/${picGroups.length} PICs)...`
            : 'Waiting Accept...'
        }
      />

      {isMultiPic && (
        <div className="pt-1 border-t border-slate-100 space-y-0.5">
          {picGroups.map((group) => {
            const groupInfo = getSlaSessionInfo(rfq.createdAt, group.latestAcceptedAt, nowMs);
            return (
              <div
                key={group.picName}
                className="text-xs leading-snug flex flex-wrap items-center gap-1.5 min-w-0"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    group.allAccepted
                      ? 'bg-emerald-500'
                      : groupInfo.isOverdue
                      ? 'bg-red-500 animate-pulse'
                      : 'bg-amber-500 animate-pulse'
                  }`}
                />
                <span className="font-medium text-slate-700 truncate max-w-[120px]" title={group.picName}>
                  {group.picName}
                </span>
                {group.allAccepted && group.latestAcceptedAt ? (
                  <span className={`font-sans tabular-nums ${groupInfo.textClass}`}>
                    {groupInfo.label.split(' ')[0]} {groupInfo.label.split(' ')[1]} ·{' '}
                    {formatSlaTimestamp(group.latestAcceptedAt, true).split(', ')[1]}
                  </span>
                ) : (
                  <span
                    className={
                      groupInfo.isOverdue
                        ? 'text-red-700 font-bold'
                        : 'text-amber-700 font-medium'
                    }
                  >
                    {groupInfo.isOverdue ? 'Overdue — Running...' : 'Timer running...'}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
