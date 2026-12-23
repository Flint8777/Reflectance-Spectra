import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App.jsx';
import { combine, meanAndSpread, spreadLines } from '../lib/derive.js';

const close = (actual, expected) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((v, i) => {
        expect(v).toBeCloseTo(expected[i], 10);
    });
};

describe('combine', () => {
    it('波長の刻みと向きが違っても、A の波長で B を直線で補って割る', () => {
        const a = { x: [1, 1.5, 2], y: [2, 3, 4] };
        const b = { x: [2, 1], y: [4, 2] };
        const r = combine(a, b, 'ratio');
        close(r.x, [1, 1.5, 2]);
        close(r.y, [1, 1, 1]);
    });

    it('両方のデータがある範囲だけを出す', () => {
        const a = { x: [0, 1, 2, 3], y: [5, 6, 7, 8] };
        const b = { x: [0.5, 2.5], y: [1, 1] };
        const d = combine(a, b, 'difference');
        close(d.x, [1, 2]);
        close(d.y, [5, 6]);
    });

    it('0 で割る点は値を作らない', () => {
        const r = combine(
            { x: [1, 2, 3], y: [1, 1, 1] },
            { x: [1, 2, 3], y: [1, 0, 2] },
            'ratio',
        );
        expect(r.y[0]).toBe(1);
        expect(r.y[1]).toBeNaN();
        expect(r.y[2]).toBe(0.5);
    });

    it('範囲が重ならなければ null', () => {
        expect(
            combine(
                { x: [1, 2], y: [1, 1] },
                { x: [3, 4], y: [1, 1] },
                'ratio',
            ),
        ).toBeNull();
    });
});

describe('meanAndSpread', () => {
    it('平均と標本標準偏差（n − 1）を、全部がそろう範囲で出す', () => {
        const m = meanAndSpread([
            { x: [0, 1, 2], y: [9, 1, 2] },
            { x: [1, 2], y: [3, 2] },
            { x: [1, 2, 3], y: [5, 2, 9] },
        ]);
        close(m.x, [1, 2]);
        close(m.y, [3, 2]);
        close(m.sd, [2, 0]);
    });
});

describe('spreadLines', () => {
    it('平均が規格化・スタックで動いた分だけ、幅の線も動かす', () => {
        // 表示 = 2 × 値 + 10
        const [upper, lower] = spreadLines(
            [1, 2, 3],
            [12, 14, Number.NaN],
            [0.5, 1, 1],
        );
        close(upper.slice(0, 2), [13, 16]);
        close(lower.slice(0, 2), [11, 12]);
        expect(upper[2]).toBeNaN();
    });
});

describe('比・差・平均', () => {
    const plotProps = () => globalThis.__plotProps;
    const shown = () => plotProps().data.filter((t) => t.visible !== false);
    const dpt = (name, ys) =>
        new File([ys.map((y, i) => `${i + 1},${y}`).join('\n')], name);
    const open = async (...files) => {
        // 開発時の起動と同じ StrictMode。更新関数が 2 回呼ばれても結果が変わらないこと
        render(
            <StrictMode>
                <App />
            </StrictMode>,
        );
        fireEvent.click(screen.getByText('Reflectance Spectra'));
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: { files },
            });
        });
        await waitFor(() =>
            expect(plotProps()?.data).toHaveLength(files.length),
        );
        fireEvent.click(screen.getByTitle('Calculate from spectra'));
    };
    const pick = (label, text) => {
        const select = screen.getByLabelText(label);
        const option = [...select.options].find((o) => o.text === text);
        fireEvent.change(select, { target: { value: option.value } });
    };

    beforeEach(() => {
        globalThis.__plotProps = undefined;
        localStorage.clear();
    });

    it('比は別のグループに入り、縦軸の名前と y = 1 の破線が付く', async () => {
        await open(dpt('a.dpt', [2, 4, 6]), dpt('b.dpt', [1, 1, 2]));
        fireEvent.click(screen.getByText('A / B'));
        expect(shown()).toHaveLength(1);
        expect(shown()[0].name).toBe('a.dpt / b.dpt');
        close(shown()[0].y, [2, 4, 3]);
        const { layout } = plotProps();
        expect(layout.yaxis.title.text).toBe('Ratio');
        expect(layout.shapes).toEqual([
            expect.objectContaining({ y0: 1, y1: 1 }),
        ]);
        expect(document.querySelector('.group-item.active').textContent).toBe(
            'Ratio',
        );

        fireEvent.click(screen.getByText('1'));
        expect(shown().map((t) => t.name)).toEqual(['b.dpt', 'a.dpt']);
        expect(plotProps().layout.yaxis.title.text).toBe('Reflectance');
        expect(plotProps().layout.shapes ?? []).toEqual([]);
    });

    it('表示中のほかの全部を、1 本でまとめて引ける', async () => {
        await open(
            dpt('a.dpt', [3, 3]),
            dpt('b.dpt', [5, 5]),
            dpt('start.dpt', [1, 2]),
        );
        pick('A', 'All other visible spectra');
        pick('B', 'start.dpt');
        fireEvent.click(screen.getByText('A − B'));
        const byName = Object.fromEntries(shown().map((t) => [t.name, t.y]));
        expect(byName).toEqual({
            'a.dpt − start.dpt': [2, 1],
            'b.dpt − start.dpt': [4, 3],
        });
        expect(plotProps().layout.shapes[0]).toMatchObject({ y0: 0, y1: 0 });
    });

    it('規格化していても、読み込んだ値で計算する', async () => {
        await open(dpt('a.dpt', [2, 4]), dpt('b.dpt', [1, 8]));
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(screen.getByLabelText(/Min-Max/));
        fireEvent.click(screen.getByText('Apply'));
        fireEvent.click(screen.getByText('A − B'));
        fireEvent.click(screen.getByTitle(/^Active: /));
        fireEvent.click(screen.getByLabelText(/^None|No normalization/i));
        fireEvent.click(screen.getByText('Apply'));
        expect(shown()[0].y).toEqual([1, -4]);
    });

    it('B に選んだスペクトルは、ほかを外しても別のものに替わらない', async () => {
        await open(
            dpt('a.dpt', [1, 1]),
            dpt('b.dpt', [1, 1]),
            dpt('c.dpt', [1, 1]),
        );
        pick('B', 'c.dpt');
        fireEvent.click(
            document.querySelector('.legend-item input[type=checkbox]'),
        );
        const b = screen.getByLabelText('B');
        expect(b.options[b.selectedIndex].text).toBe('c.dpt');
    });

    it('平均は同じグループに足し、±1 SD の線を凡例に出さずに添える', async () => {
        await open(dpt('a.dpt', [1, 2]), dpt('b.dpt', [3, 2]));
        fireEvent.click(screen.getByText('Mean ± SD of 2 visible'));
        const names = [...document.querySelectorAll('.legend-item .filename')];
        expect(names.map((n) => n.textContent)).toContain('Mean of 2');
        const mean = shown().find((t) => t.name === 'Mean of 2');
        expect(mean.y).toEqual([2, 2]);
        const lines = shown().filter((t) => t.showlegend === false);
        expect(lines).toHaveLength(2);
        close(lines[0].y, [2 + Math.SQRT2, 2]);
        close(lines[1].y, [2 - Math.SQRT2, 2]);

        // もう一度押しても、できた平均は平均に混ぜない
        fireEvent.click(screen.getByText('Mean ± SD of 2 visible'));
        const again = shown().find((t) => t.name === 'Mean of 2 (2)');
        expect(again.y).toEqual([2, 2]);
    });
});
