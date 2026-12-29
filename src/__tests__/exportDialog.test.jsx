import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportDialog } from '../components/ExportDialog.jsx';
import { FIGURE_DEFAULTS } from '../lib/figure.js';

const draw = vi.fn(async (f) => `<svg data-w="${f.width}"/>`);
const save = vi.fn(async () => {});
function Host(props) {
    const [figure, setFigure] = useState(FIGURE_DEFAULTS);
    return (
        <ExportDialog
            figure={figure}
            onChange={setFigure}
            render={draw}
            canPdf={true}
            onExport={save}
            onClose={() => {}}
            {...props}
        />
    );
}

describe('ExportDialog', () => {
    const settle = () => act(() => vi.advanceTimersByTimeAsync(500));

    beforeEach(() => {
        vi.useFakeTimers();
        draw.mockClear();
        save.mockClear();
    });
    afterEach(() => vi.useRealTimers());

    it('大きさを変えるとプレビューを描き直し、その設定で書き出す', async () => {
        render(<Host />);
        await settle();
        fireEvent.click(screen.getByText('2 columns'));
        fireEvent.change(screen.getByLabelText(/^Text/), {
            target: { value: '8' },
        });
        await settle();
        expect(screen.getByAltText('Figure preview').src).toContain(
            encodeURIComponent('data-w="174"'),
        );
        fireEvent.click(screen.getByLabelText('PDF'));
        await settle();
        expect(draw).toHaveBeenCalledTimes(2);
        await act(async () => fireEvent.click(screen.getByText('Export')));
        expect(save).toHaveBeenCalledWith({
            ...FIGURE_DEFAULTS,
            width: 174,
            height: 87,
            fontSize: 8,
            format: 'pdf',
        });
    });

    it('打っている途中の範囲外の値は使わず、離れると元の値に戻す', async () => {
        render(<Host />);
        const width = screen.getByLabelText(/^Width/);
        fireEvent.change(width, { target: { value: '1' } });
        expect(width.getAttribute('aria-invalid')).toBe('true');
        await settle();
        expect(draw.mock.calls.every(([f]) => f.width === 85)).toBe(true);
        fireEvent.blur(width);
        expect(width.value).toBe('85');
    });

    it('PDF を作れない環境では選ばせない', () => {
        render(<Host canPdf={false} />);
        expect(screen.queryByLabelText('PDF')).toBeNull();
    });

    it('プレビューの失敗を知らせる', async () => {
        render(
            <Host
                render={async () => {
                    throw new Error('boom');
                }}
            />,
        );
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(
            'Preview failed: boom',
        );
    });
});
