// OPUS ファイルのブロック構造を詳細出力するデバッグスクリプト
// 使い方: node scripts/inspect-opus.mjs <file>
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = [0x0a, 0x0a, 0xfe, 0xfe];

const decodeBlockType = (typeInt) => [
    typeInt & 0x3,
    (typeInt >> 2) & 0x3,
    (typeInt >> 4) & 0x3f,
    (typeInt >> 10) & 0x7f,
    (typeInt >> 17) & 0x3,
    (typeInt >> 19) & 0x7,
];

const CODE_3 = {
    0: '-',
    1: 'Spectrum',
    2: 'Interferogram',
    3: 'Phase',
    4: 'Absorbance',
    5: 'Transmittance',
    6: 'Kubelka-Munk',
    7: 'Trace',
    11: 'Emission',
    12: 'Reflectance',
    13: 'Directory',
    14: 'Power',
    15: 'logR',
    16: 'ATR',
    17: 'Photoacoustic',
};
const CODE_1 = { 0: '-', 1: 'Sample', 2: 'Reference', 3: 'Ratioed' };
const CODE_2 = {
    0: '-',
    1: 'DataStatus',
    2: 'Instrument',
    3: 'Acquisition',
    4: 'FT',
    5: 'PlotDisplay',
    6: 'Optical',
    10: 'SampleOrigin',
    11: 'LabProcess',
};
const CODE_5 = {
    0: '-',
    1: 'Compound',
    2: '(Series)',
    3: 'MolStruct',
    4: '(Compact)',
    5: 'History/Report',
};

const decodeStr = (view, offset, size) => {
    const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, size);
    let end = bytes.indexOf(0);
    if (end === -1) end = bytes.length;
    let s = '';
    for (let i = 0; i < end; i++) s += String.fromCharCode(bytes[i]);
    return s;
};

const parseParams = (view, blockStart, blockSize) => {
    const params = {};
    let loc = 0;
    while (loc + 8 <= blockSize) {
        const k0 = view.getUint8(blockStart + loc);
        const k1 = view.getUint8(blockStart + loc + 1);
        const k2 = view.getUint8(blockStart + loc + 2);
        const key = String.fromCharCode(k0, k1, k2);
        if (key === 'END') break;
        const dtype = view.getInt16(blockStart + loc + 4, true);
        const valSize = view.getInt16(blockStart + loc + 6, true) * 2;
        let val;
        if (dtype === 0) val = view.getInt32(blockStart + loc + 8, true);
        else if (dtype === 1) val = view.getFloat64(blockStart + loc + 8, true);
        else val = decodeStr(view, blockStart + loc + 8, valSize);
        params[key.toLowerCase()] = val;
        loc += valSize + 8;
    }
    return params;
};

const fp = process.argv[2];
if (!fp) {
    console.error('Usage: node scripts/inspect-opus.mjs <file>');
    process.exit(1);
}

const buf = fs.readFileSync(fp);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const view = new DataView(ab);

// マジック確認
if (
    view.getUint8(0) !== MAGIC[0] ||
    view.getUint8(1) !== MAGIC[1] ||
    view.getUint8(2) !== MAGIC[2] ||
    view.getUint8(3) !== MAGIC[3]
) {
    console.log('Not an OPUS file');
    process.exit(0);
}

const version = view.getFloat64(4, true);
const directoryStart = view.getInt32(12, true);
const maxBlocks = view.getInt32(16, true);
const numBlocks = view.getInt32(20, true);

console.log(`File: ${path.basename(fp)} (${buf.length} bytes)`);
console.log(
    `  version=${version}  dir@${directoryStart}  max=${maxBlocks}  num=${numBlocks}`,
);
console.log('');

const blocks = [];
for (let i = 0; i < numBlocks; i++) {
    const off = directoryStart + i * 12;
    const typeInt = view.getInt32(off, true);
    const sizeWords = view.getInt32(off + 4, true);
    const start = view.getInt32(off + 8, true);
    if (start <= 0) break;
    blocks.push({
        idx: i,
        type: decodeBlockType(typeInt),
        size: sizeWords * 4,
        start,
    });
}

const fmtType = (t) => {
    const t3 = t[3] % 32;
    const channels = Math.floor(t[3] / 32) + 1;
    const parts = [];
    if (CODE_1[t[1]] && t[1] !== 0) parts.push(CODE_1[t[1]]);
    if (CODE_2[t[2]] && t[2] !== 0) parts.push(CODE_2[t[2]]);
    if (CODE_3[t3] && t3 !== 0) parts.push(CODE_3[t3]);
    if (CODE_5[t[5]] && t[5] !== 0) parts.push(CODE_5[t[5]]);
    if (channels > 1) parts.push(`${channels}ch`);
    return parts.join('/');
};

console.log('--- Directory ---');
for (const b of blocks) {
    const isDataStatus = b.type[2] === 1;
    const isData =
        b.type[2] === 0 &&
        b.type[3] !== 0 &&
        b.type[3] !== 13 &&
        b.type[5] !== 2 &&
        b.type[5] !== 5;
    const tag = isDataStatus ? '[STATUS]' : isData ? '[DATA]  ' : '[OTHER] ';
    console.log(
        `  ${tag} #${b.idx}  type=(${b.type.join(',')})  size=${b.size}B  start=${b.start}  ${fmtType(b.type)}`,
    );
}

console.log('\n--- Status block params (NPT/FXV/LXV/MNY/MXY/CSF/DXU) ---');
for (const b of blocks) {
    if (b.type[2] !== 1) continue;
    const p = parseParams(view, b.start, b.size);
    console.log(
        `  #${b.idx} (${b.type.join(',')}):  npt=${p.npt}  fxv=${p.fxv}  lxv=${p.lxv}  mny=${p.mny}  mxy=${p.mxy}  csf=${p.csf}  dxu=${p.dxu}`,
    );
}

console.log('\n--- Data blocks (size, count, min/max float32) ---');
for (const b of blocks) {
    const isData =
        b.type[2] === 0 &&
        b.type[3] !== 0 &&
        b.type[3] !== 13 &&
        b.type[5] !== 2 &&
        b.type[5] !== 5;
    if (!isData) continue;
    const count = b.size / 4;
    let mn = Infinity,
        mx = -Infinity;
    for (let i = 0; i < count; i++) {
        const v = view.getFloat32(b.start + i * 4, true);
        if (Number.isFinite(v)) {
            if (v < mn) mn = v;
            if (v > mx) mx = v;
        }
    }
    console.log(
        `  #${b.idx} (${b.type.join(',')}):  size=${b.size}B  count=${count}  min=${mn.toExponential(4)}  max=${mx.toExponential(4)}`,
    );
}

console.log('\n--- Type matching (data ↔ status) ---');
const dataBlocks = blocks.filter(
    (b) =>
        b.type[2] === 0 &&
        b.type[3] !== 0 &&
        b.type[3] !== 13 &&
        b.type[5] !== 2 &&
        b.type[5] !== 5,
);
const statusBlocks = blocks.filter((b) => b.type[2] === 1);
for (const d of dataBlocks) {
    const matches = statusBlocks.filter(
        (s) =>
            s.type[0] === d.type[0] &&
            s.type[1] === d.type[1] &&
            s.type[3] === d.type[3] &&
            s.type[4] === d.type[4] &&
            s.type[5] === d.type[5],
    );
    console.log(
        `  data #${d.idx} matches: [${matches.map((m) => `#${m.idx}`).join(', ')}]`,
    );
}
