import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import vm from 'node:vm';
// @ts-expect-error plain JS module
import { createPush, encrypt, KINDS, newKey, pushAddress, safeLookup, square, touches, vapid, warningsIn } from '../server/push.mjs';
// @ts-expect-error plain JS module
import { cacheFor } from '../server/cache.mjs';
import { rank } from '../src/alerts/decide';
import { PUSH_KINDS, roundPlace } from '../src/alerts/push';
import { newestAt } from '../src/data/hazards';

const un = (s: string) => Buffer.from(s.replace(/\s/g, ''), 'base64url'), MIN = 60000;
/** What a browser does with a message. */
function decrypt(b: Buffer, dh: crypto.ECDH, auth: Buffer) {
  const salt = b.subarray(0, 16), n = b[20], from = b.subarray(21, 21 + n), h = (k: Buffer, s: Buffer, i: Buffer | string, l: number) => Buffer.from(crypto.hkdfSync('sha256', k, s, i, l));
  const ikm = h(dh.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), dh.getPublicKey(), from]), 32), d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(b.subarray(-16));
  const out = Buffer.concat([d.update(b.subarray(21 + n, -16)), d.final()]); return out.subarray(0, out.lastIndexOf(2)).toString();
}

/* ---------- a stand-in for the push services and the warning feed, on this computer only ---------- */
interface Got { url: string; headers: http.IncomingHttpHeaders; body: Buffer }
let hold: Promise<void> | null = null, held = 0;
let fake: http.Server, site: http.Server, base = '', port = 0, dir = '', push: any, got: Got[] = [], polls = 0, answer: (url: string) => number = () => 201, feed: unknown = { features: [] }, feedStatus = 200, logs: string[] = [], visitor = 0;
beforeAll(async () => {
  fake = http.createServer((q, r) => { const parts: Buffer[] = []; q.on('data', (d) => parts.push(d)); q.on('end', async () => {
    if (q.url!.startsWith('/alerts/active')) { polls++; expect(q.headers['user-agent']).toBe('weather-alert-poller/1.0'); r.statusCode = feedStatus; return r.end(typeof feed === 'string' ? feed : JSON.stringify(feed)); }
    got.push({ url: `https://${q.headers.host}${q.url}`, headers: q.headers, body: Buffer.concat(parts) }); if (hold) { held++; await hold; } r.statusCode = answer(q.url!); r.setHeader('location', 'http://127.0.0.1/'); r.end(); }); });
  site = http.createServer((q, r) => void push.handle(q, r)); await Promise.all([fake, site].map((s) => new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))));
  port = (fake.address() as AddressInfo).port; base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});
afterAll(() => { fake.close(); site.close(); });
const KEY = newKey(), SECRETS = /googleapis|mozilla|41\.6|93\.6|fcm/;
const env = () => ({ PUSH_ALERTS: 'on', PUSH_PRIVATE_KEY: KEY, PUSH_CONTACT: 'https://example.org/contact', PUSH_DIR: dir });
const start = async (e: object = env()) => { push = createPush(e, { manual: true, log: (m: string) => logs.push(m), request: (u: URL, o: http.RequestOptions, cb: (r: http.IncomingMessage) => void) => http.request({ ...o, host: '127.0.0.1', port, path: u.pathname + u.search, headers: { ...o.headers, host: u.host }, lookup: undefined, agent: false }, cb) }); await push.ready; };
beforeEach(async () => { dir = join(await fs.mkdtemp(join(tmpdir(), 'r4y-push-')), 'state'); got = []; polls = 0; answer = () => 201; feed = { features: [] }; feedStatus = 200; logs = []; hold = null; held = 0; await start(); });
afterEach(async () => { await push.stop(); await fs.rm(join(dir, '..'), { recursive: true }); expect(logs.join('\n')).not.toMatch(SECRETS); });

