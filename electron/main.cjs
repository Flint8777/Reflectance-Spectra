const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { autoUpdater } = require('electron-updater');
const { filePathsFromArgv } = require('./argvFiles.cjs');
const { isAllowedExternalUrl } = require('./externalUrl.cjs');
const { figureToPdf } = require('./figurePdf.cjs');
const { OpenFileQueue } = require('./openFileQueue.cjs');
const {
    isAllowedDownloadUrl,
    isSafeAssetName,
    parseSha256Digest,
    verifySha256,
} = require('./updateDownload.cjs');

// 開発環境かどうかの判定
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

// 開発環境でのセキュリティ警告を抑制
if (isDev) {
    process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
}

// 開発起動時だけ DevTools Protocol を localhost に開く（Claude がコンソールを読めるように）
if (!app.isPackaged) {
    app.commandLine.appendSwitch('remote-debugging-port', '9222');
}

// 自動ダウンロードはしない（ユーザーがボタンを押してから落とす）。
// 差分ダウンロードは未検証の経路なので無効にする。
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.disableDifferentialDownload = true;
// Web インストーラは使わない。将来の既定値変更に備えて明示しておく
autoUpdater.disableWebInstaller = true;

// 更新の診断ログ。GUI プロセスの console は捨てられるので、必ずファイルに残す。
// これが無いと「更新を押したが何も起きない」を後から追えない。
function writeUpdaterLog(level, message) {
    try {
        const file = path.join(app.getPath('userData'), 'updater.log');
        if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) {
            fs.renameSync(file, `${file}.1`);
        }
        fs.appendFileSync(
            file,
            `${new Date().toISOString()} [${level}] ${message}\n`,
            'utf-8',
        );
    } catch {
        // ログに書けないことで更新自体を止めない
    }
}

autoUpdater.logger = {
    info: (m) => writeUpdaterLog('info', m),
    warn: (m) => writeUpdaterLog('warn', m),
    error: (m) => writeUpdaterLog('error', m),
    debug: (m) => writeUpdaterLog('debug', m),
};

// 進捗の送り先。ハンドラのたびに listener を足すと多重送信になるので 1 回だけ登録する。
let progressSender = null;

// quitAndInstall は失敗しても例外を投げず false を返すだけなので、
// error イベントを拾わないと UI が「ダウンロード中」のまま固まる。
// ログは electron-updater 自身の error ハンドラが上の logger 経由で書くので、
// ここでは二重に書かず UI への転送だけを行う。
autoUpdater.on('error', (err) => {
    progressSender?.send('update-error', err?.message ?? String(err));
});
autoUpdater.on('download-progress', (p) => {
    progressSender?.send('download-progress', {
        percent: Math.round(p.percent ?? 0),
        receivedBytes: p.transferred ?? 0,
        totalBytes: p.total ?? 0,
    });
});

const pkgPath = path.join(__dirname, '../package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
const currentVersion = pkg.version;
const RELEASES_URL =
    'https://api.github.com/repos/Flint8777/Reflectance-Spectra/releases/latest';
const REDIRECT_CODES = [301, 302, 307, 308];
const MAX_REDIRECTS = 5;

// ---- ヘルパー関数 ----

function httpOptions(url) {
    const urlObj = new URL(url);
    // HTTPS 強制。リダイレクト先が http:// にダウングレードされた場合も拒否
    if (urlObj.protocol !== 'https:') {
        throw new Error(`https only: got ${urlObj.protocol}`);
    }
    return {
        hostname: urlObj.hostname,
        path: urlObj.pathname + urlObj.search,
        headers: { 'User-Agent': 'Reflectance-Spectra-Viewer' },
    };
}

function fetchJson(url, redirectsLeft = MAX_REDIRECTS) {
    return new Promise((resolve, reject) => {
        https
            .get(httpOptions(url), (res) => {
                if (REDIRECT_CODES.includes(res.statusCode)) {
                    res.destroy();
                    if (redirectsLeft <= 0) {
                        reject(new Error('too many redirects'));
                        return;
                    }
                    resolve(fetchJson(res.headers.location, redirectsLeft - 1));
                    return;
                }
                let data = '';
                res.on('data', (chunk) => (data += chunk));
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(data));
                    } catch (e) {
                        reject(new Error(`JSON parse error: ${e.message}`));
                    }
                });
                res.on('error', reject);
            })
            .on('error', reject);
    });
}

