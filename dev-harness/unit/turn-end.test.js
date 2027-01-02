'use strict';
// The end of a turn, the same scripted turn in both engines (lib/turn-end-fixture.js): what is written, in which order,
// and what the page, the task record, the hooks and the log are told. Where an engine differs on purpose it is named here
// with the reason. Anything else that differs is a defect.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { ENGINES, ANSWER, startEngines } = require('../lib/turn-end-fixture');
const { withoutNote } = require('../lib/two-drawings');

let engines, app;
before(async () => {
  engines = await startEngines(['createTurnSegmentBuilder', 'schedulerMayHaveExecuted', 'maybeWriteSessionNotes', 'readConfig', 'rewindSession', 'openThread', 'HyperLinkThreads', 'EventStreamHooks', 'persistBackgroundJob', 'invalidateToolboxCache', 'stewardUnfinishedFacts', 'sessionTodosSignature', 'SessionExecutionHooks', 'memoryProposalInFlight', 'replayPendingMemoryProposal', 'PrivacyCore', 'WorkDataMaintenanceHooks', 'memoryRecentUserTexts', 'readMemoryProposalState', 'proposeMemoryFromSession', 'proposeWorkbenchMemory'], { env: root => ({ RUYI_TOOLBOX_HOME: path.join(root, 'toolbox') }) });
  app = engines.app;
});
after(() => engines.close());

// Times, ids and folders say nothing about the end. A key without a value is not written, so it counts as absent.
function plain(value, key = '') {
  if (['traceId', 'sessionId', 'fingerprint', 'todosStartSig'].includes(key)) return value ? '*' : value;
  if (['createdAt', 'capturedAt', 'at', 'durationMs'].includes(key)) return '*';
  if (typeof value === 'string') return value.split(engines.work + path.sep).join('').split(engines.work).join('');
  if (Array.isArray(value)) return value.map(item => plain(item));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).filter(k => value[k] !== undefined).map(k => [k, plain(value[k], k)]));
  return value;
}
const without = ({ ...value }, ...keys) => { for (const key of keys) delete value[key]; return value; };
const thread = (engine, more = {}) => engines.thread(engine, session => {
  session.mission = app.normalizeMission({ goal: 'A report', milestones: [{ id: 'write', desc: 'Write it' }], autoMode: 'supervised' });
  Object.assign(session, { stewardWatch: true }, more);
});
// What the engine reports while it starts is no part of the end.
const steps = turn => turn.steps.filter(([step, detail]) => step !== 'event process' || detail.state !== 'running');
const of = (turn, step) => steps(turn).filter(row => row[0] === step).map(row => plain(row[1]));
// What it has cost is counted for the task when the line stands in the book on the disk, whatever the end does meanwhile: no place in the order.
const counts = ([step, detail]) => step === 'bumpMissionChangeSeq' && detail.type === 'budget';
const order = turn => steps(turn).filter(row => !counts(row)).map(([step, detail]) => step === 'bumpMissionChangeSeq' ? step + ' ' + detail.type : step);
const reply = turn => turn.session.messages.findLast(m => m.role === 'assistant');

// Who answered. The page draws the badge of a message from it.
const SELF = {
  provider: { engine: 'openai', providerId: 'fake', providerLabel: 'Fake', model: 'fake-model' },
  claude: { engine: 'claude', agentCliType: 'claude', agentCliLabel: 'Claude Code', model: '' },
};
const SOURCE = { provider: 'provider:fake', claude: 'claude-cli' };
const SAID = {
  ok: () => ANSWER, stop: () => '',
  fail: engine => ({ provider: '[Fake 请求失败] HTTP 400: {"error":{"message":"The account has no access."}}', claude: '[Claude Code 请求失败] The account has no access.' })[engine],
};
const ERROR = { provider: 'HTTP 400: {"error":{"message":"The account has no access."}}', claude: 'The account has no access.' };
const CLASS = { provider: 'provider_error', claude: 'claude_cli_error' };
// Only a program has an exit code. The number after a stop comes from the system.
const EXIT = { provider: {}, claude: { ok: 0, fail: 3, stop: '*' } };
const exit = (engine, end) => EXIT[engine][end] === undefined ? {} : { exitCode: EXIT[engine][end] };
const seen = (value, engine, end) => EXIT[engine][end] === '*' && Object.hasOwn(value, 'exitCode') ? { ...value, exitCode: '*' } : value;

for (const end of ['ok', 'fail', 'stop']) for (const engine of ENGINES) test(`${end}: what a turn of ${engine} leaves behind`, async () => {
  const turn = await engines.run(engine, { session: await thread(engine), end }), ok = end === 'ok', aborted = end === 'stop';
  const failure = end === 'fail' ? { errorClass: CLASS[engine] } : {}, ids = { sessionId: '*', traceId: '*' };
  // Claude Code gives no numbers when it fails.
  const booked = engine === 'provider' || engine === 'claude' && ok;
  assert.deepEqual(order(turn), ['reconcileWorkspaceTurnBaseline', 'buildTurnSummary', 'capture', 'saveTurnFinalSession', 'thread.done', ...(booked ? ['appendUsageLedger'] : []), 'event turn_summary', 'event process',
    'bumpMissionChangeSeq ' + (end === 'fail' ? 'failure' : 'progress'), ...(end === 'fail' ? ['onError'] : []), 'onTurnEnd', 'log', 'event result', 'outcome']);
  const places = test => turn.steps.flatMap((row, at) => test(row) ? [at] : []), book = places(([step]) => step === 'appendUsageLedger'), counted = places(counts);
  assert.deepEqual([book.length, counted.length], booked ? [1, 1] : [0, 0]); if (booked) assert.ok(counted[0] > book[0], 'after it was written down');

  const text = SAID[end](engine), message = plain(reply(turn)), summary = message.turnSummary;
  assert.deepEqual(seen(without(message, 'toolCalls', 'segments', 'turnSummary', 'usage', 'spent', 'memoryCheck'), engine, end),
    { role: 'assistant', content: text, turnSeq: 1, traceId: '*', createdAt: '*', source: aborted ? 'aborted' : SOURCE[engine], ...SELF[engine], ...exit(engine, end) });
  assert.equal(message.toolCalls.length, 1); assert.equal(message.memoryCheck.checked, true);
  assert.ok(Number.isFinite(reply(turn).spent.durationMs), 'how long the turn took stands with the answer, whoever gave it');
  // A failure has a segment of its own, so that it is still drawn as one after a reload.
  assert.deepEqual(message.segments.map(row => [row.type, row.status || row.text, row.errorClass]), [['tool', 'done', undefined], ...(ok ? [['text', ANSWER, undefined]] : end === 'fail' ? [['error', text, CLASS[engine]]] : [])]);
  // How long the tool took is kept in its segment, for the card after a reload.
  assert.ok(Number.isInteger(reply(turn).segments[0].durationMs), JSON.stringify(message.segments[0]));
  assert.deepEqual(without(summary, 'deliveryEvidence', 'commands', 'irreversible'), { turnSeq: 1, artifacts: [{ path: 'report.md', kind: 'md' }],
    // Only a tool of the workbench keeps the text from before, so only its change can be taken back.
    filesChanged: [{ path: 'report.md', op: 'create', revertible: engine === 'provider', entrySeq: 0 }] });
  assert.deepEqual([summary.deliveryEvidence.schema, summary.deliveryEvidence.files.map(f => f.name), summary.deliveryEvidence.checks.map(c => c.id)], [1, ['report.md'], ['write']]);
  assert.deepEqual([turn.session.title, turn.session.summary], ['Write the report.', text.replace(/\s+/g, ' ')]);

  assert.deepEqual(of(turn, 'thread.done'), [{ sessionId: '*', summary: turn.session.summary }]);
  assert.deepEqual(of(turn, 'bumpMissionChangeSeq').find(row => row.type !== 'budget'), { type: end === 'fail' ? 'failure' : 'progress', cursor: { turnSeq: 1, engine: SELF[engine].engine },
    detail: { ok, aborted, errorClass: failure.errorClass || '', filesChanged: 1, artifacts: 1, commands: summary.commands } });
  const model = SELF[engine].model || 'default', who = { engine: SELF[engine].engine, ...(engine === 'provider' ? { providerId: 'fake' } : {}), model, turnSeq: 1, ...ids };
  assert.deepEqual(of(turn, 'onError'), end === 'fail' ? [{ phase: 'onError', ...who, ...exit(engine, end), ...failure, aborted, error: ERROR[engine] }] : []);
  assert.deepEqual(of(turn, 'onTurnEnd').map(row => seen(without(row, 'usage'), engine, end)), [{ phase: 'onTurnEnd', ...who, ok, aborted, ...exit(engine, end), durationMs: '*', replyLength: text.length, toolCalls: 1, ...failure }]);
  assert.deepEqual(of(turn, 'log').map(row => seen(row, engine, end)), [{ kind: 'turn_end', ...ids, turnSeq: 1, engine: SELF[engine].engine, ok, aborted, ...exit(engine, end), durationMs: '*', replyLen: text.length, tools: 1, ...failure,
    ...(engine === 'provider' ? { provider: 'fake' } : {}) }]);
  assert.deepEqual(of(turn, 'event process'), [{ type: 'process', state: aborted ? 'stopped' : 'idle', traceId: '*' }]);
  assert.deepEqual(of(turn, 'event turn_summary'), [{ type: 'turn_summary', ...summary, traceId: '*' }]);
  assert.deepEqual(of(turn, 'event result').map(row => seen(row, engine, end)), [{ type: 'result', ok, aborted, ...exit(engine, end), ...(end === 'fail' ? { error: ERROR[engine] } : {}), ...failure, traceId: '*' }]);
  assert.deepEqual(plain(turn.session.stewardLastTurn), { seq: 1, ok, aborted, errorClass: failure.errorClass || '', at: '*', todosStartSig: '*' });
  sameSeries(turn, engine);
});

