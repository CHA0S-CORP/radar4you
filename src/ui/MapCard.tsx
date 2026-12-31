import { useEffect, useRef, useState } from 'react';
import { discussionText, outlookText } from '../data/spc';
import type { Map as MlMap } from 'maplibre-gl';
import { chooseRadar, findDual, stormFrame, soundingAt, useApp, type Card } from '../state';
import { stopLocation } from '../location';
import { IconButton } from './bits';
import { Term } from './guide';
import { compact, useCompact, useReturnFocus } from './mobile';
import { StormReach } from './Alerts';

const set = useApp.setState;
/** The forecasters' own words for an outlook or discussion, on request, with a link to the official page. */
function SpcText({ id }: { id: string }) {
  const md = useApp((s) => s.discussions.find((m) => m.id === id)), o = useApp((s) => (s.outlook && id.startsWith(`spc.${s.outlook.id}.`) ? s.outlook : null)), [text, setText] = useState(''), of = md?.id ?? o?.id, now = useRef(of); useEffect(() => { now.current = of; setText(''); }, [of]);
  if (!md && !o) return null; const put = (t: string) => { if (now.current === of) setText(t); }, read = () => { setText('Loading'); (md ? discussionText(md) : outlookText(o!)).then(put, () => put('The text could not be loaded.')); };
  return <>{text && <pre className="spc-text" tabIndex={0}>{text}</pre>}<div>{!text && <button className="cr-btn" onClick={read}>Read the text</button>}<a className="cr-btn" href={(md ?? o)!.url} target="_blank" rel="noreferrer">Open on spc.noaa.gov</a></div></>;
}
/** What a clicked map symbol is, and what can be done with it. Stays attached to its place while the map moves. */
export function MapCard({ card, map }: { card: Card; map: MlMap }) {
  const ref = useRef<HTMLDivElement>(null), station = useApp((s) => s.station), mi = useApp((s) => s.imperial), drill = useApp((s) => s.drill || !!s.lesson), cell = useApp((s) => (card.kind === 'cell' || card.kind === 'rotation' ? stormFrame(s)?.cells?.find((c) => c.id === card.id) : undefined));
  const phone = useCompact(); useReturnFocus();
  useEffect(() => {
    const place = () => { const el = ref.current; if (!el) return; if (compact()) { el.style.cssText = ''; return; } const p = map.project([card.at[1], card.at[0]]), b = map.getContainer(), w = el.offsetWidth, h = el.offsetHeight, W = b.clientWidth, H = b.clientHeight; el.style.visibility = p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20 ? 'hidden' : ''; el.style.left = `${Math.max(8, p.x + 18 + w > W - 8 ? p.x - w - 18 : p.x + 18)}px`; el.style.top = `${Math.max(74, Math.min(H - h - 8, p.y - 24))}px`; };
    place(); map.on('move', place); map.on('resize', place); return () => { map.off('move', place); map.off('resize', place); };
  });
  const body = cell && card.kind === 'cell' ? `${cell.dbz.toFixed(0)} dBZ peak, tops ${mi ? `${(cell.top * 3.281).toFixed(0)} kft` : `${cell.top.toFixed(0)} km`}. ${drill ? '' : cell.mehs > 5 ? `Hail up to ${(cell.mehs / 25.4).toFixed(1)} in possible.` : 'No hail expected.'}` : card.body, storm = card.kind === 'cell' || card.kind === 'rotation';
  return <div className="cr-card" ref={ref} role="dialog" aria-label={card.title}><header><b>{card.title}</b><IconButton n="close" label="Close" quiet onClick={() => set({ card: null })} /></header>
    {body && <p>{body}</p>}
    {cell && storm && <StormReach c={cell} brief />}
    <SpcText id={card.id} />
    <div>
      {card.kind === 'site' && card.id !== station && <button className="cr-btn primary" onClick={() => { set({ card: null }); void chooseRadar(card.id!); }}>Use this radar</button>}
      {storm && <button className={`cr-btn${phone ? ' primary' : ''}`} onClick={() => set({ card: null, volume: { at: card.at, half: 45 } })}>View in 3D</button>}
      {storm && !drill && <button className="cr-btn" title="Experimental. Loads one more radar" onClick={() => { set({ card: null }); void findDual(card.at); }}>Wind arrows</button>}
      {phone && storm && <button className="cr-btn" onClick={() => set({ card: null, tab: 'storms' })}>Trends</button>}
      {card.id !== 'spot' && card.kind !== 'flash' && card.kind !== 'place' && <button className="cr-btn" onClick={() => { set({ card: null }); void soundingAt(card.at); }}>Sounding here</button>}
      {card.kind === 'marker' && <button className="cr-btn" onClick={() => set((s) => ({ card: null, markers: s.markers.filter((_, i) => i !== +card.id) }))}>Remove</button>}
      {card.kind === 'me' && <button className="cr-btn" onClick={() => { set({ card: null }); stopLocation(); }}>Turn off</button>}
      {card.id === 'spot' && <button className="cr-btn" onClick={() => set({ card: null, spot: null })}>Remove</button>}
      {(card.info || card.kind === 'cell') && <Term k={card.info ?? 'storms'}>What is this?</Term>}
    </div></div>;
}
