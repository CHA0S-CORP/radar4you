/** Past storms worth looking at. Each opens in the archive like any other time, with the map moved to where it happened. */
import { useState } from 'react';
import { EVENT_KINDS, STORM_EVENTS, type EventKind, type StormEvent } from '../data/events';
import { maps } from '../maps';
import { open, useApp } from '../state';
import { day } from '../time';

export function openEvent(e: StormEvent) {
  // A map that follows the person would leave the storm again at once
  useApp.setState({ follow: false });
  void open({ mode: 'archive', station: e.station, until: e.until });
  const go = () => maps.find(Boolean)?.jumpTo({ center: [e.at[1], e.at[0]], zoom: e.zoom });
  // Again after a moment, because a change of radar can move the map itself
  go(); setTimeout(go, 60);
}
/** Goes inside the date panel. `done` closes it. */
export function Events({ done }: { done: () => void }) {
  const [kind, setKind] = useState<EventKind | 'all'>('all'), list = STORM_EVENTS.filter((e) => kind === 'all' || e.kind === kind);
  useApp((s) => s.utc); // dates are written again when this changes
  return <section aria-label="Past storms" style={{ display: 'grid', gap: 6, minWidth: 0 }}>
    <div className="ic"><h2>Past storms</h2><select className="cr-input" aria-label="Kind of storm" value={kind} onChange={(e) => setKind(e.target.value as EventKind | 'all')}><option value="all">All kinds</option>{EVENT_KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></div>
    <p className="dim">People were hurt or died in many of these storms.</p>
    <div style={{ maxHeight: 330, overflow: 'auto' }}>{list.map((e) => <div key={e.id} style={{ display: 'flex', alignItems: 'center' }}>
      <button className="row" style={{ flex: 1, minWidth: 0 }} onClick={() => { done(); openEvent(e); }}><span>{e.name}<br /><small>{day(e.until)}. {e.what}</small></span></button>
      <a className="dim" style={{ padding: '14px 8px' }} href={e.source} target="_blank" rel="noreferrer" aria-label={`Official page about ${e.name}`}>Source</a>
    </div>)}</div>
  </section>;
}
