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
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1', RUYI_HYPERLINK_ASK_WAIT_MS: '6000', RUYI_HYPERLINK_ASK_AGAIN_MS: '60000', RUYI_HYPERLINK_STALE_MS: '120000' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs', 'WorkDataMaintenanceHooks']);
const link = app.RuyiHyperLink, schema = 'ruyi.hyperlink.v1', server = 'toolbox-kimodo';
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), jobOf = name => sha(name).slice(0, 32);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let calls, gate, wrong, client;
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
  calls = []; gate = null; wrong = null; app.mcpClients.clear();
  for (const name of fs.readdirSync(components)) fs.rmSync(path.join(components, name));
  fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
  app.invalidateToolboxCache();
  client = { id: server, tools: ['motion_compose', 'kimodo_review', 'kimodo_status', 'kimodo_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    async callTool(name, args) {
      calls.push([name, args]);
      if (['motion_compose', 'kimodo_review'].includes(name)) { write(args.job, { id: args.job, state: 'running', stage: 'queued' }); return { ok: true, id: args.job, state: 'running', stage: 'queued' }; }
      if (gate && (!gate.job || gate.job === args.id)) await gate.opened;
      return wrong || { ok: true, ...(stored(args.id) || { ok: false, text: 'No job has this ID. Nothing was submitted under it.' }) };
    } };
  app.mcpClients.set(server, client);
  app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
});
// Something that waits until the test lets it go on, so that the order of two callers is chosen and not hoped for.
function barrier(job) { let open; const opened = new Promise(resolve => { open = resolve; }); return { opened, open, job }; }
// Stops the next caller that opens (or renames to) a file like this, before it does. fs.promises is the object the server uses.
async function stopAt(t, call, matches, start) {
  const real = fs.promises[call], came = barrier(), go = barrier();
  let first = true;
  fs.promises[call] = async (...args) => {
    if (first && matches(String(args[call === 'rename' ? 1 : 0]))) { first = false; came.open(); await go.opened; }
    return real.apply(fs.promises, args);
  };
  t.after(() => { go.open(); fs.promises[call] = real; });
  const running = start();
  assert.equal(await Promise.race([came.opened.then(() => 'stopped'), running]), 'stopped', 'the caller comes by such a file');
  return { running, go: go.open };
}
const recordFile = file => /[\\/]hyperlink[\\/].*[\\/][0-9a-f]{32}\.json$/.test(file);
const until = async (what, ready) => { for (const since = Date.now(); !await ready();) { assert.ok(Date.now() - since < 60000, what); await sleep(20); } };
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

// The orders in which a second page can meet the question of a first one. In each the shelf has to show the checked
// record, and 'list' too: its state alone may come from the file of the component (awaitingVerification).
const checked = (shelf, list) => [shelf.total, shelf.unfinished, list.items.map(row => [row.state, row.awaitingVerification])];
const both = [1, undefined, [['done', undefined]]];
for (const [early, late] of [['list', 'library'], ['library', 'list']]) test('a page (' + late + ') that comes while another one asks waits for the stored result', async t => {
  const ctx = thread(), id = jobOf('under way ' + late), replies = {};
  await submit(ctx, id); finish(id); gate = barrier(); t.after(gate.open);
  const first = page(ctx, early).then(reply => { replies[early] = reply; });
  await until('the first page asks', () => asked(id) === 1);
  // The second one has read the records, with the job still open, when it comes to the file of the component.
  const { running, go } = await stopAt(t, 'open', file => file === statusFile(id), () => page(ctx, late).then(reply => { replies[late] = reply; }));
  go(); await Promise.race([running, sleep(300)]);
  assert.equal(replies[late], undefined, 'nobody answered yet, so there is nothing to show');
  gate.open(); await Promise.all([first, running]);
  assert.deepEqual([...checked(replies.library, replies.list), asked(id)], [...both, 1]);
});

test('a page that read the records before another one stored the result reads that one again', async t => {
  const ctx = thread(), id = jobOf('before');
  await submit(ctx, id); finish(id);
  const { running, go } = await stopAt(t, 'open', file => file === statusFile(id), () => page(ctx, 'library'));
  const list = await page(ctx, 'list');
  go();
  assert.deepEqual([...checked(await running, list), asked(id)], [...both, 1]);
});

