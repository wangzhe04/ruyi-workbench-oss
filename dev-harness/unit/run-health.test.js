'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const load = () => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/run-health.js')).href);

test('run faults coexist without changing business status; released resources clear symmetrically', async () => {
  const { runFaults } = await load();
  const run = { status: 'running', live: true, persistenceDegraded: true, nodes: [{ id: 'idle', idleAborted: true }, { id: 'wait', status: 'waiting_resource', resourceBlockers: [{ group: 'cpu' }] }] };
  const before = JSON.stringify(run);
  assert.deepEqual(runFaults(run), [{ kind: 'persistence' }, { kind: 'idle', nodeId: 'idle' }, { kind: 'resource', count: 1, nodeId: 'wait' }]);
  assert.equal(JSON.stringify(run), before);
  run.persistenceDegraded = false; run.nodes[0].idleAborted = false; run.nodes[1].resourceBlockers = [];
  assert.deepEqual(runFaults(run), []);
  run.nodes[1].resourceBlockers = [{ group: 'cpu' }]; run.live = false;
  assert.deepEqual(runFaults(run), [], 'historical resource waits do not claim a live blocker');
});

test('successful read timestamps do not churn DOM signatures; failure and recovery do', async () => {
  const { readQualitySignature, hasReadFailure } = await load();
  const quality = { state: 'ok', lastSuccessAt: 1, perRun: { run: { state: 'ok', lastSuccessAt: 1 } } };
  const original = readQualitySignature(quality);
  quality.lastSuccessAt = 2; quality.perRun.run.lastSuccessAt = 2;
  assert.equal(readQualitySignature(quality), original);
  quality.perRun.run.state = 'stale';
  assert.equal(hasReadFailure(quality), true);
  assert.notEqual(readQualitySignature(quality), original);
  quality.perRun.run.state = 'ok';
  assert.equal(hasReadFailure(quality), false);
  assert.equal(readQualitySignature(quality), original);
});

test('snapshot validation permits historical absence of live but rejects missing business/node identity and mistyped flags', async () => {
  const { validRunSnapshot, validRunList, validRunEvents } = await load();
  const historical = { id: 'r', status: 'interrupted', nodes: [{ id: 'n', status: 'failed' }] };
  assert.equal(validRunSnapshot(historical), true);
  for (const row of [{ id: 'r', nodes: [] }, { ...historical, nodes: [null] }, { ...historical, nodes: [{ id: '', status: 'failed' }] }, { ...historical, live: 'true' }]) assert.equal(validRunSnapshot(row), false);
  for (const field of [{ live: 'true' }, { paused: 1 }, { persistenceDegraded: 'false' }, { eventSeq: -1 }]) assert.equal(validRunList({ ok: true, runs: [{ id: 'r', status: 'running', eventSeq: 1, live: true, ...field }] }, false), false);
  assert.equal(validRunEvents({ ok: true, events: [null] }), false);
  assert.equal(validRunEvents({ ok: false, events: [{ seq: 2, type: 'node_start', nodeId: 'n' }] }), false);
});

