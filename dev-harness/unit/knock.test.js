'use strict';
// 3.5 面5: who knocks on the line above the box, in which order, and what is counted (public/js/look-knock.js). The line itself: next-look-knock.browser.e2e.js.
const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, tick, PUBLIC } = require('../lib/page-dom');
const { bracedBlock } = require('../lib/source-slice');
const page = openPage({}); let knock = null;
before(async () => { const { initI18n } = await page.load('i18n.js'); await initI18n('zh-CN'); knock = await page.load('look-knock.js'); });
const NOW = 1_000_000_000, ask = (id, more = {}) => ({ id, sessionId: 's-' + id, name: '线程 ' + id, says: '问 ' + id, since: NOW - 60000, until: 0, ...more }), row = (id, mark, more = {}) => ({ sessionId: 's-' + id, name: '线程 ' + id, mark, says: '', kind: '', since: NOW - 5000, news: true, turn: 1, ...more });
const who = (what, more = {}) => knock.whoKnocks({ now: NOW, ...what, ...more }), keys = list => list.map(one => one.key);

test('whoever has less than 30 seconds first, the others first come, first served; then what failed, then what is done', () => {
  const got = who({ asks: [ask('late', { since: NOW - 1000 }), ask('soon', { since: NOW - 500, until: NOW + 28000 }), ask('old', { since: NOW - 900000 }), ask('sooner', { until: NOW + 9000 }), ask('minutes', { since: NOW - 2000, until: NOW + 90000 })], rows: [row('done', 'done'), row('bad', 'fail'), row('plan', 'wait', { kind: 'plan', says: '批不批', since: NOW - 3000 })] });
  assert.deepEqual(got.map(one => one.sessionId), ['s-sooner', 's-soon', 's-old', 's-plan', 's-minutes', 's-late', 's-bad', 's-done']);
  assert.deepEqual(got.map(one => one.does), ['answer', 'answer', 'answer', 'go', 'answer', 'answer', 'go', 'go'], 'a plan is decided in its thread'); assert.equal(got[0].left, 9000);
});
test('what stands in front of the person does not knock, and no thread knocks twice', () => {
  assert.deepEqual(keys(who({ asks: [ask('a'), ask('b')] }, { here: 's-a' })), ['b']);
  const card = since => ({ key: 'k', sessionId: 's-n', name: 'n', kind: 'needs_you', says: 'z', since });
  assert.equal(who({ cards: [card(NOW)] }).length, 0, '"it needs you" waits a moment: the queue and the rows are about to say it better');
  assert.deepEqual(who({ cards: [card(NOW - 6000)] }).map(one => [one.mark, one.does]), [['wait', 'go']], 'nobody else says it: then the card does');
  assert.equal(who({ rows: [row('n', 'wait', { kind: 'question', says: 'q' })], cards: [card(NOW - 6000)] }).length, 0, 'the row knows of it, and the queue will bring the answer');
  const twice = who({ asks: [ask('a')], rows: [row('a', 'wait', { kind: 'permission', says: 'x' }), row('b', 'wait', { kind: 'question', says: 'y' })], cards: [{ key: 'c', sessionId: 's-a', name: 'a', kind: 'needs_you', says: 'z', since: NOW }] });
  assert.deepEqual(keys(twice), ['a'], 'a question or a request comes by the queue, which knows what it says');
  assert.deepEqual(who({ rows: [row('x', 'fail')], cards: [{ key: 'c', sessionId: 's-x', name: 'x', kind: 'failed', says: '表格被别的程序占着', since: NOW }] }).map(one => one.says), ['表格被别的程序占着'], 'a failure once, with its reason');
});
test('old news stand in the list on the left; the steward tells himself what is done', () => {
  assert.deepEqual(who({ rows: [row('old', 'done', { news: false }), row('none', '')] }), []);
  assert.deepEqual(keys(who({ asks: [ask('a')], rows: [row('b', 'done'), row('c', 'fail')] }, { work: false })), ['a']);
  const due = who({ cards: [{ key: 'due:1', sessionId: '', name: '提醒', kind: 'reminder', says: '交周报', since: NOW }] }, { work: false })[0]; assert.deepEqual([due.mark, due.does, due.later], ['note', '', true], 'a reminder without a thread leads nowhere, and can come again later');
  const more = [{ key: 'due:1|s-a', sessionId: 's-a', name: 'a', kind: 'reminder', says: '一', since: NOW }, { key: 'due:2|s-a', sessionId: 's-a', name: 'a', kind: 'reminder', says: '二', since: NOW }, { key: 's-b|stalled', sessionId: 's-b', name: 'b', kind: 'stalled', says: '三', since: NOW }];
  assert.deepEqual(who({ asks: [ask('a')], cards: more }, { here: 's-c' }).map(one => one.says), ['问 a', '一', '二', '三'], 'two reminders are two, beside what the thread asks'); assert.equal(who({ cards: more }, { here: 's-a' }).length, 3); assert.equal(who({ cards: more }, { work: false }).length, 2);
});
test('put away: it knocks once more when its last 30 seconds begin', () => {
  const away = new Set(['a']); assert.deepEqual(who({ asks: [ask('a', { until: NOW + 60000 })] }, { away }), []); assert.deepEqual(keys(who({ asks: [ask('a', { until: NOW + 29000 })] }, { away })), ['a']);
  away.add('a:soon'); assert.deepEqual(who({ asks: [ask('a', { until: NOW + 29000 })] }, { away }), []);
});
for (const dismiss of [true, false]) test('Enter protects the current draft after ' + (dismiss ? 'closing a notification' : 'a focused notification settles elsewhere'), async context => {
  const { createAskSeats } = await page.load('ask-seats.js');
  const doc = page.document;
  doc.body.replaceChildren(); page.fromIndex(); doc.documentElement.setAttribute('data-look', 'next');
  doc.documentElement.setAttribute('data-shell-mode', 'classic');
  const above = page.add('div', '', 'look-above', doc.querySelector('.chat-pane .composer'));
  const field = doc.getElementById('promptInput'), sent = [];
  field.value = 'unsent in A';
  field.addEventListener('keydown', e => { if (e.key === 'Enter') { sent.push(field.value); field.value = ''; } });
  const item = { id: 'q', type: 'question', sessionId: 'B', payload: { questions: [{ question: 'Where?' }] } };
  const seats = createAskSeats({ state: { currentSession: { id: 'A' } }, title: one => one.sessionId,
    queue: () => ({ redraw: () => seats.paint([item]) }), drafts: new Map() });
  context.after(() => { doc.documentElement.removeAttribute('data-look'); seats.paint([]); doc.body.replaceChildren(); });
  let now = NOW;
  context.mock.method(Date, 'now', () => now);
  seats.paint([item]); now += 900;
  const action = above.querySelector(dismiss ? '.look-knock-shut' : '.act');
  action.focus();
  if (dismiss) page.fire(action, 'click', { detail: 0 });
  else { seats.forget(item.id); seats.paint([]); }
  assert.equal(doc.activeElement.id, 'promptInput');
  now += 90; page.fire(field, 'keydown', { key: 'Enter' });
  assert.deepEqual([sent, field.value], [[], 'unsent in A']);
  now += 600; page.fire(field, 'keydown', { key: 'Enter' });
  assert.deepEqual(sent, ['unsent in A']);
});
test('a deadline extended in another window changes the clock without changing the question', () => {
  const seat = page.add('div', '', 'look-above'), line = knock.createKnock({ on: () => true, place: () => seat, answer() {}, open() {}, redraw() {}, focusComposer() {} });
  const paint = seconds => { const now = Date.now(); line.paint(knock.whoKnocks({ now, asks: [ask('same', { until: now + seconds * 1000 })] })); return seat.querySelector('.look-knock-left').textContent; };
  assert.match(paint(20), /20/); assert.match(paint(50), /50/); assert.match(paint(-1), /还剩 0 秒/);
});
test('the number counts only what waits for the person', () => {
  const of = (...marks) => knock.moreWords(marks.map(mark => ({ mark }))); assert.equal(of(), null); assert.deepEqual(of('wait', 'done', 'wait', 'fail'), ['look.knock.more', 2]); assert.deepEqual(of('done', 'done'), ['look.knock.done', 2]); assert.deepEqual(of('fail', 'done'), ['look.knock.others', 2]);
});
test('how many wait for the person stands before the name; the next one comes by its word and by Ctrl+J, round and round, and one that waits alone is answered', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), doc = page.document; doc.body.replaceChildren(); page.fromIndex(); doc.documentElement.setAttribute('data-look', 'next'); doc.documentElement.setAttribute('data-shell-mode', 'classic');
  const above = page.add('div', '', 'look-above', doc.querySelector('.chat-pane .composer')), items = ['a', 'b', 'c'].map(id => ({ id, type: 'question', sessionId: 's-' + id, payload: { questions: [{ question: 'Q ' + id }] } })); let now = items;
  const seats = createAskSeats({ state: { currentSession: { id: 'here' } }, title: one => one.sessionId, queue: () => ({ redraw: () => seats.paint(now) }), drafts: new Map() });
  context.after(() => { doc.documentElement.removeAttribute('data-look'); seats.paint([]); doc.body.replaceChildren(); });
  const says = () => [above.querySelector('.look-knock-count')?.textContent, above.querySelector('.look-knock-name')?.textContent, Boolean(above.querySelector('.look-knock-next'))], hotkey = () => { const event = page.fire(doc.getElementById('promptInput'), 'keydown', { key: 'j', ctrlKey: true }); return event?.defaultPrevented; };
  seats.paint(now); assert.deepEqual(says(), ['等你 3', 's-a', true]); assert.equal(above.querySelector('.look-knock-count').tagName, 'BUTTON', 'behind it stand all of them');
  above.querySelector('.look-knock-next').click(); assert.deepEqual(says(), ['等你 3', 's-b', true]); hotkey(); assert.equal(says()[1], 's-c'); hotkey(); assert.equal(says()[1], 's-a');
  const menu = page.add('div', '', 'look-menu'); hotkey(); assert.equal(says()[1], 's-a', 'a menu lies open: first that'); menu.remove(); hotkey(); assert.equal(says()[1], 's-b');
  now = items.slice(0, 1); seats.paint(now); assert.deepEqual(says(), ['等你 1', 's-a', false]); assert.equal(above.querySelector('.look-knock-count').tagName, 'SPAN');
  hotkey(); assert.ok(above.querySelector('.look-card, .look-asked') || doc.querySelector('.look-card'), 'alone: its card opens');
});
test('the next one: from an open card to one that can be answered there, else the next is opened; from one with seconds left the person may go on', () => {
  const seat = page.add('div', '', 'look-above'), did = []; let who = [], card = '';
  const line = knock.createKnock({ on: () => true, place: () => seat, answer: id => did.push('answer ' + id), open: id => did.push('open ' + id), redraw: () => line.paint(who, card), focusComposer() {} });
  const one = (key, does, more = {}) => ({ key, sessionId: 's' + key, name: key, says: key, mark: 'wait', does, since: 1, left: 0, ...more }), next = (...all) => { [card, ...who] = all; line.paint(who, card); return line.next(); };
  assert.equal(next('A', one('A', 'answer'), one('B', 'go'), one('C', 'answer')), true); assert.equal(next('A', one('A', 'answer'), one('B', 'go')), true); assert.deepEqual(did, ['answer C', 'open sB']); assert.equal(next('A', one('A', 'answer')), false);
  const name = () => seat.querySelector('.look-knock-name').textContent, soon = key => one(key, 'answer', { soon: true, left: 20000, until: Date.now() + 20000 });
  next('', soon('A'), one('B', 'answer'), one('C', 'answer')); assert.equal(name(), 'B'); line.next(); assert.equal(name(), 'C'); line.paint(who, ''); assert.equal(name(), 'C');
  who = [soon('N'), ...who]; line.paint(who, ''); assert.equal(name(), 'N', 'another one with seconds left goes before');
});
test('what a thread comes to while the page is open is news, what it was before is not', async () => {
  const { rowNews } = await page.load('rail-rows.js'), seat = page.add('div', '', 'look-above'), line = knock.createKnock({ on: () => true, place: () => seat, answer() {}, open() {}, redraw() {}, focusComposer() {} });
  const hear = marks => rowNews.hear(marks.map(([id, mark, need, turnSeq = 1]) => ({ sessionId: id, title: id, turnSeq, lastSay: '好了', origin: 'schedule' })), row => { const [, mark, need] = marks.find(([id]) => id === row.sessionId); return { mark, need }; }), now = () => line.who([], '', true).map(one => one.sessionId);
  hear([]); hear([['a', 'done', true], ['b', 'run', false], ['c', '', false]]); assert.deepEqual(now(), [], 'what was there when the page opened');
  hear([['a', 'done', true], ['b', 'done', true], ['c', '', false], ['d', 'fail', true]]); assert.deepEqual(now(), ['d', 'b']); hear([['a', 'done', true], ['b', '', false], ['c', '', false], ['d', 'fail', true]]); assert.deepEqual(now(), ['d'], 'seen');
  assert.equal(line.origin('a'), 'schedule'); assert.equal(line.origin('nobody'), '');
  hear([['a', 'run', false, 2], ['b', '', false], ['d', 'fail', true]]); hear([['a', 'done', true, 2], ['b', '', false], ['d', 'fail', true]]); assert.deepEqual(now(), ['d', 'a']); await tick();
});
test('the narrow reminder grid keeps Close with or without Open and separates adjacent actions', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(PUBLIC, 'css/looks/next.css'), 'utf8');
  const head = '@container frame (max-width: 760px)', narrow = css.split(head).slice(1).map(rest => bracedBlock(head + rest, head)).join('\n');   // more than one part of the sheet has narrow rules
  assert.ok(narrow.includes('.look-knock-shut'));
  assert.doesNotMatch(narrow, /\.look-knock-shut\s*\{[^}]*display:\s*none/);
  assert.match(bracedBlock(narrow, '.look-queue-row > .look-word + .look-word'), /grid-column:\s*5/);
});

