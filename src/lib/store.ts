import { useSyncExternalStore } from 'react';
import { defaultStations, sampleCamps, sampleTeams } from '../data';
import { assess, findAnomalies } from './assess';
import { BAND_ORDER, type Band } from './risk';
import { fetchQuakes, fetchSlopes, fetchWeather } from './feeds';
import type {
  Anomaly, Assessment, AuditEntry, Camp, FeedName, FeedState, Incident, IncidentStatus, Notice, Quake, Reading, ReportRecord, Settings, Session, Severity, Station, Team,
} from './types';
import { ApiError, call } from './api';

export const WIDGETS = ['brief', 'watchlist', 'outlook', 'incidents', 'weather', 'activity'] as const;

export type AppState = {
  stations: Station[]; readings: Record<string, Reading>; slopes: Record<string, number>;
  assessments: Record<string, Assessment>; anomalies: Anomaly[]; quakes: Quake[];
  feeds: Record<FeedName, FeedState>;
  incidents: Incident[]; notices: Notice[]; teams: Team[]; camps: Camp[];
  audit: AuditEntry[]; reports: ReportRecord[]; settings: Settings;
  bandMemo: Record<string, Band>;
  selected: string; region: string; storageOk: boolean;
  /** Signed-in person. While set, incidents, teams and camps come from the shared database. */
  session: Session | null; server: 'unknown' | 'ready' | 'off'; synced: number;
};

const KEY = 'bhoorakshak.v1.';
/** Slopes were measured differently before, so old saved ones are not reused. */
const nameOf = (k: string) => KEY + (k === 'slopes' ? 'slopes2' : k);
const PERSIST = ['stations', 'readings', 'slopes', 'quakes', 'incidents', 'notices', 'teams', 'camps', 'audit', 'reports', 'settings', 'bandMemo', 'selected', 'region'] as const;

const defaults: AppState = {
  stations: defaultStations, readings: {}, slopes: {}, assessments: {}, anomalies: [], quakes: [],
  feeds: { weather: { state: 'idle' }, elevation: { state: 'idle' }, quakes: { state: 'idle' }, terrain: { state: 'idle' }, history: { state: 'idle' } },
  incidents: [], notices: [], teams: sampleTeams, camps: sampleCamps, audit: [], reports: [],
  settings: {
    operator: '', refreshMin: 15, escalateMin: 15, notifyFrom: 'info', browserAlerts: false, dailyBrief: false, voiceReplies: false,
    widgets: [...WIDGETS], hiddenWidgets: [],
  },
  bandMemo: {}, selected: 'ooty', region: 'All', storageOk: true, session: null, server: 'unknown', synced: 0,
};

const SHARED = ['incidents', 'teams', 'camps'];

function load(): AppState {
  const s = { ...defaults } as AppState;
  for (const k of PERSIST) {
    try {
      const raw = localStorage.getItem(nameOf(k));
      if (raw == null) continue;
      const v = JSON.parse(raw);
      if (Array.isArray(defaults[k]) !== Array.isArray(v) || typeof v !== typeof defaults[k] || v === null) continue;
      (s as Record<string, unknown>)[k] = k === 'settings' ? { ...defaults.settings, ...v } : v;
    } catch { /* unreadable entry: keep the default */ }
  }
  const known = WIDGETS as readonly string[];
  s.settings.widgets = [...s.settings.widgets.filter((w) => known.includes(w)), ...known.filter((w) => !s.settings.widgets.includes(w))];
  return derive(s);
}

function derive(s: AppState): AppState {
  const assessments: Record<string, Assessment> = {};
  for (const st of s.stations) {
    const r = s.readings[st.id];
    if (st.enabled && r) assessments[st.id] = assess(st, r, s.slopes[st.id]);
  }
  return { ...s, assessments, anomalies: findAnomalies(s.stations, s.readings, assessments, s.quakes) };
}