const browser = (name = 'one', host = 'fcm.googleapis.com') => { const dh = crypto.createECDH('prime256v1'); dh.generateKeys(); const auth = crypto.randomBytes(16); return { dh, auth, sub: { endpoint: `https://${host}/fcm/send/${name}`, p256dh: dh.getPublicKey('base64url'), auth: auth.toString('base64url') } }; };
const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => { const r = await new Promise<{ status: number; text: string }>((ok, bad) => { const q = http.request(`${base}/push/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': `198.51.100.${++visitor % 250}`, ...headers } }, (r) => { let text = ''; r.on('data', (d) => (text += d)); r.on('end', () => ok({ status: r.statusCode!, text })); }); q.on('error', bad); q.end(typeof body === 'string' ? body : JSON.stringify(body)); }); return { status: r.status, ...JSON.parse(r.text) } as { status: number; error?: string }; };
const PLACE = { lat: 41.6, lon: -93.6, kinds: ['tornado', 'severe'] }, join1 = async (b = browser(), o: object = {}) => { expect(await post('subscribe', { ...b.sub, ...PLACE, ...o })).toMatchObject({ status: 200 }); return b; };
const file = async () => fs.readFile(join(dir, 'push-subscriptions.json'), 'utf8');
const box = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
/** A message as the API sends it. */
const msg = (o: Record<string, any> = {}, q: Record<string, string> = {}, geometry: unknown = box(-94, 41, -93, 42)) => { const now = Date.now(), action = o.action ?? 'NEW', num = o.num ?? '0012'; delete o.action; delete o.num; return { type: 'Feature', geometry, properties: { id: `urn:${Math.random()}`, event: 'Tornado Warning', status: 'Actual', messageType: 'Alert', senderName: 'NWS Des Moines IA', areaDesc: 'Polk', sent: new Date(now - 2 * MIN).toISOString(), onset: new Date(now - 2 * MIN).toISOString(), expires: new Date(now + 30 * MIN).toISOString(), ends: new Date(now + 30 * MIN).toISOString(), description: 'At 340 PM', references: [], parameters: { VTEC: [`/O.${action}.KDMX.TO.W.${num}.261230T2100Z-261230T2200Z/`], ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, [v]])) }, ...o } }; };
const check = async (...features: unknown[]) => { feed = { features }; const n = got.length; await push.tick(); return got.slice(n); };

/* ---------- cryptography ---------- */
test('encrypts exactly as the example in RFC 8291', () => {
  const out = encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: un('DGv6ra1nlYgDCS1FRnbzlw'), key: un('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), pad: 0 });
  expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const b = browser(), [x, y] = ['a', 'b'.repeat(900)].map((t) => encrypt(t, b.sub.p256dh, b.sub.auth)); expect(x.length).toBe(y.length); expect(x.subarray(0, 16).equals(y.subarray(0, 16))).toBe(false); expect(decrypt(x, b.dh, b.auth)).toBe('a'); expect(() => encrypt('x'.repeat(4000), b.sub.p256dh, b.sub.auth)).toThrow();
});
test('signs a VAPID token that verifies, names one push service and lasts under a day', () => {
  const v = vapid(KEY, 'mailto:someone@example.org'), h = v.header('https://fcm.googleapis.com'), [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!, [a, b, sig] = t.split('.'), pub = un(k); expect(k).toBe(v.publicKey); expect(pub).toHaveLength(65);
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  expect(crypto.verify('sha256', Buffer.from(`${a}.${b}`), { key, dsaEncoding: 'ieee-p1363' }, un(sig))).toBe(true); expect(JSON.parse(un(a).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
  const c = JSON.parse(un(b).toString()); expect(c).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'mailto:someone@example.org' }); expect(c.exp - Date.now() / 1000).toBeGreaterThan(3600); expect(c.exp - Date.now() / 1000).toBeLessThan(86400);
  expect(v.header('https://fcm.googleapis.com')).toBe(h); expect(v.header('https://web.push.apple.com')).not.toBe(h); expect(v.topic('e', 'w')).toMatch(/^[\w-]{32}$/); expect(v.topic('e', 'w')).not.toBe(v.topic('f', 'w')); expect(h).not.toContain(KEY);
  for (const bad of [undefined, '', 'nope', Buffer.alloc(32).toString('base64url'), Buffer.alloc(32, 255).toString('base64url')]) expect(() => vapid(bad, 'x')).toThrow(/not a valid key/);
});

/* ---------- off by default ---------- */
test('is off without the setting, a key, a contact and a folder, and never says the key', async () => {
  for (const e of [{}, { ...env(), PUSH_ALERTS: undefined }, { ...env(), PUSH_ALERTS: '1' }, { ...env(), PUSH_PRIVATE_KEY: 'short' }, { ...env(), PUSH_CONTACT: '' }, { ...env(), PUSH_DIR: '' }]) {
    await push.stop(); await start(e); expect(push.on).toBe(false); expect(await (await fetch(`${base}/push/config`)).json()).toEqual({ on: false }); expect(await post('subscribe', { ...browser().sub, ...PLACE })).toMatchObject({ status: 404 }); await push.tick();
  }
  expect(polls + got.length).toBe(0); expect(logs.join()).not.toContain(KEY); expect(logs).toHaveLength(3);
  await push.stop(); await start({ ...env(), PUSH_DIR: '', STATE_DIRECTORY: dir }); const c = await (await fetch(`${base}/push/config`)).text(); expect(JSON.parse(c)).toMatchObject({ on: true, key: vapid(KEY, 'x').publicKey }); expect(c).not.toContain(KEY);
});

/* ---------- security ---------- */
test('only known push services over https are accepted', async () => {
  for (const u of ['https://fcm.googleapis.com/fcm/send/a:b', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a', 'https://wns2-by3p.notify.windows.com/w/?token=a']) expect(pushAddress(u), u).toBe(u);
  const bad = ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://u:p@fcm.googleapis.com/a', 'https://fcm.googleapis.com.evil.test/a', 'https://evil.test/fcm.googleapis.com', 'https://xfcm.googleapis.com/a', 'https://storage.googleapis.com/a', 'https://fcm.googleapis.com./a', 'https://notify.windows.com/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://localhost/a', 'https://fcm.googleapis.com/', 'https://fcm.googleapis.com/a#b', `https://fcm.googleapis.com/${'a'.repeat(1100)}`, 'nope', 5, null];
  for (const u of bad) expect(pushAddress(u), String(u)).toBeNull(); for (const u of bad.slice(0, 11)) expect((await post('subscribe', { ...browser().sub, ...PLACE, endpoint: u })).status, String(u)).toBe(400); expect(got).toHaveLength(0);
});
test('a name that leads to a private address is refused at connection time', async () => { const e = await new Promise<Error | null>((ok) => safeLookup('localhost', {}, (x: Error | null) => ok(x))); expect(e).toBeInstanceOf(Error); });
test('other sites, plain forms, big and broken requests are refused', async () => {
  const b = { ...browser().sub, ...PLACE }, host = base.slice(7);
  expect((await post('subscribe', b, { 'sec-fetch-site': 'cross-site' })).status).toBe(403); expect((await post('subscribe', b, { 'sec-fetch-site': 'same-site' })).status).toBe(403); expect((await post('subscribe', b, { 'content-type': 'text/plain' })).status).toBe(415);
  const bare = (origin?: string) => new Promise<number>((ok, bad) => { const q = http.request(`${base}/push/unsubscribe`, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin && { origin }) } }, (r) => { r.resume(); ok(r.statusCode!); }); q.on('error', bad); q.end(JSON.stringify(b)); });
  expect(await bare()).toBe(403); expect(await bare('https://evil.test')).toBe(403); expect(await bare(`https://${host}`)).toBe(200);
  expect((await post('subscribe', JSON.stringify({ ...b, x: 'x'.repeat(5000) }))).status).toBe(413); for (const x of ['', '{', '[]', 'null', '5']) expect((await post('subscribe', x)).status, x).toBe(400);
  for (const o of [{ lat: 91 }, { lat: '41' }, { lat: undefined }, { lon: 181 }, { lon: null }, { kinds: [] }, { kinds: ['constructor'] }, { kinds: 'tornado' }, { auth: 'AAAA' }, { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url') }]) expect((await post('subscribe', { ...b, ...o })).status, JSON.stringify(o)).toBe(400);
  expect((await fetch(`${base}/push/subscribe`)).status).toBe(405); expect(push.size).toBe(0); expect(got).toHaveLength(0);
});
test('one visitor runs out without affecting another, and the list has a size limit', async () => {
  let last = 0; for (let i = 0; i < 14; i++) last = (await post('unsubscribe', { endpoint: 'https://fcm.googleapis.com/x' }, { 'cf-connecting-ip': `2001:db8:1:2::${i + 1}` })).status; expect(last).toBe(429);
  expect((await post('unsubscribe', {}, { 'cf-connecting-ip': '2001:db8:1:3::1' })).status).toBe(200);
  await push.stop(); await start({ ...env(), PUSH_MAX: '2' }); await join1(browser('a')); await join1(browser('b')); expect(await post('subscribe', { ...browser('c').sub, ...PLACE })).toMatchObject({ status: 503 }); expect(push.size).toBe(2);
});
test('made-up addresses are not stored, because a first message must be accepted', async () => {
  for (const code of [410, 404, 400, 500, 302]) { answer = () => code; expect((await post('subscribe', { ...browser().sub, ...PLACE })).status, String(code)).toBe(502); } expect(push.size).toBe(0); expect(got).toHaveLength(5); await expect(file()).rejects.toThrow();
});

/* ---------- what is stored ---------- */
test('stores only what is needed, in a private file, and deleting removes all of it', async () => {
  const b = await join1(browser(), { lat: 41.58712, lon: -93.62531, name: 'Home', extra: 1 }); expect(JSON.parse(decrypt(got[0].body, b.dh, b.auth))).toEqual({ v: 1, kind: 'hello' });
  expect(JSON.parse(await file())).toEqual({ v: 1, subs: [{ ...b.sub, lat: 41.6, lon: -93.65, kinds: ['tornado', 'severe'], sent: {} }] }); expect((await fs.stat(join(dir, 'push-subscriptions.json'))).mode & 0o777).toBe(0o600); expect((await fs.stat(dir)).mode & 0o777).toBe(0o700);
  await check(msg()); expect(Object.keys(JSON.parse(await file()).subs[0].sent)).toHaveLength(1);
  expect(await post('unsubscribe', { endpoint: b.sub.endpoint })).toMatchObject({ status: 200 }); expect(await file()).toBe('{"v":1,"subs":[]}'); expect(await fs.readdir(dir)).toEqual(['push-subscriptions.json']); expect(await post('unsubscribe', { endpoint: b.sub.endpoint })).toMatchObject({ status: 200 });
  const n = polls; expect(await check(msg())).toHaveLength(0); expect(polls).toBe(n);
});
test('changing the place or kinds sends no new first message', async () => {
  const b = await join1(); await join1(b, { lat: 35, kinds: ['flood'] }); expect(got).toHaveLength(1); expect(JSON.parse(await file()).subs).toMatchObject([{ lat: 35, kinds: ['flood'] }]);
});
test('a replaced address takes over the place and what was sent, and the old one is forgotten', async () => {
  const a = await join1(browser('old')); await check(msg()); const b = browser('new'); expect(await post('subscribe', { ...b.sub, replaces: a.sub.endpoint })).toMatchObject({ status: 200 });
  const { subs } = JSON.parse(await file()); expect(subs).toHaveLength(1); expect(subs[0]).toMatchObject({ endpoint: b.sub.endpoint, lat: 41.6, lon: -93.6 }); expect(await check(msg())).toHaveLength(0); expect((await post('subscribe', { ...browser('x').sub, replaces: 'https://fcm.googleapis.com/unknown' })).status).toBe(400);
});
test('says so when a deletion could not be written, and finishes it on the next try', async () => {
  const b = await join1(); await fs.chmod(dir, 0o500); expect((await post('unsubscribe', { endpoint: b.sub.endpoint })).status).toBe(500); await fs.chmod(dir, 0o700); expect((await post('unsubscribe', { endpoint: b.sub.endpoint })).status).toBe(200); expect(await file()).toBe('{"v":1,"subs":[]}');
});
test('a damaged file is left alone and switches the feature off', async () => {
  await join1(); await push.stop(); await fs.writeFile(join(dir, 'push-subscriptions.json'), '{"v":1,"su'); await start(); expect(push.on).toBe(false); expect(await file()).toBe('{"v":1,"su'); expect(logs.at(-1)).toContain('damaged');
});

/* ---------- which warnings ---------- */
test('sends a covering warning once, across updates and a restart, and again only when it gets worse', async () => {
  const b = await join1(), [p] = await check(msg()); const ends = Date.now() + 30 * MIN;
  expect(p.url).toBe(b.sub.endpoint); expect(p.headers).toMatchObject({ 'content-encoding': 'aes128gcm', urgency: 'high', 'content-length': String(p.body.length) }); expect(p.headers.authorization).toMatch(/^vapid t=/); expect(+p.headers.ttl!).toBeGreaterThan(29 * 60); expect(+p.headers.ttl!).toBeLessThanOrEqual(30 * 60); expect(JSON.stringify(p.headers)).not.toMatch(/KDMX|41\.6/);
  const note = JSON.parse(decrypt(p.body, b.dh, b.auth)); expect(note).toMatchObject({ v: 1, id: 'KDMX.TO.W.0012', kind: 'tornado', title: 'Tornado Warning', office: 'NWS Des Moines IA', more: false, emergency: false }); expect(Math.abs(note.ends - ends)).toBeLessThan(5000); expect(note).not.toHaveProperty('lat');
  const con = { action: 'CON', messageType: 'Update', sent: new Date(Date.now() - MIN).toISOString() }; expect(await check(msg(), msg({ ...con }))).toHaveLength(0); await push.stop(); await start(); expect(push.size).toBe(1); expect(await check(msg({ ...con }))).toHaveLength(0);
  const [worse] = await check(msg({ ...con }, { tornadoDamageThreat: 'CONSIDERABLE', tornadoDetection: 'OBSERVED' })); expect(JSON.parse(decrypt(worse.body, b.dh, b.auth))).toMatchObject({ more: true, tags: ['Tornado observed', 'considerable damage threat'] }); expect(worse.headers.topic).toBe(p.headers.topic);
  expect(await check(msg({ ...con }))).toHaveLength(0); expect(await check(msg({ num: '0013' }))).toHaveLength(1);
});
test('sends nothing for expired, test, cancelled, draft or future warnings, other kinds or other places', async () => {
  await join1(); const past = new Date(Date.now() - MIN).toISOString(), later = new Date(Date.now() - 1000).toISOString();
  for (const m of [msg({ ends: past }), msg({ ends: null, expires: past }), msg({ ends: 'x' }), msg({ sent: 'x' }), msg({ status: 'Test' }), msg({ status: 'Exercise' }), msg({ status: 'Draft' }), msg({ messageType: 'Cancel' }), msg({ messageType: 'Error' }), msg({ action: 'CAN' }), msg({ action: 'EXP' }), msg({ action: 'UPG' }), msg({}, { VTEC: '/T.NEW.KDMX.TO.W.0012.261230T2100Z-261230T2200Z/' }), msg({ headline: '...THIS IS A TEST...' }), msg({ onset: new Date(Date.now() + 10 * MIN).toISOString() }), msg({ event: 'Flash Flood Warning' }), msg({ event: 'Tornado Watch' }), msg({ event: 'Test Message' }), msg({}, {}, box(-90, 41, -89, 42)), msg({}, {}, null), msg({}, {}, { type: 'Polygon', coordinates: 'x' }), msg({}, {}, { type: 'Polygon', coordinates: [[[1, 'a']]] }), null, {}, { properties: null }]) expect(await check(m), JSON.stringify(m)).toHaveLength(0);
  expect(await check(msg(), msg({ action: 'CAN', messageType: 'Cancel', sent: later }))).toHaveLength(0);
  // One product cancels the part over this place and continues the rest, then the other way round
  const cut = { action: 'CAN', messageType: 'Cancel', sent: later }, go = { action: 'CON', messageType: 'Update', sent: later }; expect(await check(msg({ ...cut }), msg({ ...go }, {}, box(-90, 41, -89, 42)))).toHaveLength(0); expect(await check(msg({ ...cut }, {}, box(-90, 41, -89, 42)), msg({ ...go }))).toHaveLength(1);
});
test('a grown warning reaches the places it did not cover before', async () => { await join1(); expect(await check(msg({}, {}, box(-95, 41, -94, 42)))).toHaveLength(0); expect(await check(msg({ action: 'CON' }))).toHaveLength(1); });
test('never misses a warning over the real place because of the rounding', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let over = 0;
  for (let i = 0; i < 20000; i++) {
    const lat = 24 + rnd() * 25, lon = -125 + rnd() * 58, x = lon + (rnd() - 0.5) * 0.3, y = lat + (rnd() - 0.5) * 0.3, ring = [0, 1, 2, 3, 4].map((k) => [x + Math.cos(k * 1.2566) * 0.12, y + Math.sin(k * 1.2566) * (0.01 + rnd() * 0.1)]); ring.push(ring[0]);
    let inside = false; for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) if (ring[a][1] > lat !== ring[b][1] > lat && lon < ((ring[b][0] - ring[a][0]) * (lat - ring[a][1])) / (ring[b][1] - ring[a][1]) + ring[a][0]) inside = !inside;
    if (inside) { over++; const p = roundPlace([lat, lon]); expect(touches([ring], p[0], p[1])).toBe(true); }
  }
  expect(over).toBeGreaterThan(1000); for (const v of [41.58712, -93.62531, 0, -0.024, 89.99, 179.99]) { expect(square(v)).toBe(roundPlace([v, v])[0]); expect(square(square(v))).toBe(square(v)); expect(Math.abs(square(v) - v)).toBeLessThanOrEqual(0.025 + 1e-9); }
  const small = box(-93.61, 41.59, -93.59, 41.61).coordinates; expect(touches(small, 41.6, -93.6)).toBe(true); expect(touches(box(-94, 41, -93.63, 42).coordinates, 41.6, -93.6)).toBe(false); expect(touches([], 41.6, -93.6)).toBe(false);
});
test('agrees with the page on ids and on how serious a warning is', () => {
  const q: Record<string, string>[] = [{}, { tornadoDetection: 'OBSERVED' }, { tornadoDamageThreat: 'CONSIDERABLE' }, { tornadoDamageThreat: 'CATASTROPHIC', tornadoDetection: 'OBSERVED' }, { thunderstormDamageThreat: 'DESTRUCTIVE', maxHailSize: '2.75', maxWindGust: '80 MPH' }], list = q.map((x, i) => msg({ num: `000${i}`, description: i === 2 ? 'THIS IS A PARTICULARLY DANGEROUS SITUATION' : i === 1 ? 'TORNADO EMERGENCY FOR DES MOINES' : 'x' }, x));
  const now = Date.now(), page = newestAt(list as never, now), mine = warningsIn(list, now); expect(mine.map((h: any) => [h.id, h.kind, h.emergency, h.rank, h.begins, h.ends])).toEqual(page.map((h) => [h.id, h.kind, h.emergency, rank(h), h.begins, h.ends])); expect(mine).toHaveLength(5);
  expect(PUSH_KINDS.map((k) => k.id).sort()).toEqual(Object.keys(KINDS).sort());
});

