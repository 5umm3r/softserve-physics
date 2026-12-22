// The tube: the star swept along the cream's nodes, checked on the arrays it fills (positions, normals, indices).
// Expected values come from shape.js's sizes and from geometry worked out here, never from tube.js's constants or helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTube } from '../src/look/tube.js';
import { createCream } from '../src/cream.js';
import { SAMPLES, route, buildSample } from '../src/samples.js';
import { NOZZLE, CONE, SET, LOST } from '../src/shape.js';

const CONE_OPTS = { rimR: CONE.rimR, wall: CONE.wall, height: CONE.height };
const STEP = 0.3;          // cm between hand-made nodes: about what the physics lays
const UP = 3;              // hand-made strands lie this high over the rim, clear of the cone

// ---------- hand-made creams ----------

// a cream from a list of points; `radius`, `squash` and `state` may be numbers or functions of the node's index
function cream(points, { radius = 0.8, squash = 1, state = SET, head = [], attached = false, nozzle = { x: 0, y: 30, z: 0 }, time, live } = {}) {
  const n = points.length, at = (v, i) => (typeof v === 'function' ? v(i) : v);
  const c = {
    count: n, pos: new Float32Array(3 * n), radius: new Float32Array(n), squash: new Float32Array(n),
    state: new Uint8Array(n), head: new Uint8Array(n), attached, nozzle,
  };
  points.forEach(([x, y, z], i) => {
    c.pos[3 * i] = x; c.pos[3 * i + 1] = y; c.pos[3 * i + 2] = z;
    c.radius[i] = at(radius, i); c.squash[i] = at(squash, i); c.state[i] = at(state, i);
  });
  if (n) c.head[0] = 1;
  for (const h of head) c.head[h] = 1;
  if (time !== undefined) c.time = time;
  if (live !== undefined) c.live = live;
  return c;
}
// n points in a straight line from `from` along the unit direction `dir`
const line = (n, from = [0, UP, 0], dir = [1, 0, 0], step = STEP) =>
  Array.from({ length: n }, (_, i) => [from[0] + dir[0] * step * i, from[1] + dir[1] * step * i, from[2] + dir[2] * step * i]);
// n points round a helix about the y axis, `pitch` cm up per turn
function helix(n, { R = 2, pitch = 1.5, y0 = UP, step = STEP, phase = 0 } = {}) {
  const dth = step / Math.hypot(R, pitch / (2 * Math.PI));
  return Array.from({ length: n }, (_, i) => {
    const th = phase + i * dth;
    return [R * Math.cos(th), y0 + pitch * th / (2 * Math.PI), R * Math.sin(th)];
  });
}

// ---------- reading the mesh ----------

function build(tube, c, opts = CONE_OPTS) {
  tube.build(c, opts);
  const vc = tube.vertexCount, ic = tube.indexCount;
  // copied: setSub reallocates the arrays, and the next build overwrites them
  return {
    vc, ic, P: tube.position.slice(0, 3 * vc), N: tube.normal.slice(0, 3 * vc), UV: tube.uv.slice(0, 2 * vc),
    S: tube.shade.slice(0, vc), R: tube.ridge.slice(0, vc), I: tube.index.slice(0, ic),
  };
}
const draw = (c, options = {}, opts = CONE_OPTS) => build(createTube({ capacity: 256, ...options }), c, opts);
const vtx = (m, v) => [m.P[3 * v], m.P[3 * v + 1], m.P[3 * v + 2]];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);

// every number is finite, the index list is whole triangles and points only at vertices that were filled
function assertSound(m, what) {
  assert.equal(m.ic % 3, 0, `${what}: index count is whole triangles`);
  for (const [name, arr] of [['position', m.P], ['normal', m.N], ['uv', m.UV], ['shade', m.S], ['ridge', m.R]]) {
    for (let k = 0; k < arr.length; k++) assert.ok(Number.isFinite(arr[k]), `${what}: ${name}[${k}] = ${arr[k]}`);
  }
  for (let k = 0; k < m.ic; k++) assert.ok(m.I[k] < m.vc, `${what}: index[${k}] = ${m.I[k]} past ${m.vc} vertices`);
}

// the volume the surface encloses: signed tetrahedra from its middle to every face
function volume(m) {
  let gx = 0, gy = 0, gz = 0;
  for (let v = 0; v < m.vc; v++) { gx += m.P[3 * v]; gy += m.P[3 * v + 1]; gz += m.P[3 * v + 2]; }
  const g = [gx / m.vc, gy / m.vc, gz / m.vc];
  let s = 0;
  for (let t = 0; t < m.ic; t += 3) {
    const a = sub3(vtx(m, m.I[t]), g), b = sub3(vtx(m, m.I[t + 1]), g), c = sub3(vtx(m, m.I[t + 2]), g);
    s += dot(a, cross(b, c));
  }
  return s / 6;
}

// the cut of the surface by the plane {coordinate `axis` = at}: its area (from the face-ordered segments) and extent
function slice(m, axis, at) {
  const e = [0, 0, 0]; e[axis] = 1;
  let area = 0, pieces = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < m.ic; t += 3) {
    const p = [vtx(m, m.I[t]), vtx(m, m.I[t + 1]), vtx(m, m.I[t + 2])];
    const d = p.map(q => q[axis] - at), above = d.map(x => x >= 0);
    if (above[0] === above[1] && above[1] === above[2]) continue;
    const cut = [];
    for (let k = 0; k < 3; k++) {
      const k2 = (k + 1) % 3;
      if (above[k] === above[k2]) continue;
      const u = d[k] / (d[k] - d[k2]);
      cut.push([p[k][0] + (p[k2][0] - p[k][0]) * u, p[k][1] + (p[k2][1] - p[k][1]) * u, p[k][2] + (p[k2][2] - p[k][2]) * u]);
    }
    let [a, b] = cut;
    const n = cross(sub3(p[1], p[0]), sub3(p[2], p[0]));
    if (dot(sub3(b, a), cross(n, e)) < 0) [a, b] = [b, a];      // the same way round the cut for every face
    area += 0.5 * dot(cross(a, b), e);
    pieces++;
    for (const q of [a, b]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
  }
  return { area: Math.abs(area), pieces, lo, hi };
}