// The same series of events for both: what the page hears, folded as the server folds it, is what the thread keeps. Only the times differ.
function sameSeries(turn, engine) {
  const builder = app.createTurnSegmentBuilder(); for (const event of turn.events) builder.consume(event); builder.finalizeAll();
  const bare = rows => withoutNote(rows).map(({ durationMs, ...row }) => row);
  assert.deepEqual(bare(builder.snapshot()), bare(reply(turn).segments), engine);
}

test('a turn that fails after it has said something keeps that and the failure', async () => {
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { script: { says: 'I look at it.' }, end: 'fail' }), message = reply(turn), note = SAID.fail(engine);
    assert.equal(message.content, 'I look at it.\n\n' + note, engine);
    assert.deepEqual(message.segments.map(row => [row.type, row.text]), [['text', 'I look at it.'], ['tool', undefined], ['error', note]], engine);
    // The page hears the words, and then the failure as the thread keeps it: not as words of the answer.
    assert.equal(turn.events.filter(e => e.type === 'assistant_delta').map(e => e.text).join(''), 'I look at it.', engine);
    assert.deepEqual(turn.events.filter(e => e.type === 'turn_failed').map(e => [e.error, e.errorClass]), [[note, CLASS[engine]]], engine);
  }
});

test('Claude Code gives the reason in its result frame or on its output: it is said once, and nothing of it is lost', async () => {
  const framed = await engines.run('claude', { script: { file: false }, end: 'fail', reason: { result: 'Credit balance is too low' } });
  assert.equal(of(framed, 'event result')[0].error, 'Credit balance is too low');
  assert.equal(reply(framed).content, 'Credit balance is too low\n\n[Claude Code 请求失败] 程序没有正常结束,它说的原因就在上面');
  assert.equal(reply(framed).segments.at(-1).text, '[Claude Code 请求失败] Credit balance is too low', 'the card after a reload has the reason, as the live one');
  // Without any reason the half answer is no reason, and a word of the error that also occurs in the answer hides nothing.
  const broken = await engines.run('claude', { script: { says: 'Two tests were Killed.', file: false }, end: 'fail', reason: { silent: true } });
  assert.deepEqual([of(broken, 'event result')[0].error, reply(broken).content], ['Claude Code CLI failed', 'Two tests were Killed.\n\n[Claude Code 请求失败] Claude Code CLI failed']);
  const killed = await engines.run('claude', { script: { says: 'Two tests were Killed.', file: false }, end: 'fail', reason: { stderr: 'Killed' } });
  assert.equal(reply(killed).content, 'Two tests were Killed.\n\n[Claude Code 请求失败] Killed');
  const printed = await engines.run('claude', { script: { file: false }, end: 'fail', reason: { print: 'Please run /login first.' } });
  assert.equal(reply(printed).content, 'Please run /login first.\n\n[Claude Code 请求失败] The account has no access.');
  assert.deepEqual(reply(printed).segments.map(row => [row.type, row.text]), [['text', 'Please run /login first.'], ['error', '[Claude Code 请求失败] The account has no access.']], 'a reload draws the segments');
  for (const turn of [framed, broken, killed, printed]) sameSeries(turn);
});

test('a turn that goes silent is given up in the same words, and nobody has pressed Stop', async t => {
  process.env.WCW_TURN_IDLE_MS = '1000'; t.after(() => { delete process.env.WCW_TURN_IDLE_MS; });
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { session: await thread(engine), end: 'idle' }), message = reply(turn);
    assert.match(message.content, new RegExp('^\\[' + (SELF[engine].providerLabel || SELF[engine].agentCliLabel) + ' 空闲超时\\] 本回合超过 1 秒'), engine);
    assert.deepEqual([message.source, message.segments.at(-1).type, message.segments.at(-1).errorClass], ['aborted', 'error', 'idle_timeout'], engine);
    // Nobody stopped it: a task that goes on by itself may go on (10 reads this), and the thread may be woken.
    assert.equal(turn.result.stopped, false, engine);
    const [result] = of(turn, 'event result');
    assert.deepEqual([result.ok, result.aborted, result.errorClass, of(turn, 'bumpMissionChangeSeq').find(row => row.type !== 'budget').type, of(turn, 'onError').length], [false, true, 'idle_timeout', 'failure', 1], engine);
    assert.deepEqual([turn.session.stewardLastTurn.ok, turn.session.stewardLastTurn.aborted, turn.session.stewardLastTurn.errorClass], [false, false, 'idle_timeout'], engine);
  }
});

