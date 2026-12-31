// Tells people about official National Weather Service warnings when the page is closed, through their browser's own push service.
// Off unless PUSH_ALERTS=on. Best effort only: any link in the chain can be late or fail, so nobody may rely on it for safety.
//
//   PUSH_ALERTS=on            switches it on
//   PUSH_PRIVATE_KEY=...      from `node server/push.mjs keys`. Never commit it. The public key is worked out from it
//   PUSH_CONTACT=mailto:...   how push services can reach whoever runs this server (https: also works). They see it; nobody else does
//   PUSH_DIR=/some/folder     where the list is kept. Under systemd, StateDirectory= sets this by itself
//   PUSH_MAX=1000             how many people at most
//
// To switch it off again, take away PUSH_ALERTS and leave the rest. Nothing is sent and nobody can sign up, but people can still delete
// what is stored about them. Once nobody should need that, delete push-subscriptions.json in the folder by hand.
//
// What is kept for each person: the push address and its two keys, a map square of 0.05 degrees, the chosen kinds, and which
// current warnings were already sent. No name, exact place, network address or time. Nothing about a person is ever logged.
//
// Why a square: a rounded point could fall outside a warning that covers the real place. So the whole square is tested. Any warning
// that touches it is sent, which can never lose one because of rounding, and can add one that stops up to about 7 km (4 miles) short.
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs/promises';
import https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isPublic } from './relay.mjs';

const MIN = 60000, HOUR = 60 * MIN, b64 = (b) => Buffer.from(b).toString('base64url');
/** Exactly n bytes of base64url, or null. */
const bytes = (s, n) => { if (typeof s !== 'string' || !/^[\w-]{1,200}={0,2}$/.test(s)) return null; const b = Buffer.from(s, 'base64url'); return b.length === n ? b : null; };
const plain = (s, max) => String(s ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, max);

/* ---------- encryption, RFC 8291 with the aes128gcm coding of RFC 8188 ---------- */
const PAD = 1024;
/** `fixed` is for the test against the RFC. Padding hides the length, which would hint at the kind of warning. */
export function encrypt(text, p256dh, auth, fixed = {}) {
  const ua = Buffer.from(p256dh, 'base64url'), dh = crypto.createECDH('prime256v1'), salt = fixed.salt ?? crypto.randomBytes(16);
  if (fixed.key) dh.setPrivateKey(fixed.key); else dh.generateKeys();
  const from = dh.getPublicKey(), hkdf = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(dh.computeSecret(ua), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), ua, from]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.from(text), pad = Buffer.alloc(Math.max(0, (fixed.pad ?? PAD) - body.length)), size = Buffer.alloc(4); size.writeUInt32BE(4096);
  if (body.length + pad.length > 3993) throw new Error('That message is too long to push.');
  return Buffer.concat([salt, size, Buffer.from([from.length]), from, c.update(Buffer.concat([body, Buffer.from([2]), pad])), c.final(), c.getAuthTag()]);
}
/** Is this a real point on the curve? Anything else would make every later message fail. */
const onCurve = (p) => { try { const d = crypto.createECDH('prime256v1'); d.generateKeys(); d.computeSecret(p); return p[0] === 4; } catch { return false; } };