// the holes in the surface: vertices at the same place are welded (the seam of every ring is doubled), then the edges
// used by one face only are gathered into loops; each hole is given as its size (bounding-box diagonal) and middle
function holes(m) {
  const id = new Int32Array(m.vc), cell = 1e-3, grid = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  for (let v = 0; v < m.vc; v++) {
    const p = vtx(m, v), cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
    id[v] = v;
    search: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(key(cx + dx, cy + dy, cz + dz));
      if (!list) continue;
      for (const w of list) if (len(sub3(vtx(m, w), p)) < 1e-5) { id[v] = id[w]; break search; }
    }
    const k = key(cx, cy, cz);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  }
  const edges = new Map();
  for (let t = 0; t < m.ic; t += 3) {
    const a = id[m.I[t]], b = id[m.I[t + 1]], c = id[m.I[t + 2]];
    if (a === b || b === c || a === c) continue;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const k = p < q ? p * 4194304 + q : q * 4194304 + p;
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const open = [];
  for (const [k, n] of edges) {
    if (n !== 1) continue;
    const p = Math.floor(k / 4194304), q = k % 4194304;
    open.push([p, q]);
    for (const x of [p, q]) if (!parent.has(x)) parent.set(x, x);
    const a = find(p), b = find(q);
    if (a !== b) parent.set(a, b);
  }
  const groups = new Map();
  for (const x of parent.keys()) { const r = find(x); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); }
  return [...groups.values()].map(vs => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], mid = [0, 0, 0];
    for (const v of vs) { const p = vtx(m, v); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); mid[k] += p[k] / vs.length; } }
    return { size: len(sub3(hi, lo)), mid, lo, hi };
  });
}

// the rings of vertices, as the index list joins them: the width of a ring is how far the first face reaches
function rings(m) {
  const row = m.I[2] - m.I[0], count = m.vc / row, joined = new Uint8Array(count);
  for (let t = 0; t < m.ic; t += 3) {
    const k = Math.floor(Math.min(m.I[t], m.I[t + 1], m.I[t + 2]) / row);
    if (Math.max(m.I[t], m.I[t + 1], m.I[t + 2]) >= (k + 1) * row) joined[k] = 1;
  }
  const out = [];
  for (let k = 0; k < count; k++) {
    const mid = [0, 0, 0];
    for (let j = 0; j < row - 1; j++) { const p = vtx(m, k * row + j); for (let q = 0; q < 3; q++) mid[q] += p[q] / (row - 1); }
    let size = 0;
    for (let j = 0; j < row - 1; j++) size = Math.max(size, len(sub3(vtx(m, k * row + j), mid)));
    out.push({ k, first: k * row, row, mid, size, joinedOn: !!joined[k] });
  }
  return out;
}

// the nearest point to p on the polyline through `pts`, which segment it is on, and how far it is
function closest(p, pts) {
  let best = null, bd = Infinity, seg = -1;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], ab = sub3(pts[i + 1], a), l2 = dot(ab, ab);
    const u = l2 > 0 ? Math.min(1, Math.max(0, dot(sub3(p, a), ab) / l2)) : 0;
    const q = [a[0] + ab[0] * u, a[1] + ab[1] * u, a[2] + ab[2] * u], d = len(sub3(p, q));
    if (d < bd) { bd = d; best = q; seg = i; }
  }
  return { q: best, seg, d: bd };
}
const nearest = (p, pts) => closest(p, pts).q;

// faces and vertex normals that point back toward the strand's middle line (`pts`); tiny faces are skipped
function inward(m, pts) {
  let faces = 0, normals = 0, badLength = 0, first = null;
  for (let t = 0; t < m.ic; t += 3) {
    const a = vtx(m, m.I[t]), b = vtx(m, m.I[t + 1]), c = vtx(m, m.I[t + 2]);
    const n = cross(sub3(b, a), sub3(c, a));
    if (len(n) < 1e-7) continue;
    const g = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    if (dot(n, sub3(g, nearest(g, pts))) <= 0) { faces++; first ??= { face: t / 3, at: g }; }
  }
  for (let v = 0; v < m.vc; v++) {
    const n = [m.N[3 * v], m.N[3 * v + 1], m.N[3 * v + 2]], p = vtx(m, v);
    if (Math.abs(len(n) - 1) > 1e-3) badLength++;
    if (dot(n, sub3(p, nearest(p, pts))) <= 0) normals++;
  }
  return { faces, normals, badLength, first };
}

// the volume of the strand from its nodes alone: frusta between neighbours, and a half ball on each end
function nodeVolume(c) {
  let v = 0;
  for (let i = 0; i < c.count; i++) {
    const r1 = c.radius[i];
    if (i + 1 < c.count && !c.head[i + 1]) {
      const r2 = c.radius[i + 1], L = Math.hypot(c.pos[3 * i + 3] - c.pos[3 * i], c.pos[3 * i + 4] - c.pos[3 * i + 1], c.pos[3 * i + 5] - c.pos[3 * i + 2]);
      v += Math.PI * L * (r1 * r1 + r1 * r2 + r2 * r2) / 3;
    }
    const isFirst = i === 0 || c.head[i], isLast = i + 1 === c.count || c.head[i + 1];
    v += (isFirst + isLast) * 2 / 3 * Math.PI * r1 ** 3;
  }
  return v;
}

// a cream that has just let go of the nozzle: drawn once while attached, then at the same moment let go
function justParted(tube, c, t0 = 10) {
  build(tube, { ...c, attached: true, time: t0 });
  return build(tube, { ...c, attached: false, time: t0 });
}

// the inside and outside of the wafer at a height below the rim
const inner = y => (CONE.rimR - CONE.wall) * (1 + y / CONE.height);
const outer = y => CONE.rimR * (1 + y / CONE.height);

// a snapshot with its lost nodes taken out (a new strand starts where any were taken out)
function withoutLost(s) {
  const keep = [];
  for (let i = 0; i < s.count; i++) if (s.state[i] !== LOST) keep.push(i);
  const n = keep.length, c = { count: n, pos: new Float32Array(3 * n), radius: new Float32Array(n), squash: new Float32Array(n), state: new Uint8Array(n), head: new Uint8Array(n) };
  keep.forEach((i, k) => {
    c.pos.set(s.pos.subarray(3 * i, 3 * i + 3), 3 * k);
    c.radius[k] = s.radius[i]; c.squash[k] = s.squash[i]; c.state[k] = s.state[i];
    c.head[k] = s.head[i] || k === 0 || keep[k - 1] !== i - 1 ? 1 : 0;
  });
  return c;
}
// the vertices below the rim that lie inside the wafer's wall
function inWall(m, slack = 0.01) {
  const bad = [];
  for (let v = 0; v < m.vc; v++) {
    const [x, y, z] = vtx(m, v);
    if (y >= 0 || y <= -CONE.height) continue;
    const rad = Math.hypot(x, z);
    if (rad > inner(y) + slack && rad < outer(y) - slack) bad.push({ v, y, rad, inner: inner(y), outer: outer(y) });
  }
  return bad;
}

