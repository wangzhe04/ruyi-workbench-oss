'use strict';
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { resultFingerprint, normalizeSteerText, turnSettlers, overlayMissionCard,
  stewardThreadStateFromCard, pretenderLiveOverlayRevision, activeAgentRuns, steerQueueFull, stewardDirectLaunch } = loadServerInternals([
  'resultFingerprint', 'normalizeSteerText', 'turnSettlers', 'overlayMissionCard',
  'stewardThreadStateFromCard', 'pretenderLiveOverlayRevision', 'activeAgentRuns', 'steerQueueFull', 'stewardDirectLaunch',
]);

test('equal-size pages with identical headers and footers still count as progress', () => {
  const page = middle => ({ ok: true, content: 'A'.repeat(4096) + middle + 'Z'.repeat(4096) });
  const fingerprint = text => resultFingerprint(page(text), 'file_read');
  assert.notEqual(fingerprint('one'), fingerprint('two'));
  assert.equal(fingerprint('one'), fingerprint('one'));
  assert.equal(resultFingerprint({ ok: false }, 'file_read'), null);
});
test('long queued messages remain distinct through the cancellation lookup', () => {
  const prefix = '核对'.repeat(6000);
  const message = prefix + '\n最后一行';
  assert.equal(normalizeSteerText(' [用户插话] ' + message), message);
  assert.notEqual(normalizeSteerText(message), normalizeSteerText(prefix + '\n取消'));
});
test('a completed watched card stays live until its actual owner settles, including gaps between calls', () => {
  const sessionId = 'sess_aaeeabbccccdd001';
  const slice = { sessionId, watched: true, card: { sessionId, status: 'complete', turnSeq: 7,
    mission: { result: { status: 'complete' }, done: 2, milestonesTotal: 2 } } };
  const status = () => stewardThreadStateFromCard(overlayMissionCard(slice)).state;
  const settled = pretenderLiveOverlayRevision(sessionId);
  assert.equal(status(), 'done');
  try {
    for (const phase of ['starting', 'running', 'stopping']) {
      turnSettlers.set(sessionId, { driverRunId: 'live', phase });
      assert.equal(status(), 'running');
      assert.notEqual(pretenderLiveOverlayRevision(sessionId), settled);
    }
    turnSettlers.delete(sessionId);
    for (const [id, paused] of [['older', false], ['recent', true]]) {
      activeAgentRuns.set(id, { paused, run: { id, sessionId, updatedAt: id, nodes: [], status: 'running' } });
    }
    assert.equal(status(), 'running');
  } finally {
    turnSettlers.delete(sessionId);
    for (const id of ['older', 'recent']) activeAgentRuns.delete(id);
  }
  assert.equal(pretenderLiveOverlayRevision(sessionId), settled);
  assert.equal(status(), 'done');
});

test('bounded queue allows short corrections, limits aggregate volume and releases space', () => {
  const queue = ['a'.repeat(32000), { text: 'b'.repeat(32000) }];
  assert.equal(steerQueueFull(queue, 'c'.repeat(32000)), false);
  queue.push('c'.repeat(32000));
  assert.equal(steerQueueFull(queue, 'd'), true);
  queue.shift();
  assert.equal(steerQueueFull(queue, 'd'), false);
  assert.equal(steerQueueFull(Array(12).fill('x'), 'd'), true);
});
test('simultaneous retries of one relay share the receipt, a fresh turn can send it again', async () => {
  const ctx = { session: { turnSeq: 1 } };
  const args = { sessionId: 'sess_abc', message: '请接着核对' };
  let sent = 0;
  const send = () => stewardDirectLaunch('steward_thread_continue', args, ctx,
    async () => ({ ok: true, sessionId: args.sessionId, seq: ++sent }));
  const [first, second] = await Promise.all([send(), send()]);
  assert.equal(first.seq, second.seq);
  ctx.session.turnSeq++;
  assert.equal((await send()).seq, 2);
});
