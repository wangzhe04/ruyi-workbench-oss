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
const app = loadServerInternals(['RuyiHyperLink', 'HyperLinkThreads', 'HyperLinkWake', 'RUNTIME', 'EventStreamHooks', 'createSession', 'buildTurnSummary', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints',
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
  ctx.session.backgroundJobSeen = (await news(ctx)).map(row => row.id);
  assert.deepEqual((await link.takeResults(ctx.session)).links.map(row => row.jobId), [early]);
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
  // Such a process is one from its start. Here the look that an earlier test set the clock for must be over first.
  for (const job of app.HyperLinkThreads.jobs()) app.HyperLinkThreads.settle(job.thread, job.module.id, job.id);
  await sleep(300);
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
  assert.deepEqual([told.status, await endTurn(ctx)], ['failed', []], 'the thread hears it, the card does not show it');
});

// The summary of a turn as the end of a turn writes it (10b), kept in the conversation. The turn has been told the news that
// waited for it. `saved`: false for a turn that a newer one has overtaken.
async function endTurn(ctx, toolCalls = [], { saved = true, hears = true } = {}) {
  if (hears) ctx.session.backgroundJobSeen = [...(ctx.session.backgroundJobSeen || []), ...(await news(ctx)).map(row => row.id)];
  const works = await link.takeResults(ctx.session), turnSummary = app.buildTurnSummary(ctx.session.turnSeq, toolCalls, 'openai', [], project, works.links);
  const told = works.news(turnSummary.works);
  if (told.length) turnSummary.news = told;
  if (saved) { ctx.session.messages.push({ role: 'assistant', content: 'done', turnSeq: ctx.session.turnSeq, turnSummary }); works.told(turnSummary.works); }
  ctx.session.turnSeq++;
  return (turnSummary.works || []).map(work => work.state);
}
test('an end that comes after its turn is written into the next summary, whatever it was', async () => {
  const ctx = await thread(), id = jobOf('failed later');
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual(await endTurn(ctx), ['running']);
  write(id, { id, state: 'failed', error: 'Out of memory.' });
  await until(async () => (await news(ctx)).length);
  assert.deepEqual(await endTurn(ctx), ['failed']);
  // Told once. Asking again is no news, and neither is a job that fails in the turn that started it.
  await call(ctx, 'kimodo_status', { id });
  assert.deepEqual(await endTurn(ctx), []);
  const quick = jobOf('failed at once');
  await call(ctx, 'motion_compose', { job: quick });
  write(quick, { id: quick, state: 'failed', error: 'Out of memory.' });
  await call(ctx, 'kimodo_status', { id: quick });
  assert.deepEqual(await endTurn(ctx), []);
});

test('also when this process never saw the thread wait: after a restart', async () => {
  for (const [name, status, end] of [['failed', { state: 'failed', error: 'Out of memory.' }, 'failed'], ['cancelled', { state: 'cancelled' }, 'cancelled'], ['forgotten', null, 'unknown']]) for (const seen of [false, true]) {
    const ctx = await thread(), id = jobOf('restart ' + name + seen);
    await call(ctx, 'motion_compose', { job: id });
    assert.deepEqual(await endTurn(ctx), ['running']);
    app.HyperLinkThreads.settle(ctx.session.id, 'motion', id);   // what a restart leaves: the conversation and the record
    if (status) write(id, { id, ...status }); else fs.rmSync(path.dirname(fileOf(id)), { recursive: true });
    // A page may have looked first, and then the record has its end already.
    if (seen) await until(async () => { await link.inspect({ action: 'library' }, { ...ctx, recheckProject: async () => true }, config); return (await record(ctx, id)).state === end; });
    const answer = await call(ctx, 'kimodo_status', { id });
    assert.deepEqual(await endTurn(ctx, [{ name: 'toolbox_kimodo__kimodo_status', input: { id }, result: answer }]), [end], name + (seen ? ' after the page looked' : ''));
  }
});

