// The wafer cone: a baked sheet pressed with a grid and rolled, so the grid is square on the sheet and not on the cone,
// one edge of the sheet lies over the other as a step down the side, and the ribs are baked a little darker.
// The group's origin is the middle of the rim, as the physics has it.
import * as THREE from 'three';
import { CONE } from '../shape.js';

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function createCone({ grain }) {
  const { rimR, wall, height: H } = CONE;
  const half = Math.atan2(rimR, H);                  // half the angle at the tip
  const NU = 240, NV = 128, PITCH = 0.66, RELIEF = 0.075, TIP = 0.16;
  const light = srgb(0.84, 0.64, 0.38), base = srgb(0.74, 0.51, 0.27), dark = srgb(0.52, 0.31, 0.14);

  const pos = [], col = [], uv = [], idx = [];
  const c = new THREE.Color();
  // the outside: (NU + 1) x (NV + 1) points, from the rim down to the tip
  for (let v = 0; v <= NV; v++) {
    const d = H * (v / NV), slant = (H - d) / Math.cos(half);
    for (let u = 0; u <= NU; u++) {
      const turn = u / NU, th = turn * Math.PI * 2;
      // where this point lies on the flat sheet, and the grid pressed into it at 45 degrees
      const fa = th * Math.sin(half), X = slant * Math.cos(fa), Y = slant * Math.sin(fa);
      const ga = (X + Y) / PITCH, gb = (X - Y) / PITCH;
      const da = Math.abs(ga - Math.round(ga)), db = Math.abs(gb - Math.round(gb));
      const rib = Math.max(1 - Math.min(1, da / 0.2), 1 - Math.min(1, db / 0.2));
      const up = rib * rib * (3 - 2 * rib);
      // the outer edge of the rolled sheet: a step at the seam that dies away round the cone
      const lap = wall * 0.85 * Math.pow(1 - turn, 5);
      const fade = Math.min(1, (H - d) / 1.2);            // the grid and the step flatten into the tip
      let r = rimR * (1 - d / H);
      r = Math.sqrt(r * r + TIP * TIP);                   // a rounded tip, not a point
      r += (up * RELIEF + lap) * fade;
      const y = -d + (v === 0 ? 0 : 0);
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      const bake = noise(X * 0.55 + 7, Y * 0.55) * 0.6 + noise(X * 1.9, Y * 1.9 + 3) * 0.4;       // uneven baking
      c.copy(light).lerp(base, 0.35 + 0.65 * up).lerp(dark, Math.max(0, Math.min(1, up * 0.42 + (bake - 0.45) * 0.9 + (d / H) * 0.12)));
      col.push(c.r, c.g, c.b);
      uv.push(turn * 7, v / NV * 5);
    }
  }
  const W = NU + 1;
  for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
    const a = v * W + u, b = a + W;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  // the face of the step at the seam
  const outer = pos.length / 3;
  for (let v = 0; v <= NV; v++) {
    const a = (v * W) * 3, b = (v * W + NU) * 3;
    pos.push(pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2]);
    c.copy(base).lerp(dark, 0.5); col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    uv.push(0, v / NV * 5, 0.05, v / NV * 5);
  }
  for (let v = 0; v < NV; v++) { const a = outer + v * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }

  // the inside, smoother and paler, and the rim between the two
  const MU = 96, MV = 20, inner = pos.length / 3;
  const inside = srgb(0.83, 0.60, 0.31), deep = srgb(0.55, 0.33, 0.14);
  for (let v = 0; v <= MV; v++) {
    const d = (H - 0.5) * (v / MV);
    for (let u = 0; u <= MU; u++) {
      const th = u / MU * Math.PI * 2, r = Math.max(0.02, (rimR - wall) * (1 - d / (H - 0.4)));
      pos.push(Math.cos(th) * r, -d, Math.sin(th) * r);
      c.copy(inside).lerp(deep, Math.min(1, d / 5)); col.push(c.r, c.g, c.b);
      uv.push(u / MU * 7, v / MV * 5);
    }
  }
  for (let v = 0; v < MV; v++) for (let u = 0; u < MU; u++) {
    const a = inner + v * (MU + 1) + u, b = a + MU + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const rim = pos.length / 3;
  for (let u = 0; u <= MU; u++) {
    const th = u / MU * Math.PI * 2, lap = wall * 0.85 * Math.pow(1 - u / MU, 5);
    const ro = rimR + RELIEF * 0.5 + lap, ri = rimR - wall;
    pos.push(Math.cos(th) * ro, 0.012, Math.sin(th) * ro, Math.cos(th) * ri, 0.012, Math.sin(th) * ri);
    c.copy(base).lerp(dark, 0.3 + 0.3 * noise(u * 0.4, 2)); col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    uv.push(u / MU * 7, 0, u / MU * 7, 0.1);
  }
  for (let u = 0; u < MU; u++) { const a = rim + u * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.74, metalness: 0,
    normalMap: grain, normalScale: new THREE.Vector2(0.55, 0.55),
    sheen: 0.25, sheenRoughness: 0.6, sheenColor: srgb(1, 0.82, 0.55),
    clearcoat: 0.06, clearcoatRoughness: 0.5,
    envMapIntensity: 0.62,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true; mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  group.userData.triangles = idx.length / 3;
  return group;
}
