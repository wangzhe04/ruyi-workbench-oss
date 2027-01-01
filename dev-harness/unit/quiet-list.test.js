'use strict';
// 4.0: the list on the left as it is drawn (public/js/rail-rows.js createQuietRail), in the page of the tests.
//   1 the four numbers on top count what the lines below say; pressed, one shows its threads alone, wherever they lie
//   2 what waits or has failed has a second line: what it asks, why it failed; what runs or stands in line has one
//   3 a task is one line that opens; each thread stands in one place, and while the hand is in the list none moves
//   4 what was used today
// Where a line stands: rail-order.test.js. The mouse, the keys, several at once: rail-now.browser.e2e.js.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, PUBLIC } = require('../lib/page-dom');
const zh = require(PUBLIC + '/locales/zh-CN.json'), page = openPage({ api: () => ({ ok: true }) }), doc = page.document;
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? '')), ago = minutes => new Date(Date.now() - minutes * 60000).toISOString(), DAY = 1440;
const el = (tag, name = '', text = '') => { const node = doc.createElement(tag); node.className = name; node.textContent = text; return node; };
beforeEach(() => { doc.body.replaceChildren(); doc.documentElement.setAttribute('data-look', 'next'); for (const id of ['railCounts', 'railUsedToday', 'railLive', 'railLiveCount', 'railStopAllBtn', 'railList']) { const node = el('div'); node.id = id; doc.body.append(node); } });

// As steward-board.js does it: what stands right stays where it is, and keeps the focus.
const reconcile = (parent, nodes) => { for (const one of [...parent.children]) if (!nodes.includes(one)) parent.removeChild(one); nodes.forEach((node, at) => { if (parent.children[at] !== node) parent.insertBefore(node, parent.children[at] || null); }); };

async function list(rows, { used, open = [], selected = '', calls = {}, older = null, loadOlder = () => {}, by = 'time' } = {}) {
  const { createQuietRail } = await page.load('rail-rows.js'), written = [], host = doc.getElementById('railList');
  const made = new Map(), line = group => { if (made.has(group.key)) return [group.key, { nodes: [made.get(group.key)] }]; const li = el('li', 'steward-board-thread'), head = el('div', 'steward-board-thread-head'); li.dataset.sessionId = group.key; head.append(el('button', 'steward-board-thread-title', group.rows[0].title || group.key), el('button', 'steward-board-more')); li.append(head); made.set(group.key, li); return [group.key, { nodes: [li] }]; };
  const tasks = () => [...Map.groupBy(rows, row => row.missionId || row.sessionId)].map(([missionId, rows]) => ({ missionId, title: 'Task ' + missionId, rows, updatedAt: rows.map(row => row.updatedAt).sort().at(-1) }));
  const draw = () => { rail.paint(host, tasks(), selected, rows); rail.foot(rows); };
  const rail = createQuietRail({ el, t, byId: id => doc.getElementById(id), line, reconcile, stateOf: row => row.state, agoOf: () => '', activity: row => row.does, trouble: row => row.why, used, keep: { read: () => ({ by, where: false, open }), write: all => written.push(all.open) }, repaint: () => draw(), calls, older, loadOlder });
  draw();
  const lines = () => [...host.querySelectorAll('li[data-session-id]')].map(li => [li.dataset.sessionId, li.querySelector('.rail-word').textContent, li.querySelector('.rail-more')?.textContent || '']), names = (from = '') => [...host.querySelectorAll(`${from} li`)].map(li => li.dataset.sessionId || li.dataset.missionId).join(' ');
  return { rail, host, rows, go(id) { selected = id; draw(); }, draw, lines, names, written, numbers: () => [...doc.getElementById('railCounts').children].map(one => one.textContent).join(' '), press: kind => doc.querySelector(`.look-count[data-kind="${kind}"]`).click(), pressed: () => [...doc.querySelectorAll('.look-count[aria-pressed="true"]')].map(one => one.dataset.kind).join() };
}
const failed = (sessionId, minutes, more = {}) => ({ sessionId, state: 'stopped', turnSeq: 2, seenTurnSeq: 1, lastTurn: { seq: 2, ok: false }, updatedAt: ago(minutes), ...more });

