'use strict';
// The task scheduler on ordinary data: what is in the task file and in the run log, what a failed save leaves behind, edits
// that meet a run, missed runs, crashes, saved templates and quiet runs. The real program on an invented data folder.
// Only the model turn is invented. Times of day, time zones and calendars: scheduler-times.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 定时-')), CLOCK = path.join(root, 'clock.txt');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')),
  { WCW_SCHEDULER_CLOCK_FILE: CLOCK, WCW_SCHEDULER_TICK_MS: '300000' });
const api = require('../lib/server-internals').loadServerInternals(['paths', 'readConfig', 'sendError', 'toolCall', 'RUYI_EVENTS',
  'createSession', 'saveSession', 'loadSession', 'updateSessionMeta', 'normalizePlaybook', 'stewardNormalizeSessionTurn', 'stewardImplSchedulePause',
  'schedulerRuntime', 'schedulerTurnOutcome',
  'handleSchedulerApiRoutes', 'startScheduler', 'stopScheduler', 'schedulerFireOnce', 'schedulerRunNow'], { withEval: true });

const LIMIT = { timeout: 120000 }, test = (name, body) => runner.test(name, LIMIT, body);     // only so that a broken program fails here instead of hanging
const MINUTE = 60000, DAY = 24 * 60 * MINUTE, START = Date.parse('2026-10-23T12:00:00Z'), DUE = Date.parse('2026-10-24T09:00:00Z');
const FOLDER = path.join(api.paths.data, 'scheduler'), TASKS = path.join(FOLDER, 'tasks-v1.json'), RUNS = path.join(FOLDER, 'fires-v1.ndjson');
const INBOX = path.join(api.paths.data, 'steward', 'inbox-v1.ndjson'), DECISIONS = path.join(api.paths.data, 'steward', 'decisions-v1.ndjson');
const LIST = '/api/scheduler/tasks', iso = ms => new Date(ms).toISOString(), setClock = ms => fs.writeFileSync(CLOCK, String(ms));
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const parse = line => { try { return JSON.parse(line); } catch { return line; } }, rows = file => (read(file) || '').split('\n').filter(Boolean).map(parse);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// A place where the program can be stopped: `reached` tells that it is there, `release` lets it go on.
const gates = [];
function gate() {
  const point = {}, open = new Promise(resolve => { point.release = resolve; });
  point.reached = new Promise(resolve => { point.stop = () => { resolve(); return open; }; });
  gates.push(point); return point;
}

// ---- the disk: a save of the task file can be held or fail, a new line of the run log can be watched
const disk = {}, original = { rename: fsp.rename, appendFile: fsp.appendFile, readFile: fsp.readFile, open: fsp.open };
const busy = file => { if (String(file) === TASKS && disk.locked > 0) { disk.locked--; throw Object.assign(Error('resource busy or locked'), { code: 'EBUSY' }); } };
fsp.rename = async (from, to) => { if (String(to) === TASKS && disk.save) await disk.save(); return original.rename(from, to); };
fsp.appendFile = async (file, text, ...rest) => { if (String(file) === RUNS && disk.line) await disk.line(JSON.parse(text), text); return original.appendFile(file, text, ...rest); };
fsp.readFile = async (file, ...rest) => { busy(file); return original.readFile(file, ...rest); };
fsp.open = async (file, ...rest) => { busy(file); return original.open(file, ...rest); };
const full = () => { throw Object.assign(Error('no space left on device'), { code: 'ENOSPC' }); };
const arrive = (point, running) => Promise.race([point.reached, running]);     // or the run ends without coming there
const holdSave = (then = () => {}) => { const point = gate(); disk.save = async () => { disk.save = null; await point.stop(); then(); }; return point; };
// The two files as they are at this moment; `crash` puts them back, as if the program had ended then.
const files = () => [TASKS, RUNS].map(file => [file, read(file)]);
const crash = kept => { for (const [file, text] of kept) if (text === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, text); };

