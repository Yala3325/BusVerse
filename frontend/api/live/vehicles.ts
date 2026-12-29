import { getLiveVehiclesSnapshot, jsonResponse } from '../_lib/apsrtc.js';

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const freshnessFilter = url.searchParams.get('freshness');

    const { httpStatus, cacheHeader, envelope } = await getLiveVehiclesSnapshot();
    const vehicles =
      freshnessFilter && ['fresh', 'stale', 'unavailable'].includes(freshnessFilter)
        ? envelope.vehicles.filter((v) => v.freshness === freshnessFilter)
        : envelope.vehicles;

    return jsonResponse(
      {
        status: envelope.status,
        vehicles,
      },
      httpStatus,
      cacheHeader,
    );
  } catch (err) {
    return jsonResponse(
      {
        status: {
          state: 'unavailable',
          sourceUrl: 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json',
          activeSource: 'none',
          usingCachedSnapshot: false,
          fetchedAt: new Date().toISOString(),
          latestFixAt: null,
          cacheTtlSeconds: 30,
          cacheAgeSeconds: 0,
          dataFreshness: 'unavailable',
          lastCheckedAt: new Date().toISOString(),
          lastSuccessAt: null,
          reportedVehicleCount: 0,
          freshVehicleCount: 0,
          staleVehicleCount: 0,
          unavailableVehicleCount: 0,
          newestFixAgeSeconds: null,
          message: err instanceof Error ? err.message : 'Unexpected Vercel live feed error',
        },
        vehicles: [],
      },
      503,
      'no-store, max-age=0',
    );
  }
}
