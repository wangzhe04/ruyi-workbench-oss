'use strict';
// What a person sees of a turn while it runs, and what the page does at its end. The real page modules hear the events
// (lib/two-drawings.js) and the page is looked at: how the modules are written, and which function does what, is none of this
// file's business. unit/turn-parity.test.js compares the end of a turn with its thread that is opened again.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings } = require('../lib/two-drawings');
const { tick } = require('../lib/page-dom');

const told = {}, tell = (name, answer) => (...args) => { (told[name] ||= []).push(args); return answer; };
let two, t, tCount, provider = true;
const actions = message => { const bar = document.createElement('div'); bar.className = 'msg-actions'; bar.dataset.turn = String(message.turnSeq ?? 'none'); return bar; };
before(async () => {
  two = await openTwoDrawings({ openThreadBatch: tell('openThreadBatch'), renderMarkdown: text => { told.parsed?.push(text); return String(text); }, given: { msgActions: actions }, isProviderMode: () => provider,
    ...Object.fromEntries(['showBackgroundShell', 'renderContextMeter', 'maybeScrollToBottom', 'scrollMessagesToBottom', 'showAskUserModal', 'refreshToolPane', 'renderStepBar', 'wbNativeClaudeOnSubagent', 'setComposerHint'].map(name => [name, tell(name)])),
    restoreMemoryProposalCard: tell('restoreMemoryProposalCard', Promise.resolve()),
    errorCard: (...args) => { tell('errorCard')(...args); return document.createElement('aside'); } });
  t = two.t; ({ tCount } = await two.page.load('i18n.js'));
});
beforeEach(() => { for (const name of Object.keys(told)) delete told[name]; told.parsed = []; });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text });
const uses = (id, batchId = id, more = {}) => ({ type: 'tool_use', id, name: 'file_read', input: { path: id }, batchId, ...more }), gets = (id, content = 'ok', isError = false, more = {}) => ({ type: 'tool_result', id, content, isError, ...more });
const helper = (id, more = {}) => ({ type: 'subagent', id, state: 'start', task: '查资料', toolTier: 'read', ...more });
const all = (run, selector) => run.row.querySelectorAll(selector), one = (run, selector) => run.row.querySelector(selector);
const elsewhere = () => { const held = two.state.currentSession; two.state.currentSession = { id: 'sess_other', messages: [], turnSeq: 0 }; return held; };

test('replay keeps two identical interjections in their original places', async () => {
  const again = { type: 'steered', text: '再试' };
  const { live } = await two.turn([again, says('试过了'), { ...again, after: 3000 }, { type: 'AWAY' }]);
  assert.deepEqual(live.slice(0, 3).map(line => line.split(' ')[0]), ['turn-segment:', 'bubble:', 'turn-segment:']);
});

test('parent and two helpers can all use call_1 without sharing progress, results or timers', async () => {
  const id = 'call_1', a = { subagentId: 'a' }, b = { subagentId: 'b' };
  const run = await two.begin(uses(id, id, { name: 'orchestrate_agents' })), { live } = run.turn;
  const cards = () => [...live.toolCards.values()], parent = cards()[0];
  await run.hear(helper('a'), uses(id, id, a));
  const first = cards().at(-1);
  try {
    await run.hear(helper('b'), uses(id, id, b), { type: 'tool_progress', id, ...a, elapsedMs: 23000 });
    assert.equal(first.dur.textContent, '· 23s');
    await run.hear(gets(id, 'A', false, a), gets(id, 'B', true, b));
    assert.equal(live.steps.all[0].status, 'running');
    await run.hear(gets(id, 'parent'));
    assert.deepEqual(cards().map(card => card.resPre.textContent), ['parent', 'A', 'B']);
    assert.equal(live.steps.all[0].status, 'done');
    assert.ok(cards().every(card => !card.durationTimer));
  } finally {
    await run.end();
    for (const card of [parent, first]) clearInterval(card.durationTimer);
  }
});

test('an answer that grows is only added to. It is read as Markdown once, when its stretch is over, and never when it is very long', async () => {
  const run = await two.begin(says('第一')), bubble = one(run, '.bubble'), words = bubble.lastChild;
  assert.equal(run.row.closest('.message').tagName, 'ARTICLE');
  assert.ok(bubble.classList.contains('stream-cursor'));
  await run.hear(says('、第二')); await run.hear(says('、第三'));
  assert.deepEqual([bubble.textContent, bubble.lastChild === words, told.parsed], ['第一、第二、第三', true, []]);
  await run.hear(uses('a'), gets('a'));
  assert.deepEqual([told.parsed, bubble.classList.contains('stream-cursor')], [['第一、第二、第三'], false]);
  await run.hear(says('x'.repeat(48001))); await run.end();
  assert.deepEqual([told.parsed.length, all(run, '.bubble').at(-1).textContent.length, all(run, '.bubble').at(-1).classList.contains('plain')], [1, 48001, true]);
});

test('thoughts are written once for each picture, into one panel, until something new happens', async () => {
  const run = await two.begin(thinks('一')), panel = one(run, '.thinking'), body = one(run, '.think-body');
  assert.deepEqual([panel.open, one(run, '.thinking-label').textContent, !!one(run, '.thinking-icon .icon-trace')], [true, t('chat.thinkingLive'), true]);
  run.now(thinks('二'), { type: 'context_estimate', contextTokens: 1 }, { type: 'usage' }, thinks('三'));
  assert.equal(body.textContent, '一', 'not for each piece'); await tick(2); assert.equal(body.textContent, '一二三');
  await run.hear(helper('late', { background: true }), thinks('四'), uses('x', 'x', { subagentId: 'late' }), thinks('五'));
  assert.deepEqual([all(run, '.thinking').length, body.textContent], [1, '一二三四五'], 'helpers in the background do not cut a thought in two');
  await run.hear(uses('a'));
  assert.deepEqual([panel.open, one(run, '.thinking-label').textContent], [false, '思考 · 5 字']);
  await run.hear(gets('a'), thinks('六')); assert.equal(all(run, '.thinking').length, 2);
  await run.end();
});

test('a tool that works stays in sight, what is done folds up, and nothing opens by itself', async () => {
  const run = await two.begin(uses('a', '1'), uses('b', '1')), group = '.tool-group';
  await run.hear(gets('a')); assert.equal(all(run, group).length, 0, 'b still works');
  await run.hear(gets('b')); assert.deepEqual([all(run, `${group} .tool-card`).length, one(run, `${group} .tg-label`).textContent, one(run, group).open], [2, tCount('tool.group.completed', 2), false]);
  await run.hear(uses('c'), gets('c'), uses('d')); assert.equal(all(run, `${group} .tool-card`).length, 3, 'c lies with them, and d works');
  await run.hear(gets('d')); assert.equal(all(run, `${group} .tool-card`).length, 4);
  await run.hear(uses('e'), gets('e', 'no', true)); const failed = all(run, '.tool-card').at(-1);
  assert.deepEqual([failed.closest(group), failed.open, failed.querySelector('.tc-status').textContent], [null, false, t('status.error')]);
  await run.end();
});

