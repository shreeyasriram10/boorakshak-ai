import { DEFAULT_SLOPE, rainRatio, saturationOf } from './assess';
import { bandOf, BANDS, riskScore, SOILS } from './risk';
import type { Reading, Station } from './types';
import { track } from './store';

/** Real elevation for the Nilgiris: four "terrarium" tiles from the AWS open terrain dataset. */
const Z = 10; const X0 = 729; const Y0 = 478; const TILES = 2;
export const GRID = 256;
const N = 2 ** Z;
const lonOf = (x: number) => (x / N) * 360 - 180;
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
export const BOUNDS = { west: lonOf(X0), east: lonOf(X0 + TILES), north: latOf(Y0), south: latOf(Y0 + TILES) };
export const WIDTH_KM = ((BOUNDS.east - BOUNDS.west) * 111.32 * Math.cos((11.5 * Math.PI) / 180));

/** Position inside the grid, 0 to 1 from the north-west corner. */
export function toUV(lat: number, lon: number) {
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N;
  return { u: (((lon + 180) / 360) * N - X0) / TILES, v: (y - Y0) / TILES };
}
export const inside = (s: { lat: number; lon: number }) => {
  const { u, v } = toUV(s.lat, s.lon);
  return u > 0.01 && u < 0.99 && v > 0.01 && v < 0.99;
};

export type Terrain = { heights: Float32Array; slopes: Float32Array; min: number; max: number };
let cached: Promise<Terrain> | null = null;

export function loadTerrain(): Promise<Terrain> {
  cached ??= track('terrain', build).catch((e) => { cached = null; throw e; });
  return cached;
}

async function build(): Promise<Terrain> {
  const size = 256 * TILES;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  await Promise.all(Array.from({ length: TILES * TILES }, async (_, i) => {
    const x = i % TILES; const y = Math.floor(i / TILES);
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${X0 + x}/${Y0 + y}.png`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`Terrain tile answered with status ${r.status}`);
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    ctx.drawImage(bmp, x * 256, y * 256);
  }));
  const px = ctx.getImageData(0, 0, size, size).data;
  const full = new Float32Array(size * size);
  for (let i = 0; i < full.length; i++) full[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  const cell = (WIDTH_KM * 1000) / size;
  const heights = new Float32Array(GRID * GRID); const slopes = new Float32Array(GRID * GRID);
  const step = (size - 1) / (GRID - 1);
  let min = Infinity; let max = -Infinity;
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const fx = Math.min(size - 2, Math.max(1, Math.round(x * step))); const fy = Math.min(size - 2, Math.max(1, Math.round(y * step)));
    const k = fy * size + fx; const h = full[k];
    const dx = (full[k + 1] - full[k - 1]) / (2 * cell); const dy = (full[k + size] - full[k - size]) / (2 * cell);
    const i = y * GRID + x;
    heights[i] = h; slopes[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
    if (h < min) min = h; if (h > max) max = h;
  }
  return { heights: smooth(heights), slopes: smooth(smooth(slopes)), min, max };
}

/** Light 3 by 3 average, so single-pixel noise in the elevation data does not show. */
function smooth(a: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    let sum = 0; let w = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx; const Y = y + dy; if (X < 0 || Y < 0 || X >= GRID || Y >= GRID) continue;
      const k = (2 - Math.abs(dx)) * (2 - Math.abs(dy)); sum += a[Y * GRID + X] * k; w += k;
    }
    out[y * GRID + x] = sum / w;
  }
  return out;
}

/** Risk score for every terrain cell at a time offset, blending nearby stations by distance. */
export function riskGrid(t: Terrain, stations: Station[], readings: Record<string, Reading>, offsetH: number, now = Date.now()): Uint8Array | null {
  const live = stations.filter((s) => s.enabled && readings[s.id] && inside(s)).map((s) => {
    const r = readings[s.id];
    let i = 0; const at = now + offsetH * 3600e3;
    while (i + 1 < r.t.length && r.t[i + 1] <= at) i++;
    const p = new Float64Array(r.rain.length + 1);
    r.rain.forEach((v, k) => { p[k + 1] = p[k] + v; });
    const { u, v } = toUV(s.lat, s.lon);
    return { u: u * GRID, v: v * GRID, ratio: rainRatio(p, i).ratio, sat: saturationOf(r.soilWater[i], s.soil), temp: r.temp[i], veg: s.vegetation, soil: SOILS[s.soil].points };
  });
  if (!live.length) return null;
  const out = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    let w = 0; let ratio = 0; let sat = 0; let temp = 0; let veg = 0; let soil = 0;
    for (const s of live) {
      const k = 1 / ((x - s.u) ** 2 + (y - s.v) ** 2 + 4);
      w += k; ratio += k * s.ratio; sat += k * s.sat; temp += k * s.temp; veg += k * s.veg; soil += k * s.soil;
    }
    const i = y * GRID + x;
    out[i] = riskScore(ratio / w, sat / w, t.slopes[i] ?? DEFAULT_SLOPE, soil / w, veg / w, temp / w);
  }
  return out;
}

/** The risk grid as a transparent picture for the flat map. */
export function gridImage(g: Uint8Array): string {
  const c = document.createElement('canvas'); c.width = c.height = GRID;
  const ctx = c.getContext('2d')!; const img = ctx.createImageData(GRID, GRID);
  for (let i = 0; i < g.length; i++) {
    const hex = parseInt(BANDS[bandOf(g[i])].color.slice(1), 16);
    img.data[i * 4] = hex >> 16; img.data[i * 4 + 1] = (hex >> 8) & 255; img.data[i * 4 + 2] = hex & 255;
    img.data[i * 4 + 3] = g[i] < 15 ? 0 : 60 + g[i];
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}
