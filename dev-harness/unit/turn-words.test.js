'use strict';
// Words and thoughts of a turn while it runs, on the real page (lib/two-drawings.js): where a stretch begins and ends is the same as
// in the stored answer, and what the person marks or a screen reader has read is left alone when a stretch is finished.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings, outline } = require('../lib/two-drawings');
const { tick } = require('../lib/page-dom');

let two, parsed = [], lastWords = [];
before(async () => { two = await openTwoDrawings({ renderMarkdown: text => { parsed.push(text); return String(text).replace(/\*\*/g, ''); }, wbNativeClaudeFinalize: id => { lastWords.push(two.runtime.activeTurns.get(id).live.bufferText); } }); });
beforeEach(() => { parsed = []; lastWords = []; });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text });
const uses = id => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, batchId: id }), gets = id => ({ type: 'tool_result', id, content: 'ok' });
const ledger = done => ({ type: 'mission', traceId: 'r', mission: { id: 'm', goal: 'g', milestones: [{ status: 'done' }, { status: done ? 'done' : 'open' }] } });
const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', task: 'x', agentKey: id, ...more }), inside = (event, id) => ({ ...event, subagentId: id });
const team = state => ({ type: 'agent_workflow', id: 'w', state, nodeCount: 1 }), added = text => ({ type: 'steered', text }), squeeze = phase => ({ type: 'compact', phase });
// Words and thoughts of the row, one line for each stretch, and a mark for anything between them.
const stretches = row => outline(row).filter(line => !/^ |^turn-record/.test(line)).map(line => (/^(?:bubble|thinking)/.test(line) ? line.replace(/^thinking(?: \(open\))?: [^|]*/, 'thinking ') : '·')).filter((line, i, all) => line !== '·' || all[i - 1] !== '·');
async function both(script) {
  const run = await two.begin(...script), live = stretches(run.row); await run.end();
  const builder = two.app.createTurnSegmentBuilder(); for (const event of script) builder.consume(event, 0); builder.finalizeAll('', 0);
  const toolCalls = script.filter(row => row.type === 'tool_use').map(({ id, name, input }) => ({ id, name, input, result: 'ok' }));
  return [live, stretches(run.row), stretches(two.rowOf({ role: 'assistant', segments: builder.snapshot(), toolCalls }).querySelector('.msg-main'))];
}

test('drawing a frame never slices the growing answer', async t => {
  const run = await two.begin(says('初')), live = run.turn.live;
  const slice = String.prototype.slice;
  let slices = 0, expected = '初';
  try {
    String.prototype.slice = function (...args) {
      if (this === live.bufferText) slices++;
      return slice.apply(this, args);
    };
    for (let i = 0; i < 12; i++) {
      await run.hear(says('🙂'), says(String(i)));
      expected += '🙂' + i;
      assert.equal(live.bubble.textContent, expected);
    }
  } finally { String.prototype.slice = slice; }
  run.now(says('尾'), uses('x'));
  await run.end();
  assert.equal(parsed[0], expected + '尾');
  assert.equal(slices, 0);
});

