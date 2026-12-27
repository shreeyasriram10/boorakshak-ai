import { bandOf, BAND_ORDER, caine, computeRisk, riskScore, SOILS, WINDOWS } from './risk.js';
import type { Anomaly, Assessment, Incident, Quake, Reading, Station } from './types.js';

export const STALE_MS = 3 * 3600e3;
export const OFFLINE_MS = 24 * 3600e3;
export const DEFAULT_SLOPE = 20;

export const saturationOf = (water: number, soil: Station['soil']) =>
  Math.min(100, Math.max(0, (water / SOILS[soil].porosity) * 100));

const prefix = (rain: number[]) => {
  const p = new Float64Array(rain.length + 1);
  for (let i = 0; i < rain.length; i++) p[i + 1] = p[i] + rain[i];
  return p;
};
/** Worst rain window ending at hour i. */
export function rainRatio(p: Float64Array, i: number) {
  let ratio = 0; let window = 24;
  for (const w of WINDOWS) {
    if (i + 1 < w) break;
    const r = (p[i + 1] - p[i + 1 - w]) / w / caine(w);
    if (r > ratio) { ratio = r; window = w; }
  }
  return { ratio, window };
}

export function assess(s: Station, r: Reading, slope: number | undefined, now = Date.now()): Assessment {
  const p = prefix(r.rain);
  const usedSlope = s.slopeOverride ?? slope ?? DEFAULT_SLOPE;
  const soilPoints = SOILS[s.soil].points;
  let nowIdx = 0;
  while (nowIdx + 1 < r.t.length && r.t[nowIdx + 1] <= now) nowIdx++;
  const scores = r.t.map((_, i) =>
    riskScore(rainRatio(p, i).ratio, saturationOf(r.soilWater[i], s.soil), usedSlope, soilPoints, s.vegetation, r.temp[i]));
  const { window } = rainRatio(p, nowIdx);
  const sum = (h: number) => p[nowIdx + 1] - p[Math.max(0, nowIdx + 1 - h)];
  const saturation = saturationOf(r.soilWater[nowIdx], s.soil);
  const current = computeRisk({
    rainMm: sum(window), rainHours: window, soilSaturation: saturation, slope: usedSlope,
    soil: s.soil, vegetation: s.vegetation, temperature: r.temp[nowIdx],
  });
  let pi = Math.min(nowIdx + 1, scores.length - 1);
  for (let i = pi; i < Math.min(scores.length, nowIdx + 73); i++) if (scores[i] > scores[pi]) pi = i;
  const age = now - r.fetchedAt;
  return {
    stationId: s.id, now: current, nowIdx, window, rain24: sum(24), rain72: sum(72), saturation,
    slope: usedSlope, slopeKnown: s.slopeOverride != null || slope != null, t: r.t, scores,
    peak: { score: scores[pi], band: bandOf(scores[pi]), t: r.t[pi] },
    change24: scores[nowIdx] - scores[Math.max(0, nowIdx - 24)],
    status: age > OFFLINE_MS ? 'offline' : age > STALE_MS ? 'stale' : 'live', fetchedAt: r.fetchedAt,
  };
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** Unusual things in the data, each with the reason it was flagged. */
export function findAnomalies(
  stations: Station[], readings: Record<string, Reading>, as: Record<string, Assessment>, quakes: Quake[], now = Date.now(),
): Anomaly[] {
  const out: Anomaly[] = [];
  for (const s of stations) {
    const a = as[s.id]; const r = readings[s.id];
    if (!a || !r || !s.enabled) continue;
    const p = prefix(r.rain);
    // Compare today's rolling 24 h rain with every earlier 24 h block in the last 30 days.
    const past: number[] = [];
    for (let i = a.nowIdx - 24; i >= 23; i -= 24) past.push(p[i + 1] - p[i - 23]);
    const max = Math.max(0, ...past);
    if (a.status === 'live') {
      if (a.rain24 >= 15 && a.rain24 > max && past.length >= 14) {
        out.push({ id: `rain-${s.id}`, stationId: s.id, kind: 'observed', severity: a.now.aboveMinimum ? 'warning' : 'info',
          title: `Wettest 24 hours in a month at ${s.name}`,
          why: `${a.rain24.toFixed(0)} mm in the last 24 h. The highest earlier day in the past ${past.length} days had ${max.toFixed(0)} mm.` });
      }
      const before = saturationOf(r.soilWater[Math.max(0, a.nowIdx - 24)], s.soil);
      if (a.saturation - before >= 10) {
        out.push({ id: `soil-${s.id}`, stationId: s.id, kind: 'observed', severity: 'warning',
          title: `Soil is wetting quickly at ${s.name}`,
          why: `Root-zone saturation went from ${before.toFixed(0)}% to ${a.saturation.toFixed(0)}% in 24 h.` });
      }
      if (a.change24 >= 15) {
        out.push({ id: `jump-${s.id}`, stationId: s.id, kind: 'observed', severity: 'warning',
          title: `Risk is climbing at ${s.name}`, why: `The risk score rose ${a.change24} points in 24 h, to ${a.now.score}.` });
      }
      if (a.now.band === 'extreme' || a.now.band === 'high') {
        out.push({ id: `band-${s.id}`, stationId: s.id, kind: 'observed', severity: a.now.band === 'extreme' ? 'critical' : 'warning',
          title: `${a.now.band === 'extreme' ? 'Extreme' : 'High'} landslide risk at ${s.name}`,
          why: topReasons(a).join('. ') + '.' });
      }
      if (BAND_ORDER.indexOf(a.peak.band) > BAND_ORDER.indexOf(a.now.band) && a.peak.score >= 40) {
        const h = Math.max(1, Math.round((a.peak.t - now) / 3600e3));
        out.push({ id: `peak-${s.id}`, stationId: s.id, kind: 'forecast', severity: a.peak.score >= 65 ? 'warning' : 'info',
          title: `${s.name} may reach ${a.peak.band} risk`,
          why: `The rain and soil forecast takes the score from ${a.now.score} to ${a.peak.score} in about ${h} h.` });
      }
    }
  }
  for (const q of quakes) {
    if (q.mag < 4.5 || now - q.time > 7 * 864e5) continue;
    const near = stations.filter((s) => s.enabled).map((s) => ({ s, d: distanceKm(s, q) })).sort((x, y) => x.d - y.d)[0];
    if (near && near.d <= 300) {
      out.push({ id: `quake-${q.id}`, stationId: near.s.id, kind: 'observed', severity: q.mag >= 6 ? 'critical' : 'info',
        title: `M${q.mag.toFixed(1)} earthquake ${Math.round(near.d)} km from ${near.s.name}`,
        why: `${q.place}, depth ${Math.round(q.depth)} km. Shaking can loosen slopes, but the risk score does not include it.`, lat: q.lat, lon: q.lon });
    }
  }
  const rank = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export const topReasons = (a: Assessment, n = 3) =>
  [...a.now.parts].sort((x, y) => y.points - x.points).slice(0, n).map((p) => p.why);

export function priorityOf(i: Incident, as: Record<string, Assessment>, now = Date.now()) {
  const reasons: string[] = [];
  let v = i.severity * 15; reasons.push(`severity ${i.severity} of 4: ${i.severity * 15}`);
  const local = i.stationId ? as[i.stationId]?.now.score : undefined;
  if (local != null) { const x = Math.round(local * 0.2); v += x; reasons.push(`risk ${local} nearby: ${x}`); }
  if (i.status === 'Reported') {
    const x = Math.min(10, Math.floor((now - i.created) / 600e3)); v += x; reasons.push(`waiting for acknowledgement: ${x}`);
  }
  if (i.escalation) { v += i.escalation * 5; reasons.push(`escalated: ${i.escalation * 5}`); }
  return { value: Math.min(100, v), reasons };
}
