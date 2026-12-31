/** Owns every decoded volume. The UI asks for grids, sections, 3D blocks and cells by frame id. */
import { fallIn } from '../radar/fall';
import { fillCone } from '../radar/cone';
import { assemble, azLut, passesFor, tiltsOf } from '../radar/level2';
import { cached, cacheInfo, clearCache, download, join, keep, request, type Priority } from './net';
import { dealias } from '../radar/dealias';
import { DEFAULT_ENV, findCells, kdp, rotation, Sampler, volumeProducts, type VolumeProducts } from '../radar/derive';
import { hca } from '../radar/hca';
import { cannotCheck, findSignatures } from '../radar/signatures';
import { vad as windProfile, type UV } from '../radar/vad';
import { dualDoppler, type DualOptions } from '../radar/dualdoppler';
import { Loops, type Source } from '../radar/loop';
import type { LoopField, SwathTrack } from '../radar/swath';
import { beamHeight, D2R, rangeAz, slantRange } from '../radar/geo';
import type { CellScan, Env, Field, FieldGrid, Grid, Moment, Sweep, Volume, VolumeInfo } from '../radar/types';

interface Entry { v: Volume; bufs: Uint8Array[]; vp?: VolumeProducts; cells?: CellScan[]; samplers: Map<string, Sampler>; used: number; bytes: number; partial: boolean; /** Live chunks taken in so far. */ chunks?: number }
const vols = new Map<string, Entry>();
let room = 1.6e9, shown = ''; /** How far each scan is from the playhead. The farthest give up memory first. */ let far: Record<string, number> = {};
let env: Env = DEFAULT_ENV, haveWind = false, clock = 0;

/** Scans in use by a calculation. They keep all their tilts until it is done. */ const pinned = new Set<string>();
const loops = new Loops(), envTag = () => (haveWind ? `${env.h0},${env.h20},${env.u},${env.v}` : 'default');
const source = (e: Entry): Source => ({ v: e.v, partial: e.partial, tag: envTag(), h0: env.h0, grid: (s, f) => gridOf(e, s, f), mehs: () => (e.vp ?? volumeProducts(sampler(e, 'REF'), env)).MEHS! });

/** Feeds the loop products. Grids made only for them are let go again, or a long loop would hold them for every scan. */
function soak(e: Entry, only?: LoopField) {
  const had = e.v.sweeps.map((s) => new Set(Object.keys(s.grids)));
  try { loops.soak(source(e), only); } finally { e.v.sweeps.forEach((s, i) => { for (const f of ['VELD', 'ROT', 'KDP'] as const) if (s.grids[f] && !had[i].has(f)) { e.bytes -= s.grids[f]!.data.byteLength; delete s.grids[f]; } }); }
}
const columnBytes = (p?: VolumeProducts) => (p ? Object.values(p).reduce((a, g) => a + g.data.byteLength, 0) : 0);

const POOL = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
interface Job { b: Uint8Array; ok: (u: Uint8Array) => void; bad: (e: Error) => void }
const queue: Job[] = [], idle: Worker[] = [], active = new Map<Worker, Job>();
let spawned = 0;
function pump() {
  while (queue.length) {
    let w = idle.pop();
    if (!w) {
      if (spawned >= POOL) return;
      spawned++;
      const nw = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
      nw.onmessage = (e) => { const j = active.get(nw)!; active.delete(nw); idle.push(nw); e.data.error ? j.bad(new Error(e.data.error)) : j.ok(e.data.out); pump(); };
      nw.onerror = (e) => { e.preventDefault?.(); const j = active.get(nw); active.delete(nw); spawned--; nw.terminate(); j?.bad(new Error(e.message || 'Decoder failed')); pump(); };
      w = nw;
    }
    const j = queue.shift()!;
    active.set(w, j);
    w.postMessage({ i: 0, b: j.b.slice() });
  }
}
const inflate = (b: Uint8Array) => new Promise<Uint8Array>((ok, bad) => { queue.push({ b, ok, bad }); pump(); });

