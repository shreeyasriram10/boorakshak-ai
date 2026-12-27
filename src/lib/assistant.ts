import { priorityOf, topReasons, DEFAULT_SLOPE } from './assess';
import { BANDS, bandOf, computeRisk } from './risk';
import type { AppState } from './store';
import type { Assessment, Station } from './types';
import { ago, fmtDay, fmtStamp, fmtTime, mm } from './format';
import { weatherText } from './feeds';

/**
 * The assistant answers only from data already loaded in the app. It works by
 * matching questions to rules, so it cannot make up a reading.
 */
export type Reply = {
  text: string; bullets?: string[]; source?: string; followUps: string[];
  action?: { kind: 'go'; hash: string } | { kind: 'report' } | { kind: 'emergency' };
  stationId?: string;
};

const lower = (b: string) => b.toLowerCase();
const pct = (v: number) => `${v.toFixed(0)}%`;
const live = (s: AppState) => s.stations.filter((x) => x.enabled && s.assessments[x.id] && s.assessments[x.id].status !== 'offline');
export const ranked = (s: AppState) => live(s).map((st) => ({ st, a: s.assessments[st.id] })).sort((x, y) => y.a.now.score - x.a.now.score);

function source(s: AppState) {
  const at = Math.max(0, ...Object.values(s.assessments).map((a) => a.fetchedAt));
  return at ? `Open-Meteo weather model, updated ${fmtTime(at)}` : undefined;
}

export function dailyBrief(s: AppState): { text: string; bullets: string[] } | null {
  const r = ranked(s);
  if (!r.length) return null;
  const top = r[0];
  const count = (min: number) => r.filter((x) => x.a.now.score >= min).length;
  const raised = count(65); const mod = count(40) - raised;
  const open = s.incidents.filter((i) => i.status !== 'Resolved');
  const wettest = [...r].sort((x, y) => y.a.rain24 - x.a.rain24)[0];
  const peak = [...r].sort((x, y) => y.a.peak.score - x.a.peak.score)[0];
  const text = raised
    ? `${raised} of ${r.length} stations ${raised === 1 ? 'is' : 'are'} at high or extreme risk. ${top.st.name} is highest, at ${top.a.now.score}.`
    : `No station is at high risk. ${top.st.name} is highest of ${r.length}, at ${top.a.now.score} (${lower(BANDS[top.a.now.band].label)}).`;
  const bullets = [
    wettest.a.rain24 >= 0.1 ? `Most rain in the last 24 h: ${wettest.st.name}, ${mm(wettest.a.rain24)}.` : 'No station recorded rain in the last 24 h.',
    `Forecast, next 72 h: the highest score is ${peak.a.peak.score} at ${peak.st.name}, around ${fmtStamp(peak.a.peak.t)}.`,
    open.length ? `${open.length} open incident${open.length > 1 ? 's' : ''}, ${open.filter((i) => i.status === 'Reported').length} not yet acknowledged.` : 'No open incidents in this browser.',
  ];
  if (mod) bullets.unshift(`${mod} station${mod > 1 ? 's' : ''} at moderate risk.`);
  return { text, bullets };
}

export function recommendations(s: AppState): { text: string; why: string; hash: string }[] {
  const out: { text: string; why: string; hash: string }[] = [];
  for (const i of s.incidents.filter((x) => x.status === 'Reported').slice(0, 2)) {
    out.push({ text: `Acknowledge ${i.id} at ${i.place}`, why: `Reported ${ago(i.created)} and nobody has picked it up.`, hash: `#/guardian/${i.id}` });
  }
  for (const { st, a } of ranked(s).slice(0, 4)) {
    if (a.now.score >= 65) out.push({ text: `${st.name}: ${lower(BANDS[a.now.band].action)}`, why: `${topReasons(a, 2).join('. ')}.`, hash: `#/map/${st.id}` });
    else if (a.peak.score >= 65) out.push({ text: `Plan ahead for ${st.name}`, why: `Forecast score of ${a.peak.score} around ${fmtStamp(a.peak.t)}.`, hash: `#/map/${st.id}` });
  }
  const unknown = s.stations.filter((x) => x.enabled && x.siteAssumed).length;
  if (unknown) out.push({ text: 'Check soil and vegetation at your stations', why: `${unknown} station${unknown > 1 ? 's use' : ' uses'} assumed site details. Real ones make the score more accurate.`, hash: '#/stations' });
  return out.slice(0, 5);
}

