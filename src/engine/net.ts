/**
 * Downloads for the engine worker. S3 limits each connection, so files are pulled as parallel byte ranges
 * through one prioritised queue, and every byte lands in a rolling on-disk cache (Cache Storage, or IndexedDB on plain http).
 */
import { openDisk, type Disk } from './disk';
export interface Priority { p: number }
const CONNS = 6, SEG = 640 * 1024; // browsers allow six HTTP/1.1 connections per host
interface Job { url: string; range?: [number, number]; /** Everyone waiting for these bytes. The most urgent one sets the place in the queue. */ users: Set<{ prio: Priority }>; ctl: AbortController; started: boolean; ok: (b: Uint8Array) => void; bad: (e: Error) => void }
const urgency = (j: Job) => { let p = Infinity; for (const u of j.users) p = Math.min(p, u.prio.p); return p; };
const lanes = new Map<string, { active: number; q: Job[] }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function grab(j: Job): Promise<Uint8Array> {
  for (let tries = 0; ; tries++) {
    try {
      const r = await fetch(j.url, { headers: j.range ? { Range: `bytes=${j.range[0]}-${j.range[1]}` } : {}, signal: AbortSignal.any([j.ctl.signal, AbortSignal.timeout(45000)]) });
      if (!r.ok) throw Object.assign(new Error(r.status === 404 ? 'That scan is no longer on the server.' : `The radar archive answered ${r.status}.`), { final: r.status < 500 && r.status !== 429 });
      let b: Uint8Array = new Uint8Array(await r.arrayBuffer());
      // A server or proxy may ignore the range and send the whole file
      if (j.range && r.status !== 206) b = b.slice(j.range[0], j.range[1] + 1);
      if (j.range && b.length !== j.range[1] - j.range[0] + 1) throw new Error('The download was cut short.');
      return b;
    } catch (e) { if (j.ctl.signal.aborted || (e as { final?: boolean }).final || tries >= 2) throw e; await sleep(400 * 2 ** tries); }
  }
}
function pump(host: string) {
  const l = lanes.get(host)!;
  while (l.active < CONNS && l.q.length) {
    let k = 0; for (let i = 1; i < l.q.length; i++) if (urgency(l.q[i]) < urgency(l.q[k])) k = i;
    const [j] = l.q.splice(k, 1);
    if (j.ctl.signal.aborted) { j.bad(new Error('stopped')); continue; }
    l.active++; j.started = true;
    grab(j).then(j.ok, j.bad).finally(() => { l.active--; pump(host); });
  }
}
const flying = new Map<string, { j: Job; p: Promise<Uint8Array> }>();
/** Two callers that want the same bytes at the same time share one download. It is given up when the last of them leaves. */
function ask(url: string, prio: Priority, range?: [number, number]) {
  const key = `${url}|${range ?? ''}`, host = new URL(url).host; let l = lanes.get(host), f = flying.get(key); if (!l) lanes.set(host, (l = { active: 0, q: [] }));
  const user = { prio };
  if (!f) {
    let j!: Job;
    const p = new Promise<Uint8Array>((ok, bad) => { j = { url, range, users: new Set([user]), ctl: new AbortController(), started: false, ok, bad }; }), done = () => { if (flying.get(key)?.j === j) flying.delete(key); };
    p.then(done, done); flying.set(key, (f = { j, p })); l.q.push(j); pump(host);
  } else f.j.users.add(user);
  const { j, p } = f;
  return { p, started: () => j.started, leave: () => { if (j.users.delete(user) && !j.users.size) { j.ctl.abort(); if (flying.get(key)?.j === j) flying.delete(key); if (!j.started) { const k = l.q.indexOf(j); if (k >= 0) l.q.splice(k, 1); j.bad(new Error('stopped')); } } } };
}
export function request(url: string, prio: Priority, signal?: AbortSignal, range?: [number, number]): Promise<Uint8Array> {
  if (signal?.aborted) return Promise.reject(new Error('stopped'));
  const a = ask(url, prio, range); signal?.addEventListener('abort', a.leave, { once: true }); return a.p;
}
/**
 * Yields a file in order from `from`, fetching ahead in parallel. Stop early by breaking out of the loop or through `signal`.
 * Once `halt` says so nothing new is started, but parts already on their way are still delivered instead of thrown away.
 * Bytes past `enough` (what is likely to be wanted now) wait until nobody has something more urgent. When `only` they are wanted they are not asked for ahead of time, just one part after another.
 */
export async function* download(url: string, size: number, from: number, prio: Priority, signal?: AbortSignal, halt?: () => boolean, enough?: () => number, only?: () => boolean): AsyncGenerator<Uint8Array> {
  const ahead: ReturnType<typeof ask>[] = [], leave = () => { for (const a of ahead.splice(0)) a.leave(); }; let next = from;
  const more = () => {
    if (halt?.()) { while (ahead.length && !ahead[ahead.length - 1].started()) { const a = ahead.pop()!; a.leave(); next -= SEG; } return; }
    while (ahead.length < 4 && next < size && !(ahead.length && enough && only?.() && next >= enough())) { const e = Math.min(size, next + SEG) - 1, at = next, a = ask(url, { get p() { return enough && at >= enough() ? Math.max(prio.p, 2 + prio.p / 10) : prio.p; } }, [next, e]); a.p.catch(() => {}); ahead.push(a); next += SEG; }
  };
  signal?.addEventListener('abort', leave, { once: true });
  try {
    if (signal?.aborted) throw new Error('stopped');
    if (!size) { const a = ask(url, prio); ahead.push(a); yield await a.p; return; }
    for (more(); ahead.length; more()) { const b = await ahead[0].p; ahead.shift(); yield b; }
    if (signal?.aborted) throw new Error('stopped');
  } finally { leave(); signal?.removeEventListener('abort', leave); }
}