/** Far above any real volume (about 20 MB packed, 90 MB unpacked). Broken or hostile files stop here instead of filling memory. */
const MAX_PACKED = 1e8, MAX_OPEN = 1e9, TOO_BIG = 'This file is far larger than any radar scan, so it has no readable radar data.';
/** Turns a byte stream into decoded message buffers while it is still arriving. */
class Unpacker {
  bufs: Uint8Array[] = []; raw = false;
  private buf = new Uint8Array(1 << 20); private len = 0; private pos = -1; private jobs: Promise<void>[] = []; private slots: (Uint8Array | null)[] = [];
  private gz?: { w: WritableStreamDefaultWriter<BufferSource>; done: Promise<void> }; private begun = false; private taken = 0; private open = 0; /** Set once a limit is passed. Nothing more is kept. */ fault?: Error;
  private refuse(): never { this.fault ??= new Error(TOO_BIG); this.buf = new Uint8Array(0); this.len = 0; this.slots = []; throw this.fault; }
  /** `wait` holds until these bytes are decoded; without it decoding continues behind the download. */
  async push(b: Uint8Array, wait = true) {
    if (this.fault || (this.taken += b.length) > MAX_PACKED) this.refuse();
    if (!this.begun) {
      this.begun = true;
      if (b[0] === 0x1f && b[1] === 0x8b) {
        const s = new DecompressionStream('gzip'), r = s.readable.getReader();
        this.gz = { w: s.writable.getWriter(), done: (async () => { for (;;) { const { done, value } = await r.read(); if (done) return; try { this.take(value); } catch (e) { void r.cancel(e).catch(() => {}); throw e; } } })() };
        this.gz.done.catch(() => {});
      }
    }
    if (this.gz) await this.gz.w.write(b as BufferSource).catch((e) => { throw this.fault ?? e; }); else this.take(b);
    if (wait) await this.settle();
  }
  async end() { if (this.gz) { await this.gz.w.close().catch(() => {}); await this.gz.done.catch(() => {}); } await this.settle(); }
  private async settle() {
    await Promise.all(this.jobs); this.jobs = []; if (this.fault) throw this.fault;
    this.bufs = this.raw ? [this.buf.subarray(Math.max(0, this.pos), this.len)] : this.slots.filter((x): x is Uint8Array => !!x);
  }
  private take(b: Uint8Array) {
    if (this.len + b.length > (this.raw ? MAX_OPEN : MAX_PACKED)) this.refuse();
    if (this.len + b.length > this.buf.length) { const g = new Uint8Array(Math.max(this.buf.length * 2, this.len + b.length)); g.set(this.buf.subarray(0, this.len)); this.buf = g; }
    this.buf.set(b, this.len); this.len += b.length;
    const d = this.buf;
    if (this.pos < 0) { if (this.len < 32) return; this.pos = (d[0] === 65 && d[1] === 82) ? 24 : 0; this.raw = !(d[this.pos + 4] === 66 && d[this.pos + 5] === 90 && d[this.pos + 6] === 104); }
    if (this.raw) return;
    const dv = new DataView(d.buffer);
    while (this.pos + 8 < this.len) {
      const n = Math.abs(dv.getInt32(this.pos)); if (!n || this.pos + 4 + n > this.len) break;
      const k = this.slots.push(null) - 1, rec = d.slice(this.pos + 4, this.pos + 4 + n);
      this.jobs.push(inflate(rec).catch(() => inflate(rec)).then((u) => { if (this.fault) return; if ((this.open += u.length) > MAX_OPEN) { this.fault = new Error(TOO_BIG); this.slots = []; } else this.slots[k] = u; }, () => {})); this.pos += 4 + n;
    }
  }
}
async function decode(bytes: Uint8Array): Promise<Uint8Array[]> {
  const u = new Unpacker(); await u.push(bytes); await u.end();
  if (!u.bufs.length || !u.bufs[0].length) throw new Error('This file has no readable radar data.');
  return u.bufs;
}