function downloadFile(url, dest, onProgress) {
    return new Promise((resolve, reject) => {
        const doDownload = (downloadUrl, redirectsLeft) => {
            // リダイレクト先も含め、GitHub の Release 配布経路以外からは落とさない
            if (!isAllowedDownloadUrl(downloadUrl)) {
                reject(new Error(`blocked download url: ${downloadUrl}`));
                return;
            }
            https
                .get(httpOptions(downloadUrl), (res) => {
                    if (REDIRECT_CODES.includes(res.statusCode)) {
                        res.destroy();
                        if (redirectsLeft <= 0) {
                            reject(new Error('too many redirects'));
                            return;
                        }
                        doDownload(res.headers.location, redirectsLeft - 1);
                        return;
                    }
                    // エラーページの本文をインストーラとして保存しないよう、200 以外は捨てる
                    if (res.statusCode !== 200) {
                        res.destroy();
                        reject(
                            new Error(
                                `download failed: HTTP ${res.statusCode}`,
                            ),
                        );
                        return;
                    }
                    const totalBytes = parseInt(
                        res.headers['content-length'] || '0',
                        10,
                    );
                    let receivedBytes = 0;
                    const fileStream = fs.createWriteStream(dest);
                    res.on('data', (chunk) => {
                        receivedBytes += chunk.length;
                        fileStream.write(chunk);
                        if (onProgress && totalBytes > 0) {
                            onProgress({
                                percent: Math.round(
                                    (receivedBytes / totalBytes) * 100,
                                ),
                                receivedBytes,
                                totalBytes,
                            });
                        }
                    });
                    res.on('end', () => {
                        fileStream.close(resolve);
                    });
                    res.on('error', (err) => {
                        fileStream.close();
                        reject(err);
                    });
                    fileStream.on('error', reject);
                })
                .on('error', reject);
        };
        doDownload(url, MAX_REDIRECTS);
    });
}

// Releases API の digest（sha256）と照合できたものだけを残す。
// digest が無い・一致しないときは、実行や展開に進ませないためファイルごと消す。
async function downloadVerifiedAsset(asset, dir, onProgress) {
    if (!isSafeAssetName(asset.name)) {
        throw new Error(`unexpected asset name: ${asset.name}`);
    }
    const expected = parseSha256Digest(asset.digest);
    if (!expected) {
        throw new Error(
            `${asset.name} に sha256 の digest がありません。Releases から手動で取得してください`,
        );
    }
    const dest = path.join(dir, asset.name);
    writeUpdaterLog(
        'info',
        `downloading ${asset.name} (${asset.size} bytes) -> ${dest}`,
    );
    try {
        await downloadFile(asset.browser_download_url, dest, onProgress);
        await verifySha256(dest, expected);
    } catch (err) {
        fs.rmSync(dest, { force: true });
        throw err;
    }
    writeUpdaterLog('info', `verified sha256 of ${asset.name}`);
    return dest;
}

// ダブルクリックや「プログラムから開く」で渡されたファイル。
// renderer がまだ用意できていない段階でも受け取れるよう、いったんここに貯める。
let mainWindow = null;

// 送るか貯めるかの判断は openFileQueue.cjs に置いてある（順序をテストで固定するため）
const openFileQueue = new OpenFileQueue({
    send: (payload) => {
        if (!mainWindow || mainWindow.isDestroyed()) return false;
        mainWindow.webContents.send('open-files', payload);
        return true;
    },
});

// 1 ファイルあたりの上限。スペクトルは通常 KB〜MB なので、
// 巨大なファイルを掴まされて固まるのを防ぐ。
const MAX_OPEN_FILE_BYTES = 64 * 1024 * 1024;

