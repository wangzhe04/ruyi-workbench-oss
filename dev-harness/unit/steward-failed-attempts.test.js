'use strict';
// Plan 170, item 4 (the part in 13q): while the model cannot be reached, the attempts of the steward leave nothing in the conversation, do
// not use up the turns of the hour, and come at growing distances of ten minutes at most.
//
// Why the old code is red: 13q stewardRunClaimedTurn counted a turn before it was run (`turns.push`) and left what 09 had written - the
// note of the inbox and the answer "[... request failed]" - in steward.messages.ndjson and in the history for the model ([1] [2]);
// stewardInboxRetryDelay ended at 60 000 ms, and every new event started an attempt five seconds later, whatever the pause was ([4]).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const world = require('../lib/steward-restart-world');
let app, id;
before(async () => { await world.open({ permissionMode: 'auto' }); app = await world.start(); id = await world.thread(app, '盯着的线程'); });
after(() => world.close());
beforeEach(() => { world.down = false; world.answer = null; const rt = app.stewardRunnerRuntime; rt.queue = []; rt.retryAt = 0; clearTimeout(rt.debounceTimer); rt.debounceTimer = null; rt.debounceMs = -1; });
const talk = end => { const file = path.join(world.HOME, 'sessions', 'steward.' + end + '.ndjson'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; };
const lines = () => talk('messages').split('\n').filter(Boolean).length;
const thenGone = (tool, args) => req => req.messages.at(-1).role === 'tool' ? { status: 401, json: { error: { message: 'down' } } } : toolCallFrames(tool, args, 'call_' + tool);
const event = (inboxSeq, more = {}) => ({ inboxSeq, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 's' + inboxSeq, at: new Date().toISOString(), payload: { summary: '交给你盯' }, count: 1, ...more });
const attempt = events => app.runStewardTurn({ trigger: 'inbox', events });
const counted = () => app.stewardRunnerRuntime.turns.length;

test('[1] five attempts that fail leave the conversation, the history for the model and the hour as they were', async () => {
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '在吗' })).ok, true);
  const before = [talk('messages'), talk('provider')], hour = counted(), events = [event(1)];
  world.down = true;
  for (let i = 0; i < 5; i++) {
    const reply = await attempt(events);
    assert.deepEqual([reply.ok, reply.error], [false, 'steward.turn_failed']);
    assert.equal(app.stewardRunnerRuntime.queue.length, 1, 'the event stays'); app.stewardRunnerRuntime.queue = [];
  }
  assert.deepEqual([talk('messages'), talk('provider')], before, 'not one line more');
  assert.equal(counted(), hour, 'not one turn of the hour is used up');
  world.down = false;
  assert.equal((await attempt(events)).ok, true);
  const session = await app.loadSession('steward');
  assert.deepEqual(session.messages.map(message => [message.role, message.meta?.origin || '']), [['user', ''], ['assistant', ''], ['user', 'inbox'], ['assistant', '']], 'the one that worked stands there once');
  assert.equal(session.providerHistory.filter(row => row.role === 'user').length, 2);
  assert.equal(counted(), hour + 1);
});

test('[2] an attempt that only looked goes too; one that did something stays and counts', async () => {
  let step = 0, tool = ['steward_thread_status', () => ({ sessionId: id })];
  world.answer = () => step++ ? { status: 401, json: { error: { message: 'down' } } } : toolCallFrames(tool[0], tool[1](), 'call_1');
  const was = lines(), hour = counted();
  assert.equal((await attempt([event(2)])).ok, false); assert.equal(step, 2, 'the tool ran, then the model was gone');
  assert.deepEqual([lines(), counted()], [was, hour]);
  step = 0; tool = ['steward_thread_rename', () => ({ sessionId: id, title: '新名字' })];
  assert.equal((await attempt([event(3)])).ok, false);
  assert.equal((await app.loadSession(id)).title, '新名字', 'the thread has its new name');
  assert.deepEqual([lines(), counted()], [was + 2, hour + 1], 'so the attempt stays where a person can read it');
});

// Before: 07 lists steward_notify among what may be done without asking ('read'), and a new thread whose start was not confirmed answers
// ok:false; 13q took both for "did nothing". Four attempts called the person four times, and nothing of it was left in the talk.
test('[2b] the person was called: that stands in the talk and is counted', async () => {
  let calls = 0; app.RUYI_EVENTS.subscribe(name => { if (name === 'steward.notify') calls += 1; });
  const was = lines(), hour = counted();
  world.answer = thenGone('steward_notify', { kind: 'needs_you', text: '要你看一眼', sessionId: id });
  assert.equal((await attempt([event(21)])).ok, false);
  assert.deepEqual([calls, lines(), counted()], [1, was + 2, hour + 1]);
});