test('helperFolder: where a helper worked, what is in the project, and only the buttons that still do something', async () => {
  const { helperFolder, mergeChoice } = await load();
  const locales = ['zh-CN', 'en-US'].map(name => JSON.parse(require('node:fs').readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/locales/' + name + '.json'), 'utf8')));
  const view = (isolation, status = 'succeeded', live) => {
    const out = helperFolder({ id: 'n', status, isolation: { mode: 'worktree', v: 2, auto: true, path: 'C:/x', ...isolation } }, live);
    for (const key of [out.why, ...out.lines.map(line => line.key), ...out.files.map(file => file.why)].filter(Boolean)) for (const locale of locales) assert.ok(locale[key], key);
    return [out.lines.map(line => line.key.split('.').pop() + (line.params?.count ?? '')).join(' '), out.actions.join(' '), out.files.map(file => file.text).join(' ')];
  };
  assert.equal(helperFolder({ status: 'succeeded' }), null);
  assert.deepEqual(view({ status: 'running' }, 'running', true), ['running0', '', '']);
  assert.deepEqual(view({ status: 'running', auto: false }, 'running', true), ['runningAsk0', '', '']);
  assert.deepEqual(view({ status: 'merged', path: '', mergedCount: 2, mergedOver: true }), ['merged2 mergedOver', '', '']);
  assert.deepEqual(view({ status: 'clean', path: '', installed: true }), ['clean0 installed', '', '']);
  assert.deepEqual(view({ status: 'partial', mergedCount: 1, notMerged: [{ path: 'a.db', reason: 'both_changed' }] }), ['partial1', 'apply open discard', 'a.db']);
  assert.deepEqual(view({ status: 'partial', mergedCount: 1, notMerged: [{ path: 'hook', reason: 'protected' }] }), ['partial1', 'open discard', 'hook'], 'merging again would not help');
  assert.deepEqual(view({ status: 'conflict', conflicts: ['a', 'b'], mergedCount: 3 }), ['conflict0 mergedBefore3', 'apply open discard', 'a b']);
  assert.deepEqual(view({ status: 'blocked', blocked: { path: 'r.txt', reason: 'read_only' } }), ['blocked0', 'apply open discard', 'r.txt']);
  assert.deepEqual(view({ status: 'blocked', blocked: { path: '', reason: 'mid_merge' } }), ['blockedNow0', 'apply open discard', '']);
  assert.deepEqual(view({ status: 'blocked', blocked: { path: 'r.txt', reason: 'write_failed' }, notMerged: [{ path: 'h.txt', reason: 'half_written' }] })[2], 'r.txt h.txt');
  assert.deepEqual(view({ status: 'partial', notMerged: [{ path: 'big', reason: 'no_undo' }] })[1], 'apply open discard');
  assert.deepEqual(view({ status: 'failed', changed: 1, changeSummary: ['M a'] }, 'failed'), ['failed1', 'apply open discard', 'M a']);
  assert.deepEqual(view({ status: 'running' }, 'interrupted'), ['interrupted0', 'apply open discard', '']);
  assert.deepEqual(view({ status: 'ready', auto: false, changed: 1, changeSummary: ['M a'] }), ['ready1', 'apply open discard', 'M a']);
  assert.deepEqual(view({ status: 'discarded', path: '' }), ['discarded0', '', '']);
  // Two kinds are merged only after the user has seen their names and said yes: listed in every state, asked for before the merge.
  const mine = { path: 'notes.md', reason: 'user_work' }, db = { path: 'dev.db', reason: 'database' }, asks = (isolation, status = 'succeeded') => { const out = helperFolder({ id: 'n', status, isolation: { mode: 'worktree', v: 2, auto: true, path: 'C:/x', ...isolation } }); return [out.files.map(file => file.text + (file.why ? ':' + file.why.split('.').pop() : '')).join(' '), out.asks.map(ask => ask.path).join(' '), out.rest]; };
  assert.deepEqual(asks({ status: 'blocked', blocked: { path: 'table.csv', reason: 'in_use' }, withheld: [mine, db] }), ['table.csv:in_use notes.md:user_work dev.db:database', 'notes.md dev.db', true]);
  assert.deepEqual(asks({ status: 'ready', auto: false, changeSummary: ['M notes.md', 'A x.js'], withheld: [mine] }), ['M notes.md:user_work A x.js', 'notes.md', true]);
  assert.deepEqual(asks({ status: 'conflict', conflicts: ['a'], withheld: [mine] }), ['a notes.md:user_work', 'notes.md', true]);
  assert.deepEqual(asks({ status: 'failed', changeSummary: ['D notes.md'], withheld: [mine] }, 'failed'), ['D notes.md:user_work', 'notes.md', true]);
  assert.deepEqual(asks({ status: 'partial', notMerged: [mine] }), ['notes.md:user_work', 'notes.md', false], 'without a yes there is nothing to do');
  assert.deepEqual(asks({ status: 'partial', notMerged: [mine, { path: 'big', reason: 'no_undo' }] }).slice(1), ['notes.md big', false]);
  assert.deepEqual(asks({ status: 'partial', notMerged: [mine, { path: 'x', reason: 'both_changed' }] }).slice(1), ['notes.md', true]);
  assert.deepEqual(asks({ status: 'merged', path: '', withheld: [mine] }).slice(1), ['', true]);
  assert.deepEqual(view({ status: 'partial', stashLeft: 1, notMerged: [mine] })[0], 'partial0 stashLeft1');
  assert.deepEqual(view({ status: 'merged', path: '', mergedCount: 2, overWork: ['a', 'b'] })[0], 'merged2 overWork2');
  // What the button sends: names only what was shown and agreed to; without a yes the rest, or nothing at all.
  const press = async (isolation, said) => { const asked = [], out = await mergeChoice(helperFolder({ id: 'n', status: 'succeeded', isolation: { mode: 'worktree', v: 2, auto: true, path: 'C:/x', ...isolation } }), async (list, rest) => { asked.push(rest ? 'rest' : 'only', ...list.map(item => item.path)); return said; }); return [out, asked.join(' ')]; };
  assert.deepEqual(await press({ status: 'blocked', blocked: { path: 'b', reason: 'in_use' }, withheld: [mine, db] }, 'all'), [{ include: ['notes.md', 'dev.db'] }, 'rest notes.md dev.db']);
  assert.deepEqual(await press({ status: 'ready', withheld: [mine] }, 'rest'), [{}, 'rest notes.md']);
  assert.deepEqual(await press({ status: 'ready', withheld: [mine] }, ''), [null, 'rest notes.md'], 'cancel, Esc and a click outside do nothing at all');
  assert.deepEqual(await press({ status: 'partial', notMerged: [mine] }, 'rest'), [null, 'only notes.md']);
  assert.deepEqual(await press({ status: 'conflict', conflicts: ['a'] }, 'all'), [{}, '']);
  const many = await press({ status: 'ready', withheld: Array.from({ length: 30 }, (_, i) => ({ path: 'f' + i, reason: 'user_work' })) }, 'all'); assert.equal(many[0].include.length, 20); assert.equal(many[1].split(' ').length, 21, 'every file it takes was named');
  // What the card says about undo, the way out of a conflict, and how long the folder stays.
  assert.deepEqual(view({ status: 'conflict', conflicts: ['a'], marked: ['a'] })[0], 'conflictMarked0');
  assert.deepEqual(view({ status: 'partial', overWork: ['a', 'big'], noUndo: ['big'], checkpointWarn: 'x', notMerged: [mine] })[0], 'partial0 overWork1 noUndo1');
  assert.deepEqual(view({ status: 'partial', overWork: ['a'], checkpointWarn: 'x', repos: ['tool'], mergedCount: 1, branch: 'a', branchNow: 'b', keptUntil: '2026-12-30T10:00:00.000Z', notMerged: [mine] })[0], 'partial1 overWorkOnly1 undoUnsure repos1 branchNow keptUntil');
  assert.deepEqual(view({ status: 'partial', notMerged: [{ path: 'a', reason: 'two_versions' }] })[1], 'open discard', 'merging again would not help');
  assert.deepEqual(view({ status: 'partial', notMerged: [{ path: 'cfg', reason: 'together' }] })[1], 'apply open discard');
  assert.deepEqual(view({ status: 'merged', path: '', mergedCount: 1, keptUntil: '2026-12-30T10:00:00.000Z' })[0], 'merged1');
  // A run of an earlier version: a commit that waits for the user.
  assert.deepEqual(view({ v: undefined, status: 'ready', commit: 'abc', changeSummary: ['M a'] }), ['ready1', 'apply', 'M a']);
  assert.deepEqual(view({ v: undefined, status: 'ready', commit: 'abc', changeSummary: ['M a'] }, 'succeeded', true), ['ready1', '', 'M a']);
  assert.deepEqual(view({ v: undefined, status: 'applied', path: '' }), ['applied0', '', '']);
  for (const [reason, why] of [['no_repository', 'noRepository'], ['editor_project', 'editor'], ['outside', 'tiedToPlace'], ['long_paths', 'tiedToPlace'], ['something new', 'other']]) {
    const key = helperFolder({ status: 'running', sharedReason: reason }).why;
    assert.equal(key, 'workflow.isolation.why.' + why); for (const locale of locales) assert.ok(locale[key], key);
  }
});