// 同期読み込みだと 64 MB × N を読む間ウィンドウが固まるので、必ず await で読む。
async function readOpenFiles(paths) {
    const payload = [];
    for (const p of paths) {
        try {
            const stat = await fs.promises.stat(p);
            if (stat.size > MAX_OPEN_FILE_BYTES) {
                writeUpdaterLog(
                    'warn',
                    `skipped ${p}: ${stat.size} bytes exceeds the ${MAX_OPEN_FILE_BYTES} byte limit`,
                );
                continue;
            }
            payload.push({
                name: path.basename(p),
                data: await fs.promises.readFile(p),
            });
        } catch (err) {
            // 消された・権限が無い等。黙って捨てると原因が追えないので記録する
            writeUpdaterLog('warn', `could not open ${p}: ${err?.message}`);
        }
    }
    return payload;
}

async function queueOpenFiles(paths) {
    if (!paths.length) return;
    openFileQueue.add(await readOpenFiles(paths));
}

// 移行で落としたインストーラは TEMP に残る（起動した本人は実行中で消せない）。
// 次の起動で片付ける。実行中などで消せなければ、そのまた次の起動に回す。
function cleanupDownloadedInstallers() {
    try {
        const dir = os.tmpdir();
        for (const name of fs.readdirSync(dir)) {
            if (!/^Reflectance-Spectra-Viewer-v.*_win_setup\.exe$/.test(name)) {
                continue;
            }
            try {
                fs.unlinkSync(path.join(dir, name));
                writeUpdaterLog('info', `removed leftover installer: ${name}`);
            } catch {
                // 実行中なら消せない。次回に回す
            }
        }
    } catch {
        // TEMP が読めなくても起動は続ける
    }
}

// NSIS インストーラ版は同じフォルダにアンインストーラを置く。
// zip を展開しただけの portable 版には存在しないので、これで区別できる。
function isInstallerBuild() {
    if (process.platform !== 'win32') return false;
    try {
        const dir = path.dirname(app.getPath('exe'));
        return fs.existsSync(
            path.join(dir, 'Uninstall Reflectance Spectra Viewer.exe'),
        );
    } catch {
        return false;
    }
}

function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const na = pa[i] || 0;
        const nb = pb[i] || 0;
        if (na !== nb) return na - nb;
    }
    return 0;
}

// ---- IPC ハンドラ ----

ipcMain.handle('get-platform', () => process.platform);

// macOS の更新導線用。Finder で .app を置き換える前に自分を終わらせる
ipcMain.handle('quit-app', () => {
    setImmediate(() => app.quit());
});

// 起動時に渡されたファイルを renderer が取りに来る（購読の取りこぼしを防ぐ）
ipcMain.handle('take-pending-files', () => openFileQueue.take());

// 図を PDF にするための見えないページ。本体とは別のセッションで、JavaScript は動かさない
async function loadFigurePage(html) {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'figure-'));
    const win = new BrowserWindow({
        show: false,
        webPreferences: {
            sandbox: true,
            javascript: false,
            partition: 'figure-pdf',
        },
    });
    const close = () => {
        win.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    };
    try {
        const file = path.join(dir, 'figure.html');
        await fs.promises.writeFile(file, html);
        await win.loadFile(file);
    } catch (err) {
        close();
        throw err;
    }
    return { webContents: win.webContents, close };
}

ipcMain.handle('figure-to-pdf', (_event, figure) =>
    figureToPdf(figure, loadFigurePage),
);

ipcMain.handle('open-external', (_event, url) => {
    // 本リポジトリ配下の https URL 以外は拒否（file:// や cmd:、別リポジトリの混入防御）
    if (!isAllowedExternalUrl(url)) {
        throw new Error('blocked: url not in allowlist');
    }
    return shell.openExternal(url);
});

let cachedRelease = null;

