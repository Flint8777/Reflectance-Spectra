#!/usr/bin/env node
// Reflectance Spectra Viewer を検証用に起動し、CDP（DevTools Protocol）で操作するヘルパー。
// 依存は Node 22 の標準（fetch / WebSocket）とリポジトリの node_modules（vite・electron）だけ。
// 使い方は同じフォルダの上の SKILL.md を見る。
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const BASE = path.join(REPO, 'tmp', 'verify-viewer');
const CURRENT = path.join(BASE, 'current.json');
// electron/main.cjs が dev 起動のとき固定で開く番号
const CDP_PORT = 9222;
const DEFAULT_VITE_PORT = 5199;
const IS_WIN = process.platform === 'win32';

function die(msg, code = 1) {
    console.error(`viewer: ${msg}`);
    process.exit(code);
}

function parseArgs(argv) {
    const pos = [];
    const opt = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--') {
            opt._rest = argv.slice(i + 1);
            break;
        }
        if (a.startsWith('--')) {
            const key = a.slice(2);
            const next = argv[i + 1];
            const val = next === undefined || next.startsWith('--') ? true : (i++, next);
            if (key === 'file') (opt.file ??= []).push(val);
            else opt[key] = val;
        } else pos.push(a);
    }
    return { pos, opt };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readCurrent() {
    if (!fs.existsSync(CURRENT)) die('起動中の検証インスタンスがない（先に launch）');
    return JSON.parse(fs.readFileSync(CURRENT, 'utf8'));
}

function pidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === 'EPERM';
    }
}

async function httpOk(url) {
    try {
        const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
        return r.ok ? await r.text() : null;
    } catch {
        return null;
    }
}

async function cdpJson(p) {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}${p}`, { signal: AbortSignal.timeout(2000) });
    return r.json();
}

// CDP_PORT を LISTEN しているプロセスの PID（Windows は netstat、ほかは lsof）
function cdpPortOwner() {
    try {
        if (IS_WIN) {
            const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
            for (const line of out.split(/\r?\n/)) {
                const c = line.trim().split(/\s+/);
                if (c[1]?.endsWith(`:${CDP_PORT}`) && c[3] === 'LISTENING') return Number(c[4]);
            }
            return null;
        }
        const out = execFileSync('lsof', ['-nP', `-iTCP:${CDP_PORT}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' });
        return Number(out.trim().split('\n')[0]) || null;
    } catch {
        return null;
    }
}

class Cdp {
    static async open(wsUrl) {
        const c = new Cdp();
        c.ws = new WebSocket(wsUrl);
        c.id = 0;
        c.pending = new Map();
        c.listeners = [];
        c.ws.onmessage = (ev) => {
            const m = JSON.parse(ev.data);
            if (m.id && c.pending.has(m.id)) {
                const { resolve, reject } = c.pending.get(m.id);
                c.pending.delete(m.id);
                if (m.error) reject(new Error(`${m.error.message} ${m.error.data ?? ''}`));
                else resolve(m.result);
            } else if (m.method) {
                for (const l of c.listeners) l(m);
            }
        };
        await new Promise((res, rej) => {
            c.ws.onopen = res;
            c.ws.onerror = () => rej(new Error(`CDP に繋がらない: ${wsUrl}`));
        });
        return c;
    }
    send(method, params = {}) {
        const id = ++this.id;
        this.ws.send(JSON.stringify({ id, method, params }));
        return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    }
    waitEvent(method, pred = () => true, timeout = 10000) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error(`${method} が ${timeout} ms 内に来ない`)), timeout);
            const l = (m) => {
                if (m.method === method && pred(m.params)) {
                    clearTimeout(t);
                    this.listeners = this.listeners.filter((x) => x !== l);
                    resolve(m.params);
                }
            };
            this.listeners.push(l);
        });
    }
    close() {
        this.ws.close();
    }
}

async function appTarget(cur) {
    const list = await cdpJson('/json/list');
    const want = `http://localhost:${cur.vitePort}`;
    const t = list.find((x) => x.type === 'page' && x.url.startsWith(want));
    if (!t) die(`CDP ${CDP_PORT} に ${want} のページが無い（別のインスタンスか、まだ読み込み中）`);
    return t;
}

async function withPage(fn) {
    const cur = readCurrent();
    const t = await appTarget(cur);
    const c = await Cdp.open(t.webSocketDebuggerUrl);
    try {
        return await fn(c, cur);
    } finally {
        c.close();
    }
}

