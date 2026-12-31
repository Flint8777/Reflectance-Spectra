import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import Plotly from 'plotly.js-dist-min';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';

const plotData = () => globalThis.__plotProps?.data ?? [];
const dpt = (name) => new File(['1,0.1\n2,0.2'], name);

const load = async (...names) => {
    render(<App />);
    fireEvent.click(screen.getByText('Reflectance Spectra'));
    await act(async () => {
        fireEvent.change(document.getElementById('file-input'), {
            target: { files: names.map(dpt) },
        });
    });
    await waitFor(() => expect(plotData()).toHaveLength(names.length));
};
const legendNames = () =>
    [...document.querySelectorAll('.legend-item .filename')].map(
        (el) => el.textContent,
    );
const startRename = (name) => {
    fireEvent.doubleClick(screen.getByText(name));
    return screen.getByLabelText('Spectrum name');
};

beforeEach(() => {
    globalThis.__plotProps = undefined;
});

describe('スペクトルの名前', () => {
    it('ダブルクリックで名前を変えられ、プロットの名前も変わる', async () => {
        await load('a_scan512.dpt', 'b_scan512.dpt');
        const input = startRename('a_scan512.dpt');
        expect(input.value).toBe('a_scan512.dpt');
        fireEvent.change(input, { target: { value: ' Olivine ' } });
        fireEvent.blur(input);
        expect(legendNames()).toEqual(['Olivine', 'b_scan512.dpt']);
        expect(plotData().map((t) => t.name)).toEqual([
            'b_scan512.dpt',
            'Olivine',
        ]);
        // 名前を変えても、どのファイルかは分かる
        expect(screen.getByText('Olivine').title).toContain('a_scan512.dpt');
    });

    it('Escape なら変えず、空にすると元のファイルの名前に戻る', async () => {
        await load('a.dpt');
        const rename = (value, key) => {
            const input = startRename(legendNames()[0]);
            input.focus();
            fireEvent.change(input, { target: { value } });
            fireEvent.keyDown(input, { key });
        };
        rename('x', 'Escape');
        expect(legendNames()).toEqual(['a.dpt']);
        rename('x', 'Enter');
        expect(legendNames()).toEqual(['x']);
        rename('  ', 'Enter');
        expect(legendNames()).toEqual(['a.dpt']);
    });
});

