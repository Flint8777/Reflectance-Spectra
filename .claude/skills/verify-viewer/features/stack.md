# スタック表示

ツールバーの Stack display で、表示中のスペクトルをそれぞれ 0–1 に縮め、縦にずらして重ならないように並べる。間隔はダイアログのスライダー（Tight〜Wide、0〜2）で変え、Disable で元の重ね描きに戻す。スタック中は y 軸の目盛りの数字を出さない。

## Sub-features

- `stack-on` — ボタンを押すとすぐスタックになり（間隔 0）、ダイアログが開く
- `stack-gap` — スライダーで間隔を変えると、プロットがすぐ変わる
- `stack-close` — Close でダイアログだけ閉じ、スタックは続く（ボタンの title が `Stacking active`、右上に緑の点）
- `stack-off` — Disable でスタックをやめる

## How to get to it (user POV)

- ツールバーの Stack display ボタン（title は `Stack display`、スタック中は `Stacking active`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 3 本を読んだ状態。規格化はしていない

- **スタックにする。** `node $V click 'button[title="Stack display"]'`。`state` の `dialogs[0].title` が `Stack display`、`plot.yTickLabels` が `false`、`toolbar` に `Stacking active`。各トレースの `yMax - yMin` が 1 で、`yMin` が 0・1・2 のように 1 ずつずれる（間隔 0）
- **間隔を広げる。** `node $V click '.dialog-box input[type=range]' --dx 60`（中央より右を押す）。`node $V eval "document.querySelector('.dialog-box input[type=range]').value"` が 0 より大きい値になり、`plot.traces` の `yMin` の差が `1 + 間隔` に広がる
- **ダイアログだけ閉じる。** `node $V click '.dialog-box .apply-btn' --text Close`。`dialogs` が空で、`plot.yTickLabels` は `false` のまま
- **やめる。** `node $V click 'button[title="Stacking active"]'` → `node $V click '.dialog-box .danger-btn' --text Disable`。`plot.yTickLabels` が `true`、トレースの y が読み込み直後の値に戻る
- **証拠。** 各段で `state --out $E/stack/NN-<段>.json` と `screenshot $E/stack/NN-<段>.png`

## Gotchas

- スライダーは `--dx` で押す位置をずらして動かす（幅は 330 px 前後。`eval` で `getBoundingClientRect().width` を見る）。キーの矢印では動かさない（このハーネスの `key` は矢印の keyCode を持たない）
- スタックの並び順は表示中のトレースの順位で決まる。非表示にしたトレースは数えない
- 規格化と同時に使える。規格化した値を 0–1 に縮めて並べるので、規格化の確認とは別の回で撮る
