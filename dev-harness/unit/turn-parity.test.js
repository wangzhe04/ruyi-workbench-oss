'use strict';
// A turn looks the same while it runs, up to its end, as when its thread is opened again. The same events go to the real page
// modules one by one, and through the real 02c and 10b into the message that is drawn from the thread (lib/two-drawings.js).
//
// At the end the page reads the thread, and the row of the turn becomes the stored answer (turn-row.js). KNOWN holds what still differs
// then, with the reason. The list may only get shorter: a line that is no longer true turns this red as well, and MOST is lowered with it.
// `for good` is what stays different on purpose. TOLD_LATER is what changes on the screen in that moment.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings, outline, difference, withoutNote } = require('../lib/two-drawings');

let two;
before(async () => { two = await openTwoDrawings(); });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text });
const uses = (id, name = 'file_read', batchId = id) => ({ type: 'tool_use', id, name, input: { path: id }, batchId }), gets = (id, content = 'ok', isError = false) => ({ type: 'tool_result', id, content, isError });
const STOP = { type: 'STOP' }, CUT = { type: 'CUT' }, AWAY = { type: 'AWAY' };
const WHO = { task: '查资料', roleLabel: '研究员', model: 'm1' };
const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', toolTier: 'read', agentKey: 'n1', runId: 'run', ...WHO, ...more });
const helped = (id, more = {}) => ({ type: 'subagent', id, state: 'end', ok: true, resultChars: 2, agentKey: 'n1', runId: 'run', ...WHO, ...more });
const allowed = (id, ...before) => [uses(id, 'file_write'), { type: 'permission_request', requestId: 'p' + id, toolName: 'file_write', tier: 'edit' }, { type: 'permission_decision', requestId: 'p' + id, behavior: 'allow' }, ...before, gets(id)];
const crew = (state, more = {}) => ({ type: 'agent_workflow', state, id: 'run', ...(state === 'start' ? { nodeCount: 1, concurrency: 1 } : {}), ...more });
const ledger = done => ({ type: 'mission', mission: { id: 'm', goal: 'g', milestones: [{ status: 'done' }, { status: done ? 'done' : 'open' }] } });
const NATIVE = { native: true, engine: 'claude', model: undefined, agentKey: undefined, toolTier: '', runId: undefined }, KIMI = { native: true, engine: 'kimi', agentKey: undefined, toolTier: undefined, runId: undefined };
const refused = (text, errorClass, error, result) => [[], { refused: { text, errorClass, error, result } }];

