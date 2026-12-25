'use strict';
// Typing and going back to a thread (plan 3.5, slices 快5 and 快6). What a person would notice when it breaks:
//   the last words are gone after closing the window; words land in the wrong thread; a thread shown again is an old copy;
//   two quick clicks end on the first one; a click on the head of the new thread changes the old one.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage();
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const box = () => document.createElement('textarea');
const type = (input, text) => { input.value = text; input.dispatchEvent(new Event('input')); };
const memory = () => { const map = new Map(); return { map, writes: 0, getItem: key => map.get(key) ?? null, setItem(key, value) { this.writes += 1; map.set(key, value); }, removeItem(key) { this.writes += 1; map.delete(key); } }; };
after(() => { setImmediate(() => process.exit()); });

async function draftBox() {
  const { createComposerDrafts } = await page.load('composer-drafts.js');
  const listeners = new Map(), was = globalThis.addEventListener;
  globalThis.addEventListener = (name, run) => { listeners.set(name, run); };
  const doc = document.createElement('div'), input = box(), storage = memory(), now = { id: '' };
  let drafts; try { drafts = createComposerDrafts({ input, currentId: () => now.id, storage, tabStorage: null, documentRef: doc }); } finally { globalThis.addEventListener = was; }
  const say = (name, detail) => doc.dispatchEvent(Object.assign(new Event(name), { detail }));
  return { drafts, input, storage, say, window: name => listeners.get(name)?.(),  elsewhere: value => listeners.get('storage')({ key: 'wcw.drafts', newValue: JSON.stringify(value) }),
    go: id => { now.id = id; say('ruyi:thread-shown', {}); }, disk: () => JSON.parse(storage.map.get('wcw.drafts') || '{}'), boot: () => storage.map.get('wcw.draft') ?? null };
}

test('a key writes nothing to the disk; closing the window a tenth of a second later loses nothing', async () => {
  const f = await draftBox();
  f.go('A'); const before = f.storage.writes;
  type(f.input, 'h'); type(f.input, 'ha'); type(f.input, 'half');
  assert.equal(f.storage.writes, before, 'nothing written while the keys come');
  assert.equal(f.drafts.draftOf('A'), 'half', 'in memory it is there at once');
  await tick(100); f.window('pagehide');
  assert.deepEqual([f.disk(), f.boot()], [{ A: 'half' }, 'half']);
  type(f.input, 'half a'); await tick(450);
  assert.deepEqual([f.disk(), f.boot()], [{ A: 'half a' }, 'half a'], 'after a pause it is written by itself');
  type(f.input, 'left'); f.input.dispatchEvent(new Event('blur'));
  assert.deepEqual(f.disk(), { A: 'left' });
  type(f.input, ''); f.window('beforeunload');
  assert.deepEqual([f.disk(), f.boot()], [{}, null], 'an emptied box does not come back');
});

test('whoever types on and on is written, too; another window does not take the words that are not on the disk yet', async () => {
  const f = await draftBox();
  f.go('A');
  for (let i = 1, end = Date.now() + 1500; Date.now() < end; i += 1) { type(f.input, 'x'.repeat(i)); await tick(60); }
  assert.ok((f.disk().A || '').length > 3, 'written within the longest wait');
  type(f.input, 'mine'); f.elsewhere({ A: 'old', B: 'theirs' }); f.window('pagehide');
  assert.deepEqual(f.disk(), { B: 'theirs', A: 'mine' });
});

test('changing the thread: every draft to its own, written at once', async () => {
  const f = await draftBox();
  f.go('A'); type(f.input, 'for A'); f.go('B');
  assert.deepEqual([f.input.value, f.disk()], ['', { A: 'for A' }]);
  type(f.input, 'for B'); f.go('A');
  assert.deepEqual([f.input.value, f.disk()], ['for A', { A: 'for A', B: 'for B' }]);
  f.drafts.write('C', 'typed in the column', true); assert.equal(f.disk().C, undefined); f.drafts.save(); assert.equal(f.disk().C, 'typed in the column');
});

test('words typed after the click belong to the thread that was clicked', async () => {
  const f = await draftBox();
  f.go('A'); type(f.input, 'for A'); f.go('B'); type(f.input, 'old words of B'); f.go('A');
  f.say('ruyi:thread-opening', { id: 'B' }); type(f.input, 'for A and more'); f.go('B');
  assert.deepEqual([f.input.value, f.disk()], ['old words of B\nand more', { A: 'for A', B: 'old words of B\nand more' }]);
  // Clicked on C, typed, then on D: the words stay with C. D could not be opened: what was typed since goes back to where the page is.
  f.say('ruyi:thread-opening', { id: 'C' }); type(f.input, f.input.value + ' to C'); f.say('ruyi:thread-opening', { id: 'D' });
  assert.deepEqual([f.input.value, f.drafts.draftOf('C')], ['old words of B\nand more', 'to C']);
  type(f.input, 'old words of B\nand more!'); f.say('ruyi:thread-not-created');
  assert.deepEqual([f.input.value, f.drafts.draftOf('B'), f.drafts.draftOf('D')], ['old words of B\nand more!', 'old words of B\nand more!', '']);
  // Nobody typed: only the draft of the other thread is shown.
  f.say('ruyi:thread-opening', { id: 'A' }); f.go('A'); assert.equal(f.input.value, 'for A');
});

test('the height is measured when a line came or went, not at every key; one function for the three boxes', async () => {
  const { growTyped } = await page.load('util.js');
  let measured = 0, height = '';
  const lines = text => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 10)), 0);
  const ta = { value: '', clientWidth: 100, style: { get height() { return height; }, set height(value) { if (value === 'auto') measured += 1; height = value; } },
    get scrollHeight() { return Math.max(lines(this.value) * 20, parseInt(height, 10) || 0); } };
  const key = text => { const was = measured; ta.value = text; growTyped(ta); return measured - was; };
  key('a');
  assert.deepEqual(['ab', 'abc', 'abXc', 'abXcdefghi'].map(key), [0, 0, 0, 0], 'a key within the line');
  assert.deepEqual([key('abXcdefghij'), height], [1, '40px'], 'a new line');
  assert.deepEqual([key('abXcdefghi'), height], [0, '40px'], 'one letter less: only after a pause');
  await tick(200); assert.deepEqual([measured > 0, height], [true, '20px']);
  key('1\n2\n3'); assert.equal(height, '60px'); key('1'); assert.equal(height, '20px', 'cut away: at once'); key('1\n2\n3'); key(''); assert.equal(height, '20px');
  key('x\n'.repeat(30)); assert.equal(height, '260px'); assert.equal(key('x\n'.repeat(30) + 'more\nand more'), 0, 'at the top there is nothing to measure');
  height = '180px'; key('short'); assert.equal(height, '180px', 'pulled by hand: left alone');
  const fs = require('node:fs'), path = require('node:path'), js = path.join(__dirname, '../../ruyi-workbench/app/public');
  for (const file of ['app.js', 'js/steward-composer.js', 'js/steward-thread-composer.js']) assert.match(fs.readFileSync(path.join(js, file), 'utf8'), /growTyped\((ta|input)\)/, file);
});
