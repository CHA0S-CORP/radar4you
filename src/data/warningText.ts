/** Pulls the parts people scan for out of a National Weather Service warning. Wording is never changed. */
import { get as http } from './http';
type LL = [lat: number, lon: number];
export interface WarningParts {
  issued?: string; until?: string; alert?: string; now?: string; hazard?: string; source?: string; impact?: string; places?: string; /** Towns with arrival times. */ soon?: string; actions: string[];
  motion?: { dir: number; kt: number; at?: LL; line?: LL[] }; /** UTC hour and minute of the storm position. */ motionAt?: string;
}
/**
 * A statement can update several warnings, so keep the segment carrying this event's VTEC code. It can also cancel part
 * of a warning and continue the rest in the next segment, so one still in effect is preferred.
 */
export function segmentFor(text: string, vtec?: string): string {
  const parts = text.replace(/\r/g, '').split(/^\$\$.*$/m), mine = vtec ? parts.filter((p) => p.includes(vtec)) : [], hit = mine.find((p) => p.split('\n').some((l) => l.includes(vtec!) && !/\.(?:CAN|EXP|UPG)\./.test(l))) ?? mine[0];
  return (hit || parts[0]).trim();
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
export function parseWarning(text: string, instruction = ''): WarningParts {
  const out: WarningParts = { actions: [] }, m = /TIME\.\.\.MOT\.\.\.LOC\s+(\d{4})Z\s+(\d+)DEG\s+(\d+)KT((?:\s+\d{3,4}\s+\d{4,5}\b)*)/.exec(text);
  if (m) {
    // Longitudes are written without a sign. Guam's are east, all others west, and older ones leave out a leading 1.
    const east = /\.PGUM\./.test(text), all = [...m[4].matchAll(/(\d{3,4})\s+(\d{4,5})/g)].map((q): LL => { const lon = +q[2] / 100; return [+q[1] / 100, east ? lon : -(lon < 50 ? lon + 100 : lon)]; });
    out.motion = { dir: +m[2], kt: +m[3], at: all[0], line: all.length > 1 ? all : undefined }; out.motionAt = m[1];
  }
  out.issued = /^[ \t]*(\d{3,4} [AP]M \w+ \w+ \w+ \d+ \d{4})[ \t\r]*$/im.exec(text)?.[1];
  const [body, after = ''] = text.split(/^&&.*$/m)[0].split(/PRECAUTIONARY\/PREPAREDNESS ACTIONS\.*/i);
  const paras = body.split(/\n[ \t\r]*\n|\n(?=[ \t]*\* )/).map((p) => flat(p).replace(/^\* /, '')).filter(Boolean);
  for (const p of paras) {
    const until = /^UNTIL (.+?)\.?$/i.exec(p), places = /^(?:SOME )?(?:OTHER )?LOCATIONS (?:IMPACTED|IN THE PATH|THAT)[^.]*?INCLUDE\s*(?:\.\.\.|:)?\s*(.+)$/i.exec(p);
    const soon = /^(?:THE|THIS) [^.]{3,60} WILL BE NEAR\s*(?:\.\.\.|:)\s*(.+)$/i.exec(p);
    if (until) out.until ??= until[1];
    else if (soon) out.soon ??= soon[1];
    else if (places) out.places ??= places[1];
    else if (/TORNADO EMERGENCY|PARTICULARLY DANGEROUS SITUATION|FLASH FLOOD EMERGENCY/i.test(p) && p.length < 260) out.alert ??= p;
    else if (/^AT \d{3,4} [AP]M/i.test(p) && !/HAZARD\.\.\./i.test(p)) out.now ??= p;
    for (const k of ['hazard', 'source', 'impact'] as const) out[k] ??= new RegExp(`\\b${k}\\.\\.\\.\\s*(.+?)(?=\\s*\\b(?:HAZARD|SOURCE|IMPACT)\\.\\.\\.|$)`, 'i').exec(p)?.[1];
  }
  out.actions = (instruction || after).split(/\n[ \t\r]*\n/).map(flat).filter(Boolean);
  return out;
}
const cache = new Map<string, Promise<string>>();
export function productText(id: string): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    p = http(`https://mesonet.agron.iastate.edu/api/1/nwstext/${encodeURIComponent(id)}`, { timeout: 12000 }).then((r) => { if (!r.ok) throw new Error(`The text archive answered ${r.status}.`); return r.text(); });
    cache.set(id, p); p.catch(() => cache.delete(id));
  }
  return p;
}
/** The full time of an "HHMM" UTC reading that was taken shortly before a known moment. */
export function readingTime(hhmm: string, near: number): number { const day = Math.floor(near / 86400000) * 86400000, t = day + (+hhmm.slice(0, 2) * 60 + +hhmm.slice(2)) * 60000; return t - near > 43200000 ? t - 86400000 : near - t > 43200000 ? t + 86400000 : t; }