test('a stretch goes on until something new stands behind it, and only then', async t => {
  for (const [name, script, lines] of [
    ['a card further up says something new', [ledger(false), thinks('一'), ledger(true), thinks('二'), says('三'), ledger(true), says('四')], ['·', 'thinking | 一二', 'bubble: 三四']],
    ['a compaction begins', [thinks('一'), squeeze('started'), squeeze('running'), thinks('二')], ['thinking | 一二']],
    ['a team goes on', [team('start'), says('一'), team('running'), says('二'), thinks('三'), team('running'), thinks('四')], ['·', 'bubble: 一二', 'thinking | 三四']],
    ['the person said something, and the model has read it', [thinks('一'), added('快点'), thinks('二'), says('三'), added('慢点'), says('四')], ['thinking | 一', '·', 'thinking | 二', 'bubble: 三', '·', 'bubble: 四']],
    ['a helper, and what it does and says', [thinks('一'), helper('h'), thinks('二'), inside(uses('x'), 'h'), thinks('三'), { type: 'subagent_progress', subagentId: 'h', chars: 5 }, inside(gets('x'), 'h'), inside(squeeze('completed'), 'h'), { ...helper('h'), state: 'end', ok: true, result: 'y' }, thinks('四')], ['thinking | 一', '·', 'thinking | 二三四']],
    ['a helper in the background comes in the middle of a thought', [thinks('一'), helper('h', { background: true }), thinks('二'), inside(uses('x'), 'h'), thinks('三'), says('四'), helper('k', { background: true }), says('五')], ['thinking | 一二三', '·', 'bubble: 四', '·', 'bubble: 五']],
    ['a helper in the background comes to its end in the middle of the thought', [thinks('一'), helper('h', { background: true }), thinks('二'), { ...helper('h', { background: true }), state: 'end', ok: true, result: 'y' }, thinks('三')], ['thinking | 一二三', '·']],
    ['news that is not for the row', [thinks('一'), { type: 'context_estimate', contextTokens: 1 }, thinks('二'), { type: 'usage' }, { type: 'something_new' }, thinks('三'), says('四'), { type: 'context_estimate' }, says('五')], ['thinking | 一二三', 'bubble: 四五']],
    ['a tool', [thinks('一'), uses('a'), gets('a'), thinks('二'), says('三'), uses('b'), gets('b'), says('四')], ['thinking | 一', '·', 'thinking | 二', 'bubble: 三', '·', 'bubble: 四']],
  ]) await t.test(name, async () => { assert.deepEqual(await both(script), Array(3).fill(lines)); });
});

test('any order of words, thoughts, steps, news of cards and sentences of the person', async () => {
  let seed = 11; const some = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let turn = 0; turn < 120; turn++) {
    const script = []; for (let k = some(14) + 1, n = 0; k > 0; k--) script.push(...[() => [says('w' + k)], () => [says('w' + k)], () => [thinks('t' + k)], () => [thinks('t' + k)], () => [uses('c' + ++n), gets('c' + n)], () => [ledger(some(2) === 0)], () => [added('p' + k)], () => [squeeze('started')], () => [helper('h' + k, { background: some(2) === 0 })], () => script.filter(row => row.type === 'subagent' && row.state === 'start').slice(-1).map(row => ({ ...row, state: 'end', ok: true, result: 'y' })), () => [team(script.some(row => row.type === 'agent_workflow') ? 'running' : 'start')]][some(11)]());
    const [, live, stored] = await both(script); if (stored.length) assert.deepEqual(live, stored, JSON.stringify(script));
  }
});

test('one run with several rounds: the words of the second answer are not hung on those of the first, nor its thoughts and steps', async () => {
  const run = await two.begin(ledger(false), thinks('想'), says('一'), { type: 'result', ok: true }, ledger(true), says('二'), { type: 'result', ok: true }, thinks('三'), { type: 'result', ok: true }, thinks('四'), uses('a'), gets('a'), { type: 'result', ok: true }, uses('b'), gets('b'));
  assert.deepEqual(stretches(run.row), ['·', 'thinking | 想', 'bubble: 一', 'bubble: 二', 'thinking | 三', 'thinking | 四', '·']); assert.equal(run.row.querySelectorAll('.tool-group').length, 0);
  assert.deepEqual(lastWords.slice(0, 2), ['一', '二'], 'the page of the team takes the last words of a round from its row'); await run.end();
});

