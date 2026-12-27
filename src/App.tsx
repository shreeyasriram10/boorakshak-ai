import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BarChart3, Bell, Box, FlaskConical, HeartHandshake, History, LayoutDashboard, Lightbulb, Map, Menu, MessageCircle, RadioTower, RefreshCw, Search, ShieldCheck, Siren, Users, X } from 'lucide-react';
import { toast, ToastContainer } from 'react-toastify';
import { endSession, escalateOverdue, getState, onNotice, onServerError, refresh, setState, startSession, sync, useApp } from './lib/store';
import { ago } from './lib/format';
import type { Notice, Session } from './lib/types';
import { call } from './lib/api';
import { Assistant } from './components/Assistant';
import { Emergency, Notices, Palette } from './components/Overlays';
import { Empty, go, Guard, Loading, useNow, useRoute } from './components/ui';
import Overview from './pages/Overview';

const MapPage = lazy(() => import('./pages/MapPage')); const Twin = lazy(() => import('./pages/Twin')); const Guardian = lazy(() => import('./pages/Guardian')); const RiskLab = lazy(() => import('./pages/RiskLab')); const Analytics = lazy(() => import('./pages/Analytics'));
const Insights = lazy(() => import('./pages/Insights')); const Stations = lazy(() => import('./pages/Stations')); const Response = lazy(() => import('./pages/Response')); const TeamPage = lazy(() => import('./pages/Team')); const Record = lazy(() => import('./pages/Record')); const Report = lazy(() => import('./pages/Report')); const System = lazy(() => import('./pages/System'));

const NAV = [['', 'Overview', LayoutDashboard], ['map', 'Risk map', Map], ['twin', 'Terrain twin', Box], ['guardian', 'Guardian control', ShieldCheck], ['insights', 'Insights', Lightbulb], ['analytics', 'Analytics', BarChart3], ['risk', 'Risk lab', FlaskConical], ['record', 'Track record', History], ['stations', 'Stations', RadioTower], ['response', 'Response', HeartHandshake], ['team', 'Team and alerts', Users], ['system', 'System', Activity]] as const;
const PAGES: [string, string][] = NAV.map(([p, l]) => [`#/${p}`, l]);

const Broken = <Empty title="This page could not be shown" action={<button className="btn primary" onClick={() => location.reload()}>Reload</button>}>Your saved records are safe. Reload to try again.</Empty>;

