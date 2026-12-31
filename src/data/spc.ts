/**
 * Storm Prediction Center outlooks and mesoscale discussions, live and past, from Iowa State's archive of the originals.
 * Everything is asked for "as of" a moment: a later outlook, or a later correction of one, is never passed off as what was known then.
 */
import { get as http } from './http';
import { contains } from './hazards';
import { productText } from './warningText';

export type Day = 1 | 2 | 3;
export type AreaKind = 'risk' | 'tornado' | 'wind' | 'hail' | 'any';
type Ring = [lon: number, lat: number][];
/** An outer ring, then the holes in it. */
export type Poly = Ring[];
export interface Area {
  kind: AreaKind; /** SPC's own label: "ENH", "0.15", "SIGN", "CIG2". */ code: string; title: string; /** What it means, in plain words. */ words: string;
  /** Orders areas of one kind, weakest first. Areas are bands: the ground inside a higher one is cut out of the lower one. */ rank: number;
  /** An area of possible extreme severity, laid over the bands. */ intense: boolean; /** SPC's published fill color, which is the lighter of its two and readable on a dark map. */ color: string; polys: Poly[];
}
export interface Outlook { id: string; day: Day; issued: number; begins: number; ends: number; areas: Area[]; /** Issued with no thunderstorm area at all. */ quiet: boolean; url: string }
/** `missing` says what could not be shown, so a gap is never read as "no risk". No outlook and nothing missing means none was in force. */
export interface OutlookAnswer { outlook: Outlook | null; missing: string[] }
export interface Discussion { id: string; num: number; issued: number; ends: number; about: string; /** Chance of a watch, in percent. */ watch: number | null; polys: Poly[]; product: string; url: string }
export interface DiscussionAnswer { list: Discussion[]; missing: string[] }

const ROOT = 'https://mesonet.agron.iastate.edu/api/1/nws', SPC = 'https://www.spc.noaa.gov/products', MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const p2 = (n: number) => String(n).padStart(2, '0'), ymd = (t: number) => new Date(t).toISOString().slice(0, 10), stamp = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';
const time = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN), tidy = (v: unknown, n: number) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* ---------- requests ---------- */
/** When Iowa State stops answering, a loop should not wait out every scan in turn. */
let down = 0;
const kept = new Map<string, { at: number; p: Promise<unknown> }>();
/** Forgets what was loaded, for a "try again" button. */
export const askSpcAgain = () => { down = 0; kept.clear(); };
function once<T>(key: string, settled: number, f: () => Promise<T>): Promise<T> {
  let e = kept.get(key);
  if (!e || (e.at < settled && Date.now() - e.at > 2 * MIN)) { const mine = (e = { at: Date.now(), p: f() }); kept.delete(key); kept.set(key, e); if (kept.size > 120) kept.delete(kept.keys().next().value!); e.p.catch(() => { if (kept.get(key) === mine) kept.delete(key); }); }
  return e.p as Promise<T>;
}
async function json(path: string): Promise<Record<string, unknown>> {
  if (Date.now() < down) throw new Error('mesonet.agron.iastate.edu did not answer');
  let r: Response; try { r = await http(`${ROOT}/${path}`, { timeout: 15000, tries: 2 }); } catch (e) { down = Date.now() + 9000; throw e; }
  if (!r.ok) { if (r.status >= 500 || r.status === 429) down = Date.now() + 9000; throw new Error(`mesonet.agron.iastate.edu answered ${r.status}`); }
  const s = await r.text(); if (s.length > 6e6) throw new Error('The outlook file is too large.');
  const d = JSON.parse(s); if (!d || typeof d !== 'object') throw new Error('The outlook archive sent an answer that cannot be read.'); return d;
}
const list = (d: Record<string, unknown>, k: string): any[] => { if (!Array.isArray(d[k])) throw new Error('The outlook archive sent an answer that cannot be read.'); return d[k].slice(0, 2000); };

/* ---------- outlines ---------- */
/** Coastlines come with thousands of points. Closer than about a kilometer they add nothing at map scale. */
function ring(r: unknown): Ring | null {
  if (!Array.isArray(r) || r.length > 50000) return null; const o: Ring = [];
  for (const p of r) { const x = p?.[0], y = p?.[1]; if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return null; const q = o[o.length - 1]; if (!q || Math.hypot(x - q[0], y - q[1]) > 0.012) o.push([x, y]); }
  if (o.length < 3) return null; const a = o[0], b = o[o.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) o.push([a[0], a[1]]); return o.length > 3 ? o : null;
}
/** Outer rings with their holes. Null when any outer ring or hole is unreadable, because half an outline would mislead; specks under a kilometer are left out. */
export function polygons(g: unknown): Poly[] | null {
  const q = g as { type?: string; coordinates?: unknown } | null, all = q?.type === 'Polygon' ? [q.coordinates] : q?.type === 'MultiPolygon' ? q.coordinates : null; if (!Array.isArray(all) || all.length > 500) return null;
  const out: Poly[] = [];
  for (const p of all) { if (!Array.isArray(p) || !p.length) return null; const rs: Ring[] = []; for (const [i, raw] of p.entries()) { const r = ring(raw); if (r) rs.push(r); else if (!Array.isArray(raw) || raw.some((v) => !Number.isFinite(v?.[0]) || !Number.isFinite(v?.[1]) || Math.abs(v[0]) > 180 || Math.abs(v[1]) > 90)) return null; else if (!i) break; } if (rs.length) out.push(rs); }
  return out.length ? out : null;
}
const covers = (ps: Poly[], lat: number, lon: number) => ps.some((p) => contains(p, lat, lon));

