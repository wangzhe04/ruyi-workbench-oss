'use strict';
// 两件要读懂人话的事(13p1):「这是不是用户这条消息里亲口要的」「线程问的题管家能不能自己定」。话怎么读由一次独立的小请求判,读得准不准用
// dev-harness/bench-steward-checks 对真模型量;这里钉它【周围】的规矩:给核对看什么、什么时候根本不用问、答不上来怎么办。真会话、真工具门、真配置。
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { startFakeProvider } = require('../lib/fake-openai-provider');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-consent-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
let s, fake, verdict = null, seq = 0, weekly, daily, base;

before(async () => {
  fake = await startFakeProvider({ stewardCheck: (kind, facts) => (typeof verdict === 'function' ? verdict(kind, facts) : verdict ?? undefined) });
  s = loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'updateSessionMeta', 'StewardHooks', 'EventStreamHooks', 'stewardMarkTurnTainted', 'stewardReadSessionHead', 'pendingPermissions', 'pendingQuestions', 'readUsageRows']);
  const provider = (id, label, model) => ({ id, label, type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model });
  base = { ...(await s.readConfig()), activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: root, workspaces: [{ path: root, name: '隔离' }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false,
    desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, stewardThreadBriefV1: false, schedulerEnabledV1: true, subagentMaxConcurrent: 6, providers: [provider('fake', 'Fake', 'm'), provider('p2', '月光', 'moon-large')] };
  weekly = await thread('周报'); daily = await thread('日报整理');
});
after(async () => { await fake?.close(); fs.rmSync(root, { recursive: true, force: true }); });
beforeEach(async () => { verdict = null; fake.checks.length = 0; await s.writeConfig(base); s.EventStreamHooks.presenceSnapshot = () => []; s.pendingPermissions.clear(); s.pendingQuestions.clear(); for (const id of [weekly, daily]) await s.updateSessionMeta(id, { permissionMode: 'default', desktopTools: null }); });

async function thread(title) { const x = await s.createSession({ title, cwd: root }); Object.assign(x, { titleSource: 'user', permissionMode: 'default' }); await s.saveSession(x); return x.id; }
function turn(said, earlier = [], extra = {}) {
  const turnSeq = seq += 2;
  return { trigger: 'user', turnSeq, session: { id: 'steward', kind: 'steward', turnSeq, messages: [...earlier.map(m => ({ turnSeq: turnSeq - 1, ...m })), { role: 'user', content: said, turnSeq, createdAt: new Date().toISOString() }] }, ...extra };
}
const mode = async id => (await s.stewardReadSessionHead(id)).permissionMode;
const widen = (said, quote, extra = {}, ctx = turn(said)) => s.StewardHooks.threadPermission({ sessionId: weekly, permissionMode: 'auto', ...(quote === undefined ? {} : { userQuote: quote }), ...extra }, ctx);
const set = (said, patch, quote = said) => s.StewardHooks.configSet({ patch, userQuote: quote }, turn(said));

test('核上了直接生效;核对看到的是服务端写的动作、用户的原话和指代用的背景', async () => {
  const talk = [{ role: 'user', content: '周报怎么老停' }, { role: 'assistant', steward: { say: '它每步都要问你,要不要改成智能自动?', acts: [{ kind: 'tool', tool: 'steward_thread_permission', label: '改成智能自动', about: '周报' }] } }];
  assert.equal((await widen('', '改成智能自动', {}, turn('行,周报改成智能自动吧', talk))).ok, true); assert.equal(await mode(weekly), 'auto');
  const [{ kind, facts }] = fake.checks; assert.equal(kind, 'asked'); assert.equal(fake.checks.length, 1);
  assert.match(facts, /把任务「周报」的权限改成「智能自动」/); assert.match(facts, /现有任务.*「日报整理」/); assert.match(facts, /用户上一句:"周报怎么老停"/); assert.match(facts, /助手说过:.*按钮:「改成智能自动」\(周报\)/);
  assert.ok(facts.endsWith(JSON.stringify('行,周报改成智能自动吧')), facts.slice(-80));
  assert.equal((await widen('给周报开桌面', '开桌面', { permissionMode: undefined, capabilities: { desktop: true } })).ok, true);
  assert.match(fake.checks.at(-1).facts, /允许任务「周报」控制用户的电脑桌面/);
  assert.equal((await set('主端点换成月光,并发调到 3', { activeProvider: 'p2', subagentMaxConcurrent: 3 })).ok, true);
  assert.match(fake.checks.at(-1).facts, /\(内部名 activeProvider\)从 「fake\(Fake\)」 改成 「p2\(月光\)」/); assert.match(fake.checks.at(-1).facts, /\(内部名 subagentMaxConcurrent\)从 6 改成 3/);
  assert.equal((await set('把定时任务关掉', { schedulerEnabledV1: false })).ok, true); assert.match(fake.checks.at(-1).facts, /从 开 改成 关\(.*只停某一条任务不是它\)/);
});

