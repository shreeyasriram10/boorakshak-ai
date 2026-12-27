import { useCallback, useEffect, useState } from 'react';
import { BellRing, Copy, LogOut, Send, UserPlus } from 'lucide-react';
import { toast } from 'react-toastify';
import { call } from '../lib/api';
import { endSession, log, startSession, useApp } from '../lib/store';
import { currentPush, pushSupported, startPush, stopPush } from '../lib/push';
import type { Role, Session } from '../lib/types';
import { Empty, Loading, Modal, Panel, Tabs } from '../components/ui';

type Info = { ready: boolean; claimed?: boolean; user: Session | null; users?: (Session & { disabled: boolean })[]; invites?: { code: string; role: Role; expires: number }[] };
const ROLE: Record<Role, string> = { viewer: 'Viewer, can look', operator: 'Operator, can handle incidents', commander: 'Commander, can approve and invite' };
const say = (e: unknown) => toast.error(e instanceof Error ? e.message : 'That did not work. Try again.');

export default function TeamPage() {
  const session = useApp((s) => s.session); const [info, setInfo] = useState<Info | null>(null); const [err, setErr] = useState('');
  const loadInfo = useCallback(() => call<Info>('auth').then((x) => { setInfo(x); setErr(''); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { loadInfo(); }, [loadInfo, session?.id]);
  const out = async () => { try { await call('auth', { action: 'signout' }); log('Signed out'); endSession(); } catch (e) { say(e); } };
  return (
    <>
      <div className="page-head"><div><h1>Team and alerts</h1><p>Work on one shared incident list, and get landslide alerts on your phone.</p></div>{session && <button className="btn" onClick={out}><LogOut size={16} />Sign out</button>}</div>
      <div className="split">
        <PushPanel ready={!!info?.ready} />
        {session ? <Panel title={session.name} sub={session.email}><p className="lead">{ROLE[session.role]}</p><p className="hint">Incidents, rescue teams and relief camps are shared with your team. Your settings stay in this browser.</p><Password /></Panel>
          : <Panel title={info?.ready && !info.claimed ? 'Set up your team' : 'Team sign-in'} sub={info?.ready && !info.claimed ? 'The first account becomes the commander' : undefined}>{err ? <Empty title="The server did not answer" action={<button className="btn" onClick={loadInfo}>Try again</button>}>{err}</Empty> : !info ? <Loading text="Checking the server" /> : !info.ready ? <Empty title="Team features are off">This copy of the site has no database connected.</Empty> : <SignIn first={!info.claimed} />}</Panel>}
      </div>
      {session?.role === 'commander' && <><SendAlert /><Members info={info} reload={loadInfo} me={session.id} /></>}
    </>
  );
}

function SignIn({ first }: { first: boolean }) {
  const [mode, setMode] = useState<'in' | 'new'>(first ? 'new' : 'in'); const [f, setF] = useState({ name: '', email: '', password: '', code: '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); try { const { user } = await call<{ user: Session }>('auth', { action: mode === 'in' ? 'signin' : 'register', ...f }); setF({ name: '', email: '', password: '', code: '' }); await startSession(user); log('Signed in'); toast.success(`Welcome, ${user.name}`); } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.'); } finally { setBusy(false); } };
  return <div className="stack">{!first && <Tabs label="Sign in or join" value={mode} onChange={(m) => { setMode(m); setErr(''); }} options={[['in', 'Sign in'], ['new', 'Join with a code']]} />}
    <form className="stack" onSubmit={go}>{mode === 'new' && <label>Your name<input className="field" required minLength={2} maxLength={80} autoComplete="name" value={f.name} onChange={set('name')} /></label>}
      <label>Email<input className="field" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></label><label>Password<input className="field" type="password" required minLength={mode === 'new' ? 10 : 1} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} value={f.password} onChange={set('password')} />{mode === 'new' && <small>At least 10 characters. Do not reuse one from another site.</small>}</label>
      {mode === 'new' && <label>{first ? 'Setup code' : 'Invite code'}<input className="field" required autoComplete="off" value={f.code} onChange={set('code')} />{first && <small>In Vercel, open the project, then Settings, Environment Variables, and copy ADMIN_SETUP_CODE.</small>}</label>}
      {err && <p className="error" role="alert">{err}</p>}<button className="btn primary" disabled={busy}>{busy ? 'One moment' : mode === 'in' ? 'Sign in' : first ? 'Create commander account' : 'Join team'}</button></form></div>;
}

function Password() {
  const [open, setOpen] = useState(false); const [a, setA] = useState(''); const [b, setB] = useState('');
  const save = async (e: React.FormEvent) => { e.preventDefault(); try { await call('auth', { action: 'password', current: a, password: b }); setOpen(false); setA(''); setB(''); toast.success('Password changed. Other devices are signed out.'); } catch (x) { say(x); } };
  return <><button className="btn small" onClick={() => setOpen(true)}>Change password</button><Modal open={open} onClose={() => setOpen(false)} title="Change password"><form className="stack" onSubmit={save}><label>Current password<input className="field" type="password" required autoComplete="current-password" value={a} onChange={(e) => setA(e.target.value)} /></label><label>New password<input className="field" type="password" required minLength={10} autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></label><button className="btn primary">Change password</button></form></Modal></>;
}

