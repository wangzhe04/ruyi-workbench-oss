'use strict';
// Who may write the task of a thread (session.mission) and the steps of its plan (session.todos): one rule, 02i-progress-ledger.js, applied
// in the write chain of 02. Several hands hold a copy of one conversation at a time; the last one to save used to win with the whole copy.
// First the rule on real files, one copy against another; then whole turns of both engines, met at the very moment that used to lose something.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { ENGINES, startEngines } = require('../lib/turn-end-fixture');

let engines, app;
before(async () => {
  engines = await startEngines(['missionControlCommand', 'cliMissionService', 'cliTodoService', 'keepTodos', 'normalizeTodoItems',
    'sessionProgress', 'sessionDiskWriteSeqOf', 'buildMissionResult', 'changeSessionHead', 'readSessionHeadText', 'settleTurnForMission', 'runMissionDriver', 'loadSessionV1Backup', 'sessionPath', 'readConfig', 'deleteSession']);
  app = engines.app;
});
after(() => engines.close());

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const task = (goal, ids = ['m1', 'm2'], more = {}) => ({ ...app.normalizeMission({ goal, milestones: ids.map(id => ({ id, desc: 'step ' + id })) }), ...more });
const states = mission => mission.milestones.map(one => one.id + ':' + one.status).join(' ');
const texts = session => session.todos.map(one => one.text + ':' + one.status).join(' ');
const tick = (session, id, status = 'done') => { session.mission.milestones.find(one => one.id === id).status = status; };
const plan = (...words) => app.normalizeTodoItems(words.map(text => ({ text, status: 'pending' })));
const begin = (id, goal, ids = ['b1', 'b2']) => app.cliMissionService({ sessionId: id, action: 'start', mission: { goal, milestones: ids.map(one => ({ id: one, desc: 'step ' + one })) } }, { trusted: true });
async function thread(change, engine = 'provider') { return (await engines.thread(engine, change)).id; }
const reread = id => app.loadSession(id);
// Just before the next call of `name`, and only that one, `act` runs to its end.
async function justBefore(name, act, work) {
  let met = 0; const key = '__progressAct_' + name.replaceAll('.', '_');   // one inside another works too, for two names
  global[key] = async (...args) => { met += 1; await act(...args); };
  app.__eval(`{ const real = ${name}; ${name} = async function (...a) { ${name} = real; await ${key}(...a); return real.apply(this, a); }; }`);
  const result = await work();
  assert.equal(met, 1, name + ' was reached');
  return result;
}

test('a task that begins after a copy was read is not lost with its save, and the save keeps the rest', async () => {
  const id = await thread(), copy = await reread(id);
  await begin(id, 'B');
  copy.messages.push({ role: 'assistant', content: 'an answer' });
  await app.saveSession(copy);
  const now = await reread(id);
  assert.deepEqual([now.mission?.goal, now.mission && states(now.mission), now.kind, now.messages.at(-1).content], ['B', 'b1:pending b2:pending', 'mission', 'an answer']);
  assert.equal(copy.mission.goal, 'B', 'the copy has heard of it');
});

test('two different tasks: the later one stands, whole, whoever saves last', async () => {
  const id = await thread(session => { session.mission = task('A'); }), copy = await reread(id);
  await sleep(5); await begin(id, 'B', ['m1', 'm2']);
  tick(copy, 'm1'); copy.mission.result = { status: 'complete', finishedAt: new Date().toISOString() };
  await app.saveSession(copy);
  const now = await reread(id);
  assert.deepEqual([now.mission.goal, states(now.mission), now.mission.result], ['B', 'm1:pending m2:pending', null]);
});

test('the same task changed on both sides is put together, milestone by milestone and field by field', async () => {
  const id = await thread(session => { session.mission = task('A', ['m1', 'm2', 'm3', 'm4']); tick(session, 'm3'); }), copy = await reread(id);
  await app.mutateSession(id, session => {
    tick(session, 'm2', 'blocked'); tick(session, 'm3', 'pending'); session.mission.autoMode = 'supervised'; session.mission.milestones[3].status = 'done';
    session.mission.milestones.push({ id: 'm5', desc: 'from the page', status: 'pending' });
  });
  tick(copy, 'm1'); tick(copy, 'm4', 'blocked'); copy.mission.goal = 'A, more exactly'; copy.mission.spent.autoTurns = 3;
  await app.saveSession(copy);
  const { mission } = await reread(id);
  assert.equal(states(mission), 'm1:done m2:blocked m3:pending m4:done m5:pending', 'm3: opened again by the person; m4: finished by one side stays finished');
  assert.deepEqual([mission.goal, mission.autoMode, mission.spent.autoTurns], ['A, more exactly', 'supervised', 3]);
});

