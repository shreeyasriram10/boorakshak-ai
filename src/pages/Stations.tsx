import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { log, refresh, setState, uid, useApp } from '../lib/store';
import { searchPlaces, type Place } from '../lib/feeds';
import { SOILS, type Soil } from '../lib/risk';
import { ago } from '../lib/format';
import type { Station } from '../lib/types';
import { BandBadge, Empty, Modal, Panel } from '../components/ui';
import { Sensors } from '../components/Sensors';

export default function Stations({ add, name }: { add?: boolean; name?: string }) {
  const s = useApp((x) => x); const [edit, setEdit] = useState<Station | null>(null); const [adding, setAdding] = useState(!!add); const [gone, setGone] = useState<Station | null>(null);
  const save = (st: Station) => { setState((x) => ({ stations: x.stations.map((y) => (y.id === st.id ? { ...st, siteAssumed: false } : y)) })); log(`Station ${st.name} site details updated`); setEdit(null); toast.success(`${st.name} saved`); };
  const toggle = (st: Station) => { setState((x) => ({ stations: x.stations.map((y) => (y.id === st.id ? { ...y, enabled: !y.enabled } : y)) })); log(`Station ${st.name} turned ${st.enabled ? 'off' : 'on'}`); if (!st.enabled) refresh(); };
  return (
    <>
      <div className="page-head"><div><h1>Stations</h1><p>Weather-model points and real ground sensors. Add any place in India and correct its site details.</p></div><div className="row"><button className="btn" disabled={s.feeds.weather.state === 'loading'} onClick={() => refresh()}><RefreshCw size={16} className={s.feeds.weather.state === 'loading' ? 'spin' : ''} />Refresh</button><button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Add station</button></div></div>
      <Panel><div className="scroll-x" tabIndex={0} role="region" aria-label="Stations"><table className="table"><thead><tr><th>Station</th><th>Status</th><th>Risk</th><th>Slope</th><th>Soil</th><th>Vegetation</th><th>On</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{s.stations.map((st) => { const a = s.assessments[st.id]; const slope = st.slopeOverride ?? s.slopes[st.id]; return <tr key={st.id} className={st.enabled ? '' : 'dim'}><td><a href={`#/map/${st.id}`}>{st.name}</a><small>{st.district}, {st.lat.toFixed(3)}, {st.lon.toFixed(3)}</small></td>
        <td><span className={`status ${st.enabled ? a?.status ?? 'offline' : 'off'}`}>{!st.enabled ? 'Off' : a ? (a.status === 'live' ? 'Live' : a.status === 'stale' ? 'Old' : 'Offline') : 'No reading'}</span>{a && st.enabled && <small>{ago(a.fetchedAt)}</small>}</td><td>{a ? <BandBadge band={a.now.band}>{a.now.score}</BandBadge> : '–'}</td><td>{slope == null ? 'Unknown' : `${slope.toFixed(0)}°`}<small>{st.slopeOverride != null ? 'Entered' : slope == null ? '' : 'Elevation model'}</small></td>
        <td>{st.soil}{st.siteAssumed && <small>Assumed</small>}</td><td>{st.vegetation}%{st.siteAssumed && <small>Assumed</small>}</td><td><input type="checkbox" role="switch" aria-label={`Monitor ${st.name}`} checked={st.enabled} onChange={() => toggle(st)} /></td><td><div className="row"><button className="btn small" onClick={() => setEdit(st)}>Edit<span className="sr"> {st.name}</span></button>{st.custom && <button className="icon-btn" aria-label={`Remove ${st.name}`} onClick={() => setGone(st)}><Trash2 size={16} /></button>}</div></td></tr>; })}</tbody></table></div></Panel>
      <Sensors />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit ? `Site details for ${edit.name}` : ''}>{edit && <EditForm st={edit} auto={s.slopes[edit.id]} onSave={save} />}</Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a station"><AddForm initial={name} onDone={() => setAdding(false)} /></Modal>
      <Modal open={!!gone} onClose={() => setGone(null)} title={gone ? `Remove ${gone.name}?` : ''}>{gone && <div className="stack"><p>Its readings are removed from this browser. You can add it again later.</p><button className="btn danger" onClick={() => { const st = gone; setState((x) => { const readings = { ...x.readings }; delete readings[st.id]; return { stations: x.stations.filter((y) => y.id !== st.id), readings }; }); log(`Station ${st.name} removed`); setGone(null); toast.success(`${st.name} removed`); }}>Remove station</button></div>}</Modal>
    </>
  );
}

