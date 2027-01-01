'use strict';
// The cards of helpers and teams (public/js/turn-crew.js), driven through the real page modules (lib/two-drawings.js). That the end of
// a turn looks like its thread that is opened again: unit/turn-parity.test.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings } = require('../lib/two-drawings');

let two, t, anchors = 0;
before(async () => { two = await openTwoDrawings({ keepPlace: () => anchors++ }); t = two.t; });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text }), uses = (id, more = {}) => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, ...more }), gets = (id, more = {}) => ({ type: 'tool_result', id, content: 'ok', ...more });
const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', task: '查' + id, agentKey: id, runId: 'run', ...more }), helped = (id, more = {}) => helper(id, { state: 'end', ok: true, result: '有了' + id, resultChars: 3, ...more });
const crew = (state, more = {}) => ({ type: 'agent_workflow', state, id: 'run', ...(state === 'start' ? { nodeCount: 2, concurrency: 2 } : {}), ...more }), over = { type: 'result', ok: true };
const team = row => row.querySelector('.crew-card'), inside = host => host.querySelector('.subagent-body').children.filter(node => node.matches('.subagent-card')), status = card => card.querySelector('.sa-status').textContent, title = card => card.querySelector('summary').children[1].textContent;
const click = node => node.querySelector('summary').click();

test('live and stored helpers keep the service that answered', async () => {
  const config = two.state.config;
  config.providers = ['A', 'B'].map(id => ({ id, label: 'Service ' + id, models: [{ id: 'shared', label: 'Qwen' }] }));
  try {
    const { row, message } = await two.turn([helper('a', { engine: 'openai', model: 'shared', providerId: 'B' }), helped('a'), says('好')]);
    for (const view of [row, two.rowOf(message)]) {
      const line = view.querySelector('.subagent-card .sa-status');
      const [read, seen] = line.children;
      assert.ok(read.classList.contains('sr-only') && read.textContent.endsWith('Qwen · Service B · shared'), 'a screen reader gets the whole name: ' + read.textContent);
      assert.ok(seen.getAttribute('aria-hidden') === 'true' && seen.textContent.endsWith('Qwen · Service B'), seen.textContent);
      assert.match(line.title, /Qwen · Service B · shared/);
    }
  } finally { config.providers = []; }
});

test('a heartbeat and a final verdict on the same node count once', async () => {
  const run = await two.begin(crew('start'));
  await run.hear(crew('heartbeat', { completedNodes: 1, totalNodes: 2 }));
  await run.hear(crew('node_end', { nodeId: 'a', status: 'succeeded' }));
  assert.match(status(team(run.row)), /^1\/2/);
  await run.hear(crew('node_end', { nodeId: 'b', status: 'succeeded' }));
  assert.match(status(team(run.row)), /^2\/2/);
  await run.end();
});

test('review pauses both the live team and its snapshot until resume', async () => {
  const start = crew('start', { nodeCount: 3 }), run = await two.begin(start), builder = two.app.createTurnSegmentBuilder();
  builder.consume(start);
  const states = [];
  for (const event of [crew('run_paused', { reason: 'degraded_review' }), crew('node_end', { nodeId: 'a', status: 'succeeded' }), crew('heartbeat', { completedNodes: 1 }), crew('run_resumed')]) {
    await run.hear(event); builder.consume(event);
    states.push([status(team(run.row)), builder.liveSnapshot().segments[0].status]);
  }
  assert.deepEqual(states, [...Array(3).fill([t('narrative.status.paused'), 'paused']), [t('workflow.run.running', { count: 2 }), 'running']]);
  await run.hear(crew('node_end', { nodeId: 'b', status: 'succeeded' }));
  assert.match(status(team(run.row)), /^2\/3/);
  await run.end();
});

