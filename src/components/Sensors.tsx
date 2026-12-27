import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Plus, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { call } from '../lib/api';
import { useApp } from '../lib/store';
import { ago, fmtStamp } from '../lib/format';
import { Empty, Modal, Panel } from './ui';

type Sample = { t: number; tilt?: number; shake?: number; rain?: number; soil?: number; battery?: number };
type Device = { id: string; name: string; stationId: string; tiltLimit: number; samples: Sample[]; alarmAt?: number };
const words = (s: Sample) => [s.tilt != null && `tilt ${s.tilt}°`, s.shake != null && `shaking ${s.shake} m/s²`, s.rain != null && `rain ${s.rain} mm`, s.soil != null && `soil ${s.soil}%`, s.battery != null && `battery ${s.battery}%`].filter(Boolean).join(', ');

export function Sensors() {
  const ready = useApp((s) => s.server === 'ready'); const session = useApp((s) => s.session); const stations = useApp((s) => s.stations); const edit = session && session.role !== 'viewer';
  const [d, setD] = useState<{ devices: Device[]; max: number } | null>(null); const [add, setAdd] = useState(false); const [f, setF] = useState({ name: '', stationId: 'ooty', tiltLimit: '3' }); const [key, setKey] = useState(''); const [phone, setPhone] = useState(false);
  const load = useCallback(() => { call<{ devices: Device[]; max: number }>('sensors').then(setD).catch(() => undefined); }, []); useEffect(() => { if (ready) load(); }, [ready, load]);
  if (!ready) return null;
  const save = async (e: React.FormEvent) => { e.preventDefault(); try { const r = await call<{ key: string }>('sensors', { action: 'add', name: f.name, stationId: f.stationId, tiltLimit: Number(f.tiltLimit) }); setKey(r.key); setAdd(false); load(); } catch (x) { toast.error(x instanceof Error ? x.message : 'Not added'); } };
  const code = `POST ${location.origin}/api/sensors\nAuthorization: Bearer YOUR_KEY\nContent-Type: application/json\n\n{"tilt": 0.4, "rain": 2.5, "soil": 61, "battery": 88}`;
  return <Panel title="Ground sensors" sub="Real devices: a spare phone taped to a wall or post, or an ESP32 board" actions={<><button className="btn small" onClick={() => setPhone(true)}><Smartphone size={15} />Use this phone</button>{edit && <button className="btn small" disabled={!!d && d.devices.length >= d.max} onClick={() => setAdd(true)}><Plus size={15} />Add sensor</button>}</>}>
    {!d?.devices.length ? <Empty title="No sensors connected">{edit ? 'Add one to get its key, then open this page on the spare phone.' : 'A signed-in operator can add one.'}</Empty> : <ul className="plain">{d.devices.map((x) => { const l = x.samples.at(-1); return <li key={x.id} className="between"><span><b>{x.name}</b><small>{stations.find((s) => s.id === x.stationId)?.name ?? 'Unknown station'}, alert at {x.tiltLimit}° tilt. {l ? `${words(l)}, ${ago(l.t)}` : 'No reading yet'}{x.alarmAt ? `. Last alarm ${fmtStamp(x.alarmAt)}` : ''}</small></span>{edit && <button className="icon-btn" aria-label={`Remove ${x.name}`} onClick={() => call('sensors', { action: 'remove', id: x.id }).then(load, (e) => toast.error(e.message))}><Trash2 size={16} /></button>}</li>; })}</ul>}
    <details><summary>Connect an ESP32 or other board</summary><pre>{code}</pre><p className="hint">One reading an hour is stored. A tilt above the limit is stored and alerts everyone at once. Sensor readings are shown here but do not change the risk score. The free storage plan allows {d?.max ?? 2} sensors.</p></details>
    <Modal open={add} onClose={() => setAdd(false)} title="Add a ground sensor"><form className="stack" onSubmit={save}><label>Name<input className="field" data-first required minLength={2} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Retaining wall, Ward 4" /></label><label>Nearest station<select className="field" value={f.stationId} onChange={(e) => setF({ ...f, stationId: e.target.value })}>{stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Alert when it tilts by, in degrees<input className="field" type="number" min={0.5} max={45} step={0.5} required value={f.tiltLimit} onChange={(e) => setF({ ...f, tiltLimit: e.target.value })} /></label><button className="btn primary">Add sensor</button></form></Modal>
    <Modal open={!!key} onClose={() => setKey('')} title="Sensor key"><div className="stack"><p>Copy this key now. It is shown only once.</p><pre>{key}</pre><button className="btn primary" onClick={() => navigator.clipboard.writeText(key).then(() => toast.success('Key copied'), () => toast.error('Copy it by hand.'))}><Copy size={16} />Copy key</button></div></Modal>
    <Modal open={phone} onClose={() => { setPhone(false); load(); }} title="Use this phone as a tilt sensor"><PhoneSensor /></Modal>
  </Panel>;
}