// ---- the program: these functions stay the real ones, the test only sees when they are called and when they are done
const work = new Set(), track = promise => { work.add(promise); promise.catch(() => {}).then(() => work.delete(promise)); return promise; };
const idle = async () => { while (work.size) await Promise.allSettled([...work]); };
const wrap = (name, make) => api.__eval('make => { ' + name + ' = make(' + name + '); }')(make);
let ticks = true, entries = 0, waiting = [], inQueue = null, firstLook = null, turns = [], reply = null, events = [], before = {};
wrap('schedulerTick', real => (...args) => ticks ? track(real(...args)) : Promise.resolve());
wrap('schedulerFireOnce', real => (...args) => track(real(...args)));
wrap('schedulerReadTasksFile', real => async () => { const found = await real(); if (firstLook) await firstLook(); return found; });
wrap('schedulerTaskAdmission', real => (job, growth) => {     // the queue in which every change of the tasks waits for the one before
  const result = real(inQueue ? inQueue(job) : job, growth); entries++;
  waiting = waiting.filter(row => row.at > entries || row.resolve()); return result;
});
// The next change of the tasks stops in this queue: before it does anything, or after it, so that the next one cannot begin.
function holdNext(when = 'before') {
  const point = gate();
  inQueue = job => {
    inQueue = null;
    return async operation => { if (when === 'before') await point.stop(); const value = await job(operation); if (when === 'after') await point.stop(); return value; };
  };
  return point;
}
const queued = count => new Promise(resolve => { waiting.push({ at: entries + count, resolve }); });
const tick = api.__eval('() => schedulerTick()');
wrap('runSessionTurn', () => async row => {
  turns.push(row); const result = await reply(row), receipt = row.schedulerOutcome(result);
  if (receipt) await api.updateSessionMeta(row.sessionId, { stewardLastTurn: receipt }); return result;
});
const hooks = api.__eval('() => SchedulerHooks')();
for (const name of ['onReminderDue', 'onSchedulerNotice']) { const real = hooks[name]; hooks[name] = row => track(real(row)); }
api.RUYI_EVENTS.subscribe((name, row) => { if (name === 'schedule.changed') events.push(row); });
const DONE = { ok: true, turnSeq: 1, result: { ok: true } }, FAILED = { ok: true, turnSeq: 1, result: { ok: false, errorClass: 'provider_error' } };
// A turn without a complete answer. Only the one that the loop guard stopped brings an error class of its own, as in the real program.
const cutOff = (reason, effectsApplied) => ({ ok: true, turnSeq: 1, result: { ok: true, incompleteReason: reason,
  ...(reason === 'tool_loop' ? { errorClass: 'tool_loop' } : {}), ...(effectsApplied ? { effectsApplied } : {}) } });

const unused = structuredClone(api.schedulerRuntime), forget = () => { api.stopScheduler(); Object.assign(api.schedulerRuntime, structuredClone(unused)); };
async function boot({ tick: first = true } = {}) {     // a new start of the program on the files as they are; tick: false = it is closed again at once
  await idle(); forget(); ticks = first;
  const started = await api.startScheduler(await api.readConfig()); await new Promise(resolve => setImmediate(resolve)); await idle(); ticks = true; return started;
}
async function fresh() {
  for (const point of gates.splice(0)) point.release();     // nothing of a test that failed may still wait
  await idle(); for (const key of Object.keys(disk)) delete disk[key];
  inQueue = null; firstLook = null; turns = []; reply = () => DONE; setClock(START);
  fs.rmSync(FOLDER, { recursive: true, force: true }); await boot(); await decisionsWritten();
  events = []; before = { inbox: rows(INBOX).length, decisions: rows(DECISIONS).length };
}
const decisionsWritten = () => api.__eval('() => stewardDecisionChain')();
const decisions = async () => { await decisionsWritten(); return rows(DECISIONS).slice(before.decisions); };
const told = async () => { await idle(); return rows(INBOX).slice(before.inbox).map(row => row.payload); };     // what the user reads in the inbox
const reminders = async () => (await told()).filter(row => row.notice === 'due').length;

// ---- what a user or the steward does
async function call(method, url, body, held = null) {
  const request = Readable.from((async function* () { if (held) await held.stop(); if (body !== undefined) yield Buffer.from(JSON.stringify(body)); })());
  const answer = {}, response = { writeHead: status => { answer.status = status; }, end: text => Object.assign(answer, JSON.parse(text)) };
  try { await api.handleSchedulerApiRoutes(Object.assign(request, { method, url, headers: {} }), response, url); } catch (error) { api.sendError(response, error); }
  return answer;
}
const DAILY = { kind: 'daily', at: '09:00', tz: 'UTC' }, REMINDER = { kind: 'reminder', text: '喝水' }, PROMPT = { kind: 'prompt', text: '写日报' };
async function create(fields = {}) {
  const answer = await call('POST', LIST, { title: '任务', schedule: DAILY, payload: REMINDER, ...fields });
  assert.equal(answer.status, 200, JSON.stringify(answer)); return answer.task.id;
}
const edit = (id, body, held) => call('PATCH', LIST + '/' + id, body, held), run = id => call('POST', LIST + '/' + id + '/run-now');
const shown = async id => (await call('GET', LIST)).tasks.find(row => row.id === id);
const live = id => api.schedulerRuntime.tasks.find(row => row.id === id), saved = id => JSON.parse(read(TASKS)).tasks.find(row => row.id === id);
const log = id => rows(RUNS).filter(row => !id || row.taskId === id), last = id => log(id).at(-1);
const threads = [], inThread = (number = 0) => ({ mode: 'existing-session', sessionId: threads[number] });
const promptTask = fields => create({ payload: PROMPT, target: inThread(), ...fields });
const steward = (name, args) => api.toolCall('steward_schedule_' + name, args, { session: { id: 'steward', kind: 'steward', providerHistory: [] } });
// A saved template of the user; `word` makes one version differ from the next, `note` changes only its second input. Returns the payload of a task that uses it.
function template(word, note = {}) {
  const file = { id: 'pb_check', title: '核对 ' + word, promptTemplate: 'Read {material}; ' + word + '; note: {note}',
    inputs: [{ key: 'material', label: '材料', type: 'file', required: true }, { key: 'note', label: '说明', type: 'text', ...note }] };
  fs.mkdirSync(api.paths.playbooks, { recursive: true }); fs.writeFileSync(path.join(api.paths.playbooks, 'pb_check.json'), JSON.stringify(file));
  return { kind: 'playbook', playbookId: 'pb_check', revision: api.normalizePlaybook(file).revision,
    values: { material: 'C:/资料/' + word + '.txt', note: '{material} stays as written' }, checks: ['数字重新计算 ' + word] };
}

