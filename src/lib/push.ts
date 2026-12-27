import { call } from './api';
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (k: string) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const worker = async () => { await navigator.serviceWorker.register('/sw.js'); return navigator.serviceWorker.ready; };
export async function currentPush() { if (!pushSupported()) return null; const r = await navigator.serviceWorker.getRegistration(); return (await r?.pushManager.getSubscription()) ?? null; }
export async function startPush(region: string) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser settings.');
  const { key } = await call<{ key: string }>('push'); const reg = await worker(); let sub = await reg.pushManager.getSubscription();
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await call('push', { action: 'subscribe', region, subscription: sub.toJSON() });
}
export async function stopPush() { const sub = await currentPush(); if (!sub) return; await call('push', { action: 'unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe(); }
