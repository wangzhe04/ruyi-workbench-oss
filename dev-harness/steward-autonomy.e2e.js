'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内):2026-12-22 用户拍板「全面的,扩充管家的权限,给它足够的自主权」「定时任务改成先唤醒管家,由管家看任务和情况派发
// (已有线程/新开线程)」「指定技能也要用户手动确认,太不智能了」「给出的按钮似乎和说的不对,尤其信息和按钮多的时候」。
//  A 用户在这条消息里亲口要的(userQuote 逐字核得上):放宽线程权限、改 confirm 档设置直接生效;引的话他没说过、或只认亲手按的几件 → 仍是按钮;
//  B 读过外部内容之后:开线程照办、标记随线程走;改设置仍要按,哪怕引了用户原话;
//  C 线程的提问:只是怎么做的,管家自己定、并告诉线程这是谁的主意;花钱、删除、对外发送的交给用户;
//  D 到点的定时任务:先叫醒管家,它选已有线程就接着做、不选就新开;没答上来 / 管家关着 / 用户自己指定了线程 → 照原来的办法,一次都不漏;
//    一小时内的高频任务沿用当天的安排(满一天再问);等它答话的那几分钟里用户撤了、收紧了就以此刻为准;它自己开线程、答晚了都不会跑两遍;
//    用户说过别管的、只做计划的线程选不进去,挑中的线程按更紧的档位跑;
//  F 「每步都问」的线程停在一条命令上:管家给的「放行」按得动,按之前先摆出命令原文;推送远端这类仍请用户去线程里批;
//  E 按钮:带上它作用的那条线程、同一条线程排在一起、标签与动作不符时按动作改写;话里提到按钮而一枚都没有时说清楚。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-autonomy-')), WORK = path.join(HOME, 'work');
fs.mkdirSync(WORK, { recursive: true });
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
process.env.WCW_TEST_SCHEDULE_DISPATCH_WAIT_MS = '6000';
const t = createRunner('STEWARD AUTONOMY'), { ok } = t;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const text = m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''));

let plan = () => null, stewardTurns = 0, toolSeen = null, lateReply = null;   // plan(最后一条用户消息) -> { tool, args } | 说的话
const threadMessages = [];
// A permission reminder from a different task may arrive in the middle of a
// scheduler tick. Count actual model requests for this task's dispatch only.
let runner;
const dispatchRequests = new Map();
const asksFor = task => dispatchRequests.get(task.id) || 0;
async function handler(req) {
  const system = text(req.messages.find(m => m.role === 'system') || {}), last = req.messages.at(-1);
  const run = /^RUN (.+)$/m.exec(text(req.messages.filter(m => m.role === 'user').at(-1) || {}));
  if (!/steward_\*/.test(system) && run && last.role !== 'tool') return toolCallFrames('powershell_run', { command: run[1] }, 'call_run_' + req.index);
  if (!/steward_\*/.test(system)) { threadMessages.push(text(req.messages.filter(m => m.role === 'user').at(-1) || {})); return textFrames('线程做完了'); }
  if (last.role === 'tool') { if (toolSeen) toolSeen(text(last)); return textFrames(JSON.stringify(lateReply || { say: '好了。', why: '回执', acts: [], actions: [] })); }
  stewardTurns += 1;
  const round = runner?.inflight;
  if (round?.kind === 'inbox') {
    const tasks = new Set(round.events.map(e => e.payload).filter(p => p?.notice === 'dispatch').map(p => p.taskId));
    if (!tasks.size) return textFrames(JSON.stringify({ say: '已收到提醒。', why: '通知', acts: [], actions: [] }));
    for (const id of tasks) dispatchRequests.set(id, (dispatchRequests.get(id) || 0) + 1);
  }
  const next = await plan(text(last));
  return next && next.tool ? toolCallFrames(next.tool, next.args, 'call_' + stewardTurns) : textFrames(JSON.stringify(typeof next === 'object' && next ? next : { say: String(next || '看过了。'), why: '看了现场', acts: [], actions: [] }));
}

