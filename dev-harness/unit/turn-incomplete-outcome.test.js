'use strict';
// 回合「没有完整答复」的记账链,逐格锁住每一环的运行时输出(读真 server.js 的未导出顶层符号,lib/server-internals):
//   ① 09 providerTurnIncompleteReason —— 没有完整答复的原因:空回复 / 截断 / 拦截 / 死循环护栏 / 工具调用上限 / 回合 token 预算保护。
//      修前只在「模型给了最终回答」那一支判,护栏或上限停下的回合不带原因,定时任务照样记 succeeded。
//   ② 02 turnEffectsApplied —— 此前是否已经成功执行过有副作用的操作(回合摘要 + 不可逆账 + 权限分档,不另立名单)。
//      定时任务据 ①② 记账(13s schedulerTurnOutcome,锁在 scheduler-store):没收尾 + 有副作用 → needs_you
//      + may_have_executed:<原因>(不计连败);没收尾 + 没副作用 → failed。回合级外显行为见 provider-turn-failure-surface [T6g]。
//   ③ 13p stewardSelfServePlan —— 管家的「失败自动重试」不碰「操作可能已经执行」的定时回合(修前会自动发一句「继续」)。
//   ④ 13m stewardFailureExplain —— 管家看到的那一行说得出「可能已经生效、先核对」与各个没收尾原因,而不是「未知类别」。
// 反向验证:RUYI_TEST_SERVER_JS 指到修前的 server.js,下面每一条都会红(新符号缺席时 pick 回 undefined,断言当场失败)。
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-incomplete-outcome-'));
process.env.RUYI_HOME = root;
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
after(() => fs.rmSync(root, { recursive: true, force: true }));

const api = loadServerInternals(['nativeToolTier', 'bridgedToolTier', 'unprefixedBridgedName', 'stewardSelfServePlan',
  'stewardNormalizeSessionTurn', 'stewardFailureExplain', 'ERROR_CLASSES'], { withEval: true });
// 修前不存在的符号按 typeof 取:缺席回 undefined,让对应断言红在自己那一条上,而不是整件 ReferenceError。
const pick = name => api.__eval(`typeof ${name} === 'undefined' ? undefined : ${name}`);
const reasonOf = pick('providerTurnIncompleteReason');
const turnEffectsApplied = pick('turnEffectsApplied');
const mayHaveExecuted = pick('schedulerMayHaveExecuted');

test('the newer mission revision from the budget notice cannot rearm the driver at the final save', async () => {
  const app = loadServerInternals(['TurnEnd', 'normalizeMission', 'createTurnSegmentBuilder'], { withEval: true });
  const mission = app.normalizeMission({ goal: 'check', autoMode: 'until-done', milestones: [{ id: 'a', desc: 'read' }] });
  const session = { id: 'sess_paused', turnSeq: 1, messages: [], mission: { ...mission, autoMode: 'supervised' } };
  const disk = { mission: { ...mission, changeSeq: 1 } };
  const saved = [];
  app.__eval(`(disk, saved) => {
    loadSession = async () => disk;
    DeliveryHooks.capture = null;
    turnJournalEntries = async () => [];
    saveTurnFinalSession = s => { saved.push([s.mission.changeSeq, s.mission.autoMode]); throw Error('reached save'); };
  }`)(disk, saved);
  const finish = () => app.TurnEnd.finish({ session, message: 'go', text: 'paused', ok: true, who: { engine: 'openai' },
    toolCalls: [], segments: app.createTurnSegmentBuilder(), onEvent() {}, incomplete: { reason: 'budget_guard' } });
  await assert.rejects(finish(), /reached save/);
  assert.deepEqual(saved[0], [1, 'supervised']);
  disk.mission = { ...disk.mission, changeSeq: 2, autoMode: 'off' };
  await assert.rejects(finish(), /reached save/);
  assert.deepEqual(saved[1], [2, 'off'], 'a manual takeover still wins');
  session.mission.autoMode = 'supervised';
  disk.mission = { ...mission, createdAt: 'new', changeSeq: 3 };
  await assert.rejects(finish(), /reached save/);
  assert.deepEqual(saved[2], [3, 'until-done'], 'a replacement mission keeps its mode');
});