test('whoever closed the task first has closed it', async () => {
  const closed = status => ({ status, finishedAt: new Date().toISOString() });
  const id = await thread(session => { session.mission = task('A', ['m1', 'm2'], { autoMode: 'until-done' }); }), copy = await reread(id);
  await app.mutateSession(id, session => { session.mission.result = closed('stopped'); session.mission.autoMode = 'off'; });
  tick(copy, 'm1'); copy.mission.autoMode = 'supervised';
  await app.saveSession(copy);
  let { mission } = await reread(id);
  assert.deepEqual([mission.result?.status, mission.autoMode, states(mission)], ['stopped', 'off', 'm1:done m2:pending']);
  // Ended on both sides: the end that is written down already. Once the other way round, with the stop as the later one.
  for (const [first, second] of [['stopped', 'complete'], ['complete', 'stopped']]) {
    const both = await thread(session => { session.mission = task('A', ['m1']); tick(session, 'm1'); }), mine = await reread(both);
    await app.mutateSession(both, session => { session.mission.result = closed(first); });
    mine.mission.result = closed(second); await app.saveSession(mine);
    assert.equal((await reread(both)).mission.result.status, first);
  }
  // And an end that the copy already knew can be taken back by it: the task goes on.
  copy.mission.result = null; copy.mission.autoMode = 'until-done';
  await app.saveSession(copy);
  ({ mission } = await reread(id));
  assert.deepEqual([mission.result, mission.autoMode], [null, 'until-done']);
});

test('the steps: what one side wrote counts, of two lists the later, and always the three fields together', async () => {
  const id = await thread(session => { session.mission = task('A'); app.keepTodos(session, plan('old')); }), copy = await reread(id);
  await app.cliTodoService({ sessionId: id, items: plan('from elsewhere') });
  const told = await reread(id);
  await app.saveSession(copy);
  let now = await reread(id);
  assert.deepEqual([texts(now), now.todosAt, now.todosFor], ['from elsewhere:pending', told.todosAt, 'm1']);
  await sleep(5); await app.cliTodoService({ sessionId: id, items: plan('earlier') });
  await sleep(5); tick(copy, 'm1'); app.keepTodos(copy, plan('later'));
  await app.saveSession(copy);
  now = await reread(id);
  assert.deepEqual([texts(now), now.todosFor], ['later:pending', 'm2']);
  app.keepTodos(copy, plan('earlier')); await sleep(5); await app.cliTodoService({ sessionId: id, items: plan('last') });
  await app.saveSession(copy);
  assert.equal(texts(await reread(id)), 'last:pending');
});

test('a copy is changed in place, so the driver of a task goes on with the objects it has', async () => {
  const id = await thread(session => { session.mission = task('A'); }), copy = await reread(id), mission = copy.mission, second = mission.milestones[1];
  await app.mutateSession(id, session => { tick(session, 'm2'); session.mission.autoMode = 'supervised'; });
  tick(copy, 'm1');
  await app.saveSession(copy);
  assert.equal(copy.mission, mission); assert.equal(copy.mission.milestones[1], second);
  assert.deepEqual([states(mission), mission.autoMode], ['m1:done m2:done', 'supervised']);
});

test('a save that waits in the queue does not take back what was written before its turn', async () => {
  const id = await thread(session => { session.mission = task('A'); }), copy = await reread(id);
  const other = await reread(id); tick(other, 'm2');
  const first = app.saveSession(other), head = app.changeSessionHead(id, session => { session.mission.autoMode = 'supervised'; }), second = app.saveSession(copy);
  await Promise.all([first, head, second]);
  const { mission } = await reread(id);
  assert.deepEqual([states(mission), mission.autoMode], ['m1:pending m2:done', 'supervised']);
});

test('a head that cannot be read is not written over: nobody knows what stands there', async () => {
  const id = await thread(session => { session.mission = task('A'); }), copy = await reread(id);
  await begin(id, 'B');
  global.__progressHeld = true;
  app.__eval(`{ const real = readSessionHeadText; readSessionHeadText = async function (...a) { if (__progressHeld) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return real.apply(this, a); }; }`);
  try { await assert.rejects(app.saveSession(copy), { code: 'EBUSY' }); } finally { global.__progressHeld = false; }
  assert.equal((await reread(id)).mission.goal, 'B');
  await app.saveSession(copy);
  assert.equal((await reread(id)).mission.goal, 'B');
});

for (const engine of ENGINES) test(`${engine}: a task that begins just before the last save of a turn keeps its milestones`, async () => {
  const session = await engines.thread(engine);
  const turn = await justBefore('saveTurnFinalSession', () => begin(session.id, 'B'), () => engines.run(engine, { session }));
  const { mission, kind } = await reread(session.id);
  assert.deepEqual([mission?.goal, mission && states(mission), kind], ['B', 'b1:pending b2:pending', 'mission']);
  assert.ok(turn.session.messages.some(one => one.role === 'assistant'), 'and the answer is there');
});

// The turn ticked one of two milestones. In the provider engine the model does it itself, with its own tool; the program of the other engine does it over the service.
const TICK = { milestones: [{ id: 'm1', status: 'done' }] };
const half = engine => ({ script: engine === 'provider' ? { ask: [{ name: 'mission_update', args: TICK }] } : {},
  atGate: id => (engine === 'provider' ? null : app.cliMissionService({ sessionId: id, action: 'update', patch: TICK })) });

