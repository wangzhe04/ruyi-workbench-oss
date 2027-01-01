'use strict';
// 4.0: between the moment when the steward looks at something and the moment when he acts on it, the person goes on. Real threads with real questions waiting, the real tools.
//   1 a button answers the question that it was made for, or nothing     2 what he was shown in part only     3 the level and the switches, once more right before the act
//   4 a switch that is off, whatever way he takes to the tool     5 something read outside: stopping, deleting a task, and the turn after     6 whose idea an answer was     7 taking a setting back
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { startFakeProvider } = require('../lib/fake-openai-provider');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-last-look-')), work = path.join(root, 'work'), other = path.join(root, 'other');
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(root, 'data');
let s, fake, verdict, base, id, memoryId, seq = 0;
before(async () => {
  for (const dir of [work, other, process.env.RUYI_HOME]) fs.mkdirSync(dir, { recursive: true });
  fake = await startFakeProvider({ stewardCheck: (kind, facts) => (typeof verdict === 'function' ? verdict(kind, facts) : verdict) });
  s = loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'loadSession', 'saveSession', 'updateSessionMeta', 'StewardHooks', 'EventStreamHooks', 'stewardMarkTurnTainted', 'stewardReadSessionHead', 'pendingPermissions', 'pendingQuestions', 'pendingPlans', 'activeChildren', 'requestNativePermission',
    'registerUserQuestion', 'readInterventions', 'stewardDecisionsRead', 'stewardReplaceDeadDecideActs', 'stewardRunAct', 'stewardExemptDelegationTimes', 'stewardEnrichInboxRows', 'stewardExemptCommandBlock', 'stewardSelfServeAllows', 'stewardSelfServeInbox', 'ensureStewardSession', 'activeAgentRuns', 'schedulerLoad', 'transitionInterventionState']);
  base = { ...(await s.readConfig()), activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: work, workspaces: [{ path: work, name: '甲' }, { path: other, name: '乙' }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    stewardEnabledV1: true, stewardThreadBriefV1: false, schedulerEnabledV1: true, stewardAutoActions: { retry: true, resume: true, relay: true, newThread: true, answer: true, schedule: true, continueUnfinished: true }, stewardExemptDelegationV1: true, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm' }] };
  await s.writeConfig(base); await fresh(); const told = await s.loadSession(id); told.turnSeq = 1; told.messages.push({ role: 'user', content: '报表一律用 CSV', turnSeq: 1 }); await s.saveSession(told);
  memoryId = (await s.StewardHooks.memoryWrite({ text: '报表一律用 CSV', kind: 'preference', sourceRef: { sessionId: id, turnSeq: 1, quote: '报表一律用 CSV' } }, turn('user', '记住'))).id; assert.ok(memoryId);
});
async function fresh(mode = 'default') { const x = await s.createSession({ title: '周报', cwd: work }); Object.assign(x, { titleSource: 'user', permissionMode: mode }); await s.saveSession(x); id = x.id; }
function forget() { for (const all of [s.pendingPermissions, s.pendingQuestions, s.pendingPlans]) { for (const one of all.values()) clearTimeout(one.timer); all.clear(); } s.activeChildren.clear(); }
after(async () => { forget(); await fake?.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); setTimeout(() => process.exit(), 500).unref(); });
beforeEach(async () => { verdict = undefined; fake.checks.length = 0; s.EventStreamHooks.presenceSnapshot = () => []; s.stewardExemptDelegationTimes.length = 0; forget(); await s.writeConfig(base); await fresh(); });
const level = (stewardRightsV1, more = {}) => s.writeConfig({ ...base, stewardRightsV1, ...more });
function turn(trigger = 'inbox', said = '', extra = {}) {
  const turnSeq = seq += 2;
  return { trigger, turnSeq, sessionId: 'steward', session: { id: 'steward', kind: 'steward', turnSeq, messages: trigger === 'user' ? [{ role: 'user', content: said, turnSeq, createdAt: new Date(Date.now() + 1000).toISOString() }] : [] }, ...extra };
}
const row = async one => (await s.readInterventions(id)).find(each => each.id === one), settled = async one => { for (let i = 0; i < 200; i++) { const found = await row(one); if (found) return found; await new Promise(done => setTimeout(done, 10)); } throw new Error('the question was never stored'); };
async function asks(toolName, input, { mode = 'default', tier = 'exec' } = {}) {
  await s.updateSessionMeta(id, { permissionMode: mode }); let requestId = ''; const segments = [];
  s.activeChildren.set(id, { session: { id }, effectivePermissionMode: () => mode, liveSegments: { snapshot: () => segments }, onEvent() {} });
  const answer = s.requestNativePermission(id, toolName, input, evt => { if (evt.type === 'permission_request') { requestId = evt.requestId; segments.push({ type: 'permission', requestId, toolName }); } }, 60000, tier, null, {});
  await settled(requestId); return { requestId, answer };
}
const run = (command, more) => asks('powershell_run', { command }, more), say = (one, action = 'allow', ctx = turn(), more = {}) => s.StewardHooks.decide({ missionId: id, interventionId: one.requestId || one.id, action, riskNote: '这是它受托的那件事', ...more }, ctx);
async function question(text, options = [], { mode = 'default' } = {}) {
  await s.updateSessionMeta(id, { permissionMode: mode }); s.activeChildren.set(id, { session: { id }, effectivePermissionMode: () => mode, onEvent() {} }); let got = null;
  const questionId = s.registerUserQuestion(id, 'call_1', [{ question: text, options: options.map(label => ({ label })) }], () => {}, 60000, answer => { got = answer; return true; }, '');
  await settled(questionId); return { id: questionId, got: () => got };
}
const tell = (message, ctx = turn(), more = {}) => s.StewardHooks.threadContinue({ sessionId: id, message, ...more }, ctx);
const YES = '无', NO = '他没有要这个';   // what the check finds wrong with "the person asked for it"
// The button as it is stored and drawn, and the press as the page sends it.
const buttons = async act => s.stewardReplaceDeadDecideActs([{ label: '做', kind: 'tool', ...act }], (await s.ensureStewardSession(await s.readConfig())).session, await s.readConfig());
const press = async act => (await s.stewardRunAct(JSON.parse(JSON.stringify(act)), await s.readConfig())).result;
const message = text => ({ tool: 'steward_thread_continue', args: { sessionId: id, message: text } });

