'use strict';
// The cards of helpers (public/js/turn-crew.js), driven through the real page modules (lib/two-drawings.js). That the end of
// a turn looks like its thread that is opened again: unit/turn-parity.test.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings } = require('../lib/two-drawings');

let two;
before(async () => { two = await openTwoDrawings(); });
after(() => two?.close());

const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', task: '查' + id, agentKey: id, runId: 'run', ...more }), helped = (id, more = {}) => helper(id, { state: 'end', ok: true, result: '有了' + id, resultChars: 3, ...more });
const over = { type: 'result', ok: true };
const click = node => node.querySelector('summary').click();

test('a helper that he has shut stays shut when it fails, and a result that he reads is not written again', async () => {
  const run = await two.begin(helper('a')), card = run.row.querySelector('.subagent-card'); click(card); assert.equal(card.open, false);
  await run.hear(helped('a', { ok: false })); assert.equal(card.open, false); const words = card.querySelector('.sa-result-text');
  await run.hear(over); await run.end(); assert.equal(card.querySelector('.sa-result-text'), words, 'at the end of the turn it is the same node');
});
