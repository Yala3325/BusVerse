import { Bus, MapPin, Route, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchUnifiedSearch } from '@/services/searchApi';
import type {
  Language,
  RouteSummary,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';

interface SearchBarWithResultsProps {
  id: string;
  language: Language;
  value: string;
  results: VehicleObservation[];
  onChange: (next: string) => void;
  onSelectBus: (bus: VehicleObservation) => void;
  onSelectRoute?: (route: RouteSummary) => void;
  onSelectStop?: (stop: StopSummary) => void;
}

const MAX_BUS_RESULTS = 6;

/**
 * Unified search field across live APSRTC buses, GTFS routes, and towns/stops.
 */
export function SearchBarWithResults({
  id,
  language,
  value,
  results,
  onChange,
  onSelectBus,
  onSelectRoute,
  onSelectStop,
}: SearchBarWithResultsProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [remoteRoutes, setRemoteRoutes] = useState<RouteSummary[]>([]);
  const [remoteStops, setRemoteStops] = useState<StopSummary[]>([]);

  const trimmed = value.trim();
  const showDropdown = isFocused && trimmed.length >= 2;
  const visibleBuses = results.slice(0, MAX_BUS_RESULTS);

  useEffect(() => {
    if (trimmed.length < 2) {
      setRemoteRoutes([]);
      setRemoteStops([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchUnifiedSearch(trimmed, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setRemoteRoutes(res.routes);
            setRemoteStops(res.stops);
          }
        })
        .catch(() => {
          // Preserve instant local live bus filtering even if backend search times out.
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const hasAnyResults =
    visibleBuses.length > 0 || remoteRoutes.length > 0 || remoteStops.length > 0;

  return (
    <div className="relative w-full">
      <div className="relative flex w-full items-center">
        <Search
          className="pointer-events-none absolute left-3 h-4 w-4 text-[#6B7280]"
          aria-hidden="true"
        />
        <input
          id={id}
          name={id}
          type="text"
          role="searchbox"
          autoComplete="off"
          value={value}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setIsFocused(false), 160);
          }}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t(language, 'searchPlaceholder')}
          aria-label={t(language, 'searchPlaceholder')}
          className="h-10 w-full rounded-[12px] border border-bv-border bg-bv-bg pl-9 pr-8 text-[16px] sm:text-sm text-bv-text placeholder:text-bv-muted focus:border-[#B83208] focus:bg-bv-surface focus:outline-none focus:ring-1 focus:ring-[#B83208]"
        />
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-[#6B7280] hover:text-[#111827]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          role="listbox"
          aria-label={t(language, 'searchPlaceholder')}
          className="absolute left-0 right-0 top-10 z-50 max-h-80 overflow-y-auto rounded-lg border border-bv-border bg-bv-surface shadow-xl"
        >
          {!hasAnyResults ? (
            <div className="p-3.5 text-center text-xs">
              <p className="font-semibold text-bv-text">{t(language, 'noResultsTitle')}</p>
              <p className="mt-1 text-bv-muted">{t(language, 'noResultsBody')}</p>
            </div>
          ) : (
            <div className="divide-y divide-bv-border">
              {visibleBuses.length > 0 && (
                <div>
                  <p className="bg-bv-bg px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-bv-muted">
                    {t(language, 'searchSectionBuses')}
                  </p>
                  <ul className="divide-y divide-bv-border">
                    {visibleBuses.map((bus) => {
                      const dotColor =
                        bus.freshness === 'fresh'
                          ? 'bg-emerald-500'
                          : bus.freshness === 'stale'
                            ? 'bg-amber-500'
                            : 'bg-red-500';
                      return (
                        <li key={bus.vehicleId}>
                          <button
                            type="button"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              onSelectBus(bus);
                              setIsFocused(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-bv-bg"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Bus className="h-4 w-4 shrink-0 text-[#0645E8] dark:text-[#00B8CF]" aria-hidden="true" />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-bv-text">
                                  {bus.serviceNumber ?? bus.registrationNumber ?? t(language, 'apsrtcBusLabel')}
                                </p>
                                <p className="truncate text-[11px] text-bv-muted">
                                  {bus.routeOrigin && bus.routeDestination
                                    ? `${bus.routeOrigin} → ${bus.routeDestination}`
                                    : bus.upcomingStopName ?? bus.registrationNumber ?? t(language, 'unknownValue')}{' '}
                                  · {getCategoryLabel(language, bus.busCategory)}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`}
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {remoteRoutes.length > 0 && onSelectRoute && (
                <div>
                  <p className="bg-bv-bg px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-bv-muted">
                    {t(language, 'searchSectionRoutes')}
                  </p>
                  <ul className="divide-y divide-bv-border">
                    {remoteRoutes.slice(0, 4).map((route) => (
                      <li key={route.routeId}>
                        <button
                          type="button"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            onSelectRoute(route);
                            setIsFocused(false);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-bv-bg"
                        >
                          <Route className="h-4 w-4 shrink-0 text-[#0645E8] dark:text-[#00B8CF]" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-bv-text">
                              {route.originStop && route.destinationStop
                                ? `${route.originStop} → ${route.destinationStop}`
                                : route.longName || (route.shortName ? `${t(language, 'serviceLabelPrefix')} ${route.shortName}` : t(language, 'routeScheduleLabel'))}
                            </p>
                            <p className="truncate text-[11px] text-bv-muted">
                              {route.shortName
                                ? `${t(language, 'serviceLabelPrefix')} ${route.shortName}`
                                : `${route.tripCount} ${t(language, 'gtfsTripsLabel')}`}
                            </p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {remoteStops.length > 0 && onSelectStop && (
                <div>
                  <p className="bg-bv-bg px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-bv-muted">
                    {t(language, 'searchSectionStops')}
                  </p>
                  <ul className="divide-y divide-bv-border">
                    {remoteStops.slice(0, 4).map((stop) => (
                      <li key={stop.stopId}>
                        <button
                          type="button"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            onSelectStop(stop);
                            setIsFocused(false);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-bv-bg"
                        >
                          <MapPin className="h-4 w-4 shrink-0 text-[#F97316]" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-bv-text">{stop.stopName}</p>
                            <p className="truncate text-[11px] text-bv-muted">{t(language, 'busStopLabel')}</p>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