test('a token pause survives the session header, tells the inbox once and waits for a new turn', async () => {
  const app = loadServerInternals(['TurnEnd', 'stewardNormalizeSessionTurn', 'stewardThreadStateFromHead',
    'stewardStoppedTarget', 'runAgentWake', 'stewardRecoveryEvent', 'stewardContinueUnfinishedGate'], { withEval: true });
  const id = 'sess_0123456789abcdef', session = { id, turnSeq: 3, stewardWatch: true, providerHistory: [{ role: 'user', content: 'go' }] };
  app.__eval(`head => {
    updateSessionMeta = async (_, patch) => applySessionMetaPatch(head, patch);
    readConfig = async () => ({});
    loadSession = async () => head;
    EventStreamHooks.pendingAgentWakeJobs = async () => [];
    StewardHooks.holdOf = async () => null;
  }`)(session);
  const run = { session, source: 'steward', stillOwned: true, owner: { turnSeqAtStart: 2 }, body: {},
    result: { ok: true, aborted: false, incompleteReason: 'budget_guard' } };
  await app.TurnEnd.outcome(run).write();
  assert.equal(run.result.ok, true);
  const last = session.stewardLastTurn;
  assert.deepEqual([last.ok, last.aborted, last.errorClass], [false, false, 'budget_guard']);
  assert.equal(app.stewardThreadStateFromHead(session).state, 'stopped');
  const event = () => app.stewardNormalizeSessionTurn(id, id, session, session.turnSeq);
  assert.equal(event().kind, 'budget');
  assert.equal(api.stewardSelfServePlan(event()), null);
  assert.equal(app.stewardStoppedTarget(session, null), 'thread');
  assert.equal(await app.stewardRecoveryEvent(id, id), null);
  assert.equal((await app.stewardContinueUnfinishedGate({ sessionId: id }, {})).allowed, false);
  assert.equal((await app.runAgentWake(id, 'boot')).skipped, 'budget_guard');
  session.mission = { autoMode: 'supervised' };
  assert.equal(event(), null, 'the mission change already carries the budget notice');
  const notice = api.__eval('stewardNormalizeMissionChange')({ sessionId: id, type: 'budget_tripped', seq: 8,
    cursor: { turnSeq: 3 }, detail: { axis: 'turn_tokens', spent: 0, reserveEstimate: 101, budget: 60 } });
  assert.equal(notice.kind, 'budget');
  assert.equal(notice.payload.reserveEstimate, 101);
  assert.match(notice.payload.summary, /101/);
  session.turnSeq++;
  assert.equal(app.stewardStoppedTarget(session, null), '');
  assert.equal((await app.runAgentWake(id, 'boot')).skipped, 'nothing_pending');
  await app.TurnEnd.outcome({ ...run, owner: { turnSeqAtStart: 3 }, result: { ok: true } }).write();
  assert.equal(event().kind, 'done');
  delete session.mission;
  session.stewardWatch = false;
  session.turnSeq++;
  await app.TurnEnd.outcome({ ...run, source: 'http', owner: { turnSeqAtStart: 4 } }).write();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.stewardLastTurn.seq, 5, 'a pause also leaves a record when watching is off');
  assert.equal(session.stewardLastTurn.errorClass, 'budget_guard');
});
const call = (fn, ...args) => { assert.equal(typeof fn, 'function', 'the function under test exists'); return fn(...args); };
// 与 09 收尾处同一口径:桥接名(serverId__tool)按 bridgedToolTier(按本次入参抬档,未知一律 exec),其余按 nativeToolTier。
const tierOf = tc => {
  const bare = api.unprefixedBridgedName(tc.name);
  return bare !== tc.name ? api.bridgedToolTier(bare, {}, tc.input || {}) : api.nativeToolTier(tc.name);
};
const effects = (calls, summary = {}) => call(turnEffectsApplied, summary, calls, tierOf);

