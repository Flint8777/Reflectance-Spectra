// スペクトルから数値を読む純粋関数（値の表で使う）

// target ± halfWidth の点の平均。幅の中に点が無ければ両隣から直線で補う。
// データの範囲の外は、端の点が幅に入っていても null（外挿した値を出さない）。
// x の並びは問わない（検出器の区間を順不同につないだファイルもある）。10 万点のデータをカーソルに合わせて読むので、配列は写さない
export function meanAt(xs, ys, target, halfWidth = 0) {
    const reach = halfWidth * (1 + 1e-9) + 1e-12;
    let sum = 0;
    let n = 0;
    // target のすぐ下とすぐ上の点
    let below = Number.NaN;
    let above = Number.NaN;
    let yBelow = 0;
    let yAbove = 0;
    for (let i = 0; i < xs.length; i++) {
        const x = xs[i];
        const y = ys[i];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (Math.abs(x - target) <= reach) {
            sum += y;
            n++;
        }
        if (x <= target && !(x <= below)) {
            below = x;
            yBelow = y;
        }
        if (x >= target && !(x >= above)) {
            above = x;
            yAbove = y;
        }
    }
    if (Number.isNaN(below) || Number.isNaN(above)) return null;
    if (n > 0) return sum / n;
    return yBelow + ((target - below) / (above - below)) * (yAbove - yBelow);
}

const NUMBER = String.raw`\d+(?:\.\d*)?|\.\d+`;
const VALUE = new RegExp(`^(${NUMBER})$`);
const RATIO = new RegExp(`^(${NUMBER})\\s*/\\s*(${NUMBER})$`);

// "0.55, 2.45/0.80" を列の定義にする。読めない部分は invalid に入れて返す
export function parseColumns(text) {
    const columns = [];
    const invalid = [];
    for (const raw of text.split(/[,，、;\n]/)) {
        const part = raw.trim();
        if (!part) continue;
        const value = VALUE.exec(part);
        const ratio = RATIO.exec(part);
        if (value) columns.push({ kind: 'value', label: part, x: +value[1] });
        else if (ratio)
            columns.push({
                kind: 'ratio',
                label: `${ratio[1]}/${ratio[2]}`,
                num: +ratio[1],
                den: +ratio[2],
            });
        else invalid.push(part);
    }
    return { columns, invalid };
}

export function evaluateColumn(column, xs, ys, halfWidth) {
    if (column.kind === 'value') return meanAt(xs, ys, column.x, halfWidth);
    const num = meanAt(xs, ys, column.num, halfWidth);
    const den = meanAt(xs, ys, column.den, halfWidth);
    return num === null || !den ? null : num / den;
}

export function formatValue(v, digits = 4) {
    if (v === null || !Number.isFinite(v)) return '—';
    return Math.abs(v) >= 1000 ? v.toFixed(0) : v.toPrecision(digits);
}

// ファイル名が = などで始まると、表計算が式として動かしてしまう
const textCell = (s) => {
    const t = s.replace(/[\t\r\n]+/g, ' ');
    return /^[\s"]*[=+\-@＝＋－＠]/.test(t) ? `'${t}` : t;
};

// 表計算に貼れるタブ区切り。画面より 2 桁多く出す
export function toTsv(columns, rows) {
    const cell = (v) =>
        v === null || !Number.isFinite(v) ? '' : String(+v.toPrecision(6));
    return [
        ['Spectrum', ...columns.map((c) => c.label)],
        ...rows.map((r) => [textCell(r.name), ...r.values.map(cell)]),
    ]
        .map((r) => r.join('\t'))
        .join('\n');
}
