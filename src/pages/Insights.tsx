import { useState } from 'react';
import { Eye, TrendingUp } from 'lucide-react';
import { useApp } from '../lib/store';
import { ranked, recommendations } from '../lib/assistant';
import { fmtStamp } from '../lib/format';
import { BandBadge, Empty, Loading, Panel, Tabs } from '../components/ui';

export default function Insights() {
  const s = useApp((x) => x); const [more, setMore] = useState(false); const [kind, setKind] = useState<'all' | 'observed' | 'forecast'>('all'); const r = ranked(s); const list = s.anomalies.filter((x) => kind === 'all' || x.kind === kind); const rec = recommendations(s); const movers = [...r].sort((a, b) => Math.abs(b.a.change24) - Math.abs(a.a.change24)).slice(0, 6);
  return (
    <>
      <div className="page-head"><div><h1>Insights</h1><p>Unusual readings, what they mean and what to do next. Each one shows why it was flagged.</p></div><Tabs label="Kind" value={kind} onChange={setKind} options={[['all', 'All'], ['observed', 'Observed'], ['forecast', 'Forecast']]} /></div>
      <div className="split">
        <Panel title="Unusual readings">{!r.length ? <Loading text="Waiting for readings" /> : list.length ? <ul className="insights">{(more ? list : list.slice(0, 7)).map((x) => <li key={x.id} className={x.severity}>{x.kind === 'forecast' ? <TrendingUp size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}<div><b>{x.title}</b><p>{x.why}</p><small>{x.kind === 'forecast' ? 'Forecast, may change' : 'Observed'}</small>{x.stationId && <a href={`#/map/${x.stationId}`}>Open station</a>}</div></li>)}{list.length > 7 && <li><button className="btn small" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${list.length}`}</button></li>}</ul> : <Empty title="Nothing unusual">Rain, soil and risk are within their normal range for the last 30 days.</Empty>}</Panel>
        <div className="stack"><Panel title="Recommended next steps">{rec.length ? <ul className="plain">{rec.map((x) => <li key={x.text}><a href={x.hash}>{x.text}</a><small>{x.why}</small></li>)}</ul> : <Empty title="No action needed" />}</Panel>
          <Panel title="Biggest changes in 24 h">{movers.length ? <table className="table"><thead><tr><th>Station</th><th>Yesterday</th><th>Now</th><th>Band</th></tr></thead><tbody>{movers.map(({ st, a }) => <tr key={st.id}><td><a href={`#/map/${st.id}`}>{st.name}</a></td><td>{a.now.score - a.change24}</td><td>{a.now.score}</td><td><BandBadge band={a.now.band} /></td></tr>)}</tbody></table> : <Loading />}</Panel></div>
      </div>
      <Panel title="How unusual readings are found"><ul className="ticks"><li>Rain: the last 24 h is wetter than every day in the past month, and at least 15 mm.</li><li>Soil: root-zone wetness rose by 10 points or more in 24 h.</li><li>Risk: the score rose by 15 points or more in 24 h, or is in the high or extreme band.</li><li>Forecast: the score is due to reach a higher band within 72 h.</li><li>Earthquakes: M4.5 or more within 300 km in the last 7 days. The score does not include them.</li></ul></Panel>
      <Panel title="Recent earthquakes" sub="USGS, M3.5 and above, last 30 days">{s.quakes.length ? <div className="scroll-x"><table className="table"><thead><tr><th>Magnitude</th><th>Place</th><th>Time (IST)</th><th>Depth</th></tr></thead><tbody>{s.quakes.slice(0, 8).map((q) => <tr key={q.id}><td>M{q.mag.toFixed(1)}</td><td><a href={q.url} target="_blank" rel="noreferrer">{q.place}</a></td><td>{fmtStamp(q.time)}</td><td>{Math.round(q.depth)} km</td></tr>)}</tbody></table></div> : <Empty title={s.feeds.quakes.state === 'error' ? 'The earthquake list did not load' : 'None listed'}>{s.feeds.quakes.error}</Empty>}</Panel>
    </>
  );
}