// A stop that is on its way: it has either come to the place where it waits for the turn, or it is through.
function stopOnItsWay(id) {
  let waiting; const arrived = new Promise(resolve => { waiting = resolve; }); global.__progressWaits = waiting;
  app.__eval(`{ const real = waitMissionTurnSettled; waitMissionTurnSettled = function (...a) { waitMissionTurnSettled = real; __progressWaits(); return real.apply(this, a); }; }`);
  const reply = app.missionControlCommand(id, 'stop');
  return { reply, underWay: Promise.race([arrived, reply]) };
}
for (const engine of ENGINES) test(`${engine}: 停下 while the turn is writing itself down waits for it, and stands`, async () => {
  const session = await engines.thread(engine, one => { one.mission = task('A'); });
  let stopping, replied = 0;
  const turn = await justBefore('DeliveryHooks.capture', async () => {
    assert.equal(app.activeChildren.has(session.id), false, 'its program is gone, its last save is not made yet');
    const stop = stopOnItsWay(session.id); stopping = stop.reply.then(reply => { replied = Date.now(); return reply; });
    await stop.underWay;
  }, () => engines.run(engine, { session, ...half(engine) }));
  const reply = await stopping, { mission } = await reread(session.id);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assert.deepEqual([mission.result?.status, mission.autoMode, states(mission)], ['stopped', 'off', 'm1:done m2:pending']);
  assert.ok(replied >= turn.times.get('saveTurnFinalSession'), 'the reply came after the last save');
  assert.deepEqual([mission.result.acceptance.done, mission.result.acceptance.pending], [1, 1], 'so it counts what the turn had finished');
});

for (const engine of ENGINES) test(`${engine}: a stop that did not wait is not taken back by the end of the turn`, async () => {
  // Also when the turn had finished everything by then, which for a provider turn is written down only at its end.
  for (const ids of engine === 'provider' ? [['m1', 'm2'], ['m1']] : [['m1', 'm2']]) {
    const session = await engines.thread(engine, one => { one.mission = task('A', ids); });
    await justBefore('DeliveryHooks.capture', () => app.mutateSession(session.id, one => { one.mission.result = { status: 'stopped', finishedAt: new Date().toISOString() }; one.mission.autoMode = 'off'; }),
      () => engines.run(engine, { session, ...half(engine) }));
    const { mission } = await reread(session.id);
    assert.deepEqual([mission.result?.status, states(mission)], ['stopped', ['m1:done', 'm2:pending'].slice(0, ids.length).join(' ')]);
  }
});

test('an earlier stop is over as soon as the model goes on with the task, and the end of the turn knows it from a new one', async () => {
  const session = await engines.thread('provider', one => { one.mission = task('A', ['m1', 'm2'], { result: { status: 'stopped', finishedAt: '2026-01-01T00:00:00.000Z' } }); });
  let atGate;
  const turn = await engines.run('provider', { session, ...half('provider'), atGate: (id, live) => { atGate = live.mission.result; } });
  const { mission } = turn.session;
  assert.deepEqual([atGate, mission.result, mission.resultHistory.map(one => one.status)], [null, null, ['stopped']]);
});

test('a turn that finishes the task while it is being stopped has finished it', async () => {
  const session = await engines.thread('provider', one => { one.mission = task('A', ['m1']); });
  let stopping;
  await justBefore('DeliveryHooks.capture', async () => { const stop = stopOnItsWay(session.id); stopping = stop.reply; await stop.underWay; },
    () => engines.run('provider', { session, ...half('provider') }));
  const reply = await stopping, { mission } = await reread(session.id);
  assert.deepEqual([reply.status, reply.body.mission?.result?.status, mission.result.status, mission.resultHistory.length], [200, 'complete', 'complete', 0]);
});

for (const held of [false, true]) test(`停下 for one task does not reach another that began meanwhile${held ? ', also when only the head can be written' : ''}`, async () => {
  const id = await thread(session => { session.mission = task('A'); });
  await sleep(5);
  const reply = await justBefore('buildMissionResult', async () => {
    await begin(id, 'B');
    if (held) app.__eval(`{ const real = mutateSession; mutateSession = async function () { mutateSession = real; return { ok: false, missing: true, session: null }; }; }`);
  }, () => app.missionControlCommand(id, 'stop'));
  assert.deepEqual([reply.status, reply.body.ok, reply.body.reason, reply.body.error?.code], [409, false, 'mission_replaced', 'mission.replaced']);
  const { mission } = await reread(id);
  assert.deepEqual([mission.goal, states(mission), mission.result], ['B', 'b1:pending b2:pending', null]);
});

for (const held of [false, true]) test(`停下 keeps what was ticked while it was at work${held ? ', also when only the head can be written' : ''}`, async () => {
  const id = await thread(session => { session.mission = task('A'); });
  const reply = await justBefore('buildMissionResult', async () => {
    await app.cliMissionService({ sessionId: id, action: 'update', patch: TICK });
    if (held) app.__eval(`{ const real = mutateSession; mutateSession = async function () { mutateSession = real; return { ok: false, missing: true, session: null }; }; }`);
  }, () => app.missionControlCommand(id, 'stop'));
  const { mission } = await reread(id);
  assert.deepEqual([reply.status, states(reply.body.mission), mission.result.status, states(mission)], [200, 'm1:done m2:pending', 'stopped', 'm1:done m2:pending']);
  assert.deepEqual([mission.result.acceptance, mission.result.unfinished.map(one => one.id)], [{ total: 2, done: 1, blocked: 0, pending: 1 }, ['m2']], 'what the stop says of the task is true of it');
});

