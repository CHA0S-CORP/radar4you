/** Parser for the community "placefile" text format: points, text, lines, polygons, triangles and sprite icons. */
export type RGBA = [number, number, number, number];
type Pt = { lat: number; lon: number; dx?: number; dy?: number };
export type Shape =
  | { k: 'text'; at: Pt; x: number; y: number; text: string; font: number; color: RGBA; hover?: string; thr: number }
  | { k: 'icon'; at: Pt; x: number; y: number; rot: number; file: number; n: number; hover?: string; thr: number }
  | { k: 'line'; pts: Pt[]; w: number; color: RGBA; hover?: string; thr: number }
  | { k: 'poly'; rings: Pt[][]; color: RGBA; thr: number };
export interface IconSheet { w: number; h: number; hx: number; hy: number; url: string }
export interface Placefile { title: string; refresh: number; fonts: Record<number, string>; icons: Record<number, IconSheet>; shapes: Shape[]; /** Items left out: unsupported, not valid, or over the limit. */ skipped: number }

/** One file can hold this much before the rest is left out. The format allows 10,000 points in a line. */
const MAX_SHAPES = 20000, MAX_POINTS = 300000, MAX_LINE = 10000, MAX_SHEETS = 32;
/** Comma-separated fields. A quoted field can hold commas and semicolons; outside quotes a semicolon starts a comment. */
export function fields(s: string): string[] {
  const out: string[] = []; let i = 0;
  for (;;) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    let v = '';
    if (s[i] === '"') {
      // The closing quote is the first one followed by a comma, a comment or the end, so 5" hail can be written inside
      let e = i + 1; for (; e < s.length; e++) if (s[e] === '"' && (e + 1 >= s.length || /[\s,;]/.test(s[e + 1])) && /^\s*(?:,|;|$)/.test(s.slice(e + 1, e + 40))) break;
      v = s.slice(i + 1, e); i = e + 1;
    }
    let e = i; while (e < s.length && s[e] !== ',' && s[e] !== ';') e++;
    v += s.slice(i, e).trim(); out.push(v);
    if (s[e] !== ',') return out;
    i = e + 1;
  }
}
const clamp = (v: number, lo: number, hi: number, or: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
export function parsePlacefile(src: string, base?: string): Placefile {
  const f: Placefile = { title: 'Placefile', refresh: 0, fonts: {}, icons: {}, shapes: [], skipped: 0 };
  let color: RGBA = [255, 255, 255, 255], thr = 999, obj: Pt | null = null, total = 0;
  let open: { k: 'line' | 'poly' | 'tri' | 'skip'; w: number; hover?: string; pts: Pt[]; tints: (RGBA | null)[]; color: RGBA } | null = null;
  const num = (v?: string) => (v === undefined || v === '' ? NaN : +v);
  const place = (a?: string, b?: string): Pt | null => { const lat = num(a), lon = num(b); return Math.abs(lat) <= 90 && Math.abs(lon) <= 360 ? { lat, lon } : null; };
  /** Inside an Object, positions are pixel offsets from its center. */
  const pt = (a?: string, b?: string): Pt | null => { if (!obj) return place(a, b); const dx = num(a), dy = num(b); return isFinite(obj.lat) && Math.abs(dx) < 1e5 && Math.abs(dy) < 1e5 ? { ...obj, dx, dy } : null; };
  const rgba = (a: string[], or: RGBA): RGBA => (a.length > 2 && a.slice(0, 3).every((x) => x !== '' && isFinite(+x)) ? [clamp(+a[0], 0, 255, 0), clamp(+a[1], 0, 255, 0), clamp(+a[2], 0, 255, 0), a[3] ? clamp(+a[3], 0, 255, 255) : 255] : or);
  /** Corner colors are averaged, because a canvas cannot blend between corners. */
  const mean = (t: (RGBA | null)[], or: RGBA): RGBA => { const g = t.filter((x): x is RGBA => !!x); return g.length ? ([0, 1, 2, 3].map((i) => Math.round(g.reduce((a, x) => a + x[i], 0) / g.length)) as RGBA) : or; };
  const add = (s: Shape, n = 1) => { if (f.shapes.length >= MAX_SHAPES || total + n > MAX_POINTS) f.skipped++; else { total += n; f.shapes.push(s); } };
  const close = () => {
    const o = open; open = null; if (!o) return;
    if (o.k === 'skip') f.skipped++;
    else if (o.k === 'line') { if (o.pts.length > 1) add({ k: 'line', pts: o.pts, w: o.w, color: o.color, hover: o.hover, thr }, o.pts.length); }
    else if (o.k === 'tri') for (let i = 0; i + 2 < o.pts.length; i += 3) add({ k: 'poly', rings: [o.pts.slice(i, i + 3)], color: mean(o.tints.slice(i, i + 3), o.color), thr }, 3);
    else if (o.pts.length > 2) {
      const rs: Pt[][] = []; let r: Pt[] = [];
      for (const p of o.pts) { r.push(p); if (r.length > 3 && p.lat === r[0].lat && p.lon === r[0].lon && p.dx === r[0].dx && p.dy === r[0].dy) { rs.push(r); r = []; } }
      if (r.length > 2) rs.push(r);
      if (rs.length) add({ k: 'poly', rings: rs, color: mean(o.tints, o.color), thr }, o.pts.length);
    }
  };
  for (const line of src.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith(';') || s.startsWith('//')) continue;
    if (/^end\s*(?::|;|$)/i.test(s)) { if (open) close(); else obj = null; continue; }
    const m = /^([A-Za-z]+)\s*:(.*)$/.exec(s), key = m?.[1].toLowerCase();
    if (open) {
      if (m) close(); // the End line is missing
      else { const a = fields(s), p = pt(a[0], a[1]); if (p && open.pts.length < MAX_LINE) { open.pts.push(p); open.tints.push(a.length >= 5 ? rgba(a.slice(2), open.color) : null); } continue; }
    }
    if (!m) continue;
    const v = m[2].trim(), a = fields(v), bare = v.split(';')[0].trim(), from = (i: number) => a.slice(i).join(', ') || undefined;
    if (key === 'title') f.title = bare || f.title;
    else if (key === 'refresh') f.refresh = clamp(+bare * 60, 0, 86400, 0);
    else if (key === 'refreshseconds') f.refresh = clamp(+bare, 0, 86400, 0);
    else if (key === 'threshold') thr = +bare || 999;
    else if (key === 'color') color = rgba(bare.split(/[\s,]+/), color);
    else if (key === 'font') f.fonts[+a[0]] = `${+a[2] & 2 ? 'italic ' : ''}${+a[2] & 1 ? 600 : 500} ${clamp(+a[1] || 12, 8, 40, 12)}px "Barlow Semi Condensed", sans-serif`;
    else if (key === 'iconfile') {
      let u = ''; try { const x = new URL(a[5] ?? '', base); if (/^https?:$/.test(x.protocol)) u = x.href; } catch { /* a file on the author's own computer */ }
      const i = { w: +a[1], h: +a[2], hx: +a[3], hy: +a[4], url: u };
      if (u && u.length < 2000 && i.w > 0 && i.h > 0 && i.w <= 1024 && i.h <= 1024 && isFinite(i.hx) && isFinite(i.hy) && Object.keys(f.icons).length < MAX_SHEETS) f.icons[+a[0]] = i; else f.skipped++;
    } else if (key === 'icon' || key === 'text') {
      const at = obj ?? place(a[0], a[1]), o = obj ? pt(a[0], a[1]) : at; if (!at || !o) { f.skipped++; continue; }
      const x = o.dx ?? 0, y = o.dy ?? 0;
      if (key === 'icon') { const n = +a[4]; if (n >= 1 && Number.isInteger(n)) add({ k: 'icon', at, x, y, rot: clamp(+a[2], -3600, 3600, 0), file: +a[3], n, hover: from(5), thr }); else f.skipped++; }
      else add({ k: 'text', at, x, y, font: +a[2], text: (a[3] ?? '').slice(0, 300), hover: from(4), color, thr });
    } else if (key === 'place') { const at = place(a[0], a[1]); if (at) add({ k: 'text', at, x: 0, y: 0, font: 0, text: (from(2) ?? '').slice(0, 300), color, thr }); else f.skipped++; }
    else if (key === 'object') { obj = place(a[0], a[1]); if (!obj) { f.skipped++; obj = { lat: NaN, lon: NaN }; } }
    else if (key === 'line') open = { k: 'line', w: clamp(+a[0] || 1, 0.5, 40, 1), hover: from(2), pts: [], tints: [], color };
    else if (key === 'polygon' || key === 'triangles' || key === 'image') open = { k: key === 'polygon' ? 'poly' : key === 'triangles' ? 'tri' : 'skip', w: 1, pts: [], tints: [], color };
  }
  close();
  return f;
}
