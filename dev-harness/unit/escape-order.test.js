'use strict';
// Esc closes what is on top, and only when nothing is open it stops the running turn. The key handler of app.js as it is, in
// front of it the real picture editor (a native <dialog>, which app.js does not see) and the list of one-click tasks.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openPage, PUBLIC } = require('../lib/page-dom');
const { bracedBlock } = require('../lib/source-slice');

const page = openPage(), { document } = page;
let state, openImageRegionEditor, stopped = 0;
before(async () => {
  page.add('div', 'toastTray'); page.add('div', '', 'app-shell'); page.add('textarea', 'promptInput');
  ({ state } = await page.load('state.js'));
  await (await page.load('i18n.js')).setLocale('zh-CN');
  ({ openImageRegionEditor } = await page.load('image-region-editor.js'));
  const source = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8'), scope = { state, $: id => document.getElementById(id), stopTurn: () => { stopped += 1; },
    exitRightFullscreen: () => false, closeToolDrawer() {}, escapePrompt: () => false,
    closeModal: id => document.getElementById(id).classList.add('hidden') };
  const names = new Proxy(scope, { has: (target, key) => key in target });
  new Function('scope', `with (scope) { ${bracedBlock(source, 'const escBelongsToOtherField')}; ${bracedBlock(source, "window.addEventListener('keydown', e =>")}); }`)(names);
});
beforeEach(() => { stopped = 0; Object.assign(state, { streaming: true, currentSession: { id: 's' }, config: {} }); document.body.focus(); });
const esc = (init = {}) => { const event = new page.Event('keydown', { key: 'Escape', bubbles: true, ...init }); document.activeElement.dispatchEvent(event); return event; };

test('with nothing open Esc stops the running turn', () => {
  document.getElementById('promptInput').focus();
  esc({ repeat: true });
  assert.equal(stopped, 0, 'a key that is held down does not');
  esc();
  assert.equal(stopped, 1);
});

test('Esc that closes the picture editor does not stop the turn', () => {
  const record = { id: 'f1', imageReviewRequired: true, imageBasePreview: { url: 'blob:x', manifest: { width: 32, height: 16 } } };
  openImageRegionEditor(record);
  const dialog = document.querySelector('dialog');
  assert.ok(dialog.open && dialog.contains(document.activeElement));
  const event = esc();
  assert.equal(stopped, 0);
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
  assert.equal(stopped, 0);
});
