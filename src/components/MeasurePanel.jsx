import { useMemo } from 'react';
import { useStoredState } from '../hooks/useStoredState.js';
import {
    evaluateColumn,
    formatValue,
    meanAt,
    parseColumns,
    toTsv,
} from '../lib/measure.js';
import { CopyIcon, IconButton } from './icons.jsx';

const DEFAULTS = {
    'wavelength-reflectance': {
        columns: '0.55, 0.75/0.55, 1.60/0.80, 2.45/1.60',
        halfWidth: '0.005',
    },
};

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        if (!ok) throw new Error('clipboard is not available');
    }
}

// 指定した波長の値と比を、表示中のスペクトルの分だけ並べる。
// spectra は [{ key, name, color, x, y }]（読み込んだままの値）
export function MeasurePanel({ spectra, preset, unit, cursorX, onNotice }) {
    const [settings, setSettings] = useStoredState(
        `measure:${preset}`,
        DEFAULTS[preset] ?? { columns: '', halfWidth: '0' },
    );
    const halfWidth = Math.max(0, parseFloat(settings.halfWidth) || 0);
    const { columns, invalid } = useMemo(
        () => parseColumns(settings.columns),
        [settings.columns],
    );
    const rows = useMemo(
        () =>
            spectra.map((s) => ({
                ...s,
                values: columns.map((c) =>
                    evaluateColumn(c, s.x, s.y, halfWidth),
                ),
            })),
        [spectra, columns, halfWidth],
    );
    const update = (patch) => setSettings((prev) => ({ ...prev, ...patch }));

    return (
        <section className="measure-panel" aria-label="Values at wavelengths">
            <div className="measure-settings">
                <label className="measure-columns">
                    Columns
                    <input
                        type="text"
                        value={settings.columns}
                        placeholder="0.55, 2.45/0.80"
                        title="x value, or a ratio of two x values, separated by commas"
                        onChange={(e) => update({ columns: e.target.value })}
                    />
                </label>
                <label>
                    Mean over ±
                    <input
                        type="number"
                        min="0"
                        step="any"
                        value={settings.halfWidth}
                        onChange={(e) => update({ halfWidth: e.target.value })}
                    />
                    {unit}
                </label>
                <IconButton
                    title="Copy table"
                    disabled={!rows.length || !columns.length}
                    onClick={() =>
                        copyText(toTsv(columns, rows)).then(
                            () => onNotice('info', 'Table copied'),
                            (err) =>
                                onNotice(
                                    'error',
                                    `Copy failed: ${err.message}`,
                                ),
                        )
                    }
                >
                    <CopyIcon />
                </IconButton>
                {invalid.length > 0 && (
                    <span className="measure-error">
                        Not a number or a ratio: {invalid.join(', ')}
                    </span>
                )}
            </div>
            <div className="measure-scroll">
                <table className="measure-table">
                    <thead>
                        <tr>
                            <th className="name">
                                Loaded values (not normalized)
                            </th>
                            {columns.map((c, i) => (
                                // biome-ignore lint/suspicious/noArrayIndexKey: 同じ列を 2 回書けるので、位置で区別する
                                <th key={i}>{c.label}</th>
                            ))}
                            <th className="cursor">
                                {cursorX === null
                                    ? 'cursor'
                                    : `cursor ${cursorX.toFixed(4)}`}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => (
                            <tr key={r.key}>
                                <td className="name">
                                    <span
                                        className="measure-swatch"
                                        style={{ background: r.color }}
                                    />
                                    {r.name}
                                </td>
                                {r.values.map((v, i) => (
                                    // biome-ignore lint/suspicious/noArrayIndexKey: 列の位置
                                    <td key={i} className="value">
                                        {formatValue(v)}
                                    </td>
                                ))}
                                <td className="cursor">
                                    {cursorX === null
                                        ? ''
                                        : formatValue(
                                              meanAt(
                                                  r.x,
                                                  r.y,
                                                  cursorX,
                                                  halfWidth,
                                              ),
                                          )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
