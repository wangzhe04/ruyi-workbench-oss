'use strict';
// The thread beside the steward in the new look is the workbench itself (public/js/thread-beside.js): what is in sight, which thread it is when two are asked for, and when it goes.
// The page itself: next-look-beside.browser.e2e.js.
const { before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({});
const html = () => page.document.documentElement, $ = id => page.document.getElementById(id);
let beside, domain;
before(async () => { beside = await page.load('beside.js'); domain = await page.load('thread-beside.js'); });

let asked, closed, moved, state, opening, steward, one;
function build() {
  page.document.body.replaceChildren(); page.fromIndex(); page.width = 1440;
  html().setAttribute('data-look', 'next'); html().setAttribute('data-shell-mode', 'steward'); html().removeAttribute('data-beside');
  asked = []; closed = []; moved = []; opening = new Map(); steward = true; state = { currentSession: { id: 'a', turnSeq: 1 } };
  const drawer = Object.fromEntries(['openThread', 'closeDrawer', 'isOpen', 'currentSessionId', 'setMount', 'addFiles', 'focusAsk'].map(name => [name, (...given) => { asked.push([name, ...given]); return name === 'currentSessionId' ? 'of the drawer' : false; }]));
  Object.assign(drawer, { worksThread: id => ({ id, attach: () => 'attached', draft: () => 'drawer' }), setOnClosed: told => { drawer.shut = told; }, setOpenGate: open => { drawer.gate = open; }, connectThread: () => {} });
  one = domain.createThreadBeside({ drawer, state, isStewardMode: () => steward,
    openSession: id => new Promise((done, fail) => opening.set(id, { done: () => { state.currentSession = { id, turnSeq: 1 }; done(); }, fail })) });
  const gone = moved; one.setOnClosed(mount => closed.push(mount)); one.setMoved(id => gone.push(id)); one.setOpenGate(() => true);   // those of the tests before hear the same page
  return drawer;
}
beforeEach(build);
const settle = () => new Promise(done => setTimeout(done, 5));
const tell = name => page.document.dispatchEvent(new CustomEvent(name, { detail: {} }));

test('what is in sight: his talk, the workbench, or both', () => {
  const sight = (mode, mark, width) => { html().setAttribute('data-shell-mode', mode); html().toggleAttribute('data-beside', mark); page.width = width; return [beside.stewardInSight(), beside.workbenchInSight(), beside.threadBeside()].join(); };
  assert.equal(sight('classic', false, 1440), 'false,true,false');
  assert.equal(sight('classic', true, 1440), 'false,true,false', 'the mark stays while the person is in the workbench and says nothing there');
  assert.equal(sight('steward', false, 1440), 'true,false,false');
  assert.equal(sight('steward', true, 1440), 'true,true,true');
  assert.equal(sight('steward', true, 1100), 'false,true,true', 'without room for both the thread lies over his talk');
});

test('two threads asked for one after the other: the last one stands there, whatever comes back first', async () => {
  const first = one.openThread('b'), second = one.openThread('c'); await settle();
  assert.deepEqual([one.isOpen(), one.currentSessionId(), $('messages').style.opacity], [true, 'c', '0'], 'it stands there at once; the thread of before, which was not in sight, does not flash up');
  opening.get('c').done(); assert.equal(await second, true);
  opening.get('b').fail(new Error('late')); assert.equal(await first, false);
  assert.deepEqual([one.currentSessionId(), $('messages').style.opacity], ['c', '']);
  assert.deepEqual(asked, [], 'the drawer has heard nothing of it');
});

test('a thread that cannot be read: nothing stands there, or the one of before', async () => {
  const failed = one.openThread('b'); await settle(); opening.get('b').fail(new Error('no')); assert.equal(await failed, false);
  assert.deepEqual(moved, [''], 'none was there: the board lets go of it');
  await one.openThread('a'); const again = one.openThread('b'); await settle(); opening.get('b').fail(new Error('no')); await again;
  assert.deepEqual([moved.at(-1), one.isOpen(), one.currentSessionId()], ['a', true, 'a']);
});

test('the workbench goes over to another thread, or has none any more: the board hears of it', async () => {
  await one.openThread('a'); one.setMoved(id => { moved.push(id); if (!id) one.away(); });
  state.currentSession = { id: 'd' }; tell('ruyi:thread-shown'); assert.deepEqual(moved, ['d']);
  $('threadNameBtn')?.focus(); state.currentSession = null; tell('ruyi:thread-gone');
  assert.deepEqual([moved.at(-1), one.isOpen(), closed.length], ['', false, 0], 'gone is not shut by the person: he may put the next one there');
});

test('a page of his takes its place for a while; shutting it says so', async () => {
  await one.openThread('a'); one.away(); assert.deepEqual([one.isOpen(), closed.length], [false, 0]);
  await one.openThread('a', { focus: false }); assert.equal(one.isOpen(), true);
  assert.equal(one.closeDrawer(), true); assert.deepEqual([one.isOpen(), closed], [false, ['docked']]);
  assert.equal(one.closeDrawer(), false, 'there is nothing to shut any more');
});

test('only in his view, and only in the new look', async () => {
  steward = false; assert.equal(await one.openThread('a'), false); assert.equal(one.isOpen(), false);
  const drawer = build(); html().removeAttribute('data-look');
  one.openThread('b'); one.closeDrawer(); one.focusAsk();
  assert.deepEqual([asked.map(call => call[0]).join(), one.node(), drawer.gate()], ['openThread,closeDrawer,focusAsk', null, true], 'the look of today has its drawer');
  html().setAttribute('data-look', 'next'); assert.equal(drawer.gate(), false, 'the drawer hears the same events: here it stays shut');
});
