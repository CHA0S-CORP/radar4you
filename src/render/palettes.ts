import type { Field } from '../radar/types';
import { HCA_PALETTE } from '../radar/hca';

export type ProductId = Field | 'SRV';
export interface Stop { v: number; c: number[]; to?: number[] }
export interface Palette { name: string; units: string; /** display = native * factor */ factor: number; stops: Stop[]; rf: number[]; source?: string }
export interface Product { id: ProductId; field: Field; name: string; short: string; hint: string; group: 'Base' | 'Wind' | 'Particle' | 'Volume'; digits: number; pal: string[] }

export const PRODUCTS: Product[] = [
  { id: 'REF', field: 'REF', name: 'Reflectivity', short: 'Refl', hint: 'Echo strength on one tilt', group: 'Base', digits: 1, pal: ['BR', 'REF'] },
  { id: 'CREF', field: 'CREF', name: 'Composite', short: 'Comp', hint: 'Strongest echo in the column', group: 'Base', digits: 1, pal: ['CR'] },
  { id: 'VELD', field: 'VELD', name: 'Velocity', short: 'Vel', hint: 'Toward and away from the radar, unfolded', group: 'Wind', digits: 0, pal: ['BV', 'VEL'] },
  { id: 'SRV', field: 'VELD', name: 'Storm-relative', short: 'SRV', hint: 'Velocity with storm motion removed', group: 'Wind', digits: 0, pal: ['SRV', 'SRM'] },
  { id: 'ROT', field: 'ROT', name: 'Rotation', short: 'Rot', hint: 'Azimuthal shear; warm is cyclonic', group: 'Wind', digits: 2, pal: ['NROT', 'ROT'] },
  { id: 'SW', field: 'SW', name: 'Spectrum width', short: 'SW', hint: 'Turbulence inside the beam', group: 'Wind', digits: 0, pal: ['SW'] },
  { id: 'VEL', field: 'VEL', name: 'Velocity, raw', short: 'Raw', hint: 'As received, before unfolding', group: 'Wind', digits: 0, pal: [] },
  { id: 'RHO', field: 'RHO', name: 'Correlation', short: 'CC', hint: 'How alike the targets are; debris is low', group: 'Particle', digits: 3, pal: ['CC', 'RHO'] },
  { id: 'ZDR', field: 'ZDR', name: 'Differential refl.', short: 'ZDR', hint: 'Drop shape; big drops are high', group: 'Particle', digits: 2, pal: ['ZDR'] },
  { id: 'KDP', field: 'KDP', name: 'Specific phase', short: 'KDP', hint: 'Heavy rain, even through hail', group: 'Particle', digits: 2, pal: ['KDP'] },
  { id: 'PHI', field: 'PHI', name: 'Differential phase', short: 'PhiDP', hint: 'Accumulated phase shift', group: 'Particle', digits: 0, pal: ['PHI', 'PHIDP'] },
  { id: 'HCA', field: 'HCA', name: 'Echo type', short: 'Type', hint: 'Best guess at what the radar sees', group: 'Particle', digits: 0, pal: [] },
  { id: 'ET', field: 'ET', name: 'Echo tops', short: 'Tops', hint: 'Highest 18 dBZ echo above the radar', group: 'Volume', digits: 1, pal: ['ET'] },
  { id: 'VIL', field: 'VIL', name: 'VIL', short: 'VIL', hint: 'Liquid water in the column', group: 'Volume', digits: 1, pal: ['VIL'] },
  { id: 'VILD', field: 'VILD', name: 'VIL density', short: 'VILD', hint: 'VIL divided by storm depth', group: 'Volume', digits: 2, pal: ['VILD'] },
  { id: 'MEHS', field: 'MEHS', name: 'Hail size', short: 'Hail', hint: 'Largest expected hail (MEHS)', group: 'Volume', digits: 2, pal: ['MEHS'] },
  { id: 'POSH', field: 'POSH', name: 'Severe hail odds', short: 'POSH', hint: 'Probability of hail 0.75 inch or larger', group: 'Volume', digits: 0, pal: ['POSH'] },
  { id: 'HSWATH', field: 'HSWATH', name: 'Hail swath', short: 'Hail path', hint: 'Largest hail estimate at each place during the loop', group: 'Volume', digits: 2, pal: ['HSWATH'] },
  { id: 'RSWATH', field: 'RSWATH', name: 'Rotation tracks', short: 'Rot path', hint: 'Strongest cyclonic rotation at each place during the loop', group: 'Volume', digits: 2, pal: ['RSWATH'] },
  { id: 'RAIN', field: 'RAIN', name: 'Rain total', short: 'Rain', hint: 'Estimated rain during the loop', group: 'Volume', digits: 2, pal: ['RAIN'] },
];
export const product = (id: ProductId) => PRODUCTS.find((p) => p.id === id)!;
export const isColumn = (id: ProductId) => product(id).group === 'Volume' || id === 'CREF';

