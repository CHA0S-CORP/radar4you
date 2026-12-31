import '../styles/chase.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ageText, chase, CHASE, farFrom, gapText, isMinor, type ChaseView, type Closest, type StormView } from '../chase';
import { office } from '../alerts/decide';
import { COVERS } from '../alerts/outlook';
import { PASS } from '../alerts/storms';
import { clockSlow, SLOW, warningsKnown } from '../alerts/watch';
import { about, clock, far, hailSize, span, way, windSpeed } from '../alerts/words';
import { stationById } from '../data/archive';
import { startLocation } from '../location';
import { nearestRadar } from '../radar/nearest';
import { HAZARD_COLOR } from '../render/overlay';
import { chooseRadar, open, siteOf, trackOf, useApp } from '../state';
import { Icon, Say } from './bits';
import { useReturnFocus } from './mobile';

const set = useApp.setState, MIN = 60000;
/** Time for this panel. The app's own clock moves every half minute, which is slow for an age in large type. */
function useNow() {
  const [now, put] = useState(Date.now);
  useEffect(() => { const f = () => put(Date.now()), t = setInterval(f, 5000); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); }; }, []);
  return now;
}
/** Storms around the person, large enough to read at arm's length. Everything is worked out on the device. */
export function Chase({ onClose }: { onClose: () => void }) {
  const now = useNow(), ref = useRef<HTMLElement>(null), s = useApp(), mi = s.imperial; useReturnFocus(); useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const slow = clockSlow(s, now), sure = warningsKnown(s, now) && !slow;
  // The newest scan with storms, not the one on the map: a loop may be playing
  const view = useMemo(() => {
    const f = s.mode === 'live' ? [...s.frames].reverse().find((x) => x.cells && x.info) : undefined;
    return chase({ now, me: s.me, gps: s.gps, picked: s.cell, hazards: s.hazards, sure, slow, scan: f ? { time: f.info!.time, storms: f.cells!.map((c) => ({ ...c, seen: c.id ? trackOf(useApp.getState(), c.id).filter((h) => h.t <= f.info!.time).length : 1 })) } : null });
  }, [now, s.me, s.gps, s.cell, s.hazards, s.frames, s.mode, sure, slow]);
  const off = s.drill || s.lesson ? 'Hidden while you practice. Finding the danger is your job.' : null;
  return <section className="chase" ref={ref} tabIndex={-1} aria-label="Chase mode" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
    <header><h2>Chase mode</h2><button className="ch-close" aria-label="Close chase mode" onClick={onClose}><Icon n="close" /></button></header>
    <p className="ch-safe"><b>For a passenger. The driver should not use this.</b> Radar data is minutes old, so storms are not exactly where they are shown.</p>
    {off ? <p className="ch-note">{off}</p> : s.mode !== 'live' ? <div className="ch-note"><p>You are looking at past storms. Chase mode needs live radar.</p><button className="ch-btn" onClick={() => void open({ mode: 'live' })}>Go to live radar</button></div> : <Live v={view} mi={mi} now={now} slow={slow} />}
  </section>;
}
function Live({ v, mi, now, slow }: { v: ChaseView; mi: boolean; now: number; slow: boolean }) {
  const locating = useApp((s) => s.locating), station = useApp((s) => s.station), me = useApp((s) => s.me), loading = useApp((s) => s.frames.some((f) => f.state === 'loading' || f.state === 'queued')), site = useApp((s) => s.frames.find((f) => f.info)?.info?.site), gaps = useApp((s) => s.hazardGaps);
  const away = me ? farFrom(me, site ?? siteOf(station)) : 0, blind = !!me && away > (stationById(station)?.kind === 'T' ? 85 : COVERS), better = blind ? nearestRadar(me!) : null;
  const gone = v.radar === 'gone' || v.radar === 'none';
  return <>
    <div className="ch-ages">
      <div data-bad={v.radar === 'ok' ? undefined : v.radar === 'old' ? 'some' : 'very'}><span>Radar</span><b>{v.radar === 'none' ? (loading ? 'loading' : 'no data') : v.radar === 'unknown' ? 'age unknown' : ageText(v.radarAge)}</b></div>
      <div data-bad={v.here === 'ok' ? undefined : v.here === 'old' ? 'some' : 'very'}><span>Your position</span><b>{v.here === 'none' ? (locating ? 'finding' : 'off') : ageText(v.hereAge)}</b></div>
    </div>
    {slow && <p className="ch-note" role="status">{SLOW}</p>}
    {v.here === 'none' ? <div className="ch-note"><p><Say>{locating ? 'Finding your position' : 'Chase mode needs your position. It stays on this device.'}</Say></p>{!locating && <button className="ch-btn" onClick={() => startLocation()}>Turn on location</button>}</div> : <>
      <Warned v={v} mi={mi} now={now} gaps={gaps} />
      {v.here !== 'ok' && <p className="ch-note" role="status">{v.here === 'lost' ? 'Your position is too old to say how close a storm will come. Distances are from where you last were.' : 'Your position has not updated for a while. Distances are from where you last were.'}</p>}
      {v.here === 'ok' && v.slack > 2 && <p className="ch-note">Your position is only known to about {far(v.slack, mi)}.</p>}
      {blind && <div className="ch-note"><p>You are {far(away, mi)} from the radar on screen, {station}. Storms near you may be missing.</p>{better && better.id !== station && better.d <= COVERS && <button className="ch-btn" onClick={() => void chooseRadar(better.id)}>Use {better.id}</button>}</div>}
      {v.radar === 'stale' && <p className="ch-note" role="status">This scan is too old to say where storms are now. They are shown where they were last seen.</p>}
      {v.radar === 'gone' && <p className="ch-note" role="status">There has been no new full scan from {station} for over {CHASE.radarGone} minutes, so storms are not shown.</p>}
      {v.radar === 'none' && <p className="ch-note" role="status"><Say>{loading ? 'Waiting for the first full scan' : `No full scan from ${station} yet.`}</Say></p>}
      {!gone && (v.storms.length ? <ol className="ch-storms">{v.storms.map((s, i) => <li key={s.id || i}><StormCard s={s} mi={mi} now={now} /></li>)}</ol> : <p className="ch-note">No strong storms found within {far(CHASE.range, mi)} of you{blind ? ', but this radar cannot see your area well' : ''}. New ones can form between scans.</p>)}
      {v.more > 0 && <p className="ch-small">{v.more} more within {far(CHASE.range, mi)}, farther away.</p>}
      {v.storms.length > 0 && <p className="ch-small">Closest approach is straight-line geometry, not a route. It assumes each storm keeps its speed and direction. Storms turn, grow and fade. Distances are to the middle of a storm, and its edge is closer.</p>}
    </>}
  </>;
}
function Warned({ v, mi, now, gaps }: { v: ChaseView; mi: boolean; now: number; gaps: string[] }) {
  const where = v.here === 'ok' ? 'You are inside' : 'Your last position is inside', none = v.sure && !v.warnings.some((h) => !isMinor(h)) && !v.doubt.length && !(v.edge && v.edge.dist <= v.slack), at = v.here === 'ok' ? 'here' : 'at your last position';
  return <div className="ch-warned" role="status">
    {!v.sure && <p className="ch-in unknown"><b>Warnings could not be checked</b><span>You may be inside one. Look at weather.gov.</span></p>}
    {v.warnings.map((h) => <button key={h.id} className={`ch-in${isMinor(h) ? ' minor' : ''}`} style={isMinor(h) ? { borderColor: HAZARD_COLOR[h.kind] } : { background: HAZARD_COLOR[h.kind] }} onClick={() => set({ hazard: h.id, tab: 'warnings' })}><small>{where}</small><b>{h.emergency ? 'EMERGENCY: ' : ''}{h.title}</b><span>{h.openEnd ? 'Until further notice' : `Until ${clock(h.ends)}, ${Math.max(1, Math.round((h.ends - now) / MIN))} min left`}. {office(h)}.</span></button>)}
    {v.doubt.map((h) => <p key={h.id} className="ch-in unknown"><b>{h.title} {at}</b><span>{h.ends <= now ? `It was due to end at ${clock(h.ends)}` : `It is due to start at ${clock(h.begins)}`} by the clock on this device, but it is on the official list now. Look at weather.gov.</span></p>)}
    {none && (v.loose ? <p className="ch-in unknown"><b>Not every warning could be checked</b><span>{v.loose === 1 ? '1 warning has' : `${v.loose} warnings have`} no outline, so it is not clear where {v.loose === 1 ? 'it applies' : 'they apply'}. Look at weather.gov.</span></p>
      : <p className="ch-in none"><b>No tornado, thunderstorm or flash flood warning {at}</b><span>{gaps.length ? `Not loaded: ${gaps.join(', ')}. ` : ''}Storms can be dangerous before one is issued.</span></p>)}
    {v.sure && <p className="ch-small">Winter, high wind, coastal, heat, tropical and other warnings are not checked here. Look at weather.gov.</p>}
    {v.edge && <p className="ch-edge">{v.edge.dist <= v.slack ? 'You may be inside' : `${far(v.edge.dist, mi)} from the edge of`} a <b>{v.edge.h.title}</b>{v.edge.dist <= v.slack ? '. Your position is not exact enough to tell' : ''}.</p>}
  </div>;
}
const WORD = { here: 'Over you now', away: 'Moving away', still: 'Distance hardly changing', unsure: 'Path not clear yet', old: 'Data too old to say', later: `More than ${PASS.horizon} min away` };
const Near = ({ label, c, mi, now }: { label: string; c: Closest; mi: boolean; now: number }) => <span className="ch-near"><span>{label}</span>{c.how === 'passing' ? <><b>{gapText(c.gap!, mi)}</b><em>{span(c.eta!)}, around {about(now, c.eta![1])}</em></> : <b>{WORD[c.how]}</b>}</span>;
const SIDE = { ahead: 'ahead of you', right: 'to your right', behind: 'behind you', left: 'to your left' };
function StormCard({ s, mi, now }: { s: StormView; mi: boolean; now: number }) {
  const deg = (n: number) => `${Math.round(n) % 360}°`, inside = s.core === 'here', r = s.rotation;
  return <button className="ch-storm" aria-pressed={s.picked} onClick={() => set({ cell: s.picked ? null : s.id || null })}>
    <span className="ch-top"><strong>Storm {s.id || 'without a name'}{s.picked && <small> chosen</small>}</strong><small>{s.last ? 'Last seen, ' : 'Seen '}{Number.isFinite(s.age) ? (s.age < 1 ? 'under 1 min ago' : `${Math.floor(s.age)} min ago`) : 'at an unknown time'}</small></span>
    <span className="ch-far"><svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${Math.round(s.az)}deg` }}><path d="M12 2l7 19-7-5-7 5z" /></svg><b>{inside ? 'Here' : far(s.dist, mi)}</b>{!inside && <span>{way(s.az)}, {deg(s.az)}{s.side && <><br />{SIDE[s.side]}</>}</span>}</span>
    {(s.debris || r || s.hail !== null) && <span className="ch-flags">{s.debris && <i className="max">Possible tornado debris</i>}{r && <i className="max">Rotation, {far(r.dist, mi)} {way(r.az)}</i>}{s.hail !== null && <i>Hail, up to about {hailSize(s.hail, mi)}</i>}</span>}
    <span className="ch-move">{s.motion ? s.motion.speed < PASS.slow ? 'Hardly moving' : <>Moving {way(s.motion.toward)} ({deg(s.motion.toward)}) at about <b>{windSpeed(s.motion.speed, mi)}</b></> : 'Movement needs more scans'}</span>
    {!inside && <span className="ch-pass"><Near label={s.going ? 'Closest if you stop here' : 'Closest if you stay here'} c={s.stay} mi={mi} now={now} />{s.going && <Near label="Closest if you keep going straight" c={s.going} mi={mi} now={now} />}</span>}
  </button>;
}
