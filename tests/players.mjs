// Players who are not people. Each follows the good hand's pour (samples.js route) as well as it can: a steady
// hand wanders a little and keeps time, a careless one wanders far, rushes or dawdles and lets go of the lever at
// the wrong moment. Others do nothing, or never move the cone, or shake it. The wandering is a sum of slow waves
// with phases drawn from the seed, so a pour is the same every time it is played with the same seed.
import { createCream } from '../src/cream.js';
import { route, pourSeconds } from '../src/samples.js';
import { REACH } from '../src/shape.js';

// wander: cm the hand drifts from the route; pace: how much faster or slower than the route (either way);
// late: s the lever is let go early or late (either way); still: never moves the cone; idle: never pulls the lever;
// shake: cm of a hard sideways shake (4 times a second) for the last seconds before letting the cream rest
export const PLAYERS = {
  'steady hand': { wander: 0.12, pace: 0.04, late: 0.15 },
  'fair hand': { wander: 0.35, pace: 0.1, late: 0.4 },
  'careless': { wander: 1.2, pace: 0.35, late: 1.6 },
  'never moves': { still: true },
  'never pours': { idle: true },
  'steady, then shakes': { wander: 0.12, pace: 0.04, late: 0.15, shake: 1.6 },
};

function rng(seed) {
  let n = (seed * 7919) % 2147483647 || 1;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

// the hand: where the cone is at time t, and the lever
export function hand(sample, how, seed) {
  const rnd = rng(seed), waves = [];
  for (let k = 0; k < 9; k++) waves.push({ f: 0.2 + 1.3 * rnd(), p: 2 * Math.PI * rnd(), axis: k % 3 });
  const pace = 1 + (how.pace ?? 0) * (2 * rnd() - 1), late = (how.late ?? 0) * (2 * rnd() - 1);
  const close = pourSeconds(sample), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  return t => {
    if (how.idle) return { cone: { ...REACH.start }, lever: false };
    if (how.still) return { cone: { ...REACH.start }, lever: t < close };
    const tau = t * pace, at = route(sample, tau), c = { ...at.cone };
    const w = [0, 0, 0];
    for (const v of waves) w[v.axis] += Math.sin(2 * Math.PI * v.f * t + v.p) / 1.7;
    c.x += (how.wander ?? 0) * w[0]; c.y += (how.wander ?? 0) * w[1] * 0.6; c.z += (how.wander ?? 0) * w[2];
    const lever = tau < close + late * pace;
    if (how.shake && tau > close + 1.2 && tau < close + 3.2) c.x += how.shake * Math.sin(2 * Math.PI * 4 * t);
    return { cone: { x: clamp(c.x, -REACH.x, REACH.x), y: clamp(c.y, REACH.yMin, REACH.yMax), z: clamp(c.z, -REACH.z, REACH.z) }, lever };
  };
}

// a whole pour, played until the cream rests (or for at most `most` seconds)
export function pour(sample, how, seed, { dt = 1 / 60, most = 30 } = {}) {
  const cream = createCream({ seed }), h = hand(sample, how, seed);
  const end = pourSeconds(sample) + 3.5;
  for (let t = 0; t < most; t += dt) {
    cream.step(dt, h(t));
    if (t > end && cream.settled) break;
  }
  return cream;
}

export const middle = (list, at = 0.5) => [...list].sort((a, b) => a - b)[Math.floor(list.length * at)];