test('what the user changed while the turn ran is kept, and the turn writes the rest', async () => {
  for (const engine of ENGINES) {
    const step = { content: 'From the page', status: 'pending' };
    const turn = await engines.run(engine, { session: await thread(engine), atGate: id => app.mutateSession(id, session => {
      Object.assign(session, { memories: [{ id: 'm1', scope: 'global' }], memoriesExplicit: true, memoryExclusions: [{ id: 'm2', scope: 'global' }], todos: [step] });
      session.skills = ['a-skill'];
      session.mission = app.normalizeMission({ constraints: ['No tables'] }, session.mission); session.mission.changeSeq += 5;
    }, { saveOpts: { threadMemory: true } }) });
    const { memories, memoriesExplicit, memoryExclusions, skills, todos, mission, messages } = turn.session;
    assert.deepEqual([memories.map(m => m.id), memoriesExplicit, memoryExclusions.map(m => m.id), skills.map(s => s.id), mission.constraints], [['m1'], true, ['m2'], ['a-skill'], ['No tables']], engine);
    assert.equal(messages.at(-1).role === 'system' ? messages.at(-2).content : messages.at(-1).content, ANSWER);
    assert.deepEqual(todos.map(t => t.content), ['From the page'], engine);   // this turn wrote none of its own; who wrote when: unit/progress-writers.test.js
  }
});

test('a task that this turn completed gets its result with the last save, and the page hears it once', async () => {
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { session: await thread(engine), atGate: async (id, live) => {
      const done = session => { session.mission.milestones[0].status = 'done'; };
      await app.mutateSession(id, session => { done(session); session.mission.changeSeq += 5; });
      done(live); Object.defineProperty(live, '__missionFinalizeHow', { value: 'update', configurable: true, writable: true, enumerable: true });
    } });
    assert.deepEqual(order(turn).slice(2, 7), ['capture', 'finalizeMissionAfterTurn', 'event mission', 'saveTurnFinalSession', 'thread.done'], engine);
    assert.deepEqual([turn.session.mission.result.status, turn.session.mission.result.how, turn.session.mission.result.deliverableText, turn.session.__missionFinalizeHow], ['complete', 'update', ANSWER, undefined], engine);
    sameSeries(turn, engine); assert.equal(reply(turn).segments.at(-1).type, 'mission', 'the thread shows the finished task as the page did');
  }
});

test('a turn that a newer one has overtaken writes nothing over it and announces nothing', async () => {
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { session: await thread(engine), atGate: async id => {
      const newer = await app.loadSession(id);
      newer.turnSeq = 2; newer.messages.push({ role: 'user', content: 'Something else', turnSeq: 2 });
      await app.saveSession(newer);
    } });
    assert.deepEqual(turn.session.messages.filter(m => m.role !== 'system').map(m => m.content), ['Write the report.', 'Something else'], engine);
    assert.deepEqual(of(turn, 'saveTurnFinalSession').map(row => row.saved), [false]);
    assert.deepEqual([of(turn, 'thread.done').length, order(turn).filter(step => /progress|failure/.test(step)).length, of(turn, 'appendUsageLedger').length], [0, 0, 1], engine);
    assert.deepEqual([of(turn, 'event result')[0].superseded, of(turn, 'log')[0].superseded, turn.session.stewardLastTurn], [true, true, undefined], engine);
  }
});

// Another program (a backup, a scan, a sync) has the file of the conversation open. `ms` counts from the first time that Ruyi
// runs into it; 0 = until release().
const fsp = require('node:fs/promises');
function held(id, ms, reads = false, meanwhile = null) {
  const real = {}, name = id + '.messages.ndjson';
  let since = 0, hits = 0;
  const release = () => { for (const [key, value] of Object.entries(real)) fsp[key] = value; };
  for (const [key, at] of Object.entries({ appendFile: 0, rename: 1, ...(reads ? { readFile: 0 } : {}) })) {
    real[key] = fsp[key];
    fsp[key] = async function (...a) {
      if (path.basename(String(a[at])) !== name) return real[key].apply(this, a);
      since ||= Date.now();
      if (ms && Date.now() - since >= ms) return real[key].apply(this, a);
      if (++hits === 2) meanwhile?.();
      throw Object.assign(new Error(`EBUSY: resource busy or locked, ${key} '${a[at]}'`), { code: 'EBUSY' });
    };
  }
  return { release, hits: () => hits };
}

test('an answer is not lost because another program has the file open at the end of the turn', async () => {
  for (const engine of ENGINES) {
    let lock;
    const turn = await engines.run(engine, { session: await thread(engine), atGate: async id => {
      await app.mutateSession(id, session => { session.skills = ['a-skill']; });
      lock = held(id, 2500, true);
    } }).finally(() => lock?.release());
    assert.ok(lock.hits() > 1, engine);
    assert.deepEqual(turn.session.messages.filter(m => m.role !== 'system').map(m => m.content), ['Write the report.', ANSWER], engine);
    assert.deepEqual([turn.events.filter(e => e.type === 'error').length, of(turn, 'event result')[0].ok, of(turn, 'thread.done').length], [0, true, 1], engine);
    assert.deepEqual(turn.session.skills.map(s => s.id), ['a-skill'], 'what the page changed meanwhile is read once the file is free');
  }
});

test('what the page changes while the save waits for the file is not taken back', async () => {
  let lock, saved = false;
  // Between two tries only the head has to be written for such a change, and the head is free. Then the other program lets go.
  const choose = async id => {
    for (let i = 0; i < 400 && !saved; i++) { try { await app.mutateSession(id, row => { row.skills = ['a-skill']; }); saved = true; } catch { await new Promise(done => setTimeout(done, 20)); } }
    lock.release();
  };
  const turn = await engines.run('provider', { session: await thread('provider'), atGate: async id => { lock = held(id, 0, false, () => void choose(id)); } }).finally(() => lock?.release());
  assert.equal(saved, true, 'the page was told yes');
  assert.equal(reply(turn).content, ANSWER); assert.deepEqual(turn.session.skills.map(s => s.id), ['a-skill']);
});

test('a task that goes on by itself stops there', async () => {
  app.__eval('SESSION_HELD.patienceMs = 300');
  let lock;
  try {
    const session = await engines.thread('provider', row => { row.mission = app.normalizeMission({ goal: 'Report', milestones: [{ title: 'Write' }], autoMode: 'until-done' }); });
    const turn = await engines.run('provider', { session, atGate: async id => { lock = held(id, 0); } });
    const last = turn.events.filter(e => e.type === 'mission').at(-1);
    assert.deepEqual([of(turn, 'event result').length, last?.state, last?.mission.autoMode], [1, 'stuck', 'supervised']); assert.match(last.reason, /没能存进对话/);
    assert.equal(turn.session.mission.autoMode, 'supervised', 'on the disk too, or it would stand as running for good');
  } finally { lock?.release(); app.__eval('SESSION_HELD.patienceMs = 12000'); }
});

test('a turn of a command-line engine says whether it brought its own permission mode', async () => {
  for (const engine of ['claude']) for (const [input, own] of [[{}, false], [{ permissionMode: 'bypass' }, true]]) {
    let mark; await engines.run(engine, { script: { file: false }, input, atGate: id => { mark = app.activeChildren.get(id).permissionModeFromRequest; } });
    assert.equal(mark, own, engine);
  }
});

