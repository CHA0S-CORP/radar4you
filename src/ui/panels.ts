/** Side panels for exported pictures, drawn straight to a canvas. Each has a fixed design size and is scaled to fit. */
import { dated } from '../time';
import { HCA_CLASSES } from '../radar/hca';
import { runs } from '../radar/vad';
import { levelText, type Sounding } from '../data/sounding';
import { nativeRange, paletteLut, LUT_N, type Palette } from '../render/palettes';

type X = CanvasRenderingContext2D;
export interface Row { id?: string; vrot: number; mehs: number; vil: number; top: number }
export const PANEL_W = 306, SOUNDING_H = 548, storms = { rows: 7, h: 58 + 7 * 23 };
const ink = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim() || '#e9ebf5';
const font = (px: number, w = 500) => `${w} ${px}px "Barlow Semi Condensed", sans-serif`;
const text = (x: X, s: string, a: number, b: number, c = ink('mist'), px = 12, align: CanvasTextAlign = 'left', w = 500) => { x.font = font(px, w); x.fillStyle = c; x.textAlign = align; x.textBaseline = 'alphabetic'; x.fillText(s, a, b); };
const line = (x: X, pts: number[][], c: string, w = 1, dash: number[] = []) => { if (pts.length < 2) return; x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.strokeStyle = c; x.lineWidth = w; x.setLineDash(dash); x.stroke(); x.setLineDash([]); };
export const outlined = (x: X, s: string, a: number, b: number, px = 18, align: CanvasTextAlign = 'left', c = '#e9ebf5') => { x.font = font(px, 600); x.textAlign = align; x.lineJoin = 'round'; x.lineWidth = 4; x.strokeStyle = '#141726'; x.strokeText(s, a, b); x.fillStyle = c; x.fillText(s, a, b); };