const samples = new Map(SAMPLES.map(s => [s.id, buildSample(s).snapshot]));

// ---------- 1. sound output ----------

test('an empty cream gives no vertices and no faces', () => {
  const m = draw(cream([]));
  assert.equal(m.vc, 0);
  assert.equal(m.ic, 0);
});

test('one node, two nodes, lost runs, split strands and real cream all give finite vertices and in-range indices', () => {
  const cases = {
    'one node': cream([[0, UP, 0]]),
    'one node attached': cream([[0, UP, 0]], { attached: true, nozzle: { x: 0, y: UP + 1, z: 0 } }),
    'one node sitting in the nozzle': cream([[0, UP, 0]], { attached: true, nozzle: { x: 0, y: UP, z: 0 } }),
    'two nodes': cream(line(2)),
    'two nodes attached': cream(line(2), { attached: true, nozzle: { x: 0.3, y: UP + 1, z: 0 } }),
    'two nodes at one place': cream([[0, UP, 0], [0, UP, 0]]),
    'a lost run in the middle': cream([...line(8), ...line(6, [3, -5, 0], [0, -1, 0]), ...line(8, [0, UP + 2, 0])], { state: i => (i >= 8 && i < 14 ? LOST : SET) }),
    'lost all the way': cream(line(10, [5, -10, 0], [0, -1, 0]), { state: LOST }),
    'lost below the floor': cream(line(5, [5, -60, 0]), { state: LOST }),
    'two strands': cream([...line(10), ...line(10, [0, UP + 2, 0], [0, 0, 1])], { head: [10] }),
    'every node its own strand': cream(line(6), { head: [1, 2, 3, 4, 5] }),
  };
  for (const [what, c] of Object.entries(cases)) {
    const m = draw(c);
    assertSound(m, what);
    if (what !== 'lost below the floor') assert.ok(m.ic > 0, `${what}: something is drawn`);
  }
  // the first frames of a real pour, while the strand is one or two nodes long and sits in the opening
  const live = createCream({ seed: 3 }), tube = createTube({ capacity: 1200 });
  for (let f = 0; f < 90; f++) {
    live.step(1 / 60, route(SAMPLES[0], f / 60));
    assertSound(build(tube, live), `pour frame ${f} (${live.count} nodes)`);
  }
  for (const [id, s] of samples) {
    const m = build(createTube({ capacity: 1200 }), s);
    assertSound(m, `sample ${id}`);
    assert.ok(m.ic > 0, `sample ${id}: something is drawn`);
  }
});

test('more nodes than the tube was made for is refused, not written past the arrays', () => {
  assert.throws(() => createTube({ capacity: 4 }).build(cream(line(5)), CONE_OPTS));
});

// ---------- 2. facing outward ----------

test('every face and every vertex normal of a straight strand points away from its middle line, and normals are unit length', () => {
  const pts = line(30);
  const m = draw(cream(pts));
  const r = inward(m, pts);
  assert.equal(r.faces, 0, `faces turned inward, first ${JSON.stringify(r.first)}`);
  assert.equal(r.normals, 0, 'vertex normals pointing inward');
  assert.equal(r.badLength, 0, 'vertex normals not of length 1');
});

test('every face and every vertex normal of a coil points away from its middle line, and normals are unit length', () => {
  // (held out from the pile's middle, so its end hangs as it lies: on top of a pile it is drawn up, off its nodes)
  const pts = helix(70, { R: 3.2, pitch: 1.5 });
  const m = draw(cream(pts, { radius: 0.45 }));
  const r = inward(m, pts);
  assert.equal(r.faces, 0, `faces turned inward, first ${JSON.stringify(r.first)}`);
  assert.equal(r.normals, 0, 'vertex normals pointing inward');
  assert.equal(r.badLength, 0, 'vertex normals not of length 1');
});

// ---------- 3. the size of the section ----------

test('the section of a straight round strand has the area of a circle of the node radius', () => {
  for (const r of [NOZZLE.r, 0.9]) {
    const m = draw(cream(line(30), { radius: r }));
    const s = slice(m, 0, 3.05);
    const want = Math.PI * r * r;
    assert.ok(Math.abs(s.area / want - 1) < 0.05, `r ${r}: section ${s.area.toFixed(3)} cm2, a circle ${want.toFixed(3)} cm2`);
  }
});

test('a squashed strand is lower and wider by the squash, and keeps the area of its section', () => {
  const r = NOZZLE.r, sq = 0.8;
  const round = slice(draw(cream(line(30), { radius: r })), 0, 3.05);
  const flat = slice(draw(cream(line(30), { radius: r, squash: sq })), 0, 3.05);
  const h = s => s.hi[1] - s.lo[1], w = s => s.hi[2] - s.lo[2];
  assert.ok(Math.abs(h(flat) / h(round) - sq) < 0.05, `height ${h(flat).toFixed(3)} against ${h(round).toFixed(3)} round`);
  assert.ok(Math.abs(w(flat) / w(round) - 1 / sq) < 0.05, `width ${w(flat).toFixed(3)} against ${w(round).toFixed(3)} round`);
  assert.ok(Math.abs(flat.area / (Math.PI * r * r) - 1) < 0.05, `section ${flat.area.toFixed(3)} cm2`);
});

// ---------- 4. closed, and holding the cream's volume ----------

test('a strand that has let go of the nozzle is closed at both ends: no hole wider than a pinhole', () => {
  const r = 0.8;
  for (const [what, c] of [['straight', cream(line(30), { radius: r })], ['coil', cream(helix(70), { radius: r * 0.6 })],
    ['two strands', cream([...line(15), ...line(15, [0, UP + 3, 0], [0, 0, 1])], { radius: r, head: [15] })],
    ['lost', cream(line(20, [5, -5, 0], [0, -1, 0]), { radius: r, state: LOST })]]) {
    const m = draw(c);
    const big = holes(m).filter(h => h.size > 0.1 * r * 0.6);
    assert.deepEqual(big, [], `${what}: holes`);
  }
});

