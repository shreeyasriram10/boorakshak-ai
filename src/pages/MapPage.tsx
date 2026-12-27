import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, Marker, Polygon, Popup, ScaleControl, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, Search, X } from 'lucide-react';
import { setState, useApp } from '../lib/store';
import { mapLocations, riskZones } from '../data';
import { BANDS, bandOf, BAND_ORDER, type Band } from '../lib/risk';
import { BOUNDS, gridImage, loadTerrain, riskGrid, type Terrain } from '../lib/terrain';
import { searchPlaces, type Place } from '../lib/feeds';
import { fmtStamp } from '../lib/format';
import { StationDetail } from '../components/StationDetail';
import { go, Sample, Tabs } from '../components/ui';

type Base = 'street' | 'satellite' | 'terrain';
const BASES: Record<Base, { url: string; attribution: string; maxNativeZoom: number }> = {
  street: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxNativeZoom: 19 },
  satellite: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxNativeZoom: 17 },
  terrain: { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', attribution: '&copy; OpenStreetMap contributors, SRTM, <a href="https://opentopomap.org">OpenTopoMap</a>', maxNativeZoom: 17 },
};
const LAYERS = { stations: 'Stations', surface: 'Risk surface, Nilgiris', incidents: 'Incidents', quakes: 'Earthquakes, 30 days', rain: 'Satellite rain, yesterday', sample: 'Sample facilities and zones' };
type LayerKey = keyof typeof LAYERS;
const icon = (score: number | null, on: boolean) => L.divIcon({ className: '', iconSize: [38, 38], iconAnchor: [19, 19], html: `<div class="map-pin band-${score == null ? 'none' : bandOf(score)}${on ? ' on' : ''}">${score ?? '–'}</div>` });
const incIcon = L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<div class="map-inc">!</div>' });

function Fly({ to }: { to: { lat: number; lon: number; zoom: number } | null }) {
  const map = useMap();
  useEffect(() => { const ro = new ResizeObserver(() => map.invalidateSize()); ro.observe(map.getContainer()); return () => ro.disconnect(); }, [map]);
  useEffect(() => { if (to) { if (matchMedia('(prefers-reduced-motion: reduce)').matches) map.setView([to.lat, to.lon], to.zoom); else map.flyTo([to.lat, to.lon], to.zoom, { duration: 1.1 }); } }, [to, map]);
  return null;
}