runner.before(async () => {
  fs.mkdirSync(api.paths.data, { recursive: true });
  fs.writeFileSync(path.join(api.paths.data, 'config.json'), JSON.stringify({ schedulerEnabledV1: true, permissionMode: 'default', defaultWorkspace: root,
    stewardEnabledV1: true, stewardAutoActions: { schedule: false }, stewardWorkspaceRoot: path.join(root, 'Ruyi'), desktopMcp: { enabled: false }, autoImportClaudeCodeMcp: false }));
  for (const title of ['原线程', '另一条线程']) { const session = await api.createSession({ title }); await api.saveSession(session); threads.push(session.id); }
}, LIMIT);
runner.beforeEach(fresh, LIMIT);
runner.after(async () => {
  for (const point of gates) point.release();
  await idle(); api.stopScheduler(); Object.assign(fsp, original); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}, LIMIT);

// ==== the task file

test('editing one task keeps every other byte of the task file, also the rows that this version does not understand', async () => {
  const id = await create({ title: '旧标题 😀' }); await create({ title: 'second' });
  const file = JSON.parse(read(TASKS)); assert.equal(read(TASKS), JSON.stringify(file, null, 2), 'the file is ordinary readable JSON');
  file.tasks.push({ id: 'sch_future', title: '来自新版 😀', schedule: { kind: 'lunar', at: '??' }, more: { 未知: [1, null] } }, { note: 'no id at all' });
  fs.writeFileSync(TASKS, JSON.stringify(file, null, 2)); await boot();
  assert.equal((await call('GET', LIST)).tasks.length, 2, 'the unknown rows are not shown as tasks');
  setClock(START + MINUTE); assert.equal((await edit(id, { title: '新标题' })).status, 200);
  Object.assign(file.tasks[0], { title: '新标题', revision: 1, updatedAt: iso(START + MINUTE) }); file.updatedAt = iso(START + MINUTE);
  assert.equal(read(TASKS), JSON.stringify(file, null, 2));
});

test('a task file that another program holds for a moment is not taken for an empty list', async () => {
  const id = await create(), text = read(TASKS); disk.locked = 2;
  assert.equal(await boot(), true, 'the scheduler starts'); assert.equal(disk.locked, 0, 'the file was tried again');
  assert.equal((await shown(id)).title, '任务'); assert.equal(read(TASKS), text); assert.equal(fs.existsSync(TASKS + '.corrupt'), false);
});

test('a damaged task file is set aside byte for byte, and new tasks can be made at once', async () => {
  for (const text of ['{"schema":1,"tasks":[{"title":"半截 😀', '{"schema":99,"tasks":[{"title":"other version"}]}', '{"schema":1,"tasks":false}']) {
    fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(TASKS, text);
    assert.equal(await boot(), true, 'the scheduler starts'); assert.deepEqual((await call('GET', LIST)).tasks, []);
    assert.equal(read(TASKS + '.corrupt'), text, 'the damaged file is kept'); assert.equal(read(TASKS), null);
    const id = await create(); assert.deepEqual(JSON.parse(read(TASKS)).tasks.map(row => row.id), [id]);
    assert.equal(read(TASKS + '.corrupt'), text, 'the first save leaves it alone'); await fresh();
  }
});

test('a save that fails changes nothing: not the list, not the file, no message, no entry for undo', async () => {
  const id = await create(), list = (await call('GET', LIST)).tasks, text = read(TASKS); await decisionsWritten(); events = [];
  const fields = { title: 'new', schedule: DAILY, payload: REMINDER };
  const changes = { 'new task': () => call('POST', LIST, fields), 'edit': () => edit(id, { title: 'changed', enabled: false, schedule: { ...DAILY, at: '10:00' } }),
    'deletion': () => call('DELETE', LIST + '/' + id),
    'steward create': () => steward('create', fields), 'steward pause': () => steward('pause', { id }), 'steward delete': () => steward('delete', { id }) };
  for (const [name, change] of Object.entries(changes)) {
    disk.save = full; const answer = await change(); disk.save = null;
    assert.equal(answer.ok, false, name + ' says that it failed'); assert.deepEqual((await call('GET', LIST)).tasks, list, name + ': the list is as before');
    assert.equal(read(TASKS), text, name + ': the file is as before'); assert.deepEqual(events, [], name + ': no window is told of a change');
    assert.deepEqual(await decisions(), [], name + ': nothing to undo');
  }
  assert.equal((await edit(id, { title: 'changed' })).task.revision, 1, 'the next save works, and is the first change');
});

