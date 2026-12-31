/** Color tables for color blindness, checked through a simulation of each kind (Machado, Oliveira and Fernandes 2009, full severity) and the CIEDE2000 color difference. */
import { describe, expect, it } from 'vitest';
import { colorAt, DEFAULTS, paletteLut, parsePal, toPal, validPalette, type Palette } from '../src/render/palettes';
import { SAFE, SAFE_REF, SAFE_RHO, SAFE_VEL } from '../src/render/safe';

type V = number[];
const SIGHT: Record<string, V[]> = {
  usual: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function lab(rgb: V, m: V[]): V {
  const l = rgb.slice(0, 3).map(lin), [r, g, b] = m.map((w) => Math.min(1, Math.max(0, w[0] * l[0] + w[1] * l[1] + w[2] * l[2]))), f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function de2000([L1, a1, b1]: V, [L2, a2, b2]: V) {
  const R = Math.PI / 180, cm = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7))), A1 = a1 * (1 + G), A2 = a2 * (1 + G), C1 = Math.hypot(A1, b1), C2 = Math.hypot(A2, b2);
  const h = (a: number, b: number) => (a || b ? (Math.atan2(b, a) / R + 360) % 360 : 0), h1 = h(A1, b1), h2 = h(A2, b2); let dh = C1 * C2 ? h2 - h1 : 0; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
  const H = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * R), Lm = (L1 + L2) / 2, Cm = (C1 + C2) / 2, hm = !(C1 * C2) ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * R) + 0.24 * Math.cos(2 * hm * R) + 0.32 * Math.cos((3 * hm + 6) * R) - 0.2 * Math.cos((4 * hm - 63) * R), SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + 0.045 * Cm, SH = 1 + 0.015 * Cm * T;
  const RT = -Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * R) * 2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)), l = (L2 - L1) / SL, c = (C2 - C1) / SC, k = H / SH;
  return Math.sqrt(l * l + c * c + k * k + RT * c * k);
}
const REF = [5, 15, 25, 35, 45, 55, 65, 75], VEL = [-140, -100, -80, -60, -40, -20, 0, 20, 40, 60, 80, 100, 140], RHO = [0.2, 0.45, 0.65, 0.8, 0.9, 0.95, 0.97, 0.99, 1.05];
const shades = (p: Palette, at: number[], m: V[]) => at.map((v) => lab(colorAt(p, v), m));
const least = (s: V[]) => Math.min(...s.flatMap((a, i) => s.slice(i + 1).map((b) => de2000(a, b))));
const rising = (s: V[], by = 0) => s.every((x, i) => !i || x[0] - s[i - 1][0] > by);
/** Far above the difference of 2 or so that is just noticeable side by side. */
const CLEAR = 8;

it('measures color difference as published', () => {
  // Pairs 1, 7 and 17 of Sharma, Wu and Dalal (2005)
  expect(de2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3); expect(de2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 3); expect(de2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 3);
  for (const m of Object.values(SIGHT)) { const g = lab([128, 128, 128], m); expect(Math.hypot(g[1], g[2])).toBeLessThan(0.1); }
});
it('can tell a table that is not safe', () => {
  const at = [27, 34, 40, 48, 55, 62, 70];
  for (const k of ['protanopia', 'deuteranopia']) expect(rising(shades(DEFAULTS.REF, at, SIGHT[k]))).toBe(false);
  expect(least([[255, 0, 0], [148, 118, 0]].map((c) => lab(c, SIGHT.deuteranopia)))).toBeLessThan(least([[255, 0, 0], [148, 118, 0]].map((c) => lab(c, SIGHT.usual))) / 2);
});
describe.each(Object.entries(SIGHT))('with %s sight', (_, m) => {
  it('keeps every step apart from every other', () => { for (const [p, at] of [[SAFE_REF, REF], [SAFE_VEL, VEL], [SAFE_RHO, RHO]] as const) expect(least(shades(p, at, m))).toBeGreaterThan(CLEAR); });
  it('gets lighter with stronger echo and higher correlation', () => { expect(rising(shades(SAFE_REF, REF, m), 4)).toBe(true); expect(rising(shades(SAFE_RHO, RHO, m), 4)).toBe(true); });
  it('gets lighter in both directions from a neutral zero', () => {
    const s = shades(SAFE_VEL, VEL, m); expect(rising(s.slice(6), 4)).toBe(true); expect(rising(s.slice(0, 7).reverse(), 4)).toBe(true); expect(Math.hypot(s[6][1], s[6][2])).toBeLessThan(1);
    // Equal speeds are about equally light, so neither direction looks stronger
    for (let i = 1; i <= 6; i++) expect(Math.abs(s[6 - i][0] - s[6 + i][0])).toBeLessThan(12);
  });
  it('keeps toward and away far apart', () => { for (const v of [20, 40, 60, 80]) expect(least(shades(SAFE_VEL, [-v, v], m))).toBeGreaterThan(20); });
  it('keeps range folding apart from any wind', () => expect(Math.min(...shades(SAFE_VEL, VEL, m).map((x) => de2000(x, lab(SAFE_VEL.rf, m))))).toBeGreaterThan(CLEAR));
  it('has no reversal between steps either', () => { for (const [p, a, b] of [[SAFE_REF, 5, 80], [SAFE_RHO, 0.2, 1.05], [SAFE_VEL, 0, 140]] as const) { const s = shades(p, Array.from({ length: 200 }, (_, i) => a + ((b - a) * i) / 199), m); expect(rising(s, -0.05)).toBe(true); } });
});
it('works wherever a color table does', () => {
  expect(Object.keys(SAFE).sort()).toEqual(['CREF', 'REF', 'RHO', 'SRV', 'VEL', 'VELD']);
  for (const [id, p] of Object.entries(SAFE)) { expect(validPalette(JSON.parse(JSON.stringify(p)))).toBe(true); expect(paletteLut(p)).toHaveLength(4096); expect(p.factor).toBe(DEFAULTS[id as 'REF'].factor); expect(p.units).toBe(DEFAULTS[id as 'REF'].units); const back = parsePal(toPal(id as 'REF', p), 'x.pal'); expect(back.palette.stops.map((s) => [s.v, ...s.c])).toEqual(p.stops.map((s) => [s.v, ...s.c])); expect(back.ids).toContain(id); }
});
