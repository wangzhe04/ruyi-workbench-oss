'use strict';
// 155 号文 §3.2 第 3 条:开线程只有一个入口(02 openThread)。你自己、管家、定时任务开的线程,盘上只许在下面这张表里不同。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const { sayTo } = require('../lib/say-in-process');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-one-entry-'));
for (const key of ['WIN_CLAUDE_WORKBENCH_HOME', 'RUYI_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK);
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, defaultWorkspace: WORK, workspaces: [{ path: WORK, read: true, write: true, execute: true }], stewardEnabledV1: true, schedulerEnabledV1: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false } }));
const s = loadServerInternals(['openThread', 'createSession', 'loadSession', 'handleApi', 'RUNTIME', 'RUYI_EVENTS', 'StewardHooks', 'readConfig', 'flushWorkbenchLogs', 'THREAD_OPENERS', 'MemorySemanticHooks',
  'ensureStewardSession', 'writeConfig', 'runSessionTurn', 'turnSettlers', 'turnOutcomePending', 'stewardLaunchingTurns', 'classifyToolPacks', 'toolsNamedByWords', 'stewardAssignmentReceipt', 'ThreadHooks',
  'handleKimiAcpPermissionRequest', 'handleKimiAcpElicitation', 'activeChildren', 'pendingQuestions', 'stewardRelayChannelFor', 'decideIntervention', 'normalizeQuestionAnswer', 'stewardReplaceDeadDecideActs', 'readInterventions']);
