import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type {
  JourneyOption,
  JourneySearchResponse,
  NearbyBusItem,
  NearbyStopDetail,
  StopSummary,
  VehicleObservation,
} from '@/types/transit';
import {
  getTimetableManifest,
  overlayLiveVehiclesOnSearchResponse,
  searchDirectTimetableIndexed,
} from '@/utils/directTimetableIndex';
import {
  ensureStopsIndexLoaded,
  searchIndexedStops,
  type EnrichedStopOption,
} from '@/utils/stopAutocomplete';
import {
  getCachedVerifiedSchedule,
  setCachedVerifiedSchedule,
} from '@/utils/timetableCache';

const RECLAIM_TRANSIT_REST = 'https://api.reclaim.city/transit/v1';
const DIRECT_SHARED_DEADLINE_MS = 6500;
const CONNECTING_SHARED_DEADLINE_MS = 7500;

export const SCHEDULE_UNAVAILABLE_ERROR =
  'Unable to retrieve current schedules. Please retry.';

const inFlightDirectRequests = new Map<string, Promise<JourneySearchResponse>>();
const inFlightFullRequests = new Map<string, Promise<JourneySearchResponse>>();

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 6000,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  if (externalSignal?.aborted) {
    throw new DOMException('Search aborted', 'AbortError');
  }
  const boundedMs = Math.max(800, timeoutMs);
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, boundedMs);
  const onAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', onAbort);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as unknown;
  } catch (err) {
    if (timedOut && !externalSignal?.aborted) {
      throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Resolve a stop locally from the cached 11,156-stop GTFS index with zero network latency
 * when the user already picked an autocomplete stop ID or exact stop name.
 */
export async function resolveStopLocally(
  stopId: string | undefined,
  stopName: string | undefined,
): Promise<StopSummary | null> {
  const localIndex = await ensureStopsIndexLoaded().catch(() => [] as EnrichedStopOption[]);
  if (localIndex.length === 0) return null;

  const cleanId = (stopId ?? '').trim();
  if (cleanId) {
    const byId = localIndex.find((s) => s.stopId === cleanId);
    if (byId) return byId;
  }

  const cleanName = (stopName ?? '').trim();
  if (cleanName) {
    const hits = searchIndexedStops(cleanName, localIndex, 1);
    if (hits.length > 0) return hits[0];
  }
  return null;
}

export async function searchStops(query: string, limit = 10): Promise<EnrichedStopOption[]> {
  const clean = query.trim();
  if (!clean) return [];

  // BUG-07: Fast local GTFS stops index (<15ms once cached, triggers from character 1)
  const localIndex = await ensureStopsIndexLoaded().catch(() => []);
  if (localIndex.length > 0) {
    const localHits = searchIndexedStops(clean, localIndex, limit);
    if (localHits.length > 0) {
      return localHits;
    }
  }

  const params = new URLSearchParams({ q: clean, limit: String(limit) });
  try {
    const data = await fetchJsonWithTimeout(`${BASE}/api/v1/stops/search?${params.toString()}`, 4500);
    if (Array.isArray(data) && data.length > 0) return data as EnrichedStopOption[];
  } catch {
    // Fallback to public Reclaim Transit /stops if backend is asleep/unavailable
  }

  const remote = (await fetchJsonWithTimeout(
    `${RECLAIM_TRANSIT_REST}/stops?system=apsrtc&q=${encodeURIComponent(clean)}&limit=${limit}`,
    4500,
  )) as { places?: Array<Record<string, unknown>> };
  const places = Array.isArray(remote?.places) ? remote.places : [];
  return places
    .filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number' && p.name)
    .map((p) => {
      const ids = Array.isArray(p.stop_ids) ? p.stop_ids : [];
      return {
        stopId: ids[0] ? String(ids[0]) : String(p.name),
        stopName: String(p.name),
        latitude: Number(p.lat),
        longitude: Number(p.lon),
        distanceKm: null,
      };
    });
}

export async function fetchNearbyBuses(
  latitude: number,
  longitude: number,
  radiusKm = 15,
): Promise<NearbyBusItem[]> {
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    radius_km: String(radiusKm),
    limit: '15',
  });
  return (await fetchJsonWithTimeout(
    `${BASE}/api/v1/buses/nearby?${params.toString()}`,
    8000,
  )) as NearbyBusItem[];
}

