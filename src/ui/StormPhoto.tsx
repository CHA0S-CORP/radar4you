import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { View } from '../learn/lessons';
import { LINKS, linked, photoOf, stormOf, type Kind, type Storm, type StormPhoto } from '../learn/storms';
import { Icon, IconButton } from './bits';
import '../styles/storm.css';

const SAME: Record<Kind, string> = { tornado: 'A real photo of this tornado', damage: 'A real photo of damage from this storm', hail: 'A real photo of hail from this storm', flood: 'A real photo of flooding from this storm' };
const WAIT = 8000;
const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

/** A lesson's own photo, straight from its source. The stored copy takes over when that fails or takes too long. */
export function useLinked(name: string, stored: string) {
  const [lost, setLost] = useState(''), [here, setHere] = useState(''), far = LINKS[name], on = !!far && lost !== name;
  useEffect(() => { if (!on || here === name) return; const t = setTimeout(() => setLost(name), WAIT / 2); return () => clearTimeout(t); }, [name, on, here]);
  return { src: on ? far : stored, ...(on && { referrerPolicy: 'no-referrer' as const, onLoad: () => setHere(name), onError: () => setLost(name) }) };
}

/** The place is kept free while the photo loads. If it does not come, a short line takes its place. */
function Photo({ p }: { p: StormPhoto }) {
  const [at, setAt] = useState<'wait' | 'here' | 'gone'>('wait');
  useEffect(() => { if (at !== 'wait') return; const t = setTimeout(() => setAt('gone'), WAIT); return () => clearTimeout(t); }, [at]);
  if (at === 'gone') return <p className="st-gone" role="status">The photo did not load. The links still work.</p>;
  return <div className="st-photo" style={{ aspectRatio: `${p.w} / ${p.h}`, maxWidth: `calc(min(46vh, 420px) * ${p.w / p.h})` }}><img src={linked(p) ? p.src : `${import.meta.env.BASE_URL}learn/${p.src}.webp`} width={p.w} height={p.h} alt={p.alt} referrerPolicy="no-referrer" decoding="async" onLoad={() => setAt('here')} onError={() => setAt('gone')} /></div>;
}

function Card({ s, back, close: shut }: { s: Storm; back: boolean; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), p = photoOf(s);
  // On a phone the back button closes the card instead of leaving the page under it
  const close = () => (back ? history.back() : shut());
  useEffect(() => { ref.current?.showModal(); if (!back) return; addEventListener('popstate', shut); return () => removeEventListener('popstate', shut); }, []);
  // The lesson under this card also listens for Escape and the arrow keys
  return <dialog className="st-card" ref={ref} aria-labelledby="st-name" onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.stopPropagation(); e.preventDefault(); close(); }} onClose={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) close(); }}>
    <div className="st-in">
      <header><h2 id="st-name">{s.name}</h2><IconButton n="close" label="Close" quiet autoFocus onClick={close} /></header>
      <p className="st-when">{s.place}, {s.date}</p>
      {p && <figure><Photo p={p} /><figcaption><b>{SAME[p.kind]}</b><span>{p.says}</span><small>{p.where}</small>
        <small>Photo: <Out href={p.from}>{p.by}</Out>. {p.licenseUrl ? <Out href={p.licenseUrl}>{p.license}</Out> : p.license}.{linked(p) ? '' : p.src.startsWith('storms/') || p.src === 'sky-hail-damage' ? ' Cropped.' : ''}</small></figcaption></figure>}
      <p>{s.about}</p>
      <ul><li><Out href={s.nws}>National Weather Service page</Out>{s.nwsNote && <small>{s.nwsNote}</small>}</li>{s.wiki && <li><Out href={s.wiki}>Wikipedia</Out></li>}</ul>
    </div>
  </dialog>;
}

/** A small button that opens the real story behind a scan. It shows nothing for scans without a known storm. */
export function StormBadge({ view }: { view?: View }) {
  const s = stormOf(view), [open, setOpen] = useState<'' | 'page' | 'phone'>(''), ref = useRef<HTMLButtonElement>(null); if (!s) return null;
  const p = photoOf(s);
  return <><button className="st-badge" ref={ref} aria-haspopup="dialog" aria-label={`${p ? 'Real photo' : 'About this storm'}: ${s.name}`} onClick={() => { const phone = matchMedia('(pointer: coarse)').matches; if (phone) history.pushState(null, '', location.href); setOpen(phone ? 'phone' : 'page'); }}><Icon n={p ? 'camera' : 'storms'} />{p ? 'Real photo' : 'About this storm'}</button>
    {open && createPortal(<Card s={s} back={open === 'phone'} close={() => { setOpen(''); setTimeout(() => ref.current?.focus()); }} />, document.body)}</>;
}
