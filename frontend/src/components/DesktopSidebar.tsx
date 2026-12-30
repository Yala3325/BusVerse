import { ArrowLeftRight, Bookmark, Bus, Languages, Route } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { searchRoutes } from '@/services/routesApi';
import type {
  BusCategory,
  FeedConnectionState,
  Language,
  RouteSummary,
  SavedItem,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import { getCategoryLabel, t } from '@/utils/i18n';
import type { FreshnessFilter } from '@/utils/vehicleFilters';
import { BrandLogo } from './BrandLogo';
import { FeedStatusBadge } from './FeedStatusBadge';
import { SearchBarWithResults } from './SearchBarWithResults';
import { EmptyState, LoadingSkeleton } from './StateViews';

export type SidebarTab = 'buses' | 'routes';
export type SecondaryDrawerMode = 'routes_list' | 'planner' | 'saved';

const CATEGORY_FILTER_ORDER: BusCategory[] = [
  'express',
  'pallevelugu',
  'super_luxury',
  'ultra_deluxe',
  'indra',
  'garuda',
  'amaravathi',
  'electric',
];

const INITIAL_VISIBLE_BUSES = 100;

interface DesktopSidebarProps {
  language: Language;
  connectionState: FeedConnectionState;
  reportedVehicleCount: number | null;
  activeTab: SidebarTab;
  routesSubView: SecondaryDrawerMode;
  searchQuery: string;
  vehicles: VehicleObservation[];
  filteredVehicles: VehicleObservation[];
  selectedVehicleId: string | null;
  selectedCategories: BusCategory[];
  freshnessFilter: FreshnessFilter;
  savedItems: SavedItem[];
  onToggleLanguage: () => void;
  onSelectTab: (tab: SidebarTab) => void;
  onSelectRoutesSubView: (mode: SecondaryDrawerMode) => void;
  onSearchChange: (q: string) => void;
  onToggleCategory: (category: BusCategory) => void;
  onClearCategories: () => void;
  onChangeFreshness: (next: FreshnessFilter) => void;
  onSelectBus: (bus: VehicleObservation) => void;
  onSelectRoute: (route: RouteSummary) => void;
  onSelectStop: (stop: StopSummary) => void;
  onRemoveSaved: (id: string) => void;
  onSelectSavedItem: (item: SavedItem) => void;
}

/**
 * Left desktop sidebar (~20% viewport width, white #FFFFFF surface) matching the BusVerse design:
 * Brand header, Search ("Search bus, route or stop"), Live Buses / Routes tabs,
 * category filters, and scrollable verified APSRTC bus/route rows.
 */
export function DesktopSidebar({
  language,
  connectionState,
  reportedVehicleCount,
  activeTab,
  routesSubView,
  searchQuery,
  vehicles,
  filteredVehicles,
  selectedVehicleId,
  selectedCategories,
  freshnessFilter,
  savedItems,
  onToggleLanguage,
  onSelectTab,
  onSelectRoutesSubView,
  onSearchChange,
  onToggleCategory,
  onClearCategories,
  onChangeFreshness,
  onSelectBus,
  onSelectRoute,
  onSelectStop,
  onRemoveSaved,
  onSelectSavedItem,
}: DesktopSidebarProps) {
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_BUSES);
  const [routesList, setRoutesList] = useState<RouteSummary[]>([]);
  const [routesLoading, setRoutesLoading] = useState(false);

  // Reset pagination when filters change.
  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_BUSES);
  }, [searchQuery, selectedCategories, freshnessFilter]);

  // Fetch verified GTFS routes when viewing the Routes tab.
  useEffect(() => {
    if (activeTab !== 'routes' || routesSubView !== 'routes_list') return;
    let active = true;
    setRoutesLoading(true);
    const timer = window.setTimeout(() => {
      searchRoutes(searchQuery)
        .then((rows) => {
          if (active) setRoutesList(rows);
        })
        .catch(() => {
          if (active) setRoutesList([]);
        })
        .finally(() => {
          if (active) setRoutesLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeTab, routesSubView, searchQuery]);

  // Sort fresh GPS buses first, then entries with verified origin/destination & service number.
  const orderedBuses = useMemo(() => {
    const score = (b: VehicleObservation): number => {
      let s = b.freshness === 'fresh' ? 10 : b.freshness === 'stale' ? 4 : 0;
      if (b.serviceNumber) s += 3;
      if (b.routeOrigin && b.routeDestination) s += 2;
      if (b.vehicleId === selectedVehicleId) s += 50;
      return s;
    };
    return [...filteredVehicles].sort((a, b) => score(b) - score(a));
  }, [filteredVehicles, selectedVehicleId]);

  const displayedBuses = useMemo(
    () => orderedBuses.slice(0, visibleLimit),
    [orderedBuses, visibleLimit],
  );

  // Surface All + Express + Pallevelugu + any verified category present in the feed.
  const availableCategories = useMemo(() => {
    const present = new Set(vehicles.map((v) => v.busCategory));
    return CATEGORY_FILTER_ORDER.filter(
      (cat) => cat === 'express' || cat === 'pallevelugu' || present.has(cat),
    );
  }, [vehicles]);

  return (
    <aside
      aria-label="BusVerse sidebar"
      className="hidden lg:flex w-[22%] xl:w-[20%] min-w-[308px] max-w-[380px] shrink-0 flex-col border-r border-[#E5E7EB] bg-white text-[#111827]"
    >
      {/* Top Header: Brand + Language + Live Feed Indicator */}
      <div className="border-b border-[#E5E7EB] px-4 py-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <BrandLogo language={language} />
          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label="Switch language"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 text-[11px] font-semibold text-[#111827] hover:border-[#211675] hover:text-[#211675]"
          >
            <Languages className="h-3 w-3" aria-hidden="true" />
            <span>{t(language, 'switchLanguage')}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <FeedStatusBadge
            state={connectionState}
            language={language}
            liveCount={reportedVehicleCount ?? vehicles.length}
          />
          <button
            type="button"
            onClick={() =>
              onChangeFreshness(freshnessFilter === 'fresh' ? 'all' : 'fresh')
            }
            aria-pressed={freshnessFilter === 'fresh'}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              freshnessFilter === 'fresh'
                ? 'border-[#1746D1] bg-blue-50 text-[#1746D1]'
                : 'border-[#E5E7EB] bg-white text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            {freshnessFilter === 'fresh' ? t(language, 'freshLabel') : t(language, 'allFreshness')}
          </button>
        </div>

        <SearchBarWithResults
          id="desktop-bus-search"
          language={language}
          value={searchQuery}
          results={filteredVehicles}
          onChange={onSearchChange}
          onSelectBus={onSelectBus}
          onSelectRoute={onSelectRoute}
          onSelectStop={onSelectStop}
        />

        <button
          type="button"
          onClick={() => {
            onSelectTab('routes');
            onSelectRoutesSubView('planner');
          }}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] text-xs font-semibold text-[#211675] hover:border-[#211675] hover:bg-indigo-50/50"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t(language, 'planTripShortcut')}</span>
        </button>
      </div>

      {/* Primary Two Navigation Tabs: Live Buses & Routes */}
      <div
        role="tablist"
        aria-label="Primary sections"
        className="grid grid-cols-2 border-b border-[#E5E7EB] bg-white"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'buses'}
          onClick={() => onSelectTab('buses')}
          className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition-colors ${
            activeTab === 'buses'
              ? 'border-[#211675] text-[#211675]'
              : 'border-transparent text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <Bus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t(language, 'tabLiveBuses')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'routes'}
          onClick={() => onSelectTab('routes')}
          className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition-colors ${
            activeTab === 'routes'
              ? 'border-[#211675] text-[#211675]'
              : 'border-transparent text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <Route className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t(language, 'tabRoutes')}</span>
        </button>
      </div>

      {/* Tab Body */}
      {activeTab === 'buses' ? (
        <>
          {/* Compact Category Filter Strip */}
          <div className="border-b border-[#E5E7EB] px-3 py-2.5 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={selectedCategories.length === 0}
                onClick={onClearCategories}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  selectedCategories.length === 0
                    ? 'border-[#211675] bg-[#211675] text-white'
                    : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {t(language, 'allCategories')}
              </button>

              {availableCategories.map((category) => {
                const selected = selectedCategories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onToggleCategory(category)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selected
                        ? 'border-[#211675] bg-[#211675] text-white'
                        : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    {getCategoryLabel(language, category)}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] font-medium text-[#6B7280]">
              {t(language, 'showingCount')} {filteredVehicles.length.toLocaleString()}{' '}
              {t(language, 'ofCount')} {vehicles.length.toLocaleString()}
            </p>
          </div>

          {/* Scrollable List of Available Live Buses */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB]">
            {connectionState === 'loading' && vehicles.length === 0 ? (
              <LoadingSkeleton label={t(language, 'loadingText')} />
            ) : displayedBuses.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={t(language, 'noResultsTitle')}
                  body={t(language, 'noResultsBody')}
                />
              </div>
            ) : (
              <>
                {displayedBuses.map((bus) => {
                  const isSelected = bus.vehicleId === selectedVehicleId;
                  const unknown = t(language, 'unknownValue');
                  const serviceLabel =
                    bus.serviceNumber ||
                    bus.registrationNumber ||
                    (bus.busCategory !== 'unclassified'
                      ? getCategoryLabel(language, bus.busCategory)
                      : t(language, 'apsrtcBusLabel'));
                  const sourceDest =
                    bus.routeOrigin && bus.routeDestination
                      ? `${bus.routeOrigin} → ${bus.routeDestination}`
                      : bus.upcomingStopName ?? unknown;
                  const catLabel =
                    bus.busCategory === 'unclassified'
                      ? t(language, 'apsrtcBusLabel')
                      : getCategoryLabel(language, bus.busCategory);
                  const plateOrDepot = bus.registrationNumber ?? bus.depot ?? unknown;
                  const freshnessDot =
                    bus.freshness === 'fresh'
                      ? 'bg-emerald-500'
                      : bus.freshness === 'stale'
                        ? 'bg-amber-500'
                        : 'bg-red-500';

                  return (
                    <button
                      key={bus.vehicleId}
                      type="button"
                      onClick={() => onSelectBus(bus)}
                      aria-pressed={isSelected}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-orange-50/90 border-l-4 border-l-[#F97316]'
                          : 'hover:bg-[#F9FAFB] border-l-4 border-l-transparent'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                          isSelected
                            ? 'bg-[#F97316] text-white'
                            : 'bg-blue-50 text-[#1746D1]'
                        }`}
                        aria-hidden="true"
                      >
                        <Bus className="h-3.5 w-3.5" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-bold text-[#111827]">
                            {serviceLabel}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                            <span className={`h-1.5 w-1.5 rounded-full ${freshnessDot}`} />
                            {catLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-[#6B7280]">
                          {sourceDest}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#6B7280]">
                          <span className="truncate">{plateOrDepot}</span>
                          {bus.speedKmh !== null && (
                            <span className="font-semibold text-[#111827]">
                              {bus.speedKmh.toFixed(0)} km/h
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {orderedBuses.length > visibleLimit && (
                  <div className="p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 100)}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] py-2 text-xs font-semibold text-[#211675] hover:bg-gray-100"
                    >
                      Show more ({(orderedBuses.length - visibleLimit).toLocaleString()} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        /* Routes Tab Content + Optional Tools Switcher */
        <div className="flex flex-1 flex-col min-h-0">
          <div className="flex items-center gap-1 border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2">
            {(
              [
                ['routes_list', t(language, 'tabRoutes')],
                ['planner', t(language, 'navPlanner')],
                ['saved', `${t(language, 'navSaved')} (${savedItems.length})`],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onSelectRoutesSubView(mode)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  routesSubView === mode
                    ? 'bg-[#211675] text-white'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {routesSubView === 'routes_list' && (
            <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB]">
              {routesLoading ? (
                <LoadingSkeleton label={t(language, 'loadingText')} />
              ) : routesList.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title={t(language, 'noResultsTitle')}
                    body={t(language, 'noResultsBody')}
                    icon={<Route className="h-5 w-5" aria-hidden="true" />}
                  />
                </div>
              ) : (
                routesList.map((route) => {
                  const activeOnRoute = vehicles.filter(
                    (v) => v.routeId === route.routeId,
                  ).length;
                  const routeTitle =
                    route.originStop && route.destinationStop
                      ? `${route.originStop} → ${route.destinationStop}`
                      : route.longName || t(language, 'routeScheduleLabel');
                  const serviceBadge = route.shortName.trim();
                  return (
                    <button
                      key={route.routeId}
                      type="button"
                      onClick={() => onSelectRoute(route)}
                      className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-[#F9FAFB]"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-[#211675]">
                        <Route className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-bold text-[#111827]">
                            {routeTitle}
                          </span>
                          {activeOnRoute > 0 && (
                            <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1746D1]">
                              {activeOnRoute} live
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-[#6B7280]">
                          {serviceBadge
                            ? `${t(language, 'serviceLabelPrefix')} ${serviceBadge}`
                            : `${route.tripCount} ${t(language, 'gtfsTripsLabel')}`}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {routesSubView === 'planner' && (
            <div className="p-4 text-xs text-[#6B7280]">
              <p className="font-semibold text-[#111827]">{t(language, 'nearbyTitle')}</p>
              <p className="mt-1">
                Opened in workspace view alongside map stops and direct/transfer schedules.
              </p>
            </div>
          )}

          {routesSubView === 'saved' && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {savedItems.length === 0 ? (
                <EmptyState
                  title={t(language, 'savedEmptyTitle')}
                  body={t(language, 'savedEmptyBody')}
                  icon={<Bookmark className="h-5 w-5" aria-hidden="true" />}
                />
              ) : (
                savedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSavedItem(item)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-semibold text-[#111827]">{item.label}</p>
                      <p className="truncate text-[11px] text-[#6B7280]">{item.subtitle}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSaved(item.id)}
                      className="rounded px-2 py-1 text-[11px] font-medium text-[#6B7280] hover:text-red-600"
                    >
                      {t(language, 'removeSaved')}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