const src = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
const onDisk = id => JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', id + '.json'), 'utf8'));
test.after(async () => { await s.flushWorkbenchLogs(); fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

// 每一格都写明为什么允许不同(155 §3.3 与 02 THREAD_OPENERS)。
const DIFFERENCES = {
  id: '编号', missionId: '建的时候等于自己的编号', createdAt: '时间', updatedAt: '时间', writeSeq: '第几次落盘', savedAt: '时间',
  origin: '谁开的', createdBy: '谁开的(放宽权限只读它)', launchedBy: '收件箱管不管它', kind: '任务还是随口一问', titleSource: '名字是谁起的',
};

test('the three openers differ on disk only in the listed fields, and carry them from the first save on', async () => {
  const seen = [], leave = s.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.created') seen.push(onDisk(data.sessionId)); });
  const made = {};
  for (const by of ['user', 'steward', 'schedule']) made[by] = onDisk((await s.openThread({ by, title: '同一件事', cwd: WORK, ...(by === 'user' ? {} : { kind: 'mission', titleSource: 'steward' }) })).id);
  leave();
  for (const by of ['steward', 'schedule']) {
    const keys = new Set([...Object.keys(made.user), ...Object.keys(made[by])]);
    const different = [...keys].filter(key => JSON.stringify(made.user[key]) !== JSON.stringify(made[by][key]));
    assert.deepEqual(different.filter(key => !Object.hasOwn(DIFFERENCES, key)), [], by);
    assert.deepEqual([made[by].origin, made[by].createdBy, made[by].launchedBy, made[by].kind, made[by].titleSource], [by, 'steward', 'steward', 'mission', 'steward']);
  }
  assert.deepEqual([made.user.origin, made.user.createdBy, made.user.launchedBy, made.user.titleSource], ['user', undefined, undefined, 'user']);
  // 「新线程」那条推送到的时候,盘上已经认得出是谁开的(修前身份在第一次落盘之后才补)。
  assert.deepEqual(seen.map(head => head.origin + '/' + (head.launchedBy || '')), ['user/', 'steward/steward', 'schedule/steward']);
});

test('what is filled in needs the real id and lands with one more save; every opener warms the memory of its folder', async () => {
  const warmed = [], before = s.MemorySemanticHooks.opened;
  s.MemorySemanticHooks.opened = session => { warmed.push(session.relatedSessionId || session.origin); };
  try {
    let id = '';
    const thread = await s.openThread({ by: 'steward', title: '有文件夹的', cwd: WORK, titleSource: '', shape: async session => { id = session.id; assert.equal(onDisk(session.id).launchedBy, 'steward'); session.relatedSessionId = 'sess_x'; } });
    assert.equal(thread.id, id); assert.equal(onDisk(id).relatedSessionId, 'sess_x'); assert.equal('titleSource' in onDisk(id), false, '空串 = 还没有名字,等自动起名');
    await s.openThread({ by: 'user', cwd: WORK }); await s.openThread({ by: 'schedule', cwd: WORK, kind: 'mission' });
    assert.deepEqual(warmed, ['sess_x', 'user', 'schedule']);
  } finally { s.MemorySemanticHooks.opened = before; }
  await assert.rejects(s.openThread({ by: 'model' }), /unknown opener/);
});

test('a request cannot say who opened the thread', async () => {
  const http = require('node:http'), server = http.createServer((req, res) => s.handleApi(req, res, req.url));
  s.RUNTIME.token = 't'; await new Promise(done => server.listen(0, '127.0.0.1', done));
  try {
    const reply = await (await fetch(`http://127.0.0.1:${server.address().port}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' },
      body: JSON.stringify({ title: '装作管家', cwd: WORK, by: 'steward', origin: 'steward', createdBy: 'steward', launchedBy: 'steward', kind: 'mission', identity: { createdBy: 'steward', permissionMode: 'bypass' }, titleSource: 'steward', permissionMode: 'bypass', formerCwds: ['C:\\'] }) })).json();
    const head = onDisk(reply.session.id);
    assert.deepEqual([head.origin, head.createdBy, head.launchedBy, head.titleSource, head.kind, head.permissionMode, head.formerCwds], ['user', undefined, undefined, 'user', 'quick_ask', undefined, undefined].map((v, i) => i === 5 ? head.permissionMode === 'bypass' ? 'no' : head.permissionMode : v));
    assert.notEqual(head.permissionMode, 'bypass');
  } finally { server.closeAllConnections(); server.close(); }
});

test('nobody else creates a thread', () => {
  const callers = fs.readdirSync(path.resolve(__dirname, '../../ruyi-workbench/app/src')).filter(name => name.endsWith('.js')).flatMap(name => src(name).split('\n')
    .filter(line => /\bcreateSession\(/.test(line.replace(/\/\/.*$/, '')) && !/function createSession\(/.test(line)).map(() => name));
  // 02:入口自己,与等 CLI 探测那一次重进;10:收到一句话而线程不存在时的兜底(来源恒为「你自己」)。
  assert.deepEqual(callers, ['02-session-store.js', '02-session-store.js', '10-context-governance.js']);
  for (const [file, by] of [['13d-core-domain-routes.js', 'user'], ['13k-steward-threads.js', 'steward'], ['13s-scheduler.js', 'schedule']]) assert.match(src(file), new RegExp(`openThread\\(\\{ by: '${by}'`), file);
});

// 起手给哪些工具,看第一条消息里的字。工作台给管家线程加的那段说明也在被看的字里:它自己不许带来任何工具。
test('the same first words bring the same tools, whoever opened the thread', async () => {
  const receipt = s.stewardAssignmentReceipt({ createdBy: 'steward', brief: { by: 'steward' } }, 1);
  assert.ok(receipt.length > 50);
  assert.deepEqual([[...s.classifyToolPacks(receipt, [], {})], [...s.toolsNamedByWords(receipt)]], [[...s.classifyToolPacks('', [], {})], []], '说明里有会带来工具的字');
  const fake = await startFakeProvider({ handler: () => textFrames('好') });
  try {
    await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'f', providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'M' }] }] });
    const config = await s.readConfig(), steward = (await s.ensureStewardSession(config)).session;
    const quiet = async id => { for (let i = 0; i < 1200 && (s.turnSettlers.has(id) || s.turnOutcomePending.has(id) || s.stewardLaunchingTurns.has(id)); i++) await new Promise(go => setTimeout(go, 25)); return s.loadSession(id); };
    const made = await s.StewardHooks.threadNew({ title: '交办的', cwd: WORK, brief: { userText: '写一份报告', goal: '写一份报告', acceptance: ['文件夹里有 report.md'] } }, { session: steward, sessionId: steward.id, config, trigger: 'user', userPressed: true });
    const theirs = await quiet(made.sessionId), words = theirs.messages[0].content;
    const own = await s.openThread({ by: 'user', title: '自己开的', cwd: WORK });
    await s.runSessionTurn({ sessionId: own.id, message: words, source: 'http', onEvent() {} });
    const mine = await quiet(own.id);
    assert.ok(mine.toolSchemaNames.length > 5);
    assert.deepEqual(theirs.toolSchemaNames, mine.toolSchemaNames);
  } finally { await fake.close(); }
});

// 话要等一等才有去处(上一回合正在收尾、另一句刚开了头)。等的时候页面走了,它手里还留着这句话:这边再递,就成了两份。
test('while words wait for their place, a page that goes takes them along', async () => {
  const fake = await startFakeProvider({ handler: () => textFrames('好') });
  try {
    await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'f', providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'M' }] }] });
    const { id } = await s.openThread({ by: 'user', title: '等一等', cwd: WORK });
    const wait = ms => new Promise(go => setTimeout(go, ms)), said = async () => (await s.loadSession(id)).messages.filter(m => m.role === 'user').map(m => m.content);
    const waiting = async (text, gone) => {
      const page = { destroyed: false };
      s.stewardLaunchingTurns.add(id);
      const answer = sayTo(s, id, text, {}, page);
      await wait(200); page.destroyed = gone; s.stewardLaunchingTurns.delete(id);
      return answer;
    };
    assert.equal((await waiting('走掉的那句', true)).error, 'thread.page_gone');
    assert.deepEqual(await said(), []);
    const kept = await waiting('留下的那句', false);
    assert.deepEqual([kept.ok, kept.channel], [true, 'turn']);
    for (let i = 0; i < 1200 && (s.turnSettlers.has(id) || s.turnOutcomePending.has(id) || s.stewardLaunchingTurns.has(id)); i++) await wait(25);
    assert.deepEqual(await said(), ['留下的那句']);
    // 走在更后面:入口已经放行,线程还在装载。回合没有登记,话也没有进去。
    let looks = 0; const page = Object.defineProperty({ on() {}, write() {}, flushHeaders() {} }, 'destroyed', { get: () => ++looks > 1 });
    await assert.rejects(sayTo(s, id, '装载时走掉的', { whenIdle: 'stream' }, page), /JSON/, '没有人在等回话'); assert.ok(looks > 1);
    assert.deepEqual([await said(), s.turnSettlers.has(id), s.stewardLaunchingTurns.has(id)], [['留下的那句'], false, false]);
  } finally { await fake.close(); }
});

// Kimi Code 的计划、提问与表单只认「选了哪一项、填了什么」。修前打的整句话被当成回答递过去:计划被取消,话哪儿也没留下,页面却说递到了。
test('an answer picked in the question window goes out once, and only what a person typed counts as typed', () => {
  const options = [{ id: 'option_1', label: 'Blue' }, { id: 'option_2', label: 'Green ' }], one = { id: 'q', question: 'Which colour?', answerMode: 'single', allowOther: true, options };
  // The shape of the page (interaction-prompts collectAnswers): the picks by id, and once more by name for older versions.
  const said = (ids, otherText = '', question = one) => {
    const names = ids.map(id => options.find(option => option.id === id).label), got = s.normalizeQuestionAnswer({ answers: [{ questionId: 'q', selectedOptionIds: ids, otherText, answer: [...names, ...(otherText ? [otherText] : [])] }] }, [question]);
    return [got.content, got.answers[0].otherText, got.answers[0].selectedOptionIds];
  };
  assert.deepEqual(said(['option_1']), ['Which colour?: Blue', '', ['option_1']]);
  assert.deepEqual(said(['option_2']), ['Which colour?: Green ', '', ['option_2']]);
  assert.deepEqual(said(['option_1', 'option_2'], '', { ...one, answerMode: 'multiple' }), ['Which colour?: Blue, Green ', '', ['option_1', 'option_2']]);
  assert.deepEqual(said(['option_1'], 'and a little red', { ...one, answerMode: 'multiple' }), ['Which colour?: Blue, and a little red', 'and a little red', ['option_1']]);
  assert.deepEqual(said([], 'red'), ['Which colour?: red', 'red', []]);
  assert.equal(said([], 'Blue')[0], 'Which colour?: Blue', 'typed what is also on the list');
  // Names that are the number of another option, and two options of the same name.
  const copies = { ...one, question: 'How many copies?', options: [{ id: '1', label: '2' }, { id: '2', label: '3' }, { id: '3', label: '2' }] };
  const shaped = (row, question = copies) => { const got = s.normalizeQuestionAnswer({ answers: [{ questionId: 'q', selectedOptionIds: [], otherText: '', ...row }] }, [question]); return [got.answers[0].answer, got.answers[0].selectedOptionIds, got.answers[0].otherText]; };
  assert.deepEqual(shaped({ selectedOptionIds: ['1'], answer: ['2'] }), [['2'], ['1'], '']);
  assert.deepEqual(shaped({ selectedOptionIds: ['3'], answer: ['2'] }), [['2'], ['3'], '']);
  assert.deepEqual(shaped({ answer: ['3'] }), [['3'], ['2'], ''], 'an older page sends only the name: the name counts before a number');
  assert.deepEqual(shaped({ otherText: '2', answer: ['2'] }), [['2'], [], '2'], 'own words stay own words');
  assert.deepEqual(shaped({ selectedOptionIds: ['2'], answer: ['3', 'and one for me'] }), [['3', 'and one for me'], ['2'], 'and one for me'], 'own words that only stand in the old place are not lost');
  assert.equal(s.normalizeQuestionAnswer({ answers: [{ questionId: 'q', answer: ['Blue'] }] }, [one]).content, 'Which colour?: Blue', 'an older page sends only the name');
});

test('words typed while Kimi waits at its card: an exact choice counts, everything else stays with the person, and no word approves a plan', async () => {
  const { id } = await s.openThread({ by: 'user', title: 'Kimi', cwd: WORK }), session = await s.loadSession(id), wait = ms => new Promise(go => setTimeout(go, ms));
  const reg = { kind: 'kimi-acp', state: 'running', steerQueue: [], acceptingSteer: true, onEvent() {}, session };
  const context = { session, config: await s.readConfig(), reg, state: { assistantText: '' }, onEvent() {}, workingDir: WORK };
  const asks = async work => { const answer = work.then(value => value, error => 'refused: ' + error.message); for (let i = 0; i < 100 && s.stewardRelayChannelFor(id).channel !== 'answer'; i++) await wait(20); return { answer, question: s.stewardRelayChannelFor(id).questionId }; };
  const request = (toolCallId, title, options) => asks(s.handleKimiAcpPermissionRequest({ sessionId: 'k', toolCall: { toolCallId, title, content: [{ type: 'content', content: { type: 'text', text: '怎么办?' } }] }, options }, context));
  const say = (message, question) => sayTo(s, id, message, { whenIdle: 'tell', asked: [question] });
  const now = answer => Promise.race([answer, wait(100).then(() => 'still waiting')]);
  s.activeChildren.set(id, reg);
  try {
    const plan = await request('plan_1', 'ExitPlanMode', [{ optionId: 'plan_approve', name: '批准', kind: 'allow_once' }, { optionId: 'plan_revise', name: '修改', kind: 'reject_once' }]);
    for (const words of ['第二步改成先备份再删除', '批准', 'plan_approve']) {
      const said = await say(words, plan.question); assert.deepEqual([said.status, said.error], [409, 'thread.choose_on_card'], words);
      assert.equal(await now(plan.answer), 'still waiting', words);
    }
    const questions = s.pendingQuestions.get(plan.question).questions;
    await s.decideIntervention({ missionId: id, interventionId: plan.question, source: 'legacy_question', contractRequest: false,
      payload: { action: 'answer', normalizedAnswer: s.normalizeQuestionAnswer({ answers: [{ questionId: 'kimi_plan', selectedOptionIds: ['plan_revise'] }] }, questions) } });
    assert.deepEqual(await plan.answer, { outcome: { outcome: 'selected', optionId: 'plan_revise' } }, '卡片照样能选');

    const choice = await request('ask_1', 'AskUserQuestion', [{ optionId: 'q0_opt_0', name: '走 A' }, { optionId: 'q0_opt_1', name: '走 B' }]);
    assert.equal((await say('都行', choice.question)).error, 'thread.choose_on_card'); assert.equal(await now(choice.answer), 'still waiting');
    assert.equal((await say(' 走 B ', choice.question)).channel, 'answer');
    assert.deepEqual(await choice.answer, { outcome: { outcome: 'selected', optionId: 'q0_opt_1' } });

    // 管家递来的整句话同样不递:告诉它按选项答。
    const again = await request('ask_2', 'AskUserQuestion', [{ optionId: 'q0_opt_0', name: '走 A' }, { optionId: 'q0_opt_1', name: '走 B' }]);
    const relayed = await s.StewardHooks.relayDeliver({ sessionId: id, message: '走 A', launch: () => ({}) });
    assert.deepEqual([relayed.ok, relayed.error, relayed.sessionId, await now(again.answer)], [false, 'choose_by_option', id, 'still waiting']);
    // 它的按钮也一样:「回答:走 A」按下去必被拒,换成打开这条线程;已经有一枚打开它的,就不画第二枚。
    const act = message => ({ kind: 'tool', tool: 'steward_thread_continue', label: '就走 A', primary: true, args: { sessionId: id, message } }), acts = rows => s.stewardReplaceDeadDecideActs(rows, session, context.config);
    const opens = await acts([act('走 A'), act('走 B'), { kind: 'dismiss', label: '再想想' }]);
    assert.deepEqual(opens.map(row => [row.kind, row.sessionId, row.primary]), [['open_thread', id, true], ['dismiss', undefined, undefined]]);
    // 卡片上的答题框与弹窗走另一个口子(/api/chat/answer):写了字、题目却只能选,也不许照空答案了结。
    const http = require('node:http'), server = http.createServer((req, res) => s.handleApi(req, res, req.url)); s.RUNTIME.token = 't'; await new Promise(done => server.listen(0, '127.0.0.1', done));
    const card = async (questionId, answers, more = {}) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chat/answer`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify({ sessionId: id, questionId, answers, ...more }) }); return [r.status, (await r.json()).error?.code]; };
    try {
      assert.deepEqual(await card(again.question, [{ questionId: 'kimi_question', selectedOptionIds: [], otherText: '都行' }]), [409, 'thread.choose_on_card']); assert.equal(await now(again.answer), 'still waiting');
      assert.deepEqual(await card(again.question, [{ questionId: 'kimi_question', selectedOptionIds: ['q0_opt_0'] }]), [200, undefined]); assert.equal((await again.answer).outcome.optionId, 'q0_opt_0');
      const text = title => ({ type: 'string', title });
      const form = await asks(s.handleKimiAcpElicitation({ mode: 'form', requestId: 1, message: '发布到哪里?', toolCallId: 'form', requestedSchema: { properties: { target: text('目标'), when: text('什么时候') }, required: ['target', 'when'] } }, context, {}));
      assert.equal((await say('测试环境', form.question)).error, 'thread.choose_on_card', '填表不靠打字');
      assert.deepEqual(await card(form.question, [{ questionId: 'kimi_field_0', selectedOptionIds: [], otherText: '测试环境' }]), [409, 'thread.choose_on_card'], '两格只填了一格'); assert.equal(await now(form.answer), 'still waiting');
      assert.deepEqual(await card(form.question, [{ questionId: 'kimi_field_0', selectedOptionIds: [], otherText: '测试环境' }, { questionId: 'kimi_field_1', selectedOptionIds: [], otherText: '今晚' }]), [200, undefined]);
      assert.deepEqual(JSON.parse(JSON.stringify(await form.answer)), { action: 'accept', content: { target: '测试环境', when: '今晚' } });
      // 一个不合规矩的值:修前这张表当场作废,页面却说「已回答」。现在说清哪一格、要什么,表接着等。
      const dated = await asks(s.handleKimiAcpElicitation({ mode: 'form', requestId: 2, message: '什么时候发布?', toolCallId: 'dated', requestedSchema: { properties: { day: { type: 'string', title: '哪一天', format: 'date' }, count: { type: 'integer', title: '几台', minimum: 1 } }, required: ['day', 'count'] } }, context));
      const fill = (day, count) => [{ questionId: 'kimi_field_0', selectedOptionIds: [], otherText: day }, { questionId: 'kimi_field_1', selectedOptionIds: [], otherText: count }], refused = {};
      const full = async answers => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chat/answer`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify({ sessionId: id, questionId: dated.question, answers }) }), body = await r.json(); return [r.status, body.error?.code, body.error?.params]; };
      assert.deepEqual(await full(fill('明天', '3')), [409, 'question.value_invalid', { field: '哪一天', need: 'date' }]);
      assert.deepEqual(await full(fill('2026-01-31', '三')), [409, 'question.value_invalid', { field: '几台', need: 'integer' }]);
      assert.deepEqual(await full(fill('2026-01-31', '0')), [409, 'question.value_invalid', { field: '几台', need: 'min', limit: 1 }]);
      assert.equal(await now(dated.answer), 'still waiting'); assert.equal(s.stewardRelayChannelFor(id).questionId, dated.question);
      // 待决清单与管家按编号答,走的是另一个口子,同一道检查。
      const version = (await s.readInterventions(id)).find(row => row.id === dated.question).interventionVersion || 0, contract = async (key, answers) => s.decideIntervention({ missionId: id, interventionId: dated.question, expectedVersion: version, idempotencyKey: key, payload: { action: 'answer', answer: { answers } } });
      refused.contract = await contract('one', fill('明天', '3')); assert.deepEqual([refused.contract.status, refused.contract.body.error.code, refused.contract.body.error.params.need], [409, 'intervention.value_invalid', 'date']);
      assert.equal((await contract('two', fill('2026-01-31', '3'))).status, 200);
      assert.deepEqual(JSON.parse(JSON.stringify(await dated.answer)), { action: 'accept', content: { day: '2026-01-31', count: 3 } });
      const cancelled = await request('plan_2', 'ExitPlanMode', [{ optionId: 'plan_approve', name: '批准', kind: 'allow_once' }]);
      assert.deepEqual(await card(cancelled.question, [], { isError: true }), [200, undefined]); assert.equal((await cancelled.answer).outcome.outcome, 'cancelled', '按「取消」照旧');
    } finally { server.closeAllConnections(); server.close(); }
    assert.deepEqual([reg.steerQueue, (await s.loadSession(id)).messages.length], [[], 0]);
  } finally { s.activeChildren.delete(id); }
});
