/** Browser notifications, sound and vibration. Nothing here asks for permission except from a click. */
import type { Notice } from './kinds';
import { useAlerts } from './store';
import { closePushed } from './push';

export type Can = 'ok' | 'ask' | 'denied' | 'insecure' | 'missing';
/** What this browser allows here and now. */
export function can(): Can {
  if (typeof window === 'undefined') return 'missing'; if (!isSecureContext) return 'insecure'; if (!('Notification' in window)) return 'missing';
  return Notification.permission === 'granted' ? 'ok' : Notification.permission === 'denied' ? 'denied' : 'ask';
}
export const CANNOT: Record<Exclude<Can, 'ok' | 'ask'>, string> = {
  insecure: 'Notifications only work on a secure (https) address. Open Radar4You through its https address to use them. Alerts still show on this page.',
  missing: 'This browser cannot show notifications. On iPhone and iPad, add Radar4You to the Home Screen first. Alerts still show on this page.',
  denied: 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again. Alerts still show on this page.',
};
let worker: Promise<ServiceWorkerRegistration | null> | undefined;
/** Android only shows notifications through a service worker. Ours also shows warnings the server pushes, for people who turned that on. */
const register = () => (worker ??= 'serviceWorker' in navigator ? navigator.serviceWorker.register('alerts-sw.js').then(async (r) => (r.active ? r : await Promise.race([navigator.serviceWorker.ready, new Promise<null>((ok) => setTimeout(() => ok(null), 5000))])), () => null) : Promise.resolve(null));
/** Call only from a click. */
export async function askToNotify(): Promise<Can> {
  let c = can(); if (c === 'ask') { try { await Notification.requestPermission(); } catch { /* reported below */ } c = can(); }
  if (c === 'ok') { void register(); useAlerts.setState({ notify: true }); } else useAlerts.setState({ notify: false }); return c;
}
let audio: AudioContext | undefined;
/** Browsers only allow sound after a click, so the switch itself makes the first one. */
export function readySound() { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* no sound here */ } }
export function chime(urgent: boolean) {
  readySound(); if (!audio || audio.state === 'closed') return; const t0 = audio.currentTime + 0.03;
  (urgent ? [880, 660, 880, 660] : [660, 880]).forEach((f, i) => { const o = audio!.createOscillator(), g = audio!.createGain(), t = t0 + i * 0.22; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g).connect(audio!.destination); o.start(t); o.stop(t + 0.22); });
}
export const source = (n: Pick<Notice, 'official' | 'kind' | 'from'>) => (n.official ? n.from ?? 'National Weather Service' : n.from ? n.from : n.kind === 'lightning' || n.kind === 'quiet' ? 'Satellite estimate' : 'Radar estimate');
let opened: (n: Pick<Notice, 'link' | 'place'>) => void = () => {};
/** What a clicked notification does. */
export function onOpen(f: typeof opened) { opened = f; if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { const l = e.data?.radar4youAlert; if (l && typeof l.place === 'string') opened({ place: l.place, link: l.link ?? {} }); }); if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) navigator.serviceWorker.startMessages(); if (useAlerts.getState().notify && can() === 'ok') void register(); }
/** False when the browser would not show it. The banner is always there as well. */
export async function pop(n: Notice): Promise<boolean> {
  if (can() !== 'ok') return false; const { vibrate } = useAlerts.getState(), body = [`${source(n)}.`, ...n.lines].join(' ');
  const o: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = { body, tag: `radar4you ${n.key}`, renotify: true, requireInteraction: n.level === 3, silent: !vibrate, data: { place: n.place, link: n.link }, ...(vibrate && { vibrate: n.level === 3 ? [300, 120, 300, 120, 300] : [200] }) };
  try { const r = await register(); if (r) { await r.showNotification(n.title, o); void closePushed(r, n.link.hazard); return true; } } catch { /* try the plain way */ }
  try { const { vibrate: _v, ...plain } = o, x = new Notification(n.title, plain); x.onclick = () => { focus(); x.close(); opened(n); }; return true; } catch { return false; }
}
