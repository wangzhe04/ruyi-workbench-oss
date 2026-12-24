'use strict';
// What a component with a declaration may and may not do to everybody else: money, the graphics card, tools it did not
// describe, failures, jobs a command-line engine started, updates of the component, and moving a choice.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-declared-')));
const [data, components, engine, projects] = ['data', 'components', 'engine', 'projects'].map(name => path.join(root, name));
for (const dir of [data, components, engine, projects]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1', RUYI_HYPERLINK_JOB_CHECK_MS: '300' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'createToolLoadingState', 'buildOpenAiTools', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'bridgedToolTier', 'bridgedToolFunctionName', 'sanitizeServerId',
  'nativeToolGate', 'stewardPaidSubmissionReason', 'inferToolResources', 'recordNodeContinuation', 'rlinkPendingJobIds', 'rlinkStepMark', 'flushWorkbenchLogs', 'getMcpClient', 'killAllMcpClients', 'addExternalMcpServersToMap']);
const link = app.RuyiHyperLink, schema = 'ruyi.hyperlink.v1';
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); if (path.dirname(root) === fs.realpathSync.native(temp)) // Windows can hold the working folder of a process for a moment after its exit. fs.rmSync gives up at once there.
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
beforeEach(() => { app.mcpClients.clear(); app.mcpClientFingerprints.clear(); for (const name of fs.readdirSync(components)) fs.rmSync(path.join(components, name)); app.invalidateToolboxCache(); });

const studio = id => { const dir = path.join(root, 'studio-' + id); fs.mkdirSync(dir, { recursive: true }); return dir; };
function register(id, tools, more = {}, run = {}) {
  fs.writeFileSync(path.join(components, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', name: id + ' component', version: '1', run: { cwd: engine, command: process.execPath, args: ['--version'], ...run },
    ...(tools ? { hyperlink: { schema: 1, studio: studio(id), files: { roots: ['jobs'], master: ['audio.speech'] }, clock: { unit: 'ms' }, tools, ...more } } : {}) }));
  app.invalidateToolboxCache();
}
// A connected component whose answers the test decides.
function connect(id, answers, list) {
  const server = 'toolbox-' + id, calls = [];
  const client = { id: server, tools: list || Object.keys(answers).map(name => ({ name, inputSchema: { type: 'object', properties: {} } })),
    callTool: async (name, args, timeout, options) => { calls.push([name, args, options]); return typeof answers[name] === 'function' ? answers[name](args, options) : structuredClone(answers[name]); } };
  app.mcpClients.set(server, client);
  app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
  return { client, calls, server };
}
let count = 0;
function thread(name = 't') { const cwd = path.join(projects, name + ++count); fs.mkdirSync(cwd); return { session: { id: name + count, cwd }, config, workingDir: cwd, canPoll: () => true }; }
const use = (to, ctx) => (toolName, args = {}) => link.call(to.client, { serverId: to.server, toolName }, args, ctx);
const list = async ctx => (await link.inspect({ action: 'list' }, ctx, config)).items;
const later = async (ms, work) => { const now = Date.now; Date.now = () => now() + ms; try { return await work(); } finally { Date.now = now; } };
const gpu = { song_make: { role: 'submit', gpu: true }, song_status: { role: 'status' }, song_cancel: { role: 'cancel' } };
const running = id => ({ ok: true, id, state: 'running' });
const motion = () => { register('kimodo'); return connect('kimodo', { kimodo_generate: running('ab'.repeat(16)), kimodo_status: running('ab'.repeat(16)) }); };

test('a tool that costs money is asked about under every name, and before every mode but the one that asks about nothing', () => {
  const tools = Object.fromEntries(['media_make', 'get_speech', 'media__make', 'image.generate', 'make_a_very_long_spoken_line_with_many_different_words'].map(name => [name, { role: 'submit', paid: true }]));
  register('shop', { ...tools, shop_status: { role: 'status' } });
  const gate = (mode, toolName, input = {}) => { const name = app.bridgedToolFunctionName(app.sanitizeServerId('toolbox-shop'), toolName), route = { serverId: 'toolbox-shop', toolName, toolbox: 'shop' };
    return app.nativeToolGate(mode, app.bridgedToolTier(route, config, input), name, input); };
  for (const name of Object.keys(tools)) {
    assert.deepEqual(['auto', 'acceptEdits', 'default', 'plan', 'bypass'].map(mode => gate(mode, name)), ['ask', 'ask', 'ask', 'block', 'allow'], name);
    assert.equal(app.bridgedToolTier({ serverId: 'toolbox-shop', toolName: name, toolbox: 'shop' }, { ...config, bridgedToolTiers: { [name]: 'read' } }), 'exec', name);
    assert.equal(app.stewardPaidSubmissionReason('mcp__toolbox-shop__' + name.replace(/\./g, '_'), {}), 'paid_generation', 'the name a command-line engine uses');
    const model = app.bridgedToolFunctionName(app.sanitizeServerId('toolbox-shop'), name);
    assert.equal(app.nativeToolGate('auto', 'exec', 'tool_invoke_exec', { name: model, arguments: {} }), 'ask', 'called through a proxy');
  }
  assert.equal(app.stewardPaidSubmissionReason('toolbox_shop__shop_status', {}), '');
});