test('helper progress saves the reading position before changing its line', async () => {
  const run = await two.begin(helper('a', { background: true }));
  const before = anchors;
  await run.hear({ type: 'subagent_progress', subagentId: 'a', note: '写着' });
  assert.ok(anchors > before);
  await run.end();
});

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

// A team judges what a helper brings back: steps that were asked for, a form, a gate. The helper ends well, and only the team says that it was not taken, and why.
const envelope = (nodes, more = {}) => ({ ok: false, kind: 'agent_envelope', runId: 'run', status: 'partial', nodes, ...more }), hands = { name: 'orchestrate_agents', input: { nodes: [{ id: 'a', task: '查a' }, { id: 'b', task: '查b', dependsOn: ['c', 'a'] }, { id: 'c', task: '查c' }] } };
const both = async (script, options) => { const { row, message } = await two.turn(script, options); return [team(row), team(two.rowOf(message))]; };

test('team counts use final outcomes even when policy allowed every failure', async () => {
  const nodes = ['rejected', 'skipped', 'failed'].map((status, i) => ({ nodeId: 'abc'[i], status }));
  const old = crew('end', { status: 'succeeded', succeeded: 3, failed: 0 });
  const result = gets('o', { content: envelope(nodes, { status: 'succeeded', ok: true }) });
  for (const one of await both([uses('o', hands), crew('start', { nodeCount: 3 }), old, result])) {
    assert.match(status(one), /成功 0 .*失败 1 .*未通过 1 .*跳过 1/);
  }
  const cut = gets('o', { content: envelope(nodes.slice(0, 1), { status: 'succeeded', ok: true }) });
  for (const one of await both([uses('o', hands), crew('start', { nodeCount: 3 }), { ...old, succeeded: 2, failed: 1 }, cut])) assert.match(status(one), /成功 2 .*失败 1$/, 'a list that was shortened to be stored counts nobody');
  const { crewCounts } = await two.page.load('turn-segments.js');
  const counts = crewCounts(nodes);
  assert.deepEqual(counts, { succeeded: 0, failed: 1, rejected: 1, skipped: 1 });
  for (const one of await both([crew('start'), { ...old, ...counts }])) assert.match(status(one), /成功 0 .*失败 1 .*未通过 1 .*跳过 1/);
});
const card = node => ({ says: status(node).split(' · ')[0], open: node.open, words: node.querySelector('.sa-result-text')?.textContent, label: node.querySelector('.sa-result-label')?.textContent, why: node.querySelector('.msg-error')?.textContent });

test('a helper that ended well and was not taken by the team: red and open, with what he brought and the reason. The next one says whom it waited for', async () => {
  const why = '执行证据不足: 要求至少 1 次成功工具调用，实际 0 次', rows = [{ nodeId: 'a', status: 'failed', summary: '有了a', error: why }, { nodeId: 'b', status: 'blocked', summary: '被失败的前序节点阻塞: a', error: '被失败的前序节点阻塞: a' }, { nodeId: 'c', status: 'rejected', summary: '有了c', error: '质量门未通过: verdict=fail' }];
  for (const judged of [true, false]) {   // the team says so at once, and again in what it brings back. Threads of before only have the second
    const script = [uses('o', hands), crew('start', { nodeCount: 3 }), helper('a'), helper('c'), helped('a'), ...(judged ? [crew('node_end', { nodeId: 'a', status: 'failed', error: why })] : []), helped('c'), ...(judged ? [crew('node_end', { nodeId: 'c', status: 'rejected', error: rows[2].error })] : []), crew('end', { status: 'partial', succeeded: 1, failed: 2 }), gets('o', { content: envelope(rows) }), says('好')];
    for (const one of await both(script)) assert.deepEqual(inside(one).map(card), [
      { says: t('status.failed'), open: true, words: '有了a', label: t('chat.subtaskConclusion'), why }, { says: t('workflow.node.status.rejected'), open: true, words: '有了c', label: t('chat.subtaskConclusion'), why: rows[2].error },
      { says: t('status.failed'), open: true, words: t('chat.subagent.blockedBy', { names: '查a' }), label: t('chat.subtaskError'), why: undefined }]);
  }
  // While they work it is said as soon as the team knows it, and it stays with the thread also if the team goes on after the turn.
  const away = { background: true }, run = await two.begin(crew('start', away), helper('a', away), helped('a', away), crew('node_end', { ...away, nodeId: 'a', status: 'failed', error: why })); assert.equal(card(inside(team(run.row))[0]).why, why); await run.end();
  for (const one of await both([crew('start', away), helper('a', away), helped('a', away), crew('node_end', { ...away, nodeId: 'a', status: 'failed', error: why }), says('先走了')])) assert.deepEqual(card(inside(one)[0]), { says: t('status.failed'), open: true, words: '有了a', label: t('chat.subtaskConclusion'), why });
});

