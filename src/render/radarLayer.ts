import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import type { FieldGrid } from '../radar/types';
import { levelFor, type Mosaic } from '../radar/mosaic';
import { D2R, rangeAz, slantRange } from '../radar/geo';
import { LUT_BINS } from '../radar/level2';
import { LUT_N, nativeRange, paletteLut, type Palette } from './palettes';
import { program, tex2d } from './gl';

/** Range within which a radar owns the picture; past it the nearest other radar or the national mosaic takes over. */
export const COVER = 230;
/** Range a radar really covers with this product. Airport radars see wind to about 90 km only. */
export const reach = (g: { first: number; gates: number; spacing: number }) => Math.min(COVER, g.first + g.gates * g.spacing);
/** Up to this share of its reach the selected radar is shown alone. From there to the edge it fades into its surroundings, because its beam is high up by then and sees less than they do. */
export const CORE = 0.65;
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How much of the picture belongs to the selected radar at this distance. */
export const share = (s: number, r: number) => 1 - smooth(CORE * r, r, s);
/** Say of another radar at this distance, against 1 for the national map. */
export const say = (s: number, r: number) => 50 * Math.max(0, 1 - s / r) ** 4;
/** Whose value to read out where sources are blended: the one that adds most to the color there. Null when none sees anything. */
export function leader(main: { s: number; r: number; sees: boolean } | null, near: { s: number; r: number; sees: boolean }[], national: boolean | null): 'main' | 'national' | number | null {
  const m = main ? share(main.s, main.r) : 0, own = main?.sees ? m : 0, back: ['main' | 'national' | number, number][] = near.map((n, i) => [i, n.sees ? say(n.s, n.r) : 0]);
  if (national !== null) back.push(['national', national ? 1 - m : 0]); else back.push(['main', main?.sees ? 1 - m : 0]);
  const sum = back.reduce((k, [, w]) => k + w, 0), parts = new Map<'main' | 'national' | number, number>([['main', own]]); if (sum > 0) for (const [k, w] of back) parts.set(k, (parts.get(k) ?? 0) + ((1 - own) * w) / sum);
  const [k, w] = [...parts].sort((a, b) => b[1] - a[1])[0]; return w > 0 ? k : null;
}
const SITES = 14;
const VS = `in vec2 a; uniform mat4 u_m; uniform vec4 u_box; out vec2 v; void main(){ v=mix(u_box.xy,u_box.zw,a*.5+.5); gl_Position=u_m*vec4(v,0.,1.); }`;
const HEAD = `in vec2 v; layout(location=0) out vec4 o; layout(location=1) out float o_w; uniform int u_mix; const float PI=3.14159265358979;
uniform vec4 u_c[${SITES}]; uniform int u_nc; uniform float u_my, u_lon;
float latAt(){ return 2.*atan(exp(PI*(1.-2.*(u_my+v.y))))-PI/2.; }
float share(float s,float r){ return 1.-smoothstep(${CORE}*r,r,s); }
vec3 unit(float lat,float lon){ return vec3(cos(lat)*cos(lon),cos(lat)*sin(lon),sin(lat)); }`;
const FS = `${HEAD}
uniform highp usampler2D u_data; uniform sampler2D u_lut; uniform sampler2D u_pal;
uniform float u_lat, u_el, u_first, u_space, u_scale, u_off, u_lo, u_hi, u_alpha, u_reach; uniform int u_gates, u_n, u_me; uniform bool u_smooth, u_flat, u_back, u_fill;
uniform vec2 u_sm; uniform vec4 u_rf;
const float R=6371., RE=8494.6667;
uint raw(int g,int r){ if(g<0||g>=u_gates) return 0u; return texelFetch(u_data, ivec2(g,(r+u_n)%u_n),0).r; }
void main(){
  float lat=latAt(), dl=v.x*2.*PI, sl=sin(dl*.5), dp=lat-u_lat, sp=sin(dp*.5);
  float h=sp*sp+cos(u_lat)*cos(lat)*sl*sl, s=2.*R*asin(min(1.,sqrt(h)));
  // Depth decides who owns a pixel: the selected radar, else the nearest one that sees something there
  gl_FragDepth=u_me==0? 0. : .1+.8*s/${COVER}.; o_w=1.;
  // Blended: 1 adds to the surroundings by weight, 2 makes room for the selected radar, 3 puts it there
  float mx=1.; if(u_mix>0){ if(u_me>0) mx=50.*pow(max(0.,1.-s/u_reach),4.); else { mx=share(s,u_reach); if(u_mix==1) mx=1.-mx; } if(mx<=0.) discard; }
  else if(u_nc>0){
    vec3 p=unit(lat,u_lon+dl); bool mine=s<u_reach;
    if(u_me==0){ if(!mine){ if(u_back) discard; for(int i=1;i<u_nc;i++) if(dot(p,u_c[i].xyz)>u_c[i].w) discard; } }
    else if(!mine) discard;
    else if(!u_fill){ if(dot(p,u_c[0].xyz)>u_c[0].w) discard; float d=dot(p,u_c[u_me].xyz); for(int i=1;i<u_nc;i++) if(i!=u_me&&dot(p,u_c[i].xyz)>max(d,u_c[i].w)) discard; }
  }
  float az=atan(sin(dl)*cos(lat), sin(dp)+2.*sin(u_lat)*cos(lat)*sl*sl); if(az<0.) az+=2.*PI;
  float p=s/RE, r=u_flat? s : RE*sin(p)/cos(u_el+p);
  float g=(r-u_first)/u_space;
  if(g<-.5||g>float(u_gates)) discard;
  float f=texelFetch(u_lut, ivec2(min(int(az/(2.*PI)*${LUT_BINS}.),${LUT_BINS - 1}),0),0).r;
  if(f<0.) discard;
  uint c=raw(int(floor(g+.5)), int(floor(f+.5)));
  if(c==0u) discard;
  if(u_mix==2){ o=vec4(0.,0.,0.,mx); return; }
  if(c==1u){ o=vec4(u_rf.rgb*u_rf.a,u_rf.a)*u_alpha; return; }
  float val=(float(c)-u_off)/u_scale;
  if(u_smooth){
    float g0=floor(g), r0=floor(f), fg=g-g0, fr=f-r0, sum=0., w=0.;
    for(int j=0;j<2;j++) for(int i=0;i<2;i++){ uint q=raw(int(g0)+i,int(r0)+j); if(q>1u){ float k=(i==0?1.-fg:fg)*(j==0?1.-fr:fr); sum+=k*(float(q)-u_off)/u_scale; w+=k; } }
    if(w>.01) val=sum/w;
  }
  val-=dot(u_sm, vec2(sin(az),cos(az)));
  vec4 k=texelFetch(u_pal, ivec2(int(clamp((val-u_lo)/(u_hi-u_lo),0.,1.)*${LUT_N - 1}.+.5),0),0);
  o=vec4(k.rgb*k.a,k.a)*u_alpha*mx; o_w=mx;
}`;
const MS = `${HEAD}
uniform highp usampler2D u_data; uniform sampler2D u_pal; uniform float u_dlat, u_dlon, u_lo, u_hi, u_alpha, u_scale, u_off; uniform vec2 u_cell; uniform int u_level; uniform bool u_smooth; uniform float u_reach;
void main(){
  float lat=latAt(), dl=v.x*2.*PI, mx=1.; o_w=1.;
  if(u_mix>0){ if(u_c[0].w<=1.){ mx=1.-share(6371.*acos(clamp(dot(unit(lat,u_lon+dl),u_c[0].xyz),-1.,1.)),u_reach); if(mx<=0.) discard; } }
  else if(u_nc>0){ vec3 p=unit(lat,u_lon+dl); for(int i=0;i<u_nc;i++) if(dot(p,u_c[i].xyz)>u_c[i].w) discard; }
  ivec2 n=textureSize(u_data,u_level); float k=float(1<<u_level);
  vec2 q=vec2(u_dlon+degrees(dl),u_dlat-degrees(lat))/(u_cell*k);
  if(q.x<0.||q.y<0.||q.x>=float(n.x)||q.y>=float(n.y)) discard;
  uint c=texelFetch(u_data,ivec2(q),u_level).r; if(c==0u) discard;
  float val=(float(c)-u_off)/u_scale;
  if(u_smooth){ vec2 b=q-.5, f=fract(b); float s=0.,w=0.; for(int j=0;j<2;j++) for(int i=0;i<2;i++){ uint t=texelFetch(u_data,clamp(ivec2(floor(b))+ivec2(i,j),ivec2(0),n-1),u_level).r; if(t>0u){ float z=(i==0?1.-f.x:f.x)*(j==0?1.-f.y:f.y); s+=z*(float(t)-u_off)/u_scale; w+=z; } } if(w>.01) val=s/w; }
  vec4 z=texelFetch(u_pal, ivec2(int(clamp((val-u_lo)/(u_hi-u_lo),0.,1.)*${LUT_N - 1}.+.5),0),0);
  o=vec4(z.rgb*z.a,z.a)*u_alpha*mx; o_w=mx;
}`;

