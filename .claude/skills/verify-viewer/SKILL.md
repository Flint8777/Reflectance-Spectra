---
name: verify-viewer
description: Reflectance Spectra Viewer（Electron デスクトップアプリ）を検証用に起動し、CDP で実際の画面を操作して動作の証拠（スクリーンショット・プロットの状態 JSON・書き出したファイル）を残す手順。変更が実アプリで動くかを確かめるとき、ファイル読み込み・規格化・スタック・図の書き出し・凡例の操作を手で通すとき、「実機で確認して」「スクショを撮って」と言われたときに使う。単体テストだけで済む確認には使わない。
---

# verify-viewer

Reflectance Spectra Viewer を dev 構成（Vite + Electron）で 1 つ起動し、`scripts/viewer.mjs` から CDP（Chrome DevTools Protocol）で操作する。操作は実際のマウスイベント（`Input.dispatchMouseEvent`）で行い、ファイル選択は OS のダイアログを CDP で横取りしてファイルを渡す。ユーザーと同じ経路を通る。

機能ごとの操作手順は [features/README.md](features/README.md) から引く。

コマンドはすべてリポジトリの根（`C:\Git-Projects\Reflectance-Spectra`）で打つ。以下 `V=.claude/skills/verify-viewer/scripts/viewer.mjs` とする。PowerShell なら `$V = '.claude/skills/verify-viewer/scripts/viewer.mjs'`。

## 前提

- `pnpm install` 済み（`node_modules/vite` と `node_modules/electron` を直接使う）。Node 22（`fetch`・`WebSocket` が標準で要る）
- **同時に動かせるのは 1 つだけ**。`electron/main.cjs` が dev 起動のとき CDP を 9222 番に固定で開くため。9222 番を別のプロセス（本人の `pnpm run dev` など）が使っていれば `launch` は止まる。そのインスタンスは本人のものなので操作しない・落とさない。本人に閉じてもらうか待つ
- Vite は 5199 番（`--port` で変更可）。本人の dev（5173 番）とは別

## Launch

```bash
node $V launch                       # 空の状態で起動
node $V launch --port 5200           # 5199 が埋まっているとき
node $V launch -- path/to/a.csv ...  # 起動引数でファイルを渡す（「プログラムから開く」と同じ経路）
```

やること:

1. `tmp/verify-viewer/runs/<runId>/` を作り、`node_modules/vite/bin/vite.js --port 5199 --strictPort` を起動して `http://localhost:5199/` が 200 を返すまで待つ
2. Electron を `VITE_PORT=5199`・`--user-data-dir=tmp/verify-viewer/runs/<runId>/userdata` で起動する（userData を本人のインストール版 `%APPDATA%\reflectance-spectra-viewer` と分ける）
3. CDP の `/json/list` に `http://localhost:5199/` のページが出て、`.toolbar` が描画されるまで待つ

準備ができると `{"ready": true, "runId", "evidenceDir", "vitePid", "electronPid", ...}` を出して終わる（プロセスは切り離して動き続ける）。起動直後は「Data Type」ダイアログが出ている状態。60 秒で準備できなければ `runs/<runId>/vite.log`・`electron.log` を見てから `stop` する。

**`launch` の出力はパイプ（`| grep`）やコマンド置換（`$(...)`）で受けない。** Windows では切り離した Vite・Electron がパイプの書き口を受け継ぐので、読む側が EOF を待ち続けて止まる。そのまま打つか、ファイルへのリダイレクト（`> file`）にする。値が要るときは下の `current.json` を読む。

起動中の情報は `tmp/verify-viewer/current.json` にある。ほかのサブコマンドはこれを読んで同じインスタンスを操作する。

## Doctor

何かおかしいと思ったら最初に打つ。読むだけで何も変えない。

```bash
node $V doctor
```

`healthy: true` の条件: Vite と Electron の PID が生きている、Vite がこのアプリの `index.html` を返す、9222 番の持ち主が launch で起動した Electron の PID、ページに `window.electronAPI`（preload が効いた Electron の印）と `.toolbar` がある。ほかに Electron の版、`page.dialog`（今出ているダイアログの題）、launch 時と今の `git HEAD` を出す。`healthy: false` なら操作せず、`stop` → `launch` で立て直す。

## Drive

| コマンド | 働き |
|---|---|
| `click <css> [--text T] [--nth N] [--button right] [--count 2] [--dx px] [--dy px] [--force]` | 要素を探して中央へスクロールし、マウスで押す。`--text` は表示文字か `title` の部分一致。候補が 2 つ以上で `--nth` が無ければ候補を出して止まる（exit 2）。disabled なら止まる（exit 3。`--force` で押す）。押す直前にその座標の一番上の要素が狙いの要素かを確かめ、覆われていれば止まる（exit 5） |
| `click ... --file F [--file F2 ...]` | クリックで開くファイル選択を横取りし、F を選んだことにする（Data Type ボタン・Add Files ボタン） |
| `click ... --download-dir D` | クリックで始まるダウンロードを D に保存させ、完了を待って保存先を出す（Export） |
| `type <css> <text> [--text T] [--nth N] [--enter]` | 入力欄を 3 回クリックで全選択→消去→入力。`--enter` で Enter |
| `key <Escape\|Enter\|Tab\|...>` | キーを 1 回押す |
| `hover <css> [--dx px] [--dy px]` | マウスを乗せる（座標表示の確認） |
| `wait <js 式> [--timeout ms]` | 式が真になるまで待つ（既定 10 秒。DOM 要素が返れば真）。来なければ exit 4 |
| `state [--out file.json]` | 画面の状態を JSON で出す: ダイアログ（題と本文）、通知バナー、ツールバーのボタン（title と disabled）、グループ、凡例の行（名前・チェック）、座標表示、プロット（軸の題・範囲・各トレースの名前／表示／点数／x の両端／y の最小最大／色） |
| `screenshot <file.png>` | ページの表示部分を PNG で撮る |
| `eval <js 式>` | 任意の式を評価して JSON で出す（調べる用。操作には使わない） |

