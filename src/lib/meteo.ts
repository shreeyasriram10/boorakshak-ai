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