function PushPanel({ ready }: { ready: boolean }) {
  const regions = ['All', ...new Set(useApp((s) => s.stations).filter((s) => !s.custom).map((s) => s.region))]; const [on, setOn] = useState<boolean | null>(null); const [region, setRegion] = useState('All'); const [busy, setBusy] = useState(false); const [check, setCheck] = useState<{ at?: number; ok?: boolean; note?: string } | null>(null);
  useEffect(() => { currentPush().then((x) => setOn(!!x)).catch(() => setOn(false)); }, []);
  useEffect(() => { if (ready) call<{ at?: number; ok?: boolean; note?: string }>('check').then(setCheck).catch(() => undefined); }, [ready]);
  const flip = async () => { setBusy(true); try { if (on) { await stopPush(); setOn(false); toast.success('Alerts are off on this device'); } else { await startPush(region); setOn(true); toast.success('Alerts are on for this device'); } } catch (e) { say(e); } finally { setBusy(false); } };
  const apple = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  return <Panel title="Landslide alerts" sub="Arrive on this device even when the site is closed">{!pushSupported() ? <Empty title={apple ? 'Add this site to your Home Screen first' : 'This browser cannot receive alerts'}>{apple ? 'In Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.' : 'Chrome, Edge, Firefox and Safari can.'}</Empty> : <div className="stack">
    {!on && <label>Region<select className="field" value={region} onChange={(e) => setRegion(e.target.value)}>{regions.map((r) => <option key={r} value={r}>{r === 'All' ? 'All regions' : r}</option>)}</select></label>}
    <button className={`btn${on ? '' : ' primary'}`} disabled={busy || on === null || !ready} onClick={flip}><BellRing size={16} />{busy ? 'One moment' : on ? 'Turn off alerts here' : 'Turn on alerts'}</button>
    <p className="hint">The server checks all 14 stations about every two hours. It alerts you when a station reaches high risk, or is forecast to. {check?.at ? `Last check: ${new Date(check.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}, ${check.ok ? 'worked' : 'the weather service did not answer'}.` : ''}</p><p className="hint">Alerts can arrive late or not at all. Do not rely on them alone.</p></div>}</Panel>;
}

function SendAlert() {
  const regions = ['All', ...new Set(useApp((s) => s.stations).filter((s) => !s.custom).map((s) => s.region))]; const [f, setF] = useState({ title: '', text: '', region: 'All' }); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false); const [res, setRes] = useState('');
  const send = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { const r = await call<{ subscribers: number; accepted: number }>('push', { action: 'send', ...f }); log(`Alert sent: ${f.title}`); setRes(r.subscribers ? `${r.accepted} of ${r.subscribers} devices: accepted by their push service. That does not confirm that anyone has read it.` : 'Nobody has turned on alerts for this region yet, so nothing was sent.'); setOk(false); } catch (x) { say(x); } finally { setBusy(false); } };
  return <Panel title="Send an alert" sub="Goes to every device that turned on alerts. Your name is added to it."><form className="split tight" onSubmit={send}><div className="stack"><label>Title<input className="field" required minLength={3} maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Landslide watch for Coonoor" /></label><label>Region<select className="field" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>{regions.map((r) => <option key={r} value={r}>{r === 'All' ? 'All regions' : r}</option>)}</select></label></div>
    <div className="stack"><label>Message<textarea className="field" required minLength={10} maxLength={400} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label><label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I have checked this and I am authorised to send it</label><button className="btn primary" disabled={!ok || busy}><Send size={16} />{busy ? 'Sending' : 'Send alert'}</button>{res && <p role="status">{res}</p>}</div></form></Panel>;
}

function Members({ info, reload, me }: { info: Info | null; reload: () => void; me: string }) {
  const [role, setRole] = useState<Role>('operator'); const [code, setCode] = useState('');
  const invite = async () => { try { setCode((await call<{ code: string }>('auth', { action: 'invite', role })).code); reload(); } catch (e) { say(e); } }; const change = async (id: string, p: object) => { try { await call('auth', { action: 'member', id, ...p }); reload(); toast.success('Access changed'); } catch (e) { say(e); } };
  return <Panel title="Members" actions={<><select className="field auto" aria-label="Role for the new member" value={role} onChange={(e) => setRole(e.target.value as Role)}>{(Object.keys(ROLE) as Role[]).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select><button className="btn small" onClick={invite}><UserPlus size={15} />Create invite code</button></>}>
    {code && <div className="notice calm"><div><b className="num">{code}</b><p>Send this code to one person. It works once, for 7 days.</p></div><button className="btn" onClick={() => navigator.clipboard.writeText(code).then(() => toast.success('Code copied'), () => toast.error('Copy it by hand.'))}><Copy size={16} />Copy</button></div>}
    {info?.users ? <div className="scroll-x"><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Access</th></tr></thead><tbody>{info.users.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.id === me ? 'Commander (you)' : <select className="field auto" aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => change(u.id, { role: e.target.value })}>{(Object.keys(ROLE) as Role[]).map((r) => <option key={r} value={r}>{ROLE[r].split(',')[0]}</option>)}</select>}</td><td>{u.id !== me && <button className="btn small" onClick={() => change(u.id, { disabled: !u.disabled })}>{u.disabled ? 'Allow again' : 'Remove access'}</button>}</td></tr>)}</tbody></table></div> : <Loading />}</Panel>;
}