/* ---------- words and colors ---------- */
/** The five-step scale began on October 22, 2014. Before it there were three steps, so a level "of 5" would be wrong. */
const FIVE = Date.UTC(2014, 9, 22);
const RISK: Record<string, [name: string, words: string, color: string]> = {
  TSTM: ['General thunderstorms', 'Thunderstorms are possible. Severe ones are not expected.', '#C1E9C1'], MRGL: ['Marginal risk', 'Isolated severe thunderstorms are possible.', '#66A366'], SLGT: ['Slight risk', 'Scattered severe thunderstorms are possible.', '#FFE066'],
  ENH: ['Enhanced risk', 'Numerous severe thunderstorms are possible.', '#FFA366'], MDT: ['Moderate risk', 'Widespread severe thunderstorms are likely.', '#E06666'], HIGH: ['High risk', 'Widespread severe thunderstorms are expected.', '#EE99EE'],
};
export const RISKS = Object.keys(RISK);
const KIND: Record<string, AreaKind> = { CATEGORICAL: 'risk', TORNADO: 'tornado', WIND: 'wind', HAIL: 'hail', 'ANY SEVERE': 'any' };
const WHAT = { tornado: 'a tornado', wind: 'damaging thunderstorm wind', hail: 'large hail', any: 'any severe weather' }, NAME = { tornado: 'Tornado', wind: 'Wind', hail: 'Hail', any: 'Severe weather' };
const BIG = { tornado: 'tornadoes rated EF2 or stronger', wind: 'gusts of 75 mph or more', hail: 'hail 2 inches or larger', any: 'significant severe weather' };
/** Percent, and the color SPC gives it: tornadoes, then the others. */
const STEP: [pct: number, tornado: string, other: string][] = [[2, '#79BA7A', '#79BA7A'], [5, '#BD998A', '#C5A392'], [10, '#FFE481', '#FFE481'], [15, '#FF8080', '#FFEB7F'], [30, '#FF80FF', '#FF7F7F'], [45, '#C896F7', '#FF7FFF'], [60, '#88AFC5', '#C896F7']];
const CIG = { tornado: ['', 'stronger tornadoes (EF2 or more) are more likely than usual', 'EF3 or stronger tornadoes are more likely than usual', 'violent tornadoes (EF4 or more) are more likely than usual'], wind: ['', 'gusts of 75 mph or more are more likely than usual', 'gusts of 85 mph or more are more likely than usual', 'an extreme, long-lived windstorm is more likely than usual'], hail: ['', 'hail of 2 inches or more is more likely than usual', 'hail of 3.5 inches or more is more likely than usual', ''], any: ['', '', '', ''] };
function area(kind: AreaKind, code: string, begins: number, polys: Poly[]): Area | null {
  if (kind === 'risk') { const i = RISKS.indexOf(code); if (i < 0) return null; const [title, words, color] = RISK[code]; return { kind, code, title: i && begins >= FIVE ? `${title}, level ${i} of 5` : title, words, rank: i, intense: false, color, polys }; }
  if (code === 'SIGN') return { kind, code, title: `${NAME[kind]}: significant`, words: `At least a 10% chance of ${BIG[kind]} within 25 miles of any point here.`, rank: 100, intense: true, color: '#D5D5D5', polys };
  const g = /^CIG([1-3])$/.exec(code); if (g) { const w = CIG[kind][+g[1]]; return { kind, code, title: `${NAME[kind]}: intensity level ${g[1]}`, words: w ? `If ${kind === 'tornado' ? 'tornadoes form' : 'severe storms form'}, ${w}.` : 'If severe storms form, they could be stronger than usual.', rank: 100 + +g[1], intense: true, color: '#D5D5D5', polys }; }
  const pct = /^0?\.\d+$/.test(code) ? Math.round(+code * 100) : 0; if (pct < 1) return null;
  const s = STEP.findLast((x) => x[0] <= pct) ?? STEP[0]; return { kind, code, title: `${NAME[kind]}: ${pct}%`, words: `${pct}% chance of ${WHAT[kind]} within 25 miles of any point here.`, rank: pct, intense: false, color: s[kind === 'tornado' ? 1 : 2], polys };
}

