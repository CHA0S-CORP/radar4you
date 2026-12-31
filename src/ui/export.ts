import { boxScan, cutScan, dueTime } from '../nearer';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { givesAway, isColumn, isLabel, product } from '../render/palettes';
import { currentFrame, shownFrame, windSounding, hazardsReady, loadWhole, useApp } from '../state';
import { nationalReady } from '../national';
import { drawn, maps, overlays, painters } from './MapPane';
import { leftOut, paneKey, span, stamp, type Why } from './making';
import { save } from './bits';
import { listedTimes, loopWords } from './loopWords';
import { drawKinds, drawScale, drawSounding, drawStorms, outlined, PANEL_W, SOUNDING_H, storms } from './panels';
import { stage3d } from './stage3d';
import { videoKind, videoMaker, videoName } from './video';
import { when, day } from '../time';

let clock: Worker | null = null, ticks = 0; const rung = new Map<number, () => void>();
/** A pause that keeps its length in a hidden tab. */
const wait = (ms: number) => new Promise<void>((r) => {
  if (!clock) { clock = new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module', name: 'clock' }); clock.onmessage = (e) => { rung.get(e.data)?.(); rung.delete(e.data); }; }
  rung.set(++ticks, r); clock.postMessage([ticks, ms]);
});
interface Tile { w: number; h: number; draw(x: CanvasRenderingContext2D): void }
const scene = () => document.querySelector<HTMLCanvasElement>('.vol3 canvas'), slice = () => document.querySelector<HTMLCanvasElement>('.dock.section canvas');
/** Start and end of the whole scan that 3D and slices are built from. */
const whole = () => { const f = shownFrame(useApp.getState())?.info; return f ? span(f.time, f.end) : ''; };
/** What can go in a picture right now. A part that is switched on but not available is left out. */
export function parts() {
  const s = useApp.getState(), p = s.exportParts, snd = s.spot ? s.spot.sounding : windSounding(s);
  return { map: p.map, vol: p.vol && !!s.volume, sec: p.sec && !!s.section, snd: p.snd ? snd : null, storms: p.storms, scale: p.scale };
}
function mapTile(scale: boolean): Tile | null {
  const s = useApp.getState(), info = shownFrame(s)?.info, root = document.querySelector('.panes')?.getBoundingClientRect(); if (!root?.width) return null;
  return { w: root.width, h: root.height, draw(x) {
    for (let i = 0; i < s.layout; i++) {
      const m = maps[i], o = overlays[i]; if (!m || !o) continue; const r = o.getBoundingClientRect(), a = [r.left - root.left, r.top - root.top, r.width, r.height] as const;
      x.drawImage(m.getCanvas(), ...a); x.drawImage(o, ...a); outlined(x, product(s.panes[i].product).name, a[0] + 12, a[1] + 24);
      const g = drawn.get(i)?.grid; outlined(x, g ? stamp(g, s.panes[i].product, info) : 'Not in this scan', a[0] + 12, a[1] + 42, 13);
      x.save(); x.beginPath(); x.rect(...a); x.clip(); loopWords(g ?? null, listedTimes(s.frames))?.notes.forEach((t, n) => outlined(x, `${t}.`, a[0] + 12, a[1] + 59 + n * 16, 12)); x.restore();
      if (scale && isLabel(s.panes[i].product)) drawKinds(x, a[0] + 12, a[1] + a[3] - 14, a[2] - 24); else if (scale) drawScale(x, s.palettes[s.panes[i].product], a[0] + 12, a[1] + a[3] - 36, Math.min(280, a[2] - 24));
    }
  } };
}
function volTile(): Tile | null {
  const v = scene(), r = v?.getBoundingClientRect(); if (!v || !r?.width) return null;
  return { w: r.width, h: r.height, draw(x) {
    x.drawImage(v, 0, 0, r.width, r.height); outlined(x, `3D storm, ${whole()}`, 12, 24);
    for (const m of document.querySelectorAll<HTMLElement>('.vol3 .ht')) { const b = m.getBoundingClientRect(); const up = m.classList.contains('up'); outlined(x, m.textContent ?? '', (up ? (b.left + b.right) / 2 : b.right) - r.left, b.bottom - r.top - 4, 12, up ? 'center' : 'right', up ? '#ffb48f' : '#a7afcd'); }
    // Goes with the picture wherever it is shared, so nobody takes the look of the cloud for a photo
    if (stage3d.current?.mode === 'real') outlined(x, 'Cloud estimated from radar, not a photo', 12, r.height - 12, 12.5);
  } };
}
function secTile(): Tile | null {
  const v = slice(), r = v?.getBoundingClientRect(); if (!v || !r?.width) return null; const s = useApp.getState();
  return { w: r.width, h: r.height, draw(x) { x.drawImage(v, 0, 0, r.width, r.height); outlined(x, `${product(s.panes[s.active].product).name}, slice A to B, ${whole()}`, 12, 26, 16); } };
}
/** Everything chosen, with a caption strip, in one canvas. */
function compose(maxW: number): HTMLCanvasElement {
  const s = useApp.getState(), p = parts(), a = p.map ? mapTile(p.scale) : null, b = p.vol ? volTile() : null, c = p.sec ? secTile() : null, side: Tile[] = [], GAP = 6;
  if (p.snd) side.push({ w: PANEL_W, h: SOUNDING_H, draw: (x) => drawSounding(x, p.snd!, s.spot ? `${Math.abs(s.spot.at[0]).toFixed(1)}°${s.spot.at[0] < 0 ? 'S' : 'N'} ${Math.abs(s.spot.at[1]).toFixed(1)}°${s.spot.at[1] < 0 ? 'W' : 'E'}` : `for ${s.station}`, s.imperial, !s.spot && s.radarWind ? { radar: p.snd !== s.sounding, given: s.vad?.motionFrom === 'given' && p.snd !== s.sounding } : undefined) });
  if (p.storms) side.push({ w: PANEL_W, h: storms.h, draw: (x) => drawStorms(x, shownFrame(s)?.cells, s.cell, s.imperial) });
  const put: { t: Tile; x: number; y: number; k: number }[] = [], row = [a, b].filter((t) => !!t);
  // Map and 3D side by side at one height, the slice across the bottom, panels to the right or, on narrow screens, below
  let W = 0, H = 0; const tall = row[0]?.h ?? 0;
  for (const t of row) { const k = tall / t.h; put.push({ t, x: W ? (W += GAP) : 0, y: 0, k }); W += t.w * k; } H = tall;
  if (c) { if (!W) W = c.w; const k = W / c.w; put.push({ t: c, x: 0, y: H ? (H += GAP) : 0, k }); H += c.h * k; }
  if (side.length) {
    const need = side.reduce((n, t) => n + t.h, 0) + GAP * (side.length - 1);
    if (!W || W >= 620) { const k = H ? Math.max(0.85, Math.min(1.25, H / need)) : 1; let y = 0; for (const t of side) { put.push({ t, x: W ? W + GAP : 0, y, k }); y += (t.h + GAP) * k; } W += (W ? GAP : 0) + PANEL_W * k; H = Math.max(H, y - GAP * k); }
    else { const k = W / PANEL_W; for (const t of side) { H += GAP; put.push({ t, x: 0, y: H, k }); H += t.h * k; } }
  }
  if (!W) throw new Error('nothing is chosen to show');
  const CAP = W < 520 ? 54 : 34, k = Math.min(devicePixelRatio, maxW / W, 4096 / (H + CAP)), out = document.createElement('canvas'), x = out.getContext('2d')!; out.width = Math.round(W * k); out.height = Math.round((H + CAP) * k);
  x.scale(k, k); x.fillStyle = '#262b40'; x.fillRect(0, 0, W, H + CAP);
  for (const q of put) { x.save(); x.translate(q.x, q.y); x.scale(q.k, q.k); x.beginPath(); x.rect(0, 0, q.t.w, q.t.h); x.clip(); q.t.draw(x); x.restore(); }
  const f = shownFrame(s) ?? currentFrame(), t = (p.map && !isColumn(s.panes[s.active].product) ? drawn.get(s.active)?.grid?.time : undefined) ?? f?.info?.time ?? f?.time ?? s.until, left = `${s.station}  ${day(t)}  ${p.map ? `${when(t)}` : whole()}`, right = `Radar4You. Radar: NOAA/NWS${p.map ? '. Map: OpenStreetMap' : ''}${p.snd?.kind === 'model' ? '. Sounding: Open-Meteo' : ''}`; x.textAlign = 'left'; x.fillStyle = '#e9ebf5'; x.font = '600 16px "Barlow Semi Condensed", sans-serif'; x.fillText(left, 12, H + 22);
  x.fillStyle = '#a7afcd'; x.textAlign = CAP > 34 ? 'left' : 'right'; x.font = '500 13px "Barlow Semi Condensed", sans-serif'; x.fillText(right, CAP > 34 ? 12 : W - 12, H + (CAP > 34 ? 42 : 22), W - 24);
  return out;
}
const file = (ext: string) => { const s = useApp.getState(), t = currentFrame()?.time ?? s.until; return `${s.station}_${new Date(t).toISOString().slice(0, 16).replace(/[:-]/g, '')}.${ext}`; };
export function snapshot() {
  try { if (parts().vol) stage3d.current?.draw(0); compose(2560).toBlob((b) => (b ? save(b, file('png')) : useApp.setState({ problem: 'The browser could not create the image.' }))); } catch (e) { useApp.setState({ problem: `The image was not made: ${(e as Error).message}.` }); }
}
/** Draw every map and its symbols now. A hidden tab gets no animation frames, so waiting for one would repeat the old picture. */
const paintNow = () => { maps.forEach((m, i) => { if (m) { m.redraw(); painters[i]?.(); } }); };
/** Poll until something is true. Gives up when the time is over or the person cancels. */
const until = async (ok: () => boolean, ms: number) => { const end = performance.now() + ms; while (!ok()) { if (stop || performance.now() > end) return false; await wait(20); } return true; };
let making = false, stop = false;
let quit: AbortController | null = null;
export const stopAnimation = () => { stop = true; quit?.abort(); };
const SPIN = 48;
/** Does everything chosen show scan `id`, and nothing else? */
function matches(id: string): boolean {
  const s = useApp.getState(), p = parts(), f = s.frames[s.index], at = String(f?.info?.time); if (f?.id !== id || f.state !== 'ready') return false;
  if (p.snd && s.radarWind && s.vadBusy) return false; if (p.map) for (let i = 0; i < s.layout; i++) { const d = drawn.get(i); if (!maps[i] || d?.want !== paneKey(s, i) || d.scan !== id) return false; }
  return (!p.vol || (scene()?.dataset.time === dueTime(boxScan.use.getState(), at) && !!stage3d.current?.idle())) && (!p.sec || slice()?.dataset.time === dueTime(cutScan.use.getState(), at));
}
/** Load a scan and put it on every chosen view. Returns why that failed, or null once all of them show it. */
async function show(id: string, live: boolean): Promise<Why | null> {
  const place = () => useApp.getState().frames.findIndex((f) => f.id === id);
  // A scan can be dropped from memory or added to at any moment, so a second try is allowed
  for (let n = 0; n < 2; n++) {
    let done = false; void loadWhole(id).then(() => { done = true; }); if (!(await until(() => done, 180000)) && stop) return null;
    const i = place(), s = useApp.getState(), p = parts(), f = s.frames[i]; if (!f) return 'left the list while newer scans arrived';
    const growing = live && !!f.live && !!f.info?.partial, all = p.vol || p.sec || p.storms || (p.map && s.panes.slice(0, s.layout).some((q) => isColumn(q.product)));
    if (f.state !== 'ready' || !f.full) { if (growing && !all && f.state === 'ready') { /* its lowest tilt is all this needs */ } else if (growing || f.live) return 'had not finished arriving'; else continue; }
    useApp.setState({ index: i });
    if (!(await until(() => matches(id), growing ? 3000 : 15000))) { if (growing) return 'had not finished arriving'; continue; }
    if (p.map) { await nationalReady(() => stop); await hazardsReady(); }
    if (stop || (await until(() => matches(id), 5000))) return null;
  }
  const f = useApp.getState().frames[place()]; return !f ? 'left the list while newer scans arrived' : f.state === 'ready' && f.full ? 'could not be drawn' : 'could not be loaded';
}
export async function animation() {
  if (making) return;
  const { frames, index, fps, station, exportMotion, mode, playing } = useApp.getState(), p = parts(), motion = p.vol ? exportMotion : 'time', on = shownFrame(useApp.getState());
  // A scan still coming in cannot be turned in 3D. The view shows the last whole one before it, and so does this
  const here = (on?.live && on.info?.partial ? frames.slice(0, index).filter((f) => f.full).pop() : on)?.id;
  if (!p.map && !p.vol && !p.sec) return useApp.setState({ problem: 'Choose the map, 3D or a slice, so there is something that moves.' });
  if (p.map) { const s = useApp.getState(), no = s.panes.slice(0, s.layout).find((x) => s.drill && givesAway(x.product)); if (no) return useApp.setState({ problem: `${product(no.product).name} is hidden during the practice storm. Choose another product first.` }); }
  // Every scan in the list was asked for. Those not loaded yet are loaded on the way
  const list = motion === 'spin' ? frames.filter((f) => f.id === here) : frames;
  if (list.length < (motion === 'spin' ? 1 : 2)) return useApp.setState({ problem: motion === 'spin' ? 'This scan is still loading. Try again in a moment.' : 'An animation needs at least two scans. Load more, then try again.' });
  making = true; stop = false; const { signal } = (quit = new AbortController()), asVideo = useApp.getState().exportAs === 'video' && !!videoKind();
  // A turning camera needs many pictures, shared out between the scans
  const turns = motion === 'time' ? 1 : Math.max(2, Math.min(SPIN, Math.round(SPIN / list.length))), total = list.length * turns, extra = +!!p.snd || +p.storms;
  const maxW = (p.vol && !p.map ? 720 : p.vol || p.sec ? 1100 : 960) + extra * 200;
  try {
    const film = asVideo ? videoMaker({ signal, progress: (p) => useApp.setState({ making: 0.5 + p / 2 }), waiting: (hidden) => useApp.setState({ makingNote: hidden ? 'Paused. Come back to this tab to finish the video.' : null }) }) : null;
    const gif = GIFEncoder(), missing: { time: number; why: Why }[] = []; let made = 0, scans = 0, size = '', held: { c: HTMLCanvasElement } | { px: Uint8Array; pal: number[][]; w: number; h: number } | null = null;
    // One picture is held back, so the pause at the end falls on whichever turns out to be last
    const put = async (delay: number) => { const p = held; held = null; if (!p) return; if ('c' in p) await film!.add(p.c, delay); else gif.writeFrame(p.px, p.w, p.h, { palette: p.pal, delay }); }, pace = motion === 'time' ? Math.round(1000 / fps) : 100;
    useApp.setState({ playing: false, result: null, problem: null, making: 0, cursor: null, tool: 'pan' });
    for (const m of maps) m?.stop();
    // The street map itself has to be there too. In a hidden tab it only gets on with loading when it is drawn
    if (p.map) await until(() => { paintNow(); return maps.every((m) => !m || m.areTilesLoaded()); }, 8000);
    for (const [n, f] of list.entries()) {
      for (let t = 0; t < turns; t++) {
        const why = matches(f.id) && t ? null : await show(f.id, mode === 'live'); if (stop) return;
        if (useApp.getState().station !== station) throw new Error('the radar was changed');
        if (why) { missing.push({ time: f.time, why }); break; }
        if (!t) { scans++; for (const next of list.slice(n + 1, n + 4)) void loadWhole(next.id); } // downloads run ahead while this one is drawn
        // From here to the finished picture nothing waits, so nothing can change in between
        if (p.vol) stage3d.current?.draw(motion === 'time' ? 0 : ((n * turns + t) / total) * 2 * Math.PI, motion === 'time' ? null : (n * turns + t) * pace);
        if (p.map) paintNow();
        const c = compose(maxW), key = `${c.width}x${c.height}`; if (size && key !== size) throw new Error('the window or layout changed size'); size = key;
        await put(pace); made++;
        if (film) held = { c }; else { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height), pal = quantize(d.data, 256); held = { px: applyPalette(d.data, pal), pal, w: c.width, h: c.height }; }
        useApp.setState({ making: (n * turns + t + 1) / total / (film ? 2 : 1) }); await wait(0); if (stop) return;
      }
    }
    if (made < 2) throw new Error(`fewer than two scans could be used. ${leftOut(missing)}`.replace(/\.$/, ''));
    await put(motion === 'time' ? 1200 : 100);
    if (film) { const v = await film.finish(); if (v) useApp.setState({ maker: false, result: { url: URL.createObjectURL(v.blob), name: videoName(file('gif'), v), bytes: v.blob.size, frames: scans, left: leftOut(missing), video: true } }); return; }
    gif.finish(); const blob = new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
    useApp.setState({ maker: false, result: { url: URL.createObjectURL(blob), name: file('gif'), bytes: blob.size, frames: scans, left: leftOut(missing) } });
  } catch (e) { useApp.setState({ problem: `The animation stopped: ${(e as Error).message}.` }); }
  finally {
    making = false; quit = null; stage3d.current?.restore(); const s = useApp.getState(), last = mode === 'live' && index >= frames.length - 1, at = last ? s.frames.length - 1 : s.frames.findIndex((f) => f.id === frames[index]?.id);
    useApp.setState({ making: null, makingNote: null, ...(s.station === station && { playing, ...(at >= 0 && { index: at }) }) });
  }
}
