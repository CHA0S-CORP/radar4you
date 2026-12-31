import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { cameraFor, type VolumeView } from '../src/render/stage';
const V: VolumeView = { yaw: 0.6, pitch: 0.4, dist: 3, exag: 1.5, threshold: 20, mode: 'cloud', clip: 0, clipYaw: 0, sun: { az: 0, el: 40 } };
const at = (m: Float32Array, p: number[]) => { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [0, 1].map((r) => (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) / w); };
describe('the 3D camera', () => {
  it('puts a point where the ray through that pixel goes', () => {
    for (const v of [V, { ...V, mode: 'real' as const }, { ...V, mode: 'real' as const, pitch: -0.15 }]) {
      const c = cameraFor(v, 0.8, 900, 500), q = [0.3, -0.2], d = c.look.map((x, i) => x + q[0] * c.tan[0] * c.r[i] + q[1] * c.tan[1] * c.u[i]), p = c.eye.map((x, i) => x + 2 * d[i]), s = at(c.flat, p);
      expect(s[0]).toBeCloseTo(q[0], 4); expect(s[1]).toBeCloseTo(q[1], 4);
    }
  });
  it('stretches heights of 0 to 1 over the box', () => { const c = cameraFor(V, 0.8, 900, 500), a = at(c.m, [0.2, 0.1, 1]), b = at(c.flat, [0.2, 0.1, 0.8]); expect(a[0]).toBeCloseTo(b[0], 5); expect(a[1]).toBeCloseTo(b[1], 5); });
  it('stays above the ground when the Real view looks up', () => { expect(cameraFor({ ...V, mode: 'real', pitch: -0.22 }, 0.8, 900, 500).eye[2]).toBeGreaterThan(0.01); });
});
it('loads three.js only with the Real view', () => {
  expect(readFileSync('src/render/real3d.ts', 'utf8')).toContain("from 'three'");
  for (const f of ['src/render/stage.ts', 'src/render/volume3d.ts', 'src/ui/Docks.tsx']) expect(readFileSync(f, 'utf8')).not.toMatch(/from '(three|[^']*real3d)'/);
});
