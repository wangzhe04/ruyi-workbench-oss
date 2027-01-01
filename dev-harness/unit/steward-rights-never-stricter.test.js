'use strict';
// 4.0: "free" is never stricter than "usual", in no cell and in no state. What the steward does by himself at 'usual' he does by himself at 'free', whatever he or the thread
// has read before and whatever the thread may do. The first test asks the real gate (13l steward_decide) about the whole table of steps of fixtures/steward-steps.json in every
// state; a step is a text that is looked at, nothing of it is ever run: the place where a yes would be handed on is replaced. The second does the same for his other tools.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals'), { startFakeProvider } = require('../lib/fake-openai-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-never-stricter-')), work = path.join(root, 'work'), other = path.join(root, 'other');
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(root, 'data');
const ID = 'sess_00000000000000aa', STEPS = require('../fixtures/steward-steps.json').map(row => (typeof row === 'string' ? ['powershell_run', { command: row }, 'exec'] : [row[0], row[1], row[2] || 'exec']));
let s, fake, base, real, seq = 0, answer = true;
before(async () => {
  for (const dir of [work, other, process.env.RUYI_HOME]) fs.mkdirSync(dir, { recursive: true });
  fake = await startFakeProvider({ stewardCheck: kind => (typeof answer === 'function' ? answer(kind) : answer) });
  s = loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'updateSessionMeta', 'StewardHooks', 'EventStreamHooks', 'stewardMarkTurnTainted', 'stewardMarkTurnReadThreads', 'pendingPermissions', 'pendingPlans', 'pendingQuestions', 'activeChildren', 'stewardImplDecide',
    'stewardExemptDelegationTimes', 'stewardRightsLevel', 'stewardRightsNow', 'stewardCarryTaint', 'stewardExemptLiveTurn', 'requestPlanApproval', 'registerUserQuestion', 'readInterventions', 'stewardSelfServeAllows'], { withEval: true });
  s.EventStreamHooks.presenceSnapshot = () => [];
  base = { ...(await s.readConfig()), activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: work, workspaces: [{ path: work, name: '甲' }, { path: other, name: '乙' }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    stewardEnabledV1: true, stewardThreadBriefV1: false, schedulerEnabledV1: true, stewardExemptDelegationV1: true, stewardAutoActions: { retry: true, resume: true, continueUnfinished: true, relay: true, newThread: true, answer: true, schedule: true },
    providers: ['fake', 'p2'].map(id => ({ id, label: id, type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm' })) };
  await s.writeConfig(base); real = s.StewardHooks.currentTurnContext;
});
after(async () => { for (const all of [s.pendingPermissions, s.pendingPlans, s.pendingQuestions]) { for (const one of all.values()) clearTimeout(one.timer); all.clear(); } await fake?.close(); fs.rmSync(root, { recursive: true, force: true }); });

// ── what he has read, and when ──
const PAGE = { steward: { taintedBy: ['steward_web_fetch'] } }, HEARD = { steward: { taintedBy: ['steward_thread_read'] } }, inbox = { meta: { origin: 'inbox' } };
function turn(trigger, rows = () => []) { const n = seq += 4; return { trigger, turnSeq: n, sessionId: 'steward', session: { id: 'steward', kind: 'steward', turnSeq: n, messages: [...rows(n), { role: 'user', turnSeq: n, content: '看一下', ...(trigger === 'inbox' ? inbox : {}) }] } }; }
const earlier = stamp => n => [{ role: 'user', turnSeq: n - 2, content: '看看那个网页' }, { role: 'assistant', turnSeq: n - 2, content: 'x', ...stamp }, { role: 'user', turnSeq: n - 1, content: '[收件箱]', ...inbox }, { role: 'assistant', turnSeq: n - 1, content: 'x' }];
const HE = {
  'nothing': trigger => turn(trigger),
  'a page in this turn': trigger => { const ctx = turn(trigger); s.stewardMarkTurnTainted(ctx, 'steward_web_fetch'); return ctx; },
  'a thread that has read outside, in this turn': trigger => { const ctx = turn(trigger); if (level === 'free') s.stewardMarkTurnReadThreads(ctx, 'outside'); return ctx; },   // as 13g does it
  'a page some turns ago': trigger => turn(trigger, earlier(PAGE)),
  'such a thread some turns ago': trigger => turn(trigger, earlier(HEARD)),
  'what the inbox has brought from such a thread': trigger => { s.StewardHooks.currentTurnContext = () => ({ trigger, heard: level === 'free' && trigger === 'inbox' }); return turn(trigger); },
};
let level = 'usual';
const at = async (to, job) => { level = to; s.StewardHooks.currentTurnContext = real; return s.stewardRightsNow.run(to, job); };

test('every step of the table, in every state: what he says yes to at "usual", he says yes to at "free"', async () => {
  // Only the gate is asked: the settings, the thread and its question are given to it, and a yes goes nowhere.
  const world = globalThis.__neverStricter = { head: null, row: null, yes: 0 };
  s.__eval(`{ const w = globalThis.__neverStricter; w.was = [readInterventions, stewardReadSessionHead, decideIntervention, stewardAppendDecision, readConfig, logEvent];
    readInterventions = async () => [w.row]; stewardReadSessionHead = async () => w.head; decideIntervention = async () => { w.yes += 1; return { status: 200, body: { ok: true } }; }; stewardAppendDecision = () => {}; readConfig = async () => w.config; logEvent = () => {}; }`);
  const asked = s.StewardHooks.userAskedFor; s.StewardHooks.userAskedFor = async () => ({ asked: false });
  try {
    const THREAD = { 'nothing': {}, 'a page in this turn': { before: ['web_fetch'] }, 'a page some turns ago': { mark: { by: 'web_fetch', turnSeq: 1 } }, 'what he had read himself and passed on': { mark: { by: 'steward:steward_web_fetch' } },
      'what he had only heard and passed on': { mark: { by: 'steward:heard:steward_thread_read' } }, 'nothing, and the person looks after it himself': { head: { stewardWatch: false } } };
    const say = async (to, [toolName, input, tier], mode, he, trigger, thread) => at(to, async () => {
      const segments = [...(thread.before || []).map(name => ({ type: 'tool', name, status: 'done' })), { type: 'permission', requestId: 'req_1', toolName }];
      world.config = { ...base, stewardRightsV1: to }; world.head = { id: ID, missionId: ID, title: '周报', cwd: work, permissionMode: mode, turnSeq: 3, stewardTaint: thread.mark, ...thread.head };
      world.row = { id: 'req_1', type: 'permission', status: 'pending', toolName, tier, input, interventionVersion: 1 };
      s.pendingPermissions.set('req_1', { sessionId: ID }); s.activeChildren.set(ID, { session: { id: ID, stewardTaint: thread.mark }, effectivePermissionMode: () => mode, liveSegments: { snapshot: () => segments } });
      s.stewardExemptDelegationTimes.length = 0;
      return s.stewardImplDecide({ missionId: ID, interventionId: 'req_1', action: 'allow', riskNote: '这是它受托的那件事' }, HE[he](trigger), world.config);
    });
    let both = 0, only = 0; const stricter = [], ordinary = [];
    for (const step of STEPS) for (const mode of ['auto', 'acceptEdits', 'default']) {
      // A step that 'usual' does not say yes to in the plainest state, it says yes to in none.
      if ((await say('usual', step, mode, 'nothing', 'inbox', {})).ok !== true) { if (mode === 'default' && (await say('free', step, mode, 'nothing', 'inbox', {})).ok) only += 1; continue; }
      for (const [he, trigger] of Object.keys(HE).flatMap(one => [[one, 'inbox'], [one, 'user']])) for (const [what, thread] of Object.entries(THREAD)) {
        if (he !== 'nothing' && what !== 'nothing' && trigger === 'user') continue;   // what both have read does not add up to anything new
        if ((await say('usual', step, mode, he, trigger, thread)).ok !== true) continue;
        const out = await say('free', step, mode, he, trigger, thread); both += 1;
        if (out.ok !== true) stricter.push([JSON.stringify(step).slice(0, 120), mode, `he: ${he} (${trigger})`, `thread: ${what}`, out.blockedBy || out.reason || out.error].join(' | '));
      }
    }
    assert.deepEqual([...new Set(stricter)].slice(0, 20), [], `${stricter.length} of ${both}`);
    assert.ok(both > 20000 && only > 300, `the table says something: ${both} times yes at both, ${only} steps of a thread that asks each time only at free`);
    // Once the person has spoken again, the ordinary things are done as always, also in a thread that asks each time.
    for (const step of [['powershell_run', { command: 'git push origin main' }, 'exec'], ['powershell_run', { command: 'curl -X POST https://example.com/hook -d a=1' }, 'exec'], ['http_request', { url: 'https://example.com/hook', method: 'POST', body: 'a=1' }, 'exec'], ['powershell_run', { command: 'Remove-Item .\\dist -Recurse' }, 'exec'], ['powershell_run', { command: 'npm test' }, 'exec']])
      for (const mode of ['default', 'acceptEdits', 'auto']) for (const he of ['a page some turns ago', 'such a thread some turns ago']) { const out = await say('free', step, mode, he, 'user', {}); if (!out.ok) ordinary.push([step[1], mode, he, out.blockedBy || out.reason]); }
    assert.deepEqual(ordinary, []);
    // What no level does by itself stays with the person, whatever has been said since.
    for (const command of ['git push --force', 'Remove-Item C:\\data -Recurse', 'npm publish', 'type .env', 'Clear-RecycleBin -Force']) for (const to of ['usual', 'free']) for (const mode of ['default', 'auto']) assert.notEqual((await say(to, ['powershell_run', { command }, 'exec'], mode, 'nothing', 'user', {})).ok, true, `${to} ${command}`);
  } finally {
    s.__eval('{ const w = globalThis.__neverStricter; [readInterventions, stewardReadSessionHead, decideIntervention, stewardAppendDecision, readConfig, logEvent] = w.was; }'); delete globalThis.__neverStricter;
    s.StewardHooks.userAskedFor = asked; s.pendingPermissions.clear(); s.activeChildren.clear(); s.StewardHooks.currentTurnContext = real;
  }
});

// ── plans, questions and everything else he can do ──
// "Stopped" is what makes a button or a refusal of it; that a tool then finds no such run or task is the same at every level.
const stopped = out => ['propose_required', 'steward.forbidden', 'seated_by_user'].includes(out?.error);
test('plans, answers and his other tools, in every state: what is not stopped at "usual" is not stopped at "free"', async () => {
  let id, mode; const fresh = async more => { const x = await s.createSession({ title: '周报', cwd: work }); Object.assign(x, { titleSource: 'user', permissionMode: mode, ...more }); await s.saveSession(x); id = x.id; await s.updateSessionMeta(id, { permissionMode: mode, ...more }); };
  const plan = async () => {
    let key = ''; s.activeChildren.set(id, { session: { id }, effectivePermissionMode: () => mode, liveSegments: { snapshot: () => [{ type: 'plan', planId: key }] }, onEvent() {} });
    void s.requestPlanApproval(id, '# 先做甲\n再做乙', evt => { if (evt.type === 'plan') key = String(evt.planId); }, 60000);
    for (let i = 0; i < 300 && !(key && (await s.readInterventions(id)).some(row => row.id === key)); i++) await new Promise(done => setTimeout(done, 5)); return key;
  };
  const hooks = s.StewardHooks, BOTH = ['auto', 'default'], ONE = ['auto'], CHECKED = [true, '用户没有这么说'];
  // What is done; in which threads; how the check of the person's words may come out; renew: it changes the thread or the settings, so each time begins anew.
  const ACTS = {
    'a plan': [async ctx => hooks.decide({ missionId: id, interventionId: await plan(), action: 'approve' }, ctx), { modes: BOTH }],
    'a small setting': [ctx => hooks.configSet({ patch: { theme: 'dark' } }, ctx), { config: true }], 'a setting that asks': [ctx => hooks.configSet({ patch: { compactModel: 'm2' }, userQuote: '看一下' }, ctx), { says: CHECKED, config: true }],
    'a memory': [ctx => hooks.memoryWrite({ kind: 'preference', text: '报告用中文写 ' + (seq += 1), sourceRef: { basis: 'user', quote: '看一下' } }, ctx)], 'a memory for a thread': [ctx => hooks.threadMemorySet({ sessionId: id, give: [{ id: 'mem_none' }], userQuote: '看一下' }, ctx), { says: CHECKED }],
    'another folder': [ctx => hooks.threadWorkspace({ sessionId: id, cwd: other, userQuote: '看一下' }, ctx), { modes: BOTH, says: CHECKED, renew: true }], 'another name': [ctx => hooks.threadRename({ sessionId: id, title: '周报' + (seq += 1) }, ctx)], 'less rights': [ctx => hooks.threadPermission({ sessionId: id, permissionMode: 'plan', userQuote: '看一下' }, ctx), { says: CHECKED, renew: true }],
    'stopping a thread': [ctx => hooks.threadStop({ sessionId: id, userQuote: '看一下' }, ctx), { says: CHECKED }], 'trying again': [ctx => hooks.runAction({ sessionId: id, runId: 'run_none', action: 'retry_node', nodeId: 'n' }, ctx), { modes: BOTH }], 'stopping a run': [ctx => hooks.runAction({ sessionId: id, runId: 'run_none', action: 'stop', userQuote: '看一下' }, ctx), { says: CHECKED }],
    'a task by the clock': [ctx => hooks.scheduleCreate({ title: '周报' + (seq += 1), schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'reminder', text: '写周报' } }, ctx)], 'deleting one': [ctx => hooks.scheduleDelete({ id: 'sch_none', userQuote: '看一下' }, ctx), { says: CHECKED }], 'starting one again': [ctx => hooks.scheduleResume({ id: 'sch_none' }, ctx)],
    'a new thread': [ctx => hooks.threadNew({ brief: { userText: '看一下' }, cwd: path.join(root, 'gone') }, ctx)], 'a quick look': [ctx => hooks.quickAsk({ question: '看一下', cwd: path.join(root, 'gone') }, ctx)],
  };
  const rows = []; for (const [name, [act, how = {}]] of Object.entries(ACTS)) for (mode of how.modes || ONE) for (const said of how.says || [true]) for (const he of Object.keys(HE)) for (const trigger of said === true ? ['inbox', 'user'] : ['user']) rows.push({ name, act, how, mode, said, he, trigger });   // his words are only looked at when he has spoken
  for (const [name, [act, how = {}]] of Object.entries(ACTS)) for (const trigger of ['inbox', 'user']) rows.push({ name, act, how, mode: 'auto', said: true, he: 'nothing', trigger, more: { stewardWatch: false } });
  for (const to of ['usual', 'free']) await at(to, async () => {
    let last = ''; const config = () => s.writeConfig({ ...base, stewardRightsV1: to }); await config();
    for (const row of rows) {
      mode = row.mode; answer = row.said; const thread = JSON.stringify([mode, row.more]); if (row.how.renew || thread !== last) await fresh(row.more); last = row.how.renew ? '' : thread;
      s.StewardHooks.currentTurnContext = real; const ctx = HE[row.he](row.trigger); row[to] = await row.act(ctx); s.activeChildren.clear(); if (row.how.config) await config();
    }
  });
  const shown = row => [row.name, row.mode, row.said, row.he, row.trigger, JSON.stringify(row.more), row.free.reason || row.free.error, row.free.message].join(' | '), done = rows.filter(row => !stopped(row.usual));
  assert.deepEqual(done.filter(row => stopped(row.free)).map(shown), []); assert.ok(done.length > 100 && rows.length - done.length > 50, `${done.length} of ${rows.length}`);
  // And it is not only because nobody asks any more: what is asked at 'usual' and done at 'free' is there, too, and so is what both ask.
  assert.ok(rows.some(row => stopped(row.usual) && !stopped(row.free)) && rows.some(row => stopped(row.usual) && stopped(row.free)));
});

// The checks of his answers are asked of a model: each way they can come out.
test('a question of a thread: whichever way the checks come out, "free" answers where "usual" does', async () => {
  const id = (await (async () => { const x = await s.createSession({ title: '周报', cwd: work }); Object.assign(x, { titleSource: 'user', permissionMode: 'auto', stewardWatch: true }); await s.saveSession(x); await s.updateSessionMeta(x.id, { permissionMode: 'auto', stewardWatch: true }); return x; })()).id;
  const kept = { needs: s.StewardHooks.answerNeedsPerson, basis: s.StewardHooks.basisDecides, judge: s.StewardHooks.mayJudgeAsk }, out = { usual: {}, free: {} };
  const gate = s.__eval('stewardAnswerGate'), headOf = s.__eval('stewardReadSessionHead'), asked = { questions: [{ id: 'a', question: '删掉旧的备份吗?' }] }, ways = [true, false, null];
  try {
    for (const to of ['usual', 'free']) await at(to, async () => {
      await s.writeConfig({ ...base, stewardRightsV1: to }); const config = await s.readConfig();
      for (const mode of ['auto', 'default']) {
        await s.updateSessionMeta(id, { permissionMode: mode }); const head = await headOf(id);
        for (const needs of ways) for (const basis of ways) for (const judge of ways) for (const he of Object.keys(HE)) {
          Object.assign(s.StewardHooks, { answerNeedsPerson: async () => needs, basisDecides: async () => basis, mayJudgeAsk: async () => judge, currentTurnContext: real });
          const got = await gate({ args: { sessionId: id, message: '留着', answerBasis: { briefRef: '', judgement: '没有人用它了' } }, ctx: HE[he]('inbox'), config, head, sessionId: id, permissionMode: mode, decided: asked, pending: asked, used: null });
          out[to][[`needs ${needs}`, `basis ${basis}`, `judge ${judge}`, mode, he]] = got === null;
        }
      }
    });
  } finally { Object.assign(s.StewardHooks, { answerNeedsPerson: kept.needs, basisDecides: kept.basis, mayJudgeAsk: kept.judge }); }
  const done = Object.keys(out.usual).filter(key => out.usual[key]); assert.deepEqual(done.filter(key => !out.free[key]), []); assert.ok(done.length > 10 && Object.values(out.free).some(one => !one), String(done.length));
});
