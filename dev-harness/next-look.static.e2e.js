#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面1: the new look (青墨). One page, one mark on <html> (data-look="next"), one more style sheet (css/looks/next.css), one switch in Settings.
//   1 the old page cannot change: the sheet of the new look speaks only below the mark, and the old sheets are the pinned ones, byte for byte
//   2 the mark comes with the page, and the server takes it away for whoever chose the old look (unit/look-default.test.js): nothing is painted in the wrong one
//   3 the switch: on for everybody who never chose, one word in the configuration, a sentence how to go back, both languages
//   4 its colours: every pair of text and ground at least 4.5 : 1, light and dark; nothing is left unset
//   5 its sizes, motion and narrow windows
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { createRunner } = require('./lib/harness');
const { contrast, strip, tokensFor } = require('./lib/css-colour');
const { LEGACY_STYLES_SHA256, LOOK_CSS_ROUTES, PUBLIC, readFrontendCss, readLayerPayload } = require('./read-frontend-css');

const t = createRunner('NEXT LOOK STATIC');
const { ok } = t;
const page = file => fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace(/\r\n/g, '\n');
const MARK = ':root[data-look="next"]', BASE = ':where(:root[data-look="next"])';   // BASE: for the plain elements; any class of an older sheet still wins over it

// Every rule of a sheet as [selector, the at-rules around it]. Keyframes are taken as one piece.
function rulesOf(css) {
  const out = [], around = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '}') { around.pop(); start = i + 1; continue; }
    if (css[i] === ';' && !around.length) { out.push([css.slice(start, i).trim(), []]); start = i + 1; continue; }
    if (css[i] !== '{') continue;
    const head = css.slice(start, i).trim();
    if (head.startsWith('@') && !/^@(font-face|page)/.test(head)) {
      if (/^@keyframes/.test(head)) { out.push([head, []]); let depth = 1; while (depth && ++i < css.length) { if (css[i] === '{') depth += 1; else if (css[i] === '}') depth -= 1; } start = i + 1; continue; }
      around.push(head); start = i + 1; continue;
    }
    out.push([head, [...around]]);
    i = css.indexOf('}', i); start = i + 1;
  }
  return out;
}
// The commas of a selector outside of brackets.
const each = selector => { const out = []; let depth = 0, last = 0; for (let i = 0; i < selector.length; i++) { if ('(['.includes(selector[i])) depth += 1; else if (')]'.includes(selector[i])) depth -= 1; else if (selector[i] === ',' && !depth) { out.push(selector.slice(last, i)); last = i + 1; } } return [...out, selector.slice(last)].map(one => one.trim()); };

