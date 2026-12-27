import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { body, currentUser, json, limit, need, num, route, str } from '../server/http.js';
import { broadcast } from '../server/push.js';
import { HttpError, read, update } from '../server/store.js';

type Sample = { t: number; tilt?: number; shake?: number; rain?: number; soil?: number; battery?: number };
type Device = { id: string; name: string; stationId: string; lat?: number; lon?: number; key: string; tiltLimit: number; added: number; samples: Sample[]; alarmAt?: number };
const MAX = 2; const EVERY = 55 * 60e3; // keeps two devices inside the free storage plan
const digest = (k: string) => createHash('sha256').update(k).digest('base64url');
const show = ({ key: _key, ...d }: Device) => d;

export const GET = route(async (req) => { const u = await currentUser(req); const d = await read<Device[]>('sensors', []); return json({ devices: d.map((x) => (u ? show(x) : { ...show(x), lat: undefined, lon: undefined })), max: MAX, everyMs: EVERY }); });

export const POST = route(async (req) => {
  const b = await body(req, 4000);
  if (b.action === 'add') {
    await need(req, 'operator'); const key = `brk_${randomBytes(24).toString('base64url')}`; const placed = b.lat != null && b.lon != null;
    const dev: Device = { id: randomBytes(5).toString('hex'), name: str(b.name, 'Name', 60, 2), stationId: str(b.stationId, 'Station', 40, 1), lat: placed ? num(b.lat, 'Latitude', -90, 90) : undefined, lon: placed ? num(b.lon, 'Longitude', -180, 180) : undefined, key: digest(key), tiltLimit: num(b.tiltLimit ?? 3, 'Tilt limit', 0.5, 45), added: Date.now(), samples: [] };
    await update<Device[], void>('sensors', [], (d) => { if (d.length >= MAX) throw new HttpError(409, `The free storage plan allows ${MAX} sensors. Remove one first.`); d.push(dev); });
    return json({ device: show(dev), key }, 201);
  }
  if (b.action === 'remove') { await need(req, 'operator'); await update<Device[], void>('sensors', [], (d) => { const k = d.findIndex((x) => x.id === b.id); if (k >= 0) d.splice(k, 1); }); return json({ ok: true }); }

  // A reading from a device. It proves who it is with its own key.
  limit(req, 'reading', 240, 60 * 60e3); const auth = req.headers.get('authorization') ?? ''; const key = Buffer.from(digest(auth.replace(/^Bearer\s+/i, '')));
  const list = await read<Device[]>('sensors', [], 60e3); const dev = list.find((x) => timingSafeEqual(Buffer.from(x.key), key)); if (!dev) throw new HttpError(401, 'The sensor key is wrong.');
  const s: Sample = { t: Date.now() }; const opt = (k: 'tilt' | 'shake' | 'rain' | 'soil' | 'battery', lo: number, hi: number) => { if (b[k] != null) s[k] = Math.round(num(b[k], k, lo, hi) * 100) / 100; }; opt('tilt', 0, 180); opt('shake', 0, 200); opt('rain', 0, 500); opt('soil', 0, 100); opt('battery', 0, 100);
  if (Object.keys(s).length < 2) throw new HttpError(400, 'Send at least one of tilt, shake, rain, soil or battery.');
  const alarm = s.tilt != null && s.tilt >= dev.tiltLimit && Date.now() - (dev.alarmAt ?? 0) > 60 * 60e3; const due = Date.now() - (dev.samples.at(-1)?.t ?? 0) >= EVERY;
  if (!alarm && !due) return json({ stored: false, nextInMs: EVERY - (Date.now() - dev.samples.at(-1)!.t) });
  const first = await update<Device[], boolean>('sensors', [], (d) => { const x = d.find((y) => y.id === dev.id); if (!x) throw new HttpError(404, 'This sensor was removed.'); const fresh = alarm && Date.now() - (x.alarmAt ?? 0) > 60 * 60e3; x.samples.push(s); x.samples = x.samples.slice(-200); if (fresh) x.alarmAt = Date.now(); return fresh; });
  if (first) await broadcast({ title: `Ground sensor moved: ${dev.name}`, body: `Tilt of ${s.tilt}° passed the ${dev.tiltLimit}° limit. Check the site from a safe distance.`, url: '/#/stations', tag: `sensor-${dev.id}` });
  return json({ stored: true, alarm: first });
});