test('providerTurnIncompleteReason: each way a turn can end without a complete answer', () => {
  const r = args => call(reasonOf, args);
  assert.equal(r({ finishReason: 'stop', text: '结论:已发送' }), '');
  assert.equal(r({ finishReason: 'stop', text: '' }), 'empty_reply');
  assert.equal(r({ finishReason: 'stop', text: '  \n ' }), 'empty_reply', 'whitespace-only is still empty');
  assert.equal(r({ finishReason: '', text: undefined }), 'empty_reply');
  assert.equal(r({ finishReason: 'length', text: '片段' }), 'output_limit');
  assert.equal(r({ finishReason: 'max_output_tokens', text: '' }), 'output_limit', 'truncation wins over empty');
  assert.equal(r({ finishReason: 'context_exceeded', text: '一半' }), 'context_exceeded');
  assert.equal(r({ finishReason: 'content_filter', text: '' }), 'content_filter');
  // 修前这两种停法根本不经过判定:回合没有最终答复,却不带 incompleteReason,定时任务照样记 succeeded。
  assert.equal(r({ loopAborted: true }), 'tool_loop');
  assert.equal(r({ toolCallLimit: true }), 'tool_call_limit');
  // 回合 token 预算保护(budgetGuardTurnTokensV1,默认关)与上限停同一类:停在最终回答之前(修前同样不带原因)。
  assert.equal(r({ budgetGuard: true }), 'budget_guard');
  assert.equal(r({ budgetGuard: true, finishReason: 'stop', text: '' }), 'budget_guard');
  assert.equal(r({ loopAborted: true, toolCallLimit: true, finishReason: 'length' }), 'tool_loop', 'the guard stop is the most specific cause');
  assert.equal(r({ toolCallLimit: true, budgetGuard: true }), 'tool_call_limit');
  assert.equal(call(reasonOf), 'empty_reply');
});

test('turnEffectsApplied: the existing turn-summary ledger counts', () => {
  assert.equal(call(turnEffectsApplied, {}, [], tierOf), false);
  assert.equal(call(turnEffectsApplied, null, null, tierOf), false);
  assert.equal(effects([], { filesChanged: [{ path: 'C:\\out\\日报.md', op: 'create', revertible: true }] }), true);
  assert.equal(effects([], { artifacts: [{ path: 'C:\\out\\日报.pdf', kind: 'pdf' }] }), true);
  assert.equal(effects([], { irreversible: [{ kind: 'network', name: 'http_request', ok: true }] }), true);
  // 不可逆账也记失败的 exec,但账条只带 ok、不带结果:分不清「跑了、以非零码结束」与「执行前就被拒」。账里失败的那几条
  // 由下一件按工具结果逐条判(见「failed calls that reached their target」),账本身只认没失败的。
  assert.equal(effects([], { irreversible: [{ kind: 'exec', name: 'powershell_run', ok: false }] }), false);
  assert.equal(call(turnEffectsApplied, { filesChanged: [{ path: 'x' }] }, [], undefined), true, 'the ledger alone needs no tier function');
});

test('turnEffectsApplied: successful calls above the read tier count; reads, refusals and failures do not', () => {
  const ok = { ok: true };
  // 只读档(含 todo_write / mission_update 这类规划元数据写)不算副作用。
  assert.equal(effects([{ name: 'file_read', result: ok }, { name: 'web_search', result: ok }, { name: 'todo_write', result: ok }, { name: 'mission_update', result: ok }]), false);
  assert.equal(effects([{ name: 'file_write', result: { ok: true, op: 'create' } }]), true);
  // 幂等跳过(同一路径同内容):与回合摘要同一口径,什么都没改。
  assert.equal(effects([{ name: 'file_write', result: { ok: true, op: 'skip' } }]), false);
  assert.equal(effects([{ name: 'http_request', result: { ok: true, status: 200 } }]), true);
  assert.equal(effects([{ name: 'orchestrate_agents', result: { ok: true, runId: 'r' } }]), true, 'delegated work may have acted');
  // 失败的各种写法:被拒 / 参数不合格 / 死循环护栏拦下 / MCP isError / ACC 只回 {error} / success:false / JSON 串与 MCP 文本数组。
  for (const result of [{ ok: false, error: 'denied by user' }, { ok: false, loopAborted: true }, { isError: true, content: [] },
    { error: 'window not found' }, { success: false }, JSON.stringify({ ok: false, error: 'x' }), [{ type: 'text', text: '{"ok":false}' }]]) {
    assert.equal(effects([{ name: 'http_request', result }]), false, JSON.stringify(result));
  }
  assert.equal(effects([{ name: 'http_request', result: { ok: true, error: '' } }]), true);
  assert.equal(effects([{ name: 'http_request', result: { success: true, error: 'warning only' } }]), true);
  // 桥接:未知工具按 exec(漏判的代价是重跑出第二封邮件);已知只读族不算。
  assert.equal(effects([{ name: 'mail__send_email', result: { content: [{ type: 'text', text: 'sent' }] } }]), true);
  assert.equal(effects([{ name: 'acc__screenshot', result: { success: true } }, { name: 'acc__list_windows', result: ok }]), false);
  // tool_invoke_* 代理按【真正被调用的工具】判(02f unwrapToolInvokeCall)。
  assert.equal(effects([{ name: 'tool_invoke_exec', input: { name: 'file_read', arguments: { path: 'a' } }, result: ok }]), false);
  assert.equal(effects([{ name: 'tool_invoke_read', input: { name: 'mail__send_email', arguments: {} }, result: ok }]), true);
  // 结果读不出来(纯文本)不当失败;分档函数抛错按最严的 exec 算。
  assert.equal(effects([{ name: 'powershell_run', result: 'done' }]), true);
  assert.equal(call(turnEffectsApplied, {}, [{ name: 'file_read', result: ok }], () => { throw new Error('boom'); }), true);
  assert.equal(call(turnEffectsApplied, {}, [{ name: 'file_write', result: ok }], undefined), false, 'without a tier source only the ledger counts');
  assert.equal(effects([null, {}, { name: '' }]), false);
});

