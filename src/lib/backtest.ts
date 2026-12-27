import { rainRatio, saturationOf } from './assess';
import { fetchSlopes, getJson } from './feeds';
import { liquid } from './meteo';
import { riskScore, SOILS, type Soil } from './risk';

/** Landslides that were widely reported, with the date of the slide. */
export const EVENTS: { id: string; name: string; state: string; day: string; lat: number; lon: number; soil: Soil }[] = [
  { id: 'wayanad', name: 'Mundakkai and Chooralmala, Wayanad', state: 'Kerala', day: '2024-07-30', lat: 11.493, lon: 76.156, soil: 'Laterite' },
  { id: 'aizawl', name: 'Melthum, Aizawl', state: 'Mizoram', day: '2024-05-28', lat: 23.692, lon: 92.717, soil: 'Clay' },
  { id: 'shimla', name: 'Summer Hill, Shimla', state: 'Himachal Pradesh', day: '2023-08-14', lat: 31.112, lon: 77.139, soil: 'Silt Loam' },
  { id: 'irshalwadi', name: 'Irshalwadi, Raigad', state: 'Maharashtra', day: '2023-07-19', lat: 18.927, lon: 73.232, soil: 'Laterite' },
  { id: 'pettimudi', name: 'Pettimudi, Idukki', state: 'Kerala', day: '2020-08-06', lat: 10.17, lon: 77.01, soil: 'Laterite' },
  { id: 'puthumala', name: 'Puthumala, Wayanad', state: 'Kerala', day: '2019-08-08', lat: 11.513, lon: 76.136, soil: 'Laterite' },
  { id: 'malin', name: 'Malin, Pune', state: 'Maharashtra', day: '2014-07-30', lat: 19.161, lon: 73.688, soil: 'Laterite' },
  { id: 'coonoor', name: 'Coonoor and Ooty, Nilgiris', state: 'Tamil Nadu', day: '2009-11-10', lat: 11.353, lon: 76.796, soil: 'Laterite' },
];
export type Result = { id: string; score: number; rain24: number; higher: number; alarms: number; days: number; slope: number };
type Hourly = { hourly: { time: string[]; precipitation: (number | null)[]; snowfall: (number | null)[]; temperature_2m: (number | null)[]; soil_moisture_7_to_28cm: (number | null)[]; soil_moisture_28_to_100cm: (number | null)[] } };
const KEY = 'bhoorakshak.backtest.v2.';

/** Scores every hour of that year with today's formula, using only the weather archive. */
export async function runEvent(e: (typeof EVENTS)[number]): Promise<Result> {
  try { const c = JSON.parse(localStorage.getItem(KEY + e.id) ?? ''); if (c?.id === e.id) return c; } catch { /* not run yet */ }
  const y = e.day.slice(0, 4);
  const [slopes, j] = await Promise.all([fetchSlopes([{ id: e.id, lat: e.lat, lon: e.lon }]), getJson<Hourly>(`https://archive-api.open-meteo.com/v1/archive?latitude=${e.lat}&longitude=${e.lon}&start_date=${y}-01-01&end_date=${y}-12-31&hourly=precipitation,snowfall,temperature_2m,soil_moisture_7_to_28cm,soil_moisture_28_to_100cm&timezone=Asia%2FKolkata`, 40000)]);
  const h = j.hourly; const p = new Float64Array(h.time.length + 1); h.precipitation.forEach((v, i) => { p[i + 1] = p[i] + liquid(v, h.snowfall[i]); });
  const byDay = new Map<string, number>(); let rain24 = 0;
  h.time.forEach((t, i) => {
    const wet = ((h.soil_moisture_7_to_28cm[i] ?? 0) + (h.soil_moisture_28_to_100cm[i] ?? 0)) / 2;
    const s = riskScore(rainRatio(p, i).ratio, saturationOf(wet, e.soil), slopes[e.id], SOILS[e.soil].points, 55, h.temperature_2m[i] ?? 20);
    const d = t.slice(0, 10); byDay.set(d, Math.max(byDay.get(d) ?? 0, s)); if (d === e.day && i >= 23) rain24 = Math.max(rain24, p[i + 1] - p[i - 23]);
  });
  const score = byDay.get(e.day) ?? 0; const all = [...byDay.values()];
  const r: Result = { id: e.id, score, rain24, higher: all.filter((v) => v > score).length, alarms: all.filter((v) => v >= 65).length, days: all.length, slope: slopes[e.id] };
  try { localStorage.setItem(KEY + e.id, JSON.stringify(r)); } catch { /* full */ }
  return r;
}
