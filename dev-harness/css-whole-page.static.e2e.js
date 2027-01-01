#!/usr/bin/env node
'use strict';
// 4.0: a small change must not make the browser style the whole page again.
//   The browser keeps ONE note for every :has() of all sheets: what has to be styled again when something in the page comes, goes or changes. Two kinds of rules
//   blow that note up to "everything", for every change anywhere (4.0 preview: 25 ms for one <span>, 0.2 ms without them):
//   1 :has() on something above, and what is dressed below it has no class, id, attribute or tag to be found by (`.a:has(.b) > *`, `… > :not(.c)`, `… :first-child`)
//   2 :has() on html, body, main, the frame and its two big parts, or on what has no class, id or tag of its own (`:has(.b) .c`, `*:has(…)`, `[data-look]:has(…)`, `:where(:has(…))`):
//     every change in the page stands below it. Measured on a page of 7800 elements, 2500 of them dressed: 2.5 to 8 ms for one <span>, 0 without.
//   3 :has() that asks for something without a name (`:has(> :not(.b))`, `:has(*)`, `:has(> :nth-child(5))`): any change below may be it. Those that are left stand in KNOWN with what they cost.
//   Instead: let the script that knows the state put a class on the element (js/page-marks.js). Nested rules count like all others.
//   How much one change really costs is measured in page-marks.browser.e2e.js.
const fs = require('fs');
const path = require('path');
const { createRunner } = require('./lib/harness');

const t = createRunner('CSS WHOLE PAGE STATIC');
const { ok } = t;
const CSS = path.join(__dirname, '../ruyi-workbench/app/public/css');

// Cuts at one of `marks` that stands outside of brackets and quotes.
function cut(text, marks) {
  const out = []; let depth = 0, from = 0, quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c; else if (c === '(' || c === '[') depth += 1; else if (c === ')' || c === ']') depth -= 1;
    else if (!depth && marks.includes(c)) { out.push(text.slice(from, i)); from = i + 1; }
  }
  return [...out, text.slice(from)].map(one => one.trim()).filter(Boolean);
}
// Every selector of a sheet, a nested one written out with what stands around it.
function selectorsOf(css) {
  const out = [], around = [], text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  let head = '', quote = '';
  for (const c of text) {
    if (quote) { head += c; if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; head += c; continue; }
    if (c === '}') { around.pop(); head = ''; continue; }
    if (c === ';') { head = ''; continue; }
    if (c !== '{') { head += c; continue; }
    const parents = around.at(-1) || null, rule = head.trim(); head = '';
    if (rule.startsWith('@')) { around.push(/^@(-webkit-)?keyframes/.test(rule) ? ['@'] : parents); continue; }
    if (parents?.[0] === '@') { around.push(parents); continue; }   // the steps of a movement
    const here = cut(rule, ',').flatMap(one => !parents ? [one] : parents.map(parent => one.includes('&') ? one.replaceAll('&', parent) : `${parent} ${one}`));
    out.push(...here); around.push(here);
  }
  return out;
}
const parts = selector => cut(selector.replace(/\s*([>+~])\s*/g, ' '), ' \n\r\t');
// [from, to, what stands inside] of every `name(…)`.
function inside(text, name) {
  const got = [];
  for (let at = text.indexOf(name + '('); at >= 0; at = text.indexOf(name + '(', at + 1)) {
    let depth = 0, i = at + name.length;
    for (; i < text.length; i++) { if (text[i] === '(') depth += 1; else if (text[i] === ')' && --depth === 0) break; }
    got.push([at, i + 1, text.slice(at + name.length + 1, i)]);
  }
  return got.filter((one, i) => !got.slice(0, i).some(other => other[1] > one[0]));
}
const without = (text, name) => inside(text, name).reverse().reduce((rest, [from, to]) => rest.slice(0, from) + rest.slice(to), text);
function canBeFound(part) {
  let rest = without(without(part, ':not'), ':has');
  for (const name of [':is', ':where']) if (inside(rest, name).some(([, , list]) => cut(list, ',').every(one => canBeFound(parts(one).at(-1))))) return true;
  rest = without(without(rest, ':is'), ':where').replace(/::?[a-z-]+(\([^)]*\))?/gi, '');
  return /[.#[]|^[a-z]/i.test(rest);
}
// What this part can be, one by one: itself, and what stands last in each word of its :is() and :where().
const bare = part => { const rest = without(without(without(without(part, ':not'), ':has'), ':is'), ':where'); return (/:root(?![\w-])/.test(rest) ? 'html' : '') + rest.replace(/::?[a-z-]+(\([^)]*\))?/gi, ''); };
const faces = part => [bare(part), ...[':is', ':where'].flatMap(name => inside(without(without(part, ':not'), ':has'), name).flatMap(([, , list]) => cut(list, ',').flatMap(one => faces(parts(one).at(-1) || ''))))];
const TOP = /(^(html|body|main)|[.](app-frame|app-body|app-views)|#(appFrame|appBody|appViews))(?![\w-])/, NAME = /[.#]|^[a-z]/i;
const aboveAll = part => faces(part).some(one => TOP.test(one)) || !faces(part).some(one => NAME.test(one.replace(/\[[^\]]*\]/g, '')));
const asksForAnything = selector => inside(selector, ':has').some(([, , list]) => cut(list, ',').some(one => parts(one).some(part => !canBeFound(part))));
function whyWholePage(selector) {
  const all = parts(selector), at = all.map((part, i) => (part.includes(':has(') ? i : -1)).filter(i => i >= 0);
  if (at.some(i => aboveAll(all[i]))) return 'stands above the whole page';
  if (at.some(i => i < all.length - 1) && !canBeFound(all.at(-1))) return 'dresses something without a name';
  if (asksForAnything(selector)) return 'asks for something without a name';
  return '';
}
// Milliseconds that one small change costs more with the rule than without it, on the real page with 125 threads (20,000 elements): elsewhere on the page, and inside of what the rule looks at.
// They are cheap for they dress few elements: the same kind of rule takes 25 ms when it stands above 2500 of them.
const SHELF = ':root[data-look="next"] .look-shelf-wide .look-shelf-results .look-work-grid';
const KNOWN = new Map([
  [SHELF + ':has(> :nth-child(5)):not(:has(> :nth-child(7)))', '0 and 0 ms with 6 works, 0 and 0.2 ms with 60'],
  [SHELF + ':has(> :nth-child(5)):not(:has(> :nth-child(9))) .hl-thumb', '0 and 0 ms with 6 works, 0 and 0.2 ms with 60'],
  [SHELF + ':has(> :nth-child(7)):not(:has(> :nth-child(9)))', '0 and 0 ms with 6 works, 0 and 0.2 ms with 60'],
  ['#quietCardHost:has(> :nth-child(4))', '0 and 0 ms'],
  ['#quietCardHost:has(> :nth-child(4)) .quiet-card', '0 and 0 ms'],
]);

