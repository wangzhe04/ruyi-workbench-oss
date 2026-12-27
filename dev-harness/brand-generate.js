#!/usr/bin/env node
'use strict';
// One source for the mark and the steward (docs/branding/source), one generator for everything that shows them.
//   node dev-harness/brand-generate.js           write every copy again
//   node dev-harness/brand-generate.js --check   exit 1 and name the copies that differ from the source
// No packages: the curves are flattened, filled and written as an .ico right here.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = 'docs/branding/source';
const MARK = JSON.parse(fs.readFileSync(path.join(ROOT, SOURCE, 'mark.json'), 'utf8'));
require(path.join(ROOT, SOURCE, 'steward-kit.js'));
require(path.join(ROOT, SOURCE, 'steward-figure.js'));
const FIGURE = globalThis.C2;

// The state of the program -> the state of the drawing. `done` is drawn, but the page has no such state (steward-presence.js):
// the program knows that an answer has ended, not that the work is done.
const PAGE_STATES = Object.freeze({ idle: 'idle', listening: 'listening', thinking: 'thinking', working: 'working', waiting_you: 'waiting', error: 'error', sleeping: 'sleeping' });
const FILE_NAMES = Object.freeze({ idle: 'ready', listening: 'listening', thinking: 'thinking', working: 'working', waiting: 'waiting', done: 'done', error: 'error', sleeping: 'resting' });
const FIGURE_SIZES = Object.freeze(['L', 'M', 'S']);   // from 40 px, 24 to 39 px, up to 23 px
const ICON_SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 256]);
const NOTE = 'Written by dev-harness/brand-generate.js from docs/branding/source. Do not edit by hand.';
const freeFor = size => size >= 40 ? 256 : size >= 24 ? 28 : size >= 18 ? 20 : 16;
const tileFor = size => size >= 40 ? 256 : size;

/* ---------- outlines ---------- */
// 'M x y C ... Z' -> closed polylines
function flatten(d, scale = 1, steps = 24) {
  const lines = [];
  let at = null, line = null;
  for (const [, letter, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+/g) || []).map(v => Number(v) * scale);
    if (letter === 'M') { at = [n[0], n[1]]; line = [at]; lines.push(line); }
    else if (letter === 'C') for (let i = 0; i < n.length; i += 6) {
      const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6), [x0, y0] = at;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
        line.push([a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3]);
      }
      at = [x3, y3];
    } else if (letter !== 'Z') throw new Error(`only M, C and Z are allowed, found ${letter}`);
  }
  return lines;
}
// Exact share of every pixel that lies inside simple closed outlines (signed areas, summed along each row).
function coverage(lines, size) {
  const sum = new Float64Array(size * (size + 1));
  const cell = (row, x0, x1, dy) => {   // one straight piece inside one row, x may run over several cells
    const left = Math.min(x0, x1), right = Math.max(x0, x1);
    for (let c = Math.max(0, Math.floor(left)); c < size && c <= right; c++) {
      const a = Math.max(left, c), b = Math.min(right, c + 1);
      if (b < a) continue;
      const part = right > left ? dy * (b - a) / (right - left) : dy;
      const share = 1 - ((a + b) / 2 - c);
      sum[row * (size + 1) + c] += part * share; sum[row * (size + 1) + c + 1] += part * (1 - share);
      if (right === left) break;
    }
  };
  for (const line of lines) line.forEach((p, i) => {
    const q = line[(i + 1) % line.length], down = q[1] > p[1] ? 1 : -1, [a, b] = down > 0 ? [p, q] : [q, p];
    if (a[1] === b[1]) return;
    const xAt = y => a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]);
    for (let row = Math.max(0, Math.floor(a[1])); row < size && row < b[1]; row++) {
      const y0 = Math.max(a[1], row), y1 = Math.min(b[1], row + 1);
      if (y1 > y0) cell(row, xAt(y0), xAt(y1), down * (y1 - y0));
    }
  });
  const out = new Float64Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0, run = 0; x < size; x++) { run += sum[y * (size + 1) + x]; out[y * size + x] = Math.min(1, Math.abs(run)); }
  return out;
}
function roundedSquare(size, corner) {
  const r = size * corner, k = r * 0.4477, s = size, n = v => Number(v.toFixed(6));
  const c = (...v) => 'C' + v.map(n).join(' ');
  const straight = (x0, y0, x1, y1) => c(x0, y0, x1, y1, x1, y1);
  return `M${n(r)} 0` + straight(r, 0, s - r, 0) + c(s - k, 0, s, k, s, r) + straight(s, r, s, s - r) + c(s, s - k, s - k, s, s - r, s)
    + straight(s - r, s, r, s) + c(k, s, 0, s - k, 0, s - r) + straight(0, s - r, 0, r) + c(0, k, k, 0, r, 0) + 'Z';
}

