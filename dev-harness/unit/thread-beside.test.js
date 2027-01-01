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
  page.document.body.replaceChildren(); page.fromIndex(); page.width = 1440; page.add('button', 'threadNameBtn', '', page.document.querySelector('.app-shell')).tabIndex = 0;   // js/look-talk.js makes it
  html().setAttribute('data-look', 'next'); html().setAttribute('data-shell-mode', 'steward'); html().removeAttribute('data-beside');
  asked = []; closed = []; moved = []; opening = Object.assign([], { get: id => opening.findLast(one => one.id === id) }); steward = true; state = { currentSession: { id: 'a', turnSeq: 1 } };
  const drawer = Object.fromEntries(['openThread', 'closeDrawer', 'isOpen', 'currentSessionId', 'setMount', 'addFiles', 'focusAsk'].map(name => [name, (...given) => { asked.push([name, ...given]); return name === 'currentSessionId' ? 'of the drawer' : false; }]));
  Object.assign(drawer, { worksThread: id => ({ id, attach: () => 'attached', draft: () => 'drawer' }), setOnClosed: told => { drawer.shut = told; }, setOpenGate: open => { drawer.gate = open; }, connectThread: () => {} });
  one = domain.createThreadBeside({ drawer, state, isStewardMode: () => steward,
    openSession: id => new Promise((done, fail) => opening.push({ id, done: () => { state.currentSession = { id, turnSeq: 1 }; done(); }, stale: done, fail })) });   // stale: the workbench throws it away, another one was pressed since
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

test('b, c and b again: the first b that comes back late is not the last one, whether it is thrown away or cannot be read', async () => {
  for (const how of ['stale', 'fail']) {
    build(); await one.openThread('a'); const told = moved.length;
    void one.openThread('b'); void one.openThread('c'); const last = one.openThread('b'); await settle();
    const [first, , third] = opening; assert.deepEqual(opening.map(({ id }) => id), ['b', 'c', 'b']);
    first[how](new Error('late')); await settle();
    assert.deepEqual([one.isOpen(), one.currentSessionId(), moved.length], [true, 'b', told], how + ': it is still waited for');
    third.done(); assert.equal(await last, true); assert.deepEqual([one.currentSessionId(), moved.length], ['b', told]);
  }
});

test('the person has chosen another thread since: what was done before does not change it, also when nobody writes', async () => {
  const at = beside.chosenSoFar; await one.openThread('a'); const then = at();
  assert.equal(one.yields({ auto: true, since: then }), false, 'nothing chosen since: what he has begun comes');
  const next = one.openThread('b'); await settle(); opening.get('b').done(); await next;
  assert.equal(one.yields({ auto: true, since: then }), true); assert.equal(one.yields({ auto: true }), false); assert.equal(one.yields({ auto: false, since: then }), false, 'a press of the person always does');
  const now = at(); void one.openThread('c', { focus: false }); assert.equal(at(), now, 'put there by him: no choice of the person');
  steward = false; html().setAttribute('data-shell-mode', 'classic'); state.openingThread = { id: 'd' }; page.document.dispatchEvent(new CustomEvent('ruyi:thread-opening', { detail: { id: 'd' } })); assert.ok(at() > now, 'chosen in the workbench counts as well');
});

test('chosen since, and then a page of his or the workbench stands in front of it: what was done before does not change it either', async () => {
  const at = beside.chosenSoFar, then = at(); const first = one.openThread('b'); await settle(); opening.get('b').done(); await first;
  const late = { auto: true, since: then }; assert.equal(one.yields(late), true);
  one.away(); assert.deepEqual([one.isOpen(), one.yields(late)], [false, true], 'under a page of his'); await one.openThread('b', { focus: false }); assert.equal(one.isOpen(), true);
  html().setAttribute('data-shell-mode', 'classic'); assert.equal(one.yields(late), true, 'in the workbench'); html().setAttribute('data-shell-mode', 'steward');
  one.closeDrawer(); assert.equal(one.yields(late), false, 'nothing stands there');
});