async function evaluate(c, expression) {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
}

// 要素を探して画面中央へスクロールし、中心座標を返す（--text は表示文字か title の部分一致）
function locateExpr(selector, text, nth) {
    return `(() => {
        const sel = ${JSON.stringify(selector)}, text = ${JSON.stringify(text ?? null)}, nth = ${nth ?? 'null'};
        const all = [...document.querySelectorAll(sel)].filter((e) => {
            if (!text) return true;
            const s = (e.innerText || e.textContent || '') + '\\n' + (e.getAttribute('title') || '');
            return s.includes(text);
        }).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        if (all.length === 0) return { error: 'not-found' };
        if (all.length > 1 && nth === null) return { error: 'ambiguous', count: all.length,
            candidates: all.slice(0, 8).map((e) => (e.innerText || e.getAttribute('title') || e.className).slice(0, 60)) };
        const el = all[nth ?? 0];
        if (!el) return { error: 'nth-out-of-range', count: all.length };
        el.scrollIntoView({ block: 'center', inline: 'center' });
        for (const m of document.querySelectorAll('[data-viewer-target]')) m.removeAttribute('data-viewer-target');
        el.setAttribute('data-viewer-target', '1');
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: !!el.disabled, count: all.length,
            tag: el.tagName, label: (el.getAttribute('title') || el.innerText || '').slice(0, 80) };
    })()`;
}

async function locate(c, selector, opt) {
    const nth = opt.nth === undefined ? null : Number(opt.nth);
    const loc = await evaluate(c, locateExpr(selector, opt.text, nth));
    if (loc.error) die(`${selector}${opt.text ? ` (text "${opt.text}")` : ''}: ${JSON.stringify(loc)}`, 2);
    return loc;
}

// 押す直前に、その座標の一番上の要素が狙った要素（かその子）かを確かめる。
// NoticeBanner が 8 秒で消えると下の行が 1 行ぶん上にずれ、隣の行を押してしまうため
const HIT_EXPR = (x, y) => `(() => {
    const t = document.querySelector('[data-viewer-target]');
    const h = document.elementFromPoint(${x}, ${y});
    return { ok: !!t && !!h && (t === h || t.contains(h)),
        at: h ? (h.getAttribute('title') || h.innerText || h.className || h.tagName).toString().slice(0, 60) : null };
})()`;

async function clickTarget(c, selector, opt, button = 'left', count = 1) {
    let last = null;
    for (let i = 0; i < 3; i++) {
        const loc = await locate(c, selector, opt);
        if (loc.disabled && !opt.force) die(`${selector}: disabled（"${loc.label}"）`, 3);
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: loc.x, y: loc.y });
        last = await evaluate(c, HIT_EXPR(loc.x, loc.y));
        if (last.ok) {
            await mouseClick(c, loc.x, loc.y, button, count);
            return loc;
        }
        await sleep(300);
    }
    die(`${selector}: 座標の上に別の要素がある（${JSON.stringify(last)}）。ダイアログやバナーに覆われていないか state で見る`, 5);
}

async function mouseClick(c, x, y, button = 'left', count = 1) {
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let n = 1; n <= count; n++) {
        await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: n });
        await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: n });
    }
}

// ---- サブコマンド ----