function findStations(q: string, s: AppState) {
  return s.stations.filter((x) => q.includes(x.name.toLowerCase()))
    .concat(s.stations.filter((x) => !q.includes(x.name.toLowerCase()) && x.district !== 'Nilgiris' && x.district.length > 4 && q.includes(x.district.toLowerCase())));
}

function describe(st: Station, a: Assessment, s: AppState): Reply {
  const r = s.readings[st.id];
  const dir = a.change24 > 2 ? `up ${a.change24} since yesterday` : a.change24 < -2 ? `down ${-a.change24} since yesterday` : 'steady since yesterday';
  return {
    text: `${st.name} scores ${a.now.score} out of 99, ${lower(BANDS[a.now.band].label)} risk, ${dir}. The biggest factors:`,
    bullets: [
      ...[...a.now.parts].sort((x, y) => y.points - x.points).slice(0, 3).map((p) => `${p.label}, ${p.points} of ${p.max} points. ${p.why}.`),
      `Now: ${weatherText(r.current.code).toLowerCase()}, ${r.current.temp.toFixed(0)} °C, ${pct(r.current.humidity)} humidity.`,
      `Forecast: highest score in the next 72 h is ${a.peak.score}, around ${fmtStamp(a.peak.t)}.`,
      ...(st.siteAssumed ? ['Soil type and vegetation here are assumed values, not surveyed ones.'] : []),
      ...(a.status === 'stale' ? [`This reading is old. It was fetched ${ago(a.fetchedAt)}.`] : []),
    ],
    source: source(s), stationId: st.id,
    followUps: [`What if 100 mm falls at ${st.name}?`, `Show ${st.name} on the map`, 'Which locations need attention?'],
  };
}

