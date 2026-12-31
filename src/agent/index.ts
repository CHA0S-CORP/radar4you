/**
 * Lets an AI agent read the radar and move the view. The same tools are offered in two ways: WebMCP, where the browser has it,
 * and `window.radar4you`, for agents that drive the page through developer tools.
 */
import { toolByName, tools, type ToolDef } from './tools';
import { useAgent } from './store';

export { setShareLocation, useAgent } from './store';

/** Runs one tool. Never throws: an agent can act on a message, not on a stack trace. */
export async function call(name: string, args: unknown = {}): Promise<unknown> {
  const t = toolByName(name); let ok = false;
  try {
    if (!t) return { error: `There is no tool called ${String(name).slice(0, 60)}. Tools: ${tools.map((x) => x.name).join(', ')}.` };
    if (typeof args === 'string') args = JSON.parse(args);
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return { error: 'Arguments must be an object.' };
    const extra = Object.keys(args).filter((k) => !(k in t.properties)), lack = (t.required ?? []).filter((k) => (args as Record<string, unknown>)[k] === undefined);
    if (extra.length) return { error: `${t.name} does not take ${extra.join(', ').slice(0, 120)}. It takes: ${Object.keys(t.properties).join(', ') || 'nothing'}.` };
    if (lack.length) return { error: `${t.name} needs ${lack.join(', ')}.` };
    const r = await t.run(args as Record<string, unknown>); ok = true; return r;
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  finally { useAgent.setState((s) => ({ calls: s.calls + 1, last: { tool: t?.name ?? 'unknown', at: Date.now(), ok } })); }
}
const schema = (t: ToolDef) => ({ type: 'object', properties: t.properties, required: t.required ?? [], additionalProperties: false });
const describe = (t: ToolDef) => ({ name: t.name, description: t.description, inputSchema: schema(t), annotations: { readOnlyHint: !t.drives, untrustedContentHint: !!t.outside } });

interface ModelContext { registerTool(t: object, o?: { signal: AbortSignal }): Promise<void> | void }
let started = false;
export function startAgent(): void {
  if (started || typeof window === 'undefined') return; started = true;
  Object.defineProperty(window, 'radar4you', { value: Object.freeze({ tools: () => tools.map(describe), call }), configurable: false, writable: false });
  const mc = (document as unknown as { modelContext?: ModelContext }).modelContext;
  if (typeof mc?.registerTool === 'function') void register(mc);
}
async function register(mc: ModelContext) {
  const all = new AbortController();
  try {
    for (const t of tools) await mc.registerTool({ ...describe(t), execute: async (a: unknown) => JSON.stringify(await call(t.name, a ?? {})) }, { signal: all.signal });
    useAgent.setState({ webmcp: 'on' });
  } catch { all.abort(); useAgent.setState({ webmcp: 'failed' }); }
}