async function cmdLaunch({ opt }) {
    if (fs.existsSync(CURRENT)) {
        const cur = JSON.parse(fs.readFileSync(CURRENT, 'utf8'));
        if (pidAlive(cur.electronPid) || pidAlive(cur.vitePid))
            die(`前の検証インスタンス ${cur.runId} が動いている。先に stop する`);
        fs.rmSync(CURRENT);
    }
    const owner = cdpPortOwner();
    if (owner) die(`CDP の ${CDP_PORT} 番を PID ${owner} が使っている（本人の pnpm run dev など）。そのインスタンスは操作しない。閉じてもらうまで待つ`);
    const vitePort = Number(opt.port ?? DEFAULT_VITE_PORT);
    if (await httpOk(`http://localhost:${vitePort}/`)) die(`localhost:${vitePort} が使われている。--port で別の番号を渡す`);

    const runId = opt['run-id'] ?? new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const runDir = path.join(BASE, 'runs', runId);
    const evidenceDir = path.join(BASE, 'evidence', runId);
    fs.mkdirSync(path.join(runDir, 'userdata'), { recursive: true });
    fs.mkdirSync(evidenceDir, { recursive: true });

    const viteLog = fs.openSync(path.join(runDir, 'vite.log'), 'a');
    const vite = spawn(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), '--port', String(vitePort), '--strictPort'], {
        cwd: REPO,
        stdio: ['ignore', viteLog, viteLog],
        detached: true,
        windowsHide: true,
    });
    vite.unref();
    const state = { runId, runDir, evidenceDir, vitePort, vitePid: vite.pid, startedAt: new Date().toISOString() };
    try {
        state.gitHead = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
    } catch {}
    fs.writeFileSync(CURRENT, JSON.stringify(state, null, 2));

    let ok = false;
    for (let i = 0; i < 120 && !ok; i++) {
        await sleep(500);
        ok = !!(await httpOk(`http://localhost:${vitePort}/`));
    }
    if (!ok) die(`vite が 60 秒で応答しない。${path.join(runDir, 'vite.log')} を見る`);

    const electronExe = createRequire(path.join(REPO, 'package.json'))('electron');
    const files = (opt._rest ?? []).map((f) => path.resolve(f));
    const electronLog = fs.openSync(path.join(runDir, 'electron.log'), 'a');
    // 他のウィンドウの裏に隠れると Chromium が hidden 扱いにして入力を処理しなくなるので、隠れ判定と裏での間引きを切る
    const chromiumFlags = [
        '--disable-features=CalculateNativeWinOcclusion',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
    ];
    const electron = spawn(electronExe, ['.', `--user-data-dir=${path.join(runDir, 'userdata')}`, ...chromiumFlags, ...files], {
        cwd: REPO,
        env: { ...process.env, VITE_PORT: String(vitePort) },
        stdio: ['ignore', electronLog, electronLog],
        detached: true,
    });
    electron.unref();
    state.electronPid = electron.pid;
    fs.writeFileSync(CURRENT, JSON.stringify(state, null, 2));

    // 準備完了 = アプリのページが CDP に出て、Data Type ダイアログか本体が描画された
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
        await sleep(500);
        try {
            const ready = await withPage((c) =>
                evaluate(c, `!!document.querySelector('.toolbar') && document.readyState === 'complete'`),
            );
            if (ready) {
                console.log(JSON.stringify({ ready: true, ...state }, null, 2));
                return;
            }
        } catch {}
    }
    die(`Electron のページが 60 秒で準備できない。${path.join(runDir, 'electron.log')} を見る（stop で片付ける）`);
}

async function cmdDoctor() {
    const cur = readCurrent();
    const checks = {};
    checks.vitePidAlive = pidAlive(cur.vitePid);
    checks.electronPidAlive = pidAlive(cur.electronPid);
    const html = await httpOk(`http://localhost:${cur.vitePort}/`);
    checks.viteServesApp = !!html && html.includes('Reflectance Spectra Viewer');
    const owner = cdpPortOwner();
    checks.cdpPortOwner = owner;
    checks.cdpPortOwnedByUs = owner === cur.electronPid;
    try {
        const ver = await cdpJson('/json/version');
        checks.electronVersion = /Electron\/([\d.]+)/.exec(ver['User-Agent'] ?? '')?.[1] ?? null;
        const page = await withPage((c) =>
            evaluate(
                c,
                `({ url: location.href, electronAPI: !!window.electronAPI, toolbar: !!document.querySelector('.toolbar'), visibility: document.visibilityState,
                    dialog: [...document.querySelectorAll('.dialog-box h3')].map((h) => h.textContent) })`,
            ),
        );
        checks.page = page;
    } catch (e) {
        checks.cdpError = String(e.message ?? e);
    }
    try {
        const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
        checks.gitHeadAtLaunch = cur.gitHead;
        checks.gitHeadNow = head;
    } catch {}
    const healthy =
        checks.vitePidAlive && checks.electronPidAlive && checks.viteServesApp && checks.cdpPortOwnedByUs &&
        checks.page?.electronAPI && checks.page?.toolbar && checks.page?.visibility === 'visible';
    console.log(JSON.stringify({ healthy: !!healthy, runId: cur.runId, evidenceDir: cur.evidenceDir, ...checks }, null, 2));
    if (!healthy) process.exit(1);
}

