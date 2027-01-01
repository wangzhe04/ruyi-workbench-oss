'use strict';
// 4.0: the gates of the steward's tools at each level (06i stewardRight; 13g stewardRightStops; 13k, 13l, 13p, 13t). Real threads, real settings, the real shell of every tool.
//   usual    goes by the rules that were there before: none of the answers names a level
//   careful  what the person says is done; everything on his own asks, and so does everything that the table says asks, also when it was said
//   free     no tool is stopped for its line of the table; what each of them still asks about is in steward-free-hand
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { startFakeProvider } = require('../lib/fake-openai-provider');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rights-gates-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
let s, fake, base, weekly, seq = 0; const other = path.join(root, 'other'), GONE = 'sess_0000000000000000';

before(async () => {
  fs.mkdirSync(other, { recursive: true }); fake = await startFakeProvider({ stewardCheck: () => undefined });   // the check of his words says yes
  s = loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'updateSessionMeta', 'StewardHooks', 'EventStreamHooks', 'stewardMarkTurnTainted', 'stewardReadSessionHead', 'pendingPermissions', 'STEWARD_ACTION_HOOKS',
    'STEWARD_TOOL_ACTS', 'STEWARD_DECISION_TOOLS', 'stewardExecuteActions', 'stewardDowngradeActions', 'stewardSelfServeGate', 'stewardContinueUnfinishedGate', 'stewardSelfServePlan', 'stewardWatchedThread', 'schedulerChooseDispatch', 'stewardRunnerRuntime']);
  base = { ...(await s.readConfig()), activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: root, workspaces: [{ path: root, name: '甲' }, { path: other, name: '乙' }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false,
    desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, stewardThreadBriefV1: false, schedulerEnabledV1: true, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm' }] };
  const x = await s.createSession({ title: '周报', cwd: root }); Object.assign(x, { titleSource: 'user', permissionMode: 'default' }); await s.saveSession(x); weekly = x.id;
});
after(async () => { await fake?.close(); fs.rmSync(root, { recursive: true, force: true }); });
beforeEach(async () => { fake.checks.length = 0; s.EventStreamHooks.presenceSnapshot = () => []; s.pendingPermissions.clear(); await s.writeConfig(base); await s.updateSessionMeta(weekly, { title: '周报', cwd: root, permissionMode: 'auto', desktopTools: null, stewardWatch: true }); });
const level = (stewardRightsV1, more = {}) => s.writeConfig({ ...base, stewardRightsV1, ...more });
function turn(trigger, said = '', extra = {}) {
  const turnSeq = seq += 2, session = { id: 'steward', kind: 'steward', turnSeq, messages: trigger === 'user' ? [{ role: 'user', content: said, turnSeq, createdAt: new Date().toISOString() }] : [] };
  return { ...(trigger ? { trigger } : {}), turnSeq, session, sessionId: 'steward', ...extra };
}
const HOOKS = { steward_schedule_delete: 'scheduleDelete' }, call = (tool, args, ctx) => s.StewardHooks[s.STEWARD_ACTION_HOOKS[tool] || HOOKS[tool]](args, ctx);
// Every tool that stands on a line of the table, with arguments that lead nowhere: past the gate the tool itself says what is wrong with them.
const NOWHERE = {
  steward_thread_new: { brief: { userText: 'x' }, cwd: path.join(root, 'gone') }, steward_quick_ask: { question: 'x', cwd: path.join(root, 'gone') }, steward_thread_continue: { sessionId: GONE, message: 'x' }, steward_thread_note: { sessionId: GONE, text: 'x' }, steward_thread_rename: { sessionId: GONE, title: 'x' },
  steward_thread_prioritize: { sessionId: GONE }, steward_thread_stop: { sessionId: GONE }, steward_run_action: { sessionId: GONE, runId: 'run_1', action: 'retry_node', nodeId: 'n' }, steward_skill_toggle: { sessionId: GONE, skills: [] },
  steward_thread_permission: { sessionId: GONE, permissionMode: 'plan' }, steward_schedule_create: { title: 'x', schedule: { kind: 'cron', expr: 'x' }, payload: { kind: 'reminder' } }, steward_schedule_pause: { id: 'sch_x' }, steward_schedule_resume: { id: 'sch_x' }, steward_schedule_run_now: { id: 'sch_x' }, steward_schedule_delete: { id: 'sch_x' },
  steward_thread_workspace: { sessionId: GONE, cwd: other }, steward_config_set: { patch: { newLook: true } }, steward_decide: { missionId: GONE, interventionId: 'perm_x', action: 'allow' }, steward_thread_memory_set: { sessionId: GONE, give: [{ id: 'x' }] },
};
const ASKS_ALSO_WHEN_SAID = ['steward_thread_workspace', 'steward_config_set', 'steward_decide', 'steward_thread_memory_set'];

