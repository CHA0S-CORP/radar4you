/** Station plots and Storm Prediction Center outlines on the map canvas. Called from drawOverlay, and returns places to click in the same way. */
import type { Map as MlMap } from 'maplibre-gl';
import type { Hit } from './overlay';
import { compass } from '../agent/args';
import { OLD, weatherWords, type Ob } from '../data/obs';
import type { AreaKind, Discussion, Outlook, Poly } from '../data/spc';
import { between, dated, when } from '../time';

const UI = '"Barlow Semi Condensed", sans-serif', INK = 'rgba(16,18,31,.85)', TEMP = '#ff9d8a', DEW = '#8be3a0', PALE = '#e9ebf5', MUTED = '#a7afcd';
/** Discussions are drawn in a blue that no warning or outlook uses. */
export const MD_COLOR = '#8db4ff';
type C = CanvasRenderingContext2D; type XY = [x: number, y: number];
const size = (c: C) => [c.canvas.clientWidth || c.canvas.width, c.canvas.clientHeight || c.canvas.height] as const;
const text = (c: C, t: string, x: number, y: number, col: string, font: string, align: CanvasTextAlign) => { c.font = font; c.textAlign = align; c.textBaseline = 'middle'; c.setLineDash([]); c.strokeStyle = INK; c.lineWidth = 3.5; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };

/* ---------- wind barbs ---------- */
/** Wind is rounded to 5 knots: a flag is 50, a long feather 10, a short one 5. */
export function barbParts(kt: number): { flags: number; full: number; half: number } { const n = Math.round(Math.max(0, kt) / 5); return { flags: Math.floor(n / 10), full: Math.floor((n % 10) / 2), half: n % 2 }; }
export interface Barb { staff: [XY, XY]; feathers: [XY, XY][]; flags: [XY, XY, XY][] }
/**
 * The barb around a station at 0, 0, in pixels with y down and north up. The staff points to where the wind comes from. Seen from the
 * station, feathers are on the right of the staff in the northern hemisphere and on the left in the southern: the low pressure side.
 */
export function barb(dir: number, kt: number, south = false, len = 30): Barb {
  const a = (dir * Math.PI) / 180, ux = Math.sin(a), uy = -Math.cos(a), k = south ? -1 : 1, sx = -uy * k, sy = ux * k, F = len * 0.4, { flags, full, half } = barbParts(kt), gap = Math.min(len * 0.145, (len * 0.85) / (flags * 1.5 + full + half + 0.5)); // closer together when a very strong wind would run past the station
  const on = (d: number, side = 0): XY => [ux * d + sx * side, uy * d + sy * side], out: Barb = { staff: [[0, 0], on(len)], feathers: [], flags: [] }; let d = len;
  for (let i = 0; i < flags; i++) { out.flags.push([on(d), on(d, F), on(d - gap * 1.5)]); d -= gap * 1.5; } if (flags) d -= gap * 0.5;
  // Feathers lean toward the outer end
  for (let i = 0; i < full; i++) { out.feathers.push([on(d), on(d + F * 0.35, F)]); d -= gap; }
  // A single short feather sits in from the end, so it cannot be taken for a long one
  if (half) { if (!flags && !full) d -= gap; out.feathers.push([on(d), on(d + F * 0.175, F / 2)]); }
  return out;
}