test('a long run of thoughts and tools becomes one line while it still goes on, the newest step stays outside', async () => {
  const run = await two.begin(...[1, 2, 3].flatMap(i => [thinks('想' + i), uses('t' + i), gets('t' + i)]), thinks('还在想')), fold = one(run, '.narrative-process-group');
  assert.ok(fold); assert.deepEqual([fold.open, fold.querySelectorAll('.thinking').length, fold.querySelectorAll('.tool-card').length], [false, 3, 3]);
  assert.equal(all(run, '.thinking').at(-1).closest('.narrative-process-group'), null);
  await run.end();
});

test('the clock of a tool goes while it works, and stops with it. A tool whose result never came does not go on for ever', async t2 => {
  const going = new Set(), real = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval }; t2.after(() => Object.assign(globalThis, real));
  globalThis.setInterval = (...args) => { const id = real.setInterval(...args); going.add(id); return id; }; globalThis.clearInterval = id => { going.delete(id); real.clearInterval(id); };
  const run = await two.begin(uses('a')); assert.equal(going.size, 1);
  await run.hear({ type: 'tool_progress', id: 'a', elapsedMs: 61000 }); assert.equal(one(run, '.tc-dur').textContent, '· 61s', 'the clock of the server counts');
  await run.hear({ type: 'tool_progress', id: 'a', elapsedMs: 90000, state: 'budget_soft', warnMs: 90000 }); assert.equal(one(run, '.tc-status').textContent, t('turnActivity.tool.budgetSoft', { p1: 90 }));
  await run.hear({ type: 'tool_progress', id: 'a', elapsedMs: 120000, state: 'budget_hard', deadlineMs: 120000 }); assert.equal(one(run, '.tc-status').textContent, t('turnActivity.tool.budgetHard', { p1: 120 }));
  await run.hear(gets('a')); assert.equal(going.size, 0);
  await run.hear(uses('b')); assert.equal(going.size, 1); await run.end();
  const lost = all(run, '.tool-card').at(-1); assert.equal(going.size, 0);
  assert.deepEqual([lost.querySelector('.tc-status').textContent, lost.querySelectorAll('.running').length], [t('status.stopped'), 0]); assert.match(lost.textContent, new RegExp(t('chat.toolResultMissing')));
});

test('back in a thread whose turn runs: everything is there once, in one piece, and it goes on', async () => {
  const ask = id => ({ type: 'ask_user', questionId: id, questions: [{ id: '1', question: '哪个?' }] }), of = event => ({ ...event, traceId: 'r' });
  const run = await two.begin(...[says('一'), says('二'), uses('a'), gets('a'), ask('answered'), { type: 'question_answer', questionId: 'answered', ok: true, summary: '左边' }, ask('open'), says('三')].map(of)), held = elsewhere(), asked = told.showAskUserModal.length;
  const folded = () => run.turn.live.folds.get('r').snapshot().map(({ durationMs, ...row }) => row), before = folded();
  run.turn.answeredQuestions.add('answered');
  // Meanwhile: nothing is drawn into the other thread, but a question is shown at once.
  run.box.replaceChildren(); await run.hear(of(says('四')), of(ask('new')));
  assert.deepEqual([run.box.children.length, told.showAskUserModal.slice(asked).map(row => [row[0], row[2]])], [0, [['new', 'sess_runs']]]);
  const empty = document.createElement('div'); empty.className = 'empty-state'; run.box.append(empty);
  two.state.currentSession = held; told.parsed.length = 0; told.showAskUserModal = []; told.maybeScrollToBottom = []; two.runtime.mountActiveTurn('sess_runs');
  assert.equal(told.maybeScrollToBottom.length, 1, 'it goes to the end once, not with every event: each time the page is laid out');
  assert.deepEqual([run.box.querySelectorAll('.empty-state').length, run.box.querySelectorAll('.message.user').length, run.box.querySelectorAll('.message.assistant').length], [0, 1, 1]);
  assert.deepEqual([told.parsed, told.showAskUserModal.map(row => row[0])], [['一二', '三四'], ['open', 'new']], 'one stretch is one text, a question that has its answer is not asked again');
  assert.deepEqual(all(run, '.narrative-question').map(node => node.querySelector('.narrative-state-pill').textContent), ['answered', 'pending', 'pending'].map(state => t('narrative.status.' + state)), 'but it stands where it was, with its answer');
  assert.match(one(run, '.narrative-question').textContent, /左边/);
  assert.deepEqual(folded(), [...before.slice(0, -1), { ...before.at(-1), text: '三四' }, { id: 'segment-6', type: 'question', questionId: 'new', questions: ask('new').questions, status: 'pending' }], 'nothing is missing in what the turn is made of');
  await run.hear(says('五')); assert.ok(all(run, '.bubble').at(-1).classList.contains('stream-cursor')); assert.equal(all(run, '.bubble').at(-1).textContent, '五');
  two.runtime.mountActiveTurn('sess_runs'); assert.equal(run.box.querySelectorAll('.message.assistant').length, 1, 'it stands there already');
  // Once the sentence of the person stands in the thread, the thread draws it.
  run.box.replaceChildren(); two.state.currentSession = { ...held, messages: [{ role: 'user', content: 'Go.', turnSeq: 1 }] }; two.runtime.mountActiveTurn('sess_runs');
  assert.equal(run.box.querySelectorAll('.message.user').length, 0);
  // A hundred pieces of one stretch are read once each and drawn in one go, not one after the other.
  run.now(...Array(100).fill(says('x'))); run.box.replaceChildren(); const { parse } = JSON, { eventLines } = run.turn; let read = 0;
  JSON.parse = (...args) => { read += 1; return parse(...args); }; try { two.runtime.mountActiveTurn('sess_runs'); } finally { JSON.parse = parse; }
  assert.ok(eventLines.length > 100 && read < eventLines.length + 50, `${read} times for ${eventLines.length} lines`);
  await run.end();
});

test('a page that forgets the beginning of a very long turn does not move what it keeps', () => {
  const turn = { eventLines: [], eventTimes: [], eventHead: 0, eventChars: 0 }, line = 'x'.repeat(100000);
  turn.eventLines.shift = turn.eventLines.splice = () => { throw new Error('every line is moved'); };
  for (let i = 0; i < 25; i++) two.runtime.followed.rememberTurnLine(turn, line);
  assert.deepEqual([turn.eventHead, turn.eventLines.length, turn.eventChars, turn.shortened], [5, 25, 2000000, true]);
});

