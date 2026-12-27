import { liquid, parseWeather, weatherUrl } from './meteo';
import type { Quake, Reading, Station } from './types';

export async function getJson<T>(url: string, timeout = 20000): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!r.ok) {
    let reason = '';
    try { reason = (await r.json()).reason ?? ''; } catch { /* no body */ }
    throw new Error(reason || `The service answered with status ${r.status}`);
  }
  return r.json();
}
/**
 * 30 past days and 4 forecast days, hourly, for every station in one request.
 * If this network has used up the free quota, the app's own server is asked instead.
 */
export async function fetchWeather(stations: Station[]): Promise<Record<string, Reading>> {
  if (!stations.length) return {};
  let data: unknown;
  try { data = await getJson(weatherUrl(stations), 30000); } catch (e) {
    try { data = await getJson(`/api/weather?lat=${stations.map((s) => s.lat)}&lon=${stations.map((s) => s.lon)}`, 30000); } catch { throw e; }
  }
  return parseWeather(data, stations);
}

const RING_M = 400;
/** Steepest average slope within 400 m, from the Copernicus 90 m elevation model. */
export async function fetchSlopes(stations: Pick<Station, "id" | "lat" | "lon">[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (let i = 0; i < stations.length; i += 11) {
    const group = stations.slice(i, i + 11);
    const pts = group.flatMap((s) => {
      const dLat = RING_M / 111320; const dLon = dLat / Math.cos((s.lat * Math.PI) / 180);
      return [[s.lat, s.lon], ...Array.from({ length: 8 }, (_, k) => {
        const a = (k * Math.PI) / 4;
        return [s.lat + dLat * Math.sin(a), s.lon + dLon * Math.cos(a)];
      })];
    });
    const { elevation } = await getJson<{ elevation: number[] }>(
      `https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p[0].toFixed(5)).join(',')}&longitude=${pts.map((p) => p[1].toFixed(5)).join(',')}`);
    group.forEach((s, g) => {
      const e = elevation.slice(g * 9, g * 9 + 9);
      const rise = Math.max(...e.slice(1).map((v) => Math.abs(v - e[0])));
      out[s.id] = Math.round((Math.atan(rise / RING_M) * 180) / Math.PI * 10) / 10;
    });
  }
  return out;
}

export async function fetchQuakes(): Promise<Quake[]> {
  type F = { id: string; properties: { mag: number; place: string; time: number; url: string }; geometry: { coordinates: [number, number, number] } };
  const start = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const j = await getJson<{ features: F[] }>(
    `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minlatitude=6&maxlatitude=37&minlongitude=68&maxlongitude=98&minmagnitude=3.5&orderby=time&limit=200&starttime=${start}`);
  return j.features.map((f) => ({
    id: f.id, mag: f.properties.mag, place: f.properties.place, time: f.properties.time,
    url: /^https:\/\/earthquake\.usgs\.gov\//.test(f.properties.url) ? f.properties.url : 'https://earthquake.usgs.gov/',
    lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2],
  }));
}

export type DailyRain = { day: string; mm: number }[];
/** Daily rain for the last five years (ERA5-based archive), for one place. */
export async function fetchHistory(s: Pick<Station, 'lat' | 'lon'>): Promise<DailyRain> {
  const day = (offset: number) => new Date(Date.now() + 19800e3 - offset * 864e5).toISOString().slice(0, 10);
  const j = await getJson<{ daily: { time: string[]; precipitation_sum: (number | null)[] } }>(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${s.lat}&longitude=${s.lon}&start_date=${day(365 * 5 + 31)}&end_date=${day(2)}&daily=precipitation_sum&timezone=Asia%2FKolkata`, 30000);
  return j.daily.time.flatMap((d, i) => (j.daily.precipitation_sum[i] == null ? [] : [{ day: d, mm: j.daily.precipitation_sum[i]! }]));
}

export type Place = { id: number; name: string; latitude: number; longitude: number; admin1?: string; admin2?: string };
export async function searchPlaces(name: string): Promise<Place[]> {
  const j = await getJson<{ results?: Place[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&countryCode=IN&language=en`, 10000);
  return j.results ?? [];
}

export const weatherText = (code: number) =>
  code === 0 ? 'Clear' : code <= 2 ? 'Partly cloudy' : code === 3 ? 'Overcast' : code <= 48 ? 'Fog'
    : code <= 57 ? 'Drizzle' : code <= 67 ? 'Rain' : code <= 77 ? 'Snow' : code <= 82 ? 'Showers' : code <= 86 ? 'Snow showers' : 'Thunderstorm';
