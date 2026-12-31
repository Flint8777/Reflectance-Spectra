import { useEffect, useRef, useState } from 'react';
import { FIGURE_LIMITS, PNG_DPI, SIZE_PRESETS } from '../lib/figure.js';

// 打っている途中の値は図に使わず、範囲に入ったときだけ渡す
function NumberField({
    label,
    unit,
    step,
    limits: [min, max],
    value,
    onChange,
}) {
    const [draft, setDraft] = useState(null);
    const valid = (text) =>
        text.trim() !== '' && Number(text) >= min && Number(text) <= max;
    const wrong = draft !== null && !valid(draft);
    return (
        <label className="figure-number">
            <span>{label}</span>
            <input
                type="number"
                min={min}
                max={max}
                step={step}
                value={draft ?? value}
                aria-invalid={wrong}
                title={`${min}–${max} ${unit}`}
                onChange={(e) => {
                    setDraft(e.target.value);
                    if (valid(e.target.value)) onChange(Number(e.target.value));
                }}
                onBlur={() => setDraft(null)}
            />
            <span>{unit}</span>
        </label>
    );
}

function Choice({ label, name, options, value, onChange }) {
    return (
        <fieldset className="figure-choice">
            <legend>{label}</legend>
            {options.map(([key, text]) => (
                <label key={key}>
                    <input
                        type="radio"
                        name={name}
                        checked={value === key}
                        onChange={() => onChange(key)}
                    />
                    <span>{text}</span>
                </label>
            ))}
        </fieldset>
    );
}

// render(figure) は、PNG・PDF・SVG で書き出すものと同じ SVG を返す
export function ExportDialog({
    figure,
    onChange,
    render,
    canPdf,
    onExport,
    onClose,
}) {
    const [preview, setPreview] = useState({ svg: null, error: '' });
    const [busy, setBusy] = useState(false);
    const renderRef = useRef(render);
    renderRef.current = render;
    const set = (patch) => onChange({ ...figure, ...patch });

    // 形式を変えただけでは描き直さない
    const { format, ...drawn } = figure;
    const drawnKey = JSON.stringify(drawn);
    useEffect(() => {
        let stale = false;
        const timer = setTimeout(async () => {
            try {
                const svg = await renderRef.current(JSON.parse(drawnKey));
                if (!stale) setPreview({ svg, error: '' });
            } catch (err) {
                if (!stale) setPreview({ svg: null, error: err.message });
            }
        }, 150);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [drawnKey]);

    return (
        <div className="dialog-overlay">
            <div className="dialog-box export-dialog">
                <h3>Export figure</h3>
                <div className="export-columns">
                    <div className="export-settings">
                        <fieldset className="figure-choice">
                            <legend>Size</legend>
                            <div className="figure-presets">
                                {SIZE_PRESETS.map((p) => (
                                    <button
                                        key={p.label}
                                        type="button"
                                        title={`${p.width} × ${p.height} mm`}
                                        aria-pressed={
                                            figure.width === p.width &&
                                            figure.height === p.height
                                        }
                                        onClick={() =>
                                            set({
                                                width: p.width,
                                                height: p.height,
                                            })
                                        }
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                            <NumberField
                                label="Width"
                                unit="mm"
                                step="1"
                                limits={FIGURE_LIMITS.width}
                                value={figure.width}
                                onChange={(width) => set({ width })}
                            />
                            <NumberField
                                label="Height"
                                unit="mm"
                                step="1"
                                limits={FIGURE_LIMITS.height}
                                value={figure.height}
                                onChange={(height) => set({ height })}
                            />
                            <NumberField
                                label="Text"
                                unit="pt"
                                step="0.5"
                                limits={FIGURE_LIMITS.fontSize}
                                value={figure.fontSize}
                                onChange={(fontSize) => set({ fontSize })}
                            />
                            <NumberField
                                label="Lines"
                                unit="pt"
                                step="0.25"
                                limits={FIGURE_LIMITS.lineWidth}
                                value={figure.lineWidth}
                                onChange={(lineWidth) => set({ lineWidth })}
                            />
                        </fieldset>
                        <Choice
                            label="Frame"
                            name="figure-frame"
                            options={[
                                ['box', 'Box'],
                                ['open', 'Left and bottom'],
                            ]}
                            value={figure.frame}
                            onChange={(frame) => set({ frame })}
                        />
                        <Choice
                            label="Legend"
                            name="figure-legend"
                            options={[
                                ['inside', 'Inside'],
                                ['right', 'Right'],
                                ['none', 'None'],
                            ]}
                            value={figure.legend}
                            onChange={(legend) => set({ legend })}
                        />
                        <Choice
                            label="Format"
                            name="figure-format"
                            options={[
                                ['png', `PNG (${PNG_DPI} dpi)`],
                                ...(canPdf ? [['pdf', 'PDF']] : []),
                                ['svg', 'SVG'],
                                ['python', 'Python (matplotlib)'],
                            ]}
                            value={format}
                            onChange={(next) => set({ format: next })}
                        />
                    </div>
                    <div className="export-preview">
                        {preview.svg && (
                            <img
                                alt="Figure preview"
                                src={`data:image/svg+xml,${encodeURIComponent(preview.svg)}`}
                            />
                        )}
                        {preview.error && (
                            <div role="alert">{`Preview failed: ${preview.error}`}</div>
                        )}
                    </div>
                </div>
                <div className="dialog-actions">
                    <button
                        type="button"
                        className="cancel-btn"
                        onClick={onClose}
                        disabled={busy}
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        className="apply-btn"
                        disabled={busy}
                        onClick={async () => {
                            setBusy(true);
                            await onExport(figure);
                            onClose();
                        }}
                    >
                        {busy ? 'Exporting...' : 'Export'}
                    </button>
                </div>
            </div>
        </div>
    );
}
