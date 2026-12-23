# スタック表示

ツールバーの Stack display で、表示中のスペクトルをそれぞれ 0–1 に縮め、縦にずらして重ならないように並べる。高さは表示範囲の最小・最大でそろえ、上下の順は凡例と同じ。間隔は左パネルのスライダー（Tight〜Wide、0〜2）で変え、ボタンをもう一度押すと元の重ね描きに戻る。スタック中は y 軸の目盛りの数字を出さない。

## Sub-features

- `stack-on` — ボタンを押すとすぐスタックになり（間隔 0）、左パネルにスライダーが出る（ダイアログは出ない）
- `stack-gap` — スライダーで間隔を変えると、プロットがすぐ変わる
- `stack-order` — 上下の順が凡例と同じ（並べ替え・後からの追加にも追従）
- `stack-off` — ボタン（title が `Turn off stacking`、右上に緑の点）をもう一度押すとやめる

## How to get to it (user POV)

- ツールバーの Stack display ボタン（title は `Stack display`、スタック中は `Turn off stacking`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 3 本を読んだ状態。規格化はしていない

- **スタックにする。** `node $V click 'button[title="Stack display"]'`。`state` の `dialogs` が空、`plot.yTickLabels` が `false`、`toolbar` に `Turn off stacking`。各トレースの `yMax - yMin` が 1 で、`yMin` が 0・1・2 のように 1 ずつずれる（間隔 0）
- **間隔を広げる。** `node $V click '.stack-panel input[type=range]' --dx 60`（中央より右を押す）。`node $V eval "document.querySelector('.stack-panel input[type=range]').value"` が 0 より大きい値になり、`plot.traces` の `yMin` の差が `1 + 間隔` に広がる
- **凡例の並びを逆にする。** `node $V click 'button[title="Ascending"]'`。`plot.traces` を `yMin` の大きい順に並べた名前が、`legend` の上からの順と同じ
- **やめる。** `node $V click 'button[title="Turn off stacking"]'`。`plot.yTickLabels` が `true`、トレースの y が読み込み直後の値に戻る
- **証拠。** 各段で `state --out $E/stack/NN-<段>.json` と `screenshot $E/stack/NN-<段>.png`

## Gotchas

- スタック中の縦軸は本数と間隔から決まり、枠で囲む拡大は横だけに効く（`_fullLayout.yaxis.fixedrange` が `true`）。縦の範囲が変わらないのは正しい動き
- スライダーは `--dx` で押す位置をずらして動かす（幅は 230 px 前後。`eval` で `getBoundingClientRect().width` を見る）。キーの矢印では動かさない（このハーネスの `key` は矢印の keyCode を持たない）
- スタックの並び順は表示中のトレースの順位で決まる。非表示にしたトレースは数えない
- 規格化と同時に使える。規格化した値を 0–1 に縮めて並べるので、規格化の確認とは別の回で撮る
