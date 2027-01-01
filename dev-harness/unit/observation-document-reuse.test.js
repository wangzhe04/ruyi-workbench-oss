'use strict';

require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { releaseEnvironment } = require('../lib/release-checks');
const { windowsOnly } = require('../lib/windows-only');

function recallFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-observation-reuse-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = { configSchema: 9, runtimeObservationReducerV1: true, runtimeObservationRecallV1: true,
    semanticRetrievalV1: true, autoImportClaudeCodeMcp: false, permissionMode: 'bypass' };
  const data = path.join(root, 'data');
  fs.mkdirSync(data);
  const env = { ...releaseEnvironment(path.join(root, 'home'), data), RUYI_DISABLE_SEMANTIC: '1' };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    if (original === value) continue;
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));

  // Keep the production store, privacy gateway, observation owner, scorer and coarse policy.
  // The transport supplies deterministic vectors and a codec witness without starting a worker.
  const file = process.env.RUYI_TEST_SERVER_JS || path.resolve(__dirname, '../../ruyi-workbench/app/server.js');
  const code = fs.readFileSync(file, 'utf8');
  const binding = 'const SemanticRuntimeTransportProof=SemanticRuntimeCore.proof;';
  assert.equal(code.split(binding).length, 2);
  const m = new Module(file, module);
  m.filename = file;
  m.paths = Module._nodeModulePaths(path.dirname(file));
  const token = Object.freeze({});
  m.testCodec = {
    method: () => token, lifecycle: () => token, snapshot: () => token,
    isMethod: value => value === token, verify: reply => reply,
  };
  m._compile(code.replace(binding, 'const SemanticRuntimeTransportProof=module.testCodec;') + `
    module.exports = { createSession, saveSession, observationCommittedMessages, writeHistorySnapshot, rememberObservationSnapshot, searchObservationSnapshots,
      PrivacyGateway, contract: SemanticWindowPolicy.CONTRACT,
      setScorer: (runtime, observe) => {
        const scorer = SemanticRetrieval.create(runtime);
        observationSemanticRetrieval = { score: (...args) => observe(scorer, args) };
      } };`, file);
  const product = m.exports;
  const { modelId, modelFingerprint } = product.contract;
  const descriptor = { modelId, modelFingerprint, available: true, policyReady: true, retrievalThresholds: { search: .70 } };
  const documents = [];
  const hooks = { onPrepare: null, staleProof: null, latestProof: null };
  const runtime = {
    descriptor: () => descriptor,
    async prepare() { await hooks.onPrepare?.(); return descriptor; },
    async encode(texts, opts) {
      await opts.beforeEncode?.();
      if (opts.role === 'document') documents.push(...texts);
      const vectors = texts.map(() => [1, ...Array(767).fill(0)]);
      return { ok: true, modelFingerprint, vectors };
    },
  };
  product.setScorer(runtime, async (scorer, args) => {
    if (hooks.staleProof) return hooks.staleProof;
    hooks.latestProof = await scorer.score(...args);
    return hooks.latestProof;
  });
  async function create(messages) {
    const session = await product.createSession({ title: 'Synthetic cache test', cwd: root });
    session.turnSeq = 1;
    session.messages = messages.map((content, i) => ({ role: 'user', id: 'original' + i, turnSeq: 1, content }));
    await product.saveSession(session);
    return { session, sessionId: session.id, mainTurn: true };
  }
  const find = ctx => product.observationCommittedMessages(ctx.session, ctx, { query: 'find prior note', maxChars: 3000 });
  const page = (ctx, messageRef) => product.observationCommittedMessages(ctx.session, ctx, { messageRef });
  return { product, create, find, page, documents, hooks };
}

