import { ascending } from './derive.js';
import { meanAt } from './measure.js';

const BAND =
    /^(\d*\.?\d+)\s*[-–~〜]\s*(\d*\.?\d+)(?:\s*[-–~〜]\s*(\d*\.?\d+))?$/;

// "2.60-3.80" は両肩、"0.50-0.60-0.85" は両肩と深さを読む位置
export function parseBands(text) {
    const bands = [];
    const invalid = [];
    for (const raw of text.split(/[,，、;\n]/)) {
        const part = raw.trim();
        if (!part) continue;
        const m = BAND.exec(part);
        const right = m?.[3] ?? m?.[2];
        const at = m?.[3] ? +m[2] : null;
        if (
            !m ||
            +m[1] >= +right ||
            (at !== null && (at <= +m[1] || at >= +right))
        ) {
            invalid.push(part);
            continue;
        }
        bands.push({
            left: +m[1],
            right: +right,
            at,
            name:
                at === null ? `${m[1]}–${right}` : `${m[2]} (${m[1]}–${right})`,
        });
    }
    return { bands, invalid };
}

// 昇順の x について、各点 ± halfWidth の平均が最小になる x と値。
// 最小が端にあるときは谷ではないので x は null
function lowest(x, y, halfWidth) {
    const reach = halfWidth * (1 + 1e-9);
    let from = 0;
    let to = 0;
    let sum = 0;
    let best = -1;
    let value = Number.POSITIVE_INFINITY;
    for (let i = 0; i < x.length; i++) {
        while (to < x.length && x[to] <= x[i] + reach) sum += y[to++];
        while (x[from] < x[i] - reach) sum -= y[from++];
        const mean = sum / (to - from);
        if (mean < value) {
            value = mean;
            best = i;
        }
    }
    return { x: best > 0 && best < x.length - 1 ? x[best] : null, value };
}

// 両肩（± halfWidth の平均）を直線で結んだ連続体で割り、谷の深さと位置を出す。
// 肩がデータの外か 0 以下、または間に点が足りなければ null
export function measureBand(xs, ys, { left, right, at }, halfWidth) {
    const yl = meanAt(xs, ys, left, halfWidth);
    const yr = meanAt(xs, ys, right, halfWidth);
    // 0 以下の連続体では割れない
    if (!(yl > 0 && yr > 0)) return null;
    const all = ascending({ x: xs, y: ys });
    const x = [];
    const y = [];
    for (let i = 0; i < all.x.length; i++) {
        if (all.x[i] < left || all.x[i] > right) continue;
        if (!Number.isFinite(all.y[i])) continue;
        x.push(all.x[i]);
        y.push(all.y[i]);
    }
    if (x.length < 3) return null;
    const continuumAt = (v) => yl + ((yr - yl) * (v - left)) / (right - left);
    const relative = y.map((v, i) => v / continuumAt(x[i]));
    const valley = lowest(x, relative, halfWidth);
    const level =
        at === null ? valley.value : meanAt(x, relative, at, halfWidth);
    const depth = level === null ? null : 1 - level;
    // 丸めの誤差だけの「谷」に位置を付けない
    const center = 1 - valley.value > 1e-9 ? valley.x : null;
    const mark = depth === null ? null : (at ?? center);
    return {
        depth,
        center,
        minimum: lowest(x, y, halfWidth).x,
        continuum: [yl, yr],
        // 図に描く線。連続体と、深さを読んだ位置の縦線（間は null で切る）
        line: {
            x: [left, right, ...(mark === null ? [] : [null, mark, mark])],
            y: [
                yl,
                yr,
                ...(mark === null
                    ? []
                    : [
                          null,
                          continuumAt(mark),
                          continuumAt(mark) * (1 - depth),
                      ]),
            ],
        },
    };
}
