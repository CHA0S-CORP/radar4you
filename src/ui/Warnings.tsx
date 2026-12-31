import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { askAgain, hazardsAt, inEffect, touches, type Hazard, type HazardKind } from '../data/hazards';
import { parseWarning, productText, readingTime, segmentFor } from '../data/warningText';
import type { Block } from '../data/bulletin';
import { areaText, awayFrom, bulletinOf, flagsOf, groupWarnings, heading, leftText, localTime, placeOf, threatsOf, utcTime, type Group } from '../data/warningView';
import { areaOf, loadCounties, type County } from '../data/counties';
import { HAZARD_COLOR, hazardNotice, hazardTime } from '../render/overlay';
import { hazardsShown, lookingBack, refreshHazards, useApp, type LL } from '../state';
import { startLocation } from '../location';
import { Icon, Seg, Say, Supercell } from './bits';
import { maps } from '../maps';
import { Term } from './guide';
import { Arrow, HazardIcon, Prose, WarningRow } from './warningParts';
import '../styles/warnings.css';
import { when, day } from '../time';

const set = useApp.setState, ORDER: HazardKind[] = ['tornado', 'wind', 'severe', 'flood', 'snow', 'marine', 'dust', 'watch', 'river', 'other'];
const NAME: Record<HazardKind, string> = { tornado: 'Tornado', wind: 'Extreme wind', severe: 'Severe storm', flood: 'Flash flood', river: 'Flood', dust: 'Dust storm', snow: 'Snow squall', marine: 'Marine', other: 'Statement', watch: 'Watch' };
/** Long groups of slow hazards are cut short. Anything that can strike within the hour is always listed in full. */
const FEW = 6, SLOW: HazardKind[] = ['river', 'other', 'marine', 'watch'];
export function fit(h: Hazard) {
  const p = h.rings.flat(), m = maps.find(Boolean); if (!p.length || !m) return;
  const x = p.map((q) => q[0]), y = p.map((q) => q[1]);
  m.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: 70, maxZoom: 10, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450 });
}
/** Brings an opened warning to the top of the panel unless all of it already shows. */
function reveal(id: string) {
  const el = document.getElementById(`w-${id}`), box = el?.closest('.body'); if (!el || !box) return;
  // Only the list scrolls: scrollIntoView would also push the phone sheet's own handle out of sight
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(), bar = box.firstElementChild as HTMLElement | null, head = bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0;
  if (a.top < b.top + head || a.bottom > b.bottom) box.scrollTop += a.top - b.top - head;
}
/** Counties for warnings that arrived without any, worked out from the outline. */
function useCounties(list: Hazard[]) {
  const want = list.some((h) => !h.area && h.rings.length), [all, setAll] = useState<County[]>([]), kept = useRef(new WeakMap<Hazard['rings'], string>());
  useEffect(() => { if (!want || all.length) return; let dead = false; loadCounties().then((c) => { if (!dead) setAll(c); }).catch(() => {}); return () => { dead = true; }; }, [want, all]);
  return useCallback((h: Hazard) => { if (h.area || !all.length || !h.rings.length) return ''; let a = kept.current.get(h.rings); if (a === undefined) kept.current.set(h.rings, (a = areaOf(h.rings, all))); return a; }, [all]);
}
/** Says newly arrived warnings aloud once, briefly. Moving the map or a first load says nothing. */
function News({ all, view, place, live, sure }: { all: Hazard[]; view: Hazard[]; place: (h: Hazard) => string; live: boolean; sure: boolean }) {
  const known = useRef<Set<string> | null>(null), [text, setText] = useState('');
  useEffect(() => {
    if (!live) { known.current = null; setText(''); return; }
    if (!sure) return; // what was known before an outage is kept, so warnings that came during it are still announced
    const old = known.current; known.current = new Set([...(old ?? []), ...all.map((h) => h.id)]); if (!old) return;
    const fresh = view.filter((h) => !old.has(h.id)); if (!fresh.length) return;
    setText(fresh.length > 2 ? `${fresh.length} new warnings in the list, including ${fresh[0].title}, ${place(fresh[0])}.` : fresh.map((h) => `New: ${h.title}${h.emergency ? ', emergency' : ''}, ${place(h)}.`).join(' '));
  }, [all, live, sure]);
  return <p className="sr" role="status">{text}</p>;
}