const TURNS = {
  'thinking and an answer': [[thinks('想'), says('好')]],
  'one tool': [[says('看。'), uses('a'), gets('a'), says('好')]],
  'thinking and tools by turns': [[thinks('一'), uses('a'), gets('a'), thinks('二'), uses('b'), gets('b'), thinks('三'), uses('c'), gets('c'), says('好')]],
  'two batches of two tools': [[says('先看。'), uses('a', 'file_read', '1'), uses('b', 'file_read', '1'), gets('a'), gets('b'), uses('c', 'file_read', '2'), uses('d', 'file_read', '2'), gets('c'), gets('d'), says('好')]],
  'a pair of tools, one fails': [[uses('a', 'file_read', '1'), uses('b', 'file_read', '1'), gets('a'), gets('b', 'no', true), says('好')]],
  'back in the thread while a tool runs': [[uses('a'), AWAY, gets('a'), says('好')]],
  'stopped while a tool runs': [[says('我来跑。'), uses('a', 'powershell_run'), STOP], { end: 'stop' }],
  'stopped after a file was written': [[uses('a', 'file_write'), gets('a', { ok: true }), says('写了'), STOP], { end: 'stop' }],
  'stopped before it said a word': [[STOP], { end: 'stop' }],
  'stopped while a helper works': [[helper('s'), STOP], { end: 'stop' }],
  'the connection breaks': [[says('说一半'), CUT, says('说完')]],
  'compaction in the middle of an answer': [[says('前半句'), { type: 'compact', phase: 'completed', beforeTokens: 9000, afterTokens: 3000 }, says('后半句')]],
  'a plan, approved with a note': [[says('PLAN: 做'), { type: 'plan', planId: 'p', markdown: 'PLAN: 做' }, { type: 'plan_decision', planId: 'p', decision: 'approve', note: '先测' }, { type: 'plan_note', text: '先测' }, says('做完')]],
  'a plan that is turned down': [[says('PLAN: 做'), { type: 'plan', planId: 'p', markdown: 'PLAN: 做' }, { type: 'plan_decision', planId: 'p', decision: 'reject', note: '先别改' }]],
  'a second plan in one turn': [[...['p', 'q'].flatMap(id => [says('PLAN: ' + id), { type: 'plan', planId: id, markdown: 'PLAN: ' + id }, { type: 'plan_decision', planId: id, decision: 'approve' }]), AWAY, says('做完')]],
  'stopped while a plan waits': [[{ type: 'plan', planId: 'p', markdown: 'PLAN: 做' }, STOP, { type: 'plan_decision', planId: 'p', decision: 'reject', note: 'turn stopped' }], { end: 'stop' }],
  'a permission that is refused with a reason': [[{ type: 'permission_request', requestId: 'r', toolName: 'file_write', tier: 'edit' }, { type: 'permission_decision', requestId: 'r', behavior: 'deny', message: 'turn disconnected' }, says('好')]],
  'a permission between long stretches': [[...['a', 'b', 'c'].flatMap(id => [thinks('想' + id), uses(id), gets(id)]), thinks('想w'), ...allowed('w'), ...['d', 'e', 'f'].flatMap(id => [thinks('想' + id), uses(id), gets(id)]), says('好')]],
  'steps, a permission, then thoughts and steps': [[uses('a', 'file_read', '1'), uses('b', 'file_read', '1'), ...allowed('w', gets('a'), gets('b')), ...['c', 'd', 'e'].flatMap(id => [thinks('想' + id), uses(id), gets(id)]), says('好')]],
  'a question': [[{ type: 'ask_user', questionId: 'q', questions: [{ id: '1', question: '哪个?' }] }, { type: 'question_answer', questionId: 'q', ok: true, summary: '左边' }, says('好')]],
  'a native answer awaiting delivery': [[{ type: 'ask_user', questionId: 'q', questions: [{ question: '哪个?' }] }, { type: 'question_answer', questionId: 'q', ok: true, pendingDelivery: true, summary: '左边' }]],
  'a helper': [[helper('s'), { ...uses('x'), subagentId: 's' }, { ...gets('x'), subagentId: 's' }, helped('s', { result: '结论' }), says('好')]],
  'a helper that fails': [[helper('s', { roleClamped: 'read' }), helped('s', { ok: false, result: '网断了', roleClamped: 'read' }), says('好')]],
  'a helper of Kimi Code': [[helper('s', KIMI), helped('s', { ...KIMI, result: '结论' }), says('好')]],
  'a helper of Kimi Code that goes into the background': [[thinks('一'), helper('s', KIMI), { ...helper('s', KIMI), state: 'background' }, thinks('二'), says('先走了')]],
  'a helper that waits for another': [[helper('s'), helped('s', { result: '结论' }), helper('w', { agentKey: 'n2', task: '写', roleLabel: '', dependsOn: ['n1'] }), helped('w', { agentKey: 'n2', result: '稿' }), helper('z', { agentKey: 'n3', dependsOn: ['n2', 'n9'] }), helped('z', { agentKey: 'n3' }), says('好')]],
  'a helper of Claude Code': [[helper('s', NATIVE), helped('s', { ...NATIVE, result: '结论' }), says('好')], { nativeAgents: [{ toolUseId: 's', ok: true, task: '查资料', roleLabel: '研究员', result: '结论', resultChars: 2 }] }],
  'a team of helpers': [[uses('o', 'orchestrate_agents'), crew('start'), helper('s'), helped('s', { result: '结论' }), crew('end', { status: 'succeeded', succeeded: 1, failed: 0 }),
    gets('o', { ok: true, kind: 'agent_envelope', runId: 'run', nodes: [{ nodeId: 'n1', status: 'succeeded', role: '研究员', summary: '结论' }] }), says('好')]],
  'a team that is stopped at work': [[uses('o', 'orchestrate_agents'), crew('start', { nodeCount: 2 }), helper('s'), helped('s', { result: '结论' }), helper('w', { agentKey: 'n2' }), STOP], { end: 'stop' }],
  'a team of which one fails and one never begins': [[uses('o', 'orchestrate_agents'), crew('start', { nodeCount: 3 }), helper('s'), helped('s', { result: '结论' }), helper('w', { agentKey: 'n2', task: '写' }), helped('w', { agentKey: 'n2', ok: false, result: '网断了' }), crew('end', { status: 'partial', succeeded: 1, failed: 2 }),
    gets('o', { ok: true, kind: 'agent_envelope', runId: 'run', nodes: [{ nodeId: 'n1', status: 'succeeded', role: '研究员', summary: '结', artifacts: ['a.md'] }, { nodeId: 'n2', status: 'failed', error: '网断了' }, { nodeId: 'n3', status: 'blocked', role: '校对', error: '前面的没做完' }] }), says('好')]],
  'a team whose run ends as stopped before the turn does': [[uses('o', 'orchestrate_agents'), crew('start', { nodeCount: 2 }), helper('s'), helped('s', { result: '结论' }), helper('w', { agentKey: 'n2' }), helped('w', { agentKey: 'n2', ok: false, interrupted: true, result: 'workflow_stopped' }),
    crew('node_end', { nodeId: 'n2', status: 'failed', error: 'workflow_stopped' }), crew('end', { status: 'stopped', succeeded: 1, failed: 1 }), STOP], { end: 'stop' }],
  'a team that does not take what one brought, and sends another again': [[uses('o', 'orchestrate_agents'), crew('start', { nodeCount: 2 }), helper('s'), helped('s', { result: '结论' }), crew('node_end', { nodeId: 'n1', status: 'failed', error: '没有用工具' }), helper('w', { agentKey: 'n2' }), helped('w', { agentKey: 'n2', result: '头一次' }), crew('node_retry', { nodeId: 'n2', attempt: 1, maxRetries: 2 }), helper('v', { agentKey: 'n2' }), helped('v', { agentKey: 'n2', result: '第二次' }),
    crew('node_end', { nodeId: 'n2', status: 'succeeded' }), crew('end', { status: 'partial', succeeded: 1, failed: 1 }), gets('o', { ok: false, kind: 'agent_envelope', runId: 'run', status: 'partial', nodes: [{ nodeId: 'n1', status: 'failed', summary: '结论', error: '没有用工具' }, { nodeId: 'n2', status: 'succeeded', summary: '第二次', artifacts: ['a.md'] }] }), says('好')]],
  'a team that works while the turn goes on': [[uses('o', 'orchestrate_agents'), crew('start', { background: true, nodeCount: 2 }), gets('o', { ok: true, accepted: true, runId: 'run' }), thinks('一'), helper('s', { background: true }), thinks('二'), uses('a'), gets('a'), helped('s', { background: true, result: '结论' }), helper('w', { background: true, agentKey: 'n2' }), uses('b'), gets('b'), crew('node_end', { background: true, nodeId: 'n1', status: 'succeeded' }), says('先走了')]],
  'a team that is heard of again in a later turn': [[says('前半'), crew('node_end', { background: true, nodeId: 'n1', status: 'succeeded' }), says('后半'), crew('end', { background: true, status: 'succeeded', succeeded: 2, failed: 0 })]],
  'an agent of Claude Code that was only started': [[helper('s', NATIVE), helped('s', { ...NATIVE, result: 'Async agent launched successfully.', resultChars: 34 })], { nativeAgents: [{ toolUseId: 's', ok: true, task: '查资料', roleLabel: '研究员', result: 'Async agent launched successfully.', resultChars: 34 }] }],
  'an agent of Claude Code that was cut off': [[helper('s', NATIVE), helped('s', { ...NATIVE, ok: false, interrupted: true, resultChars: 0 })], { nativeAgents: [{ toolUseId: 's', ok: false, interrupted: true, task: '查资料', roleLabel: '研究员', result: '', resultChars: 0 }] }],
  'a team in the background': [[uses('o', 'orchestrate_agents'), crew('start', { background: true }), gets('o', { ok: true, accepted: true, runId: 'run' }), helper('s', { background: true }), says('先走了')]],
  'the task ledger between two thoughts': [[ledger(false), thinks('想一'), ledger(true), thinks('想二'), says('好')]],
  'the person says something in between': [[says('做'), { type: 'steered', text: '快点' }, says('好')]],
  'the provider refuses': [[says('我看看。')], { end: 'fail', error: 'HTTP 401: {"error":{"message":"bad key"}}', errorClass: 'provider_misconfigured' }],
  'it fails after a file was written': [[uses('a', 'file_write'), gets('a', { ok: true })], { end: 'fail', error: 'HTTP 502: upstream', errorClass: 'provider_error' }],
  'it fails while a tool runs': [[says('我来跑。'), uses('a', 'powershell_run')], { end: 'fail', error: 'HTTP 502: upstream', errorClass: 'provider_error' }],
  'it fails while the last of four tools runs': [[...['a', 'b', 'c'].flatMap(id => [uses(id), gets(id)]), says('再来。'), uses('d')], { end: 'fail', error: 'HTTP 502: upstream', errorClass: 'provider_error' }],
  'it fails, and nobody knows what kind of failure it is': [[says('我看看。')], { end: 'fail', error: 'boom' }],
  'what was asked for was not used': [[says('做好了。')], { end: 'fail', error: '交办未完成，缺少成功使用记录：x', errorClass: 'tool_error' }],
  'it falls silent while a tool runs': [[says('我来跑。'), uses('a', 'powershell_run')], { end: 'stop', idleMs: 600000, errorClass: 'idle_timeout' }],
  'the stop key ends it while a tool runs': [[says('我来跑。'), uses('a', 'powershell_run')], { end: 'stop', stoppedBy: 'key' }],
  'it goes round in circles and is ended': [[uses('a'), gets('a'), says('⚠ 检测到重复调用，已停止本轮。')], { errorClass: 'tool_loop' }],
  'a command-line engine fails': [[says('我看看。')], { end: 'fail', error: 'boom', errorClass: 'claude_cli_error', exitCode: 1 }],
  'a command-line engine prints why, and says nothing': [[], { end: 'fail', printed: 'Please run /login first.', error: 'exit 1', errorClass: 'claude_cli_error', exitCode: 1 }],
  'a command-line engine only prints': [[], { printed: 'Claude Code CLI wrote only stderr:\nold version' }],
  'no program': refused('未检测到 Claude Code CLI。', 'cli_missing', 'Claude Code CLI not found', { reason: 'claude_not_found', code: 'cli-missing' }),
  'the provider is not set up': refused('还没有选定模型。', 'provider_misconfigured', 'no model is selected for this provider', { reason: 'provider_misconfigured', errorClass: 'provider_misconfigured' }),
  'nothing said': [[]],
  'the tokens': [[{ type: 'usage', usage: { input_tokens: 10, output_tokens: 5 } }, says('好')], { usage: { usage: { input_tokens: 10, output_tokens: 5 } } }],
};

