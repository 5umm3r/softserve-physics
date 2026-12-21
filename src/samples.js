// The cones to copy, how a good hand pours each one, and the cream that pour gives.
// A pour: hold the rim close under the nozzle and let the cream fill the cone, swing out until the strand rides on the
// rim, then circle in while lowering the cone by one strand's height each turn, close the lever and pull the cone
// away so the strand draws out into a point.
// The ids are not names to show: a page that shows the samples names them itself.
import { createCream } from './cream.js';

export const SAMPLES = [
  { id: 'small',   turns: 3,   outer: 2.5, inner: 0.3, rise: 2.0 },
  { id: 'regular', turns: 4,   outer: 2.7, inner: 0.2, rise: 1.9 },
  { id: 'large',   turns: 5,   outer: 2.75, inner: 0.1, rise: 1.5 },
];

const FILL = { gap: 1.6, seconds: 2.9, swirl: 0.7, omega: 4 };   // the cone held close while its inside fills
const LAY = { speed: 7, omega: 5, gap: 1.6, out: 0.6 };        // cm/s along the turn; most turn speed; nozzle above the top
const CLOSE = { draw: 0.15, drop: 2.5, pull: 0.45, rest: 6 };    // after the lever: a little more turn, then the pull

const plans = new Map();
// the pour worked out once per sample: the turn angle against time, sampled finely
function plan(sample) {
  let p = plans.get(sample);
  if (p) return p;
  const dt = 1 / 600, ang = [0], total = 2 * Math.PI * sample.turns;
  const R = th => sample.outer + (sample.inner - sample.outer) * Math.min(1, th / total);
  while (ang[ang.length - 1] < total) {
    const th = ang[ang.length - 1];
    ang.push(th + Math.min(LAY.speed / R(th), LAY.omega) * dt);
  }
  const lay = (ang.length - 1) * dt, start = FILL.seconds + LAY.out;
  p = { dt, ang, total, R, start, lay, close: start + lay, end: start + lay + CLOSE.draw + CLOSE.pull + CLOSE.rest };
  plans.set(sample, p);
  return p;
}

// Where a good hand holds the cone (its rim's middle, in the world) at time t, and whether the lever is down.
export function route(sample, t) {
  const p = plan(sample), base = -FILL.gap;
  if (t < FILL.seconds) {
    // a small circle while the inside fills
    const a = FILL.omega * t, r = FILL.swirl * Math.min(1, t / 0.6);
    return { cone: { x: -r * Math.cos(a), y: base, z: -r * Math.sin(a) }, lever: true };
  }
  const a0 = FILL.omega * FILL.seconds;
  if (t < p.start) {
    // swing out to the first turn and drop to its height
    const u = (t - FILL.seconds) / LAY.out, e = u * u * (3 - 2 * u);
    const r = FILL.swirl + (p.R(0) - FILL.swirl) * e, a = a0 + (LAY.speed / p.R(0)) * (t - FILL.seconds);
    return { cone: { x: -r * Math.cos(a), y: base - (LAY.gap - FILL.gap) * e, z: -r * Math.sin(a) }, lever: true };
  }
  const a1 = a0 + (LAY.speed / p.R(0)) * LAY.out;
  const k = Math.min(p.ang.length - 1, (t - p.start) / p.dt), i = Math.floor(k), f = k - i;
  const th = i + 1 < p.ang.length ? p.ang[i] + (p.ang[i + 1] - p.ang[i]) * f : p.total;
  const r = p.R(th), down = sample.rise * th / (2 * Math.PI);
  let y = -LAY.gap - down, a = a1 + th, lever = true;
  if (t >= p.close) {
    // the lever up, a little more of the last turn, then the cone pulled straight down to draw the point
    lever = false;
    const s = t - p.close;
    a += Math.min(LAY.omega, LAY.speed / r) * Math.min(s, CLOSE.draw);
    const u = Math.min(1, Math.max(0, (s - CLOSE.draw) / CLOSE.pull));
    y -= CLOSE.drop * u * u * (3 - 2 * u);
  }
  return { cone: { x: -r * Math.cos(a), y, z: -r * Math.sin(a) }, lever };
}

// The cream a sample's pour gives once it has come to rest (what a game could score a pour against).
export function buildSample(sample, { dt = 1 / 60, most = 30 } = {}) {
  const cream = createCream({ seed: 1 }), p = plan(sample);
  let t = 0;
  while (t < most) {
    const at = route(sample, t);
    cream.step(dt, at);
    t += dt;
    if (t > p.close + CLOSE.draw + CLOSE.pull && cream.settled) break;
  }
  return { snapshot: cream.snapshot(), volume: cream.volume, seconds: t };
}

export const pourSeconds = sample => plan(sample).close;