test('a thread that cannot be read: nothing stands there, or the one of before', async () => {
  const failed = one.openThread('b'); await settle(); opening.get('b').fail(new Error('no')); assert.equal(await failed, false);
  assert.deepEqual(moved, [''], 'none was there: the board lets go of it');
  await one.openThread('a'); const again = one.openThread('b'); await settle(); opening.get('b').fail(new Error('no')); await again;
  assert.deepEqual([moved.at(-1), one.isOpen(), one.currentSessionId()], ['a', true, 'a']);
});

test('the workbench goes over to another thread, or has none any more: the board hears of it', async () => {
  const mine = one, told = moved; await one.openThread('a'); one.setMoved(id => { told.push(id); if (!id && mine === one) mine.away(); });
  state.currentSession = { id: 'd' }; tell('ruyi:thread-shown'); assert.deepEqual(moved, ['d']);
  $('threadNameBtn').focus(); state.currentSession = null; tell('ruyi:thread-gone');
  assert.deepEqual([moved.at(-1), one.isOpen(), closed.length], ['', false, 0], 'gone is not shut by the person: he may put the next one there');
});

test('whoever is at the thread is not put before another one', async () => {
  const gives = () => one.yields({ auto: true }), box = $('promptInput'), at = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true }));
  await one.openThread('a');
  assert.equal(gives(), false, 'nobody is at it');
  at(box, 'pointerdown'); box.focus(); assert.equal(gives(), true, 'the cursor stands in the empty box, pressed a moment ago');
  box.value = 'half a'; at(box, 'input'); box.blur(); assert.equal(gives(), true, 'half a sentence, and a look at the talk');
  box.value = ''; assert.equal(gives(), false, 'sent');
  box.focus(); page.document.activeElement = box; state.uploading = 1; box.blur(); assert.equal(gives(), true, 'a file is on its way'); state.uploading = 0;
  at($('fileInput'), 'click'); assert.equal(gives(), true, 'a file is being chosen'); at($('fileInput'), 'cancel'); assert.equal(gives(), false);
  box.value = 'an old draft'; box.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { placed: true })); assert.equal(gives(), false, 'an old draft that is put back does not hold the place');
});

test('the keyboard: it goes to the thread only when it has nowhere to be', async () => {
  const his = $('stewardComposerInput'), button = page.add('button', 'goThere', '', $('stewardShell'));
  his.disabled = false; button.tabIndex = 0; button.focus(); const first = one.openThread('b'); await settle(); opening.get('b').done(); await first;
  assert.equal(page.document.activeElement.id, 'threadNameBtn', 'pressed in his talk: over to the thread');
  one.closeDrawer(); his.focus(); const second = one.openThread('c'); await settle(); opening.get('c').done(); await second;
  assert.equal(page.document.activeElement.id, 'stewardComposerInput', 'who writes to him while the thread is read goes on writing');
  one.closeDrawer(); button.focus(); const third = one.openThread('d'); await settle(); his.focus(); opening.get('d').done(); await third;
  assert.equal(page.document.activeElement.id, 'stewardComposerInput', 'also who has gone over to his box meanwhile');
});

test('a thread that takes long: no other one is shown for it, and nothing is said about one that is not there', async () => {
  const slow = () => page.document.dispatchEvent(new CustomEvent('ruyi:thread-slow', { cancelable: true, detail: { id: 'b' } }));
  const waiting = one.openThread('b'); await settle(); state.openingThread = { id: 'b' };
  assert.deepEqual([slow(), $('messages').style.opacity], [false, '0'], 'none stood there: it is waited for');
  state.openingThread = null; opening.get('b').done(); await waiting;
  const next = one.openThread('c'); await settle(); state.openingThread = { id: 'c' };
  assert.equal(slow(), true, 'one stood there: back to it');
  page.document.dispatchEvent(new CustomEvent('ruyi:thread-opening', { detail: { id: 'b' } })); state.openingThread = null; tell('ruyi:thread-not-created');
  assert.deepEqual([one.currentSessionId(), one.drawnTalk()?.id, moved.at(-1)], ['b', 'b', 'b'], 'the list marks the one that is shown');
  opening.get('c').done(); await next; tell('ruyi:thread-shown'); assert.equal(moved.at(-1), 'c', 'it has come after all');
});

