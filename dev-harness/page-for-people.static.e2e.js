#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// What the page owes the people who use it, whatever it looks like: text that can be read, less motion for those who ask for it, targets that can
// be hit, nothing cut off in a narrow window. 3.5 面0: this file takes the place of ui-v3-p1/p2/p3a/p3b/wave1 and ui-v4-glass, which held the wording
// of the July look (899 lines, "the watermark is 7 %", "the card rises 2 pixels"). What those six held beside the look is kept in part 6, as behaviour.
//
//   1 contrast, worked out from the colours of both themes   2 less motion, less transparency   3 size of what one presses
//   4 narrow windows and touch screens                       5 no variable that does not exist   6 facts that were only held in the old files
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRunner } = require('./lib/harness');
const { contrast, strip, tokensFor } = require('./lib/css-colour');
const { functionBlock } = require('./lib/source-slice');
const { CSS_ROUTES, PUBLIC, readFrontendCss } = require('./read-frontend-css');
const { readFrontendSrc } = require('./read-frontend-src');

const t = createRunner('PAGE FOR PEOPLE STATIC');
const { ok } = t;
const css = strip(readFrontendCss()), src = readFrontendSrc();
const page = file => fs.readFileSync(path.join(PUBLIC, file), 'utf8');

/* ═════ 1 contrast ═════ */
// WCAG AA for text is 4.5. The pairs with a lower number are weak in the look of today; they may only get better (the look of 3.5 has none: next-look.static).
const PAIRS = [
  ['--ink', '--bg'], ['--ink', '--panel'], ['--ink', '--code-bg'], ['--ink', '--accent-soft'], ['--ink-2', '--panel'], ['--ink-2', '--panel-2'], ['--ink-2', '--panel-3'],
  ['--muted', '--panel'], ['--muted', '--bg'], ['--muted', '--panel-2'], ['--muted', '--panel-3'], ['--muted', '--accent-soft'], ['--link', '--panel'], ['--link', '--bg'],
  ['--accent', '--panel', { dark: 3.5 }], ['--accent-ink', '--accent'], ['--accent-ink', '--accent-hover', { dark: 3.7 }], ['--gold-ink', '--gold'], ['--gold', '--panel', { light: 3.5 }],
  ['--danger-fg', '--panel'], ['--danger-fg', '--danger-bg', { dark: 4 }], ['--ok-fg', '--ok-bg', { light: 4.3 }], ['--warn-fg', '--warn-bg', { light: 3.8 }], ['--info-fg', '--info-bg', { light: 4.3, dark: 4.2 }],
];
for (const theme of ['light', 'dark']) {
  const tokens = tokensFor(css, { 'data-theme': theme, 'data-ui-mode': 'simple' });
  const weak = PAIRS.map(([text, ground, floor = {}]) => [text, ground, contrast(`var(${text})`, `var(${ground})`, tokens), floor[theme] || 4.5]).filter(([, , is, floor]) => !(is >= floor));
  ok(!weak.length, `1 ${theme}: ${PAIRS.length} pairs of text and ground can be read${weak.length ? ' → ' + weak.map(([a, b, is, floor]) => `${a} on ${b} ${is.toFixed(2)} < ${floor}`).join(', ') : ''}`);
}

