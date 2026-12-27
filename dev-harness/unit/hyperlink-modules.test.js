'use strict';
// The module table: what a declaration may say, what it may not, and how a component describes a new tool by itself.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const voice = require('../lib/fake-voice-component');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-modules-'));
const [data, components, studio, engine, project] = ['data', 'components', 'studio', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, studio, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'RuyiHyperLinkModules', 'HyperLinkReceipts', 'HyperLinkTasks', 'scanToolboxComponents', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint',
  'mcpClientFingerprints', 'buildBridgedCatalog', 'bridgedCatalogKey', 'inferToolResources', 'bridgedToolTier', 'stewardPaidSubmissionReason', 'nativeToolGate', 'flushWorkbenchLogs']);
after(async () => { await app.flushWorkbenchLogs(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

const good = changes => voice.declaration(studio, changes);
function declare(hyperlink, extra = {}) {
  voice.register(components, studio, { hyperlink, ...extra });
  app.invalidateToolboxCache();
  const component = app.scanToolboxComponents().find(c => c.id === voice.id);
  assert.ok(component, 'a wrong declaration never costs the component its registration');
  return app.RuyiHyperLinkModules.declared(component);
}
const fields = result => result.errors.map(e => e.field);

test('a complete declaration becomes a module of the same shape as a built-in one', () => {
  const { module, errors, warnings } = declare(good());
  assert.deepEqual([errors, warnings], [[], []]);
  assert.deepEqual([module.id, module.source, module.component, module.server, module.panel], [voice.id, 'declared', voice.id, 'toolbox-my-voice', null]);
  assert.deepEqual([module.statusTool, module.cancelTool, module.infoTool], ['voice_status', 'voice_cancel', null]);
  const built = app.RuyiHyperLinkModules.builtin('motion');
  for (const name of ['path', 'jobId', 'manifest', 'artifact', 'finish', 'verdict', 'isMain']) assert.equal(typeof module[name], typeof built[name], name);
});

test('words of a component are one plain line, and a new title is not a new delivery', () => {
  const { module } = declare(good()), { compact } = app.HyperLinkReceipts, run = 'a'.repeat(32);
  const link = name => ({ schema: 'ruyi.hyperlink.v1', profile: voice.id, checks: [{ name: 'artifact_integrity', status: 'passed', reason: 'fine' }, { name: 'loudness', status: 'failed', reason: 'Too\nquiet.\u202e' }],
    artifacts: [{ path: 'jobs/one/take.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: 'b'.repeat(64), startMs: 0, name }] });
  const first = compact(module, link('  Watch\tthe\u0000 door. '), run, 'x'), second = compact(module, link('字'.repeat(200)), run, 'x');
  assert.deepEqual([first.artifacts[0].name, first.artifacts[0].startMs, [...second.artifacts[0].name].length], ['Watch the door.', 0, 80]);
  assert.equal(first.digest, second.digest);
  assert.deepEqual(first.checks, [{ name: 'artifact_integrity', status: 'passed' }, { name: 'loudness', status: 'failed', reason: 'Too quiet.' }]);
  assert.equal(compact(module, link({ text: 'no' }), run, 'x').artifacts[0].name, undefined);
  const row = { state: 'failed' };
  module.failed(row, { error: 'The voice\nbroke. ' + 'x'.repeat(400) });
  assert.equal(row.reason.length, 300);
  const motion = app.RuyiHyperLinkModules.builtin('motion'), other = { state: 'failed' };
  motion.failed(other, { error: 'text of the engine' });
  assert.equal(other.reason, undefined, 'receipts of the built-in modules keep their shape');
});

test('no component works inside the data folder, one that ships with the workbench included', () => {
  const at = (id, ...more) => path.join(data, 'components', id, ...more), parse = component => app.RuyiHyperLinkModules.declared({ id: 'my-voice', kind: 'mcp', name: 'Voice', version: '1', ...component });
  // Its place is beside the data folder, where the file tools and the encryption census do not take it for data of the workbench.
  assert.deepEqual(fields(parse({ bundled: true, hyperlink: good({ studio: path.join(data + '-components', 'my-voice', 'studio') }) })), []);
  for (const studio of [at('my-voice', 'studio'), at('other', 'studio'), data, path.join(data, 'sessions')])
    assert.deepEqual(fields(parse({ bundled: true, hyperlink: good({ studio }) })), ['studio'], studio);
  assert.deepEqual(fields(parse({ hyperlink: good({ studio: at('my-voice', 'studio') }) })), ['studio']);
  // A registration file cannot call itself bundled.
  assert.deepEqual(fields(declare(good({ studio: at('my-voice', 'studio') }), { bundled: true })), ['studio']);
});

test('every wrong field is named, and the component stays a plain MCP', () => {
  const result = declare({ schema: 1, studio: 'voice', tools: { voice_generate: { role: 'begin' }, voice_status: { role: 'status', gpu: true }, 'no spaces': { role: 'submit' }, other: 'submit' },
    files: { roots: ['../up', 'jobs'], master: [] }, clock: { unit: 'frames' }, checks: { integrity: ['Artifact Integrity'] } });
  assert.equal(result.module, undefined);
  assert.deepEqual(fields(result).sort(), ['checks.integrity[0]', 'clock', 'files.master', 'files.roots[0]', 'studio', 'tools.no spaces', 'tools.other', 'tools.voice_generate.role', 'tools.voice_status.gpu'].sort());
  assert.ok(result.errors.every(e => e.code && e.message.length > 10));
  assert.ok(app.resolveExternalMcpServers(config).some(e => e.id === voice.server));
  assert.equal(app.RuyiHyperLink.speaks(voice.server), false);
  assert.deepEqual(app.RuyiHyperLink.declaration(app.scanToolboxComponents().find(c => c.id === voice.id)).ok, false);
});

test('a declaration cannot reach outside its own folder or take the place of the workbench', () => {
  for (const folder of [path.parse(root).root, os.homedir(), data, path.join(data, 'sessions'), root, '\\\\server\\share\\voice', 'jobs'])
    assert.deepEqual(fields(declare(good({ studio: folder }))), ['studio'], folder);
  for (const bad of ['..', 'a/b', 'C:', '.hidden', 'a b', '']) assert.ok(fields(declare(good({ files: { roots: [bad], master: ['audio'] } }))).includes('files.roots[0]'), bad);
  for (const id of ['motion', 'asr', 'reference', 'asset', 'generated', 'video']) {
    const result = app.RuyiHyperLinkModules.declared({ id, kind: 'mcp', name: id, version: '', hyperlink: good() });
    assert.deepEqual(fields(result), ['id'], id);
  }
  const { module } = declare(good());
  const job = 'line-1';
  for (const p of ['jobs/line-1/a.wav', 'jobs/line-1/takes/a.v2.wav', 'jobs/line-1/\u4f60\u597d.wav']) assert.equal(module.path(p), true, p);
  for (const p of ['jobs/line-1/../../x.wav', 'jobs/../x/a.wav', 'other/line-1/a.wav', 'jobs/line-1/a.wav.', 'jobs/line-1/a.wav:stream', 'jobs\\line-1\\a.wav', '/jobs/line-1/a.wav', 'C:/jobs/line-1/a.wav', 'jobs/line-1/a b.wav', 'jobs/a.wav'])
    assert.equal(module.path(p), false, p);
  const file = { path: 'jobs/line-2/a.wav', role: 'master', type: 'audio.speech', bytes: 4, sha256: 'a'.repeat(64) };
  const link = { schema: 'ruyi.hyperlink.v1', profile: voice.id, artifacts: [file], checks: [{ name: 'artifact_integrity', status: 'passed' }] };
  assert.match(module.manifest({ id: job, rlink: link }), /artifacts\[0\]\.path/, 'a job cannot claim the file of another job');
  assert.match(module.manifest({ id: 'line-2', rlink: { ...link, profile: 'motion' } }), /profile my-voice/, 'a receipt cannot speak for another module');
  assert.match(module.manifest({ id: 'line-2', rlink: { ...link, checks: [] } }), /artifact_integrity/);
  assert.equal(typeof module.manifest({ id: 'line-2', rlink: link }), 'object');
});

test('unknown fields are told but do no harm, so an older workbench can read a newer declaration', () => {
  const { module, warnings } = declare({ ...good(), panel: 'my-panel', files: { roots: ['jobs'], master: ['audio'], color: 'red' } });
  assert.ok(module);
  assert.equal(module.panel, null, 'a component never brings a panel');
  assert.deepEqual(warnings.map(w => [w.field, w.code]), [['panel', 'unknown_field'], ['files.color', 'unknown_field']]);
});

test('a component can take the task half alone', () => {
  const { module } = declare({ schema: 1, tools: { voice_generate: { role: 'submit' }, voice_status: { role: 'status', id: 'job', wait: 'timeout' } } });
  assert.deepEqual(module.halves, ['tasks']);
  assert.deepEqual(module.manifest({ id: 'x', state: 'done' }), { profile: voice.id, artifacts: [], checks: [] });
  assert.equal(module.path('jobs/x/a.wav'), false);
});

test('a declaration raises care, never lowers a permission', () => {
  declare(good({ tools: { ...good().tools, voice_generate: { role: 'submit', paid: true, network: true } } }));
  const tier = toolName => app.bridgedToolTier({ serverId: voice.server, toolName, toolbox: voice.id }, config);
  assert.deepEqual(['voice_generate', 'voice_status', 'voice_cancel'].map(tier), ['exec', 'exec', 'exec']);
  assert.equal(app.stewardPaidSubmissionReason('toolbox_my_voice__voice_generate', { text: 'x' }), 'paid_generation', 'costs money under any name');
  assert.equal(app.stewardPaidSubmissionReason('toolbox_my_voice__voice_status', { id: 'x' }), '');
  assert.equal(app.stewardPaidSubmissionReason('media_generate', { taskId: 'x' }), '');
  assert.deepEqual(app.inferToolResources('toolbox_my_voice__voice_generate', {}, { serverId: voice.server, toolName: 'voice_generate' }, project, 'exec'), [], 'work in a studio takes no lease on the project');
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === voice.server);
  const shown = app.buildBridgedCatalog([entry], [{ entry, list: [{ name: 'voice_generate', description: 'Speak.', inputSchema: { type: 'object', properties: {} } }] }]).tools[0].function;
  assert.match(shown.description, /costs money.*goes online/);
});

test('the engine describes a new tool by itself, and its known tools keep their meaning', () => {
  const file = path.join(components, 'kimodo.json');
  fs.writeFileSync(file, JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.2.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
  app.invalidateToolboxCache();
  const meta = value => ({ _meta: { 'ruyi.hyperlink/tool': value } });
  const list = [{ name: 'kimodo_status', ...meta({ role: 'submit' }) }, { name: 'motion_crowd', ...meta({ role: 'submit', gpu: true, key: 'idempotencyKey' }) }, { name: 'motion_odd', ...meta({ role: 'boss' }) },
    { name: 'motion_other' }, { name: 'motion_takeover', ...meta({ role: 'status' }) }, { name: 'kimodo_score', ...meta({ role: 'submit' }) }].map(t => ({ inputSchema: { type: 'object', properties: {} }, ...t }));
  const motion = app.RuyiHyperLinkModules.builtin('motion'), of = name => app.RuyiHyperLinkModules.toolOf(motion, name, { tools: list });
  assert.deepEqual([of('motion_crowd').role, of('motion_crowd').gpu], ['submit', true]);
  assert.equal(of('kimodo_status').role, 'status');
  assert.deepEqual([of('motion_odd'), of('motion_other'), of('motion_takeover')], [null, null, null]);
  assert.equal(of('kimodo_score').gpu, undefined, 'the engine knows best whether a tool still needs the card');
  assert.equal(app.RuyiHyperLinkModules.toolOf(motion, 'kimodo_score', {}).gpu, true, 'an older engine says nothing, then the table counts');
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === 'toolbox-kimodo');
  const tools = Object.fromEntries(app.buildBridgedCatalog([entry], [{ entry, list }]).tools.map(t => [t.function.name.split('__')[1], t.function]));
  assert.ok(tools.motion_crowd.parameters.properties.rlinkWait);
  assert.equal(tools.motion_other.parameters.properties.rlinkWait, undefined);
  const privateConfig = { ...config, privacyModeV1: 'strict' };
  const generation = [{ entry, list: [{ name: 'kimodo_generate', inputSchema: { type: 'object', properties: {} } }] }];
  const shown = config => JSON.stringify(app.buildBridgedCatalog([entry], generation, { config }).tools);
  assert.match(shown(config), /rlinkWork/);
  assert.doesNotMatch(shown(privateConfig), /rlinkWork/);
  assert.notEqual(app.bridgedCatalogKey([entry], config), app.bridgedCatalogKey([entry], privateConfig));
  // The registration can say the same. Only the tools of the field are read for a component the workbench knows.
  fs.writeFileSync(file, JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.2.0', run: { cwd: engine, command: process.execPath, args: ['--version'] },
    hyperlink: { schema: 1, studio: 'C:\\', tools: { motion_crowd: { role: 'submit' }, kimodo_cancel: { role: 'submit' } } } }));
  app.invalidateToolboxCache();
  const component = app.scanToolboxComponents().find(c => c.id === 'kimodo');
  assert.equal(app.RuyiHyperLinkModules.toolOf(motion, 'motion_crowd', { component }).role, 'submit');
  assert.equal(app.RuyiHyperLinkModules.toolOf(motion, 'kimodo_cancel', { component }).role, 'cancel');
  assert.equal(app.RuyiHyperLinkModules.declared(component), null, 'the built-in module speaks for it');
});

test('a new engine tool is waited for, recorded and shown without a change to the workbench', async () => {
  const id = 'e7'.repeat(16), sha = voice.hash('crowd'), clip = 'jobs/' + id + '/01/motion.npz';
  const tools = [{ name: 'motion_crowd', _meta: { 'ruyi.hyperlink/tool': { role: 'submit' } } }, { name: 'kimodo_status' }];
  let asked = 0;
  const client = { id: 'toolbox-kimodo', tools, async callTool(name) {
    if (name === 'motion_crowd') return { ok: true, id, state: 'queued' };
    if (++asked < 2) return { ok: true, id, state: 'running', stage: 'exporting' };
    return { ok: true, id, state: 'done', files: [clip], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'motion_crowd', checks: [{ name: 'artifact_integrity', status: 'passed' }],
      artifacts: [{ path: clip, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, bytes: 5, sha256: sha }] } };
  } };
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === client.id);
  app.mcpClients.set(client.id, client); app.mcpClientFingerprints.set(client.id, app.mcpEntryFingerprint(entry));
  const ctx = { session: { id: 's', cwd: project }, config, workingDir: project, canPoll: () => true };
  const result = await app.RuyiHyperLink.call(client, { serverId: client.id, toolName: 'motion_crowd' }, {}, ctx);
  assert.deepEqual([result.ok, result.state, result.rlink.operation, asked], [true, 'done', 'motion_crowd', 2]);
  const row = (await app.RuyiHyperLink.inspect({ action: 'library' }, ctx, config)).items[0];
  assert.deepEqual([row.operation, row.sha256], ['motion_crowd', sha]);
  const listed = (await app.RuyiHyperLink.inspect({ action: 'modules' }, ctx, config)).modules.find(m => m.id === 'motion');
  assert.ok(listed.tools.some(t => t.name === 'motion_crowd' && t.role === 'submit' && t.offered));
  app.mcpClients.clear(); app.mcpClientFingerprints.clear();
});

test('the task half works alone: names of arguments, waiting, resuming and a finished job without files', async () => {
  declare({ schema: 1, tools: { voice_generate: { role: 'submit' }, voice_status: { role: 'status', id: 'job', wait: 'timeout' } } });
  const calls = [], answers = [{ ok: true, id: 'read-1', state: 'pending' }, { ok: true, id: 'read-1', state: 'working', stage: 'page 3 of 8' }, { ok: true, id: 'read-1', state: 'completed', result: { text: 'the text' } }];
  const client = { id: voice.server, tools: [{ name: 'voice_generate' }, { name: 'voice_status' }], callTool: async (name, args) => { calls.push([name, args]); return answers[Math.min(calls.length, 3) - 1]; } };
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === client.id);
  app.mcpClients.set(client.id, client); app.mcpClientFingerprints.set(client.id, app.mcpEntryFingerprint(entry));
  const ctx = { session: { id: 's', cwd: project }, config, workingDir: project, canPoll: () => true };
  const call = (toolName, args) => app.RuyiHyperLink.call(client, { serverId: client.id, toolName }, args, ctx);
  const begun = await call('voice_generate', { file: 'a.pdf', rlinkWait: 0 });
  assert.deepEqual([begun.pending, begun.rlink.stage], [true, 'queued']);
  assert.deepEqual(begun.rlink.resume, { tool: 'voice_status', id: 'read-1', rlinkWait: 120, arguments: { job: 'read-1', rlinkWait: 120 } });
  const ended = await call('voice_status', begun.rlink.resume.arguments);
  assert.deepEqual([ended.ok, ended.state, ended.result.text, ended.rlink.artifacts], [true, 'done', 'the text', []]);
  assert.deepEqual(calls, [['voice_generate', { file: 'a.pdf' }], ['voice_status', { job: 'read-1' }], ['voice_status', { job: 'read-1', timeout: 0 }]]);
  const row = (await app.RuyiHyperLink.inspect({ action: 'list', profile: voice.id }, ctx, config)).items[0];
  assert.deepEqual([row.jobId, row.state, row.operation, row.artifacts, row.main], ['read-1', 'done', 'voice_generate', 0, undefined]);
  app.mcpClients.clear(); app.mcpClientFingerprints.clear();
});

test('state words and the queue are fields, not guesses', () => {
  const { settled, queueOf } = app.HyperLinkTasks, { general } = app.HyperLinkReceipts;
  assert.deepEqual(settled({ state: 'queued' }), { state: 'running', stage: 'queued' });
  assert.deepEqual(['working', 'completed', 'succeeded', 'canceled', 'error', 'pending'].map(state => settled({ state }).state), ['running', 'done', 'done', 'cancelled', 'failed', 'running']);
  const known = { state: 'done', id: 'x' };
  assert.equal(settled(known), known, 'known words pass untouched');
  assert.deepEqual(queueOf(general, { state: 'running', queue: { lane: 'gpu', ahead: 3 } }), { lane: 'gpu', ahead: 3 });
  assert.deepEqual(queueOf(general, { state: 'running', queue: { lane: 'cpu' } }), { lane: 'cpu' });
  assert.equal(queueOf(general, { state: 'done', queue: { lane: 'gpu', ahead: 3 } }), undefined);
  const motion = app.RuyiHyperLinkModules.builtin('motion');
  assert.deepEqual(queueOf(motion, { state: 'running', stage: 'queued for GPU (2 ahead)' }), { lane: 'gpu', ahead: 2 }, 'the wording of older engines is still read');
});

test('the shared card is one line for every component', () => {
  const { computeSnapshot, admit } = app.RuyiHyperLink;
  const idle = { schema: 'ruyi.compute.v1', state: 'idle', owner: null, waiting: 0 };
  assert.equal(computeSnapshot({ ...idle, state: 'busy', owner: 'voice' }).owner, 'voice', 'a new role on the card is a role like any other');
  assert.equal(computeSnapshot({ ...idle, state: 'busy', owner: 'Not a word' }), null);
  const slot = admit('my-voice-submit', { sessionId: 'a' }, true);
  assert.equal(admit('motion-submit', { sessionId: 'b' }, true).busy.code, 'resource_busy');
  slot.release();
});
