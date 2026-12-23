import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { meanAt, parseColumns, toTsv } from '../lib/measure.js';

describe('meanAt', () => {
    const xs = [0.5, 0.51, 0.52, 0.53, 0.54];
    const ys = [1, 2, 6, 4, 9];

    it('幅の中の点を平均する（端の点も含む）', () => {
        expect(meanAt(xs, ys, 0.52, 0.01)).toBeCloseTo(4, 12);
    });

    it('波長が降順のデータでも同じ値になる', () => {
        expect(
            meanAt([...xs].reverse(), [...ys].reverse(), 0.52, 0.01),
        ).toBeCloseTo(4, 12);
    });

    it('幅の中に点が無ければ、両隣から直線で補う', () => {
        expect(meanAt([1, 2], [10, 20], 1.25, 0.01)).toBeCloseTo(12.5, 12);
    });

    it('データの範囲の外は、幅が端の点に届いても値を作らない', () => {
        expect(meanAt(xs, ys, 0.545, 0.01)).toBeNull();
        expect(meanAt(xs, ys, 3, 0.01)).toBeNull();
    });

    it('数値でない点は飛ばす', () => {
        expect(meanAt([1, 2, 3], [Number.NaN, 4, 8], 2.5, 1)).toBeCloseTo(
            6,
            12,
        );
    });
});

describe('meanAt（検出器の区間をつないだデータ）', () => {
    // 2–5 µm のあとに 0.5–2 µm が続くファイル
    const xs = [2, 3, 4, 5, 0.5, 1, 1.5, 1.9];
    const ys = [9, 9, 9, 9, 2, 2, 2, 2];

    it('区間のつなぎ目の飛びを、隣どうしの点として扱わない', () => {
        expect(meanAt(xs, ys, 0.7, 0)).toBeCloseTo(2, 12);
        expect(meanAt(xs, ys, 4.5, 0)).toBeCloseTo(9, 12);
    });

    it('区間の間は、すぐ下とすぐ上の点から補う', () => {
        expect(meanAt(xs, ys, 1.95, 0)).toBeCloseTo(5.5, 12);
    });
});

describe('parseColumns', () => {
    it('値と比を、書いた順の列にする', () => {
        const { columns, invalid } = parseColumns('0.55, 2.45 / 0.80');
        expect(invalid).toEqual([]);
        expect(columns).toEqual([
            { kind: 'value', label: '0.55', x: 0.55 },
            { kind: 'ratio', label: '2.45/0.80', num: 2.45, den: 0.8 },
        ]);
    });

    it('全角の区切りも受け、読めないものは名指しで返す', () => {
        const { columns, invalid } = parseColumns('0.55，abc、1/ ,');
        expect(columns.map((c) => c.label)).toEqual(['0.55']);
        expect(invalid).toEqual(['abc', '1/']);
    });
});

describe('toTsv', () => {
    it('式と読まれる名前は、文字のまま貼れる形にする', () => {
        const row = (name) => ({ name, values: [-0.5] });
        expect(
            toTsv(
                [{ label: '1' }],
                [
                    row('=1+1'),
                    row('"=1+1"'),
                    row('＝1+1'),
                    row(' @x'),
                    row('a=b.dpt'),
                ],
            ).split('\n'),
        ).toEqual([
            'Spectrum\t1',
            "'=1+1\t-0.5",
            `'"=1+1"\t-0.5`,
            "'＝1+1\t-0.5",
            "' @x\t-0.5",
            'a=b.dpt\t-0.5',
        ]);
    });
});

describe('値の表', () => {
    const plotData = () => globalThis.__plotProps?.data ?? [];
    const dpt = (name, k) =>
        new File(
            [
                [0.5, 1, 2, 3]
                    .map((x, i) => `${x},${[0.1, 0.2, 0.4, 0.8][i] * k}`)
                    .join('\n'),
            ],
            name,
        );
    const open = async (...files) => {
        render(<App />);
        fireEvent.click(screen.getByText('Reflectance Spectra'));
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: { files },
            });
        });
        await waitFor(() => expect(plotData()).toHaveLength(files.length));
        fireEvent.click(screen.getByTitle('Values at wavelengths'));
    };
    const setColumns = (value) =>
        fireEvent.change(screen.getByLabelText('Columns'), {
            target: { value },
        });
    const table = () =>
        [...document.querySelectorAll('.measure-table tbody tr')].map((tr) =>
            [...tr.querySelectorAll('.name, .value')].map((c) => c.textContent),
        );

    beforeEach(() => {
        globalThis.__plotProps = undefined;
        localStorage.clear();
    });
    afterEach(() => {
        delete navigator.clipboard;
    });

    it('表示中の全スペクトルの値と比を、凡例の順に並べる', async () => {
        await open(dpt('b.dpt', 0.5), dpt('a.dpt', 1), dpt('c.dpt', 1));
        fireEvent.click(
            document.querySelectorAll('.legend-item input[type=checkbox]')[2],
        );
        setColumns('1, 2/1, 9');
        expect(table()).toEqual([
            ['a.dpt', '0.2000', '2.000', '—'],
            ['b.dpt', '0.1000', '2.000', '—'],
        ]);
    });

    it('規格化とスタックをしていても、読み込んだ値から計算する', async () => {
        await open(dpt('a.dpt', 1), dpt('b.dpt', 1));
        setColumns('1');
        const before = table();
        fireEvent.click(screen.getByTitle('Stack display'));
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(screen.getByLabelText(/Min-Max/));
        fireEvent.click(screen.getByText('Apply'));
        expect(table()).toEqual(before);
    });

    it('読めない指定は、その部分を示す', async () => {
        await open(dpt('a.dpt', 1));
        setColumns('1, x2');
        expect(document.querySelector('.measure-error').textContent).toContain(
            'x2',
        );
        expect(table()).toEqual([['a.dpt', '0.2000']]);
    });

    it('タブ区切りでコピーできる', async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        await open(dpt('a.dpt', 1));
        setColumns('1, 2/1');
        await act(async () => {
            fireEvent.click(screen.getByTitle('Copy table'));
        });
        expect(writeText).toHaveBeenCalledWith(
            'Spectrum\t1\t2/1\na.dpt\t0.2\t2',
        );
    });

    it('指定した列は、次に起動したときも残る', async () => {
        await open(dpt('a.dpt', 1));
        setColumns('3');
        document.body.innerHTML = '';
        await open(dpt('a.dpt', 1));
        expect(screen.getByLabelText('Columns').value).toBe('3');
    });
});
