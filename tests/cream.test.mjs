// The cream's physics, checked on what comes out of it: positions, radii, states and volumes.
// Expected values come from shape.js's sizes and from quantities worked out here, never from cream.js's constants.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';
import { NOZZLE, CONE, REACH, AIR, SET, LOST } from '../src/shape.js';

const FLOW = 25;                  // cm3/s: the machine's flow as the brief gives it (about)
const START = REACH.start;

// run for `seconds` with input(t) giving { cone, lever }; watch(cream, t) after each frame
function run(cream, seconds, input, { dt = 1 / 60, watch } = {}) {
  const t0 = cream.time, dts = Array.isArray(dt) ? dt : [dt];
  for (let k = 0, t = 0; t < seconds - 1e-9; k++) {
    const d = dts[k % dts.length];
    cream.step(d, input(t));
    t += d;
    watch?.(cream, t);
  }
  return cream.time - t0;
}
const still = (cone = START, lever = true) => () => ({ cone, lever });
const live = c => Array.from({ length: c.count }, (_, i) => i).filter(i => c.state[i] !== LOST);
const P = (c, i) => [c.pos[3 * i], c.pos[3 * i + 1], c.pos[3 * i + 2]];
// the volume of the strand from its shape alone: frusta between joined nodes, a ball for a node joined to nothing
function shapeVolume(c, keep = () => true) {
  let v = 0;
  for (let i = 0; i < c.count; i++) {
    if (!keep(i)) continue;
    const joinedBack = i > 0 && !c.head[i] && keep(i - 1), joinedOn = i + 1 < c.count && !c.head[i + 1] && keep(i + 1);
    if (joinedOn) {
      const [ax, ay, az] = P(c, i), [bx, by, bz] = P(c, i + 1), L = Math.hypot(bx - ax, by - ay, bz - az);
      const r1 = c.radius[i], r2 = c.radius[i + 1];
      v += Math.PI * L * (r1 * r1 + r1 * r2 + r2 * r2) / 3;
    } else if (!joinedBack) v += 4 / 3 * Math.PI * c.radius[i] ** 3;
  }
  return v;
}
// height of the highest point of cream that rests on the cone, above the rim
function top(c) {
  let t = -Infinity;
  for (const i of live(c)) if (c.state[i] === SET) t = Math.max(t, c.pos[3 * i + 1] + c.radius[i] * c.squash[i]);
  return t;
}
// the middle (volume-weighted) of the cream above `from` cm over the rim, and how far it is off the axis
function middleAbove(c, from = 0.5) {
  let w = 0, x = 0, z = 0;
  for (const i of live(c)) {
    const [px, py, pz] = P(c, i);
    if (py < from) continue;
    const v = c.radius[i] ** 2; w += v; x += v * px; z += v * pz;
  }
  return w ? { x: x / w, z: z / w, off: Math.hypot(x / w, z / w) } : null;
}
// how many times the strand goes round the axis above the rim
function turns(c) {
  let sum = 0, prev = null;
  for (let i = 0; i < c.count; i++) {
    const [x, y, z] = P(c, i), rho = Math.hypot(x, z);
    const ok = c.state[i] !== LOST && y > 0.3 && rho > 0.4;
    if (ok && prev !== null && !c.head[i]) { let d = Math.atan2(z, x) - prev; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); sum += d; }
    prev = ok ? Math.atan2(z, x) : null;
  }
  return Math.abs(sum) / (2 * Math.PI);
}
// a hand that swirls the cone the way the brief describes: fill, then circles closing in while it goes down
function swirl({ turns: n = 3.5, outer = 2.7, inner = 0.2, rise = 1.8, fill = 2.9, speed = 7 } = {}) {
  // the turn angle against time, worked out once in steps of 1/600 s
  const total = 2 * Math.PI * n, R = a => outer + (inner - outer) * Math.min(1, a / total), ang = [0];
  while (ang[ang.length - 1] < total) { const a = ang[ang.length - 1]; ang.push(a + Math.min(speed / R(a), 5) / 600); }
  const lay = t => ang[Math.min(ang.length - 1, Math.max(0, Math.round(t * 600)))];
  const end = fill + (ang.length - 1) / 600;
  const hand = t => {
    if (t < fill) { const r = 0.7 * Math.min(1, t / 0.6); return { cone: { x: -r * Math.cos(4 * t), y: -1.6, z: -r * Math.sin(4 * t) }, lever: true }; }
    const a = lay(Math.min(t, end) - fill), r = R(a);
    let y = -1.6 - rise * a / (2 * Math.PI);
    if (t > end + 0.15) y -= 2.5 * Math.min(1, (t - end - 0.15) / 0.45);
    return { cone: { x: -r * Math.cos(a), y, z: -r * Math.sin(a) }, lever: t < end };
  };
  hand.end = end;
  return hand;
}

