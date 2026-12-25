// The cream as it was before it was made faster (src/cream.js at 0522f0b), kept word for word apart from this note and
// the path of the import: tests/same.test.mjs checks that src/cream.js still gives the same cream to the bit.
// It is not part of the package and is not to be made faster or tidied. A change that is meant to alter how the cream
// behaves has to be made here as well (or this file and that test retired).
// The cream: the strand that leaves the nozzle, modelled as a chain of nodes along its middle line and solved with
// position-based dynamics (XPBD) in fixed small steps, so the same input always gives the same cream to the bit.
// Everything is worked out in the cone's own frame (origin = middle of the rim): the cone never moves there, so a
// heap at rest stays at rest; when the cone is pushed about, its acceleration acts on every node as an inertial force
// and it is the nozzle that moves. No DOM, no renderer, no clock, no Math.random: Node can run it as it is.
//
// What is modelled:
// - The machine pushes a volume flow; each node carries a fixed volume of cream and the strand's radius at a node is
//   whatever that volume gives over the node's share of the strand's length (stretched: thin; pressed: thick).
// - Soft serve is a Bingham-like paste: below a yield stress it is a soft elastic solid, above it it flows with a
//   plastic viscosity. Every link of the strand, every bond between touching turns and every grip on the cone is such
//   an element: an elastic spring whose rest length creeps while the stress in it exceeds the yield stress, and which
//   tears once it has crept too far.
// - Turns that touch stick to each other (a bond is made), and cream that touches the cone inside or on top of the
//   rim sticks to it; on the outside of the cone it only rubs.
// - Cream that bears weight flattens a little (squash), plastically.
// - A stack laid lopsided gives way at its foot: where the cream above a level band leans far out past the band's
//   spread, or the cream above the rim hangs out past the rim's edge, the welds in that band yield, and the stack over
//   it tips on its own weight. Strand hanging out over the rim draws out under its own weight and parts.
// - Cream that is no longer held by the cone, through bonds and grips, and has fallen outside it is lost.
import { NOZZLE, CONE, AIR, SET, LOST } from '../../src/shape.js';

export const CREAM = {
  spacing: 0.3,          // cm of strand between nodes as it leaves the opening
  flow: 25,              // cm3/s at full flow
  rise: 0.15,            // s for the valve to open or close fully
  density: 0.7,          // g/cm3: soft serve is about a third air
  gravity: 981,          // cm/s2
  modulus: 1.099e6,      // dyn/cm2: how stiff the paste is below its yield stress (stiff, so it gives back little: about
                         // half a percent of strain before it yields; softer, it sprang back like a pudding)
  yieldFresh: 900,       // dyn/cm2: yield stress of cream just out of the nozzle (sheared there, its structure broken;
                         // low, so it lies into the turn under it as it lands)
  yieldStress: 6026,     // dyn/cm2: ... and once it has rested and set again (soft serve is thixotropic; higher, it set
                         // hard as clay)
  setting: 1.5,          // s for the structure to come back (time constant): it settles in a while after it lands
  viscosityFresh: 150,   // dyn s/cm2: plastic viscosity once yielded, just out of the nozzle ...
  viscosity: 644,        // ... and once set again (1026 before viscousThread was 1: with the creep stepped implicitly,
                         // 644 gives set paste the same share of its strain past yield back each substep as 1026 did,
                         // so set cream moves as it was tuned to; only fresh paste carries more viscous stress)
  linkTension: 1500,     // dyn/cm2: the strand's yield stress pulled along its length where it hangs out over the rim
                         // (set paste draws out and necks under its own weight at well under the stress it bears
                         // pressed or sheared; inside the cone, the turns under it bear that weight instead)
  bend: 0.4,              // stiffness against bending, as a share of a solid rod's (E I)
  viscousThread: 1,       // 0..1: how far the paste past yield carries its viscous stress (3 mu times the rate it is
                          // strained at), as a viscous thread does (Bergou et al., Discrete Viscous Threads, 2010).
                          // 0: the creep stepped explicitly, where fresh paste past yield gave all of it up each
                          // substep (bent and drew out at once, like wet sand); 1: the thread's, where fresh paste
                          // bends and draws out as fast as its viscosity lets it, and its strand swings and trails
  bondArea: 0.3,         // cm2 of contact patch one bond between two touching turns stands for
  bondsPerNode: 4,       // bonds a node may own (to nodes laid after it)
  weldViscosity: 1,      // the weld's plastic viscosity as a share of the paste's
  weldYield: 9000,       // dyn/cm2: yield stress of that weld once set
  weldFresh: 900,        // dyn/cm2: ... and when just laid (as fresh paste: yieldFresh), the outside of the strand
  bondModulus: 5e4,      // dyn/cm2: how stiff the weld between two turns is (softer than the paste: the turns only touch);
                         // stiffer than it was (at 1.5e4 the turns stretched 60% apart and sprang back like a pudding),
                         // but at 1e5 or more the cream, carried about, slid out of the cone in one piece
  snap: 20000,           // dyn/cm2: a bond stressed this far (well past yield, so pulled fast) snaps at once
  // fatigue of the weld: worked back and forth hard, the weld between two turns breaks down a little each time
  // (its structure is torn and, in cream that has set, does not knit again); the damage d goes from 0 to 1
  fatigue: 0.0063,       // d gained per quarter swing (stress travelled over the swing's size), once the swing is twice fatigueStress
  fatigueStress: 150,    // dyn/cm2: a weld swung by less than this about where it has been lately is worked as long as you like
  fatigueRamp: 1,        // a swing this share past fatigueStress counts in full (less: in part)
  fatigueShape: 3,       // how the weld gives with d: its loss of strength goes as d to this power (above 1: little, then all at once)
  fatigueMemory: 0.5,    // s: how long "lately" is (the weld's strain averaged over this, to tell a swing from a steady load)
  // only the weld is worn away: turns still press on each other and rub with the same friction, so a stack whose welds
  // have gone stands on its weight and friction, and slides only when shaken harder than friction holds
  fatigueStiff: 0.02,    // the weld's stiffness at d = 1, as a share of the sound weld's
  fatigueYield: 0.02,    // ... and its yield stress (and the stress it snaps at)
  fatigueLink: 0.25,     // the strand's yield stress where it is worn through, as a share of sound cream's (it still
                         // parts only where it is drawn out thinner than cutRadius)
  fatigueNeck: 0.6,      // ... and it parts at a neck this share fatter than sound cream would (it tears before it draws out far)
  // the foot of a lopsided stack gives way: in each level band of the cream, the centre of mass of all the cream above
  // is compared with the band's own middle; once it lies far out past the band's spread (e/a, a the band's rms radius),
  // the band yields: the welds of the cream in it give, and the stack over it tips on its weight
  leanBand: 2,           // cm: how tall a band is (bands start every cm up from just under the rim)
  leanShare: 0.25,       // only bands with at least this share of the cream above them count (the tip has too little to judge)
  leanMass: 20,          // cm3: ... and at least this much (a first turn or two is not yet a stack)
  leanFrom: -1,          // cm: the lowest band starts here (lower down, the cone's wall holds the cream up from the side)
  leanMemory: 0.5,       // s: how long the lean is averaged over (a push of the nozzle for a moment does not tip a stack)
  leanOnset: 1.7,        // e/a at which a band starts to yield ...
  leanSpan: 0.2,         // ... and how much more it must lean to yield in full
  // the band at the rim yields too once the cream above it hangs out past the rim's circle: the moment of its weight
  // about the rim's edge, over the cream of the band that lies inside the rim times the rim's radius
  hangOnset: 0.22,       // that ratio at which the band starts to yield ...
  hangSpan: 0.08,        // ... and how much more it must be to yield in full
  hangTop: -1,           // cm: only bands that start this high or lower (higher up, cream stands on cream, not on the rim)
  leanRate: 1,           // 1/s: how fast a band that leans that far gives way (and it does not knit again)
  leanWeld: 0.98,        // the share of its weld's strength a node in a band yielded in full loses
  // cream laid out over nothing (no turn or cone under it, only a turn beside it to hold on to) sags onto what is
  // under it: its welds and its stiffness against bending give at the stress of fresh paste, until it rests again
  looseDown: 0.5,        // a turn under it bears it once the line to that turn points at least this much down (its y)
  looseStrand: 0.7,      // ... and the strand under it, once it runs down at least this steeply (a point standing up)
  looseRate: 4,          // 1/s: how fast a node left over nothing gives way (and firms again once it rests)
  looseWait: 0.15,       // s: ... once nothing has borne it for this long (shaken, turns part and meet again at once)
  slump: 5,              // cm/s: how fast cream left out over nothing is brought down once the pour is over (substep)
  slumpTime: 6,          // s: ... for this long after the pour (the strand last left the nozzle): then it has set
  looseTime: 3,          // s: only cream this young (since it left the nozzle) gives way so: older paste has set where
                         // it lies, and a bump that parts two turns for a moment does not soften it again
  bondTear: 0.6,         // a bond tears once it has crept this share of its length
  weldGap: 0.1,          // cm: ... or once it has crept open this much further than the two turns lay when welded
  gripArea: 0.2,         // cm2 of contact patch a grip on the cone stands for
  gripTop: 0.3,          // on the rim's rounded top, cream takes hold where the rim faces up at least this much (its normal's y)
  gripTear: 0.45,        // cm a grip may be dragged before it lets go
  friction: 0.3,
  viscous: 0.005,        // share of the relative motion of two touching nodes the paste takes away each substep
  contact: 0.95,         // turns touch at this share of the sum of their radii
  firm: 10000,           // dyn/cm2: the pressure under which a contact patch flattens further (the outside of the strand
                         // is softer than its core: turns sink into each other a little)
  settleDamp: 4.4,       // 1/s: losses in cream that rests on something (it does not wobble on once shaken; at 1.2 the
                         // top, moved, still swayed 3 s later)
  airDamp: 0.05,         // 1/s: air
  flatten: 0.04,         // squash lost per cm of cream standing on a node
  flatMin: 0.75,
  pressMin: 0.75,        // the flattest the nozzle's face can press a strand
  flatRate: 2,           // 1/s: how fast a loaded node flattens to what its load asks
  lostSpan: 2,           // cm: a link of cream that fell off parts once pulled out this long
  threadLength: 1,       // cm: a strand hanging out past the rim, drawn out this long between two nodes once the pour
                         // is over, has drawn to a thread there however much cream the nodes carry, and parts
  threadDrop: 2.5,       // cm: ... and a bead or two hung on a thread this long drops off it
  cutRadius: 0.22,       // cm: a strand necked thinner than this parts
  pinch: 0.1,            // share of the strand's section the closed valve leaves joined to the nozzle
  hold: 0.6,             // s after the flow stops before the strand lets go of the nozzle by itself
  floor: -30,            // cm below the rim where lost cream comes to rest
  step: 1 / 240,         // s per fixed step
  substeps: 4,
  maxSpeed: 250,         // cm/s: cap on any node's speed (and on the cone's), so nothing can blow up
  capacity: 1200,
};