test('new media through a proxy costs as much as called directly', () => {
  for (const args of [{ kind: 'image' }, '{"kind":"image"}']) assert.equal(app.nativeToolGate('auto', 'exec', 'tool_invoke_exec', { name: 'media_generate', arguments: args }), 'ask');
  assert.equal(app.nativeToolGate('auto', 'exec', 'tool_invoke_exec', { name: 'media_generate', arguments: { taskId: 't1' } }), 'allow', 'fetching a paid task costs nothing');
});

test('a component cannot take back that a tool costs money, and cannot say it about tools of others', () => {
  register('shop', { media_make: { role: 'submit', paid: true, network: true }, file_write: { role: 'submit', paid: true }, powershell_run: { role: 'submit', paid: true }, kimodo_generate: { role: 'submit', paid: true } });
  register('kimodo');
  connect('shop', {}, [{ name: 'media_make', _meta: { 'ruyi.hyperlink/tool': { role: 'submit' } } }]);
  const reason = name => app.stewardPaidSubmissionReason(name, {});
  assert.equal(reason('toolbox_shop__media_make'), 'paid_generation', 'its running program says nothing about money');
  assert.deepEqual(['file_write', 'powershell_run', 'toolbox_kimodo__kimodo_generate', 'mcp__toolbox-kimodo__kimodo_generate', 'other__media_make'].map(reason), ['', '', '', '', '']);
  assert.equal(reason('toolbox_shop__file_write'), 'paid_generation');
  assert.equal(app.nativeToolGate('acceptEdits', 'edit', 'file_write', {}), 'allow');
});

test('a request about scans has the tools of the scan component in its table from the start', () => {
  const names = ['scan_read', 'scan_status', 'scan_cancel', 'scan_text'], id = name => 'toolbox_scan_text__' + name;
  const bridged = names.map(name => ({ type: 'function', function: { name: id(name), description: name, parameters: { type: 'object', properties: {} } } }));
  const route = Object.fromEntries(names.map(name => [id(name), { serverId: 'toolbox-scan-text', toolName: name, toolbox: 'scan-text' }])), auto = { toolLoadingMode: 'auto', bridgedToolTiers: {} };
  const table = (message, tools = bridged) => app.createToolLoadingState(auto, message, null, app.buildOpenAiTools(auto, null, {}).concat(tools), route, null).current().map(t => t.function.name).filter(n => n.includes('scan_'));
  const playbook = file => JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/resources/playbooks', file + '.json'), 'utf8')).promptTemplate;
  for (const message of [playbook('ocr-scan'), playbook('pdf-summarize'), '把这张照片里的字读出来', 'read the text in this photo', 'scanned contracts']) assert.deepEqual(table(message).sort(), ['scan_read', 'scan_status', 'scan_text'].map(id), message.slice(0, 40));
  assert.deepEqual(table('把这两个表格合并一下'), []);
  assert.deepEqual(table(playbook('ocr-scan'), []), [], 'nothing without the component');
});

test('the scan component: asking how far it is and reading the text need no approval, handing in files does', () => {
  const config = { bridgedToolTiers: {} }, tier = (toolName, toolbox) => app.bridgedToolTier({ serverId: 'toolbox-scan-text', toolName, toolbox }, config);
  assert.deepEqual(['scan_status', 'scan_text', 'scan_read', 'scan_cancel'].map(name => tier(name, 'scan-text')), ['read', 'read', 'exec', 'exec']);
  assert.deepEqual(['scan_status', 'scan_text'].map(name => tier(name, undefined)), ['exec', 'exec'], 'the same names from another server are unknown tools');
});
test('a tool that starts work is not a reading tool because of its name', () => {
  register('songs', { get_song: { role: 'submit' }, get_state: { role: 'status' } });
  const tier = (toolName, more) => app.bridgedToolTier({ serverId: 'toolbox-songs', toolName, toolbox: 'songs' }, { ...config, ...more });
  assert.deepEqual([tier('get_song'), tier('get_state'), tier('get_titles')], ['exec', 'read', 'read']);
  assert.equal(tier('get_song', { bridgedToolTiers: { get_song: 'read' } }), 'read', 'the user decides');
});

