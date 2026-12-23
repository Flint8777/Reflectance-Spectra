// 複数のスペクトルから新しいスペクトルを作る純粋関数（比・差・平均）
// スペクトルは { x, y }。結果は 1 本目の点の並びのままで、全部のデータがそろう範囲だけを持つ

export function ascending({ x, y }) {
    const order = [];
    let sorted = true;
    for (let i = 0; i < x.length; i++) {
        if (!Number.isFinite(x[i])) continue;
        if (order.length && x[order[order.length - 1]] > x[i]) sorted = false;
        order.push(i);
    }
    if (!sorted) order.sort((a, b) => x[a] - x[b]);
    return { x: order.map((i) => x[i]), y: order.map((i) => y[i]) };
}

// これより多く途切れるデータは、区間に分けず全体を 1 本として扱う
const MAX_RUNS = 20;

// 検出器の区間に分ける。x の向きが変わる所と、同じ x が続く所で切る。どれも昇順にして返す。
// 区間は端が重なることがあり、全体を x で並べると別の検出器の点が交互に並んでしまう
function splitRuns({ x, y }) {
    const runs = [];
    let run = null;
    let direction = 0;
    for (let i = 0; i < x.length; i++) {
        if (!Number.isFinite(x[i])) continue;
        const step = run ? Math.sign(x[i] - run.x[run.x.length - 1]) : 0;
        if (step === 0 || step === -direction) {
            run = { x: [], y: [], points: [] };
            runs.push(run);
            direction = 0;
        } else direction = step;
        run.x.push(x[i]);
        run.y.push(y[i]);
        run.points.push(i);
    }
    if (runs.length > MAX_RUNS) return null;
    for (const r of runs)
        if (r.x[0] > r.x[r.x.length - 1])
            for (const list of [r.x, r.y, r.points]) list.reverse();
    return runs.sort((a, b) => a.x[0] - b.x[0]);
}

const covers = (s, v) => s.x[0] <= v && v <= s.x[s.x.length - 1];

// 昇順の s の、範囲の中の v での値。間は直線で補う
function valueAt(s, v) {
    let lo = 0;
    let hi = s.x.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (s.x[mid] <= v) lo = mid;
        else hi = mid - 1;
    }
    if (s.x[lo] === v) return s.y[lo];
    const t = (v - s.x[lo]) / (s.x[lo + 1] - s.x[lo]);
    return s.y[lo] + t * (s.y[lo + 1] - s.y[lo]);
}

// 1 本目の x にそろえる。区間の数が同じなら、同じ順番の区間どうしを対応させる。
// 重なる範囲に 2 点以上なければ null
function onCommonGrid(spectra) {
    const sorted = spectra.map(ascending);
    if (sorted.some((s) => !s.x.length)) return null;
    const lo = Math.max(...sorted.map((s) => s.x[0]));
    const hi = Math.min(...sorted.map((s) => s.x[s.x.length - 1]));
    const runs = spectra.map(splitRuns);
    const [first] = spectra;
    const runOf = new Map();
    runs[0]?.forEach((r, k) => {
        for (const i of r.points) runOf.set(i, k);
    });
    const kept = [];
    for (let i = 0; i < first.x.length; i++)
        if (first.x[i] >= lo && first.x[i] <= hi) kept.push(i);
    if (kept.length < 2) return null;
    const ys = spectra.map((s, n) => {
        if (n === 0) return kept.map((i) => s.y[i]);
        const paired = runs[0] && runs[n]?.length === runs[0].length;
        return kept.map((i) => {
            const v = first.x[i];
            const own = paired ? runs[n][runOf.get(i)] : null;
            if (own && covers(own, v)) return valueAt(own, v);
            const other = runs[n]?.find((r) => covers(r, v));
            return valueAt(other ?? sorted[n], v);
        });
    });
    return { x: kept.map((i) => first.x[i]), ys };
}

export function combine(a, b, quantity) {
    const grid = onCommonGrid([a, b]);
    if (!grid) return null;
    const [ya, yb] = grid.ys;
    const y =
        quantity === 'ratio'
            ? ya.map((v, i) => (yb[i] === 0 ? Number.NaN : v / yb[i]))
            : ya.map((v, i) => v - yb[i]);
    return { x: grid.x, y };
}

// sd は標本標準偏差（n − 1 で割る）
export function meanAndSpread(spectra) {
    const grid = onCommonGrid(spectra);
    if (!grid) return null;
    const n = spectra.length;
    const y = [];
    const sd = [];
    for (let i = 0; i < grid.x.length; i++) {
        let sum = 0;
        for (const ys of grid.ys) sum += ys[i];
        const mean = sum / n;
        let squares = 0;
        for (const ys of grid.ys) squares += (ys[i] - mean) ** 2;
        y.push(mean);
        sd.push(Math.sqrt(squares / (n - 1)));
    }
    return { x: grid.x, y, sd };
}

// 読み込んだ値から、画面に出ている高さへの換算（shown = scale × loaded + offset）。
// 規格化もスタックも y の 1 次式なので、離れた 2 点から決まる
export function displayScale(loadedY, shownY) {
    let lo = -1;
    let hi = -1;
    for (let i = 0; i < loadedY.length; i++) {
        if (!Number.isFinite(loadedY[i]) || !Number.isFinite(shownY[i]))
            continue;
        if (lo < 0 || loadedY[i] < loadedY[lo]) lo = i;
        if (hi < 0 || loadedY[i] > loadedY[hi]) hi = i;
    }
    const span = lo < 0 ? 0 : loadedY[hi] - loadedY[lo];
    const scale = span > 0 ? (shownY[hi] - shownY[lo]) / span : 1;
    return { scale, offset: lo < 0 ? 0 : shownY[lo] - scale * loadedY[lo] };
}

// 平均 ± sd の 2 本の線を、画面に出ている平均の高さに合わせて返す
export function spreadLines(loadedY, shownY, sd) {
    const { scale } = displayScale(loadedY, shownY);
    return [1, -1].map((sign) =>
        shownY.map((v, i) => v + sign * scale * sd[i]),
    );
}
