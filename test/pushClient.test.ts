import { beforeEach, expect, test, vi } from 'vitest';
/** A small stand-in for the browser and the server, so the order of steps and the leftovers can be checked. */
const store = new Map<string, string>(), key = new Uint8Array(65).fill(4), KEY64 = Buffer.from(key).toString('base64url');
let keep = false, broken = false, hang = false, late: number | undefined, down = false, serverKey = KEY64;
let permission = 'default', grant = 'granted', sub: any, calls: [string, any][] = [], status: (path: string) => number = () => 200, offer = true, n = 0;
const makeSub = () => { const endpoint = `https://fcm.googleapis.com/s/${++n}`; return { endpoint, options: { applicationServerKey: key.buffer }, toJSON: () => ({ endpoint, keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: async () => { if (keep) throw new Error('no'); sub = null; return true; } }; };
const reg = { pushManager: { getSubscription: async () => { if (broken) throw new Error('storage'); return sub; }, subscribe: async () => (sub = makeSub()) } };
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal('window', { Notification: 1 }); vi.stubGlobal('isSecureContext', true); vi.stubGlobal('PushManager', class {});
vi.stubGlobal('Notification', { get permission() { return permission; }, requestPermission: async () => { permission = grant; } });
vi.stubGlobal('navigator', { serviceWorker: { register: async () => reg, ready: Promise.resolve(reg), getRegistration: async () => reg, addEventListener() {}, startMessages() {} } });
vi.stubGlobal('fetch', async (path: string, o?: RequestInit) => { if (path === '/push/config' && down) throw new Error('offline'); if (path === '/push/config') return offer ? Response.json({ on: true, key: serverKey, late }) : new Response('Not found', { status: 404 }); calls.push([path, JSON.parse(String(o!.body))]); if (hang) return new Promise(() => {}); const s = status(path); return Response.json(s === 200 ? { ok: true } : { error: 'The server said no.' }, { status: s }); });
const { pushLost, pushNow, refreshPush, subscribePush, unsubscribePush } = await import('../src/alerts/push');
beforeEach(() => { store.clear(); permission = 'default'; grant = 'granted'; sub = null; calls = []; status = () => 200; offer = true; keep = broken = hang = down = false; late = undefined; serverKey = KEY64; });
const on = () => subscribePush([41.58712, -93.62531], ['tornado']);

test('nothing is asked or sent until it is turned on, and only the rounded place leaves', async () => {
  expect(pushNow()).toBeNull(); expect(await refreshPush()).toEqual({ state: 'off' }); expect(calls).toHaveLength(0); expect(permission).toBe('default');
  await on(); expect(calls).toEqual([['/push/subscribe', { endpoint: sub.endpoint, p256dh: 'P', auth: 'A', lat: 41.6, lon: -93.65, kinds: ['tornado'] }]]); expect(pushNow()).toEqual({ at: [41.6, -93.65], kinds: ['tornado'] }); expect([...store.values()].join()).not.toMatch(/587|625/);
});
test('refusals leave nothing behind', async () => {
  grant = 'denied'; await expect(on()).rejects.toThrow(/blocked/); permission = 'default'; grant = 'granted'; offer = false; await expect(on()).rejects.toThrow(/does not offer/); expect(calls).toHaveLength(0); offer = true;
  status = (p) => (p.endsWith('/subscribe') ? 502 : 200); await expect(on()).rejects.toThrow('The server said no.'); expect(sub).toBeNull(); expect(calls.at(-1)![0]).toBe('/push/unsubscribe'); expect(store.size).toBe(0);
});
test('turning off deletes on the server, and is tried again when that could not be confirmed', async () => {
  await on(); const old = sub.endpoint; status = () => 500; expect(await unsubscribePush()).toBe(false); expect(sub).toBeNull(); expect(pushNow()).toBeNull(); status = () => 200; calls = []; expect(await refreshPush()).toEqual({ state: 'off' }); expect(calls).toEqual([['/push/unsubscribe', { endpoint: old }]]); expect(store.size).toBe(0);
  await on(); expect(await unsubscribePush()).toBe(true); expect(store.size).toBe(0);
});
test('follows a changed address, and deletes the place when permission is withdrawn', async () => {
  await on(); const old = sub.endpoint; sub = makeSub(); calls = []; expect(await refreshPush()).toMatchObject({ state: 'on' }); expect(calls[0]).toEqual(['/push/subscribe', expect.objectContaining({ endpoint: sub.endpoint, replaces: old, lat: 41.6 })]); calls = []; expect(await refreshPush()).toMatchObject({ state: 'on' }); expect(calls[0][1]).not.toHaveProperty('replaces'); calls = [];
  permission = 'denied'; const now = sub.endpoint; expect(await refreshPush()).toEqual({ state: 'off' }); expect(calls).toEqual([['/push/unsubscribe', { endpoint: now }]]); expect(pushNow()).toBeNull(); expect(pushLost()).toBe(true); expect([...store.values()].join()).not.toMatch(/41|93|fcm/);
  permission = 'granted'; await on(); expect(pushLost()).toBe(false);
});

test('says on only when the server has just confirmed it', async () => {
  await on(); late = 12; calls = []; expect(await refreshPush()).toEqual({ state: 'on', late: 12 }); expect(calls).toEqual([['/push/subscribe', expect.objectContaining({ endpoint: sub.endpoint, lat: 41.6, lon: -93.65, kinds: ['tornado'] })]]);
  offer = false; expect(await refreshPush()).toEqual({ state: 'server' }); offer = true; serverKey = Buffer.alloc(65, 5).toString('base64url'); calls = []; expect(await refreshPush()).toEqual({ state: 'renew' }); expect(calls).toHaveLength(0); serverKey = KEY64;
  status = () => 503; expect(await refreshPush()).toEqual({ state: 'renew' });
  // Nobody could say, which is not the same as broken
  for (const s of [429, 500]) { status = () => s; expect((await refreshPush()).state, String(s)).toBe('unknown'); } status = () => 200; down = true; expect(await refreshPush()).toEqual({ state: 'unknown' }); expect(pushNow()).not.toBeNull();
});
test('a sign-up the page never heard back from is deleted on the next visit', async () => {
  hang = true; void on(); await new Promise((r) => setTimeout(r, 30)); expect(calls).toHaveLength(1); const left = sub.endpoint; hang = false; calls = [];
  vi.resetModules(); const next = await import('../src/alerts/push'); expect(await next.refreshPush()).toEqual({ state: 'off' }); expect(sub).toBeNull(); expect(calls).toEqual([['/push/unsubscribe', { endpoint: left }]]); expect(store.size).toBe(0);
});
test('an address that waits for deletion is not deleted after it is turned on again', async () => {
  const { subscribePush, unsubscribePush, pushNow } = await import('../src/alerts/push'), go = () => subscribePush([41.6, -93.6], ['tornado']);
  await go(); keep = true; status = () => 500; expect(await unsubscribePush()).toBe(false); status = () => 200; calls = []; await go(); expect(calls.map((c) => c[0])).toEqual(['/push/subscribe']); expect(pushNow()).not.toBeNull();
});
test('a failed read of the subscription deletes nothing', async () => {
  const { subscribePush, refreshPush, pushNow } = await import('../src/alerts/push'); await subscribePush([41.6, -93.6], ['tornado']); broken = true; calls = []; expect(await refreshPush()).toEqual({ state: 'unknown' }); expect(calls).toHaveLength(0); expect(pushNow()).not.toBeNull();
});
test('the panel never says on without that answer', async () => {
  const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server'), { subscribePush, pushNow } = await import('../src/alerts/push'), { PushAlerts } = await import('../src/ui/PushAlerts'); await subscribePush([41.6, -93.6], ['tornado']);
  const show = (check: object | null) => renderToStaticMarkup(createElement(PushAlerts, { list: [{ key: 'h', name: 'Home', at: [41.6, -93.6], me: false }], now: pushNow(), check: check as never, changed() {} }));
  expect(show({ state: 'on' })).toContain('<b>On</b> for Home'); expect(show({ state: 'on', late: 12 })).toContain('no fresh warnings for 12 minutes'); for (const c of [null, { state: 'unknown' }, { state: 'renew' }, { state: 'server' }]) { const h = show(c); expect(h).not.toContain('<b>On</b>'); expect(h).toContain('Turn off and delete'); } expect(show({ state: 'renew' })).toContain('<b>Not working</b>');
});
