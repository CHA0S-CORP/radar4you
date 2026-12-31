import { useEffect, useState } from 'react';
import '../styles/alerts.css';
import { chooseRadar, shownFrame, stormFrame, trackOf, useApp, viewTime, type Cell } from '../state';
import { startLocation } from '../location';
import { nearestRadar } from '../radar/nearest';
import { COVERS, HAIL, type Outlook } from '../alerts/outlook';
import { rangeAz } from '../radar/geo';
import { toXY } from '../alerts/eta';
import { PASS, passOf, type Storm } from '../alerts/storms';
import { KINDS, type Kind, type Notice } from '../alerts/kinds';
import { askToNotify, can, CANNOT, chime, onOpen, pop, readySound, source, type Can } from '../alerts/notify';
import { useAlerts } from '../alerts/store';
import { pushLost, pushNow, refreshPush, type PushCheck } from '../alerts/push';
import { PushAlerts } from './PushAlerts';
import { office } from '../alerts/decide';
import { clockSlow, places, SLOW, startAlerts } from '../alerts/watch';
import { about, at as named, clock, depth, far, hailSize, span, way, windSpeed } from '../alerts/words';
import { HAZARD_COLOR, hazardNotice, warningsHere } from '../render/overlay';
import { maps } from '../maps';
import { IconButton, Switch, Say } from './bits';
import { Term } from './guide';
import { fit } from './Warnings';

const set = useApp.setState, put = useAlerts.setState;
const fly = (at: [number, number], zoom = 9) => { const m = maps.find(Boolean); m?.easeTo({ center: [at[1], at[0]], zoom: Math.max(zoom, m.getZoom()), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450 }); };
/** Shows what an alert is about: the warning, the storm, or the place. */
export function openNotice(n: Pick<Notice, 'link' | 'place'>) {
  const s = useApp.getState(), h = n.link.hazard && s.hazards.find((x) => x.id === n.link.hazard), c = n.link.cell && stormFrame({ ...s, index: s.frames.length - 1 })?.cells?.find((x) => x.id === n.link.cell), p = places(s).find((x) => x.key === n.place);
  set({ chasing: false }); /* It would cover what is opened here */ if (s.frames.length) set({ index: s.frames.length - 1, playing: false });
  if (h) { set({ hazard: h.id, tab: 'warnings', follow: false }); fit(h); } else if (c) { set({ cell: c.id, tab: 'storms', follow: false }); fly([c.lat, c.lon]); } else { set({ tab: 'alerts' }); if (p) fly(p.at); }
}
const drop = (key?: string) => put((s) => ({ showing: key ? s.showing.filter((n) => n.key !== key) : [] }));

