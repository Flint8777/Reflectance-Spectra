import { onCommonGrid } from './derive.js';

// スペクトルどうしの式（"(A − B) / B" など）を読んで計算する。
// 名前は大文字の列（A、B、…、AA）と、残りの全部を表す All

const FUNCTIONS = {
    ln: Math.log,
    log: Math.log10,
    exp: Math.exp,
    sqrt: Math.sqrt,
    abs: Math.abs,
};
const OPERATORS = {
    '+': (a, b) => a + b,
    '-': (a, b) => a - b,
    '*': (a, b) => a * b,
    '/': (a, b) => a / b,
    '^': (a, b) => a ** b,
};
const SHOWN = { '-': '−', '*': '×' };
const MAX_LENGTH = 500;

const TOKEN =
    /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z]+)|(\S))/iy;

function tokenize(text) {
    const source = text
        .normalize('NFKC')
        .replace(/[−–]/g, '-')
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .trim();
    if (source.length > MAX_LENGTH) throw new Error('Formula is too long');
    const tokens = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < source.length) {
        const [, number, word, symbol] = TOKEN.exec(source);
        if (number) tokens.push({ type: 'number', text: number });
        else if (word) tokens.push({ type: 'word', text: word });
        else if ('+-*/^()'.includes(symbol))
            tokens.push({ type: symbol, text: symbol });
        else throw new Error(`Unexpected "${symbol}"`);
    }
    return tokens;
}

export function parseFormula(text) {
    const tokens = tokenize(text);
    const names = [];
    let at = 0;
    const unexpected = () => {
        throw new Error(
            at < tokens.length
                ? `Unexpected "${tokens[at].text}"`
                : 'Incomplete formula',
        );
    };
    const take = (...types) =>
        types.includes(tokens[at]?.type) ? tokens[at++] : null;
    const expectToken = (type) => take(type) ?? unexpected();

    const binary = (operand, ...types) => {
        let left = operand();
        for (let t = take(...types); t; t = take(...types))
            left = { op: t.type, left, right: operand() };
        return left;
    };
    const sum = () => binary(product, '+', '-');
    const product = () => binary(signed, '*', '/');
    const signed = () => (take('-') ? { op: 'neg', of: signed() } : power());
    const power = () => {
        const base = primary();
        return take('^') ? { op: '^', left: base, right: signed() } : base;
    };
    const primary = () => {
        if (take('(')) {
            const inner = sum();
            expectToken(')');
            return { op: 'group', of: inner };
        }
        const number = take('number');
        if (number) return { op: 'number', value: Number(number.text) };
        const word = take('word');
        if (!word) return unexpected();
        const lower = word.text.toLowerCase();
        if (Object.hasOwn(FUNCTIONS, lower)) {
            expectToken('(');
            const of = sum();
            expectToken(')');
            return { op: 'call', name: lower, of };
        }
        if (tokens[at]?.type === '(')
            throw new Error(`Unknown function "${word.text}"`);
        const name = lower === 'all' ? 'All' : word.text.toUpperCase();
        if (!names.includes(name)) names.push(name);
        return { op: 'spectrum', name };
    };

    const tree = sum();
    if (at < tokens.length) unexpected();
    if (!names.length) throw new Error('Use at least one spectrum');
    return { tree, names, label: (nameOf) => labelOf(tree, nameOf) };
}

function labelOf(node, nameOf) {
    const show = (n) => labelOf(n, nameOf);
    switch (node.op) {
        case 'number':
            return String(node.value);
        case 'spectrum':
            return nameOf(node.name);
        case 'neg':
            return `−${show(node.of)}`;
        case 'group':
            return `(${show(node.of)})`;
        case 'call':
            return `${node.name}(${show(node.of)})`;
        case '^':
            return `${show(node.left)}^${show(node.right)}`;
        default:
            return `${show(node.left)} ${SHOWN[node.op] ?? node.op} ${show(node.right)}`;
    }
}

function evaluate(node, at) {
    switch (node.op) {
        case 'number':
            return node.value;
        case 'spectrum':
            return at[node.name];
        case 'neg':
            return -evaluate(node.of, at);
        case 'group':
            return evaluate(node.of, at);
        case 'call':
            return FUNCTIONS[node.name](evaluate(node.of, at));
        default:
            return OPERATORS[node.op](
                evaluate(node.left, at),
                evaluate(node.right, at),
            );
    }
}

// 結果が何の量かを、反射率の次数 dim と、係数の合計 weight で追う。
// A は (1, 1)、A − B は (1, 0)、A / B は (0, 1)、(A − B) / B は (0, 0)、100 × A / B は (0, 100)。
// どちらでも表せない量（対数など）は null
const LOADED = {
    ratio: { dim: 0, weight: 1 },
    difference: { dim: 1, weight: 0 },
    other: null,
};

function kindOf(node, spectra) {
    const of = (n) => kindOf(n, spectra);
    switch (node.op) {
        case 'number':
            return { dim: 0, weight: node.value, constant: true };
        case 'spectrum': {
            const { quantity } = spectra[node.name].meta ?? {};
            return quantity ? LOADED[quantity] : { dim: 1, weight: 1 };
        }
        case 'group':
            return of(node.of);
        case 'neg': {
            const k = of(node.of);
            return k && { ...k, weight: -k.weight };
        }
        case 'call': {
            const k = of(node.of);
            if (!k?.constant && node.name !== 'abs') return null;
            return k && { ...k, weight: FUNCTIONS[node.name](k.weight) };
        }
    }
    const l = of(node.left);
    const r = of(node.right);
    if (!l || !r) return null;
    const constant = l.constant && r.constant;
    const weight = OPERATORS[node.op](l.weight, r.weight);
    switch (node.op) {
        case '*':
            return { dim: l.dim + r.dim, weight, constant };
        case '/':
            // 差どうしの比は、普通の比と同じに扱う
            return l.weight === 0 && r.weight === 0
                ? { dim: l.dim - r.dim, weight: 1 }
                : { dim: l.dim - r.dim, weight, constant };
        case '^':
            return r.constant
                ? { dim: l.dim * r.weight, weight, constant }
                : null;
        default:
            if (l.dim !== r.dim) return null;
            // A − 0.9 × B のように、係数をかけて引いたものも差とみなす
            return node.op === '-' && !constant && l.weight && r.weight
                ? { dim: l.dim, weight: 0 }
                : { dim: l.dim, weight, constant };
    }
}

// 縦軸の名前と基準線、入れるグループを決める。元と同じ量なら undefined
function quantityOf(tree, spectra) {
    const kind = kindOf(tree, spectra);
    const is = (dim, weight) =>
        kind?.dim === dim && Math.abs(kind.weight - weight) < 1e-9;
    if (is(1, 0)) return 'difference';
    if (is(0, 1)) return 'ratio';
    return kind?.dim === 1 && Number.isFinite(kind.weight)
        ? undefined
        : 'other';
}

// spectra は { A: { x, y, meta }, … }。範囲が重ならなければ null
export function calculate({ tree, names }, spectra) {
    const grid = onCommonGrid(names.map((n) => spectra[n]));
    if (!grid) return null;
    const at = {};
    const y = grid.x.map((_, i) => {
        names.forEach((n, k) => {
            at[n] = grid.ys[k][i];
        });
        const v = evaluate(tree, at);
        return Number.isFinite(v) ? v : Number.NaN;
    });
    return { x: grid.x, y, quantity: quantityOf(tree, spectra) };
}
