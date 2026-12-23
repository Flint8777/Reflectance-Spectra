# 凡例とグループ

左の凡例パネルで、スペクトルごとに表示を切り替え、viewer から外す（Unload。ローカルのファイルは消さない）。外した直後はバナーの Undo で戻せる。Unload All は確認ダイアログを出してから全部外す。上のグループ（1・2・+）でスペクトルのまとまりを作り、グループごとに表示を切り替える。グループの右クリックで名前の変更とグループを閉じるメニューが出る。

## Sub-features

- `legend-visibility` — 行のチェックボックスで表示／非表示
- `legend-unload` — 行の × でその 1 本を外し、`Unloaded "<名前>" (1 traces)` のバナーを出す
- `legend-undo` — バナーの `Undo` で外した行を戻す（8 秒以内）
- `legend-unload-all` — ツールバーの Unload All → 確認ダイアログ `Unload all spectra?` → `Unload`
- `legend-color` — 色の箱をクリックすると次の色になる（ダブルクリックは OS の色選択。Gotchas）
- `legend-group-switch` — 別のグループをクリックで、そのグループを開き、新しく読むファイルの追加先にする（チェックは変わらない）
- `legend-group-toggle` — 開いているグループをもう一度クリックで全部隠し、次のクリックで隠す前の選び方に戻す
- `legend-group-menu` — グループを右クリックで `Group Menu`（名前の欄・`Rename`・`Close Group`）
- `legend-rename` — 名前をダブルクリックで書き換え、Enter で確定（Escape で取り消し、空で元の名前）

## How to get to it (user POV)

- 凡例の行: チェックボックス、赤い ×（title `Unload`）、色の箱（title `Click: next color · Double-click: custom color`）
- 通知バナーの `Undo`
- ツールバーの Unload All（title `Unload All`）
- 凡例パネル上部のグループのボタン（左クリック・右クリック）、`+`（title `Add new group`）

## Driving it with viewer.mjs

Preconditions:

- [ファイルの読み込み](./load-files.md) の手順で 3 本を読んだ状態
- 通知バナーが出ていない（`state` の `notice` が null。出ていれば `wait "!document.querySelector('.notice-message')" --timeout 15000`）

- **非表示にする。** `node $V click '.legend-scroll .legend-item input[type=checkbox]' --nth 0`。`state` の `legend[0].checked` が false、`plot.traces` の同じ名前の `visible` が `false`
- **1 本外す。** `node $V state` で `legend` の並びを見てから `node $V click '.legend-scroll .legend-item .unload-btn' --nth 1`。`notice` が `Unloaded "<その行の名前>" (1 traces)`、`noticeAction` が `Undo`、凡例が 2 行
- **戻す。** 8 秒以内に `node $V click .notice-action --text Undo`。凡例が 3 行に戻る
- **全部外す。** `node $V click 'button[title="Unload All"]'`。`dialogs[0].title` が `Unload all spectra?`。`node $V click '.dialog-box .danger-btn' --text Unload` で凡例が空、`plot.traces` が 0 本
- **グループを往復する。** 1 本のチェックを外してから `node $V click .group-item --nth 1` → `node $V click .group-item --nth 0`。`legend` の `checked` が往復の前と同じ
- **グループを隠して戻す。** 続けて `node $V click .group-item --nth 0` で全部の `checked` が false、もう一度で往復の前と同じに戻る
- **グループのメニュー。** `node $V click .group-item --text 2 --button right`。`node $V eval "document.querySelector('.context-menu')?.innerText"` に `Group Menu`・`Rename`・`Close Group`。`node $V type '.group-rename input' Olivine --enter` でタブの文字が `Olivine` になり、メニューが閉じる
- **名前を変える。** `node $V click '.legend-scroll .filename' --nth 0 --count 2` → `node $V type .filename-input Olivine --enter`。`legend[0].text` と `plot.traces` の名前が `Olivine`
- **証拠。** 各段で `state --out $E/legend-groups/NN-<段>.json` と `screenshot $E/legend-groups/NN-<段>.png`

## Gotchas

- 通知バナーは 8 秒で消え、消えると凡例が 1 行ぶん上にずれる。`click` は押す直前にその座標の要素を確かめ、ずれていれば測り直す（それでも合わなければ exit 5）。Undo を確かめるときは、外してから 8 秒以内に押す
- `.group-item --text 2` は、グループ名に「2」を含むほかのグループ（`12` など）にも当たる。グループを増やしたら `--nth` で指す
- 色の箱のダブルクリックは OS の色選択を開き、CDP から閉じられない。押さない（目視の項目。`release-testing` skill）
- 凡例の行のドラッグ（並べ替え・グループへの移動）は HTML5 のドラッグで、このハーネスのマウス操作では起きない。通したことにしない
- Close Group と Unload All は確認ダイアログを出す。Cancel（`.cancel-btn`）で何も変わらないことも確かめられる
