import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App.jsx';

const plotProps = () => globalThis.__plotProps;
const plotData = () => plotProps()?.data ?? [];
const dpt = (name, rows) =>
    new File([rows.map((r) => r.join(',')).join('\n')], name);
const flat = [
    [1, 0.1],
    [2, 0.2],
];

const start = () => {
    render(<App />);
    fireEvent.click(screen.getByText('Reflectance Spectra'));
};
const upload = async (...files) => {
    const total = plotData().length + files.length;
    await act(async () => {
        fireEvent.change(document.getElementById('file-input'), {
            target: { files },
        });
    });
    await waitFor(() => expect(plotData()).toHaveLength(total));
};
const relayout = (ev) =>
    act(async () => {
        plotProps().onRelayout(ev);
    });
const legendNames = () =>
    [...document.querySelectorAll('.legend-item .filename')].map(
        (el) => el.textContent,
    );
const checkbox = (name) =>
    [...document.querySelectorAll('.legend-item')]
        .find((el) => el.textContent.includes(name))
        .querySelector('input[type="checkbox"]');
const shownNames = () =>
    plotData()
        .filter((t) => t.visible)
        .map((t) => t.name)
        .sort();
const minOf = (t) => Math.min(...t.y.filter(Number.isFinite));
const stackTopToBottom = () =>
    plotData()
        .filter((t) => t.visible)
        .sort((a, b) => minOf(b) - minOf(a))
        .map((t) => t.name);

beforeEach(() => {
    globalThis.__plotProps = undefined;
});

describe('グループのタブ', () => {
    const tab = (id) =>
        [...document.querySelectorAll('.group-item')].find(
            (el) => el.textContent === id,
        );

    it('別のタブを見て戻っても、表示の選び方が変わらない', async () => {
        start();
        await upload(
            dpt('a.dpt', flat),
            dpt('b.dpt', flat),
            dpt('c.dpt', flat),
        );
        fireEvent.click(checkbox('b.dpt'));
        expect(shownNames()).toEqual(['a.dpt', 'c.dpt']);
        fireEvent.click(tab('2'));
        expect(shownNames()).toEqual([]);
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual(['a.dpt', 'c.dpt']);
        expect(checkbox('b.dpt').checked).toBe(false);
    });

    it('開いているタブをもう一度押すと全部隠れ、次に押すと元の選び方に戻る', async () => {
        start();
        await upload(
            dpt('a.dpt', flat),
            dpt('b.dpt', flat),
            dpt('c.dpt', flat),
        );
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual([]);
        expect(tab('1')).toHaveClass('hide');
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual(['a.dpt', 'c.dpt']);
        expect(tab('1')).toHaveClass('show');
    });

    it('全部のチェックを手で外したタブを押すと、全部が表示される', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        fireEvent.click(checkbox('a.dpt'));
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual(['a.dpt', 'b.dpt']);
    });

    it('隠している間にファイルを足しても、前に選んでいたものが戻る', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(tab('1'));
        await upload(dpt('c.dpt', flat));
        fireEvent.click(tab('1'));
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual(['a.dpt', 'c.dpt']);
    });

    it('隠したあとに手で選び直したら、前の選び方は忘れる', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(tab('1'));
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(checkbox('b.dpt'));
        fireEvent.click(tab('1'));
        expect(shownNames()).toEqual(['a.dpt', 'b.dpt']);
    });
});

describe('スタック中の縦軸', () => {
    it('横だけを拡大でき、高さは本数と間隔で決まる', async () => {
        start();
        // 表示範囲のすぐ外にとげがある。縦軸はそれに引きずられない
        const spike = [
            [1, 0.2],
            [2, 0.1],
            [3, 0.2],
            [3.01, 5],
        ];
        await upload(dpt('a.dpt', spike), dpt('b.dpt', spike));
        expect(plotProps().layout.yaxis.fixedrange).toBe(false);
        fireEvent.click(screen.getByTitle('Stack display'));
        await relayout({ 'xaxis.range[0]': 1, 'xaxis.range[1]': 3 });
        const { yaxis } = plotProps().layout;
        expect(yaxis.fixedrange).toBe(true);
        expect(yaxis.range[0]).toBeGreaterThan(-0.2);
        expect(yaxis.range[0]).toBeLessThan(0);
        expect(yaxis.range[1]).toBeGreaterThan(2);
        expect(yaxis.range[1]).toBeLessThan(2.2);
    });
});

