import { useMemo, useState } from 'react';
import { LocateFixed, Phone } from 'lucide-react';
import { toast } from 'react-toastify';
import { incidentTypes } from '../data';
import { submitReport, useApp } from '../lib/store';
import { distanceKm } from '../lib/assess';
import type { Incident } from '../lib/types';
import { go, Panel } from '../components/ui';
import { SEV } from './Guardian';

export default function Report({ id }: { id?: string }) {
  const stations = useApp((s) => s.stations); const pre = stations.find((s) => s.id === id);
  const [f, setF] = useState({ name: '', place: pre?.name ?? '', type: incidentTypes[0], severity: 2, description: '', lat: '', lon: '' }); const [busy, setBusy] = useState(false); const [sending, setSending] = useState(false); const server = useApp((s) => s.server); const [err, setErr] = useState<Record<string, string>>({});
  const pos = f.lat !== '' && f.lon !== '' ? { lat: Number(f.lat), lon: Number(f.lon) } : null;
  const near = useMemo(() => { if (!pos) return pre; const x = stations.map((s) => ({ s, d: distanceKm(s, pos) })).sort((a, b) => a.d - b.d)[0]; return x && x.d <= 60 ? x.s : undefined; }, [f.lat, f.lon, pre, stations]); // eslint-disable-line
  const locate = () => { if (!navigator.geolocation) { toast.error('This browser cannot find your location. Type the place instead.'); return; } setBusy(true); navigator.geolocation.getCurrentPosition((p) => { setBusy(false); setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(5), lon: p.coords.longitude.toFixed(5) })); toast.success(`Location added, accurate to about ${Math.round(p.coords.accuracy)} m`); }, () => { setBusy(false); toast.error('Location was not available. Type the place instead.'); }, { enableHighAccuracy: true, timeout: 12000 }); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); const x: Record<string, string> = {};
    if (f.place.trim().length < 2) x.place = 'Enter the village, road or landmark.'; if (f.description.trim().length < 10) x.description = 'Describe what happened in at least 10 characters.';
    if ((f.lat === '') !== (f.lon === '')) x.lat = 'Enter both latitude and longitude, or neither.'; else if (pos && !(pos.lat >= -90 && pos.lat <= 90 && pos.lon >= -180 && pos.lon <= 180)) x.lat = 'These coordinates are not valid.';
    setErr(x); if (Object.keys(x).length) { document.getElementById(`f-${Object.keys(x)[0]}`)?.focus(); return; }
    setSending(true);
    try { const r = await submitReport({ type: f.type, description: f.description.trim(), reporter: f.name.trim(), place: f.place.trim(), severity: f.severity as Incident['severity'], lat: pos?.lat, lon: pos?.lon, stationId: near?.id }); toast.success(r.shared ? `Report ${r.id} sent to the response team` : `${r.id} saved in this browser only`); go(`#/guardian/${r.id}`); } catch (x) { toast.error(x instanceof Error ? x.message : 'The report was not sent.'); } finally { setSending(false); }
  };
  const bad = (k: string) => ({ id: `f-${k}`, 'aria-invalid': !!err[k] || undefined, 'aria-describedby': err[k] ? `e-${k}` : undefined }); const msg = (k: string) => err[k] && <small className="error" id={`e-${k}`} role="alert">{err[k]}</small>;
  return (
    <>
      <div className="page-head"><div><h1>Report an incident</h1><p>Record a landslide, flood or other hazard for follow-up in Guardian control.</p></div></div>
      <div className="notice"><div><b>Is someone in danger? Call 112 first.</b><p>{server === 'ready' ? 'This form reaches the people who run this project. It does not reach emergency services.' : 'This form saves to this browser only. It does not reach emergency services.'}</p></div><a className="btn danger" href="tel:112"><Phone size={16} />Call 112</a></div>
      <Panel className="narrow"><form className="stack" onSubmit={submit} noValidate>
        <div className="form-row"><label>Type<select className="field" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{incidentTypes.map((x) => <option key={x}>{x}</option>)}</select></label><label>Severity<select className="field" value={f.severity} onChange={(e) => setF({ ...f, severity: Number(e.target.value) })}>{[1, 2, 3, 4].map((v) => <option key={v} value={v}>{SEV[v]}</option>)}</select></label></div>
        <label>Place<input className="field" {...bad('place')} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder="Village, road or landmark" maxLength={120} />{msg('place')}</label>
        <div className="form-row three"><label>Latitude<input className="field" {...bad('lat')} inputMode="decimal" type="number" step="any" value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} placeholder="Optional" /></label><label>Longitude<input className="field" inputMode="decimal" type="number" step="any" value={f.lon} onChange={(e) => setF({ ...f, lon: e.target.value })} placeholder="Optional" /></label><button type="button" className="btn" onClick={locate} disabled={busy}><LocateFixed size={16} />{busy ? 'Locating' : 'Use my location'}</button></div>{msg('lat')}
        <label>What happened<textarea className="field" {...bad('description')} rows={5} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Size, damage, blocked roads, people affected" maxLength={2000} />{msg('description')}</label>
        <label>Your name<input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Optional" maxLength={80} /></label>
        {server === 'ready' && <p className="hint">Your name and location, if you give them, are visible to signed-in team members.</p>}{near && <p className="hint">This will be linked to the {near.name} station.</p>}<button className="btn primary" disabled={sending}>{sending ? 'Sending' : server === 'ready' ? 'Send report' : 'Save report'}</button></form></Panel>
    </>
  );
}