test('a run whose start cannot be saved does not happen and does not count', async () => {
  const id = await create(); disk.save = full;
  assert.notEqual((await run(id)).status, 200); assert.equal(await reminders(), 0); assert.deepEqual(log(), []);
  const { state } = await shown(id); assert.deepEqual([state.runsToday.count, state.inFlightRunId, state.lastFiredAt], [0, '', ''], 'the task shows no run');
  disk.save = null; assert.equal((await run(id)).outcome, 'succeeded', 'the task is not stuck'); assert.equal(await reminders(), 1);
  assert.equal((await shown(id)).state.runsToday.count, 1); assert.equal(JSON.parse(read(TASKS)).globalRuns.count, 1, 'the limit of the day counts one run');
});

test('the list waits for a save that is still going on, and never shows an edit that then fails', async () => {
  const id = await create({ title: '已保存' }), save = holdSave(full), change = edit(id, { title: 'never saved' }); await save.reached;
  const list = shown(id); await Promise.race([list, pause(150)]); save.release();
  assert.equal((await list).title, '已保存'); assert.equal((await change).ok, false); assert.equal((await shown(id)).title, '已保存');
});

test('two tasks made at the same moment right after a start are both kept, next to the older one', async () => {
  const old = await create(), point = gate(); forget();
  let looks = 0; firstLook = () => ++looks === 2 ? point.stop() : null;     // a second first look at the file would be late with an old list
  const both = [create({ title: 'A' }), create({ title: 'B' })]; await Promise.race(both); point.release(); const ids = await Promise.all(both);
  assert.deepEqual(JSON.parse(read(TASKS)).tasks.map(row => row.id).sort(), [old, ...ids].sort());
});

test('an edit that was overtaken by another edit or by a deletion is refused, and does not bring the task back', async () => {
  for (const [method, body] of [['PATCH', { title: 'first' }], ['DELETE']]) {
    const id = await create(), late = gate(), second = edit(id, { title: 'second' }, late); await late.reached;
    const start = holdNext(), first = call(method, LIST + '/' + id, body); await start.reached;
    const next = queued(1); late.release(); await next; start.release();
    assert.equal((await first).status, 200, method); const lost = await second; assert.equal(lost.status, 503, method); assert.match(lost.error.code, /task_changed$/, method);
    assert.equal((await shown(id))?.title, body?.title, method);
  }
});

// ==== the run log

test('the run log keeps every complete line, drops only a cut-off end, and goes on counting', async () => {
  const id = await create(), old = '{"seq":8,"phase":"registered","occurrenceKey":"old","text":"原文 😀"}\nBROKEN\n\n';
  fs.writeFileSync(RUNS, old + '{"seq":9,"phase":"reg'); await boot(); assert.equal((await run(id)).outcome, 'succeeded');
  const added = log(id); assert.deepEqual(added.map(row => [row.seq, row.phase]), [[9, 'registered'], [10, 'dispatched'], [11, 'reconciled']]);
  assert.equal(read(RUNS), old + added.map(row => JSON.stringify(row) + '\n').join(''));
  // The disk is full in the middle of a line: the half line must not swallow the next one.
  disk.line = (row, text) => { disk.line = null; fs.appendFileSync(RUNS, text.slice(0, 40)); full(); };
  assert.equal((await run(id)).outcome, 'failed'); assert.equal((await run(id)).outcome, 'succeeded');
  assert.ok(read(RUNS).startsWith(old)); assert.deepEqual(log().filter(row => typeof row === 'string'), ['BROKEN']);
  assert.deepEqual(log(id).map(row => row.seq), [9, 10, 11, 12, 13, 14, 15]); assert.equal((await call('GET', LIST + '/' + id + '/runs')).runs.length, 3);
});

// ==== how a run ended

