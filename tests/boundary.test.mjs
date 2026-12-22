// What may import what: the physics runs in Node as it is (no three, no DOM), and nothing reaches outside this
// repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PHYSICS = ['src/cream.js', 'src/shape.js', 'src/samples.js', 'src/look/tube.js', 'src/look/body.js', 'src/look/drips.js', 'src/look/collar.js'];
const THREE_ALLOWED = ['src/look/cream-look.js', 'src/look/cone.js', 'src/look/textures.js'];

// every module specifier a file names: static imports, bare imports and dynamic imports
function specifiers(text) {
  const out = [];
  for (const re of [/\bimport\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const m of text.matchAll(re)) out.push(m[1]);
  }
  return out;
}

function filesUnder(dir) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    const rel = join(dir, name);
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...filesUnder(rel));
    else if (/\.(m?js|html)$/.test(name)) out.push(rel);
  }
  return out;
}

const read = rel => readFileSync(join(ROOT, rel), 'utf8');
const isRelative = s => s.startsWith('./') || s.startsWith('../');

test('the physics files import only each other', () => {
  for (const file of PHYSICS) {
    for (const s of specifiers(read(file))) {
      assert.ok(isRelative(s), `${file} imports '${s}', which is not one of the physics files`);
      const target = relative(ROOT, resolve(ROOT, dirname(file), s));
      assert.ok(PHYSICS.includes(target), `${file} imports ${target}, which is not one of the physics files`);
    }
  }
});

test('no relative import leaves the repository or names a missing file', () => {
  for (const file of ['src', 'tools', 'tests'].flatMap(filesUnder)) {
    for (const s of specifiers(read(file)).filter(isRelative)) {
      const target = resolve(ROOT, dirname(file), s);
      assert.ok(!relative(ROOT, target).startsWith('..'), `${file} imports ${s}, outside the repository`);
      assert.ok(existsSync(target), `${file} imports ${s}, which does not exist`);
    }
  }
});

test('three is imported only by the look and the bench', () => {
  for (const file of filesUnder('src')) {
    const three = specifiers(read(file)).some(s => s === 'three' || s.startsWith('three/'));
    if (!three) continue;
    assert.ok(THREE_ALLOWED.includes(file) || file.startsWith('src/bench/'), `${file} imports three`);
  }
});