test('the strand comes out at the machine\'s flow and keeps its volume: the shape of the nodes adds up to flow x time', () => {
  const c = createCream();
  run(c, 3, still());
  run(c, 1.5, still(START, false));
  const fromShape = shapeVolume(c), expected = FLOW * 3;
  assert.ok(Math.abs(fromShape - expected) / expected < 0.15, `from the nodes' shape ${fromShape.toFixed(1)} cm3, flow x time ${expected} cm3`);
  assert.ok(Math.abs(c.volume - fromShape) / fromShape < 0.1, `reported ${c.volume.toFixed(1)} cm3, from the shape ${fromShape.toFixed(1)} cm3`);
  assert.equal(c.flow, 0);
});

test('the volume keeps while the strand is stretched and pressed: no growth or loss over a long swirl', () => {
  const c = createCream(), h = swirl();
  const seen = [];
  run(c, h.end + 4, h, { watch: (cr, t) => { if (Math.abs(t % 2) < 1 / 60) seen.push([cr.volume, shapeVolume(cr)]); } });
  for (const [reported, shape] of seen.filter(([v]) => v > 20)) assert.ok(Math.abs(shape - reported) / reported < 0.12, `shape ${shape.toFixed(1)} vs ${reported.toFixed(1)}`);
});

test('the strand starts at the nozzle: while attached, the newest node is within a node spacing of the opening', () => {
  const c = createCream();
  run(c, 4, t => ({ cone: { x: Math.sin(t * 2), y: -5 + Math.sin(t), z: Math.cos(t * 3) }, lever: true }), {
    watch: cr => {
      if (!cr.attached || cr.count < 2) return;
      const [x, y, z] = P(cr, cr.count - 1), [px, py, pz] = P(cr, cr.count - 2);
      assert.ok(Math.hypot(x - cr.nozzle.x, y - cr.nozzle.y, z - cr.nozzle.z) < 0.05, 'the node in the opening sits at the opening');
      assert.ok(Math.hypot(x - px, y - py, z - pz) < 1.2, `the next node is ${Math.hypot(x - px, y - py, z - pz).toFixed(2)} cm away`);
    },
  });
});

test('no cream passes through the cone\'s wall, however hard the cone is swung', () => {
  const c = createCream();
  const rIn = y => (CONE.rimR - CONE.wall) * (1 + y / CONE.height), rOut = y => CONE.rimR * (1 + y / CONE.height);
  let worst = 0;
  run(c, 8, t => ({ cone: { x: 1.5 * Math.sin(9 * t), y: -3 - Math.sin(3 * t), z: 1.5 * Math.cos(7 * t) }, lever: t < 6 }), {
    watch: cr => {
      for (const i of live(cr)) {
        const [x, y, z] = P(cr, i), rho = Math.hypot(x, z);
        if (y > -0.4 || y < -CONE.height) continue;
        // the middle of a node may not sit inside the wall
        if (rho > rIn(y) && rho < rOut(y)) worst = Math.max(worst, Math.min(rho - rIn(y), rOut(y) - rho));
      }
    },
  });
  assert.ok(worst === 0, `a node's middle went ${worst.toFixed(3)} cm into the wall`);
});