export default function App() {
  const [page = '', a, b] = useRoute(); const now = useNow(); const [menu, setMenu] = useState(false); const [chat, setChat] = useState(false); const [over, setOver] = useState<'' | 'search' | 'notices' | 'sos'>(''); const main = useRef<HTMLElement>(null);
  const unread = useApp((s) => s.notices.filter((n) => !n.read).length); const critical = useApp((s) => s.notices.some((n) => !n.read && n.severity === 'critical')); const feed = useApp((s) => s.feeds.weather); const every = useApp((s) => s.settings.refreshMin); const waiting = useApp((s) => s.incidents.filter((i) => i.status === 'Reported').length);
  const session = useApp((s) => s.session);
  const newest = useApp((s) => Math.max(0, ...Object.values(s.assessments).map((x) => x.fetchedAt)));
  const close = useCallback(() => setOver(''), []); const sos = useCallback(() => setOver('sos'), []); const closeChat = useCallback(() => setChat(false), []);

  useEffect(() => { // alerts that arrive together share one toast
    let batch: Notice[] = []; let t = 0;
    const flush = () => {
      const list = batch; batch = [];
      if (list.length <= 2) { list.forEach((n) => toast(n.title, { type: n.severity === 'critical' ? 'error' : 'warning', onClick: () => go(n.link) })); return; }
      const top = list.find((n) => n.severity === 'critical') ?? list[0];
      toast(`${list.length} new alerts. ${top.title}.`, { type: top.severity === 'critical' ? 'error' : 'warning', onClick: () => setOver('notices') });
    };
    const off = onNotice((n) => { if (n.severity === 'info') return; batch.push(n); clearTimeout(t); t = window.setTimeout(flush, 350); });
    return () => { off(); clearTimeout(t); };
  }, []);
  useEffect(() => { // do not spend the free weather quota again if a reading is still fresh
    if (Date.now() - Math.max(0, ...Object.values(getState().assessments).map((x) => x.fetchedAt)) > 5 * 60e3 || !getState().quakes.length) refresh();
    const f = () => { if (document.visibilityState === 'visible' && Date.now() - Math.max(0, ...Object.values(getState().assessments).map((x) => x.fetchedAt)) > every * 60e3) refresh(); };
    const t = setInterval(f, 60e3); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [every]);
  useEffect(() => { // shared team data: who is signed in, then a check every minute while the page is open
    onServerError((m) => toast.error(m));
    call<{ ready: boolean; user: Session | null }>('auth').then((x) => { setState({ server: x.ready ? 'ready' : 'off' }); if (x.user) startSession(x.user); else if (getState().session) endSession(); }).catch(() => setState({ server: 'off' }));
    const f = () => { if (document.visibilityState === 'visible') sync(); }; const t = setInterval(f, 60e3); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, []);
  useEffect(() => { escalateOverdue(); const t = setInterval(() => { escalateOverdue(); setState({ readings: getState().readings }); }, 5 * 60e3); return () => clearInterval(t); }, []);
  useEffect(() => { // one PDF a day, only if the person turned it on
    if (!newest || !getState().settings.dailyBrief || getState().reports.some((r) => r.kind === 'Daily report (PDF)' && new Date(r.ts).toDateString() === new Date().toDateString())) return;
    import('./lib/reports').then((m) => m.exportPdf(getState(), 'Daily report (PDF)')).catch(() => undefined);
  }, [newest]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOver('search'); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  useEffect(() => { setMenu(false); document.title = `${NAV.find((n) => n[0] === page)?.[1] ?? (page === 'report' ? 'Report an incident' : 'Not found')} | BhooRakshak AI`; scrollTo(0, 0); }, [page]);

  const view = page === '' ? <Overview emergency={sos} /> : page === 'map' ? <MapPage id={a} /> : page === 'twin' ? <Twin /> : page === 'guardian' ? <Guardian id={a} /> : page === 'risk' ? <RiskLab id={a} /> : page === 'analytics' ? <Analytics /> : page === 'insights' ? <Insights /> : page === 'stations' ? <Stations key={b} add={a === 'add'} name={b} /> : page === 'response' ? <Response /> : page === 'report' ? <Report key={a} id={a} /> : page === 'team' ? <TeamPage /> : page === 'record' ? <Record /> : page === 'system' ? <System />
    : <Empty title="That page does not exist" action={<a className="btn primary" href="#/">Go to overview</a>} />;
  return (
    <div className="shell">
      <button className="skip" onClick={() => main.current?.focus()}>Skip to content</button><ToastContainer position="top-right" theme="light" autoClose={5000} />
      {menu && <button className="scrim" aria-label="Close menu" onClick={() => setMenu(false)} />}
      <nav className={`side${menu ? ' open' : ''}`} aria-label="Main"><a className="brand" href="#/"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M3 31c5-1 7-9 11-14s6 1 9-5 5-7 8-7" /><path d="M3 36c7 0 10-9 14-13s7 1 10-4 6-6 10-6" /><path d="M11 36c5-1 8-6 11-8s7 0 9-3 4-4 6-4" /></svg><span><b>BhooRakshak AI</b><small>Landslide early warning</small></span></a>
        <ul>{NAV.map(([p, l, I]) => <li key={p}><a href={`#/${p}`} aria-current={page === p ? 'page' : undefined}><I size={18} aria-hidden="true" />{l}{p === 'guardian' && waiting > 0 && <em aria-label={`${waiting} waiting`}>{waiting}</em>}</a></li>)}</ul><p className="hint">Decision support, not an official warning. Follow IMD, GSI and your district administration.</p></nav>
      <div className="body-col"><header className="top"><button className="icon-btn menu-btn" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={20} /> : <Menu size={20} />}</button><button className="search-btn" onClick={() => setOver('search')}><Search size={16} aria-hidden="true" /><span>Search everything</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
        <button className={`fresh ${feed.state}`} onClick={() => refresh()} disabled={feed.state === 'loading'} title="Refresh readings"><RefreshCw size={15} className={feed.state === 'loading' ? 'spin' : ''} aria-hidden="true" /><span>{feed.state === 'loading' ? 'Updating' : feed.state === 'error' ? 'Update failed' : newest ? `Updated ${ago(newest, now)}` : 'No readings'}</span></button>
        <button className="icon-btn bell" aria-label={`Notifications, ${unread} unread`} onClick={() => setOver('notices')}><Bell size={19} />{unread > 0 && <em className={critical ? 'hot' : ''}>{unread > 99 ? '99+' : unread}</em>}</button><a className="who" href="#/team">{session ? session.name : 'Sign in'}</a><button className="btn danger sos-btn" onClick={sos}><Siren size={17} aria-hidden="true" /><span>Emergency mode</span></button></header>
        <main ref={main} tabIndex={-1} className={`page p-${page || 'home'}`}><Guard key={page} fallback={Broken}><Suspense fallback={<Loading text="Opening page" />}><div className="enter">{view}</div></Suspense></Guard></main>
        <footer className="footer"><p>BhooRakshak AI, developed by Shreeya S. A student project, not a government service.</p><p>Data: <a href="https://open-meteo.com/">Open-Meteo</a>, <a href="https://earthquake.usgs.gov/">USGS</a>, Copernicus DEM, NASA GPM, OpenStreetMap.</p></footer></div>
      {!chat && <button className="ask-btn" onClick={() => setChat(true)}><MessageCircle size={19} aria-hidden="true" /><span>Ask</span></button>}<Assistant open={chat} onClose={closeChat} emergency={sos} />
      <Palette open={over === 'search'} onClose={close} pages={PAGES} emergency={() => setTimeout(sos)} ask={() => setChat(true)} /><Notices open={over === 'notices'} onClose={close} /><Emergency open={over === 'sos'} onClose={close} />
    </div>
  );
}