/* ---------- who is sending, RFC 8292 ---------- */
export function newKey() { const d = crypto.createECDH('prime256v1'); d.generateKeys(); const k = Buffer.alloc(32); d.getPrivateKey().copy(k, 32 - d.getPrivateKey().length); return b64(k); }
export function vapid(privateKey, contact) {
  const d = bytes(privateKey, 32), dh = crypto.createECDH('prime256v1'); if (!d) throw new Error('PUSH_PRIVATE_KEY is not a valid key. Make one with: node server/push.mjs keys');
  try { dh.setPrivateKey(d); } catch { throw new Error('PUSH_PRIVATE_KEY is not a valid key. Make one with: node server/push.mjs keys'); }
  const pub = dh.getPublicKey(), key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(d), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } }), made = new Map();
  return {
    publicKey: b64(pub),
    /** Names this server to one push service for up to 12 hours. */
    header(origin, now = Date.now()) {
      let t = made.get(origin);
      if (!t || t.until < now + HOUR || t.until > now + 12 * HOUR) {
        const until = now + 12 * HOUR, head = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: origin, exp: Math.floor(until / 1000), sub: contact }))}`;
        t = { until, jwt: `${head}.${b64(crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}` }; if (made.size > 50) made.clear(); made.set(origin, t);
      }
      return `vapid t=${t.jwt}, k=${b64(pub)}`;
    },
    /** Lets a push service replace an undelivered message with a newer one. Keyed, so it cannot be matched to a warning, which would tell where someone is. */
    topic: (endpoint, id) => b64(crypto.createHmac('sha256', d).update(`topic\0${endpoint}\0${id}`).digest()).slice(0, 32),
  };
}

/* ---------- where messages may be sent ---------- */
// Only the push services browsers use. An address from a stranger must never make this server call anything else.
const HOSTS = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/;
/** The address in its normal form, or null when it is not a known push service. */
export function pushAddress(s) {
  if (typeof s !== 'string' || s.length > 1024) return null; let u; try { u = new URL(s); } catch { return null; }
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash && u.pathname.length > 1 && HOSTS.test(u.hostname) ? u.href : null;
}
/** Checking inside lookup pins the connection to the address that was checked, as the relay does. */
export const safeLookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (e, list) => {
  if (e) return cb(e); const ok = list.filter((x) => isPublic(x.address)); if (!ok.length) return cb(new Error('Only public internet addresses are allowed.'));
  opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
});
/** One request, no redirects. Resolves with the status, or rejects with an error that names no address. */
function ask(request, url, { method = 'GET', headers, body, max = 0, timeout = 10000 }) {
  return new Promise((ok, bad) => {
    const fail = () => { clearTimeout(late); bad(new Error('no answer')); }, req = request(url, { method, headers, lookup: safeLookup }, (r) => {
      const parts = []; let n = 0; r.on('error', fail); r.on('close', fail);
      r.on('data', (d) => { if (!max) return; n += d.length; if (n > max) req.destroy(); else parts.push(d); });
      r.on('end', () => { clearTimeout(late); ok({ status: r.statusCode, after: Number(r.headers['retry-after']) || 0, body: Buffer.concat(parts) }); });
    }), late = setTimeout(() => req.destroy(), timeout);
    req.on('error', fail); req.on('close', fail); req.end(body);
  });
}

/* ---------- warnings ---------- */
export const KINDS = { tornado: ['Tornado Warning', 'Extreme Wind Warning'], severe: ['Severe Thunderstorm Warning'], flood: ['Flash Flood Warning'], snow: ['Snow Squall Warning'], dust: ['Dust Storm Warning'], marine: ['Special Marine Warning'] };
const KIND = new Map(Object.entries(KINDS).flatMap(([k, names]) => names.map((n) => [n, k])));
const FEED = `https://api.weather.gov/alerts/active?status=actual&event=${encodeURIComponent([...KIND.keys()].join(','))}`;
const EMERGENCY = /\b(?:TORNADO|FLASH FLOOD) EMERGENCY\b(?!\s+(?:HAS|HAVE|IS|WAS)\s+(?:BEEN\s+)?(?:CANCEL|EXPIRED|NO LONGER|DOWNGRADED|ALLOWED))/i;
const isRing = (r) => Array.isArray(r) && r.length > 3 && r.length < 5000 && r.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
const ringsOf = (g) => { const r = g?.type === 'Polygon' ? g.coordinates : g?.type === 'MultiPolygon' && Array.isArray(g.coordinates) ? g.coordinates.flat() : []; return Array.isArray(r) && r.every(isRing) ? r : []; };
/**
 * Warnings in force, from the feed's messages. The same rules and ids as src/data/hazards.ts and src/alerts/decide.ts (a test compares
 * them): a warning keeps its id through updates, only its newest product counts, and one product can cancel part and continue the rest.
 */
export function warningsIn(features, now) {
  const all = [], newest = new Map();
  for (const f of features) {
    const p = f?.properties, kind = KIND.get(p?.event); if (!kind || p.status !== 'Actual') continue;
    const q = p.parameters ?? {}, one = (k) => String(q[k]?.[0] ?? ''), v = one('VTEC').split('.'), text = String(p.description ?? ''), sent = Date.parse(p.sent), ends = Date.parse(p.ends ?? p.expires);
    // Codes other than O are tests and experiments
    if (!Number.isFinite(sent) || !Number.isFinite(ends) || (v.length > 5 && !v[0].endsWith('/O')) || /\bTHIS IS A TEST\b|\bTEST (?:MESSAGE|WARNING)\b/i.test(`${p.headline ?? ''} ${text}`)) continue;
    const refs = (Array.isArray(p.references) ? p.references : []).filter((r) => Number.isFinite(Date.parse(r?.sent))).sort((a, b) => Date.parse(a.sent) - Date.parse(b.sent)), id = plain(v.length > 5 ? v.slice(2, 6).join('.') : refs[0]?.identifier ?? p.id, 200); if (!id) continue;
    const threat = one('tornadoDamageThreat') || one('flashFloodDamageThreat') || one('thunderstormDamageThreat'), seen = one('tornadoDetection'), hail = Number(/\d*\.?\d+/.exec(one('maxHailSize'))?.[0] ?? 0), wind = one('maxWindGust'), pds = /PARTICULARLY DANGEROUS SITUATION/i.test(text), emergency = /CATASTROPHIC/i.test(threat) || EMERGENCY.test(text);
    const tags = [pds && 'Particularly dangerous situation', seen && `Tornado ${seen.toLowerCase()}`, one('waterspoutDetection') && `Waterspout ${one('waterspoutDetection').toLowerCase()}`, threat && `${threat.toLowerCase()} damage threat`, hail > 0 && `Hail up to ${hail} in`, /\d/.test(wind) && !/^0+\D/.test(wind) && `Wind ${wind.replace(/MPH/, 'mph').replace(/^Up/, 'up').replace(/KTS?$/i, 'knots')}`].filter(Boolean).map((t) => plain(t, 60));
    newest.set(id, Math.max(sent, newest.get(id) ?? -Infinity));
    all.push({ id, kind, title: p.event, office: plain(p.senderName, 60), sent, ends, begins: Math.min(Date.parse(p.onset ?? p.effective ?? p.sent) || sent, ...refs.map((r) => Date.parse(r.sent))), rings: ringsOf(f.geometry), tags, emergency, over: p.messageType !== 'Alert' && p.messageType !== 'Update' || /^(CAN|UPG|EXP)$/.test(v[1] ?? ''),
      rank: (emergency ? 8 : 0) + (/catastrophic/i.test(threat) ? 4 : 0) + (/destructive|considerable/i.test(threat) || pds ? 2 : 0) + (/observed/i.test(`${seen} ${one('waterspoutDetection')}`) ? 1 : 0) });
  }
  return all.filter((h) => h.sent === newest.get(h.id) && !h.over && h.ends > now && h.begins <= now + MIN);
}
const STEP = 20; // squares per degree
/** The middle of the map square a place is in. */
export const square = (x) => Math.round(x * STEP) / STEP;
/** Does a warning touch the square around this point? */
export function touches(rings, lat, lon) {
  const h = 0.5 / STEP + 1e-9, w = lon - h, e = lon + h, s = lat - h, n = lat + h; let inside = false;
  for (const r of rings) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
    const [x, y] = r[b], dx = r[a][0] - x, dy = r[a][1] - y; let lo = 0, hi = 1;
    for (const [d, q] of [[-dx, x - w], [dx, e - x], [-dy, y - s], [dy, n - y]]) { if (!d) { if (q < 0) { lo = 2; break; } } else if (d < 0) lo = Math.max(lo, q / d); else hi = Math.min(hi, q / d); }
    if (lo <= hi) return true;
    if (r[a][1] > lat !== y > lat && lon < (-dx * (lat - r[a][1])) / -dy + r[a][0]) inside = !inside;
  }
  return inside;
}

