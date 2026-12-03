'use strict';
// Run one frozen library/arm per bundled Node process. The chat endpoint is loopback.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const [repoArg, packageArg, inputArg, outputArg, libraryId, arm, expectedServerSha] = process.argv.slice(2);
assert.match(expectedServerSha || '', /^[0-9a-f]{64}$/);
assert.ok(['off', 'default'].includes(arm));
const [, size, ruleDensity] = /^(\d+)-(dense|sparse)$/.exec(libraryId) || [];
assert.ok(size);
const bankSize = Number(size);
const repo = fs.realpathSync(repoArg);
const pkg = fs.realpathSync(packageArg);
const cell = path.join(path.resolve(outputArg), libraryId, arm);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const fileSha = name => sha(fs.readFileSync(name));
const inputs = JSON.parse(fs.readFileSync(inputArg, 'utf8').replace(/^\uFEFF/, ''));
const members = inputs.libraries[libraryId];
assert.equal(members.length, bankSize);
const safeID = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const memory = new Map(members.map(m => [m.id, m]));
assert.equal(memory.size, bankSize);
for (const m of members) {
  assert.ok(safeID(m.id) && ['global', 'project'].includes(m.scope));
  for (const value of [m.name, m.description, m.type]) assert.ok(typeof value === 'string' && value && !/[\r\n]/.test(value));
}
const questions = inputs.questions.map(({ id, text }) => ({ id, text, order: sha('sr5-wire-order-v1|' + id) }));
assert.ok(questions.length && questions.every(q => safeID(q.id) && typeof q.text === 'string' && q.text));
assert.equal(new Set(questions.map(q => q.id)).size, questions.length);
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
questions.sort((a, b) => cmp(a.order, b.order) || cmp(a.id, b.id));
const nodeFile = path.join(pkg, 'runtime/node/node.exe');
const server = path.join(pkg, 'app/server.js');
const code = fs.readFileSync(server);
const modelLock = path.join(pkg, 'resources/gemma2/portable-lock.json');
const helper = name => path.join(repo, 'dev-harness/lib', name + '.js');
const release = helper('release-checks'), fake = helper('fake-openai-provider');
assert.equal(fs.realpathSync(process.execPath).toLowerCase(), fs.realpathSync(nodeFile).toLowerCase());
const binding = {
  schema: 1, libraryId, bankSize, ruleDensity, arm,
  inputSha256: fileSha(inputArg), runnerSha256: fileSha(__filename), nodeSha256: fileSha(nodeFile),
  serverSha256: sha(code), modelLockSha256: fileSha(modelLock),
  releaseEnvironmentSha256: fileSha(release), providerHelperSha256: fileSha(fake),
  questionOrderSha256: sha(questions.map(q => q.id).join('\n')), questionCount: questions.length
};
assert.equal(binding.serverSha256, expectedServerSha);
assert.equal(binding.nodeSha256, '63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088');
assert.equal(binding.modelLockSha256, '55e9ce2831808533f0c558001763334e4dfb7f72e56b42ac57bac73e5ce18002');
fs.mkdirSync(cell, { recursive: true });
const meta = path.join(cell, 'binding.json');
const journal = path.join(cell, 'raw.jsonl');
const wireJournal = path.join(cell, 'wire.jsonl');
const markers = path.join(cell, 'claimed');
fs.mkdirSync(markers, { recursive: true });
const record = (filename, data, flags) => fs.writeFileSync(filename, JSON.stringify(data) + '\n', {flag: flags, flush: true});
const append = data => record(journal, {at: new Date().toISOString(), ...data}, 'a');
const claimFile = id => path.join(markers, id + '.json');
if (fs.existsSync(meta)) assert.deepEqual(JSON.parse(fs.readFileSync(meta, 'utf8')), binding);
else record(meta, binding, 'wx');

