/** What the small-screen layout needs to know, plus view state that no other part of the app reads. */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { useApp } from '../state';

/** Phones held upright, and phones on their side. Keep in step with styles/mobile.css. */
export const COMPACT = '(max-width: 760px), (max-height: 500px) and (max-width: 1100px)';
const is = (q: string) => matchMedia(q).matches;
/** Between phones and big screens the product list slides in from the left. Keep in step with styles/mobile.css. */
export const DRAWER = '(max-width: 900px)';
export const compact = () => is(COMPACT), coarse = () => is('(pointer: coarse)'), calm = () => is('(prefers-reduced-motion: reduce)');
export const useMedia = (q: string) => useSyncExternalStore((f) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => is(q));
export const useCompact = () => useMedia(COMPACT);

export type Metric = 'vrot' | 'mehs' | 'vil' | 'top';
/** The two choices about the product list are kept between visits. */
const KEPT = 'radar4you-ui';
/** Sizes of the parts of the window that were changed by hand: percent, and pixels for the side panel. */
export type Sizes = Partial<Record<'wide' | 'low' | 'tall' | 'side' | 'left' | 'top', number>>;
const sized = (v: unknown): Sizes => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k, n]) => typeof n === 'number' && (k === 'side' ? n >= 260 && n <= 620 : ['wide', 'low', 'tall', 'left', 'top'].includes(k) && n >= 15 && n <= 85)));
function kept(): Pick<Ui, 'folded' | 'fan' | 'sizes'> { try { const v = JSON.parse(localStorage.getItem(KEPT) ?? '{}'); return { folded: v?.folded === true, fan: typeof v?.fan === 'boolean' ? v.fan : null, sizes: sized(v?.sizes) }; } catch { return { folded: false, fan: null, sizes: {} }; } }
/** What is open beside a bar. */
export type PopName = 'site' | 'when' | 'tools' | 'save' | 'more' | 'play' | null;
interface Ui { metric: Metric; /** A line or square is being drawn: the 3D and slice views open when it is finished, so the map does not move mid-drag. */ drawing: boolean; /** 3D or slice covers the map. */ big: boolean; /** Which of the two shows when both are open (phones). */ front: 'vol' | 'sec'; pop: PopName; /** The product list is put away (big screens). */ folded: boolean; /** The side view of the tilts. Null until chosen: then it shows where there is room. */ fan: boolean | null; sizes: Sizes }
export const useUi = create<Ui>(() => ({ metric: 'vrot', drawing: false, big: false, front: 'vol', pop: null, ...kept() }));
export function keepUi(x: Partial<Pick<Ui, 'folded' | 'fan' | 'sizes'>>) { useUi.setState(x); const { folded, fan, sizes } = useUi.getState(); try { localStorage.setItem(KEPT, JSON.stringify({ folded, fan, sizes })); } catch { /* storage unavailable */ } }
/** Lessons and the practice storm point at the list and the tilts, so there both are always out. */
const guided = () => useApp((s) => s.drill || !!s.lesson);
export const useFolded = () => { const lesson = guided(); return useUi((s) => s.folded) && !lesson; };
export const fanOut = (chosen: boolean | null, tall: boolean, guided: boolean) => guided || (chosen ?? tall);
export const useFan = () => fanOut(useUi((s) => s.fan), useMedia('(min-height: 900px)'), guided());

/** Only one thing at a time covers the map on a phone, and picking up a tool clears the way to it. */
export function keepMapClear() {
  return useApp.subscribe((s, p) => {
    const opened = (s.volume && !p.volume) || (s.section && !p.section);
    if (opened) useUi.setState({ front: s.volume && !p.volume ? 'vol' : 'sec' });
    if (!s.volume && !s.section && (p.volume || p.section)) useUi.setState({ big: false });
    if (!compact()) return;
    const covers = opened || (s.maker && !p.maker) || (s.result && !p.result) || (s.tool !== 'pan' && p.tool === 'pan');
    if (covers) { if (s.tab || s.rail) useApp.setState({ tab: null, rail: false }); }
    else if (s.rail && !p.rail && s.tab) useApp.setState({ tab: null });
    else if (s.tab && s.tab !== p.tab && s.rail) useApp.setState({ rail: false });
  });
}
/** When something closes with the focus inside it, hand the focus back to whatever opened it. */
export function useReturnFocus() {
  // Read while rendering: by the time effects run, a field inside may have taken the focus
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => { return () => { const now = document.activeElement; if ((!now || now === document.body) && from && from !== document.body && from.isConnected) from.focus({ preventScroll: true }); }; }, [from]);
}
/** Tips for controls that a phone has no place for, or keeps inside a closed panel, would point at nothing. */
export const tipsFor = <T extends { on: string }>(tips: T[], phone: boolean) => (phone ? tips.filter((t) => t.on !== 'layout' && t.on !== 'tilt') : tips);
/** Half a fingertip on the map, in kilometers. A mouse needs none. */
export const fingerKm = (lat: number, zoom: number, px = 22) => (px * 78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom / 1000;
/** The same words fit a mouse and a finger. */
export const words = (t: string) => (coarse() ? t.replace(/Click/g, 'Tap').replace(/clicked/g, 'tapped').replace(/click/g, 'tap').replace('Drag and scroll', 'Drag and pinch').replace(', or use the up and down arrow keys', '') : t);
