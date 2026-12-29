import { describe, expect, it } from 'vitest';
import { calculate, parseFormula } from '../lib/formula.js';

const x = [1, 2, 3];
const spectra = {
    A: { name: 'a', x, y: [2, 4, 8] },
    B: { name: 'b', x, y: [1, 2, 4] },
    C: { name: 'c', x, y: [1, 0, -1] },
    R: { name: 'r', x, y: [0.5, 0.5, 0.5], meta: { quantity: 'ratio' } },
    D: { name: 'd', x, y: [1, 1, 1], meta: { quantity: 'difference' } },
};
const run = (text) => calculate(parseFormula(text), spectra);
const ys = (text) => run(text).y;
const errorOf = (text) => {
    try {
        parseFormula(text);
    } catch (e) {
        return e.message;
    }
    return null;
};

describe('式の計算', () => {
    it.each([
        ['A / B', [2, 2, 2]],
        ['A - B', [1, 2, 4]],
        ['A + B * 2', [4, 8, 16]],
        ['(A + B) * 2', [6, 12, 24]],
        ['8 / A / 2', [2, 1, 0.5]],
        ['A - B - B', [0, 0, 0]],
        ['2 ^ 3 ^ 2 * B / 512', [1, 2, 4]],
        ['-B ^ 2', [-1, -4, -16]],
        ['B ^ -1', [1, 0.5, 0.25]],
        ['1 - B / A', [0.5, 0.5, 0.5]],
        ['sqrt(A * B * 2)', [2, 4, 8]],
        ['log(10 * A / A)', [1, 1, 1]],
        ['ln(exp(B))', [1, 2, 4]],
        ['abs(B - A)', [1, 2, 4]],
        ['1.5e1 * B + .5', [15.5, 30.5, 60.5]],
    ])('%s', (text, expected) => {
        const y = ys(text);
        expect(y).toHaveLength(expected.length);
        y.forEach((v, i) => {
            expect(v).toBeCloseTo(expected[i], 10);
        });
    });

    it('画面の記号（× ÷ −）、全角、小文字も読む', () => {
        expect(ys('（ａ − b）÷ b × 2')).toEqual([2, 2, 2]);
    });

    it('0 での割り算や負の数の対数は、値を作らない', () => {
        expect(ys('A / C')).toEqual([2, Number.NaN, -8]);
        expect(ys('ln(C)')).toEqual([0, Number.NaN, Number.NaN]);
    });

    it('波長の範囲が重ならなければ null', () => {
        const far = { name: 'far', x: [7, 8], y: [1, 1] };
        expect(
            calculate(parseFormula('A / B'), { A: spectra.A, B: far }),
        ).toBeNull();
    });
});

describe('結果の量', () => {
    it.each([
        ['A / B', 'ratio'],
        ['(A - B) / B', 'other'],
        ['100 * A / B', 'other'],
        ['(A + B) / 2 / C', 'ratio'],
        ['(A + B) / (2 * C)', 'ratio'],
        ['(A - B) / (C - B)', 'ratio'],
        ['A * (B / C)', undefined],
        ['A - B + C', undefined],
        ['A - B', 'difference'],
        ['A - B * 0.9', 'difference'],
        ['(A + B) / 2', undefined],
        ['A * 1.02', undefined],
        // 標準で割って公称反射率を掛けると、元と同じ量に戻る
        ['A / B * C', undefined],
        ['A * R', undefined],
        ['A - D', undefined],
        ['log(1 / A)', 'other'],
        ['1 - A / B', 'other'],
        ['1 / A', 'other'],
        ['A * B', 'other'],
    ])('%s → %s', (text, quantity) => {
        expect(run(text).quantity).toBe(quantity);
    });
});

describe('式の読み取り', () => {
    it('使ったスペクトルを、出てきた順に返す', () => {
        expect(parseFormula('(b - A) / B').names).toEqual(['B', 'A']);
        expect(parseFormula('All / B').names).toEqual(['All', 'B']);
    });

    it.each([
        ['A /', 'Incomplete formula'],
        ['(A + B', 'Incomplete formula'],
        ['A B', 'Unexpected "B"'],
        ['2A', 'Unexpected "A"'],
        ['A + * B', 'Unexpected "*"'],
        ['A $ B', 'Unexpected "$"'],
        ['sin(A)', 'Unknown function "sin"'],
        ['ln A', 'Unexpected "A"'],
        ['1 + 2', 'Use at least one spectrum'],
    ])('%s は「%s」', (text, message) => {
        expect(errorOf(text)).toBe(message);
    });

    it('深すぎる括弧でも落ちずに断る', () => {
        expect(errorOf('('.repeat(50000))).toBe('Formula is too long');
    });
});

describe('結果の名前', () => {
    it('文字をスペクトルの名前に置き換える', () => {
        const nameOf = (n) => ({ A: 'Sample 1', B: 'Start' })[n];
        expect(parseFormula('(a-B)/B').label(nameOf)).toBe(
            '(Sample 1 − Start) / Start',
        );
        expect(parseFormula('2*A^-1').label(nameOf)).toBe('2 × Sample 1^−1');
        expect(parseFormula('log( 1/A )').label(nameOf)).toBe(
            'log(1 / Sample 1)',
        );
    });
});
