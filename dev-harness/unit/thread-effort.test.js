'use strict';

const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-effort-'));
Object.assign(process.env, { HOME: root, USERPROFILE: root, RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root });
after(() => fs.rmSync(root, { recursive: true, force: true }));
const app = require('../lib/server-internals').loadServerInternals([
  'defaultConfig', 'mutateConfig', 'applyConfigPatch', 'openThread', 'updateSessionMeta', 'saveSession', 'loadSession',
  'threadTurnEffort', 'createTurnRequest', 'providerWireProtocol', 'AGENT_CLI_ADAPTERS',
]);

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
  await app.mutateConfig(config => { config.lastThreadEffort = ''; });
  assert.equal((await make()).threadEffort, '');
  await app.applyConfigPatch({ newLook: false });
  assert.equal((await make()).threadEffort, undefined);
});

test('a turn keeps its effort across requests, leaving the provider used by helpers alone', async () => {
  const config = { newLook: true, locale: 'en-US' }, provider = Object.freeze({ model: 'm', reasoningEffort: 'medium' });
  const session = { id: 'sess_effort1', providerHistory: [{ role: 'user', content: 'test' }], threadEffort: 'high' };
  const start = style => app.createTurnRequest({ session, config, provider, model: provider.model, wire: app.providerWireProtocol(style),
    turnEffort: app.threadTurnEffort(config, session, provider), route: { provider }, serverToolItems: [], toolLoading: { current: () => [] },
    prompt: { lastCheck: () => ({ sys: 'test', stateNotes: [] }) } });
  const current = start('chat');
  session.threadEffort = 'low';
  assert.equal((await current.build(false)).reasoning_effort, 'high');
  assert.equal((await start('responses').build(false)).reasoning.effort, 'low');
  session.threadEffort = '';
  assert.equal(Object.hasOwn(await start('chat').build(false), 'reasoning_effort'), false);
  for (const value of [undefined, null, 'other']) {
    session.threadEffort = value;
    assert.equal((await start('chat').build(false)).reasoning_effort, 'medium');
  }
  assert.equal(provider.reasoningEffort, 'medium');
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