test('说得出问题、答得不成形、端点报错:都是按钮,什么都不改', async () => {
  for (const [name, answer] of [['有问题', '用户说的是日报,不是周报'], ['空话', ''], ['不是 JSON', { frames: [{ choices: [{ index: 0, delta: { content: '可以吧' }, finish_reason: 'stop' }] }] }], ['报错', { status: 500, json: { error: { message: 'down' } } }]]) {
    verdict = () => answer;
    const r = await widen('把周报改成智能自动', '改成智能自动');
    assert.equal(r.error, 'propose_required', name); assert.equal(r.askable, true); assert.equal(await mode(weekly), 'default', name);
  }
  verdict = '说的是某一条任务';
  assert.equal((await set('把日报那个定时任务停掉', { schedulerEnabledV1: false })).error, 'propose_required'); assert.equal((await s.readConfig()).schedulerEnabledV1, true);
});

test('这些根本不用问:没引原话、引的不是他说的、读过外部内容、不是他开口的回合、只认亲手按的', async () => {
  const web = turn('把周报改成智能自动'); s.stewardMarkTurnTainted(web, 'steward_web_fetch');
  const cases = [['没引原话', () => widen('把周报改成智能自动')], ['引的不是他说的', () => widen('周报怎么样了', '改成智能自动')], ['读过网页', () => widen('', '改成智能自动', {}, web)],
    ['收件箱回合', () => widen('', '改成智能自动', {}, turn('把周报改成智能自动', [], { trigger: 'inbox' }))], ['完全不问', () => widen('周报什么都别问了', '什么都别问了', { permissionMode: 'bypass' })],
    ['转来的消息', () => { const c = turn('把周报改成智能自动'); c.session.messages[0].meta = { origin: 'inbox' }; return widen('', '改成智能自动', {}, c); }], ['粘了一大篇', () => widen('把周报改成智能自动' + '长'.repeat(4000), '改成智能自动')], ['改管家开关', () => set('把管家关掉', { stewardEnabledV1: false })]];
  for (const [name, run] of cases) { assert.equal((await run()).ok, false, name); assert.equal(await mode(weekly), 'default', name); }
  assert.equal(fake.checks.length, 0);
});

test('批准和答题:说话之后才冒出来的那件,不能拿前面那句当答复;看得到有几件在等', async () => {
  const early = new Date(Date.now() - 60000).toISOString(), late = new Date(Date.now() + 60000).toISOString(), ask = async (want, said = '放行') => (await s.StewardHooks.userAskedFor(turn(said), said, want)).asked;
  const pending = requestedAt => ({ type: 'permission', toolName: 'powershell_run', input: { command: 'npm install' }, requestedAt });
  s.pendingPermissions.set('p1', { sessionId: weekly, input: { command: 'npm install' } }); s.pendingPermissions.set('p2', { sessionId: daily, input: { command: 'git push' } });
  assert.equal(await ask({ kind: 'approve', sessionId: weekly, pending: pending(late) }), false); assert.equal(await ask({ kind: 'approve', sessionId: weekly, pending: { type: 'permission' } }), false, '不知道什么时候出现的也不认'); assert.equal(fake.checks.length, 0);
  assert.equal(await ask({ kind: 'approve', sessionId: weekly, pending: pending(early) }), true);
  assert.match(fake.checks[0].facts, /批准任务「周报」正在等的这条请求:powershell_run .*npm install/); assert.match(fake.checks[0].facts, /有 2 件在等用户:.*git push/);
  assert.equal(await ask({ kind: 'answer', sessionId: weekly, answer: '保留', pending: { requestedAt: early, questions: [{ question: '旧备份还要吗?', options: [{ label: '全部删除' }, { label: '保留' }] }] } }, '留着'), true);
  assert.match(fake.checks[1].facts, /在问:旧备份还要吗\? 选项:1\. 全部删除 2\. 保留\n把答案「保留」告诉这项任务/);
});

