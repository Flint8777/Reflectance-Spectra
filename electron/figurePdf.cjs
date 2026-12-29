// SVG の図を、図と同じ大きさの 1 ページの PDF にする

const MM_PER_INCH = 25.4;
const MAX_SVG_LENGTH = 100 * 1024 * 1024;

function isFigureRequest(request) {
    const mm = (v) => Number.isFinite(v) && v >= 10 && v <= 1000;
    return (
        typeof request?.svg === 'string' &&
        request.svg.startsWith('<svg') &&
        request.svg.length <= MAX_SVG_LENGTH &&
        mm(request.width) &&
        mm(request.height)
    );
}

// 図の外のものは読ませない
const pageOf = (svg) => `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>html,body{margin:0}svg.main-svg{display:block}</style>
${svg}`;

// loadPage(html) は、JavaScript を切った見えないページの { webContents, close } を返す
async function figureToPdf(request, loadPage) {
    if (!isFigureRequest(request)) throw new Error('Invalid figure');
    const page = await loadPage(pageOf(request.svg));
    try {
        return await page.webContents.printToPDF({
            printBackground: true,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            pageSize: {
                width: request.width / MM_PER_INCH,
                height: request.height / MM_PER_INCH,
            },
            pageRanges: '1',
        });
    } finally {
        page.close();
    }
}

module.exports = { figureToPdf, isFigureRequest };