type Need = 'REF' | 'VEL';
const lowTilt = (v: Volume, need: Need) => { const t = tiltsOf(v)[0], ok = (m: Moment) => t.sweeps.some((i) => v.sweeps[i].complete && v.sweeps[i].grids[m]); return !!t && ok('REF') && (need === 'REF' || ok('VEL')); };
/** One archive file: shows its lowest tilt as soon as that has arrived, can pause there, and resumes where it stopped. */
class Load {
  prio: Priority = { p: 5 }; stopped = false; want: 'head' | 'full' = 'head'; need: Need = 'REF'; headInfo?: VolumeInfo; fullInfo?: VolumeInfo;
  private parts: Uint8Array[] = []; private got = 0; private un = new Unpacker(); private going?: Promise<void>; private tried = 0; private primed = false; private early = false;
  private ctl = new AbortController(); /** Downloaded behind the low tilt but not decoded. */ private late: Uint8Array[] = []; /** First part of the file, kept here when there is no disk cache. */ private spare?: Uint8Array;
  get busy() { return !!this.going; }
  stop() { if (this.stopped) return; this.stopped = true; if (this.got) void keep(this.url, join([...this.parts, ...this.late])); this.ctl.abort(); this.ring(); }
  constructor(public id: string, public url: string, public site: Volume['site'], public size: number) {}
  async get(want: 'head' | 'full', need: Need): Promise<VolumeInfo> {
    if (need === 'VEL' && this.need === 'REF') { this.need = 'VEL'; this.headInfo = undefined; this.tried = 0; }
    if (want === 'full') this.want = 'full';
    for (;;) {
      const r = want === 'full' ? this.fullInfo : this.fullInfo ?? this.headInfo; if (r) return r;
      if (this.stopped) throw new Error('stopped');
      if (!this.going) { this.going = this.run().finally(() => { this.going = undefined; }); this.going.catch(() => {}); }
      try { await Promise.race([this.going, this.tick()]); } catch (e) { if (!this.stopped) throw e; }
    }
  }
  private wake: (() => void)[] = [];
  private tick() { return new Promise<void>((r) => this.wake.push(r)); }
  private ring() { const w = this.wake; this.wake = []; w.forEach((f) => f()); }
  private pausable() { return this.want === 'head' && !!this.headInfo; }
  private rest() { this.parts = []; this.late = []; this.un = new Unpacker(); this.got = 0; this.primed = false; }
  /** Saves what has arrived, in growing steps, so closing the page does not start this scan over. */
  private saved = 0;
  private save() { if (this.pausable() || this.got <= this.saved) return; this.saved = this.got; void keep(this.url, join(this.parts)); }
  private async eat(b: Uint8Array) {
    for (const x of this.late.splice(0)) { this.parts.push(x); await this.un.push(x, false); }
    this.parts.push(b); this.got += b.length; await this.un.push(b, !this.headInfo);
    if (this.stopped) return;
    post({ progress: this.id, got: this.got, total: this.size });
    if (this.headInfo) { if (this.got > this.saved * 1.6 && this.got < this.size) this.save(); return; }
    const n = this.un.bufs.reduce((a, x) => a + x.length, 0);
    if (!this.headInfo && n - this.tried > 1.5e6) {
      this.tried = n;
      const v = assemble(this.id, this.un.bufs, this.site);
      // Echo comes before wind in the file. The scan on screen is offered as soon as its echo is here
      if (!this.early && this.prio.p < 1 && this.need === 'VEL' && v.sweeps.length && lowTilt(v, 'REF') && !lowTilt(v, 'VEL')) { this.early = true; post({ head: { ...put(this.id, v, [], true), early: true } }); }
      if (v.sweeps.length && lowTilt(v, this.need)) { this.headInfo = put(this.id, v, [], true); post({ head: this.headInfo }); this.ring(); this.save(); if (this.need === 'VEL') typical = this.got; else echo = this.got; if (this.prio.p < 3) this.prio.p = 3; /* the low tilts of other scans come before the rest of this one */ }
    }
  }
  private async run() {
    if (this.size > MAX_PACKED) throw new Error(TOO_BIG);
    try { await this.pull(); } catch (e) { if (this.un.fault) this.rest(); throw e; }
  }
  private async pull() {
    if (!this.primed) {
      this.primed = true;
      const c = (await cached(this.url)) ?? this.spare; if (c) for (let o = 0; o < c.length && !this.stopped; o += 1 << 20) { await this.eat(c.subarray(o, o + (1 << 20))); if (this.pausable()) break; }
      if (c && !this.size && !this.pausable()) this.size = this.got; // saved whole, size not listed
    }
    if (this.got < this.size || !this.size) { if (this.pausable()) return this.rest();
      try {
        for await (const b of download(this.url, this.size, this.got, this.prio, this.ctl.signal, () => this.pausable(), () => (this.headInfo ? Infinity : this.need === 'VEL' ? typical : echo), () => this.want === 'head' && this.need === 'REF')) { if (this.stopped) return; if (this.pausable()) { this.late.push(b); this.got += b.length; } else await this.eat(b); }
      } catch (e) { if (!this.pausable()) throw e; }
    }
    if (this.stopped) return;
    const whole = !this.size || this.got >= this.size;
    const bytes = join([...this.parts, ...this.late]), saving = keep(this.url, bytes);
    // Paused: let go of the working buffers. The cache holds the bytes, so resuming costs a quick re-read.
    if (this.pausable()) { const ok = await saving; if (this.pausable()) { if (!ok) this.spare = bytes; this.rest(); } return; }
    if (!whole) return;
    for (const x of this.late.splice(0)) { this.parts.push(x); await this.un.push(x, false); }
    await this.un.end(); if (this.stopped) return;
    this.fullInfo = store(this.id, this.un.bufs, this.site, false);
    this.rest(); this.spare = undefined; this.ring();
  }
}
const loads = new Map<string, Load>();
/** Bytes it took to reach the low tilt last time. Other scans of the same storm need about as much. */
let typical = 3.3e6, /** The same for a neighbour of which only the echo is wanted. */ echo = 1.9e6;

