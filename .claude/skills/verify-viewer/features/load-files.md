# ファイルの読み込み

起動すると Data Type（Reflectance Spectra・XRD Pattern・Temperature Profile・Auto）を選ぶダイアログが出る。選ぶとファイル選択が開き、選んだファイルが凡例とプロットに並ぶ。Reflectance Spectra では CSV・TXT など単位が決まらないファイルについて nm か µm かを聞き、nm なら µm に換算して描く。DPT・OPUS・TAB は聞かずに読む。

## Sub-features

- `load-preset` — Data Type を選ぶと軸の題が決まる（Reflectance Spectra なら `Wavelength (μm)` / `Reflectance`）
- `load-chooser` — Data Type を選んだ直後に開くファイル選択から読む
- `load-unit` — 単位ダイアログで nm を選んだファイルは x が 1/1000 になる。µm はそのまま
- `load-immediate` — DPT（と OPUS・TAB）は単位ダイアログに出ない
- `load-add` — 読み込んだあと、ツールバーの Add Files から追加する
- `load-argv` — 起動引数（「プログラムから開く」・関連付け）で渡したファイルを、Data Type を選んだあとに読む

## How to get to it (user POV)

- 起動直後の Data Type ダイアログで種類を選ぶ → 開いたファイル選択でファイルを選ぶ
- ツールバーの Add Files ボタン（Data Type を選ぶ前は disabled）
- エクスプローラーの「プログラムから開く」・関連付けたファイルのダブルクリック（起動引数）
- ウィンドウへのドラッグ＆ドロップ（このハーネスでは通せない。Gotchas）

## Driving it with viewer.mjs

Preconditions:

- `doctor` が `healthy: true`、`page.dialog` が `["Data Type"]`
- 凡例が空（起動直後）

- **Data Type の画面を残す。** `node $V state --out $E/load-files/01-data-type.json` と `node $V screenshot $E/load-files/01-data-type.png`。`dialogs[0].title` が `Data Type`、`toolbar` の `Add Files` は title が `Add Files — select a data type first` で disabled
- **種類を選んでファイルを渡す。** `node $V click .datatype-icon-btn --text "Reflectance Spectra" --file .claude/skills/verify-viewer/fixtures/verify-a.csv --file .claude/skills/verify-viewer/fixtures/verify-b-nm.csv --file .claude/skills/verify-viewer/fixtures/verify-c.dpt`。出力の `files` に 3 つの絶対パス
- **単位ダイアログ。** `node $V wait "document.querySelector('.unit-dialog')"` のあと `state --out .../02-unit-dialog.json`・`screenshot .../02-unit-dialog.png`。題が `Select Wavelength Unit`、本文に `verify-a.csv` と `verify-b-nm.csv` だけが並び、`verify-c.dpt` は無い（`load-immediate`）
- **nm を選んで Apply。** `node $V click 'input[name="unit-1"]' --nth 0`（2 行目＝`verify-b-nm.csv` の `nm`）と `node $V click '.unit-dialog button' --text Apply`
- **読み込み後。** `node $V wait "document.querySelector('.js-plotly-plot')?.data?.length === 3"` のあと `state --out .../03-loaded.json`・`screenshot .../03-loaded.png`。`dialogs` が空、凡例が `verify-a.csv`・`verify-b-nm.csv`・`verify-c.dpt`（すべて checked）、`plot.xTitle` が `Wavelength (μm)`、`plot.yTitle` が `Reflectance`。`verify-b-nm.csv` の `x0` が `0.5`・`xN` が `2.5`（nm から換算済み）、`verify-a.csv` は `0.5`〜`2.5` のまま、`verify-c.dpt` は `0.6`〜`2.4` で 10 点
- **追加読み込み（`load-add`）。** 上の続きで `node $V click 'button[title="Add Files"]' --file .claude/skills/verify-viewer/fixtures/verify-a.csv`。単位ダイアログが出るので µm のまま `node $V click '.unit-dialog button' --text Apply`。`wait "document.querySelector('.js-plotly-plot')?.data?.length === 4"` で `plot.traces` が 4 本になり、同じ名前の 2 本は凡例で 1 つの親の行（`▶` と `verify-a.csv (2)`）にまとまる
- **起動引数（`load-argv`）。** `stop` してから `node $V launch -- .claude/skills/verify-viewer/fixtures/verify-c.dpt`。Data Type ダイアログで `node $V click .datatype-icon-btn --text "Reflectance Spectra"`（`--file` なし。渡された分を読むのでファイル選択は開かない）。`wait "document.querySelector('.js-plotly-plot')?.data?.length === 1"` で `verify-c.dpt` が 1 本出る

## Gotchas

- Data Type ボタンと Add Files ボタンは、押すと OS のファイル選択を開く。`--file` を付けずに押すとネイティブのダイアログが開いて操作が止まる（`stop` で落とす）。例外は `load-argv` で、起動引数のファイルが待っているときは開かない
- 単位ダイアログの行は `input[name="unit-<i>"]` で、`i` はダイアログに並んだ順（DPT など聞かないファイルは数えない）。各行の `--nth 0` が nm、`--nth 1` が µm
- 凡例の行を `--nth` で指すときは、先に `state` の `legend` で今の並びを見る（読み込みの順や並べ替えで変わる）
- ドラッグ＆ドロップの入口は、`viewer.mjs` にファイルを落とす操作が無いので通せない（CDP の `Input.dispatchDragEvent` で足せる見込みはあるが未検証）。通したことにしない
- OPUS バイナリ（`.0` など）の見本はコミットしていない。本人の `.playwright-mcp/fixtures/*.0` が無ければ、OPUS の読み込みは前提不足として報告する