(async () => {
  /* ═════ 1 the old page cannot change ═════ */
  const next = strip(page('css/looks/next.css')), rules = rulesOf(next);
  const loose = rules.filter(([head]) => (head.startsWith('@keyframes') ? !/^@keyframes look-/.test(head) : head.startsWith('@') || !each(head).every(one => one.startsWith(MARK) || one.startsWith(BASE + ' '))));
  ok(rules.length > 100 && !loose.length, `1 every rule of the new sheet begins with ${MARK} (${rules.length} rules)${loose.length ? ' → ' + loose.slice(0, 5).map(([head]) => head.slice(0, 90)).join(' ;; ') : ''}`);
  ok(crypto.createHash('sha256').update(readLayerPayload()).digest('hex') === LEGACY_STYLES_SHA256, '1 the sheets of the old page are the pinned ones: this look did not touch them');
  ok(JSON.stringify(LOOK_CSS_ROUTES) === '["css/looks/next.css"]', '1 there is one more sheet, not two');
  const html = page('index.html'), links = [...html.matchAll(/<link rel="stylesheet" href="\/(css\/[^"]+\.css)"/g)].map(match => match[1]);
  ok(links.at(-1) === LOOK_CSS_ROUTES[0] && page('styles.css').trimEnd().endsWith('@import url("/css/looks/next.css");'), '1 it stands behind all others, in the page and in the list of styles.css');
  ok(/^<!doctype html>\n<html [^>]*class="is-app" data-look="next">\n/.test(html) && html.split(' data-look="next"').length === 2, '1 index.html carries the mark, once, on <html>: whoever has not chosen the old look gets the new one from the first byte');

  /* ═════ 2 the mark before the first paint ═════ */
  const look = await import(pathToFileURL(path.join(PUBLIC, 'js/look.js')).href);
  const { normalizeConfig, serveStatic } = require('./lib/server-internals').loadServerInternals(['normalizeConfig', 'serveStatic', 'paths']);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('');
  ok(!/data-look|newLook/.test(inline) && !/localStorage/.test(page('js/look.js')), '2 no script and no note of the browser has a say in it: 3.5 noted "the old one" for everybody, and a window on another port knows no note');
  ok(look.wantsNextLook({ newLook: true }) === true && [{ newLook: false }, { newLook: 'true' }, { newLook: 1 }, {}, null].every(config => look.wantsNextLook(config) === false), '2 the configuration says so only with a true');

  /* ═════ 3 the switch ═════ */
  ok(normalizeConfig(null).config.newLook === true && normalizeConfig({ newLook: false }).config.newLook === false && normalizeConfig({ newLook: 'false' }).config.newLook === false && normalizeConfig({ newLook: 'yes' }).config.newLook === true, '3 on for a new installation and for whoever never chose; a false is a choice and stays (unit/look-default.test.js)');
  const { SETTINGS_CATALOG } = await import(pathToFileURL(path.join(PUBLIC, 'js/settings-catalog.js')).href);
  const shelf = SETTINGS_CATALOG.find(section => section.fields.some(field => field.key === 'newLook'));
  ok(shelf?.id === 'setcatAppearance' && shelf.fields.find(field => field.key === 'newLook').type === 'toggle', '3 it stands in Settings, beside light and dark');
  const zh = JSON.parse(page('locales/zh-CN.json')), en = JSON.parse(page('locales/en-US.json'));
  ok(zh['settings.catalog.newLook'] === '新界面' && /换回/.test(zh['settings.catalog.newLook.hint']) && /back/.test(en['settings.catalog.newLook.hint'])
    && zh['settings.catalog.newLook.hint'].length <= 60 && (zh['settings.catalog.newLook.hint'].match(/。/g) || []).length <= 2, '3 「新界面」, with one plain sentence how to go back, in both languages');

  const places = /顶栏|齿轮|停机键|右上角|盾牌|按两次停止/, gone = Object.keys(look.LOOK_WORDS), said = gone.map(key => zh[key]);
  ok(gone.length === 3 && said.every(text => places.test(text)) && gone.every(key => { const now = look.LOOK_WORDS[key]; return zh[now] && en[now] && !places.test(zh[now]); }), '3 sentences that name a place which has moved or say that Esc stops work are right while the new look is on');
  const copy = require('../docs/mockups/next-look/texts.json');
  const fallback = new Map([...html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)].map(([, key, text]) => [key, text]));
  const drift = copy.filter(({ key, zh: chinese, en: english }) => zh[key] !== chinese || en[key] !== english ||
    (fallback.has(key) && fallback.get(key) !== chinese));
  ok(!drift.length, `3 reviewed copy matches both languages and HTML fallbacks, with deleted hints gone: ${drift.map(row => row.key).join(', ')}`);
  ok(['look.canStop', 'look.canStopBypass'].every(key => zh[key].includes(`「${zh['rail.stopAll']}」`) && en[key].includes(en['rail.stopAll']) && !/[左右上下]角|左边|右边/.test(zh[key]) && !/lower|upper|left|right/.test(en[key])), '3 the promise in the questions about the widest rights is true at every width: it names the word that stops everything, not a corner where it does not always stand');
  // The words of the page that speak of such a place and are not replaced: each was looked at. "停机" is what one does to the steward, and that stays in Settings.
  const LOOKED_AT = ['settings.anthropicEndpoint.hint'], left = Object.keys(zh).filter(key => /顶栏|齿轮|停机键|右上角|左上角|盾牌/.test(zh[key]) && !gone.includes(key) && !LOOKED_AT.includes(key));
  ok(!left.length, `3 no other sentence of the page does${left.length ? ' → ' + left.join(', ') : ''}`);

  // One level, one name. In the new look the shield, Settings, the first steps and the records say what the sentence below the box says; the page of today keeps its words.
  const OLD = { zh: /智能自动|全自动|只做计划/, en: /smart auto|full(?:y )?[- ]?auto|plan only|ask me every step|edit files without asking/i }, named = look.LEVEL_WORDS, fresh = Object.values(named);
  ok(Object.keys(named).every(key => zh[key] && en[key]) && fresh.every(key => zh[key] && en[key] && !OLD.zh.test(zh[key]) && !OLD.en.test(en[key])), '3 every text that stands for one with an old name is there in both languages and has none of the old names');
  ok(['plan', 'default', 'acceptEdits', 'auto', 'bypass'].every(mode => named[`stewardShell.permission.${mode}.label`] === `look.rights.${mode}` && named[`stewardShell.permission.${mode}.hint`] === `look.rights.${mode}.hint`), '3 the shield and Settings call the five levels what the menu below the box calls them');
  const SAYS_OTHER = ['hl.savePlan'], still = Object.keys(zh).filter(key => (OLD.zh.test(zh[key]) || OLD.en.test(en[key])) && !named[key.replace(/\.plain$/, '')] && !Object.keys(look.LOOK_WORDS).includes(key) && !SAYS_OTHER.includes(key));   // hl.savePlan: a plan of motions. x.plain: the twin of x without Claude Code (js/claude-code-use.js); the new look replaces x first
  ok(!still.length, `3 no other text of the page says an old name${still.length ? ' → ' + still.join(', ') : ''}`);
  ok(!fresh.concat('look.rights.waits').some(key => /一定等|永远/.test(zh[key]) || /always wait/i.test(en[key])), '3 none of them promises that something always waits: it goes by how a command is written');

  // One thing, one name (4.0): the place on the disk is a folder wherever the new look speaks of it, and what ends a round is called by the word on its button.
  const { FOLDERS, STOPS } = await import(pathToFileURL(path.join(PUBLIC, 'js/look-words.js')).href);
  const PLACE = { zh: /工作区/, en: /workspace/i }, OTHER_PLACE = ['skills.builtin.command.summarizeChanges.description', 'privacy.coverage', 'privacy.channel.authenticatedMcpText'];   // the changes git knows of; the name of an interface
  const other = Object.keys(zh).filter(key => (PLACE.zh.test(zh[key]) || PLACE.en.test(en[key])) && !FOLDERS[key] && !named[key.replace(/\.plain$/, '')] && !look.LOOK_WORDS[key] && !OTHER_PLACE.includes(key) && !key.startsWith('settings.words.'));   // settings.words: what people type, never shown
  ok(!other.length, `3 a folder is called nothing else in the new look${other.length ? ' → ' + other.join(', ') : ''}`);
  ok(Object.entries({ ...FOLDERS, ...STOPS }).every(([old, now]) => zh[old] && zh[now] && en[now]) && Object.values(FOLDERS).every(key => !PLACE.zh.test(zh[key]) && !PLACE.en.test(en[key]))
    && Object.values(STOPS).every(key => /停下/.test(zh[key]) && !/停止/.test(zh[key])), '3 the texts that stand for them are there in both languages and have the one word: 文件夹, 停下');
  const hints = ['look.escNever', 'look.work.askStop', 'look.ask.thread'];
  ok(zh[STOPS['common.stop']] === '停下' && hints.every(key => !/停止/.test(zh[key])), '3 the hints of the new look name the button by its word');

  /* ═════ 4 its colours ═════ */
  const GROUNDS = ['--bg', '--panel', '--panel-2', '--panel-3', '--accent-soft', '--look-side', '--look-on', '--look-hover'];
  const PAIRS = [...GROUNDS.flatMap(ground => [['--ink', ground], ['--ink-2', ground], ['--muted', ground]]), ...['--bg', '--panel', '--panel-2', '--look-side'].flatMap(ground => ['--link', '--accent', '--danger-fg', '--warn-fg', '--ok-fg', '--info-fg', '--gold', '--ink-3'].map(text => [text, ground])),
    ['--accent-ink', '--accent'], ['--accent-ink', '--accent-hover'], ['--gold-ink', '--gold'], ['--ink', '--code-bg'], ['--ok-fg', '--ok-bg'], ['--warn-fg', '--warn-bg'], ['--danger-fg', '--danger-bg'], ['--info-fg', '--info-bg'], ['--gold', '--gold-soft'], ['--danger-fg', '--danger-soft'], ['--accent', '--accent-soft']];
  const css = readFrontendCss() + '\n' + page('css/looks/next.css');
  for (const theme of ['light', 'dark']) {
    const tokens = tokensFor(css, { 'data-theme': theme, 'data-ui-mode': 'simple', 'data-look': 'next', 'data-density': 'comfortable' });
    const weak = PAIRS.map(([text, ground]) => [text, ground, contrast(`var(${text})`, `var(${ground})`, tokens)]).filter(([, , is]) => !(is >= 4.5));
    ok(!weak.length, `4 ${theme}: all ${PAIRS.length} pairs of text and ground reach 4.5 : 1${weak.length ? ' → ' + weak.map(([a, b, is]) => `${a} on ${b} ${is.toFixed(2)}`).join(', ') : ''}`);
    ok(contrast('var(--look-wait)', 'var(--look-side)', tokens) >= (theme === 'dark' ? 3 : 2) && contrast('var(--look-wait-edge)', 'var(--look-side)', tokens) >= 3, `4 ${theme}: the dot that says "your turn" stands out from the list by its edge (3 : 1 for a sign)`);
    ok(['--ink-3', '--surface-2', '--border'].every(name => tokens[name]), `4 ${theme}: the three names that nobody set are set here`);
  }
  const own = tokensFor(page('css/looks/next.css'), { 'data-theme': 'light', 'data-look': 'next' }), night = tokensFor(page('css/looks/next.css'), { 'data-theme': 'dark', 'data-look': 'next' });
  const colours = Object.keys(own).filter(name => /^#|rgba?\(/.test(own[name])), day = Object.keys(own).filter(name => own[name] === night[name] && colours.includes(name));
  ok(colours.length > 20 && !day.length, `4 every colour is chosen twice, for the day and for the night${day.length ? ' → only once: ' + day.join(', ') : ''}`);

  /* ═════ 5 sizes, motion, narrow windows ═════ */
  ok(!/font-size:\s*[\d.]+px/.test(next) && !/font:\s[^;]*\d+px/.test(next), '5 no size of type stands in a rule: all of them are variables, so that they can be changed in one place');
  const spin = [...next.matchAll(/animation:[^;]*\binfinite\b/g)].length, ends = [...next.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)].length;
  ok(spin <= 1 && ends >= 1, `5 at most one thing turns for ever (${spin}), and with less motion it does not`);
  const tokens = tokensFor(css, { 'data-theme': 'light', 'data-look': 'next', 'data-density': 'comfortable' });
  ok(Number.parseFloat(tokens['--tap-min']) >= 32, `5 what one presses is at least 32 pixels high (${tokens['--tap-min']})`);
  ok(/@container frame \(max-width: 760px\)/.test(next), '5 it knows windows as narrow as a phone');

  /* ═════ 6 the tests ═════ */
  // lib/browser-fixture.js asks each test which look it stands on, but only when it runs: one that only the package acceptance starts was found half an hour into it.
  const from = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const at = path.join(dir, e.name); if (e.isDirectory()) { if (!/^(?:lib|node_modules|\..*)$/.test(e.name)) from(at, out); } else if (/\.c?js$/.test(e.name)) out.push(at); } return out; };
  const starts = from(__dirname).filter(file => /\bstartBrowserFixture\(/.test(fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''))), silent = starts.filter(file => !/\bnewLook\b/.test(fs.readFileSync(file, 'utf8')));
  ok(starts.length > 50 && !silent.length, `6 every test that opens the page says on which look it stands, also those outside of the suite (${starts.length})${silent.length ? ' → silent: ' + silent.map(file => path.relative(__dirname, file)).join(', ') : ''}`);
  t.done();
})().catch(error => { t.fail('fatal: ' + (error && error.stack || error)); t.done(); });
