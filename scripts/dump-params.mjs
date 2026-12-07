// 全パラメータブロックの中身をダンプして位置情報 (3DX/3DY/3DZ 等) を探す
import fs from 'node:fs';

const _MAGIC = [0x0a, 0x0a, 0xfe, 0xfe];
const decodeBlockType = (n) => [
    n & 3,
    (n >> 2) & 3,
    (n >> 4) & 0x3f,
    (n >> 10) & 0x7f,
    (n >> 17) & 3,
    (n >> 19) & 7,
];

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
        params[key] = val;
        loc += valSize + 8;
    }
    return params;
};

const fp = process.argv[2];
if (!fp) {
    console.error('Usage: node scripts/dump-params.mjs <file>');
    process.exit(1);
}

const buf = fs.readFileSync(fp);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const view = new DataView(ab);
const dirStart = view.getInt32(12, true);
const numBlocks = view.getInt32(20, true);

console.log(`File: ${fp}\n`);

for (let i = 0; i < numBlocks; i++) {
    const off = dirStart + i * 12;
    const typeInt = view.getInt32(off, true);
    const size = view.getInt32(off + 4, true) * 4;
    const start = view.getInt32(off + 8, true);
    if (start <= 0) break;
    const type = decodeBlockType(typeInt);
    const isParam =
        type[2] > 0 ||
        (type[0] === 0 &&
            type[1] === 0 &&
            type[2] === 0 &&
            type[3] === 0 &&
            type[4] === 0 &&
            type[5] === 1);
    if (!isParam) continue;
    console.log(
        `--- Block #${i} type=(${type.join(',')}) size=${size} start=${start} ---`,
    );
    const params = parseParams(view, start, size);
    const keys = Object.keys(params).sort();
    for (const k of keys) {
        const v = params[k];
        const vstr = typeof v === 'number' ? v.toString() : `"${v}"`;
        // 位置っぽいキーは強調
        const tag = /^3D[XYZ]$|POS|XYZ|GAL|VEL|VIB/i.test(k) ? ' ★' : '';
        console.log(`  ${k} = ${vstr}${tag}`);
    }
    console.log('');
}