export function answer(question: string, s: AppState, lastStation?: string): Reply {
  const q = ` ${question.toLowerCase().replace(/[?!,]/g, ' ').replace(/\s+/g, ' ')} `;
  const has = (...w: string[]) => w.some((x) => q.includes(x));
  const found = findStations(q, s);
  const st = found[0] ?? (has(' it ', ' there ', ' that ', 'this sensor', 'this station', 'this reading', ' why ') ? s.stations.find((x) => x.id === lastStation) ?? s.stations.find((x) => x.id === s.selected) : undefined);
  const r = ranked(s);
  const base = ['What is happening right now?', 'Which locations need attention?', 'Summarize today'];
  const noData: Reply = {
    text: 'There are no weather readings loaded, so I cannot say what the risk is. Check the System page to see which service failed, then refresh.',
    followUps: ['Which feeds are working?'], action: { kind: 'go', hash: '#/system' },
  };

  if (has('trapped', 'help me', ' sos ', 'buried', 'i am stuck', "i'm stuck", 'in danger', 'house is sliding', 'hill is sliding', 'save me')) {
    return { text: 'Call 112 now. If the ground is moving or you hear rumbling, move sideways out of the path of the slide and to higher ground, away from streams. Do not go back for belongings.', followUps: [], action: { kind: 'emergency' } };
  }
  if (has('report', 'pdf') && has('generate', 'create', 'make', 'download', 'export', 'prepare')) {
    return r.length ? { text: 'I am preparing the situation report as a PDF from the readings loaded now.', followUps: base, action: { kind: 'report' }, source: source(s) } : noData;
  }
  const rain = q.match(/(\d+(?:\.\d+)?) ?mm/);
  if (rain && has('what if', 'if ', 'suppose', 'would')) {
    const target = st ?? r[0]?.st; const a = target && s.assessments[target.id];
    if (!target || !a) return noData;
    const hrs = Number(q.match(/(\d+) ?(?:h |hr|hour)/)?.[1]) || 24;
    const x = computeRisk({ rainMm: Number(rain[1]), rainHours: hrs, soilSaturation: a.saturation, slope: a.slope, soil: target.soil, vegetation: target.vegetation, temperature: s.readings[target.id].current.temp });
    return {
      text: `If ${rain[1]} mm fell in ${hrs} h at ${target.name}, the score would go from ${a.now.score} to about ${x.score}, ${lower(BANDS[x.band].label)} risk.`,
      bullets: [`${x.parts[0].why}.`, 'This is a what-if, not a forecast. Soil wetness is held at today’s level, so the real score would probably be higher.'],
      stationId: target.id, source: source(s), followUps: [`Explain ${target.name}`, 'What is the forecast?'],
    };
  }
  if (has('offline', 'sensors', 'feeds', 'stale', 'connected', 'system health', 'working')) {
    const down = s.stations.filter((x) => x.enabled && s.assessments[x.id]?.status !== 'live');
    const bad = Object.entries(s.feeds).filter(([, f]) => f.state === 'error');
    return {
      text: down.length ? `${down.length} station${down.length > 1 ? 's have' : ' has'} no fresh reading.` : `All ${live(s).length} active stations have fresh readings.`,
      bullets: [...down.map((x) => `${x.name}: ${s.assessments[x.id] ? `last fetched ${ago(s.assessments[x.id].fetchedAt)}` : 'no reading yet'}`), ...bad.map(([k, f]) => `The ${k} service failed: ${f.error}`),
        'Stations are weather-model points. Ground sensors, if any, are listed on the Stations page.'],
      source: source(s), followUps: base, action: undefined,
    };
  }
  if (has('incident')) {
    const open = s.incidents.filter((i) => i.status !== 'Resolved').map((i) => ({ i, p: priorityOf(i, s.assessments).value })).sort((a, b) => b.p - a.p);
    if (!s.incidents.length) return { text: 'No incidents have been recorded in this browser.', followUps: ['How do I report an incident?', ...base.slice(0, 2)] };
    return {
      text: open.length ? `${open.length} open incident${open.length > 1 ? 's' : ''}, most urgent first:` : `All ${s.incidents.length} recorded incidents are resolved.`,
      bullets: open.slice(0, 5).map(({ i, p }) => `${i.id}: ${i.type} at ${i.place}. ${i.status}, priority ${p}, reported ${ago(i.created)}.`),
      source: 'Incident register in this browser', followUps: ['Open Guardian Control', ...base.slice(0, 2)],
    };
  }
  if (has('how do i report', 'report an incident', 'report a')) return { text: 'Opening the report form. Reports are saved in this browser and are not sent to any authority. For danger to life, call 112.', followUps: base, action: { kind: 'go', hash: '#/report' } };
  if (has('open guardian', 'guardian control')) return { text: 'Opening Guardian Control.', followUps: base, action: { kind: 'go', hash: '#/guardian' } };
  if (has(' map') && has('show', 'open', 'go to')) return { text: st ? `Opening the map at ${st.name}.` : 'Opening the map.', followUps: base, action: { kind: 'go', hash: st ? `#/map/${st.id}` : '#/map' }, stationId: st?.id };
  if (has('3d', 'twin', 'terrain') && has('show', 'open', 'go to')) return { text: 'Opening the terrain twin.', followUps: base, action: { kind: 'go', hash: '#/twin' } };
  if (has('earthquake', 'quake', 'seismic', 'tremor')) {
    const list = s.quakes.slice(0, 4);
    if (s.feeds.quakes.state === 'error' && !list.length) return { text: 'The earthquake service did not answer, so I have no list to show.', followUps: base };
    return { text: list.length ? `USGS lists ${s.quakes.length} earthquake${s.quakes.length === 1 ? "" : "s"} of M3.5 or more in and around India in the last 30 days. The latest:` : 'USGS lists no earthquakes of M3.5 or more in the last 30 days.',
      bullets: list.map((x) => `M${x.mag.toFixed(1)}, ${x.place}, ${fmtStamp(x.time)}`), source: 'USGS earthquake catalogue', followUps: base };
  }
  if (has('how do you', 'how does', 'who are you', 'are you ai', 'chatgpt', 'language model', 'score work', 'calculated')) {
    return { text: 'I match your question to a rule and answer from the readings loaded in this app. I am not a language model, so I cannot chat freely, but I also cannot invent a reading.',
      bullets: ['The risk score adds rainfall (up to 46), slope (24), soil wetness (20), soil type (7), thin vegetation (6) and slow drying (3).', 'Flat ground scales everything down, because it does not slide. In dry weather, everything except rain counts for about half.', 'It is a rule-based index, not an official warning.'], followUps: base };
  }
  if (!r.length) return noData;
  if (found.length >= 2 || (has('compare') && st)) {
    const pair = found.length >= 2 ? found : [st!, r.find((x) => x.st.id !== st!.id)?.st].filter(Boolean) as Station[];
    const usable = pair.filter((x) => s.assessments[x.id]);
    if (usable.length >= 2) return { text: `${usable.map((x) => x.name).join(' and ')}, side by side:`,
      bullets: usable.map((x) => { const a = s.assessments[x.id]; return `${x.name}: score ${a.now.score} (${lower(BANDS[a.now.band].label)}), ${mm(a.rain24)} in 24 h, soil ${pct(a.saturation)} saturated, slope ${a.slope.toFixed(0)}°.`; }), source: source(s), followUps: usable.map((x) => `Explain ${x.name}`) };
  }
  if (st) {
    const a = s.assessments[st.id];
    if (!a) return { text: `${st.name} has no reading, so I cannot assess it.`, followUps: ['Which stations are offline?'], stationId: st.id };
    if (has('forecast', 'tomorrow', 'next', 'will ')) {
      const days = [1, 2, 3].map((d) => {
        const from = a.nowIdx + 1 + (d - 1) * 24; const slice = s.readings[st.id].rain.slice(from, from + 24);
        const best = Math.max(...a.scores.slice(from, from + 24));
        return `${d === 1 ? 'Next 24 h' : `${(d - 1) * 24} to ${d * 24} h ahead`}: ${mm(slice.reduce((x, y) => x + y, 0))} of rain, highest score ${best} (${bandOf(best)}).`;
      });
      return { text: `Forecast for ${st.name}:`, bullets: [...days, 'Forecasts change. Check again before acting on one.'], source: source(s), stationId: st.id, followUps: [`Explain ${st.name}`, `What if 100 mm falls at ${st.name}?`] };
    }
    if (has('rain')) return { text: `${st.name} had ${mm(a.rain24)} of rain in the last 24 h and ${mm(a.rain72)} in 72 h.`, bullets: [`${a.now.parts[0].why}.`], source: source(s), stationId: st.id, followUps: [`What is the forecast for ${st.name}?`, `Explain ${st.name}`] };
    if (has('soil', 'moisture', 'wet')) return { text: `The root zone at ${st.name} is about ${pct(a.saturation)} saturated.`, bullets: ['That is modelled soil water from 9 to 81 cm deep, divided by a typical pore space for the soil type.'], source: source(s), stationId: st.id, followUps: [`Explain ${st.name}`] };
    return describe(st, a, s);
  }
  if (has('attention', 'highest', 'worst', 'risk', 'danger', 'priority', 'where', 'which location')) {
    const need = r.filter((x) => x.a.now.score >= 40 || x.a.peak.score >= 65);
    return { text: need.length ? `${need.length} station${need.length > 1 ? 's need' : ' needs'} watching:` : `Nothing needs attention. Every station is at low risk. The highest:`,
      bullets: (need.length ? need : r).slice(0, 5).map((x) => `${x.st.name}: ${x.a.now.score} now (${lower(BANDS[x.a.now.band].label)}), forecast high of ${x.a.peak.score}.`),
      source: source(s), stationId: r[0].st.id, followUps: [`Explain ${r[0].st.name}`, 'What is the forecast?', 'Create a PDF report'] };
  }
  if (has('forecast', 'tomorrow', 'next few', 'will it')) {
    const p = [...r].sort((x, y) => y.a.peak.score - x.a.peak.score).slice(0, 4);
    return { text: 'Highest forecast scores in the next 72 h:', bullets: p.map((x) => `${x.st.name}: ${x.a.peak.score} (${x.a.peak.band}) on ${fmtDay(x.a.peak.t)} around ${fmtTime(x.a.peak.t)}, ${x.a.now.score} now.`), source: source(s), stationId: p[0].st.id, followUps: [`What is the forecast for ${p[0].st.name}?`, base[1]] };
  }
  if (has('rain')) {
    const w = [...r].sort((x, y) => y.a.rain24 - x.a.rain24).slice(0, 5);
    return { text: 'Rain in the last 24 h, wettest first:', bullets: w.map((x) => `${x.st.name}: ${mm(x.a.rain24)}`), source: source(s), stationId: w[0].st.id, followUps: [`Explain ${w[0].st.name}`, 'What is the forecast?'] };
  }
  if (has('unusual', 'anomal', 'pattern', 'strange', 'insight')) {
    return { text: s.anomalies.length ? 'Unusual readings right now:' : 'Nothing in the readings stands out as unusual.', bullets: s.anomalies.slice(0, 5).map((x) => `${x.kind === 'forecast' ? 'Forecast: ' : ''}${x.title}. ${x.why}`), source: source(s), followUps: base };
  }
  if (has('happening', 'summar', 'today', 'status', 'overview', 'update', 'brief', 'hello', ' hi ', ' hey ', 'situation')) {
    const b = dailyBrief(s)!;
    return { text: b.text, bullets: b.bullets, source: source(s), stationId: r[0].st.id, followUps: [`Explain ${r[0].st.name}`, 'What is the forecast?', 'Any earthquakes?'] };
  }
  return { text: 'I did not understand that. I can answer questions about risk, rain, soil, forecasts, incidents, earthquakes and station status.', followUps: [...base, 'Compare Ooty and Munnar'] };
}

