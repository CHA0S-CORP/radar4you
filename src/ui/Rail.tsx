import { useMemo } from 'react';
import { collected, isColumn, paletteLut, PRODUCTS, type Palette } from '../render/palettes';
import { setPane, shownFrame, stepTilt, sweepOf, useApp } from '../state';
import { beamHeight, rangeAz, slantRange } from '../radar/geo';
import { IconButton } from './bits';
import { Term } from './guide';
import { Sheet } from './Sheet';
import { DRAWER, keepUi, useCompact, useFan, useFolded, useMedia } from './mobile';
import { hm } from '../time';

const swatch = new WeakMap<Palette, string>();
const css = (p: Palette) => { let s = swatch.get(p); if (!s) { const l = paletteLut(p); s = `linear-gradient(90deg,${Array.from({ length: 12 }, (_, i) => { const k = Math.round((0.12 + (i / 11) * 0.8) * 1023) * 4; return `rgb(${l[k]} ${l[k + 1]} ${l[k + 2]})`; }).join()})`; swatch.set(p, s); } return s; };
export function Rail() {
  const open = useApp((s) => s.rail), cur = useApp((s) => s.panes[s.active].product), pals = useApp((s) => s.palettes), info = useApp((s) => shownFrame(s)?.info);
  const phone = useCompact(), folded = useFolded(), drawer = useMedia(DRAWER), shut = () => useApp.setState({ rail: false });
  const list = <nav className="cr-products" data-tip={phone ? undefined : 'products'} aria-label="Products">{(['Base', 'Wind', 'Particle', 'Volume'] as const).map((g) => <div key={g} style={{ display: 'contents' }}><h2>{{ Base: 'Echo', Wind: 'Wind', Particle: 'Particle type', Volume: 'Whole storm' }[g]}</h2>
      {PRODUCTS.filter((p) => p.group === g).map((p) => <button key={p.id} title={p.hint} aria-pressed={p.id === cur} disabled={!collected(info?.tilts, p.id)} onClick={() => { setPane({ product: p.id }); if (!phone) shut(); }}>{p.name}<i style={{ background: css(pals[p.id]) }} /></button>)}</div>)}</nav>;
  if (phone) return open ? <aside className="rail" aria-label="Products and tilt"><Sheet label="Products" onClose={shut}><div className="body"><BeamFan />{list}</div></Sheet></aside> : null;
  if (folded && !drawer) return null;
  return <>{open && <div className="shade" onClick={shut} />}<aside className={`rail${open ? ' open' : ''}`} aria-label="Products and tilt">{list}<BeamFan /></aside></>;
}

