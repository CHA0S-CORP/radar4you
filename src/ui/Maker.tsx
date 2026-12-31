import { useEffect, useRef } from 'react';
import { shownFrame, useApp } from '../state';
import { IconButton, Seg, Switch, Say } from './bits';
import { useReturnFocus } from './mobile';
import { animation, snapshot, stopAnimation } from './export';
import { NO_VIDEO, videoKind } from './video';

const set = useApp.setState;
/** Choose what goes in a picture or animation, then make it. */
export function Maker() { const on = useApp((s) => s.maker), making = useApp((s) => s.making); return making !== null ? <Building part={making} /> : on ? <MakerCard /> : null; }
function MakerCard() {
  useReturnFocus();
  const p = useApp((s) => s.exportParts), motion = useApp((s) => s.exportMotion), as = useApp((s) => s.exportAs), film = videoKind(), vol = useApp((s) => s.volume), sec = useApp((s) => !!s.section), scans = useApp((s) => s.frames.length);
  const snd = useApp((s) => (s.spot ? s.spot.sounding : s.sounding)), spot = useApp((s) => !!s.spot), cells = useApp((s) => shownFrame(s)?.cells), picked = useApp((s) => s.cell);
  const put = (k: keyof typeof p, v: boolean) => set({ exportParts: { ...p, [k]: v } }), best = cells?.find((c) => c.id === picked) ?? [...(cells ?? [])].sort((a, b) => b.vil - a.vil)[0], moves = p.map || (p.vol && !!vol) || (p.sec && sec), spin = p.vol && !!vol;
  const storm = (v: boolean) => { put('vol', v); if (v && !vol && best) set({ volume: { at: best.rot > 0.7 ? [best.rotLat, best.rotLon] : [best.lat, best.lon], half: 35 } }); };
  return <section className="cr-welcome maker" aria-label="Save a picture or animation"><header><h2>Save a picture or animation</h2><IconButton n="close" label="Close" quiet onClick={() => set({ maker: false })} /></header>
      <Switch on={p.map} set={(v) => put('map', v)}>Map</Switch>
      <Switch on={p.scale && p.map} set={(v) => set({ exportParts: { ...p, scale: v, map: p.map || v } })}>Color scale</Switch>
      <Switch on={p.vol && !!vol} set={storm} hint={vol ? undefined : best ? 'Opens the strongest storm in 3D' : 'Open a storm in 3D first'}>3D storm</Switch>
      <Switch on={p.sec && sec} set={(v) => { put('sec', v); if (v && !sec) set({ tool: 'section' }); }} hint={sec ? undefined : 'Turn on, then drag across a storm'}>Slice</Switch>
      <Switch on={p.snd && !!snd} set={(v) => put('snd', v)} hint={snd ? (spot ? 'The spot you picked' : 'Air near the radar') : 'No sounding has loaded'}>Sounding</Switch>
      <Switch on={p.storms} set={(v) => put('storms', v)} hint="Rotation, hail, VIL and tops">Storm numbers</Switch>
      {spin && <div className="how"><span>Movement</span><Seg label="Movement" value={motion} options={[['time', 'Time'], ['spin', 'Spin 3D'], ['both', 'Both']]} onChange={(exportMotion) => set({ exportMotion })} /></div>}
      {film ? <div className="how"><span>File type</span><Seg label="File type" value={as} options={[['gif', 'GIF'], ['video', `Video (${film === 'mp4' ? 'MP4' : 'WebM'})`]]} onChange={(exportAs) => set({ exportAs })} /></div> : <p className="dim">{NO_VIDEO}</p>}
      <div><button className="cr-btn primary" disabled={!moves} onClick={() => void animation()}>{film && as === 'video' ? 'Make video' : 'Make GIF'}</button><button className="cr-btn" onClick={snapshot}>Save picture</button><span className="dim">{spin && motion === 'spin' ? 'One scan' : `${scans} scan${scans === 1 ? '' : 's'}`}</span></div>
  </section>;
}
/** A modal dialog, so no click or key can reach the map while its pictures are taken. */
function Building({ part }: { part: number }) {
  const note = useApp((s) => s.makingNote);
  const ref = useRef<HTMLDialogElement>(null); useEffect(() => { const d = ref.current!; d.showModal(); d.focus(); return () => d.close(); }, []);
  // Focus rests on the dialog and not the button, so a stray press of Space does not cancel
  return <dialog ref={ref} tabIndex={-1} className="cr-welcome maker building" aria-label="Making the animation" onCancel={(e) => { e.preventDefault(); stopAnimation(); }}><header><h2><Say>Making the animation</Say></h2></header><p role="status">{Math.round(part * 100)}% done{note && `. ${note}`}</p><progress max={1} value={part} aria-label="Progress" /><div><button className="cr-btn" onClick={stopAnimation}>Cancel</button><span className="dim">{part > 0.5 && useApp.getState().exportAs === 'video' ? 'Recording takes as long as the video. Keep this tab open' : 'The map steps through each scan'}</span></div></dialog>;
}
