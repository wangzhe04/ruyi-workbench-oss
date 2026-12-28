'use strict';
// Plan 170-7 and 170-9: who counts as being here, and what the person is told when they come back. Everything is put together by the program;
// the played model of this file refuses every request, so a report that asked one would fail.
require('../lib/self-isolate-home.js');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-unit-away-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const steward = name => path.join(root, 'steward', name), usage = path.join(root, 'usage');
for (const dir of [path.join(root, 'steward'), usage, path.join(root, 'scheduler')]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'default',
  includeWorkbenchMcp: false, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false }, locale: 'zh-CN', stewardEnabledV1: true, schedulerEnabledV1: true,
  stewardProviderId: 'fake', stewardModel: 'm', stewardThreadBriefV1: false,
  providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'm' }] }] }));
const { loadServerInternals } = require('../lib/server-internals');
const names = ['activeChildren', 'createSession', 'saveSession', 'loadSession', 'stewardVisit', 'runStewardTurn', 'stewardSeen', 'stewardPersonHere', 'stewardOpenSeen', 'stewardSaveSeen', 'stewardStandsStill', 'stewardWorksAgain', 'stewardBeat',
  'stewardRuntime', 'stewardRunnerRuntime', 'stewardSpent', 'stewardEarlierTalk', 'stewardAppendDecision', 'stewardDecisionsRead', 'stewardAwayThreads', 'stewardAwayStill', 'stewardAwayDid', 'StewardHooks', 'SchedulerHooks', 'readConfig', 'appendUsageLedger', 'nowIso',
  'stewardRunAct', 'stewardPersonActs', 'stewardRunnerState', 'pendingQuestions', 'pendingPermissions', 'registerIntervention', 'readInterventions', 'stewardPendingList', 'stewardDecideWithin'];
let srv = loadServerInternals(names);
const HOUR = 3600000, MIN = 60000, iso = ms => new Date(ms).toISOString();
const write = (file, rows) => fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''));
const seenFile = () => JSON.parse(fs.readFileSync(steward('visit-v1.json'), 'utf8'));
let seq = 0;
const inboxRow = (kind, sessionId, turn, at, more = {}) => ({ inboxSeq: ++seq, kind, sessionId, missionId: sessionId, runId: '', seq: turn, at: iso(at), payload: { source: 'session_turn', turnSeq: turn, summary: 'x', ...more }, count: 1 });
const cursor = start => fs.writeFileSync(steward('cursor-v1.json'), JSON.stringify({ schema: 1, inboxSeq: seq, ...(start ? { start } : {}), updatedAt: iso(Date.now()), sources: {} }));
async function thread(title, more = {}) {
  const session = await srv.createSession({ title, cwd: root });
  Object.assign(session, { title, titleSource: 'user', launchedBy: 'steward', turnSeq: 3, summary: title + '写到了第三节。', messages: [{ role: 'user', content: title, createdAt: iso(Date.now()) }] }, more);
  await srv.saveSession(session);
  return session;
}
// A program that starts anew on the same data.
function restart() { clearInterval(srv.stewardSeen.timer); srv = loadServerInternals(names); }

test.after(() => { clearInterval(srv.stewardSeen.timer); fs.rmSync(root, { recursive: true, force: true }); });

