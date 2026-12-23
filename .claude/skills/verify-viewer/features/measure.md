# 波長の値と比の表

ツールバーの Values at wavelengths で、プロットの下に表を出す。列は `0.55, 2.45/1.60` のように、x の値か 2 つの x の比をカンマで区切って書く。表示中のスペクトルを凡例の順に並べ、x ± 幅の平均を出す。値は読み込んだままのデータから計算し、規格化とスタックは反映しない。列と幅はデータの種類ごとに保存され、次の起動でも残る。

## Sub-features

- `measure-open` — 表の出し入れ。プロットの高さが追従する
- `measure-columns` — 列と平均の幅の書き換え。読めない部分は `.measure-error` に出る
- `measure-cursor` — 右端の列に、カーソルの x での値が出る
- `measure-copy` — Copy table で、列の分だけをタブ区切りでコピーする（カーソルの列は入らない）

## How to get to it (user POV)

- ツールバーの Values at wavelengths ボタン（表示中は `Hide values at wavelengths`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 1 本以上を読んだ状態

- **表を出す。** `node $V click 'button[title="Values at wavelengths"]'`。`node $V eval "document.querySelector('.measure-table').innerText"` に、表示中の本数と同じ数の行。`.plot-wrap` の `clientHeight` と `.plot-wrap .main-svg` の `height` がそろって小さくなる
- **値を照らす。** 元のファイルから x ± 幅の平均を別に計算し（awk など）、表と比べる
- **列を変える。** `node $V type '.measure-columns input' '0.55, 2.45/1.60, abc'`。列が 2 つになり、`.measure-error` に `abc`
- **カーソルの値。** `node $V hover .plot-wrap`。`th.cursor` に x、各行の `td.cursor` に値
- **コピー。** `node $V click 'button[title="Copy table"]'`。通知が `Table copied`
- **証拠。** 各段で `state --out $E/measure/NN-<段>.json` と `screenshot $E/measure/NN-<段>.png`

## Gotchas

- コピーは本人の PC のクリップボードを上書きする。必要な回だけ押す
- データの範囲の外の x は `—`（コピーでは空欄）。値が 0 になったのではない
