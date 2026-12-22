// The strand of cream as a surface: the star of the nozzle swept along the nodes the physics reports.
// No renderer is needed here; it fills plain arrays (position, normal, soft, uv, shade, ridge, wet, index) that the picture
// uploads.
//
// What makes it read as soft serve:
// - the ridges are carried by the material. A node leaves the nozzle with its first ridge toward +x (the nozzle does
//   not turn), and from then on its ridge direction only turns as the strand itself bends, so the ridges lie along a
//   coil the way they do on a real one and never swim. Wound round a cone they turn once about the strand every turn
//   of the coil, so they run slantwise down the side of the swirl;
// - a section pressed from above is lower and wider by the same factor (the physics' squash);
// - turns that touch are pressed together: near another turn the ridges flatten out against it, and the two meet in one
//   thin clean crease, its light rounded over a little way to either side;
// - where coils lie against each other, or sink into the cone, the surface is shaded by how much of its sky they hide.
import { SET, LOST } from '../shape.js';

export const RING = 60;            // points round the section; a multiple of the lobes, so every ridge has a vertex on it
const ROW = RING + 1;              // the seam is doubled, so the texture can wrap
const CAP = 4;                     // rings that close a free end into a dome
const SPAN = 5;                    // cm: two nodes of a strand further apart than this are drawn as two pieces
const SECTORS = 8;                 // directions round a node for which the hidden sky is worked out
const NEAR = 3.4;                  // cm: nodes farther than this hide nothing worth working out
const HOLD = 1.1;                  // how near a tight bend's middle its inside is pressed, as a part of the bend's 0.7 / curvature
const EASE = 0.4;                  // share of that from which the pressing eases in
const SPREAD = 0.6;                // how far the pressed inside spreads out across the bend, for how far it is pressed
const ROUNDED = 0.4;               // the tightest a fold is drawn, as a part of the strand's radius
export const BLEND = 0.5;                 // cm: how wide the rounded join between two turns that touch is
const DEPTH = 0.165;                // how far the crests stand out and the valleys sink, as a part of the radius
const CREST = 1.45;                // how narrow the crests are against the valleys (1: as wide as each other)
const MELD = 0.4;                  // cm from another turn at which a strand's ridges begin to flatten out against it
const SHADED = 0.8;                // cm from another turn at which the crease between the two begins to darken
const BRANCH = 6;                  // other runs of strand one ring is joined to, at most
// The most the ridges turn round the strand between two nodes. (Round a coil they turn once a turn: at 0.3 cm a node,
// 0.28 rad lets them do so down to a coil 1.1 cm in radius. It was 0.07, which held them nearly along the coil.)
const COS_TWIST = Math.cos(0.28), SIN_TWIST = Math.sin(0.28);
const RIM_ROLL = 0.35;             // cm above the rim over which cream filling the cone is let out over it
const OPENING = 1.6;               // cm: how far from its middle cream leaving the nozzle reaches, at most
const LIE = 0.06;                  // cm: how high over the rim cream lies on it (the wafer's edge is not quite even)
const SKIRT = 0.55;                // cm: how far below the rim cream lying over it can hang
const DRAWN = 4;                   // control points added beyond a strand's free end, for the point drawn up from it
const TIP = 3.1;                   // cm of a strand's free end that is drawn out to a point where it parted from the nozzle
const STAND = 0.7;                 // cm: how far over the pile the end of the strand on top of it is drawn up, before its point
const WIND = 4.4;                  // cm of that end that winds in to the middle
const THREAD = 0.3;                // a last node thinner than this, on a long link, is the thread that snapped: not drawn
// The path is smoothed before the surface is made: the nodes are a coarse, kinked line down the middle of something
// soft. Taubin's lambda|mu smoothing (Taubin 1995): each pair of passes pulls every node toward its neighbours by
// LAMBDA, then pushes it back out by -MU. Wrinkles a few nodes long are taken out while a whole turn keeps its size
// (the pass band, 1/LAMBDA + 1/MU = 0.03, lies above a turn of a coil 2 cm across and below a wrinkle of 8 nodes);
// plain pulling strong enough for those wrinkles drew a 2 cm coil in by 13%.
const LAMBDA = 0.6, MU = -0.611, TAUBIN = 100;

// The star: r(angle) = radius * star(angle), with the same area as the round strand the physics counts. A real star
// nozzle leaves narrow crests with wide hollows between them (the light runs down the hollows and catches the crests);
// round lobes with narrow grooves between them read as a bundle of ropes.
const profile = (a, lobes) => 1 + DEPTH * (2 * Math.pow(0.5 + 0.5 * Math.cos(lobes * a), CREST) - 1);
function starTable(lobes) {
  const f = new Float32Array(ROW), ridge = new Float32Array(ROW), angle = new Float32Array(ROW);
  let sum = 0;
  for (let i = 0; i < 720; i++) sum += profile(2 * Math.PI * i / 720, lobes) ** 2;
  const k = 1 / Math.sqrt(sum / 720), per = RING / lobes;
  for (let j = 0; j < ROW; j++) {
    // the points are closer together on the crests, where the surface turns fastest
    const lobe = Math.round(j / per), u = j / per - lobe;
    angle[j] = 2 * Math.PI / lobes * (lobe + u * (0.6 + 1.6 * u * u));
    f[j] = k * profile(angle[j], lobes);
    ridge[j] = 0.5 + 0.5 * Math.cos(lobes * angle[j]);
  }
  return { f, ridge, angle };
}

// (Math.hypot guards against overflow and is several times slower; nothing here is large enough to need that)
const hypot = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