test('the second of two cannot be read and none stood there before: nothing stands there', async () => {
  void one.openThread('b'); const second = one.openThread('c'); await settle(); opening.get('c').fail(new Error('gone')); await second;
  assert.deepEqual([moved, one.drawnTalk()?.id], [[''], 'a'], 'not the one that the workbench had last');
});

test('another thread is opened from elsewhere: it is the one that stands there, and its talk can be seen', async () => {
  void one.openThread('b'); await settle(); state.openingThread = { id: 'd' };
  page.document.dispatchEvent(new CustomEvent('ruyi:thread-opening', { detail: { id: 'd' } }));
  assert.deepEqual([moved.at(-1), one.currentSessionId(), $('messages').style.opacity], ['d', 'd', '']);
});

test('without room for both nothing comes to lie over his talk by itself', async () => {
  page.width = 1100;
  assert.equal(await one.openThread('a', { focus: false }), false); assert.equal(one.isOpen(), false);
  await one.openThread('a'); assert.equal(one.isOpen(), true, 'somebody has asked for it');
  steward = false; page.lens('classic'); steward = true; page.lens('steward'); assert.equal(one.isOpen(), false, 'over to him: he is there');
  await one.openThread('a'); page.document.dispatchEvent(new CustomEvent('steward:new-thread', { detail: {} })); assert.equal(one.isOpen(), false, 'something new is begun with him');
  await one.openThread('a'); one.away(); one.away();
  assert.deepEqual([await one.openThread('a', { focus: false }), one.isOpen()], [true, true], 'a page of his is shut: the thread that somebody had opened is there again');
  one.away(); steward = false; page.lens('classic'); steward = true; page.lens('steward'); assert.equal(await one.openThread('a', { focus: false }), false, 'but not after a walk through the workbench');
  page.width = 1440; await one.openThread('a', { focus: false }); state.currentSession = { id: 'h', turnSeq: 1 }; await one.openThread('h', { focus: false }); one.away(); page.width = 1100;
  assert.equal(await one.openThread('h', { focus: false }), false, 'nor one that he had put there himself');
});

test('one that took too long is given up; who then presses the one that stands there keeps it', async () => {
  await one.openThread('a'); await one.openThread('a'); assert.equal(opening.length, 0, 'the one that stands there is not read again');
  void one.openThread('b'); await settle(); state.openingThread = { id: 'b' };
  page.document.dispatchEvent(new CustomEvent('ruyi:thread-slow', { cancelable: true, detail: { id: 'b' } })); page.document.dispatchEvent(new CustomEvent('ruyi:thread-opening', { detail: { id: 'a' } })); state.openingThread = null; tell('ruyi:thread-not-created');
  await one.openThread('a', { focus: false }); await settle(); assert.deepEqual(opening.map(({ id }) => id), ['b'], 'nobody has pressed anything');
  await one.openThread('a'); await settle(); assert.deepEqual(opening.map(({ id }) => id), ['b', 'a'], 'asked for again: what was asked for before counts no more');
  void one.openThread('c'); await settle(); const read = opening.get('c'); const twice = one.openThread('c'); await settle(); assert.equal(opening.get('c'), read, 'the next one, pressed twice, is read once');
  read.done(); await twice; await settle(); assert.deepEqual([one.currentSessionId(), moved.includes('')], ['c', false]);
});