const REASONS = ['content_filter', 'context_exceeded', 'empty_reply', 'output_limit', 'tool_loop', 'tool_call_limit', 'budget_guard'];
test('a run that ended without a complete answer is shown as failed, with its reason', async () => {
  const id = await promptTask();
  for (const reason of REASONS) {     // what stopped the run from outside is the more useful reason
    const seen = options => { const { outcome, error } = api.schedulerTurnOutcome(cutOff(reason), options); return [outcome, error].join(' '); };
    assert.deepEqual([{}, { permissionDenied: 1 }, { queueTimedOut: true }, { timedOut: true }].map(seen),
      ['failed ' + reason, 'needs_you permission_denied', 'skipped queue_timeout', 'failed timeout']);
  }
  const stopped = api.schedulerTurnOutcome({ ok: true, stopped: true }); assert.deepEqual([stopped.outcome, stopped.error], ['failed', 'stopped'], 'a run that was stopped before its turn began');
  for (const reason of ['output_limit', 'tool_loop']) {
    reply = () => cutOff(reason); assert.equal((await run(id)).outcome, 'failed'); assert.equal((await shown(id)).state.lastResult, 'failed'); assert.equal(last(id).error, reason);
    const { ok, errorClass } = (await api.loadSession(threads[0])).stewardLastTurn; assert.deepEqual([ok, errorClass], [false, reason], 'the thread says the same');
  }
});

test('work done before the answer broke off: "may have been executed" is told, the task stays on, nothing runs again', async () => {
  for (const reason of REASONS) assert.deepEqual(['outcome', 'error'].map(key => api.schedulerTurnOutcome(cutOff(reason, true))[key]), ['needs_you', 'may_have_executed:' + reason]);
  assert.equal(api.schedulerTurnOutcome({ ok: true, turnSeq: 1, result: { ok: true, effectsApplied: true } }).outcome, 'succeeded', 'a complete answer after work done is a success');
  const id = await promptTask({ title: '发日报' }); reply = () => FAILED; await run(id); await run(id);
  for (const reason of ['empty_reply', 'tool_loop']) {
    reply = () => cutOff(reason, true); assert.equal((await run(id)).outcome, 'needs_you');
    assert.deepEqual([last(id).outcome, last(id).error], ['needs_you', 'may_have_executed:' + reason]);
    // The steward reads the thread. Without this mark it says "go on" by itself, and a mail goes out twice.
    const { ok, errorClass } = (await api.loadSession(threads[0])).stewardLastTurn; assert.deepEqual([ok, errorClass], [false, 'may_have_executed:' + reason], 'the thread says it too');
  }
  assert.equal(turns.length, 4, 'one turn for each time that somebody pressed "run now"');
  const { state } = await shown(id); assert.equal(state.enabled, true, 'not switched off as a task that fails again and again'); assert.equal(state.consecutiveFailures, 0);
  const messages = await told(); assert.deepEqual(messages.map(row => row.notice), ['needs_you', 'needs_you']);
  for (const { summary } of messages) { assert.match(summary, /发日报.*可能已经生效/); assert.doesNotMatch(summary, /批准/); }
  // The other reason to ask the user reads differently: here a permission is missing.
  reply = row => { row.onEvent({ type: 'permission_decision', requestId: 'p1', behavior: 'deny' }); return DONE; };
  assert.equal((await run(id)).outcome, 'needs_you'); const { summary } = (await told()).at(-1); assert.match(summary, /批准/); assert.doesNotMatch(summary, /可能已经生效/);
  assert.equal((await api.loadSession(threads[0])).stewardLastTurn.errorClass, 'permission_denied', 'the steward sees it too, and does not try again by itself');
});

test('three failed runs without any work done: the task is switched off and the user is told', async () => {
  const id = await promptTask(); reply = () => cutOff('empty_reply'); for (let i = 0; i < 3; i++) assert.equal((await run(id)).outcome, 'failed');
  assert.equal((await shown(id)).state.enabled, false, 'switched off'); assert.equal(last(id).tripped, true); assert.deepEqual((await told()).map(row => row.notice), ['tripped']);
});

test('"run now" gives the steward the reason, and warns against a second run when something may have been done', async () => {
  const id = await promptTask(); await steward('pause', { id }); reply = () => cutOff('empty_reply', true);
  const done = await steward('run_now', { id }); assert.deepEqual([done.ok, done.outcome, done.reason, done.wasPaused], [true, 'needs_you', 'may_have_executed:empty_reply', true]);
  assert.match(done.note, /可能已经生效/); assert.match(done.note, /不要再运行一次/); assert.match(done.note, /暂停/); assert.equal(turns.length, 1);
  assert.equal((await shown(id)).state.enabled, false, 'a paused task runs by hand and stays paused');
  await steward('resume', { id }); reply = () => cutOff('empty_reply'); const failed = await steward('run_now', { id });
  assert.deepEqual([failed.outcome, failed.reason, failed.note], ['failed', 'empty_reply', undefined]);
  reply = () => DONE; const good = await steward('run_now', { id }); assert.deepEqual([good.outcome, good.reason, good.note], ['succeeded', undefined, undefined]);
});

