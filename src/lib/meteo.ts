import type { Reading, Station } from './types.js';

/** Shared by the browser and the server. */
export function weatherUrl(places: { lat: number; lon: number }[]) {
  return `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: places.map((s) => s.lat).join(','), longitude: places.map((s) => s.lon).join(','),
    hourly: 'precipitation,snowfall,temperature_2m,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm',
    current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code',
    past_days: '30', forecast_days: '5', timeformat: 'unixtime', timezone: 'Asia/Kolkata',
  })}`;
}

type Nums = (number | null)[];
type Row = {
  elevation: number;
  current: { time: number; temperature_2m: number; relative_humidity_2m: number; precipitation: number; wind_speed_10m: number; weather_code: number };
  hourly: { time: number[]; precipitation: Nums; snowfall?: Nums; temperature_2m: Nums; soil_moisture_9_to_27cm: Nums; soil_moisture_27_to_81cm: Nums };
};

/** Fresh snow holds water in place, so it does not count as rain. 7 cm of snow is about 10 mm of water. */
export const liquid = (total: number | null | undefined, snowCm: number | null | undefined) => Math.max(0, Math.round(((total ?? 0) - ((snowCm ?? 0) * 10) / 7) * 10) / 10);

export function parseWeather(data: unknown, stations: Pick<Station, 'id'>[], at = Date.now()): Record<string, Reading> {
  const rows = (Array.isArray(data) ? data : [data]) as Row[]; const out: Record<string, Reading> = {};
  rows.forEach((r, i) => {
    const st = stations[i]; if (!st || !r?.hourly) return;
    let lastSoil = 0; let lastTemp = 20; const h = r.hourly;
    out[st.id] = {
      t: h.time.map((x) => x * 1000), rain: h.precipitation.map((v, k) => liquid(v, h.snowfall?.[k])),
      temp: h.temperature_2m.map((v) => (v == null ? lastTemp : (lastTemp = v))),
      soilWater: h.time.map((_, k) => { const a = h.soil_moisture_9_to_27cm[k]; const b = h.soil_moisture_27_to_81cm[k]; if (a != null && b != null) lastSoil = Math.round(((a + b) / 2) * 1000) / 1000; return lastSoil; }),
      snow24: Math.round((h.snowfall ?? []).reduce<number>((s, v, k) => s + (h.time[k] * 1000 > at - 864e5 && h.time[k] * 1000 <= at ? v ?? 0 : 0), 0) * 10) / 10,
      current: { time: r.current.time * 1000, temp: r.current.temperature_2m, humidity: r.current.relative_humidity_2m, rain: r.current.precipitation, wind: r.current.wind_speed_10m, code: r.current.weather_code },
      elevation: r.elevation, fetchedAt: at,
    };
  });
  if (!Object.keys(out).length) throw new Error('The weather service returned no usable readings');
  return out;
}

/** Distances in metres: the ground at the place itself, then hillsides about 1.4 and 2.2 km away. */
const RINGS = [400, 1200, 1600, 2000, 2400];
/**
 * Steepest hillside within 2.4 km, from the Copernicus 90 m elevation model.
 * Debris runs far downhill, so a flat village below a steep hill is still exposed.
 */
export async function fetchSlopes(places: Pick<Station, 'id' | 'lat' | 'lon'>[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}; const size = 1 + RINGS.length * 8;
  const steep = (rise: number, run: number) => (Math.atan(Math.abs(rise) / run) * 180) / Math.PI;
  for (let i = 0; i < places.length; i += 2) {
    const group = places.slice(i, i + 2);
    const pts = group.flatMap((s) => [[s.lat, s.lon], ...RINGS.flatMap((r) => Array.from({ length: 8 }, (_, k) => {
      const d = r / 111320; const e = d / Math.cos((s.lat * Math.PI) / 180); const a = (k * Math.PI) / 4; return [s.lat + d * Math.sin(a), s.lon + e * Math.cos(a)];
    }))]);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p[0].toFixed(5)).join(',')}&longitude=${pts.map((p) => p[1].toFixed(5)).join(',')}`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`The elevation service answered with status ${r.status}`);
      const { elevation } = (await r.json()) as { elevation: number[] };
      group.forEach((s, g) => {
        const e = elevation.slice(g * size, (g + 1) * size); const at = (ring: number, k: number) => e[1 + ring * 8 + k]; let best = 0;
        for (let k = 0; k < 8; k++) best = Math.max(best, steep(at(0, k) - e[0], 400), steep(at(2, k) - at(1, k), 400), steep(at(4, k) - at(3, k), 400));
        out[s.id] = Math.round(best * 10) / 10;
      });
    } catch (e) { if (!Object.keys(out).length) throw e; return out; } // keep what we have, the rest is fetched next time
  }
  return out;
}