// 修前「失败的调用一律不算」:脚本把日报发出去之后以退出码 1 结束、模型最后回空 → 记 failed/empty_reply,计一次连败,
// 管家还会替它自动发「继续」,于是再发一封。02f 不可逆账的头注早写明「exec 结果失败也记账 —— 命令已跑,副作用可能已发生」。
// 现在失败结果里带着「已经执行到了目标」证据的照样算;执行前的拒绝照旧不算。
test('turnEffectsApplied: failed calls that reached their target count; refusals before execution do not', () => {
  const ran = (code, extra = {}) => ({ ok: false, code, timedOut: false, interrupted: false, stdout: '', stderr: '', ...extra });
  // ① 进程跑起来过(04 runProcess 的收尾载荷):非零退出、被信号终止(code:null)、超时被杀、被中断。
  for (const result of [ran(1, { error: '进程以退出码 1 结束' }), ran(4294967295), ran(null, { error: '进程被信号终止' }),
    ran(-1, { timedOut: true, error: '命令超过 60000ms 仍未结束,已终止' }), ran(-1, { interrupted: true, budgetKilled: true }),
    JSON.stringify(ran(2))]) {
    assert.equal(effects([{ name: 'powershell_run', result }]), true, JSON.stringify(result));
    assert.equal(effects([{ name: 'script_run', result }]), true, JSON.stringify(result));
  }
  // tool_invoke_exec 代理也按目标工具算。
  assert.equal(effects([{ name: 'tool_invoke_exec', input: { name: 'powershell_run', arguments: { command: 'x' } }, result: ran(1) }]), true);
  // ② 请求到了对端:拿到 HTTP 状态码的失败请求(4xx / 5xx)。
  assert.equal(effects([{ name: 'http_request', result: { ok: false, statusCode: 500, redirected: false } }]), true);
  // 进程根本没起来:runProcess 合成的 -1、两个布尔都是 false(spawn 失败 / 工作目录不存在)。
  assert.equal(effects([{ name: 'powershell_run', result: ran(-1, { error: '无法启动进程 powershell.exe: spawn ENOENT' }) }]), false);
  assert.equal(effects([{ name: 'script_run', result: ran(-1, { error: '工作目录不存在: C:\\nope' }) }]), false);
  // 执行前的拒绝:code 是字符串或缺席,没有两个布尔。
  for (const result of [{ ok: false, code: 'invalid_args', error: 'command 不能为空' }, { ok: false, code: 'workspace_outside', error: '不在工作区' },
    { ok: false, code: 'windows_only', error: '本机没有 PowerShell' }, { ok: false, error: 'denied by user' },
    { ok: false, error: '连续 5 次相同工具调用，已停止本轮以避免死循环', loopAborted: true }, { ok: false, argsInvalid: true, error: '参数被截断' },
    { ok: false, error: 'ECONNREFUSED', failClass: 'network' }, { isError: true, code: -32603, content: [] }, { ok: false, code: 1 }]) {
    assert.equal(effects([{ name: 'powershell_run', result }]), false, JSON.stringify(result));
    assert.equal(effects([{ name: 'http_request', result }]), false, JSON.stringify(result));
  }
  // 只读档照旧不算,即使它跑了进程、以非零码结束(git_status 在非仓库目录里退出码 128)。
  assert.equal(effects([{ name: 'git_status', result: ran(128) }]), false);
});

