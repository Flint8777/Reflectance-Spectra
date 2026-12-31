import { describe, expect, it } from 'vitest';
import { resizeSvg, thinForPrint, withPngDpi } from '../lib/figure.js';

describe('thinForPrint', () => {
    const many = (n, f) => {
        const x = Array.from({ length: n }, (_, i) => i / (n - 1));
        return { x, y: x.map(f), name: 'a' };
    };

    it('点の多い線を減らしても、細い山と両端は残る', () => {
        const t = many(200000, (v) => v);
        t.y[123456] = 9;
        t.y[50000] = -9;
        const thin = thinForPrint(t, [0, 1], 85);
        expect(thin.x.length).toBeLessThan(20000);
        expect(thin.y).toContain(9);
        expect(thin.y).toContain(-9);
        expect(thin.x[0]).toBe(0);
        expect(thin.x.at(-1)).toBe(1);
        expect(thin.name).toBe('a');
    });

    it('拡大した範囲の中は、細かさを保つ', () => {
        const t = many(200000, (v) => v);
        const inside = (r) => r.x.filter((v) => v >= 0.5 && v <= 0.51).length;
        const all = inside(t);
        expect(inside(thinForPrint(t, [0.5, 0.51], 85))).toBe(all);
        expect(inside(thinForPrint(t, [0, 1], 85))).toBeLessThan(all);
    });

    it('点が少なければ、順番も切れ目もそのまま', () => {
        const t = { x: [1, 2, 3, 2.5, 4], y: [1, Number.NaN, 3, 2, 5] };
        expect(thinForPrint(t, [1, 4], 85)).toEqual(t);
        const reversed = { x: [3, 2, 1], y: [1, 2, 3] };
        expect(thinForPrint(reversed, [3, 1], 85)).toEqual(reversed);
    });

    it('切れ目が続くデータは、切れ目を 1 点にまとめて線をつながない', () => {
        const nan = Number.NaN;
        const t = { x: [1, 2, 3, 4, 5], y: [1, nan, nan, nan, 5] };
        expect(thinForPrint(t, [1, 5], 85)).toEqual({
            x: [1, 2, 5],
            y: [1, nan, 5],
        });
    });
});

describe('resizeSvg', () => {
    it('外側を mm にし、中の座標は viewBox で保つ', () => {
        const svg =
            '<svg class="main-svg" xmlns="http://www.w3.org/2000/svg" width="321" height="227" style="background: white" viewBox="0 0 321 227"><svg width="5" height="6"/></svg>';
        const out = resizeSvg(svg, 85, 60, 'mm');
        const root = new DOMParser().parseFromString(
            out,
            'image/svg+xml',
        ).documentElement;
        expect(root.getAttribute('width')).toBe('85mm');
        expect(root.getAttribute('height')).toBe('60mm');
        expect(root.getAttribute('viewBox')).toBe('0 0 321 227');
        expect(root.getAttribute('class')).toBe('main-svg');
        expect(out).toContain('<svg width="5" height="6"/>');
    });
});

describe('withPngDpi', () => {
    it('IHDR の直後に pHYs を入れる', () => {
        const png = Uint8Array.from({ length: 60 }, (_, i) => i);
        const out = withPngDpi(png, 600);
        const view = new DataView(out.buffer);
        expect([...out.subarray(0, 33)]).toEqual([...png.subarray(0, 33)]);
        expect(String.fromCharCode(...out.subarray(37, 41))).toBe('pHYs');
        expect(view.getUint32(41)).toBe(23622);
        expect(view.getUint32(45)).toBe(23622);
        expect(out[49]).toBe(1);
        // zlib.crc32(b'pHYs' + 23622, 23622, 1)
        expect(view.getUint32(50)).toBe(0x14944341);
        expect([...out.subarray(54)]).toEqual([...png.subarray(33)]);
    });
});
