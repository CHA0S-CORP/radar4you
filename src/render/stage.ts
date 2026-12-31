import type { Fall } from '../radar/fall';
import { glideOf } from './glide';
import type { Ground } from './terrain';
import { paletteLut, nativeRange, LUT_N, type Palette } from './palettes';
import { lightFor, type Light } from './storm';

export type VolumeMode = 'shell' | 'cloud' | 'real';
export interface VolumeView {
  yaw: number; pitch: number; dist: number; exag: number; threshold: number; mode: VolumeMode; clip: number;
  /** The yaw the slice faces, so orbiting shows the cut face instead of moving it. */ clipYaw: number;
  /** Sun position in degrees, used by the Real mode. */ sun: { az: number; el: number };
  /** How many dBZ above the threshold the Real cloud is solid. Narrower for weak rain, which would otherwise stay thinner than the noise. */ span?: number;
}
/** A lightning flash inside the box: x and y in -1..1, z in 0..1 of the box height, energy 0..1. The id tells a new flash from one already shown. */
export interface Flash { x: number; y: number; z: number; energy: number; id?: string }

export type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const halton = (i: number, b: number) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };

export const ease = (t: number) => t * t * (3 - 2 * t);
/** Samples averaged into a still picture before drawing stops. */
export const STILL = { shell: 8, cloud: 12, real: 28 };
const SETTLE = 260;
export const FLICKER = 1400;
/** Sharpness steps while moving, and how many past samples may carry over when the picture changes. */
const SCALES = [0.3, 0.38, 0.48, 0.6, 0.75], CARRY = 6, MAX_PIXELS = 5e6, KEEP = 0.2;
export type SetData = [data: Uint8Array, nx: number, nz: number, half: number, top: number, paint: Palette, ref: Palette, same: boolean, at?: [number, number], extra?: { /** Time of the scan. */ time: number; /** What falls, for the Real view. */ fall?: Fall | null }];
/** Scans farther apart than this melt into each other, because the storm in between is anyone's guess. */ const NEXT = 15 * 60000;

