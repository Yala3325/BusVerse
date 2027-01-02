import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type {
  JourneyOption,
  JourneySearchResponse,
  NearbyBusItem,
  NearbyStopDetail,
} from '@/types/transit';
import {
  ensureStopsIndexLoaded,
  searchIndexedStops,
  type EnrichedStopOption,
} from '@/utils/stopAutocomplete';

const RECLAIM_TRANSIT_REST = 'https://api.reclaim.city/transit/v1';
const JOURNEY_CACHE_PREFIX = 'sanchari_journey_cache_v1';
const JOURNEY_CACHE_TTL_MS = 5 * 60 * 1000;
const memoryJourneyCache = new Map<string, { data: JourneySearchResponse; storedAtMs: number }>();

function getJourneyCacheKey(
  fromId: string,
  toId: string,
  date: string,
  includeTransfers: boolean,
): string {
  return `${JOURNEY_CACHE_PREFIX}:${fromId.trim().toLowerCase()}:${toId.trim().toLowerCase()}:${date || 'today'}:${includeTransfers ? 'full' : 'direct'}`;
}

export function getCachedJourneySearch(
  fromId: string,
  toId: string,
  date: string,
  includeTransfers = true,
): JourneySearchResponse | null {
  const key = getJourneyCacheKey(fromId, toId, date, includeTransfers);
  const mem = memoryJourneyCache.get(key);
  if (mem && Date.now() - mem.storedAtMs <= JOURNEY_CACHE_TTL_MS) {
    return mem.data;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as { data?: JourneySearchResponse; storedAtMs?: number };
        if (parsed?.data && parsed.storedAtMs && Date.now() - parsed.storedAtMs <= JOURNEY_CACHE_TTL_MS) {
          memoryJourneyCache.set(key, { data: parsed.data, storedAtMs: parsed.storedAtMs });
          return parsed.data;
        }
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

function setCachedJourneySearch(
  fromId: string,
  toId: string,
  date: string,
  includeTransfers: boolean,
  data: JourneySearchResponse,
): void {
  const key = getJourneyCacheKey(fromId, toId, date, includeTransfers);
  const entry = { data, storedAtMs: Date.now() };
  memoryJourneyCache.set(key, entry);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota errors.
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 15000,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  if (externalSignal?.aborted) {
    throw new DOMException('Search aborted', 'AbortError');
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);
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
      throw new Error('Schedule lookup timed out. Retrying via fallback.');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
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
    const data = await fetchJsonWithTimeout(`${BASE}/api/v1/stops/search?${params.toString()}`, 8000);
    if (Array.isArray(data) && data.length > 0) return data as EnrichedStopOption[];
  } catch {
    // Fallback to public Reclaim Transit /stops if backend is asleep/unavailable
  }

  const remote = (await fetchJsonWithTimeout(
    `${RECLAIM_TRANSIT_REST}/stops?system=apsrtc&q=${encodeURIComponent(clean)}&limit=${limit}`,
    8000,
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
    15000,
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
    15000,
  )) as NearbyStopDetail[];
}

function buildReclaimFallbackOptions(
  remote: { options?: Array<Record<string, unknown>> },
  fromLabel: string,
  toLabel: string,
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

export async function fetchJourneySearch(
  fromStopId: string,
  toStopId: string,
  fromName?: string,
  toName?: string,
  journeyDate?: string,
  signal?: AbortSignal,
  includeTransfers = true,
): Promise<JourneySearchResponse> {
  const cached = getCachedJourneySearch(fromStopId, toStopId, journeyDate ?? '', includeTransfers);
  if (cached) {
    return cached;
  }

  const params = new URLSearchParams({
    from_stop: fromStopId,
    to_stop: toStopId,
    include_transfers: includeTransfers ? 'true' : 'false',
    limit: '20',
  });
  if (fromName) params.set('from_name', fromName);
  if (toName) params.set('to_name', toName);
  if (journeyDate) params.set('journey_date', journeyDate);

  try {
    const data = await fetchJsonWithTimeout(
      `${BASE}/api/v1/journey/search?${params.toString()}`,
      includeTransfers ? 16000 : 10000,
      signal,
    );
    if (data && typeof data === 'object' && Array.isArray((data as JourneySearchResponse).directOptions)) {
      const parsed = data as JourneySearchResponse;
      setCachedJourneySearch(fromStopId, toStopId, journeyDate ?? '', includeTransfers, parsed);
      return parsed;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    // Fallback cleanly to legacy /api/v1/journey or Reclaim /plan
  }

  const fallbackOptions = await fetchJourneyOptions(fromStopId, toStopId, fromName, toName, journeyDate, signal);
  const direct = fallbackOptions.filter((o) => o.kind === 'direct');
  const transfer = fallbackOptions.filter((o) => o.kind === 'transfer');
  const fallbackResp: JourneySearchResponse = {
    journeyDate: journeyDate ?? '',
    searchTimeIst: '',
    calendarReliability: 'single_daily_unconfirmed',
    directOptions: direct,
    transferOptions: transfer,
    counts: {
      liveApproachingCount: direct.filter((o) => o.availabilityStatus === 'LIVE_APPROACHING').length,
      upcomingScheduledCount: direct.filter(
        (o) => o.availabilityStatus === 'SCHEDULED' || o.availabilityStatus === 'DELAYED',
      ).length,
      unconfirmedTimetableCount: direct.filter(
        (o) =>
          o.availabilityStatus === undefined || o.availabilityStatus === 'SCHEDULED_UNCONFIRMED',
      ).length,
      connectingCount: transfer.length,
      directTotalCount: direct.length,
    },
  };
  if (direct.length > 0 || transfer.length > 0) {
    setCachedJourneySearch(fromStopId, toStopId, journeyDate ?? '', includeTransfers, fallbackResp);
  }
  return fallbackResp;
}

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
): Promise<JourneySearchResponse> {
  const fullCached = getCachedJourneySearch(fromStopId, toStopId, journeyDate ?? '', true);
  if (fullCached) {
    return fullCached;
  }

  callbacks.onStage?.('Finding direct buses...');
  const directOnly = await fetchJourneySearch(
    fromStopId,
    toStopId,
    fromName,
    toName,
    journeyDate,
    signal,
    false,
  );
  if (signal?.aborted) {
    throw new DOMException('Search aborted', 'AbortError');
  }
  callbacks.onDirectReady?.(directOnly);

  if (directOnly.transferOptions.length > 0) {
    return directOnly;
  }

  callbacks.onStage?.('Finding connecting journeys...');
  return fetchJourneySearch(
    fromStopId,
    toStopId,
    fromName,
    toName,
    journeyDate,
    signal,
    true,
  );
}

export async function fetchJourneyOptions(
  fromStopId: string,
  toStopId: string,
  fromName?: string,
  toName?: string,
  journeyDate?: string,
  signal?: AbortSignal,
): Promise<JourneyOption[]> {
  const params = new URLSearchParams({
    from_stop: fromStopId,
    to_stop: toStopId,
    limit: '12',
  });
  if (fromName) params.set('from_name', fromName);
  if (toName) params.set('to_name', toName);
  if (journeyDate) params.set('journey_date', journeyDate);

  try {
    const data = await fetchJsonWithTimeout(`${BASE}/api/v1/journey?${params.toString()}`, 20000, signal);
    if (Array.isArray(data)) return data as JourneyOption[];
  } catch (err) {
    if (signal?.aborted) throw err;
    // Render asleep/unavailable: try public Reclaim /transit/v1/plan fallback
  }

  const fromLabel = fromName || fromStopId;
  const toLabel = toName || toStopId;
  const remote = (await fetchJsonWithTimeout(
    `${RECLAIM_TRANSIT_REST}/plan?system=apsrtc&from=${encodeURIComponent(fromLabel)}&to=${encodeURIComponent(toLabel)}&max=8`,
    12000,
    signal,
  )) as { options?: Array<Record<string, unknown>> };

  return buildReclaimFallbackOptions(remote, fromLabel, toLabel);
}