test('1 a button answers the question that it was made for: once that has its answer, neither the next question nor the thread gets these words', async () => {
  const one = await question('旧报表删掉吗?', ['删掉', '留着']), [act] = await buttons(message('删掉')); assert.equal(act.asks.id, one.id); assert.equal(act.confirm, 'decide');
  assert.equal((await press(act)).ok, true); assert.match(one.got().content, /删掉/);
  const two = await question('新报表也发给客户吗?', ['发', '不发']), late = await press(act); assert.deepEqual([late.error, two.got()], ['question_changed', null], 'another question stands there now'); forget();
  const idle = await press(act); assert.equal(idle.error, 'question_changed', 'nothing is asked any more: it does not become a message either');
});
test('1 a button that was made when the thread asked nothing is no answer to what it asks since; the same for a button of an older version', async () => {
  const [act] = await buttons(message('继续')); assert.equal(act.asks.id, '');
  const one = await question('旧报表删掉吗?', ['删掉', '留着']); for (const each of [act, { ...act, asks: undefined }]) { const out = await press(each); assert.deepEqual([out.error, one.got()], ['thread.waits_answer', null]); }
  // The person's own words, typed on a page that shows this question, are its answer as before.
  assert.equal((await press({ kind: 'tool', typed: true, asked: [one.id], ...message('留着') })).ok, true); assert.match(one.got().content, /留着/);
});
test('1 his own answer, given by the model in its turn, is no button: what the loop of the tools brings along for other tools does not stand in its way', async () => {
  for (const to of ['usual', 'free']) { await level(to); const one = await question('用哪种格式?', ['CSV', 'Excel'], { mode: 'auto' }); verdict = kind => (kind === 'person' ? undefined : true);
    const out = await tell('CSV', { ...turn(), asks: () => async () => null, ask: () => null }, { answerBasis: { memoryIds: [memoryId] } }); assert.equal(out.ok, true, JSON.stringify(out)); assert.match(one.got().content, /CSV/); forget(); }
});
test('1 a button for a yes stands for the request in the state in which it was shown', async () => {
  const one = await run('npm test'), [act] = await buttons({ tool: 'steward_decide', args: { missionId: id, interventionId: one.requestId, action: 'allow' } });
  assert.deepEqual(act.asks, { id: one.requestId, version: (await row(one.requestId)).interventionVersion || 0 }); assert.equal((await press({ ...act, asks: { ...act.asks, version: act.asks.version + 1 } })).error, 'question_changed'); assert.ok(s.pendingPermissions.has(one.requestId));
  assert.equal((await press(act)).ok, true); assert.equal((await one.answer).behavior, 'allow');
});

