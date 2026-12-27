import { broadcast, pushHost, type Sub } from '../server/push.js';
import { body, json, limit, need, route, str } from '../server/http.js';
import { HttpError, read, secrets, update } from '../server/store.js';

export const GET = route(async () => json({ key: (await secrets()).vapidPublic, subscribers: (await read<Sub[]>('push', [], 300e3)).length }));

export const POST = route(async (req) => {
  const b = await body(req, 6000);
  if (b.action === 'subscribe') {
    limit(req, 'subscribe', 10, 60 * 60e3); const s = b.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
    const endpoint = str(s?.endpoint, 'Subscription', 1000, 10); if (!pushHost(endpoint)) throw new HttpError(400, 'This browser uses a push service that is not supported.');
    const sub: Sub = { endpoint, keys: { p256dh: str(s?.keys?.p256dh, 'Key', 200, 10), auth: str(s?.keys?.auth, 'Key', 100, 5) }, region: str(b.region ?? 'All', 'Region', 40, 1), added: Date.now() };
    await update<Sub[], void>('push', [], (d) => { const k = d.findIndex((x) => x.endpoint === endpoint); if (k >= 0) d[k] = sub; else { if (d.length >= 1000) throw new HttpError(503, 'The alert list is full.'); d.push(sub); } });
    return json({ ok: true }, 201);
  }
  if (b.action === 'unsubscribe') { limit(req, 'subscribe', 10, 60 * 60e3); await update<Sub[], void>('push', [], (d) => { const k = d.findIndex((x) => x.endpoint === b.endpoint); if (k >= 0) d.splice(k, 1); }); return json({ ok: true }); }
  if (b.action === 'send') {
    const me = await need(req, 'commander'); limit(req, 'send', 6, 60 * 60e3, me.id);
    const title = str(b.title, 'Title', 80, 3); const text = str(b.text, 'Message', 400, 10); const region = str(b.region ?? 'All', 'Region', 40, 1);
    const r = await broadcast({ title, body: `${text} Approved by ${me.name}.`, url: '/#/', tag: `manual-${Date.now()}` }, region === 'All' ? undefined : region);
    console.log(`Alert sent by ${me.id}: ${r.accepted} of ${r.subscribers} accepted`); return json(r);
  }
  throw new HttpError(400, 'Unknown action.');
});
