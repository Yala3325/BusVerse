import { ArrowLeft, Bookmark, Bus, Clock, Map as MapIcon, Route, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchGtfsStatus, fetchRouteDetail, searchRoutes } from '@/services/routesApi';
import type {
  GtfsStatus,
  Language,
  RouteDetail,
  RouteSummary,
  SavedItem,
  VehicleObservation,
} from '@/types/transit';
import { t } from '@/utils/i18n';
import { EmptyState, ErrorBanner, LoadingSkeleton } from './StateViews';

interface RouteExplorerProps {
  language: Language;
  vehicles: VehicleObservation[];
  savedItems: SavedItem[];
  preselectedRoute: RouteDetail | null;
  onToggleSaveRoute: (route: RouteSummary) => void;
  onShowRouteOnMap: (detail: RouteDetail) => void;
  onClearPreselected: () => void;
}

function formatGtfsClock(raw: string | null, unknown: string): string {
  if (!raw) return unknown;
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const hour = Number(parts[0]);
  const min = parts[1];
  if (!Number.isFinite(hour)) return raw;
  if (hour >= 24) {
    const wrapped = String(hour % 24).padStart(2, '0');
    return `${wrapped}:${min} (+1d)`;
  }
  return `${String(hour).padStart(2, '0')}:${min}`;
}

/**
 * GTFS static Route Explorer supporting search by city, stop, or route,
 * ordered stop timelines with official schedules, and live trip counts.
 */