export async function fetchNearbyStops(
  latitude: number,
  longitude: number,
  radiusKm = 8,
): Promise<NearbyStopDetail[]> {
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    radius_km: String(radiusKm),
    limit: '10',
  });
  return (await fetchJsonWithTimeout(
    `${BASE}/api/v1/stops/nearby?${params.toString()}`,
    8000,
  )) as NearbyStopDetail[];
}

function getTodayKolkataIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function buildReclaimFallbackOptions(
  remote: { options?: Array<Record<string, unknown>> },
  fromLabel: string,
  toLabel: string,
  targetDate: string,
): JourneyOption[] {
  const options = Array.isArray(remote?.options) ? remote.options : [];
  return options.map((opt) => {
    const legsRaw = Array.isArray(opt.legs) ? (opt.legs as Array<Record<string, unknown>>) : [];
    const legs = legsRaw.map((leg) => {
      if ('walk_min' in leg && !('bus' in leg)) {
        return {
          mode: 'walk' as const,
          routeId: 'walk',
          shortName: 'Walk',
          longName: `${String(leg.walk_m ?? '')} m`,
          tripId: 'walk',
          fromStopId: '',
          fromStopName: String(leg.role ?? 'Walk'),
          toStopId: '',
          toStopName: '',
          departureTime: null,
          arrivalTime: null,
          durationMinutes: typeof leg.walk_min === 'number' ? Math.round(leg.walk_min) : null,
          stopCount: 0,
          availabilityStatus: 'SCHEDULED_UNCONFIRMED' as const,
          scheduleConfirmed: false,
        };
      }
      return {
        mode: 'bus' as const,
        routeId: String(leg.bus ?? ''),
        shortName: String(leg.bus ?? ''),
        longName: String(leg.towards ?? ''),
        tripId: String(leg.bus ?? ''),
        fromStopId: String(leg.board_stop_id ?? ''),
        fromStopName: String(leg.board ?? fromLabel),
        toStopId: String(leg.alight_stop_id ?? ''),
        toStopName: String(leg.alight ?? toLabel),
        departureTime: typeof leg.board_at === 'string' ? leg.board_at : null,
        arrivalTime: typeof leg.arrive_at === 'string' ? leg.arrive_at : null,
        durationMinutes: null,
        stopCount: typeof leg.stops === 'number' ? leg.stops : 0,
        serviceDate: targetDate,
        boardingDate: targetDate,
        availabilityStatus: 'SCHEDULED_UNCONFIRMED' as const,
        scheduleConfirmed: false,
      };
    });

    const changes = typeof opt.changes === 'number' ? opt.changes : 0;
    return {
      kind: changes > 0 ? ('transfer' as const) : ('direct' as const),
      label: typeof opt.label === 'string' ? opt.label : null,
      totalDurationMinutes: typeof opt.total_min === 'number' ? Math.round(opt.total_min) : null,
      transferWaitMinutes: typeof opt.wait_min === 'number' ? Math.round(opt.wait_min) : null,
      walkMinutes: typeof opt.walk_min === 'number' ? Math.round(opt.walk_min) : null,
      rideMinutes: typeof opt.ride_min === 'number' ? Math.round(opt.ride_min) : null,
      availabilityStatus: 'SCHEDULED_UNCONFIRMED' as const,
      scheduleConfirmed: false,
      legs,
      scheduleSource: 'reclaim_plan_unconfirmed' as const,
    };
  });
}

function isValidJourneySearchPayload(data: unknown): data is JourneySearchResponse {
  return Boolean(
    data &&
      typeof data === 'object' &&
      Array.isArray((data as JourneySearchResponse).directOptions) &&
      Array.isArray((data as JourneySearchResponse).transferOptions) &&
      typeof (data as JourneySearchResponse).counts === 'object',
  );
}

/**
 * Legacy helper retained for compatibility, now governed by a shared deadline instead of 32s serial waits.
 */
