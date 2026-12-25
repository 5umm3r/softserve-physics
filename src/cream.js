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
import { NOZZLE, CONE, AIR, SET, LOST } from './shape.js';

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

// Lengths that are only compared with a limit are compared by their squares, which is much cheaper than Math.hypot, but
// the squares round differently: this near the limit (far more than any rounding) the length itself decides, so the
// answer is always the one Math.hypot gives, in every engine.
const UNDER = 1 - 1e-9, OVER = 1 + 1e-9;

// Where the length itself is needed it has to be Math.hypot's to the bit, and engines round that differently. V8 (Node,
// Chrome) scales by the largest part and adds the squares up with Kahan's compensation; written out here, that is about
// twice as fast as the call. It is used only where it gives this engine's own Math.hypot, tried on a few thousand
// lengths of all sizes as the module loads; any other engine keeps Math.hypot.
function kahan3(x, y, z) {
  const a = Math.abs(x), b = Math.abs(y), c = Math.abs(z), m = Math.max(a, b, c);
  if (!(m > 0 && m < Infinity)) return Math.hypot(x, y, z);
  const u = a / m, v = b / m, w = c / m, uu = u * u, vv = v * v, two = uu + vv;
  return Math.sqrt(two + (w * w - ((two - uu) - vv))) * m;
}
function kahan2(x, y) {
  const a = Math.abs(x), b = Math.abs(y), m = Math.max(a, b);
  if (!(m > 0 && m < Infinity)) return Math.hypot(x, y);
  const u = a / m, v = b / m;
  return Math.sqrt(u * u + v * v) * m;
}
function sameAsHypot() {
  let n = 1;
  const part = () => { n = Math.imul(n, 48271) + 11 | 0; const m = n / 2147483648; n = Math.imul(n, 48271) + 11 | 0; return m * 10 ** ((n >>> 16) % 9 - 6); };
  for (let k = 0; k < 4000; k++) {
    const x = part(), y = part(), z = part();
    if (kahan3(x, y, z) !== Math.hypot(x, y, z) || kahan2(x, y) !== Math.hypot(x, y)) return false;
  }
  return true;
}
const SAME = sameAsHypot(), hypot3 = SAME ? kahan3 : Math.hypot, hypot2 = SAME ? kahan2 : Math.hypot;

// hypot3(...) > lim (the limit's square keeps its sign: any length is longer than a limit below zero)
function longer3(dx, dy, dz, lim) {
  const d2 = dx * dx + dy * dy + dz * dz, l2 = lim * Math.abs(lim);
  return d2 < l2 * UNDER ? false : d2 > l2 * OVER ? true : hypot3(dx, dy, dz) > lim;
}
function longer2(dx, dz, lim) {
  const d2 = dx * dx + dz * dz, l2 = lim * Math.abs(lim);
  return d2 < l2 * UNDER ? false : d2 > l2 * OVER ? true : hypot2(dx, dz) > lim;
}