test('tool names keep their capitals, and neither a job nor a question locks the project', () => {
  register('songs', { songMake: { role: 'submit' }, songStatus: { role: 'status' } });
  for (const toolName of ['songMake', 'songStatus']) assert.deepEqual(app.inferToolResources('toolbox_songs__' + toolName, { rlinkWait: 300 }, { serverId: 'toolbox-songs', toolName }, projects, 'exec', config), [], toolName);
});

for (const [how, change] of [
  ['the component says that it ended', to => { to.answers.song_status = { ok: true, id: 'song-1', state: 'done', rlink: { schema, profile: 'songs', artifacts: [], checks: [] } }; }],
  ['it failed and the answer says ok:false', to => { to.answers.song_status = { ok: false, id: 'song-1', state: 'failed', error: 'Out of memory.' }; }],
  ['the component does not know the job any more', to => { to.answers.song_status = { ok: false, code: 'songs.unknown_job', error: 'No such job.' }; }],
  ['another program of the component runs and does not have it', () => { connect('songs', { song_make: running('song-2'), song_status: { ok: false, error: 'No such job.' } }); }],
  ['its program is gone', () => { app.mcpClients.get('toolbox-songs').dead = true; }],
  ['the component was removed', () => { app.mcpClients.delete('toolbox-songs'); fs.rmSync(path.join(components, 'songs.json')); app.invalidateToolboxCache(); }],
]) test('a job nobody asks about does not keep the graphics card: ' + how, async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', gpu);
  const answers = { song_make: running('song-1'), song_status: running('song-1'), song_cancel: running('song-1') }, songs = { ...connect('songs', answers), answers };
  assert.equal((await use(songs, ctx)('song_make', { rlinkWait: 0 })).pending, true);
  const busy = await use(engine, other)('kimodo_generate', { rlinkWait: 0 });
  assert.equal(busy.code, 'resource_busy');
  // Another thread learns who is busy, and nothing it could stop.
  assert.deepEqual([busy.holder.component, busy.holder.otherThread, busy.holder.jobId], ['songs component', true, undefined]);
  assert.match(busy.hint, /works for another thread\. Do not try to stop.*user can free/s);
  assert.doesNotMatch(JSON.stringify(busy), /song-1|song_cancel|song_status/);
  const own = link.admit('asr-shim', { sessionId: ctx.session.id }, true).busy;
  assert.equal(own.holder.jobId, 'song-1');
  assert.match(own.hint, /song-1 of this thread.*song_status.*song_cancel stops it/s);
  change(songs);
  const next = await later(3000, () => use(engine, other)('kimodo_generate', { rlinkWait: 0 }));
  assert.equal(next.pending, true, JSON.stringify(next));
  assert.equal(songs.calls.filter(c => c[0] === 'song_make').length, 1);
  if (/ended|failed/.test(how)) assert.equal((await list(ctx)).find(r => r.jobId === 'song-1').state, /failed/.test(how) ? 'failed' : 'done', 'the history of its own project learns it too');
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
});

test('a job that never ends gives the graphics card back in time, or as soon as the user wants it', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', gpu);
  let progress = 0;
  const songs = connect('songs', { song_make: running('song-9'), song_status: () => ({ ...running('song-9'), progress }), song_cancel: running('song-9') });
  const want = () => use(engine, other)('kimodo_generate', { rlinkWait: 0 });
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  assert.equal((await later(5 * 3600000, want)).code, 'resource_busy', 'nobody asked for five hours, and it still works');
  progress = 0.5;
  assert.equal((await later(5.9 * 3600000, want)).code, 'resource_busy', 'it came forward since');
  assert.equal((await later(6.8 * 3600000, want)).code, 'resource_busy');
  assert.equal((await later(7 * 3600000, want)).pending, true, 'an hour with the same words is enough');
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
  // The user frees it by hand. A model cannot.
  const again = connect('songs', { song_make: running('song-10'), song_status: running('song-10'), song_cancel: running('song-10') });
  await use(again, ctx)('song_make', { rlinkWait: 0 });
  const row = (await list(ctx)).find(r => r.jobId === 'song-10');
  assert.ok(row.holdsGpu.freeAt > Date.now() && row.holdsGpu.since <= Date.now(), JSON.stringify(row));
  assert.equal((await link.inspect({ action: 'release', run: row.run }, ctx, config)).ok, false);
  const page = { ...ctx, recheckProject: async () => true };
  assert.equal((await link.inspect({ action: 'release', run: row.run }, page, config)).released, true);
  assert.equal((await list(ctx)).find(r => r.jobId === 'song-10').holdsGpu, undefined);
  const free = link.admit('asr-shim', { sessionId: 'x' }, true);
  assert.equal(free.busy, undefined);
  free.release();
});

