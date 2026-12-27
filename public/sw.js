// Shows risk alerts, even when the site is closed.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data.json(); } catch { /* empty message */ }
  e.waitUntil(self.registration.showNotification(m.title || 'BhooRakshak alert', { body: m.body || 'Open the app for details.', tag: m.tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: typeof m.url === 'string' && m.url.startsWith('/') && !m.url.startsWith('//') ? m.url : '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (list) => { const c = list[0]; if (c) { await c.focus(); return c.navigate(url).catch(() => self.clients.openWindow(url)); } return self.clients.openWindow(url); }));
});
