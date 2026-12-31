/**
 * Video of the same pictures a GIF is made from, with the browser's own recorder.
 * The recorder works in real time and scans take uneven time to load, so pictures are kept first and played to it afterwards.
 */
export type VideoExt = 'mp4' | 'webm';
export interface Video { blob: Blob; ext: VideoExt; /** Length in ms, as asked for. */ ms: number; w: number; h: number }
export interface VideoOptions {
  signal?: AbortSignal;
  /** Share of the recording that is done, 0 to 1. */
  progress?: (part: number) => void;
  /** Recording stands still because the tab is hidden (true), or goes on (false). */
  waiting?: (hidden: boolean) => void;
}
export interface VideoMaker {
  /** Keep one picture and how long it shows, in ms. The canvas can be reused once this settles. */
  add(c: HTMLCanvasElement, delay: number): Promise<void>;
  /** Record everything kept. Null when it was cancelled. */
  finish(): Promise<Video | null>;
}
export const NO_VIDEO = 'This browser cannot record video. Make a GIF instead, or try a newer version of Chrome, Edge, Firefox or Safari.';
const LONGEST = 1920, BEAT = 40;

/** Even sides, which video needs, and no side longer than common players take. `k` is the scale of the picture; an odd last row or column is cut, not squeezed. */
export function videoSize(w: number, h: number): { w: number; h: number; k: number } {
  const k = Math.min(1, LONGEST / Math.max(w, h)), even = (n: number) => Math.max(2, 2 * Math.floor((n * k + 1e-6) / 2)); return { w: even(w), h: even(h), k };
}
/** Types to try, best first. H.264 in MP4 plays nearly everywhere; its level has to allow for the size. */
export function videoTypes(w = 1280, h = 720): string[] {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return [];
  const blocks = Math.ceil(w / 16) * Math.ceil(h / 16), avc = [...(blocks <= 3600 ? ['4D401F'] : []), ...(blocks <= 8192 ? ['640028'] : []), '640033'];
  return [...avc.map((c) => `video/mp4;codecs=avc1.${c}`), 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].filter((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } });
}
/** What this browser would make, or null when it cannot. For the words on a button. */
export const videoKind = (): VideoExt | null => { const t = videoTypes()[0]; return !t ? null : t.startsWith('video/mp4') ? 'mp4' : 'webm'; };
/** What the file really is, by its first bytes. Browsers do not always make what they were asked for. */
export function sniff(b: Uint8Array): VideoExt | null {
  return b.length < 8 ? null : b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 ? 'webm' : String.fromCharCode(...b.slice(4, 8)) === 'ftyp' ? 'mp4' : null;
}

class Cancelled extends Error {}
/** Resolves after `ms`, or at once when cancelled or when the recorder fails. */
const nap = (ms: number, wake: Set<() => void>) => new Promise<void>((r) => { const done = () => { clearTimeout(t); wake.delete(done); r(); }, t = setTimeout(done, ms); wake.add(done); });
interface Kept { png: Blob; delay: number }