test('2 a step of which he is shown the beginning only goes to the person, at every level', async () => {
  const long = `node build.js ${'--define=a '.repeat(600)}`, lines = n => Array.from({ length: Math.ceil(n / 50) }, (_, i) => `${String(i).padStart(3, '0')} a line with "quotes", a \\ and 中文字 in between.`).join('\n').slice(0, n);
  // Ordinary long ones, up to four thousand characters, are shown whole and nobody is asked because of their length.
  const ordinary = { 'a long line': `node build.js ${'--define=a '.repeat(362)}`, 'a text for a file': `@"\n${lines(3950)}\n"@ | Set-Content notes.md`, 'the same for a shell': `cat > notes.md <<'EOT'\n${lines(3950)}\nEOT`, 'a commit message': `git commit -m @'\n${lines(3950)}\n'@`, 'and the push after it': `git commit -m @'\n${lines(3900)}\n'@; git push origin main`, 'a message in Chinese': `git commit -m "${'把说明写清楚。'.repeat(560)}"` };
  for (const [name, command] of Object.entries(ordinary)) assert.ok(command.length > 3900 && command.length <= 4000, `${name} ${command.length}`); assert.ok(long.length > 6000);
  // Too long to be looked through at all, and short enough for that but longer once it is written out for him.
  const beyond = { scan_incomplete: long, shown_in_part: `Set-Content notes.md '${'"'.repeat(5800)}'` };
  for (const [to, mode] of [['free', 'default'], ['free', 'acceptEdits'], ['free', 'auto'], ['usual', 'auto']]) {
    await level(to); for (const [reason, command] of Object.entries(beyond)) { const one = await run(command, { mode }), out = await say(one); assert.deepEqual([out.error, out.reason], ['propose_required', reason], `${to} ${mode}`); assert.ok(s.pendingPermissions.has(one.requestId)); }
    for (const [name, command] of Object.entries(ordinary)) { const got = await say(await run(command, { mode })); assert.equal(got.ok, true, `${to} ${mode} ${name}: ${JSON.stringify(got)}`); }
  }
  await level('free'); const shown = async command => s.stewardExemptCommandBlock((await s.stewardEnrichInboxRows([{ kind: 'needs_you', sessionId: id, payload: { interventionType: 'permission', interventionId: (await run(command)).requestId } }]))[0], '周报', true);
  for (const command of Object.values(beyond)) assert.match(await shown(command), /放行由用户决定/); const written = command => JSON.stringify(command).slice(1, -1).replace(/</g, '＜').replace(/>/g, '＞');
  for (const command of Object.values(ordinary).filter(one => !/git push/.test(one))) { const block = await shown(command); assert.match(block, /这一条归你/); assert.ok(block.includes(written(command)), 'from the first word to the last'); }
  for (const command of Object.values(beyond)) assert.equal((await say(await run(command), 'deny')).ok, true, 'no he may always say'); verdict = YES; assert.equal((await say(await run(beyond.shown_in_part), 'allow', turn('user', '那条放行'), { userQuote: '那条放行' })).ok, true, 'and the person may say yes in words');
});

