'use strict';
// The scheduler with its real storage on an invented data folder, and stand-ins for everything it talks to: routes, the steward's tools, a tick,
// the start after a crash. What a whole program does with tasks is in scheduler-store.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path');
const os = require('node:os'), vm = require('node:vm'), crypto = require('node:crypto');
const { functionBlock, constBlock } = require('../lib/source-slice');
const { storageReadSource } = require('../lib/storage-read-source');
const repo = process.env.RUYI_SCHEDULER_REPO || path.resolve(__dirname, '../..');
const candidate = process.env.RUYI_SCHEDULER_SOURCE || path.join(repo, 'ruyi-workbench/app/src');
const maker = require(path.join(repo, 'dev-harness/lib/sealed-data-maker'));
const { loadWorkDataChunks } = require(path.join(repo, 'dev-harness/lib/work-data-chunks-fixture'));
const base = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(base, 'ruyi-scheduler-consumers-unit-'));
after(() => { assert.equal(path.dirname(root), base); fs.rmSync(root, { recursive: true, force: true }); });
function fixture(options = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'case-'));
  const state = { reminders: 0, sessions: 0, turns: 0, decisions: [], events: [], reads: 0, readFaults: 0 };
  const testFs = { ...fsp, readFile: async (file, ...args) => {
    if (String(file).endsWith('tasks-v1.json')) {
      state.reads++;
      if (state.readFaults > 0) { state.readFaults--; throw Object.assign(Error('temporarily locked'), { code: 'EBUSY' }); }
    }
    return fsp.readFile(file, ...args);
  } };
  const fx = loadWorkDataChunks({ fsp: testFs, require: name => name === 'node:fs/promises' ? testFs : require(name) });
  const journals = vm.runInNewContext(fs.readFileSync(path.join(candidate, '01q-work-data-records.js'), 'utf8') + '\n'
    + fs.readFileSync(path.join(candidate, '01s-work-data-journals.js'), 'utf8') + '\n({ journals: WorkDataJournals, records: WorkDataRecords });', {
    require: name => name === 'node:fs/promises' ? testFs : require(name), Buffer, console,
    WorkDataStore: fx.store,
  });
  // Observe what the actual journal has written.
  const observedJournals = { create: host => {
    const store = journals.journals.create(host);
    return { ...store, append: async (rows, ...args) => {
      if (state.failBeforeRegistered && JSON.parse(rows[0]).phase === 'registered') throw Object.assign(Error('synthetic pre-append interruption'), { code: 'work_data.test_interrupt' });
      const result = await store.append(rows, ...args);
      if (state.onAppendFire) await state.onAppendFire(JSON.parse(rows[0]));
      return result;
    } };
  } };
  const context = vm.createContext({ ActivityHooks: require('../lib/activity-silent'), require, Buffer, console, crypto, fs, fsp: testFs, path, os: require('node:os'),
    setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, process: { env: {} },
    safeJsonParse: (text, fallback = null) => { try { return JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return fallback; } },
    WorkDataStore: fx.store, WorkDataJournals: observedJournals, paths: { data: dir }, atomicWriteJson: async (file, data, options) => { if (state.failSaves && String(file).endsWith('tasks-v1.json')) throw Object.assign(Error('synthetic disk full'), { code: 'ENOSPC' }); return fx.atomicWriteJson(file, data, options); },
    __clockNow: Date.parse('2026-10-23T12:00:00Z'),
    readConfig: async () => ({ schedulerEnabledV1: true, permissionMode: 'default' }),
    logEvent: row => state.events.push(row), makeId: prefix => prefix + '_' + crypto.randomBytes(8).toString('hex'),
    StewardHooks: {}, stewardToolHandler: (_name, fn) => fn, stewardFail: (code, message, params) => ({ ok: false, error: code, message, ...params }),
    stewardUnattendedByModel: () => false, stewardTriggerOf: ctx => (ctx && ctx.trigger) || '', stewardCarryTaint: () => null, stewardSanitizeText: value => String(value), stewardAppendDecision: row => { state.decisions.push(row); },
    safeSessionId: id => String(id || ''), stewardReadSessionHead: async id => ({ id }), stewardRawKind: head => head.kind || '',
    loadAllPlaybooks: async () => state.playbooks || [],
    STEWARD_SESSION_ID: 'steward', turnSettlers: new Map(), liveSessionPermissionMode: () => null,
    schedulerAskWaitSessions: new Map(), activeChildren: new Map(),
    createSession: async () => { state.sessions++; return { id: 'sess_' + state.sessions, cwd: dir }; },
    openThread: async ({ shape }) => { const session = await context.createSession(); await shape?.(session); return session; },
    saveSession: async () => {}, loadSession: async id => ({ id, cwd: dir }),
    updateSessionMeta: async (_sid, patch) => { state.meta = patch; }, nowIso: () => new Date().toISOString(),
    // Synthetic turn for scheduler/storage tests only. The real finalizer,
    // metadata chain and collector are exercised by the lifecycle source VM.
    runSessionTurn: async row => {
      state.turns++;
      const result = state.onTurn ? await state.onTurn(row) : { ok: true, result: { ok: true } };
      const patch = typeof row.schedulerOutcome === 'function' ? row.schedulerOutcome(result) : null;
      if (patch) await context.updateSessionMeta(row.sessionId, { launchedBy: 'steward', stewardLastTurn: patch });
      return result;
    },
    safeDecodeURIComponent: value => decodeURIComponent(value),
    readJsonBody: async req => { if (req.beforeBody) await req.beforeBody(); return req.body || {}; },
    apiFailure: (code, params, message, status) => ({ ok: false, error: code, params, message, status }),
    json: value => value, send: (res, value) => { res.value = value; return value; },
  });
  const providerSource = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/06-provider-engine.js'), 'utf8');
  const bootSource = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/00-boot.js'), 'utf8');
  const stewardSource = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/06i-steward-core.js'), 'utf8');
  let source = constBlock(bootSource, 'RUYI_EVENT_SUBSCRIBERS') + '\n' + constBlock(bootSource, 'RUYI_EVENTS') + '\n'
    + constBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/01e-permission-modes.js'), 'utf8'), 'PERMISSION_MODES') + '\n'
    + functionBlock(stewardSource, 'turnResultStopped') + '\n'
    + constBlock(stewardSource, 'STEWARD_PERMISSION_RANK') + '\n' + functionBlock(stewardSource, 'stewardPermissionRank') + '\n'
    + ['PLAYBOOK_INPUT_TYPES', 'PLAYBOOK_REQUIRES', 'PLAYBOOK_SERVICES', 'PLAYBOOK_REUSE_OPEN'].map(name => constBlock(providerSource, name)).join('\n') + '\n'
    + ['normalizePlaybookReuse', 'playbookReuseTemplate', 'normalizePlaybook'].map(name => functionBlock(providerSource, name)).join('\n') + '\n'
    + functionBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/06i-steward-core.js'), 'utf8'), 'stewardAssemblePlaybookPrompt') + '\n'
    + functionBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/01-config.js'), 'utf8'), 'readFileTail') + '\n'
    + functionBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/01-config.js'), 'utf8'), 'readPlainTail') + '\n'
    + storageReadSource(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/01-config.js'), 'utf8')) + '\n'
    + functionBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/02-session-store.js'), 'utf8'), 'repairMissionChangeTornTail') + '\n'
    + functionBlock(fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/02-session-store.js'), 'utf8'), 'sessionSchedulerTurnReceipt') + '\n'
    + fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/06j-scheduler-core.js'), 'utf8') + '\n'
    + fs.readFileSync(path.join(candidate, '13s-scheduler.js'), 'utf8') + '\n'
    + fs.readFileSync(path.join(candidate, '13t-steward-schedule.js'), 'utf8');
  if (options.fireWindow) source = source.replace('const SCHEDULER_FIRES_FULL_READ_BYTES = 8 * 1024 * 1024;', 'const SCHEDULER_FIRES_FULL_READ_BYTES = ' + options.fireWindow.full + ';')
    .replace('const SCHEDULER_FIRES_TAIL_BYTES = 1024 * 1024;', 'const SCHEDULER_FIRES_TAIL_BYTES = ' + options.fireWindow.tail + ';');
  const names = ['RUYI_EVENTS', 'normalizePlaybook', 'nextFireAt', 'occurrenceKey', 'schedulerRuntime', 'SchedulerHooks', 'schedulerTasksPath', 'schedulerFiresPath', 'schedulerTaskPayload', 'schedulerTaskStore',
    'schedulerTaskAdmission', 'schedulerReadTasksFile', 'schedulerSaveTasks', 'schedulerLoad', 'schedulerRecover', 'schedulerFireOnce', 'schedulerTick', 'schedulerRunNow',
    'schedulerPermissionModeFor', 'schedulerOccurrenceSnapshot',
    'schedulerAppendFire', 'schedulerReadFireRows', 'schedulerReadFiresText', 'schedulerFireJournal', 'schedulerFirePreflight',
    'handleSchedulerApiRoutes', 'normalizeSchedulerTask', 'schedulerClockNow', 'schedulerDayKey', 'startScheduler', 'stopScheduler',
    'stewardImplScheduleCreate', 'stewardImplScheduleList', 'stewardImplScheduleDelete', 'stewardImplSchedulePause', 'stewardImplScheduleResume', 'schedulerNotRun',
    'SCHEDULER_NOTICE_TEXT', 'stewardImplScheduleRunNow'];
  const api = vm.runInContext(source + '\nObject.assign(StewardHooks, { normalizePlaybook, loadAllPlaybooks });\nschedulerClockNow = () => __clockNow;\n({' + names.join(',') + '});', context);
  api.RUYI_EVENTS.subscribe((name, row) => { state.events.push([name, row]); });
  api.SchedulerHooks.onReminderDue = async () => { state.reminders++; };
  api.SchedulerHooks.prepareThread = async () => {};
  api.SchedulerHooks.onSchedulerNotice = async () => {};
  const task = (id = 'sch_fixture', kind = 'reminder') => {
    const result = api.normalizeSchedulerTask({ id, title: 'TASK-PRIVATE中文😀', schedule: { kind: 'daily', at: '09:00' }, payload: { kind, text: 'TASK-BODY-PRIVATE' } }, context.__clockNow);
    assert.equal(result.ok, true); return result.task;
  };
  const runtime = api.schedulerRuntime;
  runtime.loaded = true;
  const prepare = async (kind = 'reminder') => {
    const row = task('sch_fixture', kind); runtime.tasks = [row]; await api.schedulerSaveTasks(); return row;
  };
  const call = async (method, url, body = {}, beforeBody) => {
    const req = { method, url, headers: {}, body, beforeBody }, res = {};
    await api.handleSchedulerApiRoutes(req, res, url); return res.value;
  };
  return { ...api, runtime, state, context, task, prepare, call, dir, file: api.schedulerTasksPath(), fires: api.schedulerFiresPath() };
}
const privateError = error => String(error?.code || '').startsWith('work_data');
test('exact pretty bytes and opaque rows, original retry and quarantine branches remain', async () => {
  const f = fixture(); await f.prepare(); f.runtime.opaqueTasks = [{ unknown: 'OPAQUE-PRIVATE' }]; await f.schedulerSaveTasks();
  assert.equal(fs.readFileSync(f.file, 'utf8'), JSON.stringify(f.schedulerTaskPayload(), null, 2));
  f.state.readFaults = 2; const read = await f.schedulerReadTasksFile(); assert.equal(read.tasks.length, 2); assert.equal(f.state.readFaults, 0);
  f.state.readFaults = 5; const unreadable = await f.schedulerReadTasksFile(); assert.equal(unreadable.unreadable, true); assert.equal(unreadable.code, 'EBUSY');
  const original = fs.readFileSync(f.file); assert.deepEqual(fs.readFileSync(f.file), original);
  fs.writeFileSync(f.file, '{ordinary broken'); assert.equal((await f.schedulerReadTasksFile()).tasks.length, 0);
  assert.equal(fs.readFileSync(f.file + '.corrupt', 'utf8'), '{ordinary broken'); assert.equal(fs.existsSync(f.file), false);
});
const fullAuto = { permissionMode: 'bypass', fullAutoConfirmed: true };
const threadJob = { title: 'Daily', schedule: { kind: 'daily', at: '10:00' }, payload: { kind: 'prompt', text: 'prepare the report' } };
test('full automation needs explicit approval for this thread task and survives save and reload', async () => {
  const f = fixture(), post = patch => f.call('POST','/api/scheduler/tasks',{ ...threadJob, ...patch });
  for (const patch of [{}, { autonomy: { permissionMode:'bypass' } }, { autonomy: { ...fullAuto, fullAutoConfirmed:'true' } },
    { autonomy: { ...fullAuto, permissionMode:'bypassPermissions' } }, { payload: { ...threadJob.payload, autonomy:fullAuto } },
    { autonomy:fullAuto, payload:{kind:'reminder', text:'remember'} }, { autonomy:fullAuto, target:{mode:'new-session',steward:true} }]) {
    const reply = await post(patch);
    assert.equal(reply.ok,true);
    assert.equal(reply.task.autonomy.permissionMode,'');
    assert.equal(reply.task.autonomy.fullAutoConfirmed,undefined);
  }
  const reply = await post({ autonomy:fullAuto, target:{mode:'new-session',fresh:true} });
  assert.deepEqual({ ...reply.task.autonomy },fullAuto);
  const id = reply.task.id;
  f.runtime.loaded = false;
  await f.schedulerLoad();
  const loaded = f.runtime.tasks.find(task => task.id===id);
  assert.deepEqual({ ...loaded.autonomy },fullAuto);
  const snapshot = f.schedulerOccurrenceSnapshot(loaded);
  for (const [global, expected] of [['auto','bypass'],['bypass','bypass'],['plan','plan'],['acceptEdits','acceptEdits'],['default','default'],['unrecognized','default']]) {
    assert.equal(f.schedulerPermissionModeFor(snapshot,{permissionMode:global},loaded),expected);
  }
  const patch = body => f.call('PATCH','/api/scheduler/tasks/'+id,body);
  assert.equal((await patch({title:'Rename'})).task.autonomy.fullAutoConfirmed,true);
  assert.equal((await patch({payload:{kind:'prompt', text:'different'}})).task.autonomy.permissionMode,'');
  assert.equal((await patch({autonomy:fullAuto})).task.autonomy.permissionMode,'bypass');
  assert.equal(f.schedulerPermissionModeFor(snapshot,{permissionMode:'bypass'},loaded),'default','new grant cannot bless older content');
  assert.equal((await patch({target:{mode:'new-session',steward:true},autonomy:fullAuto})).task.autonomy.permissionMode,'');
  await patch({autonomy:fullAuto});
  assert.equal((await patch({target:{mode:'existing-session',sessionId:'elsewhere'}})).task.autonomy.permissionMode,'');
  assert.equal((await patch({autonomy:{permissionMode:'plan',fullAutoConfirmed:true}})).task.autonomy.permissionMode,'plan');
  assert.equal(loaded.autonomy.fullAutoConfirmed,undefined);
});
test('changing the playbook revision or values needs fresh confirmation', async () => {
  const f = fixture(), original = scheduledPlaybook(f,'original'), newer = scheduledPlaybook(f,'newer');
  f.state.playbooks = [original.template];
  const result = await f.call('POST','/api/scheduler/tasks',{...threadJob,autonomy:fullAuto,payload:original.payload});
  assert.equal(result.task.autonomy.fullAutoConfirmed,true);
  const patch = body => f.call('PATCH','/api/scheduler/tasks/'+result.task.id,body);
  assert.equal((await patch({payload:{...original.payload,checks:['revised']}})).task.autonomy.permissionMode,'');
  await patch({autonomy:fullAuto});
  assert.equal((await patch({payload:{...original.payload,values:{...original.payload.values,note:'changed'}}})).task.autonomy.permissionMode,'');
  await patch({autonomy:fullAuto});
  f.state.playbooks = [newer.template];
  assert.equal((await patch({payload:newer.payload})).task.autonomy.permissionMode,'');
});
test('an explicit thread cap revokes the running grant even when its name equals the global mode', async () => {
  const f = fixture();
  f.context.readConfig = async () => ({schedulerEnabledV1:true,permissionMode:'auto'});
  await f.call('POST','/api/scheduler/tasks',{...threadJob,autonomy:fullAuto});
  let revoked;
  f.state.onTurn = async row => {
    f.context.liveSessionPermissionMode = id => id === row.sessionId ? 'auto' : null;
    f.RUYI_EVENTS.emit('session.permission_mode',{sessionId:row.sessionId});
    f.context.liveSessionPermissionMode = () => null;
    try { row.executionAuthority.assertCurrent(); } catch (error) { revoked = error.code; }
    return {ok:true,result:{ok:true}};
  };
  await f.schedulerRunNow(f.runtime.tasks[0]);
  assert.equal(revoked,'SCHEDULER_AUTHORITY_REVOKED');
});
test('an approved schedule respects explicit thread limits, relay scope and revocation during the turn', async () => {
  for (const [target,route,own,expected] of [
    [{mode:'new-session',fresh:true},null,'','bypass'],
    [{mode:'existing-session',sessionId:'chosen'},null,'plan','plan'],
    [{mode:'existing-session',sessionId:'chosen'},null,'auto','auto'],
    [{mode:'existing-session',sessionId:'chosen'},null,'','bypass'],
    [{mode:'new-session'},{sessionId:'redirected'},'','auto'],
    [{mode:'new-session'},{note:'added'},'','auto'],
  ]) {
    const f = fixture();
    f.context.readConfig = async () => ({schedulerEnabledV1:true,permissionMode:'auto'});
    f.context.loadSession = async id => ({id,cwd:f.dir,permissionMode:own});
    f.context.resolvePermissionMode = ({session,config}) => session.permissionMode || config.permissionMode;
    f.context.stewardComposeRelay = (message,note) => message+' '+note;
    const reply = await f.call('POST','/api/scheduler/tasks',{...threadJob,target,autonomy:fullAuto});
    const task = f.runtime.tasks.find(t => t.id === reply.task.id);
    let captured, revoked;
    f.state.onTurn = async row => {
      captured = row;
      await f.call('PATCH','/api/scheduler/tasks/'+task.id,{autonomy:{permissionMode:'plan'}});
      try { await row.executionAuthority.revalidate(); } catch (error) { revoked = error.code; }
      return {ok:true,result:{ok:true}};
    };
    const result = await f.schedulerRunNow(task,route);
    assert.equal(captured?.permissionMode,expected,JSON.stringify({target,route,own,result}));
    assert.equal(revoked,'SCHEDULER_AUTHORITY_REVOKED');
  }
});
test('live PATCH preserves task object identity, server workdir and in-flight ownership', async () => {
  const f = fixture(); const task = await f.prepare(); task.workdir = 'C:\\owned'; task.state.inFlightRunId = 'srun_live'; await f.schedulerSaveTasks();
  const result = await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { title: 'renamed', workdir: 'C:\\foreign' });
  assert.equal(result.ok, true); assert.equal(f.runtime.tasks[0], task); assert.equal(task.title, 'renamed'); assert.equal(task.workdir, 'C:\\owned'); assert.equal(task.state.inFlightRunId, 'srun_live');
});
test('failed HTTP and steward publications roll back live definitions and preserve task identities', async () => {
  const config = { schedulerEnabledV1: true };
  const operations = [
    f => f.call('POST', '/api/scheduler/tasks', { title: 'new', schedule: { kind: 'daily', at: '10:00' }, payload: { kind: 'reminder', text: 'new' } }),
    f => f.call('PATCH', '/api/scheduler/tasks/sch_fixture', { title: 'changed' }),
    f => f.call('DELETE', '/api/scheduler/tasks/sch_fixture'),
    f => f.stewardImplScheduleCreate({ title: 'new', schedule: { kind: 'daily', at: '10:00' }, payload: { kind: 'reminder', text: 'new' } }, {}, config),
    f => f.stewardImplSchedulePause({ id: 'sch_fixture' }, {}, config),
    f => f.stewardImplScheduleDelete({ id: 'sch_fixture' }, {}, config),
  ];
  for (const mutate of operations) {
    const f = fixture(); const task = await f.prepare(), before = fs.readFileSync(f.file), memory = JSON.stringify(f.runtime.tasks), events = f.state.events.length;
    f.state.failSaves = true; await assert.rejects(() => mutate(f), { code: 'ENOSPC' });
    assert.equal(f.runtime.tasks[0], task); assert.equal(JSON.stringify(f.runtime.tasks), memory); assert.deepEqual(fs.readFileSync(f.file), before); assert.equal(f.state.events.length, events); assert.equal(f.state.decisions.length, 0);
    f.state.failSaves = false; assert.equal((await f.call('GET', '/api/scheduler/tasks')).tasks[0].title, task.title);
  }
});
test('a failed registration save restores counters and state before any fire or reminder is published', async () => {
  const f = fixture(); const task = await f.prepare(), before = fs.readFileSync(f.file), memory = JSON.stringify(task), global = JSON.stringify(f.runtime.globalRuns); f.state.failSaves = true;
  await assert.rejects(() => f.schedulerRunNow(task), { code: 'ENOSPC' });
  assert.equal(JSON.stringify(task), memory); assert.equal(JSON.stringify(f.runtime.globalRuns), global); assert.equal(f.runtime.attempts.size, 0); assert.equal(f.runtime.inFlightTaskIds.size, 0);
  assert.deepEqual(fs.readFileSync(f.file), before); assert.equal(fs.existsSync(f.fires), false); assert.equal(f.state.reminders, 0);
});
test('concurrent readers wait for pending publication and receive the rolled-back committed task on failure', async () => {
  const f = fixture(); const task = await f.prepare(), title = task.title, before = fs.readFileSync(f.file);
  const write = f.context.atomicWriteJson; let reached, release;
  const atWrite = new Promise(resolve => { reached = resolve; }), gate = new Promise(resolve => { release = resolve; });
  f.context.atomicWriteJson = async (file, ...args) => {
    if (file === f.file) { reached(); await gate; throw Object.assign(Error('synthetic delayed disk full'), { code: 'ENOSPC' }); }
    return write(file, ...args);
  };
  const patch = f.call('PATCH', '/api/scheduler/tasks/' + task.id, { title: 'UNCOMMITTED TITLE' });
  await atWrite;
  let readSettled = false;
  const reading = f.call('GET', '/api/scheduler/tasks').then(result => { readSettled = true; return result; });
  try {
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(readSettled, false, 'GET must wait while the domain publication remains undecided');
  } finally { release(); }
  await assert.rejects(() => patch, { code: 'ENOSPC' });
  assert.equal((await reading).tasks[0].title, title); assert.equal(f.runtime.tasks[0], task); assert.deepEqual(fs.readFileSync(f.file), before);
});
test('concurrent first-load POSTs cannot publish an old task table over a completed create', async () => {
  const f = fixture(); await f.prepare(); f.runtime.loaded = false;
  const read = f.context.schedulerReadTasksFile; let reads = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  f.context.schedulerReadTasksFile = async () => { const ordinal = ++reads; const result = await read(); if (ordinal === 2) await gate; return result; };
  const body = title => ({ title, schedule: { kind: 'daily', at: '10:00' }, payload: { kind: 'reminder', text: title } });
  const creatingA = f.call('POST', '/api/scheduler/tasks', body('create A'));
  const creatingB = f.call('POST', '/api/scheduler/tasks', body('create B'));
  let createdA;
  try { createdA = await creatingA; } finally { release(); }
  const createdB = await creatingB;
  assert.equal(createdA.ok, true); assert.equal(createdB.ok, true);
  const persisted = JSON.parse(fs.readFileSync(f.file, 'utf8')).tasks.map(task => task.id);
  assert.ok(persisted.includes(createdA.task.id), 'first completed create stays authoritative'); assert.ok(persisted.includes(createdB.task.id)); assert.equal(persisted.length, 3);
});
test('scheduled incomplete answers remain visible as failures in the turn receipt and fire history', async () => {
  // tool_loop / tool_call_limit / budget_guard:被死循环护栏、工具调用上限或回合 token 预算保护停下的回合(09 providerTurnIncompleteReason),
  // 修前不带 incompleteReason、照样记 succeeded;护栏停下的回合自带 errorClass:'tool_loop'。
  for (const incompleteReason of ['content_filter', 'context_exceeded', 'empty_reply', 'output_limit', 'tool_loop', 'tool_call_limit', 'budget_guard']) {
    const f = fixture(), task = await f.prepare('prompt');
    const report = { ok: true, turnSeq: 1, result: { ok: true, incompleteReason, ...(incompleteReason === 'tool_loop' ? { errorClass: 'tool_loop' } : {}) } };
    f.state.onTurn = () => report;
    assert.equal((await f.schedulerRunNow(task)).outcome, 'failed');
    assert.equal(task.state.lastResult, 'failed');
    assert.equal(f.state.turns, 1);
    assert.equal(f.state.meta.stewardLastTurn.ok, false);
    assert.equal(f.state.meta.stewardLastTurn.errorClass, incompleteReason);
    const latest = (await f.schedulerReadFireRows()).at(-1);
    assert.equal(latest.outcome, 'failed');
    assert.equal(latest.error, incompleteReason);
    const classify = f.context.schedulerTurnOutcome;
    assert.equal(classify(report, { quiet: true }).patch.quiet, undefined);
    assert.equal(classify(report, { permissionDenied: 1 }).outcome, 'needs_you');
    assert.equal(classify(report, { queueTimedOut: true }).outcome, 'skipped');
    assert.equal(classify(report, { timedOut: true }).error, 'timeout');
    assert.equal(classify({ ok: true, stopped: true }).error, 'stopped');
    assert.equal(classify({ ok: true, result: { ok: true } }, { quiet: true }).patch.quiet, true);
  }
});
test('incomplete scheduled turns after successful side effects need review: no breaker strike, distinct notice and receipt', async () => {
  const classify = fixture().context.schedulerTurnOutcome;
  // 09 result.effectsApplied(02 turnEffectsApplied)= 回合没正常收尾之前已经成功执行过有副作用的操作。
  // 有 → needs_you + may_have_executed:<原因>;没有 → failed + <原因>(修前口径)。修前两者一律 failed。
  for (const reason of ['empty_reply', 'output_limit', 'context_exceeded', 'content_filter', 'tool_loop', 'tool_call_limit', 'budget_guard']) {
    const extra = reason === 'tool_loop' ? { errorClass: 'tool_loop' } : {};
    const withEffects = classify({ ok: true, turnSeq: 2, result: { ok: true, incompleteReason: reason, effectsApplied: true, ...extra } });
    assert.equal(withEffects.outcome, 'needs_you', reason);
    assert.equal(withEffects.error, 'may_have_executed:' + reason);
    assert.equal(withEffects.patch.ok, false);
    assert.equal(withEffects.patch.errorClass, 'may_have_executed:' + reason, 'the receipt keeps "may have executed" even when the turn carries tool_loop');
    const without = classify({ ok: true, turnSeq: 2, result: { ok: true, incompleteReason: reason, ...extra } });
    assert.deepEqual([without.outcome, without.error, without.patch.errorClass], ['failed', reason, reason]);
  }
  // effectsApplied 只修饰「没有完整答复」:完整回答照旧 succeeded,失败回合照旧 failed;只认字面量 true。
  assert.equal(classify({ ok: true, result: { ok: true, effectsApplied: true } }).outcome, 'succeeded');
  assert.equal(classify({ ok: true, result: { ok: false, errorClass: 'provider_error', effectsApplied: true } }).outcome, 'failed');
  assert.equal(classify({ ok: true, result: { ok: true, incompleteReason: 'empty_reply', effectsApplied: 'yes' } }).outcome, 'failed');
  assert.equal(classify({ ok: true, result: { ok: true, incompleteReason: 'empty_reply', effectsApplied: true } }, { permissionDenied: 1 }).error, 'permission_denied');
  // 等你批准的也一样优先:修前回合自带的 tool_loop 盖过它,管家读到 tool_loop 就可能自己接着做,把已经做过的事再做一遍。
  assert.equal(classify({ ok: true, result: { ok: true, errorClass: 'tool_loop', incompleteReason: 'tool_loop', effectsApplied: true } }, { permissionDenied: 1 }).patch.errorClass, 'permission_denied');
  assert.equal(classify({ ok: true, result: { ok: true } }, { permissionDenied: 1 }).patch.errorClass, 'permission_denied');

  // 真触发:「把日报发给我」—— 发送成功、模型最后只回了推理没有正文。两次真失败之后接三次这样的回合:
  // 全是 needs_you,不计连败、不熔断,每次一个回合(没有任何东西替用户重跑),每次都单独通知且说清「可能已经执行」。
  const f = fixture(), task = await f.prepare('prompt'), notices = [];
  f.SchedulerHooks.onSchedulerNotice = async row => { notices.push(row); };
  f.state.onTurn = () => ({ ok: true, turnSeq: 1, result: { ok: false, errorClass: 'provider_error' } });
  for (let i = 0; i < 2; i++) assert.equal((await f.schedulerRunNow(task)).outcome, 'failed');
  assert.equal(task.state.consecutiveFailures, 2);
  f.state.onTurn = () => ({ ok: true, turnSeq: 1, result: { ok: true, incompleteReason: 'empty_reply', effectsApplied: true } });
  for (let i = 0; i < 3; i++) assert.equal((await f.schedulerRunNow(task)).outcome, 'needs_you');
  assert.equal(f.state.turns, 5);
  assert.equal(task.state.lastResult, 'needs_you');
  assert.equal(task.state.consecutiveFailures, 0, 'needs_you is not a strike (same as the permission needs_you)');
  assert.equal(task.state.enabled, true, 'needs_you never trips the consecutive-failure breaker');
  const rows = (await f.schedulerReadFireRows()).filter(row => row.phase === 'reconciled').slice(-3);
  assert.deepEqual(Array.from(rows, row => [row.outcome, row.error, row.tripped === true]), Array(3).fill(['needs_you', 'may_have_executed:empty_reply', false]));
  assert.equal(f.state.meta.stewardLastTurn.ok, false);
  assert.equal(f.state.meta.stewardLastTurn.errorClass, 'may_have_executed:empty_reply');
  assert.deepEqual(notices.filter(row => row.kind === 'needs_you').map(row => row.reason), Array(3).fill('may_have_executed:empty_reply'));
  assert.equal(notices.some(row => row.kind === 'tripped'), false);
  const text = f.SCHEDULER_NOTICE_TEXT.needs_you;
  assert.match(text('日报', 'may_have_executed:empty_reply'), /可能已经生效/);
  assert.doesNotMatch(text('日报', 'may_have_executed:empty_reply'), /批准/);
  assert.match(text('日报', 'permission_denied'), /批准/);
  assert.match(text('日报'), /批准/);

  // 对照:同样三次空回复但什么都没执行 → 照旧 failed、第三次熔断(修前口径不变)。
  const g = fixture(), plain = await g.prepare('prompt');
  g.state.onTurn = () => ({ ok: true, turnSeq: 1, result: { ok: true, incompleteReason: 'empty_reply' } });
  for (let i = 0; i < 3; i++) assert.equal((await g.schedulerRunNow(plain)).outcome, 'failed');
  assert.equal(plain.state.consecutiveFailures, 3);
  assert.equal(plain.state.enabled, false);
  assert.equal((await g.schedulerReadFireRows()).at(-1).tripped, true);
});
// 管家的 steward_schedule_run_now 要把原因带回给模型:needs_you 有「等你批准」与「操作可能已经执行」两种,只回 outcome 分不出来
// (修前只回 {ok,outcome,task},模型会把后一种说成「要批准」,或者提议再跑一次 —— 把已经发出去的东西再发一遍)。
test('steward run_now reports why a run did not succeed and warns not to re-run a may-have-executed one', async () => {
  const config = { schedulerEnabledV1: true };
  const f = fixture(), task = await f.prepare('prompt');
  task.state.enabled = false; await f.schedulerSaveTasks();   // 暂停中的任务也能手动跑:两句说明都要留着
  f.state.onTurn = () => ({ ok: true, turnSeq: 1, result: { ok: true, incompleteReason: 'empty_reply', effectsApplied: true } });
  const may = await f.stewardImplScheduleRunNow({ id: task.id }, {}, config);
  assert.equal(may.ok, true);
  assert.equal(may.outcome, 'needs_you');
  assert.equal(may.reason, 'may_have_executed:empty_reply', 'the same code as the fires row');
  assert.match(may.note, /可能已经生效/);
  assert.match(may.note, /不要再运行一次/);
  assert.equal(may.wasPaused, true);
  assert.match(may.note, /暂停/);
  assert.equal(f.state.turns, 1, 'run_now ran exactly once; nothing re-ran it');
  // 没有副作用的空回复:照旧 failed,带原因、不带「可能已经执行」的说明。
  f.state.onTurn = () => ({ ok: true, turnSeq: 2, result: { ok: true, incompleteReason: 'empty_reply' } });
  const plain = await f.stewardImplScheduleRunNow({ id: task.id }, {}, config);
  assert.deepEqual([plain.outcome, plain.reason], ['failed', 'empty_reply']);
  assert.doesNotMatch(plain.note || '', /可能已经生效/);
  // 被人停下的(停止键、自己动了鼠标):停下之前可能已经做了一部分,同样不许再跑一遍。
  for (const [turn, reason] of [[{ stoppedByKey: true, result: { ok: false, aborted: true } }, 'desktop_stopped'], [{ desktopRefused: 'desktop_stopped', result: { ok: true } }, 'desktop_stopped'],
    [{ desktopRefused: 'person_took_over', result: { ok: true } }, 'person_took_over']]) {
    f.state.onTurn = () => ({ ok: true, turnSeq: 3, ...turn });
    const halted = await f.stewardImplScheduleRunNow({ id: task.id }, {}, config);
    assert.deepEqual([halted.outcome, halted.reason], ['needs_you', reason]);
    assert.match(halted.note, /先打开这条线程/); assert.match(halted.note, /不要再运行一次/); assert.doesNotMatch(halted.note, /可能已经生效/);
    assert.equal(task.state.consecutiveFailures, 0, 'no strike');
  }
  // 成功:不带 reason。
  f.state.onTurn = () => ({ ok: true, turnSeq: 3, result: { ok: true } });
  const done = await f.stewardImplScheduleRunNow({ id: task.id }, {}, config);
  assert.equal(done.outcome, 'succeeded');
  assert.equal('reason' in done, false);
  assert.doesNotMatch(done.note || '', /可能已经生效/);
});
test('preturn waits for a concurrent failed payload PATCH and sends only the committed model message', async () => {
  const f = fixture(); const task = await f.prepare('prompt'), originalText = task.payload.text;
  const write = f.context.atomicWriteJson; let reached, release, failedPatch;
  const atWrite = new Promise(resolve => { reached = resolve; }), gate = new Promise(resolve => { release = resolve; });
  let gatePatch = false, receivedText = '';
  f.context.atomicWriteJson = async (file, ...args) => {
    if (gatePatch && file === f.file) { reached(); await gate; throw Object.assign(Error('synthetic payload disk full'), { code: 'ENOSPC' }); }
    return write(file, ...args);
  };
  f.state.onAppendFire = async row => {
    if (row.phase !== 'running') return;
    gatePatch = true;
    failedPatch = f.call('PATCH', '/api/scheduler/tasks/' + task.id, { payload: { kind: 'prompt', text: 'UNCOMMITTED MODEL MESSAGE' } }).then(value => ({ value }), error => ({ error }));
    await atWrite;
  };
  f.state.onTurn = row => { receivedText = row.message; return { ok: true, result: { ok: true } }; };
  const running = f.schedulerRunNow(task);
  await atWrite;
  try { await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(f.state.turns, 0, 'model admission waits for the task publication'); }
  finally { gatePatch = false; release(); }
  assert.equal((await failedPatch).error.code, 'ENOSPC');
  assert.equal((await running).outcome, 'succeeded'); assert.equal(receivedText, originalText); assert.equal(task.payload.text, originalText);
});