function EditForm({ st, auto, onSave }: { st: Station; auto?: number; onSave: (s: Station) => void }) {
  const [soil, setSoil] = useState(st.soil); const [veg, setVeg] = useState(String(st.vegetation)); const [slope, setSlope] = useState(st.slopeOverride?.toString() ?? '');
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ ...st, soil, vegetation: Number(veg), slopeOverride: slope === '' ? undefined : Number(slope) }); }}><label>Soil type<select className="field" value={soil} onChange={(e) => setSoil(e.target.value as Soil)}>{Object.keys(SOILS).map((x) => <option key={x}>{x}</option>)}</select></label>
    <label>Vegetation cover, %<input className="field" type="number" required min={0} max={100} value={veg} onChange={(e) => setVeg(e.target.value)} /></label><label>Slope, degrees<input className="field" type="number" min={0} max={80} step={0.1} value={slope} onChange={(e) => setSlope(e.target.value)} placeholder={auto != null ? `${auto} from the elevation model` : 'From the elevation model'} /></label><p className="hint">Leave slope empty to use the elevation model. Saving marks these details as checked.</p><button className="btn primary">Save details</button></form>;
}

function AddForm({ initial, onDone }: { initial?: string; onDone: () => void }) {
  const stations = useApp((s) => s.stations); const [q, setQ] = useState(initial ?? ''); const [res, setRes] = useState<Place[] | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const find = async () => { if (q.trim().length < 2) return; setBusy(true); setErr(''); try { setRes(await searchPlaces(q.trim())); } catch { setErr('Place search did not answer. Try again in a moment.'); } finally { setBusy(false); } };
  useEffect(() => { if (initial) find(); }, []); // eslint-disable-line
  const add = (p: Place) => {
    if (stations.length >= 40) { setErr('There is a limit of 40 stations, to stay within the free weather service.'); return; }
    if (stations.some((s) => Math.abs(s.lat - p.latitude) < 0.01 && Math.abs(s.lon - p.longitude) < 0.01)) { setErr(`${p.name} is already monitored.`); return; }
    const st: Station = { id: `c-${uid()}`, name: p.name, district: p.admin2 ?? p.admin1 ?? 'India', region: 'Added by you', lat: p.latitude, lon: p.longitude, soil: 'Laterite', vegetation: 50, siteAssumed: true, enabled: true, custom: true };
    setState((s) => ({ stations: [...s.stations, st] })); log(`Station ${st.name} added`); refresh().then(() => refresh()); toast.success(`${st.name} added`); onDone();
  };
  return <div className="stack"><form className="row" onSubmit={(e) => { e.preventDefault(); find(); }}><input className="field" data-first value={q} onChange={(e) => setQ(e.target.value)} placeholder="Town or village" aria-label="Place name" /><button className="btn primary" disabled={busy || q.trim().length < 2}>{busy ? 'Searching' : 'Search'}</button></form>{err && <p className="error" role="alert">{err}</p>}{res && (res.length ? <ul className="plain">{res.map((p) => <li key={p.id} className="between"><span><b>{p.name}</b><small>{[p.admin2, p.admin1].filter(Boolean).join(', ')}</small></span><button className="btn small" onClick={() => add(p)}>Add<span className="sr"> {p.name}</span></button></li>)}</ul> : <Empty title="No place found">Check the spelling, or try a larger town nearby.</Empty>)}</div>;
}
