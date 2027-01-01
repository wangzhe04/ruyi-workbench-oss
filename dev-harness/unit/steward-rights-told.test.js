'use strict';
// 4.0: whatever the steward did, proposed or was refused by calling a tool has a line or a button under his answer, whether he says so or not, and
// also when the turn failed or was stopped. Before it only launches, settings and delegated approvals had one: a thread that he renamed or stopped, and
// a step that he was refused, were to be seen in the fold-out list of tools at most. Whole turns with the real code; only the model is played.
const { test, before, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { pathToFileURL } = require('node:url');
const world = require('../lib/steward-restart-world'), { toolCallFrames, textFrames, usageFrame } = require('../lib/fake-openai-provider');
let app, one, two;
before(async () => {
  await world.open({ permissionMode: 'auto', theme: 'light', stewardAutoActions: { retry: true, resume: true, continueUnfinished: false, relay: true, newThread: true } });
  app = await world.start(); await app.ensureStewardSession(world.config);
  [one, two] = [(await app.createSession({ title: '年会报名', cwd: world.HOME })).id, (await app.createSession({ title: '月报整理', cwd: world.HOME })).id];
});
after(() => world.close());
beforeEach(() => { clearTimeout(app.stewardRunnerRuntime.debounceTimer); app.stewardRunnerRuntime.queue = []; });

// One turn: the played steward calls these tools one after another and then ends it in the way of the test.
const ending = (say = '好的。', acts = []) => () => [...textFrames(JSON.stringify({ say, why: '清单', acts, actions: [] })), usageFrame(8, 4)];
async function turn(message, calls, end = ending(), trigger = 'user') {
  let step = 0;
  world.answer = req => !req.body?.tools?.length || !JSON.stringify(req.body.messages.findLast(row => row.role === 'user')?.content || '').includes(message) ? null : step < calls.length ? toolCallFrames(calls[step][0], calls[step][1], 'call_' + step++) : end();
  try {
    if (trigger === 'user') return await app.runStewardTurn({ trigger, message });
    app.stewardRunnerRuntime.queue = [{ kind: 'done', sessionId: one, missionId: one, inboxSeq: 0, seq: 1, at: new Date().toISOString(), count: 1, payload: { source: 'session_turn', turnSeq: 1, summary: message } }];
    return await world.handle(app);
  } finally { world.answer = null; clearTimeout(app.stewardRunnerRuntime.debounceTimer); app.stewardRunnerRuntime.queue = []; }
}
const rename = (sessionId, title) => ['steward_thread_rename', { sessionId, title }], rows = reply => (reply.actions || []).map(row => [row.tool, row.about || '', row.result?.ok === true]);
const last = async () => (await app.loadSession('steward')).messages.findLast(row => row.role === 'assistant');

test('what he did and what he was refused is under the answer, with the thread, though he says nothing of it; a second try that went well is one line', async () => {
  const reply = await turn('把两条线程理一理', [rename(one, '年会报名表'), ['steward_run_action', { missionId: two, runId: 'run_none', action: 'pause' }], rename('sess_none', 'x'), rename(two, '月报')]);
  assert.deepEqual(rows(reply), [['steward_thread_rename', '年会报名表', true], ['steward_run_action', '月报', false], ['steward_thread_rename', '月报', true]], JSON.stringify(reply.actions));
  assert.deepEqual(rows((await last()).steward), rows(reply), 'the same when the page is opened again');
  const quiet = await turn('现在怎么样了', []); assert.deepEqual(quiet.actions, [], 'nothing done, no line');
});

test('a step that waits for the person becomes a button; what has no room stays as a row that the page counts', async () => {
  const wants = [{ permissionMode: 'default' }, { stewardAutoActions: { retry: false } }, { activeProvider: 'other' }, { model: 'm2' }, { engineMode: 'print' }, { compactModel: 'm3' }, { stewardThreadBriefV1: true }, { subagentPreferredModel: 'm4' }, { browserAutomation: { target: 'edge' } }];
  const reply = await turn('看看设置', wants.map(patch => ['steward_config_set', { patch }])), waiting = (await last()).toolCalls.filter(call => call.result?.error === 'propose_required').map(call => Object.keys(call.input.patch)[0]);
  assert.ok(waiting.length > 6, JSON.stringify((await last()).toolCalls.map(call => [Object.keys(call.input.patch), call.result.error])));
  const shown = reply.acts.filter(act => act.kind === 'tool').map(act => Object.keys(act.args.patch)[0]), listed = reply.actions.filter(row => row.result?.error === 'propose_required').map(row => Object.keys(row.args.patch)[0]);
  assert.equal(shown.length, 6); assert.deepEqual([...new Set([...shown, ...listed])].sort(), [...waiting].sort(), 'every one is a button or a row');
});

test('a turn that failed and one that was stopped tell what he had done before, and still do when the page is opened again', async () => {
  const failed = await turn('给年会改个名', [rename(one, '年会')], () => ({ status: 400, json: { error: { message: 'no' } } }));
  assert.equal(failed.ok, false); assert.deepEqual(rows(failed), [['steward_thread_rename', '年会', true]]); assert.deepEqual(rows({ actions: (await last()).stewardReceipts }), rows(failed));
  const stopped = await turn('再改一个', [rename(two, '月度报告')], () => { app.stewardRunnerRuntime.inflight.cancelled = 'user'; app.stewardRunnerRuntime.inflight.controller?.abort(); return ending()(); });
  assert.equal(stopped.error?.code || stopped.error, 'steward.cancelled', JSON.stringify(stopped).slice(0, 300)); assert.deepEqual(rows(stopped), [['steward_thread_rename', '月度报告', true]]);
  assert.deepEqual(rows({ actions: (await last()).stewardReceipts }), rows(stopped));
});

test('a turn of his own that failed leaves no trace unless he had done something in it; a refusal is no progress', async () => {
  const no = () => ({ status: 400, json: { error: { message: 'no' } } }), count = async () => (await app.loadSession('steward')).messages.length, before = await count();
  await turn('收件箱一', [], no, 'inbox'); assert.equal(await count(), before, 'nothing was done: nothing stays');
  const reply = await turn('收件箱二', [rename(one, '年会名单')], no, 'inbox'); assert.ok(await count() > before); assert.deepEqual(rows({ actions: (await last()).stewardReceipts }), [['steward_thread_rename', '年会名单', true]], JSON.stringify(reply));
  app.stewardRunnerRuntime.noProgress = 0; await turn('收件箱三', [rename('sess_none', 'x')], ending('看过了。'), 'inbox'); assert.equal(app.stewardRunnerRuntime.noProgress, 1);
  await turn('收件箱四', [rename(one, '年会')], ending('看过了。'), 'inbox'); assert.equal(app.stewardRunnerRuntime.noProgress, 0);
});

test('the page: three of the proposals without a button have a line each, the others one line that counts and names them; a line of what he did is not a thread he started', async () => {
  const page = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/steward-conversation.js')).href), waits = n => Array.from({ length: n }, (_, i) => ({ tool: 'steward_thread_stop', label: '停下', about: 'T' + i, args: { sessionId: 's' + i }, result: { ok: false, error: 'propose_required' }, told: true }));
  const did = { tool: 'steward_thread_rename', label: '改名', about: 'A', args: { sessionId: 'a' }, result: { ok: true } };
  const many = page.stewardUnofferedActions([did, ...waits(6)], []); assert.deepEqual(many.map(row => row.about || row.more.map(r => r.about)), ['A', 'T0', 'T1', 'T2', ['T3', 'T4', 'T5']]);
  assert.equal(page.stewardUnofferedActions(waits(4), []).length, 4, 'one more is no reason to count');
  assert.equal(page.executedThreadSessionId([{ tool: 'steward_thread_continue', args: { sessionId: 'a' }, result: { ok: true, channel: 'steer' }, told: true }]), '');
});