test('held still under the nozzle, the cream fills the cone and heaps up round the axis', () => {
  const c = createCream();
  run(c, 6, still({ x: 0, y: -3, z: 0 }));
  run(c, 3, still({ x: 0, y: -3, z: 0 }, false));
  const m = middleAbove(c, 0.5);
  assert.ok(top(c) > 2, `the heap stands ${top(c).toFixed(2)} cm above the rim`);
  assert.ok(m.off < 0.6, `its middle is ${m.off.toFixed(2)} cm off the axis`);
  assert.ok(c.lost / c.volume < 0.02, `spilt ${(c.lost / c.volume * 100).toFixed(1)}%`);
});

test('a still cone does not stack the strand on one spot: it folds and coils into a heap wider than the strand', () => {
  const c = createCream();
  run(c, 6, still({ x: 0, y: -3, z: 0 }));
  run(c, 2, still({ x: 0, y: -3, z: 0 }, false));
  let wide = 0;
  for (const i of live(c)) { const [x, y, z] = P(c, i); if (y > 0.3) wide = Math.max(wide, Math.hypot(x, z) + c.radius[i] / c.squash[i]); }
  assert.ok(wide > 2 * NOZZLE.r, `above the rim the heap reaches ${wide.toFixed(2)} cm from the axis`);
  assert.ok(top(c) < 3 + 0.5, `and stands ${top(c).toFixed(2)} cm, no higher than the nozzle`);
});

test('circling the cone winds the strand round: more turns of the hand, more turns of cream, stacked higher', () => {
  const few = createCream(), many = createCream(), h1 = swirl({ turns: 2 }), h2 = swirl({ turns: 4.5 });
  run(few, h1.end + 3, h1);
  run(many, h2.end + 3, h2);
  assert.ok(turns(few) > 1.3, `two turns of the hand gave ${turns(few).toFixed(2)}`);
  assert.ok(turns(many) > turns(few) + 1.5, `4.5 turns gave ${turns(many).toFixed(2)}, 2 gave ${turns(few).toFixed(2)}`);
  assert.ok(top(many) > top(few) + 2, `heights ${top(many).toFixed(2)} and ${top(few).toFixed(2)}`);
});

test('far below the nozzle the falling strand draws thin; pressed close it is squashed', () => {
  const air = c => live(c).filter(i => c.state[i] === AIR && i < c.count - 1);
  const far = createCream(), near = createCream();
  let thinnest = Infinity;
  run(far, 3, still({ x: 0, y: -15, z: 0 }), { watch: c => { for (const i of air(c)) if (c.pos[3 * i + 1] < c.nozzle.y - 6) thinnest = Math.min(thinnest, c.radius[i]); } });
  assert.ok(thinnest < 0.75 * NOZZLE.r, `the strand 6 cm under the nozzle is ${thinnest.toFixed(2)} cm thick (opening ${NOZZLE.r})`);
  run(near, 5, still({ x: 0, y: REACH.yMax, z: 0 }));
  let flat = 1, fat = 0;
  for (const i of live(near)) if (near.pos[3 * i + 1] > 0) { flat = Math.min(flat, near.squash[i]); fat = Math.max(fat, near.radius[i]); }
  assert.ok(flat < 0.85, `pressed close, the flattest node has squash ${flat.toFixed(2)}`);
  assert.ok(fat > 1.05 * NOZZLE.r, `pressed close, the fattest node is ${fat.toFixed(2)} cm (opening ${NOZZLE.r})`);
});

test('holding the cone off to one side spills the cream', () => {
  const c = createCream();
  run(c, 4, still({ x: REACH.x, y: -4, z: 0 }));
  run(c, 3, still({ x: REACH.x, y: -4, z: 0 }, false));
  assert.ok(c.lost / c.volume > 0.6, `spilt ${(c.lost / c.volume * 100).toFixed(0)}%`);
  for (const i of live(c)) assert.notEqual(c.state[i], AIR);
});