test('a run without any change stays quiet; a change, a failure or a later turn of the user is always reported', async () => {
  const sessionId = threads[0], id = await promptTask({ payload: template('a') });
  const reported = async (seq = 1) => { const head = await api.loadSession(sessionId); return api.stewardNormalizeSessionTurn(sessionId, sessionId, head, seq)?.kind; };
  await run(id); assert.equal(await reported(), undefined, 'nothing changed: no line in the inbox'); assert.equal(await reported(2), 'done', 'the next turn of the user is not hidden');
  reply = row => { row.onEvent({ type: 'turn_summary', filesChanged: [{ path: '报告.md' }] }); return DONE; }; await run(id); assert.equal(await reported(), 'done', 'a changed file is reported');
  reply = () => FAILED; await run(id); assert.equal(await reported(), 'failed', 'a failure is reported');
  const head = await api.loadSession(sessionId); assert.equal(head.stewardLastTurn.quiet, undefined, 'a failed run is never marked as quiet');
  const marked = { ...head, stewardLastTurn: { ...head.stewardLastTurn, quiet: true } };
  assert.equal(api.stewardNormalizeSessionTurn(sessionId, sessionId, marked, 1)?.kind, 'failed', 'a failure is reported even with that mark');
});

// ==== edits that meet a run

test('an edit that cannot be saved never reaches a run that is just starting', async () => {
  const id = await promptTask(), save = gate(), started = gate(); let change;
  disk.line = async row => {
    if (row.phase !== 'running') return;
    disk.save = async () => { disk.save = null; await save.stop(); full(); };
    change = edit(id, { payload: { kind: 'prompt', text: 'NEVER SAVED' } }); await save.reached;
  };
  reply = () => { started.stop(); return DONE; };
  const running = run(id); await arrive(save, running); await Promise.race([started.reached, pause(150)]);
  try { assert.equal(turns.length, 0, 'the run waits until the edit is decided'); } finally { save.release(); }
  assert.equal((await change).ok, false); assert.equal((await running).outcome, 'succeeded');
  assert.equal(turns[0].message, PROMPT.text); assert.equal((await shown(id)).payload.text, PROMPT.text);
});

test('an edit that waited behind the start of a run keeps the mark of this run and the count of the day', async () => {
  const id = await promptTask(), answer = gate(); reply = async () => { await answer.stop(); return DONE; };
  const body = gate(), change = edit(id, { title: '改过', workdir: path.join(root, 'elsewhere') }, body); await body.reached;
  const save = holdSave(), other = create({ title: 'other' }); await save.reached;
  const both = queued(2), running = api.schedulerRunNow(live(id)); body.release(); await both; save.release(); await other;
  const { task } = await change; await arrive(answer, running);
  for (const row of [task, await shown(id), saved(id)]) {
    assert.equal(row.title, '改过'); assert.ok(row.state.inFlightRunId, 'still marked as running'); assert.equal(row.state.runsToday.count, 1, 'the run counts');
  }
  assert.equal(saved(id).workdir, undefined, 'the folder of a task is not set from outside'); assert.equal((await run(id)).status, 409, 'a second run at the same time is refused');
  answer.release(); await running; assert.equal(turns.length, 1, 'the run went on'); assert.equal((await shown(id)).state.inFlightRunId, '');
  assert.equal((await run(id)).outcome, 'succeeded', 'and it can run again');
});

test('a pause that waited behind the third failure does not offer an undo that switches the broken task on again', async () => {
  const id = await promptTask(); live(id).state.consecutiveFailures = 2;
  const answer = gate(); reply = async () => { await answer.stop(); return FAILED; }; const running = run(id); await arrive(answer, running);
  const save = holdSave(), other = create({ title: 'other' }); await save.reached;
  const pausing = api.stewardImplSchedulePause({ id }, {}, await api.readConfig()), end = queued(1); answer.release(); await end; save.release(); await other;
  assert.equal((await running).outcome, 'failed'); assert.equal((await pausing).unchanged, true, 'it was already switched off');
  const { state, revision } = await shown(id); assert.deepEqual([state.enabled, state.consecutiveFailures, revision], [false, 3, 0]); assert.deepEqual(await decisions(), []);
});

test('a run that is just due does not start when the user saved a pause, another time or "skip" first', async () => {
  const other = { schedule: { ...DAILY, at: '11:00' } };
  for (const [mode, change] of [['ontime', { enabled: false }], ['ontime', other], ['late', { enabled: false }], ['late', other], ['late', { policy: { onMissed: 'skip' } }]]) {
    const id = await create(), body = gate(), name = mode + ' ' + JSON.stringify(change); setClock(mode === 'late' ? DUE + 6 * MINUTE : DUE);
    const changing = edit(id, change, body); await body.reached; const save = holdSave(), another = create({ title: 'other' }); await save.reached;
    const next = queued(1); body.release(); await next; const firing = api.schedulerFireOnce(live(id), mode, DUE); save.release(); await another;     // as the timer does it
    assert.equal((await changing).status, 200, name); assert.equal(await firing, 'skipped', name); assert.equal(await reminders(), 0, name); assert.deepEqual(log(), [], name);
    const { state } = await shown(id); assert.deepEqual([state.inFlightRunId, state.runsToday.count], ['', 0], name); await fresh();
  }
});