/* ---------- stations ---------- */
/** Pixels between stations at a zoom. */
export const spacing = (zoom: number) => (zoom < 6 ? 78 : zoom < 8 ? 70 : 60);
/** Drops stations that would overlap. Fuller reports win, then the name decides, so the same ones stay while the map is moved. */
export function spread<T extends { o: Ob; x: number; y: number }>(all: T[], gap: number): T[] {
  const rank = (o: Ob) => (o.slp !== null ? 4 : 0) + (o.temp !== null ? 2 : 0) + (o.kt !== null ? 1 : 0), cells = new Map<string, T[]>(), out: T[] = [];
  for (const q of [...all].sort((a, b) => rank(b.o) - rank(a.o) || (a.o.id < b.o.id ? -1 : 1))) {
    const i = Math.floor(q.x / gap), j = Math.floor(q.y / gap); let free = true;
    for (let a = i - 1; free && a <= i + 1; a++) for (let b = j - 1; free && b <= j + 1; b++) free = !cells.get(`${a},${b}`)?.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < gap);
    if (free) { const k = `${i},${j}`, l = cells.get(k); l ? l.push(q) : cells.set(k, [q]); out.push(q); }
  }
  return out;
}
const degrees = (v: number, f: boolean) => Math.round(f ? v * 1.8 + 32 : v), speed = (kt: number, f: boolean) => `${Math.round(kt * (f ? 1.15078 : 1.852))} ${f ? 'mph' : 'km/h'}`;
/** The report in words, for the card. */
export function obsWords(o: Ob, t: number, imperial: boolean): string {
  const u = imperial ? '°F' : '°C', age = Math.max(0, Math.round((t - o.t) / 60000)), p = o.slp ?? o.alt, wx = weatherWords(o.wx);
  const wind = o.kt === null ? 'Wind not reported.' : !o.kt ? 'Calm.' : `Wind ${o.dir === null ? 'from varying directions' : `from the ${compass(o.dir)}`} at ${speed(o.kt, imperial)}${o.gust ? `, gusts to ${speed(o.gust, imperial)}` : ''}.`;
  return [wx && `${wx}.`, o.temp !== null && `${degrees(o.temp, imperial)}${u}${o.dew !== null ? `, dewpoint ${degrees(o.dew, imperial)}${u}` : ''}.`, wind, p !== null && `Pressure ${p.toFixed(1)} hPa${o.slp === null ? ' (altimeter setting)' : ''}.`, `Measured at ${when(o.t)}${age ? `, ${age} min older than the scan` : ''}.`].filter(Boolean).join(' ');
}
/** Temperature upper left, dewpoint lower left, pressure upper right, weather at left, as on weather maps, mirrored in a west wind. The last three digits of the pressure in tenths are the usual shorthand: 1013.2 is 132. */
export function drawStations(c: C, map: MlMap, obs: Ob[], t: number, imperial: boolean): Hit[] {
  const [w, h] = size(c), zoom = map.getZoom(), hits: Hit[] = []; if (zoom < 4) return hits; c.save(); c.lineJoin = c.lineCap = 'round';
  const at = obs.filter((o) => o.t <= t && t - o.t <= OLD).map((o) => { const p = map.project([o.lon, o.lat]); return { o, x: p.x, y: p.y }; });
  for (const { o, x, y } of spread(at, spacing(zoom))) {
    if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
    const font = `600 12px ${UI}`, two = (f: () => void, col: string, lw: number) => { c.beginPath(); f(); c.strokeStyle = INK; c.lineWidth = lw + 2.5; c.stroke(); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); };
    c.globalAlpha = t - o.t > 65 * 60000 ? 0.6 : 1;
    if (o.kt !== null && Math.round(o.kt) < 1) two(() => { c.arc(x, y, 6.5, 0, 7); }, PALE, 1.3);
    else if (o.kt !== null && o.dir !== null) {
      const b = barb(o.dir, o.kt, o.lat < 0), line = (l: XY[]) => l.forEach(([a, d], i) => (i ? c.lineTo(x + a, y + d) : c.moveTo(x + a, y + d)));
      two(() => { line(b.staff); b.feathers.forEach(line); for (const f of b.flags) { line(f); c.closePath(); } }, PALE, 1.5); if (b.flags.length) { c.beginPath(); for (const f of b.flags) { line(f); c.closePath(); } c.fillStyle = PALE; c.fill(); }
    } else if (o.kt !== null && zoom >= 6) text(c, `VRB ${Math.round(o.kt)}`, x + 8, y + 11, MUTED, `500 11px ${UI}`, 'left');
    c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fillStyle = PALE; c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke();
    // The numbers move to the other side when a west wind would put the staff through them
    const k = o.kt && o.dir !== null && Math.sin((o.dir * Math.PI) / 180) < -0.3 ? 1 : -1, side = k < 0 ? 'right' : 'left', other = k < 0 ? 'left' : 'right';
    if (o.temp !== null) text(c, String(degrees(o.temp, imperial)), x + 8 * k, y - 9, TEMP, font, side);
    if (o.dew !== null && zoom >= 5) text(c, String(degrees(o.dew, imperial)), x + 8 * k, y + 10, DEW, font, side);
    if (o.wx && zoom >= 7) text(c, o.wx.split(' ')[0], x + 25 * k, y, '#ffe9a0', `500 11px ${UI}`, side);
    if (o.slp !== null && zoom >= 7) text(c, String(Math.round(o.slp * 10) % 1000).padStart(3, '0'), x - 8 * k, k > 0 && Math.cos((o.dir! * Math.PI) / 180) > -0.1 ? y + 10 : y - 9, MUTED, `500 11px ${UI}`, other);
    c.globalAlpha = 1; const body = obsWords(o, t, imperial); hits.push({ x, y, r: 12, title: `Weather at ${o.id}`, body, card: { kind: 'note', id: `ob.${o.id}`, at: [o.lat, o.lon], title: `Weather at ${o.id}`, body } });
  }
  c.restore(); return hits;
}

