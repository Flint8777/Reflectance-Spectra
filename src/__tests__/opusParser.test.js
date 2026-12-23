import { describe, expect, it } from 'vitest';
import { isOpusMagic, parseOpusBuffer } from '../opusParser.js';
import {
    buildDataBlock,
    buildOpusFile,
    buildParamBlock,
    buildSeriesBlock,
    INFO_BYTES,
    withExtraDirEntries,
} from './opusFixture.js';

describe('isOpusMagic', () => {
    it('マジックバイトを検出する', () => {
        const buf = new Uint8Array([0x0a, 0x0a, 0xfe, 0xfe, 0, 0, 0, 0]).buffer;
        expect(isOpusMagic(buf)).toBe(true);
    });

    it('非 OPUS バイト列は拒否する', () => {
        const buf = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
        expect(isOpusMagic(buf)).toBe(false);
    });

    it('4 バイト未満は false を返す', () => {
        const buf = new Uint8Array([0x0a, 0x0a]).buffer;
        expect(isOpusMagic(buf)).toBe(false);
    });
});

describe('parseOpusBuffer', () => {
    it('マジックなしのバッファでは null を返す', () => {
        const buf = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
        expect(parseOpusBuffer(buf)).toBeNull();
    });

    it('1 つの Reflectance ブロックを抽出できる', () => {
        const yValues = [0.1, 0.2, 0.3, 0.4];
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0], // Reflectance
            bytes: buildDataBlock(yValues),
        };
        const statusBlock = {
            type: [0, 0, 1, 12, 0, 0], // Data Parameters for Reflectance
            bytes: buildParamBlock([
                ['fxv', 1, 4000.0],
                ['lxv', 1, 1000.0],
                ['npt', 0, yValues.length],
                ['dpf', 0, 1],
                ['dxu', 2, 'WN'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result).not.toBeNull();
        expect(result.spectra).toHaveLength(1);
        const s = result.spectra[0];
        expect(s.key).toBe('r');
        expect(s.label).toMatch(/Reflectance/);
        expect(s.dxu).toBe('WN');
        expect(s.npt).toBe(4);
        expect(s.x).toHaveLength(4);
        // linspace(4000, 1000, 4) = [4000, 3000, 2000, 1000]
        expect(s.x[0]).toBeCloseTo(4000, 5);
        expect(s.x[3]).toBeCloseTo(1000, 5);
        expect(s.x[1]).toBeCloseTo(3000, 5);
        expect(s.y).toHaveLength(4);
        expect(s.y[0]).toBeCloseTo(0.1, 5);
        expect(s.y[3]).toBeCloseTo(0.4, 5);
    });

    it('CSF を適用して y をスケールする', () => {
        const yValues = [1.0, 2.0, 3.0];
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock(yValues),
        };
        const statusBlock = {
            type: [0, 0, 1, 12, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 3.0],
                ['npt', 0, 3],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 2.5],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra[0].y[0]).toBeCloseTo(2.5, 5);
        expect(result.spectra[0].y[1]).toBeCloseTo(5.0, 5);
        expect(result.spectra[0].y[2]).toBeCloseTo(7.5, 5);
    });

    it('複数のデータブロック (Absorbance + Transmittance) を別スペクトルとして返す', () => {
        const a = {
            type: [0, 0, 0, 4, 0, 0], // Absorbance
            bytes: buildDataBlock([0.5, 0.6]),
        };
        const aStatus = {
            type: [0, 0, 1, 4, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 2000.0],
                ['lxv', 1, 1000.0],
                ['npt', 0, 2],
                ['dpf', 0, 1],
                ['dxu', 2, 'WN'],
                ['csf', 1, 1.0],
            ]),
        };
        const t = {
            type: [0, 0, 0, 5, 0, 0], // Transmittance
            bytes: buildDataBlock([0.9, 0.8]),
        };
        const tStatus = {
            type: [0, 0, 1, 5, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 2000.0],
                ['lxv', 1, 1000.0],
                ['npt', 0, 2],
                ['dpf', 0, 1],
                ['dxu', 2, 'WN'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([a, aStatus, t, tStatus]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(2);
        const keys = result.spectra.map((s) => s.key).sort();
        expect(keys).toEqual(['a', 't']);
    });

    it('NPT より長いデータブロックは NPT に切り詰める', () => {
        const yValues = [0.1, 0.2, 0.3, 0.99, 0.99]; // 5 個格納、npt=3
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock(yValues),
        };
        const statusBlock = {
            type: [0, 0, 1, 12, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 3.0],
                ['npt', 0, 3],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra[0].y).toHaveLength(3);
        expect(result.spectra[0].y[2]).toBeCloseTo(0.3, 5);
    });

    it('同一 type の data/status が WN/MI で重複保存されているとき npt 一致で正しくペアリングする', () => {
        // 実 OPUS パターン: Sample channel が WN ベース (短) と MI ベース (長) で別々のブロックに保存される
        // type tuple は完全同一 (3,1,0,1,0,0) なので type マッチだけだと 2×2=4 通り誤組み合わせ
        const dataWN = {
            type: [3, 1, 0, 1, 0, 0],
            bytes: buildDataBlock([1.0, 2.0, 3.0]), // 3 点
        };
        const dataMI = {
            type: [3, 1, 0, 1, 0, 0],
            bytes: buildDataBlock([10.0, 20.0, 30.0, 40.0, 50.0]), // 5 点
        };
        const statusWN = {
            type: [3, 1, 1, 1, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 10000.0],
                ['lxv', 1, 5000.0],
                ['npt', 0, 3],
                ['dpf', 0, 1],
                ['dxu', 2, 'WN'],
                ['csf', 1, 1.0],
                ['mny', 1, 1.0],
                ['mxy', 1, 3.0],
            ]),
        };
        const statusMI = {
            type: [3, 1, 1, 1, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 5.0],
                ['npt', 0, 5],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
                ['mny', 1, 10.0],
                ['mxy', 1, 50.0],
            ]),
        };
        const buf = buildOpusFile([dataWN, statusWN, dataMI, statusMI]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(2);
        // WN ペア: 3 点、x は cm⁻¹ 範囲
        const wn = result.spectra.find((s) => s.dxu === 'WN');
        expect(wn).toBeDefined();
        expect(wn.npt).toBe(3);
        expect(wn.y).toHaveLength(3);
        expect(wn.x[0]).toBeCloseTo(10000, 5);
        // MI ペア: 5 点、x は μm 範囲
        const mi = result.spectra.find((s) => s.dxu === 'MI');
        expect(mi).toBeDefined();
        expect(mi.npt).toBe(5);
        expect(mi.y).toHaveLength(5);
        expect(mi.x[0]).toBeCloseTo(1, 5);
        expect(mi.x[4]).toBeCloseTo(5, 5);
    });

    it('Series データブロック (type[5]==2) を各 time slice として展開する', () => {
        // 3 点 × npt=2 の Reflectance Series
        const series = buildSeriesBlock(
            [{ y: [0.1, 0.2] }, { y: [0.3, 0.4] }, { y: [0.5, 0.6] }],
            [
                { npt: 2, fxv: 1.0, lxv: 2.0, csf: 1, srt: 100.0, ert: 130.0 },
                { npt: 2, fxv: 1.0, lxv: 2.0, csf: 1, srt: 150.0, ert: 180.0 },
                { npt: 2, fxv: 1.0, lxv: 2.0, csf: 1, srt: 200.0, ert: 230.0 },
            ],
        );
        const seriesBlock = {
            type: [3, 3, 0, 12, 0, 2], // Ratioed/Reflectance/(Series)
            bytes: series,
        };
        // Series 用 status (type[5]==2, type[2]==1)
        const statusBlock = {
            type: [3, 3, 1, 12, 0, 2],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 2.0],
                ['npt', 0, 2],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([seriesBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(3);
        for (const s of result.spectra) {
            expect(s.key).toBe('r'); // Ratioed Reflectance
            expect(s.dxu).toBe('MI');
            expect(s.npt).toBe(2);
            expect(s.x).toHaveLength(2);
            expect(s.seriesTotal).toBe(3);
        }
        // 順序とインデックス
        expect(result.spectra[0].seriesIndex).toBe(0);
        expect(result.spectra[1].seriesIndex).toBe(1);
        expect(result.spectra[2].seriesIndex).toBe(2);
        // 時刻情報: srt と timeRelative
        expect(result.spectra[0].srt).toBeCloseTo(100, 5);
        expect(result.spectra[0].timeRelative).toBeCloseTo(0, 5);
        expect(result.spectra[1].timeRelative).toBeCloseTo(50, 5); // 150 - 100
        expect(result.spectra[2].timeRelative).toBeCloseTo(100, 5); // 200 - 100
        // y データ
        expect(result.spectra[0].y).toEqual(
            [0.1, 0.2].map((v) => expect.closeTo(v, 5)),
        );
        expect(result.spectra[1].y[0]).toBeCloseTo(0.3, 5);
        expect(result.spectra[2].y[1]).toBeCloseTo(0.6, 5);
    });

    it('Compact データブロック (type[5]==4) は末尾 npt 個を実データとして読む', () => {
        // Compact 形式: [先頭プレフィックスバイト...][末尾に実 float32 配列]
        // ここでは prefix 5 個 + actual_y 3 個 = 計 8 floats のブロックを作る
        const prefix = [99, 99, 99, 99, 99]; // 5 個のダミー prefix（メタデータの代わり）
        const actualY = [10.0, 20.0, 30.0];
        const allValues = [...prefix, ...actualY]; // ブロック全体は 8 floats
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 4], // Reflectance + (Compact)
            bytes: buildDataBlock(allValues),
        };
        const statusBlock = {
            type: [0, 0, 1, 12, 0, 4],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 3.0],
                ['npt', 0, 3],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(1);
        const s = result.spectra[0];
        expect(s.y).toHaveLength(3);
        // 末尾 3 個が読まれるべき: prefix の 99 が出てきたら誤り
        expect(s.y[0]).toBeCloseTo(10.0, 5);
        expect(s.y[1]).toBeCloseTo(20.0, 5);
        expect(s.y[2]).toBeCloseTo(30.0, 5);
        // brukeropus 互換: Compact は key/label に識別子を付ける
        expect(s.key).toBe('r_c');
        expect(s.label).toMatch(/\(Compact\)/);
    });

    it('data 長 < status.npt のペアは無効として除外する', () => {
        // 短い data + 大きい npt の status のみ → data は不足するので spectrum 化しない
        const data = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock([0.1, 0.2]), // 2 点しかない
        };
        const status = {
            type: [0, 0, 1, 12, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 5.0],
                ['npt', 0, 5], // 5 点要求
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([data, status]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(0);
    });

    it('Sample 単一チャンネル (sm) を識別する', () => {
        // type[1]=1 (Sample), type[3]=1 (Spectrum) → key='sm'
        const dataBlock = {
            type: [0, 1, 0, 1, 0, 0],
            bytes: buildDataBlock([100.0, 200.0]),
        };
        const statusBlock = {
            type: [0, 1, 1, 1, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 2000.0],
                ['lxv', 1, 1000.0],
                ['npt', 0, 2],
                ['dpf', 0, 1],
                ['dxu', 2, 'WN'],
                ['csf', 1, 1.0],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const result = parseOpusBuffer(buf);
        expect(result.spectra).toHaveLength(1);
        expect(result.spectra[0].key).toBe('sm');
    });
});

