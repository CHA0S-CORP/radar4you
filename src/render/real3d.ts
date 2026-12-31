import { BufferAttribute, CanvasTexture, DataTexture, DataUtils, SRGBColorSpace, BufferGeometry, Camera, Color, CustomBlending, Data3DTexture, DoubleSide, GLSL3, HalfFloatType, InterleavedBuffer, InterleavedBufferAttribute, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, LineSegments, MaxEquation, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, RawShaderMaterial, RedFormat, RepeatWrapping, RGFormat, Scene, UnsignedByteType, WebGL3DRenderTarget, WebGLRenderer, WebGLRenderTarget, type BlendingDstFactor, type IUniform } from 'three';
import { boltVertices, filmStrike, makeBolt, pause, STRIKE, strokes, type Bolt } from './bolt';
import { STILL, Stage, type Flash, type Sample, type Shot, type V3, type VolumeMode, type VolumeView } from './stage';
import { BACKDROP, COMPOSITE, ENVELOPE, FLARE, GLOW, LIGHT, LINE, MARCH, NOISE, RESOLVE, SPARK, SPARK_V } from './storm';
import { heightAt, type Ground } from './terrain';
import { UP_F, UP_SIZE, UP_V } from './updraft';

const CLOUD: V3 = [144, 144, 72], SHADE: V3 = [104, 104, 64], NOISE_N = 64, BASE_KM = 1.6, HEAD = 'precision highp float;\nprecision highp int;\n';
const QUAD = 'in vec2 a; out vec2 q; void main(){ q=a; gl_Position=vec4(a,0.,1.); }', INK = 'in float v; out vec4 o; void main(){ o=vec4(.8,.83,.92,1.)*.13*v; }';
type Uniforms = Record<string, IUniform>;

/** The Real view: the storm as a lit cloud over the ground, with lightning, drawn with three.js. The scene holds the sky and ground, the map lines, the cloud, and the bolt.
 *  The cloud itself is no mesh: a shader walks through the scan along each line of sight, and its samples are averaged off screen first. */
