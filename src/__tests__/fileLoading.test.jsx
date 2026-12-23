import {
    act,
    createEvent,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App.jsx';
import { opusWithTwoSpectra } from './opusFixture.js';

// 状態管理を組み替える前の挙動を固定するための結合テスト。
// Plotly は setup.js でモックし、描画に渡された data を globalThis.__plotProps で読む。
const plotData = () => globalThis.__plotProps?.data ?? [];

const startReflectance = () => {
    render(<App />);
    fireEvent.click(screen.getByText('Reflectance Spectra'));
};

const upload = async (files) => {
    const input = document.getElementById('file-input');
    await act(async () => {
        fireEvent.change(input, { target: { files } });
    });
};

const dpt = (name, rows) =>
    new File([rows.map((r) => r.join(',')).join('\n')], name);

const csv = (name, header, rows) =>
    new File([[header, ...rows.map((r) => r.join(','))].join('\n')], name);

beforeEach(() => {
    globalThis.__plotProps = undefined;
});

afterEach(() => {
    globalThis.__plotProps = undefined;
});

describe('ファイル読み込み', () => {
    it('DPT は単位を聞かずに μm のまま 1 トレースとして描画される', async () => {
        startReflectance();
        await upload([
            dpt('a.dpt', [
                [1.0, 0.2],
                [1.5, 0.35],
                [2.0, 0.3],
            ]),
        ]);
        await waitFor(() => expect(plotData()).toHaveLength(1));
        expect(plotData()[0].x).toEqual([1.0, 1.5, 2.0]);
        expect(plotData()[0].y).toEqual([0.2, 0.35, 0.3]);
        expect(screen.queryByText('Select Wavelength Unit')).toBeNull();
    });

    it('CSV は単位ダイアログを経て、nm を選ぶと μm に換算される', async () => {
        startReflectance();
        await upload([
            csv('b.csv', 'Wavelength,Reflectance', [
                [1000, 0.1],
                [2000, 0.2],
            ]),
        ]);
        expect(screen.getByText('Select Wavelength Unit')).toBeInTheDocument();
        fireEvent.click(screen.getByLabelText(/nm/));
        await act(async () => {
            fireEvent.click(screen.getByText('Apply'));
        });
        await waitFor(() => expect(plotData()).toHaveLength(1));
        expect(plotData()[0].x).toEqual([1, 2]);
        expect(plotData()[0].y).toEqual([0.1, 0.2]);
    });

    it('内部の並びはファイル名の降順、色はファイル名の昇順に割り当てる', async () => {
        startReflectance();
        await upload([
            dpt('z.dpt', [
                [1, 0.5],
                [2, 0.6],
            ]),
            dpt('a.dpt', [
                [1, 0.1],
                [2, 0.2],
            ]),
        ]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
        const [first, second] = plotData();
        expect(first.y).toEqual([0.5, 0.6]); // z.dpt
        expect(second.y).toEqual([0.1, 0.2]); // a.dpt
        expect(second.line.color).toBe('#1f77b4'); // palette[0]
        expect(first.line.color).toBe('#ff7f0e'); // palette[1]
    });
});

describe('開いたファイルを取りこぼさない', () => {
    const wn = (name) =>
        csv(name, 'Wavenumber,Reflectance', [
            [5000, 0.1],
            [4000, 0.2],
        ]);
    const wl = (name) =>
        csv(name, 'Wavelength,Reflectance', [
            [1, 0.1],
            [2, 0.2],
        ]);
    const names = () =>
        plotData()
            .map((t) => t.name)
            .sort();
    const click = (text) =>
        act(async () => {
            fireEvent.click(screen.getByText(text));
        });
    const dropOnWindow = (files) =>
        act(async () => {
            fireEvent.drop(document.querySelector('.app'), {
                dataTransfer: { files, getData: () => '' },
            });
        });
    const notice = () =>
        document.querySelector('.notice-message')?.textContent ?? '';
    const xTitle = () => globalThis.__plotProps.layout.xaxis.title.text;

    it('Wavenumber の CSV を 2 つ開いても、1 回の確認で両方を換算する', async () => {
        startReflectance();
        await upload([wn('a.csv'), wn('b.csv')]);
        await click('Apply');
        await waitFor(() => screen.getByText('Convert'));
        expect(document.querySelector('.confirm-body').textContent).toMatch(
            /a\.csv.*b\.csv/,
        );
        await click('Convert');
        await waitFor(() => expect(names()).toEqual(['a.csv', 'b.csv']));
        for (const t of plotData()) expect(t.x).toEqual([2, 2.5]);
        expect(document.querySelector('.confirm-dialog')).toBeNull();
    });

    it('確認ダイアログの間に別の Wavenumber の CSV を開いても、順に確認する', async () => {
        render(<App />);
        await click('Auto');
        await upload([wn('a.csv')]);
        await waitFor(() => screen.getByText('Convert'));
        await dropOnWindow([wn('b.csv')]);
        await act(() => new Promise((r) => setTimeout(r, 50)));
        await click('Convert');
        await click('Keep as-is');
        await waitFor(() => expect(names()).toEqual(['a.csv', 'b.csv']));
        const x = Object.fromEntries(plotData().map((t) => [t.name, t.x]));
        expect(x).toEqual({ 'a.csv': [2, 2.5], 'b.csv': [5000, 4000] });
    });

    it('単位ダイアログの間に別の CSV を開いても、両方の単位を聞く', async () => {
        startReflectance();
        await upload([wl('a.csv'), dpt('d.dpt', [[1, 0.1]])]);
        fireEvent.click(screen.getByLabelText(/nm/));
        await dropOnWindow([wl('b.csv')]);
        await click('Apply');
        await waitFor(() =>
            expect(names()).toEqual(['a.csv', 'b.csv', 'd.dpt']),
        );
        const x = Object.fromEntries(plotData().map((t) => [t.name, t.x]));
        expect(x['a.csv']).toEqual([0.001, 0.002]);
        expect(x['b.csv']).toEqual([1, 2]);
    });

    it('読めなかったファイルは、続けて出ても全部の名前を知らせる', async () => {
        render(<App />);
        await click('Auto');
        await upload([new File([''], 'x.csv')]);
        await waitFor(() => expect(notice()).toMatch(/x\.csv/));
        await upload([new File([''], 'y.txt')]);
        await waitFor(() => expect(notice()).toMatch(/y\.txt/));
        expect(notice()).toMatch(/x\.csv/);
        expect(plotData()).toHaveLength(0);
    });

    it('Data Type を選ぶ前に落としたファイルは、選んだあとに単位を聞いて読む', async () => {
        render(<App />);
        await dropOnWindow([wl('a.csv')]);
        await act(() => new Promise((r) => setTimeout(r, 50)));
        expect(plotData()).toHaveLength(0);
        await click('Reflectance Spectra');
        expect(screen.getByText('Select Wavelength Unit')).toBeInTheDocument();
        await click('Apply');
        await waitFor(() => expect(names()).toEqual(['a.csv']));
    });

    it('グループを閉じる確認の間に読み終わったファイルは残る', async () => {
        startReflectance();
        await upload([dpt('a.dpt', [[1, 0.1]])]);
        await waitFor(() => expect(names()).toEqual(['a.dpt']));
        const tab = screen
            .getAllByTitle(/Drop a spectrum here/)
            .find((el) => el.textContent === '2');
        fireEvent.contextMenu(tab);
        fireEvent.click(screen.getByText('Close Group'));
        await dropOnWindow([dpt('b.dpt', [[1, 0.2]])]);
        await waitFor(() => expect(names()).toEqual(['a.dpt', 'b.dpt']));
        await click('Close');
        expect(names()).toEqual(['a.dpt', 'b.dpt']);
    });

    it('RELAB の .xml と .tab を一緒に開いても、XML のメタで読む', async () => {
        const field = (name, loc, len) =>
            `<Field_Character><name>${name}</name><field_location unit="byte">${loc}</field_location><field_length unit="byte">${len}</field_length></Field_Character>`;
        const xml = `<file_name>r.tab</file_name><records>2</records>${field('Wavelength', 1, 7)}${field('Reflectance', 15, 6)}`;
        startReflectance();
        // 真ん中の列は反射率ではないので、メタを使わずに読むと y が 9 になる
        await upload([
            new File(
                ['2\n 500.0    9.0  0.100\n 600.0    9.0  0.200\n'],
                'r.tab',
            ),
            new File([xml], 'r.xml'),
        ]);
        await waitFor(() => expect(names()).toEqual(['r.tab']));
        expect(plotData()[0].x).toEqual([0.5, 0.6]);
        expect(plotData()[0].y).toEqual([0.1, 0.2]);
    });

    it('Auto で DPT を開いても軸ラベルが消えない', async () => {
        render(<App />);
        await click('Auto');
        await upload([dpt('a.dpt', [[1, 0.1]])]);
        await waitFor(() => expect(names()).toEqual(['a.dpt']));
        expect(xTitle()).toBe('Wavelength (μm)');
    });

    it('Auto で全部外してから開き直すと、軸ラベルがそのファイルのものに戻る', async () => {
        render(<App />);
        await click('Auto');
        const open = async (name, header) => {
            await upload([csv(name, header, [[1, 2]])]);
            await waitFor(() => expect(names()).toEqual([name]));
        };
        const unloadAll = async () => {
            fireEvent.click(screen.getByTitle('Unload All'));
            await act(async () => {
                fireEvent.click(
                    document.querySelector('.confirm-dialog .danger-btn'),
                );
            });
        };
        await open('a.csv', 'Wavelength (nm),Reflectance');
        await unloadAll();
        await open('b.csv', 'Time (s),Temperature (C)');
        expect(xTitle()).toBe('Time (s)');
        await unloadAll();
        await open('c.csv', 'Wavelength (nm),Reflectance');
        expect(xTitle()).toBe('Wavelength (nm)');
    });
});

describe('凡例とアンロード', () => {
    const loadTwo = async () => {
        startReflectance();
        await upload([
            dpt('a.dpt', [
                [1, 0.1],
                [2, 0.2],
            ]),
            dpt('b.dpt', [
                [1, 0.3],
                [2, 0.4],
            ]),
        ]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
    };

    // 凡例はファイル名の昇順（a, b）、内部の並びは降順（b, a）
    const rowCheckbox = (i) =>
        screen
            .getAllByTitle('Unload')
            [i].parentElement.querySelector('input[type="checkbox"]');
    const visibleFlags = () => plotData().map((t) => t.visible);

    it('チェックを外したトレースは visible: false になり、戻すと復帰する', async () => {
        await loadTwo();
        fireEvent.click(rowCheckbox(0)); // a.dpt
        await waitFor(() => expect(visibleFlags()).toEqual([true, false]));
        fireEvent.click(rowCheckbox(0));
        await waitFor(() => expect(visibleFlags()).toEqual([true, true]));
    });

    it('1 件だけアンロードし、Undo で元の位置に戻る', async () => {
        await loadTwo();
        const unloadButtons = screen.getAllByTitle('Unload');
        fireEvent.click(unloadButtons[0]); // a.dpt
        await waitFor(() => expect(plotData()).toHaveLength(1));
        expect(plotData()[0].y).toEqual([0.3, 0.4]);
        fireEvent.click(document.querySelector('.notice-action'));
        await waitFor(() => expect(plotData()).toHaveLength(2));
        expect(plotData()[0].y).toEqual([0.3, 0.4]); // b.dpt
        expect(plotData()[1].y).toEqual([0.1, 0.2]); // a.dpt（元の位置）
    });

    it('Unload All は確認後に全トレースを外す', async () => {
        await loadTwo();
        fireEvent.click(screen.getByTitle('Unload All'));
        fireEvent.click(document.querySelector('.confirm-dialog .danger-btn'));
        await waitFor(() => expect(plotData()).toHaveLength(0));
    });
});

describe('色とグループ', () => {
    const loadTwo = async () => {
        startReflectance();
        await upload([
            dpt('a.dpt', [
                [1, 0.1],
                [2, 0.2],
            ]),
            dpt('b.dpt', [
                [1, 0.3],
                [2, 0.4],
            ]),
        ]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
    };
    const groupTab = (id) =>
        screen
            .getAllByTitle(/Drop a spectrum here/)
            .find((el) => el.textContent === id);
    // 凡例はファイル名の昇順（a, b）、内部の並びは降順（b, a）なので a.dpt は内部 index 1
    // jsdom の DragEvent は ctrlKey を初期化できないので、作ったイベントに直接載せる
    const dropOnGroup = (id, traceIdx, ctrlKey = false) => {
        const el = groupTab(id);
        const ev = createEvent.drop(el, {
            dataTransfer: { getData: () => String(traceIdx) },
        });
        Object.defineProperty(ev, 'ctrlKey', { value: ctrlKey });
        fireEvent(el, ev);
    };

    it('色見本のクリックでパレットの次の色に変わる', async () => {
        await loadTwo();
        const swatch = screen.getAllByTitle(
            'Click: next color · Double-click: custom color',
        )[0]; // a.dpt（palette[0]）
        fireEvent.click(swatch);
        await waitFor(() => expect(plotData()[1].line.color).toBe('#ff7f0e'));
        expect(plotData()[0].line.color).toBe('#ff7f0e'); // b.dpt は元のまま
    });

    // jsdom ではユーザー操作の制約（user gesture）を再現できないので、開いたときの色と反映だけを見る
    it('色見本のダブルクリックで今の色のカラーピッカーを開き、選んだ色を反映する', async () => {
        await loadTwo();
        let picker = null;
        const origClick = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function () {
            if (this.type === 'color') {
                picker = this;
                return;
            }
            return origClick.call(this);
        };
        try {
            const swatch = screen.getAllByTitle(
                'Click: next color · Double-click: custom color',
            )[0]; // a.dpt
            fireEvent.doubleClick(swatch);
            expect(picker.value).toBe('#1f77b4');
            picker.value = '#123456';
            await act(async () => {
                picker.onchange({ target: picker });
            });
            await waitFor(() =>
                expect(plotData()[1].line.color).toBe('#123456'),
            );
        } finally {
            HTMLInputElement.prototype.click = origClick;
        }
    });

    it('別グループへドロップすると移動し、今のグループでは非表示になる', async () => {
        await loadTwo();
        dropOnGroup('2', 1);
        await waitFor(() =>
            expect(plotData().map((t) => t.visible)).toEqual([true, false]),
        );
        expect(plotData()).toHaveLength(2);
    });

    it('Ctrl を押しながらドロップするとコピーが末尾に増える', async () => {
        await loadTwo();
        dropOnGroup('2', 1, true);
        await waitFor(() => expect(plotData()).toHaveLength(3));
        expect(plotData()[2].y).toEqual([0.1, 0.2]);
        expect(plotData()[2].visible).toBe(false); // グループ 2 に入るので今は非表示
        expect(plotData()[1].visible).toBe(true); // 元はグループ 1 に残る
    });

    // エクスプローラからのドロップ。getData('text/plain') は空文字を返す
    const dropFile = (el) =>
        act(async () => {
            fireEvent.drop(el, {
                dataTransfer: {
                    files: [
                        dpt('c.dpt', [
                            [1, 0.5],
                            [2, 0.6],
                        ]),
                    ],
                    getData: () => '',
                },
            });
        });
    const summary = () =>
        plotData().map((t) => [t.name, t.visible, t.line.color]);

    it('凡例の行にファイルを落とすと、並びを変えずに読み込む', async () => {
        await loadTwo();
        const before = summary();
        await dropFile(screen.getAllByTitle('Unload')[0].parentElement);
        await waitFor(() => expect(plotData()).toHaveLength(3));
        expect(summary().slice(0, 2)).toEqual(before);
        expect(plotData()[2].name).toBe('c.dpt');
    });

    it('グループのタブにファイルを落とすと、今あるトレースを動かさずに読み込む', async () => {
        await loadTwo();
        const before = summary();
        await dropFile(groupTab('2'));
        await waitFor(() => expect(plotData()).toHaveLength(3));
        expect(summary().slice(0, 2)).toEqual(before);
        expect(plotData()[2].name).toBe('c.dpt');
    });

    it('コピーは元のスペクトルの名前を保つ', async () => {
        await loadTwo();
        await act(async () => {
            fireEvent.drop(document.querySelector('.app'), {
                dataTransfer: {
                    files: [new File([opusWithTwoSpectra()], 'm.0')],
                    getData: () => '',
                },
            });
        });
        await waitFor(() => expect(plotData()).toHaveLength(4));
        const src = plotData()[2];
        expect(src.name).toMatch(/^m\.0 \[.+\]$/);
        dropOnGroup('2', 2, true);
        await waitFor(() => expect(plotData()).toHaveLength(5));
        expect(plotData()[4].name).toBe(src.name);
    });

    it('グループが無い間に読み込んだスペクトルは、足したグループに入る', async () => {
        startReflectance();
        for (const id of screen
            .getAllByTitle(/Drop a spectrum here/)
            .map((el) => el.textContent)) {
            fireEvent.contextMenu(groupTab(id));
            fireEvent.click(screen.getByText('Close Group'));
            fireEvent.click(
                document.querySelector('.confirm-dialog .danger-btn'),
            );
        }
        const two = [
            [1, 0.1],
            [2, 0.2],
        ];
        await upload([dpt('a.dpt', two)]);
        await waitFor(() => expect(plotData()).toHaveLength(1));
        fireEvent.click(screen.getByTitle('Add new group'));
        expect(plotData()[0].visible).toBe(true);
        await upload([dpt('b.dpt', two)]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
        expect(plotData().map((t) => t.visible)).toEqual([true, true]);
        expect(plotData()[1].line.color).not.toBe(plotData()[0].line.color);
    });
});

describe('規格化と表示範囲', () => {
    const rows = (x0) => [
        [x0, 0.2],
        [x0 + 1, 0.4],
        [x0 + 2, 0.8],
    ];
    const normalize = async (label) => {
        fireEvent.click(screen.getByTitle(/Normalize spectra|Active:/));
        fireEvent.click(screen.getByLabelText(label));
        await act(async () => {
            fireEvent.click(screen.getByText('Apply'));
        });
    };
    const notice = () =>
        document.querySelector('.notice-message')?.textContent ?? '';
    const axes = () => globalThis.__plotProps.layout;
    const relayout = (ev) =>
        act(async () => {
            globalThis.__plotProps.onRelayout(ev);
        });

    it('規格化中に、規格化できないスペクトルを足したら知らせる', async () => {
        startReflectance();
        await upload([dpt('a.dpt', rows(1))]);
        await waitFor(() => expect(plotData()).toHaveLength(1));
        await normalize(/Normalize at x =/); // 既定は x = 2
        expect(plotData()[0].y).toEqual([0.5, 1, 2]);
        expect(notice()).toBe('');
        await upload([dpt('far.dpt', rows(6))]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
        expect(notice()).toMatch(/not normalized.*x = 2 .*far\.dpt/);
    });

    it('規格化できないものと読めないものを一緒に開いたら、両方の名前を知らせる', async () => {
        startReflectance();
        await upload([dpt('a.dpt', rows(1))]);
        await waitFor(() => expect(plotData()).toHaveLength(1));
        await normalize(/Normalize at x =/);
        await upload([dpt('far.dpt', rows(6)), dpt('broken.dpt', [])]);
        await waitFor(() => expect(plotData()).toHaveLength(2));
        expect(notice()).toContain('broken.dpt');
        expect(notice()).toContain('far.dpt');
    });

    it('プロットのダブルクリックで表示範囲が自動に戻ったら、範囲の指定も消える', async () => {
        startReflectance();
        await upload([dpt('a.dpt', rows(1))]);
        await waitFor(() => expect(plotData()).toHaveLength(1));
        await relayout({
            'xaxis.range[0]': 1.5,
            'xaxis.range[1]': 2.5,
            'yaxis.range[0]': 0.3,
            'yaxis.range[1]': 0.6,
        });
        expect(axes().xaxis.range).toEqual([1.5, 2.5]);
        const fields = () =>
            screen.getAllByPlaceholderText(/^M(in|ax)$/).map((el) => el.value);
        expect(fields()).toEqual(['1.5', '2.5', '0.3', '0.6']);
        await relayout({ 'xaxis.autorange': true, 'yaxis.autorange': true });
        expect(axes().xaxis.range).toBeUndefined();
        expect(axes().yaxis.range).toBeUndefined();
        expect(fields()).toEqual(['', '', '', '']);
    });

    it.each([/^Min-Max/, /^Normalize by max/])(
        'スタック中に %s で規格化しても、上のスペクトルが切れない',
        async (label) => {
            startReflectance();
            await upload([dpt('a.dpt', rows(1)), dpt('b.dpt', rows(1))]);
            await waitFor(() => expect(plotData()).toHaveLength(2));
            fireEvent.click(screen.getByTitle('Stack display'));
            fireEvent.click(screen.getByText('Close'));
            await normalize(label);
            const top = Math.max(...plotData().flatMap((t) => t.y));
            expect(top).toBe(2);
            const range = axes().yaxis.range;
            if (range) expect(range[1]).toBeGreaterThanOrEqual(top);
        },
    );
});