test('停下 that waits for a turn does not reach a task that began while it waited, nor does it stop a turn that is at another task already', async () => {
  const session = await engines.thread('provider', one => { one.mission = task('A'); });
  let stopping; await sleep(5);
  await justBefore('DeliveryHooks.capture', async () => { const stop = stopOnItsWay(session.id); stopping = stop.reply; await stop.underWay; await begin(session.id, 'B'); }, () => engines.run('provider', { session, ...half('provider') }));
  let reply = await stopping, { mission } = await reread(session.id);
  assert.deepEqual([reply.status, reply.body.reason, mission.goal, mission.result, mission.autoMode], [409, 'mission_replaced', 'B', null, 'off']);
  await sleep(5);
  const turn = await engines.run('provider', { session: await reread(session.id), atGate: async id => {
    reply = await justBefore('journalReadIndex', () => begin(id, 'C'), () => app.missionControlCommand(id, 'stop'));   // it has read B, and then C begins
    assert.equal(app.activeChildren.has(id), true, 'the turn goes on');
  } });
  assert.deepEqual([reply.status, turn.session.mission.goal, turn.session.mission.result, turn.result.ok !== false], [409, 'C', null, true]);
});
test('neither the turn nor the helpers nor the permissions of a later task are touched by a command for the one before', async () => {
  const touched = [], spies = ['stopMissionAgentRuns', 'revokeAllGrants', 'rewindSession'];
  global.__progressTouched = name => { touched.push(name); };
  app.__eval(`{ const was = [${spies}]; global.__progressBack = () => { [${spies}] = was; }; ${spies.map(name => `${name} = async () => { __progressTouched('${name}'); return { ok: true }; };`).join(' ')} }`);
  try {
    for (const owned of [true, false]) {
      const id = await thread(session => { session.mission = task('A'); });
      const owner = { promise: Promise.resolve(), phase: 'starting', cancel: () => touched.push('turn') };
      const reply = await justBefore('journalReadIndex', async () => {
        await sleep(5); await begin(id, 'B');
        if (owned) { app.turnSettlers.set(id, owner); app.__eval(`{ const real = readSessionHeadText; readSessionHeadText = async () => { readSessionHeadText = real; throw Object.assign(new Error('held'), { code: 'EBUSY' }); }; }`); }   // and the file is held just then
      }, () => app.missionControlCommand(id, 'stop'));
      app.turnSettlers.delete(id);
      assert.deepEqual([reply.status, (await reread(id)).mission.goal, touched], [409, 'B', []], owned ? 'its turn is getting ready' : 'its helpers run by themselves');
    }
    const id = await thread(session => { session.mission = task('A'); });
    await app.missionControlCommand(id, 'stop');
    assert.deepEqual(touched.splice(0).sort(), ['revokeAllGrants', 'stopMissionAgentRuns'], 'the control: its own are');
  } finally { global.__progressBack(); delete global.__progressTouched; }
});
test('a command knows of the later task as soon as its head is written, also when all that it had itself was the copy of the turn', async () => {
  const id = await thread(session => { session.mission = task('A'); }), given = (await reread(id)).mission.createdAt, calls = [];
  app.turnSettlers.set(id, { promise: Promise.resolve(), phase: 'starting', cancel: () => calls.push('turn') });
  let met; await sleep(5);
  await justBefore('retireBodyBackup', async () => { met = await app.settleTurnForMission(id, 'stop', given); }, () => begin(id, 'B'));
  app.turnSettlers.delete(id);
  assert.deepEqual([met, calls], ['replaced', []]);
  const other = await thread(session => { session.mission = task('A'); }), live = await reread(other);
  app.activeChildren.set(other, { session: live }); app.turnSettlers.set(other, { session: live, promise: Promise.resolve(), phase: 'running', cancel: () => calls.push('turn') });
  app.__eval(`{ const real = loadSession; loadSession = async () => { loadSession = real; return null; }; }`);
  try {
    const reply = await justBefore('journalReadIndex', async () => { await sleep(5); await begin(other, 'B'); }, () => app.missionControlCommand(other, 'stop'));
    assert.deepEqual([reply.status, live.mission.goal, live.mission.autoMode, app.activeChildren.has(other)], [409, 'B', 'off', true]);
    live.mission.autoMode = 'supervised';
  } finally { app.activeChildren.delete(other); app.turnSettlers.delete(other); }
});
test('who would go on is called off by 停下, who is only writing itself down is waited for', async () => {
  const id = await thread(session => { session.mission = task('A'); }), A = (await reread(id)).mission;
  const met = async (owner, mission = A) => {
    const calls = []; let settle; const promise = new Promise(resolve => { settle = resolve; });
    const entry = { promise, cancel: why => { calls.push(why); settle(); }, ...owner };
    app.turnSettlers.set(id, entry); if (owner.ending) setTimeout(settle, 20);
    try { const how = await app.settleTurnForMission(id, 'stop', mission.createdAt); return [how, calls.join() || (entry.noMore ? 'no more' : '')]; } finally { app.turnSettlers.delete(id); }
  };
  assert.deepEqual(await met({ phase: 'starting' }), ['settled', 'mission_stop']);
  assert.deepEqual(await met({ phase: 'running' }), ['settled', 'mission_stop'], 'its program is gone and another one is about to start, as when Claude Code begins anew');
  assert.deepEqual(await met({ phase: 'running', ending: true }), ['settled', 'no more'], 'its answer is there and stays one; only a next round would be one too many');
  assert.deepEqual([await met({ phase: 'running', source: 'mcp-consumer' }), await app.settleTurnForMission(id, 'stop', A.createdAt)], [['', ''], '']);
  assert.deepEqual(await met({ phase: 'starting' }, { ...A, createdAt: '2026-01-01T00:00:00.000Z' }), ['replaced', ''], 'it is at another task');
});

