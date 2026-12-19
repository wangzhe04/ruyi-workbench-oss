'use strict';
require('./lib/self-isolate-home.js');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const runs = fs.readFileSync(path.join(root, 'ruyi-workbench', 'app', 'src', '08-agent-runs.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, 'ruyi-workbench', 'app', 'src', '09-workflow.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'ruyi-workbench', 'app', 'public', 'js', 'interaction-prompts.js'), 'utf8');

function ok(value, message) {
  if (!value) throw new Error(message);
  console.log('PASS', message);
}

ok(runs.includes("'deterministic_gap'"), 'M2 gaps are indexed as deterministic evidence');
ok(runs.includes("check: 'coverage_unhandled'"), 'coverage unhandled items use a typed check');
ok(runs.includes("check: 'propagate_unpropagated'"), 'propagate unpropagated items use a typed check');
ok(runs.includes("valueDigest: `sha256:${valueDigest}`"), 'raw gap values are replaced by digests');
ok(runs.includes("['tool_result', 'deterministic_gap']"), 'evidence catalog accepts deterministic gap events');
ok(!runs.includes('rawValue:'), 'evidence graph does not persist raw deterministic gap values');

const { createToolIterationTracker, resolveSubAgentIterationBudget: child, resolveToolIterationBudget: parent } =
  require('./lib/server-internals').loadServerInternals(['createToolIterationTracker', 'resolveSubAgentIterationBudget', 'resolveToolIterationBudget']);
assert.equal(child().initial, 100);
assert.equal(child(undefined, { builtin: true, budgets: { openai: 150 } }).initial, 150);
assert.equal(child(undefined, null, 'audit').initial, 200);
assert.equal(child(undefined, null, 'small', { openaiMaxToolIterations: 3 }).initial, 3);
assert.equal(child(undefined, { budgets: { openai: 22 } }, 'audit').hardLimit, 22);
for (const n of [3, 6, 100, 300, 350, 1000, 1500]) {
  const fixed = child(n, null, 'audit');
  assert.equal(fixed.initial, Math.min(1000, n));
  assert.equal(fixed.hardLimit, fixed.initial);
}
ok(workflow.includes('Math.min(1000, Math.max(1, Number(raw.maxIters'), 'workflow preserves requested limits up to 1000');
for (const policy of [parent(100, 'small'), child(), child(undefined, null, 'audit')]) {
  const tracker = createToolIterationTracker(policy);
  for (let limit = policy.initial; limit <= 1000; limit += 50) {
    for (let i = 3; i; i--) tracker.record({ name: 'file_write', rawArgs: String(limit - i) }, { ok: true }, limit - i);
    assert.equal(tracker.extend(limit - 1), false);
    assert.equal(tracker.extend(limit), true);
    assert.equal(tracker.limit, limit + 50);
  }
  assert.equal(tracker.extend(1050), false);
}
for (const [name, result, identical, age, expected] of [
  ['file_read', {}, false, 1, false], ['ruyi__tool_search', {}, false, 1, false],
  ['file_write', { ok: false }, false, 1, false], ['file_write', { error: 'blocked' }, false, 1, false],
  ['file_write', {}, true, 1, false], ['file_write', {}, false, 9, false], ['file_write', {}, false, 8, true],
]) {
  const tracker = createToolIterationTracker(child());
  for (let i = 0; i < 3; i++) tracker.record({ name, rawArgs: identical ? 'same' : String(i) }, result, 98 - age + i);
  assert.equal(tracker.extend(100), expected);
}
console.log('PASS parent and child extend past 1000 only with fresh, distinct progress');

ok(ui.includes("syncAgentRunsPolling().then"), 'spawn workflow event refreshes persisted runs');
ok(ui.includes("wbSelectRun(String(evt.runId))"), 'spawn workflow event focuses child DAG after refresh');
console.log('C2 + SPAWN/BUDGET STATIC E2E: ALL PASS');