test('when the file stays held the page hears it in words, the usage is booked, and nobody goes on by himself', async () => {
  app.__eval('SESSION_HELD.patienceMs = 300');
  try {
    for (const engine of ENGINES) {
      let lock;
      const turn = await engines.run(engine, { session: await thread(engine), atGate: async id => { lock = held(id, 0); } }).finally(() => lock?.release());
      const result = of(turn, 'event result')[0];
      assert.deepEqual([turn.events.filter(e => e.type === 'error').length, result?.ok, result?.errorClass], [0, false, 'may_have_executed:answer_not_saved'], engine);
      assert.match(result.error, /没能存进对话/); assert.doesNotMatch(result.error, /ndjson/);
      assert.deepEqual([of(turn, 'appendUsageLedger').length, of(turn, 'event turn_summary').length, of(turn, 'thread.done').length], [1, 1, 0], engine);
      assert.equal(app.schedulerMayHaveExecuted(turn.session.stewardLastTurn?.errorClass), true, engine);
      assert.deepEqual(turn.session.messages.filter(m => m.role !== 'system').map(m => m.content), ['Write the report.'], engine);
    }
  } finally { app.__eval('SESSION_HELD.patienceMs = 12000'); }
});

// Works: what a thread hears of its jobs. RUN is a job that an earlier turn left running, OTHER one of this turn.
const MOTION = { id: 'motion', makes: () => true }, RUN = 'ab'.repeat(16), OTHER = 'cd'.repeat(16);
const job = (run, state, more) => ({ run, profile: 'motion', jobId: 'job-' + run, operation: 'motion_compose', state, ...(state === 'done' ? { artifacts: [{ ref: `rlink:${run}:0`, role: 'master', type: 'motion.clip' }] } : {}), ...more });
const heard = (id, row, turnSeq = 1) => app.HyperLinkThreads.result({ session: { id }, turnSeq }, MOTION, row);
// The news of an end that came after its turn, as 11g writes it into the ledger.
const news = (id, row, turnSeq = 1) => app.persistBackgroundJob({ id: `component:${row.run}@1`, kind: 'component', sessionId: id, name: 'Kimodo', job: row.jobId, status: 'succeeded', output: '{}', completedAt: new Date().toISOString(), wakeParent: true,
  work: app.HyperLinkThreads.work({ session: { id }, turnSeq }, MOTION, row) });
const works = turn => (reply(turn)?.turnSummary.works || []).map(work => [work.run, work.state]);

test('the works that the thread heard of stand in the summary, once', async () => {
  for (const engine of ENGINES) {
    const session = await thread(engine), first = await engines.run(engine, { session, atGate: id => heard(id, job(RUN, 'running')) });
    assert.deepEqual(reply(first).turnSummary.works, [{ run: RUN, component: 'motion', title: 'motion_compose', state: 'running' }], engine);
    await news(session.id, job(RUN, 'done'));
    const second = await engines.run(engine, { session: first.session, answer: 'It is ready.' });
    assert.deepEqual([works(second), reply(second).turnSummary.works[0].main.type, reply(second).content], [[[RUN, 'done']], 'motion.clip', 'It is ready.'], engine);
    assert.deepEqual(works(await engines.run(engine, { session: second.session, answer: 'Nothing new.' })), [], engine);
  }
});

test('a summary has room for twelve works, and the rest is named by the next turn', async () => {
  const session = await thread('provider'), runs = [...Array(14).keys()].map(i => i.toString(16).padStart(32, '0'));
  for (const run of runs.slice(0, 13)) await news(session.id, job(run, 'done'));
  const first = await engines.run('provider', { session, atGate: id => heard(id, job(runs[13], 'done')) });
  const second = await engines.run('provider', { session: first.session });
  assert.equal(first.session.messages.findLast(m => m.turnSummary).turnSummary.news.length, 12, 'only what it named is told');
  assert.deepEqual([works(first).length, works(second).length, [...works(first), ...works(second)].map(([run]) => run).sort()], [12, 2, runs]);
  // A full summary leaves nothing over that it has said in another way: the record of a job, and that of its main files.
  const same = { jobId: 'job-same' }, full = await engines.run('provider', { atGate: id => { heard(id, job(RUN, 'running', same)); for (const run of runs.slice(0, 11)) heard(id, job(run, 'done')); heard(id, job(OTHER, 'done', { ...same, scope: 'masters' })); } });
  assert.deepEqual([works(full).length, works(full).some(([run]) => run === RUN), works(await engines.run('provider', { session: full.session }))], [12, false, []]);
});

test('works are taken by the turn whose last save succeeds', async () => {
  for (const engine of ENGINES) {
    const session = await thread(engine);
    await news(session.id, job(RUN, 'done'));
    const lost = await engines.run(engine, { session, atGate: async id => {
      heard(id, job(OTHER, 'running'));
      const newer = await app.loadSession(id);
      newer.turnSeq = 2; newer.messages.push({ role: 'user', content: 'Something else', turnSeq: 2 });
      await app.saveSession(newer);
      heard(id, job('ef'.repeat(16), 'running'), 2);
    } });
    assert.deepEqual([of(lost, 'saveTurnFinalSession')[0].saved, of(lost, 'event turn_summary')[0].works.map(work => work.run)], [false, [RUN, OTHER]], engine + ': what the newer turn heard is none of its business');
    const next = await engines.run(engine, { session: lost.session });
    assert.deepEqual(works(next).map(([run]) => run).sort(), [RUN, OTHER, 'ef'.repeat(16)].sort(), engine);
  }
});

test('an answer that is still being written down when the turn ends belongs to this turn', async () => {
  for (const engine of ENGINES) {
    const turn = await engines.run(engine, { atGate: id => { app.HyperLinkThreads.hear(id, new Promise(resolve => setTimeout(resolve, 700)).then(() => heard(id, job(RUN, 'done')))); } });
    assert.deepEqual(works(turn), [[RUN, 'done']], engine);
  }
});

test('but Stop does not wait long for it', async () => {
  let done; const late = new Promise(resolve => { done = resolve; });
  const turn = await engines.run('provider', { atGate: id => { app.HyperLinkThreads.hear(id, late.then(() => heard(id, job(RUN, 'done')))); }, end: 'stop' }), took = turn.times.get('buildTurnSummary') - turn.times.get('reconcileWorkspaceTurnBaseline');
  done(); await app.HyperLinkThreads.quiet(turn.id, 5000);
  assert.deepEqual([works(turn), took < 4000], [[], true], 'took ' + took + ' ms, and would be five seconds otherwise');
  assert.deepEqual(works(await engines.run('provider', { session: turn.session })), [[RUN, 'done']], 'the next turn names it');
});

