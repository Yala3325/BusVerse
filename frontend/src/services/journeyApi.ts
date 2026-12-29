import { API_BASE_URL as BASE } from '@/services/apiConfig';
import type { JourneyOption, NearbyBusItem, NearbyStopDetail, StopSummary } from '@/types/transit';

export async function searchStops(query: string): Promise<StopSummary[]> {
  const params = new URLSearchParams({ q: query, limit: '20' });
  const response = await fetch(`${BASE}/api/v1/stops/search?${params.toString()}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as StopSummary[];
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
  const response = await fetch(`${BASE}/api/v1/buses/nearby?${params.toString()}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as NearbyBusItem[];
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
  const response = await fetch(`${BASE}/api/v1/stops/nearby?${params.toString()}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as NearbyStopDetail[];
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
  const response = await fetch(`${BASE}/api/v1/journey?${params.toString()}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as JourneyOption[];
}
