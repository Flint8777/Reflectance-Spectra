import { useRef, useState } from 'react';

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