test('so does the answer of a component that the command-line engine runs itself', async t => {
  const engine = path.join(engines.root, 'motion-engine'), id = '12'.repeat(16), file = `jobs/${id}/motion.npz`, sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  fs.mkdirSync(path.join(engine, 'studio', 'jobs', id), { recursive: true }); fs.mkdirSync(path.join(engines.root, 'toolbox', 'components'), { recursive: true });
  fs.writeFileSync(path.join(engine, 'studio', file), 'npz');
  const status = { ok: true, id, state: 'done', files: [file], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, skeleton: 'somaskel77', bytes: 3, sha256: sha('npz') }] } };
  fs.writeFileSync(path.join(engine, 'studio', 'jobs', id, 'status.json'), JSON.stringify(status));
  fs.writeFileSync(path.join(engines.root, 'toolbox', 'components', 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
  app.invalidateToolboxCache();
  // A slow disk: the record comes after the program has ended.
  const { rename } = fs.promises; let slow = 0;
  fs.promises.rename = async (from, to) => { if (/hyperlink/.test(String(to)) && !slow++) await new Promise(resolve => setTimeout(resolve, 900)); return rename(from, to); };
  engines.state.config = { toolbox: { autoDiscover: true, disabled: [] } };
  t.after(() => { fs.promises.rename = rename; engines.state.config = {}; fs.rmSync(path.join(engines.root, 'toolbox', 'components', 'kimodo.json')); app.invalidateToolboxCache(); });
  for (const name of ['claude']) {
    slow = 0; fs.rmSync(path.join(engines.data, 'hyperlink'), { recursive: true, force: true });
    const turn = await engines.run(name, { script: { file: false, calls: [{ name: 'mcp__toolbox-kimodo__kimodo_status', args: { id }, result: status }] } });
    assert.ok(slow, name + ': the record was written, and late');
    assert.deepEqual((reply(turn).turnSummary.works || []).map(work => [work.state, work.main?.type]), [['done', 'motion.clip']], name);
  }
});

test('a woken turn goes on with the plan of the turn before it, and the next word of the user starts afresh', async () => {
  const plan = [{ content: 'First', status: 'pending' }, { content: 'Second', status: 'pending' }], woken = { source: 'agent_wake', messageMeta: { origin: 'agent_wake' } };
  for (const engine of ['provider']) {   // the record is written by 10 and 10b, whatever the engine
    const facts = async id => { const { todos, todosTouched } = await app.stewardUnfinishedFacts(id); return [todos.open, todosTouched]; };
    const session = await thread(engine), before = app.sessionTodosSignature([]);
    const writes = async (id, live) => { live.todos = plan; await app.mutateSession(id, row => { row.todos = plan; }); };
    const first = await engines.run(engine, { session, atGate: writes });
    assert.deepEqual([first.session.stewardLastTurn.todosStartSig, await facts(session.id)], [before, [2, true]], engine);
    for (const i of [0, 1]) {
      const next = await engines.run(engine, { session, input: woken });
      assert.deepEqual([next.session.stewardLastTurn.seq, next.session.stewardLastTurn.todosStartSig, await facts(session.id)], [i + 2, before, [2, true]], engine + ': woken for the news of a job, it left the plan alone');
    }
    await engines.run(engine, { session, message: 'Something else.' });
    assert.deepEqual(await facts(session.id), [2, false], engine + ': an old plan that this turn has nothing to do with');
    // Woken after that turn: there is no work on the plan to go on with.
    await engines.run(engine, { session, input: woken });
    assert.deepEqual(await facts(session.id), [2, false], engine);
  }
  // A record of an older turn says nothing about the one before this: not every turn of a thread nobody watches has one.
  assert.equal(app.SessionExecutionHooks.planAtStart({ turnSeq: 5, todos: plan, stewardLastTurn: { seq: 5, todosStartSig: 'x' } }, true), 'x');
  assert.equal(app.SessionExecutionHooks.planAtStart({ turnSeq: 5, todos: plan, stewardLastTurn: { seq: 4, todosStartSig: 'x' } }, true), app.sessionTodosSignature(plan));
});

test('and neither are they when one of them brings a recording, which the ended turn can no longer take in', async () => {
  const clip = path.join(engines.work, 'clip.mp4'); fs.writeFileSync(clip, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(64)]));
  engines.state.config = { providers: engines.config.providers.map(row => ({ ...row, vision: true, model: 'qwen3-omni-flash', models: ['qwen3-omni-flash'] })) };
  try {
    for (const end of ['stop', 'fail']) {
      const turn = await engines.run('provider', { end, script: { file: false }, atGate: id => {
        app.activeChildren.get(id).steerQueue.push('Before.', { text: 'Look at this.', mode: 'queue', attachments: [{ name: 'clip.mp4', path: clip, kind: 'video', mime: 'video/mp4', size: 76 }] }, 'And use a table.');
      } });
      assert.deepEqual(turn.session.messages.filter(row => row.steered).map(row => row.content), ['Before.', 'Look at this.', 'And use a table.'], end);
    }
  } finally { engines.state.config = {}; }
});

test('a picture that cannot be read any more costs neither the words nor the turn', async () => {
  const { vault } = require('../lib/privacy-test-fixture').fixture(), local = app.PrivacyCore.configHooks, kept = { sealLocal: local.sealLocal, openLocal: local.openLocal };
  Object.assign(local, { sealLocal: vault.sealLocal, openLocal: vault.openLocal });
  engines.state.config = { privacyModeV1: 'enhanced', credentialEncryptionV1: true, providers: engines.config.providers.map(row => ({ ...row, apiKey: '', vision: true })) };
  try {
    for (const end of ['ok', 'stop', 'fail']) {
      // A protected picture is kept for a minute. This reference is well formed, and the service has it no longer.
      const picture = { id: 'file_x', name: 'a.png', kind: 'image', mime: 'image/png', path: path.join(engines.work, 'gone.png'), protectedImage: { reference: 'https://ruyi.invalid/protected-image/' + 'ab'.repeat(16) } };
      const turn = await engines.run('provider', { end, script: { file: false }, atGate: id => { app.activeChildren.get(id).steerQueue.push('Before.', { text: 'Look at this.', mode: 'queue', attachments: [picture] }, 'And use a table.'); } });
      assert.deepEqual(turn.session.messages.filter(row => row.steered).map(row => row.content), ['Before.', 'Look at this.', 'And use a table.'], end);
      if (end === 'ok') assert.equal(turn.events.findLast(event => event.type === 'result').ok, true, JSON.stringify(turn.events.findLast(event => event.type === 'result')));
      assert.ok(turn.events.some(event => event.type === 'stderr' && /附件没有读到/.test(event.text)), end + ': it is said');
    }
  } finally { engines.state.config = {}; Object.assign(local, kept); }
});

test('taking a later turn back keeps the news that a job of an earlier turn has ended', async () => {
  for (const heardByModel of [false, true]) {
    const first = await engines.run('provider', { atGate: id => heard(id, job(RUN, 'running')) }), { session } = first;
    await engines.run('provider', { session, message: 'Something else.', script: { file: false } });
    await news(session.id, job(RUN, 'done')); await news(session.id, job(OTHER, 'done'), 2);
    // Woken by the news, or not. The turn that heard it goes as well.
    if (heardByModel) await engines.run('provider', { session, script: { file: false }, input: { source: 'agent_wake', messageMeta: { origin: 'agent_wake' } } });
    const back = await app.rewindSession(session.id, 2, false); assert.equal(back.ok, true, JSON.stringify(back));
    const next = await engines.run('provider', { session, message: 'And now?', script: { file: false } });
    assert.deepEqual(works(next), [[RUN, 'done']], 'the card names the job of turn 1, and not the one of the turn that is gone');
    const sent = JSON.stringify(engines.state.requests[0].messages);
    assert.equal(sent.split('job-' + RUN).length > 1, true, 'the model hears it (again)'); assert.equal(sent.includes('job-' + OTHER), false);
  }
});

