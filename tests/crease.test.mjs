// The surface of real cream, poured as the sample is or pressed into a heap under the nozzle, has no cracks across it:
// going along a strand, the surface's normal turns gently from one ring of vertices to the next. Counted on what can be
// seen (above the rim, not sunk inside another node, away from the strand's rounded ends), with a turn of more than
// 0.8 rad between two neighbouring vertices taken as a crease.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';
import { createTube } from '../src/look/tube.js';
import { SAMPLES, route, pourSeconds } from '../src/samples.js';
import { LOST } from '../src/shape.js';

const DT = 1 / 60, SEEDS = [1, 2, 3];

function heap(seed) {        // the cone held still under the nozzle and raised into the flow: the strand folds on itself
  const c = createCream({ seed });
  for (let t = 0; t < 13; t += DT) c.step(DT, { cone: { x: 0, y: -2.2 - Math.min(t, 7), z: 0 }, lever: t < 7 });
  return c;
}
function poured(seed) {
  const s = SAMPLES.find(x => x.id === 'small'), close = pourSeconds(s), c = createCream({ seed });
  for (let t = 0; t < close + 4; t += DT) c.step(DT, route(s, Math.min(t, close + 1)));
  return c;
}

function hidden(c, x, y, z) {
  if (y < 0) return true;
  for (let i = 0; i < c.count; i++) {
    if (c.state[i] === LOST) continue;
    const d = Math.hypot(c.pos[3 * i] - x, c.pos[3 * i + 1] - y, c.pos[3 * i + 2] - z);
    if (d < 0.75 * c.radius[i]) return true;
    const end = i === 0 || c.head[i] || i === c.count - 1 || c.head[i + 1];
    if (end && d < 2.4 * c.radius[i]) return true;
  }
  return false;
}

// the share of seen edges along the strand (between a vertex and the same vertex of the next ring) that are creases
function creases(c) {
  const m = createTube({ capacity: 2048 }).build(c), N = m.normal, P = m.position, I = m.index;
  const row = I[2] - I[0];     // vertices in one ring: a face's first and third corners are the same vertex of two rings
  let n = 0, sharp = 0;
  for (let k = 0; k < m.indexCount; k += 3) {
    const a = I[k], b = I[k + 2];
    if (b - a !== row) continue;
    if (hidden(c, P[3 * a], P[3 * a + 1], P[3 * a + 2]) || hidden(c, P[3 * b], P[3 * b + 1], P[3 * b + 2])) continue;
    const cos = N[3 * a] * N[3 * b] + N[3 * a + 1] * N[3 * b + 1] + N[3 * a + 2] * N[3 * b + 2];
    n++; if (Math.acos(Math.max(-1, Math.min(1, cos))) > 0.8) sharp++;
  }
  return sharp / n;
}

for (const [what, make, most] of [['pressed into a heap', heap, 0.06], ['poured as the sample', poured, 0.05]]) {
  test(`cream ${what}: at most ${most * 100}% of its seen surface along a strand is a crease`, () => {
    const got = SEEDS.map(seed => creases(make(seed)));
    assert.ok(got.every(v => v <= most), `creases: ${got.map(v => (v * 100).toFixed(1) + '%').join(' / ')}`);
  });
}