test('what a helper does stands on its own card and nowhere else', async () => {
  const run = await two.begin(helper('s'), uses('x', 'x', { subagentId: 's' }), uses('y', 'y', { subagentId: 'gone' })), status = () => one(run, '.sa-status').textContent, meter = (told.renderContextMeter || []).length;
  assert.deepEqual([all(run, '.tool-card').length, all(run, '.subagent-card .tool-card').length], [1, 1]);
  for (const [event, words] of [
    [{ type: 'subagent_progress', subagentId: 's', chars: 12 }, t('chat.subagent.generating', { chars: 12 })],
    [{ type: 'subagent_no_progress', subagentId: 's', count: 3 }, t('turnActivity.subagent.stalled', { p1: 3 })],
    [{ type: 'adaptive_tool_budget', subagentId: 's', previousLimit: 10, nextLimit: 20 }, t('turnActivity.subagent.budget', { p1: 10, p2: 20 })],
    [{ type: 'compact', subagentId: 's', phase: 'completed', afterTokens: 5, beforeTokens: 9 }, t('chat.agentCompacted')],
    [{ type: 'compact', subagentId: 's', phase: 'failed' }, t('chat.agentCompactFailed')],
  ]) { await run.hear(event); assert.ok(status().startsWith(words), status()); }
  assert.deepEqual([all(run, '.msg-note, .msg-error').length, (told.renderContextMeter || []).length], [0, meter], 'its compaction is not the one of the turn');
  await run.hear(helper('s', { state: 'end', ok: true, resultChars: 2 })); const done = status(); await run.hear({ type: 'compact', subagentId: 's', phase: 'failed' }, { type: 'subagent_progress', subagentId: 's', chars: 99 }); assert.equal(status(), done, 'once it has come to its end, that is what its card says');
  await run.hear(helper('b', { background: true })); assert.ok(all(run, '.subagent-card').at(-1).classList.contains('sa-background'));
  assert.deepEqual(told.wbNativeClaudeOnSubagent.at(-1).slice(1), ['sess_runs'], 'the page about the team hears it as well');
  await run.end();
});

test('an agent of Claude Code that was only started is not said to be done; one that answered shows its answer', async () => {
  const native = { native: true, engine: 'claude' }, ends = result => ({ type: 'subagent', id: 's', state: 'end', ok: true, resultChars: result.length, result, ...native });
  // What the page takes for a receipt and what the server does (04) is one function. An answer can speak of all that stands in a receipt.
  const { nativeClaudeAgentResultInfo } = two.app, foot = '\nagentId: a9ba7d1 (for resuming to continue this agent\'s work if needed)';
  assert.equal(nativeClaudeAgentResultInfo('Task is still running.', false, { taskOutput: true }).background, true);
  const RECEIPTS = ['Async agent launched successfully.\nagentId: abc\noutput_file: C:\\tmp\\agent.txt', 'Async agent launched successfully.\nagentId: abc (This is an internal ID for your use)\nThe agent is currently working in the background.', 'Remote agent launched in the cloud.\ntaskId: r1\noutput_file: C:\\tmp\\r1.txt', 'Async agent launched successfully. (This tool result is internal metadata.)\nagentId: abc'];
  const ANSWERS = ['审查完成：没有阻断问题。', 'The build is fine. A background task is started twice, though.' + foot, 'Here is the script:\n\noutput_file = "report.csv"\nwith open(output_file) as f: ...' + foot, 'The settings:\n\noutput_file: report.csv\nkeep: 3' + foot,
    'Task is still running because the lock was never released. Fix: unlock it.' + foot, 'The agent is still running tests. Here is my report.',
    'Background task runner now started by the service at boot; three tests cover it.' + foot, 'The agent is working in the background, as the test says.', '后台任务已启动两次，应该只启动一次。', 'The build task is still running on the server, so its log is not complete.' + foot];
  for (const [result, words, label, away] of [...RECEIPTS.map(text => [text, 'chat.subagent.backgroundHandedOff', 'chat.claudeCliReceipt', true]), ...ANSWERS.map(text => [text, 'chat.subagent.done', 'chat.subtaskConclusion', false])]) {
    assert.equal(nativeClaudeAgentResultInfo([{ type: 'text', text: result }], false).background, away, 'the server: ' + result);
    const run = await two.begin(helper('s', native), ends(result)), card = one(run, '.subagent-card');
    assert.ok(one(run, '.sa-status').textContent.startsWith(t(words)), one(run, '.sa-status').textContent);
    assert.deepEqual([card.classList.contains('sa-background'), one(run, '.sa-result-label').textContent, one(run, '.sa-result-text').textContent], [away, t(label), result]);
    await run.end();
  }
});

test('the card of a team says why a helper has to come to an end', async () => {
  const run = await two.begin({ type: 'agent_workflow', state: 'start', id: 'r', nodeCount: 2 });
  for (const [reason, key] of [['hard_cap', 'wrapUpForcedCap'], ['quiet', 'wrapUpForcedQuiet'], [undefined, 'wrapUpForced']]) {
    await run.hear({ type: 'agent_workflow', state: 'node_wrapup_forced', id: 'r', nodeId: 'n1', reason });
    assert.equal(one(run, '.sa-status').textContent, t('workflow.run.' + key, { nodeId: 'n1' }));
  }
  await run.hear(helper('s', { agentKey: 'n1', runId: 'r' }), { type: 'agent_workflow', state: 'node_retry', id: 'r', nodeId: 'n1', attempt: 1, maxRetries: 2 });
  assert.equal(one(run, '.sa-status').textContent, t('workflow.run.retry', { nodeId: '查资料', attempt: 1, maxRetries: 2 }), 'a helper is called by what it does, not by a number of ours');
  await run.end();
});

test('a plan waits for the person: three buttons, and a line at the input box', async () => {
  const run = await two.begin({ type: 'plan', planId: 'p', markdown: 'PLAN: 做' });
  assert.deepEqual([all(run, '.plan-card-foot button').length, told.setComposerHint.at(-1)], [3, [t('plan.awaitingApproval')]]);
  await run.hear({ type: 'kimi_plan_snapshot', planId: 'k', markdown: '旧的' }); assert.equal(all(run, '.kimi-plan-snapshot').length, 0, 'a program that is not started any more');
  await run.end();
});

test('the record at the end leads to a step, also into what is folded', async () => {
  const run = await two.begin(...['a', 'b', 'c', 'd'].flatMap(id => [uses(id), gets(id)]), says('好'), { type: 'turn_summary', filesChanged: [] }, { type: 'result', ok: true });
  assert.equal(one(run, '.turn-record summary').textContent, t('chat.turnRecord', { count: 4 }));
  const card = all(run, '.tool-card')[1], above = []; for (let up = card.parentNode; up; up = up.parentNode) if (up.tagName === 'DETAILS') above.push(up);
  assert.ok(above.length && above.every(node => !node.open));
  all(run, '.turn-record-jump')[1].click(); await tick(2);
  assert.deepEqual([above.every(node => node.open), card.open, document.activeElement === card, card.classList.contains('narrative-located')], [true, true, true, true]);
  assert.deepEqual(told.refreshToolPane, [[true]], 'the panes beside it are read again without a word');
  await run.end();
});