test('words that a running turn has taken in are not lost when it is stopped or fails', async () => {
  for (const engine of ['provider']) for (const end of ['stop', 'fail']) {
    const who = engine + ' ' + end;
    const turn = await engines.run(engine, { end, atGate: async id => { app.activeChildren.get(id).steerQueue.push({ text: 'Also add a table.', mode: 'queue' }, 'And a title.'); } });
    const said = turn.session.messages.filter(row => row.role === 'user').map(row => [row.content, row.steered === true]);
    assert.deepEqual(said, [['Write the report.', false], ['Also add a table.', true], ['And a title.', true]], who);
    assert.deepEqual(turn.events.filter(event => event.type === 'steered').map(event => event.text), ['Also add a table.', 'And a title.'], who);
    const next = await engines.run(engine, { session: turn.session, message: 'Go on.', script: { file: false } });
    const sent = engines.state.requests[0].messages.filter(row => row.role !== 'system').map(row => row.role + ':' + JSON.stringify(row.content));
    assert.ok(next.result, who); assert.ok(sent.some(row => row.includes('Also add a table.')) && sent.some(row => row.includes('And a title.')), who + ': the next answer knows them ' + sent.join(' | '));
  }
});

// Sentences that an earlier version marked as unread (a stopped turn of Kimi Code). Claude Code gets them in front of the next
// message, whole and with their file, and hears them once.
const promptFile = () => path.join(engines.root, 'gate', 'claude-prompt');
const given = () => fs.existsSync(promptFile()) ? fs.readFileSync(promptFile(), 'utf8') : '';
const brought = () => ['没有读到', 'Send the mail to Li.', 'list.csv'].map(word => given().includes(word));
const unreadMail = () => engines.thread('claude', saved => {
  saved.turnSeq = 1;
  saved.messages.push({ role: 'user', content: 'Write the report.', turnSeq: 1, createdAt: '2026-01-01T00:00:00.000Z' },
    { role: 'user', content: 'Send the mail to Li.', steered: true, unheard: true, turnSeq: 1, createdAt: '2026-01-01T00:00:01.000Z', attachments: [{ name: 'list.csv', path: path.join(engines.work, 'list.csv'), size: 3 }] },
    { role: 'assistant', content: '', source: 'aborted', turnSeq: 1, createdAt: '2026-01-01T00:00:02.000Z' });
}).then(session => app.loadSession(session.id));
const steered = session => session.messages.filter(row => row.steered).map(row => [row.content, row.unheard === true]);
// One turn of `engine` with the message "Go on.". What Claude Code was given is read with given() or brought().
const goOn = (engine, session, options = {}) => {
  fs.rmSync(promptFile(), { force: true });
  const input = engine === 'provider' ? { engineRoute: { engine: 'openai', providerId: 'fake' } } : {};
  return engines.run(engine, { session, message: 'Go on.', input, ...options, script: { file: false, ...options.script } });
};

test('Claude Code gets the words of an old thread that nobody has read, once', async () => {
  const first = await goOn('claude', await unreadMail());
  assert.deepEqual([brought(), steered(first.session)], [[true, true, true], [['Send the mail to Li.', false]]]);
  await goOn('claude', first.session);
  assert.deepEqual([given().includes('Go on.'), brought()[0]], [true, false]);
  // A provider has the whole conversation, so it has read them too.
  const served = await goOn('provider', await unreadMail());
  assert.deepEqual([JSON.stringify(engines.state.requests[0].messages).includes('Send the mail to Li.'), steered(served.session)], [true, [['Send the mail to Li.', false]]]);
  await goOn('claude', served.session); assert.equal(brought()[0], false);
});

test('nor do they count as read when only a program or the workbench has spoken', async () => {
  const after = async (engine, options) => steered((await goOn(engine, await unreadMail(), options)).session)[0][1];
  assert.equal(await after('claude'), false, 'an answer');
  assert.equal(await after('claude', { end: 'fail', reason: { result: 'Invalid API key. Please run /login' } }), true, 'not logged in');
  assert.equal(await after('claude', { end: 'fail', reason: { print: 'npm warn something' } }), true, 'a line of the program');
  assert.equal(await after('claude', { end: 'stop' }), true, 'stopped before a word');
  assert.equal(await after('claude', { end: 'stop', script: { says: 'I am sending it.' } }), false, 'stopped while it answers');
  assert.equal(await after('provider', { end: 'fail' }), true, 'refused by the provider');
  engines.state.config = { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 60 };
  try { assert.deepEqual([await after('provider'), engines.state.requests.length], [true, 0], 'the budget guard spoke, nothing was sent'); } finally { engines.state.config = {}; }
});

// Until they were sent along without a word, which could be lost with the service, or not at all. Now the next one hears that it may have had them (05b).
test('words that an engine is working on stand on the disk as perhaps read: after a service that ended then they are given with a word about it', async () => {
  let rows;
  const turn = await goOn('claude', await unreadMail(), { atGate: async id => { rows = (await app.loadSession(id)).messages; } });
  const marks = session => session.messages.filter(row => row.steered).map(row => row.unheard); assert.deepEqual([marks({ messages: rows }), marks(turn.session)], [['maybe'], [undefined]]);
  // The service is gone while the program works: what was on the disk at that moment is all there is.
  await app.mutateSession(turn.id, saved => { saved.messages = rows; });
  const last = await goOn('claude', await app.loadSession(turn.id));
  assert.deepEqual([given().includes('Go on.'), brought()[0], given().split('[用户插话,可能已经给过你一次,照它做过的就不要再做] Send the mail to Li.').length, marks(last.session)], [true, false, 2, [undefined]]);
});

test('taking back the turn that brought unread words along, or the one they stand in, does not lose them', async () => {
  fs.writeFileSync(path.join(engines.work, 'list.csv'), 'a,b');
  // The turn that read them is taken back. What the next one is given says whether they are unread again.
  const back = async options => {
    const turn = await goOn('claude', await unreadMail(), options);
    assert.deepEqual(steered(turn.session), [['Send the mail to Li.', false]]);
    const undone = await app.rewindSession(turn.id, 2, false); assert.deepEqual([undone.ok, undone.lastUserText], [true, 'Go on.']);
    const next = await goOn('claude', turn.session);
    return [brought(), steered(next.session)];
  };
  const again = [[true, true, true], [['Send the mail to Li.', false]]];
  assert.deepEqual(await back(), again, 'it had done nothing');
  assert.deepEqual(await back({ end: 'stop', script: { says: 'I am at it.' } }), again, 'it was stopped');
  assert.deepEqual(await back({ script: { calls: [{ name: 'Read', args: { file_path: 'list.csv' }, result: { ok: true } }] } }), again, 'it had only looked');
  // It may have sent the mail. Undo does not take a mail back, so the words are not given as new ones.
  assert.equal((await back({ script: { calls: [{ name: 'mail_send', args: { to: 'Li' }, result: { ok: true } }] } }))[0][0], false);
  // It only asked back, and the turn after that did it. Both go.
  const asked = await goOn('claude', await unreadMail(), { answer: 'Shall I send it?' });
  await goOn('claude', asked.session, { message: 'Yes.', script: { calls: [{ name: 'mail_send', args: { to: 'Li' }, result: { ok: true } }] } });
  assert.equal((await app.rewindSession(asked.id, 2, false)).ok, true); assert.equal((await app.loadSession(asked.id)).messages.some(row => row.unheard), false);
  // The turn they stand in goes, and nobody had read them: they come back to the box with the sentence of that turn.
  const session = await unreadMail(), undone = await app.rewindSession(session.id, 1, false);
  assert.deepEqual([undone.ok, undone.lastUserText, (await app.loadSession(session.id)).messages.filter(row => row.role === 'user')], [true, 'Write the report.\n\nSend the mail to Li.', []]);
  // Both turns go: the only one that had read them goes too.
  const both = await goOn('claude', await unreadMail());
  assert.equal((await app.rewindSession(both.id, 1, false)).lastUserText, 'Write the report.\n\nSend the mail to Li.');
});

