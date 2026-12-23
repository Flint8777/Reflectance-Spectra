// 本物の App を動かし、ファイルを開く・読み込みが終わる・ダイアログに答える順番を
// 決めた範囲で全通り試す。確かめる性質と範囲は SKILL.md に書いてある。
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, inject, it, vi } from 'vitest';
import App from '../../../src/App.jsx';

// 読み込みは本物の loadFile に任せ、結果を App に渡す時機だけをここで決める。
// 同じ名前なら中身も同じ（makeFiles）なので、読んだ結果は名前と設定ごとに使い回す
const loads = [];
const readResults = new Map();
vi.mock('../../../src/lib/fileLoaders.js', async (importActual) => {
    const actual = await importActual();
    return {
        ...actual,
        loadFile: (file, options) => {
            const load = { name: file.name, ready: false };
            load.done = new Promise((resolve) => {
                load.finish = resolve;
            });
            loads.push(load);
            const key = JSON.stringify([file.name, options]);
            if (!readResults.has(key))
                readResults.set(key, actual.loadFile(file, options));
            return readResults.get(key).then(async (result) => {
                load.ready = true;
                await load.done;
                return structuredClone(result);
            });
        },
    };
});

const KINDS = {
    W: { ext: 'csv', text: 'Wavenumber,Reflectance\n5000,0.1\n4000,0.2' },
    N: { ext: 'csv', text: 'Wavelength (μm),Reflectance\n1,0.1\n2,0.2' },
    D: { ext: 'dpt', text: '1,0.1\n2,0.2' },
    B: { ext: 'csv', text: '' },
};
const PRESETS = {
    reflectance: 'Reflectance Spectra',
    auto: 'Auto',
};
const MAX_FILES = Number(process.env.VFL_MAX_FILES ?? 3);
const MAX_BATCHES = 2;

// auto では .dpt も .csv も単位を聞かずに同じ道を通るので、D は reflectance だけで試す
const kindsFor = (preset) =>
    Object.keys(KINDS).filter((k) => preset !== 'auto' || k !== 'D');
const multisets = (kinds, n, from = 0) => {
    if (n === 0) return [[]];
    return kinds
        .slice(from)
        .flatMap((k, i) => multisets(kinds, n - 1, from + i).map((m) => [k, ...m]));
};
const scenarios = [];
for (const preset of Object.keys(PRESETS)) {
    const extend = (batches, left) => {
        if (batches.length) scenarios.push({ preset, batches });
        if (batches.length === MAX_BATCHES) return;
        for (let n = 1; n <= left; n++)
            for (const m of multisets(kindsFor(preset), n))
                extend([...batches, m], left - n);
    };
    extend([], MAX_FILES);
}
// 重い組み合わせ（ファイルが多く、W が多い）が 1 つの分担に偏らないように並べる
const weight = ({ batches }) =>
    batches.flat().length * 10 + batches.flat().filter((k) => k === 'W').length;
scenarios.sort((a, b) => weight(b) - weight(a));

const makeFiles = (batches) => {
    let id = 0;
    return batches.map((kinds) =>
        kinds.map((kind) => {
            const { ext, text } = KINDS[kind];
            return new File([text], `${kind}${++id}.${ext}`);
        }),
    );
};

const unitDialog = () => screen.queryByText('Select Wavelength Unit');
const confirmDialog = () => document.querySelector('.confirm-dialog');
const noticeText = () =>
    document.querySelector('.notice-error .notice-message')?.textContent ?? '';
const plotted = () => (globalThis.__plotProps?.data ?? []).map((t) => t.name);

const step = (fn) =>
    act(async () => {
        fn();
        do await new Promise((r) => setImmediate(r));
        while (loads.some((l) => !l.ready));
    });

// 同じ状態に着いた枝は 1 回だけ先へ進める（VFL_FULL=1 ならまとめずに全通り）。
// 画面に出ない状態（確認ダイアログがどのファイルの分か、など）は、読み終わったのにプロットに
// 出ていないファイルの終わった順で区別する。色と、Convert / Keep as-is による x の値は区別しない
const stateKey = (opened, reported, container) =>
    JSON.stringify([
        opened,
        loads.filter((l) => !l.finished).map((l) => l.name),
        finishOrder.filter((name) => !plotted().includes(name)),
        plotted().sort(),
        [...reported],
        container.innerHTML.replace(/rgb\([^)]*\)/g, ''),
    ]);
