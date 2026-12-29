import { MotionConfig } from 'framer-motion';
import {
  Component,
  type ReactNode,
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AttributionModal } from '@/components/AttributionModal';
import { JourneyFinderPage } from '@/components/JourneyFinderPage';
import { LiveRadarPage } from '@/components/LiveRadarPage';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { LoadingSkeleton } from '@/components/StateViews';
import { TopNavbar } from '@/components/TopNavbar';
import { TransitExplorerPage } from '@/components/TransitExplorerPage';
import { WorkspacePanels } from '@/components/WorkspacePanels';
import { useLanguage } from '@/hooks/useLanguage';
import { useLiveVehicles } from '@/hooks/useLiveVehicles';
import { useSavedItems } from '@/hooks/useSavedItems';
import { useTheme } from '@/hooks/useTheme';
import { fetchDelayPrediction } from '@/services/predictApi';
import { fetchRouteDetail, fetchTripDetail } from '@/services/routesApi';
import type {
  BusCategory,
  DelayPrediction,
  NavTab,
  RouteDetail,
  RouteSummary,
  SavedItem,
  StopSummary,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { t } from '@/utils/i18n';
import { filterVehicles, type FreshnessFilter } from '@/utils/vehicleFilters';

const Bus3DExplorer = lazy(() => import('@/components/Bus3DExplorer'));

class Scene3DErrorBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

/**
 * BusVerse Application Root:
 * - Compact TopNavbar with new orbital-pin BusVerse brand, 5 workspaces, EN/TE, and Light/Dark theme
 * - Default Journey Finder landing page (40% verified services list + 60% live MapLibre map)
 * - Live Radar, Transit Explorer, Nearby Stops, Saved Routes, and lazy 3D Coach view
 * - Mobile-first (360px+) layout with MobileBottomNav (Home | Live | Nearby | Saved)
 */
export function App() {
  const [theme, toggleTheme] = useTheme();
  const [language, toggleLanguage] = useLanguage();
  const { items: savedItems, removeItem, toggleItem } = useSavedItems();
  const {
    vehicles,
    feedStatus,
    connectionState,
    isLoading: feedLoading,
    frontendErrorKind,
    nextReconnectInSec,
    refreshNow,
  } = useLiveVehicles();

  const mapRef = useRef<RadarViewportHandle>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('journey');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<BusCategory[]>([]);
  const [freshnessFilter, setFreshnessFilter] = useState<FreshnessFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [coach3DOpen, setCoach3DOpen] = useState(false);
  const [mapHint, setMapHint] = useState<string | null>(null);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [routeOverlay, setRouteOverlay] = useState<RouteDetail | null>(null);
  const [routeFitToken, setRouteFitToken] = useState(0);
  const [selectedBusRoute, setSelectedBusRoute] = useState<RouteDetail | null>(null);
  const [preselectedRoute, setPreselectedRoute] = useState<RouteDetail | null>(null);
  const [delayPrediction, setDelayPrediction] = useState<DelayPrediction | null>(null);

  const filteredVehicles = useMemo(
    () =>
      filterVehicles(vehicles, {
        query: searchQuery,
        categories: selectedCategories,
        freshness: freshnessFilter,
      }),
    [vehicles, searchQuery, selectedCategories, freshnessFilter],
  );

  const selectedBus = useMemo(
    () => vehicles.find((bus) => bus.vehicleId === selectedVehicleId) ?? null,
    [vehicles, selectedVehicleId],
  );

  // Fetch gated ML delay prediction when a bus is selected or receives a new observation.
  useEffect(() => {
    if (!selectedBus) {
      setDelayPrediction(null);
      return;
    }
    const controller = new AbortController();
    void fetchDelayPrediction(selectedBus, controller.signal).then((pred) => {
      if (!controller.signal.aborted) {
        setDelayPrediction(pred);
      }
    });
    return () => controller.abort();
  }, [selectedBus?.vehicleId, selectedBus?.observedAt]);

  // Automatically fetch verified GTFS trip/route geometry + stops when selecting a bus.
  const fitOnLoadVehicleRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedBus || (!selectedBus.tripId && !selectedBus.routeId)) {
      setSelectedBusRoute(null);
      return;
    }
    let active = true;
    const busId = selectedBus.vehicleId;
    const loader = selectedBus.tripId
      ? fetchTripDetail(selectedBus.tripId).catch(() =>
          selectedBus.routeId ? fetchRouteDetail(selectedBus.routeId) : null,
        )
      : fetchRouteDetail(selectedBus.routeId!);

    void loader
      .then((detail) => {
        if (!active || !detail) return;
        setSelectedBusRoute(detail);
        setRouteOverlay(detail);
        if (fitOnLoadVehicleRef.current !== busId) {
          fitOnLoadVehicleRef.current = busId;
          setRouteFitToken((n) => n + 1);
        }
      })
      .catch(() => {
        if (active) setSelectedBusRoute(null);
      });

    return () => {
      active = false;
    };
  }, [selectedBus?.vehicleId, selectedBus?.tripId, selectedBus?.routeId]);

  const feedErrorMessage =
    !feedLoading && feedStatus?.state === 'unavailable'
      ? feedStatus.message ?? t(language, 'feedUnavailableBanner')
      : null;

  const toggleCategory = (category: BusCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category],
    );
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setSelectedCategories([]);
    setFreshnessFilter('all');
  };

  const handleSelectBus = (bus: VehicleObservation) => {
    setCoach3DOpen(false);
    setSelectedVehicleId(bus.vehicleId);
    setIsFollowing(false);
    if (bus.longitude !== null && bus.latitude !== null) {
      window.setTimeout(() => {
        mapRef.current?.flyToLocation(bus.longitude!, bus.latitude!, 13);
      }, 60);
    }
  };

  const handleSelectBusById = (vehicleId: string) => {
    setCoach3DOpen(false);
    const match = vehicles.find((v) => v.vehicleId === vehicleId);
    if (match) {
      handleSelectBus(match);
    } else {
      setSelectedVehicleId(vehicleId);
      setIsFollowing(false);
    }
  };

  const handleSelectRoute = async (route: RouteSummary) => {
    try {
      const detail = await fetchRouteDetail(route.routeId);
      setCoach3DOpen(false);
      setSelectedVehicleId(null);
      setSelectedBusRoute(null);
      setPreselectedRoute(detail);
      setRouteOverlay(detail);
      setRouteFitToken((n) => n + 1);
      setActiveTab('radar');
    } catch {
      setActiveTab('explorer');
    }
  };

  const handleSelectStop = (stop: StopSummary) => {
    setCoach3DOpen(false);
    setActiveTab('radar');
    window.setTimeout(() => {
      mapRef.current?.flyToLocation(stop.longitude, stop.latitude, 14);
    }, 80);
  };

  const handleToggleSaveBus = (bus: VehicleObservation) => {
    toggleItem({
      id: `bus:${bus.vehicleId}`,
      kind: 'bus',
      label: bus.registrationNumber ?? bus.serviceNumber ?? t(language, 'apsrtcBusLabel'),
      subtitle:
        bus.routeOrigin && bus.routeDestination
          ? `${bus.routeOrigin} → ${bus.routeDestination}`
          : bus.serviceNumber ?? t(language, 'unknownValue'),
    });
  };

  const handleToggleSaveRoute = (route: RouteSummary) => {
    const label =
      route.shortName ||
      (route.originStop && route.destinationStop
        ? `${route.originStop} → ${route.destinationStop}`
        : route.longName || t(language, 'routeScheduleLabel'));
    const subtitle =
      route.originStop && route.destinationStop
        ? `${route.originStop} → ${route.destinationStop}`
        : route.longName || t(language, 'officialScheduleTag');
    toggleItem({
      id: `route:${route.routeId}`,
      kind: 'route',
      label,
      subtitle,
    });
  };

  const handleLocate = () => {
    if (!('geolocation' in navigator)) {
      setMapHint(t(language, 'geolocationUnsupported'));
      return;
    }
    setIsFollowing(false);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setMapHint(null);
        mapRef.current?.flyToLocation(position.coords.longitude, position.coords.latitude, 13, true);
      },
      () => {
        setMapHint(t(language, 'geolocationDenied'));
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleClearSelection = () => {
    fitOnLoadVehicleRef.current = null;
    setSelectedVehicleId(null);
    setSelectedBusRoute(null);
    setRouteOverlay(null);
    setIsFollowing(false);
  };

  const handleClearRouteOverlay = () => {
    setRouteOverlay(null);
    setSelectedBusRoute(null);
  };

  const handleViewJourneyRoute = async (tripId: string, routeId: string) => {
    try {
      const detail =
        tripId && tripId !== 'walk'
          ? await fetchTripDetail(tripId).catch(() =>
              routeId ? fetchRouteDetail(routeId) : null,
            )
          : routeId
            ? await fetchRouteDetail(routeId)
            : null;
      if (detail) {
        fitOnLoadVehicleRef.current = null;
        setSelectedVehicleId(null);
        setSelectedBusRoute(null);
        setPreselectedRoute(detail);
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
      }
    } catch {
      // Keep current map view on transient fetch errors.
    }
  };

  const handleTrackLiveJourneyBus = (vehicleId: string, tripId: string, routeId: string) => {
    fitOnLoadVehicleRef.current = vehicleId;
    setSelectedVehicleId(vehicleId);
    setIsFollowing(true);
    if (tripId && tripId !== 'walk') {
      void fetchTripDetail(tripId)
        .catch(() => (routeId ? fetchRouteDetail(routeId) : null))
        .then((detail) => {
          if (detail) {
            setSelectedBusRoute(detail);
            setRouteOverlay(detail);
            setRouteFitToken((n) => n + 1);
          }
        });
    } else if (routeId) {
      void fetchRouteDetail(routeId).then((detail) => {
        setSelectedBusRoute(detail);
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
      });
    }
  };

  const handleSelectSavedItem = (item: SavedItem) => {
    if (item.kind === 'bus' && item.id.startsWith('bus:')) {
      const id = item.id.slice(4);
      setActiveTab('radar');
      handleSelectBusById(id);
    } else if (item.kind === 'route' && item.id.startsWith('route:')) {
      void fetchRouteDetail(item.id.slice(6)).then((detail) => {
        setSelectedVehicleId(null);
        setSelectedBusRoute(null);
        setPreselectedRoute(detail);
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
        setActiveTab('radar');
      });
    }
  };

  const handleOpenTransitExplorer = () => {
    if (selectedBusRoute) {
      setPreselectedRoute(selectedBusRoute);
    }
    setCoach3DOpen(false);
    setActiveTab('explorer');
  };

  const isSelectedBusSaved =
    selectedBus !== null && savedItems.some((item) => item.id === `bus:${selectedBus.vehicleId}`);

  const liveCount = feedStatus?.reportedVehicleCount ?? vehicles.length;
  const usingCachedSnapshot =
    Boolean(feedStatus?.usingCachedSnapshot) ||
    connectionState === 'degraded' ||
    connectionState === 'reconnecting';

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-dvh w-full flex-col overflow-hidden bg-bv-bg text-bv-text">
        <TopNavbar
          language={language}
          theme={theme}
          activeTab={activeTab}
          connectionState={connectionState}
          liveCount={liveCount}
          feedStatus={feedStatus}
          frontendErrorKind={frontendErrorKind}
          nextReconnectInSec={nextReconnectInSec}
          onRetryFeed={() => void refreshNow()}
          savedCount={savedItems.length}
          onSelectTab={(tab) => {
            setCoach3DOpen(false);
            setActiveTab(tab);
          }}
          onToggleLanguage={toggleLanguage}
          onToggleTheme={toggleTheme}
        />

        <main className="relative flex flex-1 flex-col min-h-0 overflow-hidden pb-14 lg:pb-0">
          {coach3DOpen ? (
            <Scene3DErrorBoundary
              onError={() => {
                setCoach3DOpen(false);
                setMapHint(t(language, 'webglFallbackNotice'));
              }}
            >
              <Suspense fallback={<LoadingSkeleton label={t(language, 'loading3dScene')} theme={theme} />}>
                <Bus3DExplorer
                  language={language}
                  theme={theme}
                  vehicles={vehicles}
                  selectedVehicleId={selectedVehicleId}
                  routeOverlay={routeOverlay}
                  onSelectVehicle={handleSelectBusById}
                  onFallbackTo2D={(reason) => {
                    setCoach3DOpen(false);
                    if (reason) setMapHint(reason);
                  }}
                />
              </Suspense>
            </Scene3DErrorBoundary>
          ) : activeTab === 'journey' ? (
            <JourneyFinderPage
              language={language}
              theme={theme}
              viewMode={viewMode}
              vehicles={vehicles}
              selectedBus={selectedBus}
              selectedBusRoute={selectedBusRoute}
              delayPrediction={delayPrediction}
              routeOverlay={routeOverlay}
              routeFitToken={routeFitToken}
              isFollowing={isFollowing}
              isSaved={isSelectedBusSaved}
              usingCachedSnapshot={usingCachedSnapshot}
              feedErrorMessage={feedErrorMessage}
              statusMessage={mapHint}
              mapRef={mapRef}
              onToggleViewMode={() => setViewMode((prev) => (prev === '2d' ? '3d' : '2d'))}
              onLocate={handleLocate}
              onResetMap={() => {
                setIsFollowing(false);
                setMapHint(null);
                mapRef.current?.resetView();
              }}
              onSelectBusById={handleSelectBusById}
              onStopFollowing={() => setIsFollowing(false)}
              onToggleFollow={() => setIsFollowing((prev) => !prev)}
              onToggleSaveBus={handleToggleSaveBus}
              onClearSelection={handleClearSelection}
              onClearRouteOverlay={handleClearRouteOverlay}
              onRetryFeed={() => void refreshNow()}
              onOpenAttribution={() => setAttributionOpen(true)}
              onOpenTransitExplorer={handleOpenTransitExplorer}
              onOpen3DCoach={() => setCoach3DOpen(true)}
              onViewJourneyRoute={(tripId, routeId) => void handleViewJourneyRoute(tripId, routeId)}
              onTrackLiveJourneyBus={handleTrackLiveJourneyBus}
            />
          ) : activeTab === 'radar' ? (
            <LiveRadarPage
              language={language}
              theme={theme}
              viewMode={viewMode}
              connectionState={connectionState}
              searchQuery={searchQuery}
              vehicles={vehicles}
              filteredVehicles={filteredVehicles}
              selectedBus={selectedBus}
              selectedBusRoute={selectedBusRoute}
              delayPrediction={delayPrediction}
              routeOverlay={routeOverlay}
              routeFitToken={routeFitToken}
              selectedCategories={selectedCategories}
              freshnessFilter={freshnessFilter}
              isFollowing={isFollowing}
              isSaved={isSelectedBusSaved}
              usingCachedSnapshot={usingCachedSnapshot}
              feedErrorMessage={feedErrorMessage}
              statusMessage={mapHint}
              mapRef={mapRef}
              onSearchChange={setSearchQuery}
              onToggleCategory={toggleCategory}
              onClearCategories={() => setSelectedCategories([])}
              onChangeFreshness={setFreshnessFilter}
              onClearAllFilters={clearAllFilters}
              onSelectBus={handleSelectBus}
              onSelectBusById={handleSelectBusById}
              onSelectRoute={(route) => void handleSelectRoute(route)}
              onSelectStop={handleSelectStop}
              onToggleViewMode={() => setViewMode((prev) => (prev === '2d' ? '3d' : '2d'))}
              onLocate={handleLocate}
              onResetMap={() => {
                setIsFollowing(false);
                setMapHint(null);
                mapRef.current?.resetView();
              }}
              onStopFollowing={() => setIsFollowing(false)}
              onToggleFollow={() => setIsFollowing((prev) => !prev)}
              onToggleSaveBus={handleToggleSaveBus}
              onClearSelection={handleClearSelection}
              onClearRouteOverlay={handleClearRouteOverlay}
              onRetryFeed={() => void refreshNow()}
              onOpenAttribution={() => setAttributionOpen(true)}
              onOpenTransitExplorer={handleOpenTransitExplorer}
              onOpen3DCoach={() => setCoach3DOpen(true)}
            />
          ) : activeTab === 'explorer' ? (
            <TransitExplorerPage
              language={language}
              vehicles={vehicles}
              savedItems={savedItems}
              selectedBus={selectedBus}
              busRoute={selectedBusRoute}
              delayPrediction={delayPrediction}
              preselectedRoute={preselectedRoute}
              isFollowing={isFollowing}
              isSaved={isSelectedBusSaved}
              usingCachedSnapshot={usingCachedSnapshot}
              onToggleFollow={() => setIsFollowing((prev) => !prev)}
              onToggleSaveBus={handleToggleSaveBus}
              onToggleSaveRoute={handleToggleSaveRoute}
              onShowRouteOnRadar={(detail) => {
                setPreselectedRoute(detail);
                setRouteOverlay(detail);
                setRouteFitToken((n) => n + 1);
                setActiveTab('radar');
              }}
              onTrackOnRadar={() => {
                setIsFollowing(true);
                setActiveTab('radar');
              }}
              onSelectBusById={handleSelectBusById}
              onClearPreselectedRoute={() => setPreselectedRoute(null)}
              onBackToRadar={() => setActiveTab('radar')}
            />
          ) : (
            <WorkspacePanels
              language={language}
              idPrefix={activeTab}
              activeTab={activeTab === 'nearby' ? 'nearby' : 'saved'}
              vehicles={vehicles}
              savedItems={savedItems}
              preselectedRoute={preselectedRoute}
              onRemoveSaved={removeItem}
              onToggleSaveRoute={handleToggleSaveRoute}
              onShowRouteOnMap={(detail) => {
                setRouteOverlay(detail);
                setRouteFitToken((n) => n + 1);
                setActiveTab('radar');
              }}
              onClearPreselectedRoute={() => setPreselectedRoute(null)}
              onSelectNearbyBus={(vehicleId) => {
                handleSelectBusById(vehicleId);
                setActiveTab('radar');
              }}
              onSelectJourneyRoute={(tripId, routeId) => {
                void handleViewJourneyRoute(tripId, routeId);
                setActiveTab('journey');
              }}
              onTrackLiveBus={(vehicleId, tripId, routeId) => {
                handleTrackLiveJourneyBus(vehicleId, tripId, routeId);
                setActiveTab('radar');
              }}
              onSelectSavedItem={handleSelectSavedItem}
            />
          )}
        </main>

        <MobileBottomNav
          language={language}
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setCoach3DOpen(false);
            setActiveTab(tab);
          }}
        />

        <AttributionModal
          language={language}
          isOpen={attributionOpen}
          onClose={() => setAttributionOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