/** `wind` is given when radar wind was asked for: whether it could be used, and whether the storm motion was set by hand. */
export function drawSounding(x: X, s: Sounding, where: string, mi: boolean, wind?: { radar: boolean; given: boolean }) {
  const W = PANEL_W, H = 226, top = 44, X = (t: number, p: number) => 34 + ((t + 40) / 90) * (W - 40) + (Math.log(1000 / p) / Math.log(10)) * 128, Y = (p: number) => top + 8 + (Math.log(p / 100) / Math.log(10.5)) * (H - 24);
  text(x, s.kind === 'model' ? 'Model sounding' : `Balloon from ${s.station}`, 12, 20, ink('cloud'), 16, 'left', 600);
  text(x, `${where}, ${dated(s.valid)}`, 12, 37);
  x.save(); x.beginPath(); x.rect(34, top + 6, W - 40, H - 22); x.clip();
  for (let t = -90; t <= 30; t += 10) { const hot = t === 0 || t === -20; line(x, [[X(t, 1050), Y(1050)], [X(t, 100), Y(100)]], ink(hot ? 'hail' : 'raised'), 1, hot ? [4, 3] : []); }
  line(x, s.parcel.map((l) => [X(l.t, l.p), Y(l.p)]), ink('cloud'), 1.3, [5, 4]); line(x, s.levels.filter((l) => Number.isFinite(l.td)).map((l) => [X(l.td, l.p), Y(l.p)]), ink('flood'), 2); line(x, s.levels.filter((l) => Number.isFinite(l.t)).map((l) => [X(l.t, l.p), Y(l.p)]), ink('tornado'), 2); x.restore();
  for (const p of [1000, 850, 700, 500, 300, 200]) { line(x, [[34, Y(p)], [W - 6, Y(p)]], ink('line')); text(x, String(p), 30, Y(p) + 4, ink('mist'), 11, 'right'); }
  text(x, 'Temperature', W - 10, top + 20, ink('tornado'), 12, 'right'); text(x, 'Dewpoint', W - 10, top + 34, ink('flood'), 12, 'right'); text(x, 'Lifted parcel', W - 10, top + 48, ink('cloud'), 12, 'right');
  const kt = (v: number) => (Number.isFinite(v) ? `${(v * 1.944).toFixed(0)} kt` : 'unknown'), srh = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : 'unknown'), f0 = top + H + 14;
  ([['CAPE', `${s.cape.toFixed(0)} J/kg`], ['CIN', `${s.cin.toFixed(0)} J/kg`], ['Freezing', levelText(s.h0, s.ground, mi)], ['−20°C', levelText(s.h20, s.ground, mi)], ['Shear 0–6 km', kt(s.shr6)], ['Shear 0–1 km', kt(s.shr1)], ['SRH 0–3 km', srh(s.srh3)], ['SRH 0–1 km', srh(s.srh1)]] as const).forEach(([a, b], i) => { const cx = 12 + (i % 2) * 146, y = f0 + (i >> 1) * 21; text(x, a, cx, y, ink('mist'), 12.5); text(x, b, cx + 134, y, ink('cloud'), 13, 'right', 600); });
  // Wind profile, fitted the same way as on screen
  const y0 = f0 + 78, R = 170, low = s.hodo.filter((w) => w.h <= 10), us = [0, s.right.u, ...low.map((w) => w.u)], vs = [0, s.right.v, ...low.map((w) => w.v)], mid = (a: number[]) => (Math.min(...a) + Math.max(...a)) / 2, wide = (a: number[]) => Math.max(25, Math.max(...a) - Math.min(...a)), k = Math.min((W - 60) / wide(us), (R - 26) / wide(vs)), uv = (u: number, v: number) => [W / 2 + (u - mid(us)) * k, y0 + R / 2 - (v - mid(vs)) * k];
  x.save(); x.beginPath(); x.rect(0, y0, W, R); x.clip(); const [ox, oy] = uv(0, 0);
  for (let r = 10; r <= 60; r += 10) { x.beginPath(); x.arc(ox, oy, r * k, 0, 7); x.strokeStyle = ink('raised'); x.lineWidth = 1; x.stroke(); text(x, String(Math.round(r * 1.944)), ox + r * k - 2, oy - 3, ink('mist'), 11, 'right'); }
  ([[0, 3, 'tornado'], [3, 6, 'severe'], [6, 10, 'hail']] as const).forEach(([a, b, c], i) => { for (const r of runs(s.hodo.filter((w) => w.h >= a && w.h <= b))) line(x, r.map((w) => uv(w.u, w.v)), ink(c), 2.4); text(x, `${a}–${b} km`, 10, y0 + 14 + i * 14, ink(c)); });
  const [rx, ry] = uv(s.right.u, s.right.v); x.beginPath(); x.arc(rx, ry, 4.5, 0, 7); x.fillStyle = ink('ember'); x.fill(); text(x, wind?.given ? 'Storm motion' : 'Right mover', rx + 8, ry + 4, ink('ember')); if (wind) text(x, wind.radar ? 'Wind: radar' : 'Wind: sounding', 10, y0 + 56, ink('ink')); x.restore();
}
export function drawStorms(x: X, cells: Row[] | undefined, chosen: string | null, mi: boolean) {
  text(x, 'Storms', 12, 20, ink('cloud'), 16, 'left', 600); text(x, cells ? `${cells.length} found` : 'Needs a whole scan', PANEL_W - 12, 20, ink('mist'), 12.5, 'right');
  const at = [12, 104, 168, 228, PANEL_W - 12]; ['ID', 'Spin, kt', 'Hail, in', 'VIL', mi ? 'Top, kft' : 'Top, km'].forEach((t, i) => text(x, t, at[i], 42, ink('mist'), 12, i ? 'right' : 'left'));
  const list = [...(cells ?? [])].sort((a, b) => b.vil - a.vil), pick = list.findIndex((c) => c.id === chosen); if (pick >= storms.rows) list.splice(0, 0, ...list.splice(pick, 1));
  list.slice(0, storms.rows).forEach((c, i) => {
    const y = 62 + i * 23; if (c.id && c.id === chosen) { x.fillStyle = ink('raised'); x.fillRect(4, y - 16, PANEL_W - 8, 22); }
    const cell = (s: string, a: number, hot: number) => { x.font = font(13.5, 600); if (hot) { const w = x.measureText(s).width + 10; x.fillStyle = ink(hot > 1 ? 'tornado' : 'severe'); x.fillRect(a - w + 5, y - 14, w, 19); } text(x, s, a, y, hot ? '#141726' : ink('cloud'), 13.5, 'right', 600); };
    text(x, c.id ?? '', at[0], y, ink('cloud'), 13.5, 'left', 600); cell(c.vrot ? (c.vrot * 1.944).toFixed(0) : '–', at[1], c.vrot > 23 ? 2 : c.vrot > 15 ? 1 : 0); cell(c.mehs > 5 ? (c.mehs / 25.4).toFixed(2) : '–', at[2], c.mehs > 50 ? 2 : c.mehs > 25 ? 1 : 0); cell(c.vil.toFixed(0), at[3], 0); cell((mi ? c.top * 3.281 : c.top).toFixed(0), at[4], 0);
  });
}
/** Color scale along the bottom left of a map. */
/** Names of the echo types in rows that end at `b`, for a picture of a product without a scale. */
export function drawKinds(x: X, a: number, b: number, w: number) {
  x.save(); x.font = '500 12px sans-serif'; const rows: { c: string; t: string; at: number }[][] = [[]]; let at = 0;
  for (const k of HCA_CLASSES) { const len = 16 + x.measureText(k.name).width + 12; if (at + len > w && at) { rows.push([]); at = 0; } rows[rows.length - 1].push({ c: `rgb(${k.color.join(' ')})`, t: k.name, at }); at += len; }
  rows.forEach((r, i) => { const y = b - (rows.length - 1 - i) * 17; for (const q of r) { x.fillStyle = q.c; x.fillRect(a + q.at, y - 9, 10, 10); outlined(x, q.t, a + q.at + 15, y, 12); } }); x.restore();
}
export function drawScale(x: X, pal: Palette, a: number, b: number, w: number) {
  const lut = paletteLut(pal), c = document.createElement('canvas'), d = new ImageData(LUT_N, 1), [lo, hi] = nativeRange(pal).map((v) => v * pal.factor); c.width = LUT_N; c.height = 1;
  for (let i = 0; i < LUT_N; i++) d.data.set([lut[i * 4], lut[i * 4 + 1], lut[i * 4 + 2], Math.max(110, lut[i * 4 + 3])], i * 4);
  c.getContext('2d')!.putImageData(d, 0, 0); x.fillStyle = '#141726'; x.fillRect(a - 1, b - 1, w + 2, 11); x.drawImage(c, a, b, w, 9);
  const raw = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw)!;
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) { const f = (v - lo) / (hi - lo); if (f > 0.03 && f < 0.85) outlined(x, String(+v.toFixed(2)), a + f * w, b + 24, 12, 'center'); } outlined(x, pal.units, a + w, b + 24, 12, 'right');
}
