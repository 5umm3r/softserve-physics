// Cream that has melted at the rim gathers in a bead, lets go and runs a little way down the outside of the wafer: it
// creeps, stops, and creeps on, leaving a thin film behind it. Plain arrays, no renderer: the same cream at the same
// time gives the same drips, and they weigh nothing in the physics or the score.
import { CONE, SET } from '../shape.js';

export const DRIPS = { most: 4, first: 14, every: 8, swell: 2.5, from: 3 };   // how many; s until the first, between them, to fill a bead; s cream must have lain at the rim
const LONG = 26, ROUND = 12, ROW = ROUND + 1;
const chance = n => { let t = (n * 0x9E3779B1) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export function createDrips() {
  const N = DRIPS.most * (LONG + 1) * ROW;
  const out = {
    position: new Float32Array(3 * N), normal: new Float32Array(3 * N), soft: new Float32Array(3 * N), uv: new Float32Array(2 * N),
    shade: new Float32Array(N).fill(1), ridge: new Float32Array(N).fill(1), wet: new Float32Array(N).fill(1), index: new Uint32Array(DRIPS.most * LONG * ROUND * 6),
    vertexCount: 0, indexCount: 0, build, reset, drips: [],
  };
  let drips = out.drips, clock = null, tried = -Infinity;
  function reset() { drips.length = 0; clock = null; tried = -Infinity; }

  // where round the rim cream hangs over it, nearest to angle `a` and away from the drips there are: its angle, or null
  function overRim(c, a) {
    let best = null, near = 0.9;
    for (let i = 0; i < c.count; i++) {
      if (c.state[i] !== SET || (c.born && c.time - c.born[i] < DRIPS.from)) continue;
      const x = c.pos[3 * i], y = c.pos[3 * i + 1], z = c.pos[3 * i + 2], rho = Math.hypot(x, z);
      if (y < -0.4 || y > 1.3 || rho + c.radius[i] < CONE.rimR + 0.1) continue;
      const b = Math.atan2(z, x), d = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      if (d < near && drips.every(q => Math.abs(Math.atan2(Math.sin(b - q.a), Math.cos(b - q.a))) > 0.5)) { near = d; best = b; }
    }
    return best;
  }

  // how far down the wafer (cm along it) a drip has run `t` seconds after it began to gather
  function run(d, t) {
    const u = Math.max(0, t - DRIPS.swell), far = d.far * (1 - Math.exp(-u / d.slow));
    // it catches on the wafer's ribs and creeps on
    return 0.35 * smooth(t / DRIPS.swell) + far + 0.09 * Math.sin(far * 5.2 + d.a) * smooth(u) * Math.exp(-u / d.slow);
  }

  function build(c) {
    const t = typeof c.time === 'number' ? c.time : null;
    if (t === null) { out.vertexCount = out.indexCount = 0; return out; }
    if (clock !== null && t < clock) reset();
    clock = t;
    while (drips.length < DRIPS.most) {
      const k = drips.length, last = k ? drips[k - 1].t0 : null, due = k ? last + DRIPS.every * (0.7 + 0.6 * chance(k + 9)) : DRIPS.first;
      if (t < due) break;
      const a = overRim(c, (k * 2.4 + 1.1) % (2 * Math.PI));
      if (a === null) { tried = t; break; }
      // (from when it was due, however far apart the frames are; from now if there was no cream over the rim until now)
      drips.push({ a, t0: tried >= due ? t : due, far: 1.6 + 3.2 * chance(k + 1), slow: 7 + 8 * chance(k + 5), size: 0.7 + 0.6 * chance(k + 3) });
    }
    let v = 0, n = 0;
    const slope = CONE.rimR / CONE.height, sl = Math.hypot(1, slope), ny = -slope / sl, nr = 1 / sl;    // the wafer's way out
    for (const d of drips) {
      const age = t - d.t0, full = smooth(age / DRIPS.swell), len = run(d, age), ca = Math.cos(d.a), sa = Math.sin(d.a), base = v;
      const bead = 0.25 * d.size * (0.35 + 0.65 * full);
      for (let i = 0; i <= LONG; i++) {
        // from under the cream at the rim to the round end of the bead; the points are closer together in the bead
        const u = i / LONG, end = len + bead, s = end * (1 - (1 - u) ** 1.8), left = end - s;
        const round = left < 2 * bead ? Math.sqrt(Math.max(0, 1 - ((left - bead) / bead) ** 2)) : 0;
        const film = (0.62 + 0.4 * Math.exp(-s / 0.5)) * bead * smooth(left / (2.2 * bead)) * (0.8 + 0.2 * Math.sin(s * 3 + d.a * 7));
        const w = Math.max(bead * round, left > bead ? Math.max(film, bead * smooth(1 - (left - bead) / (3 * bead)) * 0.9) : 0, 0.002);
        const thick = w * (left > bead ? 0.55 + 0.3 * smooth(1 - (left - bead) / (3 * bead)) : 0.85);
        const y = 0.12 - s / sl, r = CONE.rimR * (1 + y / CONE.height) + 0.12;      // (clear of the wafer's ribs)
        for (let j = 0; j <= ROUND; j++) {
          const p = Math.PI * (j / ROUND - 0.5) * 1.35, side = Math.sin(p) * w, up = Math.cos(p) * thick, a = 3 * v;
          const rr = r + up * nr;
          out.position[a] = ca * rr - sa * side; out.position[a + 1] = y + up * ny; out.position[a + 2] = sa * rr + ca * side;
          out.uv[2 * v] = s / 1.6; out.uv[2 * v + 1] = j / ROUND / 6;
          v++;
        }
      }
      for (let i = 0; i <= LONG; i++) for (let j = 0; j <= ROUND; j++) {
        const P = out.position, q = base + i * ROW + j, a = 3 * (i > 0 ? q - ROW : q), b = 3 * (i < LONG ? q + ROW : q), l = 3 * (j > 0 ? q - 1 : q), r = 3 * (j < ROUND ? q + 1 : q);
        const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], cx = P[r] - P[l], cy = P[r + 1] - P[l + 1], cz = P[r + 2] - P[l + 2];
        let x = ay * cz - az * cy, y = az * cx - ax * cz, z = ax * cy - ay * cx; const m = Math.hypot(x, y, z);
        if (m > 1e-9) { x /= m; y /= m; z /= m; if (x * ca + z * sa < 0 && i < LONG - 1) { x = -x; y = -y; z = -z; } } else { x = ca * nr; y = ny; z = sa * nr; }
        out.normal[3 * q] = x; out.normal[3 * q + 1] = y; out.normal[3 * q + 2] = z;
        out.soft[3 * q] = ca * nr; out.soft[3 * q + 1] = ny; out.soft[3 * q + 2] = sa * nr;
      }
      for (let i = 0; i < LONG; i++) for (let j = 0; j < ROUND; j++) {
        const a = base + i * ROW + j, b = a + ROW;
        out.index[n++] = a; out.index[n++] = a + 1; out.index[n++] = b; out.index[n++] = a + 1; out.index[n++] = b + 1; out.index[n++] = b;
      }
    }
    out.vertexCount = v; out.indexCount = n;
    return out;
  }
  return out;
}