export class RealRenderer extends Stage {
  private gl: WebGLRenderer; private world = new Scene(); private bench = new Scene(); private lens = new Camera();
  /** Shared by all shaders, so each value is set once. */
  private u: Uniforms = Object.fromEntries(['u_mv', 'u_fall', 'u_li0', 'u_c', 'u_n', 'u_v', 'u_li', 'u_c0', 'u_z', 'u_half', 'u_top', 'u_base', 'u_l', 'u_lb', 'u_s', 'u_lc', 'u_zen', 'u_hor', 'u_amb', 'u_gnd', 'u_exp', 'u_night', 'u_eye', 'u_r', 'u_u', 'u_f', 'u_tan', 'u_cut', 'u_w', 'u_m', 'u_size', 'u_mix', 'u_h0', 'u_h1', 'u_p0', 'u_p1', 'u_p2', 'u_gs', 'u_gmax'].map((k) => [k, { value: null }]));
  private mats: Record<'noise' | 'envelope' | 'light' | 'march' | 'resolve' | 'backdrop' | 'lines' | 'composite' | 'glow' | 'flare' | 'spark' | 'up', RawShaderMaterial>;
  private quad = new BufferGeometry(); private screen: Mesh; private ground: LineSegments; private flare: Mesh; private spark: Mesh; private up: Mesh;
  private vol: Data3DTexture | null = null; private noise: WebGL3DRenderTarget; private cloud: WebGL3DRenderTarget; private cloud0: WebGL3DRenderTarget; private shade: WebGL3DRenderTarget; private shade0: WebGL3DRenderTarget; private swapped = 0; private shadeRev = 0; private fall: DataTexture | null = null;
  private fresh: WebGLRenderTarget; private avg: WebGLRenderTarget[]; private glowing: WebGLRenderTarget; private tiny: WebGLRenderTarget; private probe: RawShaderMaterial; private cur = 0; private filled = false;
  private baked = ''; private shaded = ''; private noisy = false; /** The last baked cloud is still wanted for its shadow. */ private old = false; private ok = { main: 0, bolt: 0 }; private turn = 0; private fault: Error | null = null;
  /** The flash being drawn as a bolt, when it struck, those shown already, and the timer for the next. */ private bolt: { id: string; energy: number; shape: Bolt } | null = null; private struck = -1e9; private shownIds = new Set<string>(); private timer = 0; private loaded = ''; private lit = ''; private noBolts = false; private film: number | null | undefined; private filmAt = -1e9; private filmN = -1;

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    try { this.gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, depth: false, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch { throw new Error('3D needs WebGL 2, which this browser has turned off.'); }
    const g = this.gl; g.autoClear = false; g.outputColorSpace = LinearSRGBColorSpace; g.setClearColor(new Color(0.078, 0.09, 0.149), 1);
    // A driver that refuses the bolt still shows the storm
    g.debug.onShaderError = (gl, p, vs, fs) => { const e = new Error(gl.getShaderInfoLog(vs) || gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p) || 'The graphics driver gave no reason'); if (/SHADER_NAME bolt/.test(gl.getShaderSource(fs) ?? '')) { console.error(e); this.noBolts = true; } else this.fault ??= e; };
    this.quad.setAttribute('a', new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2)); this.quad.setDrawRange(0, 3);
    const own = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }])), mat = (name: string, fs: string, o: Record<string, unknown> = {}, vs = QUAD, dst: BlendingDstFactor | null = null) => new RawShaderMaterial({ name, glslVersion: GLSL3, vertexShader: HEAD + vs, fragmentShader: HEAD + fs, uniforms: { ...this.u, ...own(o) }, depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, ...(dst === null ? { blending: NoBlending } : { transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: dst }) });
    this.mats = {
      noise: mat('noise', NOISE), envelope: mat('envelope', ENVELOPE, { u_lo: 0, u_span: 0, u_fz: 99 }), light: mat('light', LIGHT),
      march: mat('march', MARCH, { u_px: [0, 0], u_seed: 0, u_pix: 0, u_steps: 0, u_dt: 0, u_nf: 0, u_fl: new Float32Array(64) }), resolve: mat('resolve', RESOLVE, { u_a: null, u_at: null, u_b: null, u_bt: null, u_was: this.m, u_new: 1, u_far: 0, u_moved: 0, u_free: 0 }),
      backdrop: mat('backdrop', BACKDROP), lines: mat('lines', INK, {}, LINE, OneMinusSrcAlphaFactor), composite: mat('composite', COMPOSITE, { u_t: null, u_hdr: 1 }, QUAD, OneMinusSrcAlphaFactor),
      glow: mat('bolt-glow', GLOW, { u_np: 0, u_pt: new Float32Array(16) }), flare: mat('bolt-flare', FLARE, { u_t: null, u_k: 0 }, QUAD, OneMinusSrcColorFactor), spark: mat('bolt', SPARK, { u_k: 0, u_ppk: 0 }, SPARK_V.replace(/layout\(location=\d\) /g, ''), OneFactor), up: mat('updraft', UP_F, { u_ppk: 0 }, UP_V, OneMinusSrcAlphaFactor),
    };
    this.mats.spark.blendEquation = MaxEquation; // The brighter of the two, so joints between pieces do not show
    this.probe = mat('probe', 'in vec2 q; out vec4 o; uniform sampler2D u_t; uniform vec2 u_cell; void main(){ float s=0.; for(int i=0;i<64;i++) s+=texture(u_t,q*.5+.5+((vec2(float(i&7),float(i>>3))+.5)/8.-.5)*u_cell).a; o=vec4(s/64.); }', { u_t: null, u_cell: [0, 0] });
    const put = <T extends Mesh | LineSegments>(o: T, order: number) => { o.renderOrder = order; o.frustumCulled = false; o.matrixAutoUpdate = false; this.world.add(o); return o; };
    put(new Mesh(this.quad, this.mats.backdrop), 0); this.ground = put(new LineSegments(new BufferGeometry(), this.mats.lines), 1); put(new Mesh(this.quad, this.mats.composite), 2); this.flare = put(new Mesh(this.quad, this.mats.flare), 3); this.spark = put(new Mesh(new BufferGeometry(), this.mats.spark), 4); this.up = put(new Mesh(new BufferGeometry(), this.mats.up), 5); this.flare.visible = this.spark.visible = this.up.visible = false;
    this.screen = new Mesh(this.quad, this.mats.noise); this.screen.frustumCulled = false; this.bench.add(this.screen); this.lens.matrixAutoUpdate = false;
    const box = ([x, y, z]: V3) => new WebGL3DRenderTarget(x, y, z, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
    this.noise = box([NOISE_N, NOISE_N, NOISE_N]); const n = this.noise.texture; n.wrapS = n.wrapT = n.wrapR = RepeatWrapping; n.minFilter = LinearMipmapLinearFilter; n.generateMipmaps = true; this.cloud = box(CLOUD); this.cloud0 = box(CLOUD); this.shade = box(SHADE); this.shade0 = box(SHADE);
    this.hdr = g.extensions.has('EXT_color_buffer_float') || g.extensions.has('EXT_color_buffer_half_float');
    const flat = (count: number, type = this.hdr ? HalfFloatType : UnsignedByteType) => { const t = new WebGLRenderTarget(1, 1, { count, type, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false }); if (count > 1) t.textures[1].format = RedFormat; return t; };
    this.fresh = flat(2); this.avg = [flat(2), flat(2)]; this.glowing = flat(1); this.tiny = flat(1, UnsignedByteType);
    this.begin();
  }
  protected gone() { return this.gl.getContext().isContextLost(); }
  /** After a driver reset three.js uploads what it was given again, but what was drawn on the card has to be drawn again. */
  protected build() { this.baked = this.shaded = this.loaded = this.lit = ''; this.noisy = this.old = this.filled = false; this.cur = 0; this.ok = { main: 0, bolt: 0 }; this.turn++; this.fault = null; }
  /** Have a group of shaders built in the background. */
  private warm(k: 'main' | 'bolt') {
    if (this.ok[k] === 0) { this.ok[k] = 1; const s = new Scene(), m = this.mats, t = this.turn; for (const x of k === 'bolt' ? [m.glow, m.flare, m.spark] : [m.noise, m.envelope, m.light, m.march, m.resolve, m.backdrop, m.lines, m.composite, m.up]) s.add(new Mesh(this.quad, x)); void this.gl.compileAsync(s, this.lens).then(() => { if (t === this.turn) this.ok[k] = 2; }); }
    return this.ok[k] === 2;
  }
  protected built(_: VolumeMode) { return this.warm('main'); }
  protected upload() {
    const [data, nx, nz] = this.last!, old = this.vol?.image; this.bolt = null;
    // The size of a texture is fixed once it is on the card
    if (!this.vol || old!.width !== nx || old!.depth !== nz) { this.vol?.dispose(); const t = (this.vol = new Data3DTexture(data as Uint8Array<ArrayBuffer>, nx, nx, nz)); t.format = RGFormat; t.type = UnsignedByteType; t.minFilter = t.magFilter = LinearFilter; t.unpackAlignment = 1; this.u.u_v.value = t; } else this.vol.image = { data: data as Uint8Array<ArrayBuffer>, width: nx, height: nx, depth: nz };
    this.vol.needsUpdate = true;
    // Without the map nothing falls: better than rain that was not measured
    const f = this.last![9]?.fall, n = f?.n ?? 1; this.fall?.dispose(); this.fall = new DataTexture(f ? (f.data as Uint8Array<ArrayBuffer>) : new Uint8Array(4), n, n); this.fall.minFilter = this.fall.magFilter = LinearFilter; this.fall.needsUpdate = true; this.u.u_fall.value = this.fall;
  }
  protected uploadLines() { this.ground.geometry.dispose(); const g = (this.ground.geometry = new BufferGeometry()); g.setAttribute('position', new BufferAttribute(this.land ? this.draped() : new Float32Array(this.lines), 3)); this.ground.visible = this.lines.length > 0; }
  private land: Ground | null = null; private landAt: [number, number] = [0, 0];
  override setGround(g: Ground | null, at: [number, number]) {
    if (g === this.land && at[0] === this.landAt[0] && at[1] === this.landAt[1]) return; const u = this.u, names = ['u_h0', 'u_h1', 'u_p0', 'u_p1', 'u_p2'];
    if (g !== this.land) {
      for (const k of names) { (u[k].value as { dispose(): void } | null)?.dispose(); u[k].value = null; } this.land = g;
      if (g) {
        g.heights.forEach((h, i) => { const t = new DataTexture(Uint16Array.from(h, (x) => DataUtils.toHalfFloat(x)), g.n[i], g.n[i], RedFormat, HalfFloatType); t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; u[names[i]].value = t; });
        g.photos.forEach((c, i) => { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; u[names[i + 2]].value = t; });
      }
    }
    this.landAt = at; this.lit = ''; this.lift = g ? (x, y) => { let h = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) h = Math.max(h, this.hill(x + i * 0.07, y + j * 0.07)); return (h * this.zTop(this.view!)) / this.top; } : undefined; this.uploadLines(); this.touch();
  }
  /** Ground height in km at a place in the box. */
  private hill(x: number, y: number) { const g = this.land; if (!g) return 0; const [s, ox, oy] = this.placed(g); return heightAt(g, x * s + ox, y * s + oy); }
  private placed(g: Ground): V3 { const k = 111.195 / g.half; return [this.half / g.half, (this.landAt[1] - g.at[1]) * Math.cos((g.at[0] * Math.PI) / 180) * k, (this.landAt[0] - g.at[0]) * k]; }
  protected uploadRibbons() { this.up.geometry.dispose(); const b = new InterleavedBuffer(this.ribbons, UP_SIZE), g = (this.up.geometry = new BufferGeometry()); (['a', 'b', 's'] as const).forEach((n, i) => g.setAttribute(n, new InterleavedBufferAttribute(b, n === 's' ? 4 : 3, i * 3))); g.setDrawRange(0, this.ribbons.length / UP_SIZE); this.up.visible = this.ribbons.length > 0; }
  /** Long border lines need more points to follow the hills. */
  private draped() { const o: number[] = [], l = this.lines; for (let i = 0; i < l.length; i += 6) { const n = Math.ceil(Math.hypot(l[i + 3] - l[i], l[i + 4] - l[i + 1]) / 0.02) || 1, p = (f: number) => [0, 1, 2].map((k) => l[i + k] + (l[i + 3 + k] - l[i + k]) * f); for (let k = 0; k < n; k++) o.push(...p(k / n), ...p((k + 1) / n)); } return new Float32Array(o); }
  /** Fill a target with one shader. */
  private pass(m: RawShaderMaterial, to: WebGLRenderTarget | WebGL3DRenderTarget, layer = 0) { this.screen.material = m; this.gl.setRenderTarget(to as WebGLRenderTarget, layer); this.gl.render(this.bench, this.lens); if (this.fault) throw this.fault; }
  private size(t: WebGLRenderTarget, w: number, h: number) { if (t.width !== w || t.height !== h) t.setSize(w, h); return t; }
  /** Fill a 3D texture, one slice at a time. */
  private slices(m: RawShaderMaterial, to: WebGL3DRenderTarget) { for (let i = 0; i < to.depth; i++) { this.u.u_w.value = (i + 0.5) / to.depth; this.pass(m, to, i); } }
  private set(o: Record<string, unknown>) { for (const k in o) this.u[k].value = o[k]; }

  /** The cloud and its light are worked out once for each scan, level and sun, and then only looked up. */
  protected override prepare(s: Shot) {
    const v = this.view!, l = s.light, m = this.mats, k = s.z / this.top, [x, y] = [this.half, this.top];
    this.set({ u_z: s.z, u_half: x, u_top: y, u_base: BASE_KM, u_mv: [0, 0, 1], u_l: l.dir, u_lb: [l.dir[0] / x, l.dir[1] / x, l.dir[2] * k], u_s: l.sun, u_lc: l.color, u_zen: l.zenith, u_hor: l.horizon, u_amb: l.ambient, u_gnd: l.ground, u_exp: l.exposure, u_night: l.night, u_eye: s.eye, u_r: s.r, u_u: s.u, u_f: s.look, u_tan: s.tan, u_cut: this.cut(), u_m: s.m, u_size: [s.w, s.h], u_gs: this.land ? this.placed(this.land) : [1, 0, 0], u_gmax: this.land ? ((this.land.max + 0.001) * s.z) / this.top : 0 });
    if (!this.noisy) { this.slices(m.noise, this.noise); this.noisy = true; this.u.u_n.value = this.noise.texture; }
    const still = this.mv[2] >= 1; const a = `${this.rev}/${v.threshold}/${v.span}`, b = `${a}/${l.dir.map((q) => q.toFixed(3))}`;
    if (a !== this.baked) {
      // Keep the last cloud a moment: its shadow fades with it
      // While the storm glides on from an earlier scan, that one stays: a new level or a sharper picture only replaces the newer
      const swap = this.next && this.rev !== this.swapped; if (swap) this.swapped = this.rev;
      if (this.baked && (still || swap)) { [this.cloud, this.cloud0] = [this.cloud0, this.cloud]; this.old = true; this.u.u_c0.value = this.cloud0.texture; }
      m.envelope.uniforms.u_fz.value = this.last?.[9]?.fall?.freeze ?? 99; m.envelope.uniforms.u_lo.value = (v.threshold + 10) / 90; m.envelope.uniforms.u_span.value = (v.span ?? 38) / 90; this.u.u_c.value = null; this.slices(m.envelope, this.cloud); this.baked = a; this.u.u_c.value = this.cloud.texture;
    }
    if (b !== this.shaded) { if (this.shaded && this.rev !== this.shadeRev && this.next) [this.shade, this.shade0] = [this.shade0, this.shade]; this.shadeRev = this.rev; this.u.u_li.value = null; this.u.u_li0.value = null; this.slices(m.light, this.shade); this.shaded = b; this.u.u_li.value = this.shade.texture; }
    this.u.u_li0.value = this.shade0.texture; this.u.u_mv.value = this.mv;
  }
  protected sample(s: Shot, a: Sample) {
    const m = this.mats.march.uniforms, r = this.mats.resolve.uniforms, f = this.flashList, from = this.filled ? this.avg[this.cur] : this.fresh, to = this.avg[1 - this.cur], put = (u: Uniforms, o: Record<string, unknown>) => { for (const k in o) u[k].value = o[k]; };
    (m.u_fl.value as Float32Array).set(f.flatMap((q) => [q.x, q.y, q.z * s.z, q.energy * 0.1]));
    put(m, { u_px: a.px, u_seed: a.seed, u_pix: (2 * s.tan[1]) / a.h, u_steps: s.live ? 260 : 420, u_dt: (s.live ? 0.46 : 0.36) * Math.max(0.6, this.half / 35), u_nf: f.length }); this.pass(this.mats.march, this.size(this.fresh, a.w, a.h));
    put(r, { u_a: this.fresh.textures[0], u_at: this.fresh.textures[1], u_b: from.textures[0], u_bt: from.textures[1], u_was: a.was, u_new: a.fresh, u_far: Math.hypot(...s.eye), u_moved: +s.moved, u_free: +s.fading }); this.pass(this.mats.resolve, this.size(to, a.w, a.h));
    this.cur = 1 - this.cur; this.filled = true;
  }
  protected compose(s: Shot) {
    const g = this.gl; g.setRenderTarget(null); g.setViewport(0, 0, s.w, s.h);
    if (!this.ready) { g.clear(); return; }
    const old = this.old && s.fading && this.mv[2] >= 1; this.u.u_c0.value = old || this.mv[2] < 1 ? this.cloud0.texture : this.cloud.texture; this.u.u_mix.value = old ? 1 - Math.exp(-(s.now - this.fadeAt) / this.tau) : 1; if (!s.fading) this.old = false;
    this.mats.up.uniforms.u_ppk.value = s.h / 2 / s.tan[1] / this.half; this.mats.composite.uniforms.u_t.value = this.avg[this.cur].textures[0]; this.lightning(s);
    g.setRenderTarget(null); g.clear(); this.lens.projectionMatrix.fromArray(s.m); g.render(this.world, this.lens); if (this.fault) throw this.fault;
  }
  /** One bolt: its light on the storm and the ground, then the channel. */
  private lightning(s: Shot) {
    const power = this.power(s.now); this.flare.visible = this.spark.visible = false; if (power <= 0.01 || this.noBolts || !this.bolt) return;
    if (s.now !== Infinity && !this.warm('bolt')) { this.kick(); return; }
    const { id, shape, energy } = this.bolt, k = power * (0.6 + 0.4 * energy), key = `${id}/${this.baked}/${this.view!.clip}/${this.view!.clipYaw}/${s.w}x${s.h}/${Array.from(s.m, (x) => x.toFixed(4))}`, h = Math.min(300, s.h), { glow, flare, spark } = this.mats;
    if (key !== this.lit) { glow.uniforms.u_np.value = shape.lights.length; (glow.uniforms.u_pt.value as Float32Array).set(shape.lights.flat()); this.pass(glow, this.size(this.glowing, Math.max(1, Math.round((s.w * h) / s.h)), h)); this.lit = key; if (this.noBolts) return; }
    flare.uniforms.u_t.value = this.glowing.texture; flare.uniforms.u_k.value = k * (1.2 + 1.9 * s.light.exposure); this.flare.visible = true; if (!shape.lines.length) return;
    if (this.loaded !== `${id}/${this.rev}`) { this.loaded = `${id}/${this.rev}`; this.spark.geometry.dispose(); const b = new InterleavedBuffer(boltVertices(shape, this.half, this.top), 9), q = (this.spark.geometry = new BufferGeometry()); ['a', 'b', 's'].forEach((n, i) => q.setAttribute(n, new InterleavedBufferAttribute(b, 3, i * 3))); q.setDrawRange(0, shape.lines.length * 6); }
    spark.uniforms.u_ppk.value = s.h / 2 / s.tan[1] / this.half; spark.uniforms.u_k.value = Math.min(1.6, k * 2.2); this.spark.visible = true;
  }
  /** Shrink the settled storm layer to a few dozen pixels and look for any that are not clear. */
  protected seen() {
    const w = Math.max(1, this.accW >> 4), h = Math.max(1, this.accH >> 4), px = new Uint8Array(w * h * 4); this.probe.uniforms.u_t.value = this.avg[this.cur].textures[0]; this.probe.uniforms.u_cell.value = [1 / w, 1 / h]; this.pass(this.probe, this.size(this.tiny, w, h));
    this.gl.readRenderTargetPixels(this.tiny, 0, 0, w, h, px); this.gl.setRenderTarget(null); return px.some((x) => x > 5);
  }

  /** Real mode: one bolt after another, newest unseen flash first, then all of them again in turn. Under Reduce Motion one stays lit. */
  protected override plan() {
    const on = this.flashList.length > 0 && !this.dead && !this.noBolts; if (!on) { clearTimeout(this.timer); this.timer = 0; this.bolt = null; return; }
    if (this.calm.matches) { this.pick(this.inView()[0]); return; }
    if (!this.timer) this.timer = setTimeout(() => { this.timer = 0; if (this.flashList.length) { if (!document.hidden && !this.lost && this.ready && performance.now() - this.filmAt > 2000) this.strike(); this.plan(); } }, Math.max(300, this.struck + pause(Math.random()) - performance.now())) as unknown as number;
  }
  /** Flashes inside the picture. The others wait until the camera turns to them. */
  private inView() { const f = this.flashList.filter((q) => { const [x, y] = this.project(q.x, q.y, 0.2); return x > 0.03 && x < 0.97 && y > 0 && y < 1; }); return f.length ? f : this.flashList; }
  private strike() {
    const f = this.inView(), id = (q: Flash) => q.id ?? `${q.x},${q.y}`; let q = f.find((x) => !this.shownIds.has(id(x))); if (!q) { this.shownIds = new Set(this.bolt && f.length > 1 ? [this.bolt.id] : []); q = f.find((x) => !this.shownIds.has(id(x))) ?? f[0]; }
    this.shownIds.add(id(q)); this.pick(q); this.struck = performance.now(); this.kick();
  }
  private pick(q: Flash) { const id = q.id ?? `${q.x},${q.y}`, d = this.last; if (!d || (this.bolt?.id === id && this.loaded === `${id}/${this.rev}`)) return; this.bolt = { id, energy: q.energy, shape: makeBolt(id, q.x * this.half, q.y * this.half, { data: d[0], nx: this.nx, nz: this.nz, half: this.half, top: this.top }) }; }
  /** Brightness of the bolt at this moment. A single finished picture shows it lit. */
  private power(now: number) { return !this.bolt ? 0 : now === Infinity && this.film !== undefined ? (this.film === null ? 0 : this.calm.matches ? 0.6 : filmStrike(this.film).k) : this.calm.matches || now === Infinity ? 0.6 : strokes(now - this.struck); }
  protected override more(now: number) { return !!this.bolt && now - this.struck < STRIKE + 100 && !this.calm.matches; }
  override draw(v: VolumeView, samples = STILL.real, film?: number | null) {
    this.film = film; this.filmAt = performance.now(); this.view = v;
    if (this.flashList.length && this.ready && film !== null) { const n = film === undefined ? -1 : filmStrike(film).n, f = this.inView(); if (!this.bolt || (n >= 0 && (n !== this.filmN || film === 0))) this.pick(f[Math.max(0, n) % f.length]); this.filmN = n; }
    super.draw(v, samples, film);
  }
  protected free() { this.fall?.dispose(); this.shade0.dispose();
    clearTimeout(this.timer); this.turn++; const g = this.gl, c = this.canvas; for (const m of [...Object.values(this.mats), this.probe]) m.dispose(); for (const t of [this.noise, this.cloud, this.cloud0, this.shade, this.fresh, ...this.avg, this.glowing, this.tiny]) t.dispose(); for (const q of [this.quad, this.ground.geometry, this.spark.geometry, this.up.geometry]) q.dispose(); this.vol?.dispose(); for (const k of ['u_h0', 'u_h1', 'u_p0', 'u_p1', 'u_p2']) (this.u[k].value as { dispose(): void } | null)?.dispose(); g.dispose();
    // Browsers allow few live contexts, so hand this one back. But only once the canvas is really gone: a hot reload keeps it, and a killed context would leave the next renderer blank for good.
    setTimeout(() => { if (!c.isConnected) g.forceContextLoss(); });
  }
}
