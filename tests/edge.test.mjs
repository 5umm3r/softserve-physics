// Cream laid out past the rim. Nothing under it holds it up there but the rim's edge and the welds to the turns that
// stand on the rim, and those do not hold a heap whose weight is out past the edge: what is piled outside the rim
// falls off, and a strand laid over the rim does not stay hanging down the outside of the cone. Each check holds for
// three seeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';
import { SAMPLES, route, pourSeconds } from '../src/samples.js';
import { CONE, SET } from '../src/shape.js';

const DT = 1 / 60, SEEDS = [1, 2, 3], AFTER = 5;
// a strand laid down the outside slides off slowly, drawn out by its own weight: with some seeds it is still sliding
// 5 s after the pour (seed 2 at drift 9 once welds that crept open part, and grips stay on the cone), and gone by 9 s
const SLIDE = 10;
const rho = (c, i) => Math.hypot(c.pos[3 * i], c.pos[3 * i + 2]);
// the outside of the cone's wall at height y (y <= 0, from the rim down)
const wallAt = y => CONE.rimR * (1 + Math.max(y, -CONE.height) / CONE.height);

// the cone held so that the nozzle stands right over its rim (as tools/look.html?view=edge pours it), lowered as the
// heap grows, for 6 s; then held where it ended
const edge = t => ({ cone: { x: -2.9, y: -2.2 - Math.min(t, 6) * 0.9, z: 0.4 }, lever: t < 6 });

// what the cone still holds out past the rim's circle, and what hangs down the outside of the cone 3 cm or more below
// the rim (cm3)
function outside(c) {
  let held = 0, hang = 0;
  for (let i = 0; i < c.count; i++) {
    if (c.state[i] !== SET) continue;
    const y = c.pos[3 * i + 1];
    if (rho(c, i) > CONE.rimR) held += c.vol[i];
    if (y < -3 && rho(c, i) > wallAt(y) - 0.3) hang += c.vol[i];
  }
  return { held, hang };
}

test(`piled over the rim's edge: ${AFTER} s after the pour, half or more of the cream laid out past the rim has fallen, and none hangs down the outside`, () => {
  for (const seed of SEEDS) {
    const c = createCream({ seed });
    let t = 0;
    for (; t < 6; t += DT) c.step(DT, edge(t));
    // all of what has fallen went out past the rim first
    const laid = outside(c).held + c.lost;
    assert.ok(laid > 0.3 * c.volume, `seed ${seed}: only ${(100 * laid / c.volume).toFixed(0)}% was laid out past the rim`);
    for (; t < 6 + AFTER; t += DT) c.step(DT, edge(t));
    const o = outside(c), fell = c.lost / (c.lost + o.held);
    assert.ok(fell >= 0.5, `seed ${seed}: ${(100 * fell).toFixed(0)}% fell, ${o.held.toFixed(0)} cm3 still held out past the rim`);
    assert.ok(o.hang < 1, `seed ${seed}: ${o.hang.toFixed(1)} cm3 hangs down the outside`);
  }
});

// the small sample's route, with the pour moved out past the rim over its second half: the strand is laid over the
// rim and down the outside
test(`poured out over the rim: ${SLIDE} s after the pour, under 1 cm3 hangs down the outside of the cone 3 cm below the rim`, () => {
  const s = SAMPLES.find(x => x.id === 'small'), close = pourSeconds(s);
  for (const drift of [9, 10]) for (const seed of SEEDS) {
    const c = createCream({ seed });
    for (let t = 0; t < close + SLIDE; t += DT) {
      const at = route(s, Math.min(t, close + 1)), f = Math.min(1, Math.max(0, (t - close / 2) / (close / 2)));
      c.step(DT, { cone: { ...at.cone, x: at.cone.x - drift * f }, lever: t < close + 1 ? at.lever : false });
    }
    const { hang } = outside(c);
    assert.ok(hang < 1, `drift ${drift} seed ${seed}: ${hang.toFixed(1)} cm3 hangs down the outside`);
  }
});

// A loop of strand laid over the rim does not stay draped down the outside of the wafer, held there by the cream inside
// (on the result it stood out of the cone as if through the wafer): once the cream has come to rest, what lies on the
// outside half a centimetre or more below the rim has fallen off. Poured by the careless hand (every sample, eight seeds), by a hand that never moves
// the cone, and by one that shakes it at the end, as tests/players.mjs plays them.
test('no cream stays draped down the outside of the cone: none lies on the outside half a centimetre or more below the rim', async () => {
  const { hand, PLAYERS } = await import('./players.mjs');
  const runs = [];
  for (const s of SAMPLES) for (let seed = 1; seed <= 8; seed++) runs.push(['careless', s, seed]);
  const large = SAMPLES.find(x => x.id === 'large');
  for (const seed of [3, 4]) runs.push(['never moves', large, seed]);
  for (const seed of [1, 7]) runs.push(['steady, then shakes', large, seed]);
  for (const [who, s, seed] of runs) {
    const h = hand(s, PLAYERS[who], seed), c = createCream({ seed });
    // (as a game round might end: done a second after the pour, the cone held where it is and the cream left to come
    // to rest)
    let t = 0, at;
    for (; t < pourSeconds(s) + 1; t += DT) c.step(DT, at = h(t));
    const held = { cone: { ...at.cone }, lever: false };
    for (let u = 0; !c.settled && u < 20; u += DT) c.step(DT, held);
    assert.ok(c.settled, `${who} ${s.id} seed ${seed}: not at rest`);
    const draped = [];
    for (let i = 0; i < c.count; i++) {
      if (c.state[i] !== SET) continue;
      const y = c.pos[3 * i + 1];
      if (y < -0.5 && rho(c, i) > wallAt(y) - CONE.wall / 2) draped.push(`${i} at ${y.toFixed(1)} cm`);
    }
    assert.equal(draped.length, 0, `${who} ${s.id} seed ${seed}: ${draped.length} nodes on the outside (${draped.slice(0, 4).join(', ')})`);
  }
});