let state = load();
const subs = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  let next = { ...state, ...p };
  if ('stations' in p || 'readings' in p || 'slopes' in p || 'quakes' in p) next = derive(next);
  for (const k of PERSIST) {
    if (!(k in p) || (next.session && SHARED.includes(k))) continue;
    try { localStorage.setItem(nameOf(k), JSON.stringify(next[k])); } catch { next.storageOk = false; }
  }
  state = next;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

// Keep several open tabs in step.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e.key?.startsWith(KEY) || e.newValue == null) return;
    const k = e.key.slice(KEY.length).replace('slopes2', 'slopes') as (typeof PERSIST)[number];
    if (!PERSIST.includes(k) || (state.session && SHARED.includes(k))) return;
    try { state = derive({ ...state, [k]: JSON.parse(e.newValue) }); subs.forEach((f) => f()); } catch { /* ignore */ }
  });
}

const uid = () => Math.random().toString(36).slice(2, 10);
export const who = () => state.session?.name ?? (state.settings.operator.trim() || 'Unnamed operator');
export function log(action: string, by = who()) {
  setState((s) => ({ audit: [{ ts: Date.now(), by, action }, ...s.audit].slice(0, 500) }));
}
export const setSettings = (p: Partial<Settings>) => setState((s) => ({ settings: { ...s.settings, ...p } }));
export const setFeed = (name: FeedName, f: FeedState) => setState((s) => ({ feeds: { ...s.feeds, [name]: { ...s.feeds[name], ...f } } }));

/** Runs a request and records its speed and result for the system page. */
export async function track<T>(name: FeedName, run: () => Promise<T>): Promise<T> {
  const t = performance.now();
  setFeed(name, { state: 'loading' });
  try {
    const v = await run();
    setFeed(name, { state: 'ok', ms: Math.round(performance.now() - t), at: Date.now(), error: undefined });
    return v;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    const text = /timed? ?out|abort/i.test(m) ? 'The service took too long to answer' : /fetch|network/i.test(m) ? 'The service could not be reached' : m;
    setFeed(name, { state: 'error', ms: Math.round(performance.now() - t), error: text });
    throw e;
  }
}

