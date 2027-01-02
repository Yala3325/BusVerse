import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { InstallAppSheet } from '@/components/InstallAppSheet';
import { FallbackRasterMap } from '@/components/FallbackRasterMap';
import { isIosSafariBrowser, isStandaloneInstalled } from '@/hooks/usePwaInstall';
import { SanchariYatraLogo } from '@/components/SanchariYatraLogo';
import {
  markEntrySplashSeen,
  shouldShowEntrySplash,
  SPLASH_SESSION_KEY,
  SplashScreen,
} from '@/components/SplashScreen';
import { reevaluateSnapshotFreshness } from '@/hooks/useLiveVehicles';
import {
  getAsiaKolkataTodayIso,
  getAsiaKolkataTomorrowIso,
  parseMobileLocation,
} from '@/hooks/useMobileRouter';
import {
  getBusAmenities,
  getBusBadgeColor,
  getBusCategory,
  getBusImage,
  getBusMarker,
  getBusPhoto,
  getGPSStatus,
  getVehicleAsset,
  normalizeBusCategory,
  normalizeBusType,
} from '@/utils/busCategories';
import {
  BUS_LIVERY_SPECS,
  buildTopViewBusSvg,
  getBusIconIdForCategory,
  getVehicleSize,
  resolveLiveryKey,
} from '@/utils/busSvgMarkers';
import { checkVercelLiveHealth, fetchLiveVehicles } from '@/services/liveApi';
import type { VehicleObservation } from '@/types/transit';
import {
  normalizePrimaryVehicles,
  normalizeRestFailover,
  normalizeTripUpdatesList,
} from '../../../api/_lib/apsrtc';
import { projectVehiclesTo3D } from '@/utils/geo3d';
import { getCategoryLabel, t, type TranslationKey } from '@/utils/i18n';
import { computeTripProgress, computeRouteArcLengths, matchPointToRoute, splitRouteAtDistance } from '@/utils/roadMatch';
import {
  filterVehicles,
  filterVehiclesForSelectedRoute,
  filterVehiclesWithinRange,
  isAvailableVehicle,
  isEligibleLiveVehicle,
} from '@/utils/vehicleFilters';
import { getOrderedMapStyles } from '@/utils/mapConfig';
import { computeVerifiedArrivalCountdown } from '@/utils/arrivalCountdown';
import {
  computeGpsAgeSeconds,
  formatGtfsClockIst,
  formatIstTime,
  parseAbsoluteTimestampMs,
} from '@/utils/formatTime';
import { searchIndexedStops, type EnrichedStopOption } from '@/utils/stopAutocomplete';
import {
  calculateLiveStatistics,
  DEFAULT_FRESH_THRESHOLD_SEC,
  normalizeSpeedKmh,
  normalizeVehicleData,
  parseGpsTimestampMs,
} from '@/utils/vehicleStats';
import { NormalizedVehicleStore } from '@/utils/vehicleStore';
import {
  fetchJourneySearch,
  fetchJourneySearchProgressive,
  SCHEDULE_UNAVAILABLE_ERROR,
} from '@/services/journeyApi';
import {
  fnv1a32,
  overlayLiveVehiclesOnSearchResponse,
  searchDirectTimetableIndexed,
} from '@/utils/directTimetableIndex';
import {
  buildScheduleCacheKey,
  clearMemoryTimetableCache,
  stripLiveFieldsFromSchedule,
} from '@/utils/timetableCache';
import {
  animateVehicle,
  getVehicleHeading,
  lerpAngleDeg,
  updateVehiclePosition,
  VehicleMotionEngine,
} from '@/utils/vehicleMotion';

const SAMPLE_VEHICLES: VehicleObservation[] = [
  {
    vehicleId: 'v1',
    registrationNumber: 'AP39Z0824',
    tripId: 'ICP2_1',
    routeId: 'icp2-ichapuram-ramachandrapuram',
    serviceNumber: 'ICP2',
    busCategory: 'super_luxury',
    ac: false,
    depot: 'ICHAPURAM',
    latitude: 19.0493,
    longitude: 84.63491,
    bearing: 44.7,
    speedKmh: 56.0,
    observedAt: '2026-12-28T10:20:22+00:00',
    receivedAt: '2026-12-28T10:22:37+00:00',
    freshness: 'fresh',
    currentStatus: 'IN_TRANSIT_TO',
    currentStopSequence: 29,
    upcomingStopId: '5331',
    upcomingStopDelaySec: 0,
    upcomingEtaAt: null,
    etaSource: null,
  },
  {
    vehicleId: 'v2',
    registrationNumber: null,
    tripId: null,
    routeId: null,
    serviceNumber: null,
    busCategory: 'unclassified',
    ac: null,
    depot: null,
    latitude: null,
    longitude: null,
    bearing: null,
    speedKmh: null,
    observedAt: null,
    receivedAt: '2026-12-28T10:22:37+00:00',
    freshness: 'unavailable',
    currentStatus: null,
    currentStopSequence: null,
    upcomingStopId: null,
    upcomingStopDelaySec: null,
    upcomingEtaAt: null,
    etaSource: null,
  },
];

