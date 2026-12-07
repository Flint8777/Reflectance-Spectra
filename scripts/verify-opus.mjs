// 実 OPUS ファイルに対する opusParser.js の動作検証スクリプト
// 使い方: node scripts/verify-opus.mjs "<directory>"
import fs from 'node:fs';
import path from 'node:path';
import { isOpusMagic, parseOpusBuffer } from '../src/opusParser.js';

const dir = process.argv[2];
if (!dir) {
    console.error('Usage: node scripts/verify-opus.mjs <directory>');
    process.exit(1);
}

const files = fs.readdirSync(dir);
for (const f of files) {
    const fp = path.join(dir, f);
    const stat = fs.statSync(fp);
    if (!stat.isFile()) continue;
    const buf = fs.readFileSync(fp);
    // Node Buffer → ArrayBuffer
    const ab = buf.buffer.slice(
        buf.byteOffset,
        buf.byteOffset + buf.byteLength,
    );
    console.log(`=== ${f} (${stat.size} bytes) ===`);
    if (!isOpusMagic(ab)) {
        console.log('  NOT an OPUS file (magic mismatch)');
        continue;
    }
    try {
        const r = parseOpusBuffer(ab);
        if (!r) {
            console.log('  parse returned null');
            continue;
        }
        console.log('  version:', r.version);
        console.log('  spectra count:', r.spectra.length);
        for (const s of r.spectra) {
            const yMin = s.y.length ? Math.min(...s.y) : NaN;
            const yMax = s.y.length ? Math.max(...s.y) : NaN;
            console.log(
                '    [' +
                    s.key +
                    '] ' +
                    s.label +
                    ' | npt=' +
                    s.npt +
                    ' | dxu=' +
                    s.dxu +
                    ' | x: ' +
                    s.x[0]?.toFixed(2) +
                    ' .. ' +
                    s.x[s.x.length - 1]?.toFixed(2) +
                    ' | y: ' +
                    yMin.toFixed(4) +
                    ' .. ' +
                    yMax.toFixed(4),
            );
        }
    } catch (e) {
        console.log('  ERROR:', e.message);
    }
}
