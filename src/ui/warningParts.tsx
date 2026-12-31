/** Pieces for showing a warning anywhere in the app: its symbol, its outline, its flags, and a row for lists. */
import { memo, useMemo, type ReactNode } from 'react';
import type { Hazard, HazardKind } from '../data/hazards';
import { flagsOf, plainTags } from '../data/warningView';
import { linked } from '../data/bulletin';
import { HAZARD_COLOR } from '../render/overlay';
import { Hidden } from './bits';

const GLYPH: Record<HazardKind, string> = {
  tornado: 'M4 5h16M6.500 9h12M9 13h8M10.500 17h4.500M12 21h1.500', wind: 'M3 9h11a2.800 2.800 0 10-2.800-2.800M3 13h15.500a2.800 2.800 0 11-2.800 2.800M3 17h7.500a2.200 2.200 0 11-2.200 2.200',
  severe: 'M7 14a4 4 0 01.200-8 5 5 0 019.400 1.200A3.500 3.500 0 0117 14M12.500 11l-3 5h4.500l-2.500 5', flood: 'M4 11l8-6.500 8 6.500M7 9v4.500M17 9v4.500M3 17c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0M3 21c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0',
  river: 'M3 7c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0M3 12.500c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0M3 18c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0 3-1.500 4.500 0 3 1.500 4.500 0', marine: 'M12 4v11M12 5l6 8h-6M12 7l-4.500 6H12M4 16h16l-2.500 4h-11z',
  snow: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500', dust: 'M4 8h9M16 8h4M4 12h3M10 12h10M4 16h10M17 16h3M7 20h8M8 4h8', watch: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 100-6 3 3 0 000 6z', other: 'M4 5h16v11h-9l-4 4v-4H4zM8 9h8M8 12h5',
};
export const HazardIcon = ({ kind }: { kind: HazardKind }) => <svg className="cr-hazicon" viewBox="0 0 24 24" aria-hidden="true" style={{ color: HAZARD_COLOR[kind] }}><path d={GLYPH[kind]} /></svg>;

const S = 44, PAD = 4, paths = new WeakMap<Hazard['rings'], { d: string; put: (lat: number, lon: number) => [number, number] }>();
function pathOf(rs: Hazard['rings']) {
  let p = paths.get(rs); if (p) return p;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity; for (const r of rs) for (const [x, y] of r) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const kx = Math.cos((((s + n) / 2) * Math.PI) / 180), k = (S - 2 * PAD) / Math.max((e - w) * kx, n - s, 1e-6), put = (lat: number, lon: number): [number, number] => [S / 2 + (lon - (w + e) / 2) * kx * k, S / 2 - (lat - (s + n) / 2) * k];
  const step = Math.max(1, Math.ceil(rs.reduce((t, r) => t + r.length, 0) / 260));
  p = { put, d: rs.map((r) => `M${r.filter((_, i) => i % step === 0 || r.length < 8).map(([x, y]) => put(y, x).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`).join('') }; paths.set(rs, p); return p;
}
/** The warning's own outline, drawn as it is on the map, so rows with the same title look different and match the map. */
export const HazardShape = memo(function HazardShape({ h, me, solid }: { h: Hazard; me?: [number, number] | null; solid?: boolean }) {
  const c = solid ? '#141726' : HAZARD_COLOR[h.kind];
  if (!h.rings.length) return <span className="cr-hazshape"><HazardIcon kind={h.kind} /></span>;
  const p = pathOf(h.rings), at = me && p.put(me[0], me[1]);
  return <svg className="cr-hazshape" viewBox={`0 0 ${S} ${S}`} aria-hidden="true"><path d={p.d} fill={c} fillOpacity={solid ? 0.18 : 0.2} fillRule="evenodd" stroke={c} strokeWidth={h.kind === 'tornado' || h.kind === 'wind' || h.emergency ? 2.6 : 1.8} strokeLinejoin="round" strokeDasharray={h.kind === 'flood' || h.kind === 'river' ? '4 2.6' : undefined} />{at && <circle cx={at[0]} cy={at[1]} r="3.6" fill="#e9ebf5" stroke="#141726" strokeWidth="1.6" />}</svg>;
});
/** Filled labels for the few warnings that are worse than the rest. */
export const HazardFlags = ({ h, skip }: { h: Hazard; skip?: string }) => { const l = flagsOf(h).filter((f) => f !== skip); return l.length ? <span className="cr-hazflags">{l.map((f) => <b key={f} style={{ background: HAZARD_COLOR[h.kind] }}>{f}</b>)}</span> : null; };

export interface RowProps { h: Hazard; place: string; towns?: string; left: string; end: string; open?: boolean; me?: [number, number] | null; onPick: (h: Hazard) => void; /** Shows the title as well, for lists that are not grouped by it. */ titled?: boolean }
/** One warning in a list. Only text that changed is drawn again, so hundreds stay quick. */
export const WarningRow = memo(function WarningRow({ h, place, towns, left, end, open, me, onPick, titled }: RowProps) {
  const tags = plainTags(h);
  return <button className={`cr-warnrow${h.emergency ? ' worst' : ''}`} style={h.emergency ? { background: HAZARD_COLOR[h.kind] } : undefined} aria-expanded={open} onClick={() => onPick(h)}>
    <HazardShape h={h} me={me} solid={h.emergency} />
    <span className="what">{titled ? <strong>{h.title}</strong> : <Hidden>{h.title}: </Hidden>}{h.emergency && titled && <Hidden>, emergency</Hidden>}<span className={titled ? undefined : 'name'}>{place || h.office || 'Place not given'}</span></span>
    {!open && <span className="till"><b>{left}</b>{!h.openEnd && <small>{end}</small>}</span>}
    {(towns || tags) && <span className="extra">{tags && <span>{tags}</span>}{towns && <small>{towns}</small>}</span>}
    <HazardFlags h={h} skip={titled ? undefined : 'Emergency'} />
  </button>;
});
/** Official text with its web addresses made into links. Never treated as HTML. */
export function Prose({ children, lang }: { children: string; lang?: string }) {
  const bits = useMemo(() => linked(children), [children]);
  return <span lang={lang}>{bits.map((b, i): ReactNode => (typeof b === 'string' ? b : <a key={i} href={b.href} target="_blank" rel="noreferrer">{b.text}</a>))}</span>;
}
/** An arrow the way the storm is going. */
export const Arrow = ({ to }: { to: number }) => <svg className="cr-hazarrow" viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${to}deg` }}><path d="M12 21V4M5.500 10.500L12 4l6.500 6.500" /></svg>;
