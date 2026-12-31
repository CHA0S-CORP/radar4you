/** The bar between two parts of the window. Drag it, or use the arrow keys; a double click puts the usual size back. */
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { keepUi, useCompact, useMedia, useUi, type Sizes } from './mobile';

export const LIMITS: Record<keyof Sizes, [lo: number, hi: number, usual: number]> = { wide: [20, 80, 60], low: [15, 80, 34], tall: [25, 80, 60], side: [260, 620, 330], left: [15, 85, 50], top: [15, 85, 50] };
/** Pixels that this part, and what is beside it, always keep. Less cannot be used. */
const LEAST: Partial<Record<keyof Sizes, [own: number, rest: number]>> = { wide: [340, 260], low: [170, 170], left: [180, 180], top: [150, 150] };
const LAND = '(min-width: 600px) and (max-width: 1100px) and (max-height: 500px)';
/** `vol` and `sec` size the 3D view and the slice, `side` the panel, `left` and `top` the maps when there are several. */
export function Grip({ of, name }: { of: 'vol' | 'sec' | 'side' | 'left' | 'top'; name: string }) {
  const phone = useCompact(), land = useMedia(LAND), el = useRef<HTMLDivElement>(null), sizes = useUi((s) => s.sizes), from = useRef<{ at: number; size: number; room: number } | null>(null);
  const key: keyof Sizes = of === 'vol' ? (phone && !land ? 'tall' : 'wide') : of === 'sec' ? (!phone ? 'low' : land ? 'wide' : 'tall') : of, x = key === 'wide' || key === 'side' || key === 'left', grows = key === 'left' || key === 'top' ? 1 : -1, [lo, hi, usual] = LIMITS[key];
  if (phone && (of === 'side' || of === 'left' || of === 'top')) return null;
  const now = () => { const b = el.current!.parentElement!.getBoundingClientRect(), r = room(); return key === 'side' ? el.current!.previousElementSibling!.getBoundingClientRect().width : grows > 0 ? sizes[key] ?? usual : ((x ? b.width : b.height) / r) * 100; };
  const room = () => { const b = (of === 'left' || of === 'top' ? el.current!.parentElement! : el.current!.closest('.stage') ?? document.body).getBoundingClientRect(); return x ? b.width : b.height; };
  const put = (v: number, keep = true) => { const least = LEAST[key], r = room(); if (least) v = Math.max(Math.min(50, (least[0] / r) * 100), Math.min(Math.max(50, 100 - (least[1] / r) * 100), v)); const s = { ...useUi.getState().sizes, [key]: Math.round(Math.max(lo, Math.min(hi, v)) * 10) / 10 }; if (keep) keepUi({ sizes: s }); else useUi.setState({ sizes: s }); };
  const down = (e: PointerEvent) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); el.current!.setPointerCapture(e.pointerId); from.current = { at: x ? e.clientX : e.clientY, size: now(), room: room() }; };
  const move = (e: PointerEvent) => { const f = from.current; if (!f) return; const d = ((x ? e.clientX : e.clientY) - f.at) * grows; put(f.size + (key === 'side' ? d : (d / f.room) * 100), false); };
  const up = () => { if (!from.current) return; from.current = null; keepUi({ sizes: useUi.getState().sizes }); };
  const reset = () => { const s = { ...sizes }; delete s[key]; keepUi({ sizes: s }); };
  const press = (e: KeyboardEvent) => { const d = { [x ? 'ArrowLeft' : 'ArrowUp']: -1, [x ? 'ArrowRight' : 'ArrowDown']: 1 }[e.key]; if (d) put(now() + d * grows * (key === 'side' ? 20 : 3)); else if (e.key === 'Home') reset(); else return; e.preventDefault(); e.stopPropagation(); };
  return <div ref={el} className={`grip ${x ? 'x' : 'y'} ${of}`} role="separator" tabIndex={0} aria-label={name} aria-orientation={x ? 'vertical' : 'horizontal'} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={Math.round(sizes[key] ?? usual)} title="Drag to resize. Double-click for the usual size." onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onDoubleClick={reset} onKeyDown={press} />;
}
/** The chosen sizes for the style sheet. What was never changed is left to it. */
export const sizeStyle = (s: Sizes) => Object.fromEntries(Object.entries(s).map(([k, v]) => [`--${k}`, k === 'side' ? `${v}px` : LEAST[k as keyof Sizes] ? /* the window may be smaller now than when it was set */ `clamp(min(50%, ${LEAST[k as keyof Sizes]![0]}px), ${v}%, max(50%, calc(100% - ${LEAST[k as keyof Sizes]![1]}px)))` : `${v}%`]));
