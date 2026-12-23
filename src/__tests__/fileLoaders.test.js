import { describe, expect, it } from 'vitest';
import { PRESET_LABELS } from '../constants.js';
import {
    isOpusExtension,
    loadFile,
    loadTextFile,
    selectOpusSpectra,
} from '../lib/fileLoaders.js';

const reflectance = { presetSelected: 'wavelength-reflectance' };

describe('loadTextFile', () => {
    it('CSV: ヘッダー行があれば軸ラベル候補として返す', () => {
        const r = loadTextFile(
            'Wavelength,Reflectance\n1,0.1\n2,0.2\n',
            'a.csv',
            reflectance,
        );
        expect(r.items).toHaveLength(1);
        expect(r.items[0]).toMatchObject({
            x: [1, 2],
            y: [0.1, 0.2],
            name: 'a.csv',
            header: { xLabel: 'Wavelength', yLabel: 'Reflectance' },
            visible: true,
        });
        expect(r.labels).toBeUndefined();
    });

    it('CSV: ヘッダーが無ければ header は null', () => {
        const r = loadTextFile('1,0.1\n2,0.2\n', 'a.csv', reflectance);
        expect(r.items[0].header).toBeNull();
        expect(r.items[0].x).toEqual([1, 2]);
    });

    it('CSV: 反射スペクトルで nm を選んだときだけ μm に換算する', () => {
        const text = '1000,0.1\n2000,0.2\n';
        expect(
            loadTextFile(text, 'a.csv', { ...reflectance, unitOverride: 'nm' })
                .items[0].x,
        ).toEqual([1, 2]);
        expect(
            loadTextFile(text, 'a.csv', {
                presetSelected: 'auto',
                unitOverride: 'nm',
            }).items[0].x,
        ).toEqual([1000, 2000]);
    });

    it('CSV: 列名が整数でも 1 列目を x、2 列目を y にする', () => {
        const r = loadTextFile(
            'Wavelength,12,3\n1.0,0.5,0.7\n1.1,0.51,0.71\n',
            'a.csv',
            reflectance,
        );
        expect(r.items[0].x).toEqual([1.0, 1.1]);
        expect(r.items[0].y).toEqual([0.5, 0.51]);
        expect(r.items[0].header).toEqual({
            xLabel: 'Wavelength',
            yLabel: '12',
        });
    });

    it('CSV: 前書きに 1 列だけの行があっても 2 列目を y にする', () => {
        const r = loadTextFile(
            'Sample,Olivine\nBaseline corrected\nWavelength,Reflectance\n350,0.1\n360,0.2\n',
            'a.csv',
            reflectance,
        );
        expect(r.items[0].x).toEqual([350, 360]);
        expect(r.items[0].y).toEqual([0.1, 0.2]);
    });

    it('CSV: 空欄と Excel の末尾の空行を 0 として読まない', () => {
        const r = loadTextFile(
            'Wavelength,Reflectance\n1.0,0.5\n1.1,\n1.2, \n1.3,0.52\n,\n,\n',
            'a.csv',
            reflectance,
        );
        expect(r.items[0].x).toEqual([1.0, 1.3]);
        expect(r.items[0].y).toEqual([0.5, 0.52]);
    });

    it('CSV: ヘッダーが無く 1 行目の y が空欄でも、1 行目をヘッダーとみなさない', () => {
        const r = loadTextFile('1.0,\n1.1,0.5\n', 'a.csv', reflectance);
        expect(r.items[0].header).toBeNull();
        expect(r.items[0].x).toEqual([1.1]);
    });

    it('DPT: 空欄の y を次の列の値で埋めない', () => {
        const r = loadTextFile(
            '1.0,0.2\n1.1,,0.9\n1.2,0.3\n',
            'a.dpt',
            reflectance,
        );
        expect(r.items[0].x).toEqual([1.0, 1.2]);
        expect(r.items[0].y).toEqual([0.2, 0.3]);
    });

    it('ASC: 反射スペクトルで nm を選んだときだけ μm に換算する', () => {
        const text = '300 0.1\n305 0.2\n';
        expect(
            loadTextFile(text, 'a.asc', { ...reflectance, unitOverride: 'nm' })
                .items[0].x,
        ).toEqual([0.3, 0.305]);
        expect(
            loadTextFile(text, 'a.asc', {
                presetSelected: 'spacing-intensity',
                unitOverride: 'nm',
            }).items[0].x,
        ).toEqual([300, 305]);
    });

    it('CSV 以外の軸ラベル候補も { xLabel, yLabel } で返す', () => {
        const header = (text, name) =>
            loadTextFile(text, name, { presetSelected: 'auto' }).items[0]
                .header;
        const wavelength = {
            xLabel: 'Wavelength (μm)',
            yLabel: 'Reflectance',
        };
        expect(header('1.0,0.2\n', 'a.dpt')).toEqual(wavelength);
        expect(header('2\n500 0.1\n600 0.2\n', 'a.tab')).toEqual(wavelength);
        expect(header('10 100\n', 'a.asc')).toEqual({
            xLabel: '2θ (°)',
            yLabel: 'Intensity',
        });
    });

    it('DPT: プリセットの軸ラベルを返し、空なら何も返さない', () => {
        const r = loadTextFile('1.0,0.2\n1.5,0.3\n', 'a.dpt', reflectance);
        expect(r.items[0].x).toEqual([1.0, 1.5]);
        expect(r.labels).toBe(PRESET_LABELS['wavelength-reflectance']);
        expect(loadTextFile('# only comment\n', 'b.dpt', reflectance)).toEqual({
            items: [],
        });
    });

    it('ASC: XRD の軸ラベルを返す', () => {
        const r = loadTextFile('10 100\n20 200\n', 'a.asc', {
            presetSelected: 'spacing-intensity',
        });
        expect(r.items[0].y).toEqual([100, 200]);
        expect(r.labels).toBe(PRESET_LABELS['spacing-intensity']);
    });

    it('TAB: メタが無くても RELAB 形式と判定し、nm を μm に換算する', () => {
        const r = loadTextFile('2\n500 0.1\n600 0.2\n', 'x.tab', reflectance);
        expect(r.items[0].x).toEqual([0.5, 0.6]);
        expect(r.items[0].y).toEqual([0.1, 0.2]);
        expect(r.labels).toBe(PRESET_LABELS['wavelength-reflectance']);
    });

    it('TAB: 小数点の前の 0 が無い値と指数表記を読む', () => {
        const dot = loadTextFile(
            '  2\n 300.00 .865344 .016770\n 305.00 .871120 .015310\n',
            'a.tab',
            reflectance,
        );
        expect(dot.items[0].x).toEqual([0.3, 0.305]);
        expect(dot.items[0].y).toEqual([0.865344, 0.87112]);
        const exp = loadTextFile(
            '  2\n 350.0 0.31466 0.51E+03\n 360.0 0.32044 0.50E+03\n',
            'b.tab',
            reflectance,
        );
        expect(exp.items[0].y).toEqual([0.31466, 0.32044]);
    });

    it('XML: RELAB のメタを返し、トレースは作らない。その .tab はメタで読む', () => {
        const field = (name, loc, len) =>
            `<Field_Character><name>${name}</name>` +
            `<field_location unit="byte">${loc}</field_location>` +
            `<field_length unit="byte">${len}</field_length></Field_Character>`;
        const xml =
            '<root><file_name>X.tab</file_name><records>2</records>' +
            field('Wavelength', 1, 6) +
            field('Reflectance', 7, 6) +
            '</root>';
        const r = loadTextFile(xml, 'x.xml', reflectance);
        expect(r.items).toEqual([]);
        expect(r.relabMeta?.tabFileName).toBe('x.tab');

        const tab = loadTextFile(' 500.0 0.100\n 600.0 0.200\n', 'X.tab', {
            ...reflectance,
            relabMeta: { 'x.tab': r.relabMeta },
        });
        expect(tab.items[0].x).toEqual([0.5, 0.6]);
        expect(tab.items[0].y).toEqual([0.1, 0.2]);
    });

    it('InfraWin の温度ログ: 時間を 0 秒始まりにする', () => {
        const text = [
            'header',
            'This document contains measurement data of the following devices:',
            'No.\tDate\tSec. since 00:00\tTemperature',
            'unit row',
            '1\td\t100\t20.5',
            '2\td\t101.5\t21.0',
        ].join('\n');
        const r = loadTextFile(text, 't.txt', {
            presetSelected: 'time-temperature',
        });
        expect(r.items[0].x).toEqual([0, 1.5]);
        expect(r.items[0].y).toEqual([20.5, 21.0]);
        expect(r.labels).toBe(PRESET_LABELS['time-temperature']);
    });

    it('InfraWin の温度ログ: 温度の空欄を 0 として読まない', () => {
        const text = [
            'header',
            'This document contains measurement data of the following devices:',
            'No.\tDate\tSec. since 00:00\tTemperature',
            'unit row',
            '1\td\t100\t900',
            '2\td\t101\t',
            '3\td\t102\t905',
        ].join('\n');
        const r = loadTextFile(text, 't.txt', {
            presetSelected: 'time-temperature',
        });
        expect(r.items[0].x).toEqual([0, 2]);
        expect(r.items[0].y).toEqual([900, 905]);
    });

    it('1 点も読めなければ、どの形式でもトレースを返さない', () => {
        const empty = { items: [] };
        const load = (text, name) => loadTextFile(text, name, reflectance);
        expect(load('', 'a.txt')).toEqual(empty);
        expect(load('1.0,0.5\n1.1,0.51\n', 'comma.txt')).toEqual(empty);
        expect(load(' title\n 4.3e-002\n 3.9e-002\n', 'one.txt')).toEqual(
            empty,
        );
        expect(load('Wavelength,Reflectance\n', 'a.csv')).toEqual(empty);
        expect(load('um\ta\tb\n2.5\t0.1\t0.2\n', 'a.tab')).toEqual(empty);
        expect(load('10 1\n\u0000\u0001 2 3\n', 'bin.txt')).toEqual(empty);
    });

    it('その他の拡張子は空白区切り 2 列として読む', () => {
        expect(
            loadTextFile('1 2\n3 4\n', 'a.txt', reflectance).items[0],
        ).toMatchObject({ x: [1, 3], y: [2, 4], header: null });
    });
});