/** New alerts, over the map. Always on, whether or not browser notifications are. */
export function AlertBanner() {
  const all = useAlerts((s) => s.showing), hazards = useApp((s) => s.hazards); useEffect(() => { onOpen(openNotice); startAlerts(); const had = pushLost(); void refreshPush().then((c) => {
      const tell = (title: string, line: string) => put((s) => ({ showing: [{ key: 'push', kind: 'change', place: '', placeName: '', title, lines: [line], official: false, from: 'Radar4You', level: 2, t: Date.now(), link: {} }, ...s.showing.filter((n) => n.key !== 'push')] }));
      if (pushLost() && !had) tell('Warnings when this page is closed were turned off', 'This browser stopped allowing them. You can turn them on again in Alerts.'); else if (c.state === 'renew' || c.state === 'server') tell('Warnings when this page is closed are not working', 'Open Alerts to see why.');
    }); }, []);
  // Never cover the map's own "You are inside" and "Warnings are not updating" lines
  const top = useApp((s) => (s.layers.hazards ? (warningsHere(s).some((h) => h.kind !== 'river' && h.kind !== 'watch') ? 36 : 0) + (hazardNotice(s) || s.hazardGaps.length ? 33 : 0) : 0));
  const [more, setMore] = useState(false), list = [...all].sort((a, b) => b.level - a.level || +b.official - +a.official || b.t - a.t), seen = more ? list : list.slice(0, innerWidth < 760 ? 1 : 2), rest = list.length - seen.length;
  // Good news and small news leave on their own. Anything serious stays until it is read.
  useEffect(() => { const t = setInterval(() => put((s) => { const k = s.showing.filter((n) => n.level > 1 || Date.now() - n.t < 90000); return k.length === s.showing.length ? s : { showing: k }; }), 5000); return () => clearInterval(t); }, []);
  return <section className="al-stack" aria-label="Alerts" style={{ top: 74 + (top && top + 4) }}><div aria-live="polite" aria-relevant="additions">{seen.map((n) => <article key={n.key} role={n.level > 1 ? 'alert' : undefined} className={`al-note l${n.level}${n.official ? ' official' : ''}`} style={n.official && n.level > 1 ? { background: HAZARD_COLOR[hazards.find((h) => h.id === n.link.hazard)?.kind ?? 'severe'] } : undefined}>
    <button className="al-open" onClick={() => { drop(n.key); openNotice(n); }}><small>{source(n)}, {clock(n.t)}</small><b>{n.title}</b>{n.lines.map((l) => <span key={l}>{l}</span>)}</button><IconButton n="close" label={`Dismiss: ${n.title}`} quiet onClick={() => drop(n.key)} /></article>)}</div>
    {(rest > 0 || (more && list.length > 1)) && <p className="al-more"><button className="cr-btn" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `${rest} more`}</button><button className="cr-btn" onClick={() => drop()}>Dismiss all</button></p>}</section>;
}