test('a page from the store of the browser says so, while the turn runs and in the thread, whether or not the tool calls it an error', async () => {
  const page = { ok: true, fromCache: true, ts: new Date(Date.now() - 3 * 86400000).toISOString(), text: 'x' }, badge = row => row.querySelector('.tc-stale').textContent;
  const run = await two.begin(uses('a', 'a', { name: 'web_fetch' }), gets('a', page), uses('b', 'b', { name: 'web_fetch' }), gets('b', page, true), uses('c', 'c', { name: 'web_fetch' }), gets('c', { ...page, fromCache: false, staleReason: 'stale copy from cache', text: 'stale' }));
  await run.hear(uses('d'), gets('d', page));
  const [a, b, c, d] = all(run, '.tool-card').map(badge); assert.match(a, /3/); assert.deepEqual([b, c, d], [a, '', ''], 'only what the tool states counts, not its words');
  assert.equal(badge(two.rowOf({ role: 'assistant', segments: [{ id: '1', type: 'tool', toolCallId: 'a', name: 'web_fetch', status: 'done' }], toolCalls: [{ id: 'a', name: 'web_fetch', input: {}, result: page }] })), a);
  await run.end();
});

test('a proposal for several threads: the button that opens it stands at its result, in the row and in the thread, until it is decided', async () => {
  const name = 'threads_batch_propose', result = { ok: true, status: 'awaiting_user', proposalId: 'p1', count: 2 }, button = host => host.querySelectorAll('.tool-card button').find(node => node.textContent === t('session.threadBatch.review'));
  const stored = (more, options) => two.rowOf({ role: 'assistant', segments: [{ id: '1', type: 'tool', toolCallId: 'a', name, status: 'done' }], toolCalls: [{ id: 'a', name, input: {}, result }], ...more }, options);
  const run = await two.begin(uses('a', 'a', { name }), gets('a', JSON.stringify(result))), all = [button(run.row), button(stored())];
  for (const [i, node] of all.entries()) {
    const card = node.closest('.tool-card'); node.click(); const [id, gone] = told.openThreadBatch[i]; assert.equal(id, 'p1'); assert.ok(button(card), 'he may look at it and shut the window again');
    gone(); assert.equal(button(card), undefined); assert.ok(card.textContent.includes(t('session.threadBatch.expired')));
  }
  for (const other of [{ ...result, ok: false, status: 'refused' }, { ...result, proposalId: undefined }, 'not JSON']) assert.equal(button(stored({ toolCalls: [{ id: 'a', name, input: {}, result: other }] })), undefined);
  assert.equal(button(stored({ toolCalls: [{ id: 'a', name: 'file_read', input: {}, result }] })), undefined, 'a file that only looks like one');
  await run.hear(uses('b', 'b', { name }), gets('b', result, true)); assert.equal(run.row.querySelectorAll('.tool-card').filter(card => button(card)).length, 0); await run.end();
  const { HARMLESS_BUTTONS } = await two.page.load('thread-transcript.js'); assert.ok(!button(stored()).matches(HARMLESS_BUTTONS.join()), 'the copy that is only for reading takes it out');
});

test('words added to the turn stand where they reached it, once', async () => {
  const added = (text, attachments) => ({ type: 'steered', text, ...(attachments ? { attachments } : {}) }), run = await two.begin(says('前'), added('快点'), says('后'));
  assert.deepEqual(run.lines(), ['bubble: 前', `turn-segment: ${t('chat.steerInjectedBadge')}快点`, 'bubble: 后']);
  // This page has shown them itself, however long ago: the news that they were read draws nothing, for each of them once.
  const file = { id: 'f', name: 'a.txt' }, shown = () => all(run, '.narrative-steer').length;
  two.runtime.steeredSeen.push({ steerId: 'one', text: '慢点', attachmentKey: '', ts: 0 }, { steerId: 'two', text: '看这个', attachmentKey: JSON.stringify([['f', 'a.txt']]), ts: 0 });
  await run.hear({ ...added('慢点'), steerId: 'one' }, { ...added('看这个', [file]), steerId: 'two' }); assert.equal(shown(), 1);
  await run.hear(added('慢点')); assert.equal(shown(), 2); await run.hear(added('看这个')); assert.equal(shown(), 3, 'without its file it is another one');
  await run.end();
  // The turn is over: a row of its own, as the thread draws it.
  two.runtime.followed.handleStreamLine(JSON.stringify(added('太晚了')), run.turn.live, run.turn.main, 'sess_runs');
  assert.ok(run.box.lastElementChild.matches('.message.user')); assert.equal(run.box.lastElementChild.querySelector('.steered-badge').textContent, t('chat.steerInjectedBadge'));
  const stored = two.rowOf({ role: 'assistant', segments: [{ id: '1', type: 'steer', text: '看这个', attachments: [file] }] });
  assert.match(stored.querySelector('.narrative-steer .msg-attachment-strip').textContent, /a\.txt/);
  const { visibleSessionMessageEntries: visible } = await two.page.load('turn-narrative.js'), said = { role: 'user', content: '快点', steered: true, turnSeq: 4 }, answer = more => ({ role: 'assistant', segments: [{ type: 'steer', text: '快点' }], ...more });
  const kept = (rows, options) => visible(rows, 0, options).length;
  assert.deepEqual([kept([said]), kept([said], { hasLiveTurn: true, activeTurnSeq: 4 }), kept([said], { hasLiveTurn: true, activeTurnSeq: 5 }), kept([said, answer({ turnSeq: 4 })]), kept([said, answer({ turnSummary: { turnSeq: 4 } })]), kept([said, answer({ turnSeq: 3 })])], [1, 0, 1, 1, 1, 2]);
});

test('whoever reads further up is not pulled down: every addition only asks to follow', async () => {
  const run = await two.begin(says('一')); assert.equal(told.scrollMessagesToBottom.length, 1, 'only at the start of a turn');
  for (const event of [says('二'), thinks('三'), uses('a'), gets('a'), { type: 'error', error: 'x' }]) {
    const before = told.maybeScrollToBottom.length; await run.hear(event); assert.ok(told.maybeScrollToBottom.length > before, event.type);
  }
  await run.end(); assert.equal(told.scrollMessagesToBottom.length, 1);
});

