import { useMemo, useState } from 'react';
import { ArrowUpCircle, Check, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { addNote, assignTeam, escalate, setSettings, setSeverity, setStatus, useApp } from '../lib/store';
import { priorityOf } from '../lib/assess';
import { ago, fmtStamp } from '../lib/format';
import type { Incident, IncidentStatus } from '../lib/types';
import { BandBadge, Empty, go, Modal, Panel, Tabs, useNow } from '../components/ui';
import { RankBars } from '../components/charts';

const FLOW: IncidentStatus[] = ['Reported', 'Acknowledged', 'Investigating', 'Response approved', 'Resolved'];
export const SEV = ['', 'Minor', 'Moderate', 'Serious', 'Life-threatening'];
const mins = (ms: number) => (ms < 3600e3 ? `${Math.max(1, Math.round(ms / 60e3))} min` : `${(ms / 3600e3).toFixed(1)} h`);

export default function Guardian({ id }: { id?: string }) {
  const incidents = useApp((s) => s.incidents); const as = useApp((s) => s.assessments); const stations = useApp((s) => s.stations); const now = useNow();
  const [tab, setTab] = useState<'open' | 'resolved' | 'all'>('open'); const [q, setQ] = useState('');
  const rows = useMemo(() => incidents.filter((i) => (tab === 'all' || (tab === 'resolved') === (i.status === 'Resolved')) && `${i.id} ${i.type} ${i.place} ${i.team ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .map((i) => ({ i, p: priorityOf(i, as, now) })).sort((a, b) => b.p.value - a.p.value), [incidents, as, tab, q, now]);
  const sel = incidents.find((i) => i.id === id) ?? (id ? undefined : rows[0]?.i);
  const ackTimes = incidents.flatMap((i) => { const t = i.timeline.find((x) => x.kind === 'Acknowledged'); return t ? [t.ts - i.created] : []; });
  const doneTimes = incidents.flatMap((i) => { const t = [...i.timeline].reverse().find((x) => x.kind === 'Resolved'); return i.status === 'Resolved' && t ? [t.ts - i.created] : []; });
  const avg = (v: number[]) => (v.length ? mins(v.reduce((a, b) => a + b, 0) / v.length) : 'No data');
  const byType = Object.entries(incidents.reduce<Record<string, number>>((m, i) => ({ ...m, [i.type]: (m[i.type] ?? 0) + 1 }), {})).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const watch = stations.filter((s) => s.enabled && as[s.id]).sort((a, b) => as[b.id].now.score - as[a.id].now.score).slice(0, 6);
  const session = useApp((s) => s.session); const server = useApp((s) => s.server);
  return (
    <>
      <div className="page-head"><div><h1>Guardian control</h1><p>Track each incident from report to resolution. A named person must approve any field response.</p></div><a className="btn primary" href="#/report">Report incident</a></div>
      {!session && server === 'ready' && <div className="notice calm"><div><b>You are viewing incidents saved in this browser</b><p>Sign in to work on the shared list with your team.</p></div><a className="btn" href="#/team">Sign in</a></div>}
      <div className="kpis four"><div><span>Waiting for acknowledgement</span><strong>{incidents.filter((i) => i.status === 'Reported').length}</strong></div><div><span>Escalated and open</span><strong>{incidents.filter((i) => i.escalation && i.status !== 'Resolved').length}</strong></div>
        <div><span>Average time to acknowledge</span><strong className="sm">{avg(ackTimes)}</strong></div><div><span>Average time to resolve</span><strong className="sm">{avg(doneTimes)}</strong></div></div>
      <div className="split">
        <Panel title="Queue" sub="Most urgent first" actions={<Tabs label="Filter incidents" value={tab} onChange={setTab} options={[['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']]} />}>
          <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by ID, type, place or team" aria-label="Filter incidents" />
          {rows.length ? <ul className="queue">{rows.map(({ i, p }) => <li key={i.id}><button aria-pressed={sel?.id === i.id} onClick={() => go(`#/guardian/${i.id}`)}><span className={`prio p${p.value >= 75 ? 3 : p.value >= 50 ? 2 : 1}`} title={p.reasons.join(', ')}>{p.value}</span>
            <span><b>{i.type} at {i.place}</b><small>{i.id}, {i.status.toLowerCase()}, {ago(i.created, now)}{i.escalation ? `, level ${i.escalation}` : ''}</small></span></button></li>)}</ul>
            : <Empty title={incidents.length ? 'Nothing matches' : 'No incidents recorded'} action={!incidents.length && <a className="btn" href="#/report">Report the first one</a>}>{incidents.length ? 'Change the filter to see others.' : 'This register starts empty. Nothing here is made up.'}</Empty>}
        </Panel>
        {sel ? <Detail key={sel.id} i={sel} now={now} /> : <Panel title="Incident"><Empty title={id ? `${id} was not found in this browser` : 'Select an incident'}>Its timeline, team and approvals appear here.</Empty></Panel>}
      </div>
      <div className="split">
        <Panel title="Incidents by type">{byType.length ? <RankBars rows={byType} /> : <Empty title="No data yet" />}</Panel>
        <Panel title="Stations to watch" sub="Current risk and reading health">{watch.length ? <ul className="watch">{watch.map((s) => <li key={s.id}><a href={`#/map/${s.id}`}><span className={`score band-${as[s.id].now.band}`}>{as[s.id].now.score}</span><span><b>{s.name}</b><small>Reading {ago(as[s.id].fetchedAt, now)}</small></span><BandBadge band={as[s.id].now.band} /></a></li>)}</ul> : <Empty title="No readings yet" />}</Panel>
      </div>
    </>
  );
}

