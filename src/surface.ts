/** Outlooks, mesoscale discussions and airport weather for the time and place on screen. */
import { askObsAgain, obsIn } from './data/obs';
import { askSpcAgain, discussionsAt, outlookAt } from './data/spc';
import { maps } from './maps';
import { hazardTime } from './render/overlay';
import { useApp } from './state';

// Looked up on each use: the store and this file import each other
const get = () => useApp.getState(), set: typeof useApp.setState = (...a: unknown[]) => (useApp.setState as (...x: unknown[]) => void)(...a), MIN = 60000;
/** A loop is left alone until it stops: every step would ask for another time. */
const quiet = (s = get()) => s.playing || s.drill || !!s.lesson || s.making !== null;
let spcAsk = 0, obsAsk = 0, spcKey = '', obsKey = '', spcTimer = 0, obsTimer = 0;
const spcOf = (s = get()) => (s.layers.outlook || s.layers.discussions ? `${Math.floor(hazardTime(s) / (s.mode === 'live' ? 3 * MIN : MIN))}|${s.outlookDay}|${s.layers.outlook}|${s.layers.discussions}` : '');
const obsOf = (s = get()) => { const m = maps.find(Boolean); if (!s.layers.obs || !m) return ''; const b = m.getBounds(); return `${Math.floor(hazardTime(s) / (s.mode === 'live' ? 3 * MIN : 5 * MIN))}|${[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(2))}`; };
const LOOP = 'Stop the loop to see outlooks and discussions for each scan.', LOOP_OBS = 'Stop the loop to see airport weather for each scan.';
/** Said only when an answer takes a moment, so stepping through kept answers does not flicker. */
const slowly = (mine: () => boolean, say: () => void) => setTimeout(() => { if (mine()) say(); }, 400);
async function readSpc() {
  const s = get(), k = spcOf(s), n = ++spcAsk, t = hazardTime(s); spcKey = k; if (!k) return set({ outlook: null, discussions: [], spcNote: '' });
  const late = slowly(() => n === spcAsk, () => set({ spcNote: 'Loading outlooks and discussions.' }));
  const [o, d] = await Promise.allSettled([s.layers.outlook ? outlookAt(t, s.outlookDay) : null, s.layers.discussions ? discussionsAt(t) : null]); clearTimeout(late); if (n !== spcAsk) return;
  const missing = [...(o.status === 'fulfilled' ? (o.value?.missing ?? []) : []), ...(d.status === 'fulfilled' ? (d.value?.missing ?? []) : [])], outlook = o.status === 'fulfilled' ? (o.value?.outlook ?? null) : null, notes: string[] = [];
  if (o.status === 'rejected') notes.push('The outlook could not be loaded. See spc.noaa.gov.'); else if (outlook?.quiet) notes.push('This outlook has no thunderstorm area.'); else if (s.layers.outlook && !outlook && !missing.length) notes.push('No outlook was in force at this time.');
  if (d.status === 'rejected') notes.push('Discussions could not be loaded. See spc.noaa.gov.'); if (missing.length) notes.push(`Missing: ${missing.join('; ')}.`);
  set({ outlook, discussions: d.status === 'fulfilled' ? (d.value?.list ?? []) : [], spcNote: notes.join(' ') });
  if (o.status === 'rejected' || d.status === 'rejected') spcKey = '';
}
async function readObs() {
  const s = get(), m = maps.find(Boolean), k = obsOf(s), n = ++obsAsk; obsKey = k; if (!k || !m) return set({ obs: [], obsNote: '' }); const b = m.getBounds(), late = slowly(() => n === obsAsk, () => set({ obsNote: 'Loading airport weather.' }));
  try { const r = await obsIn({ w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }, hazardTime(s)); if (n === obsAsk) set({ obs: r.list, obsNote: r.wide ? 'Zoom in to see airport weather.' : r.outside ? 'Airport weather is not available for this area.' : r.missing.length ? `Missing: ${r.missing.join('; ')}.` : r.list.length ? '' : 'No airport reports here at this time.' }); }
  catch { if (n === obsAsk) { obsKey = ''; set({ obs: [], obsNote: 'Airport weather could not be loaded.' }); } } finally { clearTimeout(late); }
}
const soon = () => {
  const s = get(); if (quiet(s)) return;
  if (spcOf(s) !== spcKey) { clearTimeout(spcTimer); spcTimer = setTimeout(() => { if (!quiet() && spcOf() !== spcKey) void readSpc(); }, 300) as unknown as number; }
  if (obsOf(s) !== obsKey) { clearTimeout(obsTimer); obsTimer = setTimeout(() => { if (!quiet() && obsOf() !== obsKey) void readObs(); }, 450) as unknown as number; }
};
/** For a button beside a failure. */
export const surfaceAgain = () => { askSpcAgain(); askObsAgain(); spcKey = obsKey = ''; if (get().layers.outlook || get().layers.discussions) void readSpc(); if (get().layers.obs) void readObs(); };
export function startSurface() {
  useApp.subscribe((s, p) => {
    if (s.layers === p.layers && s.outlookDay === p.outlookDay && s.now === p.now && s.index === p.index && s.frames === p.frames && s.viewRev === p.viewRev && s.playing === p.playing && s.mode === p.mode && s.making === p.making) return;
    // One time must never carry the areas of another
    if (s.outlookDay !== p.outlookDay || (!s.playing && s.making === null && Math.abs(hazardTime(s) - hazardTime(p)) > 5 * MIN)) { spcAsk++; spcKey = ''; if (s.outlook || s.discussions.length || s.spcNote) set({ outlook: null, discussions: [], spcNote: '' }); }
    // A loop shows what was loaded for one moment of it. Say so, and ask again when it stops
    if (s.playing && !s.drill && !s.lesson) { if ((s.layers.outlook || s.layers.discussions) && s.spcNote !== LOOP && spcOf(s) !== spcKey) set({ spcNote: LOOP }); if (s.layers.obs && s.obsNote !== LOOP_OBS && obsOf(s) !== obsKey) set({ obsNote: LOOP_OBS }); }
    else if ((p.playing && !s.playing) || (p.making !== null && s.making === null)) spcKey = obsKey = '';
    soon();
  });
  soon();
}
export const surfaceMoved = soon;
