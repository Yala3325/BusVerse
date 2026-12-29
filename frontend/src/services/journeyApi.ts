import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type { JourneyOption, NearbyBusItem, NearbyStopDetail, StopSummary } from '@/types/transit';

const RECLAIM_TRANSIT_REST = 'https://api.reclaim.city/transit/v1';

async function fetchJsonWithTimeout(url: string, timeoutMs = 15000): Promise<unknown> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as unknown;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function searchStops(query: string): Promise<StopSummary[]> {
  const params = new URLSearchParams({ q: query, limit: '20' });
  try {
    const data = await fetchJsonWithTimeout(`${BASE}/api/v1/stops/search?${params.toString()}`, 12000);
    if (Array.isArray(data)) return data as StopSummary[];
  } catch {
    // Fallback to public Reclaim Transit /stops if Render backend is asleep/unavailable
  }

  const clean = query.trim();
  if (!clean) return [];
  const remote = (await fetchJsonWithTimeout(
    `${RECLAIM_TRANSIT_REST}/stops?system=apsrtc&q=${encodeURIComponent(clean)}&limit=15`,
    10000,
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

export async function fetchJourneyOptions(
  fromStopId: string,
  toStopId: string,
  fromName?: string,
  toName?: string,
  journeyDate?: string,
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
    const data = await fetchJsonWithTimeout(`${BASE}/api/v1/journey?${params.toString()}`, 20000);
    if (Array.isArray(data)) return data as JourneyOption[];
  } catch {
    // Render asleep/unavailable: try public Reclaim /transit/v1/plan fallback
  }

  const fromLabel = fromName || fromStopId;
  const toLabel = toName || toStopId;
  const remote = (await fetchJsonWithTimeout(
    `${RECLAIM_TRANSIT_REST}/plan?system=apsrtc&from=${encodeURIComponent(fromLabel)}&to=${encodeURIComponent(toLabel)}&max=8`,
    12000,
  )) as { options?: Array<Record<string, unknown>> };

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
      legs,
      scheduleSource: 'official_schedule' as const,
    };
  });
}
