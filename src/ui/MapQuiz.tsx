import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import { beamHeight, slantRange, rangeAz } from '../radar/geo';
import { product, type ProductId } from '../render/palettes';
import { readGrid } from '../render/radarLayer';
import { rankOf, slideSays, starsFor, type Check, type Quiz, type Reading, type View } from '../learn/lessons';
import { maps } from '../maps';
import { gridFor, motionUV, setPane, siteOf, useApp, type LL } from '../state';
import { Icon, IconButton, Seg, Say } from './bits';
import { coarse, fingerKm, useCompact, words } from './mobile';
import { StormBadge } from './StormPhoto';

const set = useApp.setState, app = useApp.getState;
/** Says so when answers lie below the edge of a small screen, where a cut-off list is easy to miss. */
export function More({ open }: { open: boolean }) {
  const phone = useCompact(), ref = useRef<HTMLDivElement>(null), [n, setN] = useState(0);
  useEffect(() => {
    let box = ref.current?.parentElement ?? null; while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!open || !phone || !box) { setN(0); return; }
    const b = box, look = () => { const end = b.getBoundingClientRect().bottom; setN([...b.querySelectorAll('.lr-options button')].filter((e) => { const r = e.getBoundingClientRect(); return r.top + r.height * 0.7 > end; }).length); };
    look(); const ro = new ResizeObserver(look); ro.observe(b); for (const e of b.children) ro.observe(e); b.addEventListener('scroll', look, { passive: true }); return () => { ro.disconnect(); b.removeEventListener('scroll', look); };
  }, [open, phone]);
  if (!phone) return null;
  return <div className="lr-more" ref={ref}>{n > 0 && <button className="cr-btn" aria-label={`Show ${n} more ${n > 1 ? 'answers' : 'answer'}`} onClick={() => ref.current?.parentElement?.querySelector('.lr-options button:last-child')?.scrollIntoView({ block: 'end', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><Icon n="down" />{n} more</button>}</div>;
}
export const Stars = ({ n, of, pop }: { n: number; of: number; pop?: boolean }) => <span className={`lr-stars${pop ? ' won' : ''}`} role="img" aria-label={`${n} of ${of} stars`}>{of <= 3 ? Array.from({ length: of }, (_, i) => <svg key={i} viewBox="0 0 24 24" className={i < n ? 'on' : ''} style={{ animationDelay: `${i * 130}ms` }}><path d="M12 2.800l2.850 5.900 6.450.900-4.700 4.500 1.150 6.400L12 17.400l-5.750 3.100 1.150-6.400-4.700-4.500 6.450-.900z" /></svg>) : <><svg viewBox="0 0 24 24" className={n ? 'on' : ''}><path d="M12 2.800l2.850 5.900 6.450.900-4.700 4.500 1.150 6.400L12 17.400l-5.750 3.100 1.150-6.400-4.700-4.500 6.450-.900z" /></svg><small>{n}/{of}</small></>}</span>;

/** Everything measured within a mile of a place, in the units people see. */
export async function read(at: LL, ids: ProductId[], pass = -1): Promise<Reading> {
  const s = app(), site = siteOf(s.station), d = rangeAz(site.lat, site.lon, ...at).s, v: Reading['v'] = {}, rf: NonNullable<Reading['rf']> = {};
  for (const id of ids) {
    const g = (await gridFor(s, { product: id, el: 0.5, pass }))?.grid; if (!g) continue;
    let n = 0, sum = 0, max = -Infinity, min = Infinity, all = 0, folded = 0;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { if (x * x + y * y > 17) continue; const r = readGrid(g, at[0] + (y * 0.4) / 111.2, at[1] + (x * 0.4) / (111.2 * Math.cos((at[0] * Math.PI) / 180)), id === 'SRV' ? motionUV(s.motion) : null); all++; if (r === 'RF') folded++; if (typeof r !== 'number') continue; const q = r * s.palettes[id].factor; n++; sum += q; max = Math.max(max, q); min = Math.min(min, q); }
    rf[id] = folded / all; if (n) v[id] = { max, min, mean: sum / n };
  }
  return { mi: d / 1.609344, ft: (beamHeight(slantRange(d, 0.5), 0.5) ) * 3280.84, v, rf };
}

/** Did a pick land on an answer, or on a wrong place with its own reply? A small storm on a small map is thinner than a finger, so `slop` km more counts, unless a wrong place is nearer. */
export function landed(q: Pick<Quiz, 'answer' | 'near'>, at: LL, slop = 0) {
  const km = (p: { at: LL }) => rangeAz(p.at[0], p.at[1], at[0], at[1]).s, close = q.near?.find((p) => km(p) < p.km);
  return { close, hit: q.answer.some((p) => km(p) < p.km || (km(p) < slop && !(close && km(close) < km(p)))) };
}
/** Extra reach for a finger on the map as it is zoomed now. */
export const slopNow = (at: LL, px?: number) => (coarse() && maps[0] ? fingerKm(at[0], maps[0].getZoom(), px) : 0);

/** Grades a pick by what the radar shows there. A pick just beside the right spot counts too: a storm core is small next to a fingertip. */
export async function grade(q: Quiz, at: LL, pass = -1): Promise<ReturnType<NonNullable<Quiz['judge']>>> {
  const ids = [...new Set<ProductId>([...q.products, 'REF'])], first = q.judge!(await read(at, ids, pass)); if (first.ok) return first;
  const slop = Math.min(6, slopNow(at, 12)); for (const km of slop > 3 ? [1.5, 3, slop] : [1.5, 3]) for (let a = 0; a < 360; a += 45) { const y = km * Math.cos((a * Math.PI) / 180), x = km * Math.sin((a * Math.PI) / 180), r = q.judge!(await read([at[0] + y / 111.2, at[1] + x / (111.2 * Math.cos((at[0] * Math.PI) / 180))], ids, pass)); if (r.ok) return r; }
  return first;
}

type Said = { ok: boolean; text: string; shown?: boolean; stars?: number; rank?: string };
/** A question answered on the real map. The map itself moves into the space this leaves open. */
export function MapQuiz({ check: c, best, sum, streak, show, won }: { check: Check; best?: number; sum: number; streak: number; show: (v: View, q?: Quiz) => void; won: (stars: number, clean: boolean) => void }) {
  const q = c.quiz, /** Answered beside the map, not by clicking on it. */ fixed = !!(c.options || q.guess || q.slide), hole = useRef<HTMLDivElement>(null), out = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null);
  const [say, setSay] = useState<Said | null>(null), [misses, setMisses] = useState(0), [hint, setHint] = useState(false), [tried, setTried] = useState<LL | null>(null), [aim, setAim] = useState(false), [, tick] = useState(0), [guess, setGuess] = useState(q.slide?.start ?? 20), [pick, setPick] = useState(-1), [play, setPlay] = useState(false), [busy, setBusy] = useState(false);
  const frames = useApp((s) => s.frames), index = useApp((s) => s.index), pane = useApp((s) => s.panes[0]), problem = useApp((s) => s.problem), card = useApp((s) => s.card), solved = !!say?.ok, future = q.future ?? 0, open = solved && !!q.guess;
  const latest = frames.length - 1 - future, limit = open ? frames.length - 1 : latest, f = frames[index], loaded = !!f && (q.full ? !!f.full : f.state === 'ready') && index <= limit, failed = !!problem || f?.state === 'failed', loop = frames.length - future > 1;

  // Put the map in the open space, above the rest of the app, which cannot be used meanwhile
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('.panes'), h = hole.current!, rest = [...document.querySelectorAll<HTMLElement>('.app > :not(.stage):not(.lr)')]; if (!el) return;
    const fit = () => { const r = h.getBoundingClientRect(); Object.assign(el.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: '41' }); };
    fit(); const ro = new ResizeObserver(fit); ro.observe(h); addEventListener('resize', fit); rest.forEach((x) => { x.inert = true; });
    // The map must take clicks, so it cannot be inert, but the keyboard should go straight to the question
    const keyed = [...document.querySelectorAll<HTMLElement>('.stage :is(a, button, canvas, summary, input, [tabindex])')].map((x) => [x, x.getAttribute('tabindex')] as const); keyed.forEach(([x]) => { x.tabIndex = -1; });
    return () => { ro.disconnect(); removeEventListener('resize', fit); el.removeAttribute('style'); rest.forEach((x) => { x.inert = false; }); keyed.forEach(([x, t]) => (t === null ? x.removeAttribute('tabindex') : x.setAttribute('tabindex', t))); };
  }, []);
  const start = useCallback(() => { set({ problem: null }); show(q.view, q); }, [q]);
  // Four maps next to each other, or one on a phone. Turning a tablet or resizing the window can change that
  const small = useCompact(), layout = useApp((s) => s.layout), split = layout === 4, was = useRef(small);
  useEffect(() => { if (was.current !== small) { was.current = small; if (q.split) start(); } }, [small]);
  useEffect(() => { start(); title.current?.focus({ preventScroll: true }); return () => set({ playing: false, card: null }); }, []);
  useEffect(() => { if (card) set({ card: null }); }, [card]);
  // Later scans stay out of reach until the answer, and the newest allowed one is shown first
  const placed = useRef(false);
  useEffect(() => { if (!frames.length) { placed.current = false; return; } if (!placed.current || index > limit) { placed.current = true; if (index !== limit && limit >= 0) set({ index: limit }); } }, [frames.length, index, limit]);
  useEffect(() => { if (!play || !loop) return; const t = setTimeout(() => { if (open && index === limit) return setPlay(false); let i = index >= limit ? 0 : index + 1; while (i < limit && frames[i].state !== 'ready') i++; set({ index: i }); }, index === limit ? 1500 : 480); return () => clearTimeout(t); }, [play, index, limit, frames]);
  useEffect(() => { const m = maps[0]; if (!m) return; const f = () => tick((n) => n + 1); m.on('move', f); m.on('resize', f); const t = setTimeout(f, 400); return () => { m.off('move', f); m.off('resize', f); clearTimeout(t); }; }, [layout]);

  const answer = (ok: boolean, text: string, shown = false, free = false) => {
    if (solved) return; const stars = ok ? starsFor(misses, hint, shown) : undefined, clean = ok && !misses && !hint && !shown, now = sum - (best ?? 0) + Math.max(best ?? 0, stars ?? 0);
    setSay({ ok, text, shown, stars, rank: rankOf(now) !== rankOf(sum) ? rankOf(now) : undefined }); if (ok) won(stars!, clean); else if (!free) setMisses((n) => n + 1);
    setTimeout(() => out.current?.scrollIntoView({ block: 'nearest' }), 40);
  };
  const choose = async (at: LL) => {
    if (solved || busy || !loaded || fixed) return;
    if (index !== latest) { setPlay(false); set({ index: latest }); setSay({ ok: false, text: 'That was an earlier scan. Here is the newest one. Click again.' }); return; }
    const { close, hit } = landed(q, at, slopNow(at));
    if (!q.judge) { setTried(hit ? null : at); return answer(hit, hit ? c.right : close?.say ?? c.wrong); }
    setBusy(true); try { const r = await grade(q, at); const bad = !!close && !hit; setTried(r.ok && !bad && hit ? null : at); answer(r.ok && !bad, bad ? close.say : r.say, false, !bad && r.free); } finally { setBusy(false); }
  };
  const latestChoose = useRef(choose); latestChoose.current = choose;
  useEffect(() => { const ms = maps.slice(0, layout).filter((m) => !!m); const f = (e: MapMouseEvent) => void latestChoose.current([e.lngLat.lat, e.lngLat.lng]); ms.forEach((m) => m.on('click', f)); return () => ms.forEach((m) => m.off('click', f)); }, [layout]);
  const keys = (e: KeyboardEvent) => {
    const m = maps[0], d = { ArrowLeft: [-50, 0], ArrowRight: [50, 0], ArrowUp: [0, -50], ArrowDown: [0, 50] }[e.key]; if (!m) return;
    if (d) { e.preventDefault(); m.panBy(d as [number, number], { duration: 0 }); } else if (e.key === '+' || e.key === '=') m.zoomTo(m.getZoom() + 0.7, { duration: 0 }); else if (e.key === '-') m.zoomTo(m.getZoom() - 0.7, { duration: 0 }); else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const at = m.getCenter(); void choose([at.lat, at.lng]); }
  };

  const m = maps[0], P = (at: LL) => { const p = m!.project([at[1], at[0]]); return [p.x, p.y] as const; }, px = (at: LL, km: number) => { const a = P(at), b = P([at[0] + km / 111.2, at[1]]); return Math.abs(a[1] - b[1]); };
  const ring = (at: LL, km: number, cls: string, label?: string, k = label ?? `${at}${km}`) => { const [x, y] = P(at), r = px(at, km); return <g key={k} className={cls}><circle cx={x} cy={y} r={r} /><circle cx={x} cy={y} r={r} />{label && <text x={x} y={cls === 'near' ? y - r - 4 : y - r - 8}>{label}</text>}</g>; };
  const cross = (x: number, y: number, r: number, cls: string, plus = false) => { const d = plus ? `M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}` : `M${x - r} ${y - r}l${2 * r} ${2 * r}m0-${2 * r}l-${2 * r} ${2 * r}`; return <g className={cls}><path d={d} /><path d={d} /></g>; };
  const area = q.area?.ring.map((a) => (m ? P(a).join(' ') : '0 0')).join('L'), when = f && frames[latest] ? Math.round((f.time - frames[latest].time) / 60000) : 0;
  const best3 = say?.stars ?? 0;
  return <>
    <div className="lr-hole" ref={hole} tabIndex={fixed ? -1 : 0} role="application" aria-label={`Map. ${c.ask} Move with the arrow keys, zoom with plus and minus, and press Enter to choose the middle of the map.`} onKeyDown={keys} onFocus={(e) => setAim(e.currentTarget.matches(':focus-visible'))} onBlur={() => setAim(false)}>
      {m && <svg aria-hidden="true">
        {/* The maps are linked and equally big, so the same marks fit each of them */ maps.slice(0, layout).map((x, i) => { const at = x?.getContainer().getBoundingClientRect(), o = hole.current?.getBoundingClientRect(); return at && o && <svg key={i} x={at.left - o.left} y={at.top - o.top} width={at.width} height={at.height}>
        {area && <g className="area"><path d={`M${area}Z`} /><path d={`M${area}Z`} /></g>}
        {q.guess && q.pin && [5, 10, 15, 20].map((mi) => ring(q.pin!.at, mi * 1.609, 'near', `${mi} mi`))}
        {q.rings?.mi.map((mi) => ring(q.rings!.at, mi * 1.609, 'near', `${mi} mi`))}
        {q.circles?.map((a) => ring(a.at, a.km, 'circled', a.label))}
        {solved && q.near?.map((a) => a.label && ring(a.at, a.km, 'near', a.label))}
        {solved && q.answer.map((a) => ring(a.at, a.km, 'ok', a.label))}
        {tried && cross(...P(tried), 8, solved ? 'yes' : 'no')}{aim && cross(m.getContainer().clientWidth / 2, m.getContainer().clientHeight / 2, 16, 'aim', true)}
        {q.pins?.map((o) => { const [x, y] = P(o.at); return <g className="spot" key={o.label}><circle cx={x} cy={y} r="10" /><circle cx={x} cy={y} r="10" /><text x={x + 16} y={y + 5}>{o.label}</text></g>; })}
        {q.pin && (() => { const [x, y] = P(q.pin.at); return <g className="pin"><path d={`M${x} ${y}c5-8 11-13 11-21a11 11 0 10-22 0c0 8 6 13 11 21z`} /><circle cx={x} cy={y - 21} r="4" /><text x={x + 15} y={y - 16}>{q.pin.label}</text></g>; })()}
        </svg>; })}
      </svg>}
      {!loaded && <p className="lr-wait" role="status">{failed ? 'This scan could not be loaded.' : <Say big>{q.full ? 'Loading the whole storm' : 'Loading the scan'}</Say>}{failed && <button className="cr-btn" onClick={() => { set({ until: 0 }); start(); }}>Try again</button>}</p>}
    </div>
    <div className="lr-ask"><div className="lr-text">
      <p className="lr-kind"><span>On the map</span>{best !== undefined && !say && <span>Your best: <Stars n={best} of={3} /></span>}</p><h2 tabIndex={-1} ref={title}>{words(c.ask)}</h2>
      {q.products.length > 1 && !split && <Seg label="Product" value={pane.product} options={q.products.map((p) => [p, product(p).name] as [ProductId, string])} onChange={(p) => setPane({ product: p })} />}
      {c.shot && <figure className="lr-ask3d"><img src={`${import.meta.env.BASE_URL}learn/${c.shot.src}.webp`} alt={c.shot.alt} /><figcaption>{c.shot.says}</figcaption></figure>}
      {loop && <div className="lr-loop"><button className="cr-btn" disabled={!loaded && !play} onClick={() => { if (!play && index >= limit) set({ index: Math.max(0, frames.findIndex((x) => x.state === 'ready')) }); setPlay(!play); }}><Icon n={play ? 'pause' : open && index >= limit ? 'replay' : 'play'} />{play ? 'Pause' : open && index >= limit ? 'Replay' : 'Play the loop'}</button><IconButton n="back" label="Previous scan" disabled={index <= 0} onClick={() => { setPlay(false); set({ index: Math.max(0, index - 1) }); }} /><IconButton n="fwd" label="Next scan" disabled={index >= limit} onClick={() => { setPlay(false); set({ index: Math.min(limit, index + 1) }); }} /><span aria-live="off">{when === 0 ? 'Newest scan' : when < 0 ? `${-when} min earlier` : `${when} min later`}</span></div>}
      {c.options && <div className={`lr-options${c.options.every((o) => o.text.length < 13) ? ' short' : ''}`}>{c.options.map((o, i) => <button key={o.text} className={`cr-btn${pick === i ? (o.ok ? ' right' : ' wrong') : ''}`} aria-pressed={pick === i} disabled={solved && pick !== i} onClick={() => { setPick(i); answer(!!o.ok, o.say); }}>{o.text}</button>)}</div>}
      {q.guess && !solved && <div className="lr-guess"><label>Rain reaches you in <b>{guess} min</b><input className="cr-range" type="range" min={0} max={60} step={1} value={guess} onChange={(e) => setGuess(+e.target.value)} aria-valuetext={`${guess} minutes`} /></label><button className="cr-btn primary" disabled={!loaded} onClick={() => { const off = guess - q.guess!.min; if (Math.abs(off) <= q.guess!.ok) { answer(true, `${c.right} You said ${guess}. ${Math.abs(off) <= 3 ? 'Superb.' : 'That is close enough to act on.'} Watch it arrive.`); setPlay(true); } else answer(false, off < 0 ? q.guess!.early ?? 'Too soon. Check how far the edge really moves between scans.' : q.guess!.late ?? 'Too late. You would already be wet.'); }}>Lock in my answer</button></div>}
      {q.slide && !solved && <div className="lr-guess"><label>{q.slide.label} <b>{guess} {q.slide.unit}</b><input className="cr-range" type="range" min={q.slide.from} max={q.slide.to} step={q.slide.step} value={guess} onChange={(e) => setGuess(+e.target.value)} aria-valuetext={`${guess} ${q.slide.unit}`} /></label><button className="cr-btn primary" disabled={!loaded} onClick={() => { const r = slideSays(q.slide!, guess); answer(r.ok, r.ok ? `${c.right} You said ${guess}.` : r.say); }}>Lock in my answer</button></div>}
      <div role="status" ref={out}>{say && <div className={`lr-say${say.ok ? ' ok' : ''}`}><b>{say.shown ? 'Here it is' : say.ok ? (streak > 1 ? `Correct, ${streak} in a row` : 'Correct') : 'Not quite'}</b>{say.ok && !say.shown && <Stars n={best3} of={3} pop />}<p>{words(say.text)}</p>{say.rank && <p className="lr-rank">New rank: {say.rank}</p>}</div>}</div>
      {hint && !solved && <p className="lr-hint">{words(c.hint)}</p>}
      {!solved ? <div className="lr-help">{!hint && <button className="cr-btn" onClick={() => setHint(true)}>Hint</button>}{(misses > 0 || hint) && <button className="cr-btn" disabled={!loaded} onClick={() => { setTried(null); if (c.options) setPick(c.options.findIndex((o) => o.ok)); answer(true, c.right, true); if (q.guess) setPlay(true); }}>Show me</button>}</div>
        : <div className="lr-help"><button className="cr-btn" onClick={() => { setSay(null); setMisses(0); setHint(false); setTried(null); setPick(-1); setPlay(false); }}>Play again</button><StormBadge view={q.view} /></div>}
      <p className="dim">Three stars for a clean first try. A miss or a hint costs one.</p>
      {c.options && <More open={!solved} />}
    </div></div>
  </>;
}