/* ---------- pictures ---------- */
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
// RGBA, top row first
function tilePixels(size) {
  const drawing = tileFor(size), big = drawing === 256, C = MARK.colour;
  const ground = coverage(flatten(roundedSquare(size, big ? MARK.corner.large : MARK.corner.small)), size);
  const sign = coverage(flatten(MARK.tile[drawing], size / drawing), size);
  const top = rgb(big ? C.tileTop : C.tile), bottom = rgb(big ? C.tileBottom : C.tile), white = rgb(C.white), out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, t = (y + 0.5) / size;
    for (let k = 0; k < 3; k++) { const blue = top[k] + (bottom[k] - top[k]) * t; out[i * 4 + k] = Math.round(blue + (white[k] - blue) * sign[i]); }
    out[i * 4 + 3] = Math.round(ground[i] * 255);
  }
  return out;
}
// A picture inside an .ico: 32 bit, last row first, then an empty mask
function icoBitmap(size, pixels) {
  const head = Buffer.alloc(40), mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size), body = Buffer.alloc(size * size * 4);
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(body.length + mask.length, 20);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, to = ((size - 1 - y) * size + x) * 4;
    body[to] = pixels[from + 2]; body[to + 1] = pixels[from + 1]; body[to + 2] = pixels[from]; body[to + 3] = pixels[from + 3];
  }
  return Buffer.concat([head, body, mask]);
}
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = data => { let c = 0xffffffff; for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(size, pixels) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
  const head = Buffer.alloc(13), rows = Buffer.alloc(size * (size * 4 + 1));
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function ico() {
  const images = ICON_SIZES.map(size => size === 256 ? png(size, tilePixels(size)) : icoBitmap(size, tilePixels(size)));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((image, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = ICON_SIZES[i] & 255; head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6); head.writeUInt32LE(image.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...images]);
}
function pngData(file) {
  const out = [];
  for (let at = 8; at < file.length; at += file.readUInt32BE(at) + 12) if (file.toString('latin1', at + 4, at + 8) === 'IDAT') out.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
  return Buffer.concat(out);
}
// What an .ico shows, so that two files can be compared although their compressed bytes differ between versions of Node.
function icoContents(file) {
  if (file.length < 6 || file.readUInt16LE(2) !== 1) return ['no icon'];
  return Array.from({ length: file.readUInt16LE(4) }, (_, i) => {
    const at = 6 + 16 * i, data = file.subarray(file.readUInt32LE(at + 12), file.readUInt32LE(at + 12) + file.readUInt32LE(at + 8));
    const body = data[0] === 137 ? zlib.inflateSync(pngData(data)) : data;
    return `${file[at] || 256}:${require('crypto').createHash('sha256').update(body).digest('hex')}`;
  });
}

/* ---------- texts ---------- */
const LABEL = 'role="img" aria-label="如意"';
const NS = 'xmlns="http://www.w3.org/2000/svg"';
const themed = (dark, light) => `<style>path{fill:${light}}@media(prefers-color-scheme:dark){path{fill:${dark}}}</style>`;
const freeSvg = n => `<svg ${NS} viewBox="0 0 ${n} ${n}" ${LABEL}>${themed(MARK.colour.dark, MARK.colour.light)}<path d="${MARK.free[n]}"/></svg>\n`;
const monoSvg = n => `<svg ${NS} viewBox="0 0 ${n} ${n}" ${LABEL}><path fill="currentColor" d="${MARK.free[n]}"/></svg>\n`;
function tileSvg(n, attributes = `${NS} viewBox="0 0 ${n} ${n}" ${LABEL}`) {
  const C = MARK.colour, big = Number(n) === 256, r = Number((n * (big ? MARK.corner.large : MARK.corner.small)).toFixed(3));
  const defs = big ? `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.tileTop}"/><stop offset="1" stop-color="${C.tileBottom}"/></linearGradient></defs>` : '';
  return `<svg ${attributes}>${defs}<rect width="${n}" height="${n}" rx="${r}" fill="${big ? 'url(#g)' : C.tile}"/><path fill="${C.white}" d="${MARK.tile[n]}"/></svg>`;
}
// The parts of one drawing of the steward: hair, two eyes, and the sign beside it (empty when the state has none)
function parts(state, size) {
  const all = FIGURE.layers(state, size, 'A').map(([, d, colour]) => ({ d, colour }));
  return { hair: all[0].d, eyes: [all[1].d, all[2].d], sign: all.slice(3).map(p => p.d), tone: all[3] ? { g: 'gold', r: 'red', b: 'blue' }[all[3].colour] : '' };
}
const RED = Object.freeze({ light: '#c23a3a', dark: '#ee7070' }), GREY = Object.freeze({ light: '#8d98b0', dark: '#6f7a92' });
function stewardSvg(state, size) {
  const C = MARK.colour, p = parts(state, size), tone = { gold: 'g', red: 'r', blue: 'b' }[p.tone], body = state === 'sleeping' ? 'z' : 'b';
  const colours = k => `.b{fill:${k ? C.dark : C.light}}.g{fill:${k ? C.goldDark : C.goldLight}}.r{fill:${k ? RED.dark : RED.light}}.z{fill:${k ? GREY.dark : GREY.light}}`;
  const one = (d, c) => `<path class="${c}" fill-rule="evenodd" d="${d}"/>`;
  return `<svg ${NS} viewBox="${FIGURE.VB[size].join(' ')}" role="img" aria-label="管家：${FIGURE.NAME[state]}"><style>${colours(0)}@media(prefers-color-scheme:dark){${colours(1)}}</style>`
    + [one(p.hair, body), ...p.eyes.map(d => one(d, body)), ...p.sign.map(d => one(d, tone))].join('') + '</svg>\n';
}
// The figure as it stands in index.html before any script has run: at rest, large and in the size beside a sentence
function pageFigure(indent) {
  return ['L', 'M'].map(size => {
    const p = parts('idle', size);
    return `${indent}<svg class="sa-svg" data-size="${size}" viewBox="${FIGURE.VB[size].join(' ')}" aria-hidden="true"><g class="sa-figure"><path class="sa-hair" d="${p.hair}"/><g class="sa-look">`
      + p.eyes.map(d => `<path class="sa-eye" d="${d}"/>`).join('') + '</g></g></svg>';
  }).join('\n');
}
// The glyph for 13 to 15 px: the ready figure of the smallest size, moved into the 24 x 24 grid of icons.js
function glyph() {
  const p = parts('idle', 'S'), all = [p.hair, ...p.eyes], points = all.flatMap(d => flatten(d).flat());
  const xs = points.map(q => q[0]), ys = points.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = 22 / Math.max(x1 - x0, y1 - y0), dx = 12 - (x0 + x1) / 2 * k, dy = 12 - (y0 + y1) / 2 * k;
  return all.map(d => { let i = 0; return d.replace(/-?\d*\.?\d+/g, v => { const out = Number(v) * k + (i++ % 2 ? dy : dx); return String(Number(out.toFixed(2))); }); }).join('');
}
const encode = svg => svg.replace(/"/g, "'").replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/ /g, '%20');
// The outline alone, cropped to itself, as a mask for the quiet marks behind empty places
function maskSvg() {
  const points = flatten(MARK.free[256]).flat(), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys)), w = Math.ceil(Math.max(...xs)) - x, h = Math.ceil(Math.max(...ys)) - y;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}"><path fill="#000" d="${MARK.free[256]}"/></svg>`;
}
const markScript = () => `'use strict';
// ${NOTE}
// The mark of Ruyi. Every size has a drawing of its own; the colour is the one of the text around it, or \`fill\`.
const OUTLINES = Object.freeze({
${Object.entries(MARK.free).map(([n, d]) => `  ${n}: '${d}',`).join('\n')}
});
export function buildRuyiMark(size, fill = 'currentColor') {
  const NS = 'http://www.w3.org/2000/svg';
  const box = size >= 40 ? 256 : size >= 24 ? 28 : size >= 18 ? 20 : 16;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', \`0 0 \${box} \${box}\`);
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  const mark = document.createElementNS(NS, 'path');
  mark.setAttribute('fill', fill); mark.setAttribute('d', OUTLINES[box]);
  svg.appendChild(mark);
  return svg;
}
`;
function figureScript() {
  const state = (name, size) => {
    const p = parts(PAGE_STATES[name], size);
    return `    ${name}: { hair: '${p.hair}', eyes: ['${p.eyes.join("', '")}'], sign: '${p.sign.join('')}', tone: '${p.tone}' },`;
  };
  return `'use strict';
// ${NOTE}
// The steward: hair, two eyes and the sign beside it, for every state of steward-presence.js and three sizes
// (L from 40 px, M from 24 to 39 px, S below). steward-avatar.js puts them on the page.
export const STEWARD_FIGURE = Object.freeze({
${FIGURE_SIZES.map(size => `  ${size}: Object.freeze({\n    viewBox: '${FIGURE.VB[size].join(' ')}',\n${Object.keys(PAGE_STATES).map(name => state(name, size)).join('\n')}\n  }),`).join('\n')}
});
`;
}

