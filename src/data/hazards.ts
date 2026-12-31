import { get as http } from './http';
export type HazardKind = 'tornado' | 'wind' | 'severe' | 'flood' | 'marine' | 'snow' | 'dust' | 'watch' | 'river' | 'other';
type LL = [lat: number, lon: number];
/** `at` is where the storm was at time `t`. A line of storms has several points in `line`. */
export interface Track { dir: number; kt: number; at?: LL; line?: LL[]; t?: number }
export interface Hazard {
  /** Names the warning, not the message, so it stays the same through updates. */
  id: string; kind: HazardKind; title: string; office: string; begins: number; ends: number; /** In effect until further notice. */ openEnd?: boolean;
  tags: string[]; text: string; emergency: boolean; rings: [lon: number, lat: number][][]; area?: string; /** Counties or zones that make up the area when no outline was sent. */ zones?: string[];
  /** Archived product to fetch, and the VTEC fragment naming this event inside it. */
  product?: string; vtec?: string; action?: string; track?: Track;
}
/** `missing` names what could not be loaded, so a gap is never shown as "none". */
export interface HazardList { list: Hazard[]; missing: string[] }
export interface Report { lat: number; lon: number; type: string; text: string; time: number; mag: string }

const kindOf = (t: string): HazardKind =>
  /watch/i.test(t) ? 'watch' : /tornado/i.test(t) ? 'tornado' : /extreme wind/i.test(t) ? 'wind' : /severe thunder/i.test(t) ? 'severe' : /flash flood/i.test(t) ? 'flood' : /flood/i.test(t) ? 'river' : /marine/i.test(t) ? 'marine' : /snow squall/i.test(t) ? 'snow' : /dust/i.test(t) ? 'dust' : 'other';
const points = (s: string): LL[] => [...s.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map((m) => [+m[1], +m[2]]);
const rings = (g: GeoJSON.Geometry | null): [number, number][][] =>
  g?.type === 'Polygon' ? (g.coordinates as [number, number][][]) : g?.type === 'MultiPolygon' ? (g.coordinates as [number, number][][][]).flat() : [];
const get = async (u: string) => { const r = await http(u, { timeout: 15000 }); if (!r.ok) throw new Error(`${new URL(u).host} answered ${r.status}`); return r.json(); };

/* ---------- geometry ---------- */
export function contains(rs: Hazard['rings'], lat: number, lon: number): boolean {
  let c = false;
  for (const r of rs) for (let a = 0, b = r.length - 1; a < r.length; b = a++) if (r[a][1] > lat !== r[b][1] > lat && lon < ((r[b][0] - r[a][0]) * (lat - r[a][1])) / (r[b][1] - r[a][1]) + r[a][0]) c = !c;
  return c;
}
/** Does the area share any ground with a map view? A view can lie wholly inside a warning, with no corner of either in the other's edge. */
export function touches(rs: Hazard['rings'], w: number, s: number, e: number, n: number): boolean {
  if (contains(rs, (s + n) / 2, (w + e) / 2)) return true;
  for (const r of rs) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
    // Clip the edge to the view. Anything left means they meet.
    const [x, y] = r[b], dx = r[a][0] - x, dy = r[a][1] - y; let lo = 0, hi = 1;
    for (const [d, q] of [[-dx, x - w], [dx, e - x], [-dy, y - s], [dy, n - y]]) { if (!d) { if (q < 0) { lo = 2; break; } } else if (d < 0) lo = Math.max(lo, q / d); else hi = Math.min(hi, q / d); }
    if (lo <= hi) return true;
  }
  return false;
}
const RANK: HazardKind[] = ['tornado', 'wind', 'severe', 'flood', 'snow', 'marine', 'dust', 'other', 'watch', 'river'];
const size = (h: Hazard) => h.rings.reduce((t, r) => t + Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)), 0);
/** Most dangerous first, then the one ending soonest. */
export const bySeverity = (a: Hazard, b: Hazard) => +b.emergency - +a.emergency || RANK.indexOf(a.kind) - RANK.indexOf(b.kind) || a.ends - b.ends;
export const inEffect = (h: Hazard, t: number) => h.ends > t && h.begins <= t + 60000;
/** Every warning over a point, most dangerous and then smallest first. */
export const hazardsAt = (all: Hazard[], t: number, lat: number, lon: number) => all.filter((h) => inEffect(h, t) && contains(h.rings, lat, lon)).sort((a, b) => +b.emergency - +a.emergency || RANK.indexOf(a.kind) - RANK.indexOf(b.kind) || size(a) - size(b));

