'use strict';
// Plan 170, item 4: the page says that the model of the steward does not answer, how often it was tried and when it tries next. Failed
// attempts no longer stand in the talk, so before this line there was nothing to see of a steward that was stuck.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const APP = path.join(__dirname, '../../ruyi-workbench/app/public');
const load = () => import(pathToFileURL(path.join(APP, 'js/steward-retry-line.js')).href);
const words = locale => JSON.parse(fs.readFileSync(path.join(APP, 'locales', locale + '.json'), 'utf8'));
const say = (list, key, params) => list[key].replace(/{{(\w+)}}/g, (_, name) => params[name]);
const at = new Date(2026, 11, 26, 23, 5).toISOString();

test('one line, in both languages, with the number of tries and the time of the next one', async () => {
  const { stewardRetryWords } = await load(), line = (locale, retry) => { const { key, params } = stewardRetryWords(retry, locale); return say(words(locale), key, params); };
  assert.equal(line('zh-CN', { at, tries: 3 }), '管家的模型连不上，已经试了 3 次，23:05 再试。');
  assert.match(line('en-US', { at, tries: 1 }), /^The steward's model cannot be reached\. Attempts so far: 1\. Next one at 11:05/);
  for (const locale of ['zh-CN', 'en-US']) for (const retry of [{ at: '', tries: 4 }, { at, tries: 4, refused: true }, { at: '', tries: 4, refused: true }]) assert.doesNotMatch(line(locale, retry), /[{}]|undefined|Invalid/);
  for (const none of [null, undefined, {}, { at, tries: 0 }]) assert.equal(stewardRetryWords(none), null);
});

test('it goes away when the model answers, is written once, and leaves the sentence of another matter alone', async () => {
  const { showStewardRetry } = await load(), list = words('zh-CN'), t = (key, params) => say(list, key, params);
  let written = 0; const node = { dataset: {}, text: '', get textContent() { return this.text; }, set textContent(value) { written += 1; this.text = value; } };
  showStewardRetry({ at, tries: 2 }, t, node); showStewardRetry({ at, tries: 2 }, t, node); assert.equal(written, 1); assert.match(node.text, /试了 2 次/);
  showStewardRetry(null, t, node); assert.deepEqual([node.text, node.dataset], ['', {}]);
  node.text = '管家还没打开'; showStewardRetry(null, t, node); assert.equal(node.text, '管家还没打开');
});

test('the page asks for it: the shell hands over what the state says, and the package holds the file', () => {
  assert.match(fs.readFileSync(path.join(APP, 'js/steward-shell.js'), 'utf8'), /showStewardRetry\(response\.retry, t\)/);
  assert.match(fs.readFileSync(path.join(APP, '../../tools/build-overlay.js'), 'utf8'), /'app\/public\/js\/steward-retry-line\.js'/);
});