/* ---------- where everything goes ---------- */
function between(text, name, body, open = '<!-- ', close = ' -->') {
  const from = text.indexOf(`${open}brand:${name}${close}`), to = text.indexOf(`${open}/brand:${name}${close}`);
  if (from < 0 || to < from) throw new Error(`the place for "${name}" is missing`);
  const start = from + `${open}brand:${name}${close}`.length, tail = text.slice(text.lastIndexOf('\n', to), to);
  return `${text.slice(0, start)}\n${body}${tail}${text.slice(to)}`;
}
function swap(text, pattern, value, times = 1) {
  let n = 0;
  const out = text.replace(pattern, (...m) => { n += 1; return typeof value === 'function' ? value(n, ...m) : value; });
  if (n !== times) throw new Error(`expected ${times} place(s) for ${pattern}, found ${n}`);
  return out;
}
const PUBLIC = 'ruyi-workbench/app/public';
const C = MARK.colour;
const EDITED = Object.freeze({
  [`${PUBLIC}/index.html`]: text => {
    text = swap(text, /<link rel="icon" href="[^"]*" \/>/g, `<link rel="icon" href="data:image/svg+xml,${encode(tileSvg(16, "xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'"))}" />`);
    text = between(text, 'mark', `              <svg viewBox="0 0 256 256" width="48" height="48" role="img" aria-label="如意 Ruyi" data-i18n-attr="aria-label:brand.name"><path fill="var(--brand-qh)" d="${MARK.free[256]}"/></svg>`);
    text = between(text, 'assist', `              <svg viewBox="0 0 20 20" width="18" height="18"><path fill="currentColor" d="${MARK.free[20]}"/></svg>`);
    return between(text, 'steward', pageFigure('          '));
  },
  [`${PUBLIC}/js/icons.js`]: text => between(text, 'lensSteward', `  lensSteward: [\n    ['path', { d: '${glyph()}', ...F }],\n  ],`, '// ', ''),
  [`${PUBLIC}/css/tokens.css`]: text => swap(text, /--ruyi-cloud: url\("[^"]*"\);/g, `--ruyi-cloud: url("data:image/svg+xml,${encode(maskSvg())}");`),
  [`${PUBLIC}/css/themes/color-schemes.css`]: text => swap(text, /--brand-qh: #[0-9a-f]{6}; --brand-au: #[0-9a-f]{6};/g,
    n => n === 1 ? `--brand-qh: ${C.dark}; --brand-au: ${C.goldDark};` : `--brand-qh: ${C.light}; --brand-au: ${C.goldLight};`, 2),
  'ruyi-workbench/desktop/RuyiDesktop.cs': text => {
    text = between(text, 'loadingColours', `                + ":root{--qh:${C.dark};--bg:#0e1526;--ring:rgba(${rgb(C.dark)},.15)}"\n                + "body[data-theme='light']{--qh:${C.light};--bg:#f3f5f9;--ring:rgba(${rgb(C.light)},.15)}"`, '// ', '');
    return between(text, 'loadingMark', `                + "<svg class='mark' width='48' height='48' viewBox='0 0 256 256'><path fill='var(--qh)' d='${MARK.free[256]}'/></svg>"`, '// ', '');
  },
});
function outputs() {
  const out = new Map(), b = 'docs/branding/';
  const named = { 256: '', 28: '-28', 20: '-20', 16: '-small' };
  for (const n of Object.keys(MARK.free)) { out.set(`${b}ruyi-mark${named[n]}.svg`, freeSvg(n)); out.set(`${b}ruyi-mark-mono${named[n]}.svg`, monoSvg(n)); }
  for (const n of Object.keys(MARK.tile)) out.set(`${b}ruyi-tile${{ ...named, 32: '-32', 24: '-24' }[n]}.svg`, tileSvg(n) + '\n');
  for (const state of FIGURE.STATES) for (const [size, tail] of [['L', ''], ['M', '-28'], ['S', '-20']]) out.set(`${b}steward/${FILE_NAMES[state]}${tail}.svg`, stewardSvg(state, size));
  out.set(`${PUBLIC}/js/brand-mark.js`, markScript());
  out.set(`${PUBLIC}/js/steward-figure.js`, figureScript());
  out.set('ruyi-workbench/desktop/ruyi.ico', ico());
  for (const [file, edit] of Object.entries(EDITED)) out.set(file, edit(fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')));
  return out;
}
function same(file, wanted) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return false;
  const now = fs.readFileSync(full);
  if (Buffer.isBuffer(wanted)) return JSON.stringify(icoContents(now)) === JSON.stringify(icoContents(wanted));
  return now.toString('utf8').replace(/\r\n/g, '\n') === wanted;
}
const differing = () => [...outputs()].filter(([file, wanted]) => !same(file, wanted)).map(([file]) => file);
function write() {
  const changed = [];
  for (const [file, wanted] of outputs()) {
    if (same(file, wanted)) continue;
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), wanted);
    changed.push(file);
  }
  return changed;
}

module.exports = { MARK, FIGURE, PAGE_STATES, FIGURE_SIZES, ICON_SIZES, parts, glyph, tilePixels, png, ico, icoContents, outputs, differing, write, freeFor, flatten, coverage };
if (require.main === module) {
  if (process.argv.includes('--check')) {
    const wrong = differing();
    for (const file of wrong) console.log(`differs from ${SOURCE}: ${file}`);
    console.log(wrong.length ? `BRAND: ${wrong.length} copies differ. Run node dev-harness/brand-generate.js` : 'BRAND: every copy is the one of the source');
    process.exitCode = wrong.length ? 1 : 0;
  } else {
    const changed = write();
    console.log(changed.length ? changed.map(f => `written: ${f}`).join('\n') : 'BRAND: nothing to write');
  }
}