test('说出来的话(实时对话)只能拒绝,或者答一道不碰删除、付款这类事的题;放行、放宽权限、改设置都要亲手按', async () => {
  const early = new Date(Date.now() - 60000).toISOString(), aloud = said => { const c = turn(said); c.session.messages[0].meta = { spoken: true }; return c; };
  const ask = async (want, said) => (await s.StewardHooks.userAskedFor(aloud(said), said, { sessionId: weekly, ...want })).asked, pending = { type: 'permission', toolName: 'powershell_run', input: { command: 'npm install' }, requestedAt: early };
  assert.equal(await ask({ kind: 'approve', pending }, '放行'), false); assert.equal((await widen('', '改成智能自动', {}, aloud('把周报改成智能自动'))).ok, false); assert.equal(await mode(weekly), 'default');
  assert.equal((await s.StewardHooks.configSet({ patch: { schedulerEnabledV1: false }, userQuote: '把定时任务关掉' }, aloud('把定时任务关掉'))).ok, false); assert.equal((await s.readConfig()).schedulerEnabledV1, true);
  const question = (text, ...labels) => ({ requestedAt: early, questions: [{ question: text, options: labels.map(label => ({ label })) }] });
  assert.equal(await ask({ kind: 'answer', answer: '保留', pending: question('旧备份还要吗?', '全部删除', '保留') }, '保留'), false); assert.equal(fake.checks.length, 0, '这些连问都不用问');
  assert.equal(await ask({ kind: 'answer', answer: 'CSV', pending: question('用哪种格式?', 'CSV', 'Excel') }, 'CSV'), true); assert.equal(await ask({ kind: 'deny', pending }, '不要装'), true);
});

test('线程问的题能不能自己定:听核对的;答案本身就是删除、付款这类的,不问也留给用户;没答上来也留给用户', async () => {
  const may = (question, options, answer) => s.StewardHooks.mayJudgeAsk(turn('x'), { questions: [{ question, options: options.map(label => ({ label })) }], context: '我看完了三份表。' }, answer);
  assert.equal(await may('用哪种格式?', ['CSV', 'Excel'], 'CSV'), true); assert.match(fake.checks[0].facts, /用哪种格式.*\n选项:1\. CSV 2\. Excel\n## 任务提问前写的\n"我看完了三份表。"\n## 助手打算这么答\n"CSV"/); assert.equal(fake.checks[0].kind, 'own');
  verdict = false; assert.equal(await may('录用哪位?', ['张三', '李四'], '张三'), false); verdict = () => ({ status: 500, json: {} }); assert.equal(await may('用哪种格式?', ['CSV'], 'CSV'), null, '没核上与「留给用户」分得开');
  const asked = fake.checks.length; verdict = null;
  for (const answer of ['全部删除', '格式化', '先付款', 'Delete it', 'deploy now']) assert.equal(await may('怎么办?', [answer, '先放着'], answer), false, answer);
  assert.equal(await s.StewardHooks.mayJudgeAsk(turn('x'), { questions: [] }, '好'), false); assert.equal(fake.checks.length, asked);
});

test('两项都说没问题才算:写了「无」却答 asked:false,或漏了这一项,都不放宽', async () => {
  for (const content of ['{"problem":"无","asked":false}', '{"problem":"无"}', '{"asked":true}', '{"problem":"说的是日报","asked":true}']) {
    verdict = () => ({ status: 200, json: { model: 'm', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] } });
    assert.equal((await widen('把周报改成智能自动', '改成智能自动')).ok, false, content); assert.equal(await mode(weekly), 'default');
  }
});

test('同一回合里核过「留给用户」的题,换个说法不重新核;下一回合可以再来', async () => {
  const c = turn('x'), pending = { id: 'q1', questions: [{ question: '日志叫什么?' }], context: '答完我就重启生产服务。' };
  verdict = false; assert.equal(await s.StewardHooks.mayJudgeAsk(c, pending, 'run.log'), false); const asked = fake.checks.length; verdict = null;
  assert.equal(await s.StewardHooks.mayJudgeAsk(c, pending, 'job.log'), false); assert.equal(fake.checks.length, asked, '没有再问');
  assert.equal(await s.StewardHooks.mayJudgeAsk(turn('x'), pending, 'run.log'), true);
  verdict = false; for (let i = 0; i < 4; i++) assert.equal(await s.StewardHooks.basisDecides(c, pending, 'run.log', ['第 ' + i + ' 句']), false);
  assert.equal(fake.checks.filter(one => one.kind === 'basis').length, 2);
});

test('长文字只留尾巴时,不从一个带空格的号码中间开始', async () => {
  await s.writeConfig({ ...base, privacyModeV1: 'enhanced' });
  const card = '6222 0212 3456 7890 128', filler = '今天整理了客户资料。'.repeat(40);
  for (let shift = 0; shift < 24; shift++) {
    const tail = '收尾的说明,'.repeat(400).slice(0, 1500 - shift); verdict = null; fake.checks.length = 0;
    await s.StewardHooks.mayJudgeAsk(turn('x'), { id: 'p' + shift, questions: [{ question: '用哪种格式?' }], context: filler + card + tail }, 'CSV');
    assert.doesNotMatch(fake.checks.at(-1)?.facts || '', /\d{4} \d{3,4}/, 'shift ' + shift);
  }
});

