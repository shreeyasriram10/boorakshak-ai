import { useEffect, useMemo, useState } from 'react';
import { Copy, MessageSquare, RotateCcw, Send } from 'lucide-react';
import { toast } from 'react-toastify';
import { log, setSettings, useApp } from '../lib/store';
import { BANDS, caine, computeRisk, guzzetti, SOILS, type RiskInput, type Soil } from '../lib/risk';
import { Gauge, Panel, PartBars, Tabs } from '../components/ui';

type Form = { intensity: number; hours: number; soilSaturation: number; slope: number; vegetation: number; temperature: number; soil: Soil };
const START: Form = { intensity: 64, hours: 8, soilSaturation: 67, slope: 28, vegetation: 48, temperature: 24, soil: 'Laterite' };
const FIELDS: { k: Exclude<keyof Form, 'soil'>; label: string; unit: string; max: number; step: number; min?: number }[] = [
  { k: 'intensity', label: 'Rainfall intensity', unit: 'mm/h', max: 120, step: 0.5 }, { k: 'hours', label: 'Rainfall duration', unit: 'h', max: 72, step: 1, min: 1 },
  { k: 'soilSaturation', label: 'Soil moisture', unit: '%', max: 100, step: 1 }, { k: 'slope', label: 'Terrain slope', unit: '°', max: 60, step: 1 },
  { k: 'vegetation', label: 'Vegetation cover', unit: '%', max: 100, step: 1 }, { k: 'temperature', label: 'Temperature', unit: '°C', max: 45, step: 1, min: -10 },
];

export default function RiskLab({ id }: { id?: string }) {
  const stations = useApp((s) => s.stations); const as = useApp((s) => s.assessments); const readings = useApp((s) => s.readings);
  const [f, setF] = useState<Form>(START); const [from, setFrom] = useState('');
  const loadStation = (sid: string) => {
    setFrom(sid); const st = stations.find((x) => x.id === sid); const a = as[sid]; const r = readings[sid]; if (!st || !a || !r) return;
    const sum = r.rain.slice(Math.max(0, a.nowIdx + 1 - a.window), a.nowIdx + 1).reduce((x, y) => x + y, 0);
    setF({ intensity: Math.round((sum / a.window) * 100) / 100, hours: a.window, soilSaturation: Math.round(a.saturation), slope: Math.round(a.slope), vegetation: st.vegetation, temperature: Math.round(r.current.temp), soil: st.soil });
  };
  useEffect(() => { if (id) loadStation(id); }, [id, !!(id && as[id])]); // eslint-disable-line
  const input: RiskInput = { rainMm: f.intensity * f.hours, rainHours: f.hours, soilSaturation: f.soilSaturation, slope: f.slope, soil: f.soil, vegetation: f.vegetation, temperature: f.temperature };
  const res = useMemo(() => computeRisk(input), [f]); // eslint-disable-line
  const place = stations.find((x) => x.id === from)?.name;
  return (
    <>
      <div className="page-head"><div><h1>Risk lab</h1><p>Try conditions and see how each one moves the score. Start from a live station or your own numbers.</p></div>
        <div className="row"><label className="inline">Start from<select value={from} onChange={(e) => (e.target.value ? loadStation(e.target.value) : (setFrom(''), setF(START)))}><option value="">Example storm</option>{stations.filter((s) => as[s.id]).map((s) => <option key={s.id} value={s.id}>{s.name}, live</option>)}</select></label><button className="btn ghost" onClick={() => (from ? loadStation(from) : setF(START))}><RotateCcw size={16} />Reset</button></div></div>
      <div className="split">
        <Panel title="Conditions"><div className="sliders">{FIELDS.map((x) => <label key={x.k}><span>{x.label}<span className="num-in"><input type="number" min={x.min ?? 0} max={x.max} step={x.step} value={f[x.k]} aria-label={`${x.label} in ${x.unit}`} onChange={(e) => setF({ ...f, [x.k]: Math.min(x.max, Math.max(x.min ?? 0, Number(e.target.value) || 0)) })} /><small>{x.unit}</small></span></span>
          <input type="range" tabIndex={-1} aria-hidden="true" min={x.min ?? 0} max={x.max} step={x.step} value={f[x.k]} onChange={(e) => setF({ ...f, [x.k]: Number(e.target.value) })} /></label>)}
          <label><span>Soil type</span><select className="field" value={f.soil} onChange={(e) => setF({ ...f, soil: e.target.value as Soil })}>{Object.keys(SOILS).map((s) => <option key={s}>{s}</option>)}</select></label></div></Panel>
        <Panel title="Result" sub="Updates as you change the conditions"><div className="detail-top"><Gauge score={res.score} size={150} /><div><p className="lead">{BANDS[res.band].action}</p><p>{(f.intensity * f.hours).toFixed(0)} mm in {f.hours} h. {res.rainRatio >= 1 ? 'That is above the Caine threshold, where landslides become likely on steep ground.' : res.aboveMinimum ? 'That is above the lowest rainfall known to start landslides.' : 'That is below the rainfall known to start landslides.'}</p></div></div>
          <PartBars parts={res.parts} />
          <p className="hint">For {f.hours} h, slides have started from {guzzetti(f.hours).toFixed(1)} mm/h (Guzzetti 2008) and are common above {caine(f.hours).toFixed(1)} mm/h (Caine 1980). This is a rule-based index, not a trained model.</p></Panel>
      </div>
      <Warning place={place} band={BANDS[res.band].label} score={res.score} live={!!place} />
    </>
  );
}

