// The roll of cream round the rim. The cream that fills the cone swells up against the wafer and over its edge, and the
// first turn sinks into it. The strand alone does not show that: where it climbs out over the rim there was a gap with a
// torn edge. A roll is laid along the rim wherever the cream reaches it, as thick as the cream there is near.
// Plain arrays, no renderer; nothing of it in the physics or the score.
import { CONE, SET } from '../shape.js';

const ROUND = 96, ACROSS = 18, DEEP = 4, ROW = ACROSS + 1;
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export function createCollar() {
  const N = (ROUND + 1) * ROW;
  const out = {
    position: new Float32Array(3 * N), normal: new Float32Array(3 * N), soft: new Float32Array(3 * N), uv: new Float32Array(2 * N),
    shade: new Float32Array(N), ridge: new Float32Array(N).fill(0.8), wet: new Float32Array(N), index: new Uint32Array(6 * ROUND * ACROSS),
    vertexCount: N, indexCount: 0, build,
  };
  for (let i = 0; i <= ROUND; i++) for (let j = 0; j <= ACROSS; j++) { const v = i * ROW + j; out.uv[2 * v] = i / ROUND * 11; out.uv[2 * v + 1] = j / ACROSS * 0.3; }
  const want = new Float32Array(ROUND), full = new Float32Array(ROUND), was = new Float32Array(ROUND);
  let clock = null, melt = 0;

  // how much cream is at the rim in each direction: 0 (none reaches it) to 1
  function reach(c) {
    want.fill(0); melt = 0; let many = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.state[i] !== SET) continue;
      const x = c.pos[3 * i], y = c.pos[3 * i + 1], z = c.pos[3 * i + 2], r = c.radius[i];
      if (y < -1.5 || y > 1.7) continue;
      const w = smooth((y + 1.5) / 0.9) * smooth((1.7 - y) / 0.7) * smooth((Math.hypot(x, z) + r - 2.3) / 0.5);
      if (w <= 0) continue;
      if (c.wet) { melt += c.wet[i] * w; many += w; }
      const at = (Math.atan2(z, x) / (2 * Math.PI) + 1) * ROUND;
      for (let k = Math.ceil(at - 10); k <= at + 10; k++) { const j = k % ROUND, f = w * smooth(1.35 - Math.abs(k - at) / 7.5); if (f > want[j]) want[j] = f; }
    }
    if (many > 0) melt /= many;
    for (let pass = 0; pass < 4; pass++) { was.set(want); for (let j = 0; j < ROUND; j++) want[j] = 0.5 * was[j] + 0.25 * (was[(j + 1) % ROUND] + was[(j + ROUND - 1) % ROUND]); }
  }

  function build(c) {
    reach(c);
    // it swells up over a moment, it is not switched on; a finished cream has it already
    const t = typeof c.time === 'number' ? c.time : null, dt = t !== null && clock !== null && t >= clock ? t - clock : Infinity, k = 1 - Math.exp(-5 * dt);
    const first = clock === null && t !== null && c.attached;
    clock = t;
    let any = false;
    for (let j = 0; j < ROUND; j++) { full[j] = first ? 0 : full[j] + (want[j] - full[j]) * k; if (full[j] > 0.02) any = true; }
    out.indexCount = 0;
    if (!any) return out;
    const P = out.position, M = out.normal, inner = CONE.rimR - CONE.wall, mid = CONE.rimR - CONE.wall / 2, lean = CONE.rimR / CONE.height;
    for (let i = 0; i <= ROUND; i++) {
      const j = i % ROUND, a = 2 * Math.PI * i / ROUND, f = full[j], ca = Math.cos(a), sa = Math.sin(a);
      // (not turned on a lathe: it bulges more here and less there)
      const big = f * (0.86 + 0.13 * Math.sin(3 * a + 1) + 0.08 * Math.sin(7 * a + 2.3) + 0.04 * Math.sin(13 * a)), over = 0.36 * big, high = 0.05 + 0.3 * big, hang = 0.34 * big;
      for (let q = 0; q <= ACROSS; q++) {
        // from down inside the wafer, over its edge, to where it hangs outside
        // (the first few points run on down the inside of the wafer, so no gap shows between it and the strand)
        const down = Math.max(0, DEEP - q) / DEEP, u = Math.max(0, q - DEEP) / (ACROSS - DEEP) * smooth(f / 0.25), th = Math.PI * (1.12 - 1.42 * u), co = Math.cos(th), si = Math.sin(th);
        let r = mid + co * (co > 0 ? CONE.wall / 2 + 0.1 + over : 0.5 + 0.3 * big), y = si > 0 ? high * si : hang * si * 1.25;
        if (y < 0) r = co > 0 ? Math.max(r, CONE.rimR + y * lean + 0.1) : Math.min(r, inner + y * lean - 0.03);
        if (down > 0) { y -= 1.5 * down * big; r = Math.min(r, inner + y * lean - 0.03); }
        const v = i * ROW + q, p = 3 * v;
        P[p] = ca * r; P[p + 1] = y; P[p + 2] = sa * r;
        out.shade[v] = 0.5 + 0.5 * smooth(u * 1.5) - 0.3 * down; out.wet[v] = melt;
        const l = Math.hypot(co, si) || 1; out.soft[p] = ca * co / l; out.soft[p + 1] = si / l; out.soft[p + 2] = sa * co / l;
      }
    }
    for (let i = 0; i <= ROUND; i++) for (let q = 0; q <= ACROSS; q++) {
      const at = (m, n) => 3 * (((m + ROUND) % ROUND) * ROW + n), p = 3 * (i * ROW + q);
      const a = at(i - 1, q), b = at(i + 1, q), l = at(i, Math.max(0, q - 1)), r = at(i, Math.min(ACROSS, q + 1));
      const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], cx = P[r] - P[l], cy = P[r + 1] - P[l + 1], cz = P[r + 2] - P[l + 2];
      const x = ay * cz - az * cy, y = az * cx - ax * cz, z = ax * cy - ay * cx, m = Math.hypot(x, y, z) || 1;
      M[p] = x / m; M[p + 1] = y / m; M[p + 2] = z / m;
    }
    let n = 0;
    for (let i = 0; i < ROUND; i++) {
      if (full[i] < 0.02 && full[(i + 1) % ROUND] < 0.02) continue;
      for (let q = 0; q < ACROSS; q++) {
        const a = i * ROW + q, b = a + ROW;
        out.index[n++] = a; out.index[n++] = b; out.index[n++] = a + 1; out.index[n++] = a + 1; out.index[n++] = b; out.index[n++] = b + 1;
      }
    }
    out.indexCount = n;
    return out;
  }
  return out;
}