test('the numbers and the lines say the same: what runs and since when, what is asked, why it failed; what is done has only its time', async () => {
  const one = await list([{ sessionId: 'run', state: 'running', since: ago(4.5), does: 'Reads three tables', updatedAt: ago(1) }, { sessionId: 'just', state: 'running', since: ago(0.2), does: '', updatedAt: ago(1) }, { sessionId: 'far', state: 'running', since: ago(9), mission: { done: 3, milestonesTotal: 12 }, updatedAt: ago(1) },
    { sessionId: 'wait', state: 'needs_you', since: ago(12), does: 'Which\n one?', updatedAt: ago(12) }, { sessionId: 'queue', state: 'running', queued: true, does: 'After "run"', updatedAt: ago(2) }, failed('bad', 125, { why: 'No answer' }), { sessionId: 'done', state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(3) }, { sessionId: 'half', state: 'stopped', turnSeq: 1, seenTurnSeq: 1, lastTurn: { seq: 1, ok: false, aborted: true }, updatedAt: ago(4) }]);
  assert.equal(one.numbers(), '运行3 等你1 排队1 失败1'); assert.equal(one.names('[data-group="now"]'), 'wait bad just run far queue');
  const said = Object.fromEntries(one.lines().map(([id, ...rest]) => [id, rest]));
  assert.deepEqual([said.run, said.just, said.far, said.wait, said.queue, said.bad], [['4 分', ''], ['运行', ''], ['3/12', ''], ['等你 12 分', 'Which one?'], ['排队', ''], ['失败', 'No answer']]);
  assert.match(said.half[0], /^停下了 \d{1,2}(:|\/)\d{1,2}$/, 'the person stopped it: it is not finished'); assert.match(said.done[0], /^\d{1,2}(:|\/)\d{1,2}$/); assert.equal(said.done[1], '');
  const title = id => one.host.querySelector(`[data-session-id="${id}"] .steward-board-thread-title`);
  assert.equal(title('run').getAttribute('aria-label'), 'run，运行 4 分', 'who cannot see it is told'); assert.equal(title('bad').getAttribute('aria-label'), 'bad，失败 2 小时，No answer'); assert.match(title('run').title, /Reads three tables/, 'what it does is at the pointer');
});

test('a number that is pressed shows its threads alone; pressed again: all of them', async () => {
  const quiet = Array.from({ length: 9 }, (_, at) => ({ sessionId: 'q' + at, state: 'done', seenTurnSeq: 1, turnSeq: 1, updatedAt: ago(at + 10) }));
  const one = await list([...quiet, { sessionId: 'w', state: 'needs_you', updatedAt: ago(5) }, failed('f1', 30), failed('seen', 3, { seenTurnSeq: 2 }), failed('new', 40 * DAY, { seenTurnSeq: 1, missionId: 'm' }), { sessionId: 'n', state: 'done', turnSeq: 1, seenTurnSeq: 1, missionId: 'm', updatedAt: ago(40 * DAY) }]);
  assert.equal(one.numbers(), '运行0 等你1 排队0 失败2', 'a failure somebody has looked at is an old story');
  assert.match(Object.fromEntries(one.lines()).seen, /^失败 \d/, 'it stands at its day and still says so');
  one.press('fail'); assert.equal(one.pressed(), 'fail'); assert.deepEqual(one.names().split(' ').sort(), ['f1', 'new']);
  one.press('wait'); assert.equal(one.names(), 'w'); one.press('run'); assert.equal(one.names(), ''); assert.equal(one.host.textContent, '现在没有「运行」的任务。');
  one.press('run'); assert.equal(one.pressed(), ''); assert.ok(one.names().includes('q0'));
  one.press('wait'); one.rail.showAll(); one.draw(); assert.equal(one.pressed(), ''); assert.ok(one.names().includes('q0'), 'who looks for something looks in all of them');
});