// プロットと UI の状態を JSON で返す（証拠の「状態」側）
const STATE_EXPR = `(() => {
    const gd = document.querySelector('.js-plotly-plot');
    const fl = gd?._fullLayout;
    const btn = (b) => ({ title: b.title, disabled: b.disabled });
    return {
        dialogs: [...document.querySelectorAll('.dialog-box')].map((d) => ({
            title: d.querySelector('h3')?.textContent ?? null,
            text: d.innerText.slice(0, 300),
        })),
        notice: document.querySelector('.notice-message')?.textContent ?? null,
        noticeAction: document.querySelector('.notice-action')?.textContent ?? null,
        toolbar: [...document.querySelectorAll('.toolbar-icon-buttons .icon-button')].map(btn),
        groups: [...document.querySelectorAll('.group-item')].map((g) => ({ text: g.innerText.trim(), cls: g.className })),
        legend: [...document.querySelectorAll('.legend-scroll .legend-item')].map((li) => ({
            text: li.innerText.trim().slice(0, 80),
            checked: li.querySelector('input[type=checkbox]')?.checked ?? null,
            header: li.classList.contains('legend-group-header'),
        })),
        coord: document.querySelector('.toolbar > div:last-child span')?.textContent ?? null,
        plot: gd ? {
            xTitle: fl?.xaxis?.title?.text ?? null,
            yTitle: fl?.yaxis?.title?.text ?? null,
            xRange: fl?.xaxis?.range ?? null,
            yRange: fl?.yaxis?.range ?? null,
            yTickLabels: fl?.yaxis?.showticklabels ?? null,
            traces: (gd.data ?? []).map((t) => ({
                name: t.name, visible: t.visible ?? true, n: t.x?.length ?? 0,
                x0: t.x?.[0], xN: t.x?.[t.x.length - 1],
                yMin: t.y?.length ? Math.min(...Array.from(t.y).filter(Number.isFinite)) : null, yMax: t.y?.length ? Math.max(...Array.from(t.y).filter(Number.isFinite)) : null,
                color: t.line?.color ?? null,
            })),
        } : null,
    };
})()`;

async function cmdState({ opt }) {
    const s = await withPage((c) => evaluate(c, STATE_EXPR));
    const text = JSON.stringify(s, null, 2);
    if (opt.out) {
        fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true });
        fs.writeFileSync(path.resolve(opt.out), `${text}\n`);
        console.log(`wrote ${path.resolve(opt.out)}`);
    } else console.log(text);
}

async function cmdClick({ pos, opt }) {
    const selector = pos[0] ?? die('click <selector> [--text T] [--nth N] [--button right] [--count 2] [--file F]... [--download-dir D]');
    readCurrent();
    let browser = null;
    if (opt['download-dir']) {
        const ver = await cdpJson('/json/version');
        browser = await Cdp.open(ver.webSocketDebuggerUrl);
        const dir = path.resolve(opt['download-dir']);
        fs.mkdirSync(dir, { recursive: true });
        await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, eventsEnabled: true });
    }
    try {
        await withPage(async (c) => {
            let chooser = null;
            if (opt.file) {
                await c.send('Page.enable');
                await c.send('DOM.enable');
                await c.send('Page.setInterceptFileChooserDialog', { enabled: true });
                chooser = c.waitEvent('Page.fileChooserOpened', () => true, 10000);
                chooser.catch(() => {});
            }
            const began = browser?.waitEvent('Browser.downloadWillBegin', () => true, 30000);
            began?.catch(() => {});
            const loc = await clickTarget(c, selector, opt, opt.button ?? 'left', Number(opt.count ?? 1));
            const out = { clicked: loc.label, tag: loc.tag };
            if (chooser) {
                const ev = await chooser;
                const files = opt.file.map((f) => path.resolve(f));
                await c.send('DOM.setFileInputFiles', { files, backendNodeId: ev.backendNodeId });
                out.files = files;
            }
            if (browser) {
                const b = await began;
                const done = await browser.waitEvent(
                    'Browser.downloadProgress',
                    (p) => p.guid === b.guid && p.state !== 'inProgress',
                    30000,
                );
                out.download = { state: done.state, file: path.join(path.resolve(opt['download-dir']), b.suggestedFilename) };
            }
            console.log(JSON.stringify(out));
        });
    } finally {
        browser?.close();
    }
}

async function cmdType({ pos, opt }) {
    const [selector, text] = pos;
    if (!selector || text === undefined) die('type <selector> <text> [--text T] [--nth N] [--enter]');
    await withPage(async (c) => {
        const loc = await clickTarget(c, selector, opt, 'left', 3);
        await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
        await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
        await c.send('Input.insertText', { text });
        if (opt.enter) {
            await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
            await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        }
        console.log(JSON.stringify({ typed: text, into: loc.label || selector }));
    });
}

