'use strict';
// Plan 170, item 11: Windows does not go to sleep by itself while threads work, and may as soon as they rest. The real rules on an invented data
// folder; the helper that speaks to Windows is played here and really started in computer-awake-windows.test.js. New with 3.4: before, a night of
// rounds ended with the first sleep of the computer (there is no 13bz to load on older code, so every line is red there).
require('../lib/self-isolate-home');
const { test, before, after, afterEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { EventEmitter } = require('node:events');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-awake-')); process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const api = require('../lib/server-internals').loadServerInternals(['ComputerAwakeHooks', 'turnSettlers', 'activeAgentRuns', 'pendingPermissions', 'RUYI_EVENTS', 'schedulerRuntime', 'normalizeSchedulerTask', 'stewardArbiter',
  'createSession', 'loadSession', 'saveSession', 'readConfig', 'mutateConfig', 'normalizeConfig', 'flushWorkbenchLogs'], { withEval: true });
const { turnSettlers, activeAgentRuns, pendingPermissions, RUYI_EVENTS, schedulerRuntime: scheduler } = api;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 2000) => { for (const end = performance.now() + ms; performance.now() < end; await sleep(3)) if (what()) return true; return false; };

const helpers = [];
function helper() {
  const one = Object.assign(new EventEmitter(), { said: [], ended: false, killed: false, stdout: new EventEmitter(), kill() { this.killed = true; } });
  one.stdin = Object.assign(new EventEmitter(), { write: text => { one.said.push(text); }, end: () => { one.ended = true; } });
  helpers.push(one); return one;
}
let awake = null;
const serve = (more = {}) => (awake = api.ComputerAwakeHooks.create({ start: helper, beginMs: 20, soonMs: 2, lingerMs: 100000, ...more }));
const event = (name = 'thread.state') => RUYI_EVENTS.emit(name, { sessionId: 's' });
const begins = id => { turnSettlers.set(id, {}); event(); }, ends = id => { turnSettlers.delete(id); event(); };
const now = () => helpers.at(-1)?.said.at(-1) || '', holds = () => until(() => awake.state().held), rests = () => until(() => !awake.state().held && !awake.state().why);
const setting = change => api.mutateConfig(config => { Object.assign(config, change); });
before(async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 14, stewardEnabledV1: true, schedulerEnabledV1: true, defaultWorkspace: root, desktopMcp: { enabled: false }, autoImportClaudeCodeMcp: false }));
  await api.readConfig();
});
afterEach(async () => { awake?.stop(); awake = null; helpers.length = 0; turnSettlers.clear(); activeAgentRuns.clear(); pendingPermissions.clear(); api.stewardArbiter.queue.length = 0; scheduler.tasks = []; await setting({ keepComputerAwake: true }); });
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('[1] on as shipped; only a clear no switches it off', () => {
  const value = keepComputerAwake => api.normalizeConfig({ configSchema: 14, ...(keepComputerAwake === undefined ? {} : { keepComputerAwake }) }).config.keepComputerAwake;
  assert.deepEqual([undefined, true, 'no', 0, null, false].map(value), [true, true, true, true, true, false]);
});

test('[2] a thread runs: awake; it ends: released at once, by the same helper, and again', async () => {
  serve(); assert.ok(await rests()); assert.equal(helpers.length, 0, 'nothing is started for nothing');
  begins('a'); assert.ok(await holds()); assert.equal(now(), '1\n');
  begins('b'); ends('a'); await sleep(20); assert.equal(now(), '1\n', 'one of two still runs');
  ends('b'); assert.ok(await rests()); assert.equal(now(), '0\n');
  begins('c'); assert.ok(await holds()); assert.deepEqual([helpers.length, helpers[0].said], [1, ['1\n', '0\n', '1\n']]);
});

test('[3] work of a moment starts no helper; a helper without work for a while ends', async () => {
  serve({ beginMs: 80, lingerMs: 30 });
  begins('a'); await sleep(20); ends('a'); await sleep(100); assert.equal(helpers.length, 0);
  begins('a'); assert.ok(await holds()); ends('a'); assert.ok(await until(() => helpers[0].ended && helpers[0].killed));
  begins('a'); assert.ok(await holds()); assert.equal(helpers.length, 2, 'the next work starts a new one');
});

const logged = async kind => { await api.flushWorkbenchLogs(); return fs.readdirSync(path.join(root, 'logs')).map(name => fs.readFileSync(path.join(root, 'logs', name), 'utf8')).join('').split(`"${kind}"`).length - 1; };

test('[4] a thread that waits for the person is no work, until it is answered; a crew in the background is', async () => {
  serve(); begins('a'); assert.ok(await holds());
  pendingPermissions.set('p', { sessionId: 'a' }); event('thread.needs_you'); assert.ok(await rests()); assert.equal(now(), '0\n');
  pendingPermissions.clear(); event(); assert.ok(await holds()); ends('a'); assert.ok(await rests());
  activeAgentRuns.set('r', { run: { sessionId: 'x', status: 'running' } }); event(); assert.ok(await holds());
  activeAgentRuns.get('r').run.status = 'succeeded'; event(); assert.ok(await rests(), 'the run is over although its entry goes a moment later');
});

