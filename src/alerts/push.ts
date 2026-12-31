/**
 * Official warnings while the page is closed, sent by this server through the browser's push service. Off until the person turns it on
 * here, and only offered where the server has it switched on. Everything else in src/alerts stays on the device; this does not, so
 * PUSH_WORDS.consent must be on screen, next to the button, before subscribePush is called.
 */
import { SERVER } from '../host';
import { can, type Can } from './notify';

export type PushKind = 'tornado' | 'severe' | 'flood' | 'snow' | 'dust' | 'marine';
export const PUSH_KINDS: { id: PushKind; label: string; hint: string; on: boolean }[] = [
  { id: 'tornado', label: 'Tornado and extreme wind warnings', hint: 'Take shelter now', on: true },
  { id: 'severe', label: 'Severe thunderstorm warnings', hint: 'Damaging wind or large hail', on: true },
  { id: 'flood', label: 'Flash flood warnings', hint: 'Fast rising water', on: true },
  { id: 'snow', label: 'Snow squall warnings', hint: 'Sudden whiteout on roads', on: true },
  { id: 'dust', label: 'Dust storm warnings', hint: 'Sudden loss of sight on roads', on: true },
  { id: 'marine', label: 'Special marine warnings', hint: 'For boats', on: false },
];
export const PUSH_WORDS = {
  title: 'Warnings when this page is closed',
  consent: 'To do this, the area around the place you choose is sent to this server and stored there: a map square about 3 miles (5 km) wide, not the exact spot. The server also stores your browser’s push address and its keys, the kinds of warning you pick, and which current warnings it has sent you. Turning this off deletes all of it. Until then it is kept, unless a message finds that this browser is gone. Messages travel, encrypted, through the push service of your browser’s maker.',
  safety: 'Do not rely on this for safety. Messages can be late or never arrive. Keep phone emergency alerts on, and a NOAA Weather Radio if you can.',
  checking: 'Checking that it works.',
  unknown: 'It could not be checked just now, so do not count on it. Try again later.',
  renew: 'It is not working, and no warnings will reach you. Turn it on again.',
  server: 'It is not working. This server no longer sends warnings. Turn it off to delete what is stored.',
  lost: 'Warnings for when this page is closed were turned off, because this browser stopped allowing them. You can turn them on again below.',
  late: (min: number) => `The server has had no fresh warnings for ${min < 90 ? `${min} minutes` : `${Math.round(min / 60)} hours`}, so messages may not arrive. Look at weather.gov.`,
  scope: 'Only official National Weather Service warnings that come with an outline, in the United States. No watches, river floods or winter storm warnings, and no word when a warning ends. Because the area is a square, a warning that stops just short of you can also be sent.',
};
/** The middle of the square a place is in, the same as on the server. Rounding happens here, so the exact place never leaves the device. */
export const roundPlace = ([lat, lon]: [number, number]): [number, number] => [Math.round(lat * 20) / 20, Math.round(lon * 20) / 20];

/** What this browser signed up for. `drop` is an address the server has not confirmed deleting yet. `lost` means that the browser ended it, not the person. */
interface Saved { lost?: boolean; endpoint?: string; at?: [number, number]; kinds?: PushKind[]; drop?: string[] }
const KEY = 'radar4you-push';
function saved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}, at = v.at, drop = Array.isArray(v.drop) ? v.drop.filter((x: unknown) => typeof x === 'string').slice(0, 5) : [];
    return { ...(typeof v.endpoint === 'string' && Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) && Array.isArray(v.kinds) && { endpoint: v.endpoint, at: at as [number, number], kinds: PUSH_KINDS.map((k) => k.id).filter((k) => v.kinds.includes(k)) }), ...(drop.length && { drop }), ...(v.lost === true && { lost: true }) };
  } catch { return {}; }
}
function save(v: Saved) { try { if (v.endpoint || v.drop?.length || v.lost) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* storage unavailable or full */ } }
/** The rounded place and kinds in use, or null when this is off. */
export function pushNow(): { at: [number, number]; kinds: PushKind[] } | null { const s = saved(); return s.endpoint ? { at: s.at!, kinds: s.kinds! } : null; }
/** True when the browser ended it by itself, until the person turns it on or off. */
export const pushLost = () => !!saved().lost;

