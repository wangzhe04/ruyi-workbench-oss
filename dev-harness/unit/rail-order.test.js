'use strict';
// 4.0: the order of the list on the left (public/js/rail-order.js), without a page.
//   1 by time: now, what is pinned, today, yesterday, this week, earlier; a task is one line
//   2 each thread stands in one place, whatever the threads are
//   3 what somebody has under his hand does not move; what he asks for comes to the end
//   4 by folder; folders of the same name; who says his folder
const { test } = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/rail-order.js')));
const NOW = new Date(2026, 11, 31, 22, 40).getTime(), MIN = 60000, DAY = 1440;
const fact = (id, minutes, more = {}) => ({ id, name: id, task: '', title: '', folder: 'D:\\work\\a', at: NOW - minutes * MIN, since: NOW - minutes * MIN, born: String(1000 - minutes).padStart(8, '0'), kind: '', pinned: false, ...more });
const show = plan => plan.parts.map(part => `${part.key}: ${part.entries.map(entry => (entry.ids ? `${entry.title}[${entry.ids.join(' ')}]` : entry.id)).join(' ')}`.trim());

test('by time: what waits, failed, runs and stands in line on top; then by day, newest first', async () => {
  const { place } = await load();
  const facts = [fact('q', 2, { kind: 'queue' }), fact('r', 4, { kind: 'run' }), fact('f', 18, { kind: 'fail' }), fact('w1', 12, { kind: 'wait' }), fact('w2', 41, { kind: 'wait' }), fact('new', 1, { kind: 'done' }),
    fact('t1', 38), fact('t2', 64), fact('y', 1500), fact('week', 3 * DAY), fact('old', 9 * DAY)];
  const plan = place(facts, { now: NOW });
  assert.deepEqual(show(plan), ['now: w1 w2 f r q new', 'd:0: t1 t2', 'd:1: y', 'd:2: week', 'd:3: old']);
  assert.deepEqual([...plan.two].sort(), ['f', 'w1', 'w2']);   // these have a second line, what runs or stands in line has one
});

test('the day is the one of the calendar, not of 24 hours', async () => {
  const { dayOf } = await load(), at = (day, hour) => new Date(2026, 11, day, hour).getTime();
  assert.deepEqual([at(31, 0), at(30, 23), at(30, 0), at(29, 23), at(25, 1), at(24, 23)].map(one => dayOf(one, at(31, 1))), [0, 1, 1, 2, 2, 3]);
  assert.equal(dayOf(NOW + 5000, NOW), 0);   // the clock of another program is a little ahead
});

test('a task with several threads is one line, where the one that was used last stands; beneath it they stand as they were made', async () => {
  const { place, worstOf } = await load(), sales = { task: 'm1', title: 'Sales' };
  const plan = place([fact('a', 30, { ...sales, born: '3' }), fact('b', 1600, { ...sales, born: '1' }), fact('c', 20, { ...sales, born: '2', kind: 'run' }), fact('x', 50), fact('y', 1500)], { now: NOW });
  assert.deepEqual(show(plan), ['now: c', 'd:0: Sales[b a] x', 'd:1: y']);
  assert.deepEqual(show(place([fact('c', 20, { ...sales, kind: 'run' })], { now: NOW })), ['now: c']);   // all of it is at work: there is nothing to open
  assert.equal(worstOf(['', 'queue', 'run', 'fail']), 'fail'); assert.equal(worstOf(['run', 'wait', 'fail']), 'wait'); assert.equal(worstOf(['', '']), '');
});

test('what is pinned stands below a heading of its own, a task with a pinned thread, too', async () => {
  const { place } = await load();
  assert.deepEqual(show(place([fact('a', 5), fact('p', 20 * DAY, { pinned: true }), fact('b', 9, { task: 'm', title: 'T' }), fact('c', 10, { task: 'm', title: 'T', pinned: true })], { now: NOW })), ['pinned: T[c b] p', 'd:0: a']);
  assert.deepEqual(show(place([fact('a', 1500), fact('p', 20 * DAY, { pinned: true })], { now: NOW })), ['pinned: p', 'd:1: a']);
});

