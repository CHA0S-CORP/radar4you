/** Runs the real engine worker and app state in one process, against a small stand-in for the radar archive and the disk cache. */
import { vi } from 'vitest';
export const files = new Map<string, Uint8Array>(), disk = new Map<string, Uint8Array>(), calls: { u: string; r?: string }[] = [], posts: { evicted?: string; slim?: { id: string } }[] = [];
export const net = { delay: 0, full: false, disk: true, wholeFile: false, bytes: 0, /** What records marked with a 1 open to. */ blow: null as Uint8Array | null, fault: (_u: string): Response | Error | null => null };
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const box = {
  match: async (u: string) => (disk.has(u) ? new Response(disk.get(u)! as BodyInit) : undefined), delete: async (u: string) => { net.full = false; return disk.delete(u); }, keys: async () => [...disk.keys()].map((url) => ({ url })),
  put: async (u: string, r: Response) => { const b = new Uint8Array(await r.arrayBuffer()); if (net.full) throw new Error('full'); disk.set(u, b); },
};
class Decoder { onmessage: (e: unknown) => void = () => {}; terminate() {} postMessage(m: { b: Uint8Array }) { setTimeout(() => this.onmessage({ data: { out: m.b[3] === 1 && net.blow ? net.blow : m.b.slice(4) } }), 0); } }
export function reset() {
  files.clear(); disk.clear(); calls.length = posts.length = 0; Object.assign(net, { delay: 0, full: false, disk: true, wholeFile: false, bytes: 0, fault: () => null }); vi.resetModules();
  vi.stubGlobal('Worker', Decoder); vi.stubGlobal('navigator', { hardwareConcurrency: 8, storage: { estimate: async () => ({ quota: 1e10 }) } });
  vi.stubGlobal('fetch', async (u: string, o: { headers?: { Range?: string }; signal?: AbortSignal } = {}) => {
    calls.push({ u, r: o.headers?.Range }); if (net.delay) await Promise.race([wait(net.delay), new Promise((_, no) => o.signal?.addEventListener('abort', () => no(new Error('aborted'))))]);
    const f = net.fault(u); if (f instanceof Error) throw f; if (f) return f; if (o.signal?.aborted) throw new Error('aborted');
    const b = files.get(u); if (!b) return new Response('', { status: 404 }); const m = net.wholeFile ? null : /bytes=(\d+)-(\d+)/.exec(o.headers?.Range ?? ''), x = m ? b.slice(+m[1], +m[2] + 1) : b; net.bytes += x.length; return new Response(x as BodyInit, { status: m ? 206 : 200 });
  });
}
type Any = any;
let rid = 0; // never reused, so a late answer from the test before cannot be mistaken
export async function engine() {
  vi.stubGlobal('caches', net.disk ? { open: async () => box } : undefined);
  const pend = new Map<number, { ok: (v: unknown) => void; bad: (e: Error) => void }>(), on: { event?: (d: Any) => void } = {};
  const me: Any = { name: 'scans', postMessage: (d: Any) => { if (!d.rid) { posts.push(d); return on.event?.(d); } const p = pend.get(d.rid); if (!p) return; pend.delete(d.rid); setTimeout(() => (d.error ? p.bad(new Error(d.error)) : p.ok(d.r)), 0); } };
  vi.stubGlobal('self', me); await import('../src/engine/engine.worker');
  return { on, api: new Proxy({} as Any, { get: (_t, fn: string) => (fn === 'then' ? undefined : (...args: unknown[]) => new Promise((ok, bad) => { const r = ++rid; pend.set(r, { ok, bad }); setTimeout(() => me.onmessage({ data: { rid: r, fn, args } }), 0); })) }) };
}
/** One turn of the antenna as type 31 messages, marked as a compressed record that the stand-in decoder just unwraps. */
function turn(el: number, num: number, t: number, moms: string[], first: boolean, last: boolean, gates: number) {
  const n = 360, len = 116 + moms.length * (28 + gates), size = 28 + len + (len & 1), out = new Uint8Array(8 + n * size), dv = new DataView(out.buffer); dv.setInt32(0, 4 + n * size); out.set([66, 90, 104, 0], 4);
  for (let i = 0; i < n; i++) {
    const o = 8 + i * size, q = o + 28; dv.setUint16(o + 12, (size - 12) >> 1); out[o + 15] = 31; dv.setUint32(q + 4, (t % 864e5) + i * 40); dv.setUint16(q + 8, Math.floor(t / 864e5) + 1); dv.setFloat32(q + 12, i);
    out[q + 21] = i === 0 ? (first ? 3 : 0) : i === n - 1 ? (last ? 4 : 2) : 1; out[q + 22] = num; dv.setFloat32(q + 24, el); dv.setUint16(q + 30, moms.length + 1); dv.setUint32(q + 32, 72); out.set([82, 86, 79, 76], q + 72); dv.setFloat32(q + 80, 35.3); dv.setFloat32(q + 84, -97.2); dv.setUint16(q + 112, 212);
    moms.forEach((m, k) => { const at = 116 + k * (28 + gates), c = q + at; dv.setUint32(q + 36 + k * 4, at); out[c] = 68; for (let j = 0; j < 3; j++) out[c + 1 + j] = m.charCodeAt(j); dv.setUint16(c + 8, gates); dv.setInt16(c + 10, 2125); dv.setUint16(c + 12, 250); out[c + 19] = 8; dv.setFloat32(c + 20, 2); dv.setFloat32(c + 24, m === 'REF' ? 66 : 129); out.fill(80, c + 28, c + 28 + gates); });
  }
  return out;
}
const join = (...a: Uint8Array[]) => { const r = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let k = 0; for (const x of a) { r.set(x, k); k += x.length; } return r; }, head = () => { const h = new Uint8Array(24); h.set([65, 82, 50, 86]); return h; };
export const turns = (t: number, tilts: number, gates = 1400, echo = ['REF']) => Array.from({ length: tilts * 2 }, (_, i) => turn(0.5 + (i >> 1), i + 1, t + i * 15000, i & 1 ? ['REF', 'VEL'] : echo, i === 0, i === tilts * 2 - 1, gates));
export const volume = (t: number, tilts = 4, gates = 1400, echo = ['REF']) => join(head(), ...turns(t, tilts, gates, echo));
export const place = { lat: 35.3, lon: -97.2, alt: 380 };

