/** Turns what is known about each place into alerts, once per event. Pure and tested: memory in, memory and alerts out. */
import type { Hazard } from '../data/hazards';
import type { Kind, Notice } from './kinds';
import { DEBRIS_NEAR, SPIN_NEAR, type Outlook } from './outlook';
import { about, at, clock, depth, far, hailSize, span, way, windSpeed } from './words';

/** `on` while the event lasts, `last` when it was last true, `n` scans in a row that agreed, `v` how serious it was. */
export interface Mark { on: boolean; last: number; fired: number; n: number; scan: number; v: number; until: number; name?: string }
export type Memory = Record<string, Mark>;
const MIN = 60000, GROUP = (h: Hazard): 'warning' | 'watch' => (h.kind === 'watch' || h.kind === 'river' || h.kind === 'other' ? 'watch' : 'warning');
/** Higher means more dangerous. Only a rise is news. */
export const rank = (h: Hazard) => (h.emergency ? 8 : 0) + (h.tags.some((t) => /catastrophic/i.test(t)) ? 4 : 0) + (h.tags.some((t) => /destructive|considerable|particularly dangerous/i.test(t)) ? 2 : 0) + (h.tags.some((t) => /observed/i.test(t)) ? 1 : 0);
const top = (h: Hazard) => h.kind === 'tornado' || h.kind === 'wind' || h.emergency;
/** NWS offices sign as "NWS Norman OK". Whatever is missing, the alert still names the Weather Service. */
export const office = (h: Hazard) => (/^NWS|National Weather|Storm Prediction/i.test(h.office) ? h.office.replace(/^NWS\b/, 'National Weather Service') : `National Weather Service${h.office ? ` ${h.office}` : ''}`);

