'use strict';
// What a thread is told about a job that it left running: the real end, exactly once, also when the component died, was
// restarted, forgot the job or could not be reached for a while, and nothing about a turn that was taken back.
// No turn runs here (agentAutoWake is off): the ledger of background work shows what would wake the thread.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-wake-')));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1',
  RUYI_HYPERLINK_JOB_CHECK_MS: '40', RUYI_HYPERLINK_STALE_MS: '400', RUYI_HYPERLINK_GPU_SILENCE_MS: '500', RUYI_HYPERLINK_JOB_STANDSTILL_MS: '9000' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false, agentAutoWake: false, defaultWorkspace: project };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'HyperLinkThreads', 'HyperLinkWake', 'RUNTIME', 'EventStreamHooks', 'createSession', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints',
  'turnSettlers', 'sessionPath', 'flushWorkbenchLogs']);
const link = app.RuyiHyperLink, schema = 'ruyi.hyperlink.v1', server = 'toolbox-kimodo';
app.RUNTIME.token = 'test';
after(async () => { app.RUNTIME.token = ''; app.mcpClients.clear(); await sleep(120); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), jobOf = name => sha(name).slice(0, 32), sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const value = await check(); if (value) return value; } throw Error('waited in vain: ' + check); };

const fileOf = id => path.join(engine, 'studio', 'jobs', id, 'status.json');
const write = (id, status) => { fs.mkdirSync(path.dirname(fileOf(id)), { recursive: true }); fs.writeFileSync(fileOf(id), JSON.stringify(status)); };
const stored = id => { try { return JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); } catch { return null; } };
function finish(id) {
  const file = 'jobs/' + id + '/motion.npz', bytes = Buffer.from('npz ' + id);
  fs.mkdirSync(path.dirname(fileOf(id)), { recursive: true });
  fs.writeFileSync(path.join(engine, 'studio', file), bytes);
  write(id, { ok: true, id, state: 'done', files: [file], rlink: { schema, profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, skeleton: 'somaskel77', bytes: bytes.length, sha256: sha(bytes) }] } });
}
let calls, says;
function connect() {
  const client = { id: server, tools: ['motion_compose', 'kimodo_review', 'kimodo_status', 'kimodo_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    async callTool(name, args) {
      calls.push(name);
      if (['motion_compose', 'kimodo_review'].includes(name)) { write(args.job, { id: args.job, state: 'running', stage: 'queued' }); return { ok: true, id: args.job, state: 'running', stage: 'queued' }; }
      return says ? says(args.id) : { ok: true, ...(stored(args.id) || { ok: false, text: 'No job has this ID. Nothing was submitted under it.' }) };
    } };
  app.mcpClients.set(server, client);
  app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
  return client;
}
function register() {
  fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
  app.invalidateToolboxCache();
}
beforeEach(() => { calls = []; says = null; register(); connect(); });
async function thread(turnSeq = 1) {
  const session = await app.createSession({ title: 'wake', cwd: project });
  session.turnSeq = turnSeq;
  return { session, config, workingDir: project, canPoll: () => true };
}
const call = (ctx, toolName, args) => link.call(app.mcpClients.get(server), { serverId: server, toolName }, { rlinkWait: 0, ...args }, ctx);
const news = async ctx => (await app.EventStreamHooks.pendingAgentWakeJobs(ctx.session)).map(row => ({ id: row.id, status: row.status, ...JSON.parse(row.output) }));
const waits = ctx => link.openJobs(ctx.session.id).length, record = async (ctx, id) => (await link.inspect({ action: 'list' }, ctx, config)).items.find(row => row.jobId === id);

test('the end of a job is told once, with the checked record', async () => {
  const ctx = await thread(), id = jobOf('plain');
  await call(ctx, 'motion_compose', { job: id });
  assert.equal(waits(ctx), 1);
  finish(id);
  const [told] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([told.status, told.state, told.files, told.component], ['succeeded', 'done', 1, 'motion']);
  assert.equal((await record(ctx, id)).state, 'done');
  await sleep(200);
  assert.deepEqual([waits(ctx), (await news(ctx)).length, calls.filter(name => name === 'motion_compose').length], [0, 1, 1]);
});

