'use strict';
// Plan 170, item 10: a regular look is done by the steward itself. Before, a scheduled look first asked the steward where it should run, then ran
// in a thread, and the thread woke the steward once more: two wakes and a turn of a thread for one look.
//
// A task can carry a mark for it (06j target.steward). When it is due, 13s opens no thread; 13t schedulerStewardLook wakes the steward once, as a
// wake that nobody attends. The real files, the real turn of the steward; only the model is played (lib/steward-restart-world).
const { test: run, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
process.env.WCW_SCHEDULER_TICK_MS = '300000';
const world = require('../lib/steward-restart-world'), { textFrames } = require('../lib/fake-openai-provider');
const CLOCK = path.join(world.HOME, 'clock.txt'), HALF_HOURLY = { kind: 'cron', expr: '*/30 * * * *' }, TEXT = '看一眼三条线程走到哪了，有卡住的就告诉我。';
const test = (name, work) => run(name, { timeout: 30000 }, work);           // a look that waits for ever is red, too
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const found = await what(); if (found) return found; } return null; };
const attended = extra => ({ trigger: 'user', session: { id: 'steward', kind: 'steward', providerHistory: [] }, ...extra });
const rows = file => { try { return fs.readFileSync(path.join(world.HOME, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const runs = task => rows('scheduler/fires-v1.ndjson').filter(row => row.taskId === task.id), ended = task => runs(task).filter(row => row.phase === 'reconciled').map(row => [row.outcome, row.error || '']);
const onDisk = id => JSON.parse(fs.readFileSync(path.join(world.HOME, 'scheduler', 'tasks-v1.json'), 'utf8')).tasks.find(task => task.id === id);
const threads = () => fs.readdirSync(path.join(world.HOME, 'sessions')).filter(name => name.startsWith('sess_')).length;
const notices = () => world.inbox().filter(row => row.payload.source === 'scheduler').map(row => [row.payload.notice, row.payload.reason || '']);
const talk = async () => (await app.loadSession('steward'))?.messages || [];
const wakes = async task => (await talk()).filter(row => row.role === 'user' && row.meta?.origin === 'inbox' && row.content.includes(task.id));
let app, heard = [], play = null;

async function made(title, more = {}) {
  const reply = await app.StewardHooks.scheduleCreate({ title, schedule: HALF_HOURLY, payload: { kind: 'prompt', text: TEXT }, target: { mode: 'new-session', steward: true }, ...more }, attended());
  assert.equal(reply.ok, true, JSON.stringify(reply));
  return app.schedulerRuntime.tasks.find(task => task.id === reply.task.id);
}
const due = (task, mode = 'ontime') => app.schedulerFireOnce(task, mode, Date.parse(task.state.nextFireAt));
// The routes as the server calls them, without a port.
async function http(method, route, body) {
  const { Readable } = require('node:stream'), req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: route, headers: { 'content-type': 'application/json' } });
  const out = { status: 0, text: '' }, res = { writableEnded: false, setHeader() {}, getHeader() {}, on() {}, writeHead(status) { out.status = status; return res; }, write(text) { out.text += text; }, end(text) { out.text += text || ''; res.writableEnded = true; } };
  await app.handleSchedulerApiRoutes(req, res, route); return { status: out.status, body: JSON.parse(out.text) };
}

before(async () => {
  await world.open({ schedulerEnabledV1: true, stewardWorkspaceRoot: path.join(world.HOME, 'Ruyi') });
  const usual = () => textFrames(JSON.stringify({ say: '看过了。', why: '巡检', acts: [], actions: [] }));
  world.answer = req => { heard.push(req.messages); const own = play && play(req); return own && own.then ? own.then(reply => reply || usual()) : own; };
  app = await world.start();
});
beforeEach(async () => {
  heard = []; play = null; world.down = false; delete process.env.WCW_SCHEDULER_TIMEOUT_MS; delete process.env.WCW_SCHEDULER_CLOCK_FILE;
  if (app.schedulerRuntime.loaded) for (const task of [...app.schedulerRuntime.tasks]) await http('DELETE', '/api/scheduler/tasks/' + task.id);
  app.stewardRunnerRuntime.queue = []; app.stewardRunnerRuntime.turns = []; app.stewardRunnerRuntime.stopped = false; app.stewardRunnerRuntime.retryAt = 0;
});
after(() => world.close());

test('[1] a look that is due is one turn of the steward and no thread; it hears every word that was written for it', async () => {
  const text = '第一条要求。' + '看各条线程，'.repeat(560) + '最后一条要求：别漏了报销那条。';
  const task = await made('半小时巡检', { payload: { kind: 'prompt', text } }), before = threads(), at = task.state.nextFireAt;
  assert.equal(await due(task), 'succeeded');
  assert.equal(heard.length, 1, 'one question to one model'); assert.equal(threads(), before, 'no thread');
  const [wake, ...more] = await wakes(task);
  assert.deepEqual(more, []); assert.ok(wake.content.includes(text), 'all of it: ' + wake.content.length);
  assert.deepEqual([wake.meta.origin, (await talk()).at(-1).steward.trigger.kind], ['inbox', 'inbox'], 'not a word of the person');
  assert.deepEqual(ended(task), [['succeeded', '']]); assert.deepEqual(runs(task).map(row => row.phase), ['registered', 'dispatched', 'reconciled']);
  assert.ok(runs(task).every(row => !row.sessionId)); assert.ok(runs(task).at(-1).costTokens > 0, 'what it cost is written down');
  assert.deepEqual([task.state.lastResult, task.state.inFlightRunId, task.state.runsToday.count, Date.parse(task.state.nextFireAt) >= Date.parse(at)], ['succeeded', '', 1, true]);
  assert.deepEqual(app.stewardRunnerRuntime.queue, []); assert.deepEqual(notices(), []);
});

test('[2] it gives no right that a wake has not: what a wake may only propose, a look may only propose', async () => {
  const task = await made('会动手的巡检'), answers = {}, { StewardHooks: H } = app;
  play = async () => {                                                        // the tools are called while its turn runs
    const ctx = { session: { id: 'steward', kind: 'steward', providerHistory: [] } };   // a call of the model: it brings no trigger of its own
    answers.create = await H.scheduleCreate({ title: '又一条', schedule: HALF_HOURLY, payload: { kind: 'prompt', text: '做' } }, ctx);
    answers.remove = await H.scheduleDelete({ id: task.id }, ctx);
    answers.again = await H.scheduleRunNow({ id: task.id }, ctx);
    answers.setting = await H.configSet({ patch: { permissionMode: 'auto' }, userQuote: TEXT }, ctx);
    return null;
  };
  assert.equal(await due(task), 'succeeded');
  assert.deepEqual([answers.create.error, answers.create.reason, answers.remove.error, answers.again.error, answers.setting.error], ['propose_required', 'unattended', 'propose_required', 'propose_required', 'propose_required']);
  assert.deepEqual([ended(task).length, app.schedulerRuntime.tasks.length], [1, 1]);
});

test('[3] while the person talks it waits; his word goes first, also in the middle of a look, and the look is done once afterwards', async () => {
  const task = await made('排队的巡检'); let free, answered = [];
  const held = new Promise(resolve => { free = resolve; });
  play = async req => { const said = String(req.messages.findLast(row => row.role === 'user').content); answered.push(said.includes(task.id) ? 'look' : said.includes('慢慢说') ? 'slow' : 'word'); if (said.includes('慢慢说')) await held; return null; };
  const slow = app.runStewardTurn({ trigger: 'user', message: '慢慢说' }); assert.ok(await until(() => answered.length === 1));
  const looking = due(task); await sleep(700); assert.deepEqual(answered, ['slow'], 'it waits');
  assert.deepEqual(runs(task).map(row => row.phase), ['registered'], 'and nothing says that it has begun');
  free(); assert.equal((await slow).ok, true); assert.equal(await looking, 'succeeded'); assert.deepEqual(answered, ['slow', 'look']);

  let stuck = true; answered = [];
  play = async req => { const mine = String(req.messages.findLast(row => row.role === 'user').content).includes(task.id); answered.push(mine ? 'look' : 'word'); if (mine && stuck) { stuck = false; await new Promise(resolve => setTimeout(resolve, 60000)); } return null; };
  const second = due(task); assert.ok(await until(() => answered.length === 1));
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '先回答我' })).ok, true);
  assert.equal(await second, 'succeeded'); assert.deepEqual(answered, ['look', 'word', 'look']);
  assert.equal(app.stewardRunnerRuntime.queue.length, 0, 'it is not left in the inbox for a third time'); assert.deepEqual(ended(task).at(-1), ['succeeded', '']);
});

