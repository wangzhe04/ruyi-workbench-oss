'use strict';
// Jobs that go on after their turn: the page has the component asked once, the thread is known to be unfinished, and its
// result reaches the record. A model's own question never asks anybody, and nothing is ever submitted or cancelled here.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-ended-')));
const [data, components, engine, projects] = ['data', 'components', 'engine', 'projects'].map(name => path.join(root, name));
for (const dir of [data, components, engine, projects]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1', RUYI_HYPERLINK_ASK_WAIT_MS: '1500', RUYI_HYPERLINK_ASK_AGAIN_MS: '60000', RUYI_HYPERLINK_STALE_MS: '120000' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
const link = app.RuyiHyperLink, schema = 'ruyi.hyperlink.v1', server = 'toolbox-kimodo';
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), jobOf = name => sha(name).slice(0, 32);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let calls, slow, wrong, client;
const statusFile = id => path.join(engine, 'studio', 'jobs', id, 'status.json');
const stored = id => { try { return JSON.parse(fs.readFileSync(statusFile(id), 'utf8')); } catch { return null; } };
const write = (id, status) => { fs.mkdirSync(path.dirname(statusFile(id)), { recursive: true }); fs.writeFileSync(statusFile(id), JSON.stringify(status)); };
function finish(id, bytes = 'npz ' + id) {
  const file = 'jobs/' + id + '/motion.npz';
  fs.writeFileSync(path.join(engine, 'studio', file), bytes);
  write(id, { ok: true, id, state: 'done', files: [file], rlink: { schema, profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, skeleton: 'somaskel77', bytes: Buffer.byteLength(bytes), sha256: sha(bytes) }] } });
}
beforeEach(() => {
  calls = []; slow = 0; wrong = null; app.mcpClients.clear();
  for (const name of fs.readdirSync(components)) fs.rmSync(path.join(components, name));
  fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
  app.invalidateToolboxCache();
  client = { id: server, tools: ['motion_compose', 'kimodo_review', 'kimodo_status', 'kimodo_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    async callTool(name, args) {
      calls.push([name, args]);
      if (['motion_compose', 'kimodo_review'].includes(name)) { write(args.job, { id: args.job, state: 'running', stage: 'queued' }); return { ok: true, id: args.job, state: 'running', stage: 'queued' }; }
      if (slow) await sleep(slow);
      return wrong || { ok: true, ...(stored(args.id) || { ok: false, text: 'No job has this ID. Nothing was submitted under it.' }) };
    } };
  app.mcpClients.set(server, client);
  app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
});
let count = 0;
function thread(cwd) {
  if (!cwd) { cwd = path.join(projects, 'p' + ++count); fs.mkdirSync(cwd); }
  return { session: { id: 'sess_' + ++count, cwd }, config, workingDir: cwd, canPoll: () => true };
}
const submit = (ctx, id) => link.call(client, { serverId: server, toolName: 'motion_compose' }, { job: id, rlinkWait: 0 }, ctx);
// The page is told apart by the project check that only its route brings along.
const page = (ctx, action, extra) => link.inspect({ action, ...extra }, { ...ctx, recheckProject: async () => true }, config);
const model = (ctx, action, extra) => link.inspect({ action, ...extra }, ctx, config);
const asked = id => calls.filter(c => c[0] === 'kimodo_status' && (!id || c[1].id === id)).length;

test('a job that ended after its turn is asked about once when the page looks, and then it is a work', async () => {
  const ctx = thread(), id = jobOf('late');
  assert.equal((await submit(ctx, id)).pending, true);
  let shown = await page(ctx, 'library');
  assert.deepEqual([shown.total, shown.unfinished, asked()], [0, { running: 1, waiting: 0 }, 0], 'its own state file still says running');
  finish(id);
  assert.deepEqual([(await model(ctx, 'library')).total, asked()], [0, 0], 'the question of a model asks nobody');
  assert.equal((await model(ctx, 'list')).items[0].awaitingVerification, true);
  shown = await page(ctx, 'library');
  assert.deepEqual([shown.total, shown.items[0].state, shown.unfinished, asked(id)], [1, 'done', undefined, 1]);
  await page(ctx, 'library'); await page(ctx, 'list');
  assert.equal(asked(id), 1, 'a finished job is not asked about again');
  assert.deepEqual([...new Set(calls.map(c => c[0]))].sort(), ['kimodo_status', 'motion_compose']);
  assert.equal(calls.filter(c => c[0] === 'motion_compose').length, 1);
});

test('two pages at the same time share one question', async () => {
  const ctx = thread(), id = jobOf('shared');
  await submit(ctx, id); finish(id); slow = 120;
  const [a, b] = await Promise.all([page(ctx, 'library'), page(ctx, 'list')]);
  assert.deepEqual([a.total, b.items[0].state, asked(id)], [1, 'done', 1]);
});