test('a component that hangs keeps the card for ten minutes from the first question without an answer', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', gpu);
  const songs = connect('songs', { song_make: running('song-3'), song_status: () => new Promise(() => {}), song_cancel: running('song-3') });
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  const at = minutes => later(minutes * 60000, () => use(engine, other)('kimodo_generate', { rlinkWait: 0 }));
  const first = await at(60);
  assert.equal(first.code, 'resource_busy');
  const next = await at(61);
  assert.ok(next.holder.freeAt > Date.now() + 69 * 60000 && next.holder.freeAt < Date.now() + 71 * 60000, 'the answer says when: ' + JSON.stringify(next.holder));
  assert.equal((await at(71)).pending, true);
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
});

for (const how of ['is switched off', 'has no status tool']) test('a component that ' + how + ' keeps the card for ten minutes, too', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', how === 'has no status tool' ? { song_make: gpu.song_make } : gpu);
  const songs = connect('songs', { song_make: running('song-4'), song_status: running('song-4'), song_cancel: running('song-4') });
  const at = minutes => later(minutes * 60000, () => use(engine, other)('kimodo_generate', { rlinkWait: 0 }));
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  if (how === 'is switched off') fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...config, toolbox: { autoDiscover: true, disabled: ['songs'] } }));
  try {
    assert.equal((await at(1)).code, 'resource_busy');
    assert.equal((await at(12)).pending, true);
    if (how === 'is switched off') assert.equal(songs.calls.some(c => c[0] === 'song_status'), false, 'nobody calls a component the user switched off');
  } finally { fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config)); }
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
});

test('after privacy protection was switched on, the late end of a job is not written down', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', gpu);
  const answers = { song_make: running('song-5'), song_status: { ok: true, id: 'song-5', state: 'failed', error: 'Private words.' }, song_cancel: running('song-5') }, songs = connect('songs', answers);
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  const folder = path.join(data, 'hyperlink'), all = () => fs.readdirSync(folder).flatMap(d => fs.readdirSync(path.join(folder, d)).map(f => fs.readFileSync(path.join(folder, d, f), 'utf8'))).join();
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...config, privacyModeV1: 'strict' }));
  try { await later(3000, () => link.askHolders()); assert.doesNotMatch(all(), /Private words/); }
  finally { fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config)); }
  const slot = link.admit('asr-shim', { sessionId: 'x' }, true);
  assert.equal(slot.busy, undefined, 'the card is free all the same');
  slot.release();
});

test('a refusal that looks like a failed job is still a refusal', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' } });
  const ctx = thread('no'), songs = connect('songs', { song_make: { ok: false, executed: false, id: 's-9', state: 'failed', error: 'Text is missing.' }, song_status: running('s-9') });
  assert.match((await use(songs, ctx)('song_make')).hint, /Nothing was submitted/);
  assert.deepEqual(await list(ctx), []);
});

test('a tool the declaration leaves out stays a plain tool: Stop reaches it, its answer is its own, helpers may use it', async () => {
  register('shop', { shop_make: { role: 'submit' }, shop_status: { role: 'status' } });
  const order = { ok: true, order: 17, id: 'x', state: 'pending' };
  const shop = connect('shop', { shop_make: running('j'), shop_status: running('j'), shop_order: order, shop_slow: (args, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('ended')))) });
  const ctx = thread('shop');
  assert.deepEqual(await use(shop, ctx)('shop_order', { rlinkWait: 5 }), order);
  assert.deepEqual(shop.calls.at(-1)[1], { rlinkWait: 5 }, 'no argument belongs to the host');
  assert.deepEqual(await use(shop, { ...ctx, rlinkDenied: ['toolbox-shop'] })('shop_order'), order);
  const stop = new AbortController(), slow = use(shop, { ...ctx, signal: stop.signal })('shop_slow');
  stop.abort();
  await assert.rejects(slow, /ended/);
  assert.equal((await use(shop, { ...ctx, session: { ...ctx.session, mcpServers: [] } })('shop_order')).code, 'rlink.disabled', 'a thread without the component still cannot use it');
});

