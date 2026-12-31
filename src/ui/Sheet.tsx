import { useRef, useState, type ReactNode } from 'react';
import { IconButton } from './bits';
import { useReturnFocus } from './mobile';

/** A panel that rises from the bottom of a phone. Drag the handle up for full height or down to close; every step is also a button. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const [full, setFull] = useState(false), card = useRef<HTMLDivElement>(null), drag = useRef<{ y: number; h: number; t: number; moved: boolean } | null>(null);
  useReturnFocus();
  const clear = () => { const c = card.current; if (c) { c.style.height = ''; c.style.translate = ''; c.style.transition = ''; } };
  const end = (e: React.PointerEvent, cancelled = false) => {
    const d = drag.current; drag.current = null; clear(); if (!d || cancelled || !d.moved) return;
    const dy = e.clientY - d.y, flick = Math.abs(dy) > 24 && performance.now() - d.t < 260;
    if (dy < -60 || (flick && dy < 0)) setFull(true);
    else if (dy > 0 && (flick || dy > 70)) { if (full && dy < d.h * 0.55) setFull(false); else onClose(); }
  };
  return <section className={`sheet${full ? ' full' : ''}`} aria-label={label}><div className="sheet-card" ref={card}>
    <div className="grab" onPointerDown={(e) => { if ((e.target as Element).closest('.cr-icon')) return; drag.current = { y: e.clientY, h: card.current!.offsetHeight, t: performance.now(), moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const d = drag.current, c = card.current; if (!d || !c) return; const dy = e.clientY - d.y; if (Math.abs(dy) > 5) d.moved = true; if (!d.moved) return; c.style.transition = 'none'; if (dy < 0) c.style.height = `min(${d.h - dy}px, var(--sheet-full))`; else c.style.translate = `0 ${dy}px`; }}
      onPointerUp={end} onPointerCancel={(e) => end(e, true)}>
      <IconButton n={full ? 'down' : 'up'} label={full ? 'Smaller panel' : 'Taller panel'} quiet className="cr-icon quiet size" onClick={() => setFull(!full)} /><i aria-hidden="true" /><IconButton n="close" label={`Close ${label.toLowerCase()}`} quiet onClick={onClose} /></div>
    {children}
  </div></section>;
}
