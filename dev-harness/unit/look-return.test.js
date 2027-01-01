'use strict';

const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({});
let report, cards, i18n, waitTime;
before(async () => {
  i18n = await page.load('i18n.js');
  await i18n.initI18n('zh-CN');
  report = await page.load('look-return.js');
  ({ waitTime } = await page.load('look-knock.js'));
  const { createAskCard } = await page.load('ask-card.js');
  cards = createAskCard({ api: async () => ({}), folder: () => '', describe: () => ({}), toolName: name => name, nobodyElse: () => true,
    peers: () => [], drafts: new Map(), canAlways: () => false, changed() {} });
});

const thread = (sessionId, state) => ({ sessionId, title: sessionId, state });
const question = (id, options, extra = {}) => ({ id, sessionId: id, type: 'question', payload: { questions: [{ question: 'Which day?', options, ...extra }] } });
const pending = item => ({ sessionId: item.sessionId, interventionId: item.id, title: item.sessionId, type: item.type });

test('one place per intervention, then what failed, then active work, then what is over', () => {
  const now = Date.now(), items = ['a', 'b'].map(id => question(id, ['One', 'Two']));
  items[0].requestedAt = now - 50000; items[1].deadlineAt = now + 20000;
  const visit = { pending: items.map(pending), away: { threads: [thread('c', 'done'), thread('d', 'stopped'), thread('e', 'review'), thread('f', 'stopped')] },
    threads: [thread('a', 'needs_you'), thread('c', 'done'), thread('g', 'running'), thread('h', 'running'), thread('i', 'done')] };
  const rail = [thread('d', 'fail'), thread('h', 'queue'), { sessionId: 'i', mark: 'done', word: 'mission.state.review' }];
  const [wait, failed, running, over] = report.returnGroups(visit, items, rail, now);
  assert.deepEqual(wait.map(row => row.id), ['b', 'a']);
  assert.deepEqual(failed.map(row => [row.sessionId, row.word]), [['d', 'rail.word.fail'], ['f', 'rail.word.stopped']], 'what did not end by itself stands before what runs');
  assert.deepEqual(over.map(row => [row.sessionId, row.word]), [['c', 'rail.word.done'], ['e', 'mission.state.review'], ['i', 'mission.state.review']]);
  assert.deepEqual(running.map(row => row.mark), ['run', 'queue']);
});

