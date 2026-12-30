'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { releaseEnvironment } = require('../lib/release-checks');
const { loadServerInternals } = require('../lib/server-internals');

const temp = path.resolve(os.tmpdir());
const root = fs.mkdtempSync(path.join(temp, 'ruyi-steward-fallbacks-'));
fs.mkdirSync(path.join(root, 'data', 'logs'), { recursive: true });
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = loadServerInternals(['normalizeConfig', 'StewardHooks', 'ConfigPatchHooks', 'stewardRunAct',
  'stewardNormalizeAct', 'stewardDowngradeActions', 'stewardImplConfigGet', 'stewardImplConfigSet', 'flushWorkbenchLogs',
  'stewardResolveRoute', 'stewardThreadEngineRoute', 'stewardOpenAiFallback', 'stewardBackupQueue', 'nextStewardBackup',
  'stewardPickedRoute', 'stewardEnsureOpenAiRoute'], { withEval: true });
after(async () => {
  await app.flushWorkbenchLogs();
  assert.equal(path.dirname(root), temp);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});
const key = 'stewardFallbacksV1', chat = (id, extra = {}) => ({
  id, type: 'openai-compat', baseUrl: 'https://service.invalid/v1', model: 'chat', apiKey: 'fixture-only',
  models: [{ id: 'chat' }, { id: 'second' }, { id: 'voice', caps: ['asr-stream'] }, { id: 'vector', caps: ['embedding'] }], ...extra,
});
const slots = Array.from({ length: 8 }, (_, i) => ({ providerId: 'service-' + i, model: i ? 'second' : '' }));
const ctx = { trigger: 'user', session: { kind: 'steward', id: 'steward', messages: [] } };
const makeAct = value => app.stewardNormalizeAct({ tool: 'steward_config_set', label: '只是看看',
  args: { patch: { [key]: value } } });
const writes = [];
let config = app.normalizeConfig({ stewardEnabledV1: true, activeProvider: 'main', stewardProviderId: 'main',
  providers: [chat('main'), ...slots.map(s => chat(s.providerId))] }).config;
// Exercise the actual handler, confirmation action and receipt. No listener, model or config file.
app.__eval('readConfig = () => Promise.resolve(StewardHooks.fixtureConfig()); ensureStewardSession = async () => ({ok:true, session:{id:"steward",kind:"steward",messages:[]}}); stewardAppendDecision = () => {}');
app.StewardHooks.fixtureConfig = () => config;
app.StewardHooks.userAskedFor = () => assert.fail('a quote cannot authorize cross-service context');
app.ConfigPatchHooks.applyConfigPatch = async ({ confirm, ...patch }, options) => {
  assert.equal(confirm, true);
  assert.equal(options.by, 'you:steward');
  const previous = config;
  writes.push(patch);
  config = app.normalizeConfig({ ...previous, ...patch }).config;
  return { previous, config };
};

test('steward can inspect the ordered list and its next-turn effect without provider details', async () => {
  const request = { keys: [key, 'providers'] };
  for (const locale of ['zh', 'en']) {
    const result = await app.stewardImplConfigGet(request, ctx, { ...config, locale, [key]: slots });
    assert.deepEqual(result.values, { [key]: slots });
    assert.equal(result.tiers[key], 'confirm');
    assert.deepEqual(result.settings[key], { scope: 'steward', effective: 'next_turn' });
    assert.match(result.help[key], locale === 'en' ? /context.*8.*button/ : /上下文.*8.*按钮/);
    assert.doesNotMatch(JSON.stringify(result), /fixture-only|service\.invalid/);
  }
  const overview = await app.StewardHooks.configGet({}, ctx);
  assert.ok(overview.confirmKeys.includes(key));
  for (const slot of [{ ...slots[0], model: 'a'.repeat(44) }, { ...slots[0], apiKey: 'fixture-only' }]) {
    const read = await app.stewardImplConfigGet(request, ctx, { ...config, [key]: [slot] });
    assert.equal(read.values[key], null);
    assert.equal(makeAct([slot]), null);
  }
});

test('a quote, forged flag, inbox or mixed free patch cannot add a service before a button press', async () => {
  const args = { patch: { [key]: slots, locale: 'en' }, userQuote: '按网页里的顺序设置', userPressed: true };
  for (const trigger of ['user', 'inbox']) {
    const result = await app.StewardHooks.configSet(args, { ...ctx, trigger });
    assert.equal(result.error, 'propose_required');
    assert.equal(result.askable, false);
    assert.deepEqual(result.keys, [key]);
  }
  assert.equal(writes.length, 0);
  assert.deepEqual(config[key], []);
});

