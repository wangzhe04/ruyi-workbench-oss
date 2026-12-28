'use strict';

const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({});
let report, cards, i18n;
before(async () => {
  i18n = await page.load('i18n.js');
  await i18n.initI18n('zh-CN');
  report = await page.load('look-return.js');
  const { createAskCard } = await page.load('ask-card.js');
  cards = createAskCard({ folder: () => '', describe: () => ({}), toolName: name => name, nobodyElse: () => true,
    peers: () => [], drafts: new Map(), canAlways: () => false, changed() {} });
});

const thread = (sessionId, state) => ({ sessionId, title: sessionId, state });
const question = (id, options, extra = {}) => ({ id, sessionId: id, type: 'question', payload: { questions: [{ question: 'Which day?', options, ...extra }] } });
const pending = item => ({ sessionId: item.sessionId, interventionId: item.id, title: item.sessionId, type: item.type });

test('one place per intervention, then outcomes with failures first, then active work', () => {
  const now = Date.now(), items = ['a', 'b'].map(id => question(id, ['One', 'Two']));
  items[0].requestedAt = now - 50000; items[1].deadlineAt = now + 20000;
  const visit = { pending: items.map(pending), away: { threads: [thread('c', 'done'), thread('d', 'stopped'), thread('e', 'review'), thread('f', 'stopped')] },
    threads: [thread('a', 'needs_you'), thread('c', 'done'), thread('g', 'running'), thread('h', 'running'), thread('i', 'done')] };
  const rail = [thread('d', 'fail'), thread('h', 'queue'), { sessionId: 'i', mark: 'done', word: 'mission.state.review' }];
  const [wait, over, running] = report.returnGroups(visit, items, rail, now);
  assert.deepEqual(wait.map(row => row.id), ['b', 'a']);
  assert.deepEqual(over.map(row => [row.sessionId, row.word]), [['d', 'rail.word.fail'], ['c', 'rail.word.done'], ['e', 'mission.state.review'], ['f', 'rail.word.stopped'], ['i', 'mission.state.review']]);
  assert.deepEqual(running.map(row => row.mark), ['run', 'queue']);
});

test('only short choices and a plain read can be answered at the end of the line', () => {
  const quick = item => report.rowChoice(item, cards).quick;
  assert.ok(quick(question('a', ['One', 'Two'])));
  for (const item of [question('b', ['One', 'Two'], { multiSelect: true }), question('c', ['One', 'Two', 'Three']),
    question('d', ['This answer needs more room']), question('e', [{ label: 'See', image: 'one.png' }]), question('f', [])]) assert.ok(!quick(item));
  const read = (path, extra) => quick({ id: 'read', type: 'permission', payload: { toolName: 'Read', tier: 'read', input: { file_path: path }, ...extra } });
  assert.ok(read('note.txt'));
  assert.ok(!read('folder/note.txt') && !read('note.txt', { carriesData: true }) && !read('note.txt', { tier: 'exec' }));
});

test('report and drawer share an answer draft but can show different lengths of a file list', () => {
  const host = page.add('div'), item = question('draft', ['One', 'Two'], { multiSelect: true });
  const row = cards.draw(null, item, 'row'), side = cards.draw(null, item, 'side');
  host.append(row, side);
  const box = side.querySelector('textarea');
  box.value = 'Another day'; box.oninput();
  assert.equal(row.querySelector('textarea').value, box.value);
  const files = { id: 'files', type: 'permission', payload: { toolName: 'file_delete', input: { paths: Array.from({ length: 8 }, (_, i) => 'file' + i) } } };
  const here = cards.draw(null, files, 'row'), there = cards.draw(null, files, 'side');
  host.append(here, there);
  assert.equal(here.querySelectorAll('.look-cut').length, 6);
  here.querySelector('[data-focus="all"]').click();
  cards.draw(here, files, 'row'); cards.draw(there, files, 'side');
  assert.equal(here.querySelectorAll('.look-cut').length, 8);
  assert.equal(there.querySelectorAll('.look-cut').length, 4);
  host.remove();
});

test('a receipt keeps its place, a later request cannot take it, and the old report returns intact', async () => {
  const feed = page.add('div', 'stewardFeed', 'steward-feed'), row = page.add('div', '', 'steward-msg', feed);
  const away = page.add('section', '', 'steward-away', row), acts = page.add('div', '', 'steward-act-group', row);
  page.add('button').dataset.pocket = 'decisions';
  const a = question('first', ['One', 'Two']), b = question('second', ['One', 'Two', 'Three']);
  let list = [a, b], seat, selected;
  seat = report.createReturnSeat({ cards, rows: () => [], redraw: () => seat.paint(list), waitTime: () => '1 min', settled: () => false, select: id => { selected = id; } });
  const visit = { pending: list.map(pending), away: { nods: 2, threads: [thread('review', 'review')] } };
  const open = () => report.presentReturn(row, visit, () => {}, true);
  open();
  const slots = row.querySelectorAll('.look-return-wait');
  assert.equal(slots.length, 2);
  assert.equal(row.querySelector('.look-return-title').textContent, '你回来了。两件等你。');
  assert.match(row.querySelector('.look-return-links').textContent, /2 次/);
  assert.equal(slots[0].querySelectorAll('.look-choice').length, 2);
  slots[0].querySelector('.look-return-name').click();
  assert.equal(selected, a.id);
  slots[0].querySelector('.look-choice').focus();
  seat.answered(a, { said: 'One' });
  list = [b, { ...a, id: 'other' }]; seat.paint(list);
  assert.equal(page.document.activeElement, slots[1].querySelector('.look-return-name'));
  assert.equal(slots[0].style.minHeight, '20px');
  assert.equal(slots[0].querySelector('.look-return-line').textContent, '你答了「One」');
  assert.equal(row.querySelector('.look-return-title').textContent, '你回来了。一件等你。');
  const fold = slots[1].querySelector('.look-word');
  fold.click(); assert.equal(slots[1].querySelectorAll('.look-choice').length, 3);
  page.fire(slots[1], 'keydown', { key: 'Escape' });
  assert.equal(page.document.activeElement, fold);
  assert.equal(fold.getAttribute('aria-expanded'), 'false');
  report.presentReturn(row, visit, null, false);
  assert.deepEqual(row.children, [away, acts]);
  await i18n.setLocale('en-US');
  visit.away.nods = 0; open();
  assert.equal(row.querySelector('.look-return-title').textContent, 'Welcome back. 2 need you.');
  assert.equal(row.querySelector('.look-return-links').textContent, '');
});