for (const kind of ['prompt', 'steward', 'playbook']) test('spring clock rollback consumes one scheduled ' + kind, { timeout: 30000 }, async t => {
  const original = process.env.TZ, due = Date.parse('2026-03-08T07:30Z');
  t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
  process.env.TZ = 'America/New_York';
  const f = fixture();
  f.context.__clockNow = due - 3600000;
  const task = kind === 'playbook' ? await createScheduledPlaybook(f) : await f.prepare('prompt');
  if (kind === 'steward') task.target.steward = true;
  const patch = await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { schedule: { kind: 'cron', expr: '30 2 * * *' } });
  assert.equal(Date.parse(patch.task.nextRunAt), due);
  let checks = 0;
  f.SchedulerHooks.stewardLook = async ({ starting }) => { await starting(); checks++; return { outcome: 'succeeded' }; };
  f.state.onAppendFire = row => { if (row.phase === 'dispatched') f.context.__clockNow = due - 30000; };
  for (let pass = 0; pass < 2; pass++) {
    f.context.__clockNow = due;
    await f.schedulerTick();
    while (f.runtime.inFlightTaskIds.size && !t.signal.aborted) await new Promise(resolve => setImmediate(resolve));
    if (pass === 0) assert.equal(f.context.__clockNow, due - 30000);
  }
  assert.deepEqual([checks, f.state.turns], kind === 'steward' ? [1, 0] : [0, 1]);
  assert.equal(task.state.nextFireAt, '2026-03-09T06:30:00.000Z');
  const fires = (await f.schedulerReadFireRows()).filter(row => row.phase === 'reconciled');
  assert.deepEqual(Array.from(fires, row => [row.dueAt, row.outcome]), [[new Date(due).toISOString(), 'succeeded']]);
});