describe('書き出す図の凡例', () => {
    afterEach(() => {
        for (const k of ['newPlot', 'relayout', 'toImage', 'purge'])
            delete Plotly[k];
    });

    it('左パネルと同じ順に、変えた名前で、表示中のものだけを並べる', async () => {
        await load('a.dpt', 'b.dpt', 'c.dpt');
        const input = startRename('a.dpt');
        fireEvent.change(input, { target: { value: 'First' } });
        fireEvent.blur(input);
        fireEvent.click(
            screen
                .getByText('b.dpt')
                .closest('.legend-item')
                .querySelector('input[type="checkbox"]'),
        );
        const axis = { ticks: '', range: [1, 3] };
        const drawn = { xaxis: axis, yaxis: axis };
        screen.getByTestId('plotly-mock')._fullLayout = drawn;
        Plotly.newPlot = vi.fn(async (el) => {
            el._fullLayout = drawn;
        });
        Plotly.relayout = vi.fn(async () => {});
        Plotly.toImage = vi.fn(async () => '<svg width="9" height="9"></svg>');
        Plotly.purge = vi.fn();
        fireEvent.click(screen.getByTitle('Stack display'));
        fireEvent.click(screen.getByTitle(/Export figure/));
        fireEvent.click(screen.getByLabelText('SVG'));
        await act(async () => {
            fireEvent.click(screen.getByText('Export'));
        });
        expect(document.querySelector('.notice-message').textContent).toBe(
            'Exported as SVG',
        );
        const [, data, layout] = Plotly.newPlot.mock.calls[0];
        expect(data.map((t) => t.name)).toEqual(['First', 'c.dpt']);
        expect(layout.yaxis.title.text).toBe('Normalized Reflectance (offset)');
    });

    it('Python では、画面の順と名前のスクリプトと、間引かないデータを保存する', async () => {
        await load('a.dpt', 'b.dpt');
        const input = startRename('a.dpt');
        fireEvent.change(input, { target: { value: 'H<sub>2</sub>O' } });
        fireEvent.blur(input);
        const axis = { ticks: 'outside', dtick: 0.5, range: [1, 3] };
        const drawn = {
            xaxis: axis,
            yaxis: axis,
            legend: { orientation: 'h', x: 0, y: 1.02 },
        };
        screen.getByTestId('plotly-mock')._fullLayout = drawn;
        Plotly.newPlot = vi.fn(async (el) => {
            el._fullLayout = drawn;
        });
        Plotly.relayout = vi.fn(async () => {});
        Plotly.toImage = vi.fn(async () => '<svg width="9" height="9"></svg>');
        Plotly.purge = vi.fn();
        const saved = vi.spyOn(URL, 'createObjectURL');
        fireEvent.click(screen.getByTitle(/Export figure/));
        fireEvent.click(screen.getByLabelText(/Python/));
        await act(async () => {
            fireEvent.click(screen.getByText('Export'));
        });
        expect(document.querySelector('.notice-message').textContent).toBe(
            'Exported as Python script and data (ZIP)',
        );
        const zip = saved.mock.calls.at(-1)[0];
        const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
        const [script, csv] = Object.keys(files);
        expect(csv).toBe(script.replace(/\.py$/, '.csv'));
        const py = strFromU8(files[script]);
        expect(py.indexOf('H$_{')).toBeLessThan(py.indexOf('"b.dpt"'));
        expect(py).toContain('X_TICKS = (0.5, 0.1)');
        expect(strFromU8(files[csv]).split('\n').slice(1, 3)).toEqual([
            '1,0.1,1,0.1',
            '2,0.2,2,0.2',
        ]);
    });
});

describe('軸の名前', () => {
    it('変えても、自動で決まった表示範囲を保つ', async () => {
        await load('a.dpt');
        screen.getByTestId('plotly-mock')._fullLayout = {
            xaxis: { range: [1, 3] },
            yaxis: { range: [0.2, 0.4] },
        };
        fireEvent.click(screen.getByTitle('Axis Labels'));
        fireEvent.change(screen.getByDisplayValue('Reflectance'), {
            target: { value: 'I/F' },
        });
        fireEvent.click(screen.getByText('Apply'));
        const { xaxis, yaxis } = globalThis.__plotProps.layout;
        expect(yaxis.title.text).toBe('I/F');
        expect(xaxis).toMatchObject({ autorange: true, range: [1, 3] });
        expect(yaxis).toMatchObject({ autorange: true, range: [0.2, 0.4] });
    });
});

describe('グループの名前', () => {
    it('右クリックのメニューで変えた名前がタブに出る', async () => {
        await load('a.dpt');
        const tab = () => document.querySelectorAll('.group-item')[0];
        fireEvent.contextMenu(tab());
        const input = screen.getByLabelText('Group name');
        expect(input.value).toBe('1');
        fireEvent.change(input, { target: { value: 'Olivine' } });
        fireEvent.click(screen.getByText('Rename'));
        expect(tab().textContent).toBe('Olivine');
        expect(document.querySelector('.context-menu')).toBeNull();
        expect(plotData()[0].visible).toBe(true);
    });

    it('メニューを開いたまま別のタブを右クリックすると、そのタブの名前になる', async () => {
        await load('a.dpt');
        const tabs = () => [...document.querySelectorAll('.group-item')];
        fireEvent.contextMenu(tabs()[0]);
        fireEvent.contextMenu(tabs()[1]);
        expect(screen.getByLabelText('Group name').value).toBe('2');
        fireEvent.click(screen.getByText('Rename'));
        expect(tabs().map((t) => t.textContent)).toEqual(['1', '2']);
    });
});
