import { useEffect, useRef } from 'react';
import { stormEvent } from '../data/events';
import { open, useApp } from '../state';
import { Hidden, IconButton } from './bits';
import { compact, words } from './mobile';

const set = useApp.setState;
/** Plain-language explanations, opened from any term with a dotted underline. */
export const GUIDE: Record<string, [title: string, text: string]> = {
  REF: ['Reflectivity', 'How strongly rain, hail or snow bounces the radar beam back, in dBZ. About 20 is light rain, 40 is heavy, and above 60 usually means hail. Start here to see where storms are.'],
  CREF: ['Composite reflectivity', 'The strongest echo found at any height above each spot. It shows storm cores that a single low tilt can miss, but part of it may be far above the ground.'],
  VELD: ['Velocity', 'Wind along the beam. Green blows toward the radar, red blows away. Strong green right beside strong red means rotation. Speeds that wrapped past the radar’s limit have been unfolded.'],
  SRV: ['Storm-relative velocity', 'Velocity with the storm’s own movement taken out, so a rotating storm shows a clean green and red pair. Set the storm motion in the Sounding panel.'],
  ROT: ['Rotation', 'How sharply the wind changes from side to side. Warm colors spin counterclockwise, the usual direction for tornadoes north of the equator. It measures shear and is not the same scale as NROT in other programs.'],
  SW: ['Spectrum width', 'How mixed the wind speeds are inside one sample. High values mean turbulence, storm edges, or less trustworthy velocity.'],
  VEL: ['Raw velocity', 'Velocity exactly as received. Fast winds can wrap around and show the opposite color. Use Velocity for the corrected version.'],
  RHO: ['Correlation', 'How similar the targets are in size and shape. Rain is near 1. Hail, melting snow, birds and lofted debris are lower. A low spot inside strong echo, right on rotation, can be tornado debris. Very big hail can score nearly as low.'],
  ZDR: ['Differential reflectivity', 'Whether targets are wide or tall. Big raindrops flatten and read 2 to 5 dB. Tumbling hail reads near 0.'],
  KDP: ['Specific phase', 'How much more flat raindrops slow the flat part of the beam than the upright part. High values mean very heavy rain, even when hail is mixed in.'],
  PHI: ['Differential phase', 'The whole gap between the flat and upright parts of the beam. Specific phase shows how fast it grows. It climbs as the beam passes through rain. Mostly useful for checking the other products.'],
  ET: ['Echo tops', 'Height of the highest echo of at least 18 dBZ. Taller storms usually have stronger updrafts. Tops are uncertain far from the radar, where the tilts spread apart.'],
  VIL: ['VIL', 'Vertically integrated liquid: how much water the whole column would hold if every echo were rain, in kg/m². High values suggest heavy rain or hail.'],
  VILD: ['VIL density', 'VIL divided by storm height. Above about 3.5 g/m³, large hail is more likely, whether the storm is tall or short.'],
  MEHS: ['Hail size', 'Largest hail expected, estimated from strong echo above the freezing level. An estimate from radar, not a measurement.'],
  POSH: ['Severe hail odds', 'Estimated chance of hail 0.75 inch (19 mm) or larger, from strong echo above the freezing level.'],
  HCA: ['Echo type', 'A best guess at what each echo is, from how it scatters both parts of the beam and how high it is. It is simplified, has not been checked against forecasters, and has no class for tornado debris, which mostly shows as unknown.'],
  HSWATH: ['Hail swath', 'The largest hail estimate at each place over the whole loop, so it shows the path hail may have taken. Load more scans to cover more time. It is an estimate from radar, not a measurement, and reads too low close to the radar. The national map around it always covers one hour.'],
  RSWATH: ['Rotation tracks', 'The strongest counterclockwise rotation at each place over the whole loop. A long, narrow track means rotation that lasted. It does not show that a tornado was on the ground. The national map around it always covers one hour.'],
  RAIN: ['Rain total', 'Rain added up over the loop, estimated from the lowest tilt. No rain gauges are used. Hail, melting snow and blocked beams make it wrong, and far from the radar the beam is above the rain. The national map around it always covers one hour.'],
  signatures: ['Storm signatures', 'Patterns that dual polarization radar shows in some strong storms, such as a tall column of big drops in an updraft. They are found automatically with simple rules that have not been verified. Many storms have none, and some are missed.'],
  tilt: ['Tilts', 'The radar spins at several upward angles, each called a tilt. Low tilts see near the ground, high tilts see the storm top. Each curve is the beam’s real path. Click one, or use the up and down arrow keys.'],
  scans: ['Scans', 'Each block is one full sweep of the sky, about every 4 to 7 minutes in stormy weather and up to 10 on quiet days. Bar height is the strongest storm in that scan. Click a block to jump to it, or press play to loop.'],
  spin: ['Spin', 'Half the difference between the strongest winds toward and away from the radar in a tight circulation, in knots. Above about 30 is notable and above 45 is strong. Weak or distant circulations are easy to miss.'],
  storms: ['Storms', 'Strong cores found automatically within 200 km of the selected radar and followed from scan to scan. Click one for trends, 3D and a slice.'],
  sounding: ['Sounding', 'Temperature, moisture and wind from the ground up. Balloons launch twice a day from about 90 US sites. The model version is a computer estimate that exists for every place and hour, and is used when no balloon site is within 400 km.'],
  skewt: ['Temperature plot', 'Height goes up the page. Red is temperature and green is dewpoint: where they touch, there is cloud. The dashed line is a lifted parcel of air from near the ground. Where it sits right of the red line, air rises on its own.'],
  hodo: ['Hodograph', 'Wind traced from the ground up. Distance from the center is speed. A long, curved line near the ground favors rotating storms.'],
  CAPE: ['CAPE', 'Fuel for storms, in J/kg. Under 1000 is weak, 1000 to 2500 is moderate, and above that is strong.'],
  CIN: ['CIN', 'The lid that keeps air from rising. Large negative values can hold storms back until something breaks through. Zero can also mean there is no storm energy at all.'],
  Freezing: ['Freezing level', 'Height where air reaches 0°C. Hail grows above it and melts below it. In winter air can cross 0°C more than once, and the highest crossing is shown.'],
  '−20°C': ['−20°C level', 'Hail grows fastest between the freezing level and here. Strong echo this high is a hail signal.'],
  'Shear 0–6 km': ['Deep shear', 'Wind change between the ground and 6 km. Above about 40 kt, storms can organize into supercells.'],
  'Shear 0–1 km': ['Low-level shear', 'Wind change in the lowest kilometer. Above about 20 kt makes tornadoes more likely when other conditions fit.'],
  'SRH 0–3 km': ['Storm-relative helicity, 3 km', 'Spin available to a storm in the lowest 3 km. More favors rotating storms, with no exact limit. Above about 250 suggests a higher tornado threat.'],
  'SRH 0–1 km': ['Storm-relative helicity, 1 km', 'Spin available close to the ground. Above 100 is a concern for tornadoes.'],
  motion: ['Storm motion', 'Direction storms come from and their speed. Right mover is the usual estimate for a rotating supercell. Without a sounding, a default from 240° at 30 kt is used.'],
  warnings: ['Warnings', 'A warning means the hazard is happening or about to. A watch means conditions are right for it. Outlines on the map can be clicked.'],
  alerts: ['Alerts', 'Tells you when a warning, rain, lightning, hail, strong wind or rotation may reach your places. Warnings come from the National Weather Service. Everything else is this app’s own estimate from radar and satellite, and can be wrong.'],
  national: ['National radar', 'Zoomed out, the map shows NOAA’s national composite, updated every 2 to 5 minutes. It covers reflectivity, correlation, differential reflectivity, rotation, echo tops, VIL and hail. Correlation and differential reflectivity come from the lowest height with data, up to 5 km. Rotation is the strongest in the lowest 2 km. NOAA makes none for velocity, spectrum width or phase. Zoomed in, the nearest radars fill in around the selected one. Storm markers, slices and 3D use the selected radar only.'],
  lightning: ['Lightning', 'Flashes seen from above by the GOES weather satellite. Positions are good to roughly 10 km, and cloud and ground flashes look the same. The Real 3D view draws a bolt at each of these places; its shape and height are made up.'],
  placefiles: ['Placefiles', 'Extra map layers in the format GRLevelX programs use, such as spotter positions. Paste an address or open a file.'],
  cache: ['Saved scans', 'Scans you have opened stay on this device so they load quickly next time. The oldest are removed as space runs out.'],
  volume: ['3D storm', 'The chosen square, rebuilt in three dimensions from every tilt. On the map, drag inside the square to move it and drag a corner to resize it.'],
  section: ['Slice', 'A side view along the line from A to B, from the ground to the storm top. Drag either end, or the line itself, on the map.'],
};
export function Term({ k, children }: { k: string; children: React.ReactNode }) {
  return <button type="button" className="cr-term" aria-haspopup="dialog" title={`What is ${GUIDE[k]?.[0] ?? k}?`} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(), on = useApp.getState().info; set({ info: on?.key === k ? null : { key: k, x: r.left, y: r.bottom } }); }}>{children}<Hidden>, what is this?</Hidden></button>;
}
export function InfoPop() {
  const info = useApp((s) => s.info), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!info) return; const el = ref.current!, w = el.offsetWidth, h = el.offsetHeight;
    if (!compact()) el.style.left = `${Math.max(8, Math.min(info.x, innerWidth - w - 8))}px`; if (!compact()) el.style.top = `${info.y + h + 14 > innerHeight ? Math.max(8, info.y - h - 26) : info.y + 6}px`;
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node) && !(e.target as Element).closest?.('.cr-term')) set({ info: null }); };
    addEventListener('pointerdown', off, true); addEventListener('keydown', off); return () => { removeEventListener('pointerdown', off, true); removeEventListener('keydown', off); };
  }, [info]);
  if (!info || !GUIDE[info.key]) return null;
  return <div className="cr-info" ref={ref} role="dialog" aria-label={GUIDE[info.key][0]} aria-live="polite"><b>{GUIDE[info.key][0]}</b><p>{words(GUIDE[info.key][1])}</p></div>;
}
export function Welcome() {
  const on = useApp((s) => s.intro); if (!on) return null;
  const e = stormEvent('moore-2013')!, done = () => set({ intro: false });
  return <section className="cr-welcome" aria-label="Getting started"><header><h2>New to weather radar?</h2><IconButton n="close" label="Close" quiet onClick={done} /></header>
    <ul><li>Colors show how hard it is raining. Red and pink are the strongest storms.</li><li>{words('Drag and scroll to look anywhere in the country. Nearby radars load as you go.')}</li><li>{words('Click anything on the map to find out what it is.')}</li><li>Words with a dotted underline open a short explanation.</li></ul>
    <div><button className="cr-btn primary" onClick={() => { done(); set({ learn: true }); }}>Learn to read radar</button><button className="cr-btn" onClick={() => { done(); void open({ mode: 'archive', station: e.station, until: e.until }); }}>See the Moore tornado</button><button className="cr-btn" onClick={() => { done(); set({ help: true }); }}>Map symbols</button></div></section>;
}
const S = (p: { children: React.ReactNode }) => <svg viewBox="0 0 26 26" aria-hidden="true" fill="none" strokeWidth="2.2" strokeLinecap="round">{p.children}</svg>;
export const SYMBOLS: [React.ReactNode, string, string][] = [
  [<S><path d="M13 6l6 12H7z" fill="var(--cloud)" /></S>, 'Radar site', 'Click to switch to it'],
  [<S><circle cx="13" cy="13" r="7" stroke="var(--cloud)" /></S>, 'Storm', 'Letter and number stay with it'],
  [<S><circle cx="13" cy="13" r="7" stroke="var(--cloud)" /><circle cx="13" cy="13" r="3.500" fill="var(--hail)" /></S>, 'Storm with hail', 'Bigger dot, bigger hail'],
  [<S><path d="M6 11a7.500 7.500 0 0113-3M20 15a7.500 7.500 0 01-13 3" stroke="var(--severe)" /></S>, 'Rotation', 'Yellow moderate, red strong, violet with debris'],
  [<S><path d="M3 20L22 6M10 11l3 5M16 7l3 5" stroke="var(--cloud)" /></S>, 'Storm path', 'A tick every 15 minutes'],
  [<S><path d="M7 7h12l-6 12z" fill="var(--tornado)" /></S>, 'Tornado report', 'From spotters and the public'],
  [<S><circle cx="13" cy="13" r="5" fill="var(--hail)" /></S>, 'Hail report', ''],
  [<S><rect x="8" y="8" width="10" height="10" fill="var(--severe)" /></S>, 'Wind report', 'Green for flooding and others'],
  [<S><path d="M13 6v14M6 13h14" stroke="#fff3b8" /></S>, 'Lightning', 'Fades over four minutes'],
  [<S><path d="M4 7l16-2 2 14-15 2z" stroke="var(--tornado)" /></S>, 'Warning area', 'Color shows the type'],
];