/* ---------- the list, in one file only this user can read ---------- */
const NAME = 'push-subscriptions.json';
// A kind this release does not know came from a newer one. It is kept and matches nothing, so going back a release loses nobody
const goodSub = (s) => s && pushAddress(s.endpoint) === s.endpoint && bytes(s.p256dh, 65) && bytes(s.auth, 16) && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Array.isArray(s.kinds) && s.kinds.every((k) => typeof k === 'string') && s.sent && typeof s.sent === 'object';
async function openList(dir) {
  let skipped = 0; const file = join(dir, NAME), subs = new Map(); await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  for (const f of await fs.readdir(dir)) if (f.startsWith(`${NAME}.`) && f.endsWith('.tmp')) await fs.unlink(join(dir, f)); // left by a crash
  let text; try { text = await fs.readFile(file, 'utf8'); await fs.chmod(file, 0o600); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  // A damaged file is left alone for a person to look at. Starting empty would overwrite it
  if (text !== undefined) { let d; try { d = JSON.parse(text); } catch { throw new Error('The subscription file is damaged.'); } if (d?.v !== 1 || !Array.isArray(d.subs)) throw new Error('The subscription file is damaged.'); for (const s of d.subs) if (goodSub(s)) subs.set(s.endpoint, s); else skipped++; }
  let rev = 0, saved = 0, queue = Promise.resolve();
  const write = async () => {
    if (saved === rev) return; const now = rev, tmp = join(dir, `${NAME}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    try { const h = await fs.open(tmp, 'wx', 0o600); try { await h.writeFile(JSON.stringify({ v: 1, subs: [...subs.values()] })); await h.sync(); } finally { await h.close(); } await fs.rename(tmp, file); saved = now; }
    catch (e) { await fs.unlink(tmp).catch(() => {}); throw e; }
    // Without this a power cut could bring back the file from before a deletion. Not every system can do it
    const d = await fs.open(dir, 'r').catch(() => null); await d?.sync().catch(() => {}); await d?.close().catch(() => {});
  };
  return { subs, skipped, touch: () => { rev++; }, /** Settles once everything changed so far is on disk. */ save: () => { const p = queue.then(write); queue = p.catch(() => {}); return p; } };
}

/* ---------- the service ---------- */
const LIMIT = { body: 4096, each: 12, all: 120, fresh: 20, busy: 6, sends: 20, every: MIN };
/** The network a visitor is on. One IPv6 user holds a whole /64. */
const network = (ip) => { if (!net.isIPv6(ip) || /^::ffff:\d+\./i.test(ip)) return ip.replace(/^::ffff:/i, ''); const [a, b] = ip.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : []; return [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r].slice(0, 4).join(':'); };
/** The same rule as the relay: a proxy on the local network may name the visitor, nobody else may. */
const visitor = (req) => { const a = req.socket?.remoteAddress ?? '', said = req.headers['cf-connecting-ip']; return network(!isPublic(a) && typeof said === 'string' && net.isIP(said) ? said : a); };
class Refused extends Error { constructor(code, text) { super(text); this.code = code; } }

/**
 * `inject` is for tests only: `request` stands in for https.request, `log` for the console, and `manual` leaves polling to the test.
 * Never throws: with anything wrong or missing the site runs as before, without this feature.
 */
export function createPush(env = process.env, inject = {}) {
  const log = inject.log ?? ((m) => console.log(m)), agent = new https.Agent({ keepAlive: true, maxSockets: LIMIT.sends }), request = inject.request ?? ((u, o, cb) => https.request(u, { ...o, agent }, cb)), max = Math.min(20000, Math.max(1, Math.floor(+env.PUSH_MAX) || 1000));
  let on = false, keys, list, timer, last = 0, bad = 0, good = 0, since = 0, running, stopped = false;
  const ready = (async () => {
    const dir = env.PUSH_DIR || env.STATE_DIRECTORY?.split(':')[0];
    // Switched off: the list is only opened so that people can still be deleted from it
    if (env.PUSH_ALERTS !== 'on') { if (dir && (await fs.stat(dir).catch(() => null))) try { list = await openList(dir); } catch (e) { log(`Push alerts are off, and the stored list could not be read${e.code ? ` (${e.code})` : ''}, so nobody can be deleted from it.`); } return; }
    try {
      if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(env.PUSH_CONTACT ?? '')) throw new Error('Set PUSH_CONTACT to a mailto: or https: address.');
      if (!dir) throw new Error('Set PUSH_DIR to a private folder.');
      keys = vapid(env.PUSH_PRIVATE_KEY, env.PUSH_CONTACT); list = await openList(dir); on = true; if (list.skipped) log(`Push alerts: ${list.skipped} stored entries could not be used.`); plan();
    } catch (e) { log(`Push alerts are off. ${e.code ? `The folder could not be used (${e.code}).` : e.message}`); }
  })();

  /** Sends one message. Returns ok, gone or later. */
  async function send(s, note, id, ttl) {
    const u = new URL(s.endpoint), body = encrypt(JSON.stringify(note), s.p256dh, s.auth);
    const r = await ask(request, u, { method: 'POST', body, headers: { ttl: String(Math.max(0, Math.floor(ttl / 1000))), urgency: 'high', topic: keys.topic(s.endpoint, id), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', 'content-length': body.length, authorization: keys.header(u.origin) } }).catch(() => null);
    return !r ? { how: 'later', after: 0 } : r.status >= 200 && r.status < 300 ? { how: 'ok' } : r.status === 404 || r.status === 410 ? { how: 'gone' } : { how: 'later', after: r.after, refused: r.status < 500 && r.status !== 429 };
  }

  /* One poll serves everyone, and there is none while nobody is subscribed. */
  function plan() { if (stopped || inject.manual || !on || timer || running || !list.subs.size) return; timer = setTimeout(() => { timer = undefined; void tick().finally(plan); }, Math.max(1000, last + LIMIT.every * (bad ? 2 : 1) - Date.now())); timer.unref(); }
  const waits = new WeakMap(), OLD = 30 * MIN;
  /** Counts a failed check, says so in the log at first and then about once an hour, and remembers since when there is nothing fresh. */
  function trouble(why, from) { if (!bad) since = from || last; if (bad++ % 30 === 0) log(`Push alerts: the warning feed could not be read (${why}). Trying again.`); }
  async function round() {
    if (!on || !list.subs.size) return; last = Date.now(); let features;
    try {
      const r = await ask(request, new URL(FEED), { headers: { 'user-agent': 'weather-alert-poller/1.0', accept: 'application/geo+json' }, max: 16e6, timeout: 20000 });
      if (r.status !== 200) throw new Error(`answer ${r.status}`); const d = JSON.parse(r.body), at = Date.parse(d.updated); features = d.features; if (!Array.isArray(features)) throw new Error('no list in the answer');
      // `updated` moves when any alert in the country changes, so it is often minutes old. Much older means a stuck feed. What is in it still counts
      if (last - at > OLD) trouble(`an answer from ${Math.round((last - at) / MIN)} minutes ago`, at); else { if (bad) log('Push alerts: the warning feed works again.'); bad = 0; good = last; }
    } catch (e) { trouble(e instanceof SyntaxError ? 'broken answer' : e.message, good); return; }
    const now = Date.now(), live = warningsIn(features, now), ends = new Map(); for (const h of live) ends.set(h.id, Math.max(h.ends, ends.get(h.id) ?? 0));
    const jobs = []; let sent = 0, gone = 0, failed = 0;
    for (const s of list.subs.values()) {
      for (const [id, m] of Object.entries(s.sent)) { const e = ends.get(id); if (e && e !== m.until) { m.until = e; list.touch(); } else if (!e && m.until < now - HOUR) { delete s.sent[id]; list.touch(); } }
      const best = new Map(); for (const h of live) if (s.kinds.includes(h.kind) && h.rank > (best.get(h.id)?.rank ?? s.sent[h.id]?.rank ?? -1) && touches(h.rings, s.lat, s.lon)) best.set(h.id, h);
      if (best.size && (waits.get(s)?.until ?? 0) <= now) jobs.push([s, [...best.values()].sort((a, b) => b.rank - a.rank || +(b.kind === 'tornado') - +(a.kind === 'tornado'))]);
    }
    // The most dangerous go out first
    jobs.sort((a, b) => b[1][0].rank - a[1][0].rank || +(b[1][0].kind === 'tornado') - +(a[1][0].kind === 'tornado'));
    const down = new Map(); // failures in a row at one push service. After five the rest of its messages wait for the next check, so it cannot hold up the others
    const work = async () => {
      for (let j; (j = jobs.shift()); ) for (const h of j[1]) {
        const s = j[0], t = Date.now(); if (stopped) return; if (list.subs.get(s.endpoint) !== s) break; if (h.ends <= t) continue; const host = new URL(s.endpoint).hostname; if ((down.get(host) ?? 0) >= 5) { failed++; break; }
        const r = await send(s, { v: 1, id: h.id, kind: h.kind, title: h.title, office: h.office, tags: h.tags.slice(0, 5), emergency: h.emergency, more: !!s.sent[h.id], ends: h.ends }, h.id, Math.min(h.ends - t, 24 * HOUR));
        if (r.how === 'later' && !r.refused) down.set(host, (down.get(host) ?? 0) + 1); else down.delete(host);
        // The person may have saved other choices while this was on its way
        if (r.how === 'ok') { for (const x of new Set([s, list.subs.get(s.endpoint)])) if (x) x.sent[h.id] = { rank: h.rank, until: h.ends }; waits.delete(s); list.touch(); sent++; }
        else if (r.how === 'gone') { if (list.subs.get(s.endpoint) === s) list.subs.delete(s.endpoint); list.touch(); gone++; break; }
        else { const n = (waits.get(s)?.n ?? 0) + 1; waits.set(s, { n, until: t + Math.max(r.after * 1000, r.refused ? Math.min(HOUR, MIN * 2 ** n) : 0) }); failed++; break; }
      }
    };
    await Promise.all(Array.from({ length: LIMIT.sends }, work)); await list.save().catch((e) => log(`Push alerts: the list could not be saved (${e.code ?? 'error'}).`));
    if (sent || gone || failed) log(`Push alerts: ${sent} sent, ${failed} to try again, ${gone} gone.`);
  }
  const tick = () => (running ??= ready.then(round).catch(() => log('Push alerts: a check failed.')).finally(() => { running = undefined; }));

  /* Requests from the page. */
  let used = 0, minute = Date.now(), day = Date.now(), busy = 0; const seen = new Map(), fresh = new Map(), joining = new Set();
  /** Deleting never counts toward the limit shared by everyone, so a crowd cannot keep anyone on the list. */
  function guard(req, leaving) {
    const site = req.headers['sec-fetch-site']; let same = site === 'same-origin';
    // Without that header the Origin must match. Asking for JSON also stops plain forms on other sites
    if (site === undefined) try { same = new URL(req.headers.origin).host === req.headers.host; } catch { same = false; }
    if (!same) throw new Refused(403, 'Same-origin requests only.'); if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Refused(415, 'Send JSON.');
    const now = Date.now(); if (now - minute > MIN) { minute = now; used = 0; seen.clear(); } if (now - day > 24 * HOUR) { day = now; fresh.clear(); }
    const who = visitor(req), n = (seen.get(who) ?? 0) + 1; if (n > LIMIT.each || (!leaving && used >= LIMIT.all)) throw new Refused(429, 'Too many requests. Try again in a minute.'); seen.set(who, n); if (!leaving) used++; return who;
  }
  const read = (req) => new Promise((ok, no) => {
    const parts = []; let n = 0; const big = () => { req.removeAllListeners('data'); req.resume(); no(new Refused(413, 'That request is too large.')); }; if (+req.headers['content-length'] > LIMIT.body) return big();
    req.on('data', (d) => { n += d.length; if (n > LIMIT.body) big(); else parts.push(d); }); req.on('error', () => no(new Refused(400, 'The request broke off.'))); req.on('close', () => no(new Refused(400, 'The request broke off.')));
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(parts)); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; ok(v); } catch { no(new Refused(400, 'That request could not be read.')); } });
  });
  const keep = async (undo) => { try { await list.save(); } catch { undo?.(); throw new Refused(500, 'The server could not save that. Try again.'); } };
  async function subscribe(b, who) {
    const endpoint = pushAddress(b.endpoint), p = bytes(b.p256dh, 65), a = bytes(b.auth, 16); if (!endpoint) throw new Refused(400, 'This browser uses a push service that is not supported here.'); if (!p || !a || !onCurve(p)) throw new Refused(400, 'The browser sent keys that do not work.');
    // The browser can swap its push address by itself. The old one, which only its owner knows, then stands for the place and kinds
    const old = list.subs.get(pushAddress(b.replaces)), lat = b.lat ?? old?.lat, lon = b.lon ?? old?.lon, kinds = b.kinds ?? old?.kinds.filter((k) => Object.hasOwn(KINDS, k)), had = list.subs.get(endpoint);
    if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Refused(400, 'Choose a place first.');
    if (!Array.isArray(kinds) || !kinds.length || kinds.length > 20 || !kinds.every((k) => typeof k === 'string' && Object.hasOwn(KINDS, k))) throw new Refused(400, 'Choose at least one kind of warning.');
    const s = { endpoint, p256dh: b64(p), auth: b64(a), lat: square(lat), lon: square(lon), kinds: [...new Set(kinds)], sent: { ...old?.sent, ...had?.sent } }, full = () => { if (!list.subs.has(endpoint) && !old && list.subs.size >= max) throw new Refused(503, 'This server has no room for more subscriptions.'); };
    full(); const known = had && had.p256dh === s.p256dh && had.auth === s.auth;
    // The page asks again on every visit, so that a lost list is put right. Usually there is nothing to change
    if (known && !old && had.lat === s.lat && had.lon === s.lon && had.kinds.join() === s.kinds.join()) return keep();
    if (!known) {
      // A first message proves the address is real, so the list cannot be filled with made-up ones, and shows the person that it works
      const n = (fresh.get(who) ?? 0) + 1; if (n > LIMIT.fresh || busy >= LIMIT.busy) throw new Refused(429, 'Too many new subscriptions. Try again later.'); fresh.set(who, n); busy++;
      const job = { of: [endpoint, pushAddress(b.replaces)], off: false }; joining.add(job);
      let r; try { r = await send(s, { v: 1, kind: 'hello' }, 'hello', 10 * MIN); } finally { busy--; joining.delete(job); }
      if (job.off) throw new Refused(409, 'Alerts were turned off in the meantime.');
      if (r.how !== 'ok') throw new Refused(502, r.how === 'gone' ? 'The push service does not know this browser. Turn alerts off and on again.' : 'The push service did not accept a first message. Try again later.'); full();
    }
    const before = [list.subs.get(endpoint), old && list.subs.get(old.endpoint)]; if (old) list.subs.delete(old.endpoint); list.subs.set(endpoint, s);
    list.touch(); await keep(() => { if (list.subs.get(endpoint) !== s) return; list.subs.delete(endpoint); for (const x of before) if (x) list.subs.set(x.endpoint, x); }); plan();
  }
  /** The answer is the same whether or not there was anything to delete. It is only given once the file no longer holds it. */
  async function unsubscribe(b) { const gone = pushAddress(b.endpoint); for (const j of joining) if (gone && j.of.includes(gone)) j.off = true; if (list.subs.delete(gone)) list.touch(); await keep(); if (!list.subs.size) { clearTimeout(timer); timer = undefined; } }

  /** Answers /push/config, /push/subscribe and /push/unsubscribe. */
  async function handle(req, res) {
    const say = (code, v) => { if (res.destroyed || res.headersSent) return; res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff'); if (code === 429) res.setHeader('retry-after', '60'); if (code === 413) res.setHeader('connection', 'close'); res.end(JSON.stringify(v)); };
    try {
      await ready; const path = new URL(req.originalUrl ?? req.url, 'http://x').pathname;
      if (path === '/push/config' && req.method === 'GET') return say(200, on ? { on: true, key: keys.publicKey, kinds: Object.keys(KINDS), /* Minutes without fresh warnings, once it is more than a hiccup */ ...(bad > 2 && { late: Math.max(1, Math.round((Date.now() - since) / MIN)) }) } : { on: false });
      const leaving = path === '/push/unsubscribe'; if (!(leaving ? list : on && path === '/push/subscribe')) throw new Refused(404, 'Push alerts are not offered here.'); if (req.method !== 'POST') throw new Refused(405, 'Use POST.');
      const who = guard(req, leaving), b = await read(req); await (leaving ? unsubscribe(b) : subscribe(b, who)); say(200, { ok: true });
    } catch (e) { say(e instanceof Refused ? e.code : 500, { error: e instanceof Refused ? e.message : 'The request failed.' }); }
  }
  return { ready, handle, tick, get on() { return on; }, get size() { return list?.subs.size ?? 0; }, async stop() { stopped = true; clearTimeout(timer); await running; agent.destroy(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'keys') console.log(`PUSH_PRIVATE_KEY=${newKey()}`); else console.log('Usage: node server/push.mjs keys   (prints a new private key: keep it out of git)');
}
