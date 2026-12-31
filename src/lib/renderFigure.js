import PlotlyModule from 'plotly.js-dist-min';
import {
    mmToPx,
    PNG_DPI,
    resizeSvg,
    thinForPrint,
    withPngDpi,
} from './figure.js';
import { matplotlibZip } from './matplotlibFigure.js';
import {
    buildExportFigure,
    minorDtick,
    pickLegendPlacement,
} from './plotLayout.js';

// Vite 8 は CJS の default を unwrap しないことがある
const Plotly = PlotlyModule?.default ?? PlotlyModule;

// 副目盛りの間隔も凡例の実寸も、一度描くまで決まらない
function measuredUpdate(full, data, figure) {
    const update = {};
    for (const name of ['xaxis', 'yaxis']) {
        const axis = full[name];
        if (axis.ticks === '') continue;
        const dtick = minorDtick(axis.dtick);
        update[`${name}.minor.ticks`] = dtick === undefined ? '' : 'outside';
        if (dtick !== undefined) update[`${name}.minor.dtick`] = dtick;
    }
    if (figure.legend !== 'inside' || !full.legend) return update;
    const plotW = full.xaxis._length;
    const plotH = full.yaxis._length;
    const place = pickLegendPlacement(data, {
        xRange: full.xaxis.range,
        yRange: full.yaxis.range,
        boxW: full.legend._width / plotW,
        boxH: full.legend._height / plotH,
        aspect: plotW / plotH,
    });
    // 中に空きが無い図（スタック・密なズーム）は、枠の上に出す
    const legend = place.clear
        ? {
              x: place.x,
              y: place.y,
              xanchor: place.xanchor,
              yanchor: place.yanchor,
          }
        : {
              orientation: 'h',
              x: 0,
              y: 1.02,
              xanchor: 'left',
              yanchor: 'bottom',
              borderwidth: 0,
          };
    for (const [key, value] of Object.entries(legend))
        update[`legend.${key}`] = value;
    return update;
}

// 画面の外に紙の上の大きさで描き、描いた要素を use に渡す
async function withDrawnFigure(traces, layout, ranges, figure, use) {
    const width = Math.round(mmToPx(figure.width));
    const height = Math.round(mmToPx(figure.height));
    const built = buildExportFigure(
        traces.map((t) => thinForPrint(t, ranges.xRange, figure.width)),
        layout,
        { ...ranges, figure },
    );
    const holder = document.createElement('div');
    holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;`;
    document.body.appendChild(holder);
    try {
        await Plotly.newPlot(
            holder,
            built.data,
            { ...built.layout, width, height },
            { staticPlot: true },
        );
        await Plotly.relayout(
            holder,
            measuredUpdate(holder._fullLayout, built.data, figure),
        );
        return await use(holder, { width, height });
    } finally {
        Plotly.purge(holder);
        holder.remove();
    }
}

// 紙の上の大きさ（mm）の SVG を返す。プレビューと PNG・PDF・SVG は、どれもこの SVG から作る
export function renderFigure(traces, layout, ranges, figure) {
    return withDrawnFigure(
        traces,
        layout,
        ranges,
        figure,
        async (holder, size) => {
            const svg = await Plotly.toImage(holder, {
                format: 'svg',
                ...size,
                imageDataOnly: true,
            });
            return resizeSvg(svg, figure.width, figure.height, 'mm');
        },
    );
}

// 1 行に並んだ凡例の項目の数。plotly は枠の上に出した凡例を、幅に合わせて折り返す
function legendColumns(holder) {
    const perRow = new Map();
    for (const item of holder.querySelectorAll('.legend .traces')) {
        const y = /,\s*([-\d.]+)/.exec(item.getAttribute('transform'))?.[1];
        perRow.set(y, (perRow.get(y) ?? 0) + 1);
    }
    return Math.max(1, ...perRow.values());
}

// 同じ図を matplotlib で描くスクリプトとデータの ZIP。
// 目盛りの間隔と凡例の位置は、描いた図から読んでプレビューとそろえる
export function pythonFigureFile(traces, layout, ranges, figure, name) {
    return withDrawnFigure(traces, layout, ranges, figure, (holder) => {
        const full = holder._fullLayout;
        const built = buildExportFigure(traces, layout, { ...ranges, figure });
        const axis = (key) => ({
            title: built.layout[key].title.text,
            range: built.layout[key].range,
            dtick: full[key].ticks === '' ? undefined : full[key].dtick,
            minorDtick: minorDtick(full[key].dtick),
        });
        const drawn = {
            data: built.data,
            xaxis: axis('xaxis'),
            yaxis: axis('yaxis'),
            baselines: built.layout.shapes.map((shape) => shape.y0),
            legend: full.legend,
            legendColumns: legendColumns(holder),
        };
        return new Blob([matplotlibZip(drawn, figure, name)], {
            type: 'application/zip',
        });
    });
}

async function svgToPng(svg, { width, height }) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((width / 25.4) * PNG_DPI);
    canvas.height = Math.round((height / 25.4) * PNG_DPI);
    const image = new Image();
    const pixels = svg.replace(
        /width="[^"]*" height="[^"]*"/,
        `width="${canvas.width}" height="${canvas.height}"`,
    );
    const url = URL.createObjectURL(
        new Blob([pixels], { type: 'image/svg+xml' }),
    );
    try {
        image.src = url;
        await image.decode();
        canvas.getContext('2d').drawImage(image, 0, 0);
    } finally {
        URL.revokeObjectURL(url);
    }
    const blob = await new Promise((resolve) => {
        canvas.toBlob(resolve, 'image/png');
    });
    if (!blob) throw new Error('The figure is too large for a PNG');
    return withPngDpi(new Uint8Array(await blob.arrayBuffer()), PNG_DPI);
}

export async function figureFile(svg, figure) {
    if (figure.format === 'svg')
        return new Blob([svg], { type: 'image/svg+xml' });
    if (figure.format === 'png')
        return new Blob([await svgToPng(svg, figure)], { type: 'image/png' });
    const { width, height } = figure;
    const pdf = await window.electronAPI.figureToPdf({ svg, width, height });
    return new Blob([pdf], { type: 'application/pdf' });
}
