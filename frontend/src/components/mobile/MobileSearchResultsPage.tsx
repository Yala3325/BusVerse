import { ArrowLeft, ArrowRight, Bus, MapPin, Navigation, SlidersHorizontal } from 'lucide-react';
import { type RefObject, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '@/components/StateViews';
import { fetchJourneyOptions, searchStops } from '@/services/journeyApi';
import { fetchRouteDetail, fetchTripDetail } from '@/services/routesApi';
import type {
  BusCategory,
  JourneyLeg,
  JourneyOption,
  Language,
  RouteDetail,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import { computeRouteArcLengths, haversineMeters } from '@/utils/roadMatch';

const RadarViewport = lazy(() => import('@/components/RadarViewport'));

interface MobileSearchResultsPageProps {
  language: Language;
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  journeyDate: string;
  vehicles: VehicleObservation[];
  onBack: () => void;
  onEditSearch: () => void;
  onTrackBus: (leg: JourneyLeg) => void;
  onOpenBusDetails: (busId: string, leg?: JourneyLeg) => void;
}

type CategoryFilterKey = 'all' | 'ordinary' | 'express' | 'deluxe' | BusCategory;

function formatClock(raw: string | null): string {
  if (!raw) return '--:--';
  const parts = raw.split(':');
  if (parts.length < 2) return raw;
  const h = Number(parts[0]);
  const m = parts[1];
  if (!Number.isFinite(h)) return raw;
  return `${String(h % 24).padStart(2, '0')}:${m}`;
}

function formatDuration(minutes: number | null, minShort: string): string | null {
  if (minutes === null) return null;
  if (minutes < 60) return `${minutes} ${minShort}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDateHeading(iso: string, language: Language): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

function matchesFilter(cat: string | null | undefined, filter: CategoryFilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'ordinary') return cat === 'pallevelugu';
  if (filter === 'deluxe') return cat === 'ultra_deluxe' || cat === 'super_luxury';
  return cat === filter;
}

/**
 * Mobile Page 2 — Search Results (/results):
 * Top bar (back arrow, From -> To, date & count, Edit search), horizontal category chips,
 * white bus cards with orange left border when selected, Track bus & View map actions,
 * and embedded interactive route map preview below initial results.
 */
export function MobileSearchResultsPage({
  language,
  fromStopId,
  toStopId,
  fromName,
  toName,
  journeyDate,
  vehicles,
  onBack,
  onEditSearch,
  onTrackBus,
  onOpenBusDetails,
}: MobileSearchResultsPageProps) {
  const mapRef = useRef<RadarViewportHandle>(null) as RefObject<RadarViewportHandle>;
  const mapPreviewSectionRef = useRef<HTMLElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [options, setOptions] = useState<JourneyOption[]>([]);
  const [filterKey, setFilterKey] = useState<CategoryFilterKey>('all');
  const [showAllResults, setShowAllResults] = useState(false);
  const [selectedCardIdx, setSelectedCardIdx] = useState<number>(0);

  const [routeOverlay, setRouteOverlay] = useState<RouteDetail | null>(null);
  const [routeFitToken, setRouteFitToken] = useState(0);
  const [originCoord, setOriginCoord] = useState<StopSummary | null>(null);
  const [destCoord, setDestCoord] = useState<StopSummary | null>(null);
  const [selectedRouteDistanceKm, setSelectedRouteDistanceKm] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setShowAllResults(false);

    const resolveAndFetch = async () => {
      try {
        let resolvedFromId = fromStopId;
        let resolvedToId = toStopId;
        let resolvedFromName = fromName;
        let resolvedToName = toName;

        const [fromMatches, toMatches] = await Promise.all([
          searchStops(fromName || fromStopId).catch(() => []),
          searchStops(toName || toStopId).catch(() => []),
        ]);

        if (active && fromMatches.length > 0) {
          setOriginCoord(fromMatches[0]);
          if (!resolvedFromId || resolvedFromId === resolvedFromName) {
            resolvedFromId = fromMatches[0].stopId;
          }
          resolvedFromName = fromMatches[0].stopName;
        }
        if (active && toMatches.length > 0) {
          setDestCoord(toMatches[0]);
          if (!resolvedToId || resolvedToId === resolvedToName) {
            resolvedToId = toMatches[0].stopId;
          }
          resolvedToName = toMatches[0].stopName;
        }

        const list = await fetchJourneyOptions(
          resolvedFromId,
          resolvedToId,
          resolvedFromName,
          resolvedToName,
          journeyDate,
        );
        if (!active) return;
        setOptions(list);
        setSelectedCardIdx(0);

        const firstLeg = list[0]?.legs.find((l) => l.mode !== 'walk') ?? list[0]?.legs[0];
        if (firstLeg && firstLeg.tripId !== 'walk') {
          void loadRouteForLeg(firstLeg, active);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load matching buses.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    const loadRouteForLeg = async (leg: JourneyLeg, isStillActive: boolean) => {
      try {
        const detail =
          leg.tripId && leg.tripId !== 'walk'
            ? await fetchTripDetail(leg.tripId).catch(() =>
                leg.routeId ? fetchRouteDetail(leg.routeId) : null,
              )
            : leg.routeId
              ? await fetchRouteDetail(leg.routeId)
              : null;

        if (!isStillActive || !detail) return;
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);

        if (detail.geometry.length >= 2) {
          const arc = computeRouteArcLengths(detail.geometry);
          const km = arc[arc.length - 1] / 1000;
          if (km > 0.5) setSelectedRouteDistanceKm(Math.round(km));
        }
      } catch {
        // Leave map at available endpoints if route detail cannot load.
      }
    };

    void resolveAndFetch();
    return () => {
      active = false;
    };
  }, [fromStopId, toStopId, fromName, toName, journeyDate]);

  const filteredOptions = useMemo(() => {
    return options.filter((opt) => {
      const mainLeg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
      return matchesFilter(mainLeg?.busCategory, filterKey);
    });
  }, [options, filterKey]);

  const extraCategories = useMemo(() => {
    const present = new Set<BusCategory>();
    for (const opt of options) {
      const leg = opt.legs.find((l) => l.mode !== 'walk');
      const c = leg?.busCategory as BusCategory | undefined;
      if (c && !['pallevelugu', 'express', 'ultra_deluxe', 'unclassified'].includes(c)) {
        present.add(c);
      }
    }
    return Array.from(present);
  }, [options]);

  const filterChips: Array<{ id: CategoryFilterKey; label: string }> = [
    { id: 'all', label: t(language, 'allCategories') },
    { id: 'ordinary', label: language === 'te' ? 'ఆర్డినరీ' : 'Ordinary' },
    { id: 'express', label: getCategoryLabel(language, 'express') },
    { id: 'deluxe', label: language === 'te' ? 'డీలక్స్' : 'Deluxe' },
    ...extraCategories.map((c) => ({ id: c as CategoryFilterKey, label: getCategoryLabel(language, c) })),
  ];

  const handleSelectPreview = async (idx: number, leg: JourneyLeg, scrollToMap: boolean) => {
    setSelectedCardIdx(idx);
    try {
      const detail =
        leg.tripId && leg.tripId !== 'walk'
          ? await fetchTripDetail(leg.tripId).catch(() =>
              leg.routeId ? fetchRouteDetail(leg.routeId) : null,
            )
          : leg.routeId
            ? await fetchRouteDetail(leg.routeId)
            : null;
      if (detail) {
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
      }
    } catch {
      // Keep current overlay if route fetch fails
    }
    if (scrollToMap) {
      mapPreviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const fallbackDistanceKm =
    originCoord && destCoord
      ? Math.round(
          haversineMeters(
            originCoord.longitude,
            originCoord.latitude,
            destCoord.longitude,
            destCoord.latitude,
          ) / 1000,
        )
      : null;

  const visibleLimit = showAllResults ? filteredOptions.length : Math.min(3, filteredOptions.length);
  const initialOptions = filteredOptions.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredOptions.length - visibleLimit);

  const selectedOpt = filteredOptions[selectedCardIdx] ?? filteredOptions[0] ?? null;
  const selectedLeg = selectedOpt?.legs.find((l) => l.mode !== 'walk') ?? selectedOpt?.legs[0] ?? null;

  const endpointMarkers =
    originCoord && destCoord
      ? {
          origin: {
            longitude: originCoord.longitude,
            latitude: originCoord.latitude,
            label: originCoord.stopName,
          },
          destination: {
            longitude: destCoord.longitude,
            latitude: destCoord.latitude,
            label: destCoord.stopName,
          },
        }
      : null;

  const mapVehicles = useMemo(() => {
    if (!selectedLeg?.routeId) return vehicles.filter((v) => v.freshness === 'fresh').slice(0, 120);
    const matching = vehicles.filter((v) => v.routeId === selectedLeg.routeId);
    return matching.length > 0 ? matching : [];
  }, [vehicles, selectedLeg?.routeId]);

  const titleRoute = `${fromName || fromStopId} → ${toName || toStopId}`;

  return (
    <div className="min-h-[calc(100dvh-56px)] bg-[#F8FAFC] pb-8">
      {/* Results Top Bar */}
      <div className="border-b border-[#CBD5E1] bg-white px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#0B1534] hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-bold text-[#0B1534]">{titleRoute}</h1>
            <p className="truncate text-xs text-[#475569]">
              {formatDateHeading(journeyDate, language)} ·{' '}
              {loading
                ? t(language, 'loadingText')
                : `${filteredOptions.length} ${language === 'te' ? 'బస్సులు' : 'buses'}`}
            </p>
          </div>

          <button
            type="button"
            onClick={onEditSearch}
            className="min-h-[44px] shrink-0 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0645E8] hover:bg-[#F8FAFC]"
          >
            {language === 'te' ? 'మార్చు' : 'Edit search'}
          </button>
        </div>

        {/* Horizontal Filter Chips */}
        <div className="mt-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </span>
          {filterChips.map((chip) => {
            const active = filterKey === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilterKey(chip.id);
                  setSelectedCardIdx(0);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0645E8] text-white'
                    : 'border border-[#CBD5E1] bg-white text-[#0B1534]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto max-w-lg px-4 pt-4 space-y-4">
        {errorMsg && <ErrorBanner message={errorMsg} />}

        {loading ? (
          <LoadingSkeleton label={t(language, 'loadingText')} />
        ) : filteredOptions.length === 0 ? (
          <EmptyState
            title={t(language, 'noResultsTitle')}
            body={t(language, 'noJourneysFound')}
          />
        ) : (
          <>
            {/* Initial Bus Result Cards */}
            <ul className="space-y-3">
              {initialOptions.map((opt, idx) => {
                const mainLeg = opt.legs.find((l) => l.mode !== 'walk') ?? opt.legs[0];
                const lastLeg = opt.legs[opt.legs.length - 1] ?? mainLeg;
                if (!mainLeg) return null;

                const isSelected = idx === selectedCardIdx;
                const matchedVehicle = mainLeg.liveVehicleId
                  ? vehicles.find((v) => v.vehicleId === mainLeg.liveVehicleId) ?? null
                  : null;
                const serviceLabel =
                  mainLeg.serviceNumber ||
                  mainLeg.shortName ||
                  mainLeg.liveRegistration ||
                  t(language, 'apsrtcBusLabel');
                const categoryText =
                  mainLeg.busCategory && mainLeg.busCategory !== 'unclassified'
                    ? getCategoryLabel(language, mainLeg.busCategory as BusCategory)
                    : null;
                const depotName = matchedVehicle?.depot ?? null;
                const durationText = formatDuration(
                  opt.totalDurationMinutes,
                  t(language, 'minutesShort'),
                );
                const distanceText =
                  isSelected && selectedRouteDistanceKm
                    ? `${selectedRouteDistanceKm} km`
                    : fallbackDistanceKm
                      ? `~${fallbackDistanceKm} km`
                      : null;

                return (
                  <li
                    key={`${mainLeg.tripId}-${idx}`}
                    className={`rounded-[12px] border bg-white p-3.5 shadow-sm transition-colors ${
                      isSelected
                        ? 'border-[#CBD5E1] border-l-4 border-l-[#FF7900]'
                        : 'border-[#CBD5E1]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (mainLeg.liveVehicleId) {
                          onOpenBusDetails(mainLeg.liveVehicleId, mainLeg);
                        } else {
                          void handleSelectPreview(idx, mainLeg, false);
                        }
                      }}
                      className="w-full text-left space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
                              isSelected
                                ? 'bg-[#FF7900]/15 text-[#FF7900]'
                                : 'bg-[#DBEAFE] text-[#0645E8]'
                            }`}
                          >
                            <Bus className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-[#0B1534]">
                              {serviceLabel}
                            </p>
                            {depotName && (
                              <p className="truncate text-[11px] font-medium text-[#475569]">
                                {depotName} {t(language, 'depotLabel')}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                          {categoryText && (
                            <span className="rounded-md bg-[#DBEAFE] px-2 py-0.5 text-[11px] font-semibold text-[#0645E8]">
                              {categoryText}
                            </span>
                          )}
                          {opt.kind === 'transfer' && (
                            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              {t(language, 'oneTransfer')}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Timings & Source/Dest */}
                      <div className="flex items-center justify-between gap-2 border-t border-[#CBD5E1]/60 pt-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-base font-bold text-[#0B1534]">
                            <span>{formatClock(mainLeg.departureTime)}</span>
                            <ArrowRight className="h-3.5 w-3.5 text-[#0645E8]" aria-hidden="true" />
                            <span>{formatClock(lastLeg.arrivalTime)}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[#475569]">
                            {mainLeg.fromStopName} → {lastLeg.toStopName}
                          </p>
                        </div>

                        <div className="shrink-0 text-right text-xs font-semibold text-[#0B1534]">
                          {durationText && <p>{durationText}</p>}
                          {distanceText && <p className="text-[11px] text-[#475569]">{distanceText}</p>}
                        </div>
                      </div>
                    </button>

                    {/* Action Buttons */}
                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => onTrackBus(mainLeg)}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] bg-[#0645E8] px-3 text-xs font-bold text-white hover:opacity-95"
                      >
                        <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{language === 'te' ? 'బస్సు ట్రాక్' : 'Track bus'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleSelectPreview(idx, mainLeg, true)}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#0B1534] hover:border-[#0645E8] hover:text-[#0645E8]"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#0645E8]" aria-hidden="true" />
                        <span>{language === 'te' ? 'మ్యాప్ చూడండి' : 'View map'}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {!showAllResults && remainingCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllResults(true)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-[10px] border border-[#CBD5E1] bg-white text-xs font-bold text-[#0645E8] shadow-sm hover:bg-[#F8FAFC]"
              >
                {language === 'te'
                  ? `మరో ${remainingCount} బస్సులను చూడండి`
                  : `View all ${filteredOptions.length} buses (+${remainingCount} more)`}
              </button>
            )}

            {/* Embedded Route Map Preview below initial results */}
            <section
              ref={mapPreviewSectionRef}
              aria-label="Route map preview"
              className="rounded-[12px] border border-[#CBD5E1] bg-white overflow-hidden shadow-sm"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#CBD5E1] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B1534] truncate">
                    {selectedLeg
                      ? `${selectedLeg.serviceNumber || selectedLeg.shortName || ''} · ${titleRoute}`
                      : titleRoute}
                  </p>
                  <p className="text-[11px] text-[#475569]">
                    {selectedRouteDistanceKm
                      ? `${selectedRouteDistanceKm} km · ${routeOverlay?.stops.length ?? 0} stops`
                      : `${routeOverlay?.stops.length ?? 0} stops`}
                  </p>
                </div>
                {selectedLeg && (
                  <button
                    type="button"
                    onClick={() => onTrackBus(selectedLeg)}
                    className="shrink-0 rounded-lg bg-[#DBEAFE] px-2.5 py-1 text-[11px] font-bold text-[#0645E8]"
                  >
                    {language === 'te' ? 'లైవ్ మ్యాప్' : 'Open full map'}
                  </button>
                )}
              </div>

              <div className="relative h-[280px] w-full">
                <Suspense fallback={<LoadingSkeleton label={t(language, 'mapLoading')} />}>
                  <RadarViewport
                    ref={mapRef}
                    language={language}
                    theme="light"
                    viewMode="2d"
                    vehicles={mapVehicles}
                    totalUnfilteredCount={vehicles.length}
                    selectedVehicleId={selectedLeg?.liveVehicleId ?? null}
                    routeOverlay={routeOverlay}
                    endpointMarkers={endpointMarkers}
                    endpointPalette="mobile"
                    routeFitToken={routeFitToken}
                    isFollowing={false}
                    feedErrorMessage={null}
                    statusMessage={null}
                    onSelectVehicle={(vid) => onOpenBusDetails(vid, selectedLeg ?? undefined)}
                    onStopFollowing={() => {}}
                    onClearRouteOverlay={() => setRouteOverlay(null)}
                    onClearFilters={() => {}}
                    onRetryFeed={() => {}}
                    onOpenAttribution={() => {}}
                  />
                </Suspense>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
