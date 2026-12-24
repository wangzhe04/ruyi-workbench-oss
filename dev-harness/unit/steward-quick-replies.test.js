#!/usr/bin/env node
'use strict';

// 第117波 117d（27 号文 §8.13「你可以说」）：快捷回复来源的确定性优先级真值表。
// 与 dev-harness/unit/steward-presence.test.js 同款约定：ESM 模块经 data: URL 动态 import 到
// node:test，零磁盘、零 DOM、每条用例只构造字面量。
//
// 断的是这条优先级，一格都不许错位：
//   待决的选项（question 的候选答案 ＞ permission 的允许／拒绝）
//     ＞ 线程最后一句是问句（以 ？? 结尾）
//     ＞ 五态默认（stopped／done → 继续＋换个法子；running／dispatching → 先停一下；其余 → 继续）
// 另外：条数上限 3；question 无可用选项时【不是空手而归】，要落到下一优先级；纯函数（不改入参）。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODULE_PATH = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', 'steward-drawer.js');
const moduleSource = fs.readFileSync(MODULE_PATH, 'utf8');
let modulePromise;
function loadModule() {
  if (!modulePromise) {
    // steward-drawer.js 顶层 import 了 mission-state / net / thread-facts / turn-activity /
    // steward-chips —— 直接 import 磁盘文件即可（它们都是浏览器无关的纯 ESM，模块顶层零 DOM 触碰）。
    modulePromise = import(require('node:url').pathToFileURL(MODULE_PATH).href);
  }
  return modulePromise;
}
// t 用恒等函数：真值表只关心「选了哪条键」，不关心中英文案。
const t = key => key;
const K = suffix => `stewardShell.drawer.reply.${suffix}`;

function questionPending(options) {
  return {
    id: 'iv_q1',
    type: 'question',
    sessionId: 'sess_a',
    questions: [{ id: 'framework', question: '接着用哪个？', answerMode: 'single', options }],
  };
}

describe('quickRepliesFor: 常量与形状', () => {
  // 117l D4 重钉（用户第四轮走查①③）：11 → 13。多的两项是「它在问你」问答卡与「更多」这个容器
  // 本身；接力／三问／验收项／现场四块【搬进】容器，一块没少、顺序没变（companion 就钉这一半）。
  // 121-K6b 重钉：13 → 14。多的一项是 §2.6「按五态一段」里排队那一段（stewardDrawerQueue）；
  // 同一刀把卡头排到最前、元信息一行紧随其后（顺序即契约，见下面那条 companion）。
  it('上限常量是 3，且导出的区块顺序表是冻结的 14 项（区块顺序即契约）', async () => {
    const { STEWARD_QUICK_REPLIES_MAX, STEWARD_DRAWER_BLOCK_IDS } = await loadModule();
    assert.equal(STEWARD_QUICK_REPLIES_MAX, 3);
    assert.equal(STEWARD_DRAWER_BLOCK_IDS.length, 14);
    assert.equal(Object.isFrozen(STEWARD_DRAWER_BLOCK_IDS), true);
  });

  it('companion：折进「更多」的四块仍在顺序表里，顺序没变（搬家不是删块）', async () => {
    const { STEWARD_DRAWER_BLOCK_IDS, STEWARD_DRAWER_MORE_BLOCK_IDS } = await loadModule();
    assert.equal(Object.isFrozen(STEWARD_DRAWER_MORE_BLOCK_IDS), true);
    assert.deepEqual([...STEWARD_DRAWER_MORE_BLOCK_IDS],
      ['stewardDrawerRelay', 'stewardDrawerActivity', 'stewardDrawerAcceptance', 'stewardDrawerScene']);
    const inOrder = STEWARD_DRAWER_BLOCK_IDS.filter(id => STEWARD_DRAWER_MORE_BLOCK_IDS.includes(id));
    assert.deepEqual(inOrder, [...STEWARD_DRAWER_MORE_BLOCK_IDS]);
  });

  it('完全不传入参也不抛，落到「其余五态」的默认：继续', async () => {
    const { quickRepliesFor } = await loadModule();
    assert.deepEqual(quickRepliesFor().map(reply => reply.label), [K('continue')]);
    assert.deepEqual(quickRepliesFor({}).map(reply => reply.label), [K('continue')]);
  });

  it('纯函数：入参被冻结也照跑（不写回 pending / questions / options）', async () => {
    const { quickRepliesFor } = await loadModule();
    const options = Object.freeze([Object.freeze({ id: 'a', label: 'A' })]);
    const pending = Object.freeze(questionPending(options));
    Object.freeze(pending.questions);
    Object.freeze(pending.questions[0]);
    const input = Object.freeze({ pending, lastAssistantText: '随便一句。', state: 'running', t });
    assert.equal(quickRepliesFor(input).length, 1);
    assert.equal(quickRepliesFor(input).length, 1);   // 二次调用结果不漂移
  });
});

