// The QR encoder, as a black box.
//
// Build 9's brief says: "The encoder is the vendored public/js/qr.js; treat it as
// a black box and only call it."
//
// That file does not exist in the course repository, so the encoder itself is
// vendored alongside this wrapper as public/js/qrcode-generator.mjs — the MIT
// licensed library by Kazuhiko Arase (qrcode-generator 2.0.4), copyright notice
// intact. It is vendored rather than installed because this project has no
// dependencies and the browser needs a file it can load directly.
//
// This wrapper exists so the rest of the app depends on a small, stable interface
// instead of a library's API, and so swapping the encoder means changing one file.

import qrcode from './qrcode-generator.mjs';

// Error correction level M. Higher levels survive a dirtier screen but hold less
// data; a ticket code is short, so M is comfortable.
const ERROR_CORRECTION = 'M';

// Builds the module grid for a string. Returns { size, modules: boolean[][] },
// where modules[row][col] is true for a dark square.
export function qrModules(text) {
  const value = String(text ?? '');
  if (value === '') throw new TypeError('qrModules needs some text');

  // typeNumber 0 lets the library choose the smallest version that fits.
  const qr = qrcode(0, ERROR_CORRECTION);
  qr.addData(value);
  qr.make();

  const size = qr.getModuleCount();
  const modules = [];
  for (let row = 0; row < size; row += 1) {
    const line = [];
    for (let col = 0; col < size; col += 1) line.push(qr.isDark(row, col));
    modules.push(line);
  }
  return { size, modules };
}

// Renders to an SVG data URL, so a page can put it in an <img> with no canvas and
// no extra request. An <img> with a data: URL is allowed by the Content-Security
// -Policy in src/http/securityHeaders.js.
export function qrDataUrl(text, { scale = 6, margin = 4 } = {}) {
  const { size, modules } = qrModules(text);
  const total = (size + margin * 2) * scale;

  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!modules[row][col]) continue;
      const x = (col + margin) * scale;
      const y = (row + margin) * scale;
      path += `M${x} ${y}h${scale}v${scale}h-${scale}z`;
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${total}"`
    + ` viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">`
    + `<rect width="${total}" height="${total}" fill="#fff"/>`
    + `<path d="${path}" fill="#000"/>`
    + '</svg>';

  // btoa needs a byte string; the SVG is ASCII here, but encodeURIComponent keeps
  // this correct if a code ever contains anything else.
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}