test('[4] at the limit for costs, or with the steward switched off, it did not run: the history says why, the person is told once', async () => {
  const task = await made('花费到顶的巡检'), spend = value => app.mutateConfig(config => { config.stewardMaxCostPerDay = value; });
  const before = notices().length, at = new Date().toISOString(), usage = path.join(world.HOME, 'usage'); fs.mkdirSync(usage, { recursive: true });
  fs.appendFileSync(path.join(usage, at.slice(0, 7) + '.jsonl'), JSON.stringify({ ts: at, kind: 'aux', note: 'steward', provider: 'fake', model: 'm', inTok: 1, outTok: 1, cost: 5, currency: 'CNY' }) + '\n');
  await spend(4);
  try {
    assert.equal(await due(task), 'skipped'); assert.equal(await due(task), 'skipped');
    assert.deepEqual(ended(task), [['skipped', 'steward_cost'], ['skipped', 'steward_cost']]); assert.equal(heard.length, 0);
    assert.deepEqual([task.state.runsToday.count, task.state.consecutiveFailures, task.state.enabled], [0, 0, true]);
    assert.deepEqual((await until(() => notices().length > before) && notices()).slice(before), [['not_looked', 'steward_cost']]);
    const told = world.inbox().at(-1).payload; assert.match(told.summary, /花费到顶的巡检.*没有跑.*花费/); assert.equal(told.wake, true);
  } finally { await spend(0); }
  assert.equal(await due(task), 'succeeded', 'and then it goes on');
  app.StewardHooks.stopRunner(); assert.equal(await due(task), 'skipped'); app.stewardRunnerRuntime.stopped = false;
  await app.mutateConfig(config => { config.stewardEnabledV1 = false; });
  try { assert.equal(await due(task), 'skipped'); } finally { await app.mutateConfig(config => { config.stewardEnabledV1 = true; }); }
  assert.deepEqual(ended(task).slice(-2), [['skipped', 'steward_off'], ['skipped', 'steward_off']]);
});