ipcMain.handle('check-update', async () => {
    // 開発中は package.json の version（コミット上は固定値）と比較することになり、
    // 常に「更新あり」と出てしまう。適用側と同じく本番版だけで動かす。
    const installKind = isInstallerBuild() ? 'installer' : 'portable';
    if (!app.isPackaged) {
        return {
            hasUpdate: false,
            currentVersion,
            latestVersion: currentVersion,
            releaseUrl: null,
            installKind,
        };
    }
    if (installKind === 'installer') {
        const result = await autoUpdater.checkForUpdates();
        const latestVersion = result?.updateInfo?.version ?? currentVersion;
        return {
            hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
            currentVersion,
            latestVersion,
            releaseUrl: `https://github.com/Flint8777/Reflectance-Spectra/releases/tag/v${latestVersion}`,
            installKind,
        };
    }
    cachedRelease = await fetchJson(RELEASES_URL);
    const latestVersion = cachedRelease.tag_name.replace(/^v/, '');
    const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
    return {
        hasUpdate,
        currentVersion,
        latestVersion,
        releaseUrl: cachedRelease.html_url,
        installKind,
    };
});

ipcMain.handle('download-apply-update', async (event) => {
    if (!app.isPackaged) {
        throw new Error('アップデートは本番版のみサポートされています');
    }

    // インストーラ版: electron-updater が latest.yml を見て差し替える。
    // 署名していないが、electron-updater は publisherName が無いときは
    // 署名検証をスキップするので Windows では動く。
    if (isInstallerBuild()) {
        progressSender = event.sender;
        await autoUpdater.downloadUpdate();
        // 呼び出し元へ戻ってから終了させる（ここで即 quit すると IPC が切れる）
        setImmediate(() => autoUpdater.quitAndInstall(true, true));
        return;
    }

    // macOS: 署名していないので electron-updater（Squirrel.Mac）は使えない。
    // DMG を Downloads に落として Finder で開くところまでを導線にし、
    // Applications への置き換えは利用者に任せる。自分は終了しない。
    if (process.platform === 'darwin') {
        writeUpdaterLog(
            'info',
            `macOS: downloading the DMG (current ${currentVersion})`,
        );
        try {
            const release = cachedRelease || (await fetchJson(RELEASES_URL));
            const asset = release.assets.find((a) =>
                a.name.toLowerCase().endsWith('_mac.dmg'),
            );
            if (!asset) {
                throw new Error(
                    'DMG（*_mac.dmg）が見つかりません。Releases から手動で取得してください',
                );
            }
            const dest = await downloadVerifiedAsset(
                asset,
                app.getPath('downloads'),
                (progress) => {
                    event.sender.send('download-progress', progress);
                },
            );
            // Finder が DMG をマウントして Applications へのショートカット付きで開く
            const openError = await shell.openPath(dest);
            if (openError) throw new Error(openError);
            writeUpdaterLog('info', `opened ${dest}`);
            return { kind: 'dmg', path: dest };
        } catch (err) {
            writeUpdaterLog(
                'error',
                `dmg download failed: ${err?.stack || err}`,
            );
            throw err;
        }
    }

    // portable 版: インストーラをダウンロードして起動し、自分は終了する。
    // インストーラ側（build/installer.nsh）が旧フォルダを片付ける。
    // この経路は electron-updater を通らないので、記録は自分で残す。
    writeUpdaterLog(
        'info',
        `portable install: migrating to the installer build (current ${currentVersion})`,
    );
    try {
        const release = cachedRelease || (await fetchJson(RELEASES_URL));
        const asset = release.assets.find((a) =>
            a.name.toLowerCase().endsWith('_win_setup.exe'),
        );
        if (!asset) {
            throw new Error(
                'インストーラ（*_win_setup.exe）が見つかりません。Releases から手動で取得してください',
            );
        }

        const dest = await downloadVerifiedAsset(
            asset,
            os.tmpdir(),
            (progress) => {
                event.sender.send('download-progress', progress);
            },
        );

        // 先に起動してから終了する。インストーラは旧コピーを消す前に少し待つ。
        writeUpdaterLog('info', `launching installer: ${dest}`);
        const installer = spawn(dest, [], { detached: true, stdio: 'ignore' });
        installer.unref();
        setImmediate(() => app.quit());
    } catch (err) {
        writeUpdaterLog('error', `migration failed: ${err?.stack || err}`);
        throw err;
    }
});

