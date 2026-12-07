// OPUS パーサ出力と OPUS ソフト純正の DPT エクスポートを点ごとに比較する
// 使い方: node scripts/compare-dpt.mjs <opus-file> <dpt-file>
import fs from 'node:fs';
import { parseOpusBuffer } from '../src/opusParser.js';

const [opusPath, dptPath] = process.argv.slice(2);
if (!opusPath || !dptPath) {
    console.error('Usage: node scripts/compare-dpt.mjs <opus> <dpt>');
    process.exit(1);
}

const buf = fs.readFileSync(opusPath);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const parsed = parseOpusBuffer(ab);
if (!parsed) {
    console.error('Not an OPUS file');
    process.exit(1);
}

const dptText = fs.readFileSync(dptPath, 'utf-8');
const dptRows = dptText
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
        const [x, y] = l.split(/[,\s]+/).map(Number);
        return { x, y };
    });

console.log(`Parsed ${parsed.spectra.length} spectra from OPUS`);
for (const s of parsed.spectra) {
    console.log(
        `  [${s.key}] ${s.label}  npt=${s.npt}  dxu=${s.dxu}  x: ${s.x[0]?.toFixed(6)}..${s.x[s.x.length - 1]?.toFixed(6)}`,
    );
}
console.log(
    `\nDPT rows: ${dptRows.length}  x: ${dptRows[0]?.x.toFixed(6)}..${dptRows[dptRows.length - 1]?.x.toFixed(6)}`,
);

// 行数一致するスペクトルを自動選択（複数あれば各々比較）
for (const s of parsed.spectra) {
    if (s.npt !== dptRows.length) continue;
    console.log(
        `\n=== Comparing spectrum [${s.key}] (npt=${s.npt}) vs DPT ===`,
    );
    let maxDx = 0,
        maxDy = 0,
        sumDy = 0;
    let argMaxDx = -1,
        argMaxDy = -1;
    for (let i = 0; i < s.npt; i++) {
        const dx = Math.abs(s.x[i] - dptRows[i].x);
        const dy = Math.abs(s.y[i] - dptRows[i].y);
        if (dx > maxDx) {
            maxDx = dx;
            argMaxDx = i;
        }
        if (dy > maxDy) {
            maxDy = dy;
            argMaxDy = i;
        }
        sumDy += dy;
    }
    console.log(`  max |Δx| = ${maxDx.toExponential(3)} at i=${argMaxDx}`);
    console.log(`  max |Δy| = ${maxDy.toExponential(3)} at i=${argMaxDy}`);
    console.log(`  mean |Δy| = ${(sumDy / s.npt).toExponential(3)}`);
    console.log('  sample comparison (first 3 and last 2):');
    for (const i of [0, 1, 2, s.npt - 2, s.npt - 1]) {
        console.log(
            `    i=${i}  parser: (${s.x[i].toFixed(6)}, ${s.y[i].toFixed(8)})  dpt: (${dptRows[i].x.toFixed(6)}, ${dptRows[i].y.toFixed(8)})`,
        );
    }
}
