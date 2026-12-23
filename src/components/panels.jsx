import { useCallback, useEffect, useRef, useState } from 'react';
import {
    deleteReference,
    listReferences,
    loadReference,
    saveReference,
} from '../lib/referenceStore.js';
import { UnloadIcon } from './icons.jsx';

// ダブルクリックで書き換えられる名前。Enter か欄の外で確定、Escape で取り消し
export function EditableName({ name, title, onRename }) {
    const [draft, setDraft] = useState(null);
    const cancelled = useRef(false);
    if (draft === null)
        return (
            // biome-ignore lint/a11y/noStaticElementInteractions: 名前の表示。ダブルクリックは書き換えの近道
            <div
                className="filename"
                title={title}
                onDoubleClick={() => {
                    cancelled.current = false;
                    setDraft(name);
                }}
            >
                {name}
            </div>
        );
    return (
        <input
            type="text"
            className="filename-input"
            aria-label="Spectrum name"
            // biome-ignore lint/a11y/noAutofocus: 利用者がダブルクリックで開いた欄なので、すぐ打てるようにする
            autoFocus
            value={draft}
            // 行のドラッグにせず、文字を選べるようにする
            draggable
            onDragStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape') cancelled.current = true;
                if (e.key === 'Escape' || e.key === 'Enter') e.target.blur();
            }}
            onBlur={() => {
                if (!cancelled.current) onRename(draft);
                setDraft(null);
            }}
        />
    );
}

// 右クリックメニューの中の、グループの名前を変える欄（Electron では prompt() が使えない）
export function GroupRename({ name, onRename }) {
    const [draft, setDraft] = useState(name);
    return (
        <form
            className="group-rename"
            onSubmit={(e) => {
                e.preventDefault();
                onRename(draft.trim() || name);
            }}
        >
            <input
                type="text"
                aria-label="Group name"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit">Rename</button>
        </form>
    );
}

const ALL_OTHERS = 'all';

// 選んだスペクトルはデータ（y の配列）で覚える。番号で覚えると、ほかの行を外したときに
// 別のスペクトルを指してしまう
const indexOfPicked = (spectra, picked, fallback) => {
    const i = spectra.findIndex((s) => s.y === picked);
    return i >= 0 ? i : Math.min(fallback, spectra.length - 1);
};

const spectrumOptions = (spectra) =>
    spectra.map((s, i) => (
        <option key={s.key} value={i}>
            {s.name}
        </option>
    ));

// 表示中のスペクトルから比・差・平均を作る
export function CalculatePanel({ spectra, onCombine, onMean }) {
    const [pickedA, setPickedA] = useState(null);
    const [pickedB, setPickedB] = useState(null);
    const b = indexOfPicked(spectra, pickedB, 1);
    const a =
        pickedA === ALL_OTHERS
            ? ALL_OTHERS
            : indexOfPicked(spectra, pickedA, 0);
    const targets =
        a === ALL_OTHERS ? spectra.filter((_, i) => i !== b) : [spectra[a]];
    const ready = spectra.length >= 2 && a !== b;
    const averaged = spectra.filter((s) => !s.meta?.sd);
    const options = spectrumOptions(spectra);
    return (
        <div className="side-panel calculate-panel">
            <span className="side-panel-title">
                Calculate from loaded values (not normalized)
            </span>
            <label>
                A
                <select
                    value={a}
                    onChange={(e) =>
                        setPickedA(
                            e.target.value === ALL_OTHERS
                                ? ALL_OTHERS
                                : spectra[e.target.value].y,
                        )
                    }
                >
                    {options}
                    <option value={ALL_OTHERS}>
                        All other visible spectra
                    </option>
                </select>
            </label>
            <label>
                B
                <select
                    value={b}
                    onChange={(e) => setPickedB(spectra[e.target.value].y)}
                >
                    {options}
                </select>
            </label>
            <div className="calculate-buttons">
                <button
                    type="button"
                    disabled={!ready}
                    onClick={() => onCombine('ratio', targets, spectra[b])}
                >
                    A / B
                </button>
                <button
                    type="button"
                    disabled={!ready}
                    onClick={() => onCombine('difference', targets, spectra[b])}
                >
                    A − B
                </button>
                <button
                    type="button"
                    disabled={averaged.length < 2}
                    title="Point-by-point mean, with thin lines at ± 1 sample standard deviation"
                    onClick={() => onMean(averaged)}
                >
                    {`Mean ± SD of ${averaged.length} visible`}
                </button>
            </div>
        </div>
    );
}

// アプリに残しておく参照スペクトル。次の起動でも、ファイルを開かずに重ねられる
export function ReferencePanel({ spectra, preset, onAdd, onConfirm, onError }) {
    const [references, setReferences] = useState([]);
    const [picked, setPicked] = useState(null);
    const refresh = useCallback(
        () => listReferences(preset).then(setReferences),
        [preset],
    );
    useEffect(() => {
        refresh().catch(onError);
    }, [refresh, onError]);
    const selected = indexOfPicked(spectra, picked, 0);

    const save = async () => {
        const { name, x, y, meta } = spectra[selected];
        await saveReference({ preset, name, x, y, meta });
        await refresh();
    };
    const remove = async (id) => {
        await deleteReference(id);
        await refresh();
    };
    return (
        <div className="side-panel reference-panel">
            <span className="side-panel-title">
                Reference spectra (kept on this computer)
            </span>
            {references.map((r) => (
                <div key={r.id} className="reference-row">
                    <button
                        type="button"
                        className="reference-name"
                        title="Add to the current group"
                        onClick={() =>
                            loadReference(r.id).then(onAdd).catch(onError)
                        }
                    >
                        {r.name}
                    </button>
                    <button
                        type="button"
                        className="reference-delete"
                        title="Delete reference"
                        aria-label={`Delete reference ${r.name}`}
                        onClick={() =>
                            onConfirm({
                                title: 'Delete reference?',
                                body: `"${r.name}" will be deleted from the saved references.\nThe file it came from and spectra on the plot stay.`,
                                confirmLabel: 'Delete',
                                danger: true,
                                onConfirm: () => remove(r.id).catch(onError),
                            })
                        }
                    >
                        <UnloadIcon />
                    </button>
                </div>
            ))}
            {spectra.length > 0 && (
                <div className="reference-row">
                    <select
                        aria-label="Spectrum to save"
                        value={selected}
                        onChange={(e) => setPicked(spectra[e.target.value].y)}
                    >
                        {spectrumOptions(spectra)}
                    </select>
                    <button type="button" onClick={() => save().catch(onError)}>
                        Save as reference
                    </button>
                </div>
            )}
        </div>
    );
}

// スタックの間隔。線を隠さずに動かせるよう、ダイアログではなく左パネルに置く
export function StackPanel({ gap, onGapChange }) {
    return (
        <label className="side-panel stack-panel">
            <span className="side-panel-title">Gap between spectra</span>
            <span className="stack-gap-row">
                <span>Tight</span>
                <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={gap}
                    aria-label="Gap between spectra"
                    onChange={(e) => onGapChange(parseFloat(e.target.value))}
                />
                <span>Wide</span>
            </span>
        </label>
    );
}
