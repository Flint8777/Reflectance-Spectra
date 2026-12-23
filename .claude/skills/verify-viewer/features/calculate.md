# 比・差・平均

ツールバーの Calculate from spectra で、左パネルに計算の欄を出す。A と B を選んで A / B・A − B を押すと、結果が Ratio・Difference のグループに入り、そのグループに切り替わる。A には「All other visible spectra」も選べる。Mean ± SD は、表示中のスペクトルの平均を同じグループに足し、±1 SD（n − 1）を細い線で添える。どれも読み込んだままの値から計算し、刻みが違えば直線で補い、範囲が重なる所だけを出す。

## Sub-features

- `calc-ratio` / `calc-difference` — 縦軸の名前が `Ratio`・`Difference in …` になり、y = 1・0 に黒の破線が出る（規格化・スタック中は出ない）
- `calc-all` — B の 1 本で、表示中のほかの全部をまとめて割る・引く
- `calc-mean` — 平均と ±1 SD の線。できた平均は、次の平均に入らない

## How to get to it (user POV)

- ツールバーの Calculate from spectra ボタン（表示中は `Hide calculations`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 2 本以上を読んだ状態

- **欄を出す。** `node $V click 'button[title="Calculate from spectra"]'`。`.calculate-panel` に A・B の選択欄
- **比を作る。** `node $V click '.calculate-buttons button' --text 'A / B'`。`state` の `groups` に `Ratio`、`plot` の縦軸の題が `Ratio`。元のファイルの y を同じ x で割った値と、`plot.traces` を比べる
- **平均を作る。** `.group-item` の `--nth 0` で元のグループへ戻り、`node $V click '.calculate-buttons button' --text 'Mean'`。凡例に `Mean of N` が 1 行、`plot.traces` にはそれと同じ名前の線が 3 本（平均と ±1 SD）
- **証拠。** 各段で `state --out $E/calculate/NN-<段>.json` と `screenshot $E/calculate/NN-<段>.png`

## Gotchas

- 選択欄（`<select>`）は OS の一覧が開くので `click` では選べない。`eval` で値を入れて `change` を送る（ここだけは操作に `eval` を使う）
- 書き出した図には ±1 SD の線も入るが、凡例には平均だけが出る
