# 計算機と平均

ツールバーの Calculate from spectra で、左パネルに計算機を出す。表示中のスペクトルに A、B、… の文字が付き、`A / B` のような式を打って `=` を押すと、結果が新しいスペクトルになる。`All` は、式に名前の無い表示中のスペクトルを 1 本ずつ表す。Mean ± SD は、表示中のスペクトルの平均を同じグループに足し、±1 SD（n − 1）を細い線で添える。どれも読み込んだままの値から計算し、刻みが違えば直線で補い、範囲が重なる所だけを出す。

## Sub-features

- `calc-ratio` / `calc-difference` — 結果が Ratio・Difference のグループに入り、縦軸の名前が `Ratio`・`Difference in …` になって、y = 1・0 に黒の破線が出る（規格化・スタック中は出ない）
- `calc-same` — 定数倍や和のように元と同じ量なら、今のグループに足す
- `calc-other` — `ln(A / B)` などは Calculated グループに入り、縦軸は `Calculated`、破線なし
- `calc-all` — `All / B` で、表示中のほかの全部をまとめて計算する
- `calc-keys` — ボタンだけで式を組み立てる
- `calc-problem` — 読めない式は理由が赤字で出て、`=` が押せない
- `calc-mean` — 平均と ±1 SD の線。できた平均は、次の平均に入らない

## How to get to it (user POV)

- ツールバーの Calculate from spectra ボタン（表示中は `Hide calculations`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 2 本以上を読んだ状態

- **計算機を出す。** `node $V click 'button[title="Calculate from spectra"]'`。`.calculator-spectrum` に文字と名前、`.calculator-formula` に `A / B`
- **比を作る。** `node $V type .calculator-formula "A / B"` → `node $V click .calculator-equals`。`state` の `groups` に `Ratio`、`plot` の縦軸の題が `Ratio`。元のファイルの y を同じ x で割った値と、`plot.traces` を比べる
- **読めない式。** `node $V type .calculator-formula "A /"`。`.calculator-problem` が `Incomplete formula`、`.calculator-equals` が disabled
- **平均を作る。** `.group-item` の `--nth 0` で元のグループへ戻り、`node $V click .calculator-mean`。凡例に `Mean of N` が 1 行、`plot.traces` にはそれと同じ名前の線が 3 本（平均と ±1 SD）
- **証拠。** 各段で `state --out $E/calculate/NN-<段>.json` と `screenshot $E/calculate/NN-<段>.png`

## Gotchas

- 文字はグループごとに付く。結果のグループに切り替わると、A は別のスペクトルを指す
- キーを文字で押すときは `.calculator-key` に絞る（グループの番号や `+` と同じ文字がある）
- 書き出した図には ±1 SD の線も入るが、凡例には平均だけが出る