test('two rounds at the same time do not tell the same end twice', async () => {
  const ctx = await thread(), id = jobOf('twice');
  await call(ctx, 'motion_compose', { job: id });
  finish(id);
  await Promise.all([app.HyperLinkWake.look(), app.HyperLinkWake.look(), app.HyperLinkWake.look()]);
  await until(async () => (await news(ctx)).length);
  await sleep(400);
  assert.equal((await news(ctx)).length, 1);
});

test('a worker that died is found out, although its state file goes on saying that it runs', async () => {
  const ctx = await thread(), id = jobOf('dead');
  await call(ctx, 'motion_compose', { job: id });
  says = () => ({ ok: true, id, state: 'failed', code: 'motion.worker_stopped', error: 'The worker stopped.' });
  const [told] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([told.status, told.state, (await record(ctx, id)).state, waits(ctx)], ['failed', 'failed', 'failed', 0]);
});

test('a job that the component does not know any more ends the wait and the record', async () => {
  const ctx = await thread(), id = jobOf('gone');
  await call(ctx, 'motion_compose', { job: id });
  fs.rmSync(path.dirname(fileOf(id)), { recursive: true });
  const [told] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([told.status, (await record(ctx, id)).state, waits(ctx)], ['unknown', 'unknown', 0]);
  // Should it turn up again, its answer still counts.
  finish(id);
  await call(ctx, 'kimodo_status', { id });
  assert.equal((await record(ctx, id)).state, 'done');
});

test('while the component is away its file is believed, then the thread hears that there is no answer, and later the real end', async () => {
  const ctx = await thread(), id = jobOf('away');
  await call(ctx, 'motion_compose', { job: id });
  app.mcpClients.clear();
  await sleep(1200);
  assert.deepEqual([waits(ctx), await news(ctx)], [1, []], 'the file says running, that is an answer for longer than the silence limit');
  const [first] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([first.status, first.state, waits(ctx)], ['unknown', 'unknown', 0]);
  // The thread was told, asks again and waits once more.
  ctx.session.backgroundJobSeen = [first.id];
  connect(); write(id, { id, state: 'running', stage: 'exporting' });
  assert.equal((await call(ctx, 'kimodo_status', { id })).pending, true);
  assert.equal(waits(ctx), 1);
  finish(id);
  const [second] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([second.status, second.state], ['succeeded', 'done'], 'the real end is news of its own');
  assert.notEqual(second.id, first.id);
});

test('a component that is there and only answers with errors is no answer either', async () => {
  const ctx = await thread(), id = jobOf('errors');
  await call(ctx, 'motion_compose', { job: id });
  says = () => ({ ok: false, text: 'Job identity mismatch' });
  const [told] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([told.status, told.state, (await record(ctx, id)).state, waits(ctx)], ['unknown', 'unknown', 'running', 0]);
});

test('a worker that waits in line behind a stuck job does not keep the thread for ever by writing the same words', async () => {
  const ctx = await thread(), id = jobOf('line');
  await call(ctx, 'motion_compose', { job: id });
  const writing = setInterval(() => write(id, { id, state: 'running', stage: 'queued (1 ahead)' }), 100);
  try {
    const since = Date.now(), [told] = await until(async () => (await news(ctx)).length && await news(ctx));
    assert.ok(Date.now() - since > 6000, 'not before its time');
    assert.deepEqual([told.status, told.state, waits(ctx)], ['unknown', 'running', 0]);
  } finally { clearInterval(writing); }
});

