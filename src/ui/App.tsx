import { Grip, sizeStyle } from './Grip';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { clockTime, boot, chooseRadar, loadFile, loadMore, open, retryFailed, setPane, shownFrame, step, stepTilt, useApp, viewTime, type Frame } from '../state';
import { install, useInstall } from '../install';
import { autoRadar, bootLocation, toggleLocation } from '../location';
import { stations } from '../data/archive';
import { rangeAz } from '../radar/geo';
import { collected, PRODUCTS } from '../render/palettes';
import { MapPane, maps } from './MapPane';
import { Rail } from './Rail';
import { Side } from './Side';
import { SectionDock, VolumeDock } from './Docks';
import { snapshot } from './export';
import { Maker } from './Maker';
import { DualBar } from './Winds';
import { Events } from './Events';
import { share, ShareNote } from './Share';
import Nws from './Nws';
import Learn from './Learn';
import { AlertBanner } from './Alerts';
import { InfoPop, SYMBOLS, Term, Welcome } from './guide';
import { Icon, IconButton, Seg, Say } from './bits';
import { compact, DRAWER, keepMapClear, keepUi, useCompact, useFolded, useMedia, useReturnFocus, useUi, words, type Metric, type PopName } from './mobile';
import { BUILT, VERSION } from '../version';
import { Fabs, PhoneTime, PhoneTop, Row } from './Phone';
import { hm, when, zone, day, toField, fromField } from '../time';