for (const kind of ['once', 'daily', 'rename', 'cron', 'same due']) test('clock rollback during a prompt preserves the next run after PATCH: ' + kind, async () => {
  const f = fixture(), task = await f.prepare('prompt'), url = '/api/scheduler/tasks/' + task.id;
  const date = '2026-10-24', due = Date.parse(date + 'T10:00Z'), earlier = date + 'T09:55:00.000Z';
  const plan = (kind, at) => ({ kind, at, tz: 'UTC', ...(kind === 'once' ? { date } : {}) });
  await f.call('PATCH', url, { schedule: plan('daily', '10:00') });
  f.context.__clockNow = due;
  let patched;
  f.state.onTurn = async () => {
    f.context.__clockNow = due - 600000;
    const schedule = kind === 'cron' ? { kind, expr: '51,55 9 * * *', tz: 'UTC' }
      : kind === 'same due' ? { kind: 'cron', expr: '0 10 * * *', tz: 'UTC' } : plan(kind, '09:55');
    patched = await f.call('PATCH', url, kind === 'rename' ? { title: 'renamed' } : { schedule });
    f.context.__clockNow += kind === 'cron' ? 90000 : 60000;
    return { ok: true, result: { ok: true } };
  };
  assert.equal(await f.schedulerFireOnce(task, 'ontime', due), 'succeeded');
  const sameDue = kind === 'rename' || kind === 'same due';
  assert.equal(patched.task.nextRunAt, sameDue ? new Date(due).toISOString() : kind === 'cron' ? date + 'T09:51:00.000Z' : earlier);
  const expected = sameDue ? '2026-10-25T10:00:00.000Z' : earlier;
  assert.equal(task.state.nextFireAt, expected);
  f.runtime.loaded = false;
  await f.schedulerLoad();
  assert.equal(f.runtime.tasks[0].state.nextFireAt, expected);
});