/* ---------- delivery ---------- */
test('addresses that are gone are removed, and other failures are tried again', async () => {
  const a = await join1(browser('a')), b = await join1(browser('b')), c = await join1(browser('c')), d = await join1(browser('d')); let round = 0; answer = (u) => (u.endsWith('/a') ? 410 : u.endsWith('/d') ? 404 : u.endsWith('/b') && !round ? 503 : 201);
  expect(await check(msg())).toHaveLength(4); expect(push.size).toBe(2); expect(await file()).not.toContain(a.sub.endpoint); expect(await file()).not.toContain(d.sub.endpoint); round = 1; expect((await check(msg())).map((g) => g.url)).toEqual([b.sub.endpoint]); expect(await check(msg())).toHaveLength(0); expect(await file()).toContain(c.sub.endpoint);
});
test('a push service that refuses is not asked again every minute', async () => { await join1(); answer = () => 403; expect(await check(msg())).toHaveLength(1); expect(await check(msg())).toHaveLength(0); });
test('one poll serves everyone, none runs without subscribers, and a failing feed sends nothing', async () => {
  await push.tick(); expect(polls).toBe(0); for (const n of ['a', 'b', 'c']) await join1(browser(n)); expect(await check(msg())).toHaveLength(3); expect(polls).toBe(1);
  feedStatus = 503; expect(await check(msg({ num: '0099' }))).toHaveLength(0); feedStatus = 200; feed = '{"features":'; await push.tick(); feed = { features: 'x' }; await push.tick(); expect(got).toHaveLength(6); expect(push.size).toBe(3); expect(logs.filter((l) => l.includes('could not be read'))).toHaveLength(1);
});