test('the main files of a job have a record of their own, and its end still answers what the conversation said', async () => {
  for (const asked of [false, true]) {
    const ctx = await thread(), id = jobOf('masters' + asked), parts = { id, scope: 'masters' };
    await call(ctx, 'motion_compose', { job: id });
    if (asked) await call(ctx, 'kimodo_status', parts);
    assert.deepEqual(await endTurn(ctx), ['running']);
    const [named] = ctx.session.messages.at(-1).turnSummary.works;
    app.turnSettlers.set(ctx.session.id, {});   // a turn runs, so nobody else tells the end
    write(id, { id, state: 'failed', error: 'Out of memory.' });
    await call(ctx, 'kimodo_status', asked ? { id } : parts);
    assert.deepEqual(await endTurn(ctx), ['failed']);
    assert.equal(ctx.session.messages.at(-1).turnSummary.works[0].run, named.run, 'under the name that the card has');
    app.turnSettlers.delete(ctx.session.id);
  }
});

test('and so does the end of a wait for a component that never answers', async () => {
  const ctx = await thread(), id = jobOf('masters, no answer');
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual(await endTurn(ctx), ['running']);
  const { run } = ctx.session.messages.at(-1).turnSummary.works[0];
  await call(ctx, 'kimodo_status', { id, scope: 'masters' });
  assert.deepEqual(await endTurn(ctx), ['running']);
  app.mcpClients.clear(); fs.rmSync(path.dirname(fileOf(id)), { recursive: true });
  await until(async () => (await news(ctx)).length);
  assert.deepEqual(await endTurn(ctx), ['unknown']);
  assert.equal(ctx.session.messages.at(-1).turnSummary.works[0].run, run);
});

test('a finished work is not called done again by a component that no longer knows it', async () => {
  const ctx = await thread(), id = jobOf('cleaned up');
  await call(ctx, 'motion_compose', { job: id }); finish(id);
  await call(ctx, 'kimodo_status', { id });
  assert.deepEqual(await endTurn(ctx), ['done']);
  fs.rmSync(path.dirname(fileOf(id)), { recursive: true });
  assert.equal((await call(ctx, 'kimodo_status', { id })).ok, false);
  assert.deepEqual(await endTurn(ctx), []);
});

test('also when a helper of an earlier turn asked', async () => {
  const ctx = await thread(), id = jobOf('helper');
  const helper = { ...ctx, turnSeq: 1 };   // it goes on with the turn that started it
  await call(helper, 'motion_compose', { job: id });
  (await link.takeResults(ctx.session)).told(); ctx.session.turnSeq = 2;
  await call(helper, 'kimodo_status', { id });
  assert.deepEqual(await endTurn(ctx), ['running'], 'the card of the second turn names it');
  write(id, { id, state: 'failed', error: 'Out of memory.' });
  await call(helper, 'kimodo_status', { id });
  assert.deepEqual(await endTurn(ctx), ['failed']);
});

test('a turn that is not saved leaves what it heard to the next one', async () => {
  const ctx = await thread(), first = jobOf('stays'), second = jobOf('stays too');
  await call(ctx, 'motion_compose', { job: first });
  assert.deepEqual(await endTurn(ctx), ['running']);
  finish(first);
  await until(async () => (await news(ctx)).length);
  await call(ctx, 'motion_compose', { job: second });
  assert.deepEqual(await endTurn(ctx, [], { saved: false }), ['done', 'running'], 'it sums up the news and what its own tools said');
  assert.deepEqual(await endTurn(ctx), ['done', 'running'], 'nobody was told, so the next turn says both');
  assert.deepEqual(await endTurn(ctx), [], 'and then nobody says it again');
  app.HyperLinkThreads.settle(ctx.session.id, 'motion', second);
});

test('a turn that takes its time to end does not take what a newer one has heard', async () => {
  const ctx = await thread(), old = { ...ctx, session: { ...ctx.session, turnSeq: 1 } }, id = jobOf('newer');
  ctx.session.turnSeq = 2;
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual((await link.takeResults(old.session)).links, []);
  assert.deepEqual(await endTurn(ctx), ['running']);
  app.HyperLinkThreads.settle(ctx.session.id, 'motion', id);
});

