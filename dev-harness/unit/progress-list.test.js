'use strict';
// 4.0: what a thread works through, as one list (public/js/progress-list.js), and what the server notes about the steps (02 keepTodos, sessionProgress).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
const list = import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/progress-list.js')).href);
const { functionBlock } = require('../lib/source-slice.js');
const fs = require('node:fs'), STORE = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/02-session-store.js'), 'utf8');

const goal = (id, status = 'pending', more = {}) => ({ id, desc: 'goal ' + id, status, ...more }), step = (text, status = 'pending') => ({ id: text, text, status });
const task = (milestones, more = {}) => ({ goal: 'g', milestones, autoMode: 'off', budget: { maxAutoTurns: 20, maxTokens: 0 }, spent: { autoTurns: 3, tokens: 0 }, stall: { sameCount: 0 }, updatedAt: '2026-12-31T10:00:00.000Z', result: null, ...more });
// A list as one reads it: "+" done, ">" in work, "!" blocked, "-" open; the steps of a milestone in brackets.
const SIGNS = { done: '+', now: '>', blocked: '!', open: '-' }, lines = items => items.map(one => SIGNS[one.state] + one.text.replace('goal ', '') + (one.steps?.length ? `(${lines(one.steps)})` : '')).join(' ');
const of = async (session, running) => { const view = (await list).progressOf(session, running); return [lines(view.items), `${view.done}/${view.total}`, view.over]; };
const STEPS = [step('a', 'done'), step('b', 'in_progress'), step('c')], DONE = [step('a', 'done'), step('b', 'done')];