/* ---------- things that happen at the same moment ---------- */
/** Holds the next answers of the push service back until the returned function is called. */
const gate = () => { let open!: () => void; held = 0; hold = new Promise((r) => (open = r)); return () => { hold = null; open(); }; }, waiting = async () => { while (!held) await new Promise((r) => setTimeout(r, 5)); };
test('turning off during the first message leaves nothing, also under a replaced address', async () => {
  const b = browser('race'), open = gate(), s = post('subscribe', { ...b.sub, ...PLACE }); await waiting(); expect((await post('unsubscribe', { endpoint: b.sub.endpoint })).status).toBe(200); open(); expect((await s).status).toBe(409); expect(push.size).toBe(0);
  const a = await join1(browser('old')), n = browser('new'), go = gate(), t = post('subscribe', { ...n.sub, replaces: a.sub.endpoint }); await waiting(); expect((await post('unsubscribe', { endpoint: a.sub.endpoint })).status).toBe(200); go(); expect((await t).status).toBe(409); expect(await file()).toBe('{"v":1,"subs":[]}');
});
test('saving other choices while a warning is on its way does not repeat it', async () => {
  const b = await join1(); got = []; feed = { features: [msg()] }; const open = gate(), t = push.tick(); await waiting(); await join1(b, { kinds: ['tornado', 'flood'] }); open(); await t; await push.tick(); expect(got).toHaveLength(1);
});

