import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import * as store from '../lib/referenceStore.js';

// jsdom には IndexedDB が無い。保存そのものは実機（verify-viewer）で確かめる
vi.mock('../lib/referenceStore.js', () => {
    let saved = [];
    let nextId = 1;
    return {
        reset: () => {
            saved = [];
        },
        listReferences: vi.fn(async (preset) =>
            saved
                .filter((r) => r.preset === preset)
                .map(({ id, name }) => ({ id, name })),
        ),
        loadReference: vi.fn(async (id) => saved.find((r) => r.id === id)),
        saveReference: vi.fn(async (record) => {
            saved.push({ ...structuredClone(record), id: nextId++ });
        }),
        deleteReference: vi.fn(async (id) => {
            saved = saved.filter((r) => r.id !== id);
        }),
    };
});

describe('参照スペクトル', () => {
    const shown = () =>
        (globalThis.__plotProps?.data ?? []).filter((t) => t.visible !== false);
    const start = async (preset = 'Reflectance Spectra') => {
        const view = render(
            <StrictMode>
                <App />
            </StrictMode>,
        );
        await act(async () => {
            fireEvent.click(screen.getByText(preset));
        });
        return view;
    };
    const openFile = async (name, ys) => {
        await act(async () => {
            fireEvent.change(document.getElementById('file-input'), {
                target: {
                    files: [
                        new File(
                            [ys.map((y, i) => `${i + 1},${y}`).join('\n')],
                            name,
                        ),
                    ],
                },
            });
        });
        await waitFor(() => expect(shown().length).toBeGreaterThan(0));
    };
    const openPanel = () =>
        act(async () => {
            fireEvent.click(screen.getByTitle('Reference spectra'));
        });
    const save = () =>
        act(async () => {
            fireEvent.click(screen.getByText('Save as reference'));
        });
    const listed = () =>
        [...document.querySelectorAll('.reference-name')].map(
            (b) => b.textContent,
        );

    beforeEach(() => {
        globalThis.__plotProps = undefined;
        localStorage.clear();
        store.reset();
    });

    it('保存したものを、次の起動でファイル無しに重ねられる', async () => {
        const first = await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        await save();
        expect(listed()).toEqual(['ref.dpt']);
        first.unmount();
        globalThis.__plotProps = undefined;

        await start();
        await openPanel();
        await act(async () => {
            fireEvent.click(screen.getByText('ref.dpt'));
        });
        expect(shown()).toHaveLength(1);
        expect(shown()[0]).toMatchObject({
            name: 'ref.dpt',
            x: [1, 2],
            y: [0.1, 0.2],
        });
    });

    it('変えた名前で保存し、規格化した値でなく読み込んだ値を残す', async () => {
        await start();
        await openFile('long-file-name.dpt', [1, 2, 3]);
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(screen.getByLabelText(/Min-Max/));
        fireEvent.click(screen.getByText('Apply'));
        fireEvent.doubleClick(screen.getByText('long-file-name.dpt'));
        const input = screen.getByLabelText('Spectrum name');
        fireEvent.change(input, { target: { value: 'Standard' } });
        fireEvent.blur(input);
        await openPanel();
        await save();
        expect(listed()).toEqual(['Standard']);
        expect(store.saveReference.mock.lastCall[0]).toMatchObject({
            name: 'Standard',
            y: [1, 2, 3],
        });
    });

    it('ほかの種類のデータでは一覧に出さない', async () => {
        const first = await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        await save();
        first.unmount();
        await start('XRD Pattern');
        await openPanel();
        expect(listed()).toEqual([]);
    });

    it('消す前に確かめる。プロットに出ている分は残る', async () => {
        await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        await save();
        await act(async () => {
            fireEvent.click(screen.getByTitle('Delete reference'));
        });
        expect(listed()).toEqual(['ref.dpt']);
        const dialog = document.querySelector('.dialog-box');
        await act(async () => {
            fireEvent.click(within(dialog).getByText('Delete'));
        });
        expect(listed()).toEqual([]);
        expect(shown()).toHaveLength(1);
    });

    it('保存できなかったら知らせる', async () => {
        await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        store.saveReference.mockRejectedValueOnce(new Error('disk full'));
        await save();
        expect(document.querySelector('.notice-message').textContent).toContain(
            'disk full',
        );
        expect(listed()).toEqual([]);
    });

    it('続けて押しても 1 本だけ重ね、隠してあれば出し直す', async () => {
        await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        await save();
        const add = () =>
            act(async () => {
                const button = document.querySelector('.reference-name');
                fireEvent.click(button);
                fireEvent.click(button);
            });
        await add();
        expect(shown().map((t) => t.name)).toEqual(['ref.dpt', 'ref.dpt (2)']);
        fireEvent.click(
            [...document.querySelectorAll('.legend-item')]
                .find((el) => el.textContent.includes('(2)'))
                .querySelector('input[type=checkbox]'),
        );
        expect(shown()).toHaveLength(1);
        await add();
        expect(shown()).toHaveLength(2);
    });

    it('規格化の波長がデータの外にある参照は、規格化できないと知らせる', async () => {
        const first = await start();
        await openFile('ref.dpt', [0.1, 0.2]);
        await openPanel();
        await save();
        first.unmount();
        globalThis.__plotProps = undefined;
        await start();
        await openFile('long.dpt', [1, 2, 3, 4, 5]);
        fireEvent.click(screen.getByTitle('Normalize spectra'));
        fireEvent.click(document.querySelectorAll('input[name=norm-mode]')[1]);
        fireEvent.change(
            document.querySelector('.norm-option input[type=number]'),
            { target: { value: '4' } },
        );
        fireEvent.click(screen.getByText('Apply'));
        await openPanel();
        await act(async () => {
            fireEvent.click(document.querySelector('.reference-name'));
        });
        expect(document.querySelector('.notice-message').textContent).toContain(
            'was not normalized',
        );
    });
});