test('the volume inside the surface of a simple strand matches the volume of its nodes within 15%', () => {
  const r = 0.8;
  const cases = {
    'straight, just let go': c => justParted(createTube({ capacity: 256 }), c),
    'coil, just let go': c => justParted(createTube({ capacity: 256 }), c),
    'straight, at rest': c => draw(c),
    'coil, at rest': c => draw(c),
    'straight, lost': c => draw(c),
  };
  const creams = {
    'straight, just let go': cream(line(30), { radius: r }),
    'coil, just let go': cream(helix(70), { radius: 0.6 }),
    'straight, at rest': cream(line(40), { radius: r }),
    'coil, at rest': cream(helix(70), { radius: 0.6 }),
    'straight, lost': cream(line(30, [5, -5, 0], [0, -1, 0]), { radius: r, state: LOST }),
  };
  for (const [what, make] of Object.entries(cases)) {
    const c = creams[what], v = volume(make(c)), want = nodeVolume(c);
    assert.ok(Math.abs(v / want - 1) < 0.15, `${what}: surface ${v.toFixed(2)} cm3, nodes ${want.toFixed(2)} cm3`);
  }
});

test('each extra length of strand adds the volume of a cylinder of the node radius', () => {
  const r = NOZZLE.r;
  const v = n => volume(draw(cream(line(n), { radius: r })));
  const per = (v(40) - v(20)) / (20 * STEP);
  assert.ok(Math.abs(per / (Math.PI * r * r) - 1) < 0.1, `${per.toFixed(3)} cm3 per cm, a cylinder ${(Math.PI * r * r).toFixed(3)}`);
});

// ---------- 5. reaching the nozzle ----------

test('a strand still joined to the nozzle reaches up into it without a gap; let go, it stops short', () => {
  // from inside the cone up toward the opening, which is a stretch higher than the newest node
  const pts = line(10, [2, 1, 0], [-0.6, 0.8, 0]), last = pts[pts.length - 1];
  const nozzle = { x: last[0] - 0.2, y: last[1] + 3, z: 0 };
  const on = draw(cream(pts, { radius: 0.8, attached: true, nozzle }));
  let top = -Infinity;
  for (let v = 0; v < on.vc; v++) top = Math.max(top, on.P[3 * v + 1]);
  assert.ok(top >= nozzle.y, `highest vertex ${top.toFixed(2)}, opening at ${nozzle.y}`);
  for (let y = last[1]; y <= nozzle.y; y += 0.1) assert.ok(slice(on, 1, y).area > 0.1 * Math.PI * 0.8 ** 2, `no cream at height ${y.toFixed(2)}`);
  // the only hole is the strand's end inside the opening
  const big = holes(on).filter(h => h.size > 0.1);
  assert.equal(big.length, 1, `holes ${JSON.stringify(big)}`);
  assert.ok(big[0].lo[1] >= nozzle.y - 0.05 && Math.hypot(big[0].mid[0] - nozzle.x, big[0].mid[2] - nozzle.z) < 0.2, `the hole is at ${big[0].mid}`);

  const off = draw(cream(pts, { radius: 0.8, attached: false, nozzle }));
  let topOff = -Infinity;
  for (let v = 0; v < off.vc; v++) topOff = Math.max(topOff, off.P[3 * v + 1]);
  assert.ok(topOff < nozzle.y - 1, `highest vertex ${topOff.toFixed(2)}, opening at ${nozzle.y}`);
});

test('during a real pour the strand is drawn up to the opening of the nozzle', () => {
  const live = createCream({ seed: 1 }), tube = createTube({ capacity: 1200 });
  let checked = 0;
  for (let f = 0; f < 150; f++) {
    live.step(1 / 60, route(SAMPLES[1], f / 60));
    if (f < 30 || f % 20 || !live.attached) continue;
    const m = build(tube, live), N = live.nozzle;
    let top = -Infinity;
    for (let v = 0; v < m.vc; v++) top = Math.max(top, m.P[3 * v + 1]);
    assert.ok(top >= N.y, `frame ${f}: highest vertex ${top.toFixed(2)}, opening at ${N.y.toFixed(2)}`);
    for (let y = N.y - 1; y <= N.y; y += 0.1) assert.ok(slice(m, 1, y).area > 0.1 * Math.PI * NOZZLE.r ** 2, `frame ${f}: no cream at ${y.toFixed(2)}`);
    checked++;
  }
  assert.ok(checked >= 3, `frames checked: ${checked}`);
});

// ---------- 6. not through the wafer ----------

test('the cream of every sample stays out of the wafer wall below the rim, and lies against it', () => {
  for (const [id, s] of samples) {
    const m = build(createTube({ capacity: 1200 }), withoutLost(s));
    const bad = inWall(m);
    assert.deepEqual(bad.slice(0, 3), [], `sample ${id}: ${bad.length} vertices in the wall`);
    let against = 0;
    for (let v = 0; v < m.vc; v++) {
      const [x, y, z] = vtx(m, v);
      if (y < 0 && y > -CONE.height && Math.hypot(x, z) > inner(y) - 0.15) against++;
    }
    assert.ok(against > 0, `sample ${id}: no cream lies against the wall`);
  }
});

test('a strand pressed on the inside of the wall, and one hanging down the outside, stay out of the wafer', () => {
  // inside: most of a turn round the cone just inside the wall, thicker than the room left to the wall
  const y0 = -1.5, inR = inner(y0) - 0.35, inside = [];
  for (let k = 0; k < 40; k++) { const a = k * STEP / inR; inside.push([inR * Math.cos(a), y0, inR * Math.sin(a)]); }
  // outside: across the top of the cream, over the rim and down the outside of the cone, a little off its surface
  const drape = [...line(6, [1.2, 0.9, 0])];
  drape.push([3.0, 0.75, 0], [3.25, 0.35, 0]);
  for (let y = -0.1; y > -3.5; y -= STEP) drape.push([outer(y) + 0.3, y, 0]);
  for (const [what, pts, onSide] of [['inside', inside, -1], ['outside', drape, 1]]) {
    const m = draw(cream(pts, { radius: 0.6 }));
    const bad = inWall(m);
    assert.deepEqual(bad.slice(0, 3), [], `${what}: ${bad.length} vertices in the wall`);
    // and the strand does reach the wall on its side: it lies against it, not held off
    let near = 0;
    for (let v = 0; v < m.vc; v++) {
      const [x, y, z] = vtx(m, v), rad = Math.hypot(x, z);
      if (y >= 0 || y <= -CONE.height) continue;
      if (onSide < 0 ? rad > inner(y) - 0.15 && rad <= inner(y) + 0.01 : rad >= outer(y) - 0.01 && rad < outer(y) + 0.2) near++;
    }
    assert.ok(near > 0, `${what}: nothing lies against the wall`);
  }
});

