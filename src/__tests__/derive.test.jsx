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
import { meanAndSpread, spreadLines } from '../lib/derive.js';
import { calculate, parseFormula } from '../lib/formula.js';

const close = (actual, expected) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((v, i) => {
        expect(v).toBeCloseTo(expected[i], 10);
    });
};

const calc = (text, A, B) => calculate(parseFormula(text), { A, B });

describe('2 本の対応', () => {
    it('波長の刻みと向きが違っても、A の波長で B を直線で補って割る', () => {
        const a = { x: [1, 1.5, 2], y: [2, 3, 4] };
        const b = { x: [2, 1], y: [4, 2] };
        const r = calc('A / B', a, b);
        close(r.x, [1, 1.5, 2]);
        close(r.y, [1, 1, 1]);
    });

    it('両方のデータがある範囲だけを出す', () => {
        const a = { x: [0, 1, 2, 3], y: [5, 6, 7, 8] };
        const b = { x: [0.5, 2.5], y: [1, 1] };
        const d = calc('A - B', a, b);
        close(d.x, [1, 2]);
        close(d.y, [5, 6]);
    });

    it('0 で割る点は値を作らない', () => {
        const r = calc(
            'A / B',
            { x: [1, 2, 3], y: [1, 1, 1] },
            { x: [1, 2, 3], y: [1, 0, 2] },
        );
        expect(r.y[0]).toBe(1);
        expect(r.y[1]).toBeNaN();
        expect(r.y[2]).toBe(0.5);
    });

    it('検出器の区間が重なっていても、同じ区間どうしで割る', () => {
        // 0.95–1.05 が重なり、高さが違う。同じ試料を違う刻みで測った 2 本
        const joined = (n) => {
            const run = (from, to, y) =>
                Array.from({ length: n }, (_, i) => [
                    from + ((to - from) * i) / (n - 1),
                    y,
                ]);
            const rows = [...run(0.5, 1.05, 0.3), ...run(0.95, 2.5, 0.34)];
            return { x: rows.map((r) => r[0]), y: rows.map((r) => r[1]) };
        };
        const r = calc('A / B', joined(300), joined(317));
        expect(Math.min(...r.y)).toBeCloseTo(1, 10);
        expect(Math.max(...r.y)).toBeCloseTo(1, 10);
        expect(r.x).toHaveLength(600);
    });

    it('つなぎ目で同じ波長が 2 回出て、向きが逆でも対応が崩れない', () => {
        const a = { x: [0, 1, 1, 2], y: [0.3, 0.3, 0.6, 0.6] };
        const b = { x: [2, 1, 1, 0], y: [0.6, 0.6, 0.3, 0.3] };
        close(calc('A / B', a, b).y, [1, 1, 1, 1]);
    });

    it('範囲が重ならなければ null', () => {
        expect(
            calc('A / B', { x: [1, 2], y: [1, 1] }, { x: [3, 4], y: [1, 1] }),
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
    const formula = () => screen.getByLabelText('Formula');
    const calculateAs = (text) => {
        fireEvent.change(formula(), { target: { value: text } });
        fireEvent.click(screen.getByText('='));
    };
    const letterOf = (name) =>
        [...document.querySelectorAll('.calculator-spectrum')]
            .find((b) => b.querySelector('span').textContent === name)
            ?.querySelector('b').textContent;

    beforeEach(() => {
        globalThis.__plotProps = undefined;
        localStorage.clear();
    });

    it('比は別のグループに入り、縦軸の名前と y = 1 の破線が付く', async () => {
        await open(dpt('a.dpt', [2, 4, 6]), dpt('b.dpt', [1, 1, 2]));
        fireEvent.click(screen.getByText('='));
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

        fireEvent.click(document.querySelector('.group-item'));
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
        expect(letterOf('start.dpt')).toBe('C');
        calculateAs('All - C');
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
        calculateAs('A − B');
        fireEvent.click(screen.getByTitle(/^Active: /));
        fireEvent.click(screen.getByLabelText(/^None|No normalization/i));
        fireEvent.click(screen.getByText('Apply'));
        expect(shown()[0].y).toEqual([1, -4]);
    });

    it('文字は、ほかを隠しても同じスペクトルを指し続ける', async () => {
        await open(
            dpt('a.dpt', [1, 1]),
            dpt('b.dpt', [1, 1]),
            dpt('c.dpt', [5, 6]),
        );
        const first = document.querySelector('.legend-item input');
        fireEvent.click(first);
        expect(letterOf('a.dpt')).toBeUndefined();
        expect(letterOf('b.dpt')).toBe('B');
        expect(letterOf('c.dpt')).toBe('C');
        fireEvent.change(formula(), { target: { value: 'A / C' } });
        expect(screen.getByText('A is not on the plot')).toBeTruthy();
        expect(screen.getByText('=').disabled).toBe(true);
        calculateAs('C - B');
        expect(shown().map((t) => t.name)).toEqual(['c.dpt − b.dpt']);
        expect(shown()[0].y).toEqual([4, 5]);
    });

    it('キーを押して式を組み立て、Backspace は演算子を 1 回で消す', async () => {
        await open(dpt('a.dpt', [1, 100]), dpt('b.dpt', [10, 10]));
        const press = (label) =>
            fireEvent.click(
                screen.getByText(label, {
                    selector: '.calculator-key',
                }),
            );
        press('C');
        press('log');
        fireEvent.click(screen.getByTitle('Insert A: a.dpt'));
        press('÷');
        fireEvent.click(screen.getByTitle('Insert B: b.dpt'));
        press(')');
        expect(formula().value).toBe('log(A ÷ B)');
        press('+');
        press('⌫');
        expect(formula().value).toBe('log(A ÷ B)');
        fireEvent.keyDown(formula(), { key: 'Enter' });
        expect(shown()[0].name).toBe('log(a.dpt / b.dpt)');
        close(shown()[0].y, [-1, 1]);
        expect(plotProps().layout.yaxis.title.text).toBe('Calculated');
        expect(plotProps().layout.shapes ?? []).toEqual([]);
    });

    it('定数倍は元と同じ量なので、同じグループに足す', async () => {
        await open(dpt('a.dpt', [1, 2]), dpt('b.dpt', [3, 4]));
        calculateAs('A * 0.5 + B');
        expect(shown()).toHaveLength(3);
        const made = shown().find((t) => t.name === 'a.dpt × 0.5 + b.dpt');
        expect(made.y).toEqual([3.5, 5]);
        expect(plotProps().layout.yaxis.title.text).toBe('Reflectance');
    });

    it('値が 1 点も出ない式は、足さずに知らせる', async () => {
        await open(dpt('a.dpt', [1, 2]), dpt('b.dpt', [3, 4]));
        calculateAs('ln(-A)');
        expect(shown()).toHaveLength(2);
        expect(document.querySelector('.notice-message').textContent).toBe(
            'No values: ln(−a.dpt)',
        );
    });

    it('同じスペクトルから続けて計算しても、線の色が重ならない', async () => {
        await open(
            dpt('a.dpt', [1, 2]),
            dpt('b.dpt', [3, 4]),
            dpt('c.dpt', [5, 6]),
        );
        calculateAs('A / B');
        fireEvent.click(document.querySelector('.group-item'));
        calculateAs('A / C');
        const colors = shown().map((t) => t.line.color);
        expect(colors).toHaveLength(2);
        expect(new Set(colors).size).toBe(2);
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

    it('グループを全部閉じたあとでも、元のスペクトルを比のグループに混ぜない', async () => {
        render(<App />);
        fireEvent.click(screen.getByText('Reflectance Spectra'));
        for (let i = 0; i < 2; i++) {
            fireEvent.contextMenu(document.querySelector('.group-item'));
            fireEvent.click(screen.getByText('Close Group'));
            fireEvent.click(screen.getByText('Close'));
        }
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: {
                    files: [dpt('a.dpt', [2, 4]), dpt('b.dpt', [1, 1])],
                },
            });
        });
        await waitFor(() => expect(plotProps()?.data).toHaveLength(2));
        fireEvent.click(screen.getByTitle('Calculate from spectra'));
        fireEvent.click(screen.getByText('='));
        expect(shown().map((t) => t.name)).toEqual(['a.dpt / b.dpt']);
        fireEvent.click(document.querySelector('.group-item'));
        expect(shown().map((t) => t.name)).toEqual(['b.dpt', 'a.dpt']);
    });

    it('Auto-fit Y は、±1 SD の線も入る範囲にする', async () => {
        await open(dpt('a.dpt', [1, 1.01]), dpt('b.dpt', [3, 3.01]));
        fireEvent.click(screen.getByText('Mean ± SD of 2 visible'));
        for (const box of document.querySelectorAll(
            '.legend-item input[type=checkbox]',
        ))
            if (!box.closest('.legend-item').textContent.includes('Mean'))
                fireEvent.click(box);
        fireEvent.click(screen.getByTitle(/^Auto-fit Y/));
        const [lo, hi] = plotProps().layout.yaxis.range;
        expect(lo).toBeLessThan(2 - Math.SQRT2);
        expect(hi).toBeGreaterThan(2 + Math.SQRT2);
    });

    it('比のグループと元のグループを行き来すると、縦の拡大を持ち越さない', async () => {
        await open(dpt('a.dpt', [2, 4]), dpt('b.dpt', [1, 1]));
        fireEvent.click(screen.getByText('='));
        fireEvent.click(screen.getByTitle(/^Auto-fit Y/));
        expect(plotProps().layout.yaxis.range).toBeDefined();
        fireEvent.click(document.querySelector('.group-item'));
        expect(plotProps().layout.yaxis.range).toBeUndefined();
    });
});
