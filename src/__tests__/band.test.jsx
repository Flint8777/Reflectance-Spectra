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
import { measureBand, parseBands } from '../lib/band.js';

// 傾いた連続体 (0.2 + 0.1 x) に、中心 3.0・深さ 0.3 の谷を掘ったスペクトル
const continuum = (x) => 0.2 + 0.1 * x;
const xs = Array.from({ length: 2001 }, (_, i) => 2 + i * 0.001);
const ys = xs.map(
    (x) => continuum(x) * (1 - 0.3 * Math.exp(-(((x - 3) / 0.15) ** 2))),
);

describe('parseBands', () => {
    it('両肩だけの指定と、深さを読む位置つきの指定を読む', () => {
        expect(parseBands('2.60-3.80, 0.50 – 0.60 – 0.85')).toEqual({
            bands: [
                { left: 2.6, right: 3.8, at: null, name: '2.60–3.80' },
                { left: 0.5, right: 0.85, at: 0.6, name: '0.60 (0.50–0.85)' },
            ],
            invalid: [],
        });
    });

    it('左右が逆・位置が外・数値でないものは、名指しで返す', () => {
        const { bands, invalid } = parseBands('3-2, 1-5-2, x-2, 1');
        expect(bands).toEqual([]);
        expect(invalid).toEqual(['3-2', '1-5-2', 'x-2', '1']);
    });
});

describe('measureBand', () => {
    const band = { left: 2.3, right: 3.7, at: null };

    it('連続体で割ってから、深さと中心を出す', () => {
        const m = measureBand(xs, ys, band, 0);
        expect(m.depth).toBeCloseTo(0.3, 6);
        expect(m.center).toBeCloseTo(3, 6);
        // 傾きがあると、割る前の最小は左へずれる
        expect(m.minimum).toBeLessThan(2.999);
        expect(m.continuum[0]).toBeCloseTo(continuum(2.3), 6);
        expect(m.continuum[1]).toBeCloseTo(continuum(3.7), 6);
    });

    it('波長が降順のデータでも同じ', () => {
        const m = measureBand([...xs].reverse(), [...ys].reverse(), band, 0.01);
        const n = measureBand(xs, ys, band, 0.01);
        expect(m.depth).toBeCloseTo(n.depth, 12);
        expect(m.center).toBeCloseTo(n.center, 12);
    });

    it('1 点だけのとげは、平均の幅でならされる', () => {
        const spiky = ys.map((y, i) => (i === 700 ? 0.01 : y));
        expect(measureBand(xs, spiky, band, 0).center).toBeCloseTo(2.7, 6);
        expect(measureBand(xs, spiky, band, 0.02).center).toBeCloseTo(3, 2);
    });

    it('位置を指定すると、そこでの深さになる', () => {
        const m = measureBand(xs, ys, { ...band, at: 3.15 }, 0);
        expect(m.depth).toBeCloseTo(0.3 * Math.exp(-1), 6);
    });

    it('谷が無ければ中心を作らず、肩がデータの外なら何も出さない', () => {
        const flat = measureBand(xs, xs.map(continuum), band, 0);
        expect(flat.depth).toBeCloseTo(0, 9);
        expect(flat.center).toBeNull();
        expect(measureBand(xs, ys, { ...band, right: 5 }, 0)).toBeNull();
    });
});