test('[5] the model cannot be reached: the look is tried again and done once when it answers; nothing of the tries stays, nothing is counted', async () => {
  const task = await made('巡检断线'), lines = (await talk()).length, turns = () => app.stewardRunnerRuntime.turns.length;
  world.down = true; const looking = due(task);
  assert.ok(await until(() => heard.length === 1)); await until(() => !app.stewardRunnerRuntime.inflight);
  assert.deepEqual([(await talk()).length, turns(), app.stewardRunnerRuntime.queue.length], [lines, 0, 0]);
  world.down = false; assert.equal((await app.runStewardTurn({ trigger: 'user', message: '你在吗' })).ok, true);   // his word was answered: no need to wait any longer
  assert.equal(await looking, 'succeeded'); assert.deepEqual([(await wakes(task)).length, ended(task)], [1, [['succeeded', '']]]);

  process.env.WCW_SCHEDULER_TIMEOUT_MS = '300'; world.down = true; const before = notices().length;
  for (let night = 0; night < 4; night++) assert.equal(await due(task), 'skipped');
  assert.deepEqual([ended(task).at(-1), task.state.enabled, task.state.consecutiveFailures], [['skipped', 'steward_model'], true, 0], 'a night without a line does not switch it off');
  assert.deepEqual((await until(() => notices().length > before) && notices()).slice(before), [['not_looked', 'steward_model']], 'told once, not every half hour');
  world.down = false; assert.equal((await world.handle(app)).ok, true); assert.match(String(heard.at(-1).findLast(row => row.role === 'user').content), /巡检断线.*没有跑/, 'when the model is back the steward hears that one was missed');
});

test('[6] what the model refuses is a failure and told; three of them switch the task off, as with every task', async () => {
  const task = await made('被拒的巡检'), before = notices().length; play = () => ({ status: 400, json: { error: { message: 'data_inspection_failed: content policy' } } });
  for (let i = 0; i < 3; i++) assert.equal(await due(task), 'failed');
  assert.deepEqual([task.state.enabled, app.stewardRunnerRuntime.alone.size, app.stewardRunnerRuntime.suspects.length], [false, 0, 0], 'it is not mixed up with the notices of the inbox');
  assert.deepEqual((await until(() => notices().length === before + 3) && notices()).slice(before).map(row => row[0]), ['failed', 'failed', 'tripped']);
});

