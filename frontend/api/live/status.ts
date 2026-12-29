import {
  EDGE_CACHE_HEADER,
  getFeedStatusSnapshot,
  jsonResponse,
} from '../_lib/apsrtc.js';

export async function GET(): Promise<Response> {
  try {
    const payload = await getFeedStatusSnapshot();
    return jsonResponse(payload, 200, EDGE_CACHE_HEADER);
  } catch (err) {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 503;
    return jsonResponse(
      {
        feedStatus: 'unavailable',
        error: err instanceof Error ? err.message : 'Feed status unavailable',
        fetchedAt: new Date().toISOString(),
      },
      status,
      'no-store, max-age=0',
    );
  }
}
