---
name: verify-file-loading
description: 開いたファイルが黙って消えないこと（全ファイルが 1 回ずつプロットに出るか、エラー通知に名前が出ること）を、本物の App を動かして決めた範囲の全通りの順番で確かめる手順。src/App.jsx の parseAndAddFiles・classifyAndAddFiles・確認ダイアログ・単位ダイアログ・通知や、src/lib/fileLoaders.js の loadFile を変えたときに使う。見た目の確認は verify-viewer、パーサの数値の確認は単体テストで行う。
---

# verify-file-loading

確かめる性質: **読み込みがすべて終わり、ダイアログにもすべて答えたとき、開いたファイルはどれも、プロットに 1 回だけ出ているか、エラー通知に名前が出ている。**

破れたときの害: 測定ファイルが 1 本、何の知らせもなく図から抜ける。本数を数えないと気づけない。

読み込みは非同期で、途中に単位ダイアログと換算の確認ダイアログが入り、その間にも次のファイルを開ける。単体テストは決まった順番しか通らないので、ここでは順番を全通り試す。

## 走らせる

リポジトリの根で打つ。要るのは `pnpm install` 済みの `node_modules` だけ（vitest は `pnpm-lock.yaml` の版）。

```bash
node .claude/skills/verify-file-loading/run.mjs
```

約 1 分（ほかの作業で PC が混んでいると 1 分半ほど）。並列数は CPU の半分（最大 10）で、`VFL_SHARDS` で変えられる。直している途中は `VFL_MAX_FILES=2` を付けると 10 秒ほどで終わるが、最後は付けずに走らせる。

| 終了コード | 意味 |
|---|---|
| 0 | 性質が成り立つ。または `known-findings.json` に記録した不具合だけが出た |
| 1 | `NEW FAILURE`（新しい不具合）か `NO LONGER FAILS`（記録した不具合が出なくなった）がある |
| 2 | 検査が最後まで走らなかった。アプリの良し悪しは何も言えない |

原因ごとに、いちばん短い手順が出る。ファイル名の先頭の 1 字が種類を表す: `W` = Wavenumber ヘッダーの CSV、`N` = ふつうの CSV、`D` = DPT、`B` = 読めない（空の）CSV。`reflectance` と `auto` は起動時に選ぶ Data Type。全件は `tmp/verify-file-loading/shard-*.json` にある。

## 使うかどうか

次を変えたら走らせる。

- `src/App.jsx`: `classifyAndAddFiles`、`parseAndAddFiles`（中の `commit` を含む）、`handleInitialPreset`、`onDrop`、`BulkUnitDialog` の `onApply`、`ConfirmDialog` の `onConfirm` / `onCancel`、state の `confirmState`・`unitQueryFiles`・`unitSelections`・`immediateReflectanceFiles`・`notice`・`entries`
- `src/components/dialogs.jsx`: `BulkUnitDialog`、`ConfirmDialog`、`NoticeBanner`
- `src/lib/fileLoaders.js`: `loadFile`、`loadTextFile`（CSV と DPT の道）
- `src/hooks/useEntryField.js`

最後に照合したコミット: `bad9589`。それ以降に対象が変わったかは次で見る。

```bash
git diff --stat bad9589..HEAD -- src/App.jsx src/components/dialogs.jsx src/lib/fileLoaders.js src/hooks/useEntryField.js
```

差分があれば、下の「仕組み」と「範囲」が今のコードに合うかを読んで確かめ、走らせる。合っていると確かめたときだけ、上のコミットを進める。

## 仕組み

`explore.check.jsx` が `src/App.jsx` の `<App />` をそのまま jsdom に描画して操作する。手書きのモデルは無い。差し替えるのは 2 つだけ。

- `loadFile` は本物を呼び、結果を App に渡す時機だけを検査側が決める（読み込みの終わる順を全通り作るため）。同じ中身と設定の結果は使い回す
- Plotly は `src/__tests__/setup.js` のモックで、描画に渡された `data` を「プロットに出ているもの」とみなす