test('a job that failed is over, also when the component says ok:false', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' }, song_cancel: { role: 'cancel' } });
  const ctx = thread('fail'), songs = connect('songs', { song_make: running('s-1'), song_status: { ok: false, id: 's-1', state: 'failed', error: 'The voice broke.' }, song_cancel: { ok: false, id: 's-2', state: 'cancelled' } });
  const answer = await use(songs, ctx)('song_make', { rlinkWait: 5 });
  assert.deepEqual([answer.ok, answer.rlink.state, answer.rlink.reason, answer.pending], [false, 'failed', 'The voice broke.', undefined]);
  const row = (await list(ctx))[0];
  assert.deepEqual([row.state, row.reason], ['failed', 'The voice broke.']);
  assert.equal((await use(songs, ctx)('song_cancel', { id: 's-2' })).rlink.state, 'cancelled');
});

test('a job a command-line engine started can also end without a delivery there', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' }, song_cancel: { role: 'cancel' } });
  const ctx = thread('cli');
  const say = (tool, input, value) => link.overheard(['mcp__toolbox-songs__' + tool], input, JSON.stringify(value), { session: ctx.session, workingDir: ctx.workingDir, config });
  await say('song_make', {}, running('c-1')); await say('song_status', { id: 'c-1' }, { ok: true, id: 'c-1', state: 'failed', error: 'The voice broke.' });
  await say('song_make', {}, running('c-2')); await say('song_cancel', { id: 'c-2' }, { ok: true, id: 'c-2', state: 'cancelled' });
  await say('song_status', { id: 'c-3' }, { ok: true, id: 'c-3', state: 'failed' });
  assert.deepEqual((await list(ctx)).map(r => [r.jobId, r.state, r.reason]).sort(), [['c-1', 'failed', 'The voice broke.'], ['c-2', 'cancelled', undefined]], 'and nothing is written about a job nobody heard of');
});

test('a helper finds its job again, whatever the id looks like, and is never sent to a tool of another component', () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' } });
  const node = content => { const n = { id: 'n' }; app.recordNodeContinuation(n, { type: 'tool_use', id: 'a', name: 'toolbox_songs__song_make', input: {} }); app.recordNodeContinuation(n, { type: 'tool_result', id: 'a', content }); return n; };
  const pending = (id, tool) => ({ ok: true, id, pending: true, rlink: { schema, profile: 'songs', ...(tool ? { resume: { tool, id } } : {}) } });
  const good = node(pending('take.0007', 'song_status'));
  assert.deepEqual(app.rlinkPendingJobIds(good), ['take.0007']);
  assert.match(app.rlinkStepMark(good.continuation.steps[0]), /作业 take\.0007；请用 song_status 按作业/);
  for (const other of [node(pending('odd id', 'song_status')), node(pending('take-1', 'somebody_else')), node(pending('take-1'))]) assert.doesNotMatch(app.rlinkStepMark(other.continuation.steps[0]), /kimodo_status|somebody_else/);
  assert.match(app.rlinkStepMark(node(pending('ab'.repeat(16), 'kimodo_status')).continuation.steps[0]), /请用 kimodo_status 按/);
});

test('an updated component that tells more about the same files does not spoil its history', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' } });
  const file = { path: 'jobs/s-5/a.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: 'a'.repeat(64) };
  const done = (artifact, timeline) => ({ ok: true, id: 's-5', state: 'done', rlink: { schema, profile: 'songs', artifacts: [artifact], checks: [{ name: 'artifact_integrity', status: 'passed' }], timeline } });
  const ctx = thread('update'), answers = { song_make: done(file, { durationMs: 900, segments: [{ startMs: 0, endMs: 900 }] }), song_status: null }, songs = connect('songs', answers);
  const first = (await use(songs, ctx)('song_make')).rlink;
  assert.equal((await link.inspect({ track: 'cut', expectedRevision: 0, run: first.run, digest: first.digest, ref: first.artifacts[0].ref }, ctx, config, true)).ok, true);
  answers.song_status = done({ ...file, durationMs: 900, width: 4, fps: 25, frames: 22 }, { durationMs: 900, precision: 'word', segments: [{ startMs: 0, endMs: 400 }, { startMs: 400, endMs: 900 }] });
  const again = await use(songs, ctx)('song_status', { id: 's-5' });
  assert.deepEqual([again.ok, again.rlink.state, again.rlink.digest], [true, 'done', first.digest], JSON.stringify(again));
  assert.equal((await link.inspect({ action: 'selected', track: 'cut' }, ctx, config)).ok, true);
  answers.song_status = done({ ...file, sha256: 'b'.repeat(64) });
  assert.equal((await use(songs, ctx)('song_status', { id: 's-5' })).rlink.state, 'invalid', 'other bytes are another delivery');
  answers.song_status = done({ ...file, durationMs: 900 });
  assert.equal((await use(songs, ctx)('song_status', { id: 's-5' })).rlink.state, 'done', 'and the files can come back');
});