/* ---------- outlooks ---------- */
/** SPC's pages are named by the scheduled hour, some of which follow Central time. Pages start in 2003, and day 3 names are steady only from 2011. */
function page(day: Day, cycle: number, issued: number, begins: number): string {
  const at = day === 1 ? begins : issued, d = new Date(at), y = d.getUTCFullYear(), summer = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' }).format(d).includes('CDT');
  if (y < (day === 3 ? 2011 : 2003)) return 'https://www.spc.noaa.gov/archive/';
  const hm = day === 1 ? { 1: '0100', 6: '1200', 13: '1300', 16: '1630', 20: '2000' }[cycle] : day === 2 ? (cycle === 17 ? '1730' : summer ? '0600' : '0700') : cycle === 20 ? '1930' : summer ? '0730' : '0830';
  return `${SPC}/outlook/archive/${y}/day${day}otlk_${y}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}_${hm}.html`;
}
/** Null when the file has no outlook in it. An outlook without thunderstorms is a real one, and is `quiet`. */
export function readOutlook(d: unknown, day: Day, cycle: number): Outlook | null {
  const fs = (d as { features?: unknown } | null)?.features; if (!Array.isArray(fs) || !fs.length) return null;
  const p = fs[0]?.properties ?? {}, issued = time(p.product_issue), begins = time(p.issue), ends = time(p.expire); if (!isFinite(issued) || !(ends > begins)) throw new Error('The outlook has no readable times.');
  const areas: Area[] = [];
  for (const f of fs.slice(0, 200)) {
    const kind = KIND[String(f?.properties?.category)], code = String(f?.properties?.threshold); if (!f?.geometry && !kind) continue; // how a quiet outlook is written
    // An area that cannot be read may be the most dangerous one, so the outlook is refused rather than drawn without it
    const ps = polygons(f?.geometry), a = kind && ps && area(kind, code, begins, ps); if (!a) throw new Error('Part of the outlook could not be read.'); areas.push(a);
  }
  return { id: `${day}.${stamp(issued)}`, day, issued, begins, ends, areas: areas.sort((a, b) => a.rank - b.rank), quiet: !areas.length, url: page(day, cycle, issued, begins) };
}
/** The archive files an outlook by date and scheduled hour. The first guess is almost always right; the second covers one sent early or corrected late. */
function filed(day: Day, sent: number): { date: string; cycle: number }[] {
  const h = (sent % DAY) / HOUR, on = (cycle: number, add = 0) => ({ date: ymd(sent + add), cycle });
  if (day === 2) return [on(h < 12 ? 7 : 17, DAY), on(h < 12 ? 17 : 7, DAY)]; if (day === 3) return [on(h < 14 ? 8 : 20, 2 * DAY), on(h < 14 ? 20 : 8, 2 * DAY)];
  return h < 4 ? [on(1, -DAY), on(20, -DAY)] : h < 11.5 ? [on(6), on(1, -DAY)] : h < 14.5 ? [on(13), on(h < 13 ? 6 : 16)] : h < 18.75 ? [on(16), on(h < 16 ? 13 : 20)] : h < 22.5 ? [on(20), on(16)] : [on(20), on(1)];
}
const sentOn = (pil: string, date: string) => once(`l${pil}${date}`, Date.parse(date) + DAY + 6 * HOUR, async () => list(await json(`afos/list.json?pil=${pil}&date=${date}`), 'data').map((x) => ({ pil: String(x?.pil), id: String(x?.product_id), at: time(x?.entered) })).filter((x) => isFinite(x.at) && /^\d{12}-[A-Z0-9-]{12,24}$/.test(x.id)));
const fetchOutlook = (day: Day, date: string, cycle: number, settled: number) => once(`o${day}${date}${cycle}`, settled, async () => readOutlook(await json(`spc_outlook.geojson?day=${day}&valid=${date}&cycle=${cycle}&outlook_type=C`), day, cycle));
/**
 * The outlook in force at a moment. Day 1 must have been issued and its period begun. Days 2 and 3 are about a later day, so they
 * count from when they were issued until the next one; `begins` and `ends` say which period they are for.
 */
