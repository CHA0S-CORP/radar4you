import { LUT_N, paletteLut } from './palettes';
import { compile, tex2d, type program } from './gl';
import { Stage, refTable, type Sample, type Shot, type VolumeMode } from './stage';
import { COMPOSITE, RESOLVE } from './storm';
import { UP_F, UP_SIZE, UP_V } from './updraft';

const QUAD = `in vec2 a; out vec2 q; void main(){ q=a; gl_Position=vec4(a,0.,1.); }`;
const RAY = `
in vec2 q; layout(location=0) out vec4 o; layout(location=1) out float o_t; uniform highp sampler3D u_v,u_v0; uniform vec3 u_mv; uniform sampler2D u_pal, u_ref; uniform vec3 u_eye,u_r,u_u,u_f; uniform vec2 u_tan,u_px; uniform float u_z,u_th,u_half,u_top,u_seed; uniform vec4 u_cut; uniform bool u_shell,u_same; uniform vec3 u_dim; uniform int u_n,u_nf; uniform vec4 u_fl[16];
vec3 tc(vec3 p){ return vec3(p.xy*.5+.5, p.z/u_z); }
/* Between two scans the last one moves on along the storm's track while it turns into the new one */
vec3 was(vec3 k){ return k-vec3(u_mv.xy*u_mv.z,0.); } vec3 will(vec3 k){ return k+vec3(u_mv.xy*(1.-u_mv.z),0.); }
float den(vec3 p){ vec3 k=tc(p); return u_mv.z>=1.?texture(u_v,k).r:mix(texture(u_v0,was(k)).r,texture(u_v,will(k)).r,u_mv.z); }
/* The painted field uses 0 for "no data", so blend by hand and leave the empty corners out */
float field(vec3 p){ vec3 c=clamp(will(tc(p)),0.,1.)*u_dim-.5, i=floor(c), f=c-i; float s=0., w=0.; for(int k=0;k<8;k++){ ivec3 e=ivec3(k&1,(k>>1)&1,k>>2); float g=texelFetch(u_v,clamp(ivec3(i)+e,ivec3(0),ivec3(u_dim)-1),0).g; if(g>.002){ vec3 m=mix(1.-f,f,vec3(e)); float q=m.x*m.y*m.z; s+=g*q; w+=q; } } return w>.05?s/w:0.; }
vec3 paint(vec3 p,float d){ if(u_same) return texelFetch(u_ref,ivec2(int(clamp(d,0.,1.)*1023.),0),0).rgb;
  float g=u_shell?field(p):texelFetch(u_v,ivec3(clamp(will(tc(p)),0.,.999)*u_dim),0).g; if(g<.002) return vec3(.42,.45,.58); return texelFetch(u_pal,ivec2(int((g*255.-1.)/254.*1023.),0),0).rgb; }
vec3 nrm(vec3 p){ vec3 e=vec3(2./u_dim.x*1.4,2./u_dim.y*1.4,u_z/u_dim.z); vec3 n=vec3(den(p-vec3(e.x,0,0))-den(p+vec3(e.x,0,0)),den(p-vec3(0,e.y,0))-den(p+vec3(0,e.y,0)),den(p-vec3(0,0,e.z))-den(p+vec3(0,0,e.z))); return length(n)<1e-4?vec3(0,0,1):normalize(n); }
vec3 bolts(vec3 p){ float s=0.; for(int i=0;i<u_nf;i++){ vec3 d=(p-u_fl[i].xyz)*vec3(u_half,u_half,u_top/u_z); float r=dot(d,d); s+=u_fl[i].w*(exp(-r/9.)*.9+exp(-sqrt(r)/5.)*.3); } return vec3(.74,.8,1.)*s/(1.+.8*s); }
void main(){
  vec2 qq=q+u_px; vec3 d=normalize(u_f+qq.x*u_tan.x*u_r+qq.y*u_tan.y*u_u), lo=(vec3(-1.,-1.,0.)-u_eye)/d, hi=(vec3(1.,1.,u_z)-u_eye)/d, a=min(lo,hi), b=max(lo,hi);
  float t0=max(max(a.x,a.y),max(a.z,0.)), t1=min(b.x,min(b.y,b.z)), cd=dot(d.xy,u_cut.xy), ce=u_cut.z-dot(u_eye.xy,u_cut.xy);
  if(u_cut.w>0.){ if(cd>0.) t0=max(t0,ce/cd); else if(cd<0.) t1=min(t1,ce/cd); }
  o=vec4(0.); o_t=0.; if(t1<=t0) return; float tw=0.;
  float dt=(t1-t0)/float(u_n), j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+u_seed*.61803399), t=t0+dt*j;
  vec3 L=normalize(vec3(-.5,-.35,.8)), acc=vec3(0.); float al=0.;
  if(u_shell&&den(u_eye+d*(t0+1e-4))>=u_th){ vec3 p=u_eye+d*(t0+1e-4); o=vec4(paint(p,den(p))*.92,1.); o_t=t0; return; } /* cut open by a wall or the slice: show the inside, evenly lit */
  for(int i=0;i<u_n;i++,t+=dt){
    vec3 p=u_eye+d*t; float v=den(p);
    if(u_shell){ if(v>=u_th){ float x=max(t-dt,t0),y=t; for(int k=0;k<7;k++){ float m=(x+y)*.5; if(den(u_eye+d*m)>=u_th) y=m; else x=m; } p=u_eye+d*y; o_t=y; vec3 n=nrm(p);
        float df=max(dot(n,L),0.), rim=pow(1.-max(dot(n,-d),0.),3.), sh=smoothstep(0.,u_z*.7,p.z); acc=paint(p,u_th+.004)*(.34+.2*sh+.62*df)+vec3(1.,.71,.56)*rim*.28; al=1.; break; } }
    else if(v>u_th){ float e=(v-u_th)/(1.-u_th), k=1.-exp(-(.018+e*e*2.6)*dt*60.); vec3 n=nrm(p); vec3 c=paint(p,v)*(.5+.6*max(dot(n,L),0.)); if(u_nf>0) c+=bolts(p); acc+=(1.-al)*k*c; tw+=(1.-al)*k*t; al+=(1.-al)*k; if(al>.98) break; }
  }
  o=vec4(acc,al); if(!u_shell&&al>.002) o_t=tw/al;
}`;
const FLV = `in vec3 a; uniform mat4 u_m; out vec2 w; void main(){ w=a.xy; gl_Position=u_m*vec4(a,1.); }`;
const FLF = `in vec2 w; out vec4 o; uniform highp sampler3D u_v,u_v0; uniform vec3 u_mv; uniform sampler2D u_ref; uniform vec4 u_c; uniform bool u_floor;
void main(){ if(!u_floor){ o=vec4(u_c.rgb*u_c.a,u_c.a); return; } vec3 k=vec3(w*.5+.5,.01); float d=u_mv.z>=1.?texture(u_v,k).r:mix(texture(u_v0,k-vec3(u_mv.xy*u_mv.z,0.)).r,texture(u_v,k+vec3(u_mv.xy*(1.-u_mv.z),0.)).r,u_mv.z); vec3 g=vec3(.106,.122,.188); if(d>.16){ vec4 c=texelFetch(u_ref,ivec2(int(d*1023.),0),0); g=mix(g,c.rgb*.62,c.a); } o=vec4(g,1.); }`;

