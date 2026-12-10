import { getFreebies } from '../lib/freebies.js';

/*
 * GET /api/freebies — Vercel function (also served by the Vite dev server).
 *
 * Vercel's CDN caches the response, so most visitors never trigger a fetch from
 * the stores. If any source failed, the response is cached only briefly so it
 * recovers quickly.
 */
export async function GET() {
  const data = await getFreebies();
  const allOk = data.sources.every((s) => s.ok);
  return Response.json(data, {
    headers: {
      'Cache-Control': allOk
        ? 'public, s-maxage=900, stale-while-revalidate=3600'
        : 'public, s-maxage=120, stale-while-revalidate=600',
    },
  });
}