/* ═════ 2 less motion, less transparency ═════ */
const still = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*, \*::before, \*::after \{([^}]*)\}/.exec(css);
ok(Boolean(still) && /animation: none !important/.test(still[1]) && /transition: none !important/.test(still[1]), '2 who asks for less motion gets none: no animation and no transition, for every element');
ok(/@media \(prefers-reduced-transparency: reduce\) \{\s*:root \{ --glass-blur-1: none; --glass-blur-2: none; --glass-blur-3: none; \}/.test(css), '2 who asks for less transparency gets no blur');
const loose = css.split('\n').filter(line => /(^|[\s;{])(-webkit-)?backdrop-filter:/.test(line) && !/^\s*@/.test(line) && !/backdrop-filter:\s*(var\(--glass-blur-[123]\)|none)/.test(line));
ok(!loose.length, `2 every blur goes through those three variables, so that the line above reaches it${loose.length ? ' → ' + loose.map(line => line.trim().slice(0, 80)).join(' ;; ') : ''}`);
ok(/@supports not \(\(backdrop-filter: blur\(1px\)\)/.test(css), '2 a browser that cannot blur gets solid grounds');

/* ═════ 3 size of what one presses ═════ */
const tap = density => Number.parseFloat(tokensFor(css, { 'data-theme': 'light', 'data-density': density })['--tap-min']);
ok(tap('comfortable') >= 40 && tap('compact') >= 30, `3 a button is at least 40 pixels high on the simple page and 30 on the expert one (${tap('comfortable')}, ${tap('compact')})`);
ok(/(^|\n)button \{[^}]*min-height: var\(--tap-min\)/.test(css) && /\.icon-btn \{[^}]*width: max\(var\(--tap-min\), 32px\); height: max\(var\(--tap-min\), 32px\)/.test(css), '3 every button takes that height, one with only a sign is never smaller than 32 by 32');
ok(/\.pool-actions button \{ min-height: var\(--tap-min\)|\.pool-actions button[^{]*\{[^}]*var\(--tap-min\)/.test(css), '3 also the two answers to a step that waits for a yes');

/* ═════ 4 narrow windows and touch screens ═════ */
const block = start => { const at = css.indexOf(start); let depth = 0; for (let i = css.indexOf('{', at); at >= 0 && i < css.length; i++) { if (css[i] === '{') depth += 1; else if (css[i] === '}' && !(depth -= 1)) return css.slice(at, i + 1); } return ''; };
ok(/\.topbar\s*\{[^}]*height:\s*auto[^}]*min-height:\s*54px/.test(css) && /\.topbar\s*\{[^}]*flex-wrap:\s*wrap/.test(css), '4 the head line of a thread grows in a narrow window instead of being cut off');
ok(/--rail-w:\s*56px/.test(block('@container frame (max-width: 980px)')), '4 up to 980 pixels the list on the left is a narrow strip, by the width of the page and not by a switch');
ok(/\.msg-actions[\s\S]*\.steward-board-actions[\s\S]*\.ftree-at/.test(block('@media (hover: none)')), '4 what comes up under the pointer is always there on a touch screen');
ok(/@container crew \(max-width: 820px\)[\s\S]*?\.wb-side\s*\{[\s\S]*?transform:\s*translateX\(100%\)/.test(css) && /\.wb-side-open \.wb-side\s*\{[^}]*transform:\s*none/.test(css), '4 the right side of the crew slides in and out when the crew has no room');

/* ═════ 5 every variable exists ═════ */
const known = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]));
for (const [, name] of src.matchAll(/['"`](--[\w-]+)['"`]/g)) known.add(name);
for (const [, name] of (src + page('index.html')).matchAll(/(--[\w-]+)\s*:/g)) known.add(name);
// --ms-*: the stage of a motion sets them for its own sky. The three others were never set anywhere (a hint of the thinking strength, a box in the steward's settings, two
// lines of the crew): there the rule simply does not work today. The look of 3.5 sets them; here the list may only get shorter.
const NEVER_SET = ['--ink-3', '--surface-2', '--border'], used = [...new Set([...css.matchAll(/var\((--[\w-]+)\s*\)/g)].map(match => match[1]))];
const missing = used.filter(name => !known.has(name) && !name.startsWith('--ms-') && !NEVER_SET.includes(name));
ok(NEVER_SET.every(name => used.includes(name) && !known.has(name)), '5 the three names that nobody sets are still in use (else: take them off the list)');
ok(!missing.length && known.size > 100, `5 every variable used without a stand-in is set somewhere (${known.size} known${missing.length ? '; missing: ' + missing.join(', ') : ''})`);
ok(CSS_ROUTES.every(route => !/(#fff(?:fff)?|#000(?:000)?)\b/i.test(strip(page(route)).replace(/--[\w-]+:[^;]+;/g, '').replace(/\.image-region-mask \{[^}]*\}/, '').replace(/\/\* print \*\//, '')) || ['css/views/hyperlink.css'].includes(route)),
  '5 no plain white or black outside of the variables: it would not follow the theme');

/* ═════ 6 facts that were only held in the old files ═════ */
// The picture of a crew: who waits for whom. The function is run, not read.
const crew = page('js/workbench.js'), sandbox = {};
vm.runInNewContext([/const WB_NODE_W = [^;]*;/.exec(crew)[0], functionBlock(crew, 'layoutWorkbenchDAG'), functionBlock(crew, 'wbSteerEligibility'), 'const t = key => key; this.lay = layoutWorkbenchDAG; this.steer = wbSteerEligibility;'].join('\n'), sandbox);
const at = sandbox.lay([{ id: 'a' }, { id: 'b' }, { id: 'c', dependsOn: ['a', 'b', 'gone'] }, { id: 'd', dependsOn: ['c'] }]);
ok(at.a.layer === 0 && at.b.layer === 0 && at.c.layer === 1 && at.d.layer === 2 && at.c.y > at.a.y && at.a.x !== at.b.x, '6 a step stands below the steps it waits for, a helper that is gone does not count');
const ring = sandbox.lay([{ id: 'x', dependsOn: ['y'] }, { id: 'y', dependsOn: ['x'] }]);
ok(Number.isFinite(ring.x.y) && Number.isFinite(ring.y.y), '6 two steps that wait for each other are still drawn');
const may = (run, node) => { const { ok: yes, reason } = sandbox.steer(run, node); return `${yes} ${reason}`; };
ok(may({ live: false }, { status: 'running' }) === 'false not_live' && may({ live: true }, { status: 'running', gate: { mode: 'vote' } }) === 'false deterministic_gate'
  && may({ live: true }, { status: 'succeeded' }) === 'false terminal' && may({ live: true }, { status: 'queued' }) === 'true ok' && may({ live: true }, { status: 'running', engine: 'claude' }) === 'true deferred',
'6 one can say something to a helper that runs or waits, not to a finished one and not to a vote; the server says the same');
for (const file of ['js/workbench.js', 'js/icons.js']) ok(!/\.(?:inner|outer)HTML\s*\+?=|insertAdjacentHTML/.test(page(file).replace(/\/\/.*$/gm, '')), `6 ${file} never writes markup from text`);
ok(/await saveConfigPartial\(\{ recentWorkspaces: recent, workspaces: ws, defaultWorkspace \}\)/.test(page('js/workspace-preferences.js')) && !/saveConfigPartial\(\{ recentWorkspaces: /.test(page('js/workspace-preferences.js').replace(/recentWorkspaces: recent, workspaces/, '')),
  '6 a new folder, the favourites and the one to start in are saved together: two writes side by side brought an old list back');
const SKILLS = path.resolve(__dirname, '..', 'ruyi-workbench', 'resources', 'plugins', 'ruyi-offline', 'offline-toolkit', 'skills');
const skills = fs.readdirSync(SKILLS, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
const nameless = skills.filter(id => {
  const head = /^\uFEFF?---\s*\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(path.join(SKILLS, id, 'SKILL.md'), 'utf8'))?.[1] || '';
  return !/^name:.*[\u4e00-\u9fff]/m.test(head) || !/^description:\s*\S/m.test(head);
});
ok(skills.length >= 16 && !nameless.length, `6 every skill that comes with Ruyi has a Chinese name and a description (${skills.length}${nameless.length ? '; without: ' + nameless.join(', ') : ''})`);

t.done();
