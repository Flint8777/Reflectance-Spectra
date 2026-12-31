import { strToU8, zipSync } from 'fflate';

// 書き出す図を、データ（CSV）と、それを matplotlib で描く Python のスクリプトにする。
// アプリに無い調整（吸収帯の印・注記など）を、図を作り直さずに足せるようにするため

const PX_TO_PT = 72 / 96;
const round = (v, digits) => Number(v.toFixed(digits));
// JSON の文字列と数値は、そのまま Python のリテラルになる
const literal = (v) => (v === undefined ? 'None' : JSON.stringify(v));

const ENTITIES = {
    lt: '<',
    gt: '>',
    nbsp: '\u00a0',
    times: '×',
    plusmn: '±',
    deg: '°',
    mu: 'μ',
    amp: '&',
};
const decode = (text) =>
    text.replace(
        /&(lt|gt|nbsp|times|plusmn|deg|mu|amp);/g,
        (_, name) => ENTITIES[name],
    );

function mathRun(text, open) {
    const italic = open.includes('i');
    const bold = open.includes('b');
    // \text は空白も「3+」の間隔も文字のまま組む。斜体と太字は数式の書体でしか出せない
    let out =
        italic || bold
            ? `\\math${bold ? 'bf' : ''}${italic ? 'it' : ''}{${text.replace(/[\\{}_^#%$&~ ]/g, '\\$&')}}`
            : `\\text{${text.replace(/[\\{}$]/g, '\\$&')}}`;
    if (open.includes('sub')) out = `_{${out}}`;
    if (open.includes('sup')) out = `^{${out}}`;
    return `$${out}$`;
}

// 名前に使える plotly の書き方（<sub> <sup> <i> <b>）を matplotlib の mathtext に直す
export function toMathtext(html) {
    const open = [];
    let out = '';
    for (const part of html.split(
        /(<\/?(?:sub|sup|i|b|em|strong)>|<br ?\/?>)/i,
    )) {
        const tag = /^<(\/?)(sub|sup|i|b|em|strong|br) ?\/?>$/i.exec(part);
        if (!tag) {
            const text = decode(part);
            if (text === '') continue;
            out += open.length
                ? mathRun(text, open)
                : text.replaceAll('$', '\\$');
            continue;
        }
        const written = tag[2].toLowerCase();
        const name = { em: 'i', strong: 'b' }[written] ?? written;
        if (name === 'br') out += '\n';
        else if (!tag[1]) open.push(name);
        else if (open.includes(name)) open.splice(open.lastIndexOf(name), 1);
    }
    // matplotlib は、下線で始まる名前を凡例に出さない
    return out.startsWith('_') ? `$\\_$${out.slice(1)}` : out;
}

// スペクトルごとに x と y の 2 列。切れ目の値と、短いスペクトルの残りは空にする
export function spectraCsv(data) {
    const quote = (text) => `"${text.replaceAll('"', '""')}"`;
    const header = data.flatMap(({ name }) => {
        const plain = name.replace(/\s+/g, ' ');
        return [quote(`${plain}: x`), quote(`${plain}: y`)];
    });
    const cell = (v) => (Number.isFinite(v) ? String(v) : '');
    const rows = [header.join(',')];
    const length = data.reduce((n, t) => Math.max(n, t.x.length), 0);
    for (let i = 0; i < length; i++)
        rows.push(
            data.flatMap(({ x, y }) => [cell(x[i]), cell(y[i])]).join(','),
        );
    // BOM が無いと、Excel が名前の µ などを文字化けさせる
    return `\uFEFF${rows.join('\n')}\n`;
}

const rangeLiteral = ({ range }) => `(${range.map(literal).join(', ')})`;
const ticksLiteral = ({ dtick, minorDtick }) =>
    typeof dtick === 'number'
        ? `(${literal(dtick)}, ${literal(minorDtick)})`
        : 'None';

function legendLines({ legend, legendColumns }, figure) {
    if (figure.legend === 'none') return [];
    const box =
        'fontsize=FONT * 0.9, fancybox=False, framealpha=1, edgecolor="black"';
    let call = `ax.legend(loc="upper left", bbox_to_anchor=(${round(legend.x, 3)}, ${round(legend.y, 3)}), borderaxespad=0, ${box})`;
    if (figure.legend === 'right')
        call = `fig.legend(loc="outside right upper", ${box})`;
    else if (legend.orientation === 'h')
        call = `fig.legend(loc="outside upper left", ncols=${legendColumns}, fontsize=FONT * 0.9, frameon=False)`;
    return ['', `legend = ${call}`, 'legend.get_frame().set_linewidth(0.5)'];
}

const spectrumLine = (t) => {
    const label = t.showlegend === false ? 'None' : literal(toMathtext(t.name));
    const width = round(t.line.width * PX_TO_PT, 3);
    return `    (${label}, ${literal(t.line.color)}, ${width}, ${t.opacity ?? 1}),`;
};