test('a completed one-time reminder stays empty on reload, a missing time is recalculated', async () => {
  const f = fixture(), task = await f.prepare(), due = Date.parse('2026-10-24T10:00Z');
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { schedule: { kind: 'once', date: '2026-10-24', at: '10:00', tz: 'UTC' } });
  f.context.__clockNow = due;
  f.SchedulerHooks.onReminderDue = () => { f.context.__clockNow -= 540000; };
  assert.equal(await f.schedulerFireOnce(task, 'ontime', due), 'succeeded');
  assert.equal(task.state.nextFireAt, '');
  f.context.__clockNow += 60000;
  f.runtime.loaded = false;
  await f.schedulerLoad();
  assert.equal(f.runtime.tasks[0].state.nextFireAt, '');
  delete f.runtime.tasks[0].state.nextFireAt;
  await f.schedulerSaveTasks();
  f.runtime.loaded = false;
  await f.schedulerLoad();
  assert.equal(f.runtime.tasks[0].state.nextFireAt, new Date(due).toISOString());
});

for (const via of ['PATCH', 'steward']) test('resume after rollback keeps a completed one-time reminder empty via ' + via, async () => {
  const f = fixture(), task = await f.prepare(), url = '/api/scheduler/tasks/' + task.id;
  const schedule = { kind: 'once', date: '2026-10-24', at: '10:00', tz: 'UTC' };
  await f.call('PATCH', url, { schedule });
  f.context.__clockNow = Date.parse('2026-10-24T10:00Z');
  assert.equal(await f.schedulerFireOnce(task, 'ontime', f.context.__clockNow), 'succeeded');
  assert.equal(task.state.nextFireAt, '');
  f.context.__clockNow -= 9 * 60000;
  for (const enabled of [false, true]) {
    const tool = enabled ? f.stewardImplScheduleResume : f.stewardImplSchedulePause;
    const result = via === 'PATCH' ? await f.call('PATCH', url, { enabled }) : await tool({ id: task.id }, {}, { schedulerEnabledV1: true });
    assert.equal(result.task.enabled, enabled);
    assert.equal(result.task.nextRunAt, '');
  }
  await f.call('PATCH', url, { enabled: false });
  const edited = await f.call('PATCH', url, { enabled: true, schedule: { ...schedule, at: '09:55' } });
  assert.equal(edited.task.nextRunAt, '2026-10-24T09:55:00.000Z');
});

