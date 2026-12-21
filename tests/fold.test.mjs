// A strand the physics has folded at a single node (a sharp corner, or a hairpin laid back on itself) is drawn the way
// soft serve folds: round, with the surface turning gently over the fold, not cut across it. Checked on the arrays the
// tube fills; the shapes are made here and the measures (normals of neighbouring rings, faces turned inside out) are
// worked out here, not taken from tube.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTube } from '../src/look/tube.js';
import { NOZZLE, CONE, SET } from '../src/shape.js';

const STEP = 0.3, UP = 3, R = NOZZLE.r;

function cream(points, nozzle = null) {
  const n = points.length;
  const c = { count: n, pos: new Float32Array(3 * n), radius: new Float32Array(n).fill(R), squash: new Float32Array(n).fill(1),
    state: new Uint8Array(n).fill(SET), head: new Uint8Array(n), attached: !!nozzle, nozzle: nozzle || { x: 0, y: 30, z: 0 } };
  points.forEach(([x, y, z], i) => { c.pos[3 * i] = x; c.pos[3 * i + 1] = y; c.pos[3 * i + 2] = z; });
  c.head[0] = 1;
  return c;
}
// in along +x to the corner at the origin, out at `deg` degrees from straight on, turning in the level plane
function corner(deg) {
  const a = deg * Math.PI / 180, pts = [];
  for (let k = 12; k >= 1; k--) pts.push([-k * STEP, UP, 0]);
  pts.push([0, UP, 0]);
  for (let k = 1; k <= 12; k++) pts.push([Math.cos(a) * k * STEP, UP, Math.sin(a) * k * STEP]);
  return pts;
}
// in along +x, one node up at the fold, then back along -x lying on top of the first run
function hairpin() {
  const pts = [], h = 1.5 * R;
  for (let k = 12; k >= 0; k--) pts.push([-k * STEP, UP, 0]);
  pts.push([0.25 * R, UP + h / 2, 0]);
  for (let k = 0; k <= 12; k++) pts.push([-k * STEP, UP + h, 0]);
  return pts;
}
// still joined to the nozzle: in along +x on the level, then up round an arc of radius `bend` (tighter than the strand
// is thick) and straight on up into the nozzle, the way the strand leaves it and lays down its first turn
function exit(bend) {
  const pts = [], top = UP + 4, steps = Math.max(2, Math.round(Math.PI / 2 * bend / STEP));
  for (let k = 14; k >= 1; k--) pts.push([-bend - k * STEP, UP, 0]);
  for (let k = 0; k <= steps; k++) { const a = (k / steps - 1) * Math.PI / 2; pts.push([-bend + bend * Math.cos(a), UP + bend + bend * Math.sin(a), 0]); }
  for (let y = UP + bend + STEP; y < top - 0.2; y += STEP) pts.push([0, y, 0]);
  return { points: pts, nozzle: { x: 0, y: top, z: 0 } };
}
// straight down -z through a grid over the eye of a hairpin (square to the plane it folds in): the rays that meet none of
// the surface's faces see through it
function seeThrough(m) {
  let open = 0;
  for (let x = -1.2; x <= 0.6; x += 0.05) for (let y = UP + 0.3 * R; y <= UP + 1.2 * R; y += 0.05) {
    let hit = false;
    for (let t = 0; t < m.ic && !hit; t += 3) {
      const p = i => [m.P[3 * m.I[i]], m.P[3 * m.I[i] + 1]], [A, B, C] = [p(t), p(t + 1), p(t + 2)];
      const d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / d, v = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / d;
      hit = u >= 0 && v >= 0 && u + v <= 1;
    }
    if (!hit) open++;
  }
  return open;
}