export function decide(all: Outlook[], old: Memory, now: number, mi: boolean): { memory: Memory; notices: Notice[] } {
  const mem: Memory = {}, notices: Notice[] = []; for (const [k, m] of Object.entries(old)) if (m.until > now) mem[k] = { ...m };
  /**
   * True once when an event begins. It must hold for `need` different scans, and stay false for `clear` minutes before the
   * same thing can alert again, never sooner than `again` minutes. A rise in `v` alerts at once.
   */
  const begins = (key: string, is: boolean, scan: number, o: { need?: number; clear: number; again: number; v?: number }): boolean => {
    const m = mem[key] ?? { on: false, last: 0, fired: 0, n: 0, scan: 0, v: 0, until: 0 };
    if (!is) { if (mem[key]) { m.n = 0; m.scan = 0; if (m.on && now - m.last > o.clear * MIN) { m.on = false; m.v = 0; } } return false; }
    if (scan !== m.scan) { m.n++; m.scan = scan; } m.last = now; m.until = now + 6 * 60 * MIN; mem[key] = m; const v = o.v ?? 0;
    if (m.n < (o.need ?? 1)) return false;
    if (m.on ? v > m.v : now - m.fired > o.again * MIN) { m.on = true; m.v = v; m.fired = now; return true; }
    m.on = true; m.v = Math.max(m.v, v); return false;
  };
  for (const o of all) {
    const { place: p } = o, id = p.key, here = at(p), scan = o.scan ?? 0, r = o.rain;
    const say = (kind: Kind, level: Notice['level'], title: string, lines: string[], link: Notice['link'] = {}, extra: Partial<Notice> = {}) => notices.push({ key: `${kind}|${id}`, kind, place: id, placeName: p.name, title, lines, official: false, level, t: now, link, ...extra });

    /* Official warnings. Nothing is concluded from a list that is missing or old. */
    if (o.sure) {
      const pre = `w|${id}|`, live = new Set<string>();
      for (const h of o.warnings) {
        const key = pre + h.id, m = mem[key], v = rank(h), kind = GROUP(h), until = h.openEnd ? 'until further notice' : `until ${clock(h.ends)}`; live.add(key);
        mem[key] = { on: true, last: now, fired: m?.fired ?? now, n: 1, scan: 0, v: Math.max(v, m?.v ?? 0), until: Math.max(h.ends, now) + 6 * 60 * MIN, name: h.title };
        const extra = { official: true, from: office(h), key, always: top(h) }, lines = [`${h.tags.length ? `${h.tags.join(', ')}. ` : ''}${kind === 'warning' ? 'Open for what to do.' : 'Conditions could get worse.'}`];
        if (!m) say(kind, kind === 'watch' ? 1 : top(h) ? 3 : 2, `${h.emergency ? 'EMERGENCY: ' : ''}${h.title} for ${here}, ${until}`, lines, { hazard: h.id }, extra);
        else if (v > m.v && kind === 'warning') say('change', top(h) ? 3 : 2, `${h.emergency ? 'EMERGENCY: ' : ''}${h.title} for ${here} is now more serious`, [`In effect ${until}.`, ...lines], { hazard: h.id }, extra);
      }
      for (const [key, m] of Object.entries(mem)) if (key.startsWith(pre) && m.on && !live.has(key)) {
        m.on = false; m.v = 0; const rest = o.warnings.filter((h) => GROUP(h) === 'warning'), name = m.name ?? 'Warning';
        if (/warning/i.test(name)) say('change', 0, `${name} no longer covers ${here}`, [`The National Weather Service list no longer shows it here.${rest.length ? ` Still in effect: ${rest.map((h) => h.title).join(', ')}.` : ' Storms may still be near.'}`], {}, { official: true, key });
      }
    }

    /* Lightning comes from a satellite, so it works without radar. */
    if (o.light) {
      const l = o.light, near = l.close >= 2, k = `light|${id}`, coming = !near && l.about >= 3 && l.trend === 'closer';
      if (begins(k, near, now, { clear: 30, again: 30 })) say('lightning', 2, `Lightning within ${mi ? '10 miles' : '16 km'} of ${here}`, ['It is close enough to strike here. If you can hear thunder, go inside.']);
      else if (begins(`lfar|${id}`, coming && !mem[k]?.on, now, { need: 2, clear: 30, again: 60 }) && l.nearest !== null) say('lightning', 1, `Lightning getting closer to ${here}`, [`The nearest flash was about ${far(l.nearest, mi)} away.`]);
      const q = mem[`calm|${id}`];
      if (near) mem[`calm|${id}`] = { on: true, last: l.last ?? now, fired: 0, n: 0, scan: 0, v: 0, until: now + 3 * 60 * MIN };
      else if (q?.on) { q.last = Math.max(q.last, l.last ?? 0); if (now - q.last >= 30 * MIN) { q.on = false; say('quiet', 0, `No lightning seen near ${here} for 30 minutes`, [`None within ${mi ? '10 miles' : '16 km'}. The satellite can miss some flashes, so keep listening for thunder.`]); } }
    }
    if (o.blind || !r) continue;

    /* Radar estimates */
    const carrier = o.passes.find((x) => x.how === 'over' || x.how === 'here' || x.how === 'near')?.id, link = carrier ? { cell: carrier } : {};
    const soon = r.state === 'coming' && !!r.eta && r.eta[1] <= 30, wet = r.state === 'raining';
    // Rain already falling counts as told, so a short gap does not start a new alert
    if (wet) { const m = mem[`rain|${id}`]; mem[`rain|${id}`] = { on: true, last: now, fired: m?.fired ?? now, n: 9, scan, v: 0, until: now + 6 * 60 * MIN }; }
    else if (begins(`rain|${id}`, soon, scan, { need: r.p > 0.9 && r.peak >= 40 ? 1 : 2, clear: 20, again: 30 })) say('rain', 1, `Rain reaching ${here} ${span(r.eta!)}`, [`Around ${about(now, r.eta![1])}.${r.peak >= 50 ? ' It looks heavy.' : ''}`], link);
    if (begins(`heavy|${id}`, r.mm >= 25 && (wet || soon), scan, { need: 2, clear: 60, again: 120 })) say('heavy', 2, `Heavy rain for ${here}`, [`About ${depth(r.mm, mi)} may fall within an hour. Low roads and streams can flood fast.`], link);
    const h = o.hail; if (begins(`hail|${id}`, !!h && h.p >= 0.4, scan, { need: h && h.p >= 0.7 ? 1 : 2, clear: 25, again: 45, v: !h ? 0 : h.peak >= 45 ? 2 : h.peak >= 25 ? 1 : 0 })) say('hail', 2, h!.here ? `Hail possible at ${here} now` : `Hail possible at ${here} ${span(h!.eta)}`, [`Up to about ${hailSize(h!.peak, mi)} across. Get under a solid roof and away from windows.`], link);
    const g = o.wind; if (begins(`wind|${id}`, !!g, scan, { clear: 25, again: 45 })) say('wind', 2, `Strong wind reaching ${here} ${span(g!.eta)}`, [`Radar sees about ${windSpeed(g!.speed, mi)} just above the ground. It can be stronger in directions radar cannot measure.`], link);
    const s = o.spins.find((x) => x.dist < SPIN_NEAR), d = o.spins.find((x) => x.debris && x.dist < DEBRIS_NEAR);
    if (begins(`debris|${id}`, !!d, scan, { clear: 25, again: 45, v: d && d.dist < SPIN_NEAR ? 1 : 0 })) say('debris', 3, `Possible tornado debris ${far(d!.dist, mi)} ${way(d!.az)} of ${here}`, ['A tornado may be on the ground there. If it could be coming toward you, take shelter now.'], { cell: d!.id });
    if (begins(`spin|${id}`, !!s, scan, { need: s && s.vrot >= 20 ? 1 : 2, clear: 25, again: 45, v: s && s.vrot >= 23 ? 1 : 0 }) && !(d && s!.id === d.id)) say('rotation', s!.vrot >= 23 ? 3 : 2, `Rotation ${far(s!.dist, mi)} ${way(s!.az)} of ${here}`, [`${s!.vrot >= 23 ? 'Strong s' : 'S'}pinning air in a storm. Most never makes a tornado, but some does. Be ready to take shelter, and check for a warning.`], { cell: s!.id });
    if (wet) begins(`wet|${id}`, true, scan, { clear: 0, again: 0 });
    else { const w = mem[`wet|${id}`]; if (w?.on && r.state !== 'coming' && r.state !== 'possible' && r.why !== 'old' && now - w.last > 10 * MIN) { const long = w.n >= 2 || w.fired < w.last - 5 * MIN; w.on = false; if (long) say('rainEnd', 0, `Rain has ended at ${here}`, ['No more is within about an hour, as far as radar can see.']); } }
  }
  return { memory: mem, notices };
}
/** Several estimates about one place at one moment become one alert, led by the most serious. */
export function bundle(ns: Notice[]): Notice[] {
  const out = ns.filter((n) => n.official), by = new Map<string, Notice[]>();
  for (const n of ns) if (!n.official) by.set(n.place, [...(by.get(n.place) ?? []), n]);
  for (const list of by.values()) { list.sort((a, b) => b.level - a.level); const [a, ...rest] = list; out.push(rest.length ? { ...a, key: `${a.kind}|${a.place}`, lines: [...a.lines, ...rest.map((n) => `Also: ${n.title.charAt(0).toLowerCase()}${n.title.slice(1)}.`)] } : a); }
  return out.sort((a, b) => b.level - a.level || +b.official - +a.official);
}
/** Quiet hours run through midnight when the start is later than the end. Official tornado warnings are never held back. */
export function hushed(n: Pick<Notice, 'always' | 'official'>, q: { on: boolean; from: string; to: string }, now: Date): boolean {
  if (!q.on || (n.official && n.always)) return false; const m = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5), a = m(q.from), b = m(q.to), t = now.getHours() * 60 + now.getMinutes();
  return a <= b ? t >= a && t < b : t >= a || t < b;
}
