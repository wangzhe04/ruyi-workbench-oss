'use strict';
// A turn is shown as running, and takes further words, some steps before the model is asked. When one of these steps fails or the
// turn is stopped there, it has to end like any other turn: the thread is free again, it says why, and no word is lost.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { startEngines } = require('../lib/turn-end-fixture');

let engines, app;
before(async () => { engines = await startEngines(['steerSessionCore']); app = engines.app; global.__bindBreaks = global.__rolesBreak = false;
  app.__eval('{ const real = getAgentRoleLibrary; getAgentRoleLibrary = async (...a) => { if (__rolesBreak) throw Object.assign(new Error("role library locked, apiKey=sk-abcdefghijklmnopqrstuvwx"), { code: "EROLES" }); return real(...a); }; }');
  app.__eval('{ const real = InternalMcpHooks.bind; InternalMcpHooks.bind = (...a) => { if (__bindBreaks) throw new Error("no way back to the workbench"); return real(...a); }; }'); });
after(async () => { delete global.__bindBreaks; delete global.__rolesBreak; await engines.close(); });

// `now` runs the moment the turn is shown as running. What the list was last told is what it goes on to show.
async function run(engine, now, input = {}, patch) {
  const session = await engines.thread(engine, patch), id = session.id, events = []; let begun = false, shown = null;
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

// A task that goes on by itself: it stops there and says so. Nobody sends more turns in the person's name, and it does not stand as running.
const task = row => { row.mission = app.normalizeMission({ goal: 'Report', milestones: [{ title: 'Write' }], autoMode: 'until-done' }); };
const paused = turn => {
  const last = turn.events.filter(e => e.type === 'mission').at(-1);
  assert.deepEqual([last?.state, last?.mission.autoMode, turn.session.mission.autoMode], ['stuck', 'supervised', 'supervised']); assert.match(last.reason, /没有开始/);
  assert.equal(turn.events.some(e => e.state === 'continue'), false); assert.equal(turn.session.mission.spent.autoTurns, 0);
  assert.equal(turn.session.messages.filter(m => m.role === 'user').length, 1);
};
test('a task that goes on by itself stops when a turn cannot be prepared', async t => {
  t.after(() => { global.__rolesBreak = false; mendSettings(); });
  const settingsGone = await run('provider', breakSettings, {}, task);
  mendSettings(); paused(settingsGone); assert.deepEqual(free(settingsGone), [true, false, false]);
  global.__rolesBreak = true;
  const step = await run('provider', () => {}, {}, task);
  global.__rolesBreak = false; paused(step);
  // What the card sends the person to look for.
  await app.flushWorkbenchLogs();
  const logs = path.join(engines.data, 'logs'), row = fs.readdirSync(logs).filter(f => /^workbench-.*\.ndjson$/.test(f)).flatMap(f => fs.readFileSync(path.join(logs, f), 'utf8').split('\n')).filter(line => line.includes('"turn_unprepared"') && line.includes(step.id)).map(line => JSON.parse(line));
  assert.equal(row.length, 1); assert.match(row[0].error, /role library locked/); assert.equal(row[0].code, 'EROLES'); assert.match(row[0].at, /^at /); assert.doesNotMatch(JSON.stringify(row), /sk-abcdef/);
});

test('an error that passes by the driver leaves no task that stands as running', async () => {
  // The first turn is fine. The next one, of the driver, breaks off before it has begun (runTurn of the connectors refuses).
  app.__eval('globalThis.__turns = 0; { const real = runOpenAiTurn; runOpenAiTurn = async function (o) { if (o.driverAuto) { globalThis.__turns++; throw new Error("refused at the door"); } return real(o); }; globalThis.__undoTurn = () => { runOpenAiTurn = real; }; }');
  try {
    const session = await engines.thread('provider', task);
    const turn = await engines.run('provider', { session, script: { file: false } });
    const last = turn.events.filter(e => e.type === 'mission').at(-1);
    assert.equal(global.__turns, 1, 'the control'); assert.ok(turn.events.some(e => e.type === 'error' && /refused at the door/.test(e.error)));
    assert.deepEqual([last.state, last.mission.autoMode, turn.session.mission.autoMode], ['stuck', 'supervised', 'supervised']);
    assert.equal(turn.session.messages.findLast(m => m.role === 'assistant').content.includes('report'), true, 'the answer before it is untouched');
  } finally { global.__undoTurn(); delete global.__undoTurn; delete global.__turns; }
});

test('the thread cannot be saved either: the class says so, and nothing says that something was done', async t => {
  t.after(() => { global.__rolesBreak = false; });
  global.__rolesBreak = true;
  app.__eval('{ const real = saveTurnFinalSession; saveTurnFinalSession = async (s, writer, o) => { if (writer === "openai-turn-unprepared") throw Object.assign(new Error("held"), { code: "EBUSY" }); return real(s, writer, o); }; globalThis.__undoSave = () => { saveTurnFinalSession = real; }; }');
  try {
    const turn = await run('provider', () => {});
    assert.deepEqual([turn.last.ok, turn.last.errorClass, turn.session.stewardLastTurn?.errorClass], [false, 'launch_error:not_saved', 'launch_error:not_saved']);
    assert.match(turn.last.error, /role library locked/); assert.doesNotMatch(turn.last.error, /sk-abcdef/);
  } finally { global.__undoSave(); delete global.__undoSave; }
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