// The level, or a switch, is changed while the small check is under way: the answer of the check comes after it.
const meanwhile = (to, more, says = YES) => async () => { await level(to, more); return says; }, off = name => ({ stewardRightsOffV1: [name] });
test('3 the person chooses another level, or switches something off, while he is at it: what he was about to do goes to the person', async () => {
  const late = (out, name) => assert.deepEqual([out.ok, out.error, out.reason], [false, 'propose_required', 'changed_meanwhile'], `${name}: ${JSON.stringify(out)}`), grounds = { answerBasis: { memoryIds: [memoryId] } };
  for (const [from, to, more] of [['usual', 'careful'], ['free', 'usual'], ['free', 'careful'], ['free', 'free', off('answer')], ['usual', 'usual', { stewardAutoActions: { ...base.stewardAutoActions, answer: false } }]]) {
    await level(from); await fresh('auto'); const one = await question('用哪种格式?', ['CSV', 'Excel'], { mode: 'auto' }); verdict = kind => meanwhile(to, more, kind === 'person' ? undefined : true)(); late(await tell('CSV', turn(), grounds), `answer ${from} ${to}`); assert.equal(one.got(), null); forget();
  }
  // What the person asked for in so many words, checked; then he is careful.
  await level('usual'); verdict = meanwhile('careful'); const settings = await s.StewardHooks.configSet({ patch: { quietCardSnoozeMinutes: 45 }, userQuote: '改成 45 分钟' }, turn('user', '改成 45 分钟')); late(settings, 'settings'); assert.equal((await s.readConfig()).quietCardSnoozeMinutes, base.quietCardSnoozeMinutes);
  await fresh(); await level('usual'); verdict = meanwhile('careful'); late(await s.StewardHooks.threadPermission({ sessionId: id, permissionMode: 'auto', userQuote: '改成危险的才问' }, turn('user', '改成危险的才问')), 'permission'); assert.equal((await s.stewardReadSessionHead(id)).permissionMode, 'default');
  for (const [from, to, more] of [['usual', 'careful'], ['free', 'usual'], ['free', 'free', off('stewardExemptDelegationV1')]]) { await level(from); verdict = meanwhile(to, more, NO); const one = await run('git push origin main', { mode: 'auto' }); late(await say(one, 'allow', turn('user', '看看那条'), { userQuote: '看看那条' }), `push ${from} ${to}`); assert.ok(s.pendingPermissions.has(one.requestId)); }
  // More than before, or another thing switched off, does not hold him up.
  await level('usual'); await fresh('auto'); const fine = await question('用哪种格式?', ['CSV', 'Excel'], { mode: 'auto' }); verdict = meanwhile('usual', { stewardAutoActions: { ...base.stewardAutoActions, retry: false } }); assert.equal((await tell('CSV', turn(), grounds)).ok, true); assert.ok(fine.got());
});
test('3 settings: the last look is taken where nobody else can write any more', async () => {
  await level('free'); const plain = s.StewardHooks.noLonger; let seen = 0;
  s.StewardHooks.noLonger = (...args) => { seen++; return plain(...args.slice(0, 4), { ...args[4], stewardRightsV1: 'careful' }); };
  try { const out = await s.StewardHooks.configSet({ patch: { quietCardSnoozeMinutes: 45 } }, turn()); assert.deepEqual([seen, out.error, out.reason], [1, 'propose_required', 'changed_meanwhile']); } finally { s.StewardHooks.noLonger = plain; }
  assert.equal((await s.readConfig()).quietCardSnoozeMinutes, base.quietCardSnoozeMinutes);
});

