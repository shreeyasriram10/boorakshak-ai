import { lazy, Suspense, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Phone, SlidersHorizontal } from 'lucide-react';
import { setSettings, setState, useApp, type AppState } from '../lib/store';
import { dailyBrief, ranked, recommendations } from '../lib/assistant';
import { bandOf, BANDS } from '../lib/risk';
import { priorityOf } from '../lib/assess';
import { weatherText } from '../lib/feeds';
import { ago, fmtTime, fmtWeekday, mm } from '../lib/format';
import { BandBadge, Count, Empty, go, Guard, Loading, Panel } from '../components/ui';
const Terrain3D = lazy(() => import('../components/Terrain3D'));

const all = (s: AppState) => s;
const NAMES: Record<string, string> = { brief: 'Daily brief', watchlist: 'Station watchlist', outlook: '72-hour outlook', incidents: 'Open incidents', weather: 'Weather', activity: 'Recent activity' };
export const inRegion = (s: AppState) => { const r = ranked(s); return s.region === 'All' ? r : r.filter((x) => x.st.region === s.region); };

function Waiting({ s, children }: { s: AppState; children: ReactNode }) {
  if (inRegion(s).length) return <>{children}</>;
  if (s.feeds.weather.state === 'error') return <Empty title="Weather readings did not load" action={<a className="btn" href="#/system">Open System</a>}>{s.feeds.weather.error}</Empty>;
  if (ranked(s).length) return <Empty title="No active stations in this region" action={<a className="btn" href="#/stations">Manage stations</a>} />;
  return <Loading text="Loading weather and soil readings" />;
}

