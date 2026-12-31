/** Wind worked out from the radar itself: the profile above it, and arrows where two radars cross. */
import { hideDual, setRadarWind, useApp } from '../state';
import { DUAL_NOTE } from '../radar/dualdoppler';
import { IconButton, Say, Seg } from './bits';
import { useReturnFocus } from './mobile';

/** Chooses where the wind in the Sounding panel comes from. */
export function WindSource() {
  const on = useApp((s) => s.radarWind), v = useApp((s) => s.vad), busy = useApp((s) => s.vadBusy), drill = useApp((s) => s.drill);
  if (drill) return null;
  return <div className="wind-src"><Seg label="Wind from" value={on ? 'radar' : 'sounding'} options={[['sounding', 'Sounding wind'], ['radar', 'Radar wind']]} onChange={(x) => setRadarWind(x === 'radar')} />
    {on && <p className="dim" role="status">{busy ? <Say>Loading radar wind</Say> : !v ? 'Radar wind needs the whole scan.' : `${v.levels.length ? `Measured by this radar within 50 km of it, at ${v.levels.length} heights. Birds and insects can mislead it.` : 'This scan has too little echo near the radar to measure wind.'} ${v.notes.join(' ')}`}</p>}</div>;
}
/** Says what the arrows are, and at which height, for as long as they are on the map. */
export function DualBar() { return useApp((s) => !s.drill && !!(s.dual || s.dualNote)) ? <Bar /> : null; }
function Bar() {
  useReturnFocus();
  const d = useApp((s) => s.dual), note = useApp((s) => s.dualNote), h = useApp((s) => s.dualHeight), mi = useApp((s) => s.imperial), drill = useApp((s) => s.drill), alt = d?.base ?? 0;
  if (drill || (!d && !note)) return null; const name = (km: number) => (mi ? `${Math.round((km - alt) * 3.28084)} kft` : `${(km - alt).toFixed(1)} km`);
  return <section className="cr-note dualbar" aria-label="Wind from two radars"><header><b>Wind from two radars</b><IconButton n="close" label="Remove the wind arrows" quiet onClick={hideDual} /></header>
    {note && <p role="status"><Say>{note}</Say></p>}
    {d && !note && <><p>With {d.partner}, scans {Math.round(Math.abs(d.grid.apart) / 60)} min apart. {DUAL_NOTE} Faint arrows are less certain.</p><Seg label="Height above the radar" value={h} options={d.grid.heights.map((x, i) => [i, name(x)] as [number, string])} onChange={(dualHeight) => useApp.setState({ dualHeight })} /></>}</section>;
}