test('a number is pressed and one opens a thread: one of those shown stays while one is in it, any other ends the choice', async () => {
  const one = await list([{ sessionId: 'w', state: 'needs_you', updatedAt: ago(5) }, { sessionId: 'w2', state: 'needs_you', updatedAt: ago(6) }, { sessionId: 'd', state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(9), missionId: 'm' }, { sessionId: 'd2', state: 'needs_you', updatedAt: ago(9), missionId: 'm' }], { selected: 'd' }), names = () => one.lines().map(([id]) => id).sort().join(' ');
  one.press('wait'); assert.equal(names(), 'd2 w w2', 'what is pressed counts, not where one was'); assert.equal(one.host.querySelector('.rail-job'), null, 'the threads alone, without their tasks');
  one.go('w'); one.rows[0].state = 'done'; one.draw(); assert.equal(names(), 'd2 w w2', 'answered, and still there'); one.go('w2'); assert.equal(names(), 'd2 w2');
  one.go('d'); assert.equal(one.pressed(), ''); assert.equal(names(), 'd d2 w w2'); one.press('wait'); one.go('made just now'); assert.equal(one.pressed(), '', 'a new task is not in the list yet');
  one.press('wait'); one.rail.again(); one.draw(); assert.equal(one.pressed(), '', 'another look');
});

test('a task is one line: how many open beneath it, and the worst that one of its threads is at; that one stands on top, and only there', async () => {
  const inside = (sessionId, more) => ({ sessionId, missionId: 'm', state: 'done', turnSeq: 1, seenTurnSeq: 1, createdAt: ago(60), updatedAt: ago(20), ...more });
  const one = await list([inside('a'), inside('b'), inside('runs', { state: 'running' }), { ...failed('bad', 9), missionId: 'm' }, inside('news', { seenTurnSeq: 0 })]), fold = () => one.host.querySelector('.rail-job-fold');
  assert.equal(fold().getAttribute('aria-expanded'), 'false'); assert.equal(one.names('[data-group="now"]'), 'bad runs news', 'what is finished and not seen stands on top, too'); assert.equal(one.names('[data-group="d:0"]'), 'm');
  assert.equal(fold().textContent, 'Task m2失败'); assert.equal(fold().getAttribute('aria-label'), 'Task m，2 条线程，失败');
  fold().click(); assert.equal(one.names('[data-group="d:0"]'), 'm a b'); assert.deepEqual(one.written, [['m']]); fold().click(); assert.equal(one.names('[data-group="d:0"]'), 'm'); assert.deepEqual(one.written.at(-1), []);
  one.go('a'); assert.equal(one.names('[data-group="d:0"]'), 'm a b', 'one of its threads is opened: the task is open'); fold().click(); assert.equal(one.names('[data-group="d:0"]'), 'm a', 'folded again, the thread one is in is still there');
  one.go('b'); fold().click(); for (const row of one.rows) Object.assign(row, { state: 'done', seenTurnSeq: 1, turnSeq: 1, lastTurn: null }); one.draw(); assert.equal(one.names('[data-group="now"]'), ''); assert.match(fold().textContent, /^Task m5\d/, 'nothing goes on any more: when it was used last');
});