// Once the page has read the thread. '-' only in the row of the turn, '+' only in the thread that is opened again.
const KNOWN = {};
const MOST = 0;
// What changes before his eyes when the page has read the thread at the end of the turn: the page did not know it a moment earlier.
const TOLD_LATER = {
  'stopped after a file was written': ['what has changed is known once the server has finished', ['+ turn-summary: files changed']],
  'the connection breaks': ['the page heard only a part', ['- bubble: 说一半', '- msg-error: the connection broke', '+ bubble: 说一半说完']],
  'the person says something in between': ['the badge confirms that it was handed over, while the turn runs', ['- turn-segment: ✓ 已注入快点', '+ turn-segment: 插话快点']],
};

test('every turn: at its end and drawn from the thread', async t => {
  assert.ok(Object.keys(KNOWN).length <= MOST, 'the list only gets shorter');
  for (const list of [KNOWN, TOLD_LATER]) assert.deepEqual(Object.keys(list).filter(name => !TURNS[name]), []);
  for (const [name, [script, options]] of Object.entries(TURNS)) await t.test(name, async () => {
    const { live, before, sameRow, stored, rows, message, folds, row } = await two.turn(script, options);
    assert.ok(live.length && stored.length, 'both drew something');
    const persisted = live.slice();
    if (name === 'a helper') {
      const card = row.querySelector('.subagent-card');
      assert.equal(card.open, false);
      card.open = true;
      assert.equal(card.querySelector('.tool-card .tc-detail')?.querySelectorAll('pre').at(-1).textContent, 'ok');
      // The thread stores the conclusion. The nested step stays in the live row.
      assert.deepEqual(persisted.splice(1, 1), ['  tool file_read [完成] · 1.2s -> ok']);
    }
    assert.deepEqual(difference(persisted, stored), KNOWN[name]?.[1] || []);
    assert.deepEqual(difference(before, live), TOLD_LATER[name]?.[1] || []); assert.ok(sameRow, 'the row in which the turn ran becomes the stored one');
    // The page hears the events that the thread is made of, no more and no fewer. After Stop or a broken connection it hears nothing.
    const heard = two.folded(rows);
    if (!script.some(event => event === STOP || event === CUT)) assert.deepEqual(heard, withoutNote(message.segments));
    // And it folds them itself, into the same segments, under the number that also stands on the answer.
    assert.deepEqual(folds, rows.some(row => row.event.traceId) ? [[message.traceId, heard]] : []);
  });
});