function Detail({ i, now }: { i: Incident; now: number }) {
  const session = useApp((s) => s.session); const canEdit = session?.role !== 'viewer'; const canApprove = !session || session.role === 'commander'; const teams = useApp((s) => s.teams); const as = useApp((s) => s.assessments); const operator = useApp((s) => s.settings.operator);
  const [note, setNote] = useState(''); const [approve, setApprove] = useState(false); const [close, setClose] = useState(false); const [name, setName] = useState(operator); const [reason, setReason] = useState(''); const [sure, setSure] = useState(false);
  const step = FLOW.indexOf(i.status); const p = priorityOf(i, as, now); const done = i.status === 'Resolved';
  const sign = async (status: IncidentStatus) => { if (!session) setSettings({ operator: name.trim() }); if (!(await setStatus(i.id, status, reason.trim()))) return; setApprove(false); setClose(false); setReason(''); setSure(false); toast.success(status === 'Resolved' ? `${i.id} resolved` : `Response approved by ${session?.name ?? name.trim()}`); };
  return (
    <Panel title={`${i.type} at ${i.place}`} sub={`${i.id}, reported by ${i.reporter || 'anonymous'} on ${fmtStamp(i.created)}`}>
      <ol className="flow">{FLOW.map((f, n) => <li key={f} className={n < step ? 'done' : n === step ? 'cur' : ''} aria-current={n === step ? 'step' : undefined}>{f}</li>)}</ol>
      <p className="body">{i.description}</p>
      <dl className="facts"><div><dt>Priority</dt><dd>{p.value} of 100</dd></div><div><dt>Severity</dt><dd>{SEV[i.severity]}</dd></div><div><dt>Location</dt><dd>{i.lat != null && i.lon != null ? `${i.lat.toFixed(4)}, ${i.lon.toFixed(4)}` : 'No coordinates given'}</dd></div><div><dt>Escalation</dt><dd>{i.escalation ? `Level ${i.escalation}` : 'None'}</dd></div></dl>
      <p className="hint">Priority: {p.reasons.join(', ')}.</p>
      {!canEdit && <p className="hint">Your account can view incidents but not change them.</p>}{!done && canEdit && <><div className="form-row"><label>Team<select value={i.team ?? ''} onChange={(e) => assignTeam(i.id, e.target.value)}><option value="">Not assigned</option>{teams.map((t) => <option key={t.id} value={t.team}>{t.team}{t.sample ? ' (sample)' : ''}</option>)}</select></label>
        <label>Severity<select value={i.severity} onChange={(e) => setSeverity(i.id, Number(e.target.value) as Incident['severity'])}>{[1, 2, 3, 4].map((v) => <option key={v} value={v}>{SEV[v]}</option>)}</select></label></div>
        <div className="row wrap">{step === 0 && <button className="btn primary" onClick={() => setStatus(i.id, 'Acknowledged').then((ok) => ok && toast.success(`${i.id} acknowledged`))}><Check size={16} />Acknowledge</button>}
          {step === 1 && <button className="btn primary" onClick={() => setStatus(i.id, 'Investigating')}>Start investigating</button>}
          {step === 2 && <button className="btn primary" disabled={!canApprove} title={canApprove ? undefined : 'Only a commander can approve'} onClick={() => setApprove(true)}><ShieldCheck size={16} />{canApprove ? 'Approve response' : 'Waiting for a commander'}</button>}
          {step >= 1 && <button className="btn" onClick={() => setClose(true)}>Resolve</button>}
          <button className="btn ghost" disabled={i.escalation >= 3} onClick={() => { escalate(i.id); }}><ArrowUpCircle size={16} />{i.escalation >= 3 ? 'At the top level' : 'Escalate'}</button></div></>}
      {done && canEdit && <button className="btn" onClick={() => setStatus(i.id, 'Investigating', 'Reopened')}>Reopen</button>}
      <h3>Timeline</h3>
      <ol className="timeline">{[...i.timeline].reverse().map((t, n) => <li key={`${t.ts}-${n}`}><b>{t.kind}</b><small>{t.by}, {fmtStamp(t.ts)}</small>{t.text && <p>{t.text}</p>}</li>)}</ol>
      <form className="row" hidden={!canEdit} onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote(i.id, note.trim()).then((ok) => ok && setNote('')); }}><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a field note" aria-label="Field note" maxLength={500} /><button className="btn" disabled={!note.trim()}>Add note</button></form>
      <Modal open={approve || close} onClose={() => { setApprove(false); setClose(false); }} title={approve ? 'Approve a field response' : 'Resolve this incident'}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); sign(approve ? 'Response approved' : 'Resolved'); }}>
          <p>{approve ? 'This records your approval in the timeline. It does not contact any team. Call or radio them yourself.' : 'Record how it ended, so the history is useful later.'}</p>
          <label>{session ? 'Signed in as' : 'Your name'}<input className="field" required readOnly={!!session} value={session?.name ?? name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
          <label>{approve ? 'Reason for approval' : 'Outcome'}<textarea className="field" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
          {approve && <label className="check"><input type="checkbox" required checked={sure} onChange={(e) => setSure(e.target.checked)} />I have confirmed the situation with someone on the ground</label>}
          <button className="btn primary" disabled={!(session?.name ?? name).trim() || !reason.trim() || (approve && !sure)}>{approve ? 'Approve response' : 'Resolve incident'}</button></form>
      </Modal>
    </Panel>
  );
}
