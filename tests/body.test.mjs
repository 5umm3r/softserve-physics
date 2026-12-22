// What the picture adds to the physics: the bounce of the pile, its melting, and the drips. Checked on what they do to
// the nodes and to the surface, not on their constants.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBody } from '../src/look/body.js';
import { createDrips } from '../src/look/drips.js';
import { createCollar } from '../src/look/collar.js';
import { createTube } from '../src/look/tube.js';
import { CONE, SET, LOST } from '../src/shape.js';

const DT = 1 / 60;
// a coil standing on the cone: four turns, 8 cm tall
function pile({ time = 0, attached = false, born = 0 } = {}) {
  const n = 160, c = { count: n, time, attached, nozzle: { x: 0, y: 11, z: 0 }, pos: new Float32Array(3 * n), radius: new Float32Array(n).fill(1), squash: new Float32Array(n).fill(1), state: new Uint8Array(n).fill(SET), head: new Uint8Array(n), born: new Float32Array(n).fill(born) };
  c.head[0] = 1;
  for (let i = 0; i < n; i++) { const u = i / (n - 1), a = u * 8 * Math.PI, r = 2.4 - 1.9 * u; c.pos.set([r * Math.cos(a), 0.2 + 7.8 * u, r * Math.sin(a)], 3 * i); }
  return c;
}
const top = (v, c) => [0, 1, 2].map(k => v.pos[3 * (c.count - 1) + k] - c.pos[3 * (c.count - 1) + k]);
// the cone moved 3 cm to the right in 0.18 s, then held
const jolt = t => { const k = Math.min(1, t / 0.18); return { x: 3 * k * k * (3 - 2 * k), y: -8, z: 0 }; };

test('a cone held still, or carried at a steady speed, draws the cream just where the physics has it', () => {
  const c = pile(), b = createBody();
  for (let f = 0; f < 120; f++) b.step(DT, { x: 0, y: -8, z: 0 });
  const v = b.apply(c);
  for (let i = 0; i < 3 * c.count; i++) assert.equal(v.pos[i], c.pos[i]);
  for (let f = 0; f < 240; f++) b.step(DT, { x: f * 0.05, y: -8, z: 0 });
  assert.ok(Math.abs(top(b.apply(c), c)[0]) < 1e-3, 'carried steadily the pile stands straight');
});

test('jolted, the top trails by some millimetres, swings past once, and is still within 0.8 s; the foot stays put', () => {
  const c = pile(), b = createBody(), xs = [];
  let foot = 0;
  for (let f = 0; f <= 90; f++) {
    b.step(DT, jolt(f * DT));
    const v = b.apply(c); xs.push(top(v, c)[0]);
    foot = Math.max(foot, Math.abs(v.pos[0] - c.pos[0]));
  }
  const back = Math.min(...xs), past = Math.max(...xs);
  assert.ok(back < -0.12 && back > -0.6, `trails ${back.toFixed(2)} cm`);
  assert.ok(past > 0.08 && past < 0.6, `swings past ${past.toFixed(2)} cm`);
  assert.ok(xs.slice(48).every(x => Math.abs(x) < 0.03), `after 0.8 s: ${Math.max(...xs.slice(48).map(Math.abs)).toFixed(3)} cm`);
  assert.ok(foot < 0.01, `the foot moved ${foot.toFixed(3)} cm`);
});

test('the bounce does not hang on the frame rate', () => {
  const at = fps => { const c = pile(), b = createBody(), out = []; for (let f = 0; f <= fps * 0.6; f++) { b.step(1 / fps, jolt(f / fps)); if (Math.abs((f / fps * 10) % 1) < 1e-6) out.push(top(b.apply(c), c)[0]); } return out; };
  const a = at(60), b = at(120);
  a.forEach((x, k) => assert.ok(Math.abs(x - b[k]) < 0.08, `at ${k / 10} s: ${x.toFixed(3)} at 60 fps, ${b[k].toFixed(3)} at 120`));
});

