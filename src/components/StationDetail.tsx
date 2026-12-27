import { useMemo } from 'react';
import { FileWarning, Megaphone, RefreshCw } from 'lucide-react';
import { refresh, useApp } from '../lib/store';
import { BANDS } from '../lib/risk';
import { distanceKm, saturationOf } from '../lib/assess';
import { weatherText } from '../lib/feeds';
import { ago, fmtStamp, mm } from '../lib/format';
import { TimeChart, type Point } from './charts';
import { Empty, Gauge, PartBars } from './ui';

export function StationDetail({ id }: { id: string }) {
  const st = useApp((s) => s.stations.find((x) => x.id === id)); const a = useApp((s) => s.assessments[id]); const r = useApp((s) => s.readings[id]);
  const incidents = useApp((s) => s.incidents); const feed = useApp((s) => s.feeds.weather);
  const near = useMemo(() => (st ? incidents.filter((i) => i.stationId === id || (i.lat != null && i.lon != null && distanceKm(st, { lat: i.lat, lon: i.lon }) < 25)) : []), [incidents, id, st]);
  const data = useMemo<Point[]>(() => {
    if (!a || !r || !st) return [];
    const out: Point[] = [];
    for (let i = Math.max(0, a.nowIdx - 72); i < Math.min(r.t.length, a.nowIdx + 73); i += 3) {
      out.push({ t: r.t[i], rain: r.rain.slice(Math.max(0, i - 2), i + 1).reduce((x, y) => x + y, 0), score: a.scores[i], soil: saturationOf(r.soilWater[i], st.soil) });
    }
    return out;
  }, [a, r, st]);
  if (!st) return <Empty title="Station not found" />;
  if (!a || !r) return <Empty title={`No reading for ${st.name}`} action={<button className="btn" onClick={() => refresh()}><RefreshCw size={16} />Fetch readings</button>}>{!st.enabled ? 'This station is turned off.' : feed.state === 'error' ? feed.error : 'Readings have not loaded yet.'}</Empty>;
  return (
    <div className="detail">
      <div className="detail-top">
        <Gauge score={a.now.score} />
        <div><h3>{st.name}</h3><p>{st.district === st.region ? `${st.district} district` : `${st.district}, ${st.region}`}</p><p className="num">{st.lat.toFixed(4)}° N, {st.lon.toFixed(4)}° E, {Math.round(r.elevation)} m</p>
          <p className={`status ${a.status}`}>{a.status === 'live' ? 'Live' : a.status === 'stale' ? 'Old reading' : 'Offline'}, fetched {ago(a.fetchedAt)}</p></div>
      </div>
      <p className="advice">{BANDS[a.now.band].action}. {a.peak.score > a.now.score + 5 ? `The forecast peaks at ${a.peak.score} around ${fmtStamp(a.peak.t)}.` : 'The 72 h forecast stays about the same or lower.'}</p>
      <dl className="facts">
        <div><dt>Weather</dt><dd>{weatherText(r.current.code)}</dd></div><div><dt>Temperature</dt><dd>{r.current.temp.toFixed(1)} °C</dd></div>
        <div><dt>Humidity</dt><dd>{r.current.humidity}%</dd></div><div><dt>Wind</dt><dd>{r.current.wind.toFixed(0)} km/h</dd></div>
        <div><dt>Rain, 24 h</dt><dd>{mm(a.rain24)}</dd></div><div><dt>Rain, 72 h</dt><dd>{mm(a.rain72)}</dd></div>{!!r.snow24 && <div><dt>Fresh snow, 24 h</dt><dd>{r.snow24} cm, not counted as rain</dd></div>}
        <div><dt>Soil saturation</dt><dd>{a.saturation.toFixed(0)}%</dd></div><div><dt>Steepest slope within 2.4 km</dt><dd>{a.slope.toFixed(0)}°{a.slopeKnown ? '' : ' (assumed)'}</dd></div>
      </dl>
      <h4>Why this score</h4><PartBars parts={a.now.parts} />
      {st.siteAssumed && <p className="hint">Soil type and vegetation are assumed. <a href="#/stations">Correct them</a> for a better score.</p>}
      <h4>Risk score, 3 days back and 3 ahead</h4><TimeChart data={data} k="score" now={Date.now()} unit="" label="Risk score" id={`d-s-${id}`} height={150} />
      <h4>Rain, mm per 3 h</h4><TimeChart data={data} k="rain" now={Date.now()} unit=" mm" label="Rain" id={`d-r-${id}`} height={130} />
      <h4>Incidents within 25 km</h4>
      {near.length ? <ul className="plain">{near.slice(0, 5).map((i) => <li key={i.id}><a href={`#/guardian/${i.id}`}>{i.id}: {i.type} at {i.place}</a><small>{i.status}, {ago(i.created)}</small></li>)}</ul> : <p className="hint">None recorded in this browser.</p>}
      <div className="row wrap"><a className="btn" href={`#/report/${id}`}><FileWarning size={16} />Report an incident here</a><a className="btn ghost" href={`#/risk/${id}`}><Megaphone size={16} />Draft a warning</a></div>
    </div>
  );
}
