import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { calculate, parseFormula } from '../lib/formula.js';

// 1 行 6 個。[表示, 式に入れる文字, 説明]
const KEYS = [
    ['ln', 'ln(', 'Natural logarithm'],
    ['7'],
    ['8'],
    ['9'],
    ['÷', ' ÷ '],
    ['⌫', null, 'Backspace'],
    ['log', 'log(', 'Base-10 logarithm'],
    ['4'],
    ['5'],
    ['6'],
    ['×', ' × '],
    ['C', null, 'Clear'],
    ['exp', 'exp('],
    ['1'],
    ['2'],
    ['3'],
    ['−', ' − '],
    ['('],
    ['√', 'sqrt(', 'Square root'],
    ['0'],
    ['.'],
    ['^', '^', 'Power'],
    ['+', ' + '],
    [')'],
    ['abs', 'abs(', 'Absolute value'],
];

// 0 → A、25 → Z、26 → AA
const lettersOf = (n) =>
    (n >= 26 ? lettersOf(Math.floor(n / 26) - 1) : '') +
    String.fromCharCode(65 + (n % 26));

// 文字はグループごとに、スペクトルのデータ（y の配列）に付ける。並べ替えや表示の
// 切り替えで振り直すと、同じ式が別のスペクトルを指してしまう
function useLetters(spectra, groupId) {
    const groups = useRef(new Map());
    if (!groups.current.has(groupId))
        groups.current.set(groupId, { letters: new WeakMap(), used: 0 });
    const group = groups.current.get(groupId);
    return spectra.map((s) => {
        if (!group.letters.has(s.y))
            group.letters.set(s.y, lettersOf(group.used++));
        return { ...s, letter: group.letters.get(s.y) };
    });
}

// 式が使うスペクトルをそろえる。All は、式に名前の出てこない残りの 1 本ずつに置き換える
function resolve(text, lettered) {
    const formula = parseFormula(text);
    const byLetter = Object.fromEntries(lettered.map((s) => [s.letter, s]));
    const named = formula.names.filter((n) => n !== 'All');
    const missing = named.find((n) => !byLetter[n]);
    if (missing) throw new Error(`${missing} is not on the plot`);
    if (!formula.names.includes('All')) return { formula, runs: [byLetter] };
    const others = lettered.filter((s) => !named.includes(s.letter));
    if (!others.length) throw new Error('No other spectra for All');
    return { formula, runs: others.map((s) => ({ ...byLetter, All: s })) };
}

// 表示中のスペクトルを A、B、… として式を書き、結果を新しいスペクトルにする
export function CalculatorPanel({ spectra, groupId, onResults, onMean }) {
    const lettered = useLetters(spectra, groupId);
    // 文字の割り当てがグループごとに違うので、式もグループごとに持つ
    const [texts, setTexts] = useState({});
    const text = texts[groupId] ?? (lettered.length > 1 ? 'A / B' : '');
    const setText = (next) =>
        setTexts((prev) => ({ ...prev, [groupId]: next }));
    const input = useRef(null);
    const caret = useRef(null);

    // 開いた直後は全部を選んでおき、最初のキーで書き直せるようにする
    useEffect(() => input.current.select(), []);
    useLayoutEffect(() => {
        if (caret.current === null) return;
        input.current.focus();
        input.current.setSelectionRange(caret.current, caret.current);
        caret.current = null;
    });

    const replace = (from, to, piece) => {
        caret.current = from + piece.length;
        setText(text.slice(0, from) + piece + text.slice(to));
    };
    const insert = (piece) => {
        const { selectionStart, selectionEnd } = input.current;
        replace(selectionStart, selectionEnd, piece);
    };
    const erase = () => {
        const { selectionStart: from, selectionEnd: to } = input.current;
        if (from !== to) replace(from, to, '');
        // 演算子は前後の空白ごと消す
        else {
            const last = /( [+−×÷] |[a-z]+\(|[\s\S])$/.exec(
                text.slice(0, from),
            );
            if (last) replace(from - last[0].length, from, '');
        }
    };
    const press = (label, piece) => {
        if (label === '⌫') erase();
        else if (label === 'C') replace(0, text.length, '');
        else insert(piece);
    };

    let ready = null;
    let problem = '';
    if (text.trim()) {
        try {
            ready = resolve(text, lettered);
        } catch (err) {
            problem = err.message;
        }
    }
    const run = () => {
        if (!ready) return;
        const { formula, runs } = ready;
        onResults(
            runs.map((byLetter) => ({
                name: formula.label((n) => byLetter[n].name),
                color: byLetter[
                    formula.names.includes('All') ? 'All' : formula.names[0]
                ].color,
                ...calculate(formula, byLetter),
            })),
        );
        input.current.select();
    };

    const averaged = spectra.filter((s) => !s.meta?.sd);
    // 押しても式の欄の選択を失わないようにする
    const keepFocus = (e) => e.preventDefault();
    return (
        <div className="side-panel calculator-panel">
            <span className="side-panel-title">
                Calculate from loaded values (not normalized)
            </span>
            <div className="calculator-spectra">
                {lettered.map((s) => (
                    <button
                        key={s.key}
                        type="button"
                        className="calculator-spectrum"
                        title={`Insert ${s.letter}: ${s.name}`}
                        onMouseDown={keepFocus}
                        onClick={() => insert(s.letter)}
                    >
                        <b style={{ borderColor: s.color }}>{s.letter}</b>
                        <span>{s.name}</span>
                    </button>
                ))}
                {lettered.length > 2 && (
                    <button
                        type="button"
                        className="calculator-spectrum"
                        title="Insert All: repeat the formula for every visible spectrum it does not name"
                        onMouseDown={keepFocus}
                        onClick={() => insert('All')}
                    >
                        <b>All</b>
                        <span>each of the others</span>
                    </button>
                )}
            </div>
            <input
                ref={input}
                type="text"
                className="calculator-formula"
                aria-label="Formula"
                spellCheck={false}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) run();
                }}
            />
            <div className="calculator-problem" role="status">
                {problem}
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: 押したボタンにフォーカスを移さないためだけの受け口 */}
            <div className="calculator-keys" onMouseDown={keepFocus}>
                {KEYS.map(([label, piece = label, title]) => (
                    <button
                        key={label}
                        type="button"
                        className="calculator-key"
                        title={title}
                        aria-label={title}
                        onClick={() => press(label, piece)}
                    >
                        {label}
                    </button>
                ))}
                <button
                    type="button"
                    className="calculator-key calculator-equals"
                    title="Calculate"
                    disabled={!ready}
                    onClick={run}
                >
                    =
                </button>
            </div>
            <button
                type="button"
                className="calculator-key calculator-mean"
                disabled={averaged.length < 2}
                title="Point-by-point mean, with thin lines at ± 1 sample standard deviation"
                onClick={() => onMean(averaged)}
            >
                {`Mean ± SD of ${averaged.length} visible`}
            </button>
        </div>
    );
}
