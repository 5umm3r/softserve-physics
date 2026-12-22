// How the cream looks: the surface from tube.js, and a material for something white, wet, soft and full of light.
//
// Soft serve is not a white solid. Light goes a little way in and comes out again somewhere else, so:
// - the shaded side never goes grey; it goes warm, and the deep folds between coils are the warmest (the light there
//   has passed through the most cream);
// - the light does not stop sharply at the edge of a lit side, it runs on round it;
// - thin crests lit from behind glow;
// - the surface is wet: a broad soft shine over a faint grain, a little more as it starts to melt.
import * as THREE from 'three';
import { createTube } from './tube.js';
import { createDrips } from './drips.js';
import { createCollar } from './collar.js';
import { NOZZLE, CONE } from '../shape.js';

export function creamMaterial({ grain, key, rim }) {
  // the same grain twice, finer than it was drawn: fine ice under the wet surface, and finer still on it
  const finer = (u, v) => { const t = grain.clone(); t.repeat.set(u, v); t.needsUpdate = true; return t; };
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(1.0, 0.978, 0.93, THREE.SRGBColorSpace),   // vanilla: milk with a little egg yolk in it
    roughness: 0.45, metalness: 0,
    clearcoat: 0.6, clearcoatRoughness: 0.3,
    sheen: 0.15, sheenRoughness: 0.5, sheenColor: new THREE.Color().setRGB(1, 0.95, 0.86, THREE.SRGBColorSpace),
    ior: 1.36, specularIntensity: 0.7,
    normalMap: finer(1, 2), normalScale: new THREE.Vector2(0.34, 0.34),
    clearcoatNormalMap: finer(2, 5), clearcoatNormalScale: new THREE.Vector2(0.2, 0.2),
    envMapIntensity: 0.95,
  });
  const uniforms = {
    uKeyDir: { value: key.direction }, uKeyColor: { value: key.color },
    uRimDir: { value: rim.direction }, uRimColor: { value: rim.color },
    uFold: { value: new THREE.Color().setRGB(1.0, 0.94, 0.80, THREE.SRGBColorSpace) },     // the colour of light that has been through a lot of cream
    uGlow: { value: new THREE.Color().setRGB(1.0, 0.86, 0.66, THREE.SRGBColorSpace) },
  };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shade;\nattribute float ridge;\nattribute vec3 soft;\nattribute float wet;\nvarying float vWet;\nvarying float vShade;\nvarying float vRidge;\nvarying vec3 vSoft;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;\nvRidge = ridge;\nvSoft = normalMatrix * soft;\nvWet = wet;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vShade; varying float vRidge; varying vec3 vSoft; varying float vWet;
        uniform vec3 uKeyDir; uniform vec3 uKeyColor; uniform vec3 uRimDir; uniform vec3 uRimColor; uniform vec3 uFold; uniform vec3 uGlow;`)
      // (seen along its surface a film shows the dim room instead of the cream: that drew a dark line round every coil)
      // melted, it is wet: a film of milk smooths the grain and shines
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= mix(1.0, 0.72, vWet);')
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\nclearcoatNormal = normalize(mix(clearcoatNormal, nonPerturbedNormal, 0.9 * vWet)); normal = normalize(mix(normal, nonPerturbedNormal, 0.6 * vWet));')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = mix(material.clearcoat, 0.85, vWet) * mix(0.15, 1.0, smoothstep(0.0, 0.4, abs(dot(normal, normalize(vViewPosition))))); material.clearcoatRoughness *= mix(1.0, 0.7, vWet);')
      .replace('#include <aomap_fragment>', `
        {
          float open = mix(0.33, 1.0, clamp(vShade, 0.0, 1.0));
          // a hollow between two ridges sees the sky between them only
          open *= mix(0.7, 1.0, smoothstep(0.0, 0.85, vRidge));
          // Hidden from the sky a point gets less light, but the walls that hide it are nearly white and hand most of
          // it on, a little of the blue lost at every bounce: a fold in vanilla glows pale yellow, it does not go
          // brown (the fit of multiple bounces to occlusion and albedo of Jimenez et al. 2016).
          vec3 alb = min(diffuseColor.rgb * mix(uFold, vec3(1.0), 0.45 + 0.55 * open), vec3(0.98));
          vec3 bounced = max(vec3(open), ((open * (2.0404 * alb - 0.3324) + (-4.7951 * alb + 0.6417)) * open + (2.7552 * alb + 0.6903)) * open);
          vec3 tint = mix(uFold, vec3(1.0), smoothstep(0.0, 0.9, open));
          reflectedLight.indirectDiffuse *= bounced * tint;
          reflectedLight.indirectSpecular *= open * open;
          reflectedLight.directSpecular *= mix(0.3, 1.0, open);
          vec3 N = normalize(normal);
          vec3 S = normalize(vSoft) * faceDirection;
          vec3 V = normalize(vViewPosition);
          vec3 Lk = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
          vec3 Lr = normalize((viewMatrix * vec4(uRimDir, 0.0)).xyz);
          vec3 base = diffuseColor.rgb * RECIPROCAL_PI;
          // Light spreads inside the cream before it comes out, red the furthest and blue the least: each colour sees
          // the surface smoothed over the distance it travels, so ridges are soft in red and crisper in blue, and the
          // lamp's light runs on past the edge of the lit side, warm.
          vec3 spread = vec3(0.62, 0.50, 0.36);
          float nk = dot(N, Lk), sk = dot(S, Lk), nr = dot(N, Lr), sr = dot(S, Lr);
          vec3 bent = mix(vec3(nk), vec3(sk), spread);
          vec3 lit = saturate((bent + 0.42) / 1.42); lit *= lit;
          vec3 sharp = vec3(saturate(nk));
          reflectedLight.directDiffuse *= mix(vec3(1.0), clamp((lit + 0.08) / (sharp + 0.08), 0.75, 1.25), 0.8) * tint * mix(0.75, 1.0, open);
          reflectedLight.directDiffuse += base * uKeyColor * max(lit - sharp, vec3(0.0)) * bounced * tint;
          vec3 bentR = mix(vec3(nr), vec3(sr), spread), litR = saturate((bentR + 0.42) / 1.42); litR *= litR;
          reflectedLight.directDiffuse += base * uRimColor * max(litR - vec3(saturate(nr)), vec3(0.0)) * bounced * tint;
          // light from behind comes through the thin crests
          float thin = mix(0.25, 1.0, vRidge * vRidge);
          float through = pow(saturate(dot(V, -normalize(Lr + N * 0.6))), 3.0) + 0.6 * pow(saturate(dot(V, -normalize(Lk + N * 0.6))), 3.0);
          reflectedLight.directDiffuse += uGlow * (uRimColor + uKeyColor) * 0.5 * through * thin * open * 0.16;
        }`);
  };
  m.customProgramCacheKey = () => 'cream';
  // a flavour as { color, sheen, fold, glow }, each [r, g, b] in sRGB 0..1: only the colours change (no new shader)
  m.userData.setFlavour = f => {
    const c = (target, v) => target.setRGB(v[0], v[1], v[2], THREE.SRGBColorSpace);
    c(m.color, f.color); c(m.sheenColor, f.sheen); c(uniforms.uFold.value, f.fold); c(uniforms.uGlow.value, f.glow);
  };
  return m;
}

// The cream as a mesh that follows a cream object (the live one, or a snapshot of a finished one).
export function createCreamMesh(material, { capacity = 1024, sub = 3, live = true } = {}) {
  const tube = createTube({ capacity, sub, lobes: NOZZLE.lobes, live });
  const geometry = new THREE.BufferGeometry();
  const attrs = {};
  function bind() {
    for (const [name, size] of [['position', 3], ['normal', 3], ['soft', 3], ['uv', 2], ['shade', 1], ['ridge', 1], ['wet', 1]]) {
      const a = new THREE.BufferAttribute(tube[name], size); a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a); attrs[name] = a;
    }
    const ix = new THREE.BufferAttribute(tube.index, 1); ix.setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(ix); attrs.index = ix;
  }
  bind();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.triangles = 0;

  // the roll of cream round the rim goes with it (and is freed with it)
  const collar = partMesh(createCollar(), material, ['position', 'normal', 'soft', 'shade', 'wet']);
  mesh.add(collar.mesh);
  geometry.addEventListener('dispose', () => { if (mesh.parent === null) collar.mesh.geometry.dispose(); });

  // (the material may carry the width of the join between touching turns: userData.blend, cm; tools/tune.html sets it)
  function update(cream, { lost = true } = {}) {
    tube.build(cream, { rimR: CONE.rimR, wall: CONE.wall, height: CONE.height, lost, blend: mesh.material.userData.blend });
    if (tube.resized) { geometry.dispose(); bind(); }
    collar.mesh.material = mesh.material;
    if (tube.same) return;
    collar.update(cream);
    for (const name of ['position', 'normal', 'soft', 'uv', 'shade', 'ridge', 'wet']) {
      const a = attrs[name];
      a.clearUpdateRanges(); a.addUpdateRange(0, tube.vertexCount * a.itemSize); a.needsUpdate = true;
    }
    attrs.index.clearUpdateRanges(); attrs.index.addUpdateRange(0, tube.indexCount); attrs.index.needsUpdate = true;
    geometry.setDrawRange(0, tube.indexCount);
    mesh.visible = tube.indexCount > 0;
    mesh.userData.triangles = tube.indexCount / 3;
  }
  function setSub(s) { tube.setSub(s); if (tube.resized) { geometry.dispose(); bind(); geometry.setDrawRange(0, 0); } }
  geometry.setDrawRange(0, 0); mesh.visible = false;
  return { mesh, update, setSub };
}

// a small mesh of its own, kept beside the strand's: `part` fills plain arrays from the cream (drips.js, collar.js)
function partMesh(part, material, changing) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['soft', 3], ['uv', 2], ['shade', 1], ['ridge', 1], ['wet', 1]]) geometry.setAttribute(name, new THREE.BufferAttribute(part[name], size).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(part.index, 1).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.visible = false;
  function update(cream) {
    part.build(cream);
    mesh.visible = part.indexCount > 0;
    if (!mesh.visible) return;
    for (const name of changing) geometry.attributes[name].needsUpdate = true;
    geometry.index.needsUpdate = true; geometry.setDrawRange(0, part.indexCount);
  }
  return { mesh, update };
}

// The drips that run down the wafer from cream that has stood a while: a mesh to hang beside the cream's.
export function createDripMesh(material) {
  const drips = createDrips();
  return { ...partMesh(drips, material, ['position', 'normal', 'soft', 'uv']), reset: drips.reset };
}
