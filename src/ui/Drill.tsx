import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import { rankOf, starsFor, type Check, type Quiz, type Tip, type View } from '../learn/lessons';
import { maps } from '../maps';
import { setPane, shownFrame, useApp, type LL } from '../state';
import { IconButton, Say, Seg } from './bits';
import { product, type ProductId } from '../render/palettes';
import { tipsFor, useCompact, words } from './mobile';
import { grade, landed, More, slopNow, Stars } from './MapQuiz';
import { StormBadge } from './StormPhoto';

const set = useApp.setState;
type Said = { ok: boolean; text: string; shown?: boolean; stars?: number; rank?: string };
type Box = { x: number; y: number; w: number; h: number };
const boxOf = (e: Element): Box => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const same = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/** Small notes that point at the real controls, one at a time. Using the control, or "Got it", brings the next one. */
function Tips({ tips: all, off }: { tips: Tip[]; off: () => void }) {
  const phone = useCompact(), tips = tipsFor(all, phone), [i, setI] = useState(0), [r, setR] = useState<Box | null>(null), t = tips[i], box = useRef<HTMLDivElement>(null), [h, setH] = useState(110);
  useEffect(() => {
    if (!t) { off(); return; }
    const find = () => [...document.querySelectorAll(`[data-tip="${t.on}"]`)].find((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.right > 0 && b.left < innerWidth; });
    let gone = 0; const look = () => { const e = find(), b = e ? boxOf(e) : null; setR((o) => (same(o, b) ? o : b)); if (b) gone = 0; else if (++gone > 8) setI(i + 1); };
    look(); const id = setInterval(look, 200), used = (e: Event) => { if (find()?.contains(e.target as Node)) setTimeout(() => setI(i + 1), 500); };
    const on = t.on === 'map' ? ['pointerdown', 'wheel'] : ['click']; on.forEach((k) => addEventListener(k, used, true)); return () => { clearInterval(id); on.forEach((k) => removeEventListener(k, used, true)); };
  }, [i]);
  useLayoutEffect(() => { if (box.current) setH(box.current.offsetHeight); }, [i, r]);
  if (!t || !r) return null;
  // On a phone there is no free space beside a control. The note lies over the top bar, which no question needs, so the map, the question and its answers stay in sight, and the ring shows the control
  const over = phone && document.querySelector('.panes'), p = over && boxOf(over);
  if (p) return <>{t.on !== 'map' && <div className="dr-spot" style={{ left: Math.max(2, r.x), top: Math.max(2, r.y), width: Math.min(r.w, innerWidth - r.x - 2), height: r.h }} />}
    <div className="dr-tip bar in" role="status" style={{ left: p.x + 8, width: Math.min(p.w - 16, 420) }}><p>{words(t.phone || t.say)}</p><div><button className="cr-btn primary" onClick={() => setI(i + 1)}>{i < tips.length - 1 ? 'Next tip' : 'Got it'}</button>{i < tips.length - 1 && <IconButton n="close" label="Hide tips" quiet onClick={off} />}</div></div></>;
  const w = Math.min(250, innerWidth - 16), big = t.on === 'map', fit = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v)), cx = r.x + r.w / 2;
  const side = big ? 'in' : r.x + r.w + w + 20 < innerWidth && r.h > 200 ? 'right' : r.y > h + 20 ? 'above' : 'below';
  /* A note about the map sits in the empty part of the card, because on the map it could cover the answer */ const card = side === 'in' && !phone ? document.querySelector('.dr-card')?.getBoundingClientRect() : undefined, x = card ? card.left + 14 : side === 'in' ? fit(cx - w / 2, 8, innerWidth - w - 8) : side === 'right' ? r.x + r.w + 12 : fit(cx - w / 2, 8, (side === 'below' && document.querySelector('.dr-card')?.getBoundingClientRect().left || innerWidth) - w - 8) /* never over the question */, y = card ? card.bottom - h - 76 : side === 'in' ? r.y + 64 : side === 'right' ? fit(r.y + Math.min(r.h / 2, 90) - 30, 8, innerHeight - h - 8) : side === 'above' ? r.y - h - 12 : r.y + r.h + 12;
  return <>{!big && <div className="dr-spot" style={{ left: r.x - 3, top: r.y - 3, width: r.w + 6, height: r.h + 6 }} />}
    <div className={`dr-tip ${side}`} ref={box} role="status" style={{ left: x, top: y, width: w, '--at': `${side === 'right' ? 30 : fit(cx - x, 16, w - 16)}px` } as React.CSSProperties}><p>{words(t.say)}</p><div><button className="cr-btn primary" onClick={() => setI(i + 1)}>{i < tips.length - 1 ? 'Next tip' : 'Got it'}</button>{i < tips.length - 1 && <button className="cr-btn quiet" onClick={off}>Hide tips</button>}</div></div></>;
}