test('a standalone reminder behind a question can be dismissed even when Later fails', async () => {
  const { createQuietCard } = await page.load('quiet-card.js'), seat = page.add('div', '', 'look-above');
  const line = knock.createKnock({ on: () => true, place: () => seat, focusComposer() {}, redraw: () => line.paint(line.who([ask('x')], '', true)) });
  let attempts = 0;
  const cards = createQuietCard({ api: async () => { attempts++; return { ok: false }; }, notifySettingsOf: () => ({ enabled: false }) });
  cards.onFrame({ quiet: true, kind: 'reminder', taskId: 'offline', notice: 'due', ask: 'Check time' });
  seat.querySelector('.look-knock-more').onclick();
  const row = seat.querySelector('.look-queue').lastElementChild;
  page.button('稍后', row).onclick(); await tick();
  assert.equal(cards.cardCount(), 1);
  const close = page.button('收起', row);
  assert.ok(close); close.onclick();
  assert.equal(cards.cardCount(), 0); assert.equal(attempts, 1);
  line.leave();
});

test('two presses on Later schedule just one reminder, and a failed attempt can be retried', async () => {
  const { createQuietCard } = await page.load('quiet-card.js'), seat = page.add('div', '', 'look-above');
  const requests = [], api = () => new Promise(resolve => requests.push(resolve));
  const line = knock.createKnock({ on: () => true, place: () => seat, redraw: () => line.paint(line.who([], '', true)) });
  const cards = createQuietCard({ api, notifySettingsOf: () => ({ enabled: false }) });
  cards.onFrame({ quiet: true, kind: 'reminder', taskId: 'rem', notice: 'due', ask: 'Check time' });
  const later = () => [...seat.querySelectorAll('button')].find(node => node.textContent === '稍后').onclick();
  later(); later(); assert.equal(requests.length, 1);
  requests[0]({ ok: false }); await tick(); assert.equal(cards.cardCount(), 1);
  later(); assert.equal(requests.length, 2); requests[1]({ ok: true }); await tick(); assert.equal(cards.cardCount(), 0);
});