test('words in which something is marked are not formatted before they are let go', async t => {
  t.after(() => { delete document.getSelection; document.dispatchEvent({ type: 'selectionchange' }); });
  const run = await two.begin(says('**eins** zwei')), bubble = run.row.querySelector('.bubble'), mark = node => { document.getSelection = () => ({ rangeCount: 1, isCollapsed: !node, anchorNode: node, focusNode: node, getRangeAt: () => ({ intersectsNode: other => Boolean(node) && (other.contains(node) || node.contains(other)) }) }); };
  const tell = async (type = 'selectionchange') => { document.dispatchEvent({ type }); await tick(2); }, kept = bubble.firstChild; mark(bubble); await tell(); await run.hear(uses('a'), gets('a'), says('**drei**'));
  assert.deepEqual([bubble.firstChild === kept, bubble.textContent, bubble.classList.contains('stream-cursor'), parsed], [true, '**eins** zwei', false, []]);
  await tell(); assert.equal(bubble.firstChild, kept, 'still marked');
  bubble.matches = state => state === ':active'; mark(null); await tell(); assert.equal(bubble.firstChild, kept, 'the mouse is down in it: he marks something else');
  delete bubble.matches; await tell('pointerup'); assert.deepEqual([bubble.textContent, bubble.classList.contains('md'), parsed], ['eins zwei', true, ['**eins** zwei']]);
  await tell(); assert.equal(parsed.length, 1, 'once'); await run.end(); assert.deepEqual(parsed, ['**eins** zwei', '**drei**']);
});

test('words that come together with what ends their stretch are seen at once, also when something in it is marked', async t => {
  t.after(() => { delete document.getSelection; document.dispatchEvent({ type: 'selectionchange' }); });
  const mark = node => { document.getSelection = () => ({ rangeCount: 1, isCollapsed: !node, anchorNode: node, focusNode: node, getRangeAt: () => ({ intersectsNode: other => Boolean(node) && (other.contains(node) || node.contains(other)) }) }); document.dispatchEvent({ type: 'selectionchange' }); };
  for (const [name, ends] of [['a step', [uses('a')]], ['a thought', [thinks('Hm.')]], ['the end of the round', [{ type: 'result', ok: true }]]]) {
    const run = await two.begin(says('**eins** zwei')), bubble = run.row.querySelector('.bubble'), kept = bubble.firstChild; run.box.setAttribute('aria-live', 'polite'); mark(bubble);
    run.now(says(' **drei**'), ...ends);
    assert.deepEqual([bubble.textContent, bubble.firstChild === kept, bubble.classList.contains('stream-cursor')], ['**eins** zwei **drei**', true, false], name);
    parsed = []; mark(null); await tick(2); assert.deepEqual([bubble.textContent, parsed, bubble.getAttribute('aria-live')], ['eins zwei drei', ['**eins** zwei **drei**'], 'off'], name + ': let go, and all of it has been read aloud'); await run.end();
  }
});

test('a sentence of the person that waits to be read does not end the thought above it. Once the model has read it, a new one begins below', async () => {
  const run = await two.begin(thinks('一')); two.runtime.followed.showWaiting([{ text: '快点', steerId: 'one' }]); await run.hear(thinks('二')); await run.hear(thinks('又'));
  assert.deepEqual(run.lines().slice(0, 2).map(line => line.replace(/^thinking.*\| /, '')), ['一二又', `turn-segment: ${two.t('chat.steer')}快点`]);
  await run.hear({ ...added('快点'), steerId: 'one' }, thinks('三'), says('四')); assert.deepEqual(stretches(run.row), ['thinking | 一二又', '·', 'thinking | 三', 'bubble: 四']); await run.end();
});

test('formatted words are not read aloud again, unless they came too late to be read while they grew', async () => {
  const run = await two.begin(says('一二三')), bubbles = () => run.row.querySelectorAll('.bubble'); run.box.setAttribute('aria-live', 'polite');
  run.now(uses('a')); assert.equal(bubbles()[0].getAttribute('aria-live'), 'off'); await run.hear(gets('a'));
  run.now(says('四'), uses('b')); assert.equal(bubbles()[1].getAttribute('aria-live'), null, 'nobody has heard this yet');
  await new Promise(done => setTimeout(done, 550)); assert.equal(run.row.querySelectorAll('[aria-live]').length, 0); await run.end();
});