// ---------- 7. the point at the free end ----------

// how thick the strand is one node back from its newest end, against the middle of its body
function endAgainstBody(m, pts) {
  const last = pts[pts.length - 1][0];
  return slice(m, 0, last - STEP + 0.05).area / slice(m, 0, pts[Math.floor(pts.length / 2)][0] + 0.05).area;
}

test('a strand that has parted from the nozzle is drawn out to a point: its end is much thinner than its body', () => {
  const pts = line(30), c = cream(pts, { radius: 0.8 });
  const rest = endAgainstBody(draw(c), pts);
  assert.ok(rest <= 0.5, `a snapshot's end is ${(rest * 100).toFixed(0)}% of its body`);
  const timed = endAgainstBody(draw({ ...c, time: 4 }), pts);
  assert.ok(timed <= 0.5, `a cream first seen let go is ${(timed * 100).toFixed(0)}% of its body`);
});

test('the point forms over about a third of a second after the strand lets go, then holds', () => {
  const pts = line(30), c = cream(pts, { radius: 0.8 }), tube = createTube({ capacity: 256 }), t0 = 7;
  const at = {};
  at[0] = endAgainstBody(justParted(tube, c, t0), pts);
  for (const dt of [0.05, 0.1, 0.2, 0.3, 0.5, 0.8]) at[dt] = endAgainstBody(build(tube, { ...c, time: t0 + dt }), pts);
  const show = JSON.stringify(Object.fromEntries(Object.entries(at).map(([k, v]) => [k, +v.toFixed(3)])));
  assert.ok(at[0] >= 0.8, `just let go the end is still blunt: ${show}`);
  assert.ok(at[0.1] > 1.2 * at[0.5], `a tenth of a second on it is still forming: ${show}`);
  // (within a twentieth: as it forms the point also bows up, and an upright slice through it is then an oblique one)
  const order = [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.8];
  for (let k = 1; k < order.length; k++) assert.ok(at[order[k]] <= at[order[k - 1]] + 0.05, `it only gets thinner: ${show}`);
  assert.ok(at[0.5] <= 0.5, `by half a second it is a point: ${show}`);
  assert.ok(Math.abs(at[0.8] - at[0.5]) < 0.01, `then it holds: ${show}`);
});

test('on top of a pile the end of the strand is drawn up into a peak over it; one that went over the side hangs as it lies', () => {
  const top = m => { let y = -Infinity, at = null; for (let v = 0; v < m.vc; v++) if (m.P[3 * v + 1] > y) { y = m.P[3 * v + 1]; at = vtx(m, v); } return { y, at }; };
  // a coil that ends level, with its end free and with its end still held by the nozzle straight on from it
  const pile = R => { const p = helix(40, { R, pitch: 1.4 }); const y = p[39][1]; for (let i = 30; i < 40; i++) p[i][1] = Math.min(p[i][1], p[30][1] + (y - p[30][1]) * 0.3); return p; };
  for (const [R, peak] of [[1.2, true], [3.4, false]]) {
    const pts = pile(R), ridge = Math.max(...pts.map(p => p[1])) + 0.7 * 1.2, t = top(draw(cream(pts, { radius: 0.7 })));
    if (peak) assert.ok(t.y > ridge + 0.5 && Math.hypot(t.at[0], t.at[2]) < 2, `R ${R}: the peak is at ${t.at}, the coil's top at ${ridge.toFixed(2)}`);
    else assert.ok(t.y < ridge + 0.5, `R ${R}: top ${t.y.toFixed(2)}, the coil's top at ${ridge.toFixed(2)}`);
  }
});

test('while the strand is joined to the nozzle its newest end is not drawn to a point', () => {
  // the opening straight on from the newest node, so the run into it carries on along the strand
  const pts = line(30), last = pts[pts.length - 1];
  const m = draw(cream(pts, { radius: 0.8, attached: true, nozzle: { x: last[0] + STEP, y: last[1] - 0.5, z: 0 }, time: 3 }));
  const r = endAgainstBody(m, pts);
  assert.ok(r >= 0.8, `end ${(r * 100).toFixed(0)}% of the body`);
});

// ---------- 8. the ridges stay put ----------

// a spatial index of a mesh's vertices, for the nearest vertex to a point
function index(m, cell = 0.05) {
  const grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  for (let v = 0; v < m.vc; v++) {
    const p = vtx(m, v), k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  }
  return p => {
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const v of grid.get(key(cx + dx, cy + dy, cz + dz)) || []) best = Math.min(best, len(sub3(vtx(m, v), p)));
    }
    return best;
  };
}

test('as a live strand grows node by node, the surface round the nodes already laid does not move', () => {
  const all = helix(84, { R: 2, pitch: 1.5, y0: 1 }), tube = createTube({ capacity: 256 });
  // the turns stand clear of each other. The path is smoothed strongly enough to take out wrinkles 8 nodes long, so
  // a new node still reaches a few nodes further back than that, by under a tenth of a millimetre: the surface is held
  // still from 14 nodes (4 cm, about 0.7 s of pouring) back
  const BACK = 14, r = 0.5;
  let prev = null, worst = 0, where = null, compared = 0;
  for (let n = 2; n <= all.length; n++) {
    const pts = all.slice(0, n), last = pts[n - 1];
    const m = build(tube, cream(pts, { radius: r, attached: true, nozzle: { x: last[0], y: last[1] + 1.5, z: last[2] }, time: n / 60 }));
    if (prev && n > BACK + 2) {
      const find = index(m), laid = all.slice(0, prev.n);
      for (let v = 0; v < prev.m.vc; v++) {
        const p = vtx(prev.m, v);
        // only the vertices round the nodes laid long enough ago: nearest to the middle line short of the last ones
        const near = closest(p, laid);
        if (near.seg >= prev.n - BACK || near.d > 1.5 * r) continue;
        const d = find(p);
        compared++;
        if (d > worst) { worst = d; where = { n, v, p }; }
      }
    }
    prev = { n, m };
  }
  assert.ok(compared > 10000, `vertices compared: ${compared}`);
  assert.ok(worst < 1e-3, `a vertex moved ${worst.toFixed(4)} cm: ${JSON.stringify(where)}`);
});