各時点でできる操作は、次のファイルの組をドロップする、読み込みが 1 つ終わる、単位ダイアログの Apply、確認ダイアログの Convert / Keep as-is。これを深さ優先で全部試す。

エラー通知は、走っている読み込みが無いときに出ていた分だけを「伝えた」と数える。ほかの読み込みの途中で出てすぐ置き換わった通知は、読む時間が無いので数えない。

同じ状態に着いた枝は 1 回だけ先へ進める（`stateKey`）。色と、換算したかどうか（x の値）は区別しない。まとめずに試すときは `VFL_FULL=1` を付ける。`stateKey` を変えたら、`VFL_MAX_FILES=2` で両方を走らせ、見つかる不具合が同じかを確かめる（`VFL_FULL=1` を 3 ファイルで走らせると何分もかかる）。

## 範囲

- 確かめた範囲: Data Type は `reflectance` と `auto`、ファイルは合計 3 つまで、開く操作は 2 回まで、種類は上の 4 つの全組み合わせ（`auto` では `D` と `N` が同じ道を通るので `D` を省く）
- 含まないもの: OPUS・RELAB（`.tab` と `.xml`）・`.asc`・温度ログ、XRD と Temperature の Data Type、OS の関連付けから開く道（`pendingOpenFiles` と `electron/openFileQueue.cjs`）、読み込み中の Unload・グループ操作、通知の 8 秒の自動消去、x・y の値の正しさ、本物の Electron と Plotly の動き

## 失敗を読む

1. 出た手順を `src/App.jsx` で追う。各行は 1 つの操作で、そのたびに React の更新と Promise が落ち着くまで待っている
2. 追って同じ結果になるなら、アプリの不具合。検査や性質を緩めて通さない。直すか、直さないなら本人に報告する
3. 手順の操作が画面でできないもの、または通知やプロットの読み取りが今の画面と合わないなら、検査の間違い。ボタンの文字（`Apply`）、ダイアログの題（`Select Wavelength Unit`）、クラス名（`.confirm-dialog`・`.notice-error`）、Data Type の名前を変えると、ここがずれる

`unexplained` は、`run.mjs` の `causeOf` がどの既知の原因にも当てられなかったもの。

## 記録してある不具合

`known-findings.json` に 3 件ある（2026-12-23 に見つけ、まだ直していない）。どれも後から来たものが前のものを置き換え、前のファイルが消える。

- `convert-dialog-replaced`: Wavenumber ヘッダーの CSV を 2 つ開くと、確認ダイアログが 2 つ目の分で置き換わり、1 つ目が消える。`parseAndAddFiles` の `setConfirmState`
- `unit-dialog-replaced`: 単位ダイアログが出ている間に別の CSV を開くと、先に開いた分が読まれない。`classifyAndAddFiles` の `setUnitQueryFiles`・`setImmediateReflectanceFiles`
- `error-notice-replaced`: 読めないファイルが 2 つあると、通知に残るのは後の 1 つだけになる。`parseAndAddFiles` の `setNotice`

直したら `NO LONGER FAILS` が出るので、`known-findings.json` とこの節から消す。新しい不具合をここに足すのは、直さないと本人が決めたときだけ。

## 意図して動きを変えたとき

- ダイアログや操作を増やしたら、`explore.check.jsx` の `actions` に足す。足さないと、答えの無いダイアログが残ったまま「ファイルが消えた」と出る
- 形式を増やしたら `KINDS` に足す（読み込みの道が違うものだけ）
- 直したあと、対象のコードを 1 か所わざと壊して `NEW FAILURE` が出るのを確かめ、壊した所を戻す。例: `onDismiss: () => commit(false)` を消すと、`W1.csv` 1 つを開いて Keep as-is を押すだけの手順が出る