type Vec = [number, number, number];
const angle = (a: Vec, b: Vec) => { const l = Math.hypot(...a) * Math.hypot(...b); return l ? (Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / l))) * 180) / Math.PI : 0; };
function PhoneSensor() {
  const [key, setKey] = useState(''); const [on, setOn] = useState(false); const [tilt, setTilt] = useState(0); const [note, setNote] = useState(''); const now = useRef<Vec | null>(null); const base = useRef<Vec | null>(null); const shake = useRef(0); const lock = useRef<{ release(): Promise<void> } | null>(null);
  useEffect(() => {
    if (!on) return; let sent = 0; let busy = false;
    const move = (e: DeviceMotionEvent) => { const g = e.accelerationIncludingGravity; if (g?.x == null || g.y == null || g.z == null) return; const v: Vec = [g.x, g.y, g.z]; const p = now.current; now.current = p ? [p[0] * 0.95 + v[0] * 0.05, p[1] * 0.95 + v[1] * 0.05, p[2] * 0.95 + v[2] * 0.05] : v; const a = e.acceleration; if (a?.x != null) shake.current = Math.max(shake.current, Math.hypot(a.x, a.y ?? 0, a.z ?? 0)); };
    const send = async (t: number) => { busy = true; sent = Date.now(); try { const r = await call<{ stored: boolean; alarm?: boolean }>('sensors', { tilt: Math.round(t * 100) / 100, shake: Math.min(200, Math.round(shake.current * 100) / 100) }, { authorization: `Bearer ${key.trim()}` }); shake.current = 0; setNote(r.alarm ? 'Movement alert sent' : r.stored ? 'Reading stored' : 'Connected. Readings are stored once an hour'); } catch (e) { setNote(e instanceof Error ? e.message : 'Not sent'); } busy = false; };
    addEventListener('devicemotion', move); const start = Date.now();
    const tick = setInterval(() => { if (!now.current) { if (Date.now() - start > 4000) setNote('This device has no motion sensor, or the browser is blocking it.'); return; } if (Date.now() - start < 3000) return; base.current ??= [...now.current] as Vec; const t = angle(base.current, now.current); setTilt(t); if (!busy && (Date.now() - sent > 10 * 60e3 || (t >= 0.5 && Date.now() - sent > 60e3))) send(t); }, 1000);
    return () => { removeEventListener('devicemotion', move); clearInterval(tick); lock.current?.release().catch(() => undefined); lock.current = null; };
  }, [on]); // eslint-disable-line
  const start = async () => { const D = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent; if (!D) { setNote('This device has no motion sensor.'); return; } try { if (D.requestPermission && (await D.requestPermission()) !== 'granted') { setNote('Motion access was refused.'); return; } } catch { setNote('Motion access was refused.'); return; } now.current = base.current = null; try { lock.current = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* screen may sleep */ } setNote('Keep the phone still for three seconds'); setOn(true); };
  return <div className="stack"><p>Fix the phone firmly to a wall, post or rock. It measures how far it has tilted since you started.</p><label>Sensor key<input className="field" type="password" autoComplete="off" value={key} disabled={on} onChange={(e) => setKey(e.target.value)} placeholder="brk_…" /></label>{on && <p className="big num">{tilt.toFixed(1)}°</p>}{note && <p role="status">{note}</p>}<button className={`btn${on ? '' : ' primary'}`} disabled={!key.trim()} onClick={() => (on ? setOn(false) : start())}>{on ? 'Stop' : 'Start measuring'}</button><p className="hint">Keep this window open and the phone charging. It stops when the screen turns off. A phone is a rough sensor and heat can shift it slightly.</p></div>;
}
