import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, LocateFixed, Phone, Search } from 'lucide-react';
import { toast } from 'react-toastify';
import { log, refresh, setState, useApp, who } from '../lib/store';
import { emergencyContacts } from '../data';
import { ago } from '../lib/format';
import { exportPdf } from '../lib/reports';
import { Empty, go, Modal, Tabs } from './ui';

export function Palette({ open, onClose, pages, emergency, ask }: { open: boolean; onClose: () => void; pages: [string, string][]; emergency: () => void; ask: () => void }) {
  const s = useApp((x) => x); const [q, setQ] = useState(''); const [at, setAt] = useState(0); const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (open) { setQ(''); setAt(0); } }, [open]);
  const items = useMemo(() => {
    const to = (h: string) => () => go(h);
    const all: { group: string; label: string; hint?: string; run: () => void }[] = [
      ...pages.map(([h, l]) => ({ group: 'Page', label: l, run: to(h) })),
      { group: 'Action', label: 'Report an incident', run: to('#/report') }, { group: 'Action', label: 'Refresh readings', run: () => { refresh(); } }, { group: 'Action', label: 'Download situation report (PDF)', run: () => { exportPdf().catch(() => toast.error('The PDF could not be made.')); } }, { group: 'Action', label: 'Emergency help', run: emergency }, { group: 'Action', label: 'Ask the assistant', run: ask },
      ...s.stations.map((x) => ({ group: 'Station', label: x.name, hint: `${x.district}${s.assessments[x.id] ? `, risk ${s.assessments[x.id].now.score}` : ''}`, run: to(`#/map/${x.id}`) })),
      ...s.incidents.map((x) => ({ group: 'Incident', label: `${x.id}: ${x.type} at ${x.place}`, hint: x.status, run: to(`#/guardian/${x.id}`) })),
      ...s.teams.map((x) => ({ group: 'Team', label: x.team, hint: x.location, run: to('#/response') })), ...s.camps.map((x) => ({ group: 'Camp', label: x.name, run: to('#/response') })),
      ...s.quakes.map((x) => ({ group: 'Earthquake', label: `M${x.mag.toFixed(1)}, ${x.place}`, hint: ago(x.time), run: to('#/insights') })), ...s.audit.slice(0, 100).map((x) => ({ group: 'Activity', label: x.action, hint: ago(x.ts), run: to('#/system') })),
    ];
    const w = q.toLowerCase().split(/\s+/).filter(Boolean); return (w.length ? all.filter((x) => w.every((k) => `${x.group} ${x.label} ${x.hint ?? ''}`.toLowerCase().includes(k))) : all.filter((x) => x.group === 'Page' || x.group === 'Action')).slice(0, 30);
  }, [q, s, pages]); // eslint-disable-line
  const run = (i: number) => { const x = items[i]; if (!x) return; onClose(); x.run(); };
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return <Modal open={open} onClose={onClose} title="Search"><div className="palette"><div className="palette-in"><Search size={18} aria-hidden="true" /><input data-first role="combobox" aria-expanded="true" aria-controls="pal" aria-activedescendant={items.length ? `pal-${at}` : undefined} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Stations, incidents, teams, pages, actions" aria-label="Search everything"
    onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); } if (e.key === 'Enter') { e.preventDefault(); run(at); } }} /></div>
    <ul id="pal" role="listbox" aria-label="Results" ref={list}>{items.map((x, i) => <li key={`${x.group}${x.label}${i}`} id={`pal-${i}`} role="option" aria-selected={i === at} onMouseMove={() => at !== i && setAt(i)} onClick={() => run(i)}><span>{x.label}{x.hint && <small>{x.hint}</small>}</span><em>{x.group}</em></li>)}</ul>{!items.length && <Empty title="No results">Try a town, an incident ID or a page name.</Empty>}</div></Modal>;
}