/** Built from every scan in the loop, so the playhead does not change it. */
export const isLoop = (id: ProductId): id is 'HSWATH' | 'RSWATH' | 'RAIN' => id === 'HSWATH' || id === 'RSWATH' || id === 'RAIN';
/** Values are names, not amounts: never averaged, smoothed or measured along a scale. */
export const isLabel = (id: ProductId) => id === 'HCA';
/** Would give the answer away in the practice storm. */
export const givesAway = (id: ProductId) => isLoop(id) || isLabel(id) || id === 'MEHS' || id === 'POSH';
const NEEDS: Partial<Record<ProductId, string>> = { HCA: 'RHO', KDP: 'PHI', PHI: 'PHI', RHO: 'RHO', ZDR: 'ZDR' };
/** False when this scan is known not to hold a product, as with scans from before dual polarization. */
export const collected = (tilts: { fields: string[] }[] | undefined, id: ProductId) => !tilts || !NEEDS[id] || tilts.some((t) => t.fields.includes(NEEDS[id]!));
/** Products that one imported color table covers. */
export const family = (id: ProductId): ProductId[] => ([['REF', 'CREF'], ['VELD', 'SRV', 'VEL']] as ProductId[][]).find((f) => f.includes(id)) ?? [id];

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ramp = (s: string): Stop[] => s.trim().split(/\s+/).map((t) => { const [v, a, b] = t.split('/'); const c = a.split('@'), d = b?.split('@'); return { v: +v, c: [...hex(c[0]), c[1] ? +c[1] : 255], to: d ? [...hex(d[0]), d[1] ? +d[1] : 255] : undefined }; });
const RF = [92, 74, 120, 210];
const REF = ramp('-10/#5b6284@0 5/#5b6284@110 15/#5f7fa6@210 20/#3f9db0 27/#2fae8c 34/#2c8f45 40/#f3e35c/#f0b63a 48/#f0923a/#e0532f 55/#d32a3a/#9c1440 62/#b01a7a/#e060c8 70/#f4b8f0/#ffffff 80/#ffffff');
const VEL = ramp('-140/#f0d8ff -100/#a070ff -80/#4a4be0 -60/#22a6e8 -45/#37e0c0 -30/#27b562 -12/#1d6a43 -2/#46605a 2/#6a5757 12/#7d2b33 30/#cf2f38 45/#ff6a3c 60/#ffb347 80/#ffe98a 100/#ff9ad0 140/#ffffff');
const VILR = ramp('0/#3c4f7a@120 5/#3f7fb0 15/#35b08f 25/#7cc64a 35/#f0dc50 45/#f29a3c 55/#e2473a 65/#b8237a 80/#f3c4f2');
const HAILR = ramp('0/#3c4f7a@0 0.25/#3f7fb0 0.75/#35b08f 1/#f0dc50 1.5/#f0a03c 2/#e2473a 2.75/#b8237a 4/#f3c4f2');
const mk = (name: string, units: string, factor: number, stops: Stop[]): Palette => ({ name, units, factor, stops, rf: RF });
export const DEFAULTS: Record<ProductId, Palette> = {
  REF: mk('Anvil', 'dBZ', 1, REF), CREF: mk('Anvil', 'dBZ', 1, REF),
  VEL: mk('Couplet', 'kt', 1.943844, VEL), VELD: mk('Couplet', 'kt', 1.943844, VEL), SRV: mk('Couplet', 'kt', 1.943844, VEL),
  SW: mk('Shear', 'kt', 1.943844, ramp('0/#2b3150 6/#4d5a8c 12/#4f93a8 18/#8fc67c 24/#f0d860 32/#ee8a3e 42/#d8364c 60/#f6c0ea')),
  ROT: mk('Spin', '10⁻² s⁻¹', 1, ramp('-3/#7fe0ff -1.5/#3a7fe0 -0.6/#394a86@190 -0.25/#394a86@0 0.25/#6a5a3a@0 0.5/#9a7a30@200 0.9/#ffd84d 1.4/#ff8a3c 2/#ff3c50 3/#f26cf0 5/#ffffff')),
  RHO: mk('Debris', '', 1, ramp('0.2/#1c1f30 0.45/#3c3a86 0.65/#4f7fe0 0.78/#46c8c0 0.86/#6cd46a 0.92/#f2e25a 0.96/#f0903c 0.985/#c8303f 1/#7a1a48 1.05/#f0b8e0')),
  ZDR: mk('Oblate', 'dB', 1, ramp('-4/#1c1f30 -1/#7a80a0 0/#d5d9e8 0.5/#4a62c0 1.25/#3fb0c8 2/#46c060 3/#f0e058 4/#ee8a3c 5/#d83048 7/#f0a0e0 8/#ffffff')),
  KDP: mk('Downpour', '°/km', 1, ramp('-2/#4a4f70 -0.3/#4a4f70@140 0.3/#4a4f70@140 0.75/#4a86c8 1.5/#3fc0a0 2.5/#8ad04a 3.5/#f2dc50 5/#ee7a3a 7/#d82c58 10/#f6c0f0')),
  PHI: mk('Wheel', '°', 1, ramp('0/#2b3a78 60/#3f8fc0 120/#40b880 180/#d8d850 240/#e8803c 300/#c83060 360/#e8b0e8')),
  ET: mk('Overshoot', 'kft', 3.28084, ramp('0/#3c4f7a@130 15/#3f7fb0 25/#35b08f 35/#8fcf4a 45/#f0dc50 52/#ee8a3c 60/#d8304a 70/#f3c4f2')),
  VIL: mk('Soak', 'kg/m²', 1, VILR),
  VILD: mk('Core', 'g/m³', 1, ramp('0/#3c4f7a@120 1/#3f7fb0 2/#35b08f 3/#f0dc50 3.5/#ee8a3c 4/#d8304a 5/#b8237a 7/#f3c4f2')),
  MEHS: mk('Stones', 'in', 1 / 25.4, HAILR), HSWATH: mk('Stones', 'in', 1 / 25.4, HAILR), HCA: HCA_PALETTE,
  RSWATH: mk('Trail', '10⁻² s⁻¹', 1, ramp('0/#6a5a3a@0 0.4/#6a5a3a@0 0.5/#9a7a30@200 0.9/#ffd84d 1.4/#ff8a3c 2/#ff3c50 3/#f26cf0 5/#ffffff')),
  RAIN: mk('Gauge', 'in', 1 / 25.4, ramp('0/#3c4f7a@0 0.05/#3c4f7a@150 0.25/#3f7fb0 0.5/#35b08f 1/#7cc64a 1.5/#f0dc50 2.5/#f29a3c 4/#e2473a 6/#b8237a 10/#f3c4f2')),
  POSH: mk('Odds', '%', 1, ramp('0/#3c4f7a@0 10/#3f7fb0 30/#35b08f 50/#f0dc50 70/#ee8a3c 90/#d8304a 100/#f3c4f2')),
};
/** A color table read back from saved settings: anything damaged would stop the page from drawing. */
export function validPalette(p: any): p is Palette {
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x), rgb = (c: unknown) => Array.isArray(c) && c.length >= 3 && c.every(num);
  return !!p && typeof p.name === 'string' && typeof p.units === 'string' && num(p.factor) && p.factor !== 0 && rgb(p.rf) && Array.isArray(p.stops) && p.stops.every((s: any) => s && num(s.v) && rgb(s.c) && (s.to === undefined || rgb(s.to))) && p.stops.length > 1 && p.stops[0].v < p.stops[p.stops.length - 1].v;
}
const span = (p: Palette) => [p.stops[0].v, p.stops[p.stops.length - 1].v] as const;
/** Value range in native units covered by the lookup texture. */
export const nativeRange = (p: Palette) => { const [a, b] = span(p); return [a / p.factor, b / p.factor] as const; };
export function colorAt(p: Palette, v: number): number[] {
  const s = p.stops;
  if (v <= s[0].v) return s[0].c;
  for (let i = 1; i < s.length; i++) if (v < s[i].v) { const a = s[i - 1], e = a.to ?? s[i].c, f = (v - a.v) / (s[i].v - a.v); return a.c.map((c, k) => c + (e[k] - c) * f); }
  return s[s.length - 1].c;
}
const lutCache = new WeakMap<Palette, Uint8Array>();
export const LUT_N = 1024;
export function paletteLut(p: Palette): Uint8Array {
  let o = lutCache.get(p);
  if (o) return o;
  o = new Uint8Array(LUT_N * 4);
  const [a, b] = span(p);
  for (let i = 0; i < LUT_N; i++) o.set(colorAt(p, a + ((b - a) * i) / (LUT_N - 1)).map(Math.round), i * 4);
  lutCache.set(p, o);
  return o;
}