for (const kind of ['daily', 'weekly']) test('local Nuuk ' + kind + ' keeps Saturday across midnight', async t => {
  const original = process.env.TZ;
  t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
  process.env.TZ = 'America/Nuuk';
  const f = fixture(), schedule = { kind, at: '23:30', ...(kind === 'weekly' ? { days: [6] } : {}) };
  f.context.__clockNow = Date.parse('2026-03-29T01:01Z');
  const preview = await f.call('POST', '/api/scheduler/tasks/preview', { title: kind, schedule, payload: { kind: 'reminder', text: kind } });
  assert.equal(preview.times[0], '2026-03-29T01:30:00.000Z');
  assert.equal(preview.times[1], kind === 'weekly' ? '2026-04-05T00:30:00.000Z' : '2026-03-30T00:30:00.000Z');
});

test('a Saturday cron in Nuuk keeps its shifted run across midnight and reload', async () => {
  const f = fixture(), task = await f.prepare(), schedule = { kind: 'cron', expr: '30 23 * * 6', tz: 'America/Nuuk' };
  const due = Date.parse('2026-03-29T01:30Z');
  f.context.__clockNow = Date.parse('2026-03-29T00:59Z');
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { schedule });
  assert.equal(Date.parse(task.state.nextFireAt), due);
  f.context.__clockNow += 120000;
  f.runtime.loaded = false;
  await f.schedulerLoad();
  assert.equal(f.nextFireAt(schedule, f.context.__clockNow), Date.parse(f.runtime.tasks[0].state.nextFireAt));
  assert.equal(f.nextFireAt({ ...schedule, expr: '0,30 0,23 * * *' }, due - 1801000), due - 1800000);
  assert.equal(f.nextFireAt(schedule, due), Date.parse('2026-04-05T00:30Z'));
});