/** Where the camera stands and what it sees. Vectors are in box units; `flat` is the view-projection, `m` the same with heights as 0..1 of the box. */
export interface Camera3D { eye: V3; r: V3; u: V3; look: V3; tan: [number, number]; z: number; flat: Float32Array; m: Float32Array }
export function cameraFor(v: VolumeView, z: number, w: number, h: number, /** Height of the ground at a place, all in box units. */ lift?: (x: number, y: number) => number): Camera3D {
  const real = v.mode === 'real', aim = z * (real ? 0.6 : 0.38), pitch = real ? v.pitch : Math.max(0.03, v.pitch), cp = Math.cos(pitch), ty = Math.tan(0.36), tx = (ty * w) / h, flat = new Float32Array(16);
    // A tall, narrow dock sees less to each side than up and down: step back until the whole box fits
    // The Real box also gets room for its height: a small box over a tall storm is a tower
    const dist = v.dist * Math.max(1, (real ? 0.36 : 0.46) / tx, real ? z / 1.5 : 0);
    // Below level, the Real camera sinks to the ground whatever the zoom, stretch or box size, instead of hanging somewhere in between
    const rise = real && pitch < 0 ? (aim - 0.012) * Math.max(-1, pitch / 0.19) : dist * Math.sin(pitch), ex = dist * cp * Math.sin(v.yaw), ey = -dist * cp * Math.cos(v.yaw), eye: V3 = [ex, ey, Math.max(0.012 + (lift?.(ex, ey) ?? 0), aim + rise)], f = norm([-eye[0], -eye[1], aim - eye[2]]), r = norm(cross(f, [0, 0, 1])), u = cross(r, f), near = 0.02, far = 80;
    // Column-major view-projection from the same camera basis the ray marcher uses
    const A = (far + near) / (far - near), B = (-2 * far * near) / (far - near), er = -dot(eye, r), eu = -dot(eye, u), ef = -dot(eye, f);
    flat.set([r[0] / tx, u[0] / ty, A * f[0], f[0], r[1] / tx, u[1] / ty, A * f[1], f[1], r[2] / tx, u[2] / ty, A * f[2], f[2], er / tx, eu / ty, A * ef + B, ef]);
    // Near the ground, slide the picture (like a shift lens) so the horizon stays low and the storm gets the frame, and its foot stays in the picture
    const level = -f[2] / Math.hypot(f[0], f[1]) / ty, foot = (eu / ef) / ty, slide = real ? Math.min(level + 0.6, foot + 0.7) * (1 - ease(Math.max(0, Math.min(1, pitch / 0.35)))) : 0, look = f.map((x, i) => x + slide * ty * u[i]) as V3;
    for (let i = 0; i < 4; i++) flat[i * 4 + 1] -= slide * flat[i * 4 + 3];
  const m = flat.slice(); for (let i = 8; i < 12; i++) m[i] *= z;
  return { eye, r, u, look, tan: [tx, ty], z, flat, m };
}
/** Reflectivity table resampled onto the block's fixed -10..80 dBZ range. */
export function refTable(ref: Palette): Uint8Array {
  const src = paletteLut(ref), [lo, hi] = nativeRange(ref), out = new Uint8Array(LUT_N * 4);
  for (let i = 0; i < LUT_N; i++) { const k = Math.max(0, Math.min(LUT_N - 1, Math.round((((i / (LUT_N - 1)) * 90 - 10 - lo) / (hi - lo)) * (LUT_N - 1)))); out.set(src.subarray(k * 4, k * 4 + 4), i * 4); }
  return out;
}
/** One picture to draw. */
export interface Shot extends Camera3D { now: number; w: number; h: number; live: boolean; fading: boolean; flick: boolean; moved: boolean; step: number; light: Light }
/** How to fold one more sample into the average. */
export interface Sample { w: number; h: number; /** Shift inside the pixel. */ px: [number, number]; seed: number; /** Share of the new sample. */ fresh: number; was: Float32Array }

/** When to draw a 3D storm, and from where: coarse while something changes, then refined over a few frames, then nothing at all. How it is drawn is up to the renderer. */
export abstract class Stage {
  view: VolumeView | null = null;
  /** Called after each new camera or size, for labels pinned to the scene. */ onDraw: (() => void) | null = null;
  /** Called with a message when nothing can be drawn, and with null once it can again. `stuck` means it will not mend by itself. */ onTrouble: ((m: string | null, stuck: boolean) => void) | null = null;
  /** True while the driver is still building the shaders, which can take seconds on a weak GPU. */ onBusy: ((busy: boolean) => void) | null = null;
  /** Told after each settled picture whether any storm is in it at all, measured from the picture itself. */ onSeen: ((seen: boolean) => void) | null = null;
  nx = 0; nz = 0; half = 60; top = 18; same = true; ready = false;
  /** Counters for tests and tuning. */ stats = { frames: 0, scale: 1, sample: 0 };
  protected m: Float32Array = new Float32Array(16); protected last: SetData | null = null; protected lines: number[] = []; protected ribbons: Float32Array = new Float32Array(0); protected rev = 0; protected n = 0; protected accW = 0; protected accH = 0; protected hdr = false; protected lost = false; protected dead = false; protected fadeAt = -1e9; protected tau = 85; protected flashList: Flash[] = []; protected flashAt = -1e9; protected calm = matchMedia('(prefers-reduced-motion: reduce)');
  private raf = 0; private changed = -1e9; private k = 0; private rung = SCALES.length - 1; private prev = 0; private slow = 0; private rest = 0; private calmFrames = 0; private patience = 90; private atTop = 0; private dataAt = -1e9; private born: number[] = []; private told = false; private frameAt = 0; private wait = 0; private broken = false; private busy = false;
  /** The way from the last scan to this one: how far the echo moved, when that began to show, and how long it takes. */ private glide: { by: [number, number]; from: number; ms: number } | null = null;
  /** The same for the shaders: the way as a share of the box, and how much of it is done. */ protected mv: V3 = [0, 0, 1];
  /** This upload follows on from the last scan, so that one is kept. False: it is the same scan again, sharper or painted differently. */ protected next = true;
  /** The camera of the last picture, to carry it along when the camera moves. */ protected was: Float32Array | null = null; private wasMode = '';

