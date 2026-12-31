// Shows warnings pushed by the server while the page is closed. Loaded by alerts-sw.js, which also handles the click.
// Browsers require every push to show something, so each path here ends in a notification.
self.addEventListener('push', (e) => {
  let d = null; try { d = e.data.json(); } catch { /* shown as unreadable below */ }
  e.waitUntil((async () => {
    const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : ''), icon = 'icon-192.png', title = text(d?.title, 60), id = text(d?.id, 200);
    if (d?.kind === 'hello') return self.registration.showNotification('Warning alerts are on', { body: 'Official warnings for your area can now reach you when Radar4You is closed. They can be late or fail to arrive, so keep phone emergency alerts on.', tag: 'radar4you push hello', icon, data: { place: '', link: {} } });
    if (!title || !id || !Number.isFinite(d.ends)) return self.registration.showNotification('Weather alert', { body: 'A warning may have been issued for your area. Open Radar4You or weather.gov to check.', tag: 'radar4you push unknown', icon, data: { place: '', link: {} } });
    // The open page may have shown the same warning already. Using its tag replaces that notice instead of adding a second one
    const shown = (await self.registration.getNotifications().catch(() => [])).find((n) => String(n.data?.link?.hazard ?? '').replace(/~\d+$/, '') === id), end = new Date(d.ends), day = end.toDateString() === new Date().toDateString() ? '' : `${end.toLocaleDateString([], { weekday: 'long' })} `;
    const until = `until ${day}${end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, office = text(d.office, 60).replace(/^NWS\b/, 'National Weather Service') || 'National Weather Service', tags = Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === 'string').slice(0, 5).map((t) => t.slice(0, 60)).join(', ') : '';
    const urgent = d.kind === 'tornado' || d.emergency === true, tag = shown?.tag || `radar4you push ${id}`, data = { place: '', link: { hazard: id } };
    // A phone can hold a message back. This never says that it has ended: it may have been made longer, or this clock may be wrong
    if (d.ends <= Date.now()) return self.registration.showNotification(`${title} for your area was due to end ${day || 'at '}${until.slice(6 + day.length)}`, { body: `${office}. This message arrived late. Check if the warning is still in effect.`, tag, renotify: true, icon, data });
    return self.registration.showNotification(`${d.emergency === true ? 'EMERGENCY: ' : ''}${title} ${d.more === true ? 'for your area is now more serious' : `for your area, ${until}`}`, {
      body: `${office}.${d.more === true ? ` In effect ${until}.` : ''}${tags && ` ${tags}.`} It covers your area or is very close. Open for what to do.`, tag, renotify: true, requireInteraction: urgent, vibrate: urgent ? [300, 120, 300, 120, 300] : [200], icon, data,
    });
  })());
});
// The browser can replace its push address. The server moves the subscription over and forgets the old address.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const old = e.oldSubscription, key = old?.options?.applicationServerKey; if (!old || !key) return; // the page puts it right when it is next opened
    const s = (e.newSubscription ?? (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))).toJSON();
    await fetch('push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, replaces: old.endpoint }) });
  })().catch(() => {}));
});
