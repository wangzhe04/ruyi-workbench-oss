'use strict';
// How each model service did the last time it was asked (13ce): from turns, tests and changes of the settings, never from a question of its own.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Readable } = require('node:stream'), { EventEmitter } = require('node:events');
const { startFakeProvider, textFrames, usageFrame } = require('../lib/fake-openai-provider');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-service-states-'))), data = path.join(root, 'data'), work = path.join(root, 'work');
fs.mkdirSync(data); fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const app = require('../lib/server-internals').loadServerInternals(['createSession', 'runSessionTurn', 'readConfig', 'mutateConfig', 'CONFIG_SCHEMA', 'ServiceStateHooks', 'sanitizeProvider', 'flushWorkbenchLogs'], { withEval: true });
const file = path.join(data, 'service-states.json'), stored = () => JSON.parse(fs.readFileSync(file, 'utf8')).services;
let service, answer = () => [...textFrames('Yes.'), usageFrame(3, 1)];

before(async () => {
  service = await startFakeProvider({ handler: req => answer(req) });
  const own = { type: 'openai-compat', baseUrl: service.url + '/v1', apiKey: 'test-key', model: 'm1', models: ['m1', 'm2'] };
  app.__eval('invalidateConfigReads()');
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: app.CONFIG_SCHEMA, privacyModeV1: 'off', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], includeWorkbenchMcp: false,
    autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], killPortOnStart: false, permissionMode: 'bypass', autoVerify: false,
    providers: [{ id: 'one', label: 'One', ...own }, { id: 'two', label: 'Two', ...own }], activeProvider: 'one' }));
});
after(async () => { await service.close(); await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const view = async () => app.ServiceStateHooks.view(await app.readConfig());
const plain = rows => Object.fromEntries(Object.entries(rows).map(([id, { at, ...row }]) => { assert.ok(Date.now() - Date.parse(at) < 60000, at); return [id, row]; }));
async function turn(more = {}) {
  const session = await app.createSession({ title: 'x', cwd: work });
  await app.runSessionTurn({ session, source: 'http', onEvent: () => {}, body: { message: 'Hello', ...more } });
}
const edit = change => app.mutateConfig(config => { change(config.providers.find(p => p.id === 'one'), config); return {}; });

test('nothing is known of a service nobody has asked', async () => assert.deepEqual(await view(), {}));

test('a turn tells how its service did, and only of that one', async () => {
  await turn();
  assert.deepEqual(plain(await view()), { one: { ok: true } });
  answer = () => ({ status: 401, json: { error: { message: 'Incorrect API key provided: test-key' } } });
  await turn();
  assert.deepEqual(plain(await view()), { one: { ok: false, errorClass: 'provider_misconfigured', status: 401 } });
  assert.deepEqual(plain(stored()), plain(await view()), 'it is kept for the next start');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('test-key'), 'no words of the service in it');
});

test('another address or key: what was known no longer holds; another name changes nothing', async () => {
  await edit(one => { one.label = 'Uno'; });
  assert.equal((await view()).one.ok, false);
  await edit(one => { one.apiKey = 'a-better-key'; });
  assert.deepEqual(await view(), {});
});

test('a failure may have been about the model: with another one it is open again; that it worked stays true', async () => {
  const { turnEnded } = app.ServiceStateHooks, who = { providerId: 'one' };
  await turnEnded({ who }, { ok: false, errorClass: 'provider_error', error: 'HTTP 400: no such model' });
  assert.deepEqual(plain(await view()), { one: { ok: false, errorClass: 'provider_error', status: 400 } });
  await edit(one => { one.model = 'm2'; });
  assert.deepEqual(await view(), {});
  await turnEnded({ who }, { ok: true });
  await edit(one => { one.model = 'm1'; });
  assert.deepEqual(plain(await view()), { one: { ok: true } });
});

test('what says nothing about the service changes nothing', async () => {
  const { turnEnded } = app.ServiceStateHooks, who = { providerId: 'one' }, before = await view();
  await turnEnded({ who, stopped: true }, { ok: false });                                                   // the person stopped it
  await turnEnded({ who, idleMs: 9 }, { ok: false, errorClass: 'idle_timeout' });
  await turnEnded({ who, declined: {} }, { ok: false, errorClass: 'provider_error' });                      // the model declined the question
  await turnEnded({ who }, { ok: false, errorClass: 'tool_loop' });
  await turnEnded({ who }, { ok: false, errorClass: 'provider_error', error: 'HTTP 500' });
  const bad = await view(); assert.equal(bad.one.ok, false);
  await turnEnded({ who }, { ok: true, errorClass: 'tool_loop' });                                          // the same tool again and again: Ruyi ended it, and 12d calls that no failure
  assert.deepEqual(await view(), bad);
  await turnEnded({ who }, { ok: true });
  await turnEnded({ who: { engine: 'claude' } }, { ok: false, errorClass: 'claude_cli_error' });            // no service at all
  assert.deepEqual(plain(await view()), plain(before));
});

test('a turn that began before the address or key was changed says nothing about the service as it is now', async () => {
  const { turnEnded } = app.ServiceStateHooks, startedAt = Date.now();
  await edit(one => { one.apiKey = 'the-next-key'; });
  await turnEnded({ who: { providerId: 'one' }, startedAt }, { ok: false, errorClass: 'provider_misconfigured', error: 'HTTP 401: no' });
  assert.ok(!('one' in await view()));
  await turnEnded({ who: { providerId: 'one' }, startedAt: Date.now() + 1 }, { ok: true });
  assert.deepEqual(plain(await view()).one, { ok: true });
});

test('a test counts for the service as it was tested: at once when it is saved like that, otherwise with the save', async () => {
  const config = await app.readConfig(), saved = config.providers.find(p => p.id === 'two'), { tested } = app.ServiceStateHooks;
  await tested(saved, { ok: true });
  assert.equal((await view()).two.ok, true);
  await tested({ ...saved, apiKey: 'draft-key' }, { ok: false, code: 'provider.test_unauthorized', errorClass: 'provider_misconfigured', detail: 'HTTP 401: no' });
  assert.equal((await view()).two.ok, true, 'a draft is not the service that is in use');
  await app.mutateConfig(now => { now.providers.find(p => p.id === 'two').apiKey = 'draft-key'; return {}; });
  assert.deepEqual(plain({ two: (await view()).two }), { two: { ok: false, errorClass: 'provider_misconfigured', status: 401 } });
  await tested({ ...saved, apiKey: 'draft-key' }, { ok: false, code: 'provider.test_needs_model', errorClass: 'provider_misconfigured' });
  assert.equal((await view()).two.status, 401, 'a missing model name is no answer of the service');
});

test('a test counts once: an address that is tried out and left again does not bring an old answer back', async () => {
  const { tested, turnEnded } = app.ServiceStateHooks, put = key => app.mutateConfig(now => { now.providers.find(p => p.id === 'two').apiKey = key; return {}; });
  const saved = (await app.readConfig()).providers.find(p => p.id === 'two'), first = saved.apiKey;
  await tested(saved, { ok: true }); await turnEnded({ who: { providerId: 'two' } }, { ok: false, errorClass: 'network_down' });
  await put('another'); await put(first);
  assert.ok(!('two' in await view()), 'nobody has asked it since');
  await tested({ ...saved, apiKey: 'draft' }, { ok: true }); await new Promise(resolve => setTimeout(resolve, 30));
  const before = Date.now(); await put('draft');
  assert.ok(Date.parse((await view()).two.at) < before, 'it has the time of the test, not of the save');
});

test('a service that answers a test with HTTP 503 is in trouble, whatever was known before; nothing here keeps the answer from the person', async () => {
  const check = app.__eval('ProviderCheck.handleApiRoutes'), ask = async provider => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ provider, single: true }))]), { method: 'POST', headers: {} }), chunks = [];
    const res = Object.assign(new EventEmitter(), { writeHead() { return this; }, setHeader() {}, write(x) { chunks.push(x); }, end(x) { if (x) chunks.push(x); this.writableFinished = true; } });
    await check(req, res, '/api/provider/test'); return JSON.parse(Buffer.concat(chunks.map(x => Buffer.from(x))).toString('utf8'));
  };
  await app.ServiceStateHooks.turnEnded({ who: { providerId: 'one' } }, { ok: true });
  const one = (await app.readConfig()).providers.find(p => p.id === 'one');
  answer = () => ({ status: 503, json: { error: { message: 'over capacity' } } });
  assert.equal((await ask(one)).ok, false);
  assert.deepEqual(plain(await view()).one, { ok: false, errorClass: 'provider_error', status: 503 });
  answer = () => [...textFrames('Yes.'), usageFrame(3, 1)];
  app.__eval('globalThis.ruyiReadConfig = readConfig; globalThis.ruyiReads = 0; readConfig = (...given) => (++globalThis.ruyiReads > 1 ? Promise.reject(new Error("held")) : globalThis.ruyiReadConfig(...given))');
  try { assert.equal((await ask(one)).ok, true); } finally { app.__eval('readConfig = globalThis.ruyiReadConfig'); }
  assert.ok(globalThis.ruyiReads > 1, 'it was asked, and could not be read');
});

test('a service that was removed leaves nothing behind', async () => {
  await app.mutateConfig(config => { config.providers = config.providers.filter(p => p.id !== 'two'); return {}; });
  assert.ok(!('two' in await view()));
  for (let i = 0; i < 100 && 'two' in stored(); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(!('two' in stored()), 'nor in the file');
});

test('the same answer again is not written to the disk each time', async () => {
  const { turnEnded } = app.ServiceStateHooks;
  await turnEnded({ who: { providerId: 'one' } }, { ok: true });
  const was = fs.statSync(file, { bigint: true }).mtimeNs;
  for (let i = 0; i < 5; i++) await turnEnded({ who: { providerId: 'one' } }, { ok: true });
  assert.equal(fs.statSync(file, { bigint: true }).mtimeNs, was);
});
