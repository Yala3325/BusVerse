import {
  EDGE_CACHE_HEADER,
  getTripUpdatesSnapshot,
  jsonResponse,
} from '../_lib/apsrtc.js';

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const rawLimit = Number(url.searchParams.get('limit'));
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(2000, Math.round(rawLimit)) : 500;
    const payload = await getTripUpdatesSnapshot(limit);
    return jsonResponse(payload, 200, EDGE_CACHE_HEADER);
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 503;
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Trip updates unavailable',
        fetchedAt: new Date().toISOString(),
        updates: [],
      },
      status,
      'no-store, max-age=0',
    );
  }
}
