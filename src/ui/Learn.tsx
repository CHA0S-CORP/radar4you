import { Fragment, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { beamHeight } from '../radar/geo';
import { stationById } from '../data/archive';
import { DEFAULTS, product, type Palette } from '../render/palettes';
import loops from '../learn/loops.json';
import { LESSONS, MAX_STARS, lessonSeconds, nextRank, rankOf, starKey, totalSeconds, type Mark, type Picture, type Quiz, type Step, type View } from '../learn/lessons';
import { maps } from '../maps';
import { open, useApp, writeHash, type LL } from '../state';
import { Icon, IconButton, Seg, Supercell } from './bits';
import { SYMBOLS } from './guide';
import { coarse, compact, words } from './mobile';
import { Drill } from './Drill';
import { MapQuiz, Stars } from './MapQuiz';
import { StormBadge, useLinked } from './StormPhoto';
import '../styles/learn.css';

const set = useApp.setState, app = useApp.getState, KEY = 'radar4you-learn', W = 1200, H = 800;
const pagesOf = (l: (typeof LESSONS)[number]) => l.steps.length + l.checks.length;
interface Saved { lesson: number; page: number; done: string[]; /** Best stars for each question. */ stars: Record<string, number>; streak: number; best: number }
const EMPTY: Saved = { lesson: 0, page: 0, done: [], stars: {}, streak: 0, best: 0 };
/** `#learn`, `#learn/hail` or `#learn/hail/3` opens the tutorial, a lesson, or a page of it. */
const linked = () => { const m = /^#learn(?:\/([a-z]+))?(?:\/(\d+))?$/.exec(location.hash), lesson = LESSONS.findIndex((l) => l.id === m?.[1]); return lesson < 0 ? null : { lesson, page: Math.max(0, Math.min(pagesOf(LESSONS[lesson]) - 1, +(m![2] ?? 1) - 1)) }; };
const load = (): Saved => {
  let v = EMPTY; const num = (x: unknown) => (Number.isFinite(x) ? Math.max(0, x as number) : 0);
  try { const q = JSON.parse(localStorage.getItem(KEY) ?? '{}'), named = LESSONS.findIndex((l) => l.id === q.id), lesson = named < 0 ? Math.min(LESSONS.length - 1, num(q.lesson) | 0) : named; v = { lesson, page: Math.min(pagesOf(LESSONS[lesson]) - 1, num(q.page) | 0), done: Array.isArray(q.done) ? q.done.filter((d: unknown) => LESSONS.some((l) => l.id === d)) : [], stars: Object.fromEntries(LESSONS.flatMap((l) => l.checks.map((_, i) => starKey(l, i))).flatMap((k) => (num(q.stars?.[k]) ? [[k, Math.min(3, num(q.stars[k]))]] : []))), streak: num(q.streak), best: num(q.best) }; } catch { /* nothing usable was saved */ }
  return { ...v, ...linked() };
};
const total = (s: Saved) => Object.values(s.stars).reduce((a, b) => a + b, 0);
const CORE = LESSONS.filter((l) => !l.extra).length;
const minutes = (sec: number) => { const m = Math.round(sec / 60); return m < 1 ? 'under 1 min' : `${m} min`; };

/* ---------- opening the real scan, and putting the person's own view back afterwards ---------- */
type Before = Pick<ReturnType<typeof app>, 'station' | 'mode' | 'until' | 'count' | 'panes' | 'layout' | 'active' | 'motion' | 'tab' | 'layers' | 'markers'> & { center?: [number, number]; zoom?: number };
let before: Before | null = null;
const jump = (c: LL, zoom: number) => { const go = () => maps[0]?.jumpTo({ center: [c[1], c[0]], zoom }); go(); setTimeout(go, 60); };
/** Remember the person's own view once, before the tutorial changes it. */
function keep() { const s = app(), m = maps[0];
  before ??= { station: s.station, mode: s.mode, until: s.until, count: s.count, panes: s.panes, layout: s.layout, active: s.active, motion: s.motion, tab: s.tab, layers: s.layers, markers: s.markers, center: m?.getCenter().toArray() as [number, number] | undefined, zoom: m?.getZoom() };
}
export function show(v: View, quiz?: Quiz, real = false) {
  const s = app();
  keep();
  // On narrow screens the side panel lies over the map
  set({ drill: real, lesson: quiz ? (quiz.full || (real && (!compact() || (quiz.count ?? 1) < 5)) ? 'full' : 'head') : 'view', layers: quiz ? { ...before!.layers, hazards: false, cells: false, tracks: false, reports: false, rings: false, placefiles: false, national: false, lightning: false, sites: false, crosshair: true, ...(real && { cells: true, tracks: true }), ...Object.fromEntries((quiz.symbols ?? []).map((k) => [k, true])) } : before!.layers, markers: quiz ? [] : before!.markers });
  set({ ...((real || innerWidth <= 1100) && { tab: null }), rail: false, layout: compact() || !quiz ? 1 : quiz.split ? 4 : real && quiz.products.length > 1 ? 2 : 1, active: 0, tool: 'pan', volume: null, section: null, measure: null, card: null, info: null, cursor: null, playing: false, motion: v.motion ? { ...v.motion, auto: false } : s.motion.auto ? s.motion : { ...before!.motion, auto: true }, panes: s.panes.map((p, i) => (i && !quiz?.split && !real ? p : { product: i ? quiz!.products[i] ?? p.product : v.product, el: v.el ?? 0.5, /* The first low sweep is there before the rest, and the answers were measured on it */ pass: real ? 0 : -1 })) });
  if (s.station !== v.station || s.mode !== 'archive' || s.until !== v.until || !s.frames.length || s.count !== (quiz ? quiz.count ?? 1 : 4) || /* Only the lowest tilt was loaded, and the rest is needed now */ (s.lesson === 'head' && (!quiz || quiz.full))) void open({ mode: 'archive', station: v.station, until: v.until, count: quiz ? quiz.count ?? 1 : 4, later: (real && quiz?.future) || 0 }); else if (!quiz) set({ index: s.frames.length - 1 });
  if (v.volume) set({ volume: v.volume });
  const fly = real && s.drill; // from one question to the next, so it is clear where the map went
  requestAnimationFrame(() => { const c = maps[0]?.getContainer(); const w = (c?.clientWidth ?? W) / W, h = ((c?.clientHeight ?? H) / H) * 1.15, zoom = v.z + Math.log2(Math.max(0.3, Math.min(real && quiz!.products.length > 1 ? w * 1.6 : w, h))); if (fly) setTimeout(() => maps[0]?.easeTo({ center: [v.c[1], v.c[0]], zoom, duration: calm() ? 0 : 700 }), 80); else jump(v.c, zoom); });
}
function restore() {
  if (!before) { if (!app().frames.length) void open({ mode: 'live' }); return; } const b = before; before = null;
  set({ panes: b.panes, layout: b.layout, active: b.active, motion: b.motion, tab: b.tab, rail: false, layers: b.layers, markers: b.markers, playing: false });
  void open({ station: b.station, mode: b.mode, until: b.until, count: b.count });
  if (b.center) jump([b.center[1], b.center[0]], b.zoom ?? 7);
  set({ lesson: null, later: 0, drill: false });
}

/* ---------- pictures ---------- */
const my = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
/** Where a latitude and longitude fall in a picture, in percent. */
const project = (v: View, [lat, lon]: LL): [number, number] => { const s = 512 * 2 ** v.z; return [50 + (((lon - v.c[1]) / 360) * s * 100) / W, 50 + ((my(lat) - my(v.c[0])) * s * 100) / H]; };
const inside = ([x, y]: [number, number]) => x > 2 && x < 98 && y > 2 && y < 97;
const css = (p: Palette) => { const [a, b] = [p.stops[0].v, p.stops[p.stops.length - 1].v], c = (x: number[]) => `rgb(${x.slice(0, 3).join(' ')} / ${Math.max(0.43, (x[3] ?? 255) / 255)})`; return `linear-gradient(90deg, ${p.stops.flatMap((s, i) => { const at = ((s.v - a) / (b - a)) * 100, n = p.stops[i + 1]; return [`${c(s.c)} ${at}%`, ...(s.to && n ? [`${c(s.to)} ${((n.v - a) / (b - a)) * 100}%`] : [])]; }).join(', ')})`; };
const ENDS: Partial<Record<string, [string, string]>> = { VELD: ['Toward', 'Away'], SRV: ['Toward', 'Away'], VEL: ['Toward', 'Away'], ROT: ['Clockwise', 'Counterclockwise'], RHO: ['Jumbled', 'Alike'], ZDR: ['Tall', 'Flat'], SW: ['Smooth', 'Messy'] };
function Scale({ v }: { v: View }) {
  const p = DEFAULTS[v.product], lo = p.stops[0].v, hi = p.stops[p.stops.length - 1].v, e = ENDS[v.product] ?? ['Low', 'High'], n = (x: number) => String(+x.toFixed(2)).replace('-', '−');
  return <div className="lr-scale"><b>{product(v.product).name}</b><span>{e[0]} {n(lo)}</span><i style={{ background: css(p) }} /><span>{n(hi)}{p.units && (p.units === '%' ? '%' : ` ${p.units}`)} {e[1]}</span></div>;
}
const pos = (x: number, y: number): CSSProperties => ({ left: `${x}%`, top: `${y}%` });
const Ring = ({ m }: { m: Mark }) => { const o = { left: [-m.r, 0], right: [m.r, 0], top: [0, -m.r * 1.5], bottom: [0, m.r * 1.5] }[m.side]; return <span className={`lr-tag ${m.side}`} style={pos(m.x + o[0], m.y + o[1])}>{m.label}</span>; };
const LOOPS = loops as Record<string, number[]>, calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A short loop of real scans that ends on the one being explained. It rests there, and only then are the labels shown. */
function Shot({ pic }: { pic: Picture }) {
  const v = pic.view, st = v && stationById(v.station), site = v && st && project(v, [st.lat, st.lon]), ring = v && pic.area?.ring.map((q) => project(v, q));
  const times = LOOPS[pic.src] ?? [], last = Math.max(0, times.length - 1), src = (i: number) => `${import.meta.env.BASE_URL}learn/${pic.src}${i === last ? '' : `-${last - i}`}.webp`;
  const photo = useLinked(pic.src, src(last));
  // `want` asks for the other pictures of the loop. Until they are here, the last one stays on screen.
  const [at, setK] = useState(calm() ? last : 0), [on, setOn] = useState(!calm() && last > 0), [want, setWant] = useState(on), [ready, setReady] = useState(false), [bad, setBad] = useState(false), k = ready ? at : last;
  useEffect(() => { if (!want || ready || !last) return; let live = true; setBad(false); void Promise.all(times.map((_, i) => { const m = new Image(); m.src = src(i); return m.decode(); })).then(() => { if (live) setReady(true); }, () => { if (live) { setOn(false); setWant(false); setK(last); setBad(true); } }); return () => { live = false; }; }, [want]);
  // Twice by itself and once for each press, then it rests on the scan with the labels, so they can be read in peace
  const runs = useRef(calm() ? 1 : 2);
  useEffect(() => { if (!on || !ready) return; if (at === last && --runs.current < 1) return setOn(false); const t = setTimeout(() => setK(at === last ? 0 : at + 1), at === last ? 3600 : at ? 420 : 700); return () => clearTimeout(t); }, [on, ready, at]);
  const rest = k === last, ago = last ? Math.round((times[last] - times[k]) / 60000) : 0, play = (from: number) => { runs.current = 1; setK(from); setWant(true); setOn(true); };
  return <figure className="lr-shot">
    <div className={`lr-pic${pic.credit ? ' photo' : ''}${rest ? '' : ' moving'}`}>
      {ready ? times.map((_, i) => <img key={i} src={src(i)} alt={i === last ? pic.alt : ''} style={{ visibility: i === k ? 'visible' : 'hidden' }} draggable={false} />) : <img {...photo} width={pic.credit ? 800 : 1080} height={pic.credit ? 600 : 720} alt={pic.alt} draggable={false} />}
      <svg viewBox="0 0 150 100" aria-hidden="true">
        {ring && <g className="area"><path d={`M${ring.map(([x, y]) => `${x * 1.5} ${y}`).join('L')}Z`} /><path d={`M${ring.map(([x, y]) => `${x * 1.5} ${y}`).join('L')}Z`} /></g>}
        {pic.marks?.map((m) => <g key={m.label}><circle cx={m.x * 1.5} cy={m.y} r={m.r * 1.5} /><circle cx={m.x * 1.5} cy={m.y} r={m.r * 1.5} /></g>)}
      </svg>
      {v && pic.places?.map(([n, q]) => { const p = project(v, q); return inside(p) && <span key={n} className="lr-place" style={pos(...p)}>{n}</span>; })}
      {site && inside(site) && <span className="lr-place site" style={pos(...site)}>Radar</span>}
      {pic.marks?.map((m) => <Ring key={m.label} m={m} />)}
      {ring && <span className="lr-tag right" style={pos(Math.max(...ring.map((q) => q[0])), ring[2][1])}>{pic.area!.label}</span>}
    </div>
    {last > 0 && <div className="lr-reel" role="group" aria-label="Loop">
      <IconButton n={on ? 'pause' : 'play'} label={on ? 'Pause' : 'Play'} onClick={() => { if (!on) return play(rest ? 0 : k); setOn(false); if (!ready) setK(last); }} />
      <button className="cr-btn" onClick={() => play(0)}><Icon n="replay" />Replay</button>
      <input className="cr-range" type="range" min={0} max={last} value={k} aria-label="Move through the loop" aria-valuetext={rest ? 'The scan explained here' : `${ago} min before`} onChange={(e) => { setOn(false); setWant(true); setK(+e.target.value); }} />
      <span>{rest ? 'Now' : `${ago} min before`}</span>
    </div>}
    {bad && <p className="lr-bad" role="status">The other pictures of this loop did not load. Press Replay to try again.</p>}
    <figcaption>{v && <Scale v={v} />}<div className="st-row"><span>{pic.when}{pic.credit && <>. {pic.from ? <a href={pic.from} target="_blank" rel="noreferrer">{pic.credit}</a> : pic.credit}</>}</span><StormBadge view={v} /></div></figcaption>
  </figure>;
}

/** The lowest beam and the curving ground, to scale apart from stretched height. */
function Beam() {
  const [mi, setMi] = useState(30), X = (m: number) => 26 + m * 3.65, Y = (km: number) => 232 - km * 27, h = (m: number, el: number) => beamHeight(m * 1.609, el), at = h(mi, 0.5), ft = Math.round((at * 3280.84) / 100) * 100, wide = Math.round((mi * 5280 * Math.tan(Math.PI / 180)) / 100) * 100;
  // Drawn over flat ground, so the beam bends up by exactly as much as Earth falls away
  const line = (el: number, back = false) => { const p = Array.from({ length: 32 }, (_, i) => `${X(i * 5).toFixed(1)} ${Y(h(i * 5, el)).toFixed(1)}`); return (back ? p.reverse() : p).join('L'); };
  const ray = `M${Array.from({ length: 13 }, (_, i) => `${X((mi * i) / 12).toFixed(1)} ${Y(h((mi * i) / 12, 0.5)).toFixed(1)}`).join('L')}`;
  return <figure className="lr-shot"><div className="lr-beam">
    <svg viewBox="0 0 600 262" role="img" aria-label={`Side view of the lowest radar beam. At ${mi} miles the middle of the beam is about ${ft.toLocaleString('en-US')} feet up.`}>
      <path d={`M${line(0)}L${line(1, true)}Z`} fill="var(--ember)" opacity=".2" /><path d={`M${line(0.5)}`} fill="none" stroke="var(--ember)" strokeWidth="2" />
      <path d="M0 232H600V262H0z" fill="var(--raised)" /><path d="M20 232v-9h12v9z" fill="var(--edge)" /><circle cx="26" cy="219" r="7" fill="var(--cloud)" />
      {[50, 100, 150].map((m) => <text key={m} x={X(m)} y="252" textAnchor="middle">{m} mi</text>)}<text x="26" y="252" textAnchor="middle">Radar</text>
      <rect x={X(mi) - 13} y={Y(7.9)} width="26" height={232 - Y(7.9)} fill="var(--hail)" opacity=".14" />
      <path d={`M${X(mi)} 232V${Y(at)}`} stroke="var(--cloud)" strokeWidth="2" strokeDasharray="4 4" /><circle cx={X(mi)} cy={Y(at)} r="5" fill="var(--cloud)" stroke="var(--night)" strokeWidth="2" />
      <g className="lr-pulse" key={mi}><circle r="5" fill="var(--ember)"><animateMotion dur="3s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;0.5;1" calcMode="linear" path={ray} /><animate attributeName="opacity" dur="3s" repeatCount="indefinite" values="1;1;0;0" keyTimes="0;0.5;0.51;1" /></circle><circle r="3.5" fill="var(--cloud)"><animateMotion dur="3s" repeatCount="indefinite" keyPoints="1;1;0" keyTimes="0;0.5;1" calcMode="linear" path={ray} /><animate attributeName="opacity" dur="3s" repeatCount="indefinite" values="0;0;1;1" keyTimes="0;0.49;0.5;1" /></circle></g>
    </svg>
    <p aria-live="polite">At <b>{mi} miles</b>, the middle of the beam is about <b>{ft.toLocaleString('en-US')} feet</b> up and the beam is about {wide.toLocaleString('en-US')} feet wide.</p>
    <label>Distance from the radar<input className="cr-range" type="range" min={10} max={150} step={5} value={mi} onChange={(e) => setMi(+e.target.value)} aria-valuetext={`${mi} miles`} /></label>
  </div><figcaption><span>Drawing. Height is stretched so you can see it.</span></figcaption></figure>;
}

/* ---------- moving drawings ---------- */
type Bit = 'rain' | 'hail' | 'flake' | 'wood' | 'leaf';
const MIXES: { name: string; score: string; bits: Bit[]; say: string }[] = [
  { name: 'Rain', score: '0.99', bits: ['rain'], say: 'All raindrops. They match, so the score is almost perfect. The map is dark red.' },
  { name: 'Rain and hail', score: '0.93', bits: ['rain', 'rain', 'hail'], say: 'Two kinds of things. The score drops a little, to orange or yellow. Very big hail drops it more.' },
  { name: 'Melting snow', score: '0.90', bits: ['flake', 'rain', 'flake'], say: 'Flakes, slush and drops together. Yellow or green, often in a ring around the radar.' },
  { name: 'Debris', score: '0.60', bits: ['wood', 'leaf', 'rain', 'wood', 'leaf'], say: 'Boards, leaves, dirt and rain, every size and shape. The score crashes, and the map turns blue.' }];
const Piece = ({ b }: { b: Bit }) => b === 'rain' ? <ellipse rx="7" ry="5.5" fill="var(--hail)" /> : b === 'hail' ? <circle r="11" fill="var(--cloud)" /> : b === 'flake' ? <path d="M-9 0H9M-4.500-7.800l9 15.600M4.500-7.800l-9 15.600" stroke="var(--cloud)" strokeWidth="2.500" strokeLinecap="round" /> : b === 'wood' ? <rect x="-19" y="-4" width="38" height="8" rx="1" fill="var(--severe)" /> : <path d="M-10 0Q0-10 10 0Q0 10-10 0Z" fill="var(--flood)" />;
/** What a correlation score means: how alike are the things in one spot? */
function Mix() {
  const [i, setI] = useState(0), m = MIXES[i];
  return <figure className="lr-shot"><div className="lr-beam lr-mix"><Seg label="What is in the air" value={i} options={MIXES.map((x, k) => [k, x.name] as [number, string])} onChange={setI} />
    <svg viewBox="0 0 600 230" role="img" aria-label={`${m.name}. Sameness score ${m.score}.`} key={i}>{Array.from({ length: 34 }, (_, k) => <g key={k} transform={`translate(${(k * 97 + 31) % 590} 0)`}><g className={`fall ${m.bits[k % m.bits.length]}`} style={{ animationDelay: `${-((k * 0.61803) % 1) * 4}s`, animationDuration: `${3 + (k % 4) * 0.4}s`, translate: `0 ${(k * 53) % 225}px` }}><Piece b={m.bits[k % m.bits.length]} /></g></g>)}</svg>
    <div className="lr-score"><span>Sameness</span><i style={{ background: css(DEFAULTS.RHO) }}><u style={{ left: `${Math.max(2, Math.min(98, ((+m.score - DEFAULTS.RHO.stops[0].v) / (DEFAULTS.RHO.stops[DEFAULTS.RHO.stops.length - 1].v - DEFAULTS.RHO.stops[0].v)) * 100))}%` }} /></i><b>{m.score}</b></div>
    <p aria-live="polite">{m.say}</p></div><figcaption><span>Drawing. Scores are typical, not exact.</span></figcaption></figure>;
}
/** Flat drops and round hail, with the reading each one gives. */
function Shape() {
  const [mm, setMm] = useState(5), drop = mm <= 6, flat = drop ? 1 - 0.062 * Math.max(0, mm - 1) : 1, db = drop ? [0.1, 0.6, 1.300, 2.200, 3.100, 3.900][Math.round(mm) - 1] : 0, R = drop ? 22 + mm * 7 : 74;
  return <figure className="lr-shot"><div className="lr-beam"><svg viewBox="0 0 600 230" role="img" aria-label={drop ? `A raindrop ${mm} millimeters wide. Flatness ${db} decibels.` : 'A tumbling hailstone. Flatness near 0.'}>
    <g transform="translate(200 115)">{drop ? <g className="wobble"><path d={`M${-R} ${R * flat * 0.25}C${-R} ${-R * flat * 1.050} ${R} ${-R * flat * 1.050} ${R} ${R * flat * 0.25}C${R} ${R * flat * 0.8} ${-R} ${R * flat * 0.8} ${-R} ${R * flat * 0.25}Z`} fill="var(--hail)" /></g> : <g className="tumble"><path d="M-70-14C-62-58-26-76 8-73 50-70 74-38 73 2 72 44 40 74 0 73-44 72-76 34-70-14Z" fill="var(--cloud)" /><path d="M-40-10C-34-34-14-44 6-42 30-38 42-20 41 2 38 26 20 42-2 41-26 38-44 18-40-10Z" fill="none" stroke="var(--mist)" strokeWidth="5" /></g>}</g>
    <text x="345" y="92" className="big">{drop ? (mm < 2.500 ? 'Small drop' : 'Big drop') : 'Hailstone'}</text><text x="345" y="124" className="mid">{drop ? (mm < 2.500 ? 'Nearly round' : 'Wide and flat') : 'Tumbling, so round on average'}</text><text x="345" y="154" className="mid">{`Reads about ${db} dB`}</text></svg>
    <div className="lr-score"><span>Flatness</span><i style={{ background: css(DEFAULTS.ZDR) }}><u style={{ left: `${((db - DEFAULTS.ZDR.stops[0].v) / (DEFAULTS.ZDR.stops[DEFAULTS.ZDR.stops.length - 1].v - DEFAULTS.ZDR.stops[0].v)) * 100}%` }} /></i><b>{db}</b></div>
    <label>Size, from small drop to hailstone<input className="cr-range" type="range" min={1} max={7} step={1} value={mm} onChange={(e) => setMm(+e.target.value)} aria-valuetext={drop ? `Raindrop, ${mm} millimeters` : 'Hailstone'} /></label></div><figcaption><span>Drawing. Drops are shown much larger than life.</span></figcaption></figure>;
}
const Symbols = () => <figure className="lr-shot"><div className="lr-symbols">{SYMBOLS.map(([i, a, b]) => <div key={a}>{i}<span>{a}{b && <small>{words(b)}</small>}</span></div>)}</div></figure>;
const DRAW = { beam: Beam, mix: Mix, shape: Shape, symbols: Symbols };

/** A storm on a turntable. It turns by itself until someone takes hold of it. */
function Turn({ pic }: { pic: Picture }) {
  const n = pic.turn!, [k, setK] = useState(0), [spin, setSpin] = useState(false), [ready, setReady] = useState(false), grab = useRef<{ x: number; k: number } | null>(null), src = (i: number) => `${import.meta.env.BASE_URL}learn/${pic.src}-${i}.webp`;
  useEffect(() => { let live = true; void Promise.all(Array.from({ length: n }, (_, i) => { const m = new Image(); m.src = src(i); return m.decode(); })).then(() => { if (live) { setReady(true); setSpin(!calm()); } }, () => {}); return () => { live = false; }; }, []);
  useEffect(() => { if (!spin) return; const t = setInterval(() => setK((v) => (v + 1) % n), 170); return () => clearInterval(t); }, [spin]);
  return <figure className="lr-shot"><div className="lr-pic lr-turn" onPointerDown={(e) => { if (!ready || (e.target as HTMLElement).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); setSpin(false); grab.current = { x: e.clientX, k }; }} onPointerMove={(e) => { const g = grab.current; if (g) setK((((g.k - Math.round((e.clientX - g.x) / (e.currentTarget.clientWidth / n))) % n) + n) % n); }} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
    {ready ? Array.from({ length: n }, (_, i) => <img key={i} src={src(i)} alt={i ? '' : pic.alt} style={{ visibility: i === k ? 'visible' : 'hidden' }} draggable={false} />) : <img src={src(0)} width={1080} height={720} alt={pic.alt} draggable={false} />}
    <button className="lr-play" disabled={!ready} aria-label={spin ? 'Stop turning' : 'Turn the storm'} onClick={() => setSpin(!spin)}><Icon n={spin ? 'pause' : 'play'} /><span>{spin ? 'Turning' : 'Turn'}</span></button></div>
    <label className="lr-dial">Turn the storm<input className="cr-range" type="range" min={0} max={n - 1} value={k} onChange={(e) => { setSpin(false); setK(+e.target.value); }} aria-valuetext={`${Math.round((k / n) * 360)} degrees`} /></label>
    <figcaption><div className="st-row"><span>{pic.when}</span><StormBadge view={pic.view} /></div></figcaption></figure>;
}

const Live = ({ pic, go }: { pic?: Picture; go: (p: Picture) => void }) => (pic?.view ? <button className="cr-btn lr-live" onClick={() => go(pic)}><Icon n="play" />See it live in the app</button> : null);

/** Jobs in the live app, one at a time. Each is checked against how things stood when it came up. */
type App = ReturnType<typeof app>;
const JOBS: [ask: string, done: (s: App, was: App, ms: number) => boolean, /** Where to find it on a phone. */ phone?: string][] = [
  ['Open another radar. Click the radar name at the top left.', (s, was) => s.station !== was.station],
  ['Press play and watch the rain move.', (s) => s.playing],
  ['Pick Storm-relative in the list of products.', (s) => s.panes[s.active].product === 'SRV', 'Open Products and pick Storm-relative.'],
  ['Go up one tilt, to see higher into the storm.', (s, was) => s.panes[s.active].el - was.panes[was.active].el > 0.2, 'In Products, press the up arrow beside the tilt, to see higher into the storm.'],
  ['Go back to Reflectivity. Point at a color and read the number at the top right.', (s, was, ms) => s.panes[s.active].product === 'REF' && !!s.cursor && s.cursor !== was.cursor && ms > 2500, 'Go back to Reflectivity and close Products. Tap a color on the map and read the number at the top right.'],
];
function Jobs({ done }: { done: () => void }) {
  const [n, setN] = useState(0), all = n >= JOBS.length;
  useEffect(() => { if (all) return done(); const was = app(), t0 = Date.now(), f = () => { if (JOBS[n][1](app(), was, Date.now() - t0)) setN(n + 1); }, off = useApp.subscribe(f), t = setInterval(f, 500); return () => { off(); clearInterval(t); }; }, [n]);
  return <p aria-live="polite"><b>{all ? 'All five done' : `Job ${n + 1} of ${JOBS.length}`}<span className="lr-ticks" aria-hidden="true">{JOBS.map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span></b>{all ? 'You can find your way around. Go back to the lesson, or stay and explore.' : (compact() && JOBS[n][2]) || words(JOBS[n][0])}</p>;
}
/** The person's own radar, live, for the jobs. */
function tryOut() {
  keep(); const b = before!; set({ lesson: 'view', ...(innerWidth <= 1100 && { tab: null }), rail: false, layout: 1, active: 0, tool: 'pan', volume: null, section: null, measure: null, card: null, info: null, playing: false, motion: { ...b.motion, auto: true }, layers: b.layers, markers: b.markers, panes: app().panes.map((x, i) => (i ? x : { product: 'REF', el: 0.5, pass: -1 })) });
  const s = app(); if (s.mode !== 'live' || s.station !== b.station || !s.frames.length) void open({ mode: 'live', station: b.station, count: 6 });
  if (b.mode !== 'live' || !b.center) { const r = stationById(b.station); if (r) jump([r.lat, r.lon], 7); } else jump([b.center[1], b.center[0]], b.zoom ?? 7);
}
function LiveNote() { const f = useApp((s) => s.frames[s.index]); return f && !f.full && f.state === 'ready' ? <span className="lr-late"><Supercell />A newer sweep is loading, so the storm may move a little.</span> : null; }

function StepPage({ step, go, start }: { step: Step; go: (p: Picture) => void; start: () => void }) {
  const [tab, setTab] = useState(0), t = step.tabs?.[tab], pic = t?.pic ?? step.pic, D = step.draw && DRAW[step.draw];
  return <><div className="lr-look">{D ? <D /> : pic?.turn ? <Turn key={pic.src} pic={pic} /> : pic ? <Shot key={pic.src} pic={pic} /> : null}</div>
    <div className={`lr-text${pic || step.draw ? '' : ' alone'}`}><h2 tabIndex={-1}>{step.title}</h2>
      {step.text && <p>{words(step.text)}</p>}
      {step.tabs && <div className="lr-tabs"><Seg label="Picture" value={tab} options={step.tabs.map((x, i) => [i, x.name] as [number, string])} onChange={setTab} /><p aria-live="polite">{t!.note}</p></div>}
      {step.list && <ul>{step.list.map((x) => <li key={x}>{x}</li>)}</ul>}
      <dl>{step.looks && <div><dt>What it looks like</dt><dd>{step.looks}</dd></div>}{step.means && <div><dt>What it means</dt><dd>{step.means}</dd></div>}{step.fools && <div><dt>What fools people</dt><dd>{step.fools}</dd></div>}</dl>
      {step.links && <><ul className="lr-links">{step.links.map(([href, name, what]) => <li key={href}><a href={href} target="_blank" rel="noreferrer">{name}</a><small>{words(what)}</small></li>)}</ul><p className="dim">These sites belong to the National Weather Service and NOAA. Radar4You is not part of them.</p><button className="cr-btn lr-live" onClick={() => set({ nws: true })}>Where this radar data comes from</button></>}
      {step.tasks && <><ol className="lr-jobs">{JOBS.map(([t, , p]) => <li key={t}>{(compact() && p) || words(t)}</li>)}</ol><button className="cr-btn primary lr-live" onClick={start}><Icon n="play" />Start on the live map</button></>}
      <Live pic={pic} go={go} />
    </div></>;
}

export default function Learn() {
  const [at, setAt] = useState(load), [shown, setLive] = useState<Picture | 'jobs' | null>(null), [list, setList] = useState(false), [end, setEnd] = useState(false), [copied, setCopied] = useState(''), ref = useRef<HTMLDialogElement>(null), scroll = useRef<HTMLDivElement>(null);
  const live = shown === 'jobs' ? null : shown, jobs = shown === 'jobs';
  const L = LESSONS[at.lesson], q = at.page - L.steps.length, check = L.checks[q], pages = pagesOf(L), sum = total(at), rank = rankOf(sum), onMap = !!check && !end && !shown;
  const left = LESSONS.reduce((n, l, i) => n + (at.done.includes(l.id) || (l.extra && i !== at.lesson) ? 0 : lessonSeconds(l) * (i === at.lesson ? 1 - at.page / pages : 1)), 0);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...at, id: LESSONS[at.lesson].id })); } catch { /* storage unavailable */ } }, [at]);
  // The address always names the page being read, so it can be shared as it is
  const link = `#learn/${L.id}${at.page ? `/${at.page + 1}` : ''}`;
  // On a phone the Back button or an edge swipe is easy to hit, so every page is a step in the history there
  const steps = coarse() || compact(), begun = useRef(false);
  useEffect(() => { const more = begun.current; begun.current = true; if (location.hash === link) return; if (steps && (more || !/^#learn\b/.test(location.hash))) history.pushState(null, '', link); else history.replaceState(null, '', link); }, [link]);
  useEffect(() => { const f = () => {
    const to = linked(); if (to) { setLive(null); setEnd(false); setAt((s) => ({ ...s, ...to })); } else if (app().learn && !/^#learn\b/.test(location.hash)) { const h = location.hash; leave(); if (location.hash !== h) { history.replaceState(null, '', h); dispatchEvent(new Event('hashchange')); } }
  }; addEventListener('popstate', f); addEventListener('hashchange', f); return () => { removeEventListener('popstate', f); removeEventListener('hashchange', f); }; }, []);
  const away = () => { if (steps) history.pushState(null, '', link); }, home = () => { if (steps) history.back(); else setLive(null); };
  // The dialog is modal while reading. Questions use the real map, so there the page steps aside.
  useEffect(() => { const d = ref.current; if (!shown && !onMap && d && !d.open) { d.showModal(); d.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); } }, [shown, onMap]);
  const first = useRef(true);
  useEffect(() => { if (shown || onMap) return; scroll.current?.scrollTo(0, 0); if (first.current) { first.current = false; return; } scroll.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); }, [at.lesson, at.page, end, shown, onMap]);
  const go = (lesson: number, page = 0) => { setEnd(false); setList(false); setAt((s) => ({ ...s, lesson, page })); };
  const next = () => { if (end) return; if (at.page < pages - 1) return go(at.lesson, at.page + 1); const done = at.done.includes(L.id) ? at.done : [...at.done, L.id]; if (at.lesson < LESSONS.length - 1 && !L.drill) { setList(false); setAt({ ...at, done, lesson: at.lesson + 1, page: 0 }); } else { setAt({ ...at, done }); setEnd(true); } };
  const back = () => { if (end) setEnd(false); else if (at.page) go(at.lesson, at.page - 1); else if (at.lesson) go(at.lesson - 1, pagesOf(LESSONS[at.lesson - 1]) - 1); };
  const leave = () => { restore(); set({ learn: false }); writeHash(); };
  const see = (p: Picture) => { ref.current?.close(); away(); setLive(p); show(p.view!); };
  const won = (stars: number, clean: boolean) => setAt((s) => { const k = starKey(L, q), streak = clean ? s.streak + 1 : 0; return { ...s, stars: { ...s.stars, [k]: Math.max(s.stars[k] ?? 0, stars) }, streak, best: Math.max(s.best, streak) }; });
  const copy = async (what: string, text: string) => { let ok = true; try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement('textarea'); t.value = text; (ref.current ?? document.body).append(t); t.select(); ok = document.execCommand('copy'); t.remove(); } setCopied(ok ? what : 'failed'); setTimeout(() => setCopied(''), 2500); };
  const base = `${location.origin}${location.pathname}`;
  const keys = (e: KeyboardEvent) => { if ((e.target as HTMLElement).tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey || onMap) return; const seg = (e.target as HTMLElement).closest('.cr-seg'); if (seg && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); const all = [...seg.querySelectorAll('button')], b = all[all.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowRight' ? 1 : -1)]; b?.focus(); b?.click(); return; } if (e.key === 'ArrowRight') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); } };
  if (shown) return <div className="lr-return" role="region" aria-label="Tutorial"><button className="cr-btn primary" autoFocus onClick={home}><Icon n="back" />Back to lesson</button>{jobs ? <Jobs done={() => setAt((s) => (s.done.includes(L.id) ? s : { ...s, done: [...s.done, L.id] }))} /> : <p><b>{live!.view && product(live!.view.product).name}</b>{live!.look}<LiveNote /></p>}<IconButton n="close" label="End the tutorial and stay here" quiet onClick={() => { if (before) set({ motion: { ...app().motion, auto: before.motion.auto }, count: before.count }); before = null; set({ learn: false, lesson: null }); writeHash(); }} /></div>;
  const head = <><header><button className="cr-btn lr-menu" aria-label="Lessons" aria-expanded={list} aria-controls="lr-list" onClick={() => setList(!list)}><Icon n="list" /><span>Lessons</span></button>
      <div className="lr-where"><b>{end ? 'All done' : L.title}</b><span>{end ? `${LESSONS.length} lessons` : L.extra ? `Going further, about ${minutes(lessonSeconds(L))}` : `Lesson ${at.lesson + 1} of ${CORE}`}{!end && !L.extra && <i>, {left < 1 ? 'finished' : left < 30 ? 'under 1 min left' : `about ${minutes(left)} left`}</i>}</span></div>
      {at.streak > 1 && <span className="lr-streak" title="Right on the first try, in a row">{at.streak} in a row</span>}
      <span className="lr-sum" title={`${rank}, ${sum} of ${MAX_STARS} stars`} aria-label={`${sum} of ${MAX_STARS} stars. Rank: ${rank}.`}><Stars n={1} of={1} /><b>{sum}</b><span>{rank}</span></span>
      <button className="cr-btn lr-copy" title="Copy a link to this page" aria-label="Copy a link to this page" onClick={() => void copy('link', base + link)}><Icon n={copied === 'link' ? 'check' : 'link'} /><span aria-live="polite">{copied === 'link' ? 'Copied' : copied === 'failed' ? 'Copy the address instead' : 'Link'}</span></button>
      <IconButton n="close" label="Close the tutorial. Your place is saved." quiet onClick={leave} /></header>
    <div className="lr-bar" role="progressbar" aria-label="Tutorial progress" aria-valuemin={0} aria-valuemax={LESSONS.length} aria-valuenow={at.done.length}>{LESSONS.map((l, i) => <i key={l.id} className={at.done.includes(l.id) ? 'done' : ''}>{i === at.lesson && !end && !at.done.includes(l.id) && <u style={{ width: `${(at.page / pages) * 100}%` }} />}</i>)}</div></>;
  const nav = <nav id="lr-list" className={list ? 'open' : ''} aria-label="Lessons">{LESSONS.map((l, i) => <Fragment key={l.id}>{i === CORE && <h3>Going further</h3>}<button className="row" aria-current={i === at.lesson && !end ? 'step' : undefined} onClick={() => go(i)}><span>{l.title}<small>{minutes(lessonSeconds(l))}{at.done.includes(l.id) && ', done'}</small></span>{l.checks.length > 0 && <Stars n={l.checks.reduce((n, _, k) => n + (at.stars[starKey(l, k)] ?? 0), 0)} of={l.checks.length * 3} />}</button></Fragment>)}<p className="dim">About {Math.ceil(totalSeconds() / 60)} minutes for the main lessons. The rest is extra.</p></nav>;
  const skip = !!check && at.stars[starKey(L, q)] === undefined;
  const foot = <footer><button className="cr-btn" disabled={!end && !at.lesson && !at.page} onClick={back}>Back</button><span aria-live="polite">{end ? '' : `Page ${at.page + 1} of ${pages}`}</span>{!end && <button className="cr-btn primary" onClick={next}>{at.page < pages - 1 ? (at.page === L.steps.length - 1 ? (L.drill ? 'Start' : 'Try it on the map') : skip ? 'Skip' : 'Next') : skip ? 'Skip' : at.lesson < LESSONS.length - 1 ? 'Next lesson' : 'Finish'}</button>}</footer>;
  if (onMap && L.drill) return <Drill key={q} check={check} title={`${L.title}, ${q + 1} of ${L.checks.length}`} best={at.stars[starKey(L, q)]} sum={sum} streak={at.streak} last={q === L.checks.length - 1} show={show} won={won} next={next} back={back} leave={leave} />;
  if (onMap) return <div className="lr lr-map" role="region" aria-label="Tutorial question"><div className="lr-top">{head}</div>{nav}<MapQuiz key={starKey(L, q)} check={check} best={at.stars[starKey(L, q)]} sum={sum} streak={at.streak} show={show} won={won} />{foot}</div>;
  return <dialog ref={ref} className="lr" aria-label="Learn to read radar" onKeyDown={keys} onCancel={(e) => { e.preventDefault(); if (list) setList(false); else leave(); }}>
    <div className="lr-top">{head}</div>
    <div className="lr-main">{nav}
      <div className="lr-page" ref={scroll} key={end ? 'end' : `${L.id}${at.page}`}>
        {end ? <div className="lr-text alone lr-end"><Stars n={Math.round((sum / MAX_STARS) * 3)} of={3} /><h2 tabIndex={-1}>{rank}</h2><p>You earned {sum} of {MAX_STARS} stars. Your best streak was {at.best} right on the first try.{nextRank(sum) && ` ${nextRank(sum)![0] - sum} more stars make you a ${nextRank(sum)![1].toLowerCase()}. Replay any question to raise your score.`}</p><p>Next time storms are near, run the routine: shape, spin, strength, debris. Check the clock and the distance every time.</p><p>Radar never replaces an official warning. When one covers you, take shelter first.</p><div className="lr-options">{L.id === 'practice' && <button className="cr-btn primary" onClick={() => go(LESSONS.findIndex((l) => l.id === 'advanced'))}>Try the advanced practice storm</button>}<button className={`cr-btn${L.id === 'practice' ? '' : ' primary'}`} onClick={leave}>Open the live map</button><button className="cr-btn" onClick={() => void copy('score', `I earned ${sum} of ${MAX_STARS} stars reading real storms on Radar4You. Rank: ${rank}. Try it: ${base}#learn`)}>{copied === 'score' ? 'Copied' : 'Copy my score to share'}</button><button className="cr-btn" onClick={() => { const i = LESSONS.findIndex((l) => l.id === 'try'); go(i, LESSONS[i].steps.length - 1); }}>Spotter training and NWS data</button><button className="cr-btn" onClick={() => go(0)}>Start again</button></div><p className="dim">Sources and picture credits are in <a href={`${import.meta.env.BASE_URL}learn/CREDITS.md`} target="_blank" rel="noreferrer">the credits file</a>.</p></div>
          : <StepPage step={L.steps[Math.min(at.page, L.steps.length - 1)]} go={see} start={() => { ref.current?.close(); away(); setLive('jobs'); tryOut(); }} />}
      </div>
    </div>
    {foot}
  </dialog>;
}