async function cmdKey({ pos }) {
    const key = pos[0] ?? die('key <Escape|Enter|...>');
    const codes = { Escape: 27, Enter: 13, Tab: 9, Delete: 46, Backspace: 8 };
    await withPage(async (c) => {
        await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: codes[key] ?? 0 });
        await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: codes[key] ?? 0 });
        console.log(JSON.stringify({ key }));
    });
}

async function cmdHover({ pos, opt }) {
    const selector = pos[0] ?? die('hover <selector> [--dx px] [--dy px]');
    await withPage(async (c) => {
        const loc = await locate(c, selector, opt);
        const x = loc.x + Number(opt.dx ?? 0);
        const y = loc.y + Number(opt.dy ?? 0);
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        console.log(JSON.stringify({ hovered: selector, x, y }));
    });
}

async function cmdEval({ pos }) {
    const v = await withPage((c) => evaluate(c, pos.join(' ')));
    console.log(JSON.stringify(v, null, 2));
}

async function cmdWait({ pos, opt }) {
    const raw = pos.join(' ') || die('wait <js 式> [--timeout ms]');
    // DOM 要素は値として返せないので、見つかったら true とみなす
    const expr = `(async () => { const v = await (${raw}); return v && typeof v === 'object' && v.nodeType ? true : v; })()`;
    const timeout = Number(opt.timeout ?? 10000);
    await withPage(async (c) => {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
            const v = await evaluate(c, expr).catch(() => null);
            if (v) {
                console.log(JSON.stringify({ ok: true, value: v }));
                return;
            }
            await sleep(200);
        }
        die(`wait: ${timeout} ms 内に真にならない: ${expr}`, 4);
    });
}

async function cmdScreenshot({ pos }) {
    const out = path.resolve(pos[0] ?? die('screenshot <path.png>'));
    await withPage(async (c) => {
        const r = await c.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, Buffer.from(r.data, 'base64'));
        console.log(`wrote ${out}`);
    });
}

function killTree(pid) {
    if (!pid || !pidAlive(pid)) return false;
    if (IS_WIN) {
        try {
            execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {}
    } else {
        try {
            process.kill(-pid, 'SIGTERM');
        } catch {
            try {
                process.kill(pid, 'SIGTERM');
            } catch {}
        }
    }
    return true;
}

async function cmdStop() {
    if (!fs.existsSync(CURRENT)) {
        console.log('起動中の検証インスタンスはない');
        return;
    }
    const cur = JSON.parse(fs.readFileSync(CURRENT, 'utf8'));
    const killed = { electron: killTree(cur.electronPid), vite: killTree(cur.vitePid) };
    await sleep(1000);
    // ログは証拠と一緒に残す。userdata などの使い捨ての状態は消す
    for (const f of ['vite.log', 'electron.log']) {
        const src = path.join(cur.runDir, f);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(cur.evidenceDir, f));
    }
    let removed = false;
    for (let i = 0; i < 10 && !removed; i++) {
        try {
            fs.rmSync(cur.runDir, { recursive: true, force: true });
            removed = true;
        } catch {
            await sleep(500);
        }
    }
    fs.rmSync(CURRENT, { force: true });
    const leftovers = { electronAlive: pidAlive(cur.electronPid), viteAlive: pidAlive(cur.vitePid), cdpPortOwner: cdpPortOwner() };
    console.log(JSON.stringify({ stopped: cur.runId, killed, runDirRemoved: removed, evidenceDir: cur.evidenceDir, ...leftovers }, null, 2));
}

const COMMANDS = {
    launch: cmdLaunch,
    doctor: cmdDoctor,
    state: cmdState,
    click: cmdClick,
    type: cmdType,
    key: cmdKey,
    hover: cmdHover,
    eval: cmdEval,
    wait: cmdWait,
    screenshot: cmdScreenshot,
    stop: cmdStop,
};

const [cmd, ...rest] = process.argv.slice(2);
if (!COMMANDS[cmd]) die(`使い方: node viewer.mjs <${Object.keys(COMMANDS).join('|')}> ...（詳細は SKILL.md）`);
await COMMANDS[cmd](parseArgs(rest)).catch((e) => die(e.message ?? String(e)));
