// The physics was made faster without changing what it works out: src/cream.js against the plain version it came from
// (tests/reference/cream.mjs), poured side by side and compared to the bit. No hashes are written down here, as engines
// round Math.hypot, Math.exp and powers differently: both versions run in the engine at hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';
import { createCream as createPlain } from './reference/cream.mjs';
import { SAMPLES, route } from '../src/samples.js';
import { PLAYERS, hand } from './players.mjs';

const DT = 1 / 60;
const bytes = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);

function assertSame(a, b, when) {
  const p = a.snapshot(), q = b.snapshot();
  assert.equal(p.count, q.count, `${when}: count`);
  for (const k of ['pos', 'radius', 'squash', 'state', 'head', 'vol']) assert.ok(bytes(p[k]).equals(bytes(q[k])), `${when}: ${k} differs`);
  for (const k of ['time', 'flow', 'attached', 'volume', 'lost', 'settled', 'fatigue']) assert.ok(Object.is(a[k], b[k]), `${when}: ${k} is ${a[k]}, was ${b[k]}`);
  // the bonds, the grips, the damage and the speeds, in doubles
  assert.deepEqual(a.debug(), b.debug(), `${when}: debug()`);
}

function sideBySide(options, at, seconds, make = createCream, plain = createPlain) {
  const a = make(options), b = plain(options);
  for (let f = 0; f < seconds * 60; f++) {
    const input = at(f * DT);
    a.step(DT, input); b.step(DT, input);
    if (f % 6 === 0) assertSame(a, b, `frame ${f}`);
  }
  assertSame(a, b, 'at the end');
  return a;
}

// the cone thrown from place to place several times a second, often up against the nozzle
const thrown = t => {
  const k = Math.floor(t * 6), u = n => { const s = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s); };
  return { cone: { x: 5 * (u(1) - 0.5), y: -0.2 - 5 * u(2), z: 5 * (u(3) - 0.5) }, lever: u(4) < 0.75 };
};

for (const sample of [SAMPLES[0], SAMPLES[2]]) test(`the ${sample.id} sample, poured and left to rest, is the same to the bit`, () => {
  const c = sideBySide({ seed: 7 }, t => route(sample, t), 14);
  assert.ok(c.count > 100, 'cream was poured');
});

test('a careless pour, and one shaken hard after it, are the same to the bit', () => {
  for (const [who, seed] of [['careless', 3], ['steady, then shakes', 5]]) sideBySide({ seed }, hand(SAMPLES[1], PLAYERS[who], seed), 14);
});

test('thrown about under the nozzle, cream is torn and lost, the same to the bit', () => {
  const c = sideBySide({ seed: 2 }, thrown, 10);
  assert.ok(c.lost > 0, 'some was lost');
});

// each away from the defaults in a way one of the shortcuts leans on: limits of zero and below, no welds, turns that
// reach far, soft paste that thickens as it is pressed, few long substeps, a strand that runs out
const ODD = {
  'limits of nothing': { gripTear: 0, weldGap: 0, threadLength: 0, threadDrop: 0, fatigueStress: 0, looseDown: 0, looseStrand: 0 },
  'grips that never hold': { gripTear: -1 },
  'welds that part as they are made': { weldGap: -1.5 },
  'no welds': { bondsPerNode: 0 },
  'soft paste, far-reaching turns': { modulus: 1e4, contact: 2, pressMin: 0.05, yieldFresh: 50 },
  'one substep, heavy': { substeps: 1, gravity: 3000, maxSpeed: 2000 },
  'runs out': { capacity: 40 },
  'explicit creep, worn fast': { viscousThread: 0, fatigue: 0.5, leanOnset: 0, leanMass: 0 },
};
for (const [name, options] of Object.entries(ODD)) test(`with odd settings (${name}) it is the same to the bit`, () => {
  sideBySide({ seed: 1, ...options }, thrown, 3);
  sideBySide({ seed: 1, ...options }, t => route(SAMPLES[0], t * 2), 5);
});

test('a cone at a place that is no number spoils both alike', () => {
  for (const bad of [NaN, Infinity]) sideBySide({ seed: 1 }, t => (t < 2 ? route(SAMPLES[0], t) : { cone: { x: bad, y: -4, z: 0 }, lever: true }), 2.5);
});

test('creams stepped in turn do not touch each other', () => {
  const alone = [1, 2].map(seed => createCream({ seed })), turns = [1, 2].map(seed => createCream({ seed }));
  const at = [t => route(SAMPLES[2], t), thrown];
  for (const k of [0, 1]) for (let f = 0; f < 360; f++) alone[k].step(DT, at[k](f * DT));
  for (let f = 0; f < 360; f++) for (const k of [0, 1]) turns[k].step(DT, at[k](f * DT));
  for (const k of [0, 1]) assertSame(turns[k], alone[k], `cream ${k}`);
});

// where the engine's Math.hypot is not the one written out in src/cream.js (as in Safari), the module has to keep the
// engine's: loaded again with a plainer Math.hypot in place, so that branch is run here too
test('in an engine that rounds Math.hypot otherwise, it is the same to the bit', async () => {
  const own = Math.hypot;
  Math.hypot = (...v) => Math.sqrt(v.reduce((s, c) => s + c * c, 0));
  try {
    const { createCream: make } = await import(new URL('../src/cream.js?other-hypot', import.meta.url).href);
    sideBySide({ seed: 1 }, t => route(SAMPLES[0], t), 5, make);
    sideBySide({ seed: 1 }, thrown, 3, make);
  } finally { Math.hypot = own; }
});
