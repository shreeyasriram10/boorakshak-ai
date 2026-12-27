import { useEffect, useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { toast } from 'react-toastify';
import { setState, track, useApp } from '../lib/store';
import { fetchHistory, type DailyRain } from '../lib/feeds';
import { saturationOf } from '../lib/assess';
import { bandOf, BANDS, BAND_ORDER } from '../lib/risk';
import { exportHourlyCsv, exportIncidentsCsv, exportPdf, exportSummaryCsv } from '../lib/reports';
import { fmtStamp, mm } from '../lib/format';
import { MonthBars, RankBars, TimeChart, type Point } from '../components/charts';
import { Empty, Loading, Panel, Tabs } from '../components/ui';

type Range = '1' | '7' | '30' | 'custom'; type Grain = 'hour' | 'day' | 'week';
const HOUR = 3600e3; const IST = 19800e3; const dayStr = (t: number) => new Date(t + IST).toISOString().slice(0, 10); const parse = (d: string) => Date.parse(`${d}T00:00:00+05:30`);
const memo = new Map<string, DailyRain>();

export default function Analytics() {
  const s = useApp((x) => x); const sel = s.stations.find((x) => x.id === s.selected && s.assessments[x.id]) ?? s.stations.find((x) => s.assessments[x.id]);
  const [range, setRange] = useState<Range>('7'); const [grain, setGrain] = useState<Grain>('hour'); const [a0, setA0] = useState(dayStr(Date.now() - 14 * 864e5)); const [b0, setB0] = useState(dayStr(Date.now())); const [table, setTable] = useState(false); const [busy, setBusy] = useState(false);
  const now = Date.now(); const from = range === 'custom' ? parse(a0) : now - Number(range) * 864e5; const to = range === 'custom' ? parse(b0) + 864e5 - 1 : now;
  const bad = range === 'custom' && !(from <= to);
  const id = sel?.id; const a = id ? s.assessments[id] : undefined; const r = id ? s.readings[id] : undefined;
  const data = useMemo<Point[]>(() => {
    if (!a || !r || !sel) return [];
    const bins = new Map<number, { rain: number; score: number; soil: number; n: number }>(); const w = grain === 'hour' ? (to - from > 9 * 864e5 ? 3 * HOUR : HOUR) : grain === 'day' ? 864e5 : 7 * 864e5;
    r.t.forEach((t, i) => { if (t < from || t > to) return; const k = Math.floor((t + IST) / w) * w - IST; const b = bins.get(k) ?? { rain: 0, score: 0, soil: 0, n: 0 }; b.rain += r.rain[i]; b.score = Math.max(b.score, a.scores[i]); b.soil += saturationOf(r.soilWater[i], sel.soil); b.n++; bins.set(k, b); });
    return [...bins].map(([t, b]) => ({ t, rain: b.rain, score: b.score, soil: b.soil / b.n }));
  }, [a, r, sel, grain, Math.floor(from / HOUR), Math.floor(to / HOUR)]); // eslint-disable-line
  const compare = useMemo(() => s.stations.filter((x) => s.assessments[x.id]).map((x) => { const q = s.assessments[x.id]; let value = 0; const hours = { low: 0, moderate: 0, high: 0, extreme: 0 }; q.t.forEach((t, i) => { if (t >= from && t <= to) { value = Math.max(value, q.scores[i]); hours[bandOf(q.scores[i])]++; } }); return { name: x.name, value, hours }; }).sort((x, y) => y.value - x.value), [s.assessments, s.stations, Math.floor(from / HOUR), Math.floor(to / HOUR)]); // eslint-disable-line
  const rainSum = data.reduce((x, y) => x + y.rain, 0); const pdf = async () => { setBusy(true); try { await exportPdf(); toast.success('Report downloaded'); } catch { toast.error('The PDF could not be made. Reload the page and try again.'); } finally { setBusy(false); } };
  const head = <div className="page-head"><div><h1>Analytics</h1><p>Explore the last 30 days, compare stations and download the data.</p></div><div className="row wrap"><button className="btn primary" disabled={busy || !a} onClick={pdf}><FileText size={16} />{busy ? 'Preparing' : 'PDF report'}</button><button className="btn" disabled={!a} onClick={() => exportSummaryCsv()}><Download size={16} />Stations CSV</button><button className="btn" disabled={!s.incidents.length} onClick={() => exportIncidentsCsv()}><Download size={16} />Incidents CSV</button></div></div>;
  if (!sel || !a) return <>{head}<Panel>{s.feeds.weather.state === 'error' ? <Empty title="No readings to analyse">{s.feeds.weather.error}</Empty> : <Loading text="Loading readings" />}</Panel></>;
  return (
    <>{head}
      <div className="toolbar wrap"><label className="inline">Station<select value={sel.id} onChange={(e) => setState({ selected: e.target.value })}>{s.stations.filter((x) => s.assessments[x.id]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <Tabs label="Date range" value={range} onChange={(v) => { setRange(v); if (v === '1') setGrain('hour'); }} options={[['1', '24 hours'], ['7', '7 days'], ['30', '30 days'], ['custom', 'Custom']]} />
        {range === 'custom' && <><label className="inline">From<input type="date" value={a0} min={dayStr(now - 30 * 864e5)} max={dayStr(now + 4 * 864e5)} onChange={(e) => e.target.value && setA0(e.target.value)} /></label><label className="inline">To<input type="date" value={b0} min={dayStr(now - 30 * 864e5)} max={dayStr(now + 4 * 864e5)} onChange={(e) => e.target.value && setB0(e.target.value)} /></label></>}
        {range !== '1' && <Tabs label="Group by" value={grain} onChange={setGrain} options={[['hour', 'Hourly'], ['day', 'Daily'], ['week', 'Weekly']]} />}
        <button className="btn ghost" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show charts' : 'Show table'}</button><button className="btn ghost" disabled={bad} onClick={() => exportHourlyCsv([sel.id], from, to)}><Download size={16} />Hourly CSV</button></div>
      {bad ? <Panel><Empty title="The start date is after the end date">Choose an earlier start date.</Empty></Panel> : !data.length ? <Panel><Empty title="No readings in this range">Readings cover the last 30 days and the next 4.</Empty></Panel> : table
        ? <Panel title={`${sel.name}, ${data.length} rows`}><div className="scroll-x tall" tabIndex={0} role="region" aria-label="Readings table"><table className="table"><thead><tr><th>Time</th><th>Rain</th><th>Highest score</th><th>Soil saturation</th></tr></thead><tbody>{data.map((d) => <tr key={d.t}><td>{fmtStamp(d.t)}{d.t > now ? ', forecast' : ''}</td><td>{d.rain.toFixed(1)} mm</td><td>{d.score}</td><td>{d.soil.toFixed(0)}%</td></tr>)}</tbody></table></div></Panel>
        : <><Panel title={`Rain at ${sel.name}`} sub={`${mm(rainSum)} in total`}><TimeChart data={data} k="rain" now={now} unit=" mm" label="Rain" id="an-r" /></Panel>
          <div className="split"><Panel title="Risk score" sub="Highest in each period"><TimeChart data={data} k="score" now={now} unit="" label="Risk score" id="an-s" /></Panel><Panel title="Soil saturation" sub="Average, % of pore space, 9 to 81 cm deep"><TimeChart data={data} k="soil" now={now} unit="%" label="Soil saturation" id="an-w" /></Panel></div></>}
      {!bad && <div className="split"><Panel title="Station comparison" sub="Highest score in the selected range"><RankBars rows={compare} byBand max={99} /></Panel>
        <Panel title="Risk distribution" sub="Share of hours each station spent in each band" actions={<div className="legend">{BAND_ORDER.map((b) => <span key={b}><i style={{ background: BANDS[b].color }} />{BANDS[b].label}</span>)}</div>}><ul className="dist">{compare.map((c) => { const t = Object.values(c.hours).reduce((x, y) => x + y, 0) || 1; return <li key={c.name}><span>{c.name}</span><div role="img" aria-label={BAND_ORDER.map((b) => `${BANDS[b].label} ${Math.round((c.hours[b] / t) * 100)}%`).join(', ')}>{BAND_ORDER.map((b) => c.hours[b] > 0 && <i key={b} title={`${BANDS[b].label}: ${c.hours[b]} h`} style={{ flexGrow: c.hours[b], background: BANDS[b].color }} />)}</div></li>; })}</ul></Panel></div>}
      <History key={sel.id} st={sel} />
    </>
  );
}

function History({ st }: { st: { id: string; name: string; lat: number; lon: number } }) {
  const [d, setD] = useState<DailyRain | null>(memo.get(st.id) ?? null); const [err, setErr] = useState(''); const [n, setN] = useState(0);
  useEffect(() => { if (d) return; let on = true; setErr(''); track('history', () => fetchHistory(st)).then((x) => { memo.set(st.id, x); if (on) setD(x); }).catch(() => on && setErr('The rainfall archive did not answer.')); return () => { on = false; }; }, [n]); // eslint-disable-line
  const v = useMemo(() => {
    if (!d?.length) return null;
    const last = d[d.length - 1].day; const byMonth = new Map<string, number>(); d.forEach((x) => byMonth.set(x.day.slice(0, 7), (byMonth.get(x.day.slice(0, 7)) ?? 0) + x.mm));
    const [ly, lm] = last.split('-').map(Number); const rows = Array.from({ length: 12 }, (_, i) => { const date = new Date(Date.UTC(ly, lm - 12 + i, 1)); const y = date.getUTCFullYear(); const m = String(date.getUTCMonth() + 1).padStart(2, '0'); const old = [1, 2, 3, 4].flatMap((k) => { const q = byMonth.get(`${y - k}-${m}`); return q == null ? [] : [q]; });
      return { month: date.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }), recent: byMonth.get(`${y}-${m}`) ?? 0, usual: old.reduce((x, z) => x + z, 0) / Math.max(1, old.length) }; });
    const wet = [...d].sort((x, y) => y.mm - x.mm).slice(0, 3); return { rows, wet, heavy: d.filter((x) => x.mm >= 64.5).length, last };
  }, [d]);
  return <Panel title={`Rain through the year at ${st.name}`} sub="From the ERA5-based weather archive, five years">{err ? <Empty title={err} action={<button className="btn" onClick={() => setN(n + 1)}>Try again</button>} /> : !v ? <Loading text="Loading five years of daily rain" /> : <><MonthBars rows={v.rows} />
    <ul className="ticks"><li>Wettest days: {v.wet.map((x) => `${x.day} (${x.mm.toFixed(0)} mm)`).join(', ')}.</li><li>{v.heavy} days reached 64.5 mm, the level IMD calls heavy rain.</li><li>The current month runs up to {v.last}. The archive averages over a wide grid, so it can miss local cloudbursts.</li></ul></>}</Panel>;
}