test('nothing about a turn that was taken back, but the job of an earlier turn is still told', async () => {
  const ctx = await thread(3), early = jobOf('early'), late = jobOf('late');
  await call({ ...ctx, session: { ...ctx.session, turnSeq: 2 } }, 'motion_compose', { job: early });
  await call(ctx, 'motion_compose', { job: late });
  await call(ctx, 'kimodo_status', { id: early });
  assert.equal(waits(ctx), 2);
  app.EventStreamHooks.onSessionRewound({ sessionId: ctx.session.id, discardedTurnSeqs: new Set([3]) });
  assert.deepEqual(link.openJobs(ctx.session.id).map(job => job.jobId), [early]);
  finish(early); finish(late);
  await until(async () => (await news(ctx)).length);
  await sleep(200);
  assert.deepEqual((await news(ctx)).map(row => row.job), [early]);
  assert.deepEqual(link.takeResults(ctx.session.id).map(row => row.jobId), [early]);
  // After a restart this process knows the job only by a question. Taking back that question does not take back the job.
  const again = await thread(5), old = jobOf('before the restart');
  write(old, { id: old, state: 'running', stage: 'exporting' });
  await call(again, 'kimodo_status', { id: old });
  app.EventStreamHooks.onSessionRewound({ sessionId: again.session.id, discardedTurnSeqs: new Set([5]) });
  assert.equal(waits(again), 1);
  app.HyperLinkThreads.settle(again.session.id, 'motion', old);
});

test('nobody is told while a turn runs, after the thread is gone or when the component is', async () => {
  const ctx = await thread(), id = jobOf('busy'), sid = ctx.session.id;
  app.turnSettlers.set(sid, {});
  await call(ctx, 'motion_compose', { job: id });
  finish(id);
  await sleep(250);
  assert.deepEqual([waits(ctx), await news(ctx), calls.includes('kimodo_status')], [1, [], false]);
  app.turnSettlers.delete(sid);
  await until(async () => (await news(ctx)).length === 1);
  const removed = await thread();
  await call(removed, 'motion_compose', { job: jobOf('removed') });
  fs.rmSync(path.join(components, 'kimodo.json')); app.invalidateToolboxCache();
  await until(() => !waits(removed));
  assert.deepEqual(await news(removed), []);
  register(); connect();
  const deleted = await thread(), other = jobOf('deleted');
  await call(deleted, 'motion_compose', { job: other });
  fs.rmSync(app.sessionPath(deleted.session.id));
  finish(other);
  await until(() => !waits(deleted));
  assert.deepEqual(await news(deleted), []);
});

test('a process that only serves the tools of a command-line engine wakes nobody', async () => {
  app.RUNTIME.isMcpChild = true;
  try {
    const ctx = await thread(), id = jobOf('child');
    await call(ctx, 'motion_compose', { job: id });
    finish(id);
    await sleep(250);
    assert.deepEqual([waits(ctx), await news(ctx)], [1, []]);
    app.HyperLinkThreads.settle(ctx.session.id, 'motion', id);
  } finally { app.RUNTIME.isMcpChild = false; }
});

test('a job that leaves nothing to open is no work, neither while it runs nor when it has ended', async () => {
  const ctx = await thread(), id = jobOf('film');
  await call(ctx, 'kimodo_review', { job: id });
  write(id, { id, state: 'failed', error: 'Out of memory.' });
  const [told] = await until(async () => (await news(ctx)).length && await news(ctx));
  assert.deepEqual([told.status, link.takeResults(ctx.session.id)], ['failed', []], 'the thread hears it, the card does not show it');
});

test('an end that comes after its turn is written into the next summary, whatever it was', async () => {
  const ctx = await thread(), id = jobOf('failed later');
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual(link.takeResults(ctx.session.id).map(row => [row.state, row.late]), [['running', false]]);
  write(id, { id, state: 'failed', error: 'Out of memory.' });
  await until(async () => (await news(ctx)).length);
  assert.deepEqual(link.takeResults(ctx.session.id).map(row => [row.state, row.late]), [['failed', true]]);
});