const parts: Record<string, (p: { s: AppState }) => ReactNode> = {
  brief: ({ s }) => {
    const b = dailyBrief(s); const rec = recommendations(s);
    return <Panel title="Daily brief" sub="Written by rules from the readings below" className="w-6"><Waiting s={s}>{b && <><p className="lead">{b.text}</p><ul className="ticks">{b.bullets.map((x) => <li key={x}>{x}</li>)}</ul>
      {rec.length > 0 && <><h3>Next steps</h3><ul className="plain">{rec.slice(0, 3).map((x) => <li key={x.text}><a href={x.hash}>{x.text}</a><small>{x.why}</small></li>)}</ul></>}</>}</Waiting></Panel>;
  },
  watchlist: ({ s }) => <Panel title="Station watchlist" sub="Highest risk first" className="w-6"><Waiting s={s}><ul className="watch">{inRegion(s).slice(0, 7).map(({ st, a }) => (
    <li key={st.id}><a href={`#/map/${st.id}`}><span className={`score band-${a.now.band}`}>{a.now.score}</span><span><b>{st.name}</b><small>{mm(a.rain24)} rain in 24 h, soil {a.saturation.toFixed(0)}% wet</small></span>
      <span className="delta">{Math.abs(a.change24) < 3 ? 'Steady' : <>{a.change24 > 0 ? <ArrowUp size={14} aria-label="Up" /> : <ArrowDown size={14} aria-label="Down" />}{Math.abs(a.change24)} in 24 h</>}</span></a></li>))}</ul></Waiting></Panel>,
  outlook: ({ s }) => {
    const rows = inRegion(s); const a0 = rows[0]?.a;
    return <Panel title="72-hour outlook" sub="Highest forecast risk score in each 6-hour block" className="w-12" actions={<div className="legend">{(['low', 'moderate', 'high', 'extreme'] as const).map((b) => <span key={b}><i style={{ background: BANDS[b].color }} />{BANDS[b].label}</span>)}</div>}>
      <Waiting s={s}>{a0 && <div className="scroll-x" tabIndex={0} role="region" aria-label="Forecast table"><table className="heat"><thead><tr><th scope="col">Station</th>{Array.from({ length: 12 }, (_, i) => { const t = a0.t[a0.nowIdx + 1 + i * 6]; return <th key={i} scope="col">{t && <>{fmtWeekday(t)}<br />{fmtTime(t)}</>}</th>; })}</tr></thead>
        <tbody>{rows.map(({ st, a }) => <tr key={st.id}><th scope="row"><a href={`#/map/${st.id}`}>{st.name}</a></th>{Array.from({ length: 12 }, (_, i) => { const cut = a.scores.slice(a.nowIdx + 1 + i * 6, a.nowIdx + 7 + i * 6); if (!cut.length) return <td key={i} />; const v = Math.max(...cut); return <td key={i}><span className={`cell band-${bandOf(v)}`} style={{ ['--k' as string]: 0.28 + v / 140 }}>{v}</span></td>; })}</tr>)}</tbody></table></div>}</Waiting></Panel>;
  },
  incidents: ({ s }) => {
    const open = s.incidents.filter((i) => i.status !== 'Resolved').map((i) => ({ i, p: priorityOf(i, s.assessments).value })).sort((a, b) => b.p - a.p);
    return <Panel title="Open incidents" className="w-4" actions={<a className="btn small" href="#/report">Report incident</a>}>{open.length ? <ul className="plain">{open.slice(0, 5).map(({ i, p }) => <li key={i.id}><a href={`#/guardian/${i.id}`}>{i.type} at {i.place}</a><small>{i.id}, {i.status.toLowerCase()}, priority {p}</small></li>)}</ul> : <Empty title="No open incidents">Reports made in this browser appear here.</Empty>}</Panel>;
  },
  weather: ({ s }) => {
    const st = s.stations.find((x) => x.id === s.selected && s.readings[x.id]) ?? inRegion(s)[0]?.st; const r = st && s.readings[st.id]; const a = st && s.assessments[st.id];
    return <Panel title={st ? `Weather in ${st.name}` : 'Weather'} className="w-4"><Waiting s={s}>{r && a && <><div className="wx"><strong className="num">{r.current.temp.toFixed(0)}°</strong><span>{weatherText(r.current.code)}<small>{r.current.humidity}% humidity, wind {r.current.wind.toFixed(0)} km/h</small></span></div>
      <ul className="wx-days">{[0, 1, 2, 3].map((d) => { const i = a.nowIdx + 1 + d * 24; const cut = r.rain.slice(i, i + 24); return cut.length === 24 && <li key={d}><span>{d === 0 ? 'Next 24 h' : fmtWeekday(r.t[i + 12])}</span><b>{mm(cut.reduce((x, y) => x + y, 0))}</b><small>up to {Math.max(...r.temp.slice(i, i + 24)).toFixed(0)}°</small></li>; })}</ul></>}</Waiting></Panel>;
  },
  activity: ({ s }) => <Panel title="Recent activity" className="w-4" actions={<a className="btn small ghost" href="#/system">See all</a>}>{s.audit.length ? <ul className="plain">{s.audit.slice(0, 5).map((x, i) => <li key={x.ts + '-' + i}><span>{x.action}</span><small>{x.by}, {ago(x.ts)}</small></li>)}</ul> : <Empty title="Nothing yet">Reports, approvals and changes are logged here.</Empty>}</Panel>,
};

