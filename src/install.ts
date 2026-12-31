/** Installing the app, and opening it without a network. Browsers only allow both on https. */
import { create } from 'zustand';
interface Ask extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: string }> }
/** `ask`: the browser offers it. `ios`: Safari there has no prompt, so we say how. */
export type How = 'ask' | 'ios' | null;
export const useInstall = create<{ how: How }>(() => ({ how: null }));
let ask: Ask | null = null;
const standing = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPads call themselves Macs, but no Mac has a touch screen. */
export const isIos = (ua: string, touch: number) => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
export function startInstall() {
  if (!isSecureContext || !('serviceWorker' in navigator)) return;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e as Ask; useInstall.setState({ how: 'ask' }); });
  addEventListener('appinstalled', () => { ask = null; useInstall.setState({ how: null }); });
  if (isIos(navigator.userAgent, navigator.maxTouchPoints) && !standing()) useInstall.setState({ how: 'ios' });
  // After the page is up: keeping the files for later must not slow down the first radar picture
  if (import.meta.env.PROD) { const go = () => setTimeout(() => void navigator.serviceWorker.register('alerts-sw.js').catch(() => {}), 8000); if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); }
}
/** Call only from a click. The browser gives each offer once. */
export async function install() { const a = ask; if (!a) return; ask = null; useInstall.setState({ how: null }); await a.prompt(); }
