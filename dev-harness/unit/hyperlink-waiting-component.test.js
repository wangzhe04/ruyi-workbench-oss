'use strict';
// 155 §4.3: a component was updated to a version that needs a later Ruyi. It is not started any more, but what it made is
// still the person's, and a job that runs is not forgotten. Real registrations and records, a made-up component.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-waiting-')), data = path.join(root, 'data'), toolbox = path.join(root, 'toolbox'), project = path.join(root, 'project'), engine = path.join(root, 'engine');
for (const dir of [data, path.join(toolbox, 'components'), project, path.join(engine, 'studio')]) fs.mkdirSync(dir, { recursive: true });
Object.assign(process.env, { RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, RUYI_TOOLBOX_HOME: toolbox, RUYI_BUNDLED_COMPONENTS: '0', RUYI_HYPERLINK_JOB_CHECK_MS: '100', RUYI_HYPERLINK_GPU_SILENCE_MS: '2500' });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true }, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], stewardEnabledV1: false, schedulerEnabledV1: false, agentAutoWake: false }));
const app = require('../lib/server-internals').loadServerInternals(['RuyiHyperLink', 'EventStreamHooks', 'createSession', 'readConfig', 'mutateConfig', 'mcpClients', 'mcpClientFingerprints', 'mcpEntryFingerprint', 'resolveExternalMcpServers', 'enabledToolboxComponents', 'flushWorkbenchLogs', 'invalidateToolboxCache', 'RUNTIME']); app.RUNTIME.token = 'test';
after(async () => { app.RUNTIME.token = ''; app.mcpClients.clear(); await new Promise(r => setTimeout(r, 100)); await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); });
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), server = 'toolbox-songs', wav = Buffer.from('sound'), done = new Set();
function register(version, needs) {
  fs.writeFileSync(path.join(toolbox, 'components', 'songs.json'), JSON.stringify({ schema: 1, id: 'songs', kind: 'mcp', name: 'Songs', version, storesText: true, sendsOut: false, ...(needs ? { needs } : {}), run: { cwd: engine, command: process.execPath, args: ['none.js'], env: {} }, mcp: { transport: 'stdio' },
    hyperlink: { schema: 1, studio: path.join(engine, 'studio'), files: { roots: ['jobs'], master: ['audio.speech'] }, clock: { unit: 'ms' }, tools: { song_make: { role: 'submit' }, song_status: { role: 'status' } } } }));
  app.invalidateToolboxCache();
}
const answer = id => ({ ok: true, id, state: done.has(id) ? 'done' : 'running', ...(done.has(id) ? { rlink: { schema: 'ruyi.hyperlink.v1', profile: 'songs', artifacts: [{ path: 'jobs/' + id + '/a.wav', role: 'master', type: 'audio.speech', bytes: wav.length, sha256: sha(wav), durationMs: 900 }], checks: [{ name: 'artifact_integrity', status: 'passed' }] } } : {}) });
const client = { id: server, tools: ['song_make', 'song_status'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })), callTool: async (name, args) => answer(args.job || args.id) };
const finish = id => { const file = path.join(engine, 'studio', 'jobs', id, 'a.wav'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, wav); done.add(id); };

test('a component that waits for an update keeps its works in the window and its running job in mind', async () => {
  register('1.0.0'); const config = await app.readConfig(), link = app.RuyiHyperLink;
  app.mcpClients.set(server, client); app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
  const session = await app.createSession({ title: 'songs', cwd: project }); session.turnSeq = 1;
  const ctx = { session, config, workingDir: project, canPoll: () => true }, call = args => link.call(client, { serverId: server, toolName: 'song_make' }, { rlinkWait: 0, ...args }, ctx);
  finish('old'); await call({ job: 'old' }); await call({ job: 'running' });
  const shelf = (viewer, using = config) => link.inspect({ action: 'library', profile: 'songs' }, { ...ctx, viewer }, using), before = await shelf(true); assert.ok(before.total >= 1, JSON.stringify(before).slice(0, 300));
  assert.equal(link.openJobs(session.id).length, 1, 'the control: one job is waited for');
  register('1.1.0', { workbench: '99.0.0' }); assert.equal(app.enabledToolboxComponents(config).some(c => c.id === 'songs'), false, 'the control: nobody can use it now');
  const window = await shelf(true); assert.equal(window.total, before.total, 'the person still sees what it made: ' + JSON.stringify(window).slice(0, 300));
  assert.deepEqual([...link.limited(config, { ...ctx, viewer: true }).ids], ['songs'], 'and can only look'); assert.equal(await link.studioMedia(fs.realpathSync.native(path.join(engine, 'studio', 'jobs', 'old', 'a.wav')), config), true, 'and can listen to it');
  assert.equal((await shelf(false)).ok, false, 'a thread cannot use it');
  await new Promise(r => setTimeout(r, 700)); assert.equal(link.openJobs(session.id).length, 1, 'the running job is not forgotten');
  // Switched off by the person is another matter: that hides it, as ever.
  const off = { ...config, toolbox: { autoDiscover: true, disabled: ['songs'] } }; assert.equal((await shelf(true, off)).ok, false); assert.equal(link.limited(off, { ...ctx, viewer: true }).ids.size, 0);
  register('1.1.0'); finish('running'); for (let i = 0; i < 60 && link.openJobs(session.id).length; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(link.openJobs(session.id).length, 0); assert.equal((await app.EventStreamHooks.pendingAgentWakeJobs(session)).length, 1, 'after the update the end is told');
  // It stays away: the thread is told why, instead of being sent to a tool that is not there.
  await call({ job: 'stuck' }); register('1.2.0', { workbench: '99.0.0' }); for (let i = 0; i < 80 && link.openJobs(session.id).length; i++) await new Promise(r => setTimeout(r, 100));
  const said = (await app.EventStreamHooks.pendingAgentWakeJobs(session)).map(row => JSON.stringify(row)).find(row => row.includes('stuck')); assert.match(String(said), /needs Ruyi 99\.0\.0/); assert.doesNotMatch(said, /Call song_status/);
});
