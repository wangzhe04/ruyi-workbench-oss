'use strict';
// What must not get lost in a long talk: the message the model has not read yet, the only copy of a failure, the rules of the project;
// and what must not come along: a memory of the project this folder had before.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-continuity-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { loadServerInternals } = require('../lib/server-internals');
const load = (...names) => loadServerInternals(names, { withEval: true });
const user = content => ({ role: 'user', content });
const assistant = content => ({ role: 'assistant', content });
const provider = { id: 'test', model: 'm', contextWindow: 128000 };
const compaction = (history, config = {}) => ({
  history, scope: 'main', provider, model: 'm', config: { autoCompactMaxTokens: 20000, ...config },
  window: 128000, budget: 20000, sys: '', tools: [], onEvent() {},
});
const half = 'word '.repeat(12000), RULE = 'DO NOT PUBLISH';

test('a new message that is longer than the limit for compaction reaches the model as it was written', async () => {
  const s = load('runAutoCompaction', 'runForcedOverflowCompaction', 'estimateHistoryTokens', 'CompactionPlan');
  let summaries = 0;
  s.__eval('logEvent = () => {}');
  s.__eval('(f => { providerSummaryCall = f; })')(async () => { summaries++; return { ok: true, summary: 'old work' }; });
  const batch = [user('review this'), user(half + RULE + half)];
  assert.ok(s.estimateHistoryTokens(batch) > 20000 && s.estimateHistoryTokens(batch) < 128000, 'over the limit, inside the window');
  const long = await s.runAutoCompaction(compaction([user('old'), assistant(half + half + half), ...batch]));
  assert.equal(long.level, 2, 'what came before is summarised');
  assert.deepEqual(long.reseeded.slice(-2), batch);
  // The first message of a thread: nothing stands before it, so there is nothing to summarise and nothing to pay for.
  summaries = 0;
  const first = [user(half + RULE + half)], kept = await s.runAutoCompaction(compaction(first));
  assert.deepEqual([kept.level, summaries, first[0].content.includes(RULE)], [0, 0, true]);
});

test('an earlier message that was never answered does not cost the new one its place', () => {
  const s = load('CompactionPlan', 'estimateHistoryTokens');
  const plan = history => s.CompactionPlan.create({ ...compaction(history), pendingInput: true, trigger: 'auto', overheadTokens: 0 });
  const huge = user('word '.repeat(130000)), now = user(half + RULE + half);
  assert.ok(s.estimateHistoryTokens([huge]) > 128000);
  assert.deepEqual(plan([user('old'), assistant('ok'), huge, now]).kept, [now]);
  // What does not fit into the window at all is summarised in parts, as before; so is everything once the service has said that it is too long.
  assert.deepEqual(plan([user('old'), assistant('ok'), huge]).kept, []);
  assert.deepEqual(s.CompactionPlan.create({ ...compaction([user('old'), assistant('ok'), now]), pendingInput: true, trigger: 'forced_400' }).kept, []);
});