// Nobody tells the stored message how such a helper went on. So it says nothing about it that will be untrue tomorrow.
test('a helper in the background: once its turn is over the card of the team stands for it, unless it had come to its end', async () => {
  const cards = lines => lines.filter(line => /^ *subagent-card/.test(line)), team = [uses('o', 'orchestrate_agents'), crew('start', { background: true, nodeCount: 2 }), gets('o', { ok: true, accepted: true, runId: 'run' })];
  const away = { background: true }, { stored, message } = await two.turn([...team, helper('s', away), helper('w', { ...away, agentKey: 'n2' }), helped('s', { ...away, result: '结论' }), says('先走了')]);
  assert.deepEqual(cards(stored), ['subagent-card (open): 🕸️助手分头做 · 2 个助手已转到后台', '  subagent-card: 🤖查资料✓ 完成 · 2 字结论 · 研究员 · m1']);
  // While the turn runs, a page that comes to it later still sees both at work.
  const running = { ...message, segments: message.segments.map(row => (row.status === 'background' ? { ...row, status: 'running' } : row)) };
  assert.equal(cards(outline(two.drawRunning(running).querySelector('.msg-main'))).length, 3);
  const kimi = await two.turn([helper('s', KIMI), { ...helper('s', KIMI), state: 'background' }, STOP], { end: 'stop' });
  assert.deepEqual([cards(kimi.stored), cards(kimi.live)], Array(2).fill(['subagent-card: 🤖子任务：查资料已转到后台 · 这里没有收到结果 · 研究员 · m1']));
});