for (const edited of ['missed', 'due']) test('a new time saved while the timer goes through its list counts at once: the ' + edited + ' task', async () => {
  const ids = { missed: await create({ schedule: { ...DAILY, at: '11:50' }, policy: { onMissed: 'skip' } }), due: await create({ schedule: { ...DAILY, at: '12:00' } }) };
  const day = START + DAY, body = gate(); setClock(day + 1000);
  const change = edit(ids[edited], { schedule: { ...DAILY, at: '14:00' } }, body); await body.reached;
  const list = holdNext('after'), round = tick(); await arrive(list, round); const next = queued(1); body.release(); await next; list.release();
  assert.equal((await change).status, 200); await round; await idle();
  assert.equal((await shown(ids[edited])).nextRunAt, iso(day + 120 * MINUTE)); assert.deepEqual(log(ids[edited]), [], 'neither run nor skipped at the old time');
  if (edited === 'due') assert.deepEqual([last(ids.missed).outcome, last(ids.missed).dueAt], ['skipped', iso(day - 10 * MINUTE)]); else assert.equal(last(ids.due).outcome, 'succeeded');
});

// ==== missed runs and crashes

test('runs missed while the program was closed: one late reminder, or a note that it was skipped', async () => {
  for (const [policy, notice, error] of [[{}, 'due'], [{ onMissed: 'skip' }, 'skipped', 'policy_skip'], [{ graceMinutes: 30 }, 'skipped', 'grace_expired']]) {
    const id = await create({ policy }), name = JSON.stringify(policy); setClock(DUE + 60 * MINUTE); await boot(); await boot();
    assert.deepEqual((await told()).map(row => row.notice), [notice], name + ': told once');
    assert.deepEqual([last(id).mode, last(id).outcome, last(id).error, last(id).dueAt], ['late', error ? 'skipped' : 'succeeded', error, iso(DUE)], name);
    assert.equal((await shown(id)).nextRunAt, iso(DUE + DAY), name); await fresh();
  }
});

test('a missed run of a template is caught up once with the inputs and the thread of that time, also after an edit, a pause and another start', async () => {
  const id = await promptTask({ payload: template('old') }); setClock(DUE + MINUTE); await boot({ tick: false });
  const newer = template('new'); await edit(id, { enabled: false, payload: newer, target: inThread(1) });
  await boot(); assert.equal(turns.length, 0, 'a paused task waits'); await edit(id, { enabled: true }); await boot(); await boot();
  assert.equal(turns.length, 1, 'caught up once'); assert.match(turns[0].message, /old\.txt/); assert.equal(turns[0].sessionId, threads[0]);
  assert.deepEqual([last(id).outcome, last(id).dueAt], ['succeeded', iso(DUE)]);
  assert.equal((await shown(id)).payload.revision, newer.revision, 'the edit counts from the next time on');
});

test('closed after a run was noted and before it began: caught up once, with the inputs of that time', async () => {
  for (const kind of ['template', 'reminder']) {
    const id = await promptTask({ payload: kind === 'template' ? template('old') : REMINDER }); let kept;
    disk.line = row => { if (row.phase === 'dispatched') { disk.line = null; kept = files(); } }; setClock(DUE); await tick(); await idle();
    crash(kept); turns = []; const shownBefore = await reminders(); setClock(DUE + 5 * MINUTE); await boot(); await boot();
    assert.equal(turns.length + await reminders() - shownBefore, 1, kind + ' runs exactly once more'); if (kind === 'template') assert.match(turns[0].message, /old\.txt/);
    const ends = log(id).filter(row => row.phase === 'reconciled').map(row => [row.mode, row.outcome, row.error]);
    assert.deepEqual(ends, [['ontime', 'skipped', 'not_started'], ['late', 'succeeded', undefined]], kind);
    assert.equal((await shown(id)).state.runsToday.count, 1, kind + ': the run that never began does not count'); await fresh();
  }
});