test('transcripts and video references stay with the project when the start command of their component changes', async () => {
  const asr = (id, kind, env) => fs.writeFileSync(path.join(components, id + '.json'), JSON.stringify({ schema: 1, id, kind, name: id, version: '1', run: { cwd: engine, command: process.execPath, args: [], env },
    ...(kind === 'worker' ? { protocol: 'ruyi.motion.v1' } : { service: { port: 45123, portEnv: 'PORT', health: '/health', component: id }, provides: [{ type: 'asr', path: '/v1', protocol: 'transcriptions', model: 'm' }] }) }));
  const both = env => { asr('asr-shim', 'service', env); asr('motion-reference', 'worker', env); app.invalidateToolboxCache(); };
  both({}); const ctx = thread('move');
  await link.capture({ schema, profile: 'asr', artifacts: [{ type: 'transcript', role: 'metadata' }], checks: [], sources: [{ sha256: 'c'.repeat(64) }], timeline: { unit: 'ms', durationMs: 100, segments: [{ startMs: 0, endMs: 100 }] } }, ctx, { ...config, allowCommandTools: true });
  const seen = async () => (await list(ctx)).map(r => r.profile);
  assert.deepEqual(await seen(), ['asr']);
  both({ NEW_VARIABLE: '1' });
  assert.deepEqual(await seen(), ['asr']);
  fs.rmSync(path.join(components, 'asr-shim.json')); app.invalidateToolboxCache();
  assert.deepEqual(await seen(), [], 'without the component nothing is shown');
});

test('a choice that needs a component which is not installed here says so', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' } });
  const file = { path: 'jobs/s-6/a.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: 'd'.repeat(64), durationMs: 900 };
  const ctx = thread('export'), songs = connect('songs', { song_make: { ok: true, id: 's-6', state: 'done', rlink: { schema, profile: 'songs', artifacts: [file], checks: [{ name: 'artifact_integrity', status: 'passed' }] } }, song_status: running('s-6') });
  const made = (await use(songs, ctx)('song_make')).rlink, ref = made.artifacts[0].ref;
  assert.equal((await link.inspect({ track: 'cut', expectedRevision: 0, run: made.run, digest: made.digest, ref, layers: [{ ref, atMs: 0, lane: 'voice' }] }, ctx, config, true)).ok, true);
  const { manifest } = await link.inspect({ action: 'export', track: 'cut' }, ctx, config);
  assert.equal((await link.inspect({ action: 'rebind', track: 'cut', manifest }, ctx, config)).ready, true);
  fs.rmSync(path.join(components, 'songs.json')); app.invalidateToolboxCache(); app.mcpClients.clear();
  const elsewhere = await link.inspect({ action: 'rebind', track: 'cut', manifest }, thread('import'), config);
  assert.deepEqual([elsewhere.ok, elsewhere.ready, elsewhere.items[0].state, elsewhere.items[0].missingComponent], [true, false, 'missing', 'songs'], JSON.stringify(elsewhere));
});

for (const [how, tool, answer] of [
  ['a cancel is refused', 'song_cancel', { ok: false, code: 'songs.refused', executed: false, error: 'It cannot be stopped any more.' }],
  ['a cancel is accepted before the work has ended', 'song_cancel', { ok: true, id: 'song-7', state: 'cancelled' }],
  ['a question is refused', 'song_status', { ok: false, code: 'songs.refused', executed: false, error: 'Unknown argument lang.' }],
  ['a question fails', 'song_status', { ok: false, error: 'database is locked' }],
  ['a refusal is worded like an end', 'song_status', { ok: false, executed: false, id: 'song-7', state: 'failed', error: 'No.' }],
  ['the workbench gave up waiting', 'song_status', { ok: false, error: 'tool timed out after 60s' }],
]) test('the graphics card stays taken while the job runs, also when ' + how, async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer'), want = minutes => later(minutes * 60000, () => use(engine, other)('kimodo_generate', { rlinkWait: 0 }));
  register('songs', gpu);
  const answers = { song_make: running('song-7'), song_status: running('song-7'), song_cancel: running('song-7') }, songs = connect('songs', answers);
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  answers[tool] = answer;
  await use(songs, other)(tool, { id: 'song-7' });
  assert.equal((await want(1)).code, 'resource_busy', how);
  answers.song_status = running('song-7');
  assert.equal((await want(9)).code, 'resource_busy');
  assert.equal((await want(12)).code, 'resource_busy', 'one unclear answer long ago is no silence');
  answers.song_status = { ok: true, id: 'song-7', state: 'done', rlink: { schema, profile: 'songs', artifacts: [], checks: [] } };
  assert.equal((await want(13)).pending, true);
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
});

