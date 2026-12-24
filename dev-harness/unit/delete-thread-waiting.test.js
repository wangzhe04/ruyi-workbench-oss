'use strict';
// A thread that the user deleted does nothing any more, also when its turn had not begun yet (real server.js, fake provider).
//  [W1] the turn waits for a place         [W2] the turn is still being prepared
//  [W3] the thread is deleted between "the turn has read it" and "the turn is registered": deleting cannot see that turn
//  [W4] a turn for it that arrives afterwards, whoever starts it: refused, and no new thread in its place
//  [W5] cleaning up the history: what it deletes does nothing afterwards, what it spares stays
//  [N1] the name for a new thread and [M1] the look for something worth remembering, after the turn: not asked for either
//  [S1] a scheduled run of the thread, waiting for a place or working: it ends and the task is free again
// Before: the model was asked and the file was written in a thread that nobody could open.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-unit-delete-waiting-'));
const candidateServer = process.env.RUYI_TEST_SERVER_JS;
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(home, 'home'), home));
if (candidateServer) process.env.RUYI_TEST_SERVER_JS = candidateServer;
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const S = loadServerInternals([
  'createSession', 'loadSession', 'listSessions', 'deleteSession', 'bulkDeleteUnpinnedSessions', 'runSessionTurn', 'flushSessionIndex',
  'turnSettlers', 'activeChildren', 'DataBackupHooks', 'schedulerTaskAdmission', 'schedulerSaveTasks', 'schedulerRuntime', 'schedulerLoad',
  'MediaImageHooks', 'proposeMemoryFromSession', 'schedulerRunNow', 'normalizeSchedulerTask', 'stopScheduler', 'killAllMcpClients', 'flushWorkbenchLogs',
]);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, what, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) if (await check()) return;
  assert.fail('not reached: ' + what);
}
const within = (promise, what, ms = 30000) => Promise.race([promise, new Promise((_, no) => { const t = setTimeout(() => no(new Error('still going: ' + what)), ms); t.unref(); })]);
const folder = name => { const dir = path.join(home, 'work', name); fs.mkdirSync(dir, { recursive: true }); return dir; };
const listed = async id => { await S.flushSessionIndex(); return (await S.listSessions()).some(meta => meta.id === id); };

let fake = null, gate = null, aside = () => textFrames('done');   // aside: the answer to what is asked beside the turns
// "HOLD": the answer waits until the test lets it go. "WRITE <file>": the model writes that file, then says so.
const hold = () => { let open; const wait = new Promise(resolve => { open = resolve; }); gate = { wait, open }; return open; };
const askedFor = words => fake.requests.filter(request => JSON.stringify(request.body?.messages || []).includes(words)).length;
const said = (id, message, cwd, more = {}) => S.runSessionTurn({ sessionId: id, message, cwd, source: 'http', onEvent: () => {}, ...more }).then(turn => turn, error => error);
async function holdThePlace(t, name) {
  const open = hold(), cwd = folder(name), thread = await S.createSession({ title: name, cwd });
  const turn = said(thread.id, 'HOLD ' + name, cwd);
  await until(() => S.activeChildren.has(thread.id) && askedFor('HOLD ' + name) > 0, 'the first thread works');
  t.after(async () => { open(); await turn; });   // also when the test fails: the next one needs the place
  return { turn, free: open };
}

