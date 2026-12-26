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

// ── while the turn runs ──
const uses = (id, batchId) => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, ...(batchId ? { batchId } : {}) }), gets = (id, isError = false) => ({ type: 'tool_result', id, content: 'ok', isError });
const thinks = text => ({ type: 'thinking_delta', text }), says = text => ({ type: 'assistant_delta', text });
const events = (signs, batch = i => 'b' + i) => [...signs].flatMap((sign, i) => (sign === 't' ? [thinks('t' + i)] : sign === 'w' ? [says('w' + i)] : [uses('c' + i, batch(i)), ...(sign === 'c' ? [] : [gets('c' + i, sign === 'e')])]));
// The page hears the script to its end, and the segments of the same script are drawn from the thread. (Through the server and its end
// as well: unit/turn-parity.test.js. This is quicker.)
async function both(script) {
  const run = await two.begin(...script); await run.end();
  const builder = two.app.createTurnSegmentBuilder(), results = new Map(script.filter(row => row.type === 'tool_result').map(row => [row.id, row.content])); for (const event of script) builder.consume(event, 0); builder.finalizeAll('', 0);
  const toolCalls = script.filter(row => row.type === 'tool_use').map(({ id, name, input }) => ({ id, name, input, ...(results.has(id) ? { result: results.get(id) } : {}) }));
  return [run.row, two.rowOf({ role: 'assistant', segments: builder.snapshot(), toolCalls }).querySelector('.msg-main')];
}

test('at its end a turn is put together as its stored answer is, whichever steps came in one batch', async () => {
  for (const [signs, drawn] of Object.entries(STORED)) for (const batch of [i => 'b' + i, () => 'same', i => 'b' + (i >> 1), () => '']) assert.deepEqual((await both(events(signs, batch))).map(shape), [drawn, drawn], signs);
});

test('any turn: thoughts, words, helpers, steps that work side by side and end in any order', async () => {
  let seed = 5; const some = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let turn = 0; turn < 120; turn++) {
    const script = []; let n = 0;
    for (let k = some(14) + 1; k > 0; k--) {
      const what = some(9);
      if (what === 0) script.push(says('w' + k)); else if (what < 3) script.push(thinks('t' + k));
      else if (what === 3) script.push({ type: 'subagent', id: 'h' + k, state: 'start', task: 'x', agentKey: 'k' }, { type: 'subagent', id: 'h' + k, state: 'end', ok: true, result: 'y' });
      else { const ids = Array.from({ length: some(3) ? 1 : 2 + some(3) }, () => 'c' + n++), batch = some(4) ? 'b' + n : ''; script.push(...ids.map(id => uses(id, batch))); for (const id of ids.slice().sort(() => some(3) - 1)) script.push(gets(id, some(6) === 0)); }
    }
    const [live, stored] = await both(script), names = row => row.querySelectorAll('.tc-arg').map(node => node.textContent);
    assert.equal(shape(live), shape(stored), JSON.stringify(script)); assert.deepEqual(names(live), names(stored), 'and in the same order');
  }
});

test('a step that works is seen, also the third one of the same answer of the model', async () => {
  const run = await two.begin(), now = () => shape(run.row), seen = [];
  for (const id of ['a', 'b', 'c']) { await run.hear(uses(id, 'one')); seen.push(now()); await run.hear(gets(id)); seen.push(now()); }
  assert.deepEqual(seen, ['r', 'd', 'dr', '(dd)', '(dd)r', '(ddd)']);
  await run.end();
});

test('steps that work side by side stay in their places until the last of them is done; the one that failed stays outside at once', async () => {
  const run = await two.begin(uses('a', 'x'), uses('b', 'x'), uses('c', 'x'), uses('d', 'x')), now = () => shape(run.row), rows = run.row.querySelectorAll('.tool-card');
  await run.hear(gets('c')); assert.equal(now(), 'rrdr'); await run.hear(gets('a')); assert.equal(now(), 'drdr'); await run.hear(gets('b', true)); assert.equal(now(), 'dedr');
  await run.hear(gets('d')); assert.equal(now(), 'de(dd)'); assert.deepEqual(run.row.querySelectorAll('.tool-card'), rows, 'the same cards in the same order');
  await run.end(); assert.equal(now(), '[de(dd)]');
});