test('old ones: forty stay in sight, the rest is a number; the thread one is in is always there, and nothing of this week is left out', async () => {
  const { place, IN_SIGHT, PART } = await load(), old = Array.from({ length: 150 }, (_, n) => fact('o' + n, (10 + n) * DAY)), week = Array.from({ length: 60 }, (_, n) => fact('w' + n, 10 + n));
  const count = plan => plan.parts.flatMap(part => part.entries).length;
  assert.deepEqual([place(old, { now: NOW }).hidden, count(place(old, { now: NOW }))], [150 - IN_SIGHT, IN_SIGHT]);
  assert.equal(count(place(old, { now: NOW, limit: IN_SIGHT + PART })), 100);
  const all = place([...old, ...week], { now: NOW, here: 'o149' }); assert.equal(all.hidden, 149); assert.ok(show(all).at(-1).endsWith('o149'));
  assert.equal(place(old, { now: NOW, by: 'folder' }).hidden, 110);
});

test('each thread stands in exactly one place, by time and by folder', async () => {
  const { place, idsIn, KINDS } = await load();
  let seed = 7; const any = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let round = 0; round < 200; round += 1) {
    const facts = Array.from({ length: any(90) }, (_, n) => { const task = any(3) ? '' : 'm' + any(6); return fact('s' + n, any(20 * DAY), { task, title: task, folder: ['D:/a', 'd:\\A\\', 'E:/b/a', ''][any(4)], kind: any(4) ? '' : KINDS[any(5)], pinned: !any(9) }); });
    for (const by of ['time', 'folder']) {
      const plan = place(facts, { now: NOW, by, here: 's3' }), ids = idsIn(plan);
      assert.equal(new Set(ids).size, ids.length, 'twice'); assert.equal(ids.length + plan.hidden, facts.length);
      const now = new Set(plan.parts.filter(part => part.kind === 'now').flatMap(part => part.entries.map(entry => entry.id)));
      for (const one of facts) assert.equal(now.has(one.id), one.kind !== '', one.id);
      const tasks = plan.parts.flatMap(part => part.entries).filter(entry => entry.task).map(entry => entry.task); assert.equal(new Set(tasks).size, tasks.length, 'a task has one line');
    }
  }
});

test('one number alone: its threads in one list; the one that was opened there stays', async () => {
  const { place } = await load(), facts = [fact('w', 5, { kind: 'wait' }), fact('r', 6, { kind: 'run', task: 'm', title: 'T' }), fact('a', 7, { task: 'm', title: 'T' })];
  assert.deepEqual(show(place(facts, { now: NOW, only: 'wait' })), ['only: w']); assert.deepEqual(show(place(facts, { now: NOW, only: 'wait', kept: 'a' })), ['only: w a']); assert.deepEqual(place(facts, { now: NOW, only: 'fail' }).parts, []);
});

