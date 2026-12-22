# softserve-physics

コーンに巻かれるソフトクリームの紐の物理シミュレーションです。物理は依存ライブラリなしで、Node でもブラウザでもそのまま動きます。three.js での描画と、数値の調整ツールを同梱しています。

[English](README.md)

- **物理**（`src/cream.js`、`src/shape.js`）：口金から出る紐を、中心線に沿ったノードの列として扱い、固定の小さいステップで XPBD（position-based dynamics）で解きます。同じ入力なら結果はビット単位で同じです（時計・`Math.random`・DOM を使いません）。
- **巻き方**（`src/samples.js`）：見本 3 種（`small`、`regular`、`large`）を巻くときのコーンの動かし方と、巻き終えて落ち着いたクリーム。
- **表面**（`src/look/tube.js`）：ノードのまわりの星形のチューブ。巻き同士が触れたところではひだが平らになり、紐の端は細く尖ります。three.js を使わない素の配列です。
- **柔らかさ**（`src/look/body.js`、`collar.js`、`drips.js`）：物理と表面のあいだに入る、見た目だけの処理です。コーンを動かしたときの小さな弾み、溶けるにつれてゆるむひだと沈む山、縁にかぶさるクリームの盛り上がり、コーンを伝うしずくを加えます。物理の結果や、それを使ったスコアには影響しません。同じ入力なら同じ見た目になります。three.js を使わない素の配列です。
- **見た目**（`src/look/cream-look.js`、`cone.js`、`textures.js`）：白く濡れて柔らかく、光を通すもののための three.js のマテリアル、ワッフルコーン、それぞれの表面の凹凸。すべてページの中で作ります（ダウンロードするものはありません）。
- **最小ステージと調整ツール**（`src/bench/`、`tools/tune.html`）：口金・コーン・クリームを 2 つのライトで照らした画面と、物理と見た目のスライダー。初期値と並べて比べられます。

## モデル化していること

- 機械は体積流量でクリームを押し出します。各ノードは決まった体積を持ち、そのノードでの紐の半径は、その体積をノードが受け持つ長さで割ったものです（伸びれば細く、押されれば太く）。
- ソフトクリームはビンガム流体に近いペーストです。降伏応力より下では柔らかい弾性体で、上では塑性粘度で流れます。紐のリンク、触れた巻き同士のつなぎ、コーンへのくっつきはどれもこの要素で、応力が降伏応力を超えている間は自然長が伸びていき（クリープ）、伸びすぎると切れます。
- ペーストはチキソトロピー性を持ちます。口金から出た直後は降伏応力と粘度が低く（`yieldFresh`、`viscosityFresh`）、`setting` 秒かけて戻ります（`yieldStress`、`viscosity`）。
- 触れた巻き同士はくっつき、コーンの内側か縁の上に触れたクリームはコーンにくっつきます。コーンの外側ではこすれるだけです。重みを受けたクリームは少し、塑性的につぶれます。
- 片寄って積まれた山は根元から崩れ、自分の重みで倒れます。縁から垂れた紐は自重で伸びて切れます。つなぎとくっつきを通してコーンに支えられなくなり、コーンの外に落ちたクリームは失われたものとして扱います。

値はすべて `CREAM`（`src/cream.js`）にあり、それぞれにコメントで意味を書いています。どの値も `createCream` のオプションとして渡せます。

## 単位と座標系

センチメートル・グラム・秒（応力は dyn/cm²、粘度は dyn·s/cm²）。y が上、x が見る人の右、z が見る人の方向です。ワールドの原点は口金の開口の中心で、コーンの位置は縁の中心で表します。クリームのノードはコーンの座標系（原点 = 縁の中心）で返すので、コーンの上で静止した山は、コーンがどう動いても静止したままです。

## Node で使う

```js
import { createCream } from './src/cream.js';
import { SAMPLES, route, buildSample } from './src/samples.js';
import { LOST } from './src/shape.js';

// 自分で巻く：毎フレーム、コーンの縁の位置（cm、ワールド座標）とレバーが開いているかを渡す
const cream = createCream({ seed: 1, yieldFresh: 1500 });
const regular = SAMPLES.find(s => s.id === 'regular');
for (let t = 0; t < 12; t += 1 / 60) cream.step(1 / 60, route(regular, t));

const s = cream.snapshot();      // { count, pos, radius, squash, state, head, vol }：型付き配列、コーンの座標系
let lost = 0;
for (let i = 0; i < s.count; i++) if (s.state[i] === LOST) lost++;
console.log(`${s.count} nodes, ${cream.volume.toFixed(0)} cm3 poured, ${lost} lost`);

// 見本を最後まで巻いて、落ち着くまで待つ
const done = buildSample(regular);
console.log(`${done.snapshot.count} nodes, at rest after ${done.seconds.toFixed(1)} s`);
```

`step(dt, { cone: { x, y, z }, lever })` は 0.1 秒までの任意のフレーム長を受け取り、内部では固定ステップで計算します。`snapshot()` のほかに、`count`、`time`、`volume`、`lost`、`attached`（まだ口金とつながっているか）、`settled`、コピーせずに描画に使える配列（`pos`、`radius`、`state` など）を返します。

## three.js で描く

```js
import { createBench } from './src/bench/bench.js';
const bench = createBench(canvas);
bench.setSize(width, height, devicePixelRatio);
// 毎フレーム、cream.step(...) のあとに：
bench.frame({ dt, cone, cream });
```

自分のシーンに置くときは、`creamMaterial` と `createCreamMesh`（`src/look/cream-look.js`）でクリームのメッシュを作り、コーンの縁の位置に置いたグループに入れてください。弾み、溶け、しずくも表示するには、`src/bench/bench.js` と同じように、クリームを `createBody`（`src/look/body.js`）に通してからメッシュに渡し、`createDripMesh` を同じグループに加えます。three は `tools/tune.html` と同じく import map で読み込みます（three 0.180.0）。

## 調整ツール

リポジトリを静的ファイルとして配信して、`tools/tune.html` を開きます。

```sh
python3 -m http.server 8000
# http://localhost:8000/tools/tune.html
```

左は初期値、右はスライダーで変えた値で、同じ注ぎ方で並べて動かすので、違いは変えた値だけから生まれます。変えた値は URL に残るので、リンクを開けば同じ状態に戻ります。

| パラメーター | |
|---|---|
| `v` | 変えた値。`key=value` をカンマでつなぐ（例 `v=yieldFresh=6000,setting=0.8`） |
| `scene` | `sim`（見本どおりに巻く）、`still`、`edge`、`shake` |
| `sample` | `small`、`regular`（既定）、`large` |
| `stop` | この秒で画面を止める |
| `speed` | 1 フレームあたり `1`、`2`、`4` ステップ |
| `zoom`、`lift` | カメラを寄せる、狙いを上げる（cm） |
| `level` | 画質。`0`（最高）〜 `3` |
| `lang` | `en` か `ja`（なければブラウザの言語） |

「変えた値をコピー」で、`createCream` にそのまま渡せる JSON がコピーされます。

## テスト

```sh
npm test
```

Node 24 で動作を確認しています。インストールは不要です。テストではクリームを巻いたり、振ったり、傾けたりして、その結果を確かめます（`todo` のテストは既知の課題を書いたもので、失敗しても全体は失敗になりません）。

## ライセンス

MIT（[LICENSE](LICENSE)）。ページは three.js と lil-gui（どちらも MIT）を jsDelivr から読み込みます。
