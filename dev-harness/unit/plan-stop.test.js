'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { functionBlock, sliceBlock } = require('../lib/source-slice');
const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8');

function approval() {
  const pendingPlans = new Map(), events = [], ctrl = new AbortController();
  const scope = { pendingPlans, setTimeout: () => 1, clearTimeout() {}, makeId: () => 'plan',
    registerIntervention() {}, settleIntervention() {}, schedulerAskWaitOverrideMs: () => 0, promptWaitMs: () => 2147000000,
    runAutomaticInterventionDecision: (_, fallback) => fallback() };
  const request = Function(...Object.keys(scope), [
    functionBlock(source('04-permission-runtime'), 'clearPendingPlans'),
    functionBlock(source('07-autonomy'), 'requestPlanApproval'), 'return requestPlanApproval',
  ].join('\n'))(...Object.values(scope));
  return { ctrl, events, pendingPlans, ask: (options = { signal: ctrl.signal }) => request('thread', 'PLAN', e => events.push(e.type), 0, options) };
}

test('Stop during plan save ends the turn before requesting approval', async () => {
  const body = sliceBlock(sliceBlock(require('../lib/turn-source').turnSource(), 'if (looksLikePlan(call.text)', 'planApproved = true;'), 'await saveSession(session, turnSaveOpts);', "if (decision && decision.decision === 'approve')");
  assert.ok(body);
  const reg = { state: 'running' }, ctrl = new AbortController(), end = {};
  let requests = 0;
  const scope = { reg, ctrl, end, session: {}, turnSaveOpts: {}, config: {}, call: {}, onEvent() {}, touch() {},
    saveSession: async () => { reg.state = 'stopped'; ctrl.abort(); },
    requestPlanApproval() { requests++; } };
  await Function(...Object.keys(scope), 'return (async () => { do { ' + body + ' } while (false); })()')(...Object.values(scope));
  assert.equal(requests, 0);
  assert.equal(end.aborted, true);
});

test('already aborted plans never publish or wait', async () => {
  const a = approval();
  a.ctrl.abort();
  const decision = a.ask();
  assert.deepEqual(a.events, []);
  assert.equal(a.pendingPlans.size, 0);
  assert.equal((await decision).decision, 'reject');
});

test('abort settles a pending plan exactly once', async () => {
  const a = approval();
  const decision = a.ask();
  assert.equal(a.pendingPlans.size, 1);
  a.pendingPlans.set('other', { sessionId: 'thread' });
  a.ctrl.abort();
  assert.deepEqual([...a.pendingPlans.keys()], ['other']);
  assert.equal((await decision).decision, 'reject');
  assert.deepEqual(a.events, ['plan', 'plan_decision']);
});

test('approval still works when only the execution owner is supplied', async () => {
  const a = approval();
  const decision = a.ask({ owner: {} });
  a.pendingPlans.get('plan').resolve({ decision: 'approve' });
  assert.equal((await decision).decision, 'approve');
});