test('a helper that failed by itself: the words of the team stand in place of a word of ours, and once', async () => {
  const fails = (error, why) => [crew('start'), helper('a'), helped('a', { ok: false, result: error, resultTruncated: error !== why }), crew('node_end', { nodeId: 'a', status: 'failed', error: why }), crew('end', { status: 'failed', succeeded: 0, failed: 1 }), gets('o', { content: envelope([{ nodeId: 'a', status: 'failed', summary: why.replace(/\s+/g, ' ').slice(0, 9) + '…', error: why }]) }), says('好')];
  for (const [error, why] of [['网断了\n两次', '网断了\n两次'], ['node_idle_timeout', '十分钟没有动静，已中止']]) for (const one of await both([uses('o', hands), ...fails(error, why)])) {
    assert.deepEqual(card(inside(one)[0]), { says: t('status.failed'), open: true, words: why, label: t('chat.subtaskError'), why: undefined }); assert.equal(inside(one)[0].querySelector('.sa-result-note'), null, 'these words are whole');
  }
});

test('a helper that is sent again: the last try has what came of it, and the one before does not say that it is done', async () => {
  const again = [helper('a'), helped('a', { result: '没用工具' }), crew('node_retry', { nodeId: 'a', attempt: 1, maxRetries: 2 }), helper('a2', { agentKey: 'a', task: '查a' }), helped('a2', { agentKey: 'a', result: '写好了' })], back = envelope([{ nodeId: 'a', status: 'succeeded', summary: '写好了', artifacts: ['{"path":"out\\\\made.txt","content":"x"}', '{"items":[{"from":"a","to":"b.md"},{"from":"c","to":"d.md"}]}', 'c.md'] }], { ok: true, status: 'succeeded' });
  for (const one of await both([uses('o', hands), crew('start'), ...again, crew('end', { status: 'succeeded', succeeded: 1, failed: 0 }), gets('o', { content: back }), says('好')])) {
    assert.deepEqual(inside(one).map(node => [status(node), node.querySelector('.sa-result-text').textContent, node.querySelector('.sa-result-note')?.textContent, node.classList.contains('sa-ok')]),
      [[t('workflow.node.status.repeated'), '没用工具', undefined, false], [`${t('chat.subagent.done')} · ${t('chat.subagent.resultChars', { chars: 3 })}`, '写好了', t('chat.agentEnvelopeArtifacts', { list: 'out\\made.txt, b.md, d.md, c.md' }), true]]);
  }
  // The second try works on in the background when the turn ends: it has no card, and the first one is still not the last word.
  const away = { background: true }; for (const one of await both([crew('start', away), helper('a', away), helped('a', away), helper('a2', { ...away, agentKey: 'a' }), says('先走了')])) assert.deepEqual(inside(one).map(status), [t('workflow.node.status.repeated')]);
  for (const one of await both([crew('start'), helper('a'), helped('a', { ok: false, result: '网断了' }), helper('a2', { agentKey: 'a' }), says('好')])) assert.equal(status(inside(one)[0]).split(' · ')[0], t('status.failed'), 'one that failed did fail');
});