test('a thread of the steward has its task from its first day, also when the ledger is only written down now', async () => {
  const id = await thread(session => { session.kind = 'mission'; session.mission = null; app.keepTodos(session, plan('x')); });
  const reply = await justBefore('mutateSession', () => app.missionControlCommand(id, 'stop'), () => app.missionControlCommand(id, 'stop'));   // two presses, each of which begins the ledger
  const session = await reread(id);
  assert.deepEqual([reply.status, session.mission.result.status, session.mission.createdAt], [200, 'stopped', session.createdAt]);
  assert.ok(session.todosAt > session.mission.createdAt, 'so its steps are not those of an earlier task');
});
test('停下 after the last word of a turn: its answer counts as given, and no further round begins', async () => {
  for (const engine of ENGINES) {
    const session = await engines.thread(engine, one => { one.mission = task('A', ['m1', 'm2'], { autoMode: 'until-done', budget: { maxAutoTurns: 3, maxTokens: 0 } }); });
    let stopping, owner, ending;
    await justBefore('SessionExecutionHooks.endTurn', () => { owner = app.turnSettlers.get(session.id); ending = owner.ending; }, () => justBefore('DeliveryHooks.capture', async () => { const stop = stopOnItsWay(session.id); stopping = stop.reply; await stop.underWay; },
      () => engines.run(engine, { session })));
    const reply = await stopping, now = await reread(session.id);
    assert.deepEqual([reply.status, now.mission.result?.status, now.mission.spent.autoTurns, owner.cancelRequested, now.messages.at(-1).source], [200, 'stopped', 0, false, engine === 'provider' ? 'provider:fake' : now.messages.at(-1).source], engine);
    assert.notEqual(now.messages.at(-1).source, 'aborted');
    if (engine === 'provider') assert.equal(ending, true, 'it is at its end as soon as its program is, not only when the last save begins');
  }
});
test('the last milestone ticked from elsewhere while the turn writes itself down: the turn has completed the task', async () => {
  for (const engine of ENGINES) {
    const session = await engines.thread(engine, one => { one.mission = task('A'); });
    await justBefore('DeliveryHooks.capture', () => app.cliMissionService({ sessionId: session.id, action: 'update', patch: { milestones: [{ id: 'm2', status: 'done' }] } }), () => engines.run(engine, { session, ...half(engine) }));
    const { mission } = await reread(session.id);
    assert.deepEqual([states(mission), mission.result?.status], ['m1:done m2:done', 'complete'], engine);
  }
});

test('checks that were running when the task was stopped do not take the stop back', async () => {
  const id = await thread(session => { session.mission = task('A'); session.mission.milestones[0].check = { type: 'command', cmd: 'exit 1' }; });
  await justBefore('mutateSession', () => app.missionControlCommand(id, 'stop'), () => app.cliMissionService({ sessionId: id, action: 'check' }, { trusted: true }));
  const { mission } = await reread(id);
  assert.deepEqual([mission.result?.status, mission.milestones[0].lastCheck?.pass], ['stopped', false]);
});
test('the end of a task is true of its milestones as they are put together', async () => {
  const id = await thread(session => { session.mission = task('A'); tick(session, 'm1'); }), copy = await reread(id);
  tick(copy, 'm2'); copy.mission.result = { status: 'complete', finishedAt: new Date().toISOString(), acceptance: { total: 2, done: 2 } };
  await app.mutateSession(id, session => { tick(session, 'm1', 'pending'); });
  await app.saveSession(copy);
  let { mission } = await reread(id);
  assert.deepEqual([states(mission), mission.result], ['m1:pending m2:done', null], 'opened again: not complete');
  // Stopped while somebody lets it go on: "off" was what it had been, so that this alone would look like no change.
  await justBefore('buildMissionResult', () => app.mutateSession(id, session => { session.mission.autoMode = 'until-done'; }), () => app.missionControlCommand(id, 'stop'));
  ({ mission } = await reread(id));
  assert.deepEqual([mission.result.status, mission.autoMode], ['stopped', 'off']);
});
test('milestones added on both sides: no more than a task can have, and a check that the person set is not lost', async () => {
  const many = Array.from({ length: 15 }, (_, i) => 'g' + i), id = await thread(session => { session.mission = task('A', many); }), copy = await reread(id);
  const check = { type: 'file_exists', path: 'x.txt' }, add = (session, one, more = {}) => session.mission.milestones.push({ id: one, desc: one, status: 'pending', check: { type: 'none' }, evidence: '', ...more });
  await app.mutateSession(id, session => { add(session, 'both', { check }); });
  add(copy, 'both', { status: 'done' }); add(copy, 'mine');
  await app.saveSession(copy);
  // The other way round: who ticked it was first, and the check comes later.
  const other = await thread(session => { session.mission = task('A'); }), late = await reread(other);
  await app.mutateSession(other, session => { add(session, 'both', { status: 'done' }); });
  add(late, 'both', { check }); await app.saveSession(late);
  assert.deepEqual((await reread(other)).mission.milestones.slice(2).map(one => [one.id, one.status, one.check.path]), [['both', 'done', 'x.txt']]);
  const { milestones } = (await reread(id)).mission;
  assert.deepEqual([milestones.length, milestones.at(-1).id, milestones.at(-1).check.path, milestones.at(-1).status], [16, 'both', 'x.txt', 'done']);
});
test('a check that was changed while the old one was running has not passed', async () => {
  const old = { type: 'command', cmd: 'exit 0' }, change = id => app.mutateSession(id, session => { session.mission.milestones[0].check = { type: 'file_exists', path: 'nowhere.txt' }; });
  const id = await thread(session => { session.mission = task('A', ['m1']); session.mission.milestones[0].check = old; });
  await justBefore('evaluateMissionCheck', () => change(id), () => app.cliMissionService({ sessionId: id, action: 'check' }, { trusted: true }));
  const { mission } = await reread(id);
  assert.deepEqual([states(mission), mission.result, mission.milestones[0].lastCheck ?? null], ['m1:pending', null, null]);
  // The same for the driver. Its copy hears of the change at once if its turn is known to hold it, else with the next save: no matter which.
  for (const known of [true, false]) {
    const one = await driver(['m1', 'm2'], {}, old), ran = []; global.__progressRan = check => { ran.push(check.cmd || check.path); };
    app.__eval(`{ const real = evaluateMissionCheck; global.__progressBack = () => { evaluateMissionCheck = real; }; evaluateMissionCheck = function (...a) { __progressRan(a[0]); return real.apply(this, a); }; }`);
    if (known) app.turnSettlers.set(one.id, { session: one.session, promise: Promise.resolve() });
    try {
      await justBefore('evaluateMissionCheck', () => app.mutateSession(one.id, session => { for (const milestone of session.mission.milestones) milestone.check = { type: 'file_exists', path: 'nowhere.txt' }; }), () => one.go({ rounds: 1 }));
    } finally { global.__progressBack(); delete global.__progressRan; app.turnSettlers.delete(one.id); }
    const now = (await reread(one.id)).mission;
    assert.deepEqual([one.messages.length, one.said.includes('complete'), states(now), now.autoMode, now.milestones[0].check.path], [1, false, 'm1:pending m2:pending', 'supervised', 'nowhere.txt'], known ? 'known' : 'not known');
    if (known) assert.deepEqual(ran.slice(0, 2), ['exit 0', 'nowhere.txt'], 'and the second check that it runs is the new one');
  }
});

