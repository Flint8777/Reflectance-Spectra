import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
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
        for (const k of ['newPlot', 'relayout', 'downloadImage', 'purge'])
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
        Plotly.newPlot = vi.fn(async () => {});
        Plotly.relayout = vi.fn(async () => {});
        Plotly.downloadImage = vi.fn(async () => {});
        Plotly.purge = vi.fn();
        fireEvent.click(screen.getByTitle(/Export figure/));
        await act(async () => {
            fireEvent.click(screen.getByText('Export'));
        });
        const [, data] = Plotly.newPlot.mock.calls[0];
        expect(data.map((t) => t.name)).toEqual(['First', 'c.dpt']);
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
