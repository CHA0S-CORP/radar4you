import type { ReactNode } from 'react';
const PATHS: Record<string, string> = {
  play: 'M7 4.5v15l12-7.5z', replay: 'M4 4.5v5h5M4.6 9.5A8 8 0 1 1 4 13.5', pause: 'M8 5v14M16 5v14', back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', section: 'M3 19h18M4 15c3-9 6-9 8-5s5 3 8-4', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  ruler: 'M4 16L16 4l4 4L8 20zM8 12l2 2M11 9l2 2M14 6l2 2', pin: 'M12 21c5-6 7-8.500 7-12a7 7 0 10-14 0c0 3.500 2 6 7 12zM12 11.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z', me: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 16a4 4 0 100-8 4 4 0 000 8z', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 16.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7z', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h16',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', help: 'M9 9a3 3 0 115 2c-1.500 1-2 1.500-2 3M12 17.500v.1', close: 'M6 6l12 12M18 6L6 18', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7', grow: 'M9 4H4v5M15 20h5v-5M4 4l6 6M20 20l-6-6', shrink: 'M10 5v5H5M14 19v-5h5M4 4l6 6M20 20l-6-6', date: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', tools: 'M4 7h16M4 12h16M4 17h10', one: 'M4 5h16v14H4z', two: 'M4 5h16v14H4zM12 5v14', four: 'M4 5h16v14H4zM12 5v14M4 12h16', list: 'M4 7h16M4 12h16M4 17h16',
  adjust: 'M4 8h8M16 8h4M4 16h4M12 16h8M14 6v4M10 14v4',
  heart: 'M12 20S4 15 4 9.500A4.300 4.300 0 0112 7a4.300 4.300 0 018 2.500C20 15 12 20 12 20z', link: 'M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1', check: 'M5 12.500l4.500 4.500L19 7.500', learn: 'M12 7c-2-1.800-5-2.200-8-2v13c3-.2 6 .2 8 2 2-1.800 5-2.200 8-2V5c-3-.2-6 .2-8 2zM12 7v13', more: 'M5 12h.1M12 12h.1M19 12h.1', earlier: 'M12 5l-7 7 7 7M19 5l-7 7 7 7', later: 'M12 5l7 7-7 7M5 5l7 7-7 7', balloon: 'M12 3a5.500 5.500 0 015.500 5.500c0 3-2.500 5.500-5.500 7-3-1.500-5.500-4-5.500-7A5.500 5.500 0 0112 3zM12 15.500V18M10 18h4v3h-4z',
  compass: 'M12 3a9 9 0 100 18 9 9 0 000-18zM15.500 8.500l-2 5-5 2 2-5z',
  alerts: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20.500a2.200 2.200 0 004 0M12 5V3',
  radar: 'M4 20C11 19 18 15 20 5M4 20c6 0 12-1 16-5M4 20C6 16 9 10 10 4', storms: 'M7 15a4 4 0 010-8 5 5 0 019.500 1A3.500 3.500 0 0117 15M12 12l-2 4h4l-2 4', warnings: 'M12 4l9 16H3zM12 10v4M12 17v.1', environment: 'M5 20L10 4M9 20c2-4 0-7 4-10 2-2 2-4 2-6M4 20h16', layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5', colors: 'M4 6h5v12H4zM9 6h6v12H9zM15 6h5v12h-5z',
};
/** Shown while something loads: a small hook echo in radar colors, turning counterclockwise like a storm in the northern half of the world. */
export const Supercell = ({ big }: { big?: boolean }) => { const d = 'M20 9C18 3 9 2 5.500 7.500C2.500 12.500 6 19 11.500 18.500C15.500 18 16.500 13.500 13 12.300'; return <svg className={`cr-storm${big ? ' big' : ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d={d} stroke="#2f9e56" strokeWidth="6.500" /><path d={d} stroke="#ffd84d" strokeWidth="3.800" /><path d={d} stroke="#f0503c" strokeWidth="1.900" /><circle cx="12.900" cy="12.300" r="2" fill="#ff8fe0" /></svg>; };
const WAITING = /^(Loading|Finding|Reading|Checking|Fetching|Making|Waiting for)|still loading$/;
/** A status line, with the storm in front of it when it says that something is on its way. */
export const Say = ({ children: t, big }: { children: string; big?: boolean }) => <>{WAITING.test(t) && <Supercell big={big} />}{t}</>;
/** Words for screen readers only. */
export const Hidden = ({ children }: { children: ReactNode }) => <span className="sr">{children}</span>;
export const Icon = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>;
export const IconButton = ({ n, label, on, quiet, ...r }: { n: string; label: string; on?: boolean; quiet?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button className={`cr-icon${quiet ? ' quiet' : ''}`} title={label} aria-label={label} aria-pressed={on} {...r}><Icon n={n} /></button>;
export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label: string }) {
  return <div className="cr-seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>;
}
export const Switch = ({ on, set, children, hint }: { on: boolean; set: (v: boolean) => void; children: ReactNode; hint?: string }) => <label className="cr-switch"><span>{children}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /></label>;
export function save(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