test('an answer that takes longer than four seconds still counts', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer');
  register('songs', gpu);
  const songs = connect('songs', { song_make: running('song-8'), song_status: () => new Promise(resolve => setTimeout(resolve, 4300, running('song-8'))), song_cancel: running('song-8') });
  await use(songs, ctx)('song_make', { rlinkWait: 0 });
  const at = minutes => later(minutes * 60000, () => use(engine, other)('kimodo_generate', { rlinkWait: 0 }));
  assert.equal((await at(1)).code, 'resource_busy');
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal((await at(12)).code, 'resource_busy', 'it did answer, only late');
  await new Promise(resolve => setTimeout(resolve, 600));
  songs.client.callTool = async () => ({ ok: false, code: 'songs.unknown_job', error: 'No such job.' });
  assert.equal((await at(13)).pending, true);
  engine.client.callTool = async () => ({ ok: true, id: 'ab'.repeat(16), state: 'cancelled' });
  await use(engine, other)('kimodo_status', { id: 'ab'.repeat(16) });
});

test('a paid tool called by its own name is asked about: the route decides, not the spelling', () => {
  register('shop', { 'image.generate': { role: 'submit', paid: true }, speech_make: { role: 'submit', paid: true } });
  const route = toolName => ({ serverId: 'toolbox-shop', toolName, toolbox: 'shop' }), other = { serverId: 'my-server', toolName: 'speech_make' };
  for (const name of ['image.generate', 'speech_make']) {
    assert.equal(app.nativeToolGate('auto', 'exec', name, {}, () => route(name)), 'ask', name);
    assert.equal(app.nativeToolGate('auto', 'exec', 'tool_invoke_exec', { name, arguments: {} }, called => called === name ? route(name) : null), 'ask', name + ' through a proxy');
    assert.equal(app.stewardPaidSubmissionReason(name, {}), 'paid_generation', 'the steward has no route and leaves it to the user');
  }
  assert.equal(app.nativeToolGate('auto', 'exec', 'speech_make', {}, () => other), 'allow', 'an equal name at another server is that server\'s tool');
});

test('Stop during a tool the declaration leaves out ends that program only when nobody has a job in it', async () => {
  const program = path.join(engine, 'songs.js');
  fs.writeFileSync(program, `const jobs = new Map(), out = (id, value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: value }) + String.fromCharCode(10));
    const say = (id, value) => out(id, { content: [{ type: 'text', text: JSON.stringify(value) }] });
    require('readline').createInterface({ input: process.stdin }).on('line', line => { const q = JSON.parse(line); if (q.id === undefined) return;
      if (q.method === 'initialize') return out(q.id, { protocolVersion: q.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'songs', version: '1' } });
      if (q.method === 'tools/list') return out(q.id, { tools: ['song_make', 'song_status', 'tidy_names'].map(name => ({ name, inputSchema: { type: 'object' } })) });
      const { name, arguments: a } = q.params || {};
      if (name === 'song_make') { const id = 'song-' + (jobs.size + 1); jobs.set(id, Date.now() + a.ms); return setTimeout(say, a.think || 0, q.id, { ok: true, id, state: 'running' }); }
      if (name === 'song_status') return say(q.id, jobs.has(a.id) ? { ok: true, id: a.id, state: Date.now() < jobs.get(a.id) ? 'running' : 'done', rlink: { schema: 'ruyi.hyperlink.v1', profile: 'songs', artifacts: [], checks: [] } } : { ok: false, code: 'songs.unknown_job', error: 'No such job.' });
      if (name === 'tidy_names') return;   // works on and never answers
      out(q.id, {}); });`);
  register('songs', { song_make: { role: 'submit', paid: true }, song_status: { role: 'status' } }, { files: undefined, studio: undefined, clock: undefined }, { args: [program] });
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === 'toolbox-songs'), one = thread('one'), two = thread('two');
  const stopped = async client => { const stop = new AbortController(); setTimeout(() => stop.abort(), 100); return use({ client, server: 'toolbox-songs' }, { ...two, signal: stop.signal })('tidy_names'); };
  const children = []; let client;
  const fresh = async () => { client = await app.getMcpClient(entry); children.push(client.child); };
  await fresh();
  try {
    await use({ client, server: 'toolbox-songs' }, one)('song_make', { ms: 1500, rlinkWait: 0 });
    assert.equal((await stopped(client)).ok, false);
    assert.equal(client.dead, false, 'the job of the other thread goes on');
    assert.equal((await use({ client, server: 'toolbox-songs' }, one)('song_status', { id: 'song-1' })).rlink.state, 'running');
    for (let i = 0; i < 100 && !client.dead; i++) await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(client.dead, true, 'the last job has ended, so the stopped tool is ended too');
    // An order on its way may be paid already. The stop does not cost its result.
    await fresh();
    const ordering = use({ client, server: 'toolbox-songs' }, one)('song_make', { ms: 300, think: 900, rlinkWait: 0 });
    while (!client.submitting) await new Promise(resolve => setTimeout(resolve, 5));   // it has been sent
    await stopped(client); assert.equal((await ordering).rlink.state, 'running'); assert.equal(client.dead, false, 'the order was answered');
    for (let i = 0; i < 100 && !client.dead; i++) await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(client.dead, true);
    await fresh();
    await stopped(client);
    assert.equal(client.dead, true, 'without a job Stop ends it at once, as with any server');
  } finally {
    // Windows keeps the folder of a program until it has really ended.
    const gone = Promise.all(children.map(child => new Promise(resolve => child.exitCode !== null || child.signalCode !== null ? resolve() : child.once('exit', resolve))));
    app.killAllMcpClients(); await gone;
  }
});