手がかりは画面の文字と `title`（アイコンだけのボタンは `title` が名前）。よく使うもの:

- Data Type: `.datatype-icon-btn --text "Reflectance Spectra"`（ほか `XRD Pattern`・`Temperature Profile`・`Auto`）
- ツールバー: `button[title="Add Files"]`・`button[title="Unload All"]`・`button[title="Normalize spectra"]`・`button[title="Stack display"]`・`button[title="Export figure (SVG / PNG)"]`・`button[title="Axis Labels"]`・`button[title="Reset Zoom"]`。title は状態で変わる（例: 規格化中は `Active: Max (in view)`）ので、`state` の `toolbar` で今の title を見てから押す
- ダイアログ: `.dialog-box h3` が題、`.dialog-box .apply-btn`・`.cancel-btn`・`.danger-btn`
- 凡例: `.legend-scroll .legend-item`、その中の `input[type=checkbox]`・`.unload-btn`・`.color-box`
- 通知: `.notice-message`・`.notice-action`（Undo）

## Evidence

置き場は `tmp/verify-viewer/evidence/<runId>/<feature-id>/`（`launch` と `doctor` が `evidenceDir` を出す。`tmp/` は git 管理外）。`stop` してもここは消えない。`stop` は Vite と Electron のログもここへ写す。

証拠の決まり:

- ユーザーの経路を通す。クリック・ファイル選択・キー入力で操作し、`eval` で React の state や Plotly を直接いじらない。`eval` は読むだけに使う
- 操作の前と後の両方を残す。1 段ごとに `state --out NN-<段>.json` と `screenshot NN-<段>.png` を対にして撮る（例: `01-data-type`・`02-unit-dialog`・`03-loaded`）
- 見た目だけでなく結果も確かめる。プロットの値は `state` の `plot.traces`、書き出しは保存されたファイル（存在・大きさ・中身にトレース名があるか）
- モックは使わない。更新確認（`Check for updates`）は dev 起動では main プロセスが常に「更新なし」を返す作りなので、実際の更新の流れはここでは確かめられない（`release-testing` skill の目視項目）
- 報告には機能 ID・通した入口・証拠のパスを書く。通せなかった入口は、試したコマンドと足りなかった前提を書き、別の入口で通したことにしない

## Cleanup

```bash
node $V stop
```

`current.json` に記録した Vite と Electron の PID だけを木ごと落とす（Windows は `taskkill /PID <pid> /T /F`）。プロセス名で落とさない（本人の Electron まで落ちる）。ログを証拠のフォルダへ写してから `runs/<runId>/`（userData を含む）を消す。出力の `electronAlive`・`viteAlive` が false、`cdpPortOwner` が null なら片付いている。証拠（`evidence/<runId>/`）は残る。失敗した回のあとも必ず `stop` する。

古い証拠が要らなくなったら `tmp/verify-viewer/evidence/<runId>/` を消す（本人に確かめてから）。

## Helpers

- `scripts/viewer.mjs` — 上のサブコマンドすべて。`node $V` で引数なしに打つとサブコマンドの一覧を出す
- `fixtures/` — 合成の小さな入力（実測データではない）
  - `verify-a.csv` — ヘッダーあり、波長 µm（0.5–2.5、9 点、反射率 0.10–0.70）
  - `verify-b-nm.csv` — ヘッダーあり、波長 nm（500–2500、9 点、反射率 0.20–0.65）。単位ダイアログで nm を選ぶと 0.5–2.5 µm になる
  - `verify-c.dpt` — OPUS の DPT 形式（ヘッダーなし、0.6–2.4 µm、10 点、0.15–0.45）。単位ダイアログに出ない
  - OPUS バイナリの見本はコミットしていない。本人の手元の `.playwright-mcp/fixtures/*.0`（git 管理外）があれば使う

## 落とし穴

- Git Bash から `eval`・`wait` に `/` で始まる正規表現を渡すと、MSYS がパスと思って書き換える（「The filename, directory name, or volume label syntax is incorrect.」）。`MSYS_NO_PATHCONV=1 node $V eval ...` とするか PowerShell で打つ
- Data Type ボタンや Add Files ボタンを `--file` なしで押すと、OS のファイル選択ダイアログが開いて CDP から閉じられない。開いてしまったら `stop` で落として launch し直す
- dev 起動では DevTools がウィンドウに付いて開くので、ページの幅は本人の画面より狭い（1250 px 前後、横スクロールバーが出る）。レイアウトの見た目を判断する材料にしない
- `electron/main.cjs`・`electron/preload.cjs` を変えたら HMR は効かない。`stop` → `launch` し直す（`src/` の変更は Vite の HMR で反映される）
- 規格化の選択肢は `--text "Max"` だと `Min-Max normalize` にも当たる。`--text "Normalize by max"` のように長めに書く