const CS = `in vec2 v; out vec4 o; uniform sampler2D u_img; uniform float u_alpha; void main(){ o=texelFetch(u_img,ivec2(gl_FragCoord.xy),0)*u_alpha; }`;
/** The surroundings, evened out by the weights that went in. A lone weak edge fades to nothing when there is a national map to say so. */
const JS = `in vec2 v; out vec4 o; uniform sampler2D u_img, u_sum; uniform float u_least; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); float w=texelFetch(u_sum,p,0).r; if(w<=0.) discard; o=texelFetch(u_img,p,0)/(w+u_least); }`;
export interface RadarStyle { palette: Palette; smooth: boolean; opacity: number; motion: { u: number; v: number } | null; /** Blend with other radars, and let them show through where the nearest one sees nothing. Not for wind, whose sign depends on the radar. */ fill?: boolean }
interface Tex { data: WebGLTexture; lut: WebGLTexture }
const merc = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2)) / Math.PI) / 2;

export class RadarLayer implements CustomLayerInterface {
  id = 'radar'; type = 'custom' as const; renderingMode = '2d' as const;
  grid: FieldGrid | null = null; near: FieldGrid[] = []; mosaic: Mosaic | null = null; style: RadarStyle | null = null;
  private map?: MlMap; private gl!: WebGL2RenderingContext; private prog!: ReturnType<typeof program>; private mprog!: ReturnType<typeof program>;
  private vao!: WebGLVertexArrayObject; private tPal!: WebGLTexture; private tMos: WebGLTexture | null = null; private texs = new Map<FieldGrid, Tex>();
  private cprog!: ReturnType<typeof program>; private fbo!: WebGLFramebuffer; private img!: WebGLTexture; private deep!: WebGLRenderbuffer; private imgSize = '';
  /** Blending needs pictures with fractions finer than a color has. Without them the sources meet at a line. */ private jprog!: ReturnType<typeof program>; private mixFbo: WebGLFramebuffer | null = null; private mixImg!: WebGLTexture; private mixSum!: WebGLTexture; private mixSize = ''; private canMix = false;
  private palFor: Palette | null = null; private mosFor: Mosaic | null = null; private mosBase = 0;

