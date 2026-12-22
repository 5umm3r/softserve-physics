# softserve-physics

A soft-serve strand poured onto a cone. The physics has no dependencies and runs as it is in Node or a browser; a
three.js look and a tuning page come with it.

[日本語](README.ja.md)

- **Physics** (`src/cream.js`, `src/shape.js`): the strand leaving the nozzle is a chain of nodes along its middle line,
  solved with position-based dynamics (XPBD) in fixed small steps. The same input gives the same cream to the bit: no
  clock, no `Math.random`, no DOM.
- **Pours** (`src/samples.js`): how a good hand moves the cone for three sample shapes (`small`, `regular`, `large`),
  and the cream each pour leaves once it has come to rest.
- **Surface** (`src/look/tube.js`): the star-shaped tube around the nodes, its ridges flattened where turns touch,
  the free end drawn out to a point. Plain arrays, no three.js.
- **Softness** (`src/look/body.js`, `collar.js`, `drips.js`): between the physics and the surface, for the picture only:
  a small bounce when the cone is moved, ridges that soften and a pile that sits down as the cream melts, the roll of
  cream over the rim, and drips down the wafer. The physics and any score made from it do not see them, and the same
  input gives the same picture. Plain arrays, no three.js.
- **Look** (`src/look/cream-look.js`, `cone.js`, `textures.js`): a three.js material for something white, wet, soft and
  full of light, the wafer cone, and their grain, all made in the page (nothing is downloaded).
- **Bench and tuning page** (`src/bench/`, `tools/tune.html`): the nozzle, the cone and the cream under two lights, and
  sliders for the physics and the look, side by side with the defaults.

## What is modelled

- The machine pushes a volume flow. Each node carries a fixed volume of cream, and the strand's radius at a node is
  what that volume gives over the node's share of the strand's length (stretched: thin; pressed: thick).
- Soft serve is a Bingham-like paste: below a yield stress it is a soft elastic solid, above it it flows with a plastic
  viscosity. Every link of the strand, every bond between touching turns and every grip on the cone is such an
  element: a spring whose rest length creeps while the stress in it exceeds the yield stress, and which tears once it
  has crept too far.
- The paste is thixotropic: just out of the nozzle its yield stress and viscosity are low (`yieldFresh`,
  `viscosityFresh`), and they come back (`yieldStress`, `viscosity`) over `setting` seconds.
- Turns that touch stick to each other, and cream that touches the cone inside or on top of the rim sticks to it; on
  the outside of the cone it only rubs. Cream that bears weight flattens a little, plastically.
- A stack laid lopsided gives way at its foot and tips on its own weight. Strand hanging out over the rim draws out
  under its own weight and parts. Cream no longer held by the cone, through bonds and grips, that has fallen outside
  it is lost.

All the values are in `CREAM` (`src/cream.js`), each with a comment saying what it is; any of them can be passed to
`createCream` as an option.

## Units and frames

Centimetres, grams and seconds (stresses in dyn/cm², viscosities in dyn·s/cm²). y is up, x to the viewer's right, z
toward the viewer. The world's origin is the middle of the nozzle's opening; the cone is named by the middle of its
rim. The cream's nodes are reported in the cone's own frame (origin = middle of the rim), so a heap at rest on the cone
stays at rest whatever the cone does.

## Use it in Node

```js
import { createCream } from './src/cream.js';
import { SAMPLES, route, buildSample } from './src/samples.js';
import { LOST } from './src/shape.js';

// pour it yourself: every frame, where the cone's rim is (cm, in the world) and whether the lever is open
const cream = createCream({ seed: 1, yieldFresh: 1500 });
const regular = SAMPLES.find(s => s.id === 'regular');
for (let t = 0; t < 12; t += 1 / 60) cream.step(1 / 60, route(regular, t));

const s = cream.snapshot();      // { count, pos, radius, squash, state, head, vol }: typed arrays, cone frame
let lost = 0;
for (let i = 0; i < s.count; i++) if (s.state[i] === LOST) lost++;
console.log(`${s.count} nodes, ${cream.volume.toFixed(0)} cm3 poured, ${lost} lost`);

// or let a sample pour itself and come to rest
const done = buildSample(regular);
console.log(`${done.snapshot.count} nodes, at rest after ${done.seconds.toFixed(1)} s`);
```

`step(dt, { cone: { x, y, z }, lever })` takes any frame length up to 0.1 s and runs the physics in its own fixed
steps. Besides `snapshot()`, the cream reports `count`, `time`, `volume`, `lost`, `attached` (still joined to the
nozzle), `settled`, and its live arrays (`pos`, `radius`, `state`, ...) to draw from without copying.

## Draw it with three.js

```js
import { createBench } from './src/bench/bench.js';
const bench = createBench(canvas);
bench.setSize(width, height, devicePixelRatio);
// every frame, after cream.step(...):
bench.frame({ dt, cone, cream });
```

For a scene of your own, `creamMaterial` and `createCreamMesh` (`src/look/cream-look.js`) give the cream's mesh; put
it in a group at the cone's rim. For the bounce, the melting and the drips, pass the cream through `createBody`
(`src/look/body.js`) before the mesh and add `createDripMesh` to the same group, as `src/bench/bench.js` does. Load three as an import map, as `tools/tune.html` does (three 0.180.0).

## The tuning page

Serve the repository as static files and open `tools/tune.html`:

```sh
python3 -m http.server 8000
# http://localhost:8000/tools/tune.html
```

The left side pours with the defaults, the right side with the values moved on the sliders; both pour alike, so only
the changed values tell them apart. The address keeps what was changed, so a link brings it back:

| Parameter | |
|---|---|
| `v` | the changed values, `key=value` joined by commas (e.g. `v=yieldFresh=6000,setting=0.8`) |
| `scene` | `sim` (wind as the sample), `still`, `edge`, `shake` |
| `sample` | `small`, `regular` (default), `large` |
| `stop` | hold the picture at this second |
| `speed` | `1`, `2` or `4` steps per frame |
| `zoom`, `lift` | the camera nearer, and aimed higher (cm) |
| `level` | quality, `0` (best) to `3` |
| `lang` | `en` or `ja` (else the browser's language) |

"Copy the changed values" gives them as JSON, ready to pass to `createCream`.

## Tests

```sh
npm test
```

Tested on Node 24; nothing to install. The tests pour, shake and lean the cream and check what comes of it (a test
marked `todo` names a known shortcoming and does not fail the run).

## Licence

MIT, see [LICENSE](LICENSE). The pages load three.js and lil-gui (both MIT) from jsDelivr.
