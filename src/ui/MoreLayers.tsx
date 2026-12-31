/** Switches for outlooks, airport weather, storm signatures and satellite. Goes inside the layer panel. */
import { askable, hideDual, setLayer, useApp } from '../state';
import type { AreaKind, Day } from '../data/spc';
import { surfaceAgain } from '../surface';
import { Say, Seg, Switch } from './bits';
import { Term } from './guide';
import { SatelliteControls } from './Satellite';

export function MoreLayers() {
  const l = useApp((s) => s.layers), day = useApp((s) => s.outlookDay), kind = useApp((s) => s.outlookKind), o = useApp((s) => s.outlook), spc = useApp((s) => s.spcNote), ob = useApp((s) => s.obsNote), drill = useApp((s) => s.drill), sig = useApp((s) => askable(s)); if (drill) return null;
  const failed = /could not be loaded/.test(spc + ob);
  return <>
    <SatelliteControls />
    <Switch on={l.outlook} set={(v) => setLayer('outlook', v)} hint="Storm Prediction Center risk areas, as issued by the time on screen. Lower 48 states only">Severe weather outlook</Switch>
    {l.outlook && <div className="wind-src"><Seg label="Outlook day" value={day} options={[[1, 'Day 1'], [2, 'Day 2'], [3, 'Day 3']] as [Day, string][]} onChange={(outlookDay) => useApp.setState({ outlookDay, outlookKind: outlookDay === 1 && kind !== 'any' ? kind : 'risk' })} />
      {o && <Seg label="Kind of risk" value={kind} options={([['risk', 'Overall'], ['tornado', 'Tornado'], ['wind', 'Wind'], ['hail', 'Hail'], ['any', 'Any severe']] as [AreaKind, string][]).filter(([k]) => k === 'risk' || o.areas.some((a) => a.kind === k))} onChange={(outlookKind) => useApp.setState({ outlookKind })} />}</div>}
    <Switch on={l.discussions} set={(v) => setLayer('discussions', v)} hint="Areas forecasters are watching closely, often before a watch. Lower 48 states only">Mesoscale discussions</Switch>
    {spc && (l.outlook || l.discussions) && <p className="dim" role="status"><Say>{spc}</Say></p>}
    <Switch on={l.obs} set={(v) => setLayer('obs', v)} hint="Temperature, dewpoint and wind measured at airports">Airport weather</Switch>
    {ob && l.obs && <p className="dim" role="status"><Say>{ob}</Say></p>}
    {failed && <button className="cr-btn" onClick={surfaceAgain}>Try again</button>}
    <Switch on={l.signatures} set={(v) => { setLayer('signatures', v); if (!v) hideDual(); }} hint="Patterns such as ZDR columns and hail spikes">Storm signatures</Switch>
    {l.signatures && <p className="dim">{sig} <Term k="signatures">What are these?</Term></p>}
  </>;
}