test('pushed up or down the pile gets wider as it gets lower, and the volume it takes up stays', () => {
  const c = pile(), b = createBody();
  let most = 0;
  for (let f = 0; f <= 60; f++) {
    const k = Math.min(1, f * DT / 0.15); b.step(DT, { x: 0, y: -8 + 3 * k * k * (3 - 2 * k), z: 0 });
    const v = b.apply(c), i = 120, tall = v.pos[3 * i + 1] / c.pos[3 * i + 1], wide = Math.hypot(v.pos[3 * i], v.pos[3 * i + 2]) / Math.hypot(c.pos[3 * i], c.pos[3 * i + 2]);
    most = Math.max(most, Math.abs(tall - 1));
    assert.ok(Math.abs(tall * wide * wide - 1) < 0.01, `height ${tall.toFixed(3)}, width ${wide.toFixed(3)}`);
  }
  assert.ok(most > 0.004 && most < 0.06, `pressed by ${(most * 100).toFixed(2)}% at most`);
});

test('while the strand hangs from the nozzle its newest stretch does not sway, and lost cream never does', () => {
  const c = pile({ attached: true }), b = createBody();
  c.state[40] = LOST;
  for (let f = 0; f <= 8; f++) b.step(DT, jolt(f * DT));
  const v = b.apply(c);
  for (let i = c.count - 6; i < c.count; i++) assert.equal(v.pos[3 * i], c.pos[3 * i]);
  assert.equal(v.pos[120], c.pos[120]);
  assert.ok(Math.abs(v.pos[300] - c.pos[300]) > 0.02, 'the rest of the pile does');
});

test('cream left standing softens: its ridges round off and it sits a little lower, not at once and not without end', () => {
  const ridges = c => {      // how far the surface stands in and out round the strand, half way up
    const b = createBody(), t = createTube({ capacity: 200 }); const m = t.build(b.apply(c)), v = b.apply(c), i = 60;
    let lo = Infinity, hi = 0, high = -Infinity;
    for (let k = 0; k < m.vertexCount; k++) {
      high = Math.max(high, m.position[3 * k + 1]);
      const d = Math.hypot(m.position[3 * k] - v.pos[3 * i], m.position[3 * k + 1] - v.pos[3 * i + 1], m.position[3 * k + 2] - v.pos[3 * i + 2]);
      if (Math.hypot(m.position[3 * k], m.position[3 * k + 2]) > 2.2 && d < 1.5) { lo = Math.min(lo, d); hi = Math.max(hi, d); }
    }
    return { deep: hi - lo, high, wet: v.wet[i] };
  };
  const fresh = ridges(pile({ time: 3 })), later = ridges(pile({ time: 90 })), last = ridges(pile({ time: 900 }));
  assert.equal(fresh.wet, 0);
  assert.ok(later.wet > 0.9 && later.wet <= 1);
  assert.ok(later.high < fresh.high - 0.1 && later.high > fresh.high * 0.9, `top ${fresh.high.toFixed(2)} to ${later.high.toFixed(2)}`);
  assert.deepEqual(last, later, 'it does not go on for ever');
});

// ---------- drips ----------

const outside = y => CONE.rimR * (1 + y / CONE.height);
test('drips begin only after a while, only under cream that hangs over the rim, and stay on the outside of the wafer', () => {
  const c = pile(), d = createDrips();
  c.time = 5; assert.equal(d.build(c).vertexCount, 0, 'none on fresh cream');
  for (let t = 5; t < 80; t += 0.1) { c.time = t; d.build(c); }
  assert.ok(d.drips.length >= 2, `drips: ${d.drips.length}`);
  let low = 0;
  for (let v = 0; v < d.vertexCount; v++) {
    const x = d.position[3 * v], y = d.position[3 * v + 1], z = d.position[3 * v + 2], off = Math.hypot(x, z) - outside(y);
    assert.ok(Number.isFinite(x + y + z));
    assert.ok(off > -0.12 && off < 0.45, `${off.toFixed(2)} cm off the wafer at height ${y.toFixed(2)}`);
    low = Math.min(low, y);
  }
  assert.ok(low < -1.5 && low > -8, `the longest runs down to ${low.toFixed(1)}`);
  const narrow = pile(); for (let i = 0; i < narrow.count; i++) { narrow.pos[3 * i] *= 0.3; narrow.pos[3 * i + 2] *= 0.3; }
  const e = createDrips(); for (let t = 0; t < 80; t += 0.5) { narrow.time = t; e.build(narrow); }
  assert.equal(e.vertexCount, 0, 'cream inside the rim does not drip outside it');
});