test('a walk through the workbench while a thread is read: its talk is not taken for the one that stood in the workbench', async () => {
  void one.openThread('b'); await settle(); steward = false; page.lens('classic'); assert.equal($('messages').style.opacity, '', 'there it is in sight');
  steward = true; page.lens('steward'); assert.deepEqual([one.currentSessionId(), $('messages').style.opacity], ['b', '0']);
  steward = false; page.lens('classic'); tell('ruyi:thread-creating'); assert.equal(moved.at(-1), 'a', 'a new one is made: the board does not hold the one that was being read');
});

test('words typed in the workbench are an old draft beside him, and a box to tick is no writing', async () => {
  const gives = () => one.yields({ auto: true }), box = $('promptInput'), say = text => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); };
  await one.openThread('a'); steward = false; page.lens('classic'); say('half a'); steward = true; page.lens('steward'); assert.equal(gives(), false);
  say('half a word more'); assert.equal(gives(), true); steward = false; page.lens('classic'); steward = true; page.lens('steward'); assert.equal(gives(), false, 'left for the workbench and come back: a draft like any other');
  const tick = page.add('input', 'aTick', '', page.document.querySelector('.app-shell')); tick.type = 'checkbox'; tick.value = 'on'; tick.focus(); assert.equal(gives(), false);
});

test('pressed, sent away and pressed again while it is read: it is waited for, and the one of before is not shown', async () => {
  const first = one.openThread('b'); await settle(); let read; state.openingThread = { id: 'b', done: new Promise(done => { read = done; }) }; const begun = opening.get('b');
  one.closeDrawer(); const again = one.openThread('b'); await settle();
  assert.deepEqual([one.isOpen(), one.currentSessionId(), one.drawnTalk(), $('messages').style.opacity, opening.get('b') === begun], [true, 'b', null, '0', true], 'and it is not read twice');
  state.openingThread = null; begun.fail(new Error('no')); read(false); await first; await again;
  assert.deepEqual([moved, $('messages').style.opacity], [[''], ''], 'it cannot be read: nothing stands there');
});

test('a thread that takes long says so, and a new one that is made in the workbench takes its place', async () => {
  const slow = () => page.document.dispatchEvent(new CustomEvent('ruyi:thread-slow', { cancelable: true, detail: { id: 'b' } })), lines = () => page.document.querySelectorAll('.look-coming').length;
  void one.openThread('b'); await settle(); state.openingThread = { id: 'b' }; slow(); slow(); assert.equal(lines(), 1);
  steward = false; page.lens('classic'); state.openingThread = null; tell('ruyi:thread-creating'); state.currentSession = { id: 'n', turnSeq: 0 }; tell('ruyi:thread-shown');
  steward = true; page.lens('steward'); assert.deepEqual([lines(), $('messages').style.opacity, one.currentSessionId(), moved.at(-1)], [0, '', 'n', 'n']);
});

test('his word is pressed while a thread lies over his talk: he is there', async () => {
  const word = page.document.querySelector('#lensSeg [data-lens="steward"]');
  await one.openThread('a'); word.click(); assert.equal(one.isOpen(), true, 'with room for both nothing is in the way');
  page.width = 1100; word.click(); assert.equal(one.isOpen(), false);
  await one.openThread('a'); one.away(); word.click(); assert.equal(await one.openThread('a', { focus: false }), false, 'also when it is pressed while a page of his is open');
});

test('back from the workbench to him while a thread lay over his talk: it goes, and the keyboard is on his page', async () => {
  page.width = 1100; await one.openThread('a'); steward = false; page.lens('classic'); await settle();
  page.document.body.focus?.(); page.document.activeElement = page.document.body; steward = true; page.lens('steward'); await settle();   // js/shell-mode.js has tried: what is hidden takes no keyboard
  assert.deepEqual([one.isOpen(), page.document.activeElement.id], [false, 'stewardShell']);
  const his = $('stewardComposerInput'); his.disabled = false; await one.openThread('a'); steward = false; page.lens('classic'); await settle();
  his.focus(); steward = true; page.lens('steward'); await settle(); assert.equal(page.document.activeElement.id, 'stewardComposerInput', 'whoever has a place keeps it');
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
