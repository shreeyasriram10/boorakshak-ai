import { useEffect, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import Terrain3D, { type Shade } from '../components/Terrain3D';
import { StationDetail } from '../components/StationDetail';
import { Tabs } from '../components/ui';
import { TimeBar } from './MapPage';

export default function Twin() {
  const [shade, setShade] = useState<Shade>('risk'); const [offset, setOffset] = useState(0); const [relief, setRelief] = useState(2.6); const [pick, setPick] = useState<string>(); const [play, setPlay] = useState(false);
  useEffect(() => { if (!play) return; const t = setInterval(() => setOffset((o) => { if (o >= 72) { setPlay(false); return 72; } return o + 3; }), 350); return () => clearInterval(t); }, [play]);
  return (
    <div className={`map-page twin${pick ? ' has-detail' : ''}`}>
      <div className="map-wrap">
        <Terrain3D shade={shade} offsetH={offset} relief={relief} onPick={setPick} selected={pick} />
        <div className="twin-head"><h1>Nilgiris terrain twin</h1><p>Real elevation, coloured by the risk score at every point. Contours every 100 m. Drag to turn, scroll or pinch to zoom.</p></div>
        <div className="twin-tools glass"><Tabs label="Colour the ground by" value={shade} onChange={setShade} options={[['risk', 'Risk'], ['height', 'Height'], ['slope', 'Slope']]} />
          <label className="inline">Relief<input type="range" min={1} max={4} step={0.2} value={relief} onChange={(e) => setRelief(Number(e.target.value))} /><span className="num">{relief.toFixed(1)}×</span></label>
          <button className="btn small" onClick={() => { if (!play && offset >= 72) setOffset(-168); setPlay(!play); }}>{play ? <Pause size={14} /> : <Play size={14} />}{play ? 'Pause' : 'Play the timeline'}</button></div>
        <TimeBar offset={offset} setOffset={(n) => { setPlay(false); setOffset(n); }} />
      </div>
      {pick && <aside className="drawer" aria-label="Station details"><button className="icon-btn drawer-x" onClick={() => setPick(undefined)} aria-label="Close details"><X size={18} /></button><StationDetail id={pick} /></aside>}
    </div>
  );
}