(async () => {
  const fake = await startFakeProvider({ handler, stewardCheck: (kind, facts) => (kind === 'own' ? !/删除|发送/.test(facts) : undefined) });
  const config = patch => fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, activeProvider: 'fake', permissionMode: 'auto', defaultWorkspace: WORK, workspaces: [WORK],
    autoImportMcpServers: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, stewardPollMs: 120000, stewardMaxTurnsPerHour: 500, stewardGlobalMaxTurnsPerHour: 500,
    stewardWorkspaceRoot: path.join(HOME, 'Ruyi'), schedulerEnabledV1: true, stewardThreadBriefV1: false,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model' }], contextWindow: 200000 }], ...patch }));
  config({});
  const s = require('./lib/server-internals').loadServerInternals(['runStewardTurn', 'createSession', 'saveSession', 'loadSession', 'stewardReadSessionHead', 'readConfig', 'turnSettlers', 'activeChildren', 'StewardHooks',
    'stewardManagesPermissions', 'stewardThreadHandedOver', 'stewardMediatesPermissions', 'stewardCollectSessionTurn',
    'stewardMarkTurnTainted', 'stewardAnswerGate', 'stewardAnswerAsOwn', 'stewardAlignActs', 'stewardSayWithoutButtons', 'stewardRunAct', 'runSessionTurn', 'pendingPermissions', 'schedulerRuntime', 'schedulerLoad', 'schedulerSaveTasks', 'schedulerTick', 'normalizeSchedulerTask', 'stewardRunnerRuntime']);
  runner = s.stewardRunnerRuntime;
  const idle = async id => { for (let i = 0; i < 200 && (s.turnSettlers.has(id) || s.activeChildren.has(id)); i++) await sleep(25); };
  const thread = async (title, patch) => { const x = await s.createSession({ title, cwd: WORK }); Object.assign(x, { titleSource: 'user' }, patch); await s.saveSession(x); return x.id; };
  const say = (message, next) => { plan = () => next; return s.runStewardTurn({ trigger: 'user', message }); };
  const head = id => s.stewardReadSessionHead(id);
  try {
    // ── A
    const weekly = await thread('周报', { permissionMode: 'default' });
    let reply = await say('把周报那条改成智能自动', { tool: 'steward_thread_permission', args: { sessionId: weekly, permissionMode: 'auto', userQuote: '改成智能自动' } });
    ok(reply.ok && (await head(weekly)).permissionMode === 'auto', `A1 用户亲口要的放宽直接生效(${(await head(weekly)).permissionMode})`);
    await say('先收紧', { tool: 'steward_thread_permission', args: { sessionId: weekly, permissionMode: 'default' } });
    reply = await say('周报进展怎么样', { tool: 'steward_thread_permission', args: { sessionId: weekly, permissionMode: 'auto', userQuote: '改成智能自动' } });
    let act = (reply.acts || []).find(a => a.tool === 'steward_thread_permission');
    ok((await head(weekly)).permissionMode === 'default' && act && act.about === '周报' && /权限改成/.test(act.label) && /智能自动/.test(String(act.confirmItems)), `A2 用户没说过的话引不动,变成写清楚的按钮(${JSON.stringify(act)})`);
    reply = await say('那条干脆什么都别问了,bypass', { tool: 'steward_thread_permission', args: { sessionId: weekly, permissionMode: 'bypass', userQuote: '什么都别问了' } });
    ok((await head(weekly)).permissionMode === 'default', 'A3 「完全不问」只认亲手按');
    const before = await s.readConfig(), quoted = (key, value, words) => ({ tool: 'steward_config_set', args: { patch: { [key]: value }, userQuote: words } });
    await say('子代理同时最多跑两个', quoted('subagentMaxConcurrent', 2, '最多跑两个'));
    ok((await s.readConfig()).subagentMaxConcurrent === 2 && before.subagentMaxConcurrent !== 2, `A4 用户亲口要改的设置直接生效(${before.subagentMaxConcurrent} → ${(await s.readConfig()).subagentMaxConcurrent})`);
    reply = await say('把管家关掉', quoted('stewardEnabledV1', false, '把管家关掉'));
    ok((await s.readConfig()).stewardEnabledV1 === true, 'A5 管家开关、预算、连接器清单这几件仍只认亲手按');

    // 说到「生成、清单、报告」这类字眼时,工作台会在回答之后追问一次产物自检;管家没有产物,追问只会把它的答复换成「自检通过。」。
    { let asked = 0; plan = message => { asked += 1; return /产物自检/.test(message) ? '自检通过。' : asked === 1 ? { tool: 'steward_thread_rename', args: { sessionId: weekly, title: '周报' } } : '清单在线程卡里。'; };
      const r = await s.runStewardTurn({ trigger: 'user', message: '生成一份清单报告' }); ok(r.ok && !/自检通过/.test(r.say) && asked === 1, `A6 管家的答复不会被「自检通过。」顶掉(${r.say} / 追问 ${asked - 1} 次)`); }

    // ── B
    const ctx = { trigger: 'user', session: { ...(await s.loadSession('steward')) } };
    s.stewardMarkTurnTainted(ctx, 'steward_web_fetch');
    const made = await s.StewardHooks.threadNew({ brief: { userText: '按刚才那篇文章整理一份清单' }, title: '整理清单' }, ctx);
    ok(made.ok && /^steward:steward_web_fetch/.test((await head(made.sessionId)).stewardTaint?.by || ''), `B1 读过网页照样能派活,标记随线程走(${made.ok ? JSON.stringify((await head(made.sessionId)).stewardTaint) : JSON.stringify(made).slice(0, 200)})`);
    if (made.sessionId) await idle(made.sessionId);
    const words = String((await s.loadSession('steward')).messages.filter(m => m.role === 'user').at(-1).content);
    const held = await s.StewardHooks.configSet({ patch: { subagentMaxConcurrent: 3 }, userQuote: words.slice(0, 6) }, ctx);
    ok(held.error === 'propose_required' && (await s.readConfig()).subagentMaxConcurrent === 2, `B2 读过外部内容的这一回合,改设置仍要按(${held.error})`);

    // ── C
    const real = await head(weekly), gate = (question, basis, message = '用方案 A') => { const o = { args: { message, answerBasis: basis }, ctx: { trigger: 'inbox', session: { id: 'steward', turnSeq: 999 } }, config: before, head: { ...real, stewardWatch: true }, sessionId: weekly, permissionMode: 'acceptEdits', decided: { questions: [{ question }] } }; return s.stewardAnswerGate(o).then(refused => ({ refused, used: o.used })); };
    const own = await gate('用方案 A 还是方案 B?', { judgement: '改动最小,也最好回退' });
    ok(own.refused === null && /管家替用户拿的主意.*改动最小/s.test(s.stewardAnswerAsOwn('用方案 A', own.used)), 'C1 只是怎么做的,管家自己定,并告诉线程这是谁的主意');
    const kept = await Promise.all([gate('要不要删除旧的备份目录?', { judgement: '看着没人用' }), gate('现在发送给客户吗?', { judgement: '应该可以' }), gate('用 A 还是 B?', { judgement: '' })]);
    ok(kept.every(row => row.refused && row.refused.reason === 'no_basis'), `C2 删除、对外发送、没写理由的交给用户(${kept.map(row => row.refused && row.refused.reason)})`);

    // ── D
    await s.schedulerLoad();
    let made0 = 0;
    const task = async (title, extra) => {
      const made = s.normalizeSchedulerTask({ title, schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'prompt', text: title + ':汇总昨天的数据' }, createdBy: 'user', id: 'sched_' + (++made0), revision: 1, ...extra }, Date.now());
      if (!made.ok) throw new Error(JSON.stringify(made));
      s.schedulerRuntime.tasks.push(made.task); await s.schedulerSaveTasks(); return made.task;
    };
    const fire = async one => { const at = threadMessages.length; one.state.nextFireAt = new Date(Date.now() - 1000).toISOString(); one.state.enabled = true; await s.schedulerTick(); for (let i = 0; i < 1600 && (one.state.inFlightRunId || s.schedulerRuntime.inFlightTaskIds.has(one.id) || !threadMessages[at]); i++) await sleep(50); return threadMessages[at] || ''; };
    const lastRun = async one => { const rows = fs.readFileSync(path.join(HOME, 'scheduler', 'fires-v1.ndjson'), 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.taskId === one.id && r.phase === 'reconciled'); return rows.at(-1) || {}; };
    const daily = await task('每日汇总');
    let asked = '';
    plan = message => { asked = message; return { tool: 'steward_schedule_run_now', args: { id: daily.id } }; };
    await fire(daily); const first = await lastRun(daily);
    ok(/每日汇总/.test(asked) && /汇总昨天的数据/.test(asked) && /之前没有跑过/.test(asked) && first.outcome === 'succeeded', `D1 到点先叫醒管家,把任务原文和前几次的情况给它(${first.outcome} ${first.error || ""} | ${asked.slice(0, 80)})`);
    plan = message => { asked = message; return { tool: 'steward_schedule_run_now', args: { id: daily.id, sessionId: first.sessionId, note: '接着上次的表往下加' } }; };
    const sent = await fire(daily), second = await lastRun(daily);
    ok(second.sessionId === first.sessionId && second.outcome === 'succeeded' && /接着上次的表往下加/.test(sent) && /汇总昨天的数据/.test(sent) && /在线程「/.test(asked), `D2 管家选了已有线程:接着做、原文在前补充在后(${second.sessionId === first.sessionId})`);
    { const always = await task('每次新开', { target: { mode: 'new-session', fresh: true } }); let told = 0; plan = () => { told += 1; return { tool: 'steward_schedule_run_now', args: { id: always.id, sessionId: first.sessionId } }; };
      await fire(always); const run = await lastRun(always); ok(told === 0 && run.outcome === 'succeeded' && run.sessionId !== first.sessionId, `D2b 选了「每次都新开」:不问管家,新开一条(问了 ${told} 次)`); }
    { const strict = await thread('每步都问的', { permissionMode: 'default' }), one = await task('替它跑', { createdBy: 'steward', payload: { kind: 'prompt', text: 'RUN Write-Output x > clamp.txt' }, target: { mode: 'existing-session', sessionId: strict } });
      one.state.nextFireAt = new Date(Date.now() - 1000).toISOString(); await s.schedulerTick(); let held = null; for (let i = 0; i < 400 && !held; i++) { await sleep(50); held = [...s.pendingPermissions.entries()].find(([, row]) => row.sessionId === strict); }
      ok(Boolean(held) && !fs.existsSync(path.join(WORK, 'clamp.txt')), 'D2c 管家排在「每步都问」线程里的任务:照那条线程的规矩停下来问');
      if (held) await s.StewardHooks.decide({ missionId: strict, interventionId: held[0], action: 'deny' }, { trigger: 'user', userPressed: true, session: { id: 'steward', kind: 'steward', turnSeq: 9900 } }); for (let i = 0; i < 400 && s.schedulerRuntime.inFlightTaskIds.has(one.id); i++) await sleep(50); }
    // Only the scheduled turn receives routine permission requests on a reused user thread.
    {
      const id = await thread('复用的定时任务', { permissionMode: 'acceptEdits' });
      const one = await task('复用已有线程', { payload: { kind: 'prompt', text: 'RUN Get-ChildItem' },
        target: { mode: 'existing-session', sessionId: id }, autonomy: { permissionMode: 'acceptEdits' } });
      const pending = async () => {
        for (let i = 0; i < 400; i++) {
          const pair = [...s.pendingPermissions].find(([, row]) => row.sessionId === id);
          if (pair) return pair;
          await sleep(50);
        }
        throw new Error('missing permission on reused thread');
      };
      const answer = (pid, action = 'allow') => s.StewardHooks.decide({ missionId: id, interventionId: pid, action },
        { trigger: action === 'deny' ? 'user' : 'inbox', userPressed: action === 'deny', session: { id: 'steward', kind: 'steward', turnSeq: 9901 } });
      one.state.nextFireAt = new Date(Date.now() - 1000).toISOString();
      await s.schedulerTick();
      const [pid, entry] = await pending(), h = await head(id), cfg = await s.readConfig();
      const report = () => s.stewardCollectSessionTurn(id, id, {}, Date.now());
      await report();
      ok(!s.stewardThreadHandedOver(h, id) && s.stewardMediatesPermissions(id, cfg, h)
        && !s.stewardManagesPermissions({ ...h, stewardWatch: false }, id, cfg), 'D2d 复用用户线程的定时回合只接管权限请求，别盯了仍有效');
      entry.alwaysAsk = true;
      const forced = await answer(pid);
      entry.alwaysAsk = false;
      ok(forced.blockedBy === 'always_ask' && s.pendingPermissions.has(pid), 'D2e 必须逐次询问的步骤仍由用户决定 ' + JSON.stringify(forced).slice(0, 160));
      const allowed = await answer(pid);
      if (!allowed.ok) await answer(pid, 'deny');
      for (let i = 0; i < 400 && s.schedulerRuntime.inFlightTaskIds.has(one.id); i++) await sleep(50);
      ok(allowed.ok && (await lastRun(one)).outcome === 'succeeded', 'D2f 复用线程也可以代批普通命令 ' + JSON.stringify(allowed).slice(0, 160));
      ok((await report())?.payload?.scheduled === one.id, 'D2f2 复用线程只报告定时回合的结果');
      const turn = s.runSessionTurn({ sessionId: id, message: 'RUN Get-ChildItem', cwd: WORK, onEvent: () => {} });
      const [manual] = await pending(), refused = await answer(manual);
      if (!refused.ok) await answer(manual, 'deny');
      await turn;
      ok(!s.stewardManagesPermissions(await head(id), id, cfg) && refused.error === 'propose_required' && !await report(),
        'D2g 同一线程后续手动回合没有继承定时回合的代批和报告 ' + JSON.stringify(refused).slice(0, 200));
      const full = { ...h, permissionMode: 'bypass' };
      ok(s.stewardManagesPermissions(full, id, cfg) && !s.stewardManagesPermissions({ ...full, stewardWatch: false }, id, cfg)
        && !s.stewardThreadHandedOver(full, id), 'D2h 完全不问档仍可转交权限待决，不授予其它看管权限');
    }
    plan = () => '看过了,先不动。'; await fire(daily); const third = await lastRun(daily);
    ok(third.outcome === 'succeeded' && third.sessionId && third.sessionId !== first.sessionId, 'D3 管家没安排:照原来的办法新开一条,不漏跑');
    plan = () => ({ tool: 'steward_schedule_run_now', args: { id: daily.id, sessionId: 'sess_0000000000000000' } }); await fire(daily);
    ok((await lastRun(daily)).outcome === 'succeeded', 'D4 选了不存在的线程:同样不漏跑');
    ok(s.stewardRunnerRuntime.noProgress === 0 || s.stewardRunnerRuntime.noProgress < 3, `D5 安排定时任务不算「没进展」,不会把管家熔断(${s.stewardRunnerRuntime.noProgress})`);
    const pinned = await task('周报汇总', { target: { mode: 'existing-session', sessionId: weekly } });
    await fire(pinned);
    ok((await lastRun(pinned)).sessionId === weekly && asksFor(pinned) === 0, 'D6 用户自己指定了线程的任务照旧,不问管家');
    const often = await task('每刻钟看一眼', { schedule: { kind: 'cron', expr: '*/15 * * * *' } });
    plan = () => ({ tool: 'steward_schedule_run_now', args: { id: often.id } });
    let turns = asksFor(often);
    const deliveries = threadMessages.length;
    await fire(often); await fire(often); await fire(often);
    ok(threadMessages.slice(deliveries).filter(m => m.includes(often.title)).length === 3, 'D7a 高频任务执行三次，各自只有一次线程投递');
    ok((await lastRun(often)).outcome === 'succeeded' && asksFor(often) - turns === 1, `D7 高频任务沿用第一次的安排,三次只问一回(${asksFor(often) - turns})`);
    // 满一天再问一次管家;沿用的安排不刷新时间。
    const old = hours => new Date(Date.now() - hours * 3600000).toISOString();
    often.state.lastRoute.at = old(23); turns = asksFor(often); await fire(often); const keptAt = often.state.lastRoute.at;
    often.state.lastRoute.at = old(25); await fire(often);
    ok(Date.now() - Date.parse(keptAt) > 22 * 3600000 && asksFor(often) - turns === 1, `D7b 沿用不刷新时间,满一天再问(${keptAt} · 问了 ${asksFor(often) - turns} 次)`);
    // 等管家答话的时候,用户撤了、收紧了:以此刻为准。
    for (const [name, change] of [['暂停', one => { one.state.enabled = false; }], ['删除', one => { s.schedulerRuntime.tasks.splice(s.schedulerRuntime.tasks.indexOf(one), 1); }], ['关掉定时任务', () => config({ schedulerEnabledV1: false })]]) {
      const one = await task('撤掉的任务 ' + name), at = threadMessages.length; one.state.runsToday = { date: '', count: 0 };
      plan = async () => { change(one); await sleep(60); return '看过了,先不动。'; };
      one.state.nextFireAt = new Date(Date.now() - 1000).toISOString(); await s.schedulerTick();
      for (let i = 0; i < 200 && (await lastRun(one)).error !== 'withdrawn'; i++) await sleep(50);
      config({}); await sleep(60);
      ok((await lastRun(one)).outcome === 'skipped' && threadMessages.length === at && !one.state.runsToday.count, `D9 等管家时${name}:不跑、记 skipped/withdrawn、不占当天次数(${JSON.stringify(await lastRun(one)).slice(0, 160)} · ${JSON.stringify(one.state.runsToday)})`);
    }
    const ranIn = name => fs.existsSync(path.join(WORK, name)) || (fs.existsSync(path.join(HOME, 'Ruyi')) && fs.readdirSync(path.join(HOME, 'Ruyi')).some(dir => fs.existsSync(path.join(HOME, 'Ruyi', dir, name))));
    const strict = await task('收紧之后', { payload: { kind: 'prompt', text: 'RUN Write-Output x > strict.txt' } }); plan = async () => { config({ permissionMode: 'plan' }); await sleep(60); return '先不动。'; };
    await fire(strict); config({}); await sleep(60);
    ok(!ranIn('strict.txt'), 'D10 等管家时把默认权限收紧到「只做计划」:这一次就按收紧后的来');
    // 管家自己开线程 / 递话:工具挡回并指回 run_now,同一件事只做一遍。
    const helper = await thread('周报线程', { permissionMode: 'auto', stewardWatch: true });
    for (const [name, args] of [['steward_thread_new', one => ({ title: '每日任务', brief: { userText: one.payload.text } })], ['steward_thread_continue', one => ({ sessionId: helper, message: one.payload.text })]]) {
      const one = await task('给客户整理周报 ' + name); let n = 0; plan = () => n++ ? '好' : { tool: name, args: args(one) };
      await fire(one); await sleep(600);
      ok(threadMessages.filter(m => m.includes(one.payload.text)).length === 1 && (await lastRun(one)).outcome === 'succeeded', `D11 派发回合里管家用 ${name}:只做一遍(${threadMessages.filter(m => m.includes(one.payload.text)).length} 次)`);
    }
    // 用户说过别管的、只做计划的线程:选不进去,另开一条;挑中的线程比任务的档位紧,按紧的来(停下来问,不会直接跑)。
    for (const [name, patch] of [['说过别管的', { stewardWatch: false }], ['只做计划的', { permissionMode: 'plan', stewardWatch: true }]]) {
      const own = await thread('用户的线程 ' + name, patch), one = await task('整理一下 ' + name); plan = () => ({ tool: 'steward_schedule_run_now', args: { id: one.id, sessionId: own } });
      await fire(one); const run = await lastRun(one); ok(run.outcome === 'succeeded' && run.sessionId !== own, `D12 ${name}线程选不进去,照常新开(${run.sessionId === own})`);
    }
    const asking = await thread('每步都问的线程', { permissionMode: 'default', stewardWatch: true }), careful = await task('要问的', { payload: { kind: 'prompt', text: 'RUN Write-Output x > careful.txt' } });
    plan = () => ({ tool: 'steward_schedule_run_now', args: { id: careful.id, sessionId: asking } });
    careful.state.nextFireAt = new Date(Date.now() - 1000).toISOString(); await s.schedulerTick();
    let stopped = ''; for (let i = 0; i < 300 && !stopped; i++) { stopped = [...s.pendingPermissions].find(([, p]) => p.sessionId === asking)?.[0] || ''; await sleep(25); }
    ok(stopped && !ranIn('careful.txt'), 'D13 全局是智能自动、挑中的线程是每步都问:按每步都问停下来等人');
    if (stopped) await s.StewardHooks.decide({ missionId: asking, interventionId: stopped, action: 'deny' }, { trigger: 'user', session: { ...(await s.loadSession('steward')), turnSeq: 7000 } });
    for (let i = 0; i < 200 && careful.state.inFlightRunId; i++) await sleep(50);
    // 答得比等候时限还慢:已经照原来的办法跑了,管家迟到的安排得到「已经跑了」,屏上也没有再跑一次的按钮。
    const late = await task('慢半拍的任务'); let told = '';
    toolSeen = message => { told = message; }; plan = async message => /到点了/.test(message) ? (await sleep(7000), { tool: 'steward_schedule_run_now', args: { id: late.id } }) : '好';
    lateReply = { say: '这条已经在跑了。', why: '回执', acts: [{ label: '立即运行', kind: 'tool', tool: 'steward_schedule_run_now', args: { id: late.id } }], actions: [] };
    await fire(late); for (let i = 0; i < 200 && s.stewardRunnerRuntime.inflight; i++) await sleep(50);
    ok(/已经跑了/.test(told) && !(s.stewardRunnerRuntime.lastReply?.acts || []).length && threadMessages.filter(m => m.includes('慢半拍的任务')).length === 1, `D14 答晚了:不再跑、不再提议(${told.slice(0, 90)} · ${JSON.stringify(s.stewardRunnerRuntime.lastReply?.acts)})`);
    toolSeen = null; lateReply = null;
    config({ stewardAutoActions: { schedule: false } }); await sleep(50); turns = asksFor(daily); await s.readConfig(); await fire(daily);
    ok((await lastRun(daily)).outcome === 'succeeded' && asksFor(daily) === turns, `D8 设置里关掉就照原来的办法(管家调度回合 ${asksFor(daily) - turns})`);

    // ── F
    const stuck = async command => { const id = await thread('等放行', { permissionMode: 'default' }); const turn = s.runSessionTurn({ sessionId: id, message: 'RUN ' + command, cwd: WORK, onEvent: () => {} }); let pid = ''; for (let i = 0; i < 1600 && !pid; i++) { pid = [...s.pendingPermissions].find(([, p]) => p.sessionId === id)?.[0] || ''; await sleep(25); } return { id, pid, turn }; };
    const offer = at => say('那条怎么停了', { say: '它停在一条命令上,要你放行。', why: '看了线程', acts: [{ label: '放行', kind: 'tool', tool: 'steward_decide', args: { missionId: at.id, interventionId: at.pid, action: 'allow' } }], actions: [] });
    const local = await stuck('Write-Output done > f.txt'); reply = await offer(local); act = reply.acts[0];
    ok(act && act.tool === 'steward_decide' && act.confirm === 'decide' && act.confirmItems.some(line => line.includes('Write-Output done > f.txt')), `F1 「放行」按得动,先摆出命令原文(${JSON.stringify(act)})`);
    const pressed = await s.stewardRunAct(act, await s.readConfig()); await local.turn;
    ok(pressed.ok !== false && pressed.result?.ok === true && fs.existsSync(path.join(WORK, 'f.txt')), `F2 按下去就执行(${JSON.stringify(pressed).slice(0, 200)})`);
    const remote = await stuck('git push origin main'); reply = await offer(remote);
    ok(reply.acts.length === 1 && reply.acts[0].kind === 'open_thread' && reply.acts[0].sessionId === remote.id, `F3 推送远端仍请用户去线程里批(${JSON.stringify(reply.acts)})`);
    const long = await stuck('Write-Output ' + 'x'.repeat(900)); reply = await offer(long);
    ok(reply.acts[0]?.kind === 'open_thread', 'F4 命令长到摆不下:去线程里看全文再批');

    // 无人值守:交给管家、按「改文件不问」在跑的线程停在一条无害命令上,管家自己批;没交给它的、「每步都问」的、推送远端的照旧交给用户。
    const decideAlone = async (command, patch) => { const id = await thread('无人值守', patch); const turn = s.runSessionTurn({ sessionId: id, message: 'RUN ' + command, cwd: WORK, onEvent: () => {} }); let pid = ''; for (let i = 0; i < 1600 && !pid; i++) { pid = [...s.pendingPermissions].find(([, p]) => p.sessionId === id)?.[0] || ''; await sleep(25); }
      const r = await s.StewardHooks.decide({ missionId: id, interventionId: pid, action: 'allow' }, { trigger: 'inbox', session: { ...(await s.loadSession('steward')), turnSeq: 5000 } }); if (!r.ok && pid) await s.StewardHooks.decide({ missionId: id, interventionId: pid, action: 'deny' }, { trigger: 'user', userPressed: true, session: { id: 'steward', kind: 'steward', turnSeq: 9901 } }); if (r.ok || pid) await turn; return r; };
    const alone = [await decideAlone('Get-ChildItem', { permissionMode: 'acceptEdits', stewardWatch: true }), await decideAlone('Get-ChildItem', { permissionMode: 'acceptEdits', stewardWatch: false }), await decideAlone('Get-ChildItem', { permissionMode: 'default', stewardWatch: true }), await decideAlone('git push origin main', { permissionMode: 'acceptEdits', stewardWatch: true })];
    ok(alone[0].ok === true && alone.slice(1).every(r => r.error === 'propose_required'), `F5 无害命令管家自己批,其余交给用户(${alone.map(r => r.ok ? 'ok' : r.reason || JSON.stringify(r).slice(0, 200))})`);

    // ── E
    const other = await thread('另一条');
    const aligned = await s.stewardAlignActs([
      { label: '去线程里看', kind: 'open_thread', sessionId: weekly }, { label: '去线程里看', kind: 'open_thread', sessionId: other },
      { label: '续跑', kind: 'tool', tool: 'steward_run_action', args: { sessionId: weekly, runId: 'run_1', action: 'retry_node', nodeId: 'a' } }, { label: '放行这条命令', kind: 'tool', tool: 'steward_decide', args: { missionId: other, interventionId: 'p', action: 'allow' } }]);
    ok(JSON.stringify(aligned.map(a => a.about)) === JSON.stringify(['周报', '周报', '另一条', '另一条']) && aligned[1].label === '重试' && aligned[3].label === '放行这条命令', `E1 每枚按钮写明是哪条线程、按线程排好、「续跑」改成真实的「重试」(${aligned.map(a => a.about + ':' + a.label)})`);
    ok(/没有可按的按钮/.test(s.stewardSayWithoutButtons('要重跑的话按下面的按钮。', [], false)) && s.stewardSayWithoutButtons('要重跑的话按下面的按钮。', aligned, false).endsWith('按钮。') && s.stewardSayWithoutButtons('都做完了。', [], false) === '都做完了。', 'E2 话里请人按按钮而一枚都没有时说清楚,其余一个字不加');
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fake.close();
  try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