function Warning({ place, band, score, live }: { place?: string; band: string; score: number; live: boolean }) {
  const operator = useApp((s) => s.settings.operator); const [tone, setTone] = useState<'watch' | 'warning' | 'evacuate'>('watch'); const [area, setArea] = useState('');
  const [name, setName] = useState(operator); const [ok, setOk] = useState(false); const [custom, setCustom] = useState<string | null>(null);
  const where = area.trim() || place || '[area]';
  const text = custom ?? {
    watch: `LANDSLIDE WATCH for ${where}. Heavy rain may loosen slopes. Avoid steep cuttings and streams, and keep your phone charged. Emergency: 112.`,
    warning: `LANDSLIDE WARNING for ${where}. Risk is ${band.toLowerCase()}. Stay away from slopes, streams and hill roads. Be ready to leave. Emergency: 112.`,
    evacuate: `EVACUATE NOW: ${where}. High landslide danger. Move to higher, stable ground away from slopes and streams. Follow local officials. Emergency: 112.`,
  }[tone];
  useEffect(() => { setCustom(null); setOk(false); }, [tone, area, place]);
  const ready = ok && !!name.trim() && !text.includes('[area]');
  const record = (how: string) => { setSettings({ operator: name.trim() }); log(`Warning text approved for ${where} and ${how}. Delivery is not confirmed by this app`, name.trim()); };
  const copy = async () => { try { await navigator.clipboard.writeText(text); record('copied'); toast.success('Warning copied'); } catch { toast.error('The browser blocked copying. Select the text and copy it by hand.'); } };
  return (
    <Panel title="Emergency warning" sub="Prepare a short message for residents. To send it to phones that turned on alerts, use Team and alerts.">
      <div className="split tight"><div className="stack"><Tabs label="Message type" value={tone} onChange={setTone} options={[['watch', 'Watch'], ['warning', 'Warning'], ['evacuate', 'Evacuate']]} />
        <label>Area<input className="field" value={area} onChange={(e) => setArea(e.target.value)} placeholder={place ?? 'Village, ward or road'} maxLength={80} /></label>
        <label>Message<textarea className="field" value={text} onChange={(e) => { setCustom(e.target.value); setOk(false); }} rows={5} /></label><small className="hint">{text.length} characters, about {Math.max(1, Math.ceil(text.length / 160))} SMS</small></div>
        <div className="stack"><p className="hint">{live ? `Based on the live score of ${score} for ${place}, unless you changed the conditions.` : 'The conditions above are an example, not a live reading.'} Only share a warning you are authorised to give. Official warnings come from the district administration, IMD and GSI.</p>
          <label>Approved by<input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the responsible person" maxLength={80} /></label>
          <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I have checked this message and may share it</label>
          <div className="row wrap"><button className="btn" disabled={!ready} onClick={copy}><Copy size={16} />Copy</button>
            <button className="btn" disabled={!ready} onClick={() => { record('opened in the SMS app'); location.href = `sms:?&body=${encodeURIComponent(text)}`; }}><MessageSquare size={16} />Open in SMS</button>
            <button className="btn" disabled={!ready} onClick={() => { record('opened in WhatsApp'); window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); }}><Send size={16} />Open in WhatsApp</button></div>
          {!ready && <small className="hint">{text.includes('[area]') ? 'Enter an area first.' : 'Add a name and confirm to continue.'}</small>}</div></div>
    </Panel>
  );
}
