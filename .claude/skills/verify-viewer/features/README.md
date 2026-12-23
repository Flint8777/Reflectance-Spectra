# Reflectance Spectra Viewer の検証マップ

利用者から見た機能を、実アプリで確かめる手順の正本。操作の前にこの索引を読み、該当する機能のファイルを手順として使う。ハーネス（`viewer.mjs`）の使い方は [../SKILL.md](../SKILL.md)。

## 基本の前提

- `node $V launch` で起動した、この回専用のインスタンスを使う（`V=.claude/skills/verify-viewer/scripts/viewer.mjs`）。userData は `tmp/verify-viewer/runs/<runId>/userdata`
- 操作の前に `node $V doctor` を打ち、`healthy: true` と `page.url` が `http://localhost:5199/`（`--port` を変えたらその番号）であることを確かめる
- launch で起動していないインスタンス（本人の `pnpm run dev`・インストール版）は操作しない
- 入力は `.claude/skills/verify-viewer/fixtures/` の合成ファイル（`verify-a.csv`・`verify-b-nm.csv`・`verify-c.dpt`）

## 操作の決まり

- 各手順は、断りがなければ「起動直後（Data Type ダイアログが出ている）」から始める。前の手順の状態を引き継ぐときは、手順の「前提」に書いてある
- ボタンは `title`、ダイアログの選択肢は表示文字で指す。座標や DOM の並び順で指さない（`--nth` は凡例の行のように同じ形の行を選ぶときだけ）
- 押す前に `state` の `toolbar` で今の title と disabled を見る（title は状態で変わる）
- コマンドは書いてあるとおりに打つ。引用符の中の文字を変えない
- 証拠は `evidenceDir/<機能 ID>/` に `NN-<段>.json`（`state --out`）と `NN-<段>.png`（`screenshot`）の対で残す

## 証拠と、通せなかったときの報告

- 操作と、その結果の状態の両方を残す。最後の画面だけにしない
- プロットの値は `state` の `plot.traces`（名前・表示・点数・x の両端・y の最小最大・色）で確かめる
- ファイルを書き出す機能は、保存されたファイルそのもの（存在・大きさ・中身）も確かめる
- 報告には機能 ID・通した入口・証拠のパスを書く
- 通せなかった入口は、試したコマンドと足りなかった前提を書く。別の入口で通したことにしない

## 機能ファイルの形

各ファイルは H1 の題と、利用者から見た働きを 1 段落で書き、次の 4 つの H2 をこの順に置く。

1. `Sub-features` — 短い ID と 1 行の説明
2. `How to get to it (user POV)` — 利用者の入口をすべて
3. `Driving it with viewer.mjs` — `Preconditions:` から始め、操作・コマンド・見える結果を対にした箇条
4. `Gotchas` — 検証を無駄にしたり無効にしたりする罠

## 機能

- [ファイルの読み込み](./load-files.md)（`load-*`）— Data Type の選択、ファイル選択・起動引数・追加読み込み、nm/µm の単位ダイアログ。2026-12-18 に `load-preset`・`load-chooser`・`load-unit`・`load-immediate`・`load-add`・`load-argv` を手順どおり通した
- [規格化](./normalize.md)（`norm-*`）— 指定波長・最大値・Min-Max、範囲外の警告、解除。手順は未通し（Min-Max の選択と Apply だけ試した）
- [スタック表示](./stack.md)（`stack-*`）— 重ねて表示、間隔のスライダー、解除。手順は未通し（スタック開始とスライダーだけ試した）
- [波長の値と比の表](./measure.md)（`measure-*`）— 表の出し入れ、列の指定、カーソルの値、コピー。2026-12-23 に通した
- [比・差・平均](./calculate.md)（`calc-*`）— 2 本の比と差、まとめて計算、平均と ±1 SD。2026-12-23 に通した
- [参照スペクトル](./references.md)（`ref-*`）— 保存、重ねる、起動し直しても残る、削除。2026-12-23 に `ref-save`・`ref-add`・`ref-persist` を通した（`ref-delete` は単体テストだけ）
- [図の書き出し](./export.md)（`export-*`）— SVG / PNG の保存。手順は未通し（SVG の保存だけ試した）
- [凡例とグループ](./legend-groups.md)（`legend-*`）— 表示の切替、Unload と Undo、Unload All、グループのメニュー。手順は未通し（Unload・Undo・右クリックのメニューだけ試した）

未通しの手順を初めて通したら、ここの記述を直し、手順と食い違った所を機能のファイルに反映する。