/* ---------- when something is wrong ---------- */
test('asking again after the list was lost puts the person back', async () => { const b = await join1(); await push.stop(); await fs.rm(join(dir, 'push-subscriptions.json')); await start(); expect(push.size).toBe(0); await join1(b); expect(push.size).toBe(1); await join1(b); expect(got).toHaveLength(2); });
test('the page can hear that there are no fresh warnings, and a stuck feed counts as none', async () => {
  const late = async () => (await (await fetch(`${base}/push/config`)).json()).late; await join1(); await push.tick(); expect(await late()).toBeUndefined(); feedStatus = 503; await push.tick(); expect(await late()).toBeUndefined(); for (let i = 0; i < 30; i++) await push.tick(); expect(await late()).toBeGreaterThan(0); expect(logs.filter((l) => l.includes('could not be read'))).toHaveLength(2);
  feedStatus = 200; feed = { updated: new Date(Date.now() - 5 * MIN).toISOString(), features: [] }; await push.tick(); expect(await late()).toBeUndefined();
  // What is in an old answer is still sent
  got = []; feed = { updated: new Date(Date.now() - 45 * MIN).toISOString(), features: [msg()] }; for (let i = 0; i < 3; i++) await push.tick(); expect(await late()).toBe(45); expect(got).toHaveLength(1);
});
test('switched off by the operator, people can still be deleted and nothing else works', async () => {
  const b = await join1(); await push.stop(); await start({ ...env(), PUSH_ALERTS: undefined }); got = []; polls = 0; feed = { features: [msg()] }; await push.tick(); expect(polls + got.length).toBe(0); expect(await (await fetch(`${base}/push/config`)).json()).toEqual({ on: false });
  expect((await post('subscribe', { ...browser('x').sub, ...PLACE })).status).toBe(404); expect((await post('unsubscribe', { endpoint: b.sub.endpoint })).status).toBe(200); expect(await file()).toBe('{"v":1,"subs":[]}');
});
test('a crowd cannot keep anyone from deleting', async () => {
  const b = await join1(); let last = 0; for (let n = 0; n < 11; n++) for (let i = 0; i < 12; i++) last = (await post('subscribe', {}, { 'cf-connecting-ip': `203.0.113.${n + 1}` })).status; expect(last).toBe(429); expect((await post('unsubscribe', { endpoint: b.sub.endpoint }, { 'cf-connecting-ip': '192.0.2.9' })).status).toBe(200); expect(push.size).toBe(0);
});
test('a kind from a newer release is kept, and an entry that cannot be used is logged', async () => {
  await join1(); await push.stop(); const d = JSON.parse(await file()); d.subs[0].kinds.push('later'); d.subs.push({ endpoint: 'x' }); await fs.writeFile(join(dir, 'push-subscriptions.json'), JSON.stringify(d)); await start(); expect(push.size).toBe(1); expect(logs.at(-1)).toContain('1 stored entries'); await join1(browser('two')); expect(JSON.parse(await file()).subs[0].kinds).toContain('later');
});
test('service workers are never kept by a cache', () => { for (const p of ['/alerts-sw.js', '/push-sw.js', '/', '/index.html']) expect(cacheFor(p), p).toBe('no-cache'); expect(cacheFor('/assets/a.js')).toContain('immutable'); expect(cacheFor('/icon-192.png')).toBeUndefined(); });