test('[4b] one of four helpers asks the person: the other three are work; when all four wait, nothing is', async () => {
  const nodes = [1, 2, 3, 4].map(n => ({ id: 'n' + n, status: 'running' })), permissionWaits = new Map();
  serve(); turnSettlers.set('a', {}); activeAgentRuns.set('r', { run: { id: 'r', sessionId: 'a', status: 'running', nodes }, permissionWaits }); event(); assert.ok(await holds());
  // As 08 requestDelegationPermission and 09 onPermissionWait do it: the question carries the number of the thread, the run knows the helper.
  const asks = n => { permissionWaits.set('n' + n, Date.now()); pendingPermissions.set('p' + n, { sessionId: 'a' }); event('thread.needs_you'); };
  asks(1); await sleep(40); assert.deepEqual([awake.state(), now()], [{ why: 'works', held: true }, '1\n']);
  for (const n of [2, 3, 4]) asks(n); assert.ok(await rests()); assert.equal(now(), '0\n');
  permissionWaits.delete('n2'); pendingPermissions.delete('p2'); event(); assert.ok(await holds(), 'one is answered');
});

test('[4c] a thread that waits for the folder of a thread that waits for the person is no work either', async () => {
  serve(); begins('b'); assert.ok(await holds());
  const wait = lock => { api.stewardArbiter.queue = [{ sessionId: 'b', wait: { lock } }]; event(); };
  wait({ sessionId: 'a' }); await sleep(40); assert.equal(now(), '1\n', 'the other one works, this one comes next');
  wait({ sessionId: 'a', asks: 'permission' }); assert.ok(await rests());
  api.stewardArbiter.queue = []; event(); assert.ok(await holds());
});

test('[5] the switch in the settings works at once, both ways', async () => {
  serve(); begins('a'); assert.ok(await holds());
  await setting({ keepComputerAwake: false }); assert.ok(await rests()); assert.equal(now(), '0\n');
  begins('b'); await sleep(40); assert.equal(now(), '0\n');
  await setting({ keepComputerAwake: true }); assert.ok(await holds());
});

test('[6] between two rounds: awake while a thread that the steward looks after goes on, and only then', async () => {
  const plan = (ms, more = {}) => { const made = api.normalizeSchedulerTask({ id: 'sch_round', title: '巡检', schedule: { kind: 'cron', expr: '*/30 * * * *' }, payload: { kind: 'prompt', text: '看一眼' }, ...more }, Date.now()).task; made.state.nextFireAt = new Date(Date.now() + ms).toISOString(); return made; };
  const { id } = await api.createSession({ title: '合同' }), at = new Date().toISOString();
  const thread = async change => { await api.saveSession(Object.assign(await api.loadSession(id), change)); event('schedule.changed'); };
  await thread({ turnSeq: 1, stewardWatch: true, messages: [{ role: 'user', content: '做', turnSeq: 1, createdAt: at }, { role: 'assistant', content: '第一段做完了。', turnSeq: 1, createdAt: at }], stewardLastTurn: { seq: 1, ok: true, at } });
  serve(); await sleep(60); assert.equal(awake.state().why, '', 'no round is ahead');
  const planned = async task => { scheduler.tasks = task ? [task] : []; event('schedule.changed'); };
  await planned(plan(20 * 60000)); assert.ok(await holds()); assert.equal(awake.state().why, 'round');
  await planned(plan(5 * 3600000)); assert.ok(await rests(), 'the next round is hours away');
  await planned(plan(20 * 60000, { payload: { kind: 'reminder', text: '喝水' } })); await sleep(40); assert.equal(awake.state().why, '', 'a reminder asks no model');
  await planned(plan(20 * 60000)); assert.ok(await holds());
  await thread({ stewardWatch: false }); assert.ok(await rests(), 'the person took the thread back');
  await thread({ stewardWatch: true, origin: 'schedule' }); await sleep(60); assert.equal(awake.state().why, '', 'the thread of the round itself is no reason for the next round');
  await thread({ origin: 'user' }); assert.ok(await holds());
  await setting({ stewardEnabledV1: false }); assert.ok(await rests(), 'without the steward nobody looks after it'); await setting({ stewardEnabledV1: true });
});

test('[7] a helper that cannot run is tried twice and named once in the log; the end of the program ends it', async () => {
  serve(); begins('a'); assert.ok(await holds());
  helpers[0].emit('exit', 1); assert.ok(await until(() => helpers.length === 2)); assert.equal(now(), '1\n');
  helpers[1].emit('exit', 1); await sleep(40); ends('a'); assert.ok(await rests()); begins('b'); await sleep(60); assert.equal(helpers.length, 2);
  assert.equal(await logged('computer_awake_unavailable'), 1);
  awake.stop(); serve(); assert.ok(await holds()); awake.stop();
  assert.deepEqual([helpers[2].ended, helpers[2].killed], [true, true]); event(); await sleep(40); assert.equal(helpers.length, 3, 'nothing begins after the end');
});

test('[8] helpers that ran for a long time and are ended by somebody do not use up the two tries', async () => {
  serve({ steadyMs: 30 }); begins('a'); assert.ok(await holds());
  for (let n = 1; n < 5; n++) { await sleep(50); helpers.at(-1).emit('exit', 1); assert.ok(await until(() => helpers.length === n + 1)); assert.equal(now(), '1\n'); }
  helpers.at(-1).emit('exit', 1); await sleep(40); assert.equal(helpers.length, 5, 'a second one that ends at once is not tried a third time');
});

test('[9] Windows says no although the computer has mains power: one line in the log', async () => {
  serve(); begins('a'); assert.ok(await holds()); helpers[0].stdout.emit('data', '1\r\n'); assert.equal(await logged('computer_awake_refused'), 0);
  for (const text of ['refused\r\n', 'refused\r\n']) helpers[0].stdout.emit('data', text); assert.equal(await logged('computer_awake_refused'), 1);
});
