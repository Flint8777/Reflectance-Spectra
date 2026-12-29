# Reflectance Spectra Viewer

反射スペクトル・XRDパターン・温度プロファイルなど、2列形式の科学データを表示するデスクトップアプリケーション。

## 特徴

- WebGLによる高速描画（Plotly.js）
- CSV / DPT / RELAB TAB / ASC / TXT / **Bruker OPUS バイナリ** 形式に対応
- OPUS の 3D Series（時系列・多点測定）を自動展開、複数 spectrum を含むファイルは凡例で階層表示
- 複数ファイル同時表示・グループ管理（カラーサイクルはグループ別）
- ドラッグ＆ドロップでファイル読み込み・凡例間の並び替え
- スペクトル規格化（最大値 / Min-Max / 指定波長、表示範囲 or 全範囲基準）
- スタック表示（形状保持 + 可変ギャップのスライダー）
- 指定した波長の値と、2 波長の比の表（表計算へコピー可）
- 2 本の比・差、複数本の平均と標準偏差
- 吸収帯の深さと位置（連続体は両肩を結ぶ直線）
- 参照スペクトルをアプリに残し、次の起動でもすぐ重ねる
- Y オートフィット、片側指定可能な表示範囲入力
- 単位付き座標読出し、カラーサイクル / カラーピッカー切替
- 図の書き出し（SVG ベクター / PNG 2x・4x）— L 字の軸・グリッド無し・副目盛り付き、凡例はスペクトルに重ならない位置へ自動配置
- Wavenumber ヘッダー検出時に Wavelength への変換を提案
- Undo 可能な Unload（個別トレース・ファイル単位 一括）
- Windows / macOS 対応

## ダウンロード