// The driver of a task by itself: go() runs it until it stops or until so many rounds have begun.
async function driver(ids = ['m1', 'm2'], more = {}, check = null) {
  const id = await thread(session => { session.mission = task('A', ids, { autoMode: 'until-done', budget: { maxAutoTurns: 5, maxTokens: 0 }, ...more }); if (check) for (const one of session.mission.milestones) one.check = check; });
  const session = await reread(id), messages = [], said = [], config = await app.readConfig();
  const go = ({ rounds = 0, alive = () => true, ...rest } = {}) => app.runMissionDriver({ session, config, emit: event => { if (event.state) said.push(event.state); }, runTurn: async text => { messages.push(text); },
    isAlive: () => alive() && messages.length < (rounds || 2), ...rest });
  return { id, session, messages, said, go };
}
const heldOnce = name => app.__eval(`{ const real = ${name}; ${name} = async function () { ${name} = real; throw Object.assign(new Error('held'), { code: 'EBUSY' }); }; }`);
test('the driver of a task stops between two checks when it is called off, and writes nothing over who has the conversation now', async () => {
  const one = await driver(['m1', 'm2'], {}, { type: 'command', cmd: 'exit 0' });
  let alive = true, checks = 0; global.__progressChecked = () => { checks += 1; };
  app.__eval(`{ const real = evaluateMissionCheck; global.__progressBack = () => { evaluateMissionCheck = real; }; evaluateMissionCheck = function (...a) { __progressChecked(); return real.apply(this, a); }; }`);
  try { await justBefore('evaluateMissionCheck', () => { alive = false; }, () => one.go({ alive: () => alive, ownsSession: () => false, executionOwner: {} })); } finally { global.__progressBack(); delete global.__progressChecked; }
  assert.deepEqual([checks, one.messages, one.said, states((await reread(one.id)).mission)], [1, [], [], 'm1:pending m2:pending']);
});
test('a later task that is to go on by itself too: the driver begins anew with it, and nothing of the one before is counted for it', async () => {
  const one = await driver(), later = autoMode => async () => { await sleep(5); await begin(one.id, 'B'); await app.mutateSession(one.id, session => { session.mission.autoMode = autoMode; }); };
  await justBefore('saveSession', later('until-done'), () => one.go({ rounds: 1 }));
  const { mission } = await reread(one.id);
  assert.deepEqual([one.messages.length, /B[\s\S]*step b1/.test(one.messages[0]), /step m1/.test(one.messages[0]), mission.goal, one.session.mission.spent.autoTurns], [1, true, false, 'B', 1]);
  const two = await driver();
  await justBefore('saveSession', async () => { await sleep(5); await begin(two.id, 'B'); }, () => two.go());
  const three = await driver(), session = three.session; let rounds = 0;
  await three.go({ getLastTokens: () => 700, runTurn: async () => { rounds += 1; await sleep(5); await begin(three.id, 'B'); session.mission = (await reread(three.id)).mission; } });
  assert.deepEqual([rounds, session.mission.goal, session.mission.spent.tokens], [1, 'B', 0]);
  assert.deepEqual([two.messages, two.said, (await reread(two.id)).mission.autoMode], [[], [], 'off'], 'and when it is not, there is no round');
});
test('the next round of the driver is about what is open by then; if nothing is, there is none', async () => {
  const some = await driver();
  await justBefore('saveSession', () => app.mutateSession(some.id, session => { tick(session, 'm1'); }), () => some.go({ rounds: 1 }));
  assert.deepEqual([some.messages.length, /step m1/.test(some.messages[0]), /step m2/.test(some.messages[0])], [1, false, true]);
  const all = await driver();
  await justBefore('saveSession', () => app.mutateSession(all.id, session => { tick(session, 'm1'); tick(session, 'm2'); }), () => all.go());
  assert.deepEqual([all.messages, all.said, (await reread(all.id)).mission.result.status, (await reread(all.id)).mission.spent.autoTurns], [[], ['complete'], 'complete', 0]);
});
test('a round that is called off at the last moment is not counted', async () => {
  const one = await driver();
  await justBefore('saveSession', () => app.cliMissionService({ sessionId: one.id, action: 'update', autoMode: 'supervised', patch: {} }, { trusted: true }), () => one.go());
  const { mission } = await reread(one.id);
  assert.deepEqual([one.messages, mission.autoMode, mission.spent.autoTurns], [[], 'supervised', 0]);
});
test('the driver says that a task is complete only when that is written down and still true', async () => {
  const held = await driver(); for (const id of ['m1', 'm2']) tick(held.session, id);
  await app.saveSession(held.session); heldOnce('whileSessionHeld');
  await held.go();
  assert.deepEqual([held.said, held.messages], [['stuck'], []]);
  const deleted = await driver(['m1']); tick(deleted.session, 'm1');
  await justBefore('saveSession', () => app.deleteSession(deleted.id), () => deleted.go());
  assert.deepEqual([deleted.said, deleted.messages], [[], []]);
  const gone = await driver(['m1']); tick(gone.session, 'm1');   // another turn has the conversation by now: what this one writes is dropped
  await gone.go({ executionOwner: {} });
  assert.deepEqual([gone.said, gone.messages, (await reread(gone.id)).mission.autoMode], [[], [], 'until-done']);
  const more = await driver(['m1']); tick(more.session, 'm1');
  await justBefore('saveSession', () => app.mutateSession(more.id, session => { session.mission.milestones.push({ id: 'm2', desc: 'step m2', status: 'pending', check: { type: 'none' }, evidence: '' }); }), () => more.go({ rounds: 1 }));
  const { mission } = await reread(more.id);
  assert.deepEqual([more.messages.length, more.said.includes('complete'), states(mission), mission.result], [1, false, 'm1:done m2:pending', null]);
});
test('a result takes a while to make up: who was stopped meanwhile, or got one milestone more, has not completed the task', async () => {
  const add = session => { session.mission.milestones.push({ id: 'm2', desc: 'step m2', status: 'pending', check: { type: 'none' }, evidence: '' }); };
  const stop = session => { session.mission.result = { status: 'stopped', finishedAt: new Date().toISOString() }; session.mission.autoMode = 'off'; };
  for (const [change, expected] of [[add, [1, '', null, 'supervised']], [stop, [0, '', 'stopped', 'off']]]) {
    const one = await driver(['m1']); tick(one.session, 'm1'); app.turnSettlers.set(one.id, { session: one.session, promise: Promise.resolve() });
    try { await justBefore('buildMissionResult', () => app.mutateSession(one.id, change), () => one.go({ rounds: 1 })); } finally { app.turnSettlers.delete(one.id); }
    const { mission } = await reread(one.id);
    assert.deepEqual([one.messages.length, one.said.filter(word => word === 'complete').join(), mission.result?.status ?? null, mission.autoMode], expected, change.name);
  }
  // The end of a turn, which makes the result up anew with its last answer.
  for (const engine of ENGINES) {
    const session = await engines.thread(engine, one => { one.mission = task('A', ['m1']); });
    await justBefore('finalizeMissionAfterTurn', () => app.__eval(`{ const real = buildMissionResult; buildMissionResult = async function (...a) { buildMissionResult = real; await __progressMore(); return real.apply(this, a); }; }`),
      () => { global.__progressMore = () => app.cliMissionService({ sessionId: session.id, action: 'update', patch: { milestones: [{ id: 'm2', desc: 'step m2' }] } }); return engines.run(engine, { session, ...half(engine) }); });
    const { mission } = await reread(session.id); delete global.__progressMore;
    assert.deepEqual([states(mission), mission.result ?? null], ['m1:done m2:pending', null], engine);
  }
});
test('the driver goes no further when it cannot write, and then does not take a later task for its own', async () => {
  const one = await driver(); heldOnce('whileSessionHeld');
  await one.go();
  assert.deepEqual([one.messages, one.said, (await reread(one.id)).mission.autoMode], [[], ['stuck'], 'supervised']);
  const other = await driver();
  await justBefore('whileSessionHeld', async () => { await sleep(5); await begin(other.id, 'B'); await app.mutateSession(other.id, session => { session.mission.autoMode = 'until-done'; }); throw Object.assign(new Error('held'), { code: 'EBUSY' }); }, () => other.go());
  const { mission } = await reread(other.id);
  assert.deepEqual([other.messages, mission.goal, mission.autoMode], [[], 'B', 'until-done']);
});
test('a conversation that had to come out of its old backup does not bring an old task back', async () => {
  const id = await thread(session => { session.mission = task('A'); }), old = JSON.parse(await app.readSessionHeadText(id));
  for (const key of ['storageVersion', 'messageCount', 'providerHistoryCount', 'bodyCommit']) delete old[key];
  await require('node:fs').promises.writeFile(app.sessionPath(id) + '.v1bak', JSON.stringify({ ...old, messages: [], providerHistory: [] }));
  app.__eval(`{ const real = saveSession; saveSession = async function () { saveSession = real; throw Object.assign(new Error('held'), { code: 'EBUSY' }); }; }`);
  const copy = await app.loadSessionV1Backup(id);
  await sleep(5); await begin(id, 'B');
  await app.saveSession(copy);
  assert.equal((await reread(id)).mission.goal, 'B');
});
test('a copy that was read while a head was being written knows that it is behind', async () => {
  const id = await thread(session => { session.mission = task('A'); });
  let copy; await justBefore('writeSessionHead', async () => { copy = await reread(id); }, () => app.changeSessionHead(id, head => { head.mission.autoMode = 'supervised'; }));
  const at = app.sessionDiskWriteSeqOf(id), head = JSON.parse(await app.readSessionHeadText(id));
  assert.deepEqual([copy.mission.autoMode, app.sessionProgress(head, copy, at).mission.autoMode], ['off', 'supervised']);
});