test('round a full turn the ridges turn only a little about the strand from one section to the next', () => {
  // a level turn and a bit: its direction passes through +x and -x, where a ridge started on +x has nowhere to lie
  const all = helix(50, { R: 2, pitch: 0.3, y0: 1 }), tube = createTube({ capacity: 256 });
  let m;
  for (let n = 2; n <= all.length; n++) {
    const pts = all.slice(0, n), last = pts[n - 1];
    m = build(tube, cream(pts, { attached: true, nozzle: { x: last[0], y: last[1] + 1.5, z: last[2] }, time: n / 60 }));
  }
  const rs = rings(m);
  // follow the first vertex of every ring (it lies on a crest: seen on a strand that touches nothing) round the strand
  const free = draw(cream(line(12)));
  assert.equal(free.R[rings(free)[6].first], 1, 'the first vertex of a ring is on a crest');
  let worst = 0, at = -1, compared = 0;
  for (let k = 0; k + 1 < rs.length; k++) {
    const a = rs[k], b = rs[k + 1];
    if (!a.joinedOn || a.size < 0.4 || b.size < 0.4) continue;      // the domes at the ends shrink to nothing
    // the sections on the coil itself, short of the newest link: past it the strand turns up into the nozzle
    const ca = closest(a.mid, all), cb = closest(b.mid, all);
    if (ca.d > 0.1 || cb.d > 0.1 || ca.seg >= all.length - 2 || cb.seg >= all.length - 2) continue;
    const t = sub3(b.mid, a.mid), tl = len(t);
    if (tl < 1e-4) continue;
    const u = [t[0] / tl, t[1] / tl, t[2] / tl];
    const flat = d => { const s = dot(d, u), e = [d[0] - s * u[0], d[1] - s * u[1], d[2] - s * u[2]], l = len(e); return [e[0] / l, e[1] / l, e[2] / l]; };
    const da = flat(sub3(vtx(m, a.first), a.mid)), db = flat(sub3(vtx(m, b.first), b.mid));
    const ang = Math.acos(Math.min(1, Math.max(-1, dot(da, db))));
    compared++;
    if (ang > worst) { worst = ang; at = k; }
  }
  assert.ok(compared > 100, `sections compared: ${compared}`);
  assert.ok(worst < 0.1, `the ridges turn ${worst.toFixed(3)} rad between sections ${at} and ${at + 1}`);
});

// ---------- 9. tight bends ----------

// in along +z at x = R, a quarter turn of radius R about the y axis, out along -x at z = R: longer than the point
function bend(R = 0.5) {
  const pts = [];
  for (let k = 12; k >= 1; k--) pts.push([R, UP, -k * STEP]);
  for (let k = 0; k <= 3; k++) { const a = k * Math.PI / 6; pts.push([R * Math.cos(a), UP, R * Math.sin(a)]); }
  for (let k = 1; k <= 16; k++) pts.push([-k * STEP, UP, R]);
  return pts;
}

test('a strand thicker than its bend is tight does not pass through the bend\'s middle, and keeps its outside', () => {
  const r = NOZZLE.r, m = draw(cream(bend(), { radius: r }));
  assertSound(m, 'bend');
  const rs = rings(m);
  let bendRings = 0, crossing = [], thin = [];
  for (const g of rs) {
    // the rings whose middle is on the turn: their planes all pass through the bend's middle (the y axis)
    const a = Math.atan2(g.mid[2], g.mid[0]);
    if (a < -1e-3 || a > Math.PI / 2 + 1e-3 || g.size < 0.5 * r) continue;
    bendRings++;
    const u = [Math.cos(a), 0, Math.sin(a)];
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < g.row - 1; j++) { const s = dot(vtx(m, g.first + j), u); lo = Math.min(lo, s); hi = Math.max(hi, s); }
    // (the path is smoothed so that a coil keeps its size, which leaves a bend this tight about as tight as it lies:
    // the inside, held back short of the bend's middle, may reach past it by up to 1.5 mm)
    if (lo < -0.15) crossing.push({ ring: g.k, angle: +a.toFixed(3), past: +(-lo).toFixed(3) });
    if (hi < 0.8 * r) thin.push({ ring: g.k, angle: +a.toFixed(3), out: +hi.toFixed(3) });
  }
  assert.ok(bendRings >= 6, `rings on the turn: ${bendRings}`);
  assert.deepEqual(crossing, [], 'rings reaching past the bend\'s middle');
  assert.deepEqual(thin, [], 'rings that lost their outside');
});

test('on a strand thicker than its bend is tight no faces are turned inside out', () => {
  const m = draw(cream(bend(), { radius: NOZZLE.r })), rs = rings(m);
  // a face is turned inside out when it faces the middle of its own stretch of strand (the middles of its two rings)
  const back = new Map();
  for (let t = 0; t < m.ic; t += 3) {
    const a = vtx(m, m.I[t]), b = vtx(m, m.I[t + 1]), c = vtx(m, m.I[t + 2]);
    const n = cross(sub3(b, a), sub3(c, a));
    const k = Math.floor(Math.min(m.I[t], m.I[t + 1], m.I[t + 2]) / rs[0].row), lo = rs[k].mid, hi = rs[k + 1].mid;
    const g = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const spine = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    if (dot(n, sub3(g, spine)) <= 0) back.set(k, (back.get(k) || 0) + len(n) / 2);
  }
  const total = [...back.values()].reduce((s, a) => s + a, 0);
  const show = JSON.stringify(Object.fromEntries([...back].map(([k, a]) => [k, +a.toFixed(4)])));
  assert.ok(total < 0.02, `${total.toFixed(3)} cm2 of faces turned inside out, by strip: ${show}`);
});

// ---------- 10. detail ----------

test('more or fewer rings per node change the vertex count but not the shape', () => {
  const c = cream(helix(70), { radius: 0.6 });
  const tube = createTube({ capacity: 256, sub: 3 });
  const m3 = build(tube, c);
  tube.setSub(5);
  const m5 = build(tube, c);
  tube.setSub(2);
  const m2 = build(tube, c);
  assert.ok(m5.vc > m3.vc && m3.vc > m2.vc, `vertices ${m2.vc}, ${m3.vc}, ${m5.vc}`);
  for (const m of [m2, m5]) assertSound(m, 'after setSub');
  const v3 = volume(m3);
  for (const [s, m] of [[2, m2], [5, m5]]) assert.ok(Math.abs(volume(m) / v3 - 1) < 0.05, `sub ${s}: ${volume(m).toFixed(2)} cm3 against ${v3.toFixed(2)}`);
  // and the strand runs the same way: its far end is where it was
  const far = m => { let b = null, d = -1; for (let v = 0; v < m.vc; v++) { const p = vtx(m, v), e = len(sub3(p, vtx(m, 0))); if (e > d) { d = e; b = p; } } return b; };
  assert.ok(len(sub3(far(m2), far(m5))) < 0.2, 'the far end moved');
});