test('queued HTTP PATCH merges the state committed by an earlier real fire registration inside the task owner', async () => {
  const f = fixture(); const task = await f.prepare('prompt');
  let bodyReached, bodyRelease, blockerReached, blockerRelease, patchQueued, turnReached, turnRelease;
  const atBody = new Promise(resolve => { bodyReached = resolve; }), bodyGate = new Promise(resolve => { bodyRelease = resolve; });
  const atBlocker = new Promise(resolve => { blockerReached = resolve; }), blockerGate = new Promise(resolve => { blockerRelease = resolve; });
  const atPatchQueue = new Promise(resolve => { patchQueued = resolve; });
  const atTurn = new Promise(resolve => { turnReached = resolve; }), turnGate = new Promise(resolve => { turnRelease = resolve; });
  f.state.onTurn = async () => { turnReached(); await turnGate; return { ok: true, result: { ok: true } }; };
  const patch = f.call('PATCH', '/api/scheduler/tasks/' + task.id, { title: 'queued live title', workdir: 'C:\\foreign' }, async () => { bodyReached(); await bodyGate; });
  await atBody;
  const blocker = f.schedulerTaskAdmission(async operation => { blockerReached(); await blockerGate; await f.schedulerSaveTasks(operation); });
  await atBlocker;
  const admission = f.context.schedulerTaskAdmission; let admissions = 0;
  f.context.schedulerTaskAdmission = (...args) => { const result = admission(...args); if (++admissions === 2) patchQueued(); return result; };
  const firing = f.schedulerRunNow(task);
  bodyRelease(); await atPatchQueue; blockerRelease(); await blocker;
  const patched = await patch; await atTurn;
  try {
    assert.equal(patched.ok, true); assert.equal(f.runtime.tasks[0], task); assert.ok(task.state.inFlightRunId, 'PATCH retains the actual registered run identity');
    assert.equal(task.state.runsToday.count, 1); assert.equal(f.runtime.globalRuns.count, 1);
    const persisted = (await f.schedulerReadTasksFile()).tasks[0];
    assert.equal(persisted.state.inFlightRunId, task.state.inFlightRunId); assert.equal(persisted.state.runsToday.count, 1); assert.equal(task.workdir || '', '');
  } finally { turnRelease(); }
  assert.equal((await firing).outcome, 'succeeded'); assert.equal(task.state.inFlightRunId, ''); assert.equal(f.state.turns, 1);
});
test('queued pause observes the actual fire trip and cannot publish a stale undo that re-enables the task', async () => {
  const f = fixture(); const task = await f.prepare('prompt'); task.state.consecutiveFailures = 2; await f.schedulerSaveTasks();
  let turnReached, turnRelease, loadReached, loadRelease, blockerReached, blockerRelease, reconcileQueued, pauseQueued;
  const atTurn = new Promise(resolve => { turnReached = resolve; }), turnGate = new Promise(resolve => { turnRelease = resolve; });
  const atLoad = new Promise(resolve => { loadReached = resolve; }), loadGate = new Promise(resolve => { loadRelease = resolve; });
  const atBlocker = new Promise(resolve => { blockerReached = resolve; }), blockerGate = new Promise(resolve => { blockerRelease = resolve; });
  const atReconcile = new Promise(resolve => { reconcileQueued = resolve; }), atPause = new Promise(resolve => { pauseQueued = resolve; });
  f.state.onTurn = async () => { turnReached(); await turnGate; return { ok: false, result: { ok: false } }; };
  const firing = f.schedulerRunNow(task); await atTurn;
  const load = f.context.schedulerToolLoad;
  f.context.schedulerToolLoad = async () => { const value = await load(); loadReached(); await loadGate; return value; };
  const pausing = f.stewardImplSchedulePause({ id: task.id }, {}, { schedulerEnabledV1: true }); await atLoad;
  const blocker = f.schedulerTaskAdmission(async operation => { blockerReached(); await blockerGate; await f.schedulerSaveTasks(operation); }); await atBlocker;
  const admission = f.context.schedulerTaskAdmission; let admissions = 0;
  f.context.schedulerTaskAdmission = (...args) => { const result = admission(...args); if (++admissions === 1) reconcileQueued(); else if (admissions === 2) pauseQueued(); return result; };
  turnRelease(); await atReconcile; loadRelease(); await atPause; blockerRelease(); await blocker;
  assert.equal((await firing).outcome, 'failed'); const paused = await pausing;
  assert.equal(paused.unchanged, true, 'pause reads the committed trip rather than its pre-queue enabled state');
  assert.equal(task.state.enabled, false); assert.equal(task.state.consecutiveFailures, 3); assert.equal(task.revision, 0);
  assert.equal(f.state.decisions.length, 0, 'no stale undo may reverse the completed safety trip');
});
test('queued automatic registration rechecks a committed pause, due or missed policy before any fire effects', async () => {
  const calendarEdit = { schedule: { kind: 'daily', at: '11:00', tz: 'UTC' } };
  const cases = [['ontime', { enabled: false }], ['ontime', calendarEdit], ['late', { enabled: false }], ['late', calendarEdit],
    ['late', { policy: { onMissed: 'skip' } }]];
  for (const [mode, patchBody] of cases) {
    const f = fixture();
    const task = mode === 'late' && patchBody.enabled !== false ? await createScheduledPlaybook(f) : await f.prepare();
    const due = Date.parse(task.state.nextFireAt);
    if (mode === 'late') {
      f.context.__clockNow = due + 6 * 60000;
      assert.equal(task.policy.onMissed, 'run-once-late');
      assert.ok(task.policy.graceMinutes >= 6);
      assert.equal(task.state.queuedOccurrence, undefined, 'only a warm late selection may be invalidated by the edit');
    }
    let bodyReached, bodyRelease, blockerReached, blockerRelease, patchQueued;
    const atBody = new Promise(resolve => { bodyReached = resolve; }), bodyGate = new Promise(resolve => { bodyRelease = resolve; });
    const atBlocker = new Promise(resolve => { blockerReached = resolve; }), blockerGate = new Promise(resolve => { blockerRelease = resolve; });
    const atPatch = new Promise(resolve => { patchQueued = resolve; });
    const patch = f.call('PATCH', '/api/scheduler/tasks/' + task.id, patchBody, async () => { bodyReached(); await bodyGate; }); await atBody;
    const blocker = f.schedulerTaskAdmission(async operation => { blockerReached(); await blockerGate; await f.schedulerSaveTasks(operation); }); await atBlocker;
    const admission = f.context.schedulerTaskAdmission;
    f.context.schedulerTaskAdmission = (...args) => { const result = admission(...args); patchQueued(); return result; };
    bodyRelease(); await atPatch;
    const automatic = f.schedulerFireOnce(task, mode, due); blockerRelease(); await blocker; assert.equal((await patch).ok, true);
    assert.equal(await automatic, 'skipped', mode + ' selection after ' + JSON.stringify(patchBody));
    assert.equal(f.state.reminders, 0); assert.equal(f.state.turns, 0); assert.equal(fs.existsSync(f.fires), false);
    assert.equal(task.state.inFlightRunId, ''); assert.equal(f.runtime.globalRuns.count, 0); assert.equal(f.runtime.attempts.size, 0);
  }
});
for (const edited of ['missed', 'later']) {
  test('tick cannot consume a calendar-edited ' + edited + ' due across a missed-skip admission', async () => {
    const f = fixture(), missed = await f.prepare(), later = await createScheduledPlaybook(f);
    const now = f.context.__clockNow, missedDue = new Date(now - 10 * 60000).toISOString();
    missed.state.nextFireAt = missedDue;
    missed.policy.onMissed = 'skip';
    later.state.nextFireAt = new Date(now - 1000).toISOString();
    await f.schedulerSaveTasks();
    const task = edited === 'missed' ? missed : later;
    let bodyReached, releaseBody, preflightReached, releasePreflight, patchQueued;
    const atBody = new Promise(resolve => { bodyReached = resolve; });
    const bodyGate = new Promise(resolve => { releaseBody = resolve; });
    const atPreflight = new Promise(resolve => { preflightReached = resolve; });
    const preflightGate = new Promise(resolve => { releasePreflight = resolve; });
    const atPatch = new Promise(resolve => { patchQueued = resolve; });
    const patch = f.call('PATCH', '/api/scheduler/tasks/' + task.id,
      { schedule: { kind: 'daily', at: '14:00', tz: 'UTC' } }, async () => { bodyReached(); await bodyGate; });
    await atBody;
    const admission = f.context.schedulerTaskAdmission, fire = f.context.schedulerFireOnce;
    const fired = [];
    let calls = 0;
    f.context.schedulerTaskAdmission = (work, growth) => {
      const call = ++calls;
      const result = admission(call === 1 ? async operation => {
        const value = await work(operation);
        preflightReached();
        await preflightGate;
        return value;
      } : work, growth);
      if (call === 2) patchQueued();
      return result;
    };
    f.context.schedulerFireOnce = (...args) => {
      const result = fire(...args);
      fired.push(result);
      return result;
    };
    const ticking = f.schedulerTick();
    await atPreflight;
    releaseBody();
    await atPatch;
    releasePreflight();
    assert.equal((await patch).ok, true);
    await ticking;
    await Promise.all(fired);
    const rows = await f.schedulerReadFireRows();
    assert.equal(task.state.nextFireAt, '2026-10-23T14:00:00.000Z');
    assert.equal(rows.filter(row => row.taskId === task.id).length, 0, edited + ' calendar edit produced no stale fire');
    if (edited === 'later') {
      assert.ok(rows.some(row => row.taskId === missed.id && row.dueAt === missedDue && row.outcome === 'skipped'));
      assert.equal(f.state.turns, 0);
    } else {
      assert.equal(f.state.turns, 1);
    }
  });
}
test('manual execution keeps explicit paused-task semantics and late recovery may use its consumed due', async () => {
  const manual = fixture(); const task = await manual.prepare(); task.state.enabled = false; await manual.schedulerSaveTasks();
  assert.equal((await manual.schedulerRunNow(task)).outcome, 'succeeded'); assert.equal(manual.state.reminders, 1);
  const late = fixture(); const lateTask = await late.prepare(), due = Date.parse(lateTask.state.nextFireAt) - 60000;
  assert.equal(await late.schedulerFireOnce(lateTask, 'late', due, true), 'succeeded'); assert.equal(late.state.reminders, 1);
});
test('scheduler storage failures retain stable codes and existing statuses through the actual sendError transport', async () => {
  const { functionBlock } = require(path.join(repo, 'dev-harness/lib/source-slice'));
  const boot = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/00-boot.js'), 'utf8');
  const config = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/src/01-config.js'), 'utf8');
  const responses = [];
  const transport = vm.runInNewContext(['normalizeApiErrorPayload', 'json', 'apiFailure'].map(name => functionBlock(boot, name)).join('\n') + '\n'
    + functionBlock(config, 'sendError') + '\n({sendError});', { send: (_res, value) => responses.push(value) });
  const f = fixture(); await f.prepare();
  const failures = [f.context.schedulerStorageFailure('tasks_limit')];
  fs.writeFileSync(f.file, maker.chunked(fs.readFileSync(f.file, 'utf8'), { purpose: 'task', scopeId: 'scheduler', recordId: 'scheduler-tasks' }));
  try { await f.call('DELETE', '/api/scheduler/tasks/sch_fixture'); assert.fail('must refuse sealed downgrade'); } catch (error) { failures.push(error); }
  assert.equal(failures[0].code, 'work_data.scheduler_tasks_limit'); assert.match(failures[1].code, /^work_data_/); assert.equal(failures.length, 2);
  for (const error of failures) {
    transport.sendError({}, error); const response = responses.at(-1);
    assert.equal(response.status, 503); assert.equal(JSON.parse(response.body).error.code, error.code);
  }
});

