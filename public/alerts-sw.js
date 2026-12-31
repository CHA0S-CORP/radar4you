importScripts('push-sw.js', 'shell-sw.js');
// Shows alerts, also those the server pushes, and brings the app back when one is clicked. Opening the app without a network is in shell-sw.js.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const link = e.notification.data, open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), w = open.find((c) => c.visibilityState === 'visible') || open[0];
    if (!w) return self.clients.openWindow('./');
    w.postMessage({ radar4youAlert: link });
    try { await w.focus(); } catch { /* the browser may refuse */ }
  })());
});
