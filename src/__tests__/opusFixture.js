// ------------- 合成 OPUS バイト列ビルダー -------------
// OPUS フォーマット仕様（brukeropus 参考）:
//   0..3   magic = 0x0A 0x0A 0xFE 0xFE
//   4..11  version (float64)
//   12..15 directory_start (int32)
//   16..19 max_blocks (int32)
//   20..23 num_blocks (int32)
//   以降は任意レイアウト。directory_start が directory block を指す。
//
// directory block は (type_int, size_in_words, start_byte) を num_blocks 個並べる。
// size_in_words は int32 単位 (= bytes / 4)。
//
// block_type の int32 エンコーディング (LSB から):
//   bits 0-1   = t[0]
//   bits 2-3   = t[1]
//   bits 4-9   = t[2]
//   bits 10-16 = t[3]
//   bits 17-18 = t[4]
//   bits 19-21 = t[5]

const encodeBlockType = (t) =>
    (t[0] & 0x3) |
    ((t[1] & 0x3) << 2) |
    ((t[2] & 0x3f) << 4) |
    ((t[3] & 0x7f) << 10) |
    ((t[4] & 0x3) << 17) |
    ((t[5] & 0x7) << 19);

// パラメータブロック 1 エントリを Uint8Array で組み立てる
// dtype_code: 0=int32, 1=float64, 2+=string
const buildParamEntry = (key, dtype, value) => {
    if (key.length !== 3) throw new Error('key must be 3 chars');
    const enc = new TextEncoder();
    let valBytes;
    let valSizeWords; // val_size は int16 で「2 で乗算前」の値、後で *2 して byte 数になる
    if (dtype === 0) {
        valBytes = new Uint8Array(4);
        new DataView(valBytes.buffer).setInt32(0, value, true);
        valSizeWords = 2; // 4 bytes / 2
    } else if (dtype === 1) {
        valBytes = new Uint8Array(8);
        new DataView(valBytes.buffer).setFloat64(0, value, true);
        valSizeWords = 4; // 8 bytes / 2
    } else {
        // 文字列。終端 \0 を含めて偶数バイトに揃える
        const raw = enc.encode(value);
        let total = raw.length + 1; // \0 終端
        if (total % 2 !== 0) total += 1;
        valBytes = new Uint8Array(total);
        valBytes.set(raw, 0);
        valSizeWords = total / 2;
    }
    const entry = new Uint8Array(8 + valBytes.length);
    entry.set(enc.encode(key), 0);
    entry[3] = 0; // 予約バイト
    new DataView(entry.buffer).setInt16(4, dtype, true);
    new DataView(entry.buffer).setInt16(6, valSizeWords, true);
    entry.set(valBytes, 8);
    return entry;
};

export const buildParamBlock = (entries) => {
    const parts = entries.map(([k, t, v]) => buildParamEntry(k, t, v));
    const endMarker = new Uint8Array(8);
    endMarker.set(new TextEncoder().encode('END'), 0);
    parts.push(endMarker);
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
        out.set(p, off);
        off += p.length;
    }
    return out;
};

// Float32 データ配列をブロック化
export const buildDataBlock = (values) => {
    const buf = new ArrayBuffer(values.length * 4);
    const view = new DataView(buf);
    for (let i = 0; i < values.length; i++)
        view.setFloat32(i * 4, values[i], true);
    return new Uint8Array(buf);
};

