'use strict';

const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-effort-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals([
  'defaultConfig', 'mutateConfig', 'applyConfigPatch', 'openThread', 'updateSessionMeta', 'saveSession', 'loadSession',
  'threadTurnEffort', 'createTurnRequest', 'providerWireProtocol', 'AGENT_CLI_ADAPTERS', 'sessionMeta',
  'turnSettlers', 'sessionMetaDeferChains', 'eventStreamRing', 'threadFolderSuccessor', 'readConfig',
  'handleSessionApiRoutes', 'keepJsonBody', 'flushWorkbenchLogs',
  'sessionWriteChains', 'sessionEffortOverrides', 'readSessionHeadText', 'RUYI_EVENTS', 'sendError', 'overlayUnflushedSessionIndex',
  'sessionPermissionModeOverrides', 'sessionDesktopToolsOverrides',
], { withEval: true });
after(async () => {
  try { await app.flushWorkbenchLogs(); }
  finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
});

async function patch(id, threadEffort, extra = {}) {
  const req = { method: 'PATCH' }, reply = {};
  app.keepJsonBody(req, { threadEffort, ...extra });
  const res = {
    writeHead(status) { reply.status = status; },
    end(body) { Object.assign(reply, JSON.parse(body)); },
  };
  await app.handleSessionApiRoutes(req, res, '/api/sessions/' + id).catch(error => app.sendError(res, error));
  return reply;
}

test('only a new user conversation inherits the last selection, including an explicit default', async () => {
  const make = (by = 'user', messages) => app.openThread({ by, title: 'test', cwd: root, messages });
  const old = await make();
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = 'max'; });
  await app.applyConfigPatch({ lastThreadEffort: 'low' });
  const first = await make();
  assert.equal(first.threadEffort, 'max');
  for (const other of [await app.loadSession(old.id), await make('schedule'), await make('steward'), await make('user', [{ role: 'user', content: 'test' }])]) {
    assert.equal(other.threadEffort, undefined);
  }
  await app.updateSessionMeta(first.id, { threadEffort: 'minimal' });
  await app.saveSession(first);
  assert.equal((await app.loadSession(first.id)).threadEffort, 'minimal');
  assert.equal((await patch(first.id, '')).status, 200);
  assert.equal((await make()).threadEffort, '');
  await app.applyConfigPatch({ newLook: false });
  assert.equal((await make()).threadEffort, undefined);
});

test('a rejected engine change cannot leave an unsaved effort on the next turn', async () => {
  const thread = await app.openThread({ by: 'user', cwd: root });
  const engineRoute = { engine: 'agent', agentCliType: 'kimi', model: '' };
  await assert.rejects(app.updateSessionMeta(thread.id, { threadEffort: 'high', engineRoute }, { external: true }), { code: 'model.engine_retired' });
  assert.equal((await app.loadSession(thread.id)).threadEffort, thread.threadEffort);
});

test('a stale menu cannot report a successful change after switching back', async () => {
  await app.applyConfigPatch({ newLook: true });
  const { id } = await app.openThread({ by: 'user', cwd: root });
  assert.equal((await patch(id, 'low')).status, 200);
  await app.applyConfigPatch({ newLook: false });
  assert.equal((await patch(id, 'high')).status, 409);
  assert.equal((await app.loadSession(id)).threadEffort, 'low');
  assert.equal((await app.readConfig()).lastThreadEffort, 'low');
});

test('a failed default write leaves the thread saved and reports the part that failed', async () => {
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = 'low'; });
  const { id } = await app.openThread({ by: 'user', cwd: root });
  const restore = app.__eval("(() => { const write = writeConfigAtomic; writeConfigAtomic = async () => { throw new Error('write failed'); }; return () => { writeConfigAtomic = write; }; })()");
  try {
    const result = await patch(id, 'medium');
    assert.equal(result.ok, true);
    assert.equal(result.effortDefaultSaved, false);
    assert.equal(result.session.threadEffort, 'medium');
  } finally { restore(); }
  assert.equal((await app.openThread({ by: 'user', cwd: root })).threadEffort, 'low');
});

test('an unwritable head cannot announce or retain a failed choice, even during a turn', async () => {
  const { id } = await app.openThread({ by: 'user', cwd: root });
  await app.updateSessionMeta(id, { threadEffort: '' });
  const choices = () => app.eventStreamRing.filter(frame => frame.event === 'thread.choices' && frame.data.sessionId === id).length;
  const before = choices(), restore = app.__eval("(() => { const write = writeSessionHead; writeSessionHead = async () => { throw new Error('write failed'); }; return () => { writeSessionHead = write; }; })()");
  try {
    for (const running of [false, true]) {
      if (running) app.turnSettlers.set(id, {});
      await assert.rejects(app.updateSessionMeta(id, { threadEffort: 'max' }), /write failed/);
      assert.equal((await app.loadSession(id)).threadEffort, '');
      assert.equal(choices(), before);
    }
  } finally { restore(); app.turnSettlers.delete(id); }
});