  constructor(public canvas: HTMLCanvasElement) {}
  /** Make everything the graphics card needs, at the start and after the driver has reset. */ protected abstract build(): void;
  /** Are all shaders built? Starts building them, without holding up the page. */ protected abstract built(m: VolumeMode): boolean;
  /** Hand over the newest scan, or the ground lines. */ protected abstract upload(): void; protected abstract uploadLines(): void; protected abstract uploadRibbons(): void;
  /** Get ready for this picture, before any of it is drawn. */ protected prepare(_s: Shot) {}
  /** Take one sample of the storm and fold it into the average. */ protected abstract sample(s: Shot, a: Sample): void;
  /** Put the averaged storm on the screen with all around it. */ protected abstract compose(s: Shot): void;
  /** Is any storm in the settled picture? */ protected abstract seen(): boolean;
  protected abstract free(): void;
  /** A new scan, view or set of flashes: the Real view plans its lightning here. */ protected plan() {}
  /** More to draw although nothing has changed. */ protected more(_now: number) { return false; }
  /** Call last in the constructor. */
  protected begin() { this.canvas.addEventListener('webglcontextlost', this.onLost); this.canvas.addEventListener('webglcontextrestored', this.onBack); this.build(); }
  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; cancelAnimationFrame(this.raf); this.raf = 0; this.onTrouble?.('The graphics driver reset. Restoring the 3D view.', false);
    clearTimeout(this.wait); this.wait = setTimeout(() => { if (this.lost && !this.dead) this.onTrouble?.('The graphics driver reset and did not come back.', true); }, 5000) as unknown as number; };
  /** A driver that refuses a shader must not leave an empty box behind. */
  private guard(run: () => void) {
    if (this.broken) return; try { run(); } catch (e) { if (this.lost || this.gone()) return; this.broken = true; console.error(e); this.onTrouble?.('This device could not draw the 3D view.', true); }
  }
  protected abstract gone(): boolean;
  private onBack = () => {
    this.lost = false; this.shown = false; this.glide = null; this.fadeAt = this.dataAt = -1e9; this.accW = this.accH = this.n = 0; this.was = null;
    try { this.build(); if (this.last) this.setData(...this.last); this.setLines(this.lines); if (this.ribbons.length) this.uploadRibbons(); this.broken = false; this.onTrouble?.(null, false); this.touch(); } catch (e) { console.error(e); this.onTrouble?.('The graphics driver reset and the 3D view could not be rebuilt.', true); }
  };
  /** Have all shaders for this mode built, without holding up the page while they are. The last picture stays until then. */
  private prepared(m: VolumeMode) { const ok = this.built(m); if (this.busy === ok) { this.busy = !ok; this.onBusy?.(!ok); } return ok; }

  setData(...a: SetData) {
    const [, nx, nz, half, top, , , same, at] = a, o = this.last; this.last = a; if (this.lost) return;
    // The box was moved or resized: remember where the old picture's ground now lies, so the storm slides over instead of leaving a double
    if (o && at && o[8]) this.shift(half / o[3], ((at[1] - o[8][1]) * Math.cos((at[0] * Math.PI) / 180) * 111.195) / o[3], ((at[0] - o[8][0]) * 111.195) / o[3], half / o[3]);
    const now = performance.now(), gap = now - this.dataAt; if (this.ready) { this.tau = Math.min(85, Math.max(16, gap * 0.3)); this.fadeAt = now; } this.dataAt = now;
    // From one scan to the next in the same box the storm glides over in the time a step takes
    const time = a[9]?.time, was = o?.[9]?.time, here = !!o && o[3] === half && o[2] === nz && (o[8] && at ? o[8][0] === at[0] && o[8][1] === at[1] : !o[8] && !at), again = here && time === was && time !== undefined; this.next = !again;
    if (!again) this.glide = here && this.shown && time && was && Math.abs(time - was) < NEXT && !this.calm.matches ? { by: glideOf(o![0], o![1], a[0], nx, nz, half, (time - was) / 60000), from: now, ms: gap < 1300 ? Math.max(120, gap * 0.95) : 450 } : null;
    if (this.glide) this.tau = 40;
    Object.assign(this, { nx, nz, half, top, same, ready: true }); this.rev++; this.upload(); this.plan(); this.touch();
  }
  /** Re-express the last camera in new box units, where old = new * scale + offset. */
  private shift(s: number, dx: number, dy: number, sz: number) { const m = this.was; if (!m) return; for (let i = 0; i < 4; i++) { m[12 + i] += m[i] * dx + m[4 + i] * dy; m[i] *= s; m[4 + i] *= s; m[8 + i] *= sz; } }
  /** Ribbons for likely updrafts, from updraftVertices. */
  setUpdrafts(v: Float32Array) { if (!v.length && !this.ribbons.length) return; this.ribbons = v; if (this.lost) return; this.uploadRibbons(); this.touch(); /* labels are otherwise placed only when the camera moves */ if (this.view && this.was) this.onDraw?.(); }
  /** Height of the ground, where there is any. */ protected lift?: (x: number, y: number) => number;
  /** Real ground for a box there, or none. Only the Real view shows it. */
  setGround(_g: Ground | null, _at: [number, number]) {}
  /** Border segments on the ground, in box units (-1..1). */
  setLines(segs: number[]) { this.lines = segs; if (this.lost) return; this.uploadLines(); this.touch(); }
  /** Lightning inside the storm, at most 16. A flash not shown before pulses gently at most twice, then settles to a faint glow. Ones already there just stay, and under Reduce Motion everything only glows. */
  set flashes(f: Flash[]) {
    if (!f.length && !this.flashList.length) return;
    const now = performance.now(), key = (q: Flash) => q.id ?? `${q.x},${q.y}`, seen = new Map(this.flashList.map((q, i) => [key(q), this.born[i]]));
    f = f.slice(0, 16); const pulse = !this.calm.matches && now - this.flashAt > FLICKER; let fresh = false;
    // New sets can arrive several times a second. Never start another pulse until the last one is over.
    this.born = f.map((q) => { const b = seen.get(key(q)); if (b !== undefined) return b; fresh = true; return pulse ? now : -1e9; });
    if (fresh && pulse) this.flashAt = now;
    this.flashList = f; this.fade(now); this.plan(); this.touch();
  }
  get flashes() { return this.flashList; }
  protected glow(i: number, now: number) {
    const t = now - this.born[i] - (i % 2) * 560; if (this.calm.matches || now - this.born[i] > FLICKER) return 0.4;
    return t < 0 ? 0 : t < 90 ? ease(t / 90) : 0.4 + 0.6 * Math.exp(-(t - 90) / 190);
  }
  /** Let the picture on screen melt into the next one instead of jumping. */
  private fade(now: number) { this.tau = 85; this.fadeAt = now; }

  zTop(v: VolumeView) { return (this.top / this.half) * v.exag; }
  show(v: VolumeView) {
    const o = this.view; if (o && o.mode === v.mode && (o.threshold !== v.threshold || o.span !== v.span || o.exag !== v.exag || o.clip !== v.clip || o.clipYaw !== v.clipYaw || o.sun.az !== v.sun.az || o.sun.el !== v.sun.el)) { const now = performance.now(), late = now - this.fadeAt > SETTLE, sun = Math.max(Math.abs(o.sun.el - v.sun.el), Math.abs(o.sun.az - v.sun.az)), only = o.threshold === v.threshold && o.span === v.span && o.exag === v.exag && o.clip === v.clip && o.clipYaw === v.clipYaw;
      if (o.exag !== v.exag) this.shift(1, 0, 0, o.exag / v.exag);
      // The time slider changes the sky at once, so the cloud must keep up. A new scan brings its own sun, though; then the fade already under way covers it.
      if (sun > 2.5 && now - this.dataAt > 150) { this.tau = 14; this.fadeAt = now; } else if (late || !only) { if (late) this.tau = 35; this.fadeAt = now; } }
    this.view = v; if (o?.mode !== v.mode) this.plan(); this.touch();
  }
  /** Match the drawing buffer to the element. Draws at once, because resizing a canvas clears it. */
  resize(w: number, h: number) { if (this.canvas.width === w && this.canvas.height === h) return; this.canvas.width = w; this.canvas.height = h; this.told = false; this.changed = performance.now(); if (this.view && !this.lost) { this.guard(() => { if (this.prepared(this.view!.mode)) this.frame(performance.now()); }); this.kick(); } }
  /** Something changed: coarse while it lasts, then refined. */
  touch() { this.told = false; this.changed = performance.now(); this.n = Math.min(this.n, CARRY); this.kick(); }
  protected kick() { if (!this.raf && !this.dead && !this.lost && !this.broken && this.view) this.raf = requestAnimationFrame(this.tick); }
  private tick = (now: number) => {
    this.raf = 0; if (this.dead || this.lost || !this.view) return; let ok = false; this.guard(() => { ok = this.prepared(this.view!.mode); if (ok) this.step(now); }); if (!ok) { this.changed = performance.now(); this.kick(); }
  };
  private step(now: number) {
    if (!this.view) return;
    const steady = this.kicked, live = this.frame(performance.now()), gap = now - this.prev; this.prev = now; this.kicked = false;
    if (live && steady) this.pace(gap);
    if (live || this.n < STILL[this.view.mode]) { this.kick(); this.kicked = true; return; }
    if (this.ready && !this.told) { this.told = true; this.onSeen?.(this.seen()); } if (this.more(now)) this.kick();
  }
  private kicked = false; /** A scan has been on screen, so there is something to glide from. */ private shown = false;
  /** Trade sharpness for frame rate while moving, judged by how late frames arrive. Moves one step at a time and rarely, so the picture does not pump. */
  private pace(gap: number) {
    this.slow = this.slow ? this.slow * 0.85 + Math.min(gap, 120) * 0.15 : gap; this.calmFrames = this.slow < 18.5 ? this.calmFrames + 1 : 0;
    if (this.rest-- > 0) return;
    if (this.slow > 27 && this.rung > 0) {
      if (this.rung === SCALES.length - 1) this.atTop = this.slow;
      this.rung--; this.rest = 14; this.patience = Math.min(1200, this.patience * 1.5);
      // Fewer pixels did not help, so something else sets the pace (a 30 Hz battery saver, say). Give the sharpness back.
      if (this.rung === 0 && this.atTop && this.slow > this.atTop * 0.9 && this.slow < 40) { this.rung = SCALES.length - 1; this.rest = 1200; }
    } else if (this.calmFrames > this.patience && this.rung < SCALES.length - 1) { this.rung++; this.rest = 14; this.calmFrames = 0; }
  }
  /** One finished picture right now, without waiting for the refinement. `film` is the moment of a GIF or video in ms, so its flashes keep the film's time and not the clock's. Null leaves lightning out. Without it one bolt is lit. */
  draw(v: VolumeView, samples = 1, _film?: number | null) { this.view = v; this.glide = null; this.n = this.k = 0; this.changed = this.fadeAt = -1e9; if (!this.lost) this.guard(() => { for (let i = 0; i < samples; i++) this.frame(Infinity); }); }

  private frame(now: number): boolean {
    const g = this.glide, f = g ? Math.max(0, Math.min(1, (now - g.from) / g.ms)) : 1; this.mv = g ? [...g.by, f] : [0, 0, 1]; if (g) { this.changed = this.fadeAt = Math.min(now, performance.now()); if (f >= 1) this.glide = null; }
    const v = this.view!, w = this.canvas.width, h = this.canvas.height, flick = this.flashList.length > 0 && v.mode === 'cloud' && now - this.flashAt < FLICKER, live = now - this.changed < SETTLE || flick, fading = now - this.fadeAt < SETTLE, step = Math.max(0, Math.min(34, now - this.frameAt)), real = v.mode === 'real', c = cameraFor(v, this.zTop(v), w, h, this.lift); this.frameAt = now; this.m = c.flat;
    // Did the camera move since the last picture? If so the average is carried along with it
    const moved = !this.was || c.flat.some((x, i) => Math.abs(x - this.was![i]) > 1e-6), shot: Shot = { ...c, now, w, h, live, fading, flick, moved, step, light: lightFor(v.sun) }; if (moved || this.n === 0) this.onDraw?.();
    // Shell and Cloud have no noise to average away while turning, so there each picture stands alone and stays crisp
    if (v.mode !== this.wasMode || !this.was || !this.ready || (moved && (!this.hdr || !real))) this.n = 0; else if (moved) this.n = Math.min(this.n, CARRY);
    if (this.ready) this.prepare(shot);
    // The storm goes into a buffer that averages jittered samples. During a flash the settled storm is left as it is; only the light over it changes
    if (this.ready && (live || fading || moved || this.n < STILL[v.mode])) {
      const full = Math.min(1, Math.sqrt((this.rung > 1 ? MAX_PIXELS : MAX_PIXELS / 3) / (w * h))), scale = live ? Math.min(full, SCALES[this.rung]) : full, aw = Math.max(1, Math.round(w * scale)), ah = Math.max(1, Math.round(h * scale));
      if (aw !== this.accW || ah !== this.accH) { this.accW = aw; this.accH = ah; this.n = Math.min(this.n, CARRY); }
      if (flick) this.n = Math.min(this.n, 3);
      const j = this.n || real ? this.k++ % 1024 : (this.k = 1, 0);
      // A plain mean while nothing moves, a short memory while something does, and a timed melt after a new scan
      const mean = 1 / (this.n + 1), melt = 1 - Math.exp(-step / this.tau), fresh = this.n === 0 ? 1 : fading ? Math.max(melt, moved ? KEEP : 0.1) : Math.max(mean, moved ? KEEP : 0);
      this.sample(shot, { w: aw, h: ah, px: j ? [(halton(j, 2) * 2 - 1) / aw, (halton(j, 3) * 2 - 1) / ah] : [0, 0], seed: j, fresh, was: this.was ?? c.flat });
      this.n = fading ? Math.min(this.n + 1, CARRY) : this.n + 1; this.was = c.flat.slice(); this.wasMode = v.mode;
    }
    this.compose(shot); this.shown = this.ready; this.stats.frames++; this.stats.scale = this.accW / w; this.stats.sample = this.n;
    return live;
  }
  /** The slice as a plane: its normal, its distance, and whether it is on. */
  protected cut(): [number, number, number, number] { const v = this.view!, x = -Math.sin(v.clipYaw), y = Math.cos(v.clipYaw); return [x, y, (Math.abs(x) + Math.abs(y)) * (2 * v.clip - 1), v.clip > 0 ? 1 : 0]; }
  /** Box units to fractions of the canvas, measured from its top left. */
  project(x: number, y: number, z: number): [number, number] { const m = this.m, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5), 0.5 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5]; }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); this.canvas.removeEventListener('webglcontextlost', this.onLost); this.canvas.removeEventListener('webglcontextrestored', this.onBack); this.last = null; this.onDraw = this.onTrouble = this.onBusy = this.onSeen = null; clearTimeout(this.wait); this.free(); }
}