test('committed observation windows reuse embeddings across appends, with fresh score proofs and references', windowsOnly, async t => {
  const { product, create, find, page, documents, hooks } = recallFixture(t);
  const ctx = await create(['old value 7318', 'record of the blue stamp']);
  const baseline = await find(ctx);
  assert.equal(baseline.semantic.status, 'ready');
  assert.deepEqual(documents.splice(0), ctx.session.messages.map(m => m.content));
  const original = baseline.candidates.find(row => row.snippet.includes('7318'));
  assert.ok(original);

  // The commit changed even though the pool of eligible display messages did not.
  hooks.staleProof = hooks.latestProof;
  ctx.session.messages.push({ role: 'tool', content: 'unrelated tool receipt' });
  await product.saveSession(ctx.session);
  await assert.rejects(find(ctx), /score_source_changed|score_source_mismatch/);
  hooks.staleProof = null;
  assert.equal((await find(ctx)).coverage.complete, true);
  assert.deepEqual(documents.splice(0), [], 'unchanged eligible originals reuse vectors under the new proof');

  ctx.session.messages.push({ role: 'assistant', id: 'appended', turnSeq: 1, content: 'one new note' });
  await product.saveSession(ctx.session);
  assert.equal((await find(ctx)).coverage.complete, true);
  assert.deepEqual(documents.splice(0), ['one new note']);
  assert.equal((await page(ctx, original.messageRef)).text, 'old value 7318');

  ctx.session.messages[0].content = 'revised value 9652';
  await product.saveSession(ctx.session);
  const changed = await find(ctx);
  assert.equal(changed.coverage.complete, true);
  assert.deepEqual(documents.splice(0), ['revised value 9652']);
  assert.ok(changed.candidates.every(hit => !hit.snippet.includes('7318')));
  await assert.rejects(page(ctx, original.messageRef), /source_changed/);
});

test('cached observation vectors remain scoped to the session, current privacy projection and live authority', windowsOnly, async t => {
  const { product, create, find, page, documents, hooks } = recallFixture(t);
  const content = 'The prior ledger identifies SyntheticMarigold.';
  const first = await create([content]);
  const second = await create([content]);
  assert.equal((await find(first)).coverage.complete, true);
  assert.equal((await find(second)).coverage.complete, true);
  assert.deepEqual(documents.splice(0), [content, content], 'equal text in another session must be freshly encoded');

  const policy = { privacyModeV1: 'enhanced', privacyRulesV1: [], providers: [] };
  await product.PrivacyGateway.run(first.sessionId, policy, async () => {
    const before = await find(first);
    const ref = before.candidates[0].messageRef;
    documents.length = 0;
    product.PrivacyGateway.active().scope.protectValue('SyntheticMarigold', 'INTERNAL');
    const after = await find(first);
    assert.equal(after.coverage.complete, true);
    assert.equal(documents.length, 1);
    assert.ok(!documents[0].includes('SyntheticMarigold'));
    assert.equal(after.candidates[0].snippet, documents[0]);
    await assert.rejects(page(first, ref), /source_changed/);
    documents.length = 0;

    // Revocation/cancellation occurs inside prepare(), after the call has scanned the current originals.
    hooks.onPrepare = () => { first.mainTurn = false; };
    await assert.rejects(find(first), /scope_changed/);
    first.mainTurn = true;
    const controller = new AbortController();
    first.signal = controller.signal;
    hooks.onPrepare = () => controller.abort(Error('cancelled cached request'));
    await assert.rejects(find(first), /scope_changed|cancelled cached request/);
    assert.deepEqual(documents, []);
  });
});

// The search over the tool results of a compacted history names the list of snapshots it searched. That name was once taken
// from a list on the disk that is gone; with a scorer that answers, the search must still work.
test('the snapshots of a compacted history are found by meaning, and a list that changed meanwhile ends the search', windowsOnly, async t => {
  const { product, create, documents, hooks } = recallFixture(t);
  const ctx = await create(['question']), { session } = ctx, text = 'record of the blue stamp';
  const remember = async turn => {
    session.turnSeq = turn; await product.saveSession(session);
    const prefix = await product.writeHistorySnapshot(session.id, turn, session.providerHistory, true);
    await product.rememberObservationSnapshot(session, session.providerHistory, prefix);
  };
  session.providerHistory = [{ role: 'user', content: 'question' }, { role: 'tool', tool_call_id: 'call_1', content: text },   // what a memory tool gave back is not searched: the thread may have lost that memory since
    { role: 'assistant', content: null, tool_calls: [{ id: 'call_m', type: 'function', function: { name: 'workbench_memory_read', arguments: '{"id":"m"}' } }] }, { role: 'tool', tool_call_id: 'call_m', content: '{"ok":true,"memory":{"id":"m","body":"prior note of the blue stamp"}}' }];
  await remember(1); const search = () => product.searchObservationSnapshots(session, 'find prior note', ctx, 3000);
  const found = await search();
  assert.equal(found.semantic.status, 'ready'); assert.deepEqual(documents, [text]);
  assert.equal(found.candidates.length, 1); assert.ok(JSON.stringify(found.candidates[0]).includes(text));

  session.providerHistory = [...session.providerHistory, { role: 'tool', tool_call_id: 'call_2', content: 'another record' }];
  await product.saveSession(session); hooks.onPrepare = async () => { hooks.onPrepare = null; await remember(2); };
  await assert.rejects(search(), /observation_recall\.(?:scope|source)_changed/);
});