test('the small cards of the page of today give what they say to the line: a reminder leads nowhere and can be put away', async () => {
  const { createQuietCard } = await page.load('quiet-card.js'), seat = page.add('div', '', 'look-above'); page.add('div', 'quietCardHost'); let mode = 'classic';
  const line = knock.createKnock({ on: () => true, place: () => seat, answer() {}, open() {}, redraw: () => line.paint(line.who([], '', mode === 'classic')), focusComposer() {} }), went = [];
  const cards = createQuietCard({ t: key => key, state: { currentSession: { id: 's-here' } }, shellModeOf: () => mode, missionRowOf: id => (id ? { title: '回访记录整理' } : null), openSession: async id => { went.push(id); }, notifySettingsOf: () => ({ enabled: false }) });
  cards.onFrame({ quiet: true, kind: 'reminder', notice: 'due', taskId: 't1', ask: '九点了，交周报' }); cards.onFrame({ quiet: true, kind: 'stalled', sessionId: 's-a', ask: '十分钟没有动静' });
  assert.deepEqual(line.who([], '', true).map(one => [one.mark, one.name, one.says, one.does, one.later]), [['note', '提醒', '九点了，交周报', '', true], ['note', '回访记录整理', '十分钟没有动静', 'go', false]]); await tick();
  const button = words => [...seat.querySelectorAll('button')].find(node => node.textContent === words); assert.ok(button('稍后') && !button('去看'), 'later, and no way to nowhere'); await page.wait(650);
  button('收起').onclick(); assert.equal(cards.cardCount(), 1); assert.ok(seat.textContent.includes('十分钟没有动静')); await page.wait(650); button('去看').onclick(); assert.deepEqual(went, ['s-a']); assert.equal(cards.cardCount(), 0); assert.equal(seat.querySelector('.look-knock').className.includes('is-empty'), true);
});