test('the page dropped the beginning of a very long turn: it is said, and at the end the whole row is drawn from the thread', async () => {
  const long = Array.from({ length: 11 }, (_, i) => says('段' + i + ' ' + 'x'.repeat(200000)));
  const { before, live, stored, sameRow } = await two.turn([...long, AWAY, says('完')]);
  assert.match(before[0], /^msg-note: /); assert.doesNotMatch(before.join(), /段0 /); assert.match(stored[0], /段0 /);
  assert.deepEqual(live, stored); assert.equal(sameRow, false);
  assert.equal((await two.turn([...long, says('完')])).sameRow, false, 'a shortened log also disqualifies the original row');
  assert.equal((await two.turn([says('短'), AWAY, says('完')])).sameRow, true, 'nothing was dropped');
});

test('one run with several rounds: every answer is folded by itself. What the task driver says between them is in none, and draws nothing in the row that would be gone in the thread', async () => {
  const run = await two.begin(), of = (traceId, ...events) => events.map(event => ({ ...event, traceId })), step = [{ status: 'done' }];
  await run.hear(...of('one', ledger(false), says('一'), uses('a')), ...of('one', { type: 'result', ok: true }), { type: 'mission', state: 'continue', mission: { id: 'm', milestones: step } }, ...of('two', { type: 'meta' }, says('二')));
  assert.deepEqual([...run.turn.live.folds].map(([traceId, fold]) => [traceId, fold.snapshot().map(row => [row.type, row.status, row.text])]),
    [['one', [['mission', 'updated', undefined], ['text', undefined, '一'], ['tool', 'cancelled', undefined]]], ['two', [['text', undefined, '二']]]], 'and the first is finished with its own result');
  const cards = () => run.lines().filter(line => line.startsWith('narrative-state-card')), left = cards(); assert.equal(left.length, 1); assert.match(left[0], /1 \/ 2/, 'as its own round left it');
  await run.hear(...of('two', { type: 'result', ok: true }), { type: 'mission', state: 'budget_exhausted', reason: '自动推进预算已用尽', mission: { id: 'm', milestones: step } }, { type: 'mission', state: 'stuck', mission: { id: 'other', milestones: step } }); assert.deepEqual(cards(), left);
  await run.end();
});

