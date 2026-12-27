'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');
const maker = require('../lib/sealed-data-maker');
const { loadWorkDataChunks } = require('../lib/work-data-chunks-fixture');
const { functionBlock, constBlock, sliceBlock, bracedBlock } = require('../lib/source-slice');
const sourceDir = path.resolve(__dirname, '../../ruyi-workbench/app/src');
const source = fs.readFileSync(process.env.RUYI_PROXY_CACHE_SOURCE || path.join(sourceDir, '13-http-router.js'), 'utf8');
const chain = functionBlock(fs.readFileSync(path.join(sourceDir, '00-boot.js'), 'utf8'), 'runKeyedChain');
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-proxy-cache-unit-'));
after(() => { assert.equal(path.dirname(root), temp); assert.ok(path.basename(root).startsWith('ruyi-proxy-cache-unit-')); fs.rmSync(root, { recursive: true, force: true }); });
const plain = value => JSON.parse(JSON.stringify(value));
const privateError = error => String(error?.code || '').startsWith('work_data');
function fixture() {
  const dir = fs.mkdtempSync(path.join(root, 'cache-'));
  const state = { writes: 0, reads: 0, failWrite: false, ioError: false, proxy: [] };
  const disk = { ...fsp, readFile: async (...args) => { state.reads++; if (state.ioError) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fsp.readFile(...args); },
    stat: async (...args) => { if (state.ioError) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fsp.stat(...args); } };
  const fx = loadWorkDataChunks({ fsp: disk });
  const sandbox = { require, Buffer, process, console, path, crypto, fsp: disk, WorkDataStore: fx.store, paths: { data: dir },
    proxyModelsCacheMemo: null, proxyModelsCacheMemoState: null, proxyModelsCacheChains: new Map(),
    readConfig: async () => { return { workDataEncryptionV1: false }; },
    atomicWriteJson: async (...args) => { state.writes++; if (state.writeGate) await state.writeGate; if (state.failWrite) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return fx.atomicWriteJson(...args); },
    fetchProxyModels: async () => state.proxy, findChatProvider: () => ({ list: [], provider: null }), providerName: p => p.id };
  const constants = ['MODEL_PRESETS', 'MODEL_TIER_LABEL', 'MODEL_TIER_USE', 'CLAUDE_ALIAS_IDS'];
  const names = ['readProxyModelsCache', 'getProxyModelsCache', 'setProxyModelsCache', 'offlineModelList', 'modelCapabilityTier', 'buildModelHint', 'tierModelForNode', 'resolveNodeModel', 'discoverModels'];
  const code = chain + '\n' + sliceBlock(source, 'const PROXY_MODELS_CACHE_PATH', 'let proxyModelsCacheMemo') + '\n' + sliceBlock(source, 'const proxyModelsCacheStore', 'async function') + '\n' + constants.map(name => constBlock(source, name)).join('\n') + '\n' + names.map(name => functionBlock(source, name)).join('\n');
  vm.runInNewContext(code + '\nglobalThis.api={' + names.join(',') + '};', sandbox);
  return { state, api: sandbox.api, file: path.join(dir, 'proxy-models-cache.json'), sandbox,
    bytes: () => fs.readFileSync(path.join(dir, 'proxy-models-cache.json'), 'utf8'),
    raw: text => { fs.writeFileSync(path.join(dir, 'proxy-models-cache.json'), text); },
    // A copy that 3.1 sealed: it cannot be read, and that is an error, not an empty list.
    seal: () => { fs.writeFileSync(path.join(dir, 'proxy-models-cache.json'), maker.chunked('{}', { purpose: 'cache', scopeId: 'global', recordId: 'proxy-models-cache' })); } };
}

test('exact pretty bytes, normalization, at most 50, and no write when nothing changed', async () => {
  const f = fixture(); assert.deepEqual(plain(await f.api.getProxyModelsCache()), { at: '', models: [] }); assert.equal(fs.existsSync(f.file), false);
  await f.api.setProxyModelsCache([{ id: ' one ', label: 'One' }, { id: 'one', label: 'duplicate' }, ...Array.from({ length: 70 }, (_, i) => ({ id: 'm' + i }))]);
  const data = JSON.parse(f.bytes()); assert.equal(data.models.length, 50); assert.equal(data.models[0].id, 'one'); assert.equal(data.models[0].label, 'One');
  assert.equal(f.bytes(), JSON.stringify(data, null, 2));
  const before = f.bytes(), writes = f.state.writes; await f.api.setProxyModelsCache(data.models); assert.equal(f.bytes(), before); assert.equal(f.state.writes, writes);
});