function store(id: string, bufs: Uint8Array[], site: Volume['site'], partial: boolean): VolumeInfo {
  const v = assemble(id, bufs, site);
  if (!v.sweeps.length) throw new Error(partial ? 'No complete sweeps yet.' : 'This file has no readable radar data.');
  return put(id, v, bufs, partial);
}
function put(id: string, v: Volume, bufs: Uint8Array[], partial: boolean): VolumeInfo {
  let bytes = 0;
  for (const s of v.sweeps) for (const g of Object.values(s.grids)) bytes += g.data.byteLength;
  if (partial) for (const b of bufs) bytes += b.byteLength;
  vols.set(id, { v, bufs: partial ? bufs : [], samplers: new Map(), used: ++clock, bytes, partial });
  evict(id);
  return info(id);
}
/** What the loop products need from a scan that is about to leave memory. One that cannot be read must not stop the clearing. */
function save(e: Entry) { if (loops.wanted.size) try { soak(e); } catch { /* it is asked for again */ } }
/** Makes room: whole volumes far from the playhead keep only their lowest tilt, and just when that is not enough do scans leave completely. */
function evict(keep: string) {
  let sum = loops.bytes;
  for (const e of vols.values()) sum += e.bytes;
  if (sum <= room) return; sum -= loops.spare(); if (sum <= room) return;
  // Scans the app has not ranked (neighbouring radars, which are let go soon anyway) come last
  const order = [...vols].filter(([id, e]) => id !== keep && id !== shown && !pinned.has(id) && !e.bufs.length).sort((a, b) => (far[b[0]] ?? 0.5) - (far[a[0]] ?? 0.5) || a[1].used - b[1].used);
  for (const [id, e] of order) if (sum > room && !e.partial) { sum -= e.bytes; save(e); slim(id, e); sum += vols.get(id)?.bytes ?? 0; }
  for (const [id] of order) { const e = vols.get(id), l = loads.get(id); if (sum > room && e && !l?.busy) { const b = e.bytes; save(e); sum += e.bytes - b; vols.delete(id); loads.delete(id); sum -= e.bytes; post({ evicted: id }); } }
}
/** Keeps the newest pass over the lowest tilt, which is what a loop shows. The rest is read from disk again when needed. */
function slim(id: string, e: Entry) {
  const { v } = e, t = tiltsOf(v)[0], pick = new Set((['REF', 'VEL'] as Moment[]).map((m) => passesFor(v, t, m).filter((s) => s.complete).pop()).filter((s): s is Sweep => !!s));
  if (!pick.size) { vols.delete(id); loads.delete(id); post({ evicted: id }); return; }
  const sweeps = v.sweeps.filter((s) => pick.has(s)).map((s, index) => ({ ...s, index })); let bytes = 0;
  for (const s of sweeps) for (const g of Object.values(s.grids)) bytes += g.data.byteLength;
  vols.set(id, { v: { ...v, sweeps }, bufs: [], samplers: new Map(), used: e.used, bytes, partial: true });
  const i = info(id), l = loads.get(id); if (l) { const n = new Load(id, l.url, l.site, l.size); n.need = 'VEL'; n.headInfo = i; loads.set(id, n); }
  post({ slim: i });
}
/** Tilts on offer. While a volume is arriving, only those with at least one finished sweep. `info` and `grid` must count the same ones. */
const offered = (v: Volume, partial: boolean) => tiltsOf(v).filter((t) => !partial || t.sweeps.some((i) => v.sweeps[i].complete));
function info(id: string): VolumeInfo {
  const { v, partial } = vols.get(id)!;
  return {
    id, vcp: v.vcp, time: v.time, end: v.sweeps[v.sweeps.length - 1].end, site: v.site, partial,
    tilts: offered(v, partial).map((t) => {
      const fields = (['REF', 'VEL', 'SW', 'ZDR', 'PHI', 'RHO'] as Moment[]).filter((m) => passesFor(v, t, m).length);
      const p = passesFor(v, t, fields.includes('REF') ? 'REF' : fields[0]);
      return { el: t.el, passes: p.length, times: p.map((s) => s.time), fields };
    }),
  };
}
const entry = (id: string) => { const e = vols.get(id); if (!e) throw new Error('Volume is not loaded'); e.used = ++clock; return e; };