let A, B, C, left;
test('a night: thread by thread with its name, the rounds, what stood still, what did not run, what it cost', async () => {
  const now = Date.now();
  left = now - 30 * HOUR;                                   // longer than a day: nothing may be missing
  A = await thread('合同清单'); B = await thread('月度分析'); C = await thread('一整夜还在同一轮');
  const gone = 'sess_deleted0001';
  const rows = [inboxRow('done', A.id, 1, left - HOUR)];    // seen before the person left
  for (let turn = 2; turn <= 13; turn++) rows.push(inboxRow(turn === 5 ? 'failed' : 'done', A.id, turn, left + turn * HOUR));
  rows.push(inboxRow('done', B.id, 4, left + HOUR), inboxRow('done', B.id, 6, left + 2 * HOUR));   // round 5 ended within the same look: still three rounds
  rows.push(inboxRow('done', gone, 1, left + HOUR));
  write(steward('inbox-v1.ndjson'), rows);
  cursor('start_before');
  fs.writeFileSync(steward('visit-v1.json'), JSON.stringify({ schema: 1, seenAt: iso(left), startedAt: iso(left - HOUR), inboxSeq: 1, away: null, alive: iso(now - 2 * MIN), still: [] }));
  const did = (tool, at, sessionId = '', args = {}, mayAct = 'auto') => ({ seq: 1, at: iso(at), tool, args, targetSessionId: sessionId, permissionMode: '', mayAct, undoRef: null, basis: {}, pressed: false });
  write(steward('decisions-v1.ndjson'), [did('steward_thread_continue', left - HOUR, A.id), did('steward_thread_continue', left + HOUR, A.id), did('steward_thread_continue', left + 2 * HOUR, A.id),
    did('steward_thread_continue', left + 3 * HOUR, B.id), { ...did('steward_thread_continue', left + 3 * HOUR, C.id), pressed: true }, { ...did('steward_schedule_pause', left + 3 * HOUR, '', {}, 'user'), pressed: true }, did('user_stop', left + 3 * HOUR, B.id, {}, 'user'), did('steward_schedule_run_now', left + 4 * HOUR, '', {}, 'user'),
    did('steward_cost_stopped', left + 5 * HOUR, '', { spent: '5.1 CNY', limit: 5, waiting: 2 }, 'propose'), did('steward_cost_over', left + 8 * HOUR, '', { since: iso(left + 5 * HOUR) }, 'propose')]);
  write(path.join(root, 'scheduler', 'fires-v1.ndjson'), [['skipped', 'grace_expired'], ['skipped', 'grace_expired'], ['failed', 'x'], ['skipped', 'global_daily_cap'], ['skipped', 'not_started'], ['succeeded', '']]
    .map(([outcome, error], i) => ({ seq: i + 1, at: iso(left + (i + 1) * HOUR), taskId: 'sch_1', title: '半小时巡检', occurrenceKey: 'k' + i, phase: 'reconciled', outcome, error })));
  const visit = await srv.stewardVisit({});
  assert.equal(visit.newVisit, true); assert.deepEqual(visit.away.unread, []);
  const of = id => visit.away.threads.find(row => row.sessionId === id);
  assert.deepEqual([visit.away.from, of(A.id).title, of(A.id).rounds, of(A.id).failed, of(B.id).rounds], [iso(left), '合同清单', 12, 1, 3], JSON.stringify(visit.away.threads));
  assert.equal(visit.away.threads.filter(row => row.sessionId === A.id).length, 1, 'twelve rounds of one thread are one line');
  assert.match(of(A.id).said, /第三节/);
  assert.ok(!of(gone), 'a thread that is gone has no line');
  assert.deepEqual(visit.away.did.map(row => [row.tool, row.count, row.threads.map(t => [t.title, t.count])]), [
    ['steward_thread_continue', 3, [['合同清单', 2], ['月度分析', 1]]], ['steward_schedule_run_now', 1, []]], 'what the person pressed, typed to a thread or stopped is theirs, what was before they left is old');
  assert.equal(visit.away.didUnsigned, undefined);
  assert.equal(visit.away.nods, 0);
  assert.deepEqual(visit.away.still, [{ why: 'cost', from: iso(left + 5 * HOUR), to: iso(left + 8 * HOUR), more: '5', spent: '5.1 CNY' }]);
  assert.deepEqual(visit.away.tasks, [{ taskId: 'sch_1', title: '半小时巡检', counts: { missed: 2, failed: 1, full: 1 } }]);
});

test('the same report comes again after a reload, until the person has been away once more', async () => {
  const again = await srv.stewardVisit({});
  assert.equal(again.newVisit, false);
  assert.equal(again.away.from, iso(left)); assert.equal(again.away.threads.find(row => row.sessionId === A.id).rounds, 12);
  assert.deepEqual(await srv.stewardVisit({ seen: true, startedAt: again.visit.startedAt }), { ok: true, newVisit: false }, 'somebody who stays costs nothing');
});

test('a thread that was at one round all night has a line; one that began after the return has none', async () => {
  srv.stewardSeen.away = { ...srv.stewardSeen.away, to: iso(Date.now() + MIN) };
  const now = await thread('刚开的'); now.createdAt = iso(Date.now() + HOUR); await srv.saveSession(now);
  srv.activeChildren.set(C.id, { sessionId: C.id, stop() {} });
  const { away } = await srv.stewardVisit({});
  srv.activeChildren.delete(C.id);
  const line = away.threads.find(row => row.sessionId === C.id);
  assert.deepEqual(line && [line.state, line.rounds, line.failed], ['running', 0, 0], JSON.stringify(away.threads));
  assert.ok(!away.threads.some(row => row.sessionId === now.id));
});