test('a fire row keeps the exact JSON bytes of the others, valid rows, and the repair of a half last row', async () => {
  const f = fixture(); await f.prepare();
  const old = { seq: 8, phase: 'registered', occurrenceKey: 'old', opaque: '原文😀' };
  const prefix = JSON.stringify(old) + '\nBROKEN\n\n'; fs.writeFileSync(f.fires, prefix + '{torn'); f.runtime.fireSeq = 8;
  const row = await f.schedulerAppendFire({ phase: 'reconciled', outcome: 'succeeded', occurrenceKey: 'new' });
  assert.equal(fs.readFileSync(f.fires, 'utf8'), prefix + JSON.stringify(row) + '\n');
  assert.deepEqual(Array.from(await f.schedulerReadFireRows(), row => row.seq), [8, 9]);
});
test('fire failure after a real reminder keeps inFlight and cold recovery records unknown without another reminder', async () => {
  const f = fixture(); const task = await f.prepare();
  f.SchedulerHooks.onReminderDue = async () => {
    f.state.reminders++; f.state.cleanFires = fs.readFileSync(f.fires);
    fs.appendFileSync(f.fires, maker.row('{"seq":9}', { purpose: 'task', scopeId: 'scheduler-global', recordId: 'scheduler-fires:9', seq: 9 }));   // nobody can open this row
  };
  await assert.rejects(() => f.schedulerRunNow(task), privateError); assert.equal(f.state.reminders, 1); assert.ok(task.state.inFlightRunId);
  const head = fs.readFileSync(f.file); await assert.rejects(() => f.schedulerRecover(), privateError); assert.deepEqual(fs.readFileSync(f.file), head);
  fs.writeFileSync(f.fires, f.state.cleanFires); f.runtime.loaded = false;
  const rows = await f.schedulerLoad(); await f.schedulerRecover(rows);
  assert.equal(f.state.reminders, 1); assert.equal(f.runtime.tasks[0].state.lastResult, 'unknown'); assert.equal((await f.schedulerReadFireRows()).at(-1).outcome, 'unknown');
});

function scheduledPlaybook(f, suffix = 'old') {
  const template = f.normalizePlaybook({ id: 'pb_schedule', title: '认可做法 ' + suffix,
    inputs: [{ key: 'material', label: '材料', type: 'file', required: true }, { key: 'note', label: '说明', type: 'text' }],
    promptTemplate: 'Read {material}; ' + suffix + '; note: {note}', requires: [] });
  return { template, payload: { kind: 'playbook', playbookId: template.id, revision: template.revision,
    values: { material: 'C:/owned/' + suffix + '.txt', note: '{material} remains literal' }, checks: ['本次材料必须重新计算 ' + suffix] } };
}
async function createScheduledPlaybook(f, suffix = 'old') {
  const row = scheduledPlaybook(f, suffix); f.state.playbooks = [row.template];
  const result = await f.call('POST', '/api/scheduler/tasks', { title: '定时核对', schedule: { kind: 'daily', at: '09:00', tz: 'UTC' },
    payload: row.payload, target: { mode: 'existing-session', sessionId: 'original_session' } });
  assert.equal(result.ok, true); return f.runtime.tasks.find(task => task.id === result.task.id);
}
test('Playbook content revision binds types, required fields and checks; forged template/text is ignored at admission', async () => {
  const f = fixture(), row = scheduledPlaybook(f); f.state.playbooks = [row.template];
  assert.match(row.template.revision, /^[a-f0-9]{64}$/);
  assert.notEqual(f.normalizePlaybook({ ...row.template, inputs: row.template.inputs.map(input => ({ ...input, required: true })) }).revision, row.template.revision);
  const body = { title: '预览', schedule: { kind: 'daily', at: '09:00', tz: 'UTC' }, payload: row.payload };
  const preview = await f.call('POST', '/api/scheduler/tasks/preview', body);
  assert.equal(preview.ok, true); assert.equal(preview.times.length, 5); assert.equal(f.runtime.tasks.length, 0);
  assert.equal(fs.existsSync(f.fires), false);
  for (const payload of [{ ...row.payload, revision: '0'.repeat(64) }, { ...row.payload, values: { material: '' } },
    { ...row.payload, values: { material: 13 } }, { ...row.payload, values: { material: 'relative.txt' } },
    { ...row.payload, values: { ...row.payload.values, guessed: 'x' } }, { ...row.payload, checks: [] }]) {
    const invalid = await f.call('POST', '/api/scheduler/tasks', { ...body, payload });
    assert.equal(invalid.ok, false); assert.equal(f.runtime.tasks.length, 0);
  }
  const created = await f.call('POST', '/api/scheduler/tasks', { ...body, payload: { ...row.payload, template: { ...row.template, promptTemplate: 'FORGED' }, text: 'FORGED' },
    state: { inFlightSnapshot: { bad: true }, queuedOccurrence: { bad: true } } });
  assert.equal(created.ok, true); assert.equal(created.task.payload.text.includes('FORGED'), false);
  assert.match(created.task.payload.text, /\{material\} remains literal/); assert.match(created.task.payload.text, /验收条件/);
  assert.equal(created.task.state.queuedOccurrence, undefined);
});
test('IANA time zones share preview/execution calendar: DST gap, fold once, monthly clamp, cron and invalid-zone refusal', () => {
  const f = fixture(), next = (plan, from) => new Date(f.nextFireAt(plan, Date.parse(from))).toISOString();
  assert.equal(next({ kind: 'daily', at: '02:30', tz: 'America/New_York' }, '2026-03-08T00:00:00Z'), '2026-03-08T07:30:00.000Z');
  const fold = { kind: 'daily', at: '01:30', tz: 'America/New_York' };
  assert.equal(next(fold, '2026-11-01T00:00:00Z'), '2026-11-01T05:30:00.000Z');
  assert.equal(next(fold, '2026-11-01T05:30:00Z'), '2026-11-02T06:30:00.000Z');
  assert.equal(next({ kind: 'monthly', at: '09:00', dayOfMonth: 31, tz: 'Asia/Shanghai' }, '2028-01-31T02:00:00Z'), '2028-02-29T01:00:00.000Z');
  assert.equal(next({ kind: 'cron', expr: '0 9 * * 1-5', tz: 'Asia/Tokyo' }, '2026-10-23T01:00:00Z'), '2026-10-26T00:00:00.000Z');
  assert.equal(next({ kind: 'once', date: '2036-12-31', at: '09:00', tz: 'Asia/Shanghai' }, '2026-10-23T01:00:00Z'), '2036-12-31T01:00:00.000Z');
  const invalid = f.normalizeSchedulerTask({ title: 'x', schedule: { kind: 'daily', at: '09:00', tz: 'Not/AZone' }, payload: { kind: 'prompt', text: 'x' } }, 0);
  assert.equal(invalid.code, 'invalid_timezone');
});
test('editing a library never rewrites a saved schedule; editing future inputs preserves an active execution snapshot', async () => {
  const f = fixture(), task = await createScheduledPlaybook(f), due = Date.parse(task.state.nextFireAt);
  const originalRevision = task.payload.revision, newer = scheduledPlaybook(f, 'new'); f.state.playbooks = [newer.template];
  let release, arrived;
  const held = new Promise(resolve => { arrived = resolve; });
  f.state.onAppendFire = row => row.phase === 'dispatched' ? new Promise(resolve => { release = resolve; arrived(); }) : null;
  let observed; f.state.onTurn = async row => { observed = row; return { ok: true, result: { ok: true } }; };
  const firing = f.schedulerFireOnce(task, 'ontime', due);
  await held;
  const disk = JSON.parse(fs.readFileSync(f.file, 'utf8'));
  assert.equal(disk.tasks[0].state.inFlightSnapshot.payload.revision, originalRevision);
  assert.equal(disk.tasks[0].state.inFlightSnapshot.target.sessionId, 'original_session');
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { payload: newer.payload, target: { mode: 'existing-session', sessionId: 'future_session' }, autonomy: { permissionMode: 'plan' } });
  release(); assert.equal(await firing, 'succeeded');
  assert.match(observed.message, /old\.txt/); assert.doesNotMatch(observed.message, /new\.txt/);
  assert.equal(observed.sessionId, 'original_session'); assert.equal(observed.requestMeta.playbookRevision, originalRevision);
  assert.equal(task.payload.revision, newer.template.revision); assert.equal(task.state.inFlightSnapshot, undefined);
  const rows = await f.schedulerReadFireRows();
  assert.ok(rows.filter(row => row.runId).every(row => row.snapshot.payload.revision === originalRevision));
  assert.equal(await f.schedulerFireOnce(task, 'late', due), 'skipped'); assert.equal(f.state.turns, 1);
});
test('missed queued occurrence survives edits, pause and a cold reload with its original inputs and target', async () => {
  const f = fixture(), task = await createScheduledPlaybook(f), due = Date.parse(task.state.nextFireAt);
  f.context.__clockNow = due + 60000; f.runtime.loadedFromDisk = new Set([task.id]);
  await f.schedulerRecover([]);
  assert.equal(task.state.queuedOccurrence.snapshot.payload.revision, task.payload.revision);
  const newer = scheduledPlaybook(f, 'new'); f.state.playbooks = [newer.template];
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { enabled: false, payload: newer.payload, target: { mode: 'new-session' } });
  await f.schedulerTick(); assert.equal(f.state.turns, 0); assert.equal(f.runtime.lateQueue.length, 1);
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { enabled: true });
  f.runtime.loaded = false; f.runtime.lateQueue = [];
  const fires = await f.schedulerLoad(); await f.schedulerRecover(fires);
  const loaded = f.runtime.tasks[0];
  assert.equal(f.runtime.lateQueue.length, 1); assert.match(loaded.state.queuedOccurrence.snapshot.payload.text, /old\.txt/);
  let observed; f.state.onTurn = async row => { observed = row; return { ok: true, result: { ok: true } }; };
  assert.equal(await f.schedulerFireOnce(loaded, 'late', due), 'succeeded');
  assert.equal(observed.sessionId, 'original_session'); assert.match(observed.message, /old\.txt/);
  assert.equal(loaded.state.queuedOccurrence, undefined); assert.equal(loaded.payload.revision, newer.template.revision);
});
test('a registered-only crash of a Playbook closes as not_started and catches up once with the registered revision', async () => {
  const f = fixture();
  const task = await createScheduledPlaybook(f), due = Date.parse(task.state.nextFireAt), revision = task.payload.revision;
  f.state.onAppendFire = row => { if (row.phase === 'registered') throw Object.assign(Error('synthetic interrupted commit boundary'), { code: 'work_data.test_interrupt' }); };
  await assert.rejects(() => f.schedulerFireOnce(task, 'ontime', due), privateError);
  assert.equal(f.state.turns, 0); assert.ok(task.state.inFlightRunId);
  const newer = scheduledPlaybook(f, 'new'); f.state.playbooks = [newer.template];
  await f.call('PATCH', '/api/scheduler/tasks/' + task.id, { payload: newer.payload });
  f.state.onAppendFire = null; f.runtime.loaded = false; f.context.__clockNow = due + 300000;
  const fires = await f.schedulerLoad(); await f.schedulerRecover(fires);
  const loaded = f.runtime.tasks[0], rows = await f.schedulerReadFireRows();
  assert.deepEqual([loaded.state.lastResult, rows.at(-1).outcome, rows.at(-1).error], ['skipped', 'skipped', 'not_started']);
  assert.equal(rows.at(-1).snapshot.payload.revision, revision); assert.equal(f.state.turns, 0);
  assert.equal(loaded.state.queuedOccurrence.snapshot.payload.revision, revision, 'the catch-up runs the revision that was registered, not the edited one');
  assert.equal(await f.schedulerFireOnce(loaded, 'late', due, true), 'succeeded'); assert.equal(f.state.turns, 1);
  assert.equal(await f.schedulerFireOnce(loaded, 'late', due, true), 'skipped'); assert.equal(f.state.turns, 1, 'only once');
});

