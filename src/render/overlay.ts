import { SERVER } from '../host';
import type { Map as MlMap } from 'maplibre-gl';
import type { Shape, IconSheet } from '../data/placefile';
import { hazardsAt, inEffect, type Hazard, type HazardKind } from '../data/hazards';
import { destination, rangeAz } from '../radar/geo';
import { stations } from '../data/archive';
import { drawAlerts, tick } from '../alerts/draw';
import { hazardsShown, lookingBack, shownFrame, siteOf, stormFrame, trackOf, viewTime, type Card, type LL, type useApp } from '../state';
import { refTime } from '../national';
import { when } from '../time';
import { drawDiscussions, drawOutlook, drawStations } from './surfaceDraw';
import { signatureText } from '../radar/signatures';
import { arrows } from '../radar/dualdoppler';
import { PASS } from '../alerts/storms';

type S = ReturnType<typeof useApp.getState>;
export const HAZARD_COLOR: Record<HazardKind, string> = { tornado: '#ff5c6c', wind: '#ff8ae2', severe: '#ffd84d', flood: '#57e08d', marine: '#ffa35c', snow: '#8fd3ff', dust: '#dcb58a', watch: '#b9a2ff', river: '#3fb377', other: '#c9cfe6' };
const UI = '"Barlow Semi Condensed", sans-serif', INK = 'rgba(16,18,31,.85)';
const sheets = new Map<string, HTMLImageElement>();
const sheet = (i: IconSheet, redraw: () => void) => { if (!SERVER) return null; let m = sheets.get(i.url); if (!m) { m = new Image(); m.onload = redraw; m.src = `/relay?url=${encodeURIComponent(i.url)}`; sheets.set(i.url, m); } return m.complete && m.naturalWidth ? m : null; };
/** On the newest live scan warnings are drawn as of now, on every other scan as of that scan. */
/** Days 2 and 3 count from when they are issued. Day 1 also has to have begun. */
export const inForce = (o: { day: number; issued: number; begins: number; ends: number }, t: number) => o.issued <= t && o.ends > t && (o.day !== 1 || o.begins <= t);
export const hazardTime = (s: S) => (s.mode === 'live' && !lookingBack(s) ? s.now : viewTime(s));
/** Live warnings this old are no longer safe to call current. */
export const STALE = 180000;
export const hazardNotice = (s: S): string => s.hazardState === 'loading' ? 'Loading warnings' : s.mode === 'live' && s.hazardsAt && Math.max(s.now, Date.now()) - s.hazardsAt > STALE ? `Warnings are not updating. Last update ${when(s.hazardsAt)}` : lookingBack(s) && s.past?.state === 'loading' ? 'Loading older warnings' : lookingBack(s) && s.past?.state === 'failed' ? 'Older warnings could not be loaded' : s.hazardState === 'failed' && !s.hazardsAt && !lookingBack(s) ? 'Warnings could not be loaded. See weather.gov' : '';
/** Live warnings covering the person's own location. */
export const warningsHere = (s: S): Hazard[] => (s.mode === 'live' && s.me ? hazardsAt(s.hazards, s.now, s.me[0], s.me[1]) : []);
export interface Hit { x: number; y: number; r: number; title: string; body: string; card?: Card }

