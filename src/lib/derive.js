// 複数のスペクトルから新しいスペクトルを作る純粋関数（比・差・平均）
// スペクトルは { x, y }。結果は x の昇順で、全部のデータがそろう範囲だけを持つ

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

// 昇順の grid の各点での値。間は直線で補う。grid は s の範囲の中にあること
function resample(s, grid) {
    let j = 0;
    return grid.map((g) => {
        while (j < s.x.length - 1 && s.x[j + 1] <= g) j++;
        if (s.x[j] === g) return s.y[j];
        const t = (g - s.x[j]) / (s.x[j + 1] - s.x[j]);
        return s.y[j] + t * (s.y[j + 1] - s.y[j]);
    });
}

// 1 本目の x にそろえる。重なる範囲に 2 点以上なければ null
function onCommonGrid(spectra) {
    const list = spectra.map(ascending);
    if (list.some((s) => !s.x.length)) return null;
    const lo = Math.max(...list.map((s) => s.x[0]));
    const hi = Math.min(...list.map((s) => s.x[s.x.length - 1]));
    const x = list[0].x.filter((v) => v >= lo && v <= hi);
    if (x.length < 2) return null;
    return { x, ys: list.map((s) => resample(s, x)) };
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