test('why a turn failed stands on its card, with the name of the provider, and never among the words', async () => {
  const failed = (error, errorClass, more = {}) => ({ type: 'turn_failed', error, errorClass, ...more }), result = more => ({ type: 'result', ok: false, ...more });
  for (const [why, how, raw] of [
    [failed('[Fake 请求失败] HTTP 401', 'provider_misconfigured'), { errorClass: 'provider_misconfigured', error: 'HTTP 401' }, '[Fake 请求失败] HTTP 401'],
    [failed('[Claude Code 请求失败] boom', 'claude_cli_error'), { errorClass: 'claude_cli_error', error: 'boom', exitCode: 1 }, 'boom'],
    [failed('[Claude Code 空闲超时] 本回合', 'idle_timeout'), { errorClass: 'idle_timeout', aborted: true, exitCode: 1 }, '[Claude Code 空闲超时] 本回合'],
    [failed('no model is selected', 'provider_misconfigured', { reason: 'provider_misconfigured' }), { errorClass: 'provider_misconfigured', reason: 'provider_misconfigured' }, ''],   // its answer says it
  ]) {
    told.errorCard = []; const run = await two.begin(says('我看看。'), why); assert.deepEqual([run.lines(), told.errorCard.length], [['bubble: 我看看。'], 0], 'not before the turn is over');
    await run.hear(result(how)); assert.deepEqual([all(run, '.bubble').map(node => node.textContent), all(run, 'aside').length, told.errorCard[0].slice(0, 2)], [['我看看。'], 1, [how.errorClass, raw]]);
    await run.end();
  }
});

test('a card gives the reason of its own round, and never the one of an earlier round on the same stream', async () => {
  const fails = traceId => [{ type: 'turn_failed', error: '[Fake 请求失败] HTTP 500', errorClass: 'provider_error', traceId }, { type: 'result', ok: false, errorClass: 'provider_error', error: 'HTTP 500', traceId }], first = ['provider_error', '[Fake 请求失败] HTTP 500'];
  for (const [how, more] of [
    [{ ok: true, errorClass: 'tool_loop' }, []], [{ ok: true, errorClass: 'plan_rejected' }, []], [{ ok: true, errorClass: 'plan_expired' }, []],   // the answer or the card of the plan says it, there and in the thread
    [{ ok: false, errorClass: 'may_have_executed:answer_not_saved', error: '回答没能存进对话' }, [['may_have_executed:answer_not_saved', '回答没能存进对话']]],
  ]) {
    told.errorCard = []; const cards = () => told.errorCard.map(row => row.slice(0, 2)), all = [first, ...more];
    const run = await two.begin(...fails('one'), { ...says('再来。'), traceId: 'two' }, { type: 'result', ...how, traceId: 'two' }); assert.deepEqual(cards(), all);
    told.errorCard = []; run.box.replaceChildren(); two.runtime.mountActiveTurn('sess_runs'); assert.deepEqual(cards(), all, 'back in the thread it is played again');
    await run.end();
  }
});

test('a failure of no known kind stands there in its own words; a round after one that could not begin has a card of its own', async () => {
  const run = await two.begin(says('我看看。'), { type: 'turn_failed', error: 'boom', errorClass: '' }, { type: 'result', ok: false, error: 'boom' }); assert.deepEqual([told.errorCard, run.lines()], [undefined, ['bubble: 我看看。', 'msg-error: boom']]); await run.end();
  const next = await two.begin({ type: 'turn_failed', error: 'no model is selected', reason: 'provider_misconfigured', errorClass: 'provider_misconfigured' }, { type: 'result', ok: false, reason: 'provider_misconfigured', errorClass: 'provider_misconfigured' }, { type: 'result', ok: false, errorClass: 'network_down', error: 'terminated' });
  assert.deepEqual(told.errorCard.map(row => row.slice(0, 2)), [['provider_misconfigured', ''], ['network_down', 'terminated']]); await next.end();
});

test('an answer that failed and could not be saved says that it is not saved: the person has to copy it', async () => {
  const run = await two.begin(says('半句'), { type: 'turn_failed', error: '[Fake 请求失败] HTTP 500', errorClass: 'provider_error' }, { type: 'result', ok: false, errorClass: 'may_have_executed:answer_not_saved', error: '回答没能存进对话' });
  assert.deepEqual(told.errorCard.map(row => row.slice(0, 2)), [['may_have_executed:answer_not_saved', '回答没能存进对话']]); await run.end();
});

test('the line above the input box says what goes on, and nothing of it in another thread', async t2 => {
  const composer = two.page.add('div', '', 'composer'); t2.after(() => composer.remove());
  const run = await two.begin(uses('a')), bar = document.getElementById('turnActivityBar');
  assert.deepEqual([bar.parentNode === composer, bar.classList.contains('hidden'), bar.getAttribute('role')], [true, false, 'status']); assert.match(bar.querySelector('.ta-text').textContent, /file_read/);
  const held = elsewhere(); two.runtime.syncStreamingUi();
  assert.deepEqual([bar.classList.contains('hidden'), bar.querySelector('.ta-text').textContent], [true, '']);
  two.state.currentSession = held; await run.end();
});

test('a compaction is told in the line above the input box and parts no sentence, whether it went well or not', async t2 => {
  const composer = two.page.add('div', '', 'composer'); t2.after(() => composer.remove());
  const run = await two.begin(says('前半'), { type: 'compact', phase: 'started' }), notices = () => document.querySelectorAll('#turnActivityBar .ta-notice').map(node => [node.textContent, node.className]);
  assert.deepEqual(notices(), []); await run.hear({ type: 'compact', phase: 'completed', beforeTokens: 9000, afterTokens: 3000 }, says('句'));
  assert.deepEqual([run.lines(), notices()], [['bubble: 前半句'], [[t('chat.compactCompleted', { before: '9K', after: '3K' }), 'ta-notice info']]]);
  assert.equal(told.renderContextMeter.at(-1)[0].contextTokens, 3000, 'the meter has it at once');
  for (const [error, why] of [['超时了', '超时了'], [undefined, t('chat.compactUnknownError')]]) {
    await run.hear({ type: 'compact', phase: 'failed', error }, says('，')); assert.deepEqual(notices(), [[t('chat.compactFailed', { error: why }), 'ta-notice warn']], 'the newest one');
  }
  assert.deepEqual(run.lines(), ['bubble: 前半句，，']); await run.end();
});