export default function MapPage({ id }: { id?: string }) {
  const stations = useApp((s) => s.stations); const readings = useApp((s) => s.readings); const as = useApp((s) => s.assessments);
  const quakes = useApp((s) => s.quakes); const incidents = useApp((s) => s.incidents);
  const [base, setBase] = useState<Base>('street'); const [on, setOn] = useState<Record<LayerKey, boolean>>({ stations: true, surface: true, incidents: true, quakes: true, rain: false, sample: false });
  const [min, setMin] = useState<Band>('low'); const [offset, setOffset] = useState(0); const [panel, setPanel] = useState(() => innerWidth > 1100);
  const [terrain, setTerrain] = useState<Terrain | null>(null); const [q, setQ] = useState(''); const [places, setPlaces] = useState<Place[] | null>(null); const [searchErr, setSearchErr] = useState('');
  const [place, setPlace] = useState<Place | null>(null); const [fly, setFly] = useState<{ lat: number; lon: number; zoom: number } | null>(null);
  const picked = stations.find((s) => s.id === id);

  useEffect(() => { if (on.surface && !terrain) loadTerrain().then(setTerrain).catch(() => undefined); }, [on.surface, terrain]);
  useEffect(() => { if (picked) { setState({ selected: picked.id }); setFly({ lat: picked.lat, lon: picked.lon, zoom: 11 }); } }, [picked?.id]); // eslint-disable-line
  const surface = useMemo(() => { if (!terrain) return null; const g = riskGrid(terrain, stations, readings, offset); return g && gridImage(g); }, [terrain, stations, readings, offset]);
  const at = Date.now() + offset * 3600e3;
  const pins = useMemo(() => stations.filter((s) => s.enabled).map((s) => { const a = as[s.id]; let score: number | null = null; if (a) { let i = 0; while (i + 1 < a.t.length && a.t[i + 1] <= at) i++; score = a.scores[i]; } return { s, score }; })
    .filter((p) => min === 'low' || (p.score != null && BAND_ORDER.indexOf(bandOf(p.score)) >= BAND_ORDER.indexOf(min))), [stations, as, offset, min]); // eslint-disable-line
  const hits = q.trim() ? stations.filter((s) => `${s.name} ${s.district}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 5) : [];
  const yesterday = new Date(Date.now() - 36 * 3600e3).toISOString().slice(0, 10);
  const find = async (e: React.FormEvent) => {
    e.preventDefault(); if (hits.length) { go(`#/map/${hits[0].id}`); setQ(''); return; }
    if (q.trim().length < 2) return; setSearchErr('');
    try { setPlaces(await searchPlaces(q.trim())); } catch { setPlaces([]); setSearchErr('Place search did not answer. Try again in a moment.'); }
  };
  return (
    <div className={`map-page${picked ? ' has-detail' : ''}`}>
      <h1 className="sr">Risk map</h1>
      <div className="map-wrap">
        <MapContainer center={innerWidth < 760 ? [21, 83] : [20.5, 80]} zoom={innerWidth < 760 ? 4 : 5} minZoom={4} maxZoom={17} className={`map base-${base}`} zoomControl={true}>
          <TileLayer key={base} {...BASES[base]} maxZoom={17} />
          <ScaleControl position="bottomleft" imperial={false} />
          <Fly to={fly} />
          {on.rain && <TileLayer key="gibs" url={`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/${yesterday}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`} maxNativeZoom={6} opacity={0.65} attribution="Rain: NASA GPM IMERG" />}
          {on.surface && surface && <ImageOverlay url={surface} bounds={[[BOUNDS.south, BOUNDS.west], [BOUNDS.north, BOUNDS.east]]} opacity={0.62} />}
          {on.sample && riskZones.map((z) => <Polygon key={z.id} positions={z.path} pathOptions={{ color: z.color, weight: 2, dashArray: '6 6', fillOpacity: 0.08 }}><Tooltip>{z.name}</Tooltip></Polygon>)}
          {on.sample && mapLocations.map((m) => <CircleMarker key={m.id} center={m.position} radius={8} pathOptions={{ color: '#eaf2f1', dashArray: '3 3', fillColor: '#6f8794', fillOpacity: 0.8 }}><Popup><strong>{m.name}</strong><br />{m.type}, {m.status}<br />Sample data, not a verified facility</Popup></CircleMarker>)}
          {on.quakes && quakes.map((k) => <CircleMarker key={k.id} center={[k.lat, k.lon]} radius={3 + (k.mag - 3) * 4} pathOptions={{ color: '#c9a7f5', weight: 1.5, fillOpacity: 0.18 }}><Popup><strong>M{k.mag.toFixed(1)}, {k.place}</strong><br />{fmtStamp(k.time)}, depth {Math.round(k.depth)} km<br /><a href={k.url} target="_blank" rel="noreferrer">USGS event page</a></Popup></CircleMarker>)}
          {on.incidents && incidents.filter((i) => i.lat != null && i.lon != null).map((i) => <Marker key={i.id} position={[i.lat!, i.lon!]} icon={incIcon} title={`${i.id}: ${i.type}`} zIndexOffset={200}><Popup><strong>{i.id}: {i.type}</strong><br />{i.place}, {i.status}<br /><a href={`#/guardian/${i.id}`}>Open incident</a></Popup></Marker>)}
          {on.stations && pins.map(({ s, score }) => <Marker key={s.id} position={[s.lat, s.lon]} icon={icon(score, s.id === id)} title={`${s.name}, risk ${score ?? 'unknown'}`} alt={`${s.name}, risk ${score ?? 'unknown'}`} eventHandlers={{ click: () => go(`#/map/${s.id}`) }} zIndexOffset={score ?? 0}><Tooltip direction="top" offset={[0, -18]}>{s.name}</Tooltip></Marker>)}
          {place && <CircleMarker center={[place.latitude, place.longitude]} radius={9} pathOptions={{ color: '#4d9de0', fillOpacity: 0.5 }}><Popup><strong>{place.name}</strong><br />{place.latitude.toFixed(4)}, {place.longitude.toFixed(4)}<br /><a href={`#/stations/add/${encodeURIComponent(place.name)}`}>Monitor this place</a></Popup></CircleMarker>}
        </MapContainer>
        <form className="map-search glass" onSubmit={find} role="search"><Search size={16} aria-hidden="true" /><input value={q} onChange={(e) => { setQ(e.target.value); setPlaces(null); }} placeholder="Search stations or any place in India" aria-label="Search the map" />{q && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => { setQ(''); setPlaces(null); setPlace(null); }}><X size={15} /></button>}
          {(hits.length > 0 || places) && <ul>{hits.map((s) => <li key={s.id}><button type="button" onClick={() => { go(`#/map/${s.id}`); setQ(''); }}>{s.name}<small>Station, {s.district}</small></button></li>)}
            {places?.map((p) => <li key={p.id}><button type="button" onClick={() => { setPlace(p); setFly({ lat: p.latitude, lon: p.longitude, zoom: 11 }); setPlaces(null); }}>{p.name}<small>{[p.admin2, p.admin1].filter(Boolean).join(', ')}</small></button></li>)}
            {places?.length === 0 && <li className="hint">{searchErr || 'No place found with that name in India.'}</li>}</ul>}</form>
        <button className="btn map-toggle glass" aria-expanded={panel} onClick={() => setPanel(!panel)}><Layers size={16} />Layers</button>
        {panel && <div className="map-layers glass"><Tabs label="Base map" value={base} onChange={setBase} options={[['street', 'Street'], ['satellite', 'Satellite'], ['terrain', 'Terrain']]} />
          {(Object.keys(LAYERS) as LayerKey[]).map((k) => <label key={k} className="check"><input type="checkbox" checked={on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />{LAYERS[k]}{k === 'sample' && <Sample />}</label>)}
          <label className="inline">Show stations from<select value={min} onChange={(e) => setMin(e.target.value as Band)}>{BAND_ORDER.map((b) => <option key={b} value={b}>{b === 'low' ? 'All bands' : `${BANDS[b].label} and up`}</option>)}</select></label>
          <div className="legend col">{BAND_ORDER.map((b, i) => <span key={b}><i style={{ background: BANDS[b].color }} />{BANDS[b].label}, {BANDS[b].min} to {i < 3 ? BANDS[BAND_ORDER[i + 1]].min - 1 : 99}</span>)}</div></div>}
        <TimeBar offset={offset} setOffset={setOffset} />
      </div>
      {picked && <aside className="drawer" aria-label={`Details for ${picked.name}`}><button className="icon-btn drawer-x" onClick={() => go('#/map')} aria-label="Close details"><X size={18} /></button><StationDetail id={picked.id} /></aside>}
    </div>
  );
}

export function TimeBar({ offset, setOffset }: { offset: number; setOffset: (n: number) => void }) {
  return <div className="timebar glass"><label htmlFor="time">{offset === 0 ? 'Now' : fmtStamp(Date.now() + offset * 3600e3)}<small>{offset > 0 ? 'Forecast' : offset < 0 ? 'Past' : 'Latest reading'}</small></label>
    <input id="time" type="range" min={-168} max={72} step={3} value={offset} onChange={(e) => setOffset(Number(e.target.value))} aria-valuetext={offset === 0 ? 'Now' : `${Math.abs(offset)} hours ${offset > 0 ? 'ahead' : 'ago'}`} />
    <button className="btn small ghost" disabled={offset === 0} onClick={() => setOffset(0)}>Now</button></div>;
}