it('凡例の行をドラッグすると、その行だけが動く', async () => {
    start();
    await upload(dpt('a.dpt', flat), dpt('b.dpt', flat), dpt('c.dpt', flat));
    const row = (name) =>
        [...document.querySelectorAll('.legend-item')].find((el) =>
            el.textContent.includes(name),
        );
    let dragged = '';
    fireEvent.dragStart(row('c.dpt'), {
        dataTransfer: {
            setData: (_type, value) => {
                dragged = value;
            },
        },
    });
    // jsdom のドロップは座標を持たず、行の下半分に落とした扱いになる
    fireEvent.drop(row('a.dpt'), {
        dataTransfer: { getData: () => dragged },
    });
    expect(legendNames()).toEqual(['a.dpt', 'c.dpt', 'b.dpt']);
});

describe('スタック表示', () => {
    const stack = () => fireEvent.click(screen.getByTitle('Stack display'));

    it('後からファイルを足しても、上下の順が凡例と同じ', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        await upload(dpt('z.dpt', flat));
        stack();
        expect(legendNames()).toEqual(['a.dpt', 'b.dpt', 'z.dpt']);
        expect(stackTopToBottom()).toEqual(legendNames());
    });

    it('凡例の並びを逆にすると、スタックの上下も逆になる', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        stack();
        fireEvent.click(screen.getByTitle('Ascending'));
        expect(legendNames()).toEqual(['b.dpt', 'a.dpt']);
        expect(stackTopToBottom()).toEqual(['b.dpt', 'a.dpt']);
    });

    it('拡大すると、見えている範囲の最小と最大で高さをそろえる', async () => {
        start();
        // 6〜8 の大きな山が、1〜3 の浅い谷を平らに見せていた
        await upload(
            dpt('a.dpt', [
                [1, 0.2],
                [2, 0.1],
                [3, 0.2],
                [4, 0.2],
                [7, 5],
                [8, 5],
            ]),
        );
        stack();
        await relayout({ 'xaxis.range[0]': 1, 'xaxis.range[1]': 3 });
        const [t] = plotData();
        const inView = t.y.slice(0, 3);
        expect(inView).toEqual([1, 0, 1]);
        // 縦軸は 1 本分の高さのままで、画面の外の山に引きずられない
        expect(plotProps().layout.yaxis.range[0]).toBeCloseTo(0, 1);
        expect(plotProps().layout.yaxis.range[1]).toBeCloseTo(1, 1);
        expect(Math.max(...t.y.filter(Number.isFinite))).toBeLessThanOrEqual(1);
        await relayout({ 'xaxis.autorange': true, 'yaxis.autorange': true });
        expect(Math.max(...plotData()[0].y)).toBe(1);
        expect(plotData()[0].y.every(Number.isFinite)).toBe(true);
    });

    it('間隔は線を隠すダイアログを出さずに変えられ、もう一度押すと元に戻る', async () => {
        start();
        await upload(dpt('a.dpt', flat), dpt('b.dpt', flat));
        stack();
        expect(document.querySelector('.dialog-overlay')).toBeNull();
        fireEvent.change(screen.getByLabelText('Gap between spectra'), {
            target: { value: '0.5' },
        });
        expect(plotData().map(minOf).sort()).toEqual([0, 1.5]);
        fireEvent.click(screen.getByTitle('Turn off stacking'));
        expect(plotData().every((t) => t.y[0] === 0.1)).toBe(true);
        expect(screen.queryByLabelText('Gap between spectra')).toBeNull();
    });

    it('縦軸の名前に、スタックで打ち消される規格化を書かない', async () => {
        start();
        await upload(dpt('a.dpt', flat));
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(screen.getByLabelText(/Normalize by max/));
        fireEvent.click(screen.getByText('Apply'));
        const title = () => plotProps().layout.yaxis.title.text;
        expect(title()).toMatch(/Normalized/);
        stack();
        expect(title()).toBe('Reflectance [Stacked]');
    });
});

it('Plotly Cloud へ送るボタンを出さない', () => {
    start();
    expect(plotProps().config.showSendToCloud).toBe(false);
});