test('nobody goes on with a task by himself: the bar says why, from what the ledger holds, so also after a reload', async t2 => {
  const nodes = ['missionBar', 'missionBarSummary', 'missionBarMode', 'missionStopBtn', 'missionBarList'].map(id => two.page.add('div', id)); t2.after(() => nodes.forEach(node => node.remove()));
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), { renderMissionBar } = createSessionExperienceDomain({});
  const says = more => { renderMissionBar({ goal: 'g', milestones: [{ id: 'a', status: 'done' }, { id: 'b' }], autoMode: 'supervised', budget: { maxAutoTurns: 12, maxTokens: 0 }, spent: { autoTurns: 3, tokens: 900 }, stall: { sameCount: 0 }, ...more }); return document.getElementById('missionBarMode').textContent; };
  assert.equal(says({ spent: { autoTurns: 12, tokens: 0 } }), '· ' + t('mission.paused.budget', { done: 12, max: 12 }));
  assert.equal(says({ budget: { maxAutoTurns: 12, maxTokens: 800 } }), '· ' + t('mission.paused.budget', { done: 3, max: 12 }), 'the tokens');
  assert.equal(says({ stall: { sameCount: 3 } }), '· ' + t('mission.paused.stuck', { count: 3 }));
  assert.equal(says({ stall: { sameCount: 2 } }), '· ' + t('mission.waitingConfirmation'), 'the person has paused it');
  assert.equal(says({ autoMode: 'until-done', stall: { sameCount: 1 } }), `· ${t('mission.autoProgress')} (3/12)`); assert.equal(says({ autoMode: 'off' }), '');
});

test('a turn that runs elsewhere, seen as snapshots: the same cards without results; what has not changed is not drawn anew, what is open stays open', async () => {
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), long = 'C:/' + 'ordner/'.repeat(20) + 'x.txt', head = { id: 'sess_far', title: 'far', turnSeq: 1, messages: [] };
  const step = (status, more = {}) => ({ segments: [{ id: '1', type: 'thinking', text: '想' }, { id: '2', type: 'tool', toolCallId: 'a', name: 'file_read', status }], toolCalls: [{ id: 'a', name: 'file_read', inputPreview: long, status }], ...more });
  let now = { liveTail: { full: '说到<b>一半', truncated: true, tools: [{ name: 'file_read', status: 'running' }] } };
  two.page.api = path => (path.includes('/follow') ? new Response(null, { status: 204 }) : path.startsWith('/api/sessions/sess_far') ? { ok: true, session: head, resumable: { live: true }, ...now } : { ok: true });
  const domain = createSessionExperienceDomain({ renderStaticMessage: two.renderStaticMessage, renderRunningTurn: two.renderRunningTurn, messageShell: two.messageShell, highlightIn() {} }), $ = selector => document.querySelector('#messages .live-turn ' + selector), seen = async more => { now = more; await domain.pushLiveTurn('sess_far'); await tick(4); };
  await domain.openSession('sess_far'); await tick(6);
  assert.deepEqual(domain.sideSnapshot(), { toolCalls: now.liveTail.tools, truncated: true });
  assert.deepEqual([$('.live-turn-body').textContent, $('.live-turn-narrative').hidden, $('.live-turn-tool').textContent.includes('file_read')], ['…说到<b>一半', true, true], 'an engine that sends no segments: its words, the beginning is missing');
  await seen({ liveTurn: step('running', { truncated: true }) });
  assert.deepEqual(domain.sideSnapshot(), { ...now.liveTurn, turnSeq: head.turnSeq });
  assert.deepEqual([$('.live-turn-body').hidden, $('.live-turn-narrative').hidden, $('.live-turn-truncated').textContent], [true, false, t('chat.liveTurn.truncated')]);
  const card = $('.tool-card'), arg = row => row.querySelector('.tc-arg').textContent, stored = two.rowOf({ role: 'assistant', segments: step('done').segments, toolCalls: [{ id: 'a', name: 'file_read', input: { path: long }, result: 'ok' }] }); card.open = true;
  assert.equal(card.querySelector('.tc-status').textContent, t('status.running'));
  assert.equal(arg(card), arg(stored), 'its input is shortened as in the thread');
  assert.ok(card.id); assert.notEqual(card.id, stored.querySelector('.tool-card').id, 'a jump to a step of the thread does not land in the row that runs');
  await seen({ liveTurn: step('running', { truncated: true }) }); assert.equal($('.tool-card'), card, 'the same row stays');
  await seen({ liveTurn: step('done') }); assert.notEqual($('.tool-card'), card);
  assert.deepEqual([$('.tool-card').open, $('.thinking').open, $('.tc-status').textContent, $('.tool-card').textContent.includes(t('chat.liveTurn.resultOffEnvelope'))], [true, false, t('status.done'), true]);
  // A team: its card stands open. He shuts it, and it stays shut, though every news draws the row anew.
  const team = status => ({ segments: [{ id: '1', type: 'workflow', workflowId: 'run', status: 'running', nodeCount: 1 }, { id: '2', type: 'subagent', toolCallId: 's', agentKey: 'n1', workflowId: 'run', task: '查', status }], toolCalls: [] });
  await seen({ liveTurn: team('running') }); const crew = $('.crew-card'); assert.equal(crew.open, true); crew.open = false; crew.querySelector('summary').click(); crew.querySelector('summary').focus();
  await seen({ liveTurn: team('done') }); assert.notEqual($('.crew-card'), crew); assert.deepEqual([$('.crew-card').open, document.activeElement === $('.crew-card summary')], [false, true]);
  const four = [1, 2, 3, 4].map(n => ({ id: String(n), type: 'tool', toolCallId: 't' + n, name: 'file_read', status: 'done' })); await seen({ liveTurn: { segments: four, toolCalls: four.map(row => ({ id: row.toolCallId, name: row.name, status: 'done' })) } });
  assert.deepEqual([document.querySelectorAll('#messages .live-turn .tool-card').length, $('.turn-record'), $('.msg-actions')], [4, null, null], 'the record of the steps and the buttons belong to a turn that has ended');
  assert.deepEqual(two.state.currentSession.messages, [], 'it is no message of the thread');
  // Another thread instead of it: nothing in there is opened for that.
  const api = two.page.api, answer = { role: 'assistant', content: '', turnSeq: 1, segments: four, toolCalls: four.map(row => ({ id: row.toolCallId, name: row.name, input: { path: row.id }, result: 'ok' })) };
  document.querySelectorAll('#messages .live-turn details').forEach(node => { node.open = true; }); two.page.api = path => (path.startsWith('/api/sessions/sess_near') ? { ok: true, session: { id: 'sess_near', title: 'near', turnSeq: 1, messages: [{ role: 'user', content: 'x', turnSeq: 1 }, answer] } } : api(path));
  await domain.openSession('sess_near'); await tick(6); assert.deepEqual([...document.querySelectorAll('#messages .tool-card')].map(node => node.open), [false, false, false, false]);
  assert.equal(domain.sideSnapshot(), null, 'no activity from another thread');
  await domain.openSession('sess_far'); await tick(6);
  // It is over: the stored answer takes the place of the row. What he has opened is open there and in sight, the rest is not, and the focus stays on its step.
  const text = { id: '5', type: 'text', text: 'answer' };
  await seen({ liveTurn: { ...now.liveTurn, segments: [...four, text] } });
  const bubble = $('.bubble'), snapshot = bubble.closest('.message');
  const cards = [...document.querySelectorAll('#messages .live-turn .tool-card')]; for (let up = cards[1].parentNode; up; up = up.parentNode) if (up.tagName === 'DETAILS') up.open = true; cards[1].open = true; cards[1].querySelector('summary').focus();
  head.messages = [{ role: 'user', content: 'x', turnSeq: 1 }, { role: 'assistant', content: text.text, turnSeq: 1, segments: [{ id: '0', type: 'thinking', text: '想' }, ...four, text], toolCalls: four.map(row => ({ id: row.toolCallId, name: row.name, input: { path: row.id }, result: 'ok' })) }];
  await seen({ resumable: { live: false } }); const now4 = [...document.querySelectorAll('#messages [data-message-key] .tool-card')], inSight = node => { for (let up = node.parentNode; up; up = up.parentNode) if (up.tagName === 'DETAILS' && !up.open) return false; return true; };
  assert.equal(domain.sideSnapshot(), null, 'a completed turn has no live snapshot');
  assert.deepEqual([document.querySelector('#messages .live-turn'), now4.map(node => node.open), inSight(now4[1]), document.querySelector('#messages .thinking').open, document.activeElement === now4[1].querySelector('summary')], [null, [false, true, false, false], true, false, true]);
  assert.ok(!snapshot.isConnected && bubble.isConnected && now4[1].textContent.includes('ok'), 'the stored row supplies the result and keeps the unchanged text');
});

