// Pictures made in the page, so nothing is downloaded: surface grain as normal maps, and a room's light to reflect.
import * as THREE from 'three';

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// heights on a grid that repeats: smooth noise in a few sizes, laid over each other
export function heights(size, { seed = 1, octaves = 4, base = 8, stretch = 1, falloff = 0.5 } = {}) {
  const h = new Float32Array(size * size);
  const rand = mulberry(seed);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const nx = Math.max(1, Math.round(base * (1 << o) / stretch)), ny = base * (1 << o);
    const g = new Float32Array(nx * ny);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    for (let y = 0; y < size; y++) {
      const fy = y / size * ny, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = x / size * nx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const a = g[(y0 % ny) * nx + x0 % nx], b = g[(y0 % ny) * nx + (x0 + 1) % nx];
        const c = g[((y0 + 1) % ny) * nx + x0 % nx], d = g[((y0 + 1) % ny) * nx + (x0 + 1) % nx];
        h[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp; amp *= falloff;
  }
  for (let i = 0; i < h.length; i++) h[i] /= total;
  return h;
}

export function normalsFrom(h, size, strength) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = h[y * size + (x + size - 1) % size], r = h[y * size + (x + 1) % size];
    const u = h[((y + size - 1) % size) * size + x], d = h[((y + 1) % size) * size + x];
    let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    const k = (y * size + x) * 4;
    data[k] = Math.round((nx * 0.5 + 0.5) * 255); data[k + 1] = Math.round((ny * 0.5 + 0.5) * 255); data[k + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[k + 3] = Math.round(h[y * size + x] * 255);   // the height itself, for whoever wants it
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// soft serve close up: fine pulled grain along the strand over a soft unevenness
export function creamGrain() {
  const size = 256;
  const fine = heights(size, { seed: 11, octaves: 4, base: 12, stretch: 3, falloff: 0.62 });
  const soft = heights(size, { seed: 5, octaves: 2, base: 3, falloff: 0.5 });
  for (let i = 0; i < fine.length; i++) fine[i] = fine[i] * 0.55 + soft[i] * 0.45;
  return normalsFrom(fine, size, 5.5);
}

// a baked wafer: crumb and small blisters
export function waferGrain() {
  const size = 256;
  const h = heights(size, { seed: 23, octaves: 5, base: 10, falloff: 0.66 });
  return normalsFrom(h, size, 7);
}

// the light a room throws on shiny things, as an environment map: a few large lamps and panels in a dim room
export function roomLight(renderer) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(400, 260, 400), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.46, 0.41, 0.36), side: THREE.BackSide }));
  room.position.y = 40; scene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.36, 0.27, 0.2) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -89.9; scene.add(floor);
  const panel = (w, h, x, y, z, color, power) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, -5, 0); scene.add(m);
  };
  panel(150, 90, -70, 150, 90, [1, 0.9, 0.76], 9);        // the key lamp, up and to the viewer's left
  panel(60, 150, 190, 40, 40, [0.72, 0.84, 1], 5);        // a window to the right
  panel(180, 26, 0, 165, -40, [1, 0.82, 0.6], 6);         // a strip lamp overhead, behind
  panel(70, 110, -195, 20, -20, [1, 0.72, 0.46], 2.4);    // a warm board to the left
  // the room behind the viewer, which is what shiny things facing them show: pale walls, a bright doorway, a dark floor
  panel(380, 150, 0, 60, 199, [1, 0.93, 0.85], 1.4);
  panel(70, 150, 60, 30, 198, [0.85, 0.92, 1], 4.2);
  panel(46, 60, -110, 60, 198, [1, 0.8, 0.55], 3.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const map = pmrem.fromScene(scene, 0.035, 1, 1000).texture;
  pmrem.dispose();
  scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return map;
}