/* ---------- rolling cache: oldest-used files fall out once the budget is reached ---------- */
// The two workers keep separate caches. Tabs share them, so the index on disk is merged with, never replaced by, a tab's own copy.
const AUX = self.name === 'aux', NAME = AUX ? 'radar4you-national-v1' : 'radar4you-scans-v1', INDEX = 'https://cache.invalid/index';
type Index = Record<string, { bytes: number; used: number }>;
let index: Index = {}, budget = AUX ? 4e8 : 3e9, saveT = 0;
const gone = new Set<string>(), onDisk = async (c: Disk): Promise<Index> => { try { return (await (await c.match(INDEX))?.json()) ?? {}; } catch { return {}; } };
const shelf = (): Promise<Disk> | null => (typeof caches !== 'undefined' ? caches.open(NAME) : typeof indexedDB !== 'undefined' ? openDisk(NAME) : null);
const store = (shelf() ?? Promise.reject(new Error('no storage'))).then(async (c) => {
  index = await onDisk(c);
  const q = await navigator.storage?.estimate?.().catch(() => null); if (q?.quota) budget = Math.min(AUX ? 5e8 : 4e9, q.quota * (AUX ? 0.05 : 0.4));
  setTimeout(() => void reconcile(c).catch(() => {}), 5000);
  return c;
}).catch(() => null);
const total = () => Object.values(index).reduce((a, x) => a + x.bytes, 0), merge = (d: Index) => { for (const [u, x] of Object.entries(d)) if (!gone.has(u) && (!index[u] || index[u].used < x.used)) index[u] = x; };
/** Files that no index knows about, left by a tab that closed early, are counted again so they can be used and dropped. */
export async function reconcile(c?: Disk | null) {
  c ??= await store; if (!c?.keys) return;
  const have = new Set((await c.keys()).map((r) => r.url)); have.delete(INDEX); merge(await onDisk(c));
  for (const u of have) if (!index[u]) { const r = await c.match(u), n = r ? Number(r.headers.get('x-bytes')) || (await r.blob()).size : 0; if (n && !index[u]) index[u] = { bytes: n, used: 0 }; }
  for (const u of Object.keys(index)) if (!have.has(u) && !(await c.match(u))) { delete index[u]; gone.add(u); }
  await trim(c, budget); saveIndex(c);
}
const saveIndex = (c: Disk) => { saveT ||= setTimeout(async () => { saveT = 0; try { merge(await onDisk(c)); gone.clear(); await c.put(INDEX, new Response(JSON.stringify(index))); } catch { /* disk full: rebuilt on the next visit */ } }, 800) as unknown as number; };
async function trim(c: Disk, room: number, except = '') {
  let sum = total(); if (sum <= room) return;
  for (const [u, x] of Object.entries(index).sort((a, b) => a[1].used - b[1].used)) { if (sum <= room) break; if (u === except) continue; delete index[u]; gone.add(u); sum -= x.bytes; await c.delete(u); }
}
export async function cached(url: string): Promise<Uint8Array | null> {
  const c = await store; if (!c) return null;
  const r = await c.match(url).catch(() => undefined); if (!r) { if (index[url]) { delete index[url]; gone.add(url); } return null; }
  const b = new Uint8Array(await r.arrayBuffer()); index[url] = { bytes: b.length, used: Date.now() }; gone.delete(url); saveIndex(c);
  return b;
}
const writing = new Map<string, Promise<boolean>>();
/** Saves a file, or the first part of one. True once the disk holds at least these bytes. Saves of one file wait for each other. */
export function keep(url: string, bytes: Uint8Array): Promise<boolean> {
  const p = (writing.get(url) ?? Promise.resolve(true)).then(() => write(url, bytes)); writing.set(url, p);
  void p.finally(() => { if (writing.get(url) === p) writing.delete(url); }); return p;
}
async function write(url: string, bytes: Uint8Array): Promise<boolean> {
  const c = await store; if (!c) return false; if ((index[url]?.bytes ?? 0) >= bytes.length) return true;
  const put = async () => { await c.put(url, new Response(bytes as BodyInit, { headers: { 'x-bytes': String(bytes.length) } })); index[url] = { bytes: bytes.length, used: Date.now() }; gone.delete(url); };
  try {
    try { await put(); } catch { const sum = total(); if (!sum) return false; budget = Math.max(2e7, Math.min(budget, sum) * 0.75); await trim(c, Math.min(budget, Math.max(0, sum - bytes.length * 2)), url); await put(); } // disk full: make room and aim lower
    await trim(c, budget, url); saveIndex(c); return true;
  } catch { saveIndex(c); return false; }
}
export async function cacheInfo() { await store; return { bytes: total(), files: Object.keys(index).length, budget }; }
export async function clearCache() {
  const c = await store; if (!c) return; for (const u in index) gone.add(u); index = {};
  for (const u of c.keys ? (await c.keys()).map((r) => r.url) : []) if (!index[u]) await c.delete(u);
  saveIndex(c);
}
/** Whole small file, cache first. */
export async function fetchCached(url: string, prio: Priority, size = 0): Promise<Uint8Array> {
  const hit = await cached(url); if (hit && (!size || hit.length === size)) return hit;
  const parts: Uint8Array[] = []; for await (const p of download(url, size, 0, prio)) parts.push(p);
  const b = join(parts); void keep(url, b); return b;
}
export function join(parts: Uint8Array[]): Uint8Array { if (parts.length === 1) return parts[0]; const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; }