export function RouteExplorer({
  language,
  vehicles,
  savedItems,
  preselectedRoute,
  onToggleSaveRoute,
  onShowRouteOnMap,
  onClearPreselected,
}: RouteExplorerProps) {
  const [gtfsStatus, setGtfsStatus] = useState<GtfsStatus | null>(null);
  const [query, setQuery] = useState('');
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<RouteDetail | null>(preselectedRoute);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedRoute) {
      setSelectedDetail(preselectedRoute);
    }
  }, [preselectedRoute]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetchGtfsStatus().then((status) => {
      if (!active) return;
      setGtfsStatus(status);
      if (!status.available) {
        setIsLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!gtfsStatus?.available) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const list = await searchRoutes(query);
        if (active) setRoutes(list);
      } catch (err) {
        if (active) setErrorMsg(err instanceof Error ? err.message : 'Failed to load routes');
      } finally {
        if (active) setIsLoading(false);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [gtfsStatus?.available, query]);

  const handleOpenRoute = async (routeId: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const detail = await fetchRouteDetail(routeId);
      setSelectedDetail(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load route timeline');
    } finally {
      setIsLoading(false);
    }
  };

  if (gtfsStatus && !gtfsStatus.available) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <EmptyState
          title={t(language, 'gtfsNotImportedTitle')}
          body={gtfsStatus.message ?? t(language, 'routesEmptyBody')}
          icon={<Route className="h-5 w-5" aria-hidden="true" />}
        />
      </div>
    );
  }

  if (selectedDetail) {
    const activeOnRoute = vehicles.filter((v) => v.routeId === selectedDetail.route.routeId);
    const isSaved = savedItems.some((item) => item.id === `route:${selectedDetail.route.routeId}`);

    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedDetail(null);
              onClearPreselected();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-bv-border bg-bv-surface px-3 text-xs font-semibold text-bv-text hover:border-bv-teal"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t(language, 'backToRoutes')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleSaveRoute(selectedDetail.route)}
              aria-pressed={isSaved}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                isSaved
                  ? 'border-bv-teal bg-teal-500/15 text-bv-teal'
                  : 'border-bv-border bg-bv-surface text-bv-text'
              }`}
            >
              <Bookmark className="h-4 w-4" aria-hidden="true" />
              <span>{t(language, 'navSaved')}</span>
            </button>
            <button
              type="button"
              onClick={() => onShowRouteOnMap(selectedDetail)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0645E8] px-3.5 text-xs font-semibold text-white hover:bg-[#0536B8]"
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              <span>{t(language, 'showRouteOnMap')}</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-bv-border bg-bv-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {selectedDetail.route.shortName && (
                <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-[#0645E8] dark:bg-blue-950/60 dark:text-[#38BDF8]">
                  {selectedDetail.route.shortName}
                </span>
              )}
              <h2 className="mt-1 text-base font-bold text-bv-text">
                {selectedDetail.route.originStop && selectedDetail.route.destinationStop
                  ? `${selectedDetail.route.originStop} → ${selectedDetail.route.destinationStop}`
                  : selectedDetail.route.longName || t(language, 'routeScheduleLabel')}
              </h2>
            </div>
            <span className="rounded-full border border-bv-border bg-bv-bg px-2.5 py-1 text-[11px] font-medium text-bv-muted">
              {t(language, 'officialScheduleTag')}
            </span>
          </div>
          <p className="mt-2 flex items-center gap-2 text-xs text-bv-muted">
            <Bus className="h-3.5 w-3.5 text-bv-teal" aria-hidden="true" />
            <span>
              {activeOnRoute.length} {t(language, 'gtfsActiveBusesLabel')} ·{' '}
              {selectedDetail.route.tripCount}{' '}
              {selectedDetail.route.tripCount === 1 && language === 'en'
                ? 'trip'
                : t(language, 'gtfsTripsLabel')}
            </span>
          </p>
        </div>

        {isLoading ? (
          <LoadingSkeleton label={t(language, 'loadingText')} />
        ) : (
          <ol className="relative space-y-2 border-l-2 border-bv-sky/40 pl-4 ml-2">
            {selectedDetail.stops.map((stop) => (
              <li
                key={`${stop.stopSequence}-${stop.stopId}`}
                className="relative rounded-xl border border-bv-border bg-bv-surface p-3 text-xs"
              >
                <span
                  aria-hidden="true"
                  className="absolute -left-[22px] top-4 h-2.5 w-2.5 rounded-full border-2 border-bv-sky bg-bv-bg"
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-bv-text">
                      {stop.stopSequence}. {stop.stopName}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-medium text-bv-teal">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatGtfsClock(
                        stop.arrivalTime ?? stop.departureTime,
                        t(language, 'unknownValue'),
                      )}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-bv-text">{t(language, 'routesEmptyTitle')}</h2>
        {gtfsStatus && (
          <span className="text-[11px] text-bv-muted">
            {gtfsStatus.routeCount.toLocaleString()} routes · {gtfsStatus.stopCount.toLocaleString()} stops
          </span>
        )}
      </div>

      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-bv-muted" aria-hidden="true" />
        <input
          id="route-explorer-search"
          name="route-explorer-search"
          type="text"
          role="searchbox"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(language, 'searchRoutesPlaceholder')}
          aria-label={t(language, 'searchRoutesPlaceholder')}
          className="h-11 w-full rounded-xl border border-bv-border bg-bv-surface pl-9 pr-3 text-sm text-bv-text placeholder:text-bv-muted focus:border-bv-teal focus:outline-none"
        />
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {isLoading ? (
        <LoadingSkeleton label={t(language, 'loadingText')} />
      ) : routes.length === 0 ? (
        <EmptyState title={t(language, 'noResultsTitle')} body={t(language, 'noResultsBody')} />
      ) : (
        <ul className="space-y-2">
          {routes.map((route) => {
            const activeCount = vehicles.filter((v) => v.routeId === route.routeId).length;
            const isSaved = savedItems.some((item) => item.id === `route:${route.routeId}`);
            return (
              <li
                key={route.routeId}
                className="flex items-center justify-between gap-2 rounded-xl border border-bv-border bg-bv-surface p-3.5"
              >
                <button
                  type="button"
                  onClick={() => void handleOpenRoute(route.routeId)}
                  className="flex-1 min-w-0 text-left"
                >
                  <div className="flex items-center gap-2">
                    {route.shortName && (
                      <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-[#0645E8] dark:bg-blue-950/60 dark:text-[#38BDF8]">
                        {route.shortName}
                      </span>
                    )}
                    {activeCount > 0 && (
                      <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[11px] font-semibold text-bv-teal">
                        {activeCount} {t(language, 'gtfsActiveBusesLabel')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-sm font-semibold text-bv-text">
                    {route.originStop && route.destinationStop
                      ? `${route.originStop} → ${route.destinationStop}`
                      : route.longName || t(language, 'routeScheduleLabel')}
                  </p>
                  <p className="text-[11px] text-bv-muted">
                    {route.tripCount}{' '}
                    {route.tripCount === 1 && language === 'en'
                      ? 'trip'
                      : t(language, 'gtfsTripsLabel')}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSaveRoute(route)}
                  aria-pressed={isSaved}
                  aria-label={t(language, 'navSaved')}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    isSaved
                      ? 'border-bv-teal bg-teal-500/15 text-bv-teal'
                      : 'border-bv-border bg-bv-bg text-bv-muted hover:text-bv-text'
                  }`}
                >
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