test('closed when the work may have begun: the result is unknown, the user is told, and nothing runs a second time', async () => {
  const moments = { 'start saved, but not yet in the log': [template('old'), keep => { disk.line = row => { if (row.phase === 'registered') keep(); }; }],
    'model at work': [PROMPT, keep => { reply = () => { keep(); return DONE; }; }],
    'reminder shown': [REMINDER, keep => { disk.line = row => { if (row.phase === 'dispatched') disk.save = keep; }; }] };
  for (const [name, [payload, stopAt]] of Object.entries(moments)) {
    const id = await promptTask({ payload }); let kept; stopAt(() => { kept ||= files(); }); setClock(DUE); await tick(); await idle();
    crash(kept); disk.line = disk.save = null; turns = []; setClock(DUE + 5 * MINUTE); await boot(); await boot();
    assert.equal(turns.length, 0, name + ': no second turn'); assert.equal(await reminders(), payload === REMINDER ? 1 : 0, name + ': no second reminder');
    assert.deepEqual([last(id).outcome, last(id).occurrenceKey, last(id).dueAt], ['unknown', id + '@' + iso(DUE), iso(DUE)], name);
    assert.equal(log(id).filter(row => row.phase === 'reconciled').length, 1, name + ': noted once');
    const { state, nextRunAt } = await shown(id); assert.deepEqual([state.lastResult, state.inFlightRunId, nextRunAt], ['unknown', '', iso(DUE + DAY)], name);
    const notes = (await told()).filter(row => row.notice !== 'due'); assert.equal(notes.length, 1, name + ': told once');
    assert.match(notes[0].summary, /《任务》上一次的结果不明/, name); await fresh();
  }
});

// ==== saved templates

test('a task takes only the template version that the user chose, with complete inputs; a preview saves nothing', async () => {
  const payload = template('old'), fields = { title: '核对', schedule: DAILY, payload };
  const preview = await call('POST', LIST + '/preview', fields); assert.equal(preview.times.length, 5); assert.equal(preview.times[0], iso(DUE)); assert.equal(read(TASKS), null);
  const wrong = { 'another version': [{ revision: '0'.repeat(64) }, 'playbook_changed'], 'input missing': [{ values: { material: '' } }, 'playbook_inputs_invalid'],
    'input of another kind': [{ values: { material: 13 } }, 'playbook_inputs_invalid'],
    'not a full path': [{ values: { material: 'relative.txt' } }, 'playbook_inputs_invalid'],
    'unknown input': [{ values: { ...payload.values, guessed: 'x' } }, 'playbook_inputs_invalid'], 'no check': [{ checks: [] }, 'playbook_checks_required'] };
  for (const [name, [change, code]] of Object.entries(wrong)) {
    const answer = await call('POST', LIST, { ...fields, payload: { ...payload, ...change } }); assert.deepEqual([answer.status, answer.error?.code], [400, 'scheduler.' + code], name);
  }
  assert.equal(read(TASKS), null, 'nothing of this was saved');
  // Text, template and state that come with the request are not believed.
  const forged = { text: 'FORGED', template: { id: 'pb_check', title: 'x', promptTemplate: 'FORGED' } };
  const id = await create({ ...fields, payload: { ...payload, ...forged }, state: { queuedOccurrence: { dueMs: 1, snapshot: {} }, inFlightRunId: 'srun_x' } });
  const { payload: kept, state } = await shown(id); assert.doesNotMatch(read(TASKS), /FORGED/);
  assert.match(kept.text, /Read C:\/资料\/old\.txt; old; note: \{material\} stays as written[^]*验收条件[^]*数字重新计算 old/);
  assert.deepEqual([state.queuedOccurrence, state.inFlightRunId], [undefined, ''], 'no invented run');
  // A version is more than the words: also what kind an input is, and whether it must be filled in.
  for (const [name, ...change] of [['other words', 'new'], ['an input is now required', 'old', { required: true }], ['an input is now a file', 'old', { type: 'file' }]]) {
    assert.notEqual(template(...change).revision, payload.revision, name + ': another version');
    const answer = await call('POST', LIST, fields); assert.deepEqual([answer.status, answer.error?.code], [400, 'scheduler.playbook_changed'], name + ': the user has to choose again');
  }
});

test('changing a template or the task leaves a run that is under way alone, and the same time never runs twice', async () => {
  const old = template('old'), id = await promptTask({ payload: old }), newer = template('new');
  assert.equal((await shown(id)).payload.revision, old.revision, 'the saved task still has the version that was chosen');
  const start = gate(); disk.line = async row => { if (row.phase === 'dispatched') { disk.line = null; await start.stop(); } }; setClock(DUE); const round = tick(); await arrive(start, idle());
  assert.equal((await edit(id, { payload: newer, target: inThread(1) })).status, 200); start.release(); await round; await idle();
  assert.equal(turns.length, 1); assert.match(turns[0].message, /old\.txt/); assert.doesNotMatch(turns[0].message, /new\.txt/);
  assert.deepEqual([turns[0].sessionId, turns[0].requestMeta.playbookRevision], [threads[0], old.revision]);
  assert.deepEqual([...new Set(log(id).map(row => row.snapshot.payload.revision))], [old.revision], 'the log names the version that ran');
  assert.equal((await shown(id)).payload.revision, newer.revision, 'the edit is kept for the next time');
  live(id).state.nextFireAt = iso(DUE); assert.equal(await api.schedulerFireOnce(live(id), 'ontime', DUE), 'skipped', 'not a second time'); assert.equal(turns.length, 1);
});