test('every tool that changes something stands on the table, or is one of the few that go by rules of their own', () => {
  assert.deepEqual(Object.keys(s.STEWARD_TOOL_ACTS).sort(), Object.keys(NOWHERE).sort());
  assert.deepEqual([...s.STEWARD_DECISION_TOOLS].filter(tool => !(tool in NOWHERE)).sort(), ['steward_agreement', 'steward_memory_veto', 'steward_memory_write', 'steward_notify', 'steward_playbook_draft']);
});

test('usual and free: no tool is stopped by its line of the table, on his own or when asked', async () => {
  for (const [to, trigger] of [['usual', 'inbox'], ['usual', 'user'], ['free', 'inbox'], ['free', 'user']]) {
    await level(to);
    for (const [tool, args] of Object.entries(NOWHERE)) { const out = await call(tool, args, turn(trigger)); assert.equal(out.ok, false, tool); assert.equal(out.right, undefined, `${to} ${trigger} ${tool}: ${JSON.stringify(out)}`); }
  }
});

test('careful: on his own he asks before every one of them, with a button; asked by the person he does what the table says', async () => {
  await level('careful');
  for (const trigger of ['inbox', '']) for (const [tool, args] of Object.entries(NOWHERE)) {
    const out = await call(tool, args, turn(trigger)); assert.deepEqual([out.error, out.reason, Boolean(out.right), Boolean(out.button)], ['propose_required', 'confirm_required', true, true], `${trigger} ${tool}: ${JSON.stringify(out)}`);
  }
  for (const [tool, args] of Object.entries(NOWHERE)) {
    const out = await call(tool, args, turn('user', '照做')); assert.equal(Boolean(out.right), ASKS_ALSO_WHEN_SAID.includes(tool), `${tool}: ${JSON.stringify(out)}`);
    const pressed = await call(tool, args, turn('user', '', { userPressed: true })); assert.equal(pressed.right, undefined, `${tool}, pressed: ${JSON.stringify(pressed)}`);
  }
  // Not being allowed to say yes is no reason to say no: in the same turn he cannot turn to refusing what the person was to decide.
  { const ctx = turn('user', '看着办'), of = action => ({ missionId: GONE, interventionId: 'perm_y', action }); assert.equal((await call('steward_decide', of('allow'), ctx)).right, 'allow'); assert.equal((await call('steward_decide', of('deny'), ctx)).reason, 'allow_refused'); }
  // A no and an answer passed on are words of the person; made up by the steward they are not.
  for (const action of ['deny', 'reject', 'answer']) { const args = { missionId: GONE, interventionId: 'perm_' + action, action }; assert.equal((await call('steward_decide', args, turn('user', '不行'))).right, undefined, action); assert.ok((await call('steward_decide', args, turn('inbox'))).right, action); }
});

test('careful, after a page from outside: also what the person asked for is asked about, except what only makes less happen', async () => {
  await level('careful'); const less = ['steward_thread_stop', 'steward_schedule_pause', 'steward_thread_prioritize'];
  for (const [tool, args] of Object.entries(NOWHERE)) {
    const ctx = turn('user', '看看这个网页再照做'); s.stewardMarkTurnTainted(ctx, 'steward_web_fetch'); const out = await call(tool, args, ctx);
    assert.equal(out.error === 'propose_required', !less.includes(tool), `${tool}: ${JSON.stringify(out)}`);
  }
  for (const [tool, args] of [['steward_run_action', { ...NOWHERE.steward_run_action, action: 'stop' }], ['steward_decide', { ...NOWHERE.steward_decide, action: 'deny' }]]) {
    const ctx = turn('user', '停'); s.stewardMarkTurnTainted(ctx, 'steward_web_fetch'); assert.notEqual((await call(tool, args, ctx)).error, 'propose_required', tool);
  }
});