/** What is coming to one place, worst first. */
export function sentences(o: Outlook, mi: boolean): { text: string; kind: 'official' | 'hot' | 'plain' }[] {
  const out: { text: string; kind: 'official' | 'hot' | 'plain' }[] = [], add = (text: string, kind: 'official' | 'hot' | 'plain' = 'plain') => out.push({ text, kind }), r = o.rain, here = named(o.place);
  if (o.blind) return out;
  for (const s of o.spins.filter((x) => x.debris).slice(0, 1)) add(`Possible tornado debris ${far(s.dist, mi)} to the ${way(s.az)}.`, 'hot');
  for (const s of o.spins.filter((x) => !x.debris && x.dist < 16).slice(0, 1)) add(`Rotation in a storm ${far(s.dist, mi)} to the ${way(s.az)}.`, 'hot');
  if (r?.state === 'raining') add(`Raining now.${r.end ? (r.end.more ? ' It may last an hour or more.' : r.end.to > 5 ? ` It should ease ${span([r.end.from, 0, r.end.to])}.` : ' It should ease soon.') : ''}`);
  else if (r?.eta && r.state === 'coming') add(`Rain ${span(r.eta)}, around ${about(o.t, r.eta[1])}.${r.end?.more ? ' It may last an hour or more.' : ''}`);
  else if (r?.eta && r.state === 'possible') add(`Rain is possible ${span(r.eta)}, but it could miss or fade.`);
  else if (r?.why === 'fading') add('Rain is nearby but fading quickly.');
  else if (r?.why === 'motion' || r?.why === 'few') add('There is rain in the area, but which way it is moving is not clear yet.');
  else if (r) add('No rain is headed here in the next hour, as far as radar can see. New storms can still form.');
  if (r && r.mm >= 25) add(`About ${depth(r.mm, mi)} of rain may fall within an hour. Watch for flooding.`, 'hot');
  if (o.hail && o.hail.p >= 0.4) add(`Hail possible ${o.hail.here ? 'now' : span(o.hail.eta)}, up to about ${hailSize(o.hail.peak, mi)}.`, 'hot');
  if (o.wind) add(`Strong wind ${span(o.wind.eta)}, about ${windSpeed(o.wind.speed, mi)} or more just above the ground.`, 'hot');
  if (o.light?.close) add(`Lightning within ${mi ? '10 miles' : '16 km'} in the last 10 minutes.`, 'hot'); else if (o.light?.about) add(`Lightning about ${far(o.light.nearest!, mi)} from ${here}${o.light.trend === 'closer' ? ', getting closer' : o.light.trend === 'away' ? ', moving away' : ''}.`);
  return out;
}
function PlaceCard({ o, driving }: { o: Outlook; driving: boolean }) {
  const mi = useApp((s) => s.imperial), station = useApp((s) => s.station), better = o.blind ? nearestRadar(o.place.at) : null, lines = sentences(o, mi);
  return <article className="al-place"><button className="al-name" onClick={() => fly(o.place.at)}><b>{o.place.name}</b><small>{o.scan ? `Scan from ${clock(o.scan)}` : ''}</small></button>
    {o.warnings.map((h) => <button key={h.id} className="al-warn" style={{ background: HAZARD_COLOR[h.kind] }} onClick={() => openNotice({ place: o.place.key, link: { hazard: h.id } })}><b>{h.emergency ? 'EMERGENCY: ' : ''}{h.title}</b><span>{office(h)}. {h.openEnd ? 'Until further notice' : `Until ${clock(h.ends)}`}.</span></button>)}
    {!o.sure && <p className="hot" role="status">Official warnings could not be checked just now. Look at weather.gov.</p>}
    {lines.length > 0 && <><small className="al-src">{o.light && (o.light.close || o.light.about) ? 'Radar and satellite estimate' : 'Radar estimate'}</small><ul>{lines.map((l) => <li key={l.text} className={l.kind}>{l.text}</li>)}</ul></>}
    {o.sure && !o.warnings.length && <p className="dim">No official warning, watch or statement of the kinds shown in Warnings covers this place right now.</p>}
    {driving && o.place.me && <p className="dim">You are moving, so these times only hold for where you are now.</p>}
    {o.blind && <p>{o.blind} {o.sure ? 'Official warnings are still checked. ' : ''}{better && better.id !== station && better.d <= COVERS && <button className="cr-btn" onClick={() => void chooseRadar(better.id)}>Use {better.id}</button>}</p>}</article>;
}
export function Alerts() {
  const s = useAlerts(), me = useApp((x) => x.me), markers = useApp((x) => x.markers), chase = useApp((x) => x.chase || x.locating), driving = useApp((x) => (x.gps?.speed ?? 0) > 5), [state, setState] = useState<Can>(can), [said, setSaid] = useState(''), [closed, setClosed] = useState(pushNow), [check, setCheck] = useState<PushCheck | null>(null);
  const ask = () => { setClosed(pushNow()); setCheck(null); void refreshPush().then((c) => { setClosed(pushNow()); setCheck(c); }); }; useEffect(ask, []);
  useEffect(() => { const f = () => setState(can()); f(); addEventListener('focus', f); return () => removeEventListener('focus', f); }, []);
  const list = places({ me, markers }), on = s.notify && state === 'ok', kind = (k: Kind, v: boolean) => put((x) => ({ kinds: { ...x.kinds, [k]: v } }));
  const turn = async (v: boolean) => { setSaid(''); if (!v) { put({ notify: false }); return; } const c = await askToNotify(); setState(c); if (c === 'ask') setSaid('The browser did not give permission. You can try again.'); };
  return <><header><h2><Term k="alerts">Alerts</Term></h2></header>
    <p className="al-first">{closed && check?.state === 'on' ? 'With this page closed, only the official warnings you chose below can reach you. All alerts can be late or miss things.' : 'Alerts only work while this page is open, and they can be late or miss things.'} Keep phone emergency alerts on, and a NOAA Weather Radio if you can. Those come first.</p>
    {s.paused && <p className="pad" role="status">{s.paused}</p>}
    {!s.paused && s.outlooks.map((o) => <PlaceCard key={o.place.key} o={o} driving={driving} />)}
    {!s.paused && list.length > 0 && !s.outlooks.length && <p className="pad dim" role="status">{list.every((p) => s.off.includes(p.key)) ? 'Every place is switched off below.' : <Say>Checking your places.</Say>}</p>}
    <header><h2>Watched places</h2><button className="cr-btn" onClick={() => set({ tool: 'marker' })}>Add on map</button></header>
    <div className="pad">{list.map((p) => <Switch key={p.key} on={!s.off.includes(p.key)} set={(v) => put((x) => ({ off: v ? x.off.filter((k) => k !== p.key) : [...x.off, p.key] }))}>{p.name}</Switch>)}
      {!list.length && <p className="dim">Nothing is being watched yet. Turn on your location, or add a marker for home, school or work.</p>}
      {!me && <button className="cr-btn" disabled={chase} onClick={() => startLocation()}>{chase ? 'Finding you' : 'Use my location'}</button>}<p className="dim">{closed ? 'Your places stay on this device, except the rough area you chose for warnings when this page is closed.' : 'Your places stay on this device.'}</p></div>
    <header><h2>How to tell you</h2></header>
    <div className="pad"><Switch on={on} set={(v) => void turn(v)} hint="Shows alerts even when you are in another tab or app">Browser notifications</Switch>
      {state !== 'ok' && state !== 'ask' && <p className="cr-note" role="status">{CANNOT[state]}</p>}{said && <p role="status">{said}</p>}
      <Switch on={s.sound} set={(v) => { put({ sound: v }); if (v) { readySound(); chime(false); } }}>Sound</Switch>
      {'vibrate' in navigator && <Switch on={s.vibrate} set={(v) => { put({ vibrate: v }); if (v) navigator.vibrate(200); }} hint="On phones that allow it">Vibrate</Switch>}
      <Switch on={s.quiet.on} set={(v) => put({ quiet: { ...s.quiet, on: v } })} hint="No sound or notifications, except official tornado warnings, extreme wind warnings and emergencies">Quiet hours</Switch>
      {s.quiet.on && <div className="al-hours"><label>From<input className="cr-input" type="time" required value={s.quiet.from} onChange={(e) => e.target.value && put({ quiet: { ...s.quiet, from: e.target.value } })} /></label><label>To<input className="cr-input" type="time" required value={s.quiet.to} onChange={(e) => e.target.value && put({ quiet: { ...s.quiet, to: e.target.value } })} /></label></div>}
      {on && <button className="cr-btn" onClick={() => void pop({ key: 'test', kind: 'rain', place: '', placeName: '', title: 'Test alert from Radar4You', lines: ['Not a real alert. This is how one will look.'], official: false, level: 1, t: Date.now(), link: {} }).then((ok) => setSaid(ok ? 'Test sent. If you did not see it, check your device’s notification settings.' : 'The browser would not show it.'))}>Send a test</button>}</div>
    <PushAlerts list={list} now={closed} check={check} changed={ask} />
    <header><h2>What to tell you about</h2></header>
    <div className="pad"><h3 className="al-h">From the National Weather Service</h3>{KINDS.filter((k) => k.official).map((k) => <Switch key={k.id} on={s.kinds[k.id]} set={(v) => kind(k.id, v)} hint={k.hint}>{k.label}</Switch>)}
      <h3 className="al-h">Estimates by this app</h3>{KINDS.filter((k) => !k.official).map((k) => <Switch key={k.id} on={s.kinds[k.id]} set={(v) => kind(k.id, v)} hint={k.hint}>{k.label}</Switch>)}</div>
    {s.past.length > 0 && <><header><h2>Earlier alerts</h2><button className="cr-btn" onClick={() => put({ past: [] })}>Clear</button></header><ul className="al-past">{s.past.map((n, i) => <li key={`${n.key}${n.t}${i}`}><small>{clock(n.t)}, {source(n)}</small>{n.title}</li>)}</ul></>}
    <p className="pad dim">Estimates come from following storms on radar. In tests on past storms, when rain did come, it came inside the range shown about 8 times in 10. A storm that forms right over you gives no notice at all. Rotation and hail are much harder to predict. Never wait for this app before you take shelter.</p></>;
}