test('[7] two looks at the clock in the same moment start it once; the turns of an hour are used up: it waits, then says so', async () => {
  const task = await made('同一刻的巡检'), at = Date.parse(task.state.nextFireAt);
  fs.writeFileSync(CLOCK, String(at + 1000)); process.env.WCW_SCHEDULER_CLOCK_FILE = CLOCK;
  await Promise.all([app.schedulerTick(), app.schedulerTick()]); await app.schedulerTick();
  assert.ok(await until(() => ended(task).length)); await app.schedulerTick(); await sleep(100);
  assert.deepEqual([ended(task), heard.length], [[['succeeded', '']], 1]);

  process.env.WCW_SCHEDULER_TIMEOUT_MS = '700'; app.stewardRunnerRuntime.turns = Array(200).fill(Date.now());
  assert.equal(await due(task), 'skipped'); assert.deepEqual([ended(task).at(-1), heard.length], [['skipped', 'steward_busy'], 1]);
});

test('[8] paused, removed or switched off while it waits: it does not run', async () => {
  const task = await made('撤回的巡检'); let free; const held = new Promise(resolve => { free = resolve; }); play = async () => { await held; return null; };
  const slow = app.runStewardTurn({ trigger: 'user', message: '占着' }); assert.ok(await until(() => heard.length === 1)); play = null;
  const looking = due(task); await sleep(50); assert.equal((await http('PATCH', '/api/scheduler/tasks/' + task.id, { enabled: false })).status, 200);
  assert.equal(await looking, 'skipped'); assert.deepEqual(ended(task), [['skipped', 'withdrawn']]); free(); await slow; assert.equal(heard.length, 1);
});

test('[8b] the person stops the steward in the middle of a look: it is over, and nobody starts it again; a backup need not wait for a look that waits', async () => {
  const task = await made('按停的巡检'), before = notices().length; play = () => new Promise(() => {});
  const looking = due(task); assert.ok(await until(() => heard.length === 1)); await until(() => app.stopSession('steward', 'user'));
  assert.equal(await looking, 'failed'); play = null; await sleep(700);
  assert.deepEqual([ended(task), heard.length, app.stewardRunnerRuntime.queue.length, notices().length], [[['failed', 'stopped']], 1, 0, before]);

  world.down = true; const waiting = due(task); assert.ok(await until(() => heard.length === 2)); await until(() => !app.stewardRunnerRuntime.inflight);
  const lease = app.WorkDataMaintenanceHooks.begin();
  try { assert.equal(await waiting, 'skipped'); assert.deepEqual(ended(task).at(-1), ['skipped', 'steward_model']); } finally { lease.resume(); }
});

test('[9] asked for by the person in his talk: the steward does not wait for itself, the look comes right after its answer', async () => {
  const task = await made('现在就看的巡检'), inside = new (require('node:async_hooks').AsyncLocalStorage)(), said = []; let reply = null;
  const off = app.RUYI_EVENTS.subscribe(name => { if (name === 'steward.say') said.push(inside.getStore() || 'nobody'); });
  play = async req => { if (reply || !String(req.messages.findLast(row => row.role === 'user').content).includes('现在就巡检')) return null; reply = await inside.run('his turn', () => app.StewardHooks.scheduleRunNow({ id: task.id, note: '重点看报销' }, { session: { id: 'steward', kind: 'steward', providerHistory: [] } })); return null; };
  const started = Date.now(); assert.equal((await app.runStewardTurn({ trigger: 'user', message: '现在就巡检一次' })).ok, true);
  assert.ok(Date.now() - started < 5000); assert.deepEqual([reply.ok, reply.started, reply.outcome], [true, true, undefined], JSON.stringify(reply));
  assert.match(reply.note, /note.*没有用上/, 'what it added is not in the look, and it is told so');
  assert.ok(await until(() => ended(task).length)); assert.deepEqual([ended(task), (await wakes(task)).length, runs(task)[0].mode], [[['succeeded', '']], 1, 'manual']);
  if (typeof off === 'function') off();
  assert.deepEqual(said, ['nobody', 'nobody'], 'the look carries nothing of his turn with it: not its privacy scope, not its folder');
});