test('[2d] a thread was made and its start not confirmed: the next attempt reads "do not make it again"', async () => {
  const { threadNew } = app.StewardHooks, was = lines();
  app.StewardHooks.threadNew = async () => ({ ok: false, error: 'relay_failed', reason: 'launch_unconfirmed', sessionId: id, created: true, message: '不要重复新建' });
  world.answer = thenGone('steward_thread_new', { title: '新的', brief: { userText: '做', goal: '做' } });
  try { assert.equal((await attempt([event(22)])).ok, false); } finally { app.StewardHooks.threadNew = threadNew; }
  assert.equal(lines(), was + 2); assert.match(talk('provider'), /launch_unconfirmed/);
});

test('[2e] which tools of the steward only look: a new one has to be put into this list or it counts as having done something', () => {
  assert.deepEqual(Object.keys(app.NATIVE_TOOL_TIER).filter(name => name.startsWith('steward_') && app.stewardOnlyLooks(name)).sort(), ['audit_tail', 'config_get', 'file_read', 'health', 'inbox_read', 'memory_search', 'missions',
    'playbooks', 'providers', 'runs_status', 'schedule_list', 'self_status', 'skills', 'thread_artifact_read', 'thread_memories', 'thread_read', 'thread_status', 'threads_search', 'usage', 'web_fetch', 'web_search'].map(name => 'steward_' + name));
});

test('[2c] a person speaks while a failed attempt is being taken out: every event waits once', async () => {
  const rt = app.stewardRunnerRuntime, events = Array.from({ length: 30 }, (_, i) => event(100 + i));
  world.down = true;
  const failed = attempt(events);
  while (!(rt.queue.includes(events[0]) && rt.inflight)) await new Promise(resolve => setImmediate(resolve));   // back in the queue, the talk is not rewritten yet
  const said = app.runStewardTurn({ trigger: 'user', message: '到哪一步了' });
  assert.equal((await failed).error, 'steward.turn_failed'); await said;
  assert.equal(rt.queue.length, 30, 'before: sixty, and two turns told the same');
});

test('[3] what the person said stays, also when the answer failed', async () => {
  world.down = true;
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '这句别丢' })).ok, false);
  const { messages } = await app.loadSession('steward');
  assert.deepEqual(messages.slice(-2).map(message => message.role), ['user', 'assistant']); assert.equal(messages.at(-2).content, '这句别丢');
});

test('[3b] stopping after a switch and a launch keeps both receipts on that turn', async () => {
  const file = path.join(world.HOME, 'config.json'), saved = fs.readFileSync(file);
  const cfg = JSON.parse(saved), backup = { ...cfg.providers.find(p => p.id === 'fake'), id: 'backup', label: 'Backup',
    model: 'alternate', models: [{ id: 'alternate' }] };
  const { threadNew } = app.StewardHooks;
  const launch = { ok: true, sessionId: id, created: true, dispatch: 'launched', engine: { providerId: 'fake', model: 'm' } };
  let launched = 0;
  app.StewardHooks.threadNew = async () => { launched++; return launch; };
  world.answer = req => {
    if (req.body.model === 'm') return { status: 503, json: { error: { message: 'down' } } };
    if (!launched) return toolCallFrames('steward_thread_new', { title: '新的', brief: { userText: '做', goal: '做' } }, 'call_then_stop');
    app.StewardHooks.stopRunner();
    return textFrames('too late');
  };
  try {
    fs.writeFileSync(file, JSON.stringify({ ...cfg, providers: [...cfg.providers, backup], stewardFallbacksV1: [{ providerId: backup.id, model: backup.model }] }));
    const prior = (await app.loadSession('steward'))?.turnSeq || 0;
    const reply = await app.runStewardTurn({ trigger: 'user', message: '开新线程后停止' });
    assert.equal(reply.error, 'steward.cancelled');
    assert.equal(reply.providerId, backup.id);
    assert.deepEqual(reply.switches.map(s => [s.providerId, s.model]), [[backup.id, backup.model]]);
    assert.equal(launched, 1);
    const history = (await app.loadSession('steward')).messages;
    const answer = history.findLast(m => m.role === 'assistant' && m.turnSeq === prior + 1);
    assert.deepEqual(answer.switches, reply.switches);
    const live = JSON.parse(JSON.stringify(reply.actions));
    assert.deepEqual(answer.stewardReceipts, live.filter(row => row.tool === 'steward_thread_new'));
    assert.deepEqual(answer.stewardReceipts.map(row => row.result.sessionId), [id]);
  } finally {
    fs.writeFileSync(file, saved);
    app.StewardHooks.threadNew = threadNew;
    app.StewardHooks.resumeRunner();
    world.answer = null;
  }
});