export function Warnings() {
  const live = useApp((s) => s.mode === 'live' && !lookingBack(s)), all = useApp(hazardsShown), open = useApp((s) => s.hazard), rev = useApp((s) => s.viewRev), t = useApp(hazardTime);
  const back = useApp((s) => (lookingBack(s) ? s.past : null)), state = useApp((s) => (lookingBack(s) && s.past ? s.past.state : s.hazardState)), at = useApp((s) => (lookingBack(s) ? 0 : s.hazardsAt)), listed = useApp((s) => s.hazardGaps), gaps = back ? back.gaps : listed, notice = useApp(hazardNotice), me = useApp((s) => (s.mode === 'live' && !lookingBack(s) ? s.me : null)), locating = useApp((s) => s.locating);
  const [near, setNear] = useState(true), [off, setOff] = useState<Set<HazardKind>>(new Set()), [long, setLong] = useState<Set<string>>(new Set());
  const current = useMemo(() => all.filter((h) => inEffect(h, t)), [all, t]), counties = useCounties(current);
  const here = useMemo(() => (me ? hazardsAt(all, t, me[0], me[1]) : []), [all, t, me]);
  const active = useMemo(() => { const b = maps.find(Boolean)?.getBounds(); return current.filter((h) => h.rings.length && (h.id === open || !near || !b || touches(h.rings, b.getWest(), b.getSouth(), b.getEast(), b.getNorth()))); }, [current, near, rev, open]);
  const loose = current.filter((h) => !h.rings.length), known = state === 'ok' || at > 0, sure = known && !notice, outlined = current.length - loose.length;
  const elsewhere = active.filter((h) => !here.includes(h)), kinds = ORDER.map((k) => [k, active.filter((h) => h.kind === k).length] as const).filter(([, n]) => n), list = elsewhere.filter((h) => !off.has(h.kind) || h.id === open), hidden = elsewhere.length - list.length;
  const groups = useMemo(() => groupWarnings(list), [active, here, off, open]), text = useMemo(() => { const m = new Map<string, ReturnType<typeof placeOf>>(); return (h: Hazard) => { let p = m.get(h.id); if (!p) m.set(h.id, (p = placeOf(h, counties(h)))); return p; }; }, [all, counties]);
  useEffect(() => { if (open) reveal(open); }, [open]);
  const pick = useCallback((h: Hazard) => { const shut = useApp.getState().hazard === h.id; set({ hazard: shut ? null : h.id }); if (!shut) fit(h); }, []);
  const item = (h: Hazard, titled = false) => { const p = text(h); return <li key={h.id} id={`w-${h.id}`} className={open === h.id ? 'cr-warnitem open' : 'cr-warnitem'}>
    <WarningRow h={h} place={p.main} towns={open === h.id ? '' : p.towns} left={leftText(h, t)} end={localTime(h.ends, t)} open={open === h.id} me={here.includes(h) ? me : null} onPick={pick} titled={titled || open === h.id} />
    {open === h.id && <Detail h={h} t={t} me={me} counties={counties(h)} />}</li>; };
  const group = (g: Group) => { const short = SLOW.includes(g.kind) && !g.emergency && g.list.length > FEW + 1 && !long.has(g.key), part = short ? g.list.filter((h, i) => i < FEW || h.id === open || flagsOf(h).length) : g.list, rest = g.list.length - part.length;
    return <section key={g.key} className="cr-warngroup"><h3><HazardIcon kind={g.kind} />{g.title}{g.emergency && ', emergency'}{g.list.length > 1 && <span className="count">{g.list.length}</span>}</h3><ul>{part.map((h) => item(h))}</ul>{rest > 0 && <button className="cr-btn wide" onClick={() => setLong(new Set([...long, g.key]))}>Show {rest} more</button>}</section>; };
  return <><header><h2><Term k="warnings">Warnings</Term></h2><Seg label="Which warnings to list" value={near ? 'near' : 'all'} onChange={(v) => setNear(v === 'near')} options={[['near', 'In view'], ['all', sure ? `All ${outlined}` : 'All']]} /></header>
    {notice && state !== 'loading' && <div className="cr-warnnote loud" role="alert"><Icon n="warnings" /><p><b>{notice}.</b> There may be warnings that are not shown.</p><button className="cr-btn" onClick={() => { askAgain(); void refreshHazards(); }}>Try again</button></div>}
    {gaps.length > 0 && <div className="cr-warnnote" role="status"><Icon n="warnings" /><p>Not loaded: {gaps.join(', ')}.</p></div>}
    {!live && known && <p className="cr-warnwhen">In effect on the map at {when(t)}, {day(t)}.</p>}
    {here.length > 0 ? <section className="cr-warnhere" aria-label="At your location"><div role="alert" className="banner" style={{ background: HAZARD_COLOR[here[0].kind] }}><Icon n="pin" /><p><b>You are inside {here.length > 1 ? `${here.length} of these areas` : 'this area'}</b><span>{here.map((h) => `${h.title}${h.emergency ? ', emergency' : ''}`).join('. ')}</span></p></div><ul>{here.map((h) => item(h, true))}</ul></section>
      : live && sure && (me ? <p className="cr-warnme"><Icon n="pin" />{gaps.length ? 'None of the outlines that loaded cover your location.' : 'No outline on this list covers your location.'}{loose.length > 0 && ` ${loose.length} more ${loose.length > 1 ? 'have' : 'has'} no outline, so check below.`}</p> : <button className="cr-btn wide" disabled={locating} onClick={() => startLocation()}><Icon n="pin" />{locating ? 'Finding your location' : 'Check my location'}</button>)}
    {kinds.length > 1 && <div className="cr-warnkinds" role="group" aria-label="Show warning types">{kinds.map(([k, n]) => <button key={k} aria-pressed={!off.has(k)} onClick={() => setOff((o) => { const x = new Set(o); if (!x.delete(k)) x.add(k); return x; })}><HazardIcon kind={k} /><span>{NAME[k]}</span><b>{n}</b></button>)}</div>}
    {hidden > 0 && <p className="cr-warnhid">{hidden} hidden by your choices above. <button className="cr-btn" onClick={() => setOff(new Set())}>Show all types</button></p>}
    {state === 'loading' && !known && <div className="cr-warnempty" role="status"><Supercell big /><p><b>Loading warnings</b></p></div>}
    {sure && !active.length && <div className="cr-warnempty"><Icon n="layers" />{near && outlined > 0 ? <><p><b>{gaps.length ? 'None of the warnings that loaded are in view' : 'No warnings in view'}</b>{outlined} {outlined > 1 ? 'are' : 'is'} in effect in other parts of the country.</p><button className="cr-btn" onClick={() => setNear(false)}>Show all {outlined}</button></> : <p><b>{gaps.length ? 'None among the warnings that loaded' : 'No warnings of the kinds below'}</b>{live ? 'Nothing listed is in effect right now.' : 'Nothing listed was in effect at the time on the map.'}</p>}</div>}
    {groups.map(group)}
    {loose.length > 0 && <details className="cr-warnloose" open={loose.some((h) => h.id === open) || undefined}><summary>{loose.length} without a map outline, anywhere in the country</summary><ul>{loose.map((h) => item(h, true))}</ul></details>}
    <News all={current} view={active} place={(h) => text(h).main || areaText(h.area)} live={live} sure={sure} />
    <div className="cr-warnfoot"><p>Shows tornado, thunderstorm, extreme wind, flood, marine, snow squall and dust storm warnings, special weather statements, and tornado and thunderstorm watches. Winter, heat, tropical and other warnings are at <a href="https://www.weather.gov" target="_blank" rel="noreferrer">weather.gov</a>.{live && at > 0 && ` Updated ${when(at)}.`}</p>
      <p>For decisions about your safety, follow official National Weather Service warnings. This view can lag or fail.</p></div></>;
}

