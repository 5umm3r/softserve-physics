// The strand of cream as a surface: the star of the nozzle swept along the nodes the physics reports.
// No renderer is needed here; it fills plain arrays (position, normal, uv, shade, ridge, index) that the picture uploads.
//
// What makes it read as soft serve:
// - the ridges are carried by the material. A node leaves the nozzle with its first ridge toward +x (the nozzle does
//   not turn), and from then on its ridge direction only turns as the strand itself bends, so the ridges lie along a
//   coil the way they do on a real one and never swim;
// - a section pressed from above is lower and wider by the same factor (the physics' squash);
// - where coils lie against each other, or sink into the cone, the surface is shaded by how much of its sky they hide.
import { SET, LOST } from '../shape.js';

export const RING = 48;            // points round the section; a multiple of the lobes, so every ridge has a vertex on it
const ROW = RING + 1;              // the seam is doubled, so the texture can wrap
const CAP = 4;                     // rings that close a free end into a dome
const SPAN = 5;                    // cm: two nodes of a strand further apart than this are drawn as two pieces
const SECTORS = 8;                 // directions round a node for which the hidden sky is worked out
const ROUND = 16;                  // ... and for which the join to the turns it touches is worked out
const NEAR = 3.4;                  // cm: nodes farther than this hide nothing worth working out
const HOLD = 1.1;                  // how near a tight bend's middle its inside is pressed, as a part of the bend's 0.7 / curvature
const EASE = 0.4;                  // share of that from which the pressing eases in
const SPREAD = 0.6;                // how far the pressed inside spreads out across the bend, for how far it is pressed
const ROUNDED = 0.4;               // the tightest a fold is drawn, as a part of the strand's radius
export const BLEND = 0.5;                 // cm: how wide the rounded join between two turns that touch is
const DEPTH = 0.17;                // how far the crests stand out and the valleys sink, as a part of the radius
const COS_TWIST = Math.cos(0.07), SIN_TWIST = Math.sin(0.07);  // the most the ridges turn round the strand between two nodes
const TIP = 2.3;                   // cm of a strand's free end that is drawn out to a point where it parted from the nozzle
const THREAD = 0.3;                // a last node thinner than this, on a long link, is the thread that snapped: not drawn
// The path is smoothed before the surface is made: the nodes are a coarse, kinked line down the middle of something
// soft. Taubin's lambda|mu smoothing (Taubin 1995): each pair of passes pulls every node toward its neighbours by
// LAMBDA, then pushes it back out by -MU. Wrinkles a few nodes long are taken out while a whole turn keeps its size
// (the pass band, 1/LAMBDA + 1/MU = 0.03, lies above a turn of a coil 2 cm across and below a wrinkle of 8 nodes);
// plain pulling strong enough for those wrinkles drew a 2 cm coil in by 13%.
const LAMBDA = 0.6, MU = -0.611, TAUBIN = 100;

// the star: r(angle) = radius * star[j], with the same area as the round strand the physics counts
function starTable(lobes) {
  const f = new Float32Array(ROW), ridge = new Float32Array(ROW);
  let sum = 0;
  for (let j = 0; j < ROW; j++) {
    // round lobes with a narrow groove between them, as the cream comes out of a star nozzle: a crest that came to an
    // edge caught the light as a jagged line, and crests and valleys as round as each other blurred into lumps
    const v = Math.abs(Math.cos(lobes * Math.PI * j / RING));     // 1 on a lobe's crown, 0 in a groove
    f[j] = 1 + DEPTH * (2 * Math.pow(v, 0.6) - 1);
    ridge[j] = v;
    if (j < RING) sum += f[j] * f[j];
  }
  const k = 1 / Math.sqrt(sum / RING);
  for (let j = 0; j < ROW; j++) f[j] *= k;
  return { f, ridge };
}