/** One change at a time, also across tabs. Otherwise a visit could undo what a click in another tab is doing. */
let line: Promise<unknown> = Promise.resolve();
function alone<T>(f: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(KEY, f) as Promise<T>;
  const p = line.then(f); line = p.catch(() => {}); return p;
}

/** `no` means that this server itself refused, so nothing is stored. Anything else may pass. */
class Failed extends Error { constructor(text: string, public no = false) { super(text); } }
async function post(path: string, body: object): Promise<void> {
  let r: Response; try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }); } catch { throw new Failed('The server could not be reached. Try again.'); }
  if (r.ok) return; const said = ((await r.json().catch(() => null)) as { error?: string } | null)?.error;
  throw new Failed(typeof said === 'string' ? said.slice(0, 200) : `The server answered ${r.status}.`, typeof said === 'string' && r.status !== 429 && r.status !== 500);
}
/** Whether this server offers it, its public key, and for how many minutes it has had no fresh warnings. `off` also on a plain file host. Null when nobody could say. */
export async function pushOffer(): Promise<{ key: string; late?: number } | 'off' | null> {
  if (!SERVER) return 'off';
  try {
    const r = await fetch('/push/config', { signal: AbortSignal.timeout(10000) }); if (r.status === 404) return 'off'; if (!r.ok) return null; const d = await r.json();
    return d?.on === true && typeof d.key === 'string' ? { key: d.key, ...(Number.isFinite(d.late) && { late: d.late }) } : d?.on === false ? 'off' : null;
  } catch { return null; }
}
/** On iPhone and iPad this exists only once the app is on the Home Screen. */
export const canPush = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof PushManager !== 'undefined' && can() !== 'insecure' && can() !== 'missing';
const worker = async () => { await navigator.serviceWorker.register('alerts-sw.js'); return Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('The browser did not start the alert service. Reload the page and try again.')), 10000))]); };
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;
const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { const x = a && new Uint8Array(a); return !!x && x.length === b.length && x.every((v, i) => v === b[i]); };

/** Tells the server to delete addresses, and keeps those it did not confirm for the next try. */
async function forget(...list: (string | undefined)[]): Promise<boolean> {
  const all = [...new Set([...(saved().drop ?? []), ...list.filter((x) => x !== undefined)])], left: string[] = [];
  for (const endpoint of all) try { await post('/push/unsubscribe', { endpoint }); } catch { left.push(endpoint); }
  save({ ...saved(), drop: left.length ? left.slice(-5) : undefined }); return !left.length;
}