export function Notices({ open, onClose }: { open: boolean; onClose: () => void }) {
  const notices = useApp((s) => s.notices); const [f, setF] = useState<'all' | 'unread' | 'critical'>('all'); const list = notices.filter((n) => f === 'all' || (f === 'unread' ? !n.read : n.severity === 'critical'));
  const patch = (id: string, p: object) => setState((s) => ({ notices: s.notices.map((n) => (n.id === id ? { ...n, ...p } : n)) }));
  return <Modal open={open} onClose={onClose} title="Notifications"><div className="stack"><div className="between"><Tabs label="Filter" value={f} onChange={setF} options={[['all', 'All'], ['unread', 'Unread'], ['critical', 'Critical']]} /><button className="btn small ghost" disabled={!notices.some((n) => !n.read)} onClick={() => setState((s) => ({ notices: s.notices.map((n) => ({ ...n, read: true })) }))}>Mark all read</button></div>
    {list.length ? <ul className="notices">{list.map((n) => <li key={n.id} className={`${n.severity}${n.read ? '' : ' new'}`}><div className="between"><b>{n.title}</b><small>{ago(n.ts)}</small></div><p>{n.body}</p><div className="row wrap"><a href={n.link} onClick={() => { patch(n.id, { read: true }); onClose(); }}>Open</a><button className="link" onClick={() => patch(n.id, { read: !n.read })}>Mark {n.read ? 'unread' : 'read'}</button>{n.severity !== 'info' && (n.acked ? <small><Check size={13} aria-hidden="true" /> Acknowledged by {n.acked.by}</small> : <button className="link" onClick={() => { patch(n.id, { read: true, acked: { by: who(), ts: Date.now() } }); log(`Alert acknowledged: ${n.title}`); }}>Acknowledge</button>)}</div></li>)}</ul> : <Empty title={notices.length ? 'Nothing here' : 'No notifications yet'}>Risk changes, unusual readings and incidents appear here.</Empty>}<a className="hint" href="#/system" onClick={onClose}>Change what you are notified about</a></div></Modal>;
}

export function Emergency({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [loc, setLoc] = useState(''); const [busy, setBusy] = useState(false);
  const locate = () => { if (!navigator.geolocation) { toast.error('This browser cannot find your location.'); return; } setBusy(true); navigator.geolocation.getCurrentPosition((p) => { setBusy(false); setLoc(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`); }, () => { setBusy(false); toast.error('Location was not available. Describe a landmark to the operator.'); }, { enableHighAccuracy: true, timeout: 12000 }); };
  return <Modal open={open} onClose={onClose} title="Emergency help" wide><div className="sos"><a className="sos-call" href="tel:112"><Phone size={30} /><span><strong>Call 112</strong>All emergencies, anywhere in India</span></a><div className="calls">{emergencyContacts.slice(1).map((c) => <a key={c.value} href={`tel:${c.value}`}><strong className="num">{c.value}</strong><span>{c.label}</span><Phone size={16} aria-hidden="true" /></a>)}</div>
    <div className="split tight"><div><h3>If the ground is moving</h3><ul className="ticks"><li>Move sideways out of the slide’s path, then to higher ground.</li><li>Stay away from streams, river valleys and steep cuttings.</li><li>Do not go back for belongings. More slides often follow.</li></ul></div><div><h3>Your location</h3>{loc ? <><p className="lead num">{loc}</p><div className="row wrap"><button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(loc); toast.success('Location copied'); } catch { toast.error('Copying was blocked. Read the numbers out instead.'); } }}><Copy size={16} />Copy</button><a className="btn" href={`sms:?&body=${encodeURIComponent(`I need help. My location: https://maps.google.com/?q=${loc.replace(' ', '')}`)}`}>Send by SMS</a></div></> : <><p>Read these numbers to the operator so they can find you.</p><button className="btn" onClick={locate} disabled={busy}><LocateFixed size={16} />{busy ? 'Locating' : 'Find my location'}</button></>}</div></div>
    <p className="hint">This app does not contact anyone for you. You need to make the call.</p></div></Modal>;
}