export function createTube({ capacity = 1024, sub = 3, lobes = 6, live = true } = {}) {
  const { f: STAR, ridge: RIDGE } = starTable(lobes);
  const STAR_MAX = Math.max(...STAR);
  // how much the half of a section facing a tight bend's middle is pressed (1: not at all), for how far it reaches out
  // and how near the middle it may come: eased in from EASE of the way there, never reaching it
  const pressFor = (reach, lim) => {
    const knee = EASE * lim, room = lim - knee;
    return reach > knee ? (knee + room * Math.tanh((reach - knee) / room)) / reach : 1;
  };
  const COS = new Float32Array(ROW), SIN = new Float32Array(ROW);
  for (let j = 0; j < ROW; j++) { COS[j] = Math.cos(2 * Math.PI * j / RING); SIN[j] = Math.sin(2 * Math.PI * j / RING); }

  let maxRings = 0, position, normal, uv, shade, ridge, index;
  function allocate(s) {
    sub = s;
    maxRings = capacity * sub + 64 * (2 * CAP + 2);
    position = new Float32Array(maxRings * ROW * 3); normal = new Float32Array(maxRings * ROW * 3);
    uv = new Float32Array(maxRings * ROW * 2); shade = new Float32Array(maxRings * ROW); ridge = new Float32Array(maxRings * ROW);
    index = new Uint32Array(maxRings * RING * 6);
    out.position = position; out.normal = normal; out.uv = uv; out.shade = shade; out.ridge = ridge; out.index = index;
    out.resized = true;
  }

  // per node: the direction of its first ridge, and how much sky is hidden in each direction round it
  const ref = new Float32Array(capacity * 3), tan = new Float32Array(capacity * 3), sky = new Float32Array(capacity * SECTORS);
  let seen = 0, shaded = 0, turnOf = 0, tip = 1, clock = null;
  // the control points of the strand being drawn
  const M = capacity + 4;
  const px = new Float32Array(M), py = new Float32Array(M), pz = new Float32Array(M), pr = new Float32Array(M), ps = new Float32Array(M);
  const pn = new Int32Array(M);     // which node a control point is (-1: the nozzle)
  const near = new Int32Array(capacity), span = new Float32Array(capacity);
  // the other turns each node touches, for joining the surfaces where they meet
  const TOUCH = 10, touch = new Int32Array(capacity * TOUCH), touches = new Uint8Array(capacity), order = new Int32Array(capacity);
  const fill = new Float32Array(capacity * ROUND), along_ = new Float32Array(capacity), strandOf = new Int32Array(capacity);

  const out = { position: null, normal: null, uv: null, shade: null, ridge: null, index: null, vertexCount: 0, indexCount: 0, resized: false, build, setSub };
  allocate(sub);
  function setSub(s) { if (s !== sub) allocate(s); }

  // whether node i starts a piece of its own: the first, one after a break in the strand, where lost cream meets cream
  // the cone holds, or where the strand jumps further than cream can span (cream fallen to the floor still joined to a
  // bit left on the cone would otherwise be drawn as a rod between the two)
  function starts(c, i) {
    if (i <= 0 || i >= c.count || c.head[i] || (c.state[i] === LOST) !== (c.state[i - 1] === LOST)) return true;
    const p = c.pos, a = 3 * i;
    return Math.hypot(p[a] - p[a - 3], p[a + 1] - p[a - 2], p[a + 2] - p[a - 1]) > SPAN;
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
      const l = Math.hypot(x, y, z) || 1;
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
        if ((live && c.live !== false) || i === 0 || head[i]) { x = 1; y = 0; z = 0; }
        else { x = ref[k - 3]; y = ref[k - 2]; z = ref[k - 1]; }
      } else { x = ref[k]; y = ref[k + 1]; z = ref[k + 2]; }
      const tx = tan[k], ty = tan[k + 1], tz = tan[k + 2];
      let d = x * tx + y * ty + z * tz;
      x -= d * tx; y -= d * ty; z -= d * tz;
      let l = Math.hypot(x, y, z);
      if (l < 1e-3) {   // the ridge direction lies along the strand: take any direction square to it
        if (Math.abs(ty) < 0.9) { x = -tz; y = 0; z = tx; } else { x = 1; y = 0; z = 0; }
        d = x * tx + y * ty + z * tz; x -= d * tx; y -= d * ty; z -= d * tz; l = Math.hypot(x, y, z);
      }
      ref[k] = x / l; ref[k + 1] = y / l; ref[k + 2] = z / l;
      // cream is one piece: the ridges cannot turn round the strand by more than a little from one node to the next.
      // The older node is taken as right, so what has been laid keeps its ridges.
      if (i > 0 && !head[i]) {
        let ax = ref[k - 3], ay = ref[k - 2], az = ref[k - 1];
        const da = ax * tx + ay * ty + az * tz;
        ax -= da * tx; ay -= da * ty; az -= da * tz;
        const al = Math.hypot(ax, ay, az);
        if (al > 1e-3) {
          ax /= al; ay /= al; az /= al;
          const cs = ref[k] * ax + ref[k + 1] * ay + ref[k + 2] * az;
          if (cs < COS_TWIST) {
            let qx = ref[k] - cs * ax, qy = ref[k + 1] - cs * ay, qz = ref[k + 2] - cs * az;
            let ql = Math.hypot(qx, qy, qz);
            if (ql < 1e-3) { qx = ty * az - tz * ay; qy = tz * ax - tx * az; qz = tx * ay - ty * ax; ql = Math.hypot(qx, qy, qz) || 1; }
            ref[k] = ax * COS_TWIST + qx / ql * SIN_TWIST; ref[k + 1] = ay * COS_TWIST + qy / ql * SIN_TWIST; ref[k + 2] = az * COS_TWIST + qz / ql * SIN_TWIST;
          }
        }
      }
    }
    seen = count;
  }

  // how much of the sky the other coils, and the cone, hide from each side of every node
  // Where two turns lie against each other the surfaces are joined with a rounded fillet instead of meeting in a crease:
  // a point of the surface near another turn is pushed out by as much as a smooth union of the two would put it
  // (the polynomial smooth minimum of the two distances, with a blend of BLEND cm), so the turns look pressed together.
  let blend = BLEND;
  function touching(c) {
    const { count, pos, radius, state, head } = c;
    let n = 0, s = 0;
    for (let i = 0; i < count; i++) {
      touches[i] = 0; if (state[i] !== LOST) order[n++] = i;
      const cut = starts(c, i);
      if (cut) { s++; along_[i] = 0; }
      else along_[i] = along_[i - 1] + Math.hypot(pos[i * 3] - pos[i * 3 - 3], pos[i * 3 + 1] - pos[i * 3 - 2], pos[i * 3 + 2] - pos[i * 3 - 1]);
      strandOf[i] = s;
    }
    // swept by height: only nodes within reach in y are looked at
    const o = Array.prototype.slice.call(order, 0, n).sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1]);
    for (let p = 0; p < n; p++) {
      const i = o[p], xi = pos[i * 3], yi = pos[i * 3 + 1], zi = pos[i * 3 + 2], ri = radius[i];
      for (let q = p + 1; q < n; q++) {
        const j = o[q], dy = pos[j * 3 + 1] - yi;
        if (dy > ri + 1.4 + blend) break;
        const reach = (ri + radius[j]) * 1.25 + blend;
        const dx = pos[j * 3] - xi, dz = pos[j * 3 + 2] - zi, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > reach * reach) continue;
        if (joinOf(i, j, ri + radius[j], Math.sqrt(d2)) <= 0) continue;
        if (touches[i] < TOUCH) touch[i * TOUCH + touches[i]++] = j;
        if (touches[j] < TOUCH) touch[j * TOUCH + touches[j]++] = i;
      }
    }
  }
  // How much of a join two touching nodes get. A node of the same strand close along it is the strand running on, not
  // another turn lying against it; but where the strand has folded back, the two runs of the fold meet face to face and
  // are joined like two turns. Eased in, not switched: switched on from one node to the next, the join stood as a step.
  function joinOf(i, j, rr, d) {
    if (strandOf[i] !== strandOf[j]) return 1;
    const gap = Math.abs(along_[i] - along_[j]);
    const far = (gap - 2 * rr) / (0.5 * rr), folded = (gap / Math.max(d, 1e-3) - 1.2) / 0.6;
    return Math.min(1, Math.max(0, far, folded));
  }
  // how far the surface round each node is pushed out where it meets another turn, in ROUND directions round it
  function fillets(c) {
    const { count, pos, radius, state } = c;
    for (let i = 0; i < count; i++) {
      const f = i * ROUND;
      if (!touches[i] || state[i] === LOST) { for (let m = 0; m < ROUND; m++) fill[f + m] = 0; continue; }
      const k = i * 3, x = pos[k], y = pos[k + 1], z = pos[k + 2], r = radius[i];
      const nx = ref[k], ny = ref[k + 1], nz = ref[k + 2], tx = tan[k], ty = tan[k + 1], tz = tan[k + 2];
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      for (let m = 0; m < ROUND; m++) {
        const a = 2 * Math.PI * m / ROUND, ca = Math.cos(a), sa = Math.sin(a);
        const vx = x + (nx * ca + bx * sa) * r, vy = y + (ny * ca + by * sa) * r, vz = z + (nz * ca + bz * sa) * r;
        let push = 0;
        for (let q = 0, n = touches[i]; q < n; q++) {
          const j = touch[i * TOUCH + q];
          const d = Math.hypot(vx - pos[j * 3], vy - pos[j * 3 + 1], vz - pos[j * 3 + 2]) - radius[j];
          if (d >= blend || blend <= 0) continue;
          const h = Math.min(1, (blend - Math.max(d, 0)) / blend);
          const p = h * h * blend * 0.25 * joinOf(i, j, r + radius[j], Math.hypot(x - pos[j * 3], y - pos[j * 3 + 1], z - pos[j * 3 + 2]));
          if (p > push) push = p;
        }
        fill[f + m] = push;
      }
    }
  }

  function hidden(c, rimR) {
    const { count, pos, radius, state, head } = c;
    for (let i = 0; i < count; i++) {
      const j = i + 1 < count && !head[i + 1] ? i + 1 : i > 0 && !head[i] ? i - 1 : i;
      span[i] = j === i ? radius[i] : Math.min(2 * radius[i], Math.hypot(pos[j * 3] - pos[i * 3], pos[j * 3 + 1] - pos[i * 3 + 1], pos[j * 3 + 2] - pos[i * 3 + 2]));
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
        if (sy < 0.4 && Math.hypot(sx, sz) < rimR + 0.3) h += Math.min(1.2, (0.4 - sy) * 0.5) * (0.5 + 0.5 * Math.max(0, -oy + 0.6));
        sky[i * SECTORS + m] = h;
      }
    }
    shaded = count;
  }

  let rings = 0, indices = 0, solid = true, joined = false, tailFrom = 0;   // joined: the surfaces of turns that touch are being joined
  const cone = { rimR: 2.8, wall: 0.22, height: 12 };
  const wallAt = y => (cone.rimR - cone.wall) * (1 + Math.min(0, y) / cone.height);    // the inside of the wafer at a height
  const sx = new Float32Array(M), sy = new Float32Array(M), sz = new Float32Array(M), sr = new Float32Array(M);
  const bx_ = new Float32Array(M), by_ = new Float32Array(M), bz_ = new Float32Array(M);
  const ox_ = new Float32Array(M), oy_ = new Float32Array(M), oz_ = new Float32Array(M);
  const cx_ = new Float32Array(M), cy_ = new Float32Array(M), cz_ = new Float32Array(M);
  const sq_ = new Float32Array(M), qx_ = new Float32Array(M), qy_ = new Float32Array(M), qz_ = new Float32Array(M);   // the inside's pressing
  const rx_ = new Float32Array(M), ry_ = new Float32Array(M), rz_ = new Float32Array(M);   // ridge direction at each control point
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
    const kl = Math.hypot(kx, ky, kz), bendR = kl > 1e-4 ? 0.7 / kl : Infinity;
    if (kl > 1e-4) { kx /= kl; ky /= kl; kz /= kl; }
    // which side of the cone's wall this part of the strand is on, for the points of it below the rim
    const cr = Math.hypot(x, z), within = wallAt(y);
    const side = !solid ? 0 : y < 0 ? (cr < within + cone.wall * 0.5 ? -1 : 1) : 2;
    let d = nx * tx + ny * ty + nz * tz;
    nx -= d * tx; ny -= d * ty; nz -= d * tz;
    let l = Math.hypot(nx, ny, nz);
    if (l < 1e-4) { if (Math.abs(ty) < 0.9) { nx = -tz; ny = 0; nz = tx; } else { nx = 1; ny = 0; nz = 0; } d = nx * tx + ny * ty + nz * tz; nx -= d * tx; ny -= d * ty; nz -= d * tz; l = Math.hypot(nx, ny, nz); }
    nx /= l; ny /= l; nz /= l;
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    // squash: lower along "up" as far as up is square to the strand, wider along the level direction across it
    let ux = -ty * tx, uy = 1 - ty * ty, uz = -ty * tz;
    const ul = Math.hypot(ux, uy, uz);
    let wx = 0, wy = 0, wz = 0, down = 0, wide = 0;
    if (ul > 0.05 && s < 0.999) {
      ux /= ul; uy /= ul; uz /= ul;
      wx = ty * uz - tz * uy; wy = tz * ux - tx * uz; wz = tx * uy - ty * ux;
      const sq = 1 + (s - 1) * Math.min(1, ul * 1.4);
      down = sq - 1; wide = 1 / sq - 1;
    }
    const base = rings * ROW;
    const crest = Math.min(1, r / 0.75);      // a strand drawn out thin loses its ridges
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
    const ql = Math.hypot(qx, qy, qz);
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
          const c = dk / (Math.hypot(ox, oy, oz) || 1);   // 1 facing the bend's middle, 0 square to it
          const f = 1 + (r / rr - 1) * flat * c;
          ox *= f; oy *= f; oz *= f; dk *= f;
          const cut = (1 - press) * dk;
          ox -= cut * kx; oy -= cut * ky; oz -= cut * kz;
          const da = ox * ax + oy * ay + oz * az, sp = SPREAD * (1 - press) * c * c;
          ox += sp * da * ax; oy += sp * da * ay; oz += sp * da * az;
        }
      }
      let vx = x + ox, vy = y + oy, vz = z + oz;
      if (joined) {
        const rs = (j % RING) * ROUND / RING, r0 = Math.floor(rs), r1 = (r0 + 1) % ROUND, fr = rs - r0;
        let push = 0;
        if (na >= 0) push += (1 - w) * (fill[na * ROUND + r0] * (1 - fr) + fill[na * ROUND + r1] * fr);
        if (nb >= 0) push += w * (fill[nb * ROUND + r0] * (1 - fr) + fill[nb * ROUND + r1] * fr);
        if (push > 0) { const ol = Math.hypot(ox, oy, oz) || 1; vx += ox / ol * push; vy += oy / ol * push; vz += oz / ol * push; }
      }
      if (side !== 0 && vy < 0) {
        // cream fills the cone and lies against it; it does not pass through the wafer
        const rad = Math.hypot(vx, vz), inner = wallAt(vy) - 0.03, outer = inner + cone.wall + 0.1;
        const inside = side === -1 || (side === 2 && rad < inner + cone.wall * 0.5);
        if (inside && rad > inner) { const q = Math.max(inner, 0) / (rad || 1); vx *= q; vz *= q; }
        else if (!inside && rad < outer) { const q = outer / (rad || 1); vx *= q; vz *= q; }
      }
      const v = (base + j) * 3;
      position[v] = vx; position[v + 1] = vy; position[v + 2] = vz;
      uv[(base + j) * 2] = along; uv[(base + j) * 2 + 1] = j / RING;
      // the hidden sky, between the two nodes and between the two nearest directions
      const sec = (j % RING) * SECTORS / RING, m0 = Math.floor(sec), m1 = (m0 + 1) % SECTORS, fm = sec - m0;
      let h = 0;
      if (na >= 0) h += (1 - w) * (sky[na * SECTORS + m0] * (1 - fm) + sky[na * SECTORS + m1] * fm);
      if (nb >= 0) h += w * (sky[nb * SECTORS + m0] * (1 - fm) + sky[nb * SECTORS + m1] * fm);
      const valley = 1 - RIDGE[j];
      shade[base + j] = Math.max(0, 1 - 1.5 * h) * (1 - 0.26 * valley * valley);
      ridge[base + j] = RIDGE[j];
    }
    rings++;
  }
  function join(from, to) {     // the faces between rings `from`..`to`
    for (let k = from; k < to; k++) for (let j = 0; j < RING; j++) {
      const a = k * ROW + j, b = a + ROW;
      index[indices++] = a; index[indices++] = a + 1; index[indices++] = b;
      index[indices++] = a + 1; index[indices++] = b + 1; index[indices++] = b;
    }
  }
  // normals of the rings `from`..`to`, from the faces round each vertex
  function shadeNormals(from, to) {
    for (let k = from; k <= to; k++) {
      const ku = k > from ? k - 1 : k, kd = k < to ? k + 1 : k;
      for (let j = 0; j < ROW; j++) {
        const jl = j === 0 ? RING - 1 : j - 1, jr = j === RING ? 1 : j + 1;
        const a = (ku * ROW + j) * 3, b = (kd * ROW + j) * 3, l = (k * ROW + jl) * 3, r = (k * ROW + jr) * 3;
        const ax = position[b] - position[a], ay = position[b + 1] - position[a + 1], az = position[b + 2] - position[a + 2];
        const cx = position[r] - position[l], cy = position[r + 1] - position[l + 1], cz = position[r + 2] - position[l + 2];
        let x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;     // round the ring x along the strand: outward
        const len = Math.hypot(x, y, z);
        const v = (k * ROW + j) * 3;
        if (len > 1e-9) { normal[v] = x / len; normal[v + 1] = y / len; normal[v + 2] = z / len; }
        else { normal[v] = 0; normal[v + 1] = 1; normal[v + 2] = 0; }
      }
    }
  }

  // a dome over a free end: rings that shrink as they move out along the strand
  function cap(i, dir, along, node) {
    const r = pr[i], n = pn[i] >= 0 ? pn[i] : node;
    const k = n * 3, tx = tan[k] , ty = tan[k + 1], tz = tan[k + 2];
    const order = dir < 0 ? [CAP, CAP - 1, CAP - 2, CAP - 3] : [1, 2, 3, CAP];
    for (const q of order) {
      const a = q / CAP * Math.PI / 2, off = Math.sin(a) * r * 0.8 * dir, rr = Math.max(Math.cos(a), 0.02) * r;
      ring(px[i] + tx * off, py[i] + ty * off, pz[i] + tz * off, tx, ty, tz, ref[k], ref[k + 1], ref[k + 2], rr, ps[i], along + off / 1.6, n, n, 0);
    }
  }

  // The free end of a strand, where it parted from the nozzle: soft serve necks there and is left as a point that
  // leans the way it was last carried. The nodes give a blunt end, so the last TIP cm are drawn thinner toward the
  // end, a short point is added beyond it, and the thread that snapped is left out. `much` (0..1) eases it in.
  function point(n, much) {
    if (much <= 0) return n;
    while (n > 4 && pr[n - 1] < THREAD && Math.hypot(px[n - 1] - px[n - 2], py[n - 1] - py[n - 2], pz[n - 1] - pz[n - 2]) > 0.45) n--;
    // which way the end was heading, and its level part: the point leans that way
    const j = Math.max(0, n - 6);
    let hx = px[n - 1] - px[j], hz = pz[n - 1] - pz[j];
    const hl = Math.hypot(hx, hz);
    if (hl > 0.05) { hx /= hl; hz /= hl; } else { hx = 1; hz = 0; }
    let dx = px[n - 1] - px[n - 2], dy = py[n - 1] - py[n - 2], dz = pz[n - 1] - pz[n - 2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx = dx / dl * 0.5 + hx * 0.25; dy = dy / dl * 0.5 + 0.75; dz = dz / dl * 0.5 + hz * 0.25;
    const el = Math.hypot(dx, dy, dz);
    // one more control point beyond the end
    px[n] = px[n - 1] + dx / el * 0.55 * much; py[n] = py[n - 1] + dy / el * 0.55 * much; pz[n] = pz[n - 1] + dz / el * 0.55 * much;
    pr[n] = pr[n - 1]; ps[n] = 1; pn[n] = pn[n - 1]; n++;
    let s = 0;
    for (let i = n - 1; i >= 0 && s < TIP; i--) {
      if (i < n - 1) s += Math.hypot(px[i + 1] - px[i], py[i + 1] - py[i], pz[i + 1] - pz[i]);
      if (s >= TIP) break;
      tailFrom = i;
      const u = s / TIP, thin = 0.05 + 0.95 * Math.pow(u, 0.72), lean = (1 - u) * (1 - u) * 0.26 * much;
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
      const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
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
        const lu = Math.hypot(ux, uy, uz) || 1, lv = Math.hypot(vx, vy, vz) || 1, lw = Math.hypot(wx, wy, wz) || 1;
        const k1 = [vx / lv - ux / lu, vy / lv - uy / lu, vz / lv - uz / lu], k2 = [wx / lw - vx / lv, wy / lw - vy / lv, wz / lw - vz / lv];
        if (k1[0] * k2[0] + k1[1] * k2[1] + k1[2] * k2[2] < 0) same = false;
      }
      if (!same) continue;
      const dx = px[i] - ox_[i], dy = py[i] - oy_[i], dz = pz[i] - oz_[i], d = Math.hypot(dx, dy, dz), most = 0.12;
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
        const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
        if (la < 1e-4 || lb < 1e-4) continue;
        const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb))));
        // the arc through here is wide enough; or, where it bends back against the way the strand turns on either side
        // (a little S at the foot of a fold), wide enough for the whole strand: tighter, its outside would fold over
        let need = ROUNDED;
        if (i > 1 && i < n - 2) {
          const kx = bx / lb - ax / la, ky = by / lb - ay / la, kz = bz / lb - az / la;
          const back = (j, s) => {
            const ux = px[j] - px[j - 1], uy = py[j] - py[j - 1], uz = pz[j] - pz[j - 1], vx = px[j + 1] - px[j], vy = py[j + 1] - py[j], vz = pz[j + 1] - pz[j];
            const lu = Math.hypot(ux, uy, uz) || 1, lv = Math.hypot(vx, vy, vz) || 1;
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
      const ul = Math.hypot(ux, uy, uz);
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
      const la = Math.hypot(ax, ay, az), lc = Math.hypot(cx, cy, cz);
      if (la < 1e-4 || lc < 1e-4) { bx_[i] = by_[i] = bz_[i] = 0; continue; }
      const q = 2 / (la + lc);
      bx_[i] = (cx / lc - ax / la) * q; by_[i] = (cy / lc - ay / la) * q; bz_[i] = (cz / lc - az / la) * q;
    }
    // where a straight run meets a bend, the points on either side see only half of it: each point takes the tightest
    // bend among itself and its neighbours, so the surface is held back all the way through the join
    for (let i = 0; i < n; i++) {
      let best = i, top = Math.hypot(bx_[i], by_[i], bz_[i]);
      const own = top;
      for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) {
        const m = Math.hypot(bx_[j], by_[j], bz_[j]);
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
      if (Math.hypot(bx_[i], by_[i], bz_[i]) > 1e-4) continue;
      const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i;
      cx_[i] = 0.5 * (bx_[a] + bx_[b]); cy_[i] = 0.5 * (by_[a] + by_[b]); cz_[i] = 0.5 * (bz_[a] + bz_[b]);
    }
    // how much each point's section is pressed on the inside of its bend, widened to the two points either side and
    // then blurred, so the pressing comes in over a few rings and is no less at the tightest point; the bend direction
    // is blurred with it, to press toward on the straight points it reaches
    for (let i = 0; i < n; i++) {
      const kl = Math.hypot(cx_[i], cy_[i], cz_[i]);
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
    let along = a * 0.31;     // so the surface grain does not slide as the strand grows at the other end
    cap(0, -1, along, a);
    for (let i = 0; i < n - 1; i++) {
      const i0 = i > 0 ? i - 1 : i, i3 = i < n - 2 ? i + 2 : i + 1;
      const na = pn[i], nb = pn[i + 1] >= 0 ? pn[i + 1] : pn[i];
      const seg = Math.hypot(px[i + 1] - px[i], py[i + 1] - py[i], pz[i + 1] - pz[i]);
      const steps = i === n - 2 ? sub + 1 : sub;
      // the segment's end tangents for the centripetal spline
      const k0 = Math.sqrt(Math.max(1e-6, Math.hypot(px[i] - px[i0], py[i] - py[i0], pz[i] - pz[i0])));
      const k1 = Math.sqrt(Math.max(1e-6, seg)), k2 = Math.sqrt(Math.max(1e-6, Math.hypot(px[i3] - px[i + 1], py[i3] - py[i + 1], pz[i3] - pz[i + 1])));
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
      for (let q = 0; q < steps; q++) {
        const t = q / sub, t2 = t * t, t3 = t2 * t;
        // centripetal Catmull-Rom through the nodes (knots spaced by the square root of the distance), written as a
        // Hermite segment, and its derivative for the tangent: the uniform kind swung its tangent back and forth just
        // before a sharp fold and folded the outside of the surface over itself there (Yuksel, Schaefer and Keyser 2011)
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        const g00 = 6 * t2 - 6 * t, g10 = 3 * t2 - 4 * t + 1, g01 = -6 * t2 + 6 * t, g11 = 3 * t2 - 2 * t;
        const x = h00 * px[i] + h10 * mx1 + h01 * px[i + 1] + h11 * mx2;
        const y = h00 * py[i] + h10 * my1 + h01 * py[i + 1] + h11 * my2;
        const z = h00 * pz[i] + h10 * mz1 + h01 * pz[i + 1] + h11 * mz2;
        let tx = g00 * px[i] + g10 * mx1 + g01 * px[i + 1] + g11 * mx2;
        let ty = g00 * py[i] + g10 * my1 + g01 * py[i + 1] + g11 * my2;
        let tz = g00 * pz[i] + g10 * mz1 + g01 * pz[i + 1] + g11 * mz2;
        const tl = Math.hypot(tx, ty, tz);
        if (tl > 1e-6) { tx /= tl; ty /= tl; tz /= tl; } else { tx = tan[na * 3]; ty = tan[na * 3 + 1]; tz = tan[na * 3 + 2]; }
        const kx = cx_[i] * (1 - t) + cx_[i + 1] * t, ky = cy_[i] * (1 - t) + cy_[i + 1] * t, kz = cz_[i] * (1 - t) + cz_[i + 1] * t;
        const nx = rx_[i] * (1 - t) + rx_[i + 1] * t, ny = ry_[i] * (1 - t) + ry_[i + 1] * t, nz = rz_[i] * (1 - t) + rz_[i + 1] * t;
        const r = Math.max(0.01, pr[i] * (1 - t) + pr[i + 1] * t), s = ps[i] * (1 - t) + ps[i + 1] * t;
        ring(x, y, z, tx, ty, tz, nx, ny, nz, r, s, along + seg * t / 1.6, na, nb, pn[i + 1] >= 0 ? t : 0, kx, ky, kz,
          sq_[i] * (1 - t) + sq_[i + 1] * t, qx_[i] * (1 - t) + qx_[i + 1] * t, qy_[i] * (1 - t) + qy_[i + 1] * t, qz_[i] * (1 - t) + qz_[i + 1] * t);
      }
      along += seg / 1.6;
    }
    if (!toNozzle) cap(n - 1, 1, along, b);
    const last = rings - 1;
    if (last > first) { join(first, last); shadeNormals(first, last); }
  }

  // Fill the arrays from the cream as it is now. `rimR` is the cone's rim, for the shade inside the cone.
  // lost: whether cream that fell off is drawn (while playing it is seen falling; once handed over, only the cone counts)
  // blend: how wide the rounded join between two touching turns is drawn (cm; 0: they meet in a crease)
  function build(c, { rimR = 2.8, wall = 0.22, height = 12, below = -45, lost: withLost = true, blend: wide = BLEND } = {}) {
    blend = Math.max(0, wide);
    rings = 0; indices = 0; out.resized = false;
    cone.rimR = rimR; cone.wall = wall; cone.height = height;
    // the point at the newest end forms over a moment once the strand has parted from the nozzle
    if (c.attached) tip = 0;
    else if (typeof c.time === 'number' && clock !== null && c.time >= clock) tip = Math.min(1, tip + (c.time - clock) / 0.35);
    else tip = 1;
    clock = typeof c.time === 'number' ? c.time : null;
    const { count, head, state, pos } = c;
    if (count > capacity) throw new Error(`the tube was made for ${capacity} nodes, the cream has ${count}`);
    tangents(c); frames(c); hidden(c, rimR); touching(c); fillets(c); joined = true;
    let a = 0;
    for (let i = 1; i <= count; i++) {
      const cut = i === count || starts(c, i);
      if (!cut) continue;
      const lost = state[a] === LOST;
      if (!(lost && (!withLost || pos[a * 3 + 1] < below))) strand(c, a, i - 1, !lost && i === count && !!c.attached);
      a = i;
    }
    joined = false;
    out.vertexCount = rings * ROW; out.indexCount = indices;
    return out;
  }
  return out;
}
