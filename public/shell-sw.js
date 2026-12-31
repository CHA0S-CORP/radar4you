// Lets the app open without a network. Loaded by alerts-sw.js, because a site can only have one service worker.
// Each release brings its own complete set of files, kept together under its own name. The page itself always comes from the network when there is one,
// so nobody is held on an old version. Radar data, /relay and /push never pass through here.
try { importScripts('files-sw.js'); } catch { /* development: no list, so nothing is kept */ }
const APP = self.RADAR_FILES, ROOT = new URL(self.registration.scope).pathname, /* the app may live in a folder */ SHELL = 'radar4you-app-', SEEN = 'radar4you-seen', WAIT = 5000, MOST = 400;
if (APP) {
  const name = SHELL + APP.v;
  self.addEventListener('install', (e) => e.waitUntil((async () => {
    const c = await caches.open(name), have = async (f) => { // Files with a hash in their name never change, so an earlier release may lend them
      const old = f.startsWith('assets/') && (await caches.match(ROOT + f)); if (old) return c.put(ROOT + f, old);
      const at = f === './' ? ROOT : ROOT + f, r = await fetch(at, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f}: ${r.status}`); await c.put(at, r);
    };
    try { for (let i = 0; i < APP.files.length; i += 6) await Promise.all(APP.files.slice(i, i + 6).map(have)); } catch (x) { await caches.delete(name); throw x; }
  })()));
  self.addEventListener('activate', (e) => e.waitUntil((async () => {
    // The release before stays, for pages that are still open on it
    const mine = (await caches.keys()).filter((k) => k.startsWith(SHELL) && k !== name); await Promise.all(mine.slice(0, -1).map((k) => caches.delete(k)));
    await self.clients.claim();
  })()));
  const page = async (req) => {
    const kept = async () => (await caches.open(name)).match(ROOT); let timer;
    const late = new Promise((ok) => { timer = setTimeout(async () => ok(await kept()), WAIT); }), net = fetch(req);
    try { const r = await Promise.race([net, late]); return r || (await net); } catch (x) { const k = await kept(); if (k) return k; throw x; } finally { clearTimeout(timer); }
  };
  const asset = async (req) => (await caches.match(req)) || fetch(req);
  // Lesson pictures and icons: the newest when there is a network, else the copy from last time
  const seen = async (req, e) => {
    try { const r = await fetch(req); if (r.ok && r.status === 200) { const copy = r.clone(); e.waitUntil(caches.open(SEEN).then(async (c) => { await c.put(req, copy); const k = await c.keys(); for (const old of k.slice(0, Math.max(0, k.length - MOST))) await c.delete(old); }).catch(() => {})); } return r; }
    catch (x) { const k = await caches.match(req); if (k) return k; throw x; }
  };
  self.addEventListener('fetch', (e) => {
    const { request: q } = e, u = new URL(q.url), path = u.pathname.slice(ROOT.length); if (q.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith(ROOT) || q.headers.has('range')) return;
    if (q.mode === 'navigate') { if (path === '' || path === 'index.html') e.respondWith(page(q)); }
    else if (path.startsWith('assets/')) e.respondWith(asset(q));
    else if (/^(learn|nws)\/|^(icon-[\w-]+\.png|manifest\.json)$/.test(path)) e.respondWith(seen(q, e));
  });
}
