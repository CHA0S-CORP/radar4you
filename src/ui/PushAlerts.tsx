/** Official warnings while the page is closed. Shown only where the server offers it. Nothing is sent until the button is pressed. */
import { useEffect, useState } from 'react';
import type { places } from '../alerts/watch';
import { canPush, PUSH_KINDS, PUSH_WORDS, pushLost, pushNow, pushOffer, roundPlace, subscribePush, unsubscribePush, type PushCheck, type PushKind } from '../alerts/push';
import { Switch } from './bits';

type Now = ReturnType<typeof pushNow>;
/** `check` is what the server said on this visit, null while it is being asked. */
export function PushAlerts({ list, now, check, changed }: { list: ReturnType<typeof places>; now: Now; check: PushCheck | null; changed: () => void }) {
  const [offered, setOffered] = useState(false), [kinds, setKinds] = useState<PushKind[]>(() => now?.kinds ?? PUSH_KINDS.filter((k) => k.on).map((k) => k.id)), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState('');
  useEffect(() => { let here = true; if (canPush()) void pushOffer().then((o) => { if (here) setOffered(!!o && o !== 'off'); }); return () => { here = false; }; }, []);
  // Someone who turned it on must always be able to turn it off, even while the server does not answer
  const lost = !now && pushLost(), broken = check?.state === 'renew' || check?.state === 'server'; if (!offered && !now && !lost) return typeof isSecureContext === 'boolean' && !isSecureContext ? <><header><h2>{PUSH_WORDS.title}</h2></header><p className="pad dim">This needs an https address. The page is open over plain http.</p></> : null;
  const same = (a: [number, number]) => { const r = roundPlace(a); return !!now && r[0] === now.at[0] && r[1] === now.at[1]; };
  const place = list.find((p) => p.key === key) ?? list.find((p) => same(p.at)) ?? (now ? undefined : list[0]);
  const run = async (f: () => Promise<string>) => { setBusy(true); setSaid(''); try { setSaid(await f()); } catch (e) { setSaid(e instanceof Error ? e.message : 'That did not work. Try again.'); } changed(); setBusy(false); };
  const start = () => place && void run(async () => { await subscribePush(place.at, kinds); return now && !broken ? 'Changes saved.' : 'Turned on. A first message should arrive now. If it does not, check your device’s notification settings.'; });
  const stop = () => void run(async () => ((await unsubscribePush()) ? 'Turned off. The server has deleted what it stored.' : 'Turned off here. The server has not confirmed the deletion yet. It will be asked again next time you open this page.'));
  return <><header><h2>{PUSH_WORDS.title}</h2></header><div className="pad al-push">
    <p>{PUSH_WORDS.consent}</p><p>{PUSH_WORDS.scope}</p><p className="cr-note">{PUSH_WORDS.safety}</p>
    {now && <p role="status"><b>{check?.state === 'on' ? 'On' : broken ? 'Not working' : 'Turned on'}</b>{list.some((p) => same(p.at)) ? ` for ${list.find((p) => same(p.at))!.name}` : ' for a place that is no longer in your list'}.{!check ? ` ${PUSH_WORDS.checking}` : check.state === 'on' || check.state === 'off' ? '' : ` ${PUSH_WORDS[check.state]}`}</p>}
    {now && !!check?.late && <p className="cr-note" role="status">{PUSH_WORDS.late(check.late)}</p>}{lost && <p className="cr-note" role="status">{PUSH_WORDS.lost}</p>}
    {offered && (list.length ? <><label>Place<select className="cr-input" value={place?.key ?? ''} onChange={(e) => setKey(e.target.value)}>{!place && <option value="" disabled>Choose a place</option>}{list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label><p className="dim">It stays at that place. It does not follow you.</p></> : <p className="dim">Add a place above first.</p>)}
    {offered && PUSH_KINDS.map((k) => <Switch key={k.id} on={kinds.includes(k.id)} hint={k.hint} set={(v) => setKinds((x) => (v ? [...x, k.id] : x.filter((y) => y !== k.id)))}>{k.label}</Switch>)}
    <p className="al-more">{offered && <button className="cr-btn" disabled={busy || !place || !kinds.length} onClick={start}>{now ? broken ? 'Turn on again' : 'Save changes' : 'Send my area and turn on'}</button>}{now && <button className="cr-btn" disabled={busy} onClick={stop}>Turn off and delete</button>}</p>
    {said && <p role="status">{said}</p>}</div></>;
}