// A thread whose turn runs elsewhere and is seen as snapshots: they come from the same function as on the server. The one before it ends
// first: a page asks for its thread again every three seconds, and would draw into the next one.
let snapshotsOver = async () => {};
async function asSnapshots(id, ...events) {
  await snapshotsOver(); let live = true;
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), builder = two.app.createTurnSegmentBuilder(), head = { id, title: 'far', turnSeq: 1, messages: [] };
  two.page.api = path => (path.includes('/follow') ? new Response(null, { status: 204 }) : path.startsWith('/api/sessions/' + id) ? { ok: true, session: head, resumable: { live }, ...(live ? { liveTurn: JSON.parse(JSON.stringify(builder.liveSnapshot())) } : {}) } : { ok: true });
  const domain = createSessionExperienceDomain({ renderStaticMessage: two.renderStaticMessage, renderRunningTurn: two.renderRunningTurn, messageShell: two.messageShell, highlightIn() {} }), hear = more => { for (const event of more) builder.consume(event, 0); };
  hear(events); await domain.openSession(id); await tick(6); snapshotsOver = async () => { snapshotsOver = async () => {}; live = false; await domain.pushLiveTurn(id); await tick(4); assert.equal(document.querySelector('#messages .live-turn'), null); };
  return { $: selector => document.querySelector('#messages .live-turn ' + selector), seen: async (...more) => { hear(more); await domain.pushLiveTurn(id); await tick(4); } };
}

test('seen as snapshots, a very long answer goes on, and so does the count of the task', async () => {
  const task = done => ({ type: 'mission', mission: { id: 'm', goal: 'g', milestones: [1, 2, 3].map(n => ({ status: n <= done ? 'done' : 'open' })) } });
  const { $, seen } = await asSnapshots('sess_long', task(1), says(Array.from({ length: 3000 }, (_, i) => String(i)).join(' '))), words = () => $('.bubble').textContent, count = () => $('.narrative-mission').textContent;
  assert.equal(words().length, 12000, 'only its end comes'); await seen(says(' und weiter')); assert.deepEqual([words().length, words().slice(-15)], [12000, '2999 und weiter']);
  await seen(says('.')); assert.ok(words().endsWith(' und weiter.')); const kept = $('.bubble'); await seen(); assert.equal($('.bubble'), kept, 'nothing new, nothing drawn');
  assert.ok(count().includes(t('narrative.missionProgress', { done: 1, total: 3 }))); await seen(task(2)); assert.ok(count().includes(t('narrative.missionProgress', { done: 2, total: 3 })), count()); await snapshotsOver();
});

test('seen as snapshots, the focus stays at its step, and the step in its place', async () => {
  const { $, seen } = await asSnapshots('sess_focus', thinks('想'), uses('a')), at = () => [document.activeElement.parentNode?.className?.split(' ')[0], !!$('.turn-narrative')?.contains(document.activeElement)]; $('.tool-card summary').focus();
  await seen(gets('a')); assert.deepEqual(at(), ['tool-card', true]); await seen(...['b', 'c'].flatMap(id => [uses(id), gets(id)])); assert.deepEqual([...at(), $('.tool-group').querySelectorAll('.tool-card').length], ['tool-card', true, 2], 'the others lie in a fold, this one does not');
  $('.thinking summary').focus(); await seen(says('好')); assert.deepEqual(at(), ['thinking', true]); document.activeElement.blur(); await seen(says('。')); assert.equal(at()[1], false, 'nobody had it'); await snapshotsOver();
});

