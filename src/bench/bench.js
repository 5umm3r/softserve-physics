// The smallest picture of a pour: the nozzle, the cone where the page says it is, and the cream as the physics has it,
// under a key lamp and a rim light, with a camera that keeps the nozzle and the cone both in view.
// The page gives it a canvas and, every frame, where the cone is and the cream object; nothing here simulates.
import * as THREE from 'three';
import { CONE, REACH } from '../shape.js';
import { creamGrain, waferGrain, roomLight } from '../look/textures.js';
import { creamMaterial, createCreamMesh, createDripMesh } from '../look/cream-look.js';
import { createBody } from '../look/body.js';
import { createCone } from '../look/cone.js';
import { createNozzle } from './nozzle.js';

// The ladder of quality, best first: the shadow map's size and the tube's subdivision.
export const LEVELS = [
  { shadow: 2048, sub: 3 },
  { shadow: 1024, sub: 3 },
  { shadow: 1024, sub: 2 },
  { shadow: 512, sub: 2 },
];

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);

export function createBench(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1816);
  const env = roomLight(renderer);
  scene.environment = env; scene.environmentIntensity = 0.8;

  // the key lamp, up and to the viewer's left, and a cool rim light from behind on the right
  const key = new THREE.DirectionalLight(srgb(1, 0.95, 0.87), 2.6);
  const keyDir = new THREE.Vector3(-0.42, 0.72, 0.55).normalize();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 3.2; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.035;
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 14, bottom: -14, near: 10, far: 120 });
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(srgb(0.80, 0.88, 1), 1.5);
  const rimDir = new THREE.Vector3(0.62, 0.5, -0.6).normalize();
  rim.position.copy(rimDir).multiplyScalar(60); scene.add(rim);
  const light = { key: { direction: keyDir, color: key.color.clone().multiplyScalar(key.intensity) }, rim: { direction: rimDir, color: rim.color.clone().multiplyScalar(rim.intensity) } };

  scene.add(createNozzle());

  // the cone in the hand, the cream on it (the cream's nodes are in the cone's frame)
  const hand = new THREE.Group();
  hand.add(createCone({ grain: waferGrain() }));
  scene.add(hand);
  const creamLook = creamMaterial({ grain: creamGrain(), ...light });
  let live = null, liveCapacity = 0, sub = LEVELS[0].sub;
  // what the picture adds to the physics: the pile's small bounce, its melting, and the drips down the wafer
  const body = createBody(), drips = createDripMesh(creamLook);
  hand.add(drips.mesh);
  let bodyOf = null, bodyTime = 0;

  const camera = new THREE.PerspectiveCamera(30, 1, 2, 1200);
  const view = { x: 0, y: -6, z: 0, dist: 48, pitch: 0.3, set: false };
  let width = 1, height = 1;

  function setSize(w, h, pixelRatio) {
    width = Math.max(1, w); height = Math.max(1, h);
    renderer.setPixelRatio(pixelRatio); renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = camera.aspect < 0.8 ? 36 : 27;      // a tall canvas needs a wider lens to keep the camera close
    camera.updateProjectionMatrix();
  }

  function setLevel(preset) {
    if (key.shadow.mapSize.x !== preset.shadow) {
      key.shadow.mapSize.set(preset.shadow, preset.shadow);
      if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
      key.shadow.radius = preset.shadow >= 2048 ? 3.2 : preset.shadow >= 1024 ? 2.2 : 1.5;
    }
    sub = preset.sub;
    if (live) live.setSub(sub);
  }

  // from above the nozzle down to below the cream, and wide enough for the cone wherever it is carried
  const want = { x: 0, y: 0, z: 0, dist: 0, pitch: 0 };
  function placeCamera(dt, c, zoom, lift) {
    const tanV = Math.tan(camera.fov * Math.PI / 360), tanH = tanV * camera.aspect;
    const topY = 4.2, lowY = c.y - 6.5, tall = topY - lowY + 2.5, wide = 12.2;
    want.dist = Math.max(tall * 0.5 / tanV, wide * 0.5 / tanH) / zoom;
    want.x = c.x * 0.55; want.y = (topY + lowY) / 2 + lift; want.z = c.z * 0.25; want.pitch = 0.3;
    const k = view.set ? ease(dt, 5) : 1; view.set = true;
    for (const p of ['x', 'y', 'z', 'dist', 'pitch']) view[p] += (want[p] - view[p]) * k;
    camera.position.set(view.x, view.y + Math.sin(view.pitch) * view.dist, view.z + Math.cos(view.pitch) * view.dist);
    camera.lookAt(view.x, view.y, view.z);
  }

  // cone: the middle of its rim, in the world (cm); cream: the object createCream returns; zoom: that much nearer;
  // lift: aimed that many cm higher; lever is taken and not drawn (there is no handle here)
  function frame({ dt = 1 / 60, cone: c = REACH.start, cream = null, zoom = 1, lift = 0 } = {}) {
    dt = Math.min(dt, 0.1);
    hand.position.set(c.x, c.y, c.z);
    if (cream && cream.count !== undefined) {
      const capacity = cream.pos.length / 3;
      if (!live || capacity !== liveCapacity) {
        if (live) { hand.remove(live.mesh); live.mesh.geometry.dispose(); }
        live = createCreamMesh(creamLook, { capacity, sub, live: true }); liveCapacity = capacity;
        hand.add(live.mesh);
      }
      if (cream !== bodyOf || cream.time < bodyTime) { body.reset(); drips.reset(); bodyOf = cream; bodyTime = cream.time; }      // another cream
      // by the cream's own clock: a page may run several steps a frame, or hold the picture still
      body.step(cream.time - bodyTime, c); bodyTime = cream.time;
      live.update(body.apply(cream)); drips.update(cream);
    }
    placeCamera(dt, c, zoom, lift);
    // the lamp's shadow follows the cone, so its map is spent on the cream
    const sx = c.x, sy = c.y + 2, sz = c.z;
    key.target.position.set(sx, sy, sz); key.position.set(sx + keyDir.x * 60, sy + keyDir.y * 60, sz + keyDir.z * 60);
    key.target.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  function dispose() { renderer.dispose(); env.dispose(); }

  return { creamLook, setSize, setLevel, frame, dispose, renderer, scene, camera };
}