/* ---------- notices ---------- */
const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };
const listeners = new Set<(n: Notice) => void>();
export const onNotice = (f: (n: Notice) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export function notify(n: Omit<Notice, 'ts' | 'read'>) {
  if (state.notices.some((x) => x.id === n.id)) return;
  if (RANK[n.severity] < RANK[state.settings.notifyFrom]) return;
  const notice: Notice = { ...n, ts: Date.now(), read: false };
  setState((s) => ({ notices: [notice, ...s.notices].slice(0, 200) }));
  listeners.forEach((f) => f(notice));
  if (state.settings.browserAlerts && n.severity !== 'info' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try { new Notification(n.title, { body: n.body, tag: n.id }); } catch { /* some phones only allow this from a service worker */ }
  }
}

/* ---------- live data ---------- */
let refreshing: Promise<void> | null = null;
export function refresh(): Promise<void> {
  refreshing ??= (async () => {
    const active = state.stations.filter((s) => s.enabled);
    const missing = active.filter((s) => state.slopes[s.id] == null);
    await Promise.allSettled([
      track('weather', () => fetchWeather(active)).then((r) => setState((s) => ({ readings: { ...s.readings, ...r } }))),
      missing.length
        ? track('elevation', () => fetchSlopes(missing)).then((r) => setState((s) => ({ slopes: { ...s.slopes, ...r } })))
        : Promise.resolve(setFeed('elevation', { state: 'ok', at: state.feeds.elevation.at })),
      track('quakes', fetchQuakes).then((quakes) => setState({ quakes })),
    ]);
    raiseAlerts();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

function raiseAlerts() {
  const day = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
  const memo = { ...state.bandMemo };
  for (const st of state.stations) {
    const a = state.assessments[st.id];
    if (!a || a.status !== 'live') continue;
    const prev = memo[st.id]; const cur = a.now.band;
    if (BAND_ORDER.indexOf(cur) >= 2 && BAND_ORDER.indexOf(cur) > BAND_ORDER.indexOf(prev ?? 'low')) {
      notify({ id: `${st.id}-${cur}-${day}`, severity: cur === 'extreme' ? 'critical' : 'warning', link: `#/map/${st.id}`,
        title: `${st.name} moved to ${cur} risk`, body: `Score ${a.now.score}. ${a.now.parts[0].why}.` });
    } else if (prev && BAND_ORDER.indexOf(prev) >= 2 && BAND_ORDER.indexOf(cur) < BAND_ORDER.indexOf(prev)) {
      notify({ id: `${st.id}-down-${cur}-${day}`, severity: 'info', link: `#/map/${st.id}`,
        title: `${st.name} eased to ${cur} risk`, body: `Score ${a.now.score}, down from ${prev}.` });
    }
    memo[st.id] = cur;
  }
  setState({ bandMemo: memo });
  for (const x of state.anomalies) {
    if (x.id.startsWith('band-')) continue;
    notify({ id: `${x.id}-${x.id.startsWith('quake') ? '' : day}`, severity: x.severity === 'critical' ? 'warning' : x.severity, title: x.title,
      body: (x.kind === 'forecast' ? 'Forecast. ' : '') + x.why, link: x.stationId ? `#/map/${x.stationId}` : '#/insights' });
  }
}

/** Raises unacknowledged incidents after the time set in Settings, up to level 3. */
export function escalateOverdue(now = Date.now()) {
  if (state.session) return; // the server does this for shared incidents
  const limit = state.settings.escalateMin * 60e3;
  for (const i of state.incidents) {
    if (i.status !== 'Reported' || i.escalation >= 3 || now - i.created < limit * (i.escalation + 1)) continue;
    escalate(i.id, 'System', `No acknowledgement after ${state.settings.escalateMin * (i.escalation + 1)} minutes`);
  }
}

/* ---------- incidents ---------- */
export function addIncident(p: Pick<Incident, 'type' | 'description' | 'reporter' | 'place' | 'severity' | 'lat' | 'lon' | 'stationId'>, given?: string) {
  const n = state.incidents.reduce((m, i) => Math.max(m, Number(i.id.slice(3)) || 0), 0) + 1;
  const id = given ?? `BR-${String(n).padStart(4, '0')}`;
  const now = Date.now();
  const inc: Incident = { ...p, id, status: 'Reported', escalation: 0, created: now,
    timeline: [{ ts: now, by: p.reporter || 'Anonymous', kind: 'Reported', text: p.description }] };
  setState((s) => ({ incidents: [inc, ...s.incidents] }));
  log(`Incident ${id} recorded: ${p.type} at ${p.place}`, p.reporter || 'Anonymous');
  notify({ id: `inc-${id}-${uid()}`, severity: p.severity >= 4 ? 'critical' : p.severity === 3 ? 'warning' : 'info', title: `${id}: ${p.type} at ${p.place}`,
    body: 'New incident. It needs to be acknowledged.', link: `#/guardian/${id}` });
  return id;
}
type Board = { incidents: Incident[]; teams: Team[] | null; camps: Camp[] | null };
function takeBoard(b: Board) {
  const known = new Set(state.incidents.map((i) => i.id)); const first = !state.synced;
  setState((s) => ({ incidents: b.incidents, teams: b.teams ?? s.teams, camps: b.camps ?? s.camps, synced: Date.now() }));
  if (!first) for (const i of b.incidents) if (!known.has(i.id)) notify({ id: `team-${i.id}`, severity: i.severity >= 4 ? 'critical' : i.severity === 3 ? 'warning' : 'info', title: `${i.id}: ${i.type} at ${i.place}`, body: 'New report. It needs to be acknowledged.', link: `#/guardian/${i.id}` });
}
export async function sync() {
  if (!state.session) return;
  try { takeBoard(await call<Board>('incidents')); } catch (e) { if (e instanceof ApiError && e.status === 401) endSession(); }
}
export function startSession(session: Session) { setState({ session, synced: 0 }); return sync(); }
export function endSession() { const local = load(); setState({ session: null, synced: 0 }); setState({ incidents: local.incidents, teams: local.teams, camps: local.camps }); }
let failed: (message: string) => void = () => undefined;
export const onServerError = (f: (message: string) => void) => { failed = f; };
/** Sends a change to the shared database. The answer replaces what is on screen. */
async function share(b: Record<string, unknown>, note: string) {
  try { takeBoard(await call<Board>('incidents', b)); log(note); return true; } catch (e) { failed(e instanceof Error ? e.message : 'The change was not saved.'); if (e instanceof ApiError && e.status === 401) endSession(); else sync(); return false; }
}
export const saveRegisters = (note: string) => (state.session ? share({ action: 'registers', teams: state.teams, camps: state.camps }, note) : (log(note), Promise.resolve(true)));

function touch(id: string, kind: string, text: string, patch: Partial<Incident> = {}, by = who()) {
  setState((s) => ({ incidents: s.incidents.map((i) => (i.id === id ? { ...i, ...patch, timeline: [...i.timeline, { ts: Date.now(), by, kind, text }] } : i)) }));
  log(`${id}: ${kind}${text ? `. ${text}` : ''}`, by);
}
export const setStatus = (id: string, status: IncidentStatus, text = '') => (state.session ? share({ action: 'status', id, status, text }, `${id}: ${status}`) : (touch(id, status, text, { status }), Promise.resolve(true)));
export const addNote = (id: string, text: string) => (state.session ? share({ action: 'note', id, text }, `${id}: note added`) : (touch(id, 'Note', text), Promise.resolve(true)));
export const assignTeam = (id: string, team: string) => state.session ? void share({ action: 'team', id, text: team }, `${id}: team changed`) : touch(id, 'Assigned', team ? `Assigned to ${team}` : 'Assignment removed', { team: team || undefined });
export const setSeverity = (id: string, severity: Incident['severity']) => state.session ? void share({ action: 'severity', id, severity }, `${id}: severity changed`) : touch(id, 'Severity changed', `Now ${severity} of 4`, { severity });
export function escalate(id: string, by = who(), text = 'Raised by hand') {
  const i = state.incidents.find((x) => x.id === id);
  if (!i || i.escalation >= 3) return;
  if (state.session) { void share({ action: 'escalate', id, text }, `${id}: escalated`); return; }
  touch(id, `Escalated to level ${i.escalation + 1}`, text, { escalation: i.escalation + 1 }, by);
  notify({ id: `esc-${id}-${i.escalation + 1}-${i.created}`, severity: 'critical', title: `${id} escalated to level ${i.escalation + 1}`, body: `${i.type} at ${i.place}. ${text}.`, link: `#/guardian/${id}` });
}
export const addReport = (kind: string) => {
  setState((s) => ({ reports: [{ id: uid(), ts: Date.now(), kind, by: who() }, ...s.reports].slice(0, 100) }));
  log(`Report created: ${kind}`);
};
type NewIncident = Parameters<typeof addIncident>[0];
/** Sends a report to the shared team, and keeps a copy here for people who are not signed in. */
export async function submitReport(p: NewIncident): Promise<{ id: string; shared: boolean }> {
  try {
    const { id } = await call<{ id: string }>('incidents', { action: 'report', ...p });
    if (state.session) await sync(); else if (!state.incidents.some((i) => i.id === id)) addIncident(p, id); else addIncident(p);
    return { id, shared: true };
  } catch (e) {
    if (state.session || (e instanceof ApiError && e.status === 429)) throw e;
    return { id: addIncident(p), shared: false };
  }
}
export { uid };