export async function fetchJourneyOptions(
  fromStopId: string,
  toStopId: string,
  fromName?: string,
  toName?: string,
  journeyDate?: string,
  signal?: AbortSignal,
  deadlineAtMs = Date.now() + DIRECT_SHARED_DEADLINE_MS,
): Promise<JourneyOption[]> {
  const targetDate = journeyDate || getTodayKolkataIso();
  const params = new URLSearchParams({
    from_stop: fromStopId,
    to_stop: toStopId,
    limit: '12',
    journey_date: targetDate,
  });
  if (fromName) params.set('from_name', fromName);
  if (toName) params.set('to_name', toName);

  const remPrimary = deadlineAtMs - Date.now();
  if (remPrimary <= 400) {
    throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
  }

  try {
    const data = await fetchJsonWithTimeout(
      `${BASE}/api/v1/journey?${params.toString()}`,
      Math.min(4000, remPrimary),
      signal,
    );
    if (Array.isArray(data)) return data as JourneyOption[];
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  const remFallback = deadlineAtMs - Date.now();
  if (remFallback <= 500) {
    throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
  }

  const fromLabel = fromName || fromStopId;
  const toLabel = toName || toStopId;
  try {
    const remote = (await fetchJsonWithTimeout(
      `${RECLAIM_TRANSIT_REST}/plan?system=apsrtc&from=${encodeURIComponent(fromLabel)}&to=${encodeURIComponent(toLabel)}&max=8`,
      Math.min(3500, remFallback),
      signal,
    )) as { options?: Array<Record<string, unknown>> };

    if (!remote || !Array.isArray(remote.options)) {
      throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
    }
    return buildReclaimFallbackOptions(remote, fromLabel, toLabel, targetDate);
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
  }
}

async function fetchDirectScheduleCore(
  fromStopId: string,
  toStopId: string,
  fromName: string | undefined,
  toName: string | undefined,
  journeyDate: string,
  signal: AbortSignal | undefined,
  deadlineAtMs: number,
): Promise<{ datasetVersion: string; response: JourneySearchResponse }> {
  const manifest = await getTimetableManifest(signal).catch(() => null);
  const datasetVersion = manifest?.version ?? '202611111411';

  // 1. Memory / IndexedDB composite schedule cache hit (<5ms)
  const cachedDirect = await getCachedVerifiedSchedule({
    originStopId: fromStopId,
    destinationStopId: toStopId,
    journeyDate,
    datasetVersion,
    direction: 'direct',
  });
  if (cachedDirect) {
    return { datasetVersion, response: cachedDirect };
  }

  // 2. Partitioned preprocessed GTFS direct timetable lookup (<150ms cold, zero backend cold start)
  const indexed = await searchDirectTimetableIndexed({
    fromStopId,
    toStopId,
    fromName,
    toName,
    journeyDate,
    onlyUpcoming: true,
    limit: 20,
    signal,
  }).catch(() => null);

  if (indexed?.verifiedIndexHit) {
    await setCachedVerifiedSchedule(
      {
        originStopId: fromStopId,
        destinationStopId: toStopId,
        journeyDate,
        datasetVersion: indexed.datasetVersion,
        direction: 'direct',
      },
      indexed.response,
    );
    return { datasetVersion: indexed.datasetVersion, response: indexed.response };
  }

  // 3. Controlled bounded fallback under ONE shared deadline when static shards cannot resolve stops
  const remainingForPrimary = deadlineAtMs - Date.now();
  if (remainingForPrimary <= 500) {
    throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
  }

  const params = new URLSearchParams({
    from_stop: fromStopId,
    to_stop: toStopId,
    include_transfers: 'false',
    limit: '20',
    journey_date: journeyDate,
  });
  if (fromName) params.set('from_name', fromName);
  if (toName) params.set('to_name', toName);

  try {
    const raw = await fetchJsonWithTimeout(
      `${BASE}/api/v1/journey/search?${params.toString()}`,
      Math.min(4000, remainingForPrimary),
      signal,
    );
    if (isValidJourneySearchPayload(raw)) {
      await setCachedVerifiedSchedule(
        {
          originStopId: fromStopId,
          destinationStopId: toStopId,
          journeyDate,
          datasetVersion,
          direction: 'direct',
        },
        raw,
      );
      return { datasetVersion, response: raw };
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  // Bounded legacy fallback only with remaining deadline budget
  const fallbackOptions = await fetchJourneyOptions(
    fromStopId,
    toStopId,
    fromName,
    toName,
    journeyDate,
    signal,
    deadlineAtMs,
  );
  const direct = fallbackOptions.filter((o) => o.kind === 'direct');
  const transfer = fallbackOptions.filter((o) => o.kind === 'transfer');
  const assembled: JourneySearchResponse = {
    journeyDate,
    searchTimeIst: '',
    calendarReliability: 'single_daily_unconfirmed',
    directOptions: direct,
    transferOptions: transfer,
    counts: {
      liveApproachingCount: 0,
      upcomingScheduledCount: direct.filter((o) => o.availabilityStatus === 'SCHEDULED').length,
      unconfirmedTimetableCount: direct.filter(
        (o) => o.availabilityStatus !== 'SCHEDULED',
      ).length,
      connectingCount: transfer.length,
      directTotalCount: direct.length,
    },
  };
  await setCachedVerifiedSchedule(
    {
      originStopId: fromStopId,
      destinationStopId: toStopId,
      journeyDate,
      datasetVersion,
      direction: 'direct',
    },
    assembled,
  );
  return { datasetVersion, response: assembled };
}

export async function fetchJourneySearch(
  fromStopId: string,
  toStopId: string,
  fromName?: string,
  toName?: string,
  journeyDate?: string,
  signal?: AbortSignal,
  includeTransfers = true,
  liveVehicles?: VehicleObservation[],
): Promise<JourneySearchResponse> {
  const targetDate = journeyDate || getTodayKolkataIso();
  const dedupKey = `${fromStopId}:${toStopId}:${targetDate}:${includeTransfers ? 'full' : 'direct'}`;
  const inFlightMap = includeTransfers ? inFlightFullRequests : inFlightDirectRequests;

  const existing = inFlightMap.get(dedupKey);
  if (existing && !signal?.aborted) {
    const base = await existing;
    return liveVehicles && liveVehicles.length > 0
      ? overlayLiveVehiclesOnSearchResponse(base, liveVehicles)
      : base;
  }

  const runPromise = (async () => {
    const deadlineAtMs =
      Date.now() + (includeTransfers ? CONNECTING_SHARED_DEADLINE_MS : DIRECT_SHARED_DEADLINE_MS);

    if (!includeTransfers) {
      const { response } = await fetchDirectScheduleCore(
        fromStopId,
        toStopId,
        fromName,
        toName,
        targetDate,
        signal,
        deadlineAtMs,
      );
      return response;
    }

    const manifest = await getTimetableManifest(signal).catch(() => null);
    const datasetVersion = manifest?.version ?? '202611111411';
    const cachedFull = await getCachedVerifiedSchedule({
      originStopId: fromStopId,
      destinationStopId: toStopId,
      journeyDate: targetDate,
      datasetVersion,
      direction: 'full',
    });
    if (cachedFull) return cachedFull;

    const params = new URLSearchParams({
      from_stop: fromStopId,
      to_stop: toStopId,
      include_transfers: 'true',
      limit: '20',
      journey_date: targetDate,
    });
    if (fromName) params.set('from_name', fromName);
    if (toName) params.set('to_name', toName);

    const remaining = deadlineAtMs - Date.now();
    if (remaining <= 400) {
      throw new Error(SCHEDULE_UNAVAILABLE_ERROR);
    }

    try {
      const raw = await fetchJsonWithTimeout(
        `${BASE}/api/v1/journey/search?${params.toString()}`,
        Math.min(5500, remaining),
        signal,
      );
      if (isValidJourneySearchPayload(raw)) {
        await setCachedVerifiedSchedule(
          {
            originStopId: fromStopId,
            destinationStopId: toStopId,
            journeyDate: targetDate,
            datasetVersion,
            direction: 'full',
          },
          raw,
        );
        return raw;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }

    // Controlled legacy fallback inside same shared deadline
    const fallbackOpts = await fetchJourneyOptions(
      fromStopId,
      toStopId,
      fromName,
      toName,
      targetDate,
      signal,
      deadlineAtMs,
    );
    const direct = fallbackOpts.filter((o) => o.kind === 'direct');
    const transfer = fallbackOpts.filter((o) => o.kind === 'transfer');
    const merged: JourneySearchResponse = {
      journeyDate: targetDate,
      searchTimeIst: '',
      calendarReliability: 'single_daily_unconfirmed',
      directOptions: direct,
      transferOptions: transfer,
      counts: {
        liveApproachingCount: 0,
        upcomingScheduledCount: direct.filter((o) => o.availabilityStatus === 'SCHEDULED').length,
        unconfirmedTimetableCount: direct.filter(
          (o) => o.availabilityStatus !== 'SCHEDULED',
        ).length,
        connectingCount: transfer.length,
        directTotalCount: direct.length,
      },
    };
    await setCachedVerifiedSchedule(
      {
        originStopId: fromStopId,
        destinationStopId: toStopId,
        journeyDate: targetDate,
        datasetVersion,
        direction: 'full',
      },
      merged,
    );
    return merged;
  })().finally(() => {
    inFlightMap.delete(dedupKey);
  });

  inFlightMap.set(dedupKey, runPromise);
  const resolved = await runPromise;
  return liveVehicles && liveVehicles.length > 0
    ? overlayLiveVehiclesOnSearchResponse(resolved, liveVehicles)
    : resolved;
}

/**
 * Three-stage progressive journey pipeline:
 * Stage 1: Direct buses load independently (<150ms via static GTFS index + IndexedDB; bounded fallback if needed)
 * Stage 2: Live GPS availability attaches without blocking schedules
 * Stage 3: Connecting journeys load in background; failures NEVER clear already-displayed direct buses.
 */
export async function fetchJourneySearchProgressive(
  fromStopId: string,
  toStopId: string,
  fromName: string | undefined,
  toName: string | undefined,
  journeyDate: string | undefined,
  callbacks: {
    onStage?: (stageLabel: string) => void;
    onDirectReady?: (partial: JourneySearchResponse) => void;
  },
  signal?: AbortSignal,
  liveVehicles?: VehicleObservation[],
): Promise<JourneySearchResponse> {
  const targetDate = journeyDate || getTodayKolkataIso();
  const manifest = await getTimetableManifest(signal).catch(() => null);
  const datasetVersion = manifest?.version ?? '202611111411';

  const cachedFull = await getCachedVerifiedSchedule({
    originStopId: fromStopId,
    destinationStopId: toStopId,
    journeyDate: targetDate,
    datasetVersion,
    direction: 'full',
  });
  if (cachedFull) {
    const hydrated =
      liveVehicles && liveVehicles.length > 0
        ? overlayLiveVehiclesOnSearchResponse(cachedFull, liveVehicles)
        : cachedFull;
    callbacks.onDirectReady?.(hydrated);
    return hydrated;
  }

  callbacks.onStage?.('Finding direct buses...');
  const directOnly = await fetchJourneySearch(
    fromStopId,
    toStopId,
    fromName,
    toName,
    targetDate,
    signal,
    false,
    liveVehicles,
  );
  if (signal?.aborted) {
    throw new DOMException('Search aborted', 'AbortError');
  }

  callbacks.onDirectReady?.(directOnly);
  callbacks.onStage?.('Checking live GPS...');

  // If connecting options already arrived from fallback, skip secondary connecting call.
  if (directOnly.transferOptions.length > 0) {
    return directOnly;
  }

  callbacks.onStage?.('Finding connecting journeys...');
  try {
    const full = await fetchJourneySearch(
      fromStopId,
      toStopId,
      fromName,
      toName,
      targetDate,
      signal,
      true,
      liveVehicles,
    );
    // Merge safely: always keep verified direct buses even if connecting call returned fewer direct options
    const mergedDirect =
      full.directOptions.length >= directOnly.directOptions.length
        ? full.directOptions
        : directOnly.directOptions;
    const combined: JourneySearchResponse = {
      ...full,
      directOptions: mergedDirect,
      counts: {
        ...full.counts,
        directTotalCount: mergedDirect.length,
        connectingCount: full.transferOptions.length,
      },
    };
    return liveVehicles && liveVehicles.length > 0
      ? overlayLiveVehiclesOnSearchResponse(combined, liveVehicles)
      : combined;
  } catch (err) {
    if (signal?.aborted) throw err;
    // CRITICAL: Never discard direct scheduled buses if connecting journeys fail or time out.
    return directOnly;
  }
}
