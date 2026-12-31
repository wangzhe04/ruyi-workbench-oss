'use strict';
// 4.0: the level of thinking of each role with a model of its own (config.modelEfforts, src/04ic): how it is stored, and what the services are really asked for.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-role-efforts-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_LOCAL_PROVIDER_ANCHOR: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const app = require('../lib/server-internals').loadServerInternals(['defaultConfig', 'mutateConfig', 'applyConfigPatch', 'stewardApplyThreadTier', 'createSession', 'runSessionTurn', 'runStewardTurn', 'turnSettlers', 'activeAgentRuns']);
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('the server keeps only known roles and levels, one at a time; main is the level a new thread begins with', async () => {
  await app.applyConfigPatch({ modelEfforts: { steward: 'low', strong: 'max', other: 'high', fast: 'loud' } });
  let config = await app.applyConfigPatch({ modelEfforts: { steward: '', main: 'high' } });
  assert.deepEqual(config.modelEfforts, { steward: '', strong: 'max' }); assert.equal(config.lastThreadEffort, 'high');
  for (const odd of [{ strong: 'High', main: 'loud' }, null, 'max', ['max']]) { config = await app.applyConfigPatch({ modelEfforts: odd }); assert.deepEqual([config.modelEfforts, config.lastThreadEffort], [{ steward: '', strong: 'max' }, 'high'], JSON.stringify(odd)); }
  config = await app.applyConfigPatch({ modelEfforts: { main: '' } }); assert.equal(config.lastThreadEffort, null);
  await app.mutateConfig(config => { config.modelEfforts = { strong: 'high', main: 'low', x: 1 }; }); assert.deepEqual((await app.applyConfigPatch({ locale: 'en-US' })).modelEfforts, { strong: 'high' }, 'main has its own place');
});

test('a thread of the steward begins with the level of its tier, only with a model of its own and in the new look', () => {
  const config = { ...app.defaultConfig(), newLook: true, providers: ['ds', 'relay'].map(id => ({ id, type: 'openai-compat', label: id, model: id, models: [{ id }], baseUrl: 'https://relay.example', enabled: true })), activeProvider: 'ds', modelEfforts: { strong: 'max', fast: 'low' }, stewardThreadModels: { strong: { providerId: 'ds', model: 'ds' }, fast: { providerId: '', model: '' } } };
  const begin = (tier, how = config, picked) => { const session = { id: 'sess_level1' }; app.stewardApplyThreadTier(session, tier, how, picked); return session.threadEffort; };
  assert.equal(begin('strong'), 'max'); assert.equal(begin('fast'), undefined); assert.equal(begin('strong', { ...config, newLook: false }), undefined);
  assert.equal(begin('strong', config, { providerId: 'relay', model: 'relay' }), undefined, 'a model named for this one thread');
});

test('what the services are really asked for: the level of helpers and of the steward, and that of the service when they follow', async () => {
  const work = path.join(root, 'work'); fs.mkdirSync(work, { recursive: true }); let asked = [];
  const service = async name => Object.assign(await startFakeProvider({ models: [name], handler: async request => {
    const who = JSON.stringify(request.messages[0] || '').includes('子任务执行体') ? 'helper' : (request.tools || []).some(one => one.function.name === 'steward_thread_new') ? 'steward' : 'thread';
    if (request.stream) asked.push([who, name, request.body.reasoning_effort ?? '-'].join(' '));
    const did = request.messages.slice(request.messages.findLastIndex(one => one.role === 'user') + 1).some(one => one.role === 'tool');
    return who === 'thread' && request.stream && !did ? toolCallFrames('orchestrate_agents', { task: 'say hi', toolTier: 'read' }, 'c1') : textFrames('done');
  } }), { name });
  const one = await service('m1'), two = await service('h1'), of = (id, url) => ({ id, label: id, type: 'openai-compat', baseUrl: url, apiKey: 'k', model: id, models: [{ id }], reasoningEffort: 'high', enabled: true });
  const base = { desktopMcp: { enabled: false, autodetect: false }, newLook: true, locale: 'zh-CN', providers: [of('m1', one.url), of('h1', two.url)], activeProvider: 'm1', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], permissionMode: 'bypass', includeWorkbenchMcp: false, stewardEnabledV1: true, lastThreadEffort: null, modelEfforts: { subagent: 'low', steward: 'low' } };
  const settled = async () => { for (let i = 0; i < 200 && (app.turnSettlers.size || app.activeAgentRuns.size); i++) await new Promise(done => setTimeout(done, 50)); const all = [...new Set(asked)].sort(); asked = []; return all; };
  const turn = async more => { await app.mutateConfig(config => { Object.assign(config, base, more); }); const session = await app.createSession({ title: 't', cwd: work }); await app.runSessionTurn({ sessionId: session.id, message: 'go', cwd: work, source: 'http', onEvent() {} }); return settled(); };
  const steward = async more => { await app.mutateConfig(config => { Object.assign(config, base, more); }); await app.runStewardTurn({ trigger: 'user', message: 'hi' }); return settled(); };
  try {
    assert.deepEqual(await turn({ subagentPreferredProvider: 'h1', subagentPreferredModel: 'h1' }), ['helper h1 low', 'thread m1 high']);
    assert.deepEqual(await turn({ subagentPreferredProvider: '', subagentPreferredModel: '' }), ['helper m1 high', 'thread m1 high'], 'follows: the level that is left over does nothing');
    assert.deepEqual(await steward({ stewardProviderId: 'h1', stewardModel: 'h1' }), ['steward h1 low']); assert.deepEqual(await steward({ stewardProviderId: '', stewardModel: '' }), ['steward m1 high']);
  } finally { await one.close(); await two.close(); }
});
