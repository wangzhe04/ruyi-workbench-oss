'use strict';
// A turn is shown as running, and takes further words, some steps before the model is asked. When one of these steps fails or the
// turn is stopped there, it has to end like any other turn: the thread is free again, it says why, and no word is lost.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { startEngines } = require('../lib/turn-end-fixture');

let engines, app;
before(async () => { engines = await startEngines(['steerSessionCore']); app = engines.app; global.__bindBreaks = false;
  app.__eval('{ const real = InternalMcpHooks.bind; InternalMcpHooks.bind = (...a) => { if (__bindBreaks) throw new Error("no way back to the workbench"); return real(...a); }; }'); });
after(async () => { delete global.__bindBreaks; await engines.close(); });

// `now` runs the moment the turn is shown as running. What the list was last told is what it goes on to show.
async function run(engine, now, input = {}) {
  const session = await engines.thread(engine), id = session.id, events = []; let begun = false, shown = null;
  engines.state.requests.length = 0;
  const off = app.RUYI_EVENTS.subscribe((name, about) => {
    if (name !== 'thread.state' || about.sessionId !== id) return;
    shown = app.activeChildren.has(id) || app.turnSettlers.has(id);
    if (shown && !begun) { begun = true; now(id); }
  });
  const result = await app.runSessionTurn({ sessionId: id, message: 'Write the report.', cwd: engines.work, ...input, onEvent: event => events.push(event) });
  off?.();
  for (let i = 0; app.turnOutcomePending.has(id) && i < 400; i++) await new Promise(go => setTimeout(go, 10));
  return { id, begun, shown, result, events, last: events.findLast(e => e.type === 'result'), session: await app.loadSession(id) };
}
const rows = turn => turn.session.messages.map(m => [m.role, m.content, ...(m.steered ? ['added'] : [])]);
const free = turn => [turn.begun, app.activeChildren.has(turn.id), app.turnSettlers.has(turn.id)];

// The settings cannot be read for a moment: the check of the protection refuses, on the way to the first request.
const settings = () => path.join(engines.data, 'config.json');
const breakSettings = () => { fs.renameSync(settings(), settings() + '.away'); fs.mkdirSync(settings()); };
const mendSettings = () => { if (!fs.existsSync(settings() + '.away')) return; fs.rmdirSync(settings()); fs.renameSync(settings() + '.away', settings()); };

for (const source of ['http', 'steward']) test(`a step fails before the model is asked: a turn from ${source}`, async t => {
  t.after(mendSettings);
  let said;
  const turn = await run('provider', id => { said = app.steerSessionCore({ sessionId: id, text: 'And keep it short.' }); breakSettings(); }, { source });
  mendSettings();
  assert.equal((await said).body?.ok, true, 'the control: the words were accepted'); assert.equal(engines.state.requests.length, 0, 'the control: no request');
  assert.deepEqual(free(turn), [true, false, false]); assert.equal(turn.shown, false, 'the list is told that it is over');
  const [user, added, answer, more] = turn.session.messages; assert.equal(more, undefined);
  assert.deepEqual(rows(turn).slice(0, 2), [['user', 'Write the report.'], ['user', 'And keep it short.', 'added']]);
  assert.deepEqual([user.turnSeq, added.turnSeq, answer.turnSeq], [1, 1, 1]);
  assert.match(answer.content, /还没有发给模型.*privacy\.policy_unavailable/);
  assert.deepEqual(answer.segments.map(row => [row.type, row.text, row.errorClass]), [['steer', 'And keep it short.', undefined], ['error', answer.content, 'launch_error']]);
  assert.deepEqual([turn.last.ok, turn.last.errorClass, turn.session.stewardLastTurn?.ok, turn.session.stewardLastTurn?.errorClass], [false, 'launch_error', false, 'launch_error']);
  // The model hears both with the next message, each once.
  await engines.run('provider', { session: turn.session, message: 'Go on.', script: { file: false } });
  const asked = JSON.stringify(engines.state.requests[0].messages);
  for (const words of ['Write the report.', 'And keep it short.', 'Go on.']) assert.equal(asked.split(words).length, 2, words);
});

test('stopped before the model is asked: it stands there as stopped, with what was added', async () => {
  let said;
  const turn = await run('provider', id => { said = app.steerSessionCore({ sessionId: id, text: 'And keep it short.' }); void said.then(() => app.requestSessionExecutionStop(id, app.sessionExecutionSnapshot(id), 'stopped')); });
  assert.equal((await said).body?.ok, true); assert.equal(engines.state.requests.length, 0, 'the control: no request');
  assert.deepEqual(free(turn), [true, false, false]); assert.equal(turn.shown, false);
  assert.deepEqual(rows(turn), [['user', 'Write the report.'], ['user', 'And keep it short.', 'added'], ['assistant', '']]);
  assert.deepEqual([turn.session.messages.at(-1).source, turn.last.aborted, turn.last.errorClass, turn.result.stopped], ['aborted', true, undefined, true]);
});

// The program has been started and is on the list, then the way back to the workbench cannot be opened.
for (const engine of ['claude', 'kimi']) for (const source of ['http', 'steward']) test(`${engine} fails right after its program was started: a turn from ${source}`, async t => {
  t.after(() => { global.__bindBreaks = false; });
  global.__bindBreaks = true;
  const turn = await run(engine, () => {}, { source });
  assert.deepEqual([app.activeChildren.has(turn.id), app.turnSettlers.has(turn.id)], [false, false]); assert.notEqual(turn.shown, true);
  assert.deepEqual(rows(turn)[0], ['user', 'Write the report.']); assert.equal(turn.session.messages.length, 2);
  assert.match(turn.session.messages[1].content, /no way back to the workbench/); assert.equal(turn.session.stewardLastTurn?.ok, false);
});
