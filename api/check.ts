import { assess } from '../src/lib/assess.js';
import { parseWeather, weatherUrl } from '../src/lib/meteo.js';
import { defaultStations } from '../src/data.js';
import { json, route } from '../server/http.js';
import { broadcast } from '../server/push.js';
import { read, update } from '../server/store.js';

type Memo = { at: number; ok: boolean; note: string; slopes: Record<string, number>; level: Record<string, number>; sent: number };
const EMPTY: Memo = { at: 0, ok: false, note: '', slopes: {}, level: {}, sent: 0 };
const GAP = 100 * 60e3;

async function slopesFor() {
  const out: Record<string, number> = {};
  for (let i = 0; i < defaultStations.length; i += 11) {
    const g = defaultStations.slice(i, i + 11); const p = g.flatMap((s) => { const d = 400 / 111320; const e = d / Math.cos((s.lat * Math.PI) / 180); return [[s.lat, s.lon], ...Array.from({ length: 8 }, (_, k) => [s.lat + d * Math.sin((k * Math.PI) / 4), s.lon + e * Math.cos((k * Math.PI) / 4)])]; });
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${p.map((x) => x[0].toFixed(5))}&longitude=${p.map((x) => x[1].toFixed(5))}`, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('elevation');
    const { elevation } = (await r.json()) as { elevation: number[] }; g.forEach((s, k) => { const e = elevation.slice(k * 9, k * 9 + 9); out[s.id] = Math.round((Math.atan(Math.max(...e.slice(1).map((v) => Math.abs(v - e[0]))) / 400) * 1800) / Math.PI) / 10; });
  }
  return out;
}

/**
 * Runs on a schedule, so alerts go out even when nobody has the app open.
 * Anyone can call it, but it does nothing if it already ran in the last 100 minutes.
 */
export const GET = route(async () => {
  const last = await read<Memo>('check', EMPTY, 60e3); if (Date.now() - last.at < (last.ok ? GAP : 20 * 60e3)) return json({ skipped: true, at: last.at, ok: last.ok, note: last.note, sent: last.sent });
  let memo: Memo; const messages: { title: string; body: string; id: string; region: string; high: number }[] = [];
  try {
    const r = await fetch(weatherUrl(defaultStations), { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error(`The weather service answered ${r.status}`);
    const readings = parseWeather(await r.json(), defaultStations); const slopes = Object.keys(last.slopes).length ? last.slopes : await slopesFor(); const level: Record<string, number> = {};
    for (const s of defaultStations) {
      const a = assess(s, readings[s.id], slopes[s.id]); const now = a.now.score >= 85 ? 3 : a.now.score >= 65 ? 2 : a.peak.score >= 65 ? 1 : 0; level[s.id] = now;
      if (now > (last.level[s.id] ?? 0)) messages.push({ id: s.id, region: s.region, high: now, title: now === 1 ? `${s.name} may reach high landslide risk` : `${now === 3 ? 'Extreme' : 'High'} landslide risk at ${s.name}`, body: now === 1 ? `Forecast score ${a.peak.score}. Not an official warning. Follow IMD and your district.` : `Score ${a.now.score}. ${a.now.parts[0].why}. Not an official warning. Emergency: 112.` });
    }
    memo = { at: Date.now(), ok: true, note: `${defaultStations.length} stations checked`, slopes, level, sent: 0 };
  } catch (e) { console.error(`Check failed: ${e instanceof Error ? e.message : e}`); memo = { ...last, at: Date.now(), ok: false, note: 'The weather service did not answer', sent: 0 }; }
  // Save first: two runs at the same time must not both send.
  const mine = await update<Memo, boolean>('check', EMPTY, (d) => { if (Date.now() - d.at < (d.ok ? GAP : 20 * 60e3)) return false; Object.assign(d, memo); return true; });
  if (!mine) return json({ skipped: true });
  let accepted = 0; for (const m of messages.sort((a, b) => b.high - a.high).slice(0, 5)) accepted += (await broadcast({ title: m.title, body: m.body, url: `/#/map/${m.id}`, tag: `risk-${m.id}` }, m.region)).accepted;
  return json({ at: memo.at, ok: memo.ok, note: memo.note, alerts: messages.length, accepted });
});