type Prog = ReturnType<typeof program>;
type Kind = 'ray' | 'flat' | 'resolve' | 'composite' | 'up';

/** The Shell and Cloud views. The Real view is in real3d.ts. */
export class VolumeRenderer extends Stage {
  gl: WebGL2RenderingContext;
  private p = new Map<string, Prog>(); private pending = new Map<Kind, ReturnType<typeof compile>>(); private tex = new Map<string, WebGLTexture>(); private vao = new Map<string, WebGLVertexArrayObject>(); private size = new Map<string, string>(); private lineBuf: WebGLBuffer | null = null; private upBuf: WebGLBuffer | null = null; private marchFb: WebGLFramebuffer | null = null; private accFb: WebGLFramebuffer | null = null; private nLine = 0; private nFrame = 0; private cur = 0;

  constructor(canvas: HTMLCanvasElement) {
    super(canvas); const gl = (this.gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true })!);
    if (!gl) throw new Error('3D needs WebGL 2, which this browser has turned off.');
    this.begin();
  }
  protected gone() { return this.gl.isContextLost(); }
  protected build() {
    const gl = this.gl; for (const x of [this.p, this.pending, this.tex, this.vao, this.size]) x.clear(); this.cur = 0;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.marchFb = gl.createFramebuffer(); this.accFb = gl.createFramebuffer();
    const vao = (k: string, n: number, data: Float32Array) => { const v = gl.createVertexArray()!, b = gl.createBuffer()!; gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); this.vao.set(k, v); return b; };
    vao('quad', 2, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); vao('floor', 3, new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0])); this.lineBuf = vao('lines', 3, new Float32Array(6));
    this.upBuf = vao('up', 3, new Float32Array(UP_SIZE)); [3, 3, 4].forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, UP_SIZE * 4, i * 12); });
  }
  private start(k: Kind) {
    let c = this.pending.get(k); if (c || this.p.has(k)) return c;
    c = compile(this.gl, k === 'up' ? UP_V.replace(/in (vec\d) ([abs]);/g, (_, t: string, n: string) => `layout(location=${'abs'.indexOf(n)}) in ${t} ${n};`) : (k === 'flat' ? FLV : QUAD).replace(/^in vec/, 'layout(location=0) in vec'), { ray: RAY, flat: FLF, resolve: RESOLVE, composite: COMPOSITE, up: UP_F }[k]); this.pending.set(k, c); return c;
  }
  private prog(k: Kind) {
    let p = this.p.get(k); if (!p) { p = this.start(k)!.finish(); this.pending.delete(k); this.p.set(k, p); }
    this.gl.useProgram(p.p); return p;
  }
  protected built(_: VolumeMode) { const need: Kind[] = ['flat', 'resolve', 'composite', 'ray']; need.forEach((k) => this.start(k)); return need.every((k) => this.p.has(k) || this.pending.get(k)!.done()); }
  private t(k: string) { let t = this.tex.get(k); if (!t) this.tex.set(k, (t = this.gl.createTexture()!)); return t; }
  private bind(unit: number, target: number, k: string) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, this.t(k)); }
  protected upload() {
    const gl = this.gl, [data, nx, nz, , , paint, ref] = this.last!, a = this.tex.get('vol'), b = this.tex.get('vol0'); if (a && this.next) { this.tex.set('vol0', a); if (b) this.tex.set('vol', b); else this.tex.delete('vol'); }
    this.bind(0, gl.TEXTURE_3D, 'vol'); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, nx, nx, nz, 0, gl.RG, gl.UNSIGNED_BYTE, data);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE1); tex2d(gl, this.t('pal'), gl.RGBA8, LUT_N, 1, gl.RGBA, gl.UNSIGNED_BYTE, paletteLut(paint), gl.NEAREST);
    gl.activeTexture(gl.TEXTURE2); tex2d(gl, this.t('ref'), gl.RGBA8, LUT_N, 1, gl.RGBA, gl.UNSIGNED_BYTE, refTable(ref), gl.NEAREST);
  }
  protected uploadLines() {
    const f: number[] = [], segs = this.lines; // The frame is unit height; the matrix stretches it
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.push(x, y, 0, x, y, 1);
    for (const h of [0, 1]) f.push(-1, -1, h, 1, -1, h, 1, -1, h, 1, 1, h, 1, 1, h, -1, 1, h, -1, 1, h, -1, -1, h);
    this.nLine = segs.length / 3; this.nFrame = f.length / 3;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.lineBuf); this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([...segs, ...f]), this.gl.STATIC_DRAW);
  }
  protected uploadRibbons() { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.upBuf); gl.bufferData(gl.ARRAY_BUFFER, this.ribbons, gl.STATIC_DRAW); }
  /** Shrink the settled storm layer to a few dozen pixels and look for any that are not clear. */
  protected seen() {
    const gl = this.gl, k = `acc${this.cur}`, level = Math.min(5, Math.floor(Math.log2(Math.max(this.accW, this.accH)))), w = Math.max(1, this.accW >> level), h = Math.max(1, this.accH >> level);
    this.bind(7, gl.TEXTURE_2D, k); gl.generateMipmap(gl.TEXTURE_2D); this.bind(7, gl.TEXTURE_2D, 'none');
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.t(k), level);
    let any = true; if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      const px = this.hdr ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, this.hdr ? gl.FLOAT : gl.UNSIGNED_BYTE, px);
      const least = this.hdr ? 0.02 : 5; any = false; for (let i = 3; i < px.length && !any; i += 4) any = px[i] > least;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); return any;
  }

  private cam(p: Prog, s: Shot) { const gl = this.gl; gl.uniform3f(p.u('u_eye'), ...s.eye); gl.uniform3f(p.u('u_r'), ...s.r); gl.uniform3f(p.u('u_u'), ...s.u); gl.uniform3f(p.u('u_f'), ...s.look); gl.uniform2f(p.u('u_tan'), ...s.tan); }
  protected sample(s: Shot, a: Sample) {
    const gl = this.gl, v = this.view!; gl.disable(gl.DEPTH_TEST); this.target(this.marchFb!, 'new', a.w, a.h); gl.viewport(0, 0, a.w, a.h); gl.disable(gl.BLEND);
    const p = this.prog('ray'); this.cam(p, s); gl.uniform2f(p.u('u_px'), ...a.px); gl.uniform1f(p.u('u_seed'), a.seed); gl.uniform4f(p.u('u_cut'), ...this.cut()); gl.uniform1f(p.u('u_z'), s.z); gl.uniform1f(p.u('u_half'), this.half); gl.uniform1f(p.u('u_top'), this.top);
    const fl = v.mode === 'shell' ? [] : this.flashList; gl.uniform1i(p.u('u_nf'), fl.length); if (fl.length) gl.uniform4fv(p.u('u_fl'), new Float32Array(fl.flatMap((q, i) => [q.x, q.y, q.z * s.z, q.energy * this.glow(i, s.now)])));
    this.bind(0, gl.TEXTURE_3D, 'vol'); this.bind(1, gl.TEXTURE_2D, 'pal'); this.bind(2, gl.TEXTURE_2D, 'ref'); this.bind(3, gl.TEXTURE_3D, this.tex.has('vol0') ? 'vol0' : 'vol'); gl.uniform1i(p.u('u_v0'), 3); gl.uniform3f(p.u('u_mv'), ...this.mv); gl.uniform1i(p.u('u_v'), 0); gl.uniform1i(p.u('u_pal'), 1); gl.uniform1i(p.u('u_ref'), 2);
    gl.uniform1i(p.u('u_n'), s.live ? 130 : 220); gl.uniform1f(p.u('u_th'), (v.threshold + 10) / 90); gl.uniform1i(p.u('u_shell'), +(v.mode === 'shell')); gl.uniform1i(p.u('u_same'), +this.same); gl.uniform3f(p.u('u_dim'), this.nx, this.nx, this.nz); this.quad();
    const from = `acc${this.cur}`, to = `acc${1 - this.cur}`; this.target(this.accFb!, to, a.w, a.h); const q = this.prog('resolve'); this.cam(q, s);
    for (const [i, k, u] of [[7, 'new', 'u_a'], [8, 'new.t', 'u_at'], [9, this.tex.has(from) ? from : 'new', 'u_b'], [10, this.tex.has(from) ? `${from}.t` : 'new.t', 'u_bt']] as const) { this.bind(i, gl.TEXTURE_2D, k); gl.uniform1i(q.u(u), i); }
    gl.uniformMatrix4fv(q.u('u_was'), false, a.was); gl.uniform1f(q.u('u_new'), a.fresh); gl.uniform1f(q.u('u_far'), Math.hypot(...s.eye)); gl.uniform1i(q.u('u_moved'), +s.moved); gl.uniform1i(q.u('u_free'), +s.fading); this.quad(); this.cur = 1 - this.cur;
  }
  protected compose(s: Shot) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, s.w, s.h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clearColor(0.078, 0.09, 0.149, 1); gl.clear(gl.COLOR_BUFFER_BIT); if (!this.ready) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const q = this.prog('flat'); this.bind(0, gl.TEXTURE_3D, 'vol'); this.bind(2, gl.TEXTURE_2D, 'ref'); gl.uniform1i(q.u('u_v'), 0); gl.uniform1i(q.u('u_ref'), 2); this.bind(3, gl.TEXTURE_3D, this.tex.has('vol0') ? 'vol0' : 'vol'); gl.uniform1i(q.u('u_v0'), 3); gl.uniform3f(q.u('u_mv'), ...this.mv); gl.uniformMatrix4fv(q.u('u_m'), false, s.m);
    gl.uniform1i(q.u('u_floor'), 1); gl.bindVertexArray(this.vao.get('floor')!); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.uniform1i(q.u('u_floor'), 0); gl.bindVertexArray(this.vao.get('lines')!); gl.uniform4f(q.u('u_c'), 0.8, 0.83, 0.92, 0.5); gl.drawArrays(gl.LINES, 0, this.nLine); gl.uniform4f(q.u('u_c'), 0.5, 0.53, 0.68, 0.4); gl.drawArrays(gl.LINES, this.nLine, this.nFrame);
    const c = this.prog('composite'); this.bind(7, gl.TEXTURE_2D, `acc${this.cur}`); gl.uniform1i(c.u('u_t'), 7); gl.uniform1i(c.u('u_hdr'), 0); this.quad();
    // Over the storm, not in it: it could not be seen inside
    if (this.ribbons.length) { const p = this.prog('up'); gl.bindVertexArray(this.vao.get('up')!); gl.uniformMatrix4fv(p.u('u_m'), false, s.m); gl.uniform2f(p.u('u_size'), s.w, s.h); gl.uniform1f(p.u('u_ppk'), s.h / 2 / s.tan[1] / this.half); gl.drawArrays(gl.TRIANGLES, 0, this.ribbons.length / UP_SIZE); }
    gl.bindVertexArray(null);
  }
  /** Bind a color and distance buffer pair of this size, creating them when the size is new. */
  private target(fb: WebGLFramebuffer, k: string, w: number, h: number) {
    const gl = this.gl; for (const i of [7, 8, 9, 10]) this.bind(i, gl.TEXTURE_2D, 'none');
    if (this.size.get(k) !== `${w}x${h}`) {
      this.size.set(k, `${w}x${h}`);
      for (const [name, a, b, c] of [[k, this.hdr ? gl.RGBA16F : gl.RGBA8, gl.RGBA, this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE], [`${k}.t`, this.hdr ? gl.R16F : gl.R8, gl.RED, this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE]] as const) {
        this.bind(7, gl.TEXTURE_2D, name); gl.texImage2D(gl.TEXTURE_2D, 0, a, w, h, 0, b, c, null);
        for (const [q, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, q, x);
      }
      this.bind(7, gl.TEXTURE_2D, 'none');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.t(k), 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.t(`${k}.t`), 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  }
  private quad() { const gl = this.gl; gl.bindVertexArray(this.vao.get('quad')!); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  protected free() {
    const { gl, canvas } = this; for (const t of this.tex.values()) gl.deleteTexture(t); for (const p of this.p.values()) gl.deleteProgram(p.p); for (const v of this.vao.values()) gl.deleteVertexArray(v); for (const f of [this.marchFb, this.accFb]) gl.deleteFramebuffer(f);
    // Browsers allow few live contexts, so hand this one back. But only once the canvas is really gone: a hot reload keeps it, and a killed context would leave the next renderer blank for good.
    setTimeout(() => { if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext(); });
  }
}