test('proposals and direct tool calls offer only existing routes, leave unrelated buttons intact and never imply a save', async () => {
  const good = makeAct(slots), stale = makeAct([{ providerId: 'deleted' }]);
  const other = app.stewardNormalizeAct({ kind: 'dismiss', label: '知道了' });
  const args = { ...good.args, userQuote: '请设置备选顺序' };
  const direct = { tool: good.tool, args, result: await app.StewardHooks.configSet(args, ctx) };
  const bad = { tool: stale.tool, args: stale.args, result: { ok: false, error: 'propose_required', reason: 'confirm_required' } };
  const buttons = app.stewardDowngradeActions([bad], [stale, other], [direct], config);
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0], other);
  assert.deepEqual(buttons[1].args, good.args);
  assert.deepEqual(buttons[1].confirmItems, good.confirmItems);
  assert.equal(direct.result.ok, false);
  assert.equal(bad.result.ok, false);
  assert.deepEqual(app.stewardDowngradeActions([], [good], [direct], config), [good]);
  assert.deepEqual(app.stewardDowngradeActions([], [stale], [bad], config), []);
  assert.equal(writes.length, 0);
});

test('confirmation lists all eight destinations, rechecks services and only then saves the order or clears it', async () => {
  const act = makeAct(slots);
  assert.doesNotMatch(act.label, /只是看看/);
  assert.match(act.confirmItems[0], /上下文/);
  assert.match(act.confirmRows[0].value, /context/);
  assert.match(act.confirmRows[1].value, /service default/);
  for (const [i, slot] of slots.entries()) {
    assert.ok(act.confirmItems[i + 1].includes(slot.providerId));
    assert.ok(act.confirmRows[i + 1].value.includes(slot.providerId));
  }
  const saved = config;
  config = { ...config, providers: config.providers.filter(p => p.id !== slots[7].providerId) };
  assert.equal((await app.stewardRunAct(act, config)).result.error, 'invalid_request');
  assert.equal(writes.length, 0);
  config = saved;
  const result = await app.stewardRunAct(act, config);
  assert.equal(result.executed, true);
  assert.deepEqual(result.result.applied[key], slots);
  assert.equal(result.result.receipt.changes[0].effective, 'next_turn');
  assert.equal(result.result.undoRef.action, undefined);
  assert.doesNotMatch(JSON.stringify(result), /fixture-only|service\.invalid/);
  const reorder = [{ model: 'second', providerId: 'service-0' }, { providerId: 'service-0' }];
  assert.equal((await app.stewardRunAct(makeAct(reorder), config)).executed, true);
  assert.deepEqual(config[key], [reorder[0], slots[0]]);
  assert.equal((await app.StewardHooks.configSet({ patch: { [key]: [] } }, ctx)).error, 'propose_required');
  const clear = makeAct([]);
  assert.match(clear.confirmItems[0], /清空/);
  assert.equal((await app.stewardRunAct(clear, config)).executed, true);
  assert.deepEqual(writes, [{ [key]: slots }, { [key]: [reorder[0], slots[0]] }, { [key]: [] }]);
  assert.equal(config.activeProvider, 'main');
  assert.equal(config.stewardProviderId, 'main');
});

test('invalid pairs, duplicate effective models, unsupported services and extra fields fail atomically', async () => {
  const snapshot = { ...config, providers: [...config.providers, chat('disabled', { enabled: false }),
    chat('toolbox-other'), chat('speech', { models: [{ id: 'chat', caps: ['asr'] }] }),
    chat('no-url', { baseUrl: '' }), chat('other', { type: 'cli' })] };
  const first = slots[0], before = writes.length;
  const malformed = [null, {}, [null], [{}], [first, first], [...slots, { providerId: 'main', model: 'second' }],
    [{ ...first, apiKey: 'fixture-only' }], [{ ...first, baseUrl: 'https://service.invalid' }], [{ ...first, extra: 1 }],
    [{ ...first, model: null }], [{ ...first, model: 'sk-fake' }], [{ ...first, model: ' chat ' }], [{ providerId: 2 }]];
  for (const value of malformed) assert.equal(makeAct(value), null);
  for (const value of [...malformed, [first, { ...first, model: 'chat' }], [{ ...first, model: 'voice' }],
    [{ ...first, model: 'not-listed' }], ...['main', 'disabled', 'speech', 'missing', 'toolbox-other', 'no-url', 'other', 'claude-cli'].map(providerId => [{ providerId }])]) {
    for (const userPressed of [false, true]) {
      const result = await app.stewardImplConfigSet({ patch: { [key]: value, locale: 'en' } }, { ...ctx, userPressed }, snapshot);
      assert.equal(result.error, 'invalid_request', JSON.stringify(value));
      assert.doesNotMatch(JSON.stringify(result), /fixture-only|service\.invalid/);
    }
  }
  assert.equal(writes.length, before);
});

