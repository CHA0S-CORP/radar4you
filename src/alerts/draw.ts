/** Arrival labels at watched places, and where the selected storm passes them. */
import type { Map as MlMap } from 'maplibre-gl';
import { D2R, destination, rangeAz } from '../radar/geo';
import type { useApp } from '../state';
import type { Outlook } from './outlook';
import { useAlerts } from './store';
import { about, clock, far, span } from './words';

const UI = '"Barlow Semi Condensed", sans-serif', INK = 'rgba(16,18,31,.85)';
/** At most two short lines: the rain, and the worst thing with it. */
export function placeLines(o: Outlook): { text: string; hot: boolean }[] {
  const out: { text: string; hot: boolean }[] = [], r = o.rain; if (o.blind || !r) return out;
  if (r.state === 'raining') out.push({ text: r.end && !r.end.more && r.end.to > 0 ? `Rain now, about ${Math.max(5, Math.round((r.end.from + r.end.to) / 10) * 5)} more min` : 'Rain now', hot: false });
  else if (r.eta && r.eta[1] <= 45) out.push({ text: `${r.state === 'coming' ? 'Rain' : 'Maybe rain'} ${span(r.eta)}`, hot: false });
  const spin = o.spins.find((s) => s.dist < 16), debris = o.spins.find((s) => s.debris && s.dist < 40);
  const worst = debris ? 'Possible debris nearby' : spin ? 'Rotation nearby' : o.hail && o.hail.p >= 0.4 ? (o.hail.here ? 'Hail possible now' : `Hail possible ${span(o.hail.eta)}`) : o.wind ? `Strong wind ${span(o.wind.eta)}` : o.light && o.light.close >= 2 ? 'Lightning close' : ''; if (worst) out.push({ text: worst, hot: true });
  return out;
}
/** Label for a tick on a storm's path. Live shows the clock time, so an older scan cannot make a storm look later than it is. */
export const tick = (live: boolean, scan: number | undefined, min: number) => (live && scan ? clock(scan + min * 60000) : `${min} min`);
export function drawAlerts(c: CanvasRenderingContext2D, map: MlMap, s: ReturnType<typeof useApp.getState>) {
  const { outlooks } = useAlerts.getState(), zoom = map.getZoom(); if (s.mode !== 'live' || s.index < s.frames.length - 1 || !outlooks.length || zoom < 5.6) return;
  const w = c.canvas.clientWidth || c.canvas.width, h = c.canvas.clientHeight || c.canvas.height, P = (lat: number, lon: number) => map.project([lon, lat]), used: [number, number, number, number][] = [];
  c.textBaseline = 'middle'; c.lineJoin = c.lineCap = 'round';
  const put = (t: string, x: number, y: number, col: string, px = 12.5) => {
    c.font = `600 ${px}px ${UI}`; const q = c.measureText(t).width; let X = Math.max(4, Math.min(x, w - q - 4)); if (x > w - q - 4) X = Math.max(4, w - q - 4);
    if (used.some(([a, b, e, f]) => X < e && X + q > a && y - 8 < f && y + 8 > b)) return false; used.push([X, y - 8, X + q, y + 8]);
    c.textAlign = 'left'; c.strokeStyle = INK; c.lineWidth = 3.5; c.strokeText(t, X, y); c.fillStyle = col; c.fillText(t, X, y); return true;
  };
  for (const o of outlooks) {
    const at = o.place.me ? s.me : o.place.at; if (!at) continue; const p = P(...at), dx = o.place.me ? 12 : 8; if (p.x < -20 || p.y < -20 || p.x > w + 20 || p.y > h + 20) continue;
    placeLines(o).forEach((l, i) => put(l.text, p.x + dx, p.y + 16 + i * 15, l.hot ? '#ffd84d' : '#e9ebf5'));
  }
  // Only the selected storm shows where it passes, and only for the place it matters to most
  const cell = s.cell && s.layers.cells ? outlooks.flatMap((o) => o.passes.filter((q) => q.id === s.cell && q.eta && (q.how === 'over' || q.how === 'near')).map((q) => ({ o, q }))).sort((a, b) => a.q.miss - b.q.miss)[0] : undefined, st = cell?.q.storm, R = s.frames.find((f) => f.info)?.info?.site;
  if (cell && st?.uv && R) {
    const at = cell.o.place.me && s.me ? s.me : cell.o.place.at, sp = Math.hypot(st.uv.u, st.uv.v), go = Math.atan2(st.uv.u, st.uv.v) / D2R, from = destination(R.lat, R.lon, Math.hypot(...st.at), Math.atan2(...st.at) / D2R), now = s.now;
    const way = rangeAz(from[0], from[1], at[0], at[1]), along = way.s * Math.cos((way.az - go) * D2R); if (along <= 0) return;
    const near = P(...destination(from[0], from[1], along, go)), p = P(...at), when = Math.max(0, (st.t + (along * 1e6) / sp - now) / 60000);
    if (Math.hypot(near.x - p.x, near.y - p.y) > 14) { c.setLineDash([3, 5]); c.beginPath(); c.moveTo(near.x, near.y); c.lineTo(p.x, p.y); c.strokeStyle = '#ffb48f'; c.lineWidth = 1.4; c.stroke(); c.setLineDash([]); }
    c.beginPath(); c.arc(near.x, near.y, 4, 0, 7); c.fillStyle = '#ffb48f'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
    // To the left of the path: the times along it are written on the right
    const text = `Closest about ${about(now, when)}, ${far(cell.q.miss, s.imperial)}`; c.font = `600 12px ${UI}`; put(text, near.x - 10 - c.measureText(text).width, near.y - 12, '#ffb48f', 12);
  }
}