test('plain memo invalidates on external replace/delete and ordinary I/O or invalid JSON stays a cache miss', async () => {
  const f = fixture(); f.raw(JSON.stringify({ at: 'legacy', models: [{ id: 7, label: 8 }, null, { id: '' }], legacyExtra: true }));
  assert.deepEqual(plain(await f.api.getProxyModelsCache()), { at: 'legacy', models: [{ id: '7', label: '8' }] });
  const reads = f.state.reads; await f.api.getProxyModelsCache(); assert.equal(f.state.reads, reads);
  f.raw(JSON.stringify({ at: 'changed', models: [{ id: 'second-model' }] })); assert.equal((await f.api.getProxyModelsCache()).models[0].id, 'second-model');
  f.raw('{'); assert.equal((await f.api.getProxyModelsCache()).models.length, 0);
  f.state.ioError = true; assert.equal((await f.api.getProxyModelsCache()).models.length, 0); f.state.ioError = false;
  fs.unlinkSync(f.file); assert.equal((await f.api.getProxyModelsCache()).models.length, 0);
});
test('failed atomic writes publish no new memo and preserve what is on the disk', async () => {
  {
    const f = fixture(); await f.api.setProxyModelsCache([{ id: 'old' }]); const before = f.bytes();
    f.state.failWrite = true; await f.api.setProxyModelsCache([{ id: 'uncommitted' }]);
    assert.equal(f.bytes(), before); assert.equal((await f.api.getProxyModelsCache()).models[0].id, 'old');
  }
});

test('concurrent refreshes serialize and a waiting read cannot see an uncommitted memo', async () => {
  const f = fixture(); await f.api.setProxyModelsCache([{ id: 'old' }]);
  let release; f.state.writeGate = new Promise(resolve => { release = resolve; });
  const first = f.api.setProxyModelsCache([{ id: 'first' }]);
  while (f.state.writes < 2) await new Promise(resolve => setTimeout(resolve, 1));
  let observed = false; const read = f.api.getProxyModelsCache().then(value => { observed = true; return value; });
  const second = f.api.setProxyModelsCache([{ id: 'second' }]); await new Promise(resolve => setImmediate(resolve)); assert.equal(observed, false);
  release(); await first; assert.equal((await read).models[0].id, 'first'); await second; assert.equal((await f.api.getProxyModelsCache()).models[0].id, 'second');
});

test('offline list/hint discovery await cache and pure tier/resolve preserve engine boundaries from supplied snapshot', async () => {
  const f = fixture(); await f.api.setProxyModelsCache([{ id: 'claude-cache-max', label: 'Private Max' }]);
  const config = { knownModels: ['qwen-flash', 'claude-cache-max'], extraModels: [], model: '', agentAutoModelTiering: true };
  const cache = await f.api.getProxyModelsCache();
  assert.equal(f.api.tierModelForNode('exec', 'openai', config, { models: [] }, cache), 'qwen-flash');
  assert.equal(f.api.resolveNodeModel('explicit', '', 'exec', 'openai', config, {}, cache), 'explicit');
  assert.equal(f.api.resolveNodeModel('', '', 'exec', 'openai', config, {}, cache), 'qwen-flash');
  assert.equal(f.api.resolveNodeModel('', '', 'exec', 'claude', config, {}, cache), '');
  const hint = await f.api.buildModelHint(config, { models: [] }); assert.ok(hint.includes('Claude 引擎节点')); assert.ok(hint.includes('claude-cache-max'));
  f.state.proxy = [{ id: 'fresh-proxy' }]; const discovered = await f.api.discoverModels(config); assert.equal(discovered.proxyCount, 1); assert.ok(discovered.models.some(model => model.id === 'fresh-proxy'));
});
test('proposal cache await precedes every mutation and closing/cap guards remain after the await', async () => {
  const f = fixture(); await f.api.setProxyModelsCache([{ id: 'cache-model' }]);
  const workflow = fs.readFileSync(path.join(path.dirname(process.env.RUYI_PROXY_CACHE_SOURCE || path.join(sourceDir, '13-http-router.js')), '09-workflow.js'), 'utf8');
  const block = bracedBlock(workflow, 'const proposeTaskImpl ='); assert.ok(block.includes('await getProxyModelsCache'));
  const run = { id: 'run', nodes: [], taskPool: [] }, runtime = { closing: false };
  let release, entered = false; const gate = new Promise(resolve => { release = resolve; });
  const sandbox = { config: { agentAutoModelTiering: true }, poolPolicy: 'auto-capped', runtime, run,
    getProxyModelsCache: async () => { entered = true; await gate; return f.api.getProxyModelsCache(); } };
  const propose = vm.runInNewContext(block + ';proposeTaskImpl;', sandbox);
  const pending = propose('parent', { task: 'new proposal' }); assert.equal(entered, true); assert.equal(run.taskPool.length, 0);
  runtime.closing = true; release(); const closed = await pending;
  assert.equal(closed.ok, false); assert.ok(closed.error.includes('收尾')); assert.equal(run.taskPool.length, 0); assert.equal(run.nodes.length, 0);
  runtime.closing = false; f.seal(); const denied = await propose('parent', { task: 'no-key proposal' });
  assert.equal(denied.ok, false); assert.match(denied.error, /^work_data_/); assert.equal(run.taskPool.length, 0);
});