// Two nodes joined but far apart: a strand stretched across a gap the cream cannot span (cream fallen to the floor still
// joined to a bit left on the rim). The surface does not reach across it: the strand is drawn as two pieces, and no part
// of the surface lies in the middle of the gap.
test('two joined nodes 25 cm apart are not drawn as a rod between them', () => {
  for (const state of [SET, LOST]) {
    const top = line(6, [0, UP, 0], [1, 0, 0]), bottom = line(6, [1.5, UP - 25, 0], [1, 0, 0]);
    const out = createTube({ capacity: 64, sub: 3 }).build(cream([...top, ...bottom], { state }), CONE_OPTS);
    let between = 0, low = 0, high = 0;
    for (let v = 0; v < out.vertexCount; v++) {
      const y = out.position[3 * v + 1];
      if (y < UP - 3 && y > UP - 22) between++;
      if (y > UP - 2) high++;
      if (y < UP - 23) low++;
    }
    const what = state === LOST ? 'lost' : 'held';
    assert.ok(high > 0 && low > 0, `${what}: both pieces are drawn`);
    assert.equal(between, 0, `${what}: ${between} vertices lie in the gap`);
  }
});

// ---------- smoothing the path keeps the coil's size and takes out its wrinkles ----------

// the horizontal distance from the axis to the middle of every ring that lies round the middle of a coil (not its ends)
function coilRadii(m, y0, y1) {
  return rings(m).filter(g => g.mid[1] > y0 && g.mid[1] < y1).map(g => Math.hypot(g.mid[0], g.mid[2]));
}
// a coil whose radius swings by `amp` cm with a wavelength of `wave` nodes (the zigzag cream pressed into a heap lays)
function wrinkled(n, { R = 2, pitch = 3, y0 = UP, wave = 8, amp = 0 } = {}) {
  return helix(n, { R, pitch, y0 }).map(([x, y, z], i) => {
    const s = 1 + amp * Math.sin(2 * Math.PI * i / wave) / R;
    return [x * s, y, z * s];
  });
}

test('a coil is drawn at its own radius: smoothing the path does not pull it in', () => {
  // 2 cm across, 3 turns, 3 cm a turn so the turns stand clear of each other (nothing is joined)
  const R = 2, pitch = 3, n = Math.round(3 * 2 * Math.PI * R / STEP);
  const m = draw(cream(wrinkled(n, { R, pitch }), { radius: 0.5 }));
  // the middle turn only: the ends are held where they are
  const radii = coilRadii(m, UP + pitch, UP + 2 * pitch);
  assert.ok(radii.length > 50, `rings round the middle turn: ${radii.length}`);
  const mean = radii.reduce((s, r) => s + r, 0) / radii.length;
  assert.ok(Math.abs(mean - R) < 0.01 * R, `the middle turn is drawn at ${mean.toFixed(3)} cm, the coil is ${R} cm`);
});

test('a wrinkle along a coil is smoothed out: what is left of it is under a quarter', () => {
  // a swing of 1 mm in radius every 8 nodes (2.4 cm), round a coil of 2 cm: longer than a zigzag, far shorter than a turn
  const R = 2, pitch = 3, amp = 0.1, n = Math.round(3 * 2 * Math.PI * R / STEP);
  const smooth = coilRadii(draw(cream(wrinkled(n, { R, pitch }), { radius: 0.5 })), UP + pitch, UP + 2 * pitch);
  const rough = coilRadii(draw(cream(wrinkled(n, { R, pitch, amp }), { radius: 0.5 })), UP + pitch, UP + 2 * pitch);
  assert.equal(rough.length, smooth.length, 'the same rings on both');
  const left = Math.sqrt(rough.reduce((s, r, k) => s + (r - smooth[k]) ** 2, 0) / rough.length) / (amp / Math.SQRT2);
  assert.ok(left < 0.25, `${(100 * left).toFixed(0)}% of the wrinkle is left`);
});

// Built for a cone handed on (`lost: false`): cream that fell off is not drawn at all.
test('built without the lost cream, a lost run draws nothing and the cream on the cone is drawn as before', () => {
  const t = createTube({ capacity: 64 });
  const lost = cream(line(10, [5, -10, 0], [0, -1, 0]), { state: LOST });
  t.build(lost);
  assert.ok(t.indexCount > 0, 'drawn by default (falling cream is seen while playing)');
  t.build(lost, { lost: false });
  assert.equal(t.indexCount, 0, `${t.indexCount / 3} triangles of lost cream`);
  // the same cream with its lost run out of sight below the floor (which was never drawn) draws just as much
  const mixed = (y) => cream([...line(8), ...line(6, [3, y, 0], [0, -1, 0])], { state: i => (i >= 8 ? LOST : SET), head: [8] });
  t.build(mixed(-60)); const kept = t.indexCount;
  t.build(mixed(-5)); assert.ok(t.indexCount > kept, 'the lost run is drawn by default');
  t.build(mixed(-5), { lost: false });
  assert.equal(t.indexCount, kept);
});

// the rounded join between two turns that touch: the light turns from one into the other over this width (cm)
test('the crease between two touching turns is rounded as wide as asked, in its light and not in its place', () => {
  const t = createTube({ capacity: 64 }), two = cream([...line(8), ...line(8, [0, UP + 1.5, 0])], { head: [8] });
  const out = blend => { t.build(two, { blend }); const n = t.vertexCount * 3; return { P: Array.from(t.position.slice(0, n)), N: Array.from(t.normal.slice(0, n)) }; };
  const none = out(0), usual = out(0.5), wide = out(1.2);
  const turned = (a, b) => { let n = 0; for (let v = 0; v < a.N.length; v += 3) if (a.N[v] * b.N[v] + a.N[v + 1] * b.N[v + 1] + a.N[v + 2] * b.N[v + 2] < Math.cos(0.02)) n++; return n; };
  assert.ok(turned(none, usual) > 20, `the usual join turns ${turned(none, usual)} normals`);
  assert.ok(turned(none, wide) > 1.2 * turned(none, usual), `wide ${turned(none, wide)} vs usual ${turned(none, usual)}`);
  // moved to meet each other, the two surfaces lay in each other's way and the line between them came out torn
  assert.deepEqual(usual.P, none.P, 'the surfaces stay where they are');
  t.build(two); assert.deepEqual(Array.from(t.normal.slice(0, t.vertexCount * 3)), usual.N, 'the usual width is the default');
});