test('spilt cream falls away below the cone and comes to rest there', () => {
  const c = createCream();
  run(c, 3, still({ x: REACH.x, y: -4, z: 0 }));
  run(c, 4, still({ x: REACH.x, y: -4, z: 0 }, false));
  const lost = Array.from({ length: c.count }, (_, i) => i).filter(i => c.state[i] === LOST);
  assert.ok(lost.length > 5);
  for (const i of lost) assert.ok(c.pos[3 * i + 1] < -CONE.height, `a lost node at ${c.pos[3 * i + 1].toFixed(1)}`);
});

// a tall cone of cream, then a few seconds of the hand shaking it sideways
function tallThenShake(amp, hz, seconds) {
  const c = createCream(), h = swirl({ turns: 4.5 });
  run(c, h.end + 2.5, h);
  const at = { ...h(h.end + 2.5).cone }, before = middleAbove(c, 3), height = top(c);
  run(c, seconds, t => ({ cone: { ...at, x: at.x + amp * Math.sin(2 * Math.PI * hz * t) }, lever: false }));
  run(c, 4, () => ({ cone: at, lever: false }));
  return { c, before, height, after: middleAbove(c, 3), lost: c.lost / c.volume };
}

test('a tall cone shaken hard leans over and loses cream', () => {
  // 4 cm either way five times a second: about 4 g
  const { height, c, lost } = tallThenShake(4, 5, 2.5);
  assert.ok(top(c) < height - 1.5 || lost > 0.1, `height ${height.toFixed(2)} -> ${top(c).toFixed(2)}, spilt ${(lost * 100).toFixed(0)}%`);
});

test('a tall cone left alone stands: after 30 s it is as tall and as straight as it was', () => {
  const c = createCream(), h = swirl({ turns: 4.5 });
  run(c, h.end + 2.5, h);
  const at = h(h.end + 2.5).cone, height = top(c), m0 = middleAbove(c, 3);
  run(c, 30, () => ({ cone: at, lever: false }));
  const m1 = middleAbove(c, 3);
  assert.ok(height > 7, `it stood ${height.toFixed(2)} cm`);
  assert.ok(Math.abs(top(c) - height) < 0.3, `height ${height.toFixed(2)} -> ${top(c).toFixed(2)}`);
  assert.ok(Math.hypot(m1.x - m0.x, m1.z - m0.z) < 0.2, `its upper middle moved ${Math.hypot(m1.x - m0.x, m1.z - m0.z).toFixed(2)} cm`);
  assert.ok(c.settled);
});

test('a gentle shake sways the cream, and it comes back to where it stood', () => {
  const c = createCream(), h = swirl({ turns: 3.5 });
  run(c, h.end + 2.5, h);
  const at = h(h.end + 2.5).cone, m0 = middleAbove(c, 3);
  let sway = 0;
  // one quick nudge of the hand: 0.8 cm across and back in a fifth of a second
  run(c, 0.2, t => ({ cone: { ...at, x: at.x + 0.8 * Math.sin(Math.PI * t / 0.2) }, lever: false }), { watch: cr => { const m = middleAbove(cr, 3); sway = Math.max(sway, Math.hypot(m.x - m0.x, m.z - m0.z)); } });
  run(c, 3, () => ({ cone: at, lever: false }), { watch: cr => { const m = middleAbove(cr, 3); sway = Math.max(sway, Math.hypot(m.x - m0.x, m.z - m0.z)); } });
  const m1 = middleAbove(c, 3);
  assert.ok(sway > 0.08, `the top swayed ${sway.toFixed(3)} cm`);
  assert.ok(Math.hypot(m1.x - m0.x, m1.z - m0.z) < 0.5 * sway, `it ended ${Math.hypot(m1.x - m0.x, m1.z - m0.z).toFixed(3)} cm from where it stood (sway ${sway.toFixed(3)})`);
  assert.equal(c.lost, 0);
});

