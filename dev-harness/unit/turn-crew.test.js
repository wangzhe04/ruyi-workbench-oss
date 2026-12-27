'use strict';
// The cards of helpers and teams (public/js/turn-crew.js), driven through the real page modules (lib/two-drawings.js). That the end of
// a turn looks like its thread that is opened again: unit/turn-parity.test.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings } = require('../lib/two-drawings');

let two, t;
before(async () => { two = await openTwoDrawings(); t = two.t; });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text }), uses = (id, more = {}) => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, ...more }), gets = (id, more = {}) => ({ type: 'tool_result', id, content: 'ok', ...more });
const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', task: '查' + id, agentKey: id, runId: 'run', ...more }), helped = (id, more = {}) => helper(id, { state: 'end', ok: true, result: '有了' + id, resultChars: 3, ...more });
const crew = (state, more = {}) => ({ type: 'agent_workflow', state, id: 'run', ...(state === 'start' ? { nodeCount: 2, concurrency: 2 } : {}), ...more }), over = { type: 'result', ok: true };
const team = row => row.querySelector('.crew-card'), inside = host => host.querySelector('.subagent-body').children.filter(node => node.matches('.subagent-card')), status = card => card.querySelector('.sa-status').textContent, title = card => card.querySelector('summary').children[1].textContent;
const click = node => node.querySelector('summary').click();

test('the helpers of a team lie in its card. It is open and stays as the person leaves it; one that failed opens by itself', async () => {
  const run = await two.begin(crew('start'), helper('a'), helper('b')), card = team(run.row);
  assert.deepEqual([card.open, title(card), status(card), inside(card).map(title), inside(card).map(node => node.open)], [true, t('workflow.run.title', { count: 2 }), t('workflow.run.running', { count: 2 }), ['查a', '查b'], [false, false]]);
  assert.equal(run.row.querySelectorAll('.subagent-card').length, 3, 'and nowhere else');
  await run.hear(uses('x', { subagentId: 'a' }), gets('x', { subagentId: 'a' })); assert.equal(inside(card)[0].querySelectorAll('.tool-card').length, 1);
  await run.hear(helped('a'), helped('b', { ok: false, result: '网断了' })); assert.deepEqual(inside(card).map(node => [node.open, node.querySelector('.sa-result-text').textContent]), [[false, '有了a'], [true, '网断了']]);
  await run.hear(crew('end', { status: 'partial', succeeded: 1, failed: 1 }));
  assert.deepEqual([card.open, status(card), card.classList.contains('sa-err'), card.querySelector('.workflow-note')], [true, t('workflow.run.ended', { status: t('workflow.node.status.partial'), succeeded: 1, failed: 1 }), true, null]);
  await run.end();
});

test('a helper that he has shut stays shut when it fails, and a result that he reads is not written again', async () => {
  const run = await two.begin(helper('a')), card = run.row.querySelector('.subagent-card'); click(card); assert.equal(card.open, false);
  await run.hear(helped('a', { ok: false })); assert.equal(card.open, false); const words = card.querySelector('.sa-result-text');
  await run.hear(over); await run.end(); assert.equal(card.querySelector('.sa-result-text'), words, 'at the end of the turn it is the same node');
  const next = await two.begin(uses('o', { name: 'orchestrate_agents' }), crew('start'), helper('a'), helped('a')), a = inside(team(next.row))[0], said = a.querySelector('.sa-result-text');
  await next.hear(gets('o', { content: { ok: true, kind: 'agent_envelope', runId: 'run', nodes: [{ nodeId: 'a', status: 'succeeded', summary: 'short', artifacts: ['a.md'] }] } }));
  assert.deepEqual([a.querySelector('.sa-result-text') === said, a.querySelector('.sa-result-note').textContent], [true, t('chat.agentEnvelopeArtifacts', { list: 'a.md' })], 'what the team brought back adds what he has made'); await next.end();
});

test('the turn is over: who worked for it was interrupted; one that works in the background is told of by the card of its team', async () => {
  const run = await two.begin(crew('start'), helper('a'), helper('b'), helped('b')); await run.hear(over); let card = team(run.row);
  assert.deepEqual([status(card), inside(card).map(status)], [t('narrative.status.cancelled'), [t('chat.nativeAgentInterrupted'), `${t('chat.subagent.done')} · ${t('chat.subagent.resultChars', { chars: 3 })}`]]); await run.end();
  const away = { background: true }, later = await two.begin(crew('start', away), helper('a', away), helper('b', away), helper('c', away), helped('c', away)); card = team(later.row);
  assert.equal(status(card), t('workflow.run.background', { count: 2 })); assert.deepEqual(inside(card).slice(0, 2).map(status), Array(2).fill(t('chat.agentBackground')));
  inside(card)[1].open = true; await later.hear(over); assert.deepEqual([status(card), inside(card).map(title), card.classList.contains('sa-background'), card.querySelector('.workflow-note')], [t('workflow.run.wentOn'), ['查b', '查c'], false, null], 'he looks at b, so it stays. Nothing in the card says that somebody works for it now');
  await later.end();
});