test('under the hand: more of the old ones come to the end of their part, and nothing that stands there moves', async () => {
  const { place, grow, idsIn } = await load(), old = Array.from({ length: 120 }, (_, n) => fact('o' + n, (10 + n) * DAY, n % 7 ? {} : { task: 'm' + (n % 3), title: 't' })), before = [fact('r', 3, { kind: 'run' }), fact('a', 20), ...old];
  const plan = place(before, { now: NOW }), may = id => id.startsWith('o');
  // Meanwhile one has finished, one waits and one is new; and the person asks for more.
  const next = place([fact('r', 3), fact('a', 1, { kind: 'wait' }), fact('n', 0), ...old], { now: NOW, limit: 100 }), more = grow(plan, next, { may });
  for (const [at, part] of plan.parts.entries()) part.entries.forEach((entry, n) => { const now = more.parts[at].entries[n]; assert.equal(now.id, entry.id); if (entry.ids) assert.deepEqual(now.ids.slice(0, entry.ids.length), entry.ids); });
  const ids = idsIn(more); assert.equal(new Set(ids).size, ids.length); assert.ok(ids.length > idsIn(plan).length + 50); assert.equal(more.hidden, next.hidden); assert.deepEqual(more.two, plan.two);
  assert.equal(show(more)[0], 'now: r'); assert.ok(show(more)[1].startsWith('d:0: a')); assert.ok(!ids.includes('n'), 'the new one was not asked for: it comes when the hand has gone');
  // A task that stands open keeps its lines: its older threads come later, and are counted as still to come.
  const task = [fact('t1', 5, { task: 'm', title: 'T' })], now = place(task, { now: NOW }), then = place([...task, fact('t2', 30 * DAY, { task: 'm', title: 'T' })], { now: NOW });
  assert.deepEqual(show(grow(now, then)), ['d:0: T[t1 t2]']); const held = grow(now, then, { isOpen: id => id === 'm' }); assert.deepEqual([show(held), held.hidden], [['d:0: T[t1]'], 1]);
});

test('under the hand, by folder: what was asked for stands behind everything, and not in the folders further up', async () => {
  const { place, grow, idsIn } = await load(), here = [fact('a', 5, { folder: 'D:/a' }), fact('b', 6, { folder: 'D:/b' })], old = [fact('x', 20 * DAY, { folder: 'D:/a' }), fact('y', 21 * DAY, { folder: 'D:/b' }), fact('z', 22 * DAY, { folder: 'D:/a' })];
  const plan = place(here, { now: NOW, by: 'folder' }), more = grow(plan, place([...here, ...old], { now: NOW, by: 'folder' })); assert.deepEqual(idsIn(more).slice(0, 2), ['a', 'b']);
  assert.deepEqual(show(more).slice(1), ['f:d:/a: a', 'f:d:/b: b', 'f:d:/a+: x z', 'f:d:/b+: y']); const again = grow(more, place([...here, ...old, fact('w', 23 * DAY, { folder: 'D:/a' })], { now: NOW, by: 'folder' })); assert.deepEqual(show(again).at(-1), 'f:d:/a++: w'); assert.equal(new Set(again.parts.map(part => part.key)).size, again.parts.length);
});

test('under the hand: the thread that one has just opened comes to its place, and nothing else does', async () => {
  const { place, enter } = await load(), plan = place([fact('a', 5), fact('b', 6, { task: 'm', title: 'T' })], { now: NOW });
  const next = place([fact('a', 5, { kind: 'run' }), fact('b', 6, { task: 'm', title: 'T' }), fact('c', 1, { task: 'm', title: 'T' }), fact('n', 0), fact('w', 0, { kind: 'wait' })], { now: NOW, here: 'c' });
  assert.deepEqual(show(enter(plan, next, 'c')), ['d:0: a T[b c]']); assert.deepEqual(show(enter(plan, next, 'n')), ['d:0: a T[b] n']); const waits = enter(plan, next, 'w'); assert.deepEqual(show(waits), ['d:0: a T[b]', 'now: w']); assert.ok(waits.two.has('w')); assert.deepEqual(show(plan), ['d:0: a T[b]']); assert.equal(enter(plan, next, 'nobody'), plan);
});

