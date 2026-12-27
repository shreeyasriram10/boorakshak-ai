import type { AppState } from './store';
import { addReport, getState, who } from './store';
import { dailyBrief, ranked, recommendations } from './assistant';
import { priorityOf } from './assess';
import { BANDS } from './risk';
import { fmtStamp } from './format';

/** Quotes a value, and stops spreadsheet apps from running text as a formula. */
export function csvCell(v: unknown) {
  let t = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

function save(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const stamp = () => new Date(Date.now() + 19800e3).toISOString().slice(0, 16).replace(/[:T]/g, '-');
const saveCsv = (name: string, rows: unknown[][]) => save(`${name}-${stamp()}.csv`, new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
const iso = (t: number) => new Date(t + 19800e3).toISOString().slice(0, 16) + '+05:30';

export function exportSummaryCsv(s = getState()) {
  saveCsv('bhoorakshak-stations', [
    ['Station', 'District', 'Region', 'Latitude', 'Longitude', 'Risk score', 'Band', 'Rain 24 h (mm)', 'Rain 72 h (mm)', 'Soil saturation (%)', 'Slope (deg)', 'Slope source', 'Forecast high 72 h', 'Forecast high at', 'Reading fetched', 'Status'],
    ...ranked(s).map(({ st, a }) => [st.name, st.district, st.region, st.lat, st.lon, a.now.score, BANDS[a.now.band].label, +a.rain24.toFixed(1), +a.rain72.toFixed(1), +a.saturation.toFixed(1), a.slope,
      st.slopeOverride != null ? 'Entered by user' : a.slopeKnown ? 'Elevation model' : 'Assumed', a.peak.score, iso(a.peak.t), iso(a.fetchedAt), a.status]),
  ]);
  addReport('Station summary (CSV)');
}
export function exportHourlyCsv(ids: string[], from: number, to: number, s = getState()) {
  const now = Date.now();
  saveCsv('bhoorakshak-hourly', [['Station', 'Time (IST)', 'Type', 'Rain (mm)', 'Temperature (C)', 'Soil saturation input (m3/m3)', 'Risk score'],
    ...ids.flatMap((id) => {
      const r = s.readings[id]; const a = s.assessments[id]; const st = s.stations.find((x) => x.id === id);
      return r && a && st ? r.t.flatMap((t, i) => (t >= from && t <= to ? [[st.name, iso(t), t > now ? 'Forecast' : 'Past', r.rain[i], r.temp[i], +r.soilWater[i].toFixed(3), a.scores[i]]] : [])) : [];
    })]);
  addReport('Hourly readings (CSV)');
}
export function exportIncidentsCsv(s = getState()) {
  saveCsv('bhoorakshak-incidents', [['ID', 'Type', 'Place', 'Latitude', 'Longitude', 'Severity', 'Status', 'Team', 'Escalation', 'Reported by', 'Reported at', 'Description', 'Timeline'],
    ...s.incidents.map((i) => [i.id, i.type, i.place, i.lat, i.lon, i.severity, i.status, i.team, i.escalation, i.reporter, iso(i.created), i.description, i.timeline.map((t) => `${iso(t.ts)} ${t.by}: ${t.kind} ${t.text}`).join(' | ')])]);
  addReport('Incident register (CSV)');
}
export function exportAuditCsv(s = getState()) {
  saveCsv('bhoorakshak-activity', [['Time', 'Who', 'Action'], ...s.audit.map((a) => [iso(a.ts), a.by, a.action])]);
  addReport('Activity log (CSV)');
}

/** Standard PDF fonts only cover Latin text, so other characters are replaced. */
const latin = (t: string) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7e\u00a0-\u00ff]/g, '?');

export async function exportPdf(s: AppState = getState(), kind = 'Situation report (PDF)') {
  const { jsPDF } = await import('jspdf');
  const d = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = 18; const W = 174; let y = 20;
  const room = (h: number) => { if (y + h > 278) { d.addPage(); y = 20; } };
  const para = (t: string, size = 10, gap = 1.5, indent = 0) => {
    d.setFontSize(size);
    for (const line of d.splitTextToSize(latin(t), W - indent) as string[]) { room(6); d.text(line, L + indent, y); y += size * 0.46; }
    y += gap;
  };
  const head = (t: string) => { y += 4; room(16); d.setFont('helvetica', 'bold'); d.setTextColor(12, 60, 52); para(t, 13, 2); d.setFont('helvetica', 'normal'); d.setTextColor(25, 35, 45); };
  const table = (cols: [string, number][], rows: string[][]) => {
    const draw = (r: string[], bold: boolean) => {
      d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(9);
      const cells = r.map((c, i) => d.splitTextToSize(latin(c), cols[i][1] - 2) as string[]);
      const h = Math.max(...cells.map((c) => c.length)) * 4.2 + 1.8; room(h);
      let x = L; cells.forEach((c, i) => { d.text(c, x, y); x += cols[i][1]; });
      d.setDrawColor(210); d.line(L, y + h - 4.4, L + W, y + h - 4.4); y += h;
    };
    draw(cols.map((c) => c[0]), true); rows.forEach((r) => draw(r, false)); d.setFont('helvetica', 'normal'); y += 2;
  };
  d.setTextColor(12, 60, 52); d.setFont('helvetica', 'bold'); para('BhooRakshak AI situation report', 19, 2);
  d.setFont('helvetica', 'normal'); d.setTextColor(25, 35, 45);
  para(`Prepared ${fmtStamp(Date.now())} IST by ${who()}`, 10, 1);
  para('Decision support only. This is not an official warning. Follow IMD, GSI and the district administration.', 10, 2);
  const b = dailyBrief(s);
  head('Summary'); para(b ? b.text : 'No weather readings were loaded when this report was made.'); b?.bullets.forEach((x) => para(`- ${x}`, 10, 0.5, 3));
  const r = ranked(s);
  if (r.length) {
    head('Stations');
    table([['Station', 34], ['Score', 16], ['Band', 22], ['Rain 24 h', 22], ['Soil', 16], ['Slope', 16], ['Forecast high, 72 h', 48]],
      r.map(({ st, a }) => [st.name, String(a.now.score), BANDS[a.now.band].label, `${a.rain24.toFixed(1)} mm`, `${a.saturation.toFixed(0)}%`, `${a.slope.toFixed(0)}°`, `${a.peak.score} on ${fmtStamp(a.peak.t)}`]));
  }
  head('Unusual readings');
  if (s.anomalies.length) s.anomalies.slice(0, 12).forEach((x) => para(`- ${x.kind === 'forecast' ? 'Forecast: ' : ''}${x.title}. ${x.why}`, 10, 0.8, 3)); else para('None.');
  head('Suggested next steps');
  const rec = recommendations(s); if (rec.length) rec.forEach((x) => para(`- ${x.text}. ${x.why}`, 10, 0.8, 3)); else para('None.');
  head('Open incidents');
  const open = s.incidents.filter((i) => i.status !== 'Resolved');
  if (open.length) table([['ID', 20], ['Type and place', 62], ['Status', 34], ['Priority', 18], ['Reported', 40]], open.map((i) => [i.id, `${i.type}, ${i.place}`, i.status, String(priorityOf(i, s.assessments).value), fmtStamp(i.created)])); else para('None recorded in this browser.');
  head('How the score is made');
  para('A rule-based index from 0 to 99, not a trained model. It compares rain with the Caine (1980) and Guzzetti et al. (2008) landslide thresholds and adds slope, soil wetness, soil type, vegetation and temperature. Weather and soil water: Open-Meteo. Elevation: Copernicus DEM. Earthquakes: USGS. Stations are model points, not physical sensors.');
  const n = d.getNumberOfPages();
  for (let p = 1; p <= n; p++) { d.setPage(p); d.setFontSize(8); d.setTextColor(110); d.text(`BhooRakshak AI, page ${p} of ${n}`, L, 289); }
  d.save(`bhoorakshak-report-${stamp()}.pdf`);
  addReport(kind);
}