  onAdd(map: MlMap, ctx: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = (this.gl = ctx as WebGL2RenderingContext);
    this.map = map; this.prog = program(gl, VS, FS); this.mprog = program(gl, VS, MS); this.cprog = program(gl, VS, CS); this.jprog = program(gl, VS, JS); this.canMix = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')); this.mixFbo = gl.createFramebuffer(); this.mixImg = gl.createTexture()!; this.mixSum = gl.createTexture()!; this.mixSize = ''; this.fbo = gl.createFramebuffer()!; this.img = gl.createTexture()!; this.deep = gl.createRenderbuffer()!; this.imgSize = ''; this.palFor = null; this.mosFor = null; this.texs.clear();
    this.vao = gl.createVertexArray()!; gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const q of [this.prog, this.mprog]) gl.bindAttribLocation(q.p, 0, 'a');
    const a = gl.getAttribLocation(this.prog.p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    this.tPal = gl.createTexture()!; this.tMos = gl.createTexture();
  }
  set(grid: FieldGrid | null, near: FieldGrid[], mosaic: Mosaic | null, style: RadarStyle) { this.grid = grid; this.near = near.slice(0, SITES - 1); this.mosaic = mosaic; this.style = style; this.map?.triggerRepaint(); }

  private textures(g: FieldGrid): Tex {
    const { gl } = this; let t = this.texs.get(g); if (t) return t;
    t = { data: gl.createTexture()!, lut: gl.createTexture()! }; const wide = g.data instanceof Uint16Array;
    gl.activeTexture(gl.TEXTURE0); tex2d(gl, t.data, wide ? gl.R16UI : gl.R8UI, g.gates, g.n, gl.RED_INTEGER, wide ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE, g.data, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE1); tex2d(gl, t.lut, gl.R32F, LUT_BINS, 1, gl.RED, gl.FLOAT, g.lut, gl.NEAREST);
    this.texs.set(g, t); return t;
  }
  private bind(i: number, t: WebGLTexture) { this.gl.activeTexture(this.gl.TEXTURE0 + i); this.gl.bindTexture(this.gl.TEXTURE_2D, t); }
  /** Matrix is re-based to a local origin in double precision so deep zooms do not jitter. */
  private matrix(s: ArrayLike<number>, mx: number, my: number) { const m = Array.from(s); for (let i = 0; i < 4; i++) m[12 + i] = s[i] * mx + s[4 + i] * my + s[12 + i]; return new Float32Array(m); }