test('an effort PATCH cannot change live rights, even with confirmation', async () => {
  await app.mutateConfig(config => { config.newLook = true; config.permissionMode = 'default'; });
  const { id } = await app.openThread({ by: 'user', cwd: root }), events = [];
  const off = app.RUYI_EVENTS.subscribe((name, data) => { if (data?.sessionId === id) events.push(name); });
  const restore = app.__eval("(() => { const write = writeSessionHead; writeSessionHead = async () => { throw new Error('write failed'); }; return () => { writeSessionHead = write; }; })()");
  app.turnSettlers.set(id, {});
  try {
    for (const extra of [{ permissionMode: 'acceptEdits' }, { desktopTools: true, confirm: true }, { permissionMode: null }, { desktopTools: false }]) {
      const reply = await patch(id, 'high', extra);
      assert.equal(app.sessionPermissionModeOverrides.has(id), false);
      assert.equal(app.sessionDesktopToolsOverrides.has(id), false);
      assert.equal(reply.status, 400);
      assert.equal(reply.error.code, 'session.effort_with_rights');
    }
    assert.ok(!events.some(name => ['session.permission_mode', 'session.desktop_tools', 'thread.choices'].includes(name)));
  } finally { restore(); off(); app.turnSettlers.delete(id); }
});

for (const running of [true, false]) for (const fail of [true, false]) test(`save queued behind a ${fail ? 'failed' : 'successful'} ${running ? 'live' : 'idle'} effort write uses only committed effort`, async t => {
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = null; });
  const thread = await app.openThread({ by: 'user', cwd: root }), { id } = thread;
  const stop = Promise.withResolvers(), entered = Promise.withResolvers(), release = Promise.withResolvers();
  if (running) app.turnSettlers.set(id, stop);
  const restore = app.__eval(`pause => {
    const write = writeSessionHead;
    writeSessionHead = async (...args) => { writeSessionHead = write; await pause(); return write(...args); };
    return () => { writeSessionHead = write; };
  }`)(async () => { entered.resolve(); await release.promise; if (fail) throw new Error('write failed'); });
  try {
    const change = app.updateSessionMeta(id, { threadEffort: 'max' });
    await Promise.race([entered.promise, change]);
    const queued = Promise.withResolvers();
    t.mock.method(app.sessionWriteChains, 'set', function (key, value) {
      if (key === id) queued.resolve();
      return Map.prototype.set.call(this, key, value);
    });
    const progress = app.saveSession(thread);
    await Promise.race([queued.promise, progress]);
    const during = app.sessionEffortOverrides.get(id);
    release.resolve();
    if (fail) await assert.rejects(change, /write failed/); else await change;
    await progress;
    const expected = fail ? undefined : 'max';
    assert.equal(JSON.parse(await app.readSessionHeadText(id)).threadEffort, expected);
    assert.equal(app.overlayUnflushedSessionIndex(new Map()).get(id).threadEffort, expected);
    assert.equal(app.threadTurnEffort({ newLook: true }, await app.loadSession(id), {}), expected);
    assert.equal(during, undefined);
  } finally {
    restore(); release.resolve(); app.turnSettlers.delete(id); stop.resolve();
    await app.sessionMetaDeferChains.get(id);
  }
});

test('the last live choice survives a restart before settlement and a stale final save', async () => {
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = null; });
  const original = await app.openThread({ by: 'user', cwd: root }), { id } = original;
  const stop = Promise.withResolvers();
  app.turnSettlers.set(id, stop);
  try {
    await app.updateSessionMeta(id, { threadEffort: 'high' });
    await app.updateSessionMeta(id, { threadEffort: '' });
    assert.equal((await loadServerInternals(['loadSession']).loadSession(id)).threadEffort, '');
    assert.equal(app.sessionMeta(original).threadEffort, '');
    assert.equal(original.threadEffort, undefined);
    await app.saveSession(original);
  } finally {
    app.turnSettlers.delete(id);
    stop.resolve();
    await app.sessionMetaDeferChains.get(id);
  }
  assert.equal((await loadServerInternals(['loadSession']).loadSession(id)).threadEffort, '');
});

