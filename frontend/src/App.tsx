import { MotionConfig } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import {
  Component,
  type ReactNode,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AttributionModal } from '@/components/AttributionModal';
import { InstallAppSheet } from '@/components/InstallAppSheet';
import { JourneyFinderPage } from '@/components/JourneyFinderPage';
import { LiveRadarPage } from '@/components/LiveRadarPage';
import type { RadarViewportHandle } from '@/components/RadarViewport';
import { SplashScreen, shouldShowEntrySplash } from '@/components/SplashScreen';
import { LoadingSkeleton } from '@/components/StateViews';
import { TopNavbar } from '@/components/TopNavbar';
import { MobileHeader } from '@/components/mobile/MobileHeader';
import {
  MobileJourneySearchPage,
  type MobileSearchDraft,
} from '@/components/mobile/MobileJourneySearchPage';
import { MobileSearchResultsPage } from '@/components/mobile/MobileSearchResultsPage';

const TransitExplorerPage = lazy(() =>
  import('@/components/TransitExplorerPage').then((m) => ({ default: m.TransitExplorerPage })),
);
const WorkspacePanels = lazy(() =>
  import('@/components/WorkspacePanels').then((m) => ({ default: m.WorkspacePanels })),
);
const MobileLiveMapPage = lazy(() =>
  import('@/components/mobile/MobileLiveMapPage').then((m) => ({ default: m.MobileLiveMapPage })),
);
const MobileBusDetailsPage = lazy(() =>
  import('@/components/mobile/MobileBusDetailsPage').then((m) => ({ default: m.MobileBusDetailsPage })),
);
const MobileAboutPage = lazy(() =>
  import('@/components/mobile/MobileSecondaryPages').then((m) => ({ default: m.MobileAboutPage })),
);
const MobileRecentSearchesPage = lazy(() =>
  import('@/components/mobile/MobileSecondaryPages').then((m) => ({
    default: m.MobileRecentSearchesPage,
  })),
);
const MobileSettingsPage = lazy(() =>
  import('@/components/mobile/MobileSecondaryPages').then((m) => ({ default: m.MobileSettingsPage })),
);
import { useLanguage } from '@/hooks/useLanguage';
import { useLiveVehicles } from '@/hooks/useLiveVehicles';
import {
  getAsiaKolkataTodayIso,
  useIsDesktop,
  useMobileRouter,
} from '@/hooks/useMobileRouter';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { useRecentSearches } from '@/hooks/useRecentSearches';
import { useSavedItems } from '@/hooks/useSavedItems';
import { useTheme } from '@/hooks/useTheme';
import { fetchDelayPrediction } from '@/services/predictApi';
import { fetchRouteDetail, fetchTripDetail } from '@/services/routesApi';
import type {
  BusCategory,
  DelayPrediction,
  JourneyLeg,
  NavTab,
  RouteDetail,
  RouteSummary,
  SavedItem,
  StopSummary,
  VehicleObservation,
  ViewMode,
} from '@/types/transit';
import { t } from '@/utils/i18n';
import { filterVehicles, isAvailableVehicle, type FreshnessFilter } from '@/utils/vehicleFilters';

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
 * Sanchari Yatra Application Root:
 * - Desktop (>=1024px): White TopNavbar, Journey Finder split layout, Live Radar, Transit Explorer, Nearby, Saved, and 3D Coach.
 * - Mobile (<1024px): 4-page Sanchari Yatra mobile website (/, /results, /live, /bus/:id) with white MobileHeader + Hamburger drawer,
 *   map-free countryside hero homepage (/), History API navigation, and zero bottom navigation bar.
 */