const L2 = 'https://unidata-nexrad-level2.s3.amazonaws.com', LIVE = 'https://unidata-nexrad-level2-chunks.s3.amazonaws.com', stamp = (t: number) => new Date(t).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
export const feed = { arch: [] as { key: string; size: number }[], live: [] as string[], down: false };
export function archive(t: number, b: Uint8Array) { const s = stamp(t).replace('-', '_'), key = `${s.slice(0, 4)}/${s.slice(4, 6)}/${s.slice(6, 8)}/KTLX/KTLX${s}_V06`; feed.arch.push({ key, size: b.length }); files.set(`${L2}/${key}`, b); }
/** The four pieces of a live volume, in upload order. They become visible once pushed to `feed.live`. */
export function pieces(dir: number, t: number, tilts = 3) { const s = turns(t, tilts), k = ['001-S', '002-I', '003-I', '004-E'].map((x) => `KTLX/${dir}/${stamp(t)}-${x}`); [join(head(), s[0], s[1]), join(s[2], s[3]), s[4], join(...s.slice(5))].forEach((b, i) => files.set(`${LIVE}/${k[i]}`, b)); return k; }
export const older = [1, 2, 3, 4].map((d) => `KTLX/${d}/20240520-1${d}0000-001-S`);
export async function app() {
  Object.assign(feed, { arch: [], live: [...older], down: false });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} }); vi.stubGlobal('history', { replaceState() {} });
  vi.stubGlobal('DOMParser', class { parseFromString(x: string) { return { getElementsByTagName: (t: string) => [...x.matchAll(new RegExp(`<${t}>([^<]*)</${t}>`, 'g'))].map((m) => ({ textContent: m[1] })) }; } });
  net.fault = (u) => {
    const q = new URL(u).searchParams, pre = q.get('prefix'); if (pre === null) return null; if (u.startsWith(L2)) return feed.down ? new TypeError('Failed to fetch') : new Response(feed.arch.filter((a) => a.key.startsWith(pre)).sort((a, b) => (a.key < b.key ? -1 : 1)).map((a) => `<Key>${a.key}</Key><Size>${a.size}</Size>`).join(''));
    return new Response(feed.live.filter((k) => k.startsWith(pre)).slice(0, +(q.get('max-keys') ?? 1000)).map((k) => `<Key>${k}</Key>`).join(''));
  };
  const { api, on } = await engine(), engineEvents: Any = {}; on.event = (d) => setTimeout(() => (d.progress ? engineEvents.progress(d.progress, d.got, d.total) : d.head ? engineEvents.head(d.head) : d.slim ? engineEvents.slim(d.slim) : engineEvents.evicted(d.evicted)), 0);
  vi.doMock('../src/engine/client', () => ({ engine: api, engineEvents, national: {} })); vi.doMock('../src/national', () => ({ startNational() {} }));
  vi.doMock('../src/data/hazards', async (real) => ({ ...(await real<object>()), activeHazards: async () => [], pastHazards: async () => [], reports: async () => [] }));
  const none = async () => { throw new Error('none'); }; vi.doMock('../src/data/sounding', () => ({ TooFar: class extends Error {}, modelSounding: none, nearestSounding: none }));
  const st = await import('../src/state'), get = st.useApp.getState;
  return { st, api, get, set: st.useApp.setState, events: engineEvents, /** F whole scan, h lowest tilt, else the first letter of its state */ mark: () => get().frames.map((f) => (f.full ? 'F' : f.state === 'ready' ? 'h' : f.state[0])).join('') };
}