// What a screen reader is given again once the turn is over. The answer was read while it came.
test('the end of a turn, read aloud: nothing that was read before, and no buttons', async () => {
  const { read } = await two.turn([says('看。'), uses('a'), gets('a'), says('好')]);
  assert.deepEqual(read, []);
});

test('a running turn as a snapshot names its helpers and does not carry what they found, nor times', async () => {
  const builder = two.app.createTurnSegmentBuilder(), long = 'x'.repeat(5000);
  builder.consume(uses('a'), 1000); builder.consume(gets('a'), 3500);
  builder.consume(helper('s', { task: 't'.repeat(300) }), 4000); builder.consume(helped('s', { result: long, resultChars: 5000 }), 5000);
  builder.consume(helper('n', NATIVE), 5000); builder.consume(helped('n', { ...NATIVE, result: long }), 5000);
  builder.consume(uses('b'), 6000);
  const { segments, toolCalls } = builder.liveSnapshot(), [tool, found] = segments;
  assert.deepEqual([tool.durationMs, found.result, found.resultTruncated], [undefined, undefined, undefined]);
  assert.deepEqual([found.role, found.model, found.status, found.agentKey, found.workflowId, found.task.length], ['研究员', 'm1', 'done', 'n1', 'run', 200]);
  assert.ok(!JSON.stringify([segments, toolCalls]).includes('xxxx'));
  assert.match(outline(two.drawRunning({ segments, toolCalls }).querySelector('.msg-main'))[1], /^subagent-card: .* · 研究员 · m1$/);
  builder.finalizeAll('stopped', 7000);
  const kept = builder.snapshot();
  assert.deepEqual(kept.map(row => [row.status, row.durationMs, row.result?.length, row.resultTruncated]), [['done', 2500, undefined, undefined], ['done', undefined, 4000, true], ['done', undefined, undefined, undefined], ['cancelled', 1000, undefined, undefined]]);
  // Without a time there is no time, not 0 seconds.
  const quiet = two.app.createTurnSegmentBuilder(); quiet.consume(uses('a')); quiet.consume(gets('a'));
  assert.ok(!('durationMs' in quiet.snapshot()[0]));
});

