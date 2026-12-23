// 凡例の並び。左パネル・スタックの上下・書き出す図の凡例が、どれもこの順を使う

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// 今のグループの行を、並べ替えたうえでファイルごとにまとめる。
// 返すのは [{ fname, members: [entries の番号, ...] }]
export function groupLegendFiles({
    filesInfo,
    traceGroupIds,
    activeGroupId,
    sortKey,
    sortOrder,
}) {
    const fileOf = (idx) => filesInfo[idx] || '';
    const items = filesInfo
        .map((_, idx) => idx)
        .filter((idx) => traceGroupIds[idx] === activeGroupId);
    if (sortKey !== 'custom') {
        const sign = sortOrder === 'asc' ? 1 : -1;
        const keyed = new Map(
            items.map((idx) => {
                const name = fileOf(idx).toLowerCase();
                return [idx, { name, ext: name.split('.').pop() }];
            }),
        );
        items.sort((i, j) => {
            const a = keyed.get(i);
            const b = keyed.get(j);
            const byExt = sortKey === 'ext' ? compareText(a.ext, b.ext) : 0;
            return sign * (byExt || compareText(a.name, b.name));
        });
    }
    const byFile = new Map();
    for (const idx of items) {
        const fname = fileOf(idx);
        if (!byFile.has(fname)) byFile.set(fname, []);
        byFile.get(fname).push(idx);
    }
    return [...byFile].map(([fname, members]) => ({ fname, members }));
}