test('what the steward spent: every request of its own talk, today and since the person left; without a price it says so', async () => {
  const month = iso(Date.now()).slice(0, 7), today = new Date(); today.setHours(0, 0, 0, 0);
  const row = (ts, more) => ({ ts: iso(ts), sessionId: 'steward', engine: 'openai', provider: 'p', model: 'm', inTok: 1000, outTok: 100, cachedInTok: 0, cost: 0.5, currency: 'CNY', costTrusted: true, estimated: false, turnSeq: 1, kind: 'aux', note: 'steward', ...more });
  const yesterday = today.getTime() - HOUR, files = new Map();
  for (const entry of [row(yesterday), row(today.getTime() + 1), row(Date.now() - 2, { note: 'compact', cost: 2 }), row(Date.now() - 2, { sessionId: 'sess_x', note: 'steward-check', cost: 0.25, currency: 'USD' }),
    row(Date.now() - 2, { cost: null, currency: null }), row(Date.now() - 2, { costTrusted: false, cost: 9 }), row(Date.now() - 2, { sessionId: 'sess_x', kind: 'turn', note: undefined, cost: 40 })]) {
    const file = path.join(usage, entry.ts.slice(0, 7) + '.jsonl'); files.set(file, [...(files.get(file) || []), entry]);
  }
  for (const [file, entries] of files) write(file, entries);
  assert.ok(month);
  const spent = await srv.stewardSpent({ from: yesterday - 1, to: Date.now() });
  assert.deepEqual(spent.today, { money: { CNY: 2.5, USD: 0.25 }, tokens: 2200 }, 'the summary of its own talk counts, a thread does not, a plan and a model without a price are told as tokens');
  assert.deepEqual(spent.away.money, { CNY: 3, USD: 0.25 });
});

test('only the person counts as being here: a round of the steward does not, their words do', async () => {
  const seen = srv.stewardSeen, long = iso(Date.now() - 61 * MIN);
  seen.lastActivityAt = long;
  await srv.runStewardTurn({ trigger: 'inbox', events: [inboxRow('done', A.id, 14, Date.now())] });
  assert.equal(seen.lastActivityAt, long, 'a round is no visit (before: it was, so nobody was ever away)');
  assert.equal((await srv.stewardVisit({ here: false })).newVisit, true, 'a page that opened by itself is shown the report');
  assert.equal(seen.lastActivityAt, long, 'and nobody was here');
  let drawn = seen.startedAt;                               // what the open page has on it
  const moves = async () => { const visit = await srv.stewardVisit({ seen: true, startedAt: drawn }); if (visit.visit) drawn = visit.visit.startedAt; return visit; };
  assert.equal((await moves()).newVisit, true, 'then the person moves the mouse');
  assert.ok(Date.now() - Date.parse(seen.lastActivityAt) < 5000);
  assert.deepEqual(await moves(), { ok: true, newVisit: false });
  const other = drawn; seen.lastActivityAt = long;
  await srv.stewardPersonActs(await srv.readConfig());      // they speak, or press a button, before the page has reported anything
  assert.ok(Date.now() - Date.parse(seen.lastActivityAt) < 5000);
  const late = await moves();
  assert.equal(late.away.from, long, 'the report is not lost to the one who was quicker');
  assert.equal(late.newVisit, false, 'and the page knows that something has been said already, so it asks for the talk');
  assert.deepEqual(await moves(), { ok: true, newVisit: false }, 'once');
  assert.equal((await srv.stewardVisit({ seen: true, startedAt: other })).away.from, long, 'a second window that was open all night gets it, too');
});