test('approval cache await is followed by live/stop/item validation before synchronous materialization', async () => {
  const f = fixture(); await f.api.setProxyModelsCache([{ id: 'cache-model' }]);
  const route = fs.readFileSync(path.join(path.dirname(process.env.RUYI_PROXY_CACHE_SOURCE || path.join(sourceDir, '13-http-router.js')), '13d-core-domain-routes.js'), 'utf8');
  const decision = functionBlock(route, 'decideIntervention'), body = bracedBlock(decision, 'const execute = () =>');
  assert.ok(body.includes('await ProxyModelHooks.read')); const run = { nodes: [] }, live = { run, stopRequested: false }, item = { status: 'proposed' };
  let release, calls = 0; const gate = new Promise(resolve => { release = resolve; });
  const sandbox = { type: 'pool', action: 'approve', poolContext: { runId: 'run', live, item, config: { agentAutoModelTiering: true }, cwd: root, roleLibrary: new Map() },
    activeAgentRuns: new Map([['run', live]]), ProxyModelHooks: { read: async () => { await gate; return f.api.getProxyModelsCache(); } },
    materializePoolItem: () => { calls++; throw new Error('must not materialize'); } };
  const execute = vm.runInNewContext(body + ';execute;', sandbox), pending = execute();
  live.stopRequested = true; release(); const denied = await pending;
  assert.equal(denied.reason, 'run_state_changed'); assert.equal(calls, 0); assert.equal(item.status, 'proposed'); assert.equal(run.nodes.length, 0);
  live.stopRequested = false; f.seal(); await assert.rejects(execute(), privateError); assert.equal(calls, 0); assert.equal(item.status, 'proposed');
});

test('complete original approval preserves the cache await and the live guards; omitted-await and state-guard countercopies are detected', async () => {
  const route = fs.readFileSync(path.join(path.dirname(process.env.RUYI_PROXY_CACHE_SOURCE || path.join(sourceDir, '13-http-router.js')), '13d-core-domain-routes.js'), 'utf8');
  const decision = functionBlock(route, 'decideIntervention'), original = bracedBlock(decision, 'const execute = () =>');
  assert.ok(original.includes('await ProxyModelHooks.read'));
  for (const kind of ['positive','replace','closing','stop','abort','item','missing-key','no-await','no-state-guard']) {
    const f = fixture();await f.api.setProxyModelsCache([{ id: 'cache-model' }]);
    const run = { nodes: [] }, live = { run, stopRequested: false, ctrl: new AbortController() }, item = { status: 'proposed' };
    let release, entered = false, calls = 0;const reads = [];
    const gate = new Promise(resolve => { release = resolve; });
    const sandbox = { type: 'pool', action: 'approve', poolContext: { runId: 'run', live, item, config: { agentAutoModelTiering: true }, cwd: root, roleLibrary: new Map() },
      activeAgentRuns: new Map([['run', live]]),
      ProxyModelHooks: { read: () => { entered = true;const pending = gate.then(() => f.api.getProxyModelsCache());reads.push(pending);pending.catch(() => {});return pending; } },
      materializePoolItem: () => { calls++;return { ok: false, reason: 'bounded-materialize-observer' }; } };
    let body = original;
    if (kind === 'no-await') body = body.replace('await ProxyModelHooks.read()', 'ProxyModelHooks.read()');
    if (kind === 'no-state-guard') {
      const guard = "if (activeAgentRuns.get(runId) !== live || live.closing || live.stopRequested || (live.ctrl && live.ctrl.signal && live.ctrl.signal.aborted) || item.status !== 'proposed')";
      assert.equal(body.split(guard).length,2);body = body.replace(guard, 'if (false)');
    }
    const execute = vm.runInNewContext(body + ';execute;', sandbox), pending = execute();let outcome = 'pending';
    pending.then(() => { outcome = 'fulfilled'; }, () => { outcome = 'rejected'; });
    for (let turn = 0;turn < 8;turn++) await Promise.resolve();
    assert.equal(entered,true);
    if (kind === 'no-await') { assert.equal(calls,1);assert.equal(outcome,'fulfilled'); }
    else { assert.equal(calls,0);assert.equal(outcome,'pending'); }
    if (kind === 'replace') sandbox.activeAgentRuns.set('run',{run});
    if (kind === 'closing') live.closing = true;
    if (kind === 'stop' || kind === 'no-state-guard') live.stopRequested = true;
    if (kind === 'abort') live.ctrl.abort();
    if (kind === 'item') item.status = 'rejected';
    if (kind === 'missing-key') f.seal();
    release();
    if (kind === 'missing-key') await assert.rejects(pending, privateError);
    else {
      const result = await pending;
      if (['positive','no-await','no-state-guard'].includes(kind)) { assert.equal(result.reason,'bounded-materialize-observer');assert.equal(calls,1); }
      else { assert.equal(result.reason,'run_state_changed');assert.equal(calls,0); }
    }
    assert.equal(run.nodes.length,0);
    if (kind === 'missing-key') assert.equal(calls,0);
    const settled = await Promise.allSettled(reads);assert.ok(settled.every(row => row.status === (kind === 'missing-key' ? 'rejected' : 'fulfilled')));
  }
});
