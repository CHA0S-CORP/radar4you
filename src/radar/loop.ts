/** Keeps the loop products of every radar up to date as volumes come and go. The engine hands volumes in; nothing here holds on to them. */
import { cleanRotation, evenLut, polar, Swath, type LoopField, type SwathGrid, type SwathTrack } from './swath';
import { passesFor, tiltsOf } from './level2';
import { Rain, type RainGrid } from './rain';
import type { Field, Grid, Sweep, Volume } from './types';

export const LOOP_FIELDS: LoopField[] = ['HSWATH', 'RSWATH', 'RAIN'];
/** What the engine already knows how to make for a volume, with its caches. `tag` names the sounding in use, `h0` is its freezing level above the radar. */
export interface Source { v: Volume; /** Upper tilts are missing: still arriving, or already let go. */ partial: boolean; tag: string; h0: number; grid(s: Sweep, f: Field): Grid; mehs(): Grid }
interface Site { HSWATH: Swath; RSWATH: Swath; RAIN: Rain }
const middle = (s: Sweep) => (s.time + s.end) / 2, own = (key: string) => key.slice(0, key.lastIndexOf('|'));

export class Loops {
  /** Products someone has asked for. Others cost nothing. */ wanted = new Set<LoopField>();
  private sites = new Map<string, Site>();
  private at(s: Volume['site']): Site { const k = `${s.lat.toFixed(2)},${s.lon.toFixed(2)}`; let o = this.sites.get(k); if (!o) this.sites.set(k, (o = { HSWATH: new Swath('MEHS', s), RSWATH: new Swath('ROT', s), RAIN: new Rain(s) })); return o; }
  get bytes() { let b = 0; for (const s of this.sites.values()) for (const f of LOOP_FIELDS) if (s[f].size) b += s[f].bytes; return b; }
  /** Lets go of products no map shows. Returns how many bytes that gave back. */
  spare() { const was = this.bytes; for (const s of this.sites.values()) for (const f of LOOP_FIELDS) if (!this.wanted.has(f) && s[f].size) { s[f].retain(() => false); s[f].build(); } return was - this.bytes; }
  /** Take from a volume what the wanted products need. Cheap when it was taken before. Call it before a volume is slimmed or dropped, and before building. */
  soak({ v, partial, tag, h0, grid, mehs }: Source, only?: LoopField) {
    const want = (f: LoopField) => this.wanted.has(f) && (!only || only === f), low = tiltsOf(v)[0]; if (!low) return; const o = this.at(v.site);
    if (want('HSWATH') && !partial && o.HSWATH.ids.get(`${v.id}|0`) !== tag) o.HSWATH.add(`${v.id}|0`, v.time, { g: mehs(), n: 720, lut: evenLut(), el: 0, flat: true }, tag);
    const refs = passesFor(v, low, 'REF').filter((s) => s.complete), key = (s: Sweep) => `${v.id}|${Math.round(s.time / 1000)}`; if (!refs.length) return;
    if (want('RSWATH')) { const have = o.RSWATH.ids; for (const s of passesFor(v, low, 'VEL')) if (s.complete && have.get(key(s)) !== tag) { const z = refs.reduce((a, x) => (Math.abs(x.time - s.time) < Math.abs(a.time - s.time) ? x : a)); o.RSWATH.add(key(s), middle(s), polar(s, cleanRotation(polar(s, grid(s, 'ROT')), polar(z, z.grids.REF!))), tag); } }
    if (want('RAIN')) for (const s of refs) if (!(Math.abs((o.RAIN.level(key(s)) ?? NaN) - h0) < 0.4)) o.RAIN.add(key(s), middle(s), { ref: polar(s, s.grids.REF!), kdp: s.grids.PHI && polar(s, grid(s, 'KDP')), rho: s.grids.RHO && polar(s, s.grids.RHO), h0 });
  }
  /** Scans of the loop that gave nothing yet, or were measured with an older sounding. For hail they have to be loaded whole. */
  lacking(f: LoopField, site: Volume['site'], ids: string[], tag: string): string[] { const h = this.at(site)[f].ids, good = new Set<string>(); for (const k of h.keys()) if (!(h instanceof Map) || h.get(k) === tag) good.add(own(k)); return ids.filter((id) => !good.has(id)); }
  /** The product over exactly these scans. Buffers are copies, so they can be handed to another thread. */
  build(f: LoopField, site: Volume['site'], ids: string[], tag: string, tracks: SwathTrack[] = []): SwathGrid | RainGrid | null {
    const s = this.at(site)[f], keep = new Set(ids); s.retain((k) => keep.has(own(k)));
    if (s instanceof Swath) { s.tracks(tracks); s.current(tag); }
    const g = s.build(); return g && { ...g, data: g.data.slice(), lut: g.lut.slice(), ...('est' in g && { est: g.est.slice() }) };
  }
  /** Scans that are gone for good, as when the radar changes. Not for scans that only left memory. */
  drop(ids: string[]) { const gone = new Set(ids); for (const [k, s] of this.sites) { for (const f of LOOP_FIELDS) s[f].retain((x) => !gone.has(own(x))); if (LOOP_FIELDS.every((f) => !s[f].size)) this.sites.delete(k); } }
}