test('a turn lying on another is pressed flat where they touch: its ridges stand out only where it is free', () => {
  const lone = draw(cream(line(12))), two = draw(cream([...line(12), ...line(12, [0, UP + 1.5, 0])], { head: [12] }));
  // the ridges of the middle of the lower strand, as the spread of the vertices' distance from its middle line
  const spread = (m, up) => { let lo = Infinity, hi = 0; for (let v = 0; v < lone.vc; v++) { const [x, y, z] = vtx(m, v), dy = y - UP, r = Math.hypot(dy, z); if (Math.abs(x - 5.5 * STEP) > 0.5 || r > 1.2 || (up ? dy < 0.8 * r : dy > -0.8 * r)) continue; lo = Math.min(lo, r); hi = Math.max(hi, r); } return hi - lo; };
  assert.ok(spread(two, true) < 0.5 * spread(lone, true), `touching side ${spread(two, true).toFixed(3)}, alone ${spread(lone, true).toFixed(3)}`);
  assert.ok(spread(two, false) > 0.9 * spread(lone, false), `free side ${spread(two, false).toFixed(3)}, alone ${spread(lone, false).toFixed(3)}`);
});

test('cream that lies still is not worked out again, and any cream that moves is', () => {
  const pts = helix(80, { R: 2, pitch: 1.4 }), c = cream(pts, { radius: 0.7, time: 5 }), tube = createTube({ capacity: 128 });
  let worked = 0;
  for (let k = 0; k < 40; k++) { tube.build({ ...c, time: 5 + k / 60 }); if (!tube.same) worked++; }
  assert.ok(worked >= 5 && worked < 36, `worked out ${worked} times of 40`);
  assert.equal(tube.same, true);
  const was = tube.position.slice(0, 3 * tube.vertexCount), moved = { ...c, time: 6, pos: c.pos.slice() };
  for (let i = 0; i < c.count; i++) moved.pos[3 * i] += 0.05 * i / c.count;
  tube.build(moved);
  assert.equal(tube.same, false);
  let far = 0; for (let v = 0; v < was.length; v++) far = Math.max(far, Math.abs(tube.position[v] - was[v]));
  assert.ok(far > 0.03, `the surface moved ${far.toFixed(3)} cm`);
});

test('what is taken over from the last time for cream at rest is what would be worked out afresh', () => {
  const pts = helix(110, { R: 1.8, pitch: 1.3 }), kept = createTube({ capacity: 128 });
  const c = cream(pts, { radius: 0.8, time: 5 });
  for (let k = 0; k < 6; k++) kept.build({ ...c, time: 5 + k });
  const fresh = createTube({ capacity: 128 }); fresh.build({ ...c, time: 20 });
  assert.equal(kept.vertexCount, fresh.vertexCount);
  let far = 0; for (let v = 0; v < 3 * fresh.vertexCount; v++) far = Math.max(far, Math.abs(kept.position[v] - fresh.position[v]), Math.abs(kept.normal[v] - fresh.normal[v]));
  assert.ok(far < 1e-4, `off by ${far}`);
});

test('cream pressed up under the nozzle spreads out under the metal: it does not stand up in front of it', () => {
  // a strand that lies level just under the nozzle and turns up into the opening
  const pts = [], N = { x: 0, y: 6, z: 0 };
  for (let i = 0; i < 24; i++) pts.push([-7 + 0.3 * i, 5.75, 0]);
  const c = { ...cream(pts, { radius: 0.9, time: 5 }), attached: true, nozzle: N }, m = createTube({ capacity: 64 }).build(c);
  let over = -Infinity;
  for (let v = 0; v < m.vertexCount; v++) {
    const x = m.position[3 * v], y = m.position[3 * v + 1], r = Math.hypot(x, m.position[3 * v + 2]);
    if (r > 1.65 && r < 1.95) over = Math.max(over, y - N.y);
  }
  assert.ok(over < 0.12, `${over.toFixed(2)} cm up the side of the nozzle`);
});

test('cream that swells up to the rim climbs the wafer smoothly: no sheet stands up from down inside the cone', () => {
  // a strand that rises slowly along the inside of the wafer until it lies over the rim
  const pts = [];
  for (let i = 0; i < 70; i++) { const a = i * 0.15, y = -2 + 2.6 * i / 69; pts.push([2.1 * Math.cos(a), y, 2.1 * Math.sin(a)]); }
  const m = createTube({ capacity: 128 }).build(cream(pts, { radius: 0.95, time: 5 }), { rimR: 2.8, wall: 0.22, height: 12 });
  let most = 0;
  for (let q = 0; q < m.indexCount; q += 3) for (let e = 0; e < 3; e++) {
    const a = 3 * m.index[q + e], b = 3 * m.index[q + (e + 1) % 3];
    if (Math.max(m.position[a + 1], m.position[b + 1]) > 0.3 || Math.min(m.position[a + 1], m.position[b + 1]) < -1.5) continue;
    most = Math.max(most, Math.abs(m.position[a + 1] - m.position[b + 1]));
  }
  assert.ok(most < 0.7, `two neighbouring points ${most.toFixed(2)} cm apart in height`);
});

test('the surface of cream that sways is where it would be worked out afresh, every frame', () => {
  const pts = helix(110, { R: 1.8, pitch: 1.3 }).map(([x, y, z]) => [x, y + 1.5, z]), c = cream(pts, { radius: 0.8, time: 5 }), kept = createTube({ capacity: 128 });
  let far = 0, moved = 0; const first = c.pos.slice();
  for (let k = 0; k < 40; k++) {
    // it leans over and back, the top the furthest, and sinks a little
    const lean = 0.4 * Math.sin(k / 60 * 9), pos = first.slice();
    for (let i = 0; i < c.count; i++) { const u = first[3 * i + 1] / first[3 * c.count - 2]; pos[3 * i] += lean * u ** 1.6; pos[3 * i + 1] *= 1 - 0.0005 * k; }
    const now = { ...c, pos, time: 5 + k / 60 }, fresh = createTube({ capacity: 128 });
    kept.build(now); fresh.build(now);
    assert.equal(kept.vertexCount, fresh.vertexCount);
    for (let v = 0; v < 3 * fresh.vertexCount; v++) far = Math.max(far, Math.abs(kept.position[v] - fresh.position[v]));
    moved = Math.max(moved, Math.abs(lean));
  }
  assert.ok(moved > 0.3 && far < 0.05, `${far.toFixed(3)} cm off while it sways ${moved.toFixed(2)} cm`);
});