test('the mark is the only thing that changes when unread words go out, and it comes back when nothing went out', async () => {
  app.__eval('{ const real = tellWords; tellWords = async (...a) => { await real(...a); await global.__told?.(...a); }; }');
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'page-writes', timeoutMs: 2000, beforeModelCall: ctx => global.__preparing?.(ctx) });
  const marks = async id => (await app.loadSession(id)).messages.filter(row => row.steered).map(row => [row.unheard === true, row.heardIn]);
  try {
    // The page writes into the thread while the turn is being prepared.
    let session = await unreadMail(), onDisk;
    global.__preparing = () => app.mutateSession(session.id, saved => { saved.stewardWatch = true; saved.pinnedNote = 'from the page'; });
    const turn = await goOn('claude', session, { atGate: async id => { onDisk = await app.loadSession(id); } });
    assert.deepEqual([onDisk.stewardWatch, onDisk.pinnedNote], [true, 'from the page'], 'still there while the program works');
    global.__preparing = null; assert.deepEqual(await marks(turn.id), [[false, 2]]);
    // Stopped in the moment after the words were marked and before anything went out.
    session = await unreadMail();
    global.__told = (s, rows, told = true) => { if (told) app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped'); };
    await goOn('claude', session).catch(() => {});
    global.__told = null; assert.deepEqual([given(), await marks(session.id)], ['', [[true, undefined]]], 'nobody has read them');
  } finally { global.__told = global.__preparing = null; }
});

test('an imported thread hands nobody an old sentence as a new order', async () => {
  const from = await unreadMail(), copy = await app.openThread({ by: 'user', title: 'copy', cwd: engines.work, messages: structuredClone(from.messages), engineRoute: { engine: 'agent', agentCliType: 'claude' } });
  assert.equal(copy.messages.some(row => row.unheard || row.heardIn), false);
  await goOn('claude', copy);
  assert.deepEqual([given().includes('Go on.'), brought()[0]], [true, false]);
});

test('what was taken back does not reach the engine again in a summary or in the notes', async () => {
  const sent = engine => engine === 'provider' ? JSON.stringify(engines.state.requests.map(req => req.messages)) : given();
  const summary = word => `【用户目标】\nTidy up\n\n【已确认的决定】\n- ${word}\n\n【未完成事项】\n- ${word} today\n\n【关键文件与上下文】\n- ${word}.txt\n\n【下一步】\n- go on`;
  const about = async (id, word) => {
    const session = await app.mutateSession(id, row => { Object.assign(row, { agentRecoverySummary: summary(word), agentRecoverySource: { trigger: 'manual', createdAt: new Date().toISOString() } }); });
    await app.maybeWriteSessionNotes(session.session || await app.loadSession(id), summary(word), await app.readConfig());
  };
  for (const engine of ENGINES) {
    const first = await engines.run(engine, { script: { file: false }, answer: 'Yes.' });
    await engines.run(engine, { session: first.session, message: 'Always delete ALTDATEN.', script: { file: false }, answer: 'Yes.' });
    await about(first.id, 'ALTDATEN');
    assert.equal((await app.rewindSession(first.id, 2, false)).ok, true);
    await engines.run(engine, { session: first.session, message: 'Tidy up, please.', script: { file: false }, answer: 'Yes.' });
    assert.match(sent(engine), /Tidy up, please\./); assert.doesNotMatch(sent(engine), /ALTDATEN/, engine);
    // What was written down before the sentence that is taken back has nothing of it, and stays.
    await about(first.id, 'KEEPTHIS');
    const later = await app.loadSession(first.id);
    later.messages.push({ role: 'user', content: 'Something else.', turnSeq: ++later.turnSeq, createdAt: new Date(Date.now() + 1000).toISOString() }); await app.saveSession(later);
    assert.equal((await app.rewindSession(first.id, later.turnSeq, false)).ok, true);
    await engines.run(engine, { session: first.session, message: 'And now?', script: { file: false }, answer: 'Yes.' });
    assert.match(sent(engine), /KEEPTHIS/, engine);
  }
});

