import { describe, expect, it } from 'vitest';
import { bandOf, caine, computeRisk, type RiskInput } from './risk';
import { assess, distanceKm, findAnomalies } from './assess';
import { defaultStations } from '../data';
import type { Reading } from './types';

const base: RiskInput = { rainMm: 0, rainHours: 24, soilSaturation: 0, slope: 0, soil: 'Laterite', vegetation: 100, temperature: 24 };
const risk = (o: Partial<RiskInput>) => computeRisk({ ...base, ...o });
const H = 3600e3; const now = Date.UTC(2026, 6, 20, 6);
const reading = (rainAt: (h: number) => number, soil = 0.25): Reading => {
  const t = Array.from({ length: 24 * 34 }, (_, i) => now + (i - 24 * 30) * H);
  return { t, rain: t.map((x) => rainAt((x - now) / H)), soilWater: t.map(() => soil), temp: t.map(() => 20),
    current: { time: now, temp: 20, humidity: 90, wind: 5, rain: 0, code: 61 }, elevation: 2000, fetchedAt: now };
};

describe('risk model', () => {
  it('does not call dry flat ground dangerous (the old formula gave 87)', () => {
    expect(risk({ vegetation: 0 }).score).toBe(0);
    expect(risk({ slope: 25, soilSaturation: 30, vegetation: 50 }).band).toBe('low');
  });
  it('rates the original default inputs as extreme', () => {
    expect(risk({ rainMm: 64 * 8, rainHours: 8, soilSaturation: 67, slope: 28, vegetation: 48 }).band).toBe('extreme');
  });
  it('rises with rain, wetness and slope, and falls with vegetation', () => {
    const mid = { rainMm: 40, soilSaturation: 60, slope: 22, vegetation: 50 };
    const m = risk(mid).score;
    expect(risk({ ...mid, rainMm: 80 }).score).toBeGreaterThan(m);
    expect(risk({ ...mid, soilSaturation: 90 }).score).toBeGreaterThan(m);
    expect(risk({ ...mid, slope: 32 }).score).toBeGreaterThan(m);
    expect(risk({ ...mid, vegetation: 100 }).score).toBeLessThan(m);
  });
  it('does not raise a high alert for light rain on a steep, saturated slope', () => {
    // Shimla, 27 Dec 2026: 5.2 mm in 3 h, saturated soil, 31 degree slope
    const shimla = { rainMm: 5.2, rainHours: 3, soilSaturation: 100, slope: 31, soil: 'Silt Loam' as const, vegetation: 50, temperature: 3 };
    expect(risk(shimla).band).toBe('moderate');
    expect(risk({ ...shimla, rainMm: 0 }).band).toBe('low');
    expect(risk({ ...shimla, rainMm: 60, rainHours: 24 }).band).toBe('high');
  });
  it('uses soil type', () => expect(risk({ slope: 30, soil: 'Clay' }).score).toBeGreaterThan(risk({ slope: 30, soil: 'Alluvial' }).score));
  it('has parts that add up to the score', () => {
    const r = risk({ rainMm: 60, soilSaturation: 70, slope: 24, vegetation: 40 });
    expect(Math.abs(r.parts.reduce((s, p) => s + p.points, 0) - r.score)).toBeLessThan(1);
  });
  it('survives bad input', () => expect(risk({ rainMm: NaN, slope: 500, rainHours: 0 }).score).toBeGreaterThanOrEqual(0));
  it('matches the published Caine threshold', () => expect(caine(24) * 24).toBeCloseTo(103, 0));
  it('keeps the original band limits', () => expect([39, 40, 65, 85].map(bandOf)).toEqual(['low', 'moderate', 'high', 'extreme']));
});

describe('station assessment', () => {
  const ooty = defaultStations[0];
  it('separates the past from the forecast', () => {
    const a = assess(ooty, reading((h) => (h > 10 && h <= 34 ? 5 : 0), 0.4), 25, now);
    expect(a.rain24).toBe(0);
    expect(a.peak.t).toBeGreaterThan(now);
    expect(a.peak.score).toBeGreaterThan(a.now.score);
    const kinds = findAnomalies([ooty], { ooty: reading((h) => (h > 10 && h <= 34 ? 5 : 0), 0.4) }, { ooty: a }, [], now);
    expect(kinds.every((k) => k.kind === 'forecast')).toBe(true);
  });
  it('flags the wettest day of the month', () => {
    const r = reading((h) => (h > -24 && h <= 0 ? 4 : 0.1), 0.4);
    const a = assess(ooty, r, 25, now);
    expect(a.rain24).toBeCloseTo(96);
    expect(findAnomalies([ooty], { ooty: r }, { ooty: a }, [], now).map((x) => x.id)).toContain('rain-ooty');
  });
  it('marks old data as stale, then offline', () => {
    const r = reading(() => 0);
    expect(assess(ooty, r, 20, now + 4 * H).status).toBe('stale');
    expect(assess(ooty, r, 20, now + 30 * H).status).toBe('offline');
  });
  it('measures distance', () => expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.2, 0));
});
