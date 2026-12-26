'use strict';
// How the steps of a turn are put together, looked at on the real page (lib/two-drawings.js, `shape`): d done, e failed, c stopped,
// r still running, (…) a fold of steps, […] the record of a longer stretch, t a thought, w words.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings, shape } = require('../lib/two-drawings');

let two;
before(async () => { two = await openTwoDrawings(); });
after(() => two?.close());

const STATUS = { d: 'done', e: 'error', c: 'cancelled', r: 'running' };
// A stored answer, or with `running` one that is seen as a snapshot. Every step has a batch of its own unless `batch` says another one.
function stored(signs, { running = false, batch = i => 'b' + i } = {}) {
  const segments = [...signs].map((sign, i) => (STATUS[sign] ? { id: 's' + i, type: 'tool', toolCallId: 'c' + i, name: 'file_read', batchId: batch(i), status: STATUS[sign] } : { id: 's' + i, type: sign === 't' ? 'thinking' : 'text', text: sign + i }));
  const toolCalls = segments.filter(row => row.type === 'tool').map(row => ({ id: row.toolCallId, name: row.name, input: { path: row.toolCallId }, ...(['done', 'error'].includes(row.status) ? { result: 'ok' } : {}), ...(running ? { status: row.status } : {}) }));
  return shape(two.rowOf({ role: 'assistant', segments, toolCalls }, running ? { readonly: true, running: true } : {}).querySelector('.msg-main'));
}

// The words of a turn stand between its steps; steps with nothing between them that are done lie in one fold. One that failed or was
// stopped stays outside, in its place. Three steps and more in one stretch: the record of the stretch around them.
const STORED = { d: 'd', e: 'e', c: 'c', dd: '(dd)', de: 'de', dc: 'dc', ed: 'ed', ddd: '[(ddd)]', dde: '[(dd)e]', ded: '[ded]', edd: '[e(dd)]', ddcdd: '[(dd)c(dd)]', deedd: '[dee(dd)]',
  tdtd: 'tdtd', tddt: 't(dd)t', tdtdtd: '[tdtdtd]', tddtd: '[t(dd)td]', ddwdd: '(dd)w(dd)', dwd: 'dwd', dddwdd: '[(ddd)]w(dd)', wtdddw: 'w[t(ddd)]w' };
test('a stored answer: what is done lies in folds, what failed stays outside', () => {
  for (const [signs, drawn] of Object.entries(STORED)) {
    assert.equal(stored(signs), drawn, signs);
    assert.equal(stored(signs, { batch: () => 'same' }), drawn, signs + ' of one batch'); assert.equal(stored(signs, { batch: i => 'b' + (i >> 1) }), drawn, signs + ' in pairs');
  }
});
test('a turn seen as a snapshot: a step that runs stays in sight', () => {
  for (const [signs, drawn] of Object.entries({ r: 'r', dr: 'dr', ddr: '(dd)r', ddrdd: '(dd)r(dd)', drd: 'drd', ddd: '(ddd)', tdtdtdt: '[tdtdtdt]', tdtdtdr: '[tdtdtd]r' })) assert.equal(stored(signs, { running: true }), drawn, signs);
});
