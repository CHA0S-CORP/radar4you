/** Video export against a stand-in recorder that counts time as the real one does: only while it is recording. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_VIDEO, sniff, videoKind, videoMaker, videoName, videoSize, videoTypes } from '../src/ui/video';

const WEBM = [0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0], MP4 = [0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70];
let can: (t: string) => boolean, bytes: (t: string) => number[], breaks: (t: string) => boolean, shots: { n: number; at: number }[], tracks: { stop: ReturnType<typeof vi.fn> }[], made: Recorder[], bitmaps: number, hidden: boolean, listeners: Set<() => void>, drawn: number, slow: number;
class Recorder {
  static isTypeSupported = (t: string) => can(t); state = 'inactive'; onstart?: () => void; onstop?: () => void; ondataavailable?: (e: object) => void; onerror?: (e: object) => void; ran = 0; since = 0;
  constructor(public stream: unknown, public o: { mimeType: string }) { made.push(this); }
  get time() { return this.ran + (this.state === 'recording' ? performance.now() - this.since : 0); }
  start() { this.state = 'recording'; this.since = performance.now(); setTimeout(() => this.onstart?.(), slow); if (breaks(this.o.mimeType)) setTimeout(() => this.onerror?.({ error: new Error('encoder broke') }), 60); }
  pause() { this.ran = this.time; this.state = 'paused'; } resume() { this.state = 'recording'; this.since = performance.now(); }
  stop() { this.ran = this.time; this.state = 'inactive'; setTimeout(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes(this.o.mimeType))]) }); this.onstop?.(); }, 5); }
}
class Canvas {
  width = 0; height = 0; constructor(public n = 0) {}
  getContext() { return { drawImage: (b: { n: number }) => { drawn = b.n; } }; }
  captureStream() { const t = { stop: vi.fn(), requestFrame: () => shots.push({ n: drawn, at: made.at(-1)!.time }) }; tracks.push(t); return { getVideoTracks: () => [t], getTracks: () => [t] }; }
  toBlob(f: (b: Blob) => void) { setTimeout(() => f(Object.assign(new Blob(['x']), { n: this.n, w: this.width, h: this.height })), 30 - this.n * 5); }
}
const pic = (n: number, w = 801, h = 601) => Object.assign(new Canvas(n), { width: w, height: h }) as unknown as HTMLCanvasElement;
const hide = (v: boolean) => { hidden = v; for (const f of [...listeners]) f(); };
/** When each picture first showed, in recorder time. */
const firsts = () => { const m = new Map<number, number>(); for (const s of shots) if (!m.has(s.n)) m.set(s.n, s.at); return [...m]; };
beforeEach(() => {
  vi.useFakeTimers(); can = () => true; bytes = (t) => (t.includes('mp4') ? MP4 : WEBM); breaks = () => false; shots = []; tracks = []; made = []; bitmaps = 0; hidden = false; listeners = new Set(); drawn = -1; slow = 5;
  vi.stubGlobal('MediaRecorder', Recorder); vi.stubGlobal('HTMLCanvasElement', Canvas); vi.stubGlobal('document', { get hidden() { return hidden; }, createElement: () => new Canvas(), addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) });
  vi.stubGlobal('createImageBitmap', async (b: { n: number; w: number; h: number }) => { bitmaps++; return { n: b.n, width: b.w, height: b.h, close: () => { bitmaps--; } }; });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const film = async (delays: number[], o: Parameters<typeof videoMaker>[0] = {}) => { const m = videoMaker(o), all = Promise.all(delays.map((d, i) => m.add(pic(i), d))); await vi.advanceTimersByTimeAsync(100); await all; return m; };
const tidy = () => { expect(bitmaps).toBe(0); expect(listeners.size).toBe(0); for (const t of tracks) expect(t.stop).toHaveBeenCalled(); for (const r of made) expect(r.state).toBe('inactive'); };

describe('pieces', () => {
  it('makes even sides within what players take', () => {
    expect(videoSize(801, 601)).toEqual({ w: 800, h: 600, k: 1 }); expect(videoSize(800, 600)).toEqual({ w: 800, h: 600, k: 1 }); const s = videoSize(1200, 3841); expect(s.h).toBe(1920); expect(s.w % 2).toBe(0); expect(s.w / s.h).toBeCloseTo(1200 / 3841, 2); expect(videoSize(1, 1)).toMatchObject({ w: 2, h: 2 });
  });
  it('prefers MP4, and says so when nothing can be recorded', () => {
    expect(videoTypes()[0]).toMatch(/^video\/mp4;codecs=avc1/); expect(videoKind()).toBe('mp4'); expect(videoTypes(1920, 1920)[0]).toContain('640033');
    can = (t) => t.includes('webm'); expect(videoKind()).toBe('webm'); can = () => false; expect(videoKind()).toBeNull(); expect(() => videoMaker()).toThrow(NO_VIDEO); vi.stubGlobal('MediaRecorder', undefined); expect(videoKind()).toBeNull();
  });
  it('knows a file by its first bytes', () => { expect(sniff(new Uint8Array(WEBM))).toBe('webm'); expect(sniff(new Uint8Array(MP4))).toBe('mp4'); expect(sniff(new Uint8Array(12))).toBeNull(); expect(sniff(new Uint8Array())).toBeNull(); expect(videoName('KTLX_20240521T2042.gif', { ext: 'webm' })).toBe('KTLX_20240521T2042.webm'); });
});
describe('recording', () => {
  it('shows every picture in order for as long as asked, with the pause at the end', async () => {
    const parts: number[] = [], m = await film([250, 250, 250, 1200], { progress: (p) => parts.push(p) }), p = m.finish(); await vi.advanceTimersByTimeAsync(4000); const v = (await p)!;
    expect(v).toMatchObject({ ext: 'mp4', ms: 1950, w: 800, h: 600 }); expect(v.blob.type).toBe('video/mp4'); expect(firsts().map(([n]) => n)).toEqual([0, 1, 2, 3]);
    for (const [i, at] of [0, 250, 500, 750].entries()) expect(Math.abs(firsts()[i][1] - at)).toBeLessThan(15);
    const end = shots.at(-1)!; expect(end.n).toBe(3); expect(Math.abs(end.at - 1950)).toBeLessThan(15); expect(shots.filter((s) => s.n === 3).length).toBeGreaterThan(10); expect(parts.at(-1)).toBe(1); expect([...parts].sort((a, b) => a - b)).toEqual(parts); tidy();
  });
  it('does not add up small delays over many pictures', async () => { const m = await film(Array(60).fill(17)), p = m.finish(); await vi.advanceTimersByTimeAsync(4000); await p; expect(Math.abs(shots.at(-1)!.at - 60 * 17)).toBeLessThan(25); tidy(); });
  it('does not rush pictures by when the recorder is slow to start', async () => { slow = 150; const m = await film(Array(10).fill(50)), p = m.finish(); await vi.advanceTimersByTimeAsync(4000); await p; const f = firsts(); expect(f.length).toBe(10); for (let i = 1; i < f.length; i++) expect(f[i][1] - f[i - 1][1]).toBeGreaterThan(40); });
  it('does not count a slow start into the first picture', async () => { slow = 150; const m = await film([250, 250]), p = m.finish(); await vi.advanceTimersByTimeAsync(4000); await p; expect(Math.abs(shots.find((s) => s.n === 1)!.at - 250)).toBeLessThan(15); });
  it('stands still while the tab is hidden', async () => {
    const waits: boolean[] = [], m = await film([500, 500, 500], { waiting: (h) => waits.push(h) }), p = m.finish(); await vi.advanceTimersByTimeAsync(700); hide(true); expect(made[0].state).toBe('paused'); await vi.advanceTimersByTimeAsync(60000); expect(firsts().length).toBe(2); hide(false); await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toBeTruthy(); expect(Math.abs(firsts()[2][1] - 1000)).toBeLessThan(15); expect(Math.abs(shots.at(-1)!.at - 1500)).toBeLessThan(15); expect(waits).toEqual([true, false]); tidy();
  });
  it('waits to begin when the tab is already hidden', async () => { hidden = true; const m = await film([300, 300]), p = m.finish(); await vi.advanceTimersByTimeAsync(5000); expect(made.length).toBe(0); hide(false); await vi.advanceTimersByTimeAsync(3000); expect((await p)!.ms).toBe(600); expect(Math.abs(shots.at(-1)!.at - 600)).toBeLessThan(15); tidy(); });
  it.each([0, 300])('stops at once and tidies up when cancelled after %i ms', async (ms) => { const c = new AbortController(), m = await film([500, 500, 500], { signal: c.signal }), p = m.finish(); await vi.advanceTimersByTimeAsync(ms); c.abort(); await vi.advanceTimersByTimeAsync(20); expect(await p).toBeNull(); tidy(); });
  it('cancels while the tab is hidden', async () => { const c = new AbortController(), m = await film([500, 500], { signal: c.signal }), p = m.finish(); await vi.advanceTimersByTimeAsync(200); hide(true); c.abort(); await vi.advanceTimersByTimeAsync(20); expect(await p).toBeNull(); tidy(); });
  it('tries the next type when the browser cannot make what it promised', async () => { breaks = (t) => t.includes('mp4'); const m = await film([200, 200]), p = m.finish(); await vi.advanceTimersByTimeAsync(8000); expect((await p)!.ext).toBe('webm'); tidy(); });
  it('names the file by what came out, not by what was asked for', async () => { bytes = () => WEBM; const m = await film([200, 200]), p = m.finish(); await vi.advanceTimersByTimeAsync(3000); const v = (await p)!; expect(v.ext).toBe('webm'); expect(v.blob.type).toBe('video/webm'); });
  it('gives a plain reason when every type fails', async () => { bytes = () => []; const m = await film([100, 100]), p = m.finish().catch((e: Error) => e.message); await vi.advanceTimersByTimeAsync(20000); expect(await p).toBe('the recorder made no usable video'); tidy(); });
  it('refuses pictures of another size, and none at all', async () => { const m = await film([100]); await expect(m.add(pic(1, 700, 601), 100)).rejects.toThrow('changed size'); await expect(videoMaker().finish()).rejects.toThrow('not ready'); });
});