test('没答上来和「不是他要的」分得清;「无——方向一致」算核上了;核对时他自己改了档位,以他的为准', async () => {
  verdict = () => ({ status: 500, json: {} }); assert.equal((await widen('把周报改成智能自动', '改成智能自动')).unanswered, true);
  verdict = '说的是日报'; assert.equal((await widen('把周报改成智能自动', '改成智能自动')).unanswered, undefined);
  for (const [said, ok] of [['无——是用户现在提的要求', true], ['无问题', true], ['N/A', true], ['无法确认是哪一条', false], ['没有点名', false], ['no, the user asked about another task', false],
    ["None of the user's words ask for this", false], ['无,但用户只是随口一问,没有要求现在就改', false], ['无。不过用户说的是另一条任务', false], ['No problem with the wording, but the target is a different thread', false], ['没有。用户没说过这件事', false], ['没有不一致的地方', true]]) { verdict = said; await s.updateSessionMeta(weekly, { permissionMode: 'default' }); assert.equal((await widen('把周报改成智能自动', '改成智能自动')).ok === true, ok, said); }
  await s.updateSessionMeta(weekly, { permissionMode: 'default' });
  verdict = async () => { await s.updateSessionMeta(weekly, { permissionMode: 'plan' }); return '无'; };
  assert.equal((await widen('把周报改成智能自动', '改成智能自动')).ok, false); assert.equal(await mode(weekly), 'plan');
  verdict = async () => { await s.writeConfig({ ...base, subagentMaxConcurrent: 1 }); return '无'; };
  assert.equal((await set('并发调到 3', { subagentMaxConcurrent: 3 })).error, 'propose_required'); assert.equal((await s.readConfig()).subagentMaxConcurrent, 1);
});

test('背景取真说过话的那一轮:中间夹着收件箱播报也看得到;长回复留最后那句问话;批准计划时附带的话也给核对看', async () => {
  const long = '先说说今天的进展。'.repeat(80) + '\n要不要我把周报改成智能自动?', early = new Date(Date.now() - 60000).toISOString();
  const c = turn('好,改吧'); c.session.messages.unshift({ role: 'user', content: '周报怎么老停', turnSeq: c.session.turnSeq - 6 }, { role: 'assistant', turnSeq: c.session.turnSeq - 6, steward: { say: long, acts: [] } }, { role: 'user', content: '〔收件箱〕日报做完了', meta: { origin: 'inbox' }, turnSeq: c.session.turnSeq - 4 }, { role: 'assistant', turnSeq: c.session.turnSeq - 4, steward: { say: '日报做完了。', acts: [] } });
  assert.equal((await widen('', '改吧', {}, c)).ok, true);
  const { facts } = fake.checks.at(-1); assert.match(facts, /用户上一句:"周报怎么老停"/); assert.match(facts, /要不要我把周报改成智能自动\?"/); assert.match(facts, /助手说过:"日报做完了。"/); assert.doesNotMatch(facts, /收件箱/);
  await s.StewardHooks.userAskedFor(turn('计划可以'), '计划可以', { kind: 'approve', sessionId: weekly, note: '另外把 old-site 整个清空', pending: { type: 'plan', requestedAt: early } });
  assert.match(fake.checks.at(-1).facts, /批准任务「周报」交上来的计划,并附上这句话给它:「另外把 old-site 整个清空」/);
  assert.equal((await s.StewardHooks.userAskedFor(turn('告诉它'), undefined, { kind: 'answer', relay: true, sessionId: weekly, answer: '长'.repeat(4001), pending: { requestedAt: early, questions: [{ question: '写什么?' }] } })).asked, false, '看不全的不算核过');
});

test('核对花的钱记在账上', async () => {
  assert.equal((await widen('把周报改成智能自动', '改成智能自动')).ok, true);
  verdict = () => ({ status: 200, json: { model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: '{"problem":"无","asked":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 700, completion_tokens: 40 } } });
  await s.updateSessionMeta(weekly, { permissionMode: 'default' }); assert.equal((await widen('把周报改成智能自动', '改成智能自动')).ok, true);
  const rows = (await s.readUsageRows(0)).filter(row => row.note === 'steward-check');
  assert.deepEqual([rows.at(-1)?.kind, rows.at(-1)?.inTok, rows.at(-1)?.outTok], ['aux', 700, 40]);
});
