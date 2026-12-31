import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
    matplotlibScript,
    matplotlibZip,
    spectraCsv,
    toMathtext,
} from '../lib/matplotlibFigure.js';

describe('toMathtext', () => {
    it('下付き・上付き・斜体・太字を mathtext にする', () => {
        expect(toMathtext('H<sub>2</sub>O')).toBe('H$_{\\text{2}}$O');
        expect(toMathtext('Fe<sup>3+</sup>')).toBe('Fe$^{\\text{3+}}$');
        expect(toMathtext('<i>in situ</i>')).toBe('$\\mathit{in\\ situ}$');
        expect(toMathtext('<b>A</b> 1')).toBe('$\\mathbf{A}$ 1');
        expect(toMathtext('<i>x<sub>2</sub></i>')).toBe(
            '$\\mathit{x}$$_{\\mathit{2}}$',
        );
    });

    it('式の記号に見える文字と、ただの不等号はそのまま出す', () => {
        expect(toMathtext('5$ a_b^c')).toBe('5\\$ a_b^c');
        expect(toMathtext('d < 45 &amp; more')).toBe('d < 45 & more');
        expect(toMathtext('<sub>a_b</sub>')).toBe('$_{\\text{a_b}}$');
    });

    it('下線で始まる名前も、matplotlib の凡例から消えない', () => {
        expect(toMathtext('_scan1')).toBe('$\\_$scan1');
    });
});

describe('spectraCsv', () => {
    it('長さの違うスペクトルを列に並べ、値の無い所は空にする', () => {
        const csv = spectraCsv([
            { name: 'a, "b"\n<i>c</i>', x: [1, 2], y: [0.1, Number.NaN] },
            { name: 'd', x: [3], y: [0.25] },
        ]);
        expect(csv).toBe(
            '\uFEFF"a, ""b"" <i>c</i>: x","a, ""b"" <i>c</i>: y","d: x","d: y"\n1,0.1,3,0.25\n2,,,\n',
        );
    });
});

const figure = {
    width: 85,
    height: 60,
    fontSize: 9,
    lineWidth: 1,
    frame: 'box',
    legend: 'inside',
};
const drawn = {
    data: [
        {
            name: 'H<sub>2</sub>O',
            x: [1, 2],
            y: [0.1, 0.2],
            line: { color: '#1f77b4', width: 4 / 3 },
        },
        {
            name: 'H<sub>2</sub>O',
            x: [1, 2],
            y: [0.2, 0.3],
            showlegend: false,
            opacity: 0.6,
            line: { color: '#1f77b4', width: 2 / 3 },
        },
    ],
    xaxis: {
        title: 'Wavelength (µm)',
        range: [0.4, 16],
        dtick: 5,
        minorDtick: 1,
    },
    yaxis: { title: 'Ratio', range: [0, 1.2], dtick: 0.2, minorDtick: 0.05 },
    baselines: [1],
    legend: { x: 0.6, y: 0.95, xanchor: 'left', yanchor: 'top' },
    legendColumns: 1,
};

describe('matplotlibScript', () => {
    it('画面の図の寸法・範囲・目盛り・線を、書き換えられる値として先頭に置く', () => {
        const py = matplotlibScript(drawn, figure);
        expect(py).toContain('WIDTH, HEIGHT = 85, 60');
        expect(py).toContain('X_LABEL = "Wavelength (µm)"');
        expect(py).toContain('X_RANGE = (0.4, 16)');
        expect(py).toContain('X_TICKS = (5, 1)');
        expect(py).toContain('("H$_{\\\\text{2}}$O", "#1f77b4", 1, 1),');
        expect(py).toContain('(None, "#1f77b4", 0.5, 0.6),');
        expect(py).toContain('ax.axhline(1,');
        expect(py).toContain('bbox_to_anchor=(0.6, 0.95)');
        expect(py).not.toContain('undefined');
        expect(py).not.toContain('NaN');
    });

    it('名前は Python の文字列の外へ出ない', () => {
        const name = '"); import os #\\';
        const py = matplotlibScript(
            { ...drawn, data: [{ ...drawn.data[0], name }] },
            figure,
        );
        expect(py).toContain(`(${JSON.stringify(name)}, "#1f77b4", 1, 1),`);
    });

    it('目盛りの数字を出さない軸・副目盛りの決まらない軸を扱う', () => {
        const py = matplotlibScript(
            {
                ...drawn,
                xaxis: { ...drawn.xaxis, minorDtick: undefined },
                yaxis: {
                    ...drawn.yaxis,
                    dtick: undefined,
                    minorDtick: undefined,
                },
            },
            figure,
        );
        expect(py).toContain('X_TICKS = (5, None)');
        expect(py).toContain('Y_TICKS = None');
    });

    it('枠と凡例の選択を引き継ぐ', () => {
        const script = (patch, legend = drawn.legend) =>
            matplotlibScript({ ...drawn, legend }, { ...figure, ...patch });
        expect(script({ frame: 'open' })).toContain('["top", "right"]');
        expect(script({})).not.toContain('["top", "right"]');
        expect(script({ legend: 'none' })).not.toContain('legend(');
        expect(script({ legend: 'right' })).toContain('"outside right upper"');
        // 中に空きが無くて枠の上へ出したとき
        expect(script({}, { ...drawn.legend, orientation: 'h' })).toContain(
            '"outside upper left"',
        );
    });
});

describe('matplotlibZip', () => {
    it('同じ名前の .py と .csv を 1 つにまとめる', () => {
        const files = unzipSync(matplotlibZip(drawn, figure, 'spectra_1'));
        expect(Object.keys(files)).toEqual(['spectra_1.py', 'spectra_1.csv']);
        expect(strFromU8(files['spectra_1.py'])).toBe(
            matplotlibScript(drawn, figure),
        );
        expect(strFromU8(files['spectra_1.csv'])).toContain('1,0.1,1,0.2\n');
    });
});