[Releases](https://github.com/Flint8777/Reflectance-Spectra/releases) から最新版をダウンロードしてください。

### Windows

**インストーラ版（推奨）**

`Reflectance-Spectra-Viewer-vX.Y.Z_win_setup.exe` を実行するとインストールされ、スタートメニューとデスクトップにショートカットが作られます。管理者権限は不要で、ユーザー領域に入ります。アンインストールは「設定 > アプリ」から。

以降はアプリ内の更新ボタンから自動更新されます（新しいインストーラを裏で取得して差し替え、再起動）。署名していないため、初回実行時に SmartScreen の警告が出ます（「詳細情報」→「実行」）。

**portable 版**

`Reflectance-Spectra-Viewer-vX.Y.Z_win.zip` を解凍して `Reflectance Spectra Viewer.exe` を実行。インストールせずに使いたい場合はこちら。更新ボタンを押すとインストーラ版への移行を案内します（移行すると portable のコピーは削除されます。タスクバーにピン留めしていた場合は貼り直してください）。

### macOS

`Reflectance.Spectra.Viewer-X.Y.Z_mac.dmg` を開き、`Reflectance Spectra Viewer.app` を Applications フォルダにドラッグします。Apple Silicon / Intel 共通（Universal Binary）なので、Mac の種類を選ぶ必要はありません。旧版が入っていれば「置き換える」で上書きされます。

新しい版が出ると起動から数秒でツールバーの更新ボタンに赤い点が付きます。ダイアログの **Download DMG** で `~/Downloads` に落として Finder で開くところまで進むので、あとは Applications にドラッグして置き換え、起動し直してください（署名していないため、Windows のような自動差し替えはできません）。

**初回起動時の注意**（「開発元が未確認」の警告が出る場合）

- macOS 14 以前: アプリを右クリック → "開く" → 警告ダイアログで再度 "開く"
- macOS 15 以降: ダブルクリックして一度ブロックされたあと、システム設定 → "プライバシーとセキュリティ" → 下部の "このまま開く"

2回目以降は通常のダブルクリックで起動できます。

## 使い方

### 起動フロー

1. アプリを起動するとデータタイプ選択ダイアログが表示される
2. データに合ったプリセットを選択（下表参照）
3. ファイルを読み込む（ボタンまたはドラッグ＆ドロップ）

| プリセット | 軸設定 | 対応フォーマット |
|-----------|--------|----------------|
| Reflectance Spectra | Wavelength (μm) / Reflectance | CSV, DPT, TAB+XML, OPUS バイナリ |
| XRD Pattern | 2θ (°) / Intensity | CSV, ASC |
| Temperature Profile | Time (s) / Temperature (°C) | TXT (InfraWin) |
| Auto | ファイル内容から自動判定 | すべて |

### 操作方法

| 操作 | 方法 |
|------|------|
| ファイル追加 | ツールバーの **Add Files** ボタン、またはウィンドウへドラッグ＆ドロップ |
| ファイルから開く | `.dpt` と OPUS の数字拡張子（`.0`〜`.9`）はダブルクリックで開ける（インストーラ版のみ）。起動済みなら同じウィンドウに追加される |
| Unload（個別） | 左パネルの × ボタン（直後に **Undo** トーストで復元可） |
| Unload All | ツールバーの **Unload All** ボタン（確認ダイアログあり） |
| 表示/非表示 | 左パネルのチェックボックス |
| 色変更 | シングルクリックでカラーサイクル次色、ダブルクリックでカラーピッカー |
| ズーム | グラフ上をドラッグで矩形選択 / マウスホイール |
| Reset Zoom | ダブルクリック または **Reset Zoom** ボタン |
| Y オートフィット | **Auto-fit Y** ボタン（現在の X 範囲内の min/max に Y を合わせる） |
| 表示範囲指定 | ツールバーの X/Y min・max 入力欄に数値を入れて Enter（片方だけ入力も可） |
| 軸ラベル変更 | ツールバーの **Axis Labels** ボタン |
| 図の書き出し | ツールバーの **Export figure** ボタン → SVG（ベクター）または PNG（2x / 4x）。凡例は書き出す図にだけ入り、左パネルと同じ順で、重ならない位置に自動で置かれる |
| 規格化 | ツールバーの **Normalize spectra** ボタン（wavelength / max / Min-Max） |
| スタック表示 | ツールバーの **Stack display** ボタン（もう一度押すと解除）。間隔は左パネルのスライダーで調整。上下の順は凡例と同じで、高さは表示範囲の最小・最大でそろえる。スタック中の拡大は横方向だけ |
| 波長の値と比 | ツールバーの **Values at wavelengths** ボタン。列は `0.55, 2.45/1.60` のように書く。値は x ± 指定した幅の平均で、規格化・スタックをする前のデータから計算する。右端はカーソル位置の値 |
| 吸収帯の深さと位置 | 同じ表の **Bands** 欄に、両肩を `2.60-3.80` のように書く。両肩（x ± 指定した幅の平均）を直線で結んだ連続体で割り、深さ（1 − R / 連続体）・その位置（Center）・割る前の最小の位置（Minimum）を並べる。`0.50-0.60-0.85` と書くと 0.60 での深さになる。使った連続体はプロットに破線で出る。平均の幅（**Mean over ±**、反射スペクトルの既定は 0.001 µm）が帯の幅に近いと、深さは浅く出る |
| 比・差・平均 | ツールバーの **Calculate from spectra** ボタンで左パネルに欄を出す。**A / B**・**A − B** の結果は Ratio・Difference グループに入る（A に *All other visible spectra* を選ぶと、まとめて計算）。**Mean ± SD** は表示中の平均と ±1 SD（n − 1）の線を足す。規格化・スタックをする前のデータから計算し、刻みが違えば直線で補う |
| 参照スペクトル | ツールバーの **Reference spectra** ボタンで左パネルに一覧を出す。**Save as reference** で残し、名前を押すと今のグループに重なる。データの種類ごとに、この PC の中だけに保存される |
| 名前の変更 | 左パネルの名前をダブルクリック（空にすると元の名前に戻る）。書き出す図の凡例にも使われる |
| 凡例ソート | 左パネルのソートボタン（ファイル名 / 拡張子 / custom、昇降順） |
| 凡例並び替え | 凡例アイテム同士をドラッグ（自動で custom 順に切替） |
| グループ切替 | 左パネルの番号ボタンをクリック |
| グループの一括表示/非表示 | 開いているグループの番号ボタンをもう一度クリック（戻すと、隠す前に選んでいた表示に戻る） |
| グループ操作 | 右クリックでメニュー（Rename / Close Group） |
| グループ間移動 | 左パネルのトレースをグループ番号にドラッグ |
| グループ間コピー | 同上（Ctrl を押しながらドロップ） |

### 対応フォーマット

#### CSV

ヘッダーあり・なし両方を自動判定：

```
Wavelength,Reflectance
0.38,0.123
0.39,0.124
```

または

```
0.38,0.123
0.39,0.124
```

#### DPT（OPUS ソフトウェア出力）

カンマ区切り2列のテキストファイル。ヘッダーなし。

```
0.38,0.123
0.39,0.124
```

> **注意**: DPT はカンマ区切りのみ対応。スペース区切りは読み込めません。

#### RELAB PDS4（TAB + XML）

XML ラベルファイルと TAB データファイルのペア。XML と TAB を一緒に開くか、XML を先に開くと自動認識。波長はアプリ内で nm → μm に自動変換。

#### ASC（XRD データ）

空白区切り2列（2θ, Intensity）のテキストファイル：

```
10.00 120
10.05 135
```

#### TXT（温度測定データ・InfraWin 出力）

2行目に `This document contains measurement data of the following devices:` を含むファイルを自動判定。時間データを 0 秒始まりに自動変換。

#### OPUS バイナリ（Bruker）

`.0` / `.0001` などの数値拡張子 / `.opus` を持つ Bruker OPUS バイナリを直接読み込めます。マジックバイト `0A 0A FE FE` で OPUS ファイルを検証し、1 ファイル内に複数のスペクトル（Reflectance / Absorbance / Transmittance / Sample / Reference 等）が含まれる場合は各々を別トレースとして展開します。x 軸の単位はファイル内の DXU パラメータから判定し、波数 (cm⁻¹) は自動で波長 (μm) に変換します。

> **実装メモ**: [brukeropus](https://github.com/joshduran/brukeropus) (MIT) のロジックを参考に JavaScript に移植。`src/opusParser.js` を参照。

## 動作確認済み環境

- Windows 11 (64-bit)
- macOS (Apple Silicon / Intel)

## 開発者向け

### ビルド手順

```bash
git clone https://github.com/Flint8777/Reflectance-Spectra.git
cd Reflectance-Spectra
pnpm install --frozen-lockfile
pnpm run electron:build:win   # Windows
pnpm run electron:build:mac   # macOS（universal）
```

### Windows 配布用 ZIP 作成

```bash
pnpm run electron:build:win
pnpm run pack:zip
```

生成物: `dist-electron/Reflectance-Spectra-Viewer-vX.Y.Z_win.zip`

### テスト実行

```bash
pnpm run test:run
```

### 使用技術

- Electron 45
- React 19
- Plotly.js v4（WebGL）
- Vite 8
- Vitest 5
- PapaParse（CSV解析）

### CI/CD

タグ（`vX.Y.Z`）を push すると GitHub Actions が自動的に Windows / macOS 向けビルドを作成し、GitHub Release にアセットとして添付します。詳細は `GITHUB_ACTIONS.md` を参照。

