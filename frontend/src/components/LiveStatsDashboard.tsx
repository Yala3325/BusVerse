import { Clock } from 'lucide-react';
import type { Language } from '@/types/transit';
import { t } from '@/utils/i18n';
import type { LiveStatistics, VehicleMotionStatus } from '@/utils/vehicleStats';

export type TelemetryScope = 'all' | 'nearby' | 'route';
export type MotionCounterFilter = 'all' | VehicleMotionStatus;

interface LiveStatsDashboardProps {
  language: Language;
  stats: LiveStatistics;
  scope: TelemetryScope;
  activeFilter: MotionCounterFilter;
  hasRouteScope?: boolean;
  onChangeScope?: (scope: TelemetryScope) => void;
  onSelectFilter?: (filter: MotionCounterFilter) => void;
  compact?: boolean;
}

function formatClockIso(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

/**
 * Compact live GPS & movement statistics dashboard:
 * - Enforces Live Buses (freshGPS) === Moving + Stationary + Movement Unknown.
 * - Provides explicit scopes: [All Buses] [Nearby] [Selected Route].
 * - Responsive wrapping ensures full counter labels remain readable even in 310px sidebars.
 */
export function LiveStatsDashboard({
  language,
  stats,
  scope,
  activeFilter,
  hasRouteScope = false,
  onChangeScope,
  onSelectFilter,
  compact = false,
}: LiveStatsDashboardProps) {
  const updatedText = formatClockIso(stats.lastSuccessfulFetch ?? stats.lastFeedUpdate);

  const counters: Array<{
    id: MotionCounterFilter;
    label: string;
    count: number;
    dotCls: string;
    textCls: string;
    activeRingCls: string;
  }> = [
    {
      id: 'all',
      label: t(language, 'liveBusesStatLabel'),
      count: stats.freshGPS,
      dotCls: 'bg-[#16803C]',
      textCls: 'text-[#16803C]',
      activeRingCls: 'border-[#16803C] bg-emerald-50 ring-1 ring-[#16803C]/30',
    },
    {
      id: 'moving',
      label: t(language, 'movingBusesLabel'),
      count: stats.movingVehicles,
      dotCls: 'bg-[#15803D]',
      textCls: 'text-[#15803D]',
      activeRingCls: 'border-[#15803D] bg-emerald-50 ring-1 ring-[#15803D]/30',
    },
    {
      id: 'stationary',
      label: t(language, 'stationaryBusesLabel'),
      count: stats.stationaryVehicles,
      dotCls: 'bg-[#0645E8]',
      textCls: 'text-[#0645E8]',
      activeRingCls: 'border-[#0645E8] bg-blue-50 ring-1 ring-[#0645E8]/30',
    },
    {
      id: 'unknown',
      label: t(language, 'unknownMotionLabel'),
      count: stats.unknownMotion,
      dotCls: 'bg-[#65564F]',
      textCls: 'text-[#65564F]',
      activeRingCls: 'border-[#65564F] bg-[#FCE1D6]/60 ring-1 ring-[#65564F]/30',
    },
    {
      id: 'delayed',
      label: t(language, 'delayedGpsLabel'),
      count: stats.delayedGPS,
      dotCls: 'bg-[#F97316]',
      textCls: 'text-[#C2410C]',
      activeRingCls: 'border-[#F97316] bg-orange-50 ring-1 ring-[#F97316]/30',
    },
    {
      id: 'unavailable',
      label: t(language, 'unavailableGpsLabel'),
      count: stats.unavailableGPS,
      dotCls: 'bg-[#DC2626]',
      textCls: 'text-[#DC2626]',
      activeRingCls: 'border-[#DC2626] bg-red-50 ring-1 ring-[#DC2626]/30',
    },
  ];

  const scopes: Array<{ id: TelemetryScope; label: string }> = [
    { id: 'all', label: t(language, 'scopeAllBuses') },
    { id: 'nearby', label: t(language, 'scopeNearby') },
    ...(hasRouteScope ? [{ id: 'route' as const, label: t(language, 'scopeSelectedRoute') }] : []),
  ];

  return (
    <section
      aria-label="Live GPS statistics"
      className={`rounded-[14px] border border-[#E9DAC8] bg-[#FFFFFF] dark:bg-bv-surface ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div role="group" aria-label="Vehicle scope" className="flex flex-wrap items-center gap-1">
          {onChangeScope &&
            scopes.map((item) => {
              const active = scope === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeScope(item.id)}
                  className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#B83208] text-white'
                      : 'border border-[#E9DAC8] bg-[#FFF8ED] text-[#3D0718] hover:border-[#B83208]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#65564F]">
          <span className="font-semibold">
            {stats.totalUniqueVehicles.toLocaleString()}{' '}
            {language === 'te' ? 'మొత్తం' : 'total'}
          </span>
          {updatedText && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{updatedText} IST</span>
            </span>
          )}
        </div>
      </div>

      <div
        className={`grid gap-1.5 ${
          compact ? 'grid-cols-2' : 'grid-cols-2 min-[420px]:grid-cols-3 lg:grid-cols-6'
        }`}
      >
        {counters.map((item) => {
          const isSelected = activeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectFilter?.(item.id === 'all' ? 'all' : isSelected ? 'all' : item.id)}
              className={`flex min-h-[44px] flex-col justify-center rounded-[10px] border px-2.5 py-1.5 text-left transition-colors ${
                isSelected
                  ? item.activeRingCls
                  : 'border-[#E9DAC8] bg-[#FFF8ED] hover:border-[#B83208]/60'
              }`}
            >
              <span className="flex items-center gap-1.5 text-[10.5px] font-semibold leading-tight text-[#65564F]">
                <span className={`h-2 w-2 shrink-0 rounded-full ${item.dotCls}`} aria-hidden="true" />
                <span className="break-words">{item.label}</span>
              </span>
              <span className={`mt-0.5 text-[14px] font-extrabold tabular-nums ${item.textCls}`}>
                {item.count.toLocaleString()}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