/* ---------- NWS API messages ---------- */
const STORM = ['Tornado Warning', 'Extreme Wind Warning', 'Severe Thunderstorm Warning', 'Flash Flood Warning', 'Special Marine Warning', 'Snow Squall Warning', 'Dust Storm Warning', 'Special Weather Statement', 'Severe Weather Statement', 'Tornado Watch', 'Severe Thunderstorm Watch'], FLOOD = ['Flood Warning', 'Flood Advisory'];
const inch = (v: string) => { const n = Number(/\d*\.?\d+/.exec(v)?.[0] ?? 0); return n > 0 ? `Hail ${/up to/i.test(v) ? 'up to ' : ''}${n} in` : ''; };
const unit = (v: string) => (/\d/.test(v) && !/^0+\D/.test(v) ? `Wind ${v.replace(/MPH/, 'mph').replace(/^Up/, 'up').replace(/KTS?$/i, 'knots')}` : '');
/** "Emergency management reported" is in many ordinary warnings, so only the official phrases and the top damage tag count. */
const EMERGENCY = /\b(?:TORNADO|FLASH FLOOD) EMERGENCY\b(?!\s+(?:HAS|HAVE|IS|WAS)\s+(?:BEEN\s+)?(?:CANCEL|EXPIRED|NO LONGER|DOWNGRADED|ALLOWED))/i;
interface Message { h: Hazard; key: string; sent: number; over: boolean }
const toMessages = (fs: GeoJSON.Feature[]): Message[] => fs.map((f) => {
  const p = f.properties!, q = p.parameters ?? {}, one = (k: string): string => String(q[k]?.[0] ?? ''), v = one('VTEC').split('.'), text = String(p.description ?? p.headline ?? ''), threat = one('tornadoDamageThreat') || one('flashFloodDamageThreat') || one('thunderstormDamageThreat');
  const tags = [one('tornadoDetection') && `Tornado ${one('tornadoDetection').toLowerCase()}`, one('waterspoutDetection') && `Waterspout ${one('waterspoutDetection').toLowerCase()}`, threat && `${threat.toLowerCase()} damage threat`, inch(one('maxHailSize')), unit(one('maxWindGust'))].filter(Boolean);
  if (/PARTICULARLY DANGEROUS SITUATION/i.test(text)) tags.unshift('Particularly dangerous situation');
  const m = one('eventMotionDescription'), d = /(\d+)DEG\.\.\.(\d+)KT\.\.\.(.*)/.exec(m), at = d ? points(d[3]) : [], when = Date.parse(m.split('...')[0]), sent = Date.parse(p.sent), first = Math.min(Date.parse(p.onset ?? p.effective ?? p.sent), ...((p.references ?? []) as { sent: string }[]).map((r) => Date.parse(r.sent)).filter(isFinite));
  const key = v.length > 5 ? v.slice(2, 6).join('.') : String(p.id), over = p.messageType === 'Cancel' || /^(CAN|UPG)$/.test(v[1] ?? ''), shape = rings(f.geometry);
  return { key, sent, over, h: {
    id: key, kind: kindOf(p.event), title: p.event, office: p.senderName ?? '', begins: first, ends: Date.parse(p.ends ?? p.expires), openEnd: !p.ends && /-000000T0000Z/.test(one('VTEC')) || undefined,
    tags, text, action: p.instruction ?? undefined, emergency: /CATASTROPHIC/i.test(threat) || EMERGENCY.test(text), area: p.areaDesc, zones: shape.length ? undefined : p.affectedZones,
    rings: shape, track: d ? { dir: +d[1], kt: +d[2], at: at[0], line: at.length > 1 ? at : undefined, t: when || undefined } : undefined,
  } };
});
/** Ids stay unique when one warning has several parts, and the same part keeps the same id. */
function named(ms: Message[]): Hazard[] {
  const n = new Map<string, number>();
  return [...ms].sort((a, b) => (a.h.area ?? '').localeCompare(b.h.area ?? '')).map(({ h, key }) => { const k = (n.get(key) ?? 0) + 1; n.set(key, k); return k > 1 ? { ...h, id: `${key}~${k}` } : h; });
}
/**
 * A warning is reissued as it changes, so only its newest product counts. One product can cancel part of a warning
 * and continue the rest, as two messages with the same time, so every part of the newest product is looked at.
 */
function latest(ms: Message[], t: number): Hazard[] {
  const top = new Map<string, number>();
  for (const m of ms) if (m.sent <= t && m.sent > (top.get(m.key) ?? -Infinity)) top.set(m.key, m.sent);
  return named(ms.filter((m) => m.sent === top.get(m.key) && !m.over && m.h.ends > t));
}
export const newestAt = (all: GeoJSON.Feature[], t: number) => latest(toMessages(all), t);

