/** What the warning list and an opened warning say, worked out without the screen so it can be tested. */
import { contains, type Hazard, type HazardKind } from './hazards';
import { parseBulletin, type Bulletin } from './bulletin';

const seen = new Map<string, Bulletin>();
/** Reading is cheap but the whole country is listed again every half minute, so answers are kept. */
export function bulletinOf(text: string, action = ''): Bulletin {
  const k = `${text}\u0000${action}`; let b = seen.get(k);
  if (!b) { b = parseBulletin(text, action); seen.set(k, b); if (seen.size > 600) seen.delete(seen.keys().next().value!); }
  return b;
}

/* ---------- threats ---------- */
export interface Threat { name: string; value: string; /** Far beyond an ordinary storm of its kind. */ strong: boolean }
const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), n = (s: string) => +(/\d+(?:\.\d+)?|\.\d+/.exec(s)?.[0] ?? 0);
export function threatsOf(h: Hazard): Threat[] {
  const out: Threat[] = [];
  for (const t of h.tags) {
    const spin = /^(Tornado|Waterspout) (.+)$/.exec(t), damage = /^(.+) damage threat$/.exec(t), hail = /^Hail (.+)$/.exec(t), wind = /^Wind (.+)$/.exec(t);
    if (spin) out.push({ name: spin[1], value: up(spin[2]), strong: /observed|confirmed/i.test(spin[2]) });
    else if (damage) out.push({ name: 'Damage threat', value: up(damage[1]), strong: true });
    else if (hail) out.push({ name: 'Hail', value: up(hail[1]), strong: n(hail[1]) >= 2.75 });
    else if (wind) out.push({ name: 'Wind', value: up(wind[1]), strong: n(wind[1]) * (/kn/i.test(wind[1]) ? 1.151 : 1) >= 80 });
  }
  return out;
}
/** Official words that set a warning apart from an ordinary one, most serious first. */
export function flagsOf(h: Hazard): string[] {
  const d = h.tags.map((t) => /^(.+) damage threat$/.exec(t)?.[1]).find(Boolean);
  return [h.emergency && 'Emergency', h.tags.includes('Particularly dangerous situation') && 'Particularly dangerous situation', d && `${up(d)} damage threat`, h.tags.some((t) => /^Tornado (?:observed|confirmed)/i.test(t)) && 'Tornado observed'].filter(Boolean) as string[];
}
/** The tags that are not already flags, on one line. */
export const plainTags = (h: Hazard) => { const l = h.tags.filter((t) => !/damage threat$|^Tornado (?:observed|confirmed)|^Particularly/i.test(t)); return l.map((t, i) => (i ? t.charAt(0).toLowerCase() + t.slice(1) : t)).join(', '); };