describe('quickRepliesFor: ① 待决优先（question）', () => {
  it('question 的候选答案（至多 3 个），label 缺失时回落 value（与 interaction-prompts.js 同口径）', async () => {
    const { quickRepliesFor } = await loadModule();
    const replies = quickRepliesFor({
      pending: questionPending([
        { id: 'react', label: 'React' },
        { id: 'vue', value: 'Vue' },        // 只有 value：走 opt.label || opt.value
        { id: 'svelte', label: 'Svelte' },
      ]),
      lastAssistantText: '要不要继续？',      // 问句在场也不许抢在待决前面
      state: 'stopped',                      // 五态默认同理
      t,
    });
    assert.deepEqual(replies.map(reply => reply.label), ['React', 'Vue', 'Svelte']);
    assert.deepEqual(replies.map(reply => reply.kind), ['question', 'question', 'question']);
    assert.deepEqual(replies.map(reply => reply.optionId), ['react', 'vue', 'svelte']);
    assert.equal(replies[0].interventionId, 'iv_q1');
    assert.equal(replies[0].questionId, 'framework');
  });

  it('一排按钮答不完的题只给一枚「在窗口里回答」；一句话的框只给收得下话的题', async () => {
    const { quickRepliesFor, questionTakesWords } = await loadModule();
    const options = ['a', 'b', 'c', 'd'].map(id => ({ id, label: id })), one = (more, count = 2) => ({ id: 'q', question: '？', answerMode: 'single', allowOther: true, options: options.slice(0, count), ...more });
    const text = { id: 'w', question: '名字', answerMode: 'text', allowOther: false, options: [] };
    for (const [name, questions, inWindow, words] of [
      ['两个选项', [one()], false, true], ['两个选项，不收别的话', [one({ allowOther: false })], false, false],
      ['四个选项', [one({}, 4)], true, true], ['四个选项，不收别的话', [one({ allowOther: false }, 4)], true, false],
      ['可以多选', [one({ answerMode: 'multiple' })], true, true], ['两问', [one(), text], true, false], ['一格文字', [text], false, true], ['题还没到', [], false, true],
    ]) {
      const pending = { id: 'iv_q1', type: 'question', sessionId: 'sess_a', questions }, replies = quickRepliesFor({ pending, state: 'needs_you', t });
      assert.equal(replies.some(reply => reply.kind === 'window'), inWindow, name); assert.equal(questionTakesWords(pending), words, name);
      if (inWindow) assert.deepEqual(replies, [{ kind: 'window', interventionId: 'iv_q1', label: K('inWindow') }], name);
    }
  });

  it('question 没有可用选项（空 options／缺 id／缺文案）时落到下一优先级，不是空手而归', async () => {
    const { quickRepliesFor } = await loadModule();
    const noOptions = quickRepliesFor({ pending: questionPending([]), lastAssistantText: '还继续吗？', state: 'done', t });
    assert.deepEqual(noOptions.map(reply => reply.label), [K('yes'), K('no')]);
    const brokenOptions = quickRepliesFor({
      pending: questionPending([{ label: '没有 id' }, { id: 'x' }]),
      lastAssistantText: '这句不是问句。',
      state: 'done',
      t,
    });
    assert.deepEqual(brokenOptions.map(reply => reply.label), [K('continue'), K('otherWay')]);
  });
});