export async function outlookAt(t: number, day: Day): Promise<OutlookAnswer> {
  const now = Date.now(), title = `day ${day} outlook`; if (!isFinite(t) || t > now + 5 * MIN) return { outlook: null, missing: [] };
  const sent = (await Promise.all([ymd(t), ymd(t - DAY)].map((d) => sentOn('PTS', d)))).flat();
  if (!sent.length) return { outlook: null, missing: [`${title}, which is not in the archive for this date`] };
  const before = sent.filter((x) => x.pil === `PTSDY${day}` && x.at <= t).sort((a, b) => b.at - a.at).slice(0, 6);
  for (const x of before) {
    let later = false, early = false;
    for (const { date, cycle } of filed(day, x.at)) {
      const o = await fetchOutlook(day, date, cycle, x.at + 12 * HOUR); if (!o) continue;
      if (Math.abs(o.issued - x.at) > 5 * MIN) { if (o.issued > t) { if (day === 1 && o.begins > t) early = true; else later = true; } continue; }
      if (o.issued > t || (day === 1 && o.begins > t)) { early = true; break; }
      return o.ends > t ? { outlook: o, missing: [] } : { outlook: null, missing: [] };
    }
    if (early) continue;
    // Only the corrected version is kept. Showing it, or the one before, would misstate what was known.
    return { outlook: null, missing: [later ? `${title}, which was corrected later. The version in force then is not kept` : `${title}, which is not in the archive`] };
  }
  return { outlook: null, missing: [] };
}
/** Every area of one kind over a point: the band it is in, then any area of extreme severity. */
export const areasAt = (o: Outlook, kind: AreaKind, lat: number, lon: number): Area[] => o.areas.filter((a) => a.kind === kind && covers(a.polys, lat, lon)).sort((a, b) => +a.intense - +b.intense || b.rank - a.rank);
/** The forecaster's text, as it was sent with this outlook. Plain text; show it as text, never as HTML. */
export async function outlookText(o: Outlook): Promise<string> {
  const near = (await Promise.all([...new Set([ymd(o.issued - 30 * MIN), ymd(o.issued + 30 * MIN)])].map((d) => sentOn('SWO', d)))).flat().filter((x) => x.pil === `SWODY${o.day}` && Math.abs(x.at - o.issued) <= 30 * MIN).sort((a, b) => Math.abs(a.at - o.issued) - Math.abs(b.at - o.issued))[0];
  if (!near) throw new Error('The text of this outlook is not in the archive.'); return clean(await productText(near.id));
}
/** Control characters and the transmission header go. */
const clean = (s: string) => s.slice(0, 60000).replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').replace(/^\s*\d{3}\s*\n(?=[A-Z]{4}\d\d )/, '').trim();

/* ---------- mesoscale discussions ---------- */
export function readDiscussions(d: unknown): { list: Discussion[]; bad: number } {
  const fs = (d as { features?: unknown } | null)?.features; if (!Array.isArray(fs)) throw new Error('The archive sent an answer without discussions.'); const out: Discussion[] = []; let bad = 0;
  for (const f of fs.slice(0, 300)) {
    const p = f?.properties ?? {}, issued = time(p.issue), ends = time(p.expire), polys = polygons(f?.geometry), num = +p.num, year = +p.year, product = String(p.product_id), w = p.watch_confidence;
    if (!polys || !(ends > issued) || !Number.isInteger(num) || num < 1 || num > 9999 || !(year > 1990 && year < 2200) || !/^\d{12}-[A-Z0-9-]{12,24}$/.test(product)) { bad++; continue; }
    out.push({ id: `MD.${year}.${num}`, num, issued, ends, about: tidy(p.concerning, 160).replace(/\.{2,}/g, ', ').toLowerCase().replace(/^./, (x) => x.toUpperCase()), watch: typeof w === 'number' && w >= 0 && w <= 100 ? Math.round(w) : null, polys, product, url: `${SPC}/md/${year}/md${String(num).padStart(4, '0')}.html` });
  }
  return { list: out, bad };
}
const BLOCK = 3 * HOUR, FIRST = Date.UTC(2003, 4, 1);
/** Discussions in effect at a moment. One request covers three hours of a loop. */
export async function discussionsAt(t: number): Promise<DiscussionAnswer> {
  const now = Date.now(); if (!isFinite(t) || t > now + 5 * MIN) return { list: [], missing: [] }; if (t < FIRST) return { list: [], missing: ['mesoscale discussions, which are not in the archive for this date'] };
  const to = Math.floor(t / BLOCK) * BLOCK + BLOCK, { list: all, bad } = await once(`m${to}`, to + 10 * MIN, async () => readDiscussions(await json(`spc_mcd.geojson?valid=${stamp(to)}&hours=24`)));
  const best = new Map<string, Discussion>(); for (const m of all) if (m.issued <= t && (best.get(m.id)?.issued ?? -Infinity) <= m.issued) best.set(m.id, m);
  return { list: [...best.values()].filter((m) => m.ends > t).sort((a, b) => (b.watch ?? -1) - (a.watch ?? -1) || a.ends - b.ends), missing: bad ? ['some mesoscale discussions'] : [] };
}
export const discussionsOver = (all: Discussion[], lat: number, lon: number) => all.filter((m) => covers(m.polys, lat, lon));
export const discussionText = async (m: Discussion) => clean(await productText(m.product));