/** When one storm gets to your places, for the storm card and the map card. */
export function StormReach({ c, brief }: { c: Cell; brief?: boolean }) {
  const me = useApp((s) => s.me), markers = useApp((s) => s.markers), live = useApp((s) => s.mode === 'live'), now = useApp((s) => (s.mode === 'live' ? s.now : shownFrame(s)?.info?.time ?? viewTime(s))), info = useApp((s) => stormFrame(s)?.info), slow = useApp((s) => clockSlow(s, s.now)), mi = useApp((s) => s.imperial), frames = useApp((s) => s.frames);
  const list = places({ me: live ? me : null, markers }); if (!info || !c.id || !list.length) return null; const seen = trackOf({ ...useApp.getState(), frames }, c.id).filter((h) => h.t <= info.time).length;
  const st: Storm = { id: c.id, at: toXY(info.site, c.lat, c.lon), uv: c.u === undefined || c.v === undefined ? undefined : { u: c.u, v: c.v }, t: c.t ?? info.time, seen, area: c.area, mehs: c.mehs, posh: c.posh, vrot: c.vrot, rot: c.rot, debris: c.debris, dbz: c.dbz };
  const rows = list.map((p) => ({ p, d: rangeAz(p.at[0], p.at[1], c.lat, c.lon).s, r: passOf(st, toXY(info.site, ...p.at), now) })).filter((x) => x.d < 200).sort((a, b) => (a.r.eta?.[1] ?? 999) - (b.r.eta?.[1] ?? 999) || a.d - b.d).slice(0, brief ? 1 : 3); if (!rows.length) return null;
  if (slow) return <p className="al-reach">{SLOW}</p>;
  if (live && now - info.time > 20 * 60000) return <p className="al-reach">This scan is too old to say when the storm arrives.</p>;
  const out = rows.filter((x) => x.r.how === 'miss' && !x.r.yet), carries = [c.mehs >= HAIL && 'hail', c.vrot >= 15 && c.rot > 0.7 && 'rotation'].filter(Boolean).join(' and '), when = (e: [number, number, number]) => (live ? `${span(e)}, around ${about(now, e[1])}` : `${span(e).replace(/^in /, '')} after this scan`);
  return <div className="al-reach">{rows.filter((x) => x.r.how !== 'miss' || x.r.yet).map(({ p, r }) => <p key={p.key}>{r.how === 'here' ? <>Over <b>{named(p)}</b> now.</> : r.yet === 'later' ? <>Heading toward <b>{named(p)}</b>, but more than {PASS.horizon} minutes away. That is too far ahead to give a time.</> : r.how === 'unsure' ? <>Its path is not clear yet, so there is no arrival time for <b>{named(p)}</b>.</> : r.how === 'over' && r.eta ? <>May reach <b>{named(p)}</b> {when(r.eta)}{carries && `. It may bring ${carries}`}.</> : r.how === 'near' && r.eta ? <>May pass within about {far(r.miss, mi)} of <b>{named(p)}</b> {when(r.eta)}.</> : <>Hardly moving, {far(r.dist, mi)} from <b>{named(p)}</b>.</>}</p>)}{out.length > 0 && <p>Its core looks set to miss <b>{out.map((x) => named(x.p)).join(' and ')}</b>. Its rain can still arrive, and storms can turn.</p>}{!brief && <small>Radar estimate, if the storm holds together. About 1 in 3 fade or turn first.</small>}</div>;
}