// ---- ウィンドウ作成 ----

function createWindow() {
    const version = currentVersion ? ` (v${currentVersion})` : '';

    const win = new BrowserWindow({
        width: 1400,
        height: 900,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.cjs'),
            // 本番では DevTools を無効化
            devTools: isDev,
        },
        title: `Reflectance Spectra Viewer${version}`,
    });

    // Content Security Policy の設定
    win.webContents.session.webRequest.onHeadersReceived(
        (details, callback) => {
            callback({
                responseHeaders: {
                    ...details.responseHeaders,
                    'Content-Security-Policy': isDev
                        ? [
                              "default-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:* ws://localhost:* data: blob:",
                          ]
                        : [
                              "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src blob:;",
                          ],
                },
            });
        },
    );

    // 開発環境ではViteのdevサーバーに接続、本番ではビルドされたファイルを読み込み
    if (isDev) {
        const port = process.env.VITE_PORT || '5173';
        win.loadURL(`http://localhost:${port}`);
        win.webContents.openDevTools();
    } else {
        const indexPath = path.join(__dirname, '../dist/index.html');
        win.loadFile(indexPath);
        // 失敗時のみエラーを出す
        win.webContents.on(
            'did-fail-load',
            (_event, errorCode, errorDescription) => {
                console.error('Failed to load:', errorCode, errorDescription);
            },
        );
    }

    mainWindow = win;
    openFileQueue.markRendererNotReady();
    win.on('closed', () => {
        if (mainWindow === win) mainWindow = null;
    });

    // HTMLの<title>タグによるウィンドウタイトル上書きを防止
    win.on('page-title-updated', (e) => e.preventDefault());

    // メニューバーを完全に撤去（Alt キーによる表示も抑止）
    win.setMenu(null);

    // 新規ウィンドウ生成は一切拒否（target=_blank 等での乗っ取り防御）
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    // 既存ウィンドウのナビゲーション抑止。開発時のみ Vite dev server へのナビゲーションを許可
    win.webContents.on('will-navigate', (e, url) => {
        if (isDev && url.startsWith('http://localhost:')) return;
        e.preventDefault();
    });
}

const isRegularFile = (p) => {
    try {
        return fs.statSync(p).isFile();
    } catch {
        return false;
    }
};

// 関連付けから開くたびにウィンドウが増えるのを防ぐための単一インスタンス化。
// インストーラ版に限るのは、ロックの鍵が userData（アプリ名由来）で、
// portable 版とインストーラ版が同じ鍵を奪い合うため。無条件にすると
// 「portable を開いているとインストーラ版が無言で起動しない」が起きる。
const needsSingleInstance = app.isPackaged && isInstallerBuild();

if (needsSingleInstance && !app.requestSingleInstanceLock()) {
    // 先に起動している方へ渡すのは Chromium がやる。こちらは何もせず終わる
    app.quit();
} else {
    if (needsSingleInstance) {
        app.on('second-instance', (_event, argv) => {
            queueOpenFiles(filePathsFromArgv(argv, { isFile: isRegularFile }));
            if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.focus();
            }
        });
    }

    // ロックを取れなかった側で whenReady を予約すると、終了までの間に
    // 空のウィンドウが一瞬開き、TEMP の掃除まで走ってしまう
    app.whenReady().then(() => {
        cleanupDownloadedInstallers();
        queueOpenFiles(
            filePathsFromArgv(process.argv, { isFile: isRegularFile }),
        );
        createWindow();

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createWindow();
            }
        });
    });

    // macOS は引数ではなくこのイベントでファイルが渡る
    app.on('open-file', (event, filePath) => {
        event.preventDefault();
        queueOpenFiles([filePath].filter(isRegularFile));
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
    });
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
