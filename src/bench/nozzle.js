// The nozzle alone: a polished cap with the star cut in its underside, and the pipe it hangs from.
// The group's origin is the middle of the opening, as the physics has it (src/shape.js).
import * as THREE from 'three';
import { NOZZLE } from '../shape.js';

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// the opening: a star with as many points as the strand has ridges
function starShape(r, lobes, depth = 0.2, steps = 96) {
  const s = new THREE.Path();
  for (let i = 0; i <= steps; i++) {
    const a = i / steps * Math.PI * 2, u = Math.abs(Math.sin(lobes * a / 2));
    const rr = r * (1 + depth * (1 - 2 * Math.pow(u, 0.85)));
    if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  return s;
}

export function createNozzle() {
  const group = new THREE.Group();
  const polished = new THREE.MeshStandardMaterial({ color: srgb(0.9, 0.9, 0.9), metalness: 1, roughness: 0.1, envMapIntensity: 1.15 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x050403 });
  const add = (mesh, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); return mesh; };

  // the cap, turned from its outline, bottom up so the faces look outward
  const profile = [[0, NOZZLE.bodyH + 0.2], [NOZZLE.bodyR + 0.25, NOZZLE.bodyH + 0.2], [NOZZLE.bodyR + 0.25, NOZZLE.bodyH - 0.3], [NOZZLE.bodyR, NOZZLE.bodyH - 0.5],
    [NOZZLE.bodyR, 0.28], [NOZZLE.bodyR - 0.1, 0.08], [NOZZLE.bodyR - 0.28, 0]].reverse().map(([x, y]) => new THREE.Vector2(x, y));
  add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), polished));
  // its underside, the star cut through it, facing down
  const under = new THREE.Shape(); under.absarc(0, 0, NOZZLE.bodyR - 0.26, 0, Math.PI * 2, false);
  under.holes.push(starShape(NOZZLE.r * 1.04, NOZZLE.lobes));
  const face = add(new THREE.Mesh(new THREE.ShapeGeometry(under, 48), polished), false);
  face.rotation.x = Math.PI / 2;
  // the dark inside, seen through the star
  const throat = new THREE.Mesh(new THREE.CylinderGeometry(NOZZLE.bodyR - 0.3, NOZZLE.bodyR - 0.3, 1.2, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x0b0907, side: THREE.BackSide }));
  throat.position.y = 0.62; group.add(throat);
  const roof = new THREE.Mesh(new THREE.CircleGeometry(NOZZLE.bodyR - 0.3, 32), dark); roof.rotation.x = Math.PI / 2; roof.position.y = 1.2; group.add(roof);
  // the pipe it hangs from, running up out of the picture
  const pipe = add(new THREE.Mesh(new THREE.CylinderGeometry(NOZZLE.bodyR * 0.7, NOZZLE.bodyR * 0.7, 30, 40), polished));
  pipe.position.y = NOZZLE.bodyH + 0.2 + 15;
  return group;
}