// drawn は、画面の外に描いた図から読んだもの。data は間引く前の全部の点
export function matplotlibScript(drawn, figure) {
    const { data, xaxis, yaxis, baselines } = drawn;
    const lines = [
        '# /// script',
        '# requires-python = ">=3.10"',
        '# dependencies = ["matplotlib>=3.8", "numpy"]',
        '# ///',
        '# Figure exported from Reflectance Spectra Viewer.',
        '# "uv run <this file>" draws it as PNG, PDF and SVG next to this file.',
        '# The data are read from the .csv file with the same name.',
        'from pathlib import Path',
        '',
        'import matplotlib',
        '',
        'matplotlib.use("Agg")',
        'import matplotlib.pyplot as plt',
        'import numpy as np',
        'from matplotlib import font_manager',
        'from matplotlib.ticker import MultipleLocator',
        '',
        'HERE = Path(__file__).resolve()',
        `WIDTH, HEIGHT = ${figure.width}, ${figure.height}  # mm`,
        `FONT = ${figure.fontSize}  # pt`,
        `X_LABEL = ${literal(toMathtext(xaxis.title))}`,
        `Y_LABEL = ${literal(toMathtext(yaxis.title))}`,
        `X_RANGE = ${rangeLiteral(xaxis)}`,
        `Y_RANGE = ${rangeLiteral(yaxis)}`,
        '# (major, minor) tick steps. None: no ticks',
        `X_TICKS = ${ticksLiteral(xaxis)}`,
        `Y_TICKS = ${ticksLiteral(yaxis)}`,
        '# (name in the legend, color, line width in pt, opacity), in the column order of the .csv file',
        'SPECTRA = [',
        ...data.map(spectrumLine),
        ']',
        '',
        'installed = set(font_manager.get_font_names())',
        'FONTS = [f for f in ("Arial", "Liberation Sans", "Yu Gothic", "Hiragino Sans", "DejaVu Sans") if f in installed]',
        'plt.rcParams.update({',
        '    "font.family": FONTS,',
        '    "font.size": FONT,',
        '    "mathtext.fontset": "custom",',
        '    "mathtext.default": "regular",',
        '    "mathtext.rm": FONTS[0],',
        '    "mathtext.it": f"{FONTS[0]}:italic",',
        '    "mathtext.bf": f"{FONTS[0]}:bold",',
        '    "mathtext.bfit": f"{FONTS[0]}:italic:bold",',
        '    # Keep text as text in PDF and SVG',
        '    "pdf.fonttype": 42,',
        '    "svg.fonttype": "none",',
        '})',
        '',
        'data = np.genfromtxt(HERE.with_suffix(".csv"), delimiter=",", skip_header=1, encoding="utf-8", ndmin=2)',
        'fig, ax = plt.subplots(figsize=(WIDTH / 25.4, HEIGHT / 25.4), layout="constrained")',
        'for i, (name, color, width, alpha) in enumerate(SPECTRA):',
        '    ax.plot(data[:, 2 * i], data[:, 2 * i + 1], color=color, lw=width, alpha=alpha, label=name)',
        ...baselines.map(
            (y) => `ax.axhline(${literal(y)}, color="black", lw=0.75, ls="--")`,
        ),
        '',
        'ax.set(xlim=X_RANGE, ylim=Y_RANGE, xlabel=X_LABEL, ylabel=Y_LABEL)',
        'for axis, steps in ((ax.xaxis, X_TICKS), (ax.yaxis, Y_TICKS)):',
        '    if steps is None:',
        '        axis.set_ticks([])',
        '        continue',
        '    axis.set_major_locator(MultipleLocator(steps[0]))',
        '    axis.get_major_formatter().set_useOffset(False)',
        '    axis.get_major_formatter().set_scientific(False)',
        '    if steps[1]:',
        '        axis.set_minor_locator(MultipleLocator(steps[1]))',
        'ax.tick_params(which="major", length=3, width=0.75, labelsize=FONT * 0.9)',
        'ax.tick_params(which="minor", length=1.75, width=0.5)',
        'ax.spines[:].set_linewidth(0.75)',
        ...(figure.frame === 'open'
            ? ['ax.spines[["top", "right"]].set_visible(False)']
            : []),
        ...legendLines(drawn, figure),
        '',
        'for suffix in (".png", ".pdf", ".svg"):',
        '    fig.savefig(HERE.with_suffix(suffix), dpi=600)',
    ];
    return `${lines.join('\n')}\n`;
}

export function matplotlibZip(drawn, figure, name) {
    return zipSync({
        [`${name}.py`]: strToU8(matplotlibScript(drawn, figure)),
        [`${name}.csv`]: strToU8(spectraCsv(drawn.data)),
    });
}