describe('selectOpusSpectra', () => {
    const sp = (key, dxu, extra = {}) => ({
        key,
        dxu,
        label: key.toUpperCase(),
        x: dxu === 'WN' ? [5000, 10000] : [2, 1],
        y: new Float32Array([0.1, 0.2]),
        ...extra,
    });

    it('反射スペクトルでは同じスペクトルの WN/MI 重複から MI を残す', () => {
        const out = selectOpusSpectra(
            [sp('r', 'WN'), sp('r', 'MI'), sp('t', 'PNT')],
            'a.0',
            'wavelength-reflectance',
        );
        expect(out).toHaveLength(1);
        expect(out[0].x).toEqual([2, 1]);
        expect(out[0].name).toBe('a.0');
        expect(out[0].y).toEqual([
            expect.closeTo(0.1, 6),
            expect.closeTo(0.2, 6),
        ]);
    });

    it('Auto でも重複をまとめ、cm⁻¹ を μm に換算する', () => {
        const both = selectOpusSpectra(
            [sp('r', 'WN'), sp('r', 'MI'), sp('t', 'PNT')],
            'a.0',
            'auto',
        );
        expect(both.map((o) => o.x)).toEqual([[2, 1]]);
        expect(both[0].header).toEqual({
            xLabel: 'Wavelength (μm)',
            yLabel: 'Reflectance',
        });
        const wn = selectOpusSpectra([sp('r', 'WN')], 'a.0', 'auto');
        expect(wn[0].x).toEqual([2, 1]);
    });

    it('WN しか無ければ μm に換算する', () => {
        const out = selectOpusSpectra(
            [sp('r', 'WN')],
            'a.0',
            'wavelength-reflectance',
        );
        expect(out[0].x).toEqual([2, 1]);
    });

    it('Series に較正済みがあれば raw チャンネルを非表示にし、名前に番号を付ける', () => {
        const out = selectOpusSpectra(
            [
                sp('r', 'MI', { seriesIndex: 0 }),
                sp('r', 'MI', { seriesIndex: 1 }),
                sp('sm', 'MI', { seriesIndex: 0 }),
            ],
            'a.0',
            'wavelength-reflectance',
        );
        expect(out.map((o) => o.name)).toEqual([
            'a.0 [R #1]',
            'a.0 [R #2]',
            'a.0 [SM #1]',
        ]);
        expect(out.map((o) => o.visible)).toEqual([true, true, false]);
    });
});

describe('loadFile', () => {
    it('数字だけの拡張子と .opus を OPUS として扱う', () => {
        expect(isOpusExtension('0')).toBe(true);
        expect(isOpusExtension('0001')).toBe(true);
        expect(isOpusExtension('opus')).toBe(true);
        expect(isOpusExtension('csv')).toBe(false);
        // 重複ダウンロードで名前が変わったもの（a.0 (1)）
        expect(isOpusExtension('0 (1)')).toBe(true);
    });

    it('マジックバイトの無い OPUS 拡張子のファイルは空の結果になる', async () => {
        const r = await loadFile(new File(['not opus'], 'a.0'), reflectance);
        expect(r).toEqual({ items: [] });
    });

    it('テキストファイルを読んで変換する', async () => {
        const r = await loadFile(
            new File(['1.0,0.2\n2.0,0.3\n'], 'a.dpt'),
            reflectance,
        );
        expect(r.items[0].y).toEqual([0.2, 0.3]);
    });
});