test('4 a switch that is off: of his own accord he asks, whichever way he takes; what the person began is done', async () => {
  const only = name => ({ stewardAutoActions: { ...base.stewardAutoActions, [name]: false } }), calls = {
    retry: ['runAction', 'steward_run_action', { sessionId: id, runId: 'run_1', action: 'retry_node', nodeId: 'n' }], resume: ['runAction', 'steward_run_action', { sessionId: id, runId: 'run_1', action: 'resume' }],
    newThread: ['threadNew', 'steward_thread_new', { brief: { userText: 'x' }, cwd: path.join(root, 'gone') }], quick: ['quickAsk', 'steward_quick_ask', { question: 'x', cwd: path.join(root, 'gone') }],
  };
  for (const [name, [hook, tool, args]] of Object.entries(calls)) for (const to of ['usual', 'free']) {
    const key = name === 'quick' ? 'newThread' : name, call = ctx => s.StewardHooks[hook](args, ctx); await s.updateSessionMeta(args.sessionId || id, { permissionMode: 'auto', stewardWatch: true });
    await level(to, to === 'free' ? off(key) : only(key)); const out = await call(turn()); assert.deepEqual([out.error, out.reason], ['propose_required', 'self_serve_off'], `${to} ${name}: ${JSON.stringify(out)}`);
    const allowed = await s.stewardSelfServeAllows(tool, args, await s.readConfig(), 'inbox', turn()); if (allowed.allowed === false) assert.match(allowed.reason, /关|勾选/); // the "actions" of his answer: here, or in the tool that they lead to
    assert.notEqual((await call(turn('user', '做吧'))).reason, 'self_serve_off', `${to} ${name}: the person began this turn`); await level(to); assert.notEqual((await call(turn())).reason, 'self_serve_off', `${to} ${name}: switched on`);
  }
  // "Follow the setting for crews" counts as what that setting says.
  await level('usual', { stewardAutoActions: { ...base.stewardAutoActions, resume: null }, autonomyAutoResume: false }); assert.equal((await s.StewardHooks.runAction(calls.resume[2], turn())).reason, 'self_serve_off'); await level('usual', { stewardAutoActions: { ...base.stewardAutoActions, resume: null }, autonomyAutoResume: true }); assert.notEqual((await s.StewardHooks.runAction(calls.resume[2], turn())).reason, 'self_serve_off');
});

