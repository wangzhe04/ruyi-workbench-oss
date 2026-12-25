'use strict';
// node tools/build.js : look.css from look-src.css, pic/ from mark3, and ../sample2.html from ../sample.html (read only)
const fs = require('fs'), path = require('path'), L = path.resolve(__dirname, '..'), D = path.resolve(L, '..'), rd = f => fs.readFileSync(path.join(D, f), 'utf8');
const BLUE = '#1d48b4', NIGHT = '#8fb0f7', GOLD = ['#dfa32b', '#efbb45'];
const svg = (n, dark) => fs.readFileSync(path.join(D, '../mark3/svg', (n.startsWith('waits') ? n.replace('waits', 'waiting-jia') : n) + (dark ? '-dark' : '') + '.svg'), 'utf8').trim().replaceAll('#2050c8', BLUE).replaceAll('#6b8ff2', NIGHT).replaceAll('#d99a1c', GOLD[0]).replaceAll('#f2c14e', GOLD[1]);
for (const n of ['ready', 'working', 'error', 'waits']) for (const s of ['', '-28']) for (const d of [0, 1]) fs.writeFileSync(path.join(L, 'pic', n + s + (d ? '-dark' : '') + '.svg'), svg(n + s, d));
const mark = /#first \.mark path \{[^\n]*\}/.exec(rd('L1/look.css'))[0];
const look = rd('L4/tools/look-src.css').replace('/*MARK*/', () => mark); fs.writeFileSync(path.join(L, 'look.css'), look);
const inline = look.replace(/url\(pic\/([a-z]+(?:-28)?)(-dark)?\.svg\)/g, (_, n, d) => `url("data:image/svg+xml,${svg(n, !!d).replace(/"/g, "'").replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`);
const once = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('expected once: ' + a.slice(0, 70) + ' ' + (s.split(a).length - 1)); return s.replace(a, () => b); };
let out = rd('sample.html'); const m = /const PARTS = (\{.*\});\r?\n/.exec(out); if (!m) throw new Error('no PARTS');
const P = JSON.parse(m[1]);
P.looks = { L4: inline, ...P.looks };
if (!P.app.includes('const leads =')) P.app = once(P.app, 'return `<div class="lane">${h}</div>`;', 'return `<div class="lane">${leads(h)}</div>`;') + `
/* the first sentence of an answer, when it fits on one line: at most 30 characters, a Latin letter or figure counts half; a word like 好。 takes the next sentence with it. The looks before 青墨 give it no other form */
function leads(h) { const len = s => [...s].reduce((x, c) => x + (c.charCodeAt(0) < 256 ? .5 : 1), 0); return h.replace(/(<div class="say"><p>)([^<]+)/g, (all, a, t) => { const p = t.match(/[^。！？]+[。！？]?/g) || [t]; let n = 1; if (len(p[0]) < 6 && p.length > 1) n = 2; const s = p.slice(0, n).join(''); return len(s) > 30 || !/[。！？]$/.test(s) ? all : a + '<span class="lead">' + s + '</span><span class="rest">' + p.slice(n).join('') + '</span>'; }); }
`;
const J = o => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');
out = out.replace(m[0], () => 'const PARTS = ' + J(P) + ';\n');
out = once(out, 'aria-label="外观"><button data-look="L1"', 'aria-label="外观"><button data-look="L4" title="青花的底和一种青，墨的字和一句大字，字疏一点">青墨</button><button data-look="L1"');
out = once(out, "at = { look: 'L1'", "at = { look: 'L4'"); out = once(out, "at.look = 'L1'; if", "at.look = 'L4'; if");
fs.writeFileSync(path.join(D, 'sample2.html'), out); console.log('sample2.html', (out.length / 1024).toFixed(0) + ' KB', /(?:href|src)=["']https?:/.test(out) ? 'OUTSIDE LINK' : 'no outside link');
