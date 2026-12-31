'use strict';
// 4.0: the list on the left as it is drawn (public/js/rail-rows.js createQuietRail), in the page of the tests.
//   1 the four numbers on top count what the lines below say; pressed, one shows its threads alone, wherever they lie
//   2 a line at work, waiting or failed has a second one: what it does, what it asks, why it failed; and how long already
//   3 a task folds up and still shows who waits, what has just failed and where one is
//   4 what was used today
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, PUBLIC } = require('../lib/page-dom');
const zh = require(PUBLIC + '/locales/zh-CN.json'), page = openPage({ api: () => ({ ok: true }) }), doc = page.document;
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? '')), ago = minutes => new Date(Date.now() - minutes * 60000).toISOString(), DAY = 1440;
const el = (tag, name = '', text = '') => { const node = doc.createElement(tag); node.className = name; node.textContent = text; return node; };
beforeEach(() => { doc.body.replaceChildren(); doc.documentElement.setAttribute('data-look', 'next'); for (const id of ['railCounts', 'railUsedToday', 'railLive', 'railLiveCount', 'railStopAllBtn', 'host']) { const node = el('div'); node.id = id; doc.body.append(node); } });

async function list(rows, { used, kept = [], selected = '' } = {}) {
  const { createQuietRail } = await page.load('rail-rows.js'), written = [], host = doc.getElementById('host');
  const line = group => { const li = el('li', 'steward-board-thread'), head = el('div', 'steward-board-thread-head'); li.dataset.id = group.key; head.append(el('button', 'steward-board-thread-title', group.rows[0].title || group.key), el('button', 'steward-board-more')); li.append(head); return [group.key, { nodes: [li] }]; };
  const tasks = () => [...Map.groupBy(rows, row => row.missionId || row.sessionId)].map(([missionId, rows]) => ({ missionId, title: 'Task ' + missionId, rows, updatedAt: rows.map(row => row.updatedAt).sort().at(-1) }));
  const draw = () => { rail.paint(host, tasks(), selected, rows); rail.foot(rows); };
  const rail = createQuietRail({ el, t, byId: id => doc.getElementById(id), line, reconcile: (parent, nodes) => parent.replaceChildren(...nodes), stateOf: row => row.state, agoOf: () => '', activity: row => row.does, trouble: row => row.why, used, keep: { read: () => kept, write: all => written.push(all) }, repaint: () => draw() });
  draw();
  const lines = () => [...host.querySelectorAll('li')].map(li => [li.dataset.id, li.querySelector('.rail-word').textContent, li.querySelector('.rail-more')?.textContent || '']), names = () => lines().map(([id]) => id).join(' ');
  return { rail, host, rows, go(id) { selected = id; draw(); }, draw, lines, names, written, numbers: () => [...doc.getElementById('railCounts').children].map(one => one.textContent).join(' '), press: kind => doc.querySelector(`.look-count[data-kind="${kind}"]`).click(), pressed: () => [...doc.querySelectorAll('.look-count[aria-pressed="true"]')].map(one => one.dataset.kind).join() };
}
const failed = (sessionId, minutes, more = {}) => ({ sessionId, state: 'stopped', turnSeq: 2, lastTurn: { seq: 2, ok: false }, updatedAt: ago(minutes), ...more });

test('the numbers and the lines say the same: what runs and since when, what is asked, why it failed; what is done has only its time', async () => {
  const one = await list([{ sessionId: 'run', state: 'running', since: ago(4.5), does: 'Reads three tables', updatedAt: ago(1) }, { sessionId: 'just', state: 'running', since: ago(0.2), does: '', updatedAt: ago(1) }, { sessionId: 'wait', state: 'needs_you', since: ago(12), does: 'Which\n one?', updatedAt: ago(12) },
    { sessionId: 'queue', state: 'running', queued: true, does: 'After "run"', updatedAt: ago(2) }, failed('bad', 125, { why: 'No answer' }), { sessionId: 'done', state: 'done', updatedAt: ago(3) }]);
  assert.equal(one.numbers(), '运行2 等你1 排队1 失败1');
  const said = Object.fromEntries(one.lines().map(([id, ...rest]) => [id, rest])), clock = new Date(Date.now() - 3 * 60000);
  assert.deepEqual([said.run, said.just, said.wait, said.queue, said.bad], [['运行 4 分', 'Reads three tables'], ['运行', ''], ['等你 12 分', 'Which one?'], ['排队', 'After "run"'], ['失败 2 小时', 'No answer']]);
  assert.match(said.done[0], /^\d{1,2}(:|\/)\d{1,2}$/, String(clock)); assert.equal(said.done[1], '');
  assert.match(one.host.querySelector('[data-id="run"] .steward-board-thread-title').getAttribute('aria-label'), /运行 4 分/, 'who cannot see it is told');
});

