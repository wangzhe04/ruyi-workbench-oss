'use strict';
// Esc closes what is on top. With nothing open it says a line, and only a second press stops the running turn (js/esc-stop.js), never
// while a question or a permission waits. The key handler of app.js as it is, in
// front of it the real picture editor (a native <dialog>, which app.js does not see) and the list of one-click tasks.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openPage, PUBLIC } = require('../lib/page-dom');
const { bracedBlock } = require('../lib/source-slice');

const page = openPage(), { document } = page;
let state, openImageRegionEditor, stopped = 0, clock = 0, waiting = false, never = false, shown = 's', said = [];
before(async () => {
  page.add('div', 'toastTray'); page.add('div', '', 'app-shell'); page.add('textarea', 'promptInput');
  ({ state } = await page.load('state.js'));
  await (await page.load('i18n.js')).setLocale('zh-CN');
  ({ openImageRegionEditor } = await page.load('image-region-editor.js'));
  const { createEscStop } = await page.load('esc-stop.js');
  const escStop = createEscStop({ thread: () => shown, waits: () => waiting, stop: () => { stopped += 1; }, say: key => said.push(key), never: () => never, now: () => clock });
  const source = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8'), scope = { state, $: id => document.getElementById(id), escStop,
    isNextLook: () => never, exitRightFullscreen: () => false, closeToolDrawer() {}, escapePrompt: () => false,
    closeModal: id => document.getElementById(id).classList.add('hidden') };
  const names = new Proxy(scope, { has: (target, key) => key in target });
  new Function('scope', `with (scope) { ${bracedBlock(source, 'const escBelongsToOtherField')}; ${bracedBlock(source, "window.addEventListener('keydown', e =>")}); }`)(names);
});
beforeEach(() => { stopped = 0; clock += 60000; waiting = false; never = false; shown = 's'; said = []; Object.assign(state, { streaming: true, currentSession: { id: 's' }, config: {} }); document.body.focus(); });
const esc = (init = {}) => { const event = new page.Event('keydown', { key: 'Escape', bubbles: true, ...init }); document.activeElement.dispatchEvent(event); return event; };

const after = ms => { clock += ms; esc(); return [stopped, said.splice(0)]; };
test('with nothing open one Esc only says how to stop; the second one within a moment stops, once', () => {
  document.getElementById('promptInput').focus();
  esc({ repeat: true });
  assert.deepEqual([stopped, said], [0, []], 'a key that is held down does nothing');
  assert.deepEqual(after(0), [0, ['chat.escAgain']]);
  for (let i = 0; i < 8; i++) assert.deepEqual(after(150), [0, []], 'faster than anybody reads, also when somebody hammers on the key');
  assert.deepEqual(after(1000), [1, []]);
  assert.deepEqual(after(500), [1, ['chat.escAgain']], 'the next one begins again');
  assert.deepEqual(after(5000), [1, ['chat.escAgain']], 'too late: asked again');
  shown = 'other';
  assert.deepEqual(after(1000), [1, ['chat.escAgain']], 'another thread is on the screen');
  shown = '';
  assert.deepEqual([after(1000), after(1000)], [[1, ['toast.noVisibleThread']], [1, ['toast.noVisibleThread']]], 'none is on the screen');
});

test('while a question or a permission waits Esc never stops, however often it is pressed', () => {
  assert.deepEqual(after(0), [0, ['chat.escAgain']]);
  waiting = true;
  assert.deepEqual([after(1000), after(1000), after(1000)], Array(3).fill([0, ['chat.escWaiting']]));
  waiting = false;
  assert.deepEqual(after(1000), [0, ['chat.escAgain']], 'answered: the presses before do not count');
});

test('in the new look (3.5) Esc stops nothing, however often it is pressed; it says so once, and again only after a pause', () => {
  never = true;
  assert.deepEqual(after(0), [0, ['look.escNever']]);
  for (let i = 0; i < 6; i++) assert.deepEqual(after(i % 2 ? 150 : 1000), [0, []]);
  assert.deepEqual(after(5000), [0, ['look.escNever']]);
});

test('Esc that closes the picture editor does not stop the turn', () => {
  const record = { id: 'f1', imageReviewRequired: true, imageBasePreview: { url: 'blob:x', manifest: { width: 32, height: 16 } } };
  openImageRegionEditor(record);
  const dialog = document.querySelector('dialog');
  assert.ok(dialog.open && dialog.contains(document.activeElement));
  const event = esc();
  assert.deepEqual([stopped, said], [0, []]);
  assert.equal(event.defaultPrevented, false, 'the browser still closes the dialog');
  dialog.close();
  assert.equal(document.querySelector('dialog'), null);
});

test('Esc that somebody has used already closes no window and stops no turn', () => {
  const settings = page.add('div', 'settingsModal', 'modal-backdrop'), name = page.add('input', '', '', settings), button = page.add('button');
  for (const field of [name, button]) field.addEventListener('keydown', event => { if (event.key === 'Escape') event.preventDefault(); });
  name.focus(); esc();   // the new name of a one-click task is given up, the settings stay open (settings-skills.js)
  assert.equal(settings.classList.contains('hidden'), false);
  button.focus(); settings.remove(); esc();
  assert.deepEqual([stopped, said], [0, []]);
});