test('a slow component does not hold the page, and its late answer still counts', async () => {
  const ctx = thread(), id = jobOf('slow');
  await submit(ctx, id); finish(id); slow = 5000;
  const since = Date.now(), shown = await page(ctx, 'library');
  assert.ok(Date.now() - since < 4500, 'the page waited ' + (Date.now() - since));
  assert.deepEqual([shown.total, shown.unfinished], [0, { running: 0, waiting: 1 }]);
  await sleep(5000);
  assert.deepEqual([(await page(ctx, 'library')).total, asked(id)], [1, 1]);
});

test('an answer that proves nothing leaves the record open and is not repeated at every look', async () => {
  const ctx = thread(), id = jobOf('unclear');
  await submit(ctx, id); finish(id); wrong = { ok: false, error: 'busy', executed: false };
  for (let i = 0; i < 4; i++) assert.deepEqual((await page(ctx, 'library')).unfinished, { running: 0, waiting: 1 });
  assert.equal(asked(id), 1);
});

test('the check of the files still decides', async () => {
  const ctx = thread(), id = jobOf('changed');
  await submit(ctx, id); finish(id); wrong = { ok: true, id, state: 'failed', code: 'motion.artifact_changed', error: 'A file was changed.' };
  assert.deepEqual([(await page(ctx, 'library')).total, (await model(ctx, 'list')).items[0].state], [0, 'invalid']);
});

test('without a connection, or for a thread that may not use the component, nobody is asked and nothing is started', async () => {
  const ctx = thread(), id = jobOf('alone');
  await submit(ctx, id); finish(id);
  app.mcpClients.clear();
  assert.deepEqual((await page(ctx, 'library')).unfinished, { running: 0, waiting: 1 });
  assert.equal(app.mcpClients.size, 0);
  app.mcpClients.set(server, client);
  const other = thread(ctx.workingDir); other.session.mcpServers = [];
  assert.deepEqual([(await page(other, 'library')).total, asked()], [0, 0]);
});

test('a job that died or was forgotten does not stay unfinished for ever', async () => {
  const ctx = thread(), dead = jobOf('dead'), gone = jobOf('gone');
  await submit(ctx, dead); await submit(ctx, gone);
  assert.deepEqual((await page(ctx, 'library')).unfinished, { running: 2, waiting: 0 });
  // The engine finds out about a dead worker only when it is asked. Its file still says 'running'.
  wrong = null;
  const answer = client.callTool;
  client.callTool = async (name, args) => { if (args.id === dead) { calls.push([name, args]); return { ok: true, id: dead, state: 'failed', code: 'motion.worker_stopped', error: 'The worker stopped.' }; } return answer(name, args); };
  fs.rmSync(path.dirname(statusFile(gone)), { recursive: true });
  await page(ctx, 'library');
  assert.equal(asked(), 0, 'not at once');
  const now = Date.now; Date.now = () => now() + 130000;
  try { assert.equal((await page(ctx, 'library')).unfinished, undefined); } finally { Date.now = now; }
  assert.deepEqual([asked(dead), asked(gone)], [1, 1]);
  assert.deepEqual(Object.fromEntries((await model(ctx, 'list')).items.map(row => [row.jobId, row.state])), { [dead]: 'failed', [gone]: 'unknown' });
});

test('a refused cancel of a finished job is no answer about the job', async () => {
  const studio = path.join(root, 'songs'), songs = 'toolbox-songs', ctx = thread();
  fs.mkdirSync(studio, { recursive: true });
  fs.writeFileSync(path.join(components, 'songs.json'), JSON.stringify({ schema: 1, id: 'songs', kind: 'mcp', name: 'Songs', version: '1', run: { cwd: engine, command: process.execPath, args: ['--version'] },
    hyperlink: { schema: 1, studio, files: { roots: ['jobs'], master: ['audio.speech'] }, clock: { unit: 'ms' }, tools: { song_make: { role: 'submit' }, song_status: { role: 'status' }, song_cancel: { role: 'cancel' } } } }));
  app.invalidateToolboxCache();
  const done = { ok: true, id: 's-1', state: 'done', rlink: { schema, profile: 'songs', checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts: [{ path: 'jobs/s-1/a.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: sha('song') }] } };
  const own = { id: songs, tools: ['song_make', 'song_status', 'song_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    callTool: async name => name === 'song_make' ? { ok: true, id: 's-1', state: 'running' } : name === 'song_cancel' ? { ok: false, id: 's-1', state: 'done', error: 'already finished' } : structuredClone(done) };
  app.mcpClients.set(songs, own); app.mcpClientFingerprints.set(songs, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === songs)));
  const use = (toolName, args) => link.call(own, { serverId: songs, toolName }, { rlinkWait: 0, ...args }, ctx);
  await use('song_make', {}); await use('song_cancel', { id: 's-1' });
  assert.deepEqual([(await model(ctx, 'list')).items[0].state, link.openJobs(ctx.session.id).length], ['running', 1]);
  const shown = await page(ctx, 'library', { profile: 'songs' });
  assert.deepEqual([shown.total, shown.unfinished], [1, undefined], 'the page asks the status tool and gets the song');
});

test('a job with a second record about its main files is one job', async () => {
  const ctx = thread(), id = jobOf('twice');
  await submit(ctx, id);
  await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id, scope: 'masters', rlinkWait: 0 }, ctx);
  assert.deepEqual([(await model(ctx, 'list')).items.length, (await page(ctx, 'library')).unfinished], [2, { running: 1, waiting: 0 }]);
});

test('two projects with a record of the same job: one question, and both records learn it', async () => {
  const one = thread(), two = thread(), id = jobOf('both');
  await submit(one, id);
  await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id, rlinkWait: 0 }, two);
  finish(id); slow = 60; calls.length = 0;
  const [a, b] = await Promise.all([page(one, 'library'), page(two, 'library')]);
  assert.deepEqual([a.total, b.total, asked(id)], [1, 1, 1]);
});