// STRUCT_3D_INFO の各フィールド (key, fmt) — opusParser.js と同期
const STRUCT_3D_INFO_TEST = [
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
export const INFO_BYTES = STRUCT_3D_INFO_TEST.reduce(
    (s, [, f]) => s + (f === 'i' ? 4 : 8),
    0,
);

// Series ブロック構築
//   header(24): version, num_blocks, offset, data_size, info_size, store_count
//   store_table: store_count × (2 int32) = 8 byte/entry
//   sub-blocks: (spectrum_data_size + info_size) × num_blocks
export const buildSeriesBlock = (spectraList, infoOverrides = []) => {
    // spectraList: [{ y: number[] }, ...]
    const num = spectraList.length;
    const npt = spectraList[0].y.length;
    const dataSize = npt * 4;
    const infoSize = INFO_BYTES;
    const storeCount = 0;
    const headerBytes = 24;
    const subOffset = headerBytes + storeCount * 8; // store_table 直後から
    const total = subOffset + (dataSize + infoSize) * num;

    const buf = new ArrayBuffer(total);
    const view = new DataView(buf);
    view.setInt32(0, 0, true); // version
    view.setInt32(4, num, true); // num_blocks
    view.setInt32(8, subOffset, true); // offset
    view.setInt32(12, dataSize, true); // data_size
    view.setInt32(16, infoSize, true); // info_size
    view.setInt32(20, storeCount, true); // store_count

    let off = subOffset;
    for (let i = 0; i < num; i++) {
        // spectrum
        for (let j = 0; j < npt; j++) {
            view.setFloat32(off + j * 4, spectraList[i].y[j], true);
        }
        off += dataSize;
        // info block
        const overrides = infoOverrides[i] || {};
        let p = off;
        for (const [key, fmt] of STRUCT_3D_INFO_TEST) {
            const v = overrides[key] ?? 0;
            if (fmt === 'i') {
                view.setInt32(p, v, true);
                p += 4;
            } else {
                view.setFloat64(p, v, true);
                p += 8;
            }
        }
        off += infoSize;
    }
    return new Uint8Array(buf);
};

// 与えられた block 群を含む完全な OPUS ファイルを構築
// blocks: [{ type: [6 ints], bytes: Uint8Array }]
export const buildOpusFile = (blocks) => {
    // size は 4 の倍数に揃える必要あり（size_in_words = size/4）
    const padded = blocks.map((b) => {
        const rem = b.bytes.length % 4;
        if (rem === 0) return b;
        const pad = new Uint8Array(b.bytes.length + (4 - rem));
        pad.set(b.bytes, 0);
        return { ...b, bytes: pad };
    });

    // directory block を構築するため、各ブロックの start を先に決める
    // レイアウト: header(24) + data blocks + directory
    const HEADER = 24;
    const offsets = [];
    let cur = HEADER;
    for (const b of padded) {
        offsets.push(cur);
        cur += b.bytes.length;
    }
    const directoryStart = cur;
    // directory block 本体: 各 (type_int, size_in_words, start) と末尾の directory 自身のエントリ
    const dirEntries = padded.length + 1; // 自己エントリ含む
    const directorySize = dirEntries * 12;
    const dirBytes = new Uint8Array(directorySize);
    const dirView = new DataView(dirBytes.buffer);
    for (let i = 0; i < padded.length; i++) {
        dirView.setInt32(i * 12, encodeBlockType(padded[i].type), true);
        dirView.setInt32(i * 12 + 4, padded[i].bytes.length / 4, true);
        dirView.setInt32(i * 12 + 8, offsets[i], true);
    }
    // 末尾に directory 自身のエントリ
    const dirSelfOffset = padded.length * 12;
    dirView.setInt32(dirSelfOffset, encodeBlockType([0, 0, 0, 13, 0, 0]), true);
    dirView.setInt32(dirSelfOffset + 4, directorySize / 4, true);
    dirView.setInt32(dirSelfOffset + 8, directoryStart, true);

    const totalSize = directoryStart + directorySize;
    const out = new Uint8Array(totalSize);
    const outView = new DataView(out.buffer);
    // header
    out[0] = 0x0a;
    out[1] = 0x0a;
    out[2] = 0xfe;
    out[3] = 0xfe;
    outView.setFloat64(4, 7.5, true); // version
    outView.setInt32(12, directoryStart, true);
    outView.setInt32(16, dirEntries, true); // max_blocks
    outView.setInt32(20, dirEntries, true); // num_blocks
    // data blocks
    for (let i = 0; i < padded.length; i++)
        out.set(padded[i].bytes, offsets[i]);
    // directory
    out.set(dirBytes, directoryStart);
    return out.buffer;
};

// buildOpusFile の出力の目次（ファイル末尾）に項目を書き足す
// entries: [{ type: [6 ints], sizeWords, start }]
export const withExtraDirEntries = (buffer, entries) => {
    const src = new Uint8Array(buffer);
    const out = new Uint8Array(src.length + entries.length * 12);
    out.set(src, 0);
    const v = new DataView(out.buffer);
    entries.forEach((e, i) => {
        const off = src.length + i * 12;
        v.setInt32(off, encodeBlockType(e.type), true);
        v.setInt32(off + 4, e.sizeWords, true);
        v.setInt32(off + 8, e.start, true);
    });
    const numBlocks = v.getInt32(20, true) + entries.length;
    v.setInt32(16, numBlocks, true);
    v.setInt32(20, numBlocks, true);
    return out.buffer;
};

// 最小の OPUS ファイル（波数軸の Reflectance と Sample Spectrum の 2 本）
export const opusWithTwoSpectra = () => {
    const status = buildParamBlock([
        ['fxv', 1, 4000],
        ['lxv', 1, 2000],
        ['npt', 0, 3],
        ['dpf', 0, 1],
        ['dxu', 2, 'WN'],
        ['csf', 1, 1],
    ]);
    return buildOpusFile([
        { type: [3, 0, 0, 12, 0, 0], bytes: buildDataBlock([0.25, 0.5, 0.75]) },
        { type: [3, 0, 1, 12, 0, 0], bytes: status },
        { type: [3, 1, 0, 1, 0, 0], bytes: buildDataBlock([5, 6, 7]) },
        { type: [3, 1, 1, 1, 0, 0], bytes: status },
    ]);
};