const BASE: Partial<Record<Field, Moment>> = { VELD: 'VEL', ROT: 'VEL', KDP: 'PHI', HCA: 'RHO' };
const COLUMN = new Set<Field>(['CREF', 'ET', 'VIL', 'VILD', 'MEHS', 'POSH']);
function gridOf(e: Entry, s: Sweep, f: Field): Grid {
  let g = s.grids[f];
  if (g) return g;
  if (f === 'VELD') g = dealias(s, haveWind ? env : undefined);
  else if (f === 'ROT') g = rotation(s, gridOf(e, s, 'VELD'));
  else if (f === 'KDP') g = kdp(s);
  else if (f === 'HCA') {
    const t = tiltsOf(e.v).find((x) => x.sweeps.includes(s.index)), w = t && passesFor(e.v, t, 'VEL').pop(), h = hca(s, s.grids.PHI ? gridOf(e, s, 'KDP') : undefined, env.sea === undefined ? env : { ...env, h0: Math.max(0, env.sea - e.v.site.alt / 1000) }, { vel: w && { s: w, g: w.grids.VEL! } });
    if (!h) throw new Error('Echo type is not in this scan'); g = h;
  }
  else throw new Error(`${f} is not in this scan`);
  e.bytes += g.data.byteLength;
  return (s.grids[f] = g);
}
function sampler(e: Entry, f: Field): Sampler {
  let s = e.samplers.get(f);
  if (!s) e.samplers.set(f, (s = new Sampler(e.v, BASE[f] ?? (f as Moment), (x) => gridOf(e, x, f))));
  return s;
}
let flatLut: Float32Array | undefined;