// how many nodes the strand runs on from node k (dir -1: back, +1: on), counted up to 4
function piece(link, k, dir) {
  let n = 1;
  while (n < 4 && (dir < 0 ? k > 0 && link[k - 1] : link[k])) { k += dir; n++; }
  return n;
}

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
  let touched = new Int32Array(4096), nt = 0;      // those that touched in the last fixed step
  // of the candidates, those near enough to touch soon (their places in cI and cJ, in order), where the nodes were and how
  // thick when these were picked, and the list of all candidates in the same form
  let near = new Int32Array(4096), nn = 0, nearGood = false, every = Int32Array.from(near, (_, k) => k);
  const xn = new Float64Array(3 * cap), halfN = new Float64Array(cap);
  const room2 = new Float64Array(cap);     // how far (squared) each may be from there: less, the thicker it has grown since
  // the hash grid
  const HS = 4096, cellStart = new Int32Array(HS + 1), cellOf = new Int32Array(cap), sorted = new Int32Array(cap), fill = new Int32Array(HS);
  const hashX = new Int32Array(cap), hashY = new Int32Array(cap), hashZ = new Int32Array(cap), seen = new Int32Array(cap);
  const half = new Float64Array(cap), reachOf = new Float64Array(cap);   // half-height of the strand at each node, and how far it touches
  // values worked out again only when what they come from changes: a power of the wear of each link, how stiff each node
  // is against bending (from its radius), and each weld's stiffness and strength (from its damage and its band's giving way)
  const linkWorn = new Float64Array(cap).fill(-1), linkPow = new Float64Array(cap);
  const rod = E * P.bend * Math.PI, rodOf = r => rod * Math.max(r, 0.2) ** 4 / 4, rodAt = new Float64Array(cap).fill(rodOf(0));
  const weldD = new Float64Array(cap * B).fill(-1), weldG = new Float64Array(cap * B), weldE = new Float64Array(cap * B),
    weldWeak = new Float64Array(cap * B), weldSoft = new Float64Array(cap * B), weldSnap = new Float64Array(cap * B);
  const parent = new Int32Array(cap), held = new Uint8Array(cap), drop = new Uint8Array(cap);

  // what a renderer (and a scorer) reads
  const out = {
    pos: new Float32Array(3 * cap), radius: new Float32Array(cap), squash: new Float32Array(cap).fill(1),
    state: new Uint8Array(cap), head: new Uint8Array(cap), born: new Float32Array(cap), vol: new Float32Array(cap),
  };

  const born = out.born;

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
      if (r !== rad[i]) { rad[i] = r; rodAt[i] = rodOf(r); }
    }
  }
  // the link's rest length: what the strand has been drawn out or pushed together to (the small elastic part left out)
  function linkLen(i) { return l0[i]; }
  // wear to the power fatigueShape, for the link i joins to i+1
  function wornPow(i, wn) {
    if (linkWorn[i] !== wn) { linkWorn[i] = wn; linkPow[i] = wn ** P.fatigueShape; }
    return linkPow[i];
  }

  // A viscoplastic element: the rest length creeps while the elastic stress passes the yield stress.
  // What the age of the paste makes of it, from the time its node left the nozzle (of an element's two ends, the younger):
  // - yieldOf: its yield strain
  // - weldOf: that of a weld between two turns: as weak as fresh paste when laid, it sets to a yield stress of its own
  //   (as a strain of its spring)
  // - relaxOf, relaxWeldOf: the share of the strain past yield a creeping element (the paste, a weld) gives up in one
  //   substep. Stepped explicitly and capped at all of it (viscousThread 0), fresh paste (its 3 mu / E well under a
  //   substep) gives up all of it every substep and carries no viscous stress at all. The spring (E) and the dashpot
  //   (3 mu) in series stepped implicitly (viscousThread 1) carry, strained at a steady rate, 3 mu times that rate past
  //   yield: the viscous thread
  // The clock stands still within a fixed step, so they are worked out once a step for every node (ages), and for a node
  // born in the middle of one as it is born (ageOf).
  // `aged` is the place last looked at: a node with the same birth time as that place's is looked up there and not at its
  // own. Only across steps does it matter: the first node asked for in a step, if born when the last one asked for in the
  // step before was, still gets the values of the step before, and the results depend on it. So those are kept, in place `cap`.
  // (The loops below do this lookup in place, `if (born[i] !== ageBorn[at]) at = i`: they run too often for a call.)
  let aged = cap;
  const ageBorn = new Float64Array(cap + 1).fill(-1), yieldOf = new Float64Array(cap + 1), weldOf = new Float64Array(cap + 1),
    relaxOf = new Float64Array(cap + 1), relaxWeldOf = new Float64Array(cap + 1);
  function keepAged() { for (const of of [ageBorn, yieldOf, weldOf, relaxOf, relaxWeldOf]) of[cap] = of[aged]; aged = cap; }
  function ages() {
    keepAged();
    for (let i = 0; i < count; i++) ageOf(i);
  }
  function ageOf(i) {
    const b = born[i], twin = i > 0 && born[i - 1] === b;     // (born together with the one before: the same again)
    ageBorn[i] = b;
    if (twin) { yieldOf[i] = yieldOf[i - 1]; weldOf[i] = weldOf[i - 1]; relaxOf[i] = relaxOf[i - 1]; relaxWeldOf[i] = relaxWeldOf[i - 1]; return; }
    const fresh = Math.exp(-(time - b) / P.setting), mu = 3 * (P.viscosity + (P.viscosityFresh - P.viscosity) * fresh);
    yieldOf[i] = (P.yieldStress + (P.yieldFresh - P.yieldStress) * fresh) / E;
    weldOf[i] = (P.weldYield + (P.weldFresh - P.weldYield) * fresh) / Eb;
    relaxOf[i] = relax(mu); relaxWeldOf[i] = relax(mu * P.weldViscosity);
  }
  function relax(mu) {
    const eh = E * h, was = Math.min(1, eh / mu);
    return was + (eh / (eh + mu) - was) * P.viscousThread;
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
    born[i] = time; if (i === aged) keepAged(); ageOf(i);
    if (prev >= 0) {
      link[prev] = 1; l0[prev] = hypot3(x[a] - x[3 * prev], x[a + 1] - x[3 * prev + 1], x[a + 2] - x[3 * prev + 2]);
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
    const a = 3 * i, y = x[a + 1], rho = hypot2(x[a], x[a + 2]);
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
    const sp = hypot3(v1[0], v1[1], v1[2]);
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

    if (dirty || moved(MARGIN / 2)) broadPhase(); else cTouch.fill(0, 0, nc);
    radii();
    ages();
    x0.set(x.subarray(0, 3 * count));
    for (let s = 0; s < S; s++) substep(N0, N1, (s + 1) / S);
    time = t1; cone = c1;
    afterStep(N1);
  }

  function substep(N0, N1, u) {
    const N = [N0[0] + (N1[0] - N0[0]) * u, N0[1] + (N1[1] - N0[1]) * u, N0[2] + (N1[2] - N0[2]) * u];
    predict();
    push(N);
    links();
    bends();
    welds();
    grips();
    contacts();
    walls(N);
  }

  function predict() {
    const n = count, pinned = pin, gy = -g * h2, vmax = P.maxSpeed * h, dampSet = 1 - P.settleDamp * h, dampAir = 1 - P.airDamp * h;
    const floor = P.floor, fall = P.slump * h;
    // just after the pour (for slumpTime, and not once the cream has come to rest), cream left out over nothing (not
    // borne: looseness) is brought down onto what is under it: soft serve does not stand over a hollow, but its welds
    // and its set strand would hold such a stretch out
    const slumping = P.slump > 0 && flow === 0 && pin < 0 && !settled && time - poured < P.slumpTime;
    for (let i = 0; i < n; i++) {
      if (i === pinned) continue;
      const a = 3 * i, xa = x[a], ya = x[a + 1], za = x[a + 2];
      if (st[i] === LOST && ya <= floor) { q[a] = xa; q[a + 1] = ya; q[a + 2] = za; continue; }
      const damp = st[i] === SET ? dampSet : dampAir;
      let vx = (xa - q[a]) * damp, vy = (ya - q[a + 1]) * damp, vz = (za - q[a + 2]) * damp;
      if (longer3(vx, vy, vz, vmax)) { const v = hypot3(vx, vy, vz); vx *= vmax / v; vy *= vmax / v; vz *= vmax / v; }
      q[a] = xa; q[a + 1] = ya; q[a + 2] = za;
      x[a] = xa + vx; x[a + 1] = ya + (vy + gy); x[a + 2] = za + vz;
      // (at least so fast: cream already coming down faster, as a leaning stack gives way, is left to gravity)
      if (slumping && st[i] === SET && !borne[i]) x[a + 1] = Math.min(x[a + 1], ya - fall);
    }
  }

  function push(N) {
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
  }

  // the strand's links (stretch), each a creeping element: an XPBD distance constraint toward the rest length l0
  function links() {
    const n = count, drawn = P.linkTension / E, rimR = CONE.rimR, pinV = pinVol(), shape = P.fatigueShape;
    let at = aged;
    for (let i = 0; i + 1 < n; i++) {
      if (!link[i]) continue;
      const v = i + 1 === pin ? Math.max(0.5 * (pinV + vol[i]), 0.02 * V0) : Math.max(0.5 * (vol[i] + vol[i + 1]), 0.15 * V0);
      const a = 3 * i, rest = l0[i], wi = inv[i], wj = inv[i + 1], w = wi + wj;
      let L = rest;
      if (w !== 0) {
        const xa = x[a], ya = x[a + 1], za = x[a + 2], xb = x[a + 3], yb = x[a + 4], zb = x[a + 5];
        const dx = xb - xa, dy = yb - ya, dz = zb - za, d = hypot3(dx, dy, dz);
        if (d < 1e-9) L = d;
        else {
          const soft = rest * rest / (E * v) / h2, dl = -(d - rest) / (w + soft), nx = dx / d, ny = dy / d, nz = dz / d, mi = wi * dl, mj = wj * dl;
          x[a] = xa - mi * nx; x[a + 1] = ya - mi * ny; x[a + 2] = za - mi * nz;
          x[a + 3] = xb + mj * nx; x[a + 4] = yb + mj * ny; x[a + 5] = zb + mj * nz;
          L = d + (w * dl);
        }
      }
      // worked to fatigue, the strand itself yields sooner too: a hanging stretch of it draws out under its own weight
      const wn = Math.max(worn[i], worn[i + 1]);
      if (linkWorn[i] !== wn) { linkWorn[i] = wn; linkPow[i] = wn ** shape; }
      const weak = wn > 0 ? 1 - (1 - P.fatigueLink) * linkPow[i] : 1;
      // strand hanging over the rim, with nothing under it, is drawn out by its own weight: paste pulled along the
      // strand gives at a lower stress than pressed or sheared (it draws out and necks)
      // (a bead or two at the strand's end is not drawn out: it hangs on as a drop)
      const over = L > rest && Math.min(x[a + 1], x[a + 4]) < 0
        && !(Math.max(x[a] * x[a] + x[a + 2] * x[a + 2], x[a + 3] * x[a + 3] + x[a + 5] * x[a + 5]) < rimR * rimR * UNDER)
        && Math.max(hypot2(x[a], x[a + 2]), hypot2(x[a + 3], x[a + 5])) > rimR
        && (x[a + 1] < x[a + 4] ? piece(link, i, -1) : piece(link, i + 1, 1)) > 3;
      if (born[i + 1] !== ageBorn[at]) at = i + 1;
      const eps = (L - rest) / rest, ey = (over ? Math.min(yieldOf[at], drawn) : yieldOf[at]) * weak;
      if (!(Math.abs(eps) - ey <= 0)) l0[i] = rest + Math.sign(eps) * ((Math.abs(L - rest) - ey * rest) * relaxOf[at]);
    }
    aged = at;
  }

  // bending: the strand is a rod of its own radius, I = pi r^4 / 4; its bend at a node is the second difference
  // of the positions, held to a rest bend that creeps once the stress at the strand's skin passes yield
  // (inside the heap the bonds hold the shape, and the bend is left to them: the two would only fight)
  function bends() {
    const n = count;
    let at = aged;
    for (let i = 1; i + 1 < n; i++) {
      if (!link[i - 1] || !link[i] || deg[i] > 1) continue;
      const a = 3 * i, wa = inv[i - 1], wb = inv[i], wc = inv[i + 1], w = wa + 4 * wb + wc;
      if (w === 0) continue;
      const len = 0.5 * (l0[i - 1] + l0[i]), r = Math.max(rad[i], 0.2), len2 = len * len;
      const soft = len2 * len / rodAt[i] / h2;
      const cx = x[a - 3] - 2 * x[a] + x[a + 3] - kap[a], cy = x[a - 2] - 2 * x[a + 1] + x[a + 4] - kap[a + 1], cz = x[a - 1] - 2 * x[a + 2] + x[a + 5] - kap[a + 2];
      const f = -1 / (w + soft), fa = wa * f, fb = 2 * wb * f, fc = wc * f, kept = 1 + w * f;
      x[a - 3] += fa * cx; x[a - 2] += fa * cy; x[a - 1] += fa * cz;
      x[a] -= fb * cx; x[a + 1] -= fb * cy; x[a + 2] -= fb * cz;
      x[a + 3] += fc * cx; x[a + 4] += fc * cy; x[a + 5] += fc * cz;
      if (born[i + 1] !== ageBorn[at]) at = i + 1;
      const ey = yieldOf[at];
      if (Math.sqrt(cx * cx + cy * cy + cz * cz) * kept * r < ey * len2 * UNDER) continue;    // well under yield
      const strain = hypot3(cx, cy, cz) * kept * r / len2;
      if (strain > ey) {
        const m = (1 - ey / strain) * relaxOf[at] * kept;
        kap[a] += cx * m; kap[a + 1] += cy * m; kap[a + 2] += cz * m;
      }
    }
    aged = at;
  }

  // bonds between touching turns
  function welds() {
    // the weld tires only while it is left to itself: not while cream is still pouring on (the flow is on or the strand
    // still hangs from the nozzle), where the working is the pour's own
    const n = count, tiring = P.fatigue > 0 && flow === 0 && pin < 0, mem = Math.min(1, h / P.fatigueMemory);
    const yLoose = P.yieldFresh / Eb, beta = P.viscous, tireAt = P.fatigueStress;
    const shape = P.fatigueShape, softer = 1 - P.fatigueStiff, weaker = 1 - P.fatigueYield;
    let at = aged;
    for (let i = 0; i < n; i++) {
      if (!deg[i]) continue;
      const a = 3 * i, wi = inv[i];
      for (let s = i * B, end = s + B; s < end; s++) {
        const j = bTo[s]; if (j < 0) continue;
        const r3 = 3 * s, b = 3 * j, wj = inv[j], w = wi + wj, len = bLen[s];
        if (w === 0) continue;
        let xa = x[a], ya = x[a + 1], za = x[a + 2], xb = x[b], yb = x[b + 1], zb = x[b + 2];
        const cx = xb - xa - bR[r3], cy = yb - ya - bR[r3 + 1], cz = zb - za - bR[r3 + 2];
        // a tired weld is softer and yields (and snaps) sooner, continuously with its damage
        const d = dmg[s], gave = Math.max(give[i], give[j]);
        if (weldD[s] !== d || weldG[s] !== gave) {
          const g = Math.max(d ** shape, P.leanWeld * gave), Ed = Eb * (1 - softer * g);
          weldD[s] = d; weldG[s] = gave; weldE[s] = Ed;
          weldWeak[s] = (1 - weaker * g) * Eb / Ed;
          weldSoft[s] = len / (Ed * P.bondArea) / h2;
          weldSnap[s] = P.snap * len * (1 - weaker * g);
        }
        const Ed = weldE[s], snapAt = weldSnap[s];
        const f = 1 / (w + weldSoft[s]), fi = wi * f, fj = wj * f;
        xa += fi * cx; ya += fi * cy; za += fi * cz;
        xb -= fj * cx; yb -= fj * cy; zb -= fj * cz;
        // what strain is left: past yield, the rest offset creeps after it
        if (born[j] !== ageBorn[at]) at = j;
        const lz = Math.max(loose[i], loose[j]), wy = weldOf[at], sh = 1 - w * f;
        const ey = (wy - (wy - Math.min(wy, yLoose)) * lz) * weldWeak[s];
        const about = Math.sqrt(cx * cx + cy * cy + cz * cz) * sh;       // (to rounding: enough to see it is well under yield)
        let off = 0, left = 0, yields = false;
        if (!(about < ey * len * UNDER && about * Ed < snapAt * UNDER)) {
          off = hypot3(cx, cy, cz); left = off * sh; yields = left / len - ey > 0;
          // pulled faster than the paste can flow, the stress runs far past yield and the bond snaps
          if (left * Ed > snapAt) { bFlow[s] = Infinity; x[a] = xa; x[a + 1] = ya; x[a + 2] = za; x[b] = xb; x[b + 1] = yb; x[b + 2] = zb; continue; }
        }
        // fatigue: the swings past the fatigue stress about where the weld has been lately, counted as the stress travelled
        // over the size of the swing (so a cycle counts about the same, hard or not so hard; a steady load does not count)
        const ex0 = cx * sh, ey0 = cy * sh, ez0 = cz * sh;
        const mx = bM[r3] + (ex0 - bM[r3]) * mem, my = bM[r3 + 1] + (ey0 - bM[r3 + 1]) * mem, mz = bM[r3 + 2] + (ez0 - bM[r3 + 2]) * mem;
        bM[r3] = mx; bM[r3 + 1] = my; bM[r3 + 2] = mz;
        if (tiring) {
          const sx = ex0 - mx, sy = ey0 - my, sz = ez0 - mz;
          if (!(Math.sqrt(sx * sx + sy * sy + sz * sz) * Ed < tireAt * len * UNDER)) {
            const swing = hypot3(sx, sy, sz), over = swing / len * Ed / tireAt - 1;
            if (over > 0) {
              const dn = Math.min(1, d + P.fatigue * Math.min(1, over / P.fatigueRamp) * hypot3(ex0 - bE[r3], ey0 - bE[r3 + 1], ez0 - bE[r3 + 2]) / swing);
              dmg[s] = dn; if (dn > worn[i]) worn[i] = dn; if (dn > worn[j]) worn[j] = dn;
            }
          }
        }
        bE[r3] = ex0; bE[r3 + 1] = ey0; bE[r3 + 2] = ez0;
        if (yields) {
          // (the weld flows as fast as the paste would at the same strain: its softness is in the spring, not the flow)
          const m = (left - ey * len) * relaxWeldOf[at] / (left || 1) * sh;
          bR[r3] += cx * m; bR[r3 + 1] += cy * m; bR[r3 + 2] += cz * m;
          bFlow[s] += Math.abs(m) * off / (sh || 1);
        }
        // the paste's viscosity between two nodes that touch: part of their relative motion this substep is taken away
        const fv = beta / w, vi = wi * fv, vj = wj * fv;
        const rx = (xa - q[a]) - (xb - q[b]), ry = (ya - q[a + 1]) - (yb - q[b + 1]), rz = (za - q[a + 2]) - (zb - q[b + 2]);
        x[a] = xa - vi * rx; x[a + 1] = ya - vi * ry; x[a + 2] = za - vi * rz;
        x[b] = xb + vj * rx; x[b + 1] = yb + vj * ry; x[b + 2] = zb + vj * rz;
      }
    }
    aged = at;
  }

  // grips on the cone: a creeping spring to a point fixed on the cone
  function grips() {
    const n = count, ag = 0.5 / (E * P.gripArea) / h2, yieldD = epsY * 0.5;
    for (let i = 0; i < n; i++) {
      if (!grip[i]) continue;
      const a = 3 * i, w = inv[i];
      const dx = x[a] - gp[a], dy = x[a + 1] - gp[a + 1], dz = x[a + 2] - gp[a + 2], d = hypot3(dx, dy, dz);
      if (d < 1e-9) continue;
      const dl = d / (w + ag), nx = dx / d, ny = dy / d, nz = dz / d;
      x[a] -= w * dl * nx; x[a + 1] -= w * dl * ny; x[a + 2] -= w * dl * nz;
      const left = d - w * dl;
      if (left > yieldD) {      // the grip slides: its point creeps after the node
        const m = Math.min(E * (left / 0.5 - epsY) / mu3 * 0.5 * h, left - yieldD);
        gp[a] += nx * m; gp[a + 1] += ny * m; gp[a + 2] += nz * m;
        // the point creeps along the cone, never away from it: it stays where a node there would touch the wall (else it
        // could follow the cream out into the cone's empty middle and hold it up there)
        const rho = hypot2(gp[a], gp[a + 2]);
        let t = ((rho - wA[0]) * wdx + (gp[a + 1] - wA[1]) * wdy) / wlen2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cr = wA[0] + wdx * t, cy = wA[1] + wdy * t, dr = rho - cr, dy = gp[a + 1] - cy, most = halfWall + rad[i] * sq[i] * P.contact;
        if (longer2(dr, dy, most)) {
          const k = most / hypot2(dr, dy), nr = cr + dr * k, ux = rho > 1e-9 ? gp[a] / rho : 1, uz = rho > 1e-9 ? gp[a + 2] / rho : 0;
          gp[a] = ux * nr; gp[a + 1] = cy + dy * k; gp[a + 2] = uz * nr;
        }
      }
    }
  }

  // Turns pressing on each other. Two strands of paste pressed together flatten where they meet, and the patch grows
  // with the pressing: a plastic indentation whose force goes as hardness x patch area, with the patch area about
  // pi x radius x overlap. So a contact is a soft spring, stiffer for fatter strands; they slide only against friction.
  // Most candidates stay apart for many substeps: only those within NEAR of touching are looked at, as long as no node has
  // used up its half of that (by moving, or by growing thicker) since they were picked. As soon as one has, here or in the
  // middle of the pass, the pass goes on over all the candidates: no pair that touches is ever left out, or out of turn.
  const NEAR = 0.1, SPARE = 0.499 * NEAR;
  function nearHolds() {
    for (let i = 0; i < count; i++) {
      if (cellOf[i] < 0) continue;
      const a = 3 * i, dx = x[a] - xn[a], dy = x[a + 1] - xn[a + 1], dz = x[a + 2] - xn[a + 2];
      const left = SPARE - Math.max(0, half[i] - halfN[i]) * P.contact;
      if (!(left > 0 && dx * dx + dy * dy + dz * dz < left * left)) return false;
      room2[i] = left * left;
    }
    return true;
  }
  function pickNear() {
    nn = 0; nearGood = true;
    xn.set(x.subarray(0, 3 * count)); halfN.set(half.subarray(0, count)); room2.fill(SPARE * SPARE, 0, count);
    const n = nc, I = cI, J = cJ, to = near, share = P.contact;
    for (let k = 0; k < n; k++) {
      const i = I[k], j = J[k], a = 3 * i, b = 3 * j, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2];
      const reach = (half[i] + half[j]) * share + NEAR;
      if (!(dx * dx + dy * dy + dz * dz > reach * reach)) to[nn++] = k;
    }
  }
  function contacts() {
    const I = cI, J = cJ, touch = cTouch, share = P.contact, beta = P.viscous, rub = P.friction, hard = P.firm * Math.PI;
    for (let i = 0; i < count; i++) half[i] = rad[i] * sq[i];
    if (!nearGood || !nearHolds()) pickNear();
    let list = near, n = nn;
    // the pairs come in runs of the same i
    for (let p = 0; p < n;) {
      const i = I[list[p]], a = 3 * i, wi = inv[i], ri = half[i], qx = q[a], qy = q[a + 1], qz = q[a + 2];
      let xa = x[a], ya = x[a + 1], za = x[a + 2];
      for (; p < n; p++) {
        const k = list[p];
        if (I[k] !== i) break;
        const j = J[k], b = 3 * j, rj = half[j], reach = (ri + rj) * share;
        let xb = x[b], yb = x[b + 1], zb = x[b + 2];
        const dx = xb - xa, dy = yb - ya, dz = zb - za;
        if (dx * dx + dy * dy + dz * dz > reach * reach * OVER) continue;      // clearly apart, as most pairs are
        const wj = inv[j], w = wi + wj;
        if (w === 0) continue;
        const d = hypot3(dx, dy, dz);
        if (d < 1e-9) continue;
        // the reach of a flattened strand is taken as its half-height all round (a contact must push along the line
        // between the two middles, or it would set the pair spinning)
        const C = d - reach;
        if (C >= 0) continue;
        const nx = dx / d, ny = dy / d, nz = dz / d;
        touch[k] = 1;
        // the paste's viscosity, as between welded turns
        const qxb = q[b], qyb = q[b + 1], qzb = q[b + 2];
        const fv = beta / w, vi = wi * fv, vj = wj * fv;
        const rx = (xa - qx) - (xb - qxb), ry = (ya - qy) - (yb - qyb), rz = (za - qz) - (zb - qzb);
        xa -= vi * rx; ya -= vi * ry; za -= vi * rz;
        xb += vj * rx; yb += vj * ry; zb += vj * rz;
        const at = 1 / (hard * (ri * rj / (ri + rj))) / h2, dl = -C / (w + at), pi = wi * dl, pj = wj * dl;
        xa -= pi * nx; ya -= pi * ny; za -= pi * nz;
        xb += pj * nx; yb += pj * ny; zb += pj * nz;
        // friction: undo part of the sideways slip this substep
        let tx = (xa - qx) - (xb - qxb), ty = (ya - qy) - (yb - qyb), tz = (za - qz) - (zb - qzb);
        const tn = tx * nx + ty * ny + tz * nz; tx -= tn * nx; ty -= tn * ny; tz -= tn * nz;
        const tl = hypot3(tx, ty, tz);
        if (tl > 1e-12) {
          const f = Math.min(tl / w, rub * dl) / tl, fi = wi * f, fj = wj * f;
          xa -= fi * tx; ya -= fi * ty; za -= fi * tz;
          xb += fj * tx; yb += fj * ty; zb += fj * tz;
        }
        x[b] = xb; x[b + 1] = yb; x[b + 2] = zb;
        if (nearGood) {
          const ax = xa - xn[a], ay = ya - xn[a + 1], az = za - xn[a + 2], bx = xb - xn[b], by = yb - xn[b + 1], bz = zb - xn[b + 2];
          if (!(ax * ax + ay * ay + az * az < room2[i] && bx * bx + by * by + bz * bz < room2[j])) { nearGood = false; list = every; n = nc; p = k; }
        }
      }
      x[a] = xa; x[a + 1] = ya; x[a + 2] = za;
    }
  }

  // the cone's wall and rim, the nozzle's cap and the floor where spilt cream ends up
  function walls(N) {
    const pinArc = pin >= 0 ? arc[pin] : 0, pinSid = pin >= 0 ? sid[pin] : -1, n = count, pinned = pin;
    const Nx = N[0], Ny = N[1], Nz = N[2], Ax = wA[0], Ay = wA[1], share = P.contact;
    for (let i = 0; i < n; i++) {
      if (i === pinned) continue;
      const a = 3 * i;
      if (st[i] === LOST) { if (x[a + 1] < P.floor) x[a + 1] = P.floor; continue; }
      const r = rad[i], s = sq[i], rc = r * s * share, reach = rc + halfWall;
      // the wall
      const px = x[a], pz = x[a + 2], py = x[a + 1];
      // clearly out of its reach (with its distance from the axis only good to rounding), it only notes which side it is on
      const far = Math.sqrt(px * px + pz * pz), along = ((far - Ax) * wdx + (py - Ay) * wdy) / wlen2, within = along > 0 && along < 1;
      const v = along < 0 ? 0 : along > 1 ? 1 : along, gr = far - (Ax + wdx * v), gy = py - (Ay + wdy * v);
      if (Math.abs(along) > 1e-9 && Math.abs(along - 1) > 1e-9 && gr * gr + gy * gy > reach * reach * OVER + 1e-9) side[i] = within ? (gr * outR + gy * outY > 0 ? 1 : -1) : 0;
      else {
        const rho = hypot2(px, pz);
        let t = ((rho - Ax) * wdx + (py - Ay) * wdy) / wlen2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = Ax + wdx * t, cy = Ay + wdy * t, inSeg = t > 0 && t < 1;
        let nr = rho - cx, ny = py - cy;
        const d = hypot2(nr, ny), sd = nr * outR + ny * outY;     // sd > 0: outside the cone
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
            const tx = mx - mn * nxx, ty = my - mn * ny, tz = mz - mn * nzz, tl = hypot3(tx, ty, tz);
            if (tl > 1e-12) { const f = Math.min(1, P.friction * push / tl); x[a] -= f * tx; x[a + 1] -= f * ty; x[a + 2] -= f * tz; }
            // cream takes hold of the cone only on the inside and on top of the rim: on the outside of the cone, where it
            // hangs off rather than lies on it, it only rubs (and tired cream does not take hold at all)
            // (on the rim, only where its middle is still over the rim, not out past its outer edge)
            const onto = inSeg ? side[i] < 0 || (!side[i] && sd < 0) : ny > P.gripTop && rho <= CONE.rimR;
            if (onto && !grip[i] && !(worn[i] > 0 && side[i] > 0)) { grip[i] = 1; gp[a] = x[a]; gp[a + 1] = x[a + 1]; gp[a + 2] = x[a + 2]; }
          }
        }
      }
      // the cap round the opening (a short cylinder from the opening up); the strand just pushed out passes through its hole
      if (sid[i] === pinSid && pinArc - arc[i] < 2 * NOZZLE.r) continue;
      const oy = x[a + 1], rv = rc, rh = rc;
      if (!(oy > Ny - rv && oy < Ny + NOZZLE.bodyH + rv)) continue;
      const ox = x[a] - Nx, oz = x[a + 2] - Nz, orho = hypot2(ox, oz);
      if (orho < NOZZLE.bodyR + rh) {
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

  // has any node gone further than `lim` since the pairs were last found
  function moved(lim) {
    const l2 = lim * lim;
    for (let i = 0; i < count; i++) {
      if (cellOf[i] < 0) continue;
      const a = 3 * i, dx = x[a] - xb[a], dy = x[a + 1] - xb[a + 1], dz = x[a + 2] - xb[a + 2], d = dx * dx + dy * dy + dz * dz;
      if (d < l2 * UNDER) continue;
      if (d > l2 * OVER || Math.sqrt(dx ** 2 + dy ** 2 + dz ** 2) > lim) return true;
    }
    return false;
  }
  // find the pairs of nodes near enough to touch before any of them can move half the margin
  function broadPhase() {
    dirty = false; nearGood = false;
    xb.set(x.subarray(0, 3 * count));
    const n = count;
    let rmax = 0;
    for (let i = 0; i < n; i++) { const r = reachOf[i] = rad[i] * sq[i] * P.contact; if (r > rmax) rmax = r; }
    // arc length along each strand, to leave out the nodes that are simply the next bit of the same strand
    let s = 0;
    for (let i = 0; i < n; i++) {
      if (i === 0 || !link[i - 1]) { s++; arc[i] = 0; } else arc[i] = arc[i - 1] + l0[i - 1];
      sid[i] = s;
    }
    const cell = Math.max(1, 2 * rmax + MARGIN);
    // a cell's place in the table: its three whole coordinates each times a large odd number, mixed; so the next cell
    // along an axis is that number further on
    const KX = 73856093, KY = 19349663, KZ = 83492791, MASK = HS - 1;
    cellStart.fill(0);
    for (let i = 0; i < n; i++) {
      const a = 3 * i;
      if (st[i] === LOST || i === pin) { cellOf[i] = -1; continue; }
      const hx = Math.imul(Math.floor(x[a] / cell), KX), hy = Math.imul(Math.floor(x[a + 1] / cell), KY), hz = Math.imul(Math.floor(x[a + 2] / cell), KZ);
      const k = (hx ^ hy ^ hz) & MASK;
      hashX[i] = hx; hashY[i] = hy; hashZ[i] = hz;
      cellOf[i] = k; cellStart[k + 1]++;
    }
    for (let k = 0; k < HS; k++) cellStart[k + 1] += cellStart[k];
    fill.set(cellStart.subarray(0, HS));
    for (let i = 0; i < n; i++) if (cellOf[i] >= 0) sorted[fill[cellOf[i]]++] = i;
    // each cell lists its nodes in order, and the nodes are gone through in order: moving a cell's start on past each
    // node as its turn comes leaves only the later ones to look at
    fill.set(cellStart.subarray(0, HS));
    seen.fill(-1, 0, n);
    nc = 0;
    for (let i = 0; i < n; i++) {
      if (cellOf[i] < 0) continue;
      fill[cellOf[i]]++;
      const a = 3 * i, xa = x[a], ya = x[a + 1], za = x[a + 2], hx = hashX[i], hy = hashY[i], hz = hashZ[i];
      const ri = reachOf[i], si = sid[i], ai = arc[i], radi = rad[i];
      // (a place that is no number has no next cell)
      const nextX = Number.isFinite(xa) ? KX : 0, nextY = Number.isFinite(ya) ? KY : 0, nextZ = Number.isFinite(za) ? KZ : 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const hxy = (hx + dx * nextX) ^ (hy + dy * nextY);
        for (let dz = -1; dz <= 1; dz++) {
          const k = (hxy ^ (hz + dz * nextZ)) & MASK;
          for (let m = fill[k], end = cellStart[k + 1]; m < end; m++) {
            const j = sorted[m], b = 3 * j;
            const ex = x[b] - xa, ey = x[b + 1] - ya, ez = x[b + 2] - za, reach = ri + reachOf[j] + MARGIN;
            if (ex * ex + ey * ey + ez * ez > reach * reach) continue;
            if (si === sid[j] && Math.abs(arc[j] - ai) < 1.2 * (radi + rad[j])) continue;
            // the hash may list a cell twice (collisions): skip a pair already taken
            if (seen[j] === i) continue;
            seen[j] = i;
            if (nc >= cI.length) grow();
            cI[nc] = i; cJ[nc] = j; cTouch[nc] = 0; nc++;
          }
        }
      }
    }
  }
  function grow() {
    const n = cI.length * 2, a = new Int32Array(n), b = new Int32Array(n), c = new Uint8Array(n);
    a.set(cI); b.set(cJ); c.set(cTouch); cI = a; cJ = b; cTouch = c; touched = new Int32Array(n);
    near = new Int32Array(n); every = Int32Array.from(near, (_, k) => k);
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
    const a = 3 * i, b = 3 * j, d = hypot3(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]);
    const s = i * B + free;
    bTo[s] = j; bLen[s] = d; bFlow[s] = 0; dmg[s] = Math.max(worn[i], worn[j]); weldD[s] = -1; deg[i]++; deg[j]++;
    bR[3 * s] = x[b] - x[a]; bR[3 * s + 1] = x[b + 1] - x[a + 1]; bR[3 * s + 2] = x[b + 2] - x[a + 2];
    bE.fill(0, 3 * s, 3 * s + 3); bM.fill(0, 3 * s, 3 * s + 3);
  }
  function unbond(s) { const i = Math.floor(s / B), j = bTo[s]; bTo[s] = -1; deg[i]--; deg[j]--; }

  const columnOf = p => Math.min(COLS - 1, Math.max(0, Math.floor(p / COLW + COLS / 2)));     // along x or z
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const unite = (i, j) => { const a = find(i), b = find(j); if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; } };

  // has the node at x[a] gone at 0.5 cm/s or more over the fixed step
  function quick(a) {
    const dx = x[a] - x0[a], dy = x[a + 1] - x0[a + 1], dz = x[a + 2] - x0[a + 2], d2 = dx * dx + dy * dy + dz * dz, l2 = 0.25 * H * H;
    return d2 < l2 * UNDER ? false : d2 > l2 * OVER ? true : hypot3(dx, dy, dz) / H >= 0.5;
  }

  function afterStep(N) {
    bondAndTear();
    partThin();
    letGo(N);
    findHeld();
    const air = settle();
    leanBands();
    looseness();
    comeToRest(air);
  }

  // new bonds where turns touch; torn bonds and grips go
  function bondAndTear() {
    nt = 0;
    for (let k = 0; k < nc; k++) if (cTouch[k]) touched[nt++] = k;
    for (let t = 0; t < nt; t++) bond(cI[touched[t]], cJ[touched[t]]);
    for (let i = 0; i < count; i++) {
      if (!deg[i]) continue;
      for (let k = 0; k < B; k++) {
        const s = i * B + k, j = bTo[s]; if (j < 0) continue;
        if (st[j] === LOST || st[i] === LOST || bFlow[s] > bLen[s] * P.bondTear) { unbond(s); continue; }
        // a weld is two turns pressed into one: once it has crept open (not just sprung) further apart than they lay when
        // it was made, what is left between them is a neck too short and thin to hold, and it parts (or a bead would
        // hang off the cream across a gap)
        const r3 = 3 * s, gx = bR[r3], gy = bR[r3 + 1], gz = bR[r3 + 2], most = bLen[s] + P.weldGap;
        if (gx * gx + gy * gy + gz * gz < most * Math.abs(most) * UNDER) continue;
        if (hypot3(gx, gy, gz) - bLen[s] > P.weldGap) unbond(s);
      }
    }
    for (let i = 0; i < count; i++) {
      if (!grip[i]) continue;
      const a = 3 * i;
      // (and the grip's point creeps after the cream: once it has crept off the cone, out past the rim's outer edge, the
      // cream has been drawn off what held it and lets go, or it would be held out in the air)
      if (longer3(x[a] - gp[a], x[a + 1] - gp[a + 1], x[a + 2] - gp[a + 2], P.gripTear) || (worn[i] > 0 && side[i] > 0)
        || longer2(gp[a], gp[a + 2], CONE.rimR)) grip[i] = 0;
    }
  }

  function partThin() {
    // a strand necked too thin parts (once the pour is over, a piece falling free goes on falling as one: it is not followed
    // closely enough to tell where it would draw thin)
    // once the pour is over, a strand does not part where it would leave a bead or two on their own: a stub that short
    // draws back into the strand it hangs from rather than being drawn out to a neck
    const settledOn = flow === 0 && pin < 0;
    for (let i = 0; i + 1 < count; i++) {
      if (!link[i] || i === pin || i + 1 === pin) continue;
      // cream that fell off falls as one piece, but it is not drawn out into a long thread either: a link of it pulled
      // past lostSpan (one end lying on the floor, the other caught up on the cone) parts
      if ((st[i] === LOST || st[i + 1] === LOST) && hypot3(x[3 * i + 3] - x[3 * i], x[3 * i + 4] - x[3 * i + 1], x[3 * i + 5] - x[3 * i + 2]) > P.lostSpan) { link[i] = 0; dirty = true; continue; }
      if (settledOn && st[i] !== SET && st[i + 1] !== SET) continue;
      const v = 0.5 * (vol[i] + vol[i + 1]);
      // tired cream the cone still holds tears at a fatter neck; once falling free, a strand parts only where drawn thin
      // (but never fatter than most of what the strand is there as laid, so a thin end drawn to a point keeps it)
      const wn = st[i] === SET && st[i + 1] === SET ? Math.max(worn[i], worn[i + 1]) : 0;
      const cut = wn > 0 ? Math.max(P.cutRadius, Math.min(P.cutRadius * (1 + P.fatigueNeck * wornPow(i, wn)), 0.7 * Math.sqrt(v / (Math.PI * P.spacing)))) : P.cutRadius;
      // (the strand as long as it is drawn out just now: pulled out elastically, it is as thin as if it had crept there)
      const p3 = 3 * i, lo = x[p3 + 1] < x[p3 + 4] ? p3 : p3 + 3, sx = x[p3 + 3] - x[p3], sy = x[p3 + 4] - x[p3 + 1], sz = x[p3 + 5] - x[p3 + 2];
      const len = Math.max(l0[i], wn > 0 ? hypot3(sx, sy, sz) : 0);
      // (and a strand hanging out past the rim that has been drawn out to a thread parts there, as long as it would not
      // leave a bead or two on their own; a bead or two hung on a long thread drops off it)
      if ((Math.sqrt(v / (Math.PI * len)) < cut && (!settledOn || (piece(link, i, -1) > 3 && piece(link, i + 1, 1) > 3))) || (settledOn && !(Math.max(l0[i], Math.sqrt(sx * sx + sy * sy + sz * sz)) < P.threadLength * UNDER) && Math.max(l0[i], hypot3(sx, sy, sz)) > P.threadLength && longer2(x[lo], x[lo + 2], CONE.rimR) && ((piece(link, i, -1) > 3 && piece(link, i + 1, 1) > 3) || longer3(sx, sy, sz, P.threadDrop)))) { link[i] = 0; dirty = true; }
    }
  }

  function letGo(N) {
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
          l0[k] = hypot3(x[p + 3] - x[p], x[p + 4] - x[p + 1], x[p + 5] - x[p + 2]);
          // a thread drawn out thinner than it can hold springs back to the longest it holds, and stays on as the point
          if (k === e - 1) l0[k] = Math.min(l0[k], 0.5 * (vol[k] + vol[k + 1]) / (Math.PI * (1.1 * P.cutRadius) ** 2));
          if (k > 0 && link[k - 1]) for (let d = 0; d < 3; d++) kap[p + d] = x[p - 3 + d] - 2 * x[p + d] + x[p + 3 + d];
        }
      }
    }
  }

  function findHeld() {
    // which nodes the cone holds up, through grips, bonds and touching
    for (let i = 0; i < count; i++) parent[i] = i;
    for (let i = 0; i < count; i++) if (deg[i]) for (let k = 0; k < B; k++) { const j = bTo[i * B + k]; if (j >= 0) unite(i, j); }
    for (let t = 0; t < nt; t++) unite(cI[touched[t]], cJ[touched[t]]);
    held.fill(0, 0, count);
    // the top of the cream over each spot of the cone, for the weight each node carries
    colTop.fill(-Infinity);
    for (let i = 0; i < count; i++) {
      if (st[i] === LOST || i === pin) continue;
      const a = 3 * i, r = rad[i], top = x[a + 1] + r * sq[i];
      // (0 * r is not idle: where the radius has no bound, there is no middle column)
      const z0 = columnOf(x[a + 2] - r * 0.5), z1 = columnOf(x[a + 2] + 0 * r), z2 = columnOf(x[a + 2] + r * 0.5);
      for (let ox = -1; ox <= 1; ox++) {
        const c = columnOf(x[a] + ox * r * 0.5) * COLS;
        if (top > colTop[c + z0]) colTop[c + z0] = top;
        if (top > colTop[c + z1]) colTop[c + z1] = top;
        if (top > colTop[c + z2]) colTop[c + z2] = top;
      }
    }
    for (let i = 0; i < count; i++) if (grip[i] && st[i] !== LOST) held[find(i)] = 1;
    // a strand's loose ends hang from what holds the rest of it; only the stretch still running up to the nozzle is in the air
    let hang = count;
    if (pin >= 0) { hang = pin; while (hang > 0 && link[hang - 1] && !held[find(hang - 1)]) hang--; }
    for (let i = 0; i + 1 < count; i++) if (link[i] && (i + 1 < hang || i + 1 > pin || pin < 0)) unite(i, i + 1);
    held.fill(0, 0, count);
    for (let i = 0; i < count; i++) if (grip[i] && st[i] !== LOST) held[find(i)] = 1;
  }

  // what each node is now (on the cone, in the air, lost) and how flat; returns how many are in the air
  let moving = false;
  function settle() {
    let air = 0;
    moving = false;
    drop.fill(0, 0, count);
    for (let i = 0; i < count; i++) {
      // cream that fell off counts as moving until it has come to rest: the cream is not settled while some of it is
      // still on its way down (the result would show it frozen in mid-fall)
      // (how fast: over the whole fixed step, not the last substep: a node in a heap whose welds bear just past their
      // yield stress trembles from substep to substep, flowing and being pushed back, and goes nowhere; measured over
      // one substep it never came under the speed at rest, the cream never settled, and what hung down the outside of
      // the cone was never dropped)
      if (st[i] === LOST) { moving ||= quick(3 * i); continue; }
      if (i === pin) { st[i] = AIR; air++; continue; }
      st[i] = held[find(i)] ? SET : AIR;
      const a = 3 * i, y = x[a + 1];
      if (st[i] === AIR && ((y < -0.5 && hypot2(x[a], x[a + 2]) > CONE.rimR * (1 + Math.max(y, -CONE.height) / CONE.height) + 0.05) || y < -CONE.height - 1)) { lose(i); drop[find(i)] = 1; continue; }
      if (st[i] === AIR) air++;
      moving ||= quick(a);
      // cream that carries weight flattens, and does not spring back: the weight is the cream standing above it
      if (st[i] === SET) {
        const depth = colTop[columnOf(x[a]) * COLS + columnOf(x[a + 2])] - (y + rad[i] * sq[i]);
        const want = Math.max(P.flatMin, 1 - P.flatten * Math.max(0, depth));
        if (want < sq[i]) sq[i] += (want - sq[i]) * Math.min(1, P.flatRate * H);
      }
    }
    return air;
  }

  function comeToRest(air) {
    // once the pour is over, a piece that has begun to fall over the edge is lost whole (not node by node as each passes
    // the rim, which would leave it hanging by its strand from the part still above)
    if (flow === 0 && pin < 0) for (let i = 0; i < count; i++) if (st[i] !== LOST && drop[find(i)]) { if (st[i] === AIR) air--; lose(i); }
    // lost cream does not hang on by its strand from cream the cone holds
    for (let i = 0; i + 1 < count; i++) if (link[i] && (st[i] === LOST) !== (st[i + 1] === LOST) && (st[i] === SET || st[i + 1] === SET)) { link[i] = 0; dirty = true; }
    if (flow > 0 || pin >= 0) poured = time;
    still = !lever && pin < 0 && air === 0 && !moving ? still + H : 0;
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

  // does the line from node i to node j point at least this much down
  function down(i, j, lim) {
    const a = 3 * i, b = 3 * j, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2];
    if (lim > 0) {
      if (dy >= 0) return false;
      const d2 = dx * dx + dy * dy + dz * dz, l2 = lim * lim * d2;
      if (dy * dy < l2 * UNDER) return false;
      if (d2 > 1e-16 && dy * dy > l2 * OVER) return true;
    }
    const d = hypot3(dx, dy, dz);
    return d > 1e-9 && (x[a + 1] - x[b + 1]) / d >= lim;
  }
  // does node j lie under node i, touching it
  function under(i, j) {
    const a = 3 * i, b = 3 * j;
    return down(i, j, P.looseDown) && hypot3(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]) <= rad[i] * sq[i] + rad[j] * sq[j];
  }
  // which nodes lie out over nothing: no turn under them that they touch or are welded to, no grip on the cone, no
  // strand running down under them; in or at the cone, the cone bears them
  function looseness() {
    borne.fill(0, 0, count);
    for (let t = 0; t < nt; t++) {
      const i = cI[touched[t]], j = cJ[touched[t]];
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
      const soft = looseFor[i] > P.looseWait && deg[i] && time - born[i] < P.looseTime;
      loose[i] = soft ? Math.min(1, loose[i] + rate) : Math.max(0, loose[i] - rate);
    }
  }

  // the lean of each level band of the cream the cone holds: slices a cm tall are summed (mass, its moments), a band is
  // leanBand cm of them, and the cream above it is every slice over it
  function leanBands() {
    const nb = Math.round(P.leanBand);
    bM0.fill(0); bX.fill(0); bZ.fill(0); bQ.fill(0); bIn.fill(0);
    let total = 0, any = false;
    for (let i = 0; i < count; i++) {
      if (st[i] !== SET) continue;
      const a = 3 * i, k = Math.min(NBAND + 1, Math.max(0, Math.floor(x[a + 1] - BAND0))), m = vol[i];
      bM0[k] += m; bX[k] += m * x[a]; bZ[k] += m * x[a + 2]; bQ[k] += m * (x[a] * x[a] + x[a + 2] * x[a + 2]); total += m;
      const r2 = x[a] * x[a] + x[a + 2] * x[a + 2], R2 = CONE.rimR * CONE.rimR;
      if (r2 < R2 * UNDER || (r2 < R2 * OVER && hypot2(x[a], x[a + 2]) < CONE.rimR)) bIn[k] += m;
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
        r = hypot2(aX / aM - cx, aZ / aM - cz) / spread;
        // at the rim: the moment of the cream above about the rim's edge, over what the part of the band inside the
        // rim can hold (its mass, as for its section, times the rim's radius as the lever it holds by)
        if (k + BAND0 <= P.hangTop) o = Math.min(10, aM * Math.max(0, hypot2(aX / aM, aZ / aM) - CONE.rimR) / (Math.max(mi, 1e-3) * CONE.rimR));
      }
      lean[k] += (r - lean[k]) * mem;
      hang[k] += (o - hang[k]) * mem;
      leanOn[k] = Math.min(1, Math.max(0, (lean[k] - P.leanOnset) / P.leanSpan, (hang[k] - P.hangOnset) / P.hangSpan));
      if (leanOn[k] > 0) any = true;
    }
    if (!any) return;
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
      const a = 3 * k, d = hypot3(out.pos[a + 3] - out.pos[a], out.pos[a + 4] - out.pos[a + 1], out.pos[a + 5] - out.pos[a + 2]);
      return Math.min(Math.max(d, 0.5 * l0[k]), 2 * l0[k]);
    };
    for (let i = 0, on = 0; i < count; i++) {
      const first = i === 0 || !link[i - 1], last = !link[i] && i !== pin;
      let len = 0, n = 0;
      if (!first) { len += on; n++; }           // (the link worked out for the node before)
      if (link[i]) { on = seg(i); len += on; n++; }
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
