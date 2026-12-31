import { describe, expect, it, vi } from 'vitest';
import { figureToPdf, isFigureRequest } from '../../electron/figurePdf.cjs';

const figure = { svg: '<svg class="main-svg"></svg>', width: 85, height: 60 };

describe('isFigureRequest', () => {
    it.each([
        null,
        { ...figure, svg: 5 },
        { ...figure, svg: '<script>1</script>' },
        { ...figure, width: '85' },
        { ...figure, height: 0 },
        { ...figure, height: Number.NaN },
        { ...figure, width: 1e6 },
    ])('図でないものは断る: %j', (request) => {
        expect(isFigureRequest(request)).toBe(false);
    });
});

describe('figureToPdf', () => {
    it('余白なしで、図と同じ大きさのページにする', async () => {
        const page = {
            webContents: { printToPDF: vi.fn(async () => 'pdf') },
            close: vi.fn(),
        };
        expect(await figureToPdf(figure, async () => page)).toBe('pdf');
        const options = page.webContents.printToPDF.mock.calls[0][0];
        expect(options.pageSize.width).toBeCloseTo(85 / 25.4);
        expect(options.pageSize.height).toBeCloseTo(60 / 25.4);
        expect(options.margins).toEqual({
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
        });
        expect(page.close).toHaveBeenCalled();
    });

    it('失敗しても、見えないページを残さない', async () => {
        const page = {
            webContents: {
                printToPDF: async () => {
                    throw new Error('no');
                },
            },
            close: vi.fn(),
        };
        await expect(figureToPdf(figure, async () => page)).rejects.toThrow(
            'no',
        );
        expect(page.close).toHaveBeenCalled();
    });
});
