import { useState } from 'react';
import { Phone, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { saveRegisters, setState, uid, useApp } from '../lib/store';
import { emergencyContacts } from '../data';
import type { Camp, Team } from '../lib/types';
import { Empty, Modal, Panel, Sample } from '../components/ui';

type Row = { kind: 'team'; v: Team } | { kind: 'camp'; v: Camp };
const TEAM: [keyof Team, string][] = [['team', 'Team name'], ['location', 'Location'], ['personnel', 'Personnel'], ['vehicle', 'Vehicles'], ['equipment', 'Equipment']];
const CAMP: [keyof Camp, string][] = [['name', 'Camp name'], ['capacity', 'Capacity'], ['occupied', 'People inside'], ['food', 'Food'], ['medical', 'Medical'], ['water', 'Water']];

export default function Response() {
  const teams = useApp((s) => s.teams); const camps = useApp((s) => s.camps); const [edit, setEdit] = useState<Row | null>(null);
  const real = camps.filter((c) => !c.sample); const cap = real.reduce((a, c) => a + c.capacity, 0); const occ = real.reduce((a, c) => a + c.occupied, 0);
  const put = (r: Row) => {
    if (r.kind === 'team') setState((s) => ({ teams: s.teams.some((t) => t.id === r.v.id) ? s.teams.map((t) => (t.id === r.v.id ? r.v : t)) : [...s.teams, r.v] })); else setState((s) => ({ camps: s.camps.some((t) => t.id === r.v.id) ? s.camps.map((t) => (t.id === r.v.id ? r.v : t)) : [...s.camps, r.v] }));
    const n = r.kind === 'team' ? r.v.team : r.v.name; setEdit(null); saveRegisters(`${r.kind === 'team' ? 'Team' : 'Camp'} ${n} updated`).then((ok) => ok && toast.success(`${n} saved`));
  };
  const del = (r: Row) => { if (r.kind === 'team') setState((s) => ({ teams: s.teams.filter((t) => t.id !== r.v.id) })); else setState((s) => ({ camps: s.camps.filter((t) => t.id !== r.v.id) })); saveRegisters(`${r.kind === 'team' ? `Team ${r.v.team}` : `Camp ${r.v.name}`} removed`); setEdit(null); };
  return (
    <>
      <div className="page-head"><div><h1>Response</h1><p>Helplines, rescue teams and relief camps. Records marked “Sample” are examples until you edit them.</p></div><a className="btn primary" href="#/report">Report incident</a></div>
      <Panel title="Emergency helplines" sub="India. Calls open in your phone app."><div className="calls">{emergencyContacts.map((c) => <a key={c.value} href={`tel:${c.value}`}><strong className="num">{c.value}</strong><span>{c.label}</span><Phone size={18} aria-hidden="true" /></a>)}</div></Panel>
      <Panel title="Rescue teams" actions={<button className="btn small" onClick={() => setEdit({ kind: 'team', v: { id: uid(), team: '', location: '', status: 'Standby', personnel: 0, vehicle: '', equipment: '', sample: false } })}><Plus size={15} />Add team</button>}>{teams.length ? <div className="cards">{teams.map((t) => <article key={t.id}><header><h3>{t.team}</h3>{t.sample && <Sample />}</header><p className={`team-${t.status.toLowerCase().replace(' ', '-')}`}><b>{t.status}</b>, {t.location}</p><p>{t.personnel} people, {t.vehicle.toLowerCase()}</p><p>{t.equipment}</p><button className="btn small" onClick={() => setEdit({ kind: 'team', v: t })}>Edit<span className="sr"> {t.team}</span></button></article>)}</div> : <Empty title="No teams listed" />}</Panel>
      <Panel title="Relief camps" sub={cap ? `${occ.toLocaleString('en-IN')} of ${cap.toLocaleString('en-IN')} places used in confirmed camps` : 'No confirmed camps yet'} actions={<button className="btn small" onClick={() => setEdit({ kind: 'camp', v: { id: uid(), name: '', capacity: 100, occupied: 0, food: 'Stocked', medical: 'Operational', water: 'Secure', sample: false } })}><Plus size={15} />Add camp</button>}>{camps.length ? <div className="cards">{camps.map((c) => { const p = c.capacity ? Math.round((c.occupied / c.capacity) * 100) : 0; return <article key={c.id}><header><h3>{c.name}</h3>{c.sample && <Sample />}</header><div className="bar big" role="img" aria-label={`${p}% full`}><i className={p >= 90 ? 'hot' : ''} style={{ width: `${Math.min(100, p)}%` }} /></div><p>{c.occupied.toLocaleString('en-IN')} of {c.capacity.toLocaleString('en-IN')}, {p}% full</p><p>Food {c.food.toLowerCase()}, medical {c.medical.toLowerCase()}, water {c.water.toLowerCase()}</p><button className="btn small" onClick={() => setEdit({ kind: 'camp', v: c })}>Edit<span className="sr"> {c.name}</span></button></article>; })}</div> : <Empty title="No camps listed" />}</Panel>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.kind === 'team' ? 'Rescue team' : 'Relief camp'}>{edit && <Editor key={edit.v.id} row={edit} onSave={put} onDelete={del} />}</Modal>
    </>
  );
}
function Editor({ row, onSave, onDelete }: { row: Row; onSave: (r: Row) => void; onDelete: (r: Row) => void }) {
  const [v, setV] = useState<Record<string, unknown>>({ ...row.v }); const fields = (row.kind === 'team' ? TEAM : CAMP) as [string, string][]; const over = row.kind === 'camp' && Number(v.occupied) > Number(v.capacity);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ kind: row.kind, v: { ...v, sample: false } } as Row); }}><div className="form-row">{fields.map(([k, l], i) => { const n = typeof (row.v as Record<string, unknown>)[k] === 'number'; return <label key={k}>{l}<input className="field" required={i < 2} type={n ? 'number' : 'text'} min={n ? 0 : undefined} maxLength={120} value={String(v[k] ?? '')} onChange={(e) => setV({ ...v, [k]: n ? Math.max(0, Math.round(Number(e.target.value))) : e.target.value })} /></label>; })}
    {row.kind === 'team' && <label>Status<select className="field" value={String(v.status)} onChange={(e) => setV({ ...v, status: e.target.value })}>{['Standby', 'En route', 'Deployed', 'Off duty'].map((x) => <option key={x}>{x}</option>)}</select></label>}</div>{over && <p className="error">More people than places. Check the numbers.</p>}{row.v.sample && <p className="hint">Saving removes the “Sample” label, so enter real details.</p>}<div className="between"><button className="btn primary">Save</button><button type="button" className="btn ghost" onClick={() => onDelete(row)}><Trash2 size={16} />Remove</button></div></form>;
}