test('buttons and sentences of the person are not told as the work of the steward: the real way through', async () => {
  const seen = srv.stewardSeen, config = await srv.readConfig(), D = await thread('旧名字');
  seen.lastActivityAt = iso(Date.now() - 61 * MIN);
  const act = (tool, args, more = {}) => srv.stewardRunAct({ kind: 'tool', tool, args, ...more }, config, {});
  assert.equal((await act('steward_thread_rename', { sessionId: D.id, title: '你改的名字' })).executed, true);
  const made = await act('steward_schedule_create', { title: '你按的任务', schedule: { kind: 'daily', at: '08:00' }, payload: { kind: 'reminder', text: 'x' } });
  assert.equal(made.executed, true, JSON.stringify(made));
  const session = await srv.loadSession('steward'), own = { session, sessionId: 'steward', config, trigger: 'user' };
  const mine = await srv.StewardHooks.scheduleCreate({ title: '管家排的任务', schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'reminder', text: 'x' } }, own);
  assert.equal(mine.ok, true, JSON.stringify(mine));
  const { rows } = await srv.stewardDecisionsRead({ limit: 3 });
  assert.deepEqual(rows.map(row => [row.tool, row.pressed]), [['steward_schedule_create', false], ['steward_schedule_create', true], ['steward_thread_rename', true]]);
  const { away } = await srv.stewardVisit({});
  assert.deepEqual(away.did.map(row => [row.tool, row.count]), [['steward_schedule_create', 1]], 'only the one that the steward made itself');
});

test('lines of 3.3 do not say who it was: they are not told as the work of the steward, and that is said', () => {
  const at = Date.now(), line = (tool, ago, more = {}) => ({ at: iso(at - ago), tool, args: {}, targetSessionId: '', mayAct: 'auto', ...more });
  const { did, unsigned } = srv.stewardAwayDid([line('steward_thread_rename', MIN, { pressed: false }), line('steward_thread_rename', 2 * MIN), line('steward_thread_continue', 3 * MIN), line('user_stop', MIN, { mayAct: 'user' })], at - HOUR, at);
  assert.deepEqual([did.map(row => [row.tool, row.count]), unsigned], [[['steward_thread_rename', 1]], iso(at - 2 * MIN)]);
});

test('only permission grants made by the steward in the absence interval count', () => {
  const at = Date.now(), grant = { at: iso(at), tool: 'steward_decide', args: { type: 'permission', action: 'allow' }, pressed: false, basis: { byHand: false } };
  const count = rows => srv.stewardAwayDid(rows.map(row => ({ ...grant, ...row })), at - HOUR, at).nods;
  assert.equal(count([{}, { at: iso(at - MIN) }, { at: iso(at - HOUR) }, { at: iso(at + MIN) }, { pressed: true },
    { basis: { byHand: true } }, { args: { type: 'permission', action: 'deny' } }, { args: { type: 'question', action: 'answer' } }]), 2);
  assert.equal(count([{}, { basis: {} }]), null);
});

test('a visit uses the live deadline even before the prompt queue loads', async t => {
  const session = await thread('Waiting'), id = 'q_visit', deadlineAt = Date.now() + 15000;
  srv.registerIntervention(session.id, 'question', id, { questionSummary: 'Ready?' });
  const [saved] = await srv.readInterventions(session.id);
  assert.ok(saved?.requestedAt);
  srv.pendingQuestions.set(id, { sessionId: session.id, deadlineAt });
  t.after(() => srv.pendingQuestions.delete(id));
  const pending = async () => (await srv.stewardPendingList()).find(row => row.interventionId === id);
  const row = await pending();
  assert.equal(row?.requestedAt, saved.requestedAt);
  assert.equal(row.deadlineAt, deadlineAt);
  srv.pendingQuestions.delete(id);
  assert.equal((await pending()).deadlineAt, 0);
});

test('a conflicting action cannot change the decision after it has been checked', async t => {
  const session = await thread('Permission'), interventionId = 'p_visit', config = await srv.readConfig(), delivered = [];
  srv.registerIntervention(session.id, 'permission', interventionId, { toolName: 'Read', tier: 'read', input: { file_path: 'info.txt' } });
  srv.pendingPermissions.set(interventionId, { sessionId: session.id, resolve: result => delivered.push(result.behavior) });
  t.after(() => srv.pendingPermissions.delete(interventionId));
  const decide = (action, payload) => srv.stewardDecideWithin({ missionId: session.id, interventionId, action, payload }, { userPressed: true }, config, false);
  for (const action of ['allow', 'deny']) {
    const result = await decide(action, { action: action === 'allow' ? 'deny' : 'allow' });
    assert.deepEqual(delivered, []);
    assert.equal(result.error, 'payload_invalid');
  }
  assert.equal((await decide('allow')).ok, true);
  assert.deepEqual(delivered, ['allow']);
  const { rows } = await srv.stewardDecisionsRead({ sessionId: session.id });
  assert.deepEqual(rows.map(row => [row.args.action, row.basis.byHand]), [['allow', true]]);
});