test('a thought goes on while the helpers of a team come and go', async () => {
  const away = { background: true }, script = [crew('start', away), thinks('一'), helper('a', away), thinks('二'), helped('a', away), thinks('三'), crew('end', { ...away, status: 'succeeded', succeeded: 1, failed: 0 }), thinks('四'), says('好')];
  const { live, stored } = await two.turn(script); assert.deepEqual(live, stored); assert.ok(live.includes('thinking: 思考 · 4 字 | 一二三四'), live.join('\n'));
});

test('steps between which a helper of a team began lie in one fold, in the row and in the thread', async () => {
  const away = { background: true }, { live, stored } = await two.turn([crew('start', away), uses('x'), gets('x'), helper('a', away), uses('y'), gets('y'), says('好')]);
  assert.deepEqual(live, stored); assert.equal(live.filter(line => line.startsWith('tool-group')).length, 1, live.join('\n'));
});

test('threads of before: the helpers of a team are the ones that it brought back, called by their task', () => {
  const nodes = [{ nodeId: 'q1', status: 'succeeded', role: '写手', summary: '写完了', artifacts: ['a.md', 'b.md'] }, { nodeId: 'q2', status: 'blocked', error: '前面的没做完' }, { nodeId: 'q3', status: 'skipped' }, { nodeId: 'q4', status: 'from_the_future' }];
  const message = input => ({ role: 'assistant', segments: [{ id: '1', type: 'tool', toolCallId: 'o', name: 'orchestrate_agents', status: 'done' }, { id: '2', type: 'workflow', workflowId: 'run', status: 'done', nodeCount: 4 }, { id: '3', type: 'subagent', toolCallId: 'old', status: 'done' }], toolCalls: [{ id: 'o', name: 'orchestrate_agents', input, result: { ok: true, kind: 'agent_envelope', runId: 'run', nodes } }] });
  for (const input of [{ nodes: [{ id: 'q1', task: '写\n接口' }] }, { arguments: { nodes: [{ id: 'q1', task: '写\n接口' }] } }]) {
    const card = team(two.rowOf(message(input))), cards = inside(card);
    assert.deepEqual([status(card), cards.map(title), cards.map(node => node.open)], [t('status.done'), ['写 接口', 'q2', 'q3', 'q4'], [false, true, false, false]]);
    assert.deepEqual(cards.map(status), [`${t('chat.subagent.done')} · 写手`, t('status.failed'), t('workflow.node.status.skipped'), 'from_the_future']);
    assert.deepEqual([cards[0].querySelector('.sa-result-text').textContent, cards[0].querySelector('.sa-result-note').textContent, cards[1].querySelector('.sa-result-text').textContent], ['写完了', t('chat.agentEnvelopeArtifacts', { list: 'a.md, b.md' }), '前面的没做完']);
  }
});

test('the row gives way to the stored answer: a card that he has opened or shut stays so, the keyboard stays at the helper', async () => {
  const { carryOver } = await two.page.load('turn-folds.js'), { row, message } = await two.turn([crew('start'), helper('a'), { ...uses('x'), subagentId: 'a' }, { ...gets('x'), subagentId: 'a' }, helped('a'), helper('b'), helped('b', { ok: false }), crew('end', { status: 'partial', succeeded: 1, failed: 1 }), says('好')]);
  const [a, b] = inside(team(row)); a.open = true; click(a); b.open = false; click(b); a.querySelector('.tool-card summary').focus();
  const fresh = two.rowOf(message); row.after(fresh); carryOver([row], [fresh])(); const cards = inside(team(fresh));
  assert.deepEqual([cards.map(node => node.open), document.activeElement === cards[0].querySelector('summary')], [[true, false], true]); fresh.remove();
});

test('who does what stands in the card while they work, and their single cards wait behind it', async t2 => {
  const { createBackgroundTray } = await two.page.load('background-tray.js'), { el } = await two.page.load('util.js'), pane = two.page.add('div', '', 'chat-pane'); two.page.add('div', '', 'composer', pane); t2.after(() => pane.remove());
  const run = await two.begin(crew('start'), helper('a'), helper('b')), card = team(run.row), shown = () => [inside(card).map(node => !node.hidden), !card.querySelector('.workflow-note').hidden, card.querySelectorAll('.bg-helper').length];
  let items = [{ id: 'run', runId: 'run', kind: 'run', name: '两件', status: 'running', helpers: [{ id: 'a', label: '查a', state: 'running' }] }];
  const tray = createBackgroundTray({ el, t, shellMode: () => 'classic', currentSessionId: () => 'sess_runs', api: async () => ({ items }) }); t2.after(() => tray._stopForTests());
  assert.deepEqual(shown(), [[true, true], true, 0]); await tray.refresh(); assert.deepEqual(shown(), [[false, true], false, 1], 'b is not in the list of the run');
  await run.hear(helper('c')); assert.equal(inside(card)[2].hidden, true, 'one that begins now does not flash up beside the lines');
  items = []; await tray.refresh(); assert.deepEqual(shown(), [[true, true, true], true, 0]); await run.end();
});
