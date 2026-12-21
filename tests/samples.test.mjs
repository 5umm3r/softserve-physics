// The samples: the good hand's pour stays inside the cone's reach, and the cream it gives is a handsome cone:
// upright, in even turns, coming to a point, more turns standing higher.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLES, route, buildSample } from '../src/samples.js';
import { REACH, LOST, NOZZLE } from '../src/shape.js';

const built = new Map(SAMPLES.map(s => [s.id, buildSample(s)]));
const live = s => Array.from({ length: s.count }, (_, i) => i).filter(i => s.state[i] !== LOST);
const top = s => Math.max(...live(s).map(i => s.pos[3 * i + 1] + s.radius[i] * s.squash[i]));
// the height of the body: the level under which 95% of the cream above the rim lies (the strand's end curls either way)
function body(s) {
  const above = live(s).filter(i => s.pos[3 * i + 1] > 0).map(i => [s.pos[3 * i + 1], s.vol[i]]).sort((a, b) => a[0] - b[0]);
  const all = above.reduce((a, [, v]) => a + v, 0);
  let run = 0;
  for (const [y, v] of above) { run += v; if (run >= 0.95 * all) return y; }
  return 0;
}
function turns(s) {
  let sum = 0, prev = null;
  for (let i = 0; i < s.count; i++) {
    const x = s.pos[3 * i], y = s.pos[3 * i + 1], z = s.pos[3 * i + 2], ok = s.state[i] !== LOST && y > 0.3 && Math.hypot(x, z) > 0.4;
    if (ok && prev !== null && !s.head[i]) { let d = Math.atan2(z, x) - prev; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); sum += d; }
    prev = ok ? Math.atan2(z, x) : null;
  }
  return Math.abs(sum) / (2 * Math.PI);
}
// the outline: for each 0.5 cm of height above the rim, the farthest the cream reaches from the axis, and the middle
function slices(s) {
  const out = [];
  for (let y = 0.25; y < top(s); y += 0.5) {
    let far = 0, w = 0, mx = 0, mz = 0;
    for (const i of live(s)) {
      const hv = s.radius[i] * s.squash[i], e = (y - s.pos[3 * i + 1]) / hv;
      if (e * e >= 1) continue;
      const hw = s.radius[i] / s.squash[i] * Math.sqrt(1 - e * e), x = s.pos[3 * i], z = s.pos[3 * i + 2];
      far = Math.max(far, Math.hypot(x, z) + hw); w += hw * hw; mx += hw * hw * x; mz += hw * hw * z;
    }
    if (w) out.push({ y, far, x: mx / w, z: mz / w });
  }
  return out;
}

// how far the cream reaches from the middle of its slice at height y
function roundAt(s, y) {
  const seen = [];
  for (const i of live(s)) {
    const hv = s.radius[i] * s.squash[i], e = (y - s.pos[3 * i + 1]) / hv;
    if (e * e < 1) seen.push([s.pos[3 * i], s.pos[3 * i + 2], s.radius[i] / s.squash[i] * Math.sqrt(1 - e * e)]);
  }
  const w = seen.reduce((a, c) => a + c[2] * c[2], 0), mx = seen.reduce((a, c) => a + c[2] * c[2] * c[0], 0) / w, mz = seen.reduce((a, c) => a + c[2] * c[2] * c[1], 0) / w;
  return Math.max(...seen.map(c => Math.hypot(c[0] - mx, c[1] - mz) + c[2]));
}

test('there are at least three samples, named in plain English for the i18n keys', () => {
  assert.ok(SAMPLES.length >= 3);
  const ids = SAMPLES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-zA-Z0-9]*$/);
  for (const s of SAMPLES) for (const v of Object.values(s)) if (typeof v === 'string') assert.doesNotMatch(v, /[^\x20-\x7e]/);
});

