# 参照スペクトル

ツールバーの Reference spectra で、アプリに残した参照スペクトルの一覧を左パネルに出す。表示中のスペクトルを Save as reference で残すと、次の起動からはファイルを開かずに、名前を押すだけで今のグループに重ねられる。データの種類（Data Type）ごとに分かれ、読み込んだままの値が残る。保存先は userData の下の IndexedDB で、外へは送らない。

## Sub-features

- `ref-save` — 欄で選んだスペクトルを、今の名前で残す
- `ref-add` — 一覧の名前を押すと、今のグループに足す
- `ref-persist` — アプリを終了して起動し直しても残る
- `ref-delete` — 確認のダイアログのあとで消す。元のファイルと、プロットに出ている分は残る

## How to get to it (user POV)

- ツールバーの Reference spectra ボタン（表示中は `Hide reference spectra`）。Data Type を選ぶまでは押せない

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 1 本以上を読んだ状態

- **残す。** `node $V click 'button[title="Reference spectra"]'` → `node $V click '.reference-row button' --text 'Save as reference'`。`.reference-name` に名前が出る
- **起動し直す。** `node $V eval 'void window.electronAPI.quitApp()'` で終了し、9222 番が空いてから、同じ `runs/<runId>/userdata` を `--user-data-dir` に渡して Electron だけを起動する（`launch` と同じ `VITE_PORT` と Chromium の引数を付ける）。別のファイルを 1 本読み、欄を出すと、残した名前がある
- **重ねる。** `node $V click .reference-name`。`plot.traces` に、残したときと同じ点数・y の範囲のトレースが増える
- **消す。** `node $V click 'button[title="Delete reference"]'` → `node $V click '.dialog-box .danger-btn'`。一覧から消え、`plot.traces` は変わらない
- **証拠。** 各段で `state --out $E/references/NN-<段>.json` と `screenshot $E/references/NN-<段>.png`

## Gotchas

- `stop` は userData ごと消すので、起動し直しの確認は `stop` の前に行う
- 自分で起動し直した Electron は `stop` の対象外。最後に 9222 番の持ち主の PID を見て、`--user-data-dir` が自分の run のものと確かめてから止める
- jsdom には IndexedDB が無い。単体テストは保存の部分を差し替えているので、保存そのものはここで確かめる