export function createTube({ capacity = 1024, sub = 3, lobes = 6, live = true } = {}) {
  const { f: STAR, ridge: RIDGE, angle: ANGLE } = starTable(lobes);
  const STAR_MAX = Math.max(...STAR);
  // how much the half of a section facing a tight bend's middle is pressed (1: not at all), for how far it reaches out
  // and how near the middle it may come: eased in from EASE of the way there, never reaching it
  const pressFor = (reach, lim) => {
    const knee = EASE * lim, room = lim - knee;
    return reach > knee ? (knee + room * Math.tanh((reach - knee) / room)) / reach : 1;
  };
  const COS = new Float32Array(ROW), SIN = new Float32Array(ROW);
  for (let j = 0; j < ROW; j++) { COS[j] = Math.cos(ANGLE[j]); SIN[j] = Math.sin(ANGLE[j]); }

  let maxRings = 0, position, normal, soft, star, uv, shade, ridge, wet, index, wets = null;
  // every ring as it was drawn: its middle, the way the strand runs, its first ridge and the direction square to both,
  // its squash (axes and factors), its size, and where it is on which strand
  let rC, rT, rN, rB, rU, rW, rQ, rR, rA, rNode, rStrand;
  let fresh;      // whether a ring was worked out this time (1) or is last time's, moved along (0)
  function allocate(s) {
    sub = s;
    maxRings = capacity * sub + 64 * (2 * CAP + 2 + DRAWN * sub);
    position = new Float32Array(maxRings * ROW * 3); normal = new Float32Array(maxRings * ROW * 3); soft = new Float32Array(maxRings * ROW * 3);
    star = new Float32Array(maxRings * ROW * 3);    // how far the star moves each point off the round section
    rC = new Float32Array(maxRings * 3); rT = new Float32Array(maxRings * 3); rN = new Float32Array(maxRings * 3); rB = new Float32Array(maxRings * 3);
    rU = new Float32Array(maxRings * 3); rW = new Float32Array(maxRings * 3); rQ = new Float32Array(maxRings * 2);
    rR = new Float32Array(maxRings); rA = new Float32Array(maxRings); rNode = new Int32Array(maxRings); rStrand = new Int32Array(maxRings); fresh = new Uint8Array(maxRings);
    uv = new Float32Array(maxRings * ROW * 2); shade = new Float32Array(maxRings * ROW); ridge = new Float32Array(maxRings * ROW); wet = new Float32Array(maxRings * ROW);
    index = new Uint32Array(maxRings * RING * 6);
    out.position = position; out.normal = normal; out.soft = soft; out.uv = uv; out.shade = shade; out.ridge = ridge; out.wet = wet; out.index = index;
    out.resized = true;
  }

  // per node: the direction of its first ridge, and how much sky is hidden in each direction round it
  const ref = new Float32Array(capacity * 3), tan = new Float32Array(capacity * 3), sky = new Float32Array(capacity * SECTORS);
  let seen = 0, shaded = 0, turnOf = 0, tip = 1, clock = null;
  // the control points of the strand being drawn
  const M = capacity + 4 + DRAWN;
  const px = new Float32Array(M), py = new Float32Array(M), pz = new Float32Array(M), pr = new Float32Array(M), ps = new Float32Array(M);
  const pn = new Int32Array(M);     // which node a control point is (-1: the nozzle)
  const near = new Int32Array(capacity), span = new Float32Array(capacity);
  // the other turns each node touches, for joining the surfaces where they meet
  // (of each run of strand it touches, the node nearest to it)
  const touch = new Int32Array(capacity * BRANCH), touchAt = new Float32Array(capacity * BRANCH), touches = new Uint8Array(capacity);
  const along_ = new Float32Array(capacity), strandOf = new Int32Array(capacity);
  const ringOf = new Int32Array(capacity).fill(-1);       // the first ring drawn from each node on

  // Cream at rest hardly changes from one frame to the next, and working out its surface is most of the work. Each stretch
  // of 16 nodes of it is worked out again every fourth time; in between its rings are carried along with the middle of the
  // strand. A stretch that has turned, been pressed or moved further than that hides is worked out at once.
  const drawnAt = new Int32Array(capacity).fill(-1);          // the first ring drawn from each node on, when last worked out
  const drawnAs = new Float32Array(8 * capacity);             // and the node then: where, which way on, how thick, how flat
  function carried(i, node, x, y, z, seg) {
    const a = 8 * node, dx = px[i] - drawnAs[a], dy = py[i] - drawnAs[a + 1], dz = pz[i] - drawnAs[a + 2];
    x /= seg; y /= seg; z /= seg;
    const far = py[i] < 1.5 ? 0.02 : 0.12;       // (by the rim the wafer shapes it: there it is not carried through it)
    if (drawnAt[node] === rings && (node >> 4 & 3) !== turnOf && dx * dx + dy * dy + dz * dz < far * far
      && (x - drawnAs[a + 3]) ** 2 + (y - drawnAs[a + 4]) ** 2 + (z - drawnAs[a + 5]) ** 2 < 0.0004
      && Math.abs(pr[i] - drawnAs[a + 6]) < 0.01 && Math.abs(ps[i] - drawnAs[a + 7]) < 0.01) return true;
    drawnAt[node] = rings;
    drawnAs[a] = px[i]; drawnAs[a + 1] = py[i]; drawnAs[a + 2] = pz[i]; drawnAs[a + 3] = x; drawnAs[a + 4] = y; drawnAs[a + 5] = z;
    drawnAs[a + 6] = pr[i]; drawnAs[a + 7] = ps[i];
    return false;
  }
  function carry(x, y, z) {      // last time's ring, with its middle now here
    const g = 3 * rings, dx = x - rC[g], dy = y - rC[g + 1], dz = z - rC[g + 2], to = (rings + 1) * ROW * 3;
    if (dx !== 0 || dy !== 0 || dz !== 0) for (let v = rings * ROW * 3; v < to; v += 3) { position[v] += dx; position[v + 1] += dy; position[v + 2] += dz; }
    rC[g] = x; rC[g + 1] = y; rC[g + 2] = z; rA[rings] = run; rStrand[rings] = strandNo; fresh[rings] = 0;
    rings++;
  }

  const out = { position: null, normal: null, soft: null, uv: null, shade: null, ridge: null, wet: null, index: null, vertexCount: 0, indexCount: 0, resized: false, build, setSub };
  allocate(sub);
  function setSub(s) { if (s !== sub) { allocate(s); drawnAt.fill(-1); } }

  // whether node i starts a piece of its own: the first, one after a break in the strand, where lost cream meets cream
  // the cone holds, or where the strand jumps further than cream can span (cream fallen to the floor still joined to a
  // bit left on the cone would otherwise be drawn as a rod between the two)
  function starts(c, i) {
    if (i <= 0 || i >= c.count || c.head[i] || (c.state[i] === LOST) !== (c.state[i - 1] === LOST)) return true;
    const p = c.pos, a = 3 * i;
    return hypot(p[a] - p[a - 3], p[a + 1] - p[a - 2], p[a + 2] - p[a - 1]) > SPAN;
  }

  // the tangent at every node, from its neighbours on the same strand
  function tangents(c) {
    const { count, pos, head, state } = c;
    for (let i = 0; i < count; i++) {
      const first = starts(c, i), last = i === count - 1 || starts(c, i + 1);
      let a = first ? i : i - 1, b = last ? i : i + 1;
      // two nodes each way where the strand goes on that far: one node's wobble should not turn the ridges
      if (!first && a > 0 && !starts(c, a)) a--;
      if (!last && b < count - 1 && !starts(c, b + 1)) b++;
      let x = pos[b * 3] - pos[a * 3], y = pos[b * 3 + 1] - pos[a * 3 + 1], z = pos[b * 3 + 2] - pos[a * 3 + 2];
      if (last && !first && c.attached && i === count - 1 && state[i] !== LOST) {   // the newest node runs on to the nozzle
        x = c.nozzle.x - pos[a * 3]; y = c.nozzle.y - pos[a * 3 + 1]; z = c.nozzle.z - pos[a * 3 + 2];
      } else if (first && last) {
        if (c.attached && i === count - 1) { x = c.nozzle.x - pos[i * 3]; y = c.nozzle.y - pos[i * 3 + 1]; z = c.nozzle.z - pos[i * 3 + 2]; }
        else { x = 0; y = 1; z = 0; }
      }
      const l = hypot(x, y, z) || 1;
      tan[i * 3] = x / l; tan[i * 3 + 1] = y / l; tan[i * 3 + 2] = z / l;
    }
  }

  // the ridge direction of every node: kept square to its tangent with the least turning
  function frames(c) {
    const { count, head } = c;
    if (count < seen) { seen = 0; shaded = 0; }
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      let x, y, z;
      if (i >= seen) {
        // it left the nozzle running straight down with its first ridge toward +x, and has been bent over since: +x
        // turned with the least rotation from the way it came out (from below, up the strand to the nozzle) to the way
        // it lies now. For a live strand that is +x itself, the newest node being still nearly upright.
        const tx = tan[k], ty = tan[k + 1], tz = tan[k + 2];
        if (ty > -0.98) { x = 1 - tx * tx / (1 + ty); y = -tx; z = -tx * tz / (1 + ty); }
        else if (i > 0 && !head[i]) { x = ref[k - 3]; y = ref[k - 2]; z = ref[k - 1]; }
        else { x = 1; y = 0; z = 0; }
      } else { x = ref[k]; y = ref[k + 1]; z = ref[k + 2]; }
      const tx = tan[k], ty = tan[k + 1], tz = tan[k + 2];
      let d = x * tx + y * ty + z * tz;
      x -= d * tx; y -= d * ty; z -= d * tz;
      let l = hypot(x, y, z);
      if (l < 1e-3) {   // the ridge direction lies along the strand: take any direction square to it
        if (Math.abs(ty) < 0.9) { x = -tz; y = 0; z = tx; } else { x = 1; y = 0; z = 0; }
        d = x * tx + y * ty + z * tz; x -= d * tx; y -= d * ty; z -= d * tz; l = hypot(x, y, z);
      }
      ref[k] = x / l; ref[k + 1] = y / l; ref[k + 2] = z / l;
      // cream is one piece: the ridges cannot turn round the strand by more than a little from one node to the next.
      // The older node is taken as right, so what has been laid keeps its ridges.
      if (i > 0 && !head[i]) {
        let ax = ref[k - 3], ay = ref[k - 2], az = ref[k - 1];
        const da = ax * tx + ay * ty + az * tz;
        ax -= da * tx; ay -= da * ty; az -= da * tz;
        const al = hypot(ax, ay, az);
        if (al > 1e-3) {
          ax /= al; ay /= al; az /= al;
          const cs = ref[k] * ax + ref[k + 1] * ay + ref[k + 2] * az;
          if (cs < COS_TWIST) {
            let qx = ref[k] - cs * ax, qy = ref[k + 1] - cs * ay, qz = ref[k + 2] - cs * az;
            let ql = hypot(qx, qy, qz);
            if (ql < 1e-3) { qx = ty * az - tz * ay; qy = tz * ax - tx * az; qz = tx * ay - ty * ax; ql = hypot(qx, qy, qz) || 1; }
            ref[k] = ax * COS_TWIST + qx / ql * SIN_TWIST; ref[k + 1] = ay * COS_TWIST + qy / ql * SIN_TWIST; ref[k + 2] = az * COS_TWIST + qz / ql * SIN_TWIST;
          }
        }
      }
    }
    seen = count;
  }

  // how much of the sky the other coils, and the cone, hide from each side of every node
  // Which turns each node touches, for joining their surfaces (`meeting`): walking along the cream, a run of strand that
  // passes near has one node nearer than those on either side of it.
  let blend = BLEND;
  function touching(c) {
    const { count, pos, radius, state } = c;
    let s = 0;
    for (let i = 0; i < count; i++) {
      if (starts(c, i)) { s++; along_[i] = 0; }
      else along_[i] = along_[i - 1] + hypot(pos[i * 3] - pos[i * 3 - 3], pos[i * 3 + 1] - pos[i * 3 - 2], pos[i * 3 + 2] - pos[i * 3 - 1]);
      strandOf[i] = s;
    }
    for (let i = 0; i < count; i++) {
      touches[i] = 0;
      if (state[i] === LOST) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ri = radius[i];
      let last = Infinity, run = 0, falling = false;
      for (let j = 0; j <= count; j++) {
        let d = Infinity;
        if (j < count && state[j] !== LOST) {
          if (strandOf[j] !== run) { if (falling) take(i, j - 1, last, ri + radius[j - 1]); last = Infinity; run = strandOf[j]; falling = false; }
          const dx = pos[j * 3] - x, dy = pos[j * 3 + 1] - y, dz = pos[j * 3 + 2] - z;
          d = dx * dx + dy * dy + dz * dz;
        }
        if (d < last) falling = true;
        else { if (falling) take(i, j - 1, last, ri + radius[j - 1]); falling = false; }
        last = d;
      }
    }
  }
  function take(i, j, d2, rr) {
    if (Math.abs(i - j) < 2 || d2 > (rr * 1.15 + 0.9) ** 2 || joinOf(i, j, rr, Math.sqrt(d2)) <= 0) return;
    // (a crumpled run comes near more than once within a few nodes: one of them stands for the run)
    const a = i * BRANCH;
    let m = touches[i];
    const was = m ? touch[a + newest[0]] : -99;
    if (j - was <= 6 && strandOf[was] === strandOf[j]) {
      if (touchAt[a + newest[0]] <= d2) return;
      for (let q = newest[0]; q < m - 1; q++) { touch[a + q] = touch[a + q + 1]; touchAt[a + q] = touchAt[a + q + 1]; }
      m = --touches[i];
    }
    // the nearest BRANCH of them, nearest first
    if (m < BRANCH) touches[i]++; else if (touchAt[a + --m] <= d2) return;
    for (; m > 0 && touchAt[a + m - 1] > d2; m--) { touch[a + m] = touch[a + m - 1]; touchAt[a + m] = touchAt[a + m - 1]; }
    touch[a + m] = j; touchAt[a + m] = d2; newest[0] = m;
  }
  const newest = new Int32Array(1);
  // How much of a join two touching nodes get. A node of the same strand close along it is the strand running on, not
  // another turn lying against it; but where the strand has folded back, the two runs of the fold meet face to face and
  // are joined like two turns. Eased in, not switched: switched on from one node to the next, the join stood as a step.
  function joinOf(i, j, rr, d) {
    if (strandOf[i] !== strandOf[j]) return 1;
    const gap = Math.abs(along_[i] - along_[j]);
    const far = (gap - 2 * rr) / (0.5 * rr), folded = (gap / Math.max(d, 1e-3) - 1.2) / 0.6;
    return Math.min(1, Math.max(0, far, folded));
  }
  function hidden(c, rimR) {
    const { count, pos, radius, state, head } = c;
    for (let i = 0; i < count; i++) {
      const j = i + 1 < count && !head[i + 1] ? i + 1 : i > 0 && !head[i] ? i - 1 : i;
      span[i] = j === i ? radius[i] : Math.min(2 * radius[i], hypot(pos[j * 3] - pos[i * 3], pos[j * 3 + 1] - pos[i * 3 + 1], pos[j * 3 + 2] - pos[i * 3 + 2]));
    }
    turnOf = (turnOf + 1) % 4;
    for (let i = 0; i < count; i++) {
      // cream that has come to rest changes slowly: a quarter of it is worked out again each time
      if (i < shaded && state[i] === SET && (i & 3) !== turnOf) continue;
      const k = i * 3, x = pos[k], y = pos[k + 1], z = pos[k + 2], r = radius[i];
      let n = 0;
      if (state[i] !== LOST) for (let j = 0; j < count; j++) {
        if (j > i - 5 && j < i + 5) continue;
        if (state[j] === LOST) continue;
        const dx = pos[j * 3] - x, dy = pos[j * 3 + 1] - y, dz = pos[j * 3 + 2] - z;
        if (dx * dx + dy * dy + dz * dz < NEAR * NEAR) near[n++] = j;
      }
      const tx = tan[k], ty = tan[k + 1], tz = tan[k + 2], nx = ref[k], ny = ref[k + 1], nz = ref[k + 2];
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      for (let m = 0; m < SECTORS; m++) {
        const a = 2 * Math.PI * m / SECTORS, ca = Math.cos(a), sa = Math.sin(a);
        const ox = nx * ca + bx * sa, oy = ny * ca + by * sa, oz = nz * ca + bz * sa;
        const sx = x + ox * r, sy = y + oy * r, sz = z + oz * r;
        let h = 0;
        for (let q = 0; q < n; q++) {
          const j = near[q], R = radius[j];
          const dx = pos[j * 3] - sx, dy = pos[j * 3 + 1] - sy, dz = pos[j * 3 + 2] - sz;
          const d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1e-6;
          const facing = (dx * ox + dy * oy + dz * oz) / d;
          if (facing <= 0) continue;
          // a node stands for its own length of strand: a patch 2R wide and that long, seen from here
          h += Math.min(0.5, 2 * R * span[j] / (Math.PI * d2)) * facing;
        }
        // inside the cone the wall hides the sky all round, more the deeper
        if (sy < 0.4 && hypot(sx, sz) < rimR + 0.3) h += Math.min(1.2, (0.4 - sy) * 0.5) * (0.5 + 0.5 * Math.max(0, -oy + 0.6));
        sky[i * SECTORS + m] = h;
      }
    }
    shaded = count;
  }

  let rings = 0, indices = 0, solid = true, tailFrom = 0, strandNo = 0;
  const cone = { rimR: 2.8, wall: 0.22, height: 12 };
  const wallAt = y => (cone.rimR - cone.wall) * (1 + Math.min(0, y) / cone.height);    // the inside of the wafer at a height
  const sx = new Float32Array(M), sy = new Float32Array(M), sz = new Float32Array(M), sr = new Float32Array(M);
  const bx_ = new Float32Array(M), by_ = new Float32Array(M), bz_ = new Float32Array(M);
  const ox_ = new Float32Array(M), oy_ = new Float32Array(M), oz_ = new Float32Array(M);
  const cx_ = new Float32Array(M), cy_ = new Float32Array(M), cz_ = new Float32Array(M);
  const sq_ = new Float32Array(M), qx_ = new Float32Array(M), qy_ = new Float32Array(M), qz_ = new Float32Array(M);   // the inside's pressing
  const rx_ = new Float32Array(M), ry_ = new Float32Array(M), rz_ = new Float32Array(M);   // ridge direction at each control point
  let under = null;     // the nozzle, for the strand that hangs from it: cream does not rise past its underside
  let mouth = null;     // the nozzle's opening, for the rings that are just coming out of it
  // one ring of vertices: centre, tangent, ridge direction, radius, squash, distance along the strand
  function ring(x, y, z, tx, ty, tz, nx, ny, nz, r, s, along, na, nb, w, kx = 0, ky = 0, kz = 0, sq = 0, qx = 0, qy = 0, qz = 0) {
    if (rings >= maxRings) return;
    // (kx, ky, kz): toward the middle of the bend, as long as 1 / the bend's radius. On the inside of a bend tighter
    // than the strand is thick the surface would pass through itself; it is held back short of the bend's middle instead.
    // sq: how much the inside is pressed, smoothed along the strand, toward (qx, qy, qz), the bend direction smoothed too.
    // Only the part of it across the strand counts: holding the surface back along the strand would push one section
    // through the next.
    // (and how tight it is is measured on that part too: a bend blended in from a neighbour that turns another way is
    // mostly along this ring's strand, and its full length laid on what is left across it pulled in the outside)
    const kt = kx * tx + ky * ty + kz * tz;
    kx -= kt * tx; ky -= kt * ty; kz -= kt * tz;
    const kl = hypot(kx, ky, kz), bendR = kl > 1e-4 ? 0.7 / kl : Infinity;
    if (kl > 1e-4) { kx /= kl; ky /= kl; kz /= kl; }
    // which side of the cone's wall this part of the strand is on, for the points of it below the rim
    const cr = hypot(x, z), within = wallAt(y);
    const side = !solid ? 0 : y >= 0 || cr < within + cone.wall * 0.5 ? -1 : 1;
    // how far this part of the strand has climbed out of the cone: from inside it (0) to lying on top of the rim (1)
    let climb = Math.min(1, Math.max(0, (y + 1.7) / 1.5)); climb *= climb * (3 - 2 * climb);
    let d = nx * tx + ny * ty + nz * tz;
    nx -= d * tx; ny -= d * ty; nz -= d * tz;
    let l = hypot(nx, ny, nz);
    if (l < 1e-4) { if (Math.abs(ty) < 0.9) { nx = -tz; ny = 0; nz = tx; } else { nx = 1; ny = 0; nz = 0; } d = nx * tx + ny * ty + nz * tz; nx -= d * tx; ny -= d * ty; nz -= d * tz; l = hypot(nx, ny, nz); }
    nx /= l; ny /= l; nz /= l;
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    // squash: lower along "up" as far as up is square to the strand, wider along the level direction across it
    let ux = -ty * tx, uy = 1 - ty * ty, uz = -ty * tz;
    const ul = hypot(ux, uy, uz);
    let wx = 0, wy = 0, wz = 0, down = 0, wide = 0;
    if (ul > 0.05 && s < 0.999) {
      ux /= ul; uy /= ul; uz /= ul;
      wx = ty * uz - tz * uy; wy = tz * ux - tx * uz; wz = tx * uy - ty * ux;
      const sq = 1 + (s - 1) * Math.min(1, ul * 1.4);
      down = sq - 1; wide = 1 / sq - 1;
    }
    const base = rings * ROW, g = rings * 3;
    rC[g] = x; rC[g + 1] = y; rC[g + 2] = z; rT[g] = tx; rT[g + 1] = ty; rT[g + 2] = tz; rN[g] = nx; rN[g + 1] = ny; rN[g + 2] = nz; rB[g] = bx; rB[g + 1] = by; rB[g + 2] = bz;
    rU[g] = ux; rU[g + 1] = uy; rU[g + 2] = uz; rW[g] = wx; rW[g + 1] = wy; rW[g + 2] = wz; rQ[rings * 2] = down; rQ[rings * 2 + 1] = wide;
    rR[rings] = r; rA[rings] = run; fresh[rings] = 1; rNode[rings] = w > 0.5 && nb >= 0 ? nb : na; rStrand[rings] = strandNo;
    // melting, cream loses the sharpness of its ridges
    const melted = wets && na >= 0 ? wets[na] * (1 - w) + wets[nb >= 0 ? nb : na] * w : 0;
    const crest = Math.min(1, r / 0.75) * (1 - 0.35 * melted);      // and so does a strand drawn out thin
    // On the inside of a tight bend the half of the section that faces the bend's middle is pressed flatter toward it,
    // into a half-ellipse on the outer half-circle: the two meet with the same tangent, so the section has no crease,
    // and the inside stays short of the middle. Holding back each vertex on its own pressed the inside onto a flat face
    // with a crease along its edge, which showed most where the strand leaves the nozzle. How much it is pressed comes
    // smoothed along the strand (pressed ring by ring, a sharp corner turned its surface sharply from one ring to the
    // next), and never less than this ring's own bend asks for; what is pressed in spreads out across the bend.
    let press = 1 - sq;
    if (kl > 1e-4) press = Math.min(press, pressFor(r * (1 + (STAR_MAX - 1) * crest) * (1 + Math.max(0, wide)), HOLD * bendR));
    const qt = qx * tx + qy * ty + qz * tz;
    qx -= qt * tx; qy -= qt * ty; qz -= qt * tz;
    const ql = hypot(qx, qy, qz);
    if (ql > 1e-4) { kx = qx / ql; ky = qy / ql; kz = qz / ql; } else if (kl <= 1e-4) press = 1;
    const flat = Math.min(1, (1 - press) * 1.5);          // the ridges fade where it is pressed: left in, they would cross
    const ax = ty * kz - tz * ky, ay = tz * kx - tx * kz, az = tx * ky - ty * kx;   // across the bend
    for (let j = 0; j < ROW; j++) {
      const rr = r * (1 + (STAR[j] - 1) * crest);
      let ox = (nx * COS[j] + bx * SIN[j]) * rr, oy = (ny * COS[j] + by * SIN[j]) * rr, oz = (nz * COS[j] + bz * SIN[j]) * rr;
      if (down !== 0) {
        const du = ox * ux + oy * uy + oz * uz, dw = ox * wx + oy * wy + oz * wz;
        ox += down * du * ux + wide * dw * wx; oy += down * du * uy + wide * dw * wy; oz += down * du * uz + wide * dw * wz;
      }
      if (press < 1) {
        let dk = ox * kx + oy * ky + oz * kz;
        if (dk > 0) {
          const c = dk / (hypot(ox, oy, oz) || 1);   // 1 facing the bend's middle, 0 square to it
          const f = 1 + (r / rr - 1) * flat * c;
          ox *= f; oy *= f; oz *= f; dk *= f;
          const cut = (1 - press) * dk;
          ox -= cut * kx; oy -= cut * ky; oz -= cut * kz;
          const da = ox * ax + oy * ay + oz * az, sp = SPREAD * (1 - press) * c * c;
          ox += sp * da * ax; oy += sp * da * ay; oz += sp * da * az;
        }
      }
      let vx = x + ox, vy = y + oy, vz = z + oz;
      const out0 = 1 - r / rr, sv = (base + j) * 3; star[sv] = ox * out0; star[sv + 1] = oy * out0; star[sv + 2] = oz * out0;
      if (side !== 0 && vy < RIM_ROLL) {
        // Cream fills the cone and lies against it; it does not pass through the wafer. Strand down in the cone is held
        // inside the wall, and strand down the outside is held off it. As the strand climbs out over the rim it is let
        // out past the wall little by little, and what would then lie in the wafer lies on top of the rim: the skirt
        // hanging over the rim grows out of it smoothly (switched from held to free, it was torn there).
        const rad = hypot(vx, vz), inner = Math.max(wallAt(vy) - 0.03, 0), outer = wallAt(vy) + cone.wall + 0.07;
        const was = vy;
        if (side === 1) { if (vy < 0 && rad < outer) { const q = outer / (rad || 1); vx *= q; vz *= q; } }
        else if (rad > inner) {
          const rise = Math.min(1, Math.max(0, vy / RIM_ROLL)), free = Math.max(climb, rise * rise * (3 - 2 * rise));
          let to = inner + (rad - inner) * free;
          if (vy < LIE && free > 0) {
            // first up along the wafer to its edge, then out over it (put straight on the edge, cream far down the wall
            // jumped up to it, and stood there as a sheet)
            const go = to - inner, up = smooth(go / 0.5), old = vy;
            vy += (LIE - vy) * up;
            to = vy < 0.02 ? Math.max(0, wallAt(vy) - 0.03) : inner + go * smooth((go - 0.45) / 0.4);
            if (to > cone.rimR + 0.07) {      // past the edge it hangs down a little way, as far as cream holds
              const past = Math.min(1, (to - cone.rimR - 0.07) / 0.3);
              vy = LIE + (Math.min(0, old) - LIE) * past; if (vy < 0) vy = -SKIRT * (1 - Math.exp(vy / SKIRT));
              // hanging, it lies on the wafer's ribs, not in between them
              if (vy < LIE) to = Math.max(to, wallAt(vy) + cone.wall + 0.1);
            }
          }
          vx *= to / (rad || 1); vz *= to / (rad || 1);
          // (held by the wafer it has no ridges to flatten, and flattened it would go back through the wafer)
          if (to < rad || vy !== was) star[sv] = star[sv + 1] = star[sv + 2] = 0;
        }
      }
      if (under && vy > under.y - 0.35) {
        // strand that runs aside, pressed up against the metal round the opening, spreads out under it (not what comes
        // straight down: that has its ridges from the opening)
        const rad = hypot(vx - under.x, vz - under.z), aside = smooth((hypot(x - under.x, z - under.z) - 0.2) / 0.6) * smooth((0.97 - Math.abs(ty)) / 0.2);
        const w = aside * smooth((rad - 1.15) / 0.3) * (1 - smooth((rad - 2.1) / 0.6));
        if (w > 0) vy += (under.y - 0.35 + 0.32 * Math.tanh((vy - under.y + 0.35) / 0.32) - vy) * w;
      }
      if (mouth && vy > mouth.y - 1) {
        // coming out, the cream is as wide as the opening and only then swells: it does not reach through the metal
        const dx = vx - mouth.x, dz = vz - mouth.z, rad = hypot(dx, dz), most = OPENING + 1.2 * Math.max(0, mouth.y - vy) ** 2, knee = 0.86 * most;
        if (rad > knee) { const q = (knee + (most - knee) * Math.tanh((rad - knee) / (most - knee))) / rad; vx = mouth.x + dx * q; vz = mouth.z + dz * q; }
      }
      const v = (base + j) * 3;
      position[v] = vx; position[v + 1] = vy; position[v + 2] = vz; wet[base + j] = melted;
      uv[(base + j) * 2] = along; uv[(base + j) * 2 + 1] = j / RING;
      // the way out from the strand's middle, without its ridges: what the light that has spread in the cream sees
      const ol = hypot(ox, oy, oz) || 1; soft[v] = ox / ol; soft[v + 1] = oy / ol; soft[v + 2] = oz / ol;
      // the hidden sky, between the two nodes and between the two nearest directions
      const sec = (ANGLE[j % RING] / (2 * Math.PI) + 1) * SECTORS % SECTORS, m0 = Math.floor(sec) % SECTORS, m1 = (m0 + 1) % SECTORS, fm = sec - Math.floor(sec);
      let h = 0;
      if (na >= 0) h += (1 - w) * (sky[na * SECTORS + m0] * (1 - fm) + sky[na * SECTORS + m1] * fm);
      if (nb >= 0) h += w * (sky[nb * SECTORS + m0] * (1 - fm) + sky[nb * SECTORS + m1] * fm);
      const valley = 1 - RIDGE[j];
      shade[base + j] = Math.max(0, 1 - 1.5 * h) * (1 - 0.26 * valley * valley);
      ridge[base + j] = RIDGE[j];
    }
    rings++;
  }
  // The surfaces of turns that touch, joined into one (see the top of the file), in two passes over every point near
  // another turn. Cream pressed against cream loses its ridges there: first the star is eased back to the round section
  // it is counted as, the nearer the other turn the more. Then, with both turns round where they meet, the point is
  // moved onto the zero of the smooth minimum of the two distances, by two short steps along its slope.
  const hit = new Float64Array(5);     // the distance to the other turn's round surface, its normal, and the ring it was measured from
  // (The middle line is walked down to its point nearest the given one, between rings too, so the distance has no steps
  // in it, not even inside a tight bend, where the planes of the rings cross.)
  function reachOf(vx, vy, vz, k, lo, hi) {
    const squash = 1 + rQ[2 * k], tall = 1 / squash, broad = 1 / (1 + rQ[2 * k + 1]), t2 = tall * tall, b2 = broad * broad;      // squashed: lower and wider
    let g = 3 * k, x = vx - rC[g], y = vy - rC[g + 1], z = vz - rC[g + 2], d = (x * x + z * z) * b2 + y * y * t2;
    // (looking a few rings on each time, so a wrinkle in the line does not stop it)
    for (let dir = 1; dir >= -1; dir -= 2) for (let step = 1, moved = false; ;) {
      const to = k + dir * step;
      let e = Infinity;
      if (to >= lo && to <= hi) { g = 3 * to; x = vx - rC[g]; y = vy - rC[g + 1]; z = vz - rC[g + 2]; e = (x * x + z * z) * b2 + y * y * t2; }
      if (e < d) { d = e; k = to; step = 1; moved = true; } else if (++step > 5) { if (moved) dir = -1; break; }
    }
    // on the piece of the line toward the nearer neighbour
    g = 3 * k;
    const cx = rC[g], cy = rC[g + 1], cz = rC[g + 2];
    let r = rR[k], ox = vx - cx, oy = vy - cy, oz = vz - cz;
    const al = ox * rT[g] + oy * rT[g + 1] + oz * rT[g + 2], to = al > 0 ? Math.min(hi, k + 1) : Math.max(lo, k - 1);
    if (to !== k) {
      const h = 3 * to, sx = rC[h] - cx, sy = rC[h + 1] - cy, sz = rC[h + 2] - cz;
      const l2 = (sx * sx + sz * sz) * b2 + sy * sy * t2;
      const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((ox * sx + oz * sz) * b2 + oy * sy * t2) / l2)) : 0;
      ox -= t * sx; oy -= t * sy; oz -= t * sz; r += (rR[to] - r) * t;
    }
    // the distance to the ellipse, as its circle's over the slope there
    const ex = ox * broad, ey = oy * tall, ez = oz * broad, rho = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6;
    const nx = ex * broad, ny = ey * tall, nz = ez * broad, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-6;
    hit[0] = (rho - r) * rho / l; hit[1] = nx / l; hit[2] = ny / l; hit[3] = nz / l; hit[4] = k;
    return hit[0];
  }
  // how much of another turn the ring hit[4] is to ring k: rings close along the same strand are the strand running on
  function apart(k) {
    const o = hit[4];
    if (rStrand[o] !== rStrand[k]) return 1;
    const gap = Math.abs(rA[o] - rA[k]), rr = rR[k] + rR[o], d = hypot(rC[3 * o] - rC[3 * k], rC[3 * o + 1] - rC[3 * k + 1], rC[3 * o + 2] - rC[3 * k + 2]);
    return Math.min(1, Math.max(0, (gap - 2 * rr) / (0.5 * rr), (gap / Math.max(d, 1e-3) - 1.2) / 0.6));
  }
  const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
  const firstRing = new Int32Array(capacity + 2), lastRing = new Int32Array(capacity + 2);
  // What the first pass finds and the second uses: for each point near another turn, the point, the distance, the other
  // turn's normal there and how much of another turn it is.
  const MEET = 7;
  let met = new Float32Array(MEET * 32768), meets = 0;
  function meeting() {
    meets = 0;
    const wide = Math.max(MELD, SHADED, blend);
    const room = () => { if ((meets + 1) * MEET > met.length) { const more = new Float32Array(met.length * 2); more.set(met); met = more; } };
    for (let k = 0; k < rings; k++) {
      if (!fresh[k]) continue;
      const node = rNode[k], g = 3 * k, x0 = rC[g], y0 = rC[g + 1], z0 = rC[g + 2], own = rR[k];
      if (node < 0 || !touches[node]) continue;
      // (down in the cone nobody sees how the turns meet)
      if (y0 < -1.3 * own - 0.4 && hypot(x0, z0) < cone.rimR) continue;
      const base = k * ROW;
      const from = meets;
      for (let q = 0; q < touches[node]; q++) {
        let at = ringOf[touch[node * BRANCH + q]]; if (at < 0) continue;
        const s = rStrand[at], self = s === rStrand[k];
        let lo = firstRing[s], hi = lastRing[s];
        let near = Infinity;     // the ring of that run nearest to this one
        for (let i = Math.max(lo, at - 2 * sub); i <= Math.min(hi, at + 2 * sub); i++) {
          const d = (rC[3 * i] - x0) ** 2 + (rC[3 * i + 1] - y0) ** 2 + (rC[3 * i + 2] - z0) ** 2;
          if (d < near) { near = d; at = i; }
        }
        const other = rR[at] * (1 + Math.max(0, rQ[2 * at + 1])), much = own * (1 + DEPTH) * (1 + Math.max(0, rQ[2 * k + 1]));
        if (Math.sqrt(near) > other + much + wide) continue;
        hit[4] = at;
        let w = apart(k);
        if (w <= 0) continue;
        if (self) {      // the strand's own next bit is not looked at: walked along to it, every point is inside it
          const clear = 1.2 * (own + rR[at]);
          let i = at;
          if (at > k) { while (i > lo && rA[i - 1] - rA[k] > clear) i--; lo = i; } else { while (i < hi && rA[k] - rA[i + 1] > clear) i++; hi = i; }
        }
        const dx = rC[3 * at] - x0, dy = rC[3 * at + 1] - y0, dz = rC[3 * at + 2] - z0, most = (other + wide) ** 2;
        let start = at;
        // every other point is measured; one between two that are near takes the middle of theirs (the distance runs
        // smoothly round the section), and one at the edge of the near part is measured too
        for (let pass = 0; pass < 2; pass++) for (let v0 = pass; v0 < RING; v0 += 2) {
          const v = (base + v0) * 3, m = 5 * v0;
          if (pass === 1) {
            const l = m - 5, r = 5 * ((v0 + 1) % RING), nl = reach[l] < wide, nr = reach[r] < wide;
            if (!nl && !nr) continue;
            if (nl && nr) {
              room();
              const e = meets++ * MEET, hx = reach[l + 1] + reach[r + 1], hy = reach[l + 2] + reach[r + 2], hz = reach[l + 3] + reach[r + 3], hl = hypot(hx, hy, hz) || 1;
              met[e] = v; met[e + 1] = 0.5 * (reach[l] + reach[r]); met[e + 2] = hx / hl; met[e + 3] = hy / hl; met[e + 4] = hz / hl; met[e + 5] = 0.5 * (reach[l + 4] + reach[r + 4]);
              continue;
            }
          }
          reach[m] = Infinity;
          // (only the side of the strand that faces the other turn)
          const ax = position[v] - star[v] - x0, ay = position[v + 1] - star[v + 1] - y0, az = position[v + 2] - star[v + 2] - z0;
          const toward = ax * dx + ay * dy + az * dz;
          if (toward < -0.25 * near) continue;
          const ex = ax - dx, ey = ay - dy, ez = az - dz;
          if (ex * ex + ey * ey + ez * ez > most * 1.2) continue;
          const b = reachOf(ax + x0, ay + y0, az + z0, start, lo, hi);
          start = hit[4];
          if (b >= wide) continue;
          if (self && (w = apart(k)) <= 0) continue;
          room();
          const e = meets++ * MEET;
          met[e] = v; met[e + 1] = b; met[e + 2] = hit[1]; met[e + 3] = hit[2]; met[e + 4] = hit[3]; met[e + 5] = w;
          for (let q = 0; q < 5; q++) reach[m + q] = met[e + 1 + q];
        }
      }
      // the ridges flattened by the nearest of the turns: how much of the star is kept, for now in `ridge`
      for (let i = from; i < meets; i++) {
        const e = i * MEET, v = met[e], b = met[e + 1];
        const keep = 1 - met[e + 5] * (1 - smooth(b / MELD));
        if (keep < kept[v / 3 - base]) kept[v / 3 - base] = keep;
      }
      for (let i = from; i < meets; i++) {
        const e = i * MEET, v = met[e], j = v / 3 - base;
        // (the distance follows: the point moves along the star's way out)
        met[e + 6] = met[e + 1] + kept[j] * (star[v] * met[e + 2] + star[v + 1] * met[e + 3] + star[v + 2] * met[e + 4]);
      }
      if (meets > from) for (let j = 0; j < RING; j++) {
        const lost = 1 - kept[j]; if (lost <= 0) continue;
        const v = (base + j) * 3; kept[j] = 1;
        for (let q = 0; q < 3; q++) position[v + q] -= star[v + q] * lost;
        const y = position[v + 1];
        if (y < 0) {      // the hollows come out as they flatten: not into the wafer
          const rad = hypot(position[v], position[v + 2]), inner = Math.max(0, wallAt(y) - 0.03), outer = wallAt(y) + cone.wall + 0.07;
          if (rad > inner && rad < outer) { const to = (rad - inner < outer - rad ? inner : outer) / rad; position[v] *= to; position[v + 2] *= to; }
        }
        ridge[base + j] += (0.4 - ridge[base + j]) * lost;
        if (j === 0) { const e = v + 3 * RING; for (let q = 0; q < 3; q++) position[e + q] = position[v + q]; ridge[base + RING] = ridge[base]; }
      }
    }
  }
  const kept = new Float32Array(RING).fill(1), reach = new Float64Array(5 * RING);     // (reach: what was measured round the ring at hand)
  // The crease where two turns lie together. The surfaces are left where they are, so they meet in one clean thin line
  // as on a real one (moved onto a common surface they lay in each other's way and the line came out torn). A point
  // down in the crease sees less sky, the less the more the two surfaces face each other, and within `blend` of the
  // line its normal leans toward the other turn's, so the light runs from one into the other over a rounded join.
  function crease() {
    for (let i = 0; i < meets; i++) {
      const at = i * MEET, v = met[at], b = met[at + 6], w = met[at + 5], hx = met[at + 2], hy = met[at + 3], hz = met[at + 4];
      let nx = normal[v], ny = normal[v + 1], nz = normal[v + 2];
      const face = nx * hx + ny * hy + nz * hz, wedge = w * smooth(1 - Math.max(0, b) / SHADED);
      shade[v / 3] *= 1 - 0.6 * wedge * wedge * (1 - smooth(0.5 + 0.5 * face));
      if (blend > 0 && b < blend) {
        const q = 0.4 * w * smooth(1 - Math.max(0, b) / blend);
        nx += hx * q; ny += hy * q; nz += hz * q;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (l > 0.3) { normal[v] = nx / l; normal[v + 1] = ny / l; normal[v + 2] = nz / l; }
      }
      if (v / 3 % ROW === 0) {   // the seam's other side
        const e = v + 3 * RING;
        for (let q = 0; q < 3; q++) normal[e + q] = normal[v + q];
        shade[e / 3] = shade[v / 3];
      }
    }
  }
  const joined = [];      // per strand: where in `index` its faces are, from which ring to which (they are the same every time)
  function join(from, to) {     // the faces between rings `from`..`to`
    const was = joined[strandNo], had = was && was.index === index && was.at === indices && was.from === from ? Math.min(to, was.to) : from;
    joined[strandNo] = { index, at: indices, from, to };
    joined.length = strandNo + 1;       // (what came after it may be written over)
    indices += (had - from) * RING * 6;
    for (let k = had; k < to; k++) for (let j = 0; j < RING; j++) {
      const a = k * ROW + j, b = a + ROW;
      index[indices++] = a; index[indices++] = a + 1; index[indices++] = b;
      index[indices++] = a + 1; index[indices++] = b + 1; index[indices++] = b;
    }
  }
  // normals of the rings `from`..`to`, from the faces round each vertex
  function shadeNormals(from, to) {
    for (let k = from; k <= to; k++) {
      if (!fresh[k]) continue;
      const ku = k > from ? k - 1 : k, kd = k < to ? k + 1 : k;
      for (let j = 0; j < ROW; j++) {
        const jl = j === 0 ? RING - 1 : j - 1, jr = j === RING ? 1 : j + 1;
        const a = (ku * ROW + j) * 3, b = (kd * ROW + j) * 3, l = (k * ROW + jl) * 3, r = (k * ROW + jr) * 3;
        const ax = position[b] - position[a], ay = position[b + 1] - position[a + 1], az = position[b + 2] - position[a + 2];
        const cx = position[r] - position[l], cy = position[r + 1] - position[l + 1], cz = position[r + 2] - position[l + 2];
        let x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;     // round the ring x along the strand: outward
        const len = hypot(x, y, z);
        const v = (k * ROW + j) * 3;
        if (len > 1e-9) { normal[v] = x / len; normal[v + 1] = y / len; normal[v + 2] = z / len; }
        else { normal[v] = 0; normal[v + 1] = 1; normal[v + 2] = 0; }
      }
    }
  }

  // a dome over a free end: rings that shrink as they move out along the strand
  let run = 0;     // cm along the strand to the ring being drawn
  function cap(i, dir, along, node) {
    const r = pr[i], n = pn[i] >= 0 ? pn[i] : node;
    const k = n * 3, tx = tan[k] , ty = tan[k + 1], tz = tan[k + 2];
    const order = dir < 0 ? [CAP, CAP - 1, CAP - 2, CAP - 3] : [1, 2, 3, CAP];
    for (const q of order) {
      const a = q / CAP * Math.PI / 2, off = Math.sin(a) * r * 0.8 * dir, rr = Math.max(Math.cos(a), 0.02) * r, at = run;
      run = at + off;
      ring(px[i] + tx * off, py[i] + ty * off, pz[i] + tz * off, tx, ty, tz, ref[k], ref[k + 1], ref[k + 2], rr, ps[i], along + off / 1.6, n, n, 0);
      run = at;
    }
  }

  // The free end of a strand, where it parted from the nozzle: soft serve necks there and is left as a point that
  // leans the way it was last carried. The nodes give a blunt end, so the last TIP cm are drawn thinner toward the
  // end, a short point is added beyond it, and the thread that snapped is left out. `much` (0..1) eases it in.
  function point(n, much) {
    if (much <= 0) return n;
    while (n > 4 && pr[n - 1] < THREAD && hypot(px[n - 1] - px[n - 2], py[n - 1] - py[n - 2], pz[n - 1] - pz[n - 2]) > 0.45) n--;
    // which way the end was heading, and its level part: the point leans that way
    const j = Math.max(0, n - 6);
    let hx = px[n - 1] - px[j], hz = pz[n - 1] - pz[j];
    const hl = hypot(hx, hz);
    if (hl > 0.05) { hx /= hl; hz /= hl; } else { hx = 1; hz = 0; }
    let dx = px[n - 1] - px[n - 2], dy = py[n - 1] - py[n - 2], dz = pz[n - 1] - pz[n - 2];
    const dl = hypot(dx, dy, dz) || 1, climbs = (py[n - 1] - py[j]) / (hypot(px[n - 1] - px[j], py[n - 1] - py[j], pz[n - 1] - pz[j]) || 1);
    dx = dx / dl * 0.5 + hx * 0.25; dy = dy / dl * 0.5 + 0.75; dz = dz / dl * 0.5 + hz * 0.25;
    let el = hypot(dx, dy, dz);
    // The nozzle draws the point up as the cone goes down, and what is drawn thin sets as it is: on top of the pile the
    // end winds in to the middle and stands up. (An end that has gone over the side hangs as it lies, and one that runs
    // up already is left to.)
    const from = Math.max(0, n - 26);
    let high = py[n - 1], mx = 0, mz = 0;
    for (let i = from; i < n; i++) { high = Math.max(high, py[i]); mx += px[i] / (n - from); mz += pz[i] / (n - from); }
    let stand = Math.min(1, Math.max(0, 2.6 - (high - py[n - 1]))) * Math.min(1, Math.max(0, (3 - hypot(px[n - 1], pz[n - 1])) / 0.8))
      * Math.min(1, Math.max(0, 1.5 - 2.5 * climbs)) * Math.min(1, Math.max(0, py[n - 1] - 1));
    stand *= much;
    const gap = hypot(mx - px[n - 1], mz - pz[n - 1]), draw = Math.min(0.7, 0.9 / (gap || 1));      // (a wide last turn is not dragged across the pile)
    if (stand > 0) {
      let s = 0;
      for (let i = n - 1; i >= 0 && s < WIND; i--) {
        if (i < n - 1) s += hypot(px[i + 1] - px[i], py[i + 1] - py[i], pz[i + 1] - pz[i]);
        let e = Math.max(0, 1 - s / WIND); e = e * e * (3 - 2 * e) * stand;
        ox_[i] = px[i] + (mx - px[i]) * draw * e; oy_[i] = py[i] + (high + STAND * e - py[i]) * e; oz_[i] = pz[i] + (mz - pz[i]) * draw * e;
        sx[i] = 1;
        if (s >= WIND || i === 0) { sx[i] = 0; }
      }
      for (let i = n - 1; i >= 0 && sx[i] === 1; i--) { px[i] = ox_[i]; py[i] = oy_[i]; pz[i] = oz_[i]; sx[i] = 0; }
      const u = Math.min(1, stand);
      dx = dx / el * (1 - u); dy = dy / el * (1 - u) + u; dz = dz / el * (1 - u);
      el = hypot(dx, dy, dz) || 1;
    }
    // a few more control points beyond the end: drawn up by the nozzle, then bowed over by their own weight
    const top = pr[n - 1];
    for (let q = 1; q <= DRAWN; q++) {
      const u = q / DRAWN * much, over = u * u * 1.5;
      const ex = dx / el * (1 - u) + hx * over, ey = dy / el * (1 - u) + 0.9 * u * (1 - 0.75 * u), ez = dz / el * (1 - u) + hz * over, l = hypot(ex, ey, ez) || 1;
      px[n] = px[n - 1] + ex / l * 0.3 * much; py[n] = py[n - 1] + ey / l * 0.3 * much; pz[n] = pz[n - 1] + ez / l * 0.3 * much;
      pr[n] = top; ps[n] = 1; pn[n] = pn[n - 1]; n++;
    }
    let s = DRAWN * 0.3 * (1 - much);
    for (let i = n - 1; i >= 0 && s < TIP; i--) {
      if (i < n - 1) s += hypot(px[i + 1] - px[i], py[i + 1] - py[i], pz[i + 1] - pz[i]);
      if (s >= TIP) break;
      tailFrom = i;
      const u = s / TIP, thin = 0.09 + 0.91 * u, lean = (1 - u) * (1 - u) * 0.26 * much;
      pr[i] *= 1 + (thin - 1) * much; ps[i] += (1 - ps[i]) * (1 - u) * much;
      px[i] += hx * lean; pz[i] += hz * lean; py[i] -= lean * 0.25;
    }
    return n;
  }

  function strand(c, a, b, toNozzle) {
    const { pos, radius, squash } = c;
    let n = 0;
    for (let i = a; i <= b; i++) { px[n] = pos[i * 3]; py[n] = pos[i * 3 + 1]; pz[n] = pos[i * 3 + 2]; pr[n] = radius[i]; ps[n] = squash[i]; pn[n] = i; n++; }
    if (toNozzle) {    // run on into the opening, a little way up it, so no gap shows
      px[n] = c.nozzle.x; py[n] = c.nozzle.y + 0.5; pz[n] = c.nozzle.z; pr[n] = pr[n - 1]; ps[n] = 1; pn[n] = -1; n++;
    }
    if (n === 1) {     // a lone node: a short stub, so it shows as a drop
      px[1] = px[0]; py[1] = py[0] + Math.max(0.05, pr[0] * 0.4); pz[1] = pz[0]; pr[1] = pr[0] * 0.7; ps[1] = ps[0]; pn[1] = pn[0]; n = 2;
    }
    const solidStrand = c.state[a] !== LOST;
    tailFrom = n + 1;
    // the end of the pour is drawn out to a point, and so is an end that parted thin; an end torn off thick is left round
    if (!toNozzle && solidStrand && n > 3) n = point(n, b === c.count - 1 ? tip : pr[n - 1] < 0.6 ? 1 : 0);
    // smoothing: the nodes are a coarse line down the middle of something soft (the ends are held)
    const fixed = toNozzle ? n - 2 : n - 1;
    for (let i = 0; i < n; i++) { ox_[i] = px[i]; oy_[i] = py[i]; oz_[i] = pz[i]; }
    for (let pass = 0; pass < 2 * TAUBIN; pass++) {
      const k = pass % 2 === 0 ? LAMBDA : MU;
      for (let i = 1; i < fixed; i++) {
        sx[i] = px[i] + k * (0.5 * (px[i - 1] + px[i + 1]) - px[i]); sy[i] = py[i] + k * (0.5 * (py[i - 1] + py[i + 1]) - py[i]);
        sz[i] = pz[i] + k * (0.5 * (pz[i - 1] + pz[i + 1]) - pz[i]);
      }
      for (let i = 1; i < fixed; i++) { px[i] = sx[i]; py[i] = sy[i]; pz[i] = sz[i]; }
    }
    // A real bend tighter than the strand is thick is not cut short: there smoothing may only move a node a little.
    // (A kink is a small zigzag between neighbours; a bend turns the same way over the nodes on either side.)
    for (let i = 2; i < Math.min(fixed, tailFrom) - 1 && i < n - 2; i++) {
      const ax = ox_[i] - ox_[i - 2], ay = oy_[i] - oy_[i - 2], az = oz_[i] - oz_[i - 2];
      const bx = ox_[i + 2] - ox_[i], by = oy_[i + 2] - oy_[i], bz = oz_[i + 2] - oz_[i];
      const la = hypot(ax, ay, az), lb = hypot(bx, by, bz);
      if (la < 1e-4 || lb < 1e-4) continue;
      const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb))));
      if (turn < 0.9 || (la + lb) > 3 * pr[i]) continue;      // not a bend, or one wide for the strand
      // and a bend, not a crumple: each node on it turns the same way as its neighbours (in cream pressed into a heap the
      // nodes zigzag, and held there the surface kept every zigzag as a crease)
      let same = true;
      for (let j = i - 1; j <= i + 1 && same; j++) {
        const ux = ox_[j] - ox_[j - 1], uy = oy_[j] - oy_[j - 1], uz = oz_[j] - oz_[j - 1];
        const vx = ox_[j + 1] - ox_[j], vy = oy_[j + 1] - oy_[j], vz = oz_[j + 1] - oz_[j];
        const wx = ox_[j + 2] - ox_[j + 1], wy = oy_[j + 2] - oy_[j + 1], wz = oz_[j + 2] - oz_[j + 1];
        // the bend at j and at j + 1, as the change of direction: they point the same way round on a bend
        const lu = hypot(ux, uy, uz) || 1, lv = hypot(vx, vy, vz) || 1, lw = hypot(wx, wy, wz) || 1;
        const k1 = [vx / lv - ux / lu, vy / lv - uy / lu, vz / lv - uz / lu], k2 = [wx / lw - vx / lv, wy / lw - vy / lv, wz / lw - vz / lv];
        if (k1[0] * k2[0] + k1[1] * k2[1] + k1[2] * k2[2] < 0) same = false;
      }
      if (!same) continue;
      const dx = px[i] - ox_[i], dy = py[i] - oy_[i], dz = pz[i] - oz_[i], d = hypot(dx, dy, dz), most = 0.12;
      if (d > most) { const q = most / d; px[i] = ox_[i] + dx * q; py[i] = oy_[i] + dy * q; pz[i] = oz_[i] + dz * q; }
    }
    // Cream does not fold at a point: a strand bent sharper than about its own thickness allows rounds the fold over
    // a few nodes. Where the path turns tighter than ROUNDED x the radius, the node is drawn toward its neighbours, a
    // little at a time, until the turn is spread into an arc (the physics can fold the chain at a single node; swept
    // round that, the surface showed a cut across the fold).
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (let i = 1; i < Math.min(fixed, tailFrom); i++) {
        const ax = px[i] - px[i - 1], ay = py[i] - py[i - 1], az = pz[i] - pz[i - 1];
        const bx = px[i + 1] - px[i], by = py[i + 1] - py[i], bz = pz[i + 1] - pz[i];
        const la = hypot(ax, ay, az), lb = hypot(bx, by, bz);
        if (la < 1e-4 || lb < 1e-4) continue;
        const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb))));
        // the arc through here is wide enough; or, where it bends back against the way the strand turns on either side
        // (a little S at the foot of a fold), wide enough for the whole strand: tighter, its outside would fold over
        let need = ROUNDED;
        if (i > 1 && i < n - 2) {
          const kx = bx / lb - ax / la, ky = by / lb - ay / la, kz = bz / lb - az / la;
          const back = (j, s) => {
            const ux = px[j] - px[j - 1], uy = py[j] - py[j - 1], uz = pz[j] - pz[j - 1], vx = px[j + 1] - px[j], vy = py[j + 1] - py[j], vz = pz[j + 1] - pz[j];
            const lu = hypot(ux, uy, uz) || 1, lv = hypot(vx, vy, vz) || 1;
            return s * ((vx / lv - ux / lu) * kx + (vy / lv - uy / lu) * ky + (vz / lv - uz / lu) * kz) < 0;
          };
          if (back(i - 1, 1) || back(i + 1, 1)) need = 1;
        }
        if (turn * need * pr[i] <= 0.5 * (la + lb)) continue;
        const mx = 0.5 * (px[i - 1] + px[i + 1]), my = 0.5 * (py[i - 1] + py[i + 1]), mz = 0.5 * (pz[i - 1] + pz[i + 1]);
        px[i] += 0.5 * (mx - px[i]); py[i] += 0.5 * (my - py[i]); pz[i] += 0.5 * (mz - pz[i]);
        moved = true;
      }
      if (!moved) break;
    }
    // the ridge direction at each control point: the node's own, turned with the least rotation from the node's tangent
    // to the way the drawn path runs there (rounded, the path can run well off the line through the nodes, and the
    // node's ridge direction laid onto it as it was jumped from one node to the next)
    for (let i = 0; i < n; i++) {
      const k = (pn[i] >= 0 ? pn[i] : pn[Math.max(0, i - 1)]) * 3;
      const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i;
      let ux = px[b] - px[a], uy = py[b] - py[a], uz = pz[b] - pz[a];
      const ul = hypot(ux, uy, uz);
      let x = ref[k], y = ref[k + 1], z = ref[k + 2];
      if (ul > 1e-6) {
        ux /= ul; uy /= ul; uz /= ul;
        const tx = tan[k], ty = tan[k + 1], tz = tan[k + 2], c = tx * ux + ty * uy + tz * uz;
        if (c > -0.999) {
          // Rodrigues with axis t x u and angle acos(c): v' = v c + (w x v) + w (w . v) / (1 + c), w = t x u
          const wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux, wv = (wx * x + wy * y + wz * z) / (1 + c);
          const cx = wy * z - wz * y, cy = wz * x - wx * z, cz = wx * y - wy * x;
          x = x * c + cx + wx * wv; y = y * c + cy + wy * wv; z = z * c + cz + wz * wv;
        }
      }
      rx_[i] = x; ry_[i] = y; rz_[i] = z;
    }
    // and it turns gently along the strand: where the chain is crumpled its nodes' own directions differ a little each
    // way, and the ridges ran down the coil in a zigzag
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < fixed; i++) { sx[i] = 0.25 * (rx_[i - 1] + rx_[i + 1]) + 0.5 * rx_[i]; sy[i] = 0.25 * (ry_[i - 1] + ry_[i + 1]) + 0.5 * ry_[i]; sz[i] = 0.25 * (rz_[i - 1] + rz_[i + 1]) + 0.5 * rz_[i]; }
      for (let i = 1; i < fixed; i++) { const l = hypot(sx[i], sy[i], sz[i]); if (l > 0.2) { rx_[i] = sx[i] / l; ry_[i] = sy[i] / l; rz_[i] = sz[i] / l; } }
    }
    // how thick and how flattened the strand is changes gently along it: a jump from one node to the next would show as a step
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < fixed; i++) { sx[i] = ps[i] + 0.5 * (0.5 * (ps[i - 1] + ps[i + 1]) - ps[i]); sr[i] = pr[i] + 0.4 * (0.5 * (pr[i - 1] + pr[i + 1]) - pr[i]); }
      for (let i = 1; i < fixed; i++) { ps[i] = sx[i]; pr[i] = sr[i]; }
    }
    solid = solidStrand;
    // how the strand bends at each control point (toward the middle of the bend, as long as 1 / its radius);
    // between points it is blended, so the surface held back on the inside of a tight bend has no steps in it
    bx_[0] = by_[0] = bz_[0] = 0; bx_[n - 1] = by_[n - 1] = bz_[n - 1] = 0;
    for (let i = 1; i < n - 1; i++) {
      const ax = px[i] - px[i - 1], ay = py[i] - py[i - 1], az = pz[i] - pz[i - 1];
      const cx = px[i + 1] - px[i], cy = py[i + 1] - py[i], cz = pz[i + 1] - pz[i];
      const la = hypot(ax, ay, az), lc = hypot(cx, cy, cz);
      if (la < 1e-4 || lc < 1e-4) { bx_[i] = by_[i] = bz_[i] = 0; continue; }
      const q = 2 / (la + lc);
      bx_[i] = (cx / lc - ax / la) * q; by_[i] = (cy / lc - ay / la) * q; bz_[i] = (cz / lc - az / la) * q;
    }
    // where a straight run meets a bend, the points on either side see only half of it: each point takes the tightest
    // bend among itself and its neighbours, so the surface is held back all the way through the join
    for (let i = 0; i < n; i++) {
      let best = i, top = hypot(bx_[i], by_[i], bz_[i]);
      const own = top;
      for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) {
        const m = hypot(bx_[j], by_[j], bz_[j]);
        if (m > top) { top = m; best = j; }
      }
      // (its own direction is kept only where it turns the same way: a point that bends a little the other way, as at the
      // foot of a fold, given the neighbour's tightness in its own direction pulled in the outside of the fold)
      const same = own > 1e-4 && bx_[i] * bx_[best] + by_[i] * by_[best] + bz_[i] * bz_[best] > 0;
      const from = same ? i : best, q = same ? top / own : 1;
      cx_[i] = bx_[from] * q; cy_[i] = by_[from] * q; cz_[i] = bz_[from] * q;
    }
    // and it comes in over two points, not one: a straight run next to a bend is held back half as far
    for (let i = 0; i < n; i++) { bx_[i] = cx_[i]; by_[i] = cy_[i]; bz_[i] = cz_[i]; }
    for (let i = 0; i < n; i++) {
      if (hypot(bx_[i], by_[i], bz_[i]) > 1e-4) continue;
      const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i;
      cx_[i] = 0.5 * (bx_[a] + bx_[b]); cy_[i] = 0.5 * (by_[a] + by_[b]); cz_[i] = 0.5 * (bz_[a] + bz_[b]);
    }
    // how much each point's section is pressed on the inside of its bend, widened to the two points either side and
    // then blurred, so the pressing comes in over a few rings and is no less at the tightest point; the bend direction
    // is blurred with it, to press toward on the straight points it reaches
    for (let i = 0; i < n; i++) {
      const kl = hypot(cx_[i], cy_[i], cz_[i]);
      sq_[i] = kl > 1e-4 ? 1 - pressFor(pr[i] * (1 + (STAR_MAX - 1) * Math.min(1, pr[i] / 0.75)), HOLD * 0.7 / kl) : 0;
      qx_[i] = cx_[i]; qy_[i] = cy_[i]; qz_[i] = cz_[i];
    }
    for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) m = Math.max(m, sq_[j]); bx_[i] = m; }
    for (let i = 0; i < n; i++) sq_[i] = bx_[i];
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) { bx_[i] = sq_[i]; ox_[i] = qx_[i]; oy_[i] = qy_[i]; oz_[i] = qz_[i]; }
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        sq_[i] = 0.25 * bx_[a] + 0.5 * bx_[i] + 0.25 * bx_[b];
        qx_[i] = 0.25 * ox_[a] + 0.5 * ox_[i] + 0.25 * ox_[b];
        qy_[i] = 0.25 * oy_[a] + 0.5 * oy_[i] + 0.25 * oy_[b];
        qz_[i] = 0.25 * oz_[a] + 0.5 * oz_[i] + 0.25 * oz_[b];
      }
    }
    const first = rings;
    strandNo++; firstRing[strandNo] = rings; run = 0;
    let along = a * 0.31;     // so the surface grain does not slide as the strand grows at the other end
    cap(0, -1, along, a);
    for (let i = 0; i < n - 1; i++) {
      const i0 = i > 0 ? i - 1 : i, i3 = i < n - 2 ? i + 2 : i + 1;
      const na = pn[i], nb = pn[i + 1] >= 0 ? pn[i + 1] : pn[i];
      const seg = hypot(px[i + 1] - px[i], py[i + 1] - py[i], pz[i + 1] - pz[i]);
      const steps = i === n - 2 ? sub + 1 : sub;
      // the segment's end tangents for the centripetal spline
      const k0 = Math.sqrt(Math.max(1e-6, hypot(px[i] - px[i0], py[i] - py[i0], pz[i] - pz[i0])));
      const k1 = Math.sqrt(Math.max(1e-6, seg)), k2 = Math.sqrt(Math.max(1e-6, hypot(px[i3] - px[i + 1], py[i3] - py[i + 1], pz[i3] - pz[i + 1])));
      const dx = px[i + 1] - px[i], dy = py[i + 1] - py[i], dz = pz[i + 1] - pz[i];
      let mx1 = dx, my1 = dy, mz1 = dz, mx2 = dx, my2 = dy, mz2 = dz;
      if (i0 !== i) {
        mx1 = ((px[i] - px[i0]) / k0 - (px[i + 1] - px[i0]) / (k0 + k1) + dx / k1) * k1;
        my1 = ((py[i] - py[i0]) / k0 - (py[i + 1] - py[i0]) / (k0 + k1) + dy / k1) * k1;
        mz1 = ((pz[i] - pz[i0]) / k0 - (pz[i + 1] - pz[i0]) / (k0 + k1) + dz / k1) * k1;
      }
      if (i3 !== i + 1) {
        mx2 = (dx / k1 - (px[i3] - px[i]) / (k1 + k2) + (px[i3] - px[i + 1]) / k2) * k1;
        my2 = (dy / k1 - (py[i3] - py[i]) / (k1 + k2) + (py[i3] - py[i + 1]) / k2) * k1;
        mz2 = (dz / k1 - (pz[i3] - pz[i]) / (k1 + k2) + (pz[i3] - pz[i + 1]) / k2) * k1;
      }
      if (pn[i] >= 0 && ringOf[pn[i]] < 0) ringOf[pn[i]] = rings;
      const at = run;
      const rest = na >= 0 && i < n - 8 && i < tailFrom - 4 && c.state[na] === SET && !(toNozzle && i >= n - 60 && py[i] > c.nozzle.y - 2) && carried(i, na, dx, dy, dz, seg || 1);
      under = toNozzle && i >= n - 60 ? c.nozzle : null;
      mouth = toNozzle && i >= n - 7 && hypot(px[i] - c.nozzle.x, pz[i] - c.nozzle.z) < 0.9 ? c.nozzle : null;
      for (let q = 0; q < steps; q++) {
        run = at + seg * q / sub;
        const t = q / sub, t2 = t * t, t3 = t2 * t;
        // centripetal Catmull-Rom through the nodes (knots spaced by the square root of the distance), written as a
        // Hermite segment, and its derivative for the tangent: the uniform kind swung its tangent back and forth just
        // before a sharp fold and folded the outside of the surface over itself there (Yuksel, Schaefer and Keyser 2011)
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        const g00 = 6 * t2 - 6 * t, g10 = 3 * t2 - 4 * t + 1, g01 = -6 * t2 + 6 * t, g11 = 3 * t2 - 2 * t;
        const x = h00 * px[i] + h10 * mx1 + h01 * px[i + 1] + h11 * mx2;
        const y = h00 * py[i] + h10 * my1 + h01 * py[i + 1] + h11 * my2;
        const z = h00 * pz[i] + h10 * mz1 + h01 * pz[i + 1] + h11 * mz2;
        if (rest) { carry(x, y, z); continue; }
        let tx = g00 * px[i] + g10 * mx1 + g01 * px[i + 1] + g11 * mx2;
        let ty = g00 * py[i] + g10 * my1 + g01 * py[i + 1] + g11 * my2;
        let tz = g00 * pz[i] + g10 * mz1 + g01 * pz[i + 1] + g11 * mz2;
        const tl = hypot(tx, ty, tz);
        if (tl > 1e-6) { tx /= tl; ty /= tl; tz /= tl; } else { tx = tan[na * 3]; ty = tan[na * 3 + 1]; tz = tan[na * 3 + 2]; }
        const kx = cx_[i] * (1 - t) + cx_[i + 1] * t, ky = cy_[i] * (1 - t) + cy_[i + 1] * t, kz = cz_[i] * (1 - t) + cz_[i + 1] * t;
        const nx = rx_[i] * (1 - t) + rx_[i + 1] * t, ny = ry_[i] * (1 - t) + ry_[i + 1] * t, nz = rz_[i] * (1 - t) + rz_[i + 1] * t;
        const r = Math.max(0.01, pr[i] * (1 - t) + pr[i + 1] * t), s = ps[i] * (1 - t) + ps[i + 1] * t;
        ring(x, y, z, tx, ty, tz, nx, ny, nz, r, s, along + seg * t / 1.6, na, nb, pn[i + 1] >= 0 ? t : 0, kx, ky, kz,
          sq_[i] * (1 - t) + sq_[i + 1] * t, qx_[i] * (1 - t) + qx_[i + 1] * t, qy_[i] * (1 - t) + qy_[i + 1] * t, qz_[i] * (1 - t) + qz_[i + 1] * t);
      }
      along += seg / 1.6; run = at + seg;
    }
    mouth = under = null;
    if (!toNozzle) cap(n - 1, 1, along, b);
    const last = rings - 1; lastRing[strandNo] = last;
    if (last > first) join(first, last);
  }

  // whether the cream is where it was the last few times (the hidden sky and the creases take four to come round)
  const lastPos = new Float32Array(3 * capacity), lastR = new Float32Array(2 * capacity), lastS = new Uint8Array(2 * capacity);
  let lastCount = -1, lastKey = '', lastHow = '', stillFor = 0;
  function unchanged(c, ...how) {
    const { count, pos, radius, squash, state, head } = c, key = `${how} ${sub} ${!!c.attached} ${tip}`, N = c.nozzle;
    let same = count === lastCount && key === lastKey && !c.attached && !out.resized;
    if (same) for (let i = 0; i < 3 * count; i++) if (Math.abs(pos[i] - lastPos[i]) > 2e-3) { same = false; break; }
    if (same) for (let i = 0; i < count; i++) if (Math.abs(radius[i] - lastR[2 * i]) > 2e-3 || Math.abs(squash[i] - lastR[2 * i + 1]) > 2e-3 || state[i] !== lastS[2 * i] || head[i] !== lastS[2 * i + 1]) { same = false; break; }
    if (same) return ++stillFor > 8;
    if (`${how}` !== lastHow || count < lastCount) drawnAt.fill(-1);      // another cone, or another cream
    stillFor = 0; lastCount = count; lastKey = key; lastHow = `${how}`;
    if (count > capacity) return false;
    lastPos.set(pos.subarray(0, 3 * count));
    for (let i = 0; i < count; i++) { lastR[2 * i] = radius[i]; lastR[2 * i + 1] = squash[i]; lastS[2 * i] = state[i]; lastS[2 * i + 1] = head[i]; }
    return false;
  }

  // Fill the arrays from the cream as it is now. `rimR` is the cone's rim, for the shade inside the cone.
  // lost: whether cream that fell off is drawn (while playing it is seen falling; once handed over, only the cone counts)
  // blend: how wide the rounded join between two touching turns is drawn (cm; 0: they meet in a crease)
  function build(c, { rimR = 2.8, wall = 0.22, height = 12, below = -45, lost: withLost = true, blend: wide = BLEND } = {}) {
    blend = Math.max(0, wide);
    cone.rimR = rimR; cone.wall = wall; cone.height = height;
    // the point at the newest end forms over a moment once the strand has parted from the nozzle
    if (c.attached) tip = 0;
    else if (typeof c.time === 'number' && clock !== null && c.time >= clock) tip = Math.min(1, tip + (c.time - clock) / 0.35);
    else tip = 1;
    clock = typeof c.time === 'number' ? c.time : null;
    const { count, head, state, pos } = c;
    // cream that lies still, with nothing left to ease in, is as it was drawn last time
    out.same = unchanged(c, rimR, wall, height, below, withLost, wide);
    if (out.same) return out;
    rings = 0; indices = 0; out.resized = false;
    if (count > capacity) throw new Error(`the tube was made for ${capacity} nodes, the cream has ${count}`);
    wets = c.wet || null;      // how far each node has melted (0..1), if the cream says
    tangents(c); frames(c); hidden(c, rimR); touching(c);
    ringOf.fill(-1, 0, count); strandNo = 0;
    let a = 0;
    for (let i = 1; i <= count; i++) {
      const cut = i === count || starts(c, i);
      if (!cut) continue;
      const lost = state[a] === LOST;
      if (!(lost && (!withLost || pos[a * 3 + 1] < below))) strand(c, a, i - 1, !lost && i === count && !!c.attached);
      a = i;
    }
    meeting();
    for (let s = 1; s <= strandNo; s++) if (lastRing[s] > firstRing[s]) shadeNormals(firstRing[s], lastRing[s]);
    crease();
    out.vertexCount = rings * ROW; out.indexCount = indices;
    return out;
  }
  return out;
}