test('only jobs that will stand on this shelf are announced there', async () => {
  const ctx = thread(), film = jobOf('film');
  await link.call(client, { serverId: server, toolName: 'kimodo_review' }, { job: film, rlinkWait: 0 }, ctx);
  assert.deepEqual([(await page(ctx, 'library')).unfinished, (await page(ctx, 'list')).items.length], [undefined, 1]);
  assert.deepEqual(link.takeResults(ctx.session.id), [], 'a review leaves nothing to open and is no work in progress');
  assert.equal(link.openJobs(ctx.session.id).length, 1, 'the thread waits for it all the same');
});

test('works that a turn wrote down are shown as the records say now', async () => {
  const ctx = thread(), id = jobOf('now');
  const { rlink } = await submit(ctx, id), work = { run: rlink.run, component: 'motion', title: 'motion_compose', state: 'running' };
  const now = async list => (await link.worksNow(list, ctx, config));
  assert.deepEqual(await now([work]), [work]);
  finish(id); await page(ctx, 'library');
  assert.deepEqual((await now([work])).map(w => [w.state, w.main?.ref, w.verdict]), [['done', 'rlink:' + rlink.run + ':0', 'not_evaluated']]);
  const film = jobOf('film now'), sent = await link.call(client, { serverId: server, toolName: 'kimodo_review' }, { job: film, rlinkWait: 0 }, ctx);
  const file = 'motions/' + film + '/review.mp4';
  write(film, { ok: true, id: film, state: 'done', files: [file], rlink: { schema, profile: 'motion', operation: 'kimodo_review', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ path: file, role: 'preview', type: 'video', frames: 60, fps: 30, bytes: 5, sha256: sha('film') }] } });
  await page(ctx, 'list');
  const [seen] = await now([{ run: sent.rlink.run, component: 'motion', title: 'kimodo_review', state: 'running' }]);
  assert.deepEqual([seen.state, seen.main], ['done', undefined], 'finished, although there is nothing to open');
  // Whatever stands in an imported conversation, only a run id reaches the disk.
  assert.deepEqual(await now([{ run: '../../config', state: 'done' }, null, 'x', { ...work, run: 'f'.repeat(32) }]), [{ ...work, run: 'f'.repeat(32) }]);
});

test('a thread with a running job is not finished', async () => {
  const ctx = thread(), other = thread(ctx.workingDir), id = jobOf('open');
  assert.deepEqual(link.openJobs(ctx.session.id), []);
  const sent = await submit(ctx, id);
  const [job] = link.openJobs(ctx.session.id);
  assert.deepEqual([job.run, job.jobId, job.component, job.state], [sent.rlink.run, id, 'motion', 'running']);
  assert.deepEqual(link.openJobs(other.session.id), [], 'the thread that submitted it, not the project');
  // Somebody else asks: that is not an answer to the thread that waits.
  await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id }, other);
  assert.deepEqual([link.openJobs(ctx.session.id).length, link.openJobs(other.session.id).length], [1, 0]);
  finish(id);
  await page(ctx, 'library');
  assert.equal(link.openJobs(ctx.session.id).length, 1, 'the page tells the record, not the thread');
  await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id }, ctx);
  assert.deepEqual(link.openJobs(ctx.session.id), [], 'now the thread has its answer');
});

test('the guide of a component that is not here is not handed out', async () => {
  const ctx = thread();
  const full = await model(ctx, 'capabilities'), part = await model(ctx, 'capabilities', { query: 'motion' });
  assert.ok(full.brief && part.ok);
  fs.rmSync(path.join(components, 'kimodo.json')); app.invalidateToolboxCache(); app.mcpClients.clear();
  const none = await model(ctx, 'capabilities');
  assert.deepEqual([none.ok, none.brief, none.profiles.includes('motion')], [true, undefined, false]);
  assert.ok(JSON.stringify(none).length < JSON.stringify(full).length / 2);
  const refused = await model(ctx, 'capabilities', { query: 'motion' });
  assert.deepEqual([refused.ok, refused.code], [false, 'rlink.disabled']);
  assert.match(refused.error, /not available/);
  assert.equal((await model(ctx, 'capabilities', { query: 'nonsense' })).code, 'rlink.query');
});