const finishOrder = [];

// 1 通りの順番を最初から実行する。prefix は先頭からの選択（各分岐で何番目か）。
// prefix を過ぎたら 1 番目を選んで進み、ほかの選択肢を todo に積む
async function runSchedule({ preset, batches }, prefix, seen, todo) {
    loads.length = 0;
    finishOrder.length = 0;
    globalThis.__plotProps = undefined;
    const files = makeFiles(batches);
    const all = files.flat().map((f) => f.name);
    const { container } = render(<App />);
    await step(() => fireEvent.click(screen.getByText(PRESETS[preset])));

    const picks = [];
    const trace = [];
    const reported = new Set();
    const noticed = new Set();
    let opened = 0;
    for (;;) {
        const actions = [];
        if (opened < files.length) {
            const batch = files[opened];
            const during = unitDialog()
                ? ' while the unit dialog is open'
                : confirmDialog()
                  ? ' while the convert dialog is open'
                  : '';
            actions.push([
                `open ${batch.map((f) => f.name).join(' + ')}${during}`,
                () => {
                    opened++;
                    fireEvent.drop(container.querySelector('.app'), {
                        dataTransfer: { files: batch },
                    });
                },
            ]);
        }
        for (const l of loads.filter((x) => !x.finished))
            actions.push([
                `${l.name} finishes loading${confirmDialog() ? ' while the convert dialog is open' : ''}`,
                () => {
                    l.finished = true;
                    finishOrder.push(l.name);
                    l.finish();
                },
            ]);
        if (unitDialog())
            actions.push([
                'press Apply in the unit dialog',
                () => fireEvent.click(screen.getByText('Apply')),
            ]);
        if (confirmDialog())
            for (const [label, cls] of [
                ['Convert', '.apply-btn'],
                ['Keep as-is', '.cancel-btn'],
            ])
                actions.push([
                    `press ${label} in the convert dialog`,
                    () =>
                        fireEvent.click(confirmDialog().querySelector(cls)),
                ]);
        if (!actions.length) break;

        const depth = picks.length;
        if (depth >= prefix.length) {
            const key = process.env.VFL_FULL
                ? null
                : stateKey(opened, reported, container);
            if (key && seen.has(key)) {
                cleanup();
                return { trace, problems: [], merged: true };
            }
            seen.add(key);
            for (let i = actions.length - 1; i > 0; i--)
                todo.push([...picks, i]);
        }
        const pick = prefix[depth] ?? 0;
        picks.push(pick);
        trace.push(actions[pick][0]);
        await step(actions[pick][1]);

        // 読み込み中に出てすぐ置き換わった通知は、読める時間が無いので伝えたことにしない
        const settled = loads.every((l) => l.finished);
        for (const name of all)
            if (noticeText().includes(name)) {
                noticed.add(name);
                if (settled) reported.add(name);
            }
    }
    const onPlot = plotted();
    const problems = [];
    for (const name of all) {
        const count = onPlot.filter((n) => n === name).length;
        if (count > 1) problems.push({ name, stage: 'plotted-twice' });
        if (count === 0 && !reported.has(name))
            problems.push({
                name,
                stage: loads.some((l) => l.name === name)
                    ? 'lost-after-reading'
                    : 'never-read',
                noticed: noticed.has(name),
            });
    }
    cleanup();
    return { trace, problems };
}

it('every opened file is plotted once or named in an error notice', async () => {
    const shard = inject('shard');
    const mine = scenarios.filter((_, i) => i % inject('shards') === shard);
    const failures = [];
    let schedules = 0;
    let merged = 0;
    let states = 0;
    for (const scenario of mine) {
        const seen = new Set();
        const todo = [[]];
        while (todo.length) {
            const r = await runSchedule(scenario, todo.pop(), seen, todo);
            schedules++;
            if (r.merged) merged++;
            for (const p of r.problems)
                failures.push({ ...scenario, ...p, trace: r.trace });
        }
        states += seen.size;
    }
    const out = process.env.VFL_OUT;
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(
        path.join(out, `shard-${shard}.json`),
        JSON.stringify({ scenarios: mine.length, schedules, merged, states, failures }),
    );
    expect(schedules).toBeGreaterThan(0);
});