export function App() {
  const [showSplash, setShowSplash] = useState<boolean>(() => shouldShowEntrySplash());
  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);
  const isDesktop = useIsDesktop();
  const pwaInstall = usePwaInstall();
  const { route: mobileRoute, navigate: mobileNavigate, goBack: mobileGoBack } = useMobileRouter();
  const [theme, toggleTheme] = useTheme();
  const [language, toggleLanguage] = useLanguage();
  const { items: savedItems, removeItem, toggleItem, clearAll: clearSavedItems } = useSavedItems();
  const {
    recentJourneys,
    recentStops,
    recordJourney,
    recordStop,
    removeJourney,
    clearRecentJourneys,
    clearAllHistory,
  } = useRecentSearches();
  const {
    vehicles,
    liveStats,
    feedStatus,
    connectionState,
    isLoading: feedLoading,
    frontendErrorKind,
    nextReconnectInSec,
    refreshNow,
    hydrateVehicleRoute,
  } = useLiveVehicles();

  const mapRef = useRef<RadarViewportHandle>(null);
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window === 'undefined') return 'journey';
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/live' || path.startsWith('/bus/')) return 'radar';
    if (path === '/explorer' || path === '/routes') return 'explorer';
    if (path === '/nearby') return 'nearby';
    if (path === '/saved') return 'saved';
    return 'journey';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<BusCategory[]>([]);
  const [freshnessFilter, setFreshnessFilter] = useState<FreshnessFilter>('all');
  const [motionFilter, setMotionFilter] = useState<'all' | 'moving' | 'stationary' | 'unknown' | 'delayed' | 'unavailable'>('all');
  const [acOnly, setAcOnly] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [coach3DOpen, setCoach3DOpen] = useState(false);
  const [mapHint, setMapHint] = useState<string | null>(null);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [requestedRouteParam, setRequestedRouteParam] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('route');
  });
  const [requestedBusParam, setRequestedBusParam] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(window.location.search).get('bus');
    if (p) return p;
    const clean = window.location.pathname.replace(/\/+$/, '');
    return clean.startsWith('/bus/') ? decodeURIComponent(clean.slice('/bus/'.length)) : null;
  });
  const [userLocation, setUserLocation] = useState<{ longitude: number; latitude: number } | null>(
    null,
  );
  const [isFollowing, setIsFollowing] = useState(false);
  const [routeOverlay, setRouteOverlay] = useState<RouteDetail | null>(null);
  const [routeFitToken, setRouteFitToken] = useState(0);
  const [selectedBusRoute, setSelectedBusRoute] = useState<RouteDetail | null>(null);
  const [preselectedRoute, setPreselectedRoute] = useState<RouteDetail | null>(null);
  const [delayPrediction, setDelayPrediction] = useState<DelayPrediction | null>(null);

  // Preserved mobile search draft across Back / Edit search navigation
  const [mobileDraft, setMobileDraft] = useState<MobileSearchDraft>(() => {
    const p = mobileRoute.params;
    return {
      fromQuery: p.get('fromName') ?? p.get('from') ?? '',
      toQuery: p.get('toName') ?? p.get('to') ?? '',
      fromStop: null,
      toStop: null,
      journeyDate: p.get('date') || getAsiaKolkataTodayIso(),
    };
  });

  // Synchronize direct URL refreshes on both desktop & mobile (/live, /bus/:id, /results, etc.)
  useEffect(() => {
    const busParam = mobileRoute.busId ?? mobileRoute.params.get('bus');
    const routeParam = mobileRoute.params.get('route');
    setRequestedBusParam(busParam);
    setRequestedRouteParam(routeParam);

    if (busParam && selectedVehicleId !== busParam) {
      setSelectedVehicleId(busParam);
    }

    if (mobileRoute.page === 'live' && routeParam) {
      if (routeOverlay?.route.routeId !== routeParam) {
        void fetchRouteDetail(routeParam)
          .then((detail) => {
            setRouteOverlay(detail);
            setRouteFitToken((n) => n + 1);
          })
          .catch(() => {
            // Preserve active route filter & show honest unavailable notice even if route detail is 404/502.
          });
      }
    }

    if (!isDesktop && mobileRoute.page === 'results') {
      const f = mobileRoute.params.get('fromName') ?? mobileRoute.params.get('from');
      const tDest = mobileRoute.params.get('toName') ?? mobileRoute.params.get('to');
      const d = mobileRoute.params.get('date');
      if (f || tDest || d) {
        setMobileDraft((prev) => ({
          ...prev,
          fromQuery: f ?? prev.fromQuery,
          toQuery: tDest ?? prev.toQuery,
          journeyDate: d || prev.journeyDate || getAsiaKolkataTodayIso(),
        }));
      }
    }
  }, [isDesktop, mobileRoute.fullPath]);

  const availableVehicles = useMemo(
    () => vehicles.filter(isAvailableVehicle),
    [vehicles],
  );

  const filteredVehicles = useMemo(() => {
    const sourceList =
      motionFilter === 'delayed' || motionFilter === 'unavailable'
        ? vehicles
        : availableVehicles;
    return filterVehicles(sourceList, {
      query: searchQuery,
      categories: selectedCategories,
      freshness: freshnessFilter,
      motionFilter,
      acOnly,
    });
  }, [vehicles, availableVehicles, searchQuery, selectedCategories, freshnessFilter, motionFilter, acOnly]);

  const selectedBus = useMemo(
    () =>
      availableVehicles.find((bus) => bus.vehicleId === selectedVehicleId) ??
      vehicles.find((bus) => bus.vehicleId === selectedVehicleId) ??
      null,
    [availableVehicles, vehicles, selectedVehicleId],
  );

  // Mode 3 (/live?bus=<id>): center camera once loaded on direct URL entry or browser refresh
  const centeredBusUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedBusParam || !selectedBus) return;
    if (selectedBus.latitude === null || selectedBus.longitude === null) return;
    if (centeredBusUrlRef.current === requestedBusParam) return;
    centeredBusUrlRef.current = requestedBusParam;
    if (selectedBus.freshness === 'fresh') {
      setIsFollowing(true);
    }
    window.setTimeout(() => {
      mapRef.current?.flyToLocation(selectedBus.longitude!, selectedBus.latitude!, 13.5);
    }, 120);
  }, [requestedBusParam, selectedBus?.vehicleId, selectedBus?.latitude, selectedBus?.longitude]);

  // Fetch gated ML delay prediction when a bus is selected on desktop.
  useEffect(() => {
    if (!selectedBus || !isDesktop) {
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
  }, [selectedBus?.vehicleId, selectedBus?.observedAt, isDesktop]);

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
        hydrateVehicleRoute(busId, detail);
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
    setMotionFilter('all');
    setAcOnly(false);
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
    const match = availableVehicles.find((v) => v.vehicleId === vehicleId);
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
      if (isDesktop) {
        setActiveTab('radar');
      } else {
        mobileNavigate(`/live?route=${encodeURIComponent(route.routeId)}`);
      }
    } catch {
      if (isDesktop) setActiveTab('explorer');
    }
  };

  const handleSelectStop = (stop: StopSummary) => {
    setCoach3DOpen(false);
    if (isDesktop) {
      setActiveTab('radar');
    } else if (mobileRoute.page !== 'live') {
      mobileNavigate('/live');
    }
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

  // Silently adopt user's GPS center on mount if geolocation permission is already granted.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    let active = true;
    const loadGrantedPosition = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (active) {
            setUserLocation({
              longitude: pos.coords.longitude,
              latitude: pos.coords.latitude,
            });
          }
        },
        () => {
          // Ignore silent geolocation read errors cleanly.
        },
        { enableHighAccuracy: false, maximumAge: 120_000, timeout: 6000 },
      );
    };

    if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
      void navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (active && status.state === 'granted') {
            loadGrantedPosition();
          }
        })
        .catch(() => {
          // Permissions API unsupported; wait for explicit Locate action.
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleLocate = () => {
    if (!('geolocation' in navigator)) {
      setMapHint(t(language, 'geolocationUnsupported'));
      return;
    }
    setIsFollowing(false);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setMapHint(null);
        setUserLocation({
          longitude: position.coords.longitude,
          latitude: position.coords.latitude,
        });
        mapRef.current?.flyToLocation(position.coords.longitude, position.coords.latitude, 11.2, true);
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
    setRequestedRouteParam(null);
    if (window.location.pathname === '/live' && window.location.search.includes('route=')) {
      if (isDesktop) {
        window.history.pushState(null, '', '/live');
      } else {
        mobileNavigate('/live', { replace: true });
      }
    }
  };

  const handleShowAllBuses = () => {
    fitOnLoadVehicleRef.current = null;
    centeredBusUrlRef.current = null;
    setRequestedRouteParam(null);
    setRequestedBusParam(null);
    setSelectedVehicleId(null);
    setSelectedBusRoute(null);
    setRouteOverlay(null);
    setIsFollowing(false);
    clearAllFilters();
    if (isDesktop) {
      setActiveTab('radar');
      window.history.pushState(null, '', '/live');
    } else {
      mobileNavigate('/live');
    }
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

  const handleTrackLiveJourneyBus = (vehicleId: string | null, tripId: string, routeId: string) => {
    if (vehicleId) {
      fitOnLoadVehicleRef.current = vehicleId;
      setSelectedVehicleId(vehicleId);
      setRequestedBusParam(vehicleId);
      setRequestedRouteParam(null);
      setIsFollowing(true);
    } else {
      fitOnLoadVehicleRef.current = null;
      setSelectedVehicleId(null);
      setRequestedBusParam(null);
      setRequestedRouteParam(routeId || null);
      setIsFollowing(false);
    }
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
    if (isDesktop) {
      setCoach3DOpen(false);
      setActiveTab('radar');
      const nextUrl = vehicleId
        ? `/live?bus=${encodeURIComponent(vehicleId)}`
        : routeId
          ? `/live?route=${encodeURIComponent(routeId)}`
          : '/live';
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.pushState(null, '', nextUrl);
      }
    }
  };

  const handleMobileTrackLeg = (leg: JourneyLeg) => {
    if (leg.liveVehicleId) {
      handleTrackLiveJourneyBus(leg.liveVehicleId, leg.tripId, leg.routeId);
      mobileNavigate(`/live?bus=${encodeURIComponent(leg.liveVehicleId)}`);
      return;
    }
    const targetRoute = leg.routeId || leg.serviceNumber || leg.shortName || '';
    setRequestedRouteParam(targetRoute || null);
    setRequestedBusParam(null);
    void handleViewJourneyRoute(leg.tripId, leg.routeId);
    const routeParam = targetRoute ? `?route=${encodeURIComponent(targetRoute)}` : '';
    mobileNavigate(`/live${routeParam}`);
  };

  const handleSelectSavedItem = (item: SavedItem) => {
    if (item.kind === 'journey' && (item.fromName || item.fromStopId) && (item.toName || item.toStopId)) {
      const today = getAsiaKolkataTodayIso();
      if (isDesktop) {
        setActiveTab('journey');
      } else {
        const qs = new URLSearchParams({
          from: item.fromStopId ?? item.fromName ?? '',
          to: item.toStopId ?? item.toName ?? '',
          fromName: item.fromName ?? item.fromStopId ?? '',
          toName: item.toName ?? item.toStopId ?? '',
          date: today,
        });
        mobileNavigate(`/results?${qs.toString()}`);
      }
      return;
    }
    if (item.kind === 'bus' && item.id.startsWith('bus:')) {
      const id = item.id.slice(4);
      if (isDesktop) {
        setActiveTab('radar');
        handleSelectBusById(id);
      } else {
        handleSelectBusById(id);
        mobileNavigate(`/live?bus=${encodeURIComponent(id)}`);
      }
    } else if (item.kind === 'route' && item.id.startsWith('route:')) {
      const rid = item.id.slice(6);
      void fetchRouteDetail(rid).then((detail) => {
        setSelectedVehicleId(null);
        setSelectedBusRoute(null);
        setPreselectedRoute(detail);
        setRouteOverlay(detail);
        setRouteFitToken((n) => n + 1);
        if (isDesktop) {
          setActiveTab('radar');
        } else {
          mobileNavigate(`/live?route=${encodeURIComponent(rid)}`);
        }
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

  // BUG-001: Header Fresh GPS badge must display ONLY strict freshGPS (never combined with delayed/stale).
  const liveCount =
    vehicles.length > 0
      ? liveStats.freshGPS
      : feedStatus?.freshVehicleCount ?? 0;
  const usingCachedSnapshot =
    Boolean(feedStatus?.usingCachedSnapshot) ||
    connectionState === 'degraded' ||
    connectionState === 'reconnecting';

  const handleToggleSaveLeg = (leg: JourneyLeg) => {
    if (leg.liveVehicleId) {
      const liveMatch = availableVehicles.find((v) => v.vehicleId === leg.liveVehicleId);
      if (liveMatch) {
        handleToggleSaveBus(liveMatch);
        return;
      }
    }
    toggleItem({
      id: `route:${leg.routeId}`,
      kind: 'route',
      label: leg.serviceNumber || leg.shortName || `${leg.fromStopName} → ${leg.toStopName}`,
      subtitle: `${leg.fromStopName} → ${leg.toStopName}`,
    });
  };

  // Mobile (<1024px) Dedicated Responsive Flow
  if (!isDesktop) {
    const mobileFromId =
      mobileRoute.params.get('from') ??
      mobileDraft.fromStop?.stopId ??
      mobileDraft.fromQuery;
    const mobileToId =
      mobileRoute.params.get('to') ??
      mobileDraft.toStop?.stopId ??
      mobileDraft.toQuery;
    const mobileFromName =
      mobileRoute.params.get('fromName') ??
      mobileDraft.fromStop?.stopName ??
      mobileDraft.fromQuery;
    const mobileToName =
      mobileRoute.params.get('toName') ??
      mobileDraft.toStop?.stopName ??
      mobileDraft.toQuery;
    const mobileDate =
      mobileRoute.params.get('date') ||
      mobileDraft.journeyDate ||
      getAsiaKolkataTodayIso();

    return (
      <MotionConfig reducedMotion="user">
        {showSplash && <SplashScreen onComplete={handleSplashComplete} />}
        <div className="min-h-dvh w-full bg-bv-bg text-bv-text">
          <MobileHeader
            language={language}
            theme={theme}
            activePage={mobileRoute.page}
            savedCount={savedItems.length}
            showInstallOption={pwaInstall.showInstallOption}
            onInstallApp={() => void pwaInstall.triggerInstall()}
            onNavigate={(to) => mobileNavigate(to)}
            onToggleLanguage={toggleLanguage}
          />

          <main className="w-full">
            <Suspense fallback={<LoadingSkeleton label={t(language, 'loadingText')} />}>
            {mobileRoute.page === 'home' && (
              <MobileJourneySearchPage
                language={language}
                draft={mobileDraft}
                recentJourneys={recentJourneys}
                recentStops={recentStops}
                savedItems={savedItems}
                vehicles={vehicles}
                liveStats={liveStats}
                connectionState={connectionState}
                onUpdateDraft={setMobileDraft}
                onRemoveSavedItem={removeItem}
                onSelectSavedItem={handleSelectSavedItem}
                onSubmitSearch={(resolved) => {
                  if (resolved.fromStop) recordStop(resolved.fromStop);
                  if (resolved.toStop) recordStop(resolved.toStop);
                  recordJourney({
                    fromQuery: resolved.fromStop?.stopName ?? resolved.fromQuery,
                    toQuery: resolved.toStop?.stopName ?? resolved.toQuery,
                    fromStopId: resolved.fromStop?.stopId ?? null,
                    toStopId: resolved.toStop?.stopId ?? null,
                  });
                  const qs = new URLSearchParams({
                    from: resolved.fromStop?.stopId ?? resolved.fromQuery,
                    to: resolved.toStop?.stopId ?? resolved.toQuery,
                    fromName: resolved.fromStop?.stopName ?? resolved.fromQuery,
                    toName: resolved.toStop?.stopName ?? resolved.toQuery,
                    date: resolved.journeyDate,
                  });
                  mobileNavigate(`/results?${qs.toString()}`);
                }}
                onSelectRecentJourney={(item) => {
                  const qs = new URLSearchParams({
                    from: item.fromStopId ?? item.fromQuery,
                    to: item.toStopId ?? item.toQuery,
                    fromName: item.fromQuery,
                    toName: item.toQuery,
                    date: mobileDraft.journeyDate,
                  });
                  setMobileDraft((prev) => ({
                    ...prev,
                    fromQuery: item.fromQuery,
                    toQuery: item.toQuery,
                  }));
                  mobileNavigate(`/results?${qs.toString()}`);
                }}
                onDeleteRecentJourney={removeJourney}
                onOpenLiveMap={() => mobileNavigate('/live')}
                onOpenNearbyStops={() => mobileNavigate('/nearby')}
                onOpenRecentJourneys={() => mobileNavigate('/recent')}
              />
            )}

            {mobileRoute.page === 'results' && (
              <MobileSearchResultsPage
                language={language}
                fromStopId={mobileFromId}
                toStopId={mobileToId}
                fromName={mobileFromName}
                toName={mobileToName}
                journeyDate={mobileDate}
                vehicles={availableVehicles}
                savedItems={savedItems}
                onBack={() => mobileGoBack('/')}
                onEditSearch={() => mobileNavigate('/')}
                onTrackBus={handleMobileTrackLeg}
                onToggleSaveLeg={handleToggleSaveLeg}
                onToggleSaveCorridor={({ fromStopId, toStopId, fromName, toName }) => {
                  toggleItem({
                    id: `journey:${fromName.toLowerCase()}->${toName.toLowerCase()}`,
                    kind: 'journey',
                    label: `${fromName} → ${toName}`,
                    subtitle: `${fromStopId} → ${toStopId}`,
                    fromStopId,
                    toStopId,
                    fromName,
                    toName,
                  });
                }}
                onOpenBusDetails={(busId, leg) => {
                  if (leg) {
                    handleTrackLiveJourneyBus(busId, leg.tripId, leg.routeId);
                  } else {
                    handleSelectBusById(busId);
                  }
                  mobileNavigate(`/bus/${encodeURIComponent(busId)}`);
                }}
              />
            )}

            {mobileRoute.page === 'live' && (
              <MobileLiveMapPage
                language={language}
                connectionState={connectionState}
                feedStatus={feedStatus}
                frontendErrorKind={frontendErrorKind}
                nextReconnectInSec={nextReconnectInSec}
                searchQuery={searchQuery}
                selectedCategories={selectedCategories}
                motionFilter={motionFilter}
                acOnly={acOnly}
                viewMode={viewMode}
                vehicles={vehicles}
                filteredVehicles={filteredVehicles}
                liveStats={liveStats}
                selectedBus={selectedBus}
                selectedBusRoute={selectedBusRoute}
                routeOverlay={routeOverlay}
                requestedRouteParam={requestedRouteParam}
                requestedBusId={requestedBusParam}
                routeFitToken={routeFitToken}
                isFollowing={isFollowing}
                usingCachedSnapshot={usingCachedSnapshot}
                rangeCenter={userLocation}
                statusMessage={mapHint}
                mapRef={mapRef}
                onSearchChange={setSearchQuery}
                onToggleCategory={toggleCategory}
                onClearCategories={() => {
                  setSelectedCategories([]);
                  setAcOnly(false);
                }}
                onChangeMotionFilter={setMotionFilter}
                onToggleAcOnly={() => setAcOnly((prev) => !prev)}
                onToggleViewMode={() => setViewMode((prev) => (prev === '2d' ? '3d' : '2d'))}
                onSelectBus={handleSelectBus}
                onSelectBusById={handleSelectBusById}
                onSelectRoute={(r) => void handleSelectRoute(r)}
                onSelectStop={handleSelectStop}
                onLocate={handleLocate}
                onResetMap={() => {
                  setIsFollowing(false);
                  setMapHint(null);
                  mapRef.current?.resetView();
                }}
                onStopFollowing={() => setIsFollowing(false)}
                onToggleFollow={() => setIsFollowing((prev) => !prev)}
                onClearRouteOverlay={handleClearRouteOverlay}
                onShowAllBuses={handleShowAllBuses}
                onClearFilters={clearAllFilters}
                onRetryFeed={() => void refreshNow()}
                onOpenAttribution={() => setAttributionOpen(true)}
                onOpenBusDetails={(busId) =>
                  mobileNavigate(`/bus/${encodeURIComponent(busId)}`)
                }
              />
            )}

            {mobileRoute.page === 'bus' && (
              <MobileBusDetailsPage
                language={language}
                busId={mobileRoute.busId ?? selectedVehicleId ?? ''}
                bus={selectedBus}
                busRoute={selectedBusRoute}
                isSaved={isSelectedBusSaved}
                isFollowing={isFollowing}
                usingCachedSnapshot={usingCachedSnapshot}
                onBack={() => mobileGoBack('/live')}
                onToggleSaveBus={handleToggleSaveBus}
                onFollowOnLiveMap={(bus) => {
                  fitOnLoadVehicleRef.current = bus.vehicleId;
                  setSelectedVehicleId(bus.vehicleId);
                  setIsFollowing(true);
                  mobileNavigate(`/live?bus=${encodeURIComponent(bus.vehicleId)}`);
                }}
                onViewRouteMap={(bus) => {
                  setSelectedVehicleId(bus.vehicleId);
                  setIsFollowing(false);
                  mobileNavigate(`/live?bus=${encodeURIComponent(bus.vehicleId)}`);
                }}
              />
            )}

            {(mobileRoute.page === 'nearby' || mobileRoute.page === 'saved') && (
              <div className="min-h-[calc(100dvh-60px)] bg-bv-bg">
                <div className="flex items-center gap-2 border-b border-bv-border bg-bv-surface px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => mobileGoBack('/')}
                    aria-label="Back"
                    className="flex h-11 w-11 items-center justify-center rounded-[12px] text-bv-text"
                  >
                    <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <h1 className="text-lg font-bold text-bv-text">
                    {mobileRoute.page === 'nearby'
                      ? t(language, 'navNearby')
                      : language === 'te'
                        ? 'సేవ్ చేసిన బస్సులు'
                        : 'Saved Buses'}
                  </h1>
                </div>
                <WorkspacePanels
                  language={language}
                  idPrefix="mobile-page"
                  activeTab={mobileRoute.page === 'nearby' ? 'nearby' : 'saved'}
                  vehicles={availableVehicles}
                  savedItems={savedItems}
                  preselectedRoute={preselectedRoute}
                  onRemoveSaved={removeItem}
                  onToggleSaveRoute={handleToggleSaveRoute}
                  onShowRouteOnMap={(detail) => {
                    setRouteOverlay(detail);
                    setRouteFitToken((n) => n + 1);
                    mobileNavigate(`/live?route=${encodeURIComponent(detail.route.routeId)}`);
                  }}
                  onClearPreselectedRoute={() => setPreselectedRoute(null)}
                  onSelectNearbyBus={(vid) => {
                    handleSelectBusById(vid);
                    mobileNavigate(`/live?bus=${encodeURIComponent(vid)}`);
                  }}
                  onSelectJourneyRoute={(tripId, routeId) => {
                    void handleViewJourneyRoute(tripId, routeId);
                    mobileNavigate(`/live?route=${encodeURIComponent(routeId)}`);
                  }}
                  onTrackLiveBus={(vid, tripId, routeId) => {
                    handleTrackLiveJourneyBus(vid, tripId, routeId);
                    mobileNavigate(`/live?bus=${encodeURIComponent(vid)}`);
                  }}
                  onSelectSavedItem={handleSelectSavedItem}
                />
              </div>
            )}

            {mobileRoute.page === 'recent' && (
              <MobileRecentSearchesPage
                language={language}
                recentJourneys={recentJourneys}
                onBack={() => mobileGoBack('/')}
                onRemoveJourney={removeJourney}
                onClearAll={clearRecentJourneys}
                onSelectJourney={(item) => {
                  const today = getAsiaKolkataTodayIso();
                  const qs = new URLSearchParams({
                    from: item.fromStopId ?? item.fromQuery,
                    to: item.toStopId ?? item.toQuery,
                    fromName: item.fromQuery,
                    toName: item.toQuery,
                    date: today,
                  });
                  setMobileDraft((prev) => ({
                    ...prev,
                    fromQuery: item.fromQuery,
                    toQuery: item.toQuery,
                    journeyDate: today,
                  }));
                  mobileNavigate(`/results?${qs.toString()}`);
                }}
              />
            )}

            {mobileRoute.page === 'settings' && (
              <MobileSettingsPage
                language={language}
                theme={theme}
                onBack={() => mobileGoBack('/')}
                onToggleLanguage={toggleLanguage}
                onToggleTheme={toggleTheme}
                onClearLocalData={() => {
                  clearAllHistory();
                  clearSavedItems();
                }}
              />
            )}

            {mobileRoute.page === 'about' && (
              <MobileAboutPage
                language={language}
                onBack={() => mobileGoBack('/')}
                onOpenAttribution={() => setAttributionOpen(true)}
              />
            )}
            </Suspense>
          </main>

          <AttributionModal
            language={language}
            isOpen={attributionOpen}
            onClose={() => setAttributionOpen(false)}
          />
          <InstallAppSheet
            open={pwaInstall.iosSheetOpen}
            language={language}
            onClose={pwaInstall.closeIosSheet}
          />
        </div>
      </MotionConfig>
    );
  }

  // Desktop (>=1024px) Experience — Preserved Intact
  return (
    <MotionConfig reducedMotion="user">
      {showSplash && <SplashScreen onComplete={handleSplashComplete} />}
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
          canInstallApp={pwaInstall.canPromptNative}
          onInstallApp={() => void pwaInstall.triggerInstall()}
          onSelectTab={(tab) => {
            setCoach3DOpen(false);
            setActiveTab(tab);
            const targetPath =
              tab === 'radar'
                ? '/live'
                : tab === 'explorer'
                  ? '/explorer'
                  : tab === 'nearby'
                    ? '/nearby'
                    : tab === 'saved'
                      ? '/saved'
                      : '/';
            if (window.location.pathname !== targetPath) {
              window.history.pushState(null, '', targetPath);
            }
          }}
          onToggleLanguage={toggleLanguage}
          onToggleTheme={toggleTheme}
        />

        <main className="relative flex flex-1 flex-col min-h-0 overflow-hidden">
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
                  vehicles={availableVehicles}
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
              vehicles={availableVehicles}
              liveStats={liveStats}
              connectionState={connectionState}
              savedItems={savedItems}
              selectedBus={selectedBus}
              selectedBusRoute={selectedBusRoute}
              delayPrediction={delayPrediction}
              routeOverlay={routeOverlay}
              routeFitToken={routeFitToken}
              isFollowing={isFollowing}
              isSaved={isSelectedBusSaved}
              usingCachedSnapshot={usingCachedSnapshot}
              rangeCenter={userLocation}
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
              onOpenLiveRadar={() => {
                setCoach3DOpen(false);
                setActiveTab('radar');
                if (window.location.pathname !== '/live') {
                  window.history.pushState(null, '', '/live');
                }
              }}
              onOpenTransitExplorer={handleOpenTransitExplorer}
              onOpen3DCoach={() => setCoach3DOpen(true)}
              onViewJourneyRoute={(tripId, routeId) => void handleViewJourneyRoute(tripId, routeId)}
              onTrackLiveJourneyBus={handleTrackLiveJourneyBus}
              onSelectSavedItem={handleSelectSavedItem}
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
              liveStats={liveStats}
              selectedBus={selectedBus}
              selectedBusRoute={selectedBusRoute}
              delayPrediction={delayPrediction}
              routeOverlay={routeOverlay}
              requestedRouteParam={requestedRouteParam}
              requestedBusId={requestedBusParam}
              routeFitToken={routeFitToken}
              selectedCategories={selectedCategories}
              freshnessFilter={freshnessFilter}
              motionFilter={motionFilter}
              acOnly={acOnly}
              isFollowing={isFollowing}
              isSaved={isSelectedBusSaved}
              usingCachedSnapshot={usingCachedSnapshot}
              rangeCenter={userLocation}
              feedErrorMessage={feedErrorMessage}
              statusMessage={mapHint}
              mapRef={mapRef}
              onSearchChange={setSearchQuery}
              onToggleCategory={toggleCategory}
              onClearCategories={() => {
                setSelectedCategories([]);
                setAcOnly(false);
              }}
              onChangeFreshness={setFreshnessFilter}
              onChangeMotionFilter={setMotionFilter}
              onToggleAcOnly={() => setAcOnly((prev) => !prev)}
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
              onShowAllBuses={handleShowAllBuses}
              onRetryFeed={() => void refreshNow()}
              onOpenAttribution={() => setAttributionOpen(true)}
              onOpenTransitExplorer={handleOpenTransitExplorer}
              onOpen3DCoach={() => setCoach3DOpen(true)}
            />
          ) : activeTab === 'explorer' ? (
            <Suspense fallback={<LoadingSkeleton label={t(language, 'loadingText')} theme={theme} />}>
              <TransitExplorerPage
                language={language}
                vehicles={availableVehicles}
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
            </Suspense>
          ) : (
            <Suspense fallback={<LoadingSkeleton label={t(language, 'loadingText')} theme={theme} />}>
              <WorkspacePanels
                language={language}
                idPrefix={activeTab}
                activeTab={activeTab === 'nearby' ? 'nearby' : 'saved'}
                vehicles={availableVehicles}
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
            </Suspense>
          )}
        </main>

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
