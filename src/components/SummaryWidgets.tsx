import { UnifiedStatusFilter } from '../utils/formatters';

export interface SummaryMetric {
  label: string;
  value: number | string;
  sublabel?: string;
  accent?: 'neutral' | 'blue' | 'indigo' | 'amber' | 'orange' | 'emerald' | 'rose';
  filterKey?: UnifiedStatusFilter;
}

interface SummaryWidgetsProps {
  metrics: SummaryMetric[];
  activeFilter?: UnifiedStatusFilter;
  onSelectMetric?: (filterKey: UnifiedStatusFilter) => void;
}

const VALUE_COLOR: Record<NonNullable<SummaryMetric['accent']>, string> = {
  neutral: 'text-slate-900',
  blue: 'text-blue-700',
  indigo: 'text-indigo-700',
  amber: 'text-amber-700',
  orange: 'text-orange-700',
  emerald: 'text-emerald-700',
  rose: 'text-rose-700',
};

export function SummaryWidgets({
  metrics,
  activeFilter,
  onSelectMetric,
}: SummaryWidgetsProps) {
  const xlColsClass =
    metrics.length === 4
      ? 'xl:grid-cols-4'
      : metrics.length === 6
      ? 'xl:grid-cols-6'
      : 'xl:grid-cols-7';

  return (
    <section
      aria-label="Summary metrics"
      className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 ${xlColsClass} gap-3`}
    >
      {metrics.map((m) => {
        const isInteractive = Boolean(onSelectMetric && m.filterKey);
        const isActive = Boolean(isInteractive && activeFilter && activeFilter === m.filterKey);
        const isStringVal = typeof m.value === 'string';
        const valSizeClass = isStringVal ? 'text-lg sm:text-xl' : 'text-2xl';

        if (isInteractive && m.filterKey) {
          const targetFilter = m.filterKey;
          return (
            <button
              key={m.label}
              type="button"
              onClick={() => onSelectMetric?.(targetFilter)}
              className={`min-w-0 text-left bg-white border rounded-xl px-4 py-3.5 flex flex-col justify-between transition-colors cursor-pointer ${
                isActive
                  ? 'border-blue-500 ring-2 ring-blue-100'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <span className="text-xs font-medium text-slate-500 leading-snug truncate">{m.label}</span>
              <div className="mt-2 flex items-baseline justify-between gap-2 w-full min-w-0">
                <span
                  className={`${valSizeClass} font-sans font-bold tabular-nums truncate min-w-0 ${
                    VALUE_COLOR[m.accent ?? 'neutral']
                  }`}
                >
                  {m.value}
                </span>
                {m.sublabel && (
                  <span className="text-xs text-slate-500 truncate shrink-0">{m.sublabel}</span>
                )}
              </div>
            </button>
          );
        }

        return (
          <div
            key={m.label}
            className="min-w-0 bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-slate-500 leading-snug truncate">{m.label}</span>
            <div className="mt-2 flex items-baseline justify-between gap-2 min-w-0">
              <span
                className={`${valSizeClass} font-sans font-bold tabular-nums truncate min-w-0 ${
                  VALUE_COLOR[m.accent ?? 'neutral']
                }`}
              >
                {m.value}
              </span>
              {m.sublabel && (
                <span className="text-xs text-slate-500 truncate shrink-0">{m.sublabel}</span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