test('the report counts recorded grants and withholds an uncertain total', async () => {
  const now = Date.now(), span = { from: iso(now - HOUR), to: iso(now) }, config = await srv.readConfig();
  const grant = { at: iso(now - MIN), tool: 'steward_decide', pressed: false, args: { type: 'permission', action: 'allow' }, basis: { byHand: false } };
  const report = async extra => {
    write(steward('decisions-v1.ndjson'), [grant, { ...grant, basis: { byHand: true } }, { ...grant, ...extra }]);
    return srv.StewardHooks.awayReport(span, config);
  };
  assert.equal((await report({})).nods, 2);
  assert.equal((await report({ pressed: true })).nods, 1);
  assert.equal((await report({ basis: {} })).nods, undefined);
  assert.equal((await report({ pressed: undefined })).nods, undefined);
  assert.equal((await report({ at: 'invalid' })).nods, undefined);
  write(steward('decisions-v1.ndjson'), [grant, null]);
  assert.equal((await srv.StewardHooks.awayReport(span, config)).nods, undefined);
});

test('a usage ledger that cannot be read is told as unread, not as 0', async () => {
  const file = path.join(usage, iso(Date.now()).slice(0, 7) + '.jsonl'), config = await srv.readConfig(), real = fs.promises.readFile, open = fs.promises.open;
  fs.appendFileSync(file, JSON.stringify({ ts: iso(Date.now()), sessionId: 'steward', cost: 1, currency: 'CNY', kind: 'aux', note: 'steward' }) + '\n');
  const held = work => async (name, ...rest) => { if (path.resolve(String(name)) === path.resolve(file)) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return work.call(fs.promises, name, ...rest); };
  Object.assign(fs.promises, { readFile: held(real), open: held(open) });
  try {
    const visit = await srv.stewardVisit({});
    assert.deepEqual([visit.away.unread, visit.spent], [['spent'], null]);
    assert.equal((await srv.stewardRunnerState(config)).spent, null, 'the line at the head of the page as well');
  } finally { Object.assign(fs.promises, { readFile: real, open }); }
  assert.ok((await srv.stewardVisit({})).spent.today.money.CNY >= 1);
});

test('the page asks before the first look at the inbox after a start: what that look finds is part of the absence', async () => {
  const seen = srv.stewardSeen;
  seen.lastActivityAt = iso(Date.now() - 5 * HOUR); seen.inboxSeq = srv.stewardRuntime.inboxSeq = seq;
  let looked; seen.firstLook = new Promise(resolve => { looked = resolve; });
  const asked = srv.stewardVisit({});
  await new Promise(resolve => setTimeout(resolve, 50));
  fs.appendFileSync(steward('inbox-v1.ndjson'), JSON.stringify(inboxRow('done', B.id, 9, Date.now())) + '\n'); srv.stewardRuntime.inboxSeq = seq;
  looked(); seen.firstLook = null;
  const { away } = await asked;
  assert.equal(away.threads.find(row => row.sessionId === B.id)?.rounds, 1, JSON.stringify(away.threads));
  assert.equal((await srv.stewardVisit({})).away.threads.find(row => row.sessionId === B.id)?.rounds, 1, 'and after a reload');
});

test('a round that ended while nobody was here but was written down after the return is part of the absence; one that ended after the return is not', async () => {
  const { away } = srv.stewardSeen, rounds = async () => (await srv.stewardVisit({})).away.threads.find(row => row.sessionId === C.id)?.rounds || 0, before = await rounds();
  fs.appendFileSync(steward('inbox-v1.ndjson'), [inboxRow('done', C.id, 21, Date.parse(away.to) - 1000), inboxRow('done', C.id, 22, Date.parse(away.to) + 1000)].map(row => JSON.stringify(row) + '\n').join(''));
  srv.stewardRuntime.inboxSeq = seq;
  assert.deepEqual([before, await rounds()], [0, 1]);
});