test('seen as snapshots, what the person has opened or has the focus in is found again by what it is, not by its place', async () => {
  const cards = kind => document.querySelectorAll('#messages .live-turn ' + kind), inSight = node => { for (let up = node.parentNode; up; up = up.parentNode) if (up.tagName === 'DETAILS' && !up.open) return false; return true; }, focused = () => document.activeElement;
  let { $, seen } = await asSnapshots('sess_opened', uses('a'), gets('a')); $('.tool-card').open = true; $('.tool-card summary').focus(); await seen(uses('b'), gets('b'));
  assert.deepEqual([cards('.tool-group').length, $('.tool-card').open, inSight($('.tool-card')), focused() === $('.tool-card summary'), cards('.tool-card')[1].open], [0, true, true, true, false], 'a step that he has opened stays where it is');
  cards('.tool-card')[0].querySelector('.tc-detail').append(Object.assign(document.createElement('button'), { className: 'mine' })); $('.mine').focus(); await seen(says('好')); assert.equal(focused(), $('.mine'), 'also at a button in it');
  ({ $, seen } = await asSnapshots('sess_folds', uses('x', 'x'), uses('y', 'y'), says('一'), uses('p'), gets('p'), uses('q'), gets('q'))); $('.tool-group').open = true; $('.tool-group summary').focus(); await seen(gets('x'), gets('y'));
  assert.deepEqual([[...cards('.tool-group')].map(node => node.open), focused() === cards('.tool-group')[1].querySelector('summary')], [[false, true], true], 'a fold that comes before it is another one');
  ({ $, seen } = await asSnapshots('sess_helpers', helper('one'), helper('two'))); $('.subagent-card summary').click(); $('.subagent-card').open = true; $('.subagent-card summary').focus(); await seen({ type: 'subagent', id: 'one', state: 'end', ok: true, result: 'y' });
  assert.deepEqual([[...cards('.subagent-card')].map(node => node.open), cards('.subagent-card')[1].contains(focused())], [[true, false], false], 'the first one is done, and what was at it is not at the second one');
  ({ $, seen } = await asSnapshots('sess_thoughts', thinks('一'), says('x'.repeat(12000)), thinks('二'), says('y'.repeat(11000)))); assert.equal(cards('.thinking').length, 2); cards('.thinking')[0].open = true; cards('.thinking')[0].querySelector('summary').focus(); await seen(says('y'.repeat(2500)));
  assert.deepEqual([...cards('.thinking')].map(node => [node.querySelector('.think-body').textContent, node.open, node.contains(focused())]), [['二', false, false]], 'the first thought is not sent any more: no other one takes its place');
  const steps = (from, to) => Array.from({ length: to - from }, (_, i) => [uses('n' + (from + i)), gets('n' + (from + i))]).flat();
  ({ $, seen } = await asSnapshots('sess_many', ...steps(0, 199))); $('.tool-group').open = true; $('.tool-group summary').focus(); await seen(...steps(199, 203));
  assert.deepEqual([$('.tool-card').dataset.step, $('.tool-group').open, focused() === $('.tool-group summary')], ['n3', true, true], 'a fold whose first steps are not sent any more is still the same one');
  assert.equal($('.turn-narrative').steps.all.length, 200, 'the snapshot releases the evicted cards');
  ({ $, seen } = await asSnapshots('sess_alike', uses('x:y'), gets('x:y', 'no', true), uses('x-y'), gets('x-y', 'no', true))); $('.tool-card').open = true; await seen(says('好')); assert.deepEqual([...cards('.tool-card')].map(node => node.open), [true, false], 'calls whose names look alike'); await snapshotsOver();
});

test('snapshots follow the server turn even if the open transcript is one turn behind', async () => {
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js');
  const id = 'sess_next', segments = [{ type: 'thinking', id: '1', text: '想' }, { type: 'text', id: '2', text: '答' }];
  const domain = createSessionExperienceDomain({ renderStaticMessage: two.renderStaticMessage, renderRunningTurn: two.renderRunningTurn, messageShell: two.messageShell });
  let turnSeq = 1, live = true;
  two.page.api = path => path.startsWith('/api/sessions/' + id) ? { ok: true, session: { id, turnSeq, messages: live ? [] : [{ role: 'assistant', turnSeq, segments }] }, resumable: { live }, liveTurn: live ? { segments } : null } : { ok: true };
  const push = async () => { await domain.pushLiveTurn(id); await tick(4); };
  await domain.openSession(id); await tick(6);
  document.querySelector('#messages .thinking').open = true;
  turnSeq++; await push();
  const bubble = document.querySelector('#messages .live-turn .bubble'), open = document.querySelector('#messages .thinking').open;
  live = false; await push();
  assert.deepEqual([open, bubble.isConnected, !!bubble.closest('[data-message-key]')], [false, true, true]);
});

test('the thread is drawn anew while a turn runs elsewhere: a thought that is open in its row opens none in the answer before it', async () => {
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), thought = [{ id: '1', type: 'thinking', text: '想' }], head = { id: 'sess_both', title: 'both', turnSeq: 2, messages: [{ role: 'user', content: 'x', turnSeq: 1 }, { role: 'assistant', content: '', turnSeq: 1, segments: thought }] };
  two.page.api = path => (path.includes('/follow') ? new Response(null, { status: 204 }) : path.startsWith('/api/sessions/sess_both') ? { ok: true, session: head, resumable: { live: true }, liveTurn: { segments: thought, toolCalls: [] } } : { ok: true });
  const domain = createSessionExperienceDomain({ renderStaticMessage: two.renderStaticMessage, renderRunningTurn: two.renderRunningTurn, messageShell: two.messageShell, highlightIn() {} }), kept = () => document.querySelector('#messages [data-message-key].assistant');
  await domain.openSession('sess_both'); await tick(6); const before = kept(); document.querySelector('#messages .live-turn .thinking').open = true;
  two.state.currentSession.messages[1] = { ...head.messages[1], segments: [...thought, { id: '2', type: 'text', text: '好' }] }; domain.renderCurrentSession();
  assert.notEqual(kept(), before, 'the answer was drawn anew'); assert.equal(kept().querySelector('.thinking').open, false);
});

test('at the end the rows get what belongs to the thread, whoever answered and however it ended', async () => {
  for (const [own, options] of [[true, {}], [false, {}], [true, { end: 'stop' }]]) {
    provider = own; for (const name of ['restoreMemoryProposalCard', 'renderStepBar']) delete told[name];
    const todos = [{ content: '写', status: 'pending' }];
    const { session } = await two.turn([{ type: 'todo', items: todos }, says('好'), ...(options.end ? [{ type: 'STOP' }] : [])], options); await tick(2);
    assert.equal(document.querySelector('#messages .message.user .msg-actions').dataset.turn, '1', 'the buttons under the sentence know its turn: with the row that was only drawn, "back to here" finds nothing');
    assert.equal(told.restoreMemoryProposalCard?.[0]?.[0], session.id, 'a suggestion for the memory waits on the server');
    if (options.end) assert.deepEqual(told.renderStepBar, [[todos], [todos]], 'the steps are drawn again when the turn is over: nobody works on them any more');
  }
  provider = true;
});

test('a shell wait can time out while the command keeps running', async () => {
  const run = await two.begin(uses('wait', 'wait', { name: 'shell_poll', input: { shellId: 'a' } }));
  await run.hear({ type: 'tool_progress', id: 'wait', state: 'budget_hard', deadlineMs: 5000 });
  assert.equal(one(run, '.tc-status').textContent, t('turnActivity.tool.waitEnded'));
  await run.hear(gets('wait', { running: true }));
  assert.equal(one(run, '.tc-status').textContent, t('turnActivity.tool.stillRunning'));
  assert.deepEqual(told.showBackgroundShell, [['sess_runs', 'a']]);
  await run.end();
});

test('W12 the live and stored turn both show the estimate even without an answer', async () => {
  const budgetGuard = { state: 'tripped', spent: 0, reserveEstimate: 1100, budget: 1000 };
  const run = await two.begin({ type: 'budget_guard', ...budgetGuard });
  const note = t('turnActivity.notice.budgetTripped', { p1: 0, p2: 1000, p3: 1100 });
  assert.ok(run.row.textContent.includes(note), run.row.textContent);
  await run.end();
  const stored = two.rowOf({ role: 'assistant', content: '', budgetGuard });
  assert.ok(stored.textContent.includes(note));
  assert.ok(!stored.textContent.includes(t('chat.noTextOutput')));
});
