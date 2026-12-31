import { Component, type ReactNode } from 'react';
import { resetSettings } from '../state';
/** If drawing the page fails, say so and offer a way back instead of leaving a blank screen. */
export class Guard extends Component<{ children: ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { failed: e instanceof Error ? e.message : String(e) }; }
  render() {
    if (this.state.failed === null) return this.props.children;
    return <main className="crash" role="alert"><h1>Radar4You stopped</h1><p>Reload the page to carry on. Your settings are saved.</p><p className="dim">{this.state.failed}</p><p>If it stops again, a damaged setting may be the cause. Resetting clears your markers, color tables and map layers too.</p><div style={{ display: 'flex', gap: 8 }}><button className="cr-btn primary" onClick={() => location.reload()}>Reload</button><button className="cr-btn" onClick={() => { resetSettings(); location.reload(); }}>Reset settings</button></div></main>;
  }
}