function mesh(c) {
  const t = createTube({ capacity: 256 }); t.build(c, { rimR: CONE.rimR, wall: CONE.wall, height: CONE.height });
  return { P: t.position.slice(0, 3 * t.vertexCount), N: t.normal.slice(0, 3 * t.vertexCount), I: t.index.slice(0, t.indexCount), ic: t.indexCount };
}
// A vertex counts unless it is near where two parts of the strand meet (the crease between two runs lying against each
// other is there on any coil, and is not what is checked here), or near the strand's rounded ends: its nearest node is
// taken as its own, and any node four or more along from that one within 1.3 radii makes it a meeting place.
function seen(c, P, v) {
  const q = i => Math.hypot(c.pos[3 * i] - P[3 * v], c.pos[3 * i + 1] - P[3 * v + 1], c.pos[3 * i + 2] - P[3 * v + 2]);
  if (q(0) < 2 * R || q(c.count - 1) < 2 * R) return false;
  let own = 0;
  for (let i = 1; i < c.count; i++) if (q(i) < q(own)) own = i;
  for (let i = 0; i < c.count; i++) if (Math.abs(i - own) >= 4 && q(i) < 1.3 * R) return false;
  return true;
}
// the largest turn of the normal between a vertex and the same vertex of the next ring, over the seen surface
function sharpest(c, m, keep = () => true, ends = true) {
  const row = m.I[2] - m.I[0];
  let worst = 0, at = null;
  for (let k = 0; k < m.ic; k += 3) {
    const a = m.I[k], b = m.I[k + 2];
    if (b - a !== row || (ends && (!seen(c, m.P, a) || !seen(c, m.P, b))) || !keep(m.P, a) || !keep(m.P, b)) continue;
    const cos = m.N[3 * a] * m.N[3 * b] + m.N[3 * a + 1] * m.N[3 * b + 1] + m.N[3 * a + 2] * m.N[3 * b + 2];
    const g = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (g > worst) { worst = g; at = [m.P[3 * a], m.P[3 * a + 1], m.P[3 * a + 2]].map(v => +v.toFixed(2)); }
  }
  return { worst, at };
}
// the area of faces that face the middle line of their own stretch of strand (turned inside out), on the seen surface
function insideOut(c, m, keep = () => true, ends = true) {
  const row = m.I[2] - m.I[0];
  let area = 0;
  for (let t = 0; t < m.ic; t += 3) {
    const [i, j, k] = [m.I[t], m.I[t + 1], m.I[t + 2]];
    if ((ends && (!seen(c, m.P, i) || !seen(c, m.P, j) || !seen(c, m.P, k))) || !keep(m.P, i) || !keep(m.P, j) || !keep(m.P, k)) continue;
    const p = v => [m.P[3 * v], m.P[3 * v + 1], m.P[3 * v + 2]];
    const a = p(i), b = p(j), d = p(k);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    // the middle of the ring: the mean of its vertices
    const r0 = Math.floor(Math.min(i, j, k) / row) * row, mid = [0, 0, 0];
    for (let q = 0; q < row - 1; q++) for (let e = 0; e < 3; e++) mid[e] += m.P[3 * (r0 + q) + e] / (row - 1);
    const g = [(a[0] + b[0] + d[0]) / 3 - mid[0], (a[1] + b[1] + d[1]) / 3 - mid[1], (a[2] + b[2] + d[2]) / 3 - mid[2]];
    if (n[0] * g[0] + n[1] * g[1] + n[2] * g[2] < 0) area += Math.hypot(...n) / 2;
  }
  return area;
}

for (const deg of [90, 120]) {
  test(`a strand turned ${deg} degrees at one node is drawn round: the seen surface turns at most 0.5 rad from one ring to the next`, () => {
    const c = cream(corner(deg)), m = mesh(c), s = sharpest(c, m);
    assert.ok(s.worst <= 0.5, `${s.worst.toFixed(2)} rad at ${s.at}`);
    assert.ok(insideOut(c, m) < 0.02, `${insideOut(c, m).toFixed(3)} cm2 turned inside out`);
  });
}

// the outside of a hairpin: over the top run, under the bottom run, and round the far side of the fold
const outside = (P, v) => P[3 * v + 1] > UP + 1.5 * R + 0.3 * R || P[3 * v + 1] < UP - 0.3 * R || P[3 * v] > 0.25 * R + 0.3 * R;

test('a strand folded back on itself at one node is drawn round over the outside of the fold, with no cut across it', () => {
  const c = cream(hairpin()), m = mesh(c), s = sharpest(c, m, outside);
  assert.ok(s.worst <= 0.5, `${s.worst.toFixed(2)} rad at ${s.at}`);
  assert.ok(insideOut(c, m, outside) < 0.02, `${insideOut(c, m, outside).toFixed(3)} cm2 turned inside out`);
});

test('the eye inside a hairpin fold closes smoothly, with no crumpled hole', { todo: 'the inner sides of the fold are pressed short of its middle, and the rim of the eye they leave open turns sharply' }, () => {
  const c = cream(hairpin()), m = mesh(c), s = sharpest(c, m);
  assert.ok(s.worst <= 0.5, `${s.worst.toFixed(2)} rad at ${s.at}`);
});

// where the strand leaves the nozzle it bends over tighter than it is thick; held back short of the bend's middle, its
// inside was pressed onto a flat face with a crease along its edge, and the strand looked cut there
for (const bend of [0.4, 0.6, 0.9]) {
  test(`a strand bent up into the nozzle round ${bend} cm has no crease on the inside of the bend: the surface turns at most 0.5 rad from one ring to the next`, () => {
    const e = exit(bend), c = cream(e.points, e.nozzle), m = mesh(c);
    // below the nozzle's opening, and back from the strand's free end
    const keep = (P, v) => P[3 * v + 1] < e.nozzle.y - 0.6 && P[3 * v] > -bend - 2;
    const s = sharpest(c, m, keep, false);
    assert.ok(s.worst <= 0.5, `${s.worst.toFixed(2)} rad at ${s.at}`);
    assert.ok(insideOut(c, m, keep, false) < 0.02, `${insideOut(c, m, keep, false).toFixed(3)} cm2 turned inside out`);
  });
}

test('the eye inside a hairpin fold is closed: seen square to the fold, nothing shows through it', { todo: 'the inner sides are pressed short of the fold\'s middle and spread across it, which hides the eye from above but leaves it open seen square on' }, () => {
  const c = cream(hairpin()), m = mesh(c), open = seeThrough(m);
  assert.equal(open, 0, `${open} rays of a 0.5 mm grid pass through the eye`);
});

