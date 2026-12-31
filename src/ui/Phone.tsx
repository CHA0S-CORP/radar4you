import { useEffect, useRef } from 'react';
import { loadMore, open, retryFailed, shownFrame, currentFrame, step, useApp, viewTime } from '../state';
import { toggleLocation } from '../location';
import { stations } from '../data/archive';
import { VERSION } from '../version';
import { barOf, FileInput, Pop, Sites, When } from './App';
import { Icon, IconButton, Seg } from './bits';
import { snapshot } from './export';
import { share } from './Share';
import { useUi } from './mobile';
import { hm, when, zone, day } from '../time';

const set = useApp.setState, pop = (p: 'site' | 'when' | 'more' | null) => useUi.setState({ pop: p });
/** Which radar and what time. Both open a sheet. */
export function PhoneTop() {
  const st = useApp((s) => s.station), live = useApp((s) => s.mode === 'live'), auto = useApp((s) => !s.home && !!s.me), t = useApp(viewTime), start = useApp((s) => shownFrame(s)?.info?.time ?? currentFrame(s)?.time), at = useUi((s) => s.pop), name = stations.find((s) => s.id === st)?.name;
  return <header className="top phone-top">
    <button className="site" aria-expanded={at === 'site'} aria-haspopup="dialog" onClick={() => pop('site')}><b>{st}</b><span>{name}{auto && <small>Nearest to you</small>}</span><Icon n="down" /></button>
    <button className="cr-btn when" aria-expanded={at === 'when'} aria-haspopup="dialog" onClick={() => pop('when')}><Icon n="date" /><span>{live ? 'Today' : day(start ?? t)}</span></button>
    {at === 'site' && <Sites done={() => pop(null)} />}{at === 'when' && <When done={() => pop(null)} />}
  </header>;
}
/** The two things wanted most while moving: where am I, and the tools. */
export function Fabs() {
  const on = useApp((s) => s.chase || s.locating), follow = useApp((s) => s.follow), open = useUi((s) => s.pop === 'more');
  return <div className="fabs">
    <button className="fab" aria-pressed={on && follow} data-on={on || undefined} aria-label={!on ? 'Follow my location' : follow ? 'Stop following my location' : 'Center on me'} onClick={toggleLocation}><Icon n="me" /></button>
    <button className="fab" data-tip="measure" aria-label="Tools and more" aria-haspopup="dialog" aria-expanded={open} onClick={() => pop('more')}><Icon n="tools" /></button>
    {open && <Pop label="Tools and more" className="more" done={() => pop(null)}><Menu done={() => pop(null)} /></Pop>}
  </div>;
}
/** One line of a menu. */
export const Row = ({ n, text, hint, on, act }: { n: string; text: string; /** Its key. */ hint?: string; on?: boolean; act: () => void }) => <button className="row" aria-pressed={on} onClick={act}><span className="ic"><Icon n={n} />{text}</span>{hint && <kbd className="cr-kbd" aria-hidden="true">{hint}</kbd>}</button>;
type Item = [icon: string, text: string, act: () => void];
/** Everything that has no button of its own on a phone. */
export function Menu({ done }: { done: () => void }) {
  const layout = useApp((s) => s.layout), practice = useApp((s) => s.drill || !!s.lesson), file = useRef<HTMLInputElement>(null);
  const tools: Item[] = [['section', 'Slice a storm', () => set({ tool: 'section' })], ['cube', 'See a storm in 3D', () => set({ tool: 'volume' })],
    ['balloon', 'Sounding at a spot', () => set({ tool: 'sounding' })], ['ruler', 'Measure', () => set({ tool: 'measure', measure: null })], ['pin', 'Add marker', () => set({ tool: 'marker' })]];
  const keep: Item[] = [['film', 'Make a GIF or picture', () => set({ maker: true, result: null, intro: false })], ['camera', 'Save picture', snapshot], ...(practice ? [] : [['link', 'Share this view', () => void share()], ['compass', 'Chase mode', () => set({ chasing: true })]] as Item[])];
  const about: Item[] = [['learn', 'Learn to read radar', () => set({ learn: true })], ['heart', 'Where this data comes from', () => set({ nws: true })], ['help', 'Help and map symbols', () => set({ help: true })]];
  const rows = (list: Item[]) => list.map(([n, t, f]) => <Row key={n} n={n} text={t} act={() => { done(); f(); }} />);
  return <div className="menu"><div className="tools">{rows(tools)}</div>
    <div className="ic maps"><span>Maps at once</span><Seg label="Maps at once" value={layout} options={[[1, 'One'], [2, 'Two'], [4, 'Four']]} onChange={(l) => { set({ layout: l, active: 0 }); done(); }} /></div>
    <div>{rows(keep)}<button className="row" onClick={() => file.current!.click()}><span className="ic"><Icon n="file" />Open Level II file</span></button></div><FileInput input={file} then={done} />
    <div>{rows(about)}</div><p className="dim">Radar4You version {VERSION}</p></div>;
}
/** One thumb-sized track for every scan: slide along it, or tap. The bars show the strongest storm in each scan. */
export function PhoneTime() {
  const frames = useApp((s) => s.frames), index = useApp((s) => s.index), playing = useApp((s) => s.playing), live = useApp((s) => s.mode === 'live'), cell = useApp((s) => s.cell), now = useApp((s) => s.now), older = useApp((s) => s.older), t = useApp(viewTime), start = useApp((s) => shownFrame(s)?.info?.time ?? currentFrame(s)?.time), m = useUi((s) => s.metric), n = frames.length, f = frames[index];
  const age = Math.max(0, Math.round((now - t) / 60000)), newest = live && index >= n - 1, ago = !start ? '' : live ? (age < 1 ? 'just now' : age < 60 ? `${age} min ago` : `${Math.round(age / 60)} hr ago`) : `${index + 1} of ${n}`, late = useRef(0);
  // Landing on a scan that failed asks for it again, once the thumb has settled
  useEffect(() => { clearTimeout(late.current); if (f?.state === 'failed' && !playing) late.current = setTimeout(() => retryFailed(f.id), 500) as unknown as number; return () => clearTimeout(late.current); }, [f?.id, f?.state, playing]);
  const goLive = () => { if (!live) void open({ mode: 'live' }); else set({ index: Math.max(0, n - 1), playing: false }); };
  return <footer className="time phone-time">
    <button className="play" data-tip="play" aria-label={playing ? 'Pause' : 'Play'} disabled={n < 2} onClick={() => set({ playing: !playing })}><Icon n={playing ? 'pause' : 'play'} /></button>
    <IconButton n="back" label="Previous scan" quiet className="cr-icon quiet step" onClick={() => step(-1)} /><IconButton n="fwd" label="Next scan" quiet className="cr-icon quiet step" onClick={() => step(1)} />
    <div className="scrub"><div className="now"><b>{start ? hm(start) : '––:––'}</b> {zone(start ?? Date.now())} <span>{f?.state === 'failed' ? 'did not load' : f?.state === 'loading' ? 'loading' : ago}</span></div>
      <div className="reel"><IconButton n="earlier" label="Load 10 earlier scans" quiet disabled={older || !n} onClick={() => void loadMore(10)} />
        <div className="track"><div className="strip" aria-hidden="true">{frames.map((q, i) => <span key={q.id} className={`bar ${q.state}${i === index ? ' at' : ''}`}><i style={{ height: `${Math.max(6, barOf(q, cell, m).k * 100)}%` }} />{q.state === 'loading' && <u style={{ width: `${q.total ? (q.got / q.total) * 100 : 15}%` }} />}</span>)}</div>
          <input type="range" min={0} max={Math.max(0, n - 1)} value={Math.min(index, Math.max(0, n - 1))} disabled={n < 2} aria-label="Scan" aria-valuetext={start ? `${when(start)}, scan ${index + 1} of ${n}` : 'No scans yet'} onChange={(e) => set({ index: +e.target.value, playing: false })} /></div>
        {!live && <IconButton n="later" label="Load 10 later scans" quiet disabled={older || !n} onClick={() => void loadMore(10, 1)} />}</div></div>
    <button className="live" aria-pressed={newest} aria-label={newest ? 'Live' : 'Live, go to the newest scan'} onClick={goLive}><i aria-hidden="true" />Live</button>
  </footer>;
}