test('the end of a job that was told survives a restart with its news, and is named once', async () => {
  const ctx = await thread(), id = jobOf('survives');
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual(await endTurn(ctx), ['running']);
  finish(id);
  await until(async () => (await news(ctx)).length);
  const [row] = await app.EventStreamHooks.pendingAgentWakeJobs(ctx.session);
  assert.deepEqual(Object.keys(row.work).sort(), ['artifacts', 'identity', 'jobId', 'operation', 'profile', 'quality_gate', 'run', 'state', 'turn'], 'no path and no word of the user');
  assert.deepEqual([JSON.stringify(row).includes('motion.npz'), row.work.artifacts.map(a => Object.keys(a).sort().join())], [false, ['ref,role,type']]);
  // A process that has just started: it knows the conversation and the ledger, and nothing else.
  const later = loadServerInternals(['RuyiHyperLink', 'buildTurnSummary', 'flushWorkbenchLogs']), works = await later.RuyiHyperLink.takeResults(ctx.session);
  assert.deepEqual([works.links, works.news()], [[], []], 'not before the thread has heard the news');
  ctx.session.backgroundJobSeen = [row.id];
  const told = await later.RuyiHyperLink.takeResults(ctx.session), summary = later.buildTurnSummary(2, [], 'openai', [], project, told.links);
  assert.deepEqual([told.news(summary.works), summary.works.map(work => [work.state, work.main.type])], [[row.id], [['done', 'motion.clip']]]);
  ctx.session.messages.push({ role: 'assistant', content: 'It is ready.', turnSeq: 2, turnSummary: { ...summary, news: told.news(summary.works) } });
  assert.deepEqual((await later.RuyiHyperLink.takeResults(ctx.session)).links, []);
  // Taken back: the conversation does not say it any more, so the next turn does.
  ctx.session.messages.pop();
  assert.deepEqual((await later.RuyiHyperLink.takeResults(ctx.session)).news(), [row.id]);
  await later.flushWorkbenchLogs();
});

test('the end of a turn waits for an answer that is still being written down, and not for ever', async () => {
  const ctx = await thread(), id = jobOf('overheard');
  let go; const written = new Promise(resolve => { go = resolve; });
  app.HyperLinkThreads.hear(ctx.session.id, written.then(() => app.HyperLinkThreads.result(ctx, { id: 'motion', makes: () => true }, { run: id, profile: 'motion', jobId: id, operation: 'motion_compose', state: 'done', artifacts: [{ ref: 'rlink:' + id + ':0', role: 'master', type: 'motion.clip' }] })));
  const ends = endTurn(ctx);
  assert.equal(await Promise.race([ends, sleep(150).then(() => 'waits')]), 'waits');
  go();
  assert.deepEqual(await ends, ['done']);
  // One that never comes back holds up nothing for longer than its limit.
  app.HyperLinkThreads.hear(ctx.session.id, new Promise(() => {}));
  const from = Date.now(); await app.HyperLinkThreads.quiet(ctx.session.id, 80);
  assert.ok(Date.now() - from < 2000);
});

test('a ledger that cannot be written still lets the card hear the end', async t => {
  const ctx = await thread(), id = jobOf('no ledger');
  await call(ctx, 'motion_compose', { job: id });
  assert.deepEqual(await endTurn(ctx), ['running']);
  const rename = fs.promises.rename; t.after(() => { fs.promises.rename = rename; });
  fs.promises.rename = async (from, to) => { if (String(to).includes('background-jobs')) throw Object.assign(Error('no space'), { code: 'ENOSPC' }); return rename(from, to); };
  finish(id);
  await until(() => !waits(ctx));
  assert.deepEqual([await news(ctx), await endTurn(ctx), await endTurn(ctx)], [[], ['done'], []]);
});