test('a drip only runs down, and is the same however far apart the frames are', () => {
  const run = dt => { const c = pile(), d = createDrips(), lows = []; for (let k = 0; k * dt <= 40 + 1e-9; k++) { c.time = k * dt; d.build(c); let y = 0; for (let v = 0; v < d.vertexCount; v++) y = Math.min(y, d.position[3 * v + 1]); lows.push(y); } return { lows, end: d.position.slice(0, 3 * d.vertexCount) }; };
  const a = run(0.25), b = run(2);
  a.lows.forEach((y, k) => k && assert.ok(y <= a.lows[k - 1] + 0.02, `at ${k * 0.25} s it went up from ${a.lows[k - 1]} to ${y}`));
  assert.deepEqual(a.end, b.end);
});

test('the faces of a drip look outward, and a cream started again starts without drips', () => {
  const c = pile(), d = createDrips();
  c.time = 40; d.build(c);
  let good = 0, bad = 0;      // (the bead's round underside and its edges turn in toward the wafer: a small part)
  for (let k = 0; k < d.indexCount; k += 3) {
    const [a, b, e] = [0, 1, 2].map(q => 3 * d.index[k + q]), P = d.position;
    const u = [0, 1, 2].map(q => P[b + q] - P[a + q]), w = [0, 1, 2].map(q => P[e + q] - P[a + q]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const s = n[0] * P[a] + n[2] * P[a + 2]; if (Math.hypot(...n) < 1e-6) continue;
    if (s > 0) good++; else bad++;
  }
  assert.ok(good > 2 * bad, `outward ${good}, inward ${bad}`);
  c.time = 1; assert.equal(d.build(c).vertexCount, 0);
});

// ---------- the roll round the rim ----------

test('a roll of cream lies over the rim where cream reaches it, outside and inside the wafer but not in it, and nowhere else', () => {
  const c = pile(), m = createCollar().build({ ...c, time: undefined });
  const used = new Set(m.index.slice(0, m.indexCount));
  let above = 0, out = 0;
  for (const v of used) {
    const x = m.position[3 * v], y = m.position[3 * v + 1], z = m.position[3 * v + 2], r = Math.hypot(x, z);
    assert.ok(Number.isFinite(x + y + z));
    if (y < 0) assert.ok(r > outside(y) - 0.01 || r < outside(y) - CONE.wall + 0.01, `in the wafer at height ${y.toFixed(2)}`);
    above = Math.max(above, y); if (r > CONE.rimR) out++;
  }
  assert.ok(above > 0.15 && above < 0.6 && out > 20, `${above.toFixed(2)} cm over the rim, ${out} points outside it`);
  // cream on one side only: the other side of the rim stays bare
  const half = pile(); for (let i = 0; i < half.count; i++) if (half.pos[3 * i] < 0.8) half.state[i] = LOST;
  const h = createCollar().build(half); let bare = true;
  for (const v of new Set(h.index.slice(0, h.indexCount))) if (h.position[3 * v] < -1.5 && Math.hypot(h.position[3 * v], h.position[3 * v + 2]) > CONE.rimR) bare = false;
  assert.ok(h.indexCount > 0 && bare);
  const none = pile(); none.state.fill(LOST);
  assert.equal(createCollar().build(none).indexCount, 0);
});

test('the roll swells up over a moment while the cream is poured, and faces outward', () => {
  const c = pile({ attached: true }), k = createCollar(), high = [];
  for (let f = 0; f <= 60; f++) { c.time = 1 + f * DT; const m = k.build(c); let y = 0; for (const v of m.index.slice(0, m.indexCount)) y = Math.max(y, m.position[3 * v + 1]); high.push(y); }
  assert.ok(high[0] === 0 && high[60] > 0.15);
  for (let f = 1; f < high.length; f++) assert.ok(high[f] - high[f - 1] < 0.08, `it jumped ${(high[f] - high[f - 1]).toFixed(2)} cm in a frame`);
  let good = 0, bad = 0; const P = k.position;
  for (let q = 0; q < k.indexCount; q += 3) {
    const [a, b, e] = [0, 1, 2].map(n => 3 * k.index[q + n]), u = [0, 1, 2].map(n => P[b + n] - P[a + n]), w = [0, 1, 2].map(n => P[e + n] - P[a + n]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], r = Math.hypot(P[a], P[a + 2]), d = r - (CONE.rimR - CONE.wall / 2);
    if (Math.hypot(...n) < 1e-7) continue;
    if ((n[0] * P[a] + n[2] * P[a + 2]) / r * d + n[1] * (P[a + 1] + 0.1) > 0) good++; else bad++;
  }
  assert.ok(good > 10 * bad, `outward ${good}, inward ${bad}`);
});