test('the checks of one task are not entered into another that began meanwhile', async () => {
  const id = await thread(session => { session.mission = task('A'); session.mission.milestones[0].check = { type: 'command', cmd: 'exit 0' }; });
  await sleep(5);
  const reply = await justBefore('mutateSession', () => begin(id, 'B', ['m1']), () => app.cliMissionService({ sessionId: id, action: 'check' }, { trusted: true }));
  const { mission } = await reread(id);
  assert.deepEqual([mission.goal, states(mission)], ['B', 'm1:pending']);
  assert.match(JSON.stringify(reply), /mission\.replaced/);
});

test('a list written from elsewhere during a provider turn is heard by the turn and is there after it; a later one of the turn itself wins', async () => {
  const session = await engines.thread('provider', one => { one.mission = task('A'); });
  let heard, seen;
  await engines.run('provider', { session, script: { ask: [{ name: 'todo_write', args: { items: [{ text: 'mine', status: 'pending' }] } }] }, atGate: async (id, live) => {
    await sleep(5); await app.cliTodoService({ sessionId: id, items: plan('from elsewhere') });
    heard = texts(live); seen = app.sessionProgress(JSON.parse(await app.readSessionHeadText(id)), live, app.sessionDiskWriteSeqOf(id));
  } });
  assert.deepEqual([heard, seen.todos.map(one => one.text), texts(await reread(session.id))], ['from elsewhere:pending', ['from elsewhere'], 'from elsewhere:pending']);
  await engines.run('provider', { session: await reread(session.id), script: { ask: [{ name: 'todo_write', args: { items: [{ text: 'mine again', status: 'pending' }] } }] } });
  assert.equal(texts(await reread(session.id)), 'mine again:pending');
});

