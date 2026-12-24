'use strict';
// 管家在真机走查里做错的几件小事(3.1.0-rc.13):同一句话递两遍、已经在盯还要按钮、关着的功能答「能」、
// 上百个工具按字母报前六个、搜索到时间了却像「没找到」。真会话、真工具门、真回合,只有模型端点是假件。
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const { sayTo } = require('../lib/say-in-process');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-repeat-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let fake, s, cfg, seq = 0;

before(async () => {
  fake = await startFakeProvider({ handler: req => {
    const last = String(req.messages.filter(m => m.role === 'user').at(-1)?.content || '');
    if (last.includes('FAIL_ONCE')) return { status: 400, json: { error: { message: 'bad' } } };
    return { frames: textFrames(['机动还剩 490 元。']), delayMs: last.includes('SLOW') ? 1500 : 1 };
  } });
  s = loadServerInternals(['ThreadHooks', 'readConfig', 'writeConfig', 'createSession', 'updateSessionMeta', 'loadSession', 'StewardHooks', 'stewardLaunchingTurns', 'stewardRelayChannelFor',
    'stewardUserAskedWatch', 'stewardFittingTools', 'stewardSearchTimedOut', 'stewardSearchRowForModel', 'stewardNormalizeAct', 'buildStewardDigestLine',
    'stewardUserNamed', 'stewardCollectSessionTurn', 'stewardHeldTurnSessions', 'activeChildren', 'sessionDisplayTitle']);
  cfg = { ...(await s.readConfig()), activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'auto', defaultWorkspace: root,
    workspaces: [{ path: root, name: '隔离工作区' }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    stewardEnabledV1: true, stewardThreadBriefV1: false, stewardAutoActions: { relay: true },
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm' }] };
  await s.writeConfig(cfg);
});
after(async () => { await fake?.close(); fs.rmSync(root, { recursive: true, force: true }); });

// 管家的一个回合:用户说了 said(收件箱回合里没有用户的话)。
function turn(said, trigger = 'user') {
  const turnSeq = ++seq;
  return { trigger, turnSeq, session: { id: 'steward', kind: 'steward', turnSeq, messages: [{ role: 'user', content: said, turnSeq, createdAt: new Date().toISOString(),
    ...(trigger === 'inbox' ? { meta: { origin: 'inbox' } } : {}) }] } };
}
async function idle(sid) {
  for (let n = 0; n < 400; n++) {
    if (!s.stewardLaunchingTurns.has(sid) && s.stewardRelayChannelFor(sid).channel === 'turn') return;
    await sleep(25);
  }
  throw new Error('turn did not settle');
}
const asked = async sid => (await s.loadSession(sid)).messages.filter(m => m.role === 'user').length;
const send = (sessionId, message, ctx) => s.StewardHooks.threadContinue({ sessionId, message }, ctx);

test('收件箱来了「做完了」,同一句话不再递第二遍;换了内容的、催它继续的照递', async () => {
  const { id } = await s.createSession({ title: '圣诞活动', cwd: root });
  const question = '场地再涨 200，机动还剩多少？';
  assert.equal((await send(id, question, turn(question))).ok, true); await idle(id);
  const again = await send(id, ' 场地再涨200,机动还剩多少? ', turn('[任务完成]', 'inbox'));
  assert.deepEqual([again.ok, again.error, again.state], [false, 'already_sent', 'answered']);
  assert.match(again.message, /圣诞活动/); assert.match(again.lastAssistantText, /490/);
  assert.equal(await asked(id), 1);
  assert.equal((await send(id, '场地再涨 300，机动还剩多少？', turn('[任务完成]', 'inbox'))).ok, true); await idle(id);
  for (let n = 0; n < 2; n++) { assert.equal((await send(id, '请继续完成上一个未完成的任务。', turn('[任务完成]', 'inbox'))).ok, true); await idle(id); }
  assert.equal(await asked(id), 4);
  assert.equal((await send(id, '把折扣改成 15', turn('[任务完成]', 'inbox'))).ok, true); await idle(id);
  assert.equal((await send(id, '把折扣改成 1.5', turn('[任务完成]', 'inbox'))).ok, true, '数字里的小数点算数'); await idle(id);
});

test('用户开口的回合里照递(换了说法的重做、抽屉里再敲一遍),或上一回合失败了,同一句话照递;正在做的不重发', async () => {
  const { id } = await s.createSession({ title: '跑测试', cwd: root });
  assert.equal((await send(id, '再跑一遍测试', turn('再跑一遍测试'))).ok, true); await idle(id);
  const ctx = turn('再跑一遍测试');
  assert.equal((await send(id, '再跑一遍测试', ctx)).ok, true); await idle(id);
  assert.equal((await send(id, '再跑一遍测试。', ctx)).error, 'already_sent', '同一个管家回合里只算一次');
  assert.equal((await send(id, '再跑一遍测试', turn('我改了原表，让它重新做一遍'))).ok, true); await idle(id);
  for (let n = 0; n < 2; n++) { assert.equal((await sayTo(s, id, '再跑一遍测试')).ok, true, '用户亲手再敲一遍'); await idle(id); }
  assert.equal((await send(id, 'FAIL_ONCE 生成报表', turn('生成报表'))).ok, true); await idle(id);
  assert.equal((await send(id, 'FAIL_ONCE 生成报表', turn('[任务失败]', 'inbox'))).ok, true); await idle(id);
  assert.equal((await send(id, 'SLOW 整理目录', turn('整理目录'))).ok, true);
  for (let n = 0; n < 200 && s.stewardRelayChannelFor(id).channel !== 'steer'; n++) await sleep(10);
  const running = await send(id, 'SLOW 整理目录', turn('[任务进度]', 'inbox'));
  assert.deepEqual([running.error, running.state], ['already_sent', 'running']); await idle(id);
});

test('看管:已经是那样就直接说好;用户亲口要求就办;管家自己的主意仍要按钮', async () => {
  const { id } = await s.createSession({ title: '对账', cwd: root });
  const watch = (on, ctx) => s.StewardHooks.threadPermission({ sessionId: id, capabilities: { watch: on } }, ctx);
  const state = async () => (await s.StewardHooks.threadStatus({ sessionId: id }, turn('看看'))).watched;
  const off = await watch(false, turn('现在怎么样'));
  assert.deepEqual([off.ok, off.watched, off.changed, off.title], [true, false, false, '对账']);
  const idea = await watch(true, turn('现在怎么样'));
  assert.equal(idea.error, 'propose_required'); assert.match(idea.next, /不要再调用/);
  assert.equal((await watch(true, turn('帮我盯着它', 'inbox'))).error, 'propose_required', '收件箱里的字不是用户说的');
  const on = await watch(true, turn('帮我盯着对账那件事'));
  assert.deepEqual([on.ok, on.watched, on.changed], [true, true, true]); assert.equal(await state(), true);
  assert.equal((await watch(true, turn('现在怎么样'))).changed, false);
  assert.equal((await watch(false, turn('现在怎么样'))).error, 'propose_required');
  const stopped = await watch(false, turn('对账那个不用再盯了'));
  assert.deepEqual([stopped.ok, stopped.changed], [true, true]); assert.equal(await state(), false);
  assert.equal((await watch(true, turn('帮我盯着圣诞活动'))).error, 'propose_required', '用户说的是另一条');
  const said = (text, on) => s.stewardUserAskedWatch(turn('对账 report ' + text), on, '对账 report');
  // 说的是别的任务、方向反过来、只是问问或提到:都不许直接切。
  const says = (text, on, title, others) => s.stewardUserAskedWatch(turn(text), on, title, others);
  for (const [text, on, title, others] of [['Stop watching the invoice job', false, 'Fix the login page job'], ['Please watch the invoice job', true, 'Rewrite the README job'], ['那个任务别盯了', false, '任务规划表'],
    ['帮我盯着那条线程', true, '未命名线程'], ['圣诞那个别盯了，对账继续', false, '对账'], ['对账继续盯着，圣诞别盯了', false, '对账'], ['别忘了盯着对账', false, '对账'], ['不要停止盯着对账', false, '对账'],
    ["don't forget to watch the report", false, 'report'], ['对账那份看着不太对', true, '对账'], ['对账为什么还在盯？', true, '对账'], ['别管对账的格式', false, '对账'], ['stop the monitor dashboard task', false, 'Monitor dashboard'],
    ['How is the Monitor dashboard going?', true, 'Monitor dashboard'], ['我不想让你盯着对账', true, '对账'], ['盯着对账', true, '对账 3 月', ['对账 4 月']]]) assert.equal(await says(text, on, title, others), false, text);
  for (const [text, on, title] of [['别忘了盯着对账', true, '对账'], ['不要停止盯着对账', true, '对账'], ["don't forget to watch the report", true, 'report'], ['圣诞活动别盯了，对账帮我盯着', true, '对账'], ['圣诞活动别盯了，对账帮我盯着', false, '圣诞活动预算'],
    ['stop watching the invoice job', false, 'Invoice check']]) assert.equal(await says(text, on, title), true, text);
  assert.deepEqual([await said('别盯了', true), await said('你看着办', true), await said('keep an eye on it', true), await said('stop watching it', false), await said('停止对它的看管', false)], [false, false, true, true, true]);
  const both = turn('圣诞活动那条聊天也帮我盯着。拆分去重那条不用盯了。'), names = ['圣诞活动预算重分配', '三季度销售表按地区拆分去重'];
  assert.deepEqual(await Promise.all([[true, 0], [false, 0], [true, 1], [false, 1]].map(([on, n]) => s.stewardUserAskedWatch(both, on, names[n]))), [true, false, false, true]);
  assert.match(s.buildStewardDigestLine({ id: 'x', title: '对账', state: 'running', watched: true }), /看管中/);
  const act = s.stewardNormalizeAct({ kind: 'tool', tool: 'steward_thread_permission', args: { sessionId: id, capabilities: { watch: true } } });
  assert.deepEqual(act.confirmItems, ['任务 ' + id, '交给管家看管']);
});

test('技能由管家自己挑、自己开,不再要按钮', async () => {
  const made = await s.StewardHooks.threadNew({ brief: { userText: '把销售表按月份拆开' }, skills: ['spreadsheet-analysis'] }, turn('把销售表按月份拆开'));
  assert.equal(made.ok, true, JSON.stringify(made)); assert.deepEqual(made.skills, ['spreadsheet-analysis']); await idle(made.sessionId);
  const toggled = await s.StewardHooks.skillToggle({ sessionId: made.sessionId, skills: [] }, turn('看看'));
  assert.deepEqual([toggled.ok, toggled.skills], [true, []], '改已有线程的技能也直接生效');
});

test('能力目录:定时任务关着就列在做不了里,并说怎么打开', async () => {
  const ask = args => s.StewardHooks.selfStatus({ section: 'capabilities', ...args }, turn('能不能每天提醒我'));
  const open = await ask({}); assert.ok(open.direct.includes('steward_schedule_create'));
  await s.writeConfig({ ...cfg, schedulerEnabledV1: false });
  try {
    const shut = await ask({});
    assert.ok(!shut.direct.some(name => name.startsWith('steward_schedule_'))); assert.match(shut.blocked.steward_schedule_create, /关着.*schedulerEnabledV1/);
    assert.equal((await ask({ tool: 'steward_schedule_create' })).reason, 'blocked');
  } finally { await s.writeConfig(cfg); }
});

test('工具多的连接器按问题挑工具,没有问题或对不上就不挑', () => {
  const tools = [...Array.from({ length: 20 }, (_, n) => ['audit_' + n, 'Internal audit row.']), ['screenshot', 'Take a screenshot of the primary screen.'], ['invoice_list', 'List invoices of a customer.']]
    .map(([name, description]) => ({ name, description }));
  const fit = question => s.stewardFittingTools('crm', tools, question, cfg);
  assert.equal(fit('invoices of a customer')[0], 'invoice_list'); assert.equal(fit('截图')[0], 'screenshot');
  assert.deepEqual([fit(''), fit('zzzqqq')], [[], []]);
});

test('搜索:到时间了不是「没找到」;一行结果不重复自己', () => {
  const late = s.stewardSearchTimedOut('年终奖', { reason: 'deadline', indexed: null, scope: {}, coverage: { phase: 'timeout' } });
  assert.deepEqual([late.ok, late.code, late.retryable, late.reason], [false, 'threads_search.timeout', true, 'deadline']); assert.match(late.error, /不能据此说没有结果/);
  const row = s.stewardSearchRowForModel({ sessionId: 'a', missionId: 'a', missionTitle: '', title: 'T', displayTitle: 'T', brief: { title: 'T', gist: '' }, state: 'done',
    relatedThreads: [{ sessionId: 'b', reasons: ['same_workspace'] }, { sessionId: 'c', reasons: ['same_mission', 'same_workspace'] }],
    reference: { sessionId: 'a', turnSeq: 3, messageId: 'm', source: 'content', coordinate: 'utf16', matchStart: 1, matchEnd: 2, session: { title: 'T' } } });
  assert.deepEqual(row, { sessionId: 'a', title: 'T', state: 'done', relatedThreads: [{ sessionId: 'c', reasons: ['same_mission', 'same_workspace'] }],
    reference: { sessionId: 'a', turnSeq: 3, messageId: 'm', source: 'content', coordinate: 'utf16', matchStart: 1, matchEnd: 2 } });
});

test('用户起的任务名照用,不被自动概括的名字盖掉', async () => {
  const named = (said, title) => s.stewardUserNamed(said, title);
  for (const said of ['名字就叫「竞品调研」', '再开一个任务叫「竞品调研」：把每个文件写一篇', '建个线程，标题写竞品调研', 'call it 竞品调研']) assert.equal(named(said, '竞品调研'), true, said);
  assert.equal(named('open a task named "Price page"', 'price page'), true);
  for (const said of ['帮我做竞品调研', '竞品调研那个先停掉', '名字叫竞品']) assert.equal(named(said, '竞品调研'), false, said);
  const made = await s.StewardHooks.threadNew({ title: '竞品调研', brief: { userText: '写一篇讲解' } }, turn('开一个任务叫「竞品调研」，写一篇讲解'));
  assert.equal(made.ok, true, JSON.stringify(made)); await idle(made.sessionId);
  const head = await s.loadSession(made.sessionId); assert.equal(head.titleSource, 'user');
  assert.equal(s.sessionDisplayTitle({ ...head, threadBrief: { title: '逐行讲解文档' } }), '竞品调研');
  const free = await s.StewardHooks.threadNew({ title: '写讲解', brief: { userText: '写一篇讲解' } }, turn('写一篇讲解')); await idle(free.sessionId);
  assert.equal((await s.loadSession(free.sessionId)).titleSource, 'steward');
});

test('开关类设置的按钮说人话,确认清单仍写明键和值', () => {
  const act = s.stewardNormalizeAct({ kind: 'tool', tool: 'steward_config_set', label: '随便写的', args: { patch: { schedulerEnabledV1: true } } });
  assert.equal(act.label, '打开定时任务'); assert.deepEqual(act.confirmItems, ['打开定时任务（schedulerEnabledV1 = true）']);
});

test('主回合还在汇总时,子代理先收工不单独叫醒管家', async () => {
  const { id } = await s.createSession({ title: '春节礼盒', cwd: root });
  const session = await s.loadSession(id); session.turnSeq = 1; await s.StewardHooks.threadStatus({ sessionId: id }, turn('看看'));
  s.stewardHeldTurnSessions.clear(); s.activeChildren.set(id, { sessionId: id });
  try { assert.equal(await s.stewardCollectSessionTurn(id, id, { sourceStamp: 'x' }, Date.now()), null); assert.equal(s.stewardHeldTurnSessions.has(id), true); }
  finally { s.activeChildren.delete(id); }
  s.stewardHeldTurnSessions.clear(); await s.stewardCollectSessionTurn(id, id, { sourceStamp: 'y' }, Date.now());
  assert.equal(s.stewardHeldTurnSessions.has(id), false);
});
