import { getVehicleInfoSnapshot, jsonResponse } from '../_lib/apsrtc.js';

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const vehicleId = url.searchParams.get('vehicle_id');
    const payload = await getVehicleInfoSnapshot(vehicleId);
    return jsonResponse(
      payload,
      200,
      'public, s-maxage=60, stale-while-revalidate=120',
    );
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 503;
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Vehicle info unavailable',
        fetchedAt: new Date().toISOString(),
      },
      status,
      'no-store, max-age=0',
    );
  }
}
