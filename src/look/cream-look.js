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
import { NOZZLE, CONE } from '../shape.js';

export function creamMaterial({ grain, key, rim }) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(1.0, 0.968, 0.905, THREE.SRGBColorSpace),   // vanilla: milk with a little egg yolk in it
    roughness: 0.45, metalness: 0,
    clearcoat: 0.51, clearcoatRoughness: 0.44,
    sheen: 0.15, sheenRoughness: 0.5, sheenColor: new THREE.Color().setRGB(1, 0.95, 0.86, THREE.SRGBColorSpace),
    ior: 1.36, specularIntensity: 0.7,
    normalMap: grain, normalScale: new THREE.Vector2(0.32, 0.32),
    envMapIntensity: 0.95,
  });
  const uniforms = {
    uKeyDir: { value: key.direction }, uKeyColor: { value: key.color },
    uRimDir: { value: rim.direction }, uRimColor: { value: rim.color },
    uFold: { value: new THREE.Color().setRGB(0.97, 0.80, 0.56, THREE.SRGBColorSpace) },     // the colour of light that has been through a lot of cream
    uGlow: { value: new THREE.Color().setRGB(1.0, 0.86, 0.66, THREE.SRGBColorSpace) },
  };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shade;\nattribute float ridge;\nvarying float vShade;\nvarying float vRidge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;\nvRidge = ridge;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vShade; varying float vRidge;
        uniform vec3 uKeyDir; uniform vec3 uKeyColor; uniform vec3 uRimDir; uniform vec3 uRimColor; uniform vec3 uFold; uniform vec3 uGlow;`)
      .replace('#include <aomap_fragment>', `
        {
          float open = clamp(vShade, 0.0, 1.0);
          float fold = 1.0 - open;
          // hidden from the sky: less light, and what there is has gone warm
          vec3 warm = mix(vec3(1.0), uFold, fold * 0.9);
          reflectedLight.indirectDiffuse *= warm * mix(0.42, 1.0, open);
          reflectedLight.directDiffuse *= mix(vec3(1.0), uFold, fold * 0.55) * mix(0.62, 1.0, open);
          reflectedLight.indirectSpecular *= open * open;
          reflectedLight.directSpecular *= mix(0.3, 1.0, open);
          vec3 N = normalize(normal);
          vec3 V = normalize(vViewPosition);
          vec3 Lk = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
          vec3 Lr = normalize((viewMatrix * vec4(uRimDir, 0.0)).xyz);
          vec3 base = diffuseColor.rgb * RECIPROCAL_PI;
          // the lamp's light runs on past the edge of the lit side
          float ndl = dot(N, Lk);
          float past = saturate((ndl + 0.5) / 1.5);
          past = past * past - saturate(ndl);
          reflectedLight.directDiffuse += base * uKeyColor * max(past, 0.0) * mix(uFold, vec3(1.0), 0.35) * mix(0.35, 1.0, open) * 1.25;
          float ndr = dot(N, Lr);
          float pastR = max(saturate((ndr + 0.5) / 1.5) * saturate((ndr + 0.5) / 1.5) - saturate(ndr), 0.0);
          reflectedLight.directDiffuse += base * uRimColor * pastR * mix(0.35, 1.0, open);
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
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['shade', 1], ['ridge', 1]]) {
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

  // (the material may carry the width of the join between touching turns: userData.blend, cm; tools/tune.html sets it)
  function update(cream, { lost = true } = {}) {
    tube.build(cream, { rimR: CONE.rimR, wall: CONE.wall, height: CONE.height, lost, blend: mesh.material.userData.blend });
    if (tube.resized) { geometry.dispose(); bind(); }
    for (const name of ['position', 'normal', 'uv', 'shade', 'ridge']) {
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