test('[4] the pauses double up to ten minutes; a new event waits along, a thread that waits for an answer for one minute at most', async () => {
  const rt = app.stewardRunnerRuntime, events = [event(4)], pauses = [];
  world.down = true;
  for (let i = 0; i < 11; i++) { assert.equal((await attempt(events)).ok, false); rt.queue = []; pauses.push(app.stewardInboxRetryDelay(events) / 1000); }
  assert.deepEqual(pauses, [2, 4, 8, 16, 32, 64, 128, 256, 512, 600, 600]);

  const planned = () => { const ms = rt.debounceMs; clearTimeout(rt.debounceTimer); rt.debounceTimer = null; rt.debounceMs = -1; return ms; };
  const near = (ms, wanted) => assert.ok(ms > wanted - 5000 && ms <= wanted, `${ms} ms instead of ${wanted}`);
  rt.queue = [...events]; rt.retryAt = Date.now() + 600000;
  app.stewardOnInboxBatch([event(5)]); near(planned(), 600000);                 // before: five seconds after every event
  app.stewardOnInboxBatch([event(6, { kind: 'needs_you', payload: { interventionId: 'q1', interventionType: 'question', summary: '放哪里?' } })]); near(planned(), 60000);
  const state = await app.StewardHooks.runnerState(world.config);
  assert.equal(state.retry.tries, 11, 'as often as it was tried'); near(Date.parse(state.retry.at) - Date.now(), 60000);   // the moment of the next attempt, not of the pause that the question has cut short

  // Somebody changed the settings, or the model has just answered a person: no reason to wait any longer.
  rt.queue = [event(7)]; app.StewardHooks.arbiterRefresh(); assert.equal(planned(), 5000); assert.equal(rt.retryAt, 0);
  rt.queue = [event(8)]; rt.retryAt = Date.now() + 600000; world.down = false;
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '好了吗' })).ok, true); assert.equal(planned(), 5000);
  assert.equal((await app.StewardHooks.runnerState(world.config)).retry, null);
  // A scheduled task was just arranged with the same model (13t runs that turn itself). Before: what waited sat out its pause all the same.
  rt.queue = [event(9)]; rt.retryAt = Date.now() + 600000;
  assert.equal((await attempt([event(0, { kind: 'reminder', payload: { notice: 'dispatch', summary: '到点了' } })])).ok, true); assert.equal(planned(), 5000);
});

test('[5] a thread waits for an answer: after a failed attempt the next one comes in a minute, and the page is told that moment', async () => {
  // Before: the pause after a failure was handed over as it was (up to ten minutes) and won over the one minute; 60 s was the most in 3.3.
  const rt = app.stewardRunnerRuntime, ask = event(0, { kind: 'needs_you', payload: { interventionId: 'q2', interventionType: 'question', summary: '放哪里?' } });
  world.down = true;
  for (let i = 0; i < 8; i++) { await attempt([ask]); rt.queue = []; }
  rt.retryAt = 0; rt.queue = [ask]; const asked = world.asked; app.stewardScheduleInboxDrain(); assert.equal(rt.debounceMs, 1000);
  for (let i = 0; i < 400 && !(world.asked > asked && rt.debounceTimer); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(rt.debounceMs, 60000);
  assert.ok(Math.abs(rt.retryAt - Date.now() - 60000) < 2000, 'the time on the page is the time of the next attempt');
  // The clock of the computer was set back by hours: ten minutes stay ten minutes.
  clearTimeout(rt.debounceTimer); rt.debounceTimer = null; rt.queue = [event(9)]; rt.retryAt = Date.now() + 5 * 3600000; app.stewardScheduleInboxDrain();
  assert.equal(rt.debounceMs, 600000);
});

test('[6] an event that arrives while an attempt is running does not shorten the pause after it', async () => {
  const rt = app.stewardRunnerRuntime, old = event(50), late = event(51); world.down = true;
  for (let i = 0; i < 6; i++) { await attempt([old]); rt.queue = []; }
  world.answer = () => { world.answer = null; app.stewardOnInboxBatch([late]); return { status: 401, json: { error: { message: 'down' } } }; };
  world.fast = true; rt.queue = [old]; app.stewardScheduleInboxDrain(); world.fast = false;                    // the due attempt, now
  for (let i = 0; i < 400 && !(rt.queue.includes(late) && rt.queue.includes(old) && !rt.inflight && !rt.taken.length && rt.debounceTimer); i++) await new Promise(resolve => setTimeout(resolve, 10));
  await new Promise(resolve => setTimeout(resolve, 20)); assert.ok(rt.debounceMs > 127000 && rt.debounceMs <= 128000, 'pause ' + rt.debounceMs);                                                                        // before: 5000, with every event of the night
});

test('[7] what the page is told while an attempt runs, and when no model is chosen at all', async () => {
  const rt = app.stewardRunnerRuntime, retry = async () => (await app.StewardHooks.runnerState(world.config)).retry; world.down = true;
  await attempt([event(60)]); rt.queue = []; const events = [event(60), event(61)]; await attempt(events);
  rt.queue = []; rt.taken = events; assert.deepEqual(await retry(), { at: '', tries: 1, why: 'provider_misconfigured' }, 'trying now'); rt.taken = [];
  const config = path.join(world.HOME, 'config.json'), was = fs.readFileSync(config);
  try {
    fs.writeFileSync(config, JSON.stringify({ ...world.config, providers: [], activeProvider: '', stewardProviderId: '', stewardModel: '' }));
    assert.equal((await attempt(events)).error, 'steward.unsupported_engine'); rt.retryAt = Date.now() + 60000;
    assert.equal(await retry(), null, 'the page has its own words for that');
  } finally { fs.writeFileSync(config, was); }
});
