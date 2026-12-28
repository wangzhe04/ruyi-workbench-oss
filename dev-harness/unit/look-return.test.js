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
  cards = createAskCard({ api: async () => ({}), folder: () => '', describe: () => ({}), toolName: name => name, nobodyElse: () => true,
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
  const withContext = question('context', ['One', 'Two']);
  withContext.payload.context = 'Only the first day is confirmed.';
  assert.ok(!quick(withContext));
  assert.ok(!quick(question('same', [{ label: 'Keep', description: 'Original' }, { label: 'Keep', description: 'New copy' }])));
  for (const item of [question('b', ['One', 'Two'], { multiSelect: true }), question('c', ['One', 'Two', 'Three']),
    question('d', ['This answer needs more room']), question('e', [{ label: 'See', image: 'one.png' }]), question('f', [])]) assert.ok(!quick(item));
  const read = (path, extra) => quick({ id: 'read', type: 'permission', payload: { toolName: 'Read', tier: 'read', input: { file_path: path }, ...extra } });
  assert.ok(read('note.txt'));
  assert.ok(!read('folder/note.txt') && !read('note.txt', { carriesData: true }) && !read('note.txt', { tier: 'exec' }));
});

test('visit deadlines order urgent rows before the first read of the queue', () => {
  const now = Date.now();
  const visit = { pending: ['old', 'urgent'].map((id, i) => ({ ...pending(question(id, [])),
    requestedAt: new Date(now - 30000 + i * 1000).toISOString(), deadlineAt: i ? now + 15000 : 0 })) };
  assert.deepEqual(report.returnGroups(visit, [], [], now)[0].map(row => row.id), ['urgent', 'old']);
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
  assert.equal(row.querySelector('.look-return-title').textContent, 'Welcome back. 1 needs you.');
  assert.equal(row.querySelector('.look-return-line').textContent, 'You said “One”');
  report.presentReturn(row, { pending: list.map(pending) }, () => {}, true);
  assert.equal(row.querySelector('.look-return-title').textContent, 'Welcome back. 2 need you.');
  assert.equal(row.querySelector('.look-return-links').textContent, '');
});

function show(visit, list = [], rows = []) {
  const feed = page.add('div', '', 'steward-feed'), row = page.add('div', '', 'steward-msg', feed);
  page.add('section', '', 'steward-away', row);
  const seat = report.createReturnSeat({ cards, rows: () => rows, redraw: () => seat.paint(list), waitTime: () => '1 min', settled: () => false, select() {} });
  report.presentReturn(row, visit, () => {}, true);
  return { seat, row, heading: () => row.querySelector('.look-return-title').textContent,
    refresh(next, rail = rows) { list = next; rows = rail; seat.paint(list); } };
}

const photos = () => question('picture', [{ id: 'a', label: 'A', image: 'a.png' }, { id: 'b', label: 'B', image: 'b.png' }]);

test('new requests knock without changing the report order or getting an all-clear', async () => {
  await i18n.setLocale('en-US');
  const first = question('first', ['Yes', 'No']), next = { ...first, id: 'next' };
  const { row, heading, refresh } = show({ pending: [pending(first)] }, [first]);
  const before = row.querySelector('.look-return-wait');
  refresh([next]);
  assert.ok(before.classList.contains('past'));
  assert.equal(row.querySelectorAll('.look-return-wait').length, 1);
  assert.equal(heading().trim(), 'Welcome back.');
  refresh([]);
  assert.match(heading(), /Nothing needs you/);
});

test('a request missing from the queue stays identifiable until a complete read', () => {
  const plan = { sessionId: 's', interventionId: 'plan', type: 'plan', title: 'Review' };
  const { seat } = show({ pending: [plan] });
  assert.deepEqual(seat.reported(), ['plan']);
});