// The answer is there and the record is not. The second thread may name the same folder in another way.
for (const [how, spelled] of [['', cwd => cwd], [', of a thread that names the folder in another way', cwd => { const other = cwd + '-link'; fs.symlinkSync(cwd, other, 'junction'); return other; }]])
  test('a page that comes while the answer is written down waits for that and does not ask again' + how, async t => {
    const ctx = thread(), id = jobOf('writing' + how), other = thread(spelled(ctx.workingDir));
    await submit(ctx, id); finish(id);
    const { running, go } = await stopAt(t, 'rename', recordFile, () => page(ctx, 'list'));
    let shelf;
    // The second one has read the records, with the job still open, when it comes to the file of the component.
    const { running: second, go: goOn } = await stopAt(t, 'open', file => file === statusFile(id), () => page(other, 'library').then(reply => { shelf = reply; }));
    goOn(); await Promise.race([second, sleep(600)]);
    assert.deepEqual([shelf, asked(id)], [undefined, 1], 'nothing is stored yet, and the component has answered already');
    go();
    const list = await running; await second;
    assert.deepEqual([...checked(shelf, list), asked(id)], [...both, 1]);
  });

test('what is stored while a page waits for another job stands on that page', async t => {
  const ctx = thread(), held = jobOf('held'), quick = jobOf('quick');
  await submit(ctx, held); await submit(ctx, quick); finish(held); gate = barrier(held); t.after(gate.open);
  const running = page(ctx, 'library');
  // The page has read every state file before it asks: the quick job was still running then.
  await until('the page asks', () => asked(held) === 1);
  finish(quick);
  assert.equal((await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id: quick, rlinkWait: 0 }, ctx)).state, 'done');
  gate.open();
  const shelf = await running;
  assert.deepEqual([shelf.total, shelf.unfinished, asked(held), asked(quick)], [2, undefined, 1, 1]);
});

test('a record that is replaced while a page opens it is no damaged one', async t => {
  const ctx = thread(), id = jobOf('replaced');
  await submit(ctx, id); finish(id);
  const { running, go } = await stopAt(t, 'open', recordFile, () => page(ctx, 'library'));
  const list = await page(ctx, 'list');
  go();
  const shelf = await running;
  assert.deepEqual([...checked(shelf, list), shelf.unreadable, asked(id)], [...both, undefined, 1]);
});

test('a slow component does not hold the page, and its late answer still counts', async t => {
  const ctx = thread(), id = jobOf('slow');
  await submit(ctx, id); finish(id); gate = barrier(); t.after(gate.open);
  const shown = await page(ctx, 'library');
  assert.deepEqual([shown.total, shown.unfinished, asked(id)], [0, { running: 0, waiting: 1 }, 1], 'the page came back without an answer');
  const since = Date.now();
  assert.deepEqual([(await page(ctx, 'library')).unfinished, asked(id)], [{ running: 0, waiting: 1 }, 1]);
  assert.ok(Date.now() - since < 5000, 'the same question held a second look for ' + (Date.now() - since) + ' ms');
  gate.open();
  await until('the late answer is written down', async () => (await model(ctx, 'library')).total === 1);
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

test('two projects with a record of the same job: one question, and both records learn it', async t => {
  const one = thread(), two = thread(), id = jobOf('both');
  await submit(one, id);
  await link.call(client, { serverId: server, toolName: 'kimodo_status' }, { id, rlinkWait: 0 }, two);
  finish(id); gate = barrier(); t.after(gate.open); calls.length = 0;
  // Every question and every record of an answer is announced to the maintenance of the work data. The component answers
  // when there are three of them: the question of the first page, and a record for each of the two projects.
  const hooks = app.WorkDataMaintenanceHooks, real = hooks.fresh;
  let announced = 0;
  hooks.fresh = (name, ...rest) => { if (name === 'hyperlink-ask') announced++; return real(name, ...rest); };
  t.after(() => { hooks.fresh = real; });
  const first = page(one, 'library');
  await until('the first page asks', () => asked(id) === 1);
  const second = page(two, 'library');
  await until('the second project joins', () => announced === 3);
  gate.open();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual([a.total, b.total, asked(id)], [1, 1, 1]);
});

test('only jobs that will stand on this shelf are announced there', async () => {
  const ctx = thread(), film = jobOf('film');
  await link.call(client, { serverId: server, toolName: 'kimodo_review' }, { job: film, rlinkWait: 0 }, ctx);
  assert.deepEqual([(await page(ctx, 'library')).unfinished, (await page(ctx, 'list')).items.length], [undefined, 1]);
  assert.deepEqual((await link.takeResults(ctx.session)).links, [], 'a review leaves nothing to open and is no work in progress');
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