test('a restart is no absence; the events are not counted from the first row again', async () => {
  await srv.stewardSaveSeen(); cursor('start_this');
  const before = seenFile();
  restart();
  const visit = await srv.stewardVisit({});
  assert.deepEqual([visit.newVisit, visit.visit.startedAt], [false, before.startedAt]);
  await srv.stewardSaveSeen();
  fs.writeFileSync(steward('visit-v1.json'), JSON.stringify({ ...seenFile(), seenAt: iso(Date.now() - 3 * HOUR), inboxSeq: seq }));
  restart();
  const later = await srv.stewardVisit({});
  assert.equal(later.newVisit, true);
  assert.deepEqual(later.away.threads.filter(row => row.rounds), [], 'rows that were there when the person left are not told again');
});

test('3.3 in between, or the first start of this version: the last words of the person count, and nobody claims that Ruyi was closed', async () => {
  const talk = { id: 'steward', schemaVersion: 1, kind: 'steward', title: 'x', turnSeq: 2, createdAt: iso(Date.now() - 50 * HOUR), updatedAt: iso(Date.now()), cwd: root, providerHistory: [], attachments: [],
    messages: [{ role: 'user', content: '帮我盯着', createdAt: iso(Date.now() - 20 * HOUR) }, { role: 'assistant', content: '好', createdAt: iso(Date.now() - 20 * HOUR + 1) }, { role: 'user', content: '[收件箱]', createdAt: iso(Date.now() - HOUR), meta: { origin: 'inbox' } }] };
  await srv.saveSession(talk);
  fs.writeFileSync(steward('visit-v1.json'), JSON.stringify({ schema: 1, seenAt: iso(Date.now() - 200 * HOUR), startedAt: iso(Date.now() - 201 * HOUR), inboxSeq: 1, away: null, alive: iso(Date.now() - 200 * HOUR), still: [] }));
  cursor('');
  restart();
  const { away, newVisit } = await srv.stewardVisit({});
  assert.equal(newVisit, true); assert.equal(away.from, talk.messages[0].createdAt); assert.deepEqual(away.still, []);
  assert.equal(away.threads.find(row => row.sessionId === A.id).rounds, 3, 'by the time of the rows: ' + JSON.stringify(away.threads));
});

test('earlier talk: a piece at a time, nothing twice, nothing left out, no notices', async () => {
  const at = Date.now() - 10 * HOUR, messages = [];
  for (let i = 0; i < 70; i++) messages.push({ role: i % 2 ? 'assistant' : 'user', content: '第' + i + '句', createdAt: iso(at + Math.floor(i / 2) * 1000), ...(i % 10 === 4 ? { meta: { origin: 'inbox' } } : {}) });
  const session = await srv.loadSession('steward'); session.messages = messages; await srv.saveSession(session, { shrinkBody: true });
  const all = []; let before = iso(Date.now()), more = true, pages = 0;
  while (more && pages++ < 9) { const piece = await srv.stewardEarlierTalk(before); all.unshift(...piece.messages); before = piece.messages[0].at; more = piece.more; }
  assert.deepEqual(all.map(row => row.text), messages.filter(m => !m.meta).map(m => m.content));
  assert.ok(pages > 1);
});

test('from when to when: closed, asleep, the model; short breaks are left out', async t => {
  await srv.stewardSaveSeen(); cursor('start_x');
  const now = Date.now();
  fs.writeFileSync(steward('visit-v1.json'), JSON.stringify({ ...seenFile(), seenAt: iso(now - 9 * HOUR), alive: iso(now - 6 * HOUR), still: [{ why: 'model', from: iso(now - 7 * HOUR), to: '', more: 'network_down' }] }));
  restart();
  await srv.stewardOpenSeen();
  const spans = () => srv.stewardSeen.still.map(row => row.why);
  assert.deepEqual(spans(), ['model', 'closed']);
  assert.equal(srv.stewardSeen.still[0].to, iso(now - 6 * HOUR), 'what was going on when the program ended, ended with it');
  srv.stewardStandsStill('model', 'timeout'); srv.stewardWorksAgain('model');
  assert.deepEqual(spans(), ['model', 'closed'], 'one failed attempt is no standstill');
  t.mock.timers.enable({ apis: ['Date'], now: now + 1000 });
  srv.stewardStandsStill('model', 'network_down'); srv.stewardBeat();
  t.mock.timers.setTime(now + 2 * HOUR); srv.stewardBeat();
  srv.stewardWorksAgain('model');
  assert.deepEqual(spans(), ['model', 'closed', 'model', 'asleep']);
  assert.ok(srv.stewardSeen.still.every(row => row.to));
});