test('an empty return and a running turn that ends before the next visit', async () => {
  await i18n.setLocale('en-US');
  const empty = show({});
  assert.equal(empty.heading(), 'Welcome back. Nothing needs you.');
  assert.equal(empty.row.querySelectorAll('.look-return-group').length, 0);
  const queued = show({ threads: [thread('queued', 'running')] }, [], [{ sessionId: 'queued', state: 'queue', word: 'rail.word.queue' }]);
  assert.doesNotMatch(queued.heading(), /still running/);
  assert.equal(queued.row.querySelector('.look-return-line').textContent, i18n.t('rail.word.queue'));
  const running = show({ threads: [thread('now', 'running')] });
  assert.match(running.heading(), /1 still running/);
  const button = running.row.querySelector('.look-return-one');
  button.focus();
  running.refresh([], [{ sessionId: 'now', state: 'run', word: 'rail.word.run', says: 'Reading a file' }]);
  assert.equal(button.querySelector('.look-return-line').textContent, 'Reading a file');
  running.refresh([], [{ sessionId: 'now', state: 'fail', word: 'rail.word.fail', name: 'x'.repeat(1000) }]);
  assert.equal(button.dataset.mark, 'fail');
  assert.equal(button.querySelector('.look-return-name').title.length, 1000);
  assert.equal(page.document.activeElement, button);
  assert.match(running.heading(), /1 failed/);
  running.refresh([], [{ sessionId: 'now', state: 'done', word: 'rail.word.done', says: 'All done' }]);
  assert.match(running.heading(), /1 done/);
  assert.equal(button.querySelector('.look-return-line').textContent, 'All done');
});

test('a stopped turn stays stopped until the thread actually resumes', () => {
  const time = Date.now(), held = { ...thread('held', 'stopped'), heldCut: true, turnSeq: 4, updatedAt: new Date(time).toISOString() };
  const rail = { sessionId: 'held', state: 'done', word: 'rail.word.done', turn: 4, since: time };
  const { row, refresh } = show({ away: { threads: [held] } }, [], [rail]);
  const one = row.querySelector('.look-return-one');
  assert.equal(one.querySelector('.look-return-line').textContent, i18n.t('rail.word.stopped'));
  refresh([], [{ ...rail, since: time + 1 }]);
  assert.equal(one.dataset.mark, '', 'a metadata update cannot finish the interrupted turn');
  refresh([], [{ ...rail, since: time + 2, state: 'run', word: 'rail.word.run' }]);
  assert.equal(one.dataset.mark, 'run');
  refresh([], [{ ...rail, since: time + 3, turn: 5 }]);
  assert.equal(one.dataset.mark, 'done');
});

test('one hundred rows stay ordered through a remote answer and a new request', async () => {
  await i18n.setLocale('en-US');
  const list = [photos(), ...Array.from({ length: 99 }, (_, i) => question('q' + i, ['A', 'B']))];
  list.forEach((item, i) => { item.requestedAt = Date.now() - 100000 + i; });
  const visit = { pending: [pending(list[0]), ...list.slice(0, 99).map(pending)] };
  const { row, heading, refresh } = show(visit, list);
  const slots = () => row.querySelectorAll('.look-return-wait'), before = slots();
  assert.equal(before.length, 100);
  assert.equal(before[0].querySelector('.look-asked'), null);
  assert.match(heading(), /100 need you/);
  const entry = before[1].querySelector('.look-return-expand');
  entry.click();
  assert.ok(before[1].querySelector('textarea'));
  page.fire(before[1], 'keydown', { key: 'Escape' });
  assert.equal(page.document.activeElement, before[1].querySelector('.look-return-expand'));
  const draft = page.add('textarea');
  draft.focus(); draft.value = 'Unsent';
  refresh([...list.slice(1), { ...list[0], id: 'another' }]);
  assert.match(heading(), /99 need you/);
  assert.equal(before[0].querySelector('.look-return-line').textContent, i18n.t('promptQueue.row.settled'));
  assert.equal(page.document.activeElement, draft);
  assert.equal(draft.value, 'Unsent');
  assert.ok(slots().every((node, i) => node === before[i]));
});

