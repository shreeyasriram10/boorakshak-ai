import * as webpush from 'web-push';
import { read, secrets, update } from './store.js';

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string }; region: string; added: number };
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
/** Only real browser push services, so the server cannot be pointed at other addresses. */
export function pushHost(endpoint: string) { try { const u = new URL(endpoint); return u.protocol === 'https:' && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; } }

/** Sends to every matching phone and browser. "Accepted" means the push service took it, not that a person read it. */
export async function broadcast(msg: { title: string; body: string; url: string; tag: string }, region?: string) {
  const s = await secrets(); const all = await read<Sub[]>('push', [], 0); const list = all.filter((x) => !region || x.region === 'All' || x.region === region);
  const vapidDetails = { subject: 'https://boorakshak-ai-cgcf.vercel.app', publicKey: s.vapidPublic, privateKey: s.vapidPrivate }; let accepted = 0; const gone: string[] = [];
  for (let i = 0; i < list.length; i += 25) await Promise.all(list.slice(i, i + 25).map(async (x) => {
    try { await webpush.sendNotification({ endpoint: x.endpoint, keys: x.keys }, JSON.stringify(msg), { vapidDetails, TTL: 6 * 3600, urgency: 'high', timeout: 8000 }); accepted++; } catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) gone.push(x.endpoint); }
  }));
  if (gone.length) await update<Sub[], void>('push', [], (d) => { for (const g of gone) { const k = d.findIndex((x) => x.endpoint === g); if (k >= 0) d.splice(k, 1); } });
  return { subscribers: list.length, accepted, removed: gone.length, failed: list.length - accepted - gone.length };
}