test('real threads and settings: at careful nothing changes until the person presses; at usual his words are enough', async () => {
  const head = () => s.stewardReadSessionHead(weekly), said = text => turn('user', text);
  const folder = ctx => call('steward_thread_workspace', { sessionId: weekly, cwd: other }, ctx), style = ctx => call('steward_config_set', { patch: { outputStyle: 'concise' } }, ctx);
  const widen = ctx => call('steward_thread_permission', { sessionId: weekly, permissionMode: 'auto', userQuote: '周报改成智能自动' }, ctx), name = ctx => call('steward_thread_rename', { sessionId: weekly, title: '新名字' }, ctx);
  await level('careful'); await s.updateSessionMeta(weekly, { permissionMode: 'default' });
  for (const [run, words] of [[folder, '周报换到乙'], [style, '回答简短些'], [widen, '周报改成智能自动']]) { const out = await run(said(words)); assert.deepEqual([out.error, out.reason], ['propose_required', 'confirm_required'], words); }
  assert.equal(fake.checks.length, 0, 'his words are not even checked: they would not be enough'); assert.equal((await name(turn('inbox'))).error, 'propose_required');
  const same = await head(); assert.deepEqual([same.cwd, same.permissionMode, same.title, (await s.readConfig()).outputStyle], [root, 'default', '周报', base.outputStyle]);
  assert.equal((await name(said('周报改名叫新名字'))).ok, true); assert.equal((await head()).title, '新名字');
  const pressed = () => turn('user', '', { userPressed: true }); for (const run of [folder, style, widen]) assert.equal((await run(pressed())).ok, true);
  const now = await head(); assert.deepEqual([now.cwd, now.permissionMode, (await s.readConfig()).outputStyle], [other, 'auto', 'concise']);
  // The same words at usual.
  await level('usual'); await s.updateSessionMeta(weekly, { permissionMode: 'default', cwd: root });
  for (const [run, words] of [[folder, '周报换到乙'], [style, '回答简短些'], [widen, '周报改成智能自动']]) assert.equal((await run(said(words))).ok, true, words);
  assert.equal((await folder(turn('inbox'))).error, 'not_changed', 'an automatic thread is moved on his own, as before');
});

test('what he does by himself when the person is away: a button at careful, as before at usual', async () => {
  const at = new Date().toISOString(), failed = s.stewardSelfServePlan({ kind: 'failed', sessionId: weekly, at, payload: { errorClass: 'network' } }), done = s.stewardSelfServePlan({ kind: 'done', sessionId: weekly, at, payload: { source: 'session_turn' } });
  const x = await s.stewardReadSessionHead(weekly); assert.equal(s.stewardWatchedThread(x, weekly, weekly), true);
  for (const [to, may] of [['careful', false], ['usual', true], ['free', true]]) {
    await level(to); s.stewardRunnerRuntime.selfServe.clear(); const gate = await s.stewardSelfServeGate(failed, await s.readConfig());
    assert.equal(gate.allowed, may, `${to}: ${JSON.stringify(gate)}`); if (!may) assert.deepEqual([gate.silent, gate.why], [undefined, 'confirm_required']);
  }
  assert.equal(done.intent, 'continue');
  // The model's own list of steps in a round without the person: nothing is done, and each step stands under the answer as a button that says what is asked.
  await level('careful'); const config = await s.readConfig(), session = turn('inbox').session, wants = [{ tool: 'steward_thread_rename', args: { sessionId: weekly, title: '乱改' } }, { tool: 'steward_thread_continue', args: { sessionId: weekly, message: '继续' } }];
  const rows = await s.stewardExecuteActions(wants, session, config, 'inbox'); assert.deepEqual(rows.map(row => row.result.error), ['propose_required', 'propose_required']); assert.equal((await s.stewardReadSessionHead(weekly)).title, '周报');
  const acts = s.stewardDowngradeActions(rows, [], [], config); assert.deepEqual(acts.map(act => [act.kind, act.tool, act.need]), [['tool', 'steward_thread_rename', 'confirm_required'], ['tool', 'steward_thread_continue', 'confirm_required']]);
  // The same for a tool that he calls directly and leaves out of his answer.
  const direct = { tool: 'steward_thread_rename', args: { sessionId: weekly, title: '乱改' }, result: await call('steward_thread_rename', { sessionId: weekly, title: '乱改' }, turn('inbox')) };
  assert.deepEqual(s.stewardDowngradeActions([], [], [direct], config).map(act => act.tool), ['steward_thread_rename']);
  // A task whose time has come runs as the person has set it; where it runs is not chosen by the steward.
  assert.equal(await s.schedulerChooseDispatch({ task: { id: 'sch_1', schedule: {}, payload: {} }, live: { state: {} }, config, occurrenceKey: 'k' }), null);
});