const wrong = [
  ['.a:has(.b) > *', '.x .a:has(.b) > :not(.c, .d)', '.a:has(> .b) > :first-child', '.a:not(:has(.b)) :is(*, .c)', '.a { &:has(.b) { > * { color: red; } } }'],
  [':root:has(#x) .c', 'html:has(.b)', 'body:has(> .b) #y', '.app-frame:has(.b) .c', '.app-frame .app-body:not(:has(.b, .c))', ':root[data-look="next"] { & .app-body { &:has(.b) .c { color: red; } } }',
    '.a { @media print { :has(.b) & > :not(.c) { color: red; } } }', ':has(.b) .c', '*:has(.b) .c', '.x > *:has(.b)', '[data-look]:has(.b) .c', ':where(:has(.b)) .c', ':not(:has(.b)) .c', ':is(html, .z):has(.b) .c', ':is(body):has(.b)', ':is(:root, .z):has(.b) .c', ':where(.x main):has(.b) .c', 'main:has(.b) .c', '.app-views:has(.b) .c', '#appViews:has(.b)'],
  ['.a:has(> :not(.b)) .c', '.a:has(*) .c', '.a:has(.b > *) .c', '.a:not(:has(:not(.b))) .c', '.a:has(> :nth-child(5)) .c', '.a { &:has(.b, > :empty) .c { color: red; } }'],
], fine = ['.a:has(.b) > .c', '.app-frame-x:has(.b) .c', '.app-body .a:is(.b, [data-x]):has(.b) .c', '.a:has(> .b:nth-child(5)) .c', '.a:has([data-x]) .c', 'form:has(> .b) .c', ':is(html, body) .a:has(.b) .c', '.a:not(.app-frame):has(.b) .c', ":where(.a, .b):has(.c) .d", '.a:has(.b)', '.a:has(.b) > :is(label, .c)', '.a:has(.b) input:not(.c)', '.a > *', 'body.has-b #y', '.app-frame .c:has(.b)', '.a { &:has(.b) { color: red; & .c { color: red; } } }'];
const read = one => selectorsOf(one.includes('{') ? one : one + ' { color: red; }').map(whyWholePage).filter(Boolean);
const KINDS = ['dresses something without a name', 'stands above the whole page', 'asks for something without a name'], missed = wrong.flatMap((list, i) => list.filter(one => read(one)[0] !== KINDS[i]));
ok(!missed.length, `0 the reader finds the three kinds, also in nested rules and behind @media (${missed.join(' ;; ') || wrong.flat().length + ' examples'})`);
ok(fine.every(one => !read(one).length), `0 and leaves alone what is found by a name (${fine.filter(one => read(one).length).join(' ;; ') || fine.length + ' examples'})`);

const files = []; (function walk(dir) { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (file.endsWith('.css')) files.push(file); } })(CSS);
const seen = files.flatMap(file => selectorsOf(fs.readFileSync(file, 'utf8')).filter(one => one.includes(':has(')).map(selector => ({ file: path.relative(CSS, file).replace(/\\/g, '/'), selector, why: whyWholePage(selector) })));
const plain = selector => selector.replace(/\s+/g, ' '), known = one => KNOWN.has(plain(one.selector)) && one.why === KINDS[2], found = seen.filter(one => one.why && !known(one));
ok(files.length > 20 && seen.length > 100, `1 ${files.length} sheets, ${seen.length} selectors with :has()`);
for (const [n, why] of KINDS.map((why, i) => [i + 2, why])) {
  const these = found.filter(one => one.why === why);
  ok(!these.length, `${n} no :has() that ${why}: such a rule makes the browser style the whole page at every change; set a class instead, see js/page-marks.js${these.length ? ' → ' + these.slice(0, 5).map(one => `${one.file}: ${one.selector.slice(0, 160)}`).join(' ;; ') : ''}`);
}
ok([...KNOWN.keys()].every(selector => seen.some(one => plain(one.selector) === selector && known(one))), `5 what KNOWN lets through is still there (${[...KNOWN].map(([selector, ms]) => selector.split(' ').at(-1) + ' ' + ms).join(' ;; ')})`);
t.done();