/* ---------- the worker ---------- */
test('the worker always shows something, in plain words', async () => {
  const on: Record<string, (e: any) => void> = {}, shown: [string, any][] = [], open: any[] = [], self = { addEventListener: (n: string, f: any) => (on[n] = f), registration: { showNotification: async (t: string, o: any) => { shown.push([t, o]); }, getNotifications: async () => open } };
  vm.runInNewContext(await fs.readFile(new URL('../public/push-sw.js', import.meta.url), 'utf8'), { self }); const fire = async (d: unknown) => { let p: Promise<unknown> | undefined; on.push({ data: { json: () => { if (d === undefined) throw new Error('x'); return d; } }, waitUntil: (x: Promise<unknown>) => (p = x) }); await p; return shown.at(-1)!; };
  const w = { v: 1, id: 'KDMX.TO.W.0012', kind: 'tornado', title: 'Tornado Warning', office: 'NWS Des Moines IA', tags: ['Tornado observed'], emergency: true, more: false, ends: Date.now() + 30 * MIN };
  const [t, o] = await fire(w); expect(t).toMatch(/^EMERGENCY: Tornado Warning for your area, until /); expect(o).toMatchObject({ body: 'National Weather Service Des Moines IA. Tornado observed. It covers your area or is very close. Open for what to do.', tag: 'radar4you push KDMX.TO.W.0012', requireInteraction: true, data: { place: '', link: { hazard: w.id } } });
  expect((await fire({ ...w, more: true, emergency: false }))[0]).toBe('Tornado Warning for your area is now more serious'); open.push({ tag: 'radar4you w|home', data: { link: { hazard: w.id } } }); expect((await fire(w))[1].tag).toBe('radar4you w|home'); open[0].data.link.hazard += '~2'; expect((await fire(w))[1].tag).toBe('radar4you w|home');
  const [lt, lo] = await fire({ ...w, ends: Date.now() - 20 * MIN }); expect(lt).toMatch(/^Tornado Warning for your area was due to end /); expect(lo.body).toContain('Check if the warning is still in effect'); expect(lo.requireInteraction).toBeUndefined();
  for (const d of [undefined, null, 5, {}, { ...w, ends: 'x' }, { ...w, title: 7 }]) expect((await fire(d))[0]).toBe('Weather alert'); expect((await fire({ v: 1, kind: 'hello' }))[0]).toBe('Warning alerts are on'); expect(shown).toHaveLength(12);
});