async function record(kept: Kept[], size: ReturnType<typeof videoSize>, type: string, o: VideoOptions): Promise<Video> {
  const canvas = document.createElement('canvas'); canvas.width = size.w; canvas.height = size.h;
  // The context has to exist before the stream does
  const x = canvas.getContext('2d', { alpha: false }); if (!x) throw new Error('the browser could not make the picture');
  const total = kept.reduce((t, p) => t + p.delay, 0), wake = new Set<() => void>(), parts: Blob[] = [];
  let stream: MediaStream | null = null, rec: MediaRecorder | null = null, next: Promise<ImageBitmap> | null = null, now: ImageBitmap | null = null, failed: Error | null = null, due = 0, hiddenAt: number | null = null, live = false;
  const rouse = () => { for (const f of [...wake]) f(); }, check = () => { if (o.signal?.aborted) throw new Cancelled(); if (failed) throw failed; };
  // A hidden tab hands the recorder no pictures and slows timers. Both the recording and the count stand still until it shows again
  const seen = () => {
    if (document.hidden && hiddenAt === null) { hiddenAt = performance.now(); if (live && rec?.state === 'recording') rec.pause(); o.waiting?.(true); }
    else if (!document.hidden && hiddenAt !== null) { due += performance.now() - hiddenAt; hiddenAt = null; if (live && rec?.state === 'paused') rec.resume(); o.waiting?.(false); rouse(); }
  };
  const shown = async () => { while (hiddenAt !== null) { await nap(1000, wake); check(); } };
  try {
    document.addEventListener('visibilitychange', seen); o.signal?.addEventListener('abort', rouse); seen(); check(); await shown();
    stream = canvas.captureStream(0); let track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    // Without a way to ask for each picture, let the browser take them as they are drawn
    if (!track?.requestFrame) { stream.getTracks().forEach((t) => t.stop()); stream = canvas.captureStream(30); track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack; }
    const r = rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(Math.min(16e6, Math.max(4e6, size.w * size.h * 10))) });
    let ended = false; r.onstop = () => { ended = true; rouse(); };
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; r.onerror = (e) => { failed = new Error((e as unknown as { error?: Error }).error?.message || 'the recorder failed'); rouse(); };
    const paint = () => { if (now) { x.drawImage(now, 0, 0, now.width * size.k, now.height * size.k); track.requestFrame?.(); } };
    const load = (i: number) => { const p = i < kept.length ? createImageBitmap(kept[i].png) : null; p?.catch(() => {}); return p; };
    now = await load(0); next = load(1); check(); await shown();
    const started = new Promise<void>((ok) => { r.onstart = () => { ok(); rouse(); }; });
    // Chrome counts from this call, though it can take a fifth of a second to say that it has started
    x.drawImage(now!, 0, 0, now!.width * size.k, now!.height * size.k); live = true; due = performance.now(); r.start(); await Promise.race([started, nap(1000, wake)]); check(); let done = 0;
    for (let i = 0; i < kept.length; i++) {
      if (i) { const b = await next!; next = null; now?.close(); now = b; next = load(i + 1); check(); }
      await shown(); paint();
      // Counted from the start, so small delays do not add up. After a real hold-up the rest moves along, or pictures would rush by to catch up
      const late = performance.now(); if (late - due > Math.max(BEAT, i ? 0 : kept[i].delay)) due = late; due += kept[i].delay;
      // A picture that stands still is sent again and again. Otherwise it gets no length, and the pause at the end would be lost
      for (;;) { await shown(); const left = due - performance.now(); if (left <= 0) break; await nap(Math.min(left, BEAT), wake); check(); if (ended) throw new Error('the recorder stopped early'); if (hiddenAt === null && due - performance.now() > BEAT / 2) paint(); }
      done += kept[i].delay; o.progress?.(done / total);
    }
    await shown(); paint(); await nap(BEAT, wake); check(); live = false; if (r.state !== 'inactive') r.stop();
    for (const end = performance.now() + 10000; !ended; ) { check(); if (performance.now() > end) throw new Error('the recorder did not finish'); await nap(200, wake); } check();
    const head = parts.length ? new Uint8Array(await new Blob(parts.slice(0, 2)).slice(0, 16).arrayBuffer()) : new Uint8Array(), ext = sniff(head); if (!ext) throw new Error('the recorder made no usable video'); check();
    return { blob: new Blob(parts, { type: `video/${ext}` }), ext, ms: total, w: size.w, h: size.h };
  } finally {
    live = false; document.removeEventListener('visibilitychange', seen); o.signal?.removeEventListener('abort', rouse); rouse(); if (hiddenAt !== null) o.waiting?.(false);
    try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* already gone */ }
    stream?.getTracks().forEach((t) => t.stop()); now?.close(); void next?.then((b) => b.close(), () => {}); canvas.width = canvas.height = 0;
  }
}

/** Collects pictures one at a time, as the GIF maker does, then records them. Throws with a plain message when video cannot be made. */
export function videoMaker(o: VideoOptions = {}): VideoMaker {
  if (!videoTypes().length) throw new Error(NO_VIDEO);
  const kept: Kept[] = []; let w = 0, h = 0, used = false;
  return {
    async add(c, delay) {
      if (used) throw new Error('the video is already being recorded'); if (!c.width || !c.height) throw new Error('there was no picture to add');
      if (w && (c.width !== w || c.height !== h)) throw new Error('the window or layout changed size'); w = c.width; h = c.height;
      // The place is taken now, so pictures stay in order however long each one takes to pack
      const k = { png: null as unknown as Blob, delay: Number.isFinite(delay) ? Math.max(16, delay) : 100 }; kept.push(k);
      k.png = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the browser could not keep a picture'))), 'image/png'));
    },
    async finish() {
      if (o.signal?.aborted) { kept.length = 0; return null; } if (!kept.length || kept.some((k) => !k.png)) throw new Error('the pictures are not ready'); used = true;
      const size = videoSize(w, h); let why = new Error(NO_VIDEO);
      // A browser can claim a type and then fail to make it, so the next one is tried with the same pictures
      try { for (const type of videoTypes(size.w, size.h)) try { return await record(kept, size, type, o); } catch (e) { if (e instanceof Cancelled) return null; why = e as Error; o.progress?.(0); } throw why; } finally { kept.length = 0; }
    },
  };
}
/** The name of a GIF or picture with the ending that fits this video. */
export const videoName = (name: string, v: Pick<Video, 'ext'>) => `${name.replace(/\.[a-z0-9]+$/i, '')}.${v.ext}`;
