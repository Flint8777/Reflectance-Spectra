# 図の書き出し

ツールバーの Export figure で、今の表示範囲のプロットを論文に貼れる図にして保存する。大きさ（mm）、文字と線の太さ（pt）、枠、凡例、形式（PNG 600 dpi・PDF・SVG・Python）を選び、右のプレビューで仕上がりを見る。プレビューは PNG・PDF・SVG と同じ SVG から作る。設定は次の起動でも残る。保存すると `Exported as PNG` のようなバナーが出る。

## Sub-features

- `export-size` — `1 column`（85 × 60 mm）・`1.5 columns`・`2 columns` か、自由な幅と高さ
- `export-style` — Text・Lines（pt）、Frame（`Box` / `Left and bottom`）、Legend（`Inside` / `Right` / `None`）
- `export-png` / `export-pdf` / `export-svg` — 3 つの形式。PDF は Electron だけで選べる
- `export-python` — 同じ図を matplotlib で描く `.py` と、データの `.csv` の ZIP。バナーは `Exported as Python script and data (ZIP)`
- `export-disabled` — 表示中のスペクトルが無いとボタンが disabled（title `Export figure - no visible spectra`）
- `export-cancel` — Cancel で何も保存しない

## How to get to it (user POV)

- ツールバーの Export figure ボタン（title `Export figure`）→ ダイアログで設定して Export

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 3 本を読んだ状態
- 保存先 `$E/export/downloads/` が空

- **ダイアログを開く。** `node $V click 'button[title="Export figure"]'` と `node $V wait "document.querySelector('.export-preview img')"`。`screenshot $E/export/01-dialog.png`
- **3 つの形式で保存。** `node $V click '.figure-choice label' --text PNG`（`PDF`・`SVG` も同じ）→ `node $V click '.export-dialog .apply-btn' --download-dir $E/export/downloads`。出力の `download.state` が `completed`、`state` の `notice` が `Exported as PNG`
- **寸法を確かめる。** SVG は先頭の `<svg>` の `width="85mm" height="60mm"`。PNG は 2008 × 1417 px で 600 dpi（pHYs）。PDF は 1 ページで約 85 × 60 mm、フォントは ArialMT が埋め込まれ、画像は 0 枚
- **Python で保存。** `--text Python` を選んで Export し、ZIP を新しいフォルダに展開して `uv run spectra_*.py`。PNG・PDF・SVG ができ、警告が出ない。同じ状態の PNG の書き出しと並べ、軸の範囲・目盛り・線の色・凡例の位置・下付き・基準の破線がそろっているかを見る
- **見た目を確かめる。** PNG を開き、軸の範囲が画面と同じか、文字の切れ、凡例とスペクトルの重なりを見る
- **軸の名前を変えてから書き出す。** Axis Labels で名前を変えたあとも、軸の範囲が画面と同じ（以前は −1〜6 に戻った）
- **表示が無いときは押せない。** 凡例のチェックをすべて外す（[凡例とグループ](./legend-groups.md)）と、`state` の `toolbar` で `Export figure - no visible spectra` が `disabled: true`
- **証拠。** `state --out $E/export/NN-<段>.json`・`screenshot`、保存されたファイルそのもの

## Gotchas

- `--download-dir` を付けずに Export を押すと、Electron の保存ダイアログ（OS のもの）が開くことがあり、CDP から閉じられない。必ず付ける
- 名前が長いと凡例が図の中に入らず、枠の上に出て図が縮む。短い名前に変えてから書き出す
- ファイル名の時刻は UTC（`toISOString` から作っている）。日本時間の 0 時台に撮ると日付が前日になる。ファイル名の時刻で回を見分けない
- 書き出しは画面外に SVG のプロットを作り直してから保存する。`click` の出力の `download.state` を待ってから `state` を撮る
- 配布版は CSP が dev と違う。書き出しを変えたら `pnpm run electron:build:win` の `win-unpacked` でも 1 回保存する
- Electron の版によっては `Browser.setDownloadBehavior` が効かないことがある。保存ダイアログが出たら `stop` し、この入口は前提不足（ダウンロードの横取りが効かない）として報告する