  render(_: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const { gl, grid, style: st, mosaic } = this;
    if (!st) return;
    const main = args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, list = grid ? [grid, ...this.near] : this.near;
    for (const [g, t] of this.texs) if (!list.includes(g)) { gl.deleteTexture(t.data); gl.deleteTexture(t.lut); this.texs.delete(g); }
    if (!list.length && !mosaic) return;
    if (this.palFor !== st.palette) { gl.activeTexture(gl.TEXTURE2); tex2d(gl, this.tPal, gl.RGBA8, LUT_N, 1, gl.RGBA, gl.UNSIGNED_BYTE, paletteLut(st.palette), gl.NEAREST); this.palFor = st.palette; }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    const [lo, hi] = nativeRange(st.palette), wide = !!mosaic || this.near.length > 0;
    // Slot 0 is always the selected radar, even before its scan arrives
    const centres = new Float32Array(SITES * 4).fill(2), own = (wide ? (grid ? list : [null, ...this.near]) : []) as (FieldGrid | null)[];
    own.forEach((g, i) => { if (!g) return; const a = g.site.lat * D2R, b = g.site.lon * D2R; centres.set([Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(reach(g) / 6371)], i * 4); });
    // Several sources are drawn off screen, each pixel by one of them only, then placed on the map in one go so opacity stays even
    const target = wide ? (gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null) : null, view = wide ? (gl.getParameter(gl.VIEWPORT) as Int32Array) : null;
    if (view) {
      const w = view[0] + view[2], h = view[1] + view[3]; gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      if (this.imgSize !== `${w}x${h}`) { gl.activeTexture(gl.TEXTURE3); tex2d(gl, this.img, gl.RGBA8, w, h, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.img, 0); gl.bindRenderbuffer(gl.RENDERBUFFER, this.deep); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.deep); this.imgSize = `${w}x${h}`; }
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthRange(0, 1); gl.depthFunc(gl.LESS); gl.clearDepth(1); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    const alpha = wide ? 1 : st.opacity, mix = !!view && !!st.fill && this.mixReady(view[0] + view[2], view[1] + view[3]);
    if (mix) { gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const { p, u } = this.prog; gl.useProgram(p);
    gl.uniform1i(u('u_data'), 0); gl.uniform1i(u('u_lut'), 1); gl.uniform1i(u('u_pal'), 2);
    gl.uniform4fv(u('u_c[0]'), centres); gl.uniform1i(u('u_nc'), own.length); gl.uniform1i(u('u_back'), +!!mosaic);
    const radar = (g: FieldGrid, how: number) => {
      gl.useProgram(p); gl.uniform1i(u('u_mix'), how); const t = this.textures(g); this.bind(0, t.data); this.bind(1, t.lut); this.bind(2, this.tPal);
      const lat = g.site.lat * D2R, mx = (g.site.lon + 180) / 360, my = merc(g.site.lat), me = own.indexOf(g);
      const e = (Math.min(me > 0 ? reach(g) + 2 : 470, g.first + g.gates * g.spacing) / 40075) / Math.cos(Math.min(1.4, Math.abs(lat) + 0.08));
      gl.uniformMatrix4fv(u('u_m'), false, this.matrix(main, mx, my)); gl.uniform4f(u('u_box'), -e, -e, e, e);
      for (const [k, v] of Object.entries({ u_my: my, u_lon: g.site.lon * D2R, u_lat: lat, u_el: g.el * D2R, u_first: g.first, u_space: g.spacing, u_scale: g.scale, u_off: g.offset, u_lo: lo, u_hi: hi, u_alpha: alpha, u_reach: reach(g) })) gl.uniform1f(u(k), v);
      gl.uniform1i(u('u_fill'), +!!st.fill); gl.uniform1i(u('u_me'), Math.max(0, me)); gl.uniform1i(u('u_gates'), g.gates); gl.uniform1i(u('u_n'), g.n); gl.uniform1i(u('u_smooth'), +st.smooth); gl.uniform1i(u('u_flat'), +(g.tilt < 0));
      gl.uniform2f(u('u_sm'), st.motion?.u ?? 0, st.motion?.v ?? 0);
      const rf = st.palette.rf; gl.uniform4f(u('u_rf'), rf[0] / 255, rf[1] / 255, rf[2] / 255, (rf[3] ?? 255) / 255);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    if (mix) {
      for (const g of this.near) radar(g, 1);
      if (mosaic) this.drawMosaic(mosaic, main, centres, own.length, st, lo, hi, grid ? reach(grid) : COVER); else if (grid) radar(grid, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.disable(gl.BLEND); const j = this.jprog; gl.useProgram(j.p); this.bind(3, this.mixImg); this.bind(4, this.mixSum); gl.uniform1i(j.u('u_img'), 3); gl.uniform1i(j.u('u_sum'), 4); gl.uniform1f(j.u('u_least'), mosaic ? 0.1 : 0); this.fullScreen(j); gl.enable(gl.BLEND);
      if (grid) { gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); radar(grid, 2); gl.blendFunc(gl.ONE, gl.ONE); radar(grid, 3); }
    } else { for (const g of list) radar(g, 0); if (mosaic) this.drawMosaic(mosaic, main, centres, own.length, st, lo, hi, 0); }
    if (view) {
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(view[0], view[1], view[2], view[3]); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const c = this.cprog; gl.useProgram(c.p); this.bind(3, this.img); gl.uniform1i(c.u('u_img'), 3); gl.uniform1f(c.u('u_alpha'), st.opacity); this.fullScreen(c);
    }
    gl.bindVertexArray(null);
  }
  private fullScreen({ u }: ReturnType<typeof program>) { const { gl } = this; gl.uniform4f(u('u_box'), -1, -1, 1, 1); gl.uniformMatrix4fv(u('u_m'), false, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  /** Binds the picture that sources are added up in. False when this device cannot. */
  private mixReady(w: number, h: number) {
    const { gl } = this; if (!this.canMix) return false; gl.bindFramebuffer(gl.FRAMEBUFFER, this.mixFbo);
    if (this.mixSize !== `${w}x${h}`) {
      gl.activeTexture(gl.TEXTURE3); tex2d(gl, this.mixImg, gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, null, gl.NEAREST); tex2d(gl, this.mixSum, gl.R16F, w, h, gl.RED, gl.HALF_FLOAT, null, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.mixImg, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.mixSum, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); this.mixSize = `${w}x${h}`;
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { this.canMix = false; gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); return false; }
    }
    return true;
  }
  private drawMosaic(m: Mosaic, main: ArrayLike<number>, centres: Float32Array, n: number, st: RadarStyle, lo: number, hi: number, /** Reach of the selected radar when blending, else 0. */ mixed: number) {
    const { gl } = this, { p, u } = this.mprog;
    if (this.mosFor !== m) {
      // Phones may not take the full 7000 pixel width, so start from the largest level that fits
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number; this.mosBase = Math.max(0, m.levels.findIndex((l) => l.w <= max));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tMos); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      const ls = m.levels.slice(this.mosBase); ls.forEach((l, i) => gl.texImage2D(gl.TEXTURE_2D, i, gl.R8UI, l.w, l.h, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, l.data));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, ls.length - 1); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.mosFor = m;
    }
    gl.useProgram(p); gl.uniform1i(u('u_mix'), +!!mixed); gl.uniform1f(u('u_reach'), mixed); this.bind(0, this.tMos!); this.bind(2, this.tPal); gl.uniform1i(u('u_data'), 0); gl.uniform1i(u('u_pal'), 2);
    const south = m.north - m.h * m.dy, east = m.west + m.w * m.dx, clon = (m.west + east) / 2, clat = (m.north + south) / 2, mx = (clon + 180) / 360, my = merc(clat);
    gl.uniformMatrix4fv(u('u_m'), false, this.matrix(main, mx, my)); gl.uniform4f(u('u_box'), (m.west - clon) / 360, merc(m.north) - my, (east - clon) / 360, merc(south) - my);
    const base = 2 ** this.mosBase, lv = Math.max(0, drawnLevel(m, this.map!.getZoom()) - this.mosBase);
    for (const [k, v] of Object.entries({ u_my: my, u_lon: clon * D2R, u_dlat: m.north, u_dlon: clon - m.west, u_scale: m.scale, u_off: m.offset, u_lo: lo, u_hi: hi, u_alpha: 1 })) gl.uniform1f(u(k), v);
    gl.uniform2f(u('u_cell'), m.dx * base, m.dy * base); gl.uniform1i(u('u_level'), lv); gl.uniform1i(u('u_smooth'), +st.smooth); gl.uniform4fv(u('u_c[0]'), centres); gl.uniform1i(u('u_nc'), n);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/** Value under a point in native units: number, 'RF' for range folded, or null for no echo. */
export function readGrid(g: FieldGrid, lat: number, lon: number, motion?: { u: number; v: number } | null): number | 'RF' | null {
  const { s, az } = rangeAz(g.site.lat, g.site.lon, lat, lon), r = g.tilt < 0 ? s : slantRange(s, g.el), k = Math.round((r - g.first) / g.spacing);
  if (k < 0 || k >= g.gates) return null;
  const p = g.lut[Math.min(LUT_BINS - 1, Math.floor((az / 360) * LUT_BINS))];
  if (p < 0) return null;
  const raw = g.data[(Math.round(p) % g.n) * g.gates + k];
  if (raw === 0) return null;
  if (raw === 1) return 'RF';
  return (raw - g.offset) / g.scale - (motion ? motion.u * Math.sin(az * D2R) + motion.v * Math.cos(az * D2R) : 0);
}
export const pxPerDeg = (zoom: number) => (512 * 2 ** zoom * (globalThis.devicePixelRatio ?? 1)) / 360;
/** Pyramid level the map draws at this zoom. */
export const drawnLevel = (m: Mosaic, zoom: number) => Math.min(m.levels.length - 1, levelFor(pxPerDeg(zoom), m.dx));
/** Value the map shows at a point: the strongest echo in the block that makes up the pixel. */
export function readMosaic(m: Mosaic, lat: number, lon: number, level = 0): number | null {
  const l = m.levels[level], q = 1 << level, x = Math.floor((lon - m.west) / m.dx / q), y = Math.floor((m.north - lat) / m.dy / q); if (x < 0 || y < 0 || x >= l.w || y >= l.h) return null;
  const v = l.data[y * l.w + x]; return v ? (v - m.offset) / m.scale : null;
}
