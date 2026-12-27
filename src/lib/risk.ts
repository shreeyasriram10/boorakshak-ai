/**
 * BhooRakshak landslide risk model.
 *
 * A transparent, rule-based index from 0 to 99. It is NOT a trained model and it
 * is not an official warning. Rain is judged against published global
 * intensity-duration thresholds for shallow landslides:
 *   Caine (1980):           I = 14.82 * D^-0.39
 *   Guzzetti et al. (2008): I = 2.20  * D^-0.44
 * with I in mm/h and D in hours.
 */
export type Band = 'low' | 'moderate' | 'high' | 'extreme';

export const SOILS = {
  Laterite: { points: 5, porosity: 0.48 },
  Alluvial: { points: 4, porosity: 0.45 },
  Clay: { points: 7, porosity: 0.49 },
  'Sandy Loam': { points: 4, porosity: 0.44 },
  'Silt Loam': { points: 6, porosity: 0.48 },
} as const;
export type Soil = keyof typeof SOILS;

export const BANDS: Record<Band, { label: string; color: string; min: number; action: string }> = {
  low: { label: 'Low', color: '#35b597', min: 0, action: 'Continue monitoring' },
  moderate: { label: 'Moderate', color: '#e9c04a', min: 40, action: 'Prepare emergency teams and check drains and slopes' },
  high: { label: 'High', color: '#f0863a', min: 65, action: 'Verify on the ground and prepare a warning for approval' },
  extreme: { label: 'Extreme', color: '#ee4b55', min: 85, action: 'Seek approval for immediate evacuation' },
};
export const BAND_ORDER: Band[] = ['low', 'moderate', 'high', 'extreme'];

export const bandOf = (score: number): Band =>
  score >= 85 ? 'extreme' : score >= 65 ? 'high' : score >= 40 ? 'moderate' : 'low';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: number) => (Number.isFinite(v) ? v : 0);

export const caine = (hours: number) => 14.82 * Math.pow(clamp(hours, 0.17, 500), -0.39);
export const guzzetti = (hours: number) => 2.2 * Math.pow(clamp(hours, 0.17, 500), -0.44);

export const WINDOWS = [1, 3, 6, 12, 24, 48, 72];

export type RiskInput = {
  rainMm: number; // total rain over the window
  rainHours: number; // length of the window
  soilSaturation: number; // %
  slope: number; // degrees
  soil: Soil;
  vegetation: number; // %
  temperature: number; // °C
};
export type RiskPart = { key: string; label: string; points: number; max: number; why: string };
export type RiskResult = {
  score: number;
  band: Band;
  parts: RiskPart[];
  rainRatio: number; // rain intensity / Caine threshold
  aboveMinimum: boolean; // above the lower Guzzetti threshold
};

/** Up to 40 points at the Caine threshold, then up to 6 more at twice the threshold. */
const rainPoints = (ratio: number) => 40 * Math.pow(clamp(ratio, 0, 1), 0.7) + 6 * clamp(ratio - 1, 0, 1);

/**
 * Slope, wet soil and the other site factors only count in full once rain reaches
 * half the Caine threshold. With no rain they count for 55%, so a steep, wet but
 * dry-weather site is not reported as high risk.
 */
const siteWeight = (ratio: number) => 0.55 + 0.45 * clamp(ratio / 0.5, 0, 1);

/** Just the number, for fast grids and time series. */
export function riskScore(
  ratio: number, saturation: number, slope: number, soilPoints: number, vegetation: number, temperature: number,
) {
  const gate = clamp(slope / 15, 0, 1); // flat ground does not slide
  const rain = rainPoints(ratio);
  const wet = 0.2 * clamp(saturation, 0, 100);
  const steep = 24 * clamp((slope - 5) / 30, 0, 1);
  const bare = 6 * (1 - clamp(vegetation, 0, 100) / 100);
  const cool = 3 * clamp((30 - temperature) / 20, 0, 1);
  return clamp(Math.round((rain + (wet + steep + soilPoints + bare + cool) * siteWeight(ratio)) * gate), 0, 99);
}

export function computeRisk(i: RiskInput): RiskResult {
  const hours = Math.max(0.17, num(i.rainHours));
  const intensity = Math.max(0, num(i.rainMm)) / hours;
  const ratio = intensity / caine(hours);
  const slope = clamp(num(i.slope), 0, 90);
  const sat = clamp(num(i.soilSaturation), 0, 100);
  const veg = clamp(num(i.vegetation), 0, 100);
  const temp = num(i.temperature);
  const gate = clamp(slope / 15, 0, 1);
  const soil = SOILS[i.soil] ?? SOILS.Laterite;
  const part = (key: string, label: string, raw: number, max: number, why: string): RiskPart => ({
    key, label, points: Math.round(raw * gate * (key === 'rain' ? 1 : siteWeight(ratio)) * 10) / 10, max, why,
  });
  const parts = [
    part('rain', 'Rainfall trigger', rainPoints(ratio), 46,
      `${num(i.rainMm).toFixed(1)} mm in ${hours < 1 ? hours.toFixed(1) : Math.round(hours)} h is ${Math.round(ratio * 100)}% of the Caine landslide threshold`),
    part('slope', 'Slope', 24 * clamp((slope - 5) / 30, 0, 1), 24, `${slope.toFixed(0)}° terrain`),
    part('wet', 'Soil wetness', 0.2 * sat, 20, `Root-zone soil about ${sat.toFixed(0)}% saturated`),
    part('soil', 'Soil type', soil.points, 7, i.soil),
    part('veg', 'Thin vegetation', 6 * (1 - veg / 100), 6, `${veg.toFixed(0)}% vegetation cover`),
    part('cool', 'Slow drying', 3 * clamp((30 - temp) / 20, 0, 1), 3, `${temp.toFixed(0)} °C air dries soil ${temp < 20 ? 'slowly' : 'faster'}`),
  ];
  const score = riskScore(ratio, sat, slope, soil.points, veg, temp);
  return { score, band: bandOf(score), parts, rainRatio: ratio, aboveMinimum: intensity >= guzzetti(hours) && intensity > 0 };
}
