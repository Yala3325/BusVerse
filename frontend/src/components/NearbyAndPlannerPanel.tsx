import {
  ArrowLeftRight,
  Bus,
  Calendar,
  Clock,
  Compass,
  Crosshair,
  Map as MapIcon,
  MapPin,
  Navigation,
  Radio,
  Route,
  Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchJourneySearch,
  fetchNearbyBuses,
  fetchNearbyStops,
  searchStops,
} from '@/services/journeyApi';
import type {
  BusCategory,
  JourneyLeg,
  JourneyOption,
  Language,
  NearbyBusItem,
  NearbyStopDetail,
  StopSummary,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { EmptyState, ErrorBanner, LoadingSkeleton } from './StateViews';

interface NearbyAndPlannerPanelProps {
  language: Language;
  idPrefix?: string;
  initialSubMode?: 'planner' | 'nearby' | 'buses';
  onSelectNearbyBus?: (vehicleId: string) => void;
  onSelectJourneyRoute?: (tripId: string, routeId: string) => void;
  onTrackLiveBus?: (vehicleId: string, tripId: string, routeId: string) => void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatClock(raw: string | null): string | null {
  if (!raw) return null;
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const hour = Number(parts[0]);
  const min = parts[1];
  if (!Number.isFinite(hour)) return raw;
  if (hour >= 24) {
    return `${String(hour % 24).padStart(2, '0')}:${min} (+1d)`;
  }
  return `${String(hour).padStart(2, '0')}:${min}`;
}

function formatDuration(minutes: number | null, minUnit: string): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} ${minUnit}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function safeCategoryLabel(language: Language, cat: string | null | undefined): string | null {
  if (!cat || cat === 'unclassified') return null;
  const known: BusCategory[] = [
    'pallevelugu',
    'express',
    'super_luxury',
    'ultra_deluxe',
    'indra',
    'garuda',
    'amaravathi',
    'electric',
  ];
  if (known.includes(cat as BusCategory)) {
    return getCategoryLabel(language, cat as BusCategory);
  }
  return null;
}

/**
 * Source-to-Destination Bus Search (with town/Telugu aliases, swap, journey date,
 * direct + connecting services, and live GPS Track Live matching) + Nearby Stops/Buses.
 */
export function NearbyAndPlannerPanel({
  language,
  idPrefix = 'desktop',
  initialSubMode = 'planner',
  onSelectNearbyBus,
  onSelectJourneyRoute,
  onTrackLiveBus,
}: NearbyAndPlannerPanelProps) {
  const [subMode, setSubMode] = useState<'planner' | 'nearby' | 'buses'>(initialSubMode);

  useEffect(() => {
    setSubMode(initialSubMode);
  }, [initialSubMode]);

  // Nearby Stops & Buses state
  const [nearbyStops, setNearbyStops] = useState<NearbyStopDetail[]>([]);
  const [nearbyBuses, setNearbyBuses] = useState<NearbyBusItem[]>([]);
  const [manualQuery, setManualQuery] = useState('');
  const [manualStops, setManualStops] = useState<StopSummary[]>([]);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);

  // Source-to-Destination Journey Search state
  const todayIso = getLocalTodayIso();
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [journeyDate, setJourneyDate] = useState(todayIso);
  const [fromOptions, setFromOptions] = useState<StopSummary[]>([]);
  const [toOptions, setToOptions] = useState<StopSummary[]>([]);
  const [selectedFrom, setSelectedFrom] = useState<StopSummary | null>(null);
  const [selectedTo, setSelectedTo] = useState<StopSummary | null>(null);
  const [journeys, setJourneys] = useState<JourneyOption[] | null>(null);
  const [plannerLoading, setPlannerLoading] = useState(false);
  const [plannerError, setPlannerError] = useState<string | null>(null);

  useEffect(() => {
    if (!manualQuery.trim()) {
      setManualStops([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(manualQuery);
        if (active) setManualStops(list);
      } catch {
        if (active) setManualStops([]);
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [manualQuery]);

  useEffect(() => {
    if (fromQuery.trim().length < 2 || selectedFrom?.stopName === fromQuery) {
      setFromOptions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(fromQuery);
        if (active) setFromOptions(list);
      } catch {
        if (active) setFromOptions([]);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [fromQuery, selectedFrom?.stopName]);

  useEffect(() => {
    if (toQuery.trim().length < 2 || selectedTo?.stopName === toQuery) {
      setToOptions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchStops(toQuery);
        if (active) setToOptions(list);
      } catch {
        if (active) setToOptions([]);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [toQuery, selectedTo?.stopName]);

  const loadAroundCoords = async (latitude: number, longitude: number) => {
    setNearbyLoading(true);
    setGeoMessage(null);
    try {
      const [stopRes, busRes] = await Promise.all([
        fetchNearbyStops(latitude, longitude, 8),
        fetchNearbyBuses(latitude, longitude, 15),
      ]);
      setNearbyStops(stopRes);
      setNearbyBuses(busRes);
      if (subMode === 'nearby' && stopRes.length === 0) {
        setGeoMessage(t(language, 'noNearbyStops'));
      } else if (subMode === 'buses' && busRes.length === 0) {
        setGeoMessage(t(language, 'noNearbyBuses'));
      }
    } catch (err) {
      setGeoMessage(err instanceof Error ? err.message : 'Unable to fetch nearby data.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const handleRequestLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoMessage(t(language, 'geolocationUnsupported'));
      return;
    }
    setNearbyLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void loadAroundCoords(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setNearbyLoading(false);
        setGeoMessage(t(language, 'geolocationDenied'));
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleFindJourneys = async () => {
    const cleanFrom = fromQuery.trim();
    const cleanTo = toQuery.trim();
    if (!cleanFrom || !cleanTo) return;

    setPlannerLoading(true);
    setPlannerError(null);
    setFromOptions([]);
    setToOptions([]);

    try {
      let fromStopObj = selectedFrom;
      let toStopObj = selectedTo;

      if (!fromStopObj) {
        const matches = await searchStops(cleanFrom);
        if (matches.length > 0) {
          fromStopObj = matches[0];
          setSelectedFrom(matches[0]);
        }
      }
      if (!toStopObj) {
        const matches = await searchStops(cleanTo);
        if (matches.length > 0) {
          toStopObj = matches[0];
          setSelectedTo(matches[0]);
        }
      }

      const res = await fetchJourneySearch(
        fromStopObj?.stopId ?? cleanFrom,
        toStopObj?.stopId ?? cleanTo,
        fromStopObj?.stopName ?? cleanFrom,
        toStopObj?.stopName ?? cleanTo,
        journeyDate,
      );
      setJourneys([...res.directOptions, ...res.transferOptions]);
    } catch (err) {
      setPlannerError(err instanceof Error ? err.message : 'Failed to plan journey.');
    } finally {
      setPlannerLoading(false);
    }
  };

  const directOptions = (journeys ?? []).filter((opt) => opt.kind === 'direct');
  const transferOptions = (journeys ?? []).filter((opt) => opt.kind === 'transfer');

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Sub-mode Toggle: Trip Planner first */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-bv-border bg-bv-surface p-1">
        <button
          type="button"
          onClick={() => setSubMode('planner')}
          className={`flex h-9 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-semibold transition-colors ${
            subMode === 'planner'
              ? 'bg-[#0645E8] text-white'
              : 'text-bv-muted hover:text-bv-text'
          }`}
        >
          <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t(language, 'journeyPlannerTab')}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubMode('nearby')}
          className={`flex h-9 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-semibold transition-colors ${
            subMode === 'nearby'
              ? 'bg-[#0645E8] text-white'
              : 'text-bv-muted hover:text-bv-text'
          }`}
        >
          <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t(language, 'nearbyStopsTab')}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubMode('buses')}
          className={`flex h-9 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-semibold transition-colors ${
            subMode === 'buses'
              ? 'bg-[#0645E8] text-white'
              : 'text-bv-muted hover:text-bv-text'
          }`}
        >
          <Bus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t(language, 'nearbyBusesTab')}</span>
        </button>
      </div>

      {subMode !== 'planner' ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleRequestLocation}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0645E8] px-4 text-xs font-semibold text-white hover:bg-[#0536B8]"
            >
              <Crosshair className="h-4 w-4" aria-hidden="true" />
              <span>{t(language, 'useMyLocation')}</span>
            </button>

            <div className="relative flex-1 flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-bv-muted" aria-hidden="true" />
              <input
                id={`${idPrefix}-nearby-manual-stop-search`}
                name={`${idPrefix}-nearby-manual-stop-search`}
                type="text"
                role="searchbox"
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder={t(language, 'manualStopSearchPlaceholder')}
                aria-label={t(language, 'manualStopSearchPlaceholder')}
                className="h-11 w-full rounded-xl border border-bv-border bg-bv-surface pl-9 pr-3 text-sm text-bv-text placeholder:text-bv-muted focus:border-bv-teal focus:outline-none"
              />
            </div>
          </div>

          {geoMessage && <ErrorBanner message={geoMessage} />}

          {manualStops.length > 0 && (
            <ul className="divide-y divide-bv-border rounded-xl border border-bv-border bg-bv-surface">
              {manualStops.slice(0, 6).map((stop) => (
                <li key={stop.stopId}>
                  <button
                    type="button"
                    onClick={() => {
                      setManualQuery(stop.stopName);
                      setManualStops([]);
                      void loadAroundCoords(stop.latitude, stop.longitude);
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs hover:bg-bv-bg"
                  >
                    <span className="font-semibold text-bv-text">{stop.stopName}</span>
                    <span className="text-bv-muted">{t(language, 'busStopLabel')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {nearbyLoading ? (
            <LoadingSkeleton label={t(language, 'loadingText')} />
          ) : subMode === 'buses' ? (
            nearbyBuses.length > 0 ? (
              <ul className="space-y-2">
                {nearbyBuses.map((bus) => (
                  <li key={bus.vehicleId}>
                    <button
                      type="button"
                      onClick={() => onSelectNearbyBus?.(bus.vehicleId)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-bv-border bg-bv-surface p-3.5 text-left hover:border-bv-teal"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-bv-text">
                          {bus.registrationNumber ?? t(language, 'apsrtcBusLabel')}
                        </p>
                        <p className="truncate text-xs text-bv-muted">
                          {bus.serviceNumber ?? t(language, 'unknownValue')} ·{' '}
                          {getCategoryLabel(language, bus.busCategory)}
                          {bus.speedKmh !== null ? ` · ${bus.speedKmh.toFixed(1)} km/h` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0645E8] dark:bg-blue-950/60 dark:text-[#38BDF8]">
                        {bus.distanceKm < 1
                          ? `${Math.round(bus.distanceKm * 1000)} m`
                          : `${bus.distanceKm.toFixed(1)} km`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null
          ) : nearbyStops.length > 0 ? (
            <div className="space-y-3">
              {nearbyStops.map((entry) => (
                <article
                  key={entry.stop.stopId}
                  className="rounded-xl border border-bv-border bg-bv-surface p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin className="h-4 w-4 shrink-0 text-[#00B8CF]" aria-hidden="true" />
                      <h3 className="truncate text-sm font-bold text-bv-text">{entry.stop.stopName}</h3>
                    </div>
                    {entry.stop.distanceKm !== null && (
                      <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0645E8] dark:bg-blue-950/60 dark:text-[#38BDF8]">
                        {entry.stop.distanceKm < 1
                          ? `${Math.round(entry.stop.distanceKm * 1000)} m`
                          : `${entry.stop.distanceKm.toFixed(1)} km`}
                      </span>
                    )}
                  </div>

                  {entry.arrivals.length > 0 && (
                    <ul className="space-y-1.5 border-t border-bv-border pt-2">
                      {entry.arrivals.slice(0, 4).map((arr) => (
                        <li
                          key={`${arr.tripId}-${arr.scheduledDeparture}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            {arr.shortName && (
                              <span className="font-semibold text-[#0645E8] dark:text-[#00B8CF]">
                                {arr.shortName} ·{' '}
                              </span>
                            )}
                            <span className="truncate text-bv-text">
                              {arr.longName || arr.headsign || t(language, 'routeScheduleLabel')}
                            </span>
                          </div>
                          <span className="shrink-0 font-medium text-[#0645E8] dark:text-[#00B8CF]">
                            {arr.scheduledDeparture ??
                              arr.scheduledArrival ??
                              (arr.providerEtaAt
                                ? new Date(arr.providerEtaAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : t(language, 'unknownValue'))}{' '}
                            <span className="text-[10px] text-bv-muted">
                              ({arr.source === 'provider_estimate'
                                ? t(language, 'providerEstimateTag')
                                : t(language, 'officialScheduleTag')})
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Source-to-Destination Search Card */}
          <div className="rounded-xl border border-bv-border bg-bv-surface p-3.5 space-y-2.5 shadow-sm">
            <div>
              <label
                htmlFor={`${idPrefix}-journey-origin-stop`}
                className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
              >
                {t(language, 'fromStopLabel')}
              </label>
              <StopAutocomplete
                id={`${idPrefix}-journey-origin-stop`}
                value={fromQuery}
                placeholder={t(language, 'originStopPlaceholder')}
                options={fromOptions}
                onChange={(val) => {
                  setFromQuery(val);
                  setSelectedFrom(null);
                }}
                onSelect={(stop) => {
                  setSelectedFrom(stop);
                  setFromQuery(stop.stopName);
                  setFromOptions([]);
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex-1">
                <label
                  htmlFor={`${idPrefix}-journey-date-input`}
                  className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
                >
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  <span>{t(language, 'journeyDateLabel')}</span>
                </label>
                <input
                  id={`${idPrefix}-journey-date-input`}
                  name={`${idPrefix}-journey-date`}
                  type="date"
                  value={journeyDate}
                  min={todayIso}
                  onChange={(e) => setJourneyDate(e.target.value || todayIso)}
                  className="h-9 w-full rounded-lg border border-bv-border bg-bv-bg px-2.5 text-xs font-medium text-bv-text focus:border-[#0645E8] focus:bg-bv-surface focus:outline-none"
                />
              </div>

              <button
                type="button"
                aria-label={t(language, 'swapStops')}
                title={t(language, 'swapStops')}
                onClick={() => {
                  const prevFrom = selectedFrom;
                  const prevFromQ = fromQuery;
                  setSelectedFrom(selectedTo);
                  setFromQuery(toQuery);
                  setSelectedTo(prevFrom);
                  setToQuery(prevFromQ);
                }}
                className="mt-5 flex h-9 w-10 shrink-0 items-center justify-center rounded-lg border border-bv-border bg-bv-bg text-bv-text hover:border-[#0645E8] hover:text-[#0645E8]"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-journey-dest-stop`}
                className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-bv-muted"
              >
                {t(language, 'toStopLabel')}
              </label>
              <StopAutocomplete
                id={`${idPrefix}-journey-dest-stop`}
                value={toQuery}
                placeholder={t(language, 'destStopPlaceholder')}
                options={toOptions}
                onChange={(val) => {
                  setToQuery(val);
                  setSelectedTo(null);
                }}
                onSelect={(stop) => {
                  setSelectedTo(stop);
                  setToQuery(stop.stopName);
                  setToOptions([]);
                }}
              />
            </div>

            <button
              type="button"
              disabled={!fromQuery.trim() || !toQuery.trim() || plannerLoading}
              onClick={() => void handleFindJourneys()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0645E8] text-xs font-semibold text-white disabled:opacity-45 hover:bg-[#0536B8]"
            >
              <Route className="h-4 w-4" aria-hidden="true" />
              <span>{t(language, 'findJourneys')}</span>
            </button>

            {journeyDate !== todayIso && (
              <p className="text-[11px] text-bv-muted">
                {t(language, 'futureDateScheduleNote')}
              </p>
            )}
          </div>

          {plannerError && <ErrorBanner message={plannerError} />}

          {plannerLoading ? (
            <LoadingSkeleton label={t(language, 'loadingText')} />
          ) : journeys !== null && journeys.length === 0 ? (
            <EmptyState
              title={t(language, 'noResultsTitle')}
              body={t(language, 'noJourneysFound')}
            />
          ) : journeys ? (
            <div className="space-y-4">
              {directOptions.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0645E8] dark:text-[#00B8CF]">
                    {t(language, 'directServicesHeading')} ({directOptions.length})
                  </h3>
                  <ul className="space-y-2.5">
                    {directOptions.map((opt, idx) => (
                      <JourneyOptionCard
                        key={`direct-${idx}-${opt.legs.map((l) => l.tripId).join('-')}`}
                        language={language}
                        option={opt}
                        onSelectRoute={onSelectJourneyRoute}
                        onTrackLive={onTrackLiveBus}
                      />
                    ))}
                  </ul>
                </section>
              )}

              {transferOptions.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#D97706]">
                    {t(language, 'connectingServicesHeading')} ({transferOptions.length})
                  </h3>
                  <ul className="space-y-2.5">
                    {transferOptions.map((opt, idx) => (
                      <JourneyOptionCard
                        key={`transfer-${idx}-${opt.legs.map((l) => l.tripId).join('-')}`}
                        language={language}
                        option={opt}
                        onSelectRoute={onSelectJourneyRoute}
                        onTrackLive={onTrackLiveBus}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function JourneyOptionCard({
  language,
  option,
  onSelectRoute,
  onTrackLive,
}: {
  language: Language;
  option: JourneyOption;
  onSelectRoute?: (tripId: string, routeId: string) => void;
  onTrackLive?: (vehicleId: string, tripId: string, routeId: string) => void;
}) {
  const unknown = t(language, 'unknownValue');
  const durText = formatDuration(option.totalDurationMinutes, t(language, 'minutesShort'));

  return (
    <li className="rounded-xl border border-bv-border bg-bv-surface p-3.5 space-y-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              option.kind === 'direct'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {option.kind === 'direct' ? t(language, 'directTrip') : t(language, 'oneTransfer')}
          </span>
          {option.label && (
            <span className="rounded-full border border-bv-border px-2 py-0.5 text-[10px] font-medium text-[#0645E8] dark:text-[#38BDF8]">
              {option.label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {durText && (
            <span className="inline-flex items-center gap-1 font-bold text-bv-text">
              <Clock className="h-3.5 w-3.5 text-[#0645E8] dark:text-[#00B8CF]" aria-hidden="true" />
              {durText}
            </span>
          )}
        </div>
      </div>

      {option.legs.map((leg, legIdx) => (
        <JourneyLegBlock
          key={`${leg.tripId}-${legIdx}`}
          language={language}
          leg={leg}
          unknown={unknown}
          onSelectRoute={onSelectRoute}
          onTrackLive={onTrackLive}
        />
      ))}

      {option.kind === 'transfer' && option.transferWaitMinutes !== null && (
        <p className="text-[11px] font-medium text-amber-700">
          {option.transferWaitMinutes} {t(language, 'minutesShort')} {t(language, 'transferWait')}
        </p>
      )}
    </li>
  );
}

function JourneyLegBlock({
  language,
  leg,
  unknown,
  onSelectRoute,
  onTrackLive,
}: {
  language: Language;
  leg: JourneyLeg;
  unknown: string;
  onSelectRoute?: (tripId: string, routeId: string) => void;
  onTrackLive?: (vehicleId: string, tripId: string, routeId: string) => void;
}) {
  if (leg.mode === 'walk') {
    return (
      <div className="rounded-lg border border-bv-border bg-bv-bg p-2.5 text-xs text-bv-muted">
        {leg.fromStopName} · {leg.longName} ({leg.durationMinutes ?? ''} {t(language, 'minutesShort')})
      </div>
    );
  }

  const serviceBadge = leg.serviceNumber || leg.shortName;
  const catLabel = safeCategoryLabel(language, leg.busCategory);
  const dep = formatClock(leg.departureTime);
  const arr = formatClock(leg.arrivalTime);
  const legDur = formatDuration(leg.durationMinutes, t(language, 'minutesShort'));
  const routeTitle = leg.longName || `${leg.fromStopName} → ${leg.toStopName}`;

  return (
    <div className="rounded-lg border border-bv-border bg-bv-bg p-2.5 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {serviceBadge && (
            <span className="rounded bg-[#071827] px-1.5 py-0.5 text-[11px] font-bold text-white dark:bg-[#0645E8]">
              {serviceBadge}
            </span>
          )}
          {catLabel && (
            <span className="rounded border border-bv-border bg-bv-surface px-1.5 py-0.5 text-[10px] font-semibold text-bv-muted">
              {catLabel}
            </span>
          )}
          {leg.liveVehicleId && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Radio className="h-3 w-3" aria-hidden="true" />
              <span>
                {leg.liveSpeedKmh != null ? `${leg.liveSpeedKmh.toFixed(0)} km/h` : t(language, 'feedOnline')}
              </span>
            </span>
          )}
        </div>

        <span className="text-[10px] font-medium text-bv-muted">
          {leg.stopCount > 0 ? `${leg.stopCount} ${t(language, 'stopsShortLabel')}` : ''}
        </span>
      </div>

      <p className="font-semibold text-bv-text leading-snug">{routeTitle}</p>

      <div className="flex items-center justify-between gap-2 text-bv-text">
        <span className="truncate text-[11px] text-bv-muted">
          {leg.fromStopName} → {leg.toStopName}
        </span>
        <span className="shrink-0 font-bold text-[#0645E8] dark:text-[#00B8CF]">
          {dep ? `${dep} → ${arr ?? unknown}` : legDur ?? unknown}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {leg.liveVehicleId && onTrackLive && (
          <button
            type="button"
            onClick={() => onTrackLive(leg.liveVehicleId!, leg.tripId, leg.routeId)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F97316] px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-95"
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t(language, 'trackLiveBtn')}</span>
          </button>
        )}

        {leg.tripId && leg.tripId !== 'walk' && onSelectRoute && (
          <button
            type="button"
            onClick={() => onSelectRoute(leg.tripId, leg.routeId)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-bv-border bg-bv-surface px-2.5 py-1.5 text-[11px] font-semibold text-bv-text hover:border-[#0645E8] hover:text-[#0645E8] dark:hover:text-[#00B8CF]"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t(language, 'showRouteBtn')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function StopAutocomplete({
  id,
  value,
  placeholder,
  options,
  onChange,
  onSelect,
}: {
  id: string;
  value: string;
  placeholder: string;
  options: StopSummary[];
  onChange: (val: string) => void;
  onSelect: (stop: StopSummary) => void;
}) {
  return (
    <div className="relative">
      <input
        id={id}
        name={id}
        type="text"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-10 w-full rounded-lg border border-bv-border bg-bv-bg px-3 text-xs sm:text-sm text-bv-text placeholder:text-bv-muted focus:border-[#0645E8] focus:bg-bv-surface focus:outline-none"
      />
      {options.length > 0 && (
        <ul className="absolute left-0 right-0 top-11 z-40 max-h-48 overflow-y-auto divide-y divide-bv-border rounded-lg border border-bv-border bg-bv-surface shadow-xl">
          {options.map((stop) => (
            <li key={stop.stopId}>
              <button
                type="button"
                onClick={() => onSelect(stop)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-bv-bg"
              >
                <span className="font-semibold text-bv-text">{stop.stopName}</span>
                <span className="text-[10px] text-bv-muted">{t('en', 'busStopLabel')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
