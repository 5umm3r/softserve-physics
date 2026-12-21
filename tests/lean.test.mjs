// A stack poured leaning: the cone drifts sideways while the sample's route is poured, by drift x (t / close)^2 cm, so
// each turn is laid a little further over than the one below. Leaned far enough that what stands above the rim has its
// middle out past what it stands on, the stack gives way (a viscoplastic column yields at its foot before its centre
// of mass is far out); leaned a little, it stands as poured. Each check holds for three seeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';
import { SAMPLES, route, pourSeconds } from '../src/samples.js';
import { SET } from '../src/shape.js';

const DT = 1 / 60, SEEDS = [1, 2, 3], AFTER = 5;

// pour `id` leaning by `drift`, then hold the cone where it ended for AFTER s: how much spilt, and how far below the top
// of the same cream poured upright the top then is (the turns are laid at the heights the route takes the nozzle to,
// leaning or not, so a leaning stack that stands is as tall as the upright one)
function poured(id, drift, seed) {
  const s = SAMPLES.find(x => x.id === id), close = pourSeconds(s), c = createCream({ seed });
  for (let t = 0; t < close + AFTER; t += DT) {
    const at = route(s, Math.min(t, close + 1)), f = Math.min(1, t / close);
    c.step(DT, { cone: { ...at.cone, x: at.cone.x + drift * f * f }, lever: t < close + 1 ? at.lever : false });
  }
  let top = -Infinity;
  for (let i = 0; i < c.count; i++) if (c.state[i] === SET) top = Math.max(top, c.pos[3 * i + 1] + c.radius[i]);
  return { spilt: c.lost / c.volume, top };
}
const upright = new Map();
function leaned(id, drift, seed) {
  const key = `${id} ${seed}`;
  if (!upright.has(key)) upright.set(key, poured(id, 0, seed).top);
  const r = poured(id, drift, seed);
  return { spilt: r.spilt, drop: upright.get(key) - r.top };
}
const shown = r => `${(r.spilt * 100).toFixed(1)}% spilt, top down ${r.drop.toFixed(2)} cm`;
const toppled = r => r.spilt >= 0.1 || r.drop >= 2;
// (the softer cream settles a little further when it is poured leaning: up to 1.25 cm, where it was 1 cm; the last
// 0.05 cm since a turn held out over a hollow by a turn itself held out is no longer borne, and comes down)
const stood = r => r.spilt <= 0.02 && r.drop <= 1.25;

for (const [id, drift] of [['large', 7], ['large', 10], ['regular', 7]]) {
  test(`${id} poured leaning (drift ${drift} cm, its middle out past its foot): within ${AFTER} s it spills 10% or its top comes down 2 cm`, () => {
    for (const seed of SEEDS) {
      const r = leaned(id, drift, seed);
      assert.ok(toppled(r), `seed ${seed}: ${shown(r)}`);
    }
  });
}

for (const id of ['large', 'regular']) {
  test(`${id} poured leaning a little (drift 2 cm, about 10 degrees): it stands, at most 2% spilt and the top down 1.25 cm`, () => {
    for (const seed of SEEDS) {
      const r = leaned(id, 2, seed);
      assert.ok(stood(r), `seed ${seed}: ${shown(r)}`);
    }
  });
}

test('between, the seeds fall on the same side: all three stand or all three give way', () => {
  for (const id of ['large', 'regular']) for (const drift of [4, 5]) {
    const rs = SEEDS.map(seed => leaned(id, drift, seed)), down = rs.map(toppled);
    assert.ok(down.every(v => v === down[0]), `${id} drift ${drift}: ${rs.map(shown).join(' / ')}`);
  }
});
