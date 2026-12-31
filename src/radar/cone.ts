/** The dish never looks straight up, so over the radar a scan has a funnel without data. For a picture of the cloud, not for measuring, the funnel is filled from the echo around it. */
const RING = 48, FALL = (4 / 90) * 255;
/** `sx`, `sy`: the radar in km east and north of the box middle. `el`: the highest tilt in degrees. Works on the block of the 3D view, first byte of each pair; what was measured stays as it is. Returns how many cells were filled. */
export function fillCone(block: Uint8Array, nx: number, nz: number, half: number, top: number, sx: number, sy: number, el: number): number {
  const tan = Math.tan(((el + 0.5) * Math.PI) / 180), cell = (2 * half) / nx, dz = top / nz, layer = nx * nx, at = (km: number) => Math.floor((km + half) / cell), ring = new Float32Array(RING), last = new Float32Array(layer); let filled = 0;
  for (let z = 0; z < nz; z++) {
    const h = (z + 0.5) * dz, r = h / tan, edge = r + Math.max(1, cell * 2), x0 = Math.max(0, at(sx - r)), x1 = Math.min(nx - 1, at(sx + r)), y0 = Math.max(0, at(sy - r)), y1 = Math.min(nx - 1, at(sy + r)); if (x0 > x1 || y0 > y1) continue;
    let seen = 0; for (let k = 0; k < RING; k++) { const a = (k / RING) * 2 * Math.PI, x = at(sx + Math.cos(a) * edge), y = at(sy + Math.sin(a) * edge), inside = x >= 0 && y >= 0 && x < nx && y < nx; ring[k] = inside ? block[(z * layer + y * nx + x) * 2] : -1; if (inside) seen++; }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) * cell - half - sx, py = (y + 0.5) * cell - half - sy, d = Math.hypot(px, py), c = y * nx + x, i = (z * layer + c) * 2; if (block[i]) { last[c] = block[i]; continue; } if (d >= r) continue;
      // As a soap film would span the ring: smooth inside, and equal to the measured echo at the rim
      let s = 0, w = 0; if (seen) { const q = Math.min(0.88, d / edge), a = Math.atan2(py, px); for (let k = 0; k < RING; k++) if (ring[k] >= 0) { const g = (1 - q * q) / (1 + q * q - 2 * q * Math.cos(a - (k / RING) * 2 * Math.PI)); s += g * ring[k]; w += g; } }
      // Strong echo just under the funnel does not stop where the beam does
      last[c] = Math.max(0, last[c] - FALL * dz); const v = Math.max(w ? s / w : 0, last[c]); if (v >= 1) { block[i] = v; block[i + 1] ||= 1; filled++; }
    }
  }
  return filled;
}
