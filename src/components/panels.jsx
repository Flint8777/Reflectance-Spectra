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