test('a team in the background that was waited for brings the same back, one that still works does not', async () => {
  const away = { background: true }, rows = [{ nodeId: 'a', status: 'failed', summary: '有了a', error: '没过' }, { nodeId: 'b', status: 'blocked', summary: 'x: a', error: 'x: a' }, { nodeId: 'c', status: 'succeeded', summary: '有了c' }];
  const script = (live, ...more) => [uses('o', hands), crew('start', { ...away, nodeCount: 2 }), gets('o', { content: { ok: true, accepted: true, background: true, runId: 'run', nodes: ['a', 'b'] } }), helper('a', away), ...more, uses('w', { name: 'wait_agents' }), gets('w', { content: { ok: true, runs: [envelope(rows, { live }), { ok: false, kind: 'agent_envelope', runId: 'other', status: 'not_found', nodes: [], live: false }] } }), says('好')];
  for (const one of await both(script(false, helped('a', away), crew('end', { ...away, status: 'failed', succeeded: 0, failed: 2 })))) assert.deepEqual(inside(one).map(node => [title(node), card(node).says, card(node).why ?? card(node).words]), [['查a', t('status.failed'), '没过'], ['查b', t('status.failed'), t('chat.subagent.blockedBy', { names: '查a' })], ['查c', t('chat.subagent.done'), '有了c']]);
  const [live, stored] = await both(script(true)); assert.deepEqual([inside(live).length, inside(stored).length], [0, 0]);
});

for (const word of ['workflow_stopped', '已中止']) test(`the person stops a team (${word}): it says cancelled from the first moment on, and no helper has failed`, async () => {
  const cut = { ok: false, interrupted: true, resultChars: 0, result: word }, ends = [helped('b', cut), crew('node_end', { nodeId: 'b', status: 'failed', error: word }), crew('end', { status: 'stopped', succeeded: 1, failed: 1 })];
  const back = envelope([{ nodeId: 'a', status: 'succeeded', summary: '有了a' }, { nodeId: 'b', status: 'failed', summary: word, error: word }, { nodeId: 'c', status: 'cancelled', summary: '父回合已停止', error: '父回合已停止' }], { status: 'stopped' });
  const run = await two.begin(uses('o', hands), crew('start', { nodeCount: 3 }), helper('a'), helped('a'), helper('b')), seen = []; for (const event of [...ends, gets('o', { content: back })]) { const before = status(team(run.row)); await run.hear(event); seen.push([before, status(team(run.row))]); }
  assert.deepEqual([...new Set(seen.map(([, after]) => after))].slice(-1), [t('narrative.status.cancelled')]); assert.ok(!seen.flat().some(words => words.includes(t('workflow.node.failed'))), JSON.stringify(seen)); await run.end();
  // The last script is a thread of before: only what the team brought back says that it was stopped.
  const old = { role: 'assistant', segments: [{ id: '1', type: 'tool', toolCallId: 'o', name: 'orchestrate_agents', status: 'done' }, { id: '2', type: 'workflow', workflowId: 'run', status: 'error', state: 'end', succeeded: 1, failed: 1, nodeCount: 3 }], toolCalls: [{ id: 'o', name: 'orchestrate_agents', input: hands.input, result: back }] };
  for (const one of [...await both([uses('o', hands), crew('start', { nodeCount: 3 }), helper('a'), helped('a'), helper('b'), ...ends, gets('o', { content: back }), { type: 'STOP' }], { end: 'stop' }), ...(word === 'workflow_stopped' ? [team(two.rowOf(old))] : [])]) {
    assert.equal(status(one), t('narrative.status.cancelled')); assert.deepEqual(inside(one).map(node => [card(node).says, node.classList.contains('sa-ok')]), [[t('chat.subagent.done'), true], [t('chat.nativeAgentInterrupted'), false], [t('chat.nativeAgentInterrupted'), false]]);
    assert.ok(!one.textContent.includes(word) && !one.textContent.includes('父回合'), one.textContent);
  }
});

