import { useEffect, useState } from 'react';
import { EVENTS, runEvent, type Result } from '../lib/backtest';
import { BANDS, bandOf } from '../lib/risk';
import { mm } from '../lib/format';
import { BandBadge, Panel } from '../components/ui';

export default function Record() {
  const [res, setRes] = useState<Record<string, Result | 'failed'>>({}); const [run, setRun] = useState(0);
  useEffect(() => { let on = true; (async () => { for (const e of EVENTS) { if (!on) return; try { const r = await runEvent(e); if (on) setRes((x) => ({ ...x, [e.id]: r })); } catch { if (on) setRes((x) => ({ ...x, [e.id]: 'failed' })); } } })(); return () => { on = false; }; }, [run]);
  const done = EVENTS.map((e) => res[e.id]).filter((r): r is Result => !!r && r !== 'failed'); const caught = done.filter((r) => r.score >= 65).length; const raised = done.filter((r) => r.score >= 40).length; const failed = Object.values(res).includes('failed');
  return (
    <>
      <div className="page-head"><div><h1>Track record</h1><p>What would this score have said on the day of real landslides? Each row runs today’s formula on the weather archive for that year.</p></div>{failed && <button className="btn" onClick={() => { setRes({}); setRun(run + 1); }}>Try again</button>}</div>
      <div className="kpis four"><div><span>Landslides tested</span><strong>{done.length} of {EVENTS.length}</strong></div><div><span>High or extreme that day</span><strong>{caught}</strong></div><div><span>Moderate or above</span><strong>{raised}</strong></div><div><span>High-risk days per year</span><strong>{done.length ? (done.reduce((s, r) => s + r.alarms, 0) / done.length).toFixed(0) : '–'}</strong><small>average, most without a known slide</small></div></div>
      <Panel title="Past landslides"><div className="scroll-x" tabIndex={0} role="region" aria-label="Backtest results"><table className="table"><thead><tr><th>Landslide</th><th>Date</th><th>Score that day</th><th>Most rain in 24 h</th><th>Days that year with a higher score</th><th>High-risk days that year</th></tr></thead><tbody>{EVENTS.map((e) => { const r = res[e.id]; return <tr key={e.id}><td>{e.name}<small>{e.state}</small></td><td>{new Date(`${e.day}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</td>{!r ? <td colSpan={4}>Checking the archive</td> : r === 'failed' ? <td colSpan={4}>The archive did not answer</td> : <><td><BandBadge band={bandOf(r.score)}>{r.score}, {BANDS[bandOf(r.score)].label.toLowerCase()}</BandBadge></td><td>{mm(r.rain24)}</td><td>{r.higher}</td><td>{r.alarms}</td></>}</tr>; })}</tbody></table></div></Panel>
      <Panel title="How to read this"><ul className="ticks"><li>A low number of days with a higher score means the slide day stood out from the rest of that year.</li><li>The archive averages rain over about 10 to 25 km, so it often shows far less rain than fell on the slope itself. Low scores here are real misses for this tool.</li><li>Eight landslides are too few to prove the score works. They were picked because they are well known, and no quiet slopes were tested as a comparison.</li><li>Soil type and 55% vegetation are assumed for every site. The weights were not changed to fit these results.</li><li>One thing was changed after a first run: slope is now the steepest hillside within 2.4 km. Before, it only covered the village itself, and both Wayanad slides were missed because the villages lie on flat ground below steep hills. So these results are partly a fit, not an independent test.</li></ul></Panel>
    </>
  );
}
