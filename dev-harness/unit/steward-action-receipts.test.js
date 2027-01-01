#!/usr/bin/env node
'use strict';

// 第 124 波 P3（40 号文 §2 ③ A01「它说已安排／已发送，真发了吗？」）：**回执三态的真值表。**
//
// 被钉的是一句话：**一条 action 做没做成，只看 `result`，模型 `say` 里那句话一个字都不看。**
// 38 号文 §7 ④ 已经裁决过：下一档不该是关键词表（匹配「已经递了／按钮在下面」这类完成时陈述
// 既脆弱又要维护中英词表），而是让「我做了什么」结构化到 actions 里再判。
//
// 三态：
//   · result.ok === true  → 'done'
//   · result.ok === false → 'failed'（含 propose_required：被降级成按钮＝还没做）
//   · 其余                → 'no_receipt'「我发起了，但没拿到回执」
//
// **第三态是本刀补出来的那一格**。修前那一行是两值的：
//   `const okFlag = !(result && result.ok === false);`
// 于是「压根没有 result」被算进了「做成了」—— 系统手上没有任何回执，牌子却替模型把话说圆了，
// 那正是 A01 要挡的那种谎。在途回合今天走不到这一格（13p 两处 executed.push 都给 row.result
// 赋了值），它是给【回放】留的：落盘的章是历史数据，老回合／被截断的行都可能没有这个键，
// 而回放与 live 走同一个渲染入口。下面「历史章」那一组用例守的就是它。
//
// 与 steward-quick-replies / steward-focus-thread 两件同款约定：ESM 模块直接 import 磁盘文件到
// node:test，零磁盘写、零 DOM、每条用例只构造字面量。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
require('../lib/self-isolate-home.js');
const srv = require('../../ruyi-workbench/app/server.js');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MODULE_PATH = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', 'steward-conversation.js');
describe('executable steward proposals', () => {
  const reminder = { title: '提醒', schedule: { kind: 'once', date: '2099-01-01', at: '13:00' }, payload: { kind: 'reminder', text: '查看结果' } };
  const act = args => ({ kind: 'tool', tool: 'steward_schedule_create', label: '排13:00提醒', args });
  const parse = acts => srv.stewardParseReply(JSON.stringify({ say: '提醒', why: '', actions: [], acts })).acts;
  it('rejects incomplete and past reminders before rendering, retains valid ones', () => {
    assert.equal(parse([act({})]).length, 0);
    assert.equal(parse([act({ ...reminder, schedule: { ...reminder.schedule, date: '2000-01-01' } })]).length, 0);
    assert.equal(parse([act(reminder)]).length, 1);
    assert.equal(parse([{ kind: 'open_thread', label: '打开' }]).length, 0);
  });
  it('receipts remove completed/invalid duplicates regardless of argument key order', () => {
    const args = { message: '继续', sessionId: 'sess_test' };
    const proposal = { kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: 'sess_test', message: '继续' } };
    for (const result of [{ ok: true }, { ok: false, error: 'invalid_request' }]) {
      assert.equal(srv.stewardDowngradeActions([{ tool: proposal.tool, args, result }], [proposal]).length, 0);
    }
    assert.equal(srv.stewardDowngradeActions([{ tool: proposal.tool, args, result: { ok: false, error: 'steward.busy' } }], [proposal]).length, 1);
    assert.equal(srv.stewardDowngradeActions([{ tool: proposal.tool, args, result: { ok: false, error: 'propose_required' } }], [proposal]).length, 1);
    assert.equal(srv.stewardDowngradeActions([], [proposal], [{ tool: proposal.tool, args, result: {ok:true} }]).length, 0);
    assert.equal(srv.stewardDowngradeActions([{ tool: proposal.tool, args, result: {ok:false,error:'propose_required'} }], [], [{ tool: proposal.tool, args, result: {ok:true} }]).length, 0);
  });
  it('keeps an omitted monitor proposal, with an explicit label and no bundled permissions', () => {
    const tool = 'steward_thread_permission', args = { sessionId: 'sess_check', capabilities: { watch: false } };
    const result = { ok: false, error: 'propose_required', reason: 'confirm_required' };
    const acts = srv.stewardDowngradeActions([], [], [{ tool, args, result }]);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].label, '停止看管');
    assert.ok(acts[0].confirmItems.some(line => line.includes('sess_check')));
    assert.equal(parse([{ kind: 'tool', tool, args: { ...args, permissionMode: 'plan' } }]).length, 0);
  });
  it('unattended downgrade cannot turn an invalid reminder into a button', () => {
    assert.equal(srv.stewardDowngradeActions([{ tool: 'steward_schedule_create', args: {}, result: { ok: false, error: 'propose_required' } }], []).length, 0);
  });
  it('a missing launch receipt preserves the thread id and does not offer a duplicate launch', async () => {
    const { functionBlock } = require('../lib/source-slice');
    const read = file => require('node:fs').readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', file), 'utf8');
    const src = read('13k-steward-threads.js');
    const context = require('node:vm').createContext({
      stewardUnattendedByModel: () => false, stewardSaidByUser: async () => true, stewardResolveThreadCwd: async () => ({ ok: true, cwd: '/project' }),
      openThread: async ({ shape }) => { const session = { id: 'sess_existing', title: 'Check' }; await shape?.(session); return session; },
      stewardLaunchTurn: () => Object.assign(Promise.resolve(null), { registration: Promise.resolve(null) }), isModelRefusal: () => false,
      stewardAppendDecision() {}, stewardThreadPermissionMode: () => 'default', stewardBasisOf: () => ({}),
      ThreadMemoryHooks: {}, StewardHooks: { stillMay: async () => null, planResources: async () => null, applyThreadTier: () => ({ tier: 'fast' }) }, buildStewardBrief: srv.buildStewardBrief,
      stewardTurnQuotaTake: () => true, stewardTurnKeyOf: () => 'turn', nowIso: () => '', stewardCarryTaint: () => null,
      stewardSanitizeText: String, sessionTextPrefix: String, STEWARD_QUICK_KIND: 'quick_ask',
      STEWARD_TITLE_MAX: 24, STEWARD_QUICK_ASKS_PER_TURN: 2, STEWARD_QUICK_QUESTION_CHARS: 1000,
    });
    const names = ['stewardImplThreadNew', 'stewardImplQuickAsk', 'stewardDelegationSteps', 'stewardThreadResources', 'stewardCreateThreadSession', 'stewardUnconfirmedLaunch', 'stewardNoModel'];
    require('node:vm').runInContext([functionBlock(read('13j-steward-tool-base.js'), 'stewardFail'),
      functionBlock(read('06i-steward-core.js'), 'stewardChatCapableProvider'), functionBlock(read('06i-steward-core.js'), 'stewardChatModelAllowed'),
      functionBlock(read('13j-steward-tool-base.js'), 'stewardSelectedUploads'), functionBlock(read('13j-steward-tool-base.js'), 'stewardPickedRoute'),
      ...names.map(name => functionBlock(src, name))].join('\n'), context);
    for (const [tool, launch, args] of [
      ['steward_thread_new', context.stewardImplThreadNew, { brief: { userText: 'Check' } }],
      ['steward_quick_ask', context.stewardImplQuickAsk, { question: 'Check' }],
    ]) {
      const result = await launch(args, {}, {});
      assert.equal(result.ok, false);
      assert.equal(result.reason, 'launch_unconfirmed');
      assert.equal(result.sessionId, 'sess_existing');
      assert.equal(srv.stewardDowngradeActions([], [{ kind: 'tool', tool, args }], [{ tool, args, result }]).length, 0);
    }
  });
});
let modulePromise;
function loadModule() {
  // 这条链上的 state.js 会在模块顶层写一次 `window.state` 的兼容层 —— 给它一个 window 别名即可，
  // 不引入任何 DOM。测出来的仍是纯函数本身。
  if (!globalThis.window) globalThis.window = globalThis;
  if (!modulePromise) modulePromise = import(pathToFileURL(MODULE_PATH).href);
  return modulePromise;
}