/** A short text version of the live data, for the AI model. Names of people are left out. */
export function snapshot(s: AppState): string {
  const rows = ranked(s).map(({ st, a }) => `${st.name} (${st.district}, ${st.region}): score ${a.now.score} ${a.now.band}, ${a.change24 >= 0 ? '+' : ''}${a.change24} in 24 h, rain 24 h ${a.rain24.toFixed(1)} mm, 72 h ${a.rain72.toFixed(1)} mm, soil ${a.saturation.toFixed(0)}% saturated, slope ${a.slope.toFixed(0)} degrees, forecast high ${a.peak.score} at ${fmtStamp(a.peak.t)}. Main reason: ${a.now.parts[0].why}.`);
  const inc = s.incidents.filter((i) => i.status !== 'Resolved').slice(0, 20).map((i) => `${i.id}: ${i.type} at ${i.place}, ${i.status}, severity ${i.severity} of 4, reported ${ago(i.created)}.`);
  return [`Time now: ${fmtStamp(Date.now())} IST. Readings: ${source(s) ?? 'none loaded'}.`, 'STATIONS', ...rows, 'UNUSUAL READINGS', ...s.anomalies.slice(0, 10).map((x) => `${x.kind}: ${x.title}. ${x.why}`), 'OPEN INCIDENTS', ...(inc.length ? inc : ['None']), 'EARTHQUAKES', ...s.quakes.slice(0, 5).map((q) => `M${q.mag.toFixed(1)}, ${q.place}, ${fmtStamp(q.time)}`)].join('\n').slice(0, 15500);
}