test('the turn is over: who worked for it was interrupted; one that works in the background is told of by the card of its team', async () => {
  const run = await two.begin(crew('start'), helper('a'), helper('b'), helped('b')); await run.hear(over); let card = team(run.row);
  assert.deepEqual([status(card), inside(card).map(status)], [t('narrative.status.cancelled'), [t('chat.nativeAgentInterrupted'), `${t('chat.subagent.done')} · ${t('chat.subagent.resultChars', { chars: 3 })}`]]); await run.end();
  const away = { background: true }, later = await two.begin(crew('start', away), helper('a', away), helper('b', away), helper('c', away), helped('c', away)); card = team(later.row);
  assert.equal(status(card), t('workflow.run.background', { count: 2 })); assert.deepEqual(inside(card).slice(0, 2).map(status), Array(2).fill(t('chat.agentBackground')));
  inside(card)[1].open = true; await later.hear(over); assert.deepEqual([status(card), inside(card).map(title), card.classList.contains('sa-background'), card.querySelector('.workflow-note')], [t('workflow.run.wentOn'), ['查b', '查c'], false, null], 'he looks at b, so it stays. Nothing in the card says that somebody works for it now');
  assert.deepEqual([status(inside(card)[0]), inside(card)[0].classList.contains('sa-background'), inside(card)[0].open], [t('chat.helperWentOn'), false, true]);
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

test('threads of before: what a team brought back says why it did not take a helper, and says it once', () => {
  const nodes = [{ nodeId: 'a', status: 'failed', summary: '我猜是 42', error: '没有用工具' }, { nodeId: 'b', status: 'failed', summary: '网断了 两次', error: '网断了\n两次，然后不试了' }, { nodeId: 'c', status: 'rejected', summary: '不行…', error: '不行，数字对不上' }, { nodeId: 'd', status: 'blocked', summary: 'x: a', error: 'x: a' }], input = { nodes: [...hands.input.nodes, { id: 'd', task: '写', dependsOn: 'a' }] };   // a model can write one name where a list belongs
  const one = team(two.rowOf({ role: 'assistant', segments: [{ id: '1', type: 'tool', toolCallId: 'o', name: 'orchestrate_agents', status: 'done' }, { id: '2', type: 'workflow', workflowId: 'run', status: 'error', nodeCount: 3 }], toolCalls: [{ id: 'o', name: 'orchestrate_agents', input, result: envelope(nodes) }] }));
  assert.deepEqual(inside(one).map(card).map(({ words, why, open }) => [words, why, open]), [['我猜是 42', '没有用工具', true], ['网断了 两次', undefined, true], ['不行…', undefined, true], [t('chat.subagent.blockedBy', { names: '查a' }), undefined, true]]);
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

test('replacing the row preserves helper card states and focus on the nested tool step', async () => {
  const open = { type: 'HERE', does(row) { const [a, b] = inside(team(row)); a.open = true; click(a); b.open = false; click(b); a.querySelector('.tool-card summary').focus(); } };
  const { carryOver } = await two.page.load('turn-row.js'), { row, message } = await two.turn([crew('start'), helper('a'), { ...uses('x'), subagentId: 'a' }, { ...gets('x'), subagentId: 'a' }, helped('a'), helper('b'), helped('b', { ok: false }), crew('end', { status: 'partial', succeeded: 1, failed: 1 }), says('好'), open]);
  assert.equal(document.activeElement, inside(team(row))[0].querySelector('.tool-card summary'));
  const fresh = two.rowOf(message); row.after(fresh); carryOver([row])([fresh])(); const cards = inside(team(fresh));
  assert.deepEqual([cards.map(node => node.open), document.activeElement === cards[0].querySelector('.tool-card summary')], [[true, false], true]); fresh.remove();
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