/** A list that opens in full on request. */
function Places({ items }: { items: string[] }) {
  const [all, setAll] = useState(false), cut = items.length > 10 && !all;
  return <><ul className={items.some((x) => x.length > 26) ? 'places wide' : 'places'}>{(cut ? items.slice(0, 8) : items).map((x, i) => <li key={i}>{x}</li>)}</ul>{cut && <button className="cr-btn small" onClick={() => setAll(true)}>{items.length - 8} more places</button>}</>;
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h4>{title}</h4>{children}</section>;
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s), stop = (s: string) => (/[.!?:]$/.test(s) ? s : `${s}.`);

function Detail({ h, t, me, counties }: { h: Hazard; t: number; me: LL | null; counties: string }) {
  const [raw, setRaw] = useState(h.text || ''), [err, setErr] = useState(''), [full, setFull] = useState(false), [said, setSaid] = useState<[string, string]>(['', '']), [tries, setTries] = useState(0);
  const mi = useApp((s) => s.imperial), mode = useApp((s) => (lookingBack(s) ? 'archive' : s.mode)), station = useApp((s) => s.station);
  useEffect(() => {
    if (h.text) { setRaw(h.text); return; }
    if (!h.product) return;
    setRaw('');
    let dead = false; setErr('');
    productText(h.product).then((x) => { if (!dead) { setRaw(segmentFor(x, h.vtec)); requestAnimationFrame(() => reveal(h.id)); } }).catch((e) => { if (!dead) setErr(e.name === 'TimeoutError' ? 'The text archive did not answer in time.' : e.message); });
    return () => { dead = true; };
  }, [h.id, h.product, h.text, tries]);
  const p = useMemo(() => parseWarning(raw, h.action), [raw, h.action]), b = useMemo(() => bulletinOf(raw, h.action), [raw, h.action]);
  // The map draws the forecaster's storm track once the text has supplied it
  const motion = p.motion && { ...p.motion, t: p.motionAt && !h.text ? readingTime(p.motionAt, Date.parse((h.product ?? '').replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, '$1-$2-$3T$4:$5:00Z')) || h.begins) : undefined };
  useEffect(() => { if (motion && !h.track) { const add = (l: Hazard[]) => l.map((x) => (x.id === h.id ? { ...x, track: motion } : x)); set((s) => (lookingBack(s) && s.past ? { past: { ...s.past, list: add(s.past.list) } } : { hazards: add(s.hazards) })); } }, [p, h.id, h.track]);
  const track = p.motion ?? h.track, whole = [raw, h.action].filter(Boolean).join('\n\n'), rest = Math.max(0, Math.min(1, (h.ends - t) / Math.max(1, h.ends - h.begins))), color = HAZARD_COLOR[h.kind];
  const of = (...k: Block['kind'][]) => b.blocks.filter((x) => k.includes(x.kind)), what = of('what')[0], hazard = of('hazard')[0], lead = what ?? hazard, bare = !lead && !of('now', 'places').length;
  const outlook = b.blocks.filter((x) => x.kind === 'text' && /^(?:forecast|pron[oó]stico)/i.test(x.label)), told = of('when').filter((x) => !new RegExp(`^until ${localTime(h.ends, t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.?$`, 'i').test(x.text)), facts = [...(what && hazard ? [hazard] : []), ...of('source', 'impact')];
  const used = new Set<Block>([...of('alert', 'when', 'now', 'where', 'soon', 'places', 'source', 'impact'), ...(what ? of('what').slice(0, 1) : []), ...of('hazard').slice(0, 1), ...outlook]), other = b.blocks.filter((x) => !used.has(x)), lang = b.spanish ? 'es' : undefined, threats = threatsOf(h).map((x) => (x.name === 'Hail' && /^HAIL\.\.\.<\.75/m.test(raw) ? { ...x, value: 'Under 0.75 in' } : x)); // the archive's tag leaves out the "<"
  const where = of('where'), away = me && h.rings.length ? awayFrom(h.rings, me[0], me[1]) : null, dist = away !== null && (mi ? `${(away / 1.609344).toFixed(away < 16 ? 1 : 0)} miles` : `${away.toFixed(away < 10 ? 1 : 0)} km`), go = track && heading(track.dir), speed = track && (mi ? `${Math.round(track.kt * 1.15078)} mph` : `${Math.round(track.kt * 1.852)} km/h`);
  const tell = (k: string, s: string) => { setSaid([k, s]); setTimeout(() => setSaid(['', '']), 1800); }, copy = (k: string, s: string, ok: string) => navigator.clipboard.writeText(s).then(() => tell(k, ok), () => tell(k, 'Copy was blocked'));
  const share = () => { const url = `${location.origin}${location.pathname}#${station}${mode === 'live' ? '' : `-${new Date(t).toISOString().slice(0, 16).replace(/\D/g, '')}`}`, msg = [`${h.title}${h.emergency ? ', emergency' : ''}`, placeOf(h, counties).main, h.openEnd ? 'Until further notice' : `Until ${localTime(h.ends, t)} (${utcTime(h.ends, t)})`].filter(Boolean).join('. ') + '.'; if (navigator.share) navigator.share({ title: h.title, text: msg, url }).catch(() => {}); else void copy('share', `${msg} ${url}`, 'Copied'); };
  const block = (x: Block, i: number) => <div key={i} className={x.kind === 'headline' ? 'headline' : undefined}>{x.items && x.items.length > 1 ? <>{x.label && <h5>{x.label}</h5>}<Places items={x.items} /></> : <p>{x.label && <b>{sentence(x.label)}{x.kind === 'text' ? ': ' : ' '}</b>}<Prose lang={lang}>{x.text}</Prose></p>}</div>;
  return <div className="cr-warncard">
    {of('alert').map((x, i) => <p key={i} className="alert" style={{ background: color }}><Prose lang={lang}>{stop(x.text)}</Prose></p>)}
    {lead && <p className="lead"><Prose lang={lang}>{lead.text}</Prose></p>}
    {away !== null && <p className={away ? 'mine' : 'mine in'}><Icon n="pin" />{away ? `Your location is outside this outline, ${dist} from its edge.` : 'Your location is inside this area.'}</p>}
    <div className="span"><p><b>{leftText(h, t)}</b>{!h.openEnd && <span>Ends {localTime(h.ends, t)}</span>}</p>
      {!h.openEnd && <div className="life" role="img" aria-label={`${Math.round(rest * 100)}% of the time remains`}><i style={{ width: `${(1 - rest) * 100}%` }} /><u style={{ background: color }} /></div>}
      <p className="dim"><span>Since {localTime(h.begins, t, undefined, false)}</span>{!h.openEnd && <span>{utcTime(h.ends, t)}</span>}</p>
      {told.map((x, i) => <p key={i} className="told">{x.text}</p>)}</div>
    {!raw && !err && h.product && <p className="dim" role="status"><Say>Fetching the warning text.</Say></p>}
    {err && <p role="alert">{err} <button className="cr-btn" onClick={() => setTries(tries + 1)}>Try again</button></p>}
    {!raw && !h.product && <p className="dim">No text was archived for this warning.</p>}
    {b.actions.length > 0 && <section className="todo"><h4>What to do</h4>{b.actions.map((a, i) => <p key={i}><Prose lang={lang}>{a}</Prose></p>)}</section>}
    {(threats.length > 0 || track) && <dl className="threats">{threats.map((x) => <div key={x.name} className={x.strong ? 'strong' : undefined} style={x.strong ? { background: color } : undefined}><dt>{x.name}</dt><dd>{x.value}</dd></div>)}
      {track && go && <div><dt>Storm motion</dt><dd>{track.kt > 0 ? <><Arrow to={go.to} />{sentence(go.word)}, {speed}</> : 'Nearly still'}</dd></div>}</dl>}
    {facts.map((x, i) => <Part key={i} title={sentence(x.label.toLowerCase())}><p><Prose lang={lang}>{x.text}</Prose></p></Part>)}
    {of('now').length + outlook.length > 0 && <Part title="Latest report">{of('now').map((x, i) => <p key={i}><Prose lang={lang}>{x.text}</Prose></p>)}{outlook.map((x, i) => <p key={`o${i}`}><b>{x.label}: </b><Prose lang={lang}>{x.text}</Prose></p>)}</Part>}
    {of('soon').map((x, i) => <Part key={i} title={stop(sentence(x.label)).slice(0, -1)}>{x.times ? <ol className="soon">{x.times.map((q, j) => <li key={j}><b>{q.time}</b>{q.place}</li>)}</ol> : <p>{x.text}</p>}</Part>)}
    {(where.length > 0 || (!raw && counties)) && <Part title="Where">{where.length ? where.map((x, i) => (x.items ? <Places key={i} items={x.items} /> : <p key={i}>{x.text}</p>)) : <p>{areaText(counties, 12, true)}</p>}</Part>}
    {of('places').map((x, i) => <Part key={i} title={sentence(x.label)}>{x.items ? <Places items={x.items} /> : <p>{x.text}</p>}</Part>)}
    {other.length > 0 && (bare ? <section className="rest">{other.map(block)}</section> : <details className="rest"><summary>More from this bulletin</summary>{other.map(block)}</details>)}
    {b.notes.length > 0 && <section className="notes">{b.notes.map((a, i) => <p key={i}><Prose lang={lang}>{a}</Prose></p>)}</section>}
    <p className="dim">Issued by {b.office ? `National Weather Service ${b.office}` : /^[A-Z]{3}$/.test(h.office) ? `the National Weather Service, office ${h.office}` : h.office || 'the National Weather Service'}{b.issued ? `, ${b.issued}` : ''}.</p>
    <div className="acts"><button className="cr-btn" disabled={!h.rings.length} onClick={() => fit(h)}>Center on map</button>{raw && <button className="cr-btn" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Hide original' : 'Original text'}</button>}{raw && <button className="cr-btn" onClick={() => void copy('copy', whole, 'Copied')}>{said[0] === 'copy' ? said[1] : 'Copy text'}</button>}<button className="cr-btn" onClick={share}>{said[0] === 'share' ? said[1] : 'Share'}</button></div>
    {full && <pre tabIndex={0} aria-label="Original warning text">{whole}</pre>}
  </div>;
}