/** Call only from a click, with PUSH_WORDS.consent on screen. Also changes the place or kinds. Throws a message fit to show. */
export async function subscribePush(place: [number, number], kinds: PushKind[]): Promise<void> {
  if (!canPush()) throw new Error('This browser cannot receive alerts while the page is closed. On iPhone and iPad, add Radar4You to the Home Screen first.'); if (!kinds.length) throw new Error('Choose at least one kind of warning.');
  // Asked first, while the browser still counts this as part of the click
  let c: Can = can(); if (c === 'ask') { try { await Notification.requestPermission(); } catch { /* reported below */ } c = can(); }
  if (c !== 'ok') throw new Error(c === 'denied' ? 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.' : 'The browser did not give permission. You can try again.');
  return alone(() => join(place, kinds));
}
async function join(place: [number, number], kinds: PushKind[]): Promise<void> {
  const offer = await pushOffer(); if (!offer) throw new Error('The server could not be reached. Try again.'); if (offer === 'off') throw new Error('This server does not offer alerts while the page is closed.');
  const r = await worker(), key = raw(offer.key), was = saved(); let s = await r.pushManager.getSubscription(), made = false;
  if (s && !same(s.options.applicationServerKey, key)) { await s.unsubscribe(); s = null; } // made for an earlier key, which no longer works
  if (!s) { try { s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); made = true; } catch { throw new Error('The browser could not set up push messages. Some privacy settings and private windows block them.'); } }
  const j = s.toJSON(), at = roundPlace(place);
  try { await post('/push/subscribe', { endpoint: s.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, lat: at[0], lon: at[1], kinds, ...(was.endpoint && was.endpoint !== s.endpoint && { replaces: was.endpoint }) }); }
  catch (e) { if (made) { await s.unsubscribe().catch(() => false); await forget(s.endpoint); } throw e; } // a lost answer may still have been stored
  save({ endpoint: s.endpoint, at, kinds, drop: saved().drop?.filter((x) => x !== s.endpoint) }); if (was.drop?.length) await forget();
}
/** Stops the messages, then deletes everything the server holds. False when the server has not confirmed yet: say so. It is asked again on the next visit. */
export const unsubscribePush = (): Promise<boolean> => alone(leave);
async function leave(): Promise<boolean> {
  const s = await current().catch(() => null), was = saved(); save({ drop: [...(was.drop ?? []), ...new Set([was.endpoint, s?.endpoint].filter((x) => x !== undefined))].slice(-5) });
  await s?.unsubscribe().catch(() => false); return forget();
}
/** `on` only when the server has just confirmed it. `renew` and `server` mean that nothing can arrive, `unknown` that nobody could say. */
export interface PushCheck { state: 'off' | 'on' | 'renew' | 'server' | 'unknown'; late?: number }
/** On each visit. Finishes deletions, follows changes the browser made by itself, and asks the server whether messages can still arrive. */
export const refreshPush = (): Promise<PushCheck> => alone(check);
async function check(): Promise<PushCheck> {
  if (saved().drop?.length) await forget(); const was = saved(); let s: PushSubscription | null = null;
  // A failed read says nothing about the subscription, so nothing may be deleted because of it
  if (canPush()) try { s = await current(); } catch { return { state: was.endpoint ? 'unknown' : 'off' }; }
  // The page was closed before the answer came, or its storage was cleared. The server may hold a place that nobody here knows of
  if (!was.endpoint) { if (s) { await s.unsubscribe().catch(() => false); await forget(s.endpoint); } return { state: 'off' }; }
  // Permission was withdrawn, or the browser dropped it. Do not leave the place behind on the server
  if (!s || can() !== 'ok') { await leave(); save({ ...saved(), lost: true }); return { state: 'off' }; }
  const offer = await pushOffer(); if (!offer) return { state: 'unknown' }; if (offer === 'off') return { state: 'server' };
  // The server would accept this address, but push services refuse messages signed with another key. A new one needs a click in some browsers
  if (!same(s.options.applicationServerKey, raw(offer.key))) return { state: 'renew' };
  const j = s.toJSON();
  try { await post('/push/subscribe', { endpoint: s.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, lat: was.at![0], lon: was.at![1], kinds: was.kinds, ...(s.endpoint !== was.endpoint && { replaces: was.endpoint }) }); }
  catch (e) { return { state: e instanceof Failed && e.no ? 'renew' : 'unknown' }; }
  if (s.endpoint !== was.endpoint) save({ ...saved(), endpoint: s.endpoint }); return { state: 'on', late: offer.late };
}
/** For the page's own notices: closes the pushed copy of the same warning. */
export async function closePushed(r: ServiceWorkerRegistration, hazard?: string) { if (hazard) try { for (const n of await r.getNotifications({ tag: `radar4you push ${hazard.replace(/~\d+$/, '')}` })) n.close(); } catch { /* not supported */ } }