/** A question on the real radar page. Every control works; this only adds a card beside the map, marks on it, and tips. */
export function Drill({ check: c, title, best, sum, streak, last, show, won, next, back, leave }: { check: Check; title: string; best?: number; sum: number; streak: number; last: boolean; show: (v: View, q: Quiz, real: true) => void; won: (stars: number, clean: boolean) => void; next: () => void; back: () => void; leave: () => void }) {
  const q = c.quiz, phone = useCompact(), out = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null), [say, setSay] = useState<Said | null>(null), [misses, setMisses] = useState(0), [hint, setHint] = useState(false), [mark, setMark] = useState<LL | null>(null), [bad, setBad] = useState<LL | null>(null), [pick, setPick] = useState(-1), [guess, setGuess] = useState(20), [busy, setBusy] = useState(false), [tips, setTips] = useState(true), [small, setSmall] = useState(false), [panes, setPanes] = useState<Box | null>(null), [, tick] = useState(0);
  const frames = useApp((s) => s.frames), index = useApp((s) => s.index), layout = useApp((s) => s.layout), problem = useApp((s) => s.problem), playing = useApp((s) => s.playing), sheet = useApp((s) => s.rail || !!s.tab) && phone, volume = useApp((s) => !!s.volume || !!s.section);
  const away = useApp((s) => s.mode !== 'archive' || s.station !== q.view.station || s.until !== q.view.until), solved = !!say?.ok, future = q.future ?? 0, open = solved && !!q.guess;
  const latest = frames.length - 1 - future, limit = open ? frames.length - 1 : latest, f = frames[index], ready = !away && f?.state === 'ready' && index <= limit, spot = !c.options && !q.guess, low = small || sheet;

  const start = () => { set({ problem: null }); show(q.view, q, true); };
  useEffect(() => { start(); head.current?.focus({ preventScroll: true }); return () => set({ playing: false }); }, []);
  const was = useRef(phone); useEffect(() => { if (was.current !== phone) { was.current = phone; if (q.products.length > 1) start(); } }, [phone]);
  // The marks lie over the maps, wherever the page puts them
  useLayoutEffect(() => { const e = document.querySelector('.panes'); if (!e) return; const f = () => setPanes((o) => { const b = boxOf(e); return same(o, b) ? o : b; }); f(); const ro = new ResizeObserver(f); ro.observe(e); addEventListener('resize', f); const id = setInterval(f, 500); return () => { ro.disconnect(); removeEventListener('resize', f); clearInterval(id); }; }, []);
  useEffect(() => { const m = maps[0]; if (!m) return; const f = () => tick((n) => n + 1); m.on('move', f); m.on('resize', f); const t = setTimeout(f, 400); return () => { m.off('move', f); m.off('resize', f); clearTimeout(t); }; }, [layout]);
  // The newest allowed scan comes first, and later ones stay out of reach until the answer
  const placed = useRef(false);
  useLayoutEffect(() => { if (away) return; if (!frames.length) { placed.current = false; return; } if (limit >= 0 && (!placed.current || index > limit)) { const go = placed.current && playing ? 0 : limit; placed.current = true; if (go !== index) set({ index: go }); } }, [frames.length, index, limit, away]);
  useEffect(() => { const ms = maps.slice(0, layout).filter((m) => !!m), f = (e: MapMouseEvent) => { if (spot && !solved && useApp.getState().tool === 'pan') { setMark([e.lngLat.lat, e.lngLat.lng]); setBad(null); } }; ms.forEach((m) => m.on('click', f)); return () => ms.forEach((m) => m.off('click', f)); }, [layout, spot, solved]);

  // A storm is the very thing to tap here, and on a phone its card would cover the map
  const shown = useApp((s) => s.panes[0].product), card = useApp((s) => s.card); useEffect(() => { if (card && phone && spot && !solved) set({ card: null }); }, [card]);

  const answer = (ok: boolean, text: string, shown = false, free = false) => {
    if (solved) return; const stars = ok ? starsFor(misses, hint, shown) : undefined, now = sum - (best ?? 0) + Math.max(best ?? 0, stars ?? 0);
    setSay({ ok, text, shown, stars, rank: rankOf(now) !== rankOf(sum) ? rankOf(now) : undefined }); setSmall(false); if (ok) won(stars!, !misses && !hint && !shown); else if (!free) setMisses((n) => n + 1);
    setTimeout(() => out.current?.scrollIntoView({ block: 'nearest' }), 40);
  };
  const choose = async () => {
    if (!mark || busy || !ready) return; const at = mark, { close, hit } = landed(q, at, slopNow(at)), done = (ok: boolean, text: string) => { if (!ok) setBad(at); if (!ok || hit) setMark(null); answer(ok, text, false, !hit && close?.free); };
    if (!q.judge) return done(hit, hit ? c.right : close?.say ?? c.wrong);
    setBusy(true); try { const r = await grade(q, at, 0), no = !!close && !hit; done(r.ok && !no, no ? close.say : r.say); } finally { setBusy(false); }
  };
  const arrive = () => set({ index: Math.max(0, latest), playing: true });
  const lock = () => { const off = guess - q.guess!.min; if (Math.abs(off) <= q.guess!.ok) { answer(true, `${c.right} You said ${guess}. ${Math.abs(off) <= 3 ? 'Superb.' : 'That is close enough to act on.'} Watch it arrive.`); arrive(); } else answer(false, (off < 0 ? q.guess!.early : q.guess!.late) ?? 'Check how far the edge really moves between scans.'); };
  const again = () => { setSay(null); setMisses(0); setHint(false); setMark(null); setBad(null); setPick(-1); set({ playing: false }); };

  const m = maps[0], P = (at: LL) => { const p = m!.project([at[1], at[0]]); return [p.x, p.y] as const; };
  const ring = (at: LL, km: number, cls: string, label?: string) => { const [x, y] = P(at), r = Math.abs(y - P([at[0] + km / 111.2, at[1]])[1]); return <g key={label ?? `${at}${km}`} className={cls}><circle cx={x} cy={y} r={r} /><circle cx={x} cy={y} r={r} />{label && <text x={x} y={y - r - 5}>{label}</text>}</g>; };
  const cross = (at: LL, cls: string) => { const [x, y] = P(at), d = `M${x - 8} ${y - 8}l16 16m0-16l-16 16`; return <g className={cls}><path d={d} /><path d={d} /></g>; };
  const later = f && frames[latest] ? Math.round((f.time - frames[latest].time) / 60000) : 0;
  // A phone shows one map, so the best products for the question are one tap away, above it
  const chips = phone && !sheet && q.products.length > 1;
  // On a phone it sits in the top bar of the card, in reach even when the card is small
  const go = <button className={`cr-btn${solved || best !== undefined ? ' primary' : ''}`} onClick={next}>{!solved && best === undefined ? 'Skip' : last ? 'Finish' : 'Next'}</button>;
  return <div className={`drill${low ? ' low' : ''}${c.options ? ' opts' : ''}${chips ? ' chips' : ''}`} role="region" aria-label={title}>
    {m && panes && !away && !volume && <div className="lr-hole dr-marks" aria-hidden="true" style={{ left: panes.x, top: panes.y, width: panes.w, height: panes.h }}><svg>{maps.slice(0, layout).map((x, i) => { const b = x && boxOf(x.getContainer()); return b && <svg key={i} x={b.x - panes.x} y={b.y - panes.y} width={b.w} height={b.h}>
      {q.guess && q.pin && [5, 10, 15, 20].map((mi) => ring(q.pin!.at, mi * 1.609, 'near', `${mi} mi`))}
      {solved && q.near?.map((a) => a.label && ring(a.at, a.km, 'near', a.label))}{solved && q.answer.map((a) => ring(a.at, a.km, 'ok', a.label))}
      {bad && cross(bad, 'no')}{mark && <g className="spot mine">{(([x, y]) => <><circle cx={x} cy={y} r="11" /><circle cx={x} cy={y} r="11" /><text x={x + 17} y={y + 5}>Your pick</text></>)(P(mark))}</g>}
      {q.pins?.map((o) => { const [x, y] = P(o.at); return <g className="spot" key={o.label}><circle cx={x} cy={y} r="10" /><circle cx={x} cy={y} r="10" /><text x={x + 16} y={y + 5}>{o.label}</text></g>; })}
      {q.pin && (() => { const [x, y] = P(q.pin.at); return <g className="pin"><path d={`M${x} ${y}c5-8 11-13 11-21a11 11 0 10-22 0c0 8 6 13 11 21z`} /><circle cx={x} cy={y - 21} r="4" /><text x={x + 15} y={y - 16}>{q.pin.label}</text></g>; })()}
    </svg>; })}</svg></div>}
    <section className="dr-card" aria-label="Question"><header>{phone && <IconButton n="back" label="Back" quiet onClick={back} />}<b>{phone ? title.replace(/^.*, /, '') : title}</b><span className="lr-sum" aria-label={`${sum} stars`}><Stars n={1} of={1} /><b>{sum}</b></span>{phone && go}{phone && <IconButton n={low ? 'up' : 'down'} label={small ? 'Show the question' : 'Make the question small'} quiet disabled={sheet} onClick={() => setSmall(!small)} />}<IconButton n="close" label="Leave the practice storm. Your stars are saved." quiet onClick={leave} /></header>
      {chips && <div className="dr-chips" data-tip="products"><Seg label="Product" value={shown} options={q.products.map((p) => [p, product(p).name] as [ProductId, string])} onChange={(p) => setPane({ product: p })} /></div>}
      {!low && <><div className="dr-body lr-text"><h2 tabIndex={-1} ref={head}>{words(c.ask)}</h2>
        {away ? <div className="lr-say"><b>You left the practice storm</b><p>Look around as long as you like.</p><button className="cr-btn primary" onClick={start}>Bring me back</button></div> : <>
        {(problem || f?.state === 'failed') && <button className="cr-btn" onClick={() => { set({ until: 0 }); start(); }}>Load the scans again</button>}
        {!ready && !problem && <p className="dim"><Say>{shownFrame(useApp.getState()) ? 'Loading more scans' : 'Loading the scans'}</Say></p>}
        {c.options && <div className={`lr-options${c.options.every((o) => o.text.length < 13) ? ' short' : ''}`}>{c.options.map((o, i) => <button key={o.text} className={`cr-btn${pick === i ? (o.ok ? ' right' : ' wrong') : ''}`} aria-pressed={pick === i} disabled={solved && pick !== i} onClick={() => { setPick(i); answer(!!o.ok, o.say); }}>{o.text}</button>)}</div>}
        {spot && !solved && <div className="dr-pick"><button className="cr-btn primary" disabled={!mark || busy || !ready} onClick={() => (index === latest ? void choose() : set({ index: latest, playing: false }))}>{!mark ? words('Click a spot on the map') : index === latest ? 'Check my pick' : 'Go to the newest scan'}</button><button className="cr-btn quiet" onClick={() => { const at = m?.getCenter(); if (at) { setMark([at.lat, at.lng]); setBad(null); } }}>Pick the middle of the map</button></div>}
        {q.guess && !solved && <div className="lr-guess"><label>Rain reaches you in <b>{guess} min</b><input className="cr-range" type="range" min={0} max={60} value={guess} onChange={(e) => setGuess(+e.target.value)} aria-valuetext={`${guess} minutes`} /></label><button className="cr-btn primary" disabled={!frames.length || away} onClick={lock}>Lock in my answer</button></div>}
        {open && <p className="dim">{later === 0 ? 'The moment you answered' : later < 0 ? `${-later} min earlier` : `${later} min later`}</p>}
        <div role="status" ref={out}>{say && <div className={`lr-say${say.ok ? ' ok' : ''}`}><b>{say.shown ? 'Here it is' : say.ok ? (streak > 1 ? `Correct, ${streak} in a row` : 'Correct') : 'Not quite'}</b>{say.ok && !say.shown && <Stars n={say.stars ?? 0} of={3} pop />}<p>{words(say.text)}</p>{say.rank && <p className="lr-rank">New rank: {say.rank}</p>}</div>}</div>
        {hint && !solved && <p className="lr-hint">{words(c.hint)}</p>}
        <div className="lr-help">{solved ? <><button className="cr-btn" onClick={again}>Play again</button>{/* Its pages list every tornado of the day, so they wait for the last answer */ last && <StormBadge view={q.view} />}</> : <>{!hint && <button className="cr-btn" onClick={() => setHint(true)}>Hint</button>}{(misses > 0 || hint) && <button className="cr-btn" disabled={!frames.length} onClick={() => { setMark(null); setBad(null); if (c.options) setPick(c.options.findIndex((o) => o.ok)); answer(true, c.right, true); if (q.guess) arrive(); }}>Show me</button>}</>}{!tips && !!c.tips?.length && <button className="cr-btn quiet" onClick={() => setTips(true)}>Show tips</button>}</div></>}
        {c.options && <More open={!solved && !away} />}
      </div>
      {!phone && <footer><button className="cr-btn" onClick={back}>Back</button>{go}</footer>}</>}
    </section>
    {tips && c.tips && !solved && !away && !sheet && !volume && <Tips tips={c.tips} off={() => setTips(false)} />}
  </div>;
}