describe('Sanchari Yatra core frontend utilities', () => {
  it('filters vehicles by search query, category, and GPS freshness', () => {
    expect(isAvailableVehicle(SAMPLE_VEHICLES[0])).toBe(true);
    expect(isAvailableVehicle(SAMPLE_VEHICLES[1])).toBe(false);

    expect(
      filterVehicles(SAMPLE_VEHICLES, { query: '', categories: [], freshness: 'all' }),
    ).toHaveLength(1);

    expect(
      filterVehicles(SAMPLE_VEHICLES, { query: 'AP39Z', categories: [], freshness: 'all' }),
    ).toHaveLength(1);

    expect(
      filterVehicles(SAMPLE_VEHICLES, {
        query: '',
        categories: ['super_luxury'],
        freshness: 'fresh',
      }),
    ).toHaveLength(1);

    expect(
      filterVehicles(SAMPLE_VEHICLES, {
        query: '',
        categories: ['garuda'],
        freshness: 'all',
      }),
    ).toHaveLength(0);

    // Depot or canceled vehicles must never count as available passenger buses
    const depotBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      vehicleId: 'v-depot',
      vehicleStatus: 'in_depot',
      isPassengerService: false,
    };
    const canceledBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      vehicleId: 'v-canceled',
      scheduleRelationship: 'CANCELED',
      isPassengerService: false,
    };
    expect(isAvailableVehicle(depotBus)).toBe(false);
    expect(isAvailableVehicle(canceledBus)).toBe(false);

    // Near 30 km filtering excludes buses further than 30 km unless explicitly selected
    const farBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      vehicleId: 'v-far',
      latitude: 16.5062,
      longitude: 80.648,
    };
    const withinRange = filterVehiclesWithinRange(
      [SAMPLE_VEHICLES[0], SAMPLE_VEHICLES[1], depotBus, canceledBus, farBus],
      84.63491,
      19.0493,
      30_000,
    );
    expect(withinRange).toHaveLength(1);
    expect(withinRange[0].vehicleId).toBe('v1');
  });

  it('rejects CANCELED / SKIPPED / depot buses in serverless normalizer and handles aborted journey searches', async () => {
    const nowSec = 1798623322;
    const env = normalizePrimaryVehicles(
      {
        header: { timestamp: String(nowSec) },
        entity: [
          {
            id: '30122026_ACTIVE_1',
            vehicle: {
              trip: {
                tripId: 'ACTIVE_1',
                startDate: '20261230',
                scheduleRelationship: 'SCHEDULED',
                routeId: 'r1',
              },
              position: { latitude: 16.5, longitude: 80.6, bearing: 90, speed: 12 },
              timestamp: String(nowSec - 20),
              vehicle: { id: '30122026_ACTIVE_1', licensePlate: 'AP39Z0001' },
            },
          },
          {
            id: '30122026_DEPOT_1',
            vehicle: {
              position: { latitude: 16.5, longitude: 80.6, bearing: 0, speed: 0 },
              timestamp: String(nowSec - 20),
              vehicle: { id: '30122026_DEPOT_1', licensePlate: 'AP39Z0002' },
            },
          },
        ],
      },
      {
        entity: [
          {
            id: 'tu-cancel',
            tripUpdate: {
              trip: {
                tripId: 'ACTIVE_1',
                startDate: '20261230',
                scheduleRelationship: 'CANCELED',
              },
              vehicle: { id: '30122026_ACTIVE_1' },
            },
          },
        ],
      },
      {
        v: {
          '30122026_ACTIVE_1': { service: 'EXPRESS', route: '100', trip: 'scheduled' },
          '30122026_DEPOT_1': { service: 'PALLEVELUGU', status: 'in_depot', trip: 'none' },
        },
      },
      null,
      nowSec,
    );

    expect(env.vehicles).toHaveLength(2);
    expect(env.vehicles[0].scheduleRelationship).toBe('CANCELED');
    expect(env.vehicles[0].isPassengerService).toBe(false);
    expect(env.vehicles[1].isPassengerService).toBe(false);

    const abortedController = new AbortController();
    abortedController.abort();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('Aborted', 'AbortError');
      }),
    );
    await expect(
      fetchJourneySearch('6021', '6361', 'Kadapa', 'Kalyandurgam', '2026-12-30', abortedController.signal),
    ).rejects.toThrow();
    vi.unstubAllGlobals();
  });

  it('projects only vehicles with genuine GPS coordinates into 3D space', () => {
    const projected = projectVehiclesTo3D(SAMPLE_VEHICLES, 'v1');
    expect(projected.anchor?.vehicleId).toBe('v1');
    expect(projected.items).toHaveLength(1);
    expect(projected.items[0].x).toBe(0);
    expect(projected.items[0].z).toBe(0);
  });

  it('maintains bilingual English and Telugu parity', () => {
    const keys: TranslationKey[] = [
      'brandName',
      'tagline',
      'feedUnavailable',
      'illustrative3dBadge',
      'mlDelayTitle',
      'mlDelayAwaiting',
      'mlDelayFailedGate',
      'mlDelayMissingDeps',
      'recenter3d',
    ];
    for (const key of keys) {
      expect(t('en', key).length).toBeGreaterThan(0);
      expect(t('te', key).length).toBeGreaterThan(0);
    }
    expect(t('en', 'brandName')).toBe('Sanchari Yatra');
    expect(t('te', 'brandName')).toBe('సంచారి యాత్ర');
    expect(getCategoryLabel('te', 'pallevelugu')).toBe('పల్లె వెలుగు');
  });

  it('snaps nearby GPS points onto verified route geometry and computes progress', () => {
    const snapped = matchPointToRoute(80.648, 16.5066, [
      [80.64, 16.5062],
      [80.66, 16.5062],
    ]);
    expect(snapped.matched).toBe(true);
    expect(snapped.latitude).toBeCloseTo(16.5062, 4);

    const progress = computeTripProgress(
      [
        { stopId: 's1', stopName: 'A', stopSequence: 1, latitude: 16.5, longitude: 80.6, arrivalTime: '08:00', departureTime: '08:00' },
        { stopId: 's2', stopName: 'B', stopSequence: 2, latitude: 16.51, longitude: 80.61, arrivalTime: '08:15', departureTime: '08:15' },
        { stopId: 's3', stopName: 'C', stopSequence: 3, latitude: 16.52, longitude: 80.62, arrivalTime: '08:30', departureTime: '08:30' },
      ],
      2,
      's2',
    );
    expect(progress.currentIndex).toBe(1);
    expect(progress.progressPct).toBe(50);
  });

  it('splits verified route geometry into completed and upcoming segments', () => {
    const geom: Array<[number, number]> = [
      [80.6, 16.5],
      [80.61, 16.5],
      [80.62, 16.5],
    ];
    const arc = computeRouteArcLengths(geom);
    const mid = arc[1];
    const split = splitRouteAtDistance(geom, arc, mid);
    expect(split.completed.length).toBeGreaterThanOrEqual(2);
    expect(split.upcoming.length).toBeGreaterThanOrEqual(2);
  });

  it('stops motion when GPS is stale and prevents unrealistic teleport jumps', () => {
    const engine = new VehicleMotionEngine();
    const baseBus = SAMPLE_VEHICLES[0];
    engine.ingest([baseBus], null, null);

    // Unrealistic >2.5 km jump within one poll should snap cleanly without active tweening
    const farJump = {
      ...baseBus,
      latitude: 17.5,
      longitude: 83.2,
      observedAt: '2026-12-28T10:20:45+00:00',
    };
    const tweenAfterJump = engine.ingest([farJump], null, null);
    expect(tweenAfterJump).toBe(false);

    // Stale feed stops animation cleanly
    const staleBus = {
      ...farJump,
      freshness: 'stale' as const,
      latitude: 17.501,
      observedAt: '2026-12-28T10:21:10+00:00',
    };
    const tweenWhenStale = engine.ingest([staleBus], null, null);
    expect(tweenWhenStale).toBe(false);
  });

  it('advances moving buses continuously along curved route geometry and rotates bearing', () => {
    const engine = new VehicleMotionEngine();
    const nowIso = new Date().toISOString();
    const movingBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      latitude: 16.5,
      longitude: 80.6,
      bearing: 90,
      speedKmh: 54, // 15 m/s
      observedAt: nowIso,
      freshness: 'fresh',
    };
    const curvedRoute = {
      route: {
        routeId: movingBus.routeId!,
        shortName: 'ICP2',
        longName: 'Curve Test',
        routeDesc: '',
        tripCount: 1,
      },
      sampleTripId: movingBus.tripId,
      headsign: null,
      geometry: [
        [80.6, 16.5],
        [80.605, 16.5], // ~533m East (bearing ~90)
        [80.605, 16.51], // ~1111m North (bearing ~0)
      ] as Array<[number, number]>,
      stops: [],
      scheduleSource: 'official_schedule',
    };

    const t0 = performance.now();
    const active = engine.ingest([movingBus], movingBus.vehicleId, curvedRoute);
    expect(active).toBe(true);

    // 10 seconds later at 15 m/s (~150m East):
    const snap10 = engine.sampleFrame([movingBus], movingBus.vehicleId, curvedRoute, t0 + 10000);
    expect(snap10.selectedPosition?.isEstimatedMovement).toBe(true);
    expect(snap10.selectedPosition?.gpsLongitude).toBe(80.6);
    expect(snap10.selectedPosition?.longitude).toBeGreaterThan(80.6008);
    expect(snap10.selectedPosition?.bearing).toBeCloseTo(90, 0);

    // Stationary bus (0 km/h) must not extrapolate
    const stoppedBus = { ...movingBus, vehicleId: 'v-stopped', speedKmh: 0 };
    const stoppedActive = engine.ingest([stoppedBus], stoppedBus.vehicleId, curvedRoute);
    expect(stoppedActive).toBe(false);
  });

  it('marks outdated preserved positions cleanly and resumes motion on fresh GPS', () => {
    const engine = new VehicleMotionEngine();
    const tNowMs = Date.now();
    const freshObsIso = new Date(tNowMs - 10_000).toISOString();
    const movingBus: VehicleObservation = {
      ...SAMPLE_VEHICLES[0],
      latitude: 16.5,
      longitude: 80.6,
      bearing: 90,
      speedKmh: 54,
      observedAt: freshObsIso,
      freshness: 'fresh',
    };
    const curvedRoute = {
      route: {
        routeId: movingBus.routeId!,
        shortName: 'ICP2',
        longName: 'Recovery Test',
        routeDesc: '',
        tripCount: 1,
      },
      sampleTripId: movingBus.tripId,
      headsign: null,
      geometry: [
        [80.6, 16.5],
        [80.61, 16.5],
      ] as Array<[number, number]>,
      stops: [],
      scheduleSource: 'official_schedule',
    };

    // 1. Fresh live tracking active
    expect(engine.ingest([movingBus], movingBus.vehicleId, curvedRoute)).toBe(true);

    // 2. Temporary disconnection -> age passes 300s, preserved freshness re-evaluates to stale
    const aged = reevaluateSnapshotFreshness([movingBus], tNowMs + 300_000);
    expect(aged.vehicles[0].freshness).toBe('stale');
    expect(aged.vehicles[0].observedAt).toBe(freshObsIso);
    expect(aged.staleCount).toBe(1);

    // Stale feed pauses road-aligned extrapolation safely
    expect(engine.ingest(aged.vehicles, movingBus.vehicleId, curvedRoute)).toBe(false);

    // 3. Reconnection delivers fresh GPS fix -> motion resumes automatically
    const recoveredBus: VehicleObservation = {
      ...movingBus,
      longitude: 80.602,
      observedAt: new Date(Date.now() - 2_000).toISOString(),
      freshness: 'fresh',
    };
    expect(engine.ingest([recoveredBus], recoveredBus.vehicleId, curvedRoute, true)).toBe(true);

    // 4. Cached snapshot freezes extrapolation immediately even when timestamp < 120s old
    expect(engine.ingest([recoveredBus], recoveredBus.vehicleId, curvedRoute, false)).toBe(false);
  });

  it('handles HTTP 403/404/429/500/503/413, Retry-After, invalid JSON, /api/health, and network failures', async () => {
    const originalFetch = globalThis.fetch;

    try {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('{not-valid-json', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as typeof fetch;
      const invalidJson = await fetchLiveVehicles();
      expect(invalidJson.ok).toBe(false);
      if (!invalidJson.ok) expect(invalidJson.errorKind).toBe('invalid_payload');

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('Forbidden', { status: 403 }),
      ) as typeof fetch;
      const err403 = await fetchLiveVehicles();
      expect(err403.ok).toBe(false);
      if (!err403.ok) {
        expect(err403.errorKind).toBe('http_403');
        expect(err403.retryable).toBe(false);
      }

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('Not Found', { status: 404 }),
      ) as typeof fetch;
      const err404 = await fetchLiveVehicles();
      expect(err404.ok).toBe(false);
      if (!err404.ok) {
        expect(err404.errorKind).toBe('http_404');
        expect(err404.retryable).toBe(false);
      }

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('Rate Limited', {
          status: 429,
          headers: { 'Retry-After': '45' },
        }),
      ) as typeof fetch;
      const err429 = await fetchLiveVehicles();
      expect(err429.ok).toBe(false);
      if (!err429.ok) {
        expect(err429.errorKind).toBe('http_429');
        expect(err429.retryable).toBe(true);
        expect(err429.retryAfterSeconds).toBe(45);
      }

      globalThis.fetch = vi.fn().mockResolvedValue(new Response('Err', { status: 500 })) as typeof fetch;
      const err500 = await fetchLiveVehicles();
      expect(err500.ok).toBe(false);
      if (!err500.ok) expect(err500.errorKind).toBe('http_500');

      globalThis.fetch = vi.fn().mockResolvedValue(new Response('Busy', { status: 503 })) as typeof fetch;
      const err503 = await fetchLiveVehicles();
      expect(err503.ok).toBe(false);
      if (!err503.ok) expect(err503.errorKind).toBe('http_503');

      globalThis.fetch = vi.fn().mockResolvedValue(new Response('Too large', { status: 413 })) as typeof fetch;
      const err413 = await fetchLiveVehicles();
      expect(err413.ok).toBe(false);
      if (!err413.ok) expect(err413.errorKind).toBe('payload_limit');

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('{"status":"ok","runtime":"vercel-serverless"}', { status: 200 }),
      ) as typeof fetch;
      expect(await checkVercelLiveHealth()).toBe(true);

      globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) as typeof fetch;
      const netErr = await fetchLiveVehicles();
      expect(netErr.ok).toBe(false);
      if (!netErr.ok) expect(netErr.errorKind).toBe('network_error');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('normalizes GTFS-RT, trip updates, and REST failover in Vercel serverless helpers', () => {
    const nowSec = 1798519340;
    const primary = normalizePrimaryVehicles(
      {
        entity: [
          {
            id: 'V1',
            vehicle: {
              trip: { tripId: 'T1', routeId: 'R1' },
              position: { latitude: 16.51, longitude: 80.65, bearing: 90, speed: 12.5 },
              timestamp: String(nowSec - 15),
              vehicle: { id: 'V1', licensePlate: 'AP16Z0101' },
            },
          },
        ],
      },
      {
        entity: [
          {
            tripUpdate: {
              trip: { tripId: 'T1' },
              stopTimeUpdate: [{ stopId: 'S1', arrival: { delay: 60, time: String(nowSec + 300) } }],
            },
          },
        ],
      },
      { v: { V1: { service: 'EXPRESS', route: '900' } } },
      { vehicles: 1 },
      nowSec,
    );

    expect(primary.status.state).toBe('online');
    expect(primary.status.activeSource).toBe('primary');
    expect(primary.vehicles[0].speedKmh).toBe(45);
    expect(primary.vehicles[0].busCategory).toBe('express');
    expect(primary.vehicles[0].upcomingStopDelaySec).toBe(60);

    const updates = normalizeTripUpdatesList({
      entity: [
        {
          tripUpdate: {
            trip: { tripId: 'T1' },
            stopTimeUpdate: [{ stopId: 'S1', arrival: { delay: 60, time: String(nowSec + 300) } }],
          },
        },
      ],
    });
    expect(updates).toHaveLength(1);
    expect(updates[0].delaySeconds).toBe(60);

    const failover = normalizeRestFailover(
      {
        feed_age_s: 20,
        buses: [
          {
            bus: 'AP39Z0837',
            lat: 16.81,
            lon: 82.04,
            bearing: 160,
            speed_kmh: 42,
            fix_age_s: 15,
            status: 'IN_TRANSIT_TO',
          },
        ],
      },
      null,
      null,
      nowSec,
    );
    expect(failover.status.activeSource).toBe('failover');
    expect(failover.vehicles[0].vehicleId).toBe('AP39Z0837');
    expect(failover.vehicles[0].speedKmh).toBe(42);
  });

  it('parses mobile website routes (/ , /results, /live, /bus/:id, /recent, /settings, /about) and IST dates', () => {
    expect(parseMobileLocation('/', '').page).toBe('home');
    const results = parseMobileLocation('/results', '?from=6021&to=6361&date=2026-12-29');
    expect(results.page).toBe('results');
    expect(results.params.get('from')).toBe('6021');
    expect(parseMobileLocation('/live', '?bus=V_123').busId).toBe('V_123');
    expect(parseMobileLocation('/bus/AP39Z0824', '').page).toBe('bus');
    expect(parseMobileLocation('/bus/AP39Z0824', '').busId).toBe('AP39Z0824');
    expect(parseMobileLocation('/recent', '').page).toBe('recent');
    expect(parseMobileLocation('/settings', '').page).toBe('settings');
    expect(parseMobileLocation('/about', '').page).toBe('about');
    expect(getAsiaKolkataTodayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(getAsiaKolkataTomorrowIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('normalizes verified APSRTC bus categories, images, badges, and amenities without guessing', () => {
    expect(normalizeBusType('PALLEVELUGU')).toBe('pallevelugu');
    expect(normalizeBusType('PALLE VELUGU')).toBe('pallevelugu');
    expect(normalizeBusType('SUPERLUXURY')).toBe('super_luxury');
    expect(normalizeBusType('AMARAVATHI MULTIAXLE AC')).toBe('amaravathi');
    expect(normalizeBusType('GARUDA PLUS')).toBe('garuda_plus');
    expect(normalizeBusType('DOLPHIN CRUISE MULTIAXLE AC')).toBe('dolphin_cruise');
    expect(normalizeBusType('METRO EXPRESS')).toBe('metro_express');
    expect(normalizeBusType('CITY ORDINARY')).toBe('city_ordinary');
    // Unrecognized 1-char provider codes must never be guessed
    expect(normalizeBusType('Y')).toBe('unclassified');
    expect(getBusCategory('unclassified')).toBe('Service type unavailable');
    expect(getBusImage('pallevelugu')).toBe('/images/buses/palle-velugu.webp');
    expect(getBusPhoto('pallevelugu')).toBe('/images/buses/palle-velugu.webp');
    expect(getBusMarker('express')).toBe('/vehicles/express.svg');
    expect(getBusImage('express', 'SAPTAGIRI EXPRESS')).toBe('/images/buses/sapthagiri-express.webp');
    expect(getBusImage('night_rider')).toBe('/images/buses/default.webp');
    expect(getBusBadgeColor('pallevelugu').markerHex).toBe('#16A34A');
    expect(getBusBadgeColor('express').markerHex).toBe('#0952D9');
    expect(getBusAmenities('indra', true, 41).acLabel).toBe('AC');
    expect(getBusAmenities('pallevelugu', false, 55).acLabel).toBe('Non-AC');
    expect(getBusAmenities('unclassified', null, null).acLabel).toBeNull();
  });

  it('generates realistic category-specific transparent SVG bus markers', () => {
    expect(resolveLiveryKey('pallevelugu')).toBe('pallevelugu');
    expect(resolveLiveryKey('super_luxury')).toBe('super_luxury');
    expect(BUS_LIVERY_SPECS.pallevelugu.primary).toBe('#16A34A');
    expect(BUS_LIVERY_SPECS.pallevelugu.secondary).toBe('#FACC15');
    expect(BUS_LIVERY_SPECS.express.primary).toBe('#0952D9');
    expect(BUS_LIVERY_SPECS.super_luxury.primary).toBe('#DC2626');
    expect(BUS_LIVERY_SPECS.ultra_deluxe.primary).toBe('#7C3AED');
    expect(BUS_LIVERY_SPECS.indra.primary).toBe('#00C6D7');
    expect(BUS_LIVERY_SPECS.garuda.primary).toBe('#F97316');
    expect(BUS_LIVERY_SPECS.amaravathi.primary).toBe('#D97706');
    expect(getBusIconIdForCategory('garuda')).toBe('bus-svg-garuda');
    expect(getVehicleAsset('pallevelugu')).toBe('/vehicles/palle-velugu.svg');
    expect(getVehicleAsset('express')).toBe('/vehicles/express.svg');
    expect(getVehicleAsset('super_luxury')).toBe('/vehicles/super-luxury.svg');
    expect(getVehicleAsset('unclassified')).toBe('/vehicles/default.svg');
    expect(normalizeBusCategory('PALLE VELUGU')).toBe('pallevelugu');
    expect(getVehicleSize(14, false)).toEqual({ widthPx: 17, lengthPx: 40 });
    expect(getVehicleSize(14, true)).toEqual({ widthPx: 20, lengthPx: 48 });
    expect(lerpAngleDeg(350, 10, 0.5)).toBeCloseTo(0, 4);
    expect(getVehicleHeading(null, 80.6, 16.5, 80.61, 16.5)).toBeGreaterThan(85);
    expect(getGPSStatus(SAMPLE_VEHICLES[0], false).badgeColor).toBe('green');
    expect(getGPSStatus(SAMPLE_VEHICLES[1], false).badgeColor).toBe('red');
    const motion = new VehicleMotionEngine();
    expect(typeof updateVehiclePosition(motion, SAMPLE_VEHICLES, 'v1', null)).toBe('boolean');
    expect(animateVehicle(motion, SAMPLE_VEHICLES, 'v1', null).selectedPosition?.vehicleId).toBe('v1');
    const svg = buildTopViewBusSvg(BUS_LIVERY_SPECS.indra);
    expect(svg).toContain('<svg');
    expect(svg).toContain('#00C6D7');
  });

  it('PHASE 18 TEST 1 — computes exact Fresh GPS counts without combining Delayed records', () => {
    const nowMs = Date.UTC(2026, 11, 30, 10, 0, 0);
    const makeList = (count: number, prefix: string, ageSec: number | null, validCoords = true): VehicleObservation[] =>
      Array.from({ length: count }, (_, i) => ({
        ...SAMPLE_VEHICLES[0],
        vehicleId: `${prefix}_${i}`,
        latitude: validCoords ? 16.5 + (i % 10) * 0.001 : null,
        longitude: validCoords ? 80.6 + (i % 10) * 0.001 : null,
        speedKmh: i % 3 === 0 ? null : i % 2 === 0 ? 35 : 0,
        observedAt: ageSec !== null ? new Date(nowMs - ageSec * 1000).toISOString() : null,
        freshness: 'fresh',
      }));

    const fixture = [
      ...makeList(3968, 'fresh', 25, true),
      ...makeList(1815, 'delayed', 240, true),
      ...makeList(370, 'unavail', null, false),
    ];

    const stats = calculateLiveStatistics(fixture, { nowMs });
    expect(stats.freshGPS).toBe(3968);
    expect(stats.delayedGPS).toBe(1815);
    expect(stats.unavailableGPS).toBe(370);
    expect(stats.totalEvaluatedVehicles).toBe(3968 + 1815 + 370);
    expect(stats.movingVehicles + stats.stationaryVehicles + stats.unknownMotion).toBe(stats.freshGPS);

    // Unix seconds, milliseconds, and ISO timestamps parse accurately
    expect(parseGpsTimestampMs(1798623322)).toBe(1798623322 * 1000);
    expect(parseGpsTimestampMs(1798623322000)).toBe(1798623322000);
    expect(parseGpsTimestampMs('2026-12-30T10:00:00Z')).toBe(Date.UTC(2026, 11, 30, 10, 0, 0));
  });

  it('PHASE 18 TEST 2 — classifies moving, stationary, unknown motion, jitter, and deduplication', () => {
    const nowMs = Date.UTC(2026, 11, 30, 10, 0, 0);
    const freshIso = new Date(nowMs - 20_000).toISOString();

    const movingFixture: VehicleObservation[] = Array.from({ length: 60 }, (_, i) => ({
      ...SAMPLE_VEHICLES[0],
      vehicleId: `m_${i}`,
      speedKmh: 28,
      observedAt: freshIso,
    }));
    const stationaryFixture: VehicleObservation[] = Array.from({ length: 30 }, (_, i) => ({
      ...SAMPLE_VEHICLES[0],
      vehicleId: `s_${i}`,
      speedKmh: 0,
      observedAt: freshIso,
    }));
    const unknownFixture: VehicleObservation[] = Array.from({ length: 10 }, (_, i) => ({
      ...SAMPLE_VEHICLES[0],
      vehicleId: `u_${i}`,
      speedKmh: null,
      observedAt: freshIso,
    }));

    // Include duplicate record and jittered history check via store
    const dupRecord: VehicleObservation = { ...movingFixture[0], observedAt: new Date(nowMs - 50_000).toISOString(), speedKmh: 0 };
    const stats = calculateLiveStatistics([...movingFixture, ...stationaryFixture, ...unknownFixture, dupRecord], { nowMs });

    expect(stats.movingVehicles).toBe(60);
    expect(stats.stationaryVehicles).toBe(30);
    expect(stats.unknownMotion).toBe(10);
    expect(stats.freshGPS).toBe(100);
    expect(normalizeSpeedKmh(10, 'mps')).toBe(36);
    expect(normalizeSpeedKmh(null)).toBeNull();

    // Consecutive 6m GPS jitter over 20s must NOT trigger false moving status when speed is null
    const store = new NormalizedVehicleStore();
    store.ingest([{ ...SAMPLE_VEHICLES[0], vehicleId: 'jitter_1', latitude: 16.5, longitude: 80.6, speedKmh: null, observedAt: new Date(nowMs - 60_000).toISOString() }], { nowMs });
    const afterJitter = store.ingest([{ ...SAMPLE_VEHICLES[0], vehicleId: 'jitter_1', latitude: 16.50004, longitude: 80.60004, speedKmh: null, observedAt: new Date(nowMs - 5_000).toISOString() }], { nowMs });
    expect(afterJitter[0].motionStatus).toBe('stationary');
  });

  it('PHASE 18 TEST 3 — provides multi-provider tile fallbacks including inline OSM raster style', () => {
    const lightStyles = getOrderedMapStyles('light');
    expect(lightStyles.length).toBeGreaterThanOrEqual(3);
    const rasterFallback = lightStyles[lightStyles.length - 1];
    expect(typeof rasterFallback).toBe('object');
    if (typeof rasterFallback === 'object') {
      expect(rasterFallback.sources['osm-raster']).toBeDefined();
    }
    const darkStyles = getOrderedMapStyles('dark');
    expect(darkStyles.length).toBeGreaterThanOrEqual(2);
  });

  it('PHASE 18 TEST 4 — enforces centralized vehicle store consistency and monotonic GPS timestamps', () => {
    const tNewMs = Date.UTC(2026, 11, 30, 10, 10, 0);
    const tOldMs = tNewMs - 180_000;
    const store = new NormalizedVehicleStore();

    store.ingest(
      [
        {
          ...SAMPLE_VEHICLES[0],
          vehicleId: 'AP03Z0355',
          registrationNumber: 'AP03Z0355',
          serviceNumber: 'CDP5/2',
          tripId: 'CDP5_2_KALYANDURGAM',
          routeId: 'cdp-kld',
          startDate: '20261230',
          routeOrigin: 'KADAPA',
          routeDestination: 'KALYANDURGAM',
          speedKmh: 38,
          observedAt: new Date(tNewMs - 15_000).toISOString(),
        },
      ],
      { nowMs: tNewMs },
    );

    // Out-of-order older GPS snapshot (31 km/h at tOldMs without route strings) must NOT downgrade newer 38 km/h telemetry
    const afterStalePoll = store.ingest(
      [
        {
          ...SAMPLE_VEHICLES[0],
          vehicleId: 'AP03Z0355',
          registrationNumber: 'AP03Z0355',
          serviceNumber: 'CDP5/2',
          tripId: 'CDP5_2_KALYANDURGAM',
          routeOrigin: null,
          routeDestination: null,
          speedKmh: 31,
          observedAt: new Date(tOldMs).toISOString(),
        },
      ],
      { nowMs: tNewMs },
    );

    expect(afterStalePoll[0].speedKmh).toBe(38);
    expect(afterStalePoll[0].source).toBe('KADAPA');
    expect(afterStalePoll[0].destination).toBe('KALYANDURGAM');
    expect(afterStalePoll[0].gpsStatus).toBe('fresh');

    // Service-number-only lookup does NOT return unrelated vehicles when tripId mismatches
    expect(store.findVerified({ tripId: 'UNRELATED_TRIP', serviceDate: '20261230' })).toBeNull();
    expect(store.findVerified({ tripId: 'CDP5_2_KALYANDURGAM', serviceDate: '20261230' })?.vehicleId).toBe('AP03Z0355');
  });

  it('PHASE 18 TEST 5 — separates 2 Direct and 10 Connecting journeys cleanly and gates live ETA by GPS freshness', async () => {
    const directMock = [1, 2].map((n) => ({
      kind: 'direct',
      totalDurationMinutes: 300,
      transferWaitMinutes: null,
      availabilityStatus: 'SCHEDULED',
      legs: [
        {
          mode: 'bus',
          routeId: `r${n}`,
          shortName: `CDP${n}`,
          longName: 'Kadapa - Kalyandurgam',
          tripId: `T_DIR_${n}`,
          fromStopId: '6021',
          fromStopName: 'Kadapa',
          toStopId: '6361',
          toStopName: 'Kalyandurgam',
          departureTime: `0${n + 7}:00:00`,
          arrivalTime: `${n + 12}:00:00`,
          durationMinutes: 300,
          stopCount: 10,
        },
      ],
      scheduleSource: 'official_schedule',
    }));
    const transferMock = Array.from({ length: 10 }, (_, i) => ({
      kind: 'transfer',
      totalDurationMinutes: 420 + i * 10,
      transferWaitMinutes: 25,
      availabilityStatus: 'SCHEDULED_UNCONFIRMED',
      legs: [
        {
          mode: 'bus',
          routeId: `rt${i}a`,
          shortName: `L${i}A`,
          longName: 'Leg 1',
          tripId: `T_TR_${i}a`,
          fromStopId: '6021',
          fromStopName: 'Kadapa',
          toStopId: '9001',
          toStopName: 'Anantapur',
          departureTime: '09:00:00',
          arrivalTime: '12:00:00',
          durationMinutes: 180,
          stopCount: 5,
        },
        {
          mode: 'bus',
          routeId: `rt${i}b`,
          shortName: `L${i}B`,
          longName: 'Leg 2',
          tripId: `T_TR_${i}b`,
          fromStopId: '9001',
          fromStopName: 'Anantapur',
          toStopId: '6361',
          toStopName: 'Kalyandurgam',
          departureTime: '12:25:00',
          arrivalTime: '14:00:00',
          durationMinutes: 95,
          stopCount: 4,
        },
      ],
      scheduleSource: 'official_schedule',
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            journeyDate: '2026-12-30',
            searchTimeIst: '08:00:00',
            calendarReliability: 'single_daily_unconfirmed',
            directOptions: directMock,
            transferOptions: transferMock,
            counts: {
              liveApproachingCount: 0,
              upcomingScheduledCount: 2,
              unconfirmedTimetableCount: 0,
              connectingCount: 10,
              directTotalCount: 2,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const result = await fetchJourneySearch('6021', '6361', 'Kadapa', 'Kalyandurgam', '2026-12-30');
    expect(result.directOptions).toHaveLength(2);
    expect(result.transferOptions).toHaveLength(10);
    expect(result.counts.directTotalCount).toBe(2);
    expect(result.counts.connectingCount).toBe(10);
    vi.unstubAllGlobals();

    // Live arrival countdown stops presenting live ETA when supporting GPS turns stale
    const nowMs = Date.UTC(2026, 11, 30, 10, 0, 0);
    const liveCountdown = computeVerifiedArrivalCountdown(
      {
        ...SAMPLE_VEHICLES[0],
        freshness: 'fresh',
        observedAt: new Date(nowMs - 18_000).toISOString(),
        upcomingEtaAt: new Date(nowMs + 12 * 60_000).toISOString(),
      },
      null,
      null,
      false,
      'en',
      nowMs,
    );
    expect(liveCountdown.isLiveSupported).toBe(true);
    expect(liveCountdown.countdownMinutes).toBe(12);

    const staleCountdown = computeVerifiedArrivalCountdown(
      {
        ...SAMPLE_VEHICLES[0],
        freshness: 'stale',
        observedAt: new Date(nowMs - 300_000).toISOString(),
        upcomingEtaAt: new Date(nowMs + 12 * 60_000).toISOString(),
      },
      null,
      null,
      false,
      'en',
      nowMs,
    );
    expect(staleCountdown.isLiveSupported).toBe(false);
    expect(staleCountdown.isEstimated).toBe(false);
  });

  it('enforces 180s fresh calibration, Live = Moving+Stationary+Unknown parity, AC filtering, and statewide All Buses scope', () => {
    expect(DEFAULT_FRESH_THRESHOLD_SEC).toBe(180);

    const baseNow = Date.UTC(2026, 11, 30, 12, 0, 0);
    const fleet: VehicleObservation[] = [
      {
        ...SAMPLE_VEHICLES[0],
        vehicleId: 'v_fresh_moving',
        freshness: 'fresh',
        speedKmh: 44,
        ac: true,
        isPassengerService: true,
        observedAt: new Date(baseNow - 150_000).toISOString(), // 150s < 180s -> stays fresh
      },
      {
        ...SAMPLE_VEHICLES[1],
        vehicleId: 'v_fresh_stationary',
        freshness: 'fresh',
        speedKmh: 0,
        ac: false,
        latitude: 14.47,
        longitude: 78.82,
        isPassengerService: true,
        observedAt: new Date(baseNow - 60_000).toISOString(),
      },
      {
        ...SAMPLE_VEHICLES[0],
        vehicleId: 'v_fresh_unknown_speed',
        freshness: 'fresh',
        speedKmh: null,
        ac: false,
        latitude: 17.72,
        longitude: 83.31, // Visakhapatnam (>300 km away from Vijayawada)
        isPassengerService: true,
        observedAt: new Date(baseNow - 45_000).toISOString(),
      },
      {
        ...SAMPLE_VEHICLES[0],
        vehicleId: 'v_non_passenger_depot',
        freshness: 'fresh',
        speedKmh: 0,
        vehicleStatus: 'in_depot',
        isPassengerService: false,
        observedAt: new Date(baseNow - 10_000).toISOString(),
      },
    ];

    const stats = calculateLiveStatistics(fleet, {
      freshThresholdSec: DEFAULT_FRESH_THRESHOLD_SEC,
      nowMs: baseNow,
    });
    expect(stats.freshGPS).toBe(
      stats.movingVehicles + stats.stationaryVehicles + stats.unknownMotion,
    );
    expect(stats.freshGPS).toBe(3);
    expect(stats.movingVehicles).toBe(1);
    expect(stats.stationaryVehicles).toBe(1);
    expect(stats.unknownMotion).toBe(1);
    expect(stats.unavailableGPS).toBe(1);

    // Statewide eligible buses never crop out Visakhapatnam (>300 km away) when scope is All Buses
    const normalizedFleet = fleet.map((v) =>
      normalizeVehicleData(v, { freshThresholdSec: DEFAULT_FRESH_THRESHOLD_SEC, nowMs: baseNow }),
    );
    const statewideEligible = normalizedFleet.filter(isEligibleLiveVehicle);
    expect(statewideEligible.map((v) => v.vehicleId)).toContain('v_fresh_unknown_speed');

    // Clicking Moving counter + AC Only filter work consistently on both map and list
    const movingOnly = filterVehicles(statewideEligible, {
      query: '',
      categories: [],
      freshness: 'all',
      motionFilter: 'moving',
    });
    expect(movingOnly.map((v) => v.vehicleId)).toEqual(['v_fresh_moving']);

    const acFiltered = filterVehicles(statewideEligible, {
      query: '',
      categories: [],
      freshness: 'all',
      motionFilter: 'all',
      acOnly: true,
    });
    expect(acFiltered.map((v) => v.vehicleId)).toEqual(['v_fresh_moving']);
  });

  it('normalizes timestamps into strict IST across Unix s/ms/ISO offsets and formats GTFS >24:00:00 (BUG-05)', () => {
    const unixSec = 1767093310; // 2025-12-30T11:15:10Z -> 16:45:10 IST (4:45:10 pm IST)
    const unixMs = unixSec * 1000;
    const isoUtc = '2025-12-30T11:15:10Z';
    const isoOffset = '2025-12-30T06:15:10-05:00';

    expect(parseAbsoluteTimestampMs(unixSec)).toBe(unixMs);
    expect(parseAbsoluteTimestampMs(unixMs)).toBe(unixMs);
    expect(parseAbsoluteTimestampMs(isoUtc)).toBe(unixMs);
    expect(parseAbsoluteTimestampMs(isoOffset)).toBe(unixMs);
    expect(parseAbsoluteTimestampMs('invalid')).toBeNull();
    expect(computeGpsAgeSeconds(unixSec + 600, unixMs)).toBeNull(); // future timestamp rejected

    // Must consistently display 04:45:10 pm regardless of browser/host timezone
    const formatted = formatIstTime(unixSec, true).toLowerCase();
    expect(formatted).toContain('4:45:10');
    expect(formatted).toContain('pm');

    expect(formatGtfsClockIst('25:15:00')).toBe('01:15 (+1d)');
    expect(formatGtfsClockIst('07:05:00')).toBe('07:05');
  });

  it('isolates /live?route=<id> strictly to matching vehicles and preserves store against partial failover drops (BUG-02 & BUG-03)', () => {
    const store = new NormalizedVehicleStore();
    const baseMs = Date.UTC(2026, 11, 30, 10, 0, 0);
    const fullFleet: VehicleObservation[] = [
      { ...SAMPLE_VEHICLES[0], vehicleId: 'veh_1', routeId: 'r_cdp_kld', serviceNumber: 'CDP2', observedAt: new Date(baseMs - 10_000).toISOString() },
      { ...SAMPLE_VEHICLES[0], vehicleId: 'veh_2', routeId: 'r_other', serviceNumber: '9999', observedAt: new Date(baseMs - 15_000).toISOString() },
      { ...SAMPLE_VEHICLES[0], vehicleId: 'veh_3', routeId: 'r_vja_tpt', serviceNumber: '8888', observedAt: new Date(baseMs - 20_000).toISOString() },
    ];
    store.ingest(fullFleet, { nowMs: baseMs });
    expect(store.getAll()).toHaveLength(3);

    // Partial failover batch (preserveUnmentioned: true) must NOT discard veh_2 & veh_3
    store.ingest(
      [{ ...SAMPLE_VEHICLES[0], vehicleId: 'veh_1', observedAt: new Date(baseMs + 20_000).toISOString() }],
      { nowMs: baseMs + 20_000, preserveUnmentioned: true },
    );
    expect(store.getAll()).toHaveLength(3);

    // Route-specific mode (/live?route=CDP2) must return 0 when no vehicles match CDP2 (never 4,654 statewide buses)
    const noMatch = filterVehiclesForSelectedRoute(fullFleet, 'UNCONFIRMED_999', null, null);
    expect(noMatch).toHaveLength(0);

    // When CDP2 matches routeId or exact serviceNumber cleanly, return only CDP2
    const cdpOnly = filterVehiclesForSelectedRoute(fullFleet, 'CDP2', null, null);
    expect(cdpOnly.map((v) => v.vehicleId)).toEqual(['veh_1']);
  });

  it('matches APSRTC stops from first character with Telugu names, spelling aliases, and controlled typo tolerance (BUG-07)', () => {
    const sampleStops: EnrichedStopOption[] = [
      { stopId: '6021', stopName: 'Kadapa', latitude: 14.46, longitude: 78.83, distanceKm: null, teluguName: 'కడప', district: 'YSR Kadapa' },
      { stopId: '6360', stopName: 'Kambadur', latitude: 14.34, longitude: 77.22, distanceKm: null, teluguName: 'కంబదూరు', district: 'Anantapur' },
      { stopId: '6361', stopName: 'Kalyandurgam', latitude: 14.55, longitude: 77.10, distanceKm: null, teluguName: 'కళ్యాణదుర్గం', district: 'Anantapur' },
      { stopId: '6100', stopName: 'Kadiri', latitude: 14.11, longitude: 78.16, distanceKm: null, teluguName: 'కదిరి' },
      { stopId: '6200', stopName: 'Kakinada', latitude: 16.96, longitude: 82.23, distanceKm: null, teluguName: 'కాకినాడ' },
      { stopId: '6210', stopName: 'Kanigiri', latitude: 15.40, longitude: 79.51, distanceKm: null },
    ];

    expect(searchIndexedStops('K', sampleStops, 10).length).toBeGreaterThanOrEqual(5);
    expect(searchIndexedStops('Ka', sampleStops, 10).map((s) => s.stopName)).toContain('Kambadur');
    expect(searchIndexedStops('Kad', sampleStops, 10).map((s) => s.stopName)).toEqual(['Kadapa', 'Kadiri']);
    expect(searchIndexedStops('Cuddapah', sampleStops, 10)[0].stopName).toBe('Kadapa');
    expect(searchIndexedStops('Kamabadur', sampleStops, 10)[0].stopName).toBe('Kambadur');
    expect(searchIndexedStops('కడప', sampleStops, 10)[0].stopName).toBe('Kadapa');
    expect(searchIndexedStops('కంబదూరు', sampleStops, 10)[0].stopName).toBe('Kambadur');
    expect(searchIndexedStops('XyzNonExistentStop', sampleStops, 10)).toHaveLength(0);
  });

  it('renders approved horizontal SanchariYatraLogo header component and FallbackRasterMap', () => {
    const fullHtml = renderToStaticMarkup(createElement(SanchariYatraLogo, { variant: 'full' }));
    expect(fullHtml).toContain('sanchari-yatra-header-logo.webp?v=1');
    expect(fullHtml).toContain('sanchari-yatra-header-logo.png?v=1');
    expect(fullHtml).toContain('sanchari-header-logo');

    const compactHtml = renderToStaticMarkup(createElement(SanchariYatraLogo, { variant: 'compact' }));
    expect(compactHtml).toContain('alt="Sanchari Yatra"');
    expect(compactHtml).toContain('width="1921"');

    const darkHtml = renderToStaticMarkup(createElement(SanchariYatraLogo, { variant: 'dark' }));
    expect(darkHtml).toContain('sanchari-yatra-header-logo-dark.webp?v=1');

    expect(renderToStaticMarkup(createElement(SanchariYatraLogo, { variant: 'icon' }))).toContain('<svg');
    expect(renderToStaticMarkup(createElement(SanchariYatraLogo, { variant: 'loading', language: 'te' }))).toContain('సంచారి');

    // Interactive raster fallback map mounts clean non-WebGL OSM view & bus markers (BUG-01)
    const fallbackHtml = renderToStaticMarkup(
      createElement(FallbackRasterMap, {
        language: 'en',
        theme: 'light',
        vehicles: SAMPLE_VEHICLES,
        selectedVehicleId: 'v1',
        routeOverlay: null,
        isFollowing: false,
        onSelectVehicle: () => {},
        onStopFollowing: () => {},
        onClearRouteOverlay: () => {},
      }),
    );
    expect(fallbackHtml).toContain('tile.openstreetmap.org');
    expect(fallbackHtml).toContain('ICP2');
  });

  it('runs indexed direct search independently of GPS & connecting failures, strips live cache, and deduplicates requests (P0 Direct Fix)', async () => {
    clearMemoryTimetableCache();
    const bucketA = String(fnv1a32('6021') % 128).padStart(3, '0');
    const bucketB = String(fnv1a32('6361') % 128).padStart(3, '0');

    let connectingCalls = 0;
    let directPartitionCalls = 0;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/data/apsrtc-stops.v1.json')) {
        return new Response(
          JSON.stringify({
            version: 1,
            count: 2,
            stops: [
              ['6021', 'Kadapa', 14.467, 78.824],
              ['6361', 'Kalyandurgam', 14.55, 77.11],
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/data/timetable/manifest.v1.json')) {
        return new Response(
          JSON.stringify({
            version: '202611111411',
            routeCount: 1,
            tripCount: 1,
            stopTimeCount: 2,
            stopBucketCount: 128,
            tripChunkSize: 4096,
            tripChunkCount: 1,
            calendarReliability: 'single_daily_unconfirmed',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/data/timetable/routes.v1.json')) {
        return new Response(JSON.stringify([['r_cdp2', 'CDP2', 'Kadapa - Kalyandurgam', 'express']]), {
          status: 200,
        });
      }
      if (url.endsWith('/data/timetable/trips/t00.json')) {
        return new Response(
          JSON.stringify([['T_CDP2', 0, 'daily', 'CDP2/2', 'Kalyandurgam', '0']]),
          { status: 200 },
        );
      }
      if (url.endsWith(`/data/timetable/stops/b${bucketA}.json`) || url.endsWith(`/data/timetable/stops/b${bucketB}.json`)) {
        directPartitionCalls += 1;
        const shard: Record<string, Array<[number, number, number, number]>> = {};
        if (url.endsWith(`/data/timetable/stops/b${bucketA}.json`)) {
          // Trip 0 visits Kadapa (seq 1, 14:45 -> 885m), plus a reverse loop stop at seq 5 (19:00)
          shard['6021'] = [
            [0, 1, 885, 885],
            [0, 5, 1140, 1140],
          ];
        }
        if (url.endsWith(`/data/timetable/stops/b${bucketB}.json`)) {
          shard['6361'] = [[0, 4, 1215, 1215]];
        }
        return new Response(JSON.stringify(shard), { status: 200 });
      }
      if (url.includes('/api/v1/journey/search')) {
        connectingCalls += 1;
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response('Not Found', { status: 404 });
    });

    try {
      // Future date check verifies partitioned index matches verified direct buses & preserves calendar accuracy
      const indexed = await searchDirectTimetableIndexed({
        fromStopId: '6021',
        toStopId: '6361',
        fromName: 'Kadapa',
        toName: 'Kalyandurgam',
        journeyDate: '2027-02-15',
      });
      expect(indexed?.verifiedIndexHit).toBe(true);
      expect(indexed?.response.directOptions).toHaveLength(1);
      expect(indexed?.response.directOptions[0].legs[0].shortName).toBe('CDP2/2');
      expect(indexed?.response.directOptions[0].legs[0].boardingDate).toBe('2027-02-15');
      expect(indexed?.response.directOptions[0].legs[0].fromStopSequence).toBe(1);

      // Past date returns empty cleanly
      const pastIndexed = await searchDirectTimetableIndexed({
        fromStopId: '6021',
        toStopId: '6361',
        journeyDate: '2025-01-01',
      });
      expect(pastIndexed?.response.directOptions).toHaveLength(0);

      // Live overlay enriches schedule in memory, while stripLiveFieldsFromSchedule ensures GPS is never cached permanently
      const liveEnriched = overlayLiveVehiclesOnSearchResponse(indexed!.response, [
        { ...SAMPLE_VEHICLES[0], tripId: 'T_CDP2', freshness: 'fresh', vehicleId: 'AP04Z0375' },
      ]);
      expect(liveEnriched.counts.liveApproachingCount).toBe(1);
      expect(liveEnriched.directOptions[0].legs[0].liveVehicleId).toBe('AP04Z0375');

      const stripped = stripLiveFieldsFromSchedule(liveEnriched);
      expect(stripped.counts.liveApproachingCount).toBe(0);
      expect(stripped.directOptions[0].legs[0].liveVehicleId).toBeNull();
      expect(buildScheduleCacheKey({
        originStopId: '6021',
        destinationStopId: '6361',
        journeyDate: '2027-02-15',
        datasetVersion: '202611111411',
        direction: 'direct',
      })).toBe('v1:202611111411:6021:6361:2027-02-15:direct');

      // Concurrent rapid identical direct searches share a single in-flight call / warm cache hit
      clearMemoryTimetableCache();
      directPartitionCalls = 0;
      const [c1, c2] = await Promise.all([
        fetchJourneySearch('6021', '6361', 'Kadapa', 'Kalyandurgam', '2027-02-16', undefined, false),
        fetchJourneySearch('6021', '6361', 'Kadapa', 'Kalyandurgam', '2027-02-16', undefined, false),
      ]);
      expect(c1.directOptions).toHaveLength(1);
      expect(c2.directOptions).toHaveLength(1);
      expect(directPartitionCalls).toBeLessThanOrEqual(2);

      // Connecting failure (503) must preserve direct scheduled buses cleanly
      let directReadyCalled = false;
      const progressive = await fetchJourneySearchProgressive(
        '6021',
        '6361',
        'Kadapa',
        'Kalyandurgam',
        '2027-02-16',
        {
          onDirectReady: (part) => {
            directReadyCalled = part.directOptions.length === 1;
          },
        },
      );
      expect(directReadyCalled).toBe(true);
      expect(connectingCalls).toBeGreaterThanOrEqual(1);
      expect(progressive.directOptions).toHaveLength(1);
    } finally {
      fetchMock.mockRestore();
    }

    // When all schedule sources fail (no static index + backend 503), never return fake 0 buses
    clearMemoryTimetableCache();
    const failFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));
    try {
      await expect(
        fetchJourneySearch('UNMAPPED_1', 'UNMAPPED_2', 'X', 'Y', '2027-02-17', undefined, false),
      ).rejects.toThrow(SCHEDULE_UNAVAILABLE_ERROR);
    } finally {
      failFetch.mockRestore();
    }
  });

  it('renders official Sanchari Yatra SplashScreen artwork and tracks sessionStorage flag cleanly', () => {
    expect(SPLASH_SESSION_KEY).toBe('sanchari_yatra_splash_seen');
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SPLASH_SESSION_KEY);
      expect(shouldShowEntrySplash()).toBe(true);
      markEntrySplashSeen();
      expect(shouldShowEntrySplash()).toBe(false);
    }

    const html = renderToStaticMarkup(createElement(SplashScreen, { onComplete: () => {} }));
    expect(html).toContain('sanchari-yatra-splash-emblem.webp');
    expect(html).toContain('sanchari-yatra-splash-wordmark.webp');
    expect(html).toContain('g3-solutions-logo.webp');
    expect(html).toContain('sanchari-yatra-splash-countryside.webp');
    expect(html).toContain('Powered by G³ Solutions');
  });

  it('renders PWA iOS install instructional bottom sheet & standalone detection safely', () => {
    expect(typeof isStandaloneInstalled()).toBe('boolean');
    expect(typeof isIosSafariBrowser()).toBe('boolean');
    const closed = renderToStaticMarkup(
      createElement(InstallAppSheet, { open: false, language: 'en', onClose: () => {} }),
    );
    expect(closed).toBe('');

    const openHtml = renderToStaticMarkup(
      createElement(InstallAppSheet, { open: true, language: 'en', onClose: () => {} }),
    );
    expect(openHtml).toContain('Add Sanchari Yatra to your Home Screen');
    expect(openHtml).toContain('Step 1: Tap the Share button.');
    expect(openHtml).toContain('Step 2: Select Add to Home Screen.');
    expect(openHtml).toContain('Step 3: Tap Add.');
    expect(openHtml).toContain('/apple-touch-icon.png?v=2');
  });
});