test('the good hand keeps the cone within reach, starts with the lever down and ends with it up', () => {
  for (const s of SAMPLES) {
    assert.equal(route(s, 0).lever, true);
    let ups = 0, last = true;
    for (let t = 0; t < 30; t += 1 / 60) {
      const { cone, lever } = route(s, t);
      assert.ok(Math.abs(cone.x) <= REACH.x && Math.abs(cone.z) <= REACH.z, `${s.id} at ${t.toFixed(2)} s: ${JSON.stringify(cone)}`);
      assert.ok(cone.y >= REACH.yMin && cone.y <= REACH.yMax, `${s.id} at ${t.toFixed(2)} s: y ${cone.y}`);
      if (last && !lever) ups++;
      last = lever;
    }
    assert.equal(ups, 1, `${s.id}: the lever goes up once`);
    // the hand moves smoothly: no jump of more than 0.5 cm between frames at 60 fps
    for (let t = 0; t < 25; t += 1 / 60) {
      const a = route(s, t).cone, b = route(s, t + 1 / 60).cone;
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5, `${s.id} jumps at ${t.toFixed(2)} s`);
    }
  }
});

test('each sample is reached: the pour comes to rest in the cone, nothing spilt', () => {
  for (const s of SAMPLES) {
    const b = built.get(s.id);
    assert.ok(b.seconds < 29, `${s.id} took ${b.seconds.toFixed(1)} s to settle`);
    assert.ok(b.volume > 100, `${s.id}: ${b.volume.toFixed(0)} cm3`);
    const lost = live(b.snapshot).length < b.snapshot.count;
    assert.ok(!lost, `${s.id} spilt some`);
  }
});

test('more turns stand higher, and every sample is a cone 7 to 11 cm high and 3 to 4.4 cm from the axis at its widest', () => {
  let last = 0;
  for (const s of SAMPLES) {
    const snap = built.get(s.id).snapshot, b = body(snap), h = top(snap), wide = Math.max(...slices(snap).map(c => c.far));
    assert.ok(b > last + 0.5, `${s.id}'s body stands ${b.toFixed(2)} cm, the one before ${last.toFixed(2)} cm`);
    assert.ok(h > 7 && h < 11, `${s.id}: ${h.toFixed(2)} cm`);
    assert.ok(wide > 3 && wide < 4.4, `${s.id}: ${wide.toFixed(2)} cm from the axis at its widest`);
    last = b;
  }
});

test('each sample goes round as many times as its pour, near enough', () => {
  for (const s of SAMPLES) {
    const n = turns(built.get(s.id).snapshot);
    assert.ok(Math.abs(n - s.turns) < 0.8, `${s.id}: ${n.toFixed(2)} turns for ${s.turns}`);
  }
});

test('each sample stands upright and narrows to a point', () => {
  for (const s of SAMPLES) {
    const sl = slices(built.get(s.id).snapshot);
    // averaged over a turn's height (2 cm), the middle stays within 0.7 cm of the axis all the way up
    for (let k = 2; k + 2 < sl.length; k++) {
      const m = sl.slice(k - 2, k + 3), x = m.reduce((a, c) => a + c.x, 0) / 5, z = m.reduce((a, c) => a + c.z, 0) / 5;
      assert.ok(Math.hypot(x, z) < 0.7, `${s.id} at ${sl[k].y} cm: middle ${Math.hypot(x, z).toFixed(2)} cm off the axis`);
    }
    // the top 2 cm are narrower than the bottom half, and the very top is narrower than a strand
    const half = sl.filter(c => c.y < sl[sl.length - 1].y / 2);
    const below = Math.max(...half.map(c => c.far)), above = Math.max(...sl.filter(c => c.y > sl[sl.length - 1].y - 2).map(c => c.far));
    assert.ok(above < below - 0.6, `${s.id}: ${above.toFixed(2)} cm wide at the top, ${below.toFixed(2)} cm below`);
    // a quarter of a centimetre under the very top, the cream is less than half as wide as at its widest
    const snap = built.get(s.id).snapshot, round = roundAt(snap, top(snap) - 0.25), widest = Math.max(...sl.map(c => c.far));
    assert.ok(round < 0.5 * widest, `${s.id}: ${round.toFixed(2)} cm round its middle just under the top, ${widest.toFixed(2)} cm at the widest`);
  }
});

test('building a sample twice gives the same cream', () => {
  const s = SAMPLES[0], again = buildSample(s).snapshot, first = built.get(s.id).snapshot;
  assert.equal(again.count, first.count);
  assert.deepEqual(again.pos, first.pos);
});