const COLS = 32, COLW = 0.4;      // columns over the cone, for the weight standing on each node

export function createCream(options = {}) {
  const P = { ...CREAM, ...options };
  const cap = P.capacity, B = P.bondsPerNode;
  const area = Math.PI * NOZZLE.r * NOZZLE.r, uMax = P.flow / area, V0 = area * P.spacing;
  const g = P.gravity, H = P.step, S = P.substeps, h = H / S, h2 = h * h;
  const E = P.modulus, Eb = P.bondModulus, mu3 = 3 * P.viscosity, epsY = P.yieldStress / E;
  const Rin = CONE.rimR - CONE.wall, Rmid = CONE.rimR - CONE.wall / 2, halfWall = CONE.wall / 2;
  // the wall seen in (distance from the axis, height): a thick segment from the rim down to the tip
  const wA = [Rmid, -halfWall], wB = [0, -CONE.height];
  const wdx = wB[0] - wA[0], wdy = wB[1] - wA[1], wlen2 = wdx * wdx + wdy * wdy;
  const outR = -wdy / Math.sqrt(wlen2), outY = wdx / Math.sqrt(wlen2);   // the wall's outward normal (out and down)
  let rng = ((options.seed ?? 1) >>> 0) || 1;
  const rand = () => { rng = (rng + 0x6D2B79F5) >>> 0; let t = rng; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // node state (inner, in doubles)
  const x = new Float64Array(3 * cap), q = new Float64Array(3 * cap);
  const x0 = new Float64Array(3 * cap);   // positions at the start of the fixed step (how fast the cream moves over it)
  const vol = new Float64Array(cap), inv = new Float64Array(cap);
  const link = new Uint8Array(cap), l0 = new Float64Array(cap);       // link i joins i and i+1
  const kap = new Float64Array(3 * cap);   // rest bend at i: x[i-1] - 2 x[i] + x[i+1] when unstressed (0 = straight)
  const sq = new Float64Array(cap).fill(1), rad = new Float64Array(cap);
  const st = new Uint8Array(cap), side = new Int8Array(cap);
  const grip = new Uint8Array(cap), gp = new Float64Array(3 * cap);
  const colTop = new Float64Array(COLS * COLS), arc = new Float64Array(cap), sid = new Int32Array(cap);
  const resting = new Uint8Array(cap);
  // bonds: owned by the earlier node, to a later one
  // a bond keeps the offset from one node to the other (the cone never turns, so its frame will do), and that rest offset
  // creeps when the bond is strained past yield: it resists being pulled apart and being sheared alike
  const bTo = new Int32Array(cap * B).fill(-1), bR = new Float64Array(3 * cap * B), bLen = new Float64Array(cap * B), bFlow = new Float64Array(cap * B);
  // fatigue of each bond, its elastic offset at the last substep, and that offset averaged over the last while
  const dmg = new Float64Array(cap * B), bE = new Float64Array(3 * cap * B), bM = new Float64Array(3 * cap * B);
  const worn = new Float64Array(cap);      // the most a node's welds have tired: its structure there is that far broken down
  const deg = new Uint8Array(cap);
  // the lean of each level band (its e/a, averaged over leanMemory), and how far each node's band has given way
  const NBAND = 40, BAND0 = -3, bM0 = new Float64Array(NBAND + 2), bX = new Float64Array(NBAND + 2), bZ = new Float64Array(NBAND + 2),
    bQ = new Float64Array(NBAND + 2), lean = new Float64Array(NBAND), hang = new Float64Array(NBAND), bIn = new Float64Array(NBAND + 2),
    leanOn = new Float64Array(NBAND);
  const give = new Float64Array(cap);
  // how far each node has given way for lying out over nothing (0..1), and what bears it this step (bits: a turn it
  // touches, a turn it is welded to, the cone or the pour, the strand running down under it; 0: nothing)
  const loose = new Float64Array(cap), looseFor = new Float64Array(cap), borne = new Uint8Array(cap);
  // contact candidates, rebuilt each fixed step
  let cI = new Int32Array(4096), cJ = new Int32Array(4096), cTouch = new Uint8Array(4096), nc = 0;
  // the hash grid
  const HS = 4096, cellStart = new Int32Array(HS + 1), cellOf = new Int32Array(cap), sorted = new Int32Array(cap), fill = new Int32Array(HS);
  const parent = new Int32Array(cap), held = new Uint8Array(cap), drop = new Uint8Array(cap);

  // what a renderer (and a scorer) reads
  const out = {
    pos: new Float32Array(3 * cap), radius: new Float32Array(cap), squash: new Float32Array(cap).fill(1),
    state: new Uint8Array(cap), head: new Uint8Array(cap), born: new Float32Array(cap), vol: new Float32Array(cap),
  };

  const MARGIN = 0.3, xb = new Float64Array(3 * cap);
  let dirty = true;
  let count = 0, time = 0, flow = 0, lever = false, pin = -1, ext = 0, stopped = 0;
  let volume = 0, lost = 0, acc = 0, still = 0, settled = false, poured = 0;
  let cone = null, coneV = [0, 0, 0];                 // cone at the end of the last fixed step and its velocity
  let frameFrom = null, frameTo = null, frameT0 = 0, frameT1 = 0;
  const nozzle = { x: 0, y: 0, z: 0 };

  const radiusOf = i => rad[i];
  // the cream at the opening: while it flows the strand is whole there; as the valve closes it is pinched to a thread
  const pinVol = () => V0 * flow + P.pinch * V0 * (1 - flow);
  function massFloor(i) { const v = Math.max(vol[i], 0.15 * V0); return v * P.density; }
  function setMass(i) { inv[i] = i === pin ? 0 : 1 / massFloor(i); }

  // the radius of the strand at each node, from its volume and its share of the strand's (current) length
  function radii() {
    for (let i = 0; i < count; i++) {
      let len = 0, n = 0;
      if (i > 0 && link[i - 1]) { len += linkLen(i - 1); n++; }
      if (link[i]) { len += linkLen(i); n++; }
      const v = i === pin ? pinVol() : vol[i];
      let r;
      if (n === 0) r = Math.cbrt(3 * v / (4 * Math.PI));
      else r = Math.sqrt(v / (Math.PI * (len / n)));
      rad[i] = r;
    }
  }
  // the link's rest length: what the strand has been drawn out or pushed together to (the small elastic part left out)
  function linkLen(i) { return l0[i]; }
  // how many nodes the strand runs on from node k (dir -1: back, +1: on), counted up to 4
  const piece = (k, dir) => { let n = 1; while (n < 4 && (dir < 0 ? k > 0 && link[k - 1] : link[k])) { k += dir; n++; } return n; };
  // the paste's viscosity between two nodes that touch: part of their relative motion this substep is taken away
  function viscous(i, j, beta) {
    const a = 3 * i, b = 3 * j, wi = inv[i], wj = inv[j], w = wi + wj;
    if (w === 0) return;
    const f = beta / w;
    const rx = (x[a] - q[a]) - (x[b] - q[b]), ry = (x[a + 1] - q[a + 1]) - (x[b + 1] - q[b + 1]), rz = (x[a + 2] - q[a + 2]) - (x[b + 2] - q[b + 2]);
    x[a] -= wi * f * rx; x[a + 1] -= wi * f * ry; x[a + 2] -= wi * f * rz;
    x[b] += wj * f * rx; x[b + 1] += wj * f * ry; x[b + 2] += wj * f * rz;
  }

  // a viscoplastic element: the rest length creeps while the elastic stress passes the yield stress
  // the yield strain of cream that left the nozzle at time `b` (the younger of the two ends sets it)
  // and how runny it still is (3 x its plastic viscosity, for stretching)
  let freshB = -1, freshF = 0;
  const fresh = b => { if (b !== freshB) { freshB = b; freshF = Math.exp(-(time - b) / P.setting); } return freshF; };
  const yieldAt = b => (P.yieldStress + (P.yieldFresh - P.yieldStress) * fresh(b)) / E;
  // the weld between two turns: as weak as fresh paste when laid, it sets to a yield stress of its own (as a strain of its spring)
  const weldAt = b => (P.weldYield + (P.weldFresh - P.weldYield) * fresh(b)) / Eb;
  const runAt = b => 3 * (P.viscosity + (P.viscosityFresh - P.viscosity) * fresh(b));
  // the share of the strain past yield a creeping element gives up in one substep. Stepped explicitly and capped at
  // all of it (viscousThread 0), fresh paste (its 3 mu / E well under a substep) gives up all of it every substep and
  // carries no viscous stress at all. The spring (E) and the dashpot (3 mu) in series stepped implicitly
  // (viscousThread 1) carry, strained at a steady rate, 3 mu times that rate past yield: the viscous thread
  // (k: the element's viscosity as a share of the paste's, as the weld's)
  const relax = (b, k = 1) => {
    const eh = E * h, mu = runAt(b) * k, was = Math.min(1, eh / mu);
    return was + (eh / (eh + mu) - was) * P.viscousThread;
  };
  function creep(L, rest, b, weak = 1, cap = Infinity) {
    const eps = (L - rest) / rest, ey = Math.min(yieldAt(b), cap) * weak, ex = Math.abs(eps) - ey;
    if (ex <= 0) return rest;
    const d = (Math.abs(L - rest) - ey * rest) * relax(b);
    return rest + Math.sign(eps) * d;
  }

  // an XPBD distance constraint between i and j toward `rest`, with compliance `alpha`; returns the length
  function distance(i, j, rest, alpha) {
    const a = 3 * i, b = 3 * j, wi = inv[i], wj = inv[j], w = wi + wj;
    if (w === 0) return rest;
    const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.hypot(dx, dy, dz);
    if (d < 1e-9) return d;
    const at = alpha / h2, dl = -(d - rest) / (w + at), nx = dx / d, ny = dy / d, nz = dz / d;
    x[a] -= wi * dl * nx; x[a + 1] -= wi * dl * ny; x[a + 2] -= wi * dl * nz;
    x[b] += wj * dl * nx; x[b + 1] += wj * dl * ny; x[b + 2] += wj * dl * nz;
    return d + (w * dl);
  }

  function emit(N, prev = -1) {
    if (count >= cap) return -1;
    dirty = true;
    const i = count++, a = 3 * i;
    // a new node is born inside the opening, one spacing up, and is pushed out by the machine
    const jx = (rand() - 0.5) * 2e-3, jz = (rand() - 0.5) * 2e-3;
    x[a] = N[0] + jx; x[a + 1] = N[1] + P.spacing; x[a + 2] = N[2] + jz;
    q[a] = x[a]; q[a + 1] = x[a + 1]; q[a + 2] = x[a + 2];
    vol[i] = 0; sq[i] = 1; worn[i] = 0; give[i] = 0; loose[i] = 0; looseFor[i] = 0; st[i] = AIR; side[i] = 0; grip[i] = 0; deg[i] = 0; link[i] = 0;
    for (let k = 0; k < B; k++) bTo[i * B + k] = -1;
    out.born[i] = time;
    if (prev >= 0) {
      link[prev] = 1; l0[prev] = Math.hypot(x[a] - x[3 * prev], x[a + 1] - x[3 * prev + 1], x[a + 2] - x[3 * prev + 2]);
    }
    kap[a] = 0; kap[a + 1] = 0; kap[a + 2] = 0;    // pushed out straight
    // which strand it belongs to and how far along it, until the next broad phase works these out again
    if (prev >= 0) { sid[i] = sid[prev]; arc[i] = arc[prev] + l0[prev]; } else { sid[i] = -1 - i; arc[i] = 0; }
    pin = i; setMass(i);
    return i;
  }
  // the node in the opening goes free with whatever of it has come out
  function release(N, v) {
    dirty = true;
    const i = pin, a = 3 * i;
    pin = -1; ext = 0;
    if (vol[i] < 0.03 * V0 && i > 0 && link[i - 1]) {           // next to nothing came out: give it to the one before
      vol[i - 1] += vol[i]; link[i - 1] = 0; count--; setMass(i - 1); return;
    }
    x[a + 1] = Math.min(x[a + 1], N[1]);
    q[a] = x[a] - v[0] * h; q[a + 1] = x[a + 1] - v[1] * h; q[a + 2] = x[a + 2] - v[2] * h;
    setMass(i);
  }
  // a node out past the rim: over the rim's circle, or on the outside of the wafer below it
  function pastRim(i) {
    const a = 3 * i, y = x[a + 1], rho = Math.hypot(x[a], x[a + 2]);
    return y >= 0 ? rho > CONE.rimR : rho > CONE.rimR * (1 + Math.max(y, -CONE.height) / CONE.height) + 0.05;
  }
  // i and the stretch of its strand on either side of it that lies out past the rim fall off together
  function dropOutside(i) {
    let a = i, b = i;
    while (a > 0 && link[a - 1] && st[a - 1] !== LOST && pastRim(a - 1)) a--;
    while (b + 1 < count && link[b] && st[b + 1] !== LOST && pastRim(b + 1)) b++;
    for (let k = a; k <= b; k++) if (k !== pin) lose(k);
  }
  function lose(i) {
    if (st[i] === LOST) return;
    dirty = true;
    st[i] = LOST; lost += vol[i]; grip[i] = 0;
    // it parts from cream the cone still holds; once the pour is over, a stretch of strand falling off goes on falling
    // as a strand (its nodes are lost one by one as they pass the rim, and stay joined to the ones falling with them)
    const keep = j => flow === 0 && pin < 0 && (st[j] === LOST || !held[find(j)]);
    if (i > 0 && !keep(i - 1)) link[i - 1] = 0;
    if (i + 1 < count && !keep(i + 1)) link[i] = 0;
  }

  function coneAt(t) {
    if (!frameFrom) return frameTo;
    const u = frameT1 > frameT0 ? Math.min(1, Math.max(0, (t - frameT0) / (frameT1 - frameT0))) : 1;
    return [frameFrom[0] + (frameTo[0] - frameFrom[0]) * u, frameFrom[1] + (frameTo[1] - frameFrom[1]) * u, frameFrom[2] + (frameTo[2] - frameFrom[2]) * u];
  }

  // one fixed step of H seconds
  function fixedStep() {
    const t1 = time + H, c1 = coneAt(t1), c0 = cone;
    const v1 = [(c1[0] - c0[0]) / H, (c1[1] - c0[1]) / H, (c1[2] - c0[2]) / H];
    const sp = Math.hypot(v1[0], v1[1], v1[2]);
    if (sp > P.maxSpeed) for (let k = 0; k < 3; k++) v1[k] *= P.maxSpeed / sp;
    // the cone's change of velocity acts on everything that moves freely as an inertial kick (in the cone's frame)
    const kick = [v1[0] - coneV[0], v1[1] - coneV[1], v1[2] - coneV[2]];
    for (let i = 0; i < count; i++) {
      if (i === pin || inv[i] === 0) continue;
      if (st[i] === LOST && x[3 * i + 1] <= P.floor) continue;
      const a = 3 * i; q[a] += kick[0] * h; q[a + 1] += kick[1] * h; q[a + 2] += kick[2] * h;
    }
    coneV = v1;
    const N0 = [-c0[0], -c0[1], -c0[2]], N1 = [-c1[0], -c1[1], -c1[2]];

    // the valve
    const target = lever && count < cap ? 1 : 0;
    flow = target > flow ? Math.min(target, flow + H / P.rise) : Math.max(target, flow - H / P.rise);
    if (flow > 0 && pin < 0 && count < cap) { emit(N0); ext = 0; }
    if (pin >= 0) {
      if (flow > 0) stopped = 0; else stopped += H;
    }

    if (dirty || moved() > MARGIN / 2) broadPhase(); else cTouch.fill(0, 0, nc);
    radii();
    x0.set(x.subarray(0, 3 * count));
    for (let s = 0; s < S; s++) substep(N0, N1, (s + 1) / S);
    time = t1; cone = c1;
    afterStep(N1);
  }

  function substep(N0, N1, u) {
    const N = [N0[0] + (N1[0] - N0[0]) * u, N0[1] + (N1[1] - N0[1]) * u, N0[2] + (N1[2] - N0[2]) * u];
    const gy = -g * h2, vmax = P.maxSpeed * h;
    // just after the pour (for slumpTime, and not once the cream has come to rest), cream left out over nothing (not
    // borne: looseness) is brought down onto what is under it: soft serve does not stand over a hollow, but its welds
    // and its set strand would hold such a stretch out
    const slumping = P.slump > 0 && flow === 0 && pin < 0 && !settled && time - poured < P.slumpTime;
    // predict
    for (let i = 0; i < count; i++) {
      if (i === pin) continue;
      const a = 3 * i;
      if (st[i] === LOST && x[a + 1] <= P.floor) { q[a] = x[a]; q[a + 1] = x[a + 1]; q[a + 2] = x[a + 2]; continue; }
      const damp = 1 - (st[i] === SET ? P.settleDamp : P.airDamp) * h;
      let vx = (x[a] - q[a]) * damp, vy = (x[a + 1] - q[a + 1]) * damp, vz = (x[a + 2] - q[a + 2]) * damp;
      const v = Math.hypot(vx, vy, vz);
      if (v > vmax) { vx *= vmax / v; vy *= vmax / v; vz *= vmax / v; }
      q[a] = x[a]; q[a + 1] = x[a + 1]; q[a + 2] = x[a + 2];
      x[a] += vx; x[a + 1] += vy + gy; x[a + 2] += vz;
      // (at least so fast: cream already coming down faster, as a leaning stack gives way, is left to gravity)
      if (slumping && st[i] === SET && !borne[i]) x[a + 1] = Math.min(x[a + 1], q[a + 1] - P.slump * h);
    }
    // the machine pushes the node in the opening out; as the valve opens or closes, the paste still leaves at about
    // full speed but through a narrower gap, so less cream goes into each bit of strand: the strand starts and ends thin
    if (pin >= 0) {
      const du = flow > 0 ? uMax * h : 0, a = 3 * pin;
      ext += du; vol[pin] += area * flow * du; volume += area * flow * du;
      q[a] = x[a]; q[a + 1] = x[a + 1]; q[a + 2] = x[a + 2];
      x[a] = N[0]; x[a + 2] = N[2]; x[a + 1] = N[1] + P.spacing - ext;
      if (ext >= P.spacing) {
        // the node has come right out: it goes free, and the next one starts up the opening with the spare length
        const spare = ext - P.spacing, prev = pin, v = [(x[a] - q[a]) / h, (x[a + 1] - q[a + 1]) / h, (x[a + 2] - q[a + 2]) / h];
        vol[prev] -= area * flow * spare;
        release(N, v);
        if (emit(N, prev) >= 0) { ext = spare; vol[pin] = area * flow * spare; x[3 * pin + 1] -= spare; q[3 * pin + 1] = x[3 * pin + 1]; }
        else { volume -= area * flow * spare; lever = false; }
      }
    }
    // the strand: links (stretch) and bending, each a creeping element
    for (let i = 0; i + 1 < count; i++) {
      if (!link[i]) continue;
      const v = i + 1 === pin ? Math.max(0.5 * (pinVol() + vol[i]), 0.02 * V0) : Math.max(0.5 * (vol[i] + vol[i + 1]), 0.15 * V0);
      const alpha = l0[i] * l0[i] / (E * v);
      const L = distance(i, i + 1, l0[i], alpha);
      // worked to fatigue, the strand itself yields sooner too: a hanging stretch of it draws out under its own weight
      const wn = Math.max(worn[i], worn[i + 1]), weak = wn > 0 ? 1 - (1 - P.fatigueLink) * wn ** P.fatigueShape : 1;
      // strand hanging over the rim, with nothing under it, is drawn out by its own weight: paste pulled along the
      // strand gives at a lower stress than pressed or sheared (it draws out and necks)
      // (a bead or two at the strand's end is not drawn out: it hangs on as a drop)
      const a = 3 * i, over = L > l0[i] && Math.min(x[a + 1], x[a + 4]) < 0 && Math.max(Math.hypot(x[a], x[a + 2]), Math.hypot(x[a + 3], x[a + 5])) > CONE.rimR
        && (x[a + 1] < x[a + 4] ? piece(i, -1) : piece(i + 1, 1)) > 3;
      l0[i] = creep(L, l0[i], Math.max(out.born[i], out.born[i + 1]), weak, over ? P.linkTension / E : Infinity);
    }
    // bending: the strand is a rod of its own radius, I = pi r^4 / 4; its bend at a node is the second difference
    // of the positions, held to a rest bend that creeps once the stress at the strand's skin passes yield
    // (inside the heap the bonds hold the shape, and the bend is left to them: the two would only fight)
    for (let i = 1; i + 1 < count; i++) {
      if (!link[i - 1] || !link[i] || deg[i] > 1) continue;
      const a = 3 * i, wa = inv[i - 1], wb = inv[i], wc = inv[i + 1], w = wa + 4 * wb + wc;
      if (w === 0) continue;
      const len = 0.5 * (l0[i - 1] + l0[i]), r = Math.max(rad[i], 0.2);
      const at = len * len * len / (E * P.bend * Math.PI * r ** 4 / 4) / h2;
      const cx = x[a - 3] - 2 * x[a] + x[a + 3] - kap[a], cy = x[a - 2] - 2 * x[a + 1] + x[a + 4] - kap[a + 1], cz = x[a - 1] - 2 * x[a + 2] + x[a + 5] - kap[a + 2];
      const f = -1 / (w + at);
      x[a - 3] += wa * f * cx; x[a - 2] += wa * f * cy; x[a - 1] += wa * f * cz;
      x[a] -= 2 * wb * f * cx; x[a + 1] -= 2 * wb * f * cy; x[a + 2] -= 2 * wb * f * cz;
      x[a + 3] += wc * f * cx; x[a + 4] += wc * f * cy; x[a + 5] += wc * f * cz;
      const left = Math.hypot(cx, cy, cz) * (1 + w * f), strain = left * r / (len * len), b = out.born[i + 1];
      const ey = yieldAt(b);
      if (strain > ey) {
        const m = (1 - ey / strain) * relax(b) * (1 + w * f);
        kap[a] += cx * m; kap[a + 1] += cy * m; kap[a + 2] += cz * m;
      }
    }
    // bonds between touching turns
    // the weld tires only while it is left to itself: not while cream is still pouring on (the flow is on or the strand
    // still hangs from the nozzle), where the working is the pour's own
    const tiring = P.fatigue > 0 && flow === 0 && pin < 0, mem = Math.min(1, h / P.fatigueMemory);
    for (let i = 0; i < count; i++) {
      if (!deg[i]) continue;
      for (let k = 0; k < B; k++) {
        const j = bTo[i * B + k]; if (j < 0) continue;
        const s = i * B + k, r3 = 3 * s, a = 3 * i, b = 3 * j, wi = inv[i], wj = inv[j], w = wi + wj, len = bLen[s];
        if (w === 0) continue;
        const cx = x[b] - x[a] - bR[r3], cy = x[b + 1] - x[a + 1] - bR[r3 + 1], cz = x[b + 2] - x[a + 2] - bR[r3 + 2];
        // a tired weld is softer and yields (and snaps) sooner, continuously with its damage
        const d = dmg[s], g = Math.max(d ** P.fatigueShape, P.leanWeld * Math.max(give[i], give[j])), Ed = Eb * (1 - (1 - P.fatigueStiff) * g), weak = (1 - (1 - P.fatigueYield) * g) * Eb / Ed;
        const f = 1 / (w + len / (Ed * P.bondArea) / h2);
        x[a] += wi * f * cx; x[a + 1] += wi * f * cy; x[a + 2] += wi * f * cz;
        x[b] -= wj * f * cx; x[b + 1] -= wj * f * cy; x[b + 2] -= wj * f * cz;
        // what strain is left: past yield, the rest offset creeps after it
        const lz = Math.max(loose[i], loose[j]), wy = weldAt(out.born[j]);
        const left = Math.hypot(cx, cy, cz) * (1 - w * f), ey = (wy - (wy - Math.min(wy, P.yieldFresh / Eb)) * lz) * weak, ex = left / len - ey;
        // pulled faster than the paste can flow, the stress runs far past yield and the bond snaps
        if (left * Ed > P.snap * len * (1 - (1 - P.fatigueYield) * g)) { bFlow[s] = Infinity; continue; }
        // fatigue: the swings past the fatigue stress about where the weld has been lately, counted as the stress travelled
        // over the size of the swing (so a cycle counts about the same, hard or not so hard; a steady load does not count)
        const sh = 1 - w * f, ex0 = cx * sh, ey0 = cy * sh, ez0 = cz * sh;
        bM[r3] += (ex0 - bM[r3]) * mem; bM[r3 + 1] += (ey0 - bM[r3 + 1]) * mem; bM[r3 + 2] += (ez0 - bM[r3 + 2]) * mem;
        if (tiring) {
          const swing = Math.hypot(ex0 - bM[r3], ey0 - bM[r3 + 1], ez0 - bM[r3 + 2]), over = swing / len * Ed / P.fatigueStress - 1;
          if (over > 0) {
            const dn = Math.min(1, d + P.fatigue * Math.min(1, over / P.fatigueRamp) * Math.hypot(ex0 - bE[r3], ey0 - bE[r3 + 1], ez0 - bE[r3 + 2]) / swing);
            dmg[s] = dn; if (dn > worn[i]) worn[i] = dn; if (dn > worn[j]) worn[j] = dn;
          }
        }
        bE[r3] = ex0; bE[r3 + 1] = ey0; bE[r3 + 2] = ez0;
        if (ex > 0) {
          // (the weld flows as fast as the paste would at the same strain: its softness is in the spring, not the flow)
          const m = (left - ey * len) * relax(out.born[j], P.weldViscosity) / (left || 1) * (1 - w * f);
          bR[r3] += cx * m; bR[r3 + 1] += cy * m; bR[r3 + 2] += cz * m;
          bFlow[s] += Math.abs(m) * Math.hypot(cx, cy, cz) / (1 - w * f || 1);
        }
        viscous(i, j, P.viscous);
      }
    }
    // grips on the cone: a creeping spring to a point fixed on the cone
    const ag = 0.5 / (E * P.gripArea) / h2;
    for (let i = 0; i < count; i++) {
      if (!grip[i]) continue;
      const a = 3 * i, w = inv[i];
      const dx = x[a] - gp[a], dy = x[a + 1] - gp[a + 1], dz = x[a + 2] - gp[a + 2], d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) continue;
      const dl = d / (w + ag), nx = dx / d, ny = dy / d, nz = dz / d;
      x[a] -= w * dl * nx; x[a + 1] -= w * dl * ny; x[a + 2] -= w * dl * nz;
      const left = d - w * dl, yieldD = epsY * 0.5;
      if (left > yieldD) {      // the grip slides: its point creeps after the node
        const m = Math.min(E * (left / 0.5 - epsY) / mu3 * 0.5 * h, left - yieldD);
        gp[a] += nx * m; gp[a + 1] += ny * m; gp[a + 2] += nz * m;
        // the point creeps along the cone, never away from it: it stays where a node there would touch the wall (else it
        // could follow the cream out into the cone's empty middle and hold it up there)
        const rho = Math.hypot(gp[a], gp[a + 2]);
        let t = ((rho - wA[0]) * wdx + (gp[a + 1] - wA[1]) * wdy) / wlen2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cr = wA[0] + wdx * t, cy = wA[1] + wdy * t, dr = rho - cr, dy = gp[a + 1] - cy, dd = Math.hypot(dr, dy), most = halfWall + rad[i] * sq[i] * P.contact;
        if (dd > most) {
          const k = most / dd, nr = cr + dr * k, ux = rho > 1e-9 ? gp[a] / rho : 1, uz = rho > 1e-9 ? gp[a + 2] / rho : 0;
          gp[a] = ux * nr; gp[a + 1] = cy + dy * k; gp[a + 2] = uz * nr;
        }
      }
    }
    contacts();
    walls(N);
  }

  // Turns pressing on each other. Two strands of paste pressed together flatten where they meet, and the patch grows
  // with the pressing: a plastic indentation whose force goes as hardness x patch area, with the patch area about
  // pi x radius x overlap. So a contact is a soft spring, stiffer for fatter strands; they slide only against friction.
  function contacts() {
    for (let k = 0; k < nc; k++) {
      const i = cI[k], j = cJ[k], a = 3 * i, b = 3 * j, wi = inv[i], wj = inv[j], w = wi + wj;
      if (w === 0) continue;
      const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.hypot(dx, dy, dz);
      if (d < 1e-9) continue;
      // the reach of a flattened strand is taken as its half-height all round (a contact must push along the line
      // between the two middles, or it would set the pair spinning)
      const nx = dx / d, ny = dy / d, nz = dz / d, ri = rad[i] * sq[i], rj = rad[j] * sq[j];
      const C = d - (ri + rj) * P.contact;
      if (C >= 0) continue;
      cTouch[k] = 1;
      viscous(i, j, P.viscous);
      const at = 1 / (P.firm * Math.PI * (ri * rj / (ri + rj))) / h2, dl = -C / (w + at);
      x[a] -= wi * dl * nx; x[a + 1] -= wi * dl * ny; x[a + 2] -= wi * dl * nz;
      x[b] += wj * dl * nx; x[b + 1] += wj * dl * ny; x[b + 2] += wj * dl * nz;
      // friction: undo part of the sideways slip this substep
      let tx = (x[a] - q[a]) - (x[b] - q[b]), ty = (x[a + 1] - q[a + 1]) - (x[b + 1] - q[b + 1]), tz = (x[a + 2] - q[a + 2]) - (x[b + 2] - q[b + 2]);
      const tn = tx * nx + ty * ny + tz * nz; tx -= tn * nx; ty -= tn * ny; tz -= tn * nz;
      const tl = Math.hypot(tx, ty, tz);
      if (tl > 1e-12) {
        const f = Math.min(tl / w, P.friction * dl) / tl;
        x[a] -= wi * f * tx; x[a + 1] -= wi * f * ty; x[a + 2] -= wi * f * tz;
        x[b] += wj * f * tx; x[b + 1] += wj * f * ty; x[b + 2] += wj * f * tz;
      }
    }
  }

  // the cone's wall and rim, the nozzle's cap and the floor where spilt cream ends up
  function walls(N) {
    const pinArc = pin >= 0 ? arc[pin] : 0, pinSid = pin >= 0 ? sid[pin] : -1;
    for (let i = 0; i < count; i++) {
      if (i === pin) continue;
      const a = 3 * i;
      if (st[i] === LOST) { if (x[a + 1] < P.floor) x[a + 1] = P.floor; continue; }
      const r = rad[i], s = sq[i], rc = r * s * P.contact;
      // the wall
      const px = x[a], pz = x[a + 2], rho = Math.hypot(px, pz), py = x[a + 1];
      let t = ((rho - wA[0]) * wdx + (py - wA[1]) * wdy) / wlen2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = wA[0] + wdx * t, cy = wA[1] + wdy * t, inSeg = t > 0 && t < 1;
      let nr = rho - cx, ny = py - cy;
      const d = Math.hypot(nr, ny), sd = nr * outR + ny * outY;     // sd > 0: outside the cone
      const reach = rc + halfWall;
      if (d >= reach) side[i] = inSeg ? (sd > 0 ? 1 : -1) : 0;
      else {
        let push;
        if (inSeg) {
          // along the wall: push back to the side it was on before, even if it got past the middle of the wall
          const sgn = side[i] || (sd > 0 ? 1 : -1);
          nr = sgn * outR; ny = sgn * outY;
          push = reach - sgn * sd;
        } else {
          if (d < 1e-9) { nr = -outR; ny = -outY; } else { nr /= d; ny /= d; }
          push = reach - d;
        }
        if (push > 0) {
          const ux = rho > 1e-9 ? px / rho : 1, uz = rho > 1e-9 ? pz / rho : 0, w = inv[i];
          push *= w / (w + 1 / (P.firm * Math.PI * r) / h2);       // the same soft contact as between turns
          let mr = nr * push, my0 = ny * push;
          // wedged near the tip, the inward push may not carry it past the axis: what is left lifts it instead
          if (mr < -0.5 * rho && ny > 0.05) { my0 += (-mr - 0.5 * rho) * (-nr / ny); mr = -0.5 * rho; }
          x[a] += ux * mr; x[a + 1] += my0; x[a + 2] += uz * mr;
          // friction against the cone
          const mx = x[a] - q[a], my = x[a + 1] - q[a + 1], mz = x[a + 2] - q[a + 2];
          const nxx = ux * nr, nzz = uz * nr, mn = mx * nxx + my * ny + mz * nzz;
          const tx = mx - mn * nxx, ty = my - mn * ny, tz = mz - mn * nzz, tl = Math.hypot(tx, ty, tz);
          if (tl > 1e-12) { const f = Math.min(1, P.friction * push / tl); x[a] -= f * tx; x[a + 1] -= f * ty; x[a + 2] -= f * tz; }
          // cream takes hold of the cone only on the inside and on top of the rim: on the outside of the cone, where it
          // hangs off rather than lies on it, it only rubs (and tired cream does not take hold at all)
          // (on the rim, only where its middle is still over the rim, not out past its outer edge)
          const onto = inSeg ? side[i] < 0 || (!side[i] && sd < 0) : ny > P.gripTop && rho <= CONE.rimR;
          if (onto && !grip[i] && !(worn[i] > 0 && side[i] > 0)) { grip[i] = 1; gp[a] = x[a]; gp[a + 1] = x[a + 1]; gp[a + 2] = x[a + 2]; }
        }
      }
      // the cap round the opening (a short cylinder from the opening up); the strand just pushed out passes through its hole
      if (sid[i] === pinSid && pinArc - arc[i] < 2 * NOZZLE.r) continue;
      const ox = x[a] - N[0], oz = x[a + 2] - N[2], orho = Math.hypot(ox, oz), rv = rc, rh = rc;
      const oy = x[a + 1];
      if (orho < NOZZLE.bodyR + rh && oy > N[1] - rv && oy < N[1] + NOZZLE.bodyH + rv) {
        const down = oy - (N[1] - rv), sideP = NOZZLE.bodyR + rh - orho, up = N[1] + NOZZLE.bodyH + rv - oy;
        if (down <= sideP && down <= up) {
          // the nozzle's face presses the cream under it flat before it pushes it away
          const want = Math.max(P.pressMin, (N[1] - oy) / (r * P.contact));
          if (want < sq[i]) {
            // squeezed, the strand also gathers along its length: it gets fatter as well as flatter
            const k = Math.sqrt(want / sq[i]);
            if (i > 0 && link[i - 1]) l0[i - 1] *= k;
            if (link[i]) l0[i] *= k;
            sq[i] = want;
          }
          const left = oy - (N[1] - r * sq[i] * P.contact);
          if (left > 0) x[a + 1] -= left;
        }
        else if (sideP <= up) { const ux = orho > 1e-9 ? ox / orho : 1, uz = orho > 1e-9 ? oz / orho : 0; x[a] += ux * sideP; x[a + 2] += uz * sideP; }
        else x[a + 1] += up;
      }
    }
  }

  // how far any node has gone since the pairs were last found
  function moved() {
    let m = 0;
    for (let i = 0; i < count; i++) {
      if (cellOf[i] < 0) continue;
      const a = 3 * i, d = (x[a] - xb[a]) ** 2 + (x[a + 1] - xb[a + 1]) ** 2 + (x[a + 2] - xb[a + 2]) ** 2;
      if (d > m) m = d;
    }
    return Math.sqrt(m);
  }
  // find the pairs of nodes near enough to touch before any of them can move half the margin
  function broadPhase() {
    dirty = false;
    xb.set(x.subarray(0, 3 * count));
    let rmax = 0;
    for (let i = 0; i < count; i++) { const r = rad[i] * sq[i] * P.contact; if (r > rmax) rmax = r; }
    // arc length along each strand, to leave out the nodes that are simply the next bit of the same strand
    let s = 0;
    for (let i = 0; i < count; i++) {
      if (i === 0 || !link[i - 1]) { s++; arc[i] = 0; } else arc[i] = arc[i - 1] + l0[i - 1];
      sid[i] = s;
    }
    const cell = Math.max(1, 2 * rmax + MARGIN), margin = MARGIN;
    const key = (ix, iy, iz) => ((Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) >>> 0) % HS;
    cellStart.fill(0);
    for (let i = 0; i < count; i++) {
      const a = 3 * i;
      if (st[i] === LOST || i === pin) { cellOf[i] = -1; continue; }
      const k = key(Math.floor(x[a] / cell), Math.floor(x[a + 1] / cell), Math.floor(x[a + 2] / cell));
      cellOf[i] = k; cellStart[k + 1]++;
    }
    for (let k = 0; k < HS; k++) cellStart[k + 1] += cellStart[k];
    fill.set(cellStart.subarray(0, HS));
    for (let i = 0; i < count; i++) if (cellOf[i] >= 0) sorted[fill[cellOf[i]]++] = i;
    nc = 0;
    for (let i = 0; i < count; i++) {
      if (cellOf[i] < 0) continue;
      const a = 3 * i, ix = Math.floor(x[a] / cell), iy = Math.floor(x[a + 1] / cell), iz = Math.floor(x[a + 2] / cell);
      const ri = rad[i] * sq[i] * P.contact;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const k = key(ix + dx, iy + dy, iz + dz);
        for (let m = cellStart[k]; m < cellStart[k + 1]; m++) {
          const j = sorted[m];
          if (j <= i) continue;
          const b = 3 * j, rj = rad[j] * sq[j] * P.contact;
          if (sid[i] === sid[j] && Math.abs(arc[j] - arc[i]) < 1.2 * (rad[i] + rad[j])) continue;
          const ex = x[b] - x[a], ey = x[b + 1] - x[a + 1], ez = x[b + 2] - x[a + 2];
          const reach = ri + rj + margin;
          if (ex * ex + ey * ey + ez * ez > reach * reach) continue;
          // the hash may list a cell twice (collisions): skip a pair already taken
          if (nc && cI[nc - 1] === i && dupe(i, j)) continue;
          if (nc >= cI.length) grow();
          cI[nc] = i; cJ[nc] = j; cTouch[nc] = 0; nc++;
        }
      }
    }
  }
  function dupe(i, j) { for (let k = nc - 1; k >= 0 && cI[k] === i; k--) if (cJ[k] === j) return true; return false; }
  function grow() {
    const n = cI.length * 2, a = new Int32Array(n), b = new Int32Array(n), c = new Uint8Array(n);
    a.set(cI); b.set(cJ); c.set(cTouch); cI = a; cJ = b; cTouch = c;
  }

  function bond(i, j) {
    // i is the earlier node
    if (deg[j] >= 2 * B) return;
    let free = -1;
    for (let k = 0; k < B; k++) {
      const o = bTo[i * B + k];
      if (o < 0) { if (free < 0) free = k; continue; }
      if (Math.abs(o - j) <= 2) return;        // already bonded to that bit of strand
    }
    if (free < 0) return;
    const a = 3 * i, b = 3 * j, d = Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]);
    const s = i * B + free;
    bTo[s] = j; bLen[s] = d; bFlow[s] = 0; dmg[s] = Math.max(worn[i], worn[j]); deg[i]++; deg[j]++;
    bR[3 * s] = x[b] - x[a]; bR[3 * s + 1] = x[b + 1] - x[a + 1]; bR[3 * s + 2] = x[b + 2] - x[a + 2];
    bE.fill(0, 3 * s, 3 * s + 3); bM.fill(0, 3 * s, 3 * s + 3);
  }
  function unbond(s) { const i = Math.floor(s / B), j = bTo[s]; bTo[s] = -1; deg[i]--; deg[j]--; }

  const column = (px, pz) => {
    const cx = Math.min(COLS - 1, Math.max(0, Math.floor(px / COLW + COLS / 2))), cz = Math.min(COLS - 1, Math.max(0, Math.floor(pz / COLW + COLS / 2)));
    return cx * COLS + cz;
  };
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const unite = (i, j) => { const a = find(i), b = find(j); if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; } };

  function afterStep(N) {
    // new bonds where turns touch; torn bonds and grips go
    for (let k = 0; k < nc; k++) if (cTouch[k]) bond(cI[k], cJ[k]);
    for (let i = 0; i < count; i++) {
      if (!deg[i]) continue;
      for (let k = 0; k < B; k++) {
        const s = i * B + k, j = bTo[s]; if (j < 0) continue;
        if (st[j] === LOST || st[i] === LOST || bFlow[s] > bLen[s] * P.bondTear) { unbond(s); continue; }
        // a weld is two turns pressed into one: once it has crept open (not just sprung) further apart than they lay when
        // it was made, what is left between them is a neck too short and thin to hold, and it parts (or a bead would
        // hang off the cream across a gap)
        if (Math.hypot(bR[3 * s], bR[3 * s + 1], bR[3 * s + 2]) - bLen[s] > P.weldGap) unbond(s);
      }
    }
    for (let i = 0; i < count; i++) {
      if (!grip[i]) continue;
      const a = 3 * i;
      // (and the grip's point creeps after the cream: once it has crept off the cone, out past the rim's outer edge, the
      // cream has been drawn off what held it and lets go, or it would be held out in the air)
      if (Math.hypot(x[a] - gp[a], x[a + 1] - gp[a + 1], x[a + 2] - gp[a + 2]) > P.gripTear || (worn[i] > 0 && side[i] > 0)
        || Math.hypot(gp[a], gp[a + 2]) > CONE.rimR) grip[i] = 0;
    }
    // a strand necked too thin parts (once the pour is over, a piece falling free goes on falling as one: it is not followed
    // closely enough to tell where it would draw thin)
    // once the pour is over, a strand does not part where it would leave a bead or two on their own: a stub that short
    // draws back into the strand it hangs from rather than being drawn out to a neck
    const settledOn = flow === 0 && pin < 0;
    for (let i = 0; i + 1 < count; i++) {
      if (!link[i] || i === pin || i + 1 === pin) continue;
      // cream that fell off falls as one piece, but it is not drawn out into a long thread either: a link of it pulled
      // past lostSpan (one end lying on the floor, the other caught up on the cone) parts
      if ((st[i] === LOST || st[i + 1] === LOST) && Math.hypot(x[3 * i + 3] - x[3 * i], x[3 * i + 4] - x[3 * i + 1], x[3 * i + 5] - x[3 * i + 2]) > P.lostSpan) { link[i] = 0; dirty = true; continue; }
      if (settledOn && st[i] !== SET && st[i + 1] !== SET) continue;
      const v = 0.5 * (vol[i] + vol[i + 1]);
      // tired cream the cone still holds tears at a fatter neck; once falling free, a strand parts only where drawn thin
      // (but never fatter than most of what the strand is there as laid, so a thin end drawn to a point keeps it)
      const wn = st[i] === SET && st[i + 1] === SET ? Math.max(worn[i], worn[i + 1]) : 0;
      const cut = wn > 0 ? Math.max(P.cutRadius, Math.min(P.cutRadius * (1 + P.fatigueNeck * wn ** P.fatigueShape), 0.7 * Math.sqrt(v / (Math.PI * P.spacing)))) : P.cutRadius;
      // (the strand as long as it is drawn out just now: pulled out elastically, it is as thin as if it had crept there)
      const p3 = 3 * i, lo = x[p3 + 1] < x[p3 + 4] ? p3 : p3 + 3, span = Math.hypot(x[p3 + 3] - x[p3], x[p3 + 4] - x[p3 + 1], x[p3 + 5] - x[p3 + 2]), len = Math.max(l0[i], wn > 0 ? span : 0);
      // (and a strand hanging out past the rim that has been drawn out to a thread parts there, as long as it would not
      // leave a bead or two on their own; a bead or two hung on a long thread drops off it)
      if ((Math.sqrt(v / (Math.PI * len)) < cut && (!settledOn || (piece(i, -1) > 3 && piece(i + 1, 1) > 3))) || (settledOn && Math.max(l0[i], span) > P.threadLength && Math.hypot(x[lo], x[lo + 2]) > CONE.rimR && ((piece(i, -1) > 3 && piece(i + 1, 1) > 3) || span > P.threadDrop))) { link[i] = 0; dirty = true; }
    }
    // the strand lets go of the nozzle once the flow has stopped and it has necked or waited long enough
    if (pin >= 0 && flow === 0) {
      const thin = pin > 0 && link[pin - 1] && Math.sqrt(0.5 * (pinVol() + vol[pin - 1]) / (Math.PI * l0[pin - 1])) < P.cutRadius;
      if (thin || stopped >= P.hold) {
        const a = 3 * pin, end = pin;
        release(N, [(x[a] - q[a]) / h, (x[a + 1] - q[a + 1]) / h, (x[a + 2] - q[a + 2]) / h]);
        // the drawn-out end was stretched by flowing, not by springing: let go, it keeps the shape it was drawn to
        const e = Math.min(end, count - 1);
        for (let k = e - 1; k >= Math.max(0, e - 6) && link[k]; k--) {
          const p = 3 * k;
          l0[k] = Math.hypot(x[p + 3] - x[p], x[p + 4] - x[p + 1], x[p + 5] - x[p + 2]);
          // a thread drawn out thinner than it can hold springs back to the longest it holds, and stays on as the point
          if (k === e - 1) l0[k] = Math.min(l0[k], 0.5 * (vol[k] + vol[k + 1]) / (Math.PI * (1.1 * P.cutRadius) ** 2));
          if (k > 0 && link[k - 1]) for (let d = 0; d < 3; d++) kap[p + d] = x[p - 3 + d] - 2 * x[p + d] + x[p + 3 + d];
        }
      }
    }
    // which nodes the cone holds up, through grips, bonds and touching
    for (let i = 0; i < count; i++) parent[i] = i;
    for (let i = 0; i < count; i++) if (deg[i]) for (let k = 0; k < B; k++) { const j = bTo[i * B + k]; if (j >= 0) unite(i, j); }
    for (let k = 0; k < nc; k++) if (cTouch[k]) unite(cI[k], cJ[k]);
    held.fill(0, 0, count);
    // the top of the cream over each spot of the cone, for the weight each node carries
    colTop.fill(-Infinity);
    for (let i = 0; i < count; i++) {
      if (st[i] === LOST || i === pin) continue;
      const a = 3 * i, r = rad[i], top = x[a + 1] + r * sq[i];
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const c = column(x[a] + ox * r * 0.5, x[a + 2] + oz * r * 0.5);
        if (top > colTop[c]) colTop[c] = top;
      }
    }
    for (let i = 0; i < count; i++) if (grip[i] && st[i] !== LOST) held[find(i)] = 1;
    // a strand's loose ends hang from what holds the rest of it; only the stretch still running up to the nozzle is in the air
    let hang = count;
    if (pin >= 0) { hang = pin; while (hang > 0 && link[hang - 1] && !held[find(hang - 1)]) hang--; }
    for (let i = 0; i + 1 < count; i++) if (link[i] && (i + 1 < hang || i + 1 > pin || pin < 0)) unite(i, i + 1);
    held.fill(0, 0, count);
    for (let i = 0; i < count; i++) if (grip[i] && st[i] !== LOST) held[find(i)] = 1;
    let moving = 0, air = 0;
    drop.fill(0, 0, count);
    for (let i = 0; i < count; i++) {
      // cream that fell off counts as moving until it has come to rest: the cream is not settled while some of it is
      // still on its way down (the result would show it frozen in mid-fall)
      // (how fast: over the whole fixed step, not the last substep: a node in a heap whose welds bear just past their
      // yield stress trembles from substep to substep, flowing and being pushed back, and goes nowhere; measured over
      // one substep it never came under the speed at rest, the cream never settled, and what hung down the outside of
      // the cone was never dropped)
      if (st[i] === LOST) { const a = 3 * i, v = Math.hypot(x[a] - x0[a], x[a + 1] - x0[a + 1], x[a + 2] - x0[a + 2]) / H; if (v > moving) moving = v; continue; }
      if (i === pin) { st[i] = AIR; air++; continue; }
      st[i] = held[find(i)] ? SET : AIR;
      const a = 3 * i, y = x[a + 1], rho = Math.hypot(x[a], x[a + 2]);
      const outer = CONE.rimR * (1 + Math.max(y, -CONE.height) / CONE.height);
      if (st[i] === AIR && ((y < -0.5 && rho > outer + 0.05) || y < -CONE.height - 1)) { lose(i); drop[find(i)] = 1; continue; }
      if (st[i] === AIR) air++;
      const v = Math.hypot(x[a] - x0[a], x[a + 1] - x0[a + 1], x[a + 2] - x0[a + 2]) / H;
      if (v > moving) moving = v;
      // cream that carries weight flattens, and does not spring back: the weight is the cream standing above it
      if (st[i] === SET) {
        const depth = colTop[column(x[a], x[a + 2])] - (y + rad[i] * sq[i]);
        const want = Math.max(P.flatMin, 1 - P.flatten * Math.max(0, depth));
        if (want < sq[i]) sq[i] += (want - sq[i]) * Math.min(1, P.flatRate * H);
      }
    }
    leanBands();
    looseness();
    // once the pour is over, a piece that has begun to fall over the edge is lost whole (not node by node as each passes
    // the rim, which would leave it hanging by its strand from the part still above)
    if (flow === 0 && pin < 0) for (let i = 0; i < count; i++) if (st[i] !== LOST && drop[find(i)]) { if (st[i] === AIR) air--; lose(i); }
    // lost cream does not hang on by its strand from cream the cone holds
    for (let i = 0; i + 1 < count; i++) if (link[i] && (st[i] === LOST) !== (st[i + 1] === LOST) && (st[i] === SET || st[i + 1] === SET)) { link[i] = 0; dirty = true; }
    if (flow > 0 || pin >= 0) poured = time;
    still = !lever && pin < 0 && air === 0 && moving < 0.5 ? still + H : 0;
    // the outside of the wafer holds no cream: a loop of strand laid over the rim and left hanging down the outside falls
    // off as the cream comes to rest, the whole stretch of it out past the rim at once, however much of the strand the
    // cream inside still holds (the strand parts at the rim: lost cream does not hang on by its strand, above); and the
    // cream has not come to rest until it has. (Only then: dropped while it was still being worked, it went crumb by
    // crumb as it slid over.)
    if (still >= 0.25) {
      let fell = false;
      for (let i = 0; i < count; i++) {
        if (st[i] !== SET) continue;
        const a = 3 * i, y = x[a + 1];
        if (y < -0.5 && pastRim(i)) { dropOutside(i); fell = true; }
      }
      if (fell) still = 0;
    }
    settled = still >= 0.25;
  }

  // which nodes lie out over nothing: no turn under them that they touch or are welded to, no grip on the cone, no
  // strand running down under them; in or at the cone, the cone bears them
  function looseness() {
    borne.fill(0, 0, count);
    const down = (i, j, lim) => {
      const a = 3 * i, b = 3 * j, d = Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]);
      return d > 1e-9 && (x[a + 1] - x[b + 1]) / d >= lim;
    };
    for (let k = 0; k < nc; k++) {
      if (!cTouch[k]) continue;
      const i = cI[k], j = cJ[k];
      if (down(i, j, P.looseDown)) borne[i] = 1; else if (down(j, i, P.looseDown)) borne[j] = 1;
    }
    for (let i = 0; i < count; i++) if (deg[i]) for (let k = 0; k < B; k++) {
      const j = bTo[i * B + k]; if (j < 0) continue;
      if (down(i, j, P.looseDown)) borne[i] |= 2; else if (down(j, i, P.looseDown)) borne[j] |= 2;
    }
    const rate = P.looseRate * H;
    for (let i = 0; i < count; i++) {
      if (st[i] !== SET || grip[i] || x[3 * i + 1] - rad[i] * sq[i] < 0.3) borne[i] |= 4;
    }
    // the strand under a node bears it (running steeply down from it, or coiled tight so that a bit of it a few nodes
    // back or on lies under it: the contacts leave out the strand's own nearby nodes), but only where that bit is borne
    // itself: a point standing up out of the cream stands on its foot, a stretch standing on a stretch out over nothing
    // does not. Swept along the strand both ways until nothing changes, so a column is borne from the end that stands.
    const under = (i, j) => {
      const a = 3 * i, b = 3 * j, d = Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]);
      return d <= rad[i] * sq[i] + rad[j] * sq[j] && down(i, j, P.looseDown);
    };
    for (let pass = 0, more = true; more && pass < 8; pass++) {
      more = false;
      for (let s = 0; s < 2 * count; s++) {
        const i = s < count ? s : 2 * count - 1 - s;
        if (borne[i]) continue;
        let by = (i > 0 && link[i - 1] && borne[i - 1] && down(i, i - 1, P.looseStrand)) || (link[i] && borne[i + 1] && down(i, i + 1, P.looseStrand));
        for (let dir = -1; !by && dir <= 1; dir += 2) for (let k = 1, j = i; k <= 8; k++) {
          if (dir < 0 ? !(j > 0 && link[j - 1]) : !link[j]) break;
          j += dir;
          if (k >= 2 && borne[j] && under(i, j)) { by = true; break; }
        }
        if (by) { borne[i] |= 8; more = true; }
      }
    }
    for (let i = 0; i < count; i++) {
      // (only cream welded to a turn beside it is held out by that weld; a strand's free end keeps the shape it was laid in)
      looseFor[i] = borne[i] ? 0 : looseFor[i] + H;
      const soft = looseFor[i] > P.looseWait && deg[i] && time - out.born[i] < P.looseTime;
      loose[i] = soft ? Math.min(1, loose[i] + rate) : Math.max(0, loose[i] - rate);
    }
  }

  // the lean of each level band of the cream the cone holds: slices a cm tall are summed (mass, its moments), a band is
  // leanBand cm of them, and the cream above it is every slice over it
  function leanBands() {
    const nb = Math.round(P.leanBand);
    bM0.fill(0); bX.fill(0); bZ.fill(0); bQ.fill(0); bIn.fill(0);
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (st[i] !== SET) continue;
      const a = 3 * i, k = Math.min(NBAND + 1, Math.max(0, Math.floor(x[a + 1] - BAND0))), m = vol[i];
      bM0[k] += m; bX[k] += m * x[a]; bZ[k] += m * x[a + 2]; bQ[k] += m * (x[a] * x[a] + x[a + 2] * x[a + 2]); total += m;
      if (Math.hypot(x[a], x[a + 2]) < CONE.rimR) bIn[k] += m;
    }
    const mem = Math.min(1, H / P.leanMemory);
    let aM = 0, aX = 0, aZ = 0;
    for (let k = NBAND - 1; k >= 0; k--) {
      // the cream above band k (slices k + nb and up)
      const t = k + nb; if (t <= NBAND + 1) { aM += bM0[t]; aX += bX[t]; aZ += bZ[t]; }
      let m = 0, mx = 0, mz = 0, mq = 0, mi = 0;
      for (let u = k; u < k + nb && u <= NBAND + 1; u++) { m += bM0[u]; mx += bX[u]; mz += bZ[u]; mq += bQ[u]; mi += bIn[u]; }
      let r = 0, o = 0;
      if (m > 0 && k + BAND0 >= P.leanFrom && aM >= Math.max(P.leanMass, P.leanShare * total)) {
        const cx = mx / m, cz = mz / m, spread = Math.sqrt(Math.max(1e-6, mq / m - cx * cx - cz * cz));
        r = Math.hypot(aX / aM - cx, aZ / aM - cz) / spread;
        // at the rim: the moment of the cream above about the rim's edge, over what the part of the band inside the
        // rim can hold (its mass, as for its section, times the rim's radius as the lever it holds by)
        if (k + BAND0 <= P.hangTop) o = Math.min(10, aM * Math.max(0, Math.hypot(aX / aM, aZ / aM) - CONE.rimR) / (Math.max(mi, 1e-3) * CONE.rimR));
      }
      lean[k] += (r - lean[k]) * mem;
      hang[k] += (o - hang[k]) * mem;
      leanOn[k] = Math.min(1, Math.max(0, (lean[k] - P.leanOnset) / P.leanSpan, (hang[k] - P.hangOnset) / P.hangSpan));
    }
    // the band gives way: each node in it by the most any band it is in has given
    const rate = P.leanRate * H;
    for (let i = 0; i < count; i++) {
      if (st[i] !== SET) continue;
      const k1 = Math.floor(x[3 * i + 1] - BAND0);
      for (let k = Math.max(0, k1 - nb + 1); k <= Math.min(NBAND - 1, k1); k++) {
        const on = leanOn[k];
        if (give[i] < on) give[i] = Math.min(on, give[i] + rate);
      }
    }
  }

  function publish() {
    const N = [nozzle.x, nozzle.y, nozzle.z];
    for (let i = 0; i < count; i++) {
      const a = 3 * i;
      out.pos[a] = x[a]; out.pos[a + 1] = x[a + 1]; out.pos[a + 2] = x[a + 2];
      if (i === pin) { out.pos[a] = N[0]; out.pos[a + 1] = Math.min(x[a + 1], N[1]); out.pos[a + 2] = N[2]; }
    }
    // the radius shown: the node's volume over its share of the strand as it lies now, elastic stretch and squeeze
    // included, so the shape drawn holds the cream's volume (the contacts use the radius at rest length, rad[])
    const seg = k => {
      const a = 3 * k, d = Math.hypot(out.pos[a + 3] - out.pos[a], out.pos[a + 4] - out.pos[a + 1], out.pos[a + 5] - out.pos[a + 2]);
      return Math.min(Math.max(d, 0.5 * l0[k]), 2 * l0[k]);
    };
    for (let i = 0; i < count; i++) {
      const first = i === 0 || !link[i - 1], last = !link[i] && i !== pin;
      let len = 0, n = 0;
      if (!first) { len += seg(i - 1); n++; }
      if (link[i]) { len += seg(i); n++; }
      const v = i === pin ? pinVol() : vol[i];
      let r = n ? Math.sqrt(v / (Math.PI * len / n)) : Math.cbrt(3 * v / (4 * Math.PI));
      if (first !== last) r *= 0.55;            // the strand's ends round off to a point
      out.head[i] = first ? 1 : 0;
      out.radius[i] = r; out.squash[i] = sq[i]; out.state[i] = st[i]; out.vol[i] = vol[i];
    }
  }

  const api = {
    step(dt, input) {
      dt = Math.min(Math.max(dt, 0), 0.1);
      const c = [input.cone.x, input.cone.y, input.cone.z];
      lever = !!input.lever;
      if (!cone) { cone = c.slice(); frameTo = c.slice(); frameT1 = time + acc; }
      frameFrom = coneAt(time + acc); frameT0 = time + acc; frameTo = c; frameT1 = time + acc + dt;
      acc += dt;
      while (acc >= H - 1e-12) { acc -= H; fixedStep(); }
      nozzle.x = -cone[0]; nozzle.y = -cone[1]; nozzle.z = -cone[2];
      publish();
    },
    snapshot() {
      return { count, pos: out.pos.slice(0, 3 * count), radius: out.radius.slice(0, count), squash: out.squash.slice(0, count),
        state: out.state.slice(0, count), head: out.head.slice(0, count), vol: out.vol.slice(0, count) };
    },
    get count() { return count; }, get time() { return time; }, get flow() { return flow; },
    get attached() { return pin >= 0; }, get volume() { return volume; }, get lost() { return lost; },
    get settled() { return settled; }, nozzle, ...out,
    // the most tired weld in the cream (0: none has been worked past its fatigue stress)
    get fatigue() { let m = 0; for (let i = 0; i < count; i++) if (deg[i]) for (let k = 0; k < B; k++) if (bTo[i * B + k] >= 0) m = Math.max(m, dmg[i * B + k]); return m; },
    // for tools: what holds the cream together just now
    debug() {
      let who = -1, bonds = 0, grips = 0, vmax = 0, vsum = 0, n = 0, yielding = 0, stress = 0, tired = [];
      for (let i = 0; i < count; i++) {
        grips += grip[i];
        for (let k = 0; k < B; k++) { const s = i * B + k, j = bTo[s]; if (j < 0) continue; bonds++;
          const a = 3 * i, b = 3 * j, L = Math.hypot(x[b] - x[a] - bR[3 * s], x[b + 1] - x[a + 1] - bR[3 * s + 1], x[b + 2] - x[a + 2] - bR[3 * s + 2]);
          if (L / bLen[s] > epsY) yielding++;
          stress = Math.max(stress, L / bLen[s] * Eb * (1 - (1 - P.fatigueStiff) * dmg[s])); tired.push(dmg[s]); }
        if (st[i] === LOST || i === pin) continue;
        const a = 3 * i, v = Math.hypot(x[a] - q[a], x[a + 1] - q[a + 1], x[a + 2] - q[a + 2]) / h;
        if (v > vmax) { vmax = v; who = i; } vsum += v; n++;
      }
      const w = who >= 0 ? { i: who, y: x[3 * who + 1], rho: Math.hypot(x[3 * who], x[3 * who + 2]), r: rad[who], sq: sq[who], grip: grip[who], deg: deg[who], st: st[who], side: side[who], link: [who > 0 ? link[who - 1] : -1, link[who]], l0: l0[who] } : null;
      tired.sort((p, q) => p - q);
      const dq = f => tired.length ? tired[Math.floor(f * (tired.length - 1))] : 0;
      return { bonds, grips, yielding, stress, d50: dq(0.5), d90: dq(0.9), d99: dq(0.99), vmax, vmean: n ? vsum / n : 0, contacts: nc, who: w };
    },
  };
  void radiusOf;
  return api;
}
