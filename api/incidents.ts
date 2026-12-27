import { body, json, limit, need, num, route, str } from '../server/http.js';
import { HttpError, read, update } from '../server/store.js';
import type { Camp, Incident, Team } from '../src/lib/types.js';

type Board = { next: number; incidents: Incident[]; teams?: Team[]; camps?: Camp[] };
const EMPTY: Board = { next: 1, incidents: [] };
const TYPES = ['Landslide', 'Flood', 'Cyclone', 'Earthquake', 'Heavy Rainfall', 'Flash Flood', 'Blocked road'];
const FLOW = ['Reported', 'Acknowledged', 'Investigating', 'Response approved', 'Resolved'] as const;
const view = (d: Board) => ({ incidents: d.incidents, teams: d.teams ?? null, camps: d.camps ?? null });

const STEP = 30 * 60e3;
const overdue = (i: Incident) => i.status === 'Reported' && i.escalation < 3 && Date.now() - i.created > STEP * (i.escalation + 1);

export const GET = route(async (req) => {
  await need(req, 'viewer'); const d = await read<Board>('board', EMPTY);
  if (!d.incidents.some(overdue)) return json(view(d));
  // Reports nobody has acknowledged move up a level every 30 minutes, up to level 3.
  return json(view(await update<Board, Board>('board', EMPTY, (x) => { for (const i of x.incidents) while (overdue(i)) { i.escalation++; i.timeline.push({ ts: Date.now(), by: 'System', kind: `Escalated to level ${i.escalation}`, text: `No acknowledgement after ${i.escalation * 30} minutes` }); } return x; })));
});

export const POST = route(async (req) => {
  const b = await body(req, 60000);
  if (b.action === 'report') { // open to everyone, so a citizen can report without an account
    limit(req, 'report', 5, 60 * 60e3);
    const place = str(b.place, 'Place', 120, 2); const description = str(b.description, 'Description', 2000, 10); const reporter = str(b.reporter, 'Name', 80); const type = TYPES.includes(b.type as string) ? (b.type as string) : 'Landslide';
    const severity = num(b.severity, 'Severity', 1, 4) as Incident['severity']; const placed = b.lat != null && b.lon != null; const lat = placed ? num(b.lat, 'Latitude', -90, 90) : undefined; const lon = placed ? num(b.lon, 'Longitude', -180, 180) : undefined;
    const id = await update<Board, string>('board', EMPTY, (d) => {
      const open = d.incidents.filter((i) => i.status === 'Reported').length; if (open >= 200) throw new HttpError(503, 'The report queue is full. Call 112 if anyone is in danger.');
      const nid = `BR-${String(d.next++).padStart(4, '0')}`; const now = Date.now();
      d.incidents.unshift({ id: nid, type, description, reporter, place, lat, lon, stationId: typeof b.stationId === 'string' ? b.stationId.slice(0, 40) : undefined, severity: Math.round(severity) as Incident['severity'], status: 'Reported', escalation: 0, created: now, timeline: [{ ts: now, by: reporter || 'Anonymous', kind: 'Reported', text: description }] });
      if (d.incidents.length > 400) { const k = d.incidents.map((i) => i.status).lastIndexOf('Resolved'); if (k >= 0) d.incidents.splice(k, 1); }
      return nid;
    });
    return json({ id }, 201);
  }

  const me = await need(req, 'operator'); limit(req, 'edit', 120, 60 * 60e3, me.id);
  if (b.action === 'registers') {
    const list = (v: unknown, texts: string[], numbers: string[]) => { if (!Array.isArray(v) || v.length > 100) throw new HttpError(400, 'That list is not valid.'); return v.map((r) => ({ id: str(r?.id, 'ID', 40, 1), sample: r?.sample === true, ...Object.fromEntries(texts.map((k) => [k, str(r?.[k], k, 120)])), ...Object.fromEntries(numbers.map((k) => [k, Math.round(num(r?.[k], k, 0, 1e6))])) })); };
    const d = await update<Board, Board>('board', EMPTY, (x) => { if (b.teams) x.teams = list(b.teams, ['team', 'location', 'status', 'vehicle', 'equipment'], ['personnel']) as unknown as Team[]; if (b.camps) x.camps = list(b.camps, ['name', 'food', 'medical', 'water'], ['capacity', 'occupied']) as unknown as Camp[]; return x; });
    return json(view(d));
  }
  const text = str(b.text ?? '', 'Text', 500);
  if (b.action === 'status' && b.status === 'Response approved' && me.role !== 'commander') throw new HttpError(403, 'Only a commander can approve a response.');
  const d = await update<Board, Board>('board', EMPTY, (x) => {
    const i = x.incidents.find((y) => y.id === b.id); if (!i) throw new HttpError(404, 'That incident was not found.');
    const add = (kind: string, t: string) => { i.timeline.push({ ts: Date.now(), by: me.name, kind, text: t }); if (i.timeline.length > 200) i.timeline.splice(1, 1); };
    if (b.action === 'status') {
      const from = FLOW.indexOf(i.status); const to = FLOW.indexOf(b.status as (typeof FLOW)[number]); const reopen = i.status === 'Resolved' && to === 2;
      if (to < 0 || !(to === from + 1 || (to === 4 && from >= 1 && from < 4) || reopen)) throw new HttpError(409, `This incident is already ${i.status.toLowerCase()}. Refresh and try again.`);
      if (to >= 3 && !text) throw new HttpError(400, 'Give a reason.'); i.status = FLOW[to]; add(FLOW[to], text);
    } else if (b.action === 'note') { if (!text) throw new HttpError(400, 'Write a note first.'); add('Note', text); }
    else if (b.action === 'team') { i.team = text || undefined; add('Assigned', text ? `Assigned to ${text}` : 'Assignment removed'); }
    else if (b.action === 'severity') { i.severity = Math.round(num(b.severity, 'Severity', 1, 4)) as Incident['severity']; add('Severity changed', `Now ${i.severity} of 4`); }
    else if (b.action === 'escalate') { if (i.escalation >= 3) throw new HttpError(409, 'It is already at the top level.'); i.escalation++; add(`Escalated to level ${i.escalation}`, text || 'Raised by hand'); }
    else throw new HttpError(400, 'Unknown action.');
    return x;
  });
  return json(view(d));
});
