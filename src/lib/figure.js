// 論文に貼る図の寸法と書式。紙の上の mm と pt で決め、plotly には px（1/96 インチ）で渡す

const MM_PER_INCH = 25.4;
const PX_PER_INCH = 96;
export const PNG_DPI = 600;

export const mmToPx = (mm) => (mm / MM_PER_INCH) * PX_PER_INCH;
export const ptToPx = (pt) => (pt / 72) * PX_PER_INCH;

// 主な論文誌の 1 段・1.5 段・2 段の幅
export const SIZE_PRESETS = [
    { label: '1 column', width: 85, height: 60 },
    { label: '1.5 columns', width: 120, height: 75 },
    { label: '2 columns', width: 174, height: 87 },
];

export const FIGURE_LIMITS = {
    width: [40, 400],
    height: [30, 400],
    fontSize: [4, 36],
    lineWidth: [0.25, 6],
};

export const FIGURE_DEFAULTS = {
    width: 85,
    height: 60,
    fontSize: 9,
    lineWidth: 1,
    frame: 'box',
    legend: 'inside',
    format: 'png',
};

// 印刷で見分けられる細かさ（1200 dpi）の 1 列ごとに、最初・最小・最大・最後の点だけを残す。
// plotly の間引き（line.simplify）は点の多い線を角ばらせるので使わない
export function thinForPrint({ x, y, ...rest }, xRange, widthMm) {
    const columns = (widthMm / MM_PER_INCH) * 1200;
    const scale = columns / (xRange[1] - xRange[0]);
    const columnOf = (v) =>
        Math.min(columns, Math.max(-1, Math.floor((v - xRange[0]) * scale)));
    const kept = [];
    let run = null;
    const flush = () => {
        if (!run) return;
        const { first, lo, hi, last } = run;
        kept.push(...[...new Set([first, lo, hi, last])].sort((a, b) => a - b));
        run = null;
    };
    for (let i = 0; i < x.length; i++) {
        if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) {
            // 線の切れ目は、続いていても 1 点だけ残す
            if (run || kept.length === 0) {
                flush();
                kept.push(i);
            }
            continue;
        }
        const column = columnOf(x[i]);
        if (run?.column !== column) {
            flush();
            run = { column, first: i, lo: i, hi: i, last: i };
            continue;
        }
        if (y[i] < y[run.lo]) run.lo = i;
        if (y[i] > y[run.hi]) run.hi = i;
        run.last = i;
    }
    flush();
    return { ...rest, x: kept.map((i) => x[i]), y: kept.map((i) => y[i]) };
}

// plotly の SVG の外側の大きさを差し替える。中の座標は viewBox でそのまま使う。
// 線の角は丸くつなぐ（既定の尖った角だと、ノイズの所で線から棘が出る）
export function resizeSvg(svg, width, height, unit) {
    const root = /<svg\b[^>]*>/.exec(svg)[0];
    const read = (name) =>
        Number(new RegExp(`\\s${name}="([\\d.]+)`).exec(root)[1]);
    const attributes = root
        .slice(4, -1)
        .replace(/\s(?:width|height|viewBox)="[^"]*"/g, '');
    const next = `<svg width="${width}${unit}" height="${height}${unit}" viewBox="0 0 ${read('width')} ${read('height')}" preserveAspectRatio="none" stroke-linejoin="round"${attributes}>`;
    return svg.replace(root, () => next);
}

function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let k = 0; k < 8; k++)
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

// PNG に解像度（pHYs）を書く。Word などが紙の上の大きさで貼れるようにする
export function withPngDpi(png, dpi) {
    const IHDR_END = 33;
    const chunk = new Uint8Array(21);
    const view = new DataView(chunk.buffer);
    const perMeter = Math.round(dpi / 0.0254);
    view.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4);
    view.setUint32(8, perMeter);
    view.setUint32(12, perMeter);
    chunk[16] = 1;
    view.setUint32(17, crc32(chunk.subarray(4, 17)));
    const out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, IHDR_END));
    out.set(chunk, IHDR_END);
    out.set(png.subarray(IHDR_END), IHDR_END + chunk.length);
    return out;
}