/* ---------- outlines ---------- */
interface Seen { pts: { x: number; y: number }[]; hole: boolean }
function seen(map: MlMap, polys: Poly[], w: number, h: number): Seen[] {
  return polys.flatMap((p) => p.map((r, i) => { let l = Infinity, u = Infinity, x = -Infinity, y = -Infinity; const pts = r.map(([lon, lat]) => { const q = map.project([lon, lat]); l = Math.min(l, q.x); x = Math.max(x, q.x); u = Math.min(u, q.y); y = Math.max(y, q.y); return { x: q.x, y: q.y }; }); return { pts, hole: i > 0, on: x > -20 && y > -20 && l < w + 20 && u < h + 20 }; })).filter((q) => q.on);
}
const trace = (c: C, rs: Seen[]) => { c.beginPath(); for (const { pts } of rs) { pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); } };
/** Spots along the part of an outline that is on screen, about `step` pixels apart. */
export function along(pts: { x: number; y: number }[], w: number, h: number, step: number, most: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []; let left = 0;
  for (let i = 1; i < pts.length && out.length < most; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (!(d > 0)) continue;
    // Only the stretch inside the view is walked, because an edge can be a million pixels long when zoomed in
    let lo = 0, hi = 1; for (const [v, q] of [[-dx, a.x], [dx, w - a.x], [-dy, a.y], [dy, h - a.y]]) { if (!v) { if (q < 0) hi = -1; } else if (v < 0) lo = Math.max(lo, q / v); else hi = Math.min(hi, q / v); }
    for (let u = left + Math.max(0, Math.ceil((lo * d - left) / step)) * step; u <= hi * d && out.length < most; u += step) out.push({ x: a.x + (dx * u) / d, y: a.y + (dy * u) / d });
    left = left > d ? left - d : (step - ((d - left) % step)) % step;
  }
  return out;
}
/** Label places already used, so names of neighboring areas do not pile up. */
type Used = { x: number; y: number; w: number }[];
function name(c: C, t: string, spots: { x: number; y: number }[], w: number, h: number, col: string, used: Used) {
  c.font = `600 12.5px ${UI}`; const half = c.measureText(t).width / 2 + 4;
  const p = spots.find((q) => q.x > half && q.x < w - half && q.y > 74 && q.y < h - 14 && !used.some((o) => Math.abs(o.y - q.y) < 17 && Math.abs(o.x - q.x) < o.w + half)); if (!p) return;
  used.push({ ...p, w: half }); text(c, t, p.x, p.y, col, `600 12.5px ${UI}`, 'center');
}
const hatch = (c: C, rs: Seen[], w: number, h: number, col: string) => { c.save(); trace(c, rs); c.clip('evenodd'); c.beginPath(); for (let x = -h; x < w; x += 14) { c.moveTo(x, h); c.lineTo(x + h, 0); } c.strokeStyle = col; c.globalAlpha = 0.3; c.lineWidth = 1; c.stroke(); c.restore(); };
/** One kind of area of an outlook: the risk levels, or the chance of tornadoes, wind, hail, or (days 2 and 3) any severe weather. */
export function drawOutlook(c: C, map: MlMap, o: Outlook, kind: AreaKind): Hit[] {
  const [w, h] = size(c), hits: Hit[] = [], used: Used = []; c.save(); c.lineJoin = c.lineCap = 'round';
  // Weakest first, so the shared edge of two bands takes the color of the higher one
  const show = o.areas.filter((a) => a.kind === kind).map((a) => ({ a, rs: seen(map, a.polys, w, h) })).filter((q) => q.rs.length);
  for (const { a, rs } of show) {
    if (a.intense) hatch(c, rs, w, h, a.color); else { trace(c, rs); c.fillStyle = `${a.color}1c`; c.fill('evenodd'); }
    trace(c, rs); c.setLineDash([]); c.strokeStyle = INK; c.lineWidth = 4; c.stroke(); c.setLineDash(a.intense ? [8, 5] : []); c.strokeStyle = a.color; c.lineWidth = a.code === 'TSTM' ? 1.2 : 1.9; c.stroke(); c.setLineDash([]);
  }
  for (const { a, rs } of show.reverse()) {
    const title = `Day ${o.day} outlook. ${a.title}`, body = `${a.words} For ${dated(o.begins)} to ${dated(o.ends)}. Issued ${dated(o.issued)}.`;
    for (const { pts, hole } of rs) { if (hole) continue; const spots = along(pts, w, h, 36, 150); for (const p of spots) { const g = map.unproject([p.x, p.y]); hits.push({ ...p, r: 8, title, body, card: { kind: 'note', id: `spc.${o.id}.${a.kind}.${a.code}`, at: [g.lat, g.lng], title, body } }); } name(c, a.kind === 'risk' ? a.title.replace(/, level.*/, '') : a.title, spots, w, h, a.color, used); }
  }
  c.restore(); return hits;
}
export function discussionWords(m: Discussion): string { return [m.about && `${m.about}.`, m.watch !== null && `Chance of a watch: ${m.watch}%.`, `In effect ${between(m.issued, m.ends)}.`].filter(Boolean).join(' '); }
export function drawDiscussions(c: C, map: MlMap, all: Discussion[], t: number, selected: string | null = null): Hit[] {
  const [w, h] = size(c), hits: Hit[] = [], used: Used = []; c.save(); c.lineJoin = c.lineCap = 'round';
  for (const m of all) {
    if (m.issued > t || m.ends <= t) continue; const rs = seen(map, m.polys, w, h); if (!rs.length) continue; const sel = m.id === selected, title = `Mesoscale discussion ${m.num}`, body = discussionWords(m);
    trace(c, rs); if (sel) { c.fillStyle = `${MD_COLOR}22`; c.fill('evenodd'); } c.setLineDash([]); c.strokeStyle = INK; c.lineWidth = sel ? 5 : 4.2; c.stroke(); c.setLineDash([10, 5]); c.strokeStyle = MD_COLOR; c.lineWidth = sel ? 2.8 : 1.9; c.stroke(); c.setLineDash([]);
    for (const { pts } of rs) { const spots = along(pts, w, h, 32, 150); for (const p of spots) { const g = map.unproject([p.x, p.y]); hits.push({ ...p, r: 9, title, body, card: { kind: 'note', id: m.id, at: [g.lat, g.lng], title, body } }); } name(c, `MD ${m.num}`, spots, w, h, MD_COLOR, used); }
  }
  c.restore(); return hits;
}
