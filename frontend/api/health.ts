import {
  APPROVED_UPSTREAM_URLS,
  CACHE_TTL_SECONDS,
  PROVIDER_ATTRIBUTION,
  jsonResponse,
} from './_lib/apsrtc.js';

export async function GET(): Promise<Response> {
  return jsonResponse(
    {
      status: 'ok',
      runtime: 'vercel-serverless',
      provider: PROVIDER_ATTRIBUTION,
      cacheTtlSeconds: CACHE_TTL_SECONDS,
      independentOfRender: true,
      approvedSources: Object.values(APPROVED_UPSTREAM_URLS),
      checkedAt: new Date().toISOString(),
    },
    200,
    'no-store, max-age=0',
  );
}
