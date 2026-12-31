/** Alert settings and what is known right now. Kept apart from the app's own state so neither redraws the other. */
import { create } from 'zustand';
import { KINDS, type Kind, type Notice } from './kinds';
import type { Memory } from './decide';
import type { Outlook } from './outlook';

export interface Settings { kinds: Record<Kind, boolean>; /** Places the person switched off. */ off: string[]; /** Browser notifications, only after a click. */ notify: boolean; sound: boolean; vibrate: boolean; quiet: { on: boolean; from: string; to: string } }
interface AlertState extends Settings { outlooks: Outlook[]; /** Shown on screen until dismissed, newest first. */ showing: Notice[]; /** Everything from this visit, newest first. */ past: Notice[]; /** Why nothing is being watched, in plain words. */ paused: string }
const KEY = 'radar4you-alerts', time = (v: unknown): v is string => typeof v === 'string' && /^\d\d:\d\d$/.test(v);
const saved: Record<string, any> = (() => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })();
export const useAlerts = create<AlertState>(() => ({
  kinds: Object.fromEntries(KINDS.map((k) => [k.id, typeof saved.kinds?.[k.id] === 'boolean' ? saved.kinds[k.id] : k.on])) as Record<Kind, boolean>,
  off: Array.isArray(saved.off) ? saved.off.filter((x: unknown) => typeof x === 'string') : [], notify: saved.notify === true, sound: saved.sound === true, vibrate: saved.vibrate === true,
  quiet: { on: saved.quiet?.on === true, from: time(saved.quiet?.from) ? saved.quiet.from : '22:00', to: time(saved.quiet?.to) ? saved.quiet.to : '07:00' },
  outlooks: [], showing: [], past: [], paused: '',
}));
/** What was already told, so a reload does not tell it again. It holds place keys and warning numbers, and stays on this device. */
export const memory: { now: Memory } = { now: (() => { const m = saved.memory, o: Memory = {}; if (m && typeof m === 'object') for (const [k, v] of Object.entries(m as Memory)) if (v && Number.isFinite(v.until) && Number.isFinite(v.fired) && Number.isFinite(v.last)) o[k] = v; return o; })() };
export function keepAlerts() { const { kinds, off, notify, sound, vibrate, quiet } = useAlerts.getState(); try { localStorage.setItem(KEY, JSON.stringify({ kinds, off, notify, sound, vibrate, quiet, memory: memory.now })); } catch { /* storage unavailable or full */ } }
useAlerts.subscribe((s, p) => { if ((['kinds', 'off', 'notify', 'sound', 'vibrate', 'quiet'] as const).some((k) => s[k] !== p[k])) keepAlerts(); });
