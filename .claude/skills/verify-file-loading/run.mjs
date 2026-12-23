// 使い方: node .claude/skills/verify-file-loading/run.mjs
// explore.check.jsx を並べて走らせ、消えたファイルを原因ごとにまとめて出す。
// 終了コード: 0 = 性質が成り立つか、known-findings.json にある不具合だけ
//             1 = 新しい不具合がある、または記録した不具合が出なくなった
//             2 = 検査そのものが最後まで走らなかった
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const out = path.join(root, 'tmp/verify-file-loading');
const shards = Number(
    process.env.VFL_SHARDS ??
        Math.min(10, Math.max(2, Math.floor(os.availableParallelism() / 2))),
);

fs.rmSync(out, { recursive: true, force: true });
const run = spawnSync(
    process.execPath,
    [
        path.join(root, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--config',
        path.join(here, 'explore.config.js'),
    ],
    {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, VFL_OUT: out, VFL_SHARDS: String(shards) },
    },
);
const results = fs.existsSync(out)
    ? fs
          .readdirSync(out)
          .map((f) => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')))
    : [];
if (run.status !== 0 || results.length !== shards) {
    console.log(run.stdout, run.stderr);
    console.log('The check did not finish. This says nothing about the app.');
    process.exit(2);
}

// 消えたファイルを、画面で起きたことで原因に振り分ける。どれにも当たらなければ unexplained
const causeOf = ({ name, stage, noticed, batches, trace }) => {
    const opened = trace.findIndex(
        (t) => t.startsWith('open ') && t.includes(name),
    );
    const during = (start, end) =>
        trace.some(
            (t, i) => i > opened && t.includes(start) && t.endsWith(end),
        );
    if (stage === 'never-read')
        return during('open ', 'while the unit dialog is open')
            ? 'unit-dialog-replaced'
            : 'unexplained';
    if (stage !== 'lost-after-reading') return 'unexplained';
    if (noticed) return 'error-notice-replaced';
    const wavenumberFiles = batches.flat().filter((k) => k === 'W').length;
    if (
        wavenumberFiles > 1 &&
        trace.some((t) =>
            t.endsWith('finishes loading while the convert dialog is open'),
        )
    )
        return 'convert-dialog-replaced';
    return 'unexplained';
};

const byCause = new Map();
for (const f of results.flatMap((r) => r.failures)) {
    const cause = causeOf(f);
    if (!byCause.has(cause)) byCause.set(cause, []);
    byCause.get(cause).push(f);
}
const sum = (key) => results.reduce((n, r) => n + r[key], 0);
console.log(
    `Explored ${sum('scenarios')} file combinations, ${sum('states')} distinct states, ${sum('schedules')} replays of App.`,
);

const known = JSON.parse(
    fs.readFileSync(path.join(here, 'known-findings.json'), 'utf8'),
);
let exitCode = 0;
for (const [cause, list] of byCause) {
    const isKnown = cause in known;
    if (!isKnown) exitCode = 1;
    const f = list.sort(
        (a, b) =>
            a.batches.flat().length - b.batches.flat().length ||
            a.trace.length - b.trace.length,
    )[0];
    console.log(
        `\n${isKnown ? 'KNOWN FINDING' : 'NEW FAILURE'}: ${cause} (${list.length} cases)`,
    );
    if (isKnown) console.log(`  ${known[cause]}`);
    console.log(`  Shortest case, "${f.preset}" data type:`);
    f.trace.forEach((t, i) => {
        console.log(`    ${i + 1}. ${t}`);
    });
    console.log(
        f.stage === 'plotted-twice'
            ? `    => ${f.name} is on the plot more than once.`
            : `    => ${f.name} is neither on the plot nor named in the error notice.`,
    );
}
for (const cause of Object.keys(known))
    if (!byCause.has(cause)) {
        exitCode = 1;
        console.log(
            `\nNO LONGER FAILS: ${cause}. If this change fixed it, delete it from known-findings.json.`,
        );
    }
console.log(
    exitCode
        ? '\nRESULT: the outcome changed. See the entries above.'
        : byCause.size
          ? `\nRESULT: only the ${byCause.size} known findings fail. Nothing new.`
          : '\nRESULT: every opened file is plotted once or named in the error notice.',
);
process.exit(exitCode);
