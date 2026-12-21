// The look's modules need three, which Node does not have here, so what they offer is read from their text: the names
// a page (and the game that takes this repository in) builds on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const exported = file => new Set([...readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  .matchAll(/^export\s+(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]));

const OFFERS = {
  'src/look/cream-look.js': ['creamMaterial', 'createCreamMesh'],
  'src/look/cone.js': ['createCone'],
  'src/look/textures.js': ['mulberry', 'heights', 'normalsFrom', 'creamGrain', 'waferGrain', 'roomLight'],
};

for (const [file, names] of Object.entries(OFFERS)) {
  test(`${file} offers ${names.join(', ')}`, () => {
    const has = exported(file);
    for (const n of names) assert.ok(has.has(n), `${file} does not export ${n}`);
  });
}

test('nothing of the shop is left in the look', () => {
  for (const file of Object.keys(OFFERS)) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /shop|customer|flavours\.js|counter|menu board/i, `${file} still speaks of the shop`);
  }
});
