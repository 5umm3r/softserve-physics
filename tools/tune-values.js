// The values tools/tune.html lets you change, and how they are kept in its address. Labels are { en, ja }.
// A value is one of the physics' (passed to createCream as an option) or one of the cream material's (set on it).
// Only the values that differ from the defaults (CREAM) are written into the address, so a link says what was changed.

import { BLEND } from '../src/look/tube.js';

// log: the slider moves the value's power of ten (for values that span orders of magnitude)
// look: drawn, not simulated (set on the material); every value of the 'look' group is
export const CONTROLS = [
  { group: 'motion', key: 'settleDamp', label: { en: 'Damping of sway (resting on something)', ja: '揺れの止まりやすさ（載っているとき）' }, min: 0, max: 12, step: 0.05 },
  { group: 'motion', key: 'airDamp', label: { en: 'Damping of sway (in the air)', ja: '揺れの止まりやすさ（宙にあるとき）' }, min: 0, max: 4, step: 0.01 },
  { group: 'motion', key: 'bondModulus', label: { en: 'Stiffness of the bond between turns', ja: '巻き同士のつなぎの硬さ' }, min: 2e3, max: 1e6, log: true },
  { group: 'motion', key: 'weldYield', label: { en: 'Stress at which a bond between turns yields', ja: '巻き同士のつなぎが崩れる力' }, min: 500, max: 40000, log: true },
  { group: 'motion', key: 'modulus', label: { en: 'Stiffness before yield', ja: 'クリームの硬さ（崩れる前）' }, min: 2e4, max: 5e6, log: true },
  { group: 'motion', key: 'bend', label: { en: 'Bending stiffness', ja: '曲げにくさ' }, min: 0, max: 2, step: 0.01 },
  { group: 'soft', key: 'yieldFresh', label: { en: 'Yield stress, fresh from the nozzle', ja: '出たてが崩れる力' }, min: 200, max: 20000, log: true },
  { group: 'soft', key: 'yieldStress', label: { en: 'Yield stress, once set', ja: '固まった後に崩れる力' }, min: 1000, max: 40000, log: true },
  { group: 'soft', key: 'viscosityFresh', label: { en: 'Plastic viscosity, fresh', ja: '出たての粘り' }, min: 30, max: 10000, log: true },
  { group: 'soft', key: 'viscosity', label: { en: 'Plastic viscosity, once set', ja: '固まった後の粘り' }, min: 200, max: 30000, log: true },
  { group: 'soft', key: 'setting', label: { en: 'Time to set again (s)', ja: '固まるまでの時間（秒）' }, min: 0.02, max: 3, step: 0.01 },
  { group: 'soft', key: 'viscousThread', label: { en: 'Viscous stress on the strand (0: off, 1: viscous thread)', ja: '粘りを紐の動きに効かせる（0: 今まで、1: 粘性の紐）' }, min: 0, max: 1, step: 0.01 },
  { group: 'soft', key: 'linkTension', label: { en: 'Yield stress of a hanging strand drawn out', ja: '垂れて伸びる力' }, min: 200, max: 20000, log: true },
  // the outside of the strand, where turns touch (the core's stiffness and bending above stay as they are)
  { group: 'skin', key: 'firm', label: { en: 'Firmness where turns touch', ja: '触れたところのつぶれにくさ' }, min: 1000, max: 100000, log: true },
  { group: 'skin', key: 'contact', label: { en: 'Contact distance (smaller sinks in further)', ja: '触れる距離（小さいほど沈み込む）' }, min: 0.6, max: 1.1, step: 0.01 },
  { group: 'skin', key: 'flatten', label: { en: 'Flattening under the weight above', ja: '上の重みでつぶれる度合い' }, min: 0, max: 0.15, step: 0.001 },
  { group: 'skin', key: 'viscous', label: { en: 'Stickiness where turns touch', ja: '触れたところのねばり' }, min: 0, max: 0.05, step: 0.0005 },
  { group: 'skin', key: 'friction', label: { en: 'Friction where turns touch', ja: '触れたところの滑りにくさ' }, min: 0, max: 1, step: 0.01 },
  { group: 'skin', key: 'weldFresh', label: { en: 'Weld strength between fresh turns', ja: '出たての巻き同士のくっつく強さ' }, min: 200, max: 20000, log: true },
  { group: 'skin', key: 'blend', label: { en: 'Width of the blended join (cm, drawn)', ja: '境目の溶け込みの幅（cm、見た目）' }, min: 0, max: 1.5, step: 0.01, look: true },
  { group: 'look', key: 'sheen', label: { en: 'Velvet sheen', ja: 'うぶ毛のような光（sheen）' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'sheenRoughness', label: { en: 'Sheen roughness', ja: 'sheen の広がり' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'roughness', label: { en: 'Surface roughness', ja: '表面のざらつき（roughness）' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'clearcoat', label: { en: 'Wet clearcoat', ja: '濡れたつや（clearcoat）' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'clearcoatRoughness', label: { en: 'Clearcoat roughness', ja: 'つやのぼけ' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'specularIntensity', label: { en: 'Specular intensity', ja: '映り込みの強さ' }, min: 0, max: 1, step: 0.01 },
  { group: 'look', key: 'envMapIntensity', label: { en: 'Environment reflection', ja: 'まわりの光の映り込み' }, min: 0, max: 2, step: 0.01 },
  { group: 'look', key: 'grain', label: { en: 'Fine surface grain', ja: '表面の細かい凹凸' }, min: 0, max: 1, step: 0.01 },
];

export const GROUPS = {
  motion: { en: 'Springiness (sway, spring back)', ja: '弾力（揺れ・戻り）' },
  soft: { en: 'Softness (slump, flow)', ja: '柔らかさ（つぶれ・流れ）' },
  skin: { en: 'Outside (where turns touch)', ja: '外側（巻き同士が触れたところ）' },
  look: { en: 'Look (shine)', ja: '見た目（つや）' },
};

// a value set on the material (drawn), not passed to the physics
export const isLook = c => c.group === 'look' || !!c.look;

// the defaults: the physics' from its CREAM table, the look's from the cream material
export function defaultsFrom(cream, material) {
  const out = {};
  for (const c of CONTROLS) {
    if (c.key === 'blend') out[c.key] = material.userData.blend ?? BLEND;
    else if (isLook(c)) out[c.key] = c.key === 'grain' ? material.normalScale.x : material[c.key];
    else out[c.key] = cream[c.key];
  }
  return out;
}

const clamp = (c, v) => Math.min(c.max, Math.max(c.min, v));

// the changed values, for the address: key=value pairs joined by commas (short, and readable in a link)
export function encode(values, defaults) {
  const parts = [];
  for (const c of CONTROLS) {
    const v = values[c.key];
    if (v === undefined || Math.abs(v - defaults[c.key]) <= Math.abs(defaults[c.key]) * 1e-6) continue;
    parts.push(`${c.key}=${+v.toPrecision(4)}`);
  }
  return parts.join(',');
}

// back from the address: every control at its default, except the ones the text names (unknown names and numbers
// that do not parse are left out; numbers past a control's range are brought back into it)
export function decode(text, defaults) {
  const out = { ...defaults };
  for (const part of (text || '').split(',')) {
    const [k, raw] = part.split('=');
    const c = CONTROLS.find(x => x.key === k), v = Number(raw);
    if (!c || raw === undefined || raw === '' || !Number.isFinite(v)) continue;
    out[k] = clamp(c, v);
  }
  return out;
}

// what goes to createCream: the physics values only
export function physics(values) {
  const out = {};
  for (const c of CONTROLS) if (!isLook(c)) out[c.key] = values[c.key];
  return out;
}

// set the look values on a cream material
export function applyLook(material, values) {
  for (const c of CONTROLS) {
    if (!isLook(c)) continue;
    if (c.key === 'blend') material.userData.blend = values.blend;
    else if (c.key === 'grain') material.normalScale.set(values.grain, values.grain);
    else material[c.key] = values[c.key];
  }
}

// the page's address: the changed values `v`, the view where it differs from the start, and what the link was opened
// with that no slider changes (the sample, the quality, the language)
const KEPT = ['sample', 'level', 'lang'];
export function address(view, v, opened) {
  const p = new URLSearchParams();
  if (v) p.set('v', v);
  if (view.scene !== 'sim') p.set('scene', view.scene);
  if (view.stop) p.set('stop', view.stop);
  if (view.speed !== 1) p.set('speed', view.speed);
  if (view.zoom !== 1) p.set('zoom', view.zoom);
  if (view.lift) p.set('lift', view.lift);
  for (const k of KEPT) if (opened.get(k)) p.set(k, opened.get(k));
  return p.toString();
}
