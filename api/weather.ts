import { json, limit, route } from '../server/http.js';
import { HttpError } from '../server/store.js';
import { weatherUrl } from '../src/lib/meteo.js';

/** Backup for shared networks that used up their free weather quota. Answers are shared through Vercel's cache. */
export const GET = route(async (req) => {
  limit(req, 'weather', 40, 60 * 60e3);
  const q = new URL(req.url).searchParams; const list = (k: string) => (q.get(k) ?? '').split(',').filter(Boolean).map(Number); const lat = list('lat'); const lon = list('lon');
  if (!lat.length || lat.length > 40 || lat.length !== lon.length || lat.some((v) => !(v >= 6 && v <= 38)) || lon.some((v) => !(v >= 67 && v <= 98))) throw new HttpError(400, 'Send up to 40 places in India.');
  const r = await fetch(weatherUrl(lat.map((v, i) => ({ lat: v, lon: lon[i] }))), { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new HttpError(502, 'The weather service has no readings for us right now.');
  return json(await r.json(), 200, { 'cache-control': 'public, max-age=300, s-maxage=1200, stale-while-revalidate=21600, stale-if-error=86400' });
});