test('the hand is in the list: words change, nothing moves, nobody leaves; when it is gone, each goes to its place', async () => {
  const quiet = (sessionId, minutes) => ({ sessionId, state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(minutes) }), one = await list([{ sessionId: 'w', state: 'needs_you', does: 'Which?', updatedAt: ago(5) }, quiet('a', 10), quiet('b', 20)]), [w, a, b] = one.rows, title = one.host.querySelector('.steward-board-thread-title');
  title.focus(); title.dispatchEvent(new (globalThis.Event)('keydown', { bubbles: true })); const before = [...one.host.querySelectorAll('li')];
  w.state = 'done'; w.turnSeq = w.seenTurnSeq = 1; b.state = 'needs_you'; one.draw();
  assert.equal(one.names(), 'w a b'); assert.deepEqual([...one.host.querySelectorAll('li')].map((li, at) => li === before[at]), [true, true, true], 'the same lines'); assert.equal(one.numbers(), '运行0 等你1 排队0 失败0', 'the numbers are right');
  assert.equal(before[2].querySelector('.rail-word').textContent, '等你'); assert.ok(before[0].querySelector('.rail-more'), 'its second line stays as long as it stands there');
  one.rows.splice(1, 1); one.rows.push(quiet('new', 1)); one.draw(); assert.equal(one.names(), 'w a b', 'another window has deleted one, and there is a new one'); assert.ok(before[1].classList.contains('is-gone')); void a;
  title.blur(); one.host.dispatchEvent(new (globalThis.Event)('focusout')); await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(one.names(), 'b new w'); assert.equal(one.host.querySelector('[data-session-id="w"] .rail-more'), null);
});

test('the hand is in the list: a thread that begins to wait is there at once, also one in a folded task and a new one', async () => {
  const quiet = (sessionId, minutes, more) => ({ sessionId, state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(minutes), ...more }), one = await list([{ sessionId: 'r', state: 'running', updatedAt: ago(2) }, quiet('a', 10), quiet('b', 20, { missionId: 'm' }), quiet('c', 21, { missionId: 'm' })]), title = one.host.querySelector('.steward-board-thread-title');
  title.focus(); title.dispatchEvent(new (globalThis.Event)('keydown', { bubbles: true })); assert.equal(one.names(), 'r a m');
  Object.assign(one.rows[2], { state: 'needs_you', does: 'Which one?' }); one.draw(); assert.equal(one.names(), 'r b a m'); assert.equal(one.host.querySelector('[data-session-id="b"] .rail-more').textContent, 'Which one?'); assert.equal(one.host.querySelector('.rail-job-number').textContent, '1');
  one.rows.push({ sessionId: 'n', state: 'needs_you', updatedAt: ago(0) }, quiet('o', 0)); one.draw(); assert.equal(one.names(), 'r b n a m', 'another new one waits for the hand to go'); one.rows[3].state = 'needs_you'; one.draw(); assert.equal(one.names(), 'r b n c a m'); assert.equal(one.numbers(), '运行1 等你3 排队0 失败0');
  title.blur(); one.host.dispatchEvent(new (globalThis.Event)('focusout')); await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(one.names(), 'n b c r o a');
});

test('a crew that stands still until the person has looked at a result waits for him', async () => {
  const one = await list([{ sessionId: 'k', state: 'running', turnSeq: 1, updatedAt: ago(4), lastRun: { review: true, paused: true } }]); assert.deepEqual(one.lines(), [['k', '等你', '班组停下了，等你看一个结果']]); assert.equal(one.numbers(), '运行0 等你1 排队0 失败0');
});

test('while one searches, what is done with a line goes by what the page heard last of it', async () => {
  const calls = { asked: [], sure: async () => true, unsent: () => false, remove: async threads => { calls.asked.push(threads); return { gone: threads.map(one => one.id), stays: [] }; } }, one = await list([{ sessionId: 'a', state: 'running', turnSeq: 4, updatedAt: ago(1) }], { calls }), side = el('div', 'look-rail'); doc.body.append(side); side.append(one.host);
  one.rail.foot([{ sessionId: 'a', state: 'done', turnSeq: 5, updatedAt: ago(0) }]); one.rail.does('pick', 'a'); side.querySelector('[data-pick="delete"]').click(); await later(); assert.deepEqual(calls.asked, [[{ id: 'a', turnSeq: 5 }]]);
});