function grid(id: string, field: Field, tilt: number, pass: number): FieldGrid | null {
  const e = entry(id), { v } = e;
  if (COLUMN.has(field)) {
    if (!e.vp) { e.vp = volumeProducts(sampler(e, 'REF'), env); e.bytes += columnBytes(e.vp); }
    const g = e.vp[field]!;
    flatLut ??= azLut({ n: 720, az: Float32Array.from({ length: 720 }, (_, i) => (i + 0.5) / 2) });
    return { ...g, data: g.data.slice(), field, n: 720, el: 0, time: v.time, nyq: 0, lut: flatLut.slice(), site: v.site, tilt: -1, pass: 0, passes: 1 };
  }
  const m = BASE[field] ?? (field as Moment), ts = offered(v, e.partial);
  let k = Math.min(tilt, ts.length - 1);
  while (k >= 0 && !passesFor(v, ts[k], m).length) k--;
  if (k < 0) return null;
  const ps = passesFor(v, ts[k], m), pi = pass < 0 ? ps.length - 1 : Math.min(pass, ps.length - 1), s = ps[pi], g = gridOf(e, s, field);
  return { ...g, data: g.data.slice(), field, n: s.n, el: s.el, time: s.time, nyq: s.nyq, lut: azLut(s).slice(), site: v.site, tilt: k, pass: pi, passes: ps.length, nominal: ts[k].el };
}

function section(id: string, field: Field, a: [number, number], b: [number, number], w: number, h: number, top: number) {
  const e = entry(id), sm = sampler(e, field), out = new Float32Array(w * h).fill(NaN), hs = new Float64Array(40), vs = new Float64Array(40), { site } = e.v;
  const beams = sm.layers.map(() => new Float32Array(w));
  for (let x = 0; x < w; x++) {
    const f = x / (w - 1), { s, az } = rangeAz(site.lat, site.lon, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), n = sm.column(s, az, hs, vs);
    for (let i = 0; i < n; i++) beams[i][x] = hs[i];
    for (let y = 0; y < h; y++) out[y * w + x] = Sampler.lerp(hs, vs, n, top * (1 - (y + 0.5) / h), s, NaN);
  }
  return { w, h, top, data: out, beams };
}

/** RG8 block: R = reflectivity -10..80 dBZ, G = painted field normalised to lo..hi. Heights run 0..top.
 *  `motion` (m/s, east and north) is subtracted along each beam, turning ground-relative wind into storm-relative wind. */
function block(id: string, field: Field, lat: number, lon: number, half: number, nx: number, nz: number, top: number, lo: number, hi: number, motion?: { u: number; v: number } | null, /** Close the funnel over the radar, for the Real view. */ whole = false) {
  const e = entry(id), ref = sampler(e, 'REF'), fld = field === 'REF' ? null : sampler(e, field), { site } = e.v, out = new Uint8Array(nx * nx * nz * 2);
  const h1 = new Float64Array(40), v1 = new Float64Array(40), h2 = new Float64Array(40), v2 = new Float64Array(40);
  const c = Math.cos(lat * D2R);
  for (let y = 0; y < nx; y++) for (let x = 0; x < nx; x++) {
    const dx = ((x + 0.5) / nx * 2 - 1) * half, dy = ((y + 0.5) / nx * 2 - 1) * half;
    const { s, az } = rangeAz(site.lat, site.lon, lat + dy / 111.195, lon + dx / (111.195 * c));
    const n = ref.column(s, az, h1, v1, -10), m = fld ? fld.column(s, az, h2, v2, NaN) : 0, toward = motion ? motion.u * Math.sin(az * D2R) + motion.v * Math.cos(az * D2R) : 0;
    let any = false;
    for (let i = 0; i < n; i++) if (v1[i] > -10) { any = true; break; }
    if (!any) continue;
    for (let z = 0; z < nz; z++) {
      const h = ((z + 0.5) / nz) * top, r = Sampler.lerp(h1, v1, n, h, s, -10), q = (z * nx * nx + y * nx + x) * 2;
      if (!(r > -10)) continue;
      out[q] = Math.min(255, ((r + 10) / 90) * 255);
      const p = fld ? Sampler.lerp(h2, v2, m, h, s, NaN) - toward : r;
      out[q + 1] = p === p ? Math.max(1, Math.min(255, 1 + ((p - lo) / (hi - lo)) * 254)) : 0;
    }
  }
  if (whole) { const el = Math.max(0, ...tiltsOf(e.v).map((t) => t.el)); if (el > 3) fillCone(out, nx, nz, half, top, (site.lon - lon) * 111.195 * c, (site.lat - lat) * 111.195, el); }
  // Light passes over reflectivity take the ribs between neighbouring beams off the 3D surface. They stay well inside one beam width, which grows with range.
  const beam = rangeAz(site.lat, site.lon, lat, lon).s * 0.0175, soft = Math.max(2, Math.min(5, Math.round(2 * ((beam * 0.3 * nx) / (2 * half)) ** 2)));
  const row = new Float32Array(nx);
  for (let pass = 0; pass < soft; pass++) for (const [a, b] of [[1, nx], [nx, 1]]) for (let z = 0; z < nz; z++) for (let j = 0; j < nx; j++) {
    const base = z * nx * nx + j * b;
    for (let i = 0; i < nx; i++) row[i] = out[(base + i * a) * 2];
    for (let i = 1; i < nx - 1; i++) out[(base + i * a) * 2] = row[i] * 0.5 + (row[i - 1] + row[i + 1]) * 0.25;
  }
  return out;
}

