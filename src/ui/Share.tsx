/** A link to exactly what is on screen, and the color-blind safe tables. */
import { useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import { pushNow } from '../alerts/push';
import { placesBeen } from '../location';
import { maps } from '../maps';
import { DEFAULTS, type ProductId } from '../render/palettes';
import { SAFE } from '../render/safe';
import { encodeLink, pageLink, shareLink, viewFrom } from '../share';
import { useApp } from '../state';
import { IconButton, Switch } from './bits';
import { useReturnFocus } from './mobile';

const useNote = create<{ say: { text: string; link?: string } | null }>(() => ({ say: null })), tell = (say: { text: string; link?: string } | null) => useNote.setState({ say });
let clear = 0;
/** Copies or shares a link to what is on screen. Call only from a click. */
export async function share() {
  const m = maps.find(Boolean), c = m?.getCenter(), pushed = pushNow(), { view, hidden } = viewFrom(useApp.getState(), c ? { lat: c.lat, lon: c.lng, zoom: m!.getZoom() } : null, { past: [...placesBeen(), ...(pushed ? [pushed.at] : [])] }), link = pageLink(encodeLink(view)), r = await shareLink(link); if (r === 'cancelled') return;
  const also = hidden ? ' The map position was left out because it is close to your location or a saved place.' : ''; clearTimeout(clear); tell(r === 'failed' ? { text: `Copy this link.${also}`, link } : { text: `${r === 'copied' ? 'Link copied.' : 'Link shared.'}${also}` }); if (r !== 'failed') clear = setTimeout(() => tell(null), hidden ? 9000 : 3500) as unknown as number;
}
/** What became of it. Belongs at the top of the app, because the button may be in a menu that has closed. */
export function ShareNote() {
  const say = useNote((s) => s.say), off = useApp((s) => s.drill || !!s.lesson); if (!say || off) return null;
  return <Note close={() => tell(null)}><p>{say.text}</p>{say.link && <input className="cr-input" readOnly aria-label="Link to this view" value={say.link} onFocus={(e) => e.target.select()} />}</Note>;
}
function Note({ close, children }: { close: () => void; children: ReactNode }) {
  useReturnFocus(); const shut = useRef(close); shut.current = close;
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut.current(); } }; addEventListener('keydown', key, true); return () => removeEventListener('keydown', key, true); }, []);
  return <div className="cr-note sharebar" role="status">{children}<IconButton n="close" label="Close" quiet onClick={close} /></div>;
}
const keys = Object.keys(SAFE) as ProductId[];
/** For the color panel. Turning it off puts the usual tables back. */
export function SafeColors() {
  const on = useApp((s) => keys.every((k) => s.palettes[k].name === SAFE[k]!.name));
  return <Switch on={on} set={(yes) => useApp.setState((s) => ({ palettes: { ...s.palettes, ...Object.fromEntries(keys.map((k) => [k, yes ? SAFE[k]! : DEFAULTS[k]])) } }))} hint="For reflectivity, velocity and correlation. Checked by simulation">Color-blind safe colors</Switch>;
}