test('steward self-serve never auto-retries a scheduled turn whose actions may already have executed', () => {
  const sid = 'sess_0123456789abcdef';
  const head = errorClass => ({ id: sid, turnSeq: 3, launchedBy: 'steward', updatedAt: new Date().toISOString(),
    stewardLastTurn: { seq: 3, ok: false, aborted: false, errorClass, at: new Date().toISOString(),
      scheduler: { taskId: 'task_1', runId: 'run_1', occurrenceKey: 'k', state: 'settled' } } });
  // 13s 落的账 → 13i 第四源归一的收件箱事件 → 13p 自理意图。整条链用真函数串起来。
  const mayRun = api.stewardNormalizeSessionTurn(sid, sid, head('may_have_executed:empty_reply'), 3);
  assert.equal(mayRun.kind, 'failed', 'the turn is still reported (not succeeded)');
  assert.equal(mayRun.payload.errorClass, 'may_have_executed:empty_reply');
  assert.equal(api.stewardSelfServePlan(mayRun), null, 'may-have-executed: only the steward turn layer, no automatic 「继续」');
  // 对照:什么都没执行的空回复照旧是可自动重试的失败(修前口径不变)。
  const plain = api.stewardNormalizeSessionTurn(sid, sid, head('empty_reply'), 3);
  assert.equal(api.stewardNormalizeSessionTurn(sid, sid, head('budget_guard'), 3).kind, 'failed', 'scheduled outcomes keep their own classification');
  assert.equal(api.stewardSelfServePlan(plain)?.intent, 'retry');
  assert.equal(api.stewardSelfServePlan(plain)?.args?.message, '继续');
  // 5 秒窗口合并后 errorClass 取最新、其余进 errorClasses:只要有一条是「可能已经执行」就不自动动手。
  const merged = { ...plain, payload: { ...plain.payload, errorClass: 'empty_reply', errorClasses: ['may_have_executed:tool_loop', 'empty_reply'] } };
  assert.equal(api.stewardSelfServePlan(merged), null);
  // 班组节点失败(run 类)不受影响。
  assert.equal(api.stewardSelfServePlan({ kind: 'failed', sessionId: sid, runId: 'run_9', payload: { nodeId: 'n1', errorClass: 'timeout' } })?.intent, 'retry');
  // 前缀判据本身:只认字符串前缀。
  assert.equal(call(mayHaveExecuted, 'may_have_executed:output_limit'), true);
  for (const value of ['empty_reply', 'permission_denied', '', null, undefined, 42, ['may_have_executed:x']]) {
    assert.equal(call(mayHaveExecuted, value), false, JSON.stringify(value));
  }
});

test('the steward explains "may have executed" from the one error-class table', () => {
  const row = api.ERROR_CLASSES.may_have_executed;
  assert.ok(row && row.zh && row.next, 'ERROR_CLASSES has the may_have_executed entry');
  assert.equal(api.stewardFailureExplain('may_have_executed:empty_reply'), `${row.zh} · 下一步:${row.next}`);
  assert.equal(api.stewardFailureExplain('may_have_executed:tool_loop'), `${row.zh} · 下一步:${row.next}`);
  // 没有副作用、记成 failed 的那几种原因也说得出人话(修前一律「未知类别(empty_reply)」)。
  for (const reason of ['empty_reply', 'output_limit', 'context_exceeded', 'content_filter', 'tool_loop', 'tool_call_limit', 'budget_guard']) {
    const entry = api.ERROR_CLASSES[reason];
    assert.ok(entry && entry.zh && entry.next, `ERROR_CLASSES has ${reason}`);
    assert.equal(api.stewardFailureExplain(reason), `${entry.zh} · 下一步:${entry.next}`);
  }
  // 整词命中照旧优先;冒号前的类名也不认识时如实说未知并带原词。
  const idle = api.ERROR_CLASSES.idle_timeout;
  assert.equal(api.stewardFailureExplain('idle_timeout'), `${idle.zh} · 下一步:${idle.next}`);
  assert.equal(api.stewardFailureExplain('made_up:thing'), '未知类别(made_up:thing)');
  assert.equal(api.stewardFailureExplain(':x'), '未知类别(:x)');
});