describe('quickRepliesFor: ① 待决优先（permission）', () => {
  it('permission 给「允许」「拒绝」两条，并盖过问句与五态', async () => {
    const { quickRepliesFor } = await loadModule();
    const replies = quickRepliesFor({
      pending: { id: 'perm_1', type: 'permission', sessionId: 'sess_a', toolName: 'powershell_run' },
      lastAssistantText: '要我跑这条命令吗？',
      state: 'running',
      t,
    });
    assert.deepEqual(replies.map(reply => reply.label), [K('allow'), K('deny')]);
    assert.deepEqual(replies.map(reply => reply.behavior), ['allow', 'deny']);
    assert.equal(replies[0].interventionId, 'perm_1');
  });

  // 117j UX-F6 复核（review-steward-ux.md 标的是「待复核：抽屉挂 permission 待决时『你可以说』
  // 应给『允许/拒绝』」）：用 **GET /api/interventions 真实回的那一行**（13d 的 pending 行形状：
  // id/type/sessionId/missionId/requestedAt/interventionVersion/toolName/tier/revertible/input/
  // deliverable/live 全带上）再跑一遍。结论：**不是 bug** —— 判据读的是 pending.type 与 pending.id，
  // 真实形状上本来就成立。这条用例把结论钉住，免得下次又靠读代码推一遍。
  it('UX-F6 复核：真实 /api/interventions 行形状下同样给「允许」「拒绝」', async () => {
    const { quickRepliesFor } = await loadModule();
    const realRow = {
      id: 'iv_9f2c', type: 'permission', sessionId: 'sess_a', missionId: 'sess_a',
      requestedAt: '2026-09-07T02:11:04.512Z', interventionVersion: 1,
      toolName: 'powershell_run', tier: 'exec', revertible: false,
      runId: '', proposedBy: '', task: '',
      input: { command: 'git status' },
      questionSummary: '', questions: [], context: '',
      planSummary: '', replanSummary: '', replanTriggerType: '', replanNodeId: '',
      deliverable: true, live: true,
    };
    const replies = quickRepliesFor({ pending: realRow, lastAssistantText: '', state: 'needs_you', t });
    assert.deepEqual(replies.map(reply => reply.label), [K('allow'), K('deny')]);
    assert.deepEqual(replies.map(reply => reply.behavior), ['allow', 'deny']);
    assert.equal(replies[0].interventionId, 'iv_9f2c');
    assert.equal(replies[0].kind, 'permission');
  });

  it('plan／pool／replan 这些本波不做快捷回复的类型，落到下一优先级', async () => {
    const { quickRepliesFor } = await loadModule();
    for (const type of ['plan', 'pool', 'replan']) {
      const replies = quickRepliesFor({ pending: { id: 'iv', type }, lastAssistantText: '走这个方案吗？', state: 'running', t });
      assert.deepEqual(replies.map(reply => reply.label), [K('yes'), K('no')], type);
    }
  });
});

describe('quickRepliesFor: ② 问句优先于五态', () => {
  it('中文问号与英文问号都算问句，给「好，就这样」「先不要」', async () => {
    const { quickRepliesFor } = await loadModule();
    for (const tail of ['要我接着做吗？', 'Shall I continue?']) {
      const replies = quickRepliesFor({ lastAssistantText: tail, state: 'running', t });
      assert.deepEqual(replies.map(reply => reply.label), [K('yes'), K('no')], tail);
      assert.deepEqual(replies.map(reply => reply.kind), ['say', 'say']);
    }
  });

  it('问号不在句尾就不算问句（「？」在中间只是转述），回落五态默认', async () => {
    const { quickRepliesFor } = await loadModule();
    const replies = quickRepliesFor({ lastAssistantText: '你问我要不要继续？我先把表做完。', state: 'running', t });
    assert.deepEqual(replies.map(reply => reply.label), [K('holdOn')]);
  });
});

describe('quickRepliesFor: ③ 五态默认', () => {
  const table = [
    ['stopped', ['continue', 'otherWay']],
    ['done', ['continue', 'otherWay']],
    ['running', ['holdOn']],
    ['dispatching', ['holdOn']],
    ['needs_you', ['continue']],       // 有待决时走 ①；这里是「需要你但没有待决」的兜底
    ['quick_ask', ['continue']],
    ['', ['continue']],
  ];
  for (const [state, expected] of table) {
    it(`五态 ${state || '(空)'} → ${expected.join('／')}`, async () => {
      const { quickRepliesFor } = await loadModule();
      const replies = quickRepliesFor({ lastAssistantText: '我把表做完了。', state, t });
      assert.deepEqual(replies.map(reply => reply.label), expected.map(K));
      assert.equal(replies.every(reply => reply.kind === 'say' && reply.text === reply.label), true);
      assert.equal(replies.length <= 3, true);
    });
  }
});

describe('lastSaySentences: 「它刚说」取原话前 ≤3 句', () => {
  it('按 。！？.!? 切句，取前三句，原话不改写', async () => {
    const { lastSaySentences } = await loadModule();
    assert.equal(lastSaySentences('一。二！三？四。'), '一。二！三？');
    assert.equal(lastSaySentences('One. Two! Three? Four.'), 'One. Two! Three?');
  });
  it('不足三句就整段返回；没有句末标点也不截断；空串回空串', async () => {
    const { lastSaySentences } = await loadModule();
    assert.equal(lastSaySentences('只有一句话'), '只有一句话');
    assert.equal(lastSaySentences('两句。第二句'), '两句。第二句');
    assert.equal(lastSaySentences(''), '');
    assert.equal(lastSaySentences(null), '');
  });
  it('可自定句数上限（≥1）', async () => {
    const { lastSaySentences } = await loadModule();
    assert.equal(lastSaySentences('一。二。三。', 1), '一。');
    assert.equal(lastSaySentences('一。二。三。', 0), '一。');
  });
});
