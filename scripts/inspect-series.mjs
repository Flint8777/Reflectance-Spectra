// Series データブロックの中身をダンプ
import fs from 'node:fs';

const STRUCT_3D_INFO = [
    ['nss', 'i'],
    ['nsr', 'i'],
    ['nsn', 'i'],
    ['npt', 'i'],
    ['gfw', 'i'],
    ['gbw', 'i'],
    ['bfw', 'i'],
    ['bbw', 'i'],
    ['hfl', 'd'],
    ['lfl', 'd'],
    ['hff', 'd'],
    ['lff', 'd'],
    ['filter_size', 'i'],
    ['filter_type', 'i'],
    ['fxv', 'd'],
    ['lxv', 'd'],
    ['mny', 'd'],
    ['mxy', 'd'],
    ['csf', 'd'],
    ['pka', 'd'],
    ['pra', 'd'],
    ['pkl', 'i'],
    ['prl', 'i'],
    ['srt', 'd'],
    ['ert', 'd'],
];
const INFO_SIZE_BYTES = STRUCT_3D_INFO.reduce(
    (s, [, f]) => s + (f === 'i' ? 4 : 8),
    0,
);

const fp = process.argv[2];
const blockStart = parseInt(process.argv[3], 10);
const blockSize = parseInt(process.argv[4], 10);

if (!fp || !blockStart || !blockSize) {
    console.error(
        'Usage: node scripts/inspect-series.mjs <file> <blockStart> <blockSize>',
    );
    process.exit(1);
}

const buf = fs.readFileSync(fp);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const view = new DataView(ab);

// Series ヘッダ: 6 int32
const version = view.getInt32(blockStart + 0, true);
const numBlocks = view.getInt32(blockStart + 4, true);
const offset = view.getInt32(blockStart + 8, true);
const dataSize = view.getInt32(blockStart + 12, true);
const infoSize = view.getInt32(blockStart + 16, true);
const storeTableCount = view.getInt32(blockStart + 20, true);

console.log(
    `Series header: version=${version}  num_blocks=${numBlocks}  offset=${offset}  data_size=${dataSize}  info_size=${infoSize}  store_count=${storeTableCount}`,
);
console.log(`(STRUCT_3D_INFO total bytes = ${INFO_SIZE_BYTES})`);

// 各サブブロックの info を出す
console.log('\nPer-spectrum metadata:');
let off = offset;
for (let i = 0; i < numBlocks; i++) {
    if (off + dataSize + infoSize > blockSize) {
        console.log(`  [${i}] EOF reached`);
        break;
    }
    const info = {};
    let p = blockStart + off + dataSize;
    for (const [key, fmt] of STRUCT_3D_INFO) {
        if (fmt === 'i') {
            info[key] = view.getInt32(p, true);
            p += 4;
        } else {
            info[key] = view.getFloat64(p, true);
            p += 8;
        }
    }
    console.log(
        `  [${i}] npt=${info.npt}  fxv=${info.fxv?.toFixed(4)}  lxv=${info.lxv?.toFixed(4)}  mny=${info.mny?.toExponential(3)}  mxy=${info.mxy?.toExponential(3)}  srt=${info.srt?.toFixed(4)}  ert=${info.ert?.toFixed(4)}  nss=${info.nss}`,
    );
    off += dataSize + infoSize;
}
