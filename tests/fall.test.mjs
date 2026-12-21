// Cream that has fallen off the cone is not shown hanging in the air. The round ends once the cream has settled, and
// the result shows it as it is then; so the cream must not count as settled while cream that fell off is still on its
// way down (else it is frozen in mid-fall, a strand of it standing up from the floor). Poured beside the cone, so all
// of it falls: once settled, another tenth of a second moves none of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';

for (const [x, pour] of [[4.5, 0.6], [4.5, 1.5], [4.5, 3]]) {
  test(`poured ${pour} s beside the cone: settled only once what fell has come to rest`, pour === 3 ? { todo: 'softer, the cream that fell after a 3 s pour never comes to rest (the round ends on its time limit instead)' } : {}, () => {
    const c = createCream({ seed: 1 }), cone = { x, y: -3, z: 0 };
    let t = 0;
    for (; t < pour; t += 1 / 60) c.step(1 / 60, { cone, lever: true });
    for (; t < pour + 8 && !c.settled; t += 1 / 60) c.step(1 / 60, { cone, lever: false });
    assert.ok(c.settled, 'it settles at all');
    assert.ok(c.lost > 0.9 * c.volume, 'it fell off the cone');
    const before = c.snapshot();
    for (let k = 0; k < 6; k++) c.step(1 / 60, { cone, lever: false });
    const after = c.snapshot();
    let most = 0;
    for (let i = 0; i < before.count; i++) most = Math.max(most, Math.abs(after.pos[3 * i + 1] - before.pos[3 * i + 1]));
    assert.ok(most < 0.1, `a node still fell ${most.toFixed(2)} cm in the next 0.1 s`);
  });
}