describe('parseOpusBuffer: 壊れた・細工されたファイル', () => {
    it('パラメータの値サイズが負でも止まらずに戻る', () => {
        // 'ABC' dtype=0 val_size=-4 語（-8 バイト）のエントリ。読み位置が進まず無限ループになっていた
        const bad = new Uint8Array(16);
        bad.set(new TextEncoder().encode('ABC'), 0);
        const bv = new DataView(bad.buffer);
        bv.setInt16(4, 0, true);
        bv.setInt16(6, -4, true);
        bv.setInt32(8, 1, true);
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock([0.1, 0.2]),
        };
        const statusBlock = { type: [0, 0, 1, 12, 0, 0], bytes: bad };
        const result = parseOpusBuffer(buildOpusFile([dataBlock, statusBlock]));
        expect(result.spectra).toHaveLength(0);
    });

    it('Series の data_size と info_size が 0 なら展開しない', () => {
        // 歩幅 0 だと読み位置が進まず、num_blocks の数だけ空のスペクトルを積んでいた
        const header = new Uint8Array(24 + INFO_BYTES);
        const hv = new DataView(header.buffer);
        hv.setInt32(4, 100000, true); // num_blocks
        hv.setInt32(8, 24, true); // offset
        hv.setInt32(12, 0, true); // data_size
        hv.setInt32(16, 0, true); // info_size
        const seriesBlock = { type: [3, 3, 0, 12, 0, 2], bytes: header };
        const statusBlock = {
            type: [3, 3, 1, 12, 0, 2],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 2.0],
                ['npt', 0, 2],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const result = parseOpusBuffer(
            buildOpusFile([seriesBlock, statusBlock]),
        );
        expect(result.spectra).toHaveLength(0);
    });

    it('Series の npt がデータの点数より多ければ展開しない', () => {
        // npt でそのまま配列を確保していたので、巨大な npt でメモリを使い切れた
        const series = buildSeriesBlock(
            [{ y: [0.1, 0.2] }, { y: [0.3, 0.4] }],
            [{ npt: 2 }, { npt: 2 }],
        );
        const seriesBlock = { type: [3, 3, 0, 12, 0, 2], bytes: series };
        const statusBlock = {
            type: [3, 3, 1, 12, 0, 2],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 2.0],
                ['npt', 0, 1000],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
                ['csf', 1, 1.0],
            ]),
        };
        const result = parseOpusBuffer(
            buildOpusFile([seriesBlock, statusBlock]),
        );
        expect(result.spectra).toHaveLength(0);
    });

    it('目次に同じデータブロックが何度も載っていても 1 本だけ返す', () => {
        // 重複した項目ごとにスペクトルを作り直していたので、小さなファイルでメモリを使い切れた
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock([0.1, 0.2, 0.3]),
        };
        const statusBlock = {
            type: [0, 0, 1, 12, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 3.0],
                ['npt', 0, 3],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
            ]),
        };
        const buf = buildOpusFile([dataBlock, statusBlock]);
        const dup = Array.from({ length: 50 }, () => ({
            type: dataBlock.type,
            sizeWords: 3,
            start: 24,
        }));
        const result = parseOpusBuffer(withExtraDirEntries(buf, dup));
        expect(result.spectra).toHaveLength(1);
    });

    it('重なり合うデータブロックで点数がファイルの大きさを超えるなら例外にする', () => {
        // 開始位置を 4 バイトずつずらした項目でも、同じバイト列を何度も読ませられる
        const N = 2000;
        const K = 40;
        const dataBlock = {
            type: [0, 0, 0, 12, 0, 0],
            bytes: buildDataBlock(Array.from({ length: N }, (_, i) => i)),
        };
        const statusBlocks = Array.from({ length: K }, (_, i) => ({
            type: [0, 0, 1, 12, 0, 0],
            bytes: buildParamBlock([
                ['fxv', 1, 1.0],
                ['lxv', 1, 2.0],
                ['npt', 0, N - i],
                ['dpf', 0, 1],
                ['dxu', 2, 'MI'],
            ]),
        }));
        const buf = buildOpusFile([dataBlock, ...statusBlocks]);
        const overlapping = Array.from({ length: K - 1 }, (_, j) => ({
            type: dataBlock.type,
            sizeWords: N - (j + 1),
            start: 24 + 4 * (j + 1),
        }));
        expect(() =>
            parseOpusBuffer(withExtraDirEntries(buf, overlapping)),
        ).toThrow();
    });
});