test('under the hand: a thread that begins to wait comes to the end of what is now, also out of a folded task; the others keep their order', async () => {
  const { place, wake, idsIn } = await load(), base = [fact('r', 3, { kind: 'run' }), fact('a', 5), fact('b', 6, { task: 'm', title: 'T' }), fact('c', 7, { task: 'm', title: 'T' })], plan = place(base, { now: NOW });
  const next = place([...base.slice(0, 2), fact('b', 1, { task: 'm', title: 'T', kind: 'wait' }), base[3]], { now: NOW }), woken = wake(plan, next, 'b'); assert.deepEqual(show(woken), ['now: r b', 'd:0: a T[c]']); assert.ok(woken.two.has('b')); assert.deepEqual(show(plan), ['now: r', 'd:0: a T[c b]']);
  const last = wake(woken, place([...base.slice(0, 2), ...['b', 'c'].map(id => fact(id, 1, { task: 'm', title: 'T', kind: 'wait' }))], { now: NOW }), 'c'); assert.deepEqual(show(last), ['now: r b c', 'd:0: a T[]'], 'the line of the task stays where it is'); assert.equal(new Set(idsIn(last)).size, 4);
  const none = place([fact('a', 5)], { now: NOW }), one = place([fact('a', 5), fact('n', 0, { kind: 'wait' })], { now: NOW }); assert.deepEqual(show(wake(none, one, 'n')), ['now: n', 'd:0: a']);
  assert.equal(wake(none, place([fact('n', 0, { kind: 'wait' })], { now: NOW, only: 'run' }), 'n'), none, 'only what runs is shown: the number on top says it');
});

test('taken away: the thread goes, a task or a part without any goes with it, and the others stay', async () => {
  const { place, without } = await load(), plan = place([fact('a', 5), fact('b', 6, { task: 'm', title: 'T' }), fact('c', 1500)], { now: NOW });
  assert.deepEqual(show(without(plan, id => id === 'b')), ['d:0: a', 'd:1: c']); assert.deepEqual(show(without(plan, id => id === 'c')), ['d:0: a T[b]']);
});

test('by folder: the folder that was used last comes first; each thread stands in its own folder, its task aside', async () => {
  const { place } = await load();
  const plan = place([fact('a', 30, { folder: 'D:\\work\\sales' }), fact('b', 20, { folder: 'D:\\work\\site', task: 'm', title: 'T' }), fact('c', 40, { folder: 'd:/work/sales/' }), fact('r', 1, { kind: 'run', folder: 'D:\\work\\site' }), fact('n', 50, { folder: '' })], { now: NOW, by: 'folder' });
  assert.deepEqual(show(plan), ['now: r', 'folders:', 'f:d:/work/site: b', 'f:d:/work/sales: a c', 'f:: n']);
});

test('folders of the same name are told apart by the one above them', async () => {
  const { folderNames } = await load(), names = folderNames(['D:\\work\\sales\\', 'E:/old/Sales', 'D:/work/site', 'd:/WORK/sales', 'C:\\', '']);
  assert.deepEqual([...names.values()], ['work/sales', 'old/Sales', 'site', 'C:']);   // the same folder written in two ways is one
});

test('a thread says its folder when another one begins like it in another folder, or when one wants it for all that stand alone', async () => {
  const { needFolder } = await load(), facts = [fact('1', 5, { name: '报价单', folder: 'D:/a' }), fact('2', 6, { name: '报价单第二版', folder: 'D:/b' }), fact('3', 7, { name: '报价单第三版', folder: 'D:/b', task: 'm', title: 'T' }), fact('4', 8, { name: '周会纪要' }), fact('5', 8, { name: '报价单', folder: 'D:/a', kind: 'run' }),
    fact('6', 9, { name: 'The first draft', folder: 'D:/a' }), fact('7', 9, { name: 'The second draft', folder: 'D:/b' })];
  assert.deepEqual([...needFolder(facts)], ['1', '2']); assert.deepEqual([...needFolder(facts, true)], ['1', '2', '4', '6', '7']);
});

test('what was put away is one list, newest first', async () => {
  const { place } = await load(); assert.deepEqual(show(place([fact('a', 9000), fact('b', 20, { task: 'm', title: 'T' })], { now: NOW, by: 'away' })), ['away: b a']); assert.deepEqual(show(place([], { now: NOW, by: 'away' })), ['away:'], 'its heading has the way back, so it is there without any, too');
});
