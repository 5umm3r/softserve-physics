// The cream as a soft body between the physics and the picture: a small bounce when the cone is moved, and the slow
// melting of cream that has stood a while. The physics (and so the score) knows nothing of either: this takes a cream,
// moves a copy of its nodes a few millimetres, and hands the copy to the surface. The same calls give the same picture.
//
// - The bounce: the pile leans back as the cone sets off and swings past as it stops, most at the top and not at all
//   at the rim, and dies out in about half a second. Pushed up or down it is pressed together and springs back, wider
//   as it is lower, so its volume stays.
// - Melting: some seconds after it was laid, cream begins to soften from outside: `wet` (0..1, for each node) rounds its
//   ridges and makes it shine, and the whole pile sits down a little on the cone.
import { SET, LOST } from '../shape.js';

export const BODY = {
  rate: 21,            // rad/s: how fast the pile swings
  damp: 0.3,           // share of critical damping: past the middle once or twice, then still
  gain: 0.3,           // share of the cone's acceleration that sways it (the physics' own sway comes on top)
  most: 0.45,          // cm: the furthest its top sways
  press: 0.0016,       // share of its height it is pressed, per cm of the vertical swing's lag
  full: 8,             // cm: a pile this tall sways in full
  free: 6, ease: 14,   // nodes next to the nozzle that do not sway while the strand hangs from it, and over how many it comes in
  meltFrom: 6, meltOver: 50,    // s after it was laid that cream begins to melt, and how long until it is as soft as it gets here
  sit: 0.06,           // share of its height a melted pile sits down
};

export function createBody(options = {}) {
  const P = { ...BODY, ...options };
  let cone = null, clock = 0;
  const v = [0, 0, 0], at = [0, 0, 0], going = [0, 0, 0];      // the cone's velocity; the swing and its speed
  let view = null, source = null;

  function reset() { cone = null; v.fill(0); at.fill(0); going.fill(0); }

  // the cone's middle now, `dt` seconds after the last call
  function step(dt, c) {
    if (!(dt > 0)) return;
    const now = [c.x, c.y, c.z];
    if (!cone) { cone = now; return; }
    const n = Math.max(1, Math.ceil(dt * 240 - 1e-9)), h = dt / n;
    for (let k = 0; k < 3; k++) {
      const to = (now[k] - cone[k]) / dt, push = -(to - v[k]) / dt * P.gain;
      v[k] = to;
      for (let i = 0; i < n; i++) {
        going[k] += (push - P.rate * P.rate * at[k] - 2 * P.damp * P.rate * going[k]) * h;
        at[k] += going[k] * h;
      }
    }
    cone = now;
    clock += dt;
  }

  // the cream as it is to be drawn: the same object with its nodes moved
  function apply(cream) {
    const cap = cream.radius.length;
    if (!view || view.squash.length !== cap) view = { pos: new Float32Array(3 * cap), squash: new Float32Array(cap), wet: new Float32Array(cap) };
    source = cream;
    const { count, pos, state, squash, born } = cream, time = typeof cream.time === 'number' ? cream.time : 0;
    let top = 0;
    for (let i = 0; i < count; i++) if (state[i] === SET && pos[3 * i + 1] > top) top = pos[3 * i + 1];
    const soft = q => P.most * Math.tanh(at[q] / P.most), tall = Math.min(1, top / P.full);
    const sx = soft(0) * tall, sz = soft(2) * tall, press = Math.max(-0.05, Math.min(0.05, at[1] * P.press * 60)) * tall;
    for (let i = 0; i < count; i++) {
      const a = 3 * i; let x = pos[a], y = pos[a + 1], z = pos[a + 2], q = squash[i], w = 0;
      if (state[i] !== LOST) {
        // cream still hanging from the nozzle is held by it, and so is what it has just laid
        const free = cream.attached ? Math.min(1, Math.max(0, (count - 1 - i - P.free) / P.ease)) : 1;
        w = born ? Math.min(1, Math.max(0, (time - born[i] - P.meltFrom) / P.meltOver)) : 0; w = w * w * (3 - 2 * w);
        if (y > 0 && top > 0.5) {
          const u = Math.min(1, y / top), lean = Math.pow(u, 1.6) * free, k = press * free * Math.min(1, u * 3), m = P.sit * w * free;
          x = x * (1 - k * 0.5 + m * 0.5) + sx * lean; z = z * (1 - k * 0.5 + m * 0.5) + sz * lean;
          y *= 1 + k - m;
          q *= 1 + k * 0.5 - m;
        }
      }
      view.pos[a] = x; view.pos[a + 1] = y; view.pos[a + 2] = z; view.squash[i] = Math.min(1, q); view.wet[i] = w;
    }
    return shown;
  }

  const shown = {
    get count() { return source.count; }, get pos() { return view.pos; }, get squash() { return view.squash; }, get wet() { return view.wet; },
    get radius() { return source.radius; }, get state() { return source.state; }, get head() { return source.head; },
    get attached() { return source.attached; }, get nozzle() { return source.nozzle; }, get time() { return source.time; },
  };
  return { step, apply, reset, get sway() { return at.slice(); } };
}