test('the first durable task registration preserves occurrence identity when the fire append never happens', async () => {
  const f = fixture(), task = await createScheduledPlaybook(f), due = Date.parse(task.state.nextFireAt);
  f.state.failBeforeRegistered = true;
  await assert.rejects(() => f.schedulerFireOnce(task, 'ontime', due), privateError);
  assert.equal(task.state.inFlightSnapshot.occurrence.key, f.occurrenceKey(task.id, due));
  f.state.failBeforeRegistered = false; f.context.__clockNow = due + 300000; f.runtime.loaded = false;
  const rows = await f.schedulerLoad(); await f.schedulerRecover(rows);
  const recovered = (await f.schedulerReadFireRows()).at(-1);
  assert.equal(recovered.occurrenceKey, f.occurrenceKey(task.id, due)); assert.equal(recovered.dueAt, new Date(due).toISOString());
  assert.equal(recovered.outcome, 'unknown'); assert.equal(f.state.turns, 0);
});
test('successful no-change Playbook turns are quiet; actual turn-summary changes and failures remain observable', async () => {
  const f = fixture(), task = await createScheduledPlaybook(f);
  await f.schedulerRunNow(task); assert.equal(f.state.meta.stewardLastTurn.quiet, true);
  f.state.onTurn = async row => { row.onEvent({ type: 'turn_summary', filesChanged: [{ path: 'actual-report.md' }] }); return { ok: true, result: { ok: true } }; };
  await f.schedulerRunNow(task); assert.equal(f.state.meta.stewardLastTurn.quiet, undefined);
  f.state.onTurn = async () => ({ ok: true, result: { ok: false, errorClass: 'source_missing' } });
  await f.schedulerRunNow(task); assert.equal(f.state.meta.stewardLastTurn.quiet, undefined); assert.equal(task.state.lastResult, 'failed');
});

test('quiet success survives the actual session metadata whitelist and inbox projection; failures and newer turns are never hidden', () => {
  const sessionSource = fs.readFileSync(path.join(candidate, '02-session-store.js'), 'utf8');
  const inboxSource = fs.readFileSync(path.join(candidate, '13i-steward-inbox.js'), 'utf8');
  const coreSource = fs.readFileSync(path.join(candidate, '06i-steward-core.js'), 'utf8');
  const context = vm.createContext({ stewardSanitizeText: value => String(value) });
  const source = ['STEWARD_EVENT_KINDS', 'STEWARD_SOURCE_EVENT_MAP', 'STEWARD_SUMMARY_CHARS'].map(name => constBlock(inboxSource, name)).join('\n') + '\n'
    + ['stewardResolveMissionResultKind', 'stewardResolveRunEndKind', 'stewardResolveNodeSettledKind', 'stewardResolveSessionTurnKind'].map(name => functionBlock(inboxSource, name)).join('\n') + '\n'
    + constBlock(inboxSource, 'STEWARD_KIND_RESOLVERS') + '\n'
    + ['stewardKindFor', 'stewardClipSummary', 'stewardIsoAt', 'stewardNormalizeSessionTurn'].map(name => functionBlock(inboxSource, name)).join('\n') + '\n'
    + functionBlock(coreSource, 'stewardCoveringLastTurn') + '\n' + functionBlock(sessionSource, 'sessionSchedulerTurnReceipt') + '\n' + functionBlock(sessionSource, 'applySessionMetaPatch');
  const api = vm.runInContext(source + '\n({applySessionMetaPatch, stewardNormalizeSessionTurn});', context);
  const head = { id: 'sess_quiet' }; api.applySessionMetaPatch(head, { stewardLastTurn: { seq: 1, ok: true, quiet: true } });
  assert.equal(head.stewardLastTurn.quiet, true); assert.equal(api.stewardNormalizeSessionTurn(head.id, head.id, head, 1), null);
  head.stewardLastTurn.ok = false; assert.equal(api.stewardNormalizeSessionTurn(head.id, head.id, head, 1).kind, 'failed');
  assert.equal(api.stewardNormalizeSessionTurn(head.id, head.id, head, 2).kind, 'done');
});