describe('stewardActionReceiptState —— 回执三态', () => {
  it('三个态名就这三个，一个不多一个不少', async () => {
    const { STEWARD_RECEIPT_STATES } = await loadModule();
    assert.deepEqual([...STEWARD_RECEIPT_STATES], ['done', 'failed', 'no_receipt']);
  });

  it('真回执 ok:true → done', async () => {
    const { stewardActionReceiptState } = await loadModule();
    assert.equal(stewardActionReceiptState({ ok: true }), 'done');
    assert.equal(stewardActionReceiptState({ ok: true, sessionId: 'sess_x' }), 'done');
  });

  it('明确失败 ok:false → failed（含被降级成按钮的 propose_required）', async () => {
    const { stewardActionReceiptState } = await loadModule();
    assert.equal(stewardActionReceiptState({ ok: false, error: 'not_found' }), 'failed');
    assert.equal(stewardActionReceiptState({ ok: false, error: 'propose_required' }), 'failed');
  });

  // ── 本刀补出来的那一格：没有回执 ≠ 做成了 ──────────────────────────────────
  it('压根没有 result → no_receipt（修前这一格被算成 done）', async () => {
    const { stewardActionReceiptState } = await loadModule();
    assert.equal(stewardActionReceiptState(undefined), 'no_receipt');
    assert.equal(stewardActionReceiptState(null), 'no_receipt');
  });

  it('result 不是对象 / 没有 ok 键 → no_receipt（不猜，也不默认成功）', async () => {
    const { stewardActionReceiptState } = await loadModule();
    assert.equal(stewardActionReceiptState(''), 'no_receipt');
    assert.equal(stewardActionReceiptState('ok'), 'no_receipt');   // 字符串 'ok' 不是回执
    assert.equal(stewardActionReceiptState(0), 'no_receipt');
    assert.equal(stewardActionReceiptState({}), 'no_receipt');
    assert.equal(stewardActionReceiptState({ sessionId: 'sess_x' }), 'no_receipt');
  });

  it('ok 是真值但不是 true 也不算回执（严格 === true，不吃 1/"true"）', async () => {
    const { stewardActionReceiptState } = await loadModule();
    assert.equal(stewardActionReceiptState({ ok: 1 }), 'no_receipt');
    assert.equal(stewardActionReceiptState({ ok: 'true' }), 'no_receipt');
    // 反过来同样严格：ok 是假值但不是 false，不许被读成「明确失败」
    assert.equal(stewardActionReceiptState({ ok: 0 }), 'no_receipt');
    assert.equal(stewardActionReceiptState({ ok: null }), 'no_receipt');
  });

  it('历史章那一组：落盘的老行没有 result 键时，说的是「没拿到回执」而不是「做成了」', async () => {
    const { stewardActionReceiptState } = await loadModule();
    // 形状照抄 13p executed.push 的行，但把 result 整个摘掉（= 老回合／被截断的章）
    const legacyRow = { tool: 'steward_thread_continue', args: { sessionId: 'sess_x' }, label: '接着办' };
    assert.equal(stewardActionReceiptState(legacyRow.result), 'no_receipt');
  });

  it('纯函数：不改入参', async () => {
    const { stewardActionReceiptState } = await loadModule();
    const input = { ok: false, error: 'not_found' };
    const snapshot = JSON.stringify(input);
    stewardActionReceiptState(input);
    assert.equal(JSON.stringify(input), snapshot);
  });
});