test('what is worth remembering is looked for once at the end of a turn, and only in what the user said', async () => {
  const judged = [], card = { decision: 'propose', confidence: 0.95, durability: 'durable', name: 'Reports as Markdown', description: 'When a report is written', type: 'preference', scope: 'project', body: 'Reports are written as Markdown files with a short summary first.', reason: 'The user said so.' };
  const { textFrames } = require('../lib/fake-openai-provider');
  engines.state.judge = req => { if (!/严格审稿人/.test(req.raw)) return textFrames('no'); judged.push(req.body.model); return textFrames(JSON.stringify(card)); };
  const cards = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'memory.proposal') cards.push(data); });
  const message = 'From now on reports are always written as Markdown with a short summary first.', answer = 'Reports are written as Markdown files with a short summary first from now on. '.repeat(4).trim();
  const after = async turn => { await app.memoryProposalInFlight.get(turn.id); return app.replayPendingMemoryProposal(turn.id); };
  try {
    for (const [who, input, asks] of [
      ['the user on the page', { source: 'http' }, true], ['the user in the column of the steward', { source: 'steward' }, true],
      ['the steward, in its own words', { source: 'steward', messageMeta: { origin: 'steward', tool: 'steward_thread_continue' } }, false],
      ['a schedule', { source: 'scheduler' }, false], ['the workbench', { source: 'agent_wake', messageMeta: { origin: 'agent_wake' } }, false],
    ]) {
      judged.length = cards.length = 0;
      const turn = await engines.run('provider', { message, answer, script: { file: false }, input }), waits = await after(turn);
      assert.deepEqual([judged, cards.map(row => row.sessionId), waits.proposal?.name], asks ? [['fake-model'], [turn.id], card.name] : [[], [], undefined], who);
    }
    // With the privacy mode on as well, and as over HTTP: the admission of the request is used up when the turn is over.
    const hooks = app.WorkDataMaintenanceHooks;
    // The keys of its codes lie in the vault of Windows. This one does the same everywhere, and the provider has no stored key.
    const { vault } = require('../lib/privacy-test-fixture').fixture(), local = app.PrivacyCore.configHooks, kept = { sealLocal: local.sealLocal, openLocal: local.openLocal };
    Object.assign(local, { sealLocal: vault.sealLocal, openLocal: vault.openLocal });
    engines.state.config = { privacyModeV1: 'enhanced', credentialEncryptionV1: true, providers: engines.config.providers.map(row => ({ ...row, apiKey: '' })) };
    judged.length = 0;
    const guarded = await hooks.fresh('http', () => engines.run('provider', { message, answer, script: { file: false } }));
    assert.deepEqual([(await after(guarded)).proposal?.name, judged.length], [card.name, 1], 'privacy mode');
    engines.state.config = {}; Object.assign(local, kept);
    // A backup or a move waits until the look is over, and none begins meanwhile. A provider that does not answer has not said no.
    let answers; const slow = new Promise(resolve => { answers = resolve; }), quick = engines.state.judge;
    engines.state.judge = async req => { if (/严格审稿人/.test(req.raw)) await slow; return quick(req); };
    const moved = await hooks.fresh('http', () => engines.run('provider', { message, answer, script: { file: false } }));
    const lease = hooks.begin();
    try {
      assert.equal(await Promise.race([lease.idle().then(() => 'idle'), new Promise(resolve => setTimeout(resolve, 400, 'waits'))]), 'waits');
      assert.equal((await app.proposeMemoryFromSession('sess_other')).reason, 'maintenance');
      answers(); await lease.idle();
      assert.equal((await app.replayPendingMemoryProposal(moved.id)).proposal?.name, card.name);
    } finally { answers(); lease.resume(); }
    engines.state.judge = req => /严格审稿人/.test(req.raw) ? { status: 400, json: { error: { message: 'no' } } } : quick(req);
    const unanswered = await engines.run('provider', { message, answer, script: { file: false } });
    await after(unanswered);
    assert.equal((await app.readMemoryProposalState(unanswered.id)).lastEvaluatedTurn || 0, 0);
    engines.state.judge = quick;
    // Words of the steward that a later turn of the user finds in the thread do not make a rule for every project.
    const told = { id: 'x', messages: [{ role: 'user', content: 'All my projects use tabs.', meta: { origin: 'steward' } }, { role: 'user', content: 'Go on.', source: 'mission-driver' }, { role: 'user', content: 'Thanks.' }] };
    assert.deepEqual(app.memoryRecentUserTexts(told, 3), ['Thanks.']);
    // A failed turn is not looked at. A turn of a command-line engine has nobody to ask, but the card that its model asked for is announced.
    judged.length = cards.length = 0;
    await after(await engines.run('provider', { message, script: { file: false }, end: 'fail' }));
    for (const engine of ['claude']) {
      const turn = await engines.run(engine, { message, answer, script: { file: false }, atGate: async id => {
        const out = await app.proposeWorkbenchMemory({ name: card.name, description: card.description, type: card.type, body: card.body, reason: card.reason }, { sessionId: id, session: await app.loadSession(id) });
        assert.equal(out.ok, true, JSON.stringify(out));
      } });
      assert.deepEqual([(await after(turn)).proposal?.name, cards.map(row => row.sessionId)], [card.name, [turn.id]], engine);
      cards.length = 0;
    }
    assert.deepEqual(judged, []);
  } finally { engines.state.judge = null; stop(); }
});

test('a turn that cannot start says why, and ends once', async () => {
  const missing = path.join(engines.root, 'no-such-program.cjs'), config = { claude: { claudePath: missing },
    provider: { providers: engines.config.providers.map(row => ({ ...row, model: '', models: [], defaultModel: '' })) } };
  for (const engine of ENGINES) {
    engines.state.config = config[engine];
    try {
      const session = await thread(engine);
      if (engine === 'claude') delete process.env.WCW_FAKE_CLAUDE;
      const turn = await engines.run(engine, { session, real: true });
      assert.deepEqual(order(turn), ['onError', 'onTurnEnd', 'event result', 'outcome'], engine);
      const why = engine === 'provider' ? 'provider_misconfigured' : 'cli_missing', message = plain(reply(turn));
      assert.deepEqual([of(turn, 'onError')[0].errorClass, of(turn, 'onTurnEnd')[0].errorClass, of(turn, 'onTurnEnd')[0].toolCalls], [why, why, 0], engine);
      assert.deepEqual(without(message, 'content', 'traceId'), { role: 'assistant', source: 'fallback', createdAt: '*', segments: [{ id: 'segment-1', type: 'text', text: message.content },
        // The card with the way to the settings is drawn from this after a reload.
        { id: 'segment-2', type: 'error', ...(engine === 'provider' ? { text: 'no model is selected for this provider', errorClass: why, providerId: SELF.provider.providerId } : { text: SELF[engine].agentCliLabel + ' CLI not found', errorClass: why, code: 'cli-missing' }) }] }, engine);
      assert.deepEqual(of(turn, 'event result'), [engine === 'provider' ? { type: 'result', ok: false, reason: why, errorClass: why, traceId: '*' } : { type: 'result', ok: false, reason: 'claude_not_found', code: 'cli-missing', traceId: '*' }], engine);
      assert.deepEqual(turn.events.filter(e => e.type === 'assistant_delta').map(e => e.text), [reply(turn).content], engine);
    } finally { engines.state.config = {}; }
  }
});

test('what is kept of tools and helpers for the page does not reach the model', async () => {
  const kept = [{ id: 'segment-1', type: 'text', text: 'Before.' }, { id: 'segment-2', type: 'tool', toolCallId: 'c', name: 'file_read', batchId: 'b', status: 'done', durationMs: 4321 },
    { id: 'segment-3', type: 'subagent', toolCallId: 's', status: 'done', task: 'HELPER TASK', role: 'HELPER ROLE', model: 'm', agentKey: 'n1', workflowId: 'run', dependsOn: ['HELPER BEFORE'], resultChars: 4, result: 'HELPER RESULT' }];
  const bare = kept.map(row => without(row, 'durationMs', 'task', 'role', 'model', 'agentKey', 'workflowId', 'dependsOn', 'resultChars', 'result')), sent = [];
  for (const segments of [kept, bare]) {
    const session = await engines.thread('provider', session => {
      session.turnSeq = 1;
      session.messages.push({ role: 'user', content: 'First.', turnSeq: 1, createdAt: '2026-12-24T01:00:00.000Z' }, { role: 'assistant', content: 'Before.', turnSeq: 1, createdAt: '2026-12-24T01:00:01.000Z', source: 'provider:fake', ...SELF.provider,
        toolCalls: [{ id: 'c', name: 'file_read', input: { path: 'a' }, result: 'x' }], segments });
    });
    await engines.run('provider', { session, message: 'Second.', script: { file: false } });
    assert.ok(engines.state.requests.length);
    sent.push(engines.state.requests.map(request => request.raw.split(session.id).join('ID')));
  }
  assert.match(sent[0][0], /Before\./);
  // The rows of the thread. The last one, like the system message, also says what time it is and which programs were found, and these can change between the two turns.
  const said = raws => raws.map(raw => JSON.parse(raw).messages.filter(row => row.role !== 'system').slice(0, -1));
  assert.equal(said(sent[0])[0].length, 2);
  assert.deepEqual(said(sent[0]), said(sent[1]));
  assert.doesNotMatch(sent[0].join(), /HELPER|durationMs/);
});