describe('帯の列と、図の上の連続体', () => {
    const plotProps = () => globalThis.__plotProps;
    const continua = () =>
        plotProps().data.filter((t) => t.line?.dash === 'dash');
    const headers = () =>
        [...document.querySelectorAll('.measure-table th:not(.cursor)')]
            .slice(1)
            .map((th) => th.textContent);
    const values = () =>
        [...document.querySelectorAll('.measure-table td.value')].map(
            (td) => td.textContent,
        );
    beforeEach(async () => {
        globalThis.__plotProps = undefined;
        localStorage.clear();
        render(
            <StrictMode>
                <App />
            </StrictMode>,
        );
        fireEvent.click(screen.getByText('Reflectance Spectra'));
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: {
                    files: [
                        new File(
                            [xs.map((x, i) => `${x},${ys[i]}`).join('\n')],
                            'a.dpt',
                        ),
                    ],
                },
            });
        });
        await waitFor(() => expect(plotProps()?.data).toHaveLength(1));
        fireEvent.click(screen.getByTitle('Values at wavelengths'));
        fireEvent.change(screen.getByLabelText('Columns'), {
            target: { value: '' },
        });
        fireEvent.change(screen.getByLabelText(/^Mean over/), {
            target: { value: '0' },
        });
        fireEvent.change(screen.getByLabelText('Bands'), {
            target: { value: '2.3-3.7' },
        });
    });

    it('深さ・中心・最小の位置を並べ、使った連続体を図に描く', () => {
        expect(headers()).toEqual([
            'Depth 2.3–3.7',
            'Center 2.3–3.7',
            'Minimum 2.3–3.7',
        ]);
        expect(values().slice(0, 2)).toEqual(['0.3000', '3.0000']);
        expect(continua()).toHaveLength(1);
        const [line] = continua();
        expect(line.showlegend).toBe(false);
        expect(line.x.slice(0, 2)).toEqual([2.3, 3.7]);
        expect(line.y[0]).toBeCloseTo(continuum(2.3), 6);
        expect(line.y[1]).toBeCloseTo(continuum(3.7), 6);
    });

    it('規格化すると連続体の線も同じ高さに動き、深さは変わらない', () => {
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(screen.getByLabelText(/Min-Max/));
        fireEvent.click(screen.getByText('Apply'));
        const mn = Math.min(...ys);
        const mx = Math.max(...ys);
        expect(continua()[0].y[0]).toBeCloseTo(
            (continuum(2.3) - mn) / (mx - mn),
            6,
        );
        expect(values()[0]).toBe('0.3000');
    });

    it('表を閉じると、連続体の線も消える', () => {
        fireEvent.click(screen.getByTitle('Hide values at wavelengths'));
        expect(continua()).toHaveLength(0);
    });

    it('帯の欄が無かった頃の設定が残っていても開ける', () => {
        fireEvent.click(screen.getByTitle('Hide values at wavelengths'));
        localStorage.setItem(
            'measure:wavelength-reflectance',
            JSON.stringify({ columns: '3', halfWidth: '0' }),
        );
        fireEvent.click(screen.getByTitle('Values at wavelengths'));
        expect(headers()).toEqual(['3']);
        expect(screen.getByLabelText('Bands').value).toBe('');
    });
});

describe('平均の幅の既定', () => {
    it('幅が 0.01 µm ほどの鋭い帯の深さを、ほとんど削らない', async () => {
        const depth = 0.37;
        const lines = Array.from({ length: 1001 }, (_, i) => {
            const x = 1.3 + i * 0.0002;
            const dip = Math.exp(-((x - 1.4) ** 2) / (2 * 0.005 ** 2));
            return `${x.toFixed(4)},${0.8 * (1 - depth * dip)}`;
        });
        globalThis.__plotProps = undefined;
        localStorage.clear();
        render(<App />);
        fireEvent.click(screen.getByText('Reflectance Spectra'));
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: { files: [new File([lines.join('\n')], 'sharp.dpt')] },
            });
        });
        await waitFor(() =>
            expect(globalThis.__plotProps?.data).toHaveLength(1),
        );
        fireEvent.click(screen.getByTitle('Values at wavelengths'));
        fireEvent.change(screen.getByLabelText('Columns'), {
            target: { value: '' },
        });
        fireEvent.change(screen.getByLabelText('Bands'), {
            target: { value: '1.35-1.45' },
        });
        const shown = +document.querySelector('.measure-table td.value')
            .textContent;
        expect(shown / depth).toBeGreaterThan(0.99);
        expect(shown / depth).toBeLessThanOrEqual(1);
    });
});
