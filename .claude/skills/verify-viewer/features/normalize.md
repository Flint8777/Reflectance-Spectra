# 規格化

ツールバーの Normalize で、表示中のスペクトルをそろえて比べる。指定した x での値で割る、最大値で割る、最小を 0・最大を 1 にする（Min-Max）の 3 通りで、最大・Min-Max は「表示範囲の中」か「全範囲」かを選ぶ。指定した x がデータの範囲外のスペクトルは規格化せず、警告のバナーで名前を出す。

## Sub-features

- `norm-wavelength` — `Normalize at x =` に入れた x での y が 1 になる
- `norm-max` — `Normalize by max (y / max)`。最大が 1 になる
- `norm-minmax` — `Min-Max normalize (min→0, max→1)`。最小 0・最大 1
- `norm-scope` — 最大・Min-Max の基準を `in view` / `in full range` から選ぶ
- `norm-out-of-range` — 範囲外のスペクトルを飛ばし、警告のバナーを出す
- `norm-off` — `No normalization` で元に戻す
- `norm-indicator` — 規格化中はボタンの title が `Active: ...` になり、右上に青い点が付く

## How to get to it (user POV)

- ツールバーの Normalize ボタン（title は `Normalize spectra`、規格化中は `Active: ...`）→ ダイアログで選んで Apply

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で `verify-a.csv`・`verify-b-nm.csv`（nm）・`verify-c.dpt` を読んだ状態
- `state` の `toolbar` に `Normalize spectra`

- **ダイアログを開く。** `node $V click 'button[title="Normalize spectra"]'`。`state` の `dialogs[0].title` が `Normalize spectra`
- **指定した x で規格化。** `node $V type '.dialog-box input[type=number]' 1` と `node $V click '.dialog-box .apply-btn' --text Apply`。`plot.traces` の 3 本とも x = 1.0 の点の y が 1 になる（`verify-a.csv` は元の 0.5 で割るので `yMax` が `1.4`、`verify-c.dpt` は 0.30 で割るので `yMax` が `1.5` 前後）。Normalize ボタンの title が `Active: x = 1`
- **範囲外の警告。** もう一度開き（title が変わっているので `node $V click '.toolbar-icon-buttons .icon-button' --text "Active:"`）、`node $V type '.dialog-box input[type=number]' 0.55` → Apply。`state` の `notice` が `1 spectrum was not normalized because x = 0.55 is outside its data range: verify-c.dpt`
- **最大値で規格化。** 開いて `node $V click '.dialog-box label.norm-option' --text "Normalize by max"` → `node $V click '.dialog-box .apply-btn' --text Apply`。各トレースの `yMax` が 1、title が `Active: Max (in view)`
- **Min-Max と全範囲。** 開いて `node $V click '.dialog-box label.norm-option' --text "Min-Max normalize"`、`node $V click '.dialog-box label' --text "in full range"` → Apply。各トレースの `yMin` が 0・`yMax` が 1、title が `Active: Min-Max (full range)`
- **解除。** 開いて `node $V click '.dialog-box label.norm-option' --text "No normalization"` → Apply。`yMin`/`yMax` が読み込み直後の値に戻り、title が `Normalize spectra`
- **証拠。** 各段で `state --out $E/normalize/NN-<段>.json` と `screenshot $E/normalize/NN-<段>.png`

## Gotchas

- `--text "Max"` は `Min-Max normalize` にも当たる。選択肢は `Normalize by max`・`Min-Max normalize` のように長めに書く
- 規格化中はボタンの title が `Active: ...` に変わるので、`button[title="Normalize spectra"]` では見つからない
- `in view` は今の表示範囲で最大を取る。ズームしていなければ全範囲と同じ値になるので、`norm-scope` の違いを見るには先に X の範囲（ツールバー右の `X: Min ~ Max` に入れて Enter）を狭める
- 警告のバナーは 8 秒で消える。消える前に `state` を撮る
- 正の数でない x（0・空）は Apply してもダイアログが閉じず、`Please enter a positive number` が出る