function cells(id: string): CellScan[] {
  const e = entry(id);
  if (e.cells) return e.cells;
  const { v } = e, ts = tiltsOf(v), low = [];
  for (const t of ts.slice(0, 3)) {
    const s = passesFor(v, t, 'VEL').filter((x) => x.complete).pop();
    if (s) low.push({ s, vel: gridOf(e, s, 'VELD'), rot: gridOf(e, s, 'ROT') });
  }
  const rho = ts[0] && passesFor(v, ts[0], 'RHO').pop(), ref = ts[0] && passesFor(v, ts[0], 'REF').pop();
  return (e.cells = findCells(v, sampler(e, 'REF'), env, low, rho && ref ? { rho, ref } : undefined));
}

/** Vertical profile through one point: every tilt's height and value. */
function probe(id: string, field: Field, lat: number, lon: number) {
  const e = entry(id), sm = sampler(e, field), { s, az } = rangeAz(e.v.site.lat, e.v.site.lon, lat, lon);
  return sm.layers.map((l) => ({ el: l.el, h: beamHeight(slantRange(s, l.el), l.el), v: sm.at(l, s, az) }));
}

const api = {
  /** Load an archive file. 'head' resolves once the lowest tilt is in; call again with 'full' to continue. */
  open(id: string, url: string, site: Volume['site'], size: number, want: 'head' | 'full', need: Need, p: number) {
    let l = loads.get(id);
    if (!l || l.stopped || (l.fullInfo && !vols.has(id))) loads.set(id, (l = new Load(id, url, site, size)));
    l.prio.p = p; return l.get(want, need);
  },
  prioritise(m: Record<string, number>, away?: Record<string, number>) { if (away) { far = away; for (const id in away) if (!away[id]) shown = id; } for (const [id, p] of Object.entries(m)) { const l = loads.get(id); if (l) l.prio.p = p; } },
  cacheInfo, clearCache,
  async loadBytes(id: string, bytes: Uint8Array, site: Volume['site']) { return store(id, await decode(bytes), site, false); },
  /** Append realtime chunks to a volume that is still being scanned. `have` is how many the caller believes are in already. */
  async append(id: string, urls: string[], site: Volume['site'], done: boolean, have = 0) {
    const held = () => { const e = vols.get(id); if ((e?.chunks ?? 0) !== have) throw new Error('Live chunks are missing.'); return e?.bufs ?? []; }; held();
    const parts = await Promise.all(urls.map(async (u) => { return decode(await request(u, { p: 0 })); }));
    const r = store(id, [...held(), ...parts.flat()], site, !done); vols.get(id)!.chunks = have + urls.length; return r;
  },
  drop(ids: string[]) { loops.drop(ids); for (const i of ids) { vols.delete(i); loads.get(i)?.stop(); loads.delete(i); } },
  /** The scan on screen never gives up memory. */
  focus(id: string) { shown = id; },
  limit(bytes: number) { room = bytes; }, ping: () => 1,
  setEnv(e: Env | null) {
    env = e ?? DEFAULT_ENV; haveWind = !!e;
    for (const x of vols.values()) { x.bytes -= columnBytes(x.vp); x.vp = undefined; x.cells = undefined; for (const s of x.v.sweeps) for (const f of ['VELD', 'ROT', 'HCA'] as const) if (s.grids[f]) { x.bytes -= s.grids[f]!.data.byteLength; delete s.grids[f]; } for (const f of ['VELD', 'ROT', 'HCA']) x.samplers.delete(f); }
  },
  grid, section, block, cells, probe,
  /** What falls in a box and how thickly, for the Real view. */
  fall(id: string, lat: number, lon: number, half: number) {
    const e = entry(id), ref = sampler(e, 'REF'), t = tiltsOf(e.v)[0], low = (m: Moment, f: Field) => { const s = t && passesFor(e.v, t, m).pop(); if (!s) return undefined; const g = gridOf(e, s, f); return { el: s.el, g, lut: azLut(s), n: s.n, t: s.time }; };
    return fallIn(ref, { rho: low('RHO', 'RHO'), kdp: low('PHI', 'KDP') }, env, haveWind, e.v.site, lat, lon, half);
  },
  /** A product built from all these scans, from those in memory and from what earlier ones left behind. */
  loop(field: LoopField, ids: string[], site: Volume['site'], tracks: SwathTrack[]) { loops.wanted.add(field); for (const id of ids) { const e = vols.get(id); if (e) soak(e, field); } return loops.build(field, site, ids, envTag(), tracks) as FieldGrid | null; },
  loopNeeds(field: LoopField, ids: string[], site: Volume['site']) { return loops.lacking(field, site, ids, envTag()); },
  loopOff(keep: LoopField[]) { for (const f of [...loops.wanted]) if (!keep.includes(f)) loops.wanted.delete(f); },
  signatures(id: string) {
    const e = entry(id), dual = tiltsOf(e.v).some((t) => passesFor(e.v, t, 'RHO').length), q = { v: e.v, cells: cells(id), env, levelsKnown: haveWind, ref: sampler(e, 'REF'), ...(dual && { zdr: sampler(e, 'ZDR'), rho: sampler(e, 'RHO') }) };
    return { hits: findSignatures(q), cannot: cannotCheck(q) };
  },
  vad(id: string, o: { motion?: UV; fallback?: UV; ground?: number }) { const e = entry(id); return windProfile(e.v, { ...o, vel: (s) => gridOf(e, s, 'VELD') }); },
  pin(ids: string[]) { pinned.clear(); for (const i of ids) pinned.add(i); },
  dual(a: string, b: string, o: Omit<DualOptions, 'vel'>) { const x = entry(a), y = entry(b); if (x.partial || y.partial) throw new Error('Both scans have to be complete.'); return dualDoppler(x.v, y.v, { ...o, vel: (s, r) => gridOf(r ? y : x, s, 'VELD') }); },
};
export type EngineApi = typeof api;

const scope = self as unknown as Worker, post = (m: unknown, t: Transferable[] = []) => scope.postMessage(m, t);
self.onmessage = async (ev: MessageEvent<{ rid: number; fn: keyof EngineApi; args: unknown[] }>) => {
  const { rid, fn, args } = ev.data;
  try {
    const r = await (api[fn] as (...a: unknown[]) => unknown)(...args), t: Transferable[] = [];
    if (r instanceof Uint8Array) t.push(r.buffer);
    else if (r && typeof r === 'object') for (const v of Object.values(r)) if (ArrayBuffer.isView(v)) t.push(v.buffer as ArrayBuffer);
    post({ rid, r }, t);
  } catch (e) { post({ rid, error: e instanceof Error ? e.message : String(e) }); }
};
