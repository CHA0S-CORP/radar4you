/** What the page shows about the agent connection, and the one permission it needs from the person. */
import { create } from 'zustand';

const KEY = 'radar4you-agent';
interface AgentState {
  webmcp: 'off' | 'on' | 'failed';
  /** Position may be included in tool results, which go to whichever model is connected. Off until the person turns it on. */
  shareLocation: boolean;
  calls: number; last: { tool: string; at: number; ok: boolean } | null;
}
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}')?.shareLocation === true; } catch { return false; } };
export const useAgent = create<AgentState>(() => ({ webmcp: 'off', shareLocation: saved(), calls: 0, last: null }));
export function setShareLocation(on: boolean) {
  useAgent.setState({ shareLocation: on });
  try { localStorage.setItem(KEY, JSON.stringify({ shareLocation: on })); } catch { /* storage unavailable */ }
}
