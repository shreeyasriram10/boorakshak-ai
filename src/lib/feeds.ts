import type { Quake, Reading, Station } from './types';

async function getJson<T>(url: string, timeout = 20000): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!r.ok) {
    let reason = '';
    try { reason = (await r.json()).reason ?? ''; } catch { /* no body */ }
    throw new Error(reason || `The service answered with status ${r.status}`);
  }
  return r.json();
}
const list = <T,>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);

type MeteoRow = {
  elevation: number;
  current: { time: number; temperature_2m: number; relative_humidity_2m: number; precipitation: number; wind_speed_10m: number; weather_code: number };
  hourly: { time: number[]; precipitation: (number | null)[]; temperature_2m: (number | null)[]; soil_moisture_9_to_27cm: (number | null)[]; soil_moisture_27_to_81cm: (number | null)[] };
};

/** 30 past days and 4 forecast days, hourly, for every station in one request. */
export async function fetchWeather(stations: Station[]): Promise<Record<string, Reading>> {
  if (!stations.length) return {};
  const q = new URLSearchParams({
    latitude: stations.map((s) => s.lat).join(','),
    longitude: stations.map((s) => s.lon).join(','),
    hourly: 'precipitation,temperature_2m,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm',
    current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code',
    past_days: '30', forecast_days: '5', timeformat: 'unixtime', timezone: 'Asia/Kolkata',
  });
  const rows = list(await getJson<MeteoRow | MeteoRow[]>(`https://api.open-meteo.com/v1/forecast?${q}`, 30000));
  const at = Date.now();
  const out: Record<string, Reading> = {};
  rows.forEach((r, i) => {
    const st = stations[i];
    if (!st || !r?.hourly) return;
    let lastSoil = 0; let lastTemp = 20;
    const soilWater = r.hourly.time.map((_, k) => {
      const a = r.hourly.soil_moisture_9_to_27cm[k]; const b = r.hourly.soil_moisture_27_to_81cm[k];
      if (a != null && b != null) lastSoil = (a + b) / 2;
      return lastSoil;
    });
    out[st.id] = {
      t: r.hourly.time.map((x) => x * 1000),
      rain: r.hourly.precipitation.map((v) => v ?? 0),
      temp: r.hourly.temperature_2m.map((v) => (v == null ? lastTemp : (lastTemp = v))),
      soilWater,
      current: {
        time: r.current.time * 1000, temp: r.current.temperature_2m, humidity: r.current.relative_humidity_2m,
        rain: r.current.precipitation, wind: r.current.wind_speed_10m, code: r.current.weather_code,
      },
      elevation: r.elevation, fetchedAt: at,
    };
  });
  if (!Object.keys(out).length) throw new Error('The weather service returned no usable readings');
  return out;
}

const RING_M = 400;
/** Steepest average slope within 400 m, from the Copernicus 90 m elevation model. */
export async function fetchSlopes(stations: Station[]): Promise<Record<string, number>> {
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