test('picture selection is a disabled receipt only after the answer is confirmed', async () => {
  await i18n.setLocale('en-US');
  const item = photos(), other = question('next', ['One', 'Two']);
  item.requestedAt = Date.now() - 30000;
  const { seat, row, refresh } = show({ pending: [pending(item), pending(other)] }, [item, other]);
  const [first, next] = row.querySelectorAll('.look-return-wait');
  first.querySelector('[data-focus="write"]').click();
  assert.equal(page.document.activeElement, first.querySelector('textarea'));
  first.querySelector('.look-choice').focus();
  refresh([other]);
  assert.equal(page.document.activeElement, next.querySelector('.look-return-name'));
  assert.equal(first.querySelector('.taken'), null);
  seat.answered(item, { said: 'B', selected: ['b'] });
  const choices = first.querySelectorAll('.look-choice');
  assert.equal(choices.length, 2);
  assert.ok(choices.every(node => node.disabled && !node.onclick));
  assert.equal(first.querySelector('.taken').dataset.option, 'b');
  assert.equal(first.querySelector('.look-return-line').textContent, 'You said “B”');
});

test('a long report suppresses duplicate notifications without marking offscreen requests as viewed', async context => {
  const { createAskSeats } = await page.load('ask-seats.js');
  const doc = page.document, rect = page.rect, width = page.width;
  doc.body.replaceChildren(); page.fromIndex(); page.width = 375;
  doc.documentElement.setAttribute('data-look', 'next'); page.lens('steward');
  const feed = doc.getElementById('stewardFeed'), above = page.add('div', 'stewardAbove', 'look-above');
  const row = page.add('div', '', 'steward-msg', feed);
  page.add('section', '', 'steward-away', row);
  const items = ['a', 'b', 'c'].map(id => question(id, ['Yes', 'No']));
  items[2].sessionId = 'b';
  const state = { currentSession: { id: 'a' } };
  const seats = createAskSeats({ state, title: one => one.id, drafts: new Map(), column: () => '',
    queue: () => ({ redraw: () => seats.paint(items), isSettled: () => false }) });
  context.after(() => { page.rect = rect; page.width = width; doc.documentElement.removeAttribute('data-look'); seats.paint([]); });
  page.rect = node => node.dataset?.thread === 'b' ? { ...rect(node), top: 90, bottom: 110 } : rect(node);
  seats.paint(items);
  report.presentReturn(row, { pending: items.map(pending) }, id => {
    page.lens('classic');
    state.currentSession = { id };
    page.fire(doc, 'ruyi:thread-shown');
  }, true);
  assert.deepEqual(seats.viewing(), ['a']);
  assert.deepEqual(seats.reported(), []);
  assert.ok(above.querySelector('.look-knock').classList.contains('is-empty'));
  page.fire(doc.getElementById('stewardComposerInput'), 'keydown', { key: 'j', ctrlKey: true });
  assert.equal(doc.activeElement, row.querySelector('.look-return-name'));
  seats.paint([...items, question('new', ['A'])]);
  assert.equal(above.querySelector('.look-knock-name').textContent, 'new');
  seats.open(question('new', ['A']));
  assert.ok(seats.viewing().includes('new'));
  for (const node of [above, feed]) node.setAttribute('inert', '');
  assert.deepEqual(seats.viewing(), []);
  page.fire(doc, 'keydown', { key: 'Escape' });
  assert.ok(above.querySelector('.look-card'), 'a covered card cannot take Escape from the drawer');
  for (const node of [above, feed]) node.removeAttribute('inert');
  assert.ok(seats.escape());
  row.querySelector('[data-id="c"] .look-return-name').click();
  assert.equal(doc.querySelector('.look-asking .look-asked').dataset.id, 'c');
  state.currentSession = { id: 'a' }; page.fire(doc, 'ruyi:thread-shown');
  assert.equal(doc.querySelector('.look-asking .look-asked').dataset.id, 'a');
});