test('nothing planned: an empty list; only steps: they are the list; only milestones: they alone', async () => {
  for (const empty of [null, {}, { todos: [], mission: null }]) assert.deepEqual(await of(empty), ['', '0/0', true]);
  assert.deepEqual(await of({ todos: STEPS }), ['+a >b -c', '1/3', false]);
  assert.deepEqual(await of({ todos: [], mission: task([goal('1', 'done'), goal('2'), goal('3')]) }), ['+1 >2 -3', '1/3', false]);
});
test('steps of which one is open stand under the milestone in work, whatever was noted when they were written', async () => {
  const mission = task([goal('1', 'done'), goal('2', 'blocked'), goal('3'), goal('4')]);
  for (const todosFor of [undefined, '', '1', '3', 'gone']) assert.deepEqual(await of({ todos: STEPS, todosFor, mission }), ['+1 !2 >3(+a >b -c) -4', '1/4', false], String(todosFor));
  assert.deepEqual(await of({ todos: STEPS, mission: task([goal('1', 'done'), goal('2', 'blocked'), goal('3', 'blocked')]) }), ['+1 !2(+a >b -c) !3', '1/3', false], 'only blocked ones are left: the first of them');
});
test('steps that are all done stay with the milestone they were written for, and do not look like those of the next one', async () => {
  const mission = task([goal('1', 'done'), goal('2', 'done'), goal('3')]);
  assert.deepEqual(await of({ todos: DONE, todosFor: '2', mission }), ['+1 +2(+a +b) >3', '2/3', false]);
  assert.deepEqual(await of({ todos: DONE, todosFor: '3', mission }), ['+1 +2 >3(+a +b)', '2/3', false], 'the milestone itself is not ticked yet');
  assert.deepEqual(await of({ todos: DONE, todosFor: '', mission }), ['+1 +2 >3', '2/3', false], 'from before there was a task');
  assert.deepEqual(await of({ todos: DONE, mission }), ['+1 +2(+a +b) >3', '2/3', false], 'a thread from before 4.0 did not note it: the one that was done last');
});
test('all done: over, and the list is still whole', async () => {
  assert.deepEqual(await of({ todos: DONE, todosFor: '2', mission: task([goal('1', 'done'), goal('2', 'done')]) }), ['+1 +2(+a +b)', '2/2', true]);
  assert.deepEqual(await of({ todos: DONE }), ['+a +b', '2/2', true]);
  assert.deepEqual(await of({ todos: DONE, todosFor: '', mission: task([goal('1', 'done'), goal('2', 'done')]) }), ['+1 +2(+a +b)', '2/2', true], 'ticked after the last milestone');
});
test('the person has ended the task: over; what is planned after that is a list of its own', async () => {
  const ended = task([goal('1', 'done'), goal('2')], { result: { status: 'stopped' } });
  assert.deepEqual(await of({ todos: STEPS, todosFor: '2', mission: ended }), ['+1 >2(+a >b -c)', '1/2', true]);
  assert.deepEqual(await of({ todos: STEPS, todosFor: '', mission: ended }), ['+a >b -c', '1/3', false]);
  assert.deepEqual(await of({ todos: DONE, todosFor: '', mission: ended }), ['+a +b', '2/2', true]);
  const complete = task([goal('1', 'done')], { result: { status: 'complete' } });
  assert.deepEqual(await of({ todos: STEPS, todosFor: '', mission: complete }), ['+a >b -c', '1/3', false]);
  const wrote = createdAt => ({ todos: STEPS, mission: complete, messages: [{ role: 'assistant', createdAt, toolCalls: [{ name: 'mcp__ruyi__todo_write' }] }] });
  assert.deepEqual([await of(wrote('2026-12-31T11:00:00.000Z')), await of(wrote('2026-12-31T09:00:00.000Z'))], [['+a >b -c', '1/3', false], ['+1(+a >b -c)', '1/3', true]], 'an old thread: the round that wrote them says when');
});
test('steps from before the task do not take its place when it is over, and ticked ones are not put into it', async () => {
  const old = { todosFor: '', todosAt: '2026-12-01' }, since = { createdAt: '2026-12-02' };
  assert.deepEqual(await of({ ...old, todos: STEPS, mission: task([goal('1', 'done'), goal('2')], { ...since, result: { status: 'stopped' } }) }), ['+1 >2(+a >b -c)', '1/2', true]);
  assert.deepEqual(await of({ ...old, todos: STEPS, mission: task([goal('1', 'done'), goal('2', 'done')], since) }), ['+1 +2(+a >b -c)', '2/2', true]);
  for (const todosFor of ['', '1']) assert.deepEqual(await of({ ...old, todosFor, todos: DONE, mission: task([goal('1'), goal('2')], since) }), ['>1 -2', '0/2', false], 'the task before it had a milestone of the same name');
});
test('a task without milestones: it can be stopped as long as it goes on, and it says that it waits', async () => {
  const { progressOf } = await list, view = (todos, autoMode) => { const { over, auto, rest } = progressOf({ todos, mission: task([], { autoMode }) }); return [over, Boolean(auto), rest]; };
  assert.deepEqual([view(DONE, 'until-done'), view(DONE, 'supervised'), view([], 'supervised'), view(DONE, 'off'), view([], 'off')], [[false, true, false], [false, false, true], [false, false, true], [true, false, false], [true, false, false]]);
});
test('one milestone alone counts nothing: its steps are counted', async () => {
  assert.deepEqual(await of({ todos: STEPS, mission: task([goal('1')]) }), ['>1(+a >b -c)', '1/3', false]);
  assert.deepEqual(await of({ todos: [], mission: task([goal('1')]) }), ['>1', '0/1', false]);
});
test('going on by itself, and waiting for the person', async () => {
  const { missionRest, progressOf } = await list, view = (more, running) => { const { auto, rest } = progressOf({ mission: task([goal('1', 'done'), goal('2')], more) }, running); return [auto, rest]; };
  assert.deepEqual(view({ autoMode: 'until-done' }, true), [{ n: 3, max: 20 }, false]);
  assert.deepEqual(view({ autoMode: 'until-done', spent: undefined }), [{ n: 0, max: 20 }, false]);
  assert.deepEqual([view({ autoMode: 'supervised' }), view({ autoMode: 'supervised' }, true), view({ autoMode: 'supervised', result: { status: 'stopped' } }), view({})], [[null, true], [null, false], [null, false], [null, false]]);
  const auto = progressOf({ mission: task([], { autoMode: 'until-done' }) });
  assert.deepEqual([auto.items, auto.auto, auto.over], [[], { n: 3, max: 20 }, false], 'no milestone yet: it can still be stopped');
  assert.match(missionRest(task([], { spent: { autoTurns: 20 } })), /mission\.paused\.budget|20/);
});
test('when it was changed last: the later of the two, and of steps alone the round that wrote them in a thread from before 4.0', async () => {
  const { progressOf } = await list, at = session => progressOf(session).at, mission = task([goal('1')]);
  assert.equal(at({ mission, todos: STEPS, todosAt: '2026-12-31T12:00:00.000Z' }), '2026-12-31T12:00:00.000Z');
  assert.equal(at({ mission, todos: STEPS, todosAt: '2026-12-31T08:00:00.000Z' }), mission.updatedAt);
  const messages = [{ role: 'assistant', createdAt: 'A', toolCalls: [{ name: 'tool_invoke_read', input: { name: 'todo_write' } }] }, { role: 'assistant', createdAt: 'B', toolCalls: [{ name: 'file_read' }] }, { role: 'user', createdAt: 'C' }];
  assert.deepEqual([at({ todos: STEPS, messages }), at({ todos: STEPS })], ['A', '']);
});
test('what is wrong with a blocked milestone is told; a state nobody knows is open', async () => {
  const { items } = (await list).progressOf({ mission: task([goal('1', 'blocked', { evidence: 'no key' }), goal('2', 'strange'), null]), todos: [null, step('x', 'strange')] });
  assert.deepEqual(items.map(one => [one.state, one.note]), [['blocked', 'no key'], ['now', '']]); assert.deepEqual(items[1].steps, [{ text: 'x', state: 'open' }]);
});
test('a turn in another window, seen as snapshots: its news, without losing what the task came to', async () => {
  const { takeProgress } = await list, result = { status: 'complete', deliverableText: 'long' }, here = () => ({ todos: [], mission: task([goal('1', 'done')], { result, resultHistory: [1] }) });
  const same = here(), news = { todos: STEPS, todosAt: 'T', todosFor: '1', mission: task([goal('1', 'done'), goal('2')], { result: { status: 'complete' } }) };
  assert.equal(takeProgress(same, news), true); assert.deepEqual([same.todos, same.todosAt, same.todosFor, same.mission.milestones.length, same.mission.result, same.mission.resultHistory], [STEPS, 'T', '1', 2, result, [1]]);
  assert.equal(takeProgress(same, news), false, 'nothing new');
  const again = here(); takeProgress(again, { ...news, mission: { ...news.mission, result: null } }); assert.equal(again.mission.result, null, 'it goes on');
  const whole = here(); takeProgress(whole, { ...news, messages: [] }); assert.deepEqual(whole.mission.result, { status: 'complete' }, 'the whole thread: as it is');
  for (const none of [null, undefined, {}, { id: 's' }]) assert.equal(takeProgress(here(), none), false);
  const ahead = { todos: ['mine'], todosAt: '3', todosFor: 'm', mission: task([goal('1')], { goal: 'mine', updatedAt: '3' }) }, late = { todos: ['theirs'], todosAt: '2', todosFor: 't', mission: task([goal('1')], { goal: 'theirs', updatedAt: '2' }) };
  assert.equal(takeProgress(ahead, late), false, 'a snapshot that is older than what the page has heard'); assert.deepEqual([ahead.todos, ahead.mission.goal], [['mine'], 'mine']);
  takeProgress(ahead, { ...late, todosAt: '4' }); assert.deepEqual([ahead.todos, ahead.todosFor, ahead.mission.goal], [['theirs'], 't', 'mine'], 'each for itself');
  takeProgress(ahead, { ...late, messages: [] }); assert.equal(ahead.mission.goal, 'theirs', 'the whole thread counts as it is');
});
test('the server notes for which milestone the steps were written, by the same rule as the page', async () => {
  const nowIso = () => 'NOW', keep = new Function('nowIso', functionBlock(STORE, 'keepTodos') + '\nreturn keepTodos;')(nowIso), forOf = mission => { const session = { mission }; const event = keep(session, STEPS); assert.deepEqual([session.todos, session.todosAt, event], [STEPS, 'NOW', { items: STEPS, at: 'NOW', milestone: session.todosFor }]); return session.todosFor; };
  assert.deepEqual([null, task([]), task([goal('1', 'done'), goal('2', 'blocked'), goal('3')]), task([goal('1', 'done'), goal('2', 'blocked')]), task([goal('1', 'done')]), task([goal('1')], { result: { status: 'stopped' } })].map(forOf), ['', '', '3', '2', '', '']);
  // The milestone is ticked first, then its last step: the steps stay with it. Other steps, or some still open: by the rule above.
  const again = (items, more = {}) => { const session = { todos: STEPS, todosFor: '1', mission: task([goal('1', 'done'), goal('2')]), ...more }; keep(session, items); return session.todosFor; }, ticked = STEPS.map(one => ({ ...one, status: 'done' }));
  assert.deepEqual([again(ticked), again(STEPS), again(DONE), again(ticked, { todosFor: 'gone' }), again(ticked, { mission: null }), again(ticked, { mission: task([goal('1', 'done')], { result: { status: 'complete' } }) }), again([])], ['1', '2', '2', '2', '', '1', '2']);
  const tell = new Function(functionBlock(STORE, 'sessionProgress') + '\nreturn sessionProgress;')();
  const told = tell({ todos: STEPS, todosAt: 'T', todosFor: '1', messages: ['long'], mission: task([goal('1')], { result: { status: 'stopped', deliverableText: 'long' }, resultHistory: ['long'] }) });
  assert.deepEqual([told.todos, told.todosAt, told.todosFor, told.mission.milestones.length, told.mission.result], [STEPS, 'T', '1', 1, { status: 'stopped' }]); assert.ok(!JSON.stringify(told).includes('long'));
  assert.deepEqual(tell({}), { todos: [], todosAt: undefined, todosFor: undefined, mission: null });
});
test('a page that asks while a turn runs gets the newer of what the turn holds and what is on disk, the steps and the task each for itself', () => {
  const tell = new Function(functionBlock(STORE, 'sessionProgress') + '\nreturn sessionProgress;')();
  const disk = { todos: ['disk'], todosAt: '2', todosFor: 'd', mission: { goal: 'disk', updatedAt: '5' } }, turn = (todosAt, updatedAt) => ({ todos: ['turn'], todosAt, todosFor: 't', mission: { goal: 'turn', updatedAt } });
  const of = live => { const { todos, todosFor, mission } = tell(disk, live); return [todos[0], todosFor, mission.goal].join(' '); };
  assert.deepEqual([of(undefined), of(turn('3', '4')), of(turn('1', '6')), of(turn('3', '6')), of({})], ['disk d disk', 'turn t disk', 'disk d turn', 'turn t turn', 'disk d disk']);
  assert.deepEqual(tell({ mission: null }, turn('1', '1')).mission.goal, 'turn', 'not saved at all yet');
});
test('a turn that ends takes over the steps written by its tool server together with when and for what', () => {
  const end = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/10b-turn-end.js'), 'utf8'), take = new Function(functionBlock(end, 'takeChoices') + '\nreturn takeChoices;')();
  const disk = { todos: ['new'], todosAt: '2', todosFor: 'm2' }, old = () => ({ todos: ['old'], todosAt: '1', todosFor: 'm1' }), theirs = old(), own = old();
  take(theirs, disk, false); take(own, disk, true);
  assert.deepEqual([theirs, own], [disk, old()]);
});