/** Side view of the scan: each curve is a tilt's true path through the atmosphere. Click one to fly it. */
function BeamFan() {
  const info = useApp((s) => shownFrame(s)?.info), pane = useApp((s) => s.panes[s.active]), cursor = useApp((s) => s.cursor), snd = useApp((s) => s.sounding), mi = useApp((s) => s.imperial);
  const phone = useCompact(), side = useFan() || phone, guided = useApp((s) => s.drill || !!s.lesson);
  const W = 180, H = 128, R = 230, T = 18, X = (s: number) => (s / R) * W, Y = (h: number) => H - (h / T) * H, col = isColumn(pane.product);
  const beams = useMemo(() => (info?.tilts ?? []).map((t) => { const pts: string[] = []; let end = [0, 0]; for (let s = 0; s <= R; s += 5) { const h = beamHeight(slantRange(s, t.el), t.el); if (h > T) break; pts.push(`${X(s).toFixed(1)},${Y(h).toFixed(1)}`); end = [X(s), Y(h)]; } return { el: t.el, pts: pts.join(' '), end }; }), [info]);
  let k = 0; info?.tilts.forEach((t, j) => { if (Math.abs(t.el - pane.el) < Math.abs(info.tilts[k].el - pane.el)) k = j; });
  const first = useApp((s) => sweepOf(s, { pass: -1 }, shownFrame(s) ?? undefined)), tilt = info?.tilts[k], usual = tilt && first < 0 ? tilt.passes - 1 : 0, r = info && cursor ? rangeAz(info.site.lat, info.site.lon, ...cursor).s : null, hc = tilt && r !== null ? beamHeight(slantRange(r, tilt.el), tilt.el) : null;
  return <div className="fan" data-tip="tilt">
    <header><span className="cr-readout"><b>{col ? 'All' : tilt ? tilt.el.toFixed(1) + '°' : '–'}</b><Term k="tilt">{col ? 'tilts' : 'tilt'}</Term></span><span className="grow" />{!phone && !guided && <IconButton n="radar" label={side ? 'Hide the side view of the tilts' : 'Show the side view of the tilts'} quiet aria-expanded={side} onClick={() => keepUi({ fan: !side })} />}<span><IconButton n="back" label="Lower tilt (down arrow)" quiet onClick={() => stepTilt(-1)} style={{ rotate: '-90deg' }} /><IconButton n="fwd" label="Higher tilt (up arrow)" quiet onClick={() => stepTilt(1)} style={{ rotate: '-90deg' }} /></span></header>
    {side && <svg viewBox={`-2 -6 ${W + 4} ${H + 20}`} role="group" aria-label="Tilts, side view">
      {(mi ? [20, 40] : [5, 10, 15]).map((q) => [q, mi ? q / 3.28084 : q]).map(([q, h]) => <g key={q}><line x1="0" x2={W} y1={Y(h)} y2={Y(h)} stroke="var(--raised)" /><text x={W} y={Y(h) - 2} textAnchor="end">{q} {mi ? 'kft' : 'km'}</text></g>)}
      {snd && ([[snd.env.h0, '0°C'], [snd.env.h20, '−20°C']] as const).map(([h, t]) => <g key={t}><line x1="0" x2={W} y1={Y(h)} y2={Y(h)} stroke="var(--hail)" strokeDasharray="3 3" opacity=".7" /><text x={W * 0.62} y={Y(h) - 2} style={{ fill: 'var(--hail)' }}>{t}</text></g>)}
      {beams.map((b, j) => <g key={b.el}><polyline className="beamhit" points={b.pts} onClick={() => setPane({ el: b.el, pass: -1 })}><title>{b.el.toFixed(1)}°</title></polyline><polyline className={`beam${col || j === k ? ' on' : ''}`} points={b.pts} style={{ pointerEvents: 'none', opacity: col ? 0.6 : 1 }} /></g>)}
      {r !== null && r < R && <><line x1={X(r)} x2={X(r)} y1="0" y2={H} stroke="var(--cloud)" opacity=".55" />{!col && hc !== null && hc < T && <circle cx={X(r)} cy={Y(hc)} r="3.5" fill="var(--ember)" />}</>}
      <line x1="0" x2={W} y1={H} y2={H} stroke="var(--edge)" />{(mi ? [40, 80, 120] : [50, 100, 150, 200]).map((q) => <text key={q} x={X(mi ? q * 1.609344 : q)} y={H + 12} textAnchor="middle">{q}</text>)}<text x="0" y={H + 12}>{mi ? 'mi' : 'km'}</text>
    </svg>}
    {side && info && info.vcp > 0 && <p className="vcp">Scan pattern {info.vcp}, {info.tilts.length} {info.tilts.length === 1 ? 'tilt' : 'tilts'}{info.partial ? ' so far' : ''}</p>}
    {tilt && !col && tilt.passes > 1 && <div className="passes" role="group" aria-label="Repeat scans of this tilt">{tilt.times.map((t, j) => <button key={t} aria-pressed={pane.pass === j || (pane.pass < 0 && j === usual)} onClick={() => setPane({ pass: j === usual ? -1 : j, el: tilt.el })}>{hm(t)}</button>)}</div>}
  </div>;
}