/* ---------- place ---------- */
const some = (l: string[], most: number) => (l.length > most + 1 ? `${l.slice(0, most).join(', ')} and ${l.length - most} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? ''));
/** "Monterey, CA; San Benito, CA" becomes "Monterey and San Benito, CA", with the word counties when it is known that they are. */
export function areaText(area = '', most = 3, counties = false): string {
  const by = new Map<string, string[]>(); for (const a of area.split(/;\s*/).filter(Boolean)) { const m = /^(.*), ([A-Z]{2})$/.exec(a), k = m?.[2] ?? ''; by.set(k, [...(by.get(k) ?? []), m?.[1] ?? a]); }
  return [...by].map(([st, l]) => some(l, most) + (counties && st && !l.some((x) => /\b(?:city|county)\b/i.test(x)) ? (st === 'LA' ? (l.length > 1 ? ' parishes' : ' Parish') : st === 'AK' || st === 'DC' ? '' : l.length > 1 ? ' counties' : ' County') : '') + (st ? `, ${st}` : '')).join('; ');
}
/** What tells this warning from others with the same title: where it is, then the towns people know. */
export function placeOf(h: Hazard, counties = ''): { main: string; towns: string } {
  const blocks = h.text ? bulletinOf(h.text, h.action).blocks : [], where = blocks.find((b) => b.kind === 'where')?.items, towns = blocks.find((b) => b.kind === 'places' && b.items && !/^in\b/i.test(b.label))?.items ?? [], area = h.area || counties;
  const no = /^\D+ (\d+)$/.exec(h.title)?.[1], states = [...new Set([...area.matchAll(/, ([A-Z]{2})(?=;|$)/g)].map((m) => m[1]))];
  const main = h.kind === 'watch' && (no || states.length) && area.split(';').length > 4 ? [no && `Number ${no}`, states.length && `parts of ${some(states, 4)}`].filter(Boolean).join(', ') : where?.length === 1 && where[0].length < 110 ? where[0].replace(/^The /, '').replace(/ in (?:(?:north|south|east|west|central|northern|southern|eastern|western|northeast\w*|northwest\w*|southeast\w*|southwest\w*) )+[A-Z][A-Za-z ]+$/, states.length === 1 ? `, ${states[0]}` : '') : areaText(area, 3, !!counties || !!where?.some((w) => /\b(?:county|parish)\b/i.test(w))) || (no ? `Number ${no}` : '');
  return { main: main && up(main), towns: some(towns, 3) };
}
/** Distance to the nearest edge in km, or 0 inside. Good to a percent or so at the size of a warning. */
export function awayFrom(rs: Hazard['rings'], lat: number, lon: number): number {
  if (contains(rs, lat, lon)) return 0;
  const kx = 111.195 * Math.cos((lat * Math.PI) / 180), ky = 111.195; let best = Infinity;
  for (const r of rs) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
    const x = (r[b][0] - lon) * kx, y = (r[b][1] - lat) * ky, dx = (r[a][0] - lon) * kx - x, dy = (r[a][1] - lat) * ky - y, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, -(x * dx + y * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(x + dx * u, y + dy * u));
  }
  return best;
}

/* ---------- order ---------- */
const RANK: HazardKind[] = ['tornado', 'wind', 'severe', 'flood', 'snow', 'marine', 'dust', 'watch', 'river', 'other'];
export interface Group { key: string; title: string; kind: HazardKind; emergency: boolean; list: Hazard[] }
/** One group for each official title. Emergencies come first, then the most dangerous kind; a Flood Warning comes before a Flood Advisory. */
export function groupWarnings(all: Hazard[]): Group[] {
  const by = new Map<string, Group>();
  for (const h of all) { const title = h.title.replace(/ \d+$/, ''), key = `${h.emergency ? 'emergency ' : ''}${title}`; let g = by.get(key); if (!g) by.set(key, (g = { key, title, kind: h.kind, emergency: h.emergency, list: [] })); g.list.push(h); }
  for (const g of by.values()) g.list.sort((a, b) => flagsOf(b).length - flagsOf(a).length || a.ends - b.ends || a.id.localeCompare(b.id));
  return [...by.values()].sort((a, b) => +b.emergency - +a.emergency || RANK.indexOf(a.kind) - RANK.indexOf(b.kind) || +/warning/i.test(b.title) - +/warning/i.test(a.title) || a.title.localeCompare(b.title));
}

/* ---------- time ---------- */
export const leftText = (h: Hazard, t: number) => { if (h.openEnd) return 'Until further notice'; const m = Math.max(0, Math.floor((h.ends - t) / 60000)), d = Math.floor(m / 1440); return m < 1 ? 'Under 1 min left' : m < 60 ? `${m} min left` : m < 1440 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''} left` : `${d} day${d > 1 ? 's' : ''} left`; };
/** A clock time where the reader is, with the day when it is not the day of `t`. */
export function localTime(x: number, t: number, zone?: string, zoneName = true): string {
  const o = { timeZone: zone }, days = (a: number) => new Date(a).toLocaleDateString('en-US', o), far = Math.abs(x - t) > 6 * 86400000;
  const time = new Date(x).toLocaleTimeString('en-US', { ...o, hour: 'numeric', minute: '2-digit', ...(zoneName && { timeZoneName: 'short' }) }).replace(/\s?([AP])M/, (_, a: string) => ` ${a.toLowerCase()}m`);
  return days(x) === days(t) ? time : `${new Date(x).toLocaleDateString('en-US', { ...o, ...(far ? { month: 'short', day: 'numeric' } : { weekday: 'short' }) })}, ${time}`;
}
export const utcTime = (x: number, t: number) => { const d = new Date(x), hm = d.toISOString().slice(11, 16); return d.toISOString().slice(0, 10) === new Date(t).toISOString().slice(0, 10) ? `${hm} UTC` : `${d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}, ${hm} UTC`; };
const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
/** Bulletins give the direction a storm comes from. People ask where it is going. */
export const heading = (from: number) => { const to = (from + 180) % 360; return { to, word: WINDS[Math.round(to / 45) % 8] }; };