test('what a page is told of a running turn: both the turn and the file, and the end of the task with its time', async () => {
  const id = await thread(session => { session.mission = task('A'); }), live = await reread(id);
  tick(live, 'm1');   // not saved yet
  const before = app.sessionDiskWriteSeqOf(id), old = JSON.parse(await app.readSessionHeadText(id));
  await app.mutateSession(id, session => { session.mission.result = { status: 'stopped', finishedAt: '2027-01-01T00:00:00.000Z', deliverableText: 'long' }; app.keepTodos(session, plan('x')); });
  const at = app.sessionDiskWriteSeqOf(id), head = JSON.parse(await app.readSessionHeadText(id)), told = app.sessionProgress(head, live, at);
  assert.deepEqual([states(told.mission), told.mission.result, told.todos.length], ['m1:done m2:pending', { status: 'stopped', finishedAt: '2027-01-01T00:00:00.000Z' }, 1]);
  assert.equal(live.mission.result ?? null, null, 'looking changes nothing');
  await app.saveSession(live);
  assert.equal(app.sessionProgress(old, live, before).todos.length, 1, 'a head read before the last save of the turn is behind it');
});

for (const engine of ENGINES) test(`${engine}: a change of the task or its steps goes out at once, also right after something that streamed past, and once`, async () => {
  const session = await engines.thread(engine, one => { one.mission = task('A'); }), sent = [];
  global.__progressSent = (name, payload) => { if (name === 'thread.live' && payload.sessionId === session.id) sent.push(name); };
  // Somebody watches, and something has only just gone out: for as long as this turn takes, whatever streams past is held back.
  app.__eval(`{ const real = eventStreamPublish; eventStreamPublish = function (...a) { __progressSent(...a); }; global.__progressBack = () => { eventStreamPublish = real; eventStreamClients.delete(__progressSent); }; eventStreamClients.add(__progressSent); eventStreamLiveLastAt.set('${session.id}', Infinity); }`);
  const items = [{ text: 'a', status: 'pending' }];
  try {
    await engines.run(engine, { session, script: engine === 'provider' ? { ask: [{ name: 'todo_write', args: { items } }, { name: 'mission_update', args: TICK }] } : {}, atGate: async id => {
      if (engine !== 'provider') { await app.cliTodoService({ sessionId: id, items }); await app.cliMissionService({ sessionId: id, action: 'update', patch: TICK }); }
      assert.equal(sent.length, 2, 'the steps, then the milestone');
      const live = app.activeChildren.get(id), at = new Date().toISOString(), one = (text, milestone) => live.onEvent({ type: 'todo', items: [{ text, status: 'pending' }], at, milestone });
      one('x', 'm1'); one('y', 'm1'); one('y', 'm2');
      assert.equal(sent.length, 5, 'changes within one millisecond are as many');
    } });
  } finally { global.__progressBack(); }
});
