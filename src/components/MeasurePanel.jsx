import { useEffect, useMemo } from 'react';
import { useStoredState } from '../hooks/useStoredState.js';
import { measureBand, parseBands } from '../lib/band.js';
import {
    evaluateColumn,
    formatValue,
    meanAt,
    parseColumns,
    toTsv,
} from '../lib/measure.js';
import { CopyIcon, IconButton } from './icons.jsx';

const EMPTY = { columns: '', bands: '', halfWidth: '0' };
const DEFAULTS = {
    'wavelength-reflectance': {
        columns: '0.55, 0.75/0.55, 1.60/0.80, 2.45/1.60',
        halfWidth: '0.001',
    },
};

// 帯 1 つ分の列。位置は 5 桁で出す（3 µm 付近で 0.0001 µm まで）
const bandColumns = ({ name, at }) =>
    at === null
        ? [
              {
                  label: `Depth ${name}`,
                  title: '1 − R / continuum, at its deepest point. The continuum is a straight line between the two ends.',
                  read: (m) => m.depth,
              },
              {
                  label: `Center ${name}`,
                  title: 'x where R / continuum is lowest',
                  digits: 5,
                  read: (m) => m.center,
              },
              {
                  label: `Minimum ${name}`,
                  title: 'x where R itself is lowest, without dividing by the continuum',
                  digits: 5,
                  read: (m) => m.minimum,
              },
          ]
        : [
              {
                  label: `Depth at ${name}`,
                  title: '1 − R / continuum at this x. The continuum is a straight line between the two ends.',
                  read: (m) => m.depth,
              },
          ];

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
export function MeasurePanel({
    spectra,
    preset,
    unit,
    cursorX,
    onNotice,
    onContinua,
}) {
    const [stored, setSettings] = useStoredState(`measure:${preset}`, {});
    // 前の版が残した設定に、あとで増えた欄が無いことがある
    const settings = { ...EMPTY, ...DEFAULTS[preset], ...stored };
    const halfWidth = Math.max(0, parseFloat(settings.halfWidth) || 0);
    const { columns: points, invalid: badPoints } = useMemo(
        () => parseColumns(settings.columns),
        [settings.columns],
    );
    const { bands, invalid: badBands } = useMemo(
        () => parseBands(settings.bands),
        [settings.bands],
    );
    const invalid = [...badPoints, ...badBands];
    const columns = useMemo(
        () => [...points, ...bands.flatMap(bandColumns)],
        [points, bands],
    );
    const rows = useMemo(
        () =>
            spectra.map((s) => {
                const measured = bands.map((b) =>
                    measureBand(s.x, s.y, b, halfWidth),
                );
                return {
                    ...s,
                    lines: measured.flatMap((m) => m?.line ?? []),
                    values: [
                        ...points.map((c) =>
                            evaluateColumn(c, s.x, s.y, halfWidth),
                        ),
                        ...bands.flatMap((b, i) =>
                            bandColumns(b).map((c) =>
                                measured[i] ? c.read(measured[i]) : null,
                            ),
                        ),
                    ],
                };
            }),
        [spectra, points, bands, halfWidth],
    );
    // 深さは連続体の取り方で変わるので、使った線をプロットに描いてもらう
    useEffect(() => {
        onContinua(
            rows.flatMap((r) => r.lines.map((line) => ({ key: r.key, line }))),
        );
        return () => onContinua([]);
    }, [rows, onContinua]);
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
                <label className="measure-columns">
                    Bands
                    <input
                        type="text"
                        value={settings.bands}
                        placeholder="2.60-3.80, 0.50-0.60-0.85"
                        title="Two ends of the continuum (2.60-3.80), or with the x to read the depth at in between (0.50-0.60-0.85)"
                        onChange={(e) => update({ bands: e.target.value })}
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
                        Not understood: {invalid.join(', ')}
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
                                <th key={i} title={c.title}>
                                    {c.label}
                                </th>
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
                                        {formatValue(v, columns[i].digits)}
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