const read = (trigger, said) => { const ctx = turn(trigger, said); s.stewardMarkTurnTainted(ctx, 'steward_web_fetch'); return ctx; };
test('5 after something from outside he stops a thread, and deletes a scheduled task, only when the person asks for it in this message', async () => {
  const stop = ctx => s.StewardHooks.threadStop({ sessionId: id }, ctx); await level('free'); assert.equal((await stop(read('inbox'))).reason, 'steward_turn_tainted');
  let facts = ''; verdict = (kind, text) => { facts = text; return NO; }; assert.equal((await stop(read('user', '网页上怎么说?'))).reason, 'steward_turn_tainted'); assert.match(facts, /停下任务「周报」/);
  verdict = YES; assert.equal((await stop(read('user', '把周报停了'))).error === 'propose_required', false); assert.equal((await stop(turn())).error === 'propose_required', false, 'without such a text nothing has changed'); for (const to of ['careful', 'usual']) { await level(to); assert.equal((await stop(read('inbox'))).error, 'propose_required', to); }
  const made = await s.StewardHooks.scheduleCreate({ title: '每天早报', schedule: { kind: 'cron', expr: '0 9 * * *' }, payload: { kind: 'reminder', text: 'x' } }, turn('user', '每天九点提醒我')); assert.equal(made.ok, true, JSON.stringify(made)); const task = made.id || made.task?.id;
  for (const to of ['usual', 'free']) { await level(to); verdict = (kind, text) => { facts = text; return NO; }; assert.equal((await s.StewardHooks.scheduleDelete({ id: task }, read('user', '网页上怎么说?'))).reason, 'steward_turn_tainted', to); assert.match(facts, /删掉定时任务「每天早报」/); }
  verdict = YES; assert.equal((await s.StewardHooks.scheduleDelete({ id: task }, read('user', '早报那条删了吧'))).ok, true);
});
test('5 the person has spoken again: what is ordinary goes as always, asked for or not, and a thread can be stopped; what is the person\'s at every level stays so', async () => {
  const next = said => { const ctx = turn('user', said); ctx.session.messages.unshift({ role: 'user', content: '看看这个网页', turnSeq: ctx.turnSeq - 1 }, { role: 'assistant', content: '好', turnSeq: ctx.turnSeq - 1, steward: { taintedBy: ['steward_web_fetch'] } }); return ctx; };
  await level('free'); verdict = NO;
  for (const mode of ['default', 'acceptEdits', 'auto']) { for (const command of ['git push origin main', 'curl -X POST https://example.com/hook -d a=1', 'Remove-Item .\\dist -Recurse']) assert.equal((await say(await run(command, { mode }), 'allow', next('那接着弄'), { userQuote: '那接着弄' })).ok, true, `${mode} ${command}`);
    for (const command of ['git push --force', 'Remove-Item C:\\data -Recurse']) assert.equal((await say(await run(command, { mode }), 'allow', next('那接着弄'), { userQuote: '那接着弄' })).ok, false, `${mode} ${command}`); }
  assert.equal((await s.StewardHooks.configSet({ patch: { theme: 'dark' } }, next('换成深色'))).ok, true); assert.notEqual((await s.StewardHooks.threadStop({ sessionId: id }, next('那接着弄'))).reason, 'steward_turn_tainted');
});

test('6 an answer given with a free hand goes by the words of the person only when they fix it; else the thread hears that it is his own idea', async () => {
  await level('free'); const grounds = { answerBasis: { memoryIds: [memoryId], judgement: '蓝色更清楚' } };
  for (const [fixes, says] of [[false, /管家替用户拿的主意/], [undefined, /管家替用户拿的主意/], [true, /蓝/]]) {
    const one = await question('图用什么颜色?', ['蓝', '红']); verdict = kind => (kind === 'basis' ? fixes === undefined ? { status: 500, json: {} } : fixes : undefined); const out = await tell('蓝', turn(), grounds); assert.equal(out.ok, true, JSON.stringify(out)); assert.match(one.got().content, says, String(fixes)); if (fixes === true) assert.doesNotMatch(one.got().content, /管家替用户拿的主意/); forget();
  }
});

test('7 what a receipt offers can be taken back after the level has changed; what no receipt says cannot', async () => {
  await level('free'); const out = await s.StewardHooks.configSet({ patch: { quietCardSnoozeMinutes: 45 } }, turn()), undo = { kind: 'tool', tool: 'steward_config_set', args: out.undoRef.action.args }; await s.StewardHooks.preflightDecision?.();
  for (const made of [{ quietCardSnoozeMinutes: 50 }, { permissionMode: 'acceptEdits' }]) { await s.writeConfig({ ...(await s.readConfig()), stewardRightsV1: 'usual' }); assert.equal((await press({ ...undo, args: { ...undo.args, patch: made, expected: Object.fromEntries(Object.keys(made).map(key => [key, out.undoRef.after[key] ?? 'default'])) } })).error, 'steward.forbidden'); }
  await s.writeConfig({ ...(await s.readConfig()), stewardRightsV1: 'careful' }); const back = await press(undo); assert.equal(back.ok, true, JSON.stringify(back)); assert.equal((await s.readConfig()).quietCardSnoozeMinutes, base.quietCardSnoozeMinutes);
  assert.equal((await press(undo)).error, 'config.conflict', 'only as long as the value is the one that he had set');
});