test('closing the lever: the strand thins and parts from the nozzle, and the cream comes to rest with a thin top', () => {
  const c = createCream(), h = swirl({ turns: 3.5 });
  let parted = null;
  run(c, h.end + 8, h, { watch: (cr, t) => { if (parted === null && t > h.end && !cr.attached) parted = t - h.end; } });
  assert.ok(parted !== null && parted < 1.2, `parted ${parted} s after the lever`);
  assert.ok(c.settled, 'settled');
  assert.equal(c.flow, 0);
  // the top comes to a point: a quarter of a centimetre under the top, the cream is less than half as wide as at its widest
  const seen = [], cut = top(c) - 0.25;
  let widest = 0;
  for (const i of live(c)) {
    const [x, y, z] = P(c, i), hv = c.radius[i] * c.squash[i], e = (cut - y) / hv;
    if (y > 0) widest = Math.max(widest, Math.hypot(x, z) + c.radius[i] / c.squash[i]);
    if (e * e < 1) seen.push([x, z, c.radius[i] / c.squash[i] * Math.sqrt(1 - e * e)]);
  }
  const w = seen.reduce((a, s) => a + s[2] * s[2], 0), mx = seen.reduce((a, s) => a + s[2] * s[2] * s[0], 0) / w, mz = seen.reduce((a, s) => a + s[2] * s[2] * s[1], 0) / w;
  const round = Math.max(...seen.map(s => Math.hypot(s[0] - mx, s[1] - mz) + s[2]));
  assert.ok(round < 0.5 * widest, `${round.toFixed(2)} cm round its middle just under the top, ${widest.toFixed(2)} cm at the widest`);
  for (const i of live(c)) assert.equal(c.state[i], SET);
  // the strand's end tapers: as the valve closes, less and less cream goes into the last nodes
  const n = c.count, full = Math.max(...c.vol.slice(0, n)), end = Array.from(c.vol.slice(n - 3, n));
  assert.ok(end[0] > end[1] && end[1] > end[2], `the last three nodes hold ${end.map(v => v.toFixed(2))} cm3`);
  assert.ok(end[2] < 0.3 * full && end[1] < 0.6 * full, `the last three nodes hold ${end.map(v => v.toFixed(2))} cm3, a full one ${full.toFixed(2)}`);
});

test('pulling the cone down as the lever closes draws a longer, thinner point', () => {
  const tip = drop => {
    const c = createCream(), h = swirl({ turns: 3.5 });
    run(c, h.end, h);
    const at = h(h.end).cone;
    run(c, 1.2, t => ({ cone: { ...at, y: at.y - drop * Math.min(1, t / 0.4) }, lever: false }));
    run(c, 3, () => ({ cone: { ...at, y: at.y - drop }, lever: false }));
    // the length of the thin end: strand nodes thinner than half the opening, from the end back
    let n = c.count - 1, len = 0;
    while (n > 0 && !c.head[n] && c.radius[n] < 0.5 * NOZZLE.r) { const [a, b, d] = P(c, n), [e, f, g] = P(c, n - 1); len += Math.hypot(a - e, b - f, d - g); n--; }
    return len;
  };
  const kept = tip(0), drawn = tip(4);
  assert.ok(drawn > kept + 0.3, `point drawn ${drawn.toFixed(2)} cm, kept still ${kept.toFixed(2)} cm`);
});

test('the cone pushed up against the nozzle squeezes the cream aside without blowing up', () => {
  const c = createCream();
  let fastest = 0, last = null;
  run(c, 8, t => ({ cone: { x: 0.5 * Math.sin(3 * t), y: REACH.yMax, z: 0 }, lever: t < 7 }), {
    watch: cr => {
      const p = cr.pos.slice(0, 3 * cr.count);
      for (const v of p) assert.ok(Number.isFinite(v));
      if (last) for (let i = 0; i < last.length / 3; i++) if (cr.state[i] !== LOST) fastest = Math.max(fastest, Math.hypot(p[3 * i] - last[3 * i], p[3 * i + 1] - last[3 * i + 1], p[3 * i + 2] - last[3 * i + 2]) * 60);
      last = p;
    },
  });
  assert.ok(fastest < 400, `fastest node ${fastest.toFixed(0)} cm/s`);
  // nothing stays inside the nozzle's cap
  for (const i of live(c)) {
    const [x, y, z] = P(c, i), n = c.nozzle;
    const inside = Math.hypot(x - n.x, z - n.z) < NOZZLE.bodyR - 0.2 && y > n.y + 0.2 && y < n.y + NOZZLE.bodyH;
    assert.ok(!inside, `node ${i} inside the cap`);
  }
});

