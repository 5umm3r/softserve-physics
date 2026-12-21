// tools/tune.html: the values it changes reach the physics, a link brings back what was changed, the two sides of the
// comparison run the same pour so that only the changed values tell them apart, and the page speaks English or Japanese.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream, CREAM } from '../src/cream.js';
import { SAMPLES, route } from '../src/samples.js';
import { CONTROLS, GROUPS, encode, decode, physics, isLook, address } from '../tools/tune-values.js';
import { pickLang, TEXT } from '../tools/tune-i18n.js';

// a stand-in for the material's defaults: the look values are set on the material in the page, not checked here
const lookDefaults = Object.fromEntries(CONTROLS.filter(isLook).map(c => [c.key, (c.min + c.max) / 2]));
const defaults = { ...lookDefaults };
for (const c of CONTROLS) if (!isLook(c)) defaults[c.key] = CREAM[c.key];

function pour(options, seconds = 2.5) {
  const cream = createCream(options), sample = SAMPLES[0], dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) cream.step(dt, route(sample, t));
  return Array.from(cream.snapshot().pos);
}
const apart = (a, b) => { let m = Math.abs(a.length - b.length) * 99; for (let i = 0; i < Math.min(a.length, b.length); i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

test('every physics value the page offers is one the physics takes, and its default lies on its slider', () => {
  for (const c of CONTROLS) {
    if (isLook(c)) continue;
    assert.equal(typeof CREAM[c.key], 'number', `${c.key} is not a value of the physics`);
    assert.ok(CREAM[c.key] >= c.min && CREAM[c.key] <= c.max, `${c.key} = ${CREAM[c.key]} is off its slider (${c.min} to ${c.max})`);
  }
});

test('a link holds only what was changed, and brings it back', () => {
  assert.equal(encode(defaults, defaults), '');
  const changed = { ...defaults, settleDamp: 4, yieldFresh: 3000, sheen: 0.1 };
  const text = encode(changed, defaults);
  assert.deepEqual(text.split(',').map(p => p.split('=')[0]).sort(), ['settleDamp', 'sheen', 'yieldFresh']);
  assert.deepEqual(decode(text, defaults), changed);
});

test('a link with unknown names or broken numbers is read as far as it makes sense, within each slider', () => {
  const v = decode('nothing=3,settleDamp=abc,bend=99,yieldFresh=2500,,=', defaults);
  assert.equal(v.settleDamp, defaults.settleDamp);
  assert.equal(v.bend, CONTROLS.find(c => c.key === 'bend').max);
  assert.equal(v.yieldFresh, 2500);
  assert.ok(!('nothing' in v));
});

test('the two sides of the comparison pour alike: the same values give the same cream', () => {
  assert.equal(apart(pour(physics(defaults)), pour(physics(defaults))), 0);
});

test('a changed value reaches the physics: the cream comes out otherwise', () => {
  const base = pour(physics(defaults));
  for (const [key, v] of [['yieldFresh', 6000], ['settleDamp', 6], ['firm', 3000], ['contact', 0.8], ['viscous', 0.03], ['friction', 0.8], ['weldFresh', 5000], ['flatten', 0.08]]) {
    const d = apart(base, pour(physics({ ...defaults, [key]: v })));
    assert.ok(d > 1e-3, `${key} changed nothing (${d})`);
  }
});

// The outside of the strand (where turns touch) has sliders of its own, apart from the core's stiffness
test('the outside of the strand has its own sliders: how turns press, cling and weld where they touch, and how wide the join is drawn', () => {
  const skin = CONTROLS.filter(c => c.group === 'skin').map(c => c.key).sort();
  assert.deepEqual(skin, ['blend', 'contact', 'firm', 'flatten', 'friction', 'viscous', 'weldFresh']);
  assert.ok(isLook(CONTROLS.find(c => c.key === 'blend')), 'the join is drawn, not simulated');
  assert.ok(!('blend' in physics(defaults)));
});

test('every control and group is labelled in English and Japanese', () => {
  const both = (l, what) => {
    assert.equal(typeof l?.en, 'string', `${what} has no English label`); assert.ok(l.en.trim(), `${what}: empty English label`);
    assert.equal(typeof l?.ja, 'string', `${what} has no Japanese label`); assert.ok(l.ja.trim(), `${what}: empty Japanese label`);
  };
  for (const c of CONTROLS) both(c.label, c.key);
  for (const [g, l] of Object.entries(GROUPS)) both(l, g);
});

test('the Japanese labels are the ones the page had before it spoke English', () => {
  assert.equal(CONTROLS.find(c => c.key === 'modulus').label.ja, 'クリームの硬さ（崩れる前）');
  assert.equal(CONTROLS.find(c => c.key === 'viscousThread').label.ja, '粘りを紐の動きに効かせる（0: 今まで、1: 粘性の紐）');
  assert.equal(GROUPS.soft.ja, '柔らかさ（つぶれ・流れ）');
});

test('an old link still brings back its values', () => {
  const v = decode('modulus=2e5,setting=0.8', defaults);
  assert.equal(v.modulus, 200000);
  assert.equal(v.setting, 0.8);
});

test('the language: ?lang= first, then the browser\'s, English when neither is Japanese', () => {
  assert.equal(pickLang('?lang=en', 'ja-JP'), 'en');
  assert.equal(pickLang('?lang=ja', 'en-US'), 'ja');
  assert.equal(pickLang('', 'ja-JP'), 'ja');
  assert.equal(pickLang('', 'fr'), 'en');
  assert.equal(pickLang('?lang=xx', 'ja'), 'ja');
  assert.equal(pickLang('', undefined), 'en');
});

test('every text of the page exists in both languages', () => {
  assert.deepEqual(Object.keys(TEXT.en).sort(), Object.keys(TEXT.ja).sort());
  for (const lang of ['en', 'ja']) for (const [k, v] of Object.entries(TEXT[lang])) {
    if (typeof v === 'function') assert.equal(typeof v(1.5, true), 'string', `${lang}.${k}`);
    else assert.ok(typeof v === 'string' && v.trim(), `${lang}.${k} is empty`);
  }
});

test('the address keeps what the link was opened with: the sample, the quality and the language stay after a slider moves', () => {
  const view = { scene: 'sim', stop: 0, speed: 1, zoom: 1, lift: 0 };
  const q = new URLSearchParams(address(view, 'modulus=2e+5', new URLSearchParams('?sample=large&level=2&lang=en&junk=1')));
  assert.equal(q.get('v'), 'modulus=2e+5');
  assert.equal(q.get('sample'), 'large');
  assert.equal(q.get('level'), '2');
  assert.equal(q.get('lang'), 'en');
  assert.equal(q.get('junk'), null);
  assert.equal(q.get('scene'), null, 'the defaults are left out');
  const moved = new URLSearchParams(address({ scene: 'shake', stop: 8, speed: 2, zoom: 1.5, lift: 1 }, '', new URLSearchParams('')));
  assert.deepEqual(Object.fromEntries(moved), { scene: 'shake', stop: '8', speed: '2', zoom: '1.5', lift: '1' });
});