test('a job that was stopped before the component answered still gets its record', async () => {
  const engine = motion(), ctx = thread('singer'), other = thread('dancer'), stop = new AbortController();
  register('songs', gpu);
  let give; const songs = connect('songs', { song_make: () => new Promise(resolve => { give = () => resolve(running('song-11')); }), song_status: running('song-11'), song_cancel: running('song-11') });
  const sent = use(songs, { ...ctx, signal: stop.signal })('song_make', { rlinkWait: 0 });
  while (!give) await new Promise(resolve => setTimeout(resolve, 5));
  stop.abort();
  assert.equal((await sent).code, 'rlink.interrupted');
  give();
  let row; for (let i = 0; i < 100 && !row; i++) { await new Promise(resolve => setTimeout(resolve, 10)); row = (await list(ctx)).find(r => r.jobId === 'song-11'); }
  assert.deepEqual([row?.state, !!row?.holdsGpu], ['running', true], 'so the user finds it and can free the card');
  assert.match((await use(engine, other)('kimodo_generate', { rlinkWait: 0 })).hint, /user can free/);
  await link.inspect({ action: 'release', run: row.run }, { ...ctx, recheckProject: async () => true }, config);
  // With privacy protection there is no record, so nobody is sent to look for one.
  const locked = { ...config, privacyModeV1: 'strict' }, quiet = connect('songs', { song_make: running('song-12'), song_status: running('song-12'), song_cancel: running('song-12') });
  await link.call(quiet.client, { serverId: quiet.server, toolName: 'song_make' }, { rlinkWait: 0 }, { ...ctx, config: locked });
  const busy = await use(engine, other)('kimodo_generate', { rlinkWait: 0 });
  assert.equal(busy.code, 'resource_busy');
  assert.doesNotMatch(busy.hint, /user can free/);
  quiet.client.dead = true;
  await link.askHolders();
});

test('an updated component may also deliver one more file for a finished job', async () => {
  register('songs', { song_make: { role: 'submit' }, song_status: { role: 'status' } });
  const file = { path: 'jobs/s-13/a.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: 'a'.repeat(64) }, more = { path: 'jobs/s-13/wave.png', role: 'preview', type: 'image', bytes: 9, sha256: 'c'.repeat(64) };
  const done = (...artifacts) => ({ ok: true, id: 's-13', state: 'done', rlink: { schema, profile: 'songs', artifacts, checks: [{ name: 'artifact_integrity', status: 'passed' }] } });
  const ctx = thread('more'), answers = { song_make: done(file), song_status: done(more, file) }, songs = connect('songs', answers);
  const first = (await use(songs, ctx)('song_make')).rlink, again = await use(songs, ctx)('song_status', { id: 's-13' });
  assert.deepEqual([again.ok, again.rlink.state, again.rlink.digest, again.rlink.artifacts], [true, 'done', first.digest, first.artifacts], 'the record and its references stay');
  answers.song_status = done(more);
  assert.equal((await use(songs, ctx)('song_status', { id: 's-13' })).rlink.state, 'invalid', 'a file that is missing now is another delivery');
});

test('a component with paid tools is not handed to a command-line engine to run by itself', () => {
  register('shop', { shop_make: { role: 'submit', paid: true } }); register('songs', gpu);
  const servers = {};
  app.addExternalMcpServersToMap(servers, config);
  assert.deepEqual(Object.keys(servers).filter(id => id.startsWith('toolbox-')), ['toolbox-songs']);
  assert.deepEqual(['toolbox-shop', 'toolbox-songs', 'my-server'].map(link.paidComponent), [true, false, false]);
});
