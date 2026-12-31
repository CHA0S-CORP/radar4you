/** Arrows for a likely updraft in the 3D views: ribbons that climb and turn through the place where the radar sees signs of one. */
import type { Signature } from '../radar/signatures';
/** Middle of the column in km east and north of the box middle, and its heights in km. */
export interface Updraft { x: number; y: number; from: number; to: number; /** What gave it away. */ by: Signature['kind'][] }
const BASE = 1.2, NEAR = 8, ALIKE = ['BWER', 'ZDR_COLUMN'];
/** Weak echo vaults and ZDR columns inside the box. Two signs of the same storm close together are one updraft. */
export function updraftsIn(hits: Signature[], at: [lat: number, lon: number], half: number, top: number): Updraft[] {
  const k = Math.cos((at[0] * Math.PI) / 180) * 111.195, out: Updraft[] = [];
  for (const h of hits.filter((q) => ALIKE.includes(q.kind)).sort((a, b) => b.strength - a.strength)) {
    const x = (h.lon - at[1]) * k, y = (h.lat - at[0]) * 111.195, to = Math.min(top - 0.5, h.m.top); if (Math.abs(x) > half * 0.95 || Math.abs(y) > half * 0.95 || !(to > BASE + 1)) continue;
    const o = out.find((q) => Math.hypot(q.x - x, q.y - y) < NEAR); if (o) { o.to = Math.max(o.to, to); if (!o.by.includes(h.kind)) o.by.push(h.kind); } else out.push({ x, y, from: BASE, to, by: [h.kind] });
  }
  return out.slice(0, 4);
}
const STRANDS = 4, STEPS = 26;
/** Two triangles for each piece: both ends in box units (height 0..1), then side, width in km, which end, and how solid. */
export function updraftVertices(list: Updraft[], half: number, top: number): Float32Array {
  const out: number[] = [];
  for (const q of list) for (let s = 0; s < STRANDS; s++) {
    const r = Math.min(2.2, half * 0.12), p = (f: number) => { const a = (s / STRANDS) * 2 * Math.PI + 0.5 + f * 1.7, w = r * (0.6 + 0.8 * f * f); return [(q.x + Math.cos(a) * w) / half, (q.y + Math.sin(a) * w) / half, (q.from + (q.to - q.from) * f) / top]; };
    for (let i = 0; i < STEPS; i++) {
      const f0 = i / STEPS, f1 = (i + 1) / STEPS, head = i >= STEPS - 3, w = (f: number) => (head ? 0.75 * (1 - (f - (STEPS - 3) / STEPS) * (STEPS / 3)) : 0.2 + 0.1 * f), a = p(f0), b = p(f1), v = (f: number) => 0.25 + 0.75 * Math.min(1, f * 2.2);
      for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]]) out.push(...a, ...b, side, w(end ? f1 : f0), end, v(end ? f1 : f0));
    }
  }
  return new Float32Array(out);
}
export const UP_SIZE = 10;
export const UP_V = `in vec3 a; in vec3 b; in vec4 s; uniform mat4 u_m; uniform vec2 u_size; uniform float u_ppk; out float v_x; out float v_s;
void main(){ vec4 A=u_m*vec4(a,1.), B=u_m*vec4(b,1.), P=s.z>.5?B:A; v_x=s.x; v_s=s.w; gl_Position=vec4(2.,2.,2.,1.); if(A.w<.03||B.w<.03) return;
  vec2 x=(B.xy/B.w-A.xy/A.w)*u_size, n=dot(x,x)>1e-6?normalize(x):vec2(0.,1.); float r=max(s.y*u_ppk/P.w,s.y*u_size.y/90.); gl_Position=vec4(P.xy+vec2(-n.y,n.x)*s.x*r*P.w*2./u_size,0.,P.w); }`;
/** Dark rim, warm middle: it has to stand out from white cloud and from any echo color. */
export const UP_F = `in float v_x; in float v_s; out vec4 o; void main(){ float x=abs(v_x), e=1.-smoothstep(.8,1.,x), a=e*v_s*.92; vec3 c=mix(vec3(1.,.55,.32),vec3(.2,.07,.05),smoothstep(.52,.72,x)); o=vec4(c*a,a); }`;