test('chats of before look as they did', () => {
  const call = i => ({ id: 'c' + i, name: 'file_read', input: { path: 'p' + i }, result: 'ok' }), old = (count, more = {}) => ({ role: 'assistant', content: '好', thinking: '想', toolCalls: Array.from({ length: count }, (_, i) => call(i)), ...more });
  const tool = 'tool file_read [完成]  -> ok', head = ['thinking: 思考 · 1 字 | 想', 'bubble: 好'];
  assert.deepEqual(two.drawStored(old(2)), [...head, tool, tool]);
  assert.deepEqual(two.drawStored(old(3)), [...head, tool, tool, tool]);
  assert.deepEqual(two.drawStored(old(5)), [...head, 'tool-group: ▸5 个工具调用', ...Array(5).fill('  ' + tool)]);
  assert.deepEqual(two.drawStored(old(1, { toolCalls: [{ id: 'g', name: 'Agent', input: {}, result: 'x' }], nativeAgents: [{ toolUseId: 'g', ok: true, task: '查', result: '结论' }] })),
    [...head, 'subagent-card: 🤖子任务：查✓ 完成 · Claude 原生', '  sa-result: 子任务结论结论复制⋯仅本次复制明文']);
  // A helper of which only the number was kept is not drawn, and does not cut a thought in two.
  assert.deepEqual(two.drawStored({ role: 'assistant', segments: [{ id: '1', type: 'thinking', text: '一' }, { id: '2', type: 'subagent', toolCallId: 's', status: 'done' }, { id: '3', type: 'thinking', text: '二' }] }), ['thinking: 思考 · 2 字 | 一二']);
  assert.deepEqual(two.drawStored({ role: 'assistant', content: '未检测到 CLI。', source: 'fallback', segments: [{ id: '1', type: 'text', text: '未检测到 CLI。' }] }), ['bubble: 未检测到 CLI。']);
});

// A finished motion with a conclusion under its card once took the whole thread off the page: nothing of it could be drawn any more.
test('a job with conclusions is drawn, while it runs and after it is stored, and the answer after it as well', async () => {
  const receipt = { ok: true, rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', run: 'a'.repeat(32), state: 'done', operation: 'motion_scene',
    artifacts: [{ role: 'master', type: 'motion.clip', joints: 77, frames: 60 }], checks: [], findings: [{ code: 'score', status: 'measured', value: 82 }] } };
  const { live, stored } = await two.turn([uses('a', 'toolbox_kimodo__motion_scene'), gets('a', receipt), says('动作做好了')], { end: 'ok' });
  for (const lines of [live, stored]) { assert.ok(lines.some(line => line.includes('motion_scene')), lines.join('\n')); assert.ok(lines.some(line => line.includes('动作做好了')), lines.join('\n')); }
});

test('a provider stopped before the first tool returned leaves a step without toolCalls', async () => {
  const { message, stored } = await two.turn([{ type: 'assistant_delta', text: '看看' },
    { type: 'tool_use', id: 'a', name: 'file_read', input: {} }, { type: 'STOP' }], { end: 'stop', toolCalls: [] });
  assert.ok(!Object.hasOwn(message, 'toolCalls'));
  assert.ok(two.rowOf(message).querySelector('.turn-stopped-resume'));
  assert.match(stored.join(), /看看.*file_read \[已停止\]/);
  assert.deepEqual(two.drawStored({ ...message, toolCalls: {} }, { readonly: true, reading: true }), stored);
});

test('a broken row leaves a sentence between its neighbours in the transcript', async () => {
  const { createThreadTranscript } = await two.page.load('thread-transcript.js');
  const host = document.createElement('div'), session = { id: 'x', messages: [
    { role: 'user', content: '之前' }, null, { role: 'assistant', content: '中间', toolCalls: [null] }, { role: 'assistant', content: '之后' },
  ] };
  createThreadTranscript(two).paint(host, session);
  assert.match(host.textContent, /之前.*这条消息无法显示。.*这条消息无法显示。中间.*之后/);
  assert.ok(host.children[1].dataset.messageKey && host.children[1].dataset.renderSignature);
});