type Tool = ReturnType<typeof useApp.getState>['tool'];
const set = useApp.setState, Chase = lazy(() => import('./Chase').then((m) => ({ default: m.Chase })));
export function App() {
  const nws = useApp((s) => s.nws), learn = useApp((s) => s.learn), [ready, setReady] = useState(false);
  useApp((s) => s.utc); // Every time on the page is written again when this changes
  const layout = useApp((s) => s.layout), has3d = useApp((s) => !!s.volume), hasSec = useApp((s) => !!s.section), shown = useRef({ vol: false, sec: false }), problem = useApp((s) => s.problem), status = useApp((s) => s.status), tool = useApp((s) => s.tool), [drop, setDrop] = useState(false), phone = useCompact(), drawing = useUi((s) => s.drawing), big = useUi((s) => s.big), sizes = useUi((s) => s.sizes), front = useUi((s) => s.front), panel = useApp((s) => !!s.tab || s.rail), chasing = useApp((s) => s.chasing);
  // A warning picked in chase mode opens in the side panel, which chase mode would cover
  useEffect(() => useApp.subscribe((s, p) => { if (s.chasing && s.tab === 'warnings' && s.hazard && (p.tab !== 'warnings' || s.hazard !== p.hazard)) set({ chasing: false }); }), []);
  useEffect(() => {
    // On a phone the map comes first, and fewer scans start loading unless the person has chosen a number
    if (compact()) set({ tab: null, ...(!hasCount && { count: saveData() ? 2 : 4 }) });
    boot(); bootLocation(); setReady(true); const a = keys(), b = keepMapClear(); return () => { a(); b(); };
  }, []);
  const vol = has3d && !(drawing && !shown.current.vol), sec = hasSec && !(drawing && !shown.current.sec);
  useEffect(() => { shown.current = { vol, sec }; });
  const hint = { section: 'Drag across a storm to slice it, or click two points.', measure: 'Drag between two points to measure, or click each one.', volume: 'Drag a square over a storm to see it in 3D, or click one.', sounding: 'Click anywhere to see the air above that spot.', marker: 'Click the map to place a marker.', pan: '' }[tool];
  const say = drop ? 'Drop a Level II file to open it.' : hint ? words(hint) : status;
  return <div className={`app${panel ? ' panel' : ''}${vol || sec ? ' docked' : ''}`} style={sizeStyle(sizes)} onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={(e) => e.currentTarget === e.target && setDrop(false)} onDrop={async (e) => { e.preventDefault(); setDrop(false); const f = e.dataTransfer.files[0]; if (f && useApp.getState().making === null) loadFile(f.name, new Uint8Array(await f.arrayBuffer())); }}>
    {phone ? <PhoneTop /> : <Top />}<Rail />
    <main className={`stage${vol ? ' vol' : ''}${sec ? ' sec' : ''}${vol && sec ? ` both ${front}-front` : ''}${big ? ' big' : ''}`}>
      <h1 className="sr">Radar4You</h1><p className="sr" role="status">{say}</p>
      <div className={`panes n${layout}`} data-tip="map">{Array.from({ length: layout }, (_, i) => <MapPane key={i} i={i} />)}{layout > 1 && <Grip of="left" name="Width of the left maps" />}{layout > 2 && <Grip of="top" name="Height of the upper maps" />}</div>
      {vol && <VolumeDock />}{sec && <SectionDock />}
      {say && <div className="cr-note busy"><span aria-hidden="true"><Say>{say}</Say></span>{hint && !drop && <button className="cr-btn" onClick={() => set({ tool: 'pan' })}>Cancel</button>}</div>}
      {problem && <div className="cr-note toast" role="alert"><span>{problem}</span><IconButton n="close" label="Dismiss" quiet onClick={() => set({ problem: null })} /></div>}
      {phone && <Fabs />}<AlertBanner />
      <DualBar /><Welcome /><Maker /><Result />
    </main>
    <Side />{phone ? <PhoneTime /> : <Time />}<Help /><ShareNote /><InfoPop />{nws && <Nws />}{chasing && <Suspense fallback={null}><Chase onClose={() => set({ chasing: false })} /></Suspense>}{/* After start-up, which would otherwise load live radar over the lesson */ learn && ready && <Learn />}
  </div>;
}
const hasCount = (() => { try { return 'count' in JSON.parse(localStorage.getItem('radar4you') ?? '{}'); } catch { return false; } })();
export const saveData = () => { const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection; return !!c?.saveData || /2g/.test(c?.effectiveType ?? ''); };
/** Move the map a third of its width or height at a time. */
const pan = (x: number, y: number) => { const m = maps.find(Boolean), b = m?.getContainer(); if (m && b) m.panBy([(x * b.clientWidth) / 3, (y * b.clientHeight) / 3], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200 }); };
function keys() {
  let clicked: Element | null = null; const press = (e: PointerEvent) => { clicked = (e.target as Element).closest?.('button, a, summary') ?? null; };
  const on = (e: KeyboardEvent) => {
    if (e.key === 'Tab') clicked = null; const t = e.target as HTMLElement; if (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open], .lr-map')) return;
    const s = useApp.getState(), k = e.key.toLowerCase(); if (s.making !== null) return;
    // Space presses a button that was reached with the keyboard. After a mouse click it plays the loop
    if (k === ' ' && /^(BUTTON|A|SUMMARY)$/.test(t.tagName)) { if (t !== clicked) return; t.blur(); }
    if (e.shiftKey && k.startsWith('arrow')) { e.preventDefault(); set({ follow: false }); return pan(k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0, k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0); }
    // Inside a panel the up and down keys scroll it
    if ((k === 'arrowup' || k === 'arrowdown' || k === 'end') && t.closest('.side .body, .sheet, .pop, .maker')) return;
    const act: Record<string, () => void> = {
      arrowleft: () => step(-1), arrowright: () => step(1), arrowup: () => stepTilt(1), arrowdown: () => stepTilt(-1), ' ': () => set({ playing: !s.playing }), end: () => set({ playing: false, index: Math.max(0, s.frames.length - 1) }),
      w: () => set({ tab: s.tab === 'warnings' ? null : 'warnings' }), x: () => set({ tool: 'section' }), v: () => set({ tool: 'volume' }), m: () => set({ tool: 'measure' }), e: () => set({ tool: 'sounding' }), p: () => set({ layout: s.layout === 1 ? 2 : s.layout === 2 ? 4 : 1, active: 0 }), s: () => set({ smooth: !s.smooth }), n: () => set({ active: (s.active + 1) % s.layout }),
      '?': () => set({ help: true }), escape: () => s.info ? set({ info: null }) : s.card ? set({ card: null }) : useUi.getState().big && (s.volume || s.section) ? useUi.setState({ big: false }) : s.rail ? set({ rail: false }) : s.chasing ? set({ chasing: false }) : compact() && s.tab ? set({ tab: null }) : set({ tool: 'pan', measure: null, cell: null, hazard: null }),
      '+': () => maps[0]?.zoomIn(), '=': () => maps[0]?.zoomIn(), '-': () => maps[0]?.zoomOut(),
    };
    const f = act[k] ?? (/^[0-9]$/.test(k) ? () => { const { id } = PRODUCTS[k === '0' ? 9 : +k - 1]; if (collected(shownFrame(s)?.info?.tilts, id)) setPane({ product: id }); } : null);
    if (f) { e.preventDefault(); f(); }
  };
  addEventListener('keydown', on); addEventListener('pointerdown', press, true); return () => { removeEventListener('keydown', on); removeEventListener('pointerdown', press, true); };
}
/** A button in one of the bars that opens a short menu or panel beside it. */
function MenuButton({ id, n, text, label, on, tip, children }: { id: Exclude<PopName, null>; n: string; text?: string; label: string; on?: boolean; tip?: string; children: (done: () => void) => ReactNode }) {
  const at = useUi((s) => s.pop === id), done = () => useUi.setState({ pop: null });
  return <span className={`has-pop ${id}`} data-tip={tip}><button className={`cr-btn tool${text ? '' : ' bare'}`} title={label} aria-label={label} aria-expanded={at} data-on={on || undefined} onClick={() => useUi.setState({ pop: at ? null : id })}><Icon n={n} />{text && <><span>{text}</span><Icon n="down" /></>}</button>{at && <Pop label={label} className={`menu-pop ${id}`} done={done}>{children(done)}</Pop>}</span>;
}
const TOOLS: [Tool, icon: string, text: string, key?: string][] = [['sounding', 'balloon', 'Sounding', 'E'], ['measure', 'ruler', 'Measure', 'M'], ['marker', 'pin', 'Add marker']];
/** Where and when on the left; on the right the tools, how many maps, and what is needed less often, each behind one named button. */
function Top() {
  const st = useApp((s) => s.station), layout = useApp((s) => s.layout), tool = useApp((s) => s.tool), mode = useApp((s) => s.mode), chase = useApp((s) => s.chase || s.locating), follow = useApp((s) => s.follow), drawer = useMedia(DRAWER), slid = useApp((s) => s.rail), folded = useFolded(), drill = useApp((s) => s.drill || !!s.lesson), pop = useUi((s) => s.pop), setPop = (pop: PopName) => useUi.setState({ pop }), file = useRef<HTMLInputElement>(null), name = stations.find((s) => s.id === st)?.name;
  useEffect(() => { const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest?.('.top, .has-pop')) setPop(null); }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, []);
  const where = !chase ? 'Follow my location' : follow ? 'Stop following my location' : 'Center on me', use = (k: Tool) => set({ tool: tool === k ? 'pan' : k, ...(k === 'measure' && { measure: null }) }), maps = (l: 1 | 2 | 4) => set({ layout: l, active: 0 });
  return <header className="top">
    {(drawer || !drill) && <IconButton n="list" label="Products" quiet onClick={() => (drawer ? set((s) => ({ rail: !s.rail })) : keepUi({ folded: !folded }))} aria-expanded={drawer ? slid : !folded} />}
    <span className="has-pop start"><button className="site" title="Choose a radar" aria-expanded={pop === 'site'} onClick={() => setPop(pop === 'site' ? null : 'site')}><b>{st}</b><span>{name}</span><Icon n="down" /></button>{pop === 'site' && <Sites done={() => setPop(null)} />}</span>
    <IconButton n="me" label={where} quiet on={chase} onClick={toggleLocation} />
    <span className="has-pop start"><Seg label="Time" value={mode} options={[['live', 'Live'], ['archive', 'Archive']]} onChange={(m) => { if (m === 'live') { setPop(null); void open({ mode: 'live' }); } else setPop('when'); }} />{pop === 'when' && <When done={() => setPop(null)} />}</span>
    <span className="grow" />
    {([['section', 'section', 'Slice', 'Slice (X)'], ['volume', 'cube', '3D', '3D storm (V)']] as const).map(([k, n, t, l]) => <button key={k} data-tip={k} className="cr-btn tool" title={l} aria-label={l} aria-pressed={tool === k} onClick={() => use(k)}><Icon n={n} /><span>{t}</span></button>)}
    <span data-tip="sounding"><MenuButton id="tools" n="tools" text="Tools" label="Tools: sounding, measure, markers, chase mode" tip="measure" on={TOOLS.some(([k]) => k === tool)}>{(done) => <div className="menu">{TOOLS.map(([k, n, t, key]) => <Row key={k} n={n} text={t} hint={key} on={tool === k} act={() => { done(); use(k); }} />)}{!drill && <Row n="compass" text="Chase mode, for a passenger" act={() => { done(); set({ chasing: true }); }} />}<div className="ic maps"><span>Maps at once</span><Seg label="Maps at once" value={layout} options={[[1, 'One'], [2, 'Two'], [4, 'Four']]} onChange={(l) => { done(); maps(l); }} /></div></div>}</MenuButton></span>
    <span className="mapcount" data-tip="layout"><span aria-hidden="true">Maps</span><Seg label="Panes" value={layout} options={[[1, <span title="One map">1</span>], [2, <span title="Two maps">2</span>], [4, <span title="Four maps">4</span>]]} onChange={maps} /></span>
    <span className="gap" />
    <MenuButton id="save" n="camera" text="Save" label={drill ? 'Save a picture or GIF' : 'Save or share'}>{(done) => <div className="menu"><Row n="camera" text="Save picture" act={() => { done(); snapshot(); }} /><Row n="film" text="Make a GIF or picture" act={() => { done(); set({ maker: true, result: null, intro: false }); }} />{!drill && <Row n="link" text="Share this view" act={() => { done(); void share(); }} />}</div>}</MenuButton>
    <button className="cr-btn tool learn" title="Learn to read radar" aria-label="Learn to read radar" onClick={() => set({ learn: true })}><Icon n="learn" /><span>Learn</span></button>
    <MenuButton id="more" n="more" label="More">{(done) => <div className="menu"><Row n="file" text="Open Level II file" act={() => { done(); file.current!.click(); }} /><Row n="heart" text="Where this data comes from" act={() => { done(); set({ nws: true }); }} /><Row n="help" text="Help and shortcuts" hint="?" act={() => { done(); set({ help: true }); }} /><p className="dim">Radar4You version {VERSION}</p></div>}</MenuButton>
    <FileInput input={file} />
  </header>;
}
export const FileInput = ({ input, then }: { input: React.RefObject<HTMLInputElement | null>; then?: () => void }) => <input hidden type="file" ref={input} onChange={async (e) => { const f = e.target.files?.[0]; if (f) loadFile(f.name, new Uint8Array(await f.arrayBuffer())); e.target.value = ''; then?.(); }} />;
/** A popover beside its button on a big screen; on a phone, a sheet that keeps the focus until it is closed. */
export function Pop({ label, className = '', done, children }: { label: string; className?: string; done: () => void; children: ReactNode }) {
  const phone = useCompact(), ref = useRef<HTMLDialogElement>(null); useReturnFocus();
  useEffect(() => { if (phone) { ref.current?.showModal(); ref.current?.focus(); } }, [phone]);
  if (!phone) return <div className={`pop ${className}`} role="group" aria-label={label}>{children}</div>;
  return <dialog ref={ref} tabIndex={-1} className={`pop ${className}`} aria-label={label} onClose={done} onClick={(e) => e.target === ref.current && done()}><header className="pop-top"><h2>{label}</h2><IconButton n="close" label="Close" quiet onClick={done} /></header>{children}</dialog>;
}
export function Sites({ done }: { done: () => void }) {
  const [q, setQ] = useState(''), cur = useApp((s) => s.station), home = useApp((s) => s.home), c = maps.find(Boolean)?.getCenter(), n = q.trim().toLowerCase();
  // A city's own name is often only on its airport radar, so the big radar beside it is listed as well
  const hits = stations.filter((s) => !n || `${s.id} ${s.name}`.toLowerCase().includes(n)), list = [...hits, ...stations.filter((s) => n && s.kind === 'W' && !hits.includes(s) && hits.some((h) => h.kind === 'T' && rangeAz(h.lat, h.lon, s.lat, s.lon).s < 50))].map((s) => ({ ...s, d: c ? rangeAz(c.lat, c.lng, s.lat, s.lon).s : 0 })).sort((a, b) => (n ? +(a.kind === 'T') - +(b.kind === 'T') : 0) || a.d - b.d).slice(0, 40), pick = (id: string) => { done(); void chooseRadar(id); };
  return <Pop label="Choose a radar" className="sites" done={done}><form onSubmit={(e) => { e.preventDefault(); if (list[0]) pick(list[0].id); }}><input autoFocus={!compact()} type="search" enterKeyHint="go" className="cr-input" style={{ width: '100%' }} placeholder="Radar ID or city" aria-label="Find a radar" value={q} onChange={(e) => setQ(e.target.value)} /></form>
    <div className="list">{!n && <button className={`row${home ? '' : ' on'}`} onClick={() => { done(); autoRadar(); }}><span><b>Automatic</b> nearest to me</span></button>}{list.map((s) => <button key={s.id} className={`row${s.id === cur ? ' on' : ''}`} onClick={() => pick(s.id)}><span><b>{s.id}</b> {s.name}{s.kind === 'T' && <small> airport radar</small>}{s.kind === 'X' && <small> closed, archive only</small>}</span><small>{Math.round(s.d / 1.609)} mi</small></button>)}{!list.length && <p className="dim">No radar matches “{q}”.</p>}</div></Pop>;
}
export function When({ done }: { done: () => void }) {
  const s = useApp.getState(), [t, setT] = useState(toField(viewTime(s))), [n, setN] = useState(s.count);
  return <Pop label="Date and time" done={done}><form style={{ display: 'grid', gap: 8 }} onSubmit={(e) => { e.preventDefault(); const u = fromField(t); if (u) { done(); void open({ mode: 'archive', until: u, count: n }); } }}><label>Date and time, {zone(fromField(t) || Date.now())}<br /><input className="cr-input" style={{ width: '100%' }} type="datetime-local" required min="1991-06-01T00:00" max={toField(Date.now())} value={t} onChange={(e) => setT(e.target.value)} /></label><label>Scans leading up to it<span style={{ float: 'right' }} className="dim">{n}</span><input className="cr-range" type="range" min={1} max={60} value={n} onChange={(e) => setN(+e.target.value)} /></label><button className="cr-btn primary">Load scans</button></form>
    <Events done={done} />{useCompact() && <Playback />}</Pop>;
}
const METRICS = { vrot: ['Rotation', 40, (v: number) => `${(v * 1.944).toFixed(0)} kt`], mehs: ['Hail', 80, (v: number) => `${(v / 25.4).toFixed(1)} in`], vil: ['VIL', 75, (v: number) => v.toFixed(0)], top: ['Tops', 18, (v: number, mi: boolean) => (mi ? `${(v * 3.281).toFixed(0)} kft` : `${v.toFixed(0)} km`)] } as const;
const METRIC_NAMES = (Object.keys(METRICS) as Metric[]).map((k) => [k, METRICS[k][0]] as [Metric, string]);
/** Height of a scan's bar, from 0 to 1. */
export const barOf = (f: Frame, cell: string | null, m: Metric) => { const v = f.cells ? (cell ? f.cells.filter((c) => c.id === cell) : f.cells).reduce((a, c) => Math.max(a, c[m]), 0) : 0; return { v, k: Math.min(1, v / METRICS[m][1]) }; };
/** Loop speed and what the bars show. On a phone it is part of the date sheet. */
function Playback() {
  const fps = useApp((s) => s.fps), m = useUi((s) => s.metric), cell = useApp((s) => s.cell);
  return <div className="playback"><h2>Playback</h2><label>Speed<span className="dim">{fps} a second</span><input className="cr-range" type="range" min={1} max={12} value={fps} onChange={(e) => set({ fps: +e.target.value })} /></label><div className="shows"><Term k="scans">Bars show</Term><Seg label={cell ? `Trend for storm ${cell}` : 'Strongest storm in each scan'} value={m} options={METRIC_NAMES} onChange={(metric) => useUi.setState({ metric })} /></div></div>;
}
/** Which scans say their time. Where bars are narrower than the words, some do, and never one at an end, where it would run into the buttons. */
export const named = (i: number, n: number, room: number) => { if (room >= 52) return true; const each = Math.ceil(56 / Math.max(1, room)), half = each >> 1; return i % each === half && n - i > half; };
/** No bar is wider than this, so a few scans do not turn into slabs. */
const CELL = 132;
function Time() {
  const frames = useApp((s) => s.frames), index = useApp((s) => s.index), playing = useApp((s) => s.playing), mode = useApp((s) => s.mode), cell = useApp((s) => s.cell), mi = useApp((s) => s.imperial), now = useApp((s) => s.now), older = useApp((s) => s.older), deep = useApp((s) => !!(s.volume || s.section)), /* More scans would change the question, and the date would name the storm */ drill = useApp((s) => s.drill), t = useApp(viewTime), start = useApp(clockTime), m = useUi((s) => s.metric), strip = useRef<HTMLDivElement>(null), [wide, setWide] = useState(0), room = frames.length ? wide / frames.length : 0, age = Math.max(0, Math.round((now - t) / 60000));
  useEffect(() => { const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width)); ro.observe(strip.current!); return () => ro.disconnect(); }, []);
  return <footer className="time"><div className="ctl"><IconButton n="back" label="Previous scan (left arrow)" quiet onClick={() => step(-1)} /><IconButton data-tip="play" className="cr-icon go" n={playing ? 'pause' : 'play'} label={playing ? 'Pause (space)' : 'Play (space)'} on={playing} disabled={frames.length < 2} onClick={() => set({ playing: !playing })} /><IconButton n="fwd" label="Next scan (right arrow)" quiet onClick={() => step(1)} /></div>
    <div className="clock"><b>{start ? hm(start) : '––:––'}<button className="zone" title={useApp.getState().utc ? 'Show your local time' : 'Show UTC'} onClick={() => set((x) => ({ utc: !x.utc }))}>{zone(start ?? Date.now())}</button></b><span>{mode === 'live' ? (start ? (age < 1 ? 'Live, just now' : `Live, ${age} min ago`) : 'Live') : drill ? 'Practice storm' : start ? day(start) : ''}</span></div>
    <div className="reel"><button className="cr-btn quiet load" title="Load 10 earlier scans" aria-label="10 more, earlier scans" disabled={older || drill || !frames.length} onClick={() => void loadMore(10)}><Icon n="earlier" /><small>10 more</small></button><div className="strip" ref={strip} role="group" aria-label="Scans" style={{ maxWidth: frames.length * CELL }}>{frames.map((f, i) => { const { v, k } = barOf(f, cell, m), says = v > 0 ? METRICS[m][2](v, mi) : ''; return <button key={f.id} className={`${f.state}${f.live ? ' live' : ''}${deep && f.state === 'ready' && f.info?.partial && !f.live ? ' part' : ''}`} aria-current={i === index} title={f.state === 'failed' ? `${f.error} Click to try again.` : `${when(f.time)}${says && `. ${METRICS[m][0]} ${says}`}`} onClick={() => { set({ index: i, playing: false }); if (f.state === 'failed') retryFailed(f.id); }}><i style={{ height: `${k * 100}%` }} />{f.state === 'loading' && <u style={{ width: `${f.total ? (f.got / f.total) * 100 : 15}%` }} />}<span>{named(i, frames.length, room) && hm(f.time)}{says && room > 104 && <b>{says}</b>}</span></button>; })}</div>{mode === 'archive' && <button className="cr-btn quiet load" title="Load 10 later scans" aria-label="10 more, later scans" disabled={older || drill || !frames.length} onClick={() => void loadMore(10, 1)}><small>10 more</small><Icon n="later" /></button>}</div>
    <MenuButton id="play" n="adjust" text="Playback" label="Playback: speed, and what the bars show">{() => <Playback />}</MenuButton></footer>;
}
/** Finished animation. Saving is its own click, because browsers can block downloads that start by themselves. */
function Result() {
  const r = useApp((s) => s.result); useEffect(() => () => { if (r) URL.revokeObjectURL(r.url); }, [r]);
  if (!r) return null; return <ResultCard r={r} />;
}
function ResultCard({ r }: { r: NonNullable<ReturnType<typeof useApp.getState>['result']> }) {
  useReturnFocus();
  return <section className="cr-welcome result" aria-label="Animation ready"><header><h2>Animation ready</h2><IconButton n="close" label="Close" quiet onClick={() => set({ result: null })} /></header>{r.video ? <video src={r.url} controls loop muted playsInline autoPlay aria-label={r.frames === 1 ? 'Turning view of the storm' : `Radar loop of ${r.frames} scans`} /> : <img src={r.url} alt={r.frames === 1 ? 'Turning view of the storm' : `Radar loop of ${r.frames} scans`} />}<div><a className="cr-btn primary" href={r.url} download={r.name}>{r.video ? 'Save video' : 'Save GIF'}</a><span className="dim">{r.frames === 1 ? '1 scan' : `${r.frames} scans`}, {(r.bytes / 1e6).toFixed(1)} MB</span></div>{r.left && <p role="status">{r.left}</p>}</section>;
}
/** Offered only where the browser can do it, and not once the app is installed. */
function Install() {
  const how = useInstall((s) => s.how); if (!how) return null;
  return how === 'ask' ? <button className="cr-btn" onClick={() => void install()}>Install as an app</button> : <span className="dim" style={{ display: 'block', marginTop: 8 }}>To install it as an app, tap Share in Safari, then Add to Home Screen.</span>;
}
function Help() {
  const open = useApp((s) => s.help), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) ref.current?.showModal(); else ref.current?.close(); }, [open]);
  return <dialog ref={ref} onClose={() => set({ help: false })} onClick={(e) => e.target === ref.current && set({ help: false })} aria-label="Help"><div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>Map symbols</h2><IconButton n="close" label="Close" quiet onClick={() => set({ help: false })} /></div><p className="tiph" style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}><button className="cr-btn primary" onClick={() => set({ help: false, learn: true })}><Icon n="learn" />Learn to read radar</button><Install /></p><div className="symbols">{SYMBOLS.map(([i, a, b]) => <div key={a}>{i}<span>{a}{b && <small>{words(b)}</small>}</span></div>)}</div><p className="dim tiph">{words('Click any symbol on the map for details.')} Words with a dotted underline explain themselves. <button className="cr-term" onClick={() => set({ help: false, nws: true })}>Who makes this data, and why it is free</button></p><div className="shortcuts"><h2>Keyboard shortcuts</h2><div className="keys">{[['Previous or next scan', '← →'], ['Lower or higher tilt', '↓ ↑'], ['Play or pause', 'Space'], ['Newest scan', 'End'], ['Products 1 to 10', '1 – 0'], ['One, two or four maps', 'P'], ['Next map', 'N'], ['Move the map', 'Shift ← → ↑ ↓'], ['Zoom', '+ −'], ['Place a point, with the map focused', 'Enter'], ['Slice', 'X'], ['3D storm', 'V'], ['Sounding anywhere', 'E'], ['Measure', 'M'], ['Warnings', 'W'], ['Smoothing', 'S'], ['Cancel or deselect', 'Esc']].map(([a, b]) => <div key={a}>{a}<kbd className="cr-kbd">{b}</kbd></div>)}</div></div><p className="dim tiph">Radar4You version {VERSION}, built {BUILT} UTC</p></dialog>;
}