test('[10] a task that exists stays what it is: no edit gives it the mark; an edit of a marked one keeps it, and the person can take it off', async () => {
  const plain = (await http('POST', '/api/scheduler/tasks', { title: '老任务', schedule: HALF_HOURLY, payload: { kind: 'prompt', text: '做' }, target: { mode: 'new-session', tier: 'fast' } })).body.task;
  const edited = await http('PATCH', '/api/scheduler/tasks/' + plain.id, { target: { mode: 'new-session', steward: true } });
  assert.deepEqual([edited.status, edited.body.task.target, onDisk(plain.id).target], [200, { mode: 'new-session' }, { mode: 'new-session' }]);
  const look = (await http('POST', '/api/scheduler/tasks', { title: '网页上建的', schedule: HALF_HOURLY, payload: { kind: 'prompt', text: '看' }, target: { mode: 'new-session', steward: true, fresh: true, tier: 'fast' } })).body.task;
  assert.deepEqual(look.target, { mode: 'new-session', steward: true }, 'nothing about threads, for there is none');
  assert.deepEqual((await http('PATCH', '/api/scheduler/tasks/' + look.id, { title: '改个名字', target: { mode: 'new-session', steward: true } })).body.task.target, { mode: 'new-session', steward: true });
  assert.deepEqual((await http('PATCH', '/api/scheduler/tasks/' + look.id, { target: { mode: 'new-session' } })).body.task.target, { mode: 'new-session' });
  for (const [payload, target] of [[{ kind: 'reminder', text: '喝水' }, { mode: 'new-session', steward: true }], [{ kind: 'prompt', text: '做' }, { mode: 'existing-session', sessionId: 'sess_a', steward: true }]])
    assert.equal((await http('POST', '/api/scheduler/tasks', { title: 'x', schedule: HALF_HOURLY, payload, target })).body.task.target.steward, undefined);
  const { reply } = { reply: await app.StewardHooks.scheduleCreate({ title: '说清楚', schedule: HALF_HOURLY, payload: { kind: 'prompt', text: '看' }, target: { mode: 'new-session', steward: true }, tier: 'fast', permissionMode: 'auto' }, attended()) };
  assert.equal(reply.task.bySteward, true); assert.match(reply.notes.join('\n'), /不开线程.*tier.*permissionMode/); assert.equal(onDisk(reply.task.id).target.steward, true);
});

test('[11] what 3.3 finds in the file is a task of a kind it knows: the mark is one more word beside the ones it reads', async () => {
  const task = onDisk((await made('退回旧版的巡检')).id);
  assert.deepEqual([task.schema, task.payload, task.target], [1, { kind: 'prompt', text: TEXT }, { mode: 'new-session', steward: true }]);
});

test('[12] the program ends while a look waits for the steward: nothing is called done, and after the start it runs once', async () => {
  const task = await made('关掉时的巡检'), id = task.id; let free; const held = new Promise(resolve => { free = resolve; }); play = async () => { await held; return null; };
  await app.startScheduler(world.config);
  const slow = app.runStewardTurn({ trigger: 'user', message: '占着' }); assert.ok(await until(() => heard.length === 1)); play = null;
  const looking = due(task).then(() => 'settled', error => error.code); assert.ok(await until(() => runs(task).length));    // written down, and not one look at the steward yet
  app.StewardHooks.stopInbox({ closing: true }); app.stopScheduler(); free(); await slow;
  assert.equal(await looking, 'SCHEDULER_OUTCOME_UNCERTAIN'); assert.deepEqual([ended(task), onDisk(id).state.inFlightRunId !== ''], [[], true], 'it stays open in the books');
  const at = Date.parse(onDisk(id).state.nextFireAt); fs.writeFileSync(CLOCK, String(at + 60000)); process.env.WCW_SCHEDULER_CLOCK_FILE = CLOCK;
  heard = []; app = await world.start(); await app.startScheduler(world.config);
  assert.ok(await until(() => runs({ id }).filter(row => row.phase === 'reconciled').length === 2)); await app.schedulerTick(); await sleep(100);
  assert.deepEqual([ended({ id }), heard.length], [[['skipped', 'not_started'], ['succeeded', '']], 1]); app.stopScheduler();
});
