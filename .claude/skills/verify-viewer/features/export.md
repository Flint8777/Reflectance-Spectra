# 図の書き出し

ツールバーの Export figure で、今の表示範囲のプロットを図のファイルに保存する。SVG（論文向けのベクター）か PNG（画面の 2 倍か 4 倍）を選ぶ。凡例はスペクトルに重ならない位置に置き直す。保存すると `Exported as SVG` のようなバナーが出る。

## Sub-features

- `export-svg` — SVG で保存する（既定）
- `export-png` — PNG を選ぶと Resolution（`2x screen size` / `4x screen size (print quality)`、既定 4x）が出る
- `export-disabled` — 表示中のスペクトルが無いとボタンが disabled（title `Export figure - no visible spectra`）
- `export-cancel` — Cancel で何も保存しない

## How to get to it (user POV)

- ツールバーの Export figure ボタン（title `Export figure (SVG / PNG)`）→ ダイアログで形式を選んで Export

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 3 本を読んだ状態
- 保存先 `$E/export/downloads/` が空

- **ダイアログを開く。** `node $V click 'button[title="Export figure (SVG / PNG)"]'` と `node $V wait "[...document.querySelectorAll('.dialog-box h3')].some(h => h.textContent === 'Export figure')"`。`screenshot $E/export/01-dialog.png`
- **SVG で保存。** `node $V click '.dialog-box .apply-btn' --text Export --download-dir $E/export/downloads`。出力の `download.state` が `completed`、`download.file` が `.../spectra_<YYYYMMDD-HHMM>.svg`。`state` の `notice` が `Exported as SVG`、`dialogs` が空
- **ファイルを確かめる。** 保存された SVG が 10 KB 以上あり、中に `verify-a.csv`・`verify-b-nm.csv`・`verify-c.dpt` の文字列がある（凡例）。例: `grep -c verify- $E/export/downloads/*.svg`
- **PNG で保存。** 開き直して `node $V click '.dialog-box label.norm-option' --text "PNG (raster)"`、`node $V click '.dialog-box label.norm-option' --text "2x screen size"` → `node $V click '.dialog-box .apply-btn' --text Export --download-dir $E/export/downloads`。`.png` が保存され、`notice` が `Exported as PNG`
- **表示が無いときは押せない。** 凡例のチェックをすべて外す（[凡例とグループ](./legend-groups.md)）と、`state` の `toolbar` で `Export figure - no visible spectra` が `disabled: true`
- **証拠。** `state --out $E/export/NN-<段>.json`・`screenshot`、保存されたファイルそのもの

## Gotchas

- `--download-dir` を付けずに Export を押すと、Electron の保存ダイアログ（OS のもの）が開くことがあり、CDP から閉じられない。必ず付ける
- ファイル名の時刻は UTC（`toISOString` から作っている）。日本時間の 0 時台に撮ると日付が前日になる。ファイル名の時刻で回を見分けない
- 書き出しは画面外に SVG のプロットを作り直してから保存する。バナーが出るまで 1〜2 秒かかるので、`click` の出力の `download.state` を待ってから `state` を撮る
- Electron の版によっては `Browser.setDownloadBehavior` が効かないことがある。保存ダイアログが出たら `stop` し、この入口は前提不足（ダウンロードの横取りが効かない）として報告する