/* ---------- outlines for watches, which are sent as lists of counties ---------- */
const shapes = new Map<string, Hazard['rings']>();
/** Points closer than about a kilometer add nothing at map scale. */
const thin = (r: [number, number][]) => { const o = [r[0]]; for (const p of r) { const q = o[o.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.012) o.push(p); } return o.length > 3 ? o : r; };
/** Fills in outlines. A watch missing any county stays without one, because a partial outline would say its neighbors are clear. */
export async function outlineWatches(list: Hazard[]): Promise<Hazard[]> {
  const want = [...new Set(list.filter((h) => h.kind === 'watch' && h.zones).flatMap((h) => h.zones!))].filter((z) => !shapes.has(z) && z.startsWith('https://api.weather.gov/zones/')).slice(0, 400); let i = 0, bad = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < want.length && bad < 5) { const z = want[i++]; try { const r = rings((await get(z)).geometry).map(thin); if (r.length) shapes.set(z, r); } catch { bad++; } } }));
  return list.map((h) => (h.kind === 'watch' && h.zones?.length && !h.rings.length && h.zones.every((z) => shapes.has(z)) ? { ...h, rings: h.zones.flatMap((z) => shapes.get(z)!) } : h));
}

/* ---------- live ---------- */
const query = (e: string[]) => `status=actual&event=${encodeURIComponent(e.join(','))}`;
export async function activeHazards(): Promise<HazardList> {
  const d = await get(`https://api.weather.gov/alerts/active?${query([...STORM, ...FLOOD])}`);
  if (!Array.isArray(d.features)) throw new Error('api.weather.gov sent an answer without alerts');
  return { list: named(toMessages(d.features).filter((m) => !m.over)), missing: [] };
}