export default function Overview({ emergency }: { emergency: () => void }) {
  const s = useApp(all); const [edit, setEdit] = useState(false); const [drag, setDrag] = useState<string | null>(null);
  const { widgets, hiddenWidgets } = s.settings; const r = inRegion(s); const top = r[0];
  const open = s.incidents.filter((i) => i.status !== 'Resolved').length;
  const wet = [...r].sort((a, b) => b.a.rain24 - a.a.rain24)[0]; const peak = [...r].sort((a, b) => b.a.peak.score - a.a.peak.score)[0];
  const move = (id: string, to: number) => { const w = widgets.filter((x) => x !== id); w.splice(Math.max(0, Math.min(w.length, to)), 0, id); setSettings({ widgets: w }); };
  const regions = ['All', ...new Set(s.stations.map((x) => x.region))];
  return (
    <>
      <section className="hero">
        <Guard fallback={null}><Suspense fallback={null}><Terrain3D hero /></Suspense></Guard>
        <div className="hero-copy"><h1>Protecting lives through intelligent disaster prediction</h1>
          <p>Live rain, soil and slope readings for India’s landslide-prone hills, turned into a risk score you can question.</p>
          <div className="row wrap"><a className="btn primary" href="#/map">View risk map</a><a className="btn" href="#/report">Report incident</a><button className="btn danger" onClick={emergency}><Phone size={16} />Emergency help</button></div></div>
        <a className="hero-now" href={top ? `#/map/${top.st.id}` : '#/system'}>
          {top ? <><span>Highest risk now</span><strong>{top.st.name}</strong><div><b><Count value={top.a.now.score} /></b><BandBadge band={top.a.now.band} /></div><small>{top.a.now.parts[0].why}</small></>
            : <><span>Highest risk now</span><strong>{s.feeds.weather.state === 'error' ? 'No readings' : 'Loading'}</strong><small>{s.feeds.weather.error ?? 'Fetching weather and soil data'}</small></>}
        </a>
      </section>
      <div className="kpis">
        <button onClick={() => go('#/insights')}><span>Stations at high risk</span><strong>{r.length ? <Count value={r.filter((x) => x.a.now.score >= 65).length} /> : '–'}</strong><small>of {r.length} reporting</small></button>
        <button onClick={() => wet && go(`#/map/${wet.st.id}`)}><span>Most rain in 24 h</span><strong>{wet ? <><Count value={wet.a.rain24} digits={wet.a.rain24 < 10 ? 1 : 0} /> mm</> : '–'}</strong><small>{wet ? (wet.a.rain24 ? wet.st.name : 'No rain recorded') : 'No reading'}</small></button>
        <button onClick={() => peak && go(`#/map/${peak.st.id}`)}><span>Highest forecast score</span><strong>{peak ? <Count value={peak.a.peak.score} /> : '–'}</strong><small>{peak ? `${peak.st.name}, next 72 h` : 'No reading'}</small></button>
        <button onClick={() => go('#/guardian')}><span>Open incidents</span><strong><Count value={open} /></strong><small>{s.session ? 'shared with your team' : 'recorded in this browser'}</small></button>
      </div>
      <div className="toolbar"><label className="inline">Region<select value={s.region} onChange={(e) => setState({ region: e.target.value })}>{regions.map((x) => <option key={x}>{x}</option>)}</select></label>
        <button className="btn ghost" aria-pressed={edit} onClick={() => setEdit(!edit)}><SlidersHorizontal size={16} />{edit ? 'Done' : 'Arrange widgets'}</button></div>
      <div className={`widgets${edit ? ' editing' : ''}`}>
        {widgets.map((id, i) => {
          const W = parts[id]; const hidden = hiddenWidgets.includes(id); if (!W || (hidden && !edit)) return null;
          return <div key={id} className={`widget w-${id}${hidden ? ' off' : ''}${drag === id ? ' dragging' : ''}`} draggable={edit} onDragStart={(e) => { setDrag(id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)} onDragOver={(e) => edit && e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag && drag !== id) move(drag, i); setDrag(null); }}>
            {edit && <div className="widget-bar"><GripVertical size={16} aria-hidden="true" /><b>{NAMES[id]}</b><button className="icon-btn" aria-label={`Move ${NAMES[id]} earlier`} disabled={i === 0} onClick={() => move(id, i - 1)}><ArrowUp size={16} /></button><button className="icon-btn" aria-label={`Move ${NAMES[id]} later`} disabled={i === widgets.length - 1} onClick={() => move(id, i + 1)}><ArrowDown size={16} /></button>
              <button className="icon-btn" aria-label={`${hidden ? 'Show' : 'Hide'} ${NAMES[id]}`} onClick={() => setSettings({ hiddenWidgets: hidden ? hiddenWidgets.filter((x) => x !== id) : [...hiddenWidgets, id] })}>{hidden ? <Eye size={16} /> : <EyeOff size={16} />}</button></div>}
            <W s={s} /></div>;
        })}
      </div>
    </>
  );
}