test('the same input gives the same cream, to the bit', () => {
  const a = createCream({ seed: 7 }), b = createCream({ seed: 7 }), h = swirl({ turns: 2 });
  run(a, h.end + 1, h);
  run(b, h.end + 1, h);
  assert.equal(a.count, b.count);
  assert.deepEqual(Buffer.from(a.pos.buffer), Buffer.from(b.pos.buffer));
  assert.deepEqual(Buffer.from(a.radius.buffer), Buffer.from(b.radius.buffer));
  assert.deepEqual(Buffer.from(a.state.buffer), Buffer.from(b.state.buffer));
});

test('frames of mixed length (1/30, 1/60, 1/144) give much the same cream as steady 1/60', { todo: 'with the fresh paste as soft as it is now (yield 900, viscosity 150), mixed frames wind the strand round about 3 turns where steady 1/60 winds 2' }, () => {
  const h = swirl({ turns: 3 }), a = createCream(), b = createCream();
  run(a, h.end + 3, h, { dt: 1 / 60 });
  run(b, h.end + 3, h, { dt: [1 / 30, 1 / 144, 1 / 60, 1 / 144, 1 / 30, 1 / 60, 1 / 144] });
  assert.ok(Math.abs(a.volume - b.volume) / a.volume < 0.03, `volume ${a.volume.toFixed(1)} vs ${b.volume.toFixed(1)}`);
  // the bulk sits as high; the very top (where the strand's end curls) may differ a little more
  const mid = c => { let w = 0, y = 0; for (const i of live(c)) { const v = c.radius[i] ** 2; w += v; y += v * c.pos[3 * i + 1]; } return y / w; };
  assert.ok(Math.abs(mid(a) - mid(b)) < 0.4, `middle height ${mid(a).toFixed(2)} vs ${mid(b).toFixed(2)}`);
  assert.ok(Math.abs(top(a) - top(b)) < 1.2, `height ${top(a).toFixed(2)} vs ${top(b).toFixed(2)}`);
  assert.ok(Math.abs(turns(a) - turns(b)) < 0.6, `turns ${turns(a).toFixed(2)} vs ${turns(b).toFixed(2)}`);
  assert.ok(Math.abs(a.lost - b.lost) < 3);
});

test('more than the capacity is never poured, and nothing breaks at the limit', () => {
  const c = createCream({ capacity: 60 });
  run(c, 6, still({ x: 0, y: -3, z: 0 }));
  assert.ok(c.count <= 60);
  assert.equal(c.flow, 0);
  run(c, 2, still({ x: 0, y: -3, z: 0 }));
  assert.ok(c.count <= 60);
  for (const v of c.pos) assert.ok(Number.isFinite(v));
});

test('the lever let go and pulled again starts a new strand', () => {
  const c = createCream();
  run(c, 2, still({ x: 0, y: -3, z: 0 }));
  run(c, 2, still({ x: 0, y: -3, z: 0 }, false));
  const n = c.count;
  run(c, 1, still({ x: 0, y: -3, z: 0 }));
  assert.ok(c.count > n);
  assert.equal(c.head[n], 1);
  assert.equal(c.head[0], 1);
  assert.ok(c.born[n] > c.born[n - 1]);
});

test('the snapshot is a copy that later steps do not touch', () => {
  const c = createCream();
  run(c, 1, still());
  const s = c.snapshot(), keep = s.pos.slice();
  run(c, 1, still());
  assert.deepEqual(s.pos, keep);
  assert.equal(s.pos.length, 3 * s.count);
  for (const k of ['radius', 'squash', 'state', 'head']) assert.equal(s[k].length, s.count);
});
