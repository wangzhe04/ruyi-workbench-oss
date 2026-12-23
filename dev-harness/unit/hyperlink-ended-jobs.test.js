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
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1', RUYI_HYPERLINK_ASK_WAIT_MS: '400' });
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
  client = { id: server, tools: ['motion_compose', 'kimodo_status', 'kimodo_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    async callTool(name, args) {
      calls.push([name, args]);
      if (name === 'motion_compose') { write(args.job, { id: args.job, state: 'running', stage: 'queued' }); return { ok: true, id: args.job, state: 'running', stage: 'queued' }; }
      if (slow) await sleep(slow);
      return wrong || { ok: true, ...(stored(args.id) || { ok: false, code: 'motion.unknown_job', error: 'unknown job' }) };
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
  await submit(ctx, id); finish(id); slow = 900;
  const since = Date.now(), shown = await page(ctx, 'library');
  assert.ok(Date.now() - since < 850, 'the page waited ' + (Date.now() - since));
  assert.deepEqual([shown.total, shown.unfinished], [0, { running: 0, waiting: 1 }]);
  await sleep(900);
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