// Each observer only reads native return values. Assert uniqueness in the pinned package before compiling in memory.
function withObservers(source) {
  const afterBaseline = 'const baseline = host.fallback(registry, query, limit, config);';
  const beforeReturn = "return { ...merged, semantic:{status:'reranked',mode:additionsOn?'hybrid-header-search':'rerank-only',automaticCandidates:additionsOn,";
  const afterRecall = 'semanticStatus = recalled.semantic;';
  const hooks = [
    [afterBaseline, afterBaseline + '\n      module.sr5Trace?.baseline(baseline, host.key);'],
    [beforeReturn, 'module.sr5Trace?.merge(addition, merged);\n            ' + beforeReturn],
    [afterRecall, afterRecall + '\n    module.sr5Trace?.recall(recalled, memoryRetrievalKey);']
  ];
  for (const [anchor, replacement] of hooks) {
    assert.equal(source.split(anchor).length, 2, 'unexpected package anchor ' + anchor);
    source = source.replace(anchor, () => replacement);
  }
  return source + '\nmodule.exports.sr5Reader = { readConfig, memoryGlobalDir, memoryProjectDir, SemanticRuntimeHooks, pending:()=>memoryHeaderPrewarm.pending(), get preflight(){return resolveMemoryPreflight;}, set preflight(fn){resolveMemoryPreflight=fn;} };';
}
function ids(rows) { return rows.map(e => e.id); }
function fillIds(recall, key) { return ids(recall.entries.filter(e => recall.fillKeys.has(key(e)))); }
function messageText(c) {
  if (typeof c === 'string') return c;
  return (Array.isArray(c) ? c : []).map(part => typeof part === 'string' ? part : part?.text || '').join('\n');
}
function readWire(request) {
  const messages = request.messages.map(m => ({role: m.role, text: messageText(m.content)}));
  const wireLines = [], wireSections = [];
  for (const {role, text} of messages) {
    // Only the package's related-memory envelope carries this OpenAI route's [id](scope) rows.
    for (const match of text.matchAll(/(?:^|\n)<workbench-memory>\r?\n([\s\S]*?)\r?\n<\/workbench-memory>/g)) {
      wireSections.push({role, text: match[1]});
      for (const line of match[1].split(/\r?\n/)) {
        const link = /^- .*? \[([A-Za-z0-9_-]+)\]\((global|project)\):/.exec(line);
        if (!link) continue;
        const [, id, scope] = link;
        wireLines.push({id, scope, role, text: line});
      }
    }
  }
  const wireIds = wireLines.map(line => line.id);
  // Check independently for every known formatted link, including any accidentally missed envelope.
  const anywhere = members.filter(m => messages.some(message => message.text.includes('[' + m.id + '](' + m.scope + '):'))).map(m => m.id);
  return {wireIds, wireLines, wireSections, knownLinksAnywhere: anywhere, requestSha256: sha(request.raw), requestBytes: Buffer.byteLength(request.raw)};
}
function validateWire(wire) {
  for (const line of wire.wireLines) assert.equal(memory.get(line.id)?.scope, line.scope, 'unknown memory emitted');
  assert.deepEqual([...new Set(wire.wireIds)].sort(), [...wire.knownLinksAnywhere].sort(), 'wire envelope missed a known memory');
  assert.equal(new Set(wire.wireIds).size, wire.wireIds.length, 'duplicate memory line');
}
function runConfig(cwd, url) {
  const config = {configSchema: 9, semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true,
    activeProvider: 'wire', providers:[{id:'wire', type:'openai-compat', apiStyle:'chat', model:'fixture', baseUrl:url+'/v1', apiKey:'', contextWindow:128000}],
    permissionMode:'bypass', defaultWorkspace:cwd, workspaces:[{path:cwd,read:true,write:true}],
    includeWorkbenchMcp:false, autoImportClaudeCodeMcp:false, allowDesktopTools:false, desktopMcp:{enabled:false,autodetect:false},
    stewardGlobalMaxTurnsPerHour:200, memoryAutoProposeEnabled:false, stewardThreadBriefV1:false, schedulerEnabledV1:false, contextAutoCompactEnabled:false, privacyModeV1:'off'};
  if (arm === 'off') config.memoryAutoSemanticAdditionsV1 = false;
  return config;
}
function seedLibrary(api, cwd) {
  const roots = {global: api.memoryGlobalDir(), project: api.memoryProjectDir(cwd)};
  for (const p of Object.values(roots)) fs.mkdirSync(p, {recursive: true});
  for (const [index, m] of members.entries()) {
    const stamp = new Date(Date.UTC(2026, 9, 1) + 60000 * index).toISOString();
    const md = ['---','name: '+m.name,'description: '+m.description,'type: '+m.type,'createdAt: '+stamp,'---',m.description].join('\n');
    const target = path.join(roots[m.scope], m.id + '.md');
    if (fs.existsSync(target)) assert.equal(fs.readFileSync(target, 'utf8'), md);
    else fs.writeFileSync(target, md, {flag:'wx'});
  }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let provider, runtime, lockOwned = false;
const lock = path.join(cell, 'worker.lock');
function getLock() {
  if (fs.existsSync(lock)) {
    const {pid} = JSON.parse(fs.readFileSync(lock, 'utf8'));
    let alive = true;
    try { process.kill(pid, 0); } catch (e) { if (e.code !== 'ESRCH') throw e; alive = false; }
    assert.equal(alive, false, 'cell already has a live worker');
    fs.unlinkSync(lock);
  }
  record(lock, {pid: process.pid}, 'wx');
  lockOwned = true;
}
async function main() {
  getLock();
  const todo = questions.filter(q => !fs.existsSync(claimFile(q.id)));
  if (!todo.length) { console.log('No unclaimed cases'); return; }
  const state = path.join(cell, 'runtime-location.json');
  if (!fs.existsSync(state)) record(state, {dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sr5-wire-cell-'))}, 'wx');
  const dir = JSON.parse(fs.readFileSync(state, 'utf8')).dir;
  assert.ok(fs.existsSync(dir), 'the existing isolated home is missing');
  const data = path.join(dir, 'data'), cwd = path.join(dir, 'project');
  fs.mkdirSync(data, {recursive:true}); fs.mkdirSync(cwd, {recursive:true});
  const {releaseEnvironment} = require(release);
  const isolated = releaseEnvironment(path.join(dir,'home'), data);
  for (const key of Object.keys(process.env)) if (!Object.hasOwn(isolated,key)) delete process.env[key];
  Object.assign(process.env, isolated);
  for (const key of ['RUYI_DISABLE_SEMANTIC','RUYI_SEMANTIC_GEMMA2_ROOT','RUYI_SEMANTIC_GEMMA2_LOCK_SHA256']) delete process.env[key];
  const {startFakeProvider, textFrames} = require(fake);
  let observation;
  provider = await startFakeProvider({handler(request) {
    const at = performance.now();
    if (observation && request.stream && request.messages.some(m => m.role === 'user' && messageText(m.content).includes(observation.q.text))) {
      const wire = readWire(request);
      const requestOrdinal = observation.requests.length + 1;
      // Commit the actual receipt before replying. A failed or interrupted send still leaves provider evidence.
      record(wireJournal, {event:'wire', at:new Date().toISOString(), ...observation.base, sessionId:observation.sessionId,
        questionOrdinal:observation.questionOrdinal, requestOrdinal, querySha256:sha(observation.q.text), ...wire}, 'a');
      observation.requests.push({wire, at});
    }
    return textFrames('OK');
  }});
  const config = runConfig(cwd, provider.url);
  fs.writeFileSync(path.join(data,'config.json'), JSON.stringify(config));
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(withObservers(code.toString('utf8')), server);
  const app = mod.exports, api = app.sr5Reader;
  const materialized = await api.readConfig();
  assert.equal(materialized.memoryAutoSemanticAdditionsV1, arm === 'default');
  seedLibrary(api, cwd);
  runtime = api.SemanticRuntimeHooks;
  const until = Date.now() + 90000;
  while (!runtime.descriptor().available && Date.now() < until) {
    await runtime.prepare({budgetMs: 2000, deadline: until}); await sleep(100);
  }
  assert.equal(runtime.descriptor().available, true);
  const warmStart = performance.now();
  const prime = await app.createSession({title:'Synthetic neutral prewarm', cwd});
  prime.turnSeq = 1;
  const warmup = await api.preflight(prime, cwd, 'Synthetic SR5 header cache preparation, opaque control 76f4a.', null, materialized);
  while (api.pending() && performance.now() - warmStart < 300000) await sleep(100);
  assert.ok(!api.pending(), 'prewarm did not settle');
  append({event: 'ready', pid: process.pid, prewarmMs: performance.now()-warmStart,
    neutralFirstStatus: warmup.status.semantic?.status, modelFingerprint:runtime.descriptor().modelFingerprint,
    storedAdditionSwitch:Object.hasOwn(config,'memoryAutoSemanticAdditionsV1') ? config.memoryAutoSemanticAdditionsV1 : null,
    materializedAdditionSwitch:materialized.memoryAutoSemanticAdditionsV1});
  mod.sr5Trace = {
    baseline(value,key) { if (observation) observation.baselines.push({ids:ids(value.entries), fills:fillIds(value,key)}); },
    merge(addition, value) {
      if (observation) observation.merges.push({candidateId:addition?.id ?? null, count:value.semanticOnlyMatches,
        retainedId: addition && value.entries.includes(addition) ? addition.id : null});
    },
    recall(value,key) { if (observation) observation.recalls.push({fills:fillIds(value,key)}); }
  };
  const original = api.preflight;
  let depth = 0;
  api.preflight = async function(...args) {
    const outer = depth++ === 0;
    const t = performance.now();
    try {
      const result = await original(...args);
      const ms = performance.now() - t;
      if (outer && observation) observation.preflights.push({ms, result});
      return result;
    } finally { depth--; }
  };
  for (const q of todo) {
    const base = {questionId:q.id, bankSize, ruleDensity, libraryId, arm};
    const session = await app.createSession({title:'Synthetic wire case '+q.id,cwd,engineRoute:{engine:'openai',providerId:'wire'}});
    record(claimFile(q.id),{...base, sessionId:session.id},'wx');
    append({...base,event:'started',sessionId:session.id,querySha256:sha(q.text)});
    observation = {base, q, sessionId:session.id, questionOrdinal:questions.indexOf(q)+1, baselines:[], recalls:[], merges:[], preflights:[], requests:[]};
    try {
      const started = performance.now();
      const turn = await app.runSessionTurn({sessionId:session.id,message:q.text,cwd,source:'http',onEvent(){}});
      const sendToReturnMs = performance.now() - started;
      assert.equal(turn.ok, true, String(turn.error || 'turn failed'));
      assert.equal(observation.requests.length, 1, 'expected one main stream');
      const {wire, at} = observation.requests[0];
      validateWire(wire);
      assert.equal(observation.preflights.length, 1);
      const {ms:latencyMs, result} = observation.preflights[0];
      const s = result.status.semantic || {};
      assert.equal(result.status.candidateCount, bankSize, 'fixture registry count');
      assert.equal(result.coreEntries.length, 0, 'unexpected core memory outside related-memory protocol');
      const baseline = observation.baselines.at(-1), recall = observation.recalls.at(-1);
      assert.ok(baseline && recall, 'missing baseline or recall attribution');
      const merge = s.status === 'reranked' ? observation.merges.at(-1) : null;
      if (s.status === 'reranked') assert.ok(merge, 'missing final merge observation');
      const retained = merge?.retainedId ? [merge.retainedId] : [];
      assert.equal(retained.length, s.semanticOnlyMatches ?? 0, 'product semantic addition count disagrees with observer');
      assert.ok(retained.every(id => !baseline.ids.includes(id)), 'semantic additions must be outside that turn baseline');
      const preflightIds = ids(result.entries);
      const semanticIds = retained.filter(id => preflightIds.includes(id) && wire.wireIds.includes(id));
      assert.ok(wire.wireIds.every(id => preflightIds.includes(id)), 'unattributed provider memory');
      if (arm === 'off') assert.equal(semanticIds.length, 0);
      const status = s.status ?? null;
      append({...base,event:'result',sessionId:session.id,warm:true,latencyMs,sendToProviderMs:at-started,sendToReturnMs,
        status,fallback:status !== 'reranked',fallbackReason:s.fallback?.reason ?? null,additionStatus:s.semanticAddition?.status ?? null,
        semanticMode:s.mode ?? null,semanticOnlyMatches:s.semanticOnlyMatches ?? 0,coverage:s.coverage ?? null,
        baselineIds:baseline.ids,baselineFillIds:baseline.fills,fillIds:recall.fills.filter(id => wire.wireIds.includes(id)),
        candidateId:merge?.candidateId ?? null,retainedSemanticIds:retained,semanticIds,preflightIds,coreIds:ids(result.coreEntries),...wire});
    } catch (error) {
      append({...base,event:'error',sessionId:session.id,error:String(error.stack || error)});
      throw error;
    } finally { observation = null; provider.requests.length = 0; }
  }
  console.log(libraryId + ' ' + arm + ' finished ' + todo.length + ' new cases');
}
main().catch(err => {console.error(err); process.exitCode = 1;}).finally(async () => {
  try { if (runtime) await runtime.shutdown(); } finally {
    if (provider) await provider.close();
    if (lockOwned) fs.unlinkSync(lock);
  }
});