before(async () => {
  fake = await startFakeProvider({
    async handler(request) {
      if (!request.stream) return aside();
      const talk = JSON.stringify(request.messages), words = request.messages.filter(m => m.role === 'user').map(m => String(m.content)).join('\n');
      if (talk.includes('HOLD')) await gate.wait;
      const file = /WRITE (\S+)/.exec(words);
      if (file && !request.messages.some(m => m.role === 'tool')) return toolCallFrames([{ id: 'c1', name: 'file_write', args: { path: file[1], content: 'x' } }]);
      return textFrames(talk.includes('AT LENGTH') ? 'I will always answer in short sentences from now on. ' + 'So it is agreed. '.repeat(8) : 'done');
    },
  });
  folder('');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 12, permissionMode: 'bypass', defaultWorkspace: folder('default'), stewardEnabledV1: true, stewardMaxParallelThreads: 1,
    schedulerEnabledV1: true, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }] }], activeProvider: 'fake',
  }));
});
after(async () => {
  gate?.open();
  S.stopScheduler();
  S.killAllMcpClients();
  await fake.close();
  await S.flushWorkbenchLogs({ allowFailure: true });
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('[W1] deleted while its turn waits for a place: nothing is asked and nothing is written when the place is free', async t => {
  const first = await holdThePlace(t, 'one'), cwd = folder('two'), file = path.join(cwd, 'after-delete.txt').replace(/\\/g, '/');
  const thread = await S.createSession({ title: 'two', cwd }), turn = said(thread.id, 'WRITE ' + file, cwd);
  await until(() => S.turnSettlers.get(thread.id)?.phase === 'queued', 'the turn waits');
  const began = Date.now(), gone = await S.deleteSession(thread.id);
  assert.equal(gone.ok, true);
  const took = Date.now() - began;
  first.free();
  const [ended, other] = await within(Promise.all([turn, first.turn]), 'both turns');
  assert.equal(askedFor('after-delete.txt'), 0, 'the model is not asked');
  assert.equal(fs.existsSync(file), false, 'nothing is written into the folder');
  assert.equal(ended.stopped, true);
  assert.equal(other.result.ok, true, 'the thread that worked is not touched');
  assert.equal(await S.loadSession(thread.id), null);
  assert.equal(await listed(thread.id), false);
  assert.ok(took < 7000, 'the deletion does not sit out its limit of 8 s: ' + took);
});

test('[W2] deleted while its turn is still being prepared', async () => {
  const cwd = folder('three'), file = path.join(cwd, 'prepared.txt').replace(/\\/g, '/');
  const thread = await S.createSession({ title: 'three', cwd }), turn = said(thread.id, 'WRITE ' + file, cwd);
  await until(() => S.turnSettlers.has(thread.id), 'the turn is registered');
  assert.equal(S.activeChildren.has(thread.id), false, 'no engine has it yet');
  await S.deleteSession(thread.id);
  assert.equal((await within(turn, 'the turn')).stopped, true);
  assert.equal(askedFor('prepared.txt'), 0);
  assert.equal(fs.existsSync(file), false);
  assert.equal(await S.loadSession(thread.id), null);
  assert.equal(await listed(thread.id), false);
});

test('[W3] deleted after a turn has read the thread and before that turn is registered', async () => {
  const cwd = folder('four'), thread = await S.createSession({ title: 'four', cwd }), was = S.DataBackupHooks.current;
  let reached, go; const there = new Promise(resolve => { reached = resolve; }), wait = new Promise(resolve => { go = resolve; });
  S.DataBackupHooks.current = async () => { reached(); await wait; return ''; };   // files of the sentence are looked up in between
  try {
    let began = false;
    const turn = said(thread.id, 'between the two', cwd, { attachments: [{ name: 'a.txt', path: path.join(cwd, 'a.txt') }], onStart: () => { began = true; } });
    await within(there, 'the turn has read the thread');
    await S.deleteSession(thread.id);
    go();
    const refused = await within(turn, 'the turn');
    assert.equal(refused.code, 'SESSION_NOT_FOUND', String(refused.message || JSON.stringify(refused)));
    assert.equal(began, false, 'refused before the answer to the page begins, so the page keeps the words');
  } finally { S.DataBackupHooks.current = was; go(); }
  assert.equal(askedFor('between the two'), 0);
  assert.equal(await listed(thread.id), false);
});

test('[W4] a turn that arrives after the deletion is refused, and no new thread takes its place', async () => {
  const cwd = folder('five'), thread = await S.createSession({ title: 'five', cwd });
  await S.deleteSession(thread.id);
  await S.flushSessionIndex();
  const before = (await S.listSessions()).length;
  for (const source of ['http', 'scheduler', 'steward', 'agent_wake']) {
    const refused = await within(said(thread.id, 'too late', cwd, { source }), source);
    assert.equal(refused.code, 'SESSION_NOT_FOUND', source + ': ' + String(refused.message || JSON.stringify(refused)));
    assert.equal(refused.statusCode, 404);
    assert.equal(refused.apiCode, 'session.not_found', 'the page has a sentence for this code in both languages');
  }
  await S.flushSessionIndex();
  assert.equal((await S.listSessions()).length, before);
  assert.equal(askedFor('too late'), 0);
});

test('[W4] a thread that is only missing, not deleted, is still made anew for the person', async () => {
  const cwd = folder('six'), turn = await within(said('sess_never_there', 'hello again', cwd), 'the turn');
  assert.equal(turn.result?.ok, true, JSON.stringify(turn));
  assert.notEqual(turn.sessionId, 'sess_never_there');
});

test('[W5] cleaning up the history: what it deletes does nothing afterwards, what it spares is still there', async t => {
  const first = await holdThePlace(t, 'seven'), waiting = [];
  for (const name of ['eight', 'nine']) {
    const cwd = folder(name), thread = await S.createSession({ title: name, cwd });
    waiting.push({ name, id: thread.id, turn: said(thread.id, 'cleaned ' + name, cwd) });
  }
  await until(() => waiting.every(row => S.turnSettlers.get(row.id)?.phase === 'queued'), 'both wait');
  const cleaned = await within(S.bulkDeleteUnpinnedSessions({ purgeAssociated: true }), 'the cleaning', 60000);
  first.free();
  await within(Promise.all([first.turn, ...waiting.map(row => row.turn)]), 'all turns', 60000);
  for (const row of waiting) {
    const deleted = cleaned.deleted.includes(row.id);
    assert.equal(askedFor('cleaned ' + row.name) > 0, !deleted, row.name);
    assert.equal(await listed(row.id), !deleted, row.name);
  }
});

// The file of the thread is there until the deletion has waited for everything else: what looks only at the file still finds it.
function holdTheFile(t) {
  const was = S.MediaImageHooks.revokeScope;
  let go; const wait = new Promise(resolve => { go = resolve; });
  S.MediaImageHooks.revokeScope = () => wait;
  t.after(() => { go(); S.MediaImageHooks.revokeScope = was; aside = () => textFrames('done'); });
  return go;
}

test('[N1] deleted during its first turn: no name is asked for, the words of the person do not leave again', async t => {
  const open = hold(), cwd = folder('thirteen'), thread = await S.createSession({ title: '', cwd }), turn = said(thread.id, 'HOLD unnamed', cwd);
  t.after(open);
  await until(() => askedFor('HOLD unnamed') === 1, 'the turn works');
  const go = holdTheFile(t), gone = S.deleteSession(thread.id);
  assert.equal((await within(turn, 'the turn')).stopped, true);
  await sleep(500);
  assert.equal(askedFor('HOLD unnamed'), 1, 'only the turn itself was asked');
  go();
  await within(gone, 'the deletion');
});

test('[N1] deleted while the name is asked for again', async t => {
  aside = () => ({ status: 500, json: { error: { message: 'not now' } } });
  t.after(() => { aside = () => textFrames('done'); });
  const cwd = folder('fourteen'), thread = await S.createSession({ title: '', cwd });
  await within(said(thread.id, 'name me later', cwd), 'the turn');
  await until(() => askedFor('name me later') === 2, 'the first question for a name');   // the turn, then the name; the next one after 1 s
  await sleep(200);
  const go = holdTheFile(t), gone = S.deleteSession(thread.id);
  await sleep(1500);
  assert.equal(askedFor('name me later'), 2);
  go();
  await within(gone, 'the deletion');
});

test('[M1] deleted before the look for something worth remembering: the provider is not asked', async t => {
  aside = () => ({ status: 500, json: { error: { message: 'not now' } } });   // not answered, so the same turn may be looked at again
  const words = 'From now on always answer briefly, remember this. AT LENGTH';
  const cwd = folder('fifteen'), thread = await S.createSession({ title: 'fifteen', cwd });
  await within(said(thread.id, words, cwd), 'the turn');
  assert.equal((await S.proposeMemoryFromSession(thread.id)).reason, 'judge_unavailable', 'this turn is one that is looked at');
  const asked = askedFor(words), go = holdTheFile(t), gone = S.deleteSession(thread.id);
  assert.ok(asked > 1);
  assert.equal((await S.proposeMemoryFromSession(thread.id)).reason, 'session_deleted');
  assert.equal(askedFor(words), asked);
  go();
  await within(gone, 'the deletion');
});

test('[S1] a scheduled run of a deleted thread ends, and its task can run again', async t => {
  await S.schedulerLoad();
  const last = task => S.schedulerRuntime.tasks.find(row => row.id === task.id);
  async function scheduled(name, text) {
    const cwd = folder(name), thread = await S.createSession({ title: name, cwd });
    const made = S.normalizeSchedulerTask({ id: 'sch_' + name, title: name, schedule: { kind: 'daily', at: '03:00' }, payload: { kind: 'prompt', text }, target: { mode: 'existing-session', sessionId: thread.id } }, Date.now());
    assert.equal(made.ok, true, JSON.stringify(made));
    await S.schedulerTaskAdmission(async operation => { S.schedulerRuntime.tasks.push(made.task); await S.schedulerSaveTasks(operation); }, 65536);
    return { thread, task: made.task, run: S.schedulerRunNow(made.task).then(row => row, error => error) };
  }
  const first = await holdThePlace(t, 'ten'), waits = await scheduled('eleven', 'scheduled and waiting');
  await until(() => S.turnSettlers.get(waits.thread.id)?.phase === 'queued', 'the scheduled run waits');
  await S.deleteSession(waits.thread.id);
  first.free();
  await within(Promise.all([first.turn, waits.run]), 'the waiting run');
  assert.equal(askedFor('scheduled and waiting'), 0);
  assert.equal(last(waits.task).state.inFlightRunId, '');

  const open = hold(), works = await scheduled('twelve', 'HOLD scheduled and working');
  await until(() => askedFor('HOLD scheduled and working') > 0, 'the scheduled run works');
  await S.deleteSession(works.thread.id);
  open();
  await within(works.run, 'the working run');
  assert.equal(last(works.task).state.inFlightRunId, '', 'the task does not stay "running" for ever');
  assert.equal(last(works.task).state.lastResult, 'failed');
  assert.equal(await S.loadSession(works.thread.id), null);
});