test('a number that is pressed shows its threads alone, also those under "earlier" and in a folded task; pressed again: all of them', async () => {
  const quiet = Array.from({ length: 9 }, (_, at) => ({ sessionId: 'q' + at, state: 'done', seenTurnSeq: 1, turnSeq: 1, updatedAt: ago(at + 10) }));
  const one = await list([...quiet, { sessionId: 'w', state: 'needs_you', updatedAt: ago(5) }, failed('f1', 30), failed('seen', 3 * DAY, { seenTurnSeq: 2 }), failed('new', 40 * DAY, { seenTurnSeq: 1, missionId: 'm' }), { sessionId: 'n', state: 'done', turnSeq: 1, seenTurnSeq: 1, missionId: 'm', updatedAt: ago(40 * DAY) }], { kept: ['m'] });
  assert.equal(one.numbers(), '运行0 等你1 排队0 失败2', 'a failure that was seen and is older than a day is an old story');
  assert.ok(!one.names().includes('new'));
  one.press('fail'); assert.equal(one.pressed(), 'fail'); assert.deepEqual(one.names().split(' ').sort(), ['f1', 'new']);
  one.press('wait'); assert.equal(one.names(), 'w'); one.press('run'); assert.equal(one.names(), ''); assert.equal(one.host.textContent, '现在没有「运行」的任务。');
  one.press('run'); assert.equal(one.pressed(), ''); assert.ok(one.names().includes('q0'));
  one.press('wait'); one.rail.showAll(); one.draw(); assert.equal(one.pressed(), ''); assert.ok(one.names().includes('q0'), 'who looks for something looks in all of them');
});

test('a number is pressed and one opens a thread: one of those shown stays while one is in it, any other ends the choice', async () => {
  const one = await list([{ sessionId: 'w', state: 'needs_you', updatedAt: ago(5) }, { sessionId: 'w2', state: 'needs_you', updatedAt: ago(6) }, { sessionId: 'd', state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(9), missionId: 'm' }, { sessionId: 'd2', state: 'needs_you', updatedAt: ago(9), missionId: 'm' }], { selected: 'd' }), names = () => one.names().split(' ').sort().join(' ');
  one.press('wait'); assert.equal(names(), 'd2 w w2', 'what is pressed counts, not where one was'); const fold = one.host.querySelector('.rail-job-fold');
  assert.equal(fold.disabled, true); assert.equal(fold.getAttribute('aria-expanded'), 'true'); assert.equal(fold.textContent, 'Task m1');
  one.go('w'); one.rows[0].state = 'done'; one.draw(); assert.equal(names(), 'd2 w w2', 'answered, and still there'); one.go('w2'); assert.equal(names(), 'd2 w2');
  one.go('d'); assert.equal(one.pressed(), ''); assert.equal(names(), 'd d2 w w2'); one.press('wait'); one.go('made just now'); assert.equal(one.pressed(), '', 'a new task is not in the list yet');
  one.press('wait'); one.rail.again(); one.draw(); assert.equal(one.pressed(), '', 'another look');
});

test('a folded task still shows who waits, what has just failed, what nobody has seen and the thread one is in; it stays folded', async () => {
  const inside = (sessionId, more) => ({ sessionId, missionId: 'm', state: 'done', turnSeq: 1, seenTurnSeq: 1, createdAt: ago(60), updatedAt: ago(20), ...more });
  const one = await list([inside('a'), inside('here'), inside('asks', { state: 'needs_you' }), inside('runs', { state: 'running', does: 'x' }), inside('news', { seenTurnSeq: 0 }), { ...failed('bad', 9), missionId: 'm' }], { selected: 'here' }), fold = () => one.host.querySelector('.rail-job-fold');
  assert.equal(fold().getAttribute('aria-expanded'), 'true'); assert.equal(one.names().split(' ').length, 6); assert.equal(fold().textContent, 'Task m6'); assert.match(fold().getAttribute('aria-label'), /Task m\W+6/);
  fold().click(); assert.equal(fold().getAttribute('aria-expanded'), 'false'); assert.deepEqual(one.names().split(' ').sort(), ['asks', 'bad', 'here', 'news']); assert.deepEqual(one.written, [['m']]);
  fold().click(); assert.equal(one.names().split(' ').length, 6); assert.deepEqual(one.written.at(-1), []);
});

test('a line at work changes in place; when it is at rest the second line goes', async () => {
  const one = await list([{ sessionId: 'a', state: 'running', since: ago(2), does: 'one', updatedAt: ago(1) }]), li = one.host.querySelector('li'), row = one.rows[0];
  one.rail.live(li, { ...row, does: 'two' }); assert.equal(li.querySelector('.rail-more').textContent, 'two'); assert.equal(li.querySelectorAll('.rail-more').length, 1); assert.ok(li.classList.contains('is-live'));
  row.state = 'done'; one.draw(); assert.equal(one.host.querySelector('.rail-more'), null); assert.ok(!one.host.querySelector('li').classList.contains('is-live')); assert.equal(one.numbers(), '运行0 等你0 排队0 失败0');
});

test('used today: asked for once while nothing ends; the words alone until there is a number', async () => {
  let asked = 0, give; const answer = new Promise(resolve => { give = resolve; }), one = await list([{ sessionId: 'a', state: 'done', turnSeq: 1, updatedAt: ago(3) }], { used: () => { asked += 1; return answer; } }), says = () => doc.getElementById('railUsedToday').textContent;
  assert.equal(says(), '今日用量'); give(1234567); await answer; await null; await null; assert.match(says(), /^今日用量 1\.2/); one.draw(); one.draw(); assert.equal(asked, 1);
  const none = await list([{ sessionId: 'b', state: 'done', turnSeq: 1, updatedAt: ago(3) }], { used: () => Promise.reject(new Error('away')) }); await null; await null; assert.equal(says(), '今日用量'); void none;
});