test('a line at work changes in place', async () => {
  const one = await list([{ sessionId: 'a', state: 'running', since: ago(2), mission: { done: 1, milestonesTotal: 4 }, updatedAt: ago(1) }]), li = one.host.querySelector('li'), row = one.rows[0];
  one.rail.live(li, { ...row, mission: { done: 2, milestonesTotal: 4 } }); assert.equal(li.querySelector('.rail-word').textContent, '2/4'); assert.ok(li.classList.contains('is-live'));
  row.state = 'done'; row.turnSeq = row.seenTurnSeq = 1; one.draw(); assert.ok(!one.host.querySelector('li').classList.contains('is-live')); assert.equal(one.numbers(), '运行0 等你0 排队0 失败0');
});

test('used today: asked for once while nothing ends; the words alone until there is a number', async () => {
  let asked = 0, give; const answer = new Promise(resolve => { give = resolve; }), one = await list([{ sessionId: 'a', state: 'done', turnSeq: 1, updatedAt: ago(3) }], { used: () => { asked += 1; return answer; } }), says = () => doc.getElementById('railUsedToday').textContent;
  assert.equal(says(), '今日用量'); give(1234567); await answer; await null; await null; assert.match(says(), /^今日用量 1\.2/); one.draw(); one.draw(); assert.equal(asked, 1);
  const none = await list([{ sessionId: 'b', state: 'done', turnSeq: 1, updatedAt: ago(3) }], { used: () => Promise.reject(new Error('away')) }); await null; await null; assert.equal(says(), '今日用量'); void none;
});

const quiet = (sessionId, minutes, more = {}) => ({ sessionId, state: 'done', turnSeq: 1, seenTurnSeq: 1, updatedAt: ago(minutes), ...more }), later = () => new Promise(resolve => setTimeout(resolve, 5));
test('what was put away: the way back is there while it is read, when that failed and when there is none; the number is the one of the service', async () => {
  let answer = () => { throw new Error('no answer'); }; const asked = [], one = await list([], { calls: { archived: async more => { asked.push(more); return answer(); } } }), back = () => one.host.querySelector('[data-group="away"] .rail-day button'), { away } = one.rail;
  assert.equal(one.rail.holds(), false); away.told(1, 'm1'); away.show(true); assert.equal(one.rail.holds(), true, 'the page has no thread of its own, and this is drawn all the same'); assert.ok(back()); assert.match(one.host.textContent, /已归档1.*正在读取/);
  await later(); assert.ok(back()); assert.match(one.host.textContent, /没有读到/); answer = () => ({ missions: [quiet('x', 9)], archived: 700, older: 699, archivedMark: 'm1' }); const again = one.host.querySelector('.steward-board-empty button'); again.click(); await later();
  assert.equal(one.names('[data-group="away"]'), 'x'); assert.match(one.host.querySelector('[data-group="away"]').textContent, /已归档700/); assert.doesNotMatch(one.host.textContent, /没有读到/); assert.equal(one.host.querySelector('.rail-older').textContent, '更早的 699 条');
  one.host.querySelector('.rail-older').click(); await later(); assert.deepEqual(asked, [0, 0, 500]); back().click(); assert.equal(away.rows(), null); assert.equal(one.host.querySelector('[data-group="away"]'), null);
});

test('no thread of this page is left and there are older ones: the line that fetches them is there', async () => {
  const { createOlder } = await page.load('rail-rows.js'), older = createOlder(); let loads = 0; older.told(5000); const one = await list([], { older, loadOlder: () => { loads += 1; } }), line = () => one.host.querySelector('.rail-older'); assert.equal(one.rail.holds(), true); one.draw();
  assert.equal(line().textContent, '更早的 5000 条'); line().click(); assert.deepEqual([loads, older.asked()], [1, 60]);
  // The service gives two thousand in one answer. Then the line does not promise any more, and says how one gets to the others.
  for (let n = 0; n < 60; n += 1) { older.told(5000 - older.asked()); older.more(); } older.told(3000); assert.equal(older.asked(), 2000); one.draw(); assert.equal(line(), null); assert.match(one.host.querySelector('.rail-full').textContent, /还有更早的 3000 条，可以搜索找到/);
});