export function drawOverlay(c: CanvasRenderingContext2D, map: MlMap, s: S, here: boolean, redraw: () => void): Hit[] {
  const w = c.canvas.clientWidth || c.canvas.width, h = c.canvas.clientHeight || c.canvas.height, hits: Hit[] = [];
  const P = (lat: number, lon: number) => map.project([lon, lat]), inside = (p: { x: number; y: number }, m = 40) => p.x > -m && p.y > -m && p.x < w + m && p.y < h + m;
  c.lineJoin = c.lineCap = 'round'; c.textBaseline = 'middle';
  const stroke = (col: string, lw: number, dash: number[] = []) => { c.setLineDash([]); c.strokeStyle = INK; c.lineWidth = lw + 2.5; c.stroke(); c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = lw; c.stroke(); c.setLineDash([]); };
  const label = (t: string, x: number, y: number, col = '#e9ebf5', font = `600 13px ${UI}`, align: CanvasTextAlign = 'left') => { c.font = font; c.textAlign = align; c.strokeStyle = INK; c.lineWidth = 3.5; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
  const site = shownFrame(s)?.info?.site ?? siteOf(s.station), zoom = map.getZoom();

  if (s.layers.rings) {
    for (const r of [50, 100, 150, 200]) {
      const km = s.imperial ? r * 1.609344 : r; c.beginPath();
      for (let a = 0; a <= 360; a += 4) { const p = P(...destination(site.lat, site.lon, km, a)); a ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
      c.strokeStyle = 'rgba(233,235,245,.28)'; c.lineWidth = 1; c.stroke();
      const p = P(...destination(site.lat, site.lon, km, 45)); label(`${r} ${s.imperial ? 'mi' : 'km'}`, p.x + 4, p.y, '#a7afcd', `500 11px ${UI}`);
    }
  }
  if (s.layers.lightning && s.flashes.length) {
    const end = refTime(s), span = s.mode === 'live' && s.index >= s.frames.length - 1 ? 270000 : 150000, k = zoom < 6 ? 2.5 : 4.5;
    for (const f of s.flashes) {
      const p = P(f.lat, f.lon); if (!inside(p, 5)) continue; const age = Math.max(0, Math.min(1, (end - f.t) / span));
      c.beginPath(); c.moveTo(p.x - k, p.y); c.lineTo(p.x + k, p.y); c.moveTo(p.x, p.y - k); c.lineTo(p.x, p.y + k);
      c.globalAlpha = 1 - age * 0.75; c.strokeStyle = INK; c.lineWidth = 3.5; c.stroke(); c.strokeStyle = '#fff3b8'; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1;
      if (zoom >= 6) hits.push({ x: p.x, y: p.y, r: 7, title: 'Lightning', body: `${when(f.t)}, seen by satellite`, card: { kind: 'flash', id: `${f.t}${f.lat}`, at: [f.lat, f.lon], title: 'Lightning flash', body: `Seen by the GOES satellite at ${when(f.t)}.`, info: 'lightning' } });
    }
  }
  if (s.layers.sites && zoom > 4.3) for (const q of stations) {
    if (q.id === s.station || (q.kind === 'T' && zoom < 8) || (q.kind === 'X' && s.mode === 'live')) continue; const p = P(q.lat, q.lon); if (!inside(p)) continue;
    const r = zoom < 6 ? 3.5 : 5, on = Object.values(s.neighbors).some((l) => l?.some((n) => n.station === q.id));
    c.beginPath(); c.moveTo(p.x, p.y - r); c.lineTo(p.x + r, p.y + r * 0.8); c.lineTo(p.x - r, p.y + r * 0.8); c.closePath(); c.strokeStyle = INK; c.lineWidth = 3.5; c.stroke(); c.fillStyle = on ? '#a7afcd' : '#262b40'; c.fill(); c.strokeStyle = '#a7afcd'; c.lineWidth = 1.3; c.stroke();
    if (zoom > 6.3) label(q.id, p.x + 9, p.y, '#a7afcd', `500 11.5px ${UI}`);
    hits.push({ x: p.x, y: p.y, r: 11, title: `${q.id}, ${q.name}`, body: 'Click to use this radar', card: { kind: 'site', id: q.id, at: [q.lat, q.lon], title: `${q.id}, ${q.name}`, body: q.kind === 'T' ? 'Airport radar. Shorter range and very fine detail near the airport.' : on ? 'Already filling in part of this map. Select it for storm detection, all tilts, slices and 3D.' : 'Weather Service radar, useful out to about 140 miles.' } });
  }
  const near = (pts: { x: number; y: number }[], body: string, pf: { id: string; name: string }, from: { lat: number; lon: number }) => {
    // A line has no single spot to point at, so it gets one every 30 pixels along the part on screen
    let left = 0; for (let i = 1; i < pts.length && hits.length < 4000; i++) { const a = pts[i - 1], b = pts[i], d = Math.hypot(b.x - a.x, b.y - a.y); if (!(d > 0) || Math.max(a.x, b.x) < 0 || Math.max(a.y, b.y) < 0 || Math.min(a.x, b.x) > w || Math.min(a.y, b.y) > h) continue; // Only the stretch inside the view is walked, because a long line can be a million pixels when zoomed in
      let lo = 0, hi = 1; for (const [v, q] of [[a.x - b.x, a.x], [b.x - a.x, w - a.x], [a.y - b.y, a.y], [b.y - a.y, h - a.y]]) { if (!v) { if (q < 0) hi = -1; } else if (v < 0) lo = Math.max(lo, q / v); else hi = Math.min(hi, q / v); }
      for (let u = Math.max(left, Math.ceil((lo * d - left) / 30) * 30 + left); u <= hi * d && hits.length < 4000; u += 30) { const p = { x: a.x + ((b.x - a.x) * u) / d, y: a.y + ((b.y - a.y) * u) / d }, g = map.unproject([p.x, p.y]); hits.push({ ...p, r: 9, title: pf.name, body, card: { kind: 'place', id: `${pf.id}${from.lat}${from.lon}${body}`, at: [g.lat, g.lng], title: pf.name, body, info: 'placefiles' } }); }
      left = left > d ? left - d : (30 - ((d - left) % 30)) % 30; }
  };
  if (s.layers.placefiles) for (const pf of s.places) if (pf.on && pf.data) try {
    const nm = map.getBounds(), miles = rangeAz(nm.getCenter().lat, nm.getWest(), nm.getCenter().lat, nm.getEast()).s / 1.852;
    for (const q of pf.data.shapes as Shape[]) {
      if (q.thr < 999 && miles > q.thr) continue;
      const X = (p: { lat: number; lon: number; dx?: number; dy?: number }) => { const o = P(p.lat, p.lon); return { x: o.x + (p.dx ?? 0), y: o.y - (p.dy ?? 0) }; };
      const col = 'color' in q ? `rgba(${q.color[0]},${q.color[1]},${q.color[2]},${q.color[3] / 255})` : '';
      if (q.k === 'line') { const pts = q.pts.map(X); if (!pts.some((p) => inside(p, 600))) continue; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.strokeStyle = col; c.lineWidth = q.w; c.stroke(); if (q.hover) near(pts, q.hover.replace(/\\n/g, '\n'), pf, q.pts[0]); }
      else if (q.k === 'poly') { c.beginPath(); for (const r of q.rings) { r.map(X).forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); } c.fillStyle = col; c.fill('evenodd'); }
      else {
        const o = X(q.at), x = o.x + q.x, y = o.y - q.y; if (!inside({ x, y })) continue;
        if (q.k === 'text') label(q.text, x, y, col, pf.data.fonts[q.font] ?? `500 12px ${UI}`, 'center');
        else { const i = pf.data.icons[q.file], m = i && sheet(i, redraw); if (m) { const cols = Math.max(1, Math.floor(m.naturalWidth / i.w)), n = q.n - 1; c.save(); c.translate(x, y); c.rotate((q.rot * Math.PI) / 180); c.drawImage(m, (n % cols) * i.w, Math.floor(n / cols) * i.h, i.w, i.h, -i.hx, -i.hy, i.w, i.h); c.restore(); } else { c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.fillStyle = '#7fe0e6'; c.fill(); } }
        { const body = (q.hover ?? '').replace(/\\n/g, '\n'); if (body || q.k !== 'text') hits.push({ x, y, r: 12, title: pf.name, body, card: { kind: 'place', id: `${pf.id}${q.at.lat}${q.at.lon}${body}`, at: [q.at.lat, q.at.lon], title: pf.name, body: body || 'This item has no description.', info: 'placefiles' } }); }
      }
    }
  } catch { c.globalAlpha = 1; /* one bad file must not stop the warnings below from drawing */ }
  if (s.layers.outlook && !s.drill && s.outlook && inForce(s.outlook, hazardTime(s))) hits.push(...drawOutlook(c, map, s.outlook, s.outlookKind));
  if (s.layers.discussions && !s.drill) hits.push(...drawDiscussions(c, map, s.discussions, hazardTime(s)));
  if (s.layers.hazards && !s.drill) {
    const order: HazardKind[] = ['watch', 'river', 'other', 'dust', 'flood', 'marine', 'snow', 'severe', 'wind', 'tornado'], t = hazardTime(s), here = new Set(warningsHere(s).map((z) => z.id));
    for (const z of [...hazardsShown(s)].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
      if (!inEffect(z, t)) continue; const sel = z.id === s.hazard, mine = here.has(z.id) && z.kind !== 'watch' && z.kind !== 'river', quiet = z.kind === 'watch' || z.kind === 'river';
      const seen = z.rings.map((r) => r.map(([lon, lat]) => P(lat, lon))).filter((q) => { let l = Infinity, u = Infinity, x = -Infinity, y = -Infinity; for (const p of q) { l = Math.min(l, p.x); x = Math.max(x, p.x); u = Math.min(u, p.y); y = Math.max(y, p.y); } return x > -20 && y > -20 && l < w + 20 && u < h + 20; });
      if (!seen.length) continue; c.beginPath(); for (const q of seen) { q.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); }
      if (sel || mine) { c.fillStyle = HAZARD_COLOR[z.kind] + (mine ? '33' : '22'); c.fill('evenodd'); }
      if (quiet && !sel) { c.setLineDash(z.kind === 'river' ? [3, 5] : []); c.strokeStyle = HAZARD_COLOR[z.kind] + 'b0'; c.lineWidth = 1.2; c.stroke(); c.setLineDash([]); }
      else stroke(HAZARD_COLOR[z.kind], z.emergency ? 4 : mine ? 3.5 : sel ? 3 : z.kind === 'tornado' || z.kind === 'wind' ? 2.5 : 1.8, z.kind === 'flood' || z.kind === 'river' ? [7, 5] : []);
    }
  }
  { const z = s.layers.hazards && !s.drill ? hazardsShown(s).find((q) => q.id === s.hazard) : undefined, k = z?.track, t = hazardTime(s);
    // The forecaster gives where the storm was at an earlier minute. Carry it to the time on screen before looking ahead.
    if (z && k?.at && k.kt > 0 && inEffect(z, t) && !(k.t && Math.abs(t - k.t) > 5400000)) {
      const line = k.line ?? [k.at], gone = k.t ? (t - k.t) / 60000 : 0, to = (k.dir + 180) % 360, at = (q: LL, m: number) => P(...destination(q[0], q[1], (k.kt * 1.852 * (gone + m)) / 60, to)), mid: LL = [line.reduce((a, q) => a + q[0], 0) / line.length, line.reduce((a, q) => a + q[1], 0) / line.length], a = at(mid, 0), b = at(mid, 45), g = Math.atan2(b.y - a.y, b.x - a.x), col = HAZARD_COLOR[z.kind];
      if (line.length > 1) { c.beginPath(); line.forEach((q, i) => { const p = at(q, 0); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }); stroke(col, 2.2); }
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.moveTo(b.x - 11 * Math.cos(g - 0.45), b.y - 11 * Math.sin(g - 0.45)); c.lineTo(b.x, b.y); c.lineTo(b.x - 11 * Math.cos(g + 0.45), b.y - 11 * Math.sin(g + 0.45)); stroke(col, 2.2);
      let lx = -1e9, ly = 0; for (const m of [0, 15, 30]) { const q = at(mid, m); c.beginPath(); c.arc(q.x, q.y, 3, 0, 7); c.fillStyle = col; c.fill(); if (Math.abs(q.y - ly) < 16 && Math.abs(q.x - lx) < 125) continue; lx = q.x; ly = q.y; label(`${m ? '' : 'Estimated '}${when(t + m * 60000)}`, q.x + 8, q.y + 11, col, `600 12px ${UI}`); }
    } }
  if (s.layers.reports && !s.drill) for (const r of s.reports) {
    const p = P(r.lat, r.lon); if (!inside(p)) continue;
    const col = /TORN|FUNNEL/i.test(r.type) ? HAZARD_COLOR.tornado : /HAIL/i.test(r.type) ? '#7fe0e6' : /WND|WIND/i.test(r.type) ? HAZARD_COLOR.severe : HAZARD_COLOR.flood;
    c.beginPath(); if (/TORN/i.test(r.type)) { c.moveTo(p.x - 6, p.y - 5); c.lineTo(p.x + 6, p.y - 5); c.lineTo(p.x, p.y + 6); c.closePath(); } else if (/HAIL/i.test(r.type)) c.arc(p.x, p.y, 4.5, 0, 7); else c.rect(p.x - 4, p.y - 4, 8, 8);
    c.fillStyle = col; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
    const name = [r.type.toLowerCase().replace(/^./, (x) => x.toUpperCase()), r.mag].filter(Boolean).join(', '), body = `${when(r.time)}\n${r.text}`;
    hits.push({ x: p.x, y: p.y, r: 9, title: name, body, card: { kind: 'report', id: `${r.time}${r.lat}${r.lon}`, at: [r.lat, r.lon], title: name, body } });
  }
  if (s.layers.obs && !s.drill) hits.push(...drawStations(c, map, s.obs, hazardTime(s), s.imperial));
  if (s.layers.cells) {
    const f = stormFrame(s), cells = f?.cells ?? [];
    cells.forEach((k, i) => {
      const p = P(k.lat, k.lon), sel = k.id === s.cell; if (!inside(p, 120) || (!sel && ((zoom < 7 && i > 11) || (zoom < 5.6 && i > 2)))) return;
      if (s.layers.tracks && k.id) {
        const past = trackOf(s, k.id).filter((x) => x.t < (f?.info?.time ?? 0));
        if (past.length) { c.beginPath(); past.forEach(({ c: q }, j) => { const o = P(q.lat, q.lon); j ? c.lineTo(o.x, o.y) : c.moveTo(o.x, o.y); }); c.lineTo(p.x, p.y); stroke('#a7afcd', 1.2); }
        if ((sel || zoom > 8.2 || i < 5) && k.u !== undefined && k.v !== undefined && Math.hypot(k.u, k.v) > 2 && past.length + 1 >= PASS.seen) { // the same limits as the arrival times on the card
          const sp = Math.hypot(k.u, k.v), az = (Math.atan2(k.u, k.v) * 180) / Math.PI, seen = k.t ?? f!.info!.time, live = s.mode === 'live', from = live ? seen : shownFrame(s)?.info?.time ?? seen, at = (m: number) => P(...destination(k.lat, k.lon, (sp * (from + m * 60000 - seen)) / 1e6, az)), e = at(PASS.horizon);
          // Live counts from when the beam saw the storm, and shows clock times. The past counts minutes from the time of the scan, as the storm card does
          c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(e.x, e.y); stroke(sel ? '#ffb48f' : '#e9ebf5', sel ? 2 : 1.3);
          for (const m of [15, 30, 45]) { const q = at(m), nx = Math.cos((az * Math.PI) / 180) * 5, ny = Math.sin((az * Math.PI) / 180) * 5; c.beginPath(); c.moveTo(q.x - nx, q.y - ny); c.lineTo(q.x + nx, q.y + ny); stroke(sel ? '#ffb48f' : '#e9ebf5', 1.3); if (sel) label(tick(live, from, m), q.x + 9, q.y + 9, '#ffb48f', `500 11px ${UI}`); }
        }
      }
      c.beginPath(); c.arc(p.x, p.y, sel ? 9 : 6, 0, 7); stroke(sel ? '#ffb48f' : '#e9ebf5', sel ? 2.4 : 1.6);
      if (k.id) label(k.id, p.x + 11, p.y - 10, sel ? '#ffb48f' : '#e9ebf5', `600 14px ${UI}`);
      hits.push({ x: p.x, y: p.y, r: 12, title: `Storm ${k.id ?? ''}`, body: 'Click for details', card: { kind: 'cell', id: k.id, at: [k.lat, k.lon], title: `Storm ${k.id ?? ''}`, body: '' } });
      if (k.mehs > 19) { c.beginPath(); c.arc(p.x, p.y, Math.min(5, k.mehs / 11), 0, 7); c.fillStyle = '#7fe0e6'; c.fill(); }
      if (k.rot > 0.7 && k.vrot > 12) {
        const debris = k.debris && !s.drill, q = P(k.rotLat, k.rotLon), R = 7 + Math.min(7, k.rot * 3), col = debris ? '#f58bff' : k.vrot > 23 ? '#ff5c6c' : '#ffd84d';
        for (const a of [0, Math.PI]) { c.beginPath(); c.arc(q.x, q.y, R, a + 0.35, a + Math.PI - 0.25); stroke(col, 2.6); const e = a + 0.35, tx = q.x + R * Math.cos(e), ty = q.y + R * Math.sin(e); c.beginPath(); c.moveTo(tx - 4.5 * Math.cos(e), ty - 4.5 * Math.sin(e)); c.lineTo(tx + 4.5 * Math.cos(e), ty + 4.5 * Math.sin(e)); stroke(col, 2.2); }
        hits.push({ x: q.x, y: q.y, r: R + 5, title: `Rotation, ${(k.vrot * 1.944).toFixed(0)} kt`, body: debris ? 'With possible debris' : `In storm ${k.id ?? ''}`, card: { kind: 'rotation', id: k.id, at: [k.rotLat, k.rotLon], title: `Rotation in storm ${k.id ?? ''}`, body: `${(k.vrot * 1.944).toFixed(0)} kt spin. ${debris ? 'Low correlation inside strong echo here can be tornado debris.' : k.vrot > 23 ? 'Strong circulation.' : 'Moderate circulation.'}`, info: 'spin' } });
        if (debris) label('Debris', q.x - R - 6, q.y + 2, col, `600 13px ${UI}`, 'right');
      }
    });
  }
  if (s.dual && !s.drill) {
    // One arrow about every 30 pixels, as long as the wind is strong, fainter where the two radars pin it down less well
    const g = s.dual.grid, [lat, lon] = g.at, a = P(lat, lon), b = P(lat + 0.1, lon), step = Math.max(1, Math.round(30 / Math.max(0.01, (Math.hypot(b.x - a.x, b.y - a.y) / 11.12) * g.spacing)));
    for (const q of arrows(g, Math.min(s.dualHeight, g.heights.length - 1), step)) { const p = P(q.lat, q.lon), sp = Math.hypot(q.u, q.v); if (!inside(p, 10) || sp < 1) continue; const l = Math.min(34, 7 + sp * 0.6), ux = q.u / sp, uy = -q.v / sp, x1 = p.x + (ux * l) / 2, y1 = p.y + (uy * l) / 2; c.globalAlpha = Math.max(0.35, Math.min(1, 1.15 - q.err / 9)); c.beginPath(); c.moveTo(p.x - (ux * l) / 2, p.y - (uy * l) / 2); c.lineTo(x1, y1); c.moveTo(x1 - ux * 6 - uy * 4, y1 - uy * 6 + ux * 4); c.lineTo(x1, y1); c.lineTo(x1 - ux * 6 + uy * 4, y1 - uy * 6 - ux * 4); stroke('#ffffff', 1.5); }
    c.globalAlpha = 1;
  }
  if (s.layers.signatures && !s.drill && !s.lesson) for (const g of stormFrame(s)?.signatures?.hits ?? []) {
    const p = P(g.lat, g.lon); if (!inside(p, 60)) continue; const t = signatureText(g, s.imperial), col = '#9ff0c8';
    if (g.path && g.path.length > 1) { c.beginPath(); g.path.forEach((q, i) => { const o = P(q[0], q[1]); i ? c.lineTo(o.x, o.y) : c.moveTo(o.x, o.y); }); stroke(col, 2, [5, 4]); }
    c.beginPath(); c.moveTo(p.x, p.y - 6); c.lineTo(p.x + 6, p.y); c.lineTo(p.x, p.y + 6); c.lineTo(p.x - 6, p.y); c.closePath(); stroke(col, 2); if (zoom > 7.5) label(t.title, p.x + 10, p.y + 12, col, `500 12px ${UI}`);
    hits.push({ x: p.x, y: p.y, r: 11, title: t.title, body: 'Click for details', card: { kind: 'note', id: `sig${g.kind}${g.lat}${g.lon}`, at: [g.lat, g.lon], title: t.title, body: `${t.what} ${t.why}`, info: 'signatures' } });
  }
  { const p = P(site.lat, site.lon); if (inside(p)) { c.beginPath(); c.moveTo(p.x, p.y - 6); c.lineTo(p.x + 5, p.y + 4); c.lineTo(p.x - 5, p.y + 4); c.closePath(); c.fillStyle = '#e9ebf5'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); if (zoom > 6) label(s.station, p.x + 9, p.y, '#e9ebf5', `600 12px ${UI}`); const q = stations.find((x) => x.id === s.station) ?? { name: 'opened file' }; hits.push({ x: p.x, y: p.y, r: 11, title: `${s.station}, ${q.name}`, body: 'Selected radar', card: { kind: 'site', id: s.station, at: [site.lat, site.lon], title: `${s.station}, ${q.name}`, body: 'The selected radar. Storm markers, tilts, slices and 3D come from here.', info: 'tilt' } }); } }
  for (const [i, m] of s.markers.entries()) { const p = P(...m.at); if (inside(p)) { hits.push({ x: p.x, y: p.y, r: 11, title: m.name, body: 'Your marker', card: { kind: 'marker', id: String(i), at: m.at, title: m.name, body: '' } }); c.beginPath(); c.arc(p.x, p.y, 4, 0, 7); c.fillStyle = '#ffb48f'; c.fill(); label(m.name, p.x + 8, p.y); } }
  if (s.me) {
    const p = P(...s.me), g = s.gps, old = g ? Math.floor((Date.now() - g.t) / 60000) : 0, r = g ? Math.abs(P(s.me[0] + g.acc / 111195, s.me[1]).y - p.y) : 0, ink = old > 1 ? '#a9b0cf' : '#7fe0e6';
    const mi = s.imperial, acc = g ? `Accurate to about ${mi ? `${Math.round(g.acc * 3.281)} ft` : `${Math.round(g.acc)} m`}. ` : '', go = g?.speed && g.speed > 1 ? `Moving at ${Math.round(g.speed * (mi ? 2.237 : 3.6))} ${mi ? 'mph' : 'km/h'}. ` : '';
    hits.push({ x: p.x, y: p.y, r: 12, title: 'You', body: '', card: { kind: 'me', id: 'me', at: s.me, title: 'Your location', body: `${acc}${go}${old > 1 ? `Last updated ${old} min ago. ` : ''}Radar4You does not send it anywhere unless you ask for a sounding here.` } });
    if (r > 9) { c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fillStyle = 'rgba(127,224,230,.12)'; c.fill(); }
    if (g?.heading != null && old < 2) { const a = (g.heading * Math.PI) / 180, q = (d: number, t: number) => [p.x + d * Math.sin(a + t), p.y - d * Math.cos(a + t)] as const; c.beginPath(); c.moveTo(...q(20, 0)); c.lineTo(...q(10, 0.65)); c.lineTo(...q(10, -0.65)); c.closePath(); c.fillStyle = ink; c.fill(); c.strokeStyle = '#141726'; c.lineWidth = 2; c.stroke(); }
    c.beginPath(); c.arc(p.x, p.y, 6, 0, 7); c.fillStyle = ink; c.fill(); c.strokeStyle = '#141726'; c.lineWidth = 2.5; c.stroke(); label(old > 1 ? `You, ${old} min ago` : 'You', p.x + 12, p.y, ink);
  }

  drawAlerts(c, map, s);
  const tool = (l: [LL, LL], a: string, b: string, txt: string) => { const p = P(...l[0]), q = P(...l[1]); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); stroke('#7fe0e6', 2.4); for (const [e, n] of [[p, a], [q, b]] as const) { c.beginPath(); c.arc(e.x, e.y, 5.5, 0, 7); c.fillStyle = '#7fe0e6'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); if (n) label(n, e.x + 10, e.y - 10, '#7fe0e6', `600 15px ${UI}`); } if (txt) label(txt, (p.x + q.x) / 2 + 12, (p.y + q.y) / 2 - 12, '#7fe0e6', `600 14px ${UI}`); };
  if (s.section) tool(s.section, 'A', 'B', '');
  if (s.measure) { const r = rangeAz(...s.measure[0], ...s.measure[1]); tool(s.measure, '', '', `${(s.imperial ? r.s / 1.609344 : r.s).toFixed(1)} ${s.imperial ? 'mi' : 'km'} at ${r.az.toFixed(0)}°`); }
  if (s.volume) { const { at, half } = s.volume, dy = half / 111.195, dx = half / (111.195 * Math.cos((at[0] * Math.PI) / 180)); c.beginPath(); ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).forEach(([y, x], i) => { const p = P(at[0] + y * dy, at[1] + x * dx); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }); c.closePath(); c.fillStyle = 'rgba(127,224,230,.07)'; c.fill(); stroke('#7fe0e6', 1.8);
    for (const [y, x] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) { const p = P(at[0] + y * dy, at[1] + x * dx); c.beginPath(); c.rect(p.x - 5, p.y - 5, 10, 10); c.fillStyle = '#7fe0e6'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); }
    const t = P(at[0] + dy, at[1]); label(`3D box, ${(s.imperial ? (half * 2) / 1.609 : half * 2).toFixed(0)} ${s.imperial ? 'mi' : 'km'}${s.boxStorm && !s.boxStorm.gone ? `, follows ${s.boxStorm.id}` : ''}`, t.x, t.y - 12, '#7fe0e6', `600 13px ${UI}`, 'center'); }
  if (s.spot) { const p = P(...s.spot.at); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y - 15); stroke('#7fe0e6', 1.8); c.beginPath(); c.arc(p.x, p.y - 20, 6, 0, 7); c.fillStyle = '#7fe0e6'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); label('Sounding', p.x + 10, p.y - 20, '#7fe0e6'); hits.push({ x: p.x, y: p.y - 14, r: 13, title: 'Sounding', body: 'Shown in the Sounding panel', card: { kind: 'note', id: 'spot', at: s.spot.at, title: 'Sounding point', body: 'The Sounding panel shows the air above this spot.', info: 'sounding' } }); }
  if (s.cursor && s.layers.crosshair && !here) { const p = P(...s.cursor); c.beginPath(); c.moveTo(p.x - 11, p.y); c.lineTo(p.x + 11, p.y); c.moveTo(p.x, p.y - 11); c.lineTo(p.x, p.y + 11); stroke('#ffffff', 1.4); }
  // Said on the map as well, because the panel can be closed and an empty map looks like "no warnings"
  if (s.layers.hazards && !s.drill) {
    const pill = (text: string, y: number, bg: string, ink: string, size: number) => { c.font = `600 ${size}px ${UI}`; while (text.length > 12 && c.measureText(text).width > w - 40) text = `${text.replace(/…$/, '').slice(0, -2)}…`; const q = c.measureText(text).width + 22, tall = size + 13; c.beginPath(); c.roundRect((w - q) / 2, y, q, tall, 6); c.fillStyle = bg; c.fill(); c.textAlign = 'center'; c.fillStyle = ink; c.fillText(text, w / 2, y + tall / 2 + 0.5); return y + tall + 6; };
    const note = hazardNotice(s), gaps = lookingBack(s) && s.past ? s.past.gaps : s.hazardGaps, over = warningsHere(s).filter((z) => z.kind !== 'river' && z.kind !== 'watch'); let y = 78;
    if (over.length) y = pill(`You are inside: ${over[0].emergency ? 'EMERGENCY, ' : ''}${over[0].title}${over.length > 1 ? ` and ${over.length - 1} more` : ''}`, y, HAZARD_COLOR[over[0].kind], '#141726', 17);
    if (note) pill(note, y, /^Loading/.test(note) ? 'rgba(38,43,64,.92)' : '#ffd84d', /^Loading/.test(note) ? '#e9ebf5' : '#141726', 13.5);
    else if (gaps.length) pill(`Not loaded: ${gaps.join(', ')}`, y, 'rgba(38,43,64,.92)', '#e9ebf5', 13);
  }
  return hits;
}