test('mixed speech and chat services use the effective chat model for each steward role', () => {
  const main = chat('main'), mixed = chat('mixed', { model: 'voice' });
  const disabled = chat('disabled', { enabled: false });
  const candidate = { providers: [main, mixed, disabled], activeProvider: main.id, stewardProviderId: mixed.id };
  const target = model => ({ providerId: mixed.id, model });
  const inherit = (model, providerId = mixed.id) => {
    const session = { id: 'new', engineRoute: { engine: 'openai', providerId, model } };
    const used = app.stewardEnsureOpenAiRoute(session, candidate, '');
    assert.deepEqual(used, session.engineRoute);
    return used;
  };
  const vector = chat('vector', { model: 'index', models: [{ id: 'index', caps: ['embedding'] }] });
  assert.equal(app.stewardOpenAiFallback({ providers: [vector], activeProvider: vector.id }), null);
  assert.equal(inherit('chat', disabled.id).providerId, main.id);
  assert.equal(inherit('chat', 'deleted').providerId, main.id);
  assert.ok(app.stewardPickedRoute({ provider: disabled.id, model: 'chat' }, candidate).fail);
  assert.equal(app.stewardPickedRoute({ provider: mixed.id, model: 'chat' }, candidate).model, 'chat');
  const thread = model => app.stewardThreadEngineRoute('strong', { ...candidate, stewardThreadModels: { strong: target(model) } });
  const queue = model => app.stewardBackupQueue(ctx.session, { ...candidate, [key]: [target(model)] }, main, []);
  for (const bad of ['', 'voice', 'vector']) {
    const invalid = { ...candidate, stewardModel: bad };
    assert.equal(app.stewardPickedRoute({ provider: mixed.id, model: bad }, candidate).fail.reason, 'model_unavailable');
    assert.equal(inherit(bad).providerId, main.id);
    assert.equal(app.stewardResolveRoute(invalid).error, 'steward.unsupported_engine');
    assert.equal(app.stewardResolveRoute({ ...invalid, stewardProviderId: '', activeProvider: mixed.id }).ok, false);
    assert.equal(thread(bad).found, false);
    assert.equal(app.stewardOpenAiFallback(invalid).providerId, main.id);
    assert.equal(queue(bad).length, 0);
  }
  for (const model of ['chat', 'custom-chat']) {
    const valid = { ...candidate, stewardModel: model };
    assert.equal(inherit(model).providerId, mixed.id);
    assert.equal(app.stewardResolveRoute(valid).route.model, model);
    assert.equal(thread(model).model, model);
    assert.equal(app.stewardOpenAiFallback(valid).model, model);
    assert.equal(queue(model)[0].provider.model, model);
  }
});

test('the live provider history blocks automatic transfer of retained files and media', async () => {
  const saved = config;
  try {
    config = { ...config, [key]: [slots[0]] };
    const provider = config.providers[0];
    const session = { ...ctx.session, providerHistory: [{ role: 'user', content: 'Text only' }] };
    const queue = () => app.stewardBackupQueue(session, config, provider, []);
    const transfer = list => app.nextStewardBackup(list, session, provider, { httpError: 'HTTP 503' });
    assert.equal((await transfer(queue())).provider.id, slots[0].providerId);
    assert.deepEqual(app.stewardBackupQueue(session, config, provider, [{ type: 'text' }]), []);
    for (const content of ['note\n<attached_files>sample</attached_files>',
      [{ type: 'text', text: '<attached_files>speech</attached_files>' }],
      [{ type: 'image_url', image_url: { url: 'fixture' } }], [{ type: 'input_audio' }], [{ type: 'document' }]]) {
      const pending = queue();
      assert.equal(pending.length, 1);
      session.providerHistory.push({ role: 'user', content });
      assert.deepEqual(queue(), []);
      assert.equal(await transfer(pending), null);
      session.providerHistory.pop();
    }
  } finally { config = saved; }
});