/** Read a .pal colour table. Returns which products it applies to along with the palette. */
export function parsePal(text: string, file: string): { ids: ProductId[]; palette: Palette } {
  let code = '', units = '', scale = 1; const stops: Stop[] = []; let rf = RF;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9]+)\s*:\s*([^;]*)/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), n = m[2].trim().split(/[\s,]+/).map(Number);
    if (k === 'product') code = m[2].trim().toUpperCase();
    else if (k === 'units') units = m[2].trim();
    else if (k === 'scale') scale = n[0] || 1;
    else if (k === 'rf') rf = [n[0], n[1], n[2], n[3] ?? 255];
    else if (/^(solid)?color4?$/.test(k) && n.length >= 4 && n.every((x) => isFinite(x))) {
      const a4 = k.endsWith('4') && n.length >= 5, w = a4 ? 4 : 3, c = [...n.slice(1, 1 + w), ...(a4 ? [] : [255])];
      const t = n.length >= 1 + 2 * w ? [...n.slice(1 + w, 1 + 2 * w), ...(a4 ? [] : [255])] : k.startsWith('solid') ? c : undefined;
      stops.push({ v: n[0], c, to: t });
    }
  }
  if (stops.length < 2) throw new Error(`${file} has no colour stops. Expected lines such as "Color: 20 64 192 128".`);
  stops.sort((a, b) => a.v - b.v);
  if (stops[0].v === stops[stops.length - 1].v) throw new Error(`${file} gives every color the same value, ${stops[0].v}, so there is no scale to draw.`);
  const hit = PRODUCTS.find((p) => p.pal.includes(code) || p.id === code);
  if (!hit) throw new Error(`${file} is for product "${code || 'unknown'}", which Radar4You does not draw.`);
  // Raw velocity has no code of its own, so its export says in a comment which map it came from
  const ids: ProductId[] = /^; Radar4You: VEL\s*$/m.test(text) ? ['VEL'] : hit.id === 'REF' || hit.id === 'VELD' ? family(hit.id) : [hit.id];
  const def = DEFAULTS[hit.id], u = units.toLowerCase();
  // Native units are m/s, km and mm. A file without a Scale line is read in the units it names
  const known: [RegExp, number][] = def.units === 'kt' ? [[/km\/?h|kph|kmph/, 3.6], [/mph/, 2.236936], [/m\/s|mps/, 1], [/./, 1.943844]] : hit.id === 'ET' ? [[/kft/, 3.28084], [/km/, 1], [/f(ee)?t/, 3280.84], [/^m(et|$)/, 1000]] : hit.id === 'MEHS' || hit.id === 'HSWATH' || hit.id === 'RAIN' ? [[/mm/, 1], [/cm/, 0.1]] : [];
  const factor = scale !== 1 ? scale : known.find(([r]) => r.test(u))?.[1] ?? (hit.id === 'RHO' && stops[stops.length - 1].v > 2 ? 100 : def.factor);
  return { ids, palette: { name: file.replace(/\.(pal|txt)$/i, ''), units: units || def.units, factor, stops, rf, source: text } };
}
export function toPal(id: ProductId, p: Palette): string {
  const c = (x: number[]) => x.map(Math.round).join(' ');
  return [...(id === 'VEL' ? ['; Radar4You: VEL', 'Product: BV'] : [`Product: ${product(id).pal[0] ?? id}`]), `Units: ${p.units}`, `Scale: ${p.factor}`, ...p.stops.map((s) => `Color4: ${s.v} ${c(s.c)}${s.to ? ' ' + c(s.to) : ''}`), `RF: ${c(p.rf)}`].join('\n') + '\n';
}