test('continuing in another folder preserves a service default even before the first message', async () => {
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = null; });
  const { id } = await app.openThread({ by: 'user', cwd: root });
  await app.mutateConfig(config => { config.lastThreadEffort = 'high'; });
  const next = await app.threadFolderSuccessor(id, { cwd: root }, await app.readConfig());
  assert.equal(next.threadEffort, undefined);
  await app.updateSessionMeta(id, { threadEffort: '' });
  assert.equal((await app.threadFolderSuccessor(id, { cwd: root }, await app.readConfig())).threadEffort, '');
});

test('a turn keeps its effort across requests, leaving the provider used by helpers alone', async () => {
  const config = { newLook: true, locale: 'en-US' }, provider = Object.freeze({ model: 'm', reasoningEffort: 'medium' });
  const session = { id: 'sess_effort1', providerHistory: [{ role: 'user', content: 'test' }], threadEffort: 'high' };
  const start = (style, model = provider.model) => app.createTurnRequest({ session, config, provider, model, wire: app.providerWireProtocol(style),
    turnEffort: app.threadTurnEffort(config, session, provider), route: { provider }, serverToolItems: [], toolLoading: { current: () => [] },
    prompt: { lastCheck: () => ({ sys: 'test', stateNotes: [] }) } });
  const current = start('chat');
  session.threadEffort = 'low';
  assert.equal((await current.build(false)).reasoning_effort, 'high');
  assert.equal((await start('responses').build(false)).reasoning.effort, 'low');
  assert.equal((await start('anthropic', 'claude-sonnet-4-6').build(false)).output_config.effort, 'low');
  session.threadEffort = '';
  assert.equal(Object.hasOwn(await start('chat').build(false), 'reasoning_effort'), false);
  assert.equal((await start('responses').build(false)).reasoning, undefined);
  assert.equal((await start('anthropic', 'claude-sonnet-4-6').build(false)).output_config?.effort, undefined);
  for (const value of [undefined, null, 'other']) {
    session.threadEffort = value;
    assert.equal((await start('chat').build(false)).reasoning_effort, 'medium');
  }
  assert.equal(provider.reasoningEffort, 'medium');
});

test('inherited effort respects thinking Off and remains available on a different service', async () => {
  await app.mutateConfig(config => { config.newLook = true; config.lastThreadEffort = 'max'; });
  const session = await app.openThread({ by: 'user', cwd: root }), config = { newLook: true, locale: 'en-US' };
  session.providerHistory = [{ role: 'user', content: 'test' }];
  for (const [model, type] of [['claude-opus-5', 'disabled'], ['claude-sonnet-5-5', 'between_tools']]) {
    const provider = { model, apiStyle: 'anthropic', anthropicThinking: 'off' };
    const request = app.createTurnRequest({ session, config, provider, model, wire: app.providerWireProtocol(provider),
      turnEffort: app.threadTurnEffort(config, session, provider), route: { provider }, serverToolItems: [], toolLoading: { current: () => [] },
      prompt: { lastCheck: () => ({ sys: 'test', stateNotes: [] }) } });
    const body = await request.build(false);
    assert.equal(body.thinking.type, type);
    assert.equal(body.output_config?.effort, undefined);
    assert.equal(app.threadTurnEffort(config, session, { ...provider, apiStyle: 'chat' }), 'max');
    assert.equal(app.threadTurnEffort(config, session, { ...provider, anthropicThinking: 'adaptive' }), 'max');
    assert.equal(session.threadEffort, 'max');
  }
});

test('the CLI uses its nearest supported effort and leaves the saved choice intact', async () => {
  const config = { ...app.defaultConfig(), newLook: true, includeWorkbenchMcp: false, claudeThinkingEffort: 'medium' };
  for (const [threadEffort, expected] of [['none', 'low'], ['minimal', 'low'], ['max', 'max'], ['', ''], [undefined, 'medium']]) {
    const session = { id: 'sess_effort2', threadEffort };
    const claudeThinkingEffort = app.threadTurnEffort(config, session) ?? config.claudeThinkingEffort;
    const args = await app.AGENT_CLI_ADAPTERS.claude.buildArgs({ config: { ...config, claudeThinkingEffort }, session, basePrompt: 'test', attachments: [], interactive: false });
    assert.equal(args.includes('--effort') ? args[args.indexOf('--effort') + 1] : '', expected);
    assert.equal(session.threadEffort, threadEffort);
    assert.equal(app.threadTurnEffort({ ...config, newLook: false }, session), undefined);
  }
});