test('the hand is on the last line: what was asked for comes once, and the order of the others stays', async () => {
  const { createOlder } = await page.load('rail-rows.js'), older = createOlder(); older.told(3); const one = await list([quiet('a', 10), quiet('b', 20)], { older }), line = () => one.host.querySelector('.rail-older'); one.draw(); const Event = globalThis.Event;
  line().focus(); line().dispatchEvent(new Event('keydown', { bubbles: true })); line().click(); assert.equal(one.names(), 'a b');
  one.rows[1].updatedAt = ago(0); one.rows.push(quiet('old1', 40 * DAY, { older: true }), quiet('old2', 41 * DAY, { older: true }), quiet('new', 0)); older.told(1, 60); one.draw(); assert.equal(one.names(), 'a b old1 old2', 'the new one waits, and b stays where it was');
  one.rows.push(quiet('old3', 42 * DAY, { older: true })); one.draw(); assert.equal(one.names(), 'a b old1 old2', 'not asked for: it waits, too');
});

test('a line that search found by what it is about says so aloud, also after it was drawn as a line of this list', async () => {
  const one = await list([quiet('a', 10)]), li = one.host.querySelector('li'), says = () => li.querySelector('.steward-board-thread-title').getAttribute('aria-label'); one.rail.dress(li, one.rows[0], '', true); assert.match(says(), /^可能相关：a，/); one.rail.live(li, { ...one.rows[0], state: 'needs_you' }); assert.match(says(), /^可能相关：a，等你/); one.rail.dress(li, one.rows[0], ''); assert.match(says(), /^a，/);
});

test('the hand is in the list while what was put away is read, or is empty: the way back stays', async () => {
  let give; const one = await list([quiet('a', 10)], { calls: { archived: () => new Promise(resolve => { give = resolve; }) } }), back = () => one.host.querySelector('[data-group="away"] .rail-day button'), { away } = one.rail; away.told(1, 'm'); away.show(true);
  one.host.dispatchEvent(Object.assign(new globalThis.Event('pointerdown'), { pointerType: 'touch' })); one.draw(); assert.ok(back(), 'while it is read'); await later(); give({ missions: [], archived: 0, older: 0, archivedMark: 'n' }); await later(); one.draw(); assert.ok(back() || one.names() === 'a', 'there is none');
});

test('a line that only the search has says at once that it is chosen', async () => {
  const one = await list([quiet('a', 10)]), old = quiet('old', 50 * DAY), li = el('li', 'steward-board-thread'), head = el('div', 'steward-board-thread-head'); li.dataset.sessionId = 'old'; head.append(el('button', 'steward-board-thread-title', 'old'), el('button', 'steward-board-more')); li.append(head); one.host.append(li);
  one.rail.dress(li, old, '', false); const says = () => li.querySelector('.steward-board-thread-title').getAttribute('aria-label'); assert.doesNotMatch(says(), /已选/); one.rail.does('pick', 'old'); assert.match(says(), /已选/);
});

// Two thousand threads in a thousand folders: each folder is read a few times, not once for every other one.
test('the work grows with the number of threads, not with the folders times the threads', async () => {
  const { place } = await page.load('rail-order.js'); let reads = 0;
  const facts = n => Array.from({ length: n }, (_, at) => ({ id: 't' + at, task: '', title: '', name: 'n' + at, at: Date.now() - at * 60000, since: 0, born: '', kind: '', pinned: false, folder: { toString() { reads += 1; return 'D:/f' + (at % (n / 2)); } } }));
  const work = n => { reads = 0; const plan = place(facts(n), { by: 'folder', limit: n }); assert.equal(plan.parts.filter(part => part.kind === 'folder').length, n / 2); return reads; }; const small = work(200), large = work(2000); assert.ok(large < small * 15, `${small} → ${large}`);
});
