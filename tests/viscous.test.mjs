// The hanging strand is a viscous thread (Bergou et al., "Discrete Viscous Threads", 2010): past its yield stress it
// resists being bent at a rate, with the paste's viscosity, and not only by how far it is bent. So how thick the fresh
// paste is shows in how the strand under the opening trails behind a swing of the cone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCream } from '../src/cream.js';

// the cone held 6 cm under the opening and poured for 1.2 s, then swung 3 cm sideways in 0.25 s and held there:
// the sideways offset, from the opening, of the strand 1, 2 and 3 cm under it, ten times a second
function swing(opts) {
  const cream = createCream({ seed: 3, ...opts }), rows = [];
  for (let t = 0, k = 0; t < 2.4; t += 1 / 120, k++) {
    const s = Math.min(1, Math.max(0, (t - 1.2) / 0.25)), x = 3 * s * s * (3 - 2 * s);
    cream.step(1 / 120, { cone: { x, y: -6, z: 0 }, lever: true });
    if (t > 1.2 && k % 12 === 0) {
      const n = cream.count, p = cream.pos, top = p[3 * (n - 1) + 1], row = [];
      for (const d of [1, 2, 3]) {
        let at = 0, e = Infinity;
        for (let i = 0; i < n; i++) { const dd = Math.abs(top - p[3 * i + 1] - d); if (dd < e) { e = dd; at = i; } }
        row.push(p[3 * at] - p[3 * (n - 1)]);
      }
      rows.push(row);
    }
  }
  return rows;
}

test('thicker fresh paste trails behind a swing of the cone: the strand resists being bent fast', () => {
  const thin = swing({ viscosityFresh: 30 }), thick = swing({ viscosityFresh: 300 });
  let most = 0;
  for (let i = 0; i < thin.length; i++) for (let j = 0; j < 3; j++) most = Math.max(most, Math.abs(thin[i][j] - thick[i][j]));
  assert.ok(most > 0.5, `the two strands differ by at most ${most.toFixed(2)} cm`);
  // and it is the thicker one that trails further behind the swing (to +x: the strand under the opening lies to -x)
  const lag = rows => Math.max(...rows.slice(0, 6).map(r => -r[2]));
  assert.ok(lag(thick) > lag(thin) + 0.1, `thick ${lag(thick).toFixed(2)} cm, thin ${lag(thin).toFixed(2)} cm`);
});