// What was put in and not certainly read (05b) stands by itself and says so. What the answer has heard stands in the answer, once.
test('a message that was not delivered stands in the thread and says so, as long as no turn runs', async () => {
  const { createThreadTranscript } = await two.page.load('thread-transcript.js'), host = document.createElement('div'), seq = { turnSeq: 1 };
  const put = (content, more) => ({ role: 'user', content, steered: true, ...seq, ...more }), answer = (...said) => ({ role: 'assistant', content: '好', ...seq, segments: [{ id: '1', type: 'text', text: '做' }, ...said.map((text, i) => ({ id: 's' + i, type: 'steer', text })), { id: '9', type: 'text', text: '好' }] });
  const session = { id: 'x', turnSeq: 1, messages: [{ role: 'user', content: '写报告', ...seq }, put('读到的'), put('没读到的', { unheard: true }), put('说不准的', { unheard: 'maybe' }), put('后来读到的', { heardIn: 2 }), answer('读到的')] };
  const view = createThreadTranscript(two), rows = options => { view.paint(host, session, options); return [...host.children].filter(row => row.matches('.message')).map(row => row.textContent); }, times = (list, word) => list.join('\n').split(word).length - 1;
  let shown = rows(); assert.equal(shown.length, 5);
  assert.match(shown[1], /没读到的.*没有送到，下次发消息时会一起发过去。/); assert.match(shown[2], /说不准的.*不确定有没有送到，下次发消息时会再发一次，并说明可能重复。/); assert.match(shown[3], /后来读到的/); assert.doesNotMatch(shown[3] + shown[4], /送到/);
  assert.match(shown[4], /做.*读到的.*好/); for (const word of ['写报告', '没读到的', '说不准的', '后来读到的']) assert.equal(times(shown, word), 1, word);
  shown = rows({ running: true }); assert.equal(times(shown, '送到'), 0, 'while a turn runs nobody can say so'); assert.equal(times(rows(), '送到'), 2, 'and afterwards it says so again');
  // The next turn has read it: the thread comes anew from the server.
  session.messages = structuredClone(session.messages); delete session.messages[2].unheard; session.messages[2].heardIn = 2; shown = rows(); assert.deepEqual([shown.length, times(shown, '送到')], [5, 1]);
  // The same words twice, one of them read. And a thread of an older version, whose answer has the sentence though it was read later.
  session.messages = [put('快点'), put('快点', { unheard: true }), answer('快点')]; shown = rows(); assert.deepEqual([shown.length, times(shown, '快点'), times(shown, '没有送到')], [2, 2, 1]);
  session.messages = [put('快点', { heardIn: 2 }), answer('快点')]; assert.equal(times(rows(), '快点'), 1);
  session.messages = [put('快点', { unheard: true }), put('快点', { unheard: true }), answer('快点')]; assert.equal(times(rows(), '快点'), 2);
  const question = { type: 'question', questionId: 'q', questions: [{ question: '哪个?' }], status: 'unconfirmed' };
  session.messages = [put('左边', { nativeQuestionId: 'q', unheard: 'maybe' }), { ...answer('其他'), segments: [question] }];
  shown = rows(); assert.match(shown[0], /左边.*不会自动重发/); assert.match(shown[1], /尚未确认送达/); assert.doesNotMatch(shown[1], /已回答/);
});

test('"Retry" on the card of a failure sends the message of the turn, not what was put in after it', async () => {
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), box = document.getElementById('messages') || two.page.add('div', 'messages'), sent = [], before = [...box.children];
  const row = (name, steered) => { const node = document.createElement('div'), button = document.createElement('button'); node.className = 'message user'; if (steered) node.dataset.steered = 'true'; button.dataset.act = 'retry'; button.onclick = () => sent.push(name); node.append(button); return node; };
  box.replaceChildren(row('earlier'), row('the message'), row('put in', true));
  try { createSessionExperienceDomain({}).errorCard('network_down', 'terminated', false, {}).querySelector('[data-act="retry"]').click(); } finally { box.replaceChildren(...before); }
  assert.deepEqual(sent, ['the message']);
});
