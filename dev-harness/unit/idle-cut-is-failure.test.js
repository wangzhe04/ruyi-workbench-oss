'use strict';
// 主会话等子代理时被空闲超时掐掉(2026-12-22):修前这一回合记成「被停止」,管家报「跑完了(被停止)」、也不接手,后台子代理跑完也不叫醒它。
// 端到端在 agent-wake-trouble.e2e;这里钉三处记账同一口径,和「马上要被叫醒」时管家先等一等。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const I = require('../lib/server-internals').loadServerInternals(['turnResultStopped', 'stewardNormalizeSessionTurn', 'stewardStoppedTarget', 'schedulerTurnOutcome', 'stewardThreadBackgroundBusy', 'EventStreamHooks']);

test('an idle cut-off is a failure, a stop stays a stop', () => {
  const idle = { ok: false, aborted: true, errorClass: 'idle_timeout' }, stopped = { ok: false, aborted: true, errorClass: 'user_stop' };
  assert.deepEqual([I.turnResultStopped(idle), I.turnResultStopped(stopped), I.turnResultStopped({ ok: false, aborted: false, errorClass: 'network_down' }), I.turnResultStopped(null)], [false, true, false, false]);
  assert.equal(I.schedulerTurnOutcome({ ok: true, turnSeq: 3, result: idle }).patch.aborted, false);
  assert.equal(I.schedulerTurnOutcome({ ok: true, turnSeq: 3, result: stopped }).patch.aborted, true);
  const head = result => ({ id: 'sess_x', turnSeq: 3, stewardLastTurn: { seq: 3, ok: false, aborted: I.turnResultStopped(result), errorClass: result.errorClass } });
  assert.equal(I.stewardNormalizeSessionTurn('sess_x', 'sess_x', head(idle), 3).kind, 'failed');
  assert.equal(I.stewardNormalizeSessionTurn('sess_x', 'sess_x', head(stopped), 3).kind, 'done');
  assert.deepEqual([I.stewardStoppedTarget(head(idle)), I.stewardStoppedTarget(head(stopped))], ['', 'thread']);
});

test('the steward waits while the workbench is about to wake the thread itself', () => {
  const real = I.EventStreamHooks.agentWakePending;
  assert.equal(typeof real, 'function'); assert.equal(real('sess_none'), false);
  try {
    I.EventStreamHooks.agentWakePending = sid => sid === 'sess_soon';
    assert.deepEqual([I.stewardThreadBackgroundBusy('sess_soon'), I.stewardThreadBackgroundBusy('sess_none')], [true, false]);
  } finally { I.EventStreamHooks.agentWakePending = real; }
});