test('a request that was closed here does not wait again under another row, a newer one in its thread does', () => {
  const at = '2026-12-28T10:00:00.000Z', since = Date.parse(at);
  const visit = { pending: [{ interventionId: 'p', sessionId: 's', type: 'permission', requestedAt: at }], away: { threads: [{ sessionId: 's', state: 'needs_you', title: 'S', updatedAt: at }] } };
  const receipts = [{ id: 'p', sessionId: 's' }], ids = rail => report.returnGroups(visit, [], rail, since, receipts)[0].map(row => row.id);
  assert.deepEqual(ids([]), ['p']);
  assert.deepEqual(ids([{ sessionId: 's', state: 'wait', mark: 'wait', since: since + 1000, name: 'S' }]), ['', 'p']);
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

test('a streamed permission without a deadline keeps the visit order and countdown until reconciliation', context => {
  const now = Date.now();
  context.mock.method(Date, 'now', () => now);
  const old = { ...question('old', ['A']), requestedAt: now - 50000 };
  const permit = { id: 'permit', sessionId: 's', type: 'permission', payload: { toolName: 'Read', input: { file_path: 'a' } },
    requestedAt: now - 3000, deadlineAt: 0 };
  const list = [old, permit], visit = { pending: [pending(old), { ...pending(permit), deadlineAt: now + 18000 }] };
  const { row, refresh } = show(visit, list);
  const first = row.querySelector('.look-return-wait');
  assert.equal(first.dataset.id, permit.id);
  assert.equal(first.querySelector('.look-return-time').textContent, '还剩 18 秒');
  refresh([old, { ...permit, deadlineAt: now + 17000 }]);
  assert.equal(first.querySelector('.look-return-time').textContent, '还剩 17 秒');
});

test('a partial deletion review keeps its qualified title even with multiple verified files', () => {
  const item = { type: 'permission', payload: { toolName: 'file_delete', input: { paths: ['a', 'b', 'c'] } } };
  const review = { kind: 'delete', names: [{ name: 'a' }, { name: 'b' }], partial: true, title: 'Delete files' };
  const choice = report.rowChoice(item, { wordsOf: () => review });
  assert.equal(choice.words, review.title);
  assert.equal(choice.full, false);
});

test('report and drawer share an answer draft but can show different lengths of a file list', () => {
  const host = page.add('div'), item = question('draft', ['One', 'Two'], { multiSelect: true });
  const row = cards.draw(null, item, 'row'), side = cards.draw(null, item, 'side');
  host.append(row, side);
  const box = side.querySelector('textarea');
  box.value = 'Another day'; box.oninput();
  assert.equal(row.querySelector('textarea').value, box.value);
  const paths = Array.from({ length: 8 }, (_, i) => 'file' + i);
  const files = { id: 'files', type: 'permission', payload: { toolName: 'file_delete', input: { paths }, fileImpact: { kind: 'delete', paths, partial: false } } };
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

function show(visit, list = [], rows = [], askCards = cards, open = () => {}) {
  const feed = page.add('div', '', 'steward-feed'), row = page.add('div', '', 'steward-msg', feed);
  page.add('section', '', 'steward-away', row);
  const seat = report.createReturnSeat({ cards: askCards, rows: () => rows, redraw: () => seat.paint(list), waitTime, settled: () => false, select() {} });
  report.presentReturn(row, visit, open, true);
  return { seat, row, heading: () => row.querySelector('.look-return-title').textContent,
    refresh(next, rail = rows) { list = next; rows = rail; seat.paint(list); } };
}

const photos = () => question('picture', [{ id: 'a', label: 'A', image: 'a.png' }, { id: 'b', label: 'B', image: 'b.png' }]);

test('answers with the same visible label show their descriptions outside compact mode', () => {
  const item = question('plans', [{ id: 'a', label: 'Plan A', description: 'Original' }, { id: 'b', label: 'Plan  A', description: 'Revision' }]);
  const { row } = show({}, [item]);
  assert.ok(!row.querySelector('.compact'));
  assert.deepEqual(row.querySelectorAll('.look-choice').map(button => [button.dataset.option, button.querySelector('.look-choice-text span').textContent]),
    [['a', 'Original'], ['b', 'Revision']]);
});

test('untouched threads in either visit list do not count as running', async () => {
  await i18n.setLocale('en-US');
  const visit = { threads: [thread('new', 'dispatching')], away: { threads: [thread('watched', 'dispatching')] } };
  const { row, heading } = show(visit, [], [{ sessionId: 'new', state: '', word: '' }]);
  assert.equal(heading(), 'Welcome back. Nothing needs you.');
  assert.equal(row.querySelectorAll('.look-return-one').length, 0);
  const [, , running, done] = report.returnGroups(visit, [], [{ sessionId: 'new', mark: 'done' }, { sessionId: 'watched', state: 'run' }]);
  assert.deepEqual(done.map(one => one.sessionId), ['new']);
  assert.deepEqual(running.map(one => one.sessionId), ['watched']);
});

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

const proposal = { sessionId: 's', interventionId: 'p', type: 'pool', title: 'Review', summary: 'Check pool' };
const absence = (pending, threads = []) => ({ pending, away: { from: '2026-12-25T18:00Z', to: '2026-12-26T06:00Z',
  threads, did: [], still: [], tasks: [], unread: [] } });

async function preview(visit, list, rail) {
  await i18n.setLocale('en-US');
  const opened = [], open = id => opened.push(id);
  const { awayReport } = await page.load('steward-away.js'), shown = show(visit, list, rail, cards, open);
  const { row } = shown, details = row.querySelector('.look-return-more');
  const draw = v => awayReport(v, { t: i18n.t, open() {}, previous: row });
  row.querySelector('.steward-away').replaceWith(draw(visit));
  details.open = true;
  return { ...shown, details, opened, open, confirm: v => report.refreshReturn(row, v, draw) };
}

const other = { ...proposal, interventionId: 'r', sessionId: 't', type: 'replan' };
for (const [name, before, after, rail = []] of [
  ['empty', [], []], ['new pool', [], [proposal]], ['gone', [proposal], []],
  ['unchanged', [proposal], [proposal]], ['additional', [other], [proposal, other]],
  ['renamed', [proposal], [{ ...proposal, title: 'New title', summary: 'Changed' }]],
  ['replaced', [proposal], [{ ...proposal, interventionId: 'replacement' }]],
  ['rail wait', [], [proposal], [{ sessionId: 's', mark: 'wait', state: 'wait', word: 'rail.word.wait' }]],
  ['running', [], [proposal], [{ sessionId: 's', state: 'run', word: 'rail.word.run' }]],
]) test('confirmation and remount agree on pending decisions: ' + name, async () => {
  const { row, seat, heading, confirm, opened, open } = await preview(absence(before), [], rail);
  const visit = confirm(absence(after)), ids = after.map(one => one.interventionId).sort();
  for (const view of ['confirmed', 'remounted']) {
    assert.deepEqual(row.querySelectorAll('.steward-away-thread').map(n => n.dataset.returnTarget).sort(), ids.map(id => 'request:' + id));
    assert.equal(heading(), 'Welcome back. ' + ['Nothing needs you.', '1 needs you.', '2 need you.'][ids.length], view);
    assert.deepEqual(seat.reported().sort(), ids);
    assert.deepEqual(row.querySelectorAll('.look-return-wait').map(n => n.dataset.id), seat.reported());
    for (const { interventionId, sessionId, title, summary } of after) {
      const slot = row.querySelector('.look-return-wait[data-id="' + interventionId + '"]');
      assert.equal(slot.querySelector('.look-return-name').textContent, title);
      assert.equal(slot.querySelector('.look-return-line').textContent, summary);
      slot.querySelector('.look-word').click();
      assert.equal(opened.pop(), sessionId);
    }
    assert.equal(row.querySelectorAll('.look-return-one').length, 0);
    if (view === 'confirmed') report.presentReturn(row, visit, open, true);
  }
});

test('confirmation keeps a draft and receipt in place when a new proposal arrives', async () => {
  const a = question('answered', ['Yes']), b = question('drafting', []);
  const { row, seat, refresh, heading, details, confirm } = await preview(absence([pending(a), pending(b)]), [a, b]);
  const [first, second] = row.querySelectorAll('.look-return-wait');
  seat.answered(a, { said: 'Yes' }); refresh([b]);
  second.querySelector('.look-word').click();
  const field = second.querySelector('textarea');
  field.focus(); page.type(field, 'Tuesday');
  const confirmed = confirm(absence([proposal, pending(a)]));
  assert.equal(heading(), 'Welcome back. 2 need you.');
  assert.ok(details.open && first.isConnected && second.isConnected && page.document.activeElement === field);
  assert.equal(field.value, 'Tuesday');
  assert.equal(second.querySelector('.look-return-name').textContent, b.sessionId);
  assert.equal(first.querySelector('.look-return-line').textContent, 'You said “Yes”');
  assert.deepEqual(row.querySelectorAll('.look-return-wait').map(n => n.dataset.id), ['answered', 'drafting', 'p']);
  assert.deepEqual(details.querySelectorAll('.steward-away-thread').map(n => n.dataset.returnTarget).sort(), ['request:drafting', 'request:p']);
  report.presentReturn(row, confirmed, () => {}, true);
  assert.equal(row.querySelector('textarea').value, 'Tuesday');
  assert.equal(row.querySelector('.past .look-return-line').textContent, 'You said “Yes”');
});

test('confirmation reveals a focused thread pushed past the sixth row', async () => {
  const threads = Array.from({ length: 6 }, (_, i) => thread('s' + i, 'dispatching'));
  const { details, confirm } = await preview(absence([], threads));
  details.querySelector('[data-return-target="thread:s5"]').focus();
  confirm(absence([], [thread('n', 'dispatching'), ...threads]));
  assert.equal(page.document.activeElement.dataset.returnTarget, 'thread:s5');
  assert.ok(details.contains(page.document.activeElement));
});

test('focus follows a main thread across running, done and waiting groups', async () => {
  const { row, confirm } = await preview(absence([], [thread('work', 'running')]));
  row.querySelector('.look-return-one').focus();
  for (const state of ['done', 'needs_you', 'running']) {
    confirm(absence([], [thread('work', state)]));
    const current = row.querySelector(state === 'needs_you' ? '.look-return-name' : '.look-return-one');
    assert.ok(current && current === page.document.activeElement, state);
  }
});

for (const [old, state, mark, words] of [['done', 'running', 'run', '1 still running'], ['run', 'done', 'done', '1 done']]) {
  test('a receipt uses the newer confirmed outcome: ' + state, async () => {
    const a = question('work', ['Yes']), b = { ...a, id: 'second' };
    const { seat, row, refresh, confirm, heading, open } = await preview(absence([pending(a), pending(b)]), [a, b]);
    const since = Date.now() + 1000, rail = { sessionId: 'work', state: old, word: 'rail.word.' + old, since };
    seat.answered(a, { said: 'Yes' });
    seat.answered(b, { said: 'Yes' });
    refresh([], [rail]);
    const visit = confirm(absence([pending(a)], [{ ...thread('work', state), updatedAt: new Date(since + 1000).toISOString() }]));
    for (const view of ['confirmed', 'remounted']) {
      if (view === 'remounted') report.presentReturn(row, visit, open, true);
      assert.equal(heading(), 'Welcome back. ' + words + '.', view);
      assert.deepEqual(row.querySelectorAll('.past .rail-mark').map(dot => dot.dataset.mark), [mark, mark]);
      assert.equal(row.querySelectorAll('.look-return-one').length, 0);
    }
    refresh([], [{ ...rail, since: since + 2000 }]);
    assert.equal(heading(), old === 'run' ? 'Welcome back. 1 still running.' : 'Welcome back. 1 done.');
  });
}

test('a confirmed thread can finish after an answer before the rail arrives', async () => {
  const item = question('work', ['Yes']);
  const { seat, refresh, confirm, heading } = await preview(absence([pending(item)]), [item]);
  seat.answered(item, { said: 'Yes' });
  refresh([]);
  confirm({ ...absence([]), threads: [thread('work', 'done')] });
  assert.equal(heading(), 'Welcome back. 1 done.');
  const since = Date.now() + 1000, updatedAt = new Date(since + 1000).toISOString();
  refresh([], [{ sessionId: 'work', state: 'queue', word: 'rail.word.queue', since }]);
  confirm(absence([], [{ ...thread('work', 'running'), updatedAt }]));
  assert.equal(heading(), 'Welcome back. 1 still running.');
});

test('settling a request keeps the waiting list count, expansion and focused link', async () => {
  const items = Array.from({ length: 10 }, (_, i) => question('day' + i, ['Yes']));
  const { seat, details, confirm } = await preview(absence([]));
  confirm(absence(items.map(pending)));
  const more = details.querySelector('.steward-away-part .steward-act');
  seat.answered(items[9], { said: 'Yes' });
  seat.answered(items[0], { said: 'Yes' });
  assert.equal(more.textContent, i18n.t('stewardShell.away.more', { count: 2 }));
  assert.equal(details.querySelectorAll('.steward-away-thread').length, 6);
  more.click();
  seat.answered(items[1], { said: 'Yes' });
  assert.equal(details.querySelectorAll('.steward-away-thread').length, 7);
  assert.equal(page.document.activeElement.dataset.returnTarget, 'request:day7');
  assert.ok(details.open && details.contains(page.document.activeElement));
});

test('a receipt follows the current thread without declaring an all-clear', async () => {
  await i18n.setLocale('en-US');
  const item = question('work', ['Yes']), { seat, row, heading, refresh } = show({}, [item]);
  seat.answered(item, { said: 'Yes' });
  refresh([]);
  assert.equal(heading().trim(), 'Welcome back.', 'the answer alone does not show what the thread did next');
  for (const [state, text] of [['run', '1 still running'], ['fail', '1 failed'], ['done', '1 done']]) {
    refresh([], [{ sessionId: item.sessionId, state, word: 'rail.word.' + state, mark: state === 'run' ? '' : state }]);
    assert.equal(row.querySelector('.rail-mark').dataset.mark, state);
    assert.equal(heading(), 'Welcome back. ' + text + '.');
  }
  refresh([], [{ sessionId: item.sessionId, state: 'done', word: 'mission.state.review' }]);
  assert.equal(heading().trim(), 'Welcome back.');
});

test('two answers in one thread count once alongside other work', async () => {
  await i18n.setLocale('en-US');
  const a = question('a', ['Yes']), b = { ...a, id: 'b' };
  const { seat, heading, refresh } = show({ threads: [thread('other', 'running')] }, [a, b]);
  const live = { sessionId: 'a', state: 'run', word: 'rail.word.run' };
  seat.answered(a, { said: 'Yes' }); refresh([b], [live]);
  assert.equal(heading(), 'Welcome back. 1 needs you, 1 still running.');
  seat.answered(b, { said: 'Yes' }); refresh([], [live]);
  assert.equal(heading(), 'Welcome back. 2 still running.');
  refresh([], [{ ...live, state: 'fail', word: 'rail.word.fail' }]);
  assert.equal(heading(), 'Welcome back. 1 failed, 1 still running.');
});

for (const action of ['submit', 'decline', 'confirm']) test('form ' + action + ' moves focus to the next waiting name', async context => {
  const { createAskCard } = await page.load('ask-card.js');
  let now = Date.now();
  context.mock.method(Date, 'now', () => now);
  const form = question('form', [], { from: { name: 'Example', says: 'Which day?' } });
  form.requestedAt = now - 1000;
  const list = [form, question('next', ['Yes'])];
  const cards = createAskCard({ drafts: new Map(), engine: () => '', api: async (_, opts) => {
    if (action === 'confirm' && !JSON.parse(opts.body).confirmed) throw { code: 'question.value_protected' };
    return { ok: true, delivered: true };
  }, answered(item, receipt) { seat.answered(item, receipt); refresh(list.slice(1)); } });
  const { row, seat, refresh } = show({}, list, [], cards);
  const [first, next] = row.querySelectorAll('.look-return-wait');
  first.querySelector('.look-word').click();
  page.type(first.querySelector('textarea'), 'Tuesday');
  const press = async selector => {
    const button = first.querySelector(selector);
    now += 700; button.focus(); button.onclick({ currentTarget: button, detail: 0 });
    if (button.disabled || !button.isConnected) button.blur(); // The small DOM needs the browser's blur here.
    await Promise.resolve(); await Promise.resolve();
  };
  await press(action === 'decline' ? '.ask-direct-decline' : '[data-focus="submit"]');
  if (action === 'confirm') await press('.ask-direct-protected button');
  assert.ok(first.classList.contains('past'));
  assert.ok(page.document.activeElement === next.querySelector('.look-return-name'));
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

test('a group is no longer called by what a line in it was', async () => {
  await i18n.setLocale('en-US');
  const { row, refresh } = show({ away: { threads: [thread('now', 'running'), thread('cut', 'stopped')] } }), names = () => row.querySelectorAll('.look-return-group').map(one => one.getAttribute('aria-label')), t = i18n.t;
  const rail = (now, cut) => refresh([], [{ sessionId: 'now', state: now, word: 'rail.word.' + now }, { sessionId: 'cut', state: cut, word: 'rail.word.' + (cut || 'stopped') }]);
  rail('run', 'fail'); assert.deepEqual(names(), [t('rail.word.stopped'), t('mission.state.running')]);
  rail('done', 'fail'); assert.deepEqual(names(), [t('rail.word.stopped'), t('stewardShell.away.threads')]);
  rail('run', 'run'); assert.deepEqual(names(), [t('stewardShell.away.threads'), t('mission.state.running')]);
});

test('each line ends with how long it has been going on, or when it was over', async () => {
  await i18n.setLocale('en-US'); const { spanOf, clockOf } = await page.load('look-time.js');
  const now = Date.now(), { row, refresh } = show({ threads: [thread('now', 'running')] }), at = () => row.querySelector('.look-return-at').textContent;
  assert.equal(at(), '', 'nobody knows since when');
  refresh([], [{ sessionId: 'now', state: 'run', word: 'rail.word.run', since: now, began: now - 20000 }]); assert.equal(at(), '', 'the first minute would only tick');
  refresh([], [{ sessionId: 'now', state: 'run', word: 'rail.word.run', since: now, began: now - 5 * 60000 }]); assert.equal(at(), spanOf(5 * 60000, i18n.t), 'since it began, not since its last step');
  refresh([], [{ sessionId: 'now', state: 'done', word: 'rail.word.done', since: now, began: now - 5 * 60000 }]); assert.equal(at(), clockOf(now));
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

function stewardPage(context, size = 1440) {
  const doc = page.document, rect = page.rect, width = page.width;
  doc.body.replaceChildren(); page.fromIndex(); page.width = size;
  doc.documentElement.setAttribute('data-look', 'next'); page.lens('steward');
  const feed = doc.getElementById('stewardFeed'), above = page.add('div', 'stewardAbove', 'look-above');
  const row = page.add('div', '', 'steward-msg', feed);
  page.add('section', '', 'steward-away', row);
  context.after(() => { page.rect = rect; page.width = width; doc.documentElement.removeAttribute('data-look'); });
  return { doc, rect, feed, above, row };
}

test('a permission moved up by confirmation rejects a hurried press', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), { createPromptQueue } = await page.load('prompt-queue.js');
  const { row, doc } = stewardPage(context), decisions = [];
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let now = Date.now();
  context.mock.method(Date, 'now', () => now);
  const item = { id: 'b', sessionId: 'read', type: 'permission', payload: { toolName: 'Read', tier: 'read', input: { file_path: 'note.txt' } } };
  const seats = createAskSeats({ state: {}, drafts: new Map(), column: () => '', queue: () => queue, folder: () => '',
    describe: () => ({}), toolName: name => name, title: one => one.id, canAlways: () => false,
    decide(one, behavior) { decisions.push([one.id, behavior]); return ''; } });
  const queue = createPromptQueue({ seats, doc: () => doc, api: async () => ({ pending: [] }) });
  queue.offer(item);
  report.presentReturn(row, absence([{ ...proposal, requestedAt: new Date(now - 1000).toISOString() }, pending(item)]), () => {}, true);
  assert.equal(row.querySelector('.look-return-wait').dataset.id, proposal.interventionId);
  const allow = row.querySelector('.compact [data-answer="yes"]');
  allow.focus();
  now += 1000;
  report.refreshReturn(row, absence([pending(item)]), page.add('section'));
  assert.ok(allow.isConnected && row.querySelector('.look-return-wait').dataset.id === item.id);
  const press = () => { allow.onpointerdown(); allow.onclick({ currentTarget: allow, detail: 1 }); };
  now += 50; press();
  assert.deepEqual(decisions, []);
  now += 550; press();
  assert.deepEqual(decisions, [['b', 'allow']]);
});

test('an undeliverable visit row directs back to the thread and leaves the waiting count', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), { createPromptQueue } = await page.load('prompt-queue.js');
  const { row, doc } = stewardPage(context);
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const item = question('closed', []), pending = [{ ...item, deliverable: false }];
  const seats = createAskSeats({ state: {}, drafts: new Map(), column: () => '', queue: () => queue });
  const queue = createPromptQueue({ seats, doc: () => doc, api: async () => ({ pending }) });
  let opened;
  const visit = absence([{ sessionId: item.sessionId, interventionId: item.id, type: item.type }]);
  const { awayReport } = await page.load('steward-away.js');
  report.presentReturn(row, visit, id => { opened = id; }, true);
  const details = row.querySelector('.look-return-more');
  details.open = true;
  report.refreshReturn(row, visit, v => awayReport(v, { t: i18n.t, open() {}, previous: row }));
  details.querySelector('.steward-away-thread').focus();
  assert.deepEqual(seats.reported(), [item.id]);
  await queue.reconcile();
  assert.deepEqual(seats.reported(), []);
  assert.deepEqual(seats.viewing(), []);
  assert.equal(row.querySelector('.past .look-return-line').textContent, i18n.t('look.return.unavailable'));
  assert.doesNotMatch(row.querySelector('.look-return-title').textContent, /needs you|等你/);
  assert.ok(!details.textContent.includes(i18n.t('stewardShell.away.waiting')));
  assert.ok(details.open && doc.activeElement === details.querySelector('summary'));
  row.querySelector('.past .look-word').click();
  assert.equal(opened, item.sessionId);
});

test('model choices and pool and replan proposals stay in the report without a live handler', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), { createPromptQueue } = await page.load('prompt-queue.js');
  const { row, doc } = stewardPage(context);
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const decisions = [{ type: 'question', choose: 'model' }, { type: 'pool' }, { type: 'replan' }]
    .map(iv => ({ ...iv, id: iv.choose || iv.type, sessionId: iv.type, deliverable: false }));
  const seats = createAskSeats({ state: {}, drafts: new Map(), column: () => '', queue: () => queue });
  const queue = createPromptQueue({ seats, doc: () => doc, api: async () => ({ pending: decisions }) });
  const opened = [];
  report.presentReturn(row, { pending: decisions.map(pending) }, id => opened.push(id), true);
  await queue.reconcile();
  assert.deepEqual(seats.reported(), ['model', 'pool', 'replan']);
  assert.equal(queue.size(), 0);
  decisions[1].deliverable = true;
  await queue.reconcile();
  for (const button of row.querySelectorAll('.look-return-wait .look-word')) button.click();
  assert.deepEqual(opened, ['question', 'pool', 'replan']);
  assert.equal(row.querySelectorAll('.past').length, 0);
  queue.settle('model');
  decisions.splice(0, 2);
  await queue.reconcile();
  assert.deepEqual(seats.reported(), ['replan']);
  assert.equal(row.querySelectorAll('.look-return-wait.past').length, 2);
});

test('a long report suppresses duplicate notifications without marking offscreen requests as viewed', async context => {
  const { createAskSeats } = await page.load('ask-seats.js');
  const { doc, rect, feed, above, row } = stewardPage(context, 375);
  const items = ['a', 'b', 'c'].map(id => question(id, ['Yes', 'No']));
  items[2].sessionId = 'b';
  const state = { currentSession: { id: 'a' } };
  const seats = createAskSeats({ state, title: one => one.id, drafts: new Map(), column: () => '',
    queue: () => ({ redraw: () => seats.paint(items), isSettled: () => false }) });
  context.after(() => seats.paint([]));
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

test('only an urgent offscreen request knocks while a long report is visible', async context => {
  await i18n.setLocale('en-US');
  const { createAskSeats } = await page.load('ask-seats.js');
  const { rect, above, row } = stewardPage(context);
  let now = Date.now();
  context.mock.method(Date, 'now', () => now);
  const items = Array.from({ length: 7 }, (_, i) => ({ ...question('q' + i, ['A']), requestedAt: now - 10000 + i }));
  const permit = { id: 'permit', sessionId: 'p', type: 'permission', payload: { toolName: 'Read', input: { file_path: 'a' } },
    requestedAt: now, deadlineAt: now + 77000 };
  items.push(permit);
  const seats = createAskSeats({ state: {}, title: one => one.id, drafts: new Map(), column: () => '',
    describe: () => ({}), folder: () => '', canAlways: () => false, queue: () => ({ isSettled: () => false }) });
  const offscreen = new Set(items.slice(4).map(item => item.id));
  page.rect = node => offscreen.has(node.dataset?.id) ? { ...rect(node), top: 90, bottom: 110 } : rect(node);
  seats.paint(items);
  report.presentReturn(row, { pending: items.map(item => ({ ...pending(item), deadlineAt: item.deadlineAt })) }, () => {}, true);
  assert.ok(above.querySelector('.look-knock').classList.contains('is-empty'));
  now += 57000;
  seats.paint(items);
  assert.deepEqual(seats.viewing(), ['q0', 'q1', 'q2', 'q3']);
  assert.equal(row.querySelector('[data-id="permit"] .look-return-time').textContent, '20 s left');
  assert.equal(above.querySelector('.look-knock-name')?.textContent, 'permit');
  assert.equal(above.querySelector('.look-knock-left').textContent, '20 s left');
  permit.deadlineAt = 0;
  seats.paint(items);
  assert.equal(above.querySelector('.look-knock-left')?.textContent, '20 s left');
  offscreen.delete(permit.id);
  seats.paint(items);
  assert.ok(above.querySelector('.look-knock').classList.contains('is-empty'));
});

test('the viewing limit protects the thread beside him, the answer card and the focused report request first', async context => {
  const { createInteractionPromptsDomain } = await page.load('interaction-prompts.js');
  const { state } = await page.load('state.js');
  const { doc, row } = stewardPage(context, 1440);
  const html = doc.documentElement, ids = [...'abcdefghiyz'];
  html.setAttribute('data-beside', ''); state.currentSession = { id: 'z' };   // the workbench stands beside his talk
  context.after(() => { html.removeAttribute('data-beside'); state.currentSession = null; });
  state.sessions = ids.map(id => ({ id, title: id }));
  state.config = {};
  context.mock.method(globalThis, 'setTimeout', () => 0);
  context.mock.method(globalThis, 'setInterval', () => 0);
  const domain = createInteractionPromptsDomain();
  let viewing, sent;
  domain.bindPromptQueueEvents({ setViewingProvider(fn) { viewing = fn; }, on() {}, sync() { sent = viewing(); } });
  for (const id of ids.slice(0, -1)) domain.showAskUserModal(id, question(id, ['A', 'B']).payload.questions, id);
  domain.handlePermissionRequest({ requestId: 'z', toolName: 'Read', tier: 'read', input: { file_path: 'a' } }, 'z');
  const button = doc.getElementById('messages').querySelector('[data-answer="yes"]');
  button.focus();
  assert.deepEqual(viewing(), ['z']);
  report.presentReturn(row, {}, () => {}, true);
  assert.equal(doc.activeElement, button);
  assert.deepEqual(viewing(), [...'abcdefgz']);
  await domain.openPrompt('y');
  row.querySelector('[data-id="i"] .look-return-expand').click();
  const answer = row.querySelector('[data-id="i"] textarea');
  answer.focus();
  assert.deepEqual(viewing(), [...'abcdeiyz']);
  assert.deepEqual(sent, viewing(), 'focus alone updates the stream even if the visible rows did not change');
});

test('the second of two requests of a thread is pressed in the report: that one stands there when the thread comes beside him', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), { doc, row } = stewardPage(context), html = doc.documentElement;
  context.after(() => html.removeAttribute('data-beside'));
  const items = ['first', 'second'].map(id => ({ ...question(id, ['Yes', 'No']), sessionId: 'b' })), state = { currentSession: { id: 'a' } };
  const seats = createAskSeats({ state, title: one => one.id, drafts: new Map(), column: () => '', queue: () => ({ redraw: () => seats.paint(items), isSettled: () => false }) });
  context.after(() => seats.paint([])); seats.paint(items);
  let beside; report.presentReturn(row, { pending: items.map(pending) }, () => { html.setAttribute('data-beside', ''); seats.paint(items); beside = () => { state.currentSession = { id: 'b' }; page.fire(doc, 'ruyi:thread-shown'); seats.paint(items); }; }, true);
  const there = () => doc.querySelector('.look-asking .look-asked')?.dataset.id;
  row.querySelector('[data-id="second"] .look-return-name').click(); assert.equal(there(), undefined, 'the thread of before stands there until it is read');
  beside(); assert.equal(there(), 'second');
  page.lens('classic'); seats.paint(items); assert.equal(there(), 'second', 'the same one in the workbench');
  state.currentSession = { id: 'a' }; seats.paint(items); state.currentSession = { id: 'b' }; seats.paint(items); assert.equal(there(), 'first', 'opened anew it begins with the first');
  // Pressed, and another thread before it has come: that wish is over.
  page.lens('steward'); state.currentSession = { id: 'a' }; seats.paint(items); report.presentReturn(row, { pending: items.map(pending) }, () => {}, true); row.querySelector('[data-id="second"] .look-return-name').click();
  const say = id => doc.dispatchEvent(new CustomEvent('ruyi:thread-opening', { detail: { id } })); say('b'); say('c'); state.currentSession = { id: 'c' }; seats.paint(items); beside(); assert.equal(there(), 'first');
});

test('a request of the report stands once: while its thread is beside him it is answered there, and afterwards in its line again', async context => {
  const { createAskSeats } = await page.load('ask-seats.js'), { doc, row } = stewardPage(context), html = doc.documentElement;
  context.after(() => html.removeAttribute('data-beside'));
  const items = ['one', 'two'].map(id => ({ ...question(id, ['Yes', 'No']), sessionId: 's' + id })), state = { currentSession: { id: 'sone' } };
  const seats = createAskSeats({ state, title: one => one.id, drafts: new Map(), column: () => '', queue: () => ({ redraw: () => seats.paint(items), isSettled: () => false }) });
  context.after(() => seats.paint([])); seats.paint(items); report.presentReturn(row, { pending: items.map(pending) }, () => {}, true);
  const stand = () => [...doc.querySelectorAll('.look-asked')].map(one => one.dataset.id + (one.closest('.look-asking') ? ' there' : '')).sort(), line = row.querySelector('[data-id="one"]');
  assert.deepEqual(stand(), ['one', 'two']); line.querySelector('.look-choice').focus();
  html.setAttribute('data-beside', ''); seats.paint(items); assert.deepEqual(stand(), ['one there', 'two']);
  assert.deepEqual([line.querySelector('.look-return-name') === doc.activeElement, line.querySelector('.look-word').hidden, line.classList.contains('compact')], [true, true, false]);
  html.removeAttribute('data-beside'); seats.paint(items); assert.deepEqual(stand(), ['one', 'two']);
});