test('the record of a long stretch keeps the order of the turn, however long one of its steps takes', async () => {
  const run = await two.begin(...events('tdtdtd'), uses('slow', 'x'), uses('quick', 'x')), now = () => shape(run.row), names = () => run.row.querySelectorAll('.tool-card .tc-arg').map(node => node.textContent);
  assert.equal(now(), '[tdtdtd]rr'); await run.hear(gets('quick')); assert.equal(now(), '[tdtdtd]rd'); const order = names();
  await run.hear(gets('slow')); assert.equal(now(), '[tdtdt(ddd)]'); assert.deepEqual(names(), order); await run.end(); assert.deepEqual(names(), order);
});

// ── what the person is at ──
// What a screen reader is given again: something that stood on the page already and comes into another place that is read aloud.
function heardAgain(run) {
  const proto = run.box.constructor.prototype, insert = proto.insertBefore, seen = new Set(), again = [];
  proto.insertBefore = function (node, before) {
    const put = insert.call(this, node, before); if (node.nodeType !== 1 || !run.box.contains(node)) return put;
    for (const one of [node, ...node.below()].filter(row => row.matches('.tool-card, .thinking'))) { if (seen.has(one) && one.closest('[aria-live]')?.getAttribute('aria-live') !== 'off') again.push(one.className); seen.add(one); }
    return put;
  };
  return () => { proto.insertBefore = insert; return again; };
}
test('a step that the person has opened, has the focus in or marks words of stays where it is, also at the end of the turn', async t => {
  const at = { opened: card => { card.open = true; }, focused: card => { card.querySelector('summary').focus(); }, marked: card => { document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ intersectsNode: node => node.contains(card) || card.contains(node) }) }); } };
  for (const [how, does] of Object.entries(at)) await t.test(how, async () => {
    const run = await two.begin(...events('ddd')), now = () => shape(run.row).replace(/!/g, ''); assert.equal(now(), '(ddd)');
    await run.hear(uses('x'), gets('x', true), uses('y'), gets('y')); assert.equal(now(), '(ddd)ed'); const card = run.row.querySelectorAll('.tool-card')[4], place = card.parentNode;
    does(card); await run.hear(...['p', 'q', 'r'].flatMap(id => [uses(id), gets(id)])); assert.equal(now(), '(ddd)ed(ddd)');
    await run.hear(says('fertig')); await run.end();
    assert.equal(now(), '[(ddd)e]d[(ddd)]w'); assert.equal(card.parentNode, place, 'it was not taken anywhere');
    if (how === 'opened') assert.equal(card.open, true); if (how === 'focused') assert.equal(document.activeElement, card.querySelector('summary'));
    delete document.getSelection; document.activeElement?.blur?.();
  });
});
test('a thought in which the person marks words stays open when it is over', async () => {
  const run = await two.begin(thinks('lang')), panel = run.row.querySelector('.thinking'); document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ intersectsNode: node => node.contains(panel) || panel.contains(node) }) });
  await run.hear(uses('a')); assert.equal(panel.open, true); delete document.getSelection;
  await run.hear(gets('a'), thinks('kurz'), uses('b')); assert.equal(run.row.querySelectorAll('.thinking').at(-1).open, false); await run.end();
});
test('what a screen reader has read is not read again when it is put into a fold', async () => {
  const run = await two.begin(); run.box.setAttribute('aria-live', 'polite'); const again = heardAgain(run);
  try { await run.hear(...events('dddtdtdtdedd')); assert.match(shape(run.row), /^\[.*\]/); await run.end(); } finally { assert.deepEqual(again(), []); }
  await new Promise(done => setTimeout(done, 550)); assert.equal(run.row.querySelectorAll('[aria-live]').length, 0, 'afterwards it is a part of the thread like any other');
});