/* ---------- past ---------- */
const HOUR = 3600000, BLOCK = 3 * HOUR;
/** The API keeps seven days. Messages up to 30 hours before the scan are needed, so it can answer for the last 5.5. */
const KEPT = 5.5 * 24 * HOUR;
const iso = (x: number) => new Date(x).toISOString().slice(0, 19) + 'Z';
/** Answers are kept, so a loop asks once for each stretch of time. */
const kept = new Map<string, { at: number; p: Promise<unknown> }>();
/** `settled`: from when on an answer is final. `need`: an answer from this moment on is good enough for what is asked now. */
function once<T>(key: string, settled: number, f: () => Promise<T>, need = Infinity): Promise<T> {
  let e = kept.get(key);
  if (!e || (e.at < settled && e.at < need && Date.now() - e.at > 60000)) { e = { at: Date.now(), p: f() }; kept.delete(key); kept.set(key, e); if (kept.size > 200) kept.delete(kept.keys().next().value!); const mine = e; e.p.catch(() => { if (kept.get(key) === mine) kept.delete(key); }); }
  return e.p as Promise<T>;
}
async function messages(events: string[], from: number, to: number): Promise<{ ms: Message[]; cut: boolean }> {
  const ms: Message[] = []; let u: string | undefined = `https://api.weather.gov/alerts?${query(events)}&start=${iso(from)}&end=${iso(to)}&limit=500`, n = 0;
  for (; u && n < 8; n++) { const d: { features: GeoJSON.Feature[]; pagination?: { next?: string } } = await get(u); ms.push(...toMessages(d.features)); u = d.features.length < 500 ? undefined : d.pagination?.next; }
  return { ms, cut: !!u };
}
/** Storm warnings last hours. Flood warnings are updated about once a day. */
async function weekHazards(t: number): Promise<HazardList> {
  const from = Math.floor(t / BLOCK) * BLOCK, to = from + BLOCK, settled = to + 600000, need = t + 180000; // an answer fetched a while after this moment already holds everything sent before it
  const [a, b] = await Promise.allSettled([once(`s${from}`, settled, () => messages(STORM, from - 24 * HOUR, to), need), once(`f${from}`, settled, () => messages(FLOOD, from - 30 * HOUR, to), need)]);
  if (a.status === 'rejected') throw a.reason;
  const missing = [...(a.value.cut ? ['some of the older warnings'] : []), ...(b.status === 'rejected' ? ['flood warnings'] : b.value.cut ? ['some of the older flood warnings'] : [])];
  return { list: await outlineWatches(latest([...a.value.ms, ...(b.status === 'fulfilled' ? b.value.ms : [])], t)), missing };
}
/** When Iowa State stops answering, a loop should not wait out every scan in turn. */
let down = 0;
export const askAgain = () => { down = 0; };
const mesonet = async (u: string) => { if (Date.now() < down) throw new Error('mesonet.agron.iastate.edu did not answer'); try { return await get(u); } catch (e) { down = Date.now() + 9000; throw e; } };
export function fromArchive(fs: GeoJSON.Feature[]): Hazard[] {
  const best = new Map<string, { h: Hazard; begin: string; fixed: boolean }>();
  for (const f of fs) {
    const p = f.properties!, low = (k: string) => String(p[k] ?? '').toLowerCase(), threat = low('damagetag') || low('floodtag_damage'), sea = p.phenomena === 'MA', id = `${p.wfo}.${p.phenomena}.${p.significance}.${String(p.eventid).padStart(4, '0')}`;
    const tags = [p.is_pds && 'Particularly dangerous situation', p.tornadotag && `Tornado ${low('tornadotag')}`, p.waterspouttag && `Waterspout ${low('waterspouttag')}`, threat && `${threat} damage threat`, p.hailtag ? `Hail ${p.hailtag} in` : '', p.windtag ? `Wind ${p.windtag} ${sea ? 'knots' : 'mph'}` : ''].filter(Boolean) as string[];
    // polygon_end is when the next update replaced this outline. The warning itself runs to expire.
    const h: Hazard = { id, kind: kindOf(p.ps), title: sea ? 'Special Marine Warning' : p.ps, office: p.wfo, begins: Date.parse(p.issue ?? p.polygon_begin), ends: Math.max(Date.parse(p.expire) || 0, Date.parse(p.polygon_end) || 0), tags, text: '', product: p.product_id ?? undefined, vtec: `.${p.phenomena}.${p.significance}.${String(p.eventid).padStart(4, '0')}.`, emergency: !!p.is_emergency, rings: rings(f.geometry) };
    // A corrected warning is listed beside the original
    const o = best.get(id), fixed = p.status === 'COR'; if (!o || p.polygon_begin > o.begin || (p.polygon_begin === o.begin && fixed && !o.fixed)) best.set(id, { h, begin: p.polygon_begin, fixed });
  }
  return [...best.values()].map((x) => x.h);
}
const watches = (fs: GeoJSON.Feature[]): Hazard[] => fs.map((f) => { const p = f.properties!, tor = p.type === 'TOR'; return { id: `SPC.${p.year}.${p.number}`, kind: 'watch', title: `${tor ? 'Tornado' : 'Severe Thunderstorm'} Watch ${p.number}`, office: 'Storm Prediction Center', begins: Date.parse(p.issue), ends: Date.parse(p.expire), tags: [p.is_pds && 'Particularly dangerous situation', p.max_hail_size ? `Hail to ${p.max_hail_size} in` : '', p.max_wind_gust_knots ? `Wind to ${p.max_wind_gust_knots} knots` : ''].filter(Boolean) as string[], text: '', emergency: false, rings: rings(f.geometry) }; });
async function oldHazards(at: number): Promise<HazardList> {
  const t = Math.floor(at / 60000) * 60000, day = iso(t).slice(0, 16).replace(/[-:T]/g, ''), root = 'https://mesonet.agron.iastate.edu';
  const [a, b] = await Promise.allSettled([once(`w${t}`, 0, async () => fromArchive((await mesonet(`${root}/geojson/sbw.py?ts=${iso(t)}`)).features)), once(`a${t}`, 0, async () => watches((await mesonet(`${root}/json/spcwatch.py?ts=${day}`)).features))]);
  if (a.status === 'rejected') throw a.reason;
  return { list: [...a.value, ...(b.status === 'fulfilled' ? b.value : [])], missing: b.status === 'rejected' ? ['watches'] : [] };
}
/** NWS API for recent days. Older storms are not in it, so those come from Iowa State's archive of NWS warnings. */
export const pastHazards = (t: number): Promise<HazardList> => (Date.now() - t < KEPT ? weekHazards(t) : oldHazards(t));
export async function reports(t: number, minutes: number): Promise<Report[]> {
  const iso = (x: number) => new Date(x).toISOString().slice(0, 16) + 'Z';
  const d = await get(`https://mesonet.agron.iastate.edu/geojson/lsr.geojson?sts=${iso(t - minutes * 60000)}&ets=${iso(t)}`);
  return (d.features as GeoJSON.Feature[]).map((f) => {
    const p = f.properties!;
    return { lat: +p.lat, lon: +p.lon, type: String(p.typetext), time: Date.parse(p.valid), mag: p.magnitude ? `${p.magnitude} ${String(p.unit ?? '').toLowerCase()}` : '', text: [p.city, p.remark].filter(Boolean).join('. ') };
  });
}
